import { Preferences } from '@capacitor/preferences';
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
  boxOpacity: 0.72,
  speed: 'fast',
  masterName: 'Ritsuka',
  masterGender: 'male',
  bgmVolume: 0.65,
  muted: false,
  mediaMode: 'online-fallback',
  autoPlaySeconds: 3.2,
  homeCharacter: {
    id: 'mash',
    name: 'Mash Kyrielight',
    figureId: 8001000,
    servantId: 800100,
    faceUrl: 'https://static.atlasacademy.io/JP/Faces/f_8001000.png',
    region: 'NA',
  },
  homeBackgroundId: '10400',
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
  const serialized = JSON.stringify(value);
  try {
    window.localStorage.setItem(key, serialized);
  } catch {
    // ignore quota errors
  }
  // Mirror to native Android SharedPreferences via @capacitor/preferences
  Preferences.set({ key, value: serialized }).catch(() => {});
}

async function readNativeJson<T>(key: string): Promise<T | null> {
  try {
    const { value } = await Preferences.get({ key });
    if (!value) return null;
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

/**
 * Hydrates progress, lastRead, settings, and bookmarks from Capacitor Preferences
 * on startup, ensuring Android never loses reading state even if WebView storage clears.
 */
export async function hydrateFromNativePreferences(): Promise<{
  progress: ProgressStore;
  lastScene: LastScene | null;
  settings: ReaderSettings;
  bookmarks: BookmarkItem[];
}> {
  const [nativeProgress, nativeLast, nativeSettings, nativeBookmarks] = await Promise.all([
    readNativeJson<ProgressStore>(KEYS.PROGRESS),
    readNativeJson<LastScene>(KEYS.LAST_SCENE),
    readNativeJson<Partial<ReaderSettings>>(KEYS.SETTINGS),
    readNativeJson<BookmarkItem[]>(KEYS.BOOKMARKS),
  ]);

  const localProgress = loadProgress();
  const mergedFgo: ProgressStore['fgo'] = { ...localProgress.fgo };
  if (nativeProgress?.fgo) {
    for (const [chId, rec] of Object.entries(nativeProgress.fgo)) {
      const existing = mergedFgo[chId];
      if (!existing || (rec.updatedAt ?? 0) > (existing.updatedAt ?? 0)) {
        mergedFgo[chId] = rec;
      }
    }
  }
  const progress: ProgressStore = { fgo: mergedFgo };
  if (Object.keys(mergedFgo).length > 0) {
    try {
      window.localStorage.setItem(KEYS.PROGRESS, JSON.stringify(progress));
    } catch {}
  }

  const localLast = loadLastScene();
  const lastScene =
    nativeLast && (!localLast || (nativeLast.savedAt ?? 0) >= (localLast.savedAt ?? 0))
      ? nativeLast
      : localLast;
  if (lastScene) {
    try {
      window.localStorage.setItem(KEYS.LAST_SCENE, JSON.stringify(lastScene));
    } catch {}
  }

  const settings: ReaderSettings = {
    ...DEFAULT_SETTINGS,
    ...loadSettings(),
    ...(nativeSettings ?? {}),
  };

  const localBookmarks = loadBookmarks();
  const bookmarks =
    Array.isArray(nativeBookmarks) && nativeBookmarks.length >= localBookmarks.length
      ? nativeBookmarks
      : localBookmarks;

  return { progress, lastScene, settings, bookmarks };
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
  stepIndex: number,
  totalSteps?: number
): ProgressStore {
  const store = loadProgress();
  const prev = store.fgo[chapterId] ?? { read: [], updatedAt: 0 };
  store.fgo[chapterId] = {
    ...prev,
    last: sectionIndex,
    checkpoint: { section: sectionIndex, scriptId, stepIndex, totalSteps },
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
