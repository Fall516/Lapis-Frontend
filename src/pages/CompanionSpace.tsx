import { useState, useEffect, useRef } from 'react';
import { bjShift } from '../utils/bjTime.ts';
import { Lock, RefreshCw, Plus, X, BookLock, Waves, Loader2 } from 'lucide-react';
import { getCache, setCache } from '../utils/dataCache';
import { supabase } from '../utils/supabase';
import { memInsert } from '../utils/memoryService';
import { EditorialHeader } from '../components/EditorialHeader';
import { EmptyState } from '../components/EmptyState';
import { RoleViewPicker, useRoleView } from '../components/RoleViewPicker';
import { GenerateOnceButton } from '../components/GenerateOnceButton';
import { ModuleSummary } from '../components/ModuleSummary';
import { DiaryPassChange } from '../components/DiaryPassChange';
import { useAppStore } from '../stores/appStore';

type SpaceTab = 'diary' | 'bottle';

interface MemoryRow { id: number; category: string; content: string; created_at: string; }
interface CompanionSpaceCache { diary: MemoryRow[]; roaming?: MemoryRow[]; bottle: MemoryRow[]; }

// 两个小功能各自的视觉主题(图标/主色/文案)。漫游日志区块已删——漫游页(Roaming)本身就有，重复。
const TABS: { id: SpaceTab; icon: any; title: string; desc: string; accent: string; tint: string; category: string; gen?: string }[] = [
  { id: 'diary',   icon: BookLock, title: '带锁日记', desc: '只有自己写的真心话', accent: 'text-rose-warm', tint: 'from-rose-warm/8 to-peach/5', category: 'companion_diary',  gen: 'diary_space' },
  { id: 'bottle',  icon: Waves,    title: '漂流瓶',   desc: '写给某个时刻的你',     accent: 'text-sky',       tint: 'from-sky/8 to-lavender-light/8', category: 'companion_bottle', gen: 'bottle' },
];

export function CompanionSpace() {
  const [tab, setTab] = useState<SpaceTab>('diary');
  const [items, setItems] = useState<MemoryRow[]>([]);
  const [unlocked, setUnlocked] = useState(false);
  const [pw, setPw] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [addText, setAddText] = useState('');
  const [adding, setAdding] = useState(false); // 九九三批：异步写库加载态
  const currentAiId = useAppStore((s) => s.currentAiId);
  const roles = useAppStore((s) => s.roles);
  // 九三二批：密码从硬编码改读 appStore（与doi共用一把；旧备份没这字段→回落旧密码不锁死）
  const diaryPassCode = useAppStore((s) => s.diaryPassCode) || '0000';
  const { viewAiId, setView } = useRoleView('companion-space');
  const effAiId = (viewAiId && viewAiId !== '__all__') ? viewAiId : currentAiId;
  // 九三二批：本页天生按角色看（日记锁按角色重锁、生成/添加都落到单个角色），"全部角色"从来只是
  // 静默回退到当前角色的假选项——选角器不再提供，历史存的 __all__ 顺手迁回当前角色。
  useEffect(() => { if (viewAiId === '__all__') setView(currentAiId); }, [viewAiId]);
  const role = roles.find((r) => r.id === effAiId);
  const roleName = role?.name || '人格';
  const hadCacheForTab = useRef<string | null>(null);
  const cacheKey = `companion-space-${effAiId}`;

  const cur = TABS.find((t) => t.id === tab)!;

  const loadTab = async (t: SpaceTab) => {
    const cat = TABS.find((x) => x.id === t)!.category;
    const { data } = await supabase
      .from('companion_memory').select('*')
      .eq('ai_id', effAiId).eq('category', cat).eq('archived', false)
      .order('created_at', { ascending: false }).limit(30);
    if (data) {
      setItems(data);
      const cached = getCache<CompanionSpaceCache>(cacheKey) ?? { diary: [], roaming: [], bottle: [] };
      cached[t] = data; setCache(cacheKey, cached);
    }
  };

  useEffect(() => {
    const cached = getCache<CompanionSpaceCache>(cacheKey);
    const tabData = cached?.[tab];
    if (tabData && tabData.length > 0 && hadCacheForTab.current !== tab) {
      setItems(tabData); hadCacheForTab.current = tab;
    } else { hadCacheForTab.current = null; loadTab(tab); }
  }, [tab, cacheKey]);

  // 切角色/切tab时，日记要重新上锁
  useEffect(() => { setUnlocked(false); setPw(''); }, [effAiId]);

  const handleRefresh = async () => { setRefreshing(true); hadCacheForTab.current = null; await loadTab(tab); setRefreshing(false); };
  const formatDate = (iso: string) => { const d = bjShift(Date.parse(iso)); return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; }; // 二九三〇批：北京钟

  const manualAdd = async () => {
    const c = addText.trim(); if (!c || adding) return;
    setAdding(true); // 九九三批：写库期间转圈+防双击
    try {
      await memInsert(effAiId, [{ ai_id: effAiId, category: cur.category, content: c.slice(0, 1000), importance: 2, archived: false, source_id: 'manual' }]);
      setAddText(''); setShowAdd(false); await handleRefresh();
    } finally { setAdding(false); }
  };

  const diaryLocked = tab === 'diary' && !unlocked;

  return (
    <div className="h-full overflow-y-auto px-5 pt-3 pb-5 space-y-4">
      {/* 一一四〇批：旧 SubPageHeader 平头 + 单独按钮行，合并成一张编辑刊头（金焦点=当前栏目条数） */}
      <EditorialHeader
        kicker="Inner Space"
        title="人格空间"
        subtitle={`${roleName}自己的小房间——写下的都归${roleName}保管`}
        focusValue={items.length}
        focusLabel={tab === 'diary' ? 'diary' : 'bottles'}
        controls={
          <>
            <RoleViewPicker pageKey="companion-space" includeAll={false} />
            <GenerateOnceButton moduleKey={cur.gen!} aiId={effAiId} onDone={handleRefresh} title={`让 ${roleName} 生成一条`} />
            <button onClick={() => { handleRefresh(); window.dispatchEvent(new Event('viz-refresh')); }} className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /></button>
            <button onClick={() => setShowAdd((v) => !v)} className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all">
              {showAdd ? <X size={14} /> : <Plus size={14} />}
            </button>
          </>
        }
      />

      {/* 两个小功能：横向方形低饱和图标 tab（漫游日志已删——漫游页有，重复） */}
      <div className="flex gap-2">
        {TABS.map((t) => {
          const Icon = t.icon; const active = tab === t.id;
          return (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`flex-1 rounded-2xl py-2.5 flex flex-col items-center gap-1.5 border transition-colors ${
                active ? 'bg-accent/10 border-accent/30' : 'bg-white/50 dark:bg-[#252220]/50 border-cream-dark/15 dark:border-accent/8'}`}>
              <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${active ? 'bg-accent/15' : 'bg-cream-dark/15 dark:bg-white/[0.06]'}`}>
                <Icon size={16} strokeWidth={1.5} className={active ? 'text-accent' : `${t.accent} opacity-60`} />
              </div>
              <span className={`text-[11px] leading-tight ${active ? 'text-brown' : 'text-brown-light/50'}`}>{t.title}</span>
            </button>
          );
        })}
      </div>

      {/* 手动添加输入框 */}
      {showAdd && (
        <div className="page-card space-y-2.5">
          <textarea value={addText} onChange={(e) => setAddText(e.target.value)} placeholder={`手动添加一条${cur.title}…`} rows={3}
            className="w-full bg-white/65 dark:bg-white/10 backdrop-blur-md rounded-xl px-3 py-2 text-sm text-brown border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40 resize-none" />
          <div className="flex justify-end"><button onClick={manualAdd} disabled={adding} className="px-3 py-1.5 rounded-xl bg-accent text-white text-xs font-medium active:scale-95 transition-all disabled:opacity-40 flex items-center gap-1.5">{adding && <Loader2 size={12} className="animate-spin" />} 保存</button></div>
        </div>
      )}

      {/* 摘要（+1）：日记/漂流瓶 各自的概览摘要 */}
      {/* 八九三批：module 由 'diary' 正名为 'diary_space'——以前和日记本页共用 module_summaries 同一行
          互相覆盖，且前端编排路径按 'diary' 读的是公开日记表 diary_entries(错数据)。 */}
      {tab === 'diary' && !diaryLocked && (
        <ModuleSummary module="diary_space" moduleName="带锁日记" aiId={effAiId}
          generatePrompt={`[指令-生成摘要]读取 companion_memory 中 ai_id='${effAiId}' 且 category='companion_diary' 未归档记录(top30)。150字内概括${roleName}日记里的心境与主题变化。列出最近5条简要+日期。估算token(每条约40)。UPSERT到 module_summaries(ai_id='${effAiId}', module='diary_space')：summary,stats,latest_items,token_estimate,updated_at=NOW()。做完告诉我。`} />
      )}
      {tab === 'bottle' && (
        <ModuleSummary module="bottle" moduleName="漂流瓶" aiId={effAiId}
          generatePrompt={`[指令-生成摘要]读取 companion_memory 中 ai_id='${effAiId}' 且 category='companion_bottle' 未归档记录(top30)。150字内概括${roleName}漂流瓶里写给你的话的情感与主题。列出最近5条简要+日期。估算token(每条约40)。UPSERT到 module_summaries(ai_id='${effAiId}', module='bottle')：summary,stats,latest_items,token_estimate,updated_at=NOW()。做完告诉我。`} />
      )}

      {/* ===== 日记密码门 ===== */}
      {diaryLocked ? (
        <div className="page-card flex flex-col items-center justify-center gap-4 py-10 bg-gradient-to-br from-rose-warm/6 to-peach/4">
          <div className="w-14 h-14 rounded-2xl bg-rose-warm/10 flex items-center justify-center"><Lock size={26} className="text-rose-warm/60" /></div>
          <div className="text-center">
            <div className="font-serif text-brown">{roleName}的私密日记</div>
            <div className="text-[11px] text-brown-light/40 mt-1">需要密码查看</div>
          </div>
          <input type="password" value={pw} onChange={(e) => setPw(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && pw === diaryPassCode) setUnlocked(true); }} placeholder="输入密码…"
            className="bg-white/65 dark:bg-white/10 backdrop-blur-md rounded-2xl px-5 py-3 text-sm text-center border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-rose-warm/30 w-52 shadow-sm" />
          {pw && pw !== diaryPassCode && pw.length >= 5 && <div className="text-xs text-rose-warm">密码错误</div>}
          <button onClick={() => { if (pw === diaryPassCode) setUnlocked(true); }} className="px-8 py-2.5 bg-rose-warm text-white rounded-2xl text-sm font-medium shadow-sm">解锁</button>
        </div>
      ) : (
       <>
        {/* ===== 内容列表(带锁日记 / 漂流瓶) ===== */}
        {items.length === 0 && (
          <EmptyState
            en={tab === 'diary' ? 'Locked Pages' : 'Open Sea'}
            zh={`还没有内容，让 ${roleName} 来写`}
            icon={<cur.icon size={20} strokeWidth={1.4} />}
          />
        )}
        <div className="space-y-3">
          {items.map((item) => (
            <div key={item.id} className={`page-card bg-gradient-to-br ${cur.tint} relative overflow-hidden ${tab === 'diary' ? 'border-l-2 border-rose-warm/30' : ''}`}>
              {tab === 'bottle' && <Waves size={40} className="absolute -bottom-2 -right-2 text-sky/8" />}
              <div className="flex items-center justify-between mb-2.5">
                <cur.icon size={13} className={`${cur.accent} opacity-50`} />
                <span className="text-[10px] text-brown-light/35">{formatDate(item.created_at)}</span>
              </div>
              <p className="text-[13px] text-brown leading-relaxed whitespace-pre-wrap relative z-10">{item.content}</p>
            </div>
          ))}
        </div>

        {/* 九三二批：带锁日记解锁态里可改密码（与doi共用一把） */}
        {tab === 'diary' && <DiaryPassChange />}
       </>
      )}
    </div>
  );
}
