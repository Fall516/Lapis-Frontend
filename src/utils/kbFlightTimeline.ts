// 一〇一七批·B6「输入框上飞消失再回来」只读诊断：飞行时间线。
//
// 背景：服务器 kind=kb 一夜 21 笔 open-gap-transit（ih=vh=439、vt=373、ds=bp=435、inset=0），
// 单帧快照无法裁决「这一帧 fixed 的输入框在屏幕哪儿」——同一组数既能解释「被推出屏幕顶」
// （视觉视口独立平移，H1），也能解释「已跟随可视带」（H2，八二五〇补 −373 沉进键盘的那次）。
// 本模块在黑匣子命中 open-gap-transit（过既有闸后）时，用 rAF 逐帧采 1.2s 几何，按同一
// correlation id + 序号拆成多条 kind=kb 上报（服务端零改动：每条 m≤200、s≤220，最多 5 条，
// 加上原异常 1 条与 600ms 迟发复查 1 条，单 IP 每分钟 10 条的服务端限频内仍有余量）。
// 命中后同时「武装下一次聚焦」：下一次点输入框从 focus 起就开采，能拍到完整飞行弧线。
//
// 红线（一八六〇黑匣子同款）：只读旁路——不写任何样式/滚动/类名、不改 kbPad；每帧只读
// 几个 rect；任何异常吞掉；每会话滚动一小时最多 3 次采样；node 测试环境无 window 自然静默。
// ?kbdebug=1（或本机 localStorage pgy-kbdebug-v1=1）时额外在屏幕左上叠一块 pointer-events:none
// 的数值浮层，供用户录屏对照（浮层本身是 fixed，录屏里它的位置也说明 fixed 是否被推走）。

export const KB_TIMELINE_DURATION_MS = 1200;
export const KB_TIMELINE_MAX_PER_HOUR = 3;
export const KB_TIMELINE_WINDOW_MS = 60 * 60000;
export const KB_TIMELINE_MAX_FRAMES = 45;
export const KB_TIMELINE_MAX_CHUNKS = 5;
const M_MAX = 200;
const S_MAX = 220;
const DEBUG_KEY = 'pgy-kbdebug-v1';

export type KbTimelinePayload = { k: 'kb'; m: string; s: string; p: string; v: string };
export type KbTimelinePoster = (payload: KbTimelinePayload) => void;

/** 一帧几何（全是整数）。t=距采样起点毫秒。 */
export type KbTimelineFrame = {
  t: number;
  ih: number; vh: number; vt: number; pt: number; // innerHeight / vv.height / vv.offsetTop / vv.pageTop
  sy: number; hh: number;                          // window.scrollY / html 实高
  ct: number; cb: number; tb: number;              // composer top/bottom、textarea bottom（布局坐标）
  kp: number;                                      // composer 实际 style.bottom（已提交 kbPad，px）
  g: number; sh: number;                           // 收缩门 0/1、壳高变量
  rs: number; rc: number;                          // 本会话累计 restoreOuterViewportPan / forceVisualViewportReclamp 次数
};

const FRAME_KEYS: (keyof KbTimelineFrame)[] = ['t', 'ih', 'vh', 'vt', 'pt', 'sy', 'hh', 'ct', 'cb', 'tb', 'kp', 'g', 'sh', 'rs', 'rc'];
/** 帧编码的字段顺序（写进第 1 条上报头，服务器侧解读不用猜）。 */
export const KB_TIMELINE_FIELDS = FRAME_KEYS.join(',');

/** 会话内滚动窗口限频（纯函数工厂，供测试）。 */
export function createKbTimelineLimiter(max = KB_TIMELINE_MAX_PER_HOUR, windowMs = KB_TIMELINE_WINDOW_MS) {
  const hits: number[] = [];
  return {
    admit(now: number): boolean {
      while (hits.length && now - hits[0] >= windowMs) hits.shift();
      if (hits.length >= max) return false;
      hits.push(now);
      return true;
    },
    count(now: number): number {
      while (hits.length && now - hits[0] >= windowMs) hits.shift();
      return hits.length;
    },
  };
}

export function encodeKbFrame(f: KbTimelineFrame): string {
  return FRAME_KEYS.map((k) => String(Math.round(Number(f[k]) || 0))).join(',');
}

/** 去掉与上一保留帧（除 t 外）完全相同的帧；首末帧必留；超上限时均匀抽样且保留末帧。 */
export function compactKbFrames(frames: KbTimelineFrame[], maxFrames = KB_TIMELINE_MAX_FRAMES): KbTimelineFrame[] {
  const kept: KbTimelineFrame[] = [];
  let lastSig = '';
  frames.forEach((f, i) => {
    const sig = FRAME_KEYS.filter((k) => k !== 't').map((k) => Math.round(Number(f[k]) || 0)).join(',');
    if (sig !== lastSig || i === frames.length - 1) kept.push(f);
    lastSig = sig;
  });
  if (kept.length <= maxFrames) return kept;
  const out: KbTimelineFrame[] = [];
  for (let i = 0; i < maxFrames; i++) out.push(kept[Math.round((i * (kept.length - 1)) / (maxFrames - 1))]);
  return out;
}

/**
 * 拆条：第 1 条 m 头带 trigger 与字段表，其余 m/s 尽量塞满帧串（帧以 ';' 分隔、绝不跨条截断）。
 * 每条 m=`kb-tl <cid> <seq>/<total> …`，签名各不相同，不会被服务端 10 分钟同签名合并吞掉。
 */
export function chunkKbTimeline(input: { cid: string; trigger: string; frames: KbTimelineFrame[]; version: string; maxChunks?: number }): KbTimelinePayload[] {
  const maxChunks = Math.max(1, input.maxChunks ?? KB_TIMELINE_MAX_CHUNKS);
  const encoded = input.frames.map(encodeKbFrame);
  type Draft = { head: string; m: string[]; s: string[] };
  const drafts: Draft[] = [];
  let i = 0;
  const totalPlaceholder = '9/9 '; // 序号位宽固定（≤9 条），先按最长占位算长度
  while (i < encoded.length && drafts.length < maxChunks) {
    const first = drafts.length === 0;
    const head = `kb-tl ${input.cid} ${totalPlaceholder}${first ? `${input.trigger.slice(0, 24)} f=${KB_TIMELINE_FIELDS} ` : ''}`;
    const d: Draft = { head, m: [], s: [] };
    let mLen = head.length;
    while (i < encoded.length && mLen + encoded[i].length + 1 <= M_MAX) { d.m.push(encoded[i]); mLen += encoded[i].length + 1; i++; }
    let sLen = 0;
    while (i < encoded.length && sLen + encoded[i].length + 1 <= S_MAX) { d.s.push(encoded[i]); sLen += encoded[i].length + 1; i++; }
    if (!d.m.length && !d.s.length) break;
    drafts.push(d);
  }
  const total = drafts.length;
  const dropped = encoded.length - i;
  return drafts.map((d, idx) => ({
    k: 'kb' as const,
    m: (d.head.replace(totalPlaceholder, `${idx + 1}/${total}${idx === total - 1 && dropped > 0 ? '+' : ''} `) + d.m.join(';')).slice(0, M_MAX),
    s: d.s.join(';').slice(0, S_MAX),
    p: 'chat-kb-timeline',
    v: input.version.slice(0, 80),
  }));
}

// ── 运行态（模块级＝每会话） ───────────────────────────────────────────────────

let limiter = createKbTimelineLimiter();
let running = false;
let armedForNextFocus = false;
let restoreCalls = 0;
let reclampCalls = 0;

/** keyboardViewport.ts 的两处视口动作调用点自增（只计数，供时间线看「回来」是不是我们拉的）。 */
export function noteKbViewportAction(kind: 'restore' | 'reclamp'): void {
  if (kind === 'restore') restoreCalls += 1; else reclampCalls += 1;
}

// keyboardViewport.ts 零 import（测试 vm 沙箱整文件执行），经 globalThis 软挂计数口。
try {
  (globalThis as { __pgyKbViewportAction?: (k: 'restore' | 'reclamp') => void }).__pgyKbViewportAction = noteKbViewportAction;
} catch { /* 冻结的全局对象：诊断计数缺席即可 */ }

export function isKbDebugEnabled(): boolean {
  try {
    const q = new URLSearchParams(window.location.search).get('kbdebug');
    if (q === '1') { try { window.localStorage.setItem(DEBUG_KEY, '1'); } catch { /* 隐私模式 */ } return true; }
    if (q === '0') { try { window.localStorage.removeItem(DEBUG_KEY); } catch { /* 隐私模式 */ } return false; }
    return window.localStorage.getItem(DEBUG_KEY) === '1';
  } catch {
    return false;
  }
}

function px(value: string | null | undefined): number {
  const n = parseFloat(String(value || ''));
  return Number.isFinite(n) ? Math.round(n) : 0;
}

/** 读一帧（DOM 只读）。 */
export function readKbTimelineFrame(t0: number, now: number): KbTimelineFrame {
  const vv = window.visualViewport;
  const root = document.documentElement;
  const composer = document.querySelector<HTMLElement>('.chat-composer-overlay');
  const textarea = document.querySelector<HTMLElement>('.chat-textarea');
  const cr = composer?.getBoundingClientRect();
  return {
    t: Math.round(now - t0),
    ih: Math.round(window.innerHeight || 0),
    vh: Math.round(vv?.height || 0),
    vt: Math.round(vv?.offsetTop || 0),
    pt: Math.round(vv?.pageTop || 0),
    sy: Math.round(window.scrollY || 0),
    hh: Math.round(root.getBoundingClientRect().height),
    ct: Math.round(cr?.top || 0),
    cb: Math.round(cr?.bottom || 0),
    tb: Math.round(textarea?.getBoundingClientRect().bottom || 0),
    kp: px(composer?.style.bottom),
    g: root.classList.contains('kb-shrunk-world') ? 1 : 0,
    sh: px(root.style.getPropertyValue('--kb-shrunk-shell-height')),
    rs: restoreCalls,
    rc: reclampCalls,
  };
}

function paintDebug(el: HTMLElement | null, f: KbTimelineFrame, cid: string): void {
  if (!el) return;
  el.textContent = `kb ${cid} t=${f.t}\nih=${f.ih} vh=${f.vh} vt=${f.vt} pt=${f.pt}\nsy=${f.sy} hh=${f.hh} g=${f.g} sh=${f.sh}\nct=${f.ct} cb=${f.cb} tb=${f.tb} kp=${f.kp}\nrs=${f.rs} rc=${f.rc}`;
}

function mountDebug(): HTMLElement | null {
  try {
    const el = document.createElement('pre');
    el.setAttribute('data-kb-debug', '1');
    el.style.cssText = 'position:fixed;left:4px;top:4px;z-index:2147483647;margin:0;padding:3px 5px;font:10px/1.25 monospace;color:#7CFC9A;background:rgba(0,0,0,.72);border-radius:4px;pointer-events:none;white-space:pre;';
    document.body.appendChild(el);
    return el;
  } catch {
    return null;
  }
}

export type KbTimelineDeps = {
  now?: () => number;
  raf?: (cb: () => void) => unknown;
  read?: (t0: number, now: number) => KbTimelineFrame;
  debug?: boolean;
  version?: string;
  /** 仅本机浮层：不占限频、不上报（?kbdebug=1 下每次聚焦都看得到逐帧数值）。 */
  local?: boolean;
};

/**
 * 启动一次 1.2s 采样。返回是否真的启动（限频/单飞/无环境 → false）。
 * 结束时把帧压缩、拆条交 poster；poster 抛错静默。
 */
export function startKbFlightTimeline(trigger: string, poster: KbTimelinePoster | null, deps: KbTimelineDeps = {}): boolean {
  try {
    if ((!poster && !deps.local) || running) return false;
    if (typeof window === 'undefined' && !deps.read) return false;
    const now = deps.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    const wall = Date.now();
    if (!deps.local && !limiter.admit(wall)) return false;
    const raf = deps.raf ?? ((cb: () => void) => window.requestAnimationFrame(cb));
    const read = deps.read ?? readKbTimelineFrame;
    const debug = deps.debug ?? isKbDebugEnabled();
    if (deps.local && !debug) return false;
    const cid = (wall % 1679616).toString(36).padStart(4, '0');
    const t0 = now();
    const frames: KbTimelineFrame[] = [];
    const hud = debug ? mountDebug() : null;
    running = true;
    const finish = () => {
      running = false;
      try { hud?.remove(); } catch { /* 已卸 */ }
      if (deps.local || !poster) return;
      try {
        const payloads = chunkKbTimeline({ cid, trigger, frames: compactKbFrames(frames), version: deps.version ?? 'dev' });
        for (const p of payloads) poster(p);
      } catch { /* 观测层绝不打扰键盘主链路 */ }
    };
    const step = () => {
      try {
        const t = now();
        const f = read(t0, t);
        frames.push(f);
        paintDebug(hud, f, cid);
        if (t - t0 >= KB_TIMELINE_DURATION_MS || frames.length >= 400) { finish(); return; }
        raf(step);
      } catch {
        finish();
      }
    };
    raf(step);
    return true;
  } catch {
    running = false;
    return false;
  }
}

/** 黑匣子命中 open-gap-transit 后调用：立即采一次，并武装「下一次聚焦」再采一次。 */
export function onKbTransitAnomaly(poster: KbTimelinePoster | null, deps: KbTimelineDeps = {}): boolean {
  armedForNextFocus = true;
  return startKbFlightTimeline('transit', poster, deps);
}

/** ChatWindow 输入框 onFocus 调用：已武装时消耗武装并开采上报（同受每小时 3 次限频）；未武装时仅 kbdebug 浮层。 */
export function onKbComposerFocus(poster: KbTimelinePoster | null, deps: KbTimelineDeps = {}): boolean {
  if (!armedForNextFocus) {
    // 未武装：仅 ?kbdebug=1 时开一轮本机浮层（不上报、不占限频）。
    return startKbFlightTimeline('local', null, { ...deps, local: true });
  }
  armedForNextFocus = false;
  return startKbFlightTimeline('focus', poster, deps);
}

/** 测试专用：重置会话态。 */
export function __resetKbTimelineForTest(): void {
  limiter = createKbTimelineLimiter();
  running = false;
  armedForNextFocus = false;
  restoreCalls = 0;
  reclampCalls = 0;
}

/** 测试专用：读武装态。 */
export function __kbTimelineArmedForTest(): boolean {
  return armedForNextFocus;
}
