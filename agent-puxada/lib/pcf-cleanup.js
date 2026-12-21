"use strict";

const fs = require("fs");
const path = require("path");

function localDateKey(value) {
  const date = value instanceof Date ? value : new Date(value || Date.now());
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const part = type => parts.find(item => item.type === type)?.value || "";
  return part("year") + "-" + part("month") + "-" + part("day");
}

/**
 * Removes only temporary PCF artifacts from earlier São Paulo calendar days.
 * The PDF that the operator saves through the browser is outside these folders
 * and is intentionally never touched.
 */
function cleanupPcfArtifacts(agentRoot, now = new Date()) {
  const currentDay = localDateKey(now);
  const currentFolder = currentDay.replace(/-/g, "");
  let removedOutputDirs = 0;
  let removedPreviewFiles = 0;

  const outputRoot = path.join(agentRoot, "pcf-output");
  if (fs.existsSync(outputRoot)) {
    for (const entry of fs.readdirSync(outputRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^\d{8}$/.test(entry.name)) continue;
      if (entry.name >= currentFolder) continue;
      fs.rmSync(path.join(outputRoot, entry.name), { recursive: true, force: true });
      removedOutputDirs += 1;
    }
  }

  const previewRoot = path.resolve(agentRoot, "..", "data", "pcf-print-preview");
  if (fs.existsSync(previewRoot)) {
    for (const entry of fs.readdirSync(previewRoot, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const filePath = path.join(previewRoot, entry.name);
      const modifiedDay = localDateKey(fs.statSync(filePath).mtime);
      if (modifiedDay >= currentDay) continue;
      fs.rmSync(filePath, { force: true });
      removedPreviewFiles += 1;
    }
  }

  return { currentDay, removedOutputDirs, removedPreviewFiles };
}

function runDailyPcfCleanup(agentRoot, now = new Date()) {
  const currentDay = localDateKey(now);
  const dataRoot = path.resolve(agentRoot, "..", "data");
  const markerPath = path.join(dataRoot, "pcf-cleanup-date.txt");
  fs.mkdirSync(dataRoot, { recursive: true });
  let previousDay = "";
  try {
    previousDay = fs.readFileSync(markerPath, "utf8").trim();
  } catch (_) {
    previousDay = "";
  }

  // First launch initializes the marker without deleting files mid-day.
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(previousDay)) {
    fs.writeFileSync(markerPath, currentDay + "\\n", "utf8");
    return { currentDay, performed: false, initialized: true, removedOutputDirs: 0, removedPreviewFiles: 0 };
  }
  if (previousDay === currentDay) {
    return { currentDay, performed: false, initialized: false, removedOutputDirs: 0, removedPreviewFiles: 0 };
  }
  // Clock rollback should never trigger deletion of newer temporary files.
  if (previousDay > currentDay) {
    fs.writeFileSync(markerPath, currentDay + "\\n", "utf8");
    return { currentDay, performed: false, initialized: false, removedOutputDirs: 0, removedPreviewFiles: 0 };
  }

  const result = cleanupPcfArtifacts(agentRoot, now);
  fs.writeFileSync(markerPath, currentDay + "\\n", "utf8");
  return { ...result, performed: true, initialized: false };
}

module.exports = { localDateKey, cleanupPcfArtifacts, runDailyPcfCleanup };
