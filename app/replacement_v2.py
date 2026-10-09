"""Method v2: batch Windows keyboard input instead of sleeping per character."""
import ctypes
from ctypes import wintypes


class MouseInput(ctypes.Structure):
    _fields_ = [('dx', wintypes.LONG), ('dy', wintypes.LONG), ('mouseData', wintypes.DWORD),
                ('dwFlags', wintypes.DWORD), ('time', wintypes.DWORD), ('dwExtraInfo', ctypes.c_size_t)]


class KeyboardInput(ctypes.Structure):
    _fields_ = [('wVk', wintypes.WORD), ('wScan', wintypes.WORD), ('dwFlags', wintypes.DWORD),
                ('time', wintypes.DWORD), ('dwExtraInfo', ctypes.c_size_t)]


class InputUnion(ctypes.Union):
    _fields_ = [('mi', MouseInput), ('ki', KeyboardInput)]


class Input(ctypes.Structure):
    _anonymous_ = ('value',)
    _fields_ = [('type', wintypes.DWORD), ('value', InputUnion)]


def key_events(delete_count=0, paste=False):
    events = []

    def key(vk, release=False):
        event = Input()
        event.type = 1  # INPUT_KEYBOARD
        event.ki = KeyboardInput(vk, 0, 2 if release else 0, 0, 0)
        events.append(event)

    for _ in range(delete_count):
        key(0x08)
        key(0x08, True)
    if paste:
        key(0x11)  # Ctrl down
        key(0x56)  # V down
        key(0x56, True)
        key(0x11, True)
    return events


def send_keys(delete_count=0, paste=False):
    events = key_events(delete_count, paste)
    if not events:
        return
    user32 = ctypes.WinDLL('user32', use_last_error=True)
    user32.SendInput.argtypes = [wintypes.UINT, ctypes.POINTER(Input), ctypes.c_int]
    user32.SendInput.restype = wintypes.UINT
    batch = (Input * len(events))(*events)
    sent = user32.SendInput(len(batch), batch, ctypes.sizeof(Input))
    if sent != len(batch):
        if paste and sent:
            # Never retry deletions/pasting after a partial batch. Release Ctrl.
            release = Input()
            release.type = 1
            release.ki = KeyboardInput(0x11, 0, 2, 0, 0)
            user32.SendInput(1, ctypes.byref(release), ctypes.sizeof(Input))
        raise RuntimeError('Windows blocked replacement input. Check the destination application permissions.')
