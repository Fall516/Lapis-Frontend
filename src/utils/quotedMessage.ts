export interface ParsedQuotedMessage {
  author: string;
  quote: string;
  body: string;
}

const normalizeQuote = (value: string): string =>
  value.replace(/\s+/g, ' ').trim().slice(0, 200);

const normalizeAuthor = (value: string): string =>
  value.replace(/[\r\n：:]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24);

/**
 * 引用仍保存在消息正文里，模型、导出和历史记录都能理解；显示层再把它拆成独立卡片。
 * 这是轻量文本协议，不新增数据库字段，也不会改变聊天/缓存请求结构。
 */
export function buildQuotedMessage(author: string, quote: string, body: string): string {
  const cleanQuote = normalizeQuote(quote);
  const cleanBody = body.trim();
  if (!cleanQuote) return cleanBody;
  const cleanAuthor = normalizeAuthor(author) || '之前的消息';
  const header = `> 引用 ${cleanAuthor}：${cleanQuote}`;
  return cleanBody ? `${header}\n\n${cleanBody}` : header;
}

/**
 * 同时兼容旧版「> 引用：…」消息。只识别消息开头的一行，普通 Markdown 引用不受影响。
 */
export function parseQuotedMessage(value: string): ParsedQuotedMessage | null {
  const text = value.replace(/\r\n/g, '\n');
  const modern = /^> 引用 ([^：\n]{1,24})：([^\n]{1,200})(?:\n{2,}([\s\S]*))?$/.exec(text);
  if (modern) {
    return {
      author: modern[1].trim(),
      quote: modern[2].trim(),
      body: (modern[3] || '').trim(),
    };
  }

  const legacy = /^> 引用：([^\n]{1,200})(?:\n{2,}([\s\S]*))?$/.exec(text);
  if (!legacy) return null;
  return {
    author: '',
    quote: legacy[1].trim(),
    body: (legacy[2] || '').trim(),
  };
}

export function quoteExcerpt(value: string): string {
  const parsed = parseQuotedMessage(value);
  return normalizeQuote(parsed ? (parsed.body || parsed.quote) : value);
}
