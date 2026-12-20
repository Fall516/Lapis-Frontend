import { reportStorageFailure, setLocalStorageWithCacheRecovery } from './storageFailure.ts';
import { normalizeRoamActivities } from './roamActivities.ts';
import { clampPrivateAsidePerDay } from './privateAside.ts';

export interface RoleInteractionPreferences {
  proactiveClosenessEnabled?: boolean;
  fragileHeartEnabled?: boolean;
  innerVoiceEnabled?: boolean;
  roamActivities?: string[];
  gardenGamesEnabled?: boolean;
  roamGroupChatEnabled?: boolean;
  privateAsideOff?: boolean;
  privateAsidePerDay?: number;
}

export type RoleInteractionPreferenceMap = Record<string, RoleInteractionPreferences>;

export const ROLE_INTERACTION_PREFERENCES_KEY = 'pgy-role-interaction-preferences-v1';
const MAX_SAVED_ROLES = 512;
const MAX_ROLE_ID_CHARS = 160;

type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
type ArchiveConfirmation = {
  raw: string;
  completion: Promise<{ ok: boolean; current: boolean }>;
};

function cleanRoleId(value: unknown): string {
  return String(value || '').trim().slice(0, MAX_ROLE_ID_CHARS);
}

function normalizeEntry(value: unknown): RoleInteractionPreferences | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as RoleInteractionPreferences;
  const next: RoleInteractionPreferences = {};
  if (typeof raw.proactiveClosenessEnabled === 'boolean') next.proactiveClosenessEnabled = raw.proactiveClosenessEnabled;
  if (typeof raw.fragileHeartEnabled === 'boolean') next.fragileHeartEnabled = raw.fragileHeartEnabled;
  if (typeof raw.innerVoiceEnabled === 'boolean') next.innerVoiceEnabled = raw.innerVoiceEnabled;
  if (Array.isArray(raw.roamActivities)) next.roamActivities = normalizeRoamActivities(raw.roamActivities);
  if (typeof raw.gardenGamesEnabled === 'boolean') next.gardenGamesEnabled = raw.gardenGamesEnabled;
  if (typeof raw.roamGroupChatEnabled === 'boolean') next.roamGroupChatEnabled = raw.roamGroupChatEnabled;
  if (typeof raw.privateAsideOff === 'boolean') next.privateAsideOff = raw.privateAsideOff;
  if (typeof raw.privateAsidePerDay === 'number' && Number.isFinite(raw.privateAsidePerDay)) {
    next.privateAsidePerDay = clampPrivateAsidePerDay(raw.privateAsidePerDay);
  }
  return Object.keys(next).length ? next : undefined;
}

/**
 * 角色互动和漫游选择很小，却不能和整份 App 主设置共沉浮。主档曾因浏览器配额写失败时，
 * 这份按角色的几十字节保险仍能恢复用户最后一次明确选择；它不进入 prompt、记忆或网络。
 */
export function readRoleInteractionPreferences(
  storage: Pick<Storage, 'getItem'> = localStorage,
): RoleInteractionPreferenceMap {
  try {
    const raw = JSON.parse(storage.getItem(ROLE_INTERACTION_PREFERENCES_KEY) || '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const next: RoleInteractionPreferenceMap = {};
    for (const [rawId, value] of Object.entries(raw).slice(0, MAX_SAVED_ROLES)) {
      const id = cleanRoleId(rawId);
      const entry = normalizeEntry(value);
      if (id && entry) next[id] = entry;
    }
    return next;
  } catch {
    return {};
  }
}

function writeRoleInteractionPreferences(
  next: RoleInteractionPreferenceMap,
  storage: PreferenceStorage,
  archiveCompletion?: ArchiveConfirmation['completion'],
): boolean {
  const result = setLocalStorageWithCacheRecovery(
    storage,
    ROLE_INTERACTION_PREFERENCES_KEY,
    JSON.stringify(next),
  );
  if (!result.ok) {
    const report = () => reportStorageFailure(result.error, '角色互动设置', { confirmed: true, backend: 'localStorage' });
    if (archiveCompletion) {
      // Wait for this exact role choice in the complete archive, never an older
      // successful fallback status. Superseded writes are reported by their owner.
      void archiveCompletion.then((saved) => {
        if (!saved.ok && saved.current) report();
      }, report);
    } else report();
  }
  return result.ok;
}

export function saveRoleInteractionPreferences(
  roleId: string,
  patch: RoleInteractionPreferences,
  storage: PreferenceStorage = localStorage,
  archiveConfirmation?: ArchiveConfirmation | null,
): boolean {
  const id = cleanRoleId(roleId);
  if (!id) return false;
  const current = readRoleInteractionPreferences(storage);
  const entry = normalizeEntry({ ...(current[id] || {}), ...patch });
  if (!entry) return true;
  const next = { ...current, [id]: entry };
  let archiveCompletion: ArchiveConfirmation['completion'] | undefined;
  if (archiveConfirmation) {
    try {
      const role = JSON.parse(archiveConfirmation.raw)?.state?.roles?.find((value: { id?: string }) => value.id === id);
      const matches = role && Object.entries(entry).every(([key, value]) => typeof value === 'boolean'
        ? !!role[key] === value
        : JSON.stringify(role[key]) === JSON.stringify(value));
      if (matches) archiveCompletion = archiveConfirmation.completion;
    } catch { /* A malformed or unrelated archive cannot confirm these choices. */ }
  }
  return writeRoleInteractionPreferences(next, storage, archiveCompletion);
}

export function removeRoleInteractionPreferences(
  roleId: string,
  storage: PreferenceStorage = localStorage,
): boolean {
  const id = cleanRoleId(roleId);
  const current = readRoleInteractionPreferences(storage);
  if (!id || !(id in current)) return true;
  const { [id]: _removed, ...next } = current;
  return writeRoleInteractionPreferences(next, storage);
}

export function replaceRoleInteractionPreferencesFromRoles(
  roles: Array<{
    id: string;
    proactiveClosenessEnabled?: boolean;
    fragileHeartEnabled?: boolean;
    innerVoiceEnabled?: boolean;
    roamActivities?: string[];
    gardenGamesEnabled?: boolean;
    roamGroupChatEnabled?: boolean;
    privateAsideOff?: boolean;
    privateAsidePerDay?: number;
  }> | undefined,
  storage: PreferenceStorage = localStorage,
): boolean {
  const next: RoleInteractionPreferenceMap = {};
  for (const role of (roles || []).slice(0, MAX_SAVED_ROLES)) {
    const id = cleanRoleId(role?.id);
    if (!id) continue;
    next[id] = {
      ...normalizeEntry(role),
      proactiveClosenessEnabled: !!role.proactiveClosenessEnabled,
      fragileHeartEnabled: !!role.fragileHeartEnabled,
      innerVoiceEnabled: !!role.innerVoiceEnabled,
    };
  }
  return writeRoleInteractionPreferences(next, storage);
}

export function applyRoleInteractionPreferences<T extends {
  id: string;
  proactiveClosenessEnabled?: boolean;
  fragileHeartEnabled?: boolean;
  innerVoiceEnabled?: boolean;
}>(roles: T[], saved: RoleInteractionPreferenceMap = readRoleInteractionPreferences()): T[] {
  return roles.map((role) => {
    const entry = saved[role.id];
    if (!entry) return role;
    return {
      ...role,
      ...(typeof entry.proactiveClosenessEnabled === 'boolean'
        ? { proactiveClosenessEnabled: entry.proactiveClosenessEnabled }
        : {}),
      ...(typeof entry.fragileHeartEnabled === 'boolean'
        ? { fragileHeartEnabled: entry.fragileHeartEnabled }
        : {}),
      ...(typeof entry.innerVoiceEnabled === 'boolean'
        ? { innerVoiceEnabled: entry.innerVoiceEnabled }
        : {}),
      ...(entry.roamActivities ? { roamActivities: [...entry.roamActivities] } : {}),
      ...(typeof entry.gardenGamesEnabled === 'boolean' ? { gardenGamesEnabled: entry.gardenGamesEnabled } : {}),
      ...(typeof entry.roamGroupChatEnabled === 'boolean' ? { roamGroupChatEnabled: entry.roamGroupChatEnabled } : {}),
      ...(typeof entry.privateAsideOff === 'boolean' ? { privateAsideOff: entry.privateAsideOff } : {}),
      ...(typeof entry.privateAsidePerDay === 'number' ? { privateAsidePerDay: entry.privateAsidePerDay } : {}),
    };
  });
}
