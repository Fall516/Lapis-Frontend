import { linkExportAbort } from './backupExportRun.ts';
import { reportBackupReadFailure } from './clientErrorReport.ts';

export const SERVER_BACKUP_FIRST_BYTE_MS = 60_000;
export const SERVER_BACKUP_IDLE_MS = 30_000;
// 与云端完整备份一致给活跃传输十分钟；静默连接仍由首字节/空闲预算及时结束。
export const SERVER_BACKUP_TOTAL_MS = 600_000;
// 64MiB 原件最坏 JSON 转义约六倍，加库存/编码封装余量；不按压缩体积判断。
const MAX_JSON_BYTES = 512 * 1024 * 1024;

/** 活跃慢流不中途误判为闲置；仍有首字节、空闲和绝对总预算，正文必须完整解析。 */
export async function readServerBackupFiles(
  signal: AbortSignal,
  onProgress?: (stage: string) => void,
): Promise<any> {
  const ctl = new AbortController();
  const detach = linkExportAbort(signal, ctl);
  const started = Date.now();
  const abort = (message: string) => ctl.abort(new Error(message));
  const totalTimer = setTimeout(() => abort('服务器文件读取超过总预算 600 秒，本次未生成备份；请检查网络后重试'), SERVER_BACKUP_TOTAL_MS);
  let idleTimer = setTimeout(() => abort('服务器文件等待首字节超过 60 秒，本次未生成备份'), SERVER_BACKUP_FIRST_BYTE_MS);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let lastProgress = 0;
  let bytes = 0;
  let receivedHeaders = false;
  let firstByteMs = -1;
  const progress = () => {
    const now = Date.now();
    if (now - lastProgress < 250 && lastProgress) return;
    lastProgress = now;
    try { onProgress?.(`服务器文件已读取 ${(bytes / 1024 / 1024).toFixed(2)} MB（仍在接收，可取消）`); } catch { /* 展示失败不影响原件。 */ }
  };
  try {
    ctl.signal.throwIfAborted();
    const response = await fetch('/api/server-backup/files', { signal: ctl.signal });
    receivedHeaders = true;
    if (!response.ok) throw new Error(`/api/server-backup/files 返回 HTTP ${response.status}`);
    if (!response.body) throw new Error('服务器文件响应缺少正文，本次未生成备份');
    reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const parts: string[] = [];
    for (;;) {
      const chunk = await reader.read();
      ctl.signal.throwIfAborted();
      if (chunk.done) break;
      if (!chunk.value.byteLength) continue;
      if (firstByteMs < 0) firstByteMs = Math.max(0, Date.now() - started);
      bytes += chunk.value.byteLength;
      if (bytes > MAX_JSON_BYTES) throw new Error('服务器文件响应超过完整备份接收上限，本次未生成备份');
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => abort('服务器文件连续 30 秒没有收到新数据，本次未生成备份；请检查网络后重试'), SERVER_BACKUP_IDLE_MS);
      parts.push(decoder.decode(chunk.value, { stream: true }));
      progress();
    }
    if (Date.now() - started >= SERVER_BACKUP_TOTAL_MS) throw new Error('服务器文件读取超过总预算 600 秒，本次未生成备份');
    parts.push(decoder.decode());
    const result = JSON.parse(parts.join(''));
    ctl.signal.throwIfAborted();
    return result;
  } catch (error) {
    if (!signal.aborted) reportBackupReadFailure('files', Date.now() - started, bytes, receivedHeaders, firstByteMs);
    if (ctl.signal.aborted) throw ctl.signal.reason;
    if (error instanceof SyntaxError || error instanceof TypeError) {
      throw new Error('服务器文件下载中断或未读完整，本次未生成备份；请保持页面打开，网络恢复后重新导出');
    }
    throw error;
  } finally {
    clearTimeout(totalTimer);
    clearTimeout(idleTimer);
    detach();
    if (reader) {
      try { await reader.cancel(); } catch { /* 网络中止已使 reader 关闭。 */ }
      reader.releaseLock();
    }
  }
}
