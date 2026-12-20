// 群聊里顺手私聊（R1）：角色在群轮回复里另起一行写 [私聊:内容]，与群正文同一次生成、零额外模型调用。
// 本模块只管开关/频率账本/稳定身份/在途排队；协议解析仍在 chatStore 的同一张 FEATURE_PROTOCOLS 表里。
// 账本只存计数、计划键和待落地的那几句，按北京日滚动；不进提示词、不上网。
import { bjDayKey } from './bjTime.ts';

export { PRIVATE_ASIDE_LABEL, stripPrivateAsides } from '../../shared/privateAside.mjs';

export const PRIVATE_ASIDE_DEFAULT_PER_DAY = 2;
export const PRIVATE_ASIDE_MAX_PER_DAY = 5;
export const PRIVATE_ASIDE_QUEUE_MAX_MS = 180_000;
export const PRIVATE_ASIDE_POLL_MS = 1_500;
// 教学行进了原窗历史就一直在；只在长周期或新窗口时再说一次，避免同窗重复新写。
export const PRIVATE_ASIDE_TEACH_HORIZON = 24;
export const PRIVATE_ASIDE_RECEIPT = '悄悄给你发了条私聊';
const LEDGER_KEY = 'pgy-private-aside-ledger-v1';
const MAX_PLAN_KEYS = 200;
const MAX_PENDING = 20;
const MAX_CONTENT_CHARS = 4000;

export type PrivateAsideRoleSettings = { privateAsideOff?: boolean; privateAsidePerDay?: number };
export type PendingPrivateAside = { id: string; aiId: string; content: string; at: number };
type Ledger = { v: 1; day: string; counts: Record<string, number>; plans: string[]; pending: PendingPrivateAside[] };
type LedgerStorage = Pick<Storage, 'getItem' | 'setItem'>;
type LedgerOptions = { storage?: LedgerStorage | null; now?: () => number };

let memoryLedger: Ledger | null = null;

function defaultStorage(): LedgerStorage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

function emptyLedger(day: string): Ledger {
  return { v: 1, day, counts: {}, plans: [], pending: [] };
}

function normalizeLedger(raw: unknown, day: string): Ledger {
  const ledger = emptyLedger(day);
  if (!raw || typeof raw !== 'object') return ledger;
  const value = raw as Partial<Ledger>;
  if (Array.isArray(value.pending)) {
    ledger.pending = value.pending.filter((row): row is PendingPrivateAside => !!row
      && typeof row.id === 'string' && typeof row.aiId === 'string' && typeof row.content === 'string'
      && Number.isFinite(row.at)).slice(-MAX_PENDING);
  }
  if (value.day !== day) return ledger;
  if (value.counts && typeof value.counts === 'object') {
    for (const [aiId, count] of Object.entries(value.counts)) {
      const n = Math.floor(Number(count) || 0);
      if (n > 0) ledger.counts[aiId] = n;
    }
  }
  if (Array.isArray(value.plans)) ledger.plans = value.plans.filter((key) => typeof key === 'string').slice(-MAX_PLAN_KEYS);
  return ledger;
}

function readLedger(opts: LedgerOptions): Ledger {
  const day = bjDayKey((opts.now || Date.now)());
  const storage = opts.storage === undefined ? defaultStorage() : opts.storage;
  if (storage) {
    try { return normalizeLedger(JSON.parse(storage.getItem(LEDGER_KEY) || 'null'), day); } catch { /* 坏档/存储不可用：退回内存账 */ }
  }
  return normalizeLedger(memoryLedger, day);
}

function writeLedger(ledger: Ledger, opts: LedgerOptions): void {
  memoryLedger = ledger;
  const storage = opts.storage === undefined ? defaultStorage() : opts.storage;
  try { storage?.setItem(LEDGER_KEY, JSON.stringify(ledger)); } catch { /* 存储满：本页内存账照样限额 */ }
}

export function clampPrivateAsidePerDay(value: unknown): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || value === undefined || value === null) return PRIVATE_ASIDE_DEFAULT_PER_DAY;
  return Math.max(1, Math.min(PRIVATE_ASIDE_MAX_PER_DAY, n));
}

/** 默认开（受每日上限约束）；用户在角色设置里关掉或改上限。 */
export function privateAsideSettings(role?: PrivateAsideRoleSettings | null): { enabled: boolean; perDay: number } {
  return { enabled: role?.privateAsideOff !== true, perDay: clampPrivateAsidePerDay(role?.privateAsidePerDay) };
}

/** 群轮 requestId 形如「用户消息ID:成员…」；同一条用户消息触发的整轮是同一个群计划。 */
export function privateAsidePlanId(requestId: string): string {
  const id = String(requestId || '').trim();
  const at = id.indexOf(':');
  return at > 0 ? id.slice(0, at) : id;
}

function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return `${text.length.toString(36)}${h.toString(36)}`;
}

export function privateAsideMessageId(aiId: string, requestId: string, content: string): string {
  const safeRole = String(aiId || '').replace(/[^A-Za-z0-9_\-.]/g, '_').slice(0, 80);
  return `aside-${safeRole}-${hash(`${requestId}|${String(content || '').trim()}`)}`;
}

export function privateAsideRemainingToday(aiId: string, role?: PrivateAsideRoleSettings | null, opts: LedgerOptions = {}): number {
  const settings = privateAsideSettings(role);
  if (!settings.enabled) return 0;
  return Math.max(0, settings.perDay - (readLedger(opts).counts[aiId] || 0));
}

export type PrivateAsideAdmission =
  | { ok: true; entry: PendingPrivateAside }
  | { ok: false; reason: 'off' | 'empty' | 'no-request' | 'daily-cap' | 'plan-cap' };

/** 同步判定并记账：通过即占名额、记计划键并把这句先持久进待落地队列。 */
export function admitPrivateAside(
  input: { aiId: string; roomId: string; requestId: string; content: string; role?: PrivateAsideRoleSettings | null },
  opts: LedgerOptions = {},
): PrivateAsideAdmission {
  const settings = privateAsideSettings(input.role);
  if (!settings.enabled) return { ok: false, reason: 'off' };
  const content = String(input.content || '').trim().slice(0, MAX_CONTENT_CHARS);
  if (!content) return { ok: false, reason: 'empty' };
  const requestId = String(input.requestId || '').trim();
  if (!requestId) return { ok: false, reason: 'no-request' };
  const now = (opts.now || Date.now)();
  const ledger = readLedger(opts);
  if ((ledger.counts[input.aiId] || 0) >= settings.perDay) return { ok: false, reason: 'daily-cap' };
  const planKey = `${input.aiId}|${input.roomId}|${privateAsidePlanId(requestId)}`;
  if (ledger.plans.includes(planKey)) return { ok: false, reason: 'plan-cap' };
  const entry: PendingPrivateAside = { id: privateAsideMessageId(input.aiId, requestId, content), aiId: input.aiId, content, at: now };
  ledger.counts[input.aiId] = (ledger.counts[input.aiId] || 0) + 1;
  ledger.plans = [...ledger.plans, planKey].slice(-MAX_PLAN_KEYS);
  ledger.pending = [...ledger.pending.filter((row) => row.id !== entry.id), entry].slice(-MAX_PENDING);
  writeLedger(ledger, opts);
  return { ok: true, entry };
}

export function pendingPrivateAsides(opts: LedgerOptions = {}): PendingPrivateAside[] {
  return readLedger(opts).pending.slice();
}

export function completePrivateAside(id: string, opts: LedgerOptions = {}): void {
  const ledger = readLedger(opts);
  if (!ledger.pending.some((row) => row.id === id)) return;
  ledger.pending = ledger.pending.filter((row) => row.id !== id);
  writeLedger(ledger, opts);
}

/** 角色私聊正在生成/排队时先等着，结束后落地；最多等 3 分钟照落。只落一次。 */
export function landPrivateAsideWhenIdle(entry: PendingPrivateAside, deps: {
  isBusy: (aiId: string) => boolean;
  land: (entry: PendingPrivateAside) => void;
  now?: () => number;
  schedule?: (fn: () => void, ms: number) => unknown;
  storage?: LedgerStorage | null;
}): void {
  const now = deps.now || Date.now;
  const schedule = deps.schedule || ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const tick = () => {
    if (deps.isBusy(entry.aiId) && now() - entry.at < PRIVATE_ASIDE_QUEUE_MAX_MS) {
      schedule(tick, PRIVATE_ASIDE_POLL_MS);
      return;
    }
    try { deps.land(entry); } catch { return; } // 落地失败留在持久队列，下次打开再落
    completePrivateAside(entry.id, { storage: deps.storage, now });
  };
  tick();
}

export type HeldPrivateAside = { content: string; reason: string };
const HELD_REASON_TEXT: Record<string, string> = {
  off: '你关了TA的群聊顺手私聊',
  'daily-cap': '今天的名额用完了',
  'plan-cap': '这轮已经悄悄发过一条',
};

/** 群轮里没送进私聊的话：给用户一条默认折叠的小注（标题一行，原句在展开详情里）。纯数据，不发请求。 */
export function privateAsideHeldNote(input: { aiId: string; roomId: string; requestId: string; held: HeldPrivateAside[] }): {
  id: string; content: string; receipt: string; details: string[];
} | null {
  const rows = input.held
    .map((row) => ({ content: String(row.content || '').trim().slice(0, MAX_CONTENT_CHARS), reason: HELD_REASON_TEXT[row.reason] }))
    .filter((row) => row.content && row.reason);
  if (!rows.length) return null;
  const receipt = rows.length === 1 ? '有句私聊没送出' : `有${rows.length}句私聊没送出`;
  const safeRole = String(input.aiId || '').replace(/[^A-Za-z0-9_\-.]/g, '_').slice(0, 80);
  return {
    id: `aside-held-${safeRole}-${hash(`${input.roomId}|${input.requestId}|${rows.map((row) => row.content).join('|')}`)}`,
    content: `（${receipt}）`,
    receipt,
    details: rows.map((row) => `没送进私聊（${row.reason}）：${row.content}`),
  };
}

export function privateAsideTeachingLine(userName: string): string {
  const who = String(userName || '').trim() || 'ta';
  return `（有只想对${who}说的话，可另起一行[私聊:内容]，仅送进你们的私聊；不需要就不写。）`;
}
