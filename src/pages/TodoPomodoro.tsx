import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Play, Pause, RotateCcw, Plus, Check, ListTodo, Timer, Trash2, Square, ChevronDown, Star, RefreshCw, Eye, EyeOff, BarChart3, CalendarDays, Clock3, ArrowRight } from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import { NumInput } from '../components/NumInput';
import { SectionLabel } from '../components/SectionLabel';
import { TwoTapDelete } from '../components/TwoTapDelete';
import { getCache, setCache } from '../utils/dataCache';
import { supabase } from '../utils/supabase';
import { EditorialHeader } from '../components/EditorialHeader';
import { RoleViewPicker, useRoleView } from '../components/RoleViewPicker';
import { usePomodoroStore } from '../stores/pomodoroStore';
import { useAppStore } from '../stores/appStore';
import { useSaveFlash } from '../utils/useSaveFlash';
import { insertIfAbsent, setTodoMemoryAwareness } from '../utils/memoryService';
import { OverlayCloseButton } from '../components/OverlayCloseButton';
import { buildPomodoroAnalytics, pomodoroAnalyticsStart } from '../utils/pomodoroAnalytics';
import { completedPomodoroMinutes } from '../utils/pomodoroClock';
import { ReminderFeedbackSettings } from '../components/ReminderFeedback';
import { DailyMealHabitMatrix } from '../components/DailyMealHabitMatrix';
import { PLANNER_SHARING_EVENT, readPlannerSharingSettings, savePlannerSharingSettings, touchPlannerContext, type PlannerSharingSettings } from '../utils/plannerSharing';

type PlanningStage = 'plan' | 'focus' | 'review';
const PLANNING_STAGE_KEY = 'pgy-time-planning-stage-v2';
const PLANNING_ENTRY_KEY = 'pgy-time-planning-entry-v1';

interface TodoRow {
  id: number;
  text: string;
  done: boolean;
  assigned_by: string;
  evaluation: string | null;
  created_at: string;
}

interface PomodoroRecord {
  id: number;
  duration_min: number;
  task_label: string;
  self_eval: string;
  created_at: string;
}

interface TodoPomodoroCache {
  todos: TodoRow[];
  records: PomodoroRecord[];
}

// 刊头右侧焦点由当前分段回填，只用于展示。
interface HeroStat { n: number; label: string }

function getTodoPomodoroCache(viewAiId: string): TodoPomodoroCache | null {
  return getCache<TodoPomodoroCache>(`todo-pomodoro-${viewAiId}`);
}

function updateTodoPomodoroCache(viewAiId: string, partial: Partial<TodoPomodoroCache>) {
  const current = getTodoPomodoroCache(viewAiId) ?? { todos: [], records: [] };
  setCache(`todo-pomodoro-${viewAiId}`, { ...current, ...partial });
}

export function TodoPomodoro() {
  const [stage, setStage] = useState<PlanningStage>(() => {
    const timer = usePomodoroStore.getState();
    if (timer.showFinish) return 'review';
    if (timer.isRunning || timer.elapsed > 0 || !timer.isWork) return 'focus';
    try {
      const intent = sessionStorage.getItem(PLANNING_ENTRY_KEY);
      if (intent === 'focus') {
        sessionStorage.removeItem(PLANNING_ENTRY_KEY);
        return 'focus';
      }
      const saved = localStorage.getItem(PLANNING_STAGE_KEY);
      if (saved === 'plan' || saved === 'focus' || saved === 'review') return saved;
      // 兼容旧版“待办/番茄钟”停留位置，不让升级后的返回落点失忆。
      const legacy = localStorage.getItem('pgy-todo-tab-v1');
      if (legacy === 'pomodoro') return 'focus';
      if (legacy === 'todo') return 'plan';
    } catch { /* ignore unavailable storage */ }
    return 'plan';
  });
  const [refreshing, setRefreshing] = useState(false);
  const [hero, setHero] = useState<HeroStat>({ n: 0, label: 'to do' });
  const refreshRef = useRef<(() => Promise<void>) | null>(null);
  const featureAwareRoleIds = useAppStore((s) => s.featureAwareRoleIds);
  const setFeatureRoleAware = useAppStore((s) => s.setFeatureRoleAware);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const isRunning = usePomodoroStore((s) => s.isRunning);
  const showFinish = usePomodoroStore((s) => s.showFinish);
  const isWork = usePomodoroStore((s) => s.isWork);
  const { viewAiId, roles, setView } = useRoleView('todo');
  const [plannerSharing, setPlannerSharing] = useState<PlannerSharingSettings>(() => readPlannerSharingSettings());
  useEffect(() => {
    const onSharing = (event: Event) => setPlannerSharing((event as CustomEvent<PlannerSharingSettings>).detail || readPlannerSharingSettings());
    window.addEventListener(PLANNER_SHARING_EVENT, onSharing);
    return () => window.removeEventListener(PLANNER_SHARING_EVENT, onSharing);
  }, []);
  useEffect(() => { try { localStorage.setItem(PLANNING_STAGE_KEY, stage); } catch { /* ignore */ } }, [stage]);
  useEffect(() => { if (showFinish) setStage('review'); }, [showFinish]);
  useEffect(() => { if (isRunning || !isWork) setStage('focus'); }, [isRunning, isWork]);
  // 旧版允许“全部角色”；新版是一位角色一份待办/知情开关，自动把旧哨兵收回当前角色。
  useEffect(() => { if (viewAiId === '__all__') setView(currentAiId); }, [viewAiId, currentAiId, setView]);
  const selectedRole = roles.find((role) => role.id === viewAiId);
  const roleAware = (featureAwareRoleIds?.todo || []).includes(viewAiId);
  const toggleRoleAwareness = () => {
    const next = !roleAware;
    setFeatureRoleAware('todo', viewAiId, next);
    // 关闭时把此前由待办/番茄生成的旧长期记忆一并归档，避免语义召回绕过开关；重新开启时恢复。
    void setTodoMemoryAwareness(viewAiId, next);
    window.dispatchEvent(new CustomEvent('pgy:activity-changed', { detail: { aiId: viewAiId } }));
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    if (refreshRef.current) await refreshRef.current();
    setRefreshing(false);
  };

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-5 space-y-4">
      <EditorialHeader
        kicker="Time Planner"
        title="时间规划"
        icon={<CalendarDays size={22} className="text-sage shrink-0" strokeWidth={1.8} />}
        subtitle="先安排，再专注，最后看时间花在哪"
        focusValue={hero.n}
        focusLabel={hero.label}
        controls={<>
          <RoleViewPicker pageKey="todo" includeAll={false} />
          <button onClick={() => { handleRefresh(); window.dispatchEvent(new Event('viz-refresh')); }} className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /></button>
        </>}
      />

      <div className="grid grid-cols-3 gap-1 rounded-2xl border border-brown-light/10 bg-brown-light/[0.035] p-1 dark:bg-white/[0.025]" aria-label="时间规划分段">
        {([
          ['plan', '计划', ListTodo],
          ['focus', isRunning ? '专注中' : '专注', Timer],
          ['review', showFinish ? '待复盘' : '复盘', BarChart3],
        ] as const).map(([value, label, Icon]) => (
          <button
            key={value}
            onClick={() => setStage(value)}
            aria-pressed={stage === value}
            className={`relative flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-[12px] transition-all ${stage === value ? 'bg-white text-brown shadow-sm dark:bg-white/10 dark:text-cream' : 'text-brown-light/45 hover:text-brown-light/70'}`}
          >
            <Icon size={13} className={stage === value ? (value === 'focus' ? 'text-autumn' : 'text-sage') : ''} />
            {label}
            {(value === 'focus' && isRunning) && <span className="absolute right-2 top-2 h-1.5 w-1.5 animate-pulse rounded-full bg-autumn" />}
          </button>
        ))}
      </div>

      <div className="frost-lite space-y-5">
        {stage === 'plan'
          ? <>
              <DailyMealHabitMatrix aiId={viewAiId || currentAiId} roleName={selectedRole?.name || 'TA'} compact />
              <TodoList refreshRef={refreshRef} onStat={setHero} onStartFocus={() => setStage('focus')} />
            </>
          : <Pomodoro refreshRef={refreshRef} onStat={setHero} mode={stage} onGoFocus={() => setStage('focus')} />}
      </div>

      <section className="space-y-2 rounded-2xl border border-brown-light/10 bg-white/25 p-3 dark:bg-white/[0.02]">
        <button type="button" onClick={() => setPlannerSharing(savePlannerSharingSettings({ allRoles: !plannerSharing.allRoles }))}
          className="flex w-full items-center justify-between gap-3 text-left" aria-pressed={plannerSharing.allRoles}>
          <span className="min-w-0">
            <span className="block text-[11px] text-brown dark:text-cream">所有角色看见时间规划</span>
            <span className="mt-0.5 block truncate text-[9px] text-brown-light/45">待办、当前番茄、复盘与最近专注共用同一份原数据</span>
          </span>
          <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[10px] ${plannerSharing.allRoles ? 'bg-mint/12 text-mint' : 'bg-brown-light/7 text-brown-light/50'}`}>
            {plannerSharing.allRoles ? <Eye size={11} /> : <EyeOff size={11} />}{plannerSharing.allRoles ? '全员可见' : '已关闭'}
          </span>
        </button>
        {!plannerSharing.allRoles && (
          <button type="button" onClick={toggleRoleAwareness}
            className="flex w-full items-center justify-between gap-3 border-t border-brown-light/8 pt-2 text-left"
            title={roleAware ? `${selectedRole?.name || '这个角色'}会知道这里的待办和专注记录` : '内容照常保存，但不会进入这个角色的记忆或聊天检索'}>
            <span className="min-w-0 truncate text-[9.5px] text-brown-light/50">
              {roleAware ? `${selectedRole?.name || '这个角色'}仍单独知情` : `只让${selectedRole?.name || '这个角色'}知道`}
            </span>
            <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[9.5px] ${roleAware ? 'bg-mint/12 text-mint' : 'bg-brown-light/7 text-brown-light/50'}`}>
              {roleAware ? <Eye size={10} /> : <EyeOff size={10} />}{roleAware ? '知情' : '私密'}
            </span>
          </button>
        )}
      </section>

      <ReminderFeedbackSettings />
    </div>
  );
}

function TodoList({ refreshRef, onStat, onStartFocus }: { refreshRef: React.MutableRefObject<(() => Promise<void>) | null>; onStat: (s: HeroStat) => void; onStartFocus: () => void }) {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const { aiFilter, viewAiId, roles } = useRoleView('todo');
  const { isRunning, isWork, elapsed, showFinish, workMinutes, setWorkMinutes, setTaskLabel, claimOwner, setSourceTodoId, start } = usePomodoroStore();
  const addFlash = useSaveFlash();
  const evalFlash = useSaveFlash();
  const [todos, setTodos] = useState<TodoRow[]>(() => getTodoPomodoroCache(viewAiId)?.todos ?? []);
  const [input, setInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [addErr, setAddErr] = useState('');
  const [evalId, setEvalId] = useState<number | null>(null);
  const [evalText, setEvalText] = useState('');
  const [evalErr, setEvalErr] = useState('');
  const hadCache = useRef((getTodoPomodoroCache(viewAiId)?.todos.length ?? 0) > 0);
  const firstRun = useRef(true);
  // 九三三批·迟到响应闸：快速来回切角色时，上一位的慢响应只写缓存不再上屏（同八九六批doi口径，全页推开）
  const keyRef = useRef(viewAiId);
  keyRef.current = viewAiId;
  const load = async () => {
    const key = viewAiId;
    let q = supabase.from('todo_items').select('*');
    if (aiFilter) q = q.eq('ai_id', aiFilter);
    const { data } = await q
      .order('done')
      .order('created_at', { ascending: false });
    if (data) {
      updateTodoPomodoroCache(key, { todos: data });
      if (keyRef.current === key) setTodos(data);
    }
  };

  useEffect(() => {
    refreshRef.current = load;
    if (firstRun.current) {
      firstRun.current = false;
      if (hadCache.current) return () => { refreshRef.current = null; }; // 首屏有缓存直接用（旧行为不变）
    } else {
      // 九三三批·换角色串台修：先切到新角色自己的缓存/空屏，不再挂着上一位的等网络
      setTodos(getTodoPomodoroCache(viewAiId)?.todos ?? []);
    }
    load();
    return () => { refreshRef.current = null; };
  }, [viewAiId]);

  // 刊头金焦点：未完成待办数
  useEffect(() => { onStat({ n: todos.filter((t) => !t.done).length, label: 'to do' }); }, [todos, onStat]);

  const addTodo = async () => {
    if (!input.trim() || saving) return;
    setSaving(true); setAddErr('');
    // 真根因(2026-07-02 实测)：owner 为空时把 assigned_by 设成空 → 违反 NOT NULL 约束(400)。
    // 修：owner 有效才带 assigned_by/ai_id；为空则整列不带，用库默认(assigned_by='user', ai_id='companion')，绝不插 null。
    const owner = aiFilter || currentAiId;
    const todoText = input.trim();
    const row: Record<string, any> = { text: todoText };
    if (owner) { row.assigned_by = owner; row.ai_id = owner; }
    try {
      // 统一幂等写入：响应丢失时先按角色+正文核实再决定是否重试，不会再卡成“点了没反应”。
      await insertIfAbsent('todo_items', { ai_id: owner, text: row.text }, row);
      // 写完按自然键读回权威行，并立即放进当前列表。全量刷新只是校准，弱网时不再把刚添加的事项藏掉。
      let verify = supabase.from('todo_items').select('*').eq('text', todoText);
      if (owner) verify = verify.eq('ai_id', owner);
      const { data: verifiedRows, error: verifyError } = await verify.order('created_at', { ascending: false }).limit(1);
      if (verifyError) throw verifyError;
      const saved = (verifiedRows as TodoRow[] | null)?.[0];
      if (!saved) throw new Error('服务器没有返回刚添加的事项，请再试一次');
      const next = [saved, ...todos.filter((item) => item.id !== saved.id)];
      if (keyRef.current === viewAiId) {
        setTodos(next);
        updateTodoPomodoroCache(viewAiId, { todos: next });
      } else {
        updateTodoPomodoroCache(viewAiId, { todos: next });
      }
      setInput('');
      addFlash.flash();
      touchPlannerContext();
      void load();
    } catch (error: any) {
      // insert 抛异常(网络/异常)也接住并显示，否则 saving 卡死→按钮永久禁用→"点了没反应也没红字"
      setAddErr(error.message || '添加失败');
    } finally {
      setSaving(false); // 无论成败都解锁，绝不卡死按钮
    }
  };

  const toggle = async (todo: TodoRow) => {
    await supabase.from('todo_items').update({ done: !todo.done }).eq('id', todo.id);
    touchPlannerContext();
    load();
  };

  const remove = async (id: number) => {
    await supabase.from('todo_items').delete().eq('id', id);
    touchPlannerContext();
    load();
  };

  const saveEval = async (id: number) => {
    if (!evalText.trim()) return;
    setEvalErr('');
    const { error } = await supabase.from('todo_items').update({ evaluation: evalText.trim() }).eq('id', id);
    // 三〇二批·评价没存上就别关编辑器不假成功；八九五批·失败亮出来；九三三批·补一行原因
    if (error) { setEvalErr(`没存上：${error.message || '网络或云端出错'}。你写的还在，稍后再点一次`); evalFlash.flashFail(); return; }
    setEvalId(null);
    setEvalText('');
    evalFlash.flash();
    touchPlannerContext();
    load();
  };

  const nameOf = (id: string) => (id === 'user' ? '我' : (roles.find((r) => r.id === id)?.name || '角色'));
  const doneCount = todos.filter((t) => t.done).length;
  const openCount = todos.length - doneCount;
  const activeSession = isRunning || elapsed > 0 || showFinish || !isWork;
  const startTodo = (todo: TodoRow) => {
    if (activeSession) { onStartFocus(); return; }
    const owner = aiFilter || currentAiId;
    setTaskLabel(todo.text);
    setSourceTodoId(todo.id);
    claimOwner(owner);
    start(owner);
    onStartFocus();
  };

  return (
    <div className="space-y-4">
      <section className="overflow-hidden rounded-[26px] border border-sage/20 bg-gradient-to-br from-sage/12 via-white/45 to-autumn/8 p-4 dark:via-white/[0.04]" aria-label="待办计划概览">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[10px] uppercase tracking-[0.2em] text-sage">Task Plan</div>
            <h2 className="mt-1 font-serif text-[20px] text-brown dark:text-cream">当前待推进 {openCount} 件事</h2>
            <p className="mt-1 text-[10.5px] text-brown-light/50">先选一件，再给它一段不被打断的时间</p>
          </div>
          <div className="shrink-0 rounded-2xl bg-white/60 px-3 py-2 text-center dark:bg-white/[0.07]">
            <div className="font-display text-[22px] leading-none text-autumn">{doneCount}<span className="text-[12px] text-brown-light/35">/{todos.length}</span></div>
            <div className="mt-1 text-[9px] text-brown-light/45">已完成</div>
          </div>
        </div>
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-brown-light/8">
          <div className="h-full rounded-full bg-sage/70 transition-all" style={{ width: `${todos.length ? Math.max(3, doneCount / todos.length * 100) : 0}%` }} />
        </div>
        <div className="mt-4 flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-[10px] text-brown-light/55"><Clock3 size={12} />下一段</span>
          <div className="flex gap-1.5" aria-label="选择下一段专注时长">
            {[15, 25, 45, 60].map((minutes) => (
              <button key={minutes} onClick={() => setWorkMinutes(minutes)} disabled={activeSession} className={`min-h-11 rounded-full px-2.5 text-[10px] transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${workMinutes === minutes ? 'bg-brown text-cream' : 'bg-white/55 text-brown-light/55 dark:bg-white/[0.06]'}`}>{minutes} 分</button>
            ))}
          </div>
        </div>
      </section>

      <div className="flex min-h-12 items-center gap-2.5 rounded-2xl border border-brown-light/10 bg-white/35 px-3 dark:bg-white/[0.025]">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && addTodo()}
          placeholder="写下一件要做的事…"
          className="min-w-0 flex-1 bg-transparent font-serif text-[14px] text-brown placeholder-brown-light/30 focus:outline-none"
        />
        <button
          onClick={addTodo}
          disabled={saving}
          title="添加待办"
          className={`flex h-9 w-9 items-center justify-center rounded-xl bg-brown text-cream active:scale-95 transition-all disabled:opacity-40 shrink-0 ${addFlash.saved ? addFlash.savedClass : addErr ? addFlash.failClass : ''}`}
        >
          {addFlash.saved ? <Check size={15} /> : addErr ? <RotateCcw size={15} /> : <Plus size={15} />}
        </button>
      </div>
      {addErr && <div className="text-[11px] text-rose-warm/90 px-1 -mt-2">添加失败：{addErr}</div>}

      {todos.length === 0 ? (
        /* 一一四〇批：手搓分节眉/空态收编进公共组件 */
        <EmptyState en="All Clear" zh="没有待办事项，享受当下吧" />
      ) : (
        <>
          <SectionLabel right={<span className="text-[10px] text-brown-light/40 font-serif">{activeSession ? '已有一轮进行中' : `一键带入任务名 · ${workMinutes} 分钟`}</span>}>待办顺序</SectionLabel>

          <div className="space-y-2">
            {todos.map((todo) => (
              <div key={todo.id} className={`group rounded-2xl border border-brown-light/10 bg-white/30 px-3 py-2.5 transition-all dark:bg-white/[0.02] ${todo.done ? 'opacity-55' : ''}`}>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => toggle(todo)}
                    className={`w-5 h-5 rounded-full border-[1.5px] flex items-center justify-center shrink-0 transition-all ${
                      todo.done ? 'bg-mint border-mint text-white' : 'border-brown-light/35 hover:border-mint/60'
                    }`}
                  >
                    {todo.done && <Check size={11} />}
                  </button>
                  <span className={`flex-1 font-serif text-[14px] leading-snug ${todo.done ? 'line-through text-brown-light/45' : 'text-brown'}`}>
                    {todo.text}
                  </span>
                  {!todo.done && (
                    <button
                      onClick={() => startTodo(todo)}
                      className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl bg-autumn/12 px-3 text-[10.5px] font-medium text-autumn transition-all hover:bg-autumn/18 active:scale-[0.98]"
                      title={activeSession ? '查看正在进行的专注' : `开始专注 ${workMinutes} 分钟`}
                    >
                      {activeSession ? '查看计时' : `${workMinutes} 分`} <ArrowRight size={12} />
                    </button>
                  )}
                  {todo.done && (
                    <button
                      onClick={() => { setEvalId(evalId === todo.id ? null : todo.id); setEvalText(todo.evaluation || ''); setEvalErr(''); }}
                      title="写完成感受"
                      className={`p-2.5 -m-2 active:scale-95 transition-all shrink-0 ${todo.evaluation ? 'text-lavender/70' : 'text-brown-light/25 hover:text-lavender'}`}
                    >
                      <Star size={13} />
                    </button>
                  )}
                  <TwoTapDelete onConfirm={() => remove(todo.id)} />
                </div>

                <div className="mt-1 pl-8 text-[9px] tracking-[0.12em] text-brown-light/30">{nameOf(todo.assigned_by)} · {todo.done ? '已完成' : '待推进'}</div>

                {todo.evaluation && evalId !== todo.id && (
                  <div className="mt-2 pl-8"><span className="block pl-2 border-l-2 border-lavender/35 font-serif text-[12px] text-brown-light/60 italic leading-[1.7]">{todo.evaluation}</span></div>
                )}
                {evalId === todo.id && (
                  <div className="mt-2.5 pl-8 space-y-2">
                    <textarea
                      value={evalText}
                      onChange={(e) => setEvalText(e.target.value)}
                      placeholder="写一下完成感受…"
                      className="w-full bg-transparent border-b border-brown-light/15 dark:border-brown-light/12 pb-2 font-serif text-[12.5px] text-brown placeholder-brown-light/30 resize-none focus:outline-none focus:border-accent/40 transition-colors leading-[1.8] h-14"
                    />
                    {evalErr && <div className="text-[11px] text-rose-warm/85 font-serif">{evalErr}</div>}
                    <div className="flex gap-2">
                      <button
                        onClick={() => saveEval(todo.id)}
                        className={`flex-1 py-1.5 bg-brown text-cream rounded-lg text-[12px] tracking-[0.06em] active:scale-[0.99] transition ${evalFlash.saved ? evalFlash.savedClass : evalFlash.failed ? evalFlash.failClass : ''}`}
                      >
                        {evalFlash.failed ? '没存上，再点一次' : evalFlash.saved ? '已收好 ✓' : '保存评价'}
                      </button>
                      <button
                        onClick={() => { setEvalId(null); setEvalText(''); }}
                        className="px-4 py-1.5 text-[12px] text-brown-light/50 hover:text-brown-light/80 transition-colors"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Pomodoro({ refreshRef, onStat, mode, onGoFocus }: {
  refreshRef: React.MutableRefObject<(() => Promise<void>) | null>;
  onStat: (s: HeroStat) => void;
  mode: 'focus' | 'review';
  onGoFocus: () => void;
}) {
  const {
    isRunning, isWork, remaining, elapsed, taskLabel, selfEval, showFinish, saveError, skipBreak,
    workMinutes, breakMinutes, ownerAiId, sourceTodoId, setTaskLabel, setSelfEval, setSkipBreak, setWorkMinutes, setBreakMinutes,
    claimOwner, toggle, reset, endSession, saveRecord,
  } = usePomodoroStore();

  const { aiFilter, viewAiId, roles } = useRoleView('todo');
  const currentAiId = useAppStore((s) => s.currentAiId);
  const recordFlash = useSaveFlash();
  const [records, setRecords] = useState<PomodoroRecord[]>(() => getTodoPomodoroCache(viewAiId)?.records ?? []);
  const [showRecords, setShowRecords] = useState(false);
  const [confirmDelAll, setConfirmDelAll] = useState(false); // 一键删全部记录的确认弹窗
  const [finishSourceTodo, setFinishSourceTodo] = useState(true);
  const [sourceTodoError, setSourceTodoError] = useState('');
  const [finishedAssistantStep, setFinishedAssistantStep] = useState<import('../stores/pomodoroStore').AssistantFocusSource | null>(null);
  const [assistantStepBusy, setAssistantStepBusy] = useState(false);
  const recordViewRef = useRef(viewAiId);
  const activeOwnerName = roles.find((role) => role.id === ownerAiId)?.name;
  const analytics = useMemo(() => buildPomodoroAnalytics(records), [records]);
  const dayMax = Math.max(1, ...analytics.days.map((day) => day.minutes));
  const [selectedDay, setSelectedDay] = useState(() => analytics.days.at(-1)?.key || '');
  const selectedDayInfo = analytics.days.find((day) => day.key === selectedDay) || analytics.days.at(-1);
  const selectedCategories = selectedDayInfo ? analytics.categoriesByDay[selectedDayInfo.key] || [] : [];

  const loadRecords = useCallback(async () => {
    const requestViewAiId = viewAiId;
    const analyticsStart = pomodoroAnalyticsStart(Date.now(), 7);
    const pageSize = 500;
    const all: PomodoroRecord[] = [];
    // 既保留原来的“全历史最近20条”，又把近7个北京时间日完整翻页读完；
    // 正常用户只发1次请求，高频记录也不会被500条静默截断周统计。
    for (let page = 0; page < 200; page += 1) {
      let q = supabase.from('pomodoro_records').select('*');
      if (aiFilter) q = q.eq('ai_id', aiFilter);
      const { data, error } = await q
        .order('created_at', { ascending: false })
        .range(page * pageSize, page * pageSize + pageSize - 1);
      // 任一页失败都保留当前屏幕/缓存的完整旧结果，不拿半截分页冒充完整周统计。
      if (error || !data) return;
      all.push(...data);
      const oldestAt = Date.parse(String(data.at(-1)?.created_at || ''));
      if (data.length < pageSize || (all.length >= 20 && Number.isFinite(oldestAt) && oldestAt < analyticsStart)) break;
    }
    updateTodoPomodoroCache(requestViewAiId, { records: all });
    if (recordViewRef.current === requestViewAiId) setRecords(all);
  }, [aiFilter, viewAiId]);

  // 一键删除全部番茄钟记录(当前角色范围)。云端删 + 本地清。
  const deleteAllRecords = async () => {
    const requestViewAiId = viewAiId;
    let q = supabase.from('pomodoro_records').delete();
    q = aiFilter ? q.eq('ai_id', aiFilter) : q.not('id', 'is', null); // 有角色筛选按角色删；否则删全部(需一个恒真过滤)
    await q;
    touchPlannerContext();
    setConfirmDelAll(false);
    updateTodoPomodoroCache(requestViewAiId, { records: [] });
    if (recordViewRef.current === requestViewAiId) setRecords([]);
    void loadRecords();
  };

  useEffect(() => {
    recordViewRef.current = viewAiId;
    setRecords(getTodoPomodoroCache(viewAiId)?.records ?? []);
    refreshRef.current = loadRecords;
    void loadRecords();
    return () => { refreshRef.current = null; };
  }, [viewAiId, loadRecords, refreshRef]);

  useEffect(() => {
    if (!analytics.days.some((day) => day.key === selectedDay)) setSelectedDay(analytics.days.at(-1)?.key || '');
  }, [analytics.days, selectedDay]);

  useEffect(() => { setFinishSourceTodo(true); if (sourceTodoId) setSourceTodoError(''); }, [sourceTodoId]);

  // 兼容升级前没有 ownerAiId 的运行快照：第一次打开页面时绑定到当时正在看的角色，之后整轮冻结。
  useEffect(() => {
    if (!ownerAiId && (isRunning || showFinish || elapsed > 0 || !isWork)) claimOwner(aiFilter || currentAiId);
  }, [ownerAiId, isRunning, showFinish, elapsed, isWork, aiFilter, currentAiId, claimOwner]);

  // 刊头只报今天，避免“最近500条合计”冒充每日时间。
  useEffect(() => { onStat({ n: analytics.todayMinutes, label: 'today min' }); }, [analytics.todayMinutes, onStat]);

  const handleSave = async () => {
    const wasWork = isWork;
    const linkedTodoId = sourceTodoId;
    const assistantStep = usePomodoroStore.getState().sourceAssistantStep;
    const linkedOwnerAiId = ownerAiId || viewAiId;
    const shouldFinishSource = Boolean(wasWork && linkedTodoId && finishSourceTodo);
    setSourceTodoError('');
    const ok = await saveRecord(aiFilter || currentAiId);
    if (ok && shouldFinishSource && linkedTodoId) {
      const { error } = await supabase.from('todo_items').update({ done: true }).eq('id', linkedTodoId).eq('ai_id', linkedOwnerAiId);
      if (error) {
        setSourceTodoError(`时间已经保存，但原待办没能自动完成：${error.message || '网络或云端出错'}。请回计划页勾一下`);
      } else {
        const cached = getTodoPomodoroCache(linkedOwnerAiId);
        if (cached) updateTodoPomodoroCache(linkedOwnerAiId, { todos: cached.todos.map((todo) => todo.id === linkedTodoId ? { ...todo, done: true } : todo) });
        touchPlannerContext();
      }
    }
    if (ok && wasWork && assistantStep) setFinishedAssistantStep(assistantStep);
    if (ok && wasWork) { touchPlannerContext(); recordFlash.flash(); void loadRecords(); }
    if (ok) onGoFocus();
  };

  const mm = String(Math.floor(remaining / 60)).padStart(2, '0');
  const ss = String(remaining % 60).padStart(2, '0');
  const total = Math.max(1, (isWork ? workMinutes : breakMinutes) * 60);
  const progress = Math.max(0, Math.min(1, 1 - remaining / total));
  const plannedMinutes = Math.max(1, Math.round((remaining + elapsed) / 60) || workMinutes);
  // 环色随专注/休息切：专注=秋褐(番茄本色)，休息=薄荷（都在调色板内，非糖果色）
  const ringColor = isWork ? '#be8050' : '#88ac90';

  if (finishedAssistantStep) return (
    <section aria-label="目标步骤确认">
      {finishedAssistantStep && <div className="mt-3 rounded-xl border border-accent/20 p-3 text-[12px] text-brown-light">
          专注已保存。「{finishedAssistantStep.text}」这一步也完成了吗？
          <div className="flex gap-3 mt-2"><button disabled={assistantStepBusy} className="text-accent" onClick={async () => {
            if (assistantStepBusy) return;
            setAssistantStepBusy(true);
            try {
              const response = await fetch('/api/assistant/op', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'stepStatus', id: finishedAssistantStep.goalId, step: finishedAssistantStep.step, text: finishedAssistantStep.text, done: true }) });
              const data = await response.json();
              if (!response.ok || !data.ok) throw new Error(data.error || '步骤没有保存成功');
              setFinishedAssistantStep(null); setSourceTodoError('');
            } catch (error: any) { setSourceTodoError(error.message || '步骤没有保存成功，请稍后重试'); }
            finally { setAssistantStepBusy(false); }
          }}>确认完成这一步</button><button disabled={assistantStepBusy} onClick={() => setFinishedAssistantStep(null)}>还没完成</button>
          <button onClick={() => useAppStore.getState().setPage('assistant')} className="text-accent">回督促台看下一步</button></div>
        </div>}
      {sourceTodoError && <p role="alert" className="mt-3 text-rose-warm text-[12px]">{sourceTodoError}</p>}
    </section>
  );

  if (showFinish) {
    const durationMin = completedPomodoroMinutes(elapsed);
    return (
      <section className="rounded-[28px] border border-autumn/20 bg-gradient-to-br from-autumn/12 via-white/45 to-sage/10 p-5 dark:via-white/[0.04]" aria-label="本轮复盘">
        <div className="text-[10px] tracking-[0.24em] text-autumn uppercase">{isWork ? 'Session Review' : 'Break Complete'}</div>
        <div className="mt-3 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-serif text-[21px] text-brown dark:text-cream">{isWork ? '这一段做完了' : '休息结束了'}</h2>
            <p className="mt-1 text-[10.5px] text-brown-light/50">{isWork ? '把实际投入记下来，再决定要不要休息' : '状态回来后，再安排下一段'}</p>
          </div>
          <div className="shrink-0 rounded-2xl bg-white/65 px-4 py-3 text-center dark:bg-white/[0.07]">
            <div className="font-display text-[27px] leading-none text-autumn">{durationMin}</div>
            <div className="mt-1 text-[9px] text-brown-light/45">实际分钟</div>
          </div>
        </div>
        {isWork && <>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-white/50 px-3 py-2 dark:bg-white/[0.05]"><div className="text-[9px] text-brown-light/40">计划</div><div className="mt-0.5 font-display text-[17px] text-brown">{plannedMinutes} 分</div></div>
            <div className="rounded-xl bg-white/50 px-3 py-2 dark:bg-white/[0.05]"><div className="text-[9px] text-brown-light/40">实际</div><div className="mt-0.5 font-display text-[17px] text-brown">{durationMin} 分</div></div>
          </div>
          <label className="mt-4 block rounded-2xl border border-brown-light/10 bg-white/40 px-3 py-2.5 dark:bg-white/[0.025]">
            <span className="text-[9px] text-brown-light/40">这一段做了什么</span>
            <input value={taskLabel} onChange={(e) => setTaskLabel(e.target.value)} placeholder="补上任务名" className="mt-1 w-full bg-transparent font-serif text-[14px] text-brown placeholder-brown-light/30 outline-none" />
          </label>
          {sourceTodoId && (
            <label className="mt-3 flex min-h-11 items-center gap-2.5 rounded-2xl border border-sage/18 bg-sage/7 px-3 text-[11px] text-brown-light/65">
              <input type="checkbox" checked={finishSourceTodo} onChange={(e) => setFinishSourceTodo(e.target.checked)} className="h-4 w-4 accent-[color:var(--color-sage)]" />
              同时完成计划里的这项待办
            </label>
          )}
          <label className="mt-2 block rounded-2xl border border-brown-light/10 bg-white/40 px-3 py-2.5 dark:bg-white/[0.025]">
            <span className="text-[9px] text-brown-light/40">一句复盘</span>
            <textarea value={selfEval} onChange={(e) => setSelfEval(e.target.value)} placeholder="哪里顺利，下一段要调整什么…" className="mt-1 h-16 w-full resize-none bg-transparent font-serif text-[13px] leading-relaxed text-brown placeholder-brown-light/30 outline-none" />
          </label>
          <button
            onClick={() => setSkipBreak(!skipBreak)}
            className={`mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-[11px] transition-all ${
              skipBreak ? 'border-autumn/40 text-autumn bg-autumn/8' : 'border-cream-dark/40 dark:border-accent/15 text-brown-light/55 hover:text-brown'
            }`}
          >
            {skipBreak ? '跳过休息，继续专注' : `专注后休息 ${breakMinutes} 分钟`}
          </button>
        </>}
        <button onClick={handleSave} className={`mt-4 min-h-12 w-full rounded-2xl bg-brown text-[13px] font-medium tracking-[0.06em] text-cream transition active:scale-[0.99] ${recordFlash.saved ? recordFlash.savedClass : ''}`}>
          {isWork ? (recordFlash.saved ? '已保存 ✓' : (skipBreak ? '保存，继续下一段' : '保存，去休息')) : '完成休息，安排下一段'}
        </button>
        {sourceTodoError && <div className="mt-3 px-2 text-center text-[11px] leading-relaxed text-rose-warm">{sourceTodoError}</div>}
        {saveError && (
          <div className="mt-3 px-4 text-center text-[12px] text-rose-warm">{saveError}</div>
        )}
        <button onClick={() => { reset(); onGoFocus(); }} className="mt-3 w-full text-[11px] text-brown-light/35 transition-colors hover:text-brown-light">
          跳过，直接重置
        </button>
      </section>
    );
  }

  if (mode === 'review') {
    return (
      <div className="space-y-4">
        <section className="rounded-[26px] border border-brown-light/10 bg-white/30 p-4 dark:bg-white/[0.025]" aria-label="七天时间账本">
          <div className="flex items-center justify-between gap-3">
            <div><div className="text-[10px] uppercase tracking-[0.2em] text-sage">Time Review</div><h2 className="mt-1 font-serif text-[19px] text-brown dark:text-cream">时间花在哪，一眼看清</h2></div>
            <span className="text-[9px] text-brown-light/35">近 7 天 · 北京时间</span>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-autumn/8 px-2 py-3 text-center"><div className="font-display text-[22px] text-autumn">{analytics.todayMinutes}</div><div className="text-[9px] text-brown-light/45">今天分钟</div></div>
            <div className="rounded-2xl bg-sage/8 px-2 py-3 text-center"><div className="font-display text-[22px] text-sage">{analytics.weekMinutes}</div><div className="text-[9px] text-brown-light/45">7 天分钟</div></div>
            <div className="rounded-2xl bg-brown-light/5 px-2 py-3 text-center"><div className="font-display text-[22px] text-brown">{analytics.averageMinutes}</div><div className="text-[9px] text-brown-light/45">活跃日均</div></div>
          </div>
          <div className="mt-5 flex h-32 items-end gap-1.5 overflow-x-auto pb-1" aria-label="可选择的最近七天专注分钟">
            {analytics.days.map((day) => {
              const selected = day.key === selectedDayInfo?.key;
              return (
                <button key={day.key} onClick={() => setSelectedDay(day.key)} aria-pressed={selected} className={`flex min-h-[112px] w-11 flex-none flex-col items-center justify-end gap-1 rounded-xl px-1 pb-1.5 transition-colors ${selected ? 'bg-autumn/8' : 'hover:bg-sage/6'}`}>
                  <span className={`text-[8px] ${selected ? 'text-autumn' : 'text-brown-light/40'}`}>{day.minutes || '0'}</span>
                  <span className={`w-full rounded-t-md ${selected ? 'bg-autumn/80' : 'bg-sage/45'}`} style={{ height: `${Math.max(day.minutes ? 10 : 3, day.minutes / dayMax * 62)}px` }} />
                  <span className={`text-[8px] ${selected ? 'text-autumn' : 'text-brown-light/35'}`}>{day.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="rounded-[26px] border border-brown-light/10 bg-white/30 p-4 dark:bg-white/[0.025]" aria-label="所选日期时间分配">
          <div className="flex items-center justify-between text-[11px]"><span className="font-medium text-brown">{selectedDayInfo?.isToday ? '今天' : selectedDayInfo?.label}花在哪</span><span className="text-brown-light/40">{selectedDayInfo?.minutes || 0} 分 · {selectedDayInfo?.sessions || 0} 段</span></div>
          {selectedCategories.length === 0 ? (
            <div className="py-8 text-center text-[10.5px] text-brown-light/35">这一天还没有专注记录</div>
          ) : (
            <div className="mt-4 space-y-3">
              {selectedCategories.map((item) => (
                <div key={item.label}>
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-[10.5px]"><span className="truncate text-brown-light/70">{item.label}</span><span className="shrink-0 text-brown-light/40">{item.minutes} 分 · {Math.round(item.share * 100)}%</span></div>
                  <div className="h-2 overflow-hidden rounded-full bg-brown-light/8"><div className="h-full rounded-full bg-gradient-to-r from-autumn/80 to-sage/70" style={{ width: `${Math.max(3, item.share * 100)}%` }} /></div>
                </div>
              ))}
            </div>
          )}
          <div className="mt-4 text-[9px] leading-relaxed text-brown-light/35">记录按实际整分钟和开始日期入账；休息不混入专注时间，旧记录也不补造秒数。</div>
        </section>

        <section className="rounded-[24px] border border-brown-light/10 bg-white/25 px-4 py-3 dark:bg-white/[0.02]">
          <div className="flex items-center justify-between">
            <button onClick={() => { setShowRecords(!showRecords); if (!showRecords) void loadRecords(); }} className="flex min-h-10 items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-brown-light/50 transition-colors hover:text-brown">
              <ChevronDown size={13} className={`transition-transform ${showRecords ? 'rotate-180' : ''}`} />最近 20 条 <span className="font-mono">{Math.min(20, records.length)}</span>
            </button>
            {records.length > 0 && <button onClick={() => setConfirmDelAll(true)} className="flex min-h-10 items-center gap-1 text-[10px] text-brown-light/30 transition-all hover:text-rose-warm"><Trash2 size={11} />清空</button>}
          </div>
          {showRecords && (
            <div className="divide-y divide-brown-light/10 dark:divide-brown-light/[0.08]">
              {records.length === 0 && <EmptyState compact en="No Records" zh="还没有记录" />}
              {records.slice(0, 20).map((r) => (
                <div key={r.id} className="group py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-serif text-[13.5px] text-brown">{r.task_label}</span>
                    <div className="flex shrink-0 items-center gap-2"><span className="text-[9px] uppercase tracking-[0.12em] text-brown-light/35">{new Date(r.created_at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })} · {r.duration_min}min</span><TwoTapDelete onConfirm={async () => { await supabase.from('pomodoro_records').delete().eq('id', r.id); touchPlannerContext(); void loadRecords(); }} title="删除这条记录" size={12} /></div>
                  </div>
                  {r.self_eval && <p className="mt-1.5 font-serif text-[12px] italic leading-[1.7] text-brown-light/55">{r.self_eval}</p>}
                </div>
              ))}
            </div>
          )}
        </section>

        {confirmDelAll && (
          <div className="fixed inset-0 z-50 flex items-center justify-center pgy-overlay" onClick={() => setConfirmDelAll(false)}>
            <div onClick={(e) => e.stopPropagation()} className="modal-sheet modal-line relative mx-8 max-w-xs space-y-4 rounded-2xl border p-5 pt-14 text-center backdrop-blur-xl">
              <OverlayCloseButton onClose={() => setConfirmDelAll(false)} label="关闭删除记录确认" />
              <div className="font-serif text-[14px] text-brown">删除全部专注记录？</div>
              <div className="text-[11px] leading-relaxed text-brown-light/50">将清空当前角色的全部专注记录，云端本地一起删，不可恢复。</div>
              <div className="flex gap-2.5"><button onClick={() => setConfirmDelAll(false)} className="flex-1 rounded-xl border border-cream-dark/30 py-2 text-[12px] text-brown dark:border-accent/15">取消</button><button onClick={deleteAllRecords} className="flex-1 rounded-xl bg-rose-warm py-2 text-[12px] text-cream">删除全部</button></div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <section className="flex flex-col items-center gap-5 rounded-[28px] border border-brown-light/10 bg-gradient-to-b from-white/45 to-autumn/[0.04] p-4 pb-5 dark:from-white/[0.04] dark:to-autumn/[0.03]" aria-label="专注计时">
      <div className="flex w-full items-center justify-between gap-3">
        <div><div className="text-[10px] uppercase tracking-[0.22em] text-autumn">{isWork ? 'Focus Session' : 'Break'}</div><div className="mt-1 font-serif text-[16px] text-brown dark:text-cream">{isWork ? (isRunning ? '只做眼前这一件' : elapsed > 0 ? '暂停一下，随时继续' : '准备下一段专注') : '让注意力慢慢回来'}</div></div>
        {ownerAiId && <div className="shrink-0 rounded-full bg-sage/9 px-3 py-1.5 text-[9.5px] text-brown-light/55">这轮归属 · {activeOwnerName || '启动角色'}</div>}
      </div>

      {!isRunning && elapsed === 0 && isWork && (
        <div className="w-full space-y-3">
          <label className="block rounded-2xl border border-brown-light/10 bg-white/50 px-3 py-2.5 dark:bg-white/[0.04]"><span className="text-[9px] text-brown-light/40">现在只做</span><input value={taskLabel} onChange={(e) => setTaskLabel(e.target.value)} placeholder="从计划里选，或在这里写一件事…" className="mt-1 w-full bg-transparent font-serif text-[14px] text-brown placeholder-brown-light/30 outline-none" /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="rounded-2xl border border-brown-light/10 bg-white/35 px-3 py-2 dark:bg-white/[0.025]">
              <span className="block text-[9px] tracking-[0.16em] uppercase text-brown-light/40">专注分钟</span>
              <NumInput value={workMinutes} onNum={setWorkMinutes} className="mt-1 w-full bg-transparent text-center font-display text-[18px] text-brown outline-none" />
            </label>
            <label className="rounded-2xl border border-brown-light/10 bg-white/35 px-3 py-2 dark:bg-white/[0.025]">
              <span className="block text-[9px] tracking-[0.16em] uppercase text-brown-light/40">休息分钟</span>
              <NumInput value={breakMinutes} onNum={setBreakMinutes} className="mt-1 w-full bg-transparent text-center font-display text-[18px] text-brown outline-none" />
            </label>
          </div>
          <div className="flex justify-center gap-2">
            {[15, 25, 45, 60].map((minutes) => <button key={minutes} onClick={() => setWorkMinutes(minutes)} className={`min-h-11 rounded-full px-3 text-[10px] transition-colors ${workMinutes === minutes ? 'bg-autumn text-white' : 'bg-cream-dark/20 text-brown-light/55 dark:bg-white/5'}`}>{minutes} 分</button>)}
          </div>
          {analytics.categories.length > 0 && (
            <div className="flex flex-wrap justify-center gap-1.5">
              {analytics.categories.filter((item) => !['其他', '未分类', '未命名专注'].includes(item.label)).slice(0, 5).map((item) => (
                <button key={item.label} onClick={() => setTaskLabel(item.label)} className="rounded-full border border-brown-light/12 px-2.5 py-1 text-[10px] text-brown-light/55 hover:border-autumn/30 hover:text-autumn">
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="relative h-56 w-56">
        <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
          <circle cx="50" cy="50" r="44" fill="none" stroke="currentColor" className="text-brown-light/12 dark:text-brown-light/15" strokeWidth="2.5" />
          <circle
            cx="50" cy="50" r="44" fill="none"
            stroke={ringColor}
            strokeWidth="3" strokeLinecap="round"
            strokeDasharray={`${progress * 276.5} 276.5`}
            className="transition-all duration-1000"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="v4-ink font-display text-[3.5rem] leading-none tracking-[0.02em]" style={{ fontVariantNumeric: 'tabular-nums' }}>{mm}:{ss}</span>
          {taskLabel && (isRunning || elapsed > 0) && <span className="mt-2 max-w-[150px] truncate font-serif text-[11px] text-brown-light/50">{taskLabel}</span>}
        </div>
      </div>

      <div className="w-full space-y-2">
        <button onClick={() => { setSourceTodoError(''); toggle(aiFilter || currentAiId); }} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl text-[13px] font-medium text-cream shadow-sm transition-all active:scale-[0.99]" style={{ backgroundColor: ringColor }}>
          {isRunning ? <><Pause size={18} />暂停这一段</> : <><Play size={18} />{!isWork ? `开始休息 ${breakMinutes} 分钟` : elapsed > 0 ? '继续这一段' : `开始 ${workMinutes} 分钟`}</>}
        </button>
        <div className="grid grid-cols-2 gap-2">
          <button onClick={reset} className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-brown-light/10 text-[10.5px] text-brown-light/50 transition-colors hover:text-brown"><RotateCcw size={14} />重置</button>
          <button onClick={endSession} disabled={!isRunning && elapsed === 0} className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-brown-light/10 text-[10.5px] text-brown-light/50 transition-colors enabled:hover:border-autumn/25 enabled:hover:text-autumn disabled:opacity-30"><Square size={13} />结束并复盘</button>
        </div>
      </div>
      {sourceTodoError && <div className="w-full rounded-xl bg-rose-warm/8 px-3 py-2 text-center text-[10.5px] leading-relaxed text-rose-warm">{sourceTodoError}</div>}
      <p className="text-center text-[9.5px] leading-relaxed text-brown-light/35">退出页面或锁屏后仍按真实墙钟恢复；同一轮归属固定，不会因切角色串账。</p>
    </section>
  );
}
