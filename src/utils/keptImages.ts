// ── 收藏室「存进手机」本地图库（2026-07-16 一七八批·用户点名：点收藏=保存到本地，云端那份删掉）──
// 红线：只有真的把字节存到本地成功，调用方才允许删云端——绝不先删后存。
// 四五八批：旧版把最多500张dataURL塞在同一个IDB值里，任意收藏/删除/维修都会整本重写。
// 现在改成“每张一键 + 小索引”；旧整包逐张迁移，索引最后原子提交，避免手机迁移时再次出现大写入峰值。
import { idbAtomicUpdate, idbGet } from './idbStore';
import {
  emptyKeptImageIndex,
  mergeLegacyKeptImageIndex,
  normalizeKeptImageIndex,
  removeFromKeptImageIndex,
  upsertKeptImageIndex,
  type KeptImageIndexState,
} from './keptImageIndex';

export interface KeptImage {
  id: string;
  src: string;
  ts: number;
  keptAt: number;
  aiId: string;
  source: string;
  note?: string;
  local: boolean;
}

const LEGACY_KEY = 'kept-album-images';
const INDEX_KEY = 'kept-album-images-index-v2';
const ITEM_PREFIX = 'kept-album-image-v2:';
const itemKey = (id: string) => `${ITEM_PREFIX}${encodeURIComponent(id)}`;

// 同一标签页内把慢任务的最终落盘排队；真正的“读索引→改单张→写索引”还会由IDB原子事务保护跨标签页并发。
let writeLock: Promise<unknown> = Promise.resolve();
function withAlbumLock<T>(job: () => Promise<T>): Promise<T> {
  const run = writeLock.then(job, job);
  writeLock = run.then(() => undefined, () => undefined);
  return run;
}

function normalizeImage(raw: unknown): KeptImage | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<KeptImage>;
  const id = typeof value.id === 'string' ? value.id.trim() : '';
  const src = typeof value.src === 'string' ? value.src : '';
  if (!id || !src) return null;
  const ts = Number(value.ts);
  const keptAt = Number(value.keptAt);
  return {
    id,
    src,
    ts: Number.isFinite(ts) ? ts : 0,
    keptAt: Number.isFinite(keptAt) && keptAt > 0 ? keptAt : Date.now(),
    aiId: typeof value.aiId === 'string' && value.aiId ? value.aiId : 'companion',
    source: typeof value.source === 'string' && value.source ? value.source : '聊天',
    ...(typeof value.note === 'string' && value.note ? { note: value.note } : {}),
    local: value.local === true || src.startsWith('data:image/'),
  };
}

function legacyFingerprint(item: KeptImage): string {
  // 只留小签名，不在逐张预写后继续攥着整本base64；长度+首尾足够发现旧标签页的覆盖/维修变化。
  const src = item.src;
  return [item.id, item.keptAt, item.ts, item.aiId, item.source, item.note || '', item.local ? 1 : 0, src.length, src.slice(0, 48), src.slice(-48)].join('|');
}

function normalizeLegacyImages(raw: unknown[]): KeptImage[] {
  const seen = new Set<string>();
  const images: KeptImage[] = [];
  for (const value of raw) {
    const image = normalizeImage(value);
    if (!image || seen.has(image.id)) continue;
    seen.add(image.id);
    images.push(image);
  }
  return images;
}

let legacyMigration: Promise<KeptImageIndexState> | null = null;

async function migrateLegacyAlbum(probe: unknown[]): Promise<KeptImageIndexState> {
  // 先逐张写，避免把“旧整包 + 500次结构化克隆”挤在同一个事务峰值里。
  let snapshot = normalizeLegacyImages(probe);
  const stagedFingerprints = new Map<string, string>();
  for (const image of snapshot) {
    // 每张预写前原子检查小索引：旧标签页重新冒出的整包绝不能覆盖新版已经维修/更新的同ID分片。
    const staged = await idbAtomicUpdate([INDEX_KEY], (values) => {
      const current = normalizeKeptImageIndex(values[INDEX_KEY]);
      const blocked = current.items.some((item) => item.id === image.id)
        || current.removed.some((item) => item.id === image.id);
      return blocked
        ? { result: false }
        : { set: { [itemKey(image.id)]: image }, result: true };
    });
    if (staged) stagedFingerprints.set(image.id, legacyFingerprint(image));
  }
  // 主动释放整包引用；最终事务会重新读当前旧键，吸收迁移期间旧页面先写入的最新版本。
  probe = [];
  snapshot = [];

  return idbAtomicUpdate([INDEX_KEY, LEGACY_KEY], (values) => {
    const current = normalizeKeptImageIndex(values[INDEX_KEY]);
    const legacy = Array.isArray(values[LEGACY_KEY]) ? normalizeLegacyImages(values[LEGACY_KEY]) : [];
    if (!Array.isArray(values[LEGACY_KEY])) {
      // 另一个新版标签页已经先完成迁移：只清理本标签页可能预写出的无索引孤儿。
      const indexed = new Set(current.items.map((item) => item.id));
      return {
        del: [...stagedFingerprints.keys()].filter((id) => !indexed.has(id)).map(itemKey),
        result: current,
      };
    }

    const merged = mergeLegacyKeptImageIndex(current, legacy);
    const added = new Set(merged.addedIds);
    const set: Record<string, unknown> = { [INDEX_KEY]: merged.state };
    for (const image of legacy) {
      if (!added.has(image.id)) continue;
      // 迁移途中若旧页面更新了同一项，用最终事务所见的新版覆盖预写；未变化的项无需再次克隆大dataURL。
      if (stagedFingerprints.get(image.id) !== legacyFingerprint(image)) set[itemKey(image.id)] = image;
    }
    return {
      set,
      del: [LEGACY_KEY, ...merged.evictedIds.map(itemKey)],
      result: merged.state,
    };
  });
}

async function loadAlbumIndex(): Promise<KeptImageIndexState> {
  const legacy = await idbGet<unknown>(LEGACY_KEY);
  if (Array.isArray(legacy)) {
    if (!legacyMigration) {
      legacyMigration = migrateLegacyAlbum(legacy).finally(() => { legacyMigration = null; });
    }
    return legacyMigration;
  }
  return normalizeKeptImageIndex(await idbGet(INDEX_KEY));
}

async function getKeptImage(id: string): Promise<KeptImage | null> {
  const cleanId = id.trim();
  if (!cleanId) return null;
  const index = await loadAlbumIndex();
  if (!index.items.some((item) => item.id === cleanId)) return null;
  return normalizeImage(await idbGet(itemKey(cleanId)));
}

export async function listKeptImages(): Promise<KeptImage[]> {
  try {
    const index = await loadAlbumIndex();
    const rows = await Promise.all(index.items.map((entry) => idbGet(itemKey(entry.id))));
    return rows.map(normalizeImage).filter((item): item is KeptImage => !!item);
  } catch { return []; }
}

/** 把任意 src（dataURL 或 http 链接）转成本地 dataURL；下载不了（跨域/过期）返回 null。 */
export async function localizeImageSource(src: string): Promise<string | null> {
  if (src.startsWith('data:')) return src;
  try {
    const blob = await (await fetch(src)).blob();
    if (!blob.type.startsWith('image/')) return null;
    return await new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.onerror = () => rej(r.error);
      r.readAsDataURL(blob);
    });
  } catch { /* 手机直取会被图片站 CORS 拦，下面交给自家服务器只代理这一次 */ }
  try {
    const r = await fetch('/api/image-materialize', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: src }), signal: AbortSignal.timeout(35_000) });
    const d = await r.json().catch(() => ({}));
    return r.ok && typeof d?.dataUrl === 'string' && d.dataUrl.startsWith('data:image/') ? d.dataUrl : null;
  } catch { return null; }
}

/** 压一档（最长边 1280、JPEG 0.86）——收藏是“留作纪念”，清晰度给足但别把 IndexedDB 撑肥。压失败返回原图。 */
async function shrink(dataUrl: string, maxDim = 1280, quality = 0.86): Promise<string> {
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('img'));
      i.src = dataUrl;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    if (scale >= 1 && dataUrl.length < 900_000) return dataUrl;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
    const out = canvas.toDataURL('image/jpeg', quality);
    return out.length > 50 ? out : dataUrl;
  } catch { return dataUrl; }
}

/** 收藏一张图。local=true 表示字节已安全落在本地，梦境图此时才允许删云端那份。 */
export async function keepImage(item: { id: string; src: string; ts: number; aiId: string; source: string; note?: string }): Promise<{ ok: boolean; local: boolean }> {
  try {
    const id = item.id.trim();
    if (!id) return { ok: false, local: false };
    // 网络/压缩慢活留在锁外；预检查只读目标单张，不再把整本相册读进内存。
    const preExisting = await getKeptImage(id);
    if (preExisting?.local && preExisting.src.startsWith('data:image/')) return { ok: true, local: true };
    const data = await localizeImageSource(item.src)
      || (preExisting?.src && preExisting.src !== item.src ? await localizeImageSource(preExisting.src) : null);
    const localizedSrc = data ? await shrink(data) : item.src;

    return await withAlbumLock(async () => {
      await loadAlbumIndex();
      const key = itemKey(id);
      return idbAtomicUpdate([INDEX_KEY, key], (values) => {
        const index = normalizeKeptImageIndex(values[INDEX_KEY] || emptyKeptImageIndex());
        const existing = normalizeImage(values[key]);
        const keepExistingLocal = !data && existing?.local === true && existing.src.startsWith('data:image/');
        const saved: KeptImage = {
          id,
          src: keepExistingLocal ? existing.src : localizedSrc,
          ts: item.ts,
          keptAt: existing?.keptAt || Date.now(),
          aiId: item.aiId,
          source: item.source,
          ...(item.note ? { note: item.note } : {}),
          local: !!data || keepExistingLocal,
        };
        const next = upsertKeptImageIndex(index, { id, keptAt: saved.keptAt });
        return {
          set: { [INDEX_KEY]: next.state, [key]: saved },
          del: next.evictedIds.map(itemKey),
          result: { ok: true, local: saved.local },
        };
      });
    });
  } catch { return { ok: false, local: false }; }
}

async function storeRepair(id: string, src: string): Promise<KeptImage | null> {
  return withAlbumLock(async () => {
    await loadAlbumIndex();
    const key = itemKey(id);
    return idbAtomicUpdate([INDEX_KEY, key], (values) => {
      const index = normalizeKeptImageIndex(values[INDEX_KEY]);
      const current = normalizeImage(values[key]);
      if (!current || !index.items.some((item) => item.id === id)) return { result: null };
      if (current.local && current.src.startsWith('data:image/')) return { result: current };
      const repaired: KeptImage = { ...current, src, local: true };
      return { set: { [key]: repaired }, result: repaired };
    });
  });
}

let repairOnce: Promise<number> | null = null;
/** 每次 App 生命周期只扫一次旧“仅外链收藏”，尽力补成真字节；每张独立写，不再整本重写。 */
export function repairKeptImages(): Promise<number> {
  if (repairOnce) return repairOnce;
  repairOnce = (async () => {
    const targets = (await listKeptImages()).filter((x) => !x.local || !x.src.startsWith('data:image/')).slice(0, 12);
    let repaired = 0;
    for (const image of targets) {
      const data = await localizeImageSource(image.src);
      if (!data) continue;
      const result = await storeRepair(image.id, await shrink(data));
      if (result?.local) repaired++;
    }
    return repaired;
  })().catch(() => 0);
  return repairOnce;
}

export async function removeKeptImage(idValue: string): Promise<void> {
  try {
    const id = idValue.trim();
    if (!id) return;
    await withAlbumLock(async () => {
      await loadAlbumIndex();
      const key = itemKey(id);
      await idbAtomicUpdate([INDEX_KEY], (values) => ({
        set: { [INDEX_KEY]: removeFromKeptImageIndex(normalizeKeptImageIndex(values[INDEX_KEY]), id) },
        del: [key],
        result: undefined,
      }));
    });
  } catch { /* 删不掉就留着 */ }
}

/** 相册某一张加载失败时单独补救，不受“每次生命周期只扫一次”的批量维修闸影响。 */
export async function repairKeptImage(idValue: string): Promise<KeptImage | null> {
  try {
    const id = idValue.trim();
    if (!id) return null;
    const current = await getKeptImage(id);
    if (!current || (current.local && current.src.startsWith('data:image/'))) return null;
    const data = await localizeImageSource(current.src);
    if (!data) return null;
    return await storeRepair(id, await shrink(data));
  } catch { return null; }
}
