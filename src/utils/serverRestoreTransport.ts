// 按解压后的 JSON 字节分批；文件保持完整，不能用 gzip 大小绕过服务器 25MB 上限。
import { runWithConcurrency } from './importBatch.ts';
export const SERVER_FILE_BATCH_BYTES = 1024 * 1024;
export const SERVER_RESTORE_MAX_BYTES = 8 * 1024 * 1024;
const FILE_MAX_BYTES = 4 * 1024 * 1024;
const TOTAL_MAX_BYTES = 64 * 1024 * 1024;
const encoder = new TextEncoder();
export interface ServerFileBatch { part: 'files'; files: Record<string, unknown> }

export class ServerRestoreError extends Error {
  result: Record<string, unknown> | null;
  constructor(message: string, result: Record<string, unknown> | null) {
    super(message);
    this.result = result;
  }
}

function encodeText(raw: Uint8Array): string {
  const pieces: string[] = [];
  for (let i = 0; i < raw.length; i += 8192) pieces.push(String.fromCharCode(...raw.subarray(i, i + 8192)));
  return btoa(pieces.join(''));
}

/** 只改变上传封装，不改变磁盘备份格式；一次最多编码一个完整文件。 */
export function* serverFileBatches(input: Record<string, unknown>): Generator<ServerFileBatch> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('服务器文件清单格式无效');
  // 先核对所有文件的原始容量，避免到最后一批才发现整包超限。
  let total = 0;
  for (const value of Object.values(input)) {
    const bytes = typeof value === 'string' ? encoder.encode(value).byteLength
      : value && typeof value === 'object' ? (value as { bytes?: unknown }).bytes : undefined;
    if (typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes < 0 || bytes > FILE_MAX_BYTES) {
      throw new Error('服务器文件大小无效或超过单件 4MiB 上限');
    }
    total += bytes;
  }
  if (total > TOTAL_MAX_BYTES) throw new Error('服务器文件总量超过 64MiB 上限');
  let files: Record<string, unknown> = Object.create(null);
  const envelopeBytes = encoder.encode(JSON.stringify({ part: 'files', files: {} })).byteLength;
  let bytes = envelopeBytes;
  let count = 0;
  for (const [name, original] of Object.entries(input)) {
    let value = original;
    let entryBytes = encoder.encode(JSON.stringify(name) + ':' + JSON.stringify(value)).byteLength;
    // 控制字符最多被转义为六倍；原件仍然是完整 UTF-8 文本，封装解码后逐字恢复。
    if (typeof value === 'string' && (!value.length || entryBytes + envelopeBytes > SERVER_FILE_BATCH_BYTES)) {
      const raw = encoder.encode(value);
      const encoded = { schemaVersion: 2, encoding: 'base64-text', bytes: raw.byteLength, data: encodeText(raw) };
      const encodedBytes = encoder.encode(JSON.stringify(name) + ':' + JSON.stringify(encoded)).byteLength;
      if (!value.length || encodedBytes < entryBytes) { value = encoded; entryBytes = encodedBytes; }
    }
    if (entryBytes + envelopeBytes > SERVER_RESTORE_MAX_BYTES) throw new Error('服务器单文件上传封装超过 8MiB 上限');
    if (count && bytes + 1 + entryBytes > SERVER_FILE_BATCH_BYTES) {
      yield { part: 'files', files };
      files = Object.create(null); bytes = envelopeBytes; count = 0;
    }
    files[name] = value;
    bytes += (count ? 1 : 0) + entryBytes;
    count++;
  }
  if (count) yield { part: 'files', files };
}

export async function prepareServerRestoreRequest(value: unknown): Promise<{
  body: BodyInit; headers: Record<string, string>; timeoutMs: number;
}> {
  const json = JSON.stringify(value);
  const raw = encoder.encode(json);
  // 工作台等其它部位保持原有服务器 25MB 边界；文件批次另有更小的 8MiB 硬限。
  if (raw.byteLength >= 25 * 1024 * 1024) throw new Error('服务器恢复请求超过 25MiB 上限');
  let body: BodyInit = json;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (raw.byteLength >= 16 * 1024 && typeof CompressionStream !== 'undefined') {
    try {
      const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'));
      const compressed = await new Response(stream).blob();
      if (compressed.size < raw.byteLength) { body = compressed; headers['Content-Encoding'] = 'gzip'; }
    } catch { /* 不支持原生压缩时发送同一份有界 JSON。 */ }
  }
  const uploadBytes = typeof body === 'string' ? raw.byteLength : (body as Blob).size;
  const command = value as { part?: unknown; action?: unknown } | null;
  if (command?.part === 'workbench-originals' && (command.action === 'check' || command.action === 'finish')) {
    // The tiny command may verify thousands of already-uploaded originals. Bound that work separately.
    return { body, headers, timeoutMs: 120_000 };
  }
  return { body, headers, timeoutMs: Math.min(120_000, 20_000 + Math.ceil(uploadBytes / (1024 * 1024)) * 15_000) };
}

export async function readServerRestoreResponse(response: Response): Promise<Record<string, unknown>> {
  let data: unknown;
  try { data = await response.json(); }
  catch { throw new Error(`服务器恢复响应不完整，未确认成功（HTTP ${response.status}）`); }
  const result = data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : null;
  if (!response.ok || result?.ok !== true) {
    throw new ServerRestoreError(String(result?.error || `服务器未确认恢复成功（HTTP ${response.status}）`), response.ok ? result : null);
  }
  return result;
}

/** 无数据的能力探针；新前端遇到旧后端时，必须在任何恢复写入之前停止。 */
export async function ensureServerFileRestoreProtocol(
  post: (body: Record<string, unknown>) => Promise<Record<string, unknown>>,
): Promise<void> {
  try {
    const result = await post({ part: 'capabilities' });
    if (result.ok !== true || result.fileRestoreProtocol !== 2) throw new Error('服务器尚未支持完整文件分批恢复');
  } catch (error) {
    throw new Error(`尚未开始恢复：无法确认服务器支持完整文件恢复，请待服务更新或网络恢复后重试。${error instanceof Error ? error.message : String(error)}`);
  }
}

function validFileAcknowledgement(result: Record<string, unknown>, names: string[]): boolean {
  return Number.isSafeInteger(result.confirmed) && Number(result.confirmed) >= 0
    && Number.isSafeInteger(result.added) && Number(result.added) >= 0
    && Number.isSafeInteger(result.skipped) && Number(result.skipped) >= 0
    && Array.isArray(result.failed) && new Set(result.failed).size === result.failed.length
    && result.failed.every((name) => typeof name === 'string' && names.includes(name))
    && Number(result.added) + Number(result.skipped) === names.length
    && Number(result.confirmed) + result.failed.length === names.length
    && Number(result.confirmed) >= Number(result.added);
}

/** 单路小批，成功 ACK 后才前进；中断可重导，服务端只补缺而不覆盖已有文件。 */
export async function restoreServerFileBatches(
  files: Record<string, unknown>,
  post: (batch: ServerFileBatch) => Promise<Record<string, unknown>>,
  onProgress?: (text: string) => void,
): Promise<number> {
  const total = Object.keys(files).length;
  let confirmed = 0;
  let added = 0;
  try {
    for (const batch of serverFileBatches(files)) {
      const names = Object.keys(batch.files);
      const count = names.length;
      onProgress?.(`正在回灌服务器文件：已确认 ${confirmed}/${total} 个…`);
      let result: Record<string, unknown>;
      try { result = await post(batch); }
      catch (error) {
        if (error instanceof ServerRestoreError && error.result?.ok === false && validFileAcknowledgement(error.result, names)) {
          confirmed += Number(error.result.confirmed);
        }
        throw error;
      }
      if (!validFileAcknowledgement(result, names) || result.ok !== true || result.confirmed !== count) {
        throw new Error('服务器未完整确认本批文件，请确认服务端已更新后重试');
      }
      confirmed += count;
      added += Number(result.added);
      onProgress?.(`正在回灌服务器文件：已确认 ${confirmed}/${total} 个（已有文件保留）`);
    }
    return added;
  } catch (error) {
    throw new Error(`未完成：已确认 ${confirmed}/${total} 个文件，其余尚未确认；再次导入会只补缺。${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function restoreServerWorkbench(
  snapshot: { projects: Array<Record<string, unknown>>; books?: Array<Record<string, unknown>>; settings?: unknown },
  post: (body: Record<string, unknown>) => Promise<Record<string, unknown>>,
): Promise<number> {
  const books = new Map((Array.isArray(snapshot.books) ? snapshot.books : []).map((book) => [String(book?.id || ''), book]));
  const projects = snapshot.projects.filter((project) => !!project?.id);
  // 三个工人各自续领下一本，不再等每组三本最慢的一本；失败也等全部在途请求收口。
  const results = await runWithConcurrency(projects, 3, async (project, index) => {
    try {
      const book = books.get(String(project.id)) || {};
      const result = await post({
        part: 'workbench', project,
        book: typeof book.book === 'string' ? book.book : '',
        plans: typeof book.plans === 'string' ? book.plans : '',
        ...(index === 0 ? { settings: snapshot.settings } : {}),
      });
      return { added: (result.project === 'added' ? 1 : 0) + (Number(result.files) || 0), error: '' };
    } catch (error) { return { added: 0, error: error instanceof Error ? error.message : String(error) }; }
  });
  const failures = results.filter((result) => result.error);
  if (failures.length) throw new Error(`${failures.length}/${projects.length} 本书稿尚未确认完成：${failures[0].error}`);
  return results.reduce((sum, result) => sum + result.added, 0);
}
