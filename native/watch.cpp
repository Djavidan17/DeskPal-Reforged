// deskpal-watch: looks at the Claude desktop app's window through Windows UI Automation (the
// interface screen readers use) and reports only whether a Stop or an approval button, or a
// "working" badge (a project thread at work in the cloud), is showing.
//   deskpal-watch watch "Stop response;..." "Allow once;..." ["Working;..."]   prints one JSON line per change
//   deskpal-watch names                                        lists the button and badge names it can see
//   deskpal-watch focus <hwnd>                                 brings a window to the front
#include <windows.h>
#include <uiautomation.h>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>
#include <algorithm>

static bool elevated(DWORD pid) {
  HANDLE p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid), t = nullptr; if (!p) return true;
  bool r = true;
  if (OpenProcessToken(p, TOKEN_QUERY, &t)) { TOKEN_ELEVATION e{}; DWORD n; r = GetTokenInformation(t, TokenElevation, &e, sizeof e, &n) && e.TokenIsElevated; CloseHandle(t); }
  else r = GetLastError() == ERROR_ACCESS_DENIED;
  CloseHandle(p); return r;
}
static bool isClaude(HWND h) {
  wchar_t cls[64] = L"", path[1024]; DWORD pid = 0, n = 1024;
  if (!IsWindowVisible(h) || !GetClassNameW(h, cls, 64) || wcsncmp(cls, L"Chrome_WidgetWin_", 17) || GetWindowTextLengthW(h) == 0) return false;
  GetWindowThreadProcessId(h, &pid);
  HANDLE p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid); if (!p) return false;
  bool ok = false;
  if (QueryFullProcessImageNameW(p, 0, path, &n)) { const wchar_t *b = wcsrchr(path, L'\\'); ok = !lstrcmpiW(b ? b + 1 : path, L"claude.exe"); }
  CloseHandle(p); return ok;
}
static BOOL CALLBACK each(HWND h, LPARAM l) { if (isClaude(h)) ((std::vector<HWND> *)l)->push_back(h); return TRUE; }

// Any element of the given control type (0: any type) whose name is one of list (";"-separated).
static IUIAutomationCondition *named(IUIAutomation *ui, const wchar_t *list, long ctype) {
  IUIAutomationCondition *names = nullptr, *type = nullptr, *both = nullptr; std::wstring s = list; size_t i = 0;
  while (i <= s.size()) {
    size_t j = s.find(L';', i); if (j == std::wstring::npos) j = s.size();
    if (j > i) {
      VARIANT v; v.vt = VT_BSTR; v.bstrVal = SysAllocString(s.substr(i, j - i).c_str()); IUIAutomationCondition *c = nullptr, *o = nullptr;
      ui->CreatePropertyConditionEx(UIA_NamePropertyId, v, PropertyConditionFlags_IgnoreCase, &c); VariantClear(&v);
      if (names && c) { ui->CreateOrCondition(names, c, &o); names->Release(); c->Release(); names = o; } else if (c) names = c;
    }
    i = j + 1;
  }
  if (!ctype || !names) return names;
  VARIANT t; t.vt = VT_I4; t.lVal = ctype; ui->CreatePropertyCondition(UIA_ControlTypePropertyId, t, &type);
  if (type) ui->CreateAndCondition(type, names, &both);
  if (type) type->Release();
  names->Release();
  return both;
}
// The same, limited to what is on screen: the app keeps hidden copies of some controls and status
// words around. A minimized window has nothing on screen, so it is searched without this.
static IUIAutomationCondition *onScreen(IUIAutomation *ui, IUIAutomationCondition *c) {
  IUIAutomationCondition *shown = nullptr, *both = nullptr; VARIANT f; f.vt = VT_BOOL; f.boolVal = VARIANT_FALSE;
  if (!c || FAILED(ui->CreatePropertyCondition(UIA_IsOffscreenPropertyId, f, &shown)) || !shown) return c;
  ui->CreateAndCondition(c, shown, &both); shown->Release(); return both ? both : c;
}
static bool has(IUIAutomationElement *root, IUIAutomationCondition *c) {
  IUIAutomationElement *e = nullptr; if (!c || FAILED(root->FindFirst(TreeScope_Descendants, c, &e)) || !e) return false;
  e->Release(); return true;
}
// For setting up desktop-labels.json: the names of buttons and small status elements (badges,
// spinners, one- to three-word labels) in the Claude windows. Longer text is left out, so chat
// messages are not printed.
static int listNames(IUIAutomation *ui) {
  SetConsoleOutputCP(CP_UTF8); std::vector<HWND> w; EnumWindows(each, (LPARAM)&w);
  if (w.empty()) { printf("No Claude window found. Open the Claude app and try again.\n"); return 1; }
  IUIAutomationCondition *all = nullptr; ui->CreateTrueCondition(&all);
  for (HWND h : w) {
    IUIAutomationElement *root = nullptr; IUIAutomationElementArray *a = nullptr; int n = 0;
    if (FAILED(ui->ElementFromHandle(h, &root)) || !root) continue;
    if (SUCCEEDED(root->FindAll(TreeScope_Descendants, all, &a)) && a) {
      a->get_Length(&n);
      for (int i = 0; i < n; i++) {
        IUIAutomationElement *e = nullptr; if (FAILED(a->GetElement(i, &e)) || !e) continue;
        CONTROLTYPEID t = 0; BSTR nm = nullptr, st = nullptr; BOOL off = FALSE; e->get_CurrentControlType(&t); e->get_CurrentName(&nm); e->get_CurrentItemStatus(&st); e->get_CurrentIsOffscreen(&off);
        size_t len = nm ? wcslen(nm) : 0; int words = 0; for (size_t c = 0; c < len; c++) if (!iswspace(nm[c]) && (!c || iswspace(nm[c - 1]))) words++;
        const char *kind = t == UIA_ButtonControlTypeId ? "button" : t == UIA_ProgressBarControlTypeId ? "progress" : t == UIA_ImageControlTypeId ? "image" : t == UIA_StatusBarControlTypeId ? "status"
          : (st && *st) ? "item" : (t == UIA_TextControlTypeId && words <= 3 && len <= 30) ? "text" : nullptr;
        if (kind && (len || (st && *st)) && len <= 40) {
          char u[256] = "", v[256] = ""; if (nm) WideCharToMultiByte(CP_UTF8, 0, nm, -1, u, sizeof u, 0, 0); if (st) WideCharToMultiByte(CP_UTF8, 0, st, -1, v, sizeof v, 0, 0);
          printf("%-8s %s%s%s%s\n", kind, u, *v ? "  [status: " : "", *v ? (strcat(v, "]"), v) : "", off ? "  (hidden)" : "");
        }
        SysFreeString(nm); SysFreeString(st); e->Release();
      }
      a->Release();
    }
    root->Release();
  }
  all->Release(); return 0;
}
static DWORD WINAPI parentGone(LPVOID) { char b[64]; DWORD n; while (ReadFile(GetStdHandle(STD_INPUT_HANDLE), b, sizeof b, &n, 0) && n) {} ExitProcess(0); }

int wmain(int argc, wchar_t **argv) {
  if (argc >= 3 && !wcscmp(argv[1], L"short")) { // 8.3 path without spaces, for the status line command
    wchar_t b[1024]; if (!GetShortPathNameW(argv[2], b, 1024)) return 1;
    char u[4096]; WideCharToMultiByte(CP_UTF8, 0, b, -1, u, sizeof u, 0, 0); printf("%s", u); return 0;
  }
  if (argc >= 3 && !wcscmp(argv[1], L"focus")) {
    HWND h = (HWND)(ULONG_PTR)_wcstoui64(argv[2], nullptr, 10); bool any = !wcscmp(argv[2], L"any"); if (!any && !IsWindow(h)) return 1;
    if (!any && IsIconic(h)) ShowWindowAsync(h, SW_RESTORE);
    // Windows only lets the process with the latest input move the focus; a neutral key press qualifies.
    INPUT k[2] = {}; k[0].type = k[1].type = INPUT_KEYBOARD; k[0].ki.wVk = k[1].ki.wVk = 0xE8; k[1].ki.dwFlags = KEYEVENTF_KEYUP; SendInput(2, k, sizeof(INPUT));
    if (any) AllowSetForegroundWindow(ASFW_ANY); else SetForegroundWindow(h); // "any": let the browser raise its own window
    return 0;
  }
  bool names = argc >= 2 && !wcscmp(argv[1], L"names");
  if (!names && (argc < 4 || wcscmp(argv[1], L"watch"))) { fprintf(stderr, "usage: watch <stop names> <ask names> [<working names>] | names | focus <hwnd>\n"); return 2; }
  CoInitializeEx(nullptr, COINIT_MULTITHREADED); IUIAutomation *ui = nullptr;
  if (FAILED(CoCreateInstance(__uuidof(CUIAutomation), nullptr, CLSCTX_INPROC_SERVER, __uuidof(IUIAutomation), (void **)&ui))) { printf("{\"error\":\"uia\"}\n"); return 3; }
  if (names) return listNames(ui);
  CreateThread(0, 0, parentGone, 0, 0, 0);
  IUIAutomationCondition *stop = named(ui, argv[2], UIA_ButtonControlTypeId), *ask = named(ui, argv[3], UIA_ButtonControlTypeId);
  IUIAutomationCondition *work = argc >= 5 && *argv[4] ? named(ui, argv[4], 0) : nullptr;
  if (!stop || !ask) { printf("{\"error\":\"uia\"}\n"); return 3; }
  IUIAutomationCondition *stopV = onScreen(ui, stop), *askV = onScreen(ui, ask), *workV = onScreen(ui, work);
  std::string last; DWORD beat = 0; bool meUp = elevated(GetCurrentProcessId());
  for (;;) {
    DWORD t0 = GetTickCount(); std::vector<HWND> w; EnumWindows(each, (LPARAM)&w);
    const char *st = "idle"; HWND at = w.empty() ? 0 : w[0]; bool blocked = false, cloud = false;
    for (HWND h : w) {
      DWORD pid; GetWindowThreadProcessId(h, &pid); if (!meUp && elevated(pid)) { blocked = true; continue; }
      IUIAutomationElement *root = nullptr; if (FAILED(ui->ElementFromHandle(h, &root)) || !root) continue;
      bool all = IsIconic(h);
      if (has(root, all ? ask : askV)) { st = "attention"; at = h; cloud = false; }
      else if (has(root, all ? work : workV)) { st = "busy"; at = h; cloud = true; } // a project thread (its Stop button shows too)
      else if (!cloud && has(root, all ? stop : stopV)) { st = "busy"; at = h; }
      root->Release(); if (!strcmp(st, "attention")) break;
    }
    char b[220]; snprintf(b, sizeof b, "{\"present\":%s,\"state\":\"%s\",\"cloud\":%s,\"blocked\":%s,\"hwnd\":%llu}", w.empty() ? "false" : "true", st, cloud ? "true" : "false", blocked ? "true" : "false", (unsigned long long)(ULONG_PTR)at);
    if (last != b || GetTickCount() - beat > 10000) { printf("%s\n", b); fflush(stdout); last = b; beat = GetTickCount(); }
    DWORD took = GetTickCount() - t0; Sleep(w.empty() ? 3000 : std::max<DWORD>(900, std::min<DWORD>(5000, took * 12))); // stay under ~8% of one core
  }
}
