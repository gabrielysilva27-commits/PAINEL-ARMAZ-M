"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { preparePcfDocuments, findDriverConflicts } = require("../lib/vales-pcf");

const vales = [
  "Mapa;Placa;Cod Mot/Aju;Nome Mot/Aju;Valor;NUMERO TITULO;Vale",
  "531036;RJM5A09;1.808;Wellington Coutinho TEXEIRA;44,96;957.150;77.150"
].join("\r\n");

const team = [
  "Mapa;Placa;Motorista;Nome Motorista;Ajudante 1;Nome Ajudante 1;Ajudante 2;Nome Ajudante 2",
  "531036;RJM5A09;9999;MOTORISTA DA ESCALA;;;;"
].join("\r\n");

const prestacao = [
  "PW02136R-t-Promax Web (052) Prestacao de Contas LIBERADA Mapa: 531.036 de 18/12/2026 19/12/2026 Pag. 1",
  "Conteudo do mapa 531036 - notas e clientes",
  "PW02136R-t-Promax Web (052) Prestacao de Contas LIBERADA Mapa: 531.036 de 18/12/2026 19/12/2026 Pag. 2",
  "Conteudo do mapa 531036 - vasilhame e resumo financeiro"
].join("\r\n");

const buffers = {
  vales: Buffer.from(vales, "latin1"),
  team: Buffer.from(team, "latin1"),
  prestacao: Buffer.from(prestacao, "latin1")
};

const conflicts = findDriverConflicts({ report_date: "2026-12-18" }, buffers);
assert.equal(conflicts.length, 1);
assert.equal(conflicts[0].map_number, "531036");
assert.equal(conflicts[0].plate, "RJM5A09");
assert.equal(conflicts[0].amount_cents, 4496);
assert.equal(conflicts[0].vales_driver.code, "1808");
assert.equal(conflicts[0].team_driver.code, "9999");
assert.equal(conflicts[0].vales_driver.name, "Wellington Coutinho TEXEIRA");
assert.equal(conflicts[0].team_driver.name, "MOTORISTA DA ESCALA");

function generate(choice) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pcf-driver-choice-"));
  try {
    return preparePcfDocuments({
      report_date: "2026-12-18",
      driver_overrides: choice ? [{ map_number: "531036", source: choice }] : []
    }, buffers, dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const defaultResult = generate(null);
const defaultDoc = defaultResult.documents.find(item => item.map_number === "531036");
assert.ok(defaultDoc);
assert.equal(defaultDoc.driver_code, "1808");
assert.equal(defaultDoc.driver_name, "Wellington Coutinho TEXEIRA");
assert.equal(defaultDoc.driver_source, "03.05.26");

assert.throws(() => generate("invalid"), /Seleção de motorista inválida/i);

const valesResult = generate("vales");
const valesDoc = valesResult.documents.find(item => item.map_number === "531036");
assert.ok(valesDoc);
assert.equal(valesDoc.driver_code, "1808");
assert.equal(valesDoc.driver_name, "Wellington Coutinho TEXEIRA");
assert.equal(valesDoc.driver_source, "03.05.26");
assert.equal(valesDoc.recipient_code, "1808");

const teamResult = generate("team");
const teamDoc = teamResult.documents.find(item => item.map_number === "531036");
assert.ok(teamDoc);
assert.equal(teamDoc.driver_code, "9999");
assert.equal(teamDoc.driver_name, "MOTORISTA DA ESCALA");
assert.equal(teamDoc.driver_source, "03.11.29");
assert.equal(teamDoc.recipient_code, "9999");

process.stdout.write("PCF driver conflict resolution with default Vales preference: OK\n");
