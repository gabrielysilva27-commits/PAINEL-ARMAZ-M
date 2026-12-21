"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync, spawnSync } = require("child_process");
const { resolveWindowsSystemTool, parseDefaultPrinterRegistryOutput } = require("./windows-tools");

const SUMATRA_VERSION = "3.6.1";
const SUMATRA_URL = "https://www.sumatrapdfreader.org/dl/rel/3.6.1/SumatraPDF-3.6.1-64.zip";
const SUMATRA_SHA256 = "98b33a518d42986856d225064b0cd2d3643ecf78cbf84ab873d26cc51877a544";

const CP1252 = [
  0x20ac,0x81,0x201a,0x192,0x201e,0x2026,0x2020,0x2021,
  0x2c6,0x2030,0x160,0x2039,0x152,0x8d,0x17d,0x8f,
  0x90,0x2018,0x2019,0x201c,0x201d,0x2022,0x2013,0x2014,
  0x2dc,0x2122,0x161,0x203a,0x153,0x9d,0x17e,0x178
];
const CP1252_REVERSE = new Map(CP1252.map((code, index) => [code, index + 0x80]));

function decodeWindows1252(input) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input || []);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    out += String.fromCharCode(b >= 0x80 && b <= 0x9f ? CP1252[b - 0x80] : b);
  }
  return out.replace(/^\uFEFF/, "");
}

function encodeWindows1252Hex(value) {
  let out = "";
  for (const ch of String(value ?? "")) {
    const code = ch.codePointAt(0);
    let byte;
    if (code <= 0xff && !(code >= 0x80 && code <= 0x9f)) byte = code;
    else if (CP1252_REVERSE.has(code)) byte = CP1252_REVERSE.get(code);
    else byte = 0x3f;
    out += byte.toString(16).padStart(2, "0");
  }
  return out.toUpperCase();
}

function normalize(value) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ").trim().toUpperCase();
}

function digits(value) {
  return String(value ?? "").replace(/\D/g, "").replace(/^0+(?=\d)/, "");
}

function parseSemicolonCsv(text) {
  const input = String(text ?? "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"' && field.length === 0) { quoted = true; continue; }
    if (ch === ";") { row.push(field); field = ""; continue; }
    if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(field);
      if (row.some(cell => String(cell).trim() !== "")) rows.push(row);
      row = [];
      field = "";
      continue;
    }
    field += ch;
  }
  row.push(field);
  if (row.some(cell => String(cell).trim() !== "")) rows.push(row);
  if (!rows.length) throw new Error("CSV vazio ou sem cabeçalho.");
  const headers = rows.shift().map(v => String(v ?? "").trim());
  const normalizedHeaders = headers.map(normalize);
  return rows.map((values, rowIndex) => {
    const record = {};
    for (let i = 0; i < normalizedHeaders.length; i++) {
      record[normalizedHeaders[i]] = String(values[i] ?? "").trim();
    }
    record.__row = rowIndex + 2;
    return record;
  });
}

function pick(record, ...names) {
  for (const name of names) {
    const key = normalize(name);
    if (Object.prototype.hasOwnProperty.call(record, key)) return String(record[key] ?? "").trim();
  }
  return "";
}

function parseMoneyCents(value) {
  let text = String(value ?? "").replace(/[^\d,.-]/g, "");
  if (!text) return null;
  if (text.includes(",")) text = text.replace(/\./g, "").replace(",", ".");
  const numeric = Number(text);
  if (!Number.isFinite(numeric)) return null;
  return Math.round(numeric * 100);
}

function moneyBR(cents) {
  const whole = Math.floor(Math.abs(cents) / 100);
  const decimal = String(Math.abs(cents) % 100).padStart(2, "0");
  const thousands = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return (cents < 0 ? "-" : "") + thousands + "," + decimal;
}

function safeFilePart(value) {
  return normalize(value).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 50) || "recebedor";
}

function readVales(buffer) {
  const rows = parseSemicolonCsv(decodeWindows1252(buffer));
  const vales = new Map();
  for (const row of rows) {
    const map = digits(pick(row, "Mapa"));
    if (!map) continue;
    const amountCents = parseMoneyCents(pick(row, "Valor"));
    const plate = pick(row, "Placa").replace(/\s/g, "").toUpperCase();
    const driverCode = digits(pick(row, "Cod Mot/Aju"));
    const driverName = pick(row, "Nome Mot/Aju");
    const valeRef = pick(row, "Vale");
    if (amountCents === null || amountCents <= 0 || !plate || !driverCode) {
      throw new Error("03.05.26: linha " + row.__row + " sem mapa, placa, motorista ou valor válido.");
    }
    const existing = vales.get(map);
    if (existing) {
      if (existing.plate !== plate || existing.driverCode !== driverCode) {
        throw new Error("03.05.26: o mapa " + map + " aparece com placas/motoristas divergentes.");
      }
      existing.amountCents += amountCents;
      if (valeRef) existing.valeRefs.push(valeRef);
    } else {
      vales.set(map, {
        map, plate, driverCode, driverName,
        amountCents, valeRefs: valeRef ? [valeRef] : []
      });
    }
  }
  if (!vales.size) throw new Error("03.05.26: nenhum vale válido foi encontrado.");
  return [...vales.values()].sort((a, b) => a.map.localeCompare(b.map));
}

function readTeam(buffer) {
  const rows = parseSemicolonCsv(decodeWindows1252(buffer));
  const team = new Map();
  for (const row of rows) {
    const map = digits(pick(row, "Mapa"));
    if (!map) continue;
    const plate = pick(row, "Placa").replace(/\s/g, "").toUpperCase();
    const driverCode = digits(pick(row, "Motorista"));
    const driverName = pick(row, "Nome Motorista");
    const helpers = [
      { code: digits(pick(row, "Ajudante 1")), name: pick(row, "Nome Ajudante 1") },
      { code: digits(pick(row, "Ajudante 2")), name: pick(row, "Nome Ajudante 2") }
    ].filter(person => person.code);
    if (team.has(map)) throw new Error("03.11.29: mapa " + map + " duplicado na Escala de Equipe.");
    team.set(map, { map, plate, driverCode, driverName, helpers });
  }
  return team;
}

function extractPromaxPages(buffer) {
  const text = decodeWindows1252(buffer).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (text.startsWith("%PDF-")) {
    throw new Error("03.03.22 veio em PDF. Para recortar as páginas de mapa automaticamente, a exportação precisa estar em CSV/texto.");
  }
  const regex = /^PW02136R[^\n]*?Mapa:\s*(\d{3})[.\s]?(\d{3})[^\n]*?Pag\.\s*(\d+)\s*$/gm;
  const matches = [...text.matchAll(regex)];
  if (!matches.length) throw new Error("03.03.22: cabeçalhos de página Promax não reconhecidos.");
  const pages = new Map();
  for (let i = 0; i < matches.length; i++) {
    const current = matches[i];
    const start = current.index;
    const end = i + 1 < matches.length ? matches[i + 1].index : text.length;
    const map = current[1] + current[2];
    const pageNo = Number(current[3]);
    if (!Number.isSafeInteger(pageNo) || pageNo < 1) continue;
    const lines = text.slice(start, end).split("\n").map(line => line.replace(/\s+$/, ""));
    if (!pages.has(map)) pages.set(map, []);
    pages.get(map).push({ pageNo, lines });
  }
  for (const list of pages.values()) list.sort((a, b) => a.pageNo - b.pageNo);
  return pages;
}

function makePdf(pageLines, title, destination) {
  const pageWidth = 595.28, pageHeight = 841.89;
  const left = 18, right = 18, bodyTop = 45;
  const headerSize = 9.3;
  const bodySize = 5.25;
  const leading = 6.65;
  const objects = [];
  const setObj = (n, value) => { objects[n] = value; };
  setObj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  setObj(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>");
  setObj(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const kids = [];
  for (let i = 0; i < pageLines.length; i++) {
    const pageObject = 5 + i * 2;
    const streamObject = pageObject + 1;
    kids.push(pageObject + " 0 R");
    const lines = pageLines[i];
    const maxLength = Math.max(0, ...lines.map(line => String(line).length));
    const fittedFont = Math.min(bodySize, Math.max(4.5, (pageWidth - left - right) / Math.max(1, maxLength) / 0.60));
    const titleHex = encodeWindows1252Hex(title);
    let content = "BT /F2 " + headerSize.toFixed(2) + " Tf 1 0 0 1 " + left + " " + (pageHeight - 22) + " Tm <" + titleHex + "> Tj ET\n";
    content += "q 0.55 w " + left + " " + (pageHeight - 28.5) + " m " + (pageWidth - right) + " " + (pageHeight - 28.5) + " l S Q\n";
    content += "BT /F1 " + fittedFont.toFixed(2) + " Tf 1 0 0 1 " + left + " " + (pageHeight - bodyTop) + " Tm\n";
    for (const line of lines) {
      content += "<" + encodeWindows1252Hex(line) + "> Tj 0 -" + leading + " Td\n";
    }
    content += "ET\n";
    const streamBytes = Buffer.from(content, "ascii");
    setObj(pageObject, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + pageWidth + " " + pageHeight + "] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents " + streamObject + " 0 R >>");
    setObj(streamObject, "<< /Length " + streamBytes.length + " >>\nstream\n" + content + "endstream");
  }
  setObj(2, "<< /Type /Pages /Kids [" + kids.join(" ") + "] /Count " + pageLines.length + " >>");
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (let i = 1; i < objects.length; i++) {
    offsets[i] = Buffer.byteLength(pdf, "ascii");
    pdf += i + " 0 obj\n" + objects[i] + "\nendobj\n";
  }
  const xrefOffset = Buffer.byteLength(pdf, "ascii");
  pdf += "xref\n0 " + objects.length + "\n0000000000 65535 f \n";
  for (let i = 1; i < objects.length; i++) {
    pdf += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  }
  pdf += "trailer\n<< /Size " + objects.length + " /Root 1 0 R >>\nstartxref\n" + xrefOffset + "\n%%EOF\n";
  fs.writeFileSync(destination, Buffer.from(pdf, "ascii"));
  return { path: destination, page_count: pageLines.length };
}

function preparePcfDocuments(input, buffers, rootDir) {
  const vales = readVales(buffers.vales);
  const team = readTeam(buffers.team);
  const pages = extractPromaxPages(buffers.prestacao);
  const outDir = path.join(rootDir, "pcf-output", String(input.report_date || "").replace(/-/g, ""));
  fs.mkdirSync(outDir, { recursive: true });
  const documents = [];
  const selectedMaps = new Set(vales.map(item => item.map));
  const centsTotal = vales.reduce((sum, item) => sum + item.amountCents, 0);

  for (const vale of vales) {
    const crew = team.get(vale.map);
    if (!crew) throw new Error("Mapa " + vale.map + " consta no 03.05.26, mas não existe na Escala 03.11.29. Nenhum PCF foi impresso.");
    if (crew.plate && crew.plate !== vale.plate) {
      throw new Error("Mapa " + vale.map + ": placa divergente entre 03.05.26 (" + vale.plate + ") e 03.11.29 (" + crew.plate + ").");
    }
    if (crew.driverCode && crew.driverCode !== vale.driverCode) {
      throw new Error("Mapa " + vale.map + ": motorista divergente entre 03.05.26 e 03.11.29.");
    }
    if (!crew.driverCode || !crew.driverName) {
      throw new Error("Mapa " + vale.map + ": motorista não identificado na Escala 03.11.29.");
    }
    const sourcePages = pages.get(vale.map);
    if (!sourcePages?.length) {
      throw new Error("Mapa " + vale.map + " consta no 03.05.26, mas não tem páginas no 03.03.22. Nenhum PCF foi impresso.");
    }

    let receivers;
    if (crew.helpers.length >= 2) {
      const first = Math.ceil(vale.amountCents / 2);
      const second = vale.amountCents - first;
      receivers = [
        { ...crew.helpers[0], amountCents: first, role: "Ajudante 1" },
        { ...crew.helpers[1], amountCents: second, role: "Ajudante 2" }
      ];
    } else if (crew.helpers.length === 1) {
      receivers = [{ ...crew.helpers[0], amountCents: vale.amountCents, role: "Ajudante" }];
    } else {
      receivers = [{ code: crew.driverCode, name: crew.driverName, amountCents: vale.amountCents, role: "Motorista" }];
    }

    for (const receiver of receivers) {
      if (!receiver.code || !receiver.name) throw new Error("Mapa " + vale.map + ": recebedor com cadastro incompleto.");
      const title = receiver.code + " - " + receiver.name + " || R$ " + moneyBR(receiver.amountCents);
      const fileName = "PCF_" + vale.map + "_" + digits(receiver.code) + "_" + safeFilePart(receiver.name) + ".pdf";
      const filePath = path.join(outDir, fileName);
      const result = makePdf(sourcePages.map(page => page.lines), title, filePath);
      documents.push({
        map_number: vale.map,
        vale_references: vale.valeRefs,
        plate: vale.plate,
        driver_code: crew.driverCode,
        driver_name: crew.driverName,
        recipient_code: receiver.code,
        recipient_name: receiver.name,
        recipient_role: receiver.role,
        amount_cents: receiver.amountCents,
        page_count: result.page_count,
        file_name: fileName,
        path: filePath
      });
    }
  }

  const assignedCents = documents.reduce((sum, doc) => sum + doc.amount_cents, 0);
  if (assignedCents !== centsTotal) {
    throw new Error("Conferência do desmembramento falhou: os PCFs somam R$ " + moneyBR(assignedCents) +
      ", mas o 03.05.26 soma R$ " + moneyBR(centsTotal) + ".");
  }
  const mapsWithPages = [...selectedMaps].filter(map => pages.has(map));
  if (mapsWithPages.length !== selectedMaps.size) {
    throw new Error("Nem todos os mapas do 03.05.26 foram localizados na Prestação de Contas.");
  }
  return {
    report_date: input.report_date,
    map_count: vales.length,
    vale_count: vales.reduce((n, item) => n + item.valeRefs.length, 0),
    document_count: documents.length,
    vale_total_cents: centsTotal,
    assigned_total_cents: assignedCents,
    maps: vales.map(item => ({
      map_number: item.map, plate: item.plate, driver_code: item.driverCode,
      driver_name: item.driverName, vale_references: item.valeRefs,
      amount_cents: item.amountCents,
      recipients: documents.filter(doc => doc.map_number === item.map).map(doc => ({
        code: doc.recipient_code, name: doc.recipient_name, role: doc.recipient_role,
        amount_cents: doc.amount_cents
      }))
    })),
    documents
  };
}

function detectDefaultPrinter() {
  if (process.platform !== "win32") throw new Error("Impressão automática exige Windows no computador ADM.");
  const registryKey = "HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Windows";
  let output;
  try {
    output = execFileSync(
      resolveWindowsSystemTool("reg.exe"),
      ["query", registryKey, "/v", "Device"],
      { windowsHide: true, encoding: "utf8", timeout: 15000 }
    );
  } catch (error) {
    throw new Error(
      "Não foi possível consultar a impressora padrão do Windows pelo registro do usuário: " +
      (error && error.message ? error.message : String(error))
    );
  }
  return parseDefaultPrinterRegistryOutput(output);
}

function findSumatraExecutable(directory, depth) {
  const currentDepth = Number(depth || 0);
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isFile() && /^SumatraPDF.*\.exe$/i.test(entry.name)) {
      return path.join(directory, entry.name);
    }
  }
  if (currentDepth >= 2) return "";
  for (const entry of entries) {
    if (entry.isDirectory()) {
      const found = findSumatraExecutable(path.join(directory, entry.name), currentDepth + 1);
      if (found) return found;
    }
  }
  return "";
}

async function ensureSumatra(rootDir) {
  const folder = path.join(rootDir, "printer");
  const exe = path.join(folder, "SumatraPDF.exe");
  if (fs.existsSync(exe)) return exe;
  fs.mkdirSync(folder, { recursive: true });
  const response = await fetch(SUMATRA_URL, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error("Não foi possível obter o componente de impressão SumatraPDF (HTTP " + response.status + ").");
  const zip = Buffer.from(await response.arrayBuffer());
  const digest = crypto.createHash("sha256").update(zip).digest("hex");
  if (digest !== SUMATRA_SHA256) throw new Error("O pacote SumatraPDF não passou na verificação SHA-256; nenhum documento foi impresso.");
  const zipPath = path.join(folder, "SumatraPDF-" + SUMATRA_VERSION + "-64.zip");
  fs.writeFileSync(zipPath, zip);

  const tar = resolveWindowsSystemTool("tar.exe");
  const extraction = spawnSync(tar, ["-xf", zipPath, "-C", folder], {
    windowsHide: true,
    encoding: "utf8",
    timeout: 60000,
    maxBuffer: 1024 * 1024
  });
  if (extraction.error) {
    throw new Error("Falha ao extrair o pacote SumatraPDF com tar.exe: " + extraction.error.message);
  }
  if (extraction.status !== 0) {
    const detail = String(extraction.stderr || extraction.stdout || "").trim().slice(0, 500);
    throw new Error("Falha ao extrair o pacote SumatraPDF (código " + extraction.status + "). " + detail);
  }

  const extractedExe = findSumatraExecutable(folder, 0);
  if (!extractedExe) throw new Error("SumatraPDF.exe não foi encontrado no pacote oficial extraído.");
  if (path.resolve(extractedExe) !== path.resolve(exe)) fs.copyFileSync(extractedExe, exe);
  if (!fs.existsSync(exe)) throw new Error("SumatraPDF não foi instalado no diretório local do agente.");
  return exe;
}

async function printDocuments(documents, rootDir) {
  const printer = detectDefaultPrinter();
  const sumatra = await ensureSumatra(rootDir);
  const results = [];
  for (const document of documents) {
    const result = spawnSync(sumatra, [
      "-print-to", printer,
      "-silent",
      "-print-settings", "fit,paper=A4",
      document.path
    ], { windowsHide: true, encoding: "utf8", timeout: 90000 });
    if (result.error) throw new Error("Falha ao executar a impressão do mapa " + document.map_number + ": " + result.error.message);
    if (result.status !== 0) {
      const descriptions = {
        2: "arquivo PDF não pôde ser aberto",
        3: "documento bloqueia impressão",
        4: "impressora de destino não existe",
        5: "driver ou dispositivo da impressora falhou",
        6: "impressão bloqueada por política"
      };
      throw new Error("Falha ao enviar o PCF de " + document.recipient_name + " para a impressora \"" +
        printer + "\" (código " + result.status + ": " + (descriptions[result.status] || "erro de impressão") + ").");
    }
    results.push({ file_name: document.file_name, map_number: document.map_number,
      recipient_code: document.recipient_code, recipient_name: document.recipient_name, printer });
  }
  return { printer, submitted_count: results.length, results };
}

module.exports = {
  preparePcfDocuments,
  printDocuments,
  resolvePowerShellExe,
  readVales,
  readTeam,
  extractPromaxPages,
  moneyBR,
  parseMoneyCents
};
