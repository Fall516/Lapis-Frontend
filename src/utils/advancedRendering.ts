import { containsChatArtifactMarkup, splitChatContentSegments } from './chatArtifacts.ts';
import { splitRoleMessageRows } from './roleVoiceMessage.ts';
import type { RoleBubbleMode } from './splitBubbles.ts';

export function containsAdvancedMarkup(text: string): boolean {
  if (!text) return false;
  return containsChatArtifactMarkup(text) || splitChatContentSegments(text).some((segment) => segment.type !== 'text');
}

export type AdvancedMessageRow = { kind: 'text' | 'voice' | 'rich'; text: string };

/**
 * 高级内容也服从短消息多气泡：HTML/文件各自保持原子，前后普通文字继续按角色的短气泡规则拆。
 * 长回复模式仍保留整条一个气泡；这里只改变显示，消息原文、历史和模型上下文完全不动。
 */
export function splitAdvancedMessageRows(text: string, mode: RoleBubbleMode = 'short'): AdvancedMessageRow[] {
  const source = String(text || '').trim();
  if (!source) return [];
  const segments = splitChatContentSegments(source);
  if (mode === 'long' && !segments.some(s => s.type === 'text' && splitRoleMessageRows(s.body, 'long').some(r => r.kind === 'voice'))) return [{ kind: 'rich', text: source }];
  const rows: AdvancedMessageRow[] = [];
  for (const segment of segments) {
    if (segment.type !== 'text') {
      rows.push({ kind: 'rich', text: segment.source || segment.body });
      continue;
    }
    for (const row of splitRoleMessageRows(segment.body, mode, false)) rows.push(mode === 'long' && row.kind === 'text' ? { ...row, kind: 'rich' } : row);
  }
  return rows;
}

export function containsFormulaMarkup(text: string): boolean {
  return /\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(^|[^\\])\$[^\n$]+\$|`[^`\n]+`/.test(text || '');
}

export function asciiMathToLatex(input: string): string {
  let out = input.trim();
  out = out.replace(/\bsqrt\s*\(([^()]*)\)/g, '\\sqrt{$1}');
  out = out.replace(/\b(abs|floor|ceil)\s*\(([^()]*)\)/g, (_m, fn, body) => {
    if (fn === 'abs') return `\\left|${body}\\right|`;
    if (fn === 'floor') return `\\left\\lfloor ${body} \\right\\rfloor`;
    return `\\left\\lceil ${body} \\right\\rceil`;
  });
  out = out.replace(/(^|[\s(])([A-Za-z0-9.]+)\/([A-Za-z0-9.]+)(?=$|[\s)])/g, '$1\\frac{$2}{$3}');
  out = out.replace(/\b(alpha|beta|gamma|delta|theta|lambda|mu|pi|sigma|phi|omega)\b/g, '\\$1');
  out = out.replace(/\b(infty|oo)\b/g, '\\infty');
  out = out.replace(/<=/g, '\\le ').replace(/>=/g, '\\ge ').replace(/!=/g, '\\ne ');
  return out;
}

export function safeJsonForInlineScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}
