"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { preparePcfDocuments, readVales, readTeam, findDriverConflicts, moneyBR, buildSumatraPrintArgs, extractPromaxPages, buildDuplexPrintPages, buildPrintPreviewHtml, makePdf } = require("../lib/vales-pcf");

const vales = [
  "Mapa;Placa;Cod Mot/Aju;Nome Mot/Aju;Valor;NUMERO TITULO;Vale",
  "531058;LUK3A78;1.015;LUCAS SOARES Pereira;117,99;957.154;77.143",
  "531036;RJM5A09;1.808;Wellington Coutinho TEXEIRA;44,96;957.150;77.150"
].join("\r\n");

const team = [
  "Mapa;Placa;Motorista;Nome Motorista;Ajudante 1;Nome Ajudante 1;Ajudante 2;Nome Ajudante 2",
  "531058;LUK3A78;1015;LUCAS SOARES Pereira;2110;IVAN dos Santos Araujo;2101;Guilherme Chaves RAMOS",
  "531036;RJM5A09;1808;Wellington Coutinho TEXEIRA;;;;"
].join("\r\n");

const prestacao = [
  "PW02136R-t-Promax Web (052) Prestacao de Contas LIBERADA Mapa: 531.058 de 18/12/2026 19/12/2026 Pag. 1",
  "Conteudo do mapa 531058 - notas e clientes",
  "PW02136R-t-Promax Web (052) Prestacao de Contas LIBERADA Mapa: 531.058 de 18/12/2026 19/12/2026 Pag. 2",
  "Conteudo do mapa 531058 - vasilhame e resumo financeiro",
  "PW02136R-t-Promax Web (052) Prestacao de Contas LIBERADA Mapa: 531.036 de 18/12/2026 19/12/2026 Pag. 3",
  "Conteudo do mapa 531036 - notas e clientes",
  "PW02136R-t-Promax Web (052) Prestacao de Contas LIBERADA Mapa: 531.036 de 18/12/2026 19/12/2026 Pag. 4",
  "Conteudo do mapa 531036 - vasilhame e resumo financeiro"
].join("\r\n");


function testDriverConflictDefaultsToValesAndAllowsExplicitTeamChoice() {
  const mismatchedTeam = team.replace(
    "531036;RJM5A09;1808;Wellington Coutinho TEXEIRA;;;;",
    "531036;RJM5A09;9999;MOTORISTA DA ESCALA;;;;"
  );
  const buffers = {
    vales: Buffer.from(vales, "latin1"),
    team: Buffer.from(mismatchedTeam, "latin1"),
    prestacao: Buffer.from(prestacao, "latin1")
  };
  const conflicts = findDriverConflicts({ report_date: "2026-12-18" }, buffers);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].map_number, "531036");
  assert.equal(conflicts[0].vales_driver.code, "1808");
  assert.equal(conflicts[0].team_driver.code, "9999");
  assert.equal(conflicts[0].vales_driver.name, "Wellington Coutinho TEXEIRA");
  assert.equal(conflicts[0].team_driver.name, "MOTORISTA DA ESCALA");

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "pcf-driver-choice-"));
  try {
    // Política operacional: sem override, prevalece o motorista do 03.05.26.
    const defaultResult = preparePcfDocuments(
      { report_date: "2026-12-18" }, buffers, temp
    );
    const defaultDoc = defaultResult.documents.find(item => item.map_number === "531036");
    assert.ok(defaultDoc);
    assert.equal(defaultDoc.driver_code, "1808");
    assert.equal(defaultDoc.driver_name, "Wellington Coutinho TEXEIRA");
    assert.equal(defaultDoc.driver_source, "03.05.26");

    assert.throws(() => preparePcfDocuments({
      report_date: "2026-12-18",
      driver_overrides: [{ map_number: "531036", source: "invalid" }]
    }, buffers, temp), /Seleção de motorista inválida/i);

    const fromTeam = preparePcfDocuments({
      report_date: "2026-12-18",
      driver_overrides: [{ map_number: "531036", source: "team" }]
    }, buffers, temp);
    const teamDoc = fromTeam.documents.find(item => item.map_number === "531036");
    assert.ok(teamDoc);
    assert.equal(teamDoc.driver_code, "9999");
    assert.equal(teamDoc.driver_name, "MOTORISTA DA ESCALA");
    assert.equal(teamDoc.driver_source, "03.11.29");
    assert.equal(teamDoc.recipient_code, "9999");
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
function testDuplicatePagesAreRemovedWithoutDroppingContinuations() {
  const report = [
    "PW02136R-t-Promax Web (052) Prestacao de Contas LIBERADA Mapa: 531.058 de 19/12/2026 21/12/2026 Pag. 19",
    "Linha de detalhe A do mapa 531058",
    "Linha de detalhe B do mapa 531058",
    "PW02136R-t-Promax Web (052) Prestacao de Contas LIBERADA Mapa: 531.058 de 19/12/2026 21/12/2026 Pag. 20",
    "Linha de detalhe A do mapa 531058",
    "Linha de detalhe B do mapa 531058",
    "PW02136R-t-Promax Web (052) Prestacao de Contas LIBERADA Mapa: 531.058 de 19/12/2026 21/12/2026 Pag. 21",
    "Linha de continuação C do mapa 531058",
    "Linha de continuação D do mapa 531058"
  ].join("\r\n");
  const pages = extractPromaxPages(Buffer.from(report, "latin1")).get("531058");
  assert.deepEqual(pages.map(page => page.pageNo), [19, 21]);
  assert.equal(pages.length, 2);
}

function testOddPageRecipientGetsBlankBackside() {
  const pagesByMap = new Map([["531058", [{pageNo: 19, lines: ["Página única do mapa"]}]]]);
  const pages = buildDuplexPrintPages([{
    map_number: "531058",
    recipient_code: "2110",
    recipient_name: "IVAN dos Santos Araujo",
    amount_cents: 5900
  }], pagesByMap);
  assert.equal(pages.length, 2);
  assert.equal(pages[0].blank, false);
  assert.equal(pages[1].blank, true);
  assert.equal(pages[1].recipient_code, "2110");
  const html = buildPrintPreviewHtml(pages, "2026-12-18");
  assert.match(html, /<section class="page blank"[^>]*data-blank="true"[^>]*><\/section>/);
  assert.doesNotMatch(html, /data-blank="true"[^>]*>\s*<header>/);

  const pdfPath = path.join(os.tmpdir(), "pcf-duplex-blank-" + process.pid + ".pdf");
  makePdf([["Página da frente"], []], ["Recebedor", ""], pdfPath);
  const pdfText = fs.readFileSync(pdfPath, "latin1");
  const streams = [...pdfText.matchAll(/stream\n([\s\S]*?)endstream/g)];
  assert.equal(streams.length, 2);
  assert.ok(streams[0][1].length > 0);
  assert.equal(streams[1][1], "");
  fs.rmSync(pdfPath, { force: true });
}

function run() {
  assert.deepEqual(buildSumatraPrintArgs("C:\\PCF\\mapa.pdf"), [
    "-print-to-default", "-silent", "-print-settings", "1x,fit,paper=A4", "C:\\PCF\\mapa.pdf"
  ]);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "pcf-auto-"));
  try {
    const result = preparePcfDocuments({
      report_date: "2026-12-18",
      source_vales_batch_id: "vales-source",
      source_team_batch_id: "team-source",
      source_prestacao_batch_id: "prestacao-source"
    }, {
      vales: Buffer.from(vales, "latin1"),
      team: Buffer.from(team, "latin1"),
      prestacao: Buffer.from(prestacao, "latin1")
    }, temp);

    assert.equal(result.map_count, 2);
    assert.equal(result.document_count, 3);
    assert.equal(result.vale_total_cents, 16295);
    assert.equal(result.assigned_total_cents, 16295);
    assert.deepEqual(result.maps.find(item => item.map_number === "531058").vale_references, ["957.154"]);
    assert.deepEqual(result.maps.find(item => item.map_number === "531036").vale_references, ["957.150"]);
    assert.deepEqual(result.documents.find(item => item.map_number === "531058").vale_references, ["957.154"]);
    assert.ok(!JSON.stringify(result.maps).includes("77.143"));
    assert.ok(!JSON.stringify(result.maps).includes("77.150"));
    assert.equal(result.print_preview.page_count, 6);
    assert.equal(result.print_preview.sheet_count, 3);
    assert.equal(result.print_preview.copies, 1);
    assert.equal(result.print_preview.duplex_mode, "long-edge");
    assert.equal(result.print_preview.pdf_file_name, "VALES_18-12-2026.pdf");
    assert.equal(result.print_preview.html_file_name, "VALES_18-12-2026.html");
    assert.equal(fs.readFileSync(result.print_preview.pdf_path).subarray(0,8).toString("ascii"), "%PDF-1.4");
    const previewText = fs.readFileSync(result.print_preview.pdf_path, "latin1");
    assert.match(previewText, /ViewerPreferences << \/NumCopies 1 \/Duplex \/DuplexFlipLongEdge >>/);
    // O gerador grava strings PDF como sequências hexadecimais WinAnsi, não como texto puro.
    const previewPdfText = [...previewText.matchAll(/<([0-9a-f]+)> Tj/gi)]
      .map(([, hex]) => Buffer.from(hex, "hex").toString("latin1"))
      .join("\\n");
    // O mapa 531058 é dividido entre os dois ajudantes; o 531036, sem ajudantes,
    // gera o PCF para o motorista. Confere os destinatários efetivos do desmembramento.
    assert.deepEqual(result.documents.map(item => item.recipient_name).sort(), [
      "Guilherme Chaves RAMOS", "IVAN dos Santos Araujo", "Wellington Coutinho TEXEIRA"
    ].sort());
    assert.match(previewPdfText, /Wellington Coutinho TEXEIRA/);
    assert.match(previewPdfText, /IVAN dos Santos Araujo/);
    assert.match(previewPdfText, /Guilherme Chaves RAMOS/);
    assert.doesNotMatch(previewPdfText, /LUCAS SOARES Pereira/);
    const pdfStreams = [...previewText.matchAll(/stream\n([\s\S]*?)endstream/g)];
    assert.equal(pdfStreams.length, 6);
    assert.match(pdfStreams[0][1], /\/F2/);
    assert.doesNotMatch(pdfStreams[1][1], /\/F2|0\.55 w/);
    const decodedPdfStreams = pdfStreams.map(([, stream]) =>
      [...stream.matchAll(/<([0-9a-f]+)> Tj/gi)]
        .map(([, hex]) => Buffer.from(hex, "hex").toString("latin1"))
        .join("\\n")
    );
    const continuationPages = decodedPdfStreams.filter((_, index) => index % 2 === 1);
    assert.ok(continuationPages.some(text => text.includes(
      "Conteudo do mapa 531036 - vasilhame e resumo financeiro"
    )));
    assert.ok(continuationPages.some(text => text.includes(
      "Conteudo do mapa 531058 - vasilhame e resumo financeiro"
    )));
    const html = fs.readFileSync(result.print_preview.html_path, "utf8");
    assert.match(html, /window\.print\(\)/);
    assert.match(html, /<title>VALES - 18\/12\/2026<\/title>/);
    assert.match(html, /Wellington Coutinho TEXEIRA/);
    assert.match(html, /IVAN dos Santos Araujo/);
    assert.match(html, /Guilherme Chaves RAMOS/);
    assert.doesNotMatch(html, /LUCAS SOARES Pereira/);
    assert.equal((html.match(/class="page"/g) || []).length, 6);
    // Há três recebedores: a identificação deve aparecer só nas três frentes.
    assert.equal((html.match(/<header>/g) || []).length, 3);
    const versoMapa = html.match(/data-source-page="2"[^>]*>([\s\S]*?)<\/section>/);
    assert.ok(versoMapa, "A segunda página do mapa deve existir.");
    assert.doesNotMatch(versoMapa[1], /<header>|<div class="rule">/);
    assert.match(html, /frente e verso, virar na borda longa e 1 cópia/i);
    assert.match(html, /\.page:last-of-type\{page-break-after:auto;break-after:auto\}/);
    assert.deepEqual(
      [...html.matchAll(/data-recipient="([^"]+)"/g)].map(match => match[1]),
      ["2110","2110","2101","2101","1808","1808"]
    );
    assert.equal((html.match(/data-blank="true"/g) || []).length, 0);

    const customizedSingle = preparePcfDocuments({
      report_date: "2026-12-18",
      source_vales_batch_id: "vales-source",
      source_team_batch_id: "team-source",
      source_prestacao_batch_id: "prestacao-source",
      pcf_customizations: [{
        map_number: "531058",
        recipients: [{ code: "2110", amount_cents: 11799 }]
      }]
    }, {
      vales: Buffer.from(vales, "latin1"),
      team: Buffer.from(team, "latin1"),
      prestacao: Buffer.from(prestacao, "latin1")
    }, temp);
    assert.equal(customizedSingle.document_count, 2);
    assert.equal(customizedSingle.assigned_total_cents, customizedSingle.vale_total_cents);
    assert.equal(customizedSingle.documents.filter(item => item.map_number === "531058").length, 1);
    assert.equal(customizedSingle.documents.find(item => item.map_number === "531058").recipient_code, "2110");
    assert.equal(customizedSingle.documents.find(item => item.map_number === "531058").amount_cents, 11799);
    assert.equal(customizedSingle.documents.find(item => item.map_number === "531036").recipient_role, "Motorista");
    assert.equal(customizedSingle.documents.find(item => item.map_number === "531036").amount_cents, 4496);

    const customizedSplit = preparePcfDocuments({
      report_date: "2026-12-18",
      pcf_customizations: [{
        map_number: "531058",
        recipients: [
          { code: "2110", amount_cents: 7000 },
          { code: "2101", amount_cents: 4799 }
        ]
      }]
    }, {
      vales: Buffer.from(vales, "latin1"),
      team: Buffer.from(team, "latin1"),
      prestacao: Buffer.from(prestacao, "latin1")
    }, temp);
    assert.equal(customizedSplit.documents.find(item => item.map_number === "531058" && item.recipient_code === "2110").amount_cents, 7000);
    assert.equal(customizedSplit.documents.find(item => item.map_number === "531058" && item.recipient_code === "2101").amount_cents, 4799);
    assert.equal(customizedSplit.assigned_total_cents, customizedSplit.vale_total_cents);

    assert.throws(() => preparePcfDocuments({
      report_date: "2026-12-18",
      pcf_customizations: [{
        map_number: "531058",
        recipients: [{ code: "2110", amount_cents: 7000 }]
      }]
    }, {
      vales: Buffer.from(vales, "latin1"),
      team: Buffer.from(team, "latin1"),
      prestacao: Buffer.from(prestacao, "latin1")
    }, temp), /precisam somar exatamente/);

    const firstMap = result.documents.filter(item => item.map_number === "531058");
    assert.equal(firstMap.length, 2);
    assert.equal(firstMap.find(item => item.recipient_code === "2110").amount_cents, 5900);
    assert.equal(firstMap.find(item => item.recipient_code === "2101").amount_cents, 5899);

    const noHelpers = result.documents.find(item => item.map_number === "531036");
    assert.equal(noHelpers.recipient_role, "Motorista");
    assert.equal(noHelpers.recipient_code, "1808");
    assert.equal(noHelpers.amount_cents, 4496);

    for (const doc of result.documents) {
      assert.equal(fs.readFileSync(doc.path).subarray(0, 8).toString("ascii"), "%PDF-1.4");
      assert.equal(doc.page_count, 2);
    }
    assert.equal(moneyBR(5900), "59,00");
    assert.equal(moneyBR(4496), "44,96");


    const nrTituloHeaders = [
      "Emissao","Vale","Cod Transportadora","Nome Transportadora","Placa",
      "Cod Mot/Aju","Nome Mot/Aju","Nr Conta","Vencimento","Valor","Percentual",
      "Caixa","Nr Titulo 1","Nr Titulo 2","Nr Titulo 3","Nr Titulo 4",
      "Nr Titulo 5","Nr Titulo 6","Nr Titulo 7","Nr Titulo 8","Nr Titulo 9",
      "Nr Titulo 10","Historico","Motivo","Mapa"
    ];
    const nrTituloRows = [
      ["21/12/2026","77.158","85.567","MAGNO BARCELLOS VENT","LRN5576","2.030","Magno BARCELLOS Vent","62","22/12/2026","134,88","55,72","0","958673","0","0","0","0","0","0","0","0","0","","04","531725"],
      ["21/12/2026","77.159","85.606","BRUNO BAPTISTA DE FR","RKE5B86","2.042","Bruno Baptista FRANÇ","63","22/12/2026","100,57","41,55","0","958675","0","0","0","0","0","0","0","0","0","","05","531726"],
      ["21/12/2026","77.160","85.489","ALEXSANDER ELIAS FER","LUJ9A05","1.988","ALEXSANDER Elias Fer","62","22/12/2026","6,60","2,73","0","958674","0","0","0","0","0","0","0","0","0","","06","531740"]
    ];
    const nrTituloCsv = [nrTituloHeaders.join(";"), ...nrTituloRows.map(row=>row.join(";"))].join("\r\n");
    const nrTituloParsed = readVales(Buffer.from(nrTituloCsv,"latin1"));
    assert.deepEqual(nrTituloParsed.map(item=>item.map), ["531725","531726","531740"]);
    assert.deepEqual(nrTituloParsed.map(item=>item.titleNumbers), [["958673"],["958675"],["958674"]]);
    assert.ok(!JSON.stringify(nrTituloParsed).includes("77.158"));
    assert.ok(!JSON.stringify(nrTituloParsed).includes("77.159"));
    assert.ok(!JSON.stringify(nrTituloParsed).includes("77.160"));

    const multiTitleCsv = [
      "Mapa;Placa;Cod Mot/Aju;Nome Mot/Aju;Valor;Nr Titulo 1;Nr Titulo 2;Nr Titulo 3;Vale",
      "531058;LUK3A78;1.015;LUCAS SOARES Pereira;117,99;958673;958674;0;77.143"
    ].join("\r\n");
    assert.deepEqual(readVales(Buffer.from(multiTitleCsv,"latin1"))[0].titleNumbers, ["958673","958674"]);

    const legacyValesWithoutTitleNumber = [
      "Mapa;Placa;Cod Mot/Aju;Nome Mot/Aju;Valor;Vale",
      "531058;LUK3A78;1.015;LUCAS SOARES Pereira;117,99;77.143"
    ].join("\\r\\n");
    assert.throws(() => preparePcfDocuments({
      report_date: "2026-12-18"
    }, {
      vales: Buffer.from(legacyValesWithoutTitleNumber, "latin1"),
      team: Buffer.from(team, "latin1"),
      prestacao: Buffer.from(prestacao, "latin1")
    }, temp), /sem número em NUMERO TITULO/);
    console.log("Geração de PCFs por mapa, rateio e motorista sem ajudantes: OK");
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

try {
  testDuplicatePagesAreRemovedWithoutDroppingContinuations();
  testOddPageRecipientGetsBlankBackside();
  testDriverConflictDefaultsToValesAndAllowsExplicitTeamChoice();
  run();
}
catch (error) {
  console.error(error);
  process.exitCode = 1;
}
