# PromptPlus

PromptPlus replaces typed keywords with saved prompts in other applications. Electron provides the desktop dashboard, tray, and Quick Search; a local Python process serves the dashboard and watches for keyword triggers.

## Features

- Create, edit, tag, import, and export prompts in the desktop dashboard.
- Type a keyword such as `:translate` followed by Space to replace it.
- Windows replacement uses **method v2**, which batches trigger deletion and paste in one native input call, without delays between characters. Focus checks, shortcut release checks, and clipboard restoration are retained.
- Press `Ctrl+Alt+P` on Windows/Linux (or `Command+Alt+P` on macOS) for Quick Search. Choose a prompt to paste it into the previously focused application.
- Quick Search provides Copy and Favorite buttons. Copy leaves the picker open and places the complete prompt on the clipboard for manual pasting.
- With an empty search, favorites appear first, followed by recent prompts. Successful insertions and copies update recent use; favorites and the last 20 recent prompt IDs are saved in Electron's user data directory across restarts.
- Close the dashboard to keep PromptPlus in the system tray. The tray menu can reopen it or quit.
- Prompt changes are saved atomically in `prompts.json`.
- Optional `demo.json` provides 150 sample prompts in 15 categories for testing.

The global shortcut is registered through the operating system. If another application owns it, PromptPlus leaves that shortcut alone and Quick Search remains available in the tray menu.

## Development on Windows

Install Python dependencies into `.venv` and install the Electron dependencies:

```powershell
uv venv .venv
uv pip install --python .venv\Scripts\python.exe -r requirements.txt
npm install
npm start
```

The Electron process starts `backend.py` automatically. Set `PROMPTPLUS_PYTHON` to another Python executable if you do not use `.venv`.

## Build a Windows executable

Install PyInstaller in the virtual environment, then run:

```powershell
uv pip install --python .venv\Scripts\python.exe pyinstaller
.venv\Scripts\python.exe build.py
```

The result is one installer file: `dist-electron/PromptPlus-Setup-0.7.0.exe`. Run it to install the Electron application and its bundled Python backend. The build script removes temporary Electron output after a successful build. The older `dist/PromptPlus` folder, if present, is a Qt build and is not the Electron application.

In a packaged build, prompts and settings are stored in `%LOCALAPPDATA%\PromptPlus`. Development uses the project directory. The app requires permission to monitor keyboard input and simulate paste events.

## Demo mode

When `demo.json` is present beside the Python backend (`backend.py` during development or `PromptPlusBackend.exe` in the installed app), it temporarily replaces the active prompt set. The dashboard, Quick Search, keyword replacement, import/export, and edits use `demo.json`; personal `prompts.json` is not changed. Remove or rename `demo.json` and restart the app to return to personal prompts. The release installer does not include the demo file.
