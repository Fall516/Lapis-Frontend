import type { Room } from '../stores/appStore';
import { reportStorageFailure, setLocalStorageWithCacheRecovery } from './storageFailure.ts';
import { idbAtomicUpdate, idbGet, retireIdbConnectionForRetry } from './idbStore.ts';

const KEY = 'pgy-group-runtime-removed-v1';
export const GROUP_ROOM_REMOVAL_KEY = KEY;
export type RemovedGroupRoom = Pick<Room, 'id' | 'name' | 'memberIds' | 'autonomousGroupChatEnabled' | 'autonomousGroupChatUpdatedAt'> & { confirmed?: boolean };
function parse(value: unknown): RemovedGroupRoom[] {
  const rows = typeof value === 'string' ? JSON.parse(value) : value ?? [];
  if (!Array.isArray(rows)) throw Error('群聊关闭待确认记录无法读取');
  return rows;
}
// 一〇一七批：2026-10-16 22:58 真机遥测——用户关群聊时这里报 idb-transaction-timeout: commit-unconfirmed（15 秒
// 提交未确认，连接已退）。这一笔是纯键值 put/delete + 读回核验，重做一次不会写出第二份；一次性超时就再试一次。
// 一〇一七批·B9 加固：iOS 独立模式回前台后 WebKit 的旧连接可能“断而不报”（UnknownError: Connection to
// Indexed Database server lost / InvalidStateError: database is closing），同样换新连接重做一次。
const RETRYABLE_IDB_FAILURE = /^idb-(transaction-timeout|open-timeout)|UnknownError|InvalidStateError|connection.{0,40}(lost|clos)/i;
function isRetryableIdbFailure(error: unknown): boolean {
  const value = error as { name?: unknown; message?: unknown } | null;
  return RETRYABLE_IDB_FAILURE.test(`${String(value?.message || error || '')} ${String(value?.name || '')}`.trim());
}
/** 两份关闭记录按 id 合并：同一群取 autonomousGroupChatUpdatedAt 更新的那份（相同则保留 base）。 */
function mergeRemovalRows(base: RemovedGroupRoom[], extra: RemovedGroupRoom[]): RemovedGroupRoom[] {
  const rows = new Map(base.map(row => [row.id, row]));
  for (const row of extra) if (!rows.has(row.id) || (rows.get(row.id)?.autonomousGroupChatUpdatedAt || 0) < (row.autonomousGroupChatUpdatedAt || 0)) rows.set(row.id, row);
  return [...rows.values()];
}
function coveredBy(saved: RemovedGroupRoom[], row: RemovedGroupRoom): boolean {
  return saved.some(item => item.id === row.id && (item.autonomousGroupChatUpdatedAt || 0) >= (row.autonomousGroupChatUpdatedAt || 0));
}
// B9 注：刻意不做“仅内存”兜底——两处都没存下时 deleteRoom 会拒绝并保留群聊，若内存里还留着这条
// 关闭记录，下一次同步就会把用户以为“没删成”的群当成已删除移走。持久兜底只认设置档案区。
async function mutate(change: (rows: RemovedGroupRoom[]) => RemovedGroupRoom[]): Promise<RemovedGroupRoom[]> {
  // 设置档案区（localStorage）旧键同时是 B9 的持久兜底日志：下面 IDB 失败时写这里，下次成功写库后才删。
  let legacyRaw: string | null = null;
  let carried: RemovedGroupRoom[] = [];
  try {
    legacyRaw = localStorage.getItem(KEY);
    carried = parse(legacyRaw);
    const writeAndVerify = async () => {
      const result = await idbAtomicUpdate([KEY], values => {
        const rows = change(mergeRemovalRows(parse(values[KEY]), carried));
        return rows.length ? { set: { [KEY]: rows }, result: rows } : { del: [KEY], result: rows };
      });
      const verified = parse(await idbGet(KEY));
      if (!result.every(row => coveredBy(verified, row))) throw Error('关闭记录未通过读回核验');
      return verified;
    };
    let verified: RemovedGroupRoom[];
    try { verified = await writeAndVerify(); }
    catch (error) {
      if (!isRetryableIdbFailure(error)) throw error;
      retireIdbConnectionForRetry();
      verified = await writeAndVerify();
    }
    try { if (legacyRaw !== null && localStorage.getItem(KEY) === legacyRaw) localStorage.removeItem(KEY); } catch { /* verified IDB journal is authoritative */ }
    return verified;
  } catch (error) {
    // 不吞错：真实错误照常上报（同一 classifyStorageFailure 判定配额 → 与“储存空间不足”同源），
    // 但先把这次要写的关闭记录落到设置档案区，能落住（读回核验）就让关闭继续，下次同步自动补写回数据库。
    let fallbackRows: RemovedGroupRoom[] = [];
    try { fallbackRows = change(carried); } catch { /* 旧档损坏：只能如实报错 */ }
    let savedTo = '';
    let fallbackError: unknown;
    if (fallbackRows.length) {
      try {
        const write = setLocalStorageWithCacheRecovery(localStorage, KEY, JSON.stringify(fallbackRows));
        if (!write.ok) fallbackError = write.error;
        else if (fallbackRows.every(row => coveredBy(parse(localStorage.getItem(KEY)), row))) savedTo = '设置档案区';
      } catch (localError) { fallbackError = localError; /* 设置档案区也不可用：如实报错，群聊保留 */ }
    }
    // 先报根因（本机数据库），兜底失败再另报一笔（同一节流锁，横幅只弹一次，遥测两笔都有）。
    reportStorageFailure(error, '群聊关闭待确认记录', { confirmed: true, backend: 'indexedDB', withReason: true, ...(savedTo ? { savedTo } : {}) });
    if (fallbackError) reportStorageFailure(fallbackError, '群聊关闭待确认记录', { confirmed: true, backend: 'localStorage', withReason: true });
    if (savedTo) return fallbackRows;
    throw Error('群聊关闭记录未能保存，群聊尚未删除，请腾出空间后重试');
  }
}
export async function removedGroupRooms(): Promise<RemovedGroupRoom[]> {
  const legacy = parse(localStorage.getItem(KEY));
  if (legacy.length) return mutate(rows => rows);
  return parse(await idbGet(KEY));
}
// Retain a tiny durable deletion marker after ACK: an older main archive must
// never revive a deleted group's cloud authorization on the next page opening.
export async function acknowledgeRemovedGroupRooms(accepted: RemovedGroupRoom[]): Promise<void> {
  await mutate(rows => rows.map(row => {
    const ack = accepted.find(ack => ack.id === row.id);
    if (!ack || (ack.autonomousGroupChatUpdatedAt || 0) < (row.autonomousGroupChatUpdatedAt || 0)) return row;
    return ack.autonomousGroupChatEnabled === false && ack.memberIds.length === 0 ? { ...row, confirmed: true }
      : { ...row, confirmed: false, autonomousGroupChatUpdatedAt: Math.max(Date.now(), (ack.autonomousGroupChatUpdatedAt || 0) + 1) };
  }));
}
export async function queueRemovedGroupRooms(rooms: Room[]): Promise<void> {
  if (!rooms.length) return;
  await mutate(rows => groupRoomRemovalRows(rooms, rows));
}
/** Share deletion semantics with backup restoration's atomic image/journal transaction. */
export function groupRoomRemovalRows(rooms: Room[], saved: unknown, legacy?: unknown): RemovedGroupRoom[] {
  const pending = new Map(parse(saved).map(room => [room.id, room]));
  for (const row of parse(legacy)) if (!pending.has(row.id) || (pending.get(row.id)?.autonomousGroupChatUpdatedAt || 0) < (row.autonomousGroupChatUpdatedAt || 0)) pending.set(row.id, row);
  for (const room of rooms) pending.set(room.id, {
    id: room.id, name: room.name, memberIds: room.memberIds,
    autonomousGroupChatEnabled: false,
    autonomousGroupChatUpdatedAt: Math.max(Date.now(), (room.autonomousGroupChatUpdatedAt || 0) + 1, (room.groupRuntimeUpdatedAt || 0) + 1, (pending.get(room.id)?.autonomousGroupChatUpdatedAt || 0) + 1),
  });
  return [...pending.values()];
}
/** Undo this restore's rows only; a newer or unrelated concurrent deletion still wins. */
export function rollbackGroupRoomRemovalRows(current: unknown, previous: unknown, written: RemovedGroupRoom[]): RemovedGroupRoom[] {
  const rows = new Map(parse(current).map(row => [row.id, row]));
  const before = new Map(parse(previous).map(row => [row.id, row]));
  for (const row of written) {
    if (JSON.stringify(rows.get(row.id)) !== JSON.stringify(row)) continue;
    const original = before.get(row.id);
    if (original) rows.set(row.id, original); else rows.delete(row.id);
  }
  return [...rows.values()];
}
