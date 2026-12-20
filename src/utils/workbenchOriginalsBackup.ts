import type { WorkbenchOriginalFileV1, WorkbenchOriginalsManifestV1 } from './workbenchOriginalsTypes.ts';
import { linkExportAbort } from './backupExportRun.ts';
import { ServerRestoreError } from './serverRestoreTransport.ts';

const FILE_LIMIT = 8 * 1024 * 1024;
const TOTAL_LIMIT = 64 * 1024 * 1024;
const CHUNK_BYTES = 384 * 1024;
type Post = (body: Record<string, unknown>) => Promise<Record<string, unknown>>;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const sha = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
function invalid(): never { throw new Error('工作台原件备份格式或数量不完整，尚未恢复任何设置'); }

/** Browser envelope checks; SHA256 and path-policy verification are performed by the private staging check. */
export function assertWorkbenchArchiveEnvelope(value: unknown): asserts value is WorkbenchOriginalsManifestV1 {
  if (!object(value) || value.format !== 'starlight-workbench-originals' || value.version !== 1
    || value.complete !== true || value.assetPolicy !== 'workbench-originals-v1'
    || typeof value.capturedAt !== 'string' || !Number.isFinite(Date.parse(value.capturedAt))
    || !Array.isArray(value.files) || !count(value.fileCount) || value.fileCount > 5000
    || !count(value.totalBytes) || value.totalBytes > TOTAL_LIMIT || !sha(value.manifestDigest)) invalid();
  if (value.metadata !== null && (!object(value.metadata) || value.metadata.path !== 'workbench.json')) invalid();
  const all = value.metadata === null ? value.files : [value.metadata, ...value.files];
  if (all.length !== value.fileCount || (value.metadata === null && value.files.length)) invalid();
  let bytes = 0, previous = '';
  for (const file of all) {
    if (!object(file) || typeof file.path !== 'string' || file.encoding !== 'base64'
      || !count(file.bytes) || file.bytes > FILE_LIMIT || !sha(file.sha256) || typeof file.data !== 'string'
      || file.data.length !== 4 * Math.ceil(file.bytes / 3)) invalid();
    // Validate in bounded pieces: a single giant regexp can overflow the browser's regexp stack.
    for (let offset = 0; offset < file.data.length; offset += 65536) {
      const piece = file.data.slice(offset, offset + 65536);
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(piece) || (piece.includes('=') && offset + piece.length !== file.data.length)) invalid();
    }
    const padding = file.bytes % 3 === 0 ? 0 : 3 - file.bytes % 3;
    if ((file.data.match(/=+$/)?.[0].length || 0) !== padding) invalid();
    if (file.path !== 'workbench.json') {
      if (!file.path.startsWith('workbench/') || file.path <= previous) invalid();
      previous = file.path;
    }
    bytes += file.bytes;
  }
  if (bytes !== value.totalBytes) invalid();
}

export async function readWorkbenchOriginals(signal: AbortSignal, onProgress?: (text: string) => void): Promise<WorkbenchOriginalsManifestV1> {
  const ctl = new AbortController(), detach = linkExportAbort(signal, ctl);
  const started = Date.now();
  const abort = (message: string) => ctl.abort(new Error(message));
  const totalTimer = setTimeout(() => abort('工作台原件读取超过总预算 600 秒，本次未生成备份'), 600_000);
  let idleTimer = setTimeout(() => abort('工作台原件等待首字节超过 60 秒，本次未生成备份'), 60_000);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let bytes = 0, shownAt = 0;
  try {
    ctl.signal.throwIfAborted();
    const response = await fetch('/api/server-backup/workbench', { signal: ctl.signal });
    if (!response.ok) throw new Error(`工作台原件读取失败（HTTP ${response.status}），本次未生成备份`);
    if (!response.body) throw new Error('工作台原件响应缺少正文，本次未生成备份');
    reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true }), parts: string[] = [];
    for (;;) {
      const chunk = await reader.read();
      ctl.signal.throwIfAborted();
      if (chunk.done) break;
      if (!chunk.value.byteLength) continue;
      bytes += chunk.value.byteLength;
      if (bytes > 128 * 1024 * 1024) throw new Error('工作台原件响应超过接收上限，本次未生成备份');
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => abort('工作台原件连续 30 秒未收到数据，本次未生成备份'), 30_000);
      parts.push(decoder.decode(chunk.value, { stream: true }));
      if (Date.now() - shownAt >= 250) {
        shownAt = Date.now();
        try { onProgress?.(`工作台原件已读取 ${(bytes / 1024 / 1024).toFixed(2)} MB（可取消）`); } catch { /* display only */ }
      }
    }
    if (Date.now() - started >= 600_000) throw new Error('工作台原件读取超过总预算，本次未生成备份');
    parts.push(decoder.decode());
    const archive: unknown = JSON.parse(parts.join(''));
    assertWorkbenchArchiveEnvelope(archive);
    ctl.signal.throwIfAborted();
    return archive;
  } catch (error) {
    if (ctl.signal.aborted) throw ctl.signal.reason;
    if (error instanceof SyntaxError || error instanceof TypeError) throw new Error('工作台原件下载中断或未读完整，本次未生成备份');
    throw error;
  } finally {
    clearTimeout(totalTimer); clearTimeout(idleTimer); detach();
    if (reader) {
      try { await reader.cancel(); } catch { /* already closed */ }
      reader.releaseLock();
    }
  }
}

function ensureReceipt(result: Record<string, unknown>, archive: WorkbenchOriginalsManifestV1): void {
  if (result.ok !== true || result.digest !== archive.manifestDigest || result.fileCount !== archive.fileCount
    || result.totalBytes !== archive.totalBytes) throw new Error('服务器未完整确认工作台原件，请保留备份后重试');
}

/** No production writes: stage and hash-check all original bytes before local or cloud import starts. */
export async function prepareWorkbenchOriginalsRestore(value: unknown, post: Post, onProgress?: (text: string) => void): Promise<WorkbenchOriginalsManifestV1> {
  assertWorkbenchArchiveEnvelope(value);
  const archive = value;
  const capability = await post({ part: 'capabilities' });
  if (capability.ok !== true || capability.workbenchOriginalsProtocol !== 1) {
    throw new Error('服务器尚不支持工作台完整原件恢复，请先更新服务端；尚未恢复任何设置');
  }
  const header = { ...archive, files: archive.files.map(({ data: _data, ...descriptor }) => descriptor) };
  const started = await post({ part: 'workbench-originals', action: 'begin', header });
  if (started.ok !== true || started.digest !== archive.manifestDigest || !Array.isArray(started.received)
    || started.received.length !== archive.files.length) throw new Error('工作台原件暂存回执不完整，尚未恢复任何设置');
  for (let index = 0; index < archive.files.length; index++) {
    const file: WorkbenchOriginalFileV1 = archive.files[index];
    const received: unknown = started.received[index];
    if (!count(received) || received > file.bytes) throw new Error('工作台暂存进度无效，尚未恢复任何设置');
    let offset = received;
    // At most one decoded original is held; chunks never exceed 384 KiB on the wire before base64.
    const raw = atob(file.data);
    while (offset < raw.length) {
      onProgress?.(`正在暂存工作台原件 ${index + 1}/${archive.files.length}（${offset}/${raw.length} 字节）…`);
      const end = Math.min(raw.length, offset + CHUNK_BYTES);
      const body = { part: 'workbench-originals', action: 'upload', digest: archive.manifestDigest, index, offset, data: btoa(raw.slice(offset, end)) };
      let result: Record<string, unknown>;
      try { result = await post(body); }
      catch (error) {
        // Only retry an uncertain transport outcome. Explicit server rejection must not be retried.
        if (error instanceof ServerRestoreError) throw error;
        result = await post(body);
      }
      if (result.ok !== true || result.digest !== archive.manifestDigest || result.index !== index || result.received !== end) {
        throw new Error('工作台原件分块尚未确认，尚未恢复任何设置；重试会从已暂存位置继续');
      }
      offset = end;
    }
  }
  onProgress?.('正在核验工作台全部原件与目标冲突…');
  const checked = await post({ part: 'workbench-originals', action: 'check', digest: archive.manifestDigest });
  ensureReceipt(checked, archive);
  if (checked.ready !== true) throw new Error('工作台原件尚未通过完整检查，尚未恢复任何设置');
  return archive;
}

export async function finishWorkbenchOriginalsRestore(archive: WorkbenchOriginalsManifestV1, post: Post): Promise<{ added: number; warnings: string[] }> {
  const receipt = await post({ part: 'workbench-originals', action: 'finish', digest: archive.manifestDigest });
  ensureReceipt(receipt, archive);
  if (receipt.complete !== true || !count(receipt.addedFiles) || !count(receipt.addedProjects)
    || !count(receipt.pausedAutomations) || !count(receipt.preservedSettings)) throw new Error('工作台原件未收到完整落盘回执，请保留备份后重试');
  const warnings: string[] = [];
  if (receipt.pausedAutomations) warnings.push(`工作台 ${receipt.pausedAutomations} 个恢复项目的自动档已暂停，可检查后手动开启`);
  if (receipt.preservedSettings) warnings.push(`工作台保留了当前 ${receipt.preservedSettings} 项已有设置值`);
  return { added: receipt.addedFiles + receipt.addedProjects, warnings };
}
