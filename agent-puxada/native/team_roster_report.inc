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

// The 03.11.29 form has one "Data" label and two adjacent date inputs
// (Inicial on the left, Final on the right). Resolve that pair on the same
// visual row rather than allowing a nearby Mapa/Placa/Região field to win a
// generic nearest-label match.
static std::vector<VisibleControl> FindTeamRosterDatePair(
    const std::vector<VisibleControl>& controls, const RECT& window,
    size_t* labelMatches, size_t* inputMatches) {
  struct Candidate {
    int score;
    VisibleControl left;
    VisibleControl right;
  };
  std::vector<Candidate> pairs;
  *labelMatches = 0;
  *inputMatches = 0;

  for (const auto& label : controls) {
    if (!IsReportLabel(label) ||
        NormalizeReportLabel(label.name).find(L"data") == std::wstring::npos)
      continue;
    ++(*labelMatches);
    const int labelCenterY = (label.rect.top + label.rect.bottom) / 2;
    std::vector<VisibleControl> row;
    for (const auto& field : controls) {
      if (!IsReportInput(field)) continue;
      const int fieldWidth = field.rect.right - field.rect.left;
      const int fieldHeight = field.rect.bottom - field.rect.top;
      const int fieldCenterY = (field.rect.top + field.rect.bottom) / 2;
      const int horizontalGap = field.rect.left - label.rect.right;
      if (field.rect.left < window.left + (window.right-window.left)/2 ||
          fieldWidth < 70 || fieldWidth > 190 ||
          fieldHeight < 15 || fieldHeight > 48 ||
          std::abs(fieldCenterY - labelCenterY) > 28 ||
          horizontalGap < -8 || horizontalGap > 440 ||
          field.rect.left < window.left || field.rect.right > window.right ||
          field.rect.top < window.top || field.rect.bottom > window.bottom)
        continue;
      const bool duplicate = std::any_of(row.begin(), row.end(),
          [&](const VisibleControl& prior) {
            return std::abs(prior.rect.left-field.rect.left)<=2 &&
                std::abs(prior.rect.top-field.rect.top)<=2 &&
                std::abs(prior.rect.right-field.rect.right)<=2 &&
                std::abs(prior.rect.bottom-field.rect.bottom)<=2;
          });
      if (!duplicate) row.push_back(field);
    }
    *inputMatches = std::max(*inputMatches, row.size());
    std::sort(row.begin(), row.end(), [](const VisibleControl& a,
                                         const VisibleControl& b) {
      return a.rect.left < b.rect.left;
    });

    for (size_t i=0; i<row.size(); ++i) {
      for (size_t j=i+1; j<row.size(); ++j) {
        const int leftY=(row[i].rect.top+row[i].rect.bottom)/2;
        const int rightY=(row[j].rect.top+row[j].rect.bottom)/2;
        const int gap=row[j].rect.left-row[i].rect.right;
        if (std::abs(leftY-rightY)>8 || gap<0 || gap>30) continue;
        const int pairCenterY=(leftY+rightY)/2;
        const int score=std::abs(pairCenterY-labelCenterY)*100+
            std::abs(gap-10)+std::abs(row[i].rect.left-label.rect.right);
        pairs.push_back({score,row[i],row[j]});
      }
    }
  }

  if (pairs.empty()) return {};
  std::sort(pairs.begin(),pairs.end(),[](const Candidate& a,const Candidate& b) {
    return a.score < b.score;
  });
  return {pairs.front().left,pairs.front().right};
}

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
  size_t dateLabels = 0, dateInputs = 0;
  const auto dates = FindTeamRosterDatePair(
      controls,window,&dateLabels,&dateInputs);
  if (dates.size()!=2) {
    TEAM_ROSTER_ISSUE = L"date-pair:labels:" +
        std::to_wstring(dateLabels) + L":same-row-inputs:" +
        std::to_wstring(dateInputs);
    return false;
  }

  TEAM_ROSTER_ISSUE = L"date-from";
  if (!Fill031120Control(dates[0],values[0])) {
    TEAM_ROSTER_ISSUE = L"date-from:" + REPORT_INPUT_ISSUE +
        L":rect=" + std::to_wstring(dates[0].rect.left) + L"," +
        std::to_wstring(dates[0].rect.top) + L"," +
        std::to_wstring(dates[0].rect.right) + L"," +
        std::to_wstring(dates[0].rect.bottom);
    return false;
  }

  // Promax can rebuild the IE-mode accessibility tree after committing the
  // first date. Reacquire both controls before touching the second endpoint;
  // never reuse a stale MSAA/UIA rectangle for Data final.
  controls = ControlsWithMsaa(hwnd);
  size_t refreshedDateLabels = 0, refreshedDateInputs = 0;
  const auto refreshedDates = FindTeamRosterDatePair(
      controls,window,&refreshedDateLabels,&refreshedDateInputs);
  if (refreshedDates.size()!=2) {
    TEAM_ROSTER_ISSUE = L"date-pair-refresh:labels:" +
        std::to_wstring(refreshedDateLabels) + L":same-row-inputs:" +
        std::to_wstring(refreshedDateInputs);
    return false;
  }
  const std::wstring dateFromRead = Read031120Value(refreshedDates[0]);
  if (dateFromRead != values[0]) {
    TEAM_ROSTER_ISSUE = L"date-from-refresh-readback:" + dateFromRead;
    return false;
  }

  TEAM_ROSTER_ISSUE = L"date-to";
  const std::wstring dateToRead = Read031120Value(refreshedDates[1]);
  if (dateToRead != values[1] &&
      !Fill031120Control(refreshedDates[1],values[1])) {
    TEAM_ROSTER_ISSUE = L"date-to:" + REPORT_INPUT_ISSUE +
        L":before=" + dateToRead +
        L":rect=" + std::to_wstring(refreshedDates[1].rect.left) + L"," +
        std::to_wstring(refreshedDates[1].rect.top) + L"," +
        std::to_wstring(refreshedDates[1].rect.right) + L"," +
        std::to_wstring(refreshedDates[1].rect.bottom);
    return false;
  }

  // Verify against a fresh accessibility snapshot, not the controls retained
  // before the date fields were edited.
  controls = ControlsWithMsaa(hwnd);
  size_t verifiedDateLabels = 0, verifiedDateInputs = 0;
  const auto verifiedDates = FindTeamRosterDatePair(
      controls,window,&verifiedDateLabels,&verifiedDateInputs);
  TEAM_ROSTER_ISSUE = L"verify-values";
  if (verifiedDates.size()!=2 ||
      NormalizeReportLabel(Read031120Value(classificationControl))!=L"geral" ||
      Read031120Value(verifiedDates[0])!=values[0] ||
      Read031120Value(verifiedDates[1])!=values[1]) {
    TEAM_ROSTER_ISSUE = L"verify-values:date-fields:" +
        std::to_wstring(verifiedDates.size()) + L":labels:" +
        std::to_wstring(verifiedDateLabels) + L":same-row-inputs:" +
        std::to_wstring(verifiedDateInputs);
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