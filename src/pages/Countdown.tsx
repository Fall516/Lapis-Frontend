import { useState, useEffect, useRef } from 'react';
import { bjDayIndex } from '../utils/bjTime.ts';
import { Plus, X, Leaf, CalendarHeart, RefreshCw } from 'lucide-react';
import { TwoTapDelete } from '../components/TwoTapDelete';
import { SectionLabel } from '../components/SectionLabel';
import { EmptyState } from '../components/EmptyState';
import { getCache, setCache } from '../utils/dataCache';
import { supabase } from '../utils/supabase';
import { useAppStore } from '../stores/appStore';
import { EditorialHeader } from '../components/EditorialHeader';
import { ModuleSummary } from '../components/ModuleSummary';
import { RoleViewPicker, useRoleView } from '../components/RoleViewPicker';
import { GenerateOnceButton } from '../components/GenerateOnceButton';
import { useSaveFlash } from '../utils/useSaveFlash';
import { TileMenu, usePageUploader } from '../components/TileMenu';
import { boardMemory } from '../utils/memoryService';

interface CountdownRow {
  id: number;
  title: string;
  target_date: string;
  emoji: string;
  is_past: boolean;
}

function daysBetween(a: Date, b: Date): number {
  // 二八七批立的「按日历日算天数」原则不变；三六二〇批把日历从设备本地换成北京（全端一个钟）：
  // 北京日序差=整天数——纯日期串(UTC午夜承载,+8h仍同日)和带时刻的 now 都归到各自的北京日。
  return bjDayIndex(b.getTime()) - bjDayIndex(a.getTime());
}

// 长按（同 RoamingPage/SpacePage v4.1 配方）：pointerdown + 450ms，移动>10px 取消，长按后吞掉 click。
function useLongPress(onLongPress: () => void) {
  const timerRef = useRef<number | null>(null);
  const firedRef = useRef(false);
  const startPos = useRef({ x: 0, y: 0 });
  const clear = () => { if (timerRef.current != null) { window.clearTimeout(timerRef.current); timerRef.current = null; } };
  return {
    onPointerDown: (e: React.PointerEvent) => {
      firedRef.current = false;
      startPos.current = { x: e.clientX, y: e.clientY };
      clear();
      timerRef.current = window.setTimeout(() => { timerRef.current = null; firedRef.current = true; onLongPress(); }, 450);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (timerRef.current != null && (Math.abs(e.clientX - startPos.current.x) > 10 || Math.abs(e.clientY - startPos.current.y) > 10)) clear();
    },
    onPointerUp: () => clear(),
    onPointerCancel: () => clear(),
    onPointerLeave: () => clear(),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onClick: (e: React.MouseEvent) => {
      if (firedRef.current) { e.preventDefault(); e.stopPropagation(); firedRef.current = false; }
    },
  };
}

export function Countdown() {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const roleName = useAppStore((s) => s.roles.find((r) => r.id === s.currentAiId)?.name) || 'TA';
  const userName = useAppStore((s) => s.userProfile?.name) || '我';
  const { aiFilter, viewAiId } = useRoleView('countdown');
  const cacheKey = `countdown-items-${viewAiId}`;
  const { saved, failed, flash, flashFail, savedClass, failClass } = useSaveFlash();
  const [items, setItems] = useState<CountdownRow[]>(() => getCache<CountdownRow[]>(cacheKey) ?? []);
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [emoji, setEmoji] = useState('📅');
  const [isPast, setIsPast] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [saveErr, setSaveErr] = useState('');
  const hadCache = useRef(getCache<CountdownRow[]>(cacheKey) !== null);
  const firstRun = useRef(true);
  // 九三三批·迟到响应闸：快速来回切角色时，上一位的慢响应只写缓存不再上屏（同八九六批doi口径，全页推开）
  const keyRef = useRef(cacheKey);
  keyRef.current = cacheKey;

  // 「第N天」天数卡可自定义底图：长按弹菜单上传（键 countdown-hero，走 cardBackgrounds + 页面级共享 input）
  const heroImg = useAppStore((s) => s.cardBackgrounds['countdown-hero']);
  const setCardBackground = useAppStore((s) => s.setCardBackground);
  const clearCardBackground = useAppStore((s) => s.clearCardBackground);
  const heroUploader = usePageUploader((key, url) => setCardBackground(key, url));
  const [heroMenu, setHeroMenu] = useState(false);
  const heroLp = useLongPress(() => setHeroMenu(true));

  const now = new Date();

  const load = async () => {
    const key = cacheKey;
    let q = supabase.from('countdown_items').select('*');
    if (aiFilter) q = q.eq('ai_id', aiFilter);
    const { data } = await q.order('target_date');
    if (data) {
      setCache(key, data);
      if (keyRef.current === key) setItems(data);
    }
  };

  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      if (hadCache.current) return; // 首屏有缓存直接用，省一次网络（旧行为不变）
    } else {
      // 九三三批·换角色串台修：先切到新角色自己的缓存/空屏，不再挂着上一位的等网络
      setItems(getCache<CountdownRow[]>(cacheKey) ?? []);
    }
    load();
  }, [viewAiId]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const save = async () => {
    if (!title.trim() || !date) return;
    setSaving(true);
    setSaveErr('');
    const { data: ins, error } = await supabase.from('countdown_items').insert({
      title: title.trim(),
      target_date: date,
      emoji,
      is_past: isPast,
      ai_id: aiFilter || currentAiId,
    }).select('id');
    // 二九六批·失败保留你填的不假成功；八九五批·失败亮出来；九三三批·补一行原因
    if (error) { setSaving(false); setSaveErr(`没存上：${error.message || '网络或云端出错'}。你填的还在，稍后再点一次`); flashFail(); return; }
    // 板块内容进记忆(开关 boardToMemory)：加的纪念日顺手写一条简短记忆，零 token、按 id 幂等
    boardMemory(aiFilter || currentAiId, 'countdown_items', (ins as any)?.[0]?.id, { title: title.trim(), target_date: date });
    setTitle('');
    setDate('');
    setEmoji('📅');
    setIsPast(false);
    setShowForm(false);
    setSaving(false);
    flash();
    load();
  };

  const remove = async (id: number) => {
    await supabase.from('countdown_items').delete().eq('id', id);
    load();
  };

  const anniversary = items.find((i) => i.title === '在一起');
  const others = items.filter((i) => i.title !== '在一起');

  return (
    <div className="h-full overflow-y-auto p-5 space-y-5">
      <EditorialHeader
        kicker="Days We Count"
        title="纪念日"
        icon={<CalendarHeart size={22} className="text-maple shrink-0" strokeWidth={1.8} />}
        subtitle="记着每一个想珍藏的日子"
        focusValue={items.length}
        focusLabel="dates"
        controls={<>
          <RoleViewPicker pageKey="countdown" />
          <div className="flex items-center gap-2">
            <GenerateOnceButton moduleKey="countdown" aiId={(viewAiId && viewAiId !== '__all__') ? viewAiId : currentAiId} onDone={load} title="让 TA 期待一个日子" />
            <button onClick={() => { handleRefresh(); window.dispatchEvent(new Event('viz-refresh')); }} title="刷新" className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /></button>
            <button
              onClick={() => setShowForm(!showForm)}
              title="手动添加"
              className="p-2 rounded-xl bg-white/60 dark:bg-white/10 backdrop-blur-md border border-white/40 dark:border-white/10 shadow-sm text-brown-light/50 hover:text-maple active:opacity-75 transition-all"
            >
              {showForm ? <X size={16} /> : <Plus size={16} />}
            </button>
          </div>
        </>}
      />

      {/* 纪念日概览（含免token统计图）——恢复回来：之前误删导致原本在显示的内容不见了。 */}
      <ModuleSummary
        module="countdown"
        moduleName="纪念日"
        generatePrompt="[指令-生成摘要]读取countdown_items全部记录。统计已过/未到的纪念日数量、最近和最远的日子。150字内概括这些纪念日的主题和分布。列出最近5条(名称+目标日期)。估算token数(每条约15tokens)。UPSERT到module_summaries(module='countdown')：summary,stats,latest_items,token_estimate,updated_at=NOW()。做完告诉我。"
      />

      {/* 「在一起」天数卡：全页情感焦点。去盒子的暖色特写，长按换底图（键 countdown-hero），大号衬线天数 */}
      {anniversary && (
        <div
          {...heroLp}
          className="relative overflow-hidden rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-gradient-to-b from-rose-warm/[0.06] to-transparent dark:from-rose-warm/[0.08] text-center py-9"
          title="长按换底图"
        >
          {/* 自定义底图 + 轻纱（保文字可读，日夜各一档）——长按弹菜单上传/删除，键 countdown-hero */}
          {heroImg && <img src={heroImg} className="absolute inset-0 w-full h-full object-cover pointer-events-none" alt="" />}
          {heroImg && <span className="absolute inset-0 bg-cream/55 dark:bg-black/45 pointer-events-none" />}
          {heroMenu && (
            <TileMenu
              title="Countdown"
              hasImage={!!heroImg}
              onUpload={() => { heroUploader.request('countdown-hero'); setHeroMenu(false); }}
              onClear={() => { clearCardBackground('countdown-hero'); setHeroMenu(false); }}
              onClose={() => setHeroMenu(false)}
            />
          )}
          <div className="relative">
            <Leaf size={34} className="absolute -top-1 right-4 text-mint/10 animate-leaf" />
            <Leaf size={18} className="absolute bottom-0 left-5 text-rose-warm/[0.08] animate-leaf" style={{ animationDelay: '1.5s' }} />
            <div className="text-[10px] tracking-[0.3em] uppercase font-display text-brown-light/50 mb-3">Together For</div>
            <span className="text-3xl">{anniversary.emoji}</span>
            <div className="font-display v4-gold text-[3.6rem] leading-none mt-2" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {daysBetween(new Date(anniversary.target_date), now)}
            </div>
            <div className="font-serif text-[12px] text-brown-light/50 mt-1 tracking-[0.4em] pl-[0.4em]">天</div>
            <div className="mx-auto my-4 h-px w-16 bg-gradient-to-r from-transparent via-accent/40 to-transparent" />
            <div className="text-[11px] text-brown-light/45 tracking-[0.2em] uppercase font-display">{userName} <span className="text-accent/60">&amp;</span> {roleName}</div>
          </div>
        </div>
      )}

      {showForm && (
        <div className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/50 dark:bg-[#1c1a17]/45 backdrop-blur-sm p-4 space-y-3.5 animate-fade-in">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="纪念日名称"
            className="w-full bg-transparent border-b border-brown-light/15 dark:border-brown-light/12 pb-2 font-serif text-[15px] text-brown placeholder-brown-light/30 focus:outline-none focus:border-accent/40 transition-colors"
          />
          <div className="flex items-center gap-3">
            <input
              value={emoji}
              onChange={(e) => setEmoji(e.target.value)}
              className="w-14 shrink-0 bg-cream/40 dark:bg-[#1c1a17]/50 rounded-xl px-2 py-2.5 text-center text-xl focus:outline-none"
            />
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="flex-1 min-w-0 bg-transparent border-b border-brown-light/15 dark:border-brown-light/12 pb-2 font-mono text-[13px] text-brown focus:outline-none focus:border-accent/40 transition-colors"
            />
          </div>
          <label className="flex items-center gap-2 text-[12px] text-brown-light/55 font-serif">
            <input
              type="checkbox"
              checked={isPast}
              onChange={(e) => setIsPast(e.target.checked)}
              className="accent-rose-warm"
            />
            这是已经过去的日子（数已经过了多少天）
          </label>
          {saveErr && <div className="text-[11px] text-rose-warm/85 font-serif">{saveErr}</div>}
          <button
            onClick={save}
            disabled={saving || !title.trim() || !date}
            className={`w-full py-2.5 bg-brown text-cream rounded-xl text-[13px] font-medium tracking-[0.08em] disabled:opacity-40 active:scale-[0.99] transition ${saved ? savedClass : failed ? failClass : ''}`}
          >
            {failed ? '没存上，再点一次' : saved ? '已记下 ✓' : saving ? '记录中…' : '记下这个日子'}
          </button>
        </div>
      )}

      {/* 其余日子 · 栏目眉 + 档案式 hairline 列表 */}
      {others.length > 0 && (
        <section className="space-y-1 border-t border-brown-light/12 dark:border-brown-light/10 pt-4">
          {/* 一一四〇批：手搓分节眉/空态收编进公共组件 */}
          <SectionLabel className="mb-1" right={<span className="text-[10px] text-brown-light/40 font-serif">{others.length} 个</span>}>All Dates</SectionLabel>
          <div className="divide-y divide-brown-light/10 dark:divide-brown-light/[0.08]">
            {others.map((item) => {
              const target = new Date(item.target_date);
              const diff = daysBetween(item.is_past ? target : now, item.is_past ? now : target);
              return (
                <div key={item.id} className="group flex items-center gap-3.5 py-3.5">
                  <span className="text-[1.6rem] shrink-0">{item.emoji}</span>
                  <div className="flex-1 min-w-0">
                    <div className="font-serif text-[14px] text-brown/90 truncate">{item.title}</div>
                    <div className="text-[9px] font-mono text-brown-light/35 mt-0.5 tracking-wide">{item.target_date}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-display text-[1.55rem] text-brown dark:text-[#f2ead9] leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{diff}</div>
                    <div className="text-[10px] text-brown-light/40 font-serif mt-0.5">{item.is_past ? '天了' : '天后'}</div>
                  </div>
                  <TwoTapDelete onConfirm={() => remove(item.id)} title="删除这个日子" armedTitle="再点一次，这个日子就删了" />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {!anniversary && others.length === 0 && (
        <EmptyState en="No Dates Yet" zh="还没有纪念日，记下一个想珍藏的日子吧" />
      )}

      {/* 页面级共享上传 input（天数卡长按菜单「上传图片」走它，不在长按容器内） */}
      {heroUploader.input}
    </div>
  );
}
