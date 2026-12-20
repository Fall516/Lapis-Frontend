// 二〇〇〇批·「额度去哪了」：让路线旁的只读燃烧分解账。
// 数据全部来自既有 /api/sub-quota 整体透传（桥接 /quota 的 byPurpose/daily/economy 账本），
// 走一三五四批统一客户端（去重+快照秒显）；**点开才查一次**，无轮询无定时器，零模型调用零token。
// 折算口径见 utils/quotaBurnMath.ts（逐字镜像桥接权重公式，与经济哨兵同一套账）。
import { useCallback, useState, type ReactNode } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import { Expl } from './Expl';
import { DEFAULT_CLAUDE_SUB_MODEL, useAppStore } from '../stores/appStore';
import { fetchSubQuota, readSubQuotaCache } from '../utils/subQuotaClient';
import {
  apiBookWeight,
  backgroundDrainEvidence,
  bagReadRentHint,
  claudeBookWeight,
  describeEconomyFlags,
  fmtTokens,
  fmtTurnsEstimate,
  gptBookWeight,
  labelForPurpose,
  quotaCostBuckets,
  remainingChatTurnsEstimate,
  summarizeUsageAttempts,
  topBurners,
  type BackgroundDrainEvidence,
  type BagReadRentHint,
  type BurnRow,
  type UsageAttemptSummary,
} from '../utils/quotaBurnMath';

// 桥接 daily 账用台北日键（claudeDailyUsageLedger.mjs 同款 +8h 偏移），前端镜像同一算法取"今天"。
const TAIPEI_OFFSET_MS = 8 * 3600 * 1000;
function taipeiDayKey(at: number): string {
  return new Date(at + TAIPEI_OFFSET_MS).toISOString().slice(0, 10);
}

interface PanelData {
  claudeRows: BurnRow[];
  claudeScope: string;
  fiveHourPct: number | null;
  sevenDayPct: number | null;
  flags: Array<{ tone: 'red' | 'warn'; text: string }>;
  gptRows: BurnRow[];
  gptScope: string;
  gptWindows: Array<{ label: string; pct: number }>;
  claudeEstTurns: number | null;
  gptEstTurns: number | null;
  // 二三四〇批：第三通道——自定义API/中转站按量计费账（server apiUsageLedger）。
  // 没用过API的用户 apiCalls=0，整区隐身不占地方。
  apiRows: BurnRow[];
  apiCalls: number;
  apiTokens: number;
  apiMissing: number;
  apiGroupCalls: number;
  apiGroupTokens: number;
  apiSoloCalls: number;
  apiSoloTokens: number;
  apiRequestCalls: number;
  apiTokenCalls: number;
  apiTokenModeTokens: number;
  // 三五七〇批：记忆召回健康——三通道账本的 memChars/memTurns（三五四〇桥接双通道+三五七〇API）。
  // 回答用户最挂心的「召回是不是只送了一小部分」：每轮聊天真送进了多少记忆字符，账本说话。
  memHealth: Array<{ label: string; scope: string; chatTurns: number; memTurns: number; memChars: number }>;
  // 五四二〇批：包袱读租提示（前端从 live.turns 现算，不等桥接重启）。null=不值得说，整块隐身。
  readRent: BagReadRentHint | null;
  backgroundDrain: BackgroundDrainEvidence | null;
  recentSummary: UsageAttemptSummary;
  recent: Array<{
    key: string; jobId: string; parentJobId?: string; at: number; channel: string; purpose: string; roleId?: string;
    origin: string; trigger: string; status: string; attemptNo: number; tokens: number;
    quotaMode?: 'normal' | 'light' | 'minimal';
  }>;
}

function digest(payload: any): PanelData {
  const stats = payload?.stats || {};
  const daily = stats.daily || null;
  const todayKey = taipeiDayKey(Date.now());
  const todayBook = daily?.days?.[todayKey]?.byPurpose || null;
  const liveBook = stats.live?.byPurpose || null;
  const useToday = todayBook && Object.keys(todayBook).length > 0;
  const claudeRows = topBurners(useToday ? todayBook : liveBook, claudeBookWeight);
  // 二一一〇批：GPT侧同样优先「今天」的日账（桥接 codex.daily，台北日键同款算法）；
  // 旧桥接没有这本账时退回累计账并如实标注，不装作是今天的。
  const gptTodayBook = payload?.codex?.daily?.days?.[todayKey]?.byPurpose || null;
  const gptUseToday = gptTodayBook && Object.keys(gptTodayBook).length > 0;
  const c5 = payload?.claude5h || null;
  const windows: Array<{ label: string; pct: number }> = [];
  let gptWeeklyPct: number | null = null;
  for (const w of [payload?.codexQuota?.primary, payload?.codexQuota?.secondary]) {
    if (w && typeof w.remainPct === 'number') {
      const mins = Number(w.windowDurationMins) || 0;
      // 周窗识别与桥接六七一批同口径：窗口时长≥3000分钟（7天≈10080）
      if (mins >= 3000) gptWeeklyPct = w.remainPct;
      windows.push({ label: mins >= 1440 ? `${Math.round(mins / 1440)}天` : `${Math.round(mins / 60)}小时`, pct: w.remainPct });
    }
  }
  // 二二三〇批：还能聊约几轮——桥接实测「窗内聊天轮数/消耗%」×剩余%（含后台分摊的原始比率）。
  // 数据不足（刚重启/低流量/降幅太小）时为 null，整行隐身不造噪音。
  const economy = stats.live?.economy || null;
  const economyFlags = Array.isArray(economy?.flags) ? economy.flags : [];
  const backgroundDrain = backgroundDrainEvidence(economyFlags);
  const claudeEstTurns = remainingChatTurnsEstimate(
    economy?.claude?.turnsPerFiveHourPercent,
    typeof c5?.remainPct === 'number' ? c5.remainPct : null,
  );
  const gptEstTurns = remainingChatTurnsEstimate(economy?.gpt?.turnsPerWeeklyPercent, gptWeeklyPct);
  // 二三四〇批：API计费通道（真金白银）。鲸吞旗与订阅侧经济旗并排上榜，红旗照旧排前。
  const apiUsage = payload?.apiUsage || null;
  const apiCum = apiUsage?.cumulative || null;
  const apiTokensOf = (book: any) => (Number(book?.in) || 0) + (Number(book?.out) || 0) + (Number(book?.read) || 0);
  // 三五七〇批：记忆召回健康行。只认日账「今天」的 chat 用途（漫游/后台恒0不掺水）；
  // API 通道无日账用累计并如实标注。没聊过的通道整行隐身。
  const memHealth: PanelData['memHealth'] = [];
  const pushMem = (label: string, scope: string, book: any, turnsOf: (b: any) => number) => {
    if (!book) return;
    const chatTurns = turnsOf(book);
    if (chatTurns <= 0) return;
    memHealth.push({
      label, scope, chatTurns,
      memTurns: Math.max(0, Math.floor(Number(book.memTurns) || 0)),
      memChars: Math.max(0, Math.floor(Number(book.memChars) || 0)),
    });
  };
  const subChatTurns = (b: any) => (Math.floor(Number(b?.resume) || 0) + Math.floor(Number(b?.full) || 0));
  pushMem('Claude', '今天', useToday ? (todayBook as any)?.chat : null, subChatTurns);
  pushMem('GPT', '今天', gptUseToday ? (gptTodayBook as any)?.chat : null, subChatTurns);
  pushMem('API', '累计', apiUsage?.byPurpose?.chat, (b: any) => Math.floor(Number(b?.calls) || 0));
  // 五四二〇批：暖轮成本从逐轮账现算（真实应答才有 live.turns；快照渲染时为 null，等网络返回补上）。
  // 桥接侧同名黄旗在此去重——两处同一套判定，谁先到都只显示一行，且优先用前端这份（不被 160 字截断）。
  const readRent = bagReadRentHint(stats.live?.turns);
  const tokenByAttempt = new Map<string, number>();
  const tokenByJob = new Map<string, number>();
  const noteTokens = (row: any, total: number) => {
    const attemptId = String(row?.attemptId || '');
    const jobId = String(row?.jobId || '');
    if (attemptId && total > 0) tokenByAttempt.set(attemptId, Math.max(tokenByAttempt.get(attemptId) || 0, total));
    if (jobId && total > 0) tokenByJob.set(jobId, Math.max(tokenByJob.get(jobId) || 0, total));
  };
  for (const row of Array.isArray(stats.live?.turns) ? stats.live.turns : []) {
    noteTokens(row, (Number(row?.in) || 0) + (Number(row?.out) || 0) + (Number(row?.read) || 0) + (Number(row?.write) || 0));
  }
  for (const row of Array.isArray(payload?.codex?.recentTurns) ? payload.codex.recentTurns : []) {
    noteTokens(row, (Number(row?.input) || 0) + (Number(row?.output) || 0) + (Number(row?.cacheRead) || 0));
  }
  for (const row of Array.isArray(apiUsage?.recent) ? apiUsage.recent : []) {
    noteTokens(row, (Number(row?.in) || 0) + (Number(row?.out) || 0) + (Number(row?.read) || 0));
  }
  // requestAttempts 是主聊天的兼容状态账，usageAttempts 是新尝试账；同一 job+attempt 以后者为准。
  const attemptsByKey = new Map<string, any>();
  for (const row of Array.isArray(payload?.requestAttempts) ? payload.requestAttempts : []) {
    attemptsByKey.set(`${row?.jobId || ''}:${row?.attemptNo || 1}`, row);
  }
  for (const row of Array.isArray(payload?.usageAttempts) ? payload.usageAttempts : []) {
    attemptsByKey.set(`${row?.jobId || ''}:${row?.attemptNo || 1}`, row);
  }
  const recent = [...attemptsByKey.values()]
    .map((row: any, index: number) => ({
      key: String(row?.attemptId || `${row?.jobId || 'job'}:${row?.attemptNo || 1}:${row?.startedAt || index}`),
      jobId: String(row?.jobId || `unknown-job-${index}`),
      ...(row?.parentJobId ? { parentJobId: String(row.parentJobId) } : {}),
      at: Number(row?.endedAt || row?.startedAt) || 0,
      channel: String(row?.channel || 'unknown'),
      purpose: String(row?.purpose || 'unknown'),
      ...(row?.roleId ? { roleId: String(row.roleId) } : {}),
      origin: String(row?.origin || 'unknown'),
      trigger: String(row?.trigger || 'unknown'),
      status: String(row?.status || 'unknown'),
      attemptNo: Math.max(1, Math.floor(Number(row?.attemptNo) || 1)),
      ...(row?.quotaMode === 'light' || row?.quotaMode === 'normal' || row?.quotaMode === 'minimal' ? { quotaMode: row.quotaMode } : {}),
      tokens: tokenByAttempt.get(String(row?.attemptId || '')) || (!row?.attemptId ? tokenByJob.get(String(row?.jobId || '')) || 0 : 0),
    }))
    .filter((row: any) => row.at > 0)
    .sort((a: any, b: any) => b.at - a.at)
    .slice(0, 20);
  const recentSummary = summarizeUsageAttempts(recent);
  return {
    claudeRows,
    claudeScope: useToday ? '今天' : '桥接开机以来',
    fiveHourPct: typeof c5?.remainPct === 'number' ? c5.remainPct : null,
    sevenDayPct: typeof c5?.sevenDayRemainPct === 'number' ? c5.sevenDayRemainPct : null,
    readRent,
    backgroundDrain,
    recentSummary,
    flags: describeEconomyFlags([
      ...economyFlags.filter((f: any) => f?.type !== 'claude-background-percent-drain'
        && !(readRent && (f?.type === 'chat-turn-cost-high' || f?.type === 'bag-read-rent-high'))),
      ...(Array.isArray(apiUsage?.flags) ? apiUsage.flags : []),
    ]),
    gptRows: topBurners(gptUseToday ? gptTodayBook : payload?.codex?.byPurpose, gptBookWeight),
    gptScope: gptUseToday ? '今天' : '累计',
    gptWindows: windows,
    claudeEstTurns,
    gptEstTurns,
    apiRows: topBurners(apiUsage?.byPurpose, apiBookWeight),
    apiCalls: Number(apiCum?.calls) || 0,
    apiTokens: (Number(apiCum?.in) || 0) + (Number(apiCum?.out) || 0) + (Number(apiCum?.read) || 0),
    apiMissing: Number(apiCum?.usageMissing) || 0,
    apiGroupCalls: Number(apiUsage?.byChatMode?.group?.calls) || 0,
    apiGroupTokens: apiTokensOf(apiUsage?.byChatMode?.group),
    apiSoloCalls: Number(apiUsage?.byChatMode?.solo?.calls) || 0,
    apiSoloTokens: apiTokensOf(apiUsage?.byChatMode?.solo),
    apiRequestCalls: Number(apiUsage?.byBillingMode?.request?.calls) || 0,
    apiTokenCalls: Number(apiUsage?.byBillingMode?.token?.calls) || 0,
    apiTokenModeTokens: apiTokensOf(apiUsage?.byBillingMode?.token),
    memHealth,
    recent,
  };
}

// 五四二〇批·暖轮成本提示；五四五〇批升级为三项分解并指名大头。
// 刻意不做成红旗、不擅自改任何设置、更不替用户缩短回复：这三项各自都是「质量↔省额」的取舍，
// 归用户拍板（回复长度那项挂在《决策收件箱》A组第1项，触发词「回复收短」）。这里只报账。
const TOP_ITEM_LABEL: Record<BagReadRentHint['topItem'], string> = {
  rent: '重读包袱（读租）',
  write: '写入（你这句话＋当轮记忆包）',
  out: 'TA 回复的长度',
};

// 五七四〇批：读租卡住换血门槛时，「去聊天页」可点。只跳转，不改门槛数字、不替用户缩短回复。
function goChatToTuneRotation() {
  useAppStore.getState().setPage('chat');
}

function ReadRentNote({ hint }: { hint: BagReadRentHint }) {
  const buckets = quotaCostBuckets(hint);
  return (
    <div className="text-[10px] leading-relaxed text-amber-600/85 dark:text-amber-400/80 mb-1">
      🟡 最近每句话平均花 ≈{hint.turnWeighted}当量（约 {hint.turnPct}% 额度）
      <span className="text-brown-light/45">（硬底线是 3 条/1%，即单轮 ≤3,600）</span>。
      钱花在：重读包袱 {hint.rentWeighted}｜写入 {hint.writeWeighted}｜TA回复 {hint.outWeighted}
      ——<span className="font-medium">{hint.balanced ? '三项比较均衡，没有单一大头' : `大头是${TOP_ITEM_LABEL[hint.topItem]}`}</span>。
      {buckets && <>
        <br />分开看：会话租金（读）{fmtTokens(buckets.unavoidableSessionRent)} · 可检查的尾部写入 {fmtTokens(buckets.inspectableTailWrite)} · 质量输出 {fmtTokens(buckets.qualityOutput)}。
        <span className="text-brown-light/45"> 尾部只检查重复传输；召回证据和角色回复都不自动削减。</span>
      </>}
      {hint.rentGated && (hint.rotationEnabled
        ? <> 包袱已 {fmtTokens(hint.bagTokens)}（缓存冷后重写当量约 {fmtTokens(hint.coldRewriteCharge)}），热换血门槛 {fmtTokens(hint.hotTokens)} 尚未达到；冷写止损 {fmtTokens(hint.coldTokens)} 仅用于诊断，不授权换窗。无需为凑额度调整这两个数字。可<button type="button" onClick={goChatToTuneRotation} className="text-accent-dim dark:text-accent underline-offset-2 hover:underline">去聊天页</button>核对已保存设置。</>
        : <> 包袱已 {fmtTokens(hint.bagTokens)}，换血总开关是关的，它只会一直涨。</>)}
      {!hint.rentGated && hint.topItem === 'rent' && hint.rotationHelps
        && (hint.hotThresholdReached
          ? <> 包袱 {fmtTokens(hint.bagTokens)} 已够到热换血门槛，完整检查点和成功回执确认后才换窗。</>
          : <> 包袱 {fmtTokens(hint.bagTokens)} 只达到冷写诊断线，热换血门槛 {fmtTokens(hint.hotTokens)} {hint.hotTokens > 0 ? '尚未达到' : '已关闭'}；冷线不授权换窗。</>)}
      {!hint.balanced && hint.topItem === 'out'
        && <> 输出单价是全场最贵的 5 倍，回复越长真实成本越高。<span className="text-brown-light/45">这里只报账；系统绝不擅自缩短角色回复或改变语言风格。</span></>}
      {!hint.balanced && hint.topItem === 'write'
        && <> 写入＝你这句话加上当轮检索到的记忆；带回忆的问法会按设计整包放行，不剥记忆。</>}
      {!hint.rotationHelps && (hint.balanced || hint.topItem === 'rent')
        && <span className="text-brown-light/45"> 包袱才 {fmtTokens(hint.bagTokens)}，换血帮不上忙，这是三项摊出来的略微超标。</span>}
    </div>
  );
}

function BurnList({ rows, empty, unit = '当量' }: { rows: BurnRow[]; empty: string; unit?: string }) {
  if (!rows.length) return <div className="text-[10px] text-brown-light/40">{empty}</div>;
  return (
    <div className="space-y-0.5">
      {rows.map((r) => (
        <div key={r.purpose} className="flex items-center gap-2 text-[10.5px] leading-relaxed">
          <span className="text-brown-light/70 shrink-0">{r.label}</span>
          <span className="flex-1 h-px bg-cream-dark/25 dark:bg-white/[0.06]" />
          <span className="text-brown-light/55 shrink-0">{r.turns > 0 ? `${r.turns}轮 · ` : ''}≈{fmtTokens(r.weight)}{unit} · {r.sharePct}%</span>
        </div>
      ))}
    </div>
  );
}

function QuotaDetailGroup({ title, meta, children }: { title: string; meta?: string; children: ReactNode }) {
  return (
    <details className="group rounded-xl border border-accent/12 bg-cream/10 px-2.5 py-2">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
        <span className="text-[11px] font-medium text-brown">{title}</span>
        <span className="flex min-w-0 items-center gap-1 text-[9px] text-brown-light/45">
          {meta && <span className="max-w-[12rem] truncate">{meta}</span>}
          <ChevronDown size={12} className="shrink-0 transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <div className="mt-2 space-y-1.5">{children}</div>
    </details>
  );
}

const PANEL_QUOTA_BODY = { internalBridge: true, model: DEFAULT_CLAUDE_SUB_MODEL };

// 额度详情的历史快照只能作为实时查询失败时的退路；显示时必须明确它不是当前值。
function snapshotTimeLabel(at: number): string {
  if (!Number.isFinite(at) || at <= 0) return '未知时间';
  try {
    return new Date(at).toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: false,
    });
  } catch {
    return '未知时间';
  }
}

// 五四二〇批：合起来的时候也得能看见有话要说。只读上次读数的快照（localStorage，零网络零额度），
// 挂载时算一次不进渲染循环；快照里没有旗（或还没攒出快照）就照旧安静。
function cachedFlagTone(): 'red' | 'warn' | null {
  const flags = readSubQuotaCache(PANEL_QUOTA_BODY)?.payload?.stats?.live?.economy?.flags;
  if (!Array.isArray(flags) || !flags.length) return null;
  return flags.some((f: any) => f?.severity === 'red') ? 'red' : 'warn';
}

function usableQuotaPayload(payload: any): boolean {
  if (!payload || typeof payload !== 'object') return false;
  // HTTP 200 仍可能只是桥接不可读的 {ok:null}/{ok:false}；这种响应不能被
  // digest({}) 当成“没有旗”而渲染绿色。
  if (Object.prototype.hasOwnProperty.call(payload, 'ok') && payload.ok !== true) return false;
  const stats = payload.stats;
  return Boolean(stats && typeof stats === 'object' && (stats.live || stats.daily));
}

function panelTone(data: PanelData): 'red' | 'warn' | null {
  if (data.flags.some((flag) => flag.tone === 'red') || data.backgroundDrain?.tone === 'red') return 'red';
  if (data.flags.length > 0 || data.backgroundDrain) return 'warn';
  return null;
}

export function QuotaBurnPanel({ suppressHistoricalWarnings = false }: { suppressHistoricalWarnings?: boolean }) {
  const roles = useAppStore((state) => state.roles);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<PanelData | null>(null);
  const [err, setErr] = useState('');
  const [hintTone, setHintTone] = useState<'red' | 'warn' | null>(cachedFlagTone);
  const [hintAt, setHintAt] = useState(() => readSubQuotaCache(PANEL_QUOTA_BODY)?.at ?? 0);

  const load = useCallback(async () => {
    const body = PANEL_QUOTA_BODY;
    const hit = readSubQuotaCache(body);
    // 刷新/重新打开时先清掉上一轮数据，避免网络回包前继续展示旧账。
    setData(null);
    setLoading(true);
    setErr('');
    try {
      const payload = await fetchSubQuota(body);
      if (!usableQuotaPayload(payload)) throw new Error('quota payload unavailable');
      const next = digest(payload);
      setData(next);
      const tone = panelTone(next);
      setHintTone(tone);
      setHintAt(tone ? Date.now() : 0);
    } catch {
      if (hit) {
        // 首次打开不先显示旧快照，避免“旧值→当前值”的跳变；只有实时读取失败才退回，
        // 并把快照时间写进提示，绝不把它冒充当前额度。
        setData(digest(hit.payload));
        setErr(`当前账本暂时读不到；以下是上次同步于${snapshotTimeLabel(hit.at)}的快照，不代表当前值。`);
      } else {
        setErr('这回没查到（服务器或桥接正忙），稍后点刷新再试');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  if (!open) {
    return (
      <button
        onClick={() => { setOpen(true); void load(); }}
        className="w-full flex items-center justify-between pt-1.5 text-left"
      >
        <span className="text-[11px] text-brown">
          额度去哪了{' '}
          {hintTone
            ? <span className="text-[9px] text-brown-light/40">账户历史：上次账本有提示（{snapshotTimeLabel(hintAt)}，点开核对当前值）· 不代表当前窗口</span>
            : <span className="text-[9px] text-brown-light/40">{suppressHistoricalWarnings ? '新窗口额度待首轮同步（历史总账仍保留）' : '点开看账户总账（只读，不花额度）'}</span>}
        </span>
        <span className="text-brown-light/35 text-[11px] shrink-0">看看 ›</span>
      </button>
    );
  }

  return (
    <div className="pt-1.5 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-brown">额度去哪了</span>
        <span className="flex items-center gap-2 shrink-0">
          <button onClick={() => void load()} className="p-0.5 text-brown-light/45 hover:text-accent active:scale-95" title="再查一次">
            <RefreshCw size={11} className={loading ? 'animate-spin' : ''} />
          </button>
          <button onClick={() => setOpen(false)} className="text-[10.5px] text-brown-light/40">收起</button>
        </span>
      </div>
      {!data && !err && <div className="text-[10px] text-brown-light/40">正在核对当前账本…</div>}
      {err && <div className="text-[10px] text-rose-warm/80">{err}</div>}
      {data && (
        <>
          <div className="rounded-xl border border-accent/12 bg-cream/10 px-2.5 py-2">
            <div className="text-[10.5px] text-mint">✓ {suppressHistoricalWarnings ? '当前新窗口正在同步自己的额度' : '当前窗口额度请以上方实时结论为准'}</div>
            <div className="mt-1 text-[9.5px] leading-relaxed text-brown-light/45">下面是账户/历史总账，只用于对账，不会再冒充这个聊天窗口的异常。</div>
            {data.flags.length === 0 && !data.backgroundDrain && !data.readRent && <div className="mt-1 text-[9.5px] text-brown-light/40">账户历史总账没发现异常烧账。</div>}
          </div>
          {(data.flags.length > 0 || data.backgroundDrain || data.readRent) && (
            <QuotaDetailGroup
              title="账户历史提醒（不代表当前窗口）"
              meta={`${data.flags.length + (data.backgroundDrain ? 1 : 0) + (data.readRent ? 1 : 0)} 条`}
            >
              {data.flags.map((f, i) => (
                <div key={i} className={`text-[10.5px] leading-relaxed ${f.tone === 'red' ? 'text-rose-warm/90' : 'text-amber-600/85 dark:text-amber-400/80'}`}>
                  {f.tone === 'red' ? '🔴' : '🟡'} {f.text}
                </div>
              ))}
              {data.readRent && <ReadRentNote hint={data.readRent} />}
              {data.backgroundDrain && (
                <div className={`mb-1 rounded-lg border px-2 py-1.5 text-[9.5px] leading-relaxed ${data.backgroundDrain.tone === 'red' ? 'border-rose-warm/20 bg-rose-warm/5 text-rose-warm/85' : 'border-amber-500/20 bg-amber-500/5 text-amber-600/85 dark:text-amber-400/80'}`}>
                  <div className="font-medium">官方区间与本地可归因</div>
                  <div>
                    同一{data.backgroundDrain.spanMinutes > 0 ? `${data.backgroundDrain.spanMinutes}分钟` : '观测'}窗，官方5小时额度下降 {data.backgroundDrain.officialPercentDelta} 点；
                    本地账本看到 {data.backgroundDrain.backgroundTurns} 个后台模型轮，合计 ≈{fmtTokens(data.backgroundDrain.attributedWeighted)} 当量
                    {data.backgroundDrain.attributedPercentEquivalent > 0 ? `（折算约 ${data.backgroundDrain.attributedPercentEquivalent}% · 仅作成本尺度）` : ''}。
                  </div>
                  {data.backgroundDrain.byPurpose.length > 0 && (
                    <div>{data.backgroundDrain.byPurpose.map((row) => `${labelForPurpose(row.purpose)} ${row.turns}轮 / ≈${fmtTokens(row.weighted)}当量`).join(' ｜ ')}</div>
                  )}
                  <div className="opacity-70">
                    可信度：{data.backgroundDrain.confidence === 'medium' ? '中' : data.backgroundDrain.confidence === 'high' ? '高' : '低'}。
                    官方取整、延迟结算和外部使用会混在区间里，不能把下降点数硬分给某一轮
                    {data.backgroundDrain.unknownResidual ? `；未知残差${data.backgroundDrain.unknownResidualPercent > 0 ? `约 ${data.backgroundDrain.unknownResidualPercent} 点` : ''}已保留` : ''}。
                  </div>
                </div>
              )}
              <div className="text-[9.5px] leading-relaxed text-brown-light/45">这些只读提醒只检查缓存、包袱和重复传输，不会限制角色的语言风格、回复篇幅、心理活动、主动性或长期记忆。</div>
            </QuotaDetailGroup>
          )}
          <QuotaDetailGroup
            title={`Claude 官方 · ${data.claudeScope}`}
            meta={data.fiveHourPct != null ? `5小时剩 ${data.fiveHourPct}%${data.sevenDayPct != null ? ` · 7天剩 ${data.sevenDayPct}%` : ''}` : '展开看账'}
          >
            {data.claudeEstTurns != null && (
              <div className="text-[10px] text-brown-light/50 mb-1">照最近的用法，这个5小时窗还能聊 ≈ {fmtTurnsEstimate(data.claudeEstTurns)} 轮</div>
            )}
            <BurnList rows={data.claudeRows} empty="今天还没烧过账" />
          </QuotaDetailGroup>
          <QuotaDetailGroup
            title={`GPT 官方 · ${data.gptScope}`}
            meta={data.gptWindows.length > 0 ? data.gptWindows.map((w) => `${w.label}剩 ${Math.round(w.pct)}%`).join(' · ') : '展开看账'}
          >
            {data.gptEstTurns != null && (
              <div className="text-[10px] text-brown-light/50 mb-1">照最近的用法，这个7天窗还能聊 ≈ {fmtTurnsEstimate(data.gptEstTurns)} 轮</div>
            )}
            <BurnList rows={data.gptRows} empty="还没攒出账（GPT 走桥接后就有了）" />
          </QuotaDetailGroup>
          {data.apiCalls > 0 && (
            <QuotaDetailGroup title="自定义 API / 中转站" meta={`${data.apiCalls}笔 · ≈${fmtTokens(data.apiTokens)} token`}>
              <div className="text-[9.5px] text-brown-light/50 leading-relaxed mb-1">
                私聊 {data.apiSoloCalls} 轮{data.apiSoloCalls ? ` · ≈${fmtTokens(data.apiSoloTokens)}token` : ''}
                {' ｜ '}群聊角色轮 {data.apiGroupCalls} 轮{data.apiGroupCalls ? ` · ≈${fmtTokens(data.apiGroupTokens)}token` : ''}
                <br />按次连接 {data.apiRequestCalls} 次（质量优先）
                {' ｜ '}按量连接 {data.apiTokenCalls} 次{data.apiTokenCalls ? ` · ≈${fmtTokens(data.apiTokenModeTokens)}token` : ''}
              </div>
              <BurnList rows={data.apiRows} empty="分用途的账从今天起才记（旧账只有总数）" unit="token" />
              {data.apiMissing > 0 && (
                <div className="text-[9px] text-brown-light/40 mt-0.5">其中{data.apiMissing}笔站方没回用量数字，实际略多于所记</div>
              )}
            </QuotaDetailGroup>
          )}
          {data.memHealth.length > 0 && (
            <QuotaDetailGroup title="记忆召回健康" meta="每轮真实送达量">
              {data.memHealth.map((h) => (
                <div key={h.label} className="text-[10px] text-brown-light/55 leading-relaxed">
                  {h.label}：{h.scope}聊 {h.chatTurns} 轮
                  {h.memTurns > 0
                    ? <> · {h.memTurns} 轮召回送达 · 平均 ≈{Math.round(h.memChars / h.memTurns)} 字/轮</>
                    : <span className="text-brown-light/40">（注入账 2026-08-13 起新记，只统计此后新聊的轮次）</span>}
                </div>
              ))}
            </QuotaDetailGroup>
          )}
          {data.recent.length > 0 && (
            <QuotaDetailGroup title="最近任务与模型尝试" meta={`${data.recentSummary.tasks}任务 · ${data.recentSummary.modelAttempts}尝试`}>
              <div className="text-[9px] text-brown-light/40">任务和重试分开；不保存聊天正文</div>
              <div className="text-[9.5px] text-brown-light/50 leading-relaxed mb-1">
                近20笔内：{data.recentSummary.tasks}个业务任务 / {data.recentSummary.modelAttempts}个模型尝试 / {data.recentSummary.retries}次重试
                {' ｜ '}自动维护 {data.recentSummary.automaticAttempts} 次 / 功能连带 {data.recentSummary.linkedAttempts} 次
                {data.recentSummary.unfinishedOrFailed > 0 ? ` ｜ 失败、取消或中断 ${data.recentSummary.unfinishedOrFailed} 次` : ''}
                {data.recentSummary.unknownRoleAttempts > 0 ? ` ｜ ${data.recentSummary.unknownRoleAttempts}次缺角色标签（旧账不倒推）` : ''}
              </div>
              <div className="space-y-1">
                {data.recent.map((row) => {
                  const roleName = roles.find((role) => role.id === row.roleId)?.name || (row.roleId ? `角色 ${row.roleId.slice(0, 8)}` : '未标角色');
                  const channel = row.channel === 'claude' ? 'Claude' : row.channel === 'gpt' ? 'GPT' : row.channel === 'api' ? 'API' : '通道待认';
                  const trigger = row.trigger === 'user' ? '用户发起' : row.trigger === 'automatic' ? '自动维护' : row.trigger === 'linked' ? '功能连带' : '来源待认';
                  const origin = row.origin === 'private-chat' ? '私聊' : row.origin === 'group-chat' || row.origin === 'cloud-group' ? '群聊'
                    : row.origin === 'private-memory' ? '私聊记忆' : row.origin === 'group-memory' ? '群聊记忆'
                      : row.origin === 'system-ai' ? '系统功能' : row.origin === 'deferred-chat' ? '后台送信'
                        : row.origin === 'minecraft-chat' ? '游戏聊天' : row.origin === 'minecraft-play' ? '游戏后台' : row.origin;
                  const status = row.status === 'completed' || row.status === 'succeeded' ? '成功'
                    : row.status === 'running' || row.status === 'accepted' ? '进行中'
                      : row.status === 'cancelled' ? '取消' : row.status === 'interrupted' ? '中断' : row.status === 'rejected' ? '让路' : '失败';
                  const time = new Date(row.at).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false });
                  return (
                    <div key={row.key} className="rounded-lg border border-accent/10 bg-cream/10 px-2 py-1.5 text-[9.5px] leading-relaxed">
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-brown-light/70">{time} · {channel} · {labelForPurpose(row.purpose)}</span>
                        <span className={`shrink-0 ${status === '成功' ? 'text-mint' : status === '进行中' ? 'text-amber-600/80' : 'text-rose-warm/80'}`}>{status}</span>
                      </div>
                      <div className="text-brown-light/45">
                        {roleName} · {origin || '入口待认'} · {trigger}{row.quotaMode ? ` · ${row.quotaMode === 'light' ? '轻量' : row.quotaMode === 'minimal' ? '极简' : '正常'}实跑` : ' · 模式未记录'}{row.attemptNo > 1 ? ` · 第${row.attemptNo}次尝试` : ''}{row.tokens > 0 ? ` · ≈${fmtTokens(row.tokens)}token` : ''}
                      </div>
                    </div>
                  );
                })}
              </div>
            </QuotaDetailGroup>
          )}
          <Expl label="这些数字怎么算、会不会花额度？">
            当量=按官方计费比例折算（读缓存最便宜、写缓存和回复贵）；两榜口径与服务器经济哨兵同一套账。
            「还能聊≈N轮」按最近一段实测毛估（含后台任务分摊），换血、重开窗口或用法一变就会变，仅供心里有数。
            API账按真实服务器模型回合分开记录私聊/群聊与按次/按量；各家价目不同，不伪造统一百分比。近期流水把任务、尝试、失败/重试和触发来源分开；上线前的旧账没有角色/触发字段，不会倒推乱认。
            本面板只读服务器既有账本，点开才查一次，不花额度不花token。账户历史提醒与当前聊天窗口分开展示，历史黄/红旗不等于新窗口异常。
          </Expl>
        </>
      )}
    </div>
  );
}
