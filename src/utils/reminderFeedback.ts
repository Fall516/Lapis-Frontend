export const REMINDER_FEEDBACK_KEY = 'pgy-reminder-feedback-v1';
const REMINDER_DELIVERED_KEY = 'pgy-reminder-delivered-v1';
export const REMINDER_SNOOZE_KEY = 'pgy-reminder-snoozes-v1';
export const REMINDER_SETTINGS_EVENT = 'pgy:reminder-settings-changed';
export const REMINDER_LIGHT_EVENT = 'pgy:reminder-light';

export interface ReminderFeedbackSettings {
  enabled: boolean;
  sound: boolean;
  vibration: boolean;
  light: boolean;
  systemNotification: boolean;
  earlyReminder: boolean;
  overdueReminder: boolean;
}

export interface ReminderFeedbackPayload {
  id: string;
  title: string;
  body?: string;
  kind: 'assistant-early' | 'assistant-due' | 'assistant-overdue' | 'pomodoro-focus' | 'pomodoro-break' | 'snooze' | 'preview';
  page?: 'assistant' | 'todo';
}

export interface ReminderSnooze {
  id: string;
  dueAt: number;
  payload: ReminderFeedbackPayload;
}

export interface AssistantReminderTask {
  id?: unknown;
  text?: unknown;
  date?: unknown;
  time?: unknown;
  status?: unknown;
}

export interface PomodoroReminderSnapshot {
  isRunning?: unknown;
  isWork?: unknown;
  remaining?: unknown;
  lastTickAt?: unknown;
  showFinish?: unknown;
  sessionId?: unknown;
  taskLabel?: unknown;
}

export const DEFAULT_REMINDER_FEEDBACK: ReminderFeedbackSettings = {
  enabled: true,
  // 自习室安全默认：升级后不会突然响；用户亲手打开时会试听并解锁音频。
  sound: false,
  vibration: true,
  light: true,
  systemNotification: false,
  earlyReminder: true,
  overdueReminder: true,
};

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function normalizeReminderFeedbackSettings(raw: unknown): ReminderFeedbackSettings {
  const value = raw && typeof raw === 'object' ? raw as Partial<ReminderFeedbackSettings> : {};
  return {
    enabled: bool(value.enabled, DEFAULT_REMINDER_FEEDBACK.enabled),
    sound: bool(value.sound, DEFAULT_REMINDER_FEEDBACK.sound),
    vibration: bool(value.vibration, DEFAULT_REMINDER_FEEDBACK.vibration),
    light: bool(value.light, DEFAULT_REMINDER_FEEDBACK.light),
    systemNotification: bool(value.systemNotification, DEFAULT_REMINDER_FEEDBACK.systemNotification),
    earlyReminder: bool(value.earlyReminder, DEFAULT_REMINDER_FEEDBACK.earlyReminder),
    overdueReminder: bool(value.overdueReminder, DEFAULT_REMINDER_FEEDBACK.overdueReminder),
  };
}

export function readReminderFeedbackSettings(): ReminderFeedbackSettings {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_REMINDER_FEEDBACK };
  try {
    return normalizeReminderFeedbackSettings(JSON.parse(localStorage.getItem(REMINDER_FEEDBACK_KEY) || 'null'));
  } catch {
    return { ...DEFAULT_REMINDER_FEEDBACK };
  }
}

export function saveReminderFeedbackSettings(patch: Partial<ReminderFeedbackSettings>): ReminderFeedbackSettings {
  const next = normalizeReminderFeedbackSettings({ ...readReminderFeedbackSettings(), ...patch });
  try { localStorage.setItem(REMINDER_FEEDBACK_KEY, JSON.stringify(next)); } catch { /* 本次会话仍照常使用 */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(REMINDER_SETTINGS_EVENT, { detail: next }));
  return next;
}

function reminderAtMs(date: string, time: string): number | null {
  const matchDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const matchTime = /^(\d{2}):(\d{2})$/.exec(time);
  if (!matchDate || !matchTime) return null;
  const [, year, month, day] = matchDate.map(Number);
  const [, hour, minute] = matchTime.map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  // 督促台日历统一是北京时间；用 UTC 构造再减八小时，不受设备所在时区影响。
  return Date.UTC(year, month - 1, day, hour - 8, minute, 0, 0);
}

/** 只返回当前应响的一次性候选；本地送达账负责跨轮询/跨标签页去重。 */
export function assistantReminderCandidates(
  tasks: AssistantReminderTask[],
  now = Date.now(),
  earlyEnabled = true,
  overdueEnabled = true,
): ReminderFeedbackPayload[] {
  const result: ReminderFeedbackPayload[] = [];
  for (const task of tasks) {
    if (task?.status !== 'pending') continue;
    const id = String(task?.id || '').trim();
    const date = String(task?.date || '').trim();
    const time = String(task?.time || '').trim();
    const text = String(task?.text || '').trim().replace(/\s+/g, ' ').slice(0, 100);
    if (!id || !text || !date || !time) continue;
    const at = reminderAtMs(date, time);
    if (at == null) continue;
    const until = at - now;
    // 浏览器后台被冻结后仍补最近 2 小时；开着页面时在 10/30 分钟各轻提醒一次。
    if (until <= 0 && until >= -2 * 60 * 60_000) {
      if (until > -10 * 60_000 || !overdueEnabled) {
        result.push({ id: `assistant:${id}:${date}:${time}:due`, title: '待办时间到了', body: text, kind: 'assistant-due', page: 'assistant' });
      } else if (until > -30 * 60_000) {
        result.push({ id: `assistant:${id}:${date}:${time}:overdue-10`, title: '这件事还在等你', body: `${text} · 已过 10 分钟`, kind: 'assistant-overdue', page: 'assistant' });
      } else {
        result.push({ id: `assistant:${id}:${date}:${time}:overdue-30`, title: '还没完成吗', body: `${text} · 已过 30 分钟`, kind: 'assistant-overdue', page: 'assistant' });
      }
    } else if (earlyEnabled && until <= 60 * 60_000 && until > 50 * 60_000) {
      result.push({ id: `assistant:${id}:${date}:${time}:early`, title: '还有一小时', body: `${time} · ${text}`, kind: 'assistant-early', page: 'assistant' });
    }
  }
  return result;
}

export function pomodoroReminderCandidate(raw: unknown, now = Date.now()): ReminderFeedbackPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as PomodoroReminderSnapshot;
  let remaining = Math.max(0, Number(value.remaining) || 0);
  if (value.isRunning && Number(value.lastTickAt)) remaining = Math.max(0, remaining - Math.floor((now - Number(value.lastTickAt)) / 1000));
  const finished = remaining === 0 && (value.isRunning === true || value.showFinish === true);
  const sessionId = String(value.sessionId || '').trim().slice(0, 100);
  if (!finished || !sessionId) return null;
  const focus = value.isWork !== false;
  const task = String(value.taskLabel || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  return {
    id: `pomodoro:${sessionId}:${focus ? 'focus' : 'break'}`,
    title: focus ? '这一段专注完成了' : '休息时间结束了',
    body: focus ? (task || '回来做个小复盘吧') : '慢慢回来，准备开始下一段',
    kind: focus ? 'pomodoro-focus' : 'pomodoro-break',
    page: 'todo',
  };
}

let audioContext: AudioContext | null = null;

function getReminderAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return null;
  try {
    if (audioContext?.state === 'closed') audioContext = null;
    audioContext ||= new AudioCtor();
    return audioContext;
  } catch {
    return null;
  }
}

/** 必须从一次真实点击调用，先把 PWA 的 WebAudio 从自动播放限制中解锁。 */
export async function primeReminderAudio(): Promise<boolean> {
  const context = getReminderAudioContext();
  if (!context) return false;
  if (context.state === 'running') return true;
  try {
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.connect(context.destination);
    const oscillator = context.createOscillator();
    oscillator.connect(gain);
    oscillator.start(context.currentTime);
    oscillator.stop(context.currentTime + 0.012);
    await context.resume();
    return String(context.state) === 'running';
  } catch {
    return false;
  }
}

async function playTone(): Promise<boolean> {
  const context = getReminderAudioContext();
  if (!context) return false;
  try {
    // resume 必须在当前调用栈先发起；节点可在恢复完成前排程，兼容移动端 PWA。
    const resume = context.state === 'running' ? Promise.resolve() : context.resume();
    const start = context.currentTime + 0.02;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.12, start + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.65);
    gain.connect(context.destination);
    for (const [offset, frequency] of [[0, 659.25], [0.22, 783.99]] as const) {
      const oscillator = context.createOscillator();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, start + offset);
      oscillator.connect(gain);
      oscillator.start(start + offset);
      oscillator.stop(start + offset + 0.38);
    }
    await resume;
    return context.state === 'running';
  } catch {
    return false;
  }
}

export function softHaptic(duration = 16): boolean {
  try {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'
      ? navigator.vibrate(Math.max(8, Math.min(40, Math.round(duration))))
      : false;
  } catch {
    return false;
  }
}

function vibrateReminder(kind: ReminderFeedbackPayload['kind']): boolean {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
    return navigator.vibrate(kind === 'assistant-early' ? [90, 70, 90] : [160, 90, 160]);
  } catch {
    return false;
  }
}

function emitLight(payload: ReminderFeedbackPayload): boolean {
  if (typeof window === 'undefined') return false;
  // 页面不可见时不把“亮光”冒充送达；恢复可见后仍可由候选窗口补发。
  if (typeof document !== 'undefined' && (
    document.visibilityState !== 'visible'
    || (typeof document.hasFocus === 'function' && !document.hasFocus())
  )) return false;
  window.dispatchEvent(new CustomEvent(REMINDER_LIGHT_EVENT, { detail: payload }));
  return true;
}

function normalizeSnooze(raw: unknown): ReminderSnooze | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<ReminderSnooze>;
  const payload = value.payload && typeof value.payload === 'object' ? value.payload as Partial<ReminderFeedbackPayload> : null;
  const id = String(value.id || '').trim().slice(0, 240);
  const dueAt = Number(value.dueAt);
  const title = String(payload?.title || '').trim().replace(/\s+/g, ' ').slice(0, 100);
  const body = String(payload?.body || '').trim().replace(/\s+/g, ' ').slice(0, 180);
  if (!id || !Number.isFinite(dueAt) || !title) return null;
  return {
    id,
    dueAt,
    payload: {
      id,
      title,
      ...(body ? { body } : {}),
      kind: 'snooze',
      ...(payload?.page === 'assistant' || payload?.page === 'todo' ? { page: payload.page } : {}),
    },
  };
}

export function readReminderSnoozes(): ReminderSnooze[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(REMINDER_SNOOZE_KEY) || '[]');
    return (Array.isArray(raw) ? raw : []).flatMap((item) => {
      const normalized = normalizeSnooze(item);
      return normalized ? [normalized] : [];
    }).slice(0, 30);
  } catch {
    return [];
  }
}

export function dueReminderSnoozes(now = Date.now()): ReminderSnooze[] {
  return readReminderSnoozes()
    .filter((item) => item.dueAt <= now && item.dueAt >= now - 2 * 60 * 60_000)
    .sort((a, b) => a.dueAt - b.dueAt);
}

export function scheduleReminderSnooze(payload: ReminderFeedbackPayload, delayMinutes = 10, now = Date.now()): ReminderSnooze | null {
  if (typeof localStorage === 'undefined') return null;
  const minutes = Math.max(1, Math.min(24 * 60, Math.round(Number(delayMinutes) || 10)));
  const dueAt = now + minutes * 60_000;
  const id = `${payload.id}:snooze:${dueAt}`.slice(0, 240);
  const item = normalizeSnooze({
    id,
    dueAt,
    payload: {
      ...payload,
      id,
      title: `稍后提醒 · ${payload.title}`,
      body: payload.body || payload.title,
      kind: 'snooze',
    },
  });
  if (!item) return null;
  try {
    const fresh = readReminderSnoozes()
      .filter((entry) => entry.id !== item.id && entry.dueAt >= now - 2 * 60 * 60_000 && entry.dueAt <= now + 7 * 86_400_000)
      .slice(0, 29);
    localStorage.setItem(REMINDER_SNOOZE_KEY, JSON.stringify([item, ...fresh]));
    return item;
  } catch {
    return null;
  }
}

export function removeReminderSnooze(id: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(REMINDER_SNOOZE_KEY, JSON.stringify(readReminderSnoozes().filter((item) => item.id !== id)));
  } catch { /* 下轮仍由送达账去重，不会重复弹出 */ }
}

async function serviceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const registration = await navigator.serviceWorker.register('/wearable-sw.js', { scope: '/' });
    if (registration.active) return registration;
    const ready = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);
    return ready?.active ? ready : null;
  } catch {
    return null;
  }
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

export async function requestReminderNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof Notification === 'undefined') return 'unsupported';
  try {
    const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    if (permission === 'granted') await serviceWorkerRegistration();
    return permission;
  } catch {
    return Notification.permission || 'denied';
  }
}

async function showSystemNotification(payload: ReminderFeedbackPayload, sound: boolean): Promise<boolean> {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  const options = {
    body: payload.body,
    icon: '/app-icon-192.png?v=6740',
    badge: '/app-icon-32.png?v=6740',
    tag: payload.id,
    renotify: false,
    silent: !sound,
    data: { kind: 'local-reminder', page: payload.page || 'todo', url: '/' },
  } as NotificationOptions;
  try {
    const registration = await serviceWorkerRegistration();
    if (registration) {
      await registration.showNotification(payload.title, options);
      return true;
    }
  } catch { /* 继续尝试页面通知 */ }
  try {
    new Notification(payload.title, options);
    return true;
  } catch {
    return false;
  }
}

function readDelivered(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(REMINDER_DELIVERED_KEY) || '{}');
    if (!raw || typeof raw !== 'object') return {};
    return Object.fromEntries(Object.entries(raw).flatMap(([id, at]) => Number.isFinite(Number(at)) ? [[id, Number(at)]] : []));
  } catch {
    return {};
  }
}

function alreadyDelivered(id: string, now: number): boolean {
  const delivered = readDelivered();
  return now - Number(delivered[id] || 0) < 7 * 86_400_000;
}

function markDelivered(id: string, now: number): void {
  try {
    const fresh = Object.entries(readDelivered())
      .filter(([, at]) => now - Number(at) < 7 * 86_400_000)
      .sort((a, b) => Number(b[1]) - Number(a[1]))
      .slice(0, 79);
    localStorage.setItem(REMINDER_DELIVERED_KEY, JSON.stringify(Object.fromEntries([[id, now], ...fresh])));
  } catch { /* 去重账写不进时不影响本次提醒 */ }
}

async function deliver(payload: ReminderFeedbackPayload, settings: ReminderFeedbackSettings, dedupe: boolean): Promise<boolean> {
  const now = Date.now();
  if (!settings.enabled || (!settings.sound && !settings.vibration && !settings.light && !settings.systemNotification)) return false;
  if (dedupe && alreadyDelivered(payload.id, now)) return false;
  let delivered = false;
  const work: Array<Promise<boolean>> = [];
  if (settings.sound) work.push(playTone());
  if (settings.vibration) delivered = vibrateReminder(payload.kind) || delivered;
  if (settings.light) delivered = emitLight(payload) || delivered;
  if (settings.systemNotification) work.push(showSystemNotification(payload, settings.sound));
  const results = await Promise.allSettled(work);
  delivered = results.some((result) => result.status === 'fulfilled' && result.value) || delivered;
  // 失败不冒领：只有至少一种真实通道成功后才写7天送达账；Web Locks 内跨标签页原子去重。
  if (dedupe && delivered) markDelivered(payload.id, now);
  return delivered;
}

export async function dispatchReminderFeedback(payload: ReminderFeedbackPayload): Promise<boolean> {
  const settings = readReminderFeedbackSettings();
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: { request: <T>(name: string, callback: () => Promise<T>) => Promise<T> } }).locks : undefined;
  if (locks?.request) return locks.request(`pgy-reminder:${payload.id}`, () => deliver(payload, settings, true));
  return deliver(payload, settings, true);
}

export async function previewReminderFeedback(settings = readReminderFeedbackSettings()): Promise<boolean> {
  return deliver({ id: `preview:${Date.now()}`, title: '提醒试播', body: '声音、震动和页面亮光会按当前开关反馈', kind: 'preview', page: 'todo' }, { ...settings, enabled: true }, false);
}
