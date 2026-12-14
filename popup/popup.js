import {
  addClip,
  clearReadClips,
  getClips,
  getSettings,
  markClipRead,
  removeClip,
  toggleClipRead,
} from '../utils/storage.js';

const els = {
  stats: document.getElementById('stats'),
  saveTab: document.getElementById('save-tab'),
  tabHint: document.getElementById('tab-hint'),
  status: document.getElementById('status'),
  search: document.getElementById('search'),
  filters: document.getElementById('filters'),
  list: document.getElementById('list'),
  empty: document.getElementById('empty'),
  clearRead: document.getElementById('clear-read'),
  export: document.getElementById('export'),
  openOptions: document.getElementById('open-options'),
  openOptions2: document.getElementById('open-options-2'),
  template: document.getElementById('clip-template'),
};

const state = {
  clips: [],
  settings: null,
  query: '',
  filter: 'all',
  activeTab: null,
};

let statusTimer = null;

function pluralize(count, one, few, many) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}

function getDomain(url) {
  if (!url) return '';
  try {
    const { hostname } = new URL(url);
    return hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function formatDate(timestamp) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const sameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  if (sameDay) {
    return `сегодня, ${date.toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
  }

  return date.toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isSystemUrl(url) {
  return /^(chrome|edge|about|devtools|view-source):/i.test(url || '');
}

function showStatus(message, type = 'ok') {
  if (statusTimer) clearTimeout(statusTimer);

  els.status.textContent = message;
  els.status.className = `status is-${type}`;
  els.status.hidden = false;

  statusTimer = setTimeout(() => {
    els.status.hidden = true;
    statusTimer = null;
  }, 4000);
}

async function refresh() {
  const [clips, settings] = await Promise.all([getClips(), getSettings()]);
  state.clips = clips;
  state.settings = settings;
  render();
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab ?? null;
}

function visibleClips() {
  const query = state.query.trim().toLowerCase();

  return state.clips.filter((clip) => {
    if (state.filter === 'unread' && clip.read) return false;
    if (state.filter === 'quote' && clip.type !== 'quote') return false;
    if (!query) return true;

    return [clip.text, clip.title, clip.url].some((value) =>
      (value || '').toLowerCase().includes(query),
    );
  });
}

function buildClipNode(clip) {
  const node = els.template.content.firstElementChild.cloneNode(true);
  node.dataset.id = clip.id;
  node.classList.toggle('is-unread', !clip.read);

  const typeEl = node.querySelector('.clip-type');
  typeEl.textContent = clip.type === 'page' ? 'Страница' : 'Цитата';
  typeEl.classList.add(clip.type === 'page' ? 'type-page' : 'type-quote');

  node.querySelector('.clip-domain').textContent = getDomain(clip.url) || 'локальный файл';
  node.querySelector('.clip-date').textContent = formatDate(clip.createdAt);

  const titleEl = node.querySelector('.clip-title');
  titleEl.textContent = clip.title || (clip.type === 'page' ? clip.url : 'Без заголовка');
  titleEl.href = clip.url || '#';

  const textEl = node.querySelector('.clip-text');
  textEl.textContent = clip.text;
  textEl.hidden = !clip.text;

  const toggle = node.querySelector('[data-action="toggle-read"]');
  toggle.textContent = clip.read ? '↺ Непрочитано' : '✓ Прочитано';
  toggle.title = clip.read ? 'Вернуть в непрочитанные' : 'Отметить прочитанной';

  return node;
}

function render() {
  const clips = visibleClips();

  els.list.replaceChildren();
  const fragment = document.createDocumentFragment();
  for (const clip of clips) {
    fragment.append(buildClipNode(clip));
  }
  els.list.append(fragment);

  els.empty.hidden = clips.length > 0;
  if (clips.length === 0) {
    els.empty.textContent = state.clips.length
      ? 'Ничего не найдено. Измените запрос или фильтр.'
      : 'Пока нет записей. Выделите текст на сайте и сохраните его через контекстное меню или горячие клавиши.';
  }

  const unread = state.clips.filter((clip) => !clip.read).length;
  const total = state.clips.length;
  els.stats.textContent = total
    ? `${total} ${pluralize(total, 'запись', 'записи', 'записей')} · ${unread} ${pluralize(
        unread,
        'непрочитанная',
        'непрочитанные',
        'непрочитанных',
      )}`
    : 'Записей пока нет';

  renderTabHint();
}

function renderTabHint() {
  const tab = state.activeTab;
  if (!tab) {
    els.tabHint.hidden = true;
    return;
  }

  els.tabHint.hidden = false;
  if (isSystemUrl(tab.url)) {
    els.tabHint.textContent = 'Системную страницу сохранить нельзя — откройте обычный сайт.';
    els.tabHint.classList.add('is-error');
    return;
  }

  els.tabHint.classList.remove('is-error');
  els.tabHint.textContent = `Текущая вкладка: ${tab.title || tab.url || 'без названия'}`;
}

async function saveActiveTab() {
  const tab = await getActiveTab();
  if (!tab) {
    showStatus('Не удалось определить активную вкладку.', 'error');
    return;
  }

  if (isSystemUrl(tab.url)) {
    showStatus('Системные страницы chrome:// и edge:// сохранить нельзя.', 'error');
    return;
  }

  els.saveTab.disabled = true;
  try {
    const result = await addClip({
      type: 'page',
      text: '',
      title: tab.title || '',
      url: tab.url || '',
    });

    if (result.added) {
      showStatus('Страница сохранена в Web Clipper.', 'ok');
    } else if (result.reason === 'duplicate') {
      showStatus('Эта страница уже сохранена — дубль не создан.', 'warn');
    } else {
      showStatus('Не удалось сохранить страницу.', 'error');
    }
  } catch (error) {
    console.error('[Web Clipper] saveActiveTab:', error);
    showStatus('Ошибка сохранения страницы.', 'error');
  } finally {
    els.saveTab.disabled = false;
    await refresh();
  }
}

async function handleListClick(event) {
  const trigger = event.target.closest('[data-action]');
  if (!trigger || !els.list.contains(trigger)) return;

  const item = trigger.closest('.clip');
  const clip = item ? state.clips.find((entry) => entry.id === item.dataset.id) : null;
  if (!clip) return;

  const action = trigger.dataset.action;

  try {
    if (action === 'open') {
      event.preventDefault();
      if (!clip.url) return;
      if (state.settings?.autoMarkRead && !clip.read) {
        await markClipRead(clip.id);
      }
      await chrome.tabs.create({ url: clip.url });
      window.close();
      return;
    }

    if (action === 'toggle-read') {
      await toggleClipRead(clip.id);
      await refresh();
      return;
    }

    if (action === 'copy') {
      await navigator.clipboard.writeText(clip.text || clip.title || clip.url);
      showStatus('Текст записи скопирован в буфер обмена.', 'ok');
      return;
    }

    if (action === 'delete') {
      await removeClip(clip.id);
      await refresh();
      showStatus('Запись удалена.', 'warn');
    }
  } catch (error) {
    console.error('[Web Clipper] handleListClick:', error);
    showStatus('Не удалось выполнить действие.', 'error');
  }
}

async function handleClearRead() {
  try {
    const { removed } = await clearReadClips();
    await refresh();
    showStatus(
      removed
        ? `Удалено ${removed} ${pluralize(removed, 'запись', 'записи', 'записей')}.`
        : 'Прочитанных записей нет.',
      removed ? 'warn' : 'ok',
    );
  } catch (error) {
    console.error('[Web Clipper] handleClearRead:', error);
    showStatus('Не удалось очистить прочитанные записи.', 'error');
  }
}

function handleExport() {
  try {
    const payload = {
      app: 'Web Clipper',
      exportedAt: new Date().toISOString(),
      total: state.clips.length,
      settings: state.settings,
      clips: state.clips,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.download = 'web-clipper-export.json';
    document.body.append(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 2000);
    showStatus('Файл web-clipper-export.json скачивается.', 'ok');
  } catch (error) {
    console.error('[Web Clipper] handleExport:', error);
    showStatus('Не удалось выполнить экспорт.', 'error');
  }
}

els.saveTab.addEventListener('click', () => {
  saveActiveTab();
});

els.list.addEventListener('click', (event) => {
  handleListClick(event);
});

els.search.addEventListener('input', (event) => {
  state.query = event.target.value;
  render();
});

els.filters.addEventListener('click', (event) => {
  const chip = event.target.closest('[data-filter]');
  if (!chip) return;

  state.filter = chip.dataset.filter;
  for (const item of els.filters.querySelectorAll('[data-filter]')) {
    item.classList.toggle('is-active', item === chip);
  }
  render();
});

els.clearRead.addEventListener('click', () => {
  handleClearRead();
});

els.export.addEventListener('click', () => {
  handleExport();
});

for (const button of [els.openOptions, els.openOptions2]) {
  button.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
    window.close();
  });
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  const clipsChanged = areaName === 'local' && Boolean(changes.clips);
  const settingsChanged = areaName === 'sync' && Boolean(changes.settings);
  if (!clipsChanged && !settingsChanged) return;

  refresh().catch((error) => console.error('[Web Clipper] refresh:', error));
});

async function init() {
  try {
    state.activeTab = await getActiveTab();
  } catch (error) {
    console.error('[Web Clipper] getActiveTab:', error);
    state.activeTab = null;
  }

  await refresh();
  els.search.focus();
}

init().catch((error) => console.error('[Web Clipper] init:', error));
