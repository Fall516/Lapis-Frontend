// 一〇一六批·角色主动查记忆（第 2 批）：纯解析/拼装，不碰网络，方便单测。
// 协议：[查记忆:关键词] 可带修饰符 |最近 |最早 |2026-03-05 |读原话=记忆编号；也认 翻记忆/找记忆。
// 系统只负责把找到的材料递回角色（envText），答复仍由角色自己写；每条用户消息最多续写两次。
import { wholeRecallExcerpt } from './wholeRecallUnits.ts';

export const MEMORY_LOOKUP_LABELS = '查记忆|翻记忆|找记忆';
export const MEMORY_LOOKUP_REQUEST_PREFIX = 'memory-lookup:';
export const MEMORY_LOOKUP_MAX_DEPTH = 2;
export const MEMORY_LOOKUP_MATERIAL_MAX_CHARS = 2400;

export type MemoryLookupMode = 'keyword' | 'recent' | 'earliest' | 'date' | 'source';
export interface MemoryLookupDirective {
  raw: string;
  mode: MemoryLookupMode;
  keyword: string;
  date?: string; // YYYY-MM-DD
  sourceId?: string; // 读原话=编号（companion_memory 数字 id 或 v2 uuid）
  label: string; // 给小注/痕迹用的短标签
}
export interface MemoryLookupResult {
  lines: string[];
  ids: string[];
  failed?: boolean;
  partial?: boolean; // 某一只读来源失败，仍交付其它来源的真实材料。
}

function normalize(text: string): string {
  try { return String(text || '').normalize('NFKC'); } catch { return String(text || ''); }
}

const DATE_RE = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/;
function asIsoDate(part: string): string | null {
  const m = DATE_RE.exec(part);
  if (!m) return null;
  const month = Number(m[2]), day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${m[1]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** 解析协议载荷（冒号后的部分）。无法解析时返回 null，调用方只剥不执行。 */
export function parseMemoryLookupDirective(payload: string): MemoryLookupDirective | null {
  const raw = normalize(payload).trim();
  if (!raw) return null;
  const parts = raw.split(/[|;；]/).map((s) => s.trim()).filter(Boolean);
  let mode: MemoryLookupMode = 'keyword';
  let date: string | undefined;
  let sourceId: string | undefined;
  const keywords: string[] = [];
  for (const part of parts) {
    if (/^(?:读原话|原话|读原文|原文)\s*[=＝:：]?\s*$/.test(part)) return null; // 写了“读原话”却没给编号：只剥不执行
    const source = /^(?:读原话|原话|读原文|原文)\s*[=＝:：]\s*(.+)$/.exec(part);
    const iso = asIsoDate(part);
    if (source) { mode = 'source'; sourceId = source[1].trim().replace(/^#/, ''); continue; }
    if (/^(最近|最新|近期)$/.test(part)) { mode = mode === 'source' ? mode : 'recent'; continue; }
    if (/^(最早|最初|最开始)$/.test(part)) { mode = mode === 'source' ? mode : 'earliest'; continue; }
    if (iso) { if (mode !== 'source') mode = 'date'; date = iso; continue; }
    keywords.push(part);
  }
  const keyword = keywords.join(' ').trim().slice(0, 60);
  if (mode === 'keyword' && !keyword) return null;
  if (mode === 'source' && !sourceId) return null;
  const label = mode === 'source' ? `原话#${sourceId}` : mode === 'date' ? `${date}${keyword ? ' ' + keyword : ''}`
    : mode === 'recent' ? `最近${keyword ? ' ' + keyword : ''}` : mode === 'earliest' ? `最早${keyword ? ' ' + keyword : ''}` : keyword;
  return { raw: raw.slice(0, 120), mode, keyword, date, sourceId, label: label.slice(0, 24) };
}

/** 续写轮 requestId 形如 memory-lookup:<深度>:<源>；普通消息深度为 0。 */
export function memoryLookupDepth(requestId: unknown): number {
  const m = /^memory-lookup:(\d+):/.exec(String(requestId || ''));
  return m ? Math.max(0, Number(m[1]) || 0) : 0;
}
export function memoryLookupRoot(requestId: unknown): string {
  const text = String(requestId || '');
  const m = /^memory-lookup:\d+:(.+)$/.exec(text);
  return (m ? m[1] : text).replace(/[^A-Za-z0-9:_\-.]/g, '_').slice(0, 80);
}

export function clipMemoryLookupText(text: unknown, max: number): string {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

/** 原话保留结构化来源边界；有查询却无字面命中时无法定位答案，完整交付。
 * 只有明确不带查询词的原话回读，才允许从开头选完整单元。 */
export function memoryLookupWholeExcerpt(text: unknown, keyword: string, max: number): string {
  const query = String(keyword || '').trim();
  return wholeRecallExcerpt(String(text ?? '').trim(), query.split(/\s+/), max, { noHit: query ? 'whole' : 'lead' });
}

/** 把找回的材料拼成只给角色看的环境说明；整段不超过 2400 字（按行裁，不截断单条正文中段；排名第一的一条总是整条保留）。 */
export function formatMemoryLookupEnvText(directive: MemoryLookupDirective, result: MemoryLookupResult, draft: string, depth: number): string {
  const lines: string[] = [];
  let used = 0;
  for (const line of result.lines) {
    if (lines.length && used + line.length + 1 > MEMORY_LOOKUP_MATERIAL_MAX_CHARS) { lines.push('- （还有更多，这里先略去）'); break; }
    lines.push(line); used += line.length + 1;
  }
  const found = lines.length > 0;
  const body = found ? [lines.join('\n'), result.partial ? '（查询未完整：部分记忆来源暂时不可用，以上只是已找回的材料，不能据此否定其它记录。）' : ''].filter(Boolean).join('\n')
    : result.failed ? '（这次记忆库没能查到——不是没有记录，是查询暂时失败）' : '（没有找到相关的记忆）';
  const next = depth < MEMORY_LOOKUP_MAX_DEPTH
    ? '如果需要某条的原话，可以再写一行 [查记忆:读原话=记忆编号]；本轮最多再查一次。'
    : '这是本轮最后一次查记忆，不能再查了。';
  const draftText = draft.trim() ? `你刚才写到一半的话（可沿用可改）：${clipMemoryLookupText(draft, 400)}\n` : '';
  const honesty = found ? '找回的内容若和此刻不符，以此刻为准。' : '没找到就如实说不太确定，不要编造细节。';
  return `（你刚才在回复里写了[查记忆:${directive.raw}]，这是从你自己的记忆库找回的：\n${body}\n${next}\n${draftText}现在直接回答ta，不要提"查了记忆库"这个动作；${honesty}）`;
}
