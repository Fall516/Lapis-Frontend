import { validDiaryCalendarDate } from './diaryMetadata.mjs';

// Caller first vaults code/HTML/file artifacts. Values are read from the original
// response, before NFKC or legacy pipe/semicolon protocol normalization.
export const DIARY_RECORD_PROTOCOL_INSTRUCTION = '写日记可用 [日记原件:{"date":"YYYY-MM-DD","importance":5,"title":"标题","content":"完整正文，换行用\\n"}]。date可以是任意有效公历日期，importance由你选1到10；标题以【私密】开头会锁起。正文、标点和段落原样保存，不需要另外重复写旧日记暗号。';

function jsonObjectEnd(text, start) {
  const stack = [];
  let quoted = false, escaped = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') { quoted = true; continue; }
    if (char === '{' || char === '[') stack.push(char);
    else if (char === '}' || char === ']') {
      const opening = stack.pop();
      if (opening !== (char === '}' ? '{' : '[')) return -1;
      if (!stack.length) return i + 1;
    }
  }
  return -1;
}

/** Lossless structured diary spans; invalid spans never become writable rows. */
export function parseDiaryRecordProtocols(outsideArtifactsText) {
  const text = String(outsideArtifactsText ?? ''), records = [];
  const marker = /[\[［]\s*(?:日记原件|写日记原件)\s*[:：]\s*(?=\{)/gu;
  let match;
  while ((match = marker.exec(text))) {
    const start = match.index, jsonStart = marker.lastIndex;
    const jsonEnd = jsonObjectEnd(text, jsonStart);
    const closing = jsonEnd < 0 ? null : /^\s*[\]］]/u.exec(text.slice(jsonEnd));
    const end = jsonEnd < 0 ? text.length : jsonEnd + (closing?.[0].length ?? 0);
    let value = null;
    if (jsonEnd >= 0 && closing) { try { value = JSON.parse(text.slice(jsonStart, jsonEnd)); } catch {} }
    const valid = value && typeof value === 'object' && !Array.isArray(value)
      && Object.keys(value).every(key => ['date', 'importance', 'title', 'content'].includes(key))
      && validDiaryCalendarDate(value.date)
      && Number.isInteger(value.importance) && value.importance >= 1 && value.importance <= 10
      && typeof value.title === 'string' && value.title.trim()
      && typeof value.content === 'string' && value.content.trim();
    records.push({ start, end, raw: text.slice(start, end),
      state: valid ? 'valid' : 'invalid',
      entry: valid ? { date: value.date, importance: value.importance, importance_source: 'role',
        title: value.title, content: value.content, is_locked: /^[【\[]私密[】\]]/.test(value.title.trim()) } : null });
    marker.lastIndex = end;
  }
  return records;
}

/** Display/history copy only. Never executes or rewrites a diary body. */
export function stripDiaryRecordProtocols(text) {
  const source = String(text ?? '');
  let out = '', cursor = 0;
  for (const span of parseDiaryRecordProtocols(source)) {
    out += source.slice(cursor, span.start);
    cursor = span.end;
  }
  return out + source.slice(cursor);
}
