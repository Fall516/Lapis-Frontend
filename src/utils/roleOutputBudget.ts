import type { Role } from '../stores/appStore';
import { primaryMaintenanceConnection } from './privateMaintenanceRouteSync';
import { authoritativeRoleConversationKey, authoritativeRoleOutputBudgetRevision, confirmRoleOutputBudgetRevision,
  roleSessionAuthorityGeneration, confirmInitialRoleOutputBudgetAuthority } from './roleSessionAuthority';
import { isClaudeOfficialModelId } from './modelOwners';
import { isGptSubscriptionModel } from './roleChannelSwitch';
import { roleOutputTokens, normalizeRoleOutputBudget, type RoleOutputBudget } from '../../shared/roleOutputBudget.mjs';
import { currentOutputControlEpoch, readOutputBudgetControls, writeOutputBudgetControl, clearOutputBudgetControl,
  type OutputBudgetControl } from './roleOutputBudgetJournal';

type Settings = { roles: Role[]; presets: Array<{ id: string; params: { max_tokens?: number } }>; apiConnections: any[]; subscriptionService: any };
export function outputBudgetForRole(role: Role, state: Settings, connection = primaryMaintenanceConnection(role, state)) {
  if (!connection) return { revision: role.outputBudgetRevision || 0, target: null } as RoleOutputBudget;
  const stateful = /:8787(\/|$)/.test(connection.baseUrl)
    && (isClaudeOfficialModelId(connection.model) || isGptSubscriptionModel(connection.model));
  const preset = state.presets.find(row => row.id === role.presetId);
  const selected = roleOutputTokens({ presetMaxTokens: preset?.params.max_tokens,
    gameAssistant: role.gameAssistant?.enabled === true, hasPreset: !!role.presetId, model: connection.model, stateful });
  const value = selected ?? (stateful ? undefined : 2048); // actual OpenAICompatProvider default
  return normalizeRoleOutputBudget({ revision: role.outputBudgetRevision || 0, baseUrl: connection.baseUrl, model: connection.model,
    ...(value === undefined ? {} : { maxTokens: Math.floor(Math.max(16, Math.min(32000, value))) }) })!;
}
const signature = (budget: RoleOutputBudget) => JSON.stringify({ ...budget, revision: 0 });
const queues = new Map<string, Promise<boolean>>();
const initialAuthorityReads = new Map<string, Promise<boolean>>();
const initialAuthorityRetries = new Map<string, { stillCurrent: () => boolean; epoch: string; generation: number }>();
/** Only an accepted private result may bootstrap a role created after handshake.
 * The caller fences socket/full-authority/manual-reset changes; this module
 * additionally fences settings restore, role removal and an installed key. */
export function ensureRoleOutputBudget(aiId: string, stillCurrent: () => boolean): Promise<boolean> {
  const existing = initialAuthorityReads.get(aiId); if (existing) return existing;
  if (!stillCurrent()) return Promise.resolve(false);
  if (authoritativeRoleConversationKey(aiId)) return Promise.resolve(true);
  const generation = roleSessionAuthorityGeneration();
  let reportFailure = () => {};
  const job = (async () => {
    const { useAppStore } = await import('../stores/appStore');
    const role = useAppStore.getState().roles.find(row => row.id === aiId);
    if (!role || !stillCurrent()) return false;
    const epoch = currentOutputControlEpoch();
    initialAuthorityRetries.set(aiId, { stillCurrent, epoch, generation });
    reportFailure = () => {
      if (stillCurrent() && generation === roleSessionAuthorityGeneration() && currentOutputControlEpoch() === epoch
        && !authoritativeRoleConversationKey(aiId) && useAppStore.getState().roles.some(row => row.id === aiId)) failed(aiId, true);
    };
    const response = await fetch(`/api/role-session/output-budget?aiId=${encodeURIComponent(aiId)}`, {
      cache: 'no-store', signal: AbortSignal.timeout(6000),
    });
    const row = await response.json(), state = useAppStore.getState();
    if (!response.ok || row?.ok !== true || row.aiId !== aiId || !stillCurrent()
      || currentOutputControlEpoch() !== epoch || !state.roles.includes(role)
      || !confirmInitialRoleOutputBudgetAuthority(row, generation)) { reportFailure(); return false; }
    initialAuthorityRetries.delete(aiId);
    return syncRoleOutputBudget(role, state);
  })().catch(() => { try { reportFailure(); } catch { /* A stale/unreadable restore cannot grant an initial key. */ } return false; })
    .finally(() => { if (initialAuthorityReads.get(aiId) === job) initialAuthorityReads.delete(aiId); });
  initialAuthorityReads.set(aiId, job); return job;
}
const intents = new Map<string, { operationId: string; expectedRevision: number; onlyMissing: boolean }>();
const confirmedRevisions = new Map<string, number>();
type Submission = { role: Role; removed: boolean; settings: RoleOutputBudget; conversationKey: string;
  intent: { operationId: string; expectedRevision: number; onlyMissing: boolean };
  expectedAtCreation: number; predecessor?: Submission; acceptedRevision?: number; control?: OutputBudgetControl };
const pending = new Map<string, Submission>();
const failures = new Set<string>(), listeners = new Set<() => void>();
export const roleOutputBudgetSyncFailed = (id: string) => failures.has(id);
export function subscribeRoleOutputBudgetSync(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
function failed(id: string, value: boolean) {
  if (value) failures.add(id); else failures.delete(id);
  for (const listener of listeners) listener();
}
function budgetSubmission(role: Role, state: Settings, explicit = false, expected?: number, removed = false): Submission {
  const settings = removed ? { revision: role.outputBudgetRevision || 0, target: null } as RoleOutputBudget
    : outputBudgetForRole(role, state), conversationKey = authoritativeRoleConversationKey(role.id);
  if (!settings || !conversationKey) throw Error('output-control-original-unavailable');
  let epoch: string;
  {
    epoch = currentOutputControlEpoch(); const rows = readOutputBudgetControls();
    const matching = rows.filter(row => row.aiId === role.id && row.conversationKey === conversationKey
      && row.epoch === epoch && row.localRevision === (role.outputBudgetRevision || 0) && row.removed === removed
      && JSON.stringify(row.settings) === JSON.stringify(settings));
    if (matching.length > 1) throw Error('output-control-ambiguous');
    if (matching.length && pending.get(role.id)?.control?.epoch !== epoch) {
      const seen = new Set<string>();
      const restore = (row: OutputBudgetControl): Submission => {
        if (seen.has(row.id) || seen.size > rows.length) throw Error('output-control-cycle'); seen.add(row.id);
        const predecessor = row.predecessorId && rows.find(prior => prior.id === row.predecessorId);
        if (row.predecessorId && (!predecessor || predecessor.aiId !== row.aiId || predecessor.epoch !== epoch
          || predecessor.conversationKey !== conversationKey)) throw Error('output-control-predecessor-missing');
        return { role: { id: row.aiId, outputBudgetRevision: row.localRevision } as Role,
          removed: row.removed, settings: row.settings, conversationKey,
          intent: { operationId: row.id, expectedRevision: row.expectedRevision, onlyMissing: row.onlyMissing },
          expectedAtCreation: row.expectedAtCreation, acceptedRevision: row.acceptedRevision, control: row,
          ...(predecessor ? { predecessor: restore(predecessor) } : {}) };
      };
      return restore(matching[0]);
    }
  }
  const authorityKey = role.id + ':' + conversationKey + ':' + epoch;
  const intentKey = authorityKey + ':' + JSON.stringify(settings) + ':' + explicit;
  let intent = intents.get(intentKey);
  if (!intent) {
    intent = { operationId: crypto.randomUUID(), expectedRevision: expected ?? Math.max(authoritativeRoleOutputBudgetRevision(role.id), confirmedRevisions.get(authorityKey) || 0), onlyMissing: !explicit };
    intents.set(intentKey, intent);
  }
  const priorPending = pending.get(role.id);
  const previous = priorPending?.control?.epoch === epoch ? priorPending : undefined;
  if (previous && previous.conversationKey === conversationKey && previous.removed === removed
    && JSON.stringify(previous.settings) === JSON.stringify(settings)) return previous;
  const submission: Submission = { role, removed, conversationKey, settings, intent, expectedAtCreation: intent.expectedRevision,
    ...(explicit && previous?.conversationKey === conversationKey ? { predecessor: previous } : {}) };
  {
      submission.control = { id: intent.operationId, aiId: role.id, conversationKey, epoch: currentOutputControlEpoch(),
        localRevision: role.outputBudgetRevision || 0, removed, settings, expectedAtCreation: intent.expectedRevision,
        expectedRevision: intent.expectedRevision, onlyMissing: intent.onlyMissing,
        ...(previous?.control ? { predecessorId: previous.control.id } : {}) };
      writeOutputBudgetControl(submission.control);
  }
  return submission;
}
export function syncRoleOutputBudget(role: Role, state: Settings, explicit = false, expected?: number, removed = false) {
  let submission: Submission;
  try { submission = budgetSubmission(role, state, explicit, expected, removed); }
  catch { failed(role.id, true); return Promise.resolve(false); }
  pending.set(role.id, submission);
  return enqueue(submission);
}
/** Prepare all durable controls before Zustand commits the user's new settings.
 * HTTP starts only when commit runs after that one local state write. */
export function prepareRoleOutputBudgetSync(role: Role, state: Settings, expected: number, removed = false) {
  if (!authoritativeRoleConversationKey(role.id)) return { commit() {}, rollback() {} };
  const existing = new Set(readOutputBudgetControls().map(row => row.id));
  const submission = budgetSubmission(role, state, true, expected, removed);
  return {
    commit() { pending.set(role.id, submission); void enqueue(submission); },
    rollback() { if (submission.control && !existing.has(submission.control.id)) clearOutputBudgetControl(submission.control); },
  };
}
export async function retryRoleOutputBudgetSync(id: string) {
  if (!authoritativeRoleConversationKey(id)) {
    const initial = initialAuthorityRetries.get(id);
    try {
      if (!initial || !initial.stillCurrent() || initial.generation !== roleSessionAuthorityGeneration()
        || initial.epoch !== currentOutputControlEpoch()) return false;
      return ensureRoleOutputBudget(id, initial.stillCurrent);
    } catch { return false; }
  }
  const submission = pending.get(id);
  if (submission) return enqueue(submission);
  const { useAppStore } = await import('../stores/appStore');
  const state = useAppStore.getState(), role = state.roles.find(row => row.id === id);
  return role ? syncRoleOutputBudget(role, state) : false;
}
/** Include an unfinished explicit role removal after a page restart. */
export function syncSavedRoleOutputBudgets(state: Settings) {
  for (const role of state.roles) void syncRoleOutputBudget(role, state);
  try {
    const epoch = currentOutputControlEpoch();
    for (const row of readOutputBudgetControls()) {
      if (row.epoch === epoch && row.removed && !state.roles.some(role => role.id === row.aiId)) {
        void syncRoleOutputBudget({ id: row.aiId, outputBudgetRevision: row.localRevision } as Role, state, false, undefined, true);
      }
    }
  } catch { /* A current role sync exposes a blocked journal through its retry notice. */ }
}
function enqueue(submission: Submission) {
  const { role, removed, settings, conversationKey } = submission;
  const matches = (state: Settings) => {
    if (authoritativeRoleConversationKey(role.id) !== conversationKey) return false;
    const current = state.roles.find(row => row.id === role.id);
    return removed ? !current : !!current && current.outputBudgetRevision === role.outputBudgetRevision
      && JSON.stringify(outputBudgetForRole(current, state)) === JSON.stringify(settings);
  };
  const job = (queues.get(role.id) || Promise.resolve(false)).catch(() => false).then(async () => {
    const { useAppStore } = await import('../stores/appStore');
    if (!matches(useAppStore.getState())) return false;
    const current = () => authoritativeRoleConversationKey(role.id) === conversationKey
      && (!submission.control || currentOutputControlEpoch() === submission.control.epoch);
    const accept = async (item: Submission, predecessorOnly = false): Promise<boolean> => {
      if (!current()) return false;
      if (item.acceptedRevision !== undefined) return true;
      // An unknown predecessor must obtain its exact ACK before its successor
      // can choose a CAS. An unsent superseded edit never needs dispatch.
      if (item.predecessor && !await accept(item.predecessor, true)) return false;
      if (predecessorOnly && !item.control?.sent) return true;
      if (!item.control?.sent) {
        for (let prior = item.predecessor; prior; prior = prior.predecessor) {
          if (prior.acceptedRevision !== undefined && prior.control?.ordersSuccessor !== false) {
            item.intent.expectedRevision = Math.max(item.expectedAtCreation, prior.acceptedRevision); break;
          }
        }
        if (item.control) {
          item.control = { ...item.control, expectedRevision: item.intent.expectedRevision, sent: true };
          writeOutputBudgetControl(item.control); // exact payload freezes before HTTP
        }
      }
      const response = await fetch('/api/role-session/output-budget', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aiId: role.id, conversationKey, settings: item.settings, ...item.intent }), signal: AbortSignal.timeout(8000) });
      const data = await response.json(), confirmed = normalizeRoleOutputBudget(data?.settings);
      const ok = response.ok && data?.ok === true && data.operationId === item.intent.operationId
        && confirmed && signature(confirmed) === signature(item.settings)
        && (item.intent.onlyMissing || confirmed.revision === item.intent.expectedRevision + 1);
      if (!ok || !current()) return false;
      if (item.control) {
        const accepted = { ...item.control, acceptedRevision: confirmed.revision,
          ordersSuccessor: !item.intent.onlyMissing || data.acceptedOperationId === item.intent.operationId };
        writeOutputBudgetControl(accepted); item.control = accepted;
      }
      item.acceptedRevision = confirmed.revision;
      const authorityKey = role.id + ':' + conversationKey + ':' + (submission.control?.epoch || '');
      confirmedRevisions.set(authorityKey, Math.max(confirmedRevisions.get(authorityKey) || 0, confirmed.revision));
      confirmRoleOutputBudgetRevision(role.id, conversationKey, confirmed.revision);
      return true;
    };
    const ok = await accept(submission);
    if (!matches(useAppStore.getState())) return false;
    if (ok) {
      if (submission.acceptedRevision! < authoritativeRoleOutputBudgetRevision(role.id)) { failed(role.id, true); return false; }
      // Cleanup follows durable acceptance and clears only this observed chain.
      for (let item: Submission | undefined = submission; item; item = item.predecessor) {
        if (item.control) clearOutputBudgetControl(item.control);
      }
      if (pending.get(role.id) === submission) pending.delete(role.id);
    }
    failed(role.id, !ok); return !!ok;
  }).catch(async () => {
    const { useAppStore } = await import('../stores/appStore');
    if (matches(useAppStore.getState()) && pending.get(role.id) === submission) failed(role.id, true);
    return false;
  }).finally(() => { if (queues.get(role.id) === job) queues.delete(role.id); });
  queues.set(role.id, job);
  return job;
}
