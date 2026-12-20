import { AMBIENT_MEMORY_LINES_MAX } from './claudeRotationDefaults.ts';
import { resolveDailyMemoryProfile, type ClaudeRotationProfileRole } from './claudeRotationProfiles.ts';
import { PERSONALITY_EVIDENCE_MAX_CHARS, PERSONALITY_EVIDENCE_MAX_ITEMS } from './personalityEvidencePolicy.ts';
import { authoritativeInitialBase, roleSessionAuthoritiesCurrent } from './roleSessionAuthority.ts';

/**
 * 初始底座策略：新会话或压缩后第一轮底座补充用的预算，每角色一份、各模式共用。
 * 名单须与服务器 roleSessionContinuity.ts 的 initialBaseKeys、roleSessionAuthority.ts 的校验一致。
 */
export interface InitialBasePolicy {
  dailyMemoryChars: number;
  ambientMemoryLines: number;
  lightMemoryChars: number;
  roamMemoryChars: number;
  personalityItems: number;
  personalityChars: number;
  revision: number;
}
export const INITIAL_BASE_KEYS = ['dailyMemoryChars', 'ambientMemoryLines', 'lightMemoryChars', 'roamMemoryChars',
  'personalityItems', 'personalityChars', 'revision'] as const;

export interface ResolvedInitialBasePolicy extends InitialBasePolicy {
  /** saved：角色单独保存过；normal：尚未保存，运行时按「正常」当前有效值看待（不落盘）。 */
  source: 'saved' | 'normal';
}

export type InitialBasePolicyRole = ClaudeRotationProfileRole & { initialBasePolicy?: InitialBasePolicy };

export function validInitialBasePolicy(value: unknown): value is InitialBasePolicy {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return INITIAL_BASE_KEYS.every((key) => Number.isSafeInteger(row[key]) && (row[key] as number) >= 0)
    && (row.revision as number) > 0;
}

const pick = (value: InitialBasePolicy): InitialBasePolicy =>
  Object.fromEntries(INITIAL_BASE_KEYS.map((key) => [key, value[key]])) as unknown as InitialBasePolicy;

export function resolveInitialBasePolicy(role: InitialBasePolicyRole): ResolvedInitialBasePolicy {
  const own = validInitialBasePolicy(role.initialBasePolicy) ? role.initialBasePolicy : undefined;
  const server = authoritativeInitialBase(role.id);
  const saved = server && (!own || server.revision >= own.revision) ? server : own;
  if (saved) return { ...pick(saved), ambientMemoryLines: Math.min(AMBIENT_MEMORY_LINES_MAX, saved.ambientMemoryLines), source: 'saved' };
  const normal = resolveDailyMemoryProfile(role, 'normal');
  return {
    dailyMemoryChars: normal.dailyMemoryChars,
    ambientMemoryLines: normal.ambientMemoryLines,
    lightMemoryChars: normal.lightMemoryChars,
    roamMemoryChars: normal.roamMemoryChars,
    personalityItems: PERSONALITY_EVIDENCE_MAX_ITEMS,
    personalityChars: PERSONALITY_EVIDENCE_MAX_CHARS,
    revision: 0,
    source: 'normal',
  };
}

/**
 * 用户第一次真正编辑时才建立完整独立快照，之后和各模式各改各的。快照会带新修订号同步到服务器，
 * 所以只能建立在本次连接已装好的正本上；正本未到时不建，免得本机旧值或默认值盖掉服务器上保存的值。
 */
export function editInitialBasePolicy(
  role: InitialBasePolicyRole,
  patch: Partial<Omit<InitialBasePolicy, 'revision'>>,
  revision = Date.now(),
): InitialBasePolicy | null {
  if (!roleSessionAuthoritiesCurrent()) return null;
  const current = resolveInitialBasePolicy(role);
  const next = { ...pick(current), ...patch, revision: Math.max(revision, current.revision + 1) };
  next.ambientMemoryLines = Math.min(AMBIENT_MEMORY_LINES_MAX, next.ambientMemoryLines);
  return validInitialBasePolicy(next) ? next : null;
}
