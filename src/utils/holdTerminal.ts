import { ROLE_HOLD_AUTO_RESEND_WINDOW_MS, roleHoldEntry } from '../../shared/roleHoldRegistry.mjs';

// 1112 I4：拦截到期（server heldDeadline1112）后的终态卡。只用于显示与用户点选，
// 不是找回凭据：不带 recoveryRequestId，自动找回链看不见它。
// 1112 B2：零派发卡在 30 分钟内由服务器核到原窗就绪并认领后自动发一次（chatStore pollHoldAutoResend）。
export type HoldTerminalKind = 'zero-dispatch' | 'possibly-dispatched' | 'compact-failed';
export type HoldTerminalAction = 'resend' | 'compact' | 'open-window' | 'dismiss';
export interface HoldTerminalNotice {
  version: 1;
  requestId: string;
  kind: HoldTerminalKind;
  reason: string;
  attempt: number;
  heldAt: number;
  expiredAt: number;
  resolved?: 'resent' | 'dismissed';
  /** 1112 B2：本机已认领自动发送，或已被「知道了/开新窗口」/他处认领停止。 */
  autoResend?: 'claimed' | 'stopped' | 'stopping' | 'unconfirmed' | 'releasing';
  /** Durable CAS generation for recovering or releasing this exact automatic claim. */
  claimGeneration?: number;
  /** The user's pending stop action is retained until the server confirms it. */
  stopAction?: 'dismiss' | 'open-window';
}

const AUTO_RESEND_MINUTES = Math.round(ROLE_HOLD_AUTO_RESEND_WINDOW_MS / 60_000);
/** 这张卡此刻还该不该等服务器的自动发送（零派发、未处理、未停止、30 分钟内）。 */
export function holdAutoResendWatch(notice: HoldTerminalNotice, now: number): boolean {
  return notice.kind !== 'possibly-dispatched' && !notice.resolved && !notice.autoResend
    && now >= notice.expiredAt && now < notice.expiredAt + ROLE_HOLD_AUTO_RESEND_WINDOW_MS;
}

export function holdTerminalFromRow(row: any, requestId: string): HoldTerminalNotice | null {
  const expired = row?.holdExpired;
  if (!expired || expired.version !== 1 || row.id !== requestId || row.roomId != null
    || (row.state !== 'failed' && row.state !== 'interrupted')
    || !Number.isSafeInteger(row.attempts) || !Number.isSafeInteger(expired.expiredAt) || !Number.isSafeInteger(expired.heldAt)) return null;
  const reason = typeof expired.reason === 'string' ? expired.reason : '';
  const entrance = typeof expired.entranceReason === 'string' ? expired.entranceReason : reason;
  // 只有服务器明确写下的零派发失败才可能重新发送；其余一律按可能已发出处理。
  const zero = row.state === 'failed' && row.retryablePreflight === true && expired.ordinaryDispatchStarted === false;
  const kind: HoldTerminalKind = !zero ? 'possibly-dispatched'
    : roleHoldEntry(entrance)?.class === 'C5' || roleHoldEntry(reason)?.class === 'C5' ? 'compact-failed' : 'zero-dispatch';
  const attempt = Number.isSafeInteger(expired.attempt) && expired.attempt > 0 ? expired.attempt : row.attempts;
  const unreservedClaim = zero && row.holdAutoResendSpent === true && row.attempts === attempt
    && Number.isSafeInteger(expired.autoResendClaimedAt) && !expired.dismissedAt && !expired.autoResendDispatchStartedAt;
  return { version: 1, requestId, kind, reason, attempt, heldAt: expired.heldAt, expiredAt: expired.expiredAt,
    ...(unreservedClaim ? { autoResend: 'releasing' as const,
      claimGeneration: Number.isSafeInteger(expired.autoResendClaimGeneration) ? expired.autoResendClaimGeneration : 1 } : {}) };
}

/** Select a bounded rotating batch so a persistent early item cannot hide later work. */
export function takeFairHoldTerminalBatch<T>(items: T[], cursor: string, keyOf: (item: T) => string, limit = 4): {
  batch: T[]; nextCursor: string;
} {
  const count = Math.min(items.length, Math.max(0, Number.isSafeInteger(limit) ? limit : 0));
  if (!count) return { batch: [], nextCursor: cursor };
  const priorIndex = cursor ? items.findIndex(item => keyOf(item) === cursor) : -1;
  const start = priorIndex < 0 ? 0 : (priorIndex + 1) % items.length;
  const batch = Array.from({ length: count }, (_, index) => items[(start + index) % items.length]);
  return { batch, nextCursor: keyOf(batch[batch.length - 1]) };
}

export function holdTerminalView(notice: HoldTerminalNotice): {
  tone: 'retry' | 'unknown'; title: string; summary: string; actions: HoldTerminalAction[]; detail: string[];
} {
  const heldSeconds = Math.max(0, Math.round((notice.expiredAt - notice.heldAt) / 1000));
  const detail = [`等待了 ${heldSeconds} 秒`, `原因代码：${notice.reason || '未知'}`];
  if (notice.kind === 'possibly-dispatched') return {
    tone: 'unknown', title: '这条可能已经发出', summary: '结果无法确认，系统不会自动重发，避免重复扣费。',
    actions: ['open-window', 'dismiss'], detail: [...detail, '可以直接打一句新的话继续；需要换个干净窗口时点「开新窗口」。'],
  };
  const auto = `窗口恢复后会自动发出（${AUTO_RESEND_MINUTES} 分钟内）。`;
  const autoDetail = `${AUTO_RESEND_MINUTES} 分钟内原窗口恢复就只自动发这一次；点「知道了」或「开新窗口」就不再自动发。`;
  if (notice.kind === 'compact-failed') return {
    tone: 'retry', title: '整理没完成，这条还没发出', summary: `原消息已保留，没有扣这条的费用。${auto}`,
    actions: ['compact', 'resend', 'open-window', 'dismiss'],
    detail: [...detail, '「重试压缩」先整理窗口；「重新发送」直接再发这一条；「开新窗口」换一个干净窗口。', autoDetail],
  };
  return {
    tone: 'retry', title: '这条还没发出', summary: `原消息已保留，没有扣这条的费用。${auto}`,
    actions: ['resend', 'open-window', 'dismiss'],
    detail: [...detail, '「重新发送」只发这一次，不会重复扣费；「开新窗口」换一个干净窗口。', autoDetail],
  };
}

export const HOLD_TERMINAL_ACTION_EVENT = 'fall-hold-terminal-action';
export interface HoldTerminalActionDetail { action: HoldTerminalAction; aiId: string; messageId: string; requestId: string }
