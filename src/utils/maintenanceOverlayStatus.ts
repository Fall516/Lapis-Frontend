// ── 一〇〇六批·维护进度统一弹窗(用户点名:压缩/换窗四场景都要磨砂弹窗)──────────
// 用户原话:自动压缩、手动压缩、自动换窗、手动换窗都必须弹半透明磨砂玻璃弹窗显示正在干什么,
// 不能只给一条裸错误。本模块只做"选择哪个来源上屏"的纯逻辑,零网络、零轮询、不写聊天/记忆。
// 四路来源(全部是现成状态,不新造状态):
//   1) manualCompactTask  手动压缩:running/done/unknown(正在整理原窗口→已确认完成/尚未确认)
//   2) manualWindowTask   手动开窗:running/done/failed(releasePending 也算 running 阶段)
//   3) chatStore.liveFlow 自动换窗检查点/整理记忆:running/done/failed/cancelled/fallback
//   4) streams[key].compactDeferred  自动压缩卡住(包袱满,原请求已保留)——过去只有输入框上方
//      一行小字(还曾被挤成一字一行竖排),现在上弹窗,人话解释+下一步动作。
// 优先级:任何 running 高于任何 terminal(已完成的旧结果不许盖住正在进行的等待);
// running 内部顺序:手动压缩(有真实进度) > 手动开窗 > 自动流程 > 卡住等待(最常见但信息最少)。
// 文案红线沿用 liveFlowStatus:不得出现 额度/限流/配额/rate/百分比/% 等词。

import { roleCompactRecoveryAction } from '../../shared/roleCompactDeferred.mjs';
export type MaintenanceTone = 'running' | 'done' | 'unknown' | 'failed' | 'skipped';
export type MaintenanceSource = 'manual-compact' | 'manual-window' | 'auto-flow' | 'hold';

export interface MaintenanceOverlayView {
  tone: MaintenanceTone;
  source: MaintenanceSource;
  title: string;
  detail: string;
  /** 同一逻辑状态的稳定键:变化时重置用户手动的"知道了";不随每秒刷新变化。 */
  stackKey: string;
  /** terminal 才给"知道了";running 阶段不给按钮,防止误关后以为没了。 */
  dismissible: boolean;
}

export interface CompactTaskLike { phase: 'idle' | 'running' | 'done' | 'unknown' | 'skipped'; title: string; detail: string; scope: string }
export interface WindowTaskLike {
  id: number; phase: 'idle' | 'running' | 'done' | 'failed'; title: string; detail: string;
  startedAt: number; releasePending?: boolean; retryingRelease?: boolean;
}
export interface FlowNoticeLike { id: string; phase: 'running' | 'done' | 'failed' | 'cancelled' | 'fallback'; text: string; detail?: string; since: number; expiresAt: number; key?: string; aiId?: string; roomId?: string | null }
export interface HoldLike { key: string; roleName: string; since: number; reason?: string; ordinaryDispatchStarted?: boolean }

export const FORBIDDEN_MAINTENANCE_WORDS = ['额度', '限流', '配额', 'rate', '百分比', '%'];

export function maintenanceTextSafe(text: string): boolean {
  const lower = String(text || '').toLowerCase();
  return !FORBIDDEN_MAINTENANCE_WORDS.some((word) => lower.includes(word.toLowerCase()));
}

export function holdNoticeText(roleName: string, reason?: string, ordinaryDispatchStarted?: boolean): { title: string; detail: string } {
  const name = roleName || '角色';
  const action = reason ? roleCompactRecoveryAction(reason, ordinaryDispatchStarted) : 'confirm-original';
  if (action === 'confirm-maintenance') return { title: `「${name}」的整理已中断`,
    detail: '原消息和交接稿已保留。请在右上角详情确认手动压缩，系统会先核对原回执。' };
  if (action === 'wait-owner') return { title: `「${name}」的原消息等待原窗口就绪`, detail: '正在核对原窗口；就绪后可继续原消息，无需重新发送。' };
  if (action === 'inspect-original') return { title: `「${name}」的原请求需核对`, detail: '结果尚未确认，原消息已保留；系统不会重复发送。' };
  return {
    title: `「${name}」的原消息待继续`,
    detail: '原消息已保留。点「在原窗口继续发送」。',
  };
}

export function pickMaintenanceOverlay(input: {
  compactTask: CompactTaskLike;
  windowTask: WindowTaskLike;
  liveFlow: Record<string, FlowNoticeLike>;
  holds: HoldLike[];
  now: number;
}): MaintenanceOverlayView | null {
  const { compactTask, windowTask, liveFlow, holds, now } = input;
  const notices = Object.values(liveFlow || {}).filter((n) => n && (n.expiresAt <= 0 || now < n.expiresAt));
  const flowRunning = notices.filter((n) => n.phase === 'running').sort((a, b) => b.since - a.since)[0];
  const flowTerminal = notices.filter((n) => n.phase !== 'running').sort((a, b) => b.since - a.since)[0];

  if (compactTask.phase === 'running') {
    return { tone: 'running', source: 'manual-compact', title: compactTask.title, detail: compactTask.detail,
      stackKey: `manual-compact:${compactTask.scope}:running`, dismissible: false };
  }
  if (windowTask.phase === 'running') {
    return { tone: 'running', source: 'manual-window', title: windowTask.title, detail: windowTask.detail,
      stackKey: `manual-window:${windowTask.id}:running`, dismissible: false };
  }
  if (flowRunning) {
    return { tone: 'running', source: 'auto-flow', title: flowRunning.text, detail: flowRunning.detail || '',
      stackKey: `auto-flow:${flowRunning.id}`, dismissible: false };
  }
  if (holds.length > 0) {
    const hold = [...holds].sort((a, b) => b.since - a.since)[0];
    const text = holdNoticeText(hold.roleName, hold.reason, hold.ordinaryDispatchStarted);
    const waiting = !hold.reason || roleCompactRecoveryAction(hold.reason, hold.ordinaryDispatchStarted) === 'wait-owner';
    return { tone: waiting ? 'running' : 'unknown', source: 'hold', title: text.title, detail: text.detail,
      stackKey: `hold:${hold.key}${hold.reason ? ':' + hold.reason : ''}`, dismissible: !waiting };
  }
  if (compactTask.phase === 'done' || compactTask.phase === 'unknown' || compactTask.phase === 'skipped') {
    return { tone: compactTask.phase, source: 'manual-compact',
      title: compactTask.title, detail: compactTask.detail,
      stackKey: `manual-compact:${compactTask.scope}:${compactTask.phase}`, dismissible: true };
  }
  if (windowTask.phase === 'done' || windowTask.phase === 'failed') {
    return { tone: windowTask.phase === 'done' ? 'done' : 'failed', source: 'manual-window',
      title: windowTask.title, detail: windowTask.detail,
      stackKey: `manual-window:${windowTask.id}:${windowTask.phase}`, dismissible: true };
  }
  if (flowTerminal) {
    const tone: MaintenanceTone = flowTerminal.phase === 'done' ? 'done'
      : flowTerminal.phase === 'failed' ? 'failed' : 'unknown';
    return { tone, source: 'auto-flow', title: flowTerminal.text, detail: flowTerminal.detail || '',
      stackKey: `auto-flow:${flowTerminal.id}`, dismissible: true };
  }
  return null;
}
