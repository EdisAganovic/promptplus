const fs = require('node:fs');
const path = require('node:path');

function ids(values) {
  return Array.isArray(values) ? [...new Set(values.filter(value => typeof value === 'string' && value))] : [];
}

function createUsageStore(filename) {
  let state = { favorites: [], recent: [] };
  try {
    const saved = JSON.parse(fs.readFileSync(filename, 'utf8'));
    state = { favorites: ids(saved.favorites), recent: ids(saved.recent).slice(0, 20) };
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn(`Could not read prompt usage: ${error.message}`);
  }
  function save(next) {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    const temporary = `${filename}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(next), 'utf8');
    fs.renameSync(temporary, filename);
    state = next;
    return snapshot();
  }
  function snapshot() { return { favorites: [...state.favorites], recent: [...state.recent] }; }
  function valid(id) {
    if (typeof id !== 'string' || !id) throw new Error('Invalid prompt identifier.');
  }
  return {
    snapshot,
    toggleFavorite(id) {
      valid(id);
      const favorites = state.favorites.includes(id) ? state.favorites.filter(value => value !== id) : [...state.favorites, id];
      return save({ ...state, favorites });
    },
    recordUse(id) {
      valid(id);
      return save({ ...state, recent: [id, ...state.recent.filter(value => value !== id)].slice(0, 20) });
    }
  };
}
module.exports = { createUsageStore };
