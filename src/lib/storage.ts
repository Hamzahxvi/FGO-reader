import type {
  BookmarkItem,
  LastScene,
  ProgressStore,
  ReaderSettings,
} from '../types';

const KEYS = {
  PROGRESS: 'fate-cafe:progresso:v1',
  LAST_SCENE: 'fgo-reader:last-scene:v1',
  SETTINGS: 'fgo-reader:settings:v2',
  BOOKMARKS: 'fgo-reader:bookmarks:v1',
};

export const DEFAULT_SETTINGS: ReaderSettings = {
  textScale: 1.0,
  boxOpacity: 0.9,
  speed: 'normal',
  masterName: 'Ritsuka',
  masterGender: 'male',
  bgmVolume: 0.65,
  muted: false,
  mediaMode: 'online-fallback',
  autoPlaySeconds: 3.2,
  orientationLock: 'auto',
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

export function loadProgress(): ProgressStore {
  const data = readJson<ProgressStore>(KEYS.PROGRESS, { fgo: {} });
  if (!data || typeof data !== 'object' || !data.fgo) return { fgo: {} };
  return data;
}

export function saveCheckpoint(
  chapterId: string,
  sectionIndex: number,
  scriptId: string,
  stepIndex: number
): ProgressStore {
  const store = loadProgress();
  const prev = store.fgo[chapterId] ?? { read: [], updatedAt: 0 };
  store.fgo[chapterId] = {
    ...prev,
    last: sectionIndex,
    checkpoint: { section: sectionIndex, scriptId, stepIndex },
    updatedAt: Date.now(),
  };
  writeJson(KEYS.PROGRESS, store);
  return store;
}

export function markSectionRead(chapterId: string, sectionIndex: number): ProgressStore {
  const store = loadProgress();
  const prev = store.fgo[chapterId] ?? { read: [], updatedAt: 0 };
  const readSet = new Set(prev.read);
  readSet.add(sectionIndex);
  store.fgo[chapterId] = {
    ...prev,
    read: Array.from(readSet).sort((a, b) => a - b),
    last: sectionIndex,
    updatedAt: Date.now(),
  };
  writeJson(KEYS.PROGRESS, store);
  return store;
}

export function loadLastScene(): LastScene | null {
  return readJson<LastScene | null>(KEYS.LAST_SCENE, null);
}

export function saveLastScene(scene: Omit<LastScene, 'savedAt'>): LastScene {
  const full: LastScene = { ...scene, savedAt: Date.now() };
  writeJson(KEYS.LAST_SCENE, full);
  return full;
}

export function loadSettings(): ReaderSettings {
  const saved = readJson<Partial<ReaderSettings>>(KEYS.SETTINGS, {});
  return { ...DEFAULT_SETTINGS, ...saved };
}

export function saveSettings(settings: ReaderSettings): void {
  writeJson(KEYS.SETTINGS, settings);
}

export function loadBookmarks(): BookmarkItem[] {
  const list = readJson<BookmarkItem[]>(KEYS.BOOKMARKS, []);
  return Array.isArray(list) ? list : [];
}

export function addBookmark(item: Omit<BookmarkItem, 'id' | 'createdAt'>): BookmarkItem[] {
  const list = loadBookmarks();
  const id = `${item.chapterId}:${item.sectionIndex}:${item.stepIndex}`;
  const filtered = list.filter((b) => b.id !== id);
  const next: BookmarkItem[] = [{ ...item, id, createdAt: Date.now() }, ...filtered];
  writeJson(KEYS.BOOKMARKS, next);
  return next;
}

export function removeBookmark(id: string): BookmarkItem[] {
  const next = loadBookmarks().filter((b) => b.id !== id);
  writeJson(KEYS.BOOKMARKS, next);
  return next;
}
