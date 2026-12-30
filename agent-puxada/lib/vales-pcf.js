"use strict";

const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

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

function pickTitleNumbers(record) {
  const titles = [];
  for (const [key, rawValue] of Object.entries(record || {})) {
    if (!/^(?:NR|NUMERO)(?:\s+DO)?\s+TITULO(?:\s+\d+)?$/.test(key)) continue;
    const value = String(rawValue ?? "").trim();
    if (!value || /^0+$/.test(value.replace(/\s+/g, ""))) continue;
    titles.push(value);
  }
  return titles;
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
  let ignoredRowsWithoutTitleNumber = 0;
  let ignoredAmountWithoutTitleNumberCents = 0;
  for (const row of rows) {
    const map = digits(pick(row, "Mapa"));
    if (!map) continue;
    // Só entram no desmembramento os registros que identificam ao menos
    // um número de título. "Vale" é referência do vale, nunca da nota.
    const titleNumbers = pickTitleNumbers(row);
    if (!titleNumbers.length) {
      ignoredRowsWithoutTitleNumber++;
      const excludedAmount = parseMoneyCents(pick(row, "Valor"));
      if (Number.isSafeInteger(excludedAmount) && excludedAmount > 0) {
        ignoredAmountWithoutTitleNumberCents += excludedAmount;
      }
      continue;
    }
    const amountCents = parseMoneyCents(pick(row, "Valor"));
    const plate = pick(row, "Placa").replace(/\s/g, "").toUpperCase();
    const driverCode = digits(pick(row, "Cod Mot/Aju"));
    const driverName = pick(row, "Nome Mot/Aju");
    if (amountCents === null || amountCents <= 0 || !plate || !driverCode) {
      throw new Error("03.05.26: linha " + row.__row + " sem mapa, placa, motorista ou valor válido.");
    }
    const existing = vales.get(map);
    if (existing) {
      if (existing.plate !== plate || existing.driverCode !== driverCode) {
        throw new Error("03.05.26: o mapa " + map + " aparece com placas/motoristas divergentes.");
      }
      existing.amountCents += amountCents;
      existing.titleNumbers.push(...titleNumbers);
    } else {
      vales.set(map, {
        map, plate, driverCode, driverName,
        amountCents, titleNumbers
      });
    }
  }
  if (!vales.size) {
    throw new Error("03.05.26: nenhum vale com número de título válido foi encontrado. " +
      ignoredRowsWithoutTitleNumber + " linha(s) sem número de título foram ignoradas; a coluna Vale não substitui o número da nota.");
  }
  const result = [...vales.values()].sort((a, b) => a.map.localeCompare(b.map));
  Object.defineProperties(result, {
    ignoredRowsWithoutTitleNumber: { value: ignoredRowsWithoutTitleNumber, enumerable: false },
    ignoredAmountWithoutTitleNumberCents: { value: ignoredAmountWithoutTitleNumberCents, enumerable: false }
  });
  return result;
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
function findDriverConflicts(input, buffers) {
  const vales = readVales(buffers.vales);
  const team = readTeam(buffers.team);
  const conflicts = [];
  for (const vale of vales) {
    const crew = team.get(vale.map);
    if (!crew) continue;
    // Divergência de placa continua sendo um bloqueio próprio, sem escolha de motorista.
    if (crew.plate && crew.plate !== vale.plate) continue;
    if (crew.driverCode && vale.driverCode && crew.driverCode !== vale.driverCode) {
      conflicts.push({
        map_number: vale.map,
        plate: vale.plate,
        amount_cents: vale.amountCents,
        vale_references: vale.titleNumbers,
        vales_driver: { code: vale.driverCode, name: vale.driverName },
        team_driver: { code: crew.driverCode, name: crew.driverName }
      });
    }
  }
  return conflicts;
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
  for (const [map, list] of pages.entries()) {
    list.sort((a, b) => a.pageNo - b.pageNo);
    const seenPageContent = new Set();
    const uniquePages = [];
    for (const page of list) {
      // O Promax pode repetir o mesmo conteúdo do mapa em páginas
      // sequenciais. O número "Pag." é o único campo ignorado na comparação.
      const fingerprint = page.lines.map((line, index) => {
        let value = String(line || "");
        if (index === 0) value = value.replace(/\bPag\.\s*\d+\b/i, "Pag.");
        return normalize(value);
      }).join("\n").trim();
      if (seenPageContent.has(fingerprint)) continue;
      seenPageContent.add(fingerprint);
      uniquePages.push(page);
    }
    pages.set(map, uniquePages);
  }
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
  setObj(1, "<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /NumCopies 1 /Duplex /DuplexFlipLongEdge >> >>");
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
    const pageTitle = Array.isArray(title) ? title[i] : title;
    const isBlankPage = !String(pageTitle || "").trim() && lines.length === 0;
    let content = "";
    if (!isBlankPage) {
      // A identificação visual do recebedor fica somente na frente.
      // A segunda face contém apenas a continuação original do relatório.
      if (String(pageTitle || "").trim()) {
        const titleHex = encodeWindows1252Hex(pageTitle);
        content += "BT /F2 " + headerSize.toFixed(2) + " Tf 1 0 0 1 " + left + " " + (pageHeight - 22) + " Tm <" + titleHex + "> Tj ET\n";
        content += "q 0.55 w " + left + " " + (pageHeight - 28.5) + " m " + (pageWidth - right) + " " + (pageHeight - 28.5) + " l S Q\n";
      }
      content += "BT /F1 " + fittedFont.toFixed(2) + " Tf 1 0 0 1 " + left + " " + (pageHeight - bodyTop) + " Tm\n";
      for (const line of lines) {
        content += "<" + encodeWindows1252Hex(line) + "> Tj 0 -" + leading + " Td\n";
      }
      content += "ET\n";
    }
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

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  })[ch]);
}

function buildDuplexPrintPages(documents, pagesByMap) {
  const result = [];
  for (const doc of documents) {
    const sourcePages = pagesByMap.get(String(doc.map_number)) || [];
    if (!sourcePages.length) {
      throw new Error("Mapa " + doc.map_number + " sem páginas para montar o bloco frente e verso.");
    }
    const title = doc.recipient_code + " - " + doc.recipient_name + " || R$ " + moneyBR(doc.amount_cents);
    const startIndex = result.length;
    for (let pageIndex = 0; pageIndex < sourcePages.length; pageIndex++) {
      const page = sourcePages[pageIndex];
      result.push({
        // O identificador do recebedor aparece apenas na frente da folha.
        // O verso é a continuação do mapa, sem repetir o cabeçalho adicional.
        title: pageIndex === 0 ? title : "",
        lines: page.lines,
        map_number: String(doc.map_number),
        recipient_code: String(doc.recipient_code),
        source_page_no: page.pageNo,
        blank: false
      });
    }
    // Cada recebedor começa na frente de uma folha. Quando o mapa tiver
    // quantidade ímpar de páginas, adiciona um verso vazio para não misturar
    // o próximo recebedor na mesma folha.
    if ((result.length - startIndex) % 2 !== 0) {
      result.push({
        title: "",
        lines: [],
        map_number: String(doc.map_number),
        recipient_code: String(doc.recipient_code),
        source_page_no: null,
        blank: true
      });
    }
  }
  if (result.length % 2 !== 0) {
    throw new Error("A fila de impressão frente e verso precisa terminar em um número par de páginas.");
  }
  return result;
}


function buildPrintPreviewHtml(pages, reportDate) {
  if (!Array.isArray(pages) || !pages.length) throw new Error("A pré-visualização não contém páginas.");
  const pageMarkup = pages.map((page, index) => {
    const map = escapeHtml(page.map_number || "");
    const recipient = escapeHtml(page.recipient_code || "");
    if (page.blank) {
      return '<section class="page blank" data-map="' + map + '" data-recipient="' + recipient +
        '" data-blank="true" aria-label="Verso em branco"></section>';
    }
    const lines = Array.isArray(page.lines) ? page.lines : [];
    const maxLength = Math.max(0, ...lines.map(line => String(line).length));
    const fittedFont = Math.min(5.25, Math.max(4.5, (595.28 - 18 - 18) / Math.max(1, maxLength) / 0.60));
    const recipientHeading = String(page.title || "").trim()
      ? '<header>' + escapeHtml(page.title) + '</header><div class="rule"></div>'
      : '';
    return '<section class="page" data-map="' + map + '" data-recipient="' + recipient +
      '" data-source-page="' + escapeHtml(page.source_page_no ?? "") +
      '" aria-label="Página ' + (index + 1) + '">' +
      recipientHeading +
      '<pre style="font-size:' + fittedFont.toFixed(2) + 'pt">' +
      lines.map(escapeHtml).join("\n") +
      '</pre></section>';
  }).join("\n");
  const rawDate = String(reportDate || "");
  const dateParts = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const safeDate = escapeHtml(dateParts ? dateParts[3] + "/" + dateParts[2] + "/" + dateParts[1] : rawDate);
  return '<!doctype html>\n<html lang="pt-BR"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>VALES - ' + safeDate + '</title>' +
    '<style>' +
    '@page{size:A4 portrait;margin:0}' +
    '*{box-sizing:border-box}' +
    'html,body{margin:0;padding:0;color:#111;background:#e7e7e7;font-family:Arial,sans-serif}' +
    '.print-guidance{width:210mm;margin:8mm auto 3mm;padding:4mm 5mm;background:#fff;border:1px solid #b8c7d9;border-radius:2mm;font-size:10pt;line-height:1.45}' +
    '.page{width:210mm;height:297mm;margin:8mm auto;background:#fff;padding:7.76mm 6.35mm 6mm;overflow:hidden;page-break-after:always;break-after:page;box-shadow:0 1mm 4mm rgba(0,0,0,.15)}' +
    '.page:last-of-type{page-break-after:auto;break-after:auto}' +
    '.page.blank{padding:0}' +
    'header{font-family:Arial,sans-serif;font-size:9.3pt;font-weight:700;line-height:11pt;white-space:nowrap;overflow:hidden}' +
    '.rule{height:0;border-top:.55pt solid #555;margin-top:1.45mm}' +
    'pre{font-family:"Courier New",monospace;line-height:6.65pt;white-space:pre;margin:4.2mm 0 0;padding:0;overflow:hidden;color:#111}' +
    '@media print{html,body{background:#fff}.print-guidance{display:none!important}.page{margin:0;box-shadow:none}.page:last-of-type{page-break-after:auto;break-after:auto}}' +
    '</style></head><body>' +
    '<aside class="print-guidance"><strong>Configuração recomendada:</strong> papel A4, retrato, frente e verso, virar na borda longa e 1 cópia. Cada recebedor começa na frente de uma folha e recebe seu mapa completo.</aside>' +
    pageMarkup +
    '<script>window.addEventListener("load",function(){setTimeout(function(){window.print();},700);});</script>' +
    '</body></html>';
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
  const customizationsByMap = new Map();
  const customizations = Array.isArray(input.pcf_customizations) ? input.pcf_customizations : [];
  if (customizations.length > selectedMaps.size) {
    throw new Error("A personalização contém mapas que não pertencem ao relatório de vales.");
  }
  for (const item of customizations) {
    const map = digits(item && item.map_number);
    const recipients = item && Array.isArray(item.recipients) ? item.recipients : [];
    if (!/^\d{6}$/.test(map) || !selectedMaps.has(map) || customizationsByMap.has(map) ||
        recipients.length < 1 || recipients.length > 2) {
      throw new Error("Personalização de mapa inválida. Informe um ou dois ajudantes por mapa.");
    }
    customizationsByMap.set(map, recipients);
  }

  const driverConflicts = findDriverConflicts(input, buffers);
  const conflictByMap = new Map(driverConflicts.map(item => [item.map_number, item]));
  const requestedDriverOverrides = Array.isArray(input.driver_overrides) ? input.driver_overrides : [];
  // Na ausência de escolha explícita, aplica a política operacional: prevalece 03.05.26.
  const driverOverrides = driverConflicts.length && requestedDriverOverrides.length === 0
    ? driverConflicts.map(item => ({ map_number:item.map_number, source:"vales" }))
    : requestedDriverOverrides;
  if (driverOverrides.length !== driverConflicts.length) {
    throw new Error(driverConflicts.length
      ? "Há mapas com motoristas divergentes. Selecione qual relatório prevalecerá em todos os mapas antes de gerar os PCFs."
      : "A seleção de motoristas contém opções que não correspondem a divergências existentes.");
  }
  const driverOverridesByMap = new Map();
  for (const item of driverOverrides) {
    const map = digits(item && item.map_number);
    const source = String(item && item.source || "");
    if (!/^\d{6}$/.test(map) || !conflictByMap.has(map) ||
        !["vales", "team"].includes(source) || driverOverridesByMap.has(map)) {
      throw new Error("Seleção de motorista inválida. Escolha 03.05.26 ou 03.11.29 para cada mapa divergente.");
    }
    driverOverridesByMap.set(map, source);
  }
  if (driverOverridesByMap.size !== driverConflicts.length) {
    throw new Error("Todos os mapas divergentes precisam de uma escolha explícita.");
  }

  for (const vale of vales) {
    const crew = team.get(vale.map);
    if (!crew) throw new Error("Mapa " + vale.map + " consta no 03.05.26, mas não existe na Escala 03.11.29. Nenhum PCF foi impresso.");
    if (crew.plate && crew.plate !== vale.plate) {
      throw new Error("Mapa " + vale.map + ": placa divergente entre 03.05.26 (" + vale.plate + ") e 03.11.29 (" + crew.plate + ").");
    }
    const driverOverride = driverOverridesByMap.get(vale.map);
    const hasDriverConflict = conflictByMap.has(vale.map);
    if (hasDriverConflict && !driverOverride) {
      throw new Error("Mapa " + vale.map + ": escolha se prevalece o motorista do 03.05.26 ou da Escala 03.11.29.");
    }
    if (!hasDriverConflict && driverOverride) {
      throw new Error("Mapa " + vale.map + ": foi enviada uma escolha de motorista sem divergência correspondente.");
    }
    const effectiveDriver = driverOverride === "vales"
      ? { code: vale.driverCode, name: vale.driverName, source: "03.05.26" }
      : { code: crew.driverCode, name: crew.driverName, source: "03.11.29" };
    if (!effectiveDriver.code || !effectiveDriver.name) {
      throw new Error("Mapa " + vale.map + ": o motorista escolhido não está identificado no relatório correspondente.");
    }
    const sourcePages = pages.get(vale.map);
    if (!sourcePages?.length) {
      throw new Error("Mapa " + vale.map + " consta no 03.05.26, mas não tem páginas no 03.03.22. Nenhum PCF foi impresso.");
    }

    let receivers;
    const customization = customizationsByMap.get(vale.map);
    if (customization) {
      // Se houver ajudantes no mapa, somente eles podem receber o vale.
      // O motorista só é recebedor quando a escala não lista ajudantes.
      const eligible = crew.helpers.length
        ? crew.helpers
        : [{ code: effectiveDriver.code, name: effectiveDriver.name, role: "Motorista" }];
      const seenRecipients = new Set();
      receivers = customization.map(item => {
        const code = digits(item.code);
        const amountCents = Number(item.amount_cents);
        const person = eligible.find(candidate => digits(candidate.code) === code);
        if (!person || seenRecipients.has(code) ||
            !Number.isSafeInteger(amountCents) || amountCents <= 0) {
          throw new Error("Mapa " + vale.map + ": personalização contém recebedor inválido ou valor não positivo.");
        }
        seenRecipients.add(code);
        const helperIndex = crew.helpers.findIndex(candidate => digits(candidate.code) === code);
        const role = helperIndex >= 0
          ? (crew.helpers.length === 1 ? "Ajudante" : "Ajudante " + (helperIndex + 1))
          : "Motorista";
        return { ...person, amountCents, role };
      });
      const customizedTotal = receivers.reduce((sum, receiver) => sum + receiver.amountCents, 0);
      if (!receivers.length || receivers.length > eligible.length || customizedTotal !== vale.amountCents) {
        throw new Error("Mapa " + vale.map + ": os valores personalizados precisam somar exatamente R$ " +
          moneyBR(vale.amountCents) + " e incluir um ou dois ajudantes válidos.");
      }
    } else if (crew.helpers.length >= 2) {
      const first = Math.ceil(vale.amountCents / 2);
      const second = vale.amountCents - first;
      receivers = [
        { ...crew.helpers[0], amountCents: first, role: "Ajudante 1" },
        { ...crew.helpers[1], amountCents: second, role: "Ajudante 2" }
      ];
    } else if (crew.helpers.length === 1) {
      receivers = [{ ...crew.helpers[0], amountCents: vale.amountCents, role: "Ajudante" }];
    } else {
      receivers = [{ code: effectiveDriver.code, name: effectiveDriver.name, amountCents: vale.amountCents, role: "Motorista" }];
    }

    for (const receiver of receivers) {
      if (!receiver.code || !receiver.name) throw new Error("Mapa " + vale.map + ": recebedor com cadastro incompleto.");
      const title = receiver.code + " - " + receiver.name + " || R$ " + moneyBR(receiver.amountCents);
      const fileName = "PCF_" + vale.map + "_" + digits(receiver.code) + "_" + safeFilePart(receiver.name) + ".pdf";
      const filePath = path.join(outDir, fileName);
      const result = makePdf(sourcePages.map(page => page.lines), title, filePath);
      documents.push({
        map_number: vale.map,
        vale_references: vale.titleNumbers,
        plate: vale.plate,
        driver_code: effectiveDriver.code,
        driver_name: effectiveDriver.name,
        driver_source: effectiveDriver.source,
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

  const printPreviewPages = buildDuplexPrintPages(documents, pages);
  const duplexSheetCount = printPreviewPages.length / 2;
  const reportDateParts = String(input.report_date || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const previewDate = reportDateParts
    ? reportDateParts[3] + "-" + reportDateParts[2] + "-" + reportDateParts[1]
    : "sem-data";
  const previewFileName = "VALES_" + previewDate + ".pdf";
  const previewPath = path.join(outDir, previewFileName);
  const previewResult = makePdf(
    printPreviewPages.map(page => page.lines),
    printPreviewPages.map(page => page.title),
    previewPath
  );
  const htmlFileName = "VALES_" + previewDate + ".html";
  const htmlPath = path.join(outDir, htmlFileName);
  fs.writeFileSync(htmlPath, buildPrintPreviewHtml(printPreviewPages, input.report_date), "utf8");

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
    vale_count: vales.reduce((n, item) => n + item.titleNumbers.length, 0),
    document_count: documents.length,
    vale_total_cents: centsTotal,
    assigned_total_cents: assignedCents,
    ignored_rows_without_title_number: vales.ignoredRowsWithoutTitleNumber || 0,
    ignored_amount_without_title_number_cents: vales.ignoredAmountWithoutTitleNumberCents || 0,
    print_preview: {
      pdf_file_name: previewFileName,
      pdf_path: previewPath,
      html_file_name: htmlFileName,
      html_path: htmlPath,
      page_count: previewResult.page_count,
      sheet_count: duplexSheetCount,
      copies: 1,
      duplex_mode: "long-edge"
    },
    maps: vales.map(item => ({
      map_number: item.map, plate: item.plate,
      driver_code: (driverOverridesByMap.get(item.map) === "vales" ? item.driverCode : team.get(item.map).driverCode),
      driver_name: (driverOverridesByMap.get(item.map) === "vales" ? item.driverName : team.get(item.map).driverName),
      driver_source: (driverOverridesByMap.get(item.map) === "vales" ? "03.05.26" : "03.11.29"),
      vale_references: item.titleNumbers,
      amount_cents: item.amountCents,
      recipients: documents.filter(doc => doc.map_number === item.map).map(doc => ({
        code: doc.recipient_code, name: doc.recipient_name, role: doc.recipient_role,
        amount_cents: doc.amount_cents
      }))
    })),
    documents
  };
}

const DEFAULT_PRINTER_LABEL = "Impressora padrão do Windows";

function buildSumatraPrintArgs(documentPath) {
  return [
    "-print-to-default",
    "-silent",
    "-print-settings", "1x,fit,paper=A4",
    String(documentPath)
  ];
}

async function openPrintPreview(documentPath) {
  if (process.platform !== "win32") {
    throw new Error("A pré-visualização de impressão deve ser aberta no Windows do computador ADM.");
  }
  const absolutePath = path.resolve(String(documentPath || ""));
  if (!absolutePath || !fs.existsSync(absolutePath)) {
    throw new Error("Arquivo consolidado não localizado para abrir a pré-visualização.");
  }
  await new Promise((resolve, reject) => {
    const child = spawn("explorer.exe", [absolutePath], {
      detached: true,
      windowsHide: false,
      stdio: "ignore"
    });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
  return { opened: true, viewer: "Navegador padrão do Windows", path: absolutePath };
}

async function printDocuments(documents, rootDir) {
  if (process.platform !== "win32") throw new Error("Impressão automática exige Windows no computador ADM.");
  const sumatra = path.join(rootDir, "printer", "SumatraPDF.exe");
  if (!fs.existsSync(sumatra)) {
    throw new Error("O componente de impressão SumatraPDF não está incluído no pacote local do agente. Atualize o Agente ADM.");
  }
  const results = [];
  for (const document of documents) {
    if (!document || !document.path || !fs.existsSync(document.path)) {
      throw new Error("PDF PCF não localizado para o mapa " + (document && document.map_number || "—") + ".");
    }
    const result = spawnSync(sumatra, buildSumatraPrintArgs(document.path), {
      windowsHide: true, encoding: "utf8", timeout: 90000
    });
    if (result.error) {
      throw new Error("Falha ao iniciar a impressão do mapa " + document.map_number + ": " + result.error.message);
    }
    if (result.status !== 0) {
      const descriptions = {
        2: "arquivo PDF não pôde ser aberto",
        3: "documento bloqueia impressão",
        4: "impressora padrão não está disponível",
        5: "driver ou dispositivo da impressora falhou",
        6: "impressão bloqueada por política"
      };
      throw new Error("Falha ao enviar o PCF de " + document.recipient_name +
        " para a impressora padrão (código " + result.status + ": " +
        (descriptions[result.status] || "erro de impressão") + ").");
    }
    results.push({
      file_name: document.file_name,
      map_number: document.map_number,
      recipient_code: document.recipient_code,
      recipient_name: document.recipient_name,
      printer: DEFAULT_PRINTER_LABEL
    });
  }
  return { printer: DEFAULT_PRINTER_LABEL, submitted_count: results.length, results };
}

module.exports = {
  preparePcfDocuments,
  printDocuments,
  openPrintPreview,
  buildSumatraPrintArgs,
  readVales,
  readTeam,
  findDriverConflicts,
  buildPrintPreviewHtml,
  buildDuplexPrintPages,
  makePdf,
  extractPromaxPages,
  moneyBR,
  parseMoneyCents
};
