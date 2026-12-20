import { createClientErrorGate, CLIENT_ERROR_ENDPOINT } from './clientErrorReport.ts';
import { onKbComposerFocus, onKbTransitAnomaly } from './kbFlightTimeline.ts';

export type KbBoxEvent = Record<string, number | string>;

/**
 * 一八六〇批：键盘位移黑匣子。本窗车道（键盘/输入框/位移）的真机问题始终卡在
 * 「用户只有截图、没有数字」——缝隙到底几像素、是视口顶平移还是盒平移还是内层
 * 滚动残留，截图看不出来，每轮都在猜。这里在 ChatWindow 键盘机芯的稳定采样帧
 * 上（翻转帧/96ms 静默帧，每次键盘会话只有几笔）记一份纯几何快照进 localStorage
 * 环形账本；体检页给一张「给 AI 看的尺子」卡。下次用户说「还有缝」，读数即可
 * 定位。红线：只读旁路——绝不影响键盘行为，记录失败静默吞掉；只存几何数字，
 * 零聊天内容零隐私。
 *
 * 二八二〇批：异常帧自动回传。用户 08-13 悬浮球复报截图的像素取证坐实了两件事：
 * ①真机上 UA 内层滚动把整页顶了约一个键盘高、画布没补偿（缝隙露纯色的机械成因）；
 * ②用户复测时挂着「有新版本啦」横幅＝跑的还是旧包——「修好了没」永远隔着一层
 * 换包不确定性，而黑匣子躺在设备 localStorage 里，AI 隔着服务器读不到。这里把
 * 「几何明显不对劲」的帧（开态稳定后仍有未补偿平移/可见大缝/翻转弧过冲、关态稳定
 * 后残留平移）经既有设备错误回传通道（/api/client-error，七八〇批）节流上报，
 * kind='kb'。载荷只有几何数字+事件相+包版本，与本机账本同一份数据，零聊天内容。
 * 同 kind 十分钟去重、滚动三十分钟最多三笔；上报失败静默。node 测试环境无 window
 * 时解析不出投递函数，整条旁路天然静默。
 */
const STORAGE_KEY = 'pgy-kb-blackbox-v1';
const MAX_EVENTS = 48;

type BoxStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): BoxStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function decodeKbBoxEvents(raw: string | null | undefined): KbBoxEvent[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((e) => e && typeof e === 'object' && !Array.isArray(e)).slice(-MAX_EVENTS);
  } catch {
    return [];
  }
}

export function readKbBoxEvents(storage: BoxStorage | null = defaultStorage()): KbBoxEvent[] {
  if (!storage) return [];
  try {
    return decodeKbBoxEvents(storage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

/** 事件签名（不含时间戳）：连续重复的稳定帧只记第一笔，账本留给真变化。 */
function signatureOf(e: KbBoxEvent): string {
  const { t: _t, ...rest } = e;
  return JSON.stringify(rest);
}

export function recordKbBoxEvent(
  event: KbBoxEvent,
  storage: BoxStorage | null = defaultStorage(),
  poster?: KbAnomalyPoster | null,
): void {
  if (!storage) return;
  try {
    const events = decodeKbBoxEvents(storage.getItem(STORAGE_KEY));
    const last = events[events.length - 1];
    if (last && signatureOf(last) === signatureOf(event)) return;
    // 回传在追加前判定：此刻 events 恰是「本帧之前」的账本（翻转弧要对照上一笔
    // flip-open）。相邻同签名帧已在上一行被去重拦下，天然不会重复上报。
    maybeReportKbBoxAnomaly(event, events, poster);
    events.push({ ...event, t: Date.now() });
    storage.setItem(STORAGE_KEY, JSON.stringify(events.slice(-MAX_EVENTS)));
  } catch {
    // 黑匣子绝不反噬键盘主链路：配额/隐私模式写失败=静默放弃这一笔。
  }
}

export function clearKbBoxEvents(storage: BoxStorage | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    // 清不掉就留着，无害。
  }
}

// ── 二八二〇批：异常帧判定与节流回传 ────────────────────────────────────────

export type KbBoxAnomaly = { kind: string; detail: string };
export type KbAnomalyPoster = (payload: Record<string, string>) => void;

function num(e: KbBoxEvent, key: string): number {
  const v = e[key];
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0;
}

function compactEvent(e: KbBoxEvent): string {
  const keys = ['k', 'inset', 'gap', 'vt', 'bp', 'ds', 'lbp', 'lip', 'vh', 'ih'];
  return keys.map((k) => `${k}=${typeof e[k] === 'number' ? Math.round(e[k] as number) : String(e[k] ?? '')}`).join(' ');
}

/**
 * 纯函数：这一帧几何算不算「明显不对劲」。阈值取自真机像素取证的量级
 * （悬浮球截图：内层滚动≈380px 未补偿；辅助条纯色带≈100pt），报警线远低于
 * 病态值、远高于安全区/取整噪音：
 * - open-pan-uncompensated：开态稳定帧上文档/盒平移比画布补偿账多 ≥48px——
 *   壁纸画布必露底色（缝隙露纯色的机械成因本体）。
 * - open-gap：开态稳定帧缝隙估算 |gap|≥60px——输入卡悬空（正）或被键盘压住（负）。
 * - flip-arc：稳定帧终值与本会话翻转帧起步值差 ≥120px——「升过头再跌回」的
 *   三段跳弧线（预抬/记忆骑错世界的实锤形态）。
 * - close-residual：关态稳定帧仍有 ≥24px 的顶移/盒移/滚动残留——归零没生效，
 *   「收起后整页上移不回位」的直接证据。
 */
// 四八六〇批：世界门尾巴——gw（四五一〇 kb-shrunk-world 门本帧开否）/bl（门的基线
// 输入）在场就随异常报文出。12:08Z 真机 open-gap「ih=570 vv顶+高=619」跨世界混合帧
// 光看几何无法归因（门开了没治住？账拍在门生效前？基线记错门根本没开？），这两个
// 读数直接回答。缺席（旧包账/非 ChatWindow 采样）诚实不填，报文与旧形状逐字节一致。
// 五三九〇批续尾：sh＝本帧真箍上屏的收缩世界壳高。gw/bl 回答「门开没开、基线对不对」，
// sh 回答「门开了，箍到哪」——14:32Z 那笔浅收缩账（ih=717 vt=95 vh=377 gw=1）若当时
// 带 sh，一眼就是 sh=717>vt+vh=472＝壳没箍到键盘顶沿，不必再靠迟发探针 ib 反推。
// 缺席（旧包账/非 ChatWindow 采样）诚实不填，报文与旧形状逐字节一致。
function worldGateTail(e: KbBoxEvent): string {
  const gw = typeof e.gw === 'number' ? ` gw=${e.gw}` : '';
  const bl = typeof e.bl === 'number' ? ` bl=${Math.round(e.bl as number)}` : '';
  const sh = typeof e.sh === 'number' ? ` sh=${Math.round(e.sh as number)}` : '';
  return `${gw}${bl}${sh}`;
}

export function detectKbBoxAnomaly(event: KbBoxEvent, previous: KbBoxEvent[]): KbBoxAnomaly | null {
  const k = String(event.k || '');
  if (k === 'settle-open') {
    const uncompensated = Math.max(num(event, 'ds') - num(event, 'lip'), num(event, 'bp') - num(event, 'lbp'));
    if (uncompensated >= 48) return { kind: 'open-pan-uncompensated', detail: `${compactEvent(event)}${worldGateTail(event)}` };
    if (Math.abs(num(event, 'gap')) >= 60) {
      // 五〇一〇批：跨世界混合帧单列 kind。12:08Z 真机账 vt+vh=619 > ih=570＝视觉视口底
      // 超出布局视口的物理不可能几何——iOS 收缩 ICB 时 innerHeight 与 visualViewport 分步
      // 更新（可隔多帧），settle 96ms 静默不足以等齐，账面读数跨新旧两个世界。此形态与
      // 稳定病帧走同一个 open-gap 名额（回传闸 admit 键=kind，同类十分钟一笔）——过渡
      // 噪音占坑，其后十分钟内真常驻帧被静默吞＝观测盲区。单列 kind 配额即分离，且下笔
      // 账自带「过渡帧 vs 稳定帧」分诊。24px 余量与 close-residual/探针带外判定同一噪声线
      // （安全区/取整），ih 缺席或非正不判（诚实缺席纪律）。
      const ih = num(event, 'ih');
      const transit = ih > 0 && (num(event, 'vt') + num(event, 'vh')) - ih >= 24;
      return { kind: transit ? 'open-gap-transit' : 'open-gap', detail: `${compactEvent(event)}${worldGateTail(event)}` };
    }
    for (let i = previous.length - 1; i >= 0 && i >= previous.length - 6; i -= 1) {
      const p = previous[i];
      if (String(p.k) === 'flip-close' || String(p.k) === 'settle-close') break;
      if (String(p.k) === 'flip-open') {
        if (Math.abs(num(event, 'inset') - num(p, 'inset')) >= 120) {
          return { kind: 'flip-arc', detail: `flip.inset=${num(p, 'inset')} ${compactEvent(event)}` };
        }
        break;
      }
    }
    return null;
  }
  if (k === 'settle-close') {
    const residual = Math.max(num(event, 'vt'), num(event, 'bp'), num(event, 'ds'));
    if (residual >= 24) return { kind: 'close-residual', detail: compactEvent(event) };
  }
  // 三七一〇批：迟发复查帧（关闭 500ms 后现量）。稳定帧的 close-residual 抓的是
  // 「修复动作之前」的瞬态——归零若已生效它照样报警，分不清「已修好」与「真常驻」。
  // late-close 在所有修复窗之后取样：此刻仍 ≥24 ＝前三发全部失效的常驻残留，单列
  // 一类回传，让「迟发第四发有没有救回来」在遥测里可直读。
  if (k === 'late-close') {
    const residual = Math.max(num(event, 'vt'), num(event, 'bp'), num(event, 'ds'));
    if (residual >= 24) return { kind: 'close-residual-late', detail: compactEvent(event) };
  }
  // 四二四〇批：开态迟发复查帧（异常 settle-open 600ms 后再看一眼）。稳定帧上的
  // open-gap / open-pan-uncompensated 分不清两种身份：三〇四〇型 WebKit 停摆谎言帧
  // （下一帧自愈，用户至多感到一顿）vs 真常驻双重补偿（视口平移+内层滚动各吃掉一个
  // 键盘高、stage 锚定据此把垫高归零，输入框滑出可视带＝盲打）。真机 0813 09:1xZ
  // 双账（open-gap inset=0 vt=ds=435 vh=ih=377）正是待判样本。判据用焦点输入件
  // 底缘 ib 对可视带 [vt, vt+vh]（同为布局视口坐标）：仍在带外 ≥24px＝常驻实锤，
  // 单列一类上报；已归位＝谎言帧，静默不添噪音。ib 缺席（采样作废）不报。
  if (k === 'late-open') {
    const bandTop = num(event, 'vt');
    const bandBottom = bandTop + num(event, 'vh');
    const ib = num(event, 'ib');
    if (ib > 0 && (bandTop - ib >= 24 || ib - bandBottom >= 24)) {
      // 四四八〇批：mp（收缩参在否）随报文出——mp=1 旧缓存壳（过渡期预期）/ mp=0 真回归（升级处理）。
      // 四八六〇批：gw 尾巴同出（探针帧带 gw 不带 bl——基线是 ChatWindow 内部账，探针读不到，诚实缺席）。
      const mpPart = typeof event.mp === 'number' ? ` mp=${event.mp}` : '';
      return { kind: 'open-input-lost-late', detail: `${compactEvent(event)} ib=${ib}${mpPart}${worldGateTail(event)}` };
    }
  }
  return null;
}

// 同 kind 十分钟只放行一笔、滚动三十分钟全部 kind 合计最多三笔——比错误通道更紧：
// 几何异常在坏世界里每次开合键盘都会复现，放开必刷屏。
let anomalyGate: ReturnType<typeof createClientErrorGate> | null = null;

function kbBundleVersion(): string {
  // 与 clientErrorReport.detectAppVersion 同法但独立实现（那边是模块私有；这里
  // 只要能把「异常发生在哪个包」带回来，报错车道的缓存变量不值得为此改导出面）。
  try {
    const scripts = document.querySelectorAll('script[src]');
    for (const s of scripts) {
      const m = (s as HTMLScriptElement).src.match(/index-[A-Za-z0-9_-]+\.js/);
      if (m) return m[0];
    }
  } catch { /* dev/异常环境 */ }
  return 'dev';
}

function defaultKbPoster(): KbAnomalyPoster | null {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') return null;
  return (payload) => {
    void window.fetch(CLIENT_ERROR_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => { /* 报不出去就算了 */ });
  };
}

/**
 * 异常帧节流回传（只读旁路的旁路：任何异常都被吞掉，绝不反噬记录主链路）。
 * 载荷走七八〇批设备错误通道的同一字段形状：kind='kb'，m=异常类别+本帧几何，
 * s=之前最近三笔事件（还原弧线上下文），v=入口包名（治「复测的是旧包」盲区）。
 */
export function maybeReportKbBoxAnomaly(
  event: KbBoxEvent,
  previous: KbBoxEvent[],
  poster: KbAnomalyPoster | null = defaultKbPoster(),
  now = Date.now(),
): void {
  try {
    if (!poster) return;
    const anomaly = detectKbBoxAnomaly(event, previous);
    if (!anomaly) return;
    if (!anomalyGate) anomalyGate = createClientErrorGate({ dedupeMs: 10 * 60000, windowMs: 30 * 60000, maxPerWindow: 3 });
    if (!anomalyGate.admit(`kb|${anomaly.kind}`, now)) return;
    poster({
      k: 'kb',
      m: `${anomaly.kind} ${anomaly.detail}`.slice(0, 200),
      s: previous.slice(-3).map(compactEvent).join(' | ').slice(0, 220),
      p: 'chat-kb-blackbox',
      v: kbBundleVersion().slice(0, 80),
    });
    // 四二四〇批：开态异常上报后武装一发迟发复查（单槽覆盖；闸后武装＝每类十分钟
    // 至多一发；late-open 自身的异常类不在武装清单里，无递归）。
    // 五〇一〇批：open-gap-transit 同武装——混合帧正是最需要 600ms 后二次裁决
    // （自愈=过渡噪音实锤 / 仍带外=常驻病）的一类。
    if (anomaly.kind === 'open-gap' || anomaly.kind === 'open-gap-transit' || anomaly.kind === 'open-pan-uncompensated') {
      scheduleLateOpenProbe(poster);
    }
    // 一〇一七批·B6：open-gap-transit 过闸后追采 1.2s 逐帧时间线（拆条上报、每会话每小时≤3 次），
    // 并武装下一次聚焦从 focus 起采完整飞行弧线。只读旁路，见 kbFlightTimeline.ts。
    if (anomaly.kind === 'open-gap-transit') {
      onKbTransitAnomaly(poster, { version: kbBundleVersion() });
    }
  } catch {
    // 观测层绝不打扰键盘主链路。
  }
}

// ── 四二四〇批：开态迟发复查探针（全私有旁路，零键盘行为触碰） ────────────────

export const LATE_OPEN_PROBE_DELAY_MS = 600;

type LateOpenDocLike = {
  body?: {
    classList?: { contains(c: string): boolean };
    getBoundingClientRect?: () => { top: number };
    scrollTop?: number;
  } | null;
  activeElement?: { tagName?: string; getBoundingClientRect?: () => { bottom: number } } | null;
  // 五三九〇批：多一个 style 只读口（探针现读 --kb-shrunk-shell-height 取真上屏壳高）。
  // 全部可选＝假件单测可只给需要的字段（4240 注入纪律不变）。
  documentElement?: {
    scrollTop?: number;
    classList?: { contains(c: string): boolean };
    style?: { getPropertyValue?: (name: string) => string };
  } | null;
  scrollingElement?: { scrollTop?: number } | null;
  querySelector?: (sel: string) => { getBoundingClientRect?: () => { top: number }; scrollTop?: number; getAttribute?: (name: string) => string | null } | null;
  getElementById?: (id: string) => { scrollTop?: number } | null;
};

/**
 * 纯采样：从 DOM 句柄读一帧 late-open 几何（句柄可注入假件单测）。任何前提不满足
 * （键盘已收、焦点不在输入件、视口 API 缺席）返回 null＝本次复查作废，绝不猜。
 * ib＝焦点输入件底缘（布局视口坐标——iOS 的 rect 不随视觉视口平移，与 vt/vh 正好
 * 同坐标系，可直接对可视带）。ds/bp 抄 ChatWindow 判定清单的只读诊断副本，
 * 不参与任何归零判定（五七二拉锯纪律：观测归观测，动作归动作）。
 * inset/gap 在本模块读不到（kbPad 是 ChatWindow 内部账），诚实缺席不填零。
 */
export function measureLateOpenProbe(
  doc: LateOpenDocLike | null | undefined,
  vv: { height?: number; offsetTop?: number } | null | undefined,
  innerHeight: number,
): KbBoxEvent | null {
  try {
    if (!doc || !vv) return null;
    const body = doc.body;
    if (!body || !body.classList || !body.classList.contains('kb-open')) return null;
    const ae = doc.activeElement;
    const tag = String(ae?.tagName || '').toUpperCase();
    if (!ae || (tag !== 'TEXTAREA' && tag !== 'INPUT') || typeof ae.getBoundingClientRect !== 'function') return null;
    const ib = Math.round(ae.getBoundingClientRect().bottom || 0);
    const bodyTop = typeof body.getBoundingClientRect === 'function' ? (body.getBoundingClientRect().top || 0) : 0;
    const appShell = typeof doc.querySelector === 'function' ? doc.querySelector('.app-shell') : null;
    const appTop = appShell && typeof appShell.getBoundingClientRect === 'function' ? (appShell.getBoundingClientRect()!.top || 0) : 0;
    const bp = Math.max(0, Math.round(-bodyTop), Math.round(-appTop));
    const ds = Math.max(
      Math.round(doc.scrollingElement?.scrollTop || 0),
      Math.round(doc.documentElement?.scrollTop || 0),
      Math.round(body.scrollTop || 0),
      Math.round(appShell?.scrollTop || 0),
      Math.round((typeof doc.querySelector === 'function' ? doc.querySelector('.app-content-shell')?.scrollTop : 0) || 0),
      Math.round((typeof doc.getElementById === 'function' ? doc.getElementById('root')?.scrollTop : 0) || 0),
    );
    // 四四八〇批·世界归因：四三五〇批拔除 viewport meta 的 interactive-widget=resizes-content
    // 后，PWA 旧缓存 index.html 的设备在过渡期仍会跑在带参的收缩世界里、产出旧签名帧——
    // 下次异常账进来，第一问必是「陈旧缓存还是真回归？」远程无法分辨。探针顺手读本机
    // meta：mp=1＝参数还在（旧壳，过渡期预期内）；mp=0＝参数已无（此时再现收缩签名
    // ＝真回归，升级处理）。meta 读不到＝诚实缺席不填假值（与 inset/gap 缺席同一纪律）。
    let mp: 0 | 1 | undefined;
    const viewportMeta = typeof doc.querySelector === 'function' ? doc.querySelector('meta[name="viewport"]') : null;
    if (viewportMeta && typeof viewportMeta.getAttribute === 'function') {
      mp = String(viewportMeta.getAttribute('content') || '').includes('interactive-widget') ? 1 : 0;
    }
    // 四八六〇批·世界门归因：探针在异常 600ms 后取样——此刻 gw=1 且 ib 已回可视带
    // ＝四五一〇门生效自愈实锤；gw=0 且收缩签名仍在＝门没开（对照 bl 查基线错没错）。
    // classList 读不到＝诚实缺席（与 mp 同纪律，禁填假值）。
    let gw: 0 | 1 | undefined;
    const rootClassList = doc.documentElement?.classList;
    if (rootClassList && typeof rootClassList.contains === 'function') {
      gw = rootClassList.contains('kb-shrunk-world') ? 1 : 0;
    }
    // 五三九〇批：探针也读一眼壳高实况（现读 CSS 变量＝真上屏值，非 JS 侧意图）。
    // 异常 600ms 后 gw=1 且 sh≈vt+vh 且 ib 已回可视带＝壳箍到键盘顶沿并自愈的实锤。
    let sh: number | undefined;
    const styleBag = doc.documentElement?.style;
    const shellVar = typeof styleBag?.getPropertyValue === 'function'
      ? styleBag.getPropertyValue('--kb-shrunk-shell-height')
      : '';
    const shellPx = shellVar ? Math.round(parseFloat(shellVar)) : NaN;
    if (Number.isFinite(shellPx) && shellPx > 0) sh = shellPx;
    return {
      k: 'late-open',
      ih: Math.round(innerHeight || 0),
      vh: Math.round(vv.height || 0),
      vt: Math.max(0, Math.round(vv.offsetTop || 0)),
      bp,
      ds,
      ib,
      ...(mp === undefined ? {} : { mp }),
      ...(gw === undefined ? {} : { gw }),
      ...(sh === undefined ? {} : { sh }),
    };
  } catch {
    return null;
  }
}

let lateOpenProbeTimer = 0;

function fireLateOpenProbe(poster: KbAnomalyPoster | null): void {
  try {
    const e = measureLateOpenProbe(document, window.visualViewport, window.innerHeight);
    if (!e) return;
    recordKbBoxEvent(e, defaultStorage(), poster);
  } catch {
    // 观测层静默。
  }
}

function scheduleLateOpenProbe(poster: KbAnomalyPoster | null): void {
  // node 测试环境无 window/document：探针整条静默（与模块头部投递函数同一纪律）。
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  try {
    window.clearTimeout(lateOpenProbeTimer);
    lateOpenProbeTimer = window.setTimeout(() => { fireLateOpenProbe(poster); }, LATE_OPEN_PROBE_DELAY_MS);
  } catch {
    // 观测层静默。
  }
}

/** 一〇一七批·B6：ChatWindow 输入框 onFocus 调用——已武装则采上报时间线，否则仅 ?kbdebug=1 浮层。 */
export function noteKbComposerFocusForTimeline(): void {
  try {
    if (typeof window === 'undefined') return;
    onKbComposerFocus(defaultKbPoster(), { version: kbBundleVersion() });
  } catch {
    // 观测层静默。
  }
}

/** 仅测试用：重置回传节流闸。 */
export function __resetKbAnomalyGateForTest(): void {
  anomalyGate = null;
}

/** 体检卡的大白话一行：时间 + 事件相 + 关键读数（缝隙估算是主诊断量）。
 *  三七四〇批：drift-* ＝ 动画中途只过 resize 采样、未过 96ms 静默确认的漂移帧
 *  （从未上屏、不进异常判定，只留观测痕）。 */
export function describeKbBoxEvent(e: KbBoxEvent): string {
  const at = Number(e.t) || 0;
  const hh = at ? new Date(at).toTimeString().slice(0, 8) : '--:--:--';
  const phase = e.k === 'flip-open' ? '展开' : e.k === 'flip-close' ? '收起' : e.k === 'settle-open' ? '开·稳' : e.k === 'settle-close' ? '关·稳' : e.k === 'drift-open' ? '开·漂' : e.k === 'drift-close' ? '关·漂' : e.k === 'late-close' ? '关·迟' : e.k === 'late-open' ? '开·迟' : String(e.k || '?');
  const n = (key: string) => (typeof e[key] === 'number' ? Math.round(e[key] as number) : '?');
  const gapPart = e.k === 'flip-open' || e.k === 'settle-open' || e.k === 'drift-open' ? ` 缝≈${n('gap')}px` : '';
  // 四二四〇批：开态迟发复查帧带焦点输入件底缘（可视带判定的主读数）。
  const ibPart = e.k === 'late-open' && typeof e.ib === 'number' ? ` 输底=${Math.round(e.ib as number)}` : '';
  // 四四八〇批：开·迟帧标注本机 viewport meta 收缩参在否——旧缓存壳（参在）与真回归（参无）一眼分辨。
  const mpPart = e.k === 'late-open' && typeof e.mp === 'number' ? (e.mp === 1 ? ' 收缩参=在' : ' 收缩参=无') : '';
  // 四八六〇批：世界门状态在场即标（所有帧相通用——门开着的 settle 帧与探针帧都值得一眼看到）。
  const gwPart = typeof e.gw === 'number' ? (e.gw === 1 ? ' 门=开' : ' 门=关') : '';
  return `${hh} ${phase}${gapPart} 垫高=${n('inset')} 顶移=${n('vt')} 盒移=${n('bp')} 滚=${n('ds')} 视高=${n('vh')}/${n('ih')}${ibPart}${mpPart}${gwPart}`;
}
