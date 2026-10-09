/* Short-keyword typo suggestions. Kept separate for behavioral testing. */
(function (root) {
  function normalize(value) {
    return String(value || '').toLowerCase().replace(/^\s*:/, '')
      .replace(/[-_\s]+/g, ' ').trim();
  }

  // Levenshtein distance with adjacent transpositions (Damerau OSA).
  function distance(a, b) {
    const rows = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
    for (let i = 0; i <= a.length; i++) rows[i][0] = i;
    for (let j = 0; j <= b.length; j++) rows[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1,
          rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
        }
      }
    }
    return rows[a.length][b.length];
  }

  function search(prompts, query) {
    const term = String(query || '').toLowerCase().trim();
    const direct = prompts.filter(prompt => [prompt.keyword, prompt.content, (prompt.tags || []).join(' ')]
      .some(value => String(value || '').toLowerCase().includes(term)));
    if (direct.length || !term) return { matches: direct, suggested: false };
    const normalized = normalize(term);
    if (normalized.length < 3 || normalized.length > 64 || normalized.split(' ').length > 3) {
      return { matches: [], suggested: false };
    }
    const limit = normalized.length <= 5 ? 1 : 2;
    const ranked = [];
    prompts.forEach((prompt, index) => {
      let score = Infinity;
      for (const value of [prompt.keyword, ...(prompt.tags || [])]) {
        const candidate = normalize(value);
        if (!candidate || candidate.length > 64 || candidate.split(' ').length > 3 ||
            Math.abs(candidate.length - normalized.length) > limit) continue;
        score = Math.min(score, distance(normalized, candidate));
      }
      if (score <= limit) ranked.push({ prompt, score, index });
    });
    ranked.sort((a, b) => a.score - b.score || a.index - b.index);
    return { matches: ranked.map(row => row.prompt), suggested: ranked.length > 0 };
  }
  const api = { search, distance, normalize };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.promptSearch = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
