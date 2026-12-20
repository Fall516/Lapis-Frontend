import { bjDayKey, bjShift } from './bjTime.ts';

export interface FocusRecordLike {
  duration_min?: number | null;
  task_label?: string | null;
  created_at?: string | null;
}

export interface FocusCategory {
  label: string;
  minutes: number;
  sessions: number;
  share: number;
}

export interface FocusDay {
  key: string;
  label: string;
  minutes: number;
  sessions: number;
  isToday: boolean;
}

export interface PomodoroAnalytics {
  todayMinutes: number;
  todaySessions: number;
  weekMinutes: number;
  averageMinutes: number;
  categories: FocusCategory[];
  categoriesByDay: Record<string, FocusCategory[]>;
  days: FocusDay[];
}

/** 最近 N 个北京时间日中，最早一天的 UTC 起点。 */
export function pomodoroAnalyticsStart(now = Date.now(), dayCount = 7): number {
  const count = Math.max(1, Math.min(31, Math.round(dayCount) || 7));
  const oldestKey = bjDayKey(now - (count - 1) * 86400000);
  return Date.parse(`${oldestKey}T00:00:00+08:00`);
}

function safeMinutes(value: unknown): number {
  const minutes = Math.round(Number(value));
  return Number.isFinite(minutes) ? Math.max(0, Math.min(24 * 60, minutes)) : 0;
}

function categoryLabel(value: unknown): string {
  return String(value || '').trim().replace(/\s+/g, ' ').slice(0, 40) || '未分类';
}

function dayLabel(dayKey: string): string {
  const shifted = bjShift(Date.parse(`${dayKey}T00:00:00Z`) - 8 * 3600000);
  return `${shifted.getUTCMonth() + 1}/${shifted.getUTCDate()}`;
}

/**
 * 用现有 pomodoro_records 做诚实统计：旧记录只有整分钟、标签和保存时间，故不伪造秒级或跨午夜拆分。
 * 新记录把 created_at 写成启动时刻；旧记录继续按已有 created_at 归日。
 */
export function buildPomodoroAnalytics(records: FocusRecordLike[], now = Date.now(), dayCount = 7): PomodoroAnalytics {
  const count = Math.max(1, Math.min(31, Math.round(dayCount) || 7));
  const todayKey = bjDayKey(now);
  const keys = Array.from({ length: count }, (_, index) => bjDayKey(now - (count - 1 - index) * 86400000));
  const keySet = new Set(keys);
  const dayMap = new Map(keys.map((key) => [key, { minutes: 0, sessions: 0 }]));
  const categoryMaps = new Map(keys.map((key) => [key, new Map<string, { minutes: number; sessions: number }>()]));

  for (const record of records || []) {
    const timestamp = Date.parse(String(record.created_at || ''));
    const minutes = safeMinutes(record.duration_min);
    if (!Number.isFinite(timestamp) || minutes <= 0) continue;
    const key = bjDayKey(timestamp);
    if (keySet.has(key)) {
      const day = dayMap.get(key)!;
      day.minutes += minutes;
      day.sessions += 1;
      const label = categoryLabel(record.task_label);
      const categoryMap = categoryMaps.get(key)!;
      const category = categoryMap.get(label) || { minutes: 0, sessions: 0 };
      category.minutes += minutes;
      category.sessions += 1;
      categoryMap.set(label, category);
    }
  }

  const today = dayMap.get(todayKey) || { minutes: 0, sessions: 0 };
  const categoriesByDay = Object.fromEntries(keys.map((key) => {
    const dayTotal = dayMap.get(key)?.minutes || 0;
    const sorted = [...(categoryMaps.get(key)?.entries() || [])]
      .map(([label, value]) => ({ label, ...value }))
      .sort((a, b) => b.minutes - a.minutes || a.label.localeCompare(b.label, 'zh-CN'));
    const visible = sorted.slice(0, 5);
    if (sorted.length > 5) {
      visible.push(sorted.slice(5).reduce((sum, item) => ({
        label: '其他', minutes: sum.minutes + item.minutes, sessions: sum.sessions + item.sessions,
      }), { label: '其他', minutes: 0, sessions: 0 }));
    }
    return [key, visible.map((item) => ({
      ...item,
      share: dayTotal > 0 ? item.minutes / dayTotal : 0,
    }))];
  }));
  const categories = categoriesByDay[todayKey] || [];
  const days = keys.map((key) => {
    const value = dayMap.get(key)!;
    return { key, label: dayLabel(key), minutes: value.minutes, sessions: value.sessions, isToday: key === todayKey };
  });
  const weekMinutes = days.reduce((sum, day) => sum + day.minutes, 0);
  const activeDays = days.filter((day) => day.minutes > 0).length;
  return {
    todayMinutes: today.minutes,
    todaySessions: today.sessions,
    weekMinutes,
    averageMinutes: activeDays ? Math.round(weekMinutes / activeDays) : 0,
    categories,
    categoriesByDay,
    days,
  };
}
