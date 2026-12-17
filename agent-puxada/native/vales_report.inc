// 03.05.26 - Relatorio de Vales.
static BOOL CALLBACK FindValesWindow(HWND hwnd, LPARAM raw) {
  if (!IsWindowVisible(hwnd) || ClassName(hwnd) != L"Chrome_WidgetWin_1") return TRUE;
  wchar_t title[512] = {};
  GetWindowTextW(hwnd, title, 512);
  const std::wstring name = Normalize021101(title);
  if (name.find(L"relatoriodevales") == std::wstring::npos &&
      name.find(L"030526") == std::wstring::npos) return TRUE;
  HWND* chosen = reinterpret_cast<HWND*>(raw);
  if (!*chosen || HasForeground(hwnd) ||
      (!IsWindowEnabled(*chosen) && IsWindowEnabled(hwnd))) *chosen = hwnd;
  if (HasForeground(hwnd)) return FALSE;
  return TRUE;
}

static thread_local std::wstring VALES_REPORT_ISSUE;

static bool IsValesDateValue(const std::wstring& value) {
  return value.size() == 10 && value[2] == L'/' && value[5] == L'/' &&
    std::all_of(value.begin(), value.end(), [](wchar_t c) {
      return c == L'/' || (c >= L'0' && c <= L'9');
    });
}

static bool SelectValesClassification(const VisibleControl& control) {
  VALES_REPORT_ISSUE = L"classification-read";
  const std::wstring current = Normalize021101(Read031120Value(control));
  if (current == L"vale" || current == L"vales") return true;
  VALES_REPORT_ISSUE = L"classification-select";
  if (!ClickControl(control)) return false;
  Sleep(120);
  if (!Key(VK_HOME) || !Key(VK_HOME, true)) return false;
  if (!Key('V') || !Key('V', true)) return false;
  if (!Key(VK_RETURN) || !Key(VK_RETURN, true)) return false;
  Sleep(250);
  const std::wstring selected = Normalize021101(Read031120Value(control));
  VALES_REPORT_ISSUE = L"classification-verify:" + selected;
  return selected == L"vale" || selected == L"vales";
}

static bool FillVales(HWND hwnd, const std::wstring* values) {
  VALES_REPORT_ISSUE = L"window";
  RECT window = {};
  if (!GetWindowRect(hwnd, &window)) return false;
  const int width = window.right - window.left;
  if (width < 700 || window.bottom - window.top < 450) {
    VALES_REPORT_ISSUE = L"window-size";
    return false;
  }

  auto controls = Controls(hwnd);
  bool hasVisualize = false;
  const VisibleControl* back = nullptr;
  for (const auto& c : controls) {
    if (Is021101VisualizeAction(c)) hasVisualize = true;
    if (Is021101Button(c) && Normalize021101(c.name) == L"voltar") back = &c;
  }
  if (!hasVisualize && back) {
    VALES_REPORT_ISSUE = L"return-to-filter";
    if (!ClickControl(*back)) return false;
    Sleep(1200);
    controls = Controls(hwnd);
  }

  std::vector<const VisibleControl*> combos;
  std::vector<const VisibleControl*> classificationLabels;
  for (const auto& c : controls) {
    const std::wstring name = Normalize021101(c.name);
    if (c.type == UIA_ComboBoxControlTypeId ||
        c.legacyRole == ROLE_SYSTEM_COMBOBOX) {
      if (c.rect.left < window.left + width * 0.58 &&
          c.rect.top > window.top + 120 &&
          c.rect.top < window.top + 430) combos.push_back(&c);
    } else if (name.find(L"classificacao") != std::wstring::npos) {
      classificationLabels.push_back(&c);
    }
  }
  const VisibleControl* classification = nullptr;
  int bestLabelDistance = 1000000;
  for (const auto* label : classificationLabels) {
    for (const auto* combo : combos) {
      const int dy = abs((label->rect.top + label->rect.bottom) -
                         (combo->rect.top + combo->rect.bottom));
      const int dx = combo->rect.left - label->rect.right;
      if (dy <= 32 && dx >= -10 && dx < 280 && dx < bestLabelDistance) {
        classification = combo;
        bestLabelDistance = dx;
      }
    }
  }
  if (!classification && combos.size() == 1) classification = combos[0];
  if (!classification) {
    VALES_REPORT_ISSUE = L"classification-combo-count:" + std::to_wstring(combos.size()) +
        L":labels:" + std::to_wstring(classificationLabels.size());
    return false;
  }
  if (!SelectValesClassification(*classification)) return false;

  std::vector<VisibleControl> inputs;
  for (const auto& c : controls) {
    if (!Is021101Input(c)) continue;
    const int centerX = (c.rect.left + c.rect.right) / 2;
    if (centerX < window.left + width * 0.57) continue;
    if (c.rect.top < window.top + 145 || c.rect.top > window.top + 470) continue;
    if (c.rect.right - c.rect.left < 24 || c.rect.bottom - c.rect.top < 8) continue;
    inputs.push_back(c);
  }
  std::sort(inputs.begin(), inputs.end(), [](const VisibleControl& a, const VisibleControl& b) {
    if (abs(a.rect.top - b.rect.top) > 8) return a.rect.top < b.rect.top;
    return a.rect.left < b.rect.left;
  });

  std::vector<std::vector<VisibleControl>> rows;
  for (const auto& input : inputs) {
    if (rows.empty() || abs(input.rect.top - rows.back()[0].rect.top) > 10) {
      rows.push_back({input});
    } else {
      rows.back().push_back(input);
    }
  }
  std::vector<std::vector<VisibleControl>> pairs;
  for (auto& row : rows) {
    std::sort(row.begin(), row.end(), [](const VisibleControl& a, const VisibleControl& b) {
      return a.rect.left < b.rect.left;
    });
    if (row.size() == 2) pairs.push_back(row);
  }
  if (pairs.size() != 3) {
    VALES_REPORT_ISSUE = L"filter-pairs:" + std::to_wstring(pairs.size()) +
        L":inputs:" + std::to_wstring(inputs.size());
    return false;
  }

  int datePair = -1;
  for (size_t i = 0; i < pairs.size(); ++i) {
    const std::wstring a = Read031120Value(pairs[i][0]);
    const std::wstring b = Read031120Value(pairs[i][1]);
    if (IsValesDateValue(a) && IsValesDateValue(b)) {
      if (datePair >= 0) {
        VALES_REPORT_ISSUE = L"ambiguous-date-pair";
        return false;
      }
      datePair = static_cast<int>(i);
    }
  }
  if (datePair < 0) {
    VALES_REPORT_ISSUE = L"date-pair-not-found";
    return false;
  }

  std::vector<int> numericPairs;
  for (size_t i = 0; i < pairs.size(); ++i) {
    if (static_cast<int>(i) != datePair) numericPairs.push_back(static_cast<int>(i));
  }
  std::sort(numericPairs.begin(), numericPairs.end(), [&](int a, int b) {
    return pairs[a][0].rect.top < pairs[b][0].rect.top;
  });
  const auto& date = pairs[datePair];
  const auto& caixa = pairs[numericPairs[0]];
  const auto& vale = pairs[numericPairs[1]];

  VALES_REPORT_ISSUE = L"date-from";
  if (!Fill031120Control(date[0], values[0])) return false;
  VALES_REPORT_ISSUE = L"date-to";
  if (!Fill031120Control(date[1], values[1])) return false;
  VALES_REPORT_ISSUE = L"caixa-from";
  if (!Fill031120Control(caixa[0], values[2])) return false;
  VALES_REPORT_ISSUE = L"caixa-to";
  if (!Fill031120Control(caixa[1], values[3])) return false;
  VALES_REPORT_ISSUE = L"vale-from";
  if (!Fill031120Control(vale[0], values[4])) return false;
  VALES_REPORT_ISSUE = L"vale-to";
  if (!Fill031120Control(vale[1], values[5])) return false;

  std::vector<const VisibleControl*> checks;
  std::vector<const VisibleControl*> quebraLabels;
  for (const auto& c : controls) {
    const std::wstring name = Normalize021101(c.name);
    if (name.find(L"quebrapagina") == std::wstring::npos) continue;
    if (c.type == UIA_CheckBoxControlTypeId ||
        c.legacyRole == ROLE_SYSTEM_CHECKBUTTON) checks.push_back(&c);
    else quebraLabels.push_back(&c);
  }
  if (checks.empty()) {
    for (const auto* label : quebraLabels) {
      const int cy = (label->rect.top + label->rect.bottom) / 2;
      const VisibleControl* nearest = nullptr;
      int best = 1000000;
      for (const auto& c : controls) {
        if (c.type != UIA_CheckBoxControlTypeId &&
            c.legacyRole != ROLE_SYSTEM_CHECKBUTTON) continue;
        const int dy = abs((c.rect.top + c.rect.bottom) / 2 - cy);
        const int dx = label->rect.left - c.rect.right;
        if (dy <= 22 && dx >= -4 && dx < best) { nearest = &c; best = dx; }
      }
      if (nearest) checks.push_back(nearest);
    }
  }
  if (checks.empty()) {
    std::vector<const VisibleControl*> visibleChecks;
    for (const auto& c : controls) {
      if (c.type == UIA_CheckBoxControlTypeId ||
          c.legacyRole == ROLE_SYSTEM_CHECKBUTTON) visibleChecks.push_back(&c);
    }
    if (visibleChecks.size() == 1 && !quebraLabels.empty()) checks = visibleChecks;
  }
  if (checks.size() != 1) {
    VALES_REPORT_ISSUE = L"quebra-checkbox-count:" + std::to_wstring(checks.size()) +
        L":labels:" + std::to_wstring(quebraLabels.size());
    return false;
  }
  VALES_REPORT_ISSUE = L"quebra-pagina-off";
  if (!SelectOCPOption(hwnd, *checks[0], false)) return false;

  VALES_REPORT_ISSUE = L"verify-filters";
  if (Read031120Value(date[0]) != values[0] ||
      Read031120Value(date[1]) != values[1] ||
      Read031120Value(caixa[0]) != values[2] ||
      Read031120Value(caixa[1]) != values[3] ||
      Read031120Value(vale[0]) != values[4] ||
      Read031120Value(vale[1]) != values[5]) return false;

  const VisibleControl* visualize = nullptr;
  for (const auto& c : Controls(hwnd)) {
    if (!Is021101VisualizeAction(c)) continue;
    if (!visualize || c.rect.top > visualize->rect.top) visualize = &c;
  }
  if (!visualize) {
    VALES_REPORT_ISSUE = L"visualize-button";
    return false;
  }
  VALES_REPORT_ISSUE = L"visualize-click";
  return ClickControl(*visualize);
}