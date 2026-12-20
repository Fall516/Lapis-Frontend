// A user-selected restore wins over cloud requests started before it.
// This gate changes no chat/session identity and sends no model requests.
import { settingsRestoreEpoch } from './settingsRestoreEpoch.ts';
let observedEpoch = settingsRestoreEpoch();
let revision = 0;
let restoring = false;
let cloudHolds = 0;
let transactionActive = false;
const transactionListeners = new Set<(committed: boolean) => void>();

export function settingsRestoreRevision(): number {
  const current = settingsRestoreEpoch();
  if (current !== observedEpoch) { observedEpoch = current; revision++; }
  return revision;
}
export function isSettingsRestoreActive(): boolean { return restoring || cloudHolds > 0 || transactionActive; }
export function isSettingsRestoreTransactionActive(): boolean { return transactionActive; }
export function subscribeSettingsRestoreTransaction(listener: (committed: boolean) => void): () => void {
  transactionListeners.add(listener);
  return () => { transactionListeners.delete(listener); };
}
/** Store subscribers must observe the committed archive or the restored original, never intermediate hydration. */
export function beginSettingsRestoreTransaction(): (committed: boolean) => void {
  if (transactionActive) throw new Error('已有设置恢复正在进行，请等待完成');
  transactionActive = true;
  revision++;
  let ended = false;
  return (committed) => {
    if (ended) return;
    ended = true;
    transactionActive = false;
    for (const listener of transactionListeners) listener(committed);
  };
}
export function beginSettingsRestore(): () => void {
  if (restoring) throw new Error('已有设置恢复正在进行，请等待完成');
  restoring = true;
  revision++;
  let ended = false;
  return () => { if (!ended) { ended = true; restoring = false; } };
}

export function settingsRestoreRequestIsCurrent(startedRevision: number): boolean {
  return !isSettingsRestoreActive() && startedRevision === settingsRestoreRevision();
}
/** Cover GitHub's server/device download interval as well as the local import transaction. */
export function pauseSettingsCloudSync(): () => void {
  cloudHolds++;
  revision++;
  let ended = false;
  return () => { if (!ended) { ended = true; cloudHolds--; } };
}
