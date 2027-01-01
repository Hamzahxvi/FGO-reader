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
    url: './thumbs/bg/10400.jpg',
  },
  {
    id: '10110',
    name: 'Chaldea Control Room',
    url: './thumbs/bg/10110.jpg',
  },
  {
    id: '10310',
    name: 'Chaldea Corridor',
    url: './thumbs/bg/10310.jpg',
  },
  {
    id: '10500',
    name: 'My Room',
    url: './thumbs/bg/10500.jpg',
  },
];

// Persistent module-level caches outside React state so tab switching is instant
const resolvedUrlCache = new Map<string, string>();
const decodedImageCache = new Map<string, HTMLImageElement>();
const inflightMap = new Map<string, Promise<string | null>>();

export function getCachedImageUrlSync(rawUrl?: string | null): string | null {
  const normalized = resolveBannerUrl(rawUrl ?? undefined);
  if (!normalized) return null;
  // Local bundled assets resolve synchronously in 0ms
  if (normalized.startsWith('./')) return normalized;
  return resolvedUrlCache.get(normalized) ?? null;
}

export function resolveAndPreloadImage(rawUrl?: string | null): Promise<string | null> {
  const normalized = resolveBannerUrl(rawUrl ?? undefined);
  if (!normalized) return Promise.resolve(null);
  if (normalized.startsWith('./')) return Promise.resolve(normalized);

  const existing = resolvedUrlCache.get(normalized);
  if (existing) return Promise.resolve(existing);

  const inflight = inflightMap.get(normalized);
  if (inflight) return inflight;

  const task = (async () => {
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
