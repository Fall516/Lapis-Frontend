// 四〇五〇批：健康快照 → 近 N 天步数趋势分桶（纯函数、零依赖，行为级契约直测）。
// 口径：设备本地日分桶（穿戴数据以身体所在时区为准，作息观测卡同款「本机时间」先例；
// 与二九三〇批北京钟纪律不冲突——那条管的是全站日界/第N天等叙事时间，不管身体数据归哪天）。
// 步数是当日累计值：一天多条快照取最大≈当日总量，天然抵御早晚双送与重复送。
// 无数据的天保留占位（steps=null），趋势条画成底灰，让「断供的日子」可见而不是被挤掉。

export interface DailyStepsBucket {
  /** 0=今天，1=昨天…（设备本地日） */
  dayOffset: number;
  /** 显示标签：今天=「今」，其余=当月几号 */
  label: string;
  steps: number | null;
}

export function bucketDailySteps(
  history: Array<{ measuredAt: number; steps?: number | null }>,
  days = 7,
  now = Date.now(),
): DailyStepsBucket[] {
  // 按各时间戳自己的时区偏移折算本地日序号（跨夏令时也各归各日）。
  const localDayKey = (ts: number) => Math.floor((ts - new Date(ts).getTimezoneOffset() * 60_000) / 86_400_000);
  const todayKey = localDayKey(now);
  const byDay = new Map<number, number>();
  for (const snapshot of history) {
    if (typeof snapshot.steps !== 'number' || !Number.isFinite(snapshot.steps)) continue;
    const key = localDayKey(snapshot.measuredAt);
    byDay.set(key, Math.max(byDay.get(key) ?? 0, snapshot.steps));
  }
  return Array.from({ length: Math.max(1, days) }, (_, index) => {
    const dayOffset = Math.max(1, days) - 1 - index; // 旧→新排列，最后一格=今天
    const key = todayKey - dayOffset;
    const label = dayOffset === 0 ? '今' : String(new Date(now - dayOffset * 86_400_000).getDate());
    return { dayOffset, label, steps: byDay.has(key) ? (byDay.get(key) as number) : null };
  });
}

/** 有真实数据的天数（画不画趋势条的门槛由页面拿这个判断，≥2 天才有「趋势」可言）。 */
export function trendDaysWithData(buckets: DailyStepsBucket[]): number {
  return buckets.filter((bucket) => bucket.steps !== null).length;
}
