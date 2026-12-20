import { idbAtomicUpdate } from './idbStore.ts';
import { KEPT_IMAGE_LIMIT } from './keptImageIndex.ts';

const INDEX = 'kept-album-images-index-v2';
const LEGACY = 'kept-album-images';
const PREFIX = 'kept-album-image-v2:';
const itemKey = (id: string) => `${PREFIX}${encodeURIComponent(id)}`;
const object = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value);
const fail = (): never => { throw new Error('收藏相册索引或原件不完整，未改动现有相册'); };

export const isKeptImageBackupKey = (key: string): boolean => key === INDEX || key === LEGACY || key.startsWith(PREFIX);

function rows(value: unknown): Record<string, any>[] {
  if (!Array.isArray(value)) return fail();
  const seen = new Set<string>();
  for (const row of value) {
    if (!object(row) || typeof row.id !== 'string' || !row.id || row.id.trim() !== row.id || seen.has(row.id)) fail();
    seen.add(row.id);
  }
  return value;
}

function index(value: unknown): Record<string, any> {
  if (value === undefined) return { version: 2, items: [], removed: [] };
  if (!object(value) || value.version !== 2) return fail();
  rows(value.items); rows(value.removed);
  return value;
}

/** Compute the complete album mutation before writing anything. Existing originals win conflicts. */
export function planKeptImageBackupRestore(archive: Record<string, any>, current: Record<string, any>) {
  const incoming = index(archive[INDEX]);
  const existing = index(current[INDEX]);
  const oldRows = current[LEGACY] === undefined ? [] : rows(current[LEGACY]);
  const newRows = archive[LEGACY] === undefined ? [] : rows(archive[LEGACY]);
  const oldLegacy = new Map(oldRows.map((row) => [row.id, row]));
  const removed = new Set<string>(existing.removed.map((row: any) => row.id));
  const active = new Map<string, Record<string, any>>(existing.items.map((row: any) => [row.id, row]));
  const set: Record<string, unknown> = Object.create(null);
  let added = 0, retained = 0, deleted = 0;
  for (const [key, value] of Object.entries(archive)) {
    if (!key.startsWith(PREFIX)) continue;
    if (!object(value) || typeof value.id !== 'string' || itemKey(value.id) !== key || typeof value.src !== 'string' || !value.src) fail();
    if (current[key] !== undefined || oldLegacy.has(value.id)) { retained++; continue; }
    if (removed.has(value.id)) { deleted++; continue; }
    set[key] = value; added++;
  }
  for (const row of incoming.items) {
    if (active.has(row.id)) continue;
    if (removed.has(row.id)) { deleted++; continue; }
    const key = itemKey(row.id);
    const original = current[key] ?? oldLegacy.get(row.id) ?? set[key];
    if (!object(original) || original.id !== row.id || typeof original.src !== 'string' || !original.src) fail();
    // A target legacy original wins over an incoming fragment with the same id. Materialize it
    // before adding the v2 index entry, so a later legacy migration cannot leave an index orphan.
    if (current[key] === undefined && oldLegacy.has(row.id)) set[key] = original;
    active.set(row.id, oldLegacy.has(row.id) ? { ...row, keptAt: original.keptAt } : row);
  }
  const legacy = new Map(oldRows.map((row) => [row.id, row]));
  for (const row of newRows) {
    if (typeof row.src !== 'string' || !row.src) fail();
    if (!legacy.has(row.id)) { legacy.set(row.id, row); added++; }
  }
  const visibleIds = new Set([...active.keys(), ...legacy.keys()].filter((id) => !removed.has(id)));
  if (visibleIds.size > KEPT_IMAGE_LIMIT) {
    throw new Error(`收藏相册合并后超过 ${KEPT_IMAGE_LIMIT} 张，未裁剪照片、未改动现有相册；请保留备份后另选空设备恢复`);
  }
  if (archive[INDEX] !== undefined) {
    const tombstones = new Map<string, Record<string, any>>(incoming.removed.map((row: any) => [row.id, row]));
    for (const row of existing.removed) tombstones.set(row.id, row);
    for (const id of visibleIds) tombstones.delete(id);
    set[INDEX] = { ...incoming, ...existing, items: [...active.values()], removed: [...tombstones.values()] };
  }
  if (archive[LEGACY] !== undefined) set[LEGACY] = [...legacy.values()];
  const warnings: string[] = [];
  if (retained) warnings.push(`收藏相册 ${retained} 张同编号现有原件保持原样，备份未覆盖它们`);
  if (deleted) warnings.push('收藏相册保留了本机已有的删除记录，部分旧备份照片未重新加入');
  return { set, added, warnings };
}

export async function restoreKeptImageBackup(archive: Record<string, any>): Promise<{ added: number; warnings: string[] }> {
  if (!Object.keys(archive).some(isKeptImageBackupKey)) return { added: 0, warnings: [] };
  const incoming = index(archive[INDEX]);
  const keys = [INDEX, LEGACY, ...Object.keys(archive).filter((key) => key.startsWith(PREFIX)), ...incoming.items.map((row: any) => itemKey(row.id))];
  return idbAtomicUpdate(keys, (current) => {
    const result = planKeptImageBackupRestore(archive, current);
    return { set: result.set, result: { added: result.added, warnings: result.warnings } };
  });
}
