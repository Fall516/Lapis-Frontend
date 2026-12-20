import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, Coins, Loader2, Plus, RefreshCw, Sparkles, Trash2, X } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { NumInput } from '../components/NumInput';
import { supabase } from '../utils/supabase';
import { memInsert, updateMemory } from '../utils/memoryService';
import { generateModuleEntry, resolveRoleCreativeConn } from '../utils/summaryGen';
import { RoleViewPicker, useRoleView, ALL_ROLES_VIEW } from '../components/RoleViewPicker';
import {
  emptyWellSettings,
  freeDrawRemainingMs,
  loadWishingWellSettings,
  runWeeklyAutoWishes,
  saveWishingWellSettings,
  wishingWellWeekKey,
  WISHING_WELL_SETTINGS_EVENT,
  type RoleWellSettings,
  type WellSettings,
} from '../utils/wishingWellSchedule';

const CATEGORY = 'companion_wish_pool';
const SELF_WISHER_ID = '__wish_self__';

type WishType = 'free' | 'paid';
type WishStatus = 'pending' | 'approved' | 'rejected' | 'fulfilled';
type WishContextSource = 'chat-window' | 'no-chat-window' | 'legacy-unverified';

interface WishRecord {
  id: string;
  ownerId: string;
  type: WishType;
  text: string;
  probability: number;
  requestedCost: number;
  approvedCost: number;
  status: WishStatus;
  source: 'character' | 'manual';
  audienceRoleIds: string[];
  createdAt: string;
  approvedAt?: string;
  fulfilledAt?: string;
  fulfilledBy?: string;
  contextSource: WishContextSource;
  contextMessageCount: number;
}

interface WishRow { id: number | string; ai_id: string; content: string; created_at: string }
interface WishDraft { type: WishType; probability: string; cost: string; audience: string[] }
function parseWish(row: WishRow): WishRecord | null {
  try {
    const parsed = JSON.parse(String(row.content || '')) as Partial<WishRecord>;
    if (!parsed || typeof parsed !== 'object' || !parsed.text || !parsed.ownerId) return null;
    return {
      id: String(parsed.id || row.id), ownerId: String(parsed.ownerId),
      type: parsed.type === 'paid' ? 'paid' : 'free', text: String(parsed.text).slice(0, 180),
      probability: Math.max(1, Math.min(100, Number(parsed.probability) || 50)),
      requestedCost: Math.max(0, Math.floor(Number(parsed.requestedCost) || 0)),
      approvedCost: Math.max(0, Math.floor(Number(parsed.approvedCost ?? parsed.requestedCost) || 0)),
      status: ['pending', 'approved', 'rejected', 'fulfilled'].includes(String(parsed.status)) ? parsed.status as WishStatus : 'pending',
      source: parsed.source === 'manual' ? 'manual' : 'character',
      audienceRoleIds: Array.isArray(parsed.audienceRoleIds) ? parsed.audienceRoleIds.map(String) : [String(parsed.ownerId)],
      createdAt: String(parsed.createdAt || row.created_at), approvedAt: parsed.approvedAt, fulfilledAt: parsed.fulfilledAt, fulfilledBy: parsed.fulfilledBy,
      contextSource: parsed.contextSource === 'chat-window' || parsed.contextSource === 'no-chat-window' ? parsed.contextSource : 'legacy-unverified',
      contextMessageCount: Math.max(0, Math.floor(Number(parsed.contextMessageCount) || 0)),
    };
  } catch { return null; }
}

function displayDate(iso: string): string {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric' }) : '';
}

function toggleId(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

function initialWishDraft(wish: WishRecord): WishDraft {
  return {
    type: wish.type,
    probability: String(wish.probability || 50),
    cost: String(wish.requestedCost || 10),
    audience: wish.audienceRoleIds.length ? wish.audienceRoleIds : [wish.ownerId],
  };
}

export function WishingWellPage() {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const roles = useAppStore((s) => s.roles);
  const { viewAiId, aiFilter } = useRoleView('wishing-well');
  const roleId = viewAiId === ALL_ROLES_VIEW ? currentAiId : viewAiId;
  const role = roles.find((r) => r.id === roleId);
  const [rows, setRows] = useState<Array<WishRow & { wish: WishRecord }>>([]);
  const [settings, setSettings] = useState<WellSettings>(() => loadWishingWellSettings());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [manualText, setManualText] = useState('');
  const [manualType, setManualType] = useState<WishType>('free');
  const [manualProbability, setManualProbability] = useState('60');
  const [manualCost, setManualCost] = useState('10');
  const [manualAudience, setManualAudience] = useState<string[]>([]);
  const [manualOwner, setManualOwner] = useState<'self' | 'role'>('self');
  const [drafts, setDrafts] = useState<Record<string, WishDraft>>({});
  const [busy, setBusy] = useState<string>('');
  const [message, setMessage] = useState('');

  const updateSettings = useCallback((id: string, patch: Partial<RoleWellSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, [id]: { ...emptyWellSettings(), ...(prev[id] || {}), ...patch } };
      saveWishingWellSettings(next);
      return next;
    });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    let query = supabase.from('companion_memory').select('id, ai_id, content, created_at')
      .eq('category', CATEGORY).eq('archived', false).order('created_at', { ascending: false }).limit(300);
    if (aiFilter) query = query.eq('ai_id', aiFilter);
    const { data } = await query;
    const parsed = ((data || []) as WishRow[]).map((row) => ({ ...row, wish: parseWish(row) })).filter((row): row is WishRow & { wish: WishRecord } => !!row.wish);
    setRows(parsed);
    setLoading(false);
  }, [aiFilter]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const sync = () => {
      setSettings(loadWishingWellSettings());
      void load();
    };
    window.addEventListener(WISHING_WELL_SETTINGS_EVENT, sync);
    return () => window.removeEventListener(WISHING_WELL_SETTINGS_EVENT, sync);
  }, [load]);

  const flash = (text: string) => { setMessage(text); window.setTimeout(() => setMessage(''), 4500); };
  const current = settings[roleId] || emptyWellSettings();
  const thisWeek = wishingWellWeekKey();
  const autoWishAvailable = current.enabled && current.lastAutoWishWeek !== thisWeek;
  const freeDrawWaitMs = freeDrawRemainingMs(current);
  const drawAvailable = current.enabled && freeDrawWaitMs <= 0;
  const visibleRows = rows;
  const pending = visibleRows.filter((r) => r.wish.status === 'pending');
  const approved = visibleRows.filter((r) => r.wish.status === 'approved');
  const fulfilled = visibleRows.filter((r) => r.wish.status === 'fulfilled');

  const audienceLabel = (ids: string[]) => {
    if (!ids.length) return '未指定';
    const allIds = [SELF_WISHER_ID, ...roles.map((r) => r.id)];
    if (allIds.every((id) => ids.includes(id))) return '我和全部角色';
    const names = ids.map((id) => id === SELF_WISHER_ID ? '我' : roles.find((r) => r.id === id)?.name).filter(Boolean);
    return names.length ? names.join('、') : '未指定角色';
  };

  const ownerLabel = (ownerId: string) => ownerId === SELF_WISHER_ID
    ? '我'
    : (roles.find((r) => r.id === ownerId)?.name || '角色');

  const updateWish = async (row: WishRow & { wish: WishRecord }, patch: Partial<WishRecord>, archive = false) => {
    const next = { ...row.wish, ...patch };
    setBusy(`wish-${row.id}`);
    const { error } = await updateMemory(row.ai_id, row.id, { content: JSON.stringify(next), archived: archive });
    setBusy('');
    if (error) { flash(`没更新成功：${error.message}`); return false; }
    setRows((prev) => prev.map((r) => r.id === row.id ? { ...r, wish: next } : r));
    return true;
  };

  const approve = async (row: WishRow & { wish: WishRecord }) => {
    const draft = draftFor(row.wish);
    const probability = draft.type === 'free' ? Math.max(1, Math.min(100, parseInt(draft.probability.replace(/[^\d]/g, ''), 10) || row.wish.probability || 50)) : 1;
    const cost = draft.type === 'paid' ? Math.max(1, parseInt(draft.cost.replace(/[^\d]/g, ''), 10) || row.wish.requestedCost || 1) : 0;
    const audience = draft.audience.length ? draft.audience : [row.wish.ownerId];
    const ok = await updateWish(row, { type: draft.type, probability, status: 'approved', approvedCost: cost, audienceRoleIds: audience, approvedAt: new Date().toISOString() });
    if (ok) {
      flash(`已按你定的${draft.type === 'paid' ? `${cost} 个日安` : `${probability}% 免费概率`}批准入池 · ${audienceLabel(audience)}`);
      window.setTimeout(() => { void runWeeklyAutoWishes().then(() => load()); }, 0);
    }
  };

  const reject = async (row: WishRow & { wish: WishRecord }) => {
    const ok = await updateWish(row, { status: 'rejected' }, true);
    if (ok) flash('这条愿望已退回，不会出现在池里');
  };

  const submitManual = async () => {
    const text = manualText.trim();
    if (!text) return;
    const ownerId = manualOwner === 'self' ? SELF_WISHER_ID : roleId;
    const audience = manualAudience.length ? manualAudience : [ownerId];
    const id = `manual-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const wish: WishRecord = {
      id, ownerId, type: manualType, text: text.slice(0, 180),
      probability: manualType === 'free' ? Math.max(1, Math.min(100, parseInt(manualProbability, 10) || 50)) : 1,
      requestedCost: manualType === 'paid' ? Math.max(1, parseInt(manualCost, 10) || 1) : 0,
      approvedCost: manualType === 'paid' ? Math.max(1, parseInt(manualCost, 10) || 1) : 0,
      status: 'approved', source: 'manual', audienceRoleIds: audience, createdAt: new Date().toISOString(), approvedAt: new Date().toISOString(), contextSource: 'no-chat-window', contextMessageCount: 0,
    };
    setBusy('manual');
    const stored = await memInsert(roleId, [{ ai_id: roleId, category: CATEGORY, content: JSON.stringify(wish), importance: 2, archived: false, source_id: `wishpool:${id}` }]);
    setBusy('');
    if (!stored) { flash('没放进去：写入失败，已进入补写队列'); return; }
    setManualText(''); setManualAudience([]); setShowManual(false); flash(`${ownerId === SELF_WISHER_ID ? '你的' : `${titleRole} 的`}愿望已经放进许愿池`);
    await load();
  };

  const askRole = async () => {
    if (!roleId || !role) return;
    const conn = resolveRoleCreativeConn(roleId);
    if (!conn) { flash('先给这个角色配好自己的通道，角色才可以自己许愿'); return; }
    setBusy('ask');
    const result = await generateModuleEntry(roleId, 'wishing-well', conn);
    setBusy('');
    if (!result.ok) { flash(result.msg || '角色这次没有投成功'); return; }
    flash(`你手动让 ${role.name} 许了一次愿；不占用 TA 的每周自主次数`);
    await load();
  };

  const toggleWeeklyAutonomy = () => {
    const enabled = !current.enabled;
    updateSettings(roleId, { enabled });
    if (enabled) {
      flash(`${role?.name || '这个角色'} 已开启每周自动仪式；许愿和免费捞取都会自行检查，不需要你按`);
      window.setTimeout(() => { void runWeeklyAutoWishes().then(() => load()); }, 0);
    } else {
      flash(`${role?.name || '这个角色'} 已关闭每周自动许愿与自动免费捞取；手动许愿、日安额外捞取不受影响`);
    }
  };

  const drawPaidWish = async (beneficiaryId: string, beneficiaryName: string) => {
    if (!roleId || !role) return;
    if (busy) return;
    const drawCost = Math.max(1, current.paidDrawCost || 10);
    if (current.balance < drawCost) { flash(`还差 ${drawCost - current.balance} 个日安，不能进行这次额外捞取`); return; }
    const candidates = rows.filter((r) => r.wish.status === 'approved' && r.wish.type === 'free' && r.wish.audienceRoleIds.includes(beneficiaryId));
    if (!candidates.length) { flash(`池里暂时没有对${beneficiaryName}开放的免费愿望`); return; }
    const total = candidates.reduce((sum, r) => sum + Math.max(1, r.wish.probability), 0);
    let cursor = Math.random() * total;
    const chosen = candidates.find((r) => { cursor -= Math.max(1, r.wish.probability); return cursor <= 0; }) || candidates[candidates.length - 1];
    const ok = await updateWish(chosen, { status: 'fulfilled', fulfilledAt: new Date().toISOString(), fulfilledBy: beneficiaryId });
    if (!ok) return;
    updateSettings(roleId, { balance: current.balance - drawCost });
    flash(`花费 ${drawCost} 个日安，${beneficiaryName}捞到了「${chosen.wish.text}」· 免费实现！`);
  };

  const drawPaid = () => { void drawPaidWish(roleId, titleRole); };
  const drawPaidForSelf = () => { void drawPaidWish(SELF_WISHER_ID, '你'); };

  const fulfillPaid = async (row: WishRow & { wish: WishRecord }, beneficiaryId: string) => {
    const cost = Math.max(1, row.wish.approvedCost || row.wish.requestedCost || 1);
    if (current.balance < cost) { flash(`还差 ${cost - current.balance} 个日安，先攒一攒`); return; }
    const ok = await updateWish(row, { status: 'fulfilled', fulfilledAt: new Date().toISOString(), fulfilledBy: beneficiaryId });
    if (!ok) return;
    updateSettings(roleId, { balance: current.balance - cost });
    flash(`${beneficiaryId === SELF_WISHER_ID ? '你' : titleRole}已用 ${cost} 个日安实现「${row.wish.text}」`);
  };

  const removeFulfilled = async (row: WishRow & { wish: WishRecord }) => { await updateWish(row, { status: 'rejected' }, true); };

  const draftFor = (wish: WishRecord): WishDraft => drafts[wish.id] || initialWishDraft(wish);
  const patchDraft = (wish: WishRecord, patch: Partial<WishDraft>) => setDrafts((prev) => ({ ...prev, [wish.id]: { ...(prev[wish.id] || initialWishDraft(wish)), ...patch } }));
  const setAudience = (wish: WishRecord, audience: string[]) => patchDraft(wish, { audience });

  const freeDrawStatus = !current.enabled
    ? '尚未开启'
    : drawAvailable
      ? '等待自动捞取'
      : `已自动使用 · ${Math.max(1, Math.ceil(freeDrawWaitMs / 86400000))} 天后再有`;

  const titleRole = role?.name || '这个角色';
  const stats = useMemo(() => ({ pending: pending.length, approved: approved.length, fulfilled: fulfilled.length }), [pending.length, approved.length, fulfilled.length]);

  return (
    <div className="h-full overflow-y-auto relative wishing-well-page">
      <div className="absolute inset-0 pointer-events-none wishing-well-bg wishing-well-bg-desktop" aria-hidden="true" />
      <div className="absolute inset-0 pointer-events-none wishing-well-bg wishing-well-bg-mobile" aria-hidden="true" />
      <div className="relative z-[1] px-3 pt-2 pb-28 space-y-4 text-[#edf3ff] sm:px-5">
        <section className="wish-pool-hero wish-card-enter">
          <div className="wish-ritual-topbar">
            <button onClick={() => useAppStore.getState().goBack()} className="wish-round-button" title="返回"><ArrowLeft size={17} /></button>
            <div className="flex items-center gap-1"><RoleViewPicker pageKey="wishing-well" /><button onClick={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} className="wish-round-button" title="刷新"><RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} /></button></div>
          </div>

          <div className="wish-ritual-copy">
            <div className="wish-ritual-kicker"><span /> Wishing ritual <span /></div>
            <h1>月下许愿池</h1>
            <p>把心愿交给水面，等你决定它是否能被听见</p>
          </div>

          <div className="wish-pool-scene" aria-hidden="true">
            <i className="wish-mote wish-mote-1" /><i className="wish-mote wish-mote-2" /><i className="wish-mote wish-mote-3" /><i className="wish-mote wish-mote-4" /><i className="wish-mote wish-mote-5" />
            <div className="wish-pool-moon" />
            <div className="wish-pool-water">
              <div className="wish-pool-reflection"><i /><i /><i /><i /><i /><i /></div>
              <div className="wish-water-glints"><i /><i /><i /><i /><i /></div>
              <div className="wish-paper-charm"><i /><span /></div>
            </div>
          </div>

          <div className="wish-orbit-status">
            <div className={autoWishAvailable ? 'is-ready' : ''}><span>自动许愿</span><b>{current.enabled ? (autoWishAvailable ? '等待自动投入' : '本周已自动投入') : '尚未开启'}</b></div>
            <div className={drawAvailable ? 'is-ready' : ''}><span>自动免费捞取</span><b>{freeDrawStatus}</b></div>
          </div>
        </section>

        <section className="wish-shore-panel wish-card-enter">
            <div className="wish-shore-heading"><span>POOL RITUAL</span><b>池岸仪式</b><i /></div>
            <div className="wish-autonomy-row">
              <div><small>WEEKLY AUTONOMY</small><strong>{titleRole} 的每周自动仪式</strong><em>开启后自动许一次、自动免费捞一次，无需你点</em></div>
              <button onClick={toggleWeeklyAutonomy} className={`wish-switch ${current.enabled ? 'is-on' : ''}`} aria-label="切换每周自主许愿与七天一次免费捞取"><span /></button>
            </div>
            <div className="wish-currency-row">
              <span><Coins size={13} />日安</span><b>{current.balance}</b><button onClick={() => updateSettings(roleId, { balance: current.balance + 10 })}>＋10</button><button onClick={() => updateSettings(roleId, { balance: Math.max(0, current.balance - 10) })}>－10</button>
            </div>
            <div className="wish-draw-cost-row">
              <span>额外捞取费用</span>
              <button onClick={() => updateSettings(roleId, { paidDrawCost: Math.max(1, current.paidDrawCost - 1) })}>－</button>
              <label><NumInput value={current.paidDrawCost} onNum={(v) => updateSettings(roleId, { paidDrawCost: Math.max(1, Math.floor(v)) })} /><em>日安 / 次</em></label>
              <button onClick={() => updateSettings(roleId, { paidDrawCost: current.paidDrawCost + 1 })}>＋</button>
            </div>
            <div className="wish-ritual-actions">
              <button onClick={askRole} disabled={busy === 'ask'} className="wish-cast-button">{busy === 'ask' ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}手动让 {titleRole} 许愿<small>不限次数 · 不占自主周次数</small></button>
              <button onClick={drawPaid} disabled={!!busy || current.balance < current.paidDrawCost} className="wish-draw-button"><Coins size={14} />额外让 {titleRole} 捞一次<small>{current.paidDrawCost} 日安 · 不占自动次数</small></button>
            </div>
            <div className="wish-self-actions"><span>我的愿望</span><button onClick={() => { setManualOwner('self'); setShowManual(true); }}><Plus size={12} />我自己许一个</button><button onClick={drawPaidForSelf} disabled={!!busy || current.balance < current.paidDrawCost}><Coins size={12} />我自己捞一次 · {current.paidDrawCost}</button></div>
            <button onClick={() => setShowRules((v) => !v)} className="wish-rule-toggle"><ChevronDown size={12} className={showRules ? 'rotate-180' : ''} />查看许愿规则</button>
            {showRules && <div className="wish-rule-sheet animate-fade-in">开启后，角色会自动使用每周一次的许愿额度，并在免费捞取额度可用且池里有适合愿望时自动捞取；两件事都不需要你按。你手动让角色许愿、为角色或自己花日安额外捞取，均不占自动额度。角色会自己选择免费或付费愿望；所有角色愿望先沉入待批准区，由你最终修改类型、概率、日安价格和开放对象。</div>}
        </section>

        {message && <div className="rounded-xl border border-sky-100/25 bg-sky-100/10 px-3 py-2 text-[11px] text-sky-50 animate-fade-in">{message}</div>}

        <section className="space-y-3 wish-list-section">
          <div className="wish-pool-heading"><div><span>LETTERS UNDER WATER</span><h2>水下心愿</h2><p>待你批准 {stats.pending} · 池中等待 {stats.approved}</p></div><button onClick={() => setShowManual((v) => !v)}>{showManual ? <X size={12} /> : <Plus size={12} />}{showManual ? '收起信纸' : '写一张心愿'}</button></div>
          {showManual && <div className="wish-letter-editor p-4 space-y-3 wish-sheet-pop">
            <div className="wish-owner-choice"><span>这是谁的愿望</span><button onClick={() => setManualOwner('self')} className={manualOwner === 'self' ? 'is-selected' : ''}>我的</button><button onClick={() => setManualOwner('role')} className={manualOwner === 'role' ? 'is-selected' : ''}>{titleRole} 的</button></div>
            <textarea value={manualText} onChange={(e) => setManualText(e.target.value)} rows={2} placeholder="写下要放进池里的愿望…" className="w-full rounded-xl border border-white/15 bg-black/15 px-3 py-2 text-[12px] text-white outline-none focus:border-sky-200/50 resize-none placeholder:text-white/30" />
            <div className="flex gap-2"><button onClick={() => setManualType('free')} className={`flex-1 rounded-xl py-2 text-[11px] border transition ${manualType === 'free' ? 'border-emerald-200/45 bg-emerald-200/15 text-emerald-50' : 'border-white/10 bg-white/5 text-white/45'}`}>免费 · 概率 <input value={manualProbability} onChange={(e) => { e.stopPropagation(); setManualProbability(e.target.value); }} onClick={(e) => e.stopPropagation()} className="w-10 bg-transparent text-center outline-none" />%</button><button onClick={() => setManualType('paid')} className={`flex-1 rounded-xl py-2 text-[11px] border transition ${manualType === 'paid' ? 'border-amber-200/45 bg-amber-200/15 text-amber-50' : 'border-white/10 bg-white/5 text-white/45'}`}>付费 · <input value={manualCost} onChange={(e) => { e.stopPropagation(); setManualCost(e.target.value); }} onClick={(e) => e.stopPropagation()} className="w-10 bg-transparent text-center outline-none" /> 日安</button></div>
            <div className="text-[10px] text-white/40">对谁开放（不选=只给愿望主人）</div><div className="flex flex-wrap gap-1.5"><button onClick={() => setManualAudience((prev) => toggleId(prev, SELF_WISHER_ID))} className={`rounded-full px-2.5 py-1 text-[10px] border transition ${manualAudience.includes(SELF_WISHER_ID) ? 'border-sky-200/45 bg-sky-200/15 text-sky-50' : 'border-white/10 bg-white/5 text-white/45'}`}>我</button>{roles.map((r) => <button key={r.id} onClick={() => setManualAudience((prev) => toggleId(prev, r.id))} className={`rounded-full px-2.5 py-1 text-[10px] border transition ${manualAudience.includes(r.id) ? 'border-sky-200/45 bg-sky-200/15 text-sky-50' : 'border-white/10 bg-white/5 text-white/45'}`}>{r.name}</button>)}</div>
            <button onClick={submitManual} disabled={!manualText.trim() || busy === 'manual'} className="w-full rounded-xl bg-sky-200/80 text-[#102044] py-2 text-[11px] font-medium disabled:opacity-40">{busy === 'manual' ? '正在放入…' : '放进许愿池'}</button>
          </div>}

          {loading && <div className="py-10 text-center text-[11px] text-white/45"><Loader2 size={18} className="mx-auto mb-2 animate-spin" />正在看水面…</div>}
          {!loading && !visibleRows.length && <div className="wish-empty-water py-12 text-center text-white/45 text-[12px]">池面还很安静。可以让角色自己投一条，或手动放入第一个愿望。</div>}
          {pending.map((row, index) => {
            const draft = draftFor(row.wish);
            return <article key={row.id} className="wish-letter-card wish-letter-pending p-4 space-y-3 wish-card-enter" style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}>
              <div className="flex items-start justify-between gap-3"><div><div className="text-[10px] text-amber-100/60">待你批准 · {ownerLabel(row.wish.ownerId)} · {displayDate(row.wish.createdAt)}</div><div className="mt-1 text-[14px] font-serif leading-relaxed">{row.wish.text}</div></div><span className={`shrink-0 rounded-full px-2 py-1 text-[9px] ${row.wish.type === 'paid' ? 'bg-amber-200/15 text-amber-100' : 'bg-emerald-200/15 text-emerald-100'}`}>{row.wish.source === 'character' ? 'TA 选择' : '你设定'}：{row.wish.type === 'paid' ? `${row.wish.requestedCost} 日安` : `免费 ${row.wish.probability}%`}</span></div>
              {row.wish.source === 'character' && <div className={`text-[10px] ${row.wish.contextSource === 'chat-window' ? 'text-emerald-100/65' : 'text-amber-100/65'}`}>{row.wish.contextSource === 'chat-window' ? `来自角色聊天窗口 · 读取 ${row.wish.contextMessageCount} 条消息` : row.wish.contextSource === 'no-chat-window' ? '未找到该角色聊天窗口记录 · 这条愿望没有可核验的聊天依据' : '旧记录 · 生成时没有保存聊天来源，无法核验'}</div>}
              <div className="wish-approval-pricing">
                <div className="wish-approval-kind"><span>你批准的兑换方式</span><button onClick={() => patchDraft(row.wish, { type: 'free' })} className={draft.type === 'free' ? 'is-selected is-free' : ''}>免费愿望</button><button onClick={() => patchDraft(row.wish, { type: 'paid' })} className={draft.type === 'paid' ? 'is-selected is-paid' : ''}>日安愿望</button></div>
                {draft.type === 'free'
                  ? <label>批准概率 <input inputMode="numeric" value={draft.probability} onChange={(e) => patchDraft(row.wish, { probability: e.target.value })} /> %</label>
                  : <label>批准价格 <input inputMode="numeric" value={draft.cost} onChange={(e) => patchDraft(row.wish, { cost: e.target.value })} /> 日安</label>}
              </div>
              <div><div className="text-[10px] text-white/40 mb-1.5">放进池后对谁开放（默认只给投愿望的一方）</div><div className="flex flex-wrap gap-1.5"><button onClick={() => setAudience(row.wish, toggleId(draft.audience, SELF_WISHER_ID))} className={`rounded-full px-2.5 py-1 text-[10px] border transition ${draft.audience.includes(SELF_WISHER_ID) ? 'border-sky-200/45 bg-sky-200/15 text-sky-50' : 'border-white/10 bg-white/5 text-white/35'}`}>我</button>{roles.map((r) => <button key={r.id} onClick={() => setAudience(row.wish, toggleId(draft.audience, r.id))} className={`rounded-full px-2.5 py-1 text-[10px] border transition ${draft.audience.includes(r.id) ? 'border-sky-200/45 bg-sky-200/15 text-sky-50' : 'border-white/10 bg-white/5 text-white/35'}`}>{r.name}</button>)}</div></div>
              <div className="flex items-center justify-between gap-2"><span className="text-[10px] text-white/35">当前选择：{audienceLabel(draft.audience)}</span><div className="flex gap-1.5"><button onClick={() => reject(row)} disabled={busy === `wish-${row.id}`} className="rounded-full border border-rose-100/20 px-3 py-1.5 text-[10px] text-rose-100/70 hover:bg-rose-100/10 active:scale-95 transition"><X size={11} className="inline mr-1" />退回</button><button onClick={() => approve(row)} disabled={busy === `wish-${row.id}`} className="rounded-full bg-emerald-200/80 px-3.5 py-1.5 text-[10px] text-[#12302a] hover:bg-emerald-100 active:scale-95 transition"><Check size={11} className="inline mr-1" />批准入池</button></div></div>
            </article>;
          })}

          {approved.map((row, index) => <article key={row.id} className="wish-letter-card wish-letter-approved p-4 wish-card-enter" style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}><div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="text-[10px] text-sky-100/55">{row.wish.type === 'paid' ? '付费愿望' : '免费愿望'} · 对 {audienceLabel(row.wish.audienceRoleIds)} 开放</div><div className="mt-1 text-[14px] font-serif leading-relaxed">{row.wish.text}</div></div><span className={`shrink-0 rounded-full px-2 py-1 text-[9px] ${row.wish.type === 'paid' ? 'bg-amber-200/15 text-amber-100' : 'bg-emerald-200/15 text-emerald-100'}`}>{row.wish.type === 'paid' ? `${row.wish.approvedCost} 日安` : `概率 ${row.wish.probability}%`}</span></div>{row.wish.type === 'paid' && <div className="wish-paid-fulfill-actions">{row.wish.audienceRoleIds.includes(roleId) && <button onClick={() => fulfillPaid(row, roleId)}>让 {titleRole} 用 {row.wish.approvedCost} 日安实现</button>}{row.wish.audienceRoleIds.includes(SELF_WISHER_ID) && <button onClick={() => fulfillPaid(row, SELF_WISHER_ID)}>我用 {row.wish.approvedCost} 日安实现</button>}</div>}</article>)}

          {!!fulfilled.length && <div className="pt-2"><div className="flex items-center gap-2 text-[10px] tracking-[.22em] uppercase text-white/35 font-display"><span>fulfilled · 已实现</span><span className="flex-1 h-px bg-white/10" /></div><div className="mt-2 space-y-2">{fulfilled.slice(0, 8).map((row) => <div key={row.id} className="flex items-center gap-2 rounded-xl border border-white/8 bg-black/10 px-3 py-2 text-[11px] text-white/55"><Check size={12} className="text-emerald-200/70" /><span className="flex-1 line-through decoration-white/20">{row.wish.text}</span><button onClick={() => removeFulfilled(row)} className="p-1 text-white/25 hover:text-rose-100 active:scale-90 transition" title="移除记录"><Trash2 size={12} /></button></div>)}</div></div>}
        </section>
        <div className="flex items-center justify-center gap-2 text-[10px] text-white/25 font-serif"><span className="w-10 h-px bg-white/10" /><span>愿望落水，心愿有回声</span><span className="w-10 h-px bg-white/10" /></div>
      </div>
    </div>
  );
}
