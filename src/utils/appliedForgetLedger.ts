/**
 * 本设备「已完整应用遗忘」账：服务器每次握手都会重发该角色历史上全部遗忘 id，新页面的内存集合是空的，
 * 以前每次重载都把旧遗忘当新遗忘，硬清稳定层快照、推进会话代数、暂停记忆写入。
 *
 * 账里只存消息 id，不存任何原文；按接入密钥的不可逆短摘要分区，换钥匙即冷启动（按新遗忘处理）。
 * 只有本地清理全部成功后才写入；读写失败一律当作没有账，即按新遗忘处理。
 * 账只决定能否跳过「只应对新遗忘」的动作；墓碑、过滤、发件箱与本地副本删除仍每次执行。
 * 调用方必须用本页启动时读到的账判断回放：页面活着跨过遗忘时，别的标签页刚写的账不能让它跳过清自己的内存缓存。
 */

export const APPLIED_FORGET_LEDGER_PREFIX = 'pgy-applied-forget-ledger-v1:';
/** 超过上限的角色不写账，回放判定找不到账即整套按新遗忘处理（保守，不是异常）。 */
export const MAX_FORGET_LEDGER_IDS_PER_ROLE = 2000;

type LedgerStorage = Pick<Storage, 'getItem' | 'setItem'>;
export type AppliedForgetLedger = Map<string, Set<string>>;
export interface ForgetAuthorityRow { aiId?: unknown; forgottenMessageIds?: unknown }

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function appliedForgetLedgerKey(storage: LedgerStorage | null): string {
  let accessKey = '';
  try { accessKey = String(storage?.getItem('peek-key') || '').trim(); } catch { /* 读不到即匿名分区 */ }
  return `${APPLIED_FORGET_LEDGER_PREFIX}${accessKey ? fnv1a(accessKey) : 'anon'}`;
}

function rowIds(row: ForgetAuthorityRow): string[] {
  return Array.isArray(row?.forgottenMessageIds)
    ? [...new Set(row.forgottenMessageIds.filter((id): id is string => typeof id === 'string' && !!id))]
    : [];
}

export function readAppliedForgetLedger(storage: LedgerStorage | null): AppliedForgetLedger {
  const ledger: AppliedForgetLedger = new Map();
  if (!storage) return ledger;
  try {
    const value = JSON.parse(storage.getItem(appliedForgetLedgerKey(storage)) || 'null');
    if (value?.v !== 1 || !value.roles || typeof value.roles !== 'object') return ledger;
    for (const [aiId, ids] of Object.entries(value.roles as Record<string, unknown>)) {
      if (!aiId || !Array.isArray(ids)) continue;
      ledger.set(aiId, new Set(ids.filter((id): id is string => typeof id === 'string' && !!id)));
    }
  } catch { return new Map(); }
  return ledger;
}

/**
 * 把待应用 id 分成新遗忘与回放。某角色只有同时满足：本页启动时账里已有该角色、该角色本次每个待应用 id 都在账里、
 * stableLayerTrusted(aiId) 为真（由调用方用持久化遗忘修订号判定，不依赖时钟），其 id 才算回放；
 * 任何一条不满足都整角色按新遗忘处理。同一 id 出现在多个角色时，只要有一个角色不可回放就按新遗忘。
 */
export function planForgetReplay(
  rows: ForgetAuthorityRow[],
  pendingIds: string[],
  ledgerAtPageStart: AppliedForgetLedger,
  stableLayerTrusted: (aiId: string) => boolean,
): { fresh: string[]; replayed: string[] } {
  const pending = new Set(pendingIds);
  const fresh = new Set<string>();
  const seen = new Set<string>();
  for (const row of rows || []) {
    const aiId = typeof row?.aiId === 'string' ? row.aiId : '';
    const ids = rowIds(row).filter((id) => pending.has(id));
    if (!ids.length) continue;
    for (const id of ids) seen.add(id);
    const known = aiId ? ledgerAtPageStart.get(aiId) : undefined;
    let replayable = !!known && ids.every((id) => known.has(id));
    if (replayable) {
      try { replayable = stableLayerTrusted(aiId) === true; } catch { replayable = false; }
    }
    if (!replayable) for (const id of ids) fresh.add(id);
  }
  for (const id of pending) if (!seen.has(id)) fresh.add(id);
  return { fresh: pendingIds.filter((id) => fresh.has(id)), replayed: pendingIds.filter((id) => !fresh.has(id)) };
}

/**
 * 本地清理全部成功后调用：每个 id 都已应用的角色，账里该角色改写为服务器当前列表（不会无界增长）。
 * roleRecordable 为假的角色（如本次推进的遗忘修订号没落盘）删掉其账，下次整套按新遗忘处理。
 * 写失败返回 false，下次按新遗忘处理。
 */
export function recordAppliedForgets(
  storage: LedgerStorage | null,
  rows: ForgetAuthorityRow[],
  isApplied: (id: string) => boolean,
  roleRecordable: (aiId: string) => boolean = () => true,
): boolean {
  if (!storage) return false;
  try {
    const current = readAppliedForgetLedger(storage);
    for (const row of rows || []) {
      const aiId = typeof row?.aiId === 'string' ? row.aiId : '';
      const ids = rowIds(row);
      if (!aiId || !ids.length || !ids.every(isApplied)) continue;
      let recordable = false;
      try { recordable = roleRecordable(aiId) === true; } catch { /* 判定失败按不可写 */ }
      if (!recordable || ids.length > MAX_FORGET_LEDGER_IDS_PER_ROLE) { current.delete(aiId); continue; }
      current.set(aiId, new Set(ids));
    }
    const roles: Record<string, string[]> = {};
    for (const [aiId, ids] of current) roles[aiId] = [...ids];
    storage.setItem(appliedForgetLedgerKey(storage), JSON.stringify({ v: 1, roles }));
    return true;
  } catch { return false; }
}
