// 回 App 回复箱预取层。
//
// 这个模块故意不依赖 React / Zustand：main.tsx 在加载页面主体前就会执行它，
// 让“后台已经生成完的回复”尽可能早地开始回收。回复落地仍交给 chatStore，
// 如果网络比 store 初始化更快，结果先暂存在内存里，consumer 注册时同步交付。

import {
  replyInboxHasPendingProgress,
  type PendingInboxIdentity,
  type ReplyInboxCandidate,
} from './replyIdentity';

const PENDING_KEY = 'xy_pending_streams';
const MAX_PENDING_MS = 72 * 60 * 60 * 1000;

export type ReplyInboxPayload = ReplyInboxCandidate & {
  [key: string]: unknown;
};

type InboxConsumer = (payload: ReplyInboxPayload) => void;

let consumer: InboxConsumer | null = null;
let heldPayload: ReplyInboxPayload | null = null;
let inFlight: { startedAt: number; epoch: number; visible: boolean; controller: AbortController; task: Promise<ReplyInboxPayload | null> } | null = null;
let backgroundEpoch = 0;
let wakeDebounce: number | null = null;

function readFreshPending(): PendingInboxIdentity[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PENDING_KEY) || '{}');
    if (!raw || typeof raw !== 'object') return [];
    return Object.values(raw as Record<string, any>)
      .filter((v) => v && typeof v.since === 'number' && Date.now() - v.since < MAX_PENDING_MS)
      .map((v) => ({
        aiId: String(v.aiId || 'companion'),
        roomId: v.roomId ?? null,
        since: Number(v.since),
        requestId: typeof v.requestId === 'string' ? v.requestId : undefined,
      }));
  } catch {
    return [];
  }
}

function peekKeyHeader(): Record<string, string> {
  try {
    const key = (localStorage.getItem('peek-key') || '').trim();
    return key ? { 'x-peek-key': key } : {};
  } catch {
    return {};
  }
}

function deliver(payload: ReplyInboxPayload): void {
  if (consumer) consumer(payload);
  else heldPayload = payload;
}

async function fetchInboxGroup(allowWithoutPending = false, controller = new AbortController()): Promise<ReplyInboxPayload | null> {
  const pending = readFreshPending();
  if (!pending.length && !allowWithoutPending) return null;
  const timeout = window.setTimeout(() => controller.abort(), 4200);
  const attempt = async (delayMs: number, lane: number): Promise<ReplyInboxPayload> => {
    if (delayMs) {
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(resolve, delayMs);
        controller.signal.addEventListener('abort', () => {
          window.clearTimeout(timer);
          reject(new DOMException('Aborted', 'AbortError'));
        }, { once: true });
      });
    }
    const response = await fetch(`/api/chat/last-completed?t=${Date.now()}&lane=${lane}`, {
      cache: 'no-store',
      signal: controller.signal,
      headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache', ...peekKeyHeader() },
    });
    if (!response.ok) throw new Error(`reply-inbox-${response.status}`);
    const payload: ReplyInboxPayload = await response.json();
    // 第一拍拿到“请求成功但内容仍空”的JSON，不代表回复已经可认领。继续等120/320ms两拍；
    // 最后一拍即使仍空也正常返回，后续短轮询会接着等，不制造错误提示。
    if (pending.length && lane < 3 && !replyInboxHasPendingProgress(payload, pending)) throw new Error('reply-inbox-not-ready');
    return payload;
  };

  try {
    const payload = await Promise.any([
      attempt(0, 1),
      attempt(120, 2),
      attempt(320, 3),
    ]);
    deliver(payload);
    return payload;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeout);
    controller.abort(); // 第一条成功后撤掉其余只读赛道，不留后台悬挂连接
  }
}

/** Fetch already-written results for a small set of claimed original private IDs. */
export async function readExactCompletedReplies(requestIds: string[]): Promise<NonNullable<ReplyInboxCandidate['lastCompletedList']>> {
  if (!requestIds.length) return [];
  const query = new URLSearchParams();
  for (const id of requestIds.slice(0, 4)) query.append('requestId', id);
  const response = await fetch(`/api/chat/last-completed?${query}`, {
    cache: 'no-store', signal: AbortSignal.timeout(4200),
    headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache', ...peekKeyHeader() },
  });
  if (!response.ok) return [];
  const payload: ReplyInboxPayload = await response.json();
  return Array.isArray(payload.lastCompletedList) ? payload.lastCompletedList : [];
}

export function requestReplyInbox(opts?: { foreground?: boolean; allowWithoutPending?: boolean }): Promise<ReplyInboxPayload | null> {
  if (!readFreshPending().length && !opts?.allowWithoutPending) return Promise.resolve(null);

  // 同一次前台访问只保留一组查询（组内仍有0/120/320ms三条现有抢收路径）。
  // 以前80ms后任意focus/pageshow就再开三条，弱网时旧组未结束便堆出十余个请求。
  // 真正退后台过、或4200ms期限已过的旧组才被替换；替换前撤销旧网络请求。
  const inFlightAge = inFlight ? Date.now() - inFlight.startedAt : Infinity;
  if (inFlight && inFlight.epoch === backgroundEpoch && inFlightAge < 4200
    && (!opts?.foreground || inFlight.visible)) return inFlight.task;
  inFlight?.controller.abort();
  const startedAt = Date.now();
  const controller = new AbortController();
  const task = fetchInboxGroup(!!opts?.allowWithoutPending, controller).finally(() => {
    if (inFlight?.task === task) inFlight = null;
  });
  inFlight = { startedAt, epoch: backgroundEpoch, visible: document.visibilityState === 'visible', controller, task };
  return task;
}

export function setReplyInboxConsumer(next: InboxConsumer): void {
  consumer = next;
  if (heldPayload) {
    const payload = heldPayload;
    heldPayload = null;
    next(payload);
  }
}

function foregroundWake(): void {
  if (wakeDebounce) window.clearTimeout(wakeDebounce);
  wakeDebounce = window.setTimeout(() => {
    wakeDebounce = null;
    void requestReplyInbox({ foreground: true });
  }, 24);
}

if (typeof window !== 'undefined') {
  // 冷启动预取：有 pending 才请求，不影响普通打开速度。
  void requestReplyInbox();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') foregroundWake();
    else backgroundEpoch++;
  }, true);
  window.addEventListener('pagehide', () => { backgroundEpoch++; }, true);
  window.addEventListener('pageshow', foregroundWake, true);
  window.addEventListener('focus', foregroundWake, true);
  window.addEventListener('online', foregroundWake, true);
  document.addEventListener('resume', foregroundWake, true);
}
