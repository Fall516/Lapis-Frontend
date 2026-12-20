// ── 八一四·备份压缩封装（叶子模块，兼容旧 .json）──
// 备份内容以 JSON 文本/base64 为主，gzip 通常能把几十 MB 压到原来的很小一部分。
// 浏览器原生流式压缩不会先拼一条新的巨型字符串；不支持 CompressionStream 的旧浏览器
// 自动退回原来的 .json，完整性优先。读取时看 gzip 魔数而不是只信扩展名，新旧文件都能恢复。

export interface PreparedBackupArchive {
  blob: Blob;
  compressed: boolean;
  rawBytes: number;
  savedBytes: number;
  compressionSkippedReason?: 'unsupported' | 'low-benefit' | 'failed';
}

export interface PrepareBackupArchiveOptions {
  /** 大包先抽样；图片等已压缩内容占比高时直接写出，避免手机为少量收益压很多分钟。 */
  speedFirst?: boolean;
  signal?: AbortSignal;
}

const SPEED_FIRST_MIN_BYTES = 16 * 1024 * 1024;
const SAMPLE_BYTES = 256 * 1024;
const LOW_BENEFIT_RATIO = 0.62;

async function gzipBlob(blob: Blob, signal?: AbortSignal): Promise<Blob> {
  signal?.throwIfAborted();
  const stream = blob.stream().pipeThrough(new CompressionStream('gzip'), { signal });
  return new Response(stream).blob();
}

async function compressionIsLowBenefit(blob: Blob, signal?: AbortSignal): Promise<boolean> {
  if (blob.size < SPEED_FIRST_MIN_BYTES) return false;
  const maxStart = Math.max(0, blob.size - SAMPLE_BYTES);
  const starts = [0, Math.round(maxStart / 3), Math.round(maxStart * 2 / 3), maxStart];
  const ratios: number[] = [];
  for (const start of [...new Set(starts)]) {
    signal?.throwIfAborted();
    const sample = blob.slice(start, Math.min(blob.size, start + SAMPLE_BYTES));
    if (!sample.size) continue;
    const compressed = await gzipBlob(sample, signal);
    ratios.push(compressed.size / sample.size);
  }
  // 旧口径“任一片压不动就跳过”会把混合包误判：角色包里只要某个采样点恰好落在一张
  // JPEG/base64 原图上，就会放弃其余几十 MB 高度可压缩的记忆与聊天 JSON，结果反而比整库
  // 的 gzip 包更大。按四个代表区段的平均收益判断，纯原图包仍秒跳过，混合包则正常压缩。
  return ratios.length > 0
    && ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length >= LOW_BENEFIT_RATIO;
}

const hasGzipMagic = async (blob: Blob): Promise<boolean> => {
  if (blob.size < 2) return false;
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  return head[0] === 0x1f && head[1] === 0x8b;
};

export async function prepareBackupArchive(
  jsonBlob: Blob,
  onProgress?: (stage: string) => void,
  options: PrepareBackupArchiveOptions = {},
): Promise<PreparedBackupArchive> {
  options.signal?.throwIfAborted();
  const rawBytes = jsonBlob.size;
  const Compression = globalThis.CompressionStream;
  // 只在同一浏览器也具备解压能力时生成 gzip，确保“自己导出的自己一定能恢复”。
  if (typeof Compression !== 'function' || typeof globalThis.DecompressionStream !== 'function') {
    return { blob: jsonBlob, compressed: false, rawBytes, savedBytes: rawBytes, compressionSkippedReason: 'unsupported' };
  }
  try {
    if (options.speedFirst && await compressionIsLowBenefit(jsonBlob, options.signal)) {
      options.signal?.throwIfAborted();
      onProgress?.('原图较多，已跳过低收益压缩，正在快速写出…');
      return { blob: jsonBlob, compressed: false, rawBytes, savedBytes: rawBytes, compressionSkippedReason: 'low-benefit' };
    }
    onProgress?.('正在压缩备份，减少文件体积…');
    const compressed = await gzipBlob(jsonBlob, options.signal);
    options.signal?.throwIfAborted();
    // 极小/已压缩数据偶尔会越压越大；这种情况保留原 JSON 更合算。
    if (compressed.size >= rawBytes) {
      return { blob: jsonBlob, compressed: false, rawBytes, savedBytes: rawBytes };
    }
    const blob = new Blob([compressed], { type: 'application/gzip' });
    return { blob, compressed: true, rawBytes, savedBytes: blob.size };
  } catch {
    // 用户取消必须向上传递，不能被“压缩失败就退回原 JSON”伪装成成功。
    options.signal?.throwIfAborted();
    // 压缩是体积优化，不得因为浏览器实现差异阻断完整备份。
    return { blob: jsonBlob, compressed: false, rawBytes, savedBytes: rawBytes, compressionSkippedReason: 'failed' };
  }
}

export async function readBackupFile(blob: Blob, options: { signal?: AbortSignal } = {}): Promise<string> {
  const { signal } = options;
  signal?.throwIfAborted();
  const gzip = await hasGzipMagic(blob);
  signal?.throwIfAborted();
  if (!gzip) {
    const text = await blob.text();
    signal?.throwIfAborted();
    return text;
  }
  const Decompression = globalThis.DecompressionStream;
  if (typeof Decompression === 'function') {
    try {
      const stream = blob.stream().pipeThrough(new Decompression('gzip'), { signal });
      const text = await new Response(stream).text();
      signal?.throwIfAborted();
      return text;
    } catch {
      signal?.throwIfAborted();
      // 某些浏览器暴露接口但不支持 gzip；完整重读由同样严格验尾的兼容路径完成。
    }
  }
  try {
    const { readGzipBackupFallback } = await import('./backupGzipFallback.ts');
    signal?.throwIfAborted();
    return await readGzipBackupFallback(blob, signal);
  } catch {
    signal?.throwIfAborted();
    throw new Error('压缩备份无法解开，文件可能没有下载完整');
  }
}
