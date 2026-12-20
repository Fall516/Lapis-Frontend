// 大件上行通道的线上编码：只改线上字节，不改原件。
// 客户端把原件里的规范 base64 图片 data URL 换成内容寻址引用，附件经分片通道先到服务器；
// 服务器在接单前按引用还原，得到与原件逐字相同的 { payload }。引用只在线上信封声明的
// uploadBlobRefs 清单内生效，正文里用户恰好打出的同形文字不会被当成附件。

export const UPLOAD_BLOB_REF_PREFIX = 'pgy-blob:v1;';
export const UPLOAD_BLOB_MIMES = Object.freeze(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const REF_RE = /^pgy-blob:v1;mime=(image\/(?:png|jpeg|webp|gif));sha256=([0-9a-f]{64});bytes=([1-9]\d{0,9})$/;
const DATA_URL_RE = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]*={0,2})$/;

export function formatUploadBlobRef({ mime, sha256, bytes }) {
  return `${UPLOAD_BLOB_REF_PREFIX}mime=${mime};sha256=${sha256};bytes=${bytes}`;
}

export function parseUploadBlobRef(value) {
  if (typeof value !== 'string' || !value.startsWith(UPLOAD_BLOB_REF_PREFIX)) return null;
  const match = REF_RE.exec(value);
  return match ? { mime: match[1], sha256: match[2], bytes: Number(match[3]) } : null;
}

/** 只认浏览器规范输出的 base64：解码后再编码必须逐字相同，否则留在原件里内联发送。 */
export function parseCanonicalImageDataUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('data:image/')) return null;
  const match = DATA_URL_RE.exec(value);
  if (!match || match[2].length % 4 !== 0 || !match[2].length) return null;
  return { mime: match[1], base64: match[2] };
}

export function encodeBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function decodeBase64(text) {
  if (typeof Buffer !== 'undefined') {
    const buffer = Buffer.from(text, 'base64');
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  }
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** 深度映射 JSON 值里的字符串；对象键序原样保留，保证 JSON.stringify 逐字可复原。
 * 用定义而不是赋值：JSON 里名为 __proto__ 的键要原样留成自有属性，不能改原型、丢键。 */
export function mapJsonStrings(value, fn) {
  if (typeof value === 'string') return fn(value);
  if (Array.isArray(value)) return value.map((item) => mapJsonStrings(item, fn));
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value)) {
      Object.defineProperty(out, key, { value: mapJsonStrings(value[key], fn), enumerable: true, writable: true, configurable: true });
    }
    return out;
  }
  return value;
}

/** 原件里是否已有引用前缀的文字；有就整件不提取，避免服务器把原话错还原成附件。 */
export function containsUploadBlobRefText(value) {
  let found = false;
  mapJsonStrings(value, (text) => {
    if (!found && text.startsWith(UPLOAD_BLOB_REF_PREFIX)) found = true;
    return text;
  });
  return found;
}

/**
 * 线上信封 { payload, uploadBlobRefs } → 原件 { payload }。
 * lookup(sha256) 返回 { mime, bytes } 或 null；缺任何一件即 ok:false，调用方必须在接单前拒绝。
 * 没有清单的信封原样返回（旧客户端与小件不受影响）。
 */
export function hydrateUploadBlobRefs(envelope, lookup) {
  if (!envelope || typeof envelope !== 'object' || !Object.hasOwn(envelope, 'uploadBlobRefs')) {
    return { ok: true, value: envelope, count: 0 };
  }
  const declared = envelope.uploadBlobRefs;
  if (!Array.isArray(declared) || !declared.length || declared.length > 64
    || declared.some((sha) => typeof sha !== 'string' || !/^[0-9a-f]{64}$/.test(sha))) {
    return { ok: false, missing: [], invalid: true };
  }
  const allowed = new Set(declared);
  const missing = new Set();
  const found = new Map();
  for (const sha of allowed) {
    const blob = lookup(sha);
    if (blob && blob.bytes && UPLOAD_BLOB_MIMES.includes(blob.mime)) found.set(sha, blob);
    else missing.add(sha);
  }
  let count = 0;
  const { uploadBlobRefs: _declared, ...rest } = envelope;
  const value = mapJsonStrings(rest, (text) => {
    const ref = parseUploadBlobRef(text);
    if (!ref || !allowed.has(ref.sha256)) return text;
    const blob = found.get(ref.sha256);
    if (!blob || blob.mime !== ref.mime || blob.bytes.byteLength !== ref.bytes) { missing.add(ref.sha256); return text; }
    count++;
    return `data:${ref.mime};base64,${encodeBase64(blob.bytes)}`;
  });
  if (missing.size) return { ok: false, missing: [...missing] };
  if (count === 0) return { ok: false, missing: [], invalid: true };
  return { ok: true, value, count };
}
