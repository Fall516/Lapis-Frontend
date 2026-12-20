import { normalizeCacheHeartbeatMaxHours } from '../../shared/cacheLeaseSettings.mjs';
import { SETTINGS_RESTORE_EPOCH_KEY, settingsRestoreEpoch, settingsEpochIsCurrent } from './settingsRestoreEpoch.ts';

type Settings = {
  cacheHeartbeat: boolean;
  cacheHeartbeatMins: number;
  cacheHeartbeatMaxHours?: number;
  cacheHeartbeatSettingsRevision?: number;
};
type Controls = Pick<Settings, 'cacheHeartbeat' | 'cacheHeartbeatMins'> & { cacheHeartbeatMaxHours: number };
type Field = keyof Controls;
type Intent = { field: Field; value: number | boolean; generation: number };
type Acknowledge = (revision: number, controls: Controls) => void;
export type CacheHeartbeatSyncState = 'idle' | 'saving' | 'saved' | 'failed' | 'conflict' | 'restored';
export type CacheHeartbeatSyncOutcome = CacheHeartbeatSyncState | 'superseded';
let state: CacheHeartbeatSyncState = 'idle';
let generation = 0;
let queue = Promise.resolve();
const listeners = new Set<() => void>();
let lastSettings: Controls | undefined;
const pending = new Map<Field, Intent>();
let blocked: 'failed' | 'conflict' | undefined;
let controlEpoch = 0;
let restoreBarrier: Promise<void> | undefined;
let pendingRestoreEpoch: string | undefined;
export const cacheHeartbeatSyncState = () => state;
export function subscribeCacheHeartbeatSync(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => { if (event.key === SETTINGS_RESTORE_EPOCH_KEY || event.key === null) invalidateRestoredIntent(); };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => { listeners.delete(listener); if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage); };
}
function publish(next: CacheHeartbeatSyncState): void {
  state = next;
  for (const listener of listeners) listener();
}

function invalidateRestoredIntent(): void {
  if (restoreBarrier || pendingRestoreEpoch === undefined
    || (settingsEpochIsCurrent() && settingsRestoreEpoch() === pendingRestoreEpoch)) return;
  generation++;
  pending.clear(); lastSettings = undefined; blocked = undefined; pendingRestoreEpoch = undefined;
  publish('restored');
}

/** 完整设置事务开始即废止旧控制请求；已发POST不能撤销，但其迟到ACK不能反盖恢复档。 */
export function beginCacheHeartbeatSettingsRestore(): () => void {
  const epoch = ++controlEpoch;
  generation++;
  pending.clear(); lastSettings = undefined; blocked = undefined; pendingRestoreEpoch = undefined;
  let release!: () => void;
  restoreBarrier = new Promise<void>((resolve) => { release = resolve; });
  publish('idle');
  return () => { if (epoch === controlEpoch) restoreBarrier = undefined; release(); };
}

/** 仅显式保存/恢复触发；不在启动时以本机旧档覆盖云端，不发模型请求。 */
export function syncCacheHeartbeatSettings(settings: Settings, acknowledge?: Acknowledge, field?: Field): Promise<CacheHeartbeatSyncOutcome> {
  invalidateRestoredIntent();
  if (!restoreBarrier && !settingsEpochIsCurrent()) { publish('restored'); return Promise.resolve('superseded'); }
  const id = ++generation;
  pendingRestoreEpoch = settingsRestoreEpoch();
  lastSettings = { cacheHeartbeat: settings.cacheHeartbeat, cacheHeartbeatMins: settings.cacheHeartbeatMins,
    cacheHeartbeatMaxHours: normalizeCacheHeartbeatMaxHours(settings.cacheHeartbeatMaxHours) };
  const intents = (field ? [field] : ['cacheHeartbeat', 'cacheHeartbeatMins', 'cacheHeartbeatMaxHours'] as Field[])
    .map((key) => ({ field: key, value: lastSettings![key], generation: id }));
  for (const intent of intents) pending.set(intent.field, intent);
  return enqueue(id, lastSettings, intents, acknowledge, false);
}

function enqueue(id: number, settings: Controls, intents: Intent[], acknowledge: Acknowledge | undefined, retry: boolean): Promise<CacheHeartbeatSyncOutcome> {
  const epoch = controlEpoch;
  const sharedEpoch = settingsRestoreEpoch();
  const current = () => {
    if (epoch !== controlEpoch) return false;
    if (!settingsEpochIsCurrent() || settingsRestoreEpoch() !== sharedEpoch) { invalidateRestoredIntent(); return false; }
    return true;
  };
  let outcome: CacheHeartbeatSyncOutcome = 'failed';
  const requested = {
    cacheLease1h: settings.cacheHeartbeat ? 1 : 0,
    cacheHeartbeatMins: settings.cacheHeartbeatMins,
    cacheHeartbeatMaxHours: normalizeCacheHeartbeatMaxHours(settings.cacheHeartbeatMaxHours),
  };
  const decode = (value: any): Controls | undefined => {
    if (!value || ![true, false, 1, 0].includes(value.cacheLease1h)
      || !Number.isFinite(value.cacheHeartbeatMins) || value.cacheHeartbeatMins < 1 || value.cacheHeartbeatMins > 59
      || !Number.isFinite(value.cacheHeartbeatMaxHours) || value.cacheHeartbeatMaxHours < 0) return undefined;
    return { cacheHeartbeat: !!value.cacheLease1h, cacheHeartbeatMins: value.cacheHeartbeatMins,
      cacheHeartbeatMaxHours: value.cacheHeartbeatMaxHours };
  };
  publish(blocked && !retry ? blocked : 'saving');
  queue = queue.catch(() => {}).then(async () => {
    if (epoch !== controlEpoch) { outcome = 'superseded'; return; }
    if (restoreBarrier) await restoreBarrier;
    if (!current()) { outcome = 'superseded'; return; }
    // 一次未确认后暂停后续保存，不能用下一字段的成功ACK吞掉先前0/关闭意图。
    // 用户显式重试才重新读取云端；只合并仍待确认的字段，不反盖其它设备的未编辑字段。
    if (blocked && !retry) { outcome = blocked; if (id === generation) publish(blocked); return; }
    if (retry) blocked = undefined;
    try {
      // 读取当前版本后只修改明确待保存的控件，避免新设备拿旧本机其它字段反盖云端。
      const read = await fetch('/api/cache-lease/settings', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      const canonical = await read.json();
      if (!current()) { outcome = 'superseded'; return; }
      if (!read.ok || canonical?.ok !== true || !Number.isSafeInteger(canonical.revision) || canonical.revision < 0) throw new Error('settings-read-failed');
      let controls = requested;
      if (canonical.settings !== null) {
        const existing = decode(canonical.settings);
        if (!existing) throw new Error('settings-read-incomplete');
        controls = { cacheLease1h: existing.cacheHeartbeat ? 1 : 0, cacheHeartbeatMins: existing.cacheHeartbeatMins,
          cacheHeartbeatMaxHours: existing.cacheHeartbeatMaxHours };
      } else if (canonical.revision !== 0) throw new Error('settings-read-incomplete');
      for (const intent of intents) {
        const key = intent.field === 'cacheHeartbeat' ? 'cacheLease1h' : intent.field;
        controls[key] = Number(intent.value);
      }
      if (!current()) { outcome = 'superseded'; return; }
      const response = await fetch('/api/cache-lease/settings', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...controls, cacheHeartbeatSettingsRevision: canonical.revision }),
        signal: AbortSignal.timeout(8000),
      });
      const result = await response.json();
      if (!current()) { outcome = 'superseded'; return; }
      if (response.status === 409) { outcome = blocked = 'conflict'; if (id === generation) publish('conflict'); return; }
      if (!response.ok || result?.ok !== true || !Number.isSafeInteger(result.revision) || result.revision <= canonical.revision) throw new Error('settings-not-confirmed');
      const saved = decode(result.settings);
      if (!saved || Number(saved.cacheHeartbeat) !== controls.cacheLease1h || saved.cacheHeartbeatMins !== controls.cacheHeartbeatMins
        || saved.cacheHeartbeatMaxHours !== controls.cacheHeartbeatMaxHours) throw new Error('settings-not-confirmed');
      outcome = 'saved';
      if (id === generation) { acknowledge?.(result.revision, saved); publish('saved'); }
      for (const intent of intents) if (pending.get(intent.field)?.generation === intent.generation) pending.delete(intent.field);
      if (!pending.size) pendingRestoreEpoch = undefined;
    } catch {
      if (!current()) { outcome = 'superseded'; return; }
      outcome = blocked = 'failed'; if (id === generation) publish('failed');
    }
  });
  return queue.then(() => outcome);
}

export function retryCacheHeartbeatSettings(acknowledge?: Acknowledge): Promise<CacheHeartbeatSyncOutcome> {
  invalidateRestoredIntent();
  if (state === 'restored') return Promise.resolve('superseded');
  return lastSettings && pending.size ? enqueue(++generation, lastSettings, [...pending.values()], acknowledge, true) : Promise.resolve('idle');
}
