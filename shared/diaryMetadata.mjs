/** Optional first-line metadata. Diary text after it stays byte-for-byte intact. */
export const DIARY_METADATA_INSTRUCTION = '日记标题前先单独写一行元数据，例如 [[DIARY_META:{"importance":5}]]；importance用1到10的整数，重要程度由你自己判断，例子的5不代表固定评分。然后照常写标题和正文。补写指定日期时可在JSON里加"date":"YYYY-MM-DD"，没有指定就不填日期。';
export const DIARY_CONTINUITY_METADATA_INSTRUCTION = DIARY_METADATA_INSTRUCTION + '如果你自己确实想在压缩或换窗后继续完整带着这一篇，可加"carry":true；不想固定带就省略或填false，这由你决定，重要度高不等于必须选中。';

export function validDiaryCalendarDate(value) {
  if (typeof value !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function readDiaryMetadata(raw, options = {}) {
  const text = String(raw ?? '');
  const match = /^\[\[DIARY_META:([^\r\n]*)\]\](?:\r\n|\n|\r|$)/.exec(text);
  if (!match) return { text, importance: null, date: null, state: 'legacy' };
  let meta;
  try { meta = JSON.parse(match[1]); } catch { return { text, importance: null, date: null, state: 'invalid' }; }
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)
    || !Number.isInteger(meta.importance) || meta.importance < 1 || meta.importance > 10
    || (meta.date !== undefined && !validDiaryCalendarDate(meta.date))
    || (meta.carry !== undefined && typeof meta.carry !== 'boolean')
    || Object.keys(meta).some(key => key !== 'date' && key !== 'importance' && (options.legacy1105 || key !== 'carry'))) {
    return { text, importance: null, date: null, state: 'invalid' };
  }
  return { text: text.slice(match[0].length), importance: meta.importance, date: meta.date ?? null, state: 'rated',
    ...(meta.carry === undefined ? {} : { continuityKeep: meta.carry }) };
}

/** Split the actual title line after metadata, preserving body-internal bytes. */
export function readDiaryDocument(raw, options = {}) {
  const document = String(raw ?? '').trim();
  const wrapper = /^```(?:text|markdown)?[\t ]*(?:\r\n|\r|\n)([\s\S]*)(?:\r\n|\r|\n)```[\t ]*$/i.exec(document);
  const meta = readDiaryMetadata(wrapper ? wrapper[1].trim() : document, options);
  const text = meta.text.trim();
  const title = /^[^\r\n]*(?:\r\n|\r|\n|$)/.exec(text)?.[0] ?? '';
  return { ...meta, text, titleLine: title.replace(/[\r\n]+$/, ''), body: text.slice(title.length).trim() || text };
}

/** Missing ratings have a neutral display value, without pretending a role chose it. */
export function diaryImportance(row) {
  if (Number.isInteger(row?.importance) && row.importance >= 1 && row.importance <= 10
    && (row.importance_source === 'role' || row.importance_source === 'user')) {
    return { value: row.importance, source: row.importance_source, explicit: true };
  }
  return { value: 5, source: 'default', explicit: false };
}
