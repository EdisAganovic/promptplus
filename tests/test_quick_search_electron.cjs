/* Exercise the actual sandboxed Electron renderer, preload, and selection IPC. */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');
const prompts = [
  { id: '1', keyword: ':one', content: 'First prompt', tags: [] },
  { id: '2', keyword: ':two', content: 'Second prompt', tags: [] }
];
let window;
const pasted = [];
let usage = { favorites: [], recent: [] };
const copied = [];
ipcMain.handle('prompt-usage', () => usage);
ipcMain.handle('copy-prompt', (_event, item) => {
  copied.push(item.content);
  usage.recent = [item.id];
  return { success: true, usage };
});
ipcMain.handle('toggle-favorite', (_event, id) => {
  usage.favorites = usage.favorites.includes(id) ? [] : [id];
  return { success: true, usage };
});
ipcMain.handle('list-prompts', () => prompts);
let pasteFailure = false;
ipcMain.handle('paste-prompt', (_event, item) => {
  pasted.push(item);
  return pasteFailure ? { success: false, error: 'Test destination unavailable' } : { success: true };
});
ipcMain.on('close-search', () => {});
app.whenReady().then(async () => {
  try {
    window = new BrowserWindow({ show: false, webPreferences: {
      preload: path.join(__dirname, '../electron/preload.js'),
      nodeIntegration: false, contextIsolation: true, sandbox: true
    } });
    await window.loadFile(path.join(__dirname, '../electron/quick-search.html'));
    const js = code => window.webContents.executeJavaScript(code);
    window.webContents.send('reset-search');
    for (let attempt = 0; attempt < 50; attempt++) {
      if (await js('document.querySelectorAll(".result").length') === 2) break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.equal(await js('document.querySelectorAll(".result").length'), 2);
    await js('window.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown"}))');
    assert.equal(await js('document.querySelector(".result.selected .keyword").textContent'), ':two');
    await js('window.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter"}))');
    await js('window.promptplus.listPrompts()');
    await js('document.querySelectorAll(".result")[0].click()');
    // Await an IPC round trip to flush preceding calls.
    await js('window.promptplus.listPrompts()');
    assert.deepEqual(pasted.map(item => item.id), ['2', '1']);
    await js('document.querySelectorAll(".copy-action")[1].click()');
    await js('window.promptplus.listPrompts()');
    assert.deepEqual(copied, ['Second prompt']);
    assert.deepEqual(pasted.map(item => item.id), ['2', '1'], 'Copy does not insert');
    assert.equal(await js('document.querySelector(".result .keyword").textContent'), ':two');
    await js('document.querySelectorAll(".favorite-action")[1].click()');
    await js('window.promptplus.listPrompts()');
    assert.equal(await js('document.querySelector(".result .keyword").textContent'), ':one');
    assert.equal(await js('document.querySelector(".favorite-action").getAttribute("aria-pressed")'), 'true');
    pasteFailure = true;
    await js('insertPrompt(visible[0])');
    assert.equal(await js('document.getElementById("paste-status").hidden'), false);
    assert.equal(await js('document.getElementById("paste-status").textContent'), 'Test destination unavailable');
    console.log('Actual Electron renderer: selection, insertion, Copy, favorites and recent ordering pass.');
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
