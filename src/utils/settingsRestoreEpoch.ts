import { idbAtomicUpdate } from './idbStore.ts';

// Device-local restore generation. Ordinary edits never advance it.
export const SETTINGS_RESTORE_EPOCH_KEY = 'pgy-settings-restore-epoch-v1';
type Epoch = { id: string; pending?: boolean; unavailable?: boolean };
function readEpoch(): Epoch {
  try {
    if (typeof localStorage === 'undefined') return { id: '' };
    const raw = localStorage.getItem(SETTINGS_RESTORE_EPOCH_KEY);
    if (!raw) return { id: '' };
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.id !== 'string'
      || (value.pending !== undefined && typeof value.pending !== 'boolean')) throw new Error('invalid restore marker');
    return { id: value.id, pending: value.pending };
  } catch {
    // Module import must remain available even when this device key is damaged or denied.
    // This is an unreadable state, never a fresh generation; do not erase or repair the key.
    return { id: '__unavailable__', unavailable: true };
  }
}
function requireReadableEpoch(epoch: Epoch): void {
  if (epoch.unavailable) throw new Error('设置恢复标记无法读取，本次修改尚未保存；请检查浏览器存储后重试');
}
const initial = readEpoch();
let adopted = initial.unavailable ? '__unadopted__' : initial.pending ? '__pending__' : initial.id;
let owner = '';
let syncing = false;
let synchronize: (() => void) | undefined;

export function settingsRestoreEpoch(): string { return readEpoch().id; }
export function settingsEpochIsCurrent(): boolean {
  try { const epoch = readEpoch(); return !epoch.unavailable && !epoch.pending && epoch.id === adopted; } catch { return false; }
}
export function assertSettingsEpochWritable(): void {
  const epoch = readEpoch();
  requireReadableEpoch(epoch);
  if (epoch.pending && epoch.id === owner) return;
  if (epoch.pending || epoch.id !== adopted) throw new Error('另一页面正在恢复设置，请稍后重试');
}
export function synchronizeRestoredSettings(): void {
  const epoch = readEpoch();
  requireReadableEpoch(epoch);
  if (syncing || owner || !synchronize) return;
  if (epoch.pending) throw new Error('另一页面正在恢复设置，请等待恢复完成');
  if (epoch.id === adopted) return;
  syncing = true;
  try {
    synchronize();
    if (readEpoch().id !== epoch.id || readEpoch().pending) throw new Error('设置再次发生恢复，请重试本次修改');
    adopted = epoch.id;
  } finally { syncing = false; }
}

/** Must be called before the first transaction write; failed restores restore the old marker. */
export function beginSettingsEpoch(): { commit: () => void; rollback: () => void } {
  const epoch = readEpoch();
  requireReadableEpoch(epoch);
  const before = localStorage.getItem(SETTINGS_RESTORE_EPOCH_KEY);
  if (epoch.pending) throw new Error('另一页面正在恢复设置，请等待完成');
  const previous = adopted;
  const id = crypto.randomUUID();
  const pending = JSON.stringify({ id, pending: true });
  try {
    localStorage.setItem(SETTINGS_RESTORE_EPOCH_KEY, pending);
    if (localStorage.getItem(SETTINGS_RESTORE_EPOCH_KEY) !== pending) throw new Error('无法建立设置恢复写入保护');
  } catch (error) {
    if (before === null) localStorage.removeItem(SETTINGS_RESTORE_EPOCH_KEY);
    else localStorage.setItem(SETTINGS_RESTORE_EPOCH_KEY, before);
    throw error;
  }
  owner = id;
  return {
    commit() {
      const committed = JSON.stringify({ id });
      localStorage.setItem(SETTINGS_RESTORE_EPOCH_KEY, committed);
      if (localStorage.getItem(SETTINGS_RESTORE_EPOCH_KEY) !== committed) throw new Error('设置恢复标记写入失败');
      adopted = id;
      owner = '';
    },
    rollback() {
      if (before === null) localStorage.removeItem(SETTINGS_RESTORE_EPOCH_KEY);
      else localStorage.setItem(SETTINGS_RESTORE_EPOCH_KEY, before);
      if (localStorage.getItem(SETTINGS_RESTORE_EPOCH_KEY) !== before) throw new Error('设置恢复标记回滚失败');
      adopted = previous;
      owner = '';
    },
  };
}

/** Run the user's original updater only after the tab has adopted the restored archive. */
export function guardSettingsActions<T extends object>(state: T): T {
  for (const key of Object.keys(state) as (keyof T)[]) {
    const action = state[key];
    if (typeof action === 'function') state[key] = ((...args: unknown[]) => {
      synchronizeRestoredSettings();
      return action(...args);
    }) as T[keyof T];
  }
  return state;
}

export function installSettingsRestoreBarrier(store: any, afterAdopt: () => void): void {
  const setState = store.setState;
  synchronize = () => {
    const options = store.persist.getOptions();
    // Rehydration uses synchronous localStorage and the current schema. Preserve image lanes
    // until their asynchronous IDB refresh, so a settings-only change cannot erase pictures.
    store.persist.setOptions({ merge: (saved: any, current: any) => {
      const next = options.merge ? options.merge(saved, current) : { ...current, ...saved };
      for (const field of ['roles', 'rooms']) if (Array.isArray(next[field])) {
        next[field] = next[field].map((row: any) => {
          const image = current[field]?.find((old: any) => old.id === row.id);
          return { ...row, avatar: image?.avatar || '', chatBackground: image?.chatBackground || '' };
        });
      }
      return next;
    } });
    try {
      store.persist.rehydrate();
      if (!store.persist.hasHydrated()) throw new Error('恢复后的设置未能载入，本次修改尚未写入');
    } finally { store.persist.setOptions({ merge: options.merge }); }
    afterAdopt();
  };
  store.setState = (...args: unknown[]) => { synchronizeRestoredSettings(); return setState(...args); };
}

/** Check again inside the IDB transaction, after its asynchronous connection/queue wait. */
export async function writeCurrentSettingsAsset(key: string, value: unknown, epoch = settingsRestoreEpoch()): Promise<void> {
  await idbAtomicUpdate([], () => ({
    set: settingsEpochIsCurrent() && settingsRestoreEpoch() === epoch ? { [key]: value } : {},
    result: undefined,
  }));
}
