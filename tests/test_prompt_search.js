const assert = require('node:assert/strict');
const { search, distance } = require('../electron/prompt-search');
const prompts = [
  { id: '1', keyword: ':email', content: 'Compose a reply', tags: ['Business'] },
  { id: '2', keyword: ':weekly-report', content: 'Summarize progress', tags: ['Planning'] },
  { id: '3', keyword: ':other', content: 'Email examples', tags: [] }
];
assert.equal(distance('emali', 'email'), 1);
assert.deepEqual(search(prompts, ':emali'), { matches: [prompts[0]], suggested: true });
assert.deepEqual(search(prompts, 'weely repotr'), { matches: [prompts[1]], suggested: true });
assert.deepEqual(search(prompts, 'busines'), { matches: [prompts[0]], suggested: false });
assert.deepEqual(search(prompts, 'buisness'), { matches: [prompts[0]], suggested: true });
assert.deepEqual(search(prompts, 'email'), { matches: [prompts[0], prompts[2]], suggested: false });
assert.deepEqual(search(prompts, ''), { matches: prompts, suggested: false });
assert.deepEqual(search(prompts, 'xy'), { matches: [], suggested: false });
assert.deepEqual(search(prompts, 'unrelated'), { matches: [], suggested: false });
assert.deepEqual(search(prompts, 'a'.repeat(65)), { matches: [], suggested: false });
assert.deepEqual(search(prompts, 'one two three four'), { matches: [], suggested: false });
assert.deepEqual(search(prompts, 'compoze a reply'), { matches: [], suggested: false });
assert.deepEqual(search(prompts, '  :EMAIL  '), { matches: [prompts[0]], suggested: false });
assert.deepEqual(search([prompts[0], { ...prompts[0], id: '4' }], 'emali').matches.map(p => p.id), ['1', '4']);
console.log('Prompt search behavioral checks passed.');

// Run the real picker script with a small DOM stand-in to verify keyboard UX.
const vm = require('node:vm');
const fs = require('node:fs');
function element() {
  return {
    value: '', children: [], hidden: false, textContent: '', dataset: {},
    addEventListener() {}, setAttribute() {}, scrollIntoView() {}, focus() {},
    append(...items) { this.children.push(...items); },
    replaceChildren() { this.children = []; }
  };
}
const elements = Object.fromEntries(['query', 'results', 'title', 'mode-badge', 'close'].map(id => [id, element()]));
let showPicker;
let pasteCount = 0;
let keyHandler;
const context = vm.createContext({
  document: { getElementById: id => elements[id], createElement: element },
  window: {
    promptSearch: require('../electron/prompt-search'),
    addEventListener: (type, handler) => { keyHandler = handler; },
    promptplus: {
      onReset() {}, onShowPicker(handler) { showPicker = handler; },
      getPromptUsage: async () => ({ favorites: [], recent: [] }),
      pastePrompt() { pasteCount++; return { success: true }; }, closeSearch() {}
    }
  }
});
vm.runInContext(fs.readFileSync(require.resolve('../electron/quick-search.js'), 'utf8'), context);
showPicker({ keyword: ':email', prompts });
elements.query.value = 'report';
keyHandler({ key: '1', preventDefault() { throw Error('Digit must remain editable'); } });
assert.equal(pasteCount, 0);
elements.query.value = ':emali';
vm.runInContext('render()', context);
assert.equal(elements['mode-badge'].textContent, 'Suggested matches');
assert.equal(elements.results.children.length, 1);
assert.equal(pasteCount, 0);
(async () => {
  await vm.runInContext('insertPrompt(visible[0])', context);
  assert.equal(pasteCount, 1);
  elements.query.value = '';
  vm.runInContext('render()', context);
  keyHandler({ key: '1', preventDefault() {} });
  assert.equal(pasteCount, 2);
  console.log('Quick Search suggestion and picker keyboard checks passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
