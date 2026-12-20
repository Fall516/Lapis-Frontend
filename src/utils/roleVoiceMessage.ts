import { splitRoleBubbles, type RoleBubbleMode } from './splitBubbles.ts';

export type RoleMessageRow =
  | { kind: 'text'; text: string }
  | { kind: 'voice'; text: string };

const VOICE_LINE_RE = /^\s*(?:\[|【)语音条\s*[:：]\s*([^】\]\r\n]{1,600})(?:\]|】)\s*$/u;
export function isRoleVoiceLine(line: string): boolean { return VOICE_LINE_RE.test(line); }

/**
 * 把角色明确单独发出的 `[语音条:正文]` 变成语音气泡，同时保留普通文本原有的拆泡规则。
 * 这是纯显示层：消息原文、历史、统一记忆与导出都继续保留协议行，三通道无需各写一套解析。
 */
export function splitRoleMessageRows(
  rawText: string,
  mode: RoleBubbleMode = 'short',
  streaming = false,
): RoleMessageRow[] {
  if (!rawText) return [];
  const rows: RoleMessageRow[] = [];
  const textBuffer: string[] = [];
  const flushText = () => {
    if (!textBuffer.length) return;
    const text = textBuffer.join('\n');
    for (const part of splitRoleBubbles(text, mode, streaming)) rows.push({ kind: 'text', text: part });
    textBuffer.length = 0;
  };

  for (const line of rawText.replace(/\r\n/g, '\n').split('\n')) {
    const match = VOICE_LINE_RE.exec(line);
    if (!match) {
      textBuffer.push(line);
      continue;
    }
    flushText();
    const speech = match[1].replace(/\s+/g, ' ').trim();
    if (speech) rows.push({ kind: 'voice', text: speech });
  }
  flushText();
  return rows;
}

export function estimateRoleVoiceSeconds(text: string): number {
  const normalized = String(text || '').replace(/\s+/g, '').length;
  return Math.max(2, Math.min(60, Math.ceil(normalized / 4)));
}
