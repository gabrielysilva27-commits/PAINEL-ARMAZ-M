"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(
  path.join(__dirname, "..", "native", "existing_edge.cc"),
  "utf8"
);

function section(start, end) {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, "missing native section: " + start);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(to, -1, "missing native section end: " + end);
  return source.slice(from, to);
}

const focus = section("static bool FocusWindow(HWND hwnd)", "static bool ActivatePromaxTab");
assert.match(focus, /SetForegroundWindow\(hwnd\)/);
assert.doesNotMatch(focus, /ShowWindow|SW_RESTORE|SW_MINIMIZE|SetWindowPos|BringWindowToTop|SetActiveWindow|AttachThreadInput|VK_MENU|SendInput/);

const tabActivation = section("static bool ActivatePromaxTab(HWND hwnd)", "static bool ReadString");
assert.match(tabActivation, /UIA_SelectionItemPatternId/);
assert.doesNotMatch(tabActivation, /ClickPoint|SendInput|Key\(/);

const shortcutFinder = section("static ShortcutControls FindShortcutControls(HWND hwnd)", "static bool SetShortcutValue");
assert.match(shortcutFinder, /ControlsWithMsaa\(hwnd\)/);
assert.match(shortcutFinder, /control\.legacyRole == ROLE_SYSTEM_PUSHBUTTON/);
assert.match(shortcutFinder, /control\.legacyRole == ROLE_SYSTEM_TEXT/);
assert.match(shortcutFinder, /r\.right-r\.left >= 8 && r\.right-r\.left <= 120/);
assert.match(shortcutFinder, /ProbeShortcutButtonBesideField\(pointAutomation/);

const pointButtonAncestor = section("static bool GetShortcutPushButtonRect", "static void ProbeShortcutButtonBesideField");
assert.match(pointButtonAncestor, /get_ControlViewWalker/);
assert.match(pointButtonAncestor, /GetParentElement/);
assert.match(pointButtonAncestor, /IsShortcutPushButton\(current\)/);
assert.match(pointButtonAncestor, /get_CurrentBoundingRectangle/);

const pointProbe = section("static void ProbeShortcutButtonBesideField", "static ShortcutControls FindShortcutControls");
assert.match(pointProbe, /ElementFromPoint/);
assert.match(pointProbe, /GetShortcutPushButtonRect\(automation, element, &rect\)/);
assert.doesNotMatch(pointProbe, /ClickPoint|SendInput|Key\(/);

const shortcutSetter = section("static bool SetShortcutValue", "static bool InvokeShortcutButton");
assert.match(shortcutSetter, /UIA_ValuePatternId/);
assert.match(shortcutSetter, /UIA_LegacyIAccessiblePatternId/);
assert.match(shortcutSetter, /legacyRole == ROLE_SYSTEM_TEXT/);
assert.match(shortcutSetter, /legacyRole == ROLE_SYSTEM_COMBOBOX/);
assert.match(shortcutSetter, /legacy->SetValue/);

const pushButtonCheck = section("static bool IsShortcutPushButton", "static bool InvokeShortcutButton");
assert.match(pushButtonCheck, /ROLE_SYSTEM_PUSHBUTTON/);
assert.match(pushButtonCheck, /UIA_ButtonControlTypeId/);

const shortcutInvoker = section("static bool InvokeShortcutButton", "static bool EnterShortcut(HWND hwnd");
assert.match(shortcutInvoker, /UIA_InvokePatternId/);
assert.match(shortcutInvoker, /legacy->DoDefaultAction/);
assert.match(shortcutInvoker, /get_ControlViewWalker/);
assert.match(shortcutInvoker, /GetParentElement/);
assert.match(shortcutInvoker, /IsShortcutPushButton\(current\)/);
assert.match(shortcutInvoker, /buttonElement->GetCurrentPatternAs/);
assert.doesNotMatch(shortcutInvoker, /ClickPoint|SendInput|Key\(/);

const shortcutFlow = section("static bool EnterShortcut(HWND hwnd", "static BOOL CALLBACK Find031120Window");
assert.match(shortcutFlow, /SetShortcutValue/);
assert.match(shortcutFlow, /InvokeShortcutButton/);
assert.doesNotMatch(shortcutFlow, /ClickPoint|SendInput|Key\(/);

const act = section("static napi_value Act(", "static napi_value Init(");
assert.doesNotMatch(act, /target\.candidates/);

assert.match(source, /shortcut-no-report-window:visible=/);
assert.match(source, /:minimized=/);

console.log("native-window-safety: UIA-only shortcut, no synthetic focus/minimize calls OK");
