import { ASK_FACT_BLOCK_MARK } from './escortMarks.ts';

export interface ConversationContinuityMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

export interface ColdContinuationBlock {
  label: string;
  text: string;
}

export const RECENT_CONTINUITY_MAX_CHARS = 2300;
export const COLD_CONTINUATION_MAX_CHARS = 7600;
// 7600 是旧客户端/桥接仍能接受的绝对上限；新包默认收敛到约 5.6k，
// 给冷首句保留全部类别，但不让一块长原文把后面的共同时间线和关系证据挤掉。
export const COLD_CONTINUATION_TARGET_CHARS = 5600;

const MAX_PRE_WINDOW_MESSAGES = 12;
const MAX_CONTIGUOUS_GAP_MS = 2 * 3600 * 1000;
const MAX_LOOKBACK_MS = 12 * 3600 * 1000;

function cleanText(value: unknown, max = 240): string {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function taipeiTimeLabel(timestamp: number): string {
  const d = new Date(timestamp + 8 * 3600 * 1000);
  return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

/**
 * Claude 官方桥接真正重开 session 时使用的“最近原文前一小段”。
 *
 * 正常 resume 不会把它送进模型，所以日常零 token；这里也故意只取紧邻当前窗口、
 * 时间上连续的原文，不用旧长期记忆冒充“刚刚”，更不把整段聊天重新灌进去。
 */
export function buildRecentConversationContinuity(
  messages: ConversationContinuityMessage[],
  activeWindowIds: Iterable<string>,
  opts?: { now?: number; maxChars?: number },
): string {
  const now = opts?.now ?? Date.now();
  const maxChars = Math.max(600, Math.min(RECENT_CONTINUITY_MAX_CHARS, opts?.maxChars ?? RECENT_CONTINUITY_MAX_CHARS));
  const activeIds = new Set(activeWindowIds);
  const seen = new Set<string>();
  const rows = messages
    .map((message, index) => ({ ...message, index, content: cleanText(message.content) }))
    .filter((message) => {
      if (!message.id || seen.has(message.id) || !message.content) return false;
      if (message.role !== 'user' && message.role !== 'assistant') return false;
      if (!Number.isFinite(message.timestamp) || message.timestamp <= 0 || message.timestamp > now + 5 * 60000) return false;
      seen.add(message.id);
      return true;
    })
    .sort((a, b) => a.timestamp - b.timestamp || a.index - b.index);

  const activeRows = rows.filter((message) => activeIds.has(message.id));
  const effectiveActive = activeRows.length ? activeRows : rows.slice(-1);
  const firstActive = effectiveActive[0];
  const lastActive = effectiveActive[effectiveActive.length - 1];
  const nowText = taipeiTimeLabel(now);

  if (!firstActive || !lastActive) {
    return `（最近时间对账：台北当前时间是${nowText}。这次本机没有可交接的近期原文；较早记忆仍只是较早背景。）`.slice(0, maxChars);
  }

  const firstActiveIndex = rows.findIndex((message) => message.id === firstActive.id);
  const before = firstActiveIndex > 0 ? rows.slice(0, firstActiveIndex) : [];
  const picked: typeof rows = [];
  let nextTimestamp = firstActive.timestamp;
  for (let i = before.length - 1; i >= 0 && picked.length < MAX_PRE_WINDOW_MESSAGES; i--) {
    const row = before[i];
    const adjacentGap = nextTimestamp - row.timestamp;
    if (adjacentGap < 0) continue;
    if (adjacentGap > MAX_CONTIGUOUS_GAP_MS || lastActive.timestamp - row.timestamp > MAX_LOOKBACK_MS) break;
    picked.unshift(row);
    nextTimestamp = row.timestamp;
  }

  const windowRange = firstActive.timestamp === lastActive.timestamp
    ? taipeiTimeLabel(lastActive.timestamp)
    : `${taipeiTimeLabel(firstActive.timestamp)}至${taipeiTimeLabel(lastActive.timestamp)}`;
  const intro = `（最近时间对账：台北当前时间是${nowText}；本次请求已经带着${windowRange}的最近原文，共${effectiveActive.length}条。`;
  if (!picked.length) {
    return `${intro}这里没有再补更早片段，几小时前或更早的长期记忆只是背景。）`.slice(0, maxChars);
  }

  const tail = '这些片段只补先后顺序，不要求复述；较早长期记忆处在它们之前。）';
  const lead = `${intro}下面是紧挨在这批原文之前的连续片段，“ta”是对方、“你”是你：\n`;
  const budget = Math.max(0, maxChars - lead.length - tail.length - 1);
  const lines: string[] = [];
  let used = 0;
  for (let i = picked.length - 1; i >= 0; i--) {
    const row = picked[i];
    const line = `[${taipeiTimeLabel(row.timestamp)}] ${row.role === 'user' ? 'ta' : '你'}：${cleanText(row.content, 180)}`;
    const cost = line.length + (lines.length ? 1 : 0);
    if (used + cost > budget) {
      if (!lines.length && budget > 0) lines.unshift(line.slice(0, budget));
      break;
    }
    lines.unshift(line);
    used += cost;
  }
  return `${lead}${lines.join('\n')}\n${tail}`.slice(0, maxChars);
}

/**
 * 桥接端会在 8000 字符处设最后一道闸。前端先把 JSON 完整压在 7600 内，
 * 防止简单 slice 把 JSON 截断后退化成一坨残缺文本。
 */
export function packColdContinuationBlocks(
  blocks: Array<ColdContinuationBlock | null | undefined>,
  maxChars = COLD_CONTINUATION_TARGET_CHARS,
): string {
  const hardMax = Math.max(400, Math.min(COLD_CONTINUATION_MAX_CHARS, maxChars));
  const seenLines = new Set<string>();

  // 不做语义删改，只移除跨块完全相同的长行。标题和短行保留，避免把
  // “同一事实”的不同时间/说话人标记误当成重复；这一步不会调用模型。
  const canonicalLine = (value: string): string => value
    .replace(/\s+/g, '')
    .replace(/^\[[^\]]+\]/, '')
    .toLowerCase();
  const dedupeLines = (value: string): string => value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      const key = canonicalLine(line);
      if (key.length < 24 || seenLines.has(key)) return key.length < 24;
      seenLines.add(key);
      return true;
    })
    .join('\n');

  // 对带时间列表保留开头说明和最新尾部；单段文本直接截断，避免在原件中
  // 插入解释性文字。预算是字符预算，约等于中文 token 预算，保守不影响质量。
  const trimEdges = (value: string, limit: number): string => {
    if (value.length <= limit) return value;
    if (!value.includes('\n')) return value.slice(0, limit);
    const marker = '\n…（中间段落已按原件顺序省略）…\n';
    const usable = Math.max(0, limit - marker.length);
    const head = Math.max(80, Math.floor(usable * 0.36));
    const tail = Math.max(0, usable - head);
    return `${value.slice(0, head)}${marker}${value.slice(-tail)}`.slice(0, limit);
  };

  // 先给每个类别一个有界份额，再按原来的块顺序保留优先级。这样“最近原文”
  // 仍在最前，但稳定资料、统一交接、人格证据和相处体感不会因为前一块过长而全丢。
  // B19·D-1 #2：心绪自评有专属 160 份额（原走 index 兜底 260，且排最后必掉）。
  const budgetFor = (label: string, index: number): number => {
    const lower = label.toLowerCase();
    if (/刚刚|最近原文|时间.*衔接/.test(lower)) return 1500;
    if (/刚结束窗口|交接摘要/.test(lower)) return 1200;
    if (/稳定.*资料|个人资料/.test(lower)) return 520;
    if (/48小时|共同时间线/.test(lower)) return 1000;
    if (/较早脉络|聊天窗口/.test(lower)) return 450;
    if (/较早剧情|剧情原件/.test(lower)) return 1600;
    if (/统一记忆|连续性交接/.test(lower)) return 650;
    if (/传承存档|传承/.test(lower)) return 360;
    if (/代表片段|真实留下|原件/.test(lower)) return 400;
    if (/人格匣子/.test(lower)) return 280;
    if (/心绪自评|心绪/.test(lower)) return 160;
    if (/相处体感|体感/.test(lower)) return 180;
    return [1500, 800, 1000, 700, 600, 450, 400, 300, 220][index] || 260;
  };

  // B19·D-1 #2：“必保小块”先占位——心绪自评 160 + 相处体感 180 + 统一记忆接力 650，合计不到 1000 字，
  // 却是新窗口第一句的温度来源；原先它们排在最后，前 9 块份额和 6360 > 5600，满载时必掉。
  // 这里只改“谁先占预算”，输出仍按原块顺序排列（最近原文依旧在最前），去重也仍按原顺序做。
  // 只认冷首包这三块的精确标签；轮换合并里的“原请求已有的连续性交接”等不在此列，保持原先按顺序装填。
  const isWarmthReserved = (label: string): boolean => /心绪自评|相处体感|统一记忆给你的连续性交接/.test(label);

  const prepared: Array<{ label: string; text: string } | null> = [];
  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index];
    const label = cleanText(block?.label, 80);
    const sourceText = String(block?.text || '').trim();
    if (!label || !sourceText) { prepared.push(null); continue; }
    const fullText = trimEdges(dedupeLines(sourceText), budgetFor(label, index));
    prepared.push(fullText ? { label, text: fullText } : null);
  }

  const slots: Array<ColdContinuationBlock | null> = prepared.map(() => null);
  const jsonOfSlots = (): string => JSON.stringify({ v: 2, blocks: slots.filter(Boolean) });
  const place = (index: number): void => {
    const full = prepared[index];
    if (!full) return;
    const { label, text: fullText } = full;
    slots[index] = full;
    if (jsonOfSlots().length <= hardMax) return;

    let low = 0;
    let high = fullText.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      slots[index] = { label, text: fullText.slice(0, mid) };
      if (jsonOfSlots().length <= hardMax) low = mid;
      else high = mid - 1;
    }
    slots[index] = low >= 80 ? { label, text: fullText.slice(0, low) } : null;
  };

  const order = prepared.map((_, index) => index);
  for (const index of order) if (prepared[index] && isWarmthReserved(prepared[index]!.label)) place(index);
  for (const index of order) if (prepared[index] && !isWarmthReserved(prepared[index]!.label)) place(index);
  const kept = slots.filter((slot): slot is ColdContinuationBlock => !!slot);
  return kept.length ? JSON.stringify({ v: 2, blocks: kept }) : '';
}

export function buildTimeGapLine(timestamps: number[], now = Date.now()): string {
  const sorted = timestamps
    .filter((timestamp) => Number.isFinite(timestamp) && timestamp > 0 && timestamp <= now + 5 * 60000)
    .sort((a, b) => a - b);
  if (!sorted.length) return '';

  // 正常发送时最后一条就是刚落入本地的本轮用户消息，只刨掉这一条。
  // 旧实现会刨掉最近20秒内的所有消息，导致快速连聊时反复拿数小时前的旧句子计算间隔。
  const latest = sorted[sorted.length - 1];
  const prior = now - latest <= 20000 ? sorted[sorted.length - 2] : latest;
  if (!prior) return '';
  const gap = now - prior;
  if (gap < 12 * 3600 * 1000) return '';
  const hours = Math.floor(gap / 3600000);
  const label = hours < 48 ? `${hours}小时` : `${Math.floor(hours / 24)}天`;
  // 二八四〇批：标记行让 chat-compact 短承接轮护送本块——隔夜回来的第一句恰恰常是「早」「在吗」
  // 这类短句，被剥=TA不知道隔了一夜，接着昨晚的语境说话。见 escortMarks.ts。
  return `${ASK_FACT_BLOCK_MARK}（时间对一下：上面最后那几句话是${label}前说的，中间一直没人说话——当时聊的事（吃饭、在做的事之类）都是${label}前的了，现在这句是隔了${label}之后新说的。）`;
}
