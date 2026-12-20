import { buildStickerContext, STICKER_FILE_RE, type Sticker } from './stickerFormat.ts';
import { prepareChatImage } from './image.ts';
import { idbAtomicUpdate, idbGet, idbSet } from './idbStore.ts';
import { prepareFirstStickerSend } from './stickerFirstSend.ts';
import { vaultChatArtifacts } from './chatArtifacts.ts';
import { CLIENT_ERROR_ENDPOINT, createClientErrorGate } from './clientErrorReport.ts';

const cache = new Map<string, { at: number; items: Sticker[] }>();
const libraryKey = (aiId: string) => `sticker-library:${aiId}`;
const keepLibrary = (aiId: string, items: Sticker[]) => {
  const row = { at: Date.now(), items };
  cache.set(aiId, row);
  void idbSet(libraryKey(aiId), row).catch(() => {});
};

// ── E窗口（2026-09-10）·目录=当前有效库：短 TTL + 事件失效 + 本机删除痕迹 ──
// 老问题：non-fresh 缓存（内存/IDB）无有效期、更新事件只在本窗口，目录会把已删表情
// 继续喂给模型（"删了还会用"）。现在：内存/IDB 行超过 STICKER_LIBRARY_TTL_MS 就重取；
// 窗口聚焦（focus/visibilitychange，跨标签页/跨设备回来的自然触点）与 pgy:stickers-updated
// 一律作废内存层；离线或请求失败时退回过期缓存不报错。删除记忆用 localStorage 痕迹
// （跨窗口共享）：DELETE 成功那一刻起，本机每次读取都把这张图从目录里过滤掉，直到
// 服务器应答不再含它。
export const STICKER_LIBRARY_TTL_MS = 90_000;
const REMOVED_MAX = 50;
const removedKey = (aiId: string) => `sticker-removed:${aiId}`;

function localRemovedIds(aiId: string): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const rows = JSON.parse(localStorage.getItem(removedKey(aiId)) || '[]');
    if (!Array.isArray(rows)) return new Set();
    return new Set(rows.filter((row) => row && typeof row.id === 'string').map((row) => String(row.id)));
  } catch { return new Set(); }
}
function writeLocalRemovedIds(aiId: string, ids: Iterable<string>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(removedKey(aiId), JSON.stringify([...ids].slice(-REMOVED_MAX).map((id) => ({ id }))));
  } catch { /* 存不下也不影响本次会话的过滤 */ }
}
function rememberLocallyRemoved(aiId: string, id: string): void {
  const ids = localRemovedIds(aiId); ids.add(id); writeLocalRemovedIds(aiId, ids);
}
function forgetLocallyRemoved(aiId: string, id: string): void {
  const ids = localRemovedIds(aiId); if (!ids.delete(id)) return; writeLocalRemovedIds(aiId, ids);
}
/** 服务器应答里已经不含的 id，本机删除痕迹可以清掉；仍含的保留（删除还没落库时继续挡住）。 */
function settleLocalRemovedIds(aiId: string, items: Sticker[]): void {
  const ids = localRemovedIds(aiId);
  if (!ids.size) return;
  const present = new Set(items.map((item) => item?.id));
  for (const id of ids) if (!present.has(id)) ids.delete(id);
  writeLocalRemovedIds(aiId, ids);
}
const libraryRowFresh = (row: { at?: number } | undefined, now = Date.now()) => !!row && now - (Number(row.at) || 0) < STICKER_LIBRARY_TTL_MS;
const visibleItems = (aiId: string, items: Sticker[]): Sticker[] => {
  const removed = localRemovedIds(aiId);
  return removed.size ? items.filter((item) => !removed.has(item?.id)) : items;
};
async function fetchLibrary(aiId: string): Promise<Sticker[]> {
  const body = await request(`/api/stickers?aiId=${encodeURIComponent(aiId)}`);
  const items: Sticker[] = Array.isArray(body.items) ? body.items : [];
  keepLibrary(aiId, items);
  settleLocalRemovedIds(aiId, items);
  return items;
}
/** 内存层作废（focus / visibilitychange / 跨窗口更新事件共用；IDB 是共享层，不动）。 */
export function invalidateStickerLibraryCache(aiId?: string): void {
  if (aiId) cache.delete(aiId); else cache.clear();
}
const notifyStickersUpdated = (aiId: string, shared = false) => {
  window.dispatchEvent(new CustomEvent('pgy:stickers-updated', { detail: { aiId, shared, local: true } }));
};
if (typeof window !== 'undefined') {
  window.addEventListener('pgy:stickers-updated', (event: Event) => {
    const detail = (event as CustomEvent).detail as { aiId?: string; local?: boolean } | undefined;
    // 本窗口自己的写入已经同步过内存/IDB，再清内存只会让 IDB 旧行短暂回闪。
    if (!detail?.local) invalidateStickerLibraryCache(detail?.aiId);
  });
  window.addEventListener('focus', () => invalidateStickerLibraryCache());
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) invalidateStickerLibraryCache(); });
  }
}
type Annotation = { id: string; recognitionId: string; description: string; meaning: string };
const pendingKey = (aiId: string) => `sticker-annotations:${aiId}`;
const flushing = new Map<string, Promise<void>>();
const syncIssues = new Map<string, string>();
export const stickerSyncIssue = (aiId: string) => syncIssues.get(aiId) || '';
export function flushStickerAnnotations(aiId: string): Promise<void> {
  const existing = flushing.get(aiId);
  if (existing) return existing;
  const work = (async () => {
    const key = pendingKey(aiId);
    for (;;) {
      const pending = await idbGet<Record<string, Annotation>>(key) || {};
      if (!Object.keys(pending).length) break;
      for (const [nonce, annotation] of Object.entries(pending)) {
        try { await request(`/api/stickers/${annotation.id}`, { method: 'PATCH', body: JSON.stringify({ ...annotation, aiId }) }); }
        catch (e: any) {
          // 手动重试后的旧批注、格式错误不能堵住后续正确批注；原文仍保留在聊天。
          if (![400, 404, 409, 422].includes(e.status)) throw e;
        }
        await idbAtomicUpdate([key], (values) => {
          const next = { ...(values[key] as Record<string, Annotation> || {}) };
          delete next[nonce]; return { set: { [key]: next }, result: undefined };
        });
        cache.delete(aiId);
      }
    }
    syncIssues.delete(aiId);
  })().catch((e) => { syncIssues.set(aiId, `批注已保存在本机，尚未同步：${e.message}。恢复后重新打开表情库会继续保存，不需要重新识别。`); throw e; }).finally(() => flushing.delete(aiId));
  flushing.set(aiId, work);
  return work;
}
async function request(path: string, init?: RequestInit) {
  const response = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json', ...init?.headers }, signal: AbortSignal.timeout(20000) });
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error(body.error || '表情包请求失败'), { status: response.status });
  return body;
}
export async function listStickers(aiId: string, fresh = false): Promise<Sticker[]> {
  if (fresh) await flushStickerAnnotations(aiId).catch(() => {});
  const old = cache.get(aiId);
  if (!fresh && libraryRowFresh(old)) return visibleItems(aiId, old!.items);
  if (!fresh) {
    // 内存行过期时把 IDB（跨窗口共享层）也读出来，取较新的那份；仍过期才回服务器。
    let saved: { at: number; items: Sticker[] } | undefined = old && Array.isArray(old.items) ? old : undefined;
    const stored = await idbGet<{ at: number; items: Sticker[] }>(libraryKey(aiId)).catch(() => undefined);
    if (stored && Array.isArray(stored.items) && (!saved || (Number(stored.at) || 0) > (Number(saved.at) || 0))) saved = stored;
    if (saved && Array.isArray(saved.items)) {
      cache.set(aiId, saved);
      if (libraryRowFresh(saved)) return visibleItems(aiId, saved.items);
      try { return visibleItems(aiId, await fetchLibrary(aiId)); }
      catch { return visibleItems(aiId, saved.items); } // 离线/请求失败：退回过期缓存，目录照常带一轮
    }
  }
  return visibleItems(aiId, await fetchLibrary(aiId));
}
export async function chatStickerContext(aiId: string, text: string): Promise<string> {
  try { return buildStickerContext(await listStickers(aiId), text); } catch { return ''; }
}
export async function deleteSticker(aiId: string, id: string): Promise<void> {
  await request(`/api/stickers/${id}`, { method: 'DELETE', body: JSON.stringify({ aiId }) });
  rememberLocallyRemoved(aiId, id);
  const current = cache.get(aiId)?.items;
  if (current) keepLibrary(aiId, current.filter((item) => item.id !== id));
  // 内存缓存缺失时（新窗口/已过期）IDB 行也必须过滤，否则新标签页/重启会把已删条目读回来。
  await idbAtomicUpdate([libraryKey(aiId)], (values) => {
    const row = values[libraryKey(aiId)] as { at?: number; items?: Sticker[] } | undefined;
    if (!row || !Array.isArray(row.items)) return { result: undefined };
    const items = row.items.filter((item) => item?.id !== id);
    if (items.length === row.items.length) return { result: undefined };
    return { set: { [libraryKey(aiId)]: { ...row, items } }, result: undefined };
  }).catch(() => {});
  notifyStickersUpdated(aiId, true);
}
export async function patchSticker(aiId: string, id: string, update: Record<string, unknown>): Promise<Sticker & { claimed?: boolean; claimedNew?: boolean }> {
  const body = await request(`/api/stickers/${id}`, { method: 'PATCH', body: JSON.stringify({ ...update, aiId }) });
  const current = cache.get(aiId)?.items;
  if (current) keepLibrary(aiId, current.map((item) => item.id === id ? { ...item, ...body.item } : item));
  notifyStickersUpdated(aiId);
  return body.item;
}
export async function uploadSticker(aiId: string, file: File): Promise<Sticker> {
  if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) throw new Error('请选择 PNG、JPEG、GIF 或 WebP 图片');
  if (file.size > 4 * 1024 * 1024) throw new Error(`${file.name} 超过 4MB`);
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(new Error('图片读取失败')); r.readAsDataURL(file);
  });
  const body = await request('/api/stickers', { method: 'POST', body: JSON.stringify({ aiId, name: file.name, dataUrl }) });
  forgetLocallyRemoved(aiId, body.item.id); // 明确重新添加：本机删除痕迹作废
  const current = cache.get(aiId)?.items || [];
  keepLibrary(aiId, [...current.filter((item) => item.id !== body.item.id), body.item]);
  return body.item;
}
export async function prepareStickerSend(aiId: string, text: string, messageId: string, canRead?: () => Promise<boolean>) {
  return prepareFirstStickerSend(text, messageId, {
    canRead,
    release: (item, messageId) => patchSticker(aiId, item.id, { cancelRecognition: true, recognitionId: item.recognitionId, messageId }),
    recover: async (item) => {
      // 只补取原请求已有结果，不重问模型；旧版自动批注凭nonce反查原消息。
      let prior = item;
      if (!prior.recognitionMessageId) {
        const { useChatStore } = await import('../stores/chatStore');
        const original = useChatStore.getState().messages.find((m) => m.role === 'user' && !m.roomId && (m.aiId || 'companion') === aiId && m.content.includes(`|${prior.recognitionId}|`));
        if (original) prior = await patchSticker(aiId, item.id, { bindMessageId: original.id, recognitionId: item.recognitionId });
      }
      if (!prior.recognitionMessageId) return prior;
      const response = await fetch(`/api/chat/request/${encodeURIComponent(prior.recognitionMessageId)}`, { cache: 'no-store', signal: AbortSignal.timeout(5000) }).catch(() => null);
      if (!response?.ok) return { ...prior, firstImageRetryAllowed: response?.status === 404 && !!prior.recognitionClaimedAt && Date.now() - prior.recognitionClaimedAt < 5 * 60_000 };
      const result = await response.json();
      const row = result.request;
      const firstImageRetryAllowed = row?.aiId === aiId && row.retryablePreflight === true && !row.recoverySealed && Number(row.attempts) - Number(row.preflightAttempts || 0) === 0;
      if (result.completion?.aiId !== aiId) return { ...prior, firstImageRetryAllowed };
      const completedText = vaultChatArtifacts(String(result.completion?.content || '')).text;
      for (const match of completedText.matchAll(/[\[【]表情批注[:：]([^\]】]+)[\]】]/g)) {
        const parts = match[1].split('|');
        if (parts[0]?.trim() === item.id && parts[1]?.trim() === item.recognitionId) {
          await saveStickerAnnotation(aiId, parts);
          return (await listStickers(aiId, true)).find((s) => s.id === item.id) || prior;
        }
      }
      return { ...prior, firstImageRetryAllowed };
    },
    list: () => listStickers(aiId, true),
    claim: (item, messageId) => patchSticker(aiId, item.id, { recognize: true, claimId: crypto.randomUUID(), messageId }),
    image: async (item) => {
      const response = await fetch(`/sticker-image/${item.id}`, { signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error('表情原图读取失败，请重试这条消息');
      const blob = await response.blob();
      return prepareChatImage(new File([blob], item.name, { type: blob.type }));
    },
  });
}
export async function saveStickerAnnotation(aiId: string, parts: string[]): Promise<void> {
  const [id, recognitionId, description, ...meaningParts] = parts;
  if (!STICKER_FILE_RE.test(id?.trim() || '') || !/^[a-f0-9-]{36}$/.test(recognitionId?.trim() || '') || !description?.trim() || !meaningParts.join('').trim()) throw new Error('表情批注缺少有效编号、画面或含义，请在待批注中查看');
  const claimedUnderstanding = `${description} ${meaningParts.join('；')}`;
  if (/(?:没|未|无法|不能|看不(?:到|见|清)|未能).{0,12}(?:看到|看见|识别|读取|画面|图片|图像)|(?:根据|基于).{0,16}(?:说明|文字|文件名|推测|猜测)|(?:实际画面|原图).{0,10}(?:没|未|无法|不能)/i.test(claimedUnderstanding)) {
    await patchSticker(aiId, id.trim(), { rejectRecognition: true, recognitionId: recognitionId.trim() }).catch(() => {});
    throw new Error('角色没有看见表情实际画面，本次推测没有保存；下次发送会重新附上原图');
  }
  const key = pendingKey(aiId), nonce = recognitionId.trim();
  const annotation = { id: id.trim(), recognitionId: nonce, description, meaning: meaningParts.join('；') };
  await idbAtomicUpdate([key], (values) => ({ set: { [key]: { ...(values[key] as Record<string, Annotation> || {}), [nonce]: annotation } }, result: undefined }));
  await flushStickerAnnotations(aiId);
  notifyStickersUpdated(aiId);
}

// ── E窗口（2026-09-10）·投递侧硬兜底：库外表情图片标签整段剔除 ──
// 结算处是同步路径（claude_event 的 result 分支不 await），这里只读同步的「当前有效库」
// 快照（由发送时的目录构建刷新）。没有任何本地目录行（冷启动/新设备首条回复、恢复路径
// 从未构建过目录）时才 fail-open：一个字不动，宁可少剔也不误删合法贴纸。只要本地有行
// ——哪怕已过期——发送时目录必被构建过，模型不可能引用目录之外的贴纸，此时按行剔。
// 剔除按 /sticker-image/<32hex>.<ext> 的图片/链接两种 Markdown 整段、裸地址与表情批注
// 原型匹配；其它图片（上传图、外链图、代码里的引用）一律不受影响。
export function stickerLibraryIdSnapshot(aiId: string): Set<string> | null {
  const row = cache.get(aiId);
  if (!row || !Array.isArray(row.items)) return null;
  const removed = localRemovedIds(aiId);
  const ids = new Set<string>();
  for (const item of row.items) if (item && typeof item.id === 'string' && !removed.has(item.id)) ids.add(item.id);
  return ids;
}

/** 纯函数（供测试）：整段剔除不在 availableIds 里的表情引用，返回剔除的 id（去重）。 */
export function stripUnavailableStickerImages(text: string, availableIds: ReadonlySet<string>): { text: string; removed: string[] } {
  const removed: string[] = [];
  const keep = (id: string) => availableIds.has(id);
  const next = String(text || '')
    // 图片与普通链接两种 Markdown 形态：模型把图片写成链接时，用户看到的正是"一串代码+文字描述"。
    .replace(/!?\[([^\]\r\n]{0,1200})\]\(\/sticker-image\/([a-f0-9]{32}\.(?:png|jpg|webp|gif))\)/g, (whole, _alt, id: string) => {
      if (keep(id)) return whole;
      removed.push(id);
      return '';
    })
    // 表情批注文本原型：引用 id 不在库内时整条剥掉（模型从历史复读时会原样重发这条代码）。
    .replace(/[[【]表情批注[:：]([a-f0-9]{32}\.(?:png|jpg|webp|gif))[|｜][^\]】]{0,600}[\]】]/g, (whole, id: string) => {
      if (keep(id)) return whole;
      removed.push(id);
      return '';
    })
    // 裸的 /sticker-image/<id> 地址：不在库内就只剥地址本身，周边文字原样保留。
    .replace(/\/sticker-image\/([a-f0-9]{32}\.(?:png|jpg|webp|gif))/g, (whole, id: string) => {
      if (keep(id)) return whole;
      removed.push(id);
      return '';
    });
  return { text: next.replace(/\n{3,}/g, '\n\n'), removed: [...new Set(removed)] };
}

const stickerStripGate = createClientErrorGate({ dedupeMs: 0, windowMs: 60_000, maxPerWindow: 8 });
// 与 clientErrorReport.detectAppVersion 同法但独立实现（那边是模块私有，不为一个诊断口改上报模块）。
function detectStickerAppVersion(): string {
  try {
    for (const el of document.querySelectorAll('script[src]')) {
      const m = (el as HTMLScriptElement).src.match(/index-[A-Za-z0-9_-]+\.js/);
      if (m) return m[0];
    }
  } catch { /* dev/测试环境 */ }
  return 'dev';
}
function reportOutOfLibraryStickers(aiId: string, removed: string[]): void {
  try {
    if (typeof window === 'undefined') return; // node 测试环境整体静默
    if (!stickerStripGate.admit(`sticker-out-of-library|${aiId}`)) return;
    void window.fetch(CLIENT_ERROR_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        k: 'error',
        // 固定消息头：服务端按签名合并只涨计数，这行本身就是频率统计。
        m: 'sticker-out-of-library: removed sticker image that is not in the current library',
        s: `ai=${aiId} n=${removed.length} ids=${removed.slice(0, 4).join(',')}`.slice(0, 220),
        p: 'sticker-settlement',
        v: detectStickerAppVersion(),
      }),
      keepalive: true,
    }).catch(() => { /* 报不出去就算了 */ });
  } catch { /* 观测层绝不打扰结算 */ }
}

/** 结算侧入口：按当前有效库同步剔除库外表情标签（无快照=不猜，原样返回）。 */
export function stripOutOfLibraryStickerImages(aiId: string, text: string): { text: string; removed: string[] } {
  const ids = stickerLibraryIdSnapshot(aiId);
  if (!ids) return { text, removed: [] };
  const result = stripUnavailableStickerImages(text, ids);
  if (result.removed.length) reportOutOfLibraryStickers(aiId, result.removed);
  return result;
}

/** 历史侧（2026-09-11）：喂给模型的历史副本里，把已删表情的图片/链接标签、裸地址与批注原型一并剥掉。
 *  与结算侧同口径：有本地目录行就剔（发送时目录必构建过）；无快照=原样返回，绝不误删合法内容。 */
export function stripOutOfLibraryStickerHistory(aiId: string, text: string): string {
  const ids = stickerLibraryIdSnapshot(aiId);
  if (!ids) return text;
  return stripUnavailableStickerImages(text, ids).text;
}
