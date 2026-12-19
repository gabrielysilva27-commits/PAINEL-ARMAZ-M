// 03.11.29 - Escala de Equipe.
static BOOL CALLBACK FindTeamRosterWindow(HWND hwnd, LPARAM raw) {
  const std::wstring windowClass = ClassName(hwnd);
  if (!IsWindowVisible(hwnd) ||
      (windowClass != L"Chrome_WidgetWin_1" && windowClass != L"IEFrame")) return TRUE;
  wchar_t title[512] = {};
  GetWindowTextW(hwnd, title, 512);
  const std::wstring name = NormalizeProbeLabel(title);
  if (name.find(L"escaladeequipe") == std::wstring::npos &&
      name.find(L"031129") == std::wstring::npos) return TRUE;
  HWND* chosen = reinterpret_cast<HWND*>(raw);
  if (!*chosen || HasForeground(hwnd) ||
      (!IsWindowEnabled(*chosen) && IsWindowEnabled(hwnd))) *chosen = hwnd;
  return TRUE;
}

static thread_local std::wstring TEAM_ROSTER_ISSUE;

static bool SelectTeamRosterGeneral(const VisibleControl& control) {
  TEAM_ROSTER_ISSUE = L"classification-read";
  if (NormalizeReportLabel(Read031120Value(control)) == L"geral") return true;

  TEAM_ROSTER_ISSUE = L"classification-select";
  if (!ClickControl(control) ||
      !Key(VK_HOME) || !Key(VK_HOME,true) ||
      !Key('G') || !Key('G',true) ||
      !Key(VK_RETURN) || !Key(VK_RETURN,true)) return false;
  Sleep(180);
  TEAM_ROSTER_ISSUE = L"classification-verify:" + NormalizeReportLabel(Read031120Value(control));
  return NormalizeReportLabel(Read031120Value(control)) == L"geral";
}

static bool FillTeamRoster(HWND hwnd, const std::wstring* values) {
  TEAM_ROSTER_ISSUE = L"window";
  RECT window = {};
  if (!GetWindowRect(hwnd, &window)) return false;
  const int width = window.right-window.left;
  if (width < 700 || window.bottom-window.top < 500) {
    TEAM_ROSTER_ISSUE = L"window-size";
    return false;
  }

  auto controls = ControlsWithMsaa(hwnd);
  bool hasVisualize = false;
  const VisibleControl* back = nullptr;
  for (const auto& c : controls) {
    if (IsVisualizeAction(c)) hasVisualize = true;
    if (IsReportButton(c) && NormalizeReportLabel(c.name) == L"voltar") back = &c;
  }
  if (!hasVisualize && back) {
    TEAM_ROSTER_ISSUE = L"return-to-filter";
    if (!ClickControl(*back)) return false;
    Sleep(1000);
    controls = ControlsWithMsaa(hwnd);
  }

  std::vector<const VisibleControl*> combos;
  std::vector<const VisibleControl*> classificationLabels;
  for (const auto& c : controls) {
    if (c.type == UIA_ComboBoxControlTypeId ||
        c.legacyRole == ROLE_SYSTEM_COMBOBOX) {
      if (c.rect.left < window.left + width/2 &&
          c.rect.top > window.top + 100 &&
          c.rect.top < window.top + 450) {
        const bool duplicate = std::any_of(combos.begin(),combos.end(),[&](const VisibleControl* p) {
          return p->rect.left==c.rect.left && p->rect.top==c.rect.top &&
              p->rect.right==c.rect.right && p->rect.bottom==c.rect.bottom;
        });
        if (!duplicate) combos.push_back(&c);
      }
    } else if (NormalizeReportLabel(c.name).find(L"classificacao") != std::wstring::npos) {
      classificationLabels.push_back(&c);
    }
  }

  const VisibleControl* classification = nullptr;
  int bestDistance = 1000000;
  for (const auto* label : classificationLabels) {
    for (const auto* combo : combos) {
      const int dy = abs((label->rect.top+label->rect.bottom) -
                         (combo->rect.top+combo->rect.bottom));
      const int dx = combo->rect.left-label->rect.right;
      if (dy <= 36 && dx >= -12 && dx <= 320 && dx < bestDistance) {
        classification = combo;
        bestDistance = dx;
      }
    }
  }
  if (!classification && combos.size()==1) classification=combos[0];
  if (!classification) {
    TEAM_ROSTER_ISSUE = L"classification-combo:" + std::to_wstring(combos.size()) +
        L":labels:" + std::to_wstring(classificationLabels.size());
    return false;
  }

  TEAM_ROSTER_ISSUE = L"classification-general";
  const VisibleControl classificationControl = *classification;
  if (!SelectTeamRosterGeneral(classificationControl)) return false;

  Sleep(180);
  controls = ControlsWithMsaa(hwnd);
  size_t dateLabels = 0;
  const auto dates = FieldsForReportKey(controls,L"data",2,&dateLabels);
  if (dates.size()!=2) {
    TEAM_ROSTER_ISSUE = L"date-pair:" + std::to_wstring(dates.size()) +
        L":labels:" + std::to_wstring(dateLabels);
    return false;
  }

  TEAM_ROSTER_ISSUE = L"date-from";
  if (!Fill031120Control(dates[0],values[0])) {
    TEAM_ROSTER_ISSUE = L"date-from:" + REPORT_INPUT_ISSUE;
    return false;
  }

  // Promax can rebuild the IE-mode accessibility tree after committing the
  // first date. Reacquire both controls before touching the second endpoint;
  // never reuse a stale MSAA/UIA rectangle for Data final.
  controls = ControlsWithMsaa(hwnd);
  size_t refreshedDateLabels = 0;
  const auto refreshedDates = FieldsForReportKey(
      controls,L"data",2,&refreshedDateLabels);
  if (refreshedDates.size()!=2) {
    TEAM_ROSTER_ISSUE = L"date-pair-refresh:" +
        std::to_wstring(refreshedDates.size()) + L":labels:" +
        std::to_wstring(refreshedDateLabels);
    return false;
  }
  if (Read031120Value(refreshedDates[0]) != values[0]) {
    TEAM_ROSTER_ISSUE = L"date-from-refresh-readback";
    return false;
  }

  TEAM_ROSTER_ISSUE = L"date-to";
  if (Read031120Value(refreshedDates[1]) != values[1] &&
      !Fill031120Control(refreshedDates[1],values[1])) {
    TEAM_ROSTER_ISSUE = L"date-to:" + REPORT_INPUT_ISSUE;
    return false;
  }

  // Verify against a fresh accessibility snapshot, not the controls retained
  // before the date fields were edited.
  controls = ControlsWithMsaa(hwnd);
  size_t verifiedDateLabels = 0;
  const auto verifiedDates = FieldsForReportKey(
      controls,L"data",2,&verifiedDateLabels);
  TEAM_ROSTER_ISSUE = L"verify-values";
  if (verifiedDates.size()!=2 ||
      NormalizeReportLabel(Read031120Value(classificationControl))!=L"geral" ||
      Read031120Value(verifiedDates[0])!=values[0] ||
      Read031120Value(verifiedDates[1])!=values[1]) {
    TEAM_ROSTER_ISSUE = L"verify-values:date-fields:" +
        std::to_wstring(verifiedDates.size()) + L":labels:" +
        std::to_wstring(verifiedDateLabels);
    return false;
  }

  const auto finalControls = ControlsWithMsaa(hwnd);
  const VisibleControl* visualize = nullptr;
  for (const auto& c : finalControls) {
    if (!IsVisualizeAction(c)) continue;
    if (!visualize || c.rect.top > visualize->rect.top) visualize=&c;
  }
  if (!visualize) {
    TEAM_ROSTER_ISSUE = L"visualize-button";
    return false;
  }
  TEAM_ROSTER_ISSUE = L"visualize-click";
  return ClickControl(*visualize);
}