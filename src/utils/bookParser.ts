// 共读·真书解析：把用户导入的 TXT/MD/EPUB 解析成 {title, author, chapters:[{title,text}]}。
// TXT/MD 零依赖；EPUB 用 jszip 解压后读 OPF spine → 各 XHTML 去标签取正文。纯前端、离线可用。
// 一五一五批·按需装卸：jszip(~100KB min)从静态import改为parseEpub内动态import——
// 它只在「上传epub那一刻」才需要，此前却整包打进共读页chunk（119KB里占大头），
// 打开书单/读TXT的用户也在白付加载费。现在共读页瘦身约八成，epub解析首次多一拍网络
// 取chunk（浏览器缓存后不再拉），TXT/MD路径零变化。
import type { BookChapter } from './bookStore';

export interface ParsedBook { title: string; author: string; chapters: BookChapter[] }

// ── TXT / MD ──────────────────────────────────────────────
// 优先按"第X章/第X回/第X节/卷X/Chapter N"这类标题切章；一条都没命中就按长度切成均匀的"页"。
const CHAPTER_RE = /^[\s　]*(第[零一二三四五六七八九十百千0-9]+[章回节卷]|卷[零一二三四五六七八九十百千0-9]+|Chapter\s+\d+|CHAPTER\s+\d+)[\s　]*.{0,40}$/;

export function parseTextBook(raw: string, filename: string): ParsedBook {
  const text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = text.split('\n');
  const chapters: BookChapter[] = [];
  let cur: BookChapter | null = null;
  for (const line of lines) {
    if (CHAPTER_RE.test(line) && line.trim().length <= 45) {
      if (cur && cur.text.trim()) chapters.push(cur);
      cur = { title: line.trim(), text: '' };
    } else {
      if (!cur) cur = { title: '开头', text: '' };
      cur.text += line + '\n';
    }
  }
  if (cur && cur.text.trim()) chapters.push(cur);

  // 没切出多章(或只有"开头")→按 ~3000 字均匀分页，避免一整本堆成一屏
  const meaningful = chapters.filter((c) => c.title !== '开头');
  if (meaningful.length < 2) {
    const body = text.trim();
    const PAGE = 3000;
    if (body.length <= PAGE) {
      return { title: cleanTitle(filename), author: '', chapters: [{ title: '全文', text: body }] };
    }
    const paged: BookChapter[] = [];
    for (let i = 0, p = 1; i < body.length; i += PAGE, p++) {
      paged.push({ title: `第 ${p} 段`, text: body.slice(i, i + PAGE) });
    }
    return { title: cleanTitle(filename), author: '', chapters: paged };
  }
  return { title: cleanTitle(filename), author: '', chapters };
}

function cleanTitle(filename: string): string {
  return filename.replace(/\.(txt|md|epub)$/i, '').trim() || '未命名';
}

// ── EPUB ──────────────────────────────────────────────────
function stripHtml(html: string): string {
  // 去脚本/样式，块级标签换行，其余标签清空，反转义常见实体。
  let s = html.replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  s = s.replace(/<\s*(br|\/p|\/div|\/h[1-6]|\/li)\s*>/gi, '\n');
  s = s.replace(/<[^>]+>/g, '');
  s = s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
       .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  return s.replace(/\n{3,}/g, '\n\n').replace(/[ \t]+\n/g, '\n').trim();
}

function resolvePath(base: string, rel: string): string {
  // base = OPF 所在目录(可空)，rel = 相对 href。合并并规整 ../ 与 ./
  const stack = base ? base.split('/').filter(Boolean) : [];
  for (const part of rel.split('/')) {
    if (part === '..') stack.pop();
    else if (part !== '.' && part !== '') stack.push(part);
  }
  return stack.join('/');
}

/** 纯函数（可单测，三〇八〇批）：EPUB manifest 的 href 解码——合法转义正常解码，
 *  裸 %（未编码文件名）等非法转义不再抛 URIError，原文返回让 zip 按原名查档。 */
export function safeDecodeEpubHref(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export async function parseEpub(buf: ArrayBuffer, filename: string): Promise<ParsedBook> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(buf);
  const parser = new DOMParser();

  // 1) container.xml → OPF 路径
  const containerFile = zip.file('META-INF/container.xml');
  if (!containerFile) throw new Error('不是有效的 EPUB(缺 container.xml)');
  const containerXml = await containerFile.async('text');
  const opfPath = parser.parseFromString(containerXml, 'application/xml')
    .querySelector('rootfile')?.getAttribute('full-path');
  if (!opfPath) throw new Error('EPUB 缺少 OPF 入口');
  const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';

  // 2) 解析 OPF：metadata + manifest(id→href) + spine 顺序
  const opfFile = zip.file(opfPath);
  if (!opfFile) throw new Error('EPUB 缺少 OPF 文件');
  const opfDoc = parser.parseFromString(await opfFile.async('text'), 'application/xml');
  const title = opfDoc.querySelector('metadata title')?.textContent?.trim()
    || opfDoc.getElementsByTagName('dc:title')[0]?.textContent?.trim() || cleanTitle(filename);
  const author = opfDoc.querySelector('metadata creator')?.textContent?.trim()
    || opfDoc.getElementsByTagName('dc:creator')[0]?.textContent?.trim() || '';

  const idToHref: Record<string, string> = {};
  opfDoc.querySelectorAll('manifest item').forEach((it) => {
    const id = it.getAttribute('id'); const href = it.getAttribute('href');
    if (id && href) idToHref[id] = href;
  });
  const spineIds = Array.from(opfDoc.querySelectorAll('spine itemref'))
    .map((r) => r.getAttribute('idref')).filter(Boolean) as string[];

  // 3) 逐个 spine 文档 → 纯文本章节
  const chapters: BookChapter[] = [];
  for (const id of spineIds) {
    const href = idToHref[id];
    if (!href) continue;
    // 三〇八〇批：href 带裸 %（制书工具没编码的文件名如「进度100%.xhtml」）时
    // decodeURIComponent 抛 URIError，一条坏 href 曾把整本书的导入炸掉
    // （0813 真机账本 00:31 Uncaught URIError: URI malformed 实录）。
    // 解码失败退回原文名；zip 查档先解码名后原文名——两种打包习惯都认。
    const rawName = href.split('#')[0];
    const decodedName = safeDecodeEpubHref(rawName);
    const f = zip.file(resolvePath(opfDir, decodedName))
      || (decodedName !== rawName ? zip.file(resolvePath(opfDir, rawName)) : null);
    if (!f) continue;
    const html = await f.async('text');
    const doc = parser.parseFromString(html, 'text/html');
    const heading = doc.querySelector('h1,h2,h3,title')?.textContent?.trim();
    const text = stripHtml(html);
    if (text.length < 4) continue; // 跳过封面/空白页
    chapters.push({ title: heading?.slice(0, 45) || `第 ${chapters.length + 1} 章`, text });
  }
  if (!chapters.length) throw new Error('EPUB 解析出的正文为空');
  return { title, author, chapters };
}

// 统一入口：按文件后缀分派。
export async function parseBookFile(file: File): Promise<{ book: ParsedBook; format: 'txt' | 'epub' | 'md' }> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.epub')) {
    return { book: await parseEpub(await file.arrayBuffer(), file.name), format: 'epub' };
  }
  const text = await file.text();
  return { book: parseTextBook(text, file.name), format: name.endsWith('.md') ? 'md' : 'txt' };
}
