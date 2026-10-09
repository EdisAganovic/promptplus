"""Remember and restore the Windows text destination before opening the picker."""
import ctypes
from ctypes import wintypes
import sys
import time


class PasteTarget:
    def __init__(self):
        self.hwnd = None
        self.user32 = None
        if sys.platform == 'win32':
            self.user32 = ctypes.WinDLL('user32', use_last_error=True)
            self.user32.GetForegroundWindow.restype = wintypes.HWND
            self.user32.IsWindow.argtypes = [wintypes.HWND]
            self.user32.IsIconic.argtypes = [wintypes.HWND]
            self.user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
            self.user32.SetForegroundWindow.argtypes = [wintypes.HWND]
            self.user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
            self.user32.GetWindowThreadProcessId.restype = wintypes.DWORD
            self.user32.AttachThreadInput.argtypes = [wintypes.DWORD, wintypes.DWORD, wintypes.BOOL]
            self.kernel32 = ctypes.WinDLL('kernel32', use_last_error=True)
            self.kernel32.GetCurrentThreadId.restype = wintypes.DWORD

    def capture(self):
        self.hwnd = self.user32.GetForegroundWindow() if self.user32 else None
        return bool(self.hwnd) if self.user32 else True

    def restore(self):
        if not self.user32:
            return True
        target = self.hwnd
        if not target or not self.user32.IsWindow(target):
            return False
        if self.user32.IsIconic(target):
            self.user32.ShowWindow(target, 9)  # SW_RESTORE
        self.user32.SetForegroundWindow(target)
        if self.user32.GetForegroundWindow() != target:
            # Windows can deny a background thread's foreground request. Attach
            # briefly to the current foreground input queue and always detach.
            foreground = self.user32.GetForegroundWindow()
            thread = self.user32.GetWindowThreadProcessId(foreground, None)
            current = self.kernel32.GetCurrentThreadId()
            attached = thread != current and self.user32.AttachThreadInput(current, thread, True)
            try:
                self.user32.SetForegroundWindow(target)
            finally:
                if attached:
                    self.user32.AttachThreadInput(current, thread, False)
        for _ in range(20):
            if self.user32.GetForegroundWindow() == target:
                return True
            time.sleep(0.025)
        return False
