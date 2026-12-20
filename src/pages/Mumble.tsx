import { useState, useEffect, useRef } from 'react';
import { bjShift, bjDayKey, bjDayIndex } from '../utils/bjTime.ts';
import { Sparkles, Plus, X, RefreshCw } from 'lucide-react';
import { supabase } from '../utils/supabase';
import { SearchField } from '../components/SearchField';
import { getCache, setCache } from '../utils/dataCache';
import { useAppStore } from '../stores/appStore';
import { EditorialHeader } from '../components/EditorialHeader';
import { ModuleSummary } from '../components/ModuleSummary';
import { RoleViewPicker, useRoleView } from '../components/RoleViewPicker';
import { GenerateOnceButton } from '../components/GenerateOnceButton';
import { SectionLabel } from '../components/SectionLabel';
import { EmptyState } from '../components/EmptyState';
import { TwoTapDelete } from '../components/TwoTapDelete';
import { useSaveFlash } from '../utils/useSaveFlash';
import { boardMemory } from '../utils/memoryService';
import { CONTENT_THEMES, classifyTheme, type ContentTheme } from '../utils/contentThemes';

interface MumbleRow {
  id: number;
  content: string;
  author: string;
  created_at: string;
}

export function Mumble() {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const userProfile = useAppStore((s) => s.userProfile);
  const { aiFilter, viewAiId, roles } = useRoleView('mumble');
  const cacheKey = `mumble-entries-${viewAiId}`;
  const { saved, failed, flash, flashFail, savedClass, failClass } = useSaveFlash();
  const [searchQuery, setSearchQuery] = useState('');
  const [theme, setTheme] = useState<ContentTheme | 'all'>('all');
  const [mumbles, setMumbles] = useState<MumbleRow[]>(() => getCache<MumbleRow[]>(cacheKey) ?? []);
  const [showInput, setShowInput] = useState(false);
  const [newContent, setNewContent] = useState('');
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [saveErr, setSaveErr] = useState('');
  const initialCacheChecked = useRef(false);
  // 九三三批·迟到响应闸：快速来回切角色时，上一位的慢响应只写缓存不再上屏（同八九六批doi口径，全页推开）
  const keyRef = useRef(cacheKey);
  keyRef.current = cacheKey;

  const load = async () => {
    const key = cacheKey;
    let q = supabase.from('mumble_entries').select('*');
    if (aiFilter) q = q.eq('ai_id', aiFilter);
    const { data } = await q.order('created_at', { ascending: false }).limit(50);
    if (data) {
      setCache(key, data);
      if (keyRef.current === key) setMumbles(data);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  useEffect(() => {
    if (!initialCacheChecked.current) {
      initialCacheChecked.current = true;
      const cached = getCache<MumbleRow[]>(cacheKey);
      if (cached) return;
    } else {
      // 九三三批·换角色串台修：先切到新角色自己的缓存/空屏，不再挂着上一位的等网络
      setMumbles(getCache<MumbleRow[]>(cacheKey) ?? []);
    }
    load();
  }, [viewAiId]);

  // 内容主题划分：像记忆中心 tab，按内容(免token本地分)而非数量。只显示有内容的主题，避免空标签。
  const themeOf = (c: string) => classifyTheme(c);
  const themeCounts = mumbles.reduce((acc, m) => { const t = themeOf(m.content); acc[t] = (acc[t] || 0) + 1; return acc; }, {} as Record<string, number>);
  const activeThemes = CONTENT_THEMES.filter((t) => themeCounts[t.id] > 0);
  const filtered = mumbles.filter((m) =>
    (theme === 'all' || themeOf(m.content) === theme) &&
    (!searchQuery || m.content.includes(searchQuery))
  );

  const save = async () => {
    if (!newContent.trim()) return;
    setSaving(true);
    setSaveErr('');
    const { data: ins, error } = await supabase.from('mumble_entries').insert({ content: newContent.trim(), author: 'user', ai_id: aiFilter || currentAiId }).select('id');
    // 二九六批·失败保留你写的不假成功；八九五批·失败亮出来；九三三批·补一行原因
    if (error) { setSaving(false); setSaveErr(`没存上：${error.message || '网络或云端出错'}。你写的还在，稍后再点一次`); flashFail(); return; }
    // 板块内容进记忆(开关 boardToMemory)：碎碎念顺手记一条简短记忆，零 token、按 id 幂等
    boardMemory(aiFilter || currentAiId, 'mumble_entries', (ins as any)?.[0]?.id, { content: newContent.trim() });
    setNewContent('');
    setShowInput(false);
    setSaving(false);
    flash();
    load();
  };

  const deleteMumble = async (id: number) => {
    await supabase.from('mumble_entries').delete().eq('id', id);
    load();
  };

  // 随笔集式时间流：按日期分组（filtered 本身已按时间倒序，Map 保持插入序）
  const WEEKDAYS_EN = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
  const dayLabel = (iso: string) => {
    const di = bjDayIndex(Date.parse(iso)), ti = bjDayIndex();
    if (di === ti) return '今天';
    if (di === ti - 1) return '昨天';
    const d = bjShift(Date.parse(iso));
    return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`;
  };
  const groups: [string, MumbleRow[]][] = (() => {
    const map = new Map<string, MumbleRow[]>();
    for (const m of filtered) {
      const key = bjDayKey(Date.parse(m.created_at));
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(m);
    }
    return [...map.entries()];
  })();

  const formatTime = (iso: string) => {
    const d = bjShift(Date.parse(iso)); // 二九三〇批：北京钟
    return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  };

  const nameOf = (author: string) => author === 'user' ? (userProfile.name || '我') : (roles.find((r) => r.id === author)?.name || '角色');

  return (
    <div className="h-full overflow-y-auto p-5 space-y-5">
      <EditorialHeader
        kicker="Murmurs"
        title="碎碎念"
        icon={<Sparkles size={22} className="text-lavender shrink-0" strokeWidth={1.8} />}
        subtitle="随手落下的只言片语"
        focusValue={mumbles.length}
        focusLabel="notes"
        controls={<>
          <RoleViewPicker pageKey="mumble" />
          <div className="flex items-center gap-2">
            <GenerateOnceButton moduleKey="mumble" aiId={(viewAiId && viewAiId !== '__all__') ? viewAiId : currentAiId} onDone={load} title="让 TA 写一条碎碎念" />
            <button onClick={() => { handleRefresh(); window.dispatchEvent(new Event('viz-refresh')); }} className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /></button>
            <button
              onClick={() => setShowInput(!showInput)}
              className={`p-2 rounded-xl transition-all hover:bg-lavender/5 ${showInput ? 'text-lavender' : 'text-brown-light/25 hover:text-lavender'}`}
            >
              {showInput ? <X size={15} /> : <Plus size={15} />}
            </button>
          </div>
        </>}
      />

      <ModuleSummary
        module="mumble"
        moduleName="碎碎念"
        aiId={(viewAiId && viewAiId !== '__all__') ? viewAiId : undefined}
        generatePrompt="[指令-生成摘要]读取mumble_entries全部记录。统计各author数量和百分比。150字内概括碎碎念的主要话题和情绪基调。列出最近5条简要。估算总token数(每条约25tokens)。UPSERT到module_summaries(module='mumble')：summary,stats,latest_items,token_estimate,updated_at=NOW()。做完告诉我。"
      />

      {/* 落笔处 —— 去盒子：栏目眉 + 下划线式输入 + 深棕主按钮 */}
      {showInput && (
        <section className="space-y-3 animate-fade-in frost-lite">
          {/* 一一四〇批：手搓分节眉/空态收编进公共组件 */}
          <SectionLabel right={<span className="text-[10px] text-brown-light/40 font-serif shrink-0">落笔即成一念</span>}>Jot Down</SectionLabel>
          <textarea
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.shiftKey) { e.preventDefault(); save(); } }}
            placeholder="此刻，想说点什么…"
            className="w-full bg-transparent font-serif text-[13.5px] text-brown placeholder-brown-light/30 border-b border-brown-light/15 dark:border-brown-light/12 pb-2 resize-none focus:outline-none focus:border-accent/40 transition-colors leading-[1.85] h-20"
            autoFocus
          />
          {saveErr && <div className="text-[11px] text-rose-warm/85 font-serif">{saveErr}</div>}
          <button
            onClick={save}
            disabled={saving || !newContent.trim()}
            className={`w-full py-2.5 bg-brown text-cream rounded-xl text-[13px] font-medium tracking-[0.08em] disabled:opacity-40 active:scale-[0.99] transition ${saved ? savedClass : failed ? failClass : ''}`}
          >
            {failed ? '没存上，再点一次' : saved ? '已落下 ✓' : saving ? '收纳中…' : '落下这句'}
          </button>
        </section>
      )}

      {/* 搜索 —— 全站共用磨砂胶囊（一一一〇批） */}
      <SearchField
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        placeholder="搜索碎碎念…"
        onClear={() => setSearchQuery('')}
        clearLabel="清除"
      />

      {/* 内容主题（免token本地划分）—— 栏目式文字 tab + 细金下划线 */}
      {activeThemes.length > 0 && (
        <div className="border-b border-brown-light/12 dark:border-brown-light/10">
          <div className="flex items-center gap-5 overflow-x-auto -mb-px pb-px">
            <button
              onClick={() => setTheme('all')}
              className={`relative shrink-0 pb-2.5 text-[12.5px] tracking-[0.05em] transition-colors ${theme === 'all' ? 'text-brown font-medium' : 'text-brown-light/45 hover:text-brown-light/70'}`}
            >
              全部 <span className="text-[10px] text-brown-light/30 font-mono">{mumbles.length}</span>
              {theme === 'all' && <span className="absolute left-0 right-0 -bottom-px h-[1.5px] rounded-full bg-accent" />}
            </button>
            {activeThemes.map((t) => (
              <button
                key={t.id}
                onClick={() => setTheme(t.id)}
                className={`relative shrink-0 pb-2.5 flex items-center gap-1.5 text-[12.5px] tracking-[0.05em] transition-colors ${theme === t.id ? 'text-brown font-medium' : 'text-brown-light/45 hover:text-brown-light/70'}`}
              >
                <span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: t.color }} />
                {t.label} <span className="text-[10px] text-brown-light/30 font-mono">{themeCounts[t.id]}</span>
                {theme === t.id && <span className="absolute left-0 right-0 -bottom-px h-[1.5px] rounded-full bg-accent" />}
              </button>
            ))}
          </div>
        </div>
      )}

      {filtered.length === 0 && (
        <EmptyState en="Silence" zh={mumbles.length === 0 ? '还没有碎碎念' : '这一栏暂时是空的'} />
      )}

      {/* 碎碎念时间流 —— 随笔集的一页：按日期分组做眉，左侧细轴 + 色点，衬线正文
          二五〇〇批：frost-lite=空间线壁纸态下垫一张磨砂承托卡（无壁纸时此类零样式，随笔排版不变） */}
      <div className="space-y-6 frost-lite">
        {groups.map(([key, items]) => {
          const first = items[0];
          const d = bjShift(Date.parse(first.created_at));
          return (
            <section key={key}>
              {/* 日期栏目眉：中文日期 + 英文星期小字 + hairline + 衬线小注 */}
              <div className="flex items-baseline gap-2.5">
                <span className="font-display text-[15px] text-brown/90 whitespace-nowrap" style={{ fontVariantNumeric: 'tabular-nums' }}>{dayLabel(first.created_at)}</span>
                <span className="text-[9px] text-brown-light/70 dark:text-brown-light/40 tracking-[0.22em] uppercase font-display whitespace-nowrap">{WEEKDAYS_EN[d.getUTCDay()]}</span>
                <span className="flex-1 h-px bg-brown-light/15 self-center" />
                <span className="text-[10px] text-brown-light/40 font-serif shrink-0">{items.length} 念</span>
              </div>
              {/* 左侧细轴上的念头们 */}
              <div className="mt-2.5 ml-[3px] border-l border-brown-light/12 dark:border-brown-light/10 pl-5">
                {items.map((m) => {
                  const mine = m.author === 'user';
                  return (
                    <div key={m.id} className="group relative py-3">
                      <span className={`absolute -left-[23.5px] top-[17px] w-[7px] h-[7px] rounded-full ring-4 ring-cream dark:ring-[#252220] ${mine ? 'bg-rose-warm' : 'bg-lavender'}`} />
                      <div className="flex items-baseline gap-2 mb-1">
                        <span className={`text-[10.5px] tracking-wide ${mine ? 'text-rose-warm/90' : 'text-lavender'}`}>{nameOf(m.author)}</span>
                        <span className="text-[9px] font-mono text-brown-light/30" style={{ fontVariantNumeric: 'tabular-nums' }}>{formatTime(m.created_at)}</span>
                        <TwoTapDelete variant="x" size={12} onConfirm={() => deleteMumble(m.id)} title="删除这条碎碎念" className="ml-auto" />
                      </div>
                      <p className="font-serif text-[13.5px] text-brown/90 leading-[1.85] whitespace-pre-wrap">{m.content}</p>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
