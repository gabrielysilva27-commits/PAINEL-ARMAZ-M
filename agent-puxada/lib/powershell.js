"use strict";

const fs = require("fs");
const path = require("path");

/**
 * Resolve Windows PowerShell using an absolute path.
 *
 * Sysnative is required when a 32-bit process runs on 64-bit Windows; from
 * that process, System32 is redirected to SysWOW64. System32 remains the
 * preferred path for native 64-bit processes.
 */
function resolvePowerShellExe(env, architecture, fileExists) {
  const environment = env || process.env;
  const arch = architecture || process.arch;
  const exists = fileExists || fs.existsSync;
  const root = String(environment.SystemRoot || environment.windir || "C:\\Windows")
    .replace(/[\\/]+$/, "");
  const nativeDirectory = arch === "ia32" && environment.PROCESSOR_ARCHITEW6432
    ? "Sysnative"
    : "System32";
  const executable = "WindowsPowerShell\\v1.0\\powershell.exe";
  const candidates = [
    path.win32.join(root, nativeDirectory, executable),
    path.win32.join(root, "System32", executable)
  ];

  for (const candidate of candidates) {
    if (exists(candidate)) return candidate;
  }

  throw new Error(
    "PowerShell não encontrado no Windows ADM. Caminhos verificados: " +
    candidates.join(" | ")
  );
}

module.exports = { resolvePowerShellExe };
