"""Keyboard editing must not leave stale keyword expansion state."""
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from app.replacer import RealtimeTextReplacer


class ReplacerEditingTests(unittest.TestCase):
    def setUp(self):
        with patch.object(RealtimeTextReplacer, '_load_prompts', return_value=[
            {'keyword': ':email', 'content': 'Email prompt'}
        ]), patch.object(RealtimeTextReplacer, '_get_file_mod_time', return_value=None):
            self.replacer = RealtimeTextReplacer()
        self.thread_patch = patch('app.replacer.threading.Thread')
        self.thread = self.thread_patch.start()
        self.addCleanup(self.thread_patch.stop)

    def key(self, name, event_type='down'):
        self.replacer.on_key_event(SimpleNamespace(name=name, event_type=event_type))

    def type(self, text):
        for char in text:
            self.key('space' if char == ' ' else char)

    def test_backspace_correction_expands_on_space(self):
        self.type(':emali')
        self.key('backspace')
        self.key('backspace')
        self.type('il ')
        self.thread.assert_called_once()
        self.assertEqual(self.thread.call_args.kwargs['args'], (':email', 'Email prompt'))

    def test_backspace_does_not_expand_revealed_space(self):
        self.replacer.current_buffer = ':email x'
        self.key('backspace')
        self.assertEqual(self.replacer.current_buffer, ':email ')
        self.thread.assert_not_called()

    def test_navigation_and_editing_clear_stale_text(self):
        for name in ('left', 'right', 'home', 'end', 'delete', 'enter', 'tab', 'esc'):
            with self.subTest(name=name):
                self.replacer.current_buffer = ':email'
                self.key(name)
                self.key('space')
                self.thread.assert_not_called()
                self.assertEqual(self.replacer.current_buffer, ' ')

    def test_undo_and_word_deletion_do_not_track_shortcut_characters(self):
        self.type(':email')
        self.key('ctrl')
        self.key('z')
        self.key('backspace')
        self.key('space')
        self.assertEqual(self.replacer.current_buffer, '')
        self.thread.assert_not_called()
        self.key('ctrl', 'up')
        self.type(':email ')
        self.thread.assert_called_once()

    def test_shift_does_not_disable_typing(self):
        self.key('shift')
        self.type(':email ')
        self.thread.assert_called_once()

    def test_misspelling_does_not_auto_expand(self):
        self.type(':emali ')
        self.thread.assert_not_called()

    def test_mac_modifier_names_and_release(self):
        ctrl = SimpleNamespace(name='ctrl_l')
        self.assertEqual(self.replacer._pynput_key_name(ctrl), 'left ctrl')
        self.key('left ctrl')
        self.replacer._pynput_on_release(ctrl)
        self.type(':email ')
        self.thread.assert_called_once()


if __name__ == '__main__':
    unittest.main()
