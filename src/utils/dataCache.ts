import { setLocalStorageWithCacheRecovery } from './storageFailure';

// 数据缓存按 AI 命名空间隔离：每个 AI 的页面数据缓存互不污染。
// 默认 'companion'，存量缓存（companion-data-*）无缝沿用、行为不变。
let _currentDataAiId = 'companion';

/** 切换当前 AI 的数据缓存命名空间（AI 切换时调用） */
export function setDataCacheAi(aiId: string): void {
  _currentDataAiId = aiId || 'companion';
}

function dataPrefix(): string {
  return `${_currentDataAiId}-data-`;
}
const META_SUFFIX = '-meta';

interface CacheMeta {
  timestamp: number;
  version: number;
}

const CACHE_VERSION = 1;
// 0 = 读取时永不过期：先把本机旧内容立即画出来，不因进页面而清空或转圈。
// 需要“每日核对一次”的页面另用 shouldRefreshDaily() 判断；手动刷新仍由页面显式触发。
const DEFAULT_TTL = 0;
export const DAILY_AUTO_REFRESH_MS = 24 * 60 * 60 * 1000;

export function getCache<T>(key: string, ttl: number = DEFAULT_TTL): T | null {
  try {
    const meta = localStorage.getItem(dataPrefix() + key + META_SUFFIX);
    if (!meta) return null;
    const { version, timestamp } = JSON.parse(meta) as CacheMeta;
    if (version !== CACHE_VERSION) {
      clearCache(key);
      return null;
    }
    if (ttl > 0 && Date.now() - timestamp > ttl) {
      clearCache(key);
      return null;
    }
    const raw = localStorage.getItem(dataPrefix() + key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function setCache<T>(key: string, data: T): void {
  const dataKey = dataPrefix() + key;
  const metaKey = dataKey + META_SUFFIX;
  // 页面镜像都能从服务器重新下载：写满时只淘汰最旧的同类 *-data-* 缓存并自动重试，
  // 绝不动聊天、共同记忆、人格、相册、设置或补写箱；即使最终写不上也静默退化为不缓存，不再弹“内存已满”。
  const dataResult = setLocalStorageWithCacheRecovery(localStorage, dataKey, JSON.stringify(data));
  if (!dataResult.ok) { clearCache(key); return; }
  const metaResult = setLocalStorageWithCacheRecovery(localStorage, metaKey, JSON.stringify({
    timestamp: Date.now(),
    version: CACHE_VERSION,
  } as CacheMeta));
  if (!metaResult.ok) clearCache(key); // 没有元信息的半份缓存不可读，及时收回空间
}

export function clearCache(key: string): void {
  localStorage.removeItem(dataPrefix() + key);
  localStorage.removeItem(dataPrefix() + key + META_SUFFIX);
}

export function getCacheTimestamp(key: string): number | null {
  try {
    const meta = localStorage.getItem(dataPrefix() + key + META_SUFFIX);
    if (!meta) return null;
    return (JSON.parse(meta) as CacheMeta).timestamp;
  } catch {
    return null;
  }
}

/**
 * 本机缓存是否到了每日静默核对时间。
 * 只读时间戳、不删除缓存，因此即使网络失败，页面也继续显示上一次的本机内容。
 */
export function shouldRefreshDaily(key: string, now = Date.now()): boolean {
  const timestamp = getCacheTimestamp(key);
  return timestamp === null || now - timestamp >= DAILY_AUTO_REFRESH_MS;
}

/** 抢占一次“每日自动核对”名额；先落本机时间，失败时也不会在每次进页面反复请求。 */
export function claimDailyRefresh(key: string, now = Date.now()): boolean {
  const markerKey = `daily-refresh-v1:${key}`;
  const lastAttempt = getCacheTimestamp(markerKey) || 0;
  const lastSuccessfulWrite = getCacheTimestamp(key) || 0;
  if (now - Math.max(lastAttempt, lastSuccessfulWrite) < DAILY_AUTO_REFRESH_MS) return false;
  setCache(markerKey, { attemptedAt: now });
  return true;
}

/** 手动刷新/主动写入成功后顺便重置每日自动核对计时。 */
export function markDailyRefresh(key: string): void {
  setCache(`daily-refresh-v1:${key}`, { attemptedAt: Date.now() });
}

/** 二二一〇批：把已抢占的「每日核对」名额退回去。本次核对实际失败（断网/db-token瞬断/
 * 匿名回退时RLS返回200空数组）时调用——下次进页面立刻重试，而不是把失败钉成今天的最终答案。 */
export function releaseDailyRefresh(key: string): void {
  clearCache(`daily-refresh-v1:${key}`);
}

export function clearAllDataCaches(): void {
  const toRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(dataPrefix())) toRemove.push(k);
  }
  toRemove.forEach(k => localStorage.removeItem(k));
}
