// deskpal-hook: run by Claude Code on each hook event. Passes the event to the pet over a local
// pipe and exits. If the pet is not running it does nothing. It never prints or blocks anything
// (except in "statusline" mode, where it prints the plan usage line).
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef _WIN32
#include <windows.h>
#include <tlhelp32.h>
#include <io.h>
#include <fcntl.h>
#else
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>
#include <signal.h>
#endif

static char *slurp(size_t *n) {
  size_t cap = 65536, len = 0, r; char *b = malloc(cap);
  while (b && (r = fread(b + len, 1, cap - len - 1, stdin)) > 0) {
    len += r;
    if (cap - len < 2) { if (cap > (64u << 20)) break; cap *= 2; b = realloc(b, cap); }
  }
  if (b) b[len] = 0;
  *n = len; return b;
}
static double pct(const char *j, const char *win) {
  const char *p = strstr(j, win), *e;
  if (!p) return -1;
  e = strchr(p, '}'); p = strstr(p, "\"used_percentage\"");
  if (!p || (e && p > e)) return -1;
  p = strchr(p, ':'); if (!p) return -1;
  while (*++p == ' ') {}
  return (*p >= '0' && *p <= '9') ? atof(p) : -1;
}

#ifdef _WIN32
struct find { DWORD pid; HWND hwnd; };
static BOOL CALLBACK each(HWND h, LPARAM l) {
  struct find *f = (struct find *)l; DWORD pid;
  GetWindowThreadProcessId(h, &pid);
  if (pid == f->pid && IsWindowVisible(h) && !GetWindow(h, GW_OWNER) && GetWindowTextLengthW(h) > 0) { f->hwnd = h; return FALSE; }
  return TRUE;
}
// The terminal or editor window Claude Code runs in: first ancestor process that owns a window.
static HWND host_window(void) {
  static PROCESSENTRY32W pe[4096]; int n = 0, i, depth; DWORD chain[16]; int c = 0;
  HANDLE s = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  if (s == INVALID_HANDLE_VALUE) return 0;
  pe[0].dwSize = sizeof pe[0];
  if (Process32FirstW(s, &pe[0])) do { n++; if (n < 4096) pe[n].dwSize = sizeof pe[0]; } while (n < 4096 && Process32NextW(s, &pe[n]));
  CloseHandle(s);
  DWORD pid = GetCurrentProcessId();
  for (depth = 0; depth < 15; depth++) {
    for (i = 0; i < n && pe[i].th32ProcessID != pid; i++) {}
    if (i == n) break;
    if (depth) {
      if (!lstrcmpiW(pe[i].szExeFile, L"explorer.exe")) break;
      struct find f = { pid, 0 }; EnumWindows(each, (LPARAM)&f);
      if (f.hwnd) return f.hwnd;
      chain[c++] = pid;
    }
    if (!pe[i].th32ParentProcessID || pe[i].th32ParentProcessID == pid) break;
    pid = pe[i].th32ParentProcessID;
  }
  for (i = 0; i < c; i++) { // console started outside its terminal's process tree
    FreeConsole();
    if (AttachConsole(chain[i])) {
      HWND h = GetConsoleWindow(), r = h ? GetAncestor(h, GA_ROOTOWNER) : 0;
      FreeConsole();
      if (r && IsWindowVisible(r)) return r;
    }
  }
  return 0;
}
static HANDLE open_pipe(void) {
  wchar_t user[260], name[320]; DWORD n = 260; char u8[1024]; unsigned h = 2166136261u; int i;
  if (!GetUserNameW(user, &n)) return INVALID_HANDLE_VALUE;
  WideCharToMultiByte(CP_UTF8, 0, user, -1, u8, sizeof u8, 0, 0);
  for (i = 0; u8[i]; i++) { h ^= (unsigned char)u8[i]; h *= 16777619u; }
  wsprintfW(name, L"\\\\.\\pipe\\deskpal-%08x", h);
  for (i = 0; i < 10; i++) {
    HANDLE p = CreateFileW(name, GENERIC_WRITE, 0, 0, OPEN_EXISTING, SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION, 0);
    if (p != INVALID_HANDLE_VALUE || GetLastError() != ERROR_PIPE_BUSY) return p;
    WaitNamedPipeW(name, 100);
  }
  return INVALID_HANDLE_VALUE;
}
static void put(HANDLE p, const char *b, size_t n) { DWORD w; while (n && WriteFile(p, b, n > 65536 ? 65536 : (DWORD)n, &w, 0) && w) { b += w; n -= w; } }
#endif

int main(int argc, char **argv) {
  const char *ev = argc > 1 ? argv[1] : ""; int status = !strcmp(ev, "statusline"); size_t n = 0; char *in = 0, head[128];
  unsigned long long hwnd = 0;
#ifdef _WIN32
  _setmode(0, _O_BINARY);
  HANDLE p = open_pipe();
  if (p == INVALID_HANDLE_VALUE && !status) return 0;
  in = slurp(&n);
  if (!strcmp(ev, "SessionStart") || !strcmp(ev, "UserPromptSubmit") || !strcmp(ev, "PermissionRequest")) hwnd = (unsigned long long)(ULONG_PTR)host_window();
#else
  signal(SIGPIPE, SIG_IGN);
  struct sockaddr_un a = { AF_UNIX, "" }; const char *d = getenv("DESKPAL_SOCK");
  if (d) snprintf(a.sun_path, sizeof a.sun_path, "%s", d); else snprintf(a.sun_path, sizeof a.sun_path, "/tmp/deskpal-%u.sock", (unsigned)getuid());
  int p = socket(AF_UNIX, SOCK_STREAM, 0);
  if (connect(p, (struct sockaddr *)&a, sizeof a)) { close(p); p = -1; }
  if (p < 0 && !status) return 0;
  in = slurp(&n);
#endif
  if (!in) return 0;
  int hl = snprintf(head, sizeof head, "{\"ev\":\"%.40s\",\"hwnd\":%llu}\n", ev, hwnd);
#ifdef _WIN32
  if (p != INVALID_HANDLE_VALUE) { put(p, head, hl); put(p, in, n); CloseHandle(p); }
#else
  if (p >= 0) { size_t o = 0; ssize_t w = write(p, head, hl); while (w > 0 && o < n) { w = write(p, in + o, n - o); if (w > 0) o += w; } close(p); }
#endif
  if (status) {
    double h5 = pct(in, "\"five_hour\""), d7 = pct(in, "\"seven_day\"");
    if (h5 >= 0) printf("5h %.0f%%", h5);
    if (d7 >= 0) printf("%sweek %.0f%%", h5 >= 0 ? " | " : "", d7);
    printf("\n");
  }
  return 0;
}
