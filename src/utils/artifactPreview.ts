/**
 * 文件卡（代码围栏）的只读预览：Markdown / CSV / JSON。
 * 只产出纯数据结构，由 React 以文字节点渲染；不生成任何 HTML 字符串，
 * 不解析链接/图片/原始 HTML，因此预览里不会出现可执行内容或网络请求。
 */

export type ArtifactPreviewKind = 'markdown' | 'csv' | 'json';

export const CSV_PREVIEW_MAX_ROWS = 200;
export const CSV_PREVIEW_MAX_COLUMNS = 50;
export const CSV_PREVIEW_MAX_CELL = 500;
/** 超大正文不做结构化预览，避免主线程卡顿；原文和下载照常可用。 */
export const ARTIFACT_PREVIEW_MAX_CHARS = 512 * 1024;

const PREVIEW_BY_EXTENSION: Record<string, ArtifactPreviewKind> = {
  md: 'markdown', markdown: 'markdown', mdown: 'markdown',
  csv: 'csv', tsv: 'csv',
  json: 'json', jsonc: 'json', geojson: 'json',
};

export function artifactPreviewKind(artifact: { name: string; language: string; body?: string }): ArtifactPreviewKind | null {
  if (typeof artifact.body === 'string' && artifact.body.length > ARTIFACT_PREVIEW_MAX_CHARS) return null;
  const ext = String(artifact.name || '').toLowerCase().match(/\.([a-z0-9]{1,12})$/)?.[1];
  if (ext && PREVIEW_BY_EXTENSION[ext]) return PREVIEW_BY_EXTENSION[ext];
  return PREVIEW_BY_EXTENSION[String(artifact.language || '').toLowerCase()] || null;
}

// ---------- CSV ----------

export interface CsvPreview {
  delimiter: ',' | '\t' | ';';
  rows: string[][];
  /** 表格只显示前 200 行（含表头）时为 true。 */
  truncatedRows: boolean;
  truncatedColumns: boolean;
  columnCount: number;
}

function guessDelimiter(text: string, fileName = ''): CsvPreview['delimiter'] {
  if (/\.tsv$/i.test(fileName)) return '\t';
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const count = (ch: string) => firstLine.split(ch).length - 1;
  const tabs = count('\t');
  const commas = count(',');
  const semis = count(';');
  if (tabs > commas && tabs >= semis) return '\t';
  if (semis > commas) return ';';
  return ',';
}

/** RFC 4180 风格：支持引号包裹、"" 转义、引号内换行；只读到前 maxRows 行就停。 */
export function parseCsvPreview(input: string, fileName = '', maxRows = CSV_PREVIEW_MAX_ROWS): CsvPreview {
  const text = String(input || '').replace(/^\ufeff/, '');
  const delimiter = guessDelimiter(text, fileName);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let truncatedRows = false;
  let i = 0;
  const pushRow = () => {
    row.push(cell);
    cell = '';
    if (!(row.length === 1 && row[0] === '')) rows.push(row);
    row = [];
  };
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 2; continue; }
        quoted = false; i += 1; continue;
      }
      cell += ch; i += 1; continue;
    }
    if (ch === '"' && cell === '') { quoted = true; i += 1; continue; }
    if (ch === delimiter) { row.push(cell); cell = ''; i += 1; continue; }
    if (ch === '\r' || ch === '\n') {
      pushRow();
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      i += 1;
      if (rows.length >= maxRows) {
        truncatedRows = /\S/.test(text.slice(i));
        break;
      }
      continue;
    }
    cell += ch; i += 1;
  }
  if (rows.length < maxRows && (cell !== '' || row.length)) pushRow();
  let columnCount = 0;
  for (const r of rows) columnCount = Math.max(columnCount, r.length);
  const truncatedColumns = columnCount > CSV_PREVIEW_MAX_COLUMNS;
  const shown = Math.min(columnCount, CSV_PREVIEW_MAX_COLUMNS);
  const clipped = rows.map((r) => {
    const out = r.slice(0, shown).map((value) => value.length > CSV_PREVIEW_MAX_CELL ? `${value.slice(0, CSV_PREVIEW_MAX_CELL)}…` : value);
    while (out.length < shown) out.push('');
    return out;
  });
  return { delimiter, rows: clipped, truncatedRows, truncatedColumns, columnCount };
}

// ---------- JSON ----------

export type JsonPreview = { ok: true; text: string } | { ok: false; error: string };

/** 只做 JSON.parse + 两空格缩进；带注释/尾逗号的 JSONC 解析失败时如实报告，不猜。 */
export function formatJsonPreview(input: string): JsonPreview {
  const text = String(input || '').replace(/^\ufeff/, '');
  try {
    return { ok: true, text: JSON.stringify(JSON.parse(text), null, 2) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'JSON 解析失败' };
  }
}

// ---------- Markdown ----------

export type MarkdownInline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'strong' | 'em' | 'del'; children: MarkdownInline[] };

export type MarkdownBlock =
  | { kind: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; inline: MarkdownInline[] }
  | { kind: 'paragraph'; lines: MarkdownInline[][] }
  | { kind: 'list'; ordered: boolean; start: number; items: Array<{ inline: MarkdownInline[]; checked?: boolean; depth: number }> }
  | { kind: 'quote'; lines: MarkdownInline[][] }
  | { kind: 'code'; language: string; text: string }
  | { kind: 'table'; header: MarkdownInline[][]; align: Array<'left' | 'center' | 'right' | undefined>; rows: MarkdownInline[][][] }
  | { kind: 'rule' };

// 行内：`code`、双星号或双下划线加粗、单星号或单下划线斜体、~~删除线~~。
// 链接与图片保持原文文字，不生成可点击/可加载的节点。
export function parseMarkdownInline(source: string): MarkdownInline[] {
  const out: MarkdownInline[] = [];
  const pattern = /`([^`\n]+)`|\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|~~([^~\n]+?)~~|(?<![\p{L}\p{N}*])\*(?!\s)([^*\n]+?)\*(?![\p{L}\p{N}*])|(?<![\p{L}\p{N}_])_(?!\s)([^_\n]+?)_(?![\p{L}\p{N}_])/gu;
  let cursor = 0;
  for (const match of source.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > cursor) out.push({ kind: 'text', text: source.slice(cursor, at) });
    const [, code, strongA, strongB, del, emA, emB] = match;
    if (code != null) out.push({ kind: 'code', text: code });
    else if (strongA != null || strongB != null) out.push({ kind: 'strong', children: parseMarkdownInline(strongA ?? strongB) });
    else if (del != null) out.push({ kind: 'del', children: parseMarkdownInline(del) });
    else out.push({ kind: 'em', children: parseMarkdownInline(emA ?? emB) });
    cursor = at + match[0].length;
  }
  if (cursor < source.length) out.push({ kind: 'text', text: source.slice(cursor) });
  return out;
}

function splitTableRow(line: string): string[] {
  let body = line.trim();
  if (body.startsWith('|')) body = body.slice(1);
  if (body.endsWith('|') && !body.endsWith('\\|')) body = body.slice(0, -1);
  const cells: string[] = [];
  let cell = '';
  for (let i = 0; i < body.length; i += 1) {
    if (body[i] === '\\' && body[i + 1] === '|') { cell += '|'; i += 1; continue; }
    if (body[i] === '|') { cells.push(cell.trim()); cell = ''; continue; }
    cell += body[i];
  }
  cells.push(cell.trim());
  return cells;
}

// 分隔行：每格一个以上连字符、可带对齐冒号；必须含竖线，避免把普通 "---" 分隔线误认成表格。
const TABLE_DIVIDER_SHAPE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const TABLE_DIVIDER = { test: (line: string) => line.includes('|') && TABLE_DIVIDER_SHAPE.test(line) };

export function parseMarkdownBlocks(input: string): MarkdownBlock[] {
  const lines = String(input || '').replace(/\r\n?/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;
  const isBlank = (line: string | undefined) => line == null || !line.trim();
  const listItem = /^(\s*)(?:([-*+])|(\d{1,9})[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/;
  const startsBlock = (line: string, next?: string) => /^\s{0,3}(?:```|~~~)/.test(line)
    || /^\s{0,3}#{1,6}\s+/.test(line)
    || /^\s{0,3}>/.test(line)
    || listItem.test(line)
    || /^\s{0,3}(?:[-*_]\s*){3,}$/.test(line)
    || (line.includes('|') && next != null && TABLE_DIVIDER.test(next));
  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) { i += 1; continue; }
    const fence = /^\s{0,3}(```+|~~~+)\s*([^\s`]*)/.exec(line);
    if (fence) {
      const marker = fence[1];
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !new RegExp(`^\\s{0,3}${marker[0] === '`' ? '`' : '~'}{${marker.length},}\\s*$`).test(lines[i])) {
        body.push(lines[i]);
        i += 1;
      }
      i += 1; // 跳过闭合围栏（未闭合则吃到文末）
      blocks.push({ kind: 'code', language: fence[2] || '', text: body.join('\n') });
      continue;
    }
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      blocks.push({ kind: 'heading', level: heading[1].length as 1 | 2 | 3 | 4 | 5 | 6, inline: parseMarkdownInline(heading[2]) });
      i += 1;
      continue;
    }
    if (/^\s{0,3}(?:[-*_]\s*){3,}$/.test(line)) { blocks.push({ kind: 'rule' }); i += 1; continue; }
    if (line.includes('|') && i + 1 < lines.length && TABLE_DIVIDER.test(lines[i + 1])) {
      const header = splitTableRow(line);
      const align = splitTableRow(lines[i + 1]).map((cell) => {
        const left = cell.startsWith(':');
        const right = cell.endsWith(':');
        return left && right ? 'center' as const : right ? 'right' as const : left ? 'left' as const : undefined;
      });
      i += 2;
      const rows: MarkdownInline[][][] = [];
      while (i < lines.length && !isBlank(lines[i]) && lines[i].includes('|')) {
        const cells = splitTableRow(lines[i]);
        rows.push(header.map((_, column) => parseMarkdownInline(cells[column] ?? '')));
        i += 1;
      }
      blocks.push({ kind: 'table', header: header.map(parseMarkdownInline), align, rows });
      continue;
    }
    if (/^\s{0,3}>/.test(line)) {
      const quoteLines: MarkdownInline[][] = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) {
        quoteLines.push(parseMarkdownInline(lines[i].replace(/^\s{0,3}>\s?/, '')));
        i += 1;
      }
      blocks.push({ kind: 'quote', lines: quoteLines });
      continue;
    }
    const first = listItem.exec(line);
    if (first) {
      const ordered = first[3] != null;
      const items: Array<{ inline: MarkdownInline[]; checked?: boolean; depth: number }> = [];
      const baseIndent = first[1].length;
      while (i < lines.length) {
        const item = listItem.exec(lines[i]);
        if (!item || (item[3] != null) !== ordered && item[1].length <= baseIndent) break;
        const depth = Math.min(4, Math.max(0, Math.floor((item[1].length - baseIndent) / 2)));
        items.push({ inline: parseMarkdownInline(item[5]), checked: item[4] == null ? undefined : item[4].toLowerCase() === 'x', depth });
        i += 1;
      }
      blocks.push({ kind: 'list', ordered, start: ordered ? Number(first[3]) || 1 : 1, items });
      continue;
    }
    const paragraph: MarkdownInline[][] = [];
    while (i < lines.length && !isBlank(lines[i]) && (paragraph.length === 0 || !startsBlock(lines[i], lines[i + 1]))) {
      paragraph.push(parseMarkdownInline(lines[i].trim()));
      i += 1;
    }
    blocks.push({ kind: 'paragraph', lines: paragraph });
  }
  return blocks;
}
