import type { Role } from '../stores/appStore';
import { normalizeRoleReasoningSettings, CLAUDE_REASONING_EFFORTS, GPT_REASONING_EFFORTS, type RoleReasoningSettings } from '../../shared/roleReasoningSettings.mjs';

type ReasoningRole = Pick<Role, 'id' | 'gptReasoningEffort' | 'claudeReasoningEffort' | 'apiThinkingEnabled' | 'reasoningSettingsRevision'>;
export function reasoningSettingsForRole(role: Omit<ReasoningRole, 'id'>): RoleReasoningSettings {
  return normalizeRoleReasoningSettings({ revision: role.reasoningSettingsRevision || 0,
    apiThinkingEnabled: role.apiThinkingEnabled === true,
    claudeEffort: role.claudeReasoningEffort, gptEffort: role.gptReasoningEffort })
    || { revision: 0, apiThinkingEnabled: false };
}
const queues = new Map<string, Promise<boolean>>();
export type ReasoningField = 'claudeEffort' | 'gptEffort' | 'apiThinkingEnabled';
type RestoreField = ReasoningField;
const allFields: RestoreField[] = ['claudeEffort', 'gptEffort', 'apiThinkingEnabled'];
const roleFields = { claudeEffort: 'claudeReasoningEffort', gptEffort: 'gptReasoningEffort', apiThinkingEnabled: 'apiThinkingEnabled' } as const;
export type ReasoningRolePatch = Partial<Pick<Role, 'gptReasoningEffort' | 'claudeReasoningEffort' | 'apiThinkingEnabled'>> & { reasoningSettingsRevision: number };
type Acknowledge = (patch: ReasoningRolePatch) => void;
const knownRevisions = new Map<string, number>();
const restoreIntents = new Map<string, { revision: number; fields: RestoreField[] }>();
type Edit = { fields: Map<ReasoningField, { value: unknown; order: number }>; acknowledge?: Acknowledge };
const editIntents = new Map<string, Edit>();
const blocked = new Map<string, 'failed' | 'conflict'>();
type SyncState = 'saving' | 'saved' | 'failed' | 'conflict';
const states = new Map<string, { order: number; state: SyncState }>();
const listeners = new Set<() => void>();
let order = 0;
export const reasoningSettingsSyncState = (id: string) => states.get(id)?.state || 'idle';
export function subscribeReasoningSettingsSync(listener: () => void) {
  listeners.add(listener); return () => { listeners.delete(listener); };
}
function publish(id: string, at: number, state: SyncState) {
  if ((states.get(id)?.order || 0) > at) return;
  states.set(id, { order: at, state });
  for (const listener of listeners) listener();
}
export function syncRoleReasoningSettings(role: ReasoningRole, restoreFields?: RestoreField[]): Promise<boolean> {
  const settings = reasoningSettingsForRole(role);
  if (!role.id || !settings.revision) return Promise.resolve(false);
  const at = ++order;
  if (restoreFields) {
    // 显式导入/恢复取代本机尚未同步的普通修改。
    restoreIntents.set(role.id, { revision: settings.revision, fields: restoreFields });
    editIntents.delete(role.id); blocked.delete(role.id);
  } else if (restoreIntents.get(role.id)?.revision !== settings.revision) restoreIntents.delete(role.id);
  publish(role.id, at, 'saving');
  const flight = (queues.get(role.id) || Promise.resolve(false)).catch(() => false).then(async () => {
    try {
      const fields = restoreIntents.get(role.id)?.revision === settings.revision ? restoreIntents.get(role.id)?.fields : undefined;
      const sent = { ...settings, revision: Math.max(settings.revision, (knownRevisions.get(role.id) || 0) + 1) };
      const response = await fetch('/api/role-session/reasoning-settings', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aiId: role.id, settings: sent, ...(fields ? { restoreFields: fields } : {}) }), signal: AbortSignal.timeout(8000),
      });
      const data = await response.json();
      const confirmed = normalizeRoleReasoningSettings(data?.settings);
      if (!response.ok || data?.ok !== true || !confirmed || confirmed.revision < sent.revision) {
        publish(role.id, at, 'failed'); return false;
      }
      const { useAppStore } = await import('../stores/appStore');
      knownRevisions.set(role.id, Math.max(knownRevisions.get(role.id) || 0, confirmed.revision));
      const current = useAppStore.getState().roles.find(row => row.id === role.id);
      if (current && (current.reasoningSettingsRevision || 0) <= settings.revision) {
        useAppStore.getState().updateRole(role.id, { claudeReasoningEffort: confirmed.claudeEffort,
          gptReasoningEffort: confirmed.gptEffort, apiThinkingEnabled: confirmed.apiThinkingEnabled,
          reasoningSettingsRevision: confirmed.revision });
      }
      if (restoreIntents.get(role.id)?.revision === settings.revision) restoreIntents.delete(role.id);
      publish(role.id, at, 'saved'); return true;
    } catch { publish(role.id, at, 'failed'); return false; }
  }).finally(() => { if (queues.get(role.id) === flight) queues.delete(role.id); });
  queues.set(role.id, flight);
  return flight;
}

/**
 * 普通修改：先读服务器正本，只改本次待确认的字段，按读到的修订号保存。
 * 读不到或保存未确认就停下并提示，冲突不自动重试；本机其它字段（新设备上多是默认值）绝不反盖云端。
 */
export function saveRoleReasoningEdit(role: ReasoningRole, fields: ReasoningField[], acknowledge?: Acknowledge): Promise<boolean> {
  if (!role.id || !fields.length) return Promise.resolve(false);
  const at = ++order;
  const edit: Edit = editIntents.get(role.id) || { fields: new Map() };
  for (const field of fields) {
    const value = role[roleFields[field]];
    const efforts = field === 'claudeEffort' ? CLAUDE_REASONING_EFFORTS : GPT_REASONING_EFFORTS;
    edit.fields.set(field, { value: field === 'apiThinkingEnabled' ? value === true
      : efforts.includes(value as string) ? value : undefined, order: at });
  }
  if (acknowledge) edit.acknowledge = acknowledge;
  editIntents.set(role.id, edit);
  return enqueueEdit(role.id, at, false);
}

function enqueueEdit(id: string, at: number, retry: boolean): Promise<boolean> {
  const stopped = blocked.get(id);
  publish(id, at, stopped && !retry ? stopped : 'saving');
  const flight = (queues.get(id) || Promise.resolve(false)).catch(() => false).then(async () => {
    const edit = editIntents.get(id);
    if (!edit?.fields.size) { publish(id, at, 'saved'); return true; }
    const stop = blocked.get(id);
    if (stop && !retry) { publish(id, at, stop); return false; }
    blocked.delete(id);
    const sending = [...edit.fields].map(([field, intent]) => ({ field, ...intent }));
    try {
      const read = await fetch(`/api/role-session/reasoning-settings?aiId=${encodeURIComponent(id)}`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      const canonical = await read.json();
      const existing = canonical?.settings === null ? null : normalizeRoleReasoningSettings(canonical?.settings);
      if (!read.ok || canonical?.ok !== true || !Number.isSafeInteger(canonical.revision) || canonical.revision < 0
        || (existing ? existing.revision !== canonical.revision : canonical?.settings !== null || canonical.revision !== 0)) throw new Error('reasoning-read-failed');
      const next: Record<string, unknown> = { ...(existing || { apiThinkingEnabled: false }), revision: Math.max(Date.now(), canonical.revision + 1) };
      for (const { field, value } of sending) next[field] = value;
      const settings = normalizeRoleReasoningSettings(next);
      if (!settings) throw new Error('reasoning-edit-invalid');
      const response = await fetch('/api/role-session/reasoning-settings', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aiId: id, settings, expectedRevision: canonical.revision }), signal: AbortSignal.timeout(8000),
      });
      const data = await response.json();
      if (editIntents.get(id) !== edit) return false;
      if (response.status === 409) { blocked.set(id, 'conflict'); publish(id, at, 'conflict'); return false; }
      const confirmed = normalizeRoleReasoningSettings(data?.settings);
      if (!response.ok || data?.ok !== true || !confirmed || confirmed.revision !== settings.revision
        || allFields.some(field => confirmed[field] !== settings[field])) throw new Error('reasoning-not-confirmed');
      for (const { field, order: sentAt } of sending) if (edit.fields.get(field)?.order === sentAt) edit.fields.delete(field);
      if (!edit.fields.size) editIntents.delete(id);
      knownRevisions.set(id, Math.max(knownRevisions.get(id) || 0, confirmed.revision));
      const patch: ReasoningRolePatch = { reasoningSettingsRevision: confirmed.revision };
      for (const field of allFields) if (!edit.fields.has(field)) Object.assign(patch, { [roleFields[field]]: confirmed[field] });
      edit.acknowledge?.(patch);
      publish(id, at, 'saved'); return true;
    } catch {
      if (editIntents.get(id) !== edit) return false;
      blocked.set(id, 'failed'); publish(id, at, 'failed'); return false;
    }
  }).finally(() => { if (queues.get(id) === flight) queues.delete(id); });
  queues.set(id, flight);
  return flight;
}

/** Only explicit import/restore operations rebase an archived control. Ordinary hydration never does. */
export async function restoreRoleReasoningSettings(role: ReasoningRole, archived: Partial<ReasoningRole> = role): Promise<boolean> {
  const fields = Number(archived.reasoningSettingsRevision) > 0 ? allFields
    : allFields.filter(field => Object.hasOwn(archived, field === 'claudeEffort' ? 'claudeReasoningEffort'
      : field === 'gptEffort' ? 'gptReasoningEffort' : field));
  if (!fields.length) return true;
  const { useAppStore } = await import('../stores/appStore');
  const revision = Math.max(Date.now(), (role.reasoningSettingsRevision || 0) + 1);
  useAppStore.getState().updateRole(role.id, { reasoningSettingsRevision: revision });
  const updated = useAppStore.getState().roles.find(row => row.id === role.id);
  return updated ? syncRoleReasoningSettings(updated, fields) : false;
}

export function retryRoleReasoningSettings(role: ReasoningRole): Promise<boolean> {
  const restore = restoreIntents.get(role.id)?.fields;
  if (restore) return syncRoleReasoningSettings(role, restore);
  // 普通修改的重试也重新读取服务器正本，只补待确认字段。
  return editIntents.get(role.id)?.fields.size ? enqueueEdit(role.id, ++order, true) : Promise.resolve(false);
}
