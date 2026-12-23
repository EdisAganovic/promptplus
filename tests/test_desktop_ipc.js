/* Verify the main-process command/acknowledgement lifecycle, not just UI IPC. */
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const assert = require('node:assert/strict');
const temporary = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'promptplus-ipc-'));
const handlers = new Map();
const child = new EventEmitter();
child.stdout = new EventEmitter();
child.stderr = new EventEmitter();
let visible = false;
let failPaste = false;
const commands = [];
let spawnOptions;
const pickerEvents = [];
child.stdin = {
  writable: true,
  setDefaultEncoding() {},
  write(line, callback) {
    const command = JSON.parse(line);
    commands.push(command);
    if (command.type === 'capture_paste_target') assert.equal(visible, false, 'Capture before showing picker');
    if (command.type === 'paste_content') assert.equal(visible, false, 'Hide picker before restoring destination');
    setImmediate(() => child.stdout.emit('data', Buffer.from(JSON.stringify({
      event: command.type === 'capture_paste_target' ? 'paste_target_captured' : 'paste_result',
      requestId: command.requestId,
      success: !(command.type === 'paste_content' && failPaste),
      error: failPaste ? 'Destination unavailable' : null
    }) + '\n')));
    callback?.();
  }
};
const search = {
  webContents: { send(channel, payload) { if (channel === 'show-picker') pickerEvents.push(payload); } },
  center() {}, focus() {},
  show() { visible = true; }, hide() { visible = false; }, isVisible() { return visible; }
};
const electron = {
  app: { isPackaged: false, getPath: () => temporary, getAppPath: () => path.resolve(__dirname, '..'), requestSingleInstanceLock: () => false, quit() {} },
  clipboard: { writeText(value) { assert.equal(value, 'Chosen prompt'); } },
  ipcMain: { handle: (name, handler) => handlers.set(name, handler), on() {} },
  dialog: { showErrorBox() { throw Error('Unexpected dialog'); } }
};
const context = vm.createContext({
  require(name) {
    if (name === 'electron') return electron;
    if (name === 'node:child_process') return { spawn: (_cmd, _args, options) => { spawnOptions = options; return child; } };
    if (name.startsWith('./')) return require(path.resolve(__dirname, '../electron', name));
    return require(name);
  },
  __dirname: path.resolve(__dirname, '../electron'), console, process,
  setTimeout, clearTimeout, search
});
vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../electron/main.js'), 'utf8'), context);
(async () => {
  const ready = vm.runInContext('startBackend()', context);
  child.stdout.emit('data', Buffer.from('{"event":"ready","port":12345,"token":"test"}\n'));
  await ready;
  assert.equal(spawnOptions.env.PYTHONUTF8, '1', 'Spawn backend with PYTHONUTF8=1');
  assert.equal(spawnOptions.env.PYTHONIOENCODING, 'utf-8', 'Spawn backend with PYTHONIOENCODING=utf-8');
  vm.runInContext('searchWindow = search', context);
  const splitPickerPayload = Buffer.from(JSON.stringify({
    event: 'show_picker',
    keyword: ':bosanac',
    prompts: [{ id: 'b1', keyword: ':bosanac', content: 'Ne koristi ćirilicu — čžšđ 🚀' }]
  }) + '\n', 'utf8');
  const splitAt = splitPickerPayload.indexOf(Buffer.from('ć', 'utf8')) + 1;
  child.stdout.emit('data', splitPickerPayload.subarray(0, splitAt));
  child.stdout.emit('data', splitPickerPayload.subarray(splitAt));
  assert.equal(pickerEvents.length, 1);
  assert.equal(pickerEvents[0].prompts[0].content, 'Ne koristi ćirilicu — čžšđ 🚀');
  search.hide();
  await vm.runInContext('showSearch()', context);
  assert.equal(visible, true);
  assert.equal(commands[0].type, 'capture_paste_target');
  const item = { id: '2', keyword: ':two', content: 'Chosen prompt' };
  const result = await handlers.get('paste-prompt')({ sender: search.webContents }, item);
  assert.equal(result.success, true);
  assert.equal(visible, false);
  assert.equal(commands[1].content, item.content);
  assert.deepEqual(Array.from(handlers.get('prompt-usage')({ sender: search.webContents }).recent), ['2']);
  child.stdout.emit('data', Buffer.from('{"event":"prompt_used","id":"1"}\n'));
  assert.deepEqual(Array.from(handlers.get('prompt-usage')({ sender: search.webContents }).recent), ['1', '2']);
  const copied = handlers.get('copy-prompt')({ sender: search.webContents }, item);
  assert.equal(copied.success, true);
  assert.equal(handlers.get('toggle-favorite')({ sender: search.webContents }, '2').success, true);
  assert.deepEqual(Array.from(handlers.get('prompt-usage')({ sender: search.webContents }).favorites), ['2']);
  assert.equal(handlers.get('copy-prompt')({ sender: {} }, item).success, false);
  failPaste = true;
  search.show();
  const failed = await handlers.get('paste-prompt')({ sender: search.webContents }, { ...item, id: '3' });
  assert.equal(failed.success, false);
  assert.equal(visible, true, 'Failure reopens picker');
  assert.equal(handlers.get('prompt-usage')({ sender: search.webContents }).recent.includes('3'), false);
  console.log('Desktop IPC: capture, hide, paste acknowledgement and failure recovery pass.');
})().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => fs.rmSync(temporary, { recursive: true, force: true }));
