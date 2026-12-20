import type { Message } from '../types';

export interface DurableMessageCommit {
  inserted: Message[];
  existing: number;
}

export interface DurableMessageRestoreDriver {
  /** 必须在一笔原子事务里只新增磁盘尚不存在的ID，绝不能put覆盖。 */
  commitMissing(rows: Message[]): Promise<DurableMessageCommit>;
  /** 提交后按ID精确回读；缺失项保留为undefined，交给统一核验报错。 */
  readByIds(ids: string[]): Promise<Array<Message | undefined>>;
}

export interface DurableMessageRestoreResult {
  inserted: Message[];
  imported: number;
  existing: number;
  rejected: number;
  duplicateInput: number;
  verified: number;
}

const optionalText = (value: unknown): string | undefined => (
  typeof value === 'string' && value.length ? value : undefined
);

const optionalTextList = (value: unknown): string[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const rows = value.filter((item): item is string => typeof item === 'string');
  return rows.length ? rows : undefined;
};

/**
 * 把备份中的未知JSON收窄为当前Message字段。旧包缺少的新字段自然为空；
 * 不保留isStreaming，避免把一次旧的流式中间态复活成永久“正在回复”。
 */
export function normalizeRestoredMessage(value: unknown): Message | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== 'string' || !row.id.trim()) return null;
  if (row.role !== 'user' && row.role !== 'assistant') return null;
  if (typeof row.content !== 'string') return null;
  if (typeof row.timestamp !== 'number' || !Number.isFinite(row.timestamp)) return null;

  const message: Message = {
    id: row.id,
    role: row.role,
    content: row.content,
    timestamp: row.timestamp,
  };
  const thinking = optionalText(row.thinking);
  const innerVoice = optionalText(row.innerVoice);
  const aiId = optionalText(row.aiId);
  const roomId = optionalText(row.roomId);
  const replyRequestId = optionalText(row.replyRequestId);
  const replyCid = optionalText(row.replyCid);
  const images = optionalTextList(row.images);
  const silentDetails = optionalTextList(row.silentDetails);
  const receipts = optionalTextList(row.receipts);
  const capabilityTraces = optionalTextList(row.capabilityTraces); // 一三四〇批：能力痕迹不进白名单会被恢复静默剥掉
  if (thinking) message.thinking = thinking;
  if (innerVoice) message.innerVoice = innerVoice;
  if (aiId) message.aiId = aiId;
  if (roomId) message.roomId = roomId;
  if (replyRequestId) message.replyRequestId = replyRequestId;
  if (replyCid) message.replyCid = replyCid;
  if (images) message.images = images;
  if (silentDetails) message.silentDetails = silentDetails;
  if (receipts) message.receipts = receipts;
  if (capabilityTraces) message.capabilityTraces = capabilityTraces;
  if (row.isSystem === true) message.isSystem = true;
  if (row.truncated === true) message.truncated = true;
  if (typeof row.tokens === 'number' && Number.isFinite(row.tokens)) message.tokens = row.tokens;
  // 一〇一七·B10：输入 token 随消息备份/恢复，气泡小字悬停说明用；不在白名单会被恢复静默剥掉。
  if (typeof row.inputTokens === 'number' && Number.isFinite(row.inputTokens)) message.inputTokens = row.inputTokens;
  for (const key of ['freshInputTokens', 'cacheReadTokens', 'cacheWriteTokens'] as const) {
    if (typeof row[key] === 'number' && Number.isFinite(row[key])) message[key] = row[key];
  }
  // 一一八〇批补漏：手表快捷回复的来源标记以前不在白名单里，GitHub恢复会静默剥掉——守恒补上。
  if (row.source === 'wearable') message.source = 'wearable';
  return message;
}

// 从消息里剥掉图片/大文件的 base64（备份不含原图，否则文件巨大、导出导入慢到离谱）。
// 文字、记忆、所有板块数据、头像/背景设置都照常备份，只是聊天里发过的图不进备份。
// 一一八〇批起恢复侧守恒闸兜底：导入只补缺不覆盖，本机已有的带图原件不会被剥图版顶掉。
// 一一八一批：从 cache.ts 挪进本叶子模块（零浏览器依赖，契约测试可直测逐字节语义）——
// 导出改在分片游标回调里逐行调用，带图原件任一时刻只有当前一行在内存。只做浅拷贝，绝不改原行。
export function stripHeavyMedia(m: any): any {
  if (!m || typeof m !== 'object') return m;
  const out: any = { ...m };
  if (Array.isArray(out.images) && out.images.length) { out._imgOmitted = out.images.length; out.images = undefined; }
  if (Array.isArray(out.content)) {
    out.content = out.content.map((p: any) => (p && p.type === 'image_url') ? { type: 'image_url', image_url: { url: '' }, _omitted: true } : p);
  } else if (typeof out.content === 'string' && out.content.length > 20000 && /^data:/.test(out.content)) {
    out.content = '[大文件已省略]';
  }
  return out;
}

export function prepareDurableMessageRestore(values: unknown[]): {
  candidates: Message[];
  rejected: number;
  duplicateInput: number;
} {
  const candidates: Message[] = [];
  const seen = new Set<string>();
  let rejected = 0;
  let duplicateInput = 0;
  for (const value of Array.isArray(values) ? values : []) {
    const message = normalizeRestoredMessage(value);
    if (!message) { rejected += 1; continue; }
    if (seen.has(message.id)) { duplicateInput += 1; continue; }
    seen.add(message.id);
    candidates.push(message);
  }
  return { candidates, rejected, duplicateInput };
}

/** 只比较允许恢复的完整字段，特别覆盖requestId/cid/角色/房间来源身份。 */
export function restoredMessageFingerprint(value: unknown): string {
  const normalized = normalizeRestoredMessage(value);
  return normalized ? JSON.stringify(normalized) : '';
}

export function verifyRestoredMessages(expected: Message[], persisted: Array<Message | undefined>): void {
  if (persisted.length !== expected.length) throw new Error('聊天恢复回读数量不一致');
  const byId = new Map<string, Message>();
  for (const row of persisted) {
    const normalized = normalizeRestoredMessage(row);
    if (normalized) byId.set(normalized.id, normalized);
  }
  for (const row of expected) {
    const actual = byId.get(row.id);
    if (!actual) throw new Error(`聊天恢复回读缺少消息 ${row.id.slice(0, 80)}`);
    if (restoredMessageFingerprint(actual) !== restoredMessageFingerprint(row)) {
      throw new Error(`聊天恢复回读身份或正文不一致 ${row.id.slice(0, 80)}`);
    }
  }
}

/**
 * 顺序不可交换：磁盘事务完成 → 精确回读 → 才把结果交还store更新页面。
 * 因而PWA在任一步被回收，都不会先显示一个尚未落盘的“成功”。
 */
export async function runDurableMessageRestore(
  values: unknown[],
  driver: DurableMessageRestoreDriver,
): Promise<DurableMessageRestoreResult> {
  const prepared = prepareDurableMessageRestore(values);
  if (!prepared.candidates.length) {
    return {
      inserted: [], imported: 0, existing: 0,
      rejected: prepared.rejected, duplicateInput: prepared.duplicateInput, verified: 0,
    };
  }
  const committed = await driver.commitMissing(prepared.candidates);
  if (!committed.inserted.length) {
    return {
      inserted: [], imported: 0, existing: committed.existing,
      rejected: prepared.rejected, duplicateInput: prepared.duplicateInput, verified: 0,
    };
  }
  const persisted = await driver.readByIds(committed.inserted.map((row) => row.id));
  verifyRestoredMessages(committed.inserted, persisted);
  return {
    inserted: committed.inserted,
    imported: committed.inserted.length,
    existing: committed.existing,
    rejected: prepared.rejected,
    duplicateInput: prepared.duplicateInput,
    verified: committed.inserted.length,
  };
}

// ————————————————————————————————————————————————————————————————————————
// 一一八〇批·整库备份恢复的 raw 行车道（importAllData 的 messages 恢复走这里）。
// 与上面 GitHub/文件恢复共用同一守恒原则：只补缺不覆盖、事务提交后逐ID回读核验。
// 差别在保真度：整库备份的行来自本机同一座 store，要求逐字节原样回家——刻意不套
// normalizeRestoredMessage 白名单（白名单一漏新字段就静默剥掉，source:'wearable' 就漏过），
// 远古数组content行照收（老 put 路收得下的，新闸一行不拒）。

export interface RawBackupMessageRestoreResult {
  /** 真正新增落盘的行数。 */
  written: number;
  /** 磁盘已有同ID、按守恒原则本机原件原样保留的行数。 */
  existing: number;
  /** 没有可用ID的行（keyPath库物理存不下；老put路遇到会当场炸掉整批）。 */
  rejected: number;
  /** 备份包内部同ID重复（首行为准）。 */
  duplicateInput: number;
}

export interface RawBackupMessageRestoreDriver {
  /** 必须在一笔原子事务里只新增磁盘尚不存在的ID，绝不能put覆盖。 */
  commitMissingRaw(rows: Array<Record<string, unknown>>): Promise<{ inserted: Array<Record<string, unknown>>; existing: number }>;
  /** 提交后按ID精确回读；缺失项保留为undefined，交给统一核验报错。 */
  readByIds(ids: Array<string | number>): Promise<unknown[]>;
}

/** 取该行在 messages store（keyPath 'id'）里的可用主键；存不进去的返回 null。 */
export function rawBackupMessageKey(value: unknown): string | number | null {
  if (!value || typeof value !== 'object') return null;
  const id = (value as Record<string, unknown>).id;
  if (typeof id === 'string' && id) return id;
  if (typeof id === 'number' && Number.isFinite(id)) return id; // 外来包的数字键也是合法IDB键，老put同样收
  return null;
}

export function prepareRawBackupMessageRestore(values: unknown[]): {
  rows: Array<Record<string, unknown>>;
  rejected: number;
  duplicateInput: number;
} {
  const rows: Array<Record<string, unknown>> = [];
  const seen = new Set<string | number>();
  let rejected = 0;
  let duplicateInput = 0;
  for (const value of Array.isArray(values) ? values : []) {
    const key = rawBackupMessageKey(value);
    if (key === null) { rejected += 1; continue; }
    if (seen.has(key)) { duplicateInput += 1; continue; }
    seen.add(key);
    rows.push(value as Record<string, unknown>);
  }
  return { rows, rejected, duplicateInput };
}

/**
 * 稳定序列化指纹：对象键排序后再串，IDB回读的属性顺序差异不算差异；
 * undefined 值键按 JSON 语义丢弃。备份行来自 JSON.parse，值域天然 JSON 安全。
 */
export function rawBackupRowFingerprint(value: unknown): string {
  if (value === undefined || value === null) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => rawBackupRowFingerprint(item)).join(',')}]`;
  const record = value as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of Object.keys(record).sort()) {
    if (record[key] === undefined) continue;
    parts.push(`${JSON.stringify(key)}:${rawBackupRowFingerprint(record[key])}`);
  }
  return `{${parts.join(',')}}`;
}

export function verifyRawRestoredRows(expected: Array<Record<string, unknown>>, persisted: unknown[]): void {
  if (persisted.length !== expected.length) throw new Error('整库聊天恢复回读数量不一致');
  for (let i = 0; i < expected.length; i++) {
    const key = rawBackupMessageKey(expected[i]);
    if (persisted[i] === undefined) throw new Error(`整库聊天恢复回读缺少消息 ${String(key).slice(0, 80)}`);
    if (rawBackupRowFingerprint(persisted[i]) !== rawBackupRowFingerprint(expected[i])) {
      throw new Error(`整库聊天恢复回读内容不一致 ${String(key).slice(0, 80)}`);
    }
  }
}

/** 顺序不可交换：磁盘事务完成 → 精确回读核验 → 才返回成功（与 durable 车道同一纪律）。 */
export async function runRawBackupMessageRestore(
  values: unknown[],
  driver: RawBackupMessageRestoreDriver,
): Promise<RawBackupMessageRestoreResult> {
  const prepared = prepareRawBackupMessageRestore(values);
  if (!prepared.rows.length) {
    return { written: 0, existing: 0, rejected: prepared.rejected, duplicateInput: prepared.duplicateInput };
  }
  const committed = await driver.commitMissingRaw(prepared.rows);
  if (committed.inserted.length) {
    const persisted = await driver.readByIds(committed.inserted.map((row) => rawBackupMessageKey(row) as string | number));
    verifyRawRestoredRows(committed.inserted, persisted);
  }
  return {
    written: committed.inserted.length,
    existing: committed.existing,
    rejected: prepared.rejected,
    duplicateInput: prepared.duplicateInput,
  };
}
