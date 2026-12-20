import {
  resolveClaudeRotationProfile,
  syncedClaudeRotationProfileNames,
  type ClaudeRotationProfileRole,
} from './claudeRotationProfiles.ts';
import { authoritativeRoleRotation, confirmRoleRotationAuthority } from './roleSessionAuthority.ts';
export { roleSessionAuthoritiesCurrent, subscribeRoleSessionAuthoritiesCurrent } from './roleSessionAuthority.ts';

type SyncState = 'idle' | 'saving' | 'saved' | 'first-chat' | 'failed';
const states = new Map<string, SyncState>(), queues = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
export const roleRotationSyncState = (id: string): SyncState => states.get(id) || 'idle';
export function subscribeRoleRotationSync(listener: () => void): () => void {
  listeners.add(listener); return () => { listeners.delete(listener); };
}
function publish(id: string, state: SyncState) { states.set(id, state); for (const listener of listeners) listener(); }
export function roleRotationSettingsPayload(role: ClaudeRotationProfileRole, legacyCli = false) {
  return { aiId: role.id, profiles: Object.fromEntries(syncedClaudeRotationProfileNames(role).map(name => {
    const p = resolveClaudeRotationProfile(role, name);
    const rawRetryHours = role.rotationProfiles?.[name]?.sessionCompactRetryHours ?? role.sessionCompactRetryHours;
    return [name, { enabled: !p.sessionRotateOff, after: legacyCli ? p.sessionRotateN : 0,
      tokens: p.sessionRotateTokens, sessionRotateTokensOff: p.sessionRotateTokensOff,
      coldMins: p.coldRotateMins, coldTokens: p.coldRotateTokens, revision: p.revision,
      sessionCompactOff: p.sessionCompactOff, sessionCompactTokens: p.sessionCompactTokens,
      ...(rawRetryHours === undefined ? {} : { sessionCompactRetryHours: rawRetryHours }) }];
  })) };
}

function matchesSubmittedProfile(saved: unknown, submitted: Record<string, unknown>): boolean {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return false;
  return Object.entries(submitted).every(([field, value]) => (saved as Record<string, unknown>)[field] === value);
}

export function syncRoleRotationSettings(role: ClaudeRotationProfileRole, legacyCli = false): Promise<void> {
  if (!role.id) return Promise.resolve();
  const id = role.id, payload = roleRotationSettingsPayload(role, legacyCli), names = syncedClaudeRotationProfileNames(role);
  publish(id, 'saving');
  const task = (queues.get(id) || Promise.resolve()).catch(() => {}).then(async () => {
    publish(id, 'saving');
    try {
      const response = await fetch('/api/role-session/rotation-settings', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(10000) });
      const data = await response.json();
      if (response.status === 409 && data?.reason === 'missing-original') publish(id, 'first-chat');
      else if (response.ok && data?.ok === true && data.authority?.aiId === id
        && names.every(name => matchesSubmittedProfile(data.authority?.rotationProfiles?.[name], payload.profiles[name]))
        && confirmRoleRotationAuthority(data.authority)
        // A newer authority can arrive while this save is in flight. Skipping its
        // stale ACK correctly preserves state, but does not confirm this submission.
        && names.every(name => matchesSubmittedProfile(authoritativeRoleRotation(id, name), payload.profiles[name]))) publish(id, 'saved');
      else publish(id, 'failed');
    } catch { publish(id, 'failed'); }
  });
  queues.set(id, task);
  return task.finally(() => { if (queues.get(id) === task) queues.delete(id); });
}
