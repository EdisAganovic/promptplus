import io
import json
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from backend import read_desktop_commands
from app.desktop_focus import PasteTarget
from app.replacer import RealtimeTextReplacer


class DesktopPasteTests(unittest.TestCase):
    def run_commands(self, target, commands):
        replacer = MagicMock()
        replacer.paste_any.return_value = True
        server = SimpleNamespace(should_exit=False)
        output = io.StringIO()
        with patch('sys.stdin', io.StringIO('\n'.join(json.dumps(c) for c in commands))), patch('sys.stdout', output):
            read_desktop_commands(server, replacer, target)
        return replacer, [json.loads(line) for line in output.getvalue().splitlines()]

    def test_capture_then_restore_before_pasting_with_acknowledgement(self):
        target = MagicMock()
        target.capture.return_value = target.restore.return_value = True
        replacer, events = self.run_commands(target, [
            {'type': 'capture_paste_target', 'requestId': 1},
            {'type': 'paste_content', 'content': 'Chosen prompt', 'id': '2', 'keyword': ':two', 'requestId': 2}
        ])
        target.capture.assert_called_once()
        target.restore.assert_called_once()
        replacer.paste_any.assert_called_once_with('Chosen prompt', '2', ':two')
        self.assertEqual(events[0], {'event': 'paste_target_captured', 'requestId': 1, 'success': True})
        self.assertEqual(events[1], {'event': 'paste_result', 'requestId': 2, 'success': True, 'error': None})

    def test_failed_focus_returns_error_without_pasting(self):
        target = MagicMock()
        target.restore.return_value = False
        replacer, events = self.run_commands(target, [{'type': 'paste_content', 'content': 'Text', 'requestId': 3}])
        replacer.paste_any.assert_not_called()
        self.assertFalse(events[0]['success'])
        self.assertIn('destination', events[0]['error'])

    def test_paste_exception_is_reported(self):
        target = MagicMock()
        target.restore.return_value = True
        replacer = MagicMock()
        replacer.paste_any.side_effect = RuntimeError('Clipboard unavailable')
        output = io.StringIO()
        with patch('sys.stdin', io.StringIO('{"type":"paste_content","content":"Text","requestId":4}\n')), patch('sys.stdout', output):
            read_desktop_commands(SimpleNamespace(should_exit=False), replacer, target)
        event = json.loads(output.getvalue())
        self.assertFalse(event['success'])
        self.assertIn('Clipboard unavailable', event['error'])

    def test_paste_waits_for_shortcut_release(self):
        with patch('app.replacer.keyboard.is_pressed', side_effect=[True, False, False, False, False, False]), \
                patch('app.replacer.send_keys') as hotkey, \
                patch('app.replacer.pyperclip') as clipboard, patch('app.replacer.time.sleep') as sleep:
            clipboard.paste.side_effect = ['Original clipboard', 'Chosen prompt']
            RealtimeTextReplacer._paste_text('Chosen prompt')
            sleep.assert_any_call(0.02)
            hotkey.assert_called_once_with(delete_count=0, paste=True)
            self.assertEqual([call.args[0] for call in clipboard.copy.call_args_list],
                             ['Chosen prompt', 'Original clipboard'])

    def test_held_shortcut_returns_error_before_changing_clipboard(self):
        with patch('app.replacer.keyboard.is_pressed', return_value=True), \
                patch('app.replacer.time.monotonic', side_effect=[0, 3]), \
                patch('app.replacer.pyperclip.copy') as copy:
            with self.assertRaisesRegex(RuntimeError, 'Release the shortcut'):
                RealtimeTextReplacer._paste_text('Chosen prompt')
            copy.assert_not_called()

    def test_closed_destination_is_not_pasted_into(self):
        target = PasteTarget.__new__(PasteTarget)
        target.hwnd = 42
        target.user32 = MagicMock()
        target.user32.IsWindow.return_value = False
        self.assertFalse(target.restore())
        target.user32.SetForegroundWindow.assert_not_called()

    def test_windows_foreground_restriction_attaches_and_detaches(self):
        target = PasteTarget.__new__(PasteTarget)
        target.hwnd = 42
        target.user32 = MagicMock()
        target.kernel32 = MagicMock()
        target.user32.IsWindow.return_value = True
        target.user32.IsIconic.return_value = False
        target.user32.GetForegroundWindow.side_effect = [99, 99, 42]
        target.user32.GetWindowThreadProcessId.return_value = 7
        target.kernel32.GetCurrentThreadId.return_value = 8
        target.user32.AttachThreadInput.return_value = True
        self.assertTrue(target.restore())
        self.assertEqual(target.user32.AttachThreadInput.call_count, 2)
        target.user32.AttachThreadInput.assert_called_with(8, 7, False)
