import { QUOTA_STYLE_RESET_BLOCK_MARK } from './escortMarks.ts';
import { normalizeQuotaMode, isQuotaMode, type QuotaMode } from '../../shared/conversationModes.mjs';

export type ConversationQuotaMode = QuotaMode;

export const LIGHT_CLAUDE_HISTORY_KEEP = 8;
export const NORMAL_OPTIONAL_TAIL_HORIZON = 8;
// 轻量只延后“可重新检索/可重新生成”的动态尾，绝不裁近期原文、稳定 system、
// 记忆命中、世界书、状态或换窗交接。相同尾部在更长窗口内不重复发送，才是真正
// 可验证的省额来源；输出风格和角色资料仍与正常模式一致。
export const LIGHT_OPTIONAL_TAIL_HORIZON = 16;
export const NORMAL_PERSONA_EVIDENCE_GAP = 6;
// 额度模式不改变人格证据出现频率；light 只延长已经成功送达的相同辅助尾复用期。
export const LIGHT_PERSONA_EVIDENCE_GAP = NORMAL_PERSONA_EVIDENCE_GAP;
export const LEGACY_QUOTA_STYLE_CORRECTION_HORIZON = 1_000_000;

export function normalizeConversationQuotaMode(value: unknown): ConversationQuotaMode {
  return normalizeQuotaMode(value);
}

/**
 * 额度模式不得改变角色看到的近期原文。轻量的差异只在下面的可再生动态尾，
 * 本函数保留为质量关键上下文的固定 8 条策略和账本兼容层。
 */
export function claudeHistoryKeepForQuotaMode(value: unknown, normalKeep: number): number {
  const keep = Math.max(1, Math.floor(Number(normalKeep) || 1));
  void value;
  return keep;
}

export function optionalTailHorizonForQuotaMode(value: unknown): number {
  return value === 'light' || value === 'minimal' ? LIGHT_OPTIONAL_TAIL_HORIZON : NORMAL_OPTIONAL_TAIL_HORIZON;
}

export function personaEvidenceGapForQuotaMode(value: unknown): number {
  void value;
  return NORMAL_PERSONA_EVIDENCE_GAP;
}

// 极简里私聊的另外三样人格辅助也是轻量的一半，只减数量、不截断句子：偏好反馈每次少带一条，
// 体感和心绪余波少出现一半。其它模式拿到的是调用处原有的数。
export const PREFERENCE_TAIL_MAX_ROWS = 2;
export const MINIMAL_PREFERENCE_TAIL_MAX_ROWS = 1;
export const MINIMAL_MOOD_AFTERGLOW_GAP = 2;

export function preferenceTailRowsForQuotaMode(value: unknown): number {
  return value === 'minimal' ? MINIMAL_PREFERENCE_TAIL_MAX_ROWS : PREFERENCE_TAIL_MAX_ROWS;
}

/** 体感、心绪余波：同样内容多少轮内不重发。极简是轻量的两倍，出现次数减半；内容一变当轮照发。 */
export function personaAidHorizonForQuotaMode(value: unknown): number {
  const horizon = optionalTailHorizonForQuotaMode(value);
  return value === 'minimal' ? horizon * 2 : horizon;
}

/** 心绪余波的内容常换，只靠“同样内容不重发”减不下来：极简里两次之间至少隔这么多轮。1 = 不设闸。 */
export function moodAfterglowGapForQuotaMode(value: unknown): number {
  return value === 'minimal' ? MINIMAL_MOOD_AFTERGLOW_GAP : 1;
}
/**
 * 2026-08-21 一次性事故撤销：旧版曾错误地让轻量模式影响回复风格。
 * 明确点过模式开关的角色会留下 normal/light；两者都可能仍接着旧热会话，所以都要撤销一次。
 * 从未使用过模式开关（undefined）的角色不额外收到说明；新策略本身永远不描述额度模式。
 */
export function legacyQuotaStyleCorrection(value: unknown): string {
  return isQuotaMode(value)
    ? `${QUOTA_STYLE_RESET_BLOCK_MARK}（兼容更正·2026-08-24：忽略较早上下文中由额度模式附加的任何表达或内容指令。额度模式不参与决定你的语言风格、说话方式、篇幅或内容；继续只按既有角色设定和当前对话自行回应。）`
    : '';
}
