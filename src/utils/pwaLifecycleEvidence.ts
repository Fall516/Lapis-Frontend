import { CLIENT_ERROR_ENDPOINT, createClientErrorGate } from './clientErrorReport.ts';
import { captureResumeBeforeReturn, captureResumeCover, captureResumeModePolicy, captureResumeUnderlay } from './resumePaintEvidence.ts';

export const PWA_LEAVE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
type LeaveRecord = { v: 1; d: string; b: number; x: number; t: number; r: string; w: string; m: 1 };
type Link = 'unknown' | 'prior-leave' | 'same-document' | 'expired' | 'invalid' | 'unavailable';
type Note = {
  event: 'boot' | 'leave' | 'return'; link: Link; doc: string; prior?: LeaveRecord;
  read: string; post: string; nav: string; disc: string; ret: string; cookie: string;
  mounted: boolean; cover: boolean; age: number; surface?: LifecycleSurface; before?: unknown;
};
type LifecycleSurface = { cv?: unknown; mode?: unknown; coreMode?: unknown; coreAt?: unknown; visualAt?: unknown; introAt?: unknown; paint?: unknown; policy?: unknown };
type EarlyEvidence = {
  doc: string; at: number; read: string; post: string; previous: string;
  cookie: string; cookieName: string; nav: string; disc: string; ret: string;
};

const marks = (value: unknown) => typeof value === 'string' && /^[01u]{3}$/.test(value) ? value : 'uuu';
const bit = (value: unknown) => value === '0' || value === '1' ? value : 'u';
const docId = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{12}$/.test(value) ? value : 'none';
const modeCode = (value: unknown) => value === 'n' || value === 'd' ? value : 'u';
const stageTime = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
  && value >= 0 && value <= 9_999_999_999 ? String(Math.round(value)) : 'u';

/** Only existing DOM/HTML marks. Times are document-relative performance times,
 * not departure durations. An intro mark is intent, never proof of pixels. */
export function capturePwaLifecycleSurface(): LifecycleSurface {
  const surface: LifecycleSurface = { cv: captureResumeCover(), paint: captureResumeUnderlay(), policy: captureResumeModePolicy() };
  try { surface.mode = document.documentElement.classList.contains('dark') ? 'n' : 'd'; } catch { /* unknown */ }
  try {
    const host = window as unknown as { __pgyModeCorePaint?: { mode?: unknown; at?: unknown };
      __pgyBootTimes?: { mode?: unknown }; __pgyLaunchMotionStartedAt?: unknown };
    surface.coreMode = host.__pgyModeCorePaint?.mode; surface.coreAt = host.__pgyModeCorePaint?.at;
    surface.visualAt = host.__pgyBootTimes?.mode; surface.introAt = host.__pgyLaunchMotionStartedAt;
  } catch { /* A broken mark cannot prevent a return or the remaining report. */ }
  return surface;
}

function lifecycleSurfaceDetail(surface?: LifecycleSurface): string {
  const cv = typeof surface?.cv === 'string' && /^[01u]{4}[01pu][01u]{2}$/.test(surface.cv) ? surface.cv : 'uuuuuuu';
  return ` cv=${cv} mode=${modeCode(surface?.mode)} core=${modeCode(surface?.coreMode)}:${stageTime(surface?.coreAt)}`
    + ` visual=${stageTime(surface?.visualAt)} intro=${stageTime(surface?.introAt)}`
    + (typeof surface?.paint === 'string' && /^[bwltdou]{4}[01u][01pu][01u]{3}$/.test(surface.paint) ? ` paint=${surface.paint}` : '');
}

export function parsePwaLeaveRecord(raw: unknown, now: number): { link: Link; record?: LeaveRecord } {
  if (raw === '') return { link: 'unknown' };
  try {
    if (typeof raw !== 'string' || raw.length > 256 || !Number.isSafeInteger(now)) return { link: 'invalid' };
    const row = JSON.parse(decodeURIComponent(raw));
    if (!row || typeof row !== 'object' || Array.isArray(row)
      || Object.keys(row).sort().join(',') !== 'b,d,m,r,t,v,w,x' || row.v !== 1 || row.m !== 1
      || docId(row.d) === 'none' || marks(row.r) !== row.r || marks(row.w) !== row.w
      || !Number.isSafeInteger(row.b) || row.b <= 0 || row.b > now
      || !Number.isSafeInteger(row.x) || row.x !== row.b + PWA_LEAVE_MAX_AGE_MS
      || !Number.isSafeInteger(row.t) || row.t < row.b || row.t >= row.x || row.t > now) return { link: 'invalid' };
    if (now >= row.x) return { link: 'expired' };
    return { link: 'prior-leave', record: { v: 1, d: row.d, b: row.b, x: row.x, t: row.t, r: row.r, w: row.w, m: 1 } };
  } catch { return { link: 'invalid' }; }
}

/** All values are rebuilt from finite enums; the short IDs correlate documents,
 * never users/devices. A prior cookie does NOT prove a return to the same tab. */
export function buildPwaLifecyclePayload(note: Note, version: unknown) {
  if (!['boot', 'leave', 'return'].includes(note.event)
    || !['unknown', 'prior-leave', 'same-document', 'expired', 'invalid', 'unavailable'].includes(note.link)) return null;
  const nav = ['n', 'r', 'b'].includes(note.nav) ? note.nav : 'u';
  const age = Number.isFinite(note.age) ? Math.min(PWA_LEAVE_MAX_AGE_MS, Math.max(0, Math.round(note.age))) : 0;
  const payload = {
    k: 'render', p: 'pwa-lifecycle',
    v: typeof version === 'string' && /^index-[A-Za-z0-9_-]+\.js$/.test(version) ? version : 'dev',
    m: `pwa-lifecycle event=${note.event} link=${note.link} read=${marks(note.read)} post=${marks(note.post)} nav=${nav} disc=${bit(note.disc)} ret=${bit(note.ret)} cookie=${bit(note.cookie)}`,
    s: `doc=${docId(note.doc)} prior=${docId(note.prior?.d)} age=${age} policy=${typeof note.surface?.policy === 'string' && /^[amu][ndu]$/.test(note.surface.policy) ? note.surface.policy : 'uu'} priorRead=${marks(note.prior?.r)} priorPost=${marks(note.prior?.w)} mounted=${Number(note.mounted === true)} cover=${Number(note.cover === true)}`
      + (note.event !== 'leave' ? lifecycleSurfaceDetail(note.surface) : '')
      + (note.event === 'return' && typeof note.before === 'string' && note.before.length === 7
        && /^[ndu][bwltdou]{5}[ndau]$/.test(note.before)
        ? ` before=${note.before}` : ''),
  };
  // IDs, timestamps, ages and DOM geometry cannot generate new dedupe signatures.
  return { payload, signature: payload.m };
}

export function createPwaLifecycleReporter(send: (payload: NonNullable<ReturnType<typeof buildPwaLifecyclePayload>>['payload']) => unknown,
  version: unknown, now: () => number = Date.now, readSurface?: () => LifecycleSurface) {
  const gate = createClientErrorGate({ dedupeMs: 60_000, windowMs: 10 * 60_000, maxPerWindow: 6 });
  return (note: Note): void => {
    try {
      let built = buildPwaLifecyclePayload(note, version);
      if (!built || !gate.admit(built.signature, now())) return;
      // Read CSS/geometry only after the existing admission gate, never on
      // deduped/budget-exhausted events. Detail cannot alter the signature.
      if (note.event !== 'leave' && readSurface) built = buildPwaLifecyclePayload({ ...note, surface: readSurface() }, version);
      if (built) void Promise.resolve(send(built.payload)).catch(() => {});
    } catch { /* Observation must not affect startup or returning. */ }
  };
}

export function installPwaLifecycleEvidence(): void {
  try {
    if (typeof window === 'undefined') return;
    const host = window as unknown as { __pgyLifecycleEvidence7010?: EarlyEvidence; __pgyLifecycleEvidenceInstalled7010?: boolean;
      __pgyAccessVerified?: boolean; __pgyPageReturn?: boolean; __pgyCaptureReturnBefore?: () => void };
    const early = host.__pgyLifecycleEvidence7010;
    if (!early || host.__pgyLifecycleEvidenceInstalled7010) return;
    host.__pgyLifecycleEvidenceInstalled7010 = true;
    const cookieName = /^pgy-pwa-leave-v1-[sh]-\d{1,5}$/.test(early.cookieName) ? early.cookieName : '';
    const secure = cookieName.includes('-s-') ? '; Secure' : '';
    const readCookie = () => {
      const row = document.cookie.split(';').map(part => part.trim()).find(part => part.startsWith(cookieName + '='));
      return row ? row.slice(cookieName.length + 1) : '';
    };
    const consumeCookie = (raw: string) => {
      try {
        // Another tab can leave meanwhile. Never erase its newer record.
        if (cookieName && raw && readCookie() === raw) document.cookie = `${cookieName}=; Path=/; SameSite=Lax; Max-Age=0${secure}`;
      } catch { /* No retry, extra storage or startup dependency. */ }
    };
    let currentDoc = docId(early.doc), epoch = early.at;
    let hidden: { record: LeaveRecord; raw: string; written: string; before?: string } | null = null;
    // The HTML return handler calls this before changing classes or canvas colors.
    // Keep one sample on the matching in-memory departure only; repeated pageshow
    // and recursive release calls cannot overwrite it with already-repaired colors.
    host.__pgyCaptureReturnBefore = () => {
      if (hidden && hidden.before === undefined && document.visibilityState === 'visible') {
        hidden.before = captureResumeBeforeReturn();
      }
    };
    const freshDocumentId = () => {
      try {
        const bytes = new Uint8Array(6); window.crypto.getRandomValues(bytes);
        return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
      } catch { return 'none'; }
    };
    const rotateDiagnosticId = (now: number) => {
      if (!Number.isSafeInteger(epoch) || epoch <= 0 || now < epoch || now - epoch >= PWA_LEAVE_MAX_AGE_MS) {
        const next = freshDocumentId();
        // Even a broken/random-colliding source must not reuse an expired ID.
        currentDoc = next === currentDoc ? 'none' : next; epoch = now;
        early.doc = currentDoc; early.at = now;
      }
    };
    const mounted = () => host.__pgyAccessVerified === true && !!document.getElementById('root')?.childElementCount;
    const cover = () => !!document.getElementById('launch-cover');
    let version = 'dev';
    for (const script of document.querySelectorAll('script[src]')) {
      const match = script.getAttribute('src')?.match(/(?:^|\/)index-[A-Za-z0-9_-]+\.js$/);
      if (match) { version = match[0].replace(/^\//, ''); break; }
    }
    const report = createPwaLifecycleReporter(payload => window.fetch(CLIENT_ERROR_ENDPOINT, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), keepalive: true,
    }), version, Date.now, capturePwaLifecycleSurface);
    const note = (event: Note['event'], link: Link, prior?: LeaveRecord, cookie = early.cookie, before?: string) => {
      report({ event, link, doc: currentDoc, prior, read: early.read, post: early.post, nav: early.nav, disc: early.disc,
        ret: event === 'boot' ? early.ret : host.__pgyPageReturn === true ? '1' : '0', cookie,
        mounted: mounted(), cover: cover(), age: prior ? Date.now() - prior.t : 0, before });
    };
    rotateDiagnosticId(Date.now());
    const prior = early.cookie === 'u' ? { link: 'unavailable' as const } : parsePwaLeaveRecord(early.previous, Date.now());
    note('boot', prior.link, prior.record);
    consumeCookie(early.previous);
    early.previous = ''; // Do not retain a prior document's encoded ID in the window snapshot.
    const leave = () => {
      try {
        if (hidden || !mounted() || cover()) return;
        const now = Date.now(); rotateDiagnosticId(now);
        if (currentDoc === 'none') { note('leave', 'unavailable', undefined, 'u'); return; }
        const record: LeaveRecord = { v: 1, d: currentDoc, b: epoch, x: epoch + PWA_LEAVE_MAX_AGE_MS,
          t: now, r: marks(early.read), w: marks(early.post), m: 1 };
        const raw = encodeURIComponent(JSON.stringify(record));
        hidden = { record, raw, written: 'u' };
        try {
          if (cookieName) {
            // A late departure never grants this document ID another 24 hours.
            const seconds = Math.max(0, Math.floor((record.x - Date.now()) / 1000));
            document.cookie = `${cookieName}=${raw}; Path=/; SameSite=Lax; Max-Age=${seconds}${secure}`;
            hidden.written = readCookie() === raw ? '1' : '0';
          }
        } catch { /* Keep the in-memory same-document pair even when cookies fail. */ }
        note('leave', 'unknown', undefined, hidden.written);
      } catch { /* No UI mutation and no influence on original lifecycle handlers. */ }
    };
    const returned = () => {
      try {
        if (!hidden || document.visibilityState !== 'visible') return;
        const left = hidden; hidden = null;
        const now = Date.now();
        const activeId = now >= left.record.b && now < left.record.x && now >= epoch && now - epoch < PWA_LEAVE_MAX_AGE_MS;
        // Validate and rotate BEFORE reporting. Expiry carries neither the old
        // document ID nor a prior-ID link, even if the departure was recent.
        rotateDiagnosticId(now);
        if (activeId) note('return', 'same-document', left.record, left.written, left.before);
        else note('return', 'expired', undefined, left.written, left.before);
        consumeCookie(left.raw);
      } catch { /* Observation cannot hold up a resume. */ }
    };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leave(); else returned(); });
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', returned);
  } catch { /* A disabled/malformed observer never prevents startup. */ }
}
