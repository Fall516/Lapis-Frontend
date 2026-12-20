export const KEPT_IMAGE_LIMIT = 500;
export const KEPT_IMAGE_TOMBSTONE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface KeptImageIndexEntry {
  id: string;
  keptAt: number;
}

export interface KeptImageTombstone {
  id: string;
  removedAt: number;
}

export interface KeptImageIndexState {
  version: 2;
  items: KeptImageIndexEntry[];
  removed: KeptImageTombstone[];
}

const cleanId = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const cleanTime = (value: unknown, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export function emptyKeptImageIndex(): KeptImageIndexState {
  return { version: 2, items: [], removed: [] };
}

export function normalizeKeptImageIndex(raw: unknown, now = Date.now()): KeptImageIndexState {
  if (!raw || typeof raw !== 'object') return emptyKeptImageIndex();
  const input = raw as { items?: unknown; removed?: unknown };
  const seen = new Set<string>();
  const items: KeptImageIndexEntry[] = [];
  for (const row of Array.isArray(input.items) ? input.items : []) {
    const value = row as { id?: unknown; keptAt?: unknown };
    const id = cleanId(value?.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    items.push({ id, keptAt: cleanTime(value?.keptAt) });
    if (items.length >= KEPT_IMAGE_LIMIT) break;
  }
  const removedSeen = new Set<string>();
  const removed: KeptImageTombstone[] = [];
  for (const row of Array.isArray(input.removed) ? input.removed : []) {
    const value = row as { id?: unknown; removedAt?: unknown };
    const id = cleanId(value?.id);
    const removedAt = cleanTime(value?.removedAt);
    if (!id || removedSeen.has(id) || seen.has(id) || !removedAt || now - removedAt > KEPT_IMAGE_TOMBSTONE_TTL_MS) continue;
    removedSeen.add(id);
    removed.push({ id, removedAt });
    if (removed.length >= KEPT_IMAGE_LIMIT) break;
  }
  return { version: 2, items, removed };
}

export function mergeLegacyKeptImageIndex(
  current: KeptImageIndexState,
  legacy: Array<{ id: string; keptAt?: number }>,
  now = Date.now(),
): { state: KeptImageIndexState; addedIds: string[]; evictedIds: string[] } {
  const state = normalizeKeptImageIndex(current, now);
  const known = new Set(state.items.map((item) => item.id));
  const removed = new Set(state.removed.map((item) => item.id));
  const addedIds: string[] = [];
  const additions: KeptImageIndexEntry[] = [];
  for (const row of legacy) {
    const id = cleanId(row?.id);
    if (!id || known.has(id) || removed.has(id)) continue;
    known.add(id);
    addedIds.push(id);
    additions.push({ id, keptAt: cleanTime(row?.keptAt, now) });
  }
  const order = new Map<string, number>();
  [...additions, ...state.items].forEach((item, index) => order.set(item.id, index));
  // 首次迁移必须保留旧相册肉眼所见的顺序（旧版升级外链时会移到最前，但keptAt仍是原收藏时间）。
  // 已有V2索引时才按时间把旧标签页新冒出的条目与当前顺序合并。
  const merged = state.items.length === 0
    ? additions
    : [...state.items, ...additions]
      .sort((a, b) => b.keptAt - a.keptAt || (order.get(a.id) || 0) - (order.get(b.id) || 0));
  const items = merged.slice(0, KEPT_IMAGE_LIMIT);
  const kept = new Set(items.map((item) => item.id));
  return {
    state: { ...state, items },
    addedIds: addedIds.filter((id) => kept.has(id)),
    evictedIds: merged.slice(KEPT_IMAGE_LIMIT).map((item) => item.id),
  };
}

export function upsertKeptImageIndex(
  current: KeptImageIndexState,
  entry: KeptImageIndexEntry,
  now = Date.now(),
): { state: KeptImageIndexState; evictedIds: string[] } {
  const state = normalizeKeptImageIndex(current, now);
  const id = cleanId(entry.id);
  if (!id) return { state, evictedIds: [] };
  const items = [{ id, keptAt: cleanTime(entry.keptAt, now) }, ...state.items.filter((item) => item.id !== id)];
  return {
    state: {
      ...state,
      items: items.slice(0, KEPT_IMAGE_LIMIT),
      removed: state.removed.filter((item) => item.id !== id),
    },
    evictedIds: items.slice(KEPT_IMAGE_LIMIT).map((item) => item.id),
  };
}

export function removeFromKeptImageIndex(
  current: KeptImageIndexState,
  idValue: string,
  now = Date.now(),
): KeptImageIndexState {
  const state = normalizeKeptImageIndex(current, now);
  const id = cleanId(idValue);
  if (!id) return state;
  return {
    ...state,
    items: state.items.filter((item) => item.id !== id),
    removed: [{ id, removedAt: now }, ...state.removed.filter((item) => item.id !== id)].slice(0, KEPT_IMAGE_LIMIT),
  };
}
