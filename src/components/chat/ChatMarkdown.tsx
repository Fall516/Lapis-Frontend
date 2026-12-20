import { Fragment, useMemo, type ReactNode } from 'react';
import { QUOTED_SPEECH_OPACITY, splitChatTextStyles, STAGE_DIRECTION_OPACITY } from '../../utils/stageDirections';
import { parseMarkdownBlocks, type MarkdownInline } from '../../utils/artifactPreview';

/**
 * 聊天共用的 Markdown 渲染模块（B16/B17 第二期，1017）。
 *
 * - 默认（气泡）模式：`ChatMarkdownText` + `SemanticChatText`，从 MessageBubble.tsx 原样搬来，
 *   逐行识别 `#` 标题 / 列表 / 引用，行内 `**` `*` `__` `_` `~~` 反引号，网址保持原文，
 *   动作（括号）/对白（引号）语气着色。渲染结果与搬家前逐字一致（tests/chatMarkdownShared1017.test.ts 用基准锁定）。
 * - `blocks` 可选模式（文件卡 md 预览）：再加段落、多行代码块、GFM 表格、任务列表、嵌套列表、分隔线；
 *   不做语气着色，链接/图片保持文字。
 *
 * 全部是 React 文字节点：不插原始 HTML 字符串、不生成可点击链接、不加载图片。
 */

export function SemanticChatText({ text, actionColor, quoteColor }: { text: string; actionColor?: string; quoteColor?: string }) {
  type InlinePart = { kind: 'text' | 'code' | 'del' | 'strong' | 'em'; start: number; end: number; children?: InlinePart[] };
  const codeRanges: Array<{ start: number; end: number }> = [];
  // Keep Markdown pairs intact before applying the independent action/speech
  // ranges. Every leaf retains its original offsets, including nested emphasis.
  const parseInline = (source: string, sourceStart: number): InlinePart[] => {
    const result: InlinePart[] = [];
    const pattern = /((?:https?:\/\/|www\.)[^\s<>()]+|`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|(?<!\*)\*(?!\s)(?:[^*]|\*(?!\*))+?\*(?!\*)|(?<![\p{L}\p{N}_])_(?!\s)(?:[^_]|_(?!_))+?_(?![\p{L}\p{N}_]))/giu;
    let cursor = 0;
    for (const match of source.matchAll(pattern)) {
      const token = match[0];
      const index = match.index ?? 0;
      if (index > cursor) result.push({ kind: 'text', start: sourceStart + cursor, end: sourceStart + index });
      if (/^(?:https?:\/\/|www\.)/i.test(token)) {
        result.push({ kind: 'text', start: sourceStart + index, end: sourceStart + index + token.length });
        cursor = index + token.length;
        continue;
      }
      const markerSize = token.startsWith('**') || token.startsWith('__') || token.startsWith('~~') ? 2 : 1;
      const start = sourceStart + index + markerSize;
      const end = sourceStart + index + token.length - markerSize;
      if (token.startsWith('`')) {
        codeRanges.push({ start, end });
        result.push({ kind: 'code', start, end });
      } else {
        const kind = token.startsWith('~~') ? 'del' : markerSize === 2 ? 'strong' : 'em';
        result.push({ kind, start, end, children: parseInline(token.slice(markerSize, -markerSize), start) });
      }
      cursor = index + token.length;
    }
    if (cursor < source.length) result.push({ kind: 'text', start: sourceStart + cursor, end: sourceStart + source.length });
    return result;
  };
  const inlineParts = parseInline(text, 0);
  // Code punctuation is literal. Mask it only for tone detection, keeping all
  // UTF-16 offsets and any surrounding action/quote range unchanged.
  const semanticParts: string[] = [];
  let codeCursor = 0;
  for (const range of codeRanges) {
    semanticParts.push(text.slice(codeCursor, range.start), ' '.repeat(range.end - range.start));
    codeCursor = range.end;
  }
  semanticParts.push(text.slice(codeCursor));
  let offset = 0;
  const toneRanges = splitChatTextStyles(semanticParts.join('')).map((part) => {
    const start = offset;
    offset += part.text.length;
    return { start, end: offset, tone: part.tone };
  });
  const renderRange = (start: number, end: number, inlineCode = false): React.ReactNode[] => {
    const result: React.ReactNode[] = [];
    let low = 0;
    let high = toneRanges.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (toneRanges[middle].end <= start) low = middle + 1;
      else high = middle;
    }
    for (let index = low; index < toneRanges.length && toneRanges[index].start < end; index += 1) {
      const part = toneRanges[index];
      const sliceStart = Math.max(start, part.start);
      const literal = text.slice(sliceStart, Math.min(end, part.end));
      const content = inlineCode
        ? <code className="rounded bg-black/[0.06] px-1 font-mono text-[0.92em] dark:bg-white/[0.08]">{literal}</code>
        : literal;
      if (part.tone === 'action') result.push(<span key={sliceStart} className="stage-direction-text" style={{ color: actionColor || 'inherit', opacity: STAGE_DIRECTION_OPACITY }}>{content}</span>);
      else if (part.tone === 'quote') result.push(<span key={sliceStart} className="quoted-speech-text" style={{ color: quoteColor || 'var(--color-accent)', opacity: QUOTED_SPEECH_OPACITY }}>{content}</span>);
      else result.push(<span key={sliceStart}>{content}</span>);
    }
    return result;
  };
  const renderInline = (parts: InlinePart[]): React.ReactNode[] => parts.flatMap<React.ReactNode>((part) => {
    const key = `${part.start}-${part.end}`;
    if (part.kind === 'text') return renderRange(part.start, part.end);
    if (part.kind === 'code') return renderRange(part.start, part.end, true);
    const children = renderInline(part.children || []);
    if (part.kind === 'del') return [<del key={key}>{children}</del>];
    if (part.kind === 'strong') return [<strong key={key}>{children}</strong>];
    return [<em key={key}>{children}</em>];
  });
  return <>{renderInline(inlineParts)}</>;
}

export function ChatMarkdownText({ text, actionColor, quoteColor }: { text: string; actionColor?: string; quoteColor?: string }) {
  const lines = text.split('\n');
  return <>{lines.map((line, index) => {
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    const list = /^\s*(?:[-*+]\s+|(\d+)[.)]\s+)(.+)$/.exec(line);
    const quote = /^\s*>\s?(.*)$/.exec(line);
    const content = heading?.[2] || list?.[2] || quote?.[1] || line;
    const rendered = <SemanticChatText text={content} actionColor={actionColor} quoteColor={quoteColor} />;
    if (heading) return <strong key={index} className="block font-medium" style={{ fontSize: `${[1.3, 1.18, 1.08][heading[1].length - 1]}em` }}>{rendered}</strong>;
    if (list) return <span key={index} className="block pl-4 [text-indent:-0.8rem]">{list[1] ? `${list[1]}. ` : '• '}{rendered}</span>;
    if (quote) return <em key={index} className="block border-l-2 border-accent/25 pl-2 opacity-85">{rendered}</em>;
    return <span key={index}>{rendered}{index < lines.length - 1 ? '\n' : ''}</span>;
  })}</>;
}

// ---------- blocks 模式（文件卡 md 预览用；气泡默认不走这里） ----------

function renderDocumentInline(parts: MarkdownInline[]): ReactNode[] {
  return parts.map((part, index) => {
    if (part.kind === 'text') return <Fragment key={index}>{part.text}</Fragment>;
    if (part.kind === 'code') return <code key={index} className="rounded bg-black/[0.06] px-1 font-mono text-[0.92em] dark:bg-white/[0.08]">{part.text}</code>;
    const children = renderDocumentInline(part.children);
    if (part.kind === 'strong') return <strong key={index}>{children}</strong>;
    if (part.kind === 'del') return <del key={index}>{children}</del>;
    return <em key={index}>{children}</em>;
  });
}

function joinDocumentLines(lines: MarkdownInline[][]): ReactNode[] {
  return lines.flatMap((line, index) => index ? [<br key={`br${index}`} />, ...renderDocumentInline(line)] : renderDocumentInline(line));
}

/**
 * 任务列表勾选框：用内联 SVG 画，不用 U+2611/U+2610 方框字符——WebKit（iOS）会把它们换成彩色 emoji 方框。
 * 颜色跟随文字（currentColor），日/夜间自动适配。
 */
export function TaskCheckbox({ checked }: { checked: boolean }) {
  return (
    <span role="img" aria-label={checked ? '已完成' : '未完成'} data-task-checkbox={checked ? 'checked' : 'unchecked'} className="mr-1.5 inline-block align-[-0.125em] leading-none">
      <svg viewBox="0 0 16 16" width="1em" height="1em" aria-hidden="true" focusable="false">
        <rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="none" stroke="currentColor" strokeWidth="1.4" opacity="0.65" />
        {checked && <path d="M4.6 8.4l2.3 2.3 4.6-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />}
      </svg>
    </span>
  );
}

function ChatMarkdownBlocks({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdownBlocks(text), [text]);
  return (
    <div className="space-y-2 text-[12.5px] leading-relaxed text-brown dark:text-[#edf1f7]">
      {blocks.map((block, index) => {
        if (block.kind === 'heading') {
          const size = [1.3, 1.18, 1.08, 1, 1, 1][block.level - 1];
          return <div key={index} role="heading" aria-level={block.level} className="font-medium" style={{ fontSize: `${size}em` }}>{renderDocumentInline(block.inline)}</div>;
        }
        if (block.kind === 'paragraph') return <p key={index} className="break-words">{joinDocumentLines(block.lines)}</p>;
        if (block.kind === 'quote') return <blockquote key={index} className="border-l-2 border-accent/25 pl-2 italic opacity-85">{joinDocumentLines(block.lines)}</blockquote>;
        if (block.kind === 'rule') return <hr key={index} className="border-cream-dark/40 dark:border-white/10" />;
        if (block.kind === 'code') return <pre key={index} className="overflow-x-auto rounded-lg bg-black/[0.05] dark:bg-white/[0.06] px-2.5 py-2 font-mono text-[11px] leading-snug">{block.text}</pre>;
        if (block.kind === 'list') {
          const Tag = block.ordered ? 'ol' : 'ul';
          return (
            <Tag key={index} className={`${block.ordered ? 'list-decimal' : 'list-disc'} space-y-0.5 pl-5`} start={block.ordered ? block.start : undefined}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex} className={item.checked !== undefined ? 'list-none -ml-4' : undefined} style={item.depth ? { marginLeft: `${item.depth * 1.1}em` } : undefined}>
                  {item.checked !== undefined && <TaskCheckbox checked={item.checked} />}
                  {renderDocumentInline(item.inline)}
                </li>
              ))}
            </Tag>
          );
        }
        return (
          <div key={index} className="overflow-x-auto">
            <table className="min-w-full border-collapse text-[11.5px]">
              <thead>
                <tr>{block.header.map((cell, cellIndex) => <th key={cellIndex} className="border border-cream-dark/35 dark:border-white/10 bg-cream-dark/15 dark:bg-white/[0.05] px-2 py-1 font-medium" style={{ textAlign: block.align[cellIndex] || 'left' }}>{renderDocumentInline(cell)}</th>)}</tr>
              </thead>
              <tbody>
                {block.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex} className="border border-cream-dark/35 dark:border-white/10 px-2 py-1 align-top" style={{ textAlign: block.align[cellIndex] || 'left' }}>{renderDocumentInline(cell)}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}

export interface ChatMarkdownProps {
  text: string;
  /** 动作（括号）文字颜色；只在默认气泡模式生效。 */
  actionColor?: string;
  /** 对白（引号）文字颜色；只在默认气泡模式生效。 */
  quoteColor?: string;
  /** 打开文件预览的块级能力：段落、代码块、表格、任务列表、嵌套列表、分隔线。默认关（气泡行为）。 */
  blocks?: boolean;
}

/** 统一入口：默认等同气泡 `ChatMarkdownText`；`blocks` 打开时为文件卡 md 预览。 */
export function ChatMarkdown({ text, actionColor, quoteColor, blocks = false }: ChatMarkdownProps) {
  if (blocks) return <ChatMarkdownBlocks text={text} />;
  return <ChatMarkdownText text={text} actionColor={actionColor} quoteColor={quoteColor} />;
}
