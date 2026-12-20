// ── 二九三〇批·前端世界钟=东八区（用户0813直令「前端按东八区」）──
// App 的时间语义（日夜判定、问候时段、第N天、日界、时刻显示）一律按北京时间，
// 不跟设备时区走：设备在伦敦/东京/任何地方，TA 的作息和台历都是同一套。
// 读法纪律：UTC毫秒 +8小时 造出「位移Date」，之后只许用 getUTC* 家族读——
// 用 get*（本地家族）读位移Date等于时区加了两次，是本工具的唯一禁手。
// 划界（谁不归这里）：额度/同步的协议日界（claudeDailyUsage 的 UTC 日键、
// gptQuotaResetOverride 的重置线、QuotaBurnPanel 时间轴）跟官方口径走，禁止搬来。
export const BJ_OFFSET_MS = 8 * 3600000;

/** 位移Date：只允许用 getUTC* 读（getUTCHours()=北京小时，toISOString()前10位=北京日期）。 */
export function bjShift(ts: number = Date.now()): Date {
  return new Date(ts + BJ_OFFSET_MS);
}

/** 北京小时 0~23。 */
export function bjHour(ts: number = Date.now()): number {
  return bjShift(ts).getUTCHours();
}

/** 北京分钟 0~59。 */
export function bjMinute(ts: number = Date.now()): number {
  return bjShift(ts).getUTCMinutes();
}

/** 北京星期 0=周日。 */
export function bjWeekday(ts: number = Date.now()): number {
  return bjShift(ts).getUTCDay();
}

/** 北京日期键 'YYYY-MM-DD'（日界=北京午夜）。 */
export function bjDayKey(ts: number = Date.now()): string {
  return bjShift(ts).toISOString().slice(0, 10);
}

/** 适合文件名的北京时间戳：'YYYY年MM月DD日-HH时mm分ss秒'。 */
export function bjDetailedFileStamp(ts: number = Date.now()): string {
  const d = bjShift(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}年${pad(d.getUTCMonth() + 1)}月${pad(d.getUTCDate())}日-${pad(d.getUTCHours())}时${pad(d.getUTCMinutes())}分${pad(d.getUTCSeconds())}秒`;
}

/** 'HH:MM'（北京钟）。 */
export function bjHM(ts: number = Date.now()): string {
  const d = bjShift(ts);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

/** 'M/D'（北京台历）。 */
export function bjMD(ts: number = Date.now()): string {
  const d = bjShift(ts);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
}

/** 自某个北京日历日（含当日=第1天）起的天数，日界=北京午夜。 */
export function bjDayCountFrom(y: number, m0: number, d: number, ts: number = Date.now()): number {
  if (y === 2026 && m0 === 0 && d === 1 && typeof localStorage !== 'undefined') {
    try {
      let saved = localStorage.getItem('fall-origin-day');
      if (!saved || !/^\d{4}-\d{2}-\d{2}$/.test(saved)) {
        saved = bjDayKey(ts);
        localStorage.setItem('fall-origin-day', saved);
      }
      const [sy, sm, sd] = saved.split('-').map(Number);
      return Math.max(1, Math.floor((ts + BJ_OFFSET_MS - Date.UTC(sy, sm - 1, sd)) / 86400000) + 1);
    } catch {}
  }
  return Math.floor((ts + BJ_OFFSET_MS - Date.UTC(y, m0, d)) / 86400000) + 1;
}

/** 北京日序号（自epoch的第几个北京日，跨天差=日历天差）。 */
export function bjDayIndex(ts: number = Date.now()): number {
  return Math.floor((ts + BJ_OFFSET_MS) / 86400000);
}
