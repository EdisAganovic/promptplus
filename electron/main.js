const { app, BrowserWindow, Tray, Menu, Notification, globalShortcut, ipcMain, shell, dialog, clipboard } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');
const { createUsageStore } = require('./prompt-usage');
let usageStore;
function promptUsage() {
  if (!usageStore) usageStore = createUsageStore(path.join(app.getPath('userData'), 'prompt-usage.json'));
  return usageStore;
}
function recordPromptUse(id) {
  if (typeof id !== 'string' || !id) return;
  try { promptUsage().recordUse(id); }
  catch (error) { console.warn(`Could not save recent prompts: ${error.message}`); }
}

const DEFAULT_SHORTCUT = 'CommandOrControl+Alt+P';
let shortcut = DEFAULT_SHORTCUT;
let backend;
let backendReady;
let mainWindow;
let searchWindow;
let tray;
let quitting = false;
let hasShownMinimizeNotice = false;
let nextRequestId = 0;
const pendingCommands = new Map();
let openingSearch = false;
const minimizeNoticePath = () => path.join(app.getPath('userData'), 'minimize-notice.json');
const trayIconPath = () => app.isPackaged
  ? path.join(process.resourcesPath, 'tray.ico')
  : path.join(__dirname, 'tray.ico');

// Contract: Python prints {event:"ready",port,token}; Electron fetches
// /api/prompts with X-PromptPlus-Token; the picker receives keyword/content;
// Open: capture destination → show picker. Select: hide → restore destination
// → paste → paste_result acknowledgement → renderer success/error.
function backendCommand(type, payload = {}) {
  return new Promise(resolve => {
    if (!backend?.stdin.writable) {
      resolve({ success: false, error: 'The paste service is unavailable.' });
      return;
    }
    const requestId = ++nextRequestId;
    const timer = setTimeout(() => {
      pendingCommands.delete(requestId);
      resolve({ success: false, error: 'The paste service did not respond. Please try again.' });
    }, 5000);
    pendingCommands.set(requestId, { resolve, timer });
    backend.stdin.write(JSON.stringify({ ...payload, type, requestId }) + '\n', error => {
      if (!error) return;
      clearTimeout(timer);
      pendingCommands.delete(requestId);
      resolve({ success: false, error: 'Could not contact the paste service.' });
    });
  });
}
function startBackend() {
  const executable = app.isPackaged
    ? path.join(process.resourcesPath, 'backend', 'PromptPlusBackend.exe')
    : (process.env.PROMPTPLUS_PYTHON || path.join(app.getAppPath(), '.venv', 'Scripts', 'python.exe'));
  const args = app.isPackaged ? [] : [path.join(app.getAppPath(), 'backend.py')];
  if (!fs.existsSync(executable)) {
    throw new Error(`Python backend not found: ${executable}`);
  }
  backend = spawn(executable, args, {
    cwd: app.isPackaged ? path.dirname(executable) : app.getAppPath(),
    env: {
      ...process.env,
      PYTHONUTF8: '1',
      PYTHONIOENCODING: 'utf-8',
      PROMPTPLUS_DESKTOP_EXE: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath,
      ...(app.isPackaged ? {} : { PROMPTPLUS_DESKTOP_PROJECT: app.getAppPath() }),
    },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  backend.stdin.setDefaultEncoding?.('utf8');
  const stderrDecoder = new StringDecoder('utf8');
  const stdoutDecoder = new StringDecoder('utf8');
  backend.stderr.on('data', chunk => {
    const text = (typeof chunk === 'string' ? chunk : stderrDecoder.write(chunk)).trim();
    if (text) console.error(`[backend] ${text}`);
  });
  let pending = '';
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Python backend did not start in 30 seconds')), 30000);
    backend.once('error', error => { clearTimeout(timer); reject(error); });
    backend.once('exit', code => {
      clearTimeout(timer);
      if (!backendReady) reject(new Error(`Python backend exited with code ${code}`));
      else if (!quitting) dialog.showErrorBox('PromptPlus', 'The Python backend stopped unexpectedly.');
    });
    backend.stdout.on('data', chunk => {
      pending += typeof chunk === 'string' ? chunk : stdoutDecoder.write(chunk);
      let newline;
      while ((newline = pending.indexOf('\n')) !== -1) {
        const line = pending.slice(0, newline).trim();
        pending = pending.slice(newline + 1);
        try {
          const message = JSON.parse(line);
          if (message.event === 'ready' && Number.isInteger(message.port) && typeof message.token === 'string') {
            backendReady = message;
            clearTimeout(timer);
            resolve(message);
          } else if (message.event === 'prompt_used' && typeof message.id === 'string') {
            recordPromptUse(message.id);
          } else if (message.event === 'paste_target_captured' || message.event === 'paste_result') {
            const pendingCommand = pendingCommands.get(message.requestId);
            if (pendingCommand) {
              clearTimeout(pendingCommand.timer);
              pendingCommands.delete(message.requestId);
              pendingCommand.resolve(message);
            }
          } else if (message.event === 'show_picker' && typeof message.keyword === 'string' && Array.isArray(message.prompts)) {
            showPicker(message.keyword, message.prompts);
          }
        } catch { if (line) console.log(`[backend] ${line}`); }
      }
    });
  });
}

function createMainWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1200, height: 870, minWidth: 800, minHeight: 600,
    title: 'PromptPlus', icon: trayIconPath(),
    show: false, backgroundColor: '#1a1b27',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false, contextIsolation: true, sandbox: true,
    },
  });
  const allowedOrigin = `http://127.0.0.1:${port}`;
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== allowedOrigin) { event.preventDefault(); shell.openExternal(url); }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.on('close', event => {
    if (!quitting) { event.preventDefault(); mainWindow.hide(); }
  });
  mainWindow.on('minimize', () => {
    if (hasShownMinimizeNotice) return;
    hasShownMinimizeNotice = true;
    try {
      fs.writeFileSync(minimizeNoticePath(), JSON.stringify({ shown: true }), 'utf8');
    } catch (error) {
      console.warn(`Could not persist minimize notice state: ${error.message}`);
    }
    new Notification({
      title: 'PromptPlus is still running',
      body: 'PromptPlus was minimized to the system tray. Open it again from the tray icon.',
      icon: trayIconPath(),
    }).show();
  });
  mainWindow.loadURL(allowedOrigin);
  if (!process.argv.includes('--minimize')) mainWindow.once('ready-to-show', () => mainWindow.show());
}

function registerShortcut(nextShortcut) {
  if (typeof nextShortcut !== 'string' || !nextShortcut.trim()) return false;
  globalShortcut.unregister(shortcut);
  if (!globalShortcut.register(nextShortcut, showSearch)) {
    globalShortcut.register(shortcut, showSearch);
    return false;
  }
  shortcut = nextShortcut;
  return true;
}

function createSearchWindow() {
  searchWindow = new BrowserWindow({
    width: 540, height: 420, resizable: false, frame: false,
    alwaysOnTop: true, skipTaskbar: true, show: false,
    backgroundColor: '#1a1b27',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false, contextIsolation: true, sandbox: true,
    },
  });
  searchWindow.loadFile(path.join(__dirname, 'quick-search.html'));
  searchWindow.webContents.on('did-finish-load', () => {
    if (searchWindow.isVisible()) searchWindow.webContents.send('reset-search');
  });
  searchWindow.on('blur', () => searchWindow.hide());
}

async function showSearch() {
  if (!searchWindow || openingSearch) return;
  if (searchWindow.isVisible()) { searchWindow.focus(); return; }
  openingSearch = true;
  const captured = await backendCommand('capture_paste_target');
  openingSearch = false;
  if (!captured.success) {
    dialog.showErrorBox('PromptPlus', captured.error || 'Could not remember the destination window.');
    return;
  }
  searchWindow.center();
  searchWindow.show();
  searchWindow.focus();
  searchWindow.webContents.send('reset-search');
}

function showPicker(keyword, prompts) {
  if (!searchWindow) return;
  searchWindow.center();
  searchWindow.show();
  searchWindow.focus();
  searchWindow.webContents.send('show-picker', { keyword, prompts });
}

function createTray() {
  tray = new Tray(trayIconPath());
  tray.setToolTip('PromptPlus');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open PromptPlus', click: () => mainWindow.show() },
    { label: 'Quick Search', click: showSearch },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('double-click', () => mainWindow.show());
}

ipcMain.handle('list-prompts', async event => {
  if (event.sender !== searchWindow?.webContents || !backendReady) return [];
  const response = await fetch(`http://127.0.0.1:${backendReady.port}/api/prompts`, {
    headers: { 'X-PromptPlus-Token': backendReady.token },
  });
  if (!response.ok) throw new Error(`Prompt list failed: ${response.status}`);
  return response.json();
});
ipcMain.handle('paste-prompt', async (event, item) => {
  if (event.sender !== searchWindow?.webContents) return { success: false, error: 'Invalid picker.' };
  searchWindow.hide();
  const payload = typeof item === 'object' && item !== null
    ? item
    : (typeof item === 'string' ? { content: item } : {});
  const result = await backendCommand('paste_content', payload);
  if (result.success) recordPromptUse(payload.id);
  if (!result.success) { searchWindow.show(); searchWindow.focus(); }
  return result;
});
ipcMain.handle('prompt-usage', event => {
  if (event.sender !== searchWindow?.webContents) return { favorites: [], recent: [] };
  return promptUsage().snapshot();
});
ipcMain.handle('toggle-favorite', (event, id) => {
  if (event.sender !== searchWindow?.webContents) return { success: false, error: 'Invalid picker.' };
  try { return { success: true, usage: promptUsage().toggleFavorite(id) }; }
  catch (error) { return { success: false, error: error.message }; }
});
ipcMain.handle('copy-prompt', (event, item) => {
  if (event.sender !== searchWindow?.webContents || typeof item?.content !== 'string') {
    return { success: false, error: 'Invalid prompt.' };
  }
  try {
    clipboard.writeText(item.content);
    recordPromptUse(item.id);
    return { success: true, usage: promptUsage().snapshot() };
  } catch (error) { return { success: false, error: `Could not copy: ${error.message}` }; }
});
ipcMain.on('close-search', event => {
  if (event.sender === searchWindow?.webContents) searchWindow.hide();
});
ipcMain.handle('set-shortcut', (event, nextShortcut) => {
  if (event.sender !== mainWindow?.webContents) return false;
  return registerShortcut(nextShortcut);
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } });
  app.whenReady().then(async () => {
    try {
      app.setAppUserModelId('com.promptplus.desktop');
      hasShownMinimizeNotice = fs.existsSync(minimizeNoticePath());
      // Keep the tray context menu, but remove Electron's default window menu.
      Menu.setApplicationMenu(null);
      const ready = await startBackend();
      createMainWindow(ready.port);
      createSearchWindow();
      createTray();
      if (!globalShortcut.register(shortcut, showSearch)) {
        console.warn(`${shortcut} is already in use; Quick Search remains available from the tray.`);
      }
    } catch (error) {
      dialog.showErrorBox('PromptPlus startup failed', String(error));
      quitting = true;
      app.quit();
    }
  });
  app.on('before-quit', () => {
    quitting = true;
    globalShortcut.unregisterAll();
    if (backend?.stdin.writable) backend.stdin.write('{"type":"shutdown"}\n', 'utf8');
    setTimeout(() => { if (backend && !backend.killed) backend.kill(); }, 2000).unref();
  });
}
