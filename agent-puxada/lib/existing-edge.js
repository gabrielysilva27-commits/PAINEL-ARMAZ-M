let bridge;
try { bridge = require("./existing_edge.node"); } catch (_) { bridge = null; }

function available() { return !!bridge; }

function probe() {
  if (!bridge) return { available: false, ieModeSurfaces: 0, accessibleSurfaces: 0, promaxSurfaces: 0, reportWindows: 0, homeWindows: 0, uiaElements: 0, csvControls: 0, visualizeControls: 0 };
  try {
    const result = bridge.probe();
    return {
      available: true,
      ieModeSurfaces: Math.max(0, Number(result.ieModeSurfaces) || 0),
      accessibleSurfaces: Math.max(0, Number(result.accessibleSurfaces) || 0),
      promaxSurfaces: Math.max(0, Number(result.promaxSurfaces) || 0),
      reportWindows: Math.max(0, Number(result.reportWindows) || 0),
      homeWindows: Math.max(0, Number(result.homeWindows) || 0),
      shortcutControls: Math.max(0, Number(result.shortcutControls) || 0),
      uiaElements: Math.max(0, Number(result.uiaElements) || 0),
      csvControls: Math.max(0, Number(result.csvControls) || 0),
      visualizeControls: Math.max(0, Number(result.visualizeControls) || 0),
      count021101Windows: Math.max(0, Number(result.count021101Windows) || 0),
      countActivePromaxWindows: Math.max(0, Number(result.countActivePromaxWindows) || 0),
      countAreaLabels: Math.max(0, Number(result.countAreaLabels) || 0),
      countSectorLabels: Math.max(0, Number(result.countSectorLabels) || 0),
      countLocalLabels: Math.max(0, Number(result.countLocalLabels) || 0),
      countZoneLabels: Math.max(0, Number(result.countZoneLabels) || 0),
      countStreetLabels: Math.max(0, Number(result.countStreetLabels) || 0),
      countAisleLabels: Math.max(0, Number(result.countAisleLabels) || 0),
      countRackLabels: Math.max(0, Number(result.countRackLabels) || 0),
      countAddressLabels: Math.max(0, Number(result.countAddressLabels) || 0),
      countWarehouseLabels: Math.max(0, Number(result.countWarehouseLabels) || 0),
      countDepositLabels: Math.max(0, Number(result.countDepositLabels) || 0),
      countCountLabels: Math.max(0, Number(result.countCountLabels) || 0),
      windows:Array.isArray(result.windows)?result.windows.filter(x=>/^(?:OCP|HOME|STOCK|COUNT|OTHER):enabled=[01]:foreground=[01]:owner_enabled=[01]$/.test(x)).slice(0,20):[],
      layout: Array.isArray(result.layout) ? result.layout.filter(x => /^(?:H)?\d+:[ECKB]:-?\d+:-?\d+:\d+:\d+$/.test(x)).slice(0, 90) : []
    };
  } catch (_) {
    return { available: false, ieModeSurfaces: 0, accessibleSurfaces: 0, promaxSurfaces: 0, reportWindows: 0, homeWindows: 0, uiaElements: 0, csvControls: 0, visualizeControls: 0 };
  }
}

function idleMilliseconds() {
  if (!bridge || typeof bridge.idleMilliseconds !== "function") return null;
  try {
    const value = bridge.idleMilliseconds();
    return Number.isFinite(value) && value >= 0 ? value : null;
  } catch (_) { return null; }
}

function desktopUnlocked() {
  if (!bridge || typeof bridge.desktopUnlocked !== "function") return false;
  try { return bridge.desktopUnlocked() === true; } catch (_) { return false; }
}

function act(stage, values = {}) {
  if (stage === "save") throw new Error("EDGE_SAVE_REQUIRES_DIALOG");
  if (!bridge || typeof bridge.act !== "function") throw new Error("EDGE_NATIVE_ACTION_UNAVAILABLE");
  const result = bridge.act({ stage }, values);
  if (result !== "ok") throw new Error("EDGE_NATIVE_" + String(result || "unknown"));
}

// Confirm only the Edge download bar or a dedicated Windows save dialog.
function saveDialog(target) {
  if (!bridge || typeof bridge.act !== "function") throw new Error("EDGE_NATIVE_ACTION_UNAVAILABLE");
  const result = bridge.act({ stage: "save" }, { path: target });
  if (result !== "save-as-confirmed" && result !== "download-accepted-no-save-as" && result !== "download-bar-confirmed" && result !== "pdf-viewer-save-triggered")
    throw new Error("EDGE_SAVE_DIALOG: " + String(result || "unknown"));
  return result;
}

module.exports = { available, probe, act, saveDialog, idleMilliseconds, desktopUnlocked };
