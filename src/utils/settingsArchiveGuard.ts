import { recordCommittedShadowMode } from './pwaResumeModeSnapshot.ts';
import { recordCommittedShadowLaunch, clearCommittedShadowLaunch } from './pwaLaunchIdentitySnapshot.ts';
import { idbGet, idbDel, idbAtomicUpdate } from './idbStore.ts';
import { CLIENT_ERROR_ENDPOINT } from './clientErrorReport.ts';
import { settingsEpochIsCurrent, settingsRestoreEpoch } from './settingsRestoreEpoch.ts';

// ── 三八五〇批：设置主档影子救援（用户0813主诉「设置的参数用着用着就掉了，随着关闭App被自动取消」，
// 已确认复现点=主题定制里各背景图的模糊度）──
//
// 病根：设置主档 fall-app 走 localStorage（全站仅~5MB 且与页面镜像/各类账本共用）。配额一旦顶满，
// zustand persist 的 setItem 失败被静默吞掉——内存态照常生效（用户看着「改好了」），盘上还是旧档，
// 关 App 重开即回档。四〇八批已实锤此形态（「主设置整包曾因网页配额写失败」），当时只给「收起底栏」
// 单独加了保险小档；本批把整包设置都保住：
//
//  ①影子副本：每次主档写盘（无论成败）都把同一份整包送进 IndexedDB（配额按磁盘算，GB级）。
//    写成=1.2s 防抖；写败=立即落影子，并「武装」救援标记。切后台/关页立即 flush。
//  ②影子救援：启动时若「武装在案」且影子比主档新（对比写盘时间戳），用影子重新 rehydrate
//    整棵设置树，并尝试写回 localStorage；写回成功即撤除武装，回到常态。
//  ③外部直写打标：备份恢复等路径绕过 persist 适配器直写主档时，必须调 markSettingsArchiveExternallyWritten()
//    刷新时间戳并撤除武装——否则设备上残留的旧影子会反过来盖掉刚恢复的档案。
//
// 健康设备零行为变化：每次成功写盘都同步刷新 stamp，影子时间戳永远追平主档 → 救援条件（严格更新）
// 永不成立。只有真发生过写失败的设备才会触发救援。纯本机，零服务器依赖；node 测试环境全程静默。

export const SETTINGS_ARCHIVE_KEY = 'fall-app';
// 主档最近一次「成功写进 localStorage」的时刻（毫秒字符串）。写档成功才更新——失败时保持旧值，
// 影子（记录的是最近一次「尝试写」的时刻）就会严格大于它，构成救援判据。
export const SETTINGS_ARCHIVE_STAMP_KEY = 'fall-app-stamp-v1';
// IDB 影子副本：{ at: 写盘序号(毫秒), raw: 与 localStorage 同字节的整包 JSON 字符串 }。
export const SETTINGS_SHADOW_IDB_KEY = 'fall-app-shadow-v1';
// IDB 武装标记：{ at: 首次写失败时刻 }。只有它在案时启动才考虑影子救援——防止恢复备份/换机搬家
// 等「主档合法变旧」的场景被影子误盖。
export const SETTINGS_SHADOW_ARMED_IDB_KEY = 'fall-app-shadow-armed-v1';

const SHADOW_FLUSH_DEBOUNCE_MS = 1200;

export interface ShadowRescueInput {
  armedAt: number;
  shadowAt: number;
  stampAt: number;
}

/** 救援判据（纯函数）：武装在案 + 影子严格比主档新。任一不满足=不动主档。 */
export function shouldRescueFromShadow(input: ShadowRescueInput): boolean {
  return input.armedAt > 0 && input.shadowAt > 0 && input.shadowAt > input.stampAt;
}

// ── 模块态（仅浏览器用；node 测试环境所有入口都在 window 守卫后直接返回）──
let latestRaw: string | null = null;
let latestSeq = 0;
let lastFlushedSeq = 0;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let armedKnown = false; // 本会话已知武装在案（去重 idbSet/idbDel，不是权威值——权威在 IDB）
let shadowOverrideRaw: string | null = null;
let latestEpoch = settingsRestoreEpoch();
let archiveWriteRevision = 0;
let externalArchiveWriteRevision = 0;
// 1024·reviewer⑥：开机账面在本模块求值时就定格——早于 store 创建、水合、migrate 与 onRehydrateStorage 的任何写回
// （它们都源自旧主档，若先推新 stamp，救援开跑时再取账面就会把更新的影子判成「旧」）。
let moduleBootStampAt = 0;
try { if (typeof localStorage !== 'undefined') moduleBootStampAt = Number(localStorage.getItem(SETTINGS_ARCHIVE_STAMP_KEY)) || 0; } catch { /* 读不到按0 */ }
type ModeChoice = { darkMode: 'light' | 'dark'; autoNightMode: boolean; darkModeManualDay?: string; autoNightStartMinute?: number; autoNightEndMinute?: number };
let latestModeChoice: ModeChoice | null = null;
let latestNeedsFallback = false;
export const SETTINGS_SAVE_EVENT = 'xy-settings-save';
export type SettingsSaveStatus = { state: 'unknown' | 'pending' | 'local' | 'fallback' | 'failed'; at: number };
export type SettingsWriteOutcome = { ok: boolean; current: boolean; error?: unknown };
type SettingsArchiveWriteConfirmation = { raw: string; completion: Promise<SettingsWriteOutcome> };
let currentWriteConfirmation: (SettingsArchiveWriteConfirmation & { seq: number; epoch: string }) | null = null;
let verifiedPrimaryArchive: { raw: string; epoch: string } | null = null;
type RescueOpts = {
  rehydrate: () => Promise<unknown> | unknown;
  writeBack: (raw: string) => boolean;
  /** 运行中设置的引用（zustand 状态整体替换，存引用即可，开机零序列化）。 */
  captureState?: () => unknown;
  /** 把 captureState 的结果序列化成与 persist 写盘同形的主档；只在真要救援时调用。 */
  serializeState?: (state: unknown) => string | null;
};
// 1024：启动时这一刻（任何 await 之前）的账面：本会话水合的就是这份主档。
type RescueBaseline = { stampAt: number; epoch: string; writeRevision: number; externalRevision: number; modeChoice: ModeChoice | null;
  bootState: unknown; peerPending: boolean };

// 1024·reviewer①②：IDB 读失败后的重试救援最晚在开机约 78 秒后才落地，这期间用户可能真改了设置（换模型、改人设、
// 改一条世界书、隐藏一条消息）。救援以影子为准，但本会话相对开机水合状态改过的部分一律保留——递归三方合并：
// 普通对象逐键；元素都带字符串 id 的数组按 id 逐项（会话新建保留、删除不复活、影子独有保留）；原始值数组按集合
// （影子 ∪ 会话新增 − 会话删除）；其余形状退回取当前值并记 fallback。没改过的部分取影子——满盘后只存进影子的较新设置。
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const idOf = (v: unknown) => (isPlain(v) && typeof v.id === 'string' ? v.id : null);
const isPrimitive = (v: unknown) => v === null || ['string', 'number', 'boolean'].includes(typeof v);
// 只有明确无序、不重复的 id 集合才按集合合并；其余原始值列表（群聊固定发言队列 replySequence 等）有顺序、可重复，整体取值。
const SET_ARRAY_KEYS = new Set(['hiddenMsgIds', 'collapsedMsgIds']);
function merge3(boot: unknown, current: unknown, shadow: unknown, path: string, fallbacks: string[], key = ''): unknown {
  if (sameJson(current, boot)) return shadow;
  if (sameJson(shadow, boot)) return current;
  if (isPlain(boot) && isPlain(current) && isPlain(shadow)) {
    const out: Record<string, unknown> = { ...shadow };
    for (const k of new Set([...Object.keys(current), ...Object.keys(boot)])) {
      if (sameJson(current[k], boot[k])) continue;
      if (!(k in current)) delete out[k];
      else out[k] = k in boot && k in shadow ? merge3(boot[k], current[k], shadow[k], `${path}.${k}`, fallbacks, k) : current[k];
    }
    return out;
  }
  if (Array.isArray(boot) && Array.isArray(current) && Array.isArray(shadow)) {
    const all = [...boot, ...current, ...shadow];
    if (all.every(x => idOf(x) !== null)) {
      const b = new Map(boot.map(x => [idOf(x)!, x])), c = new Map(current.map(x => [idOf(x)!, x]));
      // reviewer M2：本会话调过公共项的相对顺序（正则脚本按顺序生效、接口连接按顺序定优先级）→ 按本会话顺序输出，
      // 影子独有的新增项排在后面；影子也调过顺序则记 fallback（以本会话为准）。
      const orderOf = (list: unknown[], keep: Set<string>) => list.map(x => idOf(x)!).filter(id => keep.has(id)).join('\u0000');
      const common = new Set([...b.keys()].filter(id => c.has(id)));
      if (orderOf(boot, common) !== orderOf(current, common)) {
        const s = new Map(shadow.map(x => [idOf(x)!, x]));
        const shared = new Set([...common].filter(id => s.has(id)));
        if (orderOf(boot, shared) !== orderOf(shadow, shared)) fallbacks.push(path);
        const out: unknown[] = [];
        for (const item of current) {
          const id = idOf(item)!;
          if (!b.has(id)) out.push(item);
          else if (s.has(id)) out.push(merge3(b.get(id), item, s.get(id), `${path}[]`, fallbacks));
        }
        for (const item of shadow) if (!b.has(idOf(item)!) && !c.has(idOf(item)!)) out.push(item);
        return out;
      }
      const out: unknown[] = [];
      for (const item of shadow) {
        const id = idOf(item)!;
        if (b.has(id) && !c.has(id)) continue;
        out.push(b.has(id) && c.has(id) ? merge3(b.get(id), c.get(id), item, `${path}[]`, fallbacks) : c.get(id) ?? item);
      }
      const present = new Set(out.map(idOf));
      for (const item of current) if (!b.has(idOf(item)!) && !present.has(idOf(item))) out.push(item);
      return out;
    }
    if (SET_ARRAY_KEYS.has(key) && all.every(isPrimitive)) {
      const removed = new Set(boot.filter(x => !current.includes(x)));
      const out = shadow.filter(x => !removed.has(x));
      for (const x of current) if (!boot.includes(x) && !out.includes(x)) out.push(x);
      return out;
    }
  }
  // 原始值/类型不一致：本会话的值即修改本身；两边都改过的列表（有序原始值列表、元素缺字符串 id 的对象等）取本会话并记 fallback
  if (Array.isArray(current)) fallbacks.push(path);
  return current;
}
export function mergeSessionEditsIntoShadow(boot: Record<string, unknown>, current: Record<string, unknown>, shadow: Record<string, unknown>): { state: Record<string, unknown>; kept: string[]; fallbacks: string[] } {
  const fallbacks: string[] = [];
  const kept = [...new Set([...Object.keys(current), ...Object.keys(boot)])].filter(key => !sameJson(current[key], boot[key]));
  const state = merge3(boot, current, shadow, '', fallbacks) as Record<string, unknown>;
  // 遥测只报顶层字段名：更深的路径段可能是角色 id 或中文名
  return { state, kept, fallbacks: [...new Set(fallbacks.map(p => p.replace(/^\./, '').split(/[.[]/)[0]))] };
}
const stateOf = (raw: string | null | undefined): Record<string, unknown> | null => {
  if (!raw) return null;
  try { const state = (JSON.parse(raw) as { state?: unknown } | null)?.state; return state && typeof state === 'object' && !Array.isArray(state) ? state as Record<string, unknown> : null; } catch { return null; }
};
// IDB 启动读失败后挂起的救援：按这几档重试；重试用完仍挂着，由下一次影子写入（能写就说明 IDB 已可读）触发。
const RESCUE_RETRY_DELAYS_MS = [3000, 15000, 60000];
// 「欠救援」标记（localStorage，极小）：{stampAt=挂起方开机账面, at}。IDB 首读失败时写下，重试用完也不撤——
// 只有某个实例成功读到 IDB 并判定完（救回写回成功/影子并不更新/武装已撤）才撤。reviewer H1：iOS 上 IDB 常整会话
// 读不到，若重试用完就撤，下次开机按被旧写推新的 stamp 判影子为旧、撤武装，较新设置永久丢失。
// 72 小时有效：防止 IDB 坏了很久之后，拿很老的影子盖掉这期间主档里攒下的修改。
const RESCUE_PENDING_KEY = 'fall-app-rescue-pending-v1';
const RESCUE_PENDING_TTL_MS = 72 * 3600_000;
function readPeerRescuePending(): { stampAt: number } | null {
  try {
    const value = JSON.parse(localStorage.getItem(RESCUE_PENDING_KEY) || 'null') as { stampAt?: unknown; at?: unknown } | null;
    const stampAt = Number(value?.stampAt), at = Number(value?.at);
    return Number.isFinite(stampAt) && stampAt >= 0 && Number.isFinite(at) && Date.now() - at >= 0 && Date.now() - at < RESCUE_PENDING_TTL_MS ? { stampAt } : null;
  } catch { return null; }
}
function writePeerRescuePending(stampAt: number): void {
  // 已有更早的欠救援在案就保留它（含原时刻）：72 小时界限从第一次欠下算起，不随每次读失败续期。
  if ((readPeerRescuePending()?.stampAt ?? Infinity) <= stampAt) return;
  try { localStorage.setItem(RESCUE_PENDING_KEY, JSON.stringify({ stampAt, at: Date.now() })); } catch { /* 满盘写不进：退回单实例保护 */ }
}
function clearPeerRescuePending(): void {
  try { localStorage.removeItem(RESCUE_PENDING_KEY); } catch { /* 10 分钟后自然失效 */ }
}
let pendingRescue: { opts: RescueOpts; base: RescueBaseline; attempt: number } | null = null;
let rescueRunning = false;
/** A failed later save does not promote its in-memory bytes to the durable archive. */
export function isSettingsArchiveIdbPrimary(): boolean {
  return !!verifiedPrimaryArchive && settingsEpochIsCurrent() && verifiedPrimaryArchive.epoch === settingsRestoreEpoch();
}
export function readSettingsArchivePrimaryRaw(): string | null {
  return isSettingsArchiveIdbPrimary() ? verifiedPrimaryArchive!.raw : null;
}
/** Confirmation belongs to this exact full archive write, never a previous saved status. */
export function readSettingsArchiveWriteConfirmation(): SettingsArchiveWriteConfirmation | null {
  return currentWriteConfirmation?.seq === latestSeq && currentWriteConfirmation.epoch === settingsRestoreEpoch()
    && settingsEpochIsCurrent() ? currentWriteConfirmation : null;
}
let settingsSaveStatus: SettingsSaveStatus = { state: 'unknown', at: 0 };
export function readSettingsSaveStatus(): SettingsSaveStatus { return settingsSaveStatus; }
function publishSettingsSaveStatus(state: SettingsSaveStatus['state'], seq: number, epoch: string): void {
  if (seq !== latestSeq || epoch !== latestEpoch || !settingsEpochIsCurrent() || epoch !== settingsRestoreEpoch()) return;
  settingsSaveStatus = { state, at: seq };
  try { window.dispatchEvent(new CustomEvent(SETTINGS_SAVE_EVENT, { detail: settingsSaveStatus })); } catch { /* non-DOM callers */ }
}

/** Identity changes only for an explicit action, even when it reselects the same mode. */
export function readSettingsModeChoice(): Readonly<ModeChoice> | null { return latestModeChoice; }

type ModeChoiceState = ModeChoice & {
  setManualDarkMode: (mode: 'light' | 'dark', source?: 'legacy-promotion') => void;
  toggleAutoNightMode: () => void;
  setAutoNightSchedule: (startMinute: number, endMinute: number) => void;
};
/** Track explicit choices, not startup image hydration or automatic clock writes. */
export function trackSettingsModeChoices(store: { getState: () => ModeChoiceState; getInitialState?: () => ModeChoiceState }): void {
  const state = store.getState();
  const remember = () => {
    const { darkMode, autoNightMode, darkModeManualDay, autoNightStartMinute, autoNightEndMinute } = store.getState();
    latestModeChoice = { darkMode, autoNightMode, darkModeManualDay, autoNightStartMinute, autoNightEndMinute };
  };
  const wrap = (actions: typeof state) => {
    const manual = actions.setManualDarkMode;
    actions.setManualDarkMode = (mode, source) => {
      manual(mode, source);
      if (source !== 'legacy-promotion') remember();
    };
    const automatic = actions.toggleAutoNightMode;
    actions.toggleAutoNightMode = () => { automatic(); remember(); };
    const schedule = actions.setAutoNightSchedule;
    actions.setAutoNightSchedule = (startMinute, endMinute) => { schedule(startMinute, endMinute); remember(); };
  };
  wrap(state);
  // A restore merges against getInitialState(), so its actions must retain the
  // same tracker after rehydration instead of silently losing explicit intent.
  const initial = store.getInitialState?.();
  if (initial && initial !== state) wrap(initial);
}

/** 救援 rehydrate 窗口内，persist 适配器的 getItem 改读这里；其余时刻恒为 null（走 localStorage）。 */
export function peekShadowOverrideRaw(): string | null {
  return shadowOverrideRaw ?? readSettingsArchivePrimaryRaw();
}

async function flushShadowNow(): Promise<SettingsWriteOutcome> {
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  if (!settingsEpochIsCurrent() || latestEpoch !== settingsRestoreEpoch()) return { ok: false, current: false };
  if (latestRaw == null || latestSeq === lastFlushedSeq) return { ok: latestRaw != null, current: true };
  const seq = latestSeq;
  const raw = latestRaw;
  const epoch = latestEpoch;
  const needsFallback = latestNeedsFallback;
  const isCurrent = () => seq === latestSeq && epoch === latestEpoch && settingsEpochIsCurrent() && epoch === settingsRestoreEpoch();
  // 1024：启动救援因 IDB 读失败挂起时，本会话的状态源自旧主档；影子若武装在案且比启动账面新，
  // 这次写不落（否则 10-22 之后的设置被旧内容永久覆盖），改为立刻重跑救援——这次写得进 IDB 就读得到影子。
  const rescueGuard = pendingRescue;
  try {
    if (rescueGuard) {
      // 影子比本会话开机账面新就不落：武装在案=满盘后较新设置只在影子里；武装已撤=另一实例已把它救回（reviewer M1），
      // 两种都不能让源自旧主档的本会话内容盖上去，改为立刻重跑救援（合并本会话修改）。
      const blocked = await idbAtomicUpdate([SETTINGS_SHADOW_IDB_KEY, SETTINGS_SHADOW_ARMED_IDB_KEY], (values) => ({
        result: Number((values[SETTINGS_SHADOW_IDB_KEY] as { at?: number } | undefined)?.at || 0) > rescueGuard.base.stampAt,
      }));
      if (blocked && pendingRescue) { setTimeout(runPendingRescue, 0); return { ok: false, current: false }; }
      if (pendingRescue === rescueGuard && !rescueRunning) {
        // IDB 可读且影子不比开机账面新：没什么可救。欠救援已了结，重试链按落定通知（reviewer L1：昼夜提升照常跑）。
        pendingRescue = null;
        clearPeerRescuePending();
        notifyRetrySettled('clean');
      }
    }
    const committed = await idbAtomicUpdate([SETTINGS_SHADOW_IDB_KEY], (values) => {
      if (seq !== latestSeq || epoch !== latestEpoch || !settingsEpochIsCurrent() || epoch !== settingsRestoreEpoch()) return { result: false };
      const prior = values[SETTINGS_SHADOW_IDB_KEY] as { at?: number } | undefined;
      if (Number(prior?.at || 0) > seq) return { result: false };
      return { set: {
        [SETTINGS_SHADOW_IDB_KEY]: { at: seq, raw },
        ...(needsFallback ? { [SETTINGS_SHADOW_ARMED_IDB_KEY]: { at: seq, primary: true } } : {}),
      }, result: true };
    });
    if (!committed) {
      if (isCurrent()) throw new Error('另一页面已保存更新的设置，请刷新后重试');
      return { ok: false, current: false };
    }
    // A second transaction verifies durable bytes and the recovery marker
    // together; a completed put call alone is not a successful fallback save.
    const verified = await idbAtomicUpdate([SETTINGS_SHADOW_IDB_KEY, SETTINGS_SHADOW_ARMED_IDB_KEY], (values) => {
      const saved = values[SETTINGS_SHADOW_IDB_KEY] as { at?: number; raw?: string } | undefined;
      const armed = values[SETTINGS_SHADOW_ARMED_IDB_KEY] as { at?: number; primary?: boolean } | undefined;
      return { result: saved?.at === seq && saved.raw === raw && (!needsFallback || armed?.at === seq)
        && (!needsFallback || armed?.primary === true) };
    });
    if (!verified) throw new Error('设置备用档读回校验失败');
    if (seq > lastFlushedSeq) lastFlushedSeq = seq;
    // The bootstrap script cannot await IDB. Bind only the latest durable mode to
    // this tab and the unchanged old archive; later writes/restore invalidate it.
    if (isCurrent()) {
      try { recordCommittedShadowMode(raw, localStorage, sessionStorage); } catch { /* optional paint metadata */ }
      try { recordCommittedShadowLaunch(raw, localStorage, seq); } catch { /* optional launch identity */ }
      if (needsFallback) verifiedPrimaryArchive = { raw, epoch };
      publishSettingsSaveStatus(needsFallback ? 'fallback' : 'local', seq, epoch);
    }
    return { ok: true, get current() { return isCurrent(); } };
  } catch (error) {
    if (needsFallback) publishSettingsSaveStatus('failed', seq, epoch);
    return { ok: false, get current() { return isCurrent(); }, error };
  }
}

function scheduleShadowFlush(immediate: true): Promise<SettingsWriteOutcome>;
function scheduleShadowFlush(immediate: false): void;
function scheduleShadowFlush(immediate: boolean): Promise<SettingsWriteOutcome> | void {
  if (immediate) return flushShadowNow();
  if (flushTimer) return; // 首次调度定住到点时刻，flush 时取 latestRaw=写最新值，天然合并连拖滑杆
  flushTimer = setTimeout(() => { flushTimer = null; void flushShadowNow(); }, SHADOW_FLUSH_DEBOUNCE_MS);
}

/**
 * persist 适配器每次写主档后调用（appStore storage.setItem 接线）。
 * 成功：刷新 stamp + 防抖落影子 + 撤除武装；失败：立即落影子 + 武装救援。
 */
export function recordSettingsArchiveWrite(raw: string, ok: boolean): Promise<SettingsWriteOutcome> | void {
  if (typeof window === 'undefined') return;
  archiveWriteRevision++;
  const seq = Date.now();
  latestRaw = raw;
  latestEpoch = settingsRestoreEpoch();
  latestNeedsFallback = !ok;
  latestSeq = Math.max(seq, latestSeq + 1); // 同毫秒连写也保持严格递增
  const writeSeq = latestSeq;
  const writeEpoch = latestEpoch;
  const writeRevision = archiveWriteRevision;
  const isWriteCurrent = () => writeSeq === latestSeq && writeEpoch === settingsRestoreEpoch()
    && writeRevision === archiveWriteRevision && settingsEpochIsCurrent();
  currentWriteConfirmation = null;
  if (ok) {
    try { clearCommittedShadowLaunch(); } catch { /* optional launch metadata */ }
    verifiedPrimaryArchive = null;
    currentWriteConfirmation = { raw, seq: writeSeq, epoch: writeEpoch,
      completion: Promise.resolve({ ok: true, get current() { return isWriteCurrent(); } }) };
    publishSettingsSaveStatus('local', latestSeq, latestEpoch);
    try { localStorage.setItem(SETTINGS_ARCHIVE_STAMP_KEY, String(latestSeq)); } catch { /* stamp 写不进：影子同序号平票，救援不触发，安全 */ }
    if (armedKnown) {
      armedKnown = false;
      void idbDel(SETTINGS_SHADOW_ARMED_IDB_KEY).catch(() => { armedKnown = true; });
    }
    scheduleShadowFlush(false);
  } else {
    armedKnown = true;
    publishSettingsSaveStatus('pending', latestSeq, latestEpoch);
    const completion = scheduleShadowFlush(true);
    currentWriteConfirmation = { raw, seq: writeSeq, epoch: writeEpoch, completion };
    return completion;
  }
}

// ── 四六六〇批：本会话外部直写戳（模块态，0=本会话没发生过）──
// 设置云保险(4320)的「无钥守望恢复」拿开机出生快照当判据、用覆盖语义拉云档：新设备无钥开机后
// 30分钟守望窗内，用户完全来得及先用备份文件导入(importAllData)再去填接入密钥——填完钥匙那一拍
// 守望开火，云端旧档就把用户亲手导入的档案整包盖掉并强制重载。这枚戳让自动恢复在开火前认出
// 「本会话已有外部直写=本机档案是用户亲手选的状态」，让路并放行推送（由推送把导入档送成云端新档）。
let lastExternalArchiveWriteAt = 0;

/** 本会话最近一次外部直写主档的时刻（毫秒；0=没发生过）。只在浏览器会话内有意义，刷新即清零。 */
export function getLastExternalArchiveWriteAt(): number {
  return lastExternalArchiveWriteAt;
}

/**
 * 绕过 persist 适配器直写主档的路径（备份恢复 importAllData / 导入建角色 ensureImportRoles）
 * 完成后必须调用：把 stamp 推到现在并撤除武装，旧影子从此判老，绝不反盖刚恢复的档案；
 * 随后用主档现值刷新影子，让两边立即一致。
 */
export function markSettingsArchiveExternallyWritten(): void {
  archiveWriteRevision++;
  externalArchiveWriteRevision++;
  verifiedPrimaryArchive = null;
  currentWriteConfirmation = null;
  pendingRescue = null; // 用户亲手恢复/导入的档案为准，挂起的旧影子救援作废
  clearPeerRescuePending(); // 欠救援同样作废：否则 72 小时内下次开机会按旧账面拿旧影子盖掉刚恢复的档案
  lastExternalArchiveWriteAt = Date.now(); // 会话戳在 window 守卫之前：node 契约测试可真跑「调用即记账」
  if (typeof window === 'undefined') return;
  try { clearCommittedShadowLaunch(); } catch { /* stamp failure cannot retain an obsolete readable hint */ }
  const seq = Date.now();
  try { localStorage.setItem(SETTINGS_ARCHIVE_STAMP_KEY, String(seq)); } catch { /* 写不进也照样撤武装，影子只会更老 */ }
  armedKnown = false;
  void idbDel(SETTINGS_SHADOW_ARMED_IDB_KEY).catch(() => { /* 撤不掉时救援判据仍要求影子更新，安全 */ });
  try {
    const raw = localStorage.getItem(SETTINGS_ARCHIVE_KEY);
    if (typeof raw === 'string' && raw) {
      latestRaw = raw;
      latestEpoch = settingsRestoreEpoch();
      latestNeedsFallback = false;
      latestSeq = Math.max(seq, latestSeq + 1);
      void flushShadowNow();
    }
  } catch { /* 读不到就等下一次正常写盘刷新影子 */ }
}

function detectEntryBundle(): string {
  // 与 clientErrorReport.detectAppVersion 同法但独立实现（二八二〇批 kb 黑匣子同款取舍：
  // 那边是模块私有缓存变量，不值得为观测旁路改导出面）。
  try {
    const scripts = document.querySelectorAll('script[src]');
    for (const s of scripts) {
      const m = (s as HTMLScriptElement).src.match(/index-[A-Za-z0-9_-]+\.js/);
      if (m) return m[0];
    }
  } catch { /* dev/异常环境 */ }
  return 'dev';
}

function postRescueTelemetry(shadowAt: number, stampAt: number, wroteBack: boolean, attempt = 0): void {
  // 救援真发生=该设备主档写盘断过粮，这条痕迹是远程确诊配额病的第一手证据（走七八〇设备错误
  // 通道，k='storage'）。每次启动至多一发，无需节流闸；零聊天内容零隐私。
  try {
    if (typeof window === 'undefined' || typeof window.fetch !== 'function') return;
    void window.fetch(CLIENT_ERROR_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        k: 'storage',
        m: `shadow-rescue applied shadowAt=${shadowAt} stampAt=${stampAt} writeBack=${wroteBack ? 'ok' : 'failed'}`.slice(0, 200),
        s: attempt ? `retry=${attempt}` : '',
        p: 'storage-guard',
        v: detectEntryBundle(),
      }),
      keepalive: true,
    }).catch(() => { /* 报不出去就算了 */ });
  } catch { /* 观测层绝不反噬 App */ }
}

// 1024：没救成的分支（IDB 启动读失败、武装在案却判旧）同一通道也报——10-23 08:40 那次静默回档就是缺这条才看不见。
function postStorageTelemetry(message: string): void {
  try {
    if (typeof window === 'undefined' || typeof window.fetch !== 'function') return;
    void window.fetch(CLIENT_ERROR_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ k: 'storage', m: message.slice(0, 200), s: '', p: 'storage-guard', v: detectEntryBundle() }),
      keepalive: true,
    }).catch(() => { /* 报不出去就算了 */ });
  } catch { /* 观测层绝不反噬 App */ }
}

export type ShadowRescueOutcome = 'rescued' | 'rescued-writeback-failed' | 'clean' | 'shadow-stale' | 'unavailable';

/**
 * 启动引导（appStore 底部调用一次）：武装在案且影子更新 → 用影子整树 rehydrate 并尝试写回主档。
 * 健康设备两次 IDB 读后即返回 'clean'，零副作用。
 */
let startupSettingsRescue: Promise<ShadowRescueOutcome> = Promise.resolve('unavailable');

/** Only a validated pending-mode return waits; callers keep the ordinary boot path. */
export function waitForStartupSettingsRescue(maxWaitMs = 900): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, maxWaitMs);
    void startupSettingsRescue.then(() => { clearTimeout(timer); resolve(); }, () => { clearTimeout(timer); resolve(); });
  });
}

export function rescueSettingsArchiveIfNewer(opts: RescueOpts): Promise<ShadowRescueOutcome> {
  startupSettingsRescue = performSettingsArchiveRescue(opts);
  return startupSettingsRescue;
}

const retrySettledListeners: Array<(outcome: ShadowRescueOutcome) => void> = [];
/** 重试链（IDB 首读失败后）落定时通知：读成了（不论救没救）或重试用完；启动时的首个 promise 只代表第一次尝试。 */
export function onSettingsRescueRetrySettled(listener: (outcome: ShadowRescueOutcome) => void): void { retrySettledListeners.push(listener); }
/** 启动救援因 IDB 读失败仍挂着（会重试）：此时的状态源自旧主档，别据此做自动提升之类的派生写。 */
export function isSettingsRescuePending(): boolean { return pendingRescue != null && RESCUE_RETRY_DELAYS_MS[pendingRescue.attempt] !== undefined; }

function runPendingRescue(): void {
  const pending = pendingRescue;
  if (!pending || rescueRunning) return;
  // pendingRescue 保持在案直到这次读成功（performSettingsArchiveRescue 读成后撤），读期间旧内容照样不许落影子。
  rescueRunning = true;
  const run = performSettingsArchiveRescue(pending.opts, pending.base, pending.attempt + 1);
  startupSettingsRescue = run;
  void run.then((outcome) => {
    rescueRunning = false;
    if (!isSettingsRescuePending()) notifyRetrySettled(outcome);
  }, () => { rescueRunning = false; });
}
function notifyRetrySettled(outcome: ShadowRescueOutcome): void {
  for (const listener of retrySettledListeners) try { listener(outcome); } catch { /* 观察者异常不影响救援 */ }
}

async function performSettingsArchiveRescue(opts: RescueOpts, baseline?: RescueBaseline, attempt = 0): Promise<ShadowRescueOutcome> {
  if (typeof window === 'undefined') return 'unavailable';
  // 必须在第一个 await 之前取：读 IDB 期间本会话写回的是按旧主档水合出的状态（10-23 08:40 实录：满盘时
  // 与旧档同尺寸照样写得进），它推新的 stamp 不能让更新的影子显得「旧」。
  // 账面取模块求值时的 stamp、写序号从 0 起算：水合期间（救援开跑前）的写回同样算本会话自己的旧写。
  let bootStampAt = moduleBootStampAt;
  // reviewer⑤：另一个实例（标签页/PWA）的救援正挂起时，它开机那笔旧写回已推新 stamp；本实例按它的开机账面判，
  // 否则会把更新的影子判旧并撤武装，挂起那边重试时就什么都救不回了。
  let peerPending = false;
  if (!baseline) {
    const peer = readPeerRescuePending();
    if (peer && peer.stampAt < bootStampAt) { bootStampAt = peer.stampAt; peerPending = true; }
  }
  let bootState: unknown = null;
  if (!baseline) try { bootState = opts.captureState?.() ?? null; } catch { /* 取不到就退回原行为：只合并昼夜选择 */ }
  const base: RescueBaseline = baseline ?? { stampAt: bootStampAt, epoch: settingsRestoreEpoch(), writeRevision: 0,
    externalRevision: externalArchiveWriteRevision, modeChoice: latestModeChoice, bootState, peerPending };
  const epoch = base.epoch;
  const startedWriteRevision = base.writeRevision;
  const startedExternalRevision = base.externalRevision;
  const startedModeChoice = base.modeChoice;
  let armedAt = 0;
  let persistedPrimary = false;
  let shadowAt = 0;
  let raw = '';
  try {
    const [armed, shadow] = await Promise.all([
      idbGet<{ at?: unknown; primary?: unknown }>(SETTINGS_SHADOW_ARMED_IDB_KEY),
      idbGet<{ at?: unknown; raw?: unknown }>(SETTINGS_SHADOW_IDB_KEY),
    ]);
    armedAt = Number(armed?.at) || 0;
    persistedPrimary = armed?.primary === true;
    shadowAt = Number(shadow?.at) || 0;
    raw = typeof shadow?.raw === 'string' ? shadow.raw : '';
  } catch (error) {
    // 读不到≠没有更新的影子：挂起救援并重试；挂起期间本会话的旧内容不许覆盖影子（见 flushShadowNow）。
    pendingRescue = { opts, base, attempt };
    if (attempt === 0) writePeerRescuePending(base.stampAt);
    const delay = RESCUE_RETRY_DELAYS_MS[attempt];
    if (attempt === 0 || delay === undefined) {
      postStorageTelemetry(`shadow-rescue unavailable reason=idb-read attempt=${attempt} err=${String((error as Error)?.message || error).slice(0, 60)}`);
    }
    if (delay !== undefined) setTimeout(runPendingRescue, delay);
    return 'unavailable';
  }
  pendingRescue = null; // 读到了：是否救援由本次判定，救援自己的提交不能再被挂起闸拦下
  if (!settingsEpochIsCurrent() || epoch !== settingsRestoreEpoch()) return 'shadow-stale';
  if (externalArchiveWriteRevision !== startedExternalRevision) return 'shadow-stale';
  if (armedAt > 0) armedKnown = true;
  let stampAt = 0;
  try { stampAt = Number(localStorage.getItem(SETTINGS_ARCHIVE_STAMP_KEY)) || 0; } catch { /* 读不到按0，只影响是否救援，不动数据 */ }
  // 本会话自己写过：那些写都源自启动水合的旧主档，按启动账面判；没写过而 stamp 变了=别的页面写了新档，仍以它为准。
  if (archiveWriteRevision !== startedWriteRevision || base.peerPending) stampAt = base.stampAt;
  // reviewer M1：本实例挂起期间另一实例已把影子救回（武装撤了、影子比本会话开机账面新）——本会话内存仍是旧主档
  // 加本会话修改，返回 clean 会让下一次写把它盖回去；按救援路径合并本会话修改后重新水合。
  const peerRestored = attempt > 0 && armedAt <= 0 && shadowAt > base.stampAt && !!raw;
  if (!peerRestored && (!shouldRescueFromShadow({ armedAt, shadowAt, stampAt }) || !raw)) {
    if (armedAt > 0 && shadowAt <= stampAt) {
      // 武装残留但影子并不比主档新（上次断粮后已有成功写盘、只是撤武装那笔 idbDel 没落成）：清账回常态。
      armedKnown = false;
      void idbDel(SETTINGS_SHADOW_ARMED_IDB_KEY).catch(() => { /* 清不掉下次再清 */ });
      postStorageTelemetry(`shadow-rescue skipped reason=shadow-not-newer shadowAt=${shadowAt} stampAt=${stampAt}`);
      clearPeerRescuePending(); // 欠救援已判定了结：影子并不更新
      return 'shadow-stale';
    }
    if (armedAt <= 0) clearPeerRescuePending(); // 没有武装影子可救：欠救援了结
    return 'clean';
  }
  let sessionEdited = false;
  try {
    const parsed = JSON.parse(raw) as { state?: unknown } | null;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.state !== 'object' || parsed.state === null) return 'unavailable';
    // Keep every field from the complete durable shadow, except fields this
    // session changed relative to its boot hydration (see mergeSessionEditsIntoShadow).
    // 只有真要救援、且本会话状态确实换过引用时才序列化（开机与 clean 路径零开销）。
    let liveState: unknown = null;
    try { liveState = base.bootState != null ? opts.captureState?.() : null; } catch { liveState = null; }
    if (base.bootState != null && liveState != null && liveState !== base.bootState && opts.serializeState) {
      let bootState: Record<string, unknown> | null = null, currentState: Record<string, unknown> | null = null;
      try { bootState = stateOf(opts.serializeState(base.bootState)); currentState = stateOf(opts.serializeState(liveState)); } catch { bootState = currentState = null; }
      if (bootState && currentState) {
        const merged = mergeSessionEditsIntoShadow(bootState, currentState, parsed.state as Record<string, unknown>);
        if (merged.kept.length) {
          sessionEdited = true;
          parsed.state = merged.state;
          raw = JSON.stringify(parsed);
          postStorageTelemetry(`shadow-rescue merged session-edits=${merged.kept.slice(0, 8).join(',').slice(0, 100)}${merged.fallbacks.length ? ` fallback=${merged.fallbacks.slice(0, 3).join(',').slice(0, 60)}` : ''} attempt=${attempt}`);
        }
      }
    }
    if (latestModeChoice !== startedModeChoice && latestModeChoice) {
      parsed.state = { ...(parsed.state as Record<string, unknown>), ...latestModeChoice };
      raw = JSON.stringify(parsed);
    }
  } catch { return 'unavailable'; }
  // 按另一实例挂起账面救援：挂起方若已关闭，它在挂起期的修改不在影子里（已接受的窄边角），记一笔以便量化
  if (base.peerPending) postStorageTelemetry(`shadow-rescue peer-pending session-edited=${sessionEdited ? 1 : 0} attempt=${attempt}`);
  const writeRevisionBeforeHydrate = archiveWriteRevision;
  const needsShadowCommit = writeRevisionBeforeHydrate !== startedWriteRevision || latestModeChoice !== startedModeChoice || sessionEdited;
  shadowOverrideRaw = raw;
  try {
    await opts.rehydrate();
  } catch {
    shadowOverrideRaw = null;
    return 'unavailable'; // rehydrate 没成：localStorage 现值原样在场，等于本次救援未发生
  }
  shadowOverrideRaw = null;
  if (!settingsEpochIsCurrent() || epoch !== settingsRestoreEpoch()) return 'shadow-stale';
  if (externalArchiveWriteRevision !== startedExternalRevision || archiveWriteRevision !== writeRevisionBeforeHydrate) return 'shadow-stale';
  if (needsShadowCommit) {
    // Startup auto-writes or the user's edit may have persisted a partial old
    // archive during the read. Commit the restored full archive again, including
    // the latest mode choice; it is not already durable merely because we read IDB.
    let wroteBack = false;
    if (!persistedPrimary) {
      try { wroteBack = opts.writeBack(raw); } catch { /* keep the complete shadow */ }
    }
    const pendingFlush = recordSettingsArchiveWrite(raw, wroteBack);
    if (pendingFlush) await pendingFlush;
    else await flushShadowNow();
    postRescueTelemetry(shadowAt, stampAt, wroteBack, attempt);
    if (wroteBack) clearPeerRescuePending(); // 救回且写回主档成功：欠救援了结（写回失败则留着，下次开机还按旧账面判）
    return wroteBack ? 'rescued' : 'rescued-writeback-failed';
  }
  latestRaw = raw;
  latestEpoch = epoch;
  latestNeedsFallback = true;
  latestSeq = Math.max(shadowAt, latestSeq);
  lastFlushedSeq = latestSeq;
  let wroteBack = false;
  if (!persistedPrimary) {
    try { wroteBack = opts.writeBack(raw); } catch { wroteBack = false; }
  }
  if (wroteBack) {
    try { localStorage.setItem(SETTINGS_ARCHIVE_STAMP_KEY, String(shadowAt)); } catch { /* 平票即止，安全 */ }
    latestNeedsFallback = false;
    armedKnown = false;
    void idbDel(SETTINGS_SHADOW_ARMED_IDB_KEY).catch(() => { /* 下次成功写盘还会再撤 */ });
    clearPeerRescuePending();
  }
  if (wroteBack) publishSettingsSaveStatus('local', latestSeq, epoch);
  else {
    lastFlushedSeq = 0;
    const completion = flushShadowNow(); // renew legacy fallback atomically and verify before showing saved
    currentWriteConfirmation = { raw, seq: latestSeq, epoch, completion };
    await completion;
  }
  if (wroteBack) {
    const rescuedSeq = latestSeq;
    const rescuedRevision = archiveWriteRevision;
    currentWriteConfirmation = { raw, seq: rescuedSeq, epoch, completion: Promise.resolve({ ok: true,
      get current() { return rescuedSeq === latestSeq && rescuedRevision === archiveWriteRevision
        && epoch === settingsRestoreEpoch() && settingsEpochIsCurrent(); } }) };
  }
  postRescueTelemetry(shadowAt, stampAt, wroteBack, attempt);
  return wroteBack ? 'rescued' : 'rescued-writeback-failed';
}

// 切后台/关页立即 flush 挂起的影子（与 appStore 底图 IDB 的 M11② flush 同一姿势）：
// 传完最后一拖滑杆立刻杀 App，防抖窗内的最新值也不丢。
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void flushShadowNow(); });
  window.addEventListener('pagehide', () => { void flushShadowNow(); });
}
