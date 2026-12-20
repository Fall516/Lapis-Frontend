// 卡文件容器解析：CHARX(zip) 与文本编码嗅探。纯字节层，无 React、无 DOM——node 测试可直跑。
// · CHARX = spec_v3 定义的 zip 包：根目录必有 card.json，内嵌资源经 `embeded://` URI 引用
//   （规范原拼写是单 d 的 embeded://，同时容错 embedded:// 与 __asset: 写法）。
// · JSON 文本文件可能是 UTF-8 / UTF-8 BOM / UTF-16 LE/BE（Windows 记事本另存常见），按 BOM +
//   NUL 分布嗅探解码，UTF-16 卡 JSON 不再被当成乱码拒收。
// 头像/背景落位（makeCardCover 压缩）归 tavernCard 侧调用者，本文件只负责"把字节和 URI 解析出来"。

import { parseTavernJsonText } from './tavern.ts';

/** 字节 → 文本：UTF-8/UTF-16 嗅探。BOM 优先；无 BOM 时按 NUL 分布猜 UTF-16（合法 JSON 不含 NUL）。 */
export function decodeTextBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      return new TextDecoder('utf-8').decode(bytes.subarray(3));
    }
    // 无 BOM 兜底：ASCII 文本的 UTF-16 形态是"每隔一个字节一个 NUL"；LE=NUL 在奇数位，BE=偶数位。
    const probe = bytes.subarray(0, Math.min(bytes.length, 256));
    let evenNul = 0, oddNul = 0;
    for (let i = 0; i < probe.length; i++) {
      if (probe[i] === 0) (i % 2 === 0 ? evenNul++ : oddNul++);
    }
    const pairs = Math.floor(probe.length / 2);
    if (pairs >= 8) {
      if (oddNul / pairs > 0.3 && oddNul > evenNul * 3) return new TextDecoder('utf-16le').decode(bytes);
      if (evenNul / pairs > 0.3 && evenNul > oddNul * 3) return new TextDecoder('utf-16be').decode(bytes);
    }
  }
  return new TextDecoder('utf-8').decode(bytes);
}

/** 读 JSON 类文本文件的统一入口：UTF-16/BOM 自动嗅探（UTF-8 BOM 由调用侧 parseTavernJsonText 兜底再剥）。 */
export async function readCardTextFile(file: Blob): Promise<string> {
  return decodeTextBytes(new Uint8Array(await file.arrayBuffer()));
}

/** 大段字节 → base64（32KB 分块防 fromCharCode 展开爆栈）。 */
export function uint8ToBase64(bytes: Uint8Array): string {
  let out = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) out += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(out);
}

const ASSET_MIME: Record<string, string> = {
  png: 'image/png', apng: 'image/apng', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  webp: 'image/webp', avif: 'image/avif', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml',
};

/** 按路径/扩展名推 MIME；识别不了给 octet-stream（资源仍可用，只是不当图渲染）。 */
export function mimeForAsset(pathOrExt: string): string {
  const name = String(pathOrExt || '');
  const ext = (name.includes('.') ? name.split('.').pop() : name)?.toLowerCase() || '';
  return ASSET_MIME[ext] || 'application/octet-stream';
}

/** 剥内嵌资源 URI → zip 内路径：规范 `embeded://`（单 d）、容错 `embedded://`/`__asset:`，反斜杠与 %XX 归一。 */
export function embeddedAssetPath(uri: string): string | null {
  const m = /^(?:embeded|embedded):\/\//i.exec(String(uri || '')) || /^__asset:/i.exec(String(uri || ''));
  if (!m) return null;
  let p = uri.slice(m[0].length);
  try { p = decodeURIComponent(p); } catch { /* 保留原始串再试 */ }
  p = p.replace(/\\/g, '/').replace(/^\/+/, '');
  return p || null;
}

export interface CharxAsset {
  bytes: Uint8Array;
  mime: string;
  /** zip 内真实路径 */
  path: string;
}

export interface CharxPackage {
  /** card.json 已解析的卡对象（V3 规范形，亦可能是 V2 卡） */
  json: any;
  /** 按 zip 内路径读资源（assets/icon/images/main.png 等） */
  readAsset: (path: string) => Promise<CharxAsset | null>;
  /** 按卡内 URI（embeded://…）读资源；不是内嵌 URI 返回 null */
  resolveAsset: (uri: string) => Promise<CharxAsset | null>;
  /** zip 内全部文件路径（诊断/兜底扫描用） */
  assetFiles: string[];
}

// ── 一〇二七加固批·CHARX 解压上限 ──
// 网上下载的卡包是不可信输入：JSZip 整包入内存再逐条 async('uint8array')，没有上限时
// 一个畸形/恶意包（巨量条目、超大资源、压缩炸弹）能把页面内存直接拉爆。取值按真卡
// 量级留足余量：整包 64MB（酒馆卡连图带资源一般 <10MB）、条目 2000、单资源解压后
// 20MB（头像/底图全尺寸 PNG 远够）、card.json 解压后 8MB（世界书大卡的 JSON 一般 <1MB）。
export const CHARX_PACKAGE_MAX_BYTES = 64 * 1024 * 1024;
export const CHARX_ENTRY_MAX_COUNT = 2000;
export const CHARX_ASSET_MAX_BYTES = 20 * 1024 * 1024;
export const CHARX_CARD_JSON_MAX_BYTES = 8 * 1024 * 1024;

/** JSZip 条目头部声明的解压后尺寸（内部字段，防御性读取；读不到返回 null 走解压后复检兜底）。 */
function zipEntryUncompressedSize(entry: any): number | null {
  const n = entry?._data?.uncompressedSize;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * 解 CHARX 卡包：zip → card.json + 资源索引。损坏/加密/无 card.json → null。
 * jszip 与 bookParser 同款动态 import：不进首屏包，导入卡时才装载。
 * 一〇二七加固批：整包/条目数/card.json 超限 → null（调用方按「卡包过大/无效」提示）；
 * 单个资源解压后超限 → readAsset 返回 null 跳过（resolveCharxVisuals 计入 ignoredAssets）。
 */
export async function extractCharxCard(buf: ArrayBuffer): Promise<CharxPackage | null> {
  try {
    if (buf.byteLength > CHARX_PACKAGE_MAX_BYTES) return null; // 整包超限：不解压直接拒
    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(buf);
    const files = Object.values(zip.files).filter((f) => !f.dir);
    if (files.length > CHARX_ENTRY_MAX_COUNT) return null; // 条目数超限
    // 规范：根目录 card.json；容错大小写、./ 前缀与被子目录再包一层的导出器。
    const cardFile = files.find((f) => f.name === 'card.json')
      || files.find((f) => f.name.toLowerCase() === 'card.json')
      // 用正则而非 '/card.json' 字面串：发布清单校验会把以 / 开头的带扩展名字面串当成站内资源引用。
      || files.find((f) => /\/card\.json$/i.test(f.name))
      || null;
    if (!cardFile) return null;
    // card.json 上限：先查头部声明尺寸，声明缺失/说谎时解压后再复检（此时字节已到手，仍不许放行）。
    const declaredJson = zipEntryUncompressedSize(cardFile);
    if (declaredJson != null && declaredJson > CHARX_CARD_JSON_MAX_BYTES) return null;
    const cardBytes = await cardFile.async('uint8array');
    if (cardBytes.byteLength > CHARX_CARD_JSON_MAX_BYTES) return null;
    const json = parseTavernJsonText(decodeTextBytes(cardBytes));
    const byName = new Map(files.map((f) => [f.name, f]));
    const readAsset = async (path: string): Promise<CharxAsset | null> => {
      const clean = String(path || '').replace(/\\/g, '/').replace(/^\/+/, '');
      const hit = byName.get(clean) || byName.get(`assets/${clean}`)
        // 卡包被子目录再包一层时（foo/card.json），资源同样带前缀——按路径尾兜底。
        || files.find((f) => f.name.endsWith(`/${clean}`));
      if (!hit) return null;
      // 单资源上限：声明尺寸已知则不进场解压；声明缺失时解压后按实际字节复检。
      const declared = zipEntryUncompressedSize(hit);
      if (declared != null && declared > CHARX_ASSET_MAX_BYTES) return null;
      const bytes = await hit.async('uint8array');
      if (bytes.byteLength > CHARX_ASSET_MAX_BYTES) return null;
      return { bytes, mime: mimeForAsset(hit.name), path: hit.name };
    };
    const resolveAsset = async (uri: string): Promise<CharxAsset | null> => {
      const path = embeddedAssetPath(uri);
      return path ? readAsset(path) : null;
    };
    return { json, readAsset, resolveAsset, assetFiles: files.map((f) => f.name) };
  } catch { return null; }
}

/** CHARX 兜底头像候选：没有 icon 资产声明时按 assets/icon/** 目录里第一张图兜底（兼容再包一层前缀）。 */
export function charxIconCandidates(pkg: CharxPackage): string[] {
  return pkg.assetFiles
    .filter((p) => /(^|\/)assets\/icon\//i.test(p) && mimeForAsset(p) !== 'application/octet-stream')
    .sort((a, b) => Number(/(^|\/)main\./i.test(b)) - Number(/(^|\/)main\./i.test(a)) || a.localeCompare(b));
}

export function charxBackgroundCandidates(pkg: CharxPackage): string[] {
  return pkg.assetFiles
    .filter((p) => /(^|\/)assets\/background\//i.test(p) && mimeForAsset(p) !== 'application/octet-stream')
    .sort((a, b) => Number(/(^|\/)main\./i.test(b)) - Number(/(^|\/)main\./i.test(a)) || a.localeCompare(b));
}
