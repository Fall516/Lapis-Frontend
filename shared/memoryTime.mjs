// Pure provenance labels: no wall clock, locale, request state, or model calls.
// A source message's timestamp says when it was said, not when the described event happened.
const UNKNOWN = '未知';
const OFFSET_MS = 8 * 60 * 60 * 1000;
const pad = (value, width = 2) => String(value).padStart(width, '0');

function validCalendarDate(year, month, day) {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1];
}

function parsedTime(value) {
  if (typeof value === 'number') {
    // Project message timestamps use 0 as a missing-value sentinel. Explicit ISO epoch remains valid.
    if (!Number.isFinite(value) || value === 0 || !Number.isFinite(new Date(value).getTime())) return null;
    return { milliseconds: value };
  }
  if (value instanceof Date) {
    const milliseconds = value.getTime();
    return Number.isFinite(milliseconds) ? { milliseconds } : null;
  }
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:?\d{2}))?$/.exec(text);
  if (!match || !validCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]))) return null;
  if (!match[4]) return { date: `${match[1]}-${match[2]}-${match[3]}` };
  if (Number(match[4]) > 23 || Number(match[5]) > 59 || Number(match[6] || 0) > 59) return null;
  const milliseconds = Date.parse(text.replace(' ', 'T'));
  return Number.isFinite(milliseconds) ? { milliseconds } : null;
}

/** Absolute UTC+8 labels remain identical on every device and every later reading. */
export function stableAbsoluteTime(value) {
  const time = parsedTime(value);
  if (!time) return UNKNOWN;
  if (time.date) return `${time.date}（时刻未知）`;
  const date = new Date(time.milliseconds + OFFSET_MS);
  if (!Number.isFinite(date.getTime())) return UNKNOWN;
  const milliseconds = date.getUTCMilliseconds();
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}${milliseconds ? `.${pad(milliseconds, 3)}` : ''} UTC+8`;
}

/** Caller explains once that message time does not establish the event time mentioned in its text. */
export function formatSourceMessageTime(value, actorRole) {
  const kind = actorRole === 'user' ? '原始发言时间' : actorRole === 'assistant' ? '原始生成/记录时间' : '原消息时间';
  return `[${kind}：${stableAbsoluteTime(value)}]`;
}

function distillSourceRange(value) {
  if (typeof value !== 'string') return null;
  const match = /^(?:distill|distill-room:.+):(\d+)-(\d+)(?:~.*)?$/.exec(value);
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start <= 0 || end < start) return null;
  const first = stableAbsoluteTime(start);
  const last = stableAbsoluteTime(end);
  if (first === UNKNOWN || last === UNKNOWN) return null;
  return first === last ? first : `${first} 至 ${last}`;
}

/**
 * Legacy created_at is storage time. V2 event_at may be a legacy mirror or a derived record time.
 * Only an explicit occurred_at is called the described event's occurrence time; source ranges
 * identify the conversation materials, never every event mentioned inside those messages.
 */
export function memoryTemporalLabel(row = {}) {
  const record = row && typeof row === 'object' ? row : {};
  const sources = [record.source_ref, record.source_id].filter((value) => typeof value === 'string' && value);
  const range = sources.map(distillSourceRange).find(Boolean);
  const derived = ['distilled', 'folded', 'evolved'].includes(record.derived_kind)
    || sources.some((source) => /^(?:distill|distill-room|turngate|fold|lightfold|age|cluster|evolve):/.test(source));
  const mirrored = record.legacy_id !== undefined && record.legacy_id !== null;
  const nativeOriginal = !mirrored && record.derived_kind === 'original';
  const saved = stableAbsoluteTime(record.created_at);
  const recorded = stableAbsoluteTime(record.event_at);
  const occurred = stableAbsoluteTime(record.occurred_at);
  const parts = [];
  if (range) parts.push(`原始对话材料时间：${range}`);
  if (saved !== UNKNOWN) parts.push(`${derived ? '记忆生成时间' : '记忆保存时间'}：${saved}`);
  // Do not erase a distinct original timestamp, or falsely promote a V2 mirror into an event.
  if (recorded !== UNKNOWN && (recorded !== saved || saved === UNKNOWN)) {
    parts.push(`${nativeOriginal && !derived ? '原始记录时间' : '记忆记录时间'}：${recorded}`);
  }
  parts.push(occurred === UNKNOWN
    ? '事件发生时间：未知（以原文明确记载为准）'
    : `事件发生时间：${occurred}`);
  return parts.join('；');
}
