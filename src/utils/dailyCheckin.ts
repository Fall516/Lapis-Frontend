// 每日自定义任务打卡与早中晚餐记录矩阵（零模型开销：写入 L4 动态近况，打没打卡角色都自然知晓）
import { bjDayKey, bjShift } from './bjTime.ts';

export const DAILY_CHECKIN_KEY = 'pgy-daily-checkin-ledger-v1';
export const DAILY_CHECKIN_EVENT = 'pgy:daily-checkin-changed';

export type MealSlotKey = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export interface MealEntry {
  menu: string;
  checked: boolean;
  skipped?: boolean;
  updatedAt: number;
}

export interface CustomDailyHabit {
  id: string;
  title: string;
  dueTime?: string; // HH:MM（北京时）
  enabled: boolean;
}

export interface DayCheckinRecord {
  meals: Partial<Record<MealSlotKey, MealEntry>>;
  completedHabitIds: string[];
}

export interface DailyCheckinLedger {
  v: 1;
  initialized: boolean;
  updatedAt: number;
  habits: CustomDailyHabit[];
  days: Record<string, DayCheckinRecord>;
}

export const MEAL_SLOTS: ReadonlyArray<{ key: MealSlotKey; label: string; deadlineHm: number; placeholder: string }> = [
  { key: 'breakfast', label: '早餐', deadlineHm: 1030, placeholder: '今天早上吃了什么…（如：热豆浆 + 鸡蛋三明治）' },
  { key: 'lunch', label: '午餐', deadlineHm: 1400, placeholder: '今天中午吃了什么…（如：番茄牛腩面）' },
  { key: 'dinner', label: '晚餐', deadlineHm: 2030, placeholder: '今天晚上吃了什么…（如：清炒时蔬 + 煎三文鱼）' },
  { key: 'snack', label: '加餐·饮水', deadlineHm: 2359, placeholder: '下午茶 / 水果 / 喝水杯数（选填）' },
];

export function defaultDailyHabits(): CustomDailyHabit[] {
  return [
    { id: 'habit-water', title: '早起喝一杯温水', dueTime: '09:30', enabled: true },
    { id: 'habit-move', title: '起身活动 / 运动拉伸', dueTime: '18:30', enabled: true },
    { id: 'habit-sleep', title: '按时洗漱早点休息', dueTime: '23:30', enabled: true },
  ];
}

export function emptyDailyCheckinLedger(): DailyCheckinLedger {
  return {
    v: 1,
    initialized: false,
    updatedAt: 0,
    habits: defaultDailyHabits(),
    days: {},
  };
}

export function normalizeDailyCheckinLedger(raw: unknown): DailyCheckinLedger {
  if (!raw || typeof raw !== 'object') return emptyDailyCheckinLedger();
  const obj = raw as Record<string, any>;
  const habitsRaw = Array.isArray(obj.habits) ? obj.habits : defaultDailyHabits();
  const habits: CustomDailyHabit[] = habitsRaw
    .filter((h: any) => h && typeof h.id === 'string' && typeof h.title === 'string' && h.title.trim())
    .map((h: any) => ({
      id: String(h.id).slice(0, 64),
      title: String(h.title).trim().slice(0, 60),
      dueTime: typeof h.dueTime === 'string' && /^\d{2}:\d{2}$/.test(h.dueTime) ? h.dueTime : undefined,
      enabled: h.enabled !== false,
    }));
  const days: Record<string, DayCheckinRecord> = {};
  if (obj.days && typeof obj.days === 'object') {
    for (const [dayKey, rec] of Object.entries(obj.days as Record<string, any>)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey) || !rec || typeof rec !== 'object') continue;
      const meals: Partial<Record<MealSlotKey, MealEntry>> = {};
      if (rec.meals && typeof rec.meals === 'object') {
        for (const slot of MEAL_SLOTS) {
          const m = rec.meals[slot.key];
          if (m && typeof m === 'object') {
            meals[slot.key] = {
              menu: String(m.menu || '').trim().slice(0, 120),
              checked: m.checked === true,
              skipped: m.skipped === true,
              updatedAt: Number(m.updatedAt) || 0,
            };
          }
        }
      }
      const completedHabitIds: string[] = Array.isArray(rec.completedHabitIds)
        ? Array.from(new Set((rec.completedHabitIds as unknown[]).filter((id): id is string => typeof id === 'string').map((id) => id.slice(0, 64))))
        : [];
      days[dayKey] = { meals, completedHabitIds };
    }
  }
  return {
    v: 1,
    initialized: obj.initialized === true || Number(obj.updatedAt) > 0,
    updatedAt: Number(obj.updatedAt) || 0,
    habits,
    days,
  };
}

export function readDailyCheckinLedger(): DailyCheckinLedger {
  if (typeof localStorage === 'undefined') return emptyDailyCheckinLedger();
  try {
    const parsed = JSON.parse(localStorage.getItem(DAILY_CHECKIN_KEY) || 'null');
    return normalizeDailyCheckinLedger(parsed);
  } catch {
    return emptyDailyCheckinLedger();
  }
}

function pruneOldDays(days: Record<string, DayCheckinRecord>, keepDays = 30, nowMs = Date.now()): Record<string, DayCheckinRecord> {
  const cutoff = bjDayKey(nowMs - keepDays * 86_400_000);
  const out: Record<string, DayCheckinRecord> = {};
  for (const [k, v] of Object.entries(days)) {
    if (k >= cutoff) out[k] = v;
  }
  return out;
}

export function saveDailyCheckinLedger(next: DailyCheckinLedger, nowMs = Date.now()): DailyCheckinLedger {
  const clean: DailyCheckinLedger = {
    ...normalizeDailyCheckinLedger(next),
    initialized: true,
    updatedAt: nowMs,
    days: pruneOldDays(next.days || {}, 35, nowMs),
  };
  if (typeof localStorage !== 'undefined') {
    try { localStorage.setItem(DAILY_CHECKIN_KEY, JSON.stringify(clean)); } catch { /* ignore quota */ }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DAILY_CHECKIN_EVENT, { detail: clean }));
    // Best-effort cloud KV mirror when peek-key is configured
    try {
      const k = (localStorage.getItem('peek-key') || '').trim();
      if (k && typeof fetch === 'function') {
        void fetch(`/api/app-kv?key=${encodeURIComponent(k)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ k: 'user-daily-checkin-v1', value: clean }),
        }).catch(() => {});
      }
    } catch { /* ignore */ }
  }
  return clean;
}

export function updateMealCheckin(
  ledger: DailyCheckinLedger,
  dayKey: string,
  slot: MealSlotKey,
  patch: Partial<MealEntry>,
  nowMs = Date.now(),
): DailyCheckinLedger {
  const day = ledger.days[dayKey] || { meals: {}, completedHabitIds: [] };
  const prev = day.meals[slot] || { menu: '', checked: false, skipped: false, updatedAt: 0 };
  const nextMenu = patch.menu !== undefined ? String(patch.menu).slice(0, 120) : prev.menu;
  const nextChecked = patch.checked !== undefined ? patch.checked : (patch.menu !== undefined && nextMenu.trim() ? true : prev.checked);
  const nextSkipped = patch.skipped !== undefined ? patch.skipped : (nextChecked ? false : prev.skipped);
  return {
    ...ledger,
    initialized: true,
    updatedAt: nowMs,
    days: {
      ...ledger.days,
      [dayKey]: {
        ...day,
        meals: {
          ...day.meals,
          [slot]: { menu: nextMenu, checked: nextChecked, skipped: nextSkipped, updatedAt: nowMs },
        },
      },
    },
  };
}

export function toggleHabitCheckin(
  ledger: DailyCheckinLedger,
  dayKey: string,
  habitId: string,
  nowMs = Date.now(),
): { next: DailyCheckinLedger; checked: boolean } {
  const day = ledger.days[dayKey] || { meals: {}, completedHabitIds: [] };
  const has = day.completedHabitIds.includes(habitId);
  const completedHabitIds = has
    ? day.completedHabitIds.filter((id) => id !== habitId)
    : [...day.completedHabitIds, habitId];
  return {
    checked: !has,
    next: {
      ...ledger,
      initialized: true,
      updatedAt: nowMs,
      days: {
        ...ledger.days,
        [dayKey]: { ...day, completedHabitIds },
      },
    },
  };
}

export function addCustomHabit(ledger: DailyCheckinLedger, title: string, dueTime?: string, nowMs = Date.now()): DailyCheckinLedger {
  const cleanTitle = String(title || '').trim().slice(0, 60);
  if (!cleanTitle) return ledger;
  const cleanTime = dueTime && /^\d{2}:\d{2}$/.test(dueTime) ? dueTime : undefined;
  const id = 'h-' + nowMs.toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  return {
    ...ledger,
    initialized: true,
    updatedAt: nowMs,
    habits: [...ledger.habits, { id, title: cleanTitle, dueTime: cleanTime, enabled: true }],
  };
}

export function removeCustomHabit(ledger: DailyCheckinLedger, habitId: string, nowMs = Date.now()): DailyCheckinLedger {
  return {
    ...ledger,
    initialized: true,
    updatedAt: nowMs,
    habits: ledger.habits.filter((h) => h.id !== habitId),
  };
}

const WEEK_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

export interface SevenDayColumn {
  dayKey: string;
  shortDate: string;
  weekLabel: string;
  isToday: boolean;
  mealsDone: number;
  habitDoneIds: Set<string>;
}

export function buildSevenDayCheckinMatrix(ledger: DailyCheckinLedger, nowMs = Date.now()): {
  columns: SevenDayColumn[];
  todayDone: number;
  todayTotal: number;
  streakDays: number;
} {
  const todayKey = bjDayKey(nowMs);
  const activeHabits = ledger.habits.filter((h) => h.enabled);
  const columns: SevenDayColumn[] = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const ms = nowMs - offset * 86_400_000;
    const key = bjDayKey(ms);
    const shifted = bjShift(ms);
    const rec = ledger.days[key];
    const mealsDone = (['breakfast', 'lunch', 'dinner'] as const).filter((slot) => rec?.meals?.[slot]?.checked).length;
    columns.push({
      dayKey: key,
      shortDate: `${shifted.getUTCMonth() + 1}/${shifted.getUTCDate()}`,
      weekLabel: WEEK_LABELS[shifted.getUTCDay()],
      isToday: key === todayKey,
      mealsDone,
      habitDoneIds: new Set(rec?.completedHabitIds || []),
    });
  }
  const todayCol = columns[columns.length - 1];
  const todayDone = todayCol.mealsDone + activeHabits.filter((h) => todayCol.habitDoneIds.has(h.id)).length;
  const todayTotal = 3 + activeHabits.length;

  let streakDays = 0;
  for (let offset = 0; offset < 30; offset += 1) {
    const key = bjDayKey(nowMs - offset * 86_400_000);
    const rec = ledger.days[key];
    const anyDone = rec && (
      (['breakfast', 'lunch', 'dinner'] as const).some((s) => rec.meals?.[s]?.checked) ||
      (rec.completedHabitIds && rec.completedHabitIds.length > 0)
    );
    if (anyDone) streakDays += 1;
    else if (offset > 0) break;
  }
  return { columns, todayDone, todayTotal, streakDays };
}

/**
 * 构建注入角色 L4 动态上下文的打卡与三餐感知行：
 * 不仅告诉角色「今天已打的卡和早中晚餐吃了什么」，也如实告诉角色「到当前钟点还没打的卡/没记的餐」，零额外模型消耗。
 */
export function buildDailyCheckinContextLine(ledger: DailyCheckinLedger, nowMs = Date.now()): string {
  if (!ledger || !ledger.initialized) return '';
  const todayKey = bjDayKey(nowMs);
  const shifted = bjShift(nowMs);
  const curHm = shifted.getUTCHours() * 100 + shifted.getUTCMinutes();
  const timeStr = `${String(shifted.getUTCHours()).padStart(2, '0')}:${String(shifted.getUTCMinutes()).padStart(2, '0')}`;
  const rec = ledger.days[todayKey] || { meals: {}, completedHabitIds: [] };

  const eatenMeals: string[] = [];
  const missedMeals: string[] = [];
  for (const slot of MEAL_SLOTS) {
    const m = rec.meals?.[slot.key];
    if (m?.checked) {
      eatenMeals.push(`${slot.label}${m.menu.trim() ? `「${m.menu.trim()}」` : '（已打卡）'}`);
    } else if (m?.skipped) {
      missedMeals.push(`${slot.label}（ta标了今天没吃）`);
    } else if (slot.key !== 'snack' && curHm >= slot.deadlineHm) {
      missedMeals.push(`${slot.label}（已过饭点尚未打卡）`);
    }
  }

  const activeHabits = ledger.habits.filter((h) => h.enabled);
  const doneHabits: string[] = [];
  const overdueHabits: string[] = [];
  const pendingHabits: string[] = [];
  for (const h of activeHabits) {
    if (rec.completedHabitIds.includes(h.id)) {
      doneHabits.push(h.title);
    } else if (h.dueTime) {
      const [hh, mm] = h.dueTime.split(':').map(Number);
      const dueHm = (hh || 0) * 100 + (mm || 0);
      if (curHm >= dueHm) overdueHabits.push(`${h.title}(原定${h.dueTime})`);
      else pendingHabits.push(`${h.title}(${h.dueTime})`);
    } else {
      pendingHabits.push(h.title);
    }
  }

  const lines: string[] = [];
  if (eatenMeals.length) lines.push(`今日三餐已打卡：${eatenMeals.join('、')}`);
  if (missedMeals.length) lines.push(`三餐未打卡提醒：${missedMeals.join('、')}`);
  if (doneHabits.length) lines.push(`今日已完成打卡：${doneHabits.join('、')}`);
  if (overdueHabits.length) lines.push(`已过点尚未打卡：${overdueHabits.join('、')}`);
  else if (pendingHabits.length) lines.push(`今日待打卡：${pendingHabits.slice(0, 5).join('、')}`);

  if (!lines.length) return '';
  return `【今日打卡与三餐表（北京 ${timeStr}）】\n${lines.join('\n')}`;
}
