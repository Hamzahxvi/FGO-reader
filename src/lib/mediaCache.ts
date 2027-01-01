import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import type { MediaMode } from '../types';

const MEDIA_DIR = 'fgo-media';
const WEB_CACHE_NAME = 'fgo-offline-media-v1';
const INDEX_KEY = 'fgo-reader:media-cache-index:v1';

export interface CachedAssetEntry {
  url: string;
  fileName: string;
  bytes: number;
  cachedAt: number;
}

export interface ChapterCacheRecord {
  chapterId: string;
  chapterName: string;
  urls: string[];
  bytes: number;
  cachedAt: number;
}

interface MediaCacheIndex {
  assets: Record<string, CachedAssetEntry>;
  chapters: Record<string, ChapterCacheRecord>;
}

const resolvedUriMemoryCache = new Map<string, string>();

function loadIndex(): MediaCacheIndex {
  try {
    const raw = window.localStorage.getItem(INDEX_KEY);
    if (!raw) return { assets: {}, chapters: {} };
    const parsed = JSON.parse(raw) as MediaCacheIndex;
    return {
      assets: parsed.assets ?? {},
      chapters: parsed.chapters ?? {},
    };
  } catch {
    return { assets: {}, chapters: {} };
  }
}

function saveIndex(idx: MediaCacheIndex): void {
  try {
    window.localStorage.setItem(INDEX_KEY, JSON.stringify(idx));
  } catch {
    // ignore
  }
}

function urlToFileName(url: string): string {
  // Deterministic safe filename preserving extension
  const clean = url.replace(/^https?:\/\//i, '');
  const extMatch = clean.match(/(\.[a-z0-9]{2,5})(?:[?#]|$)/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : '.bin';
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  const slug = clean
    .replace(/[^a-zA-Z0-9]/g, '_')
    .slice(-36);
  return `${hex}_${slug}${ext}`;
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function getCacheStats(): {
  totalAssets: number;
  totalBytes: number;
  chapters: ChapterCacheRecord[];
} {
  const idx = loadIndex();
  const assets = Object.values(idx.assets);
  return {
    totalAssets: assets.length,
    totalBytes: assets.reduce((sum, a) => sum + (a.bytes || 0), 0),
    chapters: Object.values(idx.chapters).sort((a, b) => b.cachedAt - a.cachedAt),
  };
}

export function isChapterCached(chapterId: string): boolean {
  const idx = loadIndex();
  return Boolean(idx.chapters[chapterId]);
}

export async function resolveMediaUrl(
  remoteUrl: string | null,
  mode: MediaMode
): Promise<string | null> {
  if (!remoteUrl || mode === 'text-only') return null;

  const mem = resolvedUriMemoryCache.get(remoteUrl);
  if (mem) return mem;

  const idx = loadIndex();
  const entry = idx.assets[remoteUrl];

  if (entry) {
    if (Capacitor.isNativePlatform()) {
      try {
        const { uri } = await Filesystem.getUri({
          directory: Directory.Data,
          path: `${MEDIA_DIR}/${entry.fileName}`,
        });
        const converted = Capacitor.convertFileSrc(uri);
        resolvedUriMemoryCache.set(remoteUrl, converted);
        return converted;
      } catch {
        // fall through
      }
    } else if ('caches' in window) {
      try {
        const cache = await caches.open(WEB_CACHE_NAME);
        const match = await cache.match(remoteUrl);
        if (match) {
          const blob = await match.blob();
          const objUrl = URL.createObjectURL(blob);
          resolvedUriMemoryCache.set(remoteUrl, objUrl);
          return objUrl;
        }
      } catch {
        // fall through
      }
    }
  }

  if (mode === 'cached-only') return null;
  return remoteUrl;
}

export interface DownloadProgress {
  completed: number;
  total: number;
  bytes: number;
  failed: number;
}

export async function downloadChapterMedia(
  chapterId: string,
  chapterName: string,
  urls: string[],
  onProgress?: (p: DownloadProgress) => void,
  signal?: AbortSignal
): Promise<DownloadProgress> {
  const uniqueUrls = Array.from(new Set(urls.filter(Boolean)));
  const idx = loadIndex();
  let completed = 0;
  let failed = 0;
  let chapterBytes = 0;
  const cachedUrls: string[] = [];

  if (Capacitor.isNativePlatform()) {
    try {
      await Filesystem.mkdir({
        directory: Directory.Data,
        path: MEDIA_DIR,
        recursive: true,
      });
    } catch {
      // directory may already exist
    }
  }

  const webCache = !Capacitor.isNativePlatform() && 'caches' in window
    ? await caches.open(WEB_CACHE_NAME)
    : null;

  for (const url of uniqueUrls) {
    if (signal?.aborted) break;

    if (idx.assets[url]) {
      chapterBytes += idx.assets[url].bytes;
      cachedUrls.push(url);
      completed++;
      onProgress?.({ completed, total: uniqueUrls.length, bytes: chapterBytes, failed });
      continue;
    }

    try {
      const res = await fetch(url, { signal });
      if (!res.ok) {
        failed++;
      } else {
        const buf = await res.arrayBuffer();
        const fileName = urlToFileName(url);
        if (Capacitor.isNativePlatform()) {
          await Filesystem.writeFile({
            directory: Directory.Data,
            path: `${MEDIA_DIR}/${fileName}`,
            data: arrayBufferToBase64(buf),
          });
        } else if (webCache) {
          await webCache.put(url, new Response(buf, { headers: res.headers }));
        }
        idx.assets[url] = {
          url,
          fileName,
          bytes: buf.byteLength,
          cachedAt: Date.now(),
        };
        chapterBytes += buf.byteLength;
        cachedUrls.push(url);
      }
    } catch {
      if (signal?.aborted) break;
      failed++;
    }

    completed++;
    onProgress?.({ completed, total: uniqueUrls.length, bytes: chapterBytes, failed });
  }

  if (cachedUrls.length > 0) {
    idx.chapters[chapterId] = {
      chapterId,
      chapterName,
      urls: cachedUrls,
      bytes: chapterBytes,
      cachedAt: Date.now(),
    };
  }
  saveIndex(idx);
  return { completed, total: uniqueUrls.length, bytes: chapterBytes, failed };
}

export async function clearAllMediaCache(): Promise<void> {
  resolvedUriMemoryCache.clear();
  if (Capacitor.isNativePlatform()) {
    try {
      await Filesystem.rmdir({
        directory: Directory.Data,
        path: MEDIA_DIR,
        recursive: true,
      });
    } catch {
      // ignore if absent
    }
  } else if ('caches' in window) {
    await caches.delete(WEB_CACHE_NAME);
  }
  saveIndex({ assets: {}, chapters: {} });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Resolves a story cover/banner thumbnail from local cache if available,
 * otherwise fetches & caches it silently in the background for offline reuse.
 */
export async function resolveAndCacheThumbnail(remoteUrl: string | null): Promise<string | null> {
  if (!remoteUrl) return null;
  const cached = resolvedUriMemoryCache.get(remoteUrl);
  if (cached) return cached;

  if (!Capacitor.isNativePlatform() && 'caches' in window) {
    try {
      const cache = await caches.open(WEB_CACHE_NAME);
      const match = await cache.match(remoteUrl);
      if (match) {
        const objUrl = URL.createObjectURL(await match.blob());
        resolvedUriMemoryCache.set(remoteUrl, objUrl);
        return objUrl;
      }
      // Background cache populate without blocking initial render
      fetch(remoteUrl)
        .then((res) => {
          if (res.ok) cache.put(remoteUrl, res.clone()).catch(() => {});
        })
        .catch(() => {});
    } catch {
      // ignore
    }
    return remoteUrl;
  }

  // Native Android: check Filesystem cache first, otherwise return remoteUrl and cache in background
  const idx = loadIndex();
  const entry = idx.assets[remoteUrl];
  if (entry) {
    try {
      const { uri } = await Filesystem.getUri({
        directory: Directory.Data,
        path: `${MEDIA_DIR}/${entry.fileName}`,
      });
      const converted = Capacitor.convertFileSrc(uri);
      resolvedUriMemoryCache.set(remoteUrl, converted);
      return converted;
    } catch {
      // fall through
    }
  }

  fetch(remoteUrl)
    .then(async (res) => {
      if (!res.ok) return;
      const buf = await res.arrayBuffer();
      const fileName = urlToFileName(remoteUrl);
      await Filesystem.mkdir({ directory: Directory.Data, path: MEDIA_DIR, recursive: true }).catch(
        () => {}
      );
      await Filesystem.writeFile({
        directory: Directory.Data,
        path: `${MEDIA_DIR}/${fileName}`,
        data: arrayBufferToBase64(buf),
      });
      const curIdx = loadIndex();
      curIdx.assets[remoteUrl] = {
        url: remoteUrl,
        fileName,
        bytes: buf.byteLength,
        cachedAt: Date.now(),
      };
      saveIndex(curIdx);
    })
    .catch(() => {});

  return remoteUrl;
}
