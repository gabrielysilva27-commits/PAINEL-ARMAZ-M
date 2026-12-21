"use strict";

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { cleanupPcfArtifacts, localDateKey, runDailyPcfCleanup } = require("../lib/pcf-cleanup");

const beforeMidnight = new Date("2026-12-22T02:59:59.000Z");
const afterMidnight = new Date("2026-12-22T03:00:00.000Z");
assert.strictEqual(localDateKey(beforeMidnight), "2026-12-21");
assert.strictEqual(localDateKey(afterMidnight), "2026-12-22");

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "pcf-cleanup-"));
const agentRoot = path.join(temp, "agent-puxada");
const outputRoot = path.join(agentRoot, "pcf-output");
const dataRoot = path.join(temp, "data");
const previewRoot = path.join(dataRoot, "pcf-print-preview");
fs.mkdirSync(path.join(outputRoot, "20261220"), { recursive: true });
fs.writeFileSync(path.join(outputRoot, "20261220", "old.pdf"), "old");
fs.mkdirSync(path.join(outputRoot, "20261221"), { recursive: true });
fs.writeFileSync(path.join(outputRoot, "20261221", "today.pdf"), "today");
fs.mkdirSync(previewRoot, { recursive: true });
const oldPreview = path.join(previewRoot, "old-preview.html");
const todayPreview = path.join(previewRoot, "today-preview.html");
fs.writeFileSync(oldPreview, "old");
fs.writeFileSync(todayPreview, "today");
const oldTime = new Date("2026-12-21T14:00:00.000Z");
const todayTime = new Date("2026-12-22T14:00:00.000Z");
fs.utimesSync(oldPreview, oldTime, oldTime);
fs.utimesSync(todayPreview, todayTime, todayTime);

const result = cleanupPcfArtifacts(agentRoot, new Date("2026-12-22T15:00:00.000Z"));
assert.deepStrictEqual(result, {
  currentDay: "2026-12-22",
  removedOutputDirs: 2,
  removedPreviewFiles: 1
});
assert.strictEqual(fs.existsSync(path.join(outputRoot, "20261220")), false);
assert.strictEqual(fs.existsSync(path.join(outputRoot, "20261221")), false);
assert.strictEqual(fs.existsSync(oldPreview), false);
assert.strictEqual(fs.existsSync(todayPreview), true);

fs.rmSync(temp, { recursive: true, force: true });
const transitionTemp = fs.mkdtempSync(path.join(os.tmpdir(), "pcf-cleanup-transition-"));
const transitionAgent = path.join(transitionTemp, "agent-puxada");
const transitionOutput = path.join(transitionAgent, "pcf-output");
fs.mkdirSync(path.join(transitionOutput, "20261220"), { recursive: true });
fs.writeFileSync(path.join(transitionOutput, "20261220", "prior.pdf"), "prior");
const firstDay = runDailyPcfCleanup(transitionAgent, new Date("2026-12-21T15:00:00.000Z"));
assert.strictEqual(firstDay.initialized, true);
assert.strictEqual(firstDay.performed, false);
assert.strictEqual(fs.existsSync(path.join(transitionOutput, "20261220")), true);
const sameDay = runDailyPcfCleanup(transitionAgent, new Date("2026-12-21T20:00:00.000Z"));
assert.strictEqual(sameDay.performed, false);
const nextDay = runDailyPcfCleanup(transitionAgent, new Date("2026-12-22T03:00:00.000Z"));
assert.strictEqual(nextDay.performed, true);
assert.strictEqual(nextDay.removedOutputDirs, 1);
assert.strictEqual(fs.existsSync(path.join(transitionOutput, "20261220")), false);
assert.strictEqual(fs.readFileSync(path.resolve(transitionAgent, "..", "data", "pcf-cleanup-date.txt"), "utf8").trim(), "2026-12-22");
fs.rmSync(transitionTemp, { recursive: true, force: true });

console.log("pcf-cleanup.test.js: OK");
