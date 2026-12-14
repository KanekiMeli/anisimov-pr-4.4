import { DEFAULT_SETTINGS, getClips, getSettings, saveSettings } from '../utils/storage.js';

const els = {
  form: document.getElementById('settings-form'),
  badgeColor: document.getElementById('badge-color'),
  badgeColorValue: document.getElementById('badge-color-value'),
  maxItems: document.getElementById('max-items'),
  autoMarkRead: document.getElementById('auto-mark-read'),
  badgePreview: document.getElementById('badge-preview'),
  previewHint: document.getElementById('preview-hint'),
  status: document.getElementById('status'),
  resetButton: document.getElementById('reset-button'),
};

let statusTimer = null;

function showStatus(message, type = 'ok') {
  if (statusTimer) clearTimeout(statusTimer);

  els.status.textContent = message;
  els.status.className = type === 'ok' ? 'status' : `status is-${type}`;
  els.status.hidden = false;

  statusTimer = setTimeout(() => {
    els.status.hidden = true;
    statusTimer = null;
  }, 3500);
}

function readableTextColor(hexColor) {
  const raw = (hexColor || '').replace('#', '');
  if (raw.length !== 6) return '#ffffff';

  const r = parseInt(raw.slice(0, 2), 16);
  const g = parseInt(raw.slice(2, 4), 16);
  const b = parseInt(raw.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? '#111111' : '#ffffff';
}

function updatePreview() {
  const color = els.badgeColor.value;
  els.badgeColorValue.textContent = color;
  els.badgePreview.style.background = color;
  els.badgePreview.style.color = readableTextColor(color);
  els.previewHint.textContent = `цвет бейджа ${color}`;
}

function fillForm(settings) {
  els.badgeColor.value = settings.badgeColor;
  els.maxItems.value = String(settings.maxItems);
  els.autoMarkRead.checked = settings.autoMarkRead;
  updatePreview();
}

function readForm() {
  return {
    badgeColor: els.badgeColor.value,
    maxItems: Number(els.maxItems.value),
    autoMarkRead: els.autoMarkRead.checked,
  };
}

els.badgeColor.addEventListener('input', updatePreview);

els.form.addEventListener('submit', async (event) => {
  event.preventDefault();

  try {
    const saved = await saveSettings(readForm());
    fillForm(saved);
    showStatus('Настройки сохранены. Бейдж обновлён.', 'ok');
  } catch (error) {
    console.error('[Web Clipper] saveSettings:', error);
    showStatus('Не удалось сохранить настройки.', 'error');
  }
});

els.resetButton.addEventListener('click', async () => {
  try {
    const saved = await saveSettings({ ...DEFAULT_SETTINGS });
    fillForm(saved);
    showStatus('Настройки сброшены к значениям по умолчанию.', 'warn');
  } catch (error) {
    console.error('[Web Clipper] reset:', error);
    showStatus('Не удалось сбросить настройки.', 'error');
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'sync' && changes.settings) {
    getSettings()
      .then((settings) => fillForm(settings))
      .catch((error) => console.error('[Web Clipper] storage.onChanged:', error));
  }
  if (areaName === 'local' && changes.clips) {
    updateBadgePreview().catch((error) => console.error('[Web Clipper] badge preview:', error));
  }
});

async function updateBadgePreview() {
  const clips = await getClips();
  const unread = clips.filter((clip) => !clip.read).length;
  els.badgePreview.textContent = unread === 0 ? '' : unread > 99 ? '99+' : String(unread);
  els.badgePreview.style.display = unread === 0 ? 'none' : 'block';
}

async function init() {
  try {
    fillForm(await getSettings());
  } catch (error) {
    console.error('[Web Clipper] init:', error);
    fillForm(DEFAULT_SETTINGS);
  }

  try {
    await updateBadgePreview();
  } catch (error) {
    console.error('[Web Clipper] badge preview:', error);
  }
}

init();
