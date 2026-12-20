// 1111·输入框「按住说话」手势（微信/QQ 式）。纯函数，零 DOM、零计时器，便于 VM 测。
// 按住麦克风开始录；松开在原位=发出语音条；上滑到「取消」松开=作废；横滑到「转文字」松开=只把文字放进输入框。
// 不确定时一律偏向更安全的结果：取消 > 转文字 > 发送；系统打断（来电/切后台/pointercancel）永远是作废。

export type HoldZone = 'send' | 'cancel' | 'text';
export type HoldOutcome = 'send' | 'text' | 'cancel' | 'tap' | 'too-short' | 'retry-permission' | 'interrupted';

/** 手指离开按下点多远才算进入「取消/转文字」落点（CSS 像素）。 */
export const HOLD_SLIDE_PX = 64;
/** 按下到松开不足这么久、录音也还没真正开始：当作轻点，提示「按住说话」。 */
export const HOLD_TAP_MS = 300;
/** 有效录音不足 1 秒：提示「说话时间太短」，不发。 */
export const HOLD_MIN_MS = 1000;
/** 最长 60 秒；第 50 秒起倒计时，到 60 秒按松开处理。 */
export const HOLD_MAX_MS = 60_000;
export const HOLD_COUNTDOWN_FROM_MS = 50_000;

/** dx/dy 是相对按下点的位移（屏幕坐标：y 向下为正）。上滑=取消，横滑（左或右）=转文字，斜向取较大的一边，相等时取消。 */
export function holdZone(dx: number, dy: number): HoldZone {
  const up = Number.isFinite(dy) ? -dy : 0;
  const side = Number.isFinite(dx) ? Math.abs(dx) : 0;
  if (up >= HOLD_SLIDE_PX && up >= side) return 'cancel';
  if (side >= HOLD_SLIDE_PX) return 'text';
  return 'send';
}

/**
 * 松开（或被系统打断）时这一段怎么处理。
 * - pressedMs：按下到松开；recordedMs：录音真正开始到松开（录音没开始时为 0）。
 * - recording=false 说明麦克风还没交回（首次授权弹窗通常就在这时打断按住）。
 */
export function holdReleaseOutcome({ zone, pressedMs, recordedMs, recording, interrupted = false }: {
  zone: HoldZone; pressedMs: number; recordedMs: number; recording: boolean; interrupted?: boolean;
}): HoldOutcome {
  if (!recording) {
    if (interrupted || pressedMs >= HOLD_MIN_MS) return 'retry-permission';
    return pressedMs < HOLD_TAP_MS ? 'tap' : 'too-short';
  }
  if (interrupted) return 'interrupted';
  if (zone === 'cancel') return 'cancel';
  if (recordedMs < HOLD_MIN_MS) return pressedMs < HOLD_TAP_MS ? 'tap' : 'too-short';
  return zone === 'text' ? 'text' : 'send';
}

/** 录满 60 秒按松开处理。 */
export function holdReachedLimit(recordedMs: number): boolean {
  return recordedMs >= HOLD_MAX_MS;
}

/** 第 50 秒起返回剩余整秒数（10…1），之前返回 null。 */
export function holdCountdown(recordedMs: number): number | null {
  if (!(recordedMs >= HOLD_COUNTDOWN_FROM_MS)) return null;
  return Math.max(0, Math.ceil((HOLD_MAX_MS - recordedMs) / 1000));
}

export function holdClock(recordedMs: number): string {
  const secs = Math.max(0, Math.floor((Number.isFinite(recordedMs) ? recordedMs : 0) / 1000));
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
}

/** 松开后的提示语；null 表示安静处理（发送/转文字的结果本身就是反馈）。 */
export function holdOutcomeNotice(outcome: HoldOutcome): string | null {
  switch (outcome) {
    case 'tap': return '按住说话，松开发送';
    case 'too-short': return '说话时间太短';
    case 'retry-permission': return '麦克风准备好后，请重新按住说话';
    case 'interrupted': return '录音被打断了，这段没有发出';
    default: return null;
  }
}

/** 松开时的底部大字。 */
export function holdReleaseLabel(zone: HoldZone): string {
  return zone === 'cancel' ? '松开 取消' : zone === 'text' ? '松开 转文字' : '松开 发送';
}

/** 落点圆的位置：取消在按下点正上方，转文字在按下点水平一侧（左边放不下就放右边）；都夹在屏幕内。 */
export function holdTargets(start: { x: number; y: number }, viewport: { width: number; height: number }): {
  cancel: { x: number; y: number }; text: { x: number; y: number };
} {
  const margin = 44;
  const clampX = (x: number) => Math.max(margin, Math.min(viewport.width - margin, x));
  const clampY = (y: number) => Math.max(margin, Math.min(viewport.height - margin, y));
  const reach = HOLD_SLIDE_PX * 2;
  const leftRoom = start.x - reach >= margin;
  return {
    cancel: { x: clampX(start.x), y: clampY(start.y - reach) },
    text: { x: clampX(leftRoom ? start.x - reach : start.x + reach), y: clampY(start.y - 16) },
  };
}
