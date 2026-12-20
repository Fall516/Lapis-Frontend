import { ActivityReserveSettings } from '../components/ActivityReserveSettings';
import { Fragment, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { bjShift, bjDayIndex, BJ_OFFSET_MS } from '../utils/bjTime.ts';
import { Compass, Send, Square, Eye, RefreshCw, Plus, X, Trash2, Mail, Check, ChevronDown, Gamepad2 } from 'lucide-react';
import { supabase } from '../utils/supabase';
import { memInsert } from '../utils/memoryService';
import { useRoamStore, getRoamPostcards, deleteRoamPostcard, repairRoamPostcard, resolveRoamConn, type RoamPostcard } from '../stores/roamStore';
import { listKeptImages, keepImage, removeKeptImage, repairKeptImages } from '../utils/keptImages';
import { useAppStore, usePageBg } from '../stores/appStore';
import { useChatStore } from '../stores/chatStore';
import { ModuleSummary } from '../components/ModuleSummary';
import { EmptyState } from '../components/EmptyState';
import { RoleAvatar } from '../components/RoleAvatar';
import { RoamRecordContent } from '../components/RoamRecordContent';
import { SummaryGenerateModal } from '../components/SummaryGenerateModal';
import { ALL_ROLES_VIEW, RoleViewPicker, useRoleView } from '../components/RoleViewPicker';
import { ColorEditPill } from '../components/PageColorEditor';
import { PeekSettings } from '../components/PeekSettings';
import { ScreenLockSettings } from '../components/ScreenLockSettings';
import { RoamGroupChatSettings } from '../components/RoamGroupChatSettings';
import { XhsSettings } from '../components/XhsSettings';
import { Expl } from '../components/Expl';
import { OverlayCloseButton } from '../components/OverlayCloseButton';
import { WakeSettings } from '../components/WakeSettings';
import { ROAM_GROUP_CARD, ROAM_GROUP_HEAD, ROAM_GROUP_ROW, ROAM_GROUP_SUMMARY, ROAM_GROUP_TITLE } from '../components/roamSettingsLayout';
import { RolePickerModal } from '../components/RolePickerModal';
import { GenerateOnceButton } from '../components/GenerateOnceButton';
import { SeedGlyph } from '../components/AmbientMotionLayer';
import { StarlightConstellation, FallMark, FallSeedGlyph } from '../components/StarlightConstellation';
import { buildSummaryPrompt, SUMMARY_MODULE_MAP } from '../utils/summaryModules';
import { generateSummaries } from '../utils/summaryGen';
import { useSaveFlash } from '../utils/useSaveFlash';
import { getCache, setCache } from '../utils/dataCache';
import { checkImageService } from '../utils/imageGen';
import { GARDEN_GAME_OPTION, LOW_USAGE_ROAM_ACTIVITIES, normalizeRoamActivities, ROAM_ACTIVITY_OPTIONS, type RoamActivityId } from '../utils/roamActivities';
import { softHaptic } from '../utils/reminderFeedback';
import { ROAM_LIST_PAGE, roamListWindow } from '../utils/roamListWindow';
import { ROAM_SENT_FETCH_LIMIT, parseRoamSaidMemory } from '../utils/roamSentMessages';

type RoamInterval = number;
const ROAM_INTERVAL_PRESETS: RoamInterval[] = [5, 10, 15, 30, 45, 60];
const MIN_ROAM_INTERVAL = 1;
const MAX_ROAM_INTERVAL = 1440;

interface ExploreItem {
  id: number;
  content: string;
  created_at: string;
  category?: string;
  ai_id?: string;
}

interface SummaryStats {
  total?: number;
  week?: number;
  themes?: string[];
}

interface SummaryData {
  summary: string;
  stats: SummaryStats;
  latest_items?: Array<{ content: string; date?: string }>;
  updated_at: string;
}

// 动态 feed 的一条：漫游时 TA 给你说的话(companion_said) / 写给自己的心情(companion_felt)。
interface FeedItem { id: number; content: string; created_at: string; category: string; ai_id?: string }

// ══ 长按（同 HomePage/SpacePage v4.1 配方）：pointerdown + 450ms，移动>10px 取消，长按后吞掉 click。
function useLongPress(onLongPress: () => void, onClick?: () => void) {
  const timerRef = useRef<number | null>(null);
  const firedRef = useRef(false);
  const startPos = useRef({ x: 0, y: 0 });
  const clear = () => {
    if (timerRef.current != null) { window.clearTimeout(timerRef.current); timerRef.current = null; }
  };
  return {
    onPointerDown: (e: React.PointerEvent) => {
      // 3D 宇宙拥有自己的拖拽/点按手势；这里若同时启动 450ms 长按，
      // PWA 中旋转星球就会误弹出概览底图上传菜单。
      if ((e.target as Element).closest('[data-starlight-3d]')) return;
      firedRef.current = false;
      startPos.current = { x: e.clientX, y: e.clientY };
      clear();
      timerRef.current = window.setTimeout(() => { timerRef.current = null; firedRef.current = true; onLongPress(); }, 450);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (timerRef.current != null && (Math.abs(e.clientX - startPos.current.x) > 10 || Math.abs(e.clientY - startPos.current.y) > 10)) clear();
    },
    onPointerUp: () => clear(),
    onPointerCancel: () => clear(),
    onPointerLeave: () => clear(),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onClick: (e: React.MouseEvent) => {
      if (firedRef.current) { e.preventDefault(); e.stopPropagation(); firedRef.current = false; return; }
      onClick?.();
    },
  };
}
interface RoamCache { items: ExploreItem[]; stats: { total: number; today: number }; summary: SummaryData | null; feed: FeedItem[] }

// 每个分类固定专属色——筛选栏、记录卡左侧色条、标签点统一用，视觉更连贯(Taste 原则:配色有意图不随机)。
const TAG_COLOR: Record<string, string> = {
  '生活': '#8cc8b0', '科技': '#90b8d8', '文化': '#e8a0b0',
  '思考': '#b8a4d8', '探索': '#d8b878', '其他': '#cfa07a',
};
const tagColor = (t: string) => TAG_COLOR[t] || '#cfa07a';

// 内容归类：生活优先(含饮食/日常，修"吃饭被分到文化"的bug)，再文化/科技/思考/探索。
function extractTag(content: string): string {
  const keywords: [string, string[]][] = [
    ['生活', ['吃', '饭', '喝', '餐', '菜', '咖啡', '奶茶', '睡', '起床', '天气', '下雨', '出门', '回家', '买', '逛', '散步', '运动', '健康', '生活', '日常', '习惯', '做饭', '早餐', '午饭', '晚饭', '打扫', '心情', '感受']],
    ['科技', ['AI', '技术', '编程', '代码', '算法', '机器', '科技', '软件', '数据', 'GPT', '模型']],
    ['文化', ['文学', '电影', '音乐', '艺术', '历史', '文化', '书', '阅读', '诗', '展览']],
    ['思考', ['思考', '想法', '观点', '看法', '觉得', '认为', '哲学', '意义', '人生']],
    ['探索', ['发现', '有趣', '新', '探索', '学到', '了解']],
  ];
  for (const [tag, words] of keywords) {
    if (words.some(w => content.includes(w))) return tag;
  }
  return '其他';
}

// 后台让路线（一一一批设置项搬一份进漫游页；一五五批·用户点名"做小一点、点一下才展开"）：
// 与设置页同一个服务器值(data/quota-line.json)，两处改哪边都立即生效。
// 一五五批起这条线是漏斗口的**强制闸门**：低于线时所有后台/工作台调用在服务器上直接拒发，
// blocked=闸门开机以来真拦下的次数，>0 时顺带露一眼，给"闸门在工作"的实感。
export function RoamingPage() {
  const {
    roamActive, roamStartPending, roamAiId, roamInterval, roamDuration, roamCountdown,
    roamTotal, roamLog, roamCanMessage, roamBackend, roamStartTs, roamBudget, roamWaitingReason,
    setRoamInterval, setRoamDuration, toggleRoamCanMessage,
    roamTheme, setRoamTheme,
    startRoam, stopRoam, syncFromBackend,
    activeSessions, refreshActiveSessions, stopRoamFor,
  } = useRoamStore();
  // 一八五〇批：keep-alive 藏页闸。二〇四批的 document.hidden 只治了「切后台/息屏」，
  // 漏了「App 在前台但用户在别的 tab」这半边——线上空闲探针实测藏页时 12 秒一发
  // /api/roam/status 照打不误（每前台设备每小时约 300 次白查）。以 currentPage 为闸：
  // 藏页停摆；切回页面 effect 重跑=立即补一次+重装定时器。漫游在跑时的后台收信
  // 兜底由 App 层 45s 间隔负责（一七四〇b），这里停得起。
  const isShownPage = useAppStore((s) => s.currentPage === 'roaming');
  // 多角色面板：定时拉一遍"服务器上所有正在漫游的角色"，即使当前角色没在漫游也能看到别的角色在跑。
  useEffect(() => {
    if (!isShownPage) return;
    refreshActiveSessions();
    // 二〇四批：RoamingPage 是常驻tab(keep-alive不卸载)，原来这个12秒轮询切走后台/息屏也照打服务器
    // (耗电耗流量给后端加压)。加可见性门禁：页面隐藏时这拍跳过，回前台立刻补一次。
    const tick = () => { if (!document.hidden) refreshActiveSessions(); };
    const t = setInterval(tick, 12000);
    const onVis = () => { if (!document.hidden) refreshActiveSessions(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, [refreshActiveSessions, isShownPage]);
  // 每秒滴答一下，让"已漫游时间"实时走动（只在漫游中且本页可见时开定时器——
  // 藏页时 elapsed 由 roamStartTs 推算，回来第一拍就是准的，白转的重渲染省掉）
  const [, forceTick] = useState(0);
  useEffect(() => {
    if (!roamActive || !isShownPage) return;
    const t = setInterval(() => forceTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [roamActive, isShownPage]);
  const elapsedStr = (() => {
    if (!roamStartTs) return '';
    const sec = Math.max(0, Math.floor((Date.now() - roamStartTs) / 1000));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h > 0 ? `${h}小时${m}分` : `${m}分${String(s).padStart(2, '0')}秒`;
  })();
  const roamBg = usePageBg('page-bg-roaming'); // 页面背景图日/夜各一套
  // 漫游页默认就是“全部角色总览”，不再暗中跟随聊天页当前角色。用户一旦在右上角
  // 选择具体角色，pageRoleViews 会把它持久化，退出 App / 清后台后仍回到同一详情页。
  const { aiFilter, viewAiId, setView } = useRoleView('roaming', ALL_ROLES_VIEW);
  const isAllView = viewAiId === ALL_ROLES_VIEW;
  const roamTarget = aiFilter || '';
  // 漫游页的运行态按右上角当前选中的角色判定，不能被聊天页切换的
  // currentAiId 或另一个角色的全局同步结果覆盖。activeSessions 是服务端
  // 多角色真相；roamAiId 只补本地尚未列入列表的启动瞬间。
  const selectedRoamSession = !isAllView ? activeSessions.find((session) => session.aiId === roamTarget) : undefined;
  const selectedRoamPending = !isAllView && roamStartPending && roamAiId===roamTarget;
  const selectedRoamActive = !isAllView && (!!selectedRoamSession || ((roamActive || roamStartPending) && roamAiId === roamTarget));
  const selectedRoamBackend = !!selectedRoamSession || (roamBackend && roamAiId === roamTarget);
  const selectedRoamTotal = selectedRoamSession?.total ?? (roamAiId === roamTarget ? roamTotal : 0);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const roamingConnectionId = useAppStore((s) => s.roamingConnectionId);
  const setRoamingChannel = useAppStore((s) => s.setRoamingChannel);
  const roles = useAppStore((s) => s.roles);
  const updateRole = useAppStore((s) => s.updateRole);
  const motionEffects = useAppStore((s) => s.motionEffects); // 一三三〇批：漫游卡种子微景随动效总闸挂载/卸载
  const roamRole = roles.find((role) => role.id === roamTarget);
  const roamActivities = normalizeRoamActivities(roamRole?.roamActivities);
  const gardenGamesEnabled = roamRole?.gardenGamesEnabled === true;
  const toggleRoamActivity = (id: RoamActivityId) => {
    if (!roamRole) return;
    const selected = new Set(roamActivities);
    if (selected.has(id)) {
      if (selected.size === 1) return;
      selected.delete(id);
    } else selected.add(id);
    updateRole(roamRole.id, { roamActivities: ROAM_ACTIVITY_OPTIONS.map((item) => item.id).filter((item) => selected.has(item)) });
  };
  const applyLowUsageRoamActivities = () => {
    if (!roamRole) return;
    updateRole(roamRole.id, { roamActivities: [...LOW_USAGE_ROAM_ACTIVITIES] });
  };
  const toggleGardenGames = () => {
    if (!roamRole) return;
    updateRole(roamRole.id, { gardenGamesEnabled: !gardenGamesEnabled });
  };
  // 二九四批·用户0721改回独立：随机醒来是【单独的开关】，不该跟着「结束漫游」一起被关掉（0715曾把「停止」耦合成
  // "一键全停"，现按用户明确要求解耦）。「停止」只停这次定时漫游；随机醒来是否还开着由 stopRoam 的日志明说、
  // 想让TA完全不自己出门就去下面「随机醒来」开关单独关。
  const stopEverything = () => {
    stopRoam(roamTarget);
  };
  // 漫游明信片：开关(appStore 持久化) + 生图服务是否配好 + 相册抽屉
  const roamPostcards = useAppStore((s) => s.roamPostcards);
  const setRoamPostcards = useAppStore((s) => s.setRoamPostcards);
  useAppStore((s) => s.imageService); // 订阅生图配置变化触发重渲染；可用性判断走统一入口(与梦境页/聊天画图一致)
  const imgChk = checkImageService();
  const [showPostcards, setShowPostcards] = useState(false);
  // 二四〇批·明信片「接收」（用户0719点名"每次只能看到最后一张"）：老相册是 localStorage(12张封顶+
  // 配额不够会降级只留4张甚至丢弃)，一挤就丢。现在每张卡带「接收」按钮——字节真正存进手机本地图库
  // (IndexedDB GB级配额永久保存)，确认存成后才清掉 localStorage 原件腾空间；接收过的照常显示在这里和收藏室。
  type PostcardView = RoamPostcard & { kept?: boolean };
  // 三八一〇批·「发过的消息」回看抽屉（3520投递修复的最后一环）：TA漫游/醒来发的每条消息，
  // 服务端都同步写了一行记忆（[漫游发消息] 前缀）——这里纯读它当回看口，投递再出闪失也有处可查。
  // 打开抽屉才拉一次（30条封顶），零常驻查询、零写入。
  const [showSentMsgs, setShowSentMsgs] = useState(false);
  const [sentMsgs, setSentMsgs] = useState<Array<{ id: string; body: string; innerVoice: string; created_at: string }>>([]);
  const [sentMsgsLoading, setSentMsgsLoading] = useState(false);
  useEffect(() => {
    if (!showSentMsgs) return;
    let dead = false;
    setSentMsgsLoading(true);
    void (async () => {
      try {
        const { data } = await supabase
          .from('companion_memory')
          .select('id, content, created_at')
          .eq('ai_id', roamTarget)
          .eq('source_id', 'roam')
          .eq('category', 'companion_said')
          .order('created_at', { ascending: false })
          .limit(ROAM_SENT_FETCH_LIMIT);
        if (dead) return;
        const rows: Array<{ id: string; body: string; innerVoice: string; created_at: string }> = [];
        for (const r of (data || []) as Array<{ id?: unknown; content?: unknown; created_at?: unknown }>) {
          const parsed = parseRoamSaidMemory(r.content);
          if (parsed) rows.push({ id: String(r.id), body: parsed.body, innerVoice: parsed.innerVoice, created_at: String(r.created_at || '') });
        }
        setSentMsgs(rows);
      } catch { if (!dead) setSentMsgs([]); }
      finally { if (!dead) setSentMsgsLoading(false); }
    })();
    return () => { dead = true; };
  }, [showSentMsgs, roamTarget]);
  const [postcards, setPostcards] = useState<PostcardView[]>([]);
  const [receivingId, setReceivingId] = useState<string | null>(null);
  const [retryingPostcardId, setRetryingPostcardId] = useState<string | null>(null);
  const [failedPostcardIds, setFailedPostcardIds] = useState<Set<string>>(new Set());
  const postcardRetryTried = useRef(new Set<string>());
  const loadPostcards = useCallback(async (aiId: string) => {
    const live: PostcardView[] = await getRoamPostcards(aiId);
    let merged = live;
    try {
      await repairKeptImages();
      const kept = (await listKeptImages()).filter((k) => k.source === '明信片' && k.aiId === aiId);
      const liveIds = new Set(live.map((p) => p.id));
      for (const p of live) if (kept.some((k) => k.id === p.id && k.local && k.src.startsWith('data:image/'))) p.kept = true;
      merged = [
        ...live,
        ...kept.filter((k) => !liveIds.has(k.id)).map((k) => ({ id: k.id, img: k.src, text: k.note || '', created_at: new Date(k.ts || k.keptAt).toISOString(), kept: k.local && k.src.startsWith('data:image/') })),
      ].sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
    } catch { /* 本地图库读不了就只显示现存的 */ }
    setPostcards(merged);
  }, []);
  useEffect(() => { void loadPostcards(roamTarget); }, [roamTarget, showPostcards, roamTotal, loadPostcards]);
  useEffect(() => {
    const refresh = (e: Event) => {
      const aiId = (e as CustomEvent<{ aiId?: string }>).detail?.aiId;
      if (!aiId || aiId === roamTarget) void loadPostcards(roamTarget);
    };
    window.addEventListener('pgy-postcards-changed', refresh);
    return () => window.removeEventListener('pgy-postcards-changed', refresh);
  }, [roamTarget, loadPostcards]);
  const retryPostcardImage = async (p: PostcardView, manual = false) => {
    if (retryingPostcardId === p.id) return;
    if (!manual && postcardRetryTried.current.has(p.id)) {
      setFailedPostcardIds((old) => new Set(old).add(p.id));
      return;
    }
    postcardRetryTried.current.add(p.id);
    setRetryingPostcardId(p.id);
    const repaired = await repairRoamPostcard(roamTarget, p.id);
    if (repaired) {
      setPostcards((old) => old.map((x) => x.id === p.id ? { ...x, img: repaired.img } : x));
      setFailedPostcardIds((old) => { const next = new Set(old); next.delete(p.id); return next; });
    } else {
      setFailedPostcardIds((old) => new Set(old).add(p.id));
    }
    setRetryingPostcardId(null);
  };
  const receivePostcard = async (p: PostcardView) => {
    if (receivingId || p.kept) return;
    setReceivingId(p.id);
    try {
      const r = await keepImage({ id: p.id, src: p.img, ts: Date.parse(p.created_at) || Date.now(), aiId: roamTarget, source: '明信片', note: p.text });
      // 红线(与梦境图同款)：只有字节真的落进本地图库才清原件——绝不先删后存
      if (r.ok && r.local) void deleteRoamPostcard(roamTarget, p.id);
      await loadPostcards(roamTarget);
    } finally { setReceivingId(null); }
  };
  const deletePostcardEverywhere = async (p: PostcardView) => {
    void deleteRoamPostcard(roamTarget, p.id);
    if (p.kept) await removeKeptImage(p.id);
    await loadPostcards(roamTarget);
  };
  // 漫游主题日：开始前可选今日主题(软性拼进 systemPrompt 尾部一句，后端不用改)
  const [showThemePick, setShowThemePick] = useState(false);
  const [showActivityOptions, setShowActivityOptions] = useState(false);
  // 用户 10-16：漫游设置里明信片/随机醒来/查岗/锁机几块堆在一起显得乱——收进第二个折叠组，默认收起。
  // 与「这趟可以做什么」同款：hidden 而非条件渲染，里面的组件（查岗/锁机有在途状态）始终挂着。
  const [showExtraOptions, setShowExtraOptions] = useState(false);
  const [xhsEnabledByRole, setXhsEnabledByRole] = useState<Record<string, boolean>>({});
  const onXhsEnabledChange = useCallback((aiId: string, enabled: boolean) => setXhsEnabledByRole(old => old[aiId] === enabled ? old : { ...old, [aiId]: enabled }), []);
  const THEME_OPTIONS = ['自由', '音乐', '星空', '美食', '文学', '自然', '电影', '怀旧', '科技'];
  // 按所选角色分键缓存——之前是单一 'roaming-data' 键+只加载一次，切角色永远显示第一次缓存(name)不刷新。
  // v2：漫游历史开始包含已收纳记录；换键清掉旧版“0 条”的持久缓存，部署后无需用户手动刷新。
  const ROAM_CACHE_KEY = `roaming-data-v2-${viewAiId}`;
  const cachedRoam = getCache<RoamCache>(ROAM_CACHE_KEY);
  const [exploreItems, setExploreItems] = useState<ExploreItem[]>(cachedRoam?.items ?? []);
  const [exploreStats, setExploreStats] = useState(cachedRoam?.stats ?? { total: 0, today: 0 });
  const [summaryData, setSummaryData] = useState<SummaryData | null>(cachedRoam?.summary ?? null);
  const [feedItems, setFeedItems] = useState<FeedItem[]>(cachedRoam?.feed ?? []);
  const [roamDataKey, setRoamDataKey] = useState(ROAM_CACHE_KEY);
  const [roamOverviewLoading, setRoamOverviewLoading] = useState(!cachedRoam);
  const activeRoamKeyRef = useRef(ROAM_CACHE_KEY);
  const roamLoadRevision = useRef(0);
  activeRoamKeyRef.current = ROAM_CACHE_KEY;
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [roamTab, setRoamTab] = useState<'explore' | 'feed'>('explore'); // 近况区两个tab：动态 / 探索(默认探索，别让动态顶掉探索)
  // 一〇一七批：两个列表默认只渲染最近 ROAM_LIST_PAGE 条，底部按钮按 10 条递增；换分类/换角色回到 10 条。
  const [exploreShown, setExploreShown] = useState(ROAM_LIST_PAGE);
  const [feedShown, setFeedShown] = useState(ROAM_LIST_PAGE);
  useEffect(() => { setExploreShown(ROAM_LIST_PAGE); }, [activeTag, ROAM_CACHE_KEY]);
  useEffect(() => { setFeedShown(ROAM_LIST_PAGE); }, [ROAM_CACHE_KEY]);
  const [refreshing, setRefreshing] = useState(false);
  const [roamRefreshError, setRoamRefreshError] = useState(false);
  const [delRoamId, setDelRoamId] = useState<number | null>(null); // 漫游条目删除确认

  // 删一条漫游探索：云端(companion_memory)删 + 本地列表/缓存同步移除。
  const deleteExplore = async (id: number) => {
    const next = exploreItems.filter((x) => x.id !== id);
    setExploreItems(next);
    setExploreStats((s) => ({ ...s, total: Math.max(0, s.total - 1) }));
    setCache(ROAM_CACHE_KEY, { items: next, stats: { ...exploreStats, total: Math.max(0, exploreStats.total - 1) }, summary: summaryData, feed: feedItems });
    // 页面删除=从活跃漫游列表收起，记忆原件留档，避免把共同经历物理抹掉。
    await supabase.from('companion_memory').update({ archived: true, embedding: null }).eq('id', id);
  };

  const loadData = useCallback(async () => {
    const requestKey = ROAM_CACHE_KEY;
    const revision = ++roamLoadRevision.current;
    setRoamOverviewLoading(true);
    setRoamRefreshError(false);
    try {
    // archived 在记忆库里的意思是“退出聊天提示词”，不是“删除历史”。
    // 漫游手账属于历史页，必须连已收纳的探索一起显示；否则记忆折叠一跑，最近探索和统计图会整块归零。
    let exploreQuery = supabase
      .from('companion_memory')
      .select('id, content, created_at, category, ai_id')
      .eq('category', 'companion_explore')
      .order('created_at', { ascending: false })
      .limit(20);
    if (aiFilter) exploreQuery = exploreQuery.eq('ai_id', aiFilter); // 选"全部"→不按角色过滤
    let exploreCountQuery = supabase
      .from('companion_memory')
      .select('id', { count: 'exact', head: true })
      .eq('category', 'companion_explore');
    let todayCountQuery = supabase
      .from('companion_memory')
      .select('id', { count: 'exact', head: true })
      .eq('category', 'companion_explore')
      .gte('created_at', new Date(bjDayIndex() * 86400000 - BJ_OFFSET_MS).toISOString());
    if (aiFilter) {
      exploreCountQuery = exploreCountQuery.eq('ai_id', aiFilter);
      todayCountQuery = todayCountQuery.eq('ai_id', aiFilter);
    }
    // 动态 feed：漫游时 TA 给你说的话 + 写给自己的心情(explore 已在下面的时间线，这里不重复)。
    let feedQuery = supabase
      .from('companion_memory')
      .select('id, content, created_at, category, ai_id')
      .in('category', ['companion_said', 'companion_felt'])
      .eq('archived', false)
      .order('created_at', { ascending: false })
      .limit(24);
    if (aiFilter) feedQuery = feedQuery.eq('ai_id', aiFilter);
    const summaryPromise = aiFilter
      ? supabase
        .from('module_summaries')
        .select('summary, stats, latest_items, updated_at')
        .eq('ai_id', aiFilter)
        .eq('module', 'roaming')
        .maybeSingle()
      : Promise.resolve({ data: null });
    const [exploreResult, exploreCountResult, todayCountResult, summaryResult, feedResult] = await Promise.all([
      exploreQuery,
      exploreCountQuery,
      todayCountQuery,
      summaryPromise,
      feedQuery,
    ]);

    // A missing optional summary is normal; failed history reads must not erase the last good snapshot.
    if (exploreResult.error || exploreCountResult.error || todayCountResult.error || feedResult.error
      || ('error' in summaryResult && summaryResult.error)) {
      throw new Error('roam-history-refresh-unconfirmed');
    }

    const items = exploreResult.data ?? [];
    const stats = {
      total: exploreCountResult.count ?? items.length,
      today: todayCountResult.count ?? 0,
    };
    const summary = (summaryResult.data as SummaryData) ?? null;
    const feed = (feedResult.data as FeedItem[]) ?? [];

    if (activeRoamKeyRef.current !== requestKey || revision !== roamLoadRevision.current) return;
    setExploreItems(items);
    setExploreStats(stats);
    setSummaryData(summary);
    setFeedItems(feed);
    setRoamDataKey(requestKey);
    setCache(ROAM_CACHE_KEY, { items, stats, summary, feed });
    } catch {
      if (activeRoamKeyRef.current === requestKey && revision === roamLoadRevision.current) setRoamRefreshError(true);
    } finally {
      if (activeRoamKeyRef.current === requestKey && revision === roamLoadRevision.current) setRoamOverviewLoading(false);
    }
  }, [aiFilter, ROAM_CACHE_KEY]);

  // Paint the last snapshot immediately, then read once on mount/role change; no model or background polling.
  useEffect(() => {
    const cached = getCache<RoamCache>(ROAM_CACHE_KEY);
    if (cached) {
      setExploreItems(cached.items);
      setExploreStats(cached.stats);
      setSummaryData(cached.summary);
      setFeedItems(cached.feed ?? []);
      setRoamDataKey(ROAM_CACHE_KEY);
      setRoamOverviewLoading(false);
    }
    void loadData();
  }, [ROAM_CACHE_KEY, loadData]);

  // 进页面/切角色时，问服务器该角色是否还在后台漫游，是则恢复"漫游中"（退出App后回来也能看到仍在跑）
  useEffect(() => {
    if (!isShownPage) return;
    if (isAllView) refreshActiveSessions();
    else syncFromBackend(roamTarget);
  }, [isShownPage, isAllView, roamTarget, refreshActiveSessions, syncFromBackend]);

  const handleRefresh = async () => {
    if (refreshing) return;
    const requestKey = ROAM_CACHE_KEY;
    setRefreshing(true);
    try {
      await loadData();
      if (activeRoamKeyRef.current === requestKey) {
        if (isAllView) refreshActiveSessions();
        else syncFromBackend(roamTarget);
      }
    } finally { setRefreshing(false); }
  };

  const [showSummaryModal, setShowSummaryModal] = useState(false);
  const [showRoamAdd, setShowRoamAdd] = useState(false);
  const [roamAddText, setRoamAddText] = useState('');
  const [showRoamPick, setShowRoamPick] = useState(false);
  const [showIntervalInput, setShowIntervalInput] = useState(false);
  const [intervalDraft, setIntervalDraft] = useState(String(roamInterval));
  const cycleRoamInterval = () => {
    const index = ROAM_INTERVAL_PRESETS.indexOf(roamInterval);
    setRoamInterval(index < 0 ? ROAM_INTERVAL_PRESETS[0] : ROAM_INTERVAL_PRESETS[(index + 1) % ROAM_INTERVAL_PRESETS.length]);
  };
  const openIntervalInput = () => {
    setIntervalDraft(String(roamInterval));
    setShowIntervalInput(true);
  };
  const intervalLp = useLongPress(openIntervalInput, cycleRoamInterval);
  const saveCustomInterval = () => {
    const parsed = Math.round(Number(intervalDraft));
    if (!Number.isFinite(parsed)) return;
    const value = Math.min(MAX_ROAM_INTERVAL, Math.max(MIN_ROAM_INTERVAL, parsed));
    setRoamInterval(value);
    setIntervalDraft(String(value));
    setShowIntervalInput(false);
  };
  const followModel = roamRole?.bgModel || roamRole?.subModel || roamRole?.model || '';
  const channelName = (model: string, subscription: boolean) => {
    if (/^(?:gpt|chatgpt|codex|o\d)/i.test(model)) return 'GPT 订阅';
    if (/^(?:claude|default$|best$|fable$|sonnet|haiku|opus)/i.test(model)) return 'Claude 订阅';
    return subscription ? '订阅通道' : 'API 通道';
  };
  const followChannelName = channelName(followModel, roamRole?.transportMode === 'A' || roamRole?.bgConnectionId === 'sub');
  const roamConnOptions = [
    { id: '', name: `跟随当前角色 · ${followChannelName}` },
    ...apiConnections.map((c) => {
      const subscription = c.kind === 'subscription' || /:8787(\/|$)/.test(c.baseUrl || '');
      return { id: c.id, name: `${channelName(c.model || '', subscription)} · ${c.name}` };
    }),
  ];
  const selectedRoamChannelName = roamConnOptions.find((o) => o.id === roamingConnectionId)?.name || roamConnOptions[0].name;
  const effectiveRoamConn = resolveRoamConn(roamTarget);
  const officialRoamBridge = /:8787(?:\/|$)/.test(effectiveRoamConn?.baseUrl || '');
  const quotaProvider: 'gpt' | 'claude' | 'api' = officialRoamBridge && /^(?:gpt|chatgpt|codex|o\d)/i.test(effectiveRoamConn?.model || '')
    ? 'gpt'
    : officialRoamBridge && /^(?:claude|default$|best$|fable$|sonnet|haiku|opus)/i.test(effectiveRoamConn?.model || '')
      ? 'claude'
      : 'api';
  const genFlash = useSaveFlash();
  // 漫游摘要·多角色生成：优先走「系统AI」前端编排(GPT/中转站也能生成)；没有可用通道回退老路(发nameA)。
  const handleGenerateRoaming = async (roleIds: string[]) => {
    const st = useAppStore.getState();
    const per = (st as any).singleSummaryBudget ?? 500;
    const res = await generateSummaries(roleIds, ['roaming'], per);
    if (res.channel) {
      genFlash.flash();
      setTimeout(() => loadData(), 800);
      return;
    }
    const { sendSilent } = useChatStore.getState();
    const total = (st as any).batchSummaryBudget ?? 4000;
    roleIds.forEach((rid) => {
      const role = st.roles.find((r) => r.id === rid);
      if (!role || !sendSilent) return;
      sendSilent(buildSummaryPrompt(rid, role.name, ['roaming'], per, total));
    });
    genFlash.flash();
  };

  const taggedItems = useMemo(() =>
    exploreItems.map(item => ({ ...item, tag: extractTag(item.content) })),
    [exploreItems]
  );

  const tagCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    taggedItems.forEach(item => { counts[item.tag] = (counts[item.tag] || 0) + 1; });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [taggedItems]);

  const filteredItems = useMemo(() =>
    activeTag ? taggedItems.filter(item => item.tag === activeTag) : taggedItems,
    [taggedItems, activeTag]
  );

  // 全角色星系只比较同一口径的“最近 20 条探索”在各角色间的分布；
  // 全历史、今日和进行中只作为同一张图的附注，不能再生成第二张统计图。
  const recentRoamByRole = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of exploreItems) {
      const id = item.ai_id || 'unknown';
      counts.set(id, (counts.get(id) || 0) + 1);
    }
    return [...counts.entries()].map(([id, value], index) => ({
      id,
      label: roles.find((role) => role.id === id)?.name || (id === 'unknown' ? '未标角色' : id),
      value,
      color: ['#6aa69a', '#c8a470', '#9a7bc0', '#bf8568', '#7a9db8'][index % 5],
      detail: exploreItems.find((item) => (item.ai_id || 'unknown') === id)?.content || '这个角色最近还没有可展示的漫游原文。',
      details: exploreItems.filter((item) => (item.ai_id || 'unknown') === id).slice(0, 5).map((item) => item.content),
    }));
  }, [exploreItems, roles]);
  const recentRoamTotal = useMemo(() => recentRoamByRole.reduce((sum, item) => sum + item.value, 0), [recentRoamByRole]);
  const roamOverviewBusy = roamOverviewLoading || roamDataKey !== ROAM_CACHE_KEY;

  const formatCountdown = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m}:${String(sec).padStart(2, '0')}`;
  };

  const formatDate = (iso: string) => {
    const d = bjShift(Date.parse(iso)); // 二九三〇批：北京钟
    return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  };

  return (
    // v4-page-bg：与首页/空间页读同一个页面背景变量 --v4-bg（主题定制"页面背景"色，日夜各一套；
    // 没自定义走默认渐变），四个主页面行为一致；自定义背景图(行内)照旧盖过
    <div className="h-full overflow-hidden geo-pattern v4-page-bg relative isolate" style={{ backgroundImage: roamBg ? 'none' : undefined }}>
      <div className="absolute inset-0 overflow-y-auto">
      {/* Geometric watermark */}
      <svg className="absolute right-6 top-20 w-20 h-20 opacity-[0.025] dark:opacity-[0.04] pointer-events-none" viewBox="0 0 100 100">
        <polygon points="50,5 95,27.5 95,72.5 50,95 5,72.5 5,27.5" fill="none" stroke="currentColor" strokeWidth="0.6" className="text-accent"/>
        <polygon points="50,20 80,35 80,65 50,80 20,65 20,35" fill="none" stroke="currentColor" strokeWidth="0.4" className="text-accent"/>
      </svg>

      <div className="px-4 pt-1 pb-24 space-y-2.5 relative z-[1]">
        {/* Hero — 编辑感重设计：实时状态眉标 + 大字标题 + 中文手写副标（无盒子） */}
        <div className="roam-frost-heading relative pt-2 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-0.5">
              <span className="h-[0.5px] w-5 bg-gradient-to-r from-transparent to-brown-light/30 shrink-0" />
              <span className="text-[10px] text-brown-light/50 tracking-[0.24em] uppercase font-display whitespace-nowrap">
                {isAllView
                  ? `全部角色 · ${activeSessions.length} 个正在漫游`
                  : selectedRoamPending ? '启动待确认' : selectedRoamActive ? `漫游中 · 已 ${selectedRoamTotal} 次` : `已探索 ${exploreStats.total} 条`}
              </span>
            </div>
            <h1 className="font-display text-[2rem] font-normal hero-title tracking-[0.04em] leading-none flex items-center gap-2">
              <Compass size={18} className="text-brown-light/45" strokeWidth={1.3} />
              Roaming
            </h1>
            <p className="font-serif text-[11px] text-brown-light/45 mt-1 tracking-wide">让 TA 自己去看看世界</p>
          </div>
          <div className="flex items-center gap-1 shrink-0 mt-1 flex-wrap justify-end max-w-[52%]">
            <RoleViewPicker pageKey="roaming" defaultViewAiId={ALL_ROLES_VIEW} />
            {!isAllView && <GenerateOnceButton moduleKey="roaming" aiId={roamTarget} onDone={loadData} title="让 TA 漫游出一条内容" />}
            <button onClick={() => { handleRefresh(); window.dispatchEvent(new Event('viz-refresh')); }} title="刷新" className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all">
              <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            </button>
            {!isAllView && <button onClick={() => setShowRoamAdd((v) => !v)} title="手动添加" className="p-2 rounded-xl shadow-sm transition-all bg-accent text-cream hover:brightness-105 dark:bg-[#1c1a17]/65 dark:text-brown-light/40 dark:hover:text-accent">
              {showRoamAdd ? <X size={16} /> : <Plus size={16} />}
            </button>}
          </div>
        </div>

        {!isAllView && showRoamAdd && (
          <div className="space-y-2.5 px-0.5">
            {/* 去盒子：白底输入框改为细线下划线的手记式输入 + 描边叙事按钮 */}
            <textarea
              value={roamAddText}
              onChange={(e) => setRoamAddText(e.target.value)}
              placeholder="手动添加一条漫游内容…"
              rows={3}
              className="w-full bg-transparent dark:bg-transparent rounded-none border-0 border-b border-brown-light/30 dark:border-accent/20 px-1 py-2 font-serif text-[13.5px] leading-relaxed text-brown focus:outline-none focus:border-accent/50 resize-none"
            />
            <div className="flex justify-end">
              <button
                onClick={async () => {
                  const c = roamAddText.trim();
                  if (!c) return;
                  const aiId = roamTarget;
                  // 走记忆服务单一入口(带三重去重)，与自动漫游写入一致，避免手动添加绕过去重堆重复
                  await memInsert(aiId, [{ ai_id: aiId, category: 'companion_explore', content: c.slice(0, 500), importance: 2, archived: false, source_id: 'manual' }]);
                  setRoamAddText(''); setShowRoamAdd(false); await loadData();
                }}
                className="px-4 py-1.5 rounded-full border border-accent/45 text-accent-dim dark:text-accent font-serif text-[11px] tracking-[0.15em] hover:bg-accent/10 active:scale-95 transition-all"
              >保存</button>
            </div>
          </div>
        )}

        {/* ══ 唯一的一张卡：概览统计图作为页面焦点（实体质感·非普通卡）══ */}
        <div
          // 五八八批：夜间三个渐变端点 85/70/55 → 92/78/62（更实底），白天不动；
          // 新端点的 color-mix 映射在 index.css 同批新增，仍随方案的 cream-dark 变量走。
          // 九〇〇批：roam-hero-card 只是薄荷夜间覆盖的样式钩子（themeMintPolish.css），渐变类原样保留。
          className="roam-hero-card relative overflow-hidden v4-lp bg-gradient-to-br from-cream/85 via-white/70 to-cream/55 dark:from-[#221e18]/92 dark:via-[#1c1917]/78 dark:to-[#221e18]/62 backdrop-blur-md border border-cream-dark/30 dark:border-accent/12 shadow-[0_8px_26px_-15px_rgba(120,90,60,0.28)] px-4 py-3.5 pl-5"
          style={{ borderRadius: '1.3rem 1.3rem 1.3rem 0.45rem' }}
        >
          {/* 左侧色脊 */}
          <span className="absolute left-0 top-3.5 bottom-3.5 w-[3px] rounded-full bg-gradient-to-b from-accent/70 via-accent/40 to-transparent" />
          {/* 右上角修饰弧线：贴着卡片圆角(1.6rem)同心，内缩 0.5rem 用 1.1rem 半径 */}
          <span className="absolute top-2 right-2 w-8 h-8 rounded-tr-[1.1rem] border-t border-r border-brown-light/25 dark:border-brown-light/20 pointer-events-none" />
          {/* 漫游卡片的背景水印也是真正的Fall花冠，避免概览上方仍出现旧四芒星。 */}
          <FallMark className="absolute -bottom-5 right-0 w-28 h-28 pointer-events-none opacity-[0.09]" color="currentColor" />
          <div className="relative">
            {isAllView ? (
              <div data-roam-all-overview className="space-y-3">
                <div>
                  <div className="text-[10px] uppercase tracking-[0.2em] text-brown-light/45">All Roles Overview</div>
                  <div className="mt-1 font-serif text-[15px] text-brown/85">全部角色漫游总览</div>
                  <div className="mt-1 text-[10.5px] leading-relaxed text-brown-light/50">右上角选中某个角色后，才显示 TA 的漫游设置、动态与探索细节。</div>
                </div>
                <StarlightConstellation
                  items={roamOverviewBusy ? [] : recentRoamByRole}
                  center={roamOverviewBusy ? '…' : recentRoamTotal}
                  centerSub={roamOverviewBusy ? '正在汇总' : '近20条按角色分布'}
                  accent="#6aa69a"
                  compact
                  loading={roamOverviewBusy}
                  ariaLabel="全部角色漫游的Fall星群概览"
                  caption={`本图 ${recentRoamTotal} 条最近探索 · 全历史 ${exploreStats.total} · 今日 ${exploreStats.today} · 进行中 ${activeSessions.length}`}
                  onSelect={(item) => { if (item.id && item.id !== 'unknown') setView(String(item.id)); }}
                  className="border-white/25 dark:border-white/10 bg-white/18 dark:bg-black/10"
                />
              </div>
            ) : (
              <ModuleSummary
                module="roaming"
                moduleName="漫游"
                bare
                aiId={roamTarget}
                overviewOnly
                generatePrompt="[指令-生成摘要]读取companion_memory中category='companion_explore'的完整历史（archived只表示已退出聊天提示词，也要纳入漫游历史）。统计总数、最近一周数量、常见主题。200字内概括探索内容和趋势。列出最近5条简要内容和日期。估算总token数(每条约40tokens)。UPSERT到module_summaries(module='roaming')：summary=摘要,stats={total:N,week:N,themes:[...]},latest_items=[{content:'摘要',date:'日期'}],token_estimate=N,updated_at=NOW()。做完告诉我。"
              />
            )}
          </div>
        </div>

        {/* —— 章节头：漫游设置 / 进行中（编辑感小节标题 + 向右延伸细线，替代卡片分组） —— */}
        <div className="flex items-center gap-2.5 pt-0.5 px-0.5">
          <span className="text-[10px] text-brown-light/75 dark:text-brown-light/40 tracking-[0.22em] uppercase font-display whitespace-nowrap">{isAllView ? '角色总览' : selectedRoamActive ? '进行中' : '漫游设置'}</span>
          <span className="flex-1 h-px bg-gradient-to-r from-brown-light/45 dark:from-brown-light/25 to-transparent" />
          {!isAllView && (postcards.length > 0 || roamPostcards) && (
            <button onClick={() => setShowPostcards(true)} className="flex items-center gap-1 text-[10px] text-brown-light/50 hover:text-accent transition-colors shrink-0" title="TA 漫游时寄回的明信片">
              <Mail size={11} /> 明信片{postcards.length > 0 ? ` ${postcards.length}` : ''}
            </button>
          )}
          {/* 三八一〇批：TA出门时发过的消息回看口——投递层(3520/3610)保消息必达，这里保「随时能翻旧账」 */}
          {!isAllView && <button onClick={() => setShowSentMsgs(true)} className="flex items-center gap-1 text-[10px] text-brown-light/50 hover:text-accent transition-colors shrink-0" title="TA 漫游/醒来时给你发过的消息（当时的原话）">
            <Send size={11} /> 发过的消息
          </button>}
          {/* 调色入口放章节头（2026-07-10 用户点名：别放页面最底下，记录太长滑不到） */}
          <ColorEditPill page="roam" className="flex items-center gap-1 text-[10px] text-brown-light/50 hover:text-accent transition-colors shrink-0" />
        </div>

        {/* Controls — 去盒子化：直接铺在页面上，靠留白+分隔线分组，不再是一张卡片 */}
        <div className="roam-frost-panel roam-control-panel space-y-2.5">
          {/* 多角色同时漫游：列出服务器上所有正在漫游的角色，各自可单独停。即使当前角色没在漫游也看得到别的角色在跑。 */}
          {/* 去盒子：正在漫游的角色列表 = 橘色"活着的一缕"左细线 + 轻量行，不再是一张卡 */}
          {isAllView && activeSessions.length > 0 && (
            <div className="pl-3.5 space-y-2 border-l-2" style={{ borderColor: 'color-mix(in srgb, var(--color-roam-main, #e8935c) 33%, transparent)' }}>
              <div className="flex items-center gap-2 text-[11px] text-brown-light/55">
                <span className="w-1.5 h-1.5 rounded-full animate-pulse-soft shrink-0" style={{ background: 'var(--color-roam-main, #e8935c)' }} />
                正在漫游的角色（{activeSessions.length}）· 可多个同时跑
              </div>
              <div className="space-y-1.5">
                {activeSessions.map((s) => (
                  <div key={s.aiId} className="flex items-center justify-between gap-2">
                    <span className="text-[12px] text-brown/85 truncate min-w-0">{s.roleName}<span className="text-[10px] text-brown-light/40 ml-1.5 font-mono">已 {s.total} 次 · 每{s.intervalMin}分</span></span>
                    <button onClick={() => stopRoamFor(s.aiId)} className="shrink-0 text-[10px] px-2.5 py-0.5 rounded-full border border-maple/40 text-maple hover:bg-maple/10 active:scale-95 transition">停</button>
                  </div>
                ))}
              </div>
              <Expl text="点右上角角色选择器即可进入对应详情、查看 TA 做了什么或单独停止；不用先回聊天页切角色。" />
            </div>
          )}
          {isAllView && activeSessions.length === 0 && (
            <div className="py-5 text-center">
              <div className="font-serif text-[13px] text-brown/70">现在没有角色正在漫游</div>
              <div className="mt-1 text-[10px] text-brown-light/40">从右上角选一个角色，进入详情后可以开始漫游。</div>
            </div>
          )}
          {!isAllView && (!selectedRoamActive ? (
            <>
              {/* 真正的行内句子，不再用 flex-wrap 把“路上/走通道/今天”切成不能拆的块。
                  中文正文可自然续排，参数胶囊保持原设计；长通道名在较窄胶囊内截断，手机上尽量收成两行。 */}
              <p data-roam-prose-controls className="font-serif text-[11px] leading-[2.55] text-brown/76">
                <span>每隔 </span>
                <button
                  {...intervalLp}
                  aria-label={`每隔 ${roamInterval} 分钟，单击切换预设值，长按自定义`}
                  title="单击切换预设值；长按输入自定义分钟数"
                  className="roam-prose-pill inline-flex touch-none align-middle whitespace-nowrap px-2 py-0.5 text-[11px] font-medium text-brown/84 active:scale-[0.97] transition"
                >{roamInterval} 分钟</button>
                <span> 让TA出门逛逛，一次逛 </span>
                <button
                  onClick={() => { const o = [null, 1, 2, 3]; setRoamDuration(o[(o.indexOf(roamDuration) + 1) % o.length]); }}
                  className="roam-prose-pill inline-flex align-middle whitespace-nowrap px-2 py-0.5 text-[11px] font-medium text-brown/84 active:scale-[0.97] transition"
                >{roamDuration ? `${roamDuration} 小时` : '不限时'}</button>
                <span>，路上 </span>
                <button onClick={toggleRoamCanMessage} className="roam-prose-pill inline-flex align-middle items-center gap-0.5 whitespace-nowrap px-2 py-0.5 text-[11px] font-medium text-brown/84 active:scale-[0.97] transition">
                  {roamCanMessage && <Send size={9} />}{roamCanMessage ? '可以找我' : '不打扰我'}
                </button>
                <span>，走 </span>
                <button
                  onClick={() => setShowRoamPick(true)}
                  className="roam-prose-pill inline-flex min-w-0 max-w-[min(10.75rem,44vw)] align-middle items-center gap-0.5 px-2 py-0.5 text-left text-[11px] font-medium text-brown/84 active:scale-[0.98] transition"
                >
                  <span className="min-w-0 truncate whitespace-nowrap">{selectedRoamChannelName}</span>
                  <span className="shrink-0 text-brown-light/35">›</span>
                </button>
                <span> 这条路，今天 </span>
                <button onClick={() => setShowThemePick(true)} className="roam-prose-pill inline-flex max-w-24 align-middle truncate whitespace-nowrap px-2 py-0.5 text-[11px] font-medium text-brown/84 active:scale-[0.97] transition">{roamTheme || '随便逛逛'}</button>
                <span>。</span>
              </p>
              <RolePickerModal open={showRoamPick} onClose={() => setShowRoamPick(false)} title="漫游用哪条通道" options={roamConnOptions} value={roamingConnectionId} onSelect={(id) => setRoamingChannel({ roamingConnectionId: id, roamingModel: '' })} noAvatar />
              <RolePickerModal open={showThemePick} onClose={() => setShowThemePick(false)} title="今天想让 TA 逛什么（主题日）"
                options={THEME_OPTIONS.map((t) => ({ id: t, name: t === '自由' ? '自由 · 随便逛逛' : t }))}
                value={roamTheme || '自由'} onSelect={(id) => setRoamTheme(id === '自由' ? '' : id)} noAvatar />
              {/* 一〇一七批·B1：三组（这趟可以做什么 / 出门时的附加能力 / 预留额度）同一套「分组头 + 卡片 + 行」版式，
                  标签左、开关右，同样的圆角、间距与字号层级（类名统一在 components/roamSettingsLayout.ts）。只改排版。 */}
              <div data-roam-settings-groups className="space-y-2.5">
              <div data-roam-settings-group="activities" className="space-y-2">
                <button
                  onClick={() => setShowActivityOptions((open) => !open)}
                  aria-expanded={showActivityOptions}
                  className={ROAM_GROUP_HEAD}
                >
                  <span className={ROAM_GROUP_TITLE}>这趟可以做什么</span>
                  <span className={ROAM_GROUP_SUMMARY}>
                    已选 {roamActivities.length + (roamRole?.roamGroupChatEnabled ? 1 : 0) + (xhsEnabledByRole[roamTarget] ? 1 : 0) + (gardenGamesEnabled ? 1 : 0)} 项
                    <ChevronDown size={12} className={`transition-transform ${showActivityOptions ? 'rotate-180' : ''}`} />
                  </span>
                </button>
                  <div hidden={!showActivityOptions} className="space-y-2 animate-fade-in">
                    <div className="flex items-center justify-between gap-2 px-0.5">
                      <span className="text-[9px] leading-relaxed text-brown-light/45">每个角色单独保存，不会删掉没选的功能</span>
                      <button
                        type="button"
                        onClick={applyLowUsageRoamActivities}
                        className="shrink-0 rounded-full border border-accent/25 bg-accent/[0.07] px-2.5 py-1 text-[9px] text-accent-dim dark:text-accent active:scale-[0.98] transition"
                      >
                        一键省额度
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {ROAM_ACTIVITY_OPTIONS.map((item) => {
                        const selected = roamActivities.includes(item.id);
                        return (
                          <Fragment key={item.id}><button
                            onClick={() => toggleRoamActivity(item.id)}
                            aria-pressed={selected}
                            className={`min-w-0 rounded-full border px-2 py-1.5 text-[10px] transition active:scale-[0.98] ${selected
                              ? 'border-accent/35 bg-accent/10 text-accent-dim dark:text-accent'
                              : 'border-brown-light/15 bg-cream/20 text-brown-light/38'}`}
                          >
                            <span className="inline-flex max-w-full flex-col items-center justify-center leading-tight">
                              <span className="inline-flex max-w-full items-center justify-center gap-1">
                                {selected && <Check size={9} strokeWidth={2.2} className="shrink-0" />}
                                <span className="truncate">{item.label}</span>
                              </span>
                              <span className={`mt-0.5 text-[8px] ${selected ? 'text-current/60' : 'text-brown-light/28'}`}>{item.costHint}</span>
                            </span>
                          </button>
                          {item.id === 'garden' && <RoamGroupChatSettings key={roamTarget} aiId={roamTarget} />}
                          </Fragment>
                        );
                      })}
                    </div>
                    {/* 需要单独开关的两项（小红书、花园游戏）收进同款卡片，一行一个、开关右对齐。 */}
                    <div data-roam-settings-card="activity-switches" className={ROAM_GROUP_CARD}>
                      <div className={ROAM_GROUP_ROW}>
                        <XhsSettings key={`xhs:${roamTarget}`} aiId={roamTarget} onEnabledChange={onXhsEnabledChange} />
                      </div>
                      <div data-roam-garden-games className={`${ROAM_GROUP_ROW} flex items-center justify-between gap-3`}>
                        <div className="flex min-w-0 items-center gap-1.5 text-[12px] text-brown/80"><Gamepad2 size={12} className="shrink-0 text-brown-light/50" />{GARDEN_GAME_OPTION.label}</div>
                        <button
                          type="button"
                          onClick={toggleGardenGames}
                          role="switch" aria-checked={gardenGamesEnabled} aria-label="花园游戏出牌开关"
                          className={`shrink-0 w-9 h-5 rounded-full relative transition-colors ${gardenGamesEnabled ? 'bg-accent' : 'bg-brown-light/25'}`}
                        >
                          <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${gardenGamesEnabled ? 'left-[18px]' : 'left-0.5'}`} />
                        </button>
                      </div>
                    </div>
                  </div>
                <div className="truncate whitespace-nowrap px-0.5 text-[9px] text-brown-light/35">
                  联网探索可用 · Fall把真实搜索结果交给当前 GPT / Claude / API 通道
                </div>
              </div>

              {/* 出门时的附加能力：明信片 / 随机醒来 / 查岗 / 锁机。第二个折叠组，与上面「这趟可以做什么」同款头部；
                  展开后是一张卡片、一块一行。hidden 而非条件渲染：查岗/锁机有在途状态，折叠时也始终挂着。 */}
              <div data-roam-settings-group="extras" className="space-y-2">
                <button
                  onClick={() => setShowExtraOptions((open) => !open)}
                  aria-expanded={showExtraOptions}
                  className={ROAM_GROUP_HEAD}
                >
                  <span className={ROAM_GROUP_TITLE}>出门时的附加能力</span>
                  <span className={ROAM_GROUP_SUMMARY}>
                    明信片 · 随机醒来 · 查岗 · 锁机
                    <ChevronDown size={12} className={`transition-transform ${showExtraOptions ? 'rotate-180' : ''}`} />
                  </span>
                </button>
                <div hidden={!showExtraOptions} data-roam-settings-card="extras" className={`${ROAM_GROUP_CARD} animate-fade-in`}>
                  {/* 漫游寄明信片：开关(默认关)。开了后漫游产出探索内容时低频生成一张"TA逛到的场景"明信片(每次漫游会话最多1张)。 */}
                  <div className={`${ROAM_GROUP_ROW} flex items-center justify-between gap-3`}>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[12px] text-brown/80"><Mail size={12} className="text-brown-light/50" />漫游寄明信片</div>
                      {imgChk.ok
                        ? <Expl text="开了后 TA 逛到有画面感的东西时，用生图服务画一张寄回来（每次漫游最多 1 张，存在本页相册里）" />
                        : <div className="text-[9.5px] text-brown-light/35 leading-relaxed mt-0.5">{imgChk.reason}</div>}
                    </div>
                    <button
                      onClick={() => setRoamPostcards(!roamPostcards)}
                      role="switch" aria-checked={roamPostcards}
                      className={`shrink-0 w-9 h-5 rounded-full relative transition-colors ${roamPostcards ? 'bg-accent' : 'bg-brown-light/25'}`}
                      title="漫游寄明信片开关"
                    >
                      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${roamPostcards ? 'left-[18px]' : 'left-0.5'}`} />
                    </button>
                  </div>

                  {/* 随机醒来（原自动唤醒，2026-07-10 并入漫游）：一天随机几个时刻醒来跑完整漫游；0=TA自己规划 */}
                  <div className={ROAM_GROUP_ROW}><WakeSettings aiId={roamTarget} /></div>

                  {/* 详细查岗（2026-07-10）：开了后 TA 漫游/随机醒来时会"看一眼你手机屏幕"（邮件→快捷指令截屏→传回） */}
                  <div className={ROAM_GROUP_ROW}><PeekSettings aiId={roamTarget} showStatusLine={false} /></div>
                  <div className={ROAM_GROUP_ROW}><ScreenLockSettings key={roamTarget} aiId={roamTarget} /></div>
                </div>
              </div>

              {/* 后台让路线（一五四批·用户点名要在漫游页直接调"给聊天留多少额度"）——额度不算附加能力，单独一组留在开始键上方，
                  头部/卡片与上面两组同款（组件内用同一套类名）。 */}
              <div data-roam-settings-group="reserve">
                <ActivityReserveSettings provider={quotaProvider} />
              </div>
              </div>

              <div className="subtle-divider" />

              {/* 轻透描边主按钮：调色只改变柔光/线色，不再铺渐变实底。 */}
              <button
                onClick={() => { softHaptic(16); startRoam(roamTarget, 'page'); }}
                className="roam-cta-btn w-full py-3.5 flex items-center justify-center gap-2.5 text-[13px] font-medium leading-none active:scale-[0.99] hover:-translate-y-px transition-all border"
                style={{ borderRadius: '1.5rem' }}
              >
                <Compass size={16} strokeWidth={1.6} className="shrink-0 text-white/85 dark:text-accent/70" />
                <span className="tracking-[0.2em] pl-[0.2em]">开始漫游</span>
              </button>
            </>
          ) : (
            <div className="space-y-3.5 relative">
              {/* 一三三〇批·种子微景（八〇〇批缓做件落地）：3 颗小种子从卡底翻滚着飘起——
                  旅程进行中的具象化。纯装饰：pointer-events-none + aria-hidden，关动效整段不渲染 */}
              {motionEffects && (
                <div className="roam-micro-scene" aria-hidden="true">
                  <SeedGlyph className="roam-live-seed" size={11} style={{ left: '10%', animationDuration: '11s' }} />
                  <SeedGlyph className="roam-live-seed" size={9} style={{ left: '42%', animationDuration: '14s', animationDelay: '-6s' }} />
                  <SeedGlyph className="roam-live-seed" size={12} style={{ left: '74%', animationDuration: '12.5s', animationDelay: '-10s' }} />
                </div>
              )}
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {/* Fall绒籽呼吸点（橘黄）——正在探索的心跳；一三三〇批外加一圈涟漪光环 */}
                  <span className="relative w-4 h-4 shrink-0">
                    <span className="roam-star-halo" aria-hidden="true" />
                    <svg viewBox="0 0 20 20" className="block w-4 h-4 animate-pulse-soft" aria-hidden="true" style={{ filter: 'drop-shadow(0 0 4px color-mix(in srgb, var(--color-roam-main, #e8935c) 60%, transparent))' }}><FallSeedGlyph x={10} y={8} size={2.25} color="var(--color-roam-main, #e8935c)" opacity={.9} compact /></svg>
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-serif text-[13px] tracking-wide" style={{ color: 'var(--color-roam-main, #d67c43)' }}>{selectedRoamPending ? '启动待确认' : '漫游中'}</span>
                      {selectedRoamBackend && !selectedRoamPending && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-mint/15 text-mint" title="漫游在服务器上跑，退出App也不停">服务器持续</span>
                      )}
                      {roamCanMessage && !selectedRoamPending && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded-md" style={{ background: 'color-mix(in srgb, var(--color-roam-main, #e8935c) 10%, transparent)', color: 'var(--color-roam-main, #d67c43)' }}>可发消息</span>
                      )}
                    </div>
                    {/* 已漫游时间——大字焦点 */}
                    <div className="font-display text-[1.5rem] font-thin text-brown/85 leading-tight mt-0.5" style={{ fontVariantNumeric: 'tabular-nums' }}>{elapsedStr || '0秒'}</div>
                  </div>
                </div>
                {/* 一〇一七批：「重试」不再夹在标题与停止键中间撑满，而是紧凑地贴在停止键左边（gap-2），同高同圆角、描边更淡一级 */}
                <div data-roam-live-actions className="flex items-center gap-2 shrink-0">
                  {selectedRoamPending && <button type="button" onClick={()=>void startRoam(roamTarget,'page')}
                    title="重试本次启动" aria-label="重试本次启动"
                    className="inline-flex items-center gap-1 whitespace-nowrap px-2.5 py-2 border border-maple/25 text-maple/85 font-serif text-[11px] leading-4 tracking-[0.06em] hover:bg-maple/10 active:scale-[0.98] transition-all"
                    style={{ borderRadius: '1.25rem' }}><RefreshCw size={11} />重试</button>}
                  <button
                    onClick={stopEverything}
                    title="只停这次定时漫游。「随机醒来」是独立开关、不受影响；想让TA完全不自己出门，就把下面「随机醒来」也单独关掉"
                    className="flex items-center gap-1.5 px-4 py-2 border border-maple/40 text-maple font-serif text-xs tracking-[0.12em] hover:bg-maple/10 active:scale-[0.98] transition-all shrink-0"
                    style={{ borderRadius: '1.25rem' }}
                  >
                    <Square size={12} /> 停止
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-2.5 text-[10px] text-brown-light/40 font-mono tracking-wide">
                <span>{selectedRoamTotal} 次探索</span>
                <span className="text-brown-light/20">·</span>
                <span>{roamAiId === roamTarget && roamWaitingReason ? '等待核实 / 按原间隔续行' : `下次 ${formatCountdown(roamCountdown)}`}</span>
                {roamDuration && (<><span className="text-brown-light/20">·</span><span>上限 {roamDuration}h</span></>)}
              </div>
              {/* 服务器落盘台账的只读投影：API 显示真实用量，订阅显示五小时余量和总预留线。 */}
              {roamAiId === roamTarget && roamWaitingReason && <p role="status" className="text-[11px] text-brown-light/70">{roamWaitingReason}</p>}
              {roamBudget && (
                <div className="text-[10px] text-brown-light/45 font-mono tracking-wide">
                  {roamBudget.provider === 'api'
                    ? `实际用量 · 这趟已用约 ${((roamBudget.apiTokensSpent || 0) / 10000).toFixed(1)}万 token；没有统一百分比余额`
                    : `预留额度 · ${roamBudget.provider === 'gpt' ? 'GPT 5小时' : 'Claude 5小时'}余量 ${typeof roamBudget.startRemainPct === 'number' ? `出发${roamBudget.startRemainPct}%` : ''}${typeof roamBudget.lastRemainPct === 'number' ? ` → 现在${roamBudget.lastRemainPct}%` : ''}（低于总预留线${roamBudget.line ?? 25}%自动收尾）`}
                </div>
              )}
              {/* 七八〇批：说明收进可折叠，文案未改 */}
              <Expl text="点「停止」会连「随机醒来」一起关掉，TA 就真的收工了，不会再自己出门" />
              {/* 去盒子：日志改为左细线的手账式等宽小字，不再是一块底色盒子 */}
              {roamLog.length > 0 && (
                <div className="pl-3.5 border-l border-brown-light/25 dark:border-brown-light/15 space-y-1">
                  <div className="text-[9px] text-brown-light/45 tracking-[0.2em] font-display mb-1.5">漫游日志</div>
                  {roamLog.map((log, i) => (
                    <div key={i} className="text-[10px] text-brown-light/55 font-mono leading-relaxed">{log}</div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        {roamRefreshError && <p role="status" className="text-[11px] text-rose-warm">刷新未成功，已保留上次记录。</p>}
        {/* TA 的近况：「TA 的动态」/「最近探索」两个 tab 切换——避免动态把探索顶到很下面(用户反馈)。 */}
        {!isAllView && (feedItems.length > 0 || taggedItems.length > 0) && (() => {
          // 用户点“最近探索”就忠实切过去；即使该角色暂无记录，也显示明确空态，不再像按钮失灵一样跳回动态。
          const effTab = feedItems.length === 0 ? 'explore' : roamTab;
          const feedWin = roamListWindow(feedItems, feedShown);
          const exploreWin = roamListWindow(filteredItems, exploreShown);
          const moreButton = (hidden: number, step: number, onMore: () => void) => hidden > 0 && (
            <div className="flex justify-center pt-4">
              <button type="button" data-roam-list-more onClick={onMore}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[10px] tracking-wide text-brown-light/60 hover:text-brown-light transition-colors">
                <ChevronDown size={11} />再看更早的 {step} 条<span className="ml-1 text-brown-light/35 font-mono">· 还有 {hidden}</span>
              </button>
            </div>
          );
          return (
            <div className="roam-frost-panel pt-1">
              {/* tab 头（分段小药丸）+ 向右延伸细线 */}
              <div className="flex items-center gap-2.5 mb-4 px-0.5">
                <div className="flex gap-0.5 rounded-full bg-cream/60 dark:bg-[#1c1a17]/60 p-0.5 shrink-0">
                  {feedItems.length > 0 && (
                    <button onClick={() => setRoamTab('feed')} className={`px-3 py-1 rounded-full text-[10px] font-medium tracking-wide transition-all ${effTab === 'feed' ? 'bg-accent/15 text-accent-dim dark:text-accent border border-accent/35' : 'text-brown-light/55 hover:text-brown border border-transparent'}`}>TA 的动态</button>
                  )}
                  <button onClick={() => setRoamTab('explore')} className={`px-3 py-1 rounded-full text-[10px] font-medium tracking-wide transition-all flex items-center gap-1 ${effTab === 'explore' ? 'bg-accent/15 text-accent-dim dark:text-accent border border-accent/35' : 'text-brown-light/55 hover:text-brown border border-transparent'}`}><Eye size={10} />最近探索</button>
                </div>
                <span className="flex-1 h-px bg-gradient-to-r from-brown-light/45 dark:from-brown-light/25 to-transparent" />
                <span className="text-[10px] text-brown-light/25 font-mono">{effTab === 'feed' ? feedItems.length : filteredItems.length}</span>
              </div>

              {/* —— 动态 tab：漫游时给你说的话 + 写给自己的心情 —— */}
              {effTab === 'feed' && (
                <div className="space-y-4">
                  {feedWin.visible.map((f) => {
                    const said = f.category === 'companion_said';
                    // 修 bug：漫游消息夜间不显示头像——原来这里只放一枚 emoji，改成真头像(RoleAvatar)，
                    // 有图用图、没图用角色色+首字圆，白天夜里都稳定可见。
                    const fRole = roles.find((r) => r.id === (f.ai_id || roamTarget));
                    return (
                      <div key={f.id} className="flex gap-2.5">
                        <span className="shrink-0 mt-0.5">
                          <RoleAvatar name={fRole?.name} color={fRole?.color} avatar={fRole?.avatar} size={26} />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-baseline gap-2 mb-0.5">
                            <span className="text-[11px] font-medium tracking-wide" style={{ color: said ? 'var(--color-roam-main, #d67c43)' : '#b8a4d8' }}>{said ? '想跟你说' : '心里'}</span>
                            <span className="text-[9px] text-brown-light/30 font-mono tracking-wider">{formatDate(f.created_at)}</span>
                          </div>
                          <RoamRecordContent content={f.content} kind="角色动态" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {effTab === 'feed' && moreButton(feedWin.hidden, feedWin.nextStep, () => setFeedShown((n) => n + ROAM_LIST_PAGE))}

              {/* —— 探索 tab：分类筛选栏 + 竖直时间线 —— */}
              {effTab === 'explore' && (
                <>
                  {taggedItems.length > 0 && (
                    <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1 mb-4">
                      <button
                        onClick={() => setActiveTag(null)}
                        className={`shrink-0 px-3.5 py-1.5 rounded-full text-[11px] font-medium transition-all ${!activeTag ? 'bg-accent/15 text-accent-dim dark:text-accent border border-accent/35' : 'bg-cream/60 dark:bg-[#1c1a17]/60 text-brown-light/60 hover:bg-cream dark:hover:bg-[#252220] border border-transparent'}`}
                      >全部</button>
                      {tagCounts.map(([tag, count]) => (
                        <button
                          key={tag}
                          onClick={() => setActiveTag(activeTag === tag ? null : tag)}
                          className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-medium transition-all flex items-center gap-1.5 ${activeTag === tag ? 'text-white shadow-sm' : 'bg-cream/60 dark:bg-[#1c1a17]/60 text-brown-light/60 hover:bg-cream dark:hover:bg-[#252220]'}`}
                          style={activeTag === tag ? { backgroundColor: tagColor(tag) } : undefined}
                        >
                          <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: activeTag === tag ? 'white' : tagColor(tag) }} />
                          {tag}
                          <span className={`text-[9px] ${activeTag === tag ? 'text-white/70' : 'text-brown-light/30'}`}>{count}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {/* 一一四〇批：手搓分节眉/空态收编进公共组件 */}
                  {filteredItems.length > 0 ? (
                    <>
                    <div className="relative">
                      <span className="absolute left-[5px] top-2 bottom-3 w-px bg-gradient-to-b from-brown-light/25 via-brown-light/10 to-transparent" />
                      <div className="space-y-6">
                        {exploreWin.visible.map((item) => {
                          const c = tagColor(item.tag);
                          return (
                            <div key={item.id} className="relative pl-7 group">
                              <span className="absolute left-0 top-[3px] w-[11px] h-[11px] rounded-full ring-[3px] ring-cream dark:ring-[#15120f]" style={{ background: c, boxShadow: `0 0 6px ${c}66` }} />
                              <div className="flex items-baseline gap-2 mb-1">
                                <span className="text-[11.5px] font-medium tracking-wide" style={{ color: c }}>{item.tag}</span>
                                <span className="text-[9px] text-brown-light/30 font-mono tracking-wider">{formatDate(item.created_at)}</span>
                                <button onClick={() => setDelRoamId(item.id)} className="ml-auto text-brown-light/20 hover:text-rose-warm transition-all opacity-0 group-hover:opacity-100 p-1 -m-1 shrink-0" title="删除这条"><Trash2 size={11} /></button>
                              </div>
                              <RoamRecordContent content={item.content} kind="探索记录" />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    {moreButton(exploreWin.hidden, exploreWin.nextStep, () => setExploreShown((n) => n + ROAM_LIST_PAGE))}
                    </>
                  ) : (
                    <EmptyState compact en="Nothing Explored" zh="还没有探索记录" />
                  )}
                </>
              )}
            </div>
          );
        })()}

      </div>

      {showIntervalInput && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center p-5 pgy-overlay" onClick={() => setShowIntervalInput(false)}>
          <div className="absolute inset-0" />
          <form
            className="relative w-full max-w-xs modal-sheet rounded-2xl border modal-line p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => { e.preventDefault(); saveCustomInterval(); }}
          >
            <OverlayCloseButton onClose={() => setShowIntervalInput(false)} label="关闭自定义漫游间隔" />
            <div className="pr-8">
              <div className="font-serif text-[14px] text-brown/85">自定义漫游间隔</div>
              <div className="mt-1 text-[10px] text-brown-light/45">输入 1～1440 分钟；以后单击仍会回到固定档位轮换。</div>
            </div>
            <label className="mt-4 flex items-center gap-2 border-b border-brown-light/25 pb-1.5">
              <input
                autoFocus
                type="text"
                inputMode="numeric"
                value={intervalDraft}
                onChange={(e) => setIntervalDraft(e.target.value)}
                className="min-w-0 flex-1 bg-transparent text-center font-display text-[1.7rem] font-light text-brown outline-none"
                aria-label="自定义漫游间隔分钟数"
              />
              <span className="shrink-0 font-serif text-[12px] text-brown-light/55">分钟</span>
            </label>
            <button type="submit" className="roam-cta-btn mt-4 w-full rounded-full py-2 text-[11px] tracking-[0.16em] text-white active:scale-[0.98] transition">保存间隔</button>
          </form>
        </div>
      )}

      <SummaryGenerateModal
        open={showSummaryModal}
        onClose={() => setShowSummaryModal(false)}
        title="生成漫游摘要"
        modules={[SUMMARY_MODULE_MAP['roaming']]}
        lockModules
        onGenerate={(roleIds) => handleGenerateRoaming(roleIds)}
      />

      {/* 明信片相册抽屉：TA 漫游时寄回的图（本地相册，按角色分；细线边框半透明模糊卡）。
          2026-07-10 修"被顶出屏幕只剩一点框"：贴底(items-end)在部分机型被底栏dock顶掉→改居中(items-center)，和全站其他弹窗一致。 */}
      {showPostcards && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 pgy-overlay" onClick={() => setShowPostcards(false)}>
          <div className="absolute inset-0" />
          <div className="relative w-full max-w-md modal-sheet backdrop-blur-xl rounded-2xl p-4 border modal-line max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between pb-2">
              <span className="text-[11px] text-brown-light/45 flex items-center gap-1.5"><Mail size={12} /> TA 寄回的明信片（{postcards.length}）</span>
              <button onClick={() => setShowPostcards(false)} className="-my-2 -mr-2 min-w-9 min-h-9 inline-flex items-center justify-center text-brown-light/70 hover:text-brown" aria-label="关闭明信片"><X size={18} /></button>
            </div>
            {postcards.length === 0 ? (
              <div className="text-center text-[11px] text-brown-light/35 py-8">
                还没有明信片。{roamPostcards ? (imgChk.ok ? '开着漫游，TA 逛到有画面感的东西就会寄一张。' : imgChk.reason) : '先打开「漫游寄明信片」开关。'}
              </div>
            ) : (
              <Expl className="pb-2" text="点「接收」＝永久存进手机（这里和收藏室都看得到）；未接收信箱已扩到 100 张，不会再只显示最后 12 张。" />
            )}
            {postcards.length > 0 && (
              <div className="space-y-4">
                {postcards.map((p) => (
                  <div key={p.id} className="rounded-xl overflow-hidden border border-cream-dark/25 dark:border-accent/10 bg-white/50 dark:bg-[#1c1a17]/50">
                    {/* 一三三批·用户0714：①不裁图(原来 max-h-56+object-cover 把横版明信片裁得"显示不完整")
                        ②TA想说的话用手写体(楷体栈)叠在图下沿，像真的写在卡片上；长文下面还有全文 */}
                    <div className="relative min-h-24">
                      {failedPostcardIds.has(p.id) ? (
                        <div className="min-h-36 flex flex-col items-center justify-center gap-2 px-5 text-center bg-cream-dark/20 dark:bg-white/[0.03]">
                          <div className="text-[11px] text-brown-light/55">这张旧明信片的原图链接已经失效，手机里也没有留下原字节。</div>
                          <button onClick={() => void retryPostcardImage(p, true)} disabled={retryingPostcardId === p.id} className="text-[10px] text-accent px-2.5 py-1 rounded-lg border border-accent/20 disabled:opacity-40">
                            {retryingPostcardId === p.id ? '正在重试…' : '再试一次找回'}
                          </button>
                        </div>
                      ) : (
                        <img src={p.img} alt="" className="w-full h-auto" loading="lazy" onError={() => void retryPostcardImage(p)} />
                      )}
                      {p.text && !failedPostcardIds.has(p.id) && (
                        <div className="absolute inset-x-0 bottom-0 px-4 pb-2.5 pt-10 bg-gradient-to-t from-black/50 via-black/20 to-transparent pointer-events-none">
                          <p className="postcard-hand text-white/95 text-[15px] leading-relaxed">{p.text.slice(0, 64)}{p.text.length > 64 ? '…' : ''}</p>
                        </div>
                      )}
                    </div>
                    <div className="p-3">
                      {p.text.length > 64 && <p className="font-serif text-[12.5px] text-brown/85 leading-relaxed">{p.text}</p>}
                      <div className={`flex items-center justify-between gap-2 ${p.text.length > 64 ? 'mt-1.5' : ''}`}>
                        <span className="text-[9px] text-brown-light/35 font-mono shrink-0">{formatDate(p.created_at)}</span>
                        <div className="flex items-center gap-2">
                          {p.kept ? (
                            <span className="text-[9.5px] text-accent/70">✓ 已收进手机</span>
                          ) : (
                            <button
                              onClick={() => void receivePostcard(p)}
                              disabled={receivingId === p.id}
                              className="text-[10.5px] px-2.5 py-1 rounded-lg bg-accent/10 text-accent hover:bg-accent/20 transition-colors disabled:opacity-50"
                              title="存进手机本地图库（永久保存，不占临时相册的位置）"
                            >{receivingId === p.id ? '收取中…' : '接收'}</button>
                          )}
                          <button onClick={() => void deletePostcardEverywhere(p)} className="text-brown-light/30 hover:text-rose-warm transition-colors p-1 -m-1" title="删除这张明信片"><Trash2 size={12} /></button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 三八一〇批·「发过的消息」抽屉：TA漫游/醒来发过的消息原话（读TA自己的记忆，纯回看零写入）。
          消息正文照常显示；带心声的淡一档缀在下面——它是「当时可见」的那句（心声开关开着TA才写）。 */}
      {showSentMsgs && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 pgy-overlay" onClick={() => setShowSentMsgs(false)}>
          <div className="absolute inset-0" />
          <div className="relative w-full max-w-md modal-sheet backdrop-blur-xl rounded-2xl p-4 border modal-line max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between pb-2">
              <span className="text-[11px] text-brown-light/45 flex items-center gap-1.5"><Send size={12} /> TA 出门时发过的消息{sentMsgs.length > 0 ? `（最近 ${sentMsgs.length} 条）` : ''}</span>
              <button onClick={() => setShowSentMsgs(false)} className="-my-2 -mr-2 min-w-9 min-h-9 inline-flex items-center justify-center text-brown-light/70 hover:text-brown" aria-label="关闭发过的消息"><X size={18} /></button>
            </div>
            {sentMsgsLoading ? (
              <div className="text-center text-[11px] text-brown-light/35 py-8">正在翻记录…</div>
            ) : sentMsgs.length === 0 ? (
              <div className="text-center text-[11px] text-brown-light/35 py-8">还没有记录。TA 漫游或醒来时给你发过的消息，原话都会留在这里——就算聊天里一时没收到，也随时能翻到。</div>
            ) : (
              <>
                <Expl className="pb-2" text="这些是TA出门（漫游/随机醒来）时主动发给你的消息原话，和聊天里收到的是同一条；来源是TA自己的记忆，只读不改。" />
                <div className="space-y-3">
                  {sentMsgs.map((m) => (
                    <div key={m.id} className="rounded-xl border border-cream-dark/25 dark:border-accent/10 bg-white/50 dark:bg-[#1c1a17]/50 p-3">
                      <p className="font-serif text-[12.5px] text-brown/85 leading-relaxed whitespace-pre-wrap">{m.body}</p>
                      {m.innerVoice && (
                        <p className="mt-1.5 text-[11px] text-brown-light/45 leading-relaxed whitespace-pre-wrap">心声 · {m.innerVoice}</p>
                      )}
                      <div className="mt-1.5 text-[9px] text-brown-light/35 font-mono">{m.created_at ? formatDate(m.created_at) : ''}</div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {delRoamId !== null && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center pgy-overlay" onClick={() => setDelRoamId(null)}>
          <div className="absolute inset-0" />
          <div className="relative w-full max-w-xs m-5 modal-sheet backdrop-blur-xl rounded-2xl p-5 space-y-3 text-center border modal-line" onClick={(e) => e.stopPropagation()}>
            <OverlayCloseButton onClose={() => setDelRoamId(null)} label="关闭删除漫游记录确认" />
            <div className="text-[13px] text-brown font-medium">删除这条漫游记录？</div>
            <div className="text-[11px] text-brown-light/50">云端和本地一起删除，不可恢复</div>
            <div className="flex gap-2">
              <button onClick={() => setDelRoamId(null)} className="flex-1 py-2 rounded-xl bg-cream-dark/30 text-brown text-[13px]">取消</button>
              <button onClick={() => { const id = delRoamId; setDelRoamId(null); if (id !== null) deleteExplore(id); }} className="flex-1 py-2 rounded-xl bg-rose-warm text-white text-[13px]">删除</button>
            </div>
          </div>
        </div>
      )}
    </div>
    </div>
  );
}
