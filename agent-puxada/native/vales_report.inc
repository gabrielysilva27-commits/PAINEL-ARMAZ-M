// 03.05.26 - Relatorio de Vales.
static BOOL CALLBACK FindValesWindow(HWND hwnd, LPARAM raw) {
  if (!IsWindowVisible(hwnd) || ClassName(hwnd) != L"Chrome_WidgetWin_1") return TRUE;
  wchar_t title[512] = {};
  GetWindowTextW(hwnd, title, 512);
  const std::wstring name = NormalizeReportLabel(title);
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
  const std::wstring current = NormalizeReportLabel(Read031120Value(control));
  if (current == L"vale" || current == L"vales") return true;
  VALES_REPORT_ISSUE = L"classification-select";
  if (!ClickControl(control)) return false;
  Sleep(120);
  if (!Key(VK_HOME) || !Key(VK_HOME, true)) return false;
  if (!Key('V') || !Key('V', true)) return false;
  if (!Key(VK_RETURN) || !Key(VK_RETURN, true)) return false;
  Sleep(250);
  const std::wstring selected = NormalizeReportLabel(Read031120Value(control));
  VALES_REPORT_ISSUE = L"classification-verify:" + selected;
  return selected == L"vale" || selected == L"vales";
}

static std::vector<VisibleControl> ResolveValesPairByLabel(
    const std::vector<VisibleControl>& controls,
    const std::vector<VisibleControl>& inputs,
    const wchar_t* key,
    size_t* labelMatches) {
  struct Match { int score; VisibleControl field; };
  std::vector<Match> combined, bestGroup;
  int bestGroupScore = 100000000;
  *labelMatches = 0;
  auto sameRect = [](const VisibleControl& a, const VisibleControl& b) {
    return a.rect.left == b.rect.left && a.rect.top == b.rect.top &&
        a.rect.right == b.rect.right && a.rect.bottom == b.rect.bottom;
  };
  auto centerX = [](const VisibleControl& c) {
    return (c.rect.left + c.rect.right) / 2;
  };
  auto centerY = [](const VisibleControl& c) {
    return (c.rect.top + c.rect.bottom) / 2;
  };

  for (const auto& label : controls) {
    const std::wstring name = NormalizeReportLabel(label.name);
    if (name.find(key) == std::wstring::npos) continue;
    ++(*labelMatches);
    std::vector<Match> local;

    // Some Promax IE-mode builds expose the category directly on each edit.
    if ((label.type == UIA_EditControlTypeId ||
         label.legacyRole == ROLE_SYSTEM_TEXT) &&
        std::any_of(inputs.begin(), inputs.end(),
            [&](const VisibleControl& field) { return sameRect(field, label); })) {
      local.push_back({-1000, label});
    }

    // Other builds expose a static caption beside or immediately above the
    // two editable endpoints. Only text inputs from the report's right-hand
    // filter area are considered; the classification combo is never a range.
    if (IsReportLabel(label)) {
      const int labelX = centerX(label);
      const int labelY = centerY(label);
      for (const auto& field : inputs) {
        const int fieldX = centerX(field);
        const int fieldY = centerY(field);
        const int horizontalGap = field.rect.left - label.rect.right;
        const int verticalGap = field.rect.top - label.rect.bottom;
        const bool sameRow = std::abs(fieldY-labelY) <= 42 &&
            horizontalGap >= -18 && horizontalGap <= 430;
        const bool belowLabel = verticalGap >= -8 && verticalGap <= 115 &&
            std::abs(fieldX-labelX) <= 190;
        if (sameRow) {
          local.push_back({std::abs(fieldY-labelY)*5 +
              std::max(0,horizontalGap), field});
        } else if (belowLabel) {
          local.push_back({240 + std::max(0,verticalGap)*4 +
              std::abs(fieldX-labelX)*2, field});
        }
      }
    }

    std::sort(local.begin(), local.end(), [](const Match& a, const Match& b) {
      if (a.score != b.score) return a.score < b.score;
      if (a.field.rect.left != b.field.rect.left)
        return a.field.rect.left < b.field.rect.left;
      return a.field.rect.top < b.field.rect.top;
    });
    std::vector<Match> uniqueLocal;
    for (const auto& match : local) {
      if (!std::any_of(uniqueLocal.begin(), uniqueLocal.end(),
          [&](const Match& prior) { return sameRect(prior.field, match.field); }))
        uniqueLocal.push_back(match);
    }

    if (uniqueLocal.size() >= 2) {
      const int total = uniqueLocal[0].score + uniqueLocal[1].score;
      if (total < bestGroupScore) {
        bestGroupScore = total;
        bestGroup.assign(uniqueLocal.begin(), uniqueLocal.begin()+2);
      }
    }
    combined.insert(combined.end(), uniqueLocal.begin(), uniqueLocal.end());
  }

  std::vector<Match> selected = bestGroup;
  if (selected.size() < 2) {
    std::sort(combined.begin(), combined.end(), [](const Match& a, const Match& b) {
      if (a.score != b.score) return a.score < b.score;
      if (a.field.rect.left != b.field.rect.left)
        return a.field.rect.left < b.field.rect.left;
      return a.field.rect.top < b.field.rect.top;
    });
    selected.clear();
    for (const auto& match : combined) {
      if (!std::any_of(selected.begin(), selected.end(),
          [&](const Match& prior) { return sameRect(prior.field, match.field); }))
        selected.push_back(match);
      if (selected.size() == 2) break;
    }
  }

  if (selected.size() != 2) return {};
  if (std::abs(centerY(selected[0].field)-centerY(selected[1].field)) > 65)
    return {};
  std::vector<VisibleControl> result = {selected[0].field, selected[1].field};
  std::sort(result.begin(), result.end(), [](const VisibleControl& a, const VisibleControl& b) {
    if (a.rect.left != b.rect.left) return a.rect.left < b.rect.left;
    return a.rect.top < b.rect.top;
  });
  return result;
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

  // Promax's IE-mode filter form can expose editable fields only through MSAA.
  // Use the combined UIA + legacy accessibility tree for this routine.
  auto controls = ControlsWithMsaa(hwnd);
  bool hasVisualize = false;
  const VisibleControl* back = nullptr;
  for (const auto& c : controls) {
    if (IsVisualizeAction(c)) hasVisualize = true;
    if (IsReportButton(c) && NormalizeReportLabel(c.name) == L"voltar") back = &c;
  }
  if (!hasVisualize && back) {
    VALES_REPORT_ISSUE = L"return-to-filter";
    if (!ClickControl(*back)) return false;
    Sleep(1200);
    controls = ControlsWithMsaa(hwnd);
  }

  std::vector<const VisibleControl*> combos;
  std::vector<const VisibleControl*> classificationLabels;
  for (const auto& c : controls) {
    const std::wstring name = NormalizeReportLabel(c.name);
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

  // Re-scan after the selection: Promax may rebuild the form's accessibility
  // tree when the classification changes.
  Sleep(250);
  controls = ControlsWithMsaa(hwnd);

  std::vector<VisibleControl> inputs;
  for (const auto& c : controls) {
    if (c.type != UIA_EditControlTypeId &&
        c.legacyRole != ROLE_SYSTEM_TEXT) continue;
    const int centerX = (c.rect.left + c.rect.right) / 2;
    const int centerY = (c.rect.top + c.rect.bottom) / 2;
    if (centerX < window.left + width * 0.57) continue;
    if (centerY < window.top + 145 || centerY > window.top + 470) continue;
    if (c.rect.right - c.rect.left < 24 || c.rect.bottom - c.rect.top < 8) continue;
    if (!std::any_of(inputs.begin(), inputs.end(), [&](const VisibleControl& prior) {
          return prior.rect.left == c.rect.left && prior.rect.top == c.rect.top &&
              prior.rect.right == c.rect.right && prior.rect.bottom == c.rect.bottom;
        })) inputs.push_back(c);
  }

  size_t dateLabels = 0, caixaLabels = 0, valeLabels = 0;
  const auto date = ResolveValesPairByLabel(controls, inputs, L"data", &dateLabels);
  const auto caixa = ResolveValesPairByLabel(controls, inputs, L"caixa", &caixaLabels);
  const auto vale = ResolveValesPairByLabel(controls, inputs, L"vale", &valeLabels);
  if (date.size() != 2 || caixa.size() != 2 || vale.size() != 2) {
    VALES_REPORT_ISSUE = L"filter-pair-labels:date=" + std::to_wstring(date.size()) +
        L"/" + std::to_wstring(dateLabels) +
        L":caixa=" + std::to_wstring(caixa.size()) + L"/" + std::to_wstring(caixaLabels) +
        L":vale=" + std::to_wstring(vale.size()) + L"/" + std::to_wstring(valeLabels) +
        L":edits=" + std::to_wstring(inputs.size());
    return false;
  }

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
  size_t rawCheckCount = 0, rawLabelCount = 0;

  // The IE-mode accessibility tree can expose the same physical checkbox
  // more than once: once through UIA and again through MSAA, with slightly
  // different rectangles. Collapse only overlapping representations of the
  // same on-screen element; distinct checkboxes remain ambiguous and fail closed.
  auto samePhysicalControl = [](const VisibleControl& a, const VisibleControl& b) {
    const int aw = a.rect.right-a.rect.left;
    const int ah = a.rect.bottom-a.rect.top;
    const int bw = b.rect.right-b.rect.left;
    const int bh = b.rect.bottom-b.rect.top;
    if (aw <= 0 || ah <= 0 || bw <= 0 || bh <= 0) return false;
    const int left = std::max(a.rect.left,b.rect.left);
    const int top = std::max(a.rect.top,b.rect.top);
    const int right = std::min(a.rect.right,b.rect.right);
    const int bottom = std::min(a.rect.bottom,b.rect.bottom);
    const int intersection = std::max(0,right-left)*std::max(0,bottom-top);
    const int smallerArea = std::min(aw*ah,bw*bh);
    if (smallerArea > 0 && intersection*100 >= smallerArea*78) return true;
    const int acx=(a.rect.left+a.rect.right)/2;
    const int acy=(a.rect.top+a.rect.bottom)/2;
    const int bcx=(b.rect.left+b.rect.right)/2;
    const int bcy=(b.rect.top+b.rect.bottom)/2;
    return std::abs(acx-bcx)<=5 && std::abs(acy-bcy)<=5 &&
        std::abs(aw-bw)<=8 && std::abs(ah-bh)<=8;
  };
  auto appendUnique = [&](std::vector<const VisibleControl*>& list,
                          const VisibleControl& candidate) {
    if (std::none_of(list.begin(),list.end(),[&](const VisibleControl* prior) {
          return samePhysicalControl(*prior,candidate);
        })) list.push_back(&candidate);
  };

  for (const auto& c : controls) {
    const std::wstring name = NormalizeReportLabel(c.name);
    if (name.find(L"quebrapagina") == std::wstring::npos) continue;
    if (c.type == UIA_CheckBoxControlTypeId ||
        c.legacyRole == ROLE_SYSTEM_CHECKBUTTON) {
      ++rawCheckCount;
      appendUnique(checks,c);
    } else {
      ++rawLabelCount;
      appendUnique(quebraLabels,c);
    }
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
      if (nearest) appendUnique(checks,*nearest);
    }
  }

  if (checks.empty()) {
    std::vector<const VisibleControl*> visibleChecks;
    for (const auto& c : controls) {
      if (c.type == UIA_CheckBoxControlTypeId ||
          c.legacyRole == ROLE_SYSTEM_CHECKBUTTON)
        appendUnique(visibleChecks,c);
    }
    if (visibleChecks.size() == 1 && !quebraLabels.empty())
      checks = visibleChecks;
  }

  if (checks.size() != 1) {
    VALES_REPORT_ISSUE = L"quebra-checkbox-count:" + std::to_wstring(checks.size()) +
        L":labels:" + std::to_wstring(quebraLabels.size()) +
        L":raw-checks:" + std::to_wstring(rawCheckCount) +
        L":raw-labels:" + std::to_wstring(rawLabelCount);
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
  for (const auto& c : ControlsWithMsaa(hwnd)) {
    if (!IsVisualizeAction(c)) continue;
    if (!visualize || c.rect.top > visualize->rect.top) visualize = &c;
  }
  if (!visualize) {
    VALES_REPORT_ISSUE = L"visualize-button";
    return false;
  }
  VALES_REPORT_ISSUE = L"visualize-click";
  return ClickControl(*visualize);
}