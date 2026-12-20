import { hasClaudeModelChangeEvidence } from '../../shared/claudeModelEvidence.mjs';

type ClaudeLiveTurn = {
  at?: number;
  p?: string;
  kind?: string;
  status?: string;
  usageKnown?: boolean;
  usageComplete?: boolean;
  failureReason?: string;
  requestedModel?: string;
  actualModel?: string;
  previousActualModel?: string;
  actualModelSource?: string;
  in?: number;
  out?: number;
  read?: number;
  write?: number;
  weighted?: number;
  vision?: boolean;
  idleSecBefore?: number;
  rotationCause?: string;
  systemState?: string;
  bagBefore?: number;
  projectedBagBefore?: number;
  baseBagBefore?: number;
  roundsBefore?: number;
  inc?: string;
  bypass?: string;
  quotaMode?: string;
  rawChars?: number;
  memoryChars?: number;
  otherTailChars?: number;
  worldbookChars?: number;
  personaChars?: number;
  continuityChars?: number;
  stateChars?: number;
  rulesChars?: number;
  deferredChars?: number;
  frontLightSavedChars?: number;
  bridgeLightSavedChars?: number;
  lightPolicySavedChars?: number;
  originalChars?: number;
  sentChars?: number;
  savedChars?: number;
  origin?: string;
  dispatchEvidence?: { v?: number; promptChars?: number | null; systemChars?: number | null; systemState?: string; sessionState?: string; cacheTtl1hRequested?: boolean; compactBoundary?: boolean; postCompactFirst?: boolean; priorCompactAt?: number };
};

type ClaudeCurrentSession = {
  exists?: boolean;
  bagTokens?: number;
  baseBagTokens?: number;
  rounds?: number;
  lastActiveAt?: number;
  /** 最近一次同窗整理完成时间（rec.lastCompactAt）；晚于 lastActiveAt 时 bagTokens 是整理前旧值 */
  compactAt?: number;
  /** 桥接记录的整理后预估包袱（自动压缩路径写入；手动路径目前恒 0） */
  compactProjectedBag?: number;
};

type ClaudePurposeUsage = {
  resume?: number;
  full?: number;
  cacheRead?: number;
  cacheCreate?: number;
};

type ClaudeLiveUsage = {
  sinceMs?: number;
  byPurpose?: Record<string, ClaudePurposeUsage>;
  turns?: ClaudeLiveTurn[];
};

type ClaudeUsageCounters = {
  chatResume: number;
  chatFull: number;
  backgroundResume: number;
  backgroundFull: number;
  cacheRead: number;
  cacheCreate: number;
};

export type ClaudeQuotaPercentSample = ClaudeUsageCounters & {
  fromRemainPct: number;
  toRemainPct: number;
  pctDrop: number;
  startedAt: number;
  capturedAt: number;
};

type StoredClaudeQuotaAudit = {
  resetAt: string;
  bridgeSinceMs: number;
  baselineRemainPct: number;
  baselineCounters: ClaudeUsageCounters;
  baselineAt: number;
  counterSource?: 'persisted' | 'live';
  lastSourceCounters?: ClaudeUsageCounters;
  logicalCounters?: ClaudeUsageCounters;
  lastSample?: ClaudeQuotaPercentSample;
  samples?: ClaudeQuotaPercentSample[];
};

export type ClaudeQuotaRollingAverage = ClaudeUsageCounters & {
  basisPct: number;
  perPctChats: number;
  perPctBackground: number;
  perPctResume: number;
  perPctFull: number;
};

export type ClaudeQuotaEfficiency = ClaudeQuotaRollingAverage & {
  confidence: 'stable' | 'provisional';
};

export type ClaudeLiveWarmEstimate = {
  status: 'collecting' | 'ready';
  warmTurns: number;
  requiredTurns: number;
  averageWeighted: number;
  perPctChats?: number;
};

export type ClaudeQuotaSampleAttribution = 'chat' | 'background' | 'mixed' | 'delayed';

export type ClaudeQuotaTurnAudit = {
  usageState: 'complete' | 'partial' | 'unknown';
  at: number;
  purpose: string;
  origin: string;
  kind: 'resume' | 'full' | 'unknown';
  cacheState: 'warm' | 'partial-cold' | 'cold' | 'full' | 'unknown';
  label: string;
  reason: string;
  cacheRead: number;
  cacheCreate: number;
  output: number;
  weighted: number;
  estimatedPct: number;
  rentWeighted: number;
  writeWeighted: number;
  outputWeighted: number;
  idle: string;
  rotationCause: string;
  coldRewrite: boolean;
  bagBefore: number;
  projectedBagBefore: number;
  bagBeforeKnown: boolean;
  projectedBagBeforeKnown: boolean;
  cacheReadKnown: boolean;
  cacheCreateKnown: boolean;
  outputKnown: boolean;
  dispatchEvidence?: ClaudeDispatchEvidence;
  incrementalKind: string;
  incrementalLabel: string;
  bypass: string;
  quotaMode: 'normal' | 'light' | 'minimal' | 'unknown';
  rawChars: number;
  memoryChars: number;
  otherTailChars: number;
  worldbookChars: number;
  personaChars: number;
  continuityChars: number;
  stateChars: number;
  rulesChars: number;
  deferredChars: number;
  frontLightSavedChars: number;
  bridgeLightSavedChars: number;
  lightPolicySavedChars: number;
  originalChars: number;
  sentChars: number;
  savedChars: number;
};

export type ClaudeDispatchEvidence = {
  v: 1;
  promptChars: number | null;
  systemChars: number | null;
  systemState: 'same' | 'changed' | 'unknown';
  sessionState: 'same' | 'changed' | 'new' | 'unreported';
  cacheTtl1hRequested: boolean | null;
  compactBoundary: boolean | null;
  postCompactFirst?: boolean;
  priorCompactAt?: number;
};

function recordedCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}

function dispatchEvidenceOf(value: ClaudeLiveTurn['dispatchEvidence']): ClaudeDispatchEvidence | undefined {
  if (!value || value.v !== 1) return undefined;
  return {
    v: 1, promptChars: recordedCount(value.promptChars), systemChars: recordedCount(value.systemChars),
    systemState: value.systemState === 'same' || value.systemState === 'changed' ? value.systemState : 'unknown',
    sessionState: value.sessionState === 'same' || value.sessionState === 'changed' || value.sessionState === 'new' ? value.sessionState : 'unreported',
    cacheTtl1hRequested: typeof value.cacheTtl1hRequested === 'boolean' ? value.cacheTtl1hRequested : null,
    compactBoundary: typeof value.compactBoundary === 'boolean' ? value.compactBoundary : null,
    ...(value.postCompactFirst === true && Number.isSafeInteger(value.priorCompactAt) && value.priorCompactAt! > 0
      ? { postCompactFirst: true, priorCompactAt: value.priorCompactAt } : {}),
  };
}

// 保留旧审计分类/成本作为兼容数据；界面只展示证据，不把分类名当作失配根因。
export function formatClaudeQuotaTurnEvidence(turn: ClaudeQuotaTurnAudit) {
  const miss = turn.usageState === 'complete' && turn.cacheReadKnown && turn.cacheCreateKnown
    && turn.cacheCreate > 0 && (turn.cacheRead === 0 || turn.coldRewrite);
  const read = turn.cacheReadKnown ? turn.cacheRead.toLocaleString() : '未记录';
  const write = turn.cacheCreateKnown ? turn.cacheCreate.toLocaleString() : '未记录';
  const evidence = turn.dispatchEvidence;
  const postCompact = evidence?.postCompactFirst === true && evidence.sessionState === 'same';
  const dispatchLines: string[] = [];
  if (evidence) {
    const chars = (value: number | null) => value === null ? '未记录' : `${value.toLocaleString()} 字符`;
    dispatchLines.push(`实际发送边界：正文 ${chars(evidence.promptChars)} · system ${chars(evidence.systemChars)}；字符数不是 token 或分项费用`);
    dispatchLines.push(`实际发送 system：${{ same: '与原窗一致', changed: '发生变化', unknown: '未记录' }[evidence.systemState]} · Provider 原窗：${{ same: '回传一致', changed: '回传变化', new: '新建', unreported: '未回传，无法核对' }[evidence.sessionState]}`);
    dispatchLines.push(evidence.cacheTtl1hRequested === true
      ? '已请求 1 小时 TTL；请求不等于保证 1 小时内命中'
      : evidence.cacheTtl1hRequested === false ? '未请求 1 小时 TTL；不能据此确定实际缓存寿命' : '1 小时 TTL 请求标记未记录');
    if (evidence.compactBoundary !== null) dispatchLines.push(evidence.compactBoundary
      ? '已观察到压缩边界；不据此分摊本轮费用' : '本轮未观察到压缩边界；不反推不存在其他缓存变化');
    if (postCompact) dispatchLines.push('调用前已有同一原窗的成功压缩回执；这是压缩后的首次业务请求');
  } else dispatchLines.push('实际发送边界证据未记录；不补造 system 或 Provider 原窗一致性');
  return {
    label: miss && postCompact ? '压缩后首轮缓存写入' : miss ? `${turn.kind === 'full' ? '全量调用·' : turn.kind === 'resume' ? '原窗口' : ''}缓存${turn.cacheRead > 0 ? '部分' : ''}未命中重写` : turn.label,
    reason: miss && postCompact
      ? `同一原窗已成功压缩，摘要和保留内容组成新的请求前缀。本轮缓存读 ${read}、新写 ${write} token；旧大窗口的缓存不能直接覆盖新前缀，首次需按 Provider 实际回执计费。1 小时 TTL 不保证前缀改变后命中；不为预热另发模型请求，后续是否命中继续按真实账记录。`
      : miss
      ? `账面记录${turn.kind === 'resume' ? '原窗续聊请求' : turn.kind === 'full' ? '全量调用' : '调用'}：缓存读 ${read}、新写 ${write} token。具体未命中原因尚未查明；这些数值不能证明 Provider 驱逐、TTL 到期、缓存块边界变化或后台重试。费用照常计入。`
      : turn.reason,
    cacheRead: turn.usageState === 'unknown' ? '未知' : read,
    cacheCreate: turn.usageState === 'unknown' ? '未知' : write,
    output: turn.usageState === 'unknown' ? '未知' : turn.outputKnown ? turn.output.toLocaleString() : '未记录',
    bagBefore: turn.bagBeforeKnown ? turn.bagBefore.toLocaleString() : '未记录（旧账零值亦未核实）',
    lightFallbackApplicable: turn.purpose !== 'distill',
    inputSummary: turn.purpose === 'distill'
      ? '输入成分：蒸馏正文未登记拆分（不按 0 字计算）'
      : `输入刻度：原话 ${turn.rawChars.toLocaleString()} 字 · 相关记忆 ${turn.memoryChars.toLocaleString()} 字 · 其他动态尾 ${turn.otherTailChars.toLocaleString()} 字（装配字符，不是实发或分项计费 token）`,
    dispatchLines,
  };
}

export function claudeQuotaPurposeColumns(turns: ClaudeQuotaTurnAudit[]) {
  const groups = [
    { id: 'chat', label: '普通私聊' },
    { id: 'roam', label: '漫游' },
    { id: 'heartbeat', label: '心跳续缓存' },
    { id: 'distill', label: '蒸馏' },
    { id: 'other', label: '其他用途（不并入私聊均值）' },
  ];
  const groupOf = (purpose: string) => purpose === 'chat' ? 'chat'
    : purpose === 'roam-background' || purpose === 'roam-group-autonomous' ? 'roam'
    : purpose === 'cache-lease' || purpose === 'heartbeat-background' ? 'heartbeat'
    : purpose === 'distill' ? 'distill' : 'other';
  return groups.map(group => {
    const rows = turns.filter(turn => groupOf(turn.purpose) === group.id);
    const known = rows.filter(turn => turn.usageState !== 'unknown');
    const incomplete = rows.filter(turn => turn.usageState !== 'complete').length;
    return { ...group, turns: rows.length, incomplete,
      knownWeighted: known.length ? known.reduce((sum, turn) => sum + turn.weighted, 0) : null,
    };
  });
}

export type ClaudeFiveHourPurposeAttribution = {
  purpose: string;
  turns: number;
  weighted: number;
  sharePct: number;
  proportionalPct: number;
};

export type ClaudeFiveHourAttribution = {
  unknownTurns: number;
  startAt: number;
  resetAt: number;
  usedPct: number;
  totalTurns: number;
  totalWeighted: number;
  coverage: 'complete' | 'partial';
  purposes: ClaudeFiveHourPurposeAttribution[];
  roamSharePct: number;
};

export type ClaudeColdRisk = {
  bagTokens: number;
  baseBagTokens: number;
  idleSec: number;
  level: 'watch' | 'high';
};

export type ClaudeSessionFootprint = {
  bagTokens: number;
  baseBagTokens: number;
  rounds: number;
  growthTokens: number;
  warmReadWeighted: number;
  warmReadPctEquivalent: number;
};

export type ClaudeQuotaAuditView = {
  currentRemainPct: number;
  capturedAt: number;
  lastSample?: ClaudeQuotaPercentSample;
  rollingAverage?: ClaudeQuotaRollingAverage;
  efficiency?: ClaudeQuotaEfficiency;
  liveWarm?: ClaudeLiveWarmEstimate;
  completedSamplePct: number;
  excludedSamplePct: number;
  lastSampleAttribution?: ClaudeQuotaSampleAttribution;
  observation: ClaudeUsageCounters & { usedPct: number; bridgeSinceMs: number };
  progress: ClaudeUsageCounters & { fromRemainPct: number; startedAt: number };
  recentTurns: ClaudeQuotaTurnAudit[];
  recentWindowTurns: ClaudeQuotaTurnAudit[];
  recentColdRewrite?: ClaudeQuotaTurnAudit;
  fiveHourAttribution?: ClaudeFiveHourAttribution;
  coldRisk?: ClaudeColdRisk;
  sessionFootprint?: ClaudeSessionFootprint;
};

// v2 intentionally drops the old client samples: v1 could divide one newly observed turn by
// an official delayed 5-point cliff and persist the misleading "0.2 chats per 1%" result.
const STORAGE_KEY = 'xy_claude_one_percent_audit_v2';

// 用户长期健康基准（交接文档/《缓存与记忆策略-定稿》多批锚定）：连续暖聊约5条≈官方5小时额度1%。
// 第六〇五批起仅作显示兜底：还没有可归因纯聊天实测样本时按它显示，实测（暂定/稳定）一旦形成立即优先。
// 它不参与采样、归因、请求或缓存逻辑，也不改变官方整数百分比的延迟特性。
export const CLAUDE_WARM_CHAT_PER_PCT_BASELINE = 5;
const CLAUDE_PERCENT_WEIGHTED = 10800;
const CLAUDE_LIVE_WARM_MIN_TURNS = 3;
// 与 cli-bridge/quotaEconomyAudit.mjs 同源：官方默认只保证约5分钟；偶尔更久是额外命中，
// 不能反推成1小时承诺。5分钟外的大额重写按自然冷写分栏，不判缓存机制失效。
const CLAUDE_WARM_IDLE_MAX_SEC = 5 * 60;
const CLAUDE_COLD_REWRITE_MIN = 8000;

const int = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

const tokens = (value: unknown): string => int(value).toLocaleString('zh-CN');

function idleLabel(seconds: unknown): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '未记录';
  const sec = int(seconds);
  if (sec < 60) return `${sec}秒`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}分${sec % 60 ? `${sec % 60}秒` : ''}`;
  const hours = Math.floor(mins / 60);
  return `${hours}小时${mins % 60 ? `${mins % 60}分` : ''}`;
}

function liveUsage(raw: unknown): { live: ClaudeLiveUsage; counters: ClaudeUsageCounters } {
  const live = (raw && typeof raw === 'object' ? raw : {}) as ClaudeLiveUsage;
  const purposes = live.byPurpose && typeof live.byPurpose === 'object' ? live.byPurpose : {};
  const chat = purposes.chat || {};
  const minecraftChat = purposes['minecraft-chat'] || {};
  let backgroundResume = 0;
  let backgroundFull = 0;
  for (const [purpose, usage] of Object.entries(purposes)) {
    if (purpose === 'chat' || purpose === 'minecraft-chat') continue;
    backgroundResume += int(usage?.resume);
    backgroundFull += int(usage?.full);
  }
  return {
    live,
    counters: {
      chatResume: int(chat.resume) + int(minecraftChat.resume),
      chatFull: int(chat.full) + int(minecraftChat.full),
      backgroundResume,
      backgroundFull,
      cacheRead: int(chat.cacheRead) + int(minecraftChat.cacheRead),
      cacheCreate: int(chat.cacheCreate) + int(minecraftChat.cacheCreate),
    },
  };
}

function turnUsageState(turn: ClaudeLiveTurn): ClaudeQuotaTurnAudit['usageState'] {
  if (turn.usageKnown === false) return 'unknown';
  const hasUsage = [turn.in, turn.read, turn.write, turn.out, turn.weighted].some((n) => Number(n) > 0);
  if (turn.usageComplete === false) return hasUsage ? 'partial' : 'unknown';
  if (turn.usageKnown === true) return turn.usageComplete === true ? 'complete' : 'partial';
  if (turn.status === 'failed') return hasUsage ? 'partial' : 'unknown';
  return hasUsage ? 'complete' : 'unknown'; // 兼容没有完整性字段的历史账，不把全零当实测。
}

function turnWeighted(turn: ClaudeLiveTurn): number {
  if (turnUsageState(turn) === 'unknown') return 0;
  const reported = Number(turn.weighted);
  if (Number.isFinite(reported) && reported > 0) return Math.round(reported);
  return Math.round(
    (Number(turn.in) || 0)
    + (Number(turn.read) || 0) * 0.1
    + (Number(turn.write) || 0) * 1.25
    + (Number(turn.out) || 0) * 5,
  );
}

/** read>0 也可能只命中一小截：停聊后新写远大于读数时，本质仍是一次大段冷重写。 */
export function isClaudeColdCacheRewrite(turn: ClaudeLiveTurn): boolean {
  const read = int(turn?.read);
  const write = int(turn?.write);
  if (!(write > 0)) return false;
  if (read === 0) return true;
  if (turn?.kind !== 'resume' || write < CLAUDE_COLD_REWRITE_MIN || write <= read) return false;
  // 与桥接同口径：旧包至少95%已命中时，新材料写入不能被叫作旧缓存大段过期。
  const bag = int(turn?.bagBefore);
  if (bag > 0 && read >= bag * 0.95) return false;
  if (int(turn?.idleSecBefore) > CLAUDE_WARM_IDLE_MAX_SEC) return true;
  // 供应商可能在5分钟保证期内只保住很短的稳定前缀。此时 read>0 不能冒充暖命中：
  // 若本轮重写至少半个旧包袱、且是读数的两倍以上，就是“部分命中但大段已冷”。
  return bag > 0 && write >= bag * 0.5 && write >= read * 2;
}

function cacheStateOf(turn: ClaudeLiveTurn): ClaudeQuotaTurnAudit['cacheState'] {
  if (turnUsageState(turn) !== 'complete') return 'unknown';
  if (turn?.kind === 'full') return 'full';
  if (turn?.kind !== 'resume') return 'unknown';
  if (isClaudeColdCacheRewrite(turn)) return int(turn.read) > 0 ? 'partial-cold' : 'cold';
  if (int(turn.read) > 0) return 'warm';
  return int(turn.write) > 0 ? 'cold' : 'unknown';
}

/**
 * Current-generation warm-chat estimate for the compact badge.
 *
 * It uses the bridge's content-free per-turn usage ledger, resets at the latest
 * full/rebuild, and needs three warm resume turns before showing a number. This
 * updates after every reply and never turns the long-term 5/1% target into a
 * fixed promise. Official percentage samples remain the slower settlement view.
 */
export function claudeLiveWarmEstimate(raw: unknown): ClaudeLiveWarmEstimate | undefined {
  const { live } = liveUsage(raw);
  const chat = (Array.isArray(live.turns) ? live.turns : [])
    .filter((turn) => turn?.p === 'chat' && turn.vision !== true);
  if (!chat.length) return undefined;
  let generationStart = 0;
  for (let i = chat.length - 1; i >= 0; i -= 1) {
    if (chat[i]?.kind === 'full') { generationStart = i; break; }
  }
  const warm = chat.slice(generationStart)
    .filter((turn) => turn?.kind === 'resume'
      && (!turn.status || turn.status === 'succeeded')
      && turnUsageState(turn) === 'complete'
      && (Number(turn.read) || 0) > 0
      && !isClaudeColdCacheRewrite(turn));
  const weights = warm.map(turnWeighted).filter((value) => value > 0);
  const averageWeighted = weights.length
    ? Math.round(weights.reduce((sum, value) => sum + value, 0) / weights.length)
    : 0;
  if (weights.length < CLAUDE_LIVE_WARM_MIN_TURNS || !(averageWeighted > 0)) {
    return {
      status: 'collecting',
      warmTurns: weights.length,
      requiredTurns: CLAUDE_LIVE_WARM_MIN_TURNS,
      averageWeighted,
    };
  }
  return {
    status: 'ready',
    warmTurns: weights.length,
    requiredTurns: CLAUDE_LIVE_WARM_MIN_TURNS,
    averageWeighted,
    perPctChats: Math.round((CLAUDE_PERCENT_WEIGHTED / averageWeighted) * 10) / 10,
  };
}

function auditUsage(statsRaw: unknown, liveRaw: unknown): {
  live: ClaudeLiveUsage;
  liveCounters: ClaudeUsageCounters;
  source: 'persisted' | 'live';
  counters: ClaudeUsageCounters;
} {
  const liveBook = liveUsage(liveRaw);
  const stats = (statsRaw && typeof statsRaw === 'object' ? statsRaw : {}) as ClaudeLiveUsage;
  const hasPersistedPurpose = !!stats.byPurpose
    && typeof stats.byPurpose === 'object'
    && Object.keys(stats.byPurpose).length > 0;
  return {
    live: liveBook.live,
    liveCounters: liveBook.counters,
    source: hasPersistedPurpose ? 'persisted' : 'live',
    counters: hasPersistedPurpose ? liveUsage({ byPurpose: stats.byPurpose }).counters : liveBook.counters,
  };
}

function countersDelta(current: ClaudeUsageCounters, baseline: ClaudeUsageCounters): ClaudeUsageCounters {
  return {
    chatResume: Math.max(0, current.chatResume - baseline.chatResume),
    chatFull: Math.max(0, current.chatFull - baseline.chatFull),
    backgroundResume: Math.max(0, current.backgroundResume - baseline.backgroundResume),
    backgroundFull: Math.max(0, current.backgroundFull - baseline.backgroundFull),
    cacheRead: Math.max(0, current.cacheRead - baseline.cacheRead),
    cacheCreate: Math.max(0, current.cacheCreate - baseline.cacheCreate),
  };
}

function countersRegressed(current: ClaudeUsageCounters, baseline: ClaudeUsageCounters): boolean {
  return (Object.keys(current) as Array<keyof ClaudeUsageCounters>)
    .some((key) => current[key] < baseline[key]);
}

function addCounters(left: ClaudeUsageCounters, right: ClaudeUsageCounters): ClaudeUsageCounters {
  return {
    chatResume: left.chatResume + right.chatResume,
    chatFull: left.chatFull + right.chatFull,
    backgroundResume: left.backgroundResume + right.backgroundResume,
    backgroundFull: left.backgroundFull + right.backgroundFull,
    cacheRead: left.cacheRead + right.cacheRead,
    cacheCreate: left.cacheCreate + right.cacheCreate,
  };
}

function advanceLogicalCounters(
  previous: StoredClaudeQuotaAudit | null,
  source: 'persisted' | 'live',
  current: ClaudeUsageCounters,
  bridgeSinceMs: number,
): { logical: ClaudeUsageCounters; acceptedRaw: ClaudeUsageCounters } {
  if (!previous?.counterSource || !previous.lastSourceCounters || !previous.logicalCounters) return { logical: current, acceptedRaw: current };
  if (previous.counterSource !== source) return { logical: previous.logicalCounters, acceptedRaw: current };
  // stats.byPurpose normally survives bridge restarts. If its file is ever restored/reset,
  // start a new monotonic segment instead of throwing away this quota window's old segment.
  if (countersRegressed(current, previous.lastSourceCounters)) {
    const sameBridge = bridgeSinceMs > 0 && previous.bridgeSinceMs > 0 && bridgeSinceMs === previous.bridgeSinceMs;
    // Home and chat can finish the same read-only request out of order. A lower counter
    // from the same bridge is a stale response, not a new epoch; ignore it completely.
    if (sameBridge) return { logical: previous.logicalCounters, acceptedRaw: previous.lastSourceCounters };
    return { logical: addCounters(previous.logicalCounters, current), acceptedRaw: current };
  }
  return { logical: addCounters(previous.logicalCounters, countersDelta(current, previous.lastSourceCounters)), acceptedRaw: current };
}

function sampleHistory(previous: StoredClaudeQuotaAudit | null): ClaudeQuotaPercentSample[] {
  if (!previous) return [];
  if (Array.isArray(previous.samples)) return previous.samples.filter((sample) => int(sample?.pctDrop) > 0);
  return previous.lastSample ? [previous.lastSample] : [];
}

function trimSampleHistory(samples: ClaudeQuotaPercentSample[]): ClaudeQuotaPercentSample[] {
  const kept: ClaudeQuotaPercentSample[] = [];
  let pct = 0;
  for (let i = samples.length - 1; i >= 0; i -= 1) {
    kept.unshift(samples[i]);
    pct += int(samples[i].pctDrop);
    if (pct >= 20) break;
  }
  return kept;
}

export function classifyClaudeQuotaSample(sample: ClaudeQuotaPercentSample): ClaudeQuotaSampleAttribution {
  const pctDrop = int(sample?.pctDrop);
  const chats = int(sample?.chatResume) + int(sample?.chatFull);
  const background = int(sample?.backgroundResume) + int(sample?.backgroundFull);
  const calls = chats + background;
  // Official usage commonly settles several integer points at once. If fewer completed turns
  // exist than settled points, there is no honest way to assign that cliff per message. A single
  // genuinely huge turn is still shown in the latest raw sample, but it must not define the
  // reusable ordinary-chat average.
  if (!calls || (pctDrop > 1 && calls < pctDrop)) return 'delayed';
  if (chats && background) return 'mixed';
  if (background) return 'background';
  return 'chat';
}

function comparableChatSamples(samples: ClaudeQuotaPercentSample[]): ClaudeQuotaPercentSample[] {
  return samples.filter((sample) => int(sample?.pctDrop) > 0 && classifyClaudeQuotaSample(sample) === 'chat');
}

export function claudeQuotaRollingAverage(samples: ClaudeQuotaPercentSample[]): ClaudeQuotaRollingAverage | undefined {
  const history = comparableChatSamples(samples);
  const availablePct = history.reduce((sum, sample) => sum + int(sample.pctDrop), 0);
  const target = availablePct >= 10 ? 10 : availablePct >= 5 ? 5 : 0;
  if (!target) return undefined;
  const picked: ClaudeQuotaPercentSample[] = [];
  let basisPct = 0;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    picked.unshift(history[i]);
    basisPct += int(history[i].pctDrop);
    if (basisPct >= target) break;
  }
  const totals = picked.reduce<ClaudeUsageCounters>((sum, sample) => ({
    chatResume: sum.chatResume + int(sample.chatResume),
    chatFull: sum.chatFull + int(sample.chatFull),
    backgroundResume: sum.backgroundResume + int(sample.backgroundResume),
    backgroundFull: sum.backgroundFull + int(sample.backgroundFull),
    cacheRead: sum.cacheRead + int(sample.cacheRead),
    cacheCreate: sum.cacheCreate + int(sample.cacheCreate),
  }), { chatResume: 0, chatFull: 0, backgroundResume: 0, backgroundFull: 0, cacheRead: 0, cacheCreate: 0 });
  return {
    ...totals,
    basisPct,
    perPctChats: (totals.chatResume + totals.chatFull) / basisPct,
    perPctBackground: (totals.backgroundResume + totals.backgroundFull) / basisPct,
    perPctResume: totals.chatResume / basisPct,
    perPctFull: totals.chatFull / basisPct,
  };
}

function claudeQuotaAverageForBasis(samples: ClaudeQuotaPercentSample[], targetPct: number): ClaudeQuotaRollingAverage | undefined {
  const history = comparableChatSamples(samples);
  if (!history.length || targetPct <= 0) return undefined;
  const picked: ClaudeQuotaPercentSample[] = [];
  let basisPct = 0;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    picked.unshift(history[i]);
    basisPct += int(history[i].pctDrop);
    if (basisPct >= targetPct) break;
  }
  if (!basisPct) return undefined;
  const totals = picked.reduce<ClaudeUsageCounters>((sum, sample) => ({
    chatResume: sum.chatResume + int(sample.chatResume),
    chatFull: sum.chatFull + int(sample.chatFull),
    backgroundResume: sum.backgroundResume + int(sample.backgroundResume),
    backgroundFull: sum.backgroundFull + int(sample.backgroundFull),
    cacheRead: sum.cacheRead + int(sample.cacheRead),
    cacheCreate: sum.cacheCreate + int(sample.cacheCreate),
  }), { chatResume: 0, chatFull: 0, backgroundResume: 0, backgroundFull: 0, cacheRead: 0, cacheCreate: 0 });
  return {
    ...totals,
    basisPct,
    perPctChats: (totals.chatResume + totals.chatFull) / basisPct,
    perPctBackground: (totals.backgroundResume + totals.backgroundFull) / basisPct,
    perPctResume: totals.chatResume / basisPct,
    perPctFull: totals.chatFull / basisPct,
  };
}

function provisionalEfficiency(
  samples: ClaudeQuotaPercentSample[],
  rolling: ClaudeQuotaRollingAverage | undefined,
): ClaudeQuotaEfficiency | undefined {
  if (rolling) return { ...rolling, confidence: 'stable' };
  const sampledPct = comparableChatSamples(samples).reduce((sum, sample) => sum + int(sample.pctDrop), 0);
  const sampled = claudeQuotaAverageForBasis(samples, Math.min(4, sampledPct));
  if (sampled) return { ...sampled, confidence: 'provisional' };
  // Never divide a bridge-start subtotal by the whole official window. That denominator may
  // contain usage from before this bridge/browser baseline (or even a prior official window).
  return undefined;
}

function rotationReason(cause: string, systemState: string): string {
  const reasons: Record<string, string> = {
    bag: '包袱达到换血线',
    'cold-bag': '历史版本停聊换窗（现已停用）',
    rounds: '轮数达到换血线',
    'reply-shrinking': '回复长度萎缩保护',
    'system-prefix-changed': '稳定说明版本变化',
    'system-hash-missing': '旧会话缺稳定指纹',
  };
  if (cause && cause !== 'none') return reasons[cause] || cause;
  if (systemState === 'changed') return '稳定说明版本变化';
  if (systemState === 'missing') return '旧会话缺稳定指纹';
  return '新窗口、缓存未续上或会话首次建立';
}

function auditTurn(turn: ClaudeLiveTurn): ClaudeQuotaTurnAudit {
      const usageState = turnUsageState(turn);
      const failure = turn.failureReason === 'authentication' ? '登录已失效'
        : turn.failureReason === 'disconnected' ? '连接中断'
        : turn.failureReason === 'preempted' ? '已让位前台'
          : turn.status === 'failed' ? '本轮未完成' : '用量回执未齐';
      const read = int(turn.read);
      const write = int(turn.write);
      const kind = turn.kind === 'resume' ? 'resume' : turn.kind === 'full' ? 'full' : 'unknown';
      const cacheState = cacheStateOf(turn);
      const cause = String(turn.rotationCause || 'none');
      const systemState = String(turn.systemState || '');
      const coldRewrite = cacheState === 'partial-cold' || cacheState === 'cold';
      const modelChangeRewrite = coldRewrite && hasClaudeModelChangeEvidence(turn);
      const idleSecBefore = Number(turn.idleSecBefore);
      // 旧公共计账会把缺失诊断填成 0；只有带 R3 实发证据的零值才可确认。
      const dispatch = turn.dispatchEvidence;
      const hasDispatchEvidence = dispatch?.v === 1
        && typeof dispatch.cacheTtl1hRequested === 'boolean' && typeof dispatch.compactBoundary === 'boolean'
        && (dispatch.promptChars === null || recordedCount(dispatch.promptChars) !== null)
        && (dispatch.systemChars === null || recordedCount(dispatch.systemChars) !== null);
      const knownDiagnostic = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
        && (value > 0 || (value === 0 && hasDispatchEvidence));
      const hasIdleEvidence = knownDiagnostic(turn.idleSecBefore);
      const warmWindowPartialMiss = cacheState === 'partial-cold'
        && hasIdleEvidence && idleSecBefore <= CLAUDE_WARM_IDLE_MAX_SEC;
      const warmWindowColdMiss = cacheState === 'cold'
        && hasIdleEvidence && idleSecBefore <= CLAUDE_WARM_IDLE_MAX_SEC;
      const incrementalKind = String(turn.inc || 'none');
      const bypass = String(turn.bypass || '');
      const incrementalLabel = incrementalKind === 'chat-compact'
        ? '短消息精简'
        : incrementalKind === 'chat-dynamic'
          ? '重复资料去重'
          : incrementalKind === 'chat-recall-delta'
            ? '召回完整·其余去重'
          : bypass.includes('recall')
            ? '记忆召回护送'
            : bypass === 'link-sight'
              ? '网页正文护送'
              : '本轮原样';
      const weighted = turnWeighted(turn);
      const origin = String(turn.origin || '');
      const purpose = String(turn.p || 'other');
      // A real chat rotation is not the same thing as an unexplained first window. Name the ledgered
      // cause directly so users can distinguish an intentional bounded handoff from a cache miss.
      const chatRotationFull = (purpose === 'chat' || purpose === 'minecraft-chat' || purpose === 'minecraft-periodic') && cause !== 'none'
        ? {
            label: origin === 'minecraft-chat'
              ? '游戏聊天换窗首轮'
              : cause === 'bag'
                ? '包袱到线换窗首轮'
                : cause === 'rounds'
                  ? '轮数到线换窗首轮'
                  : cause === 'cold-fixed' || cause === 'cold'
                    ? '冷后轻装换窗首轮'
                    : cause === 'system-prefix-changed' || cause === 'system-hash-missing'
                      ? '稳定说明换窗首轮'
                      : '聊天换窗首轮',
            reason: `这是聊天窗口按已记录原因轻装交接：${rotationReason(cause, systemState)}`,
          }
        : null;
      const independentFull = purpose === 'distill'
          ? { label: '独立蒸馏首轮', reason: '这是有界记忆整理任务自己的首轮，不是主聊天窗口重建；自动档必须服从10分钟安静窗且一窗最多一项' }
          : purpose === 'fold-background' || purpose === 'memory-fold-background'
            ? { label: '独立折叠首轮', reason: '这是旧记忆折叠任务自己的首轮，不是主聊天窗口重建；新版不再紧跟自动蒸馏连发' }
            : null;
      const roleContinuationFull = [
        'roam-background', 'wake-plan', 'auto-diary', 'ritual-background', 'letter-background',
        'phone-play-background', 'world-background', 'social-background', 'entry-gen', 'entry-gen-background',
      ].includes(purpose)
        ? {
            // 后台行为只有在没有用户保存的换血原因时才是异常冷写。
            // bag/rounds 是明确的用户门槛，修复后会在临界请求之前主动轻装换窗，
            // 这样账面应解释为正常的受控交接，不能继续把它标成异常。
            label: cause === 'bag' || cause === 'rounds' ? '后台按用户门槛换窗首轮' : '异常角色续聊冷写',
            reason: cause === 'bag' || cause === 'rounds'
              ? `这是后台行为按用户保存的换血原因轻装交接：${rotationReason(cause, systemState)}；本轮没有先付冷缓存整包重写`
              : '这个功能本应与普通聊天复用同一角色原窗；没有用户换血原因却出现全量冷写，属于修复前旧账或连续性异常，不再视为正常独立窗口',
          }
        : null;
      return {
        usageState,
        at: int(turn.at),
        // 游戏内用户消息仍以 chat 复用一轮锁和主会话缓存；额度展示按 origin 单列。
        purpose: purpose === 'chat' && origin === 'minecraft-chat'
          ? 'minecraft-chat'
          : purpose === 'chat' && origin === 'roam-group-autonomous'
            ? 'roam-group-autonomous'
            : purpose,
        origin,
        kind,
        cacheState,
        label: usageState !== 'complete' ? `${failure}·${usageState === 'unknown' ? '用量未知' : '部分用量'}` : modelChangeRewrite
          ? '原窗口实际模型变化后写入' : cacheState === 'full'
          ? independentFull?.label || chatRotationFull?.label || roleContinuationFull?.label || '新窗全量'
          : cacheState === 'partial-cold'
            ? warmWindowPartialMiss ? '原窗口缓存大段未命中'
              : hasIdleEvidence ? '原窗口部分缓存过期' : '原窗口缓存部分未命中'
            : cacheState === 'cold'
              ? kind === 'resume'
                ? hasIdleEvidence && idleSecBefore > CLAUDE_WARM_IDLE_MAX_SEC
                  ? '原窗口缓存过期重写' : '原窗口缓存未命中重写'
                : '整包冷写'
              : cacheState === 'warm'
                ? '暖命中'
                : '状态待辨认',
        reason: usageState !== 'complete' ? `${failure}，${usageState === 'unknown' ? '未收到可靠用量，不能当作零消耗，也不能判断缓存是否命中' : '仅显示已收到的用量下限，不代表整轮总消耗'}` : modelChangeRewrite
          ? `同一 Claude 原窗口续聊，实际模型由${turn.previousActualModel}切换为${turn.actualModel}；不同模型各自建立缓存，上一模型的热缓存不能直接复用。本轮写入${tokens(write)}，成本照常计入`
          : kind === 'full'
          ? independentFull?.reason || chatRotationFull?.reason || roleContinuationFull?.reason || rotationReason(cause, systemState)
          : warmWindowPartialMiss
            ? `同一 Claude 原窗口续聊，未开新窗口；停聊${idleLabel(turn.idleSecBefore)}仍只命中${tokens(read)}、重写${tokens(write)}。账面只能证明供应商缓存大段未命中，可能是提前部分驱逐或缓存块边界变化；这个结果本身不代表后台重试`
          : warmWindowColdMiss
            ? `同一 Claude 原窗口续聊，未开新窗口；停聊${idleLabel(turn.idleSecBefore)}仍完全未命中并重写${tokens(write)}。这可能是供应商提前驱逐或缓存块边界变化；这个结果本身不代表后台重试`
          : coldRewrite && !hasIdleEvidence
            ? `同一 Claude 原窗口续聊，未开新窗口；账面未记录可靠停聊时长，只能确认供应商缓存命中${tokens(read)}、重写${tokens(write)}，不能据此断定常规过期或后台重试`
          : coldRewrite
            ? `同一 Claude 原窗口续聊，未开新窗口；停聊${idleLabel(turn.idleSecBefore)}后已超过常规保热窗口，只命中${tokens(read)}、重写${tokens(write)}`
            : read > 0
              ? (write >= CLAUDE_COLD_REWRITE_MIN && int(turn.bagBefore) > 0 && read >= int(turn.bagBefore) * 0.95
                ? '同一 Claude 原窗口续聊，旧缓存大部分命中；本轮写入含新增材料，不能仅凭写入量判定过期'
                : '同一 Claude 原窗口续聊，缓存命中')
              : write > 0 && kind === 'resume'
                ? `同一 Claude 原窗口续聊，未开新窗口；停聊${idleLabel(turn.idleSecBefore)}后缓存未命中，重写${tokens(write)}`
                : write > 0 ? '缓存未命中/已冷' : '本轮未返回缓存数',
        cacheRead: read,
        cacheCreate: write,
        output: int(turn.out),
        weighted,
        estimatedPct: Math.round((weighted / CLAUDE_PERCENT_WEIGHTED) * 100) / 100,
        rentWeighted: Math.round(read * 0.1),
        writeWeighted: Math.round(write * 1.25),
        outputWeighted: Math.round(int(turn.out) * 5),
        idle: idleLabel(hasIdleEvidence ? turn.idleSecBefore : undefined),
        rotationCause: cause,
        coldRewrite,
        bagBefore: int(turn.bagBefore),
        projectedBagBefore: int(turn.projectedBagBefore),
        bagBeforeKnown: knownDiagnostic(turn.bagBefore),
        projectedBagBeforeKnown: knownDiagnostic(turn.projectedBagBefore),
        cacheReadKnown: recordedCount(turn.read) !== null,
        cacheCreateKnown: recordedCount(turn.write) !== null,
        outputKnown: recordedCount(turn.out) !== null,
        dispatchEvidence: dispatchEvidenceOf(turn.dispatchEvidence),
        incrementalKind,
        incrementalLabel,
        bypass,
        quotaMode: turn.quotaMode === 'light' || turn.quotaMode === 'normal' || turn.quotaMode === 'minimal' ? turn.quotaMode : 'unknown',
        rawChars: int(turn.rawChars),
        memoryChars: int(turn.memoryChars),
        otherTailChars: int(turn.otherTailChars),
        worldbookChars: int(turn.worldbookChars),
        personaChars: int(turn.personaChars),
        continuityChars: int(turn.continuityChars),
        stateChars: int(turn.stateChars),
        rulesChars: int(turn.rulesChars),
        deferredChars: int(turn.deferredChars),
        frontLightSavedChars: int(turn.frontLightSavedChars),
        bridgeLightSavedChars: int(turn.bridgeLightSavedChars),
        lightPolicySavedChars: int(turn.lightPolicySavedChars),
        originalChars: int(turn.originalChars),
        sentChars: int(turn.sentChars),
        savedChars: int(turn.savedChars),
      };
}

export function recentClaudeChatTurns(raw: unknown, limit = 10): ClaudeQuotaTurnAudit[] {
  const { live } = liveUsage(raw);
  const rows = Array.isArray(live.turns) ? live.turns : [];
  return rows
    .filter((turn) => turn?.p === 'chat')
    .slice(-Math.max(1, limit))
    .reverse()
    .map(auditTurn);
}

export function buildClaudeFiveHourAttribution(args: {
  remainPct: number;
  resetAt?: string;
  live?: unknown;
  now?: number;
}): ClaudeFiveHourAttribution | undefined {
  const resetAt = Date.parse(String(args.resetAt || ''));
  if (!Number.isFinite(resetAt)) return undefined;
  const startAt = resetAt - 5 * 60 * 60 * 1000;
  const now = int(args.now) || Date.now();
  const { live } = liveUsage(args.live);
  const all = Array.isArray(live.turns) ? live.turns : [];
  const rows = all.filter((turn) => int(turn.at) >= startAt && int(turn.at) <= Math.min(now, resetAt));
  const unknownTurns = rows.filter((turn) => turnUsageState(turn) !== 'complete').length;
  const totalWeighted = rows.reduce((sum, turn) => sum + turnWeighted(turn), 0);
  const usedPct = Math.max(0, Math.min(100, 100 - Math.round(Number(args.remainPct) || 0)));
  const grouped = new Map<string, { turns: number; weighted: number }>();
  for (const turn of rows) {
    const rawPurpose = String(turn.p || 'other');
    const origin = String(turn.origin || '');
    const purpose = rawPurpose === 'chat' && origin === 'minecraft-chat'
      ? 'minecraft-chat'
      : rawPurpose === 'chat' && origin === 'roam-group-autonomous'
        ? 'roam-group-autonomous'
        : rawPurpose;
    const current = grouped.get(purpose) || { turns: 0, weighted: 0 };
    current.turns += 1;
    current.weighted += turnWeighted(turn);
    grouped.set(purpose, current);
  }
  const purposes = [...grouped.entries()].map(([purpose, value]) => ({
    purpose,
    turns: value.turns,
    weighted: value.weighted,
    sharePct: totalWeighted > 0 ? Math.round((value.weighted / totalWeighted) * 1000) / 10 : 0,
    proportionalPct: totalWeighted > 0 ? Math.round((usedPct * value.weighted / totalWeighted) * 10) / 10 : 0,
  })).sort((a, b) => b.weighted - a.weighted);
  const roamWeighted = purposes
    .filter((row) => row.purpose.startsWith('roam'))
    .reduce((sum, row) => sum + row.weighted, 0);
  // live.turns 是有界可见环；桥接晚于窗口起点或环已满时，一律诚实标“部分可见”。
  const coverage = unknownTurns === 0 && int(live.sinceMs) > 0 && int(live.sinceMs) <= startAt && all.length < 30
    ? 'complete'
    : 'partial';
  return {
    startAt,
    unknownTurns,
    resetAt,
    usedPct,
    totalTurns: rows.length,
    totalWeighted,
    coverage,
    purposes,
    roamSharePct: totalWeighted > 0 ? Math.round((roamWeighted / totalWeighted) * 1000) / 10 : 0,
  };
}

export function recentClaudeWindowTurns(raw: unknown, resetAt?: string, now = Date.now(), limit = 30): ClaudeQuotaTurnAudit[] {
  const resetMs = Date.parse(String(resetAt || ''));
  const startAt = Number.isFinite(resetMs) ? resetMs - 5 * 60 * 60 * 1000 : 0;
  const endAt = Number.isFinite(resetMs) ? Math.min(now, resetMs) : now;
  const { live } = liveUsage(raw);
  const rows = Array.isArray(live.turns) ? live.turns : [];
  return rows
    .filter((turn) => int(turn.at) >= startAt && int(turn.at) <= endAt)
    .slice(-Math.max(1, limit))
    .reverse()
    .map(auditTurn);
}

export function claudeColdRisk(raw: unknown, sessionRaw: unknown, now = Date.now()): ClaudeColdRisk | undefined {
  const session = (sessionRaw && typeof sessionRaw === 'object' ? sessionRaw : {}) as ClaudeCurrentSession;
  const bagTokens = int(session.bagTokens);
  const baseBagTokens = int(session.baseBagTokens);
  if (session.exists === false || !bagTokens || !baseBagTokens) return undefined;
  const { live } = liveUsage(raw);
  const latest = (Array.isArray(live.turns) ? live.turns : [])
    .filter((turn) => turn?.p === 'chat' && int(turn.at) > 0)
    .at(-1);
  if (!latest) return undefined;
  // currentSession.lastActiveAt 与 conversationKey 精确绑定；全局 live.turns 可能最后一条属于
  // 另一个角色、群聊或 Minecraft sidecar，不能拿它断言用户本人“已停聊”。
  const lastActiveAt = Math.max(int(session.lastActiveAt), int(latest.at));
  const idleSec = Math.max(0, Math.floor((now - lastActiveAt) / 1000));
  const swollen = bagTokens >= Math.max(baseBagTokens + 16000, Math.ceil(baseBagTokens * 1.8));
  if (!swollen || idleSec < 20 * 60) return undefined;
  return { bagTokens, baseBagTokens, idleSec, level: idleSec >= CLAUDE_WARM_IDLE_MAX_SEC ? 'high' : 'watch' };
}

export function claudeSessionFootprint(sessionRaw: unknown): ClaudeSessionFootprint | undefined {
  const session = (sessionRaw && typeof sessionRaw === 'object' ? sessionRaw : {}) as ClaudeCurrentSession & { rounds?: number };
  const bagTokens = int(session.bagTokens);
  const baseBagTokens = int(session.baseBagTokens);
  if (session.exists === false || !bagTokens) return undefined;
  const warmReadWeighted = Math.round(bagTokens * 0.1);
  return {
    bagTokens,
    baseBagTokens,
    rounds: int(session.rounds),
    growthTokens: Math.max(0, bagTokens - baseBagTokens),
    warmReadWeighted,
    warmReadPctEquivalent: Math.round((warmReadWeighted / CLAUDE_PERCENT_WEIGHTED) * 100) / 100,
  };
}

function readStoredAudit(): StoredClaudeQuotaAudit | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    return value && typeof value.baselineRemainPct === 'number' && value.baselineCounters ? value : null;
  } catch { return null; }
}

function writeStoredAudit(value: StoredClaudeQuotaAudit): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch { /* 私密模式或存储紧张不影响聊天与额度读取 */ }
}

/** 当前会话身份不可验证时不沿用其他账号的本地“实账”记录。 */
export function clearClaudeQuotaWindowAudit(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(STORAGE_KEY);
  } catch { /* 存储不可用时无需阻断页面 */ }
}

export function reduceClaudeQuotaWindowAudit(
  previous: StoredClaudeQuotaAudit | null,
  args: { remainPct: number; resetAt?: string; stats?: unknown; live?: unknown; session?: unknown; now?: number },
): { stored: StoredClaudeQuotaAudit; view: ClaudeQuotaAuditView } {
  const now = int(args.now) || Date.now();
  const remainPct = Math.max(0, Math.min(100, Math.round(Number(args.remainPct) || 0)));
  const resetAt = String(args.resetAt || '');
  const { live, liveCounters, source, counters } = auditUsage(args.stats, args.live);
  const bridgeSinceMs = int(live.sinceMs);
  const sameWindow = !!previous && (!resetAt || !previous.resetAt || previous.resetAt === resetAt);
  const correctedUp = !!previous && remainPct > previous.baselineRemainPct;
  let history = sampleHistory(previous);
  const legacy = !!previous && !previous.counterSource;
  // Migrate v1 without losing a percentage drop already observed on the same live
  // bridge segment. Afterwards all baselines use monotonic persisted counters.
  if (legacy && sameWindow && !correctedUp && bridgeSinceMs > 0 && bridgeSinceMs === previous.bridgeSinceMs
    && !countersRegressed(liveCounters, previous.baselineCounters) && remainPct < previous.baselineRemainPct) {
    history = trimSampleHistory([...history, {
      ...countersDelta(liveCounters, previous.baselineCounters),
      fromRemainPct: previous.baselineRemainPct,
      toRemainPct: remainPct,
      pctDrop: previous.baselineRemainPct - remainPct,
      startedAt: previous.baselineAt,
      capturedAt: now,
    }]);
  }
  const advanced = advanceLogicalCounters(legacy ? null : previous, source, counters, bridgeSinceMs);
  const logicalCounters = advanced.logical;
  const acceptedSourceCounters = advanced.acceptedRaw;
  let stored: StoredClaudeQuotaAudit;

  if (!previous || legacy || !sameWindow || correctedUp) {
    stored = { resetAt, bridgeSinceMs, baselineRemainPct: remainPct, baselineCounters: logicalCounters, baselineAt: now, counterSource: source, lastSourceCounters: acceptedSourceCounters, logicalCounters, samples: history, lastSample: history.at(-1) };
  } else if (remainPct < previous.baselineRemainPct) {
    const delta = countersDelta(logicalCounters, previous.baselineCounters);
    const sample: ClaudeQuotaPercentSample = {
      ...delta,
      fromRemainPct: previous.baselineRemainPct,
      toRemainPct: remainPct,
      pctDrop: previous.baselineRemainPct - remainPct,
      startedAt: previous.baselineAt,
      capturedAt: now,
    };
    const samples = trimSampleHistory([...history, sample]);
    stored = {
      resetAt,
      bridgeSinceMs,
      baselineRemainPct: remainPct,
      baselineCounters: logicalCounters,
      baselineAt: now,
      counterSource: source,
      lastSourceCounters: acceptedSourceCounters,
      logicalCounters,
      lastSample: sample,
      samples,
    };
  } else {
    stored = { ...previous, resetAt: resetAt || previous.resetAt, bridgeSinceMs: bridgeSinceMs || previous.bridgeSinceMs, counterSource: source, lastSourceCounters: acceptedSourceCounters, logicalCounters };
  }

  const progress = countersDelta(logicalCounters, stored.baselineCounters);
  const samples = sampleHistory(stored);
  const comparableSamples = comparableChatSamples(samples);
  const rollingAverage = claudeQuotaRollingAverage(samples);
  const excludedSamplePct = samples
    .filter((sample) => classifyClaudeQuotaSample(sample) !== 'chat')
    .reduce((sum, sample) => sum + int(sample.pctDrop), 0);
  return {
    stored,
    view: {
      currentRemainPct: remainPct,
      capturedAt: now,
      lastSample: samples.at(-1),
      rollingAverage,
      efficiency: provisionalEfficiency(samples, rollingAverage),
      liveWarm: claudeLiveWarmEstimate(live),
      completedSamplePct: comparableSamples.reduce((sum, sample) => sum + int(sample.pctDrop), 0),
      excludedSamplePct,
      lastSampleAttribution: samples.length ? classifyClaudeQuotaSample(samples.at(-1)!) : undefined,
      observation: { ...liveCounters, usedPct: Math.max(0, 100 - remainPct), bridgeSinceMs },
      progress: { ...progress, fromRemainPct: stored.baselineRemainPct, startedAt: stored.baselineAt },
      recentTurns: recentClaudeChatTurns(args.live, 10),
      recentWindowTurns: recentClaudeWindowTurns(args.live, resetAt, now, 30),
      recentColdRewrite: recentClaudeChatTurns(args.live, 30).find((turn) => turn.coldRewrite),
      fiveHourAttribution: buildClaudeFiveHourAttribution({ remainPct, resetAt, live: args.live, now }),
      coldRisk: claudeColdRisk(args.live, args.session, now),
      sessionFootprint: claudeSessionFootprint(args.session),
    },
  };
}

export function updateClaudeQuotaWindowAudit(args: {
  remainPct: number;
  resetAt?: string;
  stats?: unknown;
  live?: unknown;
  session?: unknown;
  now?: number;
}): ClaudeQuotaAuditView {
  const next = reduceClaudeQuotaWindowAudit(readStoredAudit(), args);
  writeStoredAudit(next.stored);
  return next.view;
}

export function formatClaudeQuotaEfficiency(audit: ClaudeQuotaAuditView | undefined): string {
  const efficiency = audit?.efficiency;
  if (!efficiency) return '';
  const value = efficiency.perPctChats < 10 ? efficiency.perPctChats.toFixed(1).replace(/\.0$/, '') : Math.round(efficiency.perPctChats).toString();
  if (efficiency.confidence === 'stable') return `每1%≈${value}条（近${efficiency.basisPct}%）`;
  return `暂定每1%≈${value}条（已测${efficiency.basisPct}%）`;
}

// 聊天顶栏只需要一眼能看懂的结果；暂定/稳定、样本量和归因说明仍留在点开后的详情里。
export function formatClaudeQuotaCompactEfficiency(audit: ClaudeQuotaAuditView | undefined): string {
  const liveWarm = audit?.liveWarm;
  if (liveWarm?.status === 'ready' && liveWarm.perPctChats) {
    const value = liveWarm.perPctChats < 10
      ? liveWarm.perPctChats.toFixed(1).replace(/\.0$/, '')
      : Math.round(liveWarm.perPctChats).toString();
    return `1%≈${value}条`;
  }
  if (liveWarm?.status === 'collecting') return `1%≈待测·${liveWarm.warmTurns}/${liveWarm.requiredTurns}`;
  const efficiency = audit?.efficiency;
  if (!efficiency) return '1%≈待测';
  const value = efficiency.perPctChats < 10
    ? efficiency.perPctChats.toFixed(1).replace(/\.0$/, '')
    : Math.round(efficiency.perPctChats).toString();
  return `1%≈${value}条`;
}

export type ClaudeChatCapacityEstimate = {
  perPct: number;
  total: number;
  source: 'stable' | 'provisional' | 'live';
};

// 「这窗还能聊约几条」只使用实测：当前暖聊优先，其次官方可归因样本。
// 样本不足时不拿长期目标5条/1%硬乘成假保证。纯显示，不写账本、不发请求。
export function estimateClaudeRemainingChats(audit: ClaudeQuotaAuditView | undefined): ClaudeChatCapacityEstimate | undefined {
  if (!audit || !(audit.currentRemainPct > 0)) return undefined;
  const liveWarm = audit.liveWarm;
  if (liveWarm?.status === 'ready' && liveWarm.perPctChats && liveWarm.perPctChats > 0) {
    return {
      perPct: liveWarm.perPctChats,
      total: Math.round(audit.currentRemainPct * liveWarm.perPctChats),
      source: 'live',
    };
  }
  // 新窗口/换血后的当前代还在收样时，不拿旧代4.3条/1%去乘当前30万包袱和剩余额度。
  if (liveWarm?.status === 'collecting') return undefined;
  const efficiency = audit.efficiency;
  if (!efficiency || !(efficiency.perPctChats > 0)) return undefined;
  return {
    perPct: efficiency.perPctChats,
    total: Math.round(audit.currentRemainPct * efficiency.perPctChats),
    source: efficiency.confidence,
  };
}

export function formatClaudeQuotaAuditStatus(audit: ClaudeQuotaAuditView | undefined): string {
  if (!audit) return '';
  const efficiency = formatClaudeQuotaEfficiency(audit);
  if (efficiency) return efficiency;
  if (audit.lastSampleAttribution === 'delayed') return '官方跨格待归因（不计入平均）';
  if (audit.lastSampleAttribution === 'mixed') return '聊天/后台混合跨格（分账中）';
  if (audit.lastSampleAttribution === 'background') return '本次跨格来自后台（不混入聊天）';
  const observedChats = audit.observation.chatResume + audit.observation.chatFull;
  return observedChats ? `实账累计中（bridge已见${observedChats}条）` : '实账累计中';
}

/**
 * Format the bridge's already-collected, content-free Claude usage ledger.
 * This is display-only: it does not query a model, write memory, or change a
 * Claude session/cache key.
 */
export function formatClaudeLiveQuotaAudit(raw: unknown, sessionRaw?: unknown): string[] {
  const { counters } = liveUsage(raw);
  const session = (sessionRaw && typeof sessionRaw === 'object' ? sessionRaw : {}) as ClaudeCurrentSession;
  const chatResume = counters.chatResume;
  const chatFull = counters.chatFull;
  const chatTurns = chatResume + chatFull;
  const backgroundTurns = counters.backgroundResume + counters.backgroundFull;
  const lines: string[] = [];

  if (chatTurns || backgroundTurns) {
    lines.push(`本次桥接启动：聊天${chatTurns}（续聊${chatResume}/全量${chatFull}）${backgroundTurns ? ` · 后台${backgroundTurns}` : ' · 后台0'}`);
  }

  const cacheRead = counters.cacheRead;
  const cacheCreate = counters.cacheCreate;
  if (chatTurns && (cacheRead || cacheCreate)) {
    lines.push(`本次聊天缓存：读${tokens(cacheRead)} · 新写${tokens(cacheCreate)}`);
  }

  const sessionBag = int(session.bagTokens);
  const sessionBase = int(session.baseBagTokens);
  const sessionRounds = int(session.rounds);
  // 同窗整理完成、首个真实 usage 未落账前，bagTokens 是整理前旧值——如实标"整理前"，
  // 不能继续当当前包袱讲（与窗口包袱格 postCompactPending 同一判据）。
  const postCompactPending = int(session.compactAt) > 0 && int(session.lastActiveAt) < int(session.compactAt);
  if (session.exists !== false && sessionBag > 0) {
    const baseLabel = recordedCount(session.baseBagTokens) === null ? '未记录' : tokens(sessionBase);
    const roundsLabel = recordedCount(session.rounds) === null ? '未记录' : String(sessionRounds);
    lines.push(`当前角色窗口：起步包袱${baseLabel} · 已续${roundsLabel}轮 · ${postCompactPending ? '整理前输入足迹' : '上一轮输入足迹'}${tokens(sessionBag)}；口径=缓存读+缓存写+新输入，不是${roundsLabel}轮累计，跨天也不自然归零`);
    if (sessionBag >= 200000) lines.push(postCompactPending
      ? '这条会话的输入足迹在整理前已超过20万；同窗整理已完成，当前包袱由下一条回复的官方用量回填。'
      : '这条会话的输入足迹已经超过20万：若已达到你自己设置的换血门槛，下一次真实聊天会先做原文检查点再轻装；若换血关闭或门槛更高，它仍会继续增长。');
  }

  const recentAll = recentClaudeChatTurns(raw, 30);
  const recent = recentAll.slice(0, 10);
  if (recent.length) {
    const compact = recent.filter((turn) => turn.incrementalKind === 'chat-compact').length;
    const dedup = recent.filter((turn) => turn.incrementalKind === 'chat-dynamic'
      || turn.incrementalKind === 'chat-recall-delta').length;
    const escorted = recent.filter((turn) => turn.bypass.includes('recall') || turn.bypass === 'link-sight').length;
    lines.push(`近${recent.length}轮发送策略：短消息精简${compact} · 重复资料去重${dedup} · 质量护送原样${escorted}`);
    const lightTurns = recent.filter((turn) => turn.quotaMode === 'light');
    if (lightTurns.length) {
      const lightSavedChars = lightTurns.reduce((sum, turn) => sum + turn.lightPolicySavedChars, 0);
      const lightSavedTurns = lightTurns.filter((turn) => turn.lightPolicySavedChars > 0).length;
      lines.push(lightSavedChars > 0
        ? `轻量实证：近${lightTurns.length}个轻量轮中${lightSavedTurns}轮相对正常模式净少发${lightSavedChars.toLocaleString()}字可再生重复资料；固定缓存读租、角色输出和冷写另计`
        : `轻量实证：近${lightTurns.length}个轻量轮的动态尾均未超过轻量门槛，本段没有额外让位；固定缓存读租和角色输出不会因模式归零`);
    }
    const cold = recentAll.find((turn) => turn.coldRewrite);
    if (cold) {
      lines.push(`近期额度尖峰：${cold.idle === '未记录' ? '停聊时长未记录，' : `停聊${cold.idle}后`}只命中${tokens(cold.cacheRead)}、重写${tokens(cold.cacheCreate)}；失配原因尚未查明，这笔成本不混入暖聊均价`);
    }
  }

  const last = recent[0];
  if (last) {
    const state = last.kind === 'full' ? '全量' : last.coldRewrite ? '续聊缓存未命中重写' : last.kind === 'resume' && last.cacheRead > 0 ? '续聊命中' : last.kind === 'resume' && last.cacheReadKnown ? '续聊未命中' : '状态待辨认';
    lines.push(last.usageState !== 'complete'
      ? `最近一轮：${last.label} · ${last.reason}`
      : `最近一轮：${state} · ${last.incrementalLabel} · 读${last.cacheReadKnown ? tokens(last.cacheRead) : '未记录'} · 新写${last.cacheCreateKnown ? tokens(last.cacheCreate) : '未记录'} · 停聊${last.idle}`);
  }

  lines.push('GPT↔Claude切换保留各自会话；官方百分比按整数显示且可能延迟，单条后跳1格不等于该条独占1%');
  return lines;
}
