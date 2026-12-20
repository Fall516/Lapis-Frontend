import { isDisposablePageCacheKey } from './backupPolicy.ts';
import { inspectQuotaDisplayCaches } from './quotaDisplayCacheCleanup.ts';

type CacheStorage = Pick<Storage, 'length' | 'key' | 'getItem' | 'removeItem'>;
interface CacheEntry { key: string; value: string; bytes: number }

// Manual cleanup is deliberately narrower than legacy quota recovery: require a
// known role namespace and the metadata written by dataCache.setCache. Unknown
// keys and incomplete caches stay untouched, even if their names contain -data-.
export function inspectLocalPageCaches(storage: CacheStorage, roleIds: readonly string[]): CacheEntry[] {
  const prefixes = [...new Set(['companion', ...roleIds].filter(Boolean))].map(id => `${id}-data-`);
  const entries: CacheEntry[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key || !key.endsWith('-meta') || !isDisposablePageCacheKey(key)
      || !prefixes.some(prefix => key.startsWith(prefix))) continue;
    const metaValue = storage.getItem(key);
    let meta: { version?: number; timestamp?: number } | null;
    try { meta = JSON.parse(metaValue || 'null'); } catch { continue; }
    if (!meta || meta.version !== 1 || !Number.isFinite(meta.timestamp) || meta.timestamp! < 0) continue;
    const bodyKey = key.slice(0, -5);
    const body = storage.getItem(bodyKey);
    if (body === null) continue;
    for (const [name, value] of [[bodyKey, body], [key, metaValue!]]) {
      entries.push({ key: name, value, bytes: (name.length + value.length) * 2 });
    }
  }
  return [...entries, ...inspectQuotaDisplayCaches(storage)];
}

export function clearLocalPageCaches(storage: CacheStorage, roleIds: readonly string[]) {
  let removedKeys = 0;
  let freedBytes = 0;
  try {
    const entries = inspectLocalPageCaches(storage, roleIds);
    for (let i = 0; i < entries.length;) {
      const pair = entries.slice(i, i + (entries[i + 1]?.key === `${entries[i].key}-meta` ? 2 : 1));
      i += pair.length;
      // Preserve both body and metadata if another tab has replaced either.
      if (pair.some(entry => storage.getItem(entry.key) !== entry.value)) continue;
      for (const entry of pair) {
        storage.removeItem(entry.key);
        if (storage.getItem(entry.key) !== null) throw new Error('Cache removal was not retained');
        removedKeys++;
        freedBytes += entry.bytes;
      }
    }
    return { ok: true as const, removedKeys, freedBytes };
  } catch {
    return { ok: false as const, removedKeys, freedBytes };
  }
}
