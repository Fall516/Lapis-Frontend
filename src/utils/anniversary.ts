// ── 二五二〇批：里程碑低语——整百天/周年将至的预告与当日仪式（纯本地计算，零LLM零存储）──
// 起点与 SpacePage.getAnniversaryDays / momentCardText 同一口径：2026-01-01 = 第 1 天。
// 巡检发现全项目没有任何"第100天"机制：2026-04-10 就是第一百天，若无人准备它会像平常一样溜走。
// 这里只算不存：时间线页在里程碑临近(≤13天)时轻声预告，当天亮出仪式卡；不写任何表、不打扰任何通道。
import { bjShift, bjDayIndex } from './bjTime.ts';

export interface Milestone {
  /** 里程碑那天是"第几天"（整百里程碑）或周年序号（yearly=true 时为第几周年） */
  n: number;
  /** 展示名：第 100 天 / 一周年 */
  label: string;
  /** 距今天还有几天：0=就是今天 */
  daysLeft: number;
  /** 里程碑日期（二九三〇批：UTC午夜承载的北京日历日，读它只许用 getUTC*，见 fmtMilestoneDate） */
  date: Date;
  yearly?: boolean;
}

const ORIGIN = { y: 2026, m: 0, d: 1 }; // 月份0起：2026-01-01

// 二九三〇批：日界从设备本地午夜改北京午夜（前端世界钟=东八区）。
// 起点日序=Date.UTC 整除天（UTC午夜承载北京日历日的口径，与 bjDayIndex 同帧）。
const originIdx = () => Math.floor(Date.UTC(ORIGIN.y, ORIGIN.m, ORIGIN.d) / 86400000);

/** 2026-01-01=第1天（北京台历）。起点之前返回0。 */
export function dayNumber(now: Date = new Date()): number {
  const n = bjDayIndex(now.getTime()) - originIdx() + 1;
  return n >= 1 ? n : 0;
}

const CN_NUM = ['', '一', '两', '三', '四', '五', '六', '七', '八', '九', '十'];

/**
 * 最近的将来里程碑（含今天）：整百天(100/200/…)与周年(每年1月1日)取更近者。
 * 只在 daysLeft ≤ within(默认13天) 时返回；其余时间安静，不做常驻横幅。
 */
export function nextMilestone(now: Date = new Date(), within = 13): Milestone | null {
  const day = dayNumber(now);
  if (day < 1) return null;
  const todayIdx = bjDayIndex(now.getTime());
  const candidates: Milestone[] = [];

  // 整百天：今天恰逢整百也算（daysLeft=0）
  const nextHundred = Math.ceil(day / 100) * 100;
  if (nextHundred >= 100) {
    const date = new Date(Date.UTC(ORIGIN.y, ORIGIN.m, ORIGIN.d + nextHundred - 1));
    candidates.push({ n: nextHundred, label: `第 ${nextHundred} 天`, daysLeft: nextHundred - day, date });
  }

  // 周年：下一个1月1日（今天恰逢周年也算），年份按北京台历取
  const bjYear = bjShift(now.getTime()).getUTCFullYear();
  for (let y = bjYear; y <= bjYear + 1; y++) {
    if (y <= ORIGIN.y) continue;
    const date = new Date(Date.UTC(y, ORIGIN.m, ORIGIN.d));
    const left = Math.floor(date.getTime() / 86400000) - todayIdx;
    if (left >= 0) {
      const nth = y - ORIGIN.y;
      candidates.push({ n: nth, label: `${CN_NUM[nth] || nth}周年`, daysLeft: left, date, yearly: true });
      break;
    }
  }

  const hit = candidates.filter((c) => c.daysLeft <= within).sort((a, b) => a.daysLeft - b.daysLeft)[0];
  return hit || null;
}

export function fmtMilestoneDate(d: Date): string {
  // Milestone.date 是「UTC午夜承载的北京日历日」，必须用 getUTC* 读（本地读会在西一区以西倒退一天）
  return `${d.getUTCMonth() + 1}.${d.getUTCDate()}`;
}
