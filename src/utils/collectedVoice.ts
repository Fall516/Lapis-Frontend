import { isRoleVoiceLine, splitRoleMessageRows, type RoleMessageRow } from './roleVoiceMessage.ts';
import { unwrapRoamChatEnvelope } from './roamChatEnvelope.ts';
import { extractInnerVoicePreservingArtifacts } from './innerVoice.ts';
import { extractInlineChatMedia } from './chatMedia.ts';
import { mapChatContentText } from './chatArtifacts.ts';
import { stripDisplayProtocols } from './stripDisplay.ts';
import { splitStickerContent } from './stickerFormat.ts';
import type { RoleBubbleMode } from './splitBubbles.ts';

// 1106：收藏室显示层。收藏条目的 content 是消息原文（协议行原样保留，不进模型/记忆）；
// 只有真的含独占一行的 [语音条:…] 时才拆成 文字行 + 语音行，否则返回单一文字行、原文逐字不变，
// 让没有语音的收藏条目继续走原来的整段渲染，零行为变化。

export function hasCollectedVoice(content: string | undefined | null): boolean {
  if (!content) return false;
  return content.replace(/\r\n/g, '\n').split('\n').some((line) => isRoleVoiceLine(line));
}

// 与 MessageBubble 同一对清洗闭包（原文：compactText / stripInner），语音行文字也走同一遍，
// 这样收藏室里的语音行与气泡里的语音行一一对应、文字逐字相同。
const compactText = (text: string) => text.replace(/\r\n/g, '\n').replace(/\n{2,}/g, '\n').trim();
const stripInner = (t: string) => t.replace(/[[【(（［]\s*(?:心声|心理旁白|心理活动|心理|内心活动|内心|心里话|没说出口的话)\s*[:：][^\]】)）］\n]*[\]】)）］]/g, '').replace(/^[ \t]*(?:心声|心理旁白|心理活动|心理|内心活动|内心|心里话|没说出口的话)\s*[:：].*$/gm, '').replace(/\n{3,}/g, '\n\n').trim();

export function collectedVoiceRows(content: string | undefined | null): RoleMessageRow[] {
  const text = String(content || '');
  if (!hasCollectedVoice(text)) return text ? [{ kind: 'text', text }] : [];
  // 长模式：文字行不再按句拆泡，收藏室一段话就是一段话；语音行文字与气泡同一遍清洗
  return splitRoleMessageRows(text, 'long')
    .map((row) => ({ ...row, text: stripInner(compactText(row.text)) }))
    .filter((row) => !!row.text);
}

/**
 * 收藏室语音卡的 playbackId 必须与聊天气泡的 `${message.id}:voice:${rowIdx}` 完全同口径——
 * tts.ts 的缓存键含 id，口径不同就会让聊天里已合成过的同一句在收藏室再付费合成一次。
 * 这里逐字复刻 MessageBubble 非高级渲染路径对角色消息的行下标推导：
 *   漫游信封解包 → 心声剥离 → 内联媒体抽出正文 → 协议清洗 → 按角色气泡模式拆行
 *   → stripInner(compactText) 去空 → 非语音行按贴纸展开（语音行原样）→ 展开后的下标。
 * 返回按出现顺序排列的每条语音行的 playbackId。含贴纸/高级标记/引用/系统小注开头的消息走的是
 * 另一条渲染路径，下标可能不同——那时只是首次点播多合成一次（一次性、点击才发生），不会出错。
 */
export function chatVoicePlaybackIds(messageId: string, content: string | undefined | null, bubbleMode: RoleBubbleMode = 'short'): string[] {
  const raw = String(content || '');
  const envelopeText = unwrapRoamChatEnvelope(raw);
  const envelopeInner = envelopeText !== raw ? extractInnerVoicePreservingArtifacts(envelopeText) : null;
  const visibleContent = envelopeInner?.content ?? envelopeText;
  const bodyText = extractInlineChatMedia(visibleContent).text;
  const rows = splitRoleMessageRows(mapChatContentText(bodyText, stripDisplayProtocols), bubbleMode || 'short', false);
  const segments: string[] = [];
  const voiceRowIndexes = new Set<number>();
  for (const row of rows) {
    const text = stripInner(compactText(row.text));
    if (!text) continue;
    if (row.kind === 'voice') voiceRowIndexes.add(segments.length);
    segments.push(text);
  }
  const ids: string[] = [];
  let expandedLength = 0;
  segments.forEach((segment, index) => {
    if (voiceRowIndexes.has(index)) { ids.push(`${messageId}:voice:${expandedLength}`); expandedLength += 1; return; }
    for (const part of splitStickerContent(segment)) {
      const text = part.type === 'sticker' ? `![${part.alt}](${part.src})` : part.text;
      if (text.trim()) expandedLength += 1;
    }
  });
  return ids;
}
