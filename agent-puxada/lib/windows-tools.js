"use strict";

const fs = require("fs");
const path = require("path");

function resolveWindowsSystemTool(executableName, env, architecture, fileExists) {
  const name = String(executableName || "").trim();
  if (!/^[A-Za-z0-9._-]+$/.test(name)) {
    throw new Error("Nome de ferramenta do Windows inválido.");
  }
  const environment = env || process.env;
  const arch = architecture || process.arch;
  const exists = fileExists || fs.existsSync;
  const root = String(environment.SystemRoot || environment.windir || "C:\\Windows")
    .replace(/[\\/]+$/, "");
  const nativeDirectory = arch === "ia32" && environment.PROCESSOR_ARCHITEW6432
    ? "Sysnative"
    : "System32";
  const directories = [...new Set([nativeDirectory, "System32"])];
  const candidates = directories.map(directory =>
    path.win32.join(root, directory, name)
  );
  for (const candidate of candidates) {
    if (exists(candidate)) return candidate;
  }
  throw new Error(
    name + " não encontrado no Windows ADM. Caminhos verificados: " +
    candidates.join(" | ")
  );
}

function parseDefaultPrinterRegistryOutput(output) {
  const line = String(output || "").split(/\r?\n/)
    .find(value => /^\s*Device\s+REG_SZ\s+/i.test(value));
  if (!line) {
    throw new Error("O Windows não informou uma impressora padrão para este usuário.");
  }
  const raw = line.replace(/^\s*Device\s+REG_SZ\s+/i, "").trim();
  const winspool = raw.match(/^(.*?),\s*winspool\s*,/i);
  const printer = (winspool ? winspool[1] : raw.split(",")[0]).trim();
  if (!printer) {
    throw new Error("O nome da impressora padrão retornado pelo Windows está vazio.");
  }
  return printer;
}

module.exports = { resolveWindowsSystemTool, parseDefaultPrinterRegistryOutput };
