// 03.03.22 - Relatório de Prestação de Contas.
static BOOL CALLBACK FindPrestacaoContasWindow(HWND hwnd, LPARAM raw) {
  const std::wstring windowClass = ClassName(hwnd);
  if (!IsWindowVisible(hwnd) ||
      (windowClass != L"Chrome_WidgetWin_1" && windowClass != L"IEFrame")) return TRUE;
  wchar_t title[512] = {};
  GetWindowTextW(hwnd, title, 512);
  const std::wstring name = NormalizeReportLabel(title);
  // Promax title bar shortens "Relatório" to "Rel." on this screen.
  // NormalizeReportLabel removes spaces but intentionally preserves the dot.
  if (name.find(L"reldeprestacaodecontas") == std::wstring::npos &&
      name.find(L"rel.deprestacaodecontas") == std::wstring::npos &&
      name.find(L"030322") == std::wstring::npos) return TRUE;
  HWND* chosen = reinterpret_cast<HWND*>(raw);
  if (!*chosen || HasForeground(hwnd) ||
      (!IsWindowEnabled(*chosen) && IsWindowEnabled(hwnd))) *chosen = hwnd;
  if (HasForeground(hwnd)) return FALSE;
  return TRUE;
}

static thread_local std::wstring PRESTACAO_CONTAS_ISSUE;

static bool PrestacaoInput(const VisibleControl& c, const RECT& window) {
  if (!IsReportInput(c)) return false;
  const int width=c.rect.right-c.rect.left;
  const int height=c.rect.bottom-c.rect.top;
  const int centerX=(c.rect.left+c.rect.right)/2;
  const int centerY=(c.rect.top+c.rect.bottom)/2;
  return centerX >= window.left+(window.right-window.left)*0.60 &&
      centerY >= window.top+120 && centerY <= window.top+440 &&
      width >= 42 && width <= 180 && height >= 10 && height <= 48;
}

static bool SamePrestacaoRect(const VisibleControl& a,const VisibleControl& b) {
  return std::abs(a.rect.left-b.rect.left)<=2 &&
      std::abs(a.rect.top-b.rect.top)<=2 &&
      std::abs(a.rect.right-b.rect.right)<=2 &&
      std::abs(a.rect.bottom-b.rect.bottom)<=2;
}

static std::vector<VisibleControl> PrestacaoInputs(
    const std::vector<VisibleControl>& controls,const RECT& window) {
  std::vector<VisibleControl> inputs;
  for(const auto& c:controls) {
    if(!PrestacaoInput(c,window)) continue;
    if(std::none_of(inputs.begin(),inputs.end(),[&](const VisibleControl& prior) {
      return SamePrestacaoRect(prior,c);
    })) inputs.push_back(c);
  }
  return inputs;
}

static std::vector<VisibleControl> FindPrestacaoPair(
    const std::vector<VisibleControl>& controls,
    const std::vector<VisibleControl>& inputs,
    const RECT& window,const wchar_t* key,size_t* labels) {
  struct Pair { int score; VisibleControl first; VisibleControl second; };
  std::vector<Pair> pairs;
  *labels=0;
  for(const auto& label:controls) {
    if(!IsReportLabel(label) ||
       NormalizeReportLabel(label.name).find(key)==std::wstring::npos) continue;
    ++(*labels);
    const int labelY=(label.rect.top+label.rect.bottom)/2;
    std::vector<VisibleControl> row;
    for(const auto& field:inputs) {
      const int fieldY=(field.rect.top+field.rect.bottom)/2;
      const int gap=field.rect.left-label.rect.right;
      if(std::abs(fieldY-labelY)>26 || gap < -12 || gap > 360) continue;
      if(std::none_of(row.begin(),row.end(),[&](const VisibleControl& prior) {
        return SamePrestacaoRect(prior,field);
      })) row.push_back(field);
    }
    std::sort(row.begin(),row.end(),[](const VisibleControl& a,const VisibleControl& b) {
      return a.rect.left<b.rect.left;
    });
    for(size_t i=0;i<row.size();++i) for(size_t j=i+1;j<row.size();++j) {
      const int y1=(row[i].rect.top+row[i].rect.bottom)/2;
      const int y2=(row[j].rect.top+row[j].rect.bottom)/2;
      const int gap=row[j].rect.left-row[i].rect.right;
      if(std::abs(y1-y2)>8 || gap<0 || gap>32) continue;
      const int score=std::abs(y1-labelY)*100+
          std::abs(y2-labelY)*100+std::abs(gap-9)+
          std::max(0,static_cast<int>(row[i].rect.left-label.rect.right));
      pairs.push_back({score,row[i],row[j]});
    }
  }
  if(pairs.empty()) return {};
  std::sort(pairs.begin(),pairs.end(),[](const Pair& a,const Pair& b) {
    return a.score<b.score;
  });
  return {pairs.front().first,pairs.front().second};
}

static std::vector<VisibleControl> FindPrestacaoSingle(
    const std::vector<VisibleControl>& controls,
    const std::vector<VisibleControl>& inputs,
    const wchar_t* key,size_t* labels) {
  struct Match { int score; VisibleControl field; };
  std::vector<Match> matches;
  *labels=0;
  for(const auto& label:controls) {
    if(!IsReportLabel(label) ||
       NormalizeReportLabel(label.name).find(key)==std::wstring::npos) continue;
    ++(*labels);
    const int labelY=(label.rect.top+label.rect.bottom)/2;
    for(const auto& field:inputs) {
      const int fieldY=(field.rect.top+field.rect.bottom)/2;
      const int gap=field.rect.left-label.rect.right;
      if(std::abs(fieldY-labelY)>28 || gap < -12 || gap > 260) continue;
      matches.push_back({std::abs(fieldY-labelY)*100+std::max(0,static_cast<int>(gap)),field});
    }
  }
  if(matches.empty()) return {};
  std::sort(matches.begin(),matches.end(),[](const Match& a,const Match& b) {
    return a.score<b.score;
  });
  return {matches.front().field};
}

static bool PrestacaoIsRadio(const VisibleControl& c) {
  return c.type==UIA_RadioButtonControlTypeId ||
      c.legacyRole==ROLE_SYSTEM_RADIOBUTTON;
}
static bool PrestacaoIsCheck(const VisibleControl& c) {
  return c.type==UIA_CheckBoxControlTypeId ||
      c.legacyRole==ROLE_SYSTEM_CHECKBUTTON;
}

// The legacy Promax accessibility tree sometimes exposes the option caption
// "Liberados" as ROLE_SYSTEM_TEXT. ControlTypeForMsaaRole maps that role to an
// Edit control so report date/number fields can be filled, but it is still a
// usable caption for locating this radio. Do not route this caption through
// IsReportLabel(), which intentionally excludes editable controls.
static bool IsPrestacaoOptionLabel(
    const VisibleControl& control,const wchar_t* key) {
  const std::wstring name=NormalizeReportLabel(control.name);
  if(name.empty() || name.find(key)==std::wstring::npos) return false;
  if(IsReportButton(control) ||
     control.type==UIA_HyperlinkControlTypeId ||
     control.legacyRole==ROLE_SYSTEM_LINK ||
     PrestacaoIsRadio(control) || PrestacaoIsCheck(control)) return false;
  const int width=control.rect.right-control.rect.left;
  const int height=control.rect.bottom-control.rect.top;
  return width>=4 && width<=700 && height>=4 && height<=90;
}

static bool FindPrestacaoLiberadosLabelAnchor(
    const std::vector<VisibleControl>& controls,const RECT& window,
    VisibleControl* chosen) {
  if(!chosen) return false;
  const int width=window.right-window.left;
  const int height=window.bottom-window.top;
  if(width<700 || height<500) return false;

  int bestLabelScore=1000000;
  bool found=false;
  for(const auto& label:controls) {
    if(!IsPrestacaoOptionLabel(label,L"liberados") ||
       NormalizeReportLabel(label.name).find(L"liberados")==std::wstring::npos) continue;
    if(label.rect.right<=label.rect.left || label.rect.bottom<=label.rect.top) continue;
    const int centerY=(label.rect.top+label.rect.bottom)/2;
    // The radio glyph is immediately to the left of the live "Liberados" caption.
    const int centerX=label.rect.left-15;
    if(centerX<window.left+7 || centerX>=window.right-7 ||
       centerY<window.top+7 || centerY>=window.bottom-7) continue;
    const double xRatio=static_cast<double>(centerX-window.left)/width;
    const double yRatio=static_cast<double>(centerY-window.top)/height;
    if(xRatio<0.03 || xRatio>0.35 || yRatio<0.35 || yRatio>0.85) continue;
    const int score=static_cast<int>(std::abs(yRatio-0.6252)*10000.0+
                                     std::abs(xRatio-0.1115)*1000.0);
    if(score<bestLabelScore) {
      bestLabelScore=score;
      *chosen=VisibleControl{
        UIA_RadioButtonControlTypeId,L"geometry:liberados-label",
        {centerX-7,centerY-7,centerX+7,centerY+7},ROLE_SYSTEM_RADIOBUTTON
      };
      bestLabelScore=score;
      found=true;
    }
  }
  return found;
}

static bool FindPrestacaoOption(
    const std::vector<VisibleControl>& controls,const wchar_t* key,
    bool radio,const RECT& window,VisibleControl* chosen) {
  if(!chosen) return false;
  auto matchesType=[&](const VisibleControl& c) {
    return radio?PrestacaoIsRadio(c):PrestacaoIsCheck(c);
  };
  // Prefer an accessibility control whose own name is the requested option.
  for(const auto& c:controls) {
    if(matchesType(c) &&
       NormalizeReportLabel(c.name).find(key)!=std::wstring::npos) {
      *chosen=c; return true;
    }
  }
  int best=1000000;
  bool found=false;
  for(const auto& label:controls) {
    if(!IsPrestacaoOptionLabel(label,key) ||
       NormalizeReportLabel(label.name).find(key)==std::wstring::npos) continue;
    const int labelY=(label.rect.top+label.rect.bottom)/2;
    for(const auto& candidate:controls) {
      if(!matchesType(candidate)) continue;
      const int candidateY=(candidate.rect.top+candidate.rect.bottom)/2;
      const int gap=label.rect.left-candidate.rect.right;
      const int vertical=std::abs(candidateY-labelY);
      if(vertical>24 || gap < -6 || gap > 40) continue;
      const int score=vertical*100+std::abs(gap-8);
      if(score<best) { best=score; *chosen=candidate; found=true; }
    }
  }
  if(found) return true;

  // Prefer a live caption-anchored point whenever Promax exposes the label
  // but its radio node is absent or cannot be invoked through UI Automation.
  if(radio && std::wstring(key)==L"liberados" &&
     FindPrestacaoLiberadosLabelAnchor(controls,window,chosen)) return true;

  // If the accessibility tree omits both the option and its text label,
  // retain the screenshot-verified point as the final fallback.
  const int width=window.right-window.left;
  const int height=window.bottom-window.top;
  if(width<700 || height<500) return false;
  double xRatio=0.0,yRatio=0.0;
  if(radio && std::wstring(key)==L"liberados") {
    xRatio=0.1115; yRatio=0.6252;
  } else if(!radio) {
    xRatio=0.2625;
    const std::wstring option(key);
    if(option==L"listadescartavel") yRatio=0.5355;
    else if(option==L"listaprodutos") yRatio=0.5745;
    else if(option==L"somenteresumo") yRatio=0.6135;
    else if(option==L"mapasatualizados") yRatio=0.6545;
    else return false;
  } else {
    return false;
  }
  const int centerX=window.left+static_cast<int>(width*xRatio+0.5);
  const int centerY=window.top+static_cast<int>(height*yRatio+0.5);
  if(centerX<window.left || centerX>=window.right ||
     centerY<window.top || centerY>=window.bottom) return false;
  const std::wstring fallbackName =
      radio && std::wstring(key)==L"liberados"
          ? L"geometry:liberados-static-fallback"
          : L"geometry:"+std::wstring(key);
  *chosen=VisibleControl{
    radio?UIA_RadioButtonControlTypeId:UIA_CheckBoxControlTypeId,
    fallbackName,
    {centerX-7,centerY-7,centerX+7,centerY+7},
    radio?ROLE_SYSTEM_RADIOBUTTON:ROLE_SYSTEM_CHECKBUTTON
  };
  return true;
}

static bool ReadPrestacaoRadioPixel(
    const VisibleControl& control,bool* selected,int* darkCount=nullptr,int* validCount=nullptr) {
  if(!selected) return false;
  const int centerX=(control.rect.left+control.rect.right)/2;
  const int centerY=(control.rect.top+control.rect.bottom)/2;
  HDC screen=GetDC(nullptr);
  if(!screen) return false;
  int valid=0,dark=0;
  for(int dy=-2;dy<=2;++dy) for(int dx=-2;dx<=2;++dx) {
    const COLORREF color=GetPixel(screen,centerX+dx,centerY+dy);
    if(color==CLR_INVALID) continue;
    ++valid;
    if(GetRValue(color)<150 && GetGValue(color)<150 && GetBValue(color)<150) ++dark;
  }
  ReleaseDC(nullptr,screen);
  if(darkCount) *darkCount=dark;
  if(validCount) *validCount=valid;
  if(valid<20) return false;
  *selected=dark>=9;
  return true;
}

static bool SetPrestacaoRadioByPixel(const VisibleControl& control,bool selected) {
  bool actual=false;
  int beforeDark=0,beforeValid=0,afterDark=0,afterValid=0;
  if(!ReadPrestacaoRadioPixel(control,&actual,&beforeDark,&beforeValid)) {
    PRESTACAO_CONTAS_ISSUE=L"radio-pixel-read:dark="+std::to_wstring(beforeDark)+
        L":valid="+std::to_wstring(beforeValid);
    return false;
  }
  for(int attempt=0;attempt<2 && actual!=selected;++attempt) {
    if(!ClickControl(control)) {
      PRESTACAO_CONTAS_ISSUE=L"radio-pixel-click";
      return false;
    }
    Sleep(220);
    if(!ReadPrestacaoRadioPixel(control,&actual,&afterDark,&afterValid)) {
      PRESTACAO_CONTAS_ISSUE=L"radio-pixel-verify-read:dark="+std::to_wstring(afterDark)+
          L":valid="+std::to_wstring(afterValid);
      return false;
    }
  }
  if(actual!=selected) {
    PRESTACAO_CONTAS_ISSUE=L"radio-pixel-verify-failed:before-dark="+
        std::to_wstring(beforeDark)+L":after-dark="+std::to_wstring(afterDark)+
        L":valid="+std::to_wstring(afterValid)+
        L":center="+std::to_wstring((control.rect.left+control.rect.right)/2)+L","+
        std::to_wstring((control.rect.top+control.rect.bottom)/2)+
        L":control="+control.name;
    return false;
  }
  return true;
}

static bool ReadPrestacaoCheckPixel(
    const VisibleControl& control,bool* selected,int* darkCount=nullptr,int* validCount=nullptr) {
  if(!selected) return false;
  const int centerX=(control.rect.left+control.rect.right)/2;
  const int centerY=(control.rect.top+control.rect.bottom)/2;
  HDC screen=GetDC(nullptr);
  if(!screen) return false;
  int valid=0,dark=0;
  // Read only the inner square so its border is not mistaken for a check mark.
  for(int dy=-3;dy<=3;++dy) for(int dx=-3;dx<=3;++dx) {
    const COLORREF color=GetPixel(screen,centerX+dx,centerY+dy);
    if(color==CLR_INVALID) continue;
    ++valid;
    if(GetRValue(color)<150 && GetGValue(color)<150 && GetBValue(color)<150) ++dark;
  }
  ReleaseDC(nullptr,screen);
  if(darkCount) *darkCount=dark;
  if(validCount) *validCount=valid;
  if(valid<40) return false;
  *selected=dark>=3;
  return true;
}

static bool SetPrestacaoCheckByPixel(
    const VisibleControl& control,bool selected) {
  bool actual=false;
  int beforeDark=0,beforeValid=0,afterDark=0,afterValid=0;
  if(!ReadPrestacaoCheckPixel(control,&actual,&beforeDark,&beforeValid)) {
    PRESTACAO_CONTAS_ISSUE=L"checkbox-pixel-read:"+control.name+
        L":dark="+std::to_wstring(beforeDark)+
        L":valid="+std::to_wstring(beforeValid);
    return false;
  }
  if(actual!=selected) {
    if(!ClickControl(control)) {
      PRESTACAO_CONTAS_ISSUE=L"checkbox-pixel-click:"+control.name;
      return false;
    }
    Sleep(220);
    if(!ReadPrestacaoCheckPixel(control,&actual,&afterDark,&afterValid)) {
      PRESTACAO_CONTAS_ISSUE=L"checkbox-pixel-verify-read:"+control.name+
          L":dark="+std::to_wstring(afterDark)+
          L":valid="+std::to_wstring(afterValid);
      return false;
    }
  } else {
    afterDark=beforeDark;
    afterValid=beforeValid;
  }
  if(actual!=selected) {
    PRESTACAO_CONTAS_ISSUE=L"checkbox-pixel-verify-failed:"+control.name+
        L":before-dark="+std::to_wstring(beforeDark)+
        L":after-dark="+std::to_wstring(afterDark)+
        L":valid="+std::to_wstring(afterValid)+
        L":center="+std::to_wstring((control.rect.left+control.rect.right)/2)+L","+
        std::to_wstring((control.rect.top+control.rect.bottom)/2);
    return false;
  }
  return true;
}

static bool SetPrestacaoOption(
    HWND hwnd,const std::vector<VisibleControl>& controls,
    const wchar_t* label,bool radio,bool selected,const RECT& window) {
  VisibleControl control={};
  if(!FindPrestacaoOption(controls,label,radio,window,&control)) {
    PRESTACAO_CONTAS_ISSUE=L"option-not-found:"+std::wstring(label);
    return false;
  }

  const bool liberadosRadio=radio && std::wstring(label)==L"liberados";
  const bool geometryLiberados=liberadosRadio &&
      control.name.find(L"geometry:liberados")==0;
  if(geometryLiberados) {
    // Synthetic geometry controls have no UIA element to invoke. Always use
    // the pixel-verified click path, preferring the current caption position
    // over the old fixed window-relative coordinate.
    VisibleControl pixelControl=control;
    VisibleControl labelAnchor={};
    if(FindPrestacaoLiberadosLabelAnchor(controls,window,&labelAnchor))
      pixelControl=labelAnchor;
    PRESTACAO_CONTAS_ISSUE=L"option-pixel:"+std::wstring(label)+
        L":source="+control.name;
    return SetPrestacaoRadioByPixel(pixelControl,selected);
  }

  const bool geometricFallback=control.name.find(L"geometry:")==0;
  if(geometricFallback && !radio) {
    PRESTACAO_CONTAS_ISSUE=L"option-pixel:"+std::wstring(label);
    return SetPrestacaoCheckByPixel(control,selected);
  }

  PRESTACAO_CONTAS_ISSUE=L"option-set:"+std::wstring(label);
  const bool setOk=SelectOCPOption(hwnd,control,selected);
  bool actual=false;
  const bool readOk=ReadOCPOptionState(hwnd,control,&actual);

  // On this legacy Promax screen a radio can be enumerated as an accessibility
  // node but its SelectionItem/LegacyIAccessible patterns are not invokable.
  // If that happens, retry only the same identified "Liberados" control using
  // the on-screen caption anchor and verify the actual radio pixels.
  if(liberadosRadio && (!setOk || !readOk || actual!=selected)) {
    VisibleControl pixelControl=control;
    VisibleControl labelAnchor={};
    if(FindPrestacaoLiberadosLabelAnchor(controls,window,&labelAnchor))
      pixelControl=labelAnchor;
    PRESTACAO_CONTAS_ISSUE=L"option-pixel-verify:"+std::wstring(label)+
        L":source="+control.name;
    return SetPrestacaoRadioByPixel(pixelControl,selected);
  }
  if(!setOk) {
    PRESTACAO_CONTAS_ISSUE=L"option-set-failed:"+std::wstring(label)+
        L":control="+control.name;
    return false;
  }
  if(!readOk || actual!=selected) {
    PRESTACAO_CONTAS_ISSUE=L"option-verify-failed:"+std::wstring(label)+
        L":control="+control.name;
    return false;
  }
  return true;
}


static bool ClickPrestacaoSave(HWND hwnd) {
  RECT window = {};
  if (!GetWindowRect(hwnd, &window)) return false;
  const auto controls = ControlsWithMsaa(hwnd);
  std::vector<VisibleControl> buttons;
  for (const auto& control : controls) {
    if (!IsReportButton(control)) continue;
    const std::wstring label = NormalizeReportLabel(control.name);
    if (label != L"salvar" && label != L"save") continue;
    const int x = (control.rect.left + control.rect.right) / 2;
    const int y = (control.rect.top + control.rect.bottom) / 2;
    if (x < window.left || x > window.right || y < window.top || y > window.bottom)
      continue;
    if (control.rect.right <= control.rect.left || control.rect.bottom <= control.rect.top)
      continue;
    buttons.push_back(control);
  }
  std::sort(buttons.begin(), buttons.end(), [](const VisibleControl& a, const VisibleControl& b) {
    if (abs(a.rect.top - b.rect.top) > 6) return a.rect.top < b.rect.top;
    return a.rect.left < b.rect.left;
  });
  if (!FocusWindow(hwnd)) return false;
  for (const auto& button : buttons) {
    if (ClickControl(button)) {
      Sleep(300);
      return true;
    }
  }
  return false;
}

static bool FillPrestacaoContas(HWND hwnd,const std::wstring* values) {
  PRESTACAO_CONTAS_ISSUE=L"window";
  RECT window={};
  if(!GetWindowRect(hwnd,&window)) return false;
  const int width=window.right-window.left;
  if(width<700 || window.bottom-window.top<500) {
    PRESTACAO_CONTAS_ISSUE=L"window-size"; return false;
  }
  auto controls=ControlsWithMsaa(hwnd);
  bool hasVisualize=false;
  const VisibleControl* back=nullptr;
  for(const auto& c:controls) {
    if(IsVisualizeAction(c)) hasVisualize=true;
    if(IsReportButton(c) && NormalizeReportLabel(c.name)==L"voltar") back=&c;
  }
  if(!hasVisualize && back) {
    PRESTACAO_CONTAS_ISSUE=L"return-to-filter";
    if(!ClickControl(*back)) return false;
    Sleep(1000);
    controls=ControlsWithMsaa(hwnd);
  }

  // Select only the requested controls. The labels are checked independently;
  // a similarly positioned option from another group is never substituted.
  if(!SetPrestacaoOption(hwnd,controls,L"liberados",true,true,window)) return false;
  if(!SetPrestacaoOption(hwnd,controls,L"listadescartavel",false,false,window)) return false;
  if(!SetPrestacaoOption(hwnd,controls,L"listaprodutos",false,true,window)) return false;
  if(!SetPrestacaoOption(hwnd,controls,L"somenteresumo",false,false,window)) return false;
  if(!SetPrestacaoOption(hwnd,controls,L"mapasatualizados",false,true,window)) return false;

  auto locatePair=[&](const wchar_t* key,std::vector<VisibleControl>* pair) {
    const auto fresh=ControlsWithMsaa(hwnd);
    const auto inputs=PrestacaoInputs(fresh,window);
    size_t labelCount=0;
    *pair=FindPrestacaoPair(fresh,inputs,window,key,&labelCount);
    if(pair->size()!=2) {
      PRESTACAO_CONTAS_ISSUE=L"fields-"+std::wstring(key)+
          L":count="+std::to_wstring(pair->size())+
          L":labels="+std::to_wstring(labelCount)+
          L":inputs="+std::to_wstring(inputs.size());
      return false;
    }
    return true;
  };
  auto fillPair=[&](const wchar_t* key,const std::wstring& first,
                    const std::wstring& second) {
    std::vector<VisibleControl> pair;
    if(!locatePair(key,&pair)) return false;
    PRESTACAO_CONTAS_ISSUE=L"fill-"+std::wstring(key)+L"-initial";
    if(!Fill031120Control(pair[0],first)) {
      PRESTACAO_CONTAS_ISSUE=L"fill-"+std::wstring(key)+L"-initial:"+REPORT_INPUT_ISSUE;
      return false;
    }
    if(!locatePair(key,&pair)) return false;
    PRESTACAO_CONTAS_ISSUE=L"fill-"+std::wstring(key)+L"-final";
    if(Read031120Value(pair[0])!=first ||
       !Fill031120Control(pair[1],second)) {
      PRESTACAO_CONTAS_ISSUE=L"fill-"+std::wstring(key)+L"-final:"+REPORT_INPUT_ISSUE;
      return false;
    }
    if(!locatePair(key,&pair)) return false;
    if(Read031120Value(pair[0])!=first || Read031120Value(pair[1])!=second) {
      PRESTACAO_CONTAS_ISSUE=L"verify-"+std::wstring(key);
      return false;
    }
    return true;
  };
  if(!fillPair(L"mapa",values[0],values[1])) return false;
  if(!fillPair(L"caixa",values[2],values[3])) return false;

  {
    const auto fresh=ControlsWithMsaa(hwnd);
    const auto inputs=PrestacaoInputs(fresh,window);
    size_t labels=0;
    auto date=FindPrestacaoSingle(fresh,inputs,L"data",&labels);
    if(date.size()!=1) {
      PRESTACAO_CONTAS_ISSUE=L"date-field:count="+std::to_wstring(date.size())+
          L":labels="+std::to_wstring(labels)+L":inputs="+std::to_wstring(inputs.size());
      return false;
    }
    PRESTACAO_CONTAS_ISSUE=L"fill-date";
    if(!Fill031120Control(date[0],values[4])) {
      PRESTACAO_CONTAS_ISSUE=L"fill-date:"+REPORT_INPUT_ISSUE;
      return false;
    }
    const auto verify=ControlsWithMsaa(hwnd);
    const auto verifyInputs=PrestacaoInputs(verify,window);
    size_t verifyLabels=0;
    date=FindPrestacaoSingle(verify,verifyInputs,L"data",&verifyLabels);
    if(date.size()!=1 || Read031120Value(date[0])!=values[4]) {
      PRESTACAO_CONTAS_ISSUE=L"verify-date";
      return false;
    }
  }

  // Re-read every option after the form has rebuilt its accessibility tree.
  controls=ControlsWithMsaa(hwnd);
  const wchar_t* checkLabels[]={L"listadescartavel",L"listaprodutos",L"somenteresumo",L"mapasatualizados"};
  const bool checkValues[]={false,true,false,true};
  for(size_t i=0;i<4;++i) {
    if(!SetPrestacaoOption(hwnd,controls,checkLabels[i],false,checkValues[i],window)) return false;
  }
  if(!SetPrestacaoOption(hwnd,controls,L"liberados",true,true,window)) return false;

  std::vector<VisibleControl> mapPair,caixaPair;
  if(!locatePair(L"mapa",&mapPair) || !locatePair(L"caixa",&caixaPair)) return false;
  const auto fresh=ControlsWithMsaa(hwnd);
  const auto inputs=PrestacaoInputs(fresh,window);
  size_t dateLabels=0;
  const auto date=FindPrestacaoSingle(fresh,inputs,L"data",&dateLabels);
  if(date.size()!=1 ||
     Read031120Value(mapPair[0])!=values[0] ||
     Read031120Value(mapPair[1])!=values[1] ||
     Read031120Value(caixaPair[0])!=values[2] ||
     Read031120Value(caixaPair[1])!=values[3] ||
     Read031120Value(date[0])!=values[4]) {
    PRESTACAO_CONTAS_ISSUE=L"verify-all-fields";
    return false;
  }

  const auto finalControls=ControlsWithMsaa(hwnd);
  const VisibleControl* visualize=nullptr;
  for(const auto& c:finalControls) if(IsVisualizeAction(c)) {
    if(!visualize || c.rect.top>visualize->rect.top) visualize=&c;
  }
  if(!visualize) { PRESTACAO_CONTAS_ISSUE=L"visualize-button"; return false; }
  PRESTACAO_CONTAS_ISSUE=L"visualize-click";
  return ClickControl(*visualize);
}
