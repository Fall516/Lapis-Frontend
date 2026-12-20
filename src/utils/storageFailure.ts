import { CLIENT_ERROR_ENDPOINT, createClientErrorGate } from './clientErrorReport.ts';
import { isDisposablePageCacheKey } from './backupPolicy.ts';
import { inspectQuotaDisplayCaches } from './quotaDisplayCacheCleanup.ts';

export type StorageFailureKind = 'quota' | 'unavailable' | 'write-failed';
export type StorageBackend = 'localStorage' | 'indexedDB' | 'unknown';

export interface StorageFailureDetail {
  kind: StorageFailureKind;
  area: string;
  message: string;
  at: number;
  backend?: StorageBackend;
}

const NOTICE_COOLDOWN_MS = 15 * 60 * 1000;
const NOTICE_DISMISS_MS = 24 * 60 * 60 * 1000;
const FAILURE_CONFIRM_WINDOW_MS = 2 * 60 * 1000;
const NOTICE_SESSION_KEY = 'xy-storage-notice-v2';
let lastNoticeAt = 0;

function errorText(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'string') return error;
  const value = error as { name?: unknown; message?: unknown; code?: unknown };
  return `${String(value.name || '')} ${String(value.message || '')} ${String(value.code || '')}`.trim();
}

export function classifyStorageFailure(error: unknown): StorageFailureKind {
  const text = errorText(error);
  if (/(QuotaExceededError|quota.{0,12}(?:exceed|full)|storage.{0,12}full|disk.{0,12}full|not enough (?:space|storage)|(?:^|\s)(?:22|1014)(?:\s|$))/i.test(text)) {
    return 'quota';
  }
  if (/(SecurityError|InvalidStateError|NotAllowedError|private browsing|incognito|access.{0,8}denied|blocked)/i.test(text)) {
    return 'unavailable';
  }
  return 'write-failed';
}

export function storageFailureMessage(kind: StorageFailureKind, area = '内容', backend: StorageBackend = 'unknown'): string {
  const location = backend === 'localStorage' ? '设置档案区' : backend === 'indexedDB' ? '本机数据库' : '本机存储';
  if (kind === 'quota') {
    const next = backend === 'localStorage'
      ? '可在存储管理中清理可再生页面缓存，再重新保存刚才的改动。底图保存在另一个数据库，删除底图未必能释放这里的空间'
      : backend === 'indexedDB'
        ? '请先备份并检查浏览器存储空间，再重试保存。清理设置区页面缓存不保证能解决数据库配额不足'
        : '暂未确定哪个存储区写入失败，请保留当前页面并重试保存';
    return `Fall网页的本机存储空间不足（不等于手机剩余容量）：${location}保存${area}失败，刚才的改动可能没存上。${next}`;
  }
  if (kind === 'unavailable') return `浏览器暂时不允许保存${area}（${location}），刚才的改动可能没存上。请退出无痕模式或稍后重试`;
  return `本机保存${area}时失败了（${location}），刚才的改动可能没存上。可以关闭提示后稍后重试`;
}

interface StorageNoticeSession {
  lastAt?: number;
  dismissedUntil?: number;
  dismissedKey?: string;
  pendingAt?: number;
  pendingKey?: string;
}

/**
 * 三八五〇批：本机存储用量速写（纯函数，storage 可注入供测试）。
 * 只输出键名与近似体积（localStorage 按 UTF-16 计，1字符≈2字节），零内容零隐私——
 * 随存储失败遥测上桨，管理端一眼看清配额被哪几把键吃掉。
 */
export function summarizeLocalStorageUsage(
  storage?: Pick<Storage, 'key' | 'getItem' | 'length'> | null,
  topN = 4,
): string {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!s) return '';
    const rows: Array<{ key: string; chars: number }> = [];
    let total = 0;
    for (let i = 0; i < s.length; i++) {
      const key = s.key(i);
      if (!key) continue;
      const chars = key.length + (s.getItem(key)?.length || 0);
      total += chars;
      rows.push({ key, chars });
    }
    rows.sort((a, b) => b.chars - a.chars);
    const kb = (chars: number) => `${Math.max(1, Math.round(chars / 512))}KB`; // ≈字节/1024，UTF-16×2
    const top = rows.slice(0, Math.max(0, topN)).map((r) => `${r.key.slice(0, 28)}≈${kb(r.chars)}`).join(' ');
    return `total≈${kb(total)} ${top}`.trim();
  } catch {
    return '';
  }
}

// ── 三八五〇批：存储写失败遥测（走七八〇设备错误通道，k='storage'）──
// 病史：配额满导致「设置随关App被取消」，但写失败只弹本机横幅、服务器全程看不见=观测盲区，
// 只能靠用户口述猜。现在确认级失败（confirmed 或二连击）附带用量速写上报，管理端
// /api/admin/client-errors 按 k='storage' 过滤即得真机配额实况。节流与 kb 黑匣子同款
//（同签名10分钟一笔、30分钟全局≤3），上报层任何异常都被吞掉，绝不反噬 App。
let telemetryGate: ReturnType<typeof createClientErrorGate> | null = null;

function detectEntryBundle(): string {
  try {
    const scripts = document.querySelectorAll('script[src]');
    for (const s of scripts) {
      const m = (s as HTMLScriptElement).src.match(/index-[A-Za-z0-9_-]+\.js/);
      if (m) return m[0];
    }
  } catch { /* dev/异常环境 */ }
  return 'dev';
}

function postStorageFailureTelemetry(kind: StorageFailureKind, area: string, error: unknown, now: number): void {
  try {
    if (typeof window === 'undefined' || typeof window.fetch !== 'function') return;
    if (!telemetryGate) telemetryGate = createClientErrorGate({ dedupeMs: 10 * 60000, windowMs: 30 * 60000, maxPerWindow: 3 });
    if (!telemetryGate.admit(`storage|${kind}|${area}`, now)) return;
    void window.fetch(CLIENT_ERROR_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        k: 'storage',
        m: `${kind} ${area} ${errorText(error)}`.trim().slice(0, 200),
        s: summarizeLocalStorageUsage().slice(0, 220),
        p: 'storage-guard',
        v: detectEntryBundle(),
      }),
      keepalive: true,
    }).catch(() => { /* 报不出去就算了 */ });
  } catch { /* 观测层绝不反噬 App */ }
}

/** 仅供单元测试复位遥测节流闸，不在业务代码调用。 */
export function resetStorageTelemetryGateForTest(): void {
  telemetryGate = null;
}

function readNoticeSession(): StorageNoticeSession {
  try {
    const value = JSON.parse(sessionStorage.getItem(NOTICE_SESSION_KEY) || '{}');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

function writeNoticeSession(value: StorageNoticeSession): void {
  try { sessionStorage.setItem(NOTICE_SESSION_KEY, JSON.stringify(value)); } catch { /* SSR/隐私模式 */ }
}

/**
 * 所有 localStorage / IndexedDB 写失败共用一个入口和一把节流锁。
 * 不能把任意异常都叫作“配额满”，也不能让不同模块各弹一次。
 */
/**
 * 一〇一七批·B9：提示里带上真实错误名（如 idb-transaction-timeout、QuotaExceededError、UnknownError），
 * 用户截图即可分辨是配额、连接断开还是提交超时；只截短，不含任何用户内容。
 */
export function storageFailureReason(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'string') return error.slice(0, 80);
  const value = error as { name?: unknown; message?: unknown };
  const name = String(value.name || '').trim();
  const message = String(value.message || '').trim();
  const text = name && name !== 'Error' ? (message && !message.startsWith(name) ? `${name}: ${message}` : name) : message;
  return text.replace(/\s+/g, ' ').slice(0, 80);
}

export function reportStorageFailure(error: unknown, area = '内容', opts?: {
  confirmed?: boolean; backend?: StorageBackend;
  /** 在提示末尾附上真实错误名（storageFailureReason）。 */
  withReason?: boolean;
  /** 原后端失败但已暂存到别处（例：设置档案区），提示改说“已暂存、会自动补写”，不再说可能没存上。 */
  savedTo?: string;
}): StorageFailureDetail | null {
  const now = Date.now();
  const kind = classifyStorageFailure(error);
  const backend = opts?.backend || 'unknown';
  const noticeKey = `${kind}:${area}:${backend}`;
  const session = readNoticeSession();
  // 三八五〇批：确认级失败（显式 confirmed，或确认窗内二连击）先发遥测再走横幅流程——
  // 横幅被用户关闭24h/15分钟冷却期间，服务器侧也要能看见失败还在继续（自己的节流闸另算）。
  const confirmedNow = !!opts?.confirmed
    || (session.pendingKey === noticeKey && now - (session.pendingAt || 0) <= FAILURE_CONFIRM_WINDOW_MS);
  if (confirmedNow) postStorageFailureTelemetry(kind, area, error, now);
  if ((session.dismissedUntil || 0) > now && session.dismissedKey === noticeKey) return null;
  // IndexedDB 在标签切换/版本升级时可能只失败一次。没有经过“安全回收+重试”的入口必须连续失败两次才打扰用户。
  if (!opts?.confirmed && (session.pendingKey !== noticeKey || now - (session.pendingAt || 0) > FAILURE_CONFIRM_WINDOW_MS)) {
    writeNoticeSession({ ...session, pendingKey: noticeKey, pendingAt: now });
    return null;
  }
  if (now - Math.max(lastNoticeAt, session.lastAt || 0) < NOTICE_COOLDOWN_MS) return null;
  lastNoticeAt = now;
  writeNoticeSession({ ...session, lastAt: now, pendingKey: undefined, pendingAt: undefined });
  let message = storageFailureMessage(kind, area, backend);
  if (opts?.savedTo) message = message.replace('刚才的改动可能没存上', `刚才的改动已先暂存到${opts.savedTo}，下次同步会自动补写回去`);
  const reason = opts?.withReason ? storageFailureReason(error) : '';
  if (reason) message = `${message}（错误：${reason}）`;
  const detail: StorageFailureDetail = { kind, area, backend, message, at: now };
  try { window.dispatchEvent(new CustomEvent<StorageFailureDetail>('xy-storage-full', { detail })); } catch { /* SSR */ }
  return detail;
}

/**
 * 用户主动关掉横幅后，同一网页会话内一天不再反复打扰。
 * 只存在 sessionStorage，不占已经吃紧的 localStorage，也不会永久掩盖下一次新会话里的真实故障。
 */
export function dismissStorageFailureNotice(notice: Pick<StorageFailureDetail, 'kind' | 'area' | 'backend'>): void {
  const now = Date.now();
  const session = readNoticeSession();
  writeNoticeSession({
    ...session,
    lastAt: Math.max(session.lastAt || 0, now),
    dismissedUntil: now + NOTICE_DISMISS_MS,
    dismissedKey: `${notice.kind}:${notice.area}:${notice.backend || 'unknown'}`,
  });
}

export interface StorageWriteResult {
  ok: boolean;
  error?: unknown;
  reclaimedKeys: string[];
}

interface ReclaimableCacheGroup {
  keys: string[];
  timestamp: number;
  expected?: Record<string, string>;
}

/**
 * 设置主档写满时只按备份同一分类回收页面镜像缓存，再重试原写入。
 * roaming-data-* 是漫游进度原件，即使含 -data- 也不得回收。
 * 这些键在完整备份里本来就明确排除，真相仍在服务器；聊天、记忆、收藏、角色、
 * 主题图、失败补写箱和任何其它本机唯一数据都不在清理范围。
 */
export function setLocalStorageWithCacheRecovery(
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>,
  name: string,
  value: string,
): StorageWriteResult {
  try {
    storage.setItem(name, value);
    return { ok: true, reclaimedKeys: [] };
  } catch (firstError) {
    if (classifyStorageFailure(firstError) !== 'quota') {
      return { ok: false, error: firstError, reclaimedKeys: [] };
    }

    const grouped = new Map<string, ReclaimableCacheGroup>();
    try {
      const keys: string[] = [];
      const protectedBase = name.endsWith('-meta') ? name.slice(0, -5) : name;
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        const base = key?.endsWith('-meta') ? key.slice(0, -5) : key;
        if (key && key !== name && isDisposablePageCacheKey(key) && base !== protectedBase) keys.push(key);
      }
      for (const key of keys) {
        const base = key.endsWith('-meta') ? key.slice(0, -5) : key;
        const group = grouped.get(base) || { keys: [], timestamp: 0 };
        group.keys.push(key);
        if (key.endsWith('-meta')) {
          try {
            const meta = JSON.parse(storage.getItem(key) || '{}');
            group.timestamp = Number(meta?.timestamp) || 0;
          } catch { /* 坏元信息按最旧处理 */ }
        }
        grouped.set(base, group);
      }
      for (const row of inspectQuotaDisplayCaches(storage)) {
        if (row.key !== name) grouped.set(row.key, { keys: [row.key], timestamp: row.timestamp, expected: { [row.key]: row.value } });
      }
    } catch {
      return { ok: false, error: firstError, reclaimedKeys: [] };
    }

    const reclaimedKeys: string[] = [];
    let retryError: unknown = firstError;
    const candidates = [...grouped.values()].sort((a, b) => a.timestamp - b.timestamp);
    for (const candidate of candidates) {
      try {
        if (candidate.expected && candidate.keys.some(key => storage.getItem(key) !== candidate.expected![key])) continue;
        for (const key of candidate.keys) {
          storage.removeItem(key);
          if (candidate.expected && storage.getItem(key) !== null) throw new Error('额度显示缓存清理未能确认');
          reclaimedKeys.push(key);
        }
        storage.setItem(name, value);
        return { ok: true, reclaimedKeys };
      } catch (error) {
        retryError = error;
        if (classifyStorageFailure(error) !== 'quota') break;
      }
    }
    return { ok: false, error: retryError, reclaimedKeys };
  }
}

/**
 * 四一四〇批：设置档案区（localStorage）用量速算，给设置页存储卡可见化用。
 * 背景：存储卡此前只显示 navigator.storage.estimate 总量（IndexedDB 为主，GB级），
 * 而「存储空间不足」横幅说的是 localStorage（全站仅~5MB）——用户看着 1.2GB/58GB
 * 的富余却被提示"没存上"，两个数根本不是一个池子。这里把真瓶颈亮出来。
 */
export function localStorageUsageApprox(): { bytes: number; keys: number } | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    let chars = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      chars += key.length + (localStorage.getItem(key)?.length || 0);
    }
    return { bytes: chars * 2, keys: localStorage.length }; // UTF-16 每字符≈2字节
  } catch {
    return null;
  }
}

/**
 * 三八五〇批：独立小档（人格传承/游戏卡库等非主档的 zustand persist）共用的
 * localStorage 适配器——zustand 默认 storage 写失败会静默吞错，形态与主档丢档同病。
 * 这里给它们同一条生路：写满先回收 `*-data-*` 页面镜像重试；仍失败=横幅+k='storage'
 * 遥测（confirmed 级，不再静默）。主档 fall-app 另有影子救援记账，不走这里。
 */
export function guardedLocalStorageAdapter(area: string): {
  getItem: (name: string) => string | null;
  setItem: (name: string, value: string) => void;
  removeItem: (name: string) => void;
} {
  return {
    getItem: (name) => localStorage.getItem(name),
    setItem: (name, value) => {
      const result = setLocalStorageWithCacheRecovery(localStorage, name, value);
      if (!result.ok) reportStorageFailure(result.error, area, { confirmed: true, backend: 'localStorage' });
    },
    removeItem: (name) => localStorage.removeItem(name),
  };
}

/** 仅供单元测试复位模块内节流，不在业务代码调用。 */
export function resetStorageFailureThrottleForTest(): void {
  lastNoticeAt = 0;
  try { sessionStorage.removeItem(NOTICE_SESSION_KEY); } catch { /* SSR */ }
}
