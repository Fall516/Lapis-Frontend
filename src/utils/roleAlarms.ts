import { getAppAccessKey } from './appKey';

export interface RoleAlarm {
  id: string; aiId: string; title: string; localAt: string; timezone: string; weekdays: number[];
  sound: string; snoozeMinutes: number; nextAt: number; state: string;
}
export interface AlarmOccurrence { id: string; alarmId: string; aiId: string; deviceId: string; title: string; sound: string; dueAt: number; state: string; shownAt?: number; snoozedId?: string }
export interface AlarmStatus {
  policies: { aiId: string; enabled: boolean; revision: number; timezone: string; deviceId: string }[];
  alarms: RoleAlarm[]; occurrences: AlarmOccurrence[];
  failures?: { aiId: string; sourceId: string; message: string; at: number }[];
  barkConfigured?: boolean;
}
export interface AlarmTestRingResult {
  barkConfigured: boolean;
  barkDelivered: boolean;
  barkOutcome: 'accepted' | 'failed' | 'unknown' | 'unconfigured';
  webAttempted: number;
  webDelivered: number;
}
export async function alarmJson<T>(path = '', body?: unknown): Promise<T> {
  const response = await fetch(`/api/role-alarms${path}`, {
    method: body === undefined ? 'GET' : 'POST', cache: 'no-store', signal: AbortSignal.timeout(10_000),
    headers: { 'Content-Type': 'application/json', 'x-app-key': getAppAccessKey() },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error || '闹钟服务暂不可用');
  return data as T;
}
export async function roleAlarmCapabilityLine(aiId: string, userText: string, recentUserTexts: string[] = []): Promise<string> {
  // No stable-system change, no request and no extra model input on unrelated turns.
  const intent = /(?:闹钟|提醒我|叫醒我|叫我起|定时提醒|(?:明早|明天|今晚|点|分钟|小时).{0,12}(?:叫我|喊我|提醒)|(?:叫我|喊我).{0,12}(?:点|分钟|小时)|alarm|wake me|remind me)/i;
  const followup = recentUserTexts.slice(-4).some(t => intent.test(t)) && /\d|[一二三四五六七八九十两半]+点|明[早天晚]|后天|每天|工作日|周[一二三四五六日天]|铃声|稍后|轻柔|清铃|明亮/.test(userText);
  if (!intent.test(userText) && !followup) return '';
  try {
    const result = await alarmJson<{ line: string }>(`/context?aiId=${encodeURIComponent(aiId)}`);
    return result.line || '【角色闹钟未开启】可在通知流→角色闹钟授权；当前不能替用户保存闹钟，不要声称已创建。';
  } catch { return '【角色闹钟不可用】本轮未取得当前权限，不要使用历史票据或声称已创建。'; }
}
export function manualAlarmSource(aiId: string, input: unknown): string {
  const key = `pgy-role-alarm-manual:${aiId}`;
  const body = JSON.stringify(input);
  try {
    const raw = localStorage.getItem(key);
    const previous = raw ? JSON.parse(raw) : null;
    if (previous?.body === body && typeof previous?.sourceId === 'string') return previous.sourceId;
    const sourceId = `manual:${crypto.randomUUID()}`;
    localStorage.setItem(key, JSON.stringify({ sourceId, body }));
    return sourceId;
  } catch { throw new Error('本设备未能保存提醒请求，请检查浏览器存储后再试；没有发送'); }
}
export function confirmManualAlarm(aiId: string, sourceId: string) {
  try {
    const key = `pgy-role-alarm-manual:${aiId}`;
    if (JSON.parse(localStorage.getItem(key) || 'null')?.sourceId === sourceId) localStorage.removeItem(key);
  } catch { /* Keeping the old id is conservative: a future retry will find the same saved alarm. */ }
}
export function rememberAlarmPolicy(status: AlarmStatus) {
  try { localStorage.setItem('pgy-role-alarm-enabled', status.policies.some(p => p.enabled) ? '1' : '0'); } catch { /* non-authoritative hint only */ }
  window.dispatchEvent(new Event('pgy-role-alarm-policy'));
}
export interface AlarmPlayOptions {
  loop?: boolean;
  maxMs?: number;
  onBlocked?: () => void;
}

type NormalizedAlarmSound = 'bell' | 'soft' | 'bright';
function normalizeAlarmSound(sound?: string): NormalizedAlarmSound {
  return sound === 'soft' || sound === 'bright' ? sound : 'bell';
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    let binary = '';
    const chunk = 8192;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + chunk)));
    }
    return btoa(binary);
  }
  const Buf = (globalThis as any).Buffer;
  if (Buf) return Buf.from(bytes).toString('base64');
  throw new Error('base64 encoder unavailable');
}

function writeAscii(bytes: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) bytes[offset + i] = text.charCodeAt(i);
}

let silentWavUri: string | null = null;
/** 0.1s 8kHz 8bit mono silent WAV for synchronous iOS PWA audio element unlock (zero network). */
export function silentAlarmWavDataUri(): string {
  if (silentWavUri) return silentWavUri;
  const sampleRate = 8000;
  const samples = 800;
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  writeAscii(bytes, 0, 'RIFF'); view.setUint32(4, 36 + samples, true); writeAscii(bytes, 8, 'WAVE');
  writeAscii(bytes, 12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true);
  writeAscii(bytes, 36, 'data'); view.setUint32(40, samples, true);
  bytes.fill(128, 44);
  silentWavUri = `data:audio/wav;base64,${bytesToBase64(bytes)}`;
  return silentWavUri;
}

const ALARM_MELODIES: Record<NormalizedAlarmSound, { durationSec: number; gain: number; notes: Array<{ start: number; dur: number; freq: number }> }> = {
  bell: {
    durationSec: 2.4,
    gain: 0.72,
    notes: [
      { start: 0.0, dur: 0.42, freq: 523.25 },
      { start: 0.24, dur: 0.42, freq: 659.25 },
      { start: 0.48, dur: 0.46, freq: 783.99 },
      { start: 0.72, dur: 0.62, freq: 1046.5 },
      { start: 1.32, dur: 0.38, freq: 659.25 },
      { start: 1.56, dur: 0.38, freq: 783.99 },
      { start: 1.80, dur: 0.56, freq: 1046.5 },
    ],
  },
  soft: {
    durationSec: 2.4,
    gain: 0.60,
    notes: [
      { start: 0.0, dur: 0.52, freq: 440.0 },
      { start: 0.34, dur: 0.52, freq: 554.37 },
      { start: 0.68, dur: 0.56, freq: 659.25 },
      { start: 1.04, dur: 0.72, freq: 880.0 },
      { start: 1.62, dur: 0.68, freq: 659.25 },
    ],
  },
  bright: {
    durationSec: 2.2,
    gain: 0.78,
    notes: [
      { start: 0.0, dur: 0.28, freq: 783.99 },
      { start: 0.20, dur: 0.28, freq: 987.77 },
      { start: 0.40, dur: 0.32, freq: 1174.66 },
      { start: 0.60, dur: 0.44, freq: 1567.98 },
      { start: 1.12, dur: 0.28, freq: 987.77 },
      { start: 1.32, dur: 0.28, freq: 1174.66 },
      { start: 1.52, dur: 0.56, freq: 1567.98 },
    ],
  },
};

const alarmWavCache = new Map<NormalizedAlarmSound, string>();
/** Self-contained 16kHz 16-bit PCM WAV chime data URI; bypasses iOS hardware mute switch via HTMLAudioElement. */
export function buildAlarmWavDataUri(sound = 'bell'): string {
  const tone = normalizeAlarmSound(sound);
  const cached = alarmWavCache.get(tone);
  if (cached) return cached;
  const spec = ALARM_MELODIES[tone];
  const sampleRate = 16000;
  const samples = Math.floor(sampleRate * spec.durationSec);
  const dataBytes = samples * 2;
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  writeAscii(bytes, 0, 'RIFF'); view.setUint32(4, 36 + dataBytes, true); writeAscii(bytes, 8, 'WAVE');
  writeAscii(bytes, 12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  writeAscii(bytes, 36, 'data'); view.setUint32(40, dataBytes, true);
  const mix = new Float32Array(samples);
  for (const n of spec.notes) {
    const startIdx = Math.max(0, Math.floor(n.start * sampleRate));
    const endIdx = Math.min(samples, Math.floor((n.start + n.dur) * sampleRate));
    const attack = Math.max(1, Math.floor(0.012 * sampleRate));
    for (let i = startIdx; i < endIdx; i += 1) {
      const local = i - startIdx;
      const t = local / sampleRate;
      const env = (local < attack ? local / attack : 1) * Math.exp(-t * (tone === 'soft' ? 4.2 : 5.4));
      const w = 2 * Math.PI * n.freq * t;
      const wave = Math.sin(w) * 0.76 + Math.sin(w * 2) * 0.18 + Math.sin(w * 3) * 0.06;
      mix[i] += wave * env * spec.gain;
    }
  }
  for (let i = 0; i < samples; i += 1) {
    const clamped = Math.max(-0.96, Math.min(0.96, mix[i]));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }
  const uri = `data:audio/wav;base64,${bytesToBase64(bytes)}`;
  alarmWavCache.set(tone, uri);
  return uri;
}

const UNLOCK_EVENTS = ['touchend', 'pointerup', 'click', 'keydown'] as const;
let alarmPlayer: HTMLAudioElement | null = null;
let audio: AudioContext | null = null;
let audioUnlocked = false;
let audioRinging = false;
let stopTimer: ReturnType<typeof setTimeout> | null = null;
let loopInterval: ReturnType<typeof setInterval> | null = null;
let activeOscillators: OscillatorNode[] = [];
let playToken = 0;
let armRefCount = 0;
let gestureArmed = false;
let visibilityListener: (() => void) | null = null;
let frameObserver: MutationObserver | null = null;
const boundTargets = new Set<EventTarget>();
const boundIframes = new Set<HTMLIFrameElement>();

function ensureAlarmPlayer(): HTMLAudioElement | null {
  const AudioCtor = (globalThis as any).Audio ?? (typeof window !== 'undefined' ? (window as any).Audio : undefined);
  if (typeof AudioCtor !== 'function') return null;
  if (!alarmPlayer) {
    const created: HTMLAudioElement = new AudioCtor();
    try { (created as any).playsInline = true; } catch { /* ignore */ }
    try { created.preload = 'auto'; } catch { /* ignore */ }
    alarmPlayer = created;
  }
  return alarmPlayer;
}

function detachGestureListeners(): void {
  gestureArmed = false;
  for (const target of boundTargets) {
    for (const ev of UNLOCK_EVENTS) {
      try { target.removeEventListener(ev, onUnlockGesture, true); } catch { /* ignore */ }
    }
  }
  boundTargets.clear();
  for (const frame of boundIframes) {
    try { frame.removeEventListener('load', onIframeLoad); } catch { /* ignore */ }
  }
  boundIframes.clear();
  if (frameObserver) {
    try { frameObserver.disconnect(); } catch { /* ignore */ }
    frameObserver = null;
  }
}

function bindGestureTarget(target: EventTarget | null | undefined, force = false): void {
  if (!target || (!force && boundTargets.has(target)) || typeof target.addEventListener !== 'function') return;
  boundTargets.add(target);
  for (const ev of UNLOCK_EVENTS) {
    try {
      const opts = ev === 'keydown' ? true : { capture: true, passive: true };
      target.addEventListener(ev, onUnlockGesture, opts);
    } catch { /* ignore */ }
  }
}

function onIframeLoad(event: Event): void {
  if (!gestureArmed || audioUnlocked) return;
  const frame = event.currentTarget as HTMLIFrameElement | null;
  try {
    // WindowProxy identity stays === across navigations even though inner-window listeners are wiped.
    if (frame?.contentWindow && frame.contentWindow !== window) bindGestureTarget(frame.contentWindow, true);
  } catch { /* cross-origin iframe */ }
}

function scanSameOriginIframes(): void {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
  try {
    const frames = document.querySelectorAll('iframe');
    for (let i = 0; i < frames.length; i += 1) {
      const frame = frames[i];
      if (!boundIframes.has(frame)) {
        boundIframes.add(frame);
        try { frame.addEventListener('load', onIframeLoad); } catch { /* ignore */ }
      }
      try {
        if (frame.contentWindow && frame.contentWindow !== window) bindGestureTarget(frame.contentWindow);
      } catch { /* cross-origin iframe */ }
    }
  } catch { /* ignore */ }
}

function attachGestureListeners(): void {
  if (gestureArmed || audioUnlocked || typeof window === 'undefined') return;
  gestureArmed = true;
  bindGestureTarget(window);
  scanSameOriginIframes();
  if (!frameObserver && typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.body) {
    try {
      frameObserver = new MutationObserver(() => {
        if (!gestureArmed || audioUnlocked) return;
        scanSameOriginIframes();
      });
      frameObserver.observe(document.body, { childList: true, subtree: true });
    } catch { frameObserver = null; }
  }
}

function onUnlockGesture(): void {
  if (audioUnlocked || audioRinging) {
    if (audioUnlocked) detachGestureListeners();
    return;
  }
  const el = ensureAlarmPlayer();
  try {
    const Ctx = typeof window !== 'undefined' ? ((window as any).AudioContext || (window as any).webkitAudioContext) : undefined;
    if (typeof Ctx === 'function') {
      if (!audio || audio.state === 'closed') audio = new Ctx();
      if (audio && (audio.state === 'suspended' || (audio.state as string) === 'interrupted')) {
        void Promise.resolve(audio.resume?.()).catch(() => {});
      }
    }
  } catch { /* ignore fallback context errors */ }
  if (!el) {
    if (audio?.state === 'running') {
      audioUnlocked = true;
      detachGestureListeners();
    }
    return;
  }
  try {
    el.loop = false;
    el.src = silentAlarmWavDataUri();
    const attempt = el.play();
    if (attempt && typeof (attempt as Promise<void>).then === 'function') {
      (attempt as Promise<void>).then(() => {
        audioUnlocked = true;
        detachGestureListeners();
      }).catch(() => { /* Keep armed for the next valid user activation gesture. */ });
    } else {
      audioUnlocked = true;
      detachGestureListeners();
    }
  } catch { /* Keep armed for the next gesture. */ }
}

/**
 * Arms passive first-gesture audio unlock on both the top window and any same-origin shell iframes
 * so subsequent async alarm popups can ring immediately on iOS Safari / PWA.
 */
export function armAlarmAudioUnlock(): () => void {
  armRefCount += 1;
  if (!audioUnlocked) attachGestureListeners();
  if (!visibilityListener && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    visibilityListener = () => {
      if (document.visibilityState === 'visible' && armRefCount > 0 && !audioRinging) {
        audioUnlocked = false;
        attachGestureListeners();
      }
    };
    try { document.addEventListener('visibilitychange', visibilityListener); } catch { /* ignore */ }
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    armRefCount = Math.max(0, armRefCount - 1);
    if (armRefCount === 0) {
      detachGestureListeners();
      if (visibilityListener && typeof document !== 'undefined') {
        try { document.removeEventListener('visibilitychange', visibilityListener); } catch { /* ignore */ }
        visibilityListener = null;
      }
    }
  };
}

function stopWebAudioOscillators(): void {
  if (loopInterval != null) { clearInterval(loopInterval); loopInterval = null; }
  for (const osc of activeOscillators) {
    try { osc.stop(); } catch { /* ignore */ }
    try { osc.disconnect(); } catch { /* ignore */ }
  }
  activeOscillators = [];
}

/** Immediately silences any active alarm ringtone loop or audition chime. */
export function stopAlarmSound(): void {
  playToken += 1;
  audioRinging = false;
  if (stopTimer != null) { clearTimeout(stopTimer); stopTimer = null; }
  stopWebAudioOscillators();
  if (alarmPlayer) {
    try {
      alarmPlayer.onended = null;
      alarmPlayer.loop = false;
      alarmPlayer.pause();
      alarmPlayer.currentTime = 0;
    } catch { /* ignore */ }
  }
}

function scheduleWebAudioBurst(ctx: AudioContext, tone: NormalizedAlarmSound): void {
  const at = ctx.currentTime;
  const base = tone === 'soft' ? 440 : tone === 'bright' ? 1046 : 784;
  for (let i = 0; i < 3; i += 1) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = base * (i % 2 ? 1.25 : 1);
    g.gain.setValueAtTime(0.001, at + i * 0.45);
    g.gain.exponentialRampToValueAtTime(0.28, at + i * 0.45 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, at + i * 0.45 + 0.4);
    o.connect(g);
    g.connect(ctx.destination);
    o.start(at + i * 0.45);
    o.stop(at + i * 0.45 + 0.42);
    activeOscillators.push(o);
  }
}

function playWebAudioFallback(tone: NormalizedAlarmSound, loop: boolean, maxMs: number, token: number): boolean {
  try {
    const Ctx = typeof window !== 'undefined' ? ((window as any).AudioContext || (window as any).webkitAudioContext) : undefined;
    if (typeof Ctx !== 'function') return false;
    if (!audio || audio.state === 'closed') audio = new Ctx();
    if (!audio) return false;
    if (audio.state !== 'running') {
      void Promise.resolve(audio.resume?.()).catch(() => {});
    }
    if (audio.state !== 'running') return false;
    audioRinging = true;
    scheduleWebAudioBurst(audio, tone);
    if (loop) {
      loopInterval = setInterval(() => {
        if (playToken !== token || !audio || audio.state !== 'running') { stopWebAudioOscillators(); return; }
        activeOscillators = [];
        scheduleWebAudioBurst(audio, tone);
      }, 2200);
      stopTimer = setTimeout(() => { if (playToken === token) stopAlarmSound(); }, maxMs);
    } else {
      stopTimer = setTimeout(() => { if (playToken === token) { audioRinging = false; activeOscillators = []; } }, 1600);
    }
    return true;
  } catch {
    return false;
  }
}

export function playAlarmSound(sound = 'bell', options: AlarmPlayOptions = {}): boolean {
  const tone = normalizeAlarmSound(sound);
  const loop = options.loop === true;
  const maxMs = Math.max(2_500, Math.min(300_000, Number(options.maxMs) || 90_000));
  stopAlarmSound();
  const token = playToken;
  const el = ensureAlarmPlayer();
  if (el) {
    try {
      audioRinging = true;
      el.loop = loop;
      try { el.volume = 1; } catch { /* ignore read-only volume on iOS */ }
      el.src = buildAlarmWavDataUri(tone);
      try { el.currentTime = 0; } catch { /* ignore */ }
      if (loop) {
        stopTimer = setTimeout(() => { if (playToken === token) stopAlarmSound(); }, maxMs);
      } else {
        el.onended = () => { if (playToken === token) audioRinging = false; };
        stopTimer = setTimeout(() => { if (playToken === token) audioRinging = false; }, 4_000);
      }
      const attempt = el.play();
      if (attempt && typeof (attempt as Promise<void>).then === 'function') {
        (attempt as Promise<void>).then(() => {
          if (playToken === token) {
            audioUnlocked = true;
            detachGestureListeners();
          }
        }).catch(() => {
          if (playToken !== token) return;
          audioRinging = false;
          if (stopTimer != null) { clearTimeout(stopTimer); stopTimer = null; }
          if (!playWebAudioFallback(tone, loop, maxMs, token)) {
            audioUnlocked = false;
            if (armRefCount > 0) attachGestureListeners();
            options.onBlocked?.();
          }
        });
      } else {
        audioUnlocked = true;
        detachGestureListeners();
      }
      return true;
    } catch {
      audioRinging = false;
      if (stopTimer != null) { clearTimeout(stopTimer); stopTimer = null; }
    }
  }
  const fallbackOk = playWebAudioFallback(tone, loop, maxMs, token);
  if (!fallbackOk) options.onBlocked?.();
  return fallbackOk;
}

/** Test-only hook to restore clean module audio state between hermetic test cases. */
export function resetAlarmAudioForTests(): void {
  stopAlarmSound();
  armRefCount = 0;
  detachGestureListeners();
  if (visibilityListener && typeof document !== 'undefined') {
    try { document.removeEventListener('visibilitychange', visibilityListener); } catch { /* ignore */ }
    visibilityListener = null;
  }
  alarmPlayer = null;
  audio = null;
  audioUnlocked = false;
}
