import { useState, useEffect, useCallback, useRef } from 'react';
import { bjDayIndex, bjWeekday, BJ_OFFSET_MS } from '../utils/bjTime.ts';
import { HeartHandshake, Plus, Check, RefreshCw, Loader2, Clock } from 'lucide-react';
import { EditorialHeader } from '../components/EditorialHeader';
import { TwoTapDelete } from '../components/TwoTapDelete';
import { supabase } from '../utils/supabase';
import { getCache, setCache } from '../utils/dataCache';
import { useRoleView, RoleViewPicker } from '../components/RoleViewPicker';
import { useAppStore } from '../stores/appStore';
import { Expl } from '../components/Expl';
import { boardMemory } from '../utils/memoryService';
import { useSaveFlash } from '../utils/useSaveFlash';
import { StarlightConstellation } from '../components/StarlightConstellation';

// 牵挂中心：name用 [牵挂:...] 记下的、跟ta有关搁在心上的事；也可手动加。到点会在聊天里软性带回一次。
interface Concern { id: number; ai_id: string; content: string; due_at: string | null; status: string; surfaced_at: string | null; surface_count: number; created_at: string }

// 常见中文相对时间→due_at（ISO）。够用即可：认不出返回 null（调用方会把原话缀进内容不丢）。
function parseCasualWhen(s: string): string | null {
  const t = String(s || '').trim(); if (!t) return null;
  // 三五〇〇批：口径=北京日历(原设备本地)。北京日序×86400000=UTC午夜承载，中午12点=承载+12h−8h偏移。
  const todayIdx = bjDayIndex();
  const noonOf = (idx: number) => new Date(idx * 86400000 + 12 * 3600000 - BJ_OFFSET_MS).toISOString();
  const plus = (days: number) => noonOf(todayIdx + days);
  if (/今天|今晚|待会|等下|一会/.test(t)) return plus(0);
  if (/大后天/.test(t)) return plus(3);   // 必须排在"后天"之前——"大后天"含子串"后天"
  if (/后天/.test(t)) return plus(2);
  if (/明天|明早|明晚/.test(t)) return plus(1);
  // 这周末=最近的周六；今天就是周末(周六/周日)时指"今天/明天这个周末"而不是跳到下周
  if (/这周末|本周末|周末|这个?周末/.test(t)) { const dow = bjWeekday(); return plus(dow === 6 || dow === 0 ? 0 : 6 - dow); }
  if (/下周|下个?星期|下个?礼拜/.test(t)) return plus(7);
  if (/下个?月/.test(t)) { const d = new Date(todayIdx * 86400000); d.setUTCMonth(d.getUTCMonth() + 1); return noonOf(Math.floor(d.getTime() / 86400000)); }
  const dm = t.match(/(\d+)\s*天后/); if (dm) return plus(Math.min(3650, parseInt(dm[1])));
  const wm = t.match(/(\d+)\s*(周|星期|礼拜)后/); if (wm) return plus(Math.min(520, parseInt(wm[1])) * 7);
  const iso = t.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/); // 直接填日期
  if (iso) { const ms = Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])); if (!isNaN(ms)) return noonOf(Math.floor(ms / 86400000)); }
  return null;
}
function dueLabel(due: string | null): string {
  if (!due) return '没准儿哪天';
  const t = new Date(due).getTime(); if (isNaN(t)) return '';
  const days = Math.round((t - Date.now()) / 86400000);
  if (days > 1) return `还有约 ${days} 天`;
  if (days === 1) return '大概明天';
  if (days === 0) return '就这两天';
  if (days === -1) return '昨天';
  return `${-days} 天前`;
}

export function ConcernsPage() {
  const { aiFilter, viewAiId } = useRoleView('concerns');
  const currentAiId = useAppStore((s) => s.currentAiId);
  const setPage = useAppStore((s) => s.setPage);
  const on = useAppStore((s) => s.companionConcerns);
  const cacheKey = `concerns-${viewAiId}`;
  const [items, setItems] = useState<Concern[]>(() => getCache<Concern[]>(cacheKey) ?? []);
  const [loading, setLoading] = useState(!getCache<Concern[]>(cacheKey));
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [newText, setNewText] = useState('');
  const [newWhen, setNewWhen] = useState('');
  const addFlash = useSaveFlash(); // 八九五批：保存失败可见化
  const [addErr, setAddErr] = useState('');
  // 九三三批·迟到响应闸：快速来回切角色时，上一位的慢响应只写缓存不再上屏（同八九六批doi口径，全页推开）
  const keyRef = useRef(cacheKey);
  keyRef.current = cacheKey;

  const load = useCallback(async () => {
    const key = cacheKey;
    let q = supabase.from('concerns').select('*');
    if (aiFilter) q = q.eq('ai_id', aiFilter);
    const { data, error } = await q.order('status', { ascending: true }).order('due_at', { ascending: true, nullsFirst: false }).limit(200);
    if (error) {
      // 四〇八批：网络/RLS失败不是“牵挂为0”。保留缓存与屏幕上的旧内容，明确给重试入口，
      // 不能再用空数组覆盖缓存，让用户误以为已经保存的牵挂全被删了。
      if (keyRef.current === key) {
        setLoadError('这次没读到牵挂，先保留上次看到的内容。点刷新再试');
        setLoading(false);
      }
      return;
    }
    const rows = (data || []) as Concern[];
    setCache(key, rows);
    if (keyRef.current === key) { setItems(rows); setLoadError(''); setLoading(false); }
  }, [aiFilter, cacheKey]);

  useEffect(() => {
    const cached = getCache<Concern[]>(cacheKey);
    if (cached) { setItems(cached); setLoading(false); }
    else { setItems([]); setLoading(true); } // 九三三批·换角色串台修：没缓存就先清屏进加载态，不再挂着上一位的
    void load(); // 缓存只负责瞬显；后台总要核对真库，旧空缓存也能自动恢复。
  }, [cacheKey, load]);

  const handleRefresh = async () => { setRefreshing(true); await load(); setTimeout(() => setRefreshing(false), 400); };

  const add = async () => {
    const content = newText.trim(); if (!content) return;
    // 二〇四批：「大概什么时候」原来 insert 时被整个丢弃（用户填了时间却静默不写库、到点也提醒不了）。
    // 常见相对说法解析成 due_at；解析不出的（如"等他有空"）就把原话缀进内容，至少看得见、不丢。
    const when = newWhen.trim();
    const parsed = parseCasualWhen(when);
    // 先给后缀留位再截断，别把"（大概：…）"截成半个（如 "…（大概：明"）
    const suffix = (when && !parsed) ? `（大概：${when}）` : '';
    const finalContent = suffix ? content.slice(0, Math.max(0, 200 - suffix.length)) + suffix : content.slice(0, 200);
    // 「全部角色」视图下手动添加：归到当前角色名下（体检M2：以前硬编码给name，其他板块都是这么做的）
    const owner = aiFilter || currentAiId;
    setAddErr('');
    const { data: inserted, error } = await supabase.from('concerns')
      .insert({ ai_id: owner, content: finalContent, status: 'active', due_at: parsed }).select('id');
    // 八九五批·失败保留你填的并亮出来（同二九六口径）；九三三批·补一行原因
    if (error) { setAddErr(`没存上：${error.message || '网络或云端出错'}。你填的还在，稍后再点一次`); addFlash.flashFail(); return; }
    boardMemory(owner, 'concerns', (inserted as any)?.[0]?.id, { content: finalContent, target_date: parsed });
    setNewText(''); setNewWhen(''); setShowAdd(false); await load();
  };
  const markDone = async (id: number) => { await supabase.from('concerns').update({ status: 'done' }).eq('id', id); await load(); };
  const reactivate = async (id: number) => { await supabase.from('concerns').update({ status: 'active', surfaced_at: null, surface_count: 0 }).eq('id', id); await load(); };
  const del = async (id: number) => { await supabase.from('concerns').delete().eq('id', id); await load(); };

  const active = items.filter((i) => i.status === 'active');
  const rest = items.filter((i) => i.status !== 'active');

  return (
    <div className="h-full overflow-y-auto">
      <div className="px-5 pt-3 pb-8 space-y-5">
        {/* 九九〇批：原「动作行+刊头」双层结构合并成全站统一 EditorialHeader（正是该组件注释里点名要取代的老样式） */}
        <EditorialHeader
          kicker="On My Mind"
          title="牵挂"
          icon={<HeartHandshake size={20} className="text-brown-light/45" strokeWidth={1.3} />}
          subtitle="他替你搁在心上的事"
          focusValue={active.length}
          focusLabel="on mind"
          controls={<>
            <RoleViewPicker pageKey="concerns" />
            <button onClick={() => setShowAdd((v) => !v)} className="p-2 rounded-xl bg-white/60 dark:bg-white/10 backdrop-blur-md border border-white/40 dark:border-white/10 shadow-sm text-brown-light/40 hover:text-accent active:opacity-75 transition-all" title="手动加一件"><Plus size={16} /></button>
            <button onClick={handleRefresh} title="刷新" className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /></button>
          </>}
        />

        <StarlightConstellation
          items={[
            { id: 'active', label: '仍在牵挂', value: active.length, color: '#bf8568', children: active.slice(0, 5).map((item) => ({ id: item.id, label: '牵挂原件', value: 1, detail: item.content })) },
            { id: 'rest', label: '已经放下', value: rest.length, color: '#9baa90', children: rest.slice(0, 5).map((item) => ({ id: item.id, label: '牵挂原件', value: 1, detail: item.content })) },
          ]}
          center={items.length}
          centerSub="当前加载 · 最多200条"
          accent="#bf8568"
          compact
          loading={loading}
          ariaLabel="牵挂的Fall星群概览"
        />

        {!on && (
          <div className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm px-4 py-3.5 space-y-2">
            <div className="text-[11.5px] text-brown font-serif">牵挂功能现在关着</div>
            <Expl label="查看如何开启与使用">到 <button onClick={() => setPage('settings')} className="text-accent-dim dark:text-accent underline underline-offset-2">设置 → 记忆与缓存</button> 打开「牵挂与惦记」，角色才会主动记下、并在到时候的聊天里软性带回（对所有角色生效）。这里你随时可以手动加、手动完成。</Expl>
          </div>
        )}

        {loadError && (
          <button
            type="button"
            onClick={handleRefresh}
            className="w-full rounded-2xl border border-amber/25 bg-amber/8 px-4 py-3 text-left text-[11px] leading-relaxed text-brown-light/75"
          >
            {loadError} · 重新读取
          </button>
        )}

        {showAdd && (
          <div className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/50 dark:bg-[#1c1a17]/45 backdrop-blur-sm p-4 space-y-3 animate-fade-in">
            <input value={newText} onChange={(e) => setNewText(e.target.value)} placeholder="他惦记着的一件事…" className="w-full bg-transparent border-b border-brown-light/15 dark:border-brown-light/12 pb-2 font-serif text-[14px] text-brown placeholder-brown-light/30 focus:outline-none focus:border-accent/40 transition-colors" autoFocus />
            <input value={newWhen} onChange={(e) => setNewWhen(e.target.value)} placeholder="大概什么时候（选填，如 明天 / 这周末）" className="w-full bg-transparent font-serif text-[12px] text-brown-light placeholder-brown-light/30 focus:outline-none" />
            {addErr && <div className="text-[11px] text-rose-warm/85 font-serif">{addErr}</div>}
            <button onClick={add} disabled={!newText.trim()} className={`w-full py-2.5 bg-brown text-cream rounded-xl text-[13px] font-medium tracking-[0.08em] disabled:opacity-40 active:scale-[0.99] transition ${addFlash.failed ? addFlash.failClass : ''}`}>{addFlash.failed ? '没存上，再点一次' : '记下'}</button>
          </div>
        )}

        {loading ? (
          <div className="py-16 flex items-center justify-center"><Loader2 size={22} className="animate-spin text-accent/50" /></div>
        ) : items.length === 0 ? (
          <div className="text-center py-14">
            <div className="text-[10px] text-brown-light/40 tracking-[0.28em] uppercase font-display">Nothing Yet</div>
            <p className="font-serif text-[13px] text-brown-light/40 mt-2">还没有牵挂</p>
          </div>
        ) : (
          <div className="space-y-5">
            {active.length > 0 && (
              <div className="space-y-3">
                {active.map((c) => (
                  <article key={c.id} className="relative rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm px-4 py-3.5 flex items-start gap-3 group">
                    <button onClick={() => markDone(c.id)} title="放下了 / 已了却" className="mt-0.5 w-5 h-5 rounded-full border border-brown-light/30 dark:border-brown-light/25 flex items-center justify-center shrink-0 text-brown-light/40 hover:border-accent/50 hover:bg-accent/5 hover:text-accent-dim dark:hover:text-accent transition-colors">
                      <Check size={12} />
                    </button>
                    <div className="flex-1 min-w-0">
                      <p className="font-serif text-[13.5px] text-brown/90 leading-[1.85]">{c.content}</p>
                      <div className="flex items-center gap-2 mt-1.5 text-[10px] text-brown-light/40">
                        <span className="flex items-center gap-1"><Clock size={9} /> {dueLabel(c.due_at)}</span>
                        {c.surface_count > 0 && <span className="text-brown-light/30">· 提起过 {c.surface_count} 次</span>}
                      </div>
                    </div>
                    {/* 一一四〇批：手搓分节眉/空态收编进公共组件 */}
                    <TwoTapDelete onConfirm={() => del(c.id)} />
                  </article>
                ))}
              </div>
            )}
            {rest.length > 0 && (
              <div className="border-t border-brown-light/12 dark:border-brown-light/10 pt-4 space-y-1">
                <div className="text-[10px] text-brown-light/40 tracking-[0.2em] uppercase font-display mb-1.5">Let Go</div>
                <div className="divide-y divide-brown-light/10 dark:divide-brown-light/[0.08]">
                  {rest.map((c) => (
                    <div key={c.id} className="flex items-center gap-2 py-2.5">
                      <span className="font-serif text-[12.5px] text-brown-light/45 line-through flex-1 truncate">{c.content}</span>
                      <button onClick={() => reactivate(c.id)} className="text-[10px] text-accent-dim/70 dark:text-accent/70 hover:text-accent-dim dark:hover:text-accent shrink-0">重新惦记</button>
                      <TwoTapDelete onConfirm={() => del(c.id)} size={12} />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
