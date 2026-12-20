import { safeChatArtifactName } from './chatArtifacts.ts';

export const CHAT_FILE_TEXT_CAP = 12_000;
export const CHAT_FILE_TOTAL_TEXT_CAP = 36_000;
export const CHAT_FILE_TEXT_READ_BYTES = 96 * 1024;
export const CHAT_FILE_ZIP_CAP_BYTES = 12 * 1024 * 1024;
export const CHAT_FILE_ZIP_ENTRY_COUNT_CAP = 512;
export const CHAT_FILE_ZIP_SELECTED_ENTRY_CAP = 120;
export const CHAT_FILE_ZIP_ENTRY_BYTES_CAP = 2 * 1024 * 1024;
export const CHAT_FILE_ZIP_TEXT_BYTES_CAP = 6 * 1024 * 1024;
export const CHAT_FILE_ZIP_RATIO_CAP = 200;
export const CHAT_FILE_ACCEPT = '*/*';

/** SVG 是可读、可直接渲染的源码文件，不走位图压缩；双看 MIME 与扩展名防浏览器/系统误报类型。 */
export function isRasterChatImageFile(file: Pick<File, 'name' | 'type'>): boolean {
  const mime = String(file.type || '').toLowerCase();
  const name = String(file.name || '');
  return mime.startsWith('image/') && mime !== 'image/svg+xml' && !/\.svgz?$/i.test(name);
}

export interface ChatFileReadResult {
  name: string;
  size: number;
  kind: string;
  language: string;
  content: string;
  extracted: boolean;
  truncated: boolean;
  note: string;
  downloadName: string;
}

function extensionOf(name: string): string {
  return name.toLowerCase().match(/\.([a-z0-9]{1,12})$/)?.[1] || '';
}

function decodeXmlEntities(text: string): string {
  return text.replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

function xmlText(xml: string, paragraphPattern = /<\/(?:w:p|a:p|text:p)>/gi): string {
  return decodeXmlEntities(xml
    .replace(paragraphPattern, '\n')
    .replace(/<(?:w:tab|text:tab)[^>]*\/?\s*>/gi, '\t')
    .replace(/<w:br[^>]*\/?\s*>/gi, '\n')
    .replace(/<[^>]+>/g, ''))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function capContent(content: string, maxChars: number): { content: string; truncated: boolean } {
  const cap = Math.max(0, Math.min(CHAT_FILE_TEXT_CAP, Math.floor(maxChars)));
  if (cap === 0) return { content: '', truncated: !!content };
  if (content.length <= cap) return { content, truncated: false };
  const suffix = '\n\n【正文到达本次读取上限，后面未发送】';
  return { content: `${content.slice(0, Math.max(0, cap - suffix.length))}${suffix}`.slice(0, cap), truncated: true };
}

type ZipEntryMeta = { compressed: number; uncompressed: number; method: number; localOffset: number };

function inspectSafeZipDirectory(buffer: ArrayBuffer): Map<string, ZipEntryMeta> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const min = Math.max(0, bytes.length - 65_557);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= min; i--) {
    if (view.getUint32(i, true) !== 0x06054b50) continue;
    const commentBytes = view.getUint16(i + 20, true);
    if (i + 22 + commentBytes === bytes.length) { eocd = i; break; }
  }
  if (eocd < 0 || eocd + 22 > bytes.length) throw new Error('压缩文件目录不完整，本机没有展开正文');
  if (view.getUint16(eocd + 4, true) !== 0 || view.getUint16(eocd + 6, true) !== 0) throw new Error('分卷压缩文件不支持，本机没有展开正文');
  const diskEntries = view.getUint16(eocd + 8, true);
  const entries = view.getUint16(eocd + 10, true);
  const directoryBytes = view.getUint32(eocd + 12, true);
  const directoryOffset = view.getUint32(eocd + 16, true);
  if (entries === 0xffff || directoryBytes === 0xffffffff || directoryOffset === 0xffffffff) {
    throw new Error('这份 Office 文件使用了超大 ZIP64 目录，本机没有展开正文');
  }
  if (diskEntries !== entries) throw new Error('分卷压缩文件不支持，本机没有展开正文');
  if (entries > CHAT_FILE_ZIP_ENTRY_COUNT_CAP) throw new Error(`压缩包条目超过${CHAT_FILE_ZIP_ENTRY_COUNT_CAP}个，本机没有展开正文`);
  if (directoryOffset + directoryBytes > bytes.length) throw new Error('压缩文件目录越界，本机没有展开正文');
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const out = new Map<string, ZipEntryMeta>();
  let cursor = directoryOffset;
  for (let index = 0; index < entries; index++) {
    if (cursor + 46 > directoryOffset + directoryBytes || view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error('压缩文件目录条目损坏，本机没有展开正文');
    }
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const compressed = view.getUint32(cursor + 20, true);
    const uncompressed = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    if (compressed === 0xffffffff || uncompressed === 0xffffffff || localOffset === 0xffffffff) throw new Error('ZIP64 条目不支持，本机没有展开正文');
    const end = cursor + 46 + nameLength + extraLength + commentLength;
    if (end > directoryOffset + directoryBytes) throw new Error('压缩文件目录条目越界，本机没有展开正文');
    if ((flags & 0x1) !== 0) throw new Error('加密 Office 文件不能在本机展开正文');
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength)).replace(/\\/g, '/');
    if (out.has(name)) throw new Error('压缩文件含重复路径，本机没有展开正文');
    out.set(name, { compressed, uncompressed, method, localOffset });
    cursor = end;
  }
  return out;
}

type ZipBudget = { bytes: number; entries: number };

async function streamZipEntry(buffer: ArrayBuffer, meta: ZipEntryMeta, maxBytes: number): Promise<string> {
  const view = new DataView(buffer);
  if (meta.localOffset + 30 > buffer.byteLength || view.getUint32(meta.localOffset, true) !== 0x04034b50) {
    throw new Error('压缩正文的本地目录损坏，本机没有展开正文');
  }
  const localFlags = view.getUint16(meta.localOffset + 6, true);
  const localMethod = view.getUint16(meta.localOffset + 8, true);
  const nameLength = view.getUint16(meta.localOffset + 26, true);
  const extraLength = view.getUint16(meta.localOffset + 28, true);
  const dataStart = meta.localOffset + 30 + nameLength + extraLength;
  const dataEnd = dataStart + meta.compressed;
  if ((localFlags & 0x1) !== 0 || localMethod !== meta.method || dataEnd > buffer.byteLength) {
    throw new Error('压缩正文目录不一致，本机没有展开正文');
  }
  let stream: ReadableStream<Uint8Array> = new Blob([buffer.slice(dataStart, dataEnd)]).stream();
  if (meta.method === 8) {
    if (typeof DecompressionStream === 'undefined') throw new Error('当前浏览器不支持安全流式解压，可另存为TXT再发');
    // lib.dom gives Blob streams and DecompressionStream different ArrayBuffer
    // generic bounds even though both exchange the same Uint8Array chunks.
    stream = stream.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  } else if (meta.method !== 0) throw new Error(`不支持压缩算法 ${meta.method}，本机没有展开正文`);

  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let actualBytes = 0;
  let text = '';
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      actualBytes += chunk.value.byteLength;
      if (actualBytes > maxBytes) {
        await reader.cancel('zip-entry-cap');
        throw new Error('压缩正文实际展开超过安全上限，本机已停止读取');
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
  if (actualBytes !== meta.uncompressed) throw new Error('压缩条目声明大小与实际不符，本机没有采用正文');
  return text + decoder.decode();
}

async function readZipEntry(buffer: ArrayBuffer, directory: Map<string, ZipEntryMeta>, name: string, budget: ZipBudget): Promise<string> {
  const meta = directory.get(name);
  if (!meta) return '';
  if (meta.uncompressed > CHAT_FILE_ZIP_ENTRY_BYTES_CAP) throw new Error('单个压缩正文超过2MB，本机没有展开正文');
  if (meta.uncompressed > 0 && (meta.compressed === 0 || meta.uncompressed / meta.compressed > CHAT_FILE_ZIP_RATIO_CAP)) {
    throw new Error('压缩正文压缩比异常，本机没有展开正文');
  }
  if (budget.entries + 1 > CHAT_FILE_ZIP_SELECTED_ENTRY_CAP) throw new Error(`需读取的正文条目超过${CHAT_FILE_ZIP_SELECTED_ENTRY_CAP}个，本机没有展开正文`);
  if (budget.bytes + meta.uncompressed > CHAT_FILE_ZIP_TEXT_BYTES_CAP) throw new Error('需解压的正文累计超过6MB，本机没有展开正文');
  budget.entries += 1;
  const declaredSlackCap = Math.max(64 * 1024, meta.uncompressed + 64 * 1024);
  const text = await streamZipEntry(buffer, meta, Math.min(CHAT_FILE_ZIP_ENTRY_BYTES_CAP, CHAT_FILE_ZIP_TEXT_BYTES_CAP - budget.bytes, declaredSlackCap));
  budget.bytes += meta.uncompressed;
  return text;
}

async function unzipText(file: File, ext: string, maxChars: number): Promise<string> {
  if (file.size > CHAT_FILE_ZIP_CAP_BYTES) throw new Error('文件超过12MB，本机没有展开正文');
  const buffer = await file.arrayBuffer();
  const directory = inspectSafeZipDirectory(buffer);
  const budget: ZipBudget = { bytes: 0, entries: 0 };
  const enough = (text: string) => text.length >= Math.max(1, maxChars) + 1024;
  if (ext === 'docx') {
    const xml = await readZipEntry(buffer, directory, 'word/document.xml', budget);
    return xml ? xmlText(xml) : '';
  }
  if (ext === 'pptx') {
    const names = [...directory.keys()].filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort((a, b) => Number(a.match(/slide(\d+)/i)?.[1] || 0) - Number(b.match(/slide(\d+)/i)?.[1] || 0));
    const slides: string[] = [];
    for (let i = 0; i < names.length; i++) {
      const xml = await readZipEntry(buffer, directory, names[i], budget);
      if (xml) slides.push(`【第${i + 1}页】\n${xmlText(xml, /<\/a:p>/gi)}`);
      if (enough(slides.join('\n\n'))) break;
    }
    return slides.join('\n\n');
  }
  if (ext === 'xlsx') {
    const sharedXml = await readZipEntry(buffer, directory, 'xl/sharedStrings.xml', budget);
    const shared = sharedXml ? [...sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/gi)].map((match) => xmlText(match[1], /$^/g)) : [];
    const names = [...directory.keys()].filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
      .sort((a, b) => Number(a.match(/sheet(\d+)/i)?.[1] || 0) - Number(b.match(/sheet(\d+)/i)?.[1] || 0));
    const sheets: string[] = [];
    for (let i = 0; i < names.length; i++) {
      const xml = await readZipEntry(buffer, directory, names[i], budget);
      if (!xml) continue;
      const rows: string[] = [];
      for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gi)) {
        const cells: string[] = [];
        for (const cell of row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/gi)) {
          const type = /\bt="([^"]+)"/i.exec(cell[1])?.[1] || '';
          const raw = /<v\b[^>]*>([\s\S]*?)<\/v>/i.exec(cell[2])?.[1]
            ?? /<t\b[^>]*>([\s\S]*?)<\/t>/i.exec(cell[2])?.[1]
            ?? '';
          const value = type === 's' ? (shared[Number(raw)] || raw) : decodeXmlEntities(raw);
          cells.push(value.trim());
        }
        if (cells.some(Boolean)) rows.push(cells.join('\t'));
      }
      if (rows.length) sheets.push(`【工作表${i + 1}】\n${rows.join('\n')}`);
      if (enough(sheets.join('\n\n'))) break;
    }
    return sheets.join('\n\n');
  }
  return '';
}

const TEXT_EXTENSIONS = new Set(['txt', 'csv', 'md', 'markdown', 'json', 'jsonl', 'log', 'yaml', 'yml', 'ini', 'toml', 'xml', 'html', 'htm', 'svg', 'tsx', 'ts', 'jsx', 'js', 'mjs', 'cjs', 'py', 'css', 'scss', 'sql', 'java', 'kt', 'swift', 'go', 'rs', 'sh', 'ps1', 'rtf', 'vcf', 'ics']);
const LANGUAGE_BY_EXTENSION: Record<string, string> = { markdown: 'md', jsonl: 'json', yml: 'yaml', htm: 'html', mjs: 'js', cjs: 'js', scss: 'css', vcf: 'vcard' };

export async function readChatFile(file: File, maxChars = CHAT_FILE_TEXT_CAP): Promise<ChatFileReadResult> {
  const name = safeChatArtifactName(file.name || '未命名文件', '未命名文件');
  const ext = extensionOf(name);
  let content = '';
  let kind = ext ? ext.toUpperCase() : (file.type || '文件');
  let language = LANGUAGE_BY_EXTENSION[ext] || ext || 'text';
  let note = '';
  let downloadName = name;
  if (maxChars <= 0) {
    return {
      name, size: Math.max(0, file.size || 0), kind, language, content: '', extracted: false,
      truncated: file.size > 0,
      note: '本条消息的附件正文合计已到36,000字；只发送了这个文件的名称和大小',
      downloadName,
    };
  }
  try {
    if (TEXT_EXTENSIONS.has(ext) || file.type.startsWith('text/')) {
      content = await file.slice(0, CHAT_FILE_TEXT_READ_BYTES).text();
      kind = /^(?:html?|svg)$/.test(ext) ? '可预览网页/图形' : '文本/数据';
    } else if (/^(?:docx|xlsx|pptx)$/.test(ext)) {
      content = await unzipText(file, ext, maxChars);
      kind = ext === 'docx' ? 'Word正文' : ext === 'xlsx' ? 'Excel单元格' : 'PowerPoint文字';
      language = 'text';
      downloadName = `${name}.txt`;
      note = '已在本机提取文字；原排版、公式、图片和批注没有送进角色窗口';
    } else {
      note = /^(?:pdf|doc|xls|ppt)$/.test(ext)
        ? '目前只收到文件名和大小，尚不能可靠提取这类文件正文；可另存为 TXT、DOCX、XLSX 或 PPTX 再发'
        : '目前只收到文件名和大小；这类二进制文件没有塞进模型上下文，以免损坏历史或意外烧额度';
    }
  } catch (error) {
    note = error instanceof Error ? error.message : '文件读取失败';
  }
  const capped = capContent(content, maxChars);
  return {
    name,
    size: Math.max(0, file.size || 0),
    kind,
    language,
    content: capped.content,
    extracted: !!capped.content,
    truncated: capped.truncated,
    note,
    downloadName,
  };
}

export function formatChatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes >= 10 * 1024 ? 0 : 1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function chatFileMessage(result: ChatFileReadResult): string {
  const header = `【附件：${result.name} · ${result.kind} · ${formatChatFileSize(result.size)}】`;
  const notes = [result.note, result.truncated ? '正文已按单文件上限截取' : ''].filter(Boolean).map((line) => `（${line}）`);
  if (!result.content) return [header, ...notes].join('\n');
  const longestLeadingRun = result.content.split(/\r?\n/).reduce((max, line) => {
    const run = /^[ \t]{0,3}(~+)/.exec(line)?.[1].length || 0;
    return Math.max(max, run);
  }, 0);
  const marker = '~'.repeat(Math.max(4, longestLeadingRun + 1));
  const info = `${result.language || 'text'} filename="${safeChatArtifactName(result.downloadName)}"`;
  return [header, ...notes, `${marker}${info}\n${result.content}\n${marker}`].join('\n');
}
