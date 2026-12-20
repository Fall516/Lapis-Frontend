import { LAPIS_EXTENSIONS_BY_ID } from '../extensions/registry';
import '../abyssalSubpageTheme.css';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore } from '../stores/appStore';
import { conversationKeyFor, streamKey, useChatStore } from '../stores/chatStore';
import {
  ABYSSAL_MAIN_TABS,
  ALL_SUBPAGE_ROUTES,
  buildAbyssalBlobHtml,
  createPgyHostBridge,
  isAllowedAbyssalStageUrl,
  normalizeBridgeRoute,
} from '../utils/pgyHostBridge';
import { lazySafe } from '../utils/lazySafe';
import {
  LATE_CLOSE_RESTORE_DELAY_MS,
  forceVisualViewportReclamp,
  isTrustedOpenKeyboardGeometry,
  isVisualOnlyViewportResidual,
  resolveKeyboardViewport,
  resolvePhysiologicalKeyboardInset,
  resolveShrunkKeyboardWorld,
  restoreOuterViewportPan,
  retainKeyboardViewportBaseline,
  shouldCommitKeyboardInset,
  shouldFireLateCloseRestore,
} from '../utils/keyboardViewport';
import { ensureCallAudioContext, unlockCallPlayer } from '../utils/voiceCall/callAudio';
import { answerIncomingRoleCall, declineIncomingRoleCall, pollRingingRoleCall, useIncomingRoleCall } from '../utils/voiceCall/incomingRoleCall';
import { AppErrorBoundary } from './AppErrorBoundary';
import { AbyssalHostOrb, type AbyssalCnavSyncState, type AbyssalHostOrbTab } from './AbyssalHostOrb';
import { ABYSSAL_STAGE_MAP, AbyssalSubpageChrome } from './AbyssalSubpageChrome';
import { ManualCompactConfirmDialog } from './chat/ManualCompactConfirmDialog';
import { useQuotaBadge } from './chat/useQuotaBadge';
import { VoiceCallBoundary } from './chat/VoiceCallBoundary';
import { SettledWaterDropLoader } from './SettledWaterDropLoader';

const VoiceCallOverlay = lazySafe(() => import('./chat/VoiceCallOverlay'), (m) => m.VoiceCallOverlay, 'VoiceCallOverlay');

const STAGE_RAW_HTML_CACHE = new Map<string, Promise<string>>();

// 已有原生功能页的入口直接落到 React 页面，避免旧独立舞台里的静态示例内容覆盖真实数据。
const NATIVE_FIRST_ROUTES = new Set([
  'timeline', 'workbench', 'pet', 'fishing', 'farming', 'renewals', 'concerns',
  'countdown', 'dailyplan', 'mumble', 'assistant', 'mood', 'weight',
]);

function fetchStageRawHtmlCached(pathnameUrl: string): Promise<string> {
  const qIdx = pathnameUrl.indexOf('?');
  const hIdx = pathnameUrl.indexOf('#');
  const cut = qIdx >= 0 && hIdx >= 0 ? Math.min(qIdx, hIdx) : qIdx >= 0 ? qIdx : hIdx;
  const cleanPath = cut >= 0 ? pathnameUrl.slice(0, cut) : pathnameUrl;
  const hit = STAGE_RAW_HTML_CACHE.get(cleanPath);
  if (hit) {
    STAGE_RAW_HTML_CACHE.delete(cleanPath);
    STAGE_RAW_HTML_CACHE.set(cleanPath, hit);
    return hit;
  }
  const p = fetch(cleanPath, { cache: 'default' }).then(async (res) => {
    if (!res.ok) throw new Error('stage missing');
    const txt = await res.text();
    // 防止 SPA 回退返回主站 index.html 导致子 iframe 陷入白屏
    if (!txt || txt.length < 2000 || txt.includes('<div id="root">')) {
      throw new Error('stage invalid html');
    }
    return txt;
  }).catch((err) => {
    if (STAGE_RAW_HTML_CACHE.get(cleanPath) === p) STAGE_RAW_HTML_CACHE.delete(cleanPath);
    throw err;
  });
  // Keep recent documents only. These strings include inline textures and meshes.
  const limit = navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches ? 2 : 4;
  while (STAGE_RAW_HTML_CACHE.size >= limit) {
    const oldest = STAGE_RAW_HTML_CACHE.keys().next().value;
    if (oldest === undefined) break;
    STAGE_RAW_HTML_CACHE.delete(oldest);
  }
  STAGE_RAW_HTML_CACHE.set(cleanPath, p);
  return p;
}

function readInitialCnavSync(): AbyssalCnavSyncState {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 393;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 852;
  let styleIdx = 2;
  let norm: { x: number; y: number } | null = null;
  let shortcuts = ['memory', 'diary', 'music', 'todo', 'phone', 'tarot'];
  try {
    const rawMix = localStorage.getItem('pgy_abyssal_mix_state_v1');
    if (rawMix) {
      const m = JSON.parse(rawMix);
      if (m && typeof m.orb === 'number' && Number.isFinite(m.orb)) {
        styleIdx = ((m.orb | 0) % 6 + 6) % 6;
      }
    }
    const rawPos = localStorage.getItem('pgy_cnav_pos_v1');
    if (rawPos) {
      const p = JSON.parse(rawPos);
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
        norm = { x: Math.max(0, Math.min(1, Number(p.x))), y: Math.max(0, Math.min(1, Number(p.y))) };
      }
    }
    const rawSc = localStorage.getItem('pgy_cnav_shortcuts_v1');
    if (rawSc) {
      const sc = JSON.parse(rawSc);
      if (Array.isArray(sc)) shortcuts = sc.map(String);
    }
  } catch { /* ignore */ }
  const minX = 4;
  const maxX = Math.max(minX, vw - 60);
  const minY = 56;
  const maxY = Math.max(minY + 40, vh - 68);
  const x = norm ? minX + norm.x * (maxX - minX) : maxX;
  const y = norm ? minY + norm.y * (maxY - minY) : minY + 0.22 * (maxY - minY);
  return {
    pos: { x, y },
    norm,
    W: vw,
    H: vh,
    scale: 1,
    phoneRect: { left: 0, top: 0, width: vw, height: vh },
    safeTop: 0,
    safeBot: 0,
    dockedR: x >= vw - 62,
    dockedL: x <= 8,
    styleIdx,
    shortcuts,
    roamActive: false,
    phonePlayActive: false,
  };
}

// 100% GPU-Compositor Museum-Jewelry Deep-Sea Precision Astrolabe Portal (ZERO JS rAF contention while child blob iframe parses -> silky 60FPS!)

function StagePortalVeil({ title, visible }: { title?: string; visible: boolean }) {
  const raw = title || 'SANCTUARY · MODULE';
  const parts = raw.split('·').map((s) => s.trim());
  const kicker = parts.length > 1 ? parts[0] : 'SANCTUARY';
  const heading = parts.length > 1 ? parts.slice(1).join(' · ') : raw;
  const swashChar = heading.charAt(0);
  const restTitle = heading.slice(1);
  const reducedMotion = typeof window !== 'undefined'
    && (document.documentElement.classList.contains('motion-off')
      || window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const animateFilament = visible && !reducedMotion;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      aria-hidden={!visible}
      data-stage-portal-veil=""
      className={`fixed inset-0 z-[120] bg-[#03050a] flex items-center justify-center overflow-hidden transition-opacity duration-200 ease-out ${visible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}
    >
      <style>{`
        @keyframes pgyPortalFilament { 0% { transform: translateX(-7px); opacity: 0; } 20% { opacity: 1; } 80% { opacity: 1; } 100% { transform: translateX(68px); opacity: 0; } }
        @keyframes pgyPortalTextIn { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: translateY(0); } }
      `}</style>
      <div className="relative z-10 w-full max-w-[340px] px-6 text-center" style={{ transform: 'translateY(-14px)' }}>
        <div className="inline-flex items-center gap-2">
          <i className="inline-block h-px w-[14px] bg-gradient-to-r from-transparent to-[#c4daff]/55" />
          <span className="text-[8.5px] uppercase tracking-[0.26em] text-[#bad0f8]/85" style={{ fontFamily: 'Jost, sans-serif' }}>{kicker}</span>
          <i className="inline-block h-px w-[14px] bg-gradient-to-l from-transparent to-[#c4daff]/55" />
        </div>
        <div
          className="mt-1.5 text-[28px] font-light italic leading-[1.08] text-[#f6f9ff]"
          style={{
            fontFamily: '"Cormorant Garamond", Georgia, serif',
            textShadow: '0 2px 18px rgba(3,5,10,0.96), 0 0 28px rgba(46,56,142,0.42)',
            animation: animateFilament ? 'pgyPortalTextIn .28s cubic-bezier(.22,1,.36,1) both' : 'none',
          }}
        >
          <span
            className="mr-[-1px] not-italic text-white"
            style={{
              fontFamily: '"Imperial Script", "Pinyon Script", cursive',
              fontSize: '42px',
              lineHeight: 0.55,
              verticalAlign: '-4px',
              textShadow: '0 0 20px rgba(154,180,255,0.48)',
            }}
          >{swashChar}</span>{restTitle}
        </div>
        <div className="relative mx-auto mt-3 h-px w-[62px] bg-gradient-to-r from-transparent via-[#c2d6fc]/35 to-transparent">
          <i
            className="absolute -top-[1.5px] left-0 h-[3.5px] w-[18px] rounded-sm bg-gradient-to-r from-transparent via-[#4558d8] to-[#eef6ff] shadow-[0_0_10px_rgba(69,88,216,0.85)]"
            style={{ animation: animateFilament ? 'pgyPortalFilament 1.9s cubic-bezier(.45,.05,.55,.95) infinite' : 'none' }}
          />
        </div>
      </div>
    </div>,
    document.body,
  );
}

export interface AbyssalShellHostProps {
  renderSubPage: (page: string) => ReactNode;
}

export function AbyssalShellHost({ renderSubPage }: AbyssalShellHostProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const stageFrameRef = useRef<HTMLIFrameElement | null>(null);
  const settingsFrameRef = useRef<HTMLIFrameElement | null>(null);
  const settingsBlobUrlRef = useRef<string | null>(null);
  const currentPage = useAppStore((s) => s.currentPage);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const currentRoomId = useAppStore((s) => s.currentRoomId);
  const roles = useAppStore((s) => s.roles);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const subscriptionService = useAppStore((s) => s.subscriptionService);
  const setUiShellMode = useAppStore((s) => s.setUiShellMode);
  const streams = useChatStore((s) => s.streams);

  const inRoom = !!currentRoomId;
  const currentRole = useMemo(
    () => roles.find((r) => r.id === currentAiId),
    [roles, currentAiId],
  );
  const viewKey = streamKey(currentAiId, currentRoomId);
  const showStreaming = !!streams[viewKey];

  const quota = useQuotaBadge({
    inRoom,
    currentAiId,
    currentRole,
    apiConnections,
    subscriptionService,
    showStreaming,
    conversationKey: !inRoom && currentRole ? conversationKeyFor(currentRole.id, null) : undefined,
  });

  const safeProbeRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [toyOpen, setToyOpen] = useState(false);
  const [explicitNativeRoute, setExplicitNativeRoute] = useState<string | null>(null);
  const [standaloneStage, setStandaloneStage] = useState<{ url: string; title?: string; fallbackRoute?: string } | null>(null);
  const [overlayClosing, setOverlayClosing] = useState(false);
  const [voiceCallAiId, setVoiceCallAiId] = useState<string | null>(null);
  const incomingCall = useIncomingRoleCall((st) => st.invite);
  const clearIncomingCall = useIncomingRoleCall((st) => st.clear);
  useEffect(() => {
    if (!inRoom && currentAiId) void pollRingingRoleCall(currentAiId);
  }, [inRoom, currentAiId]);
  const [manualCompactConfirm, setManualCompactConfirm] = useState<{
    scope: string;
    roleName: string;
    submit: () => void;
  } | null>(null);
  const [entryMissing, setEntryMissing] = useState(false);
  const [mainBlobSrc, setMainBlobSrc] = useState<string | null>(null);
  const [stageBlobSrc, setStageBlobSrc] = useState<string | null>(null);
  const [settingsBlobSrc, setSettingsBlobSrc] = useState<string | null>(null);
  const [settingsWarmReady, setSettingsWarmReady] = useState(false);
  const [settingsMorphLeadActive, setSettingsMorphLeadActive] = useState(false);
  const settingsMorphTimerRef = useRef<number | null>(null);
  const clearSettingsMorphTimer = useCallback(() => {
    if (settingsMorphTimerRef.current !== null) {
      window.clearTimeout(settingsMorphTimerRef.current);
      settingsMorphTimerRef.current = null;
    }
  }, []);
  const [mainFrameReady, setMainFrameReady] = useState(false);
  const [mainStageError, setMainStageError] = useState<string | null>(null);
  const [stageFrameReady, setStageFrameReady] = useState(true);
  const [stageEntered, setStageEntered] = useState(false);
  const [hostOrbOpen, setHostOrbOpen] = useState(false);
  const [cnavSync, setCnavSync] = useState<AbyssalCnavSyncState>(readInitialCnavSync);
  const sendCnavToMain = useCallback((msg: Record<string, unknown>) => {
    try {
      const cw = iframeRef.current?.contentWindow as any;
      if (cw && typeof cw.applyCnavFromHost === 'function') {
        cw.applyCnavFromHost(msg);
        return;
      }
      cw?.postMessage({ type: 'PGY_CNAV_FROM_HOST', ...msg }, '*');
    } catch { /* ignore */ }
  }, []);
  type OverlayStageSpec = { url: string; title?: string; fallbackRoute?: string };
  type NavStackEntry =
    | { kind: 'stage'; stage: OverlayStageSpec }
    | { kind: 'native'; route: string }
    | { kind: 'toy' };
  const navStackRef = useRef<NavStackEntry[]>([]);
  const originTabRef = useRef<'chat' | 'home' | 'roam' | 'space'>('space');
  const hostDrivenPageRef = useRef<string | null>(null);
  const initialQueryRouteAppliedRef = useRef(false);
  const subpageOpenCtxRef = useRef<{ aiId: string | null; roomId: string | null }>({ aiId: currentAiId, roomId: currentRoomId });
  const setAppPageSilent = useCallback((pageName: string) => {
    hostDrivenPageRef.current = pageName;
    if (useAppStore.getState().currentPage !== pageName) {
      useAppStore.getState().setPage(pageName);
    }
  }, []);

  const isSettingsStage = useCallback((st?: { url?: string; fallbackRoute?: string } | null) => {
    if (!st) return false;
    return st.fallbackRoute === 'settings' || st.url === ABYSSAL_STAGE_MAP.settings?.url;
  }, []);
  const isSettingsActive = isSettingsStage(standaloneStage);
  const activeStageReady = isSettingsActive ? settingsWarmReady : stageFrameReady;
  const setSettingsPaused = useCallback((paused: boolean) => {
    try {
      settingsFrameRef.current?.contentWindow?.postMessage({ type: 'PGY_STAGE_PAUSE', paused }, '*');
    } catch { /* ignore */ }
  }, []);

  const handleEmergencyFallbackToClassic = useCallback(() => {
    setStandaloneStage(null);
    setExplicitNativeRoute(null);
    setToyOpen(false);
    setStageFrameReady(true);
    const curPage = useAppStore.getState().currentPage;
    if (!(ABYSSAL_MAIN_TABS as readonly string[]).includes(curPage)) {
      useAppStore.getState().setPage('chat');
    }
    try {
      const raw = localStorage.getItem('fall-app');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.state) {
          parsed.state.uiShellMode = 'classic_v1';
          localStorage.setItem('fall-app', JSON.stringify(parsed));
        }
      }
    } catch { /* ignore */ }
    setUiShellMode('classic_v1');
  }, [setUiShellMode]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.pgyShell = 'abyssal_v2';
    document.title = 'Lapis';
    (window as any).__pgyThemeAssetsReady = true;
    (window as any).__pgyReleaseLaunchCover?.();
    return () => {
      if (useAppStore.getState().uiShellMode !== 'abyssal_v2') {
        delete root.dataset.pgyShell;
        document.title = 'Lapis';
      }
    };
  }, []);

  const readHostSafeArea = useCallback((): { top: number; bottom: number } => {
    let top = 0;
    let bottom = 0;
    if (typeof window !== 'undefined') {
      const probe = safeProbeRef.current;
      if (probe) {
        const cs = window.getComputedStyle(probe);
        top = parseFloat(cs.paddingTop) || 0;
        bottom = parseFloat(cs.paddingBottom) || 0;
      }
      // A zero inset is valid when the OS already reserves its status bar.
    }
    return { top: Math.round(top), bottom: Math.round(bottom) };
  }, []);

  const broadcastHostSafeArea = useCallback((onlyFrame?: HTMLIFrameElement | null) => {
    const sa = readHostSafeArea();
    try {
      (window as any).__PGY_SAFE_AREA__ = sa;
      document.documentElement.style.setProperty('--pgy-safe-top', `${sa.top}px`);
      document.documentElement.style.setProperty('--pgy-safe-bot', `${sa.bottom}px`);
    } catch { /* ignore */ }
    const msg = { type: 'PGY_HOST_SAFEAREA', top: sa.top, bottom: sa.bottom };
    if (onlyFrame) {
      try { onlyFrame.contentWindow?.postMessage(msg, '*'); } catch { /* ignore */ }
      return;
    }
    try { iframeRef.current?.contentWindow?.postMessage(msg, '*'); } catch { /* ignore */ }
    try { stageFrameRef.current?.contentWindow?.postMessage(msg, '*'); } catch { /* ignore */ }
    try { settingsFrameRef.current?.contentWindow?.postMessage(msg, '*'); } catch { /* ignore */ }
  }, [readHostSafeArea]);

  useEffect(() => {
    broadcastHostSafeArea();
    const onResize = () => broadcastHostSafeArea();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    const tLate = window.setTimeout(onResize, 120);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      window.clearTimeout(tLate);
      document.documentElement.style.removeProperty('--pgy-safe-top');
      document.documentElement.style.removeProperty('--pgy-safe-bot');
      delete (window as any).__PGY_SAFE_AREA__;
    };
  }, [broadcastHostSafeArea]);

  const releaseStageGpuResources = useCallback((frame: HTMLIFrameElement | null) => {
    if (!frame) return;
    try {
      frame.contentWindow?.postMessage({ type: 'PGY_STAGE_PAUSE', paused: true }, '*');
      const doc = frame.contentDocument;
      if (doc) {
        doc.querySelectorAll('canvas').forEach((cv) => {
          try {
            const owner = doc.defaultView as (Window & { __PGY_RELEASE_CANVAS?: (canvas: HTMLCanvasElement) => void }) | null;
            owner?.__PGY_RELEASE_CANVAS?.(cv);
          } catch { /* ignore */ }
          try { cv.width = 0; cv.height = 0; } catch { /* ignore */ }
        });
      }
      frame.src = 'about:blank';
    } catch { /* cross-frame/unmount guard */ }
  }, []);

  const isTouchMobileDevice = useCallback(() => {
    if (typeof window === 'undefined') return false;
    return !!(
      (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
      ((navigator.maxTouchPoints || 0) > 0 && window.innerWidth <= 520)
    );
  }, []);

  const releaseWarmSettingsIfMobile = useCallback(() => {
    if (!isTouchMobileDevice()) return;
    if (!settingsBlobUrlRef.current && !settingsFrameRef.current) return;
    releaseStageGpuResources(settingsFrameRef.current);
    if (settingsBlobUrlRef.current) {
      try { URL.revokeObjectURL(settingsBlobUrlRef.current); } catch { /* ignore */ }
      settingsBlobUrlRef.current = null;
    }
    setSettingsBlobSrc(null);
    setSettingsWarmReady(false);
  }, [isTouchMobileDevice, releaseStageGpuResources]);

  const clearPendingCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
      // 防止连续快速进出空间子舞台时跳过前一个子舞台的 GPU 显存释放导致 iOS 白屏！
      releaseStageGpuResources(stageFrameRef.current);
    }
    setOverlayClosing(false);
  }, [releaseStageGpuResources]);

  const activeReactSubPage = explicitNativeRoute && (ALL_SUBPAGE_ROUTES.has(explicitNativeRoute) || Boolean(LAPIS_EXTENSIONS_BY_ID[explicitNativeRoute]) || explicitNativeRoute.startsWith('ext-'))
    ? explicitNativeRoute
    : null;

  // Keep latest overlay state in a ref so bridge & route handlers stay 100% referentially stable (zero bridge recreate / zero iframe re-attach storm on route switches!)
  const overlayRef = useRef({
    standaloneStage,
    activeReactSubPage,
    toyOpen,
    settingsWarmReady,
  });
  overlayRef.current = { standaloneStage, activeReactSubPage, toyOpen, settingsWarmReady };

  const pushCurrentOverlayToNavStack = useCallback((nextTarget?: { kind: 'stage'; url: string } | { kind: 'native'; route: string } | { kind: 'toy' }) => {
    const { standaloneStage: curStage, activeReactSubPage: curReactSub, toyOpen: curToy } = overlayRef.current;
    let entry: NavStackEntry | null = null;
    if (curToy) {
      if (nextTarget?.kind === 'toy') return;
      entry = { kind: 'toy' };
    } else if (curReactSub) {
      if (nextTarget?.kind === 'native' && nextTarget.route === curReactSub) return;
      entry = { kind: 'native', route: curReactSub };
    } else if (curStage) {
      if (nextTarget?.kind === 'stage' && nextTarget.url === curStage.url) return;
      entry = { kind: 'stage', stage: curStage };
    }
    if (!entry) return;
    const stack = navStackRef.current;
    const top = stack[stack.length - 1];
    const sameTop =
      top &&
      top.kind === entry.kind &&
      ((top.kind === 'toy') ||
        (top.kind === 'native' && entry.kind === 'native' && top.route === entry.route) ||
        (top.kind === 'stage' && entry.kind === 'stage' && top.stage.url === entry.stage.url));
    if (!sameTop) {
      stack.push(entry);
      if (stack.length > 8) stack.shift();
    }
  }, []);

  const handleCloseOverlay = useCallback(() => {
    if (closeTimerRef.current !== null) return;
    setHostOrbOpen(false);
    const { standaloneStage: curStage, activeReactSubPage: curReactSub, toyOpen: curToy, settingsWarmReady: curWarmReady } = overlayRef.current;
    const hadOverlay = !!(curStage || curReactSub || curToy);
    const stack = navStackRef.current;
    let restoreEntry: NavStackEntry | null = null;
    while (stack.length > 0) {
      const cand = stack.pop()!;
      const isSameAsCurrent =
        (cand.kind === 'toy' && curToy) ||
        (cand.kind === 'native' && curReactSub === cand.route) ||
        (cand.kind === 'stage' && curStage?.url === cand.stage.url && !curReactSub && !curToy);
      if (!isSameAsCurrent) {
        restoreEntry = cand;
        break;
      }
    }
    if (!restoreEntry) {
      const retTab = originTabRef.current || 'space';
      const pageName = retTab === 'roam' ? 'roaming' : retTab;
      setAppPageSilent(pageName);
      try {
        const cw = iframeRef.current?.contentWindow as any;
        cw?.DP?.run?.();
        if (cw?.S && cw.S.mode !== 'chat') {
          cw?.DP?.go?.(retTab);
        } else if (cw?.phSubSwitch && cw?.S?.phTab !== retTab) {
          cw.phSubSwitch(retTab, false, { isBackPop: true });
        }
        if (retTab === 'space') {
          // 同步无延迟立刻在底层铺好所属分馆（零过渡闪现），确保前景子页退场第一帧下面直接是分馆，绝不先闪出空间主穹顶再跳分馆！
          try {
            cw?.restoreLastSpaceWingIfAny?.(true);
          } catch { /* ignore */ }
        }
      } catch { /* ignore */ }
    }
    clearSettingsMorphTimer();
    setSettingsMorphLeadActive(false);
    if (!hadOverlay) {
      setToyOpen(false);
      setExplicitNativeRoute(null);
      setStandaloneStage(null);
      setStageFrameReady(true);
      setStageEntered(false);
      return;
    }
    setOverlayClosing(true);
    setStageEntered(false);
    const closingSettings = isSettingsStage(curStage);
    if (closingSettings) setSettingsPaused(true);
    try { stageFrameRef.current?.contentWindow?.postMessage({ type: 'PGY_STAGE_PAUSE', paused: true }, '*'); } catch { /* ignore */ }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      releaseStageGpuResources(stageFrameRef.current);
      if (closingSettings) releaseWarmSettingsIfMobile();
      setOverlayClosing(false);
      if (restoreEntry) {
        if (restoreEntry.kind === 'stage') {
          setToyOpen(false);
          setExplicitNativeRoute(null);
          if (isSettingsStage(restoreEntry.stage) && curWarmReady) {
            setSettingsPaused(false);
            setStageFrameReady(true);
          } else {
            setStageFrameReady(false);
          }
          setStandaloneStage(restoreEntry.stage);
          requestAnimationFrame(() => setStageEntered(true));
        } else if (restoreEntry.kind === 'native') {
          setToyOpen(false);
          setStandaloneStage(null);
          setStageFrameReady(true);
          setStageEntered(true);
          subpageOpenCtxRef.current = {
            aiId: useAppStore.getState().currentAiId,
            roomId: useAppStore.getState().currentRoomId,
          };
          setAppPageSilent(restoreEntry.route);
          setExplicitNativeRoute(restoreEntry.route);
        } else {
          setExplicitNativeRoute(null);
          setStandaloneStage(null);
          setStageFrameReady(true);
          setStageEntered(true);
          setToyOpen(true);
        }
      } else {
        setToyOpen(false);
        setExplicitNativeRoute(null);
        setStandaloneStage(null);
        setStageFrameReady(true);
      }
    }, 300);
  }, [clearSettingsMorphTimer, isSettingsStage, releaseStageGpuResources, releaseWarmSettingsIfMobile, setAppPageSilent, setSettingsPaused]);

  const captureCurrentMainTab = useCallback((fallbackTab: 'chat' | 'home' | 'roam' | 'space') => {
    try {
      const cw = iframeRef.current?.contentWindow as any;
      const cur = cw?.S?.phTab;
      if (cur === 'chat' || cur === 'home' || cur === 'roam' || cur === 'space') {
        originTabRef.current = cur;
        return;
      }
    } catch { /* ignore */ }
    const p = useAppStore.getState().currentPage;
    if (p === 'chat' || p === 'home' || p === 'space') originTabRef.current = p;
    else if (p === 'roaming') originTabRef.current = 'roam';
    else originTabRef.current = fallbackTab;
  }, []);

  const handleOpenOverlayRoute = useCallback((route: string, payload?: Record<string, unknown>) => {
    const norm = normalizeBridgeRoute(route);
    if (!norm) return;
    // v18 内部 phSubSwitch / 空间模块被动同步：只单向更新 Store 与 originTabRef，绝不清除关闭定时器或反向再调 phSubSwitch 引发递归死锁！
    const isPassive = payload?.passiveInFrame === true && payload?.forceNative !== true && payload?.openStandaloneStage !== true;
    if (isPassive && norm !== 'settings' && norm !== 'toy') {
      if ((ABYSSAL_MAIN_TABS as readonly string[]).includes(norm)) {
        const tabAlias = (norm === 'roaming' ? 'roam' : norm) as 'chat' | 'home' | 'roam' | 'space';
        originTabRef.current = tabAlias;
        setAppPageSilent(norm);
      }
      return;
    }
    clearPendingCloseTimer();
    setHostOrbOpen(false);
    try { (iframeRef.current?.contentWindow as any)?.syncCnavToHost?.(true); } catch { /* ignore */ }

    // 设置主入口强制挂载定制独立晶塔设置页（settings_tower.html），绝不用随身手机简版设置顶替；
    // 仅当用户在晶塔内显式点「展开原生完整设置面板」（forceNative: true）时展开原生 SettingsPage。
    const { standaloneStage: curStage, activeReactSubPage: curReactSub, toyOpen: curToy, settingsWarmReady: curWarmReady } = overlayRef.current;
    if (norm === 'settings') {
      if (!curStage && !curReactSub && !curToy) {
        captureCurrentMainTab('home');
      }
      if (payload?.forceNative === true) {
        if (!payload?.stageFailed) pushCurrentOverlayToNavStack({ kind: 'native', route: 'settings' });
        releaseStageGpuResources(stageFrameRef.current);
        setToyOpen(false);
        setStandaloneStage(null);
        setStageFrameReady(true);
        setStageEntered(true);
        subpageOpenCtxRef.current = {
          aiId: useAppStore.getState().currentAiId,
          roomId: useAppStore.getState().currentRoomId,
        };
        setAppPageSilent('settings');
        setExplicitNativeRoute('settings');
        return;
      }
      navStackRef.current = [];
      const setStageSpec = ABYSSAL_STAGE_MAP.settings;
      if (curStage && !isSettingsStage(curStage)) {
        releaseStageGpuResources(stageFrameRef.current);
      }
      setToyOpen(false);
      setExplicitNativeRoute(null);
      clearSettingsMorphTimer();
      // 0ms 即时切入设置晶塔：彻底消除 400ms 粒子预演与双 WebGL 抢占造成的进设置卡顿！
      setSettingsMorphLeadActive(false);
      if (curWarmReady) {
        setSettingsPaused(false);
        setStageFrameReady(true);
      } else {
        setStageFrameReady(false);
      }
      setStageEntered(false);
      setStandaloneStage({ url: setStageSpec.url, title: setStageSpec.title, fallbackRoute: 'settings' });
      requestAnimationFrame(() => setStageEntered(true));
      return;
    }

    if ((ABYSSAL_MAIN_TABS as readonly string[]).includes(norm)) {
      clearSettingsMorphTimer();
      setSettingsMorphLeadActive(false);
      navStackRef.current = [];
      const tabAlias = (norm === 'roaming' ? 'roam' : norm) as 'chat' | 'home' | 'roam' | 'space';
      originTabRef.current = tabAlias;
      const hadActiveOverlay = !!(curStage || curReactSub || curToy);
      if (hadActiveOverlay) {
        setOverlayClosing(true);
        setStageEntered(false);
        const closingSettingsTab = isSettingsStage(curStage);
        if (closingSettingsTab) setSettingsPaused(true);
        try { stageFrameRef.current?.contentWindow?.postMessage({ type: 'PGY_STAGE_PAUSE', paused: true }, '*'); } catch { /* ignore */ }
        closeTimerRef.current = window.setTimeout(() => {
          closeTimerRef.current = null;
          releaseStageGpuResources(stageFrameRef.current);
          if (closingSettingsTab) releaseWarmSettingsIfMobile();
          setOverlayClosing(false);
          setToyOpen(false);
          setExplicitNativeRoute(null);
          setStandaloneStage(null);
          setStageFrameReady(true);
        }, 300);
      } else {
        setToyOpen(false);
        setExplicitNativeRoute(null);
        setStandaloneStage(null);
        setStageFrameReady(true);
      }
      setAppPageSilent(norm);
      try {
        const cw = iframeRef.current?.contentWindow as any;
        cw?.clearLastSpaceWingReturn?.();
        cw?.DP?.run?.();
        if (cw?.S?.mode === 'chat' && cw?.S?.c > 0.5 && typeof cw?.phSubSwitch === 'function') {
          cw.phSubSwitch(tabAlias, false);
        } else {
          cw?.DP?.go?.(tabAlias);
        }
      } catch { /* ignore */ }
      return;
    }
    // v18 内部点击空间 44 项模块时被动状态同步：绝不在未请求时叠盖旧版 React 页面！
    if (payload?.passiveInFrame === true && payload?.forceNative !== true && payload?.openStandaloneStage !== true && norm !== 'toy') {
      return;
    }
    if (!curStage && !curReactSub && !curToy) {
      captureCurrentMainTab('space');
    }

    const stageSpec = ABYSSAL_STAGE_MAP[norm];
    if (stageSpec && payload?.forceNative !== true && !NATIVE_FIRST_ROUTES.has(norm)) {
      if (curStage && curStage.url === stageSpec.url && !curReactSub && !curToy) {
        setStageFrameReady(true);
        setStageEntered(true);
        return;
      }
      pushCurrentOverlayToNavStack({ kind: 'stage', url: stageSpec.url });
      if (curStage && curStage.url !== stageSpec.url) {
        releaseStageGpuResources(stageFrameRef.current);
      }
      releaseWarmSettingsIfMobile();
      try {
        const cwPre = iframeRef.current?.contentWindow as any;
        cwPre?.DP?.releaseAuxGpu?.(true);
      } catch { /* ignore */ }
      setToyOpen(false);
      setExplicitNativeRoute(null);
      setStageFrameReady(false);
      setStageEntered(false);
      setStandaloneStage({ url: stageSpec.url, title: stageSpec.title, fallbackRoute: norm });
      requestAnimationFrame(() => setStageEntered(true));
      return;
    }
    if (ALL_SUBPAGE_ROUTES.has(norm) || Boolean(LAPIS_EXTENSIONS_BY_ID[norm]) || norm.startsWith('ext-')) {
      pushCurrentOverlayToNavStack({ kind: 'native', route: norm });
      releaseStageGpuResources(stageFrameRef.current);
      releaseWarmSettingsIfMobile();
      try {
        const cwPreN = iframeRef.current?.contentWindow as any;
        cwPreN?.DP?.releaseAuxGpu?.(true);
      } catch { /* ignore */ }
      setToyOpen(false);
      setStandaloneStage(null);
      setStageFrameReady(true);
      setStageEntered(true);
      subpageOpenCtxRef.current = {
        aiId: useAppStore.getState().currentAiId,
        roomId: useAppStore.getState().currentRoomId,
      };
      setAppPageSilent(norm);
      setExplicitNativeRoute(norm);
      return;
    }
    try {
      const cw = iframeRef.current?.contentWindow as any;
      const openFn = cw?.SUB?.openFeatureById || cw?.SUB?.openFeature;
      if (typeof openFn === 'function' && openFn.call(cw.SUB, norm)) {
        navStackRef.current = [];
        setToyOpen(false);
        setExplicitNativeRoute(null);
        setStandaloneStage(null);
        setStageFrameReady(true);
        return;
      }
    } catch { /* ignore */ }
  }, [captureCurrentMainTab, clearPendingCloseTimer, clearSettingsMorphTimer, isSettingsStage, pushCurrentOverlayToNavStack, releaseStageGpuResources, releaseWarmSettingsIfMobile, setAppPageSilent, setSettingsPaused]);

  const handleOpenStandaloneStage = useCallback((url: string, title?: string) => {
    if (!isAllowedAbyssalStageUrl(url)) return;
    clearPendingCloseTimer();
    setHostOrbOpen(false);
    try { (iframeRef.current?.contentWindow as any)?.syncCnavToHost?.(true); } catch { /* ignore */ }
    const { standaloneStage: curStage, activeReactSubPage: curReactSub, toyOpen: curToy, settingsWarmReady: curWarmReady } = overlayRef.current;
    if (!curStage && !curReactSub && !curToy) {
      captureCurrentMainTab('space');
    }
    if (curStage && curStage.url === url && !curReactSub && !curToy) {
      setStageFrameReady(true);
      setStageEntered(true);
      return;
    }
    pushCurrentOverlayToNavStack({ kind: 'stage', url });
    if (curStage && curStage.url !== url && !isSettingsStage(curStage)) {
      releaseStageGpuResources(stageFrameRef.current);
    }
    const matchedRoute = Object.entries(ABYSSAL_STAGE_MAP).find(([, v]) => v.url === url)?.[0];
    const openingSettings = matchedRoute === 'settings' || url === ABYSSAL_STAGE_MAP.settings?.url;
    if (!openingSettings) {
      releaseWarmSettingsIfMobile();
    }
    try {
      const cwPre = iframeRef.current?.contentWindow as any;
      cwPre?.DP?.releaseAuxGpu?.(true);
    } catch { /* ignore */ }
    setToyOpen(false);
    setExplicitNativeRoute(null);
    if (openingSettings && curWarmReady) {
      setSettingsPaused(false);
      setStageFrameReady(true);
    } else {
      setStageFrameReady(false);
    }
    setStageEntered(false);
    setStandaloneStage({ url, title, fallbackRoute: matchedRoute });
    requestAnimationFrame(() => setStageEntered(true));
  }, [captureCurrentMainTab, clearPendingCloseTimer, isSettingsStage, pushCurrentOverlayToNavStack, releaseStageGpuResources, releaseWarmSettingsIfMobile, setSettingsPaused]);

  const quotaRef = useRef(quota);
  quotaRef.current = quota;
  const roleNameRef = useRef(currentRole?.name || '当前角色');
  roleNameRef.current = currentRole?.name || '当前角色';

  const handleOpenVoiceCall = useCallback((aiId?: string) => {
    const app = useAppStore.getState();
    const targetId = aiId || app.currentAiId;
    if (!targetId || app.currentRoomId) return;
    clearPendingCloseTimer();
    setSettingsPaused(true);
    navStackRef.current = [];
    releaseStageGpuResources(stageFrameRef.current);
    setToyOpen(false);
    setExplicitNativeRoute(null);
    setStandaloneStage(null);
    setStageFrameReady(true);
    try { unlockCallPlayer(); ensureCallAudioContext(); } catch { /* ignore unlock failure outside direct gesture */ }
    if (app.currentAiId !== targetId) app.setCurrentAiId(targetId);
    if (app.currentPage !== 'chat') app.setPage('chat');
    setVoiceCallAiId(targetId);
  }, [clearPendingCloseTimer, releaseStageGpuResources, setSettingsPaused]);

  const handleOpenManualCompact = useCallback(() => {
    const q = quotaRef.current;
    if (!q.manualCompact || !q.manualCompactConfirmationScope || q.manualCompactBusy) return;
    const submit = q.manualCompact;
    const scope = q.manualCompactConfirmationScope;
    setManualCompactConfirm({
      scope,
      roleName: roleNameRef.current,
      submit: () => submit(scope),
    });
  }, []);

  useEffect(() => {
    setManualCompactConfirm(null);
  }, [quota.manualCompactConfirmationScope]);

  const handleStagePainted = useCallback((info: { ready: boolean; err?: string }) => {
    if (info.err) {
      setMainStageError(info.err);
    }
    setMainFrameReady(true);
  }, []);

  const bridge = useMemo(() => createPgyHostBridge({
    onOpenOverlayRoute: handleOpenOverlayRoute,
    onOpenStandaloneStage: handleOpenStandaloneStage,
    onCloseOverlay: handleCloseOverlay,
    onOpenVoiceCall: handleOpenVoiceCall,
    onOpenManualCompact: handleOpenManualCompact,
    onStagePainted: handleStagePainted,
    getSafeArea: readHostSafeArea,
  }), [handleCloseOverlay, handleOpenManualCompact, handleOpenOverlayRoute, handleOpenStandaloneStage, handleOpenVoiceCall, handleStagePainted, readHostSafeArea]);

  useEffect(() => {
    bridge.setHostQuotaBadge(quota);
  }, [bridge, quota]);

  const attachBridgeToFrame = useCallback((frame: HTMLIFrameElement | null) => {
    if (!frame) return;
    try {
      const cw = frame.contentWindow as any;
      if (cw) {
        cw.PGY_HOST_BRIDGE = bridge;
        cw.dispatchEvent?.(new CustomEvent('pgy-host-bridge-ready', { detail: bridge }));
      }
    } catch { /* same-origin ready guard */ }
    broadcastHostSafeArea(frame);
  }, [bridge, broadcastHostSafeArea]);

  useEffect(() => {
    (window as any).PGY_HOST_BRIDGE = bridge;
    attachBridgeToFrame(iframeRef.current);
    attachBridgeToFrame(stageFrameRef.current);
    attachBridgeToFrame(settingsFrameRef.current);
    const onMessage = (event: MessageEvent) => {
      const fromSettings = event.source === settingsFrameRef.current?.contentWindow;
      if (
        event.source !== iframeRef.current?.contentWindow &&
        event.source !== stageFrameRef.current?.contentWindow &&
        !fromSettings
      ) {
        return;
      }
      // Blob-backed iframes report origin === window.location.origin or 'null' depending on WebKit/Chromium frame policy;
      // event.source already proves exact identity of our own child iframe.
      if (event.origin && event.origin !== 'null') {
        if (event.origin !== window.location.origin) return;
      }
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'PGY_STAGE_EXIT' || data.type === 'PGY_CLOSE_STAGE') {
        handleCloseOverlay();
        return;
      }
      if (data.type === 'AGY_NAV') {
        const raw = String(data.route || '');
        const fid = String(data.featureId || '');
        if (raw.includes('switch-shell/classic') || fid === 'classic_v1' || fid === 'classic_shell') {
          bridge.switchShell('classic_v1');
          return;
        }
        if (raw === 'close-stage' || fid === 'close-stage') {
          handleCloseOverlay();
          return;
        }
        bridge.openRoute(fid || raw, data.payload || undefined);
      } else if (data.type === 'PGY_NAV' && data.target) {
        bridge.openRoute(String(data.target));
      } else if (data.type === 'PGY_CALL_HIM') {
        bridge.openRoute('chat');
      } else if (data.type === 'PGY_OCTOPUS_TOUCH' && data.payload) {
        bridge.onOctopusTouch(data.payload);
      } else if (data.type === 'PGY_ABYSSAL_READY') {
        setMainFrameReady(true);
        broadcastHostSafeArea(iframeRef.current);
        // Hydrate persisted mix-and-match state, custom presets, orb position & space shortcuts into the blob-backed main iframe (100% iOS Safari safe!)
        try {
          const savedMixRaw = localStorage.getItem('pgy_abyssal_mix_state_v1');
          const savedPresetsRaw = localStorage.getItem('pgy_abyssal_mix_presets_v1');
          iframeRef.current?.contentWindow?.postMessage({
            type: 'PGY_MIX_HYDRATE',
            state: savedMixRaw ? JSON.parse(savedMixRaw) : null,
            presets: savedPresetsRaw ? JSON.parse(savedPresetsRaw) : null,
          }, '*');
          const savedPosRaw = localStorage.getItem('pgy_cnav_pos_v1');
          const savedScRaw = localStorage.getItem('pgy_cnav_shortcuts_v1');
          iframeRef.current?.contentWindow?.postMessage({
            type: 'PGY_CNAV_FROM_HOST',
            action: 'hydrateCnav',
            norm: savedPosRaw ? JSON.parse(savedPosRaw) : null,
            shortcuts: savedScRaw ? JSON.parse(savedScRaw) : null,
          }, '*');
          const vvNow = window.visualViewport;
          iframeRef.current?.contentWindow?.postMessage({
            type: 'PGY_HOST_VV',
            managed: true,
            kbInset: 0,
            keyboardOpen: false,
            height: vvNow ? vvNow.height : window.innerHeight,
            offsetTop: vvNow ? vvNow.offsetTop : 0,
            innerHeight: window.innerHeight,
            settled: true,
          }, '*');
        } catch { /* ignore */ }
      } else if (data.type === 'PGY_CNAV_SYNC' && data.payload && typeof data.payload === 'object') {
        const p = data.payload as Partial<AbyssalCnavSyncState>;
        setCnavSync((prev) => ({
          ...prev,
          ...p,
          pos: p.pos && Number.isFinite(p.pos.x) && Number.isFinite(p.pos.y) ? p.pos : prev.pos,
          phoneRect: p.phoneRect && Number.isFinite(p.phoneRect.width) ? p.phoneRect : prev.phoneRect,
          shortcuts: Array.isArray(p.shortcuts) ? p.shortcuts : prev.shortcuts,
          features: Array.isArray(p.features) && p.features.length > 0 ? p.features : prev.features,
        }));
        try {
          if (p.norm && Number.isFinite(p.norm.x) && Number.isFinite(p.norm.y)) {
            localStorage.setItem('pgy_cnav_pos_v1', JSON.stringify(p.norm));
          }
          if (Array.isArray(p.shortcuts)) {
            localStorage.setItem('pgy_cnav_shortcuts_v1', JSON.stringify(p.shortcuts));
          }
        } catch { /* ignore */ }
      } else if (data.type === 'PGY_MIX_STATE_SYNC' && data.state && typeof data.state === 'object') {
        try { localStorage.setItem('pgy_abyssal_mix_state_v1', JSON.stringify(data.state)); } catch { /* ignore */ }
        if (typeof data.state.orb === 'number' && Number.isFinite(data.state.orb)) {
          const nextIdx = ((data.state.orb | 0) % 6 + 6) % 6;
          setCnavSync((prev) => (prev.styleIdx === nextIdx ? prev : { ...prev, styleIdx: nextIdx }));
        }
      } else if (data.type === 'PGY_MIX_PRESETS_SYNC' && Array.isArray(data.presets)) {
        try { localStorage.setItem('pgy_abyssal_mix_presets_v1', JSON.stringify(data.presets)); } catch { /* ignore */ }
      } else if (data.type === 'PGY_OPEN_MIX_STUDIO') {
        bridge.openRoute('chat');
        window.setTimeout(() => {
          try {
            const cw = iframeRef.current?.contentWindow as any;
            if (cw && typeof cw.openMixMatchStudio === 'function') {
              cw.openMixMatchStudio(0);
            }
          } catch { /* ignore */ }
        }, 420);
      } else if (data.type === 'PGY_STAGE_READY') {
        if (fromSettings) {
          if (data.stage !== 'settings') return;
          setSettingsWarmReady(true);
          broadcastHostSafeArea(settingsFrameRef.current);
        } else {

          setStageFrameReady(true);
          broadcastHostSafeArea(stageFrameRef.current);
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
    };
  }, [attachBridgeToFrame, bridge, broadcastHostSafeArea, handleCloseOverlay]);

  useEffect(() => {
    let cancelled = false;
    let blobUrl: string | null = null;
    setMainFrameReady(false);
    setEntryMissing(false);
    fetch('/abyssal/index.html', { cache: 'default' })
      .then(async (res) => {
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || (!ct.includes('html') && res.status >= 400)) {
          if (!cancelled) setEntryMissing(true);
          return;
        }
        const rawHtml = await res.text();
        if (cancelled) return;
        if (!rawHtml || (!rawHtml.includes('v18_bundle.js') && !rawHtml.includes('id="stage"'))) {
          setEntryMissing(true);
          return;
        }
        const { html, hashSuffix } = buildAbyssalBlobHtml(rawHtml, '/abyssal/index.html?host=1', window.location.origin);
        blobUrl = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
        setMainBlobSrc(`${blobUrl}${hashSuffix}`);
      })
      .catch(() => { if (!cancelled) setEntryMissing(true); });
    return () => {
      cancelled = true;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, []);

  // 拦截原生子页内部 <ArrowLeft> 调用 useAppStore.goBack()/setPage('chat'|'space'|'home') 的越级跳回：
  // 除非在角色/群聊页真正切换了角色或房间才进入聊天，否则一律按真父级栈严格退回上一层级！
  // Deep links set the React store before the embedded Lapis stage is ready. Apply that route once the stage can receive DP.go, or the app state and visible main tab diverge.
  useEffect(() => {
    if (!mainFrameReady || initialQueryRouteAppliedRef.current) return;
    initialQueryRouteAppliedRef.current = true;
    const requestedPage = new URLSearchParams(window.location.search).get('page');
    if (!requestedPage) return;
    const route = normalizeBridgeRoute(requestedPage);
    if (route) handleOpenOverlayRoute(route);
  }, [handleOpenOverlayRoute, mainFrameReady]);

  useEffect(() => {
    if (!activeReactSubPage || overlayClosing) return;
    if (hostDrivenPageRef.current === currentPage) {
      hostDrivenPageRef.current = null;
      return;
    }
    if (currentPage === activeReactSubPage) return;
    if ((ABYSSAL_MAIN_TABS as readonly string[]).includes(currentPage)) {
      const switchedTarget =
        currentPage === 'chat' &&
        (currentAiId !== subpageOpenCtxRef.current.aiId || currentRoomId !== subpageOpenCtxRef.current.roomId);
      if (switchedTarget) {
        handleOpenOverlayRoute('chat');
      } else {
        handleCloseOverlay();
      }
      return;
    }
    const normChild = normalizeBridgeRoute(currentPage);
    if (normChild && normChild !== activeReactSubPage) {
      handleOpenOverlayRoute(normChild);
    }
  }, [activeReactSubPage, currentAiId, currentPage, currentRoomId, handleCloseOverlay, handleOpenOverlayRoute, overlayClosing]);

  // Fetch stage documents on demand to avoid retaining every stage at launch.
  // 独立设置晶塔热驻留（首次进入立刻挂载、8座晶匣延后懒建零冻屏；切走即 PGY_STAGE_PAUSE 零能耗休眠，切回 0ms 瞬开！）
  useEffect(() => {
    if (!isSettingsActive || settingsBlobSrc) return undefined;
    const targetUrl = ABYSSAL_STAGE_MAP.settings?.url;
    if (!targetUrl || !isAllowedAbyssalStageUrl(targetUrl)) return undefined;
    let cancelled = false;
    setSettingsWarmReady(false);
    const safetyRevealTimer = window.setTimeout(() => {
      if (cancelled) return;
      cancelled = true;
      handleOpenOverlayRoute('settings', { forceNative: true, stageFailed: true });
    }, 12000);
    fetchStageRawHtmlCached(targetUrl)
      .then((rawHtml) => {
        if (cancelled) return;
        const { html, hashSuffix } = buildAbyssalBlobHtml(rawHtml, targetUrl, window.location.origin);
        const blobUrl = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
        settingsBlobUrlRef.current = blobUrl;
        setSettingsBlobSrc(`${blobUrl}${hashSuffix}`);
      })
      .catch(() => {
        if (cancelled) return;
        handleOpenOverlayRoute('settings', { forceNative: true, stageFailed: true });
      });
    return () => {
      cancelled = true;
      window.clearTimeout(safetyRevealTimer);
    };
  }, [isSettingsActive, settingsBlobSrc, handleOpenOverlayRoute]);

  useEffect(() => {
    if (!settingsBlobSrc) return;
    setSettingsPaused(!(isSettingsActive && !overlayClosing && !settingsMorphLeadActive));
  }, [isSettingsActive, overlayClosing, settingsBlobSrc, settingsMorphLeadActive, settingsWarmReady, setSettingsPaused]);

  useEffect(() => () => {
    clearSettingsMorphTimer();
    releaseStageGpuResources(settingsFrameRef.current);
    if (settingsBlobUrlRef.current) {
      URL.revokeObjectURL(settingsBlobUrlRef.current);
      settingsBlobUrlRef.current = null;
    }
  }, [releaseStageGpuResources]);

  useEffect(() => {
    const targetUrl = standaloneStage?.url;
    const fallbackRoute = standaloneStage?.fallbackRoute;
    if (!targetUrl || isSettingsStage(standaloneStage) || !isAllowedAbyssalStageUrl(targetUrl)) {
      setStageBlobSrc(null);
      if (!isSettingsStage(standaloneStage)) setStageFrameReady(true);
      return undefined;
    }
    let cancelled = false;
    let blobUrl: string | null = null;
    setStageBlobSrc(null);
    setStageFrameReady(false);
    const safetyRevealTimer = window.setTimeout(() => {
      if (cancelled || blobUrl) return;
      cancelled = true;
      if (fallbackRoute) handleOpenOverlayRoute(fallbackRoute, { forceNative: true });
      else setStandaloneStage(null);
    }, 12000);
    fetchStageRawHtmlCached(targetUrl)
      .then((rawHtml) => {
        if (cancelled) return;
        const { html, hashSuffix } = buildAbyssalBlobHtml(rawHtml, targetUrl, window.location.origin);
        blobUrl = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
        setStageBlobSrc(`${blobUrl}${hashSuffix}`);
      })
      .catch(() => {
        if (cancelled) return;
        if (fallbackRoute) handleOpenOverlayRoute(fallbackRoute, { forceNative: true });
        else {
          setStandaloneStage(null);
          setStageFrameReady(true);
        }
      });
    return () => {
      cancelled = true;
      window.clearTimeout(safetyRevealTimer);
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [standaloneStage, isSettingsStage, handleOpenOverlayRoute]);

  // 显存保护与丝滑切回：在前台构成门扉过渡就绪后静默暂停背景主 WebGL，退出瞬间立刻解锁恢复，杜绝 iOS Safari 多 WebGL 上下文超限与静图死锁！
  const settingsSolidifying = isSettingsActive && settingsMorphLeadActive;
  const hasForegroundOverlay = !!((standaloneStage && !settingsSolidifying) || activeReactSubPage || toyOpen || voiceCallAiId);
  useEffect(() => {
    let freezeTimer: number | null = null;
    try {
      const cw = iframeRef.current?.contentWindow as any;
      if (!cw) return undefined;
      if (hasForegroundOverlay && !overlayClosing) {
        if (standaloneStage) {
          try { cw.DP?.releaseAuxGpu?.(true); } catch { /* ignore */ }
        }
        if (isSettingsActive) {
          try { cw.DP?.freeze?.(); } catch { /* ignore */ }
        } else {
          freezeTimer = window.setTimeout(() => {
            try { cw.DP?.freeze?.(); } catch { /* ignore */ }
          }, standaloneStage ? 16 : 260);
        }
      } else {
        cw.DP?.run?.();
      }
    } catch { /* ignore */ }
    return () => {
      if (freezeTimer !== null) window.clearTimeout(freezeTimer);
      try {
        const cw = iframeRef.current?.contentWindow as any;
        if (!hasForegroundOverlay || overlayClosing) cw?.DP?.run?.();
      } catch { /* ignore */ }
    };
  }, [hasForegroundOverlay, isSettingsActive, overlayClosing, mainFrameReady, standaloneStage]);

  // iOS 顶部状态栏黑块消除 + 宿主 visualViewport 软键盘实时桥接（杜绝 Blob iframe 内视口不缩导致输入框被键盘盖住）
  useEffect(() => {
    const topColor = '#03050a';
    document.documentElement.style.backgroundColor = topColor;
    document.documentElement.style.setProperty('--pgy-resume-paint-color', topColor);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', topColor);
  }, [currentPage, hasForegroundOverlay]);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return undefined;
    // 复用主线真机验证的 keyboardViewport 防抽搐闸门（五七二/九一〇/三〇四〇/三七一〇/五七九〇批）：
    // 1) 开态绝不在 scroll/resize 回调里调用 window.scrollTo(0,0) 与 WebKit 抢滚动；
    // 2) 过滤 vh < 45% 基线的 WebKit 动画谎言帧并按 55% 生理上限钳制；
    // 3) 翻转帧（开/关瞬间）立即提交 0ms 贴合，动画连发帧静默等待 96ms 稳定帧单次校准，零抽搐；
    // 4) 仅在键盘真正关闭后清理外层视觉/文档平移残留（翻转 + 96ms + 500ms 迟发兜底）。
    let baseline = retainKeyboardViewportBaseline({
      baselineHeight: window.innerHeight,
      baselineWidth: window.innerWidth,
      layoutHeight: window.innerHeight,
      layoutWidth: window.innerWidth,
      visualHeight: vv.height,
      visualOffsetTop: vv.offsetTop,
    });
    let prevOpen = false;
    let lastCommittedInset = 0;
    let lastPostedInset = -1;
    let lastPostedOpen = false;
    let rafId: number | null = null;
    let settleTimer: number | null = null;
    let lateCloseTimer: number | null = null;
    let lateCloseUsed = false;

    const postToFrames = (payload: Record<string, unknown>) => {
      try { iframeRef.current?.contentWindow?.postMessage(payload, '*'); } catch { /* ignore */ }
      try { stageFrameRef.current?.contentWindow?.postMessage(payload, '*'); } catch { /* ignore */ }
      try { settingsFrameRef.current?.contentWindow?.postMessage(payload, '*'); } catch { /* ignore */ }
    };

    const cleanupClosedPan = () => {
      const docScrollTop = Math.max(
        0,
        Math.round(window.scrollY || 0),
        Math.round(document.documentElement?.scrollTop || 0),
        Math.round(document.body?.scrollTop || 0),
      );
      const bodyTop = document.body?.getBoundingClientRect().top || 0;
      const boxPan = Math.max(0, Math.round(-bodyTop));
      const visualOffsetTop = Math.max(0, Math.round(vv.offsetTop || 0));
      if (isVisualOnlyViewportResidual({ visualOffsetTop, boxPan, docScrollTop })) {
        forceVisualViewportReclamp();
      } else if (docScrollTop >= 1 || boxPan >= 2 || visualOffsetTop >= 2) {
        restoreOuterViewportPan();
      }
    };

    const sample = (viewportSettled: boolean) => {
      const layoutHeight = Math.max(0, Math.round(window.innerHeight || 0));
      const layoutWidth = Math.max(0, Math.round(window.innerWidth || 0));
      const visualHeight = Math.max(0, Math.round(vv.height || 0));
      const visualOffsetTop = Math.max(0, Math.round(vv.offsetTop || 0));
      baseline = retainKeyboardViewportBaseline({
        baselineHeight: baseline.baselineHeight,
        baselineWidth: baseline.baselineWidth,
        layoutHeight,
        layoutWidth,
        visualHeight,
        visualOffsetTop,
      });
      const stageBottom = iframeRef.current?.getBoundingClientRect().bottom || layoutHeight;
      const state = resolveKeyboardViewport({
        baselineHeight: baseline.baselineHeight,
        layoutHeight,
        visualHeight,
        visualOffsetTop,
        stageBottom,
      });

      // 拦下 WebKit 键盘动画中途的生理不可能谎言帧（如 vh=149px），绝不把输入框甩去屏幕顶部
      if (state.keyboardOpen && !isTrustedOpenKeyboardGeometry({ baselineHeight: baseline.baselineHeight, visualHeight })) {
        return;
      }

      const keyboardStateChanged = state.keyboardOpen !== prevOpen;
      if (!shouldCommitKeyboardInset({ keyboardStateChanged, keyboardOpen: state.keyboardOpen, viewportSettled })) {
        return;
      }

      const safeInset = state.keyboardOpen
        ? resolvePhysiologicalKeyboardInset({
            inset: state.keyboardInset,
            baselineHeight: baseline.baselineHeight,
            lastCommittedInset,
          })
        : 0;

      // 四五一〇 / 五三九〇收缩世界门：iOS 26 standalone 键盘期收紧外层 100lvh 壳高至 visibleBottom，彻底消除整屏剧烈上顶与回弹卡顿！
      const rootEl = document.documentElement;
      const isStandaloneApp =
        window.matchMedia?.('(display-mode: standalone)').matches === true ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true;
      const shrunkWorld = resolveShrunkKeyboardWorld({
        keyboardOpen: state.keyboardOpen,
        viewportSettled,
        keyboardStateChanged,
        layoutHeight,
        visibleBottom: state.visibleBottom,
        visualHeight,
        baselineHeight: baseline.baselineHeight,
        standalone: isStandaloneApp,
      });
      let effectiveInset = safeInset;
      if (shrunkWorld.shrunk) {
        rootEl.style.setProperty('--kb-shrunk-shell-height', `${shrunkWorld.shellHeight}px`);
        rootEl.classList.add('kb-shrunk-world');
        effectiveInset = 0;
      } else if (!state.keyboardOpen || viewportSettled || keyboardStateChanged) {
        rootEl.classList.remove('kb-shrunk-world');
        rootEl.style.removeProperty('--kb-shrunk-shell-height');
      }

      prevOpen = state.keyboardOpen;
      if (state.keyboardOpen) {
        lastCommittedInset = effectiveInset;
        lateCloseUsed = false;
        if (lateCloseTimer !== null) {
          window.clearTimeout(lateCloseTimer);
          lateCloseTimer = null;
        }
      } else {
        lastCommittedInset = 0;
        if (keyboardStateChanged || viewportSettled) {
          cleanupClosedPan();
        }
        if (keyboardStateChanged && !lateCloseUsed) {
          if (lateCloseTimer !== null) window.clearTimeout(lateCloseTimer);
          lateCloseTimer = window.setTimeout(() => {
            lateCloseTimer = null;
            const docScrollTop = Math.max(0, Math.round(window.scrollY || 0), Math.round(document.documentElement?.scrollTop || 0));
            const boxPan = Math.max(0, Math.round(-(document.body?.getBoundingClientRect().top || 0)));
            const vOff = Math.max(0, Math.round(vv.offsetTop || 0));
            if (shouldFireLateCloseRestore({
              keyboardOpen: prevOpen,
              inputFocused: false,
              visualOffsetTop: vOff,
              boxPan,
              docScrollTop,
              usedThisClose: lateCloseUsed,
            })) {
              lateCloseUsed = true;
              cleanupClosedPan();
            }
          }, LATE_CLOSE_RESTORE_DELAY_MS);
        }
      }

      if (keyboardStateChanged || lastPostedOpen !== state.keyboardOpen || Math.abs(effectiveInset - lastPostedInset) >= 3) {
        lastPostedInset = effectiveInset;
        lastPostedOpen = state.keyboardOpen;
        postToFrames({
          type: 'PGY_HOST_VV',
          managed: true,
          kbInset: effectiveInset,
          keyboardOpen: state.keyboardOpen,
          height: visualHeight,
          offsetTop: visualOffsetTop,
          innerHeight: layoutHeight,
          settled: viewportSettled,
        });
      }
    };

    const onViewportActivity = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          sample(false);
        });
      }
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        sample(true);
      }, 96);
    };

    vv.addEventListener('resize', onViewportActivity);
    vv.addEventListener('scroll', onViewportActivity);
    window.addEventListener('resize', onViewportActivity);
    return () => {
      vv.removeEventListener('resize', onViewportActivity);
      vv.removeEventListener('scroll', onViewportActivity);
      window.removeEventListener('resize', onViewportActivity);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      if (lateCloseTimer !== null) window.clearTimeout(lateCloseTimer);
      document.documentElement.classList.remove('kb-shrunk-world');
      document.documentElement.style.removeProperty('--kb-shrunk-shell-height');
    };
  }, []);

  // 60FPS iPhone GPU 排他保护：只要设置晶塔 / 塔罗 / 点歌 / 共读 / 3D客厅 / 语音通话 / 任意空间子页覆盖主舞台，
  // 立即通知底层主 iframe 暂停其 28,000 粒子 Three.js 与 60Hz Canvas 循环，释放 50%+ 显卡算力，退出即刻无损恢复！
  const voiceCallCovering = Boolean(
    !inRoom && (voiceCallAiId || (incomingCall && incomingCall.fromAiId === currentAiId && currentPage === 'chat'))
  );
  const mainFrameOccluded = Boolean(
    !overlayClosing && (Boolean(standaloneStage) || isSettingsActive || Boolean(activeReactSubPage) || toyOpen || voiceCallCovering)
  );
  useEffect(() => {
    try {
      iframeRef.current?.contentWindow?.postMessage({ type: 'PGY_HOST_OCCLUDED', occluded: mainFrameOccluded }, '*');
    } catch { /* ignore */ }
  }, [mainFrameOccluded, mainFrameReady]);

  // 仅在冷启动首屏未就绪时按 220ms 宽限挂载数字水滴加载层；切换任何二级舞台/子页绝不重播开屏动画！
  const isWaitingForRealLoad = !entryMissing && !mainFrameReady;

  return (
    <div className="fixed inset-0 bg-[#03050a] text-[#dce6f7] overflow-hidden select-none" data-pgy-shell="abyssal_v2">
      <div
        ref={safeProbeRef}
        aria-hidden="true"
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: 0,
          height: 0,
          paddingTop: 'env(safe-area-inset-top, 0px)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          pointerEvents: 'none',
          visibility: 'hidden',
        }}
      />
      {/* 11-16 最早敲定的第一款 0.85x 数字水滴条件加载层：220ms 内就绪绝不强播，长按 5 秒紧急切回旧版前端 */}
      <SettledWaterDropLoader
        active={isWaitingForRealLoad}
        graceMs={220}
        emergencyHoldMs={5000}
        onEmergencyFallback={handleEmergencyFallbackToClassic}
      />

      {mainBlobSrc && (
        <iframe
          ref={iframeRef}
          src={mainBlobSrc}
          title="Abyssal Nocturne Shell"
          onLoad={(e) => {
            const frameEl = e.currentTarget;
            attachBridgeToFrame(frameEl);
            let checks = 0;
            const pollReady = () => {
              checks += 1;
              try {
                const cw = frameEl.contentWindow as any;
                if (cw?.DP?.err || cw?.S?.err) {
                  setMainStageError(String(cw.DP?.err || cw.S?.err));
                  setMainFrameReady(true);
                  return;
                }
                if (cw?.DP?.ready) {
                  try {
                    const savedMixRaw = localStorage.getItem('pgy_abyssal_mix_state_v1');
                    const savedPresetsRaw = localStorage.getItem('pgy_abyssal_mix_presets_v1');
                    if ((savedMixRaw || savedPresetsRaw) && typeof cw.hydratePersistedMixFromHost === 'function') {
                      cw.hydratePersistedMixFromHost(
                        savedMixRaw ? JSON.parse(savedMixRaw) : null,
                        savedPresetsRaw ? JSON.parse(savedPresetsRaw) : null,
                      );
                    }
                    const savedPosRaw = localStorage.getItem('pgy_cnav_pos_v1');
                    const savedScRaw = localStorage.getItem('pgy_cnav_shortcuts_v1');
                    if (typeof cw.applyCnavFromHost === 'function') {
                      cw.applyCnavFromHost({
                        action: 'hydrateCnav',
                        norm: savedPosRaw ? JSON.parse(savedPosRaw) : null,
                        shortcuts: savedScRaw ? JSON.parse(savedScRaw) : null,
                      });
                    } else if (typeof cw.syncCnavToHost === 'function') {
                      cw.syncCnavToHost(true);
                    }
                  } catch { /* ignore */ }
                  setMainFrameReady(true);
                  return;
                }
                if (checks >= 35) {
                  if (!cw?.DP) setMainStageError('stage-init-timeout');
                  setMainFrameReady(true);
                  return;
                }
                window.setTimeout(pollReady, 80);
              } catch {
                setMainFrameReady(true);
              }
            };
            pollReady();
          }}
          style={{ backgroundColor: '#03050a', colorScheme: 'dark' }}
          className={`w-full h-full border-0 block bg-[#03050a] transition-opacity duration-[320ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            ((standaloneStage && !isSettingsActive) || activeReactSubPage || toyOpen) && !overlayClosing
              ? 'opacity-20 pointer-events-none'
              : (isSettingsActive && !settingsSolidifying && !overlayClosing ? 'pointer-events-none opacity-100' : 'opacity-100')
          }`}
          allow="microphone; autoplay; bluetooth; clipboard-read; clipboard-write"
        />
      )}

      {mainStageError && !entryMissing && (
        <div
          data-pgy-abyssal-error-bar="1"
          className="fixed top-3 left-4 right-4 z-[85] flex items-center justify-between gap-3 px-4 py-2.5 bg-[#03050a]/92 backdrop-blur-md border-l-2 border-[#4558d8] border-b border-b-[#9eb4dc]/25 text-[#eef4ff]"
          style={{ marginTop: 'max(env(safe-area-inset-top, 0px), var(--pgy-safe-top, 0px))' }}
        >
          <span className="text-xs text-[#dce6f7]/90 truncate">当前设备 3D 视图初始化受阻，可一键无损切回经典版</span>
          <button
            type="button"
            onClick={handleEmergencyFallbackToClassic}
            className="shrink-0 px-3 py-1 text-xs tracking-[0.12em] text-[#eef4ff] bg-[#242e7d]/60 border-b border-[#4558d8] active:opacity-80"
          >
            ↺ 切回旧版前端
          </button>
        </div>
      )}

      {entryMissing && (
        <div className="fixed inset-0 z-[40] bg-[#03050a]/95 backdrop-blur-xl flex flex-col items-center justify-center px-6 text-center">
          <div className="text-[11px] tracking-[0.28em] uppercase text-[#9eb4dc]/70 mb-2">00 · ABYSSAL SHELL STAGING</div>
          <div className="font-serif italic text-2xl text-[#eef4ff] mb-3">Meridian Sanctuary</div>
          <p className="text-xs text-[#9eb4dc]/80 max-w-xs leading-relaxed mb-6">
            深海星图新前端视图包正在挂载准备中，你可以随时一键无损切回当前经典旧版前端，所有聊天与设置 100% 保留。
          </p>
          <button
            type="button"
            onClick={() => setUiShellMode('classic_v1')}
            className="px-5 py-2.5 text-xs tracking-[0.14em] text-[#eef4ff] border-b border-[#4558d8] bg-[#121968]/40 active:opacity-80 transition"
          >
            ↺ 切回经典旧版前端
          </button>
        </div>
      )}

      {/* 独立 3D 客厅 / 独立设置主殿 / 珊瑚树 / 塔罗 / 共读 / 点歌台 / 时间规划 / 小游戏 / 真通用星盘高定全屏子舞台覆盖层 */}
      {standaloneStage && (!isSettingsActive || !settingsWarmReady) && (
        <StagePortalVeil title={standaloneStage.title} visible={!activeStageReady && !overlayClosing} />
      )}
      {settingsBlobSrc && (
        <div
          data-pgy-warm-settings-layer="1"
          className={`fixed inset-0 bg-transparent transition-opacity duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity] ${
            isSettingsActive
              ? (!overlayClosing && stageEntered && settingsWarmReady && !settingsMorphLeadActive
                  ? 'z-[60] opacity-100 pointer-events-auto'
                  : 'z-[60] opacity-0 pointer-events-none')
              : 'z-[-1] opacity-0 pointer-events-none'
          }`}
        >
          <iframe
            ref={settingsFrameRef}
            src={settingsBlobSrc}
            title={ABYSSAL_STAGE_MAP.settings?.title || '04 · Resonance'}
            onLoad={(e) => {
              const frameEl = e.currentTarget;
              const loadedDocument = frameEl.contentDocument;
              attachBridgeToFrame(frameEl);
              let settled = false;
              const checkNotWhite = (): boolean => {
                try {
                  const doc = frameEl.contentDocument;
                  if (!doc?.body) return false;
                  return !!doc.querySelector('canvas,button,input') || !!doc.body.innerText.trim();
                } catch {
                  return true;
                }
              };
              const reveal = () => {
                if (settled) return;
                settled = true;
                if (!frameEl.isConnected || frameEl.contentDocument !== loadedDocument || frameEl.src === 'about:blank') return;
                if (!checkNotWhite()) {
                  handleOpenOverlayRoute('settings', { forceNative: true, stageFailed: true });
                  return;
                }
                setSettingsWarmReady(true);
              };
              const hardStop = window.setTimeout(reveal, 4800);
              try {
                const cw = frameEl.contentWindow;
                if (!cw || typeof cw.requestAnimationFrame !== 'function') { window.clearTimeout(hardStop); reveal(); return; }
                let last = 0, smooth = 0;
                const tick = (now: number) => {
                  if (settled) return;
                  if (last > 0) smooth = (now - last) < 42 ? smooth + 1 : 0;
                  last = now;
                  if (smooth >= 2) { window.clearTimeout(hardStop); reveal(); return; }
                  cw.requestAnimationFrame(tick);
                };
                cw.requestAnimationFrame(tick);
              } catch {
                window.clearTimeout(hardStop);
                reveal();
              }
            }}
            style={{ backgroundColor: '#03050a', colorScheme: 'dark' }}
            className="w-full h-full border-0 block bg-[#03050a]"
            allow="microphone; autoplay; bluetooth; clipboard-read; clipboard-write"
          />
        </div>
      )}
      {standaloneStage && !isSettingsActive && (
        <div
          className={`fixed inset-0 z-[60] bg-[#03050a] transition-[opacity,transform] duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity,transform] ${
            overlayClosing || !stageEntered || !stageFrameReady
              ? 'opacity-0 scale-[1.018] pointer-events-none'
              : 'opacity-100 scale-100'
          }`}
        >
          {stageBlobSrc && (
            <iframe
              ref={stageFrameRef}
              src={stageBlobSrc}
              data-stage-url={standaloneStage.url}
              title={standaloneStage.title || 'Abyssal Stage'}
              onLoad={(e) => {
                const frameEl = e.currentTarget;
                const loadedDocument = frameEl.contentDocument;
                attachBridgeToFrame(frameEl);
                // 白屏哨兵 + 顺滑首帧门禁：
                // 1) 若 iOS WebKit 杀掉子进程或文档为空/纯白，自动切到真实完整列表台，绝不留纯白屏；
                // 2) 正常加载时等着色器编译完连续跑出 2 帧顺滑帧（<42ms）再淡入。
                let settled = false;
                const checkNotWhite = (): boolean => {
                  try {
                    const doc = frameEl.contentDocument;
                    if (!doc?.body) return false;
                    return !!doc.querySelector('canvas,button,input') || !!doc.body.innerText.trim();
                  } catch {
                    return true;
                  }
                };
                const reveal = () => {
                  if (settled) return;
                  settled = true;
                  if (!frameEl.isConnected || frameEl.contentDocument !== loadedDocument || frameEl.src === 'about:blank') return;
                  if (!checkNotWhite() && standaloneStage?.fallbackRoute) {
                    handleOpenOverlayRoute(standaloneStage.fallbackRoute, { forceNative: true });
                    return;
                  }
                  setStageFrameReady(true);
                };
                const hardStop = window.setTimeout(reveal, standaloneStage?.url?.includes('tarot_stage') ? 7500 : 4800);
                // All 9 heavy WebGL stages emit explicit PGY_STAGE_READY ONLY after their first real WebGL frame paints!
                if (
                  standaloneStage?.url?.includes('tarot_stage') ||
                  standaloneStage?.url?.includes('living_room_3d') ||
                  standaloneStage?.url?.includes('music_stage') ||
                  standaloneStage?.url?.includes('reading_stage') ||
                  standaloneStage?.url?.includes('pomodoro_stage') ||
                  standaloneStage?.url?.includes('coral_memory') ||
                  standaloneStage?.url?.includes('universal_hub') ||
                  standaloneStage?.url?.includes('collections_stage') ||
                  standaloneStage?.url?.includes('diary_stage') ||
                  standaloneStage?.url?.includes('/templates/')
                ) {
                  return;
                }
                try {
                  const cw = frameEl.contentWindow;
                  if (!cw || typeof cw.requestAnimationFrame !== 'function') { window.clearTimeout(hardStop); reveal(); return; }
                  let last = 0, smooth = 0;
                  const tick = (now: number) => {
                    if (settled) return;
                    if (last > 0) smooth = (now - last) < 42 ? smooth + 1 : 0;
                    last = now;
                    if (smooth >= 2) { window.clearTimeout(hardStop); reveal(); return; }
                    cw.requestAnimationFrame(tick);
                  };
                  cw.requestAnimationFrame(tick);
                } catch {
                  window.clearTimeout(hardStop);
                  reveal();
                }
              }}
              style={{ backgroundColor: '#03050a', colorScheme: 'dark' }}
              className={`w-full h-full border-0 block bg-[#03050a] transition-opacity duration-300 ${
                stageFrameReady ? 'opacity-100' : 'opacity-0'
              }`}
              allow="microphone; autoplay; bluetooth; clipboard-read; clipboard-write"
            />
          )}
        </div>
      )}

      {/* 1:1 全量统一常驻非球形悬浮标（6款款式、坐标、外圈5花瓣、内圈+其它/手机/列表台/停漫游、快捷管理弹窗与主页面100%像素同步、零跳变） */}
      {(() => {
        const showHostOrb = !!(
          !voiceCallAiId &&
          (activeReactSubPage ||
            toyOpen ||
            (standaloneStage &&
              activeStageReady &&
              (!isSettingsActive ||
                overlayClosing ||
                (!settingsMorphLeadActive && stageEntered))))
        );
        if (!showHostOrb) return null;
        const activeHostOrbTab: AbyssalHostOrbTab = (isSettingsActive || activeReactSubPage === 'settings')
          ? 'settings'
          : ((standaloneStage || activeReactSubPage || toyOpen) ? 'space' : (currentPage === 'roaming' ? 'roaming' : (currentPage === 'home' || currentPage === 'chat' || currentPage === 'space' ? currentPage : 'chat')));
        const stageNativeListRoute =
          standaloneStage &&
          stageFrameReady &&
          standaloneStage.fallbackRoute &&
          standaloneStage.fallbackRoute !== 'settings' &&
          standaloneStage.fallbackRoute !== 'room'
            ? standaloneStage.fallbackRoute
            : null;
        return (
          <AbyssalHostOrb
            sync={cnavSync}
            activeTab={activeHostOrbTab}
            open={hostOrbOpen}
            closing={overlayClosing}
            nativeListLabel={stageNativeListRoute ? '列表' : undefined}
            onOpenNativeList={
              stageNativeListRoute
                ? () => handleOpenOverlayRoute(stageNativeListRoute, { forceNative: true })
                : undefined
            }
            onOpenChange={setHostOrbOpen}
            onSelectTab={(tab) => {
              if (tab === activeHostOrbTab && tab === 'settings') return;
              handleOpenOverlayRoute(tab, tab === 'settings' ? { openStandaloneStage: true } : undefined);
            }}
            onPosChange={(nextPos, commit) => {
              if (!commit) return;
              setCnavSync((prev) => {
                const W = prev.W > 100 ? prev.W : window.innerWidth;
                const H = prev.H > 100 ? prev.H : window.innerHeight;
                const minX = 4;
                const maxX = Math.max(minX, W - 60);
                const minY = (prev.safeTop || 0) + 56;
                const maxY = Math.max(minY + 40, H - (prev.safeBot || 0) - 68);
                const nextNorm = commit
                  ? {
                      x: maxX === minX ? 1 : Math.max(0, Math.min(1, (nextPos.x - minX) / (maxX - minX))),
                      y: maxY === minY ? 0.22 : Math.max(0, Math.min(1, (nextPos.y - minY) / (maxY - minY))),
                    }
                  : prev.norm;
                if (commit && nextNorm) {
                  try { localStorage.setItem('pgy_cnav_pos_v1', JSON.stringify(nextNorm)); } catch { /* ignore */ }
                }
                return {
                  ...prev,
                  pos: nextPos,
                  norm: nextNorm,
                  dockedR: nextPos.x >= W - 62,
                  dockedL: nextPos.x <= 8,
                };
              });
              sendCnavToMain({ action: 'setPos', pos: nextPos, commit });
            }}
            onStyleChange={(nextStyleIdx) => {
              const safeIdx = ((nextStyleIdx | 0) % 6 + 6) % 6;
              setCnavSync((prev) => ({ ...prev, styleIdx: safeIdx }));
              try {
                const rawMix = localStorage.getItem('pgy_abyssal_mix_state_v1');
                const parsed = rawMix ? JSON.parse(rawMix) : {};
                parsed.orb = safeIdx;
                localStorage.setItem('pgy_abyssal_mix_state_v1', JSON.stringify(parsed));
              } catch { /* ignore */ }
              sendCnavToMain({ action: 'setStyle', styleIdx: safeIdx });
            }}
            onShortcutsChange={(nextShortcuts) => {
              setCnavSync((prev) => ({ ...prev, shortcuts: nextShortcuts }));
              try { localStorage.setItem('pgy_cnav_shortcuts_v1', JSON.stringify(nextShortcuts)); } catch { /* ignore */ }
              sendCnavToMain({ action: 'setShortcuts', shortcuts: nextShortcuts });
            }}
            onOpenShortcut={(fid) => {
              handleOpenOverlayRoute(fid);
            }}
            onOpenMixStudio={() => {
              handleOpenOverlayRoute('chat');
              window.setTimeout(() => {
                try {
                  const cw = iframeRef.current?.contentWindow as any;
                  if (cw && typeof cw.openMixMatchStudio === 'function') {
                    cw.openMixMatchStudio(0);
                  }
                } catch { /* ignore */ }
              }, 380);
            }}
            onTogglePhonePlay={() => {
              if (cnavSync.phonePlayActive) {
                setCnavSync((prev) => ({ ...prev, phonePlayActive: false }));
                sendCnavToMain({ action: 'stopPhonePlay' });
              } else {
                handleOpenOverlayRoute('phone');
              }
            }}
            onStopRoam={() => {
              setCnavSync((prev) => ({ ...prev, roamActive: false }));
              sendCnavToMain({ action: 'stopRoam' });
            }}
          />
        );
      })()}



      {/* 显式打开的原生全功能专页（包裹四重异构空间分境与高分光学底衬，带独立错误边界防崩壳） */}
      {activeReactSubPage && !toyOpen && (
        <AbyssalSubpageChrome
          route={activeReactSubPage}
          closing={overlayClosing}
          parentBackLabel={
            navStackRef.current.length > 0
              ? (navStackRef.current[navStackRef.current.length - 1].kind === 'stage' &&
                isSettingsStage((navStackRef.current[navStackRef.current.length - 1] as { kind: 'stage'; stage: OverlayStageSpec }).stage)
                  ? '返回晶塔'
                  : '返回上一页')
              : (originTabRef.current === 'home' ? '返回主页' : originTabRef.current === 'roam' ? '返回漫游' : originTabRef.current === 'chat' ? '返回聊天' : '返回空间')
          }
          onBack={handleCloseOverlay}
          onOpenStage={handleOpenStandaloneStage}
        >
          <AppErrorBoundary resetKey={`abyssal-sub-${activeReactSubPage}`}>
            {renderSubPage(activeReactSubPage)}
          </AppErrorBoundary>
        </AbyssalSubpageChrome>
      )}

      {/* 跨子页/跨角色深海星图来电轻横条（不在非 chat 页直接挂 VoiceCallOverlay，避免触发切页保护自关） */}
      {!voiceCallAiId && incomingCall && !inRoom && (incomingCall.fromAiId !== currentAiId || currentPage !== 'chat') && (
        <div
          className="fixed top-3 left-4 right-4 z-[9000] flex items-center justify-between gap-3 px-4 py-3 bg-[#03050a]/95 backdrop-blur-md border-l-2 border-[#4558d8] border-b border-b-[#9eb4dc]/25 text-[#eef4ff]"
          style={{ marginTop: 'max(env(safe-area-inset-top, 0px), var(--pgy-safe-top, 0px))' }}
          role="region"
          aria-label="角色语音来电提醒"
        >
          <div className="min-w-0">
            <div className="text-[10px] tracking-[0.22em] uppercase text-[#9eb4dc]/75">INCOMING VOICE CALL</div>
            <div className="text-[13px] font-serif text-[#eef4ff] truncate mt-0.5">
              {roles.find((r) => r.id === incomingCall.fromAiId)?.name || 'TA'} · {incomingCall.text || '想和你语音通话'}
            </div>
          </div>
          <div className="flex items-center gap-4 shrink-0 text-[11.5px] tracking-[0.12em]">
            <button
              type="button"
              onClick={() => { void declineIncomingRoleCall(incomingCall); }}
              className="text-[#9eb4dc]/75 border-b border-[#9eb4dc]/35 pb-0.5 active:opacity-75"
            >
              婉拒
            </button>
            <button
              type="button"
              onClick={() => {
                try { unlockCallPlayer(); ensureCallAudioContext(); } catch { /* ignore */ }
                setToyOpen(false);
                setStandaloneStage(null);
                setStageFrameReady(true);
                const app = useAppStore.getState();
                if (app.currentAiId !== incomingCall.fromAiId) app.setCurrentAiId(incomingCall.fromAiId);
                if (app.currentPage !== 'chat') app.setPage('chat');
              }}
              className="text-[#eef4ff] border-b border-[#4558d8] bg-[#242e7d]/45 px-2.5 py-1 active:opacity-80"
            >
              接听
            </button>
          </div>
        </div>
      )}

      {/* 真实双向语音通话全屏层（仅在当前角色 chat 态挂载，符合 1106 生命周期契约） */}
      {(voiceCallAiId || (incomingCall && incomingCall.fromAiId === currentAiId && currentPage === 'chat')) && !inRoom && (
        <VoiceCallBoundary onClose={() => { setVoiceCallAiId(null); if (incomingCall) clearIncomingCall(incomingCall.id); }}>
          <Suspense fallback={null}>
            <VoiceCallOverlay
              aiId={voiceCallAiId || incomingCall!.fromAiId}
              mode={!voiceCallAiId && incomingCall ? 'callee' : 'caller'}
              invite={!voiceCallAiId && incomingCall ? incomingCall : undefined}
              onAccept={answerIncomingRoleCall}
              onDecline={(inv) => { void declineIncomingRoleCall(inv); }}
              onSend={(text) => {
                const target = voiceCallAiId || incomingCall?.fromAiId || currentAiId;
                void useChatStore.getState().queueSend(text, undefined, target);
              }}
              onClose={() => { setVoiceCallAiId(null); if (incomingCall) clearIncomingCall(incomingCall.id); }}
            />
          </Suspense>
        </VoiceCallBoundary>
      )}

      {/* 真实同窗压缩确认弹窗 */}
      {manualCompactConfirm && manualCompactConfirm.scope === quota.manualCompactConfirmationScope && (
        <ManualCompactConfirmDialog
          roleName={manualCompactConfirm.roleName}
          onCancel={() => setManualCompactConfirm(null)}
          onConfirm={() => {
            const confirmed = manualCompactConfirm;
            setManualCompactConfirm(null);
            if (!quota.manualCompactBusy && confirmed.scope === quota.manualCompactConfirmationScope) {
              confirmed.submit();
            }
          }}
        />
      )}
    </div>
  );
}
