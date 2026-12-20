import {
  resolveClaudeRotationProfile,
  syncedClaudeRotationProfileNames,
} from './claudeRotationProfiles.ts';
import { validInitialBasePolicy, type InitialBasePolicyRole } from './initialBasePolicy.ts';
import { confirmRoleMemoryAuthority } from './roleSessionAuthority.ts';

export type MemorySettingsSyncState = 'idle' | 'saving' | 'saved' | 'first-chat' | 'failed';
const states = new Map<string, MemorySettingsSyncState>();
const listeners = new Set<() => void>();
const queues = new Map<string, Promise<void>>();
const legacySeedAttempted = new Set<string>();
export const memorySettingsSyncState = (id: string): MemorySettingsSyncState => states.get(id) || 'idle';
export function subscribeMemorySettingsSync(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function publish(id: string, state: MemorySettingsSyncState): void {
  states.set(id, state);
  for (const listener of listeners) listener();
}
/** 只传预算，不携带线路、原文、system、窗口键；按角色串行防止迟到响应覆盖新保存。 */
export function syncRoleMemorySettings(role: InitialBasePolicyRole, onlyMissing = false): Promise<void> {
  const id = role.id;
  if (!id) return Promise.resolve();
  const profiles = Object.fromEntries(syncedClaudeRotationProfileNames(role).map((name) => {
    const p = resolveClaudeRotationProfile(role, name);
    return [name, { dailyMemoryChars: p.dailyMemoryChars, lightMemoryChars: p.lightMemoryChars,
      roamMemoryChars: p.roamMemoryChars, ambientMemoryLines: p.ambientMemoryLines, memorySettingsRevision: p.revision }];
  }));
  const initial = validInitialBasePolicy(role.initialBasePolicy) ? role.initialBasePolicy : undefined;
  publish(id, 'saving');
  const flight = (queues.get(id) || Promise.resolve()).catch(() => {}).then(async () => {
    publish(id, 'saving');
    try {
      const response = await fetch('/api/role-session/memory-settings', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aiId: id, profiles, ...(initial ? { initial } : {}), ...(onlyMissing ? { onlyMissing: true } : {}) }),
        signal: AbortSignal.timeout(8000),
      });
      const data = await response.json();
      if (response.status === 409 && data?.reason === 'missing-original') publish(id, 'first-chat');
      else if (response.ok && data?.ok === true && confirmRoleMemoryAuthority(data.authority)) publish(id, 'saved');
      else publish(id, 'failed');
    } catch { publish(id, 'failed'); }
  }).finally(() => { if (queues.get(id) === flight) queues.delete(id); });
  queues.set(id, flight);
  return flight;
}

/** 新版握手后一次性补齐旧档预算；仅填服务端缺字段，绝不以旧本机值覆盖已有正本。 */
export async function seedMissingRoleMemorySettings(roles: InitialBasePolicyRole[], authorities: unknown): Promise<void> {
  if (!Array.isArray(authorities)) return;
  await Promise.all(roles.map(async (role) => {
    if (!role.id || legacySeedAttempted.has(role.id)) return;
    const row = authorities.find((item) => item?.aiId === role.id);
    if (!row) return;
    const missing = (['normal', 'light', 'game'] as const).some((name) =>
      ['dailyMemoryChars', 'lightMemoryChars', 'roamMemoryChars'].some((key) => row.rotationProfiles?.[name]?.[key] === undefined))
      || (validInitialBasePolicy(role.initialBasePolicy) && row.initialBase === undefined);
    if (!missing) return;
    legacySeedAttempted.add(role.id);
    await syncRoleMemorySettings(role, true);
  }));
}
