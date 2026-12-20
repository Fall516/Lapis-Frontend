import { useState, useEffect, useRef } from 'react';
import { getDiarySearchTarget, takeDiarySearchTarget } from '../utils/featureSearch';
import { bjDayKey, bjShift } from '../utils/bjTime.ts';
import { parseDiaryDate } from '../utils/diaryDate';
import { diaryImportance } from '../../shared/diaryMetadata.mjs';
import { Plus, Lock, Unlock, X, BookOpen, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { TwoTapDelete } from '../components/TwoTapDelete';
import { EmptyState } from '../components/EmptyState';
import { getCache, setCache } from '../utils/dataCache';
import { supabase } from '../utils/supabase';
import { useAppStore } from '../stores/appStore';
import { EditorialHeader } from '../components/EditorialHeader';
import { ModuleSummary } from '../components/ModuleSummary';
import { RolePickerModal } from '../components/RolePickerModal';
import { RoleAvatar } from '../components/RoleAvatar';
import { DiaryEntrySearch } from '../components/DiaryEntrySearch';
import { MemoryContinuitySettings1107 } from '../components/MemoryContinuitySettings1107';
import { useSaveFlash } from '../utils/useSaveFlash';
import { roleOutputBudgetSyncFailed, subscribeRoleOutputBudgetSync, retryRoleOutputBudgetSync } from '../utils/roleOutputBudget';
import { boardMemory } from '../utils/memoryService';
import { generateModuleEntry, resolveRoleCreativeConn } from '../utils/summaryGen';
import { CONTENT_THEMES, classifyTheme, type ContentTheme } from '../utils/contentThemes';
import { buildRoleIdentityForFeature } from '../utils/identityWorldbook';
import { buildRoleSystemPrompt, conversationKeyFor } from '../stores/chatStore';

interface DiaryRow {
  id: number;
  date: string;
  title: string;
  content: string;
  author: string;
  is_locked: boolean;
  created_at: string;
  importance?: number | null;
  importance_source?: 'role' | 'user' | null;
}

// 日期眉用：中文星期 + 英文月份缩写（纯展示，免依赖）
const WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const EN_MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

// 一七八批·日记分三种：普通 / 私密（TA写日记时标题带【私密】=自动上锁，TA可选择先不给你看）/ doi日记（做了才写，独立页面）。
// 私密判定零迁移：就看标题头上的【私密】标记 + is_locked，老日记全不受影响。
const isPrivateEntry = (e: Pick<DiaryRow, 'title'>) => /^[【\[]私密[】\]]/.test(e.title || '');
const displayTitle = (t: string) => (t || '').replace(/^[【\[]私密[】\]]\s*/, '') || '私密日记';

export function DiaryPage() {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const roles = useAppStore((s) => s.roles);
  const userProfile = useAppStore((s) => s.userProfile);
  const pageRoleViews = useAppStore((s) => s.pageRoleViews);
  const setPageRoleView = useAppStore((s) => s.setPageRoleView);
  const setPage = useAppStore((s) => s.setPage);
  const diaryView = pageRoleViews['diary'] || currentAiId; // '__all__'=全部 / '__me__'=我写的 / roleId=某角色
  const [pickerOpen, setPickerOpen] = useState(false);
  const cacheKey = `diary-entries-${diaryView}`;
  const { saved, failed, flash, flashFail, savedClass, failClass } = useSaveFlash();
  const [entries, setEntries] = useState<DiaryRow[]>(() => getCache<DiaryRow[]>(cacheKey) ?? []);
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [entryDate, setEntryDate] = useState(() => bjDayKey());
  const [entryImportance, setEntryImportance] = useState(5);
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [loading, setLoading] = useState(() => getCache<DiaryRow[]>(cacheKey) === null);
  const [lockedView, setLockedView] = useState<Record<number, boolean>>({});
  const [lockPw, setLockPw] = useState('');
  const [unlockingId, setUnlockingId] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [theme, setTheme] = useState<ContentTheme | 'all'>('all');
  const [kind, setKind] = useState<'all' | 'normal' | 'private'>('all'); // 一七八批·三分类筛选
  const [saveErr, setSaveErr] = useState('');
  const [searchScrollId, setSearchScrollId] = useState<number | null>(null);
  const hadCache = useRef(getCache<DiaryRow[]>(cacheKey) !== null);
  const firstRun = useRef(true);
  // 九三三批·迟到响应闸：快速来回切视角时，上一位的慢响应只写缓存不再上屏（同八九六批doi口径，全页推开）
  const keyRef = useRef(cacheKey);
  keyRef.current = cacheKey;
  const listSequence = useRef(0);

  const load = async () => {
    const key = cacheKey;
    const sequence = keyRef.current === key ? ++listSequence.current : null;
    let q = supabase.from('diary_entries').select('*').order('created_at', { ascending: false });
    if (diaryView === '__me__') q = q.eq('author', 'user');        // 我=只看我写的
    else if (diaryView !== '__all__') q = q.eq('ai_id', diaryView); // 某角色=该角色空间；全部=不过滤
    const { data } = await q.limit(100);
    if (data) {
      setCache(key, data);
      if (sequence === listSequence.current) {
        if (keyRef.current === key) setEntries(data);
      }
    }
    if (sequence === listSequence.current) {
      if (keyRef.current === key) setLoading(false);
    }
  };

  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      if (hadCache.current) return; // 首屏有缓存直接用，省一次网络（旧行为不变）
    } else {
      // 九三三批·换视角串台修：先切到新视角自己的缓存/空屏，不再挂着上一位的等网络
      const cached = getCache<DiaryRow[]>(cacheKey);
      setEntries(cached ?? []);
      setLoading(cached === null);
    }
    load();
  }, [diaryView]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  useEffect(() => {
    const target = getDiarySearchTarget();
    if (loading || !target || target.aiId !== diaryView) return;
    let active = true;
    void (async () => {
      const { data, error } = await supabase.from('diary_entries').select('*').eq('id', target.entryId).eq('ai_id', target.aiId).maybeSingle();
      if (!active || keyRef.current !== cacheKey) return;
      if (getDiarySearchTarget() === target) takeDiarySearchTarget();
      if (error || !data) { setSaveErr('这篇日记暂时没有读到，请稍后重新搜索。'); return; }
      setTheme('all'); setKind('all');
      setEntries((current) => [data, ...current.filter((entry) => entry.id !== data.id)]);
      setExpanded(data.id); // 正文仍由原来的 is_locked / lockedView 门禁决定
      setSearchScrollId(data.id);
    })().catch(() => { if (active) setSaveErr('这篇日记暂时没有读到，请稍后重新搜索。'); });
    return () => { active = false; };
  }, [diaryView, cacheKey, loading]);

  useEffect(() => {
    if (loading || searchScrollId === null || expanded !== searchScrollId) return;
    const element = document.getElementById(`diary-entry-${searchScrollId}`);
    if (element) { element.scrollIntoView({ block: 'center' }); setSearchScrollId(null); }
  }, [loading, entries, expanded, searchScrollId]);

  // 「生成一次」：让当前选中角色(全部/我=用当前角色)真写一篇日记并存进板块，完成后刷新列表。优先走角色自己的通道。
  const [genning, setGenning] = useState(false);
  const [genMsg, setGenMsg] = useState('');
  const handleGenerate = async () => {
    if (genning) return;
    const targetAi = (diaryView !== '__all__' && diaryView !== '__me__') ? diaryView : currentAiId;
    const conn = resolveRoleCreativeConn(targetAi);
    if (!conn) { setGenMsg('请先给这个角色配好自己的通道；日记不由系统AI代写'); setTimeout(() => setGenMsg(''), 4000); return; }
    setGenning(true); setGenMsg('');
    const r = await generateModuleEntry(targetAi, 'diary', conn);
    setGenning(false);
    if (r.ok) { await load(); } else { setGenMsg('生成失败：' + (r.msg || '')); setTimeout(() => setGenMsg(''), 4000); }
  };

  const save = async () => {
    if (!title.trim() || !content.trim()) return;
    if (!parseDiaryDate(entryDate)) { setSaveErr('请选择一个有效的日记日期，过去或将来的日期都可以。'); return; }
    if (!Number.isInteger(entryImportance) || entryImportance < 1 || entryImportance > 10) { setSaveErr('日记重要度请选择1到10。'); return; }
    setSaving(true);
    setSaveErr('');
    const diaryAi = (diaryView !== '__all__' && diaryView !== '__me__') ? diaryView : currentAiId;
    const { data: ins, error } = await supabase.from('diary_entries').insert({
      date: entryDate,
      importance: entryImportance,
      importance_source: 'user',
      title: title.trim(),
      content: content.trim(),
      author: 'user',
      ai_id: diaryAi,
    }).select('id');
    // 二九六批·根治板块保存静默丢(用户0721敏感数据向)：以前不看 error→网络抖一下 insert 失败也照样清空输入+显示已保存,
    // 你写的日记凭空没了还骗你存好了。现在失败就【保留你写的、不显示已保存、直接返回】,你看内容还在、按钮没变成功=知道要重试。
    // 八九五批·失败不再无声：按钮亮玫红「没存上」；九三三批·补一行原因
    if (error) { setSaving(false); setSaveErr(`没存上：${error.message || '网络或云端出错'}。你写的还在，稍后再点一次`); flashFail(); return; }
    // 板块内容进记忆(开关 boardToMemory)：写的日记顺手记一条简短记忆(标题/首句)，零 token、按 id 幂等
    boardMemory(diaryAi, 'diary_entries', (ins as any)?.[0]?.id, { title: title.trim(), content: content.trim() });
    setTitle('');
    setContent('');
    setEntryDate(bjDayKey());
    setEntryImportance(5);
    setShowForm(false);
    setSaving(false);
    flash();
    load();
  };

  // ── 自动日记（2026-07-12 第八十一批·用户点名"每天一篇自动写"）──
  // 开=把该角色的通道凭据交给服务器，每晚设定点后TA自己写一篇进日记本（App关着也写）；关=服务器停。
  const roleView = diaryView !== '__all__' && diaryView !== '__me__' ? diaryView : '';
  const [autoDiary, setAutoDiaryState] = useState<{ enabled: boolean; hour: number; lastDate?: string } | null>(null);
  const [adMsg, setAdMsg] = useState('');
  const [, refreshOutputSync] = useState(0);
  useEffect(() => subscribeRoleOutputBudgetSync(() => refreshOutputSync(value => value + 1)), []);
  useEffect(() => {
    if (!roleView) { setAutoDiaryState(null); return; }
    fetch(`/api/diary/auto?aiId=${encodeURIComponent(roleView)}`)
      .then((r) => r.json())
      .then((d) => setAutoDiaryState(d?.[roleView] || { enabled: false, hour: 22 }))
      .catch(() => setAutoDiaryState(null));
  }, [roleView]);
  const toggleAutoDiary = async () => {
    if (!roleView || !autoDiary) return;
    const next = !autoDiary.enabled;
    let body: any = { aiId: roleView, enabled: next, hour: autoDiary.hour ?? 22 };
    if (next) {
      const conn = resolveRoleCreativeConn(roleView);
      if (!conn) { setAdMsg('先给这个角色配好通道'); setTimeout(() => setAdMsg(''), 4000); return; }
      const r = roles.find((x) => x.id === roleView);
      const mainSystemPrompt = r ? await buildRoleSystemPrompt(r, { noEpochBump: true }).catch(() => '') : '';
      body = {
        ...body,
        baseUrl: conn.baseUrl,
        apiKey: conn.apiKey,
        model: conn.modelOverride || conn.model,
        roleName: r?.name || '',
        systemPrompt: r ? buildRoleIdentityForFeature(r, useAppStore.getState().userProfile, 4000) : '',
        mainConversationKey: conversationKeyFor(roleView, null),
        mainSystemPrompt,
      };
    }
    try {
      const d = await (await fetch('/api/diary/auto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
      if (d?.ok) setAutoDiaryState({ ...autoDiary, enabled: next });
      else { setAdMsg(d?.error || '没成功'); setTimeout(() => setAdMsg(''), 4000); }
    } catch { setAdMsg('服务器没接到，稍后再试'); setTimeout(() => setAdMsg(''), 4000); }
  };

  const toggleLock = async (entry: DiaryRow) => {
    await supabase.from('diary_entries').update({ is_locked: !entry.is_locked }).eq('id', entry.id);
    load();
  };

  const deleteEntry = async (id: number) => {
    await supabase.from('diary_entries').delete().eq('id', id);
    load();
  };

  const tryUnlock = (id: number) => {
    if (lockPw === '0000') {
      setLockedView((prev) => ({ ...prev, [id]: true }));
      setUnlockingId(null);
      setLockPw('');
    }
  };

  const roleNameForDiary = roles.find((r) => r.id === ((diaryView !== '__all__' && diaryView !== '__me__') ? diaryView : currentAiId))?.name || '角色';

  // 内容主题划分：像记忆中心 tab，按内容(免token本地分)。锁定的日记只用标题参与分类，不读正文。
  const themeOf = (e: DiaryRow) => classifyTheme(e.is_locked ? e.title : `${e.title} ${e.content}`);
  const themeCounts = entries.reduce((acc, e) => { const t = themeOf(e); acc[t] = (acc[t] || 0) + 1; return acc; }, {} as Record<string, number>);
  const activeThemes = CONTENT_THEMES.filter((t) => themeCounts[t.id] > 0);
  // 一七八批·三分类：先按 普通/私密 筛，再按内容主题筛
  const kindOf = (e: DiaryRow) => (isPrivateEntry(e) ? 'private' : 'normal');
  const normalCount = entries.filter((e) => kindOf(e) === 'normal').length;
  const privateCount = entries.length - normalCount;
  const byKind = kind === 'all' ? entries : entries.filter((e) => kindOf(e) === kind);
  const visible = theme === 'all' ? byKind : byKind.filter((e) => themeOf(e) === theme);

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center">
        <Loader2 className="animate-spin text-accent/50" size={24} />
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-5 space-y-4">
      <EditorialHeader
        kicker="Dear Diary"
        title="日记本"
        icon={<BookOpen size={22} className="text-peach shrink-0" strokeWidth={1.8} />}
        subtitle={diaryView === '__all__' ? '所有人的日记' : diaryView === '__me__' ? `${userProfile.name || '我'}的日记` : `${roleNameForDiary}的日记`}
        focusValue={entries.length}
        focusLabel="entries"
        controls={<>
            <button
              onClick={() => setPickerOpen(true)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-white/70 dark:bg-[#2a2825]/70 text-[12px] text-brown shadow-sm active:scale-[0.98] transition min-w-0 max-w-[40vw]"
              title="看谁的日记"
            >
              {diaryView === '__all__'
                ? <RoleAvatar group color="#c8a470" size={18} />
                : diaryView === '__me__'
                  ? <RoleAvatar name={userProfile.name || '我'} avatar={userProfile.avatar} size={18} />
                  : <RoleAvatar name={roles.find((r) => r.id === diaryView)?.name} color={roles.find((r) => r.id === diaryView)?.color} avatar={roles.find((r) => r.id === diaryView)?.avatar} size={18} />}
              <span className="font-medium truncate">{diaryView === '__all__' ? '全部' : diaryView === '__me__' ? (userProfile.name || '我') : (roles.find((r) => r.id === diaryView)?.name || '全部')}</span>
              <span className="text-brown-light/35 shrink-0">⌄</span>
            </button>
          <div className="flex items-center gap-2">
            <button onClick={handleGenerate} disabled={genning} className="p-2 rounded-xl text-brown-light/40 hover:text-peach hover:bg-peach/5 transition-all disabled:opacity-40" title="让 TA 生成一篇日记">
              {genning ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
            </button>
            <button onClick={() => { handleRefresh(); window.dispatchEvent(new Event('viz-refresh')); }} title="刷新" className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /></button>
            <button
              onClick={() => setShowForm(!showForm)}
              title="手动添加"
              className="p-2 rounded-xl bg-white/60 dark:bg-white/10 backdrop-blur-md border border-white/40 dark:border-white/10 shadow-sm text-brown-light/40 hover:text-peach active:opacity-75 transition-all"
            >
              {showForm ? <X size={16} /> : <Plus size={16} />}
            </button>
          </div>
        </>}
      />
      {genMsg && <div className="text-[11px] text-rose-warm/80 px-1 -mt-2">{genMsg}</div>}

      {roleView && roleOutputBudgetSyncFailed(roleView) && <p className="text-[11px] text-rose-warm/80" role="status">
        日记输出设置还没有同步完成。<button className="underline" onClick={() => {
          void retryRoleOutputBudgetSync(roleView);
        }}>重试同步</button>
      </p>}
      {/* 每天自动写一篇（选中具体角色时才显示）：脚注式一行，点开关切换 */}
      {roleView && autoDiary && (
        <button onClick={toggleAutoDiary} className="w-full flex items-center gap-2.5 text-left active:scale-[0.995] transition-transform px-0.5">
          <BookOpen size={12} className="text-peach/60 shrink-0" strokeWidth={1.6} />
          <span className="font-serif text-[11.5px] text-brown-light/50 truncate">
            {autoDiary.enabled
              ? `每天自动写日记并记心情：开着（每晚${autoDiary.hour ?? 22}点后同一轮完成${autoDiary.lastDate ? `·最近写于 ${autoDiary.lastDate}` : ''}）`
              : '每天自动写日记并记心情：关着——点这里开启，一轮生成同时更新日记本和心情日历'}
          </span>
          <span className="flex-1 h-px bg-gradient-to-r from-brown-light/15 to-transparent" />
          <span className={`shrink-0 w-9 h-5 rounded-full relative transition-colors ${autoDiary.enabled ? 'bg-peach/70' : 'bg-brown-light/25'}`}>
            <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${autoDiary.enabled ? 'left-[18px]' : 'left-0.5'}`} />
          </span>
        </button>
      )}
      {adMsg && <div className="text-[11px] text-rose-warm/80 px-1">{adMsg}</div>}

      <RolePickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="看谁的日记"
        options={[
          { id: '__all__', name: '全部', color: '#c8a470', group: true },
          { id: '__me__', name: userProfile.name || '我', avatar: userProfile.avatar },
          ...roles,
        ]}
        value={diaryView}
        onSelect={(id) => setPageRoleView('diary', id)}
      />


      <ModuleSummary
        module="diary"
        moduleName="日记"
        aiId={(diaryView !== '__all__' && diaryView !== '__me__') ? diaryView : undefined}
        generatePrompt="[指令-生成摘要]读取diary_entries全部记录。统计各author的数量和百分比（author以数据里实际出现的为准逐一列出：可能是各角色的id，user=用户本人，不要假设只有companion/user两种）。200字内概括日记的主要主题和情感趋势。列出最近5篇的标题和日期。估算总token数(每篇约80tokens)。UPSERT到module_summaries(module='diary')：summary,stats,latest_items,token_estimate,updated_at=NOW()。做完告诉我。"
      />

      {roleView && <MemoryContinuitySettings1107 key={`memory-continuity:${roleView}`} roleId={roleView} roleName={roleNameForDiary} />}
      {/* 一七八批·日记三分类：普通/私密筛选 + doi日记入口（doi=做了才写，独立带锁页面） */}
      {/* 一一四一批：分类筛选从描边胶囊降为安静文字钮——和下面的栏目 tab 融成一个筛选台，
          两层 pill 不再互相打架；doi 入口是跳页导航，保留描边affordance */}
      <div className="flex items-center gap-4 flex-wrap px-0.5">
        {([['all', '全部', entries.length], ['normal', '普通', normalCount], ['private', '私密', privateCount]] as const).map(([id, label, n]) => (
          <button
            key={id}
            onClick={() => setKind(id)}
            className={`text-[11px] tracking-[0.04em] transition-colors active:scale-95 ${
              kind === id ? 'text-brown dark:text-[#f2ead9] font-medium' : 'text-brown-light/45 hover:text-brown-light/70'
            }`}
          >
            {label}<span className={`ml-1 text-[9.5px] font-mono ${kind === id ? 'text-accent/80' : 'opacity-50'}`}>{n}</span>
          </button>
        ))}
        <button
          onClick={() => setPage('doi')}
          className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] border border-rose-warm/30 text-rose-warm/80 active:scale-95 transition-all"
          title="加密手记（独立带锁页面 · doi日记）"
        >
          <Lock size={10} /> 加密手记 ›
        </button>
      </div>

      {/* 内容主题（免token本地划分）—— 栏目式文字 tab + 细金下划线 */}
      <DiaryEntrySearch key={`diary-search:${diaryView}`} view={diaryView} ready={!loading} onSelect={row => {
        if (keyRef.current !== cacheKey) return;
        listSequence.current++; // 已定位旧日记：此前同视角的列表刷新不能把它撤走。
        setTheme('all'); setKind('all');
        setEntries(current => [row, ...current.filter(entry => entry.id !== row.id)]);
        setExpanded(row.id); setSearchScrollId(row.id);
      }} />

      {activeThemes.length > 0 && (
        <div className="border-b border-brown-light/12 dark:border-brown-light/10">
          <div className="flex items-center gap-5 overflow-x-auto -mb-px pb-px">
            <button
              onClick={() => setTheme('all')}
              className={`relative shrink-0 pb-2.5 text-[12.5px] tracking-[0.05em] transition-colors ${theme === 'all' ? 'text-brown font-medium' : 'text-brown-light/45 hover:text-brown-light/70'}`}
            >
              全部 <span className="text-[10px] text-brown-light/30 font-mono">{entries.length}</span>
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
        <div className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/50 dark:bg-[#1c1a17]/45 backdrop-blur-sm p-4 space-y-3.5 animate-fade-in">
          <label className="flex items-center gap-3 text-[11px] text-brown-light/55">
            <span className="shrink-0">日记日期</span>
            <input type="date" aria-label="日记日期" value={entryDate} disabled={saving} onChange={e => setEntryDate(e.target.value)}
              className="min-w-0 flex-1 bg-transparent text-brown outline-none" />
          </label>
          <label className="flex items-center gap-3 text-[11px] text-brown-light/55">
            <span className="shrink-0">重要度 {entryImportance}/10</span>
            <input type="range" aria-label="日记重要度" min="1" max="10" step="1" value={entryImportance} disabled={saving}
              onChange={e => setEntryImportance(Number(e.target.value))} className="min-w-0 flex-1 accent-accent" />
          </label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="今天想写下的标题…"
            className="w-full bg-transparent border-b border-brown-light/15 dark:border-brown-light/12 pb-2 font-serif text-[15px] text-brown placeholder-brown-light/30 focus:outline-none focus:border-accent/40 transition-colors"
          />
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="亲爱的日记，今天…"
            className="w-full bg-transparent font-serif text-[13.5px] text-brown placeholder-brown-light/30 border-none resize-none focus:outline-none leading-[1.9] h-40"
          />
          {saveErr && <div className="text-[11px] text-rose-warm/85 font-serif">{saveErr}</div>}
          <button
            onClick={save}
            disabled={saving || !title.trim() || !content.trim()}
            className={`w-full py-2.5 bg-brown text-cream rounded-xl text-[13px] font-medium tracking-[0.08em] disabled:opacity-40 active:scale-[0.99] transition ${saved ? savedClass : failed ? failClass : ''}`}
          >
            {failed ? '没存上，再点一次' : saved ? '已收好 ✓' : saving ? '收纳中…' : '写进日记本'}
          </button>
        </div>
      )}

      {/* 一一四〇批：手搓分节眉/空态收编进公共组件 */}
      {visible.length === 0 && (
        <EmptyState en="Blank Page" zh={entries.length === 0 ? '还没有写下第一篇日记' : '这一栏暂时是空的'} />
      )}

      <div className="space-y-4">
        {visible.map((entry) => {
          const isLocked = entry.is_locked && !lockedView[entry.id];
          const d = parseDiaryDate(entry.date) || bjShift(Date.parse(entry.created_at));
          const rating = diaryImportance(entry);
          return (
            <article id={`diary-entry-${entry.id}`} key={entry.id} className="relative rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm px-4 pt-3.5 pb-4">
              {/* 优雅的日期眉：大写日号 + 年月 + 星期/英文月 */}
              <div className="flex items-center gap-3 pb-3 mb-3 border-b border-brown-light/12 dark:border-brown-light/10">
                <span className="font-display text-[2rem] leading-none text-brown/85" style={{ fontVariantNumeric: 'tabular-nums' }}>{String(d.getUTCDate()).padStart(2, '0')}</span>
                <div className="flex flex-col leading-tight min-w-0">
                  <span className="font-serif text-[11.5px] text-brown-light/60">{d.getUTCFullYear()} 年 {d.getUTCMonth() + 1} 月</span>
                  <span className="text-[9px] text-brown-light/35 tracking-[0.18em] uppercase font-display mt-0.5">{WD[d.getUTCDay()]} · {EN_MON[d.getUTCMonth()]}</span>
                </div>
                <span className={`ml-auto w-1.5 h-1.5 rounded-full shrink-0 ${entry.author === 'user' ? 'bg-rose-warm' : 'bg-lavender'}`} title={entry.author === 'user' ? (userProfile.name || '我') : '角色'} />
                <button
                  onClick={() => toggleLock(entry)}
                  className="text-brown-light/25 hover:text-brown-light/55 transition-colors p-1 shrink-0"
                  title={entry.is_locked ? '已上锁' : '点此上锁'}
                >
                  {entry.is_locked ? <Lock size={13} /> : <Unlock size={13} />}
                </button>
                {!entry.is_locked && (
                  <TwoTapDelete variant="x" onConfirm={() => deleteEntry(entry.id)} title="删除这篇日记" armedTitle="再点一次，这篇就真删了" />
                )}
              </div>
              <h3 className="font-serif text-[15px] text-brown mb-2 leading-snug">
                {isPrivateEntry(entry) && (
                  <span className="inline-flex items-center gap-0.5 mr-1.5 px-1.5 py-0.5 rounded-full bg-lavender/15 text-lavender text-[9px] align-middle"><Lock size={8} /> 私密</span>
                )}
                {displayTitle(entry.title)}
              </h3>
              <div className="mb-2 text-[10px] text-brown-light/45" title={rating.explicit ? (rating.source === 'role' ? '角色写作时的评级' : '你设置的重要度') : '这篇没有记录评级，以中等重要度显示'}>
                重要度 {rating.value}/10 · {rating.source === 'role' ? '角色' : rating.source === 'user' ? '你设置' : '默认'}
              </div>
              {isLocked ? (
                unlockingId === entry.id ? (
                  <div className="flex items-center gap-2 mt-2 border-b border-brown-light/15 pb-2">
                    <Lock size={12} className="text-brown-light/35 shrink-0" />
                    <input
                      type="password"
                      value={lockPw}
                      onChange={(e) => setLockPw(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && tryUnlock(entry.id)}
                      placeholder="输入密码查看"
                      className="flex-1 bg-transparent text-[13px] text-brown placeholder-brown-light/30 outline-none"
                      autoFocus
                    />
                    <button
                      onClick={() => tryUnlock(entry.id)}
                      className="text-[12px] text-accent-dim dark:text-accent shrink-0"
                    >
                      解锁
                    </button>
                  </div>
                ) : (
                  <p
                    onClick={() => setUnlockingId(entry.id)}
                    className="font-serif text-[12.5px] text-brown-light/35 cursor-pointer flex items-center gap-1.5 mt-1"
                  >
                    <Lock size={11} /> {isPrivateEntry(entry) ? '这篇TA想先自己收着（实在想看，点击输密码）' : '内容已锁定，点击输入密码查看'}
                  </p>
                )
              ) : (
                <p
                  onClick={() => setExpanded(expanded === entry.id ? null : entry.id)}
                  className={`font-serif text-[13.5px] text-brown/85 leading-[1.9] cursor-pointer whitespace-pre-wrap ${
                    expanded === entry.id ? '' : 'line-clamp-3'
                  }`}
                >
                  {entry.content}
                </p>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
