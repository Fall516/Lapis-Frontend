import type { Message } from '../types';
import { splitStickerContent } from './stickerFormat.ts';
import { parseQuotedMessage } from './quotedMessage.ts';

export interface UserQuoteAttributionWarning {
  quote: string;
  text: string;
}

const CLAIM_RE = /(?:你|ta)(?:(?:刚才|刚刚|之前|上次|方才|自己)\s*)?(?:说|讲|提|写|打|发)(?:过|的|了|出来)?|(?:你|ta)自己打的|(?:你|ta)的?原话/i;
const DENIAL_RE = /没(?:有)?说过|不是我说的|我没写过|我没打过|我什么时候说|别把.{0,8}算成我说的/;
const QUOTED_TEXT_RE = /[“"「『]([^“”"「」『』\n]{4,180})[”"」』]/g;
const MIN_QUOTE_CHARS = 8;

function normalizeForExactCheck(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

function userOriginalBody(value: string): string {
  const parsed = parseQuotedMessage(value);
  let body = splitStickerContent(parsed ? parsed.body : value).map((p) => p.type === 'text' ? p.text : '\n\n').join('');
  body = body.replace(/^\s*>.*$/gm, ' ');
  // “我没说过‘……’”是在复述争议内容，不是该内容曾由用户陈述过的证据。
  if (DENIAL_RE.test(body)) body = body.replace(QUOTED_TEXT_RE, ' ');
  return body;
}

export function claimedUserQuotes(value: string): string[] {
  // 图片资料是批注，不是用户原话；真正台词中的引述仍照常核对。
  value = splitStickerContent(value).map((p) => p.type === 'text' ? p.text : '\n\n').join('');
  const found: string[] = [];
  for (const match of value.matchAll(QUOTED_TEXT_RE)) {
    const quote = String(match[1] || '').trim();
    if (normalizeForExactCheck(quote).length < MIN_QUOTE_CHARS) continue;
    const quoteStart = match.index || 0;
    const quoteEnd = quoteStart + match[0].length;
    const start = Math.max(0, quoteStart - 72);
    const end = Math.min(value.length, quoteEnd + 72);
    const claimContext = `${value.slice(start, quoteStart)} ${value.slice(quoteEnd, end)}`;
    if (CLAIM_RE.test(claimContext)) found.push(quote);
  }
  return [...new Set(found)];
}

/**
 * 只核对本会话中位于该回复之前的用户原文。它不改写角色消息、不调用模型，也不把
 * 用户对角色消息的引用或否认当作“用户曾说过”的证据。
 */
export function buildUserQuoteAttributionWarnings(
  messages: readonly Message[],
): ReadonlyMap<string, UserQuoteAttributionWarning> {
  const warnings = new Map<string, UserQuoteAttributionWarning>();
  const priorUserOriginals: string[] = [];

  for (const message of messages) {
    if (message.role === 'user') {
      const normalized = normalizeForExactCheck(userOriginalBody(message.content || ''));
      if (normalized) priorUserOriginals.push(normalized);
      continue;
    }
    if (message.isSystem) continue;

    const missing = claimedUserQuotes(message.content || '').find((quote) => {
      const normalizedQuote = normalizeForExactCheck(quote);
      return !priorUserOriginals.some((original) => original.includes(normalizedQuote));
    });
    if (!missing) continue;

    const preview = missing.length > 42 ? `${missing.slice(0, 42)}…` : missing;
    warnings.set(message.id, {
      quote: missing,
      text: `原文核对：当前已加载的较早用户消息里没有找到“${preview}”这段逐字原文。TA可能把旧记、概括或推断当成了你说过的话。`,
    });
  }

  return warnings;
}
