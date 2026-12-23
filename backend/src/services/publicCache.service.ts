/**
 * Campteen — Public Catalog & Binary Image Micro-Cache
 *
 * Strictly caches ONLY public, non-PII read-only endpoints:
 * - GET /api/v2/public/establishments (short TTL, invalidated on mutations)
 * - GET /api/v2/public/establishments/:id/menu (short TTL, invalidated per canteen)
 * - GET /api/v2/public/media/:imageId (immutable binary Buffer + ETag LRU cache)
 *
 * Never stores authenticated user data, orders, balances, or tokens.
 */

interface CacheEntry<T> {
  value: T;
  etag: string;
  expiresAt: number;
}

interface MediaCacheEntry {
  mimeType: string;
  buffer: Buffer;
  etag: string;
  bytes: number;
}

const PUBLIC_CATALOG_TTL_MS = 25_000;
const MAX_MEDIA_CACHE_BYTES = 6 * 1024 * 1024;
const MAX_MEDIA_CACHE_ITEMS = 32;

const catalogCache = new Map<string, CacheEntry<unknown>>();
const mediaCache = new Map<string, MediaCacheEntry>();
let mediaCacheBytes = 0;

export function getPublicCacheEntry<T>(key: string): CacheEntry<T> | null {
  const entry = catalogCache.get(key) as CacheEntry<T> | undefined;
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    catalogCache.delete(key);
    return null;
  }
  return entry;
}

export function setPublicCacheEntry<T>(
  key: string,
  value: T,
  etagSeed: string
): CacheEntry<T> {
  const entry: CacheEntry<T> = {
    value,
    etag: `"pub-${etagSeed}"`,
    expiresAt: Date.now() + PUBLIC_CATALOG_TTL_MS,
  };
  catalogCache.set(key, entry);
  return entry;
}

export function invalidatePublicCatalogCache(canteenId?: string | null): void {
  for (const key of Array.from(catalogCache.keys())) {
    if (
      key.startsWith("est:") ||
      !canteenId ||
      key === `menu:${canteenId}`
    ) {
      catalogCache.delete(key);
    }
  }
}

export function getMediaCacheEntry(imageId: string): MediaCacheEntry | null {
  const entry = mediaCache.get(imageId);
  if (!entry) return null;
  // Refresh LRU recency
  mediaCache.delete(imageId);
  mediaCache.set(imageId, entry);
  return entry;
}

export function setMediaCacheEntry(
  imageId: string,
  mimeType: string,
  buffer: Buffer,
  etag: string
): void {
  if (buffer.byteLength > MAX_MEDIA_CACHE_BYTES) return;
  const prev = mediaCache.get(imageId);
  if (prev) {
    mediaCacheBytes -= prev.bytes;
    mediaCache.delete(imageId);
  }
  while (
    (mediaCache.size >= MAX_MEDIA_CACHE_ITEMS ||
      mediaCacheBytes + buffer.byteLength > MAX_MEDIA_CACHE_BYTES) &&
    mediaCache.size > 0
  ) {
    const oldestKey = mediaCache.keys().next().value;
    if (!oldestKey) break;
    const removed = mediaCache.get(oldestKey);
    if (removed) mediaCacheBytes -= removed.bytes;
    mediaCache.delete(oldestKey);
  }
  mediaCache.set(imageId, {
    mimeType,
    buffer,
    etag,
    bytes: buffer.byteLength,
  });
  mediaCacheBytes += buffer.byteLength;
}
