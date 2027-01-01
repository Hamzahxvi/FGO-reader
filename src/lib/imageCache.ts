import type { StoryCatalog } from '../types';
import { resolveBannerUrl, toJpFallbackUrl } from './fgoParser';
import { resolveAndCacheThumbnail } from './mediaCache';

export interface TerminalBackgroundOption {
  id: string;
  name: string;
  url: string;
}

export const TERMINAL_BACKGROUNDS: TerminalBackgroundOption[] = [
  {
    id: '10400',
    name: 'Chaldea Gate',
    url: 'https://static.atlasacademy.io/NA/Back/back10400.png',
  },
  {
    id: '10110',
    name: 'Chaldea Control Room',
    url: 'https://static.atlasacademy.io/NA/Back/back10110.png',
  },
  {
    id: '10310',
    name: 'Chaldea Corridor',
    url: 'https://static.atlasacademy.io/NA/Back/back10310.png',
  },
  {
    id: '10500',
    name: 'My Room',
    url: 'https://static.atlasacademy.io/NA/Back/back10500.png',
  },
];

// Persistent module-level caches outside React state so tab switching is instant
const resolvedUrlCache = new Map<string, string>();
const decodedImageCache = new Map<string, HTMLImageElement>();
const inflightMap = new Map<string, Promise<string | null>>();

export function getCachedImageUrlSync(rawUrl?: string | null): string | null {
  const normalized = resolveBannerUrl(rawUrl ?? undefined);
  if (!normalized) return null;
  return resolvedUrlCache.get(normalized) ?? null;
}

export function resolveAndPreloadImage(rawUrl?: string | null): Promise<string | null> {
  const normalized = resolveBannerUrl(rawUrl ?? undefined);
  if (!normalized) return Promise.resolve(null);

  const existing = resolvedUrlCache.get(normalized);
  if (existing) return Promise.resolve(existing);

  const inflight = inflightMap.get(normalized);
  if (inflight) return inflight;

  const task = (async () => {
    // Always prefer NA English banners over JP banners when available
    const preferredUrl = normalized.includes('/JP/Banner/')
      ? normalized.replace('/JP/Banner/', '/NA/Banner/')
      : normalized;

    const candidates = Array.from(
      new Set(
        [preferredUrl, normalized, toJpFallbackUrl(preferredUrl)].filter((u): u is string =>
          Boolean(u)
        )
      )
    );

    for (const remote of candidates) {
      const uri = await resolveAndCacheThumbnail(remote);
      if (!uri) continue;
      const ok = await decodeImage(uri);
      if (ok) {
        resolvedUrlCache.set(normalized, uri);
        return uri;
      }
    }
    return null;
  })().finally(() => {
    inflightMap.delete(normalized);
  });

  inflightMap.set(normalized, task);
  return task;
}

function decodeImage(url: string): Promise<boolean> {
  const cached = decodedImageCache.get(url);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      decodedImageCache.set(url, img);
      if (typeof img.decode === 'function') {
        img.decode().catch(() => {}).finally(() => resolve(true));
      } else {
        resolve(true);
      }
    };
    img.onerror = () => resolve(false);
    img.src = url;
  });
}

let warmed = false;

/**
 * Eagerly warms the first viewport of banners & Servant icons across all tabs
 * in the background at startup so switching tabs has zero blank flicker.
 */
export function warmLibraryThumbnails(catalog: StoryCatalog): void {
  if (warmed) return;
  warmed = true;

  const mainBanners = catalog.chapters
    .filter((c) => c.category === 'main')
    .slice(0, 12)
    .map((c) => c.bannerUrl);

  const eventBanners = catalog.chapters
    .filter((c) => c.category === 'events')
    .slice(0, 10)
    .map((c) => c.bannerUrl);

  const interludeIcons = catalog.chapters
    .filter((c) => c.category === 'interludes')
    .slice(0, 28)
    .map((c) => c.bannerUrl);

  const queue = [
    ...TERMINAL_BACKGROUNDS.map((b) => b.url),
    ...mainBanners,
    ...eventBanners,
    ...interludeIcons,
  ].filter(Boolean);

  // Batch politely (6 at a time) so startup stays snappy
  (async () => {
    const batchSize = 6;
    for (let i = 0; i < queue.length; i += batchSize) {
      await Promise.all(queue.slice(i, i + batchSize).map((u) => resolveAndPreloadImage(u)));
    }
  })();
}
