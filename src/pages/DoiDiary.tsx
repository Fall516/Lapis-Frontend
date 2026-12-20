import { useState, useEffect, useRef } from 'react';
import { bjShift } from '../utils/bjTime.ts';
import { Lock, Plus, X, RefreshCw, ArrowLeft } from 'lucide-react';
import { TwoTapDelete } from '../components/TwoTapDelete';
import { EmptyState } from '../components/EmptyState';
import { getCache, setCache } from '../utils/dataCache';
import { supabase } from '../utils/supabase';
import { boardMemory } from '../utils/memoryService';
import { useAppStore } from '../stores/appStore';
import { EditorialHeader } from '../components/EditorialHeader';
import { ModuleSummary } from '../components/ModuleSummary';
import { RoleViewPicker, useRoleView } from '../components/RoleViewPicker';
import { GenerateOnceButton } from '../components/GenerateOnceButton';
import { DiaryPassChange } from '../components/DiaryPassChange';
import { useSaveFlash } from '../utils/useSaveFlash';

// 九三二批：密码不再硬编码在源码里——收进 appStore.diaryPassCode（与人格空间带锁日记共用一把，
// 默认沿用旧值防老用户被锁死，解锁态里可改）。

// 日期眉用：中文星期 + 英文月份缩写（纯展示，免依赖）
const WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const EN_MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

interface DoiRow {
  id: number;
  date: string;
  content: string;
  improvements: string | null;
  created_at: string;
}

export function DoiDiary() {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const diaryPassCode = useAppStore((s) => s.diaryPassCode) || '0000'; // 旧备份恢复来的档没这字段→回落旧密码
  const { aiFilter, viewAiId } = useRoleView('doi');
  const cacheKey = `doi-diary-${viewAiId}`;
  const { saved, failed, flash, flashFail, savedClass, failClass } = useSaveFlash();
  const [unlocked, setUnlocked] = useState(false);
  const [password, setPassword] = useState('');
  const [entries, setEntries] = useState<DoiRow[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [content, setContent] = useState('');
  const [improvements, setImprovements] = useState('');
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [saveErr, setSaveErr] = useState(''); // 九三三批：失败除了按钮变色，再给一行原因
  // 八九六批：load 过期响应闸——快速来回切角色时，先发的旧请求可能后返回，
  // 若不设闸会把 A 角色的私密记录盖进 B 角色的视图（本页带锁，串台=隐私事故）。
  const loadSeq = useRef(0);
  // 六四〇〇批：请求序号只能拦住“后来又发起了请求”的旧响应。若新角色已有缓存，
  // 切换后不会发请求，旧角色的在途响应仍会保有最新序号；再用请求发起时的角色键复核，
  // 才能覆盖“切到缓存角色”这条隐私时序。
  const keyRef = useRef(cacheKey);
  keyRef.current = cacheKey;

  const load = async () => {
    const seq = ++loadSeq.current;
    const key = cacheKey;
    let q = supabase.from('doi_diary').select('*');
    if (aiFilter) q = q.eq('ai_id', aiFilter);
    // 九三〇批：补 limit（此前全表拉取+整包进本机缓存，年头久了每次进页都拖全史）。
    // 300条≈数年的量，口径与全站列表页 20~300 的惯例一致。
    const { data } = await q.order('created_at', { ascending: false }).limit(300);
    if (data && seq === loadSeq.current) {
      if (keyRef.current !== key) return;
      setEntries(data);
      setCache(cacheKey, data);
    }
  };

  useEffect(() => {
    if (!unlocked) return;
    const cached = getCache<DoiRow[]>(cacheKey);
    if (cached && cached.length > 0) {
      setEntries(cached); // 缓存命中：沿用旧口径，不打网络（手动刷新才重取）
    } else {
      // 八九六批：切到没缓存的角色先清屏再取数——以前上一位角色的私密记录
      // 会一直挂在屏幕上直到网络返回，等于把 A 的带锁日记亮给 B 的视图看。
      setEntries([]);
      load();
    }
  }, [unlocked, viewAiId]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const save = async () => {
    if (!content.trim()) return;
    setSaving(true);
    setSaveErr('');
    const { data: ins, error } = await supabase.from('doi_diary').insert({
      content: content.trim(),
      improvements: improvements.trim() || null,
      ai_id: aiFilter || currentAiId,
    }).select('id');
    // 二九六批·失败保留你写的不假成功；八九五批·失败亮出来；九三三批·补一行原因
    if (error) { setSaving(false); setSaveErr(`没存上：${error.message || '网络或云端出错'}。你写的还在，稍后再点一次`); flashFail(); return; }
    boardMemory(aiFilter || currentAiId, 'doi_diary', (ins as any)?.[0]?.id, { content: content.trim() });
    setContent('');
    setImprovements('');
    setShowForm(false);
    setSaving(false);
    flash();
    load();
  };

  const remove = async (id: number) => {
    await supabase.from('doi_diary').delete().eq('id', id);
    load();
  };

  // ══ 上锁界面：编辑感封面（一枚锁 + 衬线题名 + hairline 输入 + 墨水按钮）══
  if (!unlocked) {
    const ok = password === diaryPassCode;
    return (
      <div className="h-full flex flex-col items-center justify-center px-8 relative">
        <button
          onClick={() => useAppStore.getState().goBack()}
          className="absolute top-4 left-4 p-1.5 rounded-lg text-brown-light/35 hover:text-brown active:scale-95 transition-all"
        >
          <ArrowLeft size={18} />
        </button>

        <div className="text-[10px] text-brown-light/70 dark:text-brown-light/40 tracking-[0.32em] uppercase font-display">Sealed Pages</div>
        <div className="mt-4 mb-1 w-14 h-14 rounded-full border border-rose-warm/25 flex items-center justify-center">
          <Lock size={22} className="text-rose-warm/60" strokeWidth={1.4} />
        </div>
        <h1 className="font-display text-[2rem] hero-title tracking-[0.04em] leading-none mt-3">加密手记</h1>
        <p className="font-serif text-[12px] text-brown-light/45 mt-2">这一册需要密码才能翻开</p>

        <div className="w-full max-w-[15rem] mt-7 flex items-center gap-2.5 border-b border-brown-light/20 dark:border-brown-light/15 pb-2.5">
          <Lock size={13} className="text-brown-light/35 shrink-0" strokeWidth={1.8} />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && ok) setUnlocked(true); }}
            placeholder="输入密码…"
            className="flex-1 min-w-0 bg-transparent text-[13.5px] text-center text-brown placeholder-brown-light/30 focus:outline-none"
            autoFocus
          />
        </div>
        <div className="h-5 mt-2">
          {password && !ok && <div className="text-[11px] text-rose-warm/80 font-serif">密码不对，再想想</div>}
        </div>
        <button
          onClick={() => { if (ok) setUnlocked(true); }}
          disabled={!ok}
          className="mt-1 px-8 py-2.5 bg-brown text-cream rounded-xl text-[13px] font-medium tracking-[0.14em] disabled:opacity-40 active:scale-[0.99] transition"
        >
          翻 开
        </button>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-5 space-y-5">
      <EditorialHeader
        kicker="Sealed Pages"
        title="加密手记"
        icon={<Lock size={22} className="text-rose-warm shrink-0" strokeWidth={1.8} />}
        subtitle="本机带锁独立加密随笔"
        focusValue={entries.length}
        focusLabel="entries"
        controls={<>
          <RoleViewPicker pageKey="doi" />
          <div className="flex items-center gap-2">
            <GenerateOnceButton moduleKey="doi" aiId={(viewAiId && viewAiId !== '__all__') ? viewAiId : currentAiId} onDone={load} title="让 TA 写一段" />
            <button onClick={() => { handleRefresh(); window.dispatchEvent(new Event('viz-refresh')); }} title="刷新" className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /></button>
            <button
              onClick={() => setShowForm(!showForm)}
              title="手动添加"
              className="p-2 rounded-xl bg-white/60 dark:bg-white/10 backdrop-blur-md border border-white/40 dark:border-white/10 shadow-sm text-brown-light/40 hover:text-rose-warm active:opacity-75 transition-all"
            >
              {showForm ? <X size={16} /> : <Plus size={16} />}
            </button>
            <button
              onClick={() => setUnlocked(false)}
              className="p-2 rounded-xl text-brown-light/30 hover:text-brown-light transition-colors"
              title="重新上锁"
            >
              <Lock size={16} />
            </button>
          </div>
        </>}
      />

      <ModuleSummary
        module="doi"
        moduleName="doi"
        aiId={(viewAiId && viewAiId !== '__all__') ? viewAiId : undefined}
        generatePrompt="[指令-生成摘要]读取doi_diary全部记录。统计总数和日期分布。150字内概括主要内容趋势和改进方向。列出最近3条的日期和简要。估算token数(每条约60tokens)。UPSERT到module_summaries(module='doi')：summary,stats,latest_items,token_estimate,updated_at=NOW()。做完告诉我。"
      />

      {showForm && (
        <div className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/50 dark:bg-[#1c1a17]/45 backdrop-blur-sm p-4 space-y-3.5 animate-fade-in">
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="这一次，想记下的…"
            className="w-full bg-transparent font-serif text-[13.5px] text-brown placeholder-brown-light/30 border-none resize-none focus:outline-none leading-[1.9] h-32"
            autoFocus
          />
          <textarea
            value={improvements}
            onChange={(e) => setImprovements(e.target.value)}
            placeholder="归档备注（选填）"
            className="w-full bg-transparent border-t border-brown-light/12 dark:border-brown-light/10 pt-3 font-serif text-[12.5px] text-brown-light placeholder-brown-light/30 border-x-0 border-b-0 resize-none focus:outline-none leading-[1.85] h-20"
          />
          {saveErr && <div className="text-[11px] text-rose-warm/85 font-serif">{saveErr}</div>}
          <button
            onClick={save}
            disabled={saving || !content.trim()}
            className={`w-full py-2.5 bg-brown text-cream rounded-xl text-[13px] font-medium tracking-[0.08em] disabled:opacity-40 active:scale-[0.99] transition ${saved ? savedClass : failed ? failClass : ''}`}
          >
            {failed ? '没存上，再点一次' : saved ? '已收好 ✓' : saving ? '收纳中…' : '收进这一册'}
          </button>
        </div>
      )}

      {/* 一一四〇批：手搓分节眉/空态收编进公共组件 */}
      {entries.length === 0 && (
        <EmptyState en="Blank Page" zh="还没有记录，翻开写下第一页" />
      )}

      <div className="space-y-4">
        {entries.map((entry) => {
          const d = bjShift(Date.parse(entry.date || entry.created_at));
          const valid = !isNaN(d.getTime());
          const isOpen = expanded === entry.id;
          return (
            <article key={entry.id} className="relative rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm px-4 pt-3.5 pb-4">
              {/* 优雅的日期眉：大写日号 + 年月 + 星期/英文月 */}
              <div className="flex items-center gap-3 pb-3 mb-3 border-b border-brown-light/12 dark:border-brown-light/10">
                {valid ? (
                  <>
                    <span className="font-display text-[2rem] leading-none text-brown/85" style={{ fontVariantNumeric: 'tabular-nums' }}>{String(d.getUTCDate()).padStart(2, '0')}</span>
                    <div className="flex flex-col leading-tight min-w-0">
                      <span className="font-serif text-[11.5px] text-brown-light/60">{d.getUTCFullYear()} 年 {d.getUTCMonth() + 1} 月</span>
                      <span className="text-[9px] text-brown-light/35 tracking-[0.18em] uppercase font-display mt-0.5">{WD[d.getUTCDay()]} · {EN_MON[d.getUTCMonth()]}</span>
                    </div>
                  </>
                ) : (
                  <span className="font-serif text-[12px] text-brown-light/50">{entry.date}</span>
                )}
                <span className="ml-auto w-1.5 h-1.5 rounded-full bg-rose-warm/70 shrink-0" title="私密" />
                <TwoTapDelete variant="x" onConfirm={() => remove(entry.id)} title="删除这条记录" armedTitle="再点一次，这条就真删了" />
              </div>
              <p
                onClick={() => setExpanded(isOpen ? null : entry.id)}
                className={`font-serif text-[13.5px] text-brown/85 leading-[1.9] cursor-pointer whitespace-pre-wrap ${isOpen ? '' : 'line-clamp-4'}`}
              >
                {entry.content}
              </p>
              {entry.improvements && isOpen && (
                <div className="mt-3.5 pt-3 border-t border-brown-light/12 dark:border-brown-light/10">
                  <div className="text-[9px] text-brown-light/40 tracking-[0.2em] uppercase font-display mb-1.5">Next Time</div>
                  <p className="font-serif text-[12.5px] text-brown-light leading-[1.85] whitespace-pre-wrap">{entry.improvements}</p>
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* 九三二批：解锁态里可改密码（与人格空间带锁日记共用一把） */}
      <DiaryPassChange />
    </div>
  );
}
