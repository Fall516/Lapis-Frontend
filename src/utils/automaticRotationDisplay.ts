import { idbAtomicUpdate, idbGet } from './idbStore.ts';
import { sha256 } from 'js-sha256';
import { matchPhysicalRotationReceipt, type PhysicalRotationReceipt } from '../../shared/physicalRotationReceipt.mjs';
import { isRotationProfileName, type RotationProfileName } from '../../shared/conversationModes.mjs';

const PREFIX = 'pgy-automatic-rotation-display-v1:';
const MAX_IDS = 50_000;
const EMPTY: readonly string[] = Object.freeze([]);
const validId = (value: unknown): value is string => typeof value === 'string' && value.length > 0
  && value.length <= 512 && !/[\u0000-\u001f\u007f]/.test(value);

export interface RotationDisplayIdentity {
  roleId: string; requestId: string; conversationKey: string;
  channel: 'claude' | 'gpt'; profile: RotationProfileName; purpose: string;
  model?: string; transportScope?: string;
}
export interface RotationDisplayPlan extends RotationDisplayIdentity { sequence: number }
interface Pending extends RotationDisplayPlan { ids: string[]; confirmed: boolean; sourceSession?: string }
interface DisplayRecord {
  v: 1; roleId: string; sequence: number; hiddenIds: string[]; conversationKey?: string;
  targetSession?: string; targetChannel?: 'claude' | 'gpt'; targetModel?: string; targetScope?: string; pending?: Pending;
}
type StoreDependencies = {
  read: typeof idbGet;
  atomic: typeof idbAtomicUpdate;
  now: () => number;
  timeoutMs: number;
};
const validIdentity = (row: any): row is RotationDisplayIdentity => !!row && typeof row.roleId === 'string'
  && row.roleId.length > 0 && row.roleId.length <= 64 && validId(row.requestId)
  && typeof row.conversationKey === 'string' && row.conversationKey.length > 0 && row.conversationKey.length <= 4096
  && ['claude', 'gpt'].includes(row.channel) && isRotationProfileName(row.profile)
  && typeof row.purpose === 'string' && row.purpose.length > 0 && row.purpose.length <= 64
  && (row.model === undefined || validId(row.model))
  && (row.transportScope === undefined || digest(row.transportScope));
const validIds = (ids: unknown): ids is string[] => Array.isArray(ids) && ids.length <= MAX_IDS
  && ids.every(validId) && new Set(ids).size === ids.length;
const digest = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export function rotationDisplayTransportScope(baseUrl: string, channel: 'claude' | 'gpt', model?: string): string {
  try {
    const url = new URL(baseUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !model) return '';
    // Retain route parameters in the hash so different bridge endpoints cannot
    // share a source. No endpoint, query value or credential is persisted.
    return sha256(JSON.stringify([channel, url.origin, url.pathname.replace(/\/+$/, ''), url.search, model]));
  } catch { return ''; }
}
function record(raw: unknown, roleId: string): DisplayRecord | null {
  if (raw === undefined) return { v: 1, roleId, sequence: 0, hiddenIds: [] };
  const value = raw as DisplayRecord;
  if (!value || value.v !== 1 || value.roleId !== roleId || !Number.isSafeInteger(value.sequence)
    || value.sequence < 0 || !validIds(value.hiddenIds) || (value.targetSession !== undefined && !digest(value.targetSession))
    || (value.conversationKey !== undefined && (typeof value.conversationKey !== 'string' || !value.conversationKey || value.conversationKey.length > 4096))
    || (value.targetChannel !== undefined && !['claude', 'gpt'].includes(value.targetChannel))
    || (value.targetScope !== undefined && !digest(value.targetScope))
    || (value.targetModel !== undefined && !validId(value.targetModel))) return null;
  if (value.pending && (!validIdentity(value.pending) || value.pending.roleId !== roleId
    || value.pending.sequence !== value.sequence || !validIds(value.pending.ids)
    || typeof value.pending.confirmed !== 'boolean'
    || (value.pending.sourceSession !== undefined && !digest(value.pending.sourceSession)))) return null;
  return value;
}
const samePlan = (pending: Pending | undefined, plan: RotationDisplayPlan) => !!pending
  && ['roleId', 'requestId', 'conversationKey', 'channel', 'profile', 'purpose', 'model', 'transportScope', 'sequence']
    .every(key => pending[key as keyof Pending] === plan[key as keyof RotationDisplayPlan]);

export function automaticRotationMessageIds(messages: Array<{ id: string; role: string; aiId?: string; roomId?: string;
  isStreaming?: boolean; replyRequestId?: string; recoveryRequestId?: string }>, roleId: string, requestId: string,
  protectedIds: Iterable<string> = []): string[] {
  const protectedSet = new Set([requestId, ...protectedIds].filter(Boolean));
  return [...new Set(messages.filter(message => validId(message.id) && !message.isStreaming
    && !protectedSet.has(message.id) && !protectedSet.has(message.replyRequestId || '')
    && !protectedSet.has(message.recoveryRequestId || '')
    && (message.role === 'assistant' ? (message.aiId === roleId || (!message.aiId && !message.roomId && roleId === 'companion'))
      : message.role === 'user' && !message.roomId && (message.aiId || 'companion') === roleId))
    .map(message => message.id))];
}

/** This ledger changes display membership only; message and memory stores are never written here. */
export function createAutomaticRotationDisplayStore(overrides: Partial<StoreDependencies> = {}) {
  const deps: StoreDependencies = { read: idbGet, atomic: idbAtomicUpdate, now: Date.now, timeoutMs: 3500, ...overrides };
  const snapshots = new Map<string, readonly string[]>();
  const versions = new Map<string, number>();
  const acceptedTargets = new Map<string, string>();
  const displayRevisions = new Map<string, number>();
  const listeners = new Set<() => void>();
  let revision = 0;
  const loads = new Map<string, Promise<boolean>>();
  function publish(row: DisplayRecord) {
    if (row.sequence < (versions.get(row.roleId) ?? -1)) return;
    versions.set(row.roleId, row.sequence);
    const prior = snapshots.get(row.roleId) || EMPTY;
    const target = row.targetSession
      ? JSON.stringify([row.targetChannel, row.targetModel, row.targetScope, row.targetSession]) : '';
    if (row.pending && target && row.pending.sourceSession === row.targetSession
      && !acceptedTargets.has(row.roleId)) acceptedTargets.set(row.roleId, target);
    const acceptedTarget = row.pending ? '' : target;
    const targetChanged = !!acceptedTarget && acceptedTargets.get(row.roleId) !== acceptedTarget;
    if (targetChanged) {
      acceptedTargets.set(row.roleId, acceptedTarget);
      displayRevisions.set(row.roleId, (displayRevisions.get(row.roleId) || 0) + 1);
    }
    if (!targetChanged && prior.length === row.hiddenIds.length && prior.every((id, index) => id === row.hiddenIds[index])) return;
    snapshots.set(row.roleId, Object.freeze([...row.hiddenIds]));
    revision++;
    for (const listener of listeners) listener();
  }
  async function bounded<T>(work: (current: () => boolean) => Promise<T>, guard: () => boolean): Promise<T | null> {
    const until = deps.now() + deps.timeoutMs;
    let alive = true, timer: ReturnType<typeof setTimeout> | undefined;
    const current = () => alive && deps.now() <= until && guard();
    try {
      return await Promise.race([work(current), new Promise<null>(resolve => {
        timer = setTimeout(() => { alive = false; resolve(null); }, deps.timeoutMs);
      })]);
    } catch { return null; }
    finally { alive = false; if (timer) clearTimeout(timer); }
  }
  async function mutate(roleId: string, guard: () => boolean,
    update: (row: DisplayRecord) => DisplayRecord | null, acceptAtWrite = false): Promise<DisplayRecord | null> {
    const key = PREFIX + encodeURIComponent(roleId);
    return bounded(async current => {
      const written = await deps.atomic([key], values => {
        const row = record(values[key], roleId);
        const next = row && current() && guard() ? update(row) : null;
        return next ? { set: { [key]: next }, result: next } : { result: null };
      });
      if (!written || !current()) return null;
      const restored = record(await deps.read(key), roleId);
      if (!current() || !restored || JSON.stringify(restored) !== JSON.stringify(written)) return null;
      publish(restored);
      return restored;
    }, acceptAtWrite ? () => true : guard);
  }
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    revision() { return revision; },
    displayRevision(roleId: string) { return displayRevisions.get(roleId) || 0; },
    hiddenIds(roleId: string): readonly string[] { return snapshots.get(roleId) || EMPTY; },
    load(roleId: string): Promise<boolean> {
      if (loads.has(roleId)) return loads.get(roleId)!;
      const pending = bounded(async current => {
        const row = record(await deps.read(PREFIX + encodeURIComponent(roleId)), roleId);
        if (!row || !current()) return false;
        publish(row); return true;
      }, () => true).then(Boolean).finally(() => { loads.delete(roleId); });
      loads.set(roleId, pending); return pending;
    },
    async begin(identity: RotationDisplayIdentity, ids: string[], guard: () => boolean): Promise<RotationDisplayPlan | null> {
      if (!validIdentity(identity) || !validIds(ids) || ids.includes(identity.requestId)) return null;
      const row = await mutate(identity.roleId, guard, prior => {
        const sequence = prior.sequence + 1;
        if (!Number.isSafeInteger(sequence)) return null;
        // A manual key change or an unresolved previous rotation makes the last observed physical target stale.
        const sourceSession = prior.conversationKey === identity.conversationKey
          && prior.targetChannel === identity.channel && prior.targetModel === identity.model
          && prior.targetScope === identity.transportScope
          && !prior.pending ? prior.targetSession : undefined;
        return { ...prior, sequence, conversationKey: identity.conversationKey, targetSession: sourceSession,
          targetChannel: identity.channel, targetModel: identity.model,
          targetScope: identity.transportScope,
          pending: { ...identity, sequence, ids: [...ids], confirmed: false,
            ...(sourceSession ? { sourceSession } : {}) } };
      });
      return row?.pending ? { ...identity, sequence: row.sequence } : null;
    },
    async confirm(plan: RotationDisplayPlan, guard: () => boolean): Promise<boolean> {
      return !!await mutate(plan.roleId, guard, prior => samePlan(prior.pending, plan)
        ? { ...prior, pending: { ...prior.pending!, confirmed: true } } : null);
    },
    async discard(plan: RotationDisplayPlan): Promise<void> {
      await mutate(plan.roleId, () => true, prior => {
        if (!samePlan(prior.pending, plan) || !Number.isSafeInteger(prior.sequence + 1)) return null;
        const { pending: _pending, ...retained } = prior;
        return { ...retained, sequence: prior.sequence + 1 };
      });
    },
    async consume(value: unknown, expected: RotationDisplayIdentity, guard: () => boolean): Promise<boolean> {
      if (!validIdentity(expected)) return false;
      const { model: _model, transportScope: _scope, ...wireIdentity } = expected;
      const receipt: PhysicalRotationReceipt | null = matchPhysicalRotationReceipt(value, wireIdentity);
      if (!receipt) return false;
      // The synchronous guarded IDB mutation is the acceptance boundary. A
      // later profile/slot change cannot retroactively invalidate an already
      // accepted exact receipt or expand its frozen IDs. Transaction failure
      // still writes nothing; timeout/readback failure stays unknown until load.
      return !!await mutate(expected.roleId, guard, prior => {
        const pending = prior.pending;
        if (!pending?.confirmed || !samePlan(pending, { ...expected, sequence: prior.sequence })
          || (pending.sourceSession && pending.sourceSession !== receipt.sourceSession)) return null;
        const hiddenIds = [...new Set([...prior.hiddenIds, ...pending.ids])];
        if (hiddenIds.length > MAX_IDS || !Number.isSafeInteger(prior.sequence + 1)) return null;
        return { v: 1, roleId: prior.roleId, sequence: prior.sequence + 1, hiddenIds,
          conversationKey: expected.conversationKey, targetSession: receipt.targetSession,
          targetChannel: expected.channel, targetModel: expected.model, targetScope: expected.transportScope };
      }, true);
    },
  };
}

export const automaticRotationDisplay = createAutomaticRotationDisplayStore();
