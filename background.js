import { addClip, getClips, getSettings } from './utils/storage.js';

const MENU_SAVE_SELECTION = 'save-selection';
const MENU_SAVE_PAGE = 'save-page';

const COMMAND_SAVE_CURRENT_TAB = 'save-current-tab';

const BADGE_FLASH_MS = 800;
const BADGE_FLASH_OK_COLOR = '#137333';
const BADGE_FLASH_DUP_COLOR = '#b06000';
const BADGE_DEFAULT_COLOR = '#1f1f1f';

let badgeFlashUntil = 0;
let badgeFlashTimer = null;

function pluralize(count, one, few, many) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}

function readableBadgeTextColor(hexColor) {
  const color = typeof hexColor === 'string' ? hexColor.replace('#', '') : '';
  if (color.length !== 6) return '#ffffff';

  const r = parseInt(color.slice(0, 2), 16);
  const g = parseInt(color.slice(2, 4), 16);
  const b = parseInt(color.slice(4, 6), 16);

  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? '#111111' : '#ffffff';
}

function isSupportedUrl(url) {
  return typeof url === 'string' && /^(https?|file|ftp):/i.test(url);
}

async function updateBadge() {
  if (Date.now() < badgeFlashUntil) return;

  const [clips, settings] = await Promise.all([getClips(), getSettings()]);

  const unread = clips.filter((clip) => !clip.read).length;
  const text = unread === 0 ? '' : unread > 99 ? '99+' : String(unread);
  const color = settings.badgeColor || BADGE_DEFAULT_COLOR;

  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setBadgeText({ text });

  if (typeof chrome.action.setBadgeTextColor === 'function') {
    await chrome.action.setBadgeTextColor({ color: readableBadgeTextColor(color) });
  }

  await chrome.action.setTitle({
    title: unread
      ? `Web Clipper — ${unread} ${pluralize(unread, 'непрочитанная запись', 'непрочитанные записи', 'непрочитанных записей')}`
      : 'Web Clipper — все записи прочитаны',
  });
}

async function flashBadge(text, color) {
  badgeFlashUntil = Date.now() + BADGE_FLASH_MS;
  if (badgeFlashTimer) clearTimeout(badgeFlashTimer);

  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setBadgeText({ text });
  if (typeof chrome.action.setBadgeTextColor === 'function') {
    await chrome.action.setBadgeTextColor({ color: '#ffffff' });
  }

  badgeFlashTimer = setTimeout(() => {
    badgeFlashUntil = 0;
    badgeFlashTimer = null;
    updateBadge().catch((error) => console.error('[Web Clipper] updateBadge:', error));
  }, BADGE_FLASH_MS);
}

async function reportSaveResult(result) {
  if (result.added) {
    await flashBadge('OK', BADGE_FLASH_OK_COLOR);
    return;
  }
  if (result.reason === 'duplicate') {
    await flashBadge('DUP', BADGE_FLASH_DUP_COLOR);
    return;
  }
  await flashBadge('!', BADGE_FLASH_DUP_COLOR);
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_SAVE_SELECTION,
      title: 'Сохранить цитату в Web Clipper',
      contexts: ['selection'],
    });

    chrome.contextMenus.create({
      id: MENU_SAVE_PAGE,
      title: 'Сохранить страницу в Web Clipper',
      contexts: ['page'],
    });

    updateBadge().catch((error) => console.error('[Web Clipper] updateBadge:', error));
  });
});

chrome.runtime.onStartup.addListener(() => {
  updateBadge().catch((error) => console.error('[Web Clipper] updateBadge:', error));
});

async function handleContextMenuClick(info, tab) {
  if (info.menuItemId === MENU_SAVE_SELECTION) {
    const text = (info.selectionText ?? '').trim();
    if (!text) return;

    const result = await addClip({
      type: 'quote',
      text,
      title: tab?.title ?? '',
      url: tab?.url ?? info.pageUrl ?? '',
    });

    await reportSaveResult(result);
    return;
  }

  if (info.menuItemId === MENU_SAVE_PAGE) {
    const url = tab?.url ?? info.pageUrl ?? '';
    if (!isSupportedUrl(url)) {
      await flashBadge('!', BADGE_FLASH_DUP_COLOR);
      return;
    }

    const result = await addClip({
      type: 'page',
      text: '',
      title: tab?.title ?? '',
      url,
    });

    await reportSaveResult(result);
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  handleContextMenuClick(info, tab).catch((error) =>
    console.error('[Web Clipper] contextMenus.onClicked:', error),
  );
});

async function saveCurrentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url ?? '';

  if (!tab || !isSupportedUrl(url)) {
    await flashBadge('!', BADGE_FLASH_DUP_COLOR);
    return;
  }

  const result = await addClip({
    type: 'page',
    text: '',
    title: tab.title ?? '',
    url,
  });

  await reportSaveResult(result);
}

chrome.commands.onCommand.addListener((command) => {
  if (command !== COMMAND_SAVE_CURRENT_TAB) return;

  saveCurrentTab().catch((error) => console.error('[Web Clipper] commands.onCommand:', error));
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  const clipsChanged = areaName === 'local' && Boolean(changes.clips);
  const settingsChanged = areaName === 'sync' && Boolean(changes.settings);
  if (!clipsChanged && !settingsChanged) return;

  updateBadge().catch((error) => console.error('[Web Clipper] updateBadge:', error));
});
