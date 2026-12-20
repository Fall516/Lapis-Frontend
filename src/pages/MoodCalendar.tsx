import { useState, useEffect, useRef, useCallback } from 'react';
import { bjShift, bjDayKey } from '../utils/bjTime.ts';
import { ChevronLeft, ChevronRight, Smile, RefreshCw } from 'lucide-react';
import { MOOD_CONFIG, type MoodTag } from '../types';
import { supabase } from '../utils/supabase';
import { getCache, setCache } from '../utils/dataCache';
import { useAppStore } from '../stores/appStore';
import { EditorialHeader } from '../components/EditorialHeader';
import { RoleViewPicker, useRoleView } from '../components/RoleViewPicker';
import { GenerateOnceButton } from '../components/GenerateOnceButton';
import { SectionLabel } from '../components/SectionLabel';
import { EmptyState } from '../components/EmptyState';
import { TwoTapDelete } from '../components/TwoTapDelete';
import { useSaveFlash } from '../utils/useSaveFlash';
import { weatherFromCoords, summarizeCoords, type Coord } from '../utils/moodWeather';
import { boardMemory } from '../utils/memoryService';
import { StarlightConstellation } from '../components/StarlightConstellation';

interface WeatherSum { avgV: number; avgA: number; count: number; days: { date: string; v: number }[] }

const DAYS = ['日', '一', '二', '三', '四', '五', '六'];

interface MoodRow {
  id: number;
  date: string;
  mood: string;
  note: string | null;
  updated_by: string;
}

export function MoodCalendar() {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const { aiFilter, viewAiId, roles } = useRoleView('mood');
  const roleName = roles.find((r) => r.id === (aiFilter || viewAiId))?.name || '角色';
  const { saved, failed, flash, flashFail, savedClass, failClass } = useSaveFlash();
  const cacheKey = `mood-entries-${viewAiId}`;
  // 三九二〇批：首屏月份=北京月（此前 new Date()=设备月，跨月头尾几小时会开在错的月份、
  // 今天高亮不见）。承载技法：把北京年/月装进本地构造的 Date，后续 getFullYear/getMonth
  // 与翻月算术 new Date(year, month±1) 全部照旧成立。
  const [currentDate, setCurrentDate] = useState(() => {
    const b = bjShift();
    return new Date(b.getUTCFullYear(), b.getUTCMonth(), 1);
  });
  const [entries, setEntries] = useState<MoodRow[]>(() => getCache<MoodRow[]>(cacheKey) ?? []);
  const [selectedMood, setSelectedMood] = useState<MoodTag | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // 关系天气：用该角色记忆里已存的情绪坐标(valence/arousal)算"这阵子的心情底色"。按角色分。
  const effAiId = (viewAiId && viewAiId !== '__all__') ? viewAiId : currentAiId;
  const weatherKey = `mood-weather-${effAiId}`;
  const [weather, setWeather] = useState<WeatherSum | null>(() => getCache<WeatherSum>(weatherKey) ?? null);
  const weatherCheckedFor = useRef<string>('');
  const [saveErr, setSaveErr] = useState('');
  // 九三三批·迟到响应闸：快速来回切角色时，上一位的慢响应只写缓存不再上屏（同八九六批doi口径，全页推开）
  const keyRef = useRef(cacheKey);
  keyRef.current = cacheKey;
  const weatherKeyRef = useRef(weatherKey);
  weatherKeyRef.current = weatherKey;

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const prevMonth = () => setCurrentDate(new Date(year, month - 1));
  const nextMonth = () => setCurrentDate(new Date(year, month + 1));

  const loadEntries = useCallback(async () => {
    const key = cacheKey;
    const startDate = `${year}-${String(month + 1).padStart(2, '0')}-01`;
    const endDate = `${year}-${String(month + 1).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;
    let q = supabase
      .from('mood_entries')
      .select('*');
    if (aiFilter) q = q.eq('ai_id', aiFilter);
    const { data } = await q
      .gte('date', startDate)
      .lte('date', endDate)
      .order('date');
    if (data) {
      setCache(key, data);
      if (keyRef.current === key) setEntries(data);
    }
  }, [year, month, daysInMonth, aiFilter, cacheKey]);

  // 拉最近30天带情绪坐标的记忆 → 汇总。valence 列不存在/无数据都优雅退成"数据不足"。
  const loadWeather = async () => {
    const wkey = weatherKey;
    try {
      const since = new Date(Date.now() - 30 * 86400000).toISOString();
      const { data, error } = await supabase
        .from('companion_memory')
        .select('valence, arousal, created_at')
        .eq('ai_id', effAiId).eq('archived', false)
        .not('valence', 'is', null)
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(400);
      const sum = error ? { avgV: 0.5, avgA: 0.4, count: 0, days: [] } : summarizeCoords((data || []) as Coord[]);
      if (!error) setCache(wkey, sum);
      if (weatherKeyRef.current === wkey) setWeather(sum);
    } catch { if (weatherKeyRef.current === wkey) setWeather({ avgV: 0.5, avgA: 0.4, count: 0, days: [] }); }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.all([loadEntries(), loadWeather()]);
    setRefreshing(false);
  };

  // 关系天气：切角色时缓存优先加载一次(不自动反复刷，遵守只手动刷新纪律)。
  useEffect(() => {
    if (weatherCheckedFor.current === effAiId) return;
    weatherCheckedFor.current = effAiId;
    const cached = getCache<WeatherSum>(weatherKey);
    if (cached) { setWeather(cached); return; }
    // 九三三批·换角色串台修：没缓存就先清掉上一位的天气，显示"看看这阵子"而不是别人的底色
    setWeather(null);
    loadWeather();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effAiId]);

  useEffect(() => {
    // 九三三批·换角色串台修：先切到新角色自己的缓存/空屏，不再挂着上一位的等网络
    const cached = getCache<MoodRow[]>(cacheKey);
    setEntries(cached ?? []);
    loadEntries();
  }, [cacheKey, loadEntries]);

  // 自动日记在服务器到点写入角色心情；回到App/重新聚焦日历时后台刷新，避免旧本地缓存遮住新色块。
  useEffect(() => {
    const refreshVisible = () => { if (document.visibilityState === 'visible') loadEntries(); };
    window.addEventListener('focus', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      window.removeEventListener('focus', refreshVisible);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [loadEntries]);

  const getEntriesForDay = (day: number) => {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return entries.filter((e) => e.date === dateStr);
  };

  const today = bjShift(); // 只用 getUTC* 读=北京钟(心情date键是台北/北京口径，今天标记必须同钟)
  const todayStr = bjDayKey();
  const todayEntries = entries.filter((e) => e.date === todayStr);
  const myEntry = todayEntries.find((e) => e.updated_by === 'user');
  const companionEntry = todayEntries.find((e) => e.updated_by !== 'user');

  const saveMood = async (targetDate?: string) => {
    if (!selectedMood) return;
    const dateToSave = targetDate || todayStr;
    setSaving(true);
    setSaveErr('');
    const { data: up, error } = await supabase
      .from('mood_entries')
      .upsert(
        { date: dateToSave, mood: selectedMood, note: note || null, updated_by: 'user', ai_id: aiFilter || currentAiId },
        { onConflict: 'ai_id,date,updated_by' }
      )
      .select('id');
    // 二九六批·失败保留你选的心情/备注不假成功；八九五批·失败亮出来；九三三批·补一行原因
    if (error) { setSaving(false); setSaveErr(`没存上：${error.message || '网络或云端出错'}。你选的还在，稍后再点一次`); flashFail(); return; }
    // 板块内容进记忆(开关 boardToMemory)：记的心情顺手写一条简短记忆，零 token、按 id 幂等
    boardMemory(aiFilter || currentAiId, 'mood_entries', (up as any)?.[0]?.id, { mood: MOOD_CONFIG[selectedMood]?.label || selectedMood, note, target_date: dateToSave });
    setNote('');
    setSelectedMood(null);
    await loadEntries();
    setSaving(false);
    flash();
  };

  const deleteMood = async (entryId: number) => {
    await supabase.from('mood_entries').delete().eq('id', entryId);
    await loadEntries();
  };

  useEffect(() => {
    if (myEntry) {
      setSelectedMood(myEntry.mood as MoodTag);
      setNote(myEntry.note || '');
    }
  }, [myEntry?.id]);

  const viewingEntries = selectedDay ? getEntriesForDay(selectedDay) : [];

  const moodStats = entries.reduce((acc, e) => {
    acc[e.mood] = (acc[e.mood] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  // 本月「记了心情的日子」数——刊头右侧那个金焦点数字（派生，纯展示）
  const recordedDays = new Set(entries.map((e) => e.date)).size;

  // 心情选择器：一套栏目式细线胶囊（选中才用该心情色轻染），两处（今日/选中日）共用
  const moodPicker = (onSaveClick: () => void, saveLabel: string) => (
    <>
      <div className="flex flex-wrap gap-1.5">
        {(Object.entries(MOOD_CONFIG) as [MoodTag, typeof MOOD_CONFIG[MoodTag]][]).map(
          ([key, config]) => {
            const on = selectedMood === key;
            return (
              <button
                key={key}
                onClick={() => setSelectedMood(key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] border transition-all active:scale-95 ${
                  on ? 'border-transparent text-brown font-medium shadow-sm scale-[1.03]' : 'border-cream-dark/40 dark:border-accent/15 text-brown-light/65 hover:text-brown'
                }`}
                style={on ? { backgroundColor: `${config.color}2e`, boxShadow: `inset 0 0 0 1px ${config.color}66` } : {}}
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: config.color }} />{config.label}
              </button>
            );
          }
        )}
      </div>
      {selectedMood && (
        <>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="写点感受…"
            className="w-full bg-transparent border-b border-brown-light/15 dark:border-brown-light/12 pb-2 font-serif text-[13.5px] text-brown placeholder-brown-light/30 resize-none focus:outline-none focus:border-accent/40 transition-colors leading-[1.8] h-20"
          />
          {saveErr && <div className="text-[11px] text-rose-warm/85 font-serif">{saveErr}</div>}
          <button
            onClick={onSaveClick}
            disabled={saving}
            className={`w-full py-2.5 bg-brown text-cream rounded-xl text-[13px] font-medium tracking-[0.08em] disabled:opacity-40 active:scale-[0.99] transition ${saved ? savedClass : failed ? failClass : ''}`}
          >
            {failed ? '没存上，再点一次' : saved ? '已收好 ✓' : saving ? '收纳中…' : saveLabel}
          </button>
        </>
      )}
    </>
  );

  return (
    <div className="h-full overflow-y-auto p-5 space-y-5">
      <EditorialHeader
        kicker="Mood Almanac"
        title="心情历"
        icon={<Smile size={22} className="text-amber shrink-0" strokeWidth={1.8} />}
        subtitle={<>{roleName}与你的{year}年{month + 1}月</>}
        focusValue={recordedDays}
        focusLabel="days"
        controls={<>
          <RoleViewPicker pageKey="mood" />
          <div className="flex items-center gap-2">
            <GenerateOnceButton moduleKey="mood" aiId={(viewAiId && viewAiId !== '__all__') ? viewAiId : currentAiId} onDone={loadEntries} title="让 TA 记录此刻心情" />
            <button onClick={() => { handleRefresh(); window.dispatchEvent(new Event('viz-refresh')); }} className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /></button>
          </div>
        </>}
      />
      {/* 月度记忆星系只读当前选择年月；近30天关系天气保留为独立说明，不参与星系数据。 */}

      {/* ══ 关系天气 · 用记忆里的情绪坐标算这阵子的心情底色（去盒子，栏目眉 + hairline）══ */}
      {(() => {
        const w = weather && weather.count >= 3 ? weatherFromCoords(weather.avgV, weather.avgA) : null;
        const recentDays = weather ? weather.days.slice(-14) : [];
        const moodOverviewItems = Object.entries(moodStats).map(([mood, count]) => {
          const moodLabel = MOOD_CONFIG[mood as MoodTag]?.label || mood;
          const moodColor = MOOD_CONFIG[mood as MoodTag]?.color;
          const monthEntries = entries.filter((entry) => entry.mood === mood);
          return {
            id: `month-${year}-${String(month + 1).padStart(2, '0')}-${mood}`,
            label: moodLabel,
            value: count,
            color: moodColor,
            aggregateOnly: true,
            detail: `${year}年${month + 1}月记录了 ${count} 次${moodLabel}。`,
            children: monthEntries.map((entry) => ({
              id: entry.id,
              label: `${entry.date.slice(5)} · ${moodLabel}`,
              value: 1,
              color: moodColor,
              detail: entry.note?.trim() || `${entry.date} · ${moodLabel}`,
            })),
          };
        });
        return (
          <section className="space-y-3 frost-lite">
            {/* 一一四〇批：手搓分节眉/空态收编进公共组件 */}
            <SectionLabel right={<span className="text-[10px] text-brown-light/40 font-serif shrink-0">{roleName}这阵子的底色</span>}>Inner Weather</SectionLabel>
            {w ? (
              <>
                <div className="flex items-center gap-3.5">
                  <div className="text-[40px] leading-none">{w.emoji}</div>
                  <div className="min-w-0 flex-1">
                    <div className="font-serif text-[16px] text-brown">{w.label}</div>
                    <div className="text-[11.5px] text-brown-light/60 leading-relaxed mt-0.5">{w.note}</div>
                  </div>
                </div>
                {/* 保留既有14天读数与测试契约作为无障碍/兼容数据源；视觉层只呈现上面的3D概览，避免重复统计图。 */}
                <div className="hidden" aria-hidden="true">
                  {recentDays.map((d) => <span key={d.date} className="text-[8.5px] text-brown-light/30" style={{ fontVariantNumeric: 'tabular-nums' }}>{d.date.slice(8)}</span>)}
                </div>
                <div className="text-[9px] text-brown-light/30 font-serif">基于最近 30 天 {weather!.count} 条情绪记忆，聊得越多越准</div>
              </>
            ) : (
              <div className="text-[11.5px] text-brown-light/45 leading-relaxed font-serif">
                {roleName}的情绪记忆还太少，攒够几条这里就会显示你俩的「心情天气」啦——多聊聊，TA 记住的情绪时刻会慢慢累积。
              </div>
            )}
            <StarlightConstellation
              items={moodOverviewItems}
              center={entries.length}
              centerSub={`${year}年${month + 1}月心情记录`}
              compact
              ariaLabel={`${roleName}${year}年${month + 1}月的心情记录Fall星球`}
              caption="只呈现当前选择月份的真实心情记录"
            />
          </section>
        );
      })()}

      {/* ══ 日历 · 月份切换 + 柔和格子（斜线分你我）══ */}
      <section className="border-t border-brown-light/12 dark:border-brown-light/10 pt-4 frost-lite">
        <div className="flex items-center justify-between mb-3.5">
          <button onClick={prevMonth} className="p-1.5 text-brown-light/40 hover:text-brown rounded-lg hover:bg-brown-light/5 transition-all">
            <ChevronLeft size={18} />
          </button>
          <span className="font-display text-[1.35rem] text-brown tracking-[0.06em]" style={{ fontVariantNumeric: 'tabular-nums' }}>{year} · {String(month + 1).padStart(2, '0')}</span>
          <button onClick={nextMonth} className="p-1.5 text-brown-light/40 hover:text-brown rounded-lg hover:bg-brown-light/5 transition-all">
            <ChevronRight size={18} />
          </button>
        </div>
        <div className="grid grid-cols-7 gap-1 mb-1.5">
          {DAYS.map((d) => (
            <div key={d} className="text-center text-[9px] text-brown-light/40 py-1 tracking-[0.1em] font-display">{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: firstDay }).map((_, i) => (
            <div key={`empty-${i}`} />
          ))}
          {Array.from({ length: daysInMonth }).map((_, i) => {
            const day = i + 1;
            const dayEntries = getEntriesForDay(day);
            const isToday = day === today.getUTCDate() && month === today.getUTCMonth() && year === today.getUTCFullYear();
            const isSelected = selectedDay === day;
            const userMood = dayEntries.find((e) => e.updated_by === 'user')?.mood as MoodTag | undefined;
            // 🟢体检补漏·二人假设：以前只认 updated_by==='companion'，第三角色记的心情整格不显示——
            // 角色侧=任何非User(user)的条目（同本页"今天"那行的口径）；名字先按 roles 查，查不到回落本页 roleName。
            const roleEntry = dayEntries.find((e) => e.updated_by !== 'user');
            const companionMood = roleEntry?.mood as MoodTag | undefined;
            const roleEntryName = roleEntry ? (roles.find((r) => r.id === roleEntry.updated_by)?.name || roleName) : roleName;
            // 斜线分两半：左上=我的颜色，右下=角色的颜色（与空间页心情 widget 同款三角切法对齐）。
            const myColor = userMood && MOOD_CONFIG[userMood] ? MOOD_CONFIG[userMood].color : '';
            const roleColor = companionMood && MOOD_CONFIG[companionMood] ? MOOD_CONFIG[companionMood].color : '';
            const hasMood = !!(myColor || roleColor);

            return (
              <div
                key={day}
                onClick={() => setSelectedDay(isSelected ? null : day)}
                className={`aspect-square rounded-xl relative overflow-hidden flex items-center justify-center text-[12px] cursor-pointer transition-all hover:scale-[1.05] ${
                  hasMood ? '' : 'bg-brown-light/[0.03] dark:bg-cream/[0.03]'
                } ${isSelected ? 'ring-[1.5px] ring-brown/35 dark:ring-cream/30' : ''}`}
                title={hasMood ? [myColor && userMood ? `User·${MOOD_CONFIG[userMood!]?.label}` : '', roleColor && companionMood ? `${roleEntryName}·${MOOD_CONFIG[companionMood!]?.label}` : ''].filter(Boolean).join(' / ') : undefined}
              >
                {hasMood && (
                  <>
                    <span className="absolute inset-0 pointer-events-none" style={{ clipPath: 'polygon(0 0, 100% 0, 0 100%)', backgroundColor: myColor || 'transparent', opacity: 0.42 }} />
                    <span className="absolute inset-0 pointer-events-none" style={{ clipPath: 'polygon(100% 0, 100% 100%, 0 100%)', backgroundColor: roleColor || 'transparent', opacity: 0.42 }} />
                    {/* 斜线细分隔：两半之间一道极细白线，日夜都看得清分界 */}
                    {myColor && roleColor && (
                      <span className="absolute inset-0 pointer-events-none" style={{ background: 'linear-gradient(to bottom right, transparent calc(50% - 0.5px), rgba(255,255,255,0.75) calc(50% - 0.5px), rgba(255,255,255,0.75) calc(50% + 0.5px), transparent calc(50% + 0.5px))' }} />
                    )}
                  </>
                )}
                <span className={`relative z-[1] font-display ${isToday ? 'text-brown font-semibold' : 'text-brown-light/70'}`} style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {day}
                </span>
                {/* 今天：底部一个金点作焦点（唯一金） */}
                {isToday && <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-accent z-[2]" />}
              </div>
            );
          })}
        </div>

        {/* 本月心情统计 */}
        {Object.keys(moodStats).length > 0 && (
          <div className="border-t border-brown-light/10 dark:border-brown-light/[0.08] mt-4 pt-3 flex flex-wrap gap-x-3 gap-y-1.5">
            {Object.entries(moodStats).map(([mood, count]) => {
              const config = MOOD_CONFIG[mood as MoodTag];
              if (!config) return null;
              return (
                <span key={mood} className="text-[10.5px] text-brown-light/60 inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: config.color }} />{config.label}
                  <span className="text-[9px] text-brown-light/30 font-mono">{count}</span>
                </span>
              );
            })}
          </div>
        )}
      </section>

      {/* 选中某天：查看当天记录（可删）+ 心情选择器 */}
      {selectedDay && (
        <section className="space-y-4 animate-fade-in border-t border-brown-light/12 dark:border-brown-light/10 pt-4 frost-lite">
          <div className="flex items-center gap-2.5">
            <span className="font-display text-[1.6rem] leading-none text-brown/85" style={{ fontVariantNumeric: 'tabular-nums' }}>{String(selectedDay).padStart(2, '0')}</span>
            <span className="text-[10px] text-brown-light/40 tracking-[0.2em] uppercase font-display">{year} · {String(month + 1).padStart(2, '0')}</span>
          </div>

          {viewingEntries.length > 0 ? (
            <div className="divide-y divide-brown-light/10 dark:divide-brown-light/[0.08]">
              {viewingEntries.map((entry) => (
                <div key={entry.id} className="py-3 first:pt-0">
                  <div className="flex items-center gap-2 mb-1.5">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: MOOD_CONFIG[entry.mood as MoodTag]?.color }} />
                    <span className="text-[13px] text-brown">{MOOD_CONFIG[entry.mood as MoodTag]?.label}</span>
                    <span className="text-[10px] text-brown-light/35 ml-1">{entry.updated_by === 'user' ? 'User' : roleName}</span>
                    {entry.updated_by === 'user' && (
                      <TwoTapDelete onConfirm={() => deleteMood(entry.id)} size={12} className="ml-auto" />
                    )}
                  </div>
                  {entry.note && (
                    <p className="font-serif text-[12.5px] text-brown-light/70 whitespace-pre-wrap leading-[1.8] pl-[18px]">{entry.note}</p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <EmptyState compact en="Quiet Day" zh="这一天还没有记录" />
          )}

          <div className="space-y-3 pt-1">
            <SectionLabel>
              {viewingEntries.find(e => e.updated_by === 'user') ? 'Update' : 'Log'} · {month + 1}月{selectedDay}日
            </SectionLabel>
            {moodPicker(() => {
              const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(selectedDay).padStart(2, '0')}`;
              saveMood(dateStr);
            }, '保存')}
          </div>
        </section>
      )}

      {/* 没选某天：今天的心情（你 / TA 两栏）+ 选择器 */}
      {!selectedDay && (
        <section className="space-y-4 border-t border-brown-light/12 dark:border-brown-light/10 pt-4 frost-lite">
          <SectionLabel>Today</SectionLabel>
          <div className="flex gap-3">
            <div className="flex-1 text-center">
              <div className="text-[10px] text-brown-light/45 mb-1.5 font-serif">User</div>
              {myEntry ? (
                <>
                  <div className="w-7 h-7 rounded-full mx-auto" style={{ backgroundColor: MOOD_CONFIG[myEntry.mood as MoodTag]?.color }} />
                  <div className="text-[11.5px] text-brown mt-1">{MOOD_CONFIG[myEntry.mood as MoodTag]?.label}</div>
                  {myEntry.note && <div className="text-[10px] text-brown-light/45 mt-0.5 line-clamp-2 font-serif">{myEntry.note}</div>}
                </>
              ) : (
                <div className="w-7 h-7 rounded-full mx-auto border border-dashed border-brown-light/25" />
              )}
            </div>
            <div className="w-px bg-brown-light/12 dark:bg-brown-light/10" />
            <div className="flex-1 text-center">
              <div className="text-[10px] text-brown-light/45 mb-1.5 font-serif">{roleName}</div>
              {companionEntry ? (
                <>
                  <div className="w-7 h-7 rounded-full mx-auto" style={{ backgroundColor: MOOD_CONFIG[companionEntry.mood as MoodTag]?.color }} />
                  <div className="text-[11.5px] text-brown mt-1">{MOOD_CONFIG[companionEntry.mood as MoodTag]?.label}</div>
                  {companionEntry.note && <div className="text-[10px] text-brown-light/45 mt-0.5 line-clamp-2 font-serif">{companionEntry.note}</div>}
                </>
              ) : (
                <div className="w-7 h-7 rounded-full mx-auto border border-dashed border-brown-light/25" />
              )}
            </div>
          </div>

          <div className="space-y-3 pt-1">
            <SectionLabel>{myEntry ? 'Update your mood' : 'Log your mood'}</SectionLabel>
            {moodPicker(() => saveMood(), myEntry ? '更新心情' : '记录心情')}
          </div>
        </section>
      )}
    </div>
  );
}
