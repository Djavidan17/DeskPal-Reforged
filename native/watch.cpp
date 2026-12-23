// deskpal-watch: looks at the Claude desktop app's window through Windows UI Automation (the
// interface screen readers use) and reports only whether a Stop or an approval button is showing.
//   deskpal-watch watch "Stop response;..." "Allow once;..."   prints one JSON line per change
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

static IUIAutomationCondition *anyButton(IUIAutomation *ui, const wchar_t *list) {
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
  VARIANT t; t.vt = VT_I4; t.lVal = UIA_ButtonControlTypeId; ui->CreatePropertyCondition(UIA_ControlTypePropertyId, t, &type);
  if (names && type) ui->CreateAndCondition(type, names, &both);
  return both;
}
static bool has(IUIAutomationElement *root, IUIAutomationCondition *c) {
  IUIAutomationElement *e = nullptr; if (!c || FAILED(root->FindFirst(TreeScope_Descendants, c, &e)) || !e) return false;
  e->Release(); return true;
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
  if (argc < 4 || wcscmp(argv[1], L"watch")) { fprintf(stderr, "usage: watch <stop names> <ask names> | focus <hwnd>\n"); return 2; }
  CreateThread(0, 0, parentGone, 0, 0, 0);
  CoInitializeEx(nullptr, COINIT_MULTITHREADED); IUIAutomation *ui = nullptr;
  if (FAILED(CoCreateInstance(__uuidof(CUIAutomation), nullptr, CLSCTX_INPROC_SERVER, __uuidof(IUIAutomation), (void **)&ui))) { printf("{\"error\":\"uia\"}\n"); return 3; }
  IUIAutomationCondition *stop = anyButton(ui, argv[2]), *ask = anyButton(ui, argv[3]);
  if (!stop || !ask) { printf("{\"error\":\"uia\"}\n"); return 3; }
  std::string last; DWORD beat = 0; bool meUp = elevated(GetCurrentProcessId());
  for (;;) {
    DWORD t0 = GetTickCount(); std::vector<HWND> w; EnumWindows(each, (LPARAM)&w);
    const char *st = "idle"; HWND at = w.empty() ? 0 : w[0]; bool blocked = false;
    for (HWND h : w) {
      DWORD pid; GetWindowThreadProcessId(h, &pid); if (!meUp && elevated(pid)) { blocked = true; continue; }
      IUIAutomationElement *root = nullptr; if (FAILED(ui->ElementFromHandle(h, &root)) || !root) continue;
      if (has(root, ask)) { st = "attention"; at = h; } else if (has(root, stop)) { st = "busy"; at = h; }
      root->Release(); if (!strcmp(st, "attention")) break;
    }
    char b[200]; snprintf(b, sizeof b, "{\"present\":%s,\"state\":\"%s\",\"blocked\":%s,\"hwnd\":%llu}", w.empty() ? "false" : "true", st, blocked ? "true" : "false", (unsigned long long)(ULONG_PTR)at);
    if (last != b || GetTickCount() - beat > 10000) { printf("%s\n", b); fflush(stdout); last = b; beat = GetTickCount(); }
    DWORD took = GetTickCount() - t0; Sleep(w.empty() ? 3000 : std::max<DWORD>(900, std::min<DWORD>(5000, took * 12))); // stay under ~8% of one core
  }
}
