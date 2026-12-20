import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { usePomodoroStore } from '../stores/pomodoroStore';
// ── 督促台 v2（2026-07-12 第八十二批·用户对照CATO参考图点名重做）──
// 用户两条硬要求：①CATO除微信外的功能都要有——随口一句拆任务/日程待办分类/提前+到点提醒/大目标拆步骤/
// 专注/一周日期条+完成进度+习惯(每天重复↻)；②页面要"一块一块看得清的板块卡"，不要散开的编辑感排版。
// 所以本页是明确的四张功能卡（随口一说/今日待办/大目标/专注），每卡带编号和标题——别改回去盒子风。
// 服务器侧：到点/提前1小时 Bark、习惯任务每天自动滚动、进度写进助手角色记忆（记忆互通）。
import { useState, useEffect, useRef } from 'react';
import { bjDayKey, bjDayIndex, bjWeekday } from '../utils/bjTime.ts';
import { Target, RefreshCw, X, Loader2, Sparkles, Timer, ChevronDown, ChevronUp, CalendarDays, Flag, Repeat, Compass, ArrowLeft } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { resolveRoleCreativeConn, resolveSystemAiConn, sysAiComplete } from '../utils/summaryGen';
import { Expl } from '../components/Expl';
import { ReminderFeedbackSettings } from '../components/ReminderFeedback';

interface AsstTask { id: string; text: string; date: string | null; time: string | null; repeat?: 'daily' | null; status: 'pending' | 'done' | 'missed'; createdAt: string }
interface AsstStep { text: string; ddl: string | null; done: boolean }
interface AsstMilestone { title: string; steps: AsstStep[] }
// 四层计划（一一七批）：direction=这个目标背后的方向；milestones=阶段里程碑（有它时 steps 是服务器拍平的兼容视图）
interface AsstGoal { id: string; title: string; direction?: string; milestones?: AsstMilestone[]; steps: AsstStep[]; createdAt: string; doneAt?: string }
interface AsstCfg { assistantId?: string; roleName?: string; share?: boolean; barkSet?: boolean }

const dstr = (d: Date) => d.toISOString().slice(0, 10); // d一律是承载北京日历日的UTC午夜Date，ISO前10位即北京日期键
const todayStr = () => bjDayKey();
const WD = ['日', '一', '二', '三', '四', '五', '六'];

async function aiJson(conn: { baseUrl: string; apiKey: string; model: string; modelOverride: string }, system: string, user: string): Promise<any | null> {
  const parse = (text: string) => { const m = text.match(/\{[\s\S]*\}/); try { return m ? JSON.parse(m[0]) : null; } catch { return null; } };
  try {
    const r = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      // 一三一批：督促台是用户在等结果的解析——purpose 不带 background，桥接不把它当后台让路掉（桥接注释里本来就是这么设计的）。
      body: JSON.stringify({ baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.modelOverride || conn.model, system, purpose: 'assistant', messages: [{ role: 'user', content: user }], maxTokens: 800 }),
    }, { fetcher: fetch });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error('relay failed');
    const j = parse(String(d?.text || ''));
    if (j) return j;
    throw new Error('no json');
  } catch {
    // 第九十六批·保底：选的通道没成 → 走系统AI统一入口(带保底通道)再试一次，切换会在顶部亮出来
    const fb = await sysAiComplete({ system, messages: [{ role: 'user', content: user }], maxTokens: 800, purpose: 'assistant' }).catch(() => null);
    return fb ? parse(fb.text) : null;
  }
}

// 统一的功能卡外壳：编号徽 + 粗标题 + 一句说明，边界清清楚楚（用户点名要"看得清板块"）
function Card({ no, icon: Icon, title, desc, children }: { no: string; icon: any; title: string; desc: string; children: any }) {
  return (
    <div className="rounded-2xl border border-cream-dark/35 dark:border-accent/14 bg-white/60 dark:bg-[#1c1a17]/60 backdrop-blur-sm p-4 space-y-3 shadow-sm">
      <div className="flex items-center gap-2.5">
        <span className="w-7 h-7 rounded-xl bg-accent/12 text-accent flex items-center justify-center shrink-0"><Icon size={14} strokeWidth={1.8} /></span>
        <div className="min-w-0">
          <div className="text-[13.5px] font-medium text-brown leading-tight"><span className="text-accent/70 font-display mr-1.5">{no}</span>{title}</div>
          <div className="text-[10px] text-brown-light/45 mt-0.5 truncate">{desc}</div>
        </div>
      </div>
      {children}
    </div>
  );
}

export function AssistantPage() {
  const roles = useAppStore((s) => s.roles);
  const barkKey = useAppStore((s) => s.barkKey);
  const setPage = useAppStore((s) => s.setPage);
  const [tasks, setTasks] = useState<AsstTask[]>([]);
  const [goals, setGoals] = useState<AsstGoal[]>([]);
  const [cfg, setCfg] = useState<AsstCfg>({});
  const [refreshing, setRefreshing] = useState(false);
  const [msg, setMsg] = useState('');
  const msgTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = (s: string) => {
    setMsg(s);
    if (msgTimer.current) clearTimeout(msgTimer.current);
    msgTimer.current = setTimeout(() => { setMsg(''); msgTimer.current = null; }, 5000);
  };
  // 五七五〇批：没配 Bark 时成功提示「去设置」可点。只跳转，不自动跳、不改拆任务/提醒。
  const stayMsg = (s: string) => {
    if (msgTimer.current) { clearTimeout(msgTimer.current); msgTimer.current = null; }
    setMsg(s);
  };

  const load = async () => {
    try {
      const response = await fetch('/api/assistant/state');
      if (!response.ok) throw new Error();
      const d = await response.json();
      setTasks(Array.isArray(d?.tasks) ? d.tasks : []);
      setGoals(Array.isArray(d?.goals) ? d.goals : []);
      setCfg(d?.cfg || {});
    } catch { say('服务器没接到，稍后再试'); }
  };
  useEffect(() => { load(); }, []);
  const handleRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const op = async (body: any): Promise<boolean> => {
    try {
      const d = await (await fetch('/api/assistant/op', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
      if (!d?.ok) { say(d?.error || '没成功'); return false; }
      await load();
      return true;
    } catch { say('服务器没接到'); return false; }
  };

  const assistant = roles.find((r) => r.id === cfg.assistantId);
  // 第九十六批·用户点名：督促台也能选宠物当督促员——宠物本来就是带 isPet 的角色，记忆/通道那套全通用。
  const normalRoles = roles.filter((r) => !(r as any).isPet);
  const petRoles = roles.filter((r) => (r as any).isPet);
  const focusStep = (goalId: string, step: number, text: string) => {
    const timer = usePomodoroStore.getState();
    if (!timer.isRunning && timer.elapsed === 0 && !timer.showFinish && timer.isWork) {
      const owner = cfg.assistantId || useAppStore.getState().currentAiId;
      timer.setTaskLabel(text); timer.setSourceTodoId(null);
      timer.setSourceAssistantStep({ goalId, step, text }); timer.claimOwner(owner); timer.start(owner);
      useAppStore.getState().setPageRoleView('todo', owner);
    }
    try { sessionStorage.setItem('pgy-time-planning-entry-v1', 'focus'); } catch { /* 本次导航仍可用 */ }
    setPage('todo');
  };
  const saveCfg = (patch: any) => {
    const r = patch.assistantId ? roles.find((x) => x.id === patch.assistantId) : assistant;
    const isUrl = (s?: string) => !!s && /^https?:\/\//.test(s);
    op({ op: 'cfg', cfg: { barkKey: barkKey || '', roleName: r?.name || '', iconUrl: [(r as any)?.avatarUrl, r?.avatar].find(isUrl) || '', ...patch } });
  };

  // ── ① 随口一说 ──
  const [quick, setQuick] = useState('');
  const [parsing, setParsing] = useState(false);
  const [confirming, setConfirming] = useState(false); // 九九三批：确认写库加载态（任务/目标两处共用）
  const [preview, setPreview] = useState<Array<{ time: string | null; date: string | null; text: string; repeat: 'daily' | null }>>([]);
  const connOf = () => (cfg.assistantId ? resolveRoleCreativeConn(cfg.assistantId) : null) || resolveSystemAiConn();
  const parseQuick = async () => {
    const text = quick.trim(); if (!text) return;
    const conn = connOf();
    if (!conn) { say('先选一个助手角色（或设置→系统AI）'); return; }
    setParsing(true);
    const week = WD[bjWeekday()];
    const j = await aiJson(conn,
      `把一段随口说的话拆成一件件要做的事，输出纯JSON（不要任何其他文字）：{"schedule":[{"time":"HH:MM","date":"YYYY-MM-DD（今天可省略）","text":"事","repeat":"daily或null"}],"todos":["没有时间点的事"]}。有明确时间点的进schedule（"下午4点"→16:00，"明天上午9点"要带date）；"每天/每晚xx"这种习惯类 repeat 填 "daily"；没有时间的进todos。今天是${todayStr()}（周${week}）。`,
      text);
    setParsing(false);
    if (!j) { say('这次没拆出来，再试一次或换个说法'); return; }
    const rows: Array<{ time: string | null; date: string | null; text: string; repeat: 'daily' | null }> = [];
    for (const s of (Array.isArray(j.schedule) ? j.schedule : [])) {
      const tm = String(s?.time || '').match(/^(\d{1,2}):(\d{2})$/);
      if (tm && s?.text) rows.push({ time: `${tm[1].padStart(2, '0')}:${tm[2]}`, date: /^\d{4}-\d{2}-\d{2}$/.test(String(s?.date || '')) ? s.date : null, text: String(s.text).slice(0, 200), repeat: s?.repeat === 'daily' ? 'daily' : null });
    }
    for (const t of (Array.isArray(j.todos) ? j.todos : [])) if (t) rows.push({ time: null, date: null, text: String(t).slice(0, 200), repeat: null });
    if (!rows.length) { say('没拆出可安排的事'); return; }
    setPreview(rows);
  };
  const confirmPreview = async () => {
    if (confirming) return;
    setConfirming(true); // 九九三批：确认写库期间转圈+防双击
    try {
      if (await op({ op: 'addTasks', items: preview })) {
        setPreview([]); setQuick(''); saveCfg({});
        if (cfg.barkSet || barkKey) say('排好了，到点会提醒你');
        else stayMsg('排好了（想要手机提醒，去设置里填 Bark 钥匙）');
      }
    } finally { setConfirming(false); }
  };

  // ── ② 今日待办：一周日期条 + 进度 ──
  const today = todayStr();
  const [selDate, setSelDate] = useState(today);
  const weekDates = (() => {
    const start = bjDayIndex() - bjWeekday(); // 本周日的北京日序
    return Array.from({ length: 7 }, (_, i) => new Date((start + i) * 86400000)); // UTC午夜承载北京日历日
  })();
  const dayTasks = tasks.filter((t) => t.time && (t.date === selDate || (selDate === today && t.status === 'pending' && (t.date || '') < today)));
  const anytime = tasks.filter((t) => !t.time && t.status !== 'done');
  const doneRecent = tasks.filter((t) => t.status === 'done' && !dayTasks.includes(t) && !anytime.includes(t));
  const [showDone, setShowDone] = useState(false);
  const dayDone = dayTasks.filter((t) => t.status === 'done').length;
  const [manTime, setManTime] = useState('');
  const [manText, setManText] = useState('');
  const [manRepeat, setManRepeat] = useState(false);

  // ── ③ 目标 ──
  const [goalTitle, setGoalTitle] = useState('');
  const [goalBusy, setGoalBusy] = useState(false);
  const [goalPreview, setGoalPreview] = useState<AsstStep[]>([]); // 老式扁平预览（AI没按阶段回时的兜底）
  const [goalPrevM, setGoalPrevM] = useState<{ direction: string; milestones: AsstMilestone[] } | null>(null); // 四层预览
  const [openGoal, setOpenGoal] = useState<string | null>(null);
  const breakdownGoal = async () => {
    const title = goalTitle.trim(); if (!title) return;
    const conn = connOf();
    if (!conn) { say('先选一个助手角色（或设置→系统AI）'); return; }
    setGoalBusy(true);
    // 四层计划（一一七批·同刻调研①）：目标不直接拆成一堆散步骤——先分"阶段里程碑"，行动挂在阶段下。
    const j = await aiJson(conn,
      `把一个目标按"阶段"拆开，输出纯JSON（不要任何其他文字）：{"direction":"这个目标背后是为了什么(一句话,看不出就null)","milestones":[{"title":"阶段名(几个字)","steps":[{"text":"具体动作","ddl":"自然说法的建议期限如 3天内，没有就null"}]}]}。2~4个阶段、每阶段2~4步，阶段之间有先后递进；步骤要具体到能直接动手，别写空话。`,
      title);
    setGoalBusy(false);
    const mkStep = (s: any): AsstStep => ({ text: String(s?.text || '').slice(0, 160), ddl: s?.ddl ? String(s.ddl).slice(0, 30) : null, done: false });
    const ms: AsstMilestone[] = (Array.isArray(j?.milestones) ? j.milestones : [])
      .map((m: any) => ({ title: String(m?.title || '').slice(0, 60), steps: (Array.isArray(m?.steps) ? m.steps : []).map(mkStep).filter((s: AsstStep) => s.text) }))
      .filter((m: AsstMilestone) => m.title && m.steps.length);
    if (ms.length) { setGoalPrevM({ direction: j?.direction ? String(j.direction).slice(0, 60) : '', milestones: ms }); setGoalPreview([]); return; }
    const steps: AsstStep[] = (Array.isArray(j?.steps) ? j.steps : []).map(mkStep).filter((s: AsstStep) => s.text);
    if (!steps.length) { say('没拆出步骤，再试一次'); return; }
    setGoalPrevM(null); setGoalPreview(steps);
  };
  const confirmGoal = async () => {
    if (confirming) return;
    setConfirming(true); // 九九三批：确认写库期间转圈+防双击
    try {
      const payload = goalPrevM
        ? { op: 'addGoal', title: goalTitle.trim(), direction: goalPrevM.direction, milestones: goalPrevM.milestones }
        : { op: 'addGoal', title: goalTitle.trim(), steps: goalPreview };
      if (await op(payload)) { setGoalPreview([]); setGoalPrevM(null); setGoalTitle(''); say('目标立好了，一步步来'); }
    } finally { setConfirming(false); }
  };

  const pill = 'px-4 py-1.5 rounded-full border border-accent/45 text-accent-dim dark:text-accent font-serif text-[11px] tracking-[0.12em] hover:bg-accent/10 active:scale-95 transition-all disabled:opacity-35';

  return (
    <div className="h-full overflow-y-auto v4-page-bg">
      <div className="px-5 pt-2 pb-28 space-y-4 relative z-[1]">

        {/* 页头 + 助手配置（一张小卡，配置一眼可见） */}
        <div className="pt-3 flex items-start justify-between gap-2">
          <div className="flex items-start gap-1 min-w-0">
            {/* 九九〇批：本页原来没有返回键，只能靠底栏逃生——补上全站统一的左上返回 */}
            <button onClick={() => useAppStore.getState().goBack()} className="p-1.5 -ml-2 rounded-lg text-brown-light/35 hover:text-brown active:scale-95 transition-all shrink-0" aria-label="返回">
              <ArrowLeft size={18} />
            </button>
            <div className="min-w-0">
              {/* 一一四〇批：补全站刊头三件套里缺的英文眉（板块卡内容区不动——那是用户点名的） */}
              <div className="text-[10px] text-brown-light/50 tracking-[0.24em] uppercase font-display">Coach Desk</div>
              <h1 className="font-display text-[1.9rem] font-normal hero-title tracking-[0.04em] leading-none flex items-center gap-2 mt-1"><Target size={18} className="text-brown-light/45" strokeWidth={1.3} /> 督促台</h1>
              <p className="font-serif text-[11.5px] text-brown-light/45 mt-1">{assistant ? `${assistant.name} 帮你惦记着每件事` : '选个角色帮你惦记'}</p>
            </div>
          </div>
          <div className="flex flex-col items-end gap-2 shrink-0 mt-1 pl-2">
            <button onClick={handleRefresh} className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all shrink-0"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /></button>
            <div className="text-right">
              <div className="font-display text-[2.1rem] v4-gold leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{tasks.filter((t) => t.date === todayStr()).length}</div>
              <div className="text-[9px] text-brown-light/40 tracking-[0.22em] uppercase mt-1">today</div>
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-cream-dark/35 dark:border-accent/14 bg-white/60 dark:bg-[#1c1a17]/60 backdrop-blur-sm px-4 py-3 flex items-center gap-3 flex-wrap shadow-sm">
          <select value={cfg.assistantId || ''} onChange={(e) => saveCfg({ assistantId: e.target.value })}
            className="bg-transparent border-0 border-b border-brown-light/30 dark:border-accent/20 px-1 py-1 font-serif text-[12.5px] text-brown focus:outline-none focus:border-accent/50">
            <option value="">选个助手（角色或宠物）…</option>
            {normalRoles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            {petRoles.map((r) => <option key={r.id} value={r.id}>🐾 {r.name}</option>)}
          </select>
          <button onClick={() => { if (!cfg.assistantId) { say('先选助手角色'); return; } saveCfg({ share: !cfg.share }); }}
            className={`px-3 py-1.5 rounded-full border font-serif text-[11px] transition-all active:scale-95 ${cfg.share ? 'border-accent/50 text-accent bg-accent/8' : 'border-brown-light/30 text-brown-light/50'}`}>
            {cfg.share ? `${assistant?.name || 'TA'} 知道你的进度 ✓` : '让TA知道进度'}
          </button>
          <div className="w-full"><Expl text="开着时你安排/完成/推进的每件事都会进TA的记忆，聊天漫游都惦记；PWA活着时按下面的声音、震动、亮光或系统通知反馈，彻底关掉App后由已配置的Bark继续提醒。" /></div>
        </div>

        <ReminderFeedbackSettings compact />

        {/* ① 随口一说 */}
        <Card no="①" icon={Sparkles} title="随口一说" desc="大事小事一句话，AI拆成日程和待办，你点头才算数">
          <textarea value={quick} onChange={(e) => setQuick(e.target.value)} rows={2}
            placeholder="我4点有个访谈，晚上8点的高铁，每天10点喝水，记得到家打扫卫生…"
            className="w-full bg-cream/40 dark:bg-black/20 rounded-xl border border-cream-dark/25 dark:border-accent/10 px-3 py-2 font-serif text-[13px] leading-relaxed text-brown focus:outline-none focus:border-accent/40 resize-none" />
          <div className="flex justify-end">
            <button onClick={parseQuick} disabled={parsing || !quick.trim()} className={`${pill} flex items-center gap-1.5`}>
              {parsing && <Loader2 size={11} className="animate-spin" />} 帮我拆开排好
            </button>
          </div>
          {preview.length > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-cream-dark/20 dark:border-accent/10">
              {preview.map((p, i) => (
                <div key={i} className="flex items-center gap-2.5 text-[12.5px] font-serif text-brown/85">
                  <span className="font-display text-[11px] text-accent/70 w-[4.6rem] text-right shrink-0" style={{ fontVariantNumeric: 'tabular-nums' }}>{p.time ? `${p.date && p.date !== today ? p.date.slice(5) + ' ' : ''}${p.time}` : '随时'}</span>
                  {p.repeat === 'daily' && <Repeat size={10} className="text-accent/60 shrink-0" />}
                  <span className="flex-1 truncate">{p.text}</span>
                  <button onClick={() => setPreview(preview.filter((_, j) => j !== i))} className="p-2.5 -m-2 text-brown-light/30 hover:text-rose-warm active:scale-95 transition-all shrink-0"><X size={12} /></button>
                </div>
              ))}
              <div className="flex justify-end gap-2 pt-1">
                <button onClick={() => setPreview([])} className="px-3 py-1.5 rounded-full border border-brown-light/25 text-brown-light/50 font-serif text-[11px] active:scale-95">算了</button>
                <button onClick={confirmPreview} disabled={confirming} className={`${pill} bg-accent/8 flex items-center gap-1.5`}>{confirming && <Loader2 size={11} className="animate-spin" />} 就这么定</button>
              </div>
            </div>
          )}
        </Card>

        {/* ② 今日待办：周条 + 进度 + 时间线 + 随时待办 + 手动加 */}
        <Card no="②" icon={CalendarDays} title="今日待办" desc="按天看安排；带↻的是每天重复的习惯，到点会提醒">
          {/* 一周日期条 */}
          <div className="flex justify-between gap-1">
            {weekDates.map((d) => {
              const ds = dstr(d);
              const sel = ds === selDate;
              const isToday = ds === today;
              return (
                <button key={ds} onClick={() => setSelDate(ds)}
                  className={`flex-1 py-1.5 rounded-xl text-center transition-all active:scale-95 ${sel ? 'bg-accent text-white shadow-sm' : isToday ? 'bg-accent/10 text-accent' : 'text-brown-light/55'}`}>
                  <div className="text-[9px] leading-none opacity-80">{WD[d.getUTCDay()]}</div>
                  <div className="text-[13px] font-display leading-tight mt-0.5" style={{ fontVariantNumeric: 'tabular-nums' }}>{d.getUTCDate()}</div>
                </button>
              );
            })}
          </div>
          {/* 完成进度 */}
          {dayTasks.length > 0 && (
            <div className="flex items-center gap-2.5">
              <div className="flex-1 h-[5px] rounded-full bg-brown-light/12 overflow-hidden">
                <div className="h-full rounded-full bg-gradient-to-r from-sage/80 to-sage/50 transition-all" style={{ width: `${Math.round(dayDone / dayTasks.length * 100)}%` }} />
              </div>
              <span className="text-[10.5px] font-display text-brown-light/55 shrink-0" style={{ fontVariantNumeric: 'tabular-nums' }}>完成 {dayDone}/{dayTasks.length}</span>
            </div>
          )}
          {/* 当天时间线 */}
          {dayTasks.length === 0 && <p className="font-serif text-[12px] text-brown-light/40 text-center py-2">{selDate === today ? '今天还没安排——上面随口说一句就排上了' : '这天没有安排'}</p>}
          <div>
            {dayTasks.map((t) => (
              <div key={t.id} className="flex items-center gap-3 py-[7px]">
                <span className="w-[2.9rem] text-right font-display text-[12px] text-brown/75 shrink-0" style={{ fontVariantNumeric: 'tabular-nums' }}>{t.time}</span>
                <button onClick={() => op({ op: 'taskStatus', id: t.id, status: t.status === 'done' ? 'pending' : 'done' })}
                  className={`w-[16px] h-[16px] rounded-full border shrink-0 transition-all active:scale-90 ${t.status === 'done' ? 'bg-sage border-sage' : 'border-brown-light/40'}`} />
                {t.repeat === 'daily' && <Repeat size={10} className="text-accent/55 shrink-0" />}
                <span className={`flex-1 font-serif text-[13px] truncate ${t.status === 'done' ? 'text-brown-light/40 line-through decoration-brown-light/30' : 'text-brown/90'}`}>{t.text}</span>
                {t.status === 'missed' && <span className="text-[10px] font-serif text-rose-warm/70 shrink-0">过点了</span>}
                {(t.date || '') < today && t.status === 'pending' && <span className="text-[10px] font-serif text-rose-warm/60 shrink-0">{(t.date || '').slice(5)}拖到现在</span>}
                    <button onClick={() => op({ op: 'delTask', id: t.id })} className="p-2.5 -m-2 text-brown-light/25 hover:text-rose-warm active:scale-95 transition-all shrink-0"><X size={12} /></button>
              </div>
            ))}
          </div>
          {/* 随时待办 */}
          {anytime.length > 0 && (
            <div className="pt-1 border-t border-cream-dark/20 dark:border-accent/10">
              <div className="text-[10px] text-brown-light/45 font-display tracking-[0.12em] pt-1.5 pb-0.5">📌 随时待办</div>
              {anytime.map((t) => (
                <div key={t.id} className="flex items-center gap-3 py-[6px]">
                  <button onClick={() => op({ op: 'taskStatus', id: t.id, status: 'done' })}
                    className="w-[16px] h-[16px] rounded-full border border-brown-light/40 shrink-0 active:scale-90 transition-all" />
                  <span className="flex-1 font-serif text-[13px] text-brown/85 truncate">{t.text}</span>
                    <button onClick={() => op({ op: 'delTask', id: t.id })} className="p-2.5 -m-2 text-brown-light/25 hover:text-rose-warm active:scale-95 transition-all shrink-0"><X size={12} /></button>
                </div>
              ))}
            </div>
          )}
          {/* 手动加一件 */}
          <div className="flex items-center gap-2 pt-1 border-t border-cream-dark/20 dark:border-accent/10">
            <input type="time" value={manTime} onChange={(e) => setManTime(e.target.value)}
              className="bg-transparent border-0 border-b border-brown-light/30 dark:border-accent/20 px-1 py-1.5 font-display text-[12px] text-brown focus:outline-none focus:border-accent/50 shrink-0 w-[4.9rem]" style={{ fontVariantNumeric: 'tabular-nums' }} />
            <input value={manText} onChange={(e) => setManText(e.target.value)} placeholder="手动加一件（不选时间=随时待办）"
              className="flex-1 min-w-0 bg-transparent border-0 border-b border-brown-light/30 dark:border-accent/20 px-1 py-1.5 font-serif text-[12.5px] text-brown focus:outline-none focus:border-accent/50" />
            <button onClick={() => setManRepeat((v) => !v)} title="每天重复（习惯）"
              className={`p-1.5 rounded-lg border transition-all active:scale-95 shrink-0 ${manRepeat ? 'border-accent/50 text-accent bg-accent/8' : 'border-brown-light/25 text-brown-light/35'}`}><Repeat size={12} /></button>
            <button
              onClick={async () => { if (manText.trim() && await op({ op: 'addTasks', items: [{ time: manTime || null, text: manText.trim(), repeat: manRepeat ? 'daily' : null }] })) { setManText(''); setManTime(''); setManRepeat(false); saveCfg({}); } }}
              disabled={!manText.trim()} className={`${pill} shrink-0 !px-3`}>加</button>
          </div>
          {doneRecent.length > 0 && (
            <button onClick={() => setShowDone((v) => !v)} className="flex items-center gap-1.5 text-[10px] text-brown-light/40 font-display tracking-[0.15em]">
              {showDone ? <ChevronUp size={11} /> : <ChevronDown size={11} />} 最近做完的 {doneRecent.length} 件
            </button>
          )}
          {showDone && doneRecent.slice(0, 20).map((t) => (
            <div key={t.id} className="flex items-center gap-3 py-[4px] opacity-60">
              <span className="w-[2.9rem] text-right font-display text-[10px] text-brown-light/40 shrink-0">{(t.date || '').slice(5)}</span>
              <span className="w-[14px] h-[14px] rounded-full bg-sage/70 shrink-0" />
              <span className="flex-1 font-serif text-[12px] text-brown-light/50 line-through truncate">{t.text}</span>
            </div>
          ))}
        </Card>

        {/* ③ 大目标一步步走 */}
        <Card no="③" icon={Flag} title="大目标一步步走" desc="不知道下一步？AI帮你拆成可打勾的小动作">
          {goals.map((g) => {
            const done = g.steps.filter((s) => s.done).length;
            const openThis = openGoal === g.id;
            return (
              <div key={g.id} className="pb-1">
                <button onClick={() => setOpenGoal(openThis ? null : g.id)} className="w-full flex items-center gap-3 text-left">
                  <span className={`font-serif text-[13.5px] flex-1 truncate ${g.doneAt ? 'text-brown-light/45' : 'text-brown'}`}>{g.title}{g.doneAt ? ' ✓' : ''}</span>
                  <span className="font-display text-[10.5px] text-brown-light/45 shrink-0" style={{ fontVariantNumeric: 'tabular-nums' }}>{done}/{g.steps.length}</span>
                  {openThis ? <ChevronUp size={12} className="text-brown-light/35 shrink-0" /> : <ChevronDown size={12} className="text-brown-light/35 shrink-0" />}
                </button>
                <div className="h-[4px] rounded-full bg-brown-light/12 mt-1.5 overflow-hidden">
                  <div className="h-full rounded-full bg-gradient-to-r from-accent/70 to-accent/40 transition-all" style={{ width: `${g.steps.length ? Math.round(done / g.steps.length * 100) : 0}%` }} />
                </div>
                {openThis && (
                  <div className="mt-2 space-y-1.5 pl-1">
                    {g.direction && <div className="text-[10px] font-serif text-brown-light/40 italic">为了：{g.direction}</div>}
                    {g.milestones?.length ? (() => {
                      // 四层视图：按阶段分组。当前阶段=第一个还有没做完步骤的；步骤打勾用"拍平下标"（服务器同一套序）
                      let base = 0;
                      const curIdx = g.milestones.findIndex((m) => m.steps.some((s) => !s.done));
                      return g.milestones.map((m, mi) => {
                        const start = base; base += m.steps.length;
                        const mDone = m.steps.filter((s) => s.done).length;
                        const isCur = mi === curIdx;
                        return (
                          <div key={mi} className={`rounded-xl px-2 py-1.5 ${isCur ? 'bg-accent/[0.06] border border-accent/15' : ''}`}>
                            <div className="flex items-center gap-2">
                              <span className={`font-serif text-[11px] ${mDone === m.steps.length ? 'text-brown-light/40' : isCur ? 'text-accent-dim dark:text-accent' : 'text-brown-light/55'}`}>
                                {mDone === m.steps.length ? '✓ ' : ''}阶段{mi + 1} · {m.title}
                              </span>
                              <span className="font-display text-[9.5px] text-brown-light/35" style={{ fontVariantNumeric: 'tabular-nums' }}>{mDone}/{m.steps.length}</span>
                              {isCur && !g.doneAt && (
                                <button onClick={async () => { if (await op({ op: 'weekPool', id: g.id })) say('放进今天的待办池了，去②里看'); }}
                                  className="ml-auto text-[9.5px] font-serif text-accent/70 border border-accent/25 rounded-full px-2 py-0.5 active:scale-95">
                                  放进待办 ›
                                </button>
                              )}
                            </div>
                            {(isCur || mDone < m.steps.length) && m.steps.map((s, si) => (
                              <div key={si} className="flex items-center gap-2.5 mt-1">
                                <button onClick={() => op({ op: 'stepDone', id: g.id, step: start + si })}
                                  className={`w-[13px] h-[13px] rounded-full border shrink-0 active:scale-90 transition-all ${s.done ? 'bg-sage border-sage' : 'border-brown-light/40'}`} />
                                <span className={`flex-1 font-serif text-[12px] ${s.done ? 'text-brown-light/40 line-through decoration-brown-light/30' : 'text-brown/85'}`}>{s.text}</span>
                                {!s.done && <button onClick={() => focusStep(g.id, start + si, s.text)} className="text-[11px] text-accent shrink-0">专注</button>}
                                {s.ddl && !s.done && <span className="text-[9.5px] font-serif text-accent/55 shrink-0">{s.ddl}</span>}
                              </div>
                            ))}
                          </div>
                        );
                      });
                    })() : g.steps.map((s, i) => (
                      <div key={i} className="flex items-center gap-2.5">
                        <button onClick={() => op({ op: 'stepDone', id: g.id, step: i })}
                          className={`w-[14px] h-[14px] rounded-full border shrink-0 active:scale-90 transition-all ${s.done ? 'bg-sage border-sage' : 'border-brown-light/40'}`} />
                        <span className={`flex-1 font-serif text-[12.5px] ${s.done ? 'text-brown-light/40 line-through decoration-brown-light/30' : 'text-brown/85'}`}>{s.text}</span>
                        {!s.done && <button onClick={() => focusStep(g.id, i, s.text)} className="text-[11px] text-accent shrink-0">专注</button>}
                        {s.ddl && !s.done && <span className="text-[9.5px] font-serif text-accent/55 shrink-0">{s.ddl}</span>}
                      </div>
                    ))}
                    <div className="flex justify-end pt-1">
                      <button onClick={() => op({ op: 'delGoal', id: g.id })} className="text-[10px] font-serif text-brown-light/35 hover:text-rose-warm">删掉这个目标</button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          <div className="flex items-center gap-2.5">
            <input value={goalTitle} onChange={(e) => setGoalTitle(e.target.value)} placeholder="立个目标：一个月瘦十斤 / 读完这本书…"
              className="flex-1 min-w-0 bg-transparent border-0 border-b border-brown-light/30 dark:border-accent/20 px-1 py-1.5 font-serif text-[13px] text-brown focus:outline-none focus:border-accent/50" />
            <button onClick={breakdownGoal} disabled={goalBusy || !goalTitle.trim()} className={`${pill} shrink-0 flex items-center gap-1.5 !px-3.5`}>
              {goalBusy && <Loader2 size={11} className="animate-spin" />} 帮我拆步骤
            </button>
          </div>
          {goalPreview.length > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-cream-dark/20 dark:border-accent/10">
              {goalPreview.map((s, i) => (
                <div key={i} className="flex items-center gap-2.5 text-[12.5px] font-serif text-brown/85">
                  <span className="font-display text-[10px] text-brown-light/40 w-4 text-right shrink-0">{i + 1}</span>
                  <span className="flex-1">{s.text}</span>
                  {s.ddl && <span className="text-[9.5px] text-accent/55 shrink-0">{s.ddl}</span>}
                  <button onClick={() => setGoalPreview(goalPreview.filter((_, j) => j !== i))} className="p-2.5 -m-2 text-brown-light/30 hover:text-rose-warm active:scale-95 transition-all shrink-0"><X size={12} /></button>
                </div>
              ))}
              <div className="flex justify-end gap-2 pt-1">
                <button onClick={() => setGoalPreview([])} className="px-3 py-1.5 rounded-full border border-brown-light/25 text-brown-light/50 font-serif text-[11px] active:scale-95">算了</button>
                <button onClick={confirmGoal} disabled={confirming} className={`${pill} bg-accent/8 flex items-center gap-1.5`}>{confirming && <Loader2 size={11} className="animate-spin" />} 就这么定</button>
              </div>
            </div>
          )}
          {/* 八九四批：四层（阶段里程碑）预览以前只有状态没有渲染——AI按阶段格式回来时 goalPrevM 设上了
              但界面什么都不出现，确认按钮也只活在上面扁平预览块里=四层目标根本立不了。补上预览+确认。 */}
          {goalPrevM && (
            <div className="space-y-2 pt-1 border-t border-cream-dark/20 dark:border-accent/10">
              {goalPrevM.direction && (
                <div className="font-serif text-[11px] text-brown-light/50 flex items-center gap-1.5"><Compass size={11} className="text-accent/60 shrink-0" /> {goalPrevM.direction}</div>
              )}
              {goalPrevM.milestones.map((m, mi) => (
                <div key={mi} className="rounded-xl px-2 py-1.5 bg-accent/[0.04] border border-accent/10 space-y-1">
                  <div className="font-serif text-[11px] text-accent-dim dark:text-accent">阶段{mi + 1} · {m.title}</div>
                  {m.steps.map((s, si) => (
                    <div key={si} className="flex items-center gap-2.5 text-[12px] font-serif text-brown/85">
                      <span className="font-display text-[9.5px] text-brown-light/40 w-4 text-right shrink-0">{si + 1}</span>
                      <span className="flex-1">{s.text}</span>
                      {s.ddl && <span className="text-[9.5px] text-accent/55 shrink-0">{s.ddl}</span>}
                    </div>
                  ))}
                </div>
              ))}
              <div className="flex justify-end gap-2 pt-1">
                <button onClick={() => setGoalPrevM(null)} className="px-3 py-1.5 rounded-full border border-brown-light/25 text-brown-light/50 font-serif text-[11px] active:scale-95">算了</button>
                <button onClick={confirmGoal} disabled={confirming} className={`${pill} bg-accent/8 flex items-center gap-1.5`}>{confirming && <Loader2 size={11} className="animate-spin" />} 就这么定</button>
              </div>
            </div>
          )}
        </Card>

        {/* ④ 从专注开始每件事 */}
        <Card no="④" icon={Timer} title="从专注开始每件事" desc="沉浸投入，找回心流——番茄钟计时，TA也知道你专注了多久">
          <button onClick={() => { try { sessionStorage.setItem('pgy-time-planning-entry-v1', 'focus'); } catch { /* 仍可正常开页 */ } setPage('todo'); }}
            className="w-full py-3 rounded-xl bg-accent/10 border border-accent/25 text-accent-dim dark:text-accent font-serif text-[13px] tracking-[0.1em] flex items-center justify-center gap-2 active:scale-[0.99] transition-all">
            <Timer size={15} /> 开始一段专注
          </button>
        </Card>

        {msg && (msg.includes('去设置')
          ? <div className="text-[11px] font-serif text-accent/80 text-center">排好了（想要手机提醒，<button type="button" onClick={() => setPage('settings')} className="text-accent-dim dark:text-accent underline-offset-2 hover:underline">去设置</button>里填 Bark 钥匙）</div>
          : <div className="text-[11px] font-serif text-accent/80 text-center">{msg}</div>)}
      </div>
    </div>
  );
}
