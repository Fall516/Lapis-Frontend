import { normalizeRoleOutputBudget, type RoleOutputBudget } from '../../shared/roleOutputBudget.mjs';
import { assertSettingsEpochWritable, settingsEpochIsCurrent, settingsRestoreEpoch } from './settingsRestoreEpoch';

export interface OutputBudgetControl {
  id: string; aiId: string; conversationKey: string; epoch: string; localRevision: number; removed: boolean;
  settings: RoleOutputBudget; expectedAtCreation: number; expectedRevision: number; onlyMissing: boolean;
  predecessorId?: string; sent?: boolean; acceptedRevision?: number; ordersSuccessor?: boolean;
}
const PREFIX = 'pgy-role-output-control-v1:';
const validId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9._:-]{1,160}$/.test(value);
function decode(raw: string): OutputBudgetControl {
  const value = JSON.parse(raw), settings = normalizeRoleOutputBudget(value?.settings);
  if (!value || !validId(value.id) || !validId(value.aiId) || typeof value.conversationKey !== 'string'
    || !value.conversationKey || typeof value.epoch !== 'string' || !settings
    || !Number.isSafeInteger(value.localRevision) || value.localRevision < 0 || typeof value.removed !== 'boolean'
    || !Number.isSafeInteger(value.expectedAtCreation) || value.expectedAtCreation < 0
    || !Number.isSafeInteger(value.expectedRevision) || value.expectedRevision < 0 || typeof value.onlyMissing !== 'boolean'
    || value.predecessorId !== undefined && !validId(value.predecessorId)
    || value.sent !== undefined && typeof value.sent !== 'boolean'
    || value.ordersSuccessor !== undefined && typeof value.ordersSuccessor !== 'boolean'
    || value.acceptedRevision !== undefined && (!value.sent || !Number.isSafeInteger(value.acceptedRevision)
      || value.acceptedRevision < 0 || !value.onlyMissing && value.acceptedRevision !== value.expectedRevision + 1)) {
    throw Error('output-control-journal-invalid');
  }
  return { ...value, settings };
}
export function currentOutputControlEpoch(): string {
  assertSettingsEpochWritable();
  if (!settingsEpochIsCurrent()) throw Error('output-control-restore-pending');
  return settingsRestoreEpoch();
}
export function readOutputBudgetControls(): OutputBudgetControl[] {
  const rows: OutputBudgetControl[] = [];
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (!key?.startsWith(PREFIX)) continue;
    const raw = localStorage.getItem(key); if (raw === null) throw Error('output-control-journal-missing');
    const row = decode(raw);
    if (key !== PREFIX + row.id) throw Error('output-control-journal-key');
    rows.push(row);
  }
  return rows;
}
export function writeOutputBudgetControl(row: OutputBudgetControl): void {
  if (currentOutputControlEpoch() !== row.epoch) throw Error('output-control-restore-changed');
  const raw = JSON.stringify(row); decode(raw);
  const key = PREFIX + row.id;
  localStorage.setItem(key, raw);
  if (localStorage.getItem(key) !== raw) throw Error('output-control-journal-unconfirmed');
}
export function clearOutputBudgetControl(row: OutputBudgetControl): void {
  const key = PREFIX + row.id, raw = localStorage.getItem(key);
  if (raw === null) return;
  // Never clear a different tab's or later operation's entry.
  if (raw !== JSON.stringify(row)) throw Error('output-control-journal-changed');
  localStorage.removeItem(key);
  if (localStorage.getItem(key) !== null) throw Error('output-control-journal-not-cleared');
}
