import { create } from 'zustand';
import { insertIfAbsent } from '../utils/memoryService';
import { advancePomodoroClock, completedPomodoroMinutes } from '../utils/pomodoroClock';

let tickTimer: ReturnType<typeof setInterval> | null = null;
let lastSnapshotUpdatedAt = 0;

export interface AssistantFocusSource { goalId: string; step: number; text: string }
interface PomodoroState {
  sourceAssistantStep: AssistantFocusSource | null;
  setSourceAssistantStep: (value: AssistantFocusSource | null) => void;
  isRunning: boolean;
  isWork: boolean;
  remaining: number;
  elapsed: number;
  taskLabel: string;
  selfEval: string;
  showFinish: boolean;
  saveError: string | null;
  skipBreak: boolean;
  workMinutes: number;
  breakMinutes: number;
  lastTickAt: number | null;
  ownerAiId: string;
  sourceTodoId: number | null;
  sessionId: string;
  startedAt: number | null;

  setTaskLabel: (v: string) => void;
  setSelfEval: (v: string) => void;
  setSkipBreak: (v: boolean) => void;
  setWorkMinutes: (v: number) => void;
  setBreakMinutes: (v: number) => void;
  claimOwner: (aiId: string) => void;
  setSourceTodoId: (todoId: number | null) => void;
  start: (aiId?: string) => void;
  pause: () => void;
  toggle: (aiId?: string) => void;
  reset: () => void;
  endSession: () => void;
  saveRecord: (aiId: string, startBreak?: boolean) => Promise<boolean>;
}

const DURATION_KEY = 'pgy-pomodoro-duration-v1';
// 沿用 5c20 已上线的 v1 key：升级后不会把正在跑的钟清掉。
const SESSION_KEY = 'pgy-pomodoro-session-v1';
const SAVED_PREFIX = 'pgy-pomodoro-saved-v1:';

function clampWork(v: unknown) { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(1, Math.min(180, n)) : 25; }
function clampBreak(v: unknown) { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(1, Math.min(60, n)) : 5; }

function initialDurations(): { workMinutes: number; breakMinutes: number } {
  if (typeof localStorage === 'undefined') return { workMinutes: 25, breakMinutes: 5 };
  try {
    const raw = JSON.parse(localStorage.getItem(DURATION_KEY) || '{}');
    return { workMinutes: clampWork(raw.workMinutes), breakMinutes: clampBreak(raw.breakMinutes) };
  } catch { return { workMinutes: 25, breakMinutes: 5 }; }
}

function rememberDurations(workMinutes: number, breakMinutes: number) {
  if (typeof localStorage === 'undefined') return;
  try { localStorage.setItem(DURATION_KEY, JSON.stringify({ workMinutes, breakMinutes })); } catch { /* 隐私模式仍可本次使用 */ }
}

type SessionSnapshot = Pick<PomodoroState,
  'isRunning' | 'isWork' | 'remaining' | 'elapsed' | 'taskLabel' | 'selfEval' | 'showFinish' |
  'skipBreak' | 'workMinutes' | 'breakMinutes' | 'lastTickAt' | 'ownerAiId' | 'sessionId' | 'startedAt'
  | 'sourceTodoId' | 'sourceAssistantStep'
> & { updatedAt: number };

type RestoredSession = Omit<SessionSnapshot, 'updatedAt'>;

function snapshotFromRaw(raw: unknown, now = Date.now()): { state: Partial<RestoredSession>; updatedAt: number } | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<SessionSnapshot>;
  const clock = advancePomodoroClock({
    isRunning: Boolean(value.isRunning),
    remaining: Math.max(0, Number(value.remaining) || 0),
    elapsed: Math.max(0, Number(value.elapsed) || 0),
    lastTickAt: Number(value.lastTickAt) || null,
  }, now);
  const finished = Boolean(value.isRunning && clock.remaining === 0);
  const updatedAt = Math.max(0, Number(value.updatedAt) || Number(value.lastTickAt) || 0);
  return {
    updatedAt,
    state: {
      isRunning: clock.isRunning,
      isWork: value.isWork !== false,
      remaining: clock.remaining,
      elapsed: clock.elapsed,
      taskLabel: typeof value.taskLabel === 'string' ? value.taskLabel : '',
      selfEval: typeof value.selfEval === 'string' ? value.selfEval : '',
      showFinish: Boolean(value.showFinish) || finished,
      skipBreak: Boolean(value.skipBreak),
      workMinutes: clampWork(value.workMinutes),
      breakMinutes: clampBreak(value.breakMinutes),
      lastTickAt: clock.lastTickAt,
      ownerAiId: typeof value.ownerAiId === 'string' ? value.ownerAiId : '',
      sourceAssistantStep: value.sourceAssistantStep && typeof value.sourceAssistantStep.goalId === 'string' && Number.isInteger(value.sourceAssistantStep.step) && value.sourceAssistantStep.step >= 0 && typeof value.sourceAssistantStep.text === 'string' ? value.sourceAssistantStep : null,
      sourceTodoId: Number.isInteger(Number(value.sourceTodoId)) && Number(value.sourceTodoId) > 0 ? Number(value.sourceTodoId) : null,
      sessionId: typeof value.sessionId === 'string' ? value.sessionId : '',
      startedAt: Number(value.startedAt) || null,
    },
  };
}

function readSessionSnapshot(): Partial<RestoredSession> | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const parsed = snapshotFromRaw(JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'));
    if (!parsed) return null;
    lastSnapshotUpdatedAt = parsed.updatedAt;
    return parsed.state;
  } catch { return null; }
}

function persistSession(state: PomodoroState) {
  if (typeof localStorage === 'undefined') return;
  try {
    const idle = state.isWork && !state.isRunning && state.elapsed === 0 && !state.showFinish
      && !state.taskLabel.trim() && !state.ownerAiId;
    if (idle) { localStorage.removeItem(SESSION_KEY); return; }
    const updatedAt = Math.max(Date.now(), lastSnapshotUpdatedAt + 1);
    lastSnapshotUpdatedAt = updatedAt;
    const snapshot: SessionSnapshot = {
      isRunning: state.isRunning,
      isWork: state.isWork,
      remaining: state.remaining,
      elapsed: state.elapsed,
      taskLabel: state.taskLabel,
      selfEval: state.selfEval,
      showFinish: state.showFinish,
      skipBreak: state.skipBreak,
      workMinutes: state.workMinutes,
      breakMinutes: state.breakMinutes,
      lastTickAt: state.lastTickAt,
      ownerAiId: state.ownerAiId,
      sourceTodoId: state.sourceTodoId,
      sourceAssistantStep: state.sourceAssistantStep,
      sessionId: state.sessionId,
      startedAt: state.startedAt,
      updatedAt,
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(snapshot));
  } catch { /* storage may be unavailable; timer remains usable in memory */ }
}

function newSessionId(now = Date.now()): string {
  try { if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID(); } catch { /* fallback below */ }
  return `focus-${now}-${Math.random().toString(36).slice(2, 10)}`;
}

const initial = initialDurations();
const restored = readSessionSnapshot();

function stopTick() {
  if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
}

/** 对当前 store 做一次墙钟校时；普通运行 tick 不落盘，跨窗只同步用户动作，避免两窗互盖。 */
export function reconcilePomodoroClock(now = Date.now()): void {
  const current = usePomodoroStore.getState();
  const next = advancePomodoroClock(current, now);
  if (next === current) return;
  const finished = current.isRunning && next.remaining === 0;
  usePomodoroStore.setState({
    isRunning: next.isRunning,
    remaining: next.remaining,
    elapsed: next.elapsed,
    lastTickAt: next.lastTickAt,
    ...(finished ? { showFinish: true } : {}),
  });
  if (finished) {
    stopTick();
    persistSession(usePomodoroStore.getState());
  }
}

function startTick() {
  if (tickTimer) return;
  tickTimer = setInterval(() => reconcilePomodoroClock(Date.now()), 1000);
}

async function saveOnce(sessionId: string, work: () => Promise<void>): Promise<void> {
  const marker = `${SAVED_PREFIX}${sessionId}`;
  const run = async () => {
    try { if (sessionId && localStorage.getItem(marker)) return; } catch { /* continue */ }
    await work();
    try { if (sessionId) localStorage.setItem(marker, String(Date.now())); } catch { /* DB remains the authority */ }
  };
  const locks = typeof navigator !== 'undefined' ? (navigator as any).locks : null;
  if (sessionId && locks?.request) await locks.request(`pgy-pomodoro-save:${sessionId}`, run);
  else await run();
}

export const usePomodoroStore = create<PomodoroState>((set, get) => ({
  isRunning: restored?.isRunning ?? false,
  isWork: restored?.isWork ?? true,
  remaining: restored?.remaining ?? initial.workMinutes * 60,
  elapsed: restored?.elapsed ?? 0,
  taskLabel: restored?.taskLabel ?? '',
  selfEval: restored?.selfEval ?? '',
  showFinish: restored?.showFinish ?? false,
  saveError: null,
  skipBreak: restored?.skipBreak ?? false,
  workMinutes: restored?.workMinutes ?? initial.workMinutes,
  breakMinutes: restored?.breakMinutes ?? initial.breakMinutes,
  lastTickAt: restored?.lastTickAt ?? null,
  ownerAiId: restored?.ownerAiId ?? '',
  sourceTodoId: restored?.sourceTodoId ?? null,
  sourceAssistantStep: restored?.sourceAssistantStep ?? null,
  setSourceAssistantStep: (value) => { set({ sourceAssistantStep: value }); persistSession(get()); },
  sessionId: restored?.sessionId ?? '',
  startedAt: restored?.startedAt ?? null,

  setTaskLabel: (v) => { set({ taskLabel: v }); persistSession(get()); },
  setSelfEval: (v) => { set({ selfEval: v }); persistSession(get()); },
  setSkipBreak: (v) => { set({ skipBreak: v }); persistSession(get()); },
  setWorkMinutes: (v) => {
    const workMinutes = clampWork(v);
    const state = get();
    rememberDurations(workMinutes, state.breakMinutes);
    set({ workMinutes, ...(!state.isRunning && state.elapsed === 0 && state.isWork ? { remaining: workMinutes * 60 } : {}) });
    persistSession(get());
  },
  setBreakMinutes: (v) => {
    const breakMinutes = clampBreak(v);
    const state = get();
    rememberDurations(state.workMinutes, breakMinutes);
    set({ breakMinutes, ...(!state.isRunning && state.elapsed === 0 && !state.isWork ? { remaining: breakMinutes * 60 } : {}) });
    persistSession(get());
  },
  claimOwner: (aiId) => {
    if (!aiId || get().ownerAiId) return;
    set({ ownerAiId: aiId });
    persistSession(get());
  },
  setSourceTodoId: (todoId) => {
    const sourceTodoId = Number.isInteger(Number(todoId)) && Number(todoId) > 0 ? Number(todoId) : null;
    set({ sourceTodoId, sourceAssistantStep: null });
    persistSession(get());
  },

  start: (aiId) => {
    const now = Date.now();
    const state = get();
    set({
      isRunning: true,
      saveError: null,
      lastTickAt: now,
      ownerAiId: state.ownerAiId || aiId || '',
      sessionId: state.sessionId || newSessionId(now),
      startedAt: state.startedAt || now,
    });
    persistSession(get());
    startTick();
  },

  pause: () => {
    reconcilePomodoroClock();
    set({ isRunning: false, lastTickAt: Date.now() });
    stopTick();
    persistSession(get());
  },

  toggle: (aiId) => {
    if (get().isRunning) get().pause();
    else get().start(aiId);
  },

  reset: () => {
    stopTick();
    const { workMinutes } = get();
    set({
      isRunning: false,
      isWork: true,
      remaining: workMinutes * 60,
      elapsed: 0,
      showFinish: false,
      selfEval: '',
      taskLabel: '',
      saveError: null,
      lastTickAt: null,
      ownerAiId: '',
      sourceTodoId: null, sourceAssistantStep: null,
      sessionId: '',
      startedAt: null,
    });
    persistSession(get());
  },

  endSession: () => {
    reconcilePomodoroClock();
    stopTick();
    set({ isRunning: false, showFinish: true, lastTickAt: Date.now() });
    persistSession(get());
  },

  saveRecord: async (fallbackAiId, startBreak = true) => {
    reconcilePomodoroClock();
    const state = get();
    // 休息只负责恢复节奏，不混入“专注时间”统计。
    if (!state.isWork) {
      set({
        isRunning: false,
        isWork: true,
        remaining: state.workMinutes * 60,
        elapsed: 0,
        showFinish: false,
        selfEval: '',
        taskLabel: '',
        saveError: null,
        skipBreak: false,
        lastTickAt: null,
        ownerAiId: '',
        sourceTodoId: null, sourceAssistantStep: null,
        sessionId: '',
        startedAt: null,
      });
      persistSession(get());
      return true;
    }

    const ownerAiId = state.ownerAiId || fallbackAiId;
    const durationMin = completedPomodoroMinutes(state.elapsed);
    if (durationMin < 1) {
      set({ saveError: '不足 1 分钟，不计入时间统计；可以点“跳过，直接重置”结束本轮。' });
      persistSession(get());
      return false;
    }
    const label = state.taskLabel.trim() || '未命名专注';
    const evalText = state.selfEval.trim() || '';
    const startedAt = state.startedAt || Math.max(0, Date.now() - state.elapsed * 1000);
    const sessionId = state.sessionId || `legacy-${ownerAiId}-${startedAt}`;
    const createdAt = new Date(startedAt).toISOString();
    const row = { duration_min: durationMin, task_label: label, self_eval: evalText, ai_id: ownerAiId, created_at: createdAt };
    try {
      await saveOnce(sessionId, () => insertIfAbsent('pomodoro_records', { ai_id: ownerAiId, created_at: createdAt }, row));
    } catch (error: any) {
      set({ saveError: error?.message || '保存失败' });
      persistSession(get());
      return false;
    }
    const shouldBreak = startBreak && !state.skipBreak;
    set({
      showFinish: false,
      selfEval: '',
      taskLabel: '',
      elapsed: 0,
      isWork: shouldBreak ? false : true,
      remaining: (shouldBreak ? state.breakMinutes : state.workMinutes) * 60,
      saveError: null,
      skipBreak: false,
      lastTickAt: null,
      ownerAiId: shouldBreak ? ownerAiId : '',
      sourceTodoId: null, sourceAssistantStep: null,
      sessionId: shouldBreak ? sessionId : '',
      startedAt: shouldBreak ? Date.now() : null,
    });
    persistSession(get());
    return true;
  },
}));

if (usePomodoroStore.getState().isRunning) startTick();

if (typeof window !== 'undefined') {
  const reconcileVisible = () => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') reconcilePomodoroClock();
  };
  window.addEventListener('pageshow', reconcileVisible);
  window.addEventListener('focus', reconcileVisible);
  window.addEventListener('pagehide', () => {
    reconcilePomodoroClock();
    persistSession(usePomodoroStore.getState());
  });
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', reconcileVisible);
  window.addEventListener('storage', (event) => {
    if (event.key !== SESSION_KEY) return;
    if (!event.newValue) {
      stopTick();
      const state = usePomodoroStore.getState();
      usePomodoroStore.setState({
        isRunning: false, isWork: true, remaining: state.workMinutes * 60, elapsed: 0,
        taskLabel: '', selfEval: '', showFinish: false, saveError: null, skipBreak: false,
        lastTickAt: null, ownerAiId: '', sessionId: '', startedAt: null,
        sourceTodoId: null, sourceAssistantStep: null,
      });
      return;
    }
    try {
      const parsed = snapshotFromRaw(JSON.parse(event.newValue));
      if (!parsed || parsed.updatedAt <= lastSnapshotUpdatedAt) return;
      lastSnapshotUpdatedAt = parsed.updatedAt;
      usePomodoroStore.setState({ ...parsed.state, saveError: null });
      if (parsed.state.isRunning) startTick(); else stopTick();
    } catch { /* ignore broken remote snapshot; keep this tab's valid state */ }
  });
}
