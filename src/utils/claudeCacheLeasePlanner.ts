export const CLAUDE_CACHE_TTL_MS = 60 * 60_000; // 六四〇〇批：主会话前缀缓存升到 1 小时档（ENABLE_PROMPT_CACHING_1H）
export const CLAUDE_CACHE_LEASE_MARGIN_MS = 5 * 60_000; // 过期前 5 分钟续约（≈停聊 55 分钟）
export const CLAUDE_CACHE_LEASE_STEP_MS = CLAUDE_CACHE_TTL_MS - CLAUDE_CACHE_LEASE_MARGIN_MS;
export const CLAUDE_CACHE_LEASE_MAX_TOUCHES = 1; // 停聊期间只续一次，不再按 5 分钟×多次心跳
export const CLAUDE_CACHE_LEASE_MIN_OBSERVED_SAMPLES = 5;

export interface CacheLeaseMessageStamp {
  role: 'user' | 'assistant';
  timestamp: number;
  aiId?: string;
  roomId?: string;
  isSystem?: boolean;
}

export interface ClaudeCacheLeaseStage {
  touchNo: 1;
  delayMs: number;
  returnProbability: number;
  observedSamples: number;
  observedAvoidedColdStarts: number;
}

const MIN_REAL_GAP_MS = 15_000;
const MAX_TRAINING_GAP_MS = 6 * 60 * 60_000;
const PRIOR_RETURN_PROBABILITY = 0.2;
const PRIOR_SAMPLE_WEIGHT = 10;

// D4（0911）：桥接在 /quota 宣告缓存短租约整体停用后，前端直接不排期（计划恒空=零定时器、
// 零空往返）。默认未宣告=旧行为；旧桥接没有该字段时照旧，新字段只由桥接真值驱动。
let cacheLeaseDisabled = false;

/** 由 subQuotaClient 在每个真实 /quota 应答里喂入；旧桥接缺字段会显式回落为 false。 */
export function noteClaudeCacheLeaseDisabled(disabled: boolean): void {
  cacheLeaseDisabled = disabled === true;
}

export function isClaudeCacheLeaseDisabled(): boolean {
  return cacheLeaseDisabled;
}

/** 仅测试用：恢复「未宣告=旧行为」的默认状态。 */
export function __resetClaudeCacheLeaseDisabledForTest(): void {
  cacheLeaseDisabled = false;
}

// 只读本机已有消息的角色、方向和时间戳；不把正文交给系统工人，也不产生模型调用。
export function rolePrivateUserTimestamps(messages: CacheLeaseMessageStamp[], roleId: string): number[] {
  const times = messages
    .filter((message) => message.role === 'user'
      && !message.isSystem
      && !message.roomId
      && (message.aiId || 'companion') === roleId
      && Number.isFinite(Number(message.timestamp))
      && Number(message.timestamp) > 0)
    .map((message) => Math.floor(Number(message.timestamp)))
    .sort((a, b) => a - b);
  return [...new Set(times)].slice(-80);
}

export function buildClaudeCacheLeasePlan(userMessageTimes: number[], leaseStepMs: number = CLAUDE_CACHE_LEASE_STEP_MS): ClaudeCacheLeaseStage[] {
  if (cacheLeaseDisabled) return [];
  // 二〇二六〇九一四批·续约间隔自定义：用户可把停聊N分钟续一次改成自己想要的分钟数。
  // 步长只取正数毫秒；0/负/非法回落默认55分钟(CLAUDE_CACHE_LEASE_STEP_MS)，绝不排一个立即触发的空轮。
  const stepMs = Number.isFinite(leaseStepMs) && leaseStepMs > 0 ? leaseStepMs : CLAUDE_CACHE_LEASE_STEP_MS;
  const sorted = [...new Set(userMessageTimes
    .map((value) => Math.floor(Number(value)))
    .filter((value) => Number.isFinite(value) && value > 0))]
    .sort((a, b) => a - b)
    .slice(-80);
  const gaps: number[] = [];
  for (let index = 1; index < sorted.length; index += 1) {
    const gap = sorted[index] - sorted[index - 1];
    if (gap >= MIN_REAL_GAP_MS && gap <= MAX_TRAINING_GAP_MS) gaps.push(gap);
  }

  return ([1] as const).map((touchNo) => {
    const delayMs = stepMs * touchNo;
    const previousExpiryMs = touchNo === 1
      ? CLAUDE_CACHE_TTL_MS
      : stepMs * (touchNo - 1) + CLAUDE_CACHE_TTL_MS;
    const renewedExpiryMs = delayMs + CLAUDE_CACHE_TTL_MS;
    const atRisk = gaps.filter((gap) => gap > delayMs);
    const avoided = atRisk.filter((gap) => gap > previousExpiryMs && gap <= renewedExpiryMs);
    // 少量历史时用 20% 的保守先验收缩，防止一两次巧合把后台轮放大成常驻心跳。
    const returnProbability = (avoided.length + PRIOR_RETURN_PROBABILITY * PRIOR_SAMPLE_WEIGHT)
      / (atRisk.length + PRIOR_SAMPLE_WEIGHT);
    return {
      touchNo,
      delayMs,
      returnProbability: Math.max(0, Math.min(0.75, returnProbability)),
      observedSamples: atRisk.length,
      observedAvoidedColdStarts: avoided.length,
    };
  });
}

export function isHourInWindow(hour: number, startHour: number, endHour: number): boolean {
  const norm = (value: number, fallback: number) => {
    const numeric = Math.floor(Number(value));
    return Number.isFinite(numeric) ? ((numeric % 24) + 24) % 24 : fallback;
  };
  const current = norm(hour, 0);
  const start = norm(startHour, 3);
  const end = norm(endHour, 7);
  return start === end || (start < end ? current >= start && current < end : current >= start || current < end);
}
