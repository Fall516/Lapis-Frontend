import {
  AMBIENT_MEMORY_LINES_MAX,
  CLAUDE_DEFAULT_COLD_ROTATE_MINS,
  CLAUDE_DEFAULT_COLD_ROTATE_TOKENS,
  claudeProfileDefaults,
} from './claudeRotationDefaults.ts';
import { authoritativeRoleRotation, roleSessionAuthoritiesCurrent } from './roleSessionAuthority.ts';
import {
  REQUIRED_ROTATION_PROFILE_NAMES,
  ROTATION_PROFILE_NAMES,
  type QuotaMode,
} from '../../shared/conversationModes.mjs';

export type ClaudeRotationProfileName = 'normal' | 'light' | 'game' | 'minimal';

export interface ClaudeRotationProfile {
  sessionRotateOff?: boolean;
  sessionRotateN?: number;
  sessionRotateTokens?: number;
  sessionRotateTokensOff?: boolean; // 二〇二六〇九一一批·热包袱独立开关：true=关（门槛数字原样保留不下发）
  sessionCompactOff?: boolean;
  sessionCompactTokens?: number;
  sessionCompactRetryHours?: number;
  coldRotateMins?: number;
  coldRotateTokens?: number;
  // 二〇二六〇九一五批·额度设置「每模式各一份」：兜底/表情/智能家居从每角色标量收编进三档 profile，
  // 缺档只运行时继承旧标量(见 resolveClaudeRotationProfile)，绝不迁移覆盖用户已存的值。
  lightFallbackOff?: boolean;
  lightGraceSeconds?: number;
  lightMemoryChars?: number;
  dailyMemoryChars?: number;
  roamMemoryChars?: number;
  // 普通轮每轮最多浮起几条旧记忆（0~4）；与上面三项同属记忆预算，走同一修订号与同步正本。
  ambientMemoryLines?: number;
  stickerMenuOff?: boolean;
  stickerMenuRounds?: number;
  smartHomeOff?: boolean;
  smartHomeMinutes?: number;
  revision?: number;
}

/**
 * 极简专属：情感手册（主动亲近＋脆弱的心）、稳定绑定世界书、身份世界书在极简组装时是否照带。
 * 默认关；角色原件和角色自己的开关一字不改，其它模式不读这三项。
 */
export interface MinimalProfileSwitches {
  emotionManualOn?: boolean;
  stableWorldbookOn?: boolean;
  identityWorldbookOn?: boolean;
}

export type ClaudeRotationProfiles = Partial<Record<ClaudeRotationProfileName, ClaudeRotationProfile>>
  & { minimal?: ClaudeRotationProfile & MinimalProfileSwitches };

export interface ClaudeRotationProfileRole extends ClaudeRotationProfile {
  id?: string;
  quotaMode?: QuotaMode;
  rotationSettingsRevision?: number;
  rotationProfiles?: ClaudeRotationProfiles;
}

const wholeOr = (value: unknown, fallback: number): number => {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};
const ambientLinesOr = (value: unknown, fallback: number): number =>
  Number.isSafeInteger(value) && (value as number) >= 0 ? Math.min(AMBIENT_MEMORY_LINES_MAX, value as number) : fallback;
const retryHoursOr = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    && value <= Number.MAX_SAFE_INTEGER / 3600000 ? value : fallback;

/**
 * 极简首次默认：轻量当前有效值减半。字数取非负整数的一半；条数奇数向上取整，免得 1 条直接变 0；
 * 0 仍是 0。换窗/压缩门槛、冷却、表情与家居设置原样照搬，不替用户改。
 */
function minimalStartingProfile(light: Required<ClaudeRotationProfile>): Required<ClaudeRotationProfile> {
  return {
    ...light,
    lightMemoryChars: Math.floor(light.lightMemoryChars / 2),
    dailyMemoryChars: Math.floor(light.dailyMemoryChars / 2),
    roamMemoryChars: Math.floor(light.roamMemoryChars / 2),
    ambientMemoryLines: Math.ceil(light.ambientMemoryLines / 2),
    revision: 0,
  };
}

/**
 * 旧的五个标量是用户现有自定义正本。某个模式尚未单独编辑时只在运行时继承它，
 * 不做迁移、不写回默认数值；第一次编辑该模式后才落一份完整独立快照。
 */
export function resolveClaudeRotationProfile(
  role: ClaudeRotationProfileRole,
  profileName: ClaudeRotationProfileName,
): Required<ClaudeRotationProfile> {
  // 尚未建立极简档时，运行时按轻量当前有效值减半看待（不落盘）；建档见 createMinimalRotationProfile。
  const profile: ClaudeRotationProfile = profileName === 'minimal' && !role.rotationProfiles?.minimal
    ? minimalStartingProfile(resolveClaudeRotationProfile(role, 'light'))
    : role.rotationProfiles?.[profileName] || {};
  // 三模式各自默认只在“本模式档 → 角色旧标量”都没有保存值时才补位。
  const defaults = claudeProfileDefaults(profileName);
  const resolved = {
    sessionRotateOff: profile.sessionRotateOff ?? role.sessionRotateOff ?? false,
    sessionRotateN: wholeOr(profile.sessionRotateN ?? role.sessionRotateN, 150),
    sessionRotateTokens: wholeOr(
      profile.sessionRotateTokens ?? role.sessionRotateTokens,
      defaults.sessionRotateTokens,
    ),
    sessionRotateTokensOff: profile.sessionRotateTokensOff ?? role.sessionRotateTokensOff ?? false,
    sessionCompactOff: profile.sessionCompactOff ?? role.sessionCompactOff ?? false,
    sessionCompactTokens: wholeOr(
      profile.sessionCompactTokens ?? role.sessionCompactTokens,
      defaults.sessionCompactTokens,
    ),
    sessionCompactRetryHours: retryHoursOr(profile.sessionCompactRetryHours ?? role.sessionCompactRetryHours, 6),
    coldRotateMins: wholeOr(
      profile.coldRotateMins ?? role.coldRotateMins,
      CLAUDE_DEFAULT_COLD_ROTATE_MINS,
    ),
    coldRotateTokens: wholeOr(
      profile.coldRotateTokens ?? role.coldRotateTokens,
      CLAUDE_DEFAULT_COLD_ROTATE_TOKENS,
    ),
    lightFallbackOff: profile.lightFallbackOff ?? role.lightFallbackOff ?? false,
    lightGraceSeconds: wholeOr(profile.lightGraceSeconds ?? role.lightGraceSeconds, 8),
    lightMemoryChars: wholeOr(profile.lightMemoryChars ?? role.lightMemoryChars, 4000),
    dailyMemoryChars: wholeOr(profile.dailyMemoryChars ?? role.dailyMemoryChars,
      wholeOr(profile.lightMemoryChars ?? role.lightMemoryChars, 4000)),
    roamMemoryChars: wholeOr(profile.roamMemoryChars ?? role.roamMemoryChars,
      wholeOr(profile.lightMemoryChars ?? role.lightMemoryChars, 4000)),
    ambientMemoryLines: ambientLinesOr(profile.ambientMemoryLines, defaults.ambientMemoryLines),
    stickerMenuOff: profile.stickerMenuOff ?? role.stickerMenuOff ?? defaults.stickerMenuOff,
    stickerMenuRounds: wholeOr(profile.stickerMenuRounds ?? role.stickerMenuRounds, defaults.stickerMenuRounds),
    smartHomeOff: profile.smartHomeOff ?? role.smartHomeOff ?? defaults.smartHomeOff,
    smartHomeMinutes: wholeOr(profile.smartHomeMinutes ?? role.smartHomeMinutes, defaults.smartHomeMinutes),
    revision: wholeOr(profile.revision ?? role.rotationSettingsRevision, 0),
  };
  const saved = authoritativeRoleRotation(role.id, profileName);
  // 预算有独立版本：即时保存预算不会替换换窗阈值或制造更高的换窗版本。
  if (saved && (saved.memorySettingsRevision ?? saved.revision) >= resolved.revision) {
    resolved.lightMemoryChars = saved.lightMemoryChars ?? resolved.lightMemoryChars;
    resolved.dailyMemoryChars = saved.dailyMemoryChars ?? profile.dailyMemoryChars ?? role.dailyMemoryChars ?? resolved.lightMemoryChars;
    resolved.roamMemoryChars = saved.roamMemoryChars ?? profile.roamMemoryChars ?? role.roamMemoryChars ?? resolved.lightMemoryChars;
    resolved.ambientMemoryLines = ambientLinesOr(saved.ambientMemoryLines, resolved.ambientMemoryLines);
  }
  if (saved && saved.revision > 0 && saved.revision >= resolved.revision) return {
    ...resolved,
    sessionRotateOff: !saved.enabled,
    // 0 是用户保存的有效值（按 token/冷却条件换血），不能被旧页面的轮数兜底覆盖。
    sessionRotateN: saved.after,
    sessionRotateTokens: saved.tokens,
    // 正本尚未收编热包袱开关时沿用本机解析值，绝不把用户亲手关掉的开关悄悄打开。
    sessionRotateTokensOff: saved.sessionRotateTokensOff ?? resolved.sessionRotateTokensOff,
    // 正本尚未收编同窗压缩字段时沿用本机解析值，绝不把用户关掉的开关悄悄打开。
    sessionCompactOff: saved.sessionCompactOff ?? resolved.sessionCompactOff,
    sessionCompactTokens: saved.sessionCompactTokens ?? resolved.sessionCompactTokens,
    sessionCompactRetryHours: saved.sessionCompactRetryHours ?? resolved.sessionCompactRetryHours,
    coldRotateMins: saved.coldMins,
    coldRotateTokens: saved.coldTokens,
    revision: saved.revision,
  };
  return resolved;
}

/**
 * 普通轮记忆组装读的档。游戏陪伴页签不提供条数设置，恒按原普通轮上限 4 条；
 * 备份里存的其它值原样保留、照常同步，只是不生效。
 */
export function resolveDailyMemoryProfile(
  role: ClaudeRotationProfileRole,
  profileName: ClaudeRotationProfileName,
): Required<ClaudeRotationProfile> {
  const profile = resolveClaudeRotationProfile(role, profileName);
  return profileName === 'game' ? { ...profile, ambientMemoryLines: AMBIENT_MEMORY_LINES_MAX } : profile;
}

export function activeClaudeRotationProfileName(role: Pick<ClaudeRotationProfileRole, 'quotaMode'>): 'normal' | 'light' | 'minimal' {
  return role.quotaMode === 'light' || role.quotaMode === 'minimal' ? role.quotaMode : 'normal';
}

/** 三个必备档总要同步；极简只在角色已建立极简档后才带上，绝不替没启用的角色生成。 */
export function syncedClaudeRotationProfileNames(
  role: Pick<ClaudeRotationProfileRole, 'rotationProfiles'>,
): readonly ClaudeRotationProfileName[] {
  return role.rotationProfiles?.minimal ? ROTATION_PROFILE_NAMES : REQUIRED_ROTATION_PROFILE_NAMES;
}

export function resolveMinimalProfileSwitches(
  role: Pick<ClaudeRotationProfileRole, 'rotationProfiles'>,
): Required<MinimalProfileSwitches> {
  const saved = role.rotationProfiles?.minimal;
  return {
    emotionManualOn: saved?.emotionManualOn === true,
    stableWorldbookOn: saved?.stableWorldbookOn === true,
    identityWorldbookOn: saved?.identityWorldbookOn === true,
  };
}

/** 创建用户这一次真正编辑的模式快照；不改其它模式，也不改旧标量正本。 */
export function patchClaudeRotationProfile(
  role: ClaudeRotationProfileRole,
  profileName: ClaudeRotationProfileName,
  patch: Partial<ClaudeRotationProfile & MinimalProfileSwitches>,
  revision = Date.now(),
): ClaudeRotationProfiles {
  return {
    ...(role.rotationProfiles || {}),
    [profileName]: {
      ...resolveClaudeRotationProfile(role, profileName),
      ...(profileName === 'minimal' ? resolveMinimalProfileSwitches(role) : {}),
      ...patch,
      revision: Math.max(revision, resolveClaudeRotationProfile(role, profileName).revision + 1,
        (authoritativeRoleRotation(role.id, profileName)?.memorySettingsRevision ?? 0) + 1),
    },
  };
}

/**
 * 额度卡的用户编辑入口。快照会带新修订号整份同步三档，所以只能建立在本次连接已装好的
 * 服务器正本上；正本未到时不落快照，免得本机旧值或默认值盖掉服务器上用户保存的值。
 */
export function editClaudeRotationProfile(
  role: ClaudeRotationProfileRole,
  profileName: ClaudeRotationProfileName,
  patch: Partial<ClaudeRotationProfile & MinimalProfileSwitches>,
  revision = Date.now(),
): ClaudeRotationProfiles | null {
  if (!roleSessionAuthoritiesCurrent()) return null;
  return patchClaudeRotationProfile(role, profileName, patch, revision);
}

/**
 * 第一次启用极简时建立一次独立快照：以本次连接已装好的轻量可信设置为底按 minimalStartingProfile 减半，
 * 三项极简专属开关默认关。已有极简档时原样返回，以后轻量和极简各改各的；正本未到时不建。
 */
export function createMinimalRotationProfile(
  role: ClaudeRotationProfileRole,
  revision = Date.now(),
): ClaudeRotationProfiles | null {
  if (!roleSessionAuthoritiesCurrent()) return null;
  if (role.rotationProfiles?.minimal) return role.rotationProfiles;
  return patchClaudeRotationProfile(role, 'minimal', {}, revision);
}
