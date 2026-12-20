export interface StageDirectionPart {
  text: string;
  action: boolean;
}

export type ChatTextTone = 'body' | 'action' | 'quote';

export interface ChatTextStylePart {
  text: string;
  tone: ChatTextTone;
}

// 动作描写默认不另造灰色：继承正文色，把透明度压到 0.56，形成更轻的全局层级。
export const STAGE_DIRECTION_OPACITY = 0.56;
export const QUOTED_SPEECH_OPACITY = 0.92;

const ACTION_CLOSERS: Record<string, string> = { '(': ')', '（': '）' };
const QUOTE_OPENERS: Record<string, string> = { '“': '”', '"': '"', '＂': '＂' };

function isEscaped(text: string, index: number): boolean {
  let slashes = 0;
  for (let cursor = index - 1; cursor >= 0 && text[cursor] === '\\'; cursor -= 1) slashes += 1;
  return slashes % 2 === 1;
}

/** 支持嵌套括号；未闭合时保留为普通正文，只影响显示，不改消息原文、提示词或正则。 */
export function splitStageDirections(text: string): StageDirectionPart[] {
  if (!text || (!text.includes('(') && !text.includes('（'))) return [{ text, action: false }];
  const result: StageDirectionPart[] = [];
  const stack: string[] = [];
  let plainStart = 0;
  let actionStart = -1;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const closer = ACTION_CLOSERS[char];
    if (closer) {
      if (!stack.length) actionStart = index;
      stack.push(closer);
      continue;
    }
    if (!stack.length || char !== stack[stack.length - 1]) continue;
    stack.pop();
    if (stack.length || actionStart < 0) continue;
    if (actionStart > plainStart) result.push({ text: text.slice(plainStart, actionStart), action: false });
    result.push({ text: text.slice(actionStart, index + 1), action: true });
    plainStart = index + 1;
    actionStart = -1;
  }

  if (plainStart < text.length) result.push({ text: text.slice(plainStart), action: false });
  return result.length ? result : [{ text, action: false }];
}

/**
 * 把正文切成普通文字、完整括号动作、完整双引号台词。动作优先于台词；
 * 未闭合的括号或引号在流式生成期间仍按普通正文显示，避免半句话反复跳色。
 */
export function splitChatTextStyles(text: string): ChatTextStylePart[] {
  if (!text) return [{ text, tone: 'body' }];
  const actionMask = new Uint8Array(text.length);
  let offset = 0;
  for (const part of splitStageDirections(text)) {
    if (part.action) actionMask.fill(1, offset, offset + part.text.length);
    offset += part.text.length;
  }

  const quoteMask = new Uint8Array(text.length);
  const stack: Array<{ closer: string; start: number }> = [];
  for (let index = 0; index < text.length; index += 1) {
    if (actionMask[index]) continue;
    const char = text[index];
    if ((char === '"' || char === '＂') && isEscaped(text, index)) continue;
    const top = stack[stack.length - 1];
    if (top && char === top.closer) {
      stack.pop();
      for (let cursor = top.start; cursor <= index; cursor += 1) {
        if (!actionMask[cursor]) quoteMask[cursor] = 1;
      }
      continue;
    }
    const closer = QUOTE_OPENERS[char];
    if (closer) stack.push({ closer, start: index });
  }

  const result: ChatTextStylePart[] = [];
  let start = 0;
  let tone: ChatTextTone = actionMask[0] ? 'action' : quoteMask[0] ? 'quote' : 'body';
  for (let index = 1; index < text.length; index += 1) {
    const nextTone: ChatTextTone = actionMask[index] ? 'action' : quoteMask[index] ? 'quote' : 'body';
    if (nextTone === tone) continue;
    result.push({ text: text.slice(start, index), tone });
    start = index;
    tone = nextTone;
  }
  result.push({ text: text.slice(start), tone });
  return result;
}
