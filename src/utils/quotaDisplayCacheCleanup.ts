/** Only verified quota-display snapshots; never the actual usage/paid ledgers. */
export interface QuotaDisplayCacheEntry { key: string; value: string; bytes: number; timestamp: number }
const CLAUDE_WINDOW_FIELDS = ['remainPct', 'remainPctExact', 'resetIn', 'resetAt', 'sevenDayRemainPct', 'sevenDayResetIn', 'sevenDayResetAt', 'staleMin'];
const GPT_WINDOW_FIELDS = ['planType', 'staleMin', 'primary', 'secondary', 'limitId', 'limitName', 'rateLimitReachedType', 'resetCreditsAvailable', 'staleSec'];

const claudeWindowOk = (claude: any): boolean => !!claude && typeof claude === 'object' && !Array.isArray(claude)
  && Object.prototype.hasOwnProperty.call(claude, 'remainPct')
  && (claude.remainPct === null || Number.isFinite(claude.remainPct))
  && (claude.remainPctExact === undefined || claude.remainPctExact === null || Number.isFinite(claude.remainPctExact))
  && Object.keys(claude).every(k => CLAUDE_WINDOW_FIELDS.includes(k));

const gptWindowOk = (gpt: any): boolean => !!gpt && typeof gpt === 'object' && !Array.isArray(gpt)
  && typeof gpt.planType === 'string'
  && ['limitId', 'limitName', 'rateLimitReachedType'].every(k => gpt[k] === undefined || typeof gpt[k] === 'string')
  && ['staleMin', 'staleSec'].every(k => gpt[k] === undefined || Number.isFinite(gpt[k]))
  && (gpt.resetCreditsAvailable === undefined || gpt.resetCreditsAvailable === null || Number.isFinite(gpt.resetCreditsAvailable))
  && Object.keys(gpt).every(k => GPT_WINDOW_FIELDS.includes(k));

const hasOkMark = (payload: any): boolean => Object.prototype.hasOwnProperty.call(payload, 'ok')
  && (payload.ok === null || typeof payload.ok === 'boolean');

export function inspectQuotaDisplayCaches(storage: Pick<Storage, 'length' | 'key' | 'getItem'>): QuotaDisplayCacheEntry[] {
  const rows: QuotaDisplayCacheEntry[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key) continue;
    const sub = key.startsWith('pgy:subquota:v1:');
    const relay = /^pgy:relayquota:v4:[a-z0-9]+-[a-z0-9]+-[a-z0-9]+$/.test(key);
    if (!sub && !relay) continue;
    const value = storage.getItem(key);
    if (value === null) continue;
    try {
      if (sub) {
        const body = JSON.parse(key.slice('pgy:subquota:v1:'.length));
        if (!body || typeof body !== 'object' || Array.isArray(body)
          || typeof body.model !== 'string' || !body.model
          || !(typeof body.internalBridge === 'boolean' || typeof body.baseUrl === 'string')) continue;
        if (Object.keys(body).some(k => !['baseUrl', 'model', 'internalBridge', 'conversationKey'].includes(k))
          || (body.baseUrl !== undefined && typeof body.baseUrl !== 'string')
          || (body.internalBridge !== undefined && typeof body.internalBridge !== 'boolean')
          || (body.conversationKey !== undefined && typeof body.conversationKey !== 'string')) continue;
      }
      const cached = JSON.parse(value);
      if (!cached || typeof cached !== 'object' || Array.isArray(cached)
        || !Number.isFinite(cached.at) || cached.at <= 0
        || !cached.payload || typeof cached.payload !== 'object' || Array.isArray(cached.payload)
        || cached.payload.error) continue;
      // The wrapper must be the public quota client's cache, not an unknown
      // object merely stored under a similar namespace.
      if (Object.keys(cached).some(k => k !== 'at' && k !== 'payload')) continue;
      const payload = cached.payload;
      if (sub) {
        const allowed = ['ok', 'hint', 'badge', 'reset', 'claudeAuth', 'claude5h', 'leaseDisabled', 'currentSession',
          'usageDebug', 'codexQuota', 'apiUsage', 'requestAttempts', 'usageAttempts', 'stats', 'codex'];
        if (Object.keys(payload).some(k => !allowed.includes(k))) continue;
        if (payload.stats && (typeof payload.stats !== 'object' || Array.isArray(payload.stats)
          || Object.keys(payload.stats).some(k => !['runtime', 'daily', 'live'].includes(k)))) continue;
        // API/未配窗口的通道（含 {ok:null}）同一端点照样落快照，下次联网重取即可；
        // 无窗口时须带端点自己的 ok 标记（空 stats 不算证明），带了窗口就必须是认得的现行结构。
        const claude = payload.claude5h;
        const gpt = payload.codexQuota;
        if (claude != null && !claudeWindowOk(claude)) continue;
        if (gpt != null && !gptWindowOk(gpt)) continue;
        if (claude == null && gpt == null && !hasOkMark(payload)) continue;
      }
      if (relay) {
        if (Object.keys(payload).some(k => !['available', 'unit', 'usage', 'placeholder', 'source', 'hint', 'model', 'billingMode', 'used', 'total', 'note', 'resetTime'].includes(k))) continue;
        if (payload.source !== undefined && !['openai-dashboard', 'one-api', 'bigmodel-coding-plan'].includes(payload.source)) continue;
        if (['used', 'total'].some(k => payload[k] !== undefined && !Number.isFinite(payload[k]))) continue;
        if (payload.note !== undefined && typeof payload.note !== 'string') continue;
        if (payload.resetTime !== undefined && payload.resetTime !== null
          && typeof payload.resetTime !== 'string' && !Number.isFinite(payload.resetTime)) continue;
        if (payload.total !== undefined && payload.source !== 'openai-dashboard') continue;
        if (payload.used !== undefined && payload.source === undefined) continue;
        if (payload.resetTime !== undefined && payload.source !== 'bigmodel-coding-plan') continue;
      }
      if (relay && !(typeof payload.available === 'number' || typeof payload.available === 'string'
        || (payload.usage && typeof payload.usage === 'object' && Number.isFinite(payload.usage.calls)))) continue;
      rows.push({ key, value, bytes: (key.length + value.length) * 2, timestamp: cached.at });
    } catch { /* Unknown/corrupt data stays untouched. */ }
  }
  return rows;
}

const fieldName = (k: string) => /^[A-Za-z0-9_]{1,24}$/.test(k) ? k : '?';
const firstExtra = (obj: Record<string, unknown>, allowed: string[]) => Object.keys(obj).find(k => !allowed.includes(k));

/** Field-name-only reason why a quota-display snapshot was kept (never values), for storage telemetry. */
export function quotaDisplayCacheRejectReason(key: string, value: string | null): string {
  if (value === null) return 'gone';
  try {
    if (!key.startsWith('pgy:subquota:v1:')) {
      if (!/^pgy:relayquota:v4:[a-z0-9]+-[a-z0-9]+-[a-z0-9]+$/.test(key)) return 'relay:key';
      const relayCached = JSON.parse(value);
      const relayPayload = relayCached && typeof relayCached === 'object' ? relayCached.payload : null;
      if (!relayPayload || typeof relayPayload !== 'object' || Array.isArray(relayPayload)) return 'relay:wrap';
      const relayTop = firstExtra(relayPayload, ['available', 'unit', 'usage', 'placeholder', 'source', 'hint', 'model', 'billingMode', 'used', 'total', 'note', 'resetTime']);
      return relayTop ? `relay:top:${fieldName(relayTop)}` : 'relay';
    }
    const body = JSON.parse(key.slice('pgy:subquota:v1:'.length));
    if (!body || typeof body !== 'object' || Array.isArray(body)) return 'key';
    const bodyExtra = firstExtra(body, ['baseUrl', 'model', 'internalBridge', 'conversationKey']);
    if (bodyExtra) return `key:${fieldName(bodyExtra)}`;
    if (typeof body.model !== 'string' || !body.model) return 'key:model';
    const cached = JSON.parse(value);
    if (!cached || typeof cached !== 'object' || Array.isArray(cached)) return 'wrap';
    const wrapExtra = firstExtra(cached, ['at', 'payload']);
    if (wrapExtra) return `wrap:${fieldName(wrapExtra)}`;
    if (!Number.isFinite(cached.at) || cached.at <= 0) return 'wrap:at';
    const payload = cached.payload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return 'wrap:payload';
    if (payload.error) return 'error';
    const top = firstExtra(payload, ['ok', 'hint', 'badge', 'reset', 'claudeAuth', 'claude5h', 'leaseDisabled', 'currentSession',
      'usageDebug', 'codexQuota', 'apiUsage', 'requestAttempts', 'usageAttempts', 'stats', 'codex']);
    if (top) return `top:${fieldName(top)}`;
    if (payload.stats && typeof payload.stats === 'object' && !Array.isArray(payload.stats)) {
      const st = firstExtra(payload.stats, ['runtime', 'daily', 'live']);
      if (st) return `stats:${fieldName(st)}`;
    }
    const c = payload.claude5h;
    const g = payload.codexQuota;
    if (c != null && !claudeWindowOk(c)) {
      const ce = c && typeof c === 'object' && !Array.isArray(c) ? firstExtra(c, CLAUDE_WINDOW_FIELDS) : undefined;
      return ce ? `c5:${fieldName(ce)}` : 'c5:type';
    }
    if (g != null && !gptWindowOk(g)) {
      const ge = g && typeof g === 'object' && !Array.isArray(g) ? firstExtra(g, GPT_WINDOW_FIELDS) : undefined;
      return ge ? `cq:${fieldName(ge)}` : 'cq:type';
    }
    return c == null && g == null && !hasOkMark(payload) ? 'nowin:noOk' : 'other';
  } catch { return 'json'; }
}

/** e.g. "qs=ok2/37·6K top:cli×30/1200K relay×5/2K" — counts and UTF-16 KB only, field names only. */
export function summarizeQuotaDisplayCaches(storage: Pick<Storage, 'length' | 'key' | 'getItem'>): string {
  const ok = new Set(inspectQuotaDisplayCaches(storage).map(r => r.key));
  const reasons = new Map<string, { n: number; bytes: number }>();
  let total = 0;
  let okBytes = 0;
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key || !/^pgy:(?:subquota|relayquota):/.test(key)) continue;
    total += 1;
    const value = storage.getItem(key);
    const bytes = (key.length + (value?.length || 0)) * 2;
    if (ok.has(key)) { okBytes += bytes; continue; }
    const r = quotaDisplayCacheRejectReason(key, value);
    const row = reasons.get(r) || { n: 0, bytes: 0 };
    row.n += 1;
    row.bytes += bytes;
    reasons.set(r, row);
  }
  if (!total) return '';
  const kb = (b: number) => `${Math.round(b / 1024)}K`;
  return [`qs=ok${ok.size}/${total}·${kb(okBytes)}`,
    ...[...reasons].sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 4).map(([r, v]) => `${r}×${v.n}/${kb(v.bytes)}`)].join(' ');
}
