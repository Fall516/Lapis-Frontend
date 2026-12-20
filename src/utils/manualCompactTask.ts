import { useSyncExternalStore } from 'react';
import { COMPACT_OPERATION_TIMEOUT_MS } from '../../shared/compactOperationTiming.mjs';

type Task = { phase: 'idle' | 'running' | 'done' | 'unknown' | 'skipped'; title: string; detail: string; scope: string; inline?: boolean; generation?: number };
let task: Task = { phase: 'idle', title: '', detail: '', scope: '' };
const listeners = new Set<() => void>();
const inlineOwners = new Map<string, string>();
export function readManualCompactTaskGeneration() { return task.generation || 0; }
export function registerInlineCompactOwner(requestId: string, scope: string) {
  inlineOwners.set(requestId, scope); publish({ ...task, inline: [...inlineOwners.values()].includes(task.scope) });
  return () => { if (inlineOwners.get(requestId) === scope) inlineOwners.delete(requestId);
    const inline = [...inlineOwners.values()].includes(task.scope);
    publish({ ...task, inline, ...(task.scope === scope && !inline && task.phase !== 'running' ? { phase: 'idle' as const } : {}) }); };
}
export function compactHoldHandledInline(requestId: string) { return inlineOwners.has(requestId); }
function publish(next: Task) { task = next; listeners.forEach((listener) => listener()); }
export function publishManualCompactTask(scope: string, phase: Task['phase'], detail: string) {
  if (task.scope !== scope || task.phase === 'idle') return;
  publish({ scope, phase, generation: task.generation, inline: [...inlineOwners.values()].includes(scope), title: phase === 'done' ? '原窗口同窗压缩已确认完成'
    : phase === 'unknown' ? '同窗压缩尚未确认完成' : phase === 'skipped' ? '本次未重复压缩' : '正在整理原窗口', detail });
}
export function beginManualCompactTask(scope: string, detail: string) {
  publish({ scope, phase: 'running', generation: (task.generation || 0) + 1,
    inline: [...inlineOwners.values()].includes(scope), title: '正在整理原窗口', detail });
}
export function stopManualCompactObservation(scope: string) {
  if (task.scope === scope && task.phase === 'running') publishManualCompactTask(scope, 'unknown',
    '进度读取已停止，完成结果尚未确认；没有取消压缩或自动重试。');
}
export function dismissManualCompactTask() { publish({ ...task, phase: 'idle' }); }
// 一〇二六批：陈旧分包静默换版的在途闸读这里——running=整理在途；unknown=完成回执
// 未确认（服务端可能仍在跑），两者都按在途挡自动导航；done/idle/skipped 才放行。只读不改状态。
export function isManualCompactTaskInFlight(): boolean {
  return task.phase === 'running' || task.phase === 'unknown';
}
export function useManualCompactTask() {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => task, () => task);
}

const TRANSIENT_STATUS_ERRORS = new Set(['bridge-unavailable', 'bridge-aborted', 'bridge-invalid-response']);

export async function observeManualCompact(options: {
  model: string; conversationKey: string; after: number; operationId: string; sessionFingerprint: string; signal: AbortSignal;
  update: (detail: string) => void;
  fetcher?: typeof fetch;
  wait?: (signal: AbortSignal) => Promise<void>;
}): Promise<{ done: boolean; detail: string; tokens?: number }> {
  const fetcher = options.fetcher || fetch;
  const wait = options.wait || ((signal) => new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(new Error('aborted')); return; }
    const abort = () => { clearTimeout(timer); reject(new Error('aborted')); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, 2500);
    signal.addEventListener('abort', abort, { once: true });
  }));
  const query = new URLSearchParams({ model: options.model, conversationKey: options.conversationKey, after: String(options.after),
    operationId: options.operationId, sessionFingerprint: options.sessionFingerprint });
  const observationMs = COMPACT_OPERATION_TIMEOUT_MS + 30_000;
  const deadline = Date.now() + observationMs;
  for (let reads = 0; reads < Math.ceil(observationMs / 2500) && Date.now() < deadline; reads++) {
    if (options.signal.aborted) throw new Error('aborted');
    let response: Response | null = null, payload: any = null;
    try {
      response = await fetcher(`/api/sub-compact-status?${query}`, {
        method: 'GET', cache: 'no-store', signal: AbortSignal.any([options.signal, AbortSignal.timeout(8000)]),
      });
      payload = await response.json();
    } catch {
      if (options.signal.aborted) throw new Error('aborted');
    }
    if (!response?.ok || payload?.ok !== true) {
      // A status read is GET-only, so a slow or dropped read is re-read within the same bound;
      // only a definite answer about this window/operation ends the observation.
      const code = typeof payload?.error === 'string' ? payload.error : '';
      const transient = !response || (response.status ?? 0) >= 500 || TRANSIENT_STATUS_ERRORS.has(code);
      // The request was already accepted: a definite reply without a code is an
      // unreadable progress answer, not a failure to reach the compaction service.
      if (!transient) throw new Error(code || 'compact-status-unreadable');
      options.update('暂时没读到压缩进度，继续等待同一次压缩的完成回执；没有重新压缩。');
      await wait(options.signal);
      continue;
    }
    if (payload.state === 'succeeded') {
      // tokens = 压缩后第一条真实 usage 落账出的实测包袱（manualCompactStatus 只在
      // burden.observedAt≥lastCompactAt 时才回）；postTokens = 官方 compact_boundary
      // 自带的 postTokens（桥接内部已有，若日后透出即为压缩完成时刻的实测）。
      const measured = Number.isSafeInteger(payload.tokens) && payload.tokens >= 0 ? payload.tokens
        : Number.isSafeInteger(payload.postTokens) && payload.postTokens >= 0 ? payload.postTokens : undefined;
      return { done: true, tokens: measured, detail: Number.isSafeInteger(measured)
        ? `原窗口已确认整理完成，当前包袱 ${measured.toLocaleString()} token。`
        : '原窗口已确认整理完成；包袱格已标记“整理前”，实测数字随下一条回复更新。' };
    }
    if (!['waiting', 'running'].includes(payload.state)) return { done: false,
      detail: '尚未取得压缩完成回执，包袱保持原数值；本次没有自动重试，聊天记录和记忆保留。' };
    options.update(payload.state === 'waiting' ? '正在等待原窗口；已受理不代表完成。'
      : payload.stage === 'handoff' ? '正在整理交接内容，尚未执行完同窗压缩。' : '正在执行同窗压缩，等待完成回执。');
    await wait(options.signal);
  }
  return { done: false, detail: '读取进度已停止，压缩结果仍未确认；没有取消压缩或自动重试。' };
}
