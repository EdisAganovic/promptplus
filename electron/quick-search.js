const query = document.getElementById('query');
const results = document.getElementById('results');
const title = document.getElementById('title');
const modeBadge = document.getElementById('mode-badge');
let prompts = [];
let visible = [];
let selected = 0;
let isPickerMode = false;
let isPasting = false;
let usage = { favorites: [], recent: [] };
let loadRevision = 0;
const pasteStatus = document.getElementById('paste-status');

function status(message, success = false) {
  if (!pasteStatus) return;
  pasteStatus.textContent = message;
  pasteStatus.dataset.state = success ? 'success' : 'error';
  pasteStatus.hidden = false;
}

async function copyPrompt(prompt) {
  try {
    const result = await window.promptplus.copyPrompt({ id: prompt.id, content: prompt.content });
    if (!result?.success) throw new Error(result?.error || 'Could not copy the prompt.');
    usage = result.usage || usage;
    const selectedId = visible[selected]?.id;
    render(selectedId);
    status('Copied to clipboard', true);
  } catch (error) { status(error.message); }
}

async function toggleFavorite(prompt) {
  try {
    const result = await window.promptplus.toggleFavorite(prompt.id);
    if (!result?.success) throw new Error(result?.error || 'Could not save the favorite.');
    usage = result.usage;
    render(prompt.id);
  } catch (error) { status(error.message); }
}

async function insertPrompt(prompt) {
  if (isPasting) return;
  isPasting = true;
  if (pasteStatus) pasteStatus.hidden = true;
  try {
    const result = await window.promptplus.pastePrompt({ id: prompt.id, content: prompt.content, keyword: prompt.keyword });
    if (!result?.success) throw new Error(result?.error || 'Could not insert the prompt. Please try again.');
  } catch (error) {
    if (pasteStatus) {
      status(error.message);
    }
  } finally {
    isPasting = false;
  }
}

function render(selectedId) {
  const term = query.value.toLowerCase().trim();
  const searchResult = window.promptSearch.search(prompts, term);
  visible = searchResult.matches;
  if (!term) {
    const favorites = new Set(usage.favorites);
    const recent = new Map(usage.recent.map((id, index) => [id, index]));
    visible.sort((a, b) => Number(favorites.has(b.id)) - Number(favorites.has(a.id)) ||
      (recent.get(a.id) ?? Infinity) - (recent.get(b.id) ?? Infinity));
  }
  if (selectedId) {
    const index = visible.findIndex(prompt => prompt.id === selectedId);
    if (index >= 0) selected = index;
  }
  if (modeBadge) {
    modeBadge.hidden = !searchResult.suggested && !isPickerMode;
    modeBadge.textContent = searchResult.suggested ? 'Suggested matches' : `${prompts.length} options`;
  }
  selected = Math.min(selected, Math.max(visible.length - 1, 0));
  results.replaceChildren();
  if (!visible.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'No matching prompts';
    results.append(empty);
    return;
  }
  visible.forEach((prompt, index) => {
    const isCurSelected = index === selected;
    const button = document.createElement('div');
    button.tabIndex = 0;
    button.className = 'result' + (isCurSelected ? ' selected' : '');
    button.setAttribute('role', 'option');
    button.setAttribute('aria-selected', String(isCurSelected));
    
    const topRow = document.createElement('div');
    topRow.className = 'result-top';

    if (index < 9) {
      const numBadge = document.createElement('span');
      numBadge.className = 'key-badge';
      numBadge.title = `Press ${index + 1} to paste`;
      numBadge.textContent = `${index + 1}`;
      topRow.append(numBadge);
    }

    const keyword = document.createElement('span');
    keyword.className = 'keyword';
    keyword.textContent = prompt.keyword;
    topRow.append(keyword);
    if (usage.recent.includes(prompt.id)) {
      const recentBadge = document.createElement('span');
      recentBadge.className = 'recent-badge';
      recentBadge.textContent = 'Recent';
      topRow.append(recentBadge);
    }

    if (prompt.tags && prompt.tags.length > 0) {
      const tagsContainer = document.createElement('span');
      tagsContainer.className = 'tags';
      prompt.tags.forEach(t => {
        const tag = document.createElement('span');
        tag.className = 'tag';
        tag.textContent = t;
        tagsContainer.append(tag);
      });
      topRow.append(tagsContainer);
    }

    if (isCurSelected) {
      const enterHint = document.createElement('span');
      enterHint.className = 'enter-badge';
      enterHint.textContent = '↵ Enter';
      topRow.append(enterHint);
    }

    const preview = document.createElement('div');
    preview.className = 'preview';
    preview.textContent = prompt.content.replace(/[\r\n]+/g, ' ').slice(0, 150);

    button.append(topRow, preview);
    const actions = document.createElement('div');
    actions.className = 'result-actions';
    const favorite = document.createElement('button');
    favorite.type = 'button';
    favorite.className = 'result-action favorite-action';
    const isFavorite = usage.favorites.includes(prompt.id);
    favorite.textContent = isFavorite ? '★ Favorite' : '☆ Favorite';
    favorite.setAttribute('aria-pressed', String(isFavorite));
    favorite.setAttribute('aria-label', `${isFavorite ? 'Remove' : 'Add'} favorite: ${prompt.keyword}`);
    favorite.addEventListener('click', event => { event.stopPropagation(); toggleFavorite(prompt); });
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'result-action copy-action';
    copy.textContent = 'Copy';
    copy.setAttribute('aria-label', `Copy prompt: ${prompt.keyword}`);
    copy.addEventListener('click', event => { event.stopPropagation(); copyPrompt(prompt); });
    actions.append(favorite, copy);
    button.append(actions);
    button.addEventListener('focus', () => { selected = index; renderSelected(); });

    button.addEventListener('mouseenter', () => {
      if (selected !== index) {
        selected = index;
        renderSelected();
      }
    });

    button.addEventListener('click', () => {
      insertPrompt(prompt);
    });
    results.append(button);
  });
  results.children[selected]?.scrollIntoView({ block: 'nearest' });
}

function renderSelected() {
  Array.from(results.children).forEach((child, index) => {
    const isCur = index === selected;
    child.classList.toggle('selected', isCur);
    child.setAttribute('aria-selected', String(isCur));
    const topRow = child.querySelector('.result-top');
    let enterHint = child.querySelector('.enter-badge');
    if (isCur) {
      if (!enterHint && topRow) {
        enterHint = document.createElement('span');
        enterHint.className = 'enter-badge';
        enterHint.textContent = '↵ Enter';
        topRow.append(enterHint);
      }
    } else if (enterHint) {
      enterHint.remove();
    }
  });
  results.children[selected]?.scrollIntoView({ block: 'nearest' });
}

function handleKeyNav(event) {
  if (event.key === 'Escape') {
    event.preventDefault();
    window.promptplus.closeSearch();
    return;
  }
  if (/^[1-9]$/.test(event.key) && !query.value && !event.ctrlKey && !event.altKey && !event.metaKey) {
    const num = parseInt(event.key, 10) - 1;
    if (visible[num]) {
      event.preventDefault();
      insertPrompt(visible[num]);
      return;
    }
  }
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    if (visible.length > 0) {
      selected = (selected + 1) % visible.length;
      renderSelected();
    }
    return;
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault();
    if (visible.length > 0) {
      selected = (selected - 1 + visible.length) % visible.length;
      renderSelected();
    }
    return;
  }
  if (event.key === 'Enter') {
    if (event.target?.closest?.('.result-action')) return;
    event.preventDefault();
    if (visible[selected]) {
      insertPrompt(visible[selected]);
    }
  }
}

window.addEventListener('keydown', handleKeyNav);

window.promptplus.onReset(async () => {
  const revision = ++loadRevision;
  if (pasteStatus) pasteStatus.hidden = true;
  isPickerMode = false;
  if (title) title.textContent = 'Quick Search';
  if (modeBadge) modeBadge.hidden = true;
  query.value = '';
  query.placeholder = 'Search prompts…';
  selected = 0;
  prompts = [];
  render();
  query.focus();
  const [rows, savedUsage] = await Promise.all([
    window.promptplus.listPrompts().catch(() => []),
    window.promptplus.getPromptUsage().catch(() => ({ favorites: [], recent: [] }))
  ]);
  if (revision !== loadRevision) return;
  prompts = rows;
  usage = savedUsage;
  render();
});

window.promptplus.onShowPicker(async data => {
  const revision = ++loadRevision;
  if (pasteStatus) pasteStatus.hidden = true;
  isPickerMode = true;
  if (title) title.textContent = `Choose prompt: ${data.keyword}`;
  if (modeBadge) {
    modeBadge.textContent = `${data.prompts.length} options`;
    modeBadge.hidden = false;
  }
  query.value = '';
  query.placeholder = 'Filter options or use ↑/↓ to choose…';
  selected = 0;
  prompts = data.prompts || [];
  render();
  query.focus();
  try {
    const savedUsage = await window.promptplus.getPromptUsage();
    if (revision !== loadRevision) return;
    const selectedId = visible[selected]?.id;
    usage = savedUsage;
    render(selectedId);
  } catch { /* Selection remains available if usage cannot be loaded. */ }
});

query.addEventListener('input', () => { selected = 0; render(); });
document.getElementById('close').addEventListener('click', () => window.promptplus.closeSearch());
