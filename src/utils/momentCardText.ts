// 二二〇〇批·聊天时刻卡片：正文清洗与排版的纯函数层（零DOM，契约测试直测）。
// 卡片正文必须与气泡显示同一条清洗管线：协议行([记住:…]/[牵挂:…])、混在正文里的心声协议、工具标记
// 一律不混入正文；消息已经独立保存的 thinking/心声由 buildMomentCardText 分区附上。画布在 momentCard.ts，
// 本文件被 ChatWindow 静态引用做"这条有没有可入卡正文"的预判，保持零依赖零重量。
import { cleanThinkingDisplay, stripDisplayProtocols } from './stripDisplay.ts';
import { parseQuotedMessage } from './quotedMessage.ts';
import { bjDayCountFrom } from './bjTime.ts';

/** 与 SpacePage.getAnniversaryDays 同一起点（2026-01-01=第1天）；页脚「在一起第N天」用。 */
export function anniversaryDayNumber(now = Date.now()): number {
  return bjDayCountFrom(2026, 0, 1, now); // 二九三〇批：北京台历数天
}

/** 卡片输入只需要消息的这几个字段（Message 的子集，测试不用造全量消息）。 */
export interface MomentCardMessage {
  role?: string;
  content?: string;
  receipts?: string[];
  thinking?: string;
  innerVoice?: string;
}

/** 存卡时由用户逐项决定要不要带上隐藏层；未传保持旧行为（都保留）。 */
export interface MomentCardContentOptions {
  includeThinking?: boolean;
  includeInnerVoice?: boolean;
}

// 与 MessageBubble.stripInner 同口径：兜底剥掉漏进正文的心声/心理行（含全角括号形态）。
const INNER_BRACKET_RE = /[[【(（［]\s*(?:心声|心理旁白|心理活动|心理|内心活动|内心|心里话|没说出口的话)\s*[:：][^\]】)）］\n]*[\]】)）］]/g;
const INNER_LINE_RE = /^[ \t]*(?:心声|心理旁白|心理活动|心理|内心活动|内心|心里话|没说出口的话)\s*[:：].*$/gm;

/**
 * 把一条消息清洗成可入卡的正文。空串=这条没有可见正文（纯动作小注/纯协议），调用方别开卡。
 * 用户消息剥引用块只留自己说的话；角色消息剥协议+心声+落在开头的动作小注（按 receipts 精确认）。
 */
export function buildCardText(message: MomentCardMessage): string {
  const isUser = message.role === 'user';
  let text = String(message.content || '');
  if (isUser) {
    const quoted = parseQuotedMessage(text);
    if (quoted) text = quoted.body;
  } else {
    // 顺序与 MessageBubble 一致：先在**原文**上剥动作小注（全角括号还没被NFKC动过），
    // 再走 stripDisplayProtocols。小注只按本条消息落账的 receipts 精确认，不搬白名单正则
    // ——一六二批起所有新消息都带 receipts，旧消息小注留在卡里也只是多行括号话，无害。
    const t = text.trim();
    const caption = /^（([^（）]{2,120})）\s*/.exec(t);
    const receipts = message.receipts || [];
    if (caption && receipts.length && (receipts.includes(caption[1]) || receipts.some((r) => caption[1].startsWith(r)))) {
      text = t.slice(caption[0].length);
    }
    text = stripDisplayProtocols(text);
  }
  return text
    .replace(INNER_BRACKET_RE, '')
    .replace(INNER_LINE_RE, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * 卡片的完整可见文字：聊天正文沿用原清洗管线，另把提供方 thinking 与已解析心声分区附上。
 * 两个字段只取消息里真实保存的内容，不从正文猜、不补写；因此纯 thinking/心声消息也可以入卡。
 */
export function momentCardHasThinking(message: MomentCardMessage): boolean {
  return !!cleanThinkingDisplay(String(message.thinking || '')).trim();
}

export function momentCardHasInnerVoice(message: MomentCardMessage): boolean {
  return !!String(message.innerVoice || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function buildMomentCardText(message: MomentCardMessage, options: MomentCardContentOptions = {}): string {
  const body = buildCardText(message);
  const thinking = options.includeThinking === false ? '' : cleanThinkingDisplay(String(message.thinking || '')).trim();
  const innerVoice = options.includeInnerVoice === false ? '' : String(message.innerVoice || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return [
    body,
    thinking ? `【thinking】\n${thinking}` : '',
    innerVoice ? `【心声】\n${innerVoice}` : '',
  ].filter(Boolean).join('\n\n');
}

// ── 二四四〇批·对话卡：两句连成一张卡的纯函数层 ─────────────────────────────
// 一问一答往往比单句更值得留（你说的+TA接的），弹窗里勾「带上上一句」即成对话卡。
// 这里只做数据成型：正文清洗复用 buildCardText，独立 thinking/心声照实附上，画布分段排版在 momentCard.ts。

export interface DuoSpeaker {
  message: MomentCardMessage;
  name: string;
  accent: string;
}

export interface CardSegment { name: string; accent: string; text: string }

/**
 * 二五五〇批·多选合卡的通用成段：按给定顺序清洗每句（正文、thinking、心声同一条管线），
 * 没正文的丢掉；剩不足两段=不成卡回 null。对话卡（两句）是它的特例。
 */
export function buildGroupCardSegments(list: DuoSpeaker[], options: MomentCardContentOptions = {}): CardSegment[] | null {
  const segs: CardSegment[] = [];
  for (const s of Array.isArray(list) ? list : []) {
    const text = buildMomentCardText(s.message, options);
    if (text) segs.push({ name: s.name, accent: s.accent, text });
  }
  return segs.length >= 2 ? segs : null;
}

/**
 * 上一句+这一句 → 按时间顺序的两段（上一句在前）。任一句清洗后没有正文=不成对话卡，回 null
 * （调用方收起开关或只画单句卡）。
 */
export function buildDuoCardSegments(prev: DuoSpeaker, target: DuoSpeaker, options: MomentCardContentOptions = {}): CardSegment[] | null {
  // 两句输入下与"任一边空=null"逐字等价：空的那句被丢掉后只剩1段<2。
  return buildGroupCardSegments([prev, target], options);
}

/** 多人/多句标题：名字按出现序去重，「我 × name」；超过3个只列前3加「等」。 */
export function groupCardTitle(names: string[]): string {
  const uniq: string[] = [];
  for (const n of Array.isArray(names) ? names : []) {
    const v = String(n || '').trim();
    if (v && !uniq.includes(v)) uniq.push(v);
  }
  if (!uniq.length) return '';
  return uniq.length <= 3 ? uniq.join(' × ') : `${uniq.slice(0, 3).join(' × ')} 等`;
}

/** 对话卡头部标题：「我 × name」；同名（自己接自己的话）只出一次名字。 */
export function duoCardTitle(prevName: string, targetName: string): string {
  return groupCardTitle([prevName, targetName]);
}

export interface CardLine { text: string; paraStart: boolean }

// 这些收尾标点不做行首（悬挂进上一行，允许轻微越界）——中文排版的最低体面。
const NO_LINE_START = '。，、！？；：…”’」』）)]〉》%~—';

/**
 * CJK友好的画布换行：measure 由调用方给（画布 ctx.measureText 或测试替身）。
 * 中文逐字可断；拉丁词/数字尽量整词；收尾标点不落行首。maxLines 截断时末行加「……」。
 */
export function wrapCardLines(
  measure: (text: string) => number,
  text: string,
  maxWidth: number,
  maxLines = 30,
): { lines: CardLine[]; truncated: boolean } {
  const lines: CardLine[] = [];
  let truncated = false;
  // 段距只来自真正的空行；普通换行只是换行。空行连排也只记一次段距。
  let gapPending = false;
  outer: for (const para of String(text || '').split('\n')) {
    const clean = para.replace(/\s+$/g, '');
    if (!clean.trim()) { gapPending = lines.length > 0; continue; }
    let firstOfSourceLine = true;
    // 先切成"不可再分的小簇"：一个CJK字符一簇；连续拉丁字母/数字(含内部'-)一簇；空格保留在前簇尾。
    const clusters = clean.match(/[A-Za-z0-9_'-]+ ?|[^A-Za-z0-9_'-]/g) || [];
    let line = '';
    const push = (t: string) => {
      if (lines.length >= maxLines) { truncated = true; return false; }
      lines.push({ text: t, paraStart: firstOfSourceLine && gapPending });
      if (firstOfSourceLine) { firstOfSourceLine = false; gapPending = false; }
      return true;
    };
    for (const cluster of clusters) {
      const candidate = line + cluster;
      if (measure(candidate) <= maxWidth || !line) {
        line = candidate;
        continue;
      }
      // cluster 放不下：收尾标点簇悬挂进当前行（不落行首），其余开新行。
      if (cluster.length === 1 && NO_LINE_START.includes(cluster)) {
        line = candidate;
        continue;
      }
      if (!push(line)) break outer;
      line = cluster.trimStart();
    }
    if (line.trim() && !push(line)) break outer;
  }
  if (truncated && lines.length) {
    const last = lines[lines.length - 1];
    last.text = `${last.text.replace(/[。，、…\s]+$/, '')}……`;
  }
  return { lines, truncated };
}
