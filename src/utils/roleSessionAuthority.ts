import type { RotationProfileName } from '../../shared/conversationModes.mjs';
type ProfileName = RotationProfileName;
// 本模块保持零运行时依赖（会被单独转译求值）；名单须与 shared/conversationModes.mjs 的 ROTATION_PROFILE_NAMES 一致。
const PROFILE_NAMES: readonly ProfileName[] = ['normal', 'light', 'game', 'minimal'];
// 名单须与 initialBasePolicy.ts 的 INITIAL_BASE_KEYS、服务器 roleSessionContinuity.ts 的 initialBaseKeys 一致。
const INITIAL_BASE_KEYS = ['dailyMemoryChars', 'ambientMemoryLines', 'lightMemoryChars', 'roamMemoryChars',
  'personalityItems', 'personalityChars', 'revision'] as const;
export type InitialBaseAuthority = Record<typeof INITIAL_BASE_KEYS[number], number>;
const validInitialBase = (value: unknown): value is InitialBaseAuthority => !!value && typeof value === 'object'
  && !Array.isArray(value) && INITIAL_BASE_KEYS.every((key) => {
    const field = (value as Record<string, unknown>)[key];
    return typeof field === 'number' && Number.isSafeInteger(field) && field >= 0;
  }) && (value as InitialBaseAuthority).revision > 0;
export interface SavedRoleRotation {
  enabled: boolean; after: number; tokens: number; coldMins: number; coldTokens: number; revision: number;
  sessionRotateTokensOff?: boolean;
  sessionCompactOff?: boolean;
  sessionCompactTokens?: number;
  sessionCompactRetryHours?: number;
  dailyMemoryChars?: number;
  lightMemoryChars?: number;
  roamMemoryChars?: number;
  ambientMemoryLines?: number;
  memorySettingsRevision?: number;
}
interface RoleSessionAuthority {
  aiId: string;
  conversationKey: string;
  outputBudget?: { revision: number };
  rotationProfiles?: Partial<Record<ProfileName, SavedRoleRotation>>;
  forgottenMessageIds?: string[];
  forgottenPrivateReplyCids?: string[];
  initialBase?: InitialBaseAuthority;
}

// 只接受服务器握手正本。不会生成 epoch、复制历史或改用户设置的版本号。
const authorities = new Map<string, RoleSessionAuthority>();
let authorityGeneration = 0;
export const roleSessionAuthorityGeneration = () => authorityGeneration;
// 本次连接的握手正本已装好。断线或重新握手期间为假：此时本机解析值可能只是旧档或默认值。
let authoritiesCurrent = false;
const currentListeners = new Set<() => void>();
function setAuthoritiesCurrent(next: boolean): void {
  if (authoritiesCurrent === next) return;
  authoritiesCurrent = next;
  for (const listener of currentListeners) listener();
}
export const roleSessionAuthoritiesCurrent = () => authoritiesCurrent;
export function subscribeRoleSessionAuthoritiesCurrent(listener: () => void): () => void {
  currentListeners.add(listener); return () => { currentListeners.delete(listener); };
}
export function markRoleSessionAuthoritiesPending(): void { setAuthoritiesCurrent(false); }
const validRetryHours = (value: unknown): boolean => value === undefined
  || (typeof value === 'number' && Number.isFinite(value) && value >= 0
    && value <= Number.MAX_SAFE_INTEGER / 3600000);
export function validRoleSessionAuthorities(rows: unknown): rows is RoleSessionAuthority[] {
  return Array.isArray(rows) && !rows.some((row) => !row || typeof row.aiId !== 'string'
    || !/^[A-Za-z0-9._:-]+$/.test(row.aiId) || typeof row.conversationKey !== 'string'
    || !row.conversationKey.trim());
}
export function installRoleSessionAuthorities(rows: unknown): boolean {
  if (!validRoleSessionAuthorities(rows)) return false;
  authorityGeneration++;
  authorities.clear();
  for (const row of rows) {
    if (!row || typeof row.aiId !== 'string' || !/^[A-Za-z0-9._:-]+$/.test(row.aiId)
      || typeof row.conversationKey !== 'string' || !row.conversationKey.trim()) continue;
    authorities.set(row.aiId, row);
  }
  setAuthoritiesCurrent(true);
  return true;
}
export function authoritativeRoleConversationKey(aiId: string): string {
  return authorities.get(aiId)?.conversationKey || '';
}
export function authoritativeRoleOutputBudgetRevision(aiId: string): number { return authorities.get(aiId)?.outputBudget?.revision || 0; }
export function confirmRoleOutputBudgetRevision(aiId: string, conversationKey: string, revision: number): boolean {
  const current = authorities.get(aiId);
  if (!current || current.conversationKey !== conversationKey || !Number.isSafeInteger(revision) || revision < 0) return false;
  if ((current.outputBudget?.revision || 0) > revision) return false;
  authorities.set(aiId, { ...current, outputBudget: { revision } });
  return true;
}
export function confirmRoleConversationKey(aiId: string, conversationKey: string): void {
  authorityGeneration++;
  authorities.set(aiId, { ...authorities.get(aiId), aiId, conversationKey });
}
/** A narrow initial read cannot replace an existing key or a newer handshake. */
export function confirmInitialRoleOutputBudgetAuthority(row: { aiId: string; conversationKey: string; revision: number }, generation: number): boolean {
  if (generation !== authorityGeneration || authorities.has(row.aiId) || !validRoleSessionAuthorities([row])
    || !Number.isSafeInteger(row.revision) || row.revision < 0) return false;
  authorities.set(row.aiId, { aiId: row.aiId, conversationKey: row.conversationKey, outputBudget: { revision: row.revision } });
  return true;
}
export function confirmRoleMemoryAuthority(row: unknown): boolean {
  if (!validRoleSessionAuthorities([row])) return false;
  const authority = row as RoleSessionAuthority;
  const current = authorities.get(authority.aiId);
  // 设置请求在途时可能发生手动换窗；迟到预算响应没有恢复旧key的权限。
  if (current && current.conversationKey !== authority.conversationKey) return false;
  const profiles = { ...current?.rotationProfiles };
  for (const name of PROFILE_NAMES) {
    const incoming = authority.rotationProfiles?.[name];
    const old = profiles[name];
    if (!incoming) continue;
    if (!old) { profiles[name] = incoming; continue; }
    if ((incoming.memorySettingsRevision ?? incoming.revision) < (old.memorySettingsRevision ?? old.revision)) continue;
    profiles[name] = { ...old, dailyMemoryChars: incoming.dailyMemoryChars ?? old.dailyMemoryChars,
      lightMemoryChars: incoming.lightMemoryChars ?? old.lightMemoryChars,
      roamMemoryChars: incoming.roamMemoryChars ?? old.roamMemoryChars,
      ...((incoming.ambientMemoryLines ?? old.ambientMemoryLines) !== undefined
        ? { ambientMemoryLines: incoming.ambientMemoryLines ?? old.ambientMemoryLines } : {}),
      memorySettingsRevision: incoming.memorySettingsRevision ?? incoming.revision };
  }
  const incomingBase = authority.initialBase, oldBase = current?.initialBase;
  const initialBase = validInitialBase(incomingBase) && (!validInitialBase(oldBase) || incomingBase.revision >= oldBase.revision)
    ? incomingBase : oldBase;
  authorities.set(authority.aiId, { ...(current || authority), rotationProfiles: profiles, ...(initialBase ? { initialBase } : {}) });
  return true;
}
export function authoritativeInitialBase(aiId: string | undefined): InitialBaseAuthority | undefined {
  const row = aiId ? authorities.get(aiId)?.initialBase : undefined;
  return validInitialBase(row) ? row : undefined;
}
export function authoritativeRoleRotation(aiId: string | undefined, profile: ProfileName): SavedRoleRotation | undefined {
  const row = aiId ? authorities.get(aiId)?.rotationProfiles?.[profile] : undefined;
  return row && typeof row.enabled === 'boolean'
    && [row.after, row.tokens, row.coldMins, row.coldTokens, row.revision]
      .every((value) => Number.isSafeInteger(value) && value >= 0)
    && (row.sessionCompactTokens === undefined
      || (Number.isSafeInteger(row.sessionCompactTokens) && row.sessionCompactTokens >= 0))
    && validRetryHours(row.sessionCompactRetryHours)
    && [row.dailyMemoryChars, row.lightMemoryChars, row.roamMemoryChars, row.ambientMemoryLines, row.memorySettingsRevision]
      .every((value) => value === undefined || (Number.isSafeInteger(value) && value >= 0)) ? row : undefined;
}

/** A control-plane ACK can update policy, but never roll back a window or a newer profile. */
export function confirmRoleRotationAuthority(row: unknown): boolean {
  if (!validRoleSessionAuthorities([row])) return false;
  const authority = row as RoleSessionAuthority;
  const current = authorities.get(authority.aiId);
  if (current && current.conversationKey !== authority.conversationKey) return false;
  const profiles = { ...current?.rotationProfiles };
  for (const name of PROFILE_NAMES) {
    const incoming = authority.rotationProfiles?.[name], old = profiles[name];
    if (!incoming || !validRetryHours(incoming.sessionCompactRetryHours) || (old && old.revision > incoming.revision)) continue;
    const tagged = incoming as SavedRoleRotation & { profile?: unknown };
    if (tagged.profile !== undefined && tagged.profile !== name) continue;
    const oldTagged = old as (SavedRoleRotation & { profile?: unknown }) | undefined;
    if (oldTagged?.profile !== undefined && oldTagged.profile !== name) continue;
    if (old && old.revision === incoming.revision) {
      const optional = ['sessionRotateTokensOff', 'sessionCompactOff', 'sessionCompactTokens', 'sessionCompactRetryHours'] as const;
      const compatible = Number.isSafeInteger(incoming.revision) && incoming.revision > 0
        && typeof incoming.enabled === 'boolean'
        && ['after', 'tokens', 'coldMins', 'coldTokens'].every(field => {
          const value = incoming[field as keyof SavedRoleRotation];
          return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
        })
        && (['enabled', 'after', 'tokens', 'coldMins', 'coldTokens', 'revision'] as const)
          .every(field => incoming[field] === old[field])
        && optional.every(field => old[field] === undefined || incoming[field] === old[field])
        && (incoming.sessionRotateTokensOff === undefined || typeof incoming.sessionRotateTokensOff === 'boolean')
        && typeof incoming.sessionCompactOff === 'boolean'
        && Number.isSafeInteger(incoming.sessionCompactTokens) && incoming.sessionCompactTokens! >= 0;
      if (!compatible) continue;
      profiles[name] = { ...old,
        ...(old.sessionRotateTokensOff === undefined && incoming.sessionRotateTokensOff !== undefined
          ? { sessionRotateTokensOff: incoming.sessionRotateTokensOff } : {}),
        ...(old.sessionCompactOff === undefined ? { sessionCompactOff: incoming.sessionCompactOff } : {}),
        ...(old.sessionCompactTokens === undefined ? { sessionCompactTokens: incoming.sessionCompactTokens } : {}),
        ...(old.sessionCompactRetryHours === undefined && incoming.sessionCompactRetryHours !== undefined
          ? { sessionCompactRetryHours: incoming.sessionCompactRetryHours } : {}),
      };
      continue; // A rotation ACK never advances independent memory settings.
    }
    profiles[name] = { ...old, ...incoming };
    if (old) {
      for (const field of ['dailyMemoryChars', 'lightMemoryChars', 'roamMemoryChars', 'ambientMemoryLines', 'memorySettingsRevision'] as const) {
        if (Object.prototype.hasOwnProperty.call(old, field)) profiles[name]![field] = old[field];
        else delete profiles[name]![field];
      }
    }
  }
  authorities.set(authority.aiId, { ...(current || authority), rotationProfiles: profiles });
  return true;
}
