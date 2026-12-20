import { useState, useEffect, useRef } from 'react';
import { bjDayKey } from '../utils/bjTime.ts';
import { Moon, Plus, X, RefreshCw, Brush, Loader2 } from 'lucide-react';
import { supabase } from '../utils/supabase';
import { getCache, setCache } from '../utils/dataCache';
import { useAppStore } from '../stores/appStore';
import { EditorialHeader } from '../components/EditorialHeader';
import { EmptyState } from '../components/EmptyState';
import { TwoTapDelete } from '../components/TwoTapDelete';
import { ModuleSummary } from '../components/ModuleSummary';
import { RoleViewPicker, useRoleView } from '../components/RoleViewPicker';
import { GenerateOnceButton } from '../components/GenerateOnceButton';
import { useSaveFlash } from '../utils/useSaveFlash';
import { boardMemory } from '../utils/memoryService';
import { checkImageService, genImage } from '../utils/imageGen';
import { CONTENT_THEMES, classifyTheme, type ContentTheme } from '../utils/contentThemes';
import { listKeptImages } from '../utils/keptImages';
import { shrinkDataUrl } from '../utils/shrinkDataUrl';

interface DreamRow {
  id: number;
  content: string;
  imagery: string | null;
  source: string;
  created_at: string;
  image_url?: string | null; // 「梦境画出来」：生图服务画的图存回这里(dream_records.image_url 列)
}

export function DreamRecord() {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const { aiFilter, viewAiId, roles } = useRoleView('dream');
  const cacheKey = `dream-records-${viewAiId}`;
  const dreamRoleName = roles.find((r) => r.id === (aiFilter || viewAiId))?.name || '角色';
  const { saved, failed, flash, flashFail, savedClass, failClass } = useSaveFlash();
  const [dreams, setDreams] = useState<DreamRow[]>(() => getCache<DreamRow[]>(cacheKey) ?? []);
  const [showForm, setShowForm] = useState(false);
  const [content, setContent] = useState('');
  const [imagery, setImagery] = useState('');
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [theme, setTheme] = useState<ContentTheme | 'all'>('all');
  const [saveErr, setSaveErr] = useState('');
  const initialCacheChecked = useRef(false);
  // 九三三批·迟到响应闸：快速来回切角色时，上一位的慢响应只写缓存不再上屏（同八九六批doi口径，全页推开）
  const keyRef = useRef(cacheKey);
  keyRef.current = cacheKey;
  // 梦境画出来：走生图统一入口(utils/imageGen，与聊天画图/漫游明信片同一份判断+调用)。
  // 按钮不再整个隐藏——没配好时点它会给明确的中文提示(先到 设置→生图服务)，不静默失败。
  const [paintingId, setPaintingId] = useState<number | null>(null);
  const [paintErr, setPaintErr] = useState('');
  // 一七八批·收藏室"存本地+删云端"的兜底：梦境图在收藏室收藏后，云端 image_url 会被删掉省空间，
  // 这里从手机本地图库把那张图找回来照常显示（按梦的 id 对号）。
  const [keptMap, setKeptMap] = useState<Record<string, string>>({});
  useEffect(() => {
    listKeptImages().then((list) => {
      const m: Record<string, string> = {};
      for (const k of list) if (k.source === '梦境' && k.id) m[String(k.id)] = k.src;
      setKeptMap(m);
    }).catch(() => {});
  }, []);

  const paint = async (dream: DreamRow) => {
    if (paintingId != null) return;
    const chk = checkImageService();
    if (!chk.ok) {
      setPaintErr(chk.reason);
      setTimeout(() => setPaintErr(''), 6000);
      return;
    }
    setPaintingId(dream.id); setPaintErr('');
    try {
      const prompt = `把这个梦画成一幅画：梦境般的氛围、柔和的光影、超现实又温柔${dream.imagery ? `，画面意象：${dream.imagery}` : ''}。梦的内容：${dream.content.slice(0, 300)}`;
      const r = await genImage(prompt);
      if (!r.ok || !r.url) throw new Error(r.msg || '生图失败');
      // 八三一批：①data:大图先压过再入库（明信片/相册同款 shrinkDataUrl，降低写库失败率与库膨胀）；
      // ②落库失败不再静默吞——supabase 失败在 {error} 不 throw，以前生图额度烧了、UI 无图无报错。
      const stored = r.url.startsWith('data:') ? await shrinkDataUrl(r.url, 900, 0.82) : r.url;
      const { error: upErr } = await supabase.from('dream_records').update({ image_url: stored }).eq('id', dream.id);
      if (upErr) throw new Error(`画好了但没存上（${upErr.message || '数据库写入失败'}），再点一次重画重存`);
      await load();
    } catch (e: any) {
      setPaintErr(e?.message || '生图失败');
      setTimeout(() => setPaintErr(''), 6000);
    } finally {
      setPaintingId(null);
    }
  };

  const load = async () => {
    const key = cacheKey;
    let q = supabase.from('dream_records').select('*');
    if (aiFilter) q = q.eq('ai_id', aiFilter);
    const { data } = await q
      .order('created_at', { ascending: false })
      .limit(30);
    if (data) {
      setCache(key, data);
      if (keyRef.current === key) setDreams(data);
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
      const cached = getCache<DreamRow[]>(cacheKey);
      if (cached) return;
    } else {
      // 九三三批·换角色串台修：先切到新角色自己的缓存/空屏，不再挂着上一位的等网络
      setDreams(getCache<DreamRow[]>(cacheKey) ?? []);
    }
    load();
  }, [viewAiId]);

  const save = async () => {
    if (!content.trim()) return;
    setSaving(true);
    setSaveErr('');
    const { data: ins, error } = await supabase.from('dream_records').insert({
      content: content.trim(),
      imagery: imagery || null,
      source: 'manual',
      ai_id: aiFilter || currentAiId,
    }).select('id');
    // 二九六批·失败保留你记的梦不假成功；八九五批·失败亮出来；九三三批·补一行原因
    if (error) { setSaving(false); setSaveErr(`没存上：${error.message || '网络或云端出错'}。你记的还在，稍后再点一次`); flashFail(); return; }
    // 板块内容进记忆(开关 boardToMemory)：记的梦顺手写一条简短记忆，零 token、按 id 幂等
    boardMemory(aiFilter || currentAiId, 'dream_records', (ins as any)?.[0]?.id, { title: imagery || '', content: content.trim() });
    setContent('');
    setImagery('');
    setShowForm(false);
    setSaving(false);
    flash();
    load();
  };

  const remove = async (id: number) => {
    await supabase.from('dream_records').delete().eq('id', id);
    load();
  };

  const formatDate = (iso: string) => bjDayKey(Date.parse(iso));

  // 内容主题划分：像日记/碎碎念，按梦的意象+内容(免token本地分)
  const themeOf = (d: DreamRow) => classifyTheme(`${d.imagery || ''} ${d.content}`);
  const themeCounts = dreams.reduce((acc, d) => { const t = themeOf(d); acc[t] = (acc[t] || 0) + 1; return acc; }, {} as Record<string, number>);
  const activeThemes = CONTENT_THEMES.filter((t) => themeCounts[t.id] > 0);
  const visible = theme === 'all' ? dreams : dreams.filter((d) => themeOf(d) === theme);

  return (
    <div className="h-full overflow-y-auto p-5 space-y-5">
      <EditorialHeader
        kicker="Dreamscape"
        title="梦境"
        icon={<Moon size={22} className="text-sky shrink-0" strokeWidth={1.8} />}
        subtitle="记忆的诗意重组，或你自己记下的梦"
        focusValue={dreams.length}
        focusLabel="dreams"
        controls={<>
          <RoleViewPicker pageKey="dream" />
          <div className="flex items-center gap-2">
            <GenerateOnceButton moduleKey="dream" aiId={(viewAiId && viewAiId !== '__all__') ? viewAiId : currentAiId} onDone={load} title="让 TA 造一个梦" />
            <button onClick={() => { handleRefresh(); window.dispatchEvent(new Event('viz-refresh')); }} title="刷新" className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /></button>
            <button
              onClick={() => setShowForm(!showForm)}
              title="手动添加"
              className="p-2 rounded-xl bg-white/60 dark:bg-white/10 backdrop-blur-md border border-white/40 dark:border-white/10 shadow-sm text-brown-light/40 hover:text-lavender active:opacity-75 transition-all"
            >
              {showForm ? <X size={16} /> : <Plus size={16} />}
            </button>
          </div>
        </>}
      />

      <ModuleSummary
        module="dream"
        moduleName="梦境"
        aiId={(viewAiId && viewAiId !== '__all__') ? viewAiId : undefined}
        generatePrompt="[指令-生成摘要]读取dream_records全部记录。统计来源分布(companion/user)。100字内概括梦境的主要意象和主题。列出最近3条的imagery和简要。估算token数(每条约50tokens)。UPSERT到module_summaries(module='dream')：summary,stats,latest_items,token_estimate,updated_at=NOW()。做完告诉我。"
      />

      {paintErr && <div className="text-[10px] text-rose-warm/85">{paintErr}</div>}

      {/* 内容主题（免token本地划分）—— 栏目式文字 tab + 细金下划线 */}
      {activeThemes.length > 0 && (
        <div className="border-b border-brown-light/12 dark:border-brown-light/10">
          <div className="flex items-center gap-5 overflow-x-auto -mb-px pb-px">
            <button
              onClick={() => setTheme('all')}
              className={`relative shrink-0 pb-2.5 text-[12.5px] tracking-[0.05em] transition-colors ${theme === 'all' ? 'text-brown font-medium' : 'text-brown-light/45 hover:text-brown-light/70'}`}
            >
              全部 <span className="text-[10px] text-brown-light/30 font-mono">{dreams.length}</span>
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

      {showForm && (
        <div className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/50 dark:bg-[#16131f]/50 backdrop-blur-sm p-4 space-y-3.5 animate-fade-in">
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="写下你的梦…"
            className="w-full bg-transparent font-serif text-[13.5px] text-brown placeholder-brown-light/30 border-none resize-none focus:outline-none leading-[1.9] h-28 italic"
          />
          <input
            value={imagery}
            onChange={(e) => setImagery(e.target.value)}
            placeholder="意象 emoji（如 🌊✨🪼）"
            className="w-full bg-transparent border-b border-brown-light/15 dark:border-brown-light/12 pb-2 text-[14px] text-brown placeholder-brown-light/30 focus:outline-none focus:border-accent/40 transition-colors"
          />
          {saveErr && <div className="text-[11px] text-rose-warm/85 font-serif">{saveErr}</div>}
          <button
            onClick={save}
            disabled={saving || !content.trim()}
            className={`w-full py-2.5 bg-brown text-cream rounded-xl text-[13px] font-medium tracking-[0.08em] disabled:opacity-40 active:scale-[0.99] transition ${saved ? savedClass : failed ? failClass : ''}`}
          >
            {failed ? '没存上，再点一次' : saved ? '已收好 ✓' : saving ? '收纳中…' : '记录梦境'}
          </button>
        </div>
      )}

      {visible.length === 0 && (
        /* 一一四〇批：手搓分节眉/空态收编进公共组件 */
        <EmptyState en="No Dreams" zh={dreams.length === 0 ? '还没有梦境记录' : '这个分类下暂时没有梦'} />
      )}

      {/* 梦境列表 —— 夜色卡片：意象作眉、衬线斜体正文、朦胧渐变，画笔/删除保留 */}
      <div className="space-y-4">
        {visible.map((dream) => (
          <article
            key={dream.id}
            className="relative rounded-2xl border border-cream-dark/25 dark:border-accent/12 bg-gradient-to-br from-lavender-light/12 to-sky/[0.04] dark:from-[#1a1726]/55 dark:to-[#141019]/45 backdrop-blur-sm px-4 pt-3.5 pb-4 overflow-hidden"
          >
            {/* 朦胧夜色晕染，纯装饰 */}
            <div className="absolute -top-10 -right-8 w-28 h-28 rounded-full bg-lavender/10 dark:bg-lavender/[0.07] blur-2xl pointer-events-none" />
            <div className="relative flex items-center gap-3 pb-3 mb-3 border-b border-brown-light/12 dark:border-brown-light/10">
              <span className="text-[22px] leading-none">{dream.imagery || '🌙'}</span>
              <span className="text-[9px] text-brown-light/35 tracking-[0.16em] uppercase font-display">
                {dream.source === 'ombre' ? 'ombre' : (dream.source === 'companion' || dream.source === 'generate') ? dreamRoleName : '手记'} · {formatDate(dream.created_at)}
              </span>
              <button
                onClick={() => paint(dream)}
                disabled={paintingId != null}
                className="ml-auto text-brown-light/35 hover:text-lavender active:scale-95 transition-all p-2.5 -m-2 disabled:opacity-40 shrink-0"
                title={dream.image_url ? '重新把这个梦画一张' : '把这个梦画出来'}
              >
                {paintingId === dream.id ? <Loader2 size={13} className="animate-spin text-lavender" /> : <Brush size={13} />}
              </button>
              <TwoTapDelete onConfirm={() => remove(dream.id)} title="删除这个梦" variant="x" />
            </div>
            {(dream.image_url || keptMap[String(dream.id)]) && (
              <img
                decoding="async"
                src={dream.image_url || keptMap[String(dream.id)]}
                alt=""
                className="relative w-full max-h-56 object-cover rounded-xl mb-3 border border-lavender/15"
              />
            )}
            <p className="relative font-serif text-[13.5px] text-brown/90 leading-[1.95] italic whitespace-pre-wrap">{dream.content}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
