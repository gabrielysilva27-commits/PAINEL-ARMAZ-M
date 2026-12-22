const test = require("node:test");
const assert = require("node:assert/strict");
const desktopGate = require("../lib/desktop-gate");

test("desktop gate requires an unlocked desktop", () => {
  assert.equal(desktopGate.status({
    desktopUnlocked: () => false,
    idleMilliseconds: () => 60000
  }, 30000), "desktop-locked");
});

test("desktop gate waits when idle time is unknown or below threshold", () => {
  assert.equal(desktopGate.status({
    desktopUnlocked: () => true,
    idleMilliseconds: () => null
  }, 30000), "desktop-active");
  assert.equal(desktopGate.status({
    desktopUnlocked: () => true,
    idleMilliseconds: () => 29999
  }, 30000), "desktop-active");
});

test("desktop gate accepts exactly the required idle threshold", () => {
  assert.equal(desktopGate.status({
    desktopUnlocked: () => true,
    idleMilliseconds: () => 30000
  }, 30000), "ready");
});

test("desktop gate fails closed when native checks throw", () => {
  assert.equal(desktopGate.status({
    desktopUnlocked: () => { throw new Error("desktop probe failed"); },
    idleMilliseconds: () => 60000
  }, 30000), "desktop-locked");
  assert.equal(desktopGate.status({
    desktopUnlocked: () => true,
    idleMilliseconds: () => { throw new Error("idle probe failed"); }
  }, 30000), "desktop-active");
});


test("PCF_PRINT and PCF_GENERATE are background-safe tasks", () => {
  assert.equal(desktopGate.requiresIdleDesktop("PCF_PRINT"), false);
  assert.equal(desktopGate.requiresIdleDesktop("PCF_GENERATE"), false);
  assert.equal(desktopGate.requiresIdleDesktop("03.05.26"), true);
  assert.equal(desktopGate.requiresIdleDesktop("03.11.29"), true);
  assert.equal(desktopGate.requiresIdleDesktop("03.03.22"), true);
});
