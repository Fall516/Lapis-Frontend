// 大件上行通道（客户端）：与 GitHub 设备完整包同一种“start → 逐块带 sha256 → finish”分片上传，
// 服务器按内容摘要寻址、进度落盘。每块请求独立计时：一块 20 秒没被确认才算这次失败，
// 已确认的块永久保留，下次从服务器报告的缺块续传。这里只运送字节，不判断送达/派发。
// 分块与每块摘要在装件时一次算好：页面与后台 worker（public/wearable-sw.js 的 runUploadPlan）
// 执行同一份计划、同一套失败分类，合同测试逐条比对两边的请求序列。
import {
  containsUploadBlobRefText, decodeBase64, encodeBase64, formatUploadBlobRef, mapJsonStrings, parseCanonicalImageDataUrl,
} from '../../shared/uploadBlobRef.mjs';

export const UPLOAD_BLOB_STALL_MS = 20_000;
/** 与服务器 UPLOAD_BLOB_CHUNK_BYTES 一致；服务器报出别的块大小时这次不走通道。 */
export const UPLOAD_BLOB_CHUNK_BYTES = 256 * 1024;
/** 单张图 base64 小于这个长度的留在原件里内联，省几次往返。 */
const MIN_EXTRACT_BASE64_CHARS = 32 * 1024;

export type UploadBlobChunk = { index: number; sha256: string; bytes: Uint8Array };
export type UploadBlobPart = { sha256: string; mime: string; bytes: Uint8Array; chunkBytes: number; chunks: UploadBlobChunk[] };
export type StagedUpload = { wireBody: string; blobs: UploadBlobPart[]; totalBytes: number };
export type UploadProgress = { sentBytes: number; totalBytes: number };
/**
 * unavailable：服务器没有这条通道或不认这份线上编码（404/405/422/501、块大小不符）——换整包；
 * rejected：服务器拒收（400/413 等：盘满、权限、校验）——有次数上限后换整包；
 * network：超时/断线/5xx/429/鉴权——已确认的块保留，稍后续传；
 * cancelled：原件已不需要发送。
 */
export type UploadFailureKind = 'unavailable' | 'rejected' | 'network' | 'cancelled';
export type UploadOutcome = { ok: true } | { ok: false; kind: UploadFailureKind; status?: number };

export function classifyUploadStatus(status: number): Exclude<UploadFailureKind, 'cancelled'> {
  if (status === 404 || status === 405 || status === 422 || status === 501) return 'unavailable';
  if (status === 401 || status === 403 || status === 408 || status === 429 || status >= 500) return 'network';
  return 'rejected';
}

export async function digestHex(data: ArrayBuffer | Uint8Array): Promise<string> {
  // 仍在用的 HTTP 入口没有 SubtleCrypto；同一份字节改用已锁版本的浏览器实现，服务器照样逐块与整体复核。
  if (typeof globalThis.crypto?.subtle?.digest !== 'function') {
    const { sha256 } = await import('js-sha256');
    return sha256(data);
  }
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', data as BufferSource));
  return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function planUploadPart(mime: string, bytes: Uint8Array): Promise<UploadBlobPart> {
  const chunks: UploadBlobChunk[] = [];
  for (let index = 0; index * UPLOAD_BLOB_CHUNK_BYTES < bytes.byteLength; index++) {
    const chunk = bytes.subarray(index * UPLOAD_BLOB_CHUNK_BYTES, (index + 1) * UPLOAD_BLOB_CHUNK_BYTES);
    chunks.push({ index, sha256: await digestHex(chunk), bytes: chunk });
  }
  return { sha256: await digestHex(bytes), mime, bytes, chunkBytes: UPLOAD_BLOB_CHUNK_BYTES, chunks };
}

/**
 * 原件 { payload } → 线上信封 { payload(附件换成引用), uploadBlobRefs }。
 * 只提取解码再编码逐字相同的规范图片 data URL；服务器还原后与原件逐字一致。没有可提取的返回 null。
 * 原件里已有引用前缀的文字时整件不提取，照旧整包。
 */
export async function stageUploadBody(body: string): Promise<StagedUpload | null> {
  let parsed: any;
  try { parsed = JSON.parse(body); } catch { return null; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.hasOwn(parsed, 'uploadBlobRefs')) return null;
  if (containsUploadBlobRefText(parsed)) return null;
  const candidates = new Map<string, { mime: string; bytes: Uint8Array }>();
  mapJsonStrings(parsed, (text) => {
    if (text.length < MIN_EXTRACT_BASE64_CHARS || candidates.has(text)) return text;
    const image = parseCanonicalImageDataUrl(text);
    if (!image) return text;
    const bytes = decodeBase64(image.base64);
    if (encodeBase64(bytes) === image.base64) candidates.set(text, { mime: image.mime, bytes });
    return text;
  });
  if (!candidates.size) return null;
  const refs = new Map<string, string>();
  const blobs = new Map<string, UploadBlobPart>();
  for (const [text, { mime, bytes }] of candidates) {
    const part = await planUploadPart(mime, bytes);
    refs.set(text, formatUploadBlobRef({ mime, sha256: part.sha256, bytes: bytes.byteLength }));
    if (!blobs.has(part.sha256)) blobs.set(part.sha256, part);
  }
  const wire = mapJsonStrings(parsed, (text) => refs.get(text) ?? text);
  const parts = [...blobs.values()];
  return {
    wireBody: JSON.stringify({ ...wire, uploadBlobRefs: parts.map((part) => part.sha256) }),
    blobs: parts,
    totalBytes: parts.reduce((sum, part) => sum + part.bytes.byteLength, 0),
  };
}

class UploadStepError extends Error {
  readonly kind: Exclude<UploadFailureKind, 'cancelled'>;
  readonly status?: number;
  constructor(kind: Exclude<UploadFailureKind, 'cancelled'>, status?: number) { super(kind); this.kind = kind; this.status = status; }
}

async function stallBounded(fetcher: typeof fetch, url: string, init: RequestInit, stallMs: number): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('upload stalled', 'TimeoutError')), stallMs);
  try {
    let response: Response;
    try { response = await fetcher(url, { ...init, signal: controller.signal }); }
    catch { throw new UploadStepError('network'); }
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new UploadStepError(classifyUploadStatus(response.status), response.status);
    // 旧服务器的页面兜底会对未知口回 200 HTML：不是本通道的 JSON 就当作没有通道。
    if (!data || data.ok !== true) throw new UploadStepError('unavailable', response.status);
    return data;
  } finally { clearTimeout(timer); }
}

/**
 * 把一件附件送到服务器并确认整体校验通过。onProgress 只在服务器确认后回报，数字就是服务器手里的真实字节；
 * beforeRequest 在每个请求发出前调用（调用方据此续上“正在进展”的计时）。
 */
export async function uploadBlob(fetcher: typeof fetch, part: UploadBlobPart, opts: {
  stallMs?: number; onProgress?: (confirmedBytes: number) => void; stillWanted?: () => boolean; beforeRequest?: () => void;
} = {}): Promise<UploadOutcome> {
  const stallMs = opts.stallMs ?? UPLOAD_BLOB_STALL_MS;
  const wanted = opts.stillWanted ?? (() => true);
  const step = (url: string, init: RequestInit) => { opts.beforeRequest?.(); return stallBounded(fetcher, url, init, stallMs); };
  try {
    const started = await step('/api/upload-blob/start', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-blob-sha256': part.sha256 },
      body: JSON.stringify({ sha256: part.sha256, totalBytes: part.bytes.byteLength, mime: part.mime }),
    });
    if (started.complete === true) { opts.onProgress?.(part.bytes.byteLength); return { ok: true }; }
    if (Number(started.chunkBytes) !== part.chunkBytes || Number(started.totalChunks) !== part.chunks.length) {
      return { ok: false, kind: 'unavailable', status: 200 };
    }
    const have = new Set<number>(Array.isArray(started.have) ? started.have.filter(Number.isSafeInteger) : []);
    let confirmed = part.chunks.filter((chunk) => have.has(chunk.index)).reduce((sum, chunk) => sum + chunk.bytes.byteLength, 0);
    opts.onProgress?.(confirmed);
    for (const chunk of part.chunks) {
      if (have.has(chunk.index)) continue;
      if (!wanted()) return { ok: false, kind: 'cancelled' };
      await step('/api/upload-blob/chunk', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream', 'x-blob-sha256': part.sha256,
          'x-chunk-index': String(chunk.index), 'x-chunk-sha256': chunk.sha256 },
        body: chunk.bytes as BodyInit,
      });
      confirmed += chunk.bytes.byteLength;
      opts.onProgress?.(confirmed);
    }
    if (!wanted()) return { ok: false, kind: 'cancelled' };
    const finished = await step('/api/upload-blob/finish', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-blob-sha256': part.sha256 },
      body: JSON.stringify({ sha256: part.sha256 }),
    });
    return finished.complete === true ? { ok: true } : { ok: false, kind: 'unavailable', status: 200 };
  } catch (error) {
    if (error instanceof UploadStepError) return { ok: false, kind: error.kind, status: error.status };
    return { ok: false, kind: 'network' };
  }
}
