// ── 二五九〇批·作息观测的本机时间显示 ──────────────────────────────────────
// 服务器节律观测（userRhythm）一律以 UTC 小时记账；给用户看必须换算成设备本机时间。
// 纯函数零依赖：换算/旋转/窗内判定都在这里，页面只管排版。时区偏移取
// -new Date().getTimezoneOffset()（东正西负，可能带半小时，如 UTC+5:30=330）。

export interface RhythmWindow {
  startUtcHour: number;   // 含
  endUtcHour: number;     // 不含；可能 >24 表示跨 UTC 午夜
  lengthHours: number;
}

export interface RhythmSnapshotView {
  buckets: number[];
  totalNoted: number;
  distinctDays: number;
  lastNotedAt: number | null;
  inferred: (RhythmWindow & { coverage: number }) | null;
  quiet: (RhythmWindow & { massShare: number }) | null;
}

/** UTC 整点小时 → 本机钟面 "HH:MM"（半小时时区如 +5:30 会给出 "xx:30"）。 */
export function formatLocalHourFromUtc(utcHour: number, tzOffsetMinutes: number): string {
  const minutes = ((((utcHour % 24) * 60 + tzOffsetMinutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** 环形窗 → 本机时间段 "HH:MM–HH:MM"（endUtcHour>24 的跨午夜表达先归一到钟面）。 */
export function formatLocalWindow(w: RhythmWindow, tzOffsetMinutes: number): string {
  return `${formatLocalHourFromUtc(w.startUtcHour, tzOffsetMinutes)}–${formatLocalHourFromUtc(w.endUtcHour % 24, tzOffsetMinutes)}`;
}

/** 24 桶按本机小时重排：返回数组下标=本机小时。半小时时区四舍五入到最近整小时（纯展示用途）。 */
export function rotateBucketsToLocal(buckets: number[], tzOffsetMinutes: number): number[] {
  const shift = Math.round(tzOffsetMinutes / 60);
  return Array.from({ length: 24 }, (_, localHour) => buckets[(((localHour - shift) % 24) + 24) % 24] ?? 0);
}

/** 本机小时 → 对应的 UTC 小时（与 rotateBucketsToLocal 同一取整口径，柱状图染色配套用）。 */
export function localHourToUtcHour(localHour: number, tzOffsetMinutes: number): number {
  const shift = Math.round(tzOffsetMinutes / 60);
  return (((localHour - shift) % 24) + 24) % 24;
}

/** UTC 小时是否落在环形窗内（与服务器 inObservedQuietWindow 同款环距判含）。 */
export function utcHourInWindow(utcHour: number, w: RhythmWindow): boolean {
  return ((utcHour - w.startUtcHour + 24) % 24) < w.lengthHours;
}
