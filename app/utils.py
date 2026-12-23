"""
app/utils.py - Utility Functions
=================================
- PROMPTS_FILE: Path to prompts.json
- get_current_date(): Returns formatted date string
- load_prompts(): Load prompts from JSON file
- save_prompts(prompts): Save prompts to JSON file
- count_tokens(text): Count tokens in text (uses tiktoken or fallback)
- check_existing_instances(script_name): Check if another instance is running
"""
import os
import json
import psutil
from datetime import datetime
import threading
import time
import tempfile

# App Version - Change this in one place
VERSION = "0.7.0"

# Threading lock for file operations within the same process
file_lock = threading.Lock()

import sys

# Determine base path for static resources (templates, static, icon)
if getattr(sys, 'frozen', False):
    # Running as compiled exe
    app_dir = os.path.dirname(sys.executable)
else:
    app_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Determine data path for user-writable files (prompts.json, settings.json)
# When installed to Program Files, we need to use AppData instead
if getattr(sys, 'frozen', False):
    # Use AppData/Local/PromptPlus for user data
    data_dir = os.path.join(os.environ.get('LOCALAPPDATA', os.path.expanduser('~')), 'PromptPlus')
    if not os.path.exists(data_dir):
        os.makedirs(data_dir)
    
    # On first run, copy prompts.json from install dir to AppData if it doesn't exist
    install_prompts = os.path.join(app_dir, "prompts.json")
    if not os.path.exists(install_prompts):
        install_prompts = os.path.join(getattr(sys, '_MEIPASS', app_dir), "prompts.json")
    user_prompts = os.path.join(data_dir, "prompts.json")
    if os.path.exists(install_prompts) and not os.path.exists(user_prompts):
        import shutil
        shutil.copy2(install_prompts, user_prompts)
else:
    # Development mode - use project directory
    data_dir = app_dir

PROMPTS_FILE = os.path.join(data_dir, "prompts.json")
DEMO_FILE = os.path.join(app_dir, "demo.json")
SETTINGS_FILE = os.path.join(data_dir, "settings.json")


def get_prompts_file():
    """Temporarily use the demo set while its file exists."""
    return DEMO_FILE if os.path.isfile(DEMO_FILE) else PROMPTS_FILE


def get_current_date():
    return datetime.now().strftime("%m.%d.%Y")


def load_prompts():
    with file_lock:
        prompt_file = get_prompts_file()
        if os.path.exists(prompt_file):
            try:
                with open(prompt_file, 'r', encoding='utf-8-sig') as f:
                    data = json.load(f)
                    prompts = []
                    if isinstance(data, list):
                        for idx, item in enumerate(data):
                            if isinstance(item, dict):
                                p_id = str(item.get("id") or f"p_{idx + 1}")
                                kw = item.get("keyword", "")
                                content = item.get("content", "")
                                last_updated = item.get("last_updated", get_current_date())
                                tags = item.get("tags", [])
                                if not isinstance(tags, list):
                                    tags = []
                                prompts.append({
                                    'id': p_id,
                                    'keyword': kw,
                                    'content': content,
                                    'last_updated': last_updated,
                                    'tags': tags
                                })
                    elif isinstance(data, dict):
                        for idx, (key, value) in enumerate(data.items()):
                            p_id = f"p_{idx + 1}"
                            if isinstance(value, str):
                                prompts.append({
                                    'id': p_id,
                                    'keyword': key,
                                    'content': value,
                                    'last_updated': get_current_date(),
                                    'tags': []
                                })
                            elif isinstance(value, dict) and 'content' in value:
                                tags = value.get('tags', [])
                                if not isinstance(tags, list):
                                    tags = []
                                prompts.append({
                                    'id': str(value.get('id') or p_id),
                                    'keyword': key,
                                    'content': value['content'],
                                    'last_updated': value.get('last_updated', get_current_date()),
                                    'tags': tags
                                })
                            else:
                                prompts.append({
                                    'id': p_id,
                                    'keyword': key,
                                    'content': str(value),
                                    'last_updated': get_current_date(),
                                    'tags': []
                                })
                    return prompts
            except Exception as e:
                print(f"Error loading prompts: {e}")
                return []
    return []


def save_prompts(prompts):
    with file_lock:
        prompt_file = get_prompts_file()
        # Write beside the destination and replace it atomically. Readers can
        # then only observe the old complete file or the new complete file.
        directory = os.path.dirname(prompt_file) or "."
        fd, temp_path = tempfile.mkstemp(prefix=".prompts-", suffix=".tmp", dir=directory)
        try:
            save_data = []
            if isinstance(prompts, list):
                for idx, p in enumerate(prompts):
                    if isinstance(p, dict):
                        save_data.append({
                            'id': str(p.get('id') or f"p_{idx + 1}"),
                            'keyword': p.get('keyword', ''),
                            'content': p.get('content', ''),
                            'last_updated': p.get('last_updated', get_current_date()),
                            'tags': p.get('tags', []) if isinstance(p.get('tags'), list) else []
                        })
            elif isinstance(prompts, dict):
                for idx, (k, v) in enumerate(prompts.items()):
                    if isinstance(v, dict):
                        save_data.append({
                            'id': str(v.get('id') or f"p_{idx + 1}"),
                            'keyword': k,
                            'content': v.get('content', ''),
                            'last_updated': v.get('last_updated', get_current_date()),
                            'tags': v.get('tags', []) if isinstance(v.get('tags'), list) else []
                        })
                    else:
                        save_data.append({
                            'id': f"p_{idx + 1}",
                            'keyword': k,
                            'content': str(v),
                            'last_updated': get_current_date(),
                            'tags': []
                        })
            with os.fdopen(fd, 'w', encoding='utf-8') as f:
                json.dump(save_data, f, ensure_ascii=False, indent=2)
                f.flush()
                os.fsync(f.fileno())
            os.replace(temp_path, prompt_file)
        finally:
            if os.path.exists(temp_path):
                os.unlink(temp_path)


def load_settings():
    """Load app settings from JSON file with error handling for corruption."""
    if os.path.exists(SETTINGS_FILE):
        try:
            with file_lock:
                with open(SETTINGS_FILE, 'r', encoding='utf-8-sig') as f:
                    return json.load(f)
        except Exception as e:
            print(f"Error loading settings: {e}")
            # If corrupted, we return defaults rather than crashing
    return {
        "theme": "dark",
        "start_with_windows": False,
        "language": "bs",
        "shortcut": "CommandOrControl+Alt+P",
    } # Default settings


def save_settings(settings):
    """Save app settings to JSON file with file locking and retries."""
    with file_lock:
        max_retries = 3
        for i in range(max_retries):
            try:
                with open(SETTINGS_FILE, 'w', encoding='utf-8') as f:
                    json.dump(settings, f, ensure_ascii=False, indent=2)
                break
            except PermissionError:
                if i == max_retries - 1:
                    raise
                time.sleep(0.05)
            except Exception as e:
                print(f"Failed to save settings: {e}")
                break


def count_tokens(text):
    try:
        import tiktoken
        encoding = tiktoken.get_encoding("cl100k_base")
        token_count = len(encoding.encode(text))
        return token_count
    except (ImportError, ValueError):
        import re
        tokens = re.findall(r'\b\w+\b|[^\w\s]', text)
        return max(len(tokens), 1)


def check_existing_instances(script_name="ui.py"):
    """Check if there are already instances of this program running."""
    current_pid = os.getpid()
    script_name_lower = script_name.lower()
    
    for proc in psutil.process_iter(['pid', 'cmdline']):
        try:
            if proc.info['pid'] == current_pid:
                continue
            cmdline = proc.info.get('cmdline')
            if cmdline:
                cmdline_lower = [arg.lower() for arg in cmdline if arg]
                for arg in cmdline_lower:
                    if script_name_lower in arg:
                        print(f"Another instance already running (PID: {proc.info['pid']})")
                        return True, proc.info['pid']
        except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
            continue
    return False, None


def set_start_on_boot(enabled: bool):
    """Enable or disable start on boot via Windows Registry."""
    if sys.platform != "win32":
        return

    import winreg
    
    key_path = r"Software\Microsoft\Windows\CurrentVersion\Run"
    app_name = "PromptPlus"
    
    desktop_exe = os.environ.get("PROMPTPLUS_DESKTOP_EXE")
    if not desktop_exe:
        return False
    project_dir = os.environ.get("PROMPTPLUS_DESKTOP_PROJECT")
    app_path = (f'"{desktop_exe}" "{project_dir}" --minimize' if project_dir
                else f'"{desktop_exe}" --minimize')

    try:
        key = winreg.OpenKey(winreg.HKEY_CURRENT_USER, key_path, 0, winreg.KEY_SET_VALUE)
        if enabled:
            winreg.SetValueEx(key, app_name, 0, winreg.REG_SZ, app_path)
        else:
            try:
                winreg.DeleteValue(key, app_name)
            except FileNotFoundError:
                pass
        winreg.CloseKey(key)
        return True
    except Exception as e:
        print(f"Error updating registry: {e}")
        return False
