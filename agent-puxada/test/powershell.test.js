"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { resolvePowerShellExe } = require("../lib/powershell");

const system32 = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";
const sysnative = "C:\\Windows\\Sysnative\\WindowsPowerShell\\v1.0\\powershell.exe";

assert.equal(
  resolvePowerShellExe(
    { SystemRoot: "C:\\Windows" },
    "x64",
    candidate => candidate === system32
  ),
  system32
);

assert.equal(
  resolvePowerShellExe(
    { SystemRoot: "C:\\Windows", PROCESSOR_ARCHITEW6432: "AMD64" },
    "ia32",
    candidate => candidate === sysnative
  ),
  sysnative
);

// If Sysnative is unavailable, keep a tested System32 fallback.
assert.equal(
  resolvePowerShellExe(
    { SystemRoot: "C:\\Windows", PROCESSOR_ARCHITEW6432: "AMD64" },
    "ia32",
    candidate => candidate === system32
  ),
  system32
);

assert.equal(
  resolvePowerShellExe(
    { windir: "D:\\Windows\\" },
    "x64",
    candidate => candidate === "D:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"
  ),
  "D:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"
);

assert.throws(
  () => resolvePowerShellExe({ SystemRoot: "C:\\Windows" }, "x64", () => false),
  /PowerShell não encontrado/
);

// Guard both Promax call sites against regressing to PATH-based executable lookup.
const promaxSource = fs.readFileSync(path.join(__dirname, "..", "lib", "promax.js"), "utf8");
const pcfSource = fs.readFileSync(path.join(__dirname, "..", "lib", "vales-pcf.js"), "utf8");
assert.match(promaxSource, /require\(["']\.\/powershell["']\)/);
assert.match(promaxSource, /spawnSync\(resolvePowerShellExe\(\)/);
assert.match(promaxSource, /const psExe=resolvePowerShellExe\(\)/);
assert.doesNotMatch(promaxSource, /spawnSync\(["']powershell\.exe["']/i);
assert.doesNotMatch(promaxSource, /path\.join\(process\.env\.SystemRoot[^\n]*powershell\.exe/i);
assert.match(pcfSource, /require\(["']\.\/powershell["']\)/);
assert.match(pcfSource, /resolvePowerShellExe\(\)/);

console.log("PowerShell path resolution shared by Promax and PCF printing: OK");
