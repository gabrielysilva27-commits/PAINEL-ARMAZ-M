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

const shortcutFlow = section("static bool EnterShortcut(HWND hwnd", "static BOOL CALLBACK Find031120Window");
assert.match(shortcutFlow, /SetShortcutValue/);
assert.match(shortcutFlow, /InvokeShortcutButton/);
assert.doesNotMatch(shortcutFlow, /ClickPoint|SendInput|Key\(/);

assert.match(source, /shortcut-no-report-window:visible=/);
assert.match(source, /:minimized=/);

console.log("native-window-safety: UIA-only shortcut, no synthetic focus/minimize calls OK");
