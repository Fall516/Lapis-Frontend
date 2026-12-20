// 群聊顺手私聊暗号 [私聊:内容]：与群正文同一次生成。只有浏览器群轮主结算会投递；
// 服务器群执行路（自主群聊、云端固定群计划）在 R1 只剥不发，别的成员与群原件看不到这句。
export const PRIVATE_ASIDE_LABEL = '私聊';

const OPEN_TO_CLOSE = { '[': ']', '［': '］', '【': '】', '(': ')', '（': '）' };
const CLOSE_TO_OPEN = Object.fromEntries(Object.entries(OPEN_TO_CLOSE).map(([open, close]) => [close, open]));
const MARKER = /[[［【(（]\s*私聊(?:\s*[:：=]\s*|\s+)/g;
const EXTRA_CLOSERS = /^(?:\s*[\]］】)）])+/;

/** Same outer boundary as the frontend protocol scanner (mixed-width outer closer accepted). */
function asideEnd(text, start, bodyAt) {
  const stack = [text[start]];
  for (let at = bodyAt; at < text.length; at += 1) {
    const ch = text[at];
    if (OPEN_TO_CLOSE[ch]) stack.push(ch);
    else if (CLOSE_TO_OPEN[ch]) {
      if (stack.length === 1) return at;
      if (stack[stack.length - 1] === CLOSE_TO_OPEN[ch]) stack.pop();
    }
  }
  return -1;
}

/** Remove every [私聊:…] block; text without one is returned byte for byte. */
export function stripPrivateAsides(value) {
  const text = typeof value === 'string' ? value : String(value ?? '');
  MARKER.lastIndex = 0;
  if (!MARKER.test(text)) return text;
  MARKER.lastIndex = 0;
  let out = '';
  let cursor = 0;
  let match;
  while ((match = MARKER.exec(text)) !== null) {
    const start = match.index;
    const closeAt = asideEnd(text, start, MARKER.lastIndex);
    let end;
    if (closeAt >= 0) {
      end = closeAt + 1;
      const extra = EXTRA_CLOSERS.exec(text.slice(end));
      if (extra) end += extra[0].length;
    } else {
      // An unclosed aside never leaks the rest of its line into the group's visible text.
      const lineEnd = text.indexOf('\n', MARKER.lastIndex);
      end = lineEnd < 0 ? text.length : lineEnd;
    }
    out += text.slice(cursor, start);
    cursor = end;
    MARKER.lastIndex = end;
  }
  out += text.slice(cursor);
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

export const PRIVATE_ASIDE_ONLY_GROUP_TEXT = '（没在群里接话）';

/** Server group originals reject empty content: an aside-only reply keeps a quiet note instead. */
export function privateAsideGroupText(value) {
  const text = typeof value === 'string' ? value : String(value ?? '');
  const stripped = stripPrivateAsides(text);
  return stripped === text || stripped ? stripped : PRIVATE_ASIDE_ONLY_GROUP_TEXT;
}
