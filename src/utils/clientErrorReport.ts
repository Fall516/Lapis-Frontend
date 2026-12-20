// ── 设备端错误回传（七八〇批，三八四批构想复活）──
// 动机：iPhone PWA 上的白屏/JS报错/未捕获Promise拒绝，服务器全程看不见，出事只能盲猜。
// 这里把 window 顶层错误收口：会话内按签名去重＋限频后，只把「错误消息头≤200字＋栈头＋
// 页面名＋前端版本」POST 给 /api/client-error。**绝不带聊天内容/记忆/密钥/URL参数**。
// 走 window.fetch（appKey 包装层会自动带接入密钥，App上锁时也能报）；上报失败静默放弃，
// 上报层自身任何异常都被吞掉——观测层绝不反过来打扰 App。
// 本模块被 main.tsx 早期 import，模块体自装载（appKey.ts 同款惯例）；node 测试环境无 window 自动跳过。

export const CLIENT_ERROR_ENDPOINT = '/api/client-error';
import { measurementDiagnostic, type MeasurementDiagnosticEvent } from './claudeQuotaMeasurementDiagnostics.ts';
import type { ClaudeQuotaMeasurement, MeasurementPayload } from './claudeQuotaMeasurement.ts';
import { createChatRequestDiagnostics, type ChatDiagnosticInput } from './chatRequestDiagnostics.ts';
import { capturePwaStartupDetail } from './pwaStartupEvidence.ts';

export type ClientErrorPayload = {
  k: 'error' | 'rejection' | 'render';
  m: string; // 消息头 ≤200
  s: string; // 栈头 ≤220（生产包=index-xxx.js:行:列，正好定位）
  p: string; // 页面名 ≤60
  v: string; // 前端版本（入口JS文件名）≤80
};

// 环境噪音不上报：
// ①chunk加载失败——main.tsx 的 reloadRecovery 已自愈+提示，报了全是部署换包的正常噪音；
// ②纯网络抖动——手机蜂窝网上 Failed to fetch 之类常年发生，不是代码病，且服务器不可达时也报不出去；
// ③ResizeObserver loop——浏览器已知良性噪音；④AbortError——主动取消不是错。
const IGNORED_PATTERNS = [
  /dynamically imported module|Importing a module script failed|error loading dynamically imported|ChunkLoadError|Loading chunk/i,
  /Failed to fetch|NetworkError|Load failed|network connection was lost|internet connection appears to be offline|fetch failed/i,
  /ResizeObserver loop/i,
  /\bAbortError\b|signal is aborted|The operation was aborted/i,
];

/** 这条错误值得上报吗（纯函数，供测试）。 */
export function shouldReportClientError(message: string): boolean {
  const m = String(message || '').trim();
  if (!m) return false;
  return !IGNORED_PATTERNS.some((re) => re.test(m));
}

function clamp(value: unknown, max: number): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** 组装上报报文（纯函数，供测试）：所有字段硬截断，永不携带额外键。 */
export function buildClientErrorPayload(
  kind: string, message: unknown, stack: unknown, page: unknown, version: unknown,
): ClientErrorPayload {
  return {
    k: kind === 'rejection' ? 'rejection' : kind === 'render' ? 'render' : 'error',
    m: clamp(message, 200),
    s: clamp(stack, 220),
    p: clamp(page, 60),
    v: clamp(version, 80),
  };
}

/**
 * 会话内去重＋限频闸（纯函数工厂，供测试）：
 * 同签名 dedupeMs 内只放行一次；滚动 windowMs 内最多 maxPerWindow 条——错误风暴最多只漏几滴出门。
 */
export function createClientErrorGate(opts?: { dedupeMs?: number; windowMs?: number; maxPerWindow?: number }) {
  const dedupeMs = opts?.dedupeMs ?? 10 * 60000;
  const windowMs = opts?.windowMs ?? 10 * 60000;
  const maxPerWindow = opts?.maxPerWindow ?? 8;
  const seen = new Map<string, number>();
  const sent: number[] = [];
  return {
    admit(sig: string, now = Date.now()): boolean {
      const last = seen.get(sig) || 0;
      if (last && now - last < dedupeMs) return false;
      while (sent.length && now - sent[0] > windowMs) sent.shift();
      if (sent.length >= maxPerWindow) return false;
      seen.set(sig, now);
      sent.push(now);
      if (seen.size > 200) {
        const oldest = seen.keys().next().value;
        if (oldest !== undefined) seen.delete(oldest);
      }
      return true;
    },
  };
}

// 页面名：appStore 就绪后由 main.tsx 注册 getter（避免本模块直接 import 巨型 store 改变启动顺序）；
// 没注册/读失败就退回 pathname+hash。
let pageGetter: (() => string) | null = null;
export function registerClientErrorPageGetter(fn: () => string): void { pageGetter = fn; }
function currentPage(): string {
  try {
    const p = pageGetter?.();
    if (p) return String(p);
  } catch { /* 回退 */ }
  try { return (location.pathname + location.hash) || '/'; } catch { return '?'; }
}

let cachedVersion = '';
function detectAppVersion(): string {
  if (cachedVersion) return cachedVersion;
  try {
    const scripts = document.querySelectorAll('script[src]');
    for (const s of scripts) {
      const m = (s as HTMLScriptElement).src.match(/index-[A-Za-z0-9_-]+\.js/);
      if (m) { cachedVersion = m[0]; return cachedVersion; }
    }
  } catch { /* dev/异常环境 */ }
  cachedVersion = 'dev';
  return cachedVersion;
}

// 三类来源共用同一道闸：window 顶层错误、未捕获拒绝、React 边界捕获的渲染崩溃（七八二批）——
// 同一场故障往往三路齐响，共闸才能真正压住风暴。
const sharedGate = createClientErrorGate();
/** Fixed categories and role identity only; never accept exception text, URL,
 * credential, connection payload, persona or diary/chat content. */
export function reportMaintenanceSyncDiagnostic(roleId: string, phase: string, reason: string): void {
  try {
    if (typeof window === 'undefined' || !/^[a-zA-Z0-9._:-]{1,160}$/.test(roleId)
      || !['read', 'seed', 'refresh', 'change'].includes(phase)
      || !['network', 'http-4xx', 'http-5xx', 'invalid-ack', 'revision-conflict', 'original-mismatch', 'authority-mismatch', 'operation-unconfirmed'].includes(reason)) return;
    const message = `maintenance-sync role=${roleId} phase=${phase} reason=${reason}`;
    if (!sharedGate.admit(message)) return;
    const payload = buildClientErrorPayload('error', message, '', 'maintenance-sync', detectAppVersion());
    void window.fetch(CLIENT_ERROR_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload), keepalive: true }).catch(() => {});
  } catch { /* Observation cannot interfere with the original sync/ACK. */ }
}
/** One automatic refill whose reads stayed unreadable after its single bounded
 * retry, so one return produces one row rather than one per role. Role IDs go
 * only into `s`: the server groups alarms by k|m|p|v and the gate keys on the
 * message, so a different set of roles is never a new alarm kind. */
export function reportMaintenanceRefillDiagnostic(network: number, held: number,
  ids?: { network: readonly string[]; held: readonly string[] }): void {
  try {
    if (typeof window === 'undefined' || ![network, held].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 999)
      || network + held === 0) return;
    const message = `maintenance-sync phase=read reason=refill-unreadable roles=${network + held} network=${network} held=${held}`;
    if (!sharedGate.admit(message)) return;
    let detail = '';
    if (ids) {
      let room = 8;
      const groups = (['network', 'held'] as const).map(kind => {
        const all = Array.isArray(ids[kind]) ? ids[kind] : [];
        const listed = all.filter(id => typeof id === 'string' && /^[a-zA-Z0-9._:-]{1,160}$/.test(id)).slice(0, room);
        room -= listed.length;
        return { kind, total: all.length, listed };
      });
      const text = () => groups.filter(g => g.total).map(g =>
        `${g.kind}=${g.listed.join(',')}${g.total > g.listed.length ? `+${g.total - g.listed.length}` : ''}`).join(' ');
      // Drop whole IDs from the end rather than letting the 220 clamp cut one.
      for (let g = groups.length - 1; g >= 0 && text().length > 220;) {
        if (groups[g].listed.length) groups[g].listed.pop(); else g--;
      }
      detail = text();
    }
    const payload = buildClientErrorPayload('error', message, detail, 'maintenance-sync', detectAppVersion());
    void window.fetch(CLIENT_ERROR_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload), keepalive: true }).catch(() => {});
  } catch { /* Observation cannot interfere with the original sync/ACK. */ }
}
// Failures share the existing 8/10min budget; ordinary successful replies use
// zero budget and only supply bounded in-memory context for a later failure.
const chatRequestDiagnostics = createChatRequestDiagnostics({ send(payload) {
  if (typeof window === 'undefined' || !sharedGate.admit(`${payload.k}|${payload.m}|${payload.p}`)) return;
  return window.fetch(CLIENT_ERROR_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload), keepalive: true }).then(() => {}, () => {});
} });

export function reportChatRequestDiagnostic(input: ChatDiagnosticInput): void {
  try {
    if (typeof window !== 'undefined') chatRequestDiagnostics.failure(input, detectAppVersion());
  } catch { /* Metadata only; no effect on generation/recovery. */ }
}

export function noteChatReplyCommitted(requestId: unknown, cid?: unknown): void {
  try {
    if (typeof window !== 'undefined') chatRequestDiagnostics.committed(requestId, cid);
  } catch { /* Store submission already completed; never interfere. */ }
}
const measurementGate = createClientErrorGate({ dedupeMs: 60_000, windowMs: 10 * 60_000, maxPerWindow: 8 });

/** Manual measurement observations only, on existing state/read events; never polls. */
export function reportQuotaMeasurementDiagnostic(event: MeasurementDiagnosticEvent, value: ClaudeQuotaMeasurement, evidence?: MeasurementPayload): void {
  try {
    if (typeof window === 'undefined') return;
    const note = measurementDiagnostic(event, value, evidence);
    if (!note || !measurementGate.admit(note.m + '|' + note.s)) return;
    const payload = buildClientErrorPayload('error', note.m, note.s, 'quota-measurement', detectAppVersion());
    void window.fetch(CLIENT_ERROR_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload), keepalive: true }).catch(() => {});
  } catch { /* Observation never affects measurement or chat. */ }
}

export type VoiceInputFailureStage = 'permission' | 'recording' | 'transcription';
export type VoiceInputFailureReason = 'denied' | 'unavailable' | 'unsupported' | 'timeout'
  | 'network' | 'http-4xx' | 'http-5xx' | 'invalid-result' | 'empty' | 'too-large' | 'recorder-error' | 'unexpected';

/** 只接收有限分类与数值；原始异常、音频、识别文字和网址永远不进入语音诊断。 */
export function buildVoiceInputFailurePayload(
  stage: unknown, reason: unknown, elapsedMs: unknown, version: unknown,
): ClientErrorPayload | null {
  if (typeof stage !== 'string' || !['permission', 'recording', 'transcription'].includes(stage)) return null;
  if (typeof reason !== 'string' || !['denied', 'unavailable', 'unsupported', 'timeout', 'network',
    'http-4xx', 'http-5xx', 'invalid-result', 'empty', 'too-large', 'recorder-error', 'unexpected'].includes(reason)) return null;
  const elapsed = typeof elapsedMs === 'number' && Number.isFinite(elapsedMs)
    ? Math.round(Math.max(0, Math.min(180_000, elapsedMs)) / 100) * 100 : 0;
  const safeVersion = typeof version === 'string' && /^index-[A-Za-z0-9_-]+\.js$/.test(version) ? version : 'dev';
  return buildClientErrorPayload('error', `voice-input stage=${stage} reason=${reason} elapsedMs=${elapsed}`, '', 'voice-input', safeVersion);
}

/** 复用设备错误端点与同一道节流闸；固定页面名、空栈，不读取页面URL。 */
export function reportVoiceInputFailure(stage: VoiceInputFailureStage, reason: VoiceInputFailureReason, elapsedMs: number): void {
  try {
    if (typeof window === 'undefined') return;
    const payload = buildVoiceInputFailurePayload(stage, reason, elapsedMs, detectAppVersion());
    if (!payload || !sharedGate.admit(`voice-input|${stage}|${reason}`)) return;
    // 签名不含耗时：同类失败即使每次等候不同，也不能绕过去重闸。
    void window.fetch(CLIENT_ERROR_ENDPOINT, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload), keepalive: true,
    }).catch(() => { /* 上报失败不影响语音收尾或重试 */ });
  } catch { /* 诊断不能打断录音、转写或草稿处理 */ }
}

export type VoiceInputStopReason = 'manual' | 'pause' | 'unobserved' | 'limit' | 'native';
export type VoiceInputTiming = {
  permissionMs: number; recordingMs: number; finishMs: number; prepareMs: number;
  requestMs: number; responseMs: number; totalMs: number;
  stop: VoiceInputStopReason; interrupted: boolean;
  /** 声纹分析链是否真拿到麦克风能量：峰值、分析帧数、AudioContext 状态（n=未建 x=建失败）。 */
  wave?: { peak: number; frames: number; state: string };
};

// Slow successes were invisible to the failure-only observations above. Keep a
// separate, smaller gate so these observations cannot consume the error budget.
const voiceTimingGate = createClientErrorGate({ dedupeMs: 60_000, windowMs: 10 * 60_000, maxPerWindow: 4 });

/** Rebuild every field from finite numbers/enumerations, never spread a response. */
export function buildVoiceInputTimingPayload(local: VoiceInputTiming, server: unknown, via: unknown, version: unknown): ClientErrorPayload | null {
  const ms = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0
    ? Math.round(Math.min(180_000, n) / 100) * 100 : -1;
  if (!local || ms(local.totalMs) < 10_000) return null;
  const stop = ['manual', 'pause', 'unobserved', 'limit', 'native'].includes(local.stop) ? local.stop : 'unknown';
  const route = via === 'connection' ? 'C' : via === 'server-free' ? 'P' : via === 'server-free-fallback' ? 'A' : '?';
  const timing = server && typeof server === 'object' ? server as Record<string, unknown> : {};
  // Keep the first five attempts inside the existing 220 character stack slot.
  // Custom /v1 retries may add more: report their count, never silently truncate.
  const routes: Record<string, string> = { connection: 'C', primary: 'P', alternate: 'A' };
  const outcomes: Record<string, string> = { ok: 'o', http: 'h', invalid: 'i', timeout: 't', network: 'n', cancelled: 'c', unexpected: 'u' };
  const attempts = Array.isArray(timing.attempts) ? timing.attempts.slice(0, 5).map((entry: unknown) => {
    const a = entry && typeof entry === 'object' ? entry as Record<string, unknown> : {};
    const lane = typeof a.route === 'string' && Object.hasOwn(routes, a.route) ? routes[a.route] : '?';
    const outcome = typeof a.outcome === 'string' && Object.hasOwn(outcomes, a.outcome) ? outcomes[a.outcome] : '?';
    const status = typeof a.status === 'number' && Number.isInteger(a.status) && a.status >= 100 && a.status <= 599 ? a.status : 0;
    return `${lane}:${ms(a.headersMs)}:${ms(a.bodyMs)}:${ms(a.totalMs)}:${status}:${outcome}`;
  }).join(',') : '-';
  const more = Array.isArray(timing.attempts) && timing.attempts.length > 5
    ? `,more=${Math.min(99, timing.attempts.length - 5)}` : '';
  const safeVersion = typeof version === 'string' && /^index-[A-Za-z0-9_-]+\.js$/.test(version) ? version : 'dev';
  const wave = local.wave && typeof local.wave === 'object' ? local.wave : null;
  const waveState = wave && typeof wave.state === 'string' && /^[a-z]$/.test(wave.state) ? wave.state : '?';
  const count = (n: unknown, max: number) => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(Math.min(max, n)) : -1;
  const waveNote = wave
    ? ` amp=${count(typeof wave.peak === 'number' ? wave.peak * 1000 : NaN, 1000)} fr=${count(wave.frames, 99_999)} ac=${waveState}` : '';
  return buildClientErrorPayload('error',
    `voice-latency total=${ms(local.totalMs)} perm=${ms(local.permissionMs)} rec=${ms(local.recordingMs)} finish=${ms(local.finishMs)} prep=${ms(local.prepareMs)} req=${ms(local.requestMs)} body=${ms(local.responseMs)} stop=${stop} gap=${local.interrupted === true ? 1 : 0} via=${route}${waveNote}`,
    `server=${ms(timing.serverMs)} attempts=${attempts}${more}`, 'voice-latency', safeVersion);
}

/** One best-effort observation after a slow successful draft fill; no polling. */
export function reportVoiceInputTiming(local: VoiceInputTiming, server: unknown, via: unknown): void {
  try {
    if (typeof window === 'undefined') return;
    const payload = buildVoiceInputTimingPayload(local, server, via, detectAppVersion());
    if (!payload || !voiceTimingGate.admit('voice-latency|success')) return;
    void window.fetch(CLIENT_ERROR_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload), keepalive: true }).catch(() => {});
  } catch { /* Observations never change transcription, cancellation or drafts. */ }
}

// 1111 二期：每条语音条/通话轮的声音描述是怎么来的——解码成没成、特征算没算出、SenseVoice 有没有带回
// 标签（只有形态与枚举值）、描述词个数与字数。只收枚举和计数：转写、描述词、音频永远不进报文。
// 页面名沿用 voice-latency（服务器不计入错误告警）；独立小闸，不占错误与耗时预算。
export type VoiceCueDiagnostic = {
  lane: 'bar' | 'call'; decode: '1' | '0' | 'p' | 't' | '-'; features: boolean;
  tags: { form: 'tag' | 'emoji' | 'none'; emotions: string[]; events: string[]; other: number };
  cues: number; cueChars: number; sense: number; facts: number;
};
const VOICE_CUE_EMOTIONS = ['HAPPY', 'SAD', 'ANGRY', 'NEUTRAL', 'FEARFUL', 'DISGUSTED', 'SURPRISED', 'EMO_UNKNOWN'];
const VOICE_CUE_EVENTS = ['Speech', 'Laughter', 'Cry', 'Cough', 'Sneeze', 'CoughSneeze', 'BGM', 'Applause', 'Breath', 'EventUnk'];
const voiceCueGate = createClientErrorGate({ dedupeMs: 0, windowMs: 10 * 60_000, maxPerWindow: 10 });

export function buildVoiceCueDiagnosticPayload(note: VoiceCueDiagnostic, version: unknown): ClientErrorPayload | null {
  if (!note || typeof note !== 'object') return null;
  const pick = (value: unknown, allowed: readonly string[]) => typeof value === 'string' && allowed.includes(value) ? value : '?';
  const small = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(Math.min(99, n)) : 0;
  const kinds = (values: unknown, allowed: readonly string[]) => {
    const kept = Array.isArray(values) ? allowed.filter((kind) => values.includes(kind)) : [];
    return kept.length ? kept.join('+') : 'none';
  };
  const tags = note.tags && typeof note.tags === 'object' ? note.tags : null;
  const safeVersion = typeof version === 'string' && /^index-[A-Za-z0-9_-]+\.js$/.test(version) ? version : 'dev';
  return buildClientErrorPayload('error',
    `voice-cues lane=${pick(note.lane, ['bar', 'call'])} dec=${pick(note.decode, ['1', '0', 'p', 't', '-'])} feat=${note.features === true ? 1 : 0}`
    + ` sv=${pick(tags?.form, ['tag', 'emoji', 'none'])} emo=${kinds(tags?.emotions, VOICE_CUE_EMOTIONS)} ev=${kinds(tags?.events, VOICE_CUE_EVENTS)}`
    + ` other=${small(tags?.other)} cues=${small(note.cues)} len=${small(note.cueChars)} sense=${small(note.sense)} fact=${small(note.facts)}`,
    '', 'voice-latency', safeVersion);
}

/** 每条语音一发，尽力而为；不重试、不轮询，失败静默。 */
export function reportVoiceCueDiagnostic(note: VoiceCueDiagnostic): void {
  try {
    if (typeof window === 'undefined') return;
    const payload = buildVoiceCueDiagnosticPayload(note, detectAppVersion());
    if (!payload || !voiceCueGate.admit(payload.m)) return;
    void window.fetch(CLIENT_ERROR_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload), keepalive: true }).catch(() => {});
  } catch { /* 观测绝不影响语音发送 */ }
}

// 一一一一批：「这一页内容没取到」提示条的登记与结局。只有枚举、文件名和计数，
// 独立小闸（同签名10分钟一条、10分钟最多6条），不占错误预算、不随提示条刷屏。
const preloadNoticeGate = createClientErrorGate({ dedupeMs: 10 * 60_000, windowMs: 10 * 60_000, maxPerWindow: 6 });
let lastForegroundAt = 0;
const PRELOAD_NOTICE_RESULTS = ['shown', 'auto-withdrawn', 'kept', 'deploy-404'];
const PRELOAD_NOTICE_KINDS = ['css', 'js', 'lazy', 'unknown'];

export type PreloadNoticeReport = { result: string; kind: string; asset: string; tries: number; count: number };
export type PreloadNoticeContext = { visible: boolean; online: boolean; sinceForegroundMs: number | null };

export function buildPreloadNoticePayload(note: PreloadNoticeReport, ctx: PreloadNoticeContext, version: unknown): ClientErrorPayload | null {
  if (!note || !PRELOAD_NOTICE_RESULTS.includes(note.result) || !PRELOAD_NOTICE_KINDS.includes(note.kind)) return null;
  const asset = typeof note.asset === 'string' && /^(?:[A-Za-z0-9._-]{1,80}|-|\?)$/.test(note.asset) ? note.asset : '?';
  const small = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0 ? Math.min(99, n) : 0;
  const since = ctx?.sinceForegroundMs;
  const fg = typeof since === 'number' && Number.isFinite(since) && since >= 0
    ? String(Math.round(Math.min(3_600_000, since) / 100) * 100) : '-';
  const safeVersion = typeof version === 'string' && /^index-[A-Za-z0-9_-]+\.js$/.test(version) ? version : 'dev';
  return buildClientErrorPayload('error',
    `preload-notice result=${note.result} kind=${note.kind} asset=${asset}`,
    `tries=${small(note.tries)} n=${small(note.count)} visible=${ctx?.visible ? 1 : 0} online=${ctx?.online ? 1 : 0} fgMs=${fg}`,
    'preload-notice', safeVersion);
}

export function reportPreloadNotice(note: PreloadNoticeReport, now = Date.now()): void {
  try {
    if (typeof window === 'undefined') return;
    const ctx: PreloadNoticeContext = {
      visible: typeof document !== 'undefined' && document.visibilityState !== 'hidden',
      online: typeof navigator === 'undefined' || navigator.onLine !== false,
      sinceForegroundMs: lastForegroundAt ? now - lastForegroundAt : null,
    };
    const payload = buildPreloadNoticePayload(note, ctx, detectAppVersion());
    if (!payload || !preloadNoticeGate.admit(payload.m, now)) return;
    void window.fetch(CLIENT_ERROR_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload), keepalive: true }).catch(() => {});
  } catch { /* 观测绝不改变提示条与恢复 */ }
}

function submitClientError(kind: 'error' | 'rejection' | 'render', message: unknown, stack: unknown): void {
  try {
    if (typeof window === 'undefined') return; // node 测试环境无 window，观测层整体静默
    const msg = String(message ?? '');
    if (!shouldReportClientError(msg)) return;
    const payload = buildClientErrorPayload(kind, msg, stack, currentPage(), detectAppVersion());
    if (!sharedGate.admit(`${payload.k}|${payload.m}|${payload.p}`)) return;
    void window.fetch(CLIENT_ERROR_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => { /* 报不出去就算了 */ });
  } catch { /* 上报层绝不打扰 App */ }
}

/**
 * 七八二批：React 生产环境下被错误边界捕获的渲染崩溃不会冒泡到 window.onerror——
 * 用户看到"页面刚才崩了一下"兜底卡的那类故障恰好会漏账。main.tsx 用 React 19 的
 * createRoot onCaughtError 钩子把它们送进同一条上报管道（噪音过滤照用：lazy 分包
 * 加载失败仍不报，交给边界里既有的自愈层）。
 */
export function reportCaughtRenderError(error: unknown, componentStack?: unknown): void {
  const e: any = error;
  const message = (e && typeof e === 'object' && 'message' in e) ? e.message : String(e ?? '');
  submitClientError('render', message, e?.stack || componentStack);
}

/**
 * 七〇八〇批·稳定前缀漂移只读诊断的出口：走同一条上报管道（噪音过滤/去重/限频照用）。
 * 只允许传哈希、下标、能力 id 这类结构信息——调用方负责绝不带提示词正文。
 */
export function reportStablePrefixDrift(message: string, detail: string): void {
  submitClientError('render', message, detail);
}

/** 备份读取失败只记固定阶段和计量，不带响应、文件名、记忆或连接配置。 */
export function reportBackupReadFailure(lane: 'ombre' | 'cloud' | 'files', elapsedMs: number, bytes: number, headers: boolean, firstByteMs: number): void {
  if (lane !== 'ombre' && lane !== 'cloud' && lane !== 'files') return;
  const safe = (value: number) => Number.isFinite(value) && value >= 0 ? Math.min(1_000_000_000, Math.round(value)) : -1;
  submitClientError('error', `backup-read-failed lane=${lane}`,
    `elapsedMs=${safe(elapsedMs)} bytes=${safe(bytes)} headers=${Number(headers)} firstByteMs=${safe(firstByteMs)}`);
}

let inited = false;
export function initClientErrorReport(): void {
  if (inited || typeof window === 'undefined') return;
  inited = true;
  window.addEventListener('error', (e: ErrorEvent) => {
    // 资源标签加载失败也走 error 事件但没有 message/error——那类由既有恢复层管，这里只收真 JS 错误
    if (!e?.message && !e?.error) return;
    submitClientError('error', e.message || e.error?.message, e.error?.stack);
  });
  window.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {
    const r: any = e?.reason;
    submitClientError('rejection', (r && typeof r === 'object' && 'message' in r) ? r.message : String(r ?? ''), r?.stack);
  });
  // 回前台时刻（不含首次开机），仅供 preload-notice 记「距回前台毫秒数」。
  window.addEventListener('pageshow', (e: PageTransitionEvent) => { if (e?.persisted) lastForegroundAt = Date.now(); });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') lastForegroundAt = Date.now(); });
  }
}

// ── 三九四〇批：布局几何哨兵（三九〇〇教训的常驻观测面）──
// 0813 实案：三七四〇批 overflow:clip 让 .app-content-shell 失去滚动容器身份，flex 自动
// 最小高度按内容撑爆高度链（真机 9706px vs 视口 812），全 App 内层滚动量程归零＝聊天页
// 整页卡死 40 分钟；期间 kb 黑匣零新账（卡死到无法产生遥测），巡查窗把「零新账」误读成
// 「无恙」。本哨兵给「壳层被内容撑爆」这类布局死亡立永久观测口：App 是定视口壳（一四七〇
// 批注：文档级纵滚从来不是设计行为），壳高显著超过视口＝必然病理、零假阳性土壤。事件驱动
// 零轮询零常驻（开机延时一发＋回前台/pageshow 各一发，本机后台纪律同源），命中即上报
// client-errors（服务端把自定义 k 归一成 error，查账按 p='geometry-sentinel'）并做守卫式
// 自愈：inline min-height:0 只是三九〇〇出厂值的运行时兜底，健康布局永不触碰；自愈前后
// 壳高都写进笔迹，兜没兜住一目了然，绝不假装治好。

/** 壳层撑爆判定（纯函数，供测试）：壳高 > 1.5×视口 = 病理（正常时壳恒被箍在视口内）。 */
export function isShellInflated(shellClientHeight: number, viewportHeight: number): boolean {
  if (!(viewportHeight > 0) || !(shellClientHeight > 0)) return false;
  return shellClientHeight > viewportHeight * 1.5;
}

/** 四四四〇批：物理量程复核（纯函数，供测试）——壳高没越过屏幕物理界（max(宽,高)+8 容差）
 *  就不可能是「内容最小高度接管」式撑爆（三九〇〇真病 9706≫812 分毫不受影响）。这是 0813
 *  真机假阳性（shell=812 vp=377/346，iOS 键盘收缩世界）的第二道保险：四三三〇的视口基准
 *  修法治 iOS overlays 世界（布局视口不缩），本保险治「布局视口也收缩」的世界——四三五〇
 *  拔除 resizes-content 若日后回滚、或安卓 resize 键盘模式，假阳性会原样回归而本保险不看
 *  世界脸色。screenMax<=0（读不到屏幕尺寸）＝不豁免，交回视口判据。 */
export function isWithinScreenBounds(shellClientHeight: number, screenMax: number): boolean {
  return screenMax > 0 && shellClientHeight <= screenMax + 8;
}

/** 哨兵笔迹组装（纯函数，供测试）：全数字快照＋页面名，永不携带聊天内容/记忆/密钥。 */
export function buildGeometrySentinelNote(input: {
  trigger: string; shellBefore: number; viewport: number; shellAfter: number | null;
  scrollerScrollH: number | null; scrollerClientH: number | null; page: string;
}): string {
  const heal = input.shellAfter == null ? 'na' : String(input.shellAfter);
  const sc = (input.scrollerScrollH == null || input.scrollerClientH == null)
    ? 'na' : `${input.scrollerScrollH}/${input.scrollerClientH}`;
  return `shell-inflated t=${input.trigger} shell=${input.shellBefore} vp=${input.viewport} heal=${heal} sc=${sc} pg=${input.page}`;
}

// 每会话至多 2 笔：开机一发+复发一发足够远程定位，防布局抖动刷爆账本（服务端另有限频）。
let geometrySentinelShots = 0;

function runGeometrySentinel(trigger: string): void {
  try {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    if (geometrySentinelShots >= 2) return;
    const shell = document.querySelector<HTMLElement>('.app-content-shell');
    if (!shell) return; // React 未挂载/开机极早期：无壳可查，静默等下一触点
    // 四四四〇批：键盘世界让行——kb-open 期间的视口几何归键盘车道（kb 黑匣自有账本），
    // 哨兵不掺和也不耗弹药；回前台恰逢键盘开着=正常使用，不是布局死亡。
    if (document.body && document.body.classList.contains('kb-open')) return;
    // 四三三〇批（代三九四〇补钉）：视口基准键盘免疫。iOS 的 innerHeight 跟视觉视口，
    // 键盘开着回前台（t=vis 的 800ms 复查恰逢重新聚焦）读到的是键盘剩余高——812 壳对
    // 377/346「视口」＝假阳性（0813 真机双笔实账 shell=812 heal=812 sc=768/768 pg=chat），
    // 且每发都烧会话预算（共 2 发）：两发假警报后哨兵当场死亡，之后真撑爆反而漏报。
    // documentElement.clientHeight 跟布局视口（键盘平移模式不缩，键盘打开时壳层设计上
    // 就该维持布局基线高），取两读数最大值＝键盘免疫的设计视口；桌面/安卓双读数同值，
    // 行为零变化；真撑爆（三九〇〇实案 9706 对 812）照样远超 1.5× 线，检出力零损失。
    const viewport = Math.max(window.innerHeight || 0, document.documentElement?.clientHeight || 0);
    const before = shell.clientHeight;
    // 四四四〇批：物理量程复核（第二道键盘保险，与四三三〇视口基准叠防不替代）——壳高
    // 在屏幕物理界内一律不算内容撑爆；布局视口也收缩的世界（resizes-content 回滚/安卓
    // resize 键盘）里四三三〇基准会跟着缩，本保险仍稳。跳过不耗弹药。
    const screenMax = Math.max(Number(window.screen?.width) || 0, Number(window.screen?.height) || 0);
    if (isWithinScreenBounds(before, screenMax)) return;
    if (!isShellInflated(before, viewport)) return;
    // 守卫自愈：只在病理确证后写（三九〇〇出厂值的运行时重申）；病因不同治不住时
    // heal 字段如实报出未回落的壳高。
    let after: number | null = null;
    try {
      shell.style.minHeight = '0px';
      void shell.offsetHeight; // 强制同步 reflow，取自愈后真值
      after = shell.clientHeight;
    } catch { after = null; }
    const scroller = shell.querySelector<HTMLElement>('.overflow-y-auto');
    geometrySentinelShots += 1;
    const note = buildGeometrySentinelNote({
      trigger, shellBefore: before, viewport, shellAfter: after,
      scrollerScrollH: scroller ? scroller.scrollHeight : null,
      scrollerClientH: scroller ? scroller.clientHeight : null,
      page: currentPage(),
    });
    void window.fetch(CLIENT_ERROR_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ k: 'layout', m: clamp(note, 200), s: '', p: 'geometry-sentinel', v: detectAppVersion() }),
      keepalive: true,
    }).catch(() => { /* 报不出去就算了 */ });
  } catch { /* 哨兵绝不打扰 App */ }
}

/**
 * 五四三〇批·底部实色带探针（纯函数，供测试）。用户 0813 18:5x/19:0x 两度点名「最下面
 * 露出来的一块」，实拍裁底＝dock 之下壁纸在硬边处收住、再往下约 63pt 是纯方案底色
 * （#46526C），观感上整页被顶上去。三六六〇批曾以 100dvh 收口同型症状（其注释原话
 * 「example.com 最下面露出一块基底」），同网址复发＝dvh 这条路没覆盖住本形态。
 *
 * 判据：可见底沿（documentElement.clientHeight，跟布局视口，键盘平移不缩）与壁纸画布
 * 底沿之差＝露出的 body 底色高度。24px 以下按安全区/取整噪音忽略（与 close-residual、
 * 4240 带外判定同一条噪声线）。健康设备恒返 0＝零上报零噪音（4570 探针同纪律）。
 */
export function measureBottomBandGap(input: { visibleBottom: number; canvasBottom: number }): number {
  const visible = Math.round(input.visibleBottom || 0);
  const canvas = Math.round(input.canvasBottom || 0);
  if (!(visible > 0) || !(canvas > 0)) return 0;
  const gap = visible - canvas;
  return gap >= 24 ? gap : 0;
}

/** 五四三〇批·带账笔迹（纯函数）：全数字快照，永不携带聊天内容/记忆/密钥。
 *  st＝主屏 PWA(1)/浏览器(0)——两者 dvh 行为不同，是本症状二选一定谳的关键位，
 *  而 boot-beacon 的 sw 字段只是 ServiceWorker 控制器，此前无处可读。 */
export function buildBottomBandNote(input: {
  trigger: string; gap: number; visibleBottom: number; canvasBottom: number;
  shellBottom: number | null; innerHeight: number; visualHeight: number;
  standalone: boolean; page: string;
}): string {
  const sb = input.shellBottom == null ? 'na' : String(Math.round(input.shellBottom));
  return `bottom-band t=${input.trigger} gap=${Math.round(input.gap)} ch=${Math.round(input.visibleBottom)}`
    + ` cb=${Math.round(input.canvasBottom)} sb=${sb} ih=${Math.round(input.innerHeight)}`
    + ` vh=${Math.round(input.visualHeight)} st=${input.standalone ? 1 : 0} pg=${input.page}`;
}

// 每会话至多 2 笔（与哨兵各自独立计数，互不吃对方弹药）。
let bottomBandShots = 0;

function runBottomBandProbe(trigger: string): void {
  try {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    if (bottomBandShots >= 2) return;
    // 键盘世界让行：kb-open 期的几何归键盘车道（kb 黑匣自有账本），探针不掺和。
    if (document.body && document.body.classList.contains('kb-open')) return;
    const canvas = document.querySelector<HTMLElement>('[data-persistent-main-backgrounds]');
    if (!canvas || typeof canvas.getBoundingClientRect !== 'function') return; // 未挂载=静默等下一触点
    // 五四六〇批·把尺子改对（用户 20:1x 三度复报 + 五四三〇 探针零上报的矛盾定谳）：
    // 原判据拿 documentElement.clientHeight（布局视口）当可见底——而用户这条带子恰恰是
    // 「**布局视口本身比屏幕短**」造成的（键盘会话后 iOS 没把 ICB 还原，18:11:53Z 真机
    // close-residual 实锤 ih=438 而基线 812），画布铺满布局视口时差值恒 0＝探针天生瞎。
    // 现在基准取「物理可见底」：布局视口/innerHeight/视觉视口三者取最大，再以 screen 短边
    // 为物理上限夹紧（防转屏瞬间的越界读数）。键盘期本就让行，不会把键盘高误当带子。
    const de = document.documentElement;
    const screenMin = Math.min(Number(window.screen?.width) || 0, Number(window.screen?.height) || 0);
    const screenMax = Math.max(Number(window.screen?.width) || 0, Number(window.screen?.height) || 0);
    const physical = window.innerWidth > window.innerHeight ? screenMin : screenMax;
    const measured = Math.max(
      de?.clientHeight || 0,
      window.innerHeight || 0,
      Math.round(window.visualViewport?.height || 0),
    );
    const visibleBottom = physical > 0 ? Math.min(measured, physical) : measured;
    const canvasBottom = canvas.getBoundingClientRect().bottom || 0;
    const gap = measureBottomBandGap({ visibleBottom, canvasBottom });
    if (!gap) return; // 健康＝零上报
    const shell = document.querySelector<HTMLElement>('.app-shell');
    bottomBandShots += 1;
    const note = buildBottomBandNote({
      trigger,
      gap,
      visibleBottom,
      canvasBottom,
      shellBottom: shell ? shell.getBoundingClientRect().bottom : null,
      // ch 位现在报「布局视口」原读数（与新基准分开看：ch 明显小于 gap+cb 即 ICB 被卡短）
      innerHeight: de?.clientHeight || 0,
      visualHeight: window.visualViewport?.height || 0,
      standalone: window.matchMedia?.('(display-mode: standalone)').matches === true
        || (navigator as Navigator & { standalone?: boolean }).standalone === true,
      page: currentPage(),
    });
    void window.fetch(CLIENT_ERROR_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ k: 'layout', m: clamp(note, 200), s: '', p: 'bottom-band', v: detectAppVersion() }),
      keepalive: true,
    }).catch(() => { /* 报不出去就算了 */ });
  } catch { /* 探针绝不打扰 App */ }
}

// 只搭既有回前台采样，最多三次；记录几何与回调耗时，不读正文、不修改页面。
// DOM 正常不代表 WebKit 已画出像素，所以这条记录只用于区分重载、布局与暂停。
import { captureResumePaint, captureResumeCover, resumePaintDevice, resumePaintTone,
  captureResumeStoreMode, captureResumeStartupStage } from './resumePaintEvidence.ts';

let resumeEvidenceCount = 0;
// 六一六〇批·切回首帧测量（用户0910「切回聊天界面先空一下再回来」）：
// 保留第一帧等待，追加同事件第二帧与模式/启动阶段；仍只量有限回调的调度耗时，
// 不能据此认定真实像素或白色属于 WebView。零轮询、零写入，未到达的帧保持 -1。
let resumeFirstFrameGap = -1;
let resumeEarlyPaint = { at: -1, event: 'uuuuu000', frame: 'uuuuu000', eventCover: 'uuuuuuu', frameCover: 'uuuuuuu' };
type ResumeFrameSample = typeof resumeEarlyPaint & { firstGap: number; secondGap: number; second: string;
  store: string[]; stages: string[]; raf: number; extended: boolean };
// Reserve at most the remaining three report slots. Each callback retains its
// own event sample; overlapping pageshow/visibility callbacks cannot swap data.
const resumeFrameSamples = new Map<number, ResumeFrameSample>();
function cancelResumeFrameSamples(): void {
  for (const sample of resumeFrameSamples.values()) window.cancelAnimationFrame?.(sample.raf);
  resumeFrameSamples.clear();
}
function readResumeFrameEnum(reader: (() => string) | undefined): string {
  try { return reader ? reader() : 'u'; } catch { return 'u'; }
}
function noteResumeFirstFrame(startedAt: number): void {
  if (resumeEvidenceCount >= 3) return;
  const canMeasureFrames = typeof window.requestAnimationFrame === 'function';
  if (document.visibilityState !== 'visible' || resumeFrameSamples.has(startedAt)
    || resumeFrameSamples.size + resumeEvidenceCount >= 3) return;
  resumeFirstFrameGap = -1;
  const readStore = typeof captureResumeStoreMode === 'function' ? captureResumeStoreMode : undefined;
  const readStage = typeof captureResumeStartupStage === 'function' ? captureResumeStartupStage : undefined;
  // Optional readers must not change the legacy event/first-frame sampling budget.
  const extended = !!readStore && !!readStage;
  const evidence: ResumeFrameSample = { at: startedAt, event: captureResumePaint(), frame: 'uuuuu000',
    eventCover: typeof captureResumeCover === 'function' ? captureResumeCover() : 'uuuuuuu', frameCover: 'uuuuuuu',
    firstGap: -1, secondGap: -1, second: 'uuuuu000', store: [readResumeFrameEnum(readStore), 'u', 'u'],
    stages: [readResumeFrameEnum(readStage), 'u', 'u'], raf: 0, extended };
  resumeEarlyPaint = evidence;
  resumeFrameSamples.set(startedAt, evidence);
  if (!canMeasureFrames) return; // Preserve the old report even when frames are unavailable.
  const active = () => resumeFrameSamples.get(startedAt) === evidence && document.visibilityState === 'visible';
  evidence.raf = window.requestAnimationFrame(() => {
    try {
      if (!active()) return;
      evidence.firstGap = Math.min(999999, Math.max(0, Math.round(performance.now() - startedAt)));
      resumeFirstFrameGap = evidence.firstGap;
      evidence.frame = captureResumePaint();
      evidence.frameCover = typeof captureResumeCover === 'function' ? captureResumeCover() : 'uuuuuuu';
      evidence.store[1] = readResumeFrameEnum(readStore); evidence.stages[1] = readResumeFrameEnum(readStage);
      if (!extended) return;
      evidence.raf = window.requestAnimationFrame(() => {
        try {
          if (!active()) return;
          evidence.secondGap = Math.min(999999, Math.max(0, Math.round(performance.now() - startedAt)));
          evidence.second = captureResumePaint();
          evidence.store[2] = readResumeFrameEnum(readStore); evidence.stages[2] = readResumeFrameEnum(readStage);
        } catch { /* A missing second frame stays unknown; never duplicate the first. */ }
      });
    } catch { resumeFirstFrameGap = -1; }
  });
}
function reportResumeEvidence(trigger: string, startedAt: number, requireFrameSample = false): void {
  if (resumeEvidenceCount >= 3 || document.visibilityState !== 'visible') return;
  try {
    const sample = typeof resumeFrameSamples !== 'undefined' ? resumeFrameSamples.get(startedAt) : undefined;
    // Scheduled callbacks require their own live sample. Legacy direct reports
    // may still run without noteResumeFirstFrame and share the same three slots.
    if (requireFrameSample && !sample) return;
    if (sample) {
      resumeFrameSamples.delete(startedAt); window.cancelAnimationFrame?.(sample.raf);
      resumeFirstFrameGap = sample.firstGap; resumeEarlyPaint = sample;
    }
    const shell = document.querySelector('.app-shell');
    const rect = shell?.getBoundingClientRect();
    const css = shell ? getComputedStyle(shell) : null;
    const viewport = window.visualViewport;
    const root = document.documentElement;
    // Fixed lifecycle enums only: distinguish a new entry from restored storage
    // loss on real devices without recording URLs, settings or user content.
    const evidence = (window as unknown as { __pgyPageLifecycle?: { ss: number; hs: number; nt: string; ds: number } }).__pgyPageLifecycle;
    const bit = (value: unknown) => value === 0 || value === 1 ? value : -1;
    const nameEvidence = (window as unknown as { __pgyPageNameEvidence?: number }).__pgyPageNameEvidence;
    const lifecycle = `ss=${bit(evidence?.ss)} hs=${bit(evidence?.hs)} nav=${['n', 'r', 'b'].includes(evidence?.nt || '') ? evidence!.nt : 'u'} disc=${bit(evidence?.ds)} wn=${bit(nameEvidence)}`;
    const boot = window as unknown as { __pgyBootPeriod?: string; __pgyBootChromeColor?: string; __pgyLaunchDiag?: { rt?: number } };
    const initial = `${boot.__pgyBootPeriod === 'night' ? 'n' : boot.__pgyBootPeriod === 'day' ? 'd' : 'u'}${typeof resumePaintTone === 'function' ? resumePaintTone(boot.__pgyBootChromeColor) : 'u'}${bit(boot.__pgyLaunchDiag?.rt)}`;
    const early = typeof resumeEarlyPaint !== 'undefined' && resumeEarlyPaint.at === startedAt ? `${resumeEarlyPaint.event}/${resumeEarlyPaint.frame}` : 'u/u';
    const device = typeof resumePaintDevice === 'function' ? resumePaintDevice() : 'u';
    const lateCover = typeof captureResumeCover === 'function' ? captureResumeCover() : 'uuuuuuu';
    const covers = typeof resumeEarlyPaint !== 'undefined' && resumeEarlyPaint.at === startedAt
      ? `${resumeEarlyPaint.eventCover}/${resumeEarlyPaint.frameCover}/${lateCover}` : `u/u/${lateCover}`;
    const compactColor = (value: string) => value.replace(/\s+/g, '').slice(0, 32);
    const paint = `mode=${root.classList.contains('dark') ? 'n' : 'd'} html=${compactColor(getComputedStyle(root).backgroundColor)} body=${document.body ? compactColor(getComputedStyle(document.body).backgroundColor) : 'none'} meta=${compactColor(document.querySelector('meta[name="theme-color"]')?.getAttribute('content') || '')} cover=${Number(!!document.getElementById('launch-cover'))} ret=${Number(root.classList.contains('pgy-page-return'))}`;
    // Milliseconds from navigation start only; no URL, archive, identity or new
    // request. Missing stages stay -1 rather than appearing instantly complete.
    const times = (window as unknown as { __pgyBootTimes?: Record<string, number> }).__pgyBootTimes;
    let timing = '';
    if (times) {
      const navigation = performance.getEntriesByType?.('navigation')?.[0] as PerformanceNavigationTiming | undefined;
      const ms = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.min(999999, Math.round(value)) : -1;
      timing = ' bt=' + ['head', 'mode', 'body', 'access', 'module', 'styles', 'commit'].map(key => ms(times[key])).join(',')
        + ' nt=' + [navigation?.responseStart, navigation?.responseEnd, navigation?.domInteractive].map(ms).join(',');
    }
    resumeEvidenceCount++;
    // rf: store at event/first/second, second-frame DOM paint, startup stage at
    // event/first/second, second-frame delay. Existing paint/ff/bt/nt remain intact.
    const extra = sample?.extended ? ` rf=${sample.store.join('')}/${sample.second}/${sample.stages.join('')}/${sample.secondGap}` : '';
    const message = `resume-check ${trigger} dt=${Math.round(performance.now() - startedAt)} ff=${resumeFirstFrameGap} ih=${window.innerHeight} vh=${Math.round(viewport?.height || 0)} vt=${Math.round(viewport?.offsetTop || 0)} ${lifecycle} boot=${initial} paint=${early} dev=${device} cv=${covers}`;
    // Initial pageshow uses the same request/budget to distinguish asset waiting
    // from module entry. Existing paint/cover evidence stays in m; all later
    // returns retain the full geometry detail. Missing timing keeps the old path.
    const startupDetail = trigger === 'pageshow' && !root.classList.contains('pgy-page-return')
      && typeof capturePwaStartupDetail === 'function' ? capturePwaStartupDetail() : null;
    submitClientError('render',
      message.length + extra.length <= 200 ? message.replace(' boot=', `${extra} boot=`) : message,
      startupDetail || `${paint} usk=${Number(root.classList.contains('pgy-unknown-launch-skip'))} shell=${rect ? [rect.x, rect.y, rect.width, rect.height].map(Math.round).join(',') : 'none'} display=${css?.display || 'none'} visibility=${css?.visibility || 'none'} opacity=${css?.opacity || '0'} kb=${Number(root.classList.contains('kb-shrunk-world'))}${timing}`);
  } catch { /* 只读记录不能干扰恢复 */ }
}

let geometrySentinelArmed = false;
export function initGeometrySentinel(): void {
  if (geometrySentinelArmed || typeof window === 'undefined') return;
  geometrySentinelArmed = true;
  // 事件驱动三触点，禁轮询定时器（三九四〇契约在全文件层面锁死轮询习语）：
  // ①开机延时复查（React 挂载+正式内容就位后）；②回前台；③bfcache restore。
  // 五四三〇批：底部实色带探针搭同一趟车（不新增定时器/监听，三九四〇禁轮询纪律照守）。
  window.setTimeout(() => { runGeometrySentinel('boot'); runBottomBandProbe('boot'); }, 3500);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      const startedAt = performance.now();
      noteResumeFirstFrame(startedAt);
      window.setTimeout(() => { runGeometrySentinel('vis'); runBottomBandProbe('vis'); reportResumeEvidence('vis', startedAt, true); }, 800);
    } else cancelResumeFrameSamples();
  });
  window.addEventListener('pageshow', () => {
    const startedAt = performance.now();
    noteResumeFirstFrame(startedAt);
    window.setTimeout(() => { runGeometrySentinel('pageshow'); runBottomBandProbe('pageshow'); reportResumeEvidence('pageshow', startedAt, true); }, 800);
  });
  window.addEventListener('pagehide', cancelResumeFrameSamples, { passive: true });
  // 五四四〇批·补探针盲点（本窗自查）：五四三〇 的三触点全在「页面刚就位」那一刻，而用户
  // 实拍那一幕（dock 之下露实色带）最可能发生在 **Safari 工具栏收起 / 转屏之后**——可见高
  // 变大而壳没跟着长（三六六〇原注病理），那一刻不在三触点里，探针会永远拍不到。这里补
  // resize/orientationchange 去抖触点：单槽定时器（同款 800ms 去抖，绝不并发排队）、
  // 仍受每会话两发预算与 kb-open 让行约束＝键盘期的每一次 resize 一律不采。零轮询。
  let bandResizeTimer = 0;
  const scheduleBandOnResize = () => {
    if (bottomBandShots >= 2) return; // 预算用尽即彻底不再排，连定时器都不建
    window.clearTimeout(bandResizeTimer);
    bandResizeTimer = window.setTimeout(() => runBottomBandProbe('resize'), 800);
  };
  window.addEventListener('resize', scheduleBandOnResize);
  window.addEventListener('orientationchange', scheduleBandOnResize);
}

// 模块体自装载：尽早挂监听，开机早期错误也能收到（node 测试环境自动跳过）。
// 哨兵先装（只挂定时器/监听不查 DOM），错误上报保持文件收尾位（七八〇契约尾锚）。
initGeometrySentinel();
initClientErrorReport();
