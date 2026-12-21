function status(edge, requiredMs) {
  const threshold = Number.isFinite(Number(requiredMs)) ? Math.max(0, Number(requiredMs)) : 30000;
  if (!edge || typeof edge.desktopUnlocked !== "function") return "desktop-locked";

  let unlocked = false;
  try {
    unlocked = edge.desktopUnlocked() === true;
  } catch (_) {
    return "desktop-locked";
  }
  if (!unlocked) return "desktop-locked";

  let idle = null;
  try {
    idle = typeof edge.idleMilliseconds === "function" ? edge.idleMilliseconds() : null;
  } catch (_) {
    return "desktop-active";
  }
  return Number.isFinite(idle) && idle >= threshold ? "ready" : "desktop-active";
}

function requiresIdleDesktop(routineCode) {
  return String(routineCode || "") !== "PCF_PRINT";
}

module.exports = { status, requiresIdleDesktop };
