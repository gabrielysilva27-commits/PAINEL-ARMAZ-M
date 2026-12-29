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

// The Control Tower reports need their own Edge download bars included in the
// native Save dialog scan, or the agent clicks Export but never confirms Save.
const downloadWindows = section("static BOOL CALLBACK FindReportForDownload", "static bool ClickPdfViewerSave");
assert.match(downloadWindows, /NormalizeProbeLabel\(title\)/);
assert.match(downloadWindows, /relatoriodevales/);
assert.match(downloadWindows, /030526/);
assert.match(downloadWindows, /escaladeequipe/);
assert.match(downloadWindows, /031129/);
assert.ok(downloadWindows.includes('name.find(L".csv")'));
assert.ok(downloadWindows.includes('name.find(L".pdf")'));

const saveDialog = section("static std::wstring SaveDialog", "static napi_value Act");
assert.match(saveDialog, /EnumWindows\(FindReportForDownload/);
assert.match(saveDialog, /InvokeDownloadBarSave/);
assert.match(saveDialog, /ClickPdfViewerSave/);

const rosterSource = fs.readFileSync(
  path.join(__dirname, "..", "native", "team_roster_report.inc"),
  "utf8"
);
assert.match(rosterSource, /refreshedDateLabels/);
assert.match(rosterSource, /date-pair-refresh/);
assert.match(rosterSource, /verifiedDates/);
assert.match(rosterSource, /TEAM_ROSTER_ISSUE = L"date-to:" \+ REPORT_INPUT_ISSUE \+/);
assert.match(rosterSource, /L":before=" \+ dateToRead/);
assert.match(rosterSource, /L":rect="/);
const reportInput = section("static IUIAutomationElement* FindReportInputElement", "static bool ReadMsaaOptionState");
assert.match(reportInput, /get_ControlViewWalker/);
assert.match(reportInput, /GetParentElement/);
assert.match(reportInput, /UIA_EditControlTypeId/);
assert.match(reportInput, /ROLE_SYSTEM_TEXT/);
assert.match(reportInput, /editable-parent-found/);
assert.match(reportInput, /uia-value-pattern-unavailable/);
assert.match(reportInput, /keyboard-click-failed/);

const promaxSource = fs.readFileSync(
  path.join(__dirname, "..", "lib", "promax.js"),
  "utf8"
);
assert.match(promaxSource, /recentDownloadNames\(since\)/);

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

const homeTarget = section("static BOOL CALLBACK FindTarget", "static bool Key");
assert.match(homeTarget, /NormalizeProbeLabel\(title\)/);
assert.match(homeTarget, /relatoriodevales/);
assert.match(homeTarget, /escaladeequipe/);
assert.match(homeTarget, /target->home && controlTowerReportWindow/);

assert.match(source, /shortcut-no-report-window:visible=/);
assert.match(source, /:minimized=/);

console.log("native-window-safety: UIA-only shortcut, no synthetic focus/minimize calls OK");


// The 03.11.29 Data Inicial/Data Final controls are adjacent on one row.
// Keep the two-field selection constrained to that row to avoid selecting
// the Mapa, Placa or Região fields lower in the form.
const rosterPair = fs.readFileSync(
  path.join(__dirname, "..", "native", "team_roster_report.inc"),
  "utf8"
);
assert.match(rosterPair, /FindTeamRosterDatePair/);
assert.match(rosterPair, /fieldCenterY - labelCenterY/);
assert.match(rosterPair, /horizontalGap > 440/);
assert.match(rosterPair, /gap>30/);
assert.match(rosterPair, /date-to:/);
assert.match(rosterPair, /before=/);
assert.match(rosterPair, /same-row-inputs/);


const prestacaoSource = fs.readFileSync(
  path.join(__dirname, "..", "native", "prestacao_contas_report.inc"),
  "utf8"
);
assert.match(prestacaoSource, /FindPrestacaoContasWindow/);
assert.match(prestacaoSource, /030322/);
assert.match(prestacaoSource, /FindPrestacaoPair/);
assert.match(prestacaoSource, /FindPrestacaoSingle/);
assert.match(prestacaoSource, /L"liberados",true,true/);
assert.match(prestacaoSource, /L"listadescartavel",false,false/);
assert.match(prestacaoSource, /L"listaprodutos",false,true/);
assert.match(prestacaoSource, /L"somenteresumo",false,false/);
assert.match(prestacaoSource, /L"mapasatualizados",false,true/);
assert.match(prestacaoSource, /verify-all-fields/);
assert.match(prestacaoSource, /visualize-click/);
assert.match(source, /FindPrestacaoContasWindow/);
assert.match(source, /filters030322/);
assert.match(source, /save030322/);
assert.match(source, /ClickPrestacaoSave/);
assert.match(source, /SelectSaveAsFileType/);
assert.match(source, /UIA_ListItemControlTypeId/);
assert.match(promaxSource, /async function export030322/);
assert.match(promaxSource, /map_status:"Liberados"/);

assert.match(homeTarget, /reldeprestacaodecontas/);
assert.match(homeTarget, /030322/);
assert.match(downloadWindows, /reldeprestacaodecontas/);
assert.match(downloadWindows, /030322/);

assert.match(prestacaoSource, /std::max\(0,static_cast<int>\(gap\)\)/);
assert.match(prestacaoSource, /std::max\(0,static_cast<int>\(row\[i\]\.rect\.left-label\.rect\.right\)\)/);

const prestacaoJs = promaxSource.slice(
  promaxSource.indexOf("async function export030322"),
  promaxSource.indexOf("async function export031129")
);
assert.ok(prestacaoJs.includes(String.raw`/^\d{4}-\d{2}-\d{2}$/`));
assert.match(prestacaoJs, /action\("save030322"/);
assert.match(prestacaoJs, /existingEdge\.saveDialog\(item\.target\)/);
assert.match(prestacaoJs, /030322_prestacao_.*\.csv/);
assert.match(prestacaoJs, /030322_prestacao_.*\.pdf/);
assert.match(prestacaoJs, /subarray\(0, 5\).*%PDF-/);
assert.match(prestacaoJs, /SAVE_NOT_CAPTURED/);
assert.ok(!prestacaoJs.includes("pcf030322"));
assert.ok(!prestacaoJs.includes("csv030322"));
assert.ok(!prestacaoJs.includes("pdf030322"));
assert.ok(!prestacaoJs.includes(String.raw`/^\\d{4}`));
assert.ok(!prestacaoJs.includes(String.raw`/\\.pcf`));


assert.match(prestacaoSource, /rel\\.deprestacaodecontas/);
assert.match(homeTarget, /rel\\.deprestacaodecontas/);
assert.match(downloadWindows, /rel\\.deprestacaodecontas/);
assert.match(prestacaoSource, /windowClass != L"IEFrame"/);


// 03.03.22: the report form can omit radio/checkbox nodes from the UIA tree.
// Geometry fallbacks must be constrained to the screenshot-confirmed controls
// and retain native role/state verification before and after any click.
assert.match(prestacaoSource, /xRatio=0\.109; yRatio=0\.633/);
assert.match(prestacaoSource, /xRatio=0\.260/);
assert.match(prestacaoSource, /option==L"listadescartavel".*yRatio=0\.540/s);
assert.match(prestacaoSource, /option==L"listaprodutos".*yRatio=0\.579/s);
assert.match(prestacaoSource, /option==L"somenteresumo".*yRatio=0\.618/s);
assert.match(prestacaoSource, /option==L"mapasatualizados".*yRatio=0\.659/s);
assert.match(prestacaoSource, /ReadOCPOptionState\(hwnd,control,&actual\)/);
assert.match(source, /stage == L"shortcut030322"\) \? 12 : 1/);

assert.match(prestacaoSource, /SetPrestacaoOption\(hwnd,controls,L"listadescartavel",false,false,window\)/);
assert.match(prestacaoSource, /SetPrestacaoOption\(hwnd,controls,L"listaprodutos",false,true,window\)/);
assert.match(prestacaoSource, /SetPrestacaoOption\(hwnd,controls,L"somenteresumo",false,false,window\)/);
assert.match(prestacaoSource, /SetPrestacaoOption\(hwnd,controls,L"mapasatualizados",false,true,window\)/);

assert.match(prestacaoSource, /ReadPrestacaoRadioPixel/);
assert.match(prestacaoSource, /GetPixel\(screen,centerX\+dx,centerY\+dy\)/);
assert.match(prestacaoSource, /dark>=9/);
assert.match(prestacaoSource, /SetPrestacaoRadioByPixel\(pixelControl,selected\)/);
assert.match(prestacaoSource, /geometryLiberados/);
assert.match(prestacaoSource, /geometry:liberados-label/);
assert.match(prestacaoSource, /FindPrestacaoLiberadosLabelAnchor/);
assert.match(prestacaoSource, /control\.name\.find\(L"geometry:liberados"\)==0/);
assert.match(prestacaoSource, /liberadosRadio && \(!setOk \|\| !readOk \|\| actual!=selected\)/);
assert.match(prestacaoSource, /option-pixel-verify:/);

assert.match(prestacaoSource, /label\.rect\.left-15/);
assert.match(prestacaoSource, /IsPrestacaoOptionLabel/);
assert.ok(prestacaoSource.includes("IsPrestacaoOptionLabel(label,key)"));
assert.ok(prestacaoSource.includes("ROLE_SYSTEM_TEXT"));
assert.ok(prestacaoSource.includes("geometry:liberados-static-fallback"));
assert.ok(prestacaoSource.includes('L":control="+control.name'));
assert.match(prestacaoSource, /std::abs\\(yRatio-0\\.6252\\)/);

assert.match(prestacaoSource, /radio-pixel-verify-failed:before-dark=/);
assert.match(prestacaoSource, /after-dark=/);
assert.match(prestacaoSource, /center=/);

assert.match(prestacaoSource, /xRatio=0\.1115; yRatio=0\.6252/);
assert.match(prestacaoSource, /xRatio=0\.2625/);
assert.match(prestacaoSource, /option==L"listadescartavel".*yRatio=0\.5355/s);
assert.match(prestacaoSource, /option==L"listaprodutos".*yRatio=0\.5745/s);
assert.match(prestacaoSource, /option==L"somenteresumo".*yRatio=0\.6135/s);
assert.match(prestacaoSource, /option==L"mapasatualizados".*yRatio=0\.6545/s);

assert.match(prestacaoSource, /ReadPrestacaoCheckPixel/);
assert.match(prestacaoSource, /dark>=3/);
assert.match(prestacaoSource, /SetPrestacaoCheckByPixel\(control,selected\)/);
assert.match(prestacaoSource, /geometricFallback && !radio/);
assert.match(prestacaoSource, /checkbox-pixel-verify-failed/);
