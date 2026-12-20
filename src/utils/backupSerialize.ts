// ── 四二六〇批·备份分段序列化（叶子模块，零依赖）──
// 为什么单开一个文件：cache.ts 一进 node 就拉起 supabase/localStorage 副作用，契约测试只能对它
// 做文本断言；序列化正确性（输出字节必须与 JSON.stringify 完全一致）值得真跑——放叶子里直接 import 验。
// 为什么分段：整包 JSON.stringify 会一口气造一条几十上百MB的巨串（大库备份的实测痛点），
// 主线程长卡、还要再复制进 Blob=峰值两倍内存。这里按顶层键分段；顶层大数组以及
// __supabase__/__server__ 里的直接子数组都按500行切片，
// 切片间 setTimeout(0) 让主线程喘拍；碎片数组交给 new Blob(parts)，浏览器无需拼出单条巨串。
// 铁律：输出逐字节等于 JSON.stringify(data)（紧凑无缩进）——导入/体检/旧包兼容全部零感知。

/** 大数组按多少行一片做子序列化（500行≈几百KB一片，粒度够细又不碎）。 */
const ROWS_PER_SLICE = 500;
/** 超过多少行才走切片路（小数组整个 stringify 更快）。 */
const SLICE_THRESHOLD = 200;
/** 每序列化多少片让出主线程一拍。 */
const CHARS_PER_YIELD = 1024 * 1024;
const STRING_SLICE_CHARS = 256 * 1024;

type YieldState = { chars: number; nextYieldAt: number; signal?: AbortSignal };

async function checkpoint(state: YieldState, chars: number): Promise<void> {
  state.signal?.throwIfAborted();
  state.chars += chars;
  // Yield early once, then by elapsed work as well as bytes. WebKit clamps repeated timers;
  // yielding after every MiB can otherwise make a responsive export needlessly much slower.
  if (state.chars >= CHARS_PER_YIELD && Date.now() >= state.nextYieldAt) {
    state.chars = 0;
    await new Promise((resolve) => setTimeout(resolve, 0));
    state.nextYieldAt = Date.now() + 12;
    state.signal?.throwIfAborted();
  }
}

// Large file/base64 strings must not force one giant JSON string or block cancellation.
// Keep surrogate pairs together so native well-formed JSON escaping stays byte-identical.
async function appendString(parts: string[], value: string, state: YieldState): Promise<void> {
  parts.push('"');
  for (let start = 0; start < value.length;) {
    let end = Math.min(start + STRING_SLICE_CHARS, value.length);
    if (end < value.length && value.charCodeAt(end - 1) >= 0xd800 && value.charCodeAt(end - 1) <= 0xdbff
      && value.charCodeAt(end) >= 0xdc00 && value.charCodeAt(end) <= 0xdfff) end--;
    const encoded = JSON.stringify(value.slice(start, end)).slice(1, -1);
    parts.push(encoded);
    await checkpoint(state, encoded.length);
    start = end;
  }
  parts.push('"');
}

async function appendArray(parts: string[], value: unknown[], state: YieldState): Promise<void> {
  parts.push('[');
  for (let i = 0; i < value.length;) {
    state.signal?.throwIfAborted();
    if (i > 0) parts.push(',');
    const end = Math.min(i + ROWS_PER_SLICE, value.length);
    const rows: string[] = [];
    let chars = 0;
    for (; i < end; i++) {
      // 数组空洞/undefined/函数在原生 JSON.stringify 的数组语境里都是 null。
      const row = JSON.stringify(value[i]) ?? 'null';
      rows.push(row);
      chars += row.length;
      if (chars >= CHARS_PER_YIELD) { i++; break; }
    }
    parts.push(rows.join(','));
    await checkpoint(state, chars);
  }
  parts.push(']');
}

async function appendShallowRecord(
  parts: string[],
  value: Record<string, unknown>,
  state: YieldState,
  nestedRecords = false,
): Promise<void> {
  parts.push('{');
  let first = true;
  for (const key of Object.keys(value)) {
    state.signal?.throwIfAborted();
    const child = value[key];
    const chunkArray = Array.isArray(child) && child.length > SLICE_THRESHOLD;
    const chunkString = typeof child === 'string' && child.length > STRING_SLICE_CHARS;
    const chunkRecord = nestedRecords && child !== null && typeof child === 'object'
      && !Array.isArray(child) && Object.getPrototypeOf(child) === Object.prototype
      && typeof (child as { toJSON?: unknown }).toJSON !== 'function';
    const serialized = chunkArray || chunkString || chunkRecord ? null : JSON.stringify(child);
    if (!chunkArray && !chunkString && !chunkRecord && serialized === undefined) continue;
    if (!first) parts.push(',');
    first = false;
    parts.push(JSON.stringify(key), ':');
    if (chunkArray) await appendArray(parts, child as unknown[], state);
    else if (chunkString) await appendString(parts, child as string, state);
    else if (chunkRecord) await appendShallowRecord(parts, child as Record<string, unknown>, state, true);
    else { parts.push(serialized as string); await checkpoint(state, (serialized as string).length); }
  }
  parts.push('}');
}

export async function serializeBackupToParts(data: Record<string, unknown>, signal?: AbortSignal): Promise<string[]> {
  signal?.throwIfAborted();
  const parts: string[] = ['{'];
  const yieldState: YieldState = { chars: 0, nextYieldAt: 0, signal };
  let first = true;
  for (const key of Object.keys(data)) {
    signal?.throwIfAborted();
    const value = data[key];
    const chunkArray = Array.isArray(value) && value.length > SLICE_THRESHOLD;
    const chunkRecord = ['__supabase__', '__server__', 'supabase', '__localStorage__', '__starlightIdb__', '__starlightIdbAll__'].includes(key)
      && value !== null && typeof value === 'object' && !Array.isArray(value);
    if (chunkArray || chunkRecord) {
      if (!first) parts.push(',');
      first = false;
      parts.push(JSON.stringify(key), ':');
      if (chunkArray) await appendArray(parts, value as unknown[], yieldState);
      else await appendShallowRecord(parts, value as Record<string, unknown>, yieldState, key !== '__supabase__' && key !== 'supabase');
    } else {
      const s = JSON.stringify(value);
      if (s === undefined) continue; // 原生对 undefined/函数值是"整键不出现"——跳过对齐
      if (!first) parts.push(',');
      first = false;
      parts.push(JSON.stringify(key), ':', s);
      await checkpoint(yieldState, s.length);
    }
  }
  parts.push('}');
  signal?.throwIfAborted();
  return parts;
}
