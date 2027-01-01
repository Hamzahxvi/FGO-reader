import { gunzipSync, strFromU8 } from 'fflate';
import type { FigureMeta, RawScriptEntry, StoryCatalog } from '../types';

let catalogPromise: Promise<StoryCatalog> | null = null;
let figuresPromise: Promise<Record<string, FigureMeta>> | null = null;
const chunkCache = new Map<string, Promise<Record<string, RawScriptEntry>>>();

async function fetchGzipJson<T>(relativePath: string): Promise<T> {
  const candidates = relativePath.endsWith('.gz')
    ? [relativePath.slice(0, -3), relativePath]
    : [relativePath];

  let res: Response | null = null;
  for (const candidate of candidates) {
    const attempt = await fetch(candidate);
    if (attempt.ok) {
      res = attempt;
      break;
    }
    res = attempt;
  }

  if (!res || !res.ok) {
    throw new Error(`Failed to load bundled data: ${relativePath} (HTTP ${res?.status ?? 0})`);
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  // If the bytes are still gzip-compressed (e.g. web dev/preview), decompress with fflate
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    const decompressed = gunzipSync(buf);
    return JSON.parse(strFromU8(decompressed)) as T;
  }
  return JSON.parse(strFromU8(buf)) as T;
}

export function loadCatalog(): Promise<StoryCatalog> {
  if (!catalogPromise) {
    catalogPromise = fetchGzipJson<StoryCatalog>('./story-data/catalog.json.gz');
  }
  return catalogPromise;
}

export function loadFigures(): Promise<Record<string, FigureMeta>> {
  if (!figuresPromise) {
    figuresPromise = fetchGzipJson<Record<string, FigureMeta>>('./story-data/figures.json.gz').catch(
      () => ({})
    );
  }
  return figuresPromise;
}

export function loadChunk(chunkName: string): Promise<Record<string, RawScriptEntry>> {
  let p = chunkCache.get(chunkName);
  if (!p) {
    p = fetchGzipJson<Record<string, RawScriptEntry>>(`./story-data/chunks/${chunkName}`);
    chunkCache.set(chunkName, p);
  }
  return p;
}
