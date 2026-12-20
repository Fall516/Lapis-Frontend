import { packWholeRecallLines, wholeRecallExcerpt } from './wholeRecallUnits.ts';

export interface ConversationContinuityMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

export interface ColdContinuityEvent {
  event_type?: string;
  event_at?: string | number;
  summary?: string;
  source_ref?: string;
  actor_role?: string;
}

export interface StablePersonalFactRow {
  category?: string;
  content?: string;
  importance?: number;
  created_at?: string;
}

const LOOKBACK_MS = 48 * 3600_000;
const RECENT_HANDOFF_MS = 2 * 3600_000;
const PROFILE_RE = /作息|睡(?:觉|下|眠)?|入睡|起床|早起|晚起|(?:[0-9零一二两三四五六七八九十][点时](?:半|[0-5]?[0-9]分?)?)\s*起(?![来一源因步哄])|(?<![想记收拿捡站爬坐抬抱提说谈对看买经受担负算掀建立])醒来|(?<![多慢快好少差近远紧松写做说看吃喝想有这那])(?:[0-9]|十[一二]?|[二两三四五六七八九])[点时](?:半|[0-5]?\d分?)?\s*睡|上班|下班|工作时间|生日|称呼|过敏|忌口|长期用药|固定安排/;
const SYNTHETIC_ROUTINE_PREFIX_RE = /^ta明确说过自己的作息[：:]\s*/i;
const GENUINE_ROUTINE_SIGNAL_RE = /(?:起床|早起|晚起|醒来|睡觉|睡下|入睡|上床|熬夜|午睡|上班|下班|上学|放学|早餐|早饭|午饭|晚饭|(?:[01]?\d|2[0-3])[:：][0-5]\d|(?:凌晨|清晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|半夜)\s*(?:[01]?\d|2[0-3]|[一二两三四五六七八九十]{1,3})[点时]|(?:十[一二]?|[二两三四五六七八九])[点时](?:半|钟|[0-5]?\d分?)?|(?:[01]?\d|2[0-3])[点时](?:半|钟|[0-5]?\d分?)?)/;
const ABOUT_USER_RE = /(?:^|[，。；：:\s（(])(?:ta|对方|用户)(?:明确说过|说过|的|自己|通常|一般|每天|平时)?/i;
const WINDOW_LANDMARK_RE = /我(?:是|叫|有|会|要|想|喜欢|不喜欢|讨厌|习惯|通常|一般|每天|每周|需要|不能|不吃|住|工作|上班|下班|睡|起床)|我们(?:说好|约好|一起|决定|聊过)|记得|答应|约定|计划|生日|作息|时间|名字|称呼|住址|工作|学校|家人|宠物|过敏|忌口|药|重要|第一次|以后|明天|下周|下个月/;
const WINDOW_RECALL_QUERY_RE = /记得|还记得|之前|以前|上次|前几天|昨天|那天|说过|提过|聊过|忘了|忘记|想起来/;
const WINDOW_RECALL_NOISE_RE = /你还记得|还记得|记不记得|记得|想不想得起|想起来|之前|以前|上次|前几天|昨天|那天|我说过|你说过|说过|提过|聊过|忘了|忘记|是不是|有没有|那个|这个|什么|事情|东西|我的|你的|我们|你们|一下|怎么|为什么|时候|了吗|吗|呢/gi;
const WINDOW_RECALL_STOP = new Set(['那个', '这个', '什么', '事情', '东西', '我的', '你的', '我们', '你们', '一下', '怎么', '时候', '说的', '已经', '还是', '是不是', '有没有', '为什么']);
interface TimelineRow {
  at: number;
  key: string;
  text: string;
  kind: 'chat' | 'activity';
}

function clean(value: unknown, max: number): string {
  return String(value || '').replace(/\p{Cc}+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function eventTime(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Date.parse(String(raw || ''));
  return Number.isFinite(n) ? n : 0;
}

function taipeiDay(timestamp: number): string {
  return new Date(timestamp + 8 * 3600_000).toISOString().slice(0, 10);
}

function taipeiTimeLabel(timestamp: number): string {
  const d = new Date(timestamp + 8 * 3600_000);
  return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

function messageLandmarkScore(message: ConversationContinuityMessage): number {
  const text = clean(message.content, 280);
  if (!text) return -100;
  let score = message.role === 'user' ? 5 : 1;
  if (WINDOW_LANDMARK_RE.test(text)) score += 9;
  if (PROFILE_RE.test(text)) score += 8;
  if (/\d{1,4}[年/-]\d{1,2}|(?:凌晨|早上|上午|中午|下午|晚上)\d{1,2}点|\d{1,2}[:：]\d{2}/.test(text)) score += 4;
  if (text.length >= 24) score += 2;
  if (/^(?:嗯+|哦+|好+|哈哈+|继续|然后呢|在吗)[！!。.]?$/.test(text)) score -= 8;
  return score;
}

function windowRecallTerms(query: string): string[] {
  const value = clean(query, 320).toLowerCase()
    .replace(WINDOW_RECALL_NOISE_RE, ' ')
    .replace(/[^\p{Script=Han}a-z0-9]+/gu, ' ');
  const terms = new Set<string>();
  for (const segment of value.split(/\s+/).filter(Boolean)) {
    if (/^[a-z0-9]+$/i.test(segment)) {
      if (segment.length >= 2) terms.add(segment);
      continue;
    }
    if (segment.length >= 2 && segment.length <= 16 && !WINDOW_RECALL_STOP.has(segment)) terms.add(segment);
    for (let index = 0; index < segment.length - 1; index++) {
      const pair = segment.slice(index, index + 2);
      if (!WINDOW_RECALL_STOP.has(pair)) terms.add(pair);
    }
  }
  return [...terms].sort((a, b) => b.length - a.length).slice(0, 16);
}

export function windowRecallQueryIsRelevant(text: string): boolean {
  const value = clean(text, 320);
  return value.length >= 4 && WINDOW_RECALL_QUERY_RE.test(value) && windowRecallTerms(value).length > 0;
}

/**
 * 用户明确追问旧事时，从同一窗口完整本机原文中找少量真正命中的片段。
 * 不做模型总结、不扫云库，普通聊天返回空；它是全窗口路标之外的细节回源。
 */
export function buildWindowRecallMatches(
  messages: ConversationContinuityMessage[],
  activeWindowIds: Iterable<string>,
  query: string,
  opts?: { maxChars?: number; maxRows?: number },
): string {
  if (!windowRecallQueryIsRelevant(query)) return '';
  const terms = windowRecallTerms(query);
  const activeIds = new Set(activeWindowIds);
  const maxChars = Math.max(450, Math.min(1100, opts?.maxChars ?? 900));
  const maxRows = Math.max(1, Math.min(4, opts?.maxRows ?? 3));
  const scored = messages
    .filter((message) => !activeIds.has(message.id) && Number.isFinite(message.timestamp) && message.timestamp > 0)
    .map((message) => {
      const content = clean(message.content, Number.MAX_SAFE_INTEGER);
      const folded = content.toLowerCase().replace(/\s+/g, '');
      const hits = terms.filter((term) => folded.includes(term));
      const score = hits.reduce((sum, term) => sum + Math.min(8, term.length), 0)
        + (message.role === 'user' ? 2 : 0);
      return { message, content, hits, score };
    })
    .filter((row) => row.content && row.hits.length && row.score >= 4)
    .sort((a, b) => b.score - a.score || b.message.timestamp - a.message.timestamp);

  const seen = new Set<string>();
  const picked = scored.filter((row) => {
    const fp = row.content.replace(/\s+/g, '').toLowerCase();
    if (seen.has(fp)) return false;
    seen.add(fp);
    return true;
  }).slice(0, maxRows);
  if (!picked.length) return '';

  const lead = '（同一聊天窗口里按这次线索找到的旧原文；日期按台北时间标出，不等于刚刚。）\n';
  // 每条只取完整句子（命中句必定整句在内）；总预算按命中排名整行取舍，排名第一的一行必定保留。
  const ranked = picked.map((row) => ({ row,
    line: `[${taipeiTimeLabel(row.message.timestamp)}] ${row.message.role === 'user' ? 'ta' : '你'}：${wholeRecallExcerpt(row.content, row.hits, 230)}` }));
  const kept = new Set(packWholeRecallLines(ranked.map((item) => item.line), maxChars, lead.length));
  const lines = ranked.filter((item) => kept.has(item.line))
    .sort((a, b) => a.row.message.timestamp - b.row.message.timestamp).map((item) => item.line);
  return lines.length ? `${lead}${lines.join('\n')}` : '';
}

/**
 * 冷启动时给同一聊天窗口的“全跨度路标”。
 * 只取48小时前的较早部分，近两天仍交给原文时间线；所有选择都是本地确定性抽取，
 * 不新增模型调用，也不会在官方暖 resume 中发出。
 */
export function buildColdWindowChronicle(
  messages: ConversationContinuityMessage[],
  activeWindowIds: Iterable<string>,
  opts?: { now?: number; maxChars?: number; maxDays?: number },
): string {
  const now = opts?.now ?? Date.now();
  const maxChars = Math.max(900, Math.min(2400, opts?.maxChars ?? 2000));
  const maxDays = Math.max(3, Math.min(8, opts?.maxDays ?? 6));
  const activeIds = new Set(activeWindowIds);
  const cutoff = now - LOOKBACK_MS;
  const older = messages
    .filter((message) => !activeIds.has(message.id)
      && Number.isFinite(message.timestamp)
      && message.timestamp > 0
      && message.timestamp < cutoff
      && clean(message.content, 20) !== '（略）')
    .sort((a, b) => a.timestamp - b.timestamp);
  if (!older.length) return '';

  const byDay = new Map<string, ConversationContinuityMessage[]>();
  for (const message of older) {
    const day = taipeiDay(message.timestamp);
    const rows = byDay.get(day) || [];
    rows.push(message);
    byDay.set(day, rows);
  }
  const days = [...byDay.keys()].sort();
  const dayScores = days.map((day, index) => ({
    day,
    index,
    score: Math.max(...(byDay.get(day) || []).map(messageLandmarkScore)),
  }));

  // 首尾保证在场；先放两个均匀分布的中段锚点，其余再按信息量补齐。
  const chosen = new Set<number>([0, days.length - 1]);
  const targetDays = Math.min(maxDays, days.length);
  const spreadSlots = Math.min(2, Math.max(0, targetDays - 2));
  for (let slot = 1; slot <= spreadSlots; slot++) {
    chosen.add(Math.round(slot * (days.length - 1) / (spreadSlots + 1)));
  }
  for (const row of [...dayScores].sort((a, b) => b.score - a.score || a.index - b.index)) {
    if (chosen.size >= targetDays) break;
    chosen.add(row.index);
  }
  for (let slot = 1; chosen.size < targetDays && slot < maxDays - 1; slot++) {
    chosen.add(Math.round(slot * (days.length - 1) / (maxDays - 1)));
  }
  for (let index = 0; chosen.size < targetDays && index < days.length; index++) chosen.add(index);

  const selected = [...chosen].sort((a, b) => a - b).map((index) => {
    const day = days[index];
    const rows = byDay.get(day) || [];
    const primary = [...rows].sort((a, b) => messageLandmarkScore(b) - messageLandmarkScore(a)
      || a.timestamp - b.timestamp)[0];
    const nearbyReply = primary?.role === 'user'
      ? rows.find((row) => row.role === 'assistant' && row.timestamp > primary.timestamp)
      : undefined;
    const parts = primary ? [`${primary.role === 'user' ? 'ta' : '你'}：${clean(primary.content, 190)}`] : [];
    if (nearbyReply) parts.push(`你：${clean(nearbyReply.content, 110)}`);
    return `[${day}] ${parts.join(' / ')}`;
  });

  const lead = `（同一聊天窗口的较早脉络：较早部分从${days[0]}到${days[days.length - 1]}，共${days.length}天、${older.length}条原文。下面是跨整个时间跨度的路标，不是完整转录，也不等于刚刚。）\n`;
  const lines: string[] = [];
  let used = lead.length;
  for (const line of selected) {
    if (used + line.length + 1 > maxChars) continue;
    lines.push(line);
    used += line.length + 1;
  }
  return lines.length ? `${lead}${lines.join('\n')}`.slice(0, maxChars) : '';
}

/**
 * 真正新建Claude会话时用的48小时原始事实线。
 * 最近两小时优先由“当前8条窗口+紧邻原文”负责；如果云端原件不在本机窗口（换设备/新浏览器），
 * 仍要接进一次性交接。按消息ID去重，避免两份材料重复，也绝不把昨天冒充成刚刚。
 */
export function buildColdDayLedger(
  messages: ConversationContinuityMessage[],
  activeWindowIds: Iterable<string>,
  events: ColdContinuityEvent[],
  opts?: { now?: number; maxChars?: number },
): string {
  const now = opts?.now ?? Date.now();
  const maxChars = Math.max(700, Math.min(2400, opts?.maxChars ?? 1900));
  const activeIds = new Set(activeWindowIds);
  const knownMessageIds = new Set(messages.map((m) => String(m.id || '')).filter(Boolean));
  const activeTimes = messages.filter((m) => activeIds.has(m.id)).map((m) => m.timestamp).filter(Number.isFinite);
  const recentBoundary = (activeTimes.length ? Math.min(...activeTimes) : now) - RECENT_HANDOFF_MS;
  const cutoff = now - LOOKBACK_MS;

  const chatRows: TimelineRow[] = messages
    .filter((m) => !activeIds.has(m.id) && m.timestamp >= cutoff && m.timestamp < recentBoundary)
    .map((m) => ({
      at: m.timestamp,
      key: `m:${m.id}`,
      text: `${m.role === 'user' ? 'ta' : '你'}：${clean(m.content, 150)}`,
      kind: 'chat' as const,
    }));

  const eventRows: TimelineRow[] = events
    .map((e, index) => {
      const at = eventTime(e.event_at);
      const ref = clean(e.source_ref, 180);
      const type = clean(e.event_type, 40) || '活动';
      const summary = clean(e.summary, 170);
      if (!summary || at < cutoff) return null;
      // 本机已有的私聊原文由上面的chatRows给出，云事件只补跨设备聊天和其它板块。
      if (type === 'chat' && ref && knownMessageIds.has(ref)) return null;
      // 非聊天活动沿用“最近两小时由当前页负责”的旧预算；只有本机缺失的云端聊天原件可以补进来。
      if (type !== 'chat' && at >= recentBoundary) return null;
      const speaker = type === 'chat' ? (e.actor_role === 'user' ? 'ta' : '你') : '';
      return {
        at,
        key: `${type}:${ref || index}`,
        text: type === 'chat' ? `${speaker}：${summary}` : `[${type}] ${summary}`,
        kind: type === 'chat' ? 'chat' as const : 'activity' as const,
      };
    })
    .filter((row): row is NonNullable<typeof row> => !!row);

  // 每个台北自然日保留最后8条聊天，再补最多8条跨板块活动；这样今天再热闹也挤不掉昨天。
  const chatByDay = new Map<string, typeof chatRows>();
  for (const row of [...chatRows, ...eventRows.filter((r) => r.kind === 'chat')]) {
    const day = taipeiDay(row.at);
    const list = chatByDay.get(day) || [];
    list.push(row);
    chatByDay.set(day, list);
  }
  const days = [...chatByDay.keys()].sort().slice(-2);
  const selected = [
    ...days.flatMap((day) => (chatByDay.get(day) || []).sort((a, b) => a.at - b.at).slice(-8)),
    ...eventRows.filter((r) => r.kind === 'activity').sort((a, b) => b.at - a.at).slice(0, 8),
  ].sort((a, b) => a.at - b.at);

  const seen = new Set<string>();
  const rows = selected.filter((row) => {
    const fp = clean(row.text, 220).toLowerCase();
    if (!fp || seen.has(fp)) return false;
    seen.add(fp);
    return true;
  });
  if (!rows.length) return '';

  const lead = '（过去48小时的共同时间线：这些都按标出的时间发生，不等于刚刚；这是换血/新窗口的一次性交接，接住前一天即可，不必逐条复述。）\n';
  const lines: string[] = [];
  let used = lead.length;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    const line = `[${taipeiTimeLabel(row.at)}] ${row.text}`;
    if (used + line.length + 1 > maxChars) continue;
    lines.unshift(line);
    used += line.length + 1;
  }
  return lines.length ? `${lead}${lines.join('\n')}`.slice(0, maxChars) : '';
}

/** 只挑对方明确、长期稳定的个人资料；不让普通记忆和作息争同一组六个位置。 */
export function buildStablePersonalFacts(
  rows: StablePersonalFactRow[],
  userName = '',
  maxChars = 850,
): string {
  const name = clean(userName, 40);
  const nameRe = name ? new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) : null;
  const picked = rows
    .filter((row) => {
      const content = clean(row.content, Number.MAX_SAFE_INTEGER);
      if (!content) return false;
      if (SYNTHETIC_ROUTINE_PREFIX_RE.test(content)) {
        const body = content.replace(SYNTHETIC_ROUTINE_PREFIX_RE, '').trim();
        return !!body && GENUINE_ROUTINE_SIGNAL_RE.test(body);
      }
      if (!PROFILE_RE.test(content)) return false;
      return ABOUT_USER_RE.test(content) || !!nameRe?.test(content);
    })
    .sort((a, b) => Number(b.importance || 0) - Number(a.importance || 0)
      || Date.parse(String(b.created_at || '')) - Date.parse(String(a.created_at || '')))
    .slice(0, 6);
  if (!picked.length) return '';
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const row of picked) {
    const content = clean(row.content, Number.MAX_SAFE_INTEGER);
    const fp = content.replace(/\s+/g, '').toLowerCase();
    if (!content || seen.has(fp)) continue;
    seen.add(fp);
    lines.push(`- ${content}`);
  }
  const lead = '（对方明确说过、较稳定的个人资料：这是事实备忘，不是性格或角色指令；若对方后来更新，以新说法为准。）\n';
  // 整条装入、放不下的低排名整条舍弃；不在半条处截断。
  return `${lead}${packWholeRecallLines(lines, Math.max(400, Math.min(1000, maxChars)), lead.length).join('\n')}`;
}

/** 只有明确在问稳定个人资料时才补这张小卡，普通聊天零查询、零注入。 */
export function stableProfileQueryIsRelevant(text: string): boolean {
  const value = clean(text, 300);
  if (!value || !PROFILE_RE.test(value)) return false;
  return /我|我的|自己|平时|一般|通常|每天|几点|什么时候|你记得|还记得|说过|忘了|忘记/.test(value);
}
