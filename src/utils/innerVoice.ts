import { unwrapRoamChatEnvelope } from './roamChatEnvelope.ts';
import { restoreChatArtifacts, vaultChatArtifacts } from './chatArtifacts.ts';

export interface ExtractedInnerVoice {
  content: string;
  innerVoice: string;
}

const normalizeProtocolBrackets = (text: string): string => String(text || '')
  .replace(/［/g, '[').replace(/］/g, ']');

/** Separates role-authored visible inner voice from provider reasoning events. */
export function extractInnerVoice(text: string): ExtractedInnerVoice {
  if (!text) return { content: text, innerVoice: '' };
  const thoughts: string[] = [];
  let out = normalizeProtocolBrackets(text);
  out = out.replace(
    /[[【(（]\s*(?:心声|心理旁白|心理活动|心理|内心活动|内心|心里话|没说出口的话)\s*[:：]\s*([^\]】)）\n]*)\s*[\]】)）]/g,
    (_match, value) => { const clean = String(value).trim(); if (clean) thoughts.push(clean); return ''; },
  );
  out = out.replace(
    /^[ \t]*(?:\*\*|__)?(?:心声|心理旁白|心理活动|心理|内心活动|内心|心里话|没说出口的话)(?:\*\*|__)?\s*[:：]\s*(?:\*\*|__)?\s*(.+)$/gm,
    (_match, value) => {
      const clean = String(value).replace(/(?:\*\*|__)\s*$/, '').trim();
      if (clean) thoughts.push(clean);
      return '';
    },
  );
  out = out.replace(/[[【(（]\s*[\]】)）]/g, '');
  return {
    content: out.replace(/[ \t]+\n/g, '\n').replace(/\n{2,}/g, '\n').trim(),
    innerVoice: thoughts.join('\n'),
  };
}

/** 命名附件是原样数据，不把文件里的“心理/心声”示例抽成角色心声。 */
export function extractInnerVoicePreservingArtifacts(text: string): ExtractedInnerVoice {
  const vault = vaultChatArtifacts(unwrapRoamChatEnvelope(text));
  const extracted = extractInnerVoice(vault.text);
  return { ...extracted, content: restoreChatArtifacts(extracted.content, vault) };
}
