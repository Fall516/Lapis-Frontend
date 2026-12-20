import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BookOpen, Check, ChevronDown, Loader2, RefreshCw, Search, X } from 'lucide-react';
import { CONTINUITY_BLEND_IMPORTANCE, continuityPolicyAsV3, editContinuityPolicy, normalizeContinuityPolicy, type ContinuityPolicy, type ContinuityRef, type ContinuityPlan, type ContinuitySource,
  type ContinuityNotice } from '../../shared/continuitySelection1107.mjs';

type View = { roleId: string; revision: number; policy: ContinuityPolicy };
type LibraryRow = ContinuityRef & { date: string; title: string; importance: number; private: boolean; roleSelected: boolean };
type PreviewRow = ContinuityPlan['selected'][number] & { importance?: number };
type PreviewNotice = ContinuityNotice & { title?: string; entryDate?: string };
type Preview = Omit<ContinuityPlan, 'material' | 'selected' | 'notices'> & { selected: PreviewRow[]; notices?: PreviewNotice[];
  baseComplete: false; delivered: false };
type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'failed' | 'conflict' | 'invalid';
const key = (x: { kind: string; id: string }) => `${x.kind}:${x.id}`;
const excerpt = (text: string, length: number) => {
  const chars = [...text.replace(/\s+/g, ' ').trim()];
  return chars.length > length ? `${chars.slice(0, length).join('')}…` : chars.join('');
};
/** Display only: diaries by date and title, memories by their opening words and date. */
const entryLabel = (entry: { kind: string; date: string; title: string }) => entry.kind === 'diary'
  ? `日记 ${entry.date} · ${excerpt(entry.title, 24) || '无标题'}`
  : entry.kind === 'memory' ? `记忆 · ${excerpt(entry.title, 24) || '无内容'} · ${entry.date}` : entry.title || '常驻手记';
const format = (n: number) => new Intl.NumberFormat('zh-CN').format(n);
const sourceNames = { standing: '常驻手记', user: '你选的', role: 'TA想留下', algorithm: '系统推荐' };
const orderNames: Record<ContinuityPolicy['order'], string> = {
  combined: '综合（推荐）：你选的 → 特别重要的 → 其余按时间线', fixed: '按固定：你选的按勾选先后在前',
  blend: '特别重要的在前，其余按时间线', timeline: '按时间线', recent: '较近的在前', importance: '重要的在前',
};
const noticeReasons: Record<string, string> = {
  'pinned-unavailable': '原件找不到了', 'fixed-date-unavailable': '这一天没有日记', 'role-choice-unavailable': '原件找不到了',
  'fixed-over-budget': '整篇放不下',
};
const TYPING_SAVE_DELAY_MS = 1200;

function Why({ children }: { children: ReactNode }) {
  return <details className="group/why text-[10px] text-brown-light/70">
    <summary className="inline-flex cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden">详细说明
      <ChevronDown size={11} className="transition-transform group-open/why:rotate-180" /></summary>
    <p className="pt-1 leading-5">{children}</p>
  </details>;
}

/** Shared by quota settings and the diary page. The cloud revision is the only
 * authority. Every edit is saved by itself: one CAS write at a time, a newer
 * draft is written after the acknowledged revision, and a conflict or an
 * unconfirmed write is never retried automatically. Switching role/unmount
 * ignores late results but still delivers an edit that was waiting to save. */
export function MemoryContinuitySettings1107({ roleId, roleName = 'TA' }: { roleId: string; roleName?: string }) {
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [view, setView] = useState<View | null>(null);
  const [draft, setDraft] = useState<ContinuityPolicy | null>(null);
  const [library, setLibraryRows] = useState<LibraryRow[] | null>(null);
  const [picking, setPickingState] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [filter, setFilter] = useState('');
  const [fixedDate, setFixedDate] = useState('');
  const scope = useRef(0);
  const draftRevision = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const viewRef = useRef<View | null>(null);
  const draftRef = useRef<ContinuityPolicy | null>(null);
  const saving = useRef(false);
  const blocked = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewWanted = useRef(false);
  const loading = useRef(false);
  const loadSeq = useRef(0);
  const libraryRef = useRef<LibraryRow[] | null>(null);
  const setLibrary = (rows: LibraryRow[] | null) => { libraryRef.current = rows; setLibraryRows(rows); };
  const pickingRef = useRef(false);
  const setPicking = (value: boolean) => { pickingRef.current = value; setPickingState(value); };
  /** The pick list is read when it is open or pinned entries need names. */
  const libraryWanted = () => !libraryRef.current && (pickingRef.current || !!draftRef.current?.pinned.length);
  const endpoint = `/api/memory-continuity/${encodeURIComponent(roleId)}`;
  const endpointOf = (owner: View) => `/api/memory-continuity/${encodeURIComponent(owner.roleId)}`;
  const dirty = !!view && !!draft && JSON.stringify(view.policy) !== JSON.stringify(draft);
  // An older saved policy shows the version 3 values that do what it does now, so editing one keeps the rest.
  const effective = draft && draft.version !== 3 ? (() => { try { return continuityPolicyAsV3(draft); } catch { return draft; } })() : draft;
  const budgets = draft ? draft.sourceBudgets || effective?.sourceBudgets || normalizeContinuityPolicy().sourceBudgets! : null;
  const showView = (next: View | null) => { viewRef.current = next; setView(next); };
  const showDraft = (next: ContinuityPolicy | null) => { draftRef.current = next; setDraft(next); };

  const post = (url: string, expectedRevision: number | undefined, policy: ContinuityPolicy, signal?: AbortSignal) => fetch(url, {
    signal, cache: 'no-store', method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedRevision, policy }),
  });
  const save = async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const epoch = scope.current;
    const current = viewRef.current, next = draftRef.current;
    if (saving.current || loading.current || blocked.current || !current || !next) return;
    if (JSON.stringify(current.policy) === JSON.stringify(next)) { setSaveState('idle'); return; }
    try { normalizeContinuityPolicy(next); } catch { setSaveState('invalid'); return; }
    const sentDraftRevision = draftRevision.current;
    saving.current = true; setSaveState('saving');
    let followUp = false;
    try {
      const response = await post(endpointOf(current), current.revision, next);
      const data = await response.json().catch(() => null);
      if (epoch !== scope.current) return;
      if (!response.ok || data?.ok !== true) {
        if (response.status === 409 && data?.reason === 'policy-revision-conflict') {
          blocked.current = true; setSaveState('conflict');
          setError('另一处刚保存了新设置，你这次的改动还没有覆盖它。请点“重新读取”看最新设置后再改。');
        } else { setSaveState('failed'); setError('这次改动尚未确认保存成功。可以点“再存一次”，或重新读取核对。'); }
        return;
      }
      const acknowledged: View = { ...data.view, policy: normalizeContinuityPolicy(data.view.policy) };
      showView(acknowledged); setError('');
      if (sentDraftRevision === draftRevision.current) {
        showDraft(acknowledged.policy); setSaveState('saved');
        if (libraryWanted()) void request('library', previewWanted.current ? ['preview'] : []);
        else if (previewWanted.current) void request('preview');
      } else followUp = true;
    } catch {
      if (epoch === scope.current) { setSaveState('failed'); setError('这次改动尚未确认保存成功。可以点“再存一次”，或重新读取核对。'); }
    } finally {
      if (epoch === scope.current) saving.current = false;
      if (followUp && epoch === scope.current) void save();
    }
  };
  const schedule = (delay: number) => {
    if (blocked.current) return;
    if (timer.current) clearTimeout(timer.current);
    setSaveState('pending');
    timer.current = setTimeout(() => { timer.current = null; void save(); }, delay);
  };
  /** An edit waiting for its typing pause still belongs to the role it was made
   * for: deliver it now, ignore the reply, never retry. */
  const deliverWaitingEdit = () => {
    if (!timer.current) return;
    clearTimeout(timer.current); timer.current = null;
    const current = viewRef.current, next = draftRef.current;
    if (saving.current || blocked.current || !current || !next || JSON.stringify(current.policy) === JSON.stringify(next)) return;
    try { normalizeContinuityPolicy(next); } catch { return; }
    void post(endpointOf(current), current.revision, next).catch(() => {});
  };

  useEffect(() => {
    scope.current++; controller.current?.abort(); showView(null); showDraft(null); setLibrary(null); setPicking(false);
    setPreview(null); setError(''); setBusy(''); setSaveState('idle'); setFixedDate(''); setFilter('');
    saving.current = false; loading.current = false; blocked.current = false; previewWanted.current = false;
    return () => { deliverWaitingEdit(); scope.current++; controller.current?.abort(); };
  }, [roleId]);
  /** Reads run one at a time (the server refuses overlapping ones); `then`
   * continues only while no other read was started in between. */
  const request = async (action: 'load' | 'library' | 'preview', then: ('library' | 'preview')[] = []) => {
    const epoch = scope.current;
    const requestedDraftRevision = draftRevision.current;
    let mine = 0, next = then;
    controller.current?.abort(); const aborter = new AbortController(); controller.current = aborter;
    setBusy(action); setError('');
    if (action === 'load') { if (timer.current) { clearTimeout(timer.current); timer.current = null; } blocked.current = false; loading.current = true; mine = ++loadSeq.current; setSaveState('idle'); }
    try {
      const response = await fetch(endpoint + (action === 'library' || action === 'preview' ? `/${action}` : ''), { signal: aborter.signal, cache: 'no-store' });
      const data = await response.json();
      if (epoch !== scope.current || aborter.signal.aborted) return;
      if (!response.ok || data?.ok !== true) throw Error('暂时读不到云端原件，请稍后重试。');
      if (action === 'load') {
        const policy = normalizeContinuityPolicy(data.view.policy);
        // Always retain the acknowledged cloud revision for the next CAS. A read
        // replaces only the draft present when it was requested.
        showView({ ...data.view, policy });
        if (requestedDraftRevision === draftRevision.current) showDraft(policy);
        setPreview(null);
        // A re-read refreshes an open pick list in place (pinned entries need
        // it for their names) and a wanted preview, so both show the current
        // saved order. An edit still to save refreshes the preview after it.
        const unchanged = requestedDraftRevision === draftRevision.current;
        next = [...(libraryRef.current || pickingRef.current || policy.pinned.length > 0 ? ['library' as const] : []),
          ...(unchanged && previewWanted.current ? ['preview' as const] : [])];
      } else if (action === 'library') setLibrary(data.entries);
      else setPreview(data.preview);
    } catch (e: any) {
      next = [];
      if (epoch === scope.current && !aborter.signal.aborted) setError(e?.message || '暂时无法读取');
    } finally {
      if (epoch === scope.current && !aborter.signal.aborted) setBusy('');
      if (action === 'load' && epoch === scope.current && loadSeq.current === mine) {
        loading.current = false;
        // Edits made while the read was out are saved against whichever revision
        // is now acknowledged (new on success, previous on failure; CAS decides).
        if (requestedDraftRevision !== draftRevision.current) schedule(0);
      }
    }
    if (next.length && epoch === scope.current && controller.current === aborter && !aborter.signal.aborted) void request(next[0], next.slice(1));
  };
  useEffect(() => { if (open && !saving.current && !timer.current) void request('load'); }, [roleId, open]);
  const patch = (part: Partial<ContinuityPolicy>, delay = 0) => {
    const current = draftRef.current;
    if (!current) return;
    draftRevision.current++;
    if ('order' in part) previewWanted.current = true;
    showDraft(editContinuityPolicy(current, part));
    setPreview(null); schedule(delay);
  };
  const patchBudget = (source: ContinuitySource, field: 'minTokens' | 'targetTokens' | 'maxTokens', value: number | null) => {
    if (!budgets) return;
    patch({ sourceBudgets: { ...budgets, [source]: { ...budgets[source], [field]: value } } }, TYPING_SAVE_DELAY_MS);
  };
  const toggle = (ref: ContinuityRef) => {
    if (!draft) return;
    const found = draft.pinned.some(x => key(x) === key(ref));
    patch({ pinned: found ? draft.pinned.filter(x => key(x) !== key(ref)) : [...draft.pinned, { kind: ref.kind, id: ref.id }] });
  };
  const number = (value: string, empty: number | null) => { const n = value === '' ? empty : Number(value); return n === null || Number.isSafeInteger(n) && n >= 0 ? n : undefined; };
  const settling = saveState === 'pending' || saveState === 'saving';
  // Older saved versions carry for API roles; the switch shows what really happens.
  const apiCarries = !!draft && (draft.version !== 3 || draft.apiEnabled === true);
  const textInput = 'w-full rounded-xl border border-accent/15 bg-white/35 px-3 py-2 text-xs text-brown outline-none focus:border-accent/45 dark:bg-white/[0.035]';
  const smallButton = 'rounded-xl border border-accent/15 bg-white/30 px-3 py-2 text-[11px] text-brown disabled:opacity-40 dark:bg-white/[0.035]';
  const sectionTitle = 'text-[12px] font-semibold text-brown';
  const hint = 'text-[10px] leading-4 text-brown-light/70';
  const flushOnBlur = { onBlur: () => { if (timer.current) void save(); } };
  return <section className="rounded-2xl border border-accent/15 bg-white/30 p-3 backdrop-blur-md dark:bg-white/[0.025]" data-testid="memory-continuity-settings">
    <button type="button" className="flex w-full items-center gap-2 text-left" aria-expanded={open}
      onClick={() => setOpen(current => !current)}>
      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent/10 text-accent"><BookOpen size={15} /></span>
      <span className="flex-1"><span className="block text-xs font-medium text-brown">记忆行囊{view ? (view.policy.enabled ? ' · 开着' : ' · 关着') : ''}</span>
        <span className="block pt-0.5 text-[10px] text-brown-light">整理或开新窗口时，把舍不得忘的日子一起带走</span></span>
      <ChevronDown size={14} className={`text-brown-light transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
    {open && <div className="mt-4 space-y-4">
      {draft && <>
        <label className="flex items-center justify-between gap-3 border-b border-accent/10 pb-3">
          <span className="min-w-0"><span className="block text-[12px] text-brown">整理和开新窗口时带上 · {draft.enabled ? '开' : '关'}</span>
            <span className="block pt-0.5 text-[10px] text-brown-light/70">{draft.targetTokens === 0 ? '整体目标为 0，行囊暂停' : `整体目标约 ${format(draft.targetTokens)} tokens`} · 固定 {draft.pinned.length} 项</span></span>
          <input type="checkbox" checked={draft.enabled} onChange={e => patch({ enabled: e.target.checked })} /></label>
        <div className="space-y-2">
          <p className={sectionTitle}>带哪些、怎么排</p>
        <div className="rounded-xl bg-accent/[0.035] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-medium text-brown">你固定选的 · {draft.pinned.length} 项</p>
            <button className={smallButton} aria-expanded={picking} disabled={!picking && (!!busy || settling)}
              onClick={() => { if (picking) { setPicking(false); return; } setPicking(true); if (!library) void request('library'); }}>挑选日记和记忆</button>
          </div>
          {picking && library && <>
            <div className="pgy-search">
              <span className="pgy-search-icon" aria-hidden="true"><Search size={15} strokeWidth={2} /></span>
              <span className="pgy-search-input-frame">
                <input aria-label="筛选篇目" placeholder="搜索标题、日期或记忆" className="pgy-search-input" value={filter} onChange={e => setFilter(e.target.value)} />
              </span>
              {filter ? <button type="button" className="pgy-search-clear" aria-label="清空篇目筛选" title="清空篇目筛选" onClick={() => setFilter('')}><X size={12} strokeWidth={2.4} /></button> : null}
            </div>
            <div className="max-h-64 space-y-1 overflow-y-auto" data-testid="continuity-library-list">
              {library.filter(row => `${row.title} ${row.date}`.includes(filter)).map(row => <label key={key(row)} className="flex cursor-pointer items-start gap-2 rounded-xl px-2 py-2 hover:bg-accent/5">
                <input type="checkbox" className="mt-1" checked={draft.pinned.some(ref => key(ref) === key(row))} onChange={() => toggle(row)} />
                <span className="min-w-0 flex-1"><span className="block text-[11px] text-brown" title={row.title}>{row.kind === 'memory' ? excerpt(row.title, 24) || '无内容' : row.title || '无标题'}</span>
                  <span className="block pt-1 text-[9px] text-brown-light">{row.date} · {row.kind === 'diary' ? '日记' : '记忆'} · 重要度 {row.importance}{row.roleSelected ? ' · TA自选' : ''}{row.private ? ' · 正文仍私密' : ''}</span></span>
              </label>)}
              {library.length === 0 && <p className="text-[11px] text-brown-light">目前没有可选原件。</p>}
            </div>
          </>}
          {draft.pinned.filter(ref => !(picking && library?.some(row => key(ref) === key(row)))).map(ref => {
            const row = library?.find(entry => key(entry) === key(ref));
            return <button key={key(ref)} className={smallButton} title={`编号 ${ref.id}`} onClick={() => toggle(ref)}>
              已固定{row ? entryLabel(row) : `${ref.kind === 'diary' ? '日记' : '记忆'} · ${library ? '原件暂时找不到' : '正在读取名称'}`} · 取消固定</button>;
          })}
        </div>
          <label className="block space-y-1 text-[10px] text-brown-light"><span>带入后排列方式</span>
            <select className={textInput} value={draft.order} onChange={e => patch({ order: e.target.value as ContinuityPolicy['order'] })}>
              <option value="combined">综合（推荐）</option><option value="fixed">按固定</option>
              <option value="blend">特别重要的在前，其余按时间线</option><option value="timeline">按时间线</option><option value="recent">较近的在前</option><option value="importance">重要的在前</option>
            </select></label>
          <p className={hint}>排列同时决定放不下时先留谁：整篇跳过，不截半。</p>
        </div>
        <button type="button" className="flex w-full items-center justify-between rounded-xl border border-accent/10 px-3 py-2.5 text-[11px] text-brown" aria-expanded={more}
          onClick={() => setMore(current => !current)}><span>更多设置 · 分量、日期、TA的选择</span>
          <ChevronDown size={12} className={`text-brown-light transition-transform ${more ? 'rotate-180' : ''}`} /></button>
        {more && <div className="space-y-5 rounded-xl border border-accent/10 p-3">
          <div className="space-y-2">
            <p className={sectionTitle}>整体分量</p>
            <label className="block space-y-1 text-[10px] text-brown-light"><span>整理后整体目标 · tokens</span>
              <input className={textInput} type="number" min={0} step={1000} value={draft.targetTokens} {...flushOnBlur}
                onChange={e => { const n = number(e.target.value, null); if (n !== undefined && n !== null) patch({ targetTokens: n }, TYPING_SAVE_DELAY_MS); }} /></label>
            <p className={hint}>默认 55,000，只算行囊本身、不含人设；是上限不是硬凑；填 0 暂停行囊。</p>
          </div>
          <div className="space-y-2">
            <p className={sectionTitle}>自定义 API 角色</p>
            <label className="flex items-center justify-between gap-3 text-[11px] text-brown"><span>API 角色也带 · {apiCarries ? '开' : '关'}</span>
              <input type="checkbox" checked={apiCarries} onChange={e => patch({ apiEnabled: e.target.checked })} /></label>
            <label className="block space-y-1 text-[10px] text-brown-light"><span>API 角色每轮最多 · tokens</span>
              <input className={textInput} type="number" min={0} step={1000} value={draft.apiMaxTokens ?? effective?.apiMaxTokens ?? 15000} {...flushOnBlur}
                onChange={e => { const n = number(e.target.value, null); if (n !== undefined && n !== null) patch({ apiMaxTokens: n }, TYPING_SAVE_DELAY_MS); }} /></label>
            <p className={hint}>API 没有窗口记忆，开了就每轮都带：只带常驻手记和你选的，默认关。</p>
          </div>
          <div className="space-y-2">
            <p className={sectionTitle}>系统额外推荐</p>
            <div className="grid grid-cols-2 gap-3">
              <label className="col-span-2 space-y-1 text-[10px] text-brown-light"><span>额外推荐日记 · 最近几天</span>
                <input aria-label="额外推荐日记的最近天数" className={textInput} type="number" min={0} step={1} placeholder="不限日期"
                  value={draft.recentDiaryDays ?? ''} {...flushOnBlur}
                  onChange={e => { const n = number(e.target.value, null); if (n !== undefined) patch({ recentDiaryDays: n }, TYPING_SAVE_DELAY_MS); }} /></label>
              {(['diaryCount', 'memoryCount'] as const).map(field => <label key={field} className="space-y-1 text-[10px] text-brown-light">
                <span>{field === 'diaryCount' ? '额外推荐日记 · 篇' : '额外推荐记忆 · 条'}</span>
                <input className={textInput} type="number" min={0} placeholder="不限" value={draft[field] ?? ''} {...flushOnBlur}
                  onChange={e => { const n = number(e.target.value, null); if (n !== undefined) patch({ [field]: n }, TYPING_SAVE_DELAY_MS); }} />
              </label>)}
            </div>
            <p className={hint}>留空不限，0 不额外推荐。</p>
            <Why>整体目标默认 55,000，只算行囊本身（不含人设、必要历史和工具），是上限不是硬凑；填 0 暂停行囊。留空不限，0 不额外推荐；最近几天按北京时间、含当天。这里与“何时压缩／换窗”的门槛分开保存。</Why>
          </div>
          <div className="space-y-3">
            <p className={sectionTitle}>{roleName}的选择与固定日期</p>
            <label className="flex items-center justify-between gap-3 text-[11px] text-brown"><span>带上{roleName}自己明确想保留的篇目</span>
              <input type="checkbox" checked={draft.includeRoleChoices} onChange={e => patch({ includeRoleChoices: e.target.checked })} /></label>
            <div className="space-y-2">
              <p className="text-[11px] text-brown">固定日期 · 该日{roleName}的日记都带上</p>
              <div className="flex gap-2"><input aria-label="固定日期" className={textInput} type="date" value={fixedDate} onChange={e => setFixedDate(e.target.value)} />
                <button className={smallButton} disabled={!fixedDate || draft.fixedDates.includes(fixedDate)}
                  onClick={() => { patch({ fixedDates: [...draft.fixedDates, fixedDate].sort() }); setFixedDate(''); }}>加入</button></div>
              <div className="flex flex-wrap gap-1">{draft.fixedDates.map(date => <button key={date} className={smallButton}
                onClick={() => patch({ fixedDates: draft.fixedDates.filter(x => x !== date) })}>{date} ×</button>)}</div>
            </div>
          </div>
          {budgets && <details className="group/budget rounded-xl bg-accent/[0.035] p-3" data-testid="continuity-source-budgets">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0"><span className={`block ${sectionTitle}`}>四类内容的分量 · 都计入整体目标</span>
                <span className={`block pt-0.5 ${hint}`}>常驻手记、你选的、TA想留下、系统推荐各自的上下限</span></span>
              <ChevronDown size={12} className="shrink-0 text-brown-light transition-transform group-open/budget:rotate-180" /></summary>
            <div className="mt-3 space-y-3">
            {(['standing', 'user', 'role', 'algorithm'] as const).map(source => <div key={source} className="space-y-2">
              <p className="text-[11px] font-medium text-brown">{source === 'standing' ? `${roleName}的常驻手记 · 始终一篇` : sourceNames[source]}</p>
              <div className="grid grid-cols-3 gap-2">{(['minTokens', 'targetTokens', 'maxTokens'] as const).map(field => <label key={field} className="space-y-1 text-[9px] text-brown-light">
                <span>{field === 'minTokens' ? '希望至少' : field === 'targetTokens' ? '建议规模' : '最多携带'}</span>
                <input aria-label={`${sourceNames[source]}${field}`} className={textInput} type="number" min={0} step={1000} {...flushOnBlur}
                  placeholder={field === 'maxTokens' ? '不限' : '不指定'} value={budgets[source][field] ?? ''}
                  onChange={e => { const n = number(e.target.value, field === 'minTokens' ? 0 : null); if (n !== undefined) patchBudget(source, field, n); }} />
              </label>)}</div>
            </div>)}
            <p className={hint}>最多携带填 0 停带但保留原稿，留空不限；原文不偷偷截短。</p>
            <Why>常驻手记默认建议 15,000，算在整体目标内。建议规模和“希望至少”不会强迫补写；最多携带填 0 停带但保留原稿，留空不限。整篇超上限会明确提示，原文不偷偷截短。新设置里常驻手记最多 15,000、TA想留下最多 10,000（超出留最近标的）；超出的整篇这次不带，压缩和开新窗口照常进行。</Why>
            </div>
          </details>}
        </div>}
        <div className="flex flex-wrap items-center gap-2 border-t border-accent/10 pt-3">
          <button className={smallButton} disabled={!!busy || settling || dirty} onClick={() => { previewWanted.current = true; void request('preview'); }}>查看候选行囊</button>
          <button className={smallButton} disabled={!!busy || settling} onClick={() => void request('load')}><RefreshCw size={11} className="mr-1 inline" />重新读取</button>
          {saveState === 'failed' && <button className={smallButton} onClick={() => void save()}>再存一次</button>}
          {settling && <span className="text-[10px] text-brown-light"><Loader2 size={11} className="mr-1 inline animate-spin" />正在保存并核对云端…</span>}
          {saveState === 'saved' && !dirty && <span className="text-[10px] text-accent"><Check size={11} className="mr-1 inline" />云端已保存</span>}
        </div>
        {saveState === 'invalid' && <p role="alert" className="text-[11px] leading-5 text-rose-warm">分量设置有冲突：请使用非负整数，并让“希望至少”不超过已开启的上限。改好后会自动保存。</p>}
        {preview && <div className="rounded-xl border border-accent/10 bg-white/20 p-3 space-y-2 dark:bg-white/[0.02]">
          <p className="text-[12px] font-medium text-brown">候选原件 {preview.selected.length} 项 · 约 {format(preview.materialTokens)} tokens</p>
          <p className="text-[10px] leading-5 text-brown-light">{preview.bagTokens !== undefined
            ? `行囊本身约 ${format(preview.bagTokens)} / 上限 ${format(preview.bagLimitTokens ?? preview.targetTokens)}，不含人设；每次压缩或开新窗口后的第一轮约多新写这么多，嫌多可调小上限。`
            : `加已知底座约 ${format(preview.totalTokens)} / 目标 ${format(preview.targetTokens)}。`}这只是预览，还没有送给模型；下面的先后就是带入时的顺序。</p>
          {view && <p className="text-[10px] text-brown" data-testid="continuity-preview-order">带入顺序：{orderNames[view.policy.order]}</p>}
          {preview.status === 'disabled' && <p className="text-[11px] text-brown-light">行囊当前暂停。</p>}
          {preview.conflicts.map((c, i) => <p key={i} className="text-[11px] text-rose-warm">{c.code === 'required-over-budget' || c.code === 'source-over-budget'
            ? `${c.source ? sourceNames[c.source] : '必带原件'}超出${c.source ? '本类上限' : '整体目标'}约 ${format(c.overByTokens || 0)} tokens。请提高额度或调整选择，原文不会被自动删短。`
            : `有固定原件暂时找不到：${c.date || c.ref?.id || ''}。请核对原件或取消这项选择。`}</p>)}
          {!!preview.notices?.length && <div className="space-y-1 rounded-lg bg-rose-warm/5 p-2" data-testid="continuity-preview-notices">
            <p className="text-[11px] text-rose-warm">这次少带了 {preview.notices.length} 项，压缩和开新窗口照常进行，原文没有被截短：</p>
            {preview.notices.map((n, i) => <p key={i} className="text-[10px] leading-5 text-brown-light">
              {sourceNames[n.source]} · {n.date ? `日记 ${n.date}` : n.title ? entryLabel({ kind: n.ref?.kind || 'diary', date: n.entryDate || '', title: n.title })
                : n.ref?.kind === 'standing-note' ? '常驻手记' : `编号 ${n.ref?.id || ''}`} · {noticeReasons[n.code] || n.code}{n.tokens ? `（约 ${format(n.tokens)} tokens）` : ''}</p>)}
          </div>}
          <div className="max-h-48 space-y-2 overflow-y-auto" data-testid="continuity-preview-list">{preview.selected.map(row => <div key={key(row.ref)} className="text-[10px] text-brown-light">
            {(row.importance ?? 0) >= CONTINUITY_BLEND_IMPORTANCE && <span className="mr-1 rounded-md bg-accent/15 px-1 py-px text-[9px] text-accent">重要</span>}
            <span className="text-brown" title={row.title}>{entryLabel({ kind: row.ref.kind, date: row.date, title: row.title })} </span>{row.ref.kind === 'standing-note' ? ` · ${row.date}` : ''} · {row.sources.map(s => sourceNames[s]).join('／')} · 约 {format(row.tokens)} tokens
          </div>)}</div>
          {preview.goalShortfalls?.map(goal => <p key={goal.source} className="text-[10px] leading-5 text-brown-light">{sourceNames[goal.source]}本次可带约 {format(goal.selectedTokens)}，未达到希望至少 {format(goal.requestedTokens)}；不额外调用模型补足。</p>)}
        </div>}
      </>}
      {busy && <p className="text-[10px] text-brown-light"><Loader2 size={11} className="mr-1 inline animate-spin" />正在读取云端…</p>}
      {error && <p role="alert" className="text-[11px] leading-5 text-rose-warm">{error}</p>}
      {!draft && !busy && <button className={smallButton} onClick={() => void request('load')}>重试读取</button>}
    </div>}
  </section>;
}
