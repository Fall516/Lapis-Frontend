// 二〇〇〇批·「额度去哪了」纯计算层：把桥接 /quota 的 byPurpose 账本折算成大白话榜单。
// 权重公式逐字镜像桥接侧（cli-bridge/claudeStructuredPromptPolicy.mjs 的 claudeWeightedTokenEquivalent
// 与 cli-bridge/quotaEconomyAudit.mjs 的 gptTurnWeight）——两边口径一致，前端显示的数字才能和
// 桥接经济哨兵的判断对得上账。只做只读折算，零请求、零副作用；UI 壳在 components/QuotaBurnPanel.tsx。

export interface PurposeBook {
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheCreate?: number;
  resume?: number;
  full?: number;
}

export interface BurnRow {
  purpose: string;
  label: string;
  weight: number;
  sharePct: number;
  turns: number;
}

// purpose → 大白话名。没收录的原样显示（新用途上线不至于显示成空白）。
// 五〇二〇批：按 2026-08-13 线上三本账（桥接 byPurpose / codex.byPurpose / apiUsage.byPurpose）实测键
// 逐个补漏——中文面板此前会把 work-discuss、quota-benchmark 这类英文原键直接亮给用户。
// 命名一律按代码身份核实（如 vibe=module_summaries 的氛围备忘、letter-background=周家书实际在用键），禁望文生义。
export const QUOTA_BURN_PURPOSE_LABELS: Record<string, string> = {
  chat: '聊天',
  'minecraft-chat': '游戏聊天',
  'minecraft-background': '游戏后台',
  'stardew-chat': '星露谷游戏聊天',
  'stardew-periodic': '星露谷游戏陪伴',
  distill: '记忆蒸馏',
  'sys-turngate-background': '当场记忆门控',
  'sys-turngate': '当场记忆门控',
  'sys-sentinel-background': '找记忆哨兵',
  'sys-sentinel': '找记忆哨兵',
  fold: '记忆折叠',
  'fold-background': '记忆折叠',
  'memory-fold-background': '记忆折叠',
  lightfold: '记忆轻折叠',
  'mem-merge': '记忆归拢',
  'memory-evolve-background': '记忆整理',
  'memory-inspect-background': '记忆体检',
  'memory-worker-background': '记忆机械排版（旧账）',
  'entry-gen': '用户生成愿望',
  'entry-gen-background': '用户生成愿望',
  'summary-gen': '用户生成摘要',
  'summary-background': '摘要生成',
  'game-background': '游戏卡对局',
  'age-background': '记忆老化整理',
  'memory-age-background': '记忆老化整理',
  'heartbeat-background': '心跳维护',
  'sys-inspect-background': '系统体检',
  'relay-background': '功能代发',
  'capsule-background': '时光胶囊',
  'weight-background': '体重记录理解',
  'room-digest-background': '群聊备忘',
  roam: '漫游',
  'roam-background': '漫游',
  'roam-group-autonomous': '自主群聊',
  'world-background': '外部世界活动',
  'social-background': '机社交',
  'social-plan': '机社交编排',
  'social-post-app': '机社交发帖',
  'social-reply-app': '机社交回帖',
  'weekly-letter': '周家书',
  'letter-background': '周家书',
  'auto-diary': '自动日记',
  diary: '日记',
  'auto-wake': '自然醒',
  wake: '自然醒',
  dayplan: '每日规划',
  'day-plan': '每日规划',
  workbench: '工作台',
  'work-discuss': '工作台讨论',
  'work-plan': '工作台方案',
  'work-review': '工作台审阅',
  'work-material': '工作台素材',
  pet: '宠物探险',
  'pet-adventure-gm': '宠物冒险主持',
  'pet-adventure-player': '宠物冒险出演',
  'pet-trip': '宠物出行',
  'phone-play': '玩手机',
  'phone-play-background': '玩手机',
  game: '小游戏',
  'chat-compact': '会话瘦身',
  'chat-recall-delta': '召回完整·尾部去重',
  vision: '看图',
  'vision-background': '看图',
  vibe: '氛围备忘',
  'vibe-background': '氛围备忘',
  'persona-box': '人格匣子',
  'persona-box-background': '人格匣子',
  'persona-evolve-background': '人格演化',
  'role-relations-background': '角色关系整理',
  'quota-benchmark': '额度标定',
  background: '后台通用',
  assistant: '督促助手',
  other: '其他',
};

export function labelForPurpose(purpose: string): string {
  return QUOTA_BURN_PURPOSE_LABELS[purpose] || purpose;
}

/** Claude 官方计费相对价：进×1 + 读缓存×0.1 + 写缓存×1.25 + 出×5（镜像桥接 claudeWeightedTokenEquivalent）。 */
export function claudeBookWeight(rec: PurposeBook | null | undefined): number {
  if (!rec || typeof rec !== 'object') return 0;
  return (Number(rec.input) || 0)
    + (Number(rec.cacheRead) || 0) * 0.1
    + (Number(rec.cacheCreate) || 0) * 1.25
    + (Number(rec.output) || 0) * 5;
}

/** GPT 相对价：进×1 + 读缓存×0.1 + 出×4（镜像桥接 gptTurnWeight；GPT 无写缓存计费项）。 */
export function gptBookWeight(rec: PurposeBook | null | undefined): number {
  if (!rec || typeof rec !== 'object') return 0;
  return (Number(rec.input) || 0)
    + (Number(rec.cacheRead) || 0) * 0.1
    + (Number(rec.output) || 0) * 4;
}

// 二三四〇批：API计费通道账本（server/src/apiUsageLedger.ts）字段名与订阅侧不同
// （in/out/read，无 input/cacheRead 别名）。各家中转价目天差地别，不敢编统一「当量」——
// 裸 token 总数排榜最诚实，UI 侧单位也标 token 不标当量。
export interface ApiPurposeBook {
  calls?: number;
  in?: number;
  out?: number;
  read?: number;
  usageMissing?: number;
}

export function apiBookWeight(rec: ApiPurposeBook | null | undefined): number {
  if (!rec || typeof rec !== 'object') return 0;
  return (Number(rec.in) || 0) + (Number(rec.out) || 0) + (Number(rec.read) || 0);
}

/**
 * byPurpose 账本 → 燃烧榜（按当量降序）。超出 top 的合并进「其他」，份额按当量总和算；
 * 全零账本回空数组（UI 显示"还没攒出账"而不是一排 0%）。
 * 泛型化（2341随手修）：订阅账(PurposeBook)与API计费账(ApiPurposeBook)字段名不同、零交集，
 * 写死 PurposeBook 会让 apiBookWeight 过不了 strictFunctionTypes——按秤的口径推账本类型。
 * turns 只有订阅账有(resume/full)，API账天然读出 0，不用分叉。
 */
export function topBurners<T extends object = PurposeBook>(
  byPurpose: Record<string, T> | null | undefined,
  weigh: (rec: T | null | undefined) => number,
  top = 6,
): BurnRow[] {
  if (!byPurpose || typeof byPurpose !== 'object') return [];
  const rows = Object.entries(byPurpose)
    .map(([purpose, rec]) => {
      const loose = rec as Record<string, unknown> | null | undefined;
      return {
        purpose,
        label: labelForPurpose(purpose),
        weight: weigh(rec),
        turns: (Number(loose?.resume) || 0) + (Number(loose?.full) || 0),
      };
    })
    .filter((r) => r.weight > 0)
    .sort((a, b) => b.weight - a.weight);
  const total = rows.reduce((a, r) => a + r.weight, 0);
  if (!(total > 0)) return [];
  const head = rows.slice(0, top);
  const tail = rows.slice(top);
  if (tail.length) {
    head.push({
      purpose: 'other',
      label: labelForPurpose('other'),
      weight: tail.reduce((a, r) => a + r.weight, 0),
      turns: tail.reduce((a, r) => a + r.turns, 0),
    });
  }
  return head.map((r) => ({ ...r, sharePct: Math.round((r.weight / total) * 100) }));
}

/** token 数变大白话：123→"123"、4200→"0.4万"、123456→"12.3万"（万以下一位小数防"0万"）。 */
export function fmtTokens(n: number): string {
  const v = Number(n) || 0;
  if (v >= 1000) {
    const wan = v / 10000;
    return `${wan >= 10 ? Math.round(wan) : wan.toFixed(1)}万`;
  }
  return String(Math.round(v));
}

export interface UsageAttemptLike {
  jobId?: string;
  parentJobId?: string;
  attemptNo?: number;
  trigger?: string;
  status?: string;
  roleId?: string;
}

export interface UsageAttemptSummary {
  tasks: number;
  modelAttempts: number;
  retries: number;
  automaticAttempts: number;
  linkedAttempts: number;
  unfinishedOrFailed: number;
  unknownRoleAttempts: number;
}

/**
 * 近期尝试账的两层计数：业务任务按 parentJobId（无父任务时按 jobId）去重，模型尝试逐行计数。
 * 重试按每个实际 job 的最大 attemptNo-1 计算，避免一个父任务下多个正常子任务被误算成重试。
 */
export function summarizeUsageAttempts(rows: UsageAttemptLike[] | null | undefined): UsageAttemptSummary {
  const list = Array.isArray(rows) ? rows.filter((row) => row && typeof row === 'object') : [];
  const tasks = new Set<string>();
  const maxAttemptByJob = new Map<string, number>();
  let automaticAttempts = 0;
  let linkedAttempts = 0;
  let unfinishedOrFailed = 0;
  let unknownRoleAttempts = 0;
  list.forEach((row, index) => {
    const jobId = String(row.jobId || '').trim() || `unknown-job-${index}`;
    const parentJobId = String(row.parentJobId || '').trim();
    tasks.add(parentJobId || jobId);
    const attemptNo = Math.max(1, Math.floor(Number(row.attemptNo) || 1));
    maxAttemptByJob.set(jobId, Math.max(maxAttemptByJob.get(jobId) || 1, attemptNo));
    if (row.trigger === 'automatic') automaticAttempts += 1;
    if (row.trigger === 'linked') linkedAttempts += 1;
    if (!row.roleId) unknownRoleAttempts += 1;
    if (['failed', 'cancelled', 'rejected', 'interrupted'].includes(String(row.status || ''))) unfinishedOrFailed += 1;
  });
  return {
    tasks: tasks.size,
    modelAttempts: list.length,
    retries: [...maxAttemptByJob.values()].reduce((sum, n) => sum + Math.max(0, n - 1), 0),
    automaticAttempts,
    linkedAttempts,
    unfinishedOrFailed,
    unknownRoleAttempts,
  };
}

export interface EconomyFlagLike {
  severity?: string;
  channel?: string;
  type?: string;
  count?: number;
  note?: string;
  officialPercentDelta?: number;
  spanMinutes?: number;
  backgroundTurns?: number;
  attributedWeighted?: number;
  attributedPercentEquivalent?: number;
  unknownResidualPercent?: number;
  confidence?: string;
  unknownResidual?: boolean;
  byPurpose?: Array<{ purpose?: string; turns?: number; weighted?: number }>;
}

export interface BackgroundDrainEvidence {
  tone: 'red' | 'warn';
  officialPercentDelta: number;
  spanMinutes: number;
  backgroundTurns: number;
  attributedWeighted: number;
  attributedPercentEquivalent: number;
  unknownResidualPercent: number;
  confidence: string;
  unknownResidual: boolean;
  byPurpose: Array<{ purpose: string; turns: number; weighted: number }>;
}

/** 后台额度旗的结构化证据；不把官方整数百分比硬摊到任何一轮。 */
export function backgroundDrainEvidence(flags: EconomyFlagLike[] | null | undefined): BackgroundDrainEvidence | null {
  if (!Array.isArray(flags)) return null;
  const flag = flags.find((item) => item?.type === 'claude-background-percent-drain');
  if (!flag) return null;
  return {
    tone: flag.severity === 'red' ? 'red' : 'warn',
    officialPercentDelta: Math.max(0, Number(flag.officialPercentDelta) || 0),
    spanMinutes: Math.max(0, Math.round(Number(flag.spanMinutes) || 0)),
    backgroundTurns: Math.max(0, Math.floor(Number(flag.backgroundTurns) || 0)),
    attributedWeighted: Math.max(0, Math.round(Number(flag.attributedWeighted) || 0)),
    attributedPercentEquivalent: Math.max(0, Number(flag.attributedPercentEquivalent) || 0),
    unknownResidualPercent: Math.max(0, Number(flag.unknownResidualPercent) || 0),
    confidence: String(flag.confidence || 'low'),
    unknownResidual: flag.unknownResidual !== false,
    byPurpose: (Array.isArray(flag.byPurpose) ? flag.byPurpose : []).map((row) => ({
      purpose: String(row?.purpose || 'unknown-background'),
      turns: Math.max(0, Math.floor(Number(row?.turns) || 0)),
      weighted: Math.max(0, Math.round(Number(row?.weighted) || 0)),
    })),
  };
}

// 桥接账本保留精确阈值和工程诊断，用户面板只解释「发生了什么、会不会动角色」。
// 这些旗全部是只读体检，不是执行规则；尤其不能把“动态尾偏肥”翻成回复长度/思维上限。
const ECONOMY_FLAG_PLAIN_COPY: Record<string, string> = {
  'short-turn-full-resend': '你只发了很短一句，系统却连同较多旧内容再次发送，属于承接异常；不是角色回复太长。',
  'warm-cache-miss-rewrite': '最近滚动账本里出现过一次暖窗缓存重写，可能包含修复前的旧记录。它本身不能说明此刻仍有后台调用；请以下方“最近任务与模型尝试”的时间、用途和当前漫游状态为准。',
  'partial-cache-miss-rewrite': '暖聊只命中了一小段旧缓存，其余内容被重新写入。它已单列为缓存问题，不会自动改阈值或限制角色回复。',
  'dynamic-tail-heavy': '这一轮临时带入的相关记忆、状态或世界书较多，并产生了较大写入。这里只提醒检查重复传输；首次需要的资料照常送达，也不限制角色回复、心理活动或长期记忆。',
  'gpt-system-churn': '稳定提示反复变化，导致旧上下文多次重建；应修缓存前缀，不靠缩短回复解决。',
  'gpt-thread-obese': '这个 GPT 线程的历史包袱已经较大，缓存一旦失效会比较贵；这里只提醒按现有换血策略观察。',
  'gpt-resume-cache-miss': '同一 GPT 线程续聊时多次没有复用旧缓存，并重发了大量上下文。',
  'gpt-resume-cache-miss-watch': '同一 GPT 线程续聊时有一次没有复用旧缓存；先观察是否再次出现。',
  'bg-session-bag-runaway': '后台任务的会话包袱增长过快；应检查是否重复携带整份状态，不靠限制角色说话解决。',
  'claude-vision-cache-rewrite': '看图后回到文字聊天时旧缓存被大段重写；图片轮应与文字主会话隔离。',
  'claude-vision-transport-fallback': '看图请求没有走预期的隔离通道，可能让主聊天缓存变贵。',
  'chat-turn-cost-high': '最近普通聊天的单轮成本偏高；请看下方读包袱、写入和回复三项分解。',
  'claude-turns-per-percent-long-session': '长时间暖聊的每轮成本偏高，主要受大包袱读租影响；按你自己的换血设置处理，不改角色回复。',
  'claude-turns-per-percent-low': '最近滚动观测窗里的“聊天轮数/1%”偏低，窗口可能同时包含漫游或修复前的缓存重写。它是历史区间比率，不代表此刻仍在后台调用；请以下方最近任务分账为准。',
  'claude-turns-per-percent-watch': '最近滚动观测窗里的“聊天轮数/1%”需要继续观察；它是历史区间比率，不代表此刻仍在后台调用。请以下方最近任务分账为准。',
  'api-whale-turn': '这一笔自定义 API 的输入或输出很大，可能产生较高按量费用；这里只报账，不改角色回复。',
};

function economyFlagChannel(f: EconomyFlagLike): string {
  return f?.channel === 'gpt' ? 'GPT' : f?.channel === 'claude' ? 'Claude' : f?.channel === 'api' ? 'API计费' : '通道';
}

/**
 * 经济旗 → 白话显示行：同一通道、同一问题只显示一次并报告次数。
 * 精确阈值仍留在只读账本中供排障，避免三轮同形态在手机上重复三条技术黑话。
 */
export function describeEconomyFlags(flags: EconomyFlagLike[] | null | undefined): Array<{ tone: 'red' | 'warn'; text: string }> {
  if (!Array.isArray(flags)) return [];
  const grouped = new Map<string, { tone: 'red' | 'warn'; channel: string; body: string; occurrences: number }>();
  for (const f of flags) {
    const tone = f?.severity === 'red' ? 'red' : 'warn';
    const channel = economyFlagChannel(f);
    const type = String(f?.type || '').trim();
    const body = ECONOMY_FLAG_PLAIN_COPY[type] || String(f?.note || type || '发现一项需要核对的问题').slice(0, 160);
    const key = `${tone}:${channel}:${type || body}`;
    const hit = grouped.get(key);
    if (hit) hit.occurrences += 1;
    else grouped.set(key, { tone, channel, body, occurrences: 1 });
  }
  return [...grouped.values()]
    .map((row) => ({
      tone: row.tone,
      text: `${row.channel}：${row.body}${row.occurrences > 1 ? `（最近账本出现 ${row.occurrences} 次，已合并显示）` : ''}`,
    }))
    .sort((a, b) => (a.tone === b.tone ? 0 : a.tone === 'red' ? -1 : 1));
}

// 二二三〇批：桥接 economy 的实测「轮数/1%」结果（estimateTurnsPerPercent 输出）。
// status='ok' 与 'mixed-usage' 都带 chatTurns/percentDelta 原始数——mixed 只是桥接
// 拒绝对"聊天效率"下判断（后台占大头时不判罪），但「按当前用法混合比还能聊几轮」
// 的估算恰恰要按混合比算，两态皆可用；insufficient-data（快照/轮次/降幅不够）回 null。
export interface TurnsPerPercentOutcome {
  status?: string;
  percentDelta?: number;
  chatTurns?: number;
}

/**
 * 剩余可聊轮数估算 = 剩余% × (窗内实测聊天轮数 ÷ 窗内实测消耗%)。
 * 刻意用未归一化的原始比率（不用 turnsPerPercent）：turnsPerPercent 折掉了后台分摊
 * （÷chatShare），拿它乘剩余%会高估——后台任务明天还会照常吃窗口。
 * 数据不足/比率不成立回 null（UI 整行隐身，不显示拍脑袋数）。
 */
export function remainingChatTurnsEstimate(
  outcome: TurnsPerPercentOutcome | null | undefined,
  remainPct: number | null | undefined,
): number | null {
  if (!outcome || (outcome.status !== 'ok' && outcome.status !== 'mixed-usage')) return null;
  const delta = Number(outcome.percentDelta) || 0;
  const chatTurns = Number(outcome.chatTurns) || 0;
  const remain = Number(remainPct);
  if (delta <= 0 || chatTurns <= 0 || !Number.isFinite(remain) || remain <= 0) return null;
  return Math.max(1, Math.round(remain * (chatTurns / delta)));
}

/** 轮数大白话：999 以内原数，再大就"999+"（估算本就毛估，四位数只添虚假精确感）。 */
export function fmtTurnsEstimate(n: number): string {
  return n > 999 ? '999+' : String(Math.round(n));
}

// 五四二〇批·包袱读租：与桥接 bagReadRentFlags 同一套判定，前端自己也算一遍。
// 为什么要算两遍：桥接那面旗要等桥接下次自然重启才生效，而**为一面告警去重启桥接会清空
// 前缀缓存、当场烧掉约一个整包重建（0813 实测 9.6%）**——正是这次要治的病本身。前端从
// live.turns 现算即可当天见效，零重启零额度。两处阈值必须同步改（契约钉死同口径）。
const READ_RENT_TURN_BUDGET = 3600;
const READ_RENT_MIN_TURNS = 3;
const PERCENT_WEIGHTED = 10800;

/** 桥接逐轮账行（stats.live.turns）里成本判定用得到的字段；只走真实应答，本地快照被瘦身裁掉。 */
export interface LiveTurnRow {
  p?: string;
  kind?: string;
  vision?: boolean;
  in?: number;
  read?: number;
  write?: number;
  out?: number;
  weighted?: number;
  bagBefore?: number;
  baseBagBefore?: number;
  rotationEnabled?: boolean;
  rotateTokens?: number;
  coldTokens?: number;
  rotationCause?: string;
}

export interface BagReadRentHint {
  turnWeighted: number;
  turnPct: number;
  /** 三项分解（当量）：读租=包袱×0.1、写入=cacheCreate×1.25、输出=out×5。 */
  rentWeighted: number;
  writeWeighted: number;
  outWeighted: number;
  /** 谁是大头——五四五〇批实测：换血前是 rent，换血后变成 out。 */
  topItem: 'rent' | 'write' | 'out';
  /** 没有哪一项占到四成半＝三项摊出来的，此时指名「大头」会让人去错的地方找钱。 */
  balanced: boolean;
  /** 换血还能省下有意义的钱吗（判据＝读租自己就吃掉整个单轮预算，即包袱≥3.6万）。 */
  rotationHelps: boolean;
  hotThresholdReached?: boolean;
  coldWriteDiagnosticReached?: boolean;
  bagTokens: number;
  leanBagTokens: number;
  rotationEnabled: boolean;
  hotTokens: number;
  coldTokens: number;
  /** 当前包袱若缓存已冷，按供应商1.25倍写入计价的额度当量。 */
  coldRewriteCharge: number;
  /** 读租是大头、换血确实能省、且两道闸都够不到（或换血关）＝换血救不了，才该提门槛。 */
  rentGated: boolean;
  chatTurns: number;
}

/**
 * 暖轮三项成本的用户口径：把同一轮的“会话租金”和可检查的临时尾巴、
 * 以及角色输出分开。这里只是解释账本，不改变任何门槛、回复上限或召回策略。
 */
export interface QuotaCostBuckets {
  /** 已存在会话包袱带来的读缓存租金，换血也只能按用户自定义门槛处理。 */
  unavoidableSessionRent: number;
  /** cache write：用户原话与当轮临时尾巴，只有重复传输可检查，不能借此删召回。 */
  inspectableTailWrite: number;
  /** 角色输出按官方 5 倍计价，质量优先，系统不自动缩短。 */
  qualityOutput: number;
  total: number;
}

export function quotaCostBuckets(hint: BagReadRentHint | null | undefined): QuotaCostBuckets | null {
  if (!hint) return null;
  const unavoidableSessionRent = Math.max(0, Math.round(Number(hint.rentWeighted) || 0));
  const inspectableTailWrite = Math.max(0, Math.round(Number(hint.writeWeighted) || 0));
  const qualityOutput = Math.max(0, Math.round(Number(hint.outWeighted) || 0));
  return {
    unavoidableSessionRent,
    inspectableTailWrite,
    qualityOutput,
    total: unavoidableSessionRent + inspectableTailWrite + qualityOutput,
  };
}

function medianOfNums(nums: number[]): number {
  const arr = nums.filter((n) => Number.isFinite(n) && n >= 0).sort((a, b) => a - b);
  if (!arr.length) return 0;
  const mid = Math.floor(arr.length / 2);
  return Math.round(arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2);
}

// 两位小数（与桥接 note 的百分比同精度）：单轮成本本来就在 1% 上下，一位小数会把 1.28 与 1.34 抹成同一个数。
const rentPctOf = (weighted: number): number => Math.round((weighted / PERCENT_WEIGHTED) * 100) / 100;

/**
 * 逐轮账 → 暖轮成本三项分解；不值得说的一律回 null（UI 整块隐身，不制造噪音）。
 * 出声条件与桥接 chatTurnCostFlags 逐字同：**整轮**中位当量吃满用户硬底线的单轮预算
 * （3条/1% ⇒ 3,600 当量，见《需求清单与进度》达标算式）——谁把预算吃掉都出声，不预设凶手。
 * 五四五〇批把判据从「读租吃满」改成「整轮吃满」：19:14:45 换血后读租 9,479→1,004 已无罪，
 * 而暖轮仍 9,601（写入+输出占 90%），旧判据此时会指着无罪的读租把人引向错方向。
 */
export function bagReadRentHint(turns: LiveTurnRow[] | null | undefined): BagReadRentHint | null {
  const chat = (Array.isArray(turns) ? turns : [])
    .filter((t) => t && typeof t === 'object' && t.p === 'chat' && t.vision !== true);
  // 只统计**本代会话**（最近一次换血之后）——跨换血点取中位数会指着一个已经不存在的问题，
  // 0813 20:3x 线上实锤：13 轮横跨换血，中位读租被旧包袱拉到 8,670，当轮真实读租只有 1,638。
  const rows = turnsSinceLastRotation(chat)
    .filter((t) => t.kind === 'resume' && (Number(t.read) || 0) > 0);
  if (rows.length < READ_RENT_MIN_TURNS) return null;
  const med = (pick: (t: LiveTurnRow) => number) => medianOfNums(rows.map(pick));
  const turnWeighted = med(weightedOfTurn);
  if (turnWeighted <= READ_RENT_TURN_BUDGET) return null;
  const rentWeighted = med((t) => Math.round((Number(t.read) || 0) * 0.1));
  const writeWeighted = med((t) => Math.round((Number(t.write) || 0) * 1.25));
  const outWeighted = med((t) => Math.round((Number(t.out) || 0) * 5));
  const last = rows[rows.length - 1];
  const bagTokens = Math.max(0, Number(last.bagBefore) || 0);
  const rotationEnabled = last.rotationEnabled !== false;
  const hotTokens = Math.max(0, Number(last.rotateTokens) || 0);
  const coldTokens = Math.max(0, Number(last.coldTokens) || 0);
  const hotInReach = hotTokens > 0 && bagTokens >= hotTokens;
  const coldRewriteCharge = Math.round(bagTokens * 1.25);
  const coldInReach = coldTokens > 0 && coldRewriteCharge >= coldTokens;
  const topItem: 'rent' | 'write' | 'out' = rentWeighted >= writeWeighted && rentWeighted >= outWeighted
    ? 'rent'
    : (outWeighted >= writeWeighted ? 'out' : 'write');
  const leanBagTokens = Math.max(0, Number(last.baseBagBefore) || 0);
  const topWeighted = Math.max(rentWeighted, writeWeighted, outWeighted);
  // 与桥接同判据：读租自己就吃掉整个单轮预算（⇒包袱≥3.6万）才算换血能救；包袱小的时候
  // 换血省的是零头、却要先付一次轻装重开，提了是误导（0813 20:4x 实锤反例）。
  const rotationHelps = rentWeighted >= READ_RENT_TURN_BUDGET;
  return {
    turnWeighted,
    turnPct: rentPctOf(turnWeighted),
    rentWeighted,
    writeWeighted,
    outWeighted,
    topItem,
    balanced: topWeighted / turnWeighted < 0.45,
    rotationHelps,
    hotThresholdReached: hotInReach,
    coldWriteDiagnosticReached: coldInReach,
    bagTokens,
    leanBagTokens,
    rotationEnabled,
    hotTokens,
    coldTokens,
    coldRewriteCharge,
    rentGated: topItem === 'rent' && rotationHelps
      && (!rotationEnabled || !(hotInReach || coldInReach)),
    chatTurns: rows.length,
  };
}

// 本代会话的轮次＝最近一次换血（含）之后的所有轮，判定与桥接 turnsSinceLastRotation 逐字同：
// ①账本明确记了 rotationCause（'none'/空不算）；②包袱相对上一轮大幅回落（轻装重开的物理特征，
// 兼容不记 rotationCause 的老行）。两条都没命中＝整段同代，原样返回。
const ROTATION_BAG_DROP = 20000;

export function turnsSinceLastRotation(chatTurns: LiveTurnRow[]): LiveTurnRow[] {
  let cut = 0;
  for (let i = 0; i < chatTurns.length; i++) {
    const cause = String(chatTurns[i]?.rotationCause || '');
    if (cause && cause !== 'none') { cut = i; continue; }
    if (i > 0) {
      const drop = (Number(chatTurns[i - 1]?.bagBefore) || 0) - (Number(chatTurns[i]?.bagBefore) || 0);
      if (drop >= ROTATION_BAG_DROP) cut = i;
    }
  }
  return chatTurns.slice(cut);
}

/** 逐轮加权当量：账本已记 weighted 就用，缺字段的老行现算（防化石行把中位数拉歪）。 */
function weightedOfTurn(t: LiveTurnRow): number {
  const w = Number(t.weighted);
  if (Number.isFinite(w) && w > 0) return Math.round(w);
  return Math.round((Number(t.in) || 0) + (Number(t.read) || 0) * 0.1
    + (Number(t.write) || 0) * 1.25 + (Number(t.out) || 0) * 5);
}
