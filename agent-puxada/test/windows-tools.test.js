"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  resolveWindowsSystemTool,
  parseDefaultPrinterRegistryOutput
} = require("../lib/windows-tools");

const regPath = "C:\\Windows\\System32\\reg.exe";
const tarPath = "C:\\Windows\\System32\\tar.exe";
const sysnativeTar = "C:\\Windows\\Sysnative\\tar.exe";

assert.equal(
  resolveWindowsSystemTool("reg.exe", { SystemRoot: "C:\\Windows" }, "x64", candidate => candidate === regPath),
  regPath
);
assert.equal(
  resolveWindowsSystemTool("tar.exe", { SystemRoot: "C:\\Windows", PROCESSOR_ARCHITEW6432: "AMD64" }, "ia32", candidate => candidate === sysnativeTar),
  sysnativeTar
);
assert.equal(
  resolveWindowsSystemTool("tar.exe", { SystemRoot: "C:\\Windows", PROCESSOR_ARCHITEW6432: "AMD64" }, "ia32", candidate => candidate === tarPath),
  tarPath
);
assert.throws(
  () => resolveWindowsSystemTool("tar.exe", { SystemRoot: "C:\\Windows" }, "x64", () => false),
  /tar.exe não encontrado/
);
assert.throws(
  () => resolveWindowsSystemTool("../tar.exe", { SystemRoot: "C:\\Windows" }, "x64", () => true),
  /Nome de ferramenta/
);

const registryOutput = [
  "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Windows",
  "    Device    REG_SZ    HP LaserJet M608,winspool,Ne03:"
].join("\r\n");
assert.equal(parseDefaultPrinterRegistryOutput(registryOutput), "HP LaserJet M608");
assert.equal(
  parseDefaultPrinterRegistryOutput("Device    REG_SZ    Microsoft Print to PDF,winspool,PORTPROMPT:"),
  "Microsoft Print to PDF"
);
assert.throws(
  () => parseDefaultPrinterRegistryOutput(""),
  /não informou uma impressora padrão/
);

const pcfSource = fs.readFileSync(path.join(__dirname, "..", "lib", "vales-pcf.js"), "utf8");
// O PCF usa o SumatraPDF empacotado e envia a impressão à impressora padrão.
// Os helpers de resolução de ferramentas são testados acima, mas o caminho
// produtivo não depende de reg.exe nem de tar.exe.
assert.match(pcfSource, /path\.join\(rootDir, "printer", "SumatraPDF\.exe"\)/);
assert.match(pcfSource, /"-print-to-default"/);
assert.match(pcfSource, /spawnSync\(sumatra, buildSumatraPrintArgs\(document\.path\)/);
assert.doesNotMatch(pcfSource, /powershell\.exe|resolvePowerShellExe/i);

console.log("Windows printer lookup and Sumatra extraction avoid PowerShell: OK");
