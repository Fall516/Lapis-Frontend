type TimingRow = {
  name?: unknown; startTime?: unknown; responseEnd?: unknown; duration?: unknown;
  transferSize?: unknown; encodedBodySize?: unknown; requestStart?: unknown; responseStart?: unknown;
};
type BootTimes = Record<string, unknown>;
export type NavVisibility = { h: 0 | 1 | 2; s: number; b: number; f: number };

// 与 reloadRecovery.ts 写入方同一键（合同测试核对）。
export const NAV_VISIBILITY_KEY = 'pgy-nav-visible-v1';
// 旧页面在 replace/reload 前写下发起时刻；新页面的 timeOrigin 就是这次导航起点，相差几秒内才是同一次导航。
const NAV_VISIBILITY_MATCH_MS = 5000;
const offset = (value: number) => Math.min(999999, Math.max(-999999, Math.round(value)));
// f=最后一次回前台之前累计的前台毫秒：从未隐藏必为 0；回来过则不超过发起→回来的间隔；最后是隐藏时只要非负。
// 巡检 scripts/startup-stall-audit.mjs 用同一规则。
function navForegroundValid(h: unknown, sinceStart: number, f: unknown): boolean {
  if (!Number.isSafeInteger(f) || (f as number) < 0) return false;
  return h === 0 ? f === 0 : h === 1 ? (f as number) <= sinceStart : true;
}

/** 旧页面导航进行中的可见性戳 → 相对本页导航起点的毫秒偏移；任何不符一律 null（不报）。 */
export function readNavVisibility(raw: string | null | undefined, timeOrigin: number): NavVisibility | null {
  try {
    if (typeof raw !== 'string' || raw.length > 128 || !Number.isFinite(timeOrigin)) return null;
    const row = JSON.parse(raw);
    if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).sort().join(',') !== 'b,f,h,s,v'
      || row.v !== 1 || ![0, 1, 2].includes(row.h) || !Number.isSafeInteger(row.s) || !Number.isSafeInteger(row.b)
      || row.b < row.s || Math.abs(row.s - timeOrigin) > NAV_VISIBILITY_MATCH_MS || !navForegroundValid(row.h, row.b - row.s, row.f)) return null;
    return { h: row.h, s: offset(row.s - timeOrigin), b: offset(row.b - timeOrigin), f: Math.min(999999, row.f) };
  } catch { return null; }
}

const ms = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0
  ? Math.min(999999, Math.round(value)) : -1;
const kb = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0
  ? Math.min(999999, Math.ceil(value / 1024)) : -1;
// clientErrorReport.ts 与服务端 clientErrorLog.ts 都把 s 截到 220 字；巡检对 ≥220 字的行不采信末尾字段。
const DETAIL_MAX = 220;
const NAV_PHASES = ['fetchStart', 'domainLookupStart', 'domainLookupEnd', 'connectStart', 'connectEnd',
  'secureConnectionStart', 'requestStart', 'responseStart'] as const;

const hopProtocol = (value: unknown) => {
  if (typeof value !== 'string' || !value) return 'u';
  const name = value.toLowerCase();
  return /^http\/1\.[01]$/.test(name) ? 'h1' : name === 'h2' || name === 'h2c' ? 'h2' : /^h3(?:-\d{1,3})?$/.test(name) ? 'h3' : 'o';
};

/** np=fetch,dnsStart,dnsEnd,connStart,connEnd,tlsStart,reqStart,respStart,proto,reuse
 * for the document request, ms from the navigation entry's startTime. Without
 * Navigation Timing L2 phase fields there is no np at all (old rows unchanged).
 * reuse: Navigation/Resource Timing set domainLookup* and connect* to fetchStart
 * when a persistent connection is reused, so r = connectStart===connectEnd===fetchStart
 * on raw values; n = a setup interval was recorded; u = missing/out of order or
 * any other shape. r means "no setup interval recorded": over a real network a
 * new connection costs at least one round trip, but on localhost it may not. */
function navigationPhases(navigation: BootTimes): string | null {
  if (typeof navigation.fetchStart !== 'number' || typeof navigation.requestStart !== 'number'
    || typeof navigation.responseStart !== 'number') return null;
  const base = typeof navigation.startTime === 'number' && Number.isFinite(navigation.startTime) ? navigation.startTime : 0;
  const raw = NAV_PHASES.map(key => typeof navigation[key] === 'number' ? (navigation[key] as number) - base : NaN);
  const [fetch, dnsStart, dnsEnd, connStart, connEnd, , reqStart, respStart] = raw;
  const chain = [fetch, dnsStart, dnsEnd, connStart, connEnd, reqStart, respStart];
  const ordered = chain.every((value, i) => Number.isFinite(value) && value >= 0 && (i === 0 || chain[i - 1] <= value));
  const reuse = !ordered ? 'u' : connStart === connEnd ? (connStart === fetch ? 'r' : 'u') : 'n';
  return ` np=${raw.map(ms).join(',')},${hopProtocol(navigation.nextHopProtocol)},${reuse}`;
}

/** One existing pageshow report, not a new request. Raw resource names never
 * leave this function; rj carries only an opaque hash of the validated asset path.
 * js/css = start,duration,end,transferKB,encodedKB of the last completed asset
 * before module evaluation. Zero transfer is observed, not labelled a cache hit.
 * gap is the interval from that asset to module entry, not measured CPU time.
 * rj = path hash,requestStart,responseStart for the selected JS. Combined with
 * js start/end these separate pre-request, response waiting and body transfer.
 * Missing/inconsistent phases stay unknown; these are not server CPU timings. */
export function buildPwaStartupDetail(boot: BootTimes, navigation: BootTimes | undefined,
  resources: readonly TimingRow[], origin: string, nav?: NavVisibility | null): string | null {
  const moduleAt = boot.module;
  if (typeof moduleAt !== 'number' || !Number.isFinite(moduleAt) || moduleAt < 0) return null;
  let js: TimingRow | undefined, css: TimingRow | undefined, jsPath = '';
  for (const row of resources) {
    if (!row || typeof row.name !== 'string' || typeof row.responseEnd !== 'number'
      || !Number.isFinite(row.responseEnd) || row.responseEnd <= 0 || row.responseEnd > moduleAt) continue;
    let url: URL;
    try { url = new URL(row.name); } catch { continue; }
    if (url.origin !== origin || !/^\/assets\/[A-Za-z0-9_-]+\.(?:js|css)$/.test(url.pathname)) continue;
    if (url.pathname.endsWith('.js')) {
      if (!js || row.responseEnd > (js.responseEnd as number)) { js = row; jsPath = url.pathname; }
    } else if (!css || row.responseEnd > (css.responseEnd as number)) css = row;
  }
  // Timing buffers can be absent or cleared. Keep the original geometry report
  // rather than replacing it with a resource summary with no usable evidence.
  if (!js && !css) return null;
  const asset = (row?: TimingRow) => [ms(row?.startTime), ms(row?.duration), ms(row?.responseEnd),
    kb(row?.transferSize), kb(row?.encodedBodySize)].join(',');
  const last = Math.max(typeof js?.responseEnd === 'number' ? js.responseEnd : -1,
    typeof css?.responseEnd === 'number' ? css.responseEnd : -1);
  // FNV-1a identifies a public release asset without transmitting its URL,
  // query, fragment or raw basename. It is a diagnostic hint, not identity proof.
  let hash = 0x811c9dc5;
  for (let i = 0; i < jsPath.length; i++) hash = Math.imul(hash ^ jsPath.charCodeAt(i), 0x01000193);
  const ordered = js && typeof js.startTime === 'number' && Number.isFinite(js.startTime) && js.startTime >= 0
    && typeof js.requestStart === 'number' && Number.isFinite(js.requestStart)
    && typeof js.responseStart === 'number' && Number.isFinite(js.responseStart)
    && js.startTime <= js.requestStart && js.requestStart <= js.responseStart
    && js.responseStart <= (js.responseEnd as number);
  const phases = js ? ` rj=${(hash >>> 0).toString(16).padStart(8, '0')},${ordered ? ms(js.requestStart) : -1},${ordered ? ms(js.responseStart) : -1}` : '';
  const detail = 'bt=' + ['head', 'mode', 'body', 'access', 'module', 'styles', 'commit'].map(key => ms(boot[key])).join(',')
    + ' nt=' + ['responseStart', 'responseEnd', 'domInteractive'].map(key => ms(navigation?.[key])).join(',')
    + ` js=${asset(js)} css=${asset(css)} gap=${last < 0 ? -1 : ms(moduleAt - last)}` + phases
    // nv=h,s,b,f 放在原有字段最后：被 220 字截断时先丢它，巡检对接近上限的行不采信。
    + (nav ? ` nv=${nav.h},${nav.s},${nav.b},${nav.f}` : '');
  // np 接在其后且只整段追加：放不进 220 字就不带，nv 与前面字段逐字不变。
  const network = navigation ? navigationPhases(navigation) : null;
  return network && detail.length + network.length < DETAIL_MAX ? detail + network : detail;
}

function consumeNavVisibility(): NavVisibility | null {
  try {
    const raw = sessionStorage.getItem(NAV_VISIBILITY_KEY);
    if (raw === null) return null;
    sessionStorage.removeItem(NAV_VISIBILITY_KEY);
    return readNavVisibility(raw, performance.timeOrigin);
  } catch { return null; }
}

export function capturePwaStartupDetail(): string | null {
  try {
    const boot = (window as unknown as { __pgyBootTimes?: BootTimes }).__pgyBootTimes;
    if (!boot || typeof performance.getEntriesByType !== 'function') return null;
    return buildPwaStartupDetail(boot,
      performance.getEntriesByType('navigation')[0] as unknown as BootTimes | undefined,
      performance.getEntriesByType('resource'), location.origin, consumeNavVisibility());
  } catch { return null; }
}
