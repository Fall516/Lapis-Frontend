import { supabase } from './supabase';
import { buildDailyCheckinContextLine, readDailyCheckinLedger } from './dailyCheckin';

export const PLANNER_SHARING_KEY = 'pgy-planner-sharing-v1';
export const PLANNER_SHARING_EVENT = 'pgy:planner-sharing-changed';
const PLANNER_REVISION_KEY = 'pgy-planner-context-revision-v1';
const POMODORO_SESSION_KEY = 'pgy-pomodoro-session-v1';

export interface PlannerSharingSettings {
  allRoles: boolean;
}

export function readPlannerSharingSettings(): PlannerSharingSettings {
  if (typeof localStorage === 'undefined') return { allRoles: true };
  try {
    const value = JSON.parse(localStorage.getItem(PLANNER_SHARING_KEY) || 'null');
    return { allRoles: typeof value?.allRoles === 'boolean' ? value.allRoles : true };
  } catch {
    return { allRoles: true };
  }
}

export function savePlannerSharingSettings(patch: Partial<PlannerSharingSettings>): PlannerSharingSettings {
  const next = { ...readPlannerSharingSettings(), ...patch };
  try { localStorage.setItem(PLANNER_SHARING_KEY, JSON.stringify(next)); } catch { /* 本机会话继续生效 */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PLANNER_SHARING_EVENT, { detail: next }));
  return next;
}

export function touchPlannerContext(): void {
  try { localStorage.setItem(PLANNER_REVISION_KEY, String(Date.now())); } catch { /* 缓存最多延迟60秒，不影响原数据 */ }
  sharedRowsCache.at = 0;
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('pgy:planner-context-changed'));
}

interface SharedRows {
  todos: Array<{ text?: unknown; done?: unknown; evaluation?: unknown }>;
  pomodoros: Array<{ task_label?: unknown; duration_min?: unknown; self_eval?: unknown }>;
}

let sharedRowsCache: { at: number; revision: string; rows: SharedRows | null } = { at: 0, revision: '', rows: null };

async function readSharedRows(): Promise<SharedRows | null> {
  const revision = (() => { try { return localStorage.getItem(PLANNER_REVISION_KEY) || ''; } catch { return ''; } })();
  if (sharedRowsCache.rows && sharedRowsCache.revision === revision && Date.now() - sharedRowsCache.at < 60_000) return sharedRowsCache.rows;
  try {
    const [todoResult, pomodoroResult] = await Promise.all([
      supabase.from('todo_items').select('text,done,evaluation,created_at').order('done', { ascending: true }).order('created_at', { ascending: false }).limit(12),
      supabase.from('pomodoro_records').select('task_label,duration_min,self_eval,created_at').order('created_at', { ascending: false }).limit(5),
    ]);
    if (todoResult.error || pomodoroResult.error) return sharedRowsCache.rows;
    const rows = {
      todos: Array.isArray(todoResult.data) ? todoResult.data : [],
      pomodoros: Array.isArray(pomodoroResult.data) ? pomodoroResult.data : [],
    };
    sharedRowsCache = { at: Date.now(), revision, rows };
    return rows;
  } catch {
    return sharedRowsCache.rows;
  }
}

function activePomodoroLine(now = Date.now()): string {
  try {
    const raw = JSON.parse(localStorage.getItem(POMODORO_SESSION_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return '';
    let remaining = Math.max(0, Number(raw.remaining) || 0);
    if (raw.isRunning && Number(raw.lastTickAt)) remaining = Math.max(0, remaining - Math.floor((now - Number(raw.lastTickAt)) / 1000));
    const label = String(raw.taskLabel || '').trim().replace(/\s+/g, ' ').slice(0, 60) || '未命名专注';
    if (raw.showFinish || (raw.isRunning && remaining === 0)) return `当前番茄：${raw.isWork === false ? '休息已结束' : `「${label}」已到点，待复盘`}`;
    if (!raw.isRunning && !(Number(raw.elapsed) > 0)) return '';
    if (raw.isWork === false) return '当前番茄：正在休息';
    return `当前番茄：${raw.isRunning ? '正在' : '暂停在'}「${label}」`;
  } catch {
    return '';
  }
}

/**
 * 全角色共享只走既有 L4 动态尾：同一份 todo/pomodoro 原表，只读、短快照、零模型、零长期记忆复制。
 */
export async function sharedPlannerContextLine(): Promise<string> {
  if (!readPlannerSharingSettings().allRoles) return '';
  const [rows, active] = await Promise.all([readSharedRows(), Promise.resolve(activePomodoroLine())]);
  const pending = (rows?.todos || []).filter((item) => item.done !== true).slice(0, 6)
    .map((item) => String(item.text || '').trim().replace(/\s+/g, ' ').slice(0, 70)).filter(Boolean);
  const finished = (rows?.todos || []).filter((item) => item.done === true).slice(0, 2)
    .map((item) => {
      const text = String(item.text || '').trim().replace(/\s+/g, ' ').slice(0, 60);
      const reflection = String(item.evaluation || '').trim().replace(/\s+/g, ' ').slice(0, 60);
      return text ? `${text}${reflection ? `（复盘：${reflection}）` : ''}` : '';
    }).filter(Boolean);
  const focus = (rows?.pomodoros || []).slice(0, 3).map((item) => {
    const label = String(item.task_label || '').trim().replace(/\s+/g, ' ').slice(0, 55) || '未命名专注';
    const minutes = Math.max(0, Math.round(Number(item.duration_min) || 0));
    const reflection = String(item.self_eval || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    return `「${label}」${minutes}分钟${reflection ? `（复盘：${reflection}）` : ''}`;
  });
  const checkinBlock = buildDailyCheckinContextLine(readDailyCheckinLedger());
  const parts = [
    checkinBlock,
    active,
    pending.length ? `待办：${pending.join('；')}` : '',
    finished.length ? `最近完成：${finished.join('；')}` : '',
    focus.length ? `最近专注：${focus.join('；')}` : '',
  ].filter(Boolean);
  if (!parts.length) return '';
  return `（ta已把“时间规划”的待办、当前番茄和最近专注设为所有角色可见。这只是同一份原表的近况快照；自然接住即可，不要逐条机械复述。\n${parts.join('\n')}）`;
}
