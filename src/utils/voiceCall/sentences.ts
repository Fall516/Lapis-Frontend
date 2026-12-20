// 1106·实时语音通话 · 字幕/朗读切句（主控设计审查 P2-G）
//
// 与流式气泡同一套清洗：stripDisplayProtocols（协议/工具标记隐藏）→ 舞台提示（（笑））整行不念 →
// 按句末标点切；未闭合的 `[` 等 `]` 到达再切，半截协议永远不会被念出来。
// 已念句的账按归一化文本记（不按下标）：终态文本与流式文本不同也不会重复念。

import { stripDisplayProtocols } from '../stripDisplay.ts';
import { unwrapStageDirection } from '../splitBubbles.ts';

const SENTENCE_END = /[。！？!?；;…]+["”』」)）]?|\n+/g;
const MIN_FRAGMENT = 4;
const SOFT_CLAUSE_MIN_LEFT = 14;
const SOFT_CLAUSE_MIN_TAIL = 6;
const HAN_CHAR = /[\u4e00-\u9fff]/;

function spokenWordLength(text: string): number {
  const cleaned = cleanForSpeech(
    text
      .replace(/\[[^\]]*(?:\]|$)/g, '')
      .replace(/［[^］]*(?:］|$)/g, '')
      .replace(/【[^】]*(?:】|$)/g, '')
      .replace(/```[\s\S]*$/g, ''),
  );
  return cleaned.replace(/[^\p{Script=Han}\p{L}\p{N}]/gu, '').length;
}

/** 扫描处于所有括号、围栏代码块与 URL 之外的软停顿切点（逗号/顿号/中文词间空格）。
 * 绝不在 (...)、（...）、[...]、［...］、【...】、```...``` 或 URL 内部切分，
 * 防止舞台提示或隐藏协议被截断后漏出到语音朗读。 */
function findOutsideSoftBreak(cursor: string): number {
  let square = 0;
  let lenticular = 0;
  let paren = 0;
  let inFence = false;
  for (let i = 0; i < cursor.length; i += 1) {
    if (cursor.startsWith('```', i)) {
      inFence = !inFence;
      i += 2;
      continue;
    }
    if (inFence) continue;
    const ch = cursor[i];
    if (ch === '[' || ch === '［') { square += 1; continue; }
    if (ch === ']' || ch === '］') { square = Math.max(0, square - 1); continue; }
    if (ch === '【') { lenticular += 1; continue; }
    if (ch === '】') { lenticular = Math.max(0, lenticular - 1); continue; }
    if (ch === '(' || ch === '（') { paren += 1; continue; }
    if (ch === ')' || ch === '）') { paren = Math.max(0, paren - 1); continue; }
    if (square > 0 || lenticular > 0 || paren > 0) continue;
    if ((ch === 'h' || ch === 'H') && /^https?:\/\/\S+/i.test(cursor.slice(i))) {
      const m = /^https?:\/\/\S+/i.exec(cursor.slice(i));
      if (m) { i += m[0].length - 1; continue; }
    }
    let splitAt = -1;
    if (ch === '，' || ch === ',' || ch === '、') {
      splitAt = i + 1;
    } else if (ch === ' ' || ch === '\t') {
      let end = i + 1;
      while (end < cursor.length && (cursor[end] === ' ' || cursor[end] === '\t')) end += 1;
      if (i > 0 && end < cursor.length && HAN_CHAR.test(cursor[i - 1]) && HAN_CHAR.test(cursor[end])) {
        splitAt = end;
      }
      i = end - 1;
    }
    if (splitAt > 0) {
      const left = cursor.slice(0, splitAt);
      const right = cursor.slice(splitAt);
      if (spokenWordLength(left) >= SOFT_CLAUSE_MIN_LEFT && spokenWordLength(right) >= SOFT_CLAUSE_MIN_TAIL) {
        return splitAt;
      }
    }
  }
  return -1;
}

/** 对没有句末标点的长口语段（如角色习惯用空格或逗号连说多句）做确定性单调前缀切分：
 * 只有左段 ≥14 实读字且其后已有 ≥6 实读字、且切点不在任何括号/协议/代码块/URL 内部时才切出左段，
 * 因此流式与终态切点完全一致、绝不重复朗读、绝不把舞台提示或隐藏协议切碎读出声。 */
function splitLongClauses(raw: string): { emitted: string[]; tail: string } {
  const trimmed = raw.trim();
  if (!trimmed || unwrapStageDirection(trimmed) != null) return { emitted: [], tail: raw };
  const emitted: string[] = [];
  let cursor = raw;
  while (spokenWordLength(cursor) >= SOFT_CLAUSE_MIN_LEFT + SOFT_CLAUSE_MIN_TAIL) {
    const splitAt = findOutsideSoftBreak(cursor);
    if (splitAt < 0) break;
    emitted.push(cursor.slice(0, splitAt));
    cursor = cursor.slice(splitAt);
  }
  return { emitted, tail: cursor };
}

export function cleanForSpeech(raw: string): string {
  const stripped = stripDisplayProtocols(String(raw || ''));
  return stripped
    .split('\n')
    .filter((line) => unwrapStageDirection(line) == null) // （动作/神态）这类舞台提示只看不念
    .join('\n')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_#>`~]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** 最后一个未闭合 `[` 的位置（没有则 -1）：它之后的文字先别切，等 `]` 到达。 */
export function unclosedProtocolStart(text: string): number {
  const open = text.lastIndexOf('[');
  if (open < 0) return -1;
  return text.indexOf(']', open) >= 0 ? -1 : open;
}

/**
 * 从流式缓冲里取出完整句子。final=false 时把最后一个没有句末标点的片段留在 rest；
 * 短于 MIN_FRAGMENT 的句子并入下一句（避免「嗯。」「好。」单独一句一次合成）。
 */
export function takeSentences(buffer: string, final: boolean): { sentences: string[]; rest: string } {
  let text = String(buffer || '');
  let held = '';
  const open = unclosedProtocolStart(text);
  if (open >= 0 && !final) { held = text.slice(open); text = text.slice(0, open); }
  const pieces: string[] = [];
  let last = 0;
  SENTENCE_END.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SENTENCE_END.exec(text))) {
    const chunk = text.slice(last, match.index + match[0].length);
    const soft = splitLongClauses(chunk);
    pieces.push(...soft.emitted, soft.tail);
    last = match.index + match[0].length;
  }
  let rest = text.slice(last);
  if (rest) {
    const softRest = splitLongClauses(rest);
    if (softRest.emitted.length) {
      pieces.push(...softRest.emitted);
      rest = softRest.tail;
    }
  }
  if (final && rest.trim()) { pieces.push(rest); rest = ''; }
  const sentences: string[] = [];
  let carry = '';
  for (const piece of pieces) {
    const cleaned = cleanForSpeech(piece);
    if (!cleaned) continue;
    carry = carry ? `${carry}${cleaned}` : cleaned;
    if (carry.replace(/[^\p{Script=Han}\p{L}\p{N}]/gu, '').length >= MIN_FRAGMENT) { sentences.push(carry); carry = ''; }
  }
  if (carry) {
    if (final) sentences.push(carry);
    else rest = carry + rest;
  }
  return { sentences, rest: rest + held };
}

export function normalizeSpoken(text: string): string {
  return String(text || '').toLowerCase().replace(/[^\p{Script=Han}\p{L}\p{N}]+/gu, '');
}

/** 已念句账本：同一归一化文本只念一次（流式与终态文本对账用）。 */
export function createSpokenLedger() {
  const spoken = new Set<string>();
  return {
    claim(text: string): boolean {
      const key = normalizeSpoken(text);
      if (!key || spoken.has(key)) return false;
      spoken.add(key);
      return true;
    },
    has(text: string): boolean { return spoken.has(normalizeSpoken(text)); },
    size(): number { return spoken.size; },
  };
}
