import { useState, useRef, useEffect, useMemo, useCallback, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { isSwitchableThinkingApi } from '../../../shared/roleReasoningSettings.mjs';
import { Send, Square, Paperclip, Plus, X, Paintbrush, Loader2, Mic, ChevronDown, Camera, Smile, Play, RotateCcw, Phone } from 'lucide-react';
import { useChatStore } from '../../stores/chatStore';
import { wsClient } from '../../utils/ws';
import { ConnectionStatusLine } from './ConnectionStatusLine';
import { DEFAULT_CLAUDE_SUB_MODEL, useAppStore, effSlotImg, type ApiConnection } from '../../stores/appStore';
import { chatBottomSurfaceColor } from '../../utils/chatSurfaces';
import { RolePickerModal, type PickOption } from '../RolePickerModal';
import { ModelEffortPickerModal } from '../ModelEffortPickerModal';
import { chatModelLabel, chatModelWithEffortLabel, modelDisplay, platformTag } from '../../utils/modelOwners';
import { modelPickOptions, parseModelId } from '../../utils/modelGrouping';
import { ThemeBackgroundLayer } from '../ThemeBackgroundLayer';
import { effectiveRoleChannel } from '../../utils/roleChannelSwitch';
import { clearDictationBroken, markDictationBroken } from '../../utils/voiceDictationHealth';
import { reportVoiceCueDiagnostic, reportVoiceInputFailure, reportVoiceInputTiming, type VoiceInputFailureReason, type VoiceInputStopReason } from '../../utils/clientErrorReport';
import { DRAFT_ENTRIES_MAX, createDraftFlusher, installDraftLifecycleFlush, readPersistedDrafts } from '../../utils/chatDraftPersistence';
import { roleThemeValue, useActiveRoleThemeData } from '../../utils/roleTheme';
import { captureDisplayScreenshot, gameOverlayBridge, gameScreenshotFileFromDataUrl, isGameOverlayShell, parseNativeGameOverlayMessage } from '../../utils/gameOverlay';
import { keyboardSafeInputFontPx } from '../../utils/keyboardInputScale';
import { CHAT_FILE_ACCEPT } from '../../utils/chatFileContent';
import { StickerPicker } from './StickerPicker';
import { splitStickerContent } from '../../utils/stickerFormat';
import { createSpeechActivityMonitor, createDictationDraftMerger } from '../../utils/speechActivity';
import { ensureCallAudioContext, unlockCallPlayer } from '../../utils/voiceCall/callAudio';
import { attachSilentAnalyser, createTapAudioContext } from '../../utils/micAnalyser';
import { parseSenseVoiceMarkers, prepareUserVoiceLine, spokenCharCount, userVoiceClipKey, voiceDraftSendPlan } from '../../utils/userVoiceMessage';
import { analyzeVoiceSamples, decodeRecordingSamples, describeVoice, normalizeVoiceBaseline, updateVoiceBaseline, type VoiceAcoustics } from '../../utils/voiceAcoustics';
import { voiceCueNote } from '../../utils/voiceCueDiagnostic';
import { readUserVoiceBaseline, rememberUserVoiceClip, updateUserVoiceBaseline } from '../../utils/userVoiceClipStore';
import { holdOutcomeNotice, holdReachedLimit, holdReleaseOutcome, holdZone, type HoldZone } from '../../utils/voiceHold';
import { VoiceHoldOverlay } from './VoiceHoldOverlay';

// 1110：录完一段话后的「语音草稿」。录音只在本机内存里，发出去才进本机语音库；
// 转写失败/为空时停在 failed，留着录音可重试，绝不发空消息。
// 1111：intent 记下这段录音松手时的去向——send=按住松开（就绪后经同一判定直接发出）、
// text=滑到「转文字」松开（只填输入框）、manual=键盘点按旧流程或开窗中被拦下（等用户自己点）。
type VoiceDraft = {
  id: number;
  run: number;
  blob: Blob;
  draftKey: string;
  recordedMs: number;
  intent: 'send' | 'text' | 'manual';
  status: 'transcribing' | 'preparing' | 'ready' | 'failed';
  retried: boolean;
  acoustics: Promise<{ decode: '1' | '0' | '-'; measured: VoiceAcoustics | null }>;
  spoken: string;
  line: string | null;
  chars: number;
  measured: VoiceAcoustics | null;
};

function withinMs<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    work.then((value) => { clearTimeout(timer); resolve(value); }, () => { clearTimeout(timer); resolve(fallback); });
  });
}

type ModelOptionCache = {
  signature: string;
  options: PickOption[];
  loadedAt: number;
};

// 四一九批：模型清单属于很小的页面级只读缓存，不写localStorage/IndexedDB。
// 同一次App运行里先显示已读清单，5分钟后才后台静默刷新，避免每点一次都重新卡在“正在读取”。
const MODEL_LIST_TTL_MS = 5 * 60 * 1000;
const modelOptionCache = new Map<string, ModelOptionCache>();

// 五八二〇批：主屏 App 每次冷启动首用麦克风必再问一次，是苹果对网页的隐私硬规定
// （设置页三六四〇条已写明）。录音失败提示原先只说「去浏览器网站设置」，主屏图标里没有
// 那个入口，用户会以为坏了。这里只改被拒时的那句；getUserMedia / 转写 / 声纹一字不动。
function isPgyStandaloneShell(): boolean {
  return document.documentElement.classList.contains('pgy-standalone')
    || window.matchMedia?.('(display-mode: standalone)').matches === true
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}
function micDeniedNotice(): string {
  if (isPgyStandaloneShell()) {
    return '麦克风权限没有开启。加到主屏幕的 App 每次重新打开，第一次用麦都可能再问一次——这是苹果规定，网页记不住；同一次打开里只问头一次。想少弹：用 Safari 打开这个网址，点地址栏 aA → 网站设置 → 麦克风 → 允许。';
  }
  return '麦克风权限没有开启；在浏览器（Safari/Chrome）的网站设置里允许麦克风后再点一次';
}

// 六〇二批·草稿按会话隔离：输入到一半切角色/切群/离开聊天页，草稿跟着会话走——
// 以前是组件内一个text状态：切角色草稿会串到别的角色嘴边，离开页面直接丢。
// 一七一〇批：内存Map之外再挂 localStorage 镜像（chatDraftPersistence.ts 有整段背景）——
// iOS 杀 PWA / 部署后「点我载入」整页重载都会清空内存，打了一半的长段落跨运行还原；
// 写点防抖、pagehide/切后台立即落盘、发送清账同步落盘，存储不可用时静默回纯内存行为。
const chatDraftByConv = new Map<string, string>(readPersistedDrafts());
const DRAFT_CONVS_MAX = DRAFT_ENTRIES_MAX;
const draftFlusher = createDraftFlusher(() => Array.from(chatDraftByConv));
installDraftLifecycleFlush(draftFlusher.flush);
function rememberDraft(key: string, value: string): void {
  if (!key) return;
  if (!value) { chatDraftByConv.delete(key); draftFlusher.schedule(); return; }
  if (!chatDraftByConv.has(key) && chatDraftByConv.size >= DRAFT_CONVS_MAX) {
    const oldest = chatDraftByConv.keys().next().value;
    if (oldest !== undefined) chatDraftByConv.delete(oldest);
  }
  chatDraftByConv.set(key, value);
  draftFlusher.schedule();
}
const modelConnectionSignature = (conn: ApiConnection) => [
  conn.kind || 'api',
  conn.baseUrl.trim().replace(/\/+$/, ''),
  conn.model || '',
  conn.apiKey ? 'keyed' : 'no-key',
].join('|');

// 桌面 Chrome/Edge 在 HTTP 原网址开麦的唯一合法途径：浏览器本机豁免设置（一次设置永久生效）。
// 引导卡里给用户复制这两个字符串；chrome:// 地址网页不允许直接打开，只能复制后自己粘到地址栏。
const INSECURE_MIC_FLAG_URL = 'chrome://flags/#unsafely-treat-insecure-origin-as-secure';

export function MessageInput({
  onSend,
  onInterrupt,
  isStreaming,
  connecting,
  inRoom = false,
  sendBlocked = false,
  sendBlockedReason = '当前角色正在安全开新窗口，完成后再发送。',
  onFocus,
  onBlur,
  onBeforeKeyboardDismiss,
  onRetainedKeyboardTap,
  onComposerCompositionStart,
  activityNotice,
  onVoiceCall,
}: {
  onSend: (text: string, files?: File[]) => void;
  onInterrupt: () => void;
  isStreaming: boolean;
  connecting: boolean;
  inRoom?: boolean;
  sendBlocked?: boolean;
  sendBlockedReason?: string;
  onFocus?: () => void;
  onBlur?: () => void;
  onBeforeKeyboardDismiss?: () => void;
  onRetainedKeyboardTap?: (textarea: HTMLTextAreaElement, compositionClosePermit?: object | null) => boolean;
  onComposerCompositionStart?: () => object | null;
  activityNotice?: ReactNode;
  /** 1106·实时语音通话：「+」菜单里的入口；由 ChatWindow 打开通话壳（只在单聊可用）。 */
  onVoiceCall?: () => void;
  // 五五〇〇批：二四〇〇的 onPointerDown 钩子已随聚焦预抬一起拔除。textarea 的
  // pointerdown 早于点击命中测试，在那一刻改 composer 位置会把输入框从手指底下搬走、
  // 吃掉这次点击（键盘不弹）——本组件不再向外暴露这个时机，禁重新接回。
}) {
  const roleTheme = useActiveRoleThemeData();
  const [text, setText] = useState('');
  const composerInteractionRef = useRef(0);
  const touchFocusedTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const compositionClosePermitRef = useRef<object | null>(null);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  // 预览 URL 只在文件列表变化时生成一次并及时回收——旧写法每次渲染都 createObjectURL 且从不释放，越用越占内存
  const previewUrls = useMemo(
    () => pendingFiles.map((f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : '')),
    [pendingFiles],
  );
  useEffect(() => () => { previewUrls.forEach((u) => u && URL.revokeObjectURL(u)); }, [previewUrls]);
  // 聊天底栏个性化：可上传图片 + 调透明度 + 调颜色；发送按钮颜色也可调（主题定制里设；颜色白天/夜晚各一套）
  const globalBarImg = useAppStore((s) => s.chatBottomBarImg);
  const globalImagesNight = useAppStore((s) => s.imagesNight);
  const globalBarOpacity = useAppStore((s) => s.chatBottomBarOpacity);
  const globalThemeColors = useAppStore((s) => s.themeColors);
  const globalThemeColorsNight = useAppStore((s) => s.themeColorsNight);
  const compactBottomNav = useAppStore((s) => s.compactBottomNav);
  const globalFontSize = useAppStore((s) => s.globalFontSize);
  const keyboardSafeFontPx = keyboardSafeInputFontPx(globalFontSize);
  // 四一三批：输入框有独立透明度/模糊度，不再借用“整套UI栏”滑杆。
  // 只让玻璃表面变透；textarea文字、加号与发送/停止按钮始终保持正常 opacity。
  const isDarkMode = useAppStore((s) => s.darkMode === 'dark');
  const activeImagesNight = roleThemeValue(roleTheme, 'imagesNight', globalImagesNight);
  const activeThemeColors = roleThemeValue(roleTheme, 'themeColors', globalThemeColors);
  const activeThemeColorsNight = roleThemeValue(roleTheme, 'themeColorsNight', globalThemeColorsNight);
  const barImg = effSlotImg(roleThemeValue(roleTheme, 'chatBottomBarImg', globalBarImg), activeImagesNight?.['chat-bar-bottom'], isDarkMode);
  const barOpacity = roleThemeValue(roleTheme, 'chatBottomBarOpacity', globalBarOpacity);
  const barColor = (isDarkMode ? activeThemeColorsNight : activeThemeColors)?.['chat-bottom-bg'];
  const sendBtnColor = (isDarkMode ? activeThemeColorsNight : activeThemeColors)?.['send-btn'];
  const sendBtnInk = (isDarkMode ? activeThemeColorsNight : activeThemeColors)?.['send-btn-ink'];
  const globalChatInputAlpha = useAppStore((s) => s.chatInputAlpha ?? 0.5);
  const globalChatInputBlurPx = useAppStore((s) => s.chatInputBlurPx);
  const chatInputAlpha = roleThemeValue(roleTheme, 'chatInputAlpha', globalChatInputAlpha);
  const chatInputBlurPx = roleThemeValue(roleTheme, 'chatInputBlurPx', globalChatInputBlurPx);
  const inputFrost = chatInputAlpha < 0.99 && chatInputBlurPx !== 0;
  const inputCardStyle = {
    '--chat-composer-surface': chatBottomSurfaceColor(barColor, isDarkMode, chatInputAlpha),
    '--chat-input-alpha': String(chatInputAlpha),
    '--chat-input-alpha-pct': `${Math.round(chatInputAlpha * 100)}%`,
    '--activity-notice-surface': chatBottomSurfaceColor(barColor, isDarkMode, Math.max(0.36, Math.min(0.68, chatInputAlpha - 0.04))),
    ...(chatInputBlurPx == null ? {} : { '--chat-input-blur-px': `${chatInputBlurPx}px` }),
  } as CSSProperties;
  const [drawing, setDrawing] = useState(false);
  const [drawErr, setDrawErr] = useState('');
  const [controlNotice, setControlNotice] = useState('');
  const [screenshotBusy, setScreenshotBusy] = useState(false);
  const [showMenu, setShowMenu] = useState(false); // 回形针菜单：发送文件 / 生图
  const menuHostRef = useRef<HTMLDivElement>(null);
  const menuPanelRef = useRef<HTMLDivElement>(null);
  const [menuPosition, setMenuPosition] = useState({ left: 12, bottom: 12 });
  // 菜单打开时，整个聊天页都是关闭热区；监听文档级 pointerdown，
  // 不受 composer stacking context 或键盘视口层级影响。菜单和加号自身保留。
  useEffect(() => {
    if (!showMenu) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const host = menuHostRef.current;
      if (event.target instanceof Node && (host?.contains(event.target) || menuPanelRef.current?.contains(event.target))) return;
      setShowMenu(false);
    };
    const close = () => setShowMenu(false);
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    document.addEventListener('pointerdown', closeOnOutsidePointer, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    window.visualViewport?.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer, true);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
      window.visualViewport?.removeEventListener('resize', close);
    };
  }, [showMenu]);
  const [showStickers, setShowStickers] = useState(false);
  const [pendingStickers, setPendingStickers] = useState<string[]>([]);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const roles = useAppStore((s) => s.roles);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const updateRole = useAppStore((s) => s.updateRole);
  const currentRole = useMemo(() => roles.find((r) => r.id === currentAiId), [currentAiId, roles]);
  const currentConnection = useMemo(
    () => currentRole?.transportMode === 'B' ? apiConnections.find((c) => c.id === currentRole.connectionId) : undefined,
    [apiConnections, currentRole],
  );
  // 六〇二批·草稿账（键=当前会话）：所有text写入都走updateText，键切换时立刻还原对应草稿。
  const currentRoomId = useAppStore((s) => s.currentRoomId);
  const rooms = useAppStore((s) => s.rooms);
  const currentConversationName = inRoom && currentRoomId
    ? (rooms.find((room) => room.id === currentRoomId)?.name || '当前群聊')
    : (currentRole?.name || '当前角色');
  const draftKey = inRoom && currentRoomId ? `room:${currentRoomId}` : `solo:${currentAiId || ''}`;
  const draftKeyRef = useRef(draftKey);
  const updateText = useCallback((v: string) => { rememberDraft(draftKeyRef.current, v); setText(v); }, []);
  useEffect(() => {
    if (draftKeyRef.current === draftKey) return;
    draftKeyRef.current = draftKey; // 先换账本键：切换瞬间的键入记到新会话名下，不再串给旧角色
    setText(chatDraftByConv.get(draftKey) || '');
    setPendingStickers([]);
  }, [draftKey]);
  useEffect(() => {
    const saved = chatDraftByConv.get(draftKeyRef.current) || '';
    if (saved) setText(saved); // 重新进聊天页：上次没发完的话还原回输入框
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const effectiveModel = currentRole?.transportMode === 'A'
    ? (currentRole.subModel || DEFAULT_CLAUDE_SUB_MODEL)
    : (currentRole?.model || currentConnection?.model || '');
  const gptReasoningAvailable = !!currentRole && effectiveRoleChannel(currentRole, apiConnections) === 'gpt';
  const modelButtonLabel = gptReasoningAvailable
    ? chatModelWithEffortLabel(effectiveModel, currentRole?.gptReasoningEffort)
    : chatModelLabel(effectiveModel);
  const [showChannelPick, setShowChannelPick] = useState(false);
  const [showModelPick, setShowModelPick] = useState(false);
  const [modelLoading, setModelLoading] = useState(false);
  const [modelLoadError, setModelLoadError] = useState('');
  const [modelPickConnectionId, setModelPickConnectionId] = useState('');
  const [modelOptions, setModelOptions] = useState<PickOption[]>([]);
  const modelLoadSeq = useRef(0);
  const noticeTimer = useRef<number | null>(null);
  const showControlNotice = useCallback((message: string, durationMs = 4200) => {
    setControlNotice(message);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setControlNotice(''), durationMs);
  }, []);
  useEffect(() => () => {
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
  }, []);
  const gameOverlayShell = isGameOverlayShell();
  const screenshotBusyRef = useRef(false);
  const screenshotConversationRef = useRef<string | null>(draftKey);
  screenshotConversationRef.current = draftKey;
  useEffect(() => {
    screenshotConversationRef.current = draftKey;
    return () => { screenshotConversationRef.current = null; };
  }, [draftKey]);

  const sendGameScreenshot = useCallback(async (fileOrDataUrl: File | string, stillCurrent: () => boolean = () => true) => {
    if (screenshotConversationRef.current !== draftKey || !stillCurrent()) return;
    if (sendBlocked) {
      showControlNotice(sendBlockedReason, 5200);
      return;
    }
    if (screenshotBusyRef.current) return;
    screenshotBusyRef.current = true;
    setScreenshotBusy(true);
    try {
      const file = typeof fileOrDataUrl === 'string'
        ? await gameScreenshotFileFromDataUrl(fileOrDataUrl)
        : fileOrDataUrl;
      if (screenshotConversationRef.current !== draftKey || !stillCurrent()) return;
      onSend('', [file]);
      showControlNotice(`已把当前画面分享给${currentConversationName}`);
    } catch (error: any) {
      showControlNotice(`截图没有送出：${String(error?.message || error).slice(0, 100)}`);
    } finally {
      screenshotBusyRef.current = false;
      setScreenshotBusy(false);
    }
  }, [draftKey, currentConversationName, onSend, sendBlocked, sendBlockedReason, showControlNotice]);

  const nativeScreenshotHandlers = useRef({ sendGameScreenshot, showControlNotice });
  nativeScreenshotHandlers.current = { sendGameScreenshot, showControlNotice };
  useEffect(() => {
    if (!gameOverlayShell) return;
    const bridge = gameOverlayBridge();
    if (!bridge) return;
    const receiverId = typeof crypto.randomUUID === 'function' ? crypto.randomUUID()
      : Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
    let active = true;
    const stillCurrent = () => active && screenshotConversationRef.current === draftKey;
    const onNativeMessage = (event: MessageEvent) => {
      const message = parseNativeGameOverlayMessage(event.data);
      if (message.kind === 'screenshot') {
        if (!stillCurrent() || message.receiverId !== receiverId) {
          if (!message.receiverId && stillCurrent()) nativeScreenshotHandlers.current.showControlNotice('请更新桌面陪聊程序后再截图', 5200);
          return;
        }
        void nativeScreenshotHandlers.current.sendGameScreenshot(message.dataUrl, stillCurrent);
      } else if (message.kind === 'ready' && message.detail) {
        nativeScreenshotHandlers.current.showControlNotice(message.detail, 5200);
      } else if (message.kind === 'error') {
        nativeScreenshotHandlers.current.showControlNotice(message.detail || '截图没有完成');
      }
    };
    bridge.addEventListener('message', onNativeMessage);
    bridge.postMessage('screenshot-receiver-ready:' + receiverId);
    return () => {
      active = false;
      bridge.postMessage('screenshot-receiver-unready:' + receiverId);
      bridge.removeEventListener('message', onNativeMessage);
    };
  }, [gameOverlayShell, draftKey]);

  const requestGameScreenshot = useCallback(async () => {
    if (sendBlocked) {
      showControlNotice(sendBlockedReason, 5200);
      return;
    }
    if (screenshotBusyRef.current) return;
    const bridge = gameOverlayBridge();
    if (bridge) {
      showControlNotice('正在截取整个电脑屏幕…');
      bridge.postMessage('capture-current-game');
      return;
    }
    screenshotBusyRef.current = true;
    setScreenshotBusy(true);
    try {
      showControlNotice('请选择要分享的游戏窗口或屏幕');
      const file = await captureDisplayScreenshot();
      if (screenshotConversationRef.current !== draftKey) return;
      onSend('', [file]);
      showControlNotice(`已把当前画面分享给${currentConversationName}`);
    } catch (error: any) {
      const name = String(error?.name || '');
      showControlNotice(name === 'NotAllowedError'
        ? '这次没有选择画面，聊天内容没有改变'
        : `截图没有完成：${String(error?.message || error).slice(0, 100)}`);
    } finally {
      screenshotBusyRef.current = false;
      setScreenshotBusy(false);
    }
  }, [draftKey, currentConversationName, onSend, sendBlocked, sendBlockedReason, showControlNotice]);

  const loadConnectionModels = useCallback(async (
    connectionId: string,
    { openPicker = true }: { openPicker?: boolean } = {},
  ) => {
    const conn = apiConnections.find((c) => c.id === connectionId);
    if (!conn) return;
    const signature = modelConnectionSignature(conn);
    const cached = modelOptionCache.get(conn.id);
    const cacheMatches = cached?.signature === signature && cached.options.length > 0;
    const fallbackOptions = conn.model ? modelPickOptions([{ id: conn.model }]) : [];
    const visibleOptions = cacheMatches ? cached.options : fallbackOptions;
    const cacheFresh = !!(cacheMatches && Date.now() - cached.loadedAt < MODEL_LIST_TTL_MS);
    const seq = ++modelLoadSeq.current;
    setModelPickConnectionId(conn.id);
    setModelOptions(visibleOptions);
    setModelLoadError('');
    // 有缓存或连接默认模型时立即给列表；只有首次连默认模型都没有时才显示短暂读取态。
    setModelLoading(openPicker && visibleOptions.length === 0);
    if (openPicker) setShowModelPick(true);
    if (cacheFresh) return;
    let failureNote = '模型列表请求未完成。';
    try {
      if (openPicker) setModelLoading(true);
      const response = await fetch('/api/relay-models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: conn.baseUrl, apiKey: conn.apiKey }),
      });
      if (!response.ok) {
        failureNote = `模型列表读取失败（HTTP ${response.status}）。`;
        throw new Error(failureNote);
      }
      failureNote = '模型列表响应无法解析。';
      const data = await response.json();
      if (seq !== modelLoadSeq.current) return;
      if (!Array.isArray(data?.models)) {
        failureNote = '模型列表响应格式不正确。';
        throw new Error(failureNote);
      }
      const owners = data?.owners && typeof data.owners === 'object' ? data.owners as Record<string, string> : {};
      const ids = Array.from(new Set<string>([
        ...(conn.model ? [conn.model] : []),
        ...(Array.isArray(data?.models) ? data.models.filter((m: unknown): m is string => typeof m === 'string' && !!m.trim()) : []),
      ]));
      const options = modelPickOptions(ids.map((id) => ({ id, owner: owners[id] })));
      modelOptionCache.set(conn.id, { signature, options, loadedAt: Date.now() });
      setModelOptions(options);
    } catch {
      if (seq === modelLoadSeq.current) {
        setModelLoadError(`${failureNote}当前选择未更改，可重试读取列表。`);
      }
    } finally {
      if (seq === modelLoadSeq.current) setModelLoading(false);
    }
  }, [apiConnections]);

  // 进入单聊后空闲预读一次；这是模型目录接口，不发送聊天、不调用模型。
  // 用户真正点胶囊时通常已经有完整列表，即便预读尚未结束也会先看到连接默认模型。
  useEffect(() => {
    if (inRoom || !currentConnection) return;
    const timer = window.setTimeout(() => {
      void loadConnectionModels(currentConnection.id, { openPicker: false });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [currentConnection, inRoom, loadConnectionModels]);

  const openQuickModelPicker = () => {
    if (inRoom || !currentRole) return;
    if (currentRole.transportMode === 'A') {
      modelLoadSeq.current++;
      setModelPickConnectionId(''); setModelLoading(false); setModelLoadError('');
      setModelOptions(modelPickOptions([{ id: effectiveModel, owner: 'claude' }]));
      setShowModelPick(true); return;
    }
    if (apiConnections.length === 0) {
      showControlNotice('还没有聊天连接，请先到「设置 → 连接」添加');
      return;
    }
    if (currentConnection) void loadConnectionModels(currentConnection.id);
    else setShowChannelPick(true);
  };

  const channelOptions = useMemo<PickOption[]>(() => apiConnections.map((c) => {
    const pm = c.model ? parseModelId(c.model) : null;
    return {
      id: c.id,
      name: `${c.kind === 'subscription' ? '订阅' : 'API'} · ${platformTag(c.model) ? `${platformTag(c.model)}  ` : ''}${c.name}${pm ? ` · ${pm.displayName}${pm.channelTag ? `（渠道 ${pm.channelTag}）` : ''}` : ''}`,
    };
  }), [apiConnections]);

  const handleDraw = async () => {
    const p = text.trim();
    if (!p || drawing) return;
    setDrawing(true); setDrawErr(''); updateText('');
    const r = await useChatStore.getState().generateImage(p);
    setDrawing(false);
    if (!r.ok) { setDrawErr(r.msg || '生图失败'); updateText(p); setTimeout(() => setDrawErr(''), 5000); }
  };
  const composingRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const speechRef = useRef<any>(null);
  const speechStartedAtRef = useRef(0);
  const speechRecordingAtRef = useRef(0);
  const speechStopAtRef = useRef(0);
  const speechStoppedAtRef = useRef(0);
  const speechStopReasonRef = useRef<VoiceInputStopReason>('native');
  const speechInterruptedRef = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recorderStreamRef = useRef<MediaStream | null>(null);
  const recorderChunksRef = useRef<Blob[]>([]);
  const recorderTimerRef = useRef<number | null>(null);
  const recorderSilenceFrameRef = useRef<number | null>(null);
  const recorderAudioContextRef = useRef<AudioContext | null>(null);
  const recorderAudioSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const speechDiscardRef = useRef(false);
  const speechBaseRef = useRef('');
  const speechRunRef = useRef(0);
  const speechDraftRef = useRef('');
  const speechAbortRef = useRef<AbortController | null>(null);
  const speechStartingRef = useRef(false);
  const speechPermissionTimerRef = useRef<number | null>(null);
  // ── 三一三〇批·语音声纹条（用户0813 05:24直令：要真实音量波动，不要文字旁白）──
  // 录音期在聊天框上方渲染真实音量声纹：复用静音看门狗同一条 AnalyserNode 分析链
  // （零新增 AudioContext），每~80ms 记一根近期峰值向左滚动，直改 DOM 零重渲染；
  // 转写期同一条带改跑等待波（CSS 动画）。全程零文字说明。
  // 三七三〇批（用户06:54）：条带拉长32→44根、柱2px更细；颜色撤出utility改进CSS双色制。
  const VOICE_WAVE_BARS = 44;
  const waveStripRef = useRef<HTMLDivElement | null>(null);
  // 1111：按住说话浮层里的同一条声纹（同一份能量历史，两处条带一起直改 DOM）。
  const holdWaveRef = useRef<HTMLDivElement | null>(null);
  const waveHistoryRef = useRef<number[]>([]);
  const waveSliceRef = useRef({ max: 0, at: 0 });
  const waveStatsRef = useRef({ peak: 0, frames: 0, state: 'n' });
  const pushVoiceWaveEnergy = useCallback((energy: number) => {
    const slice = waveSliceRef.current;
    const now = performance.now();
    if (!slice.at) slice.at = now;
    slice.max = Math.max(slice.max, energy);
    if (now - slice.at < 80) return;
    // 人声能量（时域|x-128|/128均值）常在0.01~0.15：0.6次幂压出小声也看得见的档差
    const level = Math.min(1, Math.pow(slice.max / 0.14, 0.6));
    slice.max = 0;
    slice.at = now;
    const history = waveHistoryRef.current;
    history.push(level);
    if (history.length > VOICE_WAVE_BARS) history.shift();
    const offset = VOICE_WAVE_BARS - history.length;
    for (const strip of [waveStripRef.current, holdWaveRef.current]) {
      if (!strip) continue;
      const bars = strip.children;
      for (let i = 0; i < bars.length; i += 1) {
        const value = i < offset ? 0 : history[i - offset];
        (bars[i] as HTMLElement).style.height = `${Math.round((0.12 + value * 0.88) * 1000) / 10}%`;
      }
    }
  }, []);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  // 六二〇批：语音方式偏好（auto/dictation/recorder，设置→连接里可改）与 HTTP 原网址引导卡。
  const voiceInputMode = useAppStore((s) => s.voiceInputMode ?? 'auto');
  const [insecureGuideOpen, setInsecureGuideOpen] = useState(false);
  const [copiedGuideKey, setCopiedGuideKey] = useState('');
  const dictationWatchdogRef = useRef<number | null>(null);
  const clearDictationWatchdog = useCallback(() => {
    if (dictationWatchdogRef.current) {
      window.clearTimeout(dictationWatchdogRef.current);
      dictationWatchdogRef.current = null;
    }
  }, []);
  const copyGuideText = useCallback((value: string, key: string) => {
    const markCopied = () => {
      setCopiedGuideKey(key);
      window.setTimeout(() => setCopiedGuideKey((prev) => (prev === key ? '' : prev)), 1800);
    };
    const legacyCopy = () => {
      try {
        const holder = document.createElement('textarea');
        holder.value = value;
        holder.setAttribute('readonly', '');
        holder.style.position = 'fixed';
        holder.style.opacity = '0';
        document.body.appendChild(holder);
        holder.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(holder);
        if (ok) markCopied();
      } catch { /* 复制不了时字符串本身是 select-all 的，用户可长按/全选手动复制 */ }
    };
    // HTTP 页面拿不到 navigator.clipboard（它只在安全上下文存在），必须备好老式 execCommand 兜底。
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(value).then(markCopied).catch(legacyCopy);
      return;
    }
    legacyCopy();
  }, []);
  const speechConnection = useMemo(
    () => (currentConnection?.kind !== 'subscription' ? currentConnection : undefined)
      || apiConnections.find((c) => c.kind !== 'subscription' && c.isDefault)
      || apiConnections.find((c) => c.kind !== 'subscription'),
    [apiConnections, currentConnection],
  );

  // 1111·按住说话：holdRef 是这根手指的实时状态（判定用），hold 只驱动浮层重绘；
  // holdIntentRef 在松手那一刻记下这一轮录音的去向，录音结束成草稿时取用。
  const holdRef = useRef<{ pointerId: number; run: number; x: number; y: number; downAt: number; zone: HoldZone } | null>(null);
  const holdIntentRef = useRef<{ run: number; intent: 'send' | 'text' } | null>(null);
  const [hold, setHold] = useState<{ zone: HoldZone; x: number; y: number; width: number; height: number; recordedMs: number; recording: boolean } | null>(null);

  // 1110·用户语音条：录完先成草稿，由用户选「发送语音」或「转成文字」。声学分析只在本机解码，零网络。
  // 1111：按住说话松开后草稿带着去向，就绪即自动走同一判定与同一 onSend（见下方 intent 处理）。
  const [voiceDraft, setVoiceDraft] = useState<VoiceDraft | null>(null);
  const voiceDraftRef = useRef<VoiceDraft | null>(null);
  const voiceDraftSeqRef = useRef(0);
  const voicePreviewRef = useRef<{ audio: HTMLAudioElement; url: string } | null>(null);
  const [voicePreviewing, setVoicePreviewing] = useState(false);
  const stopVoicePreview = useCallback(() => {
    const preview = voicePreviewRef.current;
    voicePreviewRef.current = null;
    setVoicePreviewing(false);
    if (!preview) return;
    try { preview.audio.pause(); } catch { /* already stopped */ }
    URL.revokeObjectURL(preview.url);
  }, []);
  const putVoiceDraft = useCallback((next: VoiceDraft | null) => {
    voiceDraftRef.current = next;
    setVoiceDraft(next);
  }, []);
  const patchVoiceDraft = useCallback((id: number, patch: Partial<VoiceDraft>) => {
    const draft = voiceDraftRef.current;
    if (!draft || draft.id !== id) return;
    putVoiceDraft({ ...draft, ...patch });
  }, [putVoiceDraft]);
  const dropVoiceDraft = useCallback((id: number | null) => {
    if (id === null || voiceDraftRef.current?.id !== id) return;
    stopVoicePreview();
    putVoiceDraft(null);
  }, [putVoiceDraft, stopVoicePreview]);
  const beginVoiceDraft = useCallback((blob: Blob, run: number) => {
    stopVoicePreview();
    const acoustics: VoiceDraft['acoustics'] = blob.size && blob.size <= 8 * 1024 * 1024
      ? decodeRecordingSamples(blob)
        .then((decoded) => ({ decode: decoded ? '1' as const : '0' as const, measured: decoded ? analyzeVoiceSamples(decoded.samples, decoded.sampleRate) : null }))
        .catch(() => ({ decode: '0' as const, measured: null }))
      : Promise.resolve({ decode: '-' as const, measured: null });
    // 松手时已登记去向；录音在手指还按着时自己结束（60 秒兜底计时先到）就按当时的落点处理，
    // 落点在「取消」上时不替用户决定，留成可删除的草稿。
    const released = holdIntentRef.current?.run === run ? holdIntentRef.current.intent : null;
    const held = holdRef.current?.run === run ? holdRef.current : null;
    if (held) { holdRef.current = null; setHold(null); }
    const intent: VoiceDraft['intent'] = released || (held ? (held.zone === 'cancel' ? 'manual' : held.zone) : 'manual');
    putVoiceDraft({
      id: ++voiceDraftSeqRef.current, run, blob, draftKey: speechDraftRef.current,
      recordedMs: Math.max(0, speechStopAtRef.current - speechRecordingAtRef.current),
      intent, status: 'transcribing', retried: false, acoustics,
      spoken: '', line: null, chars: 0, measured: null,
    });
  }, [putVoiceDraft, stopVoicePreview]);
  const finalizeVoiceDraft = useCallback(async (id: number, spoken: string) => {
    const draft = voiceDraftRef.current;
    if (!draft || draft.id !== id) return;
    patchVoiceDraft(id, { status: 'preparing', spoken });
    const [analysis, storedBaseline] = await Promise.all([
      withinMs(draft.acoustics, 4000, null),
      withinMs(readUserVoiceBaseline(), 1500, null),
    ]);
    if (voiceDraftRef.current?.id !== id) return;
    const measured = analysis?.measured ?? null;
    const decode = analysis ? analysis.decode : 't';
    // 只用于本条描述词；读不到（超时/出错）就只按宽松先验描述，基线本身发送后在库里原子更新。
    const baseline = normalizeVoiceBaseline(storedBaseline);
    const chars = spokenCharCount(parseSenseVoiceMarkers(spoken).text);
    const seconds = measured?.durationSec ?? draft.recordedMs / 1000;
    const prepared = prepareUserVoiceLine({ spoken, seconds, acousticCues: describeVoice(measured, chars, baseline, seconds) });
    if (prepared.line) reportVoiceCueDiagnostic(voiceCueNote({ lane: 'bar', decode, features: !!measured, spoken, line: prepared.line }));
    if (!prepared.line) {
      patchVoiceDraft(id, { status: 'failed' });
      showControlNotice('没有识别到文字，录音还在本机，可以点「重试」再转一次', 5200);
      return;
    }
    patchVoiceDraft(id, { status: 'ready', line: prepared.line, chars: prepared.chars, measured });
  }, [patchVoiceDraft, showControlNotice]);
  const commitVoiceBaseline = useCallback((draft: VoiceDraft) => {
    if (!draft.measured) return;
    const { measured, chars } = draft;
    void updateUserVoiceBaseline((stored) => updateVoiceBaseline(normalizeVoiceBaseline(stored), measured, chars)).catch(() => {});
  }, []);
  useEffect(() => {
    const draft = voiceDraftRef.current;
    if (draft && draft.draftKey !== draftKey) dropVoiceDraft(draft.id);
  }, [draftKey, dropVoiceDraft]);
  useEffect(() => {
    // 转写被取消/被新一轮顶掉而没有结果时，草稿停在可重试，不悬空转圈。
    if (listening || transcribing || speechAbortRef.current) return;
    const draft = voiceDraftRef.current;
    if (draft?.status === 'transcribing') patchVoiceDraft(draft.id, { status: 'failed' });
  }, [listening, transcribing, voiceDraft, patchVoiceDraft]);
  useEffect(() => () => stopVoicePreview(), [stopVoicePreview]);

  const stopRecordedSpeechWatcher = useCallback(() => {
    if (recorderSilenceFrameRef.current) cancelAnimationFrame(recorderSilenceFrameRef.current);
    recorderSilenceFrameRef.current = null;
    recorderAudioSourceRef.current?.disconnect();
    recorderAudioSourceRef.current = null;
    const context = recorderAudioContextRef.current;
    recorderAudioContextRef.current = null;
    if (context && context.state !== 'closed') void context.close().catch(() => {});
  }, []);

  const stopSpeech = useCallback((discard = false, reason: VoiceInputStopReason = 'manual') => {
    if (discard || speechStartingRef.current || speechAbortRef.current) {
      speechDiscardRef.current = true;
      speechRunRef.current += 1;
      speechStartingRef.current = false;
      speechAbortRef.current?.abort();
      speechAbortRef.current = null;
      if (speechPermissionTimerRef.current) window.clearTimeout(speechPermissionTimerRef.current);
      speechPermissionTimerRef.current = null;
      if (recorderTimerRef.current) window.clearTimeout(recorderTimerRef.current);
      recorderTimerRef.current = null;
      clearDictationWatchdog();
      stopRecordedSpeechWatcher();
      const recognition = speechRef.current;
      speechRef.current = null;
      try { recognition?.abort(); } catch { /* already stopped */ }
      const recorder = recorderRef.current;
      recorderRef.current = null;
      try { if (recorder?.state === 'recording') recorder.stop(); } catch { /* already stopped */ }
      recorderStreamRef.current?.getTracks().forEach((track) => track.stop());
      recorderStreamRef.current = null;
      setListening(false);
      setTranscribing(false);
      return;
    }
    const recognition = speechRef.current;
    if (recognition) {
      try { recognition.stop(); } catch { /* already stopped */ }
      clearDictationWatchdog();
      dictationWatchdogRef.current = window.setTimeout(() => {
        if (speechRef.current !== recognition) return;
        recognition.onend();
        try { recognition.abort(); } catch { /* already stopped */ }
      }, 4000);
    }
    const recorder = recorderRef.current;
    if (recorder?.state === 'recording') {
      speechStopAtRef.current = performance.now();
      speechStopReasonRef.current = reason;
      // A broken final dataavailable/onstop must not leave the input busy.
      if (recorderTimerRef.current) window.clearTimeout(recorderTimerRef.current);
      recorderTimerRef.current = window.setTimeout(() => {
        reportVoiceInputFailure('recording', 'timeout', performance.now() - speechStartedAtRef.current);
        stopSpeech(true);
        showControlNotice('录音未能结束，请重新点麦克风再试');
      }, 4000);
      try { recorder.stop(); } catch {
        reportVoiceInputFailure('recording', 'recorder-error', performance.now() - speechStartedAtRef.current);
        stopSpeech(true);
      }
    }
  }, [clearDictationWatchdog, showControlNotice, stopRecordedSpeechWatcher]);

  const watchRecordedSpeechForSilence = useCallback((stream: MediaStream, recorder: MediaRecorder, prepared: AudioContext | null) => {
    const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
    if (!prepared && !AudioContextCtor) return;
    try {
      const context: AudioContext = prepared || new AudioContextCtor();
      // 已登记即由 stopRecordedSpeechWatcher 在录音结束/取消时关闭，下面任一步抛错也不泄漏。
      recorderAudioContextRef.current = context;
      const source = context.createMediaStreamSource(stream);
      // iPhone 上悬空（没接到输出端）的 analyser 可能读不到麦克风数据，声纹条就一直是平的。
      // 共用接线经零增益接到输出端：扬声器里永远无声，录音与转写拿到的原始音频不受影响。
      const { analyser } = attachSilentAnalyser(context, source);
      recorderAudioSourceRef.current = source;
      const samples = new Uint8Array(analyser.fftSize);
      const activity = createSpeechActivityMonitor(performance.now());
      let missedAudio = false;
      let lastSampleAt = performance.now();
      const tick = () => {
        if (recorder.state !== 'recording') return;
        analyser.getByteTimeDomainData(samples);
        let energy = 0;
        for (const sample of samples) {
          energy += Math.abs(sample - 128) / 128;
        }
        const averageEnergy = energy / samples.length;
        pushVoiceWaveEnergy(averageEnergy);
        const stats = waveStatsRef.current;
        stats.frames += 1;
        stats.peak = Math.max(stats.peak, averageEnergy);
        stats.state = context.state.charAt(0);
        const now = performance.now();

        // Suspended Web Audio is not proof that the actual recording is silent.
        if (context.state !== 'running' || now - lastSampleAt > 500) {
          missedAudio = true;
          speechInterruptedRef.current = true;
        }
        lastSampleAt = now;
        // 1111：按住说话由手指决定何时结束，停顿/久不出声都不替用户收尾。
        const state = context.state === 'running' && !holdRef.current ? activity(averageEnergy, now) : 'listening';
        if (state !== 'listening') {
          if (state === 'silent' && !missedAudio) {
            stopSpeech(true);
            showControlNotice('没有录到声音，点麦克风可以重新说');
          } else stopSpeech(false, state === 'pause' ? 'pause' : 'unobserved');
          return;
        }
        recorderSilenceFrameRef.current = requestAnimationFrame(tick);
      };
      void context.resume().catch(() => {});
      recorderSilenceFrameRef.current = requestAnimationFrame(tick);
    } catch {
      waveStatsRef.current.state = 'x';
      // Browsers without Web Audio keep the explicit stop button and 60-second cap.
    }
  }, [pushVoiceWaveEnergy, showControlNotice, stopSpeech]);

  const transcribeSpeechBlob = useCallback(async (blob: Blob, run: number) => {
    if (run !== speechRunRef.current || speechDraftRef.current !== draftKeyRef.current) return;
    const pendingVoice = voiceDraftRef.current;
    const voiceDraftId = pendingVoice?.run === run && pendingVoice.status === 'transcribing' ? pendingVoice.id : null;
    const voiceRetry = voiceDraftId !== null && pendingVoice?.retried === true;
    if (!blob.size) {
      reportVoiceInputFailure('recording', 'empty', performance.now() - speechStartedAtRef.current);
      dropVoiceDraft(voiceDraftId);
      showControlNotice('没有录到声音，点麦克风可以重新说');
      return;
    }
    if (blob.size > 8 * 1024 * 1024) {
      reportVoiceInputFailure('recording', 'too-large', performance.now() - speechStartedAtRef.current);
      dropVoiceDraft(voiceDraftId);
      showControlNotice('这段音频超过8MB，请录短一点再试');
      return;
    }
    setTranscribing(true);
    const transcriptionStartedAt = performance.now();
    let transcriptionFailure: VoiceInputFailureReason = 'unexpected';
    const controller = new AbortController();
    speechAbortRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(new DOMException('语音转写等待超时，请缩短一点再试', 'TimeoutError')), 95_000);
    // Some suspended mobile transports fail to settle fetch/body reading after
    // abort. End our own wait as well; run/discard still fences any late result.
    let onAbort = () => {};
    const aborted = new Promise<never>((_, reject) => {
      onAbort = () => reject(controller.signal.reason);
      controller.signal.addEventListener('abort', onAbort, { once: true });
    });
    // 三一三〇批：转写进行中不再有文字旁白（用户0813直令），声纹条的等待波就是状态本身。
    try {
      // 一〇七〇批：没有API连接就不带 x-stt-* 头，服务器走内置免费转写线（硅基流动 SenseVoice，计价0元）；
      // 自备连接欠费/鉴权失败时服务器也会自动用内置线兜底一次（回包 via:'server-free'），语音不断档。
      const headers: Record<string, string> = { 'Content-Type': blob.type || 'application/octet-stream' };
      if (speechConnection) {
        headers['x-stt-base-url'] = speechConnection.baseUrl.trim().replace(/\/+$/, '');
        headers['x-stt-api-key'] = speechConnection.apiKey;
        headers['x-stt-model'] = speechConnection.speechModel?.trim() || 'whisper-1';
        headers['x-stt-explicit-model'] = speechConnection.speechModel?.trim() ? '1' : '0';
      }
      const response = await Promise.race([fetch('/api/relay-transcribe', {
        method: 'POST',
        headers,
        body: blob,
        signal: controller.signal,
      }), aborted]);
      const responseAt = performance.now();
      const data = await Promise.race([response.json().catch(() => ({})), aborted]);
      if (run !== speechRunRef.current || speechDiscardRef.current || speechDraftRef.current !== draftKeyRef.current) return;
      if (controller.signal.aborted) throw controller.signal.reason;
      if (!response.ok) {
        transcriptionFailure = response.status >= 500 ? 'http-5xx' : 'http-4xx';
        throw new Error(data?.error || `HTTP ${response.status}`);
      }
      const spoken = typeof data?.text === 'string' ? data.text.trim() : '';
      if (!spoken) {
        transcriptionFailure = typeof data?.text === 'string' ? 'empty' : 'invalid-result';
        throw new Error('没有识别到文字');
      }
      if (voiceDraftId !== null) {
        void finalizeVoiceDraft(voiceDraftId, spoken);
      } else {
        const base = (textareaRef.current?.value ?? speechBaseRef.current).trimEnd();
        updateText(`${base}${base ? ' ' : ''}${spoken}`);
      }
      const filledAt = performance.now();
      if (!voiceRetry) reportVoiceInputTiming({
        permissionMs: speechRecordingAtRef.current - speechStartedAtRef.current,
        recordingMs: speechStopAtRef.current - speechRecordingAtRef.current,
        finishMs: speechStoppedAtRef.current - speechStopAtRef.current,
        prepareMs: transcriptionStartedAt - speechStoppedAtRef.current,
        requestMs: responseAt - transcriptionStartedAt, responseMs: filledAt - responseAt,
        totalMs: filledAt - speechStartedAtRef.current, stop: speechStopReasonRef.current,
        interrupted: speechInterruptedRef.current, wave: { ...waveStatsRef.current },
      }, data?.sttTiming, data?.via);
      // 三一三〇批：成功零旁白——文字落进输入框本身就是结果；服务器 via:'server-free'
      // 兜底照旧发生，只是不再对用户解说（转写失败时的报错提示原样保留）。
    } catch (error: any) {
      if (run !== speechRunRef.current || speechDiscardRef.current) return;
      const timedOut = controller.signal.reason?.name === 'TimeoutError' || error?.name === 'TimeoutError';
      reportVoiceInputFailure('transcription', timedOut ? 'timeout'
        : transcriptionFailure === 'unexpected' && error?.name === 'TypeError' ? 'network' : transcriptionFailure,
      performance.now() - transcriptionStartedAt);
      const message = timedOut
        ? '语音转写等待超时，请缩短一点再试'
        : `语音转写失败：${String(error?.message || error).slice(0, 120)}`;
      if (voiceDraftId !== null && voiceDraftRef.current?.id === voiceDraftId) {
        patchVoiceDraft(voiceDraftId, { status: 'failed' });
        showControlNotice(`${message}。录音还在本机，可以点「重试」再转一次`, 6000);
      } else showControlNotice(message);
    } finally {
      window.clearTimeout(timeout);
      controller.signal.removeEventListener('abort', onAbort);
      if (run === speechRunRef.current) {
        speechAbortRef.current = null;
        setTranscribing(false);
      }
    }
  }, [dropVoiceDraft, finalizeVoiceDraft, patchVoiceDraft, showControlNotice, speechConnection, updateText]);

  const startRecordedSpeech = useCallback(async () => {
    if (speechStartingRef.current || recorderRef.current || speechAbortRef.current) return;
    // iOS never exposes a page microphone on plain http — OS-level rule, no flag or
    // code can bypass it. 一〇七一批·用户拍板「我不用io网址」：不再把人往 io 备用域名
    // 入口推（数据都在原网址上），改为就地引导系统键盘自带的「听写」——任何网址都能用，
    // 文字直接打进输入框；顺手帮用户唤起键盘省一步。页面照旧零跳转。
    // 二四八〇批·用户改口（2026-08-13 01:55「要https，那你就换成https吧」）：一〇七一的
    // 顾虑「数据都在原网址上」已由 设置→数据与隐私→一键搬家 解决（资料原样复制到安全
    // 网址），提示里补一句指路；听写引导保留，本提示自身仍零跳转、不出现具体域名。
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      const iosDevice = /iPad|iPhone|iPod/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (!window.isSecureContext && !iosDevice) {
        // 六二〇批：桌面 Chrome/Edge 想在 HTTP 原网址开麦，浏览器只认本机一次性豁免设置。
        // 弹三步引导卡（含可复制字符串），设置一次永久生效；依旧不自动跳转、不唤起键盘。
        setInsecureGuideOpen(true);
        return;
      }
      if (!window.isSecureContext) {
        textareaRef.current?.focus();
        showControlNotice('苹果不给 http 网页开麦克风（系统硬规定），已为你唤起键盘：点键盘右下角麦克风「听写」说话，文字直接进输入框，当前HTTP页面不会跳转。想直接在网页里录音：去Fall的 设置→数据与隐私→搬家到安全网址，资料原样带走。没有麦克风键就到 设置→通用→键盘 开启听写', 9000);
        return;
      }
      reportVoiceInputFailure('recording', 'unsupported', 0);
      showControlNotice('这个浏览器没有提供网页录音能力（MediaRecorder），换新版 Chrome/Safari/Edge 后语音即可使用');
      return;
    }
    const run = ++speechRunRef.current;
    speechStartedAtRef.current = performance.now();
    speechRecordingAtRef.current = 0;
    speechStopAtRef.current = 0;
    speechStoppedAtRef.current = 0;
    speechStopReasonRef.current = 'native';
    speechInterruptedRef.current = document.visibilityState === 'hidden';
    let permissionGranted = false;
    // iPhone 只在点按手势的同步段里放行音频引擎；等授权回来再建会一直挂起，声纹条全平。
    let gestureAudio: AudioContext | null = createTapAudioContext();
    // 授权永不返回时由取消路径的 stopRecordedSpeechWatcher 关掉。
    if (gestureAudio) recorderAudioContextRef.current = gestureAudio;
    const releaseGestureAudio = () => {
      if (gestureAudio && gestureAudio.state !== 'closed') void gestureAudio.close().catch(() => {});
      gestureAudio = null;
    };
    speechDraftRef.current = draftKeyRef.current;
    speechStartingRef.current = true;
    setListening(true);
    speechPermissionTimerRef.current = window.setTimeout(() => {
      if (run === speechRunRef.current) reportVoiceInputFailure('permission', 'timeout', performance.now() - speechStartedAtRef.current);
      releaseGestureAudio();
      stopSpeech(true);
      showControlNotice('麦克风授权等待超时，允许麦克风后再点一次');
    }, 20_000);
    try {
      speechDiscardRef.current = false;
      speechBaseRef.current = (textareaRef.current?.value ?? text).trimEnd();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (run !== speechRunRef.current || speechDraftRef.current !== draftKeyRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        releaseGestureAudio();
        return;
      }
      if (speechPermissionTimerRef.current) window.clearTimeout(speechPermissionTimerRef.current);
      speechPermissionTimerRef.current = null;
      speechStartingRef.current = false;
      recorderStreamRef.current = stream;
      permissionGranted = true;
      // iPhone Safari records the most broadly accepted native format as mp4/aac.
      // Prefer it before WebM so the chosen extension and MIME stay aligned end to end.
      const candidates = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];
      const mimeType = candidates.find((mime) => typeof MediaRecorder.isTypeSupported !== 'function' || MediaRecorder.isTypeSupported(mime)) || '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorderChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (run !== speechRunRef.current) return;
        if (event.data?.size) recorderChunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        if (run !== speechRunRef.current) return;
        reportVoiceInputFailure('recording', 'recorder-error', performance.now() - speechStartedAtRef.current);
        stopSpeech(true);
        showControlNotice('录音没有成功，文字内容不会丢');
      };
      let recordingFinished = false;
      recorder.onstop = async () => {
        if (recordingFinished) return;
        recordingFinished = true;
        stream.getTracks().forEach((track) => track.stop());
        if (run !== speechRunRef.current) return;
        speechStoppedAtRef.current = performance.now();
        if (!speechStopAtRef.current) speechStopAtRef.current = speechStoppedAtRef.current;
        if (recorderTimerRef.current) window.clearTimeout(recorderTimerRef.current);
        recorderTimerRef.current = null;
        stopRecordedSpeechWatcher();
        setListening(false);
        recorderRef.current = null;
        stream.getTracks().forEach((track) => track.stop());
        recorderStreamRef.current = null;
        const chunks = recorderChunksRef.current;
        recorderChunksRef.current = [];
        if (speechDiscardRef.current) return;
        const blob = new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type || mimeType || 'application/octet-stream' });
        // 1110：游戏弹幕层仍是旧的「转成文字」；普通聊天先成语音草稿，转写结果落进草稿而不是输入框。
        if (!gameOverlayShell) beginVoiceDraft(blob, run);
        await transcribeSpeechBlob(blob, run);
      };
      recorder.start(250);
      speechRecordingAtRef.current = performance.now();
      waveHistoryRef.current = [];
      waveSliceRef.current = { max: 0, at: 0 };
      waveStatsRef.current = { peak: 0, frames: 0, state: 'n' };
      const prepared = gestureAudio;
      gestureAudio = null;
      watchRecordedSpeechForSilence(stream, recorder, prepared);
      setListening(true);
      recorderTimerRef.current = window.setTimeout(() => {
        if (run === speechRunRef.current) stopSpeech(false, 'limit');
      }, 60_000);
    } catch (error: any) {
      releaseGestureAudio();
      if (run !== speechRunRef.current) return;
      stopSpeech(true);
      recorderStreamRef.current?.getTracks().forEach((track) => track.stop());
      recorderStreamRef.current = null;
      recorderRef.current = null;
      stopRecordedSpeechWatcher();
      setListening(false);
      const name = String(error?.name || '');
      const denied = name === 'NotAllowedError' || name === 'SecurityError';
      const unavailable = name === 'NotFoundError' || name === 'NotReadableError';
      reportVoiceInputFailure(permissionGranted ? 'recording' : 'permission', denied ? 'denied' : unavailable ? 'unavailable'
        : name === 'NotSupportedError' ? 'unsupported' : 'unexpected', performance.now() - speechStartedAtRef.current);
      showControlNotice(denied
        ? micDeniedNotice()
        : unavailable
          ? '没有取得可用麦克风；确认没有被电话、录音或其它网页占用后再试'
          : `麦克风没有启动成功（${name || '未知原因'}），请稍后再试`);
    }
  }, [beginVoiceDraft, gameOverlayShell, showControlNotice, stopRecordedSpeechWatcher, stopSpeech, text, transcribeSpeechBlob, watchRecordedSpeechForSilence]);

  // 1110：「发送语音」把协议行交给与文字发送完全相同的 onSend（一次、不带附件、无旁路）。
  const sendVoiceDraft = () => {
    const draft = voiceDraftRef.current;
    const plan = voiceDraftSendPlan(draft, { sendBlocked, draftKey: draftKeyRef.current });
    if (plan.kind === 'blocked') { showControlNotice(sendBlockedReason, 5200); return; }
    if (plan.kind === 'stale') { discardVoiceDraft(); return; }
    if (plan.kind !== 'send' || !draft) return;
    stopVoicePreview();
    voiceDraftRef.current = null;
    setVoiceDraft(null);
    void rememberUserVoiceClip(userVoiceClipKey(plan.line), draft.blob).catch(() => {});
    lastNonEmptySendAtRef.current = Date.now();
    onSend(plan.line);
    commitVoiceBaseline(draft);
  };
  const fillVoiceDraftText = () => {
    const draft = voiceDraftRef.current;
    if (!draft) return;
    if (draft.draftKey !== draftKeyRef.current) { discardVoiceDraft(); return; }
    const spoken = draft.spoken;
    if (!spoken || (draft.status !== 'ready' && draft.status !== 'preparing')) return;
    const base = (textareaRef.current?.value ?? '').trimEnd();
    updateText(`${base}${base ? ' ' : ''}${spoken}`);
    discardVoiceDraft();
  };
  const retryVoiceDraft = () => {
    const draft = voiceDraftRef.current;
    if (!draft || draft.status !== 'failed') return;
    if (draft.draftKey !== draftKeyRef.current) { discardVoiceDraft(); return; }
    if (listening || transcribing || speechStartingRef.current || recorderRef.current || speechAbortRef.current) return;
    const run = ++speechRunRef.current;
    speechDraftRef.current = draft.draftKey;
    speechDiscardRef.current = false;
    patchVoiceDraft(draft.id, { status: 'transcribing', run, retried: true });
    void transcribeSpeechBlob(draft.blob, run);
  };
  const discardVoiceDraft = () => {
    const draft = voiceDraftRef.current;
    if (draft) dropVoiceDraft(draft.id);
  };
  const toggleVoicePreview = () => {
    if (voicePreviewRef.current) { stopVoicePreview(); return; }
    const draft = voiceDraftRef.current;
    if (!draft?.blob.size) return;
    const url = URL.createObjectURL(draft.blob);
    const audio = new Audio(url);
    voicePreviewRef.current = { audio, url };
    setVoicePreviewing(true);
    const finish = () => { if (voicePreviewRef.current?.audio === audio) stopVoicePreview(); };
    audio.onended = finish;
    audio.onerror = finish;
    void audio.play().catch(finish);
  };
  // 1111：按住说话松开后的草稿一就绪就照去向处理一次——send 先改成 manual 再交给 sendVoiceDraft
  // （同一 voiceDraftSendPlan、同一 onSend、只发一次；开窗中被拦下就留成可手动发送的草稿），text 只填输入框。
  useEffect(() => {
    const draft = voiceDraftRef.current;
    if (!draft || draft.draftKey !== draftKey || draft.intent === 'manual') return;
    if (draft.intent === 'send' && draft.status === 'ready') {
      patchVoiceDraft(draft.id, { intent: 'manual' });
      sendVoiceDraft();
    } else if (draft.intent === 'text' && draft.spoken && (draft.status === 'preparing' || draft.status === 'ready')) {
      fillVoiceDraftText();
    }
  }, [voiceDraft, draftKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleSpeech = () => {
    if (transcribing || speechAbortRef.current) {
      stopSpeech(true);
      showControlNotice('已取消语音转写，点麦克风可以再试');
      return;
    }
    if (listening || speechStartingRef.current || recorderRef.current || speechRef.current) {
      stopSpeech();
      return;
    }
    // 先处理 HTTP，避免 Safari 暴露了网页听写接口时绕过 HTTPS 录音页。
    if (!window.isSecureContext) {
      void startRecordedSpeech();
      return;
    }
    // AionsHome's phone path is direct getUserMedia recording, not browser speech
    // recognition. iOS can expose webkitSpeechRecognition while still rejecting or
    // silently ending it, so iPhone/iPad always use the deterministic recorder path.
    const ua = navigator.userAgent || '';
    const isIosWeb = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (isIosWeb) {
      void startRecordedSpeech();
      return;
    }
    const SpeechRecognitionCtor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    // 只要系统暴露网页听写，就在Safari和安装型PWA中同样优先尝试；不能因显示模式提前放弃。
    if (!SpeechRecognitionCtor) {
      void startRecordedSpeech();
      return;
    }
    // 六二〇批·桌面一键直用（一〇七〇批起转写有内置免费线，auto 不再要求先配API连接）：
    // auto → 安全上下文一律直接确定性录音（国内Chrome听写要连谷歌，会先卡几秒再报network）；
    // recorder=强制录音；dictation=强制网页听写（旧设计保留可选，Edge/海外环境仍然好用）。
    const preferRecorder = voiceInputMode === 'recorder' || voiceInputMode === 'auto';
    if (preferRecorder) {
      void startRecordedSpeech();
      return;
    }
    const recognition = new SpeechRecognitionCtor();
    const run = ++speechRunRef.current;
    speechStartedAtRef.current = performance.now();
    speechDraftRef.current = draftKeyRef.current;
    setListening(true);
    speechDiscardRef.current = false;
    speechRef.current = recognition;
    speechBaseRef.current = (textareaRef.current?.value ?? text).trimEnd();
    let previousSpoken = '';
    const mergeDictationDraft = createDictationDraftMerger(speechBaseRef.current);
    recognition.lang = 'zh-CN';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onstart = () => {
      if (speechRef.current !== recognition) return;
      clearDictationWatchdog();
      dictationWatchdogRef.current = window.setTimeout(() => {
        if (speechRef.current !== recognition) return;
        recognition.onend();
        try { recognition.abort(); } catch { /* already stopped */ }
      }, 60_000);
      setListening(true);
      setControlNotice('正在听…说完会先变成可编辑文字，不会自动发送');
    };
    recognition.onresult = (event: any) => {
      if (speechRef.current !== recognition || speechDiscardRef.current
        || run !== speechRunRef.current || speechDraftRef.current !== draftKeyRef.current) return;
      let finalText = '';
      let interimText = '';
      for (let i = 0; i < event.results.length; i += 1) {
        const transcript = String(event.results[i]?.[0]?.transcript || '');
        if (event.results[i].isFinal) finalText += transcript;
        else interimText += transcript;
      }
      const spoken = `${finalText}${interimText}`.trim();
      if (!spoken) return;
      if (spoken) clearDictationBroken(); // 真收到听写结果=本机听写可用，撤销失效标记
      const current = textareaRef.current?.value ?? speechBaseRef.current;
      const merged = mergeDictationDraft(current, spoken);
      updateText(spoken ? merged : current);
      previousSpoken = spoken;
    };
    recognition.onerror = (event: any) => {
      if (speechRef.current !== recognition) return;
      clearDictationWatchdog();
      const code = String(event?.error || '');
      if (code === 'no-speech') {
        speechRef.current = null;
        setListening(false);
        showControlNotice('没有识别到文字，点麦克风可以重新说');
        return;
      }
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        reportVoiceInputFailure('permission', 'denied', performance.now() - speechStartedAtRef.current);
        speechRef.current = null;
        setListening(false);
        showControlNotice(micDeniedNotice());
        return;
      }
      if (code === 'aborted' || speechDiscardRef.current) {
        // 主动中止（发送前收尾/组件卸载/看门狗已接管）：安静收场，不连环拉起录音。
        speechRef.current = null;
        setListening(false);
        return;
      }
      if (code === 'network') markDictationBroken(); // 国内Chrome连不上谷歌听写服务器：记一次，auto以后直接录音
      // Safari/安装型网页对 SpeechRecognition 的支持并不稳定。网页听写失败时，
      // 同一次点击直接改走 MediaRecorder + 转写，而不是唤起文本听写或媒体选择器。
      speechRef.current = null;
      setListening(false);
      showControlNotice(code === 'network'
        ? '本机网页听写连不上（国内Chrome常见），正在切换为直接录音…下次点麦克风会直接录音'
        : '网页听写暂时不可用，正在切换为直接录音…');
      void startRecordedSpeech();
    };
    recognition.onend = () => {
      if (speechRef.current !== recognition) return;
      clearDictationWatchdog();
      speechRef.current = null;
      setListening(false);
      setControlNotice((prev) => prev.startsWith('正在听') ? '' : prev);
      if (!previousSpoken && !speechDiscardRef.current) showControlNotice('没有识别到文字，点麦克风可以重新说');
    };
    try {
      recognition.start();
    } catch {
      reportVoiceInputFailure('recording', 'unexpected', performance.now() - speechStartedAtRef.current);
      speechRef.current = null;
      setListening(false);
      showControlNotice('麦克风没有启动成功，请稍后再试');
      return;
    }
    // 六二〇批·听写看门狗：部分被墙环境 start() 后连 onstart/onerror 都不来，用户只能干等。
    // 4秒没有任何动静就中止听写、记失效标记并改走录音；正常环境 onstart 会先到并清掉它。
    clearDictationWatchdog();
    dictationWatchdogRef.current = window.setTimeout(() => {
      dictationWatchdogRef.current = null;
      if (speechRef.current !== recognition) return;
      speechRef.current = null; // 先摘引用：随后的 aborted/onend 事件不再处理，也不会误关录音状态
      markDictationBroken();
      try { recognition.abort(); } catch { /* 已经停了 */ }
      setListening(false);
      showControlNotice('网页听写没有响应，正在切换为直接录音…下次点麦克风会直接录音');
      void startRecordedSpeech();
    }, 4000);
  };
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && (speechStartingRef.current || recorderRef.current || speechAbortRef.current)) {
        speechInterruptedRef.current = true;
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  useEffect(() => () => { stopSpeech(true); }, [draftKey, stopSpeech]);

  // ── 1111·按住说话（微信/QQ 式；游戏弹幕层不走这里）──────────────────────────
  // 判定全在 utils/voiceHold.ts。录音仍是 startRecordedSpeech（音频引擎在按下的同步段里建好），
  // 松开只决定「这段录音的去向」：发送/转文字交给原 onstop→草稿→同一判定；取消/太短/被打断直接作废。
  // 用户在设置里选了网页听写（桌面）时保留旧的点按开关。
  const prefersDictation = () => {
    if (voiceInputMode !== 'dictation' || !window.isSecureContext) return false;
    const ua = navigator.userAgent || '';
    if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return false;
    return !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
  };
  const finishHold = (interrupted = false) => {
    const gesture = holdRef.current;
    if (!gesture) return;
    holdRef.current = null;
    setHold(null);
    if (gesture.run !== speechRunRef.current) return; // 这一轮已被别的路径收掉（授权失败/超时/切会话），那边已有提示
    const now = performance.now();
    const recording = !!recorderRef.current && speechRecordingAtRef.current > 0;
    const outcome = holdReleaseOutcome({
      zone: gesture.zone,
      pressedMs: now - gesture.downAt,
      recordedMs: recording ? now - speechRecordingAtRef.current : 0,
      recording,
      interrupted,
    });
    if (outcome === 'send' || outcome === 'text') {
      holdIntentRef.current = { run: gesture.run, intent: outcome };
      stopSpeech(false, 'manual');
    } else {
      stopSpeech(true);
    }
    const notice = holdOutcomeNotice(outcome);
    if (notice) showControlNotice(notice);
  };
  const finishHoldRef = useRef(finishHold);
  finishHoldRef.current = finishHold;
  const holdActive = !!hold;
  useEffect(() => {
    if (!holdActive) return;
    const tick = () => {
      const gesture = holdRef.current;
      if (!gesture) return;
      if (gesture.run !== speechRunRef.current) { holdRef.current = null; setHold(null); return; }
      const recording = !!recorderRef.current && speechRecordingAtRef.current > 0;
      const recordedMs = recording ? performance.now() - speechRecordingAtRef.current : 0;
      if (holdReachedLimit(recordedMs)) { finishHoldRef.current(false); return; }
      setHold((prev) => (prev ? { ...prev, recording, recordedMs } : prev));
    };
    const timer = window.setInterval(tick, 200);
    // 切后台/来电/锁屏：作废，绝不误发
    const onHidden = () => { if (document.visibilityState === 'hidden') finishHoldRef.current(true); };
    const onPageHide = () => finishHoldRef.current(true);
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [holdActive]);
  const holdPillActive = !!voiceDraft && voiceDraft.draftKey === draftKey && voiceDraft.intent !== 'manual'
    && (voiceDraft.status === 'transcribing' || voiceDraft.status === 'preparing');
  const onMicPointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (holdRef.current || prefersDictation()) return;
    // 上一段在 preparing（转写已回、等声学分析）时 transcribing 已清空；此时开新录音会覆盖未发出的上一条草稿。
    if (holdPillActive && !listening) {
      showControlNotice('上一段还在识别，稍等一下');
      return;
    }
    if (transcribing || speechAbortRef.current || listening || speechStartingRef.current || recorderRef.current || speechRef.current) {
      // 按住说话那段还在识别：不取消它（点「正在识别」条上的 × 才取消）；其余沿用旧的点按开关（结束录音/取消转写）。
      if (holdPillActive && !listening) showControlNotice('上一段还在识别，稍等一下');
      else toggleSpeech();
      return;
    }
    const button = event.currentTarget as HTMLButtonElement;
    try { button.setPointerCapture(event.pointerId); } catch { /* 不支持时靠按钮本身收事件 */ }
    const before = speechRunRef.current;
    // 同步段：startRecordedSpeech 在第一个 await（麦克风授权）之前就建好音频引擎。
    void startRecordedSpeech();
    const started = speechRunRef.current !== before && (speechStartingRef.current || !!recorderRef.current);
    if (!started) return; // http/不支持录音：startRecordedSpeech 已给出说明
    holdIntentRef.current = null;
    holdRef.current = { pointerId: event.pointerId, run: speechRunRef.current, x: event.clientX, y: event.clientY, downAt: performance.now(), zone: 'send' };
    setHold({ zone: 'send', x: event.clientX, y: event.clientY, width: window.innerWidth, height: window.innerHeight, recordedMs: 0, recording: false });
  };
  // 五五〇〇批封印：MessageInput 不挂 onPointerDown 属性（输入框的 pointerdown 钩子曾把 composer 从手指下搬走、吃掉第一次点击）。
  // 按住说话的按下只在麦克风键自身上原生监听，不碰输入框、不动 composer。
  const micPointerDownRef = useRef(onMicPointerDown);
  micPointerDownRef.current = onMicPointerDown;
  const bindMicHold = useCallback((button: HTMLButtonElement | null) => {
    if (!button) return;
    const down = (event: PointerEvent) => micPointerDownRef.current(event);
    button.addEventListener('pointerdown', down);
    return () => button.removeEventListener('pointerdown', down);
  }, []);
  const onMicPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const gesture = holdRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const zone = holdZone(event.clientX - gesture.x, event.clientY - gesture.y);
    if (zone === gesture.zone) return;
    gesture.zone = zone;
    setHold((prev) => (prev ? { ...prev, zone } : prev));
  };
  const onMicPointerEnd = (event: React.PointerEvent<HTMLButtonElement>, interrupted: boolean) => {
    if (holdRef.current?.pointerId !== event.pointerId) return;
    finishHold(interrupted);
  };

  // 四一三批：工具行叠放在同一张卡的底部，不再和文字区上下相加。
  // 初始整卡普通80px、收纳112px，分别约为旧99/142px的80%；多行时仍可向上长。
  // 关键保护：textarea 不可见时 scrollHeight=0，
  // 旧代码会把高度设成 0px → 输入框塌缩/文字错位(用户反馈"返回后变形")。这里 h>0 才设，
  // 并在重新可见时(IntersectionObserver)重算，确保切页面回来恢复正常。
  const minInputHeight = compactBottomNav ? 112 : 80;
  const maxInputHeight = compactBottomNav ? 184 : 140;
  const activeMinInputHeight = gameOverlayShell ? 38 : minInputHeight;
  const activeMaxInputHeight = gameOverlayShell ? 96 : maxInputHeight;
  const adjustHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const h = el.scrollHeight;
    if (h > 0) el.style.height = Math.max(activeMinInputHeight, Math.min(h, activeMaxInputHeight)) + 'px';
  }, [activeMaxInputHeight, activeMinInputHeight]);

  useEffect(() => {
    if (composingRef.current) return;
    adjustHeight();
  }, [text, adjustHeight]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const readjust = () => requestAnimationFrame(adjustHeight);
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) readjust();
    });
    io.observe(el);
    document.addEventListener('visibilitychange', readjust);
    window.addEventListener('resize', readjust);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', readjust);
      window.removeEventListener('resize', readjust);
    };
  }, [adjustHeight]);

  const [connectionSlow, setConnectionSlow] = useState(false);
  useEffect(() => {
    setConnectionSlow(false);
    if (!connecting) return;
    const timer = setTimeout(() => setConnectionSlow(true), 8000);
    return () => clearTimeout(timer);
  }, [connecting]);
  const connectionNotice = <ConnectionStatusLine visible={connecting && connectionSlow} onRetry={() => wsClient.retryConnection()} />;

  // 一〇二六批·静默换版在途闸的 DOM 真源：录音/语音转写中、已附未发的文件或表情、
  // 生图/截图在途——File 对象与录音只活在内存里，刷新即丢（草稿文本本来就持久化，不算）。
  // inFlightWork 的 composerBusy 只读这个标记；挂在外层根节点上，菜单收起也照样可见。
  const userInFlight = listening || transcribing || drawing || screenshotBusy
    || pendingFiles.length > 0 || pendingStickers.length > 0 || !!voiceDraft;

  const lastSendTapAtRef = useRef(0);
  const lastNonEmptySendAtRef = useRef(0);
  const handleSend = () => {
    // 开窗检查点到 ACK／摘要结束之间不能让同一角色的新消息穿过去。输入和附件原样留在
    // composer，用户仍可切页做别的事；完成后再点一次即可，不会丢字也不会暗发模型请求。
    if (sendBlocked) {
      showControlNotice(sendBlockedReason, 5200);
      return;
    }
    // 首次点击会立即清空输入框；iPhone 上稍慢的一次连点也可能超过旧 400ms 闸，第二下于是
    // 被误认成“空发送续写”，白白再开一轮。先读眼前真实内容，再对“刚发完文字后的空点”
    // 设 1.5 秒窄闸；用户隔一会儿主动空点发送的旧功能仍然保留。
    const live = textareaRef.current ? textareaRef.current.value : text;
    const trimmed = live.trim();
    const tapAt = Date.now();
    if (tapAt - lastSendTapAtRef.current < 400) return;
    if (!trimmed && pendingFiles.length === 0 && tapAt - lastNonEmptySendAtRef.current < 1500 && pendingStickers.length === 0) return;
    lastSendTapAtRef.current = tapAt;
    // 发送前先收掉本机听写，避免识别回调在清空输入框后又把刚才的话写回来；不会改变原发送链。
    stopSpeech(true);
    // 二五三批(探子低#8)：读DOM实时值而非state——中文输入法组字未收尾时点发送按钮，
    // state可能还差最后一个组字，DOM value永远是眼睛看到的。
    if (trimmed || pendingFiles.length > 0 || pendingStickers.length > 0) lastNonEmptySendAtRef.current = tapAt;
    // 六二四〇批：主动收键盘的发送路径要在消息落屏、清空输入框和 blur 之前先通知
    // ChatWindow 锁住关闭期；只在 click 内发信，不复活会搬动 composer 的 pointerdown 钩子。
    onBeforeKeyboardDismiss?.();
    if (pendingStickers.length) onSend([trimmed, ...pendingStickers].filter(Boolean).join('\n'), pendingFiles.length > 0 ? pendingFiles : undefined);
    else onSend(trimmed, pendingFiles.length > 0 ? pendingFiles : undefined);
    updateText('');
    setPendingStickers([]);
    setPendingFiles([]);
    if (textareaRef.current) {
      const textarea = textareaRef.current;
      const interaction = composerInteractionRef.current;
      textarea.style.height = 'auto';
      // 六二五〇批：不要把“消息插入 + textarea 从多行缩回一行 + 原生键盘回落”塞进
      // 同一次 click 布局。先让 React/ResizeObserver 把发送后的稳定版面画完，再失焦；
      // 两个 rAF 只延后约一帧绘制，不改变“点发送就收键盘”的产品语义。若用户期间已经
      // 主动聚焦别处，绝不把新焦点抢走。
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (textarea.isConnected && document.activeElement === textarea
          && composerInteractionRef.current === interaction && !composingRef.current) textarea.blur();
      }));
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) {
      setPendingFiles((prev) => [...prev, ...files]);
    }
    e.target.value = '';
  };

  // 一九七〇批：剪贴板里的图片直接粘进输入框，变成待发附件。
  // 此前发一张截图必须「存下来→回形针→翻文件选它」三步；桌面 Ctrl+V、手机长按粘贴
  // 这条最自然的路一直没接。只认粘贴内容里的图片文件（截图/复制的图片），加入
  // pendingFiles 与选文件同一条队伍——预览、单删、随消息发送、发后清空全复用现有管线。
  // 纯文字粘贴一个字节不碰（提前 return，不 preventDefault，输入法与草稿链路照旧）；
  // 抓到图片才 preventDefault，防止个别浏览器把图片网址当文字一并塞进输入框。
  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData?.items || [])
      .filter((it) => it.kind === 'file')
      .map((it) => it.getAsFile())
      .filter((f): f is File => !!f && f.type.startsWith('image/'));
    if (files.length === 0) return;
    e.preventDefault();
    setPendingFiles((prev) => [...prev, ...files]);
  };

  const removeFile = (index: number) => {
    setPendingFiles((prev) => prev.filter((_, i) => i !== index));
  };

  // 六三九〇批二次定稿：弹幕层只保留说话、截图、语音和发送，不把完整Fall composer
  // 及模型设置缩进游戏。发送函数、草稿账和图片处理仍是上面同一份实现。
  if (gameOverlayShell) {
    return (
      <div className="game-danmaku-inputbar pointer-events-auto" data-pgy-user-inflight={userInFlight ? '1' : undefined}>
        {connectionNotice}
        {controlNotice && <div className="game-danmaku-input-notice" role="status">{controlNotice}</div>}
        {(listening || transcribing) && (
          <div className="game-danmaku-input-notice" aria-hidden="true">
            {transcribing ? '正在把语音转成文字…' : '正在听你说话…再点麦克风结束'}
          </div>
        )}
        {!!pendingFiles.length && (
          <div className="game-danmaku-input-notice">已附上 {pendingFiles.length} 个文件 · 发送后一起送出</div>
        )}
        <div className="game-danmaku-input-card">
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(event) => updateText(event.target.value)}
            onPaste={handlePaste}
            onCompositionStartCapture={() => { compositionClosePermitRef.current = onComposerCompositionStart?.() ?? null; }}
            onCompositionStart={() => { composingRef.current = true; }}
            onCompositionEnd={(event) => { composingRef.current = false; updateText((event.target as HTMLTextAreaElement).value); }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey || composingRef.current) return;
              event.preventDefault();
              handleSend();
            }}
            onFocus={onFocus}
            onBlur={onBlur}
            placeholder={sendBlocked ? '可以先写，安全开窗完成后再发送' : `发给${currentConversationName}…`}
            rows={1}
            aria-label={`给${currentConversationName}输入消息`}
          />
          <div className="game-danmaku-input-actions">
            <button
              type="button"
              onClick={() => { void requestGameScreenshot(); }}
              disabled={screenshotBusy || sendBlocked}
              aria-label={`截图并分享给${currentConversationName}`}
              title="截图分享（悬浮程序打开时 Print Screen；备用 Ctrl+Alt+F12；关闭即还原系统键）"
            >
              {screenshotBusy ? <Loader2 size={16} className="animate-spin" /> : <Camera size={17} />}
            </button>
            <button
              type="button"
              onClick={toggleSpeech}
              aria-busy={transcribing}
              className={listening ? 'is-recording' : ''}
              aria-label={transcribing ? '取消语音转写' : listening ? '停止语音输入' : '开始语音输入'}
              title="语音转成可编辑文字，不会自动发送"
            >
              {transcribing ? <Loader2 size={16} className="animate-spin" /> : <Mic size={17} className={listening ? 'animate-pulse' : ''} />}
            </button>
            {isStreaming && (
              <button type="button" onClick={onInterrupt} aria-label="停止回复" title="停止回复">
                <Square size={15} fill="currentColor" />
              </button>
            )}
            {(!isStreaming || text.trim() || pendingFiles.length > 0) && (
              <button
                type="button"
                onClick={handleSend}
                disabled={sendBlocked}
                className="game-danmaku-send"
                aria-label={sendBlocked ? '安全开窗进行中，暂不可发送' : connecting ? '排队发送' : '发送'}
                title={sendBlocked ? sendBlockedReason : '发送；输入为空时请当前会话继续回答'}
              >
                <Send size={17} />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      // 0816 真机回验：完整底栏本身已有 74px+安全区留位，外层再垫 40px 会把输入框抬得过高；
      // 收纳态没有 dock 留位，但仍留 32px 避开手机底部手势区。键盘态由 kb-open 规则继续压到 4px。
      className={`chat-inputbar chat-inputbar-floating relative pointer-events-auto px-3 pt-2.5 ${compactBottomNav ? 'pb-8' : 'pb-2'}`}
      data-pgy-user-inflight={userInFlight ? '1' : undefined}
    >
      <div
        className="chat-input-card relative z-[1] w-[92%] max-w-xl mx-auto"
        style={inputCardStyle}
      >
      {connectionNotice}
      {pendingFiles.length > 0 && (
        <div className="relative z-[1] flex gap-2 mb-2 overflow-x-auto pb-1 px-1 max-w-2xl mx-auto">
          {pendingFiles.map((file, i) => (
            <div key={i} className="relative shrink-0 w-14 h-14 rounded-xl bg-white/40 dark:bg-white/8 backdrop-blur-md border border-white/55 dark:border-accent/15 shadow-sm overflow-hidden">
              {file.type.startsWith('image/') ? (
                <img src={previewUrls[i]} alt="" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[10px] text-brown-light/50 px-1 text-center break-all">
                  {file.name.slice(0, 8)}
                </div>
              )}
              <button
                onClick={() => removeFile(i)}
                className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-brown/70 text-cream flex items-center justify-center"
              >
                <X size={10} />
              </button>
            </div>
          ))}
        </div>
      )}
      {!!pendingStickers.length && <div aria-label="待发送的表情附件" className="relative z-[1] flex gap-2 mb-2 overflow-x-auto pb-1 px-1 max-w-2xl mx-auto">
        {pendingStickers.map((markup, i) => {
          const sticker = splitStickerContent(markup).find((part) => part.type === 'sticker');
          return <div key={i} className="relative shrink-0 w-14 h-14 rounded-xl bg-white/40 dark:bg-white/8 border border-white/55 overflow-hidden">
            {sticker?.type === 'sticker' && <img src={sticker.src} alt="待发送表情" className="w-full h-full object-contain" />}
            <button aria-label="移除这张表情" onClick={() => setPendingStickers((old) => old.filter((_, n) => n !== i))} className="absolute top-0 right-0 w-4 h-4 rounded-full bg-brown/70 text-cream flex items-center justify-center"><X size={10} /></button>
          </div>;
        })}
      </div>}
      {drawErr && <div className="relative z-[1] max-w-2xl mx-auto mb-1 text-[11px] text-rose-warm/90 text-center">{drawErr}</div>}
      {insecureGuideOpen && (
        // 六二〇批·HTTP原网址语音引导卡：不跳转、不开新窗口，教用户做一次浏览器本机豁免设置。
        <div className="relative z-[2] max-w-2xl mx-auto mb-2 rounded-2xl border modal-line modal-sheet backdrop-blur-xl shadow-lg px-3.5 py-3 text-left text-[10.5px] leading-relaxed text-brown-light/85 dark:text-[#cfc8bd]/85">
          <div className="flex items-start justify-between gap-2 mb-1">
            <span className="text-[11px] font-medium text-brown dark:text-[#e4ddd4]">在当前网址直接用语音（一次设置，永久生效）</span>
            <button
              onClick={() => setInsecureGuideOpen(false)}
              aria-label="关闭语音设置引导"
              className="shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-brown-light/50 hover:text-brown transition-colors"
            >
              <X size={12} />
            </button>
          </div>
          <p className="mb-1.5">浏览器规定 http:// 网页不能用麦克风。给 Chrome 做一次「信任本站」的本机设置就能解锁，网址和数据都不变：</p>
          <p className="mb-1">① 复制下面这行，粘到浏览器地址栏打开（网页没法替你打开 chrome:// 页面）：</p>
          <p className="mb-1.5 flex items-center gap-1.5 min-w-0">
            <code className="flex-1 min-w-0 truncate rounded bg-cream-dark/25 dark:bg-white/8 px-1.5 py-0.5 font-mono text-[10px] select-all">{INSECURE_MIC_FLAG_URL}</code>
            <button onClick={() => copyGuideText(INSECURE_MIC_FLAG_URL, 'flag')} className="shrink-0 rounded-full border modal-line px-2 py-0.5 text-[10px] transition-all active:scale-95">
              {copiedGuideKey === 'flag' ? '已复制' : '复制'}
            </button>
          </p>
          <p className="mb-1">② 把高亮那项改成 Enabled，它的输入框里粘贴本站地址（端口不能丢）：</p>
          <p className="mb-1.5 flex items-center gap-1.5 min-w-0">
            <code className="flex-1 min-w-0 truncate rounded bg-cream-dark/25 dark:bg-white/8 px-1.5 py-0.5 font-mono text-[10px] select-all">{window.location.origin}</code>
            <button onClick={() => copyGuideText(window.location.origin, 'origin')} className="shrink-0 rounded-full border modal-line px-2 py-0.5 text-[10px] transition-all active:scale-95">
              {copiedGuideKey === 'origin' ? '已复制' : '复制'}
            </button>
          </p>
          <p>③ 点右下角 Relaunch 重启浏览器，回到本页再点麦克风，就能一键说话了。（这是浏览器本机设置，只影响这台电脑）</p>
        </div>
      )}
      {(listening || transcribing) && (
        <div className={`relative z-[1] max-w-2xl mx-auto mb-1.5 justify-center ${holdPillActive ? 'hidden' : 'flex'}`} aria-hidden="true">
          <div ref={waveStripRef} className={`pgy-voicewave ${transcribing ? 'pgy-voicewave-busy' : ''}`}>
            {Array.from({ length: VOICE_WAVE_BARS }, (_, i) => (
              <i key={i} style={{ animationDelay: `${(i % 8) * 90}ms` }} />
            ))}
          </div>
        </div>
      )}
      {hold && createPortal(
        <VoiceHoldOverlay
          zone={hold.zone}
          recordedMs={hold.recordedMs}
          recording={hold.recording}
          start={{ x: hold.x, y: hold.y }}
          viewport={{ width: hold.width, height: hold.height }}
          bars={VOICE_WAVE_BARS}
          waveRef={holdWaveRef}
        />,
        document.body,
      )}
      {holdPillActive && (
        <div className="relative z-[1] max-w-2xl mx-auto mb-1.5 flex justify-center" role="status">
          <div className="role-voice-glass flex items-center gap-1.5 rounded-full pl-3 pr-1 py-1 text-[11px] text-brown dark:text-[#e4ddd4]">
            <Loader2 size={12} className="animate-spin opacity-70" />
            <span>正在识别…</span>
            <button
              type="button"
              onClick={() => { discardVoiceDraft(); stopSpeech(true); }}
              aria-label="取消这段语音"
              title="取消这段语音"
              className="w-6 h-6 shrink-0 rounded-full flex items-center justify-center text-brown-light/55 hover:text-brown transition-colors"
            >
              <X size={12} />
            </button>
          </div>
        </div>
      )}
      {voiceDraft && voiceDraft.draftKey === draftKey && voiceDraft.status !== 'transcribing'
        && (voiceDraft.intent === 'manual' || voiceDraft.status === 'failed') && (
        <div className="relative z-[1] max-w-2xl mx-auto mb-1.5 flex justify-center px-2" role="group" aria-label="刚录好的语音">
          <div className="role-voice-glass flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-2xl px-2 py-1.5 text-[11px] text-brown dark:text-[#e4ddd4]">
            <button
              type="button"
              onClick={toggleVoicePreview}
              aria-label={voicePreviewing ? '停止试听' : '试听这段录音'}
              title={voicePreviewing ? '停止试听' : '试听这段录音'}
              className="w-7 h-7 shrink-0 rounded-full flex items-center justify-center bg-white/40 dark:bg-white/10 transition-all active:scale-95"
            >
              {voicePreviewing ? <Square size={11} /> : <Play size={12} />}
            </button>
            <span className="shrink-0 tabular-nums text-brown-light/80">{Math.max(1, Math.round(voiceDraft.measured?.durationSec ?? voiceDraft.recordedMs / 1000))}s</span>
            {voiceDraft.spoken && (
              <span className="min-w-0 max-w-[14rem] truncate text-brown-light/85">{parseSenseVoiceMarkers(voiceDraft.spoken).text}</span>
            )}
            {voiceDraft.status === 'failed' ? (
              <button
                type="button"
                onClick={retryVoiceDraft}
                aria-label="重新转写这段录音"
                className="shrink-0 h-7 rounded-full px-2.5 flex items-center gap-1 border modal-line transition-all active:scale-95"
              >
                <RotateCcw size={12} /><span>重试</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={fillVoiceDraftText}
                  disabled={!voiceDraft.spoken}
                  title="语音转成可编辑文字（不会自动发送）"
                  className="shrink-0 h-7 rounded-full px-2.5 border modal-line transition-all active:scale-95 disabled:opacity-45"
                >转成文字</button>
                <button
                  type="button"
                  onClick={sendVoiceDraft}
                  disabled={voiceDraft.status !== 'ready'}
                  title={sendBlocked ? sendBlockedReason : '把这段语音发出去'}
                  className="shrink-0 h-7 rounded-full px-3 flex items-center gap-1 bg-accent text-white transition-all active:scale-95 disabled:opacity-55"
                >
                  {voiceDraft.status === 'ready' ? <Send size={12} /> : <Loader2 size={12} className="animate-spin" />}
                  <span>发送语音</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={discardVoiceDraft}
              aria-label="删除这段录音"
              title="删除这段录音"
              className="w-6 h-6 shrink-0 rounded-full flex items-center justify-center text-brown-light/55 hover:text-brown transition-colors"
            >
              <X size={12} />
            </button>
          </div>
        </div>
      )}
      {controlNotice && <div className="relative z-[1] max-w-2xl mx-auto mb-1 text-[10px] text-brown-light/75 text-center">{controlNotice}</div>}
      {activityNotice}
      <div className={`chat-composer-editor relative isolate z-[1] ${inputFrost ? 'chat-input-frost' : ''}`}
        onTouchStartCapture={() => {
          composerInteractionRef.current++;
          touchFocusedTextareaRef.current = document.activeElement === textareaRef.current ? textareaRef.current : null;
        }}
        onTouchCancel={() => { touchFocusedTextareaRef.current = null; }}
        onMouseDownCapture={() => { composerInteractionRef.current++; }}
        onClick={(event) => {
          // The toolbar spans the editor, and the scaled textarea leaves blank
          // space below it. Focus those surfaces during the user's click so iOS
          // can open its keyboard; native text selection and controls keep theirs.
          const target = event.target;
          const previouslyFocused = touchFocusedTextareaRef.current;
          touchFocusedTextareaRef.current = null;
          if (!(target instanceof Element) || !event.currentTarget.contains(target)
            || target.closest('button,input,select,a,[contenteditable],[role="button"],[role="menu"],[role="dialog"]')) return;
          // A native dismissal can omit compositionend. The parent alone owns
          // measured close permission; a composition started after that close
          // keeps its native editing until compositionend.
          // Clear stale composition only after that exact permit was consumed.
          if (event.isTrusted && previouslyFocused && previouslyFocused === textareaRef.current
            && document.activeElement === previouslyFocused
            && onRetainedKeyboardTap?.(previouslyFocused, composingRef.current ? compositionClosePermitRef.current : null)) composingRef.current = false;
          if (target !== textareaRef.current) textareaRef.current?.focus({ preventScroll: true });
        }}>
        {barImg && (
          <ThemeBackgroundLayer image={barImg} slot="chat-bar-bottom" opacity={barOpacity ?? 1} className="rounded-[inherit]" />
        )}
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => updateText(e.target.value)}
          onPaste={handlePaste}
          onCompositionStartCapture={() => { compositionClosePermitRef.current = onComposerCompositionStart?.() ?? null; }}
          onCompositionStart={() => { composingRef.current = true; }}
          onCompositionEnd={(e) => { composingRef.current = false; updateText((e.target as HTMLTextAreaElement).value); }}
          onFocus={onFocus}
          onBlur={onBlur}
          placeholder={sendBlocked ? '可以先写，安全开窗完成后再发送' : '说点什么...'}
          rows={1}
          style={{ fontSize: `${keyboardSafeFontPx}px` }}
          data-keyboard-safe-font-px={keyboardSafeFontPx}
          className={`chat-textarea relative z-[1] block w-full resize-none rounded-[1.65rem] px-4 pt-3.5 pb-14 text-[16px] text-brown placeholder-brown-light/40 border focus:outline-none transition-[height,border-color,box-shadow] leading-relaxed box-border ${
            compactBottomNav ? 'min-h-[112px]' : 'min-h-[80px]'
          }`}
        />

        <div className="chat-composer-toolbar absolute z-[2] inset-x-0 bottom-1 flex items-center justify-between gap-2 px-2.5">
        {showStickers && currentAiId && <StickerPicker key={currentAiId} aiId={currentAiId} onClose={() => setShowStickers(false)} onSelect={(markup) => setPendingStickers((old) => [...old, markup])} />}
        {/* 回形针=统一入口：点开菜单 → 发送文件/图片 或 生图(用当前文字)。原独立画笔图标已并入此处。 */}
        <div className="flex items-center gap-1 min-w-0">
        <div ref={menuHostRef} className="relative shrink-0">
          {showMenu && createPortal(
              <div ref={menuPanelRef} role="menu" aria-label="添加附件" style={menuPosition} className="chat-plus-menu fixed z-[9100] w-48 rounded-2xl border modal-line chat-context-sheet backdrop-blur-xl shadow-lg overflow-hidden text-[13px] text-brown dark:text-[#e4ddd4]" data-chat-plus-menu>
                <button
                  onClick={() => { setShowMenu(false); fileInputRef.current?.click(); }}
                  className="w-full flex items-center gap-2 px-3.5 py-2.5 hover:bg-cream-dark/20 active:bg-cream-dark/30 transition-colors"
                >
                  <Paperclip size={15} className="shrink-0 text-autumn/70" /> 发送文件 / 图片
                </button>
                <button onClick={() => { setShowMenu(false); setShowStickers(true); }} disabled={sendBlocked || !currentAiId} className="w-full flex items-center gap-2 px-3.5 py-2.5 hover:bg-cream-dark/20 disabled:opacity-40"><Smile size={15} />表情包</button>
                <button
                  onClick={() => { setShowMenu(false); handleDraw(); }}
                  disabled={drawing || !text.trim()}
                  className="w-full flex items-center gap-2 px-3.5 py-2.5 hover:bg-cream-dark/20 active:bg-cream-dark/30 transition-colors disabled:opacity-40"
                >
                  {drawing ? <Loader2 size={15} className="shrink-0 animate-spin text-lavender" /> : <Paintbrush size={15} className="shrink-0 text-lavender" />} 生图（用当前文字）
                </button>
                {onVoiceCall && !inRoom && (
                  <button
                    onClick={() => {
                      // 1106·实时语音通话：播放器/音频上下文必须在这次点击的同步阶段解锁（iOS PWA 只认手势里建过的媒体元素），
                      // 之后每一轮的 TTS 都复用它；通话本身每轮仍是一条普通消息（走 onSend 同一条发送链）。
                      unlockCallPlayer(); ensureCallAudioContext();
                      setShowMenu(false); onVoiceCall();
                    }}
                    disabled={sendBlocked || !currentAiId || currentRole?.ttsMode === 'off'}
                    title={currentRole?.ttsMode === 'off' ? '这个角色的语音已关闭（角色→编辑→角色声音 可改）' : '和 TA 实时语音通话'}
                    className="w-full flex items-center gap-2 px-3.5 py-2.5 hover:bg-cream-dark/20 active:bg-cream-dark/30 transition-colors disabled:opacity-40"
                  >
                    <Phone size={15} className="shrink-0 text-mint" /> 语音通话
                  </button>
                )}
              </div>
            , document.body
          )}
          <button
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              const anchor = menuHostRef.current?.getBoundingClientRect();
              if (anchor) setMenuPosition({ left: Math.max(8, Math.min(Math.round(anchor.left), window.innerWidth - 200)), bottom: Math.max(8, Math.round(window.innerHeight - anchor.top + 12)) });
              setShowMenu((v) => !v);
            }}
            aria-label="添加文件、表情包或生图"
            className="chat-composer-action w-11 h-11 rounded-full flex items-center justify-center text-brown-light/60 hover:text-autumn transition-all active:scale-95"
          >
            <Plus size={20} />
          </button>
        </div>
        {!inRoom && (
          <button
            onClick={openQuickModelPicker}
            aria-label="切换聊天模型"
            title="点一下换通道或模型"
            className="chat-composer-action chat-model-picker h-9 min-w-0 max-w-[8.2rem] rounded-full px-2 flex items-center gap-1 text-[10px] text-brown-light/70 hover:text-brown transition-all active:scale-95"
          >
            <span className="truncate">{modelButtonLabel}</span>
            <ChevronDown size={11} className="shrink-0 opacity-55" />
          </button>
        )}
        </div>
        <input ref={fileInputRef} type="file" accept={CHAT_FILE_ACCEPT} multiple className="hidden" onChange={handleFileSelect} />

        <span className="shrink-0 flex items-center gap-1.5">
          {gameOverlayShell && (
            <button
              onClick={() => { void requestGameScreenshot(); }}
              disabled={screenshotBusy || sendBlocked}
              aria-label="截图并分享给当前角色"
              title="截图并分享（悬浮程序打开时 Print Screen；备用 Ctrl+Alt+F12；关闭即还原系统键）"
              className="chat-composer-action w-11 h-11 rounded-full flex items-center justify-center text-brown-light/60 hover:text-mint transition-all active:scale-95 disabled:opacity-55"
            >
              {screenshotBusy ? <Loader2 size={17} className="animate-spin" /> : <Camera size={18} />}
            </button>
          )}
          <button
            // 1111：手指/鼠标走「按住说话」（pointer 事件 + setPointerCapture）；键盘回车/空格（click.detail===0）
            // 和设置里选了网页听写时仍是旧的点按开关。
            ref={bindMicHold}
            onClick={(event) => { if (event.detail === 0 || prefersDictation()) toggleSpeech(); }}
            onPointerMove={onMicPointerMove}
            onPointerUp={(event) => onMicPointerEnd(event, false)}
            onPointerCancel={(event) => onMicPointerEnd(event, true)}
            onLostPointerCapture={(event) => onMicPointerEnd(event, true)}
            onContextMenu={(event) => event.preventDefault()}
            aria-busy={transcribing}
            aria-label={transcribing ? '取消语音转写' : listening ? '停止语音输入' : '按住说话'}
            title={transcribing ? '取消语音转写' : '按住说话，松开发送；上滑取消，横滑转文字'}
            className={`chat-composer-action chat-voice-hold-btn w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-95 disabled:opacity-55 ${listening || hold ? 'text-mint ring-2 ring-mint/20' : 'text-brown-light/60 hover:text-accent'}`}
          >
            {transcribing ? <Loader2 size={17} className="animate-spin" /> : <Mic size={18} className={listening ? 'animate-pulse' : ''} />}
          </button>
          {isStreaming ? (
            // 一四一批·排队发送：TA回话中也能发——打了字就多出发送键(点了先上屏排队，TA说完自动发出)，停止键保留。
            <>
            {(text.trim() || pendingStickers.length > 0) && (
              <button
                onClick={handleSend}
                disabled={sendBlocked}
                aria-label={sendBlocked ? '安全开窗进行中，暂不可发送' : connecting ? '排队发送' : '发送'}
                title={sendBlocked ? sendBlockedReason : connecting ? '连接恢复中：点一下先排队，连上自动发' : '先排队：TA说完这条就替你发出去'}
                className={`chat-composer-action chat-sendbtn shrink-0 w-11 h-11 rounded-full bg-rose-warm text-white flex items-center justify-center hover:bg-rose-warm/90 transition-all active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed ${connecting ? 'opacity-70' : ''}`}
                style={sendBtnColor || sendBtnInk ? { backgroundColor: sendBtnColor, color: sendBtnInk } : undefined}
              >
                <Send size={18} />
              </button>
            )}
            <button
              onClick={onInterrupt}
              aria-label="停止回复"
              className="chat-composer-action shrink-0 w-11 h-11 rounded-full text-autumn flex items-center justify-center transition-all active:scale-95"
            >
              <Square size={16} fill="currentColor" />
            </button>
            </>
          ) : (
            <button
              onClick={handleSend}
              disabled={sendBlocked}
              aria-label={sendBlocked ? '安全开窗进行中，暂不可发送' : connecting ? '排队发送' : '发送'}
              title={sendBlocked ? sendBlockedReason : connecting ? '连接恢复中：点一下先排队，连上自动发' : '发送'}
              className={`chat-composer-action chat-sendbtn shrink-0 w-11 h-11 rounded-full bg-rose-warm text-white flex items-center justify-center hover:bg-rose-warm/90 transition-all active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed ${connecting ? 'opacity-70' : ''}`}
              style={sendBtnColor || sendBtnInk ? { backgroundColor: sendBtnColor, color: sendBtnInk } : undefined}
            >
              <Send size={18} />
            </button>
          )}
        </span>
        </div>
      </div>
      </div>
      <RolePickerModal
        open={showChannelPick}
        onClose={() => setShowChannelPick(false)}
        title="聊天用哪条通道（记忆仍是同一份）"
        options={channelOptions}
        value={currentConnection?.id || ''}
        onSelect={(connectionId) => {
          if (!currentRole) return;
          const conn = apiConnections.find((c) => c.id === connectionId);
          if (!conn) return;
          updateRole(currentRole.id, {
            transportMode: 'B',
            connectionId: conn.id,
            model: conn.model || undefined,
          });
          void loadConnectionModels(conn.id);
        }}
        noAvatar
      />
      <ModelEffortPickerModal
        open={showModelPick}
        onClose={() => setShowModelPick(false)}
        title="模型与推理强度（一起选择）"
        options={modelOptions}
        value={currentRole?.transportMode === 'A' || currentRole?.connectionId === modelPickConnectionId ? effectiveModel : ''}
        reasoningEffort={currentRole?.gptReasoningEffort}
        showReasoningEffort={gptReasoningAvailable}
        roleId={currentRole?.id}
        claudeReasoningEffort={currentRole?.claudeReasoningEffort}
        showClaudeReasoningEffort={!!currentRole && effectiveRoleChannel(currentRole, apiConnections) === 'claude'}
        onSelectClaudeEffort={claudeReasoningEffort => {
          if (currentRole) updateRole(currentRole.id, { claudeReasoningEffort });
        }}
        showApiThinking={isSwitchableThinkingApi(currentConnection?.baseUrl || '')}
        apiThinkingEnabled={currentRole?.apiThinkingEnabled}
        onApiThinkingChange={apiThinkingEnabled => {
          if (currentRole) updateRole(currentRole.id, { apiThinkingEnabled });
        }}
        loading={modelLoading}
        error={modelLoadError}
        onRetry={() => void loadConnectionModels(modelPickConnectionId)}
        onChangeConnection={() => {
          setShowModelPick(false);
          setShowChannelPick(true);
        }}
        onSelectModel={(modelId) => {
          if (!currentRole) return;
          if (currentRole.transportMode === 'A') { updateRole(currentRole.id, { subModel: modelId }); return; }
          const conn = apiConnections.find((c) => c.id === modelPickConnectionId);
          if (!conn) return;
          updateRole(currentRole.id, {
            transportMode: 'B',
            connectionId: conn.id,
            model: modelId || conn.model || undefined,
          });
          showControlNotice(`已选 ${modelDisplay(modelId) || modelId}；可在同一框里继续选推理强度`);
        }}
        onSelectEffort={(gptReasoningEffort) => {
          if (!currentRole) return;
          updateRole(currentRole.id, { gptReasoningEffort });
        }}
      />
    </div>
  );
}
