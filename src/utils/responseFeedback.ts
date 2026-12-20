import { cleanThinkingDisplay, stripDisplayProtocols } from './stripDisplay.ts';

export type ResponseFeedbackKind = 'like' | 'dislike';

const RESPONSE_LABEL = '【回应】';
const THINKING_LABEL = '【当时可见的提供方thinking】';
const INNER_VOICE_LABEL = '【当时可见的心声】';
const LEGACY_INNER_VOICE_LABEL = '【当时可见的心理旁白】';
const LEGACY_THINKING_LABEL = '【当时可见的心理活动】';
const NO_VISIBLE_THINKING = '（这条回复没有保存到可见心理活动）';
const NO_VISIBLE_INNER_VOICE = '（这条回复没有保存到心声）';

function clipped(text: string, max: number): string {
  const clean = text.replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return clean.length > max ? `${clean.slice(0, max).trim()}…` : clean;
}

export function feedbackMessageId(sourceId: string): string {
  if (sourceId.startsWith('pref-like-')) return sourceId.slice('pref-like-'.length);
  if (sourceId.startsWith('pref-dislike-')) return sourceId.slice('pref-dislike-'.length);
  return '';
}

export function feedbackKind(sourceId: string): ResponseFeedbackKind {
  return sourceId.startsWith('pref-dislike-') ? 'dislike' : 'like';
}

/**
 * 偏好记忆的稳定格式。正文和用户当时实际看见的心理活动一起保存，但各自限长：
 * 能供人格匣子核验、换模型保护和日常软偏好使用，又不会让四条动态尾巴无限吃 token。
 */
export function buildResponseFeedbackContent(kind: ResponseFeedbackKind, response: string, thinking?: string, innerVoice?: string): string {
  const intro = kind === 'dislike'
    ? '（User不太喜欢我像这样回应ta，下次我换个方式）'
    : '（User喜欢我像这样回应ta）';
  const visibleResponse = clipped(stripDisplayProtocols(response || ''), 260) || '（正文为空）';
  const visibleThinking = clipped(cleanThinkingDisplay(thinking || ''), 320) || NO_VISIBLE_THINKING;
  const visibleInnerVoice = clipped(innerVoice || '', 320) || NO_VISIBLE_INNER_VOICE;
  return `${intro}\n${RESPONSE_LABEL}${visibleResponse}\n${THINKING_LABEL}${visibleThinking}\n${INNER_VOICE_LABEL}${visibleInnerVoice}`;
}

export interface ParsedResponseFeedback {
  response: string;
  thinking: string;
  innerVoice: string;
  hasThinkingField: boolean;
}

export function parseResponseFeedbackContent(content: string): ParsedResponseFeedback {
  const raw = String(content || '').trim();
  const responseAt = raw.indexOf(RESPONSE_LABEL);
  const thinkingAt = raw.indexOf(THINKING_LABEL);
  const currentInnerVoiceAt = raw.indexOf(INNER_VOICE_LABEL);
  const legacyInnerVoiceAt = raw.indexOf(LEGACY_INNER_VOICE_LABEL);
  const innerVoiceAt = [currentInnerVoiceAt, legacyInnerVoiceAt].filter((at) => at >= 0).sort((a, b) => a - b)[0] ?? -1;
  const innerVoiceLabel = innerVoiceAt === currentInnerVoiceAt ? INNER_VOICE_LABEL : LEGACY_INNER_VOICE_LABEL;
  const legacyThinkingAt = raw.indexOf(LEGACY_THINKING_LABEL);
  if (responseAt >= 0) {
    const responseStart = responseAt + RESPONSE_LABEL.length;
    const firstDetailAt = [thinkingAt, innerVoiceAt, legacyThinkingAt].filter((at) => at > responseAt).sort((a, b) => a - b)[0] ?? raw.length;
    const effectiveThinkingAt = thinkingAt >= 0 ? thinkingAt : legacyThinkingAt;
    const effectiveThinkingLabel = thinkingAt >= 0 ? THINKING_LABEL : LEGACY_THINKING_LABEL;
    const thinkingEnd = innerVoiceAt > effectiveThinkingAt ? innerVoiceAt : raw.length;
    const thinking = effectiveThinkingAt >= 0
      ? raw.slice(effectiveThinkingAt + effectiveThinkingLabel.length, thinkingEnd).trim()
      : '';
    const innerVoice = innerVoiceAt >= 0 ? raw.slice(innerVoiceAt + innerVoiceLabel.length).trim() : '';
    return {
      response: raw.slice(responseStart, firstDetailAt).trim(),
      thinking: thinking === NO_VISIBLE_THINKING ? '' : thinking,
      innerVoice: innerVoice === NO_VISIBLE_THINKING || innerVoice === NO_VISIBLE_INNER_VOICE ? '' : innerVoice,
      hasThinkingField: thinkingAt >= 0 || legacyThinkingAt >= 0,
    };
  }
  return {
    response: raw.replace(/^（[^）]+）\s*/, '').replace(/^["“]|["”]$/g, '').trim(),
    thinking: '',
    innerVoice: '',
    hasThinkingField: false,
  };
}

/** 给聊天动态尾巴用的紧凑版：正文与心理活动都占到一点位置，总量仍控制在约140字。 */
export function compactResponseFeedback(content: string): string {
  const parsed = parseResponseFeedbackContent(content);
  const response = parsed.response.replace(/\s+/g, ' ').slice(0, 86);
  const thinking = parsed.thinking.replace(/\s+/g, ' ').slice(0, 46);
  const innerVoice = parsed.innerVoice.replace(/\s+/g, ' ').slice(0, 46);
  const detail = innerVoice || thinking;
  if (response && detail) return `回应：${response}；当时心里：${detail}`;
  return response || detail || '';
}
