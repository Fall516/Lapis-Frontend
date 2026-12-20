import { useEffect, useRef, useState } from 'react';
import { Briefcase, Plus, PenLine, Download, Pause, Play, CheckCircle2, Trash2, Loader2, MessageSquareHeart, ChevronDown, ChevronUp, Users2, BookOpen, FileText, ShieldAlert, Settings2 } from 'lucide-react';
import { EditorialHeader } from '../components/EditorialHeader';
import { EmptyState } from '../components/EmptyState';
import { RolePickerModal } from '../components/RolePickerModal';
import { useAppStore } from '../stores/appStore';
import { resolveConn } from '../utils/autoWake';
import { buildRoleIdentityForFeature } from '../utils/identityWorldbook';
import { idbGet, idbSet } from '../utils/idbStore';

// 工作台·双AI小说创作工作室（一四八批·用户0715口述大改）：
// 作者角色 × 常驻编辑助手 自动一轮一轮讨论 → 方案（全书蓝图/分卷）等你把关 → 批准后自动连载正文。
// 页面分两个区：框架大纲区（讨论桌+方案把关）/ 正文创作区（章节阅读+下载）。
// 正文全在服务器磁盘（绝不进记忆）；额度拉闸就设在这页（Claude 剩余<X% 整个工作台停笔）。
interface WbProject {
  id: string; aiId: string; roleName: string; title: string; genre: string; premise: string;
  partnerAiId?: string; partnerName?: string;
  auto?: { on: boolean; maxPerDay: number };
  offPeakOnly?: boolean;
  talkMin?: number; talkMax?: number;
  notebook?: string; bible?: string; recap?: string[];
  outline: string; status: 'active' | 'paused' | 'done';
  chapters: { n: number; words: number; at: number; author?: string; verdict?: string }[];
  feedback: { at: number; text: string }[];
  totalWords: number; createdAt: number;
  phase: 'macro' | 'await_macro' | 'arc' | 'await_arc' | 'write';
  arcK?: number;
  arcs?: { k: number; title: string; chapters: number; startCh: number }[];
  discuss?: { who: string; name: string; text: string; stance: string; at: number }[];
  pendingPlan?: { kind: 'macro' | 'arc'; k: number; text: string; at: number };
  discussCount: number; discussing: boolean;
  // 一六一批：三人桌按书可换 + 资料库
  assistantAiId?: string; editorAiId?: string;
  materials?: { id: string; title: string; digest: string; at: number }[];
  pinnedNotes?: { id: string; at: number; text: string }[];
}
interface WbSettings { quotaFloor: number; assistant: { name: string; aiId: string } | null; editor: { name: string; model?: string } | null }

const post = (url: string, body: any) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());

export function WorkbenchPage() {
  const roles = useAppStore((s) => s.roles);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const [projects, setProjects] = useState<WbProject[]>([]);
  const [settings, setSettings] = useState<WbSettings>({ quotaFloor: 0, assistant: null, editor: null });
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [pickRole, setPickRole] = useState(false);
  const [form, setForm] = useState({ aiId: currentAiId, title: '', genre: '', premise: '' });
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<Record<string, string>>({});
  const [fb, setFb] = useState<Record<string, string>>({});
  const [rejectNote, setRejectNote] = useState<Record<string, string>>({});
  const [openDiscuss, setOpenDiscuss] = useState<Record<string, boolean>>({});
  const [openPlanFile, setOpenPlanFile] = useState<Record<string, string>>({}); // pid → 正在看的方案文件名
  const [openChapter, setOpenChapter] = useState<Record<string, number>>({});   // pid → 正在读的章号(0=收起)
  const [fileText, setFileText] = useState<Record<string, string>>({});          // `${pid}|${f}` → 内容
  const [confirmDel, setConfirmDel] = useState('');
  const [showBible, setShowBible] = useState<Record<string, boolean>>({}); // 记事本(编辑维护的压缩前情)展开
  const [showSetup, setShowSetup] = useState(false);
  const [asstForm, setAsstForm] = useState({ name: '编辑', connId: '', persona: '' });
  const [pickEditor, setPickEditor] = useState(false); // 选一个角色当编辑（带记忆）
  // 一六一批：三人桌按书可换（点书卡上的名字换人）+ 资料库
  const [pickBookRole, setPickBookRole] = useState<{ pid: string; seat: 'author' | 'assistant' | 'editor' } | null>(null);
  const [showMat, setShowMat] = useState<Record<string, boolean>>({});
  const [matDraft, setMatDraft] = useState<Record<string, { title: string; text: string }>>({});
  const [pinDraft, setPinDraft] = useState<Record<string, { id: string; text: string }>>({});
  const [pinSaving, setPinSaving] = useState<Record<string, boolean>>({});
  const pinInFlight = useRef(new Set<string>());
  // 选人时把该角色的通道一并送给服务器存花名册——治"角色没开过唤醒/漫游→助手静默不发言"
  const roleChanFields = (aiId: string) => {
    const r = roles.find((x) => x.id === aiId);
    const c = r ? resolveConn(r) : null;
    return c && r ? { baseUrl: c.baseUrl, apiKey: c.apiKey, model: c.model, persona: buildRoleIdentityForFeature(r, useAppStore.getState().userProfile, 4000, { includeCreativeRules: true }) } : {};
  };

  const refresh = () => fetch('/api/workbench/list').then((r) => r.json()).then((d) => {
    setProjects(d?.projects || []);
    if (d?.settings) setSettings(d.settings);
  }).catch(() => {}).finally(() => setLoading(false));
  useEffect(() => { refresh(); }, []);
  // 七五〇批：历史攒在 localStorage 的 wb-file-* 本机正文副本一次性搬进 IndexedDB——
  // localStorage 全站约5MB，章节多了会挤满导致"手机存满就只在线看"，服务器再清理正文就成孤本丢；
  // IDB 配额GB级且随 __starlightIdbAll__ 进全量备份。迁移幂等：搬成功一条删一条，中断下次续搬。
  useEffect(() => {
    void (async () => {
      try {
        const legacyKeys: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith('wb-file-')) legacyKeys.push(k);
        }
        for (const k of legacyKeys) {
          const text = localStorage.getItem(k);
          if (text) await idbSet(k, text);
          localStorage.removeItem(k);
        }
      } catch { /* IDB 不可用就保持原样，旧副本仍在 localStorage 里可读 */ }
    })();
  }, []);
  // 讨论进行中时轻量轮询：桌上的话轮实时长出来（10秒一拍，页面关了就停）
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    const need = projects.some((p) => p.discussing || p.phase === 'macro' || p.phase === 'arc');
    if (need && !pollRef.current) pollRef.current = setInterval(refresh, 10000);
    if (!need && pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    return () => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; } };
  }, [projects]);

  const roleName = (id: string) => roles.find((r) => r.id === id)?.name || id;
  const say = (pid: string, text: string) => setMsg((m) => ({ ...m, [pid]: text }));
  const savePin = async (pid: string) => {
    const draft = pinDraft[pid];
    if (!draft?.text.trim() || pinInFlight.current.has(pid)) return;
    pinInFlight.current.add(pid);
    // 结果未知时保留同一ID和原文，重试由服务端幂等确认，不造第二张便签。
    const id = draft.id || `pin-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    setPinDraft((m) => ({ ...m, [pid]: { ...draft, id } }));
    setPinSaving((m) => ({ ...m, [pid]: true }));
    const r = await post('/api/workbench/pinned-note', { projectId: pid, id, text: draft.text }).catch(() => null);
    if (r?.ok) {
      setPinDraft((m) => m[pid]?.id === id && m[pid]?.text === draft.text ? { ...m, [pid]: { id: '', text: '' } } : m);
      say(pid, '便签已贴好，下次讨论或写章会看见');
      refresh();
    } else say(pid, r?.error === 'WB_PIN_LIMIT' ? '便签已满：最多12张、合计4000字；原稿仍在输入框'
      : r?.error === 'WB_PIN_TEXT' ? '便签需为1～1000字；原稿仍在输入框'
      : `便签未保存：${r?.error || '连接中断，请重试'}`);
    pinInFlight.current.delete(pid);
    setPinSaving((m) => ({ ...m, [pid]: false }));
  };
  const deletePin = async (pid: string, id: string) => {
    const r = await post('/api/workbench/pinned-note-del', { projectId: pid, id }).catch(() => null);
    if (r?.ok) refresh();
    else say(pid, `便签未移除：${r?.error || '连接中断，请重试'}`);
  };

  const create = async () => {
    if (!form.aiId) return;
    const r = await post('/api/workbench/create', { ...form, roleName: roleName(form.aiId) }).catch(() => null);
    if (r?.ok) {
      setCreating(false); setForm({ aiId: currentAiId, title: '', genre: '', premise: '' });
      // 开书即开聊：立刻让作者和编辑上讨论桌
      void post('/api/workbench/work', { projectId: r.id }).catch(() => null);
      refresh();
    }
  };

  const work = async (pid: string) => {
    setBusy(pid); say(pid, '');
    try {
      const r = await post('/api/workbench/work', { projectId: pid });
      if (r?.ok && r.stage === 'chapter') say(pid, `✍️ 第${r.n}章写完了（${r.author ? r.author + '执笔 · ' : ''}${r.words}字${r.verdict ? ` · 编辑判定：${r.verdict}` : ''}）`);
      else if (r?.ok && r.stage === 'awaiting') say(pid, '📋 方案已定稿，往下翻——等你把关');
      else if (r?.ok && r.stage === 'discussing') say(pid, `💬 他们聊了几轮还在磨（第${r.turns || '?'}轮），过会儿再来看或再点一次`);
      else say(pid, `${r?.yield ? '⏳' : '✗'} ${r?.error || '没成功，再试一次'}`);
    } catch { say(pid, '✗ 网络没通，再试一次'); }
    setBusy(''); refresh();
  };

  const decide = async (pid: string, approve: boolean) => {
    const comment = (rejectNote[pid] || '').trim();
    if (!approve && !comment) { say(pid, '驳回时把你的想法写一句——他们要带着你的意见回讨论桌'); return; }
    setBusy(pid);
    const r = await post('/api/workbench/decision', { projectId: pid, approve, comment }).catch(() => null);
    if (r?.ok) {
      setRejectNote((m) => ({ ...m, [pid]: '' }));
      say(pid, approve ? '✅ 已批准——他们马上开始下一步（写正文/筹划下一卷）' : '↩️ 意见已带回讨论桌，他们接着磨');
    } else say(pid, `✗ ${r?.error || '没成功'}`);
    setBusy(''); refresh();
  };

  // 读方案/章节：拿到就同时存一份进手机——断网/服务器清理后照样能看（用户0715"正文要存在我手机上"）。
  // 七五〇批：本机副本从 localStorage 改存 IndexedDB（配额GB级，长篇连载不再被5MB挤到静默丢）；
  // 读取回退顺序 = 服务器 → IDB → 旧 localStorage（没跑过迁移的老副本也读得到）。
  const viewFile = async (pid: string, f: string) => {
    const key = `${pid}|${f}`;
    if (fileText[key]) return;
    const lsKey = `wb-file-${pid}-${f}`;
    const r = await fetch(`/api/workbench/text?id=${pid}&f=${encodeURIComponent(f)}`).then((x) => x.json()).catch(() => null);
    if (r?.text) {
      setFileText((m) => ({ ...m, [key]: r.text }));
      void idbSet(lsKey, r.text).catch(() => { /* 本机副本存不进就只在线看，不打断阅读 */ });
      return;
    }
    let cached = '';
    try { cached = String((await idbGet<string>(lsKey)) || ''); } catch { /* IDB 读不到往下走 */ }
    if (!cached) {
      try { cached = localStorage.getItem(lsKey) || ''; } catch { /* 读不到就算 */ }
    }
    setFileText((m) => ({ ...m, [key]: cached || '（还没有内容）' }));
  };

  const op = async (pid: string, o: string, extra: any = {}) => {
    await post('/api/workbench/op', { projectId: pid, op: o, ...extra }).catch(() => {});
    setConfirmDel(''); refresh();
  };

  const sendFb = async (pid: string) => {
    const text = (fb[pid] || '').trim();
    if (!text) return;
    const r = await post('/api/workbench/feedback', { projectId: pid, text }).catch(() => null);
    if (r?.ok) { setFb((m) => ({ ...m, [pid]: '' })); say(pid, '💌 反馈已经交给TA了（TA会记住你的评价）'); refresh(); }
  };

  // 讨论阶段：把你的话插进讨论桌（他们会马上接着你的话聊）
  const interject = async (pid: string) => {
    const text = (fb[pid] || '').trim();
    if (!text) return;
    const r = await post('/api/workbench/interject', { projectId: pid, text }).catch(() => null);
    if (r?.ok) { setFb((m) => ({ ...m, [pid]: '' })); say(pid, '🗣️ 你的话已经放上讨论桌，他们这就接着聊'); setOpenDiscuss((m) => ({ ...m, [pid]: true })); refresh(); }
    else say(pid, `✗ ${r?.error || '没插进去，再试一次'}`);
  };

  const saveAssistant = async () => {
    const conn = apiConnections.find((c) => c.id === asstForm.connId);
    if (!conn) return;
    const r = await post('/api/workbench/assistant', { name: asstForm.name || '编辑', baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.model, persona: asstForm.persona }).catch(() => null);
    if (r?.ok) { setShowSetup(false); refresh(); }
  };

  const phaseChip = (p: WbProject) => {
    const base = 'text-[9px] px-1.5 py-0.5 rounded-full';
    if (p.status === 'paused') return <span className={`${base} bg-gold/12 text-gold`}>暂停</span>;
    if (p.status === 'done') return <span className={`${base} bg-brown-light/12 text-brown-light/60`}>已完结</span>;
    switch (p.phase) {
      case 'macro': return <span className={`${base} bg-lavender/15 text-lavender`}>{p.discussing ? '正在讨论全书方案…' : `筹划全书 · 已聊${p.discussCount}轮`}</span>;
      case 'arc': return <span className={`${base} bg-lavender/15 text-lavender`}>{p.discussing ? `正在讨论第${p.arcK || 1}卷…` : `筹划第${p.arcK || 1}卷 · 已聊${p.discussCount}轮`}</span>;
      case 'await_macro': case 'await_arc': return <span className={`${base} bg-accent/18 text-accent font-medium`}>方案等你把关</span>;
      default: return <span className={`${base} bg-mint/12 text-mint`}>连载中</span>;
    }
  };

  const inputCls = 'w-full px-3 py-2 rounded-xl bg-white/60 dark:bg-black/25 border border-cream-dark/20 dark:border-white/10 text-[12.5px] text-brown placeholder:text-brown-light/30 outline-none';

  return (
    <div className="h-full overflow-y-auto overflow-x-hidden px-5 pt-3 pb-5 space-y-4 geo-pattern">
      {/* 一一四〇批：旧 SubPageHeader 平头换全站统一编辑刊头（金焦点=在写的书数） */}
      <EditorialHeader
        kicker="Writing Desk"
        title="工作台"
        subtitle="作者 × 助手 × 编辑，一桌人给你连载"
        focusValue={projects.length}
        focusLabel="books"
        controls={
          <>
            <button onClick={() => setShowSetup(!showSetup)} className="p-1.5 rounded-lg text-brown-light/45 hover:text-brown active:scale-95 transition-all" title="工作台设置"><Settings2 size={16} /></button>
            <button onClick={() => setCreating(!creating)} className="p-1.5 rounded-lg text-brown-light/45 hover:text-brown active:scale-95 transition-all"><Plus size={18} /></button>
          </>
        }
      />

      {/* 工作台设置：常驻编辑助手 + 额度拉闸 */}
      {showSetup && (
        <div className="glass-v4 rounded-2xl p-4 space-y-3 border modal-line">
          <div className="text-[12px] v4-ink flex items-center gap-1.5"><Users2 size={13} className="v4-gold" /> 作者 × 助手 × 编辑</div>
          <div className="text-[10.5px] v4-faint">
            助手席：{settings.assistant ? <b>{roleName(settings.assistant.aiId)}</b> : '空着'}
          </div>
          <div className="flex gap-2">
            <button onClick={() => setPickEditor(true)} className="flex-1 py-2 rounded-xl bg-accent/12 text-accent text-[12px]">{settings.assistant ? '换助手' : '选一个角色当助手'}</button>
            {settings.assistant && <button onClick={() => post('/api/workbench/assistant', { clear: true }).then(refresh)} className="px-3 py-2 rounded-xl text-brown-light/50 text-[11px]">撤席</button>}
          </div>
          <RolePickerModal open={pickEditor} onClose={() => setPickEditor(false)} title="谁来当助手"
            options={roles.map((r) => ({ id: r.id, name: r.name, color: r.color, avatar: r.avatar }))}
            value={settings.assistant?.aiId || ''}
            onSelect={(id) => { void post('/api/workbench/assistant', { aiId: id, name: roleName(id), ...roleChanFields(id) }).then(refresh); }} />
          <div className="text-[10.5px] v4-faint pt-1 border-t border-cream-dark/15 dark:border-white/8">
            编辑席：{settings.editor ? <><b>{settings.editor.name}</b>（{settings.editor.model}）</> : '空着'}
          </div>
          <div className="flex gap-2">
            <input value={asstForm.name} onChange={(e) => setAsstForm((f) => ({ ...f, name: e.target.value }))} placeholder="编辑的名字" className={`${inputCls} !w-28`} />
            <select value={asstForm.connId} onChange={(e) => setAsstForm((f) => ({ ...f, connId: e.target.value }))} className={`${inputCls} flex-1`}>
              <option value="">选一条 API 连接…</option>
              {apiConnections.map((c) => <option key={c.id} value={c.id}>{c.name || c.model}</option>)}
            </select>
          </div>
          <input value={asstForm.persona} onChange={(e) => setAsstForm((f) => ({ ...f, persona: e.target.value }))} placeholder="编辑人格（可留空）" className={inputCls} />
          <div className="flex gap-2">
            <button onClick={saveAssistant} disabled={!asstForm.connId} className="px-4 py-2 rounded-xl bg-accent/15 text-accent text-[12px] disabled:opacity-40">保存编辑</button>
            {settings.editor && <button onClick={() => post('/api/workbench/assistant', { clear: 'editor' }).then(refresh)} className="px-3 py-2 rounded-xl text-brown-light/50 text-[11px]">撤席</button>}
          </div>
          <div className="pt-2 border-t border-cream-dark/15 dark:border-white/8 space-y-1.5">
            <div className="text-[12px] v4-ink flex items-center gap-1.5"><ShieldAlert size={13} className="v4-gold" /> 额度拉闸</div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {[0, 20, 30, 40, 50].map((n) => (
                <button key={n} onClick={() => post('/api/workbench/quota-floor', { pct: n }).then(refresh)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] border transition ${settings.quotaFloor === n ? 'bg-accent/15 text-accent border-accent/30' : 'text-brown-light/50 border-cream-dark/20 dark:border-white/10'}`}>
                  {n === 0 ? '不设' : `剩${n}%停`}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {creating && (
        <div className="glass-v4 rounded-2xl p-4 space-y-2.5 border modal-line">
          <div className="text-[12px] v4-ink">开一本新书</div>
          <button onClick={() => setPickRole(true)} className={`${inputCls} text-left`}>
            作者：{roleName(form.aiId)} <span className="text-brown-light/35 text-[10px]">点击换人</span>
          </button>
          <RolePickerModal open={pickRole} onClose={() => setPickRole(false)} title="谁来写这本书" options={roles.map((r) => ({ id: r.id, name: r.name, color: r.color, avatar: r.avatar }))} value={form.aiId} onSelect={(id) => setForm((f) => ({ ...f, aiId: id }))} />
          {([['title', '书名（可留空，让他们讨论着起）'], ['genre', '题材方向（可留空）'], ['premise', '一句话想法（可留空）']] as const).map(([k, ph]) => (
            <input key={k} value={(form as any)[k]} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} placeholder={ph} className={inputCls} />
          ))}
          <div className="flex gap-2">
            <button onClick={create} className="flex-1 py-2 rounded-xl bg-accent/15 text-accent text-[12px]">开书 · 他们先讨论方案给你看</button>
            <button onClick={() => setCreating(false)} className="px-4 py-2 rounded-xl bg-cream-dark/10 dark:bg-white/[0.05] text-brown-light/55 text-[12px]">先不了</button>
          </div>
        </div>
      )}

      {/* 三人桌按书换人（一六一批）：作者/助手/编辑都能换；助手可"跟全局/本书不要"，编辑可"用全局"。
          八九四批：这个弹窗以前renders在上面 creating&&(...) 块里——书卡上的换人按钮（作者/助手/编辑下划线字）
          在没开"开新书"表单时点了只改状态、弹窗根本不在DOM里=死按钮。提到页面级常驻。 */}
      <RolePickerModal
        open={!!pickBookRole}
        onClose={() => setPickBookRole(null)}
        title={pickBookRole?.seat === 'author' ? '这本书换谁来写' : pickBookRole?.seat === 'assistant' ? '这本书谁当助手' : '这本书谁当编辑'}
        options={[
          ...(pickBookRole?.seat === 'assistant' ? [{ id: '', name: '跟全局设置' }, { id: 'none', name: '本书不要助手' }] : []),
          ...(pickBookRole?.seat === 'editor' ? [{ id: '', name: '用全局编辑' }] : []),
          ...roles.map((r) => ({ id: r.id, name: r.name, color: r.color, avatar: r.avatar })),
        ] as any}
        value={pickBookRole ? (pickBookRole.seat === 'author' ? (projects.find((x) => x.id === pickBookRole.pid)?.aiId || '') : pickBookRole.seat === 'assistant' ? (projects.find((x) => x.id === pickBookRole.pid)?.assistantAiId || '') : (projects.find((x) => x.id === pickBookRole.pid)?.editorAiId || '')) : ''}
        onSelect={(id) => {
          const b = pickBookRole; if (!b) return;
          const body: any = { projectId: b.pid };
          if (id && id !== 'none') body.chan = { aiId: id, name: roleName(id), ...roleChanFields(id) };
          if (b.seat === 'author') { if (!id) return; body.authorAiId = id; body.authorName = roleName(id); }
          else if (b.seat === 'assistant') body.assistantAiId = id; // ''=跟全局 'none'=本书不要
          else body.editorAiId = id; // ''=用全局
          void post('/api/workbench/project-roles', body).then(refresh);
          setPickBookRole(null);
        }} />

      {loading && <div className="text-center v4-faint text-[11px] py-8">翻一下TA的书桌…</div>}
      {!loading && !projects.length && !creating && (
        <EmptyState en="Empty Desk" zh="书桌还是空的，点右上角 + 给TA开第一本书" icon={<Briefcase size={20} strokeWidth={1.4} />} />
      )}

      {projects.map((p) => {
        const planFiles: { f: string; label: string }[] = [];
        if (p.outline && p.phase !== 'macro' && p.phase !== 'await_macro') planFiles.push({ f: 'plan-macro.md', label: '全书方案' });
        for (const a of p.arcs || []) planFiles.push({ f: `plan-arc${a.k}.md`, label: `第${a.k}卷方案` });
        const inDiscussion = p.phase === 'macro' || p.phase === 'arc';
        const awaiting = p.phase === 'await_macro' || p.phase === 'await_arc';
        return (
          <div key={p.id} className="glass-v4 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-[14px] v4-ink font-serif truncate">《{p.title || '未命名 · 讨论中'}》</div>
                {/* 三人桌按书可换（一六一批）：点名字换人，虚线下划线=可点 */}
                <div className="text-[10px] v4-faint mt-0.5 flex items-center gap-1 flex-wrap">
                  <button onClick={() => setPickBookRole({ pid: p.id, seat: 'author' })} className="underline decoration-dotted underline-offset-2">{p.roleName || roleName(p.aiId)}</button>
                  <span>×</span>
                  <button onClick={() => setPickBookRole({ pid: p.id, seat: 'assistant' })} className="underline decoration-dotted underline-offset-2">
                    {p.assistantAiId === 'none' ? '无助手' : p.assistantAiId ? `${roleName(p.assistantAiId)}(助手)` : settings.assistant ? `${settings.assistant.name || roleName(settings.assistant.aiId)}(助手)` : '选助手'}
                  </button>
                  <span>×</span>
                  <button onClick={() => setPickBookRole({ pid: p.id, seat: 'editor' })} className="underline decoration-dotted underline-offset-2">{p.editorAiId ? `${roleName(p.editorAiId)}(编辑)` : settings.editor?.name || '编辑'}</button>
                  <span>{p.genre ? `· ${p.genre} ` : ''}· {p.chapters.length}章 · 约{Math.round(p.totalWords / 100) / 10}千字</span>
                </div>
              </div>
              {phaseChip(p)}
            </div>

            {msg[p.id] && <div className="text-[11px] leading-relaxed v4-sub bg-cream-dark/8 dark:bg-white/[0.04] rounded-xl px-2.5 py-2">{msg[p.id]}</div>}

            {/* ══ 三块（用户0715定版顺序）：记事本 → 讨论 → 正文；界面零解释文案 ══ */}

            {/* ── 记事本（一六一批起始终显示：资料库要能在开书第一天就用） ── */}
            {(
              <div className="rounded-xl border border-cream-dark/20 dark:border-white/8 p-3 space-y-2">
                <div className="text-[10px] v4-faint tracking-wide flex items-center gap-1.5"><FileText size={11} /> 记事本</div>
                <div className="text-[10.5px] v4-sub">
                  {p.phase === 'write' ? `第${(p.arcs?.length || 0) || 1}卷连载中` : awaiting ? '方案等你把关' : inDiscussion ? (p.phase === 'macro' ? '筹划全书' : `筹划第${p.arcK || 1}卷`) : p.status === 'done' ? '已完结' : '—'}
                  · {p.chapters.length}章 · 约{Math.round(p.totalWords / 100) / 10}千字
                </div>
                {p.notebook && (
                  <div className="text-[11.5px] v4-sub leading-relaxed whitespace-pre-wrap max-h-[42vh] overflow-y-auto rounded-lg bg-accent/[0.06] dark:bg-accent/[0.05] p-3 border border-accent/15">
                    {p.notebook}
                  </div>
                )}
                <div className="space-y-1.5">
                  <div className="text-[10.5px] v4-faint">贴给他们的便签 · 下次讨论和写章可见</div>
                  {(p.pinnedNotes || []).map((note) => (
                    <div key={note.id} className="flex items-start gap-2 rounded-lg bg-accent/[0.06] dark:bg-accent/[0.05] p-2 border border-accent/15">
                      <div className="flex-1 min-w-0 text-[11px] v4-sub leading-relaxed whitespace-pre-wrap break-words">{note.text}</div>
                      <button type="button" aria-label="移除便签" onClick={() => void deletePin(p.id, note.id)} className="p-2 -m-1 text-maple/70 shrink-0"><Trash2 size={11} /></button>
                    </div>
                  ))}
                  <textarea value={pinDraft[p.id]?.text || ''}
                    onChange={(e) => setPinDraft((m) => ({ ...m, [p.id]: { id: '', text: e.target.value } }))}
                    placeholder="写给这本书的便签（原话保留，最多1000字）"
                    className="w-full h-16 rounded-lg bg-white/45 dark:bg-black/20 border border-cream-dark/15 dark:border-white/8 p-2 text-[11px] v4-sub" />
                  <div className="flex items-center gap-2">
                    <button type="button" disabled={!pinDraft[p.id]?.text?.trim() || !!pinSaving[p.id]} onClick={() => void savePin(p.id)}
                      className="px-2.5 py-1 rounded-lg text-[10.5px] bg-accent/12 text-accent disabled:opacity-40">贴便签</button>
                    <span className="text-[10px] v4-faint">{pinDraft[p.id]?.text?.length || 0}/1000</span>
                  </div>
                </div>
                {planFiles.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {planFiles.map(({ f, label }) => (
                      <button key={f} onClick={() => { const cur = openPlanFile[p.id] === f ? '' : f; setOpenPlanFile((m) => ({ ...m, [p.id]: cur })); if (cur) void viewFile(p.id, f); }}
                        className={`px-2 py-1 rounded-lg text-[10.5px] border ${openPlanFile[p.id] === f ? 'bg-accent/12 text-accent border-accent/25' : 'text-brown-light/55 border-cream-dark/20 dark:border-white/10'}`}>
                        {label}
                      </button>
                    ))}
                    <a href={`/api/workbench/download?id=${p.id}&what=plans`} className="px-2 py-1 rounded-lg text-[10.5px] text-brown-light/55 border border-cream-dark/20 dark:border-white/10 flex items-center gap-1"><Download size={10} />方案合集</a>
                  </div>
                )}
                {openPlanFile[p.id] && fileText[`${p.id}|${openPlanFile[p.id]}`] && (
                  <div className="text-[11.5px] v4-sub leading-relaxed whitespace-pre-wrap max-h-[40vh] overflow-y-auto rounded-lg bg-white/45 dark:bg-black/20 p-3 border border-cream-dark/15 dark:border-white/8">
                    {fileText[`${p.id}|${openPlanFile[p.id]}`]}
                  </div>
                )}
                {p.bible && (
                  <div>
                    <button onClick={() => setShowBible((m) => ({ ...m, [p.id]: !m[p.id] }))} className="text-[10.5px] v4-faint flex items-center gap-1">
                      {showBible[p.id] ? <ChevronUp size={10} /> : <ChevronDown size={10} />} 前情备忘
                    </button>
                    {showBible[p.id] && (
                      <div className="mt-1.5 text-[11px] v4-sub leading-relaxed whitespace-pre-wrap max-h-[36vh] overflow-y-auto rounded-lg bg-white/45 dark:bg-black/20 p-3 border border-cream-dark/15 dark:border-white/8">
                        {p.bible}
                      </div>
                    )}
                  </div>
                )}
                {/* ── 资料库（一六一批）：上传给三人桌学习；原文只留服务器可删，讨论/写作只看蒸馏要点，不烧额度 ── */}
                <div className="space-y-1.5">
                  <button onClick={() => setShowMat((m) => ({ ...m, [p.id]: !m[p.id] }))} className="text-[10.5px] v4-faint flex items-center gap-1">
                    {showMat[p.id] ? <ChevronUp size={10} /> : <ChevronDown size={10} />} 资料{(p.materials?.length || 0) > 0 ? ` · ${p.materials!.length}份` : ''}
                  </button>
                  {showMat[p.id] && (
                    <div className="space-y-1.5">
                      {(p.materials || []).map((m) => (
                        <div key={m.id} className="flex items-start gap-2 text-[10.5px] v4-sub rounded-lg bg-white/35 dark:bg-black/15 p-2 border border-cream-dark/12 dark:border-white/6">
                          <div className="flex-1 min-w-0">
                            <span className="v4-ink">{m.title}</span>
                            <div className="v4-faint leading-relaxed mt-0.5 whitespace-pre-wrap max-h-24 overflow-y-auto">{m.digest}</div>
                          </div>
                          <button onClick={() => post('/api/workbench/material-del', { projectId: p.id, id: m.id }).then(refresh)} className="p-2.5 -m-2 text-maple/70 shrink-0 active:scale-95 transition-all"><Trash2 size={11} /></button>
                        </div>
                      ))}
                      <textarea
                        value={matDraft[p.id]?.text || ''}
                        onChange={(e) => setMatDraft((m) => ({ ...m, [p.id]: { title: m[p.id]?.title || '', text: e.target.value } }))}
                        placeholder="粘贴想让他们学习的资料（设定 / 知识 / 文风参考…），或用「选文件」"
                        className="w-full h-16 rounded-lg bg-white/45 dark:bg-black/20 border border-cream-dark/15 dark:border-white/8 p-2 text-[11px] v4-sub"
                      />
                      <div className="flex items-center gap-1.5">
                        <input
                          value={matDraft[p.id]?.title || ''}
                          onChange={(e) => setMatDraft((m) => ({ ...m, [p.id]: { title: e.target.value, text: m[p.id]?.text || '' } }))}
                          placeholder="资料标题"
                          className="flex-1 min-w-0 rounded-lg bg-white/45 dark:bg-black/20 border border-cream-dark/15 dark:border-white/8 px-2 py-1 text-[11px]"
                        />
                        <label className="px-2 py-1 rounded-lg text-[10.5px] text-brown-light/55 border border-cream-dark/20 dark:border-white/10 cursor-pointer shrink-0">
                          选文件
                          <input type="file" accept=".txt,.md" className="hidden" onChange={(e) => {
                            const f = e.target.files?.[0]; e.target.value = '';
                            if (!f) return;
                            const rd = new FileReader();
                            rd.onload = () => setMatDraft((m) => ({ ...m, [p.id]: { title: m[p.id]?.title || f.name.replace(/\.(txt|md)$/i, ''), text: String(rd.result || '') } }));
                            rd.readAsText(f);
                          }} />
                        </label>
                        <button
                          disabled={!matDraft[p.id]?.text?.trim() || busy === `mat-${p.id}`}
                          onClick={async () => {
                            setBusy(`mat-${p.id}`);
                            await post('/api/workbench/material', { projectId: p.id, title: matDraft[p.id]?.title, text: matDraft[p.id]?.text }).catch(() => {});
                            setMatDraft((m) => ({ ...m, [p.id]: { title: '', text: '' } }));
                            setBusy(''); refresh();
                          }}
                          className="px-2.5 py-1 rounded-lg text-[10.5px] bg-accent/12 text-accent disabled:opacity-40 shrink-0">
                          {busy === `mat-${p.id}` ? '蒸馏中…' : '交给编辑'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ── 讨论 ── */}
            {(inDiscussion || awaiting || (p.discuss?.length || 0) > 0) && p.status === 'active' && (
              <div className="rounded-xl border border-cream-dark/20 dark:border-white/8 p-3 space-y-2.5">
                <div className="text-[10px] v4-faint tracking-wide flex items-center gap-1.5"><FileText size={11} /> 讨论</div>

                {awaiting && p.pendingPlan && (
                  <div className="space-y-2">
                    <div className="text-[11px] text-accent font-medium">{p.pendingPlan.kind === 'macro' ? '全书方案' : `第${p.pendingPlan.k}卷方案`}已定稿，等你拍板：</div>
                    <div className="text-[11.5px] v4-sub leading-relaxed whitespace-pre-wrap max-h-[42vh] overflow-y-auto rounded-lg bg-white/45 dark:bg-black/20 p-3 border border-cream-dark/15 dark:border-white/8">{p.pendingPlan.text}</div>
                    <div className="flex gap-2">
                      <button onClick={() => decide(p.id, true)} disabled={busy === p.id} className="flex-1 py-2 rounded-xl bg-mint/15 text-mint text-[12px] font-medium disabled:opacity-50">
                        {p.pendingPlan.kind === 'arc' ? '✓ 这卷已敲定，开始写第1章' : '✓ 全书已敲定，开始筹划第1卷'}
                      </button>
                      <a href={`/api/workbench/download?id=${p.id}&what=plans`} className="px-3 py-2 rounded-xl bg-cream-dark/10 dark:bg-white/[0.05] text-brown-light/60 text-[11px] flex items-center gap-1"><Download size={11} />方案</a>
                    </div>
                    <div className="flex gap-2">
                      <input value={rejectNote[p.id] || ''} onChange={(e) => setRejectNote((m) => ({ ...m, [p.id]: e.target.value }))}
                        placeholder="你的意见…" className={`${inputCls} flex-1 !py-1.5 !text-[11.5px]`} />
                      <button onClick={() => decide(p.id, false)} disabled={busy === p.id} className="px-3 py-1.5 rounded-xl bg-gold/12 text-gold text-[11px] shrink-0 disabled:opacity-50">驳回重议</button>
                    </div>
                  </div>
                )}

                {(p.discuss?.length || 0) > 0 && (
                  <div>
                    <button onClick={() => setOpenDiscuss((m) => ({ ...m, [p.id]: !m[p.id] }))} className="text-[10.5px] v4-faint flex items-center gap-1">
                      {openDiscuss[p.id] ? <ChevronUp size={10} /> : <ChevronDown size={10} />} 讨论桌（{p.discuss!.length}轮{p.discussing ? ' · 正在聊…' : ''}）
                    </button>
                    {openDiscuss[p.id] && (
                      <div className="mt-1.5 space-y-2 max-h-[40vh] overflow-y-auto">
                        {p.discuss!.map((t, i) => (
                          <div key={i} className={`rounded-lg p-2.5 border ${t.who === 'user' ? 'bg-accent/8 border-accent/20' : 'bg-white/40 dark:bg-black/20 border-cream-dark/12 dark:border-white/6'}`}>
                            <div className="text-[9.5px] v4-faint mb-0.5">{t.who === 'user' ? '你' : t.name}{t.stance === 'final' ? ' · 可以定稿' : ''}</div>
                            <div className="text-[11px] v4-sub leading-relaxed whitespace-pre-wrap">{t.text}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {inDiscussion && (
                  <div className="flex items-center gap-2">
                    <input value={fb[p.id] || ''} onChange={(e) => setFb((m) => ({ ...m, [p.id]: e.target.value }))}
                      onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && interject(p.id)}
                      placeholder="插话…"
                      className={`${inputCls} flex-1 !py-1.5 !text-[11.5px]`} />
                    <button onClick={() => interject(p.id)} className="text-[11px] text-accent shrink-0">插话</button>
                  </div>
                )}
              </div>
            )}

            {/* ── 正文 ── */}
            {p.chapters.length > 0 && (
              <div className="rounded-xl border border-cream-dark/20 dark:border-white/8 p-3 space-y-2">
                <div className="text-[10px] v4-faint tracking-wide flex items-center gap-1.5"><BookOpen size={11} /> 正文</div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {p.chapters.slice(-24).map((c) => (
                    <button key={c.n}
                      onClick={() => { const cur = openChapter[p.id] === c.n ? 0 : c.n; setOpenChapter((m) => ({ ...m, [p.id]: cur })); if (cur) void viewFile(p.id, `ch${c.n}.md`); }}
                      className={`px-2 py-1 rounded-lg text-[10.5px] border ${openChapter[p.id] === c.n ? 'bg-accent/12 text-accent border-accent/25' : 'text-brown-light/55 border-cream-dark/20 dark:border-white/10'}`}
                      title={c.verdict ? `编辑判定：${c.verdict}` : ''}>
                      {c.n}{c.verdict === '可发' ? '✓' : ''}
                    </button>
                  ))}
                  <a href={`/api/workbench/download?id=${p.id}`} className="px-2 py-1 rounded-lg text-[10.5px] text-brown-light/55 border border-cream-dark/20 dark:border-white/10 flex items-center gap-1"><Download size={10} />全书</a>
                </div>
                {!!openChapter[p.id] && fileText[`${p.id}|ch${openChapter[p.id]}.md`] && (
                  <div className="text-[12px] v4-sub leading-[1.9] whitespace-pre-wrap max-h-[52vh] overflow-y-auto rounded-lg bg-white/45 dark:bg-black/20 p-3.5 border border-cream-dark/15 dark:border-white/8 font-serif">
                    {fileText[`${p.id}|ch${openChapter[p.id]}.md`]}
                  </div>
                )}
              </div>
            )}

            {/* 操作行 */}
            <div className="flex items-center gap-2 flex-wrap">
              {p.status === 'active' && !awaiting && (
                <button onClick={() => work(p.id)} disabled={busy === p.id || p.discussing}
                  className="px-3 py-1.5 rounded-xl text-[11px] bg-accent/12 text-accent flex items-center gap-1.5 disabled:opacity-50">
                  {busy === p.id || p.discussing ? <Loader2 size={11} className="animate-spin" /> : <PenLine size={11} />}
                  {p.discussing ? '他们正在讨论…' : inDiscussion ? '让他们开工讨论' : `让TA写第${p.chapters.length + 1}章`}
                </button>
              )}
              {inDiscussion && p.status === 'active' && (
                <span className="flex items-center gap-1.5 text-[10px] v4-faint w-full">
                  讨论范围：
                  <input type="text" inputMode="numeric" defaultValue={p.talkMin || 6}
                    onBlur={(e) => op(p.id, 'talk', { min: Number(e.target.value) || 6, max: p.talkMax || 12 })}
                    className="w-12 px-1.5 py-0.5 rounded-lg bg-white/60 dark:bg-black/25 border border-cream-dark/20 dark:border-white/10 text-center text-brown outline-none" />
                  ～
                  <input type="text" inputMode="numeric" defaultValue={p.talkMax || 12}
                    onBlur={(e) => op(p.id, 'talk', { min: p.talkMin || 6, max: Number(e.target.value) || 12 })}
                    className="w-12 px-1.5 py-0.5 rounded-lg bg-white/60 dark:bg-black/25 border border-cream-dark/20 dark:border-white/10 text-center text-brown outline-none" />
                  轮
                  {(p.discussCount || 0) > 0 && <span className="text-accent/70">已聊{p.discuss?.filter((t) => t.who !== 'user').length ?? p.discussCount}轮</span>}
                </span>
              )}
              {p.status === 'active' && <button onClick={() => op(p.id, 'pause')} className="p-1.5 text-brown-light/40" title="暂停"><Pause size={13} /></button>}
              {p.status === 'paused' && <button onClick={() => op(p.id, 'resume')} className="p-1.5 text-mint/70" title="继续"><Play size={13} /></button>}
              {p.status !== 'done' && p.chapters.length > 0 && <button onClick={() => op(p.id, 'done')} className="p-1.5 text-brown-light/40" title="完结"><CheckCircle2 size={13} /></button>}
              <button onClick={() => (confirmDel === p.id ? op(p.id, 'delete') : setConfirmDel(p.id))}
                className={`p-1.5 ml-auto ${confirmDel === p.id ? 'text-maple' : 'text-brown-light/30'}`}
                title={confirmDel === p.id ? '再点一次真删（连正文一起）' : '删除'}>
                <Trash2 size={13} />
              </button>
              {confirmDel === p.id && <span className="text-[9.5px] text-maple">再点一次就真删了</span>}
            </div>

            {/* 自动档：持续工作 + 低峰 + 每日上限 */}
            {p.status === 'active' && (
              <div className="flex items-center gap-2 flex-wrap text-[10.5px]">
                <button
                  onClick={() => op(p.id, 'auto', { on: !p.auto?.on, maxPerDay: p.auto?.maxPerDay || 3 })}
                  className={`px-2.5 py-1 rounded-lg border transition ${p.auto?.on ? 'bg-mint/12 text-mint border-mint/25' : 'bg-cream-dark/10 dark:bg-white/[0.05] text-brown-light/55 border-transparent'}`}>
                  {p.auto?.on ? '🟢 自动档：开' : '⚪ 自动档：关'}
                </button>
                {p.auto?.on && (
                  <>
                    <span className="v4-faint">每天最多</span>
                    {[1, 3, 5, 8].map((n) => (
                      <button key={n} onClick={() => op(p.id, 'auto', { on: true, maxPerDay: n })}
                        className={`px-2 py-0.5 rounded-md ${(p.auto?.maxPerDay || 3) === n ? 'bg-accent/15 text-accent' : 'text-brown-light/45'}`}>
                        {n}章
                      </button>
                    ))}
                    <button onClick={() => op(p.id, 'offpeak', { on: !(p.offPeakOnly ?? true) })}
                      className={`px-2 py-0.5 rounded-md border ${(p.offPeakOnly ?? true) ? 'bg-sage/12 text-sage border-sage/25' : 'text-brown-light/45 border-cream-dark/20'}`}>
                      {(p.offPeakOnly ?? true) ? '只挑低峰写' : '全天都写'}
                    </button>
                  </>
                )}
              </div>
            )}

            {/* 读后感（写作/完结阶段；讨论阶段的插话框在①讨论块里，不重复出） */}
            {!inDiscussion && (
              <div className="flex items-center gap-2">
                <MessageSquareHeart size={12} className="v4-faint shrink-0" />
                <input value={fb[p.id] || ''} onChange={(e) => setFb((m) => ({ ...m, [p.id]: e.target.value }))}
                  onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && sendFb(p.id)}
                  placeholder="读后感/评价，TA会记住…"
                  className="flex-1 px-2.5 py-1.5 rounded-xl bg-white/50 dark:bg-black/20 border border-cream-dark/15 dark:border-white/8 text-[11.5px] text-brown placeholder:text-brown-light/30 outline-none" />
                <button onClick={() => sendFb(p.id)} className="text-[11px] text-accent shrink-0">递给TA</button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
