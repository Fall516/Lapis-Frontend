// 纯函数路由归一、心声解耦与三端小章鱼力度体感聚合内核（供浏览器运行时与 node --test 直跑单测共享）
import { stripMemoryProtocolDisplay } from './memoryProtocol.ts';

export const ABYSSAL_MAIN_TABS = ['home', 'chat', 'roaming', 'space', 'settings'] as const;

export type OctopusSurface = 'living3d' | 'room3d' | 'chat3d' | 'chat2d';
export type OctopusIntensity = 'gentle' | 'medium' | 'strong';

export interface OctopusTouchEvent {
  where?: OctopusSurface;
  surface?: OctopusSurface;
  action?: string;
  gesture?: string;
  intensity?: OctopusIntensity | number;
  force01?: number;
  part?: 'head' | 'cheek' | 'tentacle' | 'body' | string;
  holdMs?: number;
  durationMs?: number;
  dragSpeed?: number;
  at?: number;
}

export interface NormalizedOctopusTouch {
  where: 'living3d' | 'chat3d' | 'chat2d';
  action: string;
  intensity: OctopusIntensity;
  force01: number;
  holdMs: number;
  at: number;
}

const ACTION_ZH: Record<string, string> = {
  stroke: '抚摸',
  arm_pull: '拽触手',
  double_tap: '连戳两下',
  triple_tap: '连戳三下',
  tickle: '挠痒痒',
  summon: '轻唤靠近',
  hug: '抱抱',
  kiss: '亲亲',
  pat: '摸头',
  pinch: '捏脸',
  pull: '拽触手',
  tug: '拽触手',
  rub: '揉揉',
  poke: '戳戳',
  tap: '轻戳',
  candy: '喂星糖',
  bubble: '逗吐泡泡',
  sing: '拉着转圈哼歌',
  crown: '戴星冠',
  drop: '抱起轻放',
};

const SURFACE_ZH: Record<'living3d' | 'chat3d' | 'chat2d', string> = {
  living3d: '客厅3D小章鱼',
  chat3d: '手机聊天3D小章鱼',
  chat2d: '手机聊天2D像素小章鱼',
};

const INTENSITY_ZH: Record<OctopusIntensity, string> = {
  gentle: '轻轻地',
  medium: '自然力度',
  strong: '很用力地',
};

export function classifyOctopusIntensity(evt: OctopusTouchEvent): { intensity: OctopusIntensity; force01: number } {
  const explicitLabel: OctopusIntensity | null =
    evt.intensity === 'strong' || evt.intensity === 'medium' || evt.intensity === 'gentle'
      ? evt.intensity
      : null;
  const numericForce = typeof evt.force01 === 'number' && Number.isFinite(evt.force01)
    ? evt.force01
    : typeof evt.intensity === 'number' && Number.isFinite(evt.intensity)
      ? evt.intensity
      : null;
  if (numericForce !== null) {
    const f = Math.max(0, Math.min(1, numericForce));
    const derived: OctopusIntensity = f >= 0.66 ? 'strong' : f >= 0.32 ? 'medium' : 'gentle';
    return { intensity: explicitLabel || derived, force01: f };
  }
  const speed = Number(evt.dragSpeed || 0);
  const hold = Number(evt.holdMs ?? evt.durationMs ?? 0);
  const score = Math.max(0, Math.min(1, speed / 950 + hold / 2200));
  if (evt.intensity === 'strong' || evt.intensity === 'medium' || evt.intensity === 'gentle') {
    return { intensity: evt.intensity, force01: score || (evt.intensity === 'strong' ? 0.82 : evt.intensity === 'medium' ? 0.5 : 0.18) };
  }
  return {
    intensity: score >= 0.66 ? 'strong' : score >= 0.32 ? 'medium' : 'gentle',
    force01: score,
  };
}

export function normalizeOctopusTouch(evt: OctopusTouchEvent): NormalizedOctopusTouch {
  const rawWhere = evt.where || evt.surface || 'chat3d';
  const where: 'living3d' | 'chat3d' | 'chat2d' =
    rawWhere === 'living3d' || rawWhere === 'room3d' ? 'living3d' : rawWhere === 'chat2d' ? 'chat2d' : 'chat3d';
  const rawAct = String(evt.action || evt.gesture || 'poke').trim();
  const action = ACTION_ZH[rawAct] || rawAct || '捏捏';
  const { intensity, force01 } = classifyOctopusIntensity(evt);
  const holdMs = Math.max(0, Math.round(Number(evt.holdMs ?? evt.durationMs ?? 0) || 0));
  return {
    where,
    action,
    intensity,
    force01,
    holdMs,
    at: evt.at || Date.now(),
  };
}

/**
 * 将连续三端小章鱼互动压缩为<=118字的精准体感句（适配 freshExperience 120字上限与主动唤醒提示词）
 */
export function summarizeOctopusTouches(events: ReadonlyArray<NormalizedOctopusTouch>): string {
  if (!events.length) return '';
  const surfaces = new Set<string>();
  const bucket = new Map<string, { count: number; maxIntensity: OctopusIntensity }>();
  const rank: Record<OctopusIntensity, number> = { gentle: 1, medium: 2, strong: 3 };

  for (const e of events) {
    surfaces.add(SURFACE_ZH[e.where]);
    const prev = bucket.get(e.action);
    if (!prev) {
      bucket.set(e.action, { count: 1, maxIntensity: e.intensity });
    } else {
      prev.count += 1;
      if (rank[e.intensity] > rank[prev.maxIntensity]) prev.maxIntensity = e.intensity;
    }
  }

  const parts: string[] = [];
  for (const [act, info] of bucket.entries()) {
    parts.push(`${INTENSITY_ZH[info.maxIntensity]}${act}${info.count}下`);
  }
  const whereStr = [...surfaces].join('与');
  const summary = `刚才ta在${whereStr}跟你互动了${events.length}下：${parts.join('、')}`;
  return summary.length <= 118 ? summary : summary.slice(0, 117) + '…';
}

export function buildProactiveOctopusSilentPrompt(events: ReadonlyArray<NormalizedOctopusTouch>): string {
  const detail = summarizeOctopusTouches(events);
  return `（这不是ta发来的文字消息——${detail}，而且停下来没打字说话。你真切感受到了这些触碰的部位、次数和轻重力度，请直接自然地回应ta刚才这一连串捏捏/抱抱/亲亲/拉拽。）`;
}

export function isHiddenOctopusPrompt(rawContent: unknown): boolean {
  const s = String(rawContent || '').trim();
  return s.startsWith('（这不是ta发来的文字消息——') || s.startsWith('(这不是ta发来的文字消息——');
}

const INNER_VOICE_RE = /<(?:inner_voice|心声|内心独白)>([\s\S]*?)<\/(?:inner_voice|心声|内心独白)>/gi;

export function splitVisibleAndHeart(raw: string): { text: string; heart: string } {
  const src = String(raw || '');
  const hearts: string[] = [];
  let stripped = src.replace(INNER_VOICE_RE, (_m, inner) => {
    const clean = String(inner || '').trim();
    if (clean) hearts.push(clean);
    return '';
  });
  stripped = stripMemoryProtocolDisplay(stripped).trim();
  return { text: stripped, heart: hearts.join(' · ') };
}

// 全部 44 个 SPACE_FEATURES + 5 个主栏 + 10 个核心非注册表入口（100% 零遗漏覆盖）
export const ALL_SUBPAGE_ROUTES = new Set<string>([
  'home', 'chat', 'roaming', 'space', 'settings',
  'mood', 'weight', 'pet', 'memory', 'memory-starmap', 'search', 'notif-center',
  'annual-report', 'relationship-map', 'monthly-capsule', 'persona', 'persona-box',
  'dream', 'capability-footprint', 'phone', 'wearable', 'smart-home', 'mumble',
  'collections', 'timeline', 'concerns', 'forum', 'galatea-garden', 'diary',
  'countdown', 'todo', 'money', 'ledger', 'backup', 'parlor', 'doi',
  'companion-space', 'dailyplan', 'wishing-well', 'tarot', 'assistant', 'renewals',
  'workbench', 'room', 'worlds', 'music', 'read', 'qa', 'games', 'fishing',
  'farming', 'api-connections', 'code-terminal', 'roles', 'group-rooms', 'tavern',
  'advanced-rendering',
  'ext-chronicle',
  'ext-backdrops',
  'ext-trilogy10b',
]);

const ROUTE_ALIASES: Record<string, string> = {
  '/workbench': 'workbench',
  'space-workbench': 'workbench',
  'rooms': 'group-rooms',
  'group_rooms': 'group-rooms',
  'api': 'api-connections',
  'api_connections': 'api-connections',
  'notifications': 'notif-center',
  'starmap': 'memory-starmap',
  'memory_starmap': 'memory-starmap',
  'capsule': 'monthly-capsule',
  'monthly_capsule': 'monthly-capsule',
  'advanced_rendering': 'advanced-rendering',
  'roam': 'roaming',
  'set': 'settings',
};

export function normalizeBridgeRoute(rawRoute?: string | null, featureId?: string | null): string {
  const candidate = String(featureId || rawRoute || '').trim();
  if (!candidate) return '';
  if (ROUTE_ALIASES[candidate]) return ROUTE_ALIASES[candidate];
  const stripped = candidate.replace(/^\/+/, '');
  if (ROUTE_ALIASES[stripped]) return ROUTE_ALIASES[stripped];
  return stripped;
}

const ALLOWED_STAGE_URL_RE = /^\/abyssal\/[A-Za-z0-9_./-]+(?:\?[A-Za-z0-9_=&%-]+)?$/;

export function isAllowedAbyssalStageUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('//')) return false;
  return ALLOWED_STAGE_URL_RE.test(trimmed);
}

/**
 * 将 /abyssal/* 静态页包装为带同源 <base href> 与宿主上下文的 Blob HTML，
 * 100% 满足顶层 index.html 封印的 `Content-Security-Policy: frame-src blob: ...`，避免 Safari 拦截白屏。
 */
export function buildAbyssalBlobHtml(
  rawHtml: string,
  targetUrl: string,
  origin: string,
): { html: string; hashSuffix: string } {
  const safeOrigin = String(origin || '').replace(/\/+$/, '');
  const qIdx = targetUrl.indexOf('?');
  const hIdx = targetUrl.indexOf('#');
  const cutIdx = qIdx >= 0 && hIdx >= 0 ? Math.min(qIdx, hIdx) : qIdx >= 0 ? qIdx : hIdx;
  const pathname = cutIdx >= 0 ? targetUrl.slice(0, cutIdx) : targetUrl;
  const query = qIdx >= 0 ? targetUrl.slice(qIdx + 1, hIdx >= 0 && hIdx > qIdx ? hIdx : undefined) : '';
  const hash = hIdx >= 0 ? targetUrl.slice(hIdx + 1) : '';
  const mergedHash = [query, hash].filter(Boolean).join('&');
  const baseHref = `${safeOrigin}${pathname}`;
  const escapedBase = baseHref
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const bootstrap =
    `<base href="${escapedBase}">` +
    `<script>(function(){` +
    // Record only contexts the stage actually requested. Never allocate WebGL during teardown.
    `var contexts=new WeakMap(),proto=HTMLCanvasElement.prototype,original=proto.getContext;` +
    `proto.getContext=function(kind){var g=original.apply(this,arguments);if(g&&/^(webgl2?|experimental-webgl)$/.test(kind))contexts.set(this,g);return g;};` +
    `window.__PGY_RELEASE_CANVAS=function(cv){var g=contexts.get(cv);if(g&&!g.isContextLost()){var ext=g.getExtension('WEBGL_lose_context');if(ext)ext.loseContext();}contexts.delete(cv);};` +
    `window.__PGY_STAGE_URL=${JSON.stringify(targetUrl)};` +
    `window.__PGY_STAGE_PATH=${JSON.stringify(pathname)};` +
    `window.__PGY_STAGE_SEARCH=${JSON.stringify(query ? '?' + query : '')};` +
    `window.__PGY_HOST_ORIGIN=${JSON.stringify(safeOrigin)};` +
    `try{` +
    `var p=window.parent&&window.parent!==window?window.parent:null;` +
    `if(p&&p.__pgyNoFrost){var style=document.createElement('style');style.textContent='html body *,html body *::before,html body *::after{-webkit-backdrop-filter:none!important;backdrop-filter:none!important}';document.head.appendChild(style);}` +
    `if(p&&p.PGY_HOST_BRIDGE){window.PGY_HOST_BRIDGE=p.PGY_HOST_BRIDGE;}` +
    `var sa=(p&&p.__PGY_SAFE_AREA__)||(window.PGY_HOST_BRIDGE&&window.PGY_HOST_BRIDGE.getSnapshot&&window.PGY_HOST_BRIDGE.getSnapshot().safeArea)||null;` +
    `if(!sa||!(sa.top>0)){var pw=window.innerWidth||0,ph=window.innerHeight||0,sw=(window.screen&&screen.width)||pw,sh=(window.screen&&screen.height)||ph;` +
    `if(navigator.maxTouchPoints>0&&pw<=460&&Math.max(sh,ph)/Math.max(1,Math.min(sw,pw))>2.04){sa={top:59,bottom:34};}}` +
    `if(sa){var st=Math.round(Number(sa.top)||0),sb=Math.round(Number(sa.bottom)||0);` +
    `window.__PGY_SAFE_TOP=st;window.__PGY_SAFE_BOT=sb;` +
    `document.documentElement.style.setProperty('--pgy-safe-top',st+'px');` +
    `document.documentElement.style.setProperty('--pgy-safe-bot',sb+'px');}` +
    `}catch(_){}` +
    `})();<\/script>`;
  // Rewrite root-relative /abyssal/... URLs inside CSS @import, HTML src/href, and JS asset strings so custom WOFF2 fonts, WebP atlases & scripts load 100% reliably inside iOS Safari blob: iframes
  const resolvedHtml = /^https?:\/\//i.test(safeOrigin)
    ? rawHtml
        .replace(/(@import\s+url\(\s*["']?)\/abyssal\//gi, `$1${safeOrigin}/abyssal/`)
        .replace(/(\b(?:href|src)=["'])\/abyssal\//gi, `$1${safeOrigin}/abyssal/`)
        .replace(/(url\(\s*["']?)\/abyssal\//gi, `$1${safeOrigin}/abyssal/`)
        .replace(/(["'])\/abyssal\/(_shared_assets|assets|fonts|stages|templates)\//gi, `$1${safeOrigin}/abyssal/$2/`)
    : rawHtml;
  const injected = /<head\b[^>]*>/i.test(resolvedHtml)
    ? resolvedHtml.replace(/<head\b[^>]*>/i, (m) => `${m}\n${bootstrap}`)
    : `${bootstrap}\n${resolvedHtml}`;
  return {
    html: injected,
    hashSuffix: mergedHash ? `#${mergedHash}` : '',
  };
}
