import { useEffect, useMemo, useState } from 'react';
import { Check, Plus, Utensils, CalendarCheck2, X } from 'lucide-react';
import { bjDayKey } from '../utils/bjTime';
import {
  DAILY_CHECKIN_EVENT,
  MEAL_SLOTS,
  addCustomHabit,
  buildSevenDayCheckinMatrix,
  normalizeDailyCheckinLedger,
  readDailyCheckinLedger,
  removeCustomHabit,
  saveDailyCheckinLedger,
  toggleHabitCheckin,
  updateMealCheckin,
  type DailyCheckinLedger,
  type MealSlotKey,
} from '../utils/dailyCheckin';
import { noteFreshExperience } from '../utils/freshExperience';
import { touchPlannerContext } from '../utils/plannerSharing';

export function DailyMealHabitMatrix({ aiId, roleName = 'TA', compact = false }: { aiId: string; roleName?: string; compact?: boolean }) {
  const [ledger, setLedger] = useState<DailyCheckinLedger>(() => readDailyCheckinLedger());
  const [selectedDay, setSelectedDay] = useState<string>(() => bjDayKey());
  const [newHabitTitle, setNewHabitTitle] = useState('');
  const [newHabitTime, setNewHabitTime] = useState('');
  const [showAddHabit, setShowAddHabit] = useState(false);

  useEffect(() => {
    // 首次进入自动初始化，确保即使今天完全没打卡，角色也能在聊天动态尾里看见「尚未打卡」状态
    const current = readDailyCheckinLedger();
    if (!current.initialized) {
      const seeded = saveDailyCheckinLedger({ ...current, initialized: true });
      setLedger(seeded);
      touchPlannerContext();
    }
    const onSync = (ev: Event) => {
      const detail = (ev as CustomEvent<DailyCheckinLedger>).detail;
      setLedger(detail ? normalizeDailyCheckinLedger(detail) : readDailyCheckinLedger());
    };
    window.addEventListener(DAILY_CHECKIN_EVENT, onSync);
    // 尝试拉取云端 KV 最新副本合并
    const k = (localStorage.getItem('peek-key') || '').trim();
    if (k) {
      fetch(`/api/app-kv?key=${encodeURIComponent(k)}&k=user-daily-checkin-v1`)
        .then((r) => r.json())
        .then((d) => {
          if (d?.value && Number(d.value.updatedAt) > readDailyCheckinLedger().updatedAt) {
            const remote = normalizeDailyCheckinLedger(d.value);
            localStorage.setItem('pgy-daily-checkin-ledger-v1', JSON.stringify(remote));
            setLedger(remote);
            touchPlannerContext();
          }
        })
        .catch(() => {});
    }
    return () => window.removeEventListener(DAILY_CHECKIN_EVENT, onSync);
  }, []);

  const matrix = useMemo(() => buildSevenDayCheckinMatrix(ledger), [ledger]);
  const dayRec = ledger.days[selectedDay] || { meals: {}, completedHabitIds: [] };
  const isToday = selectedDay === bjDayKey();

  const commit = (next: DailyCheckinLedger, freshNote?: string) => {
    const saved = saveDailyCheckinLedger(next);
    setLedger(saved);
    touchPlannerContext();
    if (freshNote && aiId && isToday) {
      noteFreshExperience(aiId, freshNote);
    }
  };

  const handleMealMenuBlur = (slot: MealSlotKey, label: string, menu: string) => {
    const trimmed = menu.trim();
    const prev = dayRec.meals?.[slot]?.menu || '';
    if (trimmed === prev) return;
    const next = updateMealCheckin(ledger, selectedDay, slot, { menu: trimmed, checked: trimmed ? true : dayRec.meals?.[slot]?.checked });
    commit(next, trimmed ? `今天${label}吃了「${trimmed}」并打上了卡` : undefined);
  };

  const handleMealToggle = (slot: MealSlotKey, label: string) => {
    const cur = dayRec.meals?.[slot];
    const nextChecked = !cur?.checked;
    const next = updateMealCheckin(ledger, selectedDay, slot, { checked: nextChecked, skipped: false });
    const dish = cur?.menu?.trim();
    commit(next, nextChecked ? `刚完成了今日${label}打卡${dish ? `（吃了${dish}）` : ''}` : undefined);
  };

  const handleMealSkip = (slot: MealSlotKey, label: string) => {
    const cur = dayRec.meals?.[slot];
    const nextSkipped = !cur?.skipped;
    const next = updateMealCheckin(ledger, selectedDay, slot, { checked: false, skipped: nextSkipped });
    commit(next, nextSkipped ? `今天${label}标记了没吃` : undefined);
  };

  const handleHabitToggle = (habitId: string, title: string) => {
    const { next, checked } = toggleHabitCheckin(ledger, selectedDay, habitId);
    commit(next, checked ? `刚打完今日计划卡：「${title}」` : undefined);
  };

  const handleCreateHabit = () => {
    if (!newHabitTitle.trim()) return;
    const next = addCustomHabit(ledger, newHabitTitle, newHabitTime || undefined);
    commit(next);
    setNewHabitTitle('');
    setNewHabitTime('');
    setShowAddHabit(false);
  };

  return (
    <section className="space-y-4 pt-1" aria-label="每日三餐与自定义任务打卡表">
      {/* 标题行与角色知情说明（左侧细色条 + 0.5px 发丝底线，零卡片套卡片） */}
      <div className="flex items-baseline justify-between gap-2 border-b border-brown-light/15 dark:border-white/10 pb-2">
        <div className="flex items-center gap-2 min-w-0">
          <CalendarCheck2 size={14} className="text-accent shrink-0" strokeWidth={1.5} />
          <span className="font-serif text-[14px] text-brown dark:text-cream font-medium truncate">我的每日打卡与三餐记录表</span>
          <span className="text-[10px] text-brown-light/45 shrink-0">打没打卡 {roleName} 都知道</span>
        </div>
        <div className="text-[11px] font-mono tabular-nums text-accent shrink-0">
          今日 {matrix.todayDone}/{matrix.todayTotal}{matrix.streakDays > 1 ? ` · 连续${matrix.streakDays}天` : ''}
        </div>
      </div>

      {/* 近 7 日日期游标切日尺 */}
      <div className="grid grid-cols-7 gap-1 border-b border-brown-light/12 dark:border-white/10 pb-2">
        {matrix.columns.map((col) => {
          const active = col.dayKey === selectedDay;
          const dayCount = col.mealsDone + col.habitDoneIds.size;
          return (
            <button
              key={col.dayKey}
              type="button"
              onClick={() => setSelectedDay(col.dayKey)}
              className={`flex flex-col items-center py-1.5 text-center transition-colors border-b-2 ${active ? 'border-accent text-brown dark:text-cream' : 'border-transparent text-brown-light/45 hover:text-brown-light/75'}`}
            >
              <span className="text-[9px] tracking-wider">周{col.weekLabel}</span>
              <span className="text-[11px] font-mono tabular-nums mt-0.5">{col.isToday ? '今天' : col.shortDate}</span>
              <span className={`mt-1 text-[9px] font-mono ${dayCount > 0 ? 'text-mint' : 'opacity-30'}`}>{dayCount > 0 ? `✦${dayCount}` : '·'}</span>
            </button>
          );
        })}
      </div>

      {/* 一、早 / 中 / 晚餐吃了什么与打卡状态 */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[10.5px] text-brown-light/50 tracking-wider">
          <span className="flex items-center gap-1.5"><Utensils size={11} className="text-accent/70" /> 三餐饮食记录（{isToday ? '今天' : selectedDay.slice(5)}）</span>
          <span>填内容自动打卡 · 过点未打 {roleName} 会留意</span>
        </div>
        <div className="divide-y divide-brown-light/12 dark:divide-white/8">
          {MEAL_SLOTS.map((slot) => {
            const entry = dayRec.meals?.[slot.key];
            const checked = !!entry?.checked;
            const skipped = !!entry?.skipped;
            return (
              <div key={`${selectedDay}-${slot.key}`} className="flex items-center gap-2.5 py-2">
                <button
                  type="button"
                  onClick={() => handleMealToggle(slot.key, slot.label)}
                  title={checked ? '取消打卡' : '标记已吃'}
                  className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition ${checked ? 'bg-mint border-mint text-white' : skipped ? 'border-rose-warm/60 text-rose-warm/70' : 'border-brown-light/35 hover:border-accent'}`}
                >
                  {checked ? <Check size={11} /> : skipped ? <span className="text-[9px]">—</span> : null}
                </button>
                <span className="w-14 shrink-0 text-[12.5px] font-serif text-brown dark:text-cream">{slot.label}</span>
                <input
                  key={`${selectedDay}-${slot.key}-${entry?.updatedAt || 0}`}
                  defaultValue={entry?.menu || ''}
                  onBlur={(e) => handleMealMenuBlur(slot.key, slot.label, e.currentTarget.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur(); }}
                  placeholder={slot.placeholder}
                  className="flex-1 min-w-0 bg-transparent border-0 border-b border-transparent focus:border-accent/45 py-0.5 text-[12.5px] font-serif text-brown dark:text-cream placeholder:text-brown-light/30 outline-none"
                />
                {slot.key !== 'snack' && (
                  <button
                    type="button"
                    onClick={() => handleMealSkip(slot.key, slot.label)}
                    className={`text-[10px] px-1.5 py-0.5 shrink-0 transition ${skipped ? 'text-rose-warm border-b border-rose-warm/60' : 'text-brown-light/35 hover:text-brown-light/65'}`}
                  >
                    {skipped ? '没吃' : '略过'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 二、自定义每日任务打卡矩阵表（含近7天横向打卡圆点对照） */}
      <div className="space-y-2 pt-1">
        <div className="flex items-center justify-between">
          <span className="text-[10.5px] text-brown-light/50 tracking-wider">自定义每日任务与 7 日打卡表</span>
          <button
            type="button"
            onClick={() => setShowAddHabit((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] text-accent border-b border-accent/40 pb-0.5 active:opacity-75"
          >
            <Plus size={12} /> 自定义任务
          </button>
        </div>

        {showAddHabit && (
          <div className="flex items-center gap-2 py-2 border-b border-accent/25">
            <input
              type="time"
              value={newHabitTime}
              onChange={(e) => setNewHabitTime(e.target.value)}
              aria-label="目标打卡时间"
              className="w-[4.8rem] shrink-0 bg-transparent border-b border-brown-light/25 py-1 text-[12px] font-mono text-brown dark:text-cream outline-none"
            />
            <input
              value={newHabitTitle}
              onChange={(e) => setNewHabitTitle(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleCreateHabit(); }}
              placeholder="输入每天要打卡的任务（如：吃维生素 / 背单词）…"
              className="flex-1 min-w-0 bg-transparent border-b border-brown-light/25 py-1 text-[12.5px] font-serif text-brown dark:text-cream placeholder:text-brown-light/35 outline-none"
            />
            <button
              type="button"
              onClick={handleCreateHabit}
              disabled={!newHabitTitle.trim()}
              className="px-2.5 py-1 text-[11px] text-accent border-b border-accent disabled:opacity-35 shrink-0"
            >
              添加
            </button>
          </div>
        )}

        <div className="divide-y divide-brown-light/12 dark:divide-white/8">
          {ledger.habits.filter((h) => h.enabled).map((habit) => {
            const doneSelected = dayRec.completedHabitIds.includes(habit.id);
            return (
              <div key={habit.id} className="py-2 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => handleHabitToggle(habit.id, habit.title)}
                  className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition ${doneSelected ? 'bg-mint border-mint text-white' : 'border-brown-light/35 hover:border-accent'}`}
                >
                  {doneSelected && <Check size={11} />}
                </button>
                <div className="flex-1 min-w-0">
                  <div className={`text-[13px] font-serif truncate ${doneSelected ? 'line-through text-brown-light/45' : 'text-brown dark:text-cream'}`}>
                    {habit.title}
                  </div>
                  {habit.dueTime && <div className="text-[9.5px] font-mono text-brown-light/40">目标时间 {habit.dueTime}</div>}
                </div>
                {!compact && (
                  <div className="flex items-center gap-1 shrink-0" title="近7天完成轨迹">
                    {matrix.columns.map((c) => {
                      const hit = c.habitDoneIds.has(habit.id);
                      return (
                        <span
                          key={c.dayKey}
                          className={`w-2 h-2 rounded-full ${hit ? 'bg-mint' : c.isToday ? 'border border-accent/50' : 'bg-brown-light/15 dark:bg-white/10'}`}
                        />
                      );
                    })}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => commit(removeCustomHabit(ledger, habit.id))}
                  title="删除此打卡项"
                  className="p-1 text-brown-light/25 hover:text-rose-warm shrink-0"
                >
                  <X size={12} />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
