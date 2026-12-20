import { useEffect, useState } from 'react';
import { BellRing, Lightbulb, Smartphone, Vibrate, Volume2 } from 'lucide-react';
import {
  REMINDER_LIGHT_EVENT,
  REMINDER_SETTINGS_EVENT,
  REMINDER_SNOOZE_KEY,
  assistantReminderCandidates,
  dispatchReminderFeedback,
  dueReminderSnoozes,
  notificationPermission,
  pomodoroReminderCandidate,
  primeReminderAudio,
  previewReminderFeedback,
  readReminderFeedbackSettings,
  removeReminderSnooze,
  requestReminderNotificationPermission,
  saveReminderFeedbackSettings,
  scheduleReminderSnooze,
  softHaptic,
  type ReminderFeedbackPayload,
  type ReminderFeedbackSettings,
  type AssistantReminderTask,
} from '../utils/reminderFeedback';

interface AssistantState { tasks?: AssistantReminderTask[] }
const POMODORO_SESSION_KEY = 'pgy-pomodoro-session-v1';

function pomodoroPayload(): ReminderFeedbackPayload | null {
  try { return pomodoroReminderCandidate(JSON.parse(localStorage.getItem(POMODORO_SESSION_KEY) || 'null')); }
  catch { return null; }
}

async function pollAssistantReminders(): Promise<void> {
  const settings = readReminderFeedbackSettings();
  if (!settings.enabled || (!settings.sound && !settings.vibration && !settings.light && !settings.systemNotification)) return;
  try {
    const response = await fetch('/api/assistant/state', { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return;
    const state = await response.json() as AssistantState;
    const tasks = Array.isArray(state.tasks) ? state.tasks : [];
    for (const payload of assistantReminderCandidates(tasks, Date.now(), settings.earlyReminder, settings.overdueReminder)) {
      await dispatchReminderFeedback(payload);
    }
  } catch { /* 离线或后台冻结时，恢复可见后再补最近2小时；Bark仍是彻底关App时的兜底 */ }
}

async function pollSnoozedReminders(): Promise<void> {
  for (const snooze of dueReminderSnoozes()) {
    if (await dispatchReminderFeedback(snooze.payload)) removeReminderSnooze(snooze.id);
  }
}

/** 全局提醒宿主：页面切走后番茄仍能反馈；督促台在 PWA 活着时每30秒对时。 */
export function ReminderFeedbackHost() {
  const [light, setLight] = useState<ReminderFeedbackPayload | null>(null);
  const [flashOpacity, setFlashOpacity] = useState(0);

  useEffect(() => {
    let lightTimer: ReturnType<typeof setTimeout> | null = null;
    let flashTimers: Array<ReturnType<typeof setTimeout>> = [];
    const clearFlashTimers = () => {
      flashTimers.forEach((timer) => clearTimeout(timer));
      flashTimers = [];
    };
    const onLight = (event: Event) => {
      const payload = (event as CustomEvent<ReminderFeedbackPayload>).detail;
      if (!payload) return;
      setLight(payload);
      if (lightTimer) clearTimeout(lightTimer);
      clearFlashTimers();
      const reducedMotion = document.documentElement.classList.contains('motion-off')
        || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      setFlashOpacity(reducedMotion ? 0.46 : 0.68);
      flashTimers = reducedMotion
        ? [setTimeout(() => setFlashOpacity(0), 720)]
        : [
          setTimeout(() => setFlashOpacity(0.12), 180),
          setTimeout(() => setFlashOpacity(0.56), 390),
          setTimeout(() => setFlashOpacity(0), 700),
        ];
      lightTimer = setTimeout(() => setLight(null), 5200);
    };
    window.addEventListener(REMINDER_LIGHT_EVENT, onLight);
    return () => {
      window.removeEventListener(REMINDER_LIGHT_EVENT, onLight);
      if (lightTimer) clearTimeout(lightTimer);
      clearFlashTimers();
    };
  }, []);

  useEffect(() => {
    // 已在设置中开过声音的 PWA，重启后用下一次真实交互恢复音频许可。
    const unlock = () => {
      const settings = readReminderFeedbackSettings();
      if (settings.enabled && settings.sound) void primeReminderAudio();
    };
    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    window.addEventListener('touchend', unlock, { capture: true, passive: true });
    window.addEventListener('keydown', unlock, true);
    return () => {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('touchend', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    };
  }, []);

  useEffect(() => {
    const deliverLocalReminders = () => {
      const payload = pomodoroPayload();
      if (payload) void dispatchReminderFeedback(payload);
      void pollSnoozedReminders();
    };
    deliverLocalReminders();
    const timer = window.setInterval(deliverLocalReminders, 5_000);
    const onStorage = (event: StorageEvent) => {
      if (event.key === POMODORO_SESSION_KEY || event.key === REMINDER_SNOOZE_KEY) deliverLocalReminders();
    };
    const onVisible = () => { if (document.visibilityState === 'visible') deliverLocalReminders(); };
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', deliverLocalReminders);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', deliverLocalReminders);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  useEffect(() => {
    let timer = 0;
    // 后台仍让浏览器在允许的情况下轮询；系统节流后会在重新可见时立刻补查。
    const poll = () => { void pollAssistantReminders(); };
    const reschedule = () => {
      window.clearInterval(timer);
      poll();
      timer = window.setInterval(poll, 30_000);
    };
    const onVisible = () => { if (document.visibilityState === 'visible') poll(); };
    reschedule();
    window.addEventListener(REMINDER_SETTINGS_EVENT, reschedule);
    window.addEventListener('focus', poll);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(REMINDER_SETTINGS_EVENT, reschedule);
      window.removeEventListener('focus', poll);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  if (!light) return null;
  const dismiss = () => {
    setFlashOpacity(0);
    setLight(null);
  };
  const snooze = () => {
    const saved = scheduleReminderSnooze(light, 10);
    setFlashOpacity(0);
    softHaptic(12);
    setLight({
      id: saved ? `saved:${saved.id}` : `failed:${Date.now()}`,
      title: saved ? '好，10 分钟后再提醒你' : '稍后提醒没有保存成功',
      body: saved ? '页面保持打开，或回来时会自动补提醒' : '请检查浏览器是否允许本地存储',
      kind: 'preview',
      page: light.page,
    });
  };
  return (
    <>
      <div
        data-reminder-page-light="true"
        className="pointer-events-none fixed inset-0 z-[9997]"
        aria-hidden="true"
        style={{
          background: 'radial-gradient(circle at 50% 18%, rgba(255,255,255,0.98) 0%, rgba(255,230,160,0.82) 34%, rgba(255,179,92,0.44) 68%, rgba(255,153,76,0.18) 100%)',
          opacity: flashOpacity,
          transition: 'opacity 160ms linear',
          willChange: 'opacity',
        }}
      />
      <div className="pointer-events-none fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[9998] flex justify-center" role="status" aria-live="assertive">
        <div className="pointer-events-auto relative w-full max-w-sm overflow-hidden rounded-[22px] border border-white/75 bg-cream/96 px-4 py-3.5 shadow-[0_14px_70px_rgba(255,166,72,0.52)] backdrop-blur-xl dark:border-accent/35 dark:bg-[#211b16]/96">
          <span className="absolute inset-0 bg-gradient-to-r from-gold/20 via-white/40 to-peach/20 dark:via-accent/12" aria-hidden="true" />
          <div className="relative flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold/18 text-gold"><BellRing size={17} /></span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-brown dark:text-cream">{light.title}</div>
              {light.body && <div className="mt-0.5 line-clamp-2 text-[10.5px] leading-4 text-brown-light/65">{light.body}</div>}
              <div className="mt-2 flex items-center gap-2">
                {light.kind !== 'preview' && (
                  <button type="button" onClick={snooze} className="rounded-full bg-accent px-3 py-1 text-[9.5px] text-white shadow-sm">稍后 10 分钟</button>
                )}
                <button type="button" onClick={dismiss} className="rounded-full border border-brown-light/15 px-3 py-1 text-[9.5px] text-brown-light/65">知道了</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function ChannelToggle({
  active,
  label,
  hint,
  icon: Icon,
  onClick,
}: {
  active: boolean;
  label: string;
  hint: string;
  icon: typeof BellRing;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={`flex min-h-12 items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors ${active ? 'border-accent/30 bg-accent/8 text-accent' : 'border-brown-light/10 bg-white/25 text-brown-light/45 dark:bg-white/[0.025]'}`}>
      <Icon size={14} className="shrink-0" />
      <span className="min-w-0"><span className="block text-[10.5px] font-medium">{label}</span><span className="block truncate text-[8.5px] opacity-65">{hint}</span></span>
    </button>
  );
}

type ReminderPresetId = 'study' | 'daily' | 'strong' | 'paused';
const REMINDER_PRESETS: Array<{
  id: ReminderPresetId;
  label: string;
  patch: Partial<ReminderFeedbackSettings>;
}> = [
  { id: 'study', label: '自习室', patch: { enabled: true, sound: false, vibration: false, light: true, systemNotification: true } },
  { id: 'daily', label: '日常', patch: { enabled: true, sound: false, vibration: true, light: true, systemNotification: true } },
  { id: 'strong', label: '强提醒', patch: { enabled: true, sound: true, vibration: true, light: true, systemNotification: true } },
  { id: 'paused', label: '暂停', patch: { enabled: false } },
];

function presetMatches(settings: ReminderFeedbackSettings, preset: typeof REMINDER_PRESETS[number]): boolean {
  return Object.entries(preset.patch).every(([key, value]) => settings[key as keyof ReminderFeedbackSettings] === value);
}

export function ReminderFeedbackSettings({ compact = false }: { compact?: boolean }) {
  const [settings, setSettings] = useState<ReminderFeedbackSettings>(() => readReminderFeedbackSettings());
  const [permission, setPermission] = useState(() => notificationPermission());
  const [message, setMessage] = useState('');

  useEffect(() => {
    const onSettings = (event: Event) => setSettings((event as CustomEvent<ReminderFeedbackSettings>).detail || readReminderFeedbackSettings());
    window.addEventListener(REMINDER_SETTINGS_EVENT, onSettings);
    return () => window.removeEventListener(REMINDER_SETTINGS_EVENT, onSettings);
  }, []);

  const change = (patch: Partial<ReminderFeedbackSettings>): ReminderFeedbackSettings => {
    const next = saveReminderFeedbackSettings(patch);
    setSettings(next);
    return next;
  };
  const announce = (text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage(''), 3600);
  };
  const toggleMaster = async () => {
    const next = change({ enabled: !settings.enabled });
    if (next.enabled && next.sound && !await primeReminderAudio()) announce('提醒已打开，但声音还没被浏览器放行；请点一次“试一下”');
  };
  const toggleSound = async () => {
    if (settings.sound) {
      change({ sound: false });
      announce('声音已关闭');
      return;
    }
    const next = change({ sound: true });
    const ready = await primeReminderAudio();
    const played = ready && await previewReminderFeedback({ ...next, vibration: false, light: false, systemNotification: false });
    announce(played ? '声音已打开并试播' : '声音已打开，但浏览器还没放行；请再点一次“试一下”');
  };
  const toggleNotification = async () => {
    if (settings.systemNotification) { change({ systemNotification: false }); return; }
    const nextPermission = await requestReminderNotificationPermission();
    setPermission(nextPermission);
    if (nextPermission === 'granted') change({ systemNotification: true });
    else announce(nextPermission === 'unsupported' ? '这个浏览器不支持系统通知' : '系统通知没有获准，可继续用页面亮光、震动或声音');
  };
  const applyPreset = async (preset: typeof REMINDER_PRESETS[number]) => {
    if (preset.id === 'paused') {
      change(preset.patch);
      announce('提醒已暂停，原来的单项设置仍保留');
      return;
    }
    const patch = { ...preset.patch };
    const notes: string[] = [];
    if (patch.systemNotification && permission !== 'granted') {
      const nextPermission = await requestReminderNotificationPermission();
      setPermission(nextPermission);
      patch.systemNotification = nextPermission === 'granted';
      if (!patch.systemNotification) notes.push('系统通知未获授权');
    }
    const next = change(patch);
    if (next.sound && !await primeReminderAudio()) notes.push('声音待再次点击解锁');
    announce(`已切到${preset.label}${notes.length ? `；${notes.join('，')}` : ''}`);
  };
  const preview = async () => {
    let soundPlayed = false;
    if (settings.sound) {
      const ready = await primeReminderAudio();
      soundPlayed = ready && await previewReminderFeedback({ ...settings, vibration: false, light: false, systemNotification: false });
    }
    const hasOther = settings.vibration || settings.light || settings.systemNotification;
    const otherDelivered = hasOther
      ? await previewReminderFeedback({ ...settings, sound: false })
      : false;
    if (settings.sound && !soundPlayed) announce(otherDelivered ? '声音没被浏览器放行，其他方式已试播' : '声音没被浏览器放行，请再点一次“试一下”');
    else if (soundPlayed || otherDelivered) announce(soundPlayed && !hasOther ? '声音已播放' : '已按当前开关试播');
    else announce('先打开至少一种提醒方式');
  };

  return (
    <section className={`space-y-2.5 rounded-2xl border border-brown-light/10 bg-white/28 dark:bg-white/[0.025] ${compact ? 'p-3' : 'p-3.5'}`} aria-label="提醒方式设置">
      <div className="flex items-center gap-2.5">
        <BellRing size={15} className="shrink-0 text-accent" />
        <div className="min-w-0 flex-1"><div className="text-[11.5px] text-brown dark:text-cream">提醒方式</div><div className="truncate text-[9px] text-brown-light/45">声音默认关闭，适合自习室；各项可单独开关</div></div>
        <button type="button" onClick={() => void toggleMaster()}
          className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${settings.enabled ? 'bg-accent' : 'bg-brown-light/25'}`} aria-label={settings.enabled ? '关闭全部提醒' : '打开全部提醒'}>
          <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${settings.enabled ? 'left-[18px]' : 'left-0.5'}`} />
        </button>
      </div>
      <div className="grid grid-cols-4 gap-1" aria-label="提醒场景">
        {REMINDER_PRESETS.map((preset) => {
          const active = presetMatches(settings, preset);
          return (
            <button key={preset.id} type="button" onClick={() => void applyPreset(preset)} aria-pressed={active}
              className={`rounded-full border px-1.5 py-1.5 text-[9px] transition-colors ${active ? 'border-accent/35 bg-accent/10 text-accent' : 'border-brown-light/10 text-brown-light/48'}`}>
              {preset.label}
            </button>
          );
        })}
      </div>
      <div className={`grid grid-cols-2 gap-1.5 ${settings.enabled ? '' : 'pointer-events-none opacity-45'}`}>
        <ChannelToggle active={settings.sound} label="声音" hint="点击会试听" icon={Volume2} onClick={() => void toggleSound()} />
        <ChannelToggle active={settings.vibration} label="震动" hint="设备支持时" icon={Vibrate} onClick={() => { const next = change({ vibration: !settings.vibration }); if (next.vibration) void previewReminderFeedback({ ...next, sound: false, light: false, systemNotification: false }); }} />
        <ChannelToggle active={settings.light} label="页面亮光" hint="可见时闪一下" icon={Lightbulb} onClick={() => { const next = change({ light: !settings.light }); if (next.light) void previewReminderFeedback({ ...next, sound: false, vibration: false, systemNotification: false }); }} />
        <ChannelToggle active={settings.systemNotification} label="系统通知" hint={permission === 'granted' ? '已获系统许可' : '首次需授权'} icon={Smartphone} onClick={() => void toggleNotification()} />
      </div>
      <div className="flex items-start justify-between gap-3 border-t border-brown-light/8 pt-2">
        <div className="space-y-1">
          <button type="button" onClick={() => change({ earlyReminder: !settings.earlyReminder })} className="block text-left text-[9.5px] text-brown-light/55">
            <span className={settings.earlyReminder ? 'text-accent' : ''}>{settings.earlyReminder ? '✓ ' : ''}提前一小时提醒</span>
          </button>
          <button type="button" onClick={() => change({ overdueReminder: !settings.overdueReminder })} className="block text-left text-[9.5px] text-brown-light/55">
            <span className={settings.overdueReminder ? 'text-accent' : ''}>{settings.overdueReminder ? '✓ ' : ''}逾期 10/30 分钟轻提醒</span>
          </button>
        </div>
        <button type="button" onClick={() => void preview()} className="shrink-0 rounded-full border border-accent/25 px-2.5 py-1 text-[9.5px] text-accent">试一下</button>
      </div>
      {message && <p className="text-[9px] leading-4 text-brown-light/55">{message}</p>}
      {!compact && <p className="text-[9px] leading-4 text-brown-light/38">这些开关控制 PWA 内反馈；彻底关掉 App 后，已配置的 Bark 仍按自己的设置负责后台到点提醒。iPhone 暂不支持网页震动时会自动跳过，不影响其他方式。</p>}
    </section>
  );
}
