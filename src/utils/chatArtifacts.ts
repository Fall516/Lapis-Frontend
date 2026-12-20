import { artifactFileNameFromFenceInfo, isNamedArtifactFenceInfo, restoreNamedArtifactFences, scanMarkdownCodeFences, vaultArtifactFences, type MarkdownCodeFence, type NamedArtifactVault } from './markdownFences.ts';
import { balancedHtmlBlockEnd, splitHtmlSegments, stripHtmlCommentsFromText } from './tavernCard.ts';

export interface ChatArtifact {
  name: string;
  language: string;
  mime: string;
  body: string;
  preview: 'html' | 'text';
  explicitName: boolean;
}

/** 只读取标题文字，文件名与可执行 HTML 原件保持不变。 */
export function chatArtifactTitle(artifact: ChatArtifact, html = artifact.body): string {
  if (artifact.preview === 'html') {
    // 注释/脚本里的示例字符串不是文档标题；只把 title 内容交给惰性解析器。
    const markup = htmlPreviewSource(html).replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
    const rawTitle = markup.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1];
    if (rawTitle) {
      const title = (typeof DOMParser !== 'undefined'
        ? new DOMParser().parseFromString(`<title>${rawTitle}</title>`, 'text/html').title
        : rawTitle).replace(/\s+/g, ' ').trim();
      if (title) return title;
    }
  }
  return artifact.explicitName || artifact.preview !== 'html' ? artifact.name : 'HTML 互动页';
}

export type ChatContentSegment =
  | { type: 'text'; body: string; source: string }
  | { type: 'html'; body: string; source: string; artifact: ChatArtifact; downloadable: boolean }
  | { type: 'file'; body: string; source: string; artifact: ChatArtifact };

/** “自动脚本”不只认 script 标签：很多角色页把交互写在事件属性或原生 form 里。 */
export function hasExecutableHtml(html: unknown): boolean {
  const source = String(html || '');
  return /<script\b/i.test(source)
    || /\son[a-z][\w:-]*\s*=/i.test(source)
    || /<form\b/i.test(source)
    || /\s(?:href|src|xlink:href)\s*=\s*(?:["']\s*)?javascript\s*:/i.test(source);
}

export function resolveChatHtmlRenderPolicy(input: {
  htmlRenderingEnabled: boolean;
  allowRoleBridge: boolean;
  explicitName: boolean;
  javascriptMode: 'off' | 'auto' | 'always';
  hasScript: boolean;
  gameRendering?: { html?: boolean; javascript?: 'off' | 'auto' | 'always' };
}): { renderHtml: boolean; roleBridge: boolean; javascript: boolean } {
  const roleBridge = input.allowRoleBridge && !input.explicitName;
  const renderHtml = roleBridge ? input.gameRendering?.html !== false : input.htmlRenderingEnabled;
  const gameJavascript = input.gameRendering?.javascript;
  const javascript = renderHtml && (
    roleBridge && gameJavascript ? gameJavascript === 'always' || (gameJavascript === 'auto' && input.hasScript) : (
    input.javascriptMode === 'always'
    || ((input.javascriptMode === 'auto' || roleBridge) && input.hasScript)
    )
  );
  return { renderHtml, roleBridge, javascript };
}

const LANGUAGE_EXTENSION: Record<string, string> = {
  html: 'html', htm: 'html', xml: 'xml', svg: 'svg', css: 'css', javascript: 'js', js: 'js',
  typescript: 'ts', ts: 'ts', tsx: 'tsx', jsx: 'jsx', json: 'json', jsonc: 'json', yaml: 'yaml',
  yml: 'yaml', csv: 'csv', markdown: 'md', md: 'md', text: 'txt', txt: 'txt', python: 'py', py: 'py',
  java: 'java', kotlin: 'kt', swift: 'swift', go: 'go', rust: 'rs', sql: 'sql', shell: 'sh', bash: 'sh',
  powershell: 'ps1', ps1: 'ps1', ini: 'ini', toml: 'toml', rtf: 'rtf', vcard: 'vcf', ics: 'ics',
};

const MIME_BY_EXTENSION: Record<string, string> = {
  html: 'text/html;charset=utf-8', htm: 'text/html;charset=utf-8', svg: 'image/svg+xml;charset=utf-8',
  xml: 'application/xml;charset=utf-8', css: 'text/css;charset=utf-8', js: 'text/javascript;charset=utf-8',
  ts: 'text/typescript;charset=utf-8', json: 'application/json;charset=utf-8', yaml: 'application/yaml;charset=utf-8',
  yml: 'application/yaml;charset=utf-8', csv: 'text/csv;charset=utf-8', md: 'text/markdown;charset=utf-8',
  txt: 'text/plain;charset=utf-8', py: 'text/x-python;charset=utf-8', sql: 'application/sql;charset=utf-8',
  ics: 'text/calendar;charset=utf-8', vcf: 'text/vcard;charset=utf-8', rtf: 'application/rtf',
};

export function safeChatArtifactName(value: unknown, fallback = '角色生成.txt'): string {
  const withoutControls = Array.from(String(value || ''), (char) => char.charCodeAt(0) < 32 ? '_' : char).join('');
  const clean = withoutControls
    .replace(/[<>:"/\\|?*]+/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return clean || fallback;
}

export function chatArtifactMime(name: string, language = ''): string {
  const ext = name.toLowerCase().match(/\.([a-z0-9]{1,12})$/)?.[1]
    || LANGUAGE_EXTENSION[language.toLowerCase()]
    || 'txt';
  return MIME_BY_EXTENSION[ext] || 'text/plain;charset=utf-8';
}

export function formatChatArtifactBytes(text: string): string {
  const bytes = new TextEncoder().encode(String(text || '')).byteLength;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes >= 10 * 1024 ? 0 : 1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function artifactFor(body: string, language: string, info: string, html: boolean): ChatArtifact {
  const lang = (language || (html ? 'html' : 'text')).replace(/^file:/i, '').toLowerCase();
  const ext = LANGUAGE_EXTENSION[lang] || (html ? 'html' : 'txt');
  const explicit = artifactFileNameFromFenceInfo(info);
  const fallback = html ? `互动页面.${ext}` : `角色生成.${ext}`;
  const name = safeChatArtifactName(explicit, fallback);
  return { name, language: lang, mime: chatArtifactMime(name, lang), body, preview: html ? 'html' : 'text', explicitName: !!explicit };
}

function isHtmlFence(language: string, body: string): boolean {
  if (/^(?:html?|xml|svg)$/.test(language)) return true;
  if (/^file:.+\.(?:html?|svg)$/i.test(language)) return true;
  return !language && /<(?:!doctype|html|body|head|style|script|svg|div|section|article|table|details|span|p|h[1-6])\b/i.test(body);
}

/** 模板只处理可显示的游戏卡；显式命名及自动命名代码文件逐字保真。 */
export function vaultGameAssistantTemplateFiles(input: string): NamedArtifactVault {
  return vaultArtifactFences(input, (fence) => isNamedArtifactFenceInfo(fence.info) || !isHtmlFence(fence.language, fence.body));
}

export function isStandaloneHtmlDocument(value: string): boolean {
  const source = value.trim();
  if (!source) return false;
  if (/^(?:<!doctype\s+html\b[^>]*>\s*)?<html\b[\s\S]*<\/html>\s*$/i.test(source)) return true;
  if (/^<!doctype\s+html\b/i.test(source) && /<(?:head|body)\b/i.test(source)) return true;
  if (/^<head\b[\s\S]*<\/head>\s*<body\b[\s\S]*<\/body>\s*$/i.test(source)) return true;
  return /^<svg\b[\s\S]*<\/svg>\s*$/i.test(source);
}

/**
 * 「整视口应用」识别：角色写的全屏小游戏/互动页要按视口排版，不是按内容量高。
 * 判据（两类信号须同时成立，缺一仍是普通卡片）：
 * ① 有占屏载体——<canvas> 画布，或 position:fixed 且铺满视口的覆盖层（inset:0 / 上下同锚 / 宽高双满）；
 * ② 源码按视口度量——innerWidth/innerHeight/100vh/100dvh/height:100%/inset:0 至少命中一项。
 * 普通文字卡、状态栏（哪怕带 height:100% 或固定底栏工具条）不同时满足两条，行为完全不变。
 */
export function isFullViewportHtmlApp(source: unknown): boolean {
  const html = String(source || '');
  if (!html) return false;
  if (!/innerWidth|innerHeight|100dvh|100vh|height\s*:\s*100%|inset\s*:\s*0/i.test(html)) return false;
  if (/<canvas\b/i.test(html)) return true;
  if (!/position\s*:\s*fixed/i.test(html)) return false;
  return /inset\s*:\s*0/i.test(html)
    || (/top\s*:\s*0/i.test(html) && /bottom\s*:\s*0/i.test(html))
    || (/width\s*:\s*100%/i.test(html) && /height\s*:\s*100%/i.test(html));
}

/** 只还原整份 HTML 文档被聊天导出器额外包上的一层转义；源码/附件仍保留原件。 */
export function htmlPreviewSource(input: string): string {
  const source = String(input || '');
  if (/^\s*\\<(?:!doctype\s+html|html)\b/i.test(source)) {
    return source.replace(/\\([\\`*_{}\[\]()#+\-.!>~<|])/g, '$1')
      .replace(/&#(?:x0*20|0*32);/gi, ' ');
  }
  if (/^\s*&lt;(?:!doctype\s+html|html)\b/i.test(source)) {
    // 仅一层解码，不能把文档里有意显示的 &amp;lt;script&amp;gt; 二次变成活脚本。
    return source.replace(/&(lt|gt|amp|quot|apos|#39|#x27|#32|#x20);/gi, (token, name: string) => ({
      lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", '#39': "'", '#x27': "'", '#32': ' ', '#x20': ' ',
    }[name.toLowerCase()] || token));
  }
  return source;
}

const CONTEXT_FILE_NAME_RE = /(?:^|[\s`'"“‘（(《:：])((?:[\w.~-]+\/)*[\w.-]{1,80}\.([a-z0-9]{1,8}))(?=$|[\s`'"”’）)》,，。:：;；!！?？])/gi;
const CONTEXT_FILE_NAME_WINDOW = 240;
const EXTENSION_LANGUAGES: Record<string, string> = { htm: 'html', yml: 'yaml', py: 'python', js: 'javascript', ts: 'typescript', md: 'markdown', rs: 'rust', kt: 'kotlin', sh: 'shell' };

/**
 * 模型常说「已把文件写到 ~/x/report.md：」再贴无命名围栏；聊天里并不存在真实落盘，
 * 只能把它说过的名字接到紧挨着的那个围栏上，让下载/复制拿到正确的文件名。
 * 只认说明文字末尾最近一次提到、且扩展名与围栏语言一致的名字；不改 explicitName，不触碰角色卡桥接。
 */
export function inferArtifactNameFromContext(context: string, language: string): string {
  const text = String(context || '').slice(-CONTEXT_FILE_NAME_WINDOW);
  const lang = String(language || '').toLowerCase();
  const expected = LANGUAGE_EXTENSION[lang] || '';
  let found = '';
  for (const match of text.matchAll(CONTEXT_FILE_NAME_RE)) {
    const ext = match[2].toLowerCase();
    const extLanguage = EXTENSION_LANGUAGES[ext] || ext;
    if (expected && ext !== expected && extLanguage !== lang && LANGUAGE_EXTENSION[extLanguage] !== expected) continue;
    if (!expected && !MIME_BY_EXTENSION[ext] && !LANGUAGE_EXTENSION[ext]) continue;
    found = match[1];
  }
  if (!found) return '';
  const base = found.split('/').pop() || '';
  return /^[\w.-]+\.[a-z0-9]{1,8}$/i.test(base) && !/^\.+$/.test(base.replace(/\.[a-z0-9]+$/i, '')) ? base : '';
}

/** 页面里引用的外网脚本/样式/模块来源（按主机去重）。沙箱 CSP 不放行外网，这些只能提示而不是悄悄失效。 */
export function externalHtmlDependencies(html: unknown): string[] {
  const source = String(html || '');
  const hosts = new Set<string>();
  const add = (url: string) => {
    const match = /^(?:https?:)?\/\/([^/\s'"?#]+)/i.exec(url.trim());
    if (match) hosts.add(match[1].toLowerCase());
  };
  for (const match of source.matchAll(/<(?:script|link|iframe|embed)\b[^>]*?\s(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) add(match[1] ?? match[2] ?? match[3] ?? '');
  for (const match of source.matchAll(/@import\s+(?:url\()?\s*["']?((?:https?:)?\/\/[^"')\s]+)/gi)) add(match[1]);
  for (const match of source.matchAll(/\b(?:import|from)\s*\(?\s*["']((?:https?:)?\/\/[^"']+)["']/g)) add(match[1]);
  return Array.from(hosts).slice(0, 8);
}

/** 聊天气泡专用切分：保留代码围栏的文件名/语言；普通酒馆卡仍走原 splitHtmlSegments，不改变卡协议。 */
export function splitChatContentSegments(input: string): ChatContentSegment[] {
  const source = String(input || '');
  const fences = scanMarkdownCodeFences(source);
  const out: ChatContentSegment[] = [];
  const pushOutsidePart = (part: string) => {
    // 完整裸 HTML/SVG 必须作为一个文档进同一沙箱；若交给“文字+局部标签”拆分器，
    // doctype/head/body 会被切成文字，style/script 与正文也会失去同一 document 上下文。
    const preview = htmlPreviewSource(part);
    if (isStandaloneHtmlDocument(preview)) {
      const body = preview.trim();
      const original = part.trim();
      out.push({ type: 'html', body, source: original, artifact: artifactFor(original, 'html', '', true), downloadable: false });
      return;
    }
    for (const segment of splitHtmlSegments(part, true)) {
      const body = segment.body.trim();
      if (!body) continue;
      if (segment.type === 'html') {
        out.push({ type: 'html', body, source: body, artifact: artifactFor(body, 'html', '', true), downloadable: false });
      } else out.push({ type: 'text', body, source: body });
    }
  };
  const pushOutside = (part: string) => {
    // 导出文档前后也可能有角色说明。先按原件边界拆开，再仅还原文档那一层；
    // 不能整体解码说明文字，也不能把反斜杠留在标签/脚本之间。
    const exportedDocument = /(?:^|\n)[ \t]*((?:\\<|&lt;)(?:!doctype\s+html|html)\b)/gi;
    let previousEnd = 0;
    let match: RegExpExecArray | null;
    while ((match = exportedDocument.exec(part))) {
      const start = match.index + match[0].length - match[1].length;
      const closing = match[1].startsWith('\\<') ? /\\<\/html\s*\\?>/gi : /&lt;\/html\s*&gt;/gi;
      closing.lastIndex = exportedDocument.lastIndex;
      while (closing.exec(part)) {
        const original = part.slice(start, closing.lastIndex);
        const preview = htmlPreviewSource(original);
        // </html> 也可能只是脚本字符串、样式或注释的内容，复用标签栈确认真实闭合。
        if (balancedHtmlBlockEnd(preview, 0, true) !== preview.length) continue;
        pushOutsidePart(part.slice(previousEnd, start));
        pushOutsidePart(original);
        previousEnd = closing.lastIndex;
        exportedDocument.lastIndex = previousEnd;
        break;
      }
    }
    pushOutsidePart(part.slice(previousEnd));
  };
  let cursor = 0;
  for (const fence of fences) {
    pushOutside(source.slice(cursor, fence.start));
    const body = fence.body;
    if (body.trim()) {
      const preview = htmlPreviewSource(body);
      const html = isHtmlFence(fence.language, preview);
      const artifact = artifactFor(body, fence.language, fence.info, html);
      const previous = out[out.length - 1];
      if (!artifact.explicitName && previous?.type === 'text') {
        const contextual = inferArtifactNameFromContext(previous.body, artifact.language);
        if (contextual) {
          artifact.name = safeChatArtifactName(contextual, artifact.name);
          artifact.mime = chatArtifactMime(artifact.name, artifact.language);
        }
      }
      out.push(html
        ? { type: 'html', body: preview, source: source.slice(fence.start, fence.end).trim(), artifact, downloadable: true }
        : { type: 'file', body, source: source.slice(fence.start, fence.end).trim(), artifact });
    }
    cursor = fence.end;
  }
  pushOutside(source.slice(cursor));
  if (out.length) return out;
  // 整段被注释剥空后不应回退到含注释的原文
  const stripped = stripHtmlCommentsFromText(source);
  return stripped ? [{ type: 'text', body: stripped, source: stripped }] : [];
}

export function containsChatArtifactMarkup(text: string): boolean {
  return scanMarkdownCodeFences(String(text || '')).length > 0;
}

/** 只改普通聊天文字；代码围栏和已识别 HTML 段逐字透传给文件卡/沙箱。 */
export function mapChatContentText(input: string, mapText: (text: string) => string): string {
  return splitChatContentSegments(String(input || ''))
    .map((segment) => segment.type === 'text' ? mapText(segment.source) : segment.source)
    .filter(Boolean)
    .join('\n');
}

/** 链接预览等主页面副作用只能查看普通文字，不能自动访问文件或 HTML 卡里的 URL。 */
export function chatContentPlainText(input: string): string {
  return splitChatContentSegments(String(input || ''))
    .filter((segment) => segment.type === 'text')
    .map((segment) => segment.source)
    .filter(Boolean)
    .join('\n');
}

function nextArtifactToken(source: string, index: number): string {
  let token = `\uE100${index.toString(36)}\uE101`;
  while (source.includes(token)) token += '\uE102';
  return token;
}

/**
 * 结算期把会显示成文件卡的围栏与普通聊天 HTML 都换成惰性令牌。
 * 游戏助手可用 shouldVaultFence 放行未命名状态围栏，并用 protectHtml=false 保留卡本身的状态脚本。
 */
export function vaultChatArtifacts(
  input: string,
  shouldVaultFence: (fence: MarkdownCodeFence) => boolean = () => true,
  protectHtml = true,
): NamedArtifactVault {
  const fenceVault = vaultArtifactFences(input, shouldVaultFence);
  if (!protectHtml) return fenceVault;
  const source = fenceVault.text;
  const ranges: Array<{ start: number; end: number; source: string }> = [];
  let searchFrom = 0;
  for (const segment of splitChatContentSegments(source)) {
    if (segment.type !== 'html' || segment.downloadable) continue;
    const at = source.indexOf(segment.source, searchFrom);
    if (at < 0) continue;
    ranges.push({ start: at, end: at + segment.source.length, source: segment.source });
    searchFrom = at + segment.source.length;
  }
  if (!ranges.length) return fenceVault;
  const entries = [...fenceVault.entries];
  let text = '';
  let cursor = 0;
  for (const range of ranges) {
    const token = nextArtifactToken(source, entries.length);
    text += source.slice(cursor, range.start) + token;
    entries.push({ token, source: range.source });
    cursor = range.end;
  }
  return { text: text + source.slice(cursor), entries };
}

export function restoreChatArtifacts(text: string, vault: NamedArtifactVault): string {
  return restoreNamedArtifactFences(text, vault);
}

export function mapOutsideChatArtifacts(input: string, mapOutside: (text: string) => string): string {
  const vault = vaultChatArtifacts(input);
  return restoreChatArtifacts(mapOutside(vault.text), vault);
}
