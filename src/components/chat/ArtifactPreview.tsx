import { useMemo } from 'react';
import { formatJsonPreview, parseCsvPreview, CSV_PREVIEW_MAX_COLUMNS, CSV_PREVIEW_MAX_ROWS, type ArtifactPreviewKind } from '../../utils/artifactPreview';
import { ChatMarkdown } from './ChatMarkdown';

/**
 * 文件卡预览：全部是 React 文字节点（不插原始 HTML 字符串、无沙箱页、无链接/图片加载）。
 * Markdown 由共享模块 ChatMarkdown（与聊天气泡同一模块）的 blocks 模式渲染：另补代码块、表格、任务列表。
 */

const frame = 'max-h-72 overflow-auto rounded-b-xl border border-cream-dark/25 dark:border-accent/15 bg-cream-dark/8 dark:bg-black/10 px-3 py-2.5';

/** 文件卡 md 预览：走共享渲染模块的 blocks 模式（与气泡同一模块，块级能力为可选参数）。 */
export function MarkdownPreview({ text }: { text: string }) {
  return <ChatMarkdown text={text} blocks />;
}

export function CsvPreview({ text, fileName }: { text: string; fileName: string }) {
  const table = useMemo(() => parseCsvPreview(text, fileName), [text, fileName]);
  if (!table.rows.length) return <div className="text-[11px] text-brown-light/60">表格是空的</div>;
  const [header, ...rows] = table.rows;
  return (
    <div className="space-y-1.5">
      <div className="overflow-x-auto">
        <table className="min-w-full border-collapse text-[11.5px] text-brown dark:text-[#edf1f7]" data-csv-rows={table.rows.length}>
          <thead>
            <tr>{header.map((cell, index) => <th key={index} className="whitespace-nowrap border border-cream-dark/35 dark:border-white/10 bg-cream-dark/15 dark:bg-white/[0.05] px-2 py-1 text-left font-medium">{cell}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex} className="max-w-[16rem] border border-cream-dark/35 dark:border-white/10 px-2 py-1 align-top break-words">{cell}</td>)}</tr>)}
          </tbody>
        </table>
      </div>
      {(table.truncatedRows || table.truncatedColumns) && (
        <div className="text-[10px] text-brown-light/60" data-csv-truncated>
          {table.truncatedRows ? `只预览前 ${CSV_PREVIEW_MAX_ROWS} 行` : ''}{table.truncatedRows && table.truncatedColumns ? '，' : ''}{table.truncatedColumns ? `只预览前 ${CSV_PREVIEW_MAX_COLUMNS} 列（共 ${table.columnCount} 列）` : ''}；完整内容请下载或看原文。
        </div>
      )}
    </div>
  );
}

export function JsonPreview({ text }: { text: string }) {
  const result = useMemo(() => formatJsonPreview(text), [text]);
  if (!result.ok) {
    return (
      <div className="space-y-1.5">
        <div role="status" className="text-[11px] text-rose-warm">不是标准 JSON，无法美化（{result.error}）。下面是原文：</div>
        <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed">{text}</pre>
      </div>
    );
  }
  return <pre className="whitespace-pre font-mono text-[11px] leading-relaxed text-brown dark:text-[#edf1f7]">{result.text}</pre>;
}

export function ArtifactPreview({ kind, text, fileName }: { kind: ArtifactPreviewKind; text: string; fileName: string }) {
  return (
    <div className={frame} data-chat-artifact-preview={kind}>
      {kind === 'markdown' ? <MarkdownPreview text={text} /> : kind === 'csv' ? <CsvPreview text={text} fileName={fileName} /> : <JsonPreview text={text} />}
    </div>
  );
}
