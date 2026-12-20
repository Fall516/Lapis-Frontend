export const AMBIENT_MEMORY_START = '【连续性底座·开始】';
export const AMBIENT_MEMORY_END = '【连续性底座·结束】';

export function frameAmbientMemory(text) {
  return `${AMBIENT_MEMORY_START}\n${text}\n${AMBIENT_MEMORY_END}`;
}

/** Read only the machine dynamic prefix, never markers in current user text. */
export function ambientMemorySpan(prompt, rawUserChars) {
  if (typeof prompt !== 'string' || !Number.isSafeInteger(rawUserChars) || rawUserChars < 1
    || rawUserChars > prompt.length) return null;
  const prefix = prompt.slice(0, -rawUserChars);
  const start = prefix.indexOf(AMBIENT_MEMORY_START + '\n');
  if (start < 0 || (start && prefix[start - 1] !== '\n')) return null;
  if (prefix.indexOf(AMBIENT_MEMORY_START, start + AMBIENT_MEMORY_START.length) >= 0) return null;
  const end = prefix.indexOf('\n' + AMBIENT_MEMORY_END, start);
  if (end < 0 || prefix.indexOf(AMBIENT_MEMORY_END) !== end + 1
    || prefix.indexOf(AMBIENT_MEMORY_END, end + 1 + AMBIENT_MEMORY_END.length) >= 0) return null;
  const stop = end + 1 + AMBIENT_MEMORY_END.length;
  if (stop < prefix.length && prefix[stop] !== '\n') return null;
  return { start, chars: stop - start };
}
