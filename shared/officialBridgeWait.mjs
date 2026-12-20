import { COMPACT_OPERATION_TIMEOUT_MS } from './compactOperationTiming.mjs';
// Control-plane only: none of these values are model tokens, usage or prompt text.
export const OFFICIAL_WAIT_VERSION = 1;
export const OFFICIAL_WAIT_HEADER = 'x-pgy-official-wait';
export const OFFICIAL_WAIT_RESPONSE_HEADER = 'x-pgy-official-wait-frame';
export const OFFICIAL_WAIT_GRACE_MS = 30_000;
export const OFFICIAL_WAIT_SETUP_MS = 10_000;
const phases = new Set(['accepted', 'queued', 'running', 'maintenance']);
const aliases = new Set(['default', 'best', 'fable', 'sonnet', 'haiku', 'opus', 'sonnet[1m]', 'opus[1m]', 'opusplan', 'opusplan[1m]']);

export function officialWaitChannel(baseUrl, model) {
  try {
    const url = new URL(baseUrl);
    // A custom API on port 8787 is not authority to extend this server's wait.
    if (!['http:', 'https:'].includes(url.protocol) || url.port !== '8787'
      || !['127.0.0.1', 'localhost', '[::1]', '127.0.0.1'].includes(url.hostname)
      || url.username || url.password) return null;
    const id = String(model || '').trim().toLowerCase();
    if (id.startsWith('claude') || aliases.has(id)) return 'claude';
    if (/^(gpt|chatgpt|codex|o\d)/.test(id)) return 'gpt';
  } catch { /* ordinary API / invalid URL: keep the existing idle policy */ }
  return null;
}

export function validWaitNonce(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
}

// Counts are ceilings for EXISTING compatibility branches, never retry permits.
export function officialWaitPlan({ channel, background = false, vision = false,
  singleRound = false, heartbeat = false, allowDirect = false, protectedWindow = true,
  claudeRunMs = 120_000, claudeTextMs = 600_000, codexRunMs = 115_000,
  maintenanceMs = 90_000, requiredCompact = false } = {}) {
  if (channel !== 'claude' && channel !== 'gpt') return null;
  return {
    channel,
    queueMs: channel === 'claude' && requiredCompact ? COMPACT_OPERATION_TIMEOUT_MS + 30_000
      : background ? 15_000 : 60_000,
    // 1024：Claude 看图轮与文字同预算（桥接 visionDeadlineAt），外层等待须覆盖它，否则外层先掐。
    runMs: channel === 'gpt' ? codexRunMs : heartbeat ? 45_000 : claudeTextMs,
    // GPT: at most a profile rejection, resume and legacy non-role full; role
    // windows remain protected by the original no-full-fallback guard.
    runs: channel === 'gpt' ? protectedWindow ? 2 : 3 : heartbeat || vision || singleRound ? 1 : 4,
    maintenanceMs: channel === 'claude' && requiredCompact ? COMPACT_OPERATION_TIMEOUT_MS
      : channel === 'claude' && !heartbeat && !vision && !background ? maintenanceMs : 0,
    directMs: channel === 'claude' && allowDirect && !vision ? claudeRunMs : 0,
    backoffMs: channel === 'claude' && !heartbeat ? 1200 : 0,
  };
}

export function officialWaitBudget(plan) {
  if (!plan || !['claude', 'gpt'].includes(plan.channel)) return null;
  const integer = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (![15_000, 60_000, COMPACT_OPERATION_TIMEOUT_MS + 30_000].includes(plan.queueMs) || !integer(plan.runMs, 1, 3_600_000)
    || !integer(plan.runs, 1, plan.channel === 'claude' ? 4 : 3)
    || ![0, 90_000, COMPACT_OPERATION_TIMEOUT_MS].includes(plan.maintenanceMs)
    || !integer(plan.directMs, 0, 3_600_000) || ![0, 1200].includes(plan.backoffMs)) return null;
  if (plan.channel === 'gpt' && (plan.maintenanceMs || plan.directMs || plan.backoffMs)) return null;
  if (plan.channel === 'gpt' && plan.queueMs > 60_000) return null;
  return OFFICIAL_WAIT_SETUP_MS + plan.queueMs + plan.runMs * plan.runs
    + plan.maintenanceMs + plan.directMs + plan.backoffMs;
}

export function officialWaitFrame(plan, nonce, phase, sequence, elapsedMs) {
  const budgetMs = officialWaitBudget(plan);
  if (!budgetMs || !validWaitNonce(nonce) || !phases.has(phase)) return null;
  return { pgy_bridge_wait: { v: OFFICIAL_WAIT_VERSION, nonce, phase, sequence,
    plan, remainingMs: Math.max(0, budgetMs - Math.max(0, elapsedMs)) } };
}

// Adopt once. Later progress/heartbeat frames can never move this deadline.
export function acceptOfficialWaitFrame(json, { channel, nonce, accepted = false } = {}) {
  const frame = json?.pgy_bridge_wait;
  if (accepted || !channel || !validWaitNonce(nonce) || !frame || frame.v !== OFFICIAL_WAIT_VERSION
    || frame.nonce !== nonce || frame.phase !== 'accepted' || frame.sequence !== 0
    || frame.plan?.channel !== channel) return null;
  const budgetMs = officialWaitBudget(frame.plan);
  if (!budgetMs || !Number.isSafeInteger(frame.remainingMs)
    || frame.remainingMs < 0 || frame.remainingMs > budgetMs) return null;
  return frame.remainingMs + OFFICIAL_WAIT_GRACE_MS;
}
