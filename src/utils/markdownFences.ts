export interface MarkdownCodeFence {
  start: number;
  contentStart: number;
  contentEnd: number;
  end: number;
  language: string;
  info: string;
  body: string;
  closed: boolean;
}

export function artifactFileNameFromFenceInfo(info: unknown): string {
  const value = String(info || '').trim();
  const named = /(?:^|\s)(?:filename|file|name)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s]+))/i.exec(value);
  if (named) return named[1] || named[2] || named[3] || '';
  const tokens = value.split(/\s+/);
  if (/^file:[^\s]+/i.test(tokens[0] || '')) return tokens[0].slice(5);
  if (tokens.length > 1 && /\.[a-z0-9]{1,12}$/i.test(tokens[1])) return tokens[1];
  return '';
}

export function isNamedArtifactFenceInfo(info: unknown): boolean {
  return !!artifactFileNameFromFenceInfo(info);
}

/**
 * Scan CommonMark-style fenced code blocks without treating backticks inside
 * HTML/JavaScript source as fence delimiters. A fence only opens or closes at
 * the start of a line (with at most three leading spaces); the closing run must
 * use the same character and be at least as long as the opener.
 */
export function scanMarkdownCodeFences(input: string): MarkdownCodeFence[] {
  const text = String(input || '');
  const blocks: MarkdownCodeFence[] = [];
  let open: {
    start: number;
    contentStart: number;
    marker: '`' | '~';
    markerLength: number;
    language: string;
    info: string;
  } | null = null;
  let lineStart = 0;

  while (lineStart <= text.length) {
    const newlineAt = text.indexOf('\n', lineStart);
    const lineEnd = newlineAt >= 0 ? newlineAt : text.length;
    const rawLine = text.slice(lineStart, lineEnd).replace(/\r$/, '');

    if (!open) {
      const match = /^[ ]{0,3}(`{3,}|~{3,})[ \t]*([^\r\n]*)$/.exec(rawLine);
      if (match) {
        const fence = match[1];
        const info = match[2].trim();
        open = {
          start: lineStart,
          contentStart: newlineAt >= 0 ? newlineAt + 1 : lineEnd,
          marker: fence[0] as '`' | '~',
          markerLength: fence.length,
          language: (info.split(/[ \t]+/, 1)[0] || '').toLowerCase(),
          info,
        };
      }
    } else {
      const close = /^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/.exec(rawLine);
      if (close && close[1][0] === open.marker && close[1].length >= open.markerLength) {
        blocks.push({
          start: open.start,
          contentStart: open.contentStart,
          contentEnd: lineStart,
          end: newlineAt >= 0 ? newlineAt + 1 : lineEnd,
          language: open.language,
          info: open.info,
          body: text.slice(open.contentStart, lineStart).replace(/\r?\n$/, ''),
          closed: true,
        });
        open = null;
      }
    }

    if (newlineAt < 0) break;
    lineStart = newlineAt + 1;
  }

  // Streaming or length-limited model replies can end before the outer fence.
  // Keep the rest as one code block so partial HTML does not spill into chat.
  if (open) {
    blocks.push({
      start: open.start,
      contentStart: open.contentStart,
      contentEnd: text.length,
      end: text.length,
      language: open.language,
      info: open.info,
      body: text.slice(open.contentStart),
      closed: false,
    });
  }

  return blocks;
}

/** 只变换命名附件围栏之外的文字；围栏源码/正文保持逐字不动，供模型副本安全清洗使用。 */
export function mapOutsideNamedArtifactFences(input: string, mapOutside: (text: string) => string): string {
  const source = String(input || '');
  const named = scanMarkdownCodeFences(source).filter((fence) => isNamedArtifactFenceInfo(fence.info));
  if (named.length === 0) return mapOutside(source);
  const parts: string[] = [];
  let cursor = 0;
  for (const fence of named) {
    const outside = mapOutside(source.slice(cursor, fence.start));
    if (outside) parts.push(outside);
    parts.push(source.slice(fence.start, fence.end));
    cursor = fence.end;
  }
  const outside = mapOutside(source.slice(cursor));
  if (outside) parts.push(outside);
  return parts.join('\n\n');
}

/** 对所有会显示成文件卡的代码围栏只作原样透传，变换仅作用于围栏外聊天文字。 */
export function mapOutsideArtifactFences(input: string, mapOutside: (text: string) => string): string {
  const source = String(input || '');
  const fences = scanMarkdownCodeFences(source);
  if (fences.length === 0) return mapOutside(source);
  const parts: string[] = [];
  let cursor = 0;
  for (const fence of fences) {
    const outside = mapOutside(source.slice(cursor, fence.start));
    if (outside) parts.push(outside);
    parts.push(source.slice(fence.start, fence.end));
    cursor = fence.end;
  }
  const outside = mapOutside(source.slice(cursor));
  if (outside) parts.push(outside);
  return parts.join('\n\n');
}

export interface NamedArtifactVault {
  text: string;
  entries: Array<{ token: string; source: string }>;
}

function artifactTokenHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** 在角色回复结算期把命名附件临时换成惰性令牌，防文件正文触发动作协议或被显示正则改写。 */
function vaultSelectedArtifactFences(input: string, select: (fence: MarkdownCodeFence) => boolean): NamedArtifactVault {
  const source = String(input || '');
  const selected = scanMarkdownCodeFences(source).filter(select);
  if (selected.length === 0) return { text: source, entries: [] };
  const entries: NamedArtifactVault['entries'] = [];
  let text = '';
  let cursor = 0;
  for (let index = 0; index < selected.length; index++) {
    const fence = selected[index];
    const artifactSource = source.slice(fence.start, fence.end);
    let token = `\uE000${index.toString(36)}-${artifactTokenHash(artifactSource)}\uE001`;
    while (source.includes(token)) token = `${token}\uE002`;
    text += source.slice(cursor, fence.start) + token;
    entries.push({ token, source: artifactSource });
    cursor = fence.end;
  }
  return { text: text + source.slice(cursor), entries };
}

export function vaultNamedArtifactFences(input: string): NamedArtifactVault {
  return vaultSelectedArtifactFences(input, (fence) => isNamedArtifactFenceInfo(fence.info));
}

/** 普通聊天把所有代码围栏都当惰性文件；调用方可只放行游戏助手的未命名状态围栏。 */
export function vaultArtifactFences(input: string, shouldVault: (fence: MarkdownCodeFence) => boolean = () => true): NamedArtifactVault {
  return vaultSelectedArtifactFences(input, shouldVault);
}

/** 正常路径原位还原；若用户自定义正则误删令牌，附件宁可移到末尾也不能静默丢失。 */
export function restoreNamedArtifactFences(text: string, vault: NamedArtifactVault): string {
  let out = String(text || '');
  const missing: string[] = [];
  for (const entry of vault.entries) {
    const at = out.indexOf(entry.token);
    if (at < 0) { missing.push(entry.source); continue; }
    out = out.slice(0, at) + entry.source + out.slice(at + entry.token.length).split(entry.token).join('');
  }
  return missing.length ? [out, ...missing].filter(Boolean).join('\n\n') : out;
}
