import { bjDayKey } from './bjTime.ts';

/** 日记所属日是日历日期，不是创作时刻；不随设备时区或UTC偏移一天。 */
export function parseDiaryDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}
export function diaryDateLabel(row: { date?: unknown; created_at?: string }): string {
  if (parseDiaryDate(row.date)) return row.date as string;
  const created = Date.parse(row.created_at || '');
  return Number.isFinite(created) ? bjDayKey(created) : '日期待补';
}
