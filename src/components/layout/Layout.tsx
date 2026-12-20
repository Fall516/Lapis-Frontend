import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef, memo } from 'react';
import { RefreshCw, AlertTriangle, X } from 'lucide-react';
import { BottomNav } from './BottomNav';
import { MusicMiniPlayer } from '../MusicPlayer';
import { AmbientStars } from '../AmbientStars';
import { AmbientMotionLayer } from '../AmbientMotionLayer';
import { PolarEffects } from '../PolarEffects';
import { FarmEffects } from '../FarmEffects';
import { CelestialEffects } from '../CelestialEffects';
import { ThemeBackgroundLayer } from '../ThemeBackgroundLayer';
import { DEFAULT_CLAUDE_SUB_MODEL, effSlotImg, useAppStore } from '../../stores/appStore';
import { useRoamStore } from '../../stores/roamStore';
import { useChatStore } from '../../stores/chatStore';
import { isClaudeOfficialModelId } from '../../utils/modelOwners';
import type { StorageFailureDetail } from '../../utils/storageFailure';
import { dismissStorageFailureNotice } from '../../utils/storageFailure';
import { SETTINGS_SAVE_EVENT, type SettingsSaveStatus } from '../../utils/settingsArchiveGuard';
import { LocalStorageCleanup } from '../LocalStorageCleanup';
import { hexToRgba } from '../../utils/image';
import { roleThemeValue, useActiveRoleThemeData } from '../../utils/roleTheme';
import { isGameOverlayShell } from '../../utils/gameOverlay';
import { MATERIAL_PALETTE_GENERATOR_VERSION, generatePaletteSchemeData } from '../../utils/themePaletteGenerator';
import { fetchSubQuota } from '../../utils/subQuotaClient';
import { claudeQuotaLoginIssue } from '../../utils/claudeQuota';
import { QuotaBusyDot } from '../QuotaBusyDot';
// 二九三〇批：前端世界钟=东八区（问候时段/第N天/周进度/氛围层/自动日夜全按北京钟，不跟设备时区）
import { bjHour, bjMinute, bjWeekday, bjDayKey, bjDayCountFrom, bjHM } from '../../utils/bjTime.ts';

function getTimePeriod(): string {
  const h = bjHour();
  if (h < 6) return '深夜';
  if (h < 12) return '早安';
  if (h < 18) return '午后';
  return '晚间';
}

function getDayCount(): number {
  // 起始日=北京2026-01-01零点=第1天，与开屏纪念天数同源同式
  return bjDayCountFrom(2026, 0, 1);
}

export function getTokenInfo() {
  const dayOfWeek = bjWeekday();
  const daysToSunday = dayOfWeek === 0 ? 0 : 7 - dayOfWeek;
  const weekPercentLeft = Math.round(((daysToSunday + 1) / 7) * 100);

  const hourPercentLeft = Math.round(((60 - bjMinute()) / 60) * 100);

  return {
    weekPercent: weekPercentLeft,
    weekDaysLeft: daysToSunday,
    hourPercent: hourPercentLeft,
    currentHour: bjHour(),
  };
}

// ── 时间氛围底色（设置→外观与显示可开，默认关）──
// 随真实时间在最上层叠一层色温：清晨微冷/白天中性/黄昏微暖/深夜更沉。
// pointer-events 穿透，深夜必须有肉眼可见变化，同时仍透出用户自定义背景图。
type AmbientTone = { rgb: [number, number, number]; alpha: number };

function getAmbientTone(h: number): AmbientTone {
  if (h >= 5 && h < 9) return { rgb: [122, 156, 196], alpha: 0.05 };
  if (h >= 9 && h < 16) return { rgb: [0, 0, 0], alpha: 0 };
  if (h >= 16 && h < 18) return { rgb: [190, 111, 72], alpha: 0.09 };
  if (h >= 18 && h < 21) return { rgb: [10, 18, 43], alpha: 0.52 };
  if (h >= 21 && h < 23) return { rgb: [4, 10, 27], alpha: 0.70 };
  return { rgb: [1, 5, 16], alpha: 0.78 };
}

function getAmbientTint(h: number): string {
  const tone = getAmbientTone(h);
  return tone.alpha ? `rgba(${tone.rgb.join(', ')}, ${tone.alpha})` : 'transparent';
}

function applyAmbientToHex(color: string, tone: AmbientTone): string {
  if (tone.alpha <= 0) return color;
  // 自定义方案可能从备份导入 rgb()/rgba()，先经统一颜色解析器转成不透明 rgba；
  // 解析不了的渐变/CSS变量保持原样，避免为了时间氛围写坏用户方案。
  const normalized = hexToRgba(color, 1);
  const match = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*1\s*\)$/i.exec(normalized);
  if (!match) return color;
  const base = match.slice(1, 4).map(Number);
  const mixed = base.map((value, index) => Math.round(value * (1 - tone.alpha) + tone.rgb[index] * tone.alpha));
  return `#${mixed.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

function TimeAmbientLayer() {
  const enabled = useAppStore((s) => s.timeAmbient);
  const [hour, setHour] = useState(() => bjHour());
  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(() => setHour(bjHour()), 60000);
    return () => clearInterval(t);
  }, [enabled]);
  if (!enabled) return null;
  return (
    <div
      className="fixed inset-0 pointer-events-none z-[9998]"
      style={{ backgroundColor: getAmbientTint(hour), transition: 'background-color 2000ms ease' }}
    />
  );
}

// 存储配额横幅（0717体检S3配套）：localStorage/IDB 写失败(手机存储配额满)时 appStore 会广播
// 'xy-storage-full' 事件（源头已做60秒节流）——不提醒的话 zustand 静默吞错，用户改的设置
// "看起来存了其实没存"，重开全丢还不知道为什么。样式照 UpdateBanner 的细线半透明卡；
// 可点X关闭，再次收到事件会重新出现。
export function StorageFullBanner() {
  const [notice, setNotice] = useState<StorageFailureDetail | null>(null);
  const [manage, setManage] = useState(false);
  useEffect(() => {
    const onFull = (event: Event) => {
      const detail = (event as CustomEvent<StorageFailureDetail>).detail;
      setNotice(detail || {
        kind: 'write-failed',
        area: '内容',
        message: '本机保存内容时失败了，刚才的改动可能没存上。可以关闭提示后稍后重试',
        at: Date.now(),
      });
    };
    window.addEventListener('xy-storage-full', onFull);
    const onSaved = (event: Event) => {
      const saved = (event as CustomEvent<SettingsSaveStatus>).detail;
      if (saved?.state !== 'fallback' && saved?.state !== 'local') return;
      setNotice(current => current?.area === '设置' && saved.at >= current.at ? null : current);
    };
    window.addEventListener(SETTINGS_SAVE_EVENT, onSaved);
    return () => {
      window.removeEventListener('xy-storage-full', onFull);
      window.removeEventListener(SETTINGS_SAVE_EVENT, onSaved);
    };
  }, []);
  if (!notice) return null;
  // pgy-top-float（四四六〇批）：异常态横幅入顶浮件家族——开屏期/罩子淡出期/悬浮球
  // 展开期统一隐身（二四七〇/四〇〇〇/四四一〇三卷契约罩），防「存储满的用户开屏遮挡复发」。
  return (
    <div
      className="pgy-top-float relative flex items-start gap-2 py-2 px-4
                 bg-cream-dark/95 dark:bg-[#1c1a17]/95 backdrop-blur-xl border-b border-accent/25
                 text-[12px] text-brown dark:text-[#e4ddd4] animate-fade-in"
      style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
    >
      <AlertTriangle size={13} className="text-rose-warm shrink-0 mt-[1px]" />
      <div className="flex-1 min-w-0 leading-relaxed">
        <p>{notice.message}</p>
        {notice.backend === 'localStorage' && notice.kind === 'quota' && <>
          <button type="button" className="underline py-2" aria-expanded={manage} onClick={() => setManage(!manage)}>存储管理</button>
          {manage && <LocalStorageCleanup failedArea={notice.area} />}
        </>}
      </div>
      <button
        onClick={() => {
          dismissStorageFailureNotice(notice);
          setNotice(null);
        }}
        className="shrink-0 -my-2 -mr-2 min-w-9 min-h-9 inline-flex items-center justify-center text-brown-light/75 hover:text-brown-light transition-colors"
        aria-label="关闭存储提示"
      >
        <X size={18} />
      </button>
    </div>
  );
}

// 设备访问锁指路横幅（二〇一批）：服务器上锁后这台设备钥匙缺/错时，utils/appKey.ts 的全局
// 请求包装层与 ws.ts 会广播 'xy-app-locked'（源头已节流）。不指路的话表现是"整个App静默失灵"。
export function AppLockedBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const onLocked = () => setShow(true);
    window.addEventListener('xy-app-locked', onLocked);
    return () => window.removeEventListener('xy-app-locked', onLocked);
  }, []);
  if (!show) return null;
  // pgy-top-float（四四六〇批）：上锁设备每次冷启动首批请求 401 即广播弹此横幅，恰在
  // 开屏期挂载——不入家族则罩子一走就叠印在开屏画面上（4000/4410 同型）。
  return (
    <div
      className="pgy-top-float relative flex items-start gap-2 py-2 px-4
                 bg-cream-dark/95 dark:bg-[#1c1a17]/95 backdrop-blur-xl border-b border-accent/25
                 text-[12px] text-brown dark:text-[#e4ddd4] animate-fade-in"
      style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
    >
      <AlertTriangle size={13} className="text-rose-warm shrink-0 mt-[1px]" />
      <span className="flex-1 leading-relaxed">App 已上锁：去 设置→系统体检 填一次接入密钥，这台设备就恢复了</span>
      <button
        onClick={() => setShow(false)}
        className="shrink-0 -my-2 -mr-2 min-w-9 min-h-9 inline-flex items-center justify-center text-brown-light/75 hover:text-brown-light transition-colors"
        aria-label="关闭访问锁提示"
      >
        <X size={18} />
      </button>
    </div>
  );
}

// 一〇一七批·B5（GPT 审查后定案）：存储/访问锁两条贴顶横幅收进同一个贴顶栈，依次排开不互叠。
// 栈留在 app-shell 内（z-70）：页内弹窗（.pgy-overlay 经层级总闸抬到 z9000）与 body 层弹窗、
// composer(z48 body portal) 都仍在它上面；聊天页 body 层的 chat-top-seam-strip 会盖住 app-shell 顶端
// 6~8px，所以有横幅时由 index.css 的 :has 规则把补缝条隐去，物理顶端交给横幅自己。
export function TopBannerStack() {
  return (
    <div className="pgy-top-banner-stack pgy-top-float fixed top-0 inset-x-0 z-[70] flex flex-col max-h-[100dvh] overflow-y-auto pointer-events-none">
      <StorageFullBanner />
      <AppLockedBanner />
    </div>
  );
}

// 顶部时间条右侧的"状态岛"：只读现有 store 状态、不发任何请求。
// 漫游中(本机或服务器任一角色在漫游)→ 🧭 漫游中；正在回复(有活跃流)→ 小绿点·在线；都没有→ 不显示。
function StatusIsland() {
  const roamActive = useRoamStore((s) => s.roamActive);
  const roamSessionCount = useRoamStore((s) => s.activeSessions.length);
  const hasStream = useChatStore((s) => Object.keys(s.streams).length > 0);
  const roaming = roamActive || roamSessionCount > 0;
  if (!roaming && !hasStream) return null;
  return (
    <>
      <span className="opacity-30">·</span>
      {roaming ? (
        // 八〇〇批呼吸→一三三〇批罗盘摆动：像真罗盘找北一样左右摆（motion-off 总闸下自动静止），文字保持稳定不闪
        <span className="text-accent/75"><span className="animate-compass-sway">🧭</span> 漫游中</span>
      ) : (
        <span className="inline-flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-mint animate-pulse inline-block" />
          在线
        </span>
      )}
    </>
  );
}

// 顶部时间条的 Claude 官方额度岛：每分钟问一次后端状态接口(只读状态、不调模型不烧token)，
// 显示「Ⓒ剩X% · 周X%」(5小时窗口剩余 + 周剩余)；悬停/长按看几点刷新。
// 拿不到可信数据时保留一个短状态，不让用户误以为额度功能消失。剩≤10%变警示色。
function ClaudeQuotaIsland() {
  const subBase = useAppStore((s) => s.subscriptionService?.baseUrl);
  const currentRole = useAppStore((s) => s.roles.find((r) => r.id === s.currentAiId));
  const model = currentRole?.transportMode === 'A' && isClaudeOfficialModelId(currentRole.subModel)
    ? currentRole.subModel
    : DEFAULT_CLAUDE_SUB_MODEL;
  const [q, setQ] = useState<
    | { state: 'ready'; five: number; week: number | null; resetIn: string; weekResetIn: string; tip: string; busy: boolean }
    | { state: 'unavailable'; label: string; tip: string }
    | null
  >(null);
  useEffect(() => {
    let stop = false;
    const pull = () => {
      if (document.hidden) return;
      // 一三五四批：统一客户端去重，与主页额度卡/聊天角标共享同体请求的桥接往返
      fetchSubQuota({ baseUrl: subBase, model, internalBridge: true })
        .then((j) => {
          if (stop) return;
          const loginIssue = claudeQuotaLoginIssue(j);
          if (loginIssue) {
            setQ({ state: 'unavailable', label: loginIssue.text, tip: loginIssue.tip });
            return;
          }
          // setup-token 与本机 OAuth 缓存可能不是同一账号；顶部条不保留旧 5h/7d 数字。
          if (j?.claudeAuth?.method === 'setup-token') {
            setQ({
              state: 'unavailable',
              label: 'Ⓒ额度同步中',
              tip: '当前通道暂未返回5小时和7天官方数据；旧账号缓存已自动隔离。',
            });
            return;
          }
          const c = j?.claude5h;
          const st = j?.stats || {};
          const rt = st.runtime || {};
          const health = [
            `resume ${st.resume ?? 0}`,
            `full ${st.full ?? 0}`,
            `后台让路 ${st.backgroundRejected ?? 0}`,
            `运行 ${rt.claudeRunning ?? 0}`,
            `排队 ${rt.claudeWaiting ?? 0}`,
          ].join(' · ');
          const maybeNoResume = (st.full || 0) >= 3 && (st.full || 0) > (st.resume || 0);
          setQ(c && typeof c.remainPct === 'number' ? {
            state: 'ready',
            five: c.remainPct,
            week: c.sevenDayRemainPct ?? null,
            resetIn: c.resetIn || '',
            weekResetIn: c.sevenDayResetIn || '',
            tip: `${maybeNoResume ? '可能没续上：full 偏多 · ' : ''}${health}`,
            busy: (rt.claudeRunning || 0) > 0 || (rt.claudeWaiting || 0) > 0,
          } : {
            state: 'unavailable',
            label: 'Ⓒ额度待查',
            tip: '当前没有读到可验证的Claude官方额度，不等于额度用完。',
          });
        })
        .catch(() => {
          if (!stop) setQ({ state: 'unavailable', label: 'Ⓒ额度待查', tip: '额度状态暂时没有返回，不等于额度用完。' });
        });
    };
    const pullVisible = () => { if (!document.hidden) pull(); };
    pull();
    const t = setInterval(pull, 60000);
    document.addEventListener('visibilitychange', pullVisible);
    window.addEventListener('focus', pull);
    return () => {
      stop = true;
      clearInterval(t);
      document.removeEventListener('visibilitychange', pullVisible);
      window.removeEventListener('focus', pull);
    };
  }, [subBase, model]);
  if (!q) return null;
  if (q.state === 'unavailable') {
    return (
      <>
        <span className="opacity-30">·</span>
        <span className="text-brown-light/55" title={q.tip}>{q.label}</span>
      </>
    );
  }
  return (
    <>
      <span className="opacity-30">·</span>
      <span
        className="inline-flex flex-col items-center leading-none"
        title={`Claude官方 5小时窗口剩 ${q.five}%${q.resetIn ? `（${q.resetIn}后刷新）` : ''}${q.week != null ? ` · 7天剩 ${q.week}%${q.weekResetIn ? `（${q.weekResetIn}后刷新）` : ''}` : ' · 7天额度暂未返回'}${q.busy ? ' · 正在生成或排队' : ''} · ${q.tip}`}
      >
        {/* 一五〇〇批：JSX 不是模板字符串——旧写法在插值前多写了美元符，顶栏长期字面渲染
            「Ⓒ5h$50%·7d$83%」，额度剩 1% 时=「$1%」（用户 19:44 说的「¥1」即此）。 */}
        <span className={`inline-flex items-center gap-[3px] ${q.five <= 10 ? 'text-rose-warm/80' : ''}`}>
          Ⓒ5h{q.five}%·7d{q.week ?? '—'}%{q.busy ? <QuotaBusyDot /> : null}
        </span>
        {(q.resetIn || q.weekResetIn) && <span className="text-[7px] opacity-55 tracking-normal mt-[1px]">5h {q.resetIn || '满额'} · 7d {q.weekResetIn || '—'}</span>}
      </span>
    </>
  );
}

function StatusBar() {
  const barBgStyle = { backgroundColor: 'var(--app-chrome-surface-color)' };
  const topBarBackground = useAppStore((s) => effSlotImg(
    s.topBarBackground,
    s.imagesNight?.['bar-top'],
    s.darkMode === 'dark',
  ));
  const currentPage = useAppStore((s) => s.currentPage);
  const [, setTick] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 60000);
    return () => clearInterval(timer);
  }, []);

  const refresh = useCallback(() => {
    setRefreshing(true);
    setTick((t) => t + 1);
    setTimeout(() => setRefreshing(false), 600);
  }, []);

  // 二九三〇批：顶栏时钟显示北京时间（bjHM），与第N天/问候时段同一只钟
  const time = bjHM();

  return (
    <div className="app-status-bar relative z-[2] isolate flex min-h-[23px] items-center justify-center gap-1.5 py-1 text-[8.5px] tracking-[0.15em] text-brown-light/75 font-mono overflow-hidden whitespace-nowrap border-b border-accent/5" style={barBgStyle}>
      {topBarBackground && <ThemeBackgroundLayer image={topBarBackground} slot="bar-top" />}
      <span>{getTimePeriod()}</span>
      <span className="opacity-30">·</span>
      <span>{time}</span>
      <span className="opacity-30">·</span>
      <span>第 {getDayCount()} 天</span>
      {!['home', 'chat', 'code-terminal'].includes(currentPage) && <ClaudeQuotaIsland />}
      <StatusIsland />
      <button onClick={refresh} title="刷新顶部状态" aria-label="刷新顶部状态" className="ml-0.5 text-brown-light/25 hover:text-brown-light/50 transition-colors">
        <RefreshCw size={8} className={refreshing ? 'animate-spin' : ''} />
      </button>
    </div>
  );
}

// Shared by the first React mount and the existing minute-based check. A saved
// yesterday mode must not be painted once before the automatic schedule runs.
export function getAutomaticDarkMode(autoNightMode: boolean, manualDay?: string, startMinute = 1200, endMinute = 420): 'dark' | 'light' | null {
  if (!autoNightMode) return null;
  // The archive commits mode and its manual date together, including IDB rescue.
  // An explicit empty date resumes automatic scheduling; old archives use the old key.
  if (typeof manualDay === 'string') { if (manualDay === bjDayKey()) return null; }
  else try { if (localStorage.getItem('fall-dark-manual-day') === bjDayKey()) return null; } catch { /* 旧档读不到就当没定过 */ }
  const h = bjHour();
  const shouldBeDark = h >= 20 || h < 7;
  const minute = typeof bjMinute === 'function' ? bjMinute() : 0;
  const start = Number.isFinite(startMinute) && startMinute >= 0 && startMinute < 1440 ? Math.round(startMinute) : 1200;
  const end = Number.isFinite(endMinute) && endMinute >= 0 && endMinute < 1440 ? Math.round(endMinute) : 420;
  const scheduledShouldBeDark = start === 1200 && end === 420
    ? shouldBeDark
    : start > end ? (h * 60 + minute >= start || h * 60 + minute < end) : (h * 60 + minute >= start && h * 60 + minute < end);
  return scheduledShouldBeDark ? 'dark' : 'light';
}

function useDarkMode() {
  const darkMode = useAppStore((s) => s.darkMode);
  const autoNightMode = useAppStore((s) => s.autoNightMode);
  const manualDay = useAppStore((s) => s.darkModeManualDay);
  const nightStart = useAppStore((s) => s.autoNightStartMinute);
  const nightEnd = useAppStore((s) => s.autoNightEndMinute);
  const setDarkMode = useAppStore((s) => s.setDarkMode);

  useLayoutEffect(() => {
    if (!autoNightMode) return;
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      // A resumed document may have missed timer turns. Read the current store
      // so a just-committed manual choice wins even before this effect rebinds.
      const { autoNightMode, darkModeManualDay: manualDay, darkMode: currentMode, autoNightStartMinute, autoNightEndMinute } = useAppStore.getState();
      // 二〇三批·B9：夜里手动切回白天，60秒内被这里静默改回（复检实锤）——设置页手动切换会记
      // "今天人工定过了"，当天自动切换不再强改，过了午夜恢复自动。
      // 二九三〇批：「今天」与钟点都按北京时间（标记键值=bjDayKey，与开屏双脚本同式）。
      const mode = getAutomaticDarkMode(autoNightMode, manualDay, autoNightStartMinute, autoNightEndMinute);
      if (mode && currentMode !== mode) setDarkMode(mode);
    };
    check();
    const timer = setInterval(check, 60000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', check);
    };
  // A late settings hydration can change only darkMode. Recheck that change
  // before painting too; the equality guard prevents repeated store writes.
  }, [autoNightMode, manualDay, darkMode, nightStart, nightEnd, setDarkMode]);

  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode === 'dark');
  }, [darkMode]);

  // UI 风格试衣间：把所选风格挂到 <html data-ui>，index.css 按 [data-ui="a|b|c"] 覆盖全局令牌与聊天皮肤
  const uiTheme = useAppStore((s) => s.uiTheme);
  useEffect(() => {
    document.documentElement.setAttribute('data-ui', uiTheme || 'c');
  }, [uiTheme]);
}

function useThemeColors() {
  const gameOverlayShell = isGameOverlayShell();
  const roleTheme = useActiveRoleThemeData();
  const themeColors = useAppStore((s) => s.themeColors);
  const textColors = useAppStore((s) => s.textColors);
  const themeColorsNight = useAppStore((s) => s.themeColorsNight);
  const textColorsNight = useAppStore((s) => s.textColorsNight);
  const cardBorderColorDay = useAppStore((s) => s.cardBorderColorDay);
  const cardBorderColorNight = useAppStore((s) => s.cardBorderColorNight);
  const cardBorderWidth = useAppStore((s) => s.cardBorderWidth);
  const cardOpacity = useAppStore((s) => s.cardOpacity);
  const darkMode = useAppStore((s) => s.darkMode);
  const currentPage = useAppStore((s) => s.currentPage);
  const minimalChatMode = useAppStore((s) => s.minimalChatMode);
  const timeAmbient = useAppStore((s) => s.timeAmbient);
  const [ambientHour, setAmbientHour] = useState(() => bjHour());
  const isNight = darkMode === 'dark';
  const isChatPage = currentPage === 'chat' || minimalChatMode;
  const activeThemeColors = roleThemeValue(roleTheme, 'themeColors', themeColors);
  const activeTextColors = roleThemeValue(roleTheme, 'textColors', textColors);
  const activeThemeColorsNight = roleThemeValue(roleTheme, 'themeColorsNight', themeColorsNight);
  const activeTextColorsNight = roleThemeValue(roleTheme, 'textColorsNight', textColorsNight);
  const activeCardBorderDay = roleThemeValue(roleTheme, 'cardBorderColorDay', cardBorderColorDay);
  const activeCardBorderNight = roleThemeValue(roleTheme, 'cardBorderColorNight', cardBorderColorNight);
  const activeCardBorderWidth = roleThemeValue(roleTheme, 'cardBorderWidth', cardBorderWidth);
  const activeCardOpacity = roleThemeValue(roleTheme, 'cardOpacity', cardOpacity);
  const effectiveTheme = useMemo(
    () => (isNight ? activeThemeColorsNight : activeThemeColors) || {},
    [isNight, activeThemeColors, activeThemeColorsNight],
  );
  // 主题切换时先清旧令牌再写新令牌，但把上一次实际写过的键也记住，
  // 这样某个自定义色从新方案消失时不会残留。这个清写必须在 layout effect
  // 内完成；普通 effect 的 cleanup 会在 iOS/PWA 前台复绘空窗里撤掉底色。
  const appliedThemeKeysRef = useRef<Set<string>>(new Set());
  const appliedTextKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!timeAmbient) return;
    const timer = setInterval(() => setAmbientHour((previous) => {
      const next = bjHour();
      return previous === next ? previous : next;
    }), 60000);
    return () => clearInterval(timer);
  }, [timeAmbient]);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('time-ambient-active', timeAmbient);
    // 白天/夜晚各存各的：当前模式用哪套就应用哪套；另一套的键先清干净，防切换模式残留。
    const effTheme = effectiveTheme;
    const effText = (isNight ? activeTextColorsNight : activeTextColors) || {};
    const currentThemeKeys = new Set([...Object.keys(themeColors || {}), ...Object.keys(themeColorsNight || {}), ...Object.keys(activeThemeColors || {}), ...Object.keys(activeThemeColorsNight || {})]);
    const currentTextKeys = new Set([...Object.keys(textColors || {}), ...Object.keys(textColorsNight || {}), ...Object.keys(activeTextColors || {}), ...Object.keys(activeTextColorsNight || {})]);
    const allThemeKeys = new Set([...appliedThemeKeysRef.current, ...currentThemeKeys]);
    const allTextKeys = new Set([...appliedTextKeysRef.current, ...currentTextKeys]);
    // Preserve unchanged tokens so a settings refresh does not invalidate the
    // entire painted theme. Removed or opposite-mode-only values still clear.
    allThemeKeys.forEach((key) => {
      if (!effTheme[key] && root.style.getPropertyValue(`--color-${key}`)) root.style.removeProperty(`--color-${key}`);
    });
    allTextKeys.forEach((key) => {
      if (!effText[key] && root.style.getPropertyValue(`--text-color-${key}`)) root.style.removeProperty(`--text-color-${key}`);
    });
    appliedThemeKeysRef.current = currentThemeKeys;
    appliedTextKeysRef.current = currentTextKeys;
    Object.entries(effTheme).forEach(([key, value]) => {
      if (value && root.style.getPropertyValue(`--color-${key}`) !== value) root.style.setProperty(`--color-${key}`, value);
    });
    Object.entries(effText).forEach(([key, value]) => {
      if (value && root.style.getPropertyValue(`--text-color-${key}`) !== value) root.style.setProperty(`--text-color-${key}`, value);
    });
    // 悬浮导航通过 portal 挂在时间氛围遮罩之上，不能直接吃到遮罩颜色。
    // 这里优先用“当前方案”的 floating-surface 做同一份预合成，再保留各自磨砂 alpha：
    // floating-surface 是不随主/重点/装饰色染色的中性玻璃；floating-action 才是可读图标色。
    // 两者拆开后，小按钮始终保持透明磨砂材质，主题色只落在前景语义上。
    // 因而所有内置/自定义方案都能在深夜随时间氛围一起变深，而不是写死成某一套灰色。
    const compactSurfaceBase = effTheme['floating-surface'] || effTheme['floating-action'] || (isNight ? '#e0ebf2' : '#f8fbfd');
    const compactSurfaceColor = timeAmbient
      ? applyAmbientToHex(compactSurfaceBase, getAmbientTone(ambientHour))
      : compactSurfaceBase;
    root.style.setProperty('--compact-nav-orb-surface', hexToRgba(compactSurfaceColor, isNight ? 0.14 : 0.30));
    root.style.setProperty('--compact-nav-petal-surface', hexToRgba(compactSurfaceColor, isNight ? 0.11 : 0.22));
    // 小卡片底色（page-card/stat-card/space-card）：自定义了才合成（乘上"卡片透明度"），没自定义走 CSS 默认
    const cardBg = effTheme['card-bg'];
    if (cardBg) root.style.setProperty('--card-bg-final', hexToRgba(cardBg, activeCardOpacity ?? 1));
    else root.style.removeProperty('--card-bg-final');
    // 卡片边框颜色按日/夜分别应用（夜间用夜间值、否则用日间值）。
    const effectiveBorder = isNight ? activeCardBorderNight : activeCardBorderDay;
    if (effectiveBorder) root.style.setProperty('--card-border-color', effectiveBorder);
    else root.style.removeProperty('--card-border-color');
    if (activeCardBorderWidth !== 1.5) root.style.setProperty('--card-border-width', `${activeCardBorderWidth}px`);
    else root.style.removeProperty('--card-border-width');
    // 四〇八批：聊天页顶部安全区与角色姓名顶栏强制同源；其它页面仍走状态栏/时间条。
    // 这样内置方案、旧自定义方案即便曾把两项存成不同值，真机上也不会再露出两条异色带。
    const statusBarMeta = document.querySelector('meta[name="theme-color"]');
    const rawBrowserChromeBaseColor = (isChatPage
      ? effTheme['chat-top-bg'] || effTheme['status-bar-bg'] || effTheme['bar-top-bg']
      : effTheme['status-bar-bg'] || effTheme['bar-top-bg'])
      || (isNight ? '#14120e' : '#c8a470');
    // 五六七批：顶部颜色必须忠实使用当前主题方案原色，不能再拿壁纸平均色、
    // 白天/夜间压暗系数或“玻璃预合成色”改成另一种脏色。时间氛围只由最上层
    // 遮罩叠一次；原生状态区拿同一次预合成结果，不能让DOM顶栏再重复染一层。
    const browserChromeBaseColor = rawBrowserChromeBaseColor;
    const nativeGlassColor = browserChromeBaseColor;
    const browserChromeColor = timeAmbient
      ? applyAmbientToHex(nativeGlassColor, getAmbientTone(ambientHour))
      : nativeGlassColor;
    // React常常比开屏最低可见窗口更早挂载；开屏还在时不能让应用状态栏抢先盖回去。
    // 冷蓝状态栏只属于薄荷冰川；默认/其他方案仍用原开屏昼夜色，退场后再交还真实方案色。
    const launchCover = document.getElementById('launch-cover');
    // 一五〇〇批·保险带：罩子已被任何路径拆除而启动标记还挂着时就地摘除——顶栏内容
    // 不允许停留在开屏软聚焦（模糊）态。正常路径由 __pgyReleaseLaunchCover 释罩时摘。
    if (!launchCover) document.documentElement.classList.remove('pgy-launching');
    root.style.colorScheme = isNight ? 'dark' : 'light';
    ;(window as any).__pgySyncStartupMode?.(isNight);
    ;(window as any).__pgyPostLaunchChromeColor = browserChromeColor;
    // 一〇五〇批：悬浮球展开期的 chrome 接管（五八八预合成色→九四〇壁纸采样+留档补回）
    // 已整体拆除——展开期顶栏保持不透明原色、遮罩只压顶栏以下，theme-color/html 底色
    // 无需也不再被任何人改写。Layout 恢复对 chrome 色的单一主权，开屏守卫不变。
    // 浏览器提示色与日夜底板一致；不根据前后台事件临时换色。
    // On chat, iOS paints the standalone status-area from the document canvas.
    // Keep that canvas on the same solid surface as the chat header so the safe
    // area cannot expose a separate white/day or black/night strip.
    const resumeColor = isChatPage ? nativeGlassColor : (isNight ? '#101011' : '#ffffff');
    if (!launchCover && statusBarMeta) {
      // In chat, match iOS's standalone status-area paint to the solid chat header.
      // Other pages retain the app's day/night document underlay.
      statusBarMeta.setAttribute('content', isChatPage ? nativeGlassColor : resumeColor);
    }
    if (gameOverlayShell && statusBarMeta) {
      statusBarMeta.setAttribute('content', 'transparent');
    }
    // 原生状态区只能接收实色；DOM 顶栏也使用同一枚主题原色，避免再次出现
    // iPhone 状态区深、姓名栏浅的两截色差。浮球展开时两块会一起撤色并模糊。
    root.style.setProperty('--app-chrome-surface-color', nativeGlassColor);
    root.style.setProperty('--app-chrome-color', browserChromeColor);
    // 只随应用当前主题更新，恢复时直接沿用；壁纸与系统偏好不能另判颜色。
    root.style.setProperty('--pgy-resume-paint-color', resumeColor);
    // Native keyboard chrome cannot receive the DOM overlay, so expose its matching tint
    // for the separately composited keyboard canvas.
    root.style.setProperty('--time-ambient-tint', timeAmbient ? getAmbientTint(ambientHour) : 'transparent');
    // 文档底色直接替换，不先清空；游戏 HUD 继续输出透明像素。
    if (gameOverlayShell) {
      // 游戏 HUD 的空白像素必须输出真实 alpha；主题安全区不得把蓝灰 chrome 写回根节点。
      document.documentElement.style.setProperty('background-color', 'transparent', 'important');
      if (document.body) document.body.style.setProperty('background-color', 'transparent', 'important');
    } else if (!launchCover) {
      // 开屏罩完全退场后才交接，淡出期间也保留开屏原色。
      document.documentElement.style.backgroundColor = resumeColor;
      if (document.body) document.body.style.backgroundColor = resumeColor;
    }
    // 不在 cleanup 里撤销这些全局令牌。React 会先跑 cleanup 再跑下一次 effect，
    // 而 WebKit 可能在这段切换/恢复间隙抓一帧；保留上一套已验证的底色，下一枚
    // layout effect 会在同一绘制前原位替换，杜绝默认白底和日夜切换闪屏。
  }, [themeColors, textColors, themeColorsNight, textColorsNight, activeThemeColors, activeTextColors, activeThemeColorsNight, activeTextColorsNight, effectiveTheme, activeCardBorderDay, activeCardBorderNight, activeCardBorderWidth, activeCardOpacity, darkMode, isNight, currentPage, minimalChatMode, isChatPage, timeAmbient, ambientHour, gameOverlayShell]);
}

// 调色算法升级必须在全站首屏、绘制前完成。只在“主题定制”页面迁移会让用户
// 打开首页时继续看到旧版整屏染色，直到手动进入设置；activePaletteSeeds 保存的
// 是原始三色，因此可以无损重算，而不触碰壁纸、透明度或其它外观字段。
function usePaletteGeneratorMigration() {
  const seeds = useAppStore((s) => s.activePaletteSeeds);
  useLayoutEffect(() => {
    if (!seeds || seeds.generatorVersion === MATERIAL_PALETTE_GENERATOR_VERSION) return;
    const nextSeeds = { ...seeds, generatorVersion: MATERIAL_PALETTE_GENERATOR_VERSION };
    const next = generatePaletteSchemeData(nextSeeds.primary, nextSeeds.emphasis, nextSeeds.decoration, { tintGlass: nextSeeds.glassTint === true });
    useAppStore.setState({ ...next, activePaletteSeeds: nextSeeds });
  }, [seeds]);
}

function useChatSafeAreaTopColor() {
  const currentPage = useAppStore((s) => s.currentPage);
  const minimalChatMode = useAppStore((s) => s.minimalChatMode);
  const isChat = currentPage === 'chat' || minimalChatMode;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('chat-safe-area-bleed', isChat);
    return () => root.classList.remove('chat-safe-area-bleed');
  }, [isChat]);
}

const ShootingStars = memo(function ShootingStars() {
  return (
    <>
      <div className="shooting-star" style={{ left: '10%', top: '8%', animationDelay: '0s', animationDuration: '4s' }} />
      <div className="shooting-star" style={{ left: '60%', top: '5%', animationDelay: '6s', animationDuration: '3.5s' }} />
      <div className="shooting-star" style={{ left: '30%', top: '15%', animationDelay: '12s', animationDuration: '3s' }} />
    </>
  );
});

export function Layout({ children, background }: { children: React.ReactNode; background?: React.ReactNode }) {
  const roleTheme = useActiveRoleThemeData();
  const currentPage = useAppStore((s) => s.currentPage);
  const darkMode = useAppStore((s) => s.darkMode);
  const minimalChatMode = useAppStore((s) => s.minimalChatMode);
  const gameOverlayShell = isGameOverlayShell();
  const motionEffects = useAppStore((s) => s.motionEffects);
  // 一二二〇批：极地记录皮肤——落雪/极光氛围层只在 polar 皮肤挂载，走同一个动态效果总闸
  const globalThemeSkin = useAppStore((s) => s.themeSkin);
  const polarSkin = roleThemeValue(roleTheme, 'themeSkin', globalThemeSkin) === 'polar';
  // 五〇三〇批：像素农场皮肤——飘絮/萤火氛围层，同规矩同总闸
  const farmSkin = roleThemeValue(roleTheme, 'themeSkin', globalThemeSkin) === 'farm';
  const celestialSkin = roleThemeValue(roleTheme, 'themeSkin', globalThemeSkin) === 'celestial';
  const isChat = currentPage === 'chat' || minimalChatMode || gameOverlayShell;

  usePaletteGeneratorMigration();
  useDarkMode();
  useThemeColors();
  useChatSafeAreaTopColor();

  // 游戏悬浮入口只要透明 HUD 舞台：不挂页面底色、背景、提示横幅或环境层，避免把游戏盖成一个前端窗口。
  if (gameOverlayShell) {
    return (
      <div className="app-shell game-overlay-layout h-full min-w-0 max-w-full overflow-hidden">
        <div className="app-content-shell h-full min-w-0 max-w-full overflow-hidden">{children}</div>
      </div>
    );
  }

  return (
    <div className={`app-shell h-full min-w-0 max-w-full flex flex-col bg-cream relative isolate ${darkMode === 'dark' ? 'dark' : ''}`}>
      {background}
      <div className="grain-overlay" />
      {/* 一〇一七批·B5：存储/访问锁横幅栈（见 TopBannerStack 注释）。留在 app-shell 内，
          不盖页内/body 层任何弹窗与输入栏；顶端补缝条由 CSS 在有横幅时隐去。 */}
      <TopBannerStack />
      <TimeAmbientLayer />
      {/* 八〇〇批：装饰性环境层全部过「动态效果」总闸——关掉时整层不挂载，合成器真正省下来 */}
      {motionEffects && <ShootingStars />}
      {!isChat && motionEffects && <AmbientStars />}
      {!isChat && motionEffects && <AmbientMotionLayer />}
      {!isChat && motionEffects && polarSkin && <PolarEffects />}
      {!isChat && motionEffects && farmSkin && <FarmEffects />}
      {!isChat && motionEffects && celestialSkin && <CelestialEffects />}
      {!isChat && <StatusBar />}
      <div className="app-content-shell min-w-0 max-w-full flex-1 overflow-hidden">
        {children}
      </div>
      {/* 网易云迷你播放器（全局挂载：切页面不断音；没在放歌时不渲染任何东西） */}
      {!minimalChatMode && !gameOverlayShell && <MusicMiniPlayer />}
      {!minimalChatMode && !gameOverlayShell && <BottomNav />}
    </div>
  );
}
