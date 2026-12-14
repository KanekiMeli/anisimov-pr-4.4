export const CLIPS_KEY = 'clips';

export const SETTINGS_KEY = 'settings';

export const DEFAULT_SETTINGS = Object.freeze({
  badgeColor: '#1f1f1f',
  maxItems: 50,
  autoMarkRead: true,
});

export const MIN_MAX_ITEMS = 10;
export const MAX_MAX_ITEMS = 200;

export const CLIP_TYPES = Object.freeze(['quote', 'page']);

async function readClips() {
  const data = await chrome.storage.local.get(CLIPS_KEY);
  const clips = data[CLIPS_KEY];
  return Array.isArray(clips) ? clips : [];
}

async function writeClips(clips) {
  await chrome.storage.local.set({ [CLIPS_KEY]: clips });
}

let writeQueue = Promise.resolve();

function enqueue(task) {
  const run = writeQueue.then(task, task);
  writeQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function generateId() {
  if (globalThis.crypto && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const random = Math.random().toString(36).slice(2, 10);
  return `clip-${Date.now().toString(36)}-${random}`;
}

function toText(value, limit = 4000) {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  return text.length > limit ? text.slice(0, limit) : text;
}

function normalizeClip(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const text = toText(raw.text);
  const title = toText(raw.title, 500);
  const url = toText(raw.url, 2048);

  if (!text && !title && !url) return null;

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : generateId(),
    type: CLIP_TYPES.includes(raw.type) ? raw.type : 'quote',
    text,
    title,
    url,
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
    read: raw.read === true,
    ...(raw.readAt ? { readAt: raw.readAt } : {}),
  };
}

function normalizeColor(value, fallback) {
  if (typeof value !== 'string') return fallback;
  let color = value.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(color)) {
    color = `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}`;
  }
  return /^#[0-9a-f]{6}$/.test(color) ? color : fallback;
}

function clampMaxItems(value) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number) || number <= 0) return DEFAULT_SETTINGS.maxItems;
  return Math.min(MAX_MAX_ITEMS, Math.max(MIN_MAX_ITEMS, number));
}

export function sanitizeSettings(raw) {
  const settings = raw && typeof raw === 'object' ? raw : {};
  return {
    badgeColor: normalizeColor(settings.badgeColor, DEFAULT_SETTINGS.badgeColor),
    maxItems: clampMaxItems(settings.maxItems),
    autoMarkRead:
      typeof settings.autoMarkRead === 'boolean'
        ? settings.autoMarkRead
        : DEFAULT_SETTINGS.autoMarkRead,
  };
}

export async function getClips() {
  const clips = await readClips();
  return clips
    .map(normalizeClip)
    .filter(Boolean)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function getClip(id) {
  const clips = await getClips();
  return clips.find((clip) => clip.id === id) ?? null;
}

export function addClip(data) {
  return enqueue(async () => {
    const candidate = normalizeClip({
      ...data,
      id: undefined,
      createdAt: Date.now(),
      read: false,
    });

    if (!candidate) {
      return { added: false, reason: 'invalid' };
    }

    const clips = await readClips();

    const duplicate = clips.find(
      (clip) => clip.url === candidate.url && toText(clip.text) === candidate.text,
    );
    if (duplicate) {
      return { added: false, reason: 'duplicate', clip: normalizeClip(duplicate) };
    }

    const { maxItems } = await getSettings();
    const next = [candidate, ...clips.map(normalizeClip).filter(Boolean)];

    if (next.length > maxItems) {
      next.length = maxItems;
    }

    await writeClips(next);
    return { added: true, clip: candidate };
  });
}

export function removeClip(id) {
  return enqueue(async () => {
    const clips = await readClips();
    const next = clips.filter((clip) => clip && clip.id !== id);
    if (next.length === clips.length) return { removed: false };
    await writeClips(next);
    return { removed: true };
  });
}

export function toggleClipRead(id) {
  return enqueue(async () => {
    const clips = await readClips();
    let updated = null;

    const next = clips
      .map((raw) => {
        const clip = normalizeClip(raw);
        if (!clip) return null;
        if (clip.id !== id) return clip;

        if (clip.read) {
          const { readAt, ...rest } = clip;
          updated = { ...rest, read: false };
        } else {
          updated = { ...clip, read: true, readAt: Date.now() };
        }
        return updated;
      })
      .filter(Boolean);

    if (!updated) return { updated: false, clip: null };

    await writeClips(next);
    return { updated: true, clip: updated };
  });
}

export function markClipRead(id) {
  return enqueue(async () => {
    const clips = await readClips();
    let updated = null;

    const next = clips
      .map((raw) => {
        const clip = normalizeClip(raw);
        if (!clip) return null;
        if (clip.id !== id || clip.read) return clip;

        updated = { ...clip, read: true, readAt: Date.now() };
        return updated;
      })
      .filter(Boolean);

    if (!updated) return { updated: false, clip: null };

    await writeClips(next);
    return { updated: true, clip: updated };
  });
}

export function clearReadClips() {
  return enqueue(async () => {
    const clips = await readClips();
    const next = clips.filter((raw) => {
      const clip = normalizeClip(raw);
      return clip ? !clip.read : false;
    });
    const removed = clips.length - next.length;
    if (removed > 0) await writeClips(next);
    return { removed };
  });
}

export function clearAllClips() {
  return enqueue(async () => {
    await writeClips([]);
  });
}

export async function getSettings() {
  const data = await chrome.storage.sync.get(SETTINGS_KEY);
  return sanitizeSettings(data[SETTINGS_KEY]);
}

export function saveSettings(patch) {
  return enqueue(async () => {
    const current = await getSettings();
    const next = sanitizeSettings({ ...current, ...patch });
    await chrome.storage.sync.set({ [SETTINGS_KEY]: next });
    return next;
  });
}
