// 全量恢复的数据库写入护栏。
// PostgREST 中继会在服务端解压后检查 JSON 体积，因此这里必须按“原始 JSON 字节”切包，
// 不能只按行数，更不能拿 gzip 后的体积做判断。900KB 给 2MB 服务端上限留足封装余量。
export const IMPORT_BATCH_MAX_ROWS = 500;
export const IMPORT_BATCH_MAX_BYTES = 900_000;

const encoder = new TextEncoder();

export function chunkRowsByJsonBytes<T>(
  rows: readonly T[],
  maxRows = IMPORT_BATCH_MAX_ROWS,
  maxBytes = IMPORT_BATCH_MAX_BYTES,
): T[][] {
  if (!Number.isFinite(maxRows) || maxRows < 1) throw new Error('maxRows 必须大于 0');
  if (!Number.isFinite(maxBytes) || maxBytes < 3) throw new Error('maxBytes 必须至少容纳一个 JSON 数组');
  const chunks: T[][] = [];
  let chunk: T[] = [];
  let bytes = 2; // []
  for (const row of rows) {
    const json = JSON.stringify(row) ?? 'null';
    const rowBytes = encoder.encode(json).byteLength;
    const appendedBytes = bytes + (chunk.length ? 1 : 0) + rowBytes; // 逗号
    if (chunk.length && (chunk.length >= maxRows || appendedBytes > maxBytes)) {
      chunks.push(chunk);
      chunk = [];
      bytes = 2;
    }
    chunk.push(row);
    bytes += (chunk.length > 1 ? 1 : 0) + rowBytes;
  }
  if (chunk.length) chunks.push(chunk);
  return chunks;
}

/** 有序结果、有限工人；不会像 Promise.all(items.map(...)) 一次启动成百上千个请求。 */
export async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => PromiseLike<R> | R,
): Promise<R[]> {
  if (!items.length) return [];
  const limit = Math.max(1, Math.min(items.length, Math.floor(concurrency) || 1));
  const results = new Array<R>(items.length);
  let next = 0;
  let failed = false;
  let firstError: unknown;
  await Promise.all(Array.from({ length: limit }, async () => {
    for (;;) {
      if (failed) return;
      const index = next++;
      if (index >= items.length) return;
      try { results[index] = await worker(items[index], index); }
      catch (error) {
        if (!failed) { failed = true; firstError = error; }
        return;
      }
    }
  }));
  // 一路失败后不再领取新任务，但必须等其它在途读写结束，才能结束恢复闸或启动依赖任务。
  if (failed) throw firstError;
  return results;
}

export function isTransientImportError(error: unknown): boolean {
  if (!error) return false;
  const value: any = error;
  const status = Number(value?.status || value?.statusCode || 0);
  const code = String(value?.code || '');
  const text = `${code} ${value?.error || ''} ${value?.message || ''} ${value?.details || ''} ${value?.hint || ''}`;
  // 包太大和数据/约束错误重试不会变好，应立刻交给调用者展示。
  if (status === 413 || /dbproxybodytoolarge|payload too large|\b413\b/i.test(text)) return false;
  if ([408, 425, 429, 500, 502, 503, 504].includes(status)) return true;
  return /timeout|timed out|network|failed to fetch|fetch failed|connection|econn|socket|rate.?limit|too many requests|dbproxy(?:clienttimeout|token|\b)/i.test(text);
}

export async function retryTransientResult<T>(
  work: () => PromiseLike<T> | T,
  errorOf: (result: T) => unknown,
  attempts = 3,
  baseDelayMs = 350,
): Promise<T> {
  let lastResult: T | undefined;
  let lastThrown: unknown;
  const total = Math.max(1, Math.floor(attempts) || 1);
  for (let attempt = 0; attempt < total; attempt++) {
    try {
      lastResult = await work();
      const error = errorOf(lastResult);
      if (!error || !isTransientImportError(error) || attempt === total - 1) return lastResult;
      lastThrown = error;
    } catch (error) {
      lastThrown = error;
      if (!isTransientImportError(error) || attempt === total - 1) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, baseDelayMs * (2 ** attempt)));
  }
  if (lastResult !== undefined) return lastResult;
  throw lastThrown;
}
