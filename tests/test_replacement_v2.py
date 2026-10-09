import ctypes
import unittest
from unittest.mock import MagicMock, patch
from app.replacement_v2 import Input, key_events, send_keys
from app.replacer import RealtimeTextReplacer


class ReplacementV2Tests(unittest.TestCase):
    def test_native_input_has_correct_windows_size(self):
        self.assertEqual(ctypes.sizeof(Input), 40 if ctypes.sizeof(ctypes.c_void_p) == 8 else 28)

    def test_trigger_deletion_and_paste_form_one_ordered_batch(self):
        events = key_events(7, paste=True)
        self.assertEqual(len(events), 18)
        self.assertEqual([(e.ki.wVk, e.ki.dwFlags) for e in events[:4]], [(8, 0), (8, 2), (8, 0), (8, 2)])
        self.assertEqual([(e.ki.wVk, e.ki.dwFlags) for e in events[-4:]], [(17, 0), (86, 0), (86, 2), (17, 2)])
        self.assertTrue(all(e.type == 1 for e in events))

    def test_send_input_is_called_once_without_per_character_delay(self):
        user32 = MagicMock()
        user32.SendInput.return_value = 18
        with patch('app.replacement_v2.ctypes.WinDLL', return_value=user32):
            send_keys(7, paste=True)
        user32.SendInput.assert_called_once()
        self.assertEqual(user32.SendInput.call_args.args[0], 18)

    def test_blocked_input_is_reported_without_retry(self):
        user32 = MagicMock()
        user32.SendInput.return_value = 0
        with patch('app.replacement_v2.ctypes.WinDLL', return_value=user32):
            with self.assertRaisesRegex(RuntimeError, 'Windows blocked'):
                send_keys(7, paste=True)
        user32.SendInput.assert_called_once()

    def test_single_replacement_uses_v2_and_clears_busy_state(self):
        replacer = RealtimeTextReplacer.__new__(RealtimeTextReplacer)
        replacer.is_replacing = True
        with patch.object(replacer, '_paste_text') as paste, patch('app.replacer.time.sleep'):
            replacer._replace_keyword_single(':email', 'Prompt')
        paste.assert_called_once_with('Prompt', delete_count=7)
        self.assertFalse(replacer.is_replacing)

    def test_successful_trigger_notifies_recent_usage(self):
        replacer = RealtimeTextReplacer.__new__(RealtimeTextReplacer)
        replacer.is_replacing = True
        replacer.prompts = [{'id': 'email-id', 'keyword': ':email', 'content': 'Prompt'}]
        replacer.on_prompt_used = MagicMock()
        with patch.object(replacer, '_paste_text'), patch('app.replacer.time.sleep'):
            replacer._replace_keyword_single(':email', 'Prompt')
        replacer.on_prompt_used.assert_called_once_with('email-id')
