// 只读现有账本；不推算分类 token、费用或缺失的送达证据。
type RecordRow = Record<string, unknown>;
export type ReplyChannel = 'claude' | 'gpt' | 'api';
export interface CompositionAmount { label: string; value: number | null; percent: number | null }
export interface ReplyComposition {
  key: string; channel: ReplyChannel; at: number; billingMode: string;
  tokens: CompositionAmount[]; tokensComplete: boolean;
  characters: CompositionAmount[]; characterTotal: number | null;
  originalChars: number | null; sentChars: number | null; savedChars: number | null;
  deferredChars: number | null; notes: string[];
  composition: RecordedComposition | null;
}
export interface RecentReplyReport { rows: ReplyComposition[]; claudeUnavailable: boolean }
export interface CompositionAggregate extends CompositionAmount { coverage: number }
export interface CompositionSummary {
  title: string; sampleSize: number; total: CompositionAggregate; items: CompositionAggregate[];
}
export interface TokenCompositionSummary extends CompositionSummary { channel: ReplyChannel; billingModes: string[] }
/** 账本里的逐件明细（每件的 id、分类、字数）；只照抄已记的，不补不估。旧记录或没记明细的层是空的。 */
export interface RecordedPiece { id: string; category: string; chars: number }
interface RecordedLayer { total: number | null; complete: boolean; items: CompositionAmount[]; pieces: RecordedPiece[] }
interface RecordedComposition { rawUserChars: number | null; dynamic: RecordedLayer; system: RecordedLayer }
export interface RecentReplySummary {
  sampleSize: number; characters: CompositionSummary[]; tokens: TokenCompositionSummary[];
  delivery: CompositionAggregate[];
}

const categoryLabels = {
  memory: '相关记忆', worldbook: '世界书', persona: '人格辅助', continuity: '连续性事实',
  sticker: '表情包目录', smartHome: '智能家居', skill: '技艺／能力说明', role: '角色设定',
  rules: '规则', state: '状态', activity: '活动', link: '链接', other: '其他', separators: '分隔符',
};

const rows = (value: unknown): RecordRow[] => Array.isArray(value)
  ? value.filter((row): row is RecordRow => !!row && typeof row === 'object' && !Array.isArray(row)) : [];
const record = (value: unknown): RecordRow => value && typeof value === 'object' ? value as RecordRow : {};
const text = (value: unknown) => typeof value === 'string' ? value : '';
const count = (value: unknown): number | null => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
const positive = (value: unknown) => { const n = count(value); return n != null && n > 0 ? n : null; };
const succeeded = (status: unknown) => status === 'succeeded' || status === 'completed';
const percent = (value: number | null, total: number | null) => value != null && total != null && total > 0
  ? Math.round(value / total * 1000) / 10 : null;

function amounts(labels: string[], values: Array<number | null>, denominator: number | null): CompositionAmount[] {
  return labels.map((label, i) => ({ label, value: values[i], percent: percent(values[i], denominator) }));
}

function recordedComposition(value: unknown): RecordedComposition | null {
  const data = record(value);
  if (data.v !== 1 || data.unit !== 'utf16' || data.stage !== 'assembled') return null;
  const layer = (value: unknown): RecordedLayer => {
    const source = record(value);
    const chars = record(source.chars);
    const values = Object.keys(categoryLabels).map(key => count(chars[key]));
    const total = count(source.totalChars);
    const sum = values.reduce<number>((amount, value) => amount + (value ?? 0), 0);
    const complete = source.complete === true && total !== null && values.every(value => value !== null)
      && Object.keys(chars).every(key => Object.hasOwn(categoryLabels, key)) && Number.isSafeInteger(sum) && sum === total;
    const pieces = rows(source.items).flatMap((item): RecordedPiece[] => {
      const size = count(item.chars);
      return text(item.id) && text(item.category) && size !== null ? [{ id: text(item.id), category: text(item.category), chars: size }] : [];
    });
    return { total, complete, items: amounts(Object.values(categoryLabels), values, complete ? total : null), pieces };
  };
  return { rawUserChars: count(data.rawUserChars), dynamic: layer(data.dynamic), system: layer(data.system) };
}

function sumRecorded(label: string, values: Array<number | null>): CompositionAggregate {
  const known = values.filter((value): value is number => value !== null);
  const sum = known.reduce((total, value) => total + value, 0);
  return { label, value: known.length && Number.isSafeInteger(sum) ? sum : null, coverage: known.length, percent: null };
}

function summarize(title: string, source: ReplyComposition[], items: (row: ReplyComposition) => CompositionAmount[],
  totals: Array<number | null>, complete: boolean[]): CompositionSummary {
  const columns = source.map(items);
  const labels = [...new Set(columns.flatMap(column => column.map(item => item.label)))];
  const total = sumRecorded('已记录合计', totals);
  // 部分样本的分子不能除以另一组样本的分母；不能平均每条的百分比。
  const denominator = complete.every(Boolean) && total.coverage === source.length ? total.value : null;
  total.percent = percent(total.value, denominator);
  return { title, sampleSize: source.length, total, items: labels.map(label => {
    const item = sumRecorded(label, columns.map(column => column.find(value => value.label === label)?.value ?? null));
    if (item.coverage === source.length) item.percent = percent(item.value, denominator);
    return item;
  }) };
}

/** 输入已经完成当前角色/成功归属筛选；父级total、items明细和旧字段不参与叶分类重复加总。 */
export function aggregateReplyComposition(report: RecentReplyReport): RecentReplySummary {
  const selected = report.rows;
  const characters: CompositionSummary[] = [];
  const measured = selected.filter(row => row.composition !== null);
  if (measured.length) {
    const totals = measured.map(row => {
      const { rawUserChars, dynamic } = row.composition!;
      const total = rawUserChars !== null && dynamic.total !== null ? rawUserChars + dynamic.total : null;
      return total !== null && Number.isSafeInteger(total) ? total : null;
    });
    characters.push(summarize('本轮内容（字符）', measured, row => [
      { label: '用户原话', value: row.composition!.rawUserChars, percent: null }, ...row.composition!.dynamic.items,
    ], totals, measured.map(row => row.composition!.rawUserChars !== null && row.composition!.dynamic.complete)));
    characters.push(summarize('稳定设定（字符）', measured, row => row.composition!.system.items,
      measured.map(row => row.composition!.system.total), measured.map(row => row.composition!.system.complete)));
  }
  const legacy = selected.filter(row => row.composition === null);
  if (legacy.length) {
    const group = summarize('旧记录组装字符', legacy, row => row.characters,
      legacy.map(row => row.characterTotal), legacy.map(row => row.characterTotal !== null));
    group.items.push({ label: '稳定角色设定', value: null, coverage: 0, percent: null },
      { label: '技艺（未独立记录）', value: null, coverage: 0, percent: null });
    characters.push(group);
  }
  const tokens: TokenCompositionSummary[] = [];
  for (const channel of ['claude', 'gpt', 'api'] as const) {
    const group = selected.filter(row => row.channel === channel);
    if (!group.length) continue;
    // API 输入与缓存读可能重叠；GPT旧账缺完整回执，均不制造总量或占比。
    const totals = group.map(row => channel === 'claude' && row.tokensComplete
      ? row.tokens.reduce((sum, item) => sum + (item.value ?? 0), 0) : null);
    tokens.push({ channel, billingModes: [...new Set(group.map(row => row.billingMode).filter(Boolean))],
      ...summarize('本轮 token', group, row => row.tokens, totals, group.map(row => channel === 'claude' && row.tokensComplete)) });
  }
  const delivery = [
    sumRecorded('去重前', selected.map(row => row.originalChars)),
    sumRecorded('实发正文', selected.map(row => row.sentChars)),
    sumRecorded('去重省略', selected.map(row => row.savedChars)),
    sumRecorded('预算延后 / 丢弃', selected.map(row => row.deferredChars)),
  ];
  return { sampleSize: selected.length, characters, tokens, delivery };
}

function describe(row: RecordRow, channel: ReplyChannel, key: string): ReplyComposition {
  const notes: string[] = [];
  // Claude 唯一有完整回执标志；GPT/API 旧账把未返回字段也存成 0，不能把 0 当真实零用量。
  const tokensComplete = channel === 'claude' && row.usageKnown === true && row.usageComplete === true
    && ['in', 'read', 'write', 'out'].every(field => count(row[field]) != null);
  const fields = channel === 'gpt' ? ['input', 'cacheRead', 'output']
    : channel === 'claude' ? ['in', 'read', 'write', 'out'] : ['in', 'read', 'out'];
  const values = fields.map(field => channel === 'claude' && row.usageKnown === false ? null
    : tokensComplete ? count(row[field]) : positive(row[field]));
  const tokenTotal = tokensComplete ? values.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null;
  const tokens = amounts(channel === 'claude' ? ['非缓存输入', '缓存读', '缓存新写', '输出']
    : channel === 'api' ? ['输入（供应商口径）', '缓存读（可能已含输入）', '输出']
    : ['非缓存输入', '缓存读', '输出'], values, tokenTotal);
  if (channel === 'api') notes.push('API 输入与缓存读可能重叠；供应商口径未独立记账，不相加或推算非缓存输入。');
  if (!tokensComplete) notes.push('用量完整性未获确认；正数是已登记 token，零值或缺项按未知展示，不计算 token 占比。');

  const sourceFields = ['worldbookChars', 'personaChars', 'continuityChars', 'stateChars', 'rulesChars'];
  const sourceLabels = ['世界书', '人格辅助（动态）', '连续性事实', '状态合计（含家居）', '规则合计（含表情目录）'];
  const raw = channel === 'claude' ? positive(row.rawChars) : null;
  const memory = channel === 'claude' ? positive(row.memoryChars) : channel === 'api' ? positive(row.mem) : null;
  const tail = channel === 'claude' ? positive(row.otherTailChars) : null;
  const parts = sourceFields.map(field => channel === 'claude' ? positive(row[field]) : null);
  const partsTotal = parts.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const consistent = tail != null && partsTotal <= tail;
  // otherTail 是子类合计的上层字段，不能和子类重复加总；残差保留为未细分部分。
  const residual = consistent ? tail - partsTotal : null;
  const characterTotal = raw != null && memory != null && consistent ? raw + memory + tail : null;
  const characters = amounts(['用户原话', '相关记忆', ...sourceLabels, '其他尾部 / 分隔符 / 未细分'],
    [raw, memory, ...parts, residual], characterTotal);
  if (channel === 'claude') {
    notes.push('字符是前端组装记录（UTF-16 长度），未包含稳定 system 和历史上下文，也不是桥接去重后的逐类实发量。');
    if (tail != null && !consistent) notes.push('动态尾合计与细分类无法对齐，保留各项原值并停止计算字符占比。');
    if (characterTotal == null) notes.push('原话、记忆或动态尾合计证据不足，字符占比未知。');
  } else {
    notes.push(channel === 'gpt' ? 'GPT 逐轮账未保存动态尾各分类字符；实发正文总量不能拆成记忆、表情或家居。'
      : 'API 仅有调用方登记的记忆字符（若有）；其余组装分类、稳定 system 和逐类实发量未记录。');
  }
  let originalChars = positive(row.originalChars);
  const sentChars = channel === 'gpt' ? positive(row.sentChars) ?? positive(row.messageChars)
    : channel === 'claude' ? positive(row.sentChars) : null;
  const saved = count(row.savedChars);
  const savedChars = channel !== 'api' && originalChars != null && sentChars != null
    && saved != null && originalChars === sentChars + saved ? saved : null;
  if (channel === 'api') originalChars = null;
  notes.push('实发正文与去重省略只按已记总量展示；稳定 system、会话已有历史、图片及各分类的送达 / 省略数量均未知。');
  return {
    key, channel, at: count(row.at)!, billingMode: text(row.billingMode),
    tokens, tokensComplete, characters, characterTotal, originalChars, sentChars, savedChars,
    deferredChars: channel === 'claude' ? positive(row.deferredChars) : null, notes,
    composition: recordedComposition(row.composition),
  };
}

/** 当前角色、三通道合并取最近 5 条；只读服务器成功证据，不能证明浏览器已经落屏。 */
export function recentReplyComposition(payload: unknown, roleId: string): RecentReplyReport {
  const root = record(payload);
  const auth = record(root.claudeAuth);
  const claudeUnavailable = auth.method === 'setup-token' || auth.method === 'none';
  const result: RecentReplyReport = { rows: [], claudeUnavailable };
  if (!roleId) return result;
  const attempts = [...rows(root.requestAttempts), ...rows(root.usageAttempts)];
  const streams: Array<[ReplyChannel, RecordRow[]]> = [
    ['claude', claudeUnavailable ? [] : rows(record(record(root.stats).live).turns)],
    ['gpt', rows(record(root.codex).recentTurns)],
    ['api', rows(record(root.apiUsage).recent)],
  ];
  const selected = new Map<string, ReplyComposition>();
  for (const [channel, entries] of streams) {
    for (const row of entries) {
      if (!positive(row.at) || text(row.p ?? row.purpose) !== 'chat') continue;
      const attemptId = text(row.attemptId);
      const jobId = text(row.jobId);
      // 只有精确 attempt 或 job+attemptNo 可关联，绝不拿同 job 的另一次成功冲掉当前失败。
      const matches = attempts.filter(attempt => {
        if (text(attempt.channel) !== channel) return false;
        if (attemptId && text(attempt.attemptId)) return attemptId === attempt.attemptId;
        return !!jobId && jobId === attempt.jobId && positive(row.attemptNo) != null && row.attemptNo === attempt.attemptNo;
      });
      const match = matches.at(-1);
      const owner = text(row.roleId) || text(match?.roleId);
      if (owner !== roleId || (match?.roleId && match.roleId !== owner)) continue;
      if (match && !succeeded(match.status)) continue;
      if (row.status && !succeeded(row.status)) continue;
      // GPT ledger 仅在 finishTurn 成功写入；API usage 回执本身不证明生成成功，必须有状态账。
      if (channel === 'api' ? !match || !succeeded(match.status)
        : channel === 'claude' && !succeeded(row.status) && !succeeded(match?.status)) continue;
      const origin = text(row.origin) || text(match?.origin);
      if (origin && origin !== 'private-chat' && origin !== 'group-chat') continue;
      const key = channel + ':' + (jobId || attemptId || String(row.at));
      const item = describe(row, channel, key);
      const previous = selected.get(key);
      if (!previous || previous.at <= item.at) {
        if (previous) item.notes.push('同一回复标识有多条记录；这里只展示最新成功记录，不把重试相加为一条的费用。');
        selected.set(key, item);
      } else if (!previous.notes.some(note => note.includes('同一回复标识'))) {
        previous.notes.push('同一回复标识有多条记录；这里只展示最新成功记录，不把重试相加为一条的费用。');
      }
    }
  }
  result.rows = [...selected.values()].sort((a, b) => b.at - a.at).slice(0, 5);
  return result;
}
