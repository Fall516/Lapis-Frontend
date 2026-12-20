import { useSyncExternalStore } from 'react';
import type { ManualWindowReleaseResult } from './manualWindowSummaryRelease';

export type ManualWindowTaskPhase = 'idle' | 'running' | 'done' | 'failed';

export interface ManualWindowTaskSnapshot {
  id: number;
  phase: ManualWindowTaskPhase;
  title: string;
  detail: string;
  roleId?: string;
  startedAt: number;
  releasePending?: boolean;
  retryingRelease?: boolean;
}

const idle: ManualWindowTaskSnapshot = { id: 0, phase: 'idle', title: '', detail: '', startedAt: 0 };
let snapshot = idle;
let nextId = 1;
const listeners = new Set<() => void>();
let retryRelease: (() => Promise<ManualWindowReleaseResult>) | undefined;

function publish(next: ManualWindowTaskSnapshot): void {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

// A task waiting on a failed release only ends through an explicit retry; after
// this long it must not keep refusing every later "open new window". The stale
// task is closed as failed (its retry handle dropped), never silently finished.
const STALE_RUNNING_MS = 10 * 60_000;
const STALE_RELEASE_PENDING_MS = 3 * 60_000;

export function beginManualWindowTask(roleId: string, roleName: string, withSummary: boolean, now = Date.now()): number | null {
  if (snapshot.phase === 'running') {
    const age = now - snapshot.startedAt;
    const stale = age >= STALE_RUNNING_MS || (snapshot.releasePending && age >= STALE_RELEASE_PENDING_MS);
    if (!stale) return null;
    retryRelease = undefined;
    publish({ ...snapshot, phase: 'failed', releasePending: false, retryingRelease: false,
      title: '上一次开窗没有完成，已结束', detail: '它等待确认太久，不再阻止新的开窗。新窗口标识若已切换则保持不变。' });
  }
  retryRelease = undefined;
  const id = nextId++;
  publish({
    id,
    phase: 'running',
    roleId,
    startedAt: Date.now(),
    title: `正在为「${roleName || '角色'}」安全开新窗口`,
    detail: withSummary
      ? '先核对原文，再在新窗口最多调用 Claude 一次整理交接；不会重读旧大窗口，也不会自动重试。'
      : '正在核对原文并切换窗口；本次不会调用模型。',
  });
  return id;
}

export function updateManualWindowTask(id: number, detail: string): void {
  if (snapshot.id !== id || snapshot.phase !== 'running') return;
  publish({ ...snapshot, detail });
}

export function finishManualWindowTask(id: number, detail: string): void {
  if (snapshot.id !== id) return;
  retryRelease = undefined;
  publish({ ...snapshot, phase: 'done', releasePending: false, retryingRelease: false, title: '已换到 Claude 新窗口，现在已经生效', detail: `窗口切换成功。${detail}` });
}

export function awaitManualWindowRelease(id: number, detail: string, retry: () => Promise<ManualWindowReleaseResult>): void {
  if (snapshot.id !== id || snapshot.phase !== 'running') return;
  retryRelease = retry;
  publish({ ...snapshot, title: '新窗口已确认，发送恢复待确认', detail, releasePending: true, retryingRelease: false });
}

export async function retryManualWindowRelease(): Promise<void> {
  if (snapshot.phase !== 'running' || !snapshot.releasePending || snapshot.retryingRelease || !retryRelease) return;
  const id = snapshot.id;
  const retry = retryRelease;
  publish({ ...snapshot, retryingRelease: true });
  let result: ManualWindowReleaseResult;
  try { result = await retry(); }
  catch { result = { ready: false, message: '发送恢复尚未确认，请重试确认；新窗口保持不变。' }; }
  if (snapshot.id !== id || snapshot.phase !== 'running' || retryRelease !== retry) return;
  if (result.ready) finishManualWindowTask(id, result.message);
  else publish({ ...snapshot, detail: result.message, retryingRelease: false });
}

export function failManualWindowTask(id: number, detail: string): void {
  if (snapshot.id !== id) return;
  publish({ ...snapshot, phase: 'failed', title: '开新窗口失败，仍在原窗口', detail: `窗口没有切换。${detail}` });
}

export function dismissManualWindowTask(): void {
  if (snapshot.phase === 'running') return;
  publish(idle);
}

export function getManualWindowTaskSnapshot(): ManualWindowTaskSnapshot {
  return snapshot;
}

export function useManualWindowTask(): ManualWindowTaskSnapshot {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    getManualWindowTaskSnapshot,
    getManualWindowTaskSnapshot,
  );
}
