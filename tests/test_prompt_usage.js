const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createUsageStore } = require('../electron/prompt-usage');
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'promptplus-usage-'));
try {
  const filename = path.join(temporary, 'usage.json');
  const store = createUsageStore(filename);
  store.toggleFavorite('a');
  store.recordUse('b');
  store.recordUse('a');
  store.recordUse('b');
  assert.deepEqual(createUsageStore(filename).snapshot(), { favorites: ['a'], recent: ['b', 'a'] });
  store.toggleFavorite('a');
  assert.deepEqual(store.snapshot().favorites, []);
  for (let i = 0; i < 25; i++) store.recordUse(String(i));
  assert.equal(store.snapshot().recent.length, 20);
  const snapshot = store.snapshot();
  snapshot.recent.push('outside');
  assert.equal(store.snapshot().recent.includes('outside'), false);
  assert.throws(() => store.toggleFavorite(null), /Invalid prompt/);
  assert.equal(fs.existsSync(`${filename}.tmp`), false);
  console.log('Prompt usage persistence, deduplication and recency checks passed.');
} finally { fs.rmSync(temporary, { recursive: true, force: true }); }
