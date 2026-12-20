import { quotaProfileSwitchDefaults } from '../../shared/quotaProfileDefaults.mjs';
import type { RotationProfileName, RequiredRotationProfileName } from '../../shared/conversationModes.mjs';

// 产品历史默认值保持不动；它只用于新角色/字段缺失，绝不能覆盖用户已经保存的自定义值。
// 2026-08-20 曾错误把name强迁到 15万/59分/6万。下面两个版本号只用于精确识别并
// 撤回那一次错误快照：除此之外，迁移和 bridge 都不得猜测、归一化或重写用户设置。
// 2026-11-09 用户指定三模式各自默认（normal/light 换血 100万，game 30万）；仍只补缺字段。
export const CLAUDE_DEFAULT_SESSION_ROTATE_TOKENS = 1_000_000;
export const CLAUDE_GAME_DEFAULT_SESSION_ROTATE_TOKENS = 300_000;
export const CLAUDE_DEFAULT_COLD_ROTATE_MINS = 59;
export const CLAUDE_DEFAULT_COLD_ROTATE_TOKENS = 30_000;
// 同窗自压缩缺省：只用于从未保存过该字段的角色；用户已保存的值（包括 150000）始终优先保留。
// normal 30万、light 50万；game 档压缩字段不参与执行，保留原 10万。
export const CLAUDE_DEFAULT_SESSION_COMPACT_TOKENS = 300_000;
export const CLAUDE_LIGHT_DEFAULT_SESSION_COMPACT_TOKENS = 500_000;
export const CLAUDE_GAME_DEFAULT_SESSION_COMPACT_TOKENS = 100_000;

// 普通轮（非点名召回、非问定义）每轮最多浮起几条旧记忆。4 = 原有普通轮上限，正常与游戏陪伴不变；
// 轻量默认 2（约减半）。点名召回 9 席、问定义证据不受这个数限制。
export const AMBIENT_MEMORY_LINES_MAX = 4;
export const LIGHT_DEFAULT_AMBIENT_MEMORY_LINES = 2;

export type ClaudeProfileDefaultName = RotationProfileName;

export interface ClaudeProfileDefaults {
  sessionRotateTokens: number;
  sessionCompactTokens: number;
  stickerMenuOff: boolean;
  stickerMenuRounds: number;
  smartHomeOff: boolean;
  smartHomeMinutes: number;
  ambientMemoryLines: number;
}

const PROFILE_TOKEN_DEFAULTS: Record<RequiredRotationProfileName, Pick<ClaudeProfileDefaults, 'sessionRotateTokens' | 'sessionCompactTokens'>> = {
  normal: { sessionRotateTokens: CLAUDE_DEFAULT_SESSION_ROTATE_TOKENS, sessionCompactTokens: CLAUDE_DEFAULT_SESSION_COMPACT_TOKENS },
  light: { sessionRotateTokens: CLAUDE_DEFAULT_SESSION_ROTATE_TOKENS, sessionCompactTokens: CLAUDE_LIGHT_DEFAULT_SESSION_COMPACT_TOKENS },
  game: { sessionRotateTokens: CLAUDE_GAME_DEFAULT_SESSION_ROTATE_TOKENS, sessionCompactTokens: CLAUDE_GAME_DEFAULT_SESSION_COMPACT_TOKENS },
};

/** 某模式在既无该模式保存值、也无角色旧标量时采用的默认值。极简是更省的轻量，缺字段时按轻量补位。 */
export function claudeProfileDefaults(profileName: ClaudeProfileDefaultName): ClaudeProfileDefaults {
  const name: RequiredRotationProfileName = profileName === 'minimal' ? 'light'
    : profileName === 'light' || profileName === 'game' ? profileName : 'normal';
  return { ...PROFILE_TOKEN_DEFAULTS[name], ...quotaProfileSwitchDefaults(name), stickerMenuRounds: 8, smartHomeMinutes: 5,
    ambientMemoryLines: name === 'light' ? LIGHT_DEFAULT_AMBIENT_MEMORY_LINES : AMBIENT_MEMORY_LINES_MAX };
}
