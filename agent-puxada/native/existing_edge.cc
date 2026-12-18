#define UNICODE
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <oleacc.h>
#include <mshtml.h>
#include <UIAutomation.h>
#include <node_api.h>
#include <string>
#include <vector>
#include <algorithm>
#include <cstdlib>
#include <cwctype>
#include <thread>

// Read-only discovery of IE-mode document surfaces. No URL, page content,
// cookie, credential, or window title is returned to JavaScript.
struct Surface { bool promax; bool accessible; bool edgeWindow; };
struct Scan { std::vector<Surface> surfaces; std::vector<std::wstring> layout; std::vector<std::wstring> windows; bool edgeWindow; int reportWindows; int homeWindows; int shortcutControls; int uiaElements; int csvControls; int visualizeControls; int count021101Windows; int countActivePromaxWindows; int countAreaLabels; int countSectorLabels; int countLocalLabels; int countZoneLabels; int countStreetLabels; int countAisleLabels; int countRackLabels; int countAddressLabels; int countWarehouseLabels; int countDepositLabels; int countCountLabels; };
static bool LooksLike021101Form(HWND hwnd);

static std::wstring NormalizeProbeLabel(const std::wstring& value) {
  std::wstring out;
  for (wchar_t raw : value) {
    wchar_t c = towlower(raw);
    switch (c) {
      case 0x00E1: case 0x00E0: case 0x00E2: case 0x00E3: case 0x00E4: c=L'a'; break;
      case 0x00E9: case 0x00E8: case 0x00EA: case 0x00EB: c=L'e'; break;
      case 0x00ED: case 0x00EC: case 0x00EE: case 0x00EF: c=L'i'; break;
      case 0x00F3: case 0x00F2: case 0x00F4: case 0x00F5: case 0x00F6: c=L'o'; break;
      case 0x00FA: case 0x00F9: case 0x00FB: case 0x00FC: c=L'u'; break;
      case 0x00E7: c=L'c'; break;
      default: break;
    }
    if (iswalnum(c)) out.push_back(c);
  }
  return out;
}
static bool IsProbeStaticLabelType(CONTROLTYPEID type) {
  return type != UIA_EditControlTypeId && type != UIA_ComboBoxControlTypeId &&
      type != UIA_ButtonControlTypeId && type != UIA_CheckBoxControlTypeId &&
      type != UIA_RadioButtonControlTypeId;
}

static std::wstring ClassName(HWND hwnd);
static void ProbeAccessibility(HWND hwnd, Scan* scan, const std::wstring& windowIndex,
    bool count021101, bool renderRoot);
struct ProbeRenderContext { Scan* scan; std::wstring windowIndex; bool count021101; };
static BOOL CALLBACK ProbeChromiumRenderChild(HWND child, LPARAM raw) {
  if (ClassName(child) != L"Chrome_RenderWidgetHostHWND") return TRUE;
  ProbeRenderContext* context = reinterpret_cast<ProbeRenderContext*>(raw);
  // Chromium keeps the web page's accessibility tree under its render-host
  // child, not always under the top-level Edge window. Inspect that root too.
  ProbeAccessibility(child, context->scan, context->windowIndex,
      context->count021101, true);
  return TRUE;
}
static void ProbeAccessibility(HWND hwnd, Scan* scan, const std::wstring& windowIndex,
    bool count021101 = false, bool renderRoot = false) {
  RECT windowRect = {};
  GetWindowRect(hwnd, &windowRect);
  IUIAutomation* automation = nullptr;
  if (FAILED(CoCreateInstance(CLSID_CUIAutomation, nullptr, CLSCTX_INPROC_SERVER,
      IID_IUIAutomation, reinterpret_cast<void**>(&automation))) || !automation) return;
  IUIAutomationElement* root = nullptr;
  IUIAutomationCondition* condition = nullptr;
  IUIAutomationElementArray* elements = nullptr;
  if (SUCCEEDED(automation->ElementFromHandle(hwnd, &root)) && root &&
      SUCCEEDED(automation->CreateTrueCondition(&condition)) && condition &&
      SUCCEEDED(root->FindAll(TreeScope_Descendants, condition, &elements)) && elements) {
    int length = 0;
    if (SUCCEEDED(elements->get_Length(&length))) {
      scan->uiaElements += length;
      for (int i = 0; i < length && i < 1000; ++i) {
        IUIAutomationElement* item = nullptr;
        if (FAILED(elements->GetElement(i, &item)) || !item) continue;
        BSTR raw = nullptr;
        std::wstring name;
        if (SUCCEEDED(item->get_CurrentName(&raw)) && raw) {
          name.assign(raw, SysStringLen(raw));
          std::transform(name.begin(), name.end(), name.begin(), towlower);
          if (name.find(L"csv") != std::wstring::npos) ++scan->csvControls;
          if (name.find(L"visualizar") != std::wstring::npos) ++scan->visualizeControls;
          if (name.find(L"atalho") != std::wstring::npos) ++scan->shortcutControls;
          SysFreeString(raw);
        }
        CONTROLTYPEID type = 0;
        RECT rect = {};
        BOOL offscreen = TRUE;
        if (SUCCEEDED(item->get_CurrentControlType(&type)) &&
            SUCCEEDED(item->get_CurrentBoundingRectangle(&rect)) &&
            SUCCEEDED(item->get_CurrentIsOffscreen(&offscreen)) && !offscreen &&
            rect.left >= windowRect.left && rect.right <= windowRect.right &&
            rect.top >= windowRect.top && rect.bottom <= windowRect.bottom &&
            rect.right > rect.left + 2 && rect.bottom > rect.top + 2) {
          if (count021101 && IsProbeStaticLabelType(type) &&
              !name.empty() && rect.right-rect.left <= 700 && rect.bottom-rect.top <= 90) {
            const std::wstring label=NormalizeProbeLabel(name);
            if (label.find(L"area") != std::wstring::npos) ++scan->countAreaLabels;
            if (label.find(L"setor") != std::wstring::npos) ++scan->countSectorLabels;
            if (label.find(L"local") != std::wstring::npos) ++scan->countLocalLabels;
            if (label.find(L"zona") != std::wstring::npos || label.find(L"regiao") != std::wstring::npos) ++scan->countZoneLabels;
            if (label.find(L"rua") != std::wstring::npos) ++scan->countStreetLabels;
            if (label.find(L"corredor") != std::wstring::npos) ++scan->countAisleLabels;
            if (label.find(L"prateleira") != std::wstring::npos || label.find(L"estante") != std::wstring::npos) ++scan->countRackLabels;
            if (label.find(L"endereco") != std::wstring::npos || label.find(L"posicao") != std::wstring::npos) ++scan->countAddressLabels;
            if (label.find(L"armazem") != std::wstring::npos) ++scan->countWarehouseLabels;
            if (label.find(L"deposito") != std::wstring::npos) ++scan->countDepositLabels;
            if (label.find(L"contagem") != std::wstring::npos) ++scan->countCountLabels;
          }
          if ((type == UIA_EditControlTypeId || type == UIA_ComboBoxControlTypeId ||
               type == UIA_CheckBoxControlTypeId || type == UIA_ButtonControlTypeId) &&
              scan->layout.size() < 90) {
          const wchar_t* kind = type == UIA_EditControlTypeId ? L"E" :
              type == UIA_ComboBoxControlTypeId ? L"C" :
              type == UIA_CheckBoxControlTypeId ? L"K" : L"B";
          // Geometry and control type only: never transmit field contents or names.
          scan->layout.push_back(windowIndex + L":" + kind + L":" +
              std::to_wstring(rect.left-windowRect.left) + L":" +
              std::to_wstring(rect.top-windowRect.top) + L":" +
              std::to_wstring(rect.right-rect.left) + L":" +
              std::to_wstring(rect.bottom-rect.top));
          }
        }
        item->Release();
      }
    }
  }
  if (elements) elements->Release();
  if (condition) condition->Release();
  if (root) root->Release();
  automation->Release();
  if (!renderRoot) {
    ProbeRenderContext context = {scan, windowIndex, count021101};
    EnumChildWindows(hwnd, ProbeChromiumRenderChild, reinterpret_cast<LPARAM>(&context));
  }
}

static std::wstring ClassName(HWND hwnd) {
  wchar_t name[128] = {};
  GetClassNameW(hwnd, name, 128);
  return name;
}

static bool IsPromax(IHTMLDocument2* document) {
  BSTR raw = nullptr;
  if (FAILED(document->get_URL(&raw)) || !raw) return false;
  std::wstring url(raw, SysStringLen(raw));
  SysFreeString(raw);
  std::transform(url.begin(), url.end(), url.begin(), towlower);
  const std::wstring prefix = L"https://imperio.promaxcloud.com.br";
  return url.compare(0, prefix.size(), prefix) == 0 &&
         (url.size() == prefix.size() || url[prefix.size()] == L'/');
}

// Edge IE mode may not expose IHTMLDocument2 through OBJID_NATIVEOM.
// Try MSHTML's documented WM_HTML_GETOBJECT bridge before declaring the
// legacy page inaccessible.
static IHTMLDocument2* GetHtmlDocumentFromWindow(HWND child) {
  IHTMLDocument2* document = nullptr;
  HRESULT hr = AccessibleObjectFromWindow(child, OBJID_NATIVEOM,
      IID_IHTMLDocument2, reinterpret_cast<void**>(&document));
  if (SUCCEEDED(hr) && document) return document;

  const UINT message = RegisterWindowMessageW(L"WM_HTML_GETOBJECT");
  if (!message) return nullptr;
  DWORD_PTR response = 0;
  if (!SendMessageTimeoutW(child, message, 0, 0,
      SMTO_ABORTIFHUNG | SMTO_BLOCK, 1200, &response) || response == 0)
    return nullptr;

  document = nullptr;
  hr = ObjectFromLresult(static_cast<LRESULT>(response), IID_IHTMLDocument2,
      0, reinterpret_cast<void**>(&document));
  return SUCCEEDED(hr) ? document : nullptr;
}

struct PromaxSurfaceState { bool found = false; };
static BOOL CALLBACK FindPromaxDocumentChild(HWND child, LPARAM raw) {
  if (ClassName(child) != L"Internet Explorer_Server") return TRUE;
  IHTMLDocument2* document = GetHtmlDocumentFromWindow(child);
  if (!document) return TRUE;
  const bool matched = IsPromax(document);
  document->Release();
  if (matched) {
    reinterpret_cast<PromaxSurfaceState*>(raw)->found = true;
    return FALSE;
  }
  return TRUE;
}
static bool HasForeground(HWND hwnd);

static bool HasPromaxDocumentSurface(HWND hwnd) {
  // Only the foreground Promax window can host the operator's visible
  // shortcut. Ignore hidden/background Promax windows during 02.11.01 lookup.
  if (!HasForeground(hwnd)) return false;
  PromaxSurfaceState state;
  EnumChildWindows(hwnd, FindPromaxDocumentChild, reinterpret_cast<LPARAM>(&state));
  return state.found;
}

struct PromaxReportDocumentState {
  bool stockMovement = false;
  bool report031120 = false;
};

// The Edge frame title is not stable while a Promax report changes from its
// filter form to the results grid. Identify the live authenticated MSHTML
// document locally by its own title or by the report's known field headers.
// Never return page text or field values to the agent process or telemetry.
static BOOL CALLBACK FindPromaxReportDocumentChild(HWND child, LPARAM raw) {
  if (ClassName(child) != L"Internet Explorer_Server") return TRUE;
  IHTMLDocument2* document = GetHtmlDocumentFromWindow(child);
  if (!document) return TRUE;
  PromaxReportDocumentState* state =
      reinterpret_cast<PromaxReportDocumentState*>(raw);
  if (IsPromax(document)) {
    BSTR rawTitle = nullptr;
    std::wstring title;
    if (SUCCEEDED(document->get_title(&rawTitle)) && rawTitle)
      title.assign(rawTitle, SysStringLen(rawTitle));
    if (rawTitle) SysFreeString(rawTitle);
    const std::wstring normalizedTitle = NormalizeProbeLabel(title);
    state->stockMovement = state->stockMovement ||
        (normalizedTitle.find(L"movimentacao") != std::wstring::npos &&
         normalizedTitle.find(L"estoque") != std::wstring::npos);
    state->report031120 = state->report031120 ||
        normalizedTitle.find(L"planilhadeacompanhamento") != std::wstring::npos ||
        normalizedTitle.find(L"031120") != std::wstring::npos;

    // Read body text only when the document title is generic. This is used
    // solely for report identity, and is never persisted or transmitted.
    if (!state->stockMovement || !state->report031120) {
      IHTMLElement* body = nullptr;
      if (SUCCEEDED(document->get_body(&body)) && body) {
        BSTR rawText = nullptr;
        if (SUCCEEDED(body->get_innerText(&rawText)) && rawText) {
          std::wstring text(rawText, SysStringLen(rawText));
          SysFreeString(rawText);
          if (text.size() > 40000) text.resize(40000);
          const std::wstring normalized = NormalizeProbeLabel(text);

          if (!state->stockMovement) {
            const bool reportHeading =
                normalized.find(L"movimentacaodoestoque") != std::wstring::npos;
            const bool supplier = normalized.find(L"fornec") != std::wstring::npos ||
                normalized.find(L"fornecedor") != std::wstring::npos;
            const bool documentNo = normalized.find(L"docum") != std::wstring::npos ||
                normalized.find(L"documento") != std::wstring::npos;
            const bool item = normalized.find(L"item") != std::wstring::npos;
            const bool operation = normalized.find(L"operacao") != std::wstring::npos;
            const bool unit = normalized.find(L"unidade") != std::wstring::npos ||
                normalized.find(L"unid") != std::wstring::npos;
            const bool quantity = normalized.find(L"qtdeentrada") != std::wstring::npos ||
                normalized.find(L"quantidadeentrada") != std::wstring::npos;
            const int headers = static_cast<int>(supplier) +
                static_cast<int>(documentNo) + static_cast<int>(item) +
                static_cast<int>(operation) + static_cast<int>(unit) +
                static_cast<int>(quantity);
            state->stockMovement = reportHeading ||
                (supplier && documentNo && item && operation && headers >= 5);
          }

          if (!state->report031120) {
            const bool date = normalized.find(L"data") != std::wstring::npos;
            const bool vehicle = normalized.find(L"veiculo") != std::wstring::npos;
            const bool map = normalized.find(L"mapa") != std::wstring::npos;
            const bool classification = normalized.find(L"classificacao") != std::wstring::npos;
            const bool visualize = normalized.find(L"visualizar") != std::wstring::npos;
            const bool resultGrid = normalized.find(L"fase") != std::wstring::npos ||
                normalized.find(L"entradacdd") != std::wstring::npos ||
                normalized.find(L"puxada") != std::wstring::npos;
            const bool filterForm = classification && date && vehicle && map && visualize;
            state->report031120 = normalized.find(L"planilhadeacompanhamento") !=
                std::wstring::npos || (date && vehicle && map && resultGrid) || filterForm;
          }
        }
        body->Release();
      }
    }
  }
  document->Release();
  return TRUE;
}
static PromaxReportDocumentState ReadPromaxReportDocument(HWND hwnd) {
  PromaxReportDocumentState state;
  EnumChildWindows(hwnd, FindPromaxReportDocumentChild, reinterpret_cast<LPARAM>(&state));
  return state;
}
static bool HasStockMovementDocument(HWND hwnd) {
  return ReadPromaxReportDocument(hwnd).stockMovement;
}
static bool Has031120PromaxDocument(HWND hwnd) {
  return ReadPromaxReportDocument(hwnd).report031120;
}


// Read the live document locally to distinguish the report from Edge's
// generic browser frame. Page URL, title and entered data are never telemetry.
static bool Is021101PromaxDocument(HWND child) {
  if (ClassName(child) != L"Internet Explorer_Server") return false;
  IHTMLDocument2* document = GetHtmlDocumentFromWindow(child);
  if (!document) return false;

  bool matched = false;
  if (IsPromax(document)) {
    BSTR rawTitle = nullptr;
    BSTR rawUrl = nullptr;
    std::wstring title, url;
    if (SUCCEEDED(document->get_title(&rawTitle)) && rawTitle)
      title.assign(rawTitle, SysStringLen(rawTitle));
    if (SUCCEEDED(document->get_URL(&rawUrl)) && rawUrl)
      url.assign(rawUrl, SysStringLen(rawUrl));
    if (rawTitle) SysFreeString(rawTitle);
    if (rawUrl) SysFreeString(rawUrl);
    std::transform(title.begin(), title.end(), title.begin(), towlower);
    std::transform(url.begin(), url.end(), url.begin(), towlower);
    const bool countTitle =
        title.find(L"conciliacao da contagem") != std::wstring::npos ||
        title.find(L"conciliação da contagem") != std::wstring::npos;
    const bool countEndpoint =
        url.find(L"/pp00100.exe") != std::wstring::npos &&
        url.find(L"ppopcao=7") != std::wstring::npos;
    matched = countTitle || countEndpoint;
  }
  document->Release();
  return matched;
}

struct Find021101DocumentState { bool found = false; };
static BOOL CALLBACK Find021101DocumentChild(HWND child, LPARAM raw) {
  if (Is021101PromaxDocument(child)) {
    reinterpret_cast<Find021101DocumentState*>(raw)->found = true;
    return FALSE;
  }
  return TRUE;
}
static bool Has021101PromaxDocument(HWND hwnd) {
  Find021101DocumentState state;
  EnumChildWindows(hwnd, Find021101DocumentChild, reinterpret_cast<LPARAM>(&state));
  return state.found;
}

static void InspectEdgeWindow(HWND hwnd, bool* automated, int* tabItems, bool* hasPromaxTab) {
  *automated = false;
  *tabItems = 0;
  *hasPromaxTab = false;
  IUIAutomation* automation = nullptr;
  IUIAutomationElement* root = nullptr;
  IUIAutomationCondition* condition = nullptr;
  IUIAutomationElementArray* elements = nullptr;
  if (FAILED(CoCreateInstance(CLSID_CUIAutomation, nullptr, CLSCTX_INPROC_SERVER,
      IID_IUIAutomation, reinterpret_cast<void**>(&automation))) || !automation) return;
  if (SUCCEEDED(automation->ElementFromHandle(hwnd, &root)) && root &&
      SUCCEEDED(automation->CreateTrueCondition(&condition)) && condition &&
      SUCCEEDED(root->FindAll(TreeScope_Descendants, condition, &elements)) && elements) {
    int count = 0;
    elements->get_Length(&count);
    for (int i = 0; i < count && i < 2000; ++i) {
      IUIAutomationElement* item = nullptr;
      if (FAILED(elements->GetElement(i, &item)) || !item) continue;
      CONTROLTYPEID type = 0;
      const bool isTab = SUCCEEDED(item->get_CurrentControlType(&type)) && type == UIA_TabItemControlTypeId;
      if (isTab) ++(*tabItems);
      BSTR raw = nullptr;
      if (SUCCEEDED(item->get_CurrentName(&raw)) && raw) {
        std::wstring name(raw, SysStringLen(raw));
        std::transform(name.begin(), name.end(), name.begin(), towlower);
        if (isTab && name.find(L"promaxweb") != std::wstring::npos) *hasPromaxTab = true;
        // Match the browser's automation banner, never arbitrary page content.
        // A ChatGPT tab discussing WebDriver must not exclude a normal Edge window.
        if (type == UIA_TextControlTypeId && name.size() < 180 &&
            (name.find(L"is being controlled by automated test software") != std::wstring::npos ||
             (name.find(L"está sendo controlado") != std::wstring::npos &&
              name.find(L"software de teste") != std::wstring::npos))) {
          *automated = true;
        }
        SysFreeString(raw);
      }
      item->Release();
    }
  }
  if (elements) elements->Release();
  if (condition) condition->Release();
  if (root) root->Release();
  automation->Release();
}

struct EdgeWindowCacheEntry {
  HWND hwnd;
  DWORD checkedAt;
  bool automated;
  int tabItems;
  bool hasPromaxTab;
};
static void InspectEdgeWindowCached(HWND hwnd,bool* automated,int* tabItems,bool* hasPromaxTab) {
  static thread_local std::vector<EdgeWindowCacheEntry> cache;
  const DWORD now=GetTickCount();
  for(auto& entry:cache) {
    if(entry.hwnd==hwnd && static_cast<DWORD>(now-entry.checkedAt)<=5000) {
      *automated=entry.automated;
      *tabItems=entry.tabItems;
      *hasPromaxTab=entry.hasPromaxTab;
      return;
    }
  }
  bool foundAutomation=false,foundPromaxTab=false;
  int foundTabs=0;
  InspectEdgeWindow(hwnd,&foundAutomation,&foundTabs,&foundPromaxTab);
  bool updated=false;
  for(auto& entry:cache) {
    if(entry.hwnd==hwnd) {
      entry.checkedAt=now;entry.automated=foundAutomation;
      entry.tabItems=foundTabs;entry.hasPromaxTab=foundPromaxTab;
      updated=true;break;
    }
  }
  if(!updated) {
    if(cache.size()>=16)cache.erase(cache.begin());
    cache.push_back({hwnd,now,foundAutomation,foundTabs,foundPromaxTab});
  }
  *automated=foundAutomation;
  *tabItems=foundTabs;
  *hasPromaxTab=foundPromaxTab;
}

static BOOL CALLBACK VisitChild(HWND hwnd, LPARAM state) {
  if (ClassName(hwnd) != L"Internet Explorer_Server") return TRUE;
  Scan* scan = reinterpret_cast<Scan*>(state);
  bool accessible = false, promax = false;
  IHTMLDocument2* document = GetHtmlDocumentFromWindow(hwnd);
  if (document) {
    accessible = true;
    promax = IsPromax(document);
    document->Release();
  }
  scan->surfaces.push_back({promax, accessible, scan->edgeWindow});
  return TRUE;
}

static BOOL CALLBACK VisitWindow(HWND hwnd, LPARAM state) {
  const std::wstring windowClass = ClassName(hwnd);
  const bool chromiumWindow = windowClass == L"Chrome_WidgetWin_1";
  const bool legacyIeFrame = windowClass == L"IEFrame";
  if (!chromiumWindow && !legacyIeFrame) return TRUE;
  Scan* scan = reinterpret_cast<Scan*>(state);
  wchar_t rawTitle[512] = {};
  GetWindowTextW(hwnd, rawTitle, 512);
  std::wstring title(rawTitle);
  std::transform(title.begin(), title.end(), title.begin(), towlower);
  const bool stockReport = title.find(L"movimenta") != std::wstring::npos &&
      title.find(L"estoque") != std::wstring::npos;
  const bool countReport = title.find(L"02.11.01") != std::wstring::npos ||
      title.find(L"conciliacao da contagem") != std::wstring::npos ||
      title.find(L"conciliação da contagem") != std::wstring::npos ||
      Has021101PromaxDocument(hwnd) || LooksLike021101Form(hwnd);
  if (countReport) {
    ++scan->count021101Windows;
    ProbeAccessibility(hwnd, scan, L"Q" + std::to_wstring(scan->count021101Windows), true);
  } else if (stockReport) {
    ++scan->reportWindows;
    ProbeAccessibility(hwnd, scan, std::to_wstring(scan->reportWindows));
  }
  const size_t before = scan->surfaces.size();
  const bool prior = scan->edgeWindow;
  scan->edgeWindow = true;
  EnumChildWindows(hwnd, VisitChild, state);
  scan->edgeWindow = prior;
  bool hasPromaxDocument = false;
  for (size_t i = before; i < scan->surfaces.size(); ++i) {
    if (scan->surfaces[i].promax) { hasPromaxDocument = true; break; }
  }
  // IEFrame windows are classified by their own MSHTML child document.
  // Chromium tab inspection below is not applicable to the legacy IE frame.
  if (!chromiumWindow) return TRUE;

  const bool titleLooksPromax = title.find(L"promaxweb") != std::wstring::npos;
  bool automated = false;
  bool hasPromaxTab = false;
  int tabItems = 0;
  InspectEdgeWindowCached(hwnd, &automated, &tabItems, &hasPromaxTab);
  const bool promaxWindow = titleLooksPromax || hasPromaxTab || hasPromaxDocument;
  RECT bounds = {};
  if (IsWindowVisible(hwnd) && GetWindowRect(hwnd, &bounds) &&
      bounds.right-bounds.left > 500 && scan->windows.size() < 20) {
    const std::wstring kind = countReport ? L"COUNT" :
        title.find(L"ocp carregamento") != std::wstring::npos ? L"OCP" :
        stockReport ? L"STOCK" : promaxWindow ? L"HOME" : L"OTHER";
    HWND owner = GetAncestor(hwnd, GA_ROOTOWNER);
    scan->windows.push_back(kind + L":enabled=" + std::to_wstring(IsWindowEnabled(hwnd) ? 1 : 0) +
        L":foreground=" + std::to_wstring(GetAncestor(GetForegroundWindow(), GA_ROOT) == hwnd ? 1 : 0) +
        L":owner_enabled=" + std::to_wstring(IsWindowEnabled(owner) ? 1 : 0));
  }
  if (promaxWindow && !automated && !stockReport && !countReport) {
    ++scan->homeWindows;
    // The IE-mode document is the authoritative signal when Edge's tab title
    // is generic or its accessibility tree omits the tab item.
    if (titleLooksPromax || hasPromaxDocument) {
      const bool foregroundPromax = GetAncestor(GetForegroundWindow(), GA_ROOT) == hwnd;
      if (foregroundPromax) ++scan->countActivePromaxWindows;
      ProbeAccessibility(hwnd, scan, L"H" + std::to_wstring(scan->homeWindows), foregroundPromax);
    }
  }
  return TRUE;
}

static void SetInt(napi_env env, napi_value out, const char* key, int value) {
  napi_value number;
  napi_create_int32(env, value, &number);
  napi_set_named_property(env, out, key, number);
}

static void SetLayout(napi_env env, napi_value out, const Scan& scan) {
  napi_value array;
  napi_create_array_with_length(env, scan.layout.size(), &array);
  for (size_t i = 0; i < scan.layout.size(); ++i) {
    napi_value value;
    napi_create_string_utf16(env, reinterpret_cast<const char16_t*>(scan.layout[i].c_str()),
        scan.layout[i].size(), &value);
    napi_set_element(env, array, static_cast<uint32_t>(i), value);
  }
  napi_set_named_property(env, out, "layout", array);
  napi_value windows; napi_create_array_with_length(env,scan.windows.size(),&windows);
  for(size_t i=0;i<scan.windows.size();++i){napi_value v;napi_create_string_utf16(env,reinterpret_cast<const char16_t*>(scan.windows[i].c_str()),scan.windows[i].size(),&v);napi_set_element(env,windows,static_cast<uint32_t>(i),v);}
  napi_set_named_property(env,out,"windows",windows);
}

static napi_value Probe(napi_env env, napi_callback_info info) {
  napi_value out;
  napi_create_object(env, &out);
  Scan scan = {};
  // Node may initialize its main thread in MTA. MSHTML automation requires
  // an STA; use a dedicated thread so COM cannot inherit Node's apartment.
  std::thread worker([&scan]() {
    const HRESULT initialized = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    if (SUCCEEDED(initialized)) {
      EnumWindows(VisitWindow, reinterpret_cast<LPARAM>(&scan));
      CoUninitialize();
    }
  });
  worker.join();
  int promax = 0, accessible = 0;
  for (const Surface& surface : scan.surfaces) {
    if (surface.promax) ++promax;
    if (surface.accessible) ++accessible;
  }
  SetInt(env, out, "ieModeSurfaces", static_cast<int>(scan.surfaces.size()));
  SetInt(env, out, "accessibleSurfaces", accessible);
  SetInt(env, out, "promaxSurfaces", promax);
  SetInt(env, out, "reportWindows", scan.reportWindows);
  SetInt(env, out, "homeWindows", scan.homeWindows);
  SetInt(env, out, "shortcutControls", scan.shortcutControls);
  SetInt(env, out, "uiaElements", scan.uiaElements);
  SetInt(env, out, "csvControls", scan.csvControls);
  SetInt(env, out, "visualizeControls", scan.visualizeControls);
  SetInt(env, out, "count021101Windows", scan.count021101Windows);
  SetInt(env, out, "countActivePromaxWindows", scan.countActivePromaxWindows);
  SetInt(env, out, "countAreaLabels", scan.countAreaLabels);
  SetInt(env, out, "countSectorLabels", scan.countSectorLabels);
  SetInt(env, out, "countLocalLabels", scan.countLocalLabels);
  SetInt(env, out, "countZoneLabels", scan.countZoneLabels);
  SetInt(env, out, "countStreetLabels", scan.countStreetLabels);
  SetInt(env, out, "countAisleLabels", scan.countAisleLabels);
  SetInt(env, out, "countRackLabels", scan.countRackLabels);
  SetInt(env, out, "countAddressLabels", scan.countAddressLabels);
  SetInt(env, out, "countWarehouseLabels", scan.countWarehouseLabels);
  SetInt(env, out, "countDepositLabels", scan.countDepositLabels);
  SetInt(env, out, "countCountLabels", scan.countCountLabels);
  SetLayout(env, out, scan);
  return out;
}

struct TargetWindow { HWND hwnd; bool home; int score; };
static BOOL CALLBACK FindTarget(HWND hwnd, LPARAM raw) {
  TargetWindow* target = reinterpret_cast<TargetWindow*>(raw);
  // Never resurrect a minimized Edge instance just to run an automation task.
  if (!IsWindowVisible(hwnd) || IsIconic(hwnd) || ClassName(hwnd) != L"Chrome_WidgetWin_1") return TRUE;
  wchar_t title[512] = {};
  GetWindowTextW(hwnd, title, 512);
  std::wstring name(title);
  std::transform(name.begin(), name.end(), name.begin(), towlower);
  const bool reportTitleMatch =
      name.find(L"movimenta") != std::wstring::npos && name.find(L"estoque") != std::wstring::npos;
  // Edge may keep a generic frame title while the IE-mode report document
  // already has the exact stock-movement title. Match only the Promax MSHTML
  // document, never a generic tab or a different site's page.
  const bool reportMatch = reportTitleMatch || HasStockMovementDocument(hwnd);
  if (!target->home) {
    if (!reportMatch) return TRUE;
    // A report may keep a generic Edge frame title after Visualizar. Prefer
    // the exact report title, then the visible foreground window, and never
    // select an arbitrary Promax tab for the CSV action.
    const int score = (reportTitleMatch ? 500 : 250) +
        (HasForeground(hwnd) ? 1000 : 0) + (IsWindowEnabled(hwnd) ? 10 : 0);
    if (!target->hwnd || score > target->score) {
      target->hwnd = hwnd;
      target->score = score;
    }
    return TRUE;
  }

  bool automated = false;
  bool hasPromaxTab = false;
  int tabItems = 0;
  InspectEdgeWindow(hwnd, &automated, &tabItems, &hasPromaxTab);
  // IE mode can expose the live Promax document even when Edge's title and
  // UI Automation tab item are generic or temporarily unavailable.
  const bool hasPromaxDocument = HasPromaxDocumentSurface(hwnd);
  const bool match = name.find(L"promaxweb") != std::wstring::npos ||
      hasPromaxTab || hasPromaxDocument;
  if (!match || automated) return TRUE;

  // A second Edge window can also contain a Promax tab (including an old
  // automation window). Prefer the window the operator is actually using;
  // tab count alone selected the wrong background window on the ADM PC.
  const int score = 100 + tabItems +
      (name.find(L"promaxweb") != std::wstring::npos ? 100 : 0) +
      (GetAncestor(GetForegroundWindow(), GA_ROOT) == hwnd ? 1000 : 0);
  if (!target->hwnd || score > target->score) {
    target->hwnd = hwnd;
    target->score = score;
  }
  return TRUE;
}

static bool Key(WORD vk, bool up = false) {
  INPUT input = {};
  input.type = INPUT_KEYBOARD;
  input.ki.wVk = vk;
  input.ki.dwFlags = up ? KEYEVENTF_KEYUP : 0;
  return SendInput(1, &input, sizeof(input)) == 1;
}
static bool TypeText(const std::wstring& value) {
  for (wchar_t c : value) {
    const SHORT mapped = VkKeyScanW(c);
    if (mapped == -1) return false;
    const bool shift = (HIBYTE(mapped) & 1) != 0;
    if (shift && !Key(VK_SHIFT)) return false;
    const WORD vk = LOBYTE(mapped);
    const bool sent = Key(vk) && Key(vk, true);
    if (shift && !Key(VK_SHIFT, true)) return false;
    if (!sent) return false;
  }
  return true;
}
static bool ClickPoint(int x, int y) {
  if (!SetCursorPos(x, y)) return false;
  INPUT events[2] = {};
  events[0].type = events[1].type = INPUT_MOUSE;
  events[0].mi.dwFlags = MOUSEEVENTF_LEFTDOWN;
  events[1].mi.dwFlags = MOUSEEVENTF_LEFTUP;
  return SendInput(2, events, sizeof(INPUT)) == 2;
}
static bool HasForeground(HWND hwnd) {
  if (!hwnd || !IsWindow(hwnd)) return false;
  const HWND foreground = GetForegroundWindow();
  if (foreground == hwnd || GetAncestor(foreground, GA_ROOT) == hwnd ||
      IsChild(hwnd, foreground)) return true;

  // Edge/IE may own a separate active popup HWND. Treat it as the visible
  // foreground surface only when it belongs to the same process and is an
  // Edge/IE window; never infer focus from an unrelated dialog.
  const HWND popup = GetLastActivePopup(hwnd);
  if (!popup || popup == hwnd || !IsWindow(popup) ||
      !IsWindowVisible(popup) || !IsWindowEnabled(popup)) return false;
  DWORD ownerPid = 0, popupPid = 0;
  GetWindowThreadProcessId(hwnd, &ownerPid);
  GetWindowThreadProcessId(popup, &popupPid);
  if (!ownerPid || ownerPid != popupPid) return false;
  const std::wstring popupClass = ClassName(popup);
  if (popupClass != L"Chrome_WidgetWin_1" && popupClass != L"IEFrame") return false;
  return foreground == popup || GetAncestor(foreground, GA_ROOT) == popup ||
      IsChild(popup, foreground);
}

static bool LooksLike021101Form(HWND hwnd);
struct Find021101WindowState {
  HWND hwnd = nullptr;
  int score = -1;
  bool requireReport = false;
  bool fastReportOnly = false;
};
static BOOL CALLBACK Find021101Window(HWND hwnd, LPARAM raw) {
  // Minimized report windows are not valid automation targets.
  if (!IsWindowVisible(hwnd) || IsIconic(hwnd)) return TRUE;
  Find021101WindowState* state = reinterpret_cast<Find021101WindowState*>(raw);
  const std::wstring windowClass = ClassName(hwnd);
  const bool chromiumWindow = windowClass == L"Chrome_WidgetWin_1";
  if (!chromiumWindow && windowClass != L"IEFrame") return TRUE;

  wchar_t title[512] = {};
  GetWindowTextW(hwnd, title, 512);
  std::wstring name(title);
  std::transform(name.begin(), name.end(), name.begin(), towlower);
  const bool titleMatch =
      name.find(L"conciliacao da contagem") != std::wstring::npos ||
      name.find(L"conciliação da contagem") != std::wstring::npos ||
      name.find(L"02.11.01") != std::wstring::npos;
  const bool documentMatch = !titleMatch && Has021101PromaxDocument(hwnd);

  // A title or URL identifies a candidate, not a usable filter form. Require
  // live 02.11.01 controls before returning it; otherwise an old/results/
  // partially-loaded tab can win the fast lookup and hide the real form.
  const bool formMatch = LooksLike021101Form(hwnd);
  if (state->requireReport && !formMatch) return TRUE;

  if (state->fastReportOnly) {
    if (!titleMatch && !documentMatch) return TRUE;
    int score = formMatch ? 500 : 0;
    if (HasForeground(hwnd)) score += 50;
    if (IsWindowEnabled(hwnd)) score += 10;
    if (score > state->score) {
      state->hwnd = hwnd;
      state->score = score;
    }
    return TRUE;
  }

  bool automated = false;
  bool hasPromaxTab = false;
  int tabItems = 0;
  if (chromiumWindow)
    InspectEdgeWindowCached(hwnd, &automated, &tabItems, &hasPromaxTab);
  const bool genericPromaxTab = !state->requireReport && !formMatch && chromiumWindow &&
      (name.find(L"promaxweb") != std::wstring::npos || hasPromaxTab);
  const bool promaxDocument = !titleMatch && !documentMatch && !formMatch &&
      !genericPromaxTab && HasPromaxDocumentSurface(hwnd);
  const bool promaxSurfaceMatch = formMatch || genericPromaxTab || promaxDocument;
  if (state->requireReport && !formMatch) return TRUE;
  if (!titleMatch && !documentMatch && !promaxSurfaceMatch) return TRUE;
  if (automated && !titleMatch && !documentMatch && !formMatch) return TRUE;

  int score = formMatch ? 500 : titleMatch ? 300 : documentMatch ? 200 : genericPromaxTab ? 150 : 100;
  if (HasForeground(hwnd)) score += 50;
  if (IsWindowEnabled(hwnd)) score += 10;
  if (score > state->score) {
    state->hwnd = hwnd;
    state->score = score;
  }
  return TRUE;
}
static HWND WaitFor021101Window(int attempts, bool requireReport = false) {
  HWND previous = nullptr;
  // First try the cheap exact title/document lookup. If it does not appear,
  // fall back to a structural check of the live 02.11.01 form. This is only
  // used during a requested report run, not on every heartbeat.
  const int fastAttempts = requireReport ? std::min(attempts, 12) : 0;
  for (int i = 0; i < attempts; ++i) {
    Find021101WindowState state;
    state.requireReport = requireReport;
    state.fastReportOnly = requireReport && i < fastAttempts;
    EnumWindows(Find021101Window, reinterpret_cast<LPARAM>(&state));
    if (state.hwnd && state.hwnd == previous) return state.hwnd;
    previous = state.hwnd;
    if (i + 1 < attempts) Sleep(250);
  }
  return nullptr;
}

static bool FocusWindow(HWND hwnd) {
  // A report action must never restore, raise or cycle a minimized browser.
  if (!hwnd || !IsWindow(hwnd) || !IsWindowVisible(hwnd) || IsIconic(hwnd)) return false;
  if (HasForeground(hwnd)) return true;

  // Request foreground once. Do not attach input queues, synthesize ALT,
  // bring unrelated windows to top or set a second active window. If Windows
  // denies activation, stop before any mouse/keyboard action is sent.
  SetForegroundWindow(hwnd);
  Sleep(180);
  return HasForeground(hwnd);
}
static bool ActivatePromaxTab(HWND hwnd) {
  if (!hwnd || !IsWindow(hwnd) || !HasForeground(hwnd)) return false;

  RECT promaxTab = {};
  bool tabFound = false;
  bool selected = false;
  bool selectionKnown = false;
  IUIAutomation* automation = nullptr;
  IUIAutomationElement* root = nullptr;
  IUIAutomationCondition* condition = nullptr;
  IUIAutomationElementArray* elements = nullptr;
  if (SUCCEEDED(CoCreateInstance(CLSID_CUIAutomation, nullptr, CLSCTX_INPROC_SERVER,
      IID_IUIAutomation, reinterpret_cast<void**>(&automation))) && automation &&
      SUCCEEDED(automation->ElementFromHandle(hwnd, &root)) && root &&
      SUCCEEDED(automation->CreateTrueCondition(&condition)) && condition &&
      SUCCEEDED(root->FindAll(TreeScope_Descendants, condition, &elements)) && elements) {
    int count = 0;
    elements->get_Length(&count);
    int candidates = 0;
    for (int i = 0; i < count && i < 2500; ++i) {
      IUIAutomationElement* item = nullptr;
      if (FAILED(elements->GetElement(i, &item)) || !item) continue;
      CONTROLTYPEID type = 0;
      BSTR raw = nullptr;
      RECT rect = {};
      if (SUCCEEDED(item->get_CurrentControlType(&type)) && type == UIA_TabItemControlTypeId &&
          SUCCEEDED(item->get_CurrentName(&raw)) && raw &&
          SUCCEEDED(item->get_CurrentBoundingRectangle(&rect)) &&
          rect.right > rect.left && rect.bottom > rect.top) {
        std::wstring name(raw, SysStringLen(raw));
        std::transform(name.begin(), name.end(), name.begin(), towlower);
        if (name.find(L"promaxweb") != std::wstring::npos) {
          ++candidates;
          VARIANT value;
          VariantInit(&value);
          const HRESULT property = item->GetCurrentPropertyValue(
              UIA_SelectionItemIsSelectedPropertyId, &value);
          const bool hasSelectedState = SUCCEEDED(property) && value.vt == VT_BOOL;
          const bool isSelected = hasSelectedState && value.boolVal == VARIANT_TRUE;
          if (!tabFound || isSelected) {
            promaxTab = rect;
            tabFound = true;
            selectionKnown = hasSelectedState;
            selected = isSelected;
          }
          VariantClear(&value);
        }
      }
      if (raw) SysFreeString(raw);
      item->Release();
    }
    // Several same-named Promax tabs are ambiguous unless UIA identifies
    // exactly one selected tab. Do not click a background/duplicate tab.
    if (candidates > 1 && (!selectionKnown || !selected)) tabFound = false;
  }
  if (elements) elements->Release();
  if (condition) condition->Release();
  if (root) root->Release();
  if (automation) automation->Release();

  // Titles are not authoritative: Edge can keep "PromaxWeb" in the frame
  // caption while another tab is actually selected. Require either the live
  // Promax IE document or the unique visible shortcut controls.
  if (!tabFound) {
    // The live foreground MSHTML document is the fallback when Edge does
    // not expose a TabItem in UI Automation. Do not trust the frame title.
    return HasPromaxDocumentSurface(hwnd);
  }

  if (!selected) {
    // Select the exact Promax tab through UI Automation instead of clicking
    // screen coordinates that could land on browser chrome or another window.
    IUIAutomation* tabAutomation = nullptr;
    IUIAutomationElement* tabElement = nullptr;
    IUIAutomationSelectionItemPattern* selection = nullptr;
    const POINT point = {
      (promaxTab.left + promaxTab.right) / 2,
      (promaxTab.top + promaxTab.bottom) / 2
    };
    bool selectedByPattern = false;
    if (SUCCEEDED(CoCreateInstance(CLSID_CUIAutomation, nullptr, CLSCTX_INPROC_SERVER,
        IID_IUIAutomation, reinterpret_cast<void**>(&tabAutomation))) && tabAutomation &&
        SUCCEEDED(tabAutomation->ElementFromPoint(point, &tabElement)) && tabElement) {
      CONTROLTYPEID type = 0;
      if (SUCCEEDED(tabElement->get_CurrentControlType(&type)) &&
          type == UIA_TabItemControlTypeId &&
          SUCCEEDED(tabElement->GetCurrentPatternAs(UIA_SelectionItemPatternId,
              IID_IUIAutomationSelectionItemPattern, reinterpret_cast<void**>(&selection))) && selection &&
          SUCCEEDED(selection->Select())) selectedByPattern = true;
    }
    if (selection) selection->Release();
    if (tabElement) tabElement->Release();
    if (tabAutomation) tabAutomation->Release();
    if (!selectedByPattern) return false;
    Sleep(350);
  }

  // Verify the active tab by its live IE-mode document or by the unique
  // shortcut input/OK pair before allowing any text to be entered.
  for (int attempt = 0; attempt < 12; ++attempt) {
    if (!HasForeground(hwnd)) return false;
    if (HasPromaxDocumentSurface(hwnd)) return true;
    Sleep(200);
  }
  return false;
}
static bool ReadString(napi_env env, napi_value object, const char* key, std::wstring* out, size_t maxLength = 40) {
  napi_value value;
  size_t length = 0;
  if (napi_get_named_property(env, object, key, &value) != napi_ok ||
      napi_get_value_string_utf16(env, value, nullptr, 0, &length) != napi_ok ||
      length > maxLength) return false;
  std::vector<char16_t> chars(length + 1);
  if (napi_get_value_string_utf16(env, value, chars.data(), chars.size(), &length) != napi_ok) return false;
  out->assign(reinterpret_cast<const wchar_t*>(chars.data()), length);
  return true;
}

struct VisibleControl { CONTROLTYPEID type; std::wstring name; RECT rect; long legacyRole=0; };
static void AppendControlsFromRoot(HWND source, const RECT& boundary,
    std::vector<VisibleControl>* found) {
  IUIAutomation* automation = nullptr;
  IUIAutomationElement* root = nullptr;
  IUIAutomationCondition* condition = nullptr;
  IUIAutomationElementArray* elements = nullptr;
  if (SUCCEEDED(CoCreateInstance(CLSID_CUIAutomation, nullptr, CLSCTX_INPROC_SERVER,
      IID_IUIAutomation, reinterpret_cast<void**>(&automation))) && automation &&
      SUCCEEDED(automation->ElementFromHandle(source, &root)) && root &&
      SUCCEEDED(automation->CreateTrueCondition(&condition)) && condition &&
      SUCCEEDED(root->FindAll(TreeScope_Descendants, condition, &elements)) && elements) {
    int count = 0;
    elements->get_Length(&count);
    for (int i = 0; i < count && i < 2000; ++i) {
      IUIAutomationElement* item = nullptr;
      if (FAILED(elements->GetElement(i, &item)) || !item) continue;
      RECT r = {};
      CONTROLTYPEID type = 0;
      BOOL offscreen = TRUE;
      if (SUCCEEDED(item->get_CurrentControlType(&type)) &&
          SUCCEEDED(item->get_CurrentBoundingRectangle(&r)) &&
          SUCCEEDED(item->get_CurrentIsOffscreen(&offscreen)) && !offscreen &&
          r.left >= boundary.left && r.right <= boundary.right &&
          r.top >= boundary.top && r.bottom <= boundary.bottom &&
          r.right > r.left + 2 && r.bottom > r.top + 2) {
        BSTR raw = nullptr;
        std::wstring name;
        if (SUCCEEDED(item->get_CurrentName(&raw)) && raw) {
          name.assign(raw, SysStringLen(raw));
          std::transform(name.begin(), name.end(), name.begin(), towlower);
        }
        if (raw) SysFreeString(raw);
        VARIANT role; VariantInit(&role); long legacyRole = 0;
        if (SUCCEEDED(item->GetCurrentPropertyValue(
            UIA_LegacyIAccessibleRolePropertyId, &role)) && role.vt == VT_I4)
          legacyRole = role.lVal;
        VariantClear(&role);
        const bool duplicate = std::any_of(found->begin(), found->end(),
            [&](const VisibleControl& prior) {
              return prior.type == type && prior.rect.left == r.left &&
                  prior.rect.top == r.top && prior.rect.right == r.right &&
                  prior.rect.bottom == r.bottom && prior.name == name;
            });
        if (!duplicate) found->push_back({type, name, r, legacyRole});
      }
      item->Release();
    }
  }
  if (elements) elements->Release();
  if (condition) condition->Release();
  if (root) root->Release();
  if (automation) automation->Release();
}
struct ControlsScanContext { RECT boundary; std::vector<VisibleControl>* found; };
static void AppendMsaaControlsFromWindow(HWND child,const RECT& boundary,
    std::vector<VisibleControl>* found);
static BOOL CALLBACK AppendIeControls(HWND child, LPARAM raw) {
  if (ClassName(child) != L"Internet Explorer_Server") return TRUE;
  ControlsScanContext* context = reinterpret_cast<ControlsScanContext*>(raw);
  // Keep the shared control list UIA-only. The legacy MSAA tree contains
  // overlapping/approximate rectangles and can duplicate edit rows used by
  // 02.05.01, OCP and 03.11.20. 02.11.01 opts into MSAA separately below.
  AppendControlsFromRoot(child, context->boundary, context->found);
  return TRUE;
}
static BOOL CALLBACK AppendChromiumRenderControls(HWND child, LPARAM raw) {
  if (ClassName(child) != L"Chrome_RenderWidgetHostHWND") return TRUE;
  ControlsScanContext* context = reinterpret_cast<ControlsScanContext*>(raw);
  AppendControlsFromRoot(child, context->boundary, context->found);
  return TRUE;
}

// IE mode often exposes old Promax HTML controls through MSAA even when UIA
// returns only the browser chrome. Enumerate the actual Internet Explorer_Server
// accessibility tree and normalize its roles into the same control model.
static CONTROLTYPEID ControlTypeForMsaaRole(long role) {
  switch (role) {
    case ROLE_SYSTEM_TEXT: return UIA_EditControlTypeId;
    case ROLE_SYSTEM_COMBOBOX: return UIA_ComboBoxControlTypeId;
    case ROLE_SYSTEM_PUSHBUTTON: return UIA_ButtonControlTypeId;
    case ROLE_SYSTEM_CHECKBUTTON: return UIA_CheckBoxControlTypeId;
    case ROLE_SYSTEM_RADIOBUTTON: return UIA_RadioButtonControlTypeId;
    case ROLE_SYSTEM_LINK: return UIA_HyperlinkControlTypeId;
    case ROLE_SYSTEM_STATICTEXT: return UIA_TextControlTypeId;
    default: return 0;
  }
}
static void AppendUniqueControl(const VisibleControl& value,
    std::vector<VisibleControl>* found) {
  const bool duplicate=std::any_of(found->begin(),found->end(),
      [&](const VisibleControl& prior) {
        return prior.rect.left==value.rect.left && prior.rect.top==value.rect.top &&
          prior.rect.right==value.rect.right && prior.rect.bottom==value.rect.bottom &&
          prior.type==value.type && prior.name==value.name;
      });
  if(!duplicate) found->push_back(value);
}
static void AppendMsaaChildren(IAccessible* accessible,const RECT& boundary,
    std::vector<VisibleControl>* found,int depth,size_t* visited) {
  if(!accessible||depth>10||*visited>=1200) return;
  long childCount=0;
  if(FAILED(accessible->get_accChildCount(&childCount))||childCount<=0) return;
  for(long index=1;index<=childCount && *visited<1200;++index) {
    ++(*visited);
    VARIANT child; VariantInit(&child); child.vt=VT_I4; child.lVal=index;
    VARIANT role; VariantInit(&role);
    long roleId=0;
    if(SUCCEEDED(accessible->get_accRole(child,&role))&&role.vt==VT_I4)
      roleId=role.lVal;
    VariantClear(&role);

    CONTROLTYPEID type=ControlTypeForMsaaRole(roleId);
    if(type) {
      long left=0,top=0,width=0,height=0;
      BSTR rawName=nullptr;
      std::wstring name;
      if(SUCCEEDED(accessible->get_accName(child,&rawName))&&rawName)
        name.assign(rawName,SysStringLen(rawName));
      if(rawName) SysFreeString(rawName);
      if(SUCCEEDED(accessible->accLocation(&left,&top,&width,&height,child))&&
          width>2&&height>2&&left>=boundary.left&&top>=boundary.top&&
          left+width<=boundary.right&&top+height<=boundary.bottom) {
        RECT rect={left,top,left+width,top+height};
        std::transform(name.begin(),name.end(),name.begin(),towlower);
        AppendUniqueControl({type,name,rect,roleId},found);
      }
    }

    IDispatch* dispatch=nullptr;
    if(SUCCEEDED(accessible->get_accChild(child,&dispatch))&&dispatch) {
      IAccessible* nested=nullptr;
      if(SUCCEEDED(dispatch->QueryInterface(IID_IAccessible,
          reinterpret_cast<void**>(&nested)))&&nested) {
        AppendMsaaChildren(nested,boundary,found,depth+1,visited);
        nested->Release();
      }
      dispatch->Release();
    }
    VariantClear(&child);
  }
}
static void AppendMsaaControlsFromWindow(HWND child,const RECT& boundary,
    std::vector<VisibleControl>* found) {
  const std::wstring cls=ClassName(child);
  if(cls!=L"Internet Explorer_Server" && cls!=L"Chrome_RenderWidgetHostHWND") return;
  IAccessible* accessible=nullptr;
  if(FAILED(AccessibleObjectFromWindow(child,OBJID_CLIENT,IID_IAccessible,
      reinterpret_cast<void**>(&accessible)))||!accessible) return;
  size_t visited=0;
  AppendMsaaChildren(accessible,boundary,found,0,&visited);
  accessible->Release();
}
static std::vector<VisibleControl> Controls(HWND hwnd) {
  std::vector<VisibleControl> found;
  RECT boundary = {};
  if (!GetWindowRect(hwnd, &boundary)) return found;
  AppendControlsFromRoot(hwnd, boundary, &found);
  // Keep the established UIA-only list for reports that depend on stable,
  // non-duplicated field rows (02.05.01, OCP and 03.11.20).
  ControlsScanContext context = {boundary, &found};
  EnumChildWindows(hwnd, AppendIeControls, reinterpret_cast<LPARAM>(&context));
  EnumChildWindows(hwnd, AppendChromiumRenderControls, reinterpret_cast<LPARAM>(&context));
  return found;
}

static BOOL CALLBACK Append021101MsaaControls(HWND child, LPARAM raw) {
  const std::wstring cls = ClassName(child);
  if (cls != L"Internet Explorer_Server" && cls != L"Chrome_RenderWidgetHostHWND")
    return TRUE;
  ControlsScanContext* context = reinterpret_cast<ControlsScanContext*>(raw);
  AppendMsaaControlsFromWindow(child, context->boundary, context->found);
  return TRUE;
}

// The legacy MSAA tree is still available to 02.11.01, the only form whose
// older IE-mode build needs those controls. It must not pollute other reports.
static std::vector<VisibleControl> Controls021101(HWND hwnd) {
  std::vector<VisibleControl> found = Controls(hwnd);
  RECT boundary = {};
  if (!GetWindowRect(hwnd, &boundary)) return found;
  ControlsScanContext context = {boundary, &found};
  EnumChildWindows(hwnd, Append021101MsaaControls, reinterpret_cast<LPARAM>(&context));
  return found;
}
static bool ClickNamedButton(HWND hwnd, const std::wstring& expected,
    bool downloadBar, bool anyPosition = false) {
  RECT wr = {};
  if (!GetWindowRect(hwnd, &wr)) return false;
  for (const auto& control : Controls(hwnd)) {
    if (control.type != UIA_ButtonControlTypeId && control.legacyRole != ROLE_SYSTEM_PUSHBUTTON) continue;
    const RECT& r = control.rect;
    if (control.name.find(expected) == std::wstring::npos) continue;
    if (!anyPosition &&
        !(downloadBar ? r.top-wr.top > 500 : r.top-wr.top < 400)) continue;
    if (ClickPoint((r.left+r.right)/2, (r.top+r.bottom)/2)) return true;
  }
  return false;
}

static bool ClickControl(const VisibleControl& c) {
  return ClickPoint((c.rect.left+c.rect.right)/2, (c.rect.top+c.rect.bottom)/2);
}
static bool FillControl(const VisibleControl& c, const std::wstring& value) {
  if (!ClickControl(c)) return false;
  Sleep(70);
  return Key(VK_CONTROL) && Key('A') && Key('A', true) &&
      Key(VK_CONTROL, true) && TypeText(value);
}
static bool Contains(const std::wstring& text, const wchar_t* fragment) {
  return text.find(fragment) != std::wstring::npos;
}

// Forward declaration: report-form detection is used by the earlier shortcut flow.
static bool Is021101VisualizeAction(const VisibleControl& c);
struct ShortcutControls {
  RECT field = {}, ok = {};
  bool found = false;
  int fieldCount = 0, buttonCount = 0, matchCount = 0;
  int pointProbeCount = 0, pointButtonHits = 0, pointUniqueButtons = 0;
};
// IE Mode can omit the shortcut's OK button from both FindAll and MSAA tree
// enumeration. Probe only the narrow adjacent strip of an already-identified
// edit field with ElementFromPoint; accept only a real UIA Button or MSAA
// PushButton element whose accessible rectangle is aligned with that field.
// This performs discovery only; invoking the validated control remains UIA/MSAA.
static void ProbeShortcutButtonBesideField(IUIAutomation* automation,
    const RECT& field, const RECT& window, std::vector<RECT>* buttons,
    ShortcutControls* result) {
  if (!automation || !buttons || !result) return;
  const int centerY = (field.top + field.bottom) / 2;
  const int height = field.bottom - field.top;
  if (height < 10) return;

  std::vector<int> sampleY = {
    field.top + std::max(2, height / 4),
    centerY,
    field.bottom - std::max(2, height / 4)
  };
  std::sort(sampleY.begin(), sampleY.end());
  sampleY.erase(std::unique(sampleY.begin(), sampleY.end()), sampleY.end());

  for (int dx = 3; dx <= 24; dx += 3) {
    const int x = field.right + dx;
    for (int y : sampleY) {
      ++result->pointProbeCount;
      IUIAutomationElement* element = nullptr;
      if (FAILED(automation->ElementFromPoint(POINT{x, y}, &element)) || !element)
        continue;

      CONTROLTYPEID type = 0;
      const bool typeReadable = SUCCEEDED(element->get_CurrentControlType(&type));
      LONG legacyRole = 0;
      VARIANT roleValue;
      VariantInit(&roleValue);
      if (SUCCEEDED(element->GetCurrentPropertyValue(
          UIA_LegacyIAccessibleRolePropertyId, &roleValue)) && roleValue.vt == VT_I4)
        legacyRole = roleValue.lVal;
      VariantClear(&roleValue);

      const bool isButton = (typeReadable && type == UIA_ButtonControlTypeId) ||
          legacyRole == ROLE_SYSTEM_PUSHBUTTON;
      if (isButton) {
        ++result->pointButtonHits;
        RECT rect = {};
        if (SUCCEEDED(element->get_CurrentBoundingRectangle(&rect)) &&
            rect.right > rect.left && rect.bottom > rect.top &&
            rect.left >= field.right - 2 && rect.left - field.right <= 24 &&
            rect.right <= window.right + 8 && rect.bottom <= window.bottom &&
            rect.top >= window.top &&
            rect.right - rect.left >= 8 && rect.right - rect.left <= 120 &&
            rect.bottom - rect.top >= 10 && rect.bottom - rect.top <= 60 &&
            std::abs((rect.top + rect.bottom) / 2 - centerY) <= 8) {
          const bool duplicate = std::any_of(buttons->begin(), buttons->end(),
              [&](const RECT& prior) {
                return std::abs(prior.left - rect.left) <= 2 &&
                    std::abs(prior.top - rect.top) <= 2 &&
                    std::abs(prior.right - rect.right) <= 2 &&
                    std::abs(prior.bottom - rect.bottom) <= 2;
              });
          if (!duplicate) {
            buttons->push_back(rect);
            ++result->pointUniqueButtons;
          }
        }
      }
      element->Release();
    }
  }
}

// The Promax shortcut moves with display scaling and browser zoom. Locate the
// edit box and its adjacent OK button through UI Automation instead of pixels.
static ShortcutControls FindShortcutControls(HWND hwnd) {
  ShortcutControls result;
  RECT window = {};
  if (!GetWindowRect(hwnd, &window)) return result;
  const int width = window.right - window.left;
  const int height = window.bottom - window.top;
  // Promax is an IE-mode page. Some builds expose the shortcut input/button
  // only through the legacy MSAA tree, not the regular UIA tree. Deduplicate
  // the same physical control when both accessibility providers expose it.
  std::vector<RECT> fields, buttons;
  const auto appendUniqueRect = [](std::vector<RECT>* items, const RECT& rect) {
    const bool duplicate = std::any_of(items->begin(), items->end(),
        [&](const RECT& prior) {
          return std::abs(prior.left - rect.left) <= 2 &&
              std::abs(prior.top - rect.top) <= 2 &&
              std::abs(prior.right - rect.right) <= 2 &&
              std::abs(prior.bottom - rect.bottom) <= 2;
        });
    if (!duplicate) items->push_back(rect);
  };
  IUIAutomation* pointAutomation = nullptr;
  CoCreateInstance(CLSID_CUIAutomation, nullptr, CLSCTX_INPROC_SERVER,
      IID_IUIAutomation, reinterpret_cast<void**>(&pointAutomation));
  for (const auto& control : Controls021101(hwnd)) {
    const RECT& r = control.rect;
    if (r.right <= r.left || r.bottom <= r.top ||
        r.left <= window.left + width * 3 / 4 ||
        r.top <= window.top + 100 || r.top >= window.top + height / 3 ||
        r.right > window.right + 8 || r.bottom > window.bottom)
      continue;
    if ((control.type == UIA_EditControlTypeId ||
         control.legacyRole == ROLE_SYSTEM_TEXT ||
         control.legacyRole == ROLE_SYSTEM_COMBOBOX) &&
        r.right-r.left >= 65 && r.right-r.left <= 260 &&
        r.bottom-r.top >= 15 && r.bottom-r.top <= 50)
      appendUniqueRect(&fields, r);
    else if ((control.type == UIA_ButtonControlTypeId ||
              control.legacyRole == ROLE_SYSTEM_PUSHBUTTON) &&
        r.right-r.left >= 8 && r.right-r.left <= 120 &&
        r.bottom-r.top >= 10 && r.bottom-r.top <= 60)
      appendUniqueRect(&buttons, r);
  }
  // Point lookup is a read-only accessibility query. It is deliberately
  // constrained to each field's immediately adjacent OK-button strip.
  for (const RECT& field : fields)
    ProbeShortcutButtonBesideField(pointAutomation, field, window, &buttons, &result);
  if (pointAutomation) pointAutomation->Release();

  result.fieldCount = static_cast<int>(fields.size());
  result.buttonCount = static_cast<int>(buttons.size());
  int matches = 0;
  for (const RECT& field : fields) for (const RECT& button : buttons) {
    const int fieldMid = (field.top + field.bottom) / 2;
    const int buttonMid = (button.top + button.bottom) / 2;
    if (button.left >= field.right && button.left - field.right <= 24 &&
        std::abs(buttonMid - fieldMid) <= 8) {
      result.field = field;
      result.ok = button;
      ++matches;
    }
  }
  result.matchCount = matches;
  result.found = matches == 1;
  return result;
}

static bool SetShortcutValue(const RECT& rect, const std::wstring& value,
    std::wstring* issue) {
  IUIAutomation* automation = nullptr;
  IUIAutomationElement* element = nullptr;
  IUIAutomationValuePattern* pattern = nullptr;
  IUIAutomationLegacyIAccessiblePattern* legacy = nullptr;
  bool updated = false;
  const POINT point = {
    (rect.left + rect.right) / 2,
    (rect.top + rect.bottom) / 2
  };

  if (!SUCCEEDED(CoCreateInstance(CLSID_CUIAutomation, nullptr, CLSCTX_INPROC_SERVER,
      IID_IUIAutomation, reinterpret_cast<void**>(&automation))) || !automation) {
    *issue = L"value-uia-unavailable";
    return false;
  }
  if (!SUCCEEDED(automation->ElementFromPoint(point, &element)) || !element) {
    *issue = L"value-element-not-found";
    automation->Release();
    return false;
  }

  CONTROLTYPEID type = 0;
  element->get_CurrentControlType(&type);
  LONG legacyRole = 0;
  VARIANT roleValue;
  VariantInit(&roleValue);
  if (SUCCEEDED(element->GetCurrentPropertyValue(UIA_LegacyIAccessibleRolePropertyId,
      &roleValue)) && roleValue.vt == VT_I4) legacyRole = roleValue.lVal;
  VariantClear(&roleValue);

  // IE Mode can expose the same HTML input as a Custom UIA element carrying
  // only its MSAA text/combobox role. Accept that role, then still require a
  // writable ValuePattern or LegacyIAccessible pattern and a verified readback.
  const bool editable = type == UIA_EditControlTypeId ||
      type == UIA_ComboBoxControlTypeId ||
      legacyRole == ROLE_SYSTEM_TEXT || legacyRole == ROLE_SYSTEM_COMBOBOX;
  if (!editable) {
    *issue = L"value-element-type-mismatch";
  } else if (!SUCCEEDED(element->SetFocus())) {
    *issue = L"value-focus-failed";
  } else {
    if (SUCCEEDED(element->GetCurrentPatternAs(UIA_ValuePatternId,
        IID_IUIAutomationValuePattern, reinterpret_cast<void**>(&pattern))) && pattern) {
      BOOL readOnly = TRUE;
      if (SUCCEEDED(pattern->get_CurrentIsReadOnly(&readOnly)) && !readOnly) {
        BSTR requested = SysAllocStringLen(value.c_str(), static_cast<UINT>(value.size()));
        if (requested) {
          const HRESULT setResult = pattern->SetValue(requested);
          SysFreeString(requested);
          if (SUCCEEDED(setResult)) {
            Sleep(120);
            BSTR actual = nullptr;
            const bool readBack = SUCCEEDED(pattern->get_CurrentValue(&actual)) &&
                actual && std::wstring(actual, SysStringLen(actual)) == value;
            if (actual) SysFreeString(actual);
            updated = readBack;
          }
        }
      }
    }

    if (!updated &&
        SUCCEEDED(element->GetCurrentPatternAs(UIA_LegacyIAccessiblePatternId,
            IID_IUIAutomationLegacyIAccessiblePattern, reinterpret_cast<void**>(&legacy))) &&
        legacy) {
      DWORD role = 0;
      const bool legacyEditable = SUCCEEDED(legacy->get_CurrentRole(&role)) &&
          (role == ROLE_SYSTEM_TEXT || role == ROLE_SYSTEM_COMBOBOX);
      if (legacyEditable && SUCCEEDED(legacy->SetValue(value.c_str()))) {
        Sleep(150);
        BSTR actual = nullptr;
        const bool readBack = SUCCEEDED(legacy->get_CurrentValue(&actual)) &&
            actual && std::wstring(actual, SysStringLen(actual)) == value;
        if (actual) SysFreeString(actual);
        updated = readBack;
      }
    }

    if (!updated) *issue = L"value-set-or-readback-failed";
  }

  if (legacy) legacy->Release();
  if (pattern) pattern->Release();
  if (element) element->Release();
  if (automation) automation->Release();
  return updated;
}

static bool IsShortcutPushButton(IUIAutomationElement* element) {
  if (!element) return false;
  CONTROLTYPEID type = 0;
  const bool typeKnown = SUCCEEDED(element->get_CurrentControlType(&type));
  if (typeKnown && type == UIA_ButtonControlTypeId) return true;

  LONG legacyRole = 0;
  VARIANT roleValue;
  VariantInit(&roleValue);
  if (SUCCEEDED(element->GetCurrentPropertyValue(
      UIA_LegacyIAccessibleRolePropertyId, &roleValue)) && roleValue.vt == VT_I4)
    legacyRole = roleValue.lVal;
  VariantClear(&roleValue);
  if (legacyRole == ROLE_SYSTEM_PUSHBUTTON) return true;

  IUIAutomationLegacyIAccessiblePattern* legacy = nullptr;
  if (SUCCEEDED(element->GetCurrentPatternAs(UIA_LegacyIAccessiblePatternId,
      IID_IUIAutomationLegacyIAccessiblePattern, reinterpret_cast<void**>(&legacy))) &&
      legacy) {
    DWORD role = 0;
    const bool pushButton = SUCCEEDED(legacy->get_CurrentRole(&role)) &&
        role == ROLE_SYSTEM_PUSHBUTTON;
    legacy->Release();
    if (pushButton) return true;
  }
  return false;
}

static bool InvokeShortcutButton(const RECT& rect, std::wstring* issue) {
  IUIAutomation* automation = nullptr;
  IUIAutomationElement* element = nullptr;
  IUIAutomationElement* buttonElement = nullptr;
  IUIAutomationTreeWalker* walker = nullptr;
  IUIAutomationInvokePattern* invoke = nullptr;
  IUIAutomationLegacyIAccessiblePattern* legacy = nullptr;
  bool invoked = false;
  int parentDepth = 0;
  const POINT point = {
    (rect.left + rect.right) / 2,
    (rect.top + rect.bottom) / 2
  };
  if (!SUCCEEDED(CoCreateInstance(CLSID_CUIAutomation, nullptr, CLSCTX_INPROC_SERVER,
      IID_IUIAutomation, reinterpret_cast<void**>(&automation))) || !automation) {
    *issue = L"button-uia-unavailable";
    return false;
  }
  if (!SUCCEEDED(automation->ElementFromPoint(point, &element)) || !element) {
    *issue = L"button-element-not-found";
    automation->Release();
    return false;
  }

  // ElementFromPoint can return a child glyph or text fragment inside the
  // Promax button. Walk up the UIA control tree and retain the exact accessible
  // PushButton parent instead of resolving the same point a second time.
  if (IsShortcutPushButton(element)) {
    buttonElement = element;
    buttonElement->AddRef();
  } else if (SUCCEEDED(automation->get_ControlViewWalker(&walker)) && walker) {
    IUIAutomationElement* current = element;
    current->AddRef();
    for (int depth = 1; depth <= 8; ++depth) {
      IUIAutomationElement* parent = nullptr;
      if (FAILED(walker->GetParentElement(current, &parent)) || !parent) break;
      current->Release();
      current = parent;
      parentDepth = depth;
      if (IsShortcutPushButton(current)) {
        buttonElement = current;
        current = nullptr;
        break;
      }
    }
    if (current) current->Release();
  }

  if (!buttonElement) {
    *issue = L"button-element-type-mismatch:parent-depth=" +
        std::to_wstring(parentDepth);
  } else {
    if (SUCCEEDED(buttonElement->GetCurrentPatternAs(UIA_InvokePatternId,
        IID_IUIAutomationInvokePattern, reinterpret_cast<void**>(&invoke))) && invoke) {
      invoked = SUCCEEDED(invoke->Invoke());
    }
    // Older IE Mode controls expose their action through MSAA instead.
    if (!invoked &&
        SUCCEEDED(buttonElement->GetCurrentPatternAs(UIA_LegacyIAccessiblePatternId,
            IID_IUIAutomationLegacyIAccessiblePattern, reinterpret_cast<void**>(&legacy))) &&
        legacy) {
      DWORD role = 0;
      if (SUCCEEDED(legacy->get_CurrentRole(&role)) && role == ROLE_SYSTEM_PUSHBUTTON)
        invoked = SUCCEEDED(legacy->DoDefaultAction());
    }
    if (!invoked) *issue = L"button-invoke-or-default-action-failed";
  }

  if (legacy) legacy->Release();
  if (invoke) invoke->Release();
  if (walker) walker->Release();
  if (buttonElement) buttonElement->Release();
  if (element) element->Release();
  if (automation) automation->Release();
  return invoked;
}

static bool EnterShortcut(HWND hwnd, const ShortcutControls& controls,
    const std::wstring& reportCode, std::wstring* issue) {
  if (!hwnd || !IsWindow(hwnd) || !IsWindowVisible(hwnd) || IsIconic(hwnd)) {
    *issue = L"target-not-visible";
    return false;
  }
  if (!HasForeground(hwnd)) {
    *issue = L"target-not-foreground";
    return false;
  }
  if (!SetShortcutValue(controls.field, reportCode, issue)) return false;
  if (!HasForeground(hwnd) || IsIconic(hwnd)) {
    *issue = L"target-lost-before-invoke";
    return false;
  }
  if (!InvokeShortcutButton(controls.ok, issue)) return false;
  Sleep(350);
  if (!IsWindow(hwnd) || !IsWindowVisible(hwnd) || IsIconic(hwnd)) {
    *issue = L"target-hidden-after-invoke";
    return false;
  }
  return true;
}

static bool OpenShortcut(HWND hwnd, const std::wstring& reportCode = L"02.05.01") {
  const ShortcutControls controls = FindShortcutControls(hwnd);
  if (!controls.found) return false;
  std::wstring issue;
  return EnterShortcut(hwnd, controls, reportCode, &issue);
}
static BOOL CALLBACK Find031120Window(HWND hwnd, LPARAM raw) {
  const std::wstring windowClass = ClassName(hwnd);
  if (!IsWindowVisible(hwnd) ||
      (windowClass != L"Chrome_WidgetWin_1" && windowClass != L"IEFrame")) return TRUE;
  wchar_t title[512] = {};
  GetWindowTextW(hwnd, title, 512);
  const std::wstring name = NormalizeProbeLabel(title);
  const bool titleMatch = name.find(L"planilhadeacompanhamento") != std::wstring::npos ||
      name.find(L"031120") != std::wstring::npos;
  const bool documentMatch = !titleMatch && Has031120PromaxDocument(hwnd);
  if (!titleMatch && !documentMatch) return TRUE;

  // Prefer the window the operator can actually see when multiple Promax
  // windows are open. Explicit report title outranks document-signature match.
  HWND* chosen = reinterpret_cast<HWND*>(raw);
  if (!*chosen || HasForeground(hwnd) ||
      (!IsWindowEnabled(*chosen) && IsWindowEnabled(hwnd))) *chosen = hwnd;
  return TRUE;
}

static BOOL CALLBACK FindOCPWindow(HWND hwnd, LPARAM raw) {
  if (!IsWindowVisible(hwnd) || ClassName(hwnd) != L"Chrome_WidgetWin_1") return TRUE;
  wchar_t title[512] = {}; GetWindowTextW(hwnd,title,512);
  std::wstring name(title); std::transform(name.begin(),name.end(),name.begin(),towlower);
  if (name.find(L"ocp carregamento") != std::wstring::npos || name.find(L"03.02.36.01") != std::wstring::npos) {
    HWND* chosen=reinterpret_cast<HWND*>(raw);
    if(!*chosen || HasForeground(hwnd) || (!IsWindowEnabled(*chosen)&&IsWindowEnabled(hwnd))) *chosen=hwnd;
    if(HasForeground(hwnd))return FALSE;
  }
  return TRUE;
}

static bool FillReport(HWND hwnd, const std::wstring* values) {
  auto controls = Controls(hwnd);
  bool hasVisualize = false;
  const VisibleControl* back = nullptr;
  for (const auto& control : controls) {
    if (control.type == UIA_ButtonControlTypeId && Contains(control.name, L"visualizar"))
      hasVisualize = true;
    if (control.type == UIA_ButtonControlTypeId && control.name == L"voltar")
      back = &control;
  }
  // A previous 02.05.01 export can leave the results grid open. Return only
  // when the filter action is absent and a real Voltar button is present.
  if (!hasVisualize && back) {
    if (!ClickControl(*back)) return false;
    Sleep(1400);
    controls = Controls(hwnd);
  }
  std::vector<VisibleControl> edits;
  std::vector<VisibleControl> combos;
  std::vector<VisibleControl> visualizes;
  const VisibleControl* deliveryAction = nullptr;
  const VisibleControl* deliveryLabel = nullptr;
  RECT window = {};
  if (!GetWindowRect(hwnd, &window)) return false;

  for (const auto& c : controls) {
    if (c.type == UIA_EditControlTypeId) edits.push_back(c);
    if (c.type == UIA_ComboBoxControlTypeId) combos.push_back(c);
    if (Is021101VisualizeAction(c)) visualizes.push_back(c);
    if (Contains(c.name, L"entrega")) {
      if (c.type == UIA_CheckBoxControlTypeId || c.type == UIA_RadioButtonControlTypeId ||
          c.type == UIA_ButtonControlTypeId)
        deliveryAction = &c;
      else if (!deliveryLabel)
        deliveryLabel = &c;
    }
  }
  if (visualizes.empty()) return false;

  std::sort(edits.begin(), edits.end(), [](const VisibleControl& a, const VisibleControl& b) {
    if (abs(a.rect.top-b.rect.top) > 8) return a.rect.top < b.rect.top;
    return a.rect.left < b.rect.left;
  });

  // The ADM and Puxada PCs expose the same 02.05.01 form structure even when
  // Windows resolution differs. Identify the edit controls by their rows
  // instead of using absolute screen coordinates.
  std::vector<std::vector<VisibleControl>> grouped;
  for (const auto& e : edits) {
    if (grouped.empty() || abs(e.rect.top-grouped.back()[0].rect.top) > 8)
      grouped.push_back({e});
    else
      grouped.back().push_back(e);
  }

  std::vector<std::vector<VisibleControl>> rows;
  for (auto& group : grouped) {
    std::sort(group.begin(), group.end(), [](const VisibleControl& a, const VisibleControl& b) {
      return a.rect.left < b.rect.left;
    });
    if (group.size() == 2 && group[1].rect.left >= group[0].rect.right-3)
      rows.push_back(group);
  }

  // Proven ADM order for 02.05.01:
  // 0 date, 1 warehouse, 2 deposit, 3/4 auxiliary filters, 5 operation.
  if (rows.size() < 6) return false;
  const auto& date = rows[0];
  const auto& warehouse = rows[1];
  const auto& deposit = rows[2];
  const std::vector<VisibleControl>* operation = nullptr;

  // Prefer the row nearest the visible "Operação" label when UI Automation
  // exposes it; otherwise use the same stable row used on the ADM PC.
  int bestOperationDistance = 1000000;
  for (const auto& c : controls) {
    if (!Contains(c.name, L"opera")) continue;
    const int labelY = (c.rect.top+c.rect.bottom)/2;
    for (size_t i = 3; i < rows.size(); ++i) {
      const int rowY = (rows[i][0].rect.top+rows[i][0].rect.bottom)/2;
      const int distance = abs(labelY-rowY);
      if (distance < bestOperationDistance) {
        bestOperationDistance = distance;
        operation = &rows[i];
      }
    }
  }
  if (!operation || bestOperationDistance > 70) operation = &rows[5];
  if ((*operation)[0].rect.top <= deposit[0].rect.top) return false;

  // Select the report-type combo beside the date rows. Ignore Edge's own
  // toolbar/address controls, which are also exposed as combo boxes.
  const VisibleControl* reportType = nullptr;
  int bestComboScore = 1000000;
  const int dateY = (date[0].rect.top+warehouse[0].rect.bottom)/2;
  for (const auto& c : combos) {
    if (c.rect.right > date[0].rect.left + 24) continue;
    if (c.rect.top < window.top + 140 || c.rect.bottom > deposit[0].rect.bottom + 50) continue;
    const int score = abs(((c.rect.top+c.rect.bottom)/2)-dateY) +
        abs(date[0].rect.left-c.rect.right)/4;
    if (score < bestComboScore) {
      bestComboScore = score;
      reportType = &c;
    }
  }
  if (!reportType) return false;

  // Use the lowest visible "Visualizar" button belonging to the report form.
  const VisibleControl* visualize = nullptr;
  for (const auto& c : visualizes) {
    if (c.rect.top <= (*operation)[0].rect.top) continue;
    if (!visualize || c.rect.top > visualize->rect.top ||
        (c.rect.top == visualize->rect.top && c.rect.left > visualize->rect.left))
      visualize = &c;
  }
  if (!visualize) return false;

  if (!ClickControl(*reportType) ||
      !Key(VK_HOME) || !Key(VK_HOME, true) || !Key('D') || !Key('D', true) ||
      !Key(VK_RETURN) || !Key(VK_RETURN, true)) return false;

  Sleep(250);
  if (!FillControl(date[0], values[0]) || !FillControl(date[1], values[1]) ||
      !FillControl(warehouse[0], values[2]) || !FillControl(warehouse[1], values[2]) ||
      !FillControl(deposit[0], values[3]) || !FillControl(deposit[1], values[3]) ||
      !FillControl((*operation)[0], values[4]) || !FillControl((*operation)[1], values[5]))
    return false;

  bool deliverySelected = false;
  if (deliveryAction) {
    deliverySelected = ClickControl(*deliveryAction);
  } else if (deliveryLabel && deliveryLabel->rect.top > (*operation)[0].rect.top &&
      deliveryLabel->rect.top < visualize->rect.top) {
    // HTML labels in IE mode toggle the matching radio/checkbox when clicked.
    deliverySelected = ClickControl(*deliveryLabel);
  }

  if (!deliverySelected) {
    // Some Promax IE-mode builds do not expose the "Entrega" option as a UIA
    // control. Reuse the ADM interaction, but anchor it to controls already
    // identified in the form, so monitor resolution and window position do not
    // matter. Baseline ADM geometry: combo left 206, delivery (212,501),
    // Visualizar center y 578 at 21px edit height.
    const int fieldHeight = std::max<int>(12, static_cast<int>(date[0].rect.bottom-date[0].rect.top));
    const int visualizeY = (visualize->rect.top+visualize->rect.bottom)/2;
    const int deliveryX = reportType->rect.left + (6*fieldHeight)/21;
    const int deliveryY = visualizeY - (77*fieldHeight)/21;
    if (deliveryX <= window.left || deliveryX >= window.right ||
        deliveryY <= (*operation)[0].rect.bottom || deliveryY >= visualize->rect.top ||
        !ClickPoint(deliveryX, deliveryY))
      return false;
  }

  Sleep(250);
  return ClickControl(*visualize);
}

// Verify the displayed values through UI Automation before generating a report.
static std::wstring Read031120Value(const VisibleControl& control) {
  IUIAutomation* automation = nullptr;
  IUIAutomationElement* element = nullptr;
  std::wstring value;
  POINT point = {(control.rect.left+control.rect.right)/2,
                 (control.rect.top+control.rect.bottom)/2};
  if (SUCCEEDED(CoCreateInstance(CLSID_CUIAutomation, nullptr, CLSCTX_INPROC_SERVER,
      IID_IUIAutomation, reinterpret_cast<void**>(&automation))) && automation &&
      SUCCEEDED(automation->ElementFromPoint(point, &element)) && element) {
    const PROPERTYID properties[] = {UIA_ValueValuePropertyId, UIA_LegacyIAccessibleValuePropertyId};
    for (PROPERTYID property : properties) {
      VARIANT current; VariantInit(&current);
      if (SUCCEEDED(element->GetCurrentPropertyValue(property, &current)) &&
          current.vt == VT_BSTR && current.bstrVal && SysStringLen(current.bstrVal)) {
        value.assign(current.bstrVal, SysStringLen(current.bstrVal));
      }
      VariantClear(&current);
      if (!value.empty()) break;
    }
  }
  if (element) element->Release();
  if (automation) automation->Release();
  if(value.empty()) {
    IAccessible* legacy=nullptr; VARIANT child; VariantInit(&child);
    if(SUCCEEDED(AccessibleObjectFromPoint(point,&legacy,&child))&&legacy) {
      BSTR raw=nullptr;
      if(SUCCEEDED(legacy->get_accValue(child,&raw))&&raw)
        value.assign(raw,SysStringLen(raw));
      if(raw) SysFreeString(raw);
      legacy->Release();
    }
    VariantClear(&child);
  }
  return value;
}
static bool Set031120ValueWithUIA(const VisibleControl& control, const std::wstring& value) {
  IUIAutomation* automation = nullptr;
  IUIAutomationElement* element = nullptr;
  IUIAutomationValuePattern* pattern = nullptr;
  bool updated = false;
  const POINT point = {
    (control.rect.left + control.rect.right) / 2,
    (control.rect.top + control.rect.bottom) / 2
  };

  if (SUCCEEDED(CoCreateInstance(CLSID_CUIAutomation, nullptr, CLSCTX_INPROC_SERVER,
      IID_IUIAutomation, reinterpret_cast<void**>(&automation))) && automation &&
      SUCCEEDED(automation->ElementFromPoint(point, &element)) && element &&
      SUCCEEDED(element->GetCurrentPatternAs(UIA_ValuePatternId,
          IID_IUIAutomationValuePattern, reinterpret_cast<void**>(&pattern))) && pattern) {
    BOOL readOnly = TRUE;
    // Use the control's native accessibility value pattern before sending
    // simulated keystrokes. IE-mode inputs can accept keyboard events while
    // failing to commit the edited value back to the page.
    if (SUCCEEDED(pattern->get_CurrentIsReadOnly(&readOnly)) && !readOnly &&
        SUCCEEDED(element->SetFocus())) {
      BSTR requested = SysAllocStringLen(value.c_str(), static_cast<UINT>(value.size()));
      if (requested) {
        const HRESULT setResult = pattern->SetValue(requested);
        SysFreeString(requested);
        if (SUCCEEDED(setResult)) {
          Sleep(120);
          if (Read031120Value(control) == value &&
              Key(VK_TAB) && Key(VK_TAB, true)) {
            Sleep(180);
            updated = Read031120Value(control) == value;
          }
        }
      }
    }
  }

  if (pattern) pattern->Release();
  if (element) element->Release();
  if (automation) automation->Release();
  return updated;
}

static bool Fill031120Control(const VisibleControl& control, const std::wstring& value) {
  if (Set031120ValueWithUIA(control, value)) return true;
  for (int attempt=0; attempt<2; ++attempt) {
    if (!ClickControl(control)) return false;
    Sleep(120);
    if (!Key(VK_CONTROL) || !Key('A') || !Key('A',true) || !Key(VK_CONTROL,true)) return false;
    for (wchar_t character : value) {
      if (!TypeText(std::wstring(1,character))) return false;
      Sleep(35); // Allow the Promax date mask to handle each character.
    }
    if (!Key(VK_TAB) || !Key(VK_TAB,true)) return false;
    Sleep(180);
    if (Read031120Value(control) == value) return true;
  }
  return false;
}
static bool ReadMsaaOptionState(const VisibleControl& control,bool* selected) {
  if(!selected) return false;
  POINT point={(control.rect.left+control.rect.right)/2,
               (control.rect.top+control.rect.bottom)/2};
  IAccessible* accessible=nullptr; VARIANT child; VariantInit(&child);
  if(FAILED(AccessibleObjectFromPoint(point,&accessible,&child))||!accessible) {
    VariantClear(&child); return false;
  }
  VARIANT role; VariantInit(&role); long roleId=0;
  bool ok=false;
  if(SUCCEEDED(accessible->get_accRole(child,&role))&&role.vt==VT_I4) {
    roleId=role.lVal;
    if(roleId==ROLE_SYSTEM_CHECKBUTTON||roleId==ROLE_SYSTEM_RADIOBUTTON) {
      VARIANT state; VariantInit(&state);
      if(SUCCEEDED(accessible->get_accState(child,&state))&&state.vt==VT_I4) {
        *selected=(state.lVal&STATE_SYSTEM_CHECKED)!=0 ||
          (roleId==ROLE_SYSTEM_RADIOBUTTON&&(state.lVal&STATE_SYSTEM_SELECTED)!=0);
        ok=true;
      }
      VariantClear(&state);
    }
  }
  VariantClear(&role); VariantClear(&child); accessible->Release();
  return ok;
}
static bool SelectOCPOption(HWND hwnd, const VisibleControl& control, bool selected) {
  IUIAutomation* automation=nullptr; IUIAutomationElement* element=nullptr;
  IUIAutomationElement* root=nullptr; IUIAutomationCondition* condition=nullptr;
  IUIAutomationElementArray* elements=nullptr;
  bool ok=false;
  if (SUCCEEDED(CoCreateInstance(CLSID_CUIAutomation,nullptr,CLSCTX_INPROC_SERVER,
      IID_IUIAutomation,reinterpret_cast<void**>(&automation))) && automation &&
      SUCCEEDED(automation->ElementFromHandle(hwnd,&root)) && root) {
    VARIANT type; VariantInit(&type); type.vt=VT_I4; type.lVal=control.type;
    if (SUCCEEDED(automation->CreatePropertyCondition(UIA_ControlTypePropertyId,type,&condition)) &&
        condition && SUCCEEDED(root->FindAll(TreeScope_Descendants,condition,&elements)) && elements) {
      int count=0; elements->get_Length(&count);
      for(int i=0;i<count && i<2000;++i) {
        IUIAutomationElement* candidate=nullptr; RECT rect={};
        if(SUCCEEDED(elements->GetElement(i,&candidate)) && candidate) {
          if(SUCCEEDED(candidate->get_CurrentBoundingRectangle(&rect)) &&
             abs(rect.left-control.rect.left)<=2 && abs(rect.top-control.rect.top)<=2 &&
             abs(rect.right-control.rect.right)<=2 && abs(rect.bottom-control.rect.bottom)<=2) {
            element=candidate;
            break;
          }
          candidate->Release();
        }
      }
    }
  }
  if(element) {
    const bool radio=control.type==UIA_RadioButtonControlTypeId ||
        control.legacyRole==ROLE_SYSTEM_RADIOBUTTON;
    if(radio) {
      IUIAutomationSelectionItemPattern* pattern=nullptr;
      if(SUCCEEDED(element->GetCurrentPatternAs(UIA_SelectionItemPatternId,
          IID_IUIAutomationSelectionItemPattern,reinterpret_cast<void**>(&pattern))) && pattern) {
        if(selected) pattern->Select();
        BOOL state=FALSE; Sleep(150);
        ok=SUCCEEDED(pattern->get_CurrentIsSelected(&state)) && (!!state)==selected;
        pattern->Release();
      }
    } else {
      IUIAutomationTogglePattern* pattern=nullptr;
      if(SUCCEEDED(element->GetCurrentPatternAs(UIA_TogglePatternId,
          IID_IUIAutomationTogglePattern,reinterpret_cast<void**>(&pattern))) && pattern) {
        ToggleState state;
        if(SUCCEEDED(pattern->get_CurrentToggleState(&state))) {
          if((state==ToggleState_On)!=selected) pattern->Toggle();
          Sleep(150);
          ok=SUCCEEDED(pattern->get_CurrentToggleState(&state)) &&
              ((state==ToggleState_On)==selected);
        }
        pattern->Release();
      }
    }
    if(!ok) {
      VARIANT state; VariantInit(&state);
      if(SUCCEEDED(element->GetCurrentPropertyValue(UIA_LegacyIAccessibleStatePropertyId,&state)) &&
         state.vt==VT_I4) {
        const bool checked=(state.lVal & STATE_SYSTEM_CHECKED)!=0;
        const bool isSelected=radio ? checked || ((state.lVal & STATE_SYSTEM_SELECTED)!=0) : checked;
        if(isSelected!=selected && !radio) {
          ClickControl(control);
          Sleep(180);
        }
        VARIANT verify; VariantInit(&verify);
        if(SUCCEEDED(element->GetCurrentPropertyValue(UIA_LegacyIAccessibleStatePropertyId,&verify)) &&
           verify.vt==VT_I4) {
          const bool nowChecked=(verify.lVal & STATE_SYSTEM_CHECKED)!=0;
          const bool nowSelected=radio ? nowChecked || ((verify.lVal & STATE_SYSTEM_SELECTED)!=0) : nowChecked;
          ok=nowSelected==selected;
        }
        VariantClear(&verify);
      }
      VariantClear(&state);
    }
  }
  if(!ok) {
    bool current=false;
    if(ReadMsaaOptionState(control,&current)) {
      if(current!=selected) { ClickControl(control); Sleep(150); }
      bool verify=false;
      ok=ReadMsaaOptionState(control,&verify)&&verify==selected;
    }
  }
  if(elements) elements->Release();
  if(condition) condition->Release();
  if(root) root->Release();
  if(element) element->Release();
  if(automation) automation->Release();
  return ok;
}

static bool ReadOCPOptionState(HWND hwnd, const VisibleControl& control, bool* selected) {
  if(!selected) return false;
  IUIAutomation* automation=nullptr; IUIAutomationElement* element=nullptr;
  IUIAutomationElement* root=nullptr; IUIAutomationCondition* condition=nullptr;
  IUIAutomationElementArray* elements=nullptr;
  bool readable=false;
  if(SUCCEEDED(CoCreateInstance(CLSID_CUIAutomation,nullptr,CLSCTX_INPROC_SERVER,
      IID_IUIAutomation,reinterpret_cast<void**>(&automation))) && automation &&
      SUCCEEDED(automation->ElementFromHandle(hwnd,&root)) && root) {
    VARIANT type; VariantInit(&type); type.vt=VT_I4; type.lVal=control.type;
    if(SUCCEEDED(automation->CreatePropertyCondition(UIA_ControlTypePropertyId,type,&condition)) &&
       condition && SUCCEEDED(root->FindAll(TreeScope_Descendants,condition,&elements)) && elements) {
      int count=0; elements->get_Length(&count);
      for(int i=0;i<count && i<2000;++i) {
        IUIAutomationElement* candidate=nullptr; RECT rect={};
        if(SUCCEEDED(elements->GetElement(i,&candidate)) && candidate) {
          if(SUCCEEDED(candidate->get_CurrentBoundingRectangle(&rect)) &&
             abs(rect.left-control.rect.left)<=2 && abs(rect.top-control.rect.top)<=2 &&
             abs(rect.right-control.rect.right)<=2 && abs(rect.bottom-control.rect.bottom)<=2) {
            element=candidate;
            break;
          }
          candidate->Release();
        }
      }
    }
  }
  if(element) {
    const bool radio=control.type==UIA_RadioButtonControlTypeId ||
        control.legacyRole==ROLE_SYSTEM_RADIOBUTTON;
    if(radio) {
      IUIAutomationSelectionItemPattern* pattern=nullptr;
      if(SUCCEEDED(element->GetCurrentPatternAs(UIA_SelectionItemPatternId,
          IID_IUIAutomationSelectionItemPattern,reinterpret_cast<void**>(&pattern))) && pattern) {
        BOOL state=FALSE;
        readable=SUCCEEDED(pattern->get_CurrentIsSelected(&state));
        if(readable) *selected=!!state;
        pattern->Release();
      }
    } else {
      IUIAutomationTogglePattern* pattern=nullptr;
      if(SUCCEEDED(element->GetCurrentPatternAs(UIA_TogglePatternId,
          IID_IUIAutomationTogglePattern,reinterpret_cast<void**>(&pattern))) && pattern) {
        ToggleState state;
        readable=SUCCEEDED(pattern->get_CurrentToggleState(&state));
        if(readable) *selected=state==ToggleState_On;
        pattern->Release();
      }
    }
    if(!readable) {
      VARIANT state; VariantInit(&state);
      if(SUCCEEDED(element->GetCurrentPropertyValue(UIA_LegacyIAccessibleStatePropertyId,&state)) &&
         state.vt==VT_I4) {
        *selected=radio
            ? ((state.lVal & STATE_SYSTEM_CHECKED)!=0 || (state.lVal & STATE_SYSTEM_SELECTED)!=0)
            : ((state.lVal & STATE_SYSTEM_CHECKED)!=0);
        readable=true;
      }
      VariantClear(&state);
    }
  }
  if(!readable) readable=ReadMsaaOptionState(control,selected);
  if(elements) elements->Release();
  if(condition) condition->Release();
  if(root) root->Release();
  if(element) element->Release();
  if(automation) automation->Release();
  return readable;
}

static std::wstring Normalize021101(const std::wstring& value) {
  std::wstring out;
  for (wchar_t raw : value) {
    wchar_t c = towlower(raw);
    switch (c) {
      case 0x00E1: case 0x00E0: case 0x00E2: case 0x00E3: case 0x00E4: c = L'a'; break;
      case 0x00E9: case 0x00E8: case 0x00EA: case 0x00EB: c = L'e'; break;
      case 0x00ED: case 0x00EC: case 0x00EE: case 0x00EF: c = L'i'; break;
      case 0x00F3: case 0x00F2: case 0x00F4: case 0x00F5: case 0x00F6: c = L'o'; break;
      case 0x00FA: case 0x00F9: case 0x00FB: case 0x00FC: c = L'u'; break;
      case 0x00E7: c = L'c'; break;
      default: break;
    }
    if (!iswspace(c)) out.push_back(c);
  }
  return out;
}
static bool Is021101Input(const VisibleControl& c) {
  // Promax IE-mode inputs are inconsistently exposed by UI Automation:
  // some are Edit controls, while others are Custom/Document elements with
  // MSAA ROLE_SYSTEM_TEXT. Treat both representations as editable fields.
  return c.type == UIA_EditControlTypeId || c.type == UIA_ComboBoxControlTypeId ||
      c.legacyRole == ROLE_SYSTEM_TEXT || c.legacyRole == ROLE_SYSTEM_COMBOBOX;
}
static bool Is021101Button(const VisibleControl& c) {
  return c.type == UIA_ButtonControlTypeId || c.legacyRole == ROLE_SYSTEM_PUSHBUTTON;
}
static bool Is021101VisualizeAction(const VisibleControl& c) {
  if (Normalize021101(c.name).find(L"visualizar") == std::wstring::npos) return false;
  return Is021101Button(c) || c.type == UIA_HyperlinkControlTypeId ||
      c.legacyRole == ROLE_SYSTEM_LINK;
}
static bool Is021101Label(const VisibleControl& c) {
  if (Is021101Input(c) || Is021101Button(c) ||
      c.type == UIA_HyperlinkControlTypeId || c.legacyRole == ROLE_SYSTEM_LINK ||
      c.type == UIA_CheckBoxControlTypeId || c.type == UIA_RadioButtonControlTypeId ||
      c.name.empty()) return false;
  return c.rect.right-c.rect.left <= 700 && c.rect.bottom-c.rect.top <= 90;
}
static std::vector<VisibleControl> FieldsFor021101Key(
    const std::vector<VisibleControl>& controls, const wchar_t* key,
    size_t needed, size_t* labelMatches) {
  struct Match { int score; VisibleControl field; };
  std::vector<Match> combined, bestGroup;
  int bestGroupScore = 100000000;
  *labelMatches = 0;
  for (const auto& label : controls) {
    const std::wstring name = Normalize021101(label.name);
    if (name.find(key) == std::wstring::npos) continue;
    ++(*labelMatches);
    std::vector<Match> local;
    // Some Promax builds expose the field's accessible name directly on the
    // editable control instead of publishing a separate text label.
    if (Is021101Input(label)) local.push_back({-1000, label});
    if (Is021101Label(label)) {
      const int labelX = (label.rect.left + label.rect.right) / 2;
      const int labelY = (label.rect.top + label.rect.bottom) / 2;
      for (const auto& field : controls) {
        if (!Is021101Input(field)) continue;
        const int fieldX = (field.rect.left + field.rect.right) / 2;
        const int fieldY = (field.rect.top + field.rect.bottom) / 2;
        const int horizontalGap = field.rect.left - label.rect.right;
        const int verticalGap = field.rect.top - label.rect.bottom;
        const bool sameRow = std::abs(fieldY-labelY) <= 38 &&
            horizontalGap >= -14 && horizontalGap <= 360;
        const bool belowLabel = verticalGap >= -4 && verticalGap <= 100 &&
            std::abs(fieldX-labelX) <= 150;
        if (sameRow) {
          local.push_back({std::abs(fieldY-labelY)*5 + std::max(0,horizontalGap), field});
        } else if (belowLabel) {
          local.push_back({220 + std::max(0,verticalGap)*4 +
              std::abs(fieldX-labelX)*2, field});
        }
      }
    }
    std::sort(local.begin(), local.end(), [](const Match& a, const Match& b) {
      return a.score < b.score;
    });
    std::vector<Match> uniqueLocal;
    for (const auto& match : local) {
      const bool duplicate = std::any_of(uniqueLocal.begin(), uniqueLocal.end(),
          [&](const Match& prior) {
            return prior.field.rect.left == match.field.rect.left &&
              prior.field.rect.top == match.field.rect.top &&
              prior.field.rect.right == match.field.rect.right &&
              prior.field.rect.bottom == match.field.rect.bottom;
          });
      if (!duplicate) uniqueLocal.push_back(match);
    }
    if (uniqueLocal.size() >= needed) {
      int total = 0;
      for (size_t i=0; i<needed; ++i) total += uniqueLocal[i].score;
      if (total < bestGroupScore) {
        bestGroupScore = total;
        bestGroup.assign(uniqueLocal.begin(), uniqueLocal.begin()+needed);
      }
    }
    combined.insert(combined.end(), uniqueLocal.begin(), uniqueLocal.end());
  }
  std::vector<Match> selected = bestGroup;
  if (selected.size() < needed) {
    std::sort(combined.begin(), combined.end(), [](const Match& a, const Match& b) {
      return a.score < b.score;
    });
    selected.clear();
    for (const auto& match : combined) {
      const bool duplicate = std::any_of(selected.begin(), selected.end(),
          [&](const Match& prior) {
            return prior.field.rect.left == match.field.rect.left &&
              prior.field.rect.top == match.field.rect.top &&
              prior.field.rect.right == match.field.rect.right &&
              prior.field.rect.bottom == match.field.rect.bottom;
          });
      if (!duplicate) selected.push_back(match);
      if (selected.size() == needed) break;
    }
  }
  if (selected.size() > needed) selected.resize(needed);
  std::sort(selected.begin(), selected.end(), [](const Match& a, const Match& b) {
    if (std::abs(a.field.rect.top-b.field.rect.top) > 8)
      return a.field.rect.top < b.field.rect.top;
    return a.field.rect.left < b.field.rect.left;
  });
  std::vector<VisibleControl> result;
  for (const auto& match : selected) result.push_back(match.field);
  return result;
}
// Compact geometry telemetry explains why the Area pair is rejected without
// transmitting control names, field values, or arbitrary page text.
struct AreaGeometryDebug {
  size_t inputCandidates = 0;
  size_t rows = 0;
  size_t rowsWithBothColumns = 0;
  size_t pairs = 0;
  size_t ambiguousRows = 0;
  int bestMargin = -1;
};

// Resolve the Area Initial/Final pair when the legacy MSHTML tree
// exposes its labels as "Rua" but does not provide a reliable label-to-edit
// association. The two fields must occupy the same two horizontal columns as
// the already-resolved Deposit Initial/Final pair, on the immediately lower
// input row. No arbitrary third/fourth edit is accepted.
static std::vector<VisibleControl> FieldsFor021101AreaByGeometry(
    const std::vector<VisibleControl>& controls,
    const std::vector<VisibleControl>& deposit,
    const RECT& window,
    AreaGeometryDebug* debug = nullptr) {
  if (debug) *debug = {};
  if (deposit.size() != 2) return {};
  auto centerX = [](const VisibleControl& c) {
    return (c.rect.left + c.rect.right) / 2;
  };
  auto centerY = [](const VisibleControl& c) {
    return (c.rect.top + c.rect.bottom) / 2;
  };
  auto sameRect = [](const VisibleControl& a, const VisibleControl& b) {
    return a.rect.left == b.rect.left && a.rect.top == b.rect.top &&
        a.rect.right == b.rect.right && a.rect.bottom == b.rect.bottom;
  };

  const int depositY = (centerY(deposit[0]) + centerY(deposit[1])) / 2;
  // Promax's IE-mode accessibility tree can offset one endpoint by more than
  // 100 px after browser zoom/scaling. We still require the same two columns,
  // a single row below Deposit, and a unique nearest control per column.
  const int columnTolerance = 180;
  struct Row {
    int centerY = 0;
    std::vector<VisibleControl> fields;
  };
  std::vector<Row> rows;

  for (const auto& c : controls) {
    if (!Is021101Input(c)) continue;
    if (sameRect(c, deposit[0]) || sameRect(c, deposit[1])) continue;
    if (c.rect.left < window.left || c.rect.right > window.right ||
        c.rect.top < window.top || c.rect.bottom > window.bottom) continue;
    const int y = centerY(c);
    if (y <= depositY + 5 || y > depositY + 260) continue;
    if (c.rect.right-c.rect.left < 16 || c.rect.bottom-c.rect.top < 10) continue;
    if (debug) ++debug->inputCandidates;

    auto row = std::find_if(rows.begin(), rows.end(),
        [&](const Row& prior) { return std::abs(prior.centerY-y) <= 26; });
    if (row == rows.end()) {
      rows.push_back({y, {c}});
    } else {
      if (!std::any_of(row->fields.begin(),row->fields.end(),
          [&](const VisibleControl& prior) { return sameRect(prior,c); }))
        row->fields.push_back(c);
      row->centerY = (row->centerY + y) / 2;
    }
  }

  if (debug) debug->rows = rows.size();
  struct PairCandidate {
    int score = 0;
    int rowY = 0;
    std::vector<VisibleControl> pair;
  };
  std::vector<PairCandidate> pairs;
  const int leftWidth = static_cast<int>(deposit[0].rect.right-deposit[0].rect.left);
  const int rightWidth = static_cast<int>(deposit[1].rect.right-deposit[1].rect.left);

  for (const auto& row : rows) {
    struct Match { int score; int dx; VisibleControl field; };
    std::vector<Match> leftCandidates, rightCandidates;
    for (const auto& c : row.fields) {
      const int width = static_cast<int>(c.rect.right-c.rect.left);
      const int ldx = std::abs(centerX(c)-centerX(deposit[0]));
      const int rdx = std::abs(centerX(c)-centerX(deposit[1]));
      const int lWidthPenalty = std::min(180,std::abs(width-leftWidth))/3;
      const int rWidthPenalty = std::min(180,std::abs(width-rightWidth))/3;
      if (ldx <= columnTolerance)
        leftCandidates.push_back({ldx*2+lWidthPenalty,ldx,c});
      if (rdx <= columnTolerance)
        rightCandidates.push_back({rdx*2+rWidthPenalty,rdx,c});
    }
    auto order = [](const Match& a,const Match& b) { return a.score < b.score; };
    std::sort(leftCandidates.begin(),leftCandidates.end(),order);
    std::sort(rightCandidates.begin(),rightCandidates.end(),order);
    if (leftCandidates.empty() || rightCandidates.empty()) continue;
    if (debug) ++debug->rowsWithBothColumns;

    const Match& left = leftCandidates.front();
    const Match& right = rightCandidates.front();
    if (sameRect(left.field,right.field)) {
      if (debug) ++debug->ambiguousRows;
      continue;
    }
    // One control must not be a near-tie for both Initial and Final columns.
    if (std::abs(centerX(left.field)-centerX(deposit[1])) <
        std::abs(centerX(left.field)-centerX(deposit[0]))+24) {
      if (debug) ++debug->ambiguousRows;
      continue;
    }
    if (std::abs(centerX(right.field)-centerX(deposit[0])) <
        std::abs(centerX(right.field)-centerX(deposit[1]))+24) {
      if (debug) ++debug->ambiguousRows;
      continue;
    }
    // A second equally plausible field in either column makes the row unsafe.
    if (leftCandidates.size()>1 && leftCandidates[1].score<=left.score+18) {
      if (debug) ++debug->ambiguousRows;
      continue;
    }
    if (rightCandidates.size()>1 && rightCandidates[1].score<=right.score+18) {
      if (debug) ++debug->ambiguousRows;
      continue;
    }

    const int verticalGap = row.centerY-depositY;
    const int score = verticalGap*3+left.score+right.score;
    pairs.push_back({score,row.centerY,{left.field,right.field}});
  }

  if (debug) debug->pairs = pairs.size();
  if (pairs.empty()) return {};
  std::sort(pairs.begin(),pairs.end(),
      [](const PairCandidate& a,const PairCandidate& b){return a.score<b.score;});
  // If a second row is almost as plausible as the first, do not guess which
  // pair represents Area. Require a clear best structural match.
  if (pairs.size()>1) {
    if (debug) debug->bestMargin = pairs[1].score-pairs[0].score;
    if (pairs[1].score<=pairs[0].score+24) {
      if (debug) ++debug->ambiguousRows;
      return {};
    }
  }
  std::vector<VisibleControl> best=pairs[0].pair;
  if (centerX(best[0]) > centerX(best[1])) std::swap(best[0],best[1]);
  return best;
}

// If the form exposes one Area endpoint through a single "Endereço"
// caption, use that exact editable control as an anchor and find only its
// opposite endpoint in the other Initial/Final column on the same row.
static std::vector<VisibleControl> FieldsFor021101AreaByAddressAnchor(
    const std::vector<VisibleControl>& controls,
    const std::vector<VisibleControl>& deposit,
    const std::vector<VisibleControl>& addressFields,
    const RECT& window) {
  if (deposit.size()!=2 || addressFields.size()!=1 ||
      !Is021101Input(addressFields[0])) return {};

  auto centerX=[](const VisibleControl& c) {
    return (c.rect.left+c.rect.right)/2;
  };
  auto centerY=[](const VisibleControl& c) {
    return (c.rect.top+c.rect.bottom)/2;
  };
  auto sameRect=[](const VisibleControl& a,const VisibleControl& b) {
    return a.rect.left==b.rect.left && a.rect.top==b.rect.top &&
      a.rect.right==b.rect.right && a.rect.bottom==b.rect.bottom;
  };

  const VisibleControl& anchor=addressFields[0];
  const int anchorY=centerY(anchor);
  const int depositY=(centerY(deposit[0])+centerY(deposit[1]))/2;
  if(anchor.rect.left<window.left || anchor.rect.right>window.right ||
      anchor.rect.top<window.top || anchor.rect.bottom>window.bottom ||
      anchorY<=depositY+8 || anchorY>depositY+210) return {};

  const int anchorDx0=std::abs(centerX(anchor)-centerX(deposit[0]));
  const int anchorDx1=std::abs(centerX(anchor)-centerX(deposit[1]));
  const int columnTolerance=125;
  const bool anchorLeft=anchorDx0<=columnTolerance && anchorDx0+18<anchorDx1;
  const bool anchorRight=anchorDx1<=columnTolerance && anchorDx1+18<anchorDx0;
  if(anchorLeft==anchorRight) return {};

  const VisibleControl& oppositeColumn=anchorLeft?deposit[1]:deposit[0];
  const int expectedWidth=oppositeColumn.rect.right-oppositeColumn.rect.left;
  struct Candidate { int score; VisibleControl control; };
  std::vector<Candidate> candidates;
  for(const auto& c:controls) {
    if(!Is021101Input(c) || sameRect(c,anchor) ||
        c.rect.left<window.left || c.rect.right>window.right ||
        c.rect.top<window.top || c.rect.bottom>window.bottom) continue;
    const int dx=std::abs(centerX(c)-centerX(oppositeColumn));
    const int dy=std::abs(centerY(c)-anchorY);
    const int width=static_cast<int>(c.rect.right-c.rect.left);
    if(dx>columnTolerance || dy>26 || width<25 ||
        std::abs(width-expectedWidth)>std::max(35,expectedWidth/2)) continue;
    candidates.push_back({dx+dy*3+std::abs(width-expectedWidth)/2,c});
  }
  std::sort(candidates.begin(),candidates.end(),
      [](const Candidate& a,const Candidate& b){return a.score<b.score;});
  std::vector<Candidate> unique;
  for(const auto& candidate:candidates) {
    const bool duplicate=std::any_of(unique.begin(),unique.end(),
        [&](const Candidate& prior){return sameRect(prior.control,candidate.control);});
    if(!duplicate) unique.push_back(candidate);
  }
  if(unique.empty()) return {};
  if(unique.size()>1 && unique[1].score<=unique[0].score+12) return {};
  std::vector<VisibleControl> result={anchor,unique[0].control};
  if(centerX(result[0])>centerX(result[1])) std::swap(result[0],result[1]);
  return result;
}

// The Deposit labels are sometimes missing from the MSHTML accessibility tree.
// When that happens, resolve the two Deposit inputs only as the pair immediately
// above the already-resolved Area Initial/Final pair, in the same two columns.
// Ambiguous rows or competing controls are rejected rather than guessed.
static std::vector<VisibleControl> FieldsFor021101PairAbove(
    const std::vector<VisibleControl>& controls,
    const std::vector<VisibleControl>& lowerPair,
    const RECT& window) {
  if (lowerPair.size() != 2) return {};
  auto centerX = [](const VisibleControl& c) {
    return (c.rect.left + c.rect.right) / 2;
  };
  auto centerY = [](const VisibleControl& c) {
    return (c.rect.top + c.rect.bottom) / 2;
  };
  auto sameRect = [](const VisibleControl& a, const VisibleControl& b) {
    return a.rect.left == b.rect.left && a.rect.top == b.rect.top &&
        a.rect.right == b.rect.right && a.rect.bottom == b.rect.bottom;
  };

  const int lowerY = (centerY(lowerPair[0]) + centerY(lowerPair[1])) / 2;
  const int referenceWidth = static_cast<int>(
      lowerPair[0].rect.right-lowerPair[0].rect.left);
  const int tolerance = std::max(36, std::min(90, referenceWidth/2 + 18));
  struct Row {
    int y = 0;
    std::vector<VisibleControl> fields;
  };
  std::vector<Row> rows;
  for (const auto& c : controls) {
    if (!Is021101Input(c) || sameRect(c, lowerPair[0]) ||
        sameRect(c, lowerPair[1])) continue;
    if (c.rect.left < window.left || c.rect.right > window.right ||
        c.rect.top < window.top || c.rect.bottom > window.bottom) continue;
    const int y = centerY(c);
    const int verticalGap = lowerY-y;
    if (verticalGap < 12 || verticalGap > 110) continue;
    const int dxLeft = std::abs(centerX(c)-centerX(lowerPair[0]));
    const int dxRight = std::abs(centerX(c)-centerX(lowerPair[1]));
    if (std::min(dxLeft,dxRight) > tolerance ||
        std::abs(dxLeft-dxRight) < 18) continue;

    auto row = std::find_if(rows.begin(), rows.end(),
        [&](const Row& prior) { return std::abs(prior.y-y) <= 14; });
    if (row == rows.end()) {
      rows.push_back({y,{c}});
    } else {
      const bool duplicate = std::any_of(row->fields.begin(),row->fields.end(),
          [&](const VisibleControl& prior) { return sameRect(prior,c); });
      if (!duplicate) row->fields.push_back(c);
      row->y = (row->y+y)/2;
    }
  }

  int bestScore = 100000000;
  int secondScore = 100000000;
  std::vector<VisibleControl> best;
  for (const auto& row : rows) {
    const VisibleControl* left = nullptr;
    const VisibleControl* right = nullptr;
    int leftScore = 100000, rightScore = 100000;
    int leftSecond = 100000, rightSecond = 100000;
    for (const auto& c : row.fields) {
      const int dxLeft = std::abs(centerX(c)-centerX(lowerPair[0]));
      const int dxRight = std::abs(centerX(c)-centerX(lowerPair[1]));
      if (dxLeft <= tolerance && dxLeft+18 < dxRight) {
        if (dxLeft < leftScore) { leftSecond=leftScore; leftScore=dxLeft; left=&c; }
        else if (dxLeft < leftSecond) leftSecond=dxLeft;
      }
      if (dxRight <= tolerance && dxRight+18 < dxLeft) {
        if (dxRight < rightScore) { rightSecond=rightScore; rightScore=dxRight; right=&c; }
        else if (dxRight < rightSecond) rightSecond=dxRight;
      }
    }
    if (!left || !right || sameRect(*left,*right)) continue;
    if (leftSecond <= leftScore+10 || rightSecond <= rightScore+10) continue;
    const int score = leftScore+rightScore+std::abs((lowerY-row.y)-35);
    if (score < bestScore) {
      secondScore=bestScore;
      bestScore=score;
      best={*left,*right};
    } else if (score < secondScore) {
      secondScore=score;
    }
  }
  if (best.size()!=2 || secondScore <= bestScore+10) return {};
  if (centerX(best[0]) > centerX(best[1])) std::swap(best[0],best[1]);
  return best;
}

static bool LooksLike021101Form(HWND hwnd) {
  const auto controls = Controls021101(hwnd);
  bool warehouse = false, deposit = false, area = false;
  bool count = false, visualize = false, back = false;
  int inputs = 0, numericRows = 0, checkboxes = 0;
  wchar_t rawTitle[512] = {};
  GetWindowTextW(hwnd, rawTitle, 512);
  std::wstring title(rawTitle);
  std::transform(title.begin(),title.end(),title.begin(),towlower);
  const bool explicitCountTitle =
      title.find(L"conciliacao da contagem") != std::wstring::npos ||
      title.find(L"conciliação da contagem") != std::wstring::npos ||
      title.find(L"02.11.01") != std::wstring::npos;
  const bool explicitCountDocument = Has021101PromaxDocument(hwnd);
  auto isCheck = [](const VisibleControl& c) {
    return c.type == UIA_CheckBoxControlTypeId || c.type == UIA_RadioButtonControlTypeId ||
      c.legacyRole == ROLE_SYSTEM_CHECKBUTTON || c.legacyRole == ROLE_SYSTEM_RADIOBUTTON;
  };
  for (const auto& c : controls) {
    const std::wstring name = Normalize021101(c.name);
    if (name.find(L"armazem") != std::wstring::npos) warehouse = true;
    if (name.find(L"deposito") != std::wstring::npos) deposit = true;
    if (name.find(L"area") != std::wstring::npos) area = true;
    // Count header may have a suffix in Edge's accessible name, but must
    // never match "Recontagem". That column is not the requested identifier.
    if (name.rfind(L"contagem",0)==0 && name.rfind(L"recontagem",0)!=0) count = true;
    if (Is021101Button(c) && name == L"voltar") back = true;
    if (Is021101VisualizeAction(c)) visualize = true;
    if (Is021101Input(c)) ++inputs;
    if (isCheck(c)) ++checkboxes;
    if (!Is021101Input(c) && !Is021101Button(c) && !isCheck(c) &&
        !name.empty() && name.size() <= 3 &&
        std::all_of(name.begin(), name.end(), [](wchar_t ch) { return ch >= L'0' && ch <= L'9'; }))
      ++numericRows;
  }
  // Promax's authenticated 02.11.01 title/document can be present while
  // MSHTML omits the individual Deposit/Area captions. In that case require
  // the full filter structure (six edit/combobox controls + Visualizar).
  // A title or URL alone is never sufficient.
  const bool explicitReport = explicitCountTitle || explicitCountDocument;
  const bool filterSurface =
      (count && visualize) ||
      (warehouse && deposit && area && inputs >= 6 && visualize) ||
      (explicitReport && inputs >= 6 && visualize);
  const bool resultsSurface = back && count && numericRows > 0 && checkboxes > 0;
  return filterSurface || resultsSurface;
}

static thread_local std::wstring COUNT021101_ISSUE;
static bool Fill021101(HWND hwnd, const std::wstring* values) {
  COUNT021101_ISSUE = L"window";
  RECT window = {};
  if (!GetWindowRect(hwnd, &window)) return false;

  auto isCheck = [](const VisibleControl& c) {
    return c.type == UIA_CheckBoxControlTypeId || c.type == UIA_RadioButtonControlTypeId ||
      c.legacyRole == ROLE_SYSTEM_CHECKBUTTON || c.legacyRole == ROLE_SYSTEM_RADIOBUTTON;
  };

  std::vector<VisibleControl> controls;
  std::vector<VisibleControl> warehouse, deposit, area;
  size_t warehouseLabels=0, depositLabels=0, areaLabels=0;
  size_t ruaFieldsFound=0;
  AreaGeometryDebug areaGeometryDebug;
  size_t edits=0, combos=0;
  bool returnedFromResults = false;
  bool filtersReady = false;

  // A title can be visible before the Promax form has finished rendering.
  // Poll the same window until the complete filter set is accessible.
  // "Voltar" is clicked only when a count-results grid is actually detected;
  // its mere presence is not proof that the browser is on a results page.
  for (int attempt=0; attempt<24; ++attempt) {
    controls = Controls021101(hwnd);
    warehouseLabels=depositLabels=areaLabels=0;
    ruaFieldsFound=0;
    warehouse = FieldsFor021101Key(controls, L"armazem", 1, &warehouseLabels);
    deposit = FieldsFor021101Key(controls, L"deposito", 2, &depositLabels);
    area = FieldsFor021101Key(controls, L"area", 2, &areaLabels);
    // Some Promax 02.11.01 layouts label the two area-range fields as "Rua".
    // Other builds expose one "Endereço" caption for the same two endpoints.
    // Both aliases are accepted only when their field is geometrically tied
    // to the Initial/Final row aligned with the already-resolved Deposit pair.
    if (area.size() != 2 && areaLabels == 0 &&
        warehouse.size() == 1 && deposit.size() == 2) {
      size_t ruaLabels = 0;
      const auto ruaFields = FieldsFor021101Key(controls, L"rua", 2, &ruaLabels);
      ruaFieldsFound = ruaFields.size();
      size_t addressFieldLabels = 0;
      const auto addressFields = FieldsFor021101Key(
          controls, L"endereco", 1, &addressFieldLabels);
      auto hasAlias = [&](const wchar_t* key) {
        return std::any_of(controls.begin(), controls.end(), [&](const VisibleControl& control) {
          if (!Is021101Label(control) && !Is021101Input(control)) return false;
          return Normalize021101(control.name).find(key) != std::wstring::npos;
        });
      };
      const bool noCompetingAlias =
          !hasAlias(L"setor") && !hasAlias(L"local") &&
          !hasAlias(L"zona") && !hasAlias(L"regiao") &&
          !hasAlias(L"corredor") && !hasAlias(L"prateleira") &&
          !hasAlias(L"estante");
      if (ruaLabels == 2 && noCompetingAlias) {
        if (ruaFields.size() == 2) {
          area = ruaFields;
        } else {
          // Label association can fail when each "Rua" caption is exposed
          // separately from its edit. Anchor the two endpoints to the exact
          // Initial/Final columns already identified for Deposit.
          area = FieldsFor021101AreaByGeometry(controls, deposit, window, &areaGeometryDebug);
        }
      } else if (ruaLabels == 0 && addressFieldLabels == 1 &&
                 noCompetingAlias && !hasAlias(L"posicao") &&
                 addressFields.size() == 1) {
        // Do not treat any arbitrary remaining edit as an Area endpoint:
        // the single Endereço-linked edit must be one of the two controls
        // in the geometrically validated row directly below the Deposit
        // range. The matching opposite endpoint is then resolved by column.
        auto geometryArea = FieldsFor021101AreaByGeometry(controls, deposit, window, &areaGeometryDebug);
        const auto sameRect = [](const VisibleControl& a, const VisibleControl& b) {
          return a.rect.left == b.rect.left && a.rect.top == b.rect.top &&
              a.rect.right == b.rect.right && a.rect.bottom == b.rect.bottom;
        };
        const bool addressAnchorsPair = geometryArea.size() == 2 &&
            std::any_of(geometryArea.begin(), geometryArea.end(),
                [&](const VisibleControl& field) { return sameRect(field, addressFields[0]); });
        if (addressAnchorsPair) area = geometryArea;
        else area = FieldsFor021101AreaByAddressAnchor(controls, deposit, addressFields, window);
      } else if (ruaLabels == 0 && addressFieldLabels == 0 &&
                 noCompetingAlias && !hasAlias(L"posicao")) {
        // Some Promax builds omit the Area caption entirely from both UIA
        // and MSAA. In that case, resolve Area only as the unique pair of
        // editable controls aligned with the Deposit Initial/Final columns
        // on the next row below Deposit. Never pick unanchored controls.
        area = FieldsFor021101AreaByGeometry(controls, deposit, window, &areaGeometryDebug);
      }
    }
    // If Promax omits the Deposit captions, anchor that pair to the exact
    // Initial/Final columns of the resolved Area pair shown on the filter form.
    if (deposit.size() != 2 && warehouse.size() == 1 && area.size() == 2)
      deposit = FieldsFor021101PairAbove(controls, area, window);
    edits=combos=0;
    bool hasBack=false, hasVisualize=false, hasCountHeader=false;
    int numericRows=0, checkboxes=0;
    const VisibleControl* backButton = nullptr;
    for (const auto& c : controls) {
      if (c.type == UIA_EditControlTypeId || c.legacyRole == ROLE_SYSTEM_TEXT) ++edits;
      if (c.type == UIA_ComboBoxControlTypeId || c.legacyRole == ROLE_SYSTEM_COMBOBOX) ++combos;
      const std::wstring name = Normalize021101(c.name);
      if (Is021101Button(c) && name == L"voltar") {
        hasBack = true;
        backButton = &c;
      }
      if (Is021101VisualizeAction(c)) hasVisualize = true;
      if (name == L"contagem" && !Is021101Input(c) && !Is021101Button(c))
        hasCountHeader = true;
      if (isCheck(c)) ++checkboxes;
      if (!Is021101Input(c) && !Is021101Button(c) && !isCheck(c) &&
          !name.empty() && name.size() <= 3 &&
          std::all_of(name.begin(), name.end(), [](wchar_t ch) { return ch >= L'0' && ch <= L'9'; }))
        ++numericRows;
    }

    if (warehouse.size() == 1 && deposit.size() == 2 && area.size() == 2) {
      filtersReady = true;
      break;
    }

    const bool countResultsVisible = hasCountHeader && numericRows > 0 && checkboxes > 0;
    if (!returnedFromResults && hasBack && !hasVisualize && countResultsVisible && backButton) {
      COUNT021101_ISSUE = L"results-back";
      if (!ClickControl(*backButton)) { COUNT021101_ISSUE = L"back-button"; return false; }
      returnedFromResults = true;
      Sleep(700);
      continue;
    }
    if (attempt < 23) Sleep(250);
  }

  if (!filtersReady) {
    auto countAllowedName = [&](const std::vector<std::wstring>& keys) -> size_t {
      size_t total = 0;
      for (const auto& control : controls) {
        if (!Is021101Label(control) && !Is021101Input(control)) continue;
        const std::wstring name = Normalize021101(control.name);
        if (name.empty()) continue;
        for (const auto& key : keys) {
          if (name.find(key) != std::wstring::npos) { ++total; break; }
        }
      }
      return total;
    };
    // Count only approved label categories on the live filter screen. Do not
    // serialize control names, user-entered values, or arbitrary page text.
    const size_t sectorLabels = countAllowedName({L"setor"});
    const size_t localLabels = countAllowedName({L"local"});
    const size_t zoneLabels = countAllowedName({L"zona", L"regiao"});
    const size_t streetLabels = countAllowedName({L"rua"});
    const size_t aisleLabels = countAllowedName({L"corredor"});
    const size_t rackLabels = countAllowedName({L"prateleira", L"estante"});
    const size_t addressLabels = countAllowedName({L"endereco", L"posicao"});
    const size_t enderecoLabels = countAllowedName({L"endereco"});
    const size_t posicaoLabels = countAllowedName({L"posicao"});
    COUNT021101_ISSUE = L"filter-fields:warehouse=" + std::to_wstring(warehouse.size()) +
      L":deposit=" + std::to_wstring(deposit.size()) + L":area=" + std::to_wstring(area.size()) +
      L":edits=" + std::to_wstring(edits) + L":combos=" + std::to_wstring(combos) +
      L":wlabels=" + std::to_wstring(warehouseLabels) +
      L":dlabels=" + std::to_wstring(depositLabels) +
      L":alabels=" + std::to_wstring(areaLabels) +
      L":returned=" + (returnedFromResults ? L"1" : L"0") +
      L":sector=" + std::to_wstring(sectorLabels) +
      L":local=" + std::to_wstring(localLabels) +
      L":zone=" + std::to_wstring(zoneLabels) +
      L":street=" + std::to_wstring(streetLabels) +
      L":aisle=" + std::to_wstring(aisleLabels) +
      L":rack=" + std::to_wstring(rackLabels) +
      L":address=" + std::to_wstring(addressLabels) +
      L":streetfields=" + std::to_wstring(ruaFieldsFound) +
      L":geometryarea=" + std::to_wstring(area.size()) +
      L":endereco=" + std::to_wstring(enderecoLabels) +
      L":posicao=" + std::to_wstring(posicaoLabels) +
      L":grows=" + std::to_wstring(areaGeometryDebug.rows) +
      L":gpairrows=" + std::to_wstring(areaGeometryDebug.rowsWithBothColumns) +
      L":gpairs=" + std::to_wstring(areaGeometryDebug.pairs) +
      L":gambig=" + std::to_wstring(areaGeometryDebug.ambiguousRows);
    return false;
  }

  std::vector<VisibleControl> allFields = warehouse;
  allFields.insert(allFields.end(), deposit.begin(), deposit.end());
  allFields.insert(allFields.end(), area.begin(), area.end());
  for (size_t i=0; i<allFields.size(); ++i) {
    for (size_t j=i+1; j<allFields.size(); ++j) {
      const RECT& a = allFields[i].rect;
      const RECT& b = allFields[j].rect;
      if (a.left==b.left && a.top==b.top && a.right==b.right && a.bottom==b.bottom) {
        // Group indexes: 0=warehouse, 1-2=deposit endpoints, 3-4=area endpoints.
        COUNT021101_ISSUE = L"filter-fields-overlap:" +
            std::to_wstring(i) + L":" + std::to_wstring(j);
        return false;
      }
    }
  }

  COUNT021101_ISSUE = L"filter-readback-warehouse";
  if (!Fill031120Control(warehouse[0], values[0])) return false;
  COUNT021101_ISSUE = L"filter-readback-deposit-from";
  if (!Fill031120Control(deposit[0], values[1])) return false;
  COUNT021101_ISSUE = L"filter-readback-deposit-to";
  if (!Fill031120Control(deposit[1], values[2])) return false;
  COUNT021101_ISSUE = L"filter-readback-area-from";
  if (!Fill031120Control(area[0], values[3])) return false;
  COUNT021101_ISSUE = L"filter-readback-area-to";
  if (!Fill031120Control(area[1], values[4])) return false;

  controls = Controls021101(hwnd);
  struct CountRow { std::wstring id; VisibleControl label; VisibleControl checkbox; };
  const std::wstring desiredCount = Normalize021101(values[5]);
  const VisibleControl* countHeader = nullptr;
  std::vector<CountRow> rows;
  size_t bestMappedRows = 0;
  bool ambiguousCountTable = false;
  size_t countHeaderCandidates=0,numericLabels=0,numericUnderHeader=0;
  size_t checkControls=0,numericWithCheckbox=0,mappedRowsTotal=0;
  for(const auto& c:controls)if(isCheck(c))++checkControls;

  // The count grid sits beside the deposit/area filters in this Promax layout.
  // Do not require its header to be below the filter panel: identify the
  // "Contagem" header whose numeric rows have aligned checkboxes underneath.
  for (const auto& header : controls) {
    const std::wstring headerName=Normalize021101(header.name);
    // Match the dedicated Contagem column only. "Recontagem" contains
    // the same substring but is a separate column and must never be selected.
    if (headerName != L"contagem" ||
        Is021101Input(header) || header.type == UIA_ButtonControlTypeId ||
        isCheck(header)) continue;
    ++countHeaderCandidates;
    const int headerCenterX=(header.rect.left+header.rect.right)/2;
    const int headerWidth=static_cast<int>(header.rect.right-header.rect.left);
    const int derivedColumnTolerance=headerWidth/2+10;
    const int columnXTolerance=derivedColumnTolerance>36?derivedColumnTolerance:36;
    std::vector<CountRow> candidateRows;
    for (const auto& label : controls) {
      if (Is021101Input(label) || label.type == UIA_ButtonControlTypeId || isCheck(label)) continue;
      const std::wstring id = Normalize021101(label.name);
      if (id.empty() || id.size() > 3 ||
          !std::all_of(id.begin(), id.end(), [](wchar_t c) { return c >= L'0' && c <= L'9'; })) continue;
      ++numericLabels;
      if (label.rect.top < header.rect.bottom - 2 ||
          label.rect.top > header.rect.bottom + 360) continue;
      const int labelCenterX=(label.rect.left+label.rect.right)/2;
      // Restrict numeric cells to the horizontal column band under the
      // Contagem header; neighboring Deposito/Recontagem cells share row Y.
      if(std::abs(labelCenterX-headerCenterX)>columnXTolerance) continue;
      ++numericUnderHeader;

      const VisibleControl* checkbox = nullptr;
      int bestGap = 100000;
      const int rowY = (label.rect.top + label.rect.bottom) / 2;
      for (const auto& candidate : controls) {
        if (!isCheck(candidate)) continue;
        const int checkboxY = (candidate.rect.top + candidate.rect.bottom) / 2;
        const int gap = label.rect.left - candidate.rect.right;
        if (std::abs(checkboxY-rowY) <= 28 && gap >= -12 && gap <= 240 && gap < bestGap) {
          checkbox = &candidate;
          bestGap = gap;
        }
      }
      if (!checkbox) continue;
      ++numericWithCheckbox;
      const bool duplicate = std::any_of(candidateRows.begin(),candidateRows.end(),
          [&](const CountRow& prior) {
            return prior.id==id &&
              prior.checkbox.rect.left==checkbox->rect.left &&
              prior.checkbox.rect.top==checkbox->rect.top &&
              prior.checkbox.rect.right==checkbox->rect.right &&
              prior.checkbox.rect.bottom==checkbox->rect.bottom;
          });
      if (!duplicate) candidateRows.push_back({id,label,*checkbox});
    }
    mappedRowsTotal += candidateRows.size();

    if(candidateRows.size()>bestMappedRows) {
      bestMappedRows=candidateRows.size();
      countHeader=&header;
      rows.swap(candidateRows);
      ambiguousCountTable=false;
    } else if(candidateRows.size()>0 && candidateRows.size()==bestMappedRows && countHeader) {
      const int priorHeaderCenterX=(countHeader->rect.left+countHeader->rect.right)/2;
      const int currentHeaderCenterX=(header.rect.left+header.rect.right)/2;
      const bool sameColumn=std::abs(priorHeaderCenterX-currentHeaderCenterX)<=10;
      const bool sameMappedRows=candidateRows.size()==rows.size() &&
        std::all_of(candidateRows.begin(),candidateRows.end(),[&](const CountRow& candidateRow) {
          return std::any_of(rows.begin(),rows.end(),[&](const CountRow& priorRow) {
            return priorRow.id==candidateRow.id &&
              priorRow.checkbox.rect.left==candidateRow.checkbox.rect.left &&
              priorRow.checkbox.rect.top==candidateRow.checkbox.rect.top &&
              priorRow.checkbox.rect.right==candidateRow.checkbox.rect.right &&
              priorRow.checkbox.rect.bottom==candidateRow.checkbox.rect.bottom;
          });
        });
      // Some Promax/Edge accessibility trees publish the same column header
      // twice in separate containers. Treat those as duplicates only when
      // both the horizontal column and every mapped checkbox row are identical.
      if(sameColumn && sameMappedRows) {
        if(header.rect.bottom>countHeader->rect.bottom) countHeader=&header;
      } else {
        ambiguousCountTable=true;
      }
    }
  }
  if(!countHeader || rows.empty()) {
    COUNT021101_ISSUE=L"count-column-header-or-rows:h="+
        std::to_wstring(countHeaderCandidates)+L":n="+
        std::to_wstring(numericLabels)+L":u="+
        std::to_wstring(numericUnderHeader)+L":c="+
        std::to_wstring(checkControls)+L":a="+
        std::to_wstring(numericWithCheckbox)+L":m="+
        std::to_wstring(mappedRowsTotal);
    return false;
  }
  if(ambiguousCountTable) {
    COUNT021101_ISSUE=L"count-column-ambiguous:h="+
        std::to_wstring(countHeaderCandidates)+L":n="+
        std::to_wstring(numericLabels)+L":u="+
        std::to_wstring(numericUnderHeader)+L":c="+
        std::to_wstring(checkControls)+L":a="+
        std::to_wstring(numericWithCheckbox)+L":m="+
        std::to_wstring(mappedRowsTotal);
    return false;
  }

  const size_t desiredMatches=static_cast<size_t>(std::count_if(rows.begin(),rows.end(),
      [&](const CountRow& row){return row.id==desiredCount;}));
  if(desiredMatches==0) {
    COUNT021101_ISSUE=L"count-row-not-found:"+desiredCount+L":mapped="+std::to_wstring(rows.size());
    return false;
  }
  if(desiredMatches!=1) {
    COUNT021101_ISSUE=L"count-row-ambiguous:"+desiredCount+L":matches="+std::to_wstring(desiredMatches);
    return false;
  }
  for (const auto& row : rows) {
    const bool shouldBeSelected=row.id==desiredCount;
    if (!SelectOCPOption(hwnd,row.checkbox,shouldBeSelected)) {
      COUNT021101_ISSUE = L"count-checkbox-state-unavailable:" + row.id;
      return false;
    }
  }

  // Re-read every checkbox after the complete pass. The selected count must
  // be exactly the requested ID, with no other count left selected.
  size_t selectedRows=0;
  for (const auto& row : rows) {
    bool state=false, readable=false;
    for(int retry=0;retry<4 && !readable;++retry) {
      readable=ReadOCPOptionState(hwnd,row.checkbox,&state);
      if(!readable) Sleep(120);
    }
    if(!readable) {
      COUNT021101_ISSUE=L"count-checkbox-readback-unavailable:"+row.id;
      return false;
    }
    if(state) ++selectedRows;
    if(state!=(row.id==desiredCount)) {
      COUNT021101_ISSUE=std::wstring(L"count-selection-mismatch:")+row.id+
          std::wstring(L":expected=")+(row.id==desiredCount?std::wstring(L"1"):std::wstring(L"0"))+
          std::wstring(L":actual=")+(state?std::wstring(L"1"):std::wstring(L"0"));
      return false;
    }
  }
  if(selectedRows!=1) {
    COUNT021101_ISSUE=L"count-selection-total:"+std::to_wstring(selectedRows);
    return false;
  }

  controls = Controls021101(hwnd);
  const VisibleControl* visualize = nullptr;
  for (const auto& c : controls) {
    if (Is021101VisualizeAction(c) &&
        (!visualize || c.rect.top > visualize->rect.top)) visualize = &c;
  }
  if (!visualize) { COUNT021101_ISSUE = L"visualizar-button"; return false; }
  COUNT021101_ISSUE = L"count-6-selected;visualizar-click";
  if(!ClickControl(*visualize)) {
    COUNT021101_ISSUE=L"visualizar-click-failed";
    return false;
  }

  // Do not report success merely because the button received a click.
  // Wait until the result view exposes Voltar and both export controls.
  bool hasBack=false,hasVisualize=false,hasCsv=false,hasPdf=false;
  for(int attempt=0;attempt<100;++attempt) {
    controls=Controls021101(hwnd);
    hasBack=hasVisualize=hasCsv=hasPdf=false;
    for(const auto& c:controls) {
      const std::wstring name=Normalize021101(c.name);
      if(!Is021101Button(c)) continue;
      if(name==L"voltar") hasBack=true;
      if(name.find(L"visualizar")!=std::wstring::npos) hasVisualize=true;
      if(name.find(L"csv")!=std::wstring::npos) hasCsv=true;
      if(name.find(L"pdf")!=std::wstring::npos) hasPdf=true;
    }
    if(hasBack && !hasVisualize && hasCsv && hasPdf) {
      COUNT021101_ISSUE=L"results-ready;count-6-selected";
      return true;
    }
    Sleep(300);
  }
  COUNT021101_ISSUE=L"visualizar-results-timeout:back="+
      std::to_wstring(hasBack?1:0)+L":visualizar="+
      std::to_wstring(hasVisualize?1:0)+L":csv="+
      std::to_wstring(hasCsv?1:0)+L":pdf="+std::to_wstring(hasPdf?1:0);
  return false;
}

// Read-only visual confirmation for legacy IE controls whose labels are exposed
// but whose radio/check state is absent from UI Automation. Never toggles them.
struct OCPVisual {
  RECT rect={};int width=0,height=0;std::vector<unsigned char> pixels;
  explicit OCPVisual(HWND hwnd){
    if(GetForegroundWindow()!=hwnd || !GetWindowRect(hwnd,&rect))return;
    width=rect.right-rect.left;height=rect.bottom-rect.top;
    if(width<700||height<500||width>5000||height>4000)return;
    HDC screen=GetDC(nullptr),memory=CreateCompatibleDC(screen);
    HBITMAP bitmap=CreateCompatibleBitmap(screen,width,height);
    HGDIOBJ old=SelectObject(memory,bitmap);
    bool copied=BitBlt(memory,0,0,width,height,screen,rect.left,rect.top,SRCCOPY)!=0;
    SelectObject(memory,old);
    BITMAPINFO info={};info.bmiHeader.biSize=sizeof(BITMAPINFOHEADER);
    info.bmiHeader.biWidth=width;info.bmiHeader.biHeight=-height;
    info.bmiHeader.biPlanes=1;info.bmiHeader.biBitCount=32;info.bmiHeader.biCompression=BI_RGB;
    pixels.resize(static_cast<size_t>(width)*height*4);
    if(!copied||GetDIBits(memory,bitmap,0,height,pixels.data(),&info,DIB_RGB_COLORS)!=height)pixels.clear();
    DeleteObject(bitmap);DeleteDC(memory);ReleaseDC(nullptr,screen);
  }
  const unsigned char* pixel(int x,int y)const{
    x-=rect.left;y-=rect.top;if(pixels.empty()||x<0||y<0||x>=width||y>=height)return nullptr;
    return &pixels[(static_cast<size_t>(y)*width+x)*4];
  }
  int gray(int x,int y)const{
    const auto p=pixel(x,y);if(!p)return -1;
    int lo=std::min(int(p[0]),std::min(int(p[1]),int(p[2]))),hi=std::max(int(p[0]),std::max(int(p[1]),int(p[2])));
    return hi-lo<35?(int(p[0])+p[1]+p[2])/3:-1;
  }
  bool radio(const VisibleControl& label,bool selected)const{
    int cy=(label.rect.top+label.rect.bottom)/2;
    // Label-relative circle search, scoped to the actual visible option.
    for(int x=label.rect.left-32;x<=label.rect.left+12;++x)for(int y=cy-8;y<=cy+8;++y){
      int center=0;bool valid=true;
      for(int dx=-1;dx<=1;++dx)for(int dy=-1;dy<=1;++dy){int v=gray(x+dx,y+dy);if(v<0)valid=false;center+=v;}
      if(!valid)continue;center/=9;if(selected?center>145:center<175)continue;
      for(int r=7;r<=10;++r){
        int ring[]={gray(x-r,y),gray(x+r,y),gray(x,y-r),gray(x,y+r)};
        int outer[]={gray(x-r-3,y),gray(x+r+3,y),gray(x,y-r-3),gray(x,y+r+3)};
        int rm=0,om=0,edges=0;bool readable=true;
        for(int i=0;i<4;++i){if(ring[i]<0||outer[i]<0)readable=false;rm+=ring[i];om+=outer[i];if(ring[i]>65&&ring[i]<225)++edges;}
        rm/=4;om/=4;if(!readable||edges<3||om<180||om-rm<12)continue;
        if(selected?rm-center>=25:center-rm>=25)return true;
      }
    }
    return false;
  }
  bool tick(const VisibleControl& label)const{
    int count=0;
    for(int x=label.rect.left-45;x<=std::min(label.rect.left+45,label.rect.right);++x)
      for(int y=label.rect.top-2;y<=label.rect.bottom+2;++y){
        const auto p=pixel(x,y);if(p && p[1]>p[2]+20 && p[1]>p[0]+20 && p[1]>=80 && p[1]<=235)++count;
      }
    return count>=15;
  }
};
static bool OCPVisualOption(const OCPVisual& view,const std::vector<VisibleControl>& controls,const wchar_t* name,bool isRadio,bool selected=true){
  for(const auto& c:controls){
    std::wstring label=c.name;
    label.erase(std::remove_if(label.begin(),label.end(),[](wchar_t v){return iswspace(v)||v==L'&'||v==0xA0;}),label.end());
    std::wstring expected(name);expected.erase(std::remove_if(expected.begin(),expected.end(),[](wchar_t v){return iswspace(v);}),expected.end());
    if(label!=expected || c.rect.bottom-c.rect.top>45 || c.rect.right-c.rect.left>600 || c.rect.top<view.rect.top+160)continue;
    if(isRadio?view.radio(c,selected):view.tick(c))return true;
  }
  return false;
}
static thread_local std::wstring OCP_FILTER_ISSUE;
static bool FillOCP(HWND hwnd,const std::wstring* values) {
  OCP_FILTER_ISSUE=L"window-rectangle";
  RECT window={}; if(!GetWindowRect(hwnd,&window))return false;
  auto controls=Controls(hwnd); std::vector<VisibleControl> edits;
  bool hasCsv=false;const VisibleControl* back=nullptr;
  for(const auto& c:controls){if(c.type==UIA_ButtonControlTypeId&&Contains(c.name,L"csv"))hasCsv=true;if(c.type==UIA_ButtonControlTypeId&&c.name==L"voltar")back=&c;}
  if(!hasCsv&&back){if(!ClickControl(*back)){OCP_FILTER_ISSUE=L"back-button";return false;}Sleep(1400);controls=Controls(hwnd);}
  bool csv=false;
  for(const auto& c:controls) {
    if(c.type==UIA_ButtonControlTypeId && Contains(c.name,L"csv"))csv=true;
    if(c.type==UIA_EditControlTypeId && c.rect.top>window.top+160 &&
       c.rect.left>window.left+(window.right-window.left)/2 &&
       c.rect.right-c.rect.left<200)edits.push_back(c);
  }
  if(!csv){OCP_FILTER_ISSUE=L"csv-button";return false;}
  std::sort(edits.begin(),edits.end(),[](const VisibleControl&a,const VisibleControl&b){
    if(abs(a.rect.top-b.rect.top)>8)return a.rect.top<b.rect.top; return a.rect.left<b.rect.left;
  });
  std::vector<VisibleControl> maps;
  for(size_t i=0;i+1<edits.size();++i){
    if(abs(edits[i].rect.top-edits[i+1].rect.top)<=8){maps={edits[i],edits[i+1]};break;}
  }
  if(maps.size()!=2){OCP_FILTER_ISSUE=L"map-fields:"+std::to_wstring(edits.size());return false;}
  // Select the full source, not a picking-only or pallet-only export. Require
  // readable option state; never invert checkboxes blindly.
  bool complete=false,route=false,all=false;int seenComplete=0,seenRoute=0,seenAll=0;
  auto radio=[](const VisibleControl& c){return c.type==UIA_RadioButtonControlTypeId || c.legacyRole==ROLE_SYSTEM_RADIOBUTTON;};
  auto check=[](const VisibleControl& c){return c.type==UIA_CheckBoxControlTypeId || c.type==UIA_TreeItemControlTypeId || c.legacyRole==ROLE_SYSTEM_CHECKBUTTON;};
  // Older IE pages leave input names blank and expose the label as a sibling.
  // Bind only an exact option label to a matching input immediately to its left.
  auto option=[&](const wchar_t* label,bool isRadio,int* seen){
    for(const auto& c:controls){
      if((isRadio?radio(c):check(c)) && Contains(c.name,label)){++*seen;if(SelectOCPOption(hwnd,c,true))return true;}
    }
    for(const auto& text:controls){
      if(text.name!=label || text.rect.top<window.top+160)continue;
      const VisibleControl* input=nullptr;int nearest=61;
      for(const auto& c:controls){
        if(!(isRadio?radio(c):check(c)))continue;
        int gap=text.rect.left-c.rect.right;
        if(gap>=-4 && gap<nearest && abs((text.rect.top+text.rect.bottom)-(c.rect.top+c.rect.bottom))<=20){input=&c;nearest=gap;}
      }
      if(input){++*seen;if(SelectOCPOption(hwnd,*input,true))return true;}
    }
    return false;
  };
  complete=option(L"completa",true,&seenComplete);route=option(L"rota",true,&seenRoute);all=option(L"todos",false,&seenAll);
  if(!complete || !route || !all){
    const OCPVisual view(hwnd);
    if(!complete)complete=OCPVisualOption(view,controls,L"completa",true) && OCPVisualOption(view,controls,L"abreviada",true,false);
    if(!route)route=OCPVisualOption(view,controls,L"rota",true) && OCPVisualOption(view,controls,L"as",true,false);
    if(!all)all=OCPVisualOption(view,controls,L"todos",false) && OCPVisualOption(view,controls,L"pallets fechados",false) && OCPVisualOption(view,controls,L"picking",false);
  }
  if(!complete || !route || !all){
    OCP_FILTER_ISSUE=L"options:complete="+std::to_wstring(complete?1:0)+L":route="+std::to_wstring(route?1:0)+L":all="+std::to_wstring(all?1:0)+L":found="+std::to_wstring(seenComplete)+L","+std::to_wstring(seenRoute)+L","+std::to_wstring(seenAll);
    for(const auto& c:controls){
      if(c.type==UIA_TextControlTypeId && (Contains(c.name,L"completa")||Contains(c.name,L"rota")||Contains(c.name,L"abreviada")||c.name==L"as"))
        OCP_FILTER_ISSUE+=L":radio-label="+std::to_wstring(Contains(c.name,L"completa")?1:Contains(c.name,L"rota")?2:Contains(c.name,L"abreviada")?3:4)+L","+std::to_wstring(c.rect.left-window.left)+L","+std::to_wstring(c.rect.top-window.top)+L","+std::to_wstring(c.rect.right-c.rect.left)+L","+std::to_wstring(c.rect.bottom-c.rect.top);
    }
    return false;
  }
  bool central=false;
  for(const auto& c:controls){
    if(c.type!=UIA_ComboBoxControlTypeId || c.rect.top<window.top+160)continue;
    if(Contains(Read031120Value(c),L"Central")||Contains(Read031120Value(c),L"central")){central=true;break;}
  }
  if(!central){OCP_FILTER_ISSUE=L"warehouse";return false;}
  OCP_FILTER_ISSUE=L"map-from-readback";
  if (!Fill031120Control(maps[0],values[0])) return false;
  OCP_FILTER_ISSUE=L"map-to-readback";
  return Fill031120Control(maps[1],values[1]);
}

#include "abc_sales.inc"
#include "vales_report.inc"
#include "team_roster_report.inc"

static bool Select031120Mapa(const VisibleControl& control) {
  if (!ClickControl(control) || !Key(VK_HOME) || !Key(VK_HOME,true) ||
      !Key('M') || !Key('M',true) || !Key(VK_RETURN) || !Key(VK_RETURN,true)) return false;
  Sleep(180);
  std::wstring selected = Read031120Value(control);
  std::transform(selected.begin(), selected.end(), selected.begin(), towlower);
  return selected == L"mapa";
}
static thread_local std::wstring REPORT_031120_ISSUE;
static bool Fill031120ByGeometry(HWND hwnd, const std::wstring* values) {
  RECT r = {};
  REPORT_031120_ISSUE = L"geometry-window-rect";
  if (!GetWindowRect(hwnd, &r)) return false;
  const int w = r.right-r.left, h = r.bottom-r.top;
  REPORT_031120_ISSUE = L"geometry-window-size";
  if (w < 700 || h < 500) return false;

  auto px = [&](double x){ return r.left + static_cast<int>(w*x + 0.5); };
  auto py = [&](double y){ return r.top + static_cast<int>(h*y + 0.5); };
  auto control = [&](double x, double y) {
    return VisibleControl{UIA_EditControlTypeId, L"", {px(x)-2,py(y)-2,px(x)+2,py(y)+2}};
  };

  // Coordenadas normalizadas da tela 03.11.20 validada pela operação:
  // Classificação=Mapa; pares Data e Veículo; botão Visualizar.
  REPORT_031120_ISSUE = L"geometry-classification";
  if (!Select031120Mapa(control(0.308,0.358))) return false;
  REPORT_031120_ISSUE = L"geometry-date-from";
  if (!Fill031120Control(control(0.690,0.350),values[0])) return false;
  REPORT_031120_ISSUE = L"geometry-date-to";
  if (!Fill031120Control(control(0.855,0.350),values[1])) return false;
  REPORT_031120_ISSUE = L"geometry-vehicle-from";
  if (!Fill031120Control(control(0.690,0.388),values[2])) return false;
  REPORT_031120_ISSUE = L"geometry-vehicle-to";
  if (!Fill031120Control(control(0.855,0.388),values[3])) return false;
  REPORT_031120_ISSUE = L"geometry-visualize";
  return ClickPoint(px(0.924), py(0.824));
}

static bool Fill031120(HWND hwnd, const std::wstring* values) {
  REPORT_031120_ISSUE = L"controls";
  auto controls = Controls(hwnd);
  // Annual export leaves the result page open. Return to its filter form
  // before trying to fill any fields; otherwise coordinates target the report.
  bool hasVisualize = false;
  const VisibleControl* back = nullptr;
  for (const auto& control : controls) {
    if (control.type == UIA_ButtonControlTypeId && Contains(control.name,L"visualizar")) hasVisualize = true;
    if (control.type == UIA_ButtonControlTypeId && control.name == L"voltar") back = &control;
  }
  if (!hasVisualize && back) {
    if (!ClickControl(*back)) return false;
    Sleep(1400);
    controls = Controls(hwnd);
  }
  std::vector<VisibleControl> edits, combos, visualizes;
  RECT window = {};
  REPORT_031120_ISSUE = L"window-rect";
  if (!GetWindowRect(hwnd, &window)) return false;
  for (const auto& c : controls) {
    if (c.type == UIA_EditControlTypeId) edits.push_back(c);
    if (c.type == UIA_ComboBoxControlTypeId) combos.push_back(c);
    if (c.type == UIA_ButtonControlTypeId && Contains(c.name, L"visualizar")) visualizes.push_back(c);
  }
  std::sort(edits.begin(), edits.end(), [](const VisibleControl& a, const VisibleControl& b) {
    if (abs(a.rect.top-b.rect.top) > 8) return a.rect.top < b.rect.top;
    return a.rect.left < b.rect.left;
  });
  std::vector<std::vector<VisibleControl>> rows;
  for (const auto& e : edits) {
    if (e.rect.top < window.top + 160 || e.rect.left < window.left + (window.right-window.left)/2) continue;
    if (rows.empty() || abs(e.rect.top-rows.back()[0].rect.top) > 8) rows.push_back({e});
    else rows.back().push_back(e);
  }
  std::vector<std::vector<VisibleControl>> pairs;
  for (auto& row : rows) {
    std::sort(row.begin(), row.end(), [](const VisibleControl& a, const VisibleControl& b){return a.rect.left < b.rect.left;});
    if (row.size() >= 2) pairs.push_back({row[0],row[1]});
  }
  if (pairs.size() < 2 || visualizes.empty()) {
    REPORT_031120_ISSUE = L"edit-pairs-" + std::to_wstring(pairs.size()) +
        L"-visualize-" + std::to_wstring(visualizes.size());
    return Fill031120ByGeometry(hwnd, values);
  }
  const auto& date = pairs[0];
  const auto& vehicle = pairs[1];

  const VisibleControl* classification = nullptr;
  for (const auto& cb : combos) {
    if (cb.rect.left < window.left + (window.right-window.left)/2 &&
        cb.rect.top > window.top + 160 && cb.rect.top < date[0].rect.top + 80) {
      classification = &cb; break;
    }
  }
  if (!classification) {
    REPORT_031120_ISSUE = L"classification-combo";
    return Fill031120ByGeometry(hwnd, values);
  }

  const VisibleControl* visualize = nullptr;
  for (const auto& b : visualizes)
    if (!visualize || b.rect.top > visualize->rect.top) visualize = &b;
  if (!visualize) {
    REPORT_031120_ISSUE = L"visualize-button";
    return Fill031120ByGeometry(hwnd, values);
  }

  REPORT_031120_ISSUE = L"classification-readback";
  if (!Select031120Mapa(*classification)) return false;
  REPORT_031120_ISSUE = L"date-from-readback";
  if (!Fill031120Control(date[0], values[0])) return false;
  REPORT_031120_ISSUE = L"date-to-readback";
  if (!Fill031120Control(date[1], values[1])) return false;
  REPORT_031120_ISSUE = L"vehicle-from-readback";
  if (!Fill031120Control(vehicle[0], values[2])) return false;
  REPORT_031120_ISSUE = L"vehicle-to-readback";
  if (!Fill031120Control(vehicle[1], values[3])) return false;
  REPORT_031120_ISSUE = L"visualize-click";
  return ClickControl(*visualize);
}

struct SaveWindows { HWND saveAs = nullptr; HWND download = nullptr; };
static BOOL CALLBACK FindSaveWindow(HWND hwnd, LPARAM raw) {
  if (!IsWindowVisible(hwnd) || ClassName(hwnd) != L"#32770") return TRUE;
  wchar_t title[256] = {};
  GetWindowTextW(hwnd, title, 256);
  std::wstring name(title);
  std::transform(name.begin(), name.end(), name.begin(), towlower);
  SaveWindows* windows = reinterpret_cast<SaveWindows*>(raw);
  if (name.find(L"salvar como") == 0 || name.find(L"save as") == 0)
    windows->saveAs = hwnd;
  else if (name.find(L"download de arquivo") == 0 || name.find(L"file download") == 0)
    windows->download = hwnd;
  return TRUE;
}

// Invoke controls only inside a native Windows dialog. Never search the
// Promax report or Edge page for a generic button named Save.
static std::wstring InvokeDialogSave(HWND hwnd, const std::wstring& target, bool setFilename) {
  IUIAutomation* automation = nullptr;
  IUIAutomationElement* root = nullptr;
  IUIAutomationCondition* condition = nullptr;
  IUIAutomationElementArray* elements = nullptr;
  IUIAutomationElement* filename = nullptr;
  IUIAutomationElement* save = nullptr;
  std::wstring result = L"dialog-controls-missing";
  if (SUCCEEDED(CoCreateInstance(CLSID_CUIAutomation, nullptr, CLSCTX_INPROC_SERVER,
      IID_IUIAutomation, reinterpret_cast<void**>(&automation))) && automation &&
      SUCCEEDED(automation->ElementFromHandle(hwnd, &root)) && root &&
      SUCCEEDED(automation->CreateTrueCondition(&condition)) && condition &&
      SUCCEEDED(root->FindAll(TreeScope_Descendants, condition, &elements)) && elements) {
    int count = 0;
    elements->get_Length(&count);
    for (int i = 0; i < count && i < 1000; ++i) {
      IUIAutomationElement* item = nullptr;
      if (FAILED(elements->GetElement(i, &item)) || !item) continue;
      CONTROLTYPEID type = 0;
      BSTR rawName = nullptr, rawId = nullptr;
      item->get_CurrentControlType(&type);
      item->get_CurrentName(&rawName);
      item->get_CurrentAutomationId(&rawId);
      std::wstring name = rawName ? std::wstring(rawName, SysStringLen(rawName)) : L"";
      std::wstring id = rawId ? std::wstring(rawId, SysStringLen(rawId)) : L"";
      std::transform(name.begin(), name.end(), name.begin(), towlower);
      if (type == UIA_EditControlTypeId && !filename &&
          (id == L"1001" || name.find(L"nome do arquivo") != std::wstring::npos ||
           name.find(L"file name") != std::wstring::npos)) { filename = item; filename->AddRef(); }
      if (type == UIA_ButtonControlTypeId && !save &&
          (name == L"salvar" || name == L"&salvar" || name == L"save" || name == L"&save")) {
        save = item; save->AddRef();
      }
      if (rawName) SysFreeString(rawName);
      if (rawId) SysFreeString(rawId);
      item->Release();
    }
    if (save && (!setFilename || filename)) {
      bool filenameReady = !setFilename;
      if (setFilename) {
        IUIAutomationValuePattern* value = nullptr;
        if (SUCCEEDED(filename->GetCurrentPatternAs(UIA_ValuePatternId,
            IID_IUIAutomationValuePattern, reinterpret_cast<void**>(&value))) && value) {
          BSTR path = SysAllocStringLen(target.c_str(), static_cast<UINT>(target.size()));
          filenameReady = path && SUCCEEDED(value->SetValue(path));
          if (path) SysFreeString(path);
          value->Release();
        }
      }
      if (!filenameReady) result = L"dialog-filename-unavailable";
      else {
        IUIAutomationInvokePattern* invoke = nullptr;
        if (SUCCEEDED(save->GetCurrentPatternAs(UIA_InvokePatternId,
            IID_IUIAutomationInvokePattern, reinterpret_cast<void**>(&invoke))) && invoke) {
          result = SUCCEEDED(invoke->Invoke()) ? L"ok" : L"dialog-save-invoke-failed";
          invoke->Release();
        } else result = L"dialog-save-invoke-unavailable";
      }
    }
  }
  if (filename) filename->Release();
  if (save) save->Release();
  if (elements) elements->Release();
  if (condition) condition->Release();
  if (root) root->Release();
  if (automation) automation->Release();
  return result;
}

// IE mode displays its download confirmation as an Edge notification bar.
// Require the Open, Save and Cancel controls together in the bottom portion
// of the report window, so the report toolbar's Save can never match.
static bool InvokeDownloadBarSave(HWND hwnd) {
  RECT wr = {};
  if (!GetWindowRect(hwnd, &wr)) return false;
  bool open = false, cancel = false;
  const VisibleControl* save = nullptr;
  RECT openRect = {}, cancelRect = {};
  const auto controls = Controls(hwnd);
  for (const auto& item : controls) {
    if (item.type != UIA_ButtonControlTypeId) continue;
    const RECT& r = item.rect;
    if (r.top < wr.top + (wr.bottom-wr.top)*7/10 ||
        r.bottom > wr.bottom + 8 || r.left < wr.left || r.right > wr.right + 8)
      continue;
    std::wstring name = item.name;
    name.erase(std::remove(name.begin(), name.end(), L'&'), name.end());
    if (name == L"abrir" || name == L"open") { open = true; openRect = r; }
    else if (name == L"cancelar" || name == L"cancel") { cancel = true; cancelRect = r; }
    else if (name == L"salvar" || name == L"save") save = &item;
  }
  if (open && cancel && save && ClickControl(*save)) return true;
  if (open && cancel && !save &&
      cancelRect.left > openRect.right + 35 &&
      cancelRect.left < openRect.right + 240 &&
      openRect.top <= cancelRect.bottom && cancelRect.top <= openRect.bottom) {
    const int x = (openRect.right + cancelRect.left) / 2;
    const int y = (openRect.top + openRect.bottom) / 2;
    return ClickPoint(x, y);
  }
  return false;
}

static BOOL CALLBACK FindReportForDownload(HWND hwnd, LPARAM raw) {
  if (!IsWindowVisible(hwnd)) return TRUE;
  const std::wstring windowClass = ClassName(hwnd);
  if (windowClass != L"Chrome_WidgetWin_1" && windowClass != L"IEFrame") return TRUE;
  wchar_t title[512] = {};
  GetWindowTextW(hwnd, title, 512);
  std::wstring name(title);
  std::transform(name.begin(), name.end(), name.begin(), towlower);
  if ((name.find(L"movimenta") != std::wstring::npos && name.find(L"estoque") != std::wstring::npos) ||
      name.find(L"conciliação da contagem") != std::wstring::npos ||
      name.find(L"conciliacao da contagem") != std::wstring::npos ||
      name.find(L"02.11.01") != std::wstring::npos ||
      Has021101PromaxDocument(hwnd) ||
      name.find(L"planilha de acompanhamento") != std::wstring::npos ||
      name.find(L"03.11.20") != std::wstring::npos ||
      name.find(L"ocp carregamento") != std::wstring::npos ||
      name.find(L"03.02.36.01") != std::wstring::npos ||
      name.find(L"resumo f") != std::wstring::npos)
    reinterpret_cast<std::vector<HWND>*>(raw)->push_back(hwnd);
  return TRUE;
}

static bool ClickPdfViewerSave(HWND hwnd) {
  if(!IsWindow(hwnd)||!IsWindowVisible(hwnd)||ClassName(hwnd)!=L"Chrome_WidgetWin_1")return false;
  wchar_t rawTitle[512]={};GetWindowTextW(hwnd,rawTitle,512);
  std::wstring title(rawTitle);
  std::transform(title.begin(),title.end(),title.begin(),towlower);
  const bool pdfTitle=title.find(L".pdf")!=std::wstring::npos;
  const auto controls=Controls(hwnd);
  for(const auto& control:controls) {
    if(control.type!=UIA_ButtonControlTypeId)continue;
    std::wstring name=control.name;
    std::transform(name.begin(),name.end(),name.begin(),towlower);
    name.erase(std::remove(name.begin(),name.end(),L'&'),name.end());
    const bool saveCopy=name.find(L"save a copy")!=std::wstring::npos||
        name.find(L"salvar uma copia")!=std::wstring::npos||
        name.find(L"salvar uma cópia")!=std::wstring::npos;
    const bool downloadButton=pdfTitle&&
        (name==L"download"||name==L"baixar"||
         name.find(L"download ")==0||name.find(L"baixar ")==0);
    if(!saveCopy&&!downloadButton)continue;
    if(!FocusWindow(hwnd))continue;
    if(ClickPoint((control.rect.left+control.rect.right)/2,
        (control.rect.top+control.rect.bottom)/2))return true;
  }
  return false;
}

static std::wstring SaveDialog(const std::wstring& target) {
  bool downloadAccepted = false;
  bool pdfViewerSaveRequested = false;
  for (int i = 0; i < 40; ++i) {
    SaveWindows windows;
    EnumWindows(FindSaveWindow, reinterpret_cast<LPARAM>(&windows));
    if (windows.saveAs) {
      const std::wstring result = InvokeDialogSave(windows.saveAs, target, true);
      return result == L"ok" ? L"save-as-confirmed" : result;
    }
    std::vector<HWND> reports;
    EnumWindows(FindReportForDownload, reinterpret_cast<LPARAM>(&reports));
    for (HWND report : reports)
      if (InvokeDownloadBarSave(report)) return L"download-bar-confirmed";
    if(windows.download&&!downloadAccepted) {
      const std::wstring result=InvokeDialogSave(windows.download,target,false);
      if(result!=L"ok")return result;
      downloadAccepted=true;
    }
    // In some Promax configurations the PDF button opens Edge's inline PDF
    // viewer instead of the IE-mode download bar. Use only its explicit
    // "Save a copy"/Download toolbar control, never a generic page Save button.
    if(!pdfViewerSaveRequested) {
      std::vector<HWND> browserWindows;
      EnumWindows([](HWND hwnd,LPARAM raw)->BOOL {
        reinterpret_cast<std::vector<HWND>*>(raw)->push_back(hwnd);
        return TRUE;
      },reinterpret_cast<LPARAM>(&browserWindows));
      for(HWND browser:browserWindows) {
        if(ClickPdfViewerSave(browser)) {
          pdfViewerSaveRequested=true;
          break;
        }
      }
    }
    Sleep(250);
  }
  if(downloadAccepted)return L"download-accepted-no-save-as";
  if(pdfViewerSaveRequested)return L"pdf-viewer-save-triggered";
  return L"save-dialog-not-found";
}

static napi_value Act(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value argv[2] = {};
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  std::wstring stage, values[6];
  bool valid = argc == 2 && ReadString(env, argv[0], "stage", &stage);
  std::wstring savePath;
  if (valid && stage == L"save")
    valid = ReadString(env, argv[1], "path", &savePath, 1024) &&
        !savePath.empty() && savePath.find(L"..") == std::wstring::npos;
  if (valid && stage == L"filters") {
    const char* names[] = {"dateFrom","dateTo","warehouse","deposit","operationFrom","operationTo"};
    for (int i = 0; i < 6; ++i) valid = ReadString(env, argv[1], names[i], &values[i]) && valid;
  }
  if (valid && stage == L"filters031120") {
    const char* names[] = {"dateFrom","dateTo","vehicleFrom","vehicleTo"};
    for (int i = 0; i < 4; ++i) valid = ReadString(env, argv[1], names[i], &values[i]) && valid;
  }
  if (valid && stage == L"filters03023601") {
    valid = ReadString(env,argv[1],"mapFrom",&values[0]) && ReadString(env,argv[1],"mapTo",&values[1]);
  }
  if (valid && stage == L"filters021101") {
    const char* names[] = {"warehouse","depositFrom","depositTo","areaFrom","areaTo","countId"};
    for (int i = 0; i < 6; ++i) valid = ReadString(env, argv[1], names[i], &values[i], 12) && valid;
  }
  if(valid && stage==L"filters030519")valid=ReadString(env,argv[1],"dateFrom",&values[0])&&ReadString(env,argv[1],"dateTo",&values[1]);
  if (valid && stage == L"filters030526") {
    const char* names[] = {"dateFrom","dateTo","caixaFrom","caixaTo","valeFrom","valeTo"};
    for (int i = 0; i < 6; ++i) valid = ReadString(env, argv[1], names[i], &values[i], 20) && valid;
  }
  if (valid && stage == L"filters031129") {
    const char* names[] = {"dateFrom","dateTo"};
    for (int i = 0; i < 2; ++i) valid = ReadString(env, argv[1], names[i], &values[i], 20) && valid;
  }
  std::wstring result = L"invalid-parameters";
  if (valid) {
    std::thread worker([&]() {
      const HRESULT initialized = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
      if (FAILED(initialized)) { result = L"com-unavailable"; return; }
      SetProcessDPIAware();
      const bool countStage = stage==L"filters021101" || stage==L"csv021101" ||
          stage==L"pdf021101" || stage==L"close021101";
      const bool ocpStage=stage==L"shortcut021101"||stage==L"shortcut030519"||stage==L"filters030519"||stage==L"csv030519"||stage==L"shortcut03023601"||stage==L"filters03023601"||stage==L"csv03023601"||stage==L"shortcut030526"||stage==L"filters030526"||stage==L"csv030526"||stage==L"pdf030526"||stage==L"shortcut031129"||stage==L"filters031129"||stage==L"csv031129"||countStage;
      if(ocpStage){MSG message={};PeekMessageW(&message,nullptr,0,0,PM_NOREMOVE);}
      if (stage == L"save") {
        result = SaveDialog(savePath);
        CoUninitialize();
        return;
      }
      const bool shortcutStage = stage == L"shortcut" || stage == L"shortcut031120" ||
          stage == L"shortcut031129" || stage == L"shortcut03023601" || stage == L"shortcut030519" || stage == L"shortcut021101" || stage == L"shortcut030526";
      TargetWindow target = { nullptr, shortcutStage, -1 };
      if (countStage) {
        // The active Promax tab can retain a generic Edge/PromaxWeb title in
        // IE mode even after the report shortcut has opened. For the filter
        // stage, accept the active Promax window as a candidate and let
        // Fill021101 prove the complete filter set before entering any value.
        // CSV/PDF stages still require an identified report window.
        target.hwnd = WaitFor021101Window(
            stage==L"filters021101" ? 60 : 10,
            stage==L"filters021101" ? false : true);
      } else if(stage==L"filters030519"||stage==L"csv030519"||stage==L"generate030519"||stage==L"close030519"){
        HWND report=nullptr;EnumWindows(FindABCSalesWindow,reinterpret_cast<LPARAM>(&report));target.hwnd=report;
      } else if (stage == L"filters030526" || stage == L"csv030526" || stage == L"pdf030526") {
        HWND report=nullptr; EnumWindows(FindValesWindow,reinterpret_cast<LPARAM>(&report)); target.hwnd=report;
      } else if (stage == L"filters03023601" || stage == L"csv03023601" || stage==L"close03023601") {
        HWND report=nullptr; EnumWindows(FindOCPWindow,reinterpret_cast<LPARAM>(&report)); target.hwnd=report;
      } else if (stage == L"filters031120" || stage == L"csv031120") {
        HWND report031120 = nullptr;
        EnumWindows(Find031120Window, reinterpret_cast<LPARAM>(&report031120));
        target.hwnd = report031120;
      } else if (stage == L"filters031129" || stage == L"csv031129") {
        HWND teamRoster = nullptr;
        EnumWindows(FindTeamRosterWindow, reinterpret_cast<LPARAM>(&teamRoster));
        target.hwnd = teamRoster;
      } else {
        EnumWindows(FindTarget, reinterpret_cast<LPARAM>(&target));
      }
      // Do not fall through to another Edge window when the selected
      // operator-facing Promax frame is disabled; fail closed instead.
      RECT r = {};
      if (!target.hwnd || !GetWindowRect(target.hwnd, &r)) result = L"window-not-found";
      else {
        if(stage==L"close021101"){result=L"close-disabled";}
        else if(stage==L"close030519"||stage==L"close03023601"){PostMessageW(target.hwnd,WM_CLOSE,0,0);result=L"ok";}
        else if (shortcutStage && !IsWindowEnabled(target.hwnd)) {
          result = L"shortcut-window-disabled";
        }
        else if (!FocusWindow(target.hwnd)) {
          result=L"window-not-foreground";
          if(ocpStage){
            const HWND activePopup=GetLastActivePopup(target.hwnd);
            const std::wstring popupClass=activePopup&&activePopup!=target.hwnd?ClassName(activePopup):L"none";
            result+=L":exists="+std::to_wstring(IsWindow(target.hwnd)?1:0)+
              L":visible="+std::to_wstring(IsWindowVisible(target.hwnd)?1:0)+
              L":minimized="+std::to_wstring(IsIconic(target.hwnd)?1:0)+
              L":foreground="+std::to_wstring(HasForeground(target.hwnd)?1:0)+
              L":enabled="+std::to_wstring(IsWindowEnabled(target.hwnd)?1:0)+
              L":popup="+std::to_wstring(activePopup!=target.hwnd?1:0)+
              L":popup_visible="+std::to_wstring(activePopup&&IsWindowVisible(activePopup)?1:0)+
              L":popup_enabled="+std::to_wstring(activePopup&&IsWindowEnabled(activePopup)?1:0)+
              L":popup_class="+popupClass;
          }
        }
        else if (shortcutStage) {
          result = L"shortcut-controls-not-found";
          const std::wstring reportCode = stage == L"shortcut030519" ? L"03.05.19" :
              stage == L"shortcut03023601" ? L"03.02.36.01" :
              stage == L"shortcut030526" ? L"03.05.26" :
              stage == L"shortcut031120" ? L"03.11.20" :
              stage == L"shortcut031129" ? L"03.11.29" :
              stage == L"shortcut021101" ? L"02.11.01" : L"02.05.01";
          // FindTarget already scores the live operator-facing Promax frame.
          // Do not cycle through every background Edge window if its shortcut
          // controls are missing; that behavior repeatedly steals foreground.
          std::vector<HWND> orderedCandidates;
          if (target.hwnd) orderedCandidates.push_back(target.hwnd);
          for (HWND candidate : orderedCandidates) {
            if (!FocusWindow(candidate) || !ActivatePromaxTab(candidate)) continue;
            Sleep(350);
            if (!FocusWindow(candidate)) continue;
            // The Promax home shortcut can appear asynchronously after the IE-mode tab activates.
            // Retry discovery for the 02.05.01 route only; other reports keep their existing timing.
            const int shortcutControlAttempts = (stage == L"shortcut" || stage == L"shortcut021101" || stage == L"shortcut03023601" || stage == L"shortcut030519" || stage == L"shortcut030526" || stage == L"shortcut031129") ? 12 : 1;
            bool shortcutOpened = false;
            for (int attempt = 0; attempt < shortcutControlAttempts; ++attempt) {
              const ShortcutControls controls = FindShortcutControls(candidate);
              if (controls.found) {
                std::wstring shortcutIssue;
                shortcutOpened = EnterShortcut(candidate, controls, reportCode, &shortcutIssue);
                if (!shortcutOpened) result = L"shortcut-" + shortcutIssue;
                break;
              }
              result = L"shortcut-controls-not-found:f=" +
                  std::to_wstring(controls.fieldCount) + L":b=" +
                  std::to_wstring(controls.buttonCount) + L":m=" +
                  std::to_wstring(controls.matchCount) + L":p=" +
                  std::to_wstring(controls.pointProbeCount) + L":h=" +
                  std::to_wstring(controls.pointButtonHits) + L":u=" +
                  std::to_wstring(controls.pointUniqueButtons);
              if (attempt + 1 < shortcutControlAttempts) Sleep(350);
            }
            if (!shortcutOpened) continue;
            result = L"shortcut-no-report-window";
            const int waitAttempts = stage == L"shortcut021101" ? 45 : 30;
            for (int i = 0; i < waitAttempts; ++i) {
              Sleep(200);
              if(stage==L"shortcut030519"){
                HWND report=nullptr;EnumWindows(FindABCSalesWindow,reinterpret_cast<LPARAM>(&report));if(report){result=L"ok";break;}
              } else if (stage == L"shortcut03023601") {
                HWND report=nullptr; EnumWindows(FindOCPWindow,reinterpret_cast<LPARAM>(&report));
                if(report){result=L"ok";break;}
              } else if (stage == L"shortcut030526") {
                HWND report=nullptr; EnumWindows(FindValesWindow,reinterpret_cast<LPARAM>(&report));
                if (report) { result=L"ok"; break; }
              } else if (stage == L"shortcut031120") {
                HWND report031120 = nullptr;
                EnumWindows(Find031120Window, reinterpret_cast<LPARAM>(&report031120));
                if (report031120) { result = L"ok"; break; }
              } else if (stage == L"shortcut031129") {
                HWND teamRoster = nullptr;
                EnumWindows(FindTeamRosterWindow, reinterpret_cast<LPARAM>(&teamRoster));
                if (teamRoster) { result = L"ok"; break; }
              } else if (stage == L"shortcut021101") {
                // One bounded wait with a title/document-only probe. Avoid
                // nested full window enumerations while the IE report opens.
                // The shortcut can leave Edge on a generic PromaxWeb frame
                // while the report form is still hydrating. Accept only the
                // active authenticated Promax surface here; filters021101
                // immediately runs Fill021101, which must prove the unique
                // warehouse/deposit/area/count controls and read back values
                // before any filter is entered.
                HWND report = WaitFor021101Window(120, false);
                if (report) {
                  result = L"ok";
                } else {
                  result = L"shortcut-no-report-window:visible=" +
                      std::to_wstring(IsWindowVisible(candidate) ? 1 : 0) +
                      L":minimized=" + std::to_wstring(IsIconic(candidate) ? 1 : 0) +
                      L":enabled=" + std::to_wstring(IsWindowEnabled(candidate) ? 1 : 0) +
                      L":foreground=" + std::to_wstring(HasForeground(candidate) ? 1 : 0);
                }
                break;
              } else {
                TargetWindow report = { nullptr, false, -1 };
                EnumWindows(FindTarget, reinterpret_cast<LPARAM>(&report));
                if (report.hwnd) { result = L"ok"; break; }
              }
            }
            if (result == L"shortcut-no-report-window") {
              result += L":visible=" + std::to_wstring(IsWindowVisible(target.hwnd) ? 1 : 0) +
                  L":minimized=" + std::to_wstring(IsIconic(target.hwnd) ? 1 : 0) +
                  L":enabled=" + std::to_wstring(IsWindowEnabled(target.hwnd) ? 1 : 0) +
                  L":foreground=" + std::to_wstring(HasForeground(target.hwnd) ? 1 : 0);
            }
            break;
          }
        } else if (stage == L"filters") {
          result = FillReport(target.hwnd, values) ? L"ok" : L"filter-controls-not-found";
        } else if (stage == L"filters031120") {
          result = Fill031120(target.hwnd, values) ? L"ok" :
              L"031120-filter-controls-not-found:" + REPORT_031120_ISSUE;
        } else if (stage == L"filters03023601") {
          result=FillOCP(target.hwnd,values)?L"ok":L"03023601-filter-controls-not-found:"+OCP_FILTER_ISSUE;
        } else if (stage == L"filters021101") {
          // Re-resolve the report after focus and allow the IE-mode document
          // time to settle. Never fall back to the pre-focus HWND: Edge can
          // switch tabs while the page is navigating, leaving that handle
          // alive but with an empty accessibility tree.
          // Do not reject a live Promax page just because its title/labels
          // have not finished hydrating. The next call, Fill021101, performs
          // the strict structural check (unique warehouse, deposit and area
          // pairs, count row, checkbox states) before typing or clicking.
          HWND refreshed = WaitFor021101Window(40, false);
          if (!refreshed) {
            result = L"JANELA_021101_NAO_ENCONTRADA:promax-surface-not-found-after-shortcut";
          } else {
            target.hwnd = refreshed;
            HWND confirmed = WaitFor021101Window(10, false);
            if (!confirmed || confirmed != target.hwnd || !HasPromaxDocumentSurface(target.hwnd)) {
              result = L"JANELA_021101_NAO_ENCONTRADA:promax-surface-changed-after-shortcut";
            } else {
              result = Fill021101(target.hwnd, values) ? L"ok" :
                  L"021101-filter-controls-not-found:" + COUNT021101_ISSUE;
            }
          }
        } else if(stage==L"generate030519"){
          result=GenerateABCSales(target.hwnd)?L"ok":L"030519-generate-button-not-found";
        } else if(stage==L"filters030519"){
          result=FillABCSales(target.hwnd,values)?L"ok":L"030519-filter-controls-not-found:"+ABC_SALES_ISSUE;
        } else if(stage==L"filters030526"){
          result=FillVales(target.hwnd,values)?L"ok":L"030526-filter-controls-not-found:"+VALES_REPORT_ISSUE;
        } else if(stage==L"filters031129"){
          result=FillTeamRoster(target.hwnd,values)?L"ok":L"031129-filter-controls-not-found:"+TEAM_ROSTER_ISSUE;
        } else if(stage==L"csv030526"){
          result=ClickNamedButton(target.hwnd,L"csv",false,true)?L"ok":L"030526-csv-not-found";
        } else if(stage==L"pdf030526"){
          result=ClickNamedButton(target.hwnd,L"pdf",false,true)?L"ok":L"030526-pdf-not-found";
        } else if (stage == L"csv030519" || stage == L"csv" || stage == L"csv031120" || stage == L"csv031129" || stage == L"csv03023601" || stage == L"csv021101") {
          result = ClickNamedButton(target.hwnd, L"csv", false, true) ? L"ok" : L"csv-not-found";
        } else if (stage == L"pdf021101") {
          result = ClickNamedButton(target.hwnd, L"pdf", false, true) ? L"ok" : L"pdf-not-found";
        } else result = L"unknown-stage";
      }
      CoUninitialize();
    });
    worker.join();
  }
  napi_value out;
  napi_create_string_utf16(env, reinterpret_cast<const char16_t*>(result.c_str()), result.size(), &out);
  return out;
}

static napi_value IdleMilliseconds(napi_env env, napi_callback_info info) {
  LASTINPUTINFO last = { sizeof(LASTINPUTINFO), 0 };
  napi_value value;
  if (!GetLastInputInfo(&last)) {
    napi_get_null(env, &value);
  } else {
    const DWORD elapsed = GetTickCount() - last.dwTime;
    napi_create_double(env, static_cast<double>(elapsed), &value);
  }
  return value;
}

static napi_value DesktopUnlocked(napi_env env, napi_callback_info info) {
  HDESK desktop = OpenInputDesktop(0, FALSE, DESKTOP_READOBJECTS);
  bool unlocked = false;
  if (desktop) {
    wchar_t name[128] = {};
    DWORD required = 0;
    unlocked = GetUserObjectInformationW(desktop, UOI_NAME, name, sizeof(name), &required) &&
        _wcsicmp(name, L"Default") == 0;
    CloseDesktop(desktop);
  }
  napi_value value;
  napi_get_boolean(env, unlocked, &value);
  return value;
}

static napi_value Init(napi_env env, napi_value exports) {
  napi_value probe;
  napi_create_function(env, "probe", NAPI_AUTO_LENGTH, Probe, nullptr, &probe);
  napi_set_named_property(env, exports, "probe", probe);
  napi_value act;
  napi_create_function(env, "act", NAPI_AUTO_LENGTH, Act, nullptr, &act);
  napi_set_named_property(env, exports, "act", act);
  napi_value idle;
  napi_create_function(env, "idleMilliseconds", NAPI_AUTO_LENGTH, IdleMilliseconds, nullptr, &idle);
  napi_set_named_property(env, exports, "idleMilliseconds", idle);
  napi_value unlocked;
  napi_create_function(env, "desktopUnlocked", NAPI_AUTO_LENGTH, DesktopUnlocked, nullptr, &unlocked);
  napi_set_named_property(env, exports, "desktopUnlocked", unlocked);
  return exports;
}
NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
