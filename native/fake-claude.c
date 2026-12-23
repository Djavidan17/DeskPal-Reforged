// Test stand-in for the Claude desktop window: fake.exe <button text> <ms>
#include <windows.h>
int WINAPI wWinMain(HINSTANCE i, HINSTANCE p, LPWSTR a, int s) {
  WNDCLASSW c = {0}; c.lpfnWndProc = DefWindowProcW; c.hInstance = i; c.lpszClassName = L"Chrome_WidgetWin_1"; RegisterClassW(&c);
  HWND h = CreateWindowW(L"Chrome_WidgetWin_1", L"Claude", WS_OVERLAPPEDWINDOW | WS_VISIBLE, 50, 50, 300, 200, 0, 0, i, 0), b = CreateWindowW(L"BUTTON", L"New chat", WS_CHILD | WS_VISIBLE, 10, 10, 200, 30, h, 0, i, 0);
  HWND t = CreateWindowW(L"STATIC", L"Idle", WS_CHILD | WS_VISIBLE, 10, 50, 200, 30, h, 0, i, 0); // a project thread's status line
  CreateWindowW(L"STATIC", L"Claude is working", WS_CHILD, 10, 90, 200, 30, h, 0, i, 0); // a hidden one, which must not count
  const wchar_t *steps[] = { L"New chat", L"Stop response", L"Allow once", L"Stop response", L"New chat", L"New chat", L"New chat" }, *badge[] = { L"Idle", L"Idle", L"Idle", L"Idle", L"Ответ Claude завершен", L"Claude работает", L"Ответ Claude завершен" };
  int k = 0; MSG m; SetTimer(h, 1, 2500, 0);
  while (GetMessageW(&m, 0, 0, 0) > 0) { if (m.message == WM_TIMER && m.hwnd == h) { if (++k > 6) return 0; SetWindowTextW(b, steps[k]); SetWindowTextW(t, badge[k]); } DispatchMessageW(&m); }
  return 0;
}
