import { MessageRenderBoundary } from './MessageRenderBoundary';
import { displayMessageImages } from '../../utils/messageDisplay';
import type { ComponentProps } from 'react';
import { gameAssistantForSurface } from '../../utils/gameAssistantSettings';
import { unwrapRoamChatEnvelope } from '../../utils/roamChatEnvelope.ts';
import { extractInnerVoicePreservingArtifacts } from '../../utils/innerVoice.ts';
import { useState, useRef, memo, useEffect, useMemo, useCallback, Suspense } from 'react';
import { lazySafe } from '../../utils/lazySafe';
import { AlertTriangle, ChevronLeft, ChevronRight, ChevronUp, Sparkles, Volume2, Square, Loader2, Quote, Feather } from 'lucide-react';
import type { Message } from '../../types';
import { useAppStore, type Role } from '../../stores/appStore';
import { consumeFreshPush, useChatStore } from '../../stores/chatStore';
import { RoleAvatar } from '../RoleAvatar';
import { stripDisplayProtocols, cleanThinkingDisplay } from '../../utils/stripDisplay';
import { splitRoleBubbles, unwrapStageDirection } from '../../utils/splitBubbles';
import { splitStickerContent } from '../../utils/stickerFormat';
import { StickerContent } from './StickerContent';
import { estimateRoleVoiceSeconds, splitRoleMessageRows } from '../../utils/roleVoiceMessage';
import { hexToRgba } from '../../utils/image';
import { roleTtsAllowed, ttsSpeak, type TtsState } from '../../utils/tts';
import { parseQuotedMessage } from '../../utils/quotedMessage';
import { extractPreviewUrls } from '../../utils/linkPreview';
import { extractInlineChatMedia } from '../../utils/chatMedia';
import { containsAdvancedMarkup, containsFormulaMarkup, splitAdvancedMessageRows } from '../../utils/advancedRendering';
import { roleThemeValue, useActiveRoleThemeData } from '../../utils/roleTheme';
import { applyRegex, getRoleRegex, regexEntryMatchesDepth } from '../../utils/tavern';
import { tavernGreetingIndex, tavernGreetingVariants } from '../../utils/tavernCard.ts';
import { appendGameAssistantStatusPlaceholder, collectGameAssistantInitialVariables, GAME_ASSISTANT_NARRATIVE_BOUNDARY, isGameAssistantRole, isGameAssistantStateFence, partitionGameAssistantRegexScripts, placeGameAssistantStatusPlaceholderFirst, readGameAssistantVariables, stripGameAssistantStatePayloads, stripGameAssistantStatusPlaceholders, stripLegacyGameAssistantVariableCalls } from '../../utils/gameAssistant';
import { ChatMarkdownText } from './ChatMarkdown';
import { chatContentPlainText, containsChatArtifactMarkup, mapChatContentText } from '../../utils/chatArtifacts.ts';
import { restoreNamedArtifactFences, vaultArtifactFences } from '../../utils/markdownFences.ts';
import { isReplyRecoveryNotice } from '../../utils/replyRecoveryNotice.ts';
import { messageTokenLabel } from '../../utils/messageTokenLabel';
import { ThinkingTranslationButton } from './ThinkingTranslationButton';
import { VoiceTranscriptTranslation } from './VoiceTranscriptTranslation';
import { UserVoiceMessageBubble } from './UserVoiceMessageBubble';
import { parseUserVoiceLine } from '../../utils/userVoiceMessage';

function RoleVoiceMessageBubble({ playbackId, text, roleId, onLongPress }: {
  playbackId: string;
  text: string;
  roleId?: string;
  onLongPress?: (excerpt: string) => void;
}) {
  const [state, setState] = useState<TtsState>('idle');
  const [error, setError] = useState('');
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const press = useRef<{ timer?: number; x: number; y: number; fired: boolean } | null>(null);
  const clearPressTimer = () => { if (press.current?.timer) window.clearTimeout(press.current.timer); if (press.current) press.current.timer = undefined; };
  useEffect(() => () => { clearPressTimer(); press.current = null; }, [playbackId, text, roleId]);
  const startPress = (event: React.PointerEvent) => {
    clearPressTimer();
    press.current = null;
    if (!onLongPress || event.button !== 0 || event.isPrimary === false) return;
    const owner = { x: event.clientX, y: event.clientY, fired: false, timer: undefined as number | undefined };
    press.current = owner;
    owner.timer = window.setTimeout(() => {
      if (press.current !== owner || document.visibilityState === 'hidden') return;
      owner.timer = undefined; owner.fired = true; onLongPress(text);
    }, 500);
  };
  const duration = estimateRoleVoiceSeconds(text);
  const bars = Math.max(5, Math.min(10, Math.round(duration / 2)));

  useEffect(() => {
    const onTts = (event: Event) => {
      const detail = (event as CustomEvent).detail as { id?: string; state?: TtsState };
      if (detail.id === playbackId && detail.state) setState(detail.state);
    };
    window.addEventListener('tts-state', onTts);
    return () => window.removeEventListener('tts-state', onTts);
  }, [playbackId]);

  const togglePlay = async () => {
    setError('');
    const result = await ttsSpeak(playbackId, text, roleId);
    if (!result.ok && result.msg) setError(result.msg);
  };

  return (
    <div
      className="max-w-[min(70vw,292px)] select-none"
      onPointerDown={startPress}
      onPointerUp={clearPressTimer}
      onPointerLeave={clearPressTimer}
      onPointerCancel={() => { clearPressTimer(); press.current = null; }}
      onPointerMove={(event) => {
        const owner = press.current;
        if (owner && (event.clientX - owner.x) ** 2 + (event.clientY - owner.y) ** 2 > 100) clearPressTimer();
      }}
      onClickCapture={(event) => {
        if (press.current?.fired) { event.preventDefault(); event.stopPropagation(); press.current.fired = false; }
      }}
      onContextMenu={(event) => {
        if (!onLongPress) return;
        event.preventDefault(); clearPressTimer();
        if (!press.current?.fired) onLongPress(text);
        press.current = { x: 0, y: 0, fired: true };
      }}
    >
      <div className="role-voice-glass flex items-center gap-2 rounded-2xl rounded-tl-sm px-3 py-2.5 text-brown dark:text-[#e4ddd4]">
        <button
          type="button"
          onClick={togglePlay}
          className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border transition-colors ${state === 'idle' ? 'border-accent/15 bg-accent/[0.06] text-accent' : 'border-accent/30 bg-accent/12 text-accent'}`}
          aria-label={state === 'playing' ? '停止角色语音' : '播放角色语音'}
          title={state === 'playing' ? '停止' : '播放语音'}
        >
          {state === 'loading' ? <Loader2 size={14} className="animate-spin" /> : state === 'playing' ? <Square size={11} /> : <Volume2 size={15} />}
        </button>
        <button type="button" onClick={togglePlay} className="flex h-8 min-w-24 flex-1 items-center gap-[3px]" aria-label="播放这条语音">
          {Array.from({ length: bars }, (_, index) => {
            const center = (bars - 1) / 2;
            const height = Math.max(6, Math.round(16 - Math.abs(index - center) * 2.2));
            return <span key={index} className={`w-[3px] rounded-full ${state === 'playing' ? 'bg-accent/75' : 'bg-brown-light/35'}`} style={{ height }} />;
          })}
        </button>
        <span className="shrink-0 font-mono text-[9px] tabular-nums text-brown-light/45">{duration}s</span>
        <button type="button" onClick={() => setTranscriptOpen((open) => !open)} className="shrink-0 text-[9px] text-accent/65" aria-expanded={transcriptOpen}>文字</button>
      </div>
      {transcriptOpen && <div className="role-voice-glass mt-1 rounded-xl px-3 py-2 text-[10.5px] leading-relaxed text-brown-light/85">
        <div className="whitespace-pre-wrap">{text}</div>
        <VoiceTranscriptTranslation key={`${playbackId}:${roleId || ''}:${text}`} text={text} />
      </div>}
      {error && <div className="mt-1 px-1 text-[9px] leading-relaxed text-rose-warm/85">{error}</div>}
    </div>
  );
}

// 链接卡只在消息真的含网址时才下载自己的小分包，不给每次冷启动增加常驻聊天负担。
const LinkPreviewCards = lazySafe(() => import('./LinkPreviewCards'), (m) => m.LinkPreviewCards, 'LinkPreviewCards');
// 二〇四〇批：全屏看图器同款待遇——点开第一张图才拉分包，聊天主包零增重。
const ImageLightbox = lazySafe(() => import('./ImageLightbox'), (m) => m.ImageLightbox, 'ImageLightbox');
const AdvancedMessageContent = lazySafe(() => import('./AdvancedMessageContent'), (m) => m.AdvancedMessageContent, 'AdvancedMessageContent');

const MessageBubbleContent = memo(function MessageBubbleContent({ message, showThinking, role, attributionWarning, innerVoiceWarning, messageDepth = 0, isLatestAssistant = true, onAvatarClick, onLongPress }: {
  message: Message;
  showThinking: boolean;
  role?: Partial<Pick<Role, 'id' | 'name' | 'color' | 'avatar' | 'innerVoiceEnabled' | 'bubbleMode' | 'tavernTheme'>>; // 该条消息对应的角色；游戏卡模式只由当前角色的游戏助手开关决定。
  attributionWarning?: string;
  innerVoiceWarning?: string;
  messageDepth?: number;
  isLatestAssistant?: boolean;
  onAvatarClick?: () => void;
  onLongPress?: (excerpt: string) => void; // 长按哪个可见子气泡，就把那一泡的原文交给操作菜单
}) {
  const roleTheme = useActiveRoleThemeData();
  const [thinkingExpanded, setThinkingExpanded] = useState(false);
  const [thinkingTranslation, setThinkingTranslation] = useState<{ source: string; text: string } | null>(null);
  const [innerVoiceExpanded, setInnerVoiceExpanded] = useState(false);
  // 一四六批：无声动作完整内容（记了什么原文）。点小注/回执即可展开，不给提示按钮——用户自己知道能点。
  const silentDetails = message.silentDetails || [];
  const [detailsOpen, setDetailsOpen] = useState(false);
  // 二〇四〇批：点开哪张图就全屏看哪张（此前缩略图点了没反应，TA画的图只能眯着看）。
  // 二一九〇批：改记序号不记 src——看图器接收整组图，未放大态横滑就能翻同条消息的其它图。
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  // TTS 小喇叭（角色消息·开了角色语音才显示）：idle=🔊 loading=转圈 playing=⏹。状态由 tts.ts 广播 window 事件。
  // 1106：角色自己的开关优先——off 隐藏喇叭与语音条播放，on 不受全局开关约束，空=跟随全局。
  const ttsRoleId = role?.id || message.aiId;
  const roleTtsMode = useAppStore((s) => (ttsRoleId ? s.roles.find((item) => item.id === ttsRoleId)?.ttsMode : undefined));
  const ttsEnabled = useAppStore((s) => roleTtsAllowed(roleTtsMode, s.ttsEnabled) && (!!s.ttsApiKey || s.ttsProfiles.some((profile) => !!profile.apiKey)));
  const [ttsState, setTtsState] = useState<TtsState>('idle');
  const [ttsErr, setTtsErr] = useState('');
  useEffect(() => {
    if (!ttsEnabled) return;
    const onTts = (e: Event) => {
      const d = (e as CustomEvent).detail as { id: string; state: TtsState };
      if (d.id === message.id) setTtsState(d.state);
    };
    window.addEventListener('tts-state', onTts);
    return () => window.removeEventListener('tts-state', onTts);
  }, [ttsEnabled, message.id]);
  // 长按识别：按住 ~500ms 触发；松开/移出取消。手指和鼠标都支持。
  // 关键：不再"一动就取消"——手指按住时总有微抖，之前 onPointerMove 直接 clearLp 会让长按经常触发不了(用户报"删不掉我的消息")。
  // 改成只有移动超过 ~10px(明显是在划动/选择)才取消，容忍微小抖动。
  const lpTimer = useRef<number | null>(null);
  const lpStart = useRef<{ x: number; y: number } | null>(null);
  const clearLp = () => { if (lpTimer.current) { clearTimeout(lpTimer.current); lpTimer.current = null; } lpStart.current = null; };
  const startLp = (e: React.PointerEvent, excerpt: string) => { if (!onLongPress) return; clearLp(); lpStart.current = { x: e.clientX, y: e.clientY }; lpTimer.current = window.setTimeout(() => { onLongPress(excerpt); }, 500); };
  const moveLp = (e: React.PointerEvent) => { if (!lpStart.current) return; const dx = e.clientX - lpStart.current.x; const dy = e.clientY - lpStart.current.y; if (dx * dx + dy * dy > 100) clearLp(); };
  const avatar = useAppStore((s) => s.avatar);
  const userProfile = useAppStore((s) => s.userProfile);
  const globalBubbleColors = useAppStore((s) => s.bubbleColors);
  const globalBubbleColorsNight = useAppStore((s) => s.bubbleColorsNight);
  const globalTextColors = useAppStore((s) => s.textColors);
  const globalTextColorsNight = useAppStore((s) => s.textColorsNight);
  const bubbleColors = roleThemeValue(roleTheme, 'bubbleColors', globalBubbleColors);
  const bubbleColorsNight = roleThemeValue(roleTheme, 'bubbleColorsNight', globalBubbleColorsNight);
  // 气泡自定义色白天/夜晚各一套：白天用 bubbleColors、夜间用 bubbleColorsNight（夜间没设=走 CSS 暖深色默认，
  // 不再拿白天的浅色盖到夜里——这正是当年"夜里角色气泡还是白色"的根因）。响应式读 store，切日/夜立即生效。
  const isDark = useAppStore((s) => s.darkMode) === 'dark';
  const effBubble = isDark ? bubbleColorsNight : bubbleColors;
  // 一六二批·磨砂玻璃气泡：透明度滑杆(设置→主题定制→卡片透明度→聊天气泡)<100% 时，
  // 气泡底色按滑杆合成半透明 + backdrop-blur 磨砂。=100%（默认）走原类名观感，零 GPU 额外开销。
  const globalBubbleAlpha = useAppStore((s) => s.bubbleAlpha ?? 0.54);
  const bubbleAlpha = roleThemeValue(roleTheme, 'bubbleAlpha', globalBubbleAlpha);
  // 角色明确选了整套主题时，整套方案优先于卡文件自带的局部气泡皮肤；未选方案仍保留旧卡皮肤。
  const activeTavernTheme = roleTheme ? undefined : role?.tavernTheme;
  const frostBubble = bubbleAlpha < 0.99;
  const frostBg = (custom: string | undefined, defHex: string) => hexToRgba(custom || defHex, bubbleAlpha);
  const avatarSize = useAppStore((s) => s.avatarSize);
  const chatFontSize = useAppStore((s) => s.chatFontSize);
  const advancedRenderEnabled = useAppStore((s) => s.advancedRenderEnabled);
  const formulaRenderEnabled = useAppStore((s) => s.formulaRenderEnabled);
  const gameAssistantRole = useAppStore((s) => role?.id ? s.roles.find((row) => row.id === role.id) : undefined);
  const worldbooks = useAppStore((s) => s.worldbooks);
  const appearanceRoom = useAppStore((s) => message.roomId ? s.rooms.find((room) => room.id === message.roomId) : undefined);
  const regexScripts = useAppStore((s) => s.regexScripts);
  const isUser = message.role === 'user';
  // 一〇一七·B10：本条用量小字；没有可信 usage（历史/恢复/导入/系统小注/用户消息）为 null = 不渲染。
  const tokenLabel = messageTokenLabel(message);
  // 唯一模式判据：打开游戏助手即进入游戏卡；关闭后完整回到普通 QQ/微信聊天链路。
  const gameCardMode = appearanceRoom ? !!appearanceRoom.gameAssistantEnabled : isGameAssistantRole(gameAssistantRole);
  const surfaceGameRole = useMemo(() => gameAssistantRole ? { ...gameAssistantRole, gameAssistant: gameAssistantForSurface(gameAssistantRole, appearanceRoom) } : undefined, [gameAssistantRole, appearanceRoom]);
  const editMessage = useChatStore((s) => s.editMessage);
  const profileName = useAppStore((s) => s.userProfile.name);
  // 酒馆开场白滑页：正文属于 [首选, ...备选] 集合才记序号——玩家手改过的正文不挂控件。
  const greetingVariants = useMemo(
    () => (!isUser && gameCardMode ? tavernGreetingVariants(surfaceGameRole, profileName || '我') : []),
    [isUser, gameCardMode, surfaceGameRole, profileName],
  );
  const greetingIndex = useMemo(() => {
    // 落库正文已过 extractInnerVoicePreservingArtifacts（全角方括号→半角、空行折叠等规范化），
    // 而 greetingVariants 是卡文原文——两侧必须规范化到同一落库域再比，
    // 否则含［］/特殊空排的首选开场白永远 -1 挂不上滑页（写回仍写卡文原文变体）。
    const canon = (text: string) => extractInnerVoicePreservingArtifacts(text).content.trim();
    return tavernGreetingIndex(greetingVariants.map(canon), canon(message.content || ''));
  }, [greetingVariants, message.content]);
  const switchGreeting = (delta: number) => {
    const n = greetingVariants.length;
    if (n <= 1 || greetingIndex < 0) return;
    // 与角色气泡重试同一条落库路：editMessage 同步内存与 IndexedDB。
    void editMessage(message.id, greetingVariants[(greetingIndex + delta + n) % n]);
  };
  // 卡内「开局选择」走沙箱内 SillyTavern.saveChat() 桥：父页只在当前正文确实是
  // 开场白变体（greetingIndex>=0）时下发 swipes，目标下标越界/原地即拒绝；
  // 命中时复用与 ◀/▶ 同一条 editMessage 落库路——不触模型、不写存储以外的东西。
  const greetingSwipeBridge = useMemo(
    () => (greetingIndex >= 0 && greetingVariants.length
      ? { swipes: greetingVariants, index: greetingIndex, name: gameAssistantRole?.name || role?.name || '' }
      : undefined),
    [greetingIndex, greetingVariants, gameAssistantRole?.name, role?.name],
  );
  const applyGreetingIndex = useCallback(
    (index: number) => {
      if (!Number.isInteger(index) || index < 0 || index >= greetingVariants.length || greetingIndex < 0 || index === greetingIndex) return;
      void editMessage(message.id, greetingVariants[index]);
    },
    [editMessage, greetingIndex, greetingVariants, message.id],
  );
  const gameAssistantKnownVariables = useMemo(() => {
    if (!gameCardMode || !gameAssistantRole) return {};
    const initial = collectGameAssistantInitialVariables(gameAssistantRole, worldbooks);
    return readGameAssistantVariables(gameAssistantRole.id, initial);
  }, [gameAssistantRole, gameCardMode, worldbooks]);
  const gameCardFontSize = Math.max(12, Math.min(30, appearanceRoom?.gameCardFontSize ?? gameAssistantRole?.gameCardFontSize ?? chatFontSize));
  const gameCardContentWidth = Math.max(60, Math.min(100, appearanceRoom?.gameCardContentWidth ?? gameAssistantRole?.gameCardContentWidth ?? 100));
  // 空值=继承当前气泡/游戏正文颜色，只降低 alpha；只有用户明确选色时才覆盖色相。
  const globalActionColor = (isDark ? globalTextColorsNight?.['chat-action'] : globalTextColors?.['chat-action']) || undefined;
  const globalQuoteColor = (isDark ? globalTextColorsNight?.['chat-quote'] : globalTextColors?.['chat-quote']) || undefined;
  const gameCardTextColor = appearanceRoom?.gameCardTextColor || gameAssistantRole?.gameCardTextColor || (isDark ? '#edf1f7' : '#344054');
  const actionTextColor = gameCardMode
    ? (appearanceRoom?.gameCardActionColor || gameAssistantRole?.gameCardActionColor || globalActionColor || effBubble?.actionText)
    : (globalActionColor || effBubble?.actionText);
  const quoteTextColor = gameCardMode
    ? (appearanceRoom?.gameCardQuoteColor || gameAssistantRole?.gameCardQuoteColor || globalQuoteColor || effBubble?.quoteText)
    : (globalQuoteColor || effBubble?.quoteText);
  const gameCardAccent = role?.color || (isDark ? '#c5cfdf' : '#607089');
  const envelopeText = !isUser && !gameCardMode ? unwrapRoamChatEnvelope(message.content || '') : message.content || '';
  const envelopeInner = envelopeText !== message.content ? extractInnerVoicePreservingArtifacts(envelopeText) : null;
  const visibleContent = envelopeInner?.content ?? envelopeText;
  const inlineMedia = useMemo(
    () => message.isStreaming ? { text: visibleContent, images: [] } : extractInlineChatMedia(visibleContent),
    [visibleContent, message.isStreaming],
  );
  const messageImages = useMemo(() => {
    const seen = new Set<string>();
    return [...displayMessageImages(message.images), ...inlineMedia.images.map((image) => image.src)]
      .filter((src) => {
        const key = String(src || '');
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 6);
  }, [message.images, inlineMedia.images]);
  const inlineImageAlt = (src: string) => inlineMedia.images.find((image) => image.src === src)?.alt || '';
  const quotedMessage = isUser ? parseQuotedMessage(inlineMedia.text) : null;
  const previewUrls = useMemo(() => message.isStreaming ? [] : extractPreviewUrls(chatContentPlainText(inlineMedia.text)), [inlineMedia.text, message.isStreaming]);
  // 用户头像优先用「我自己」资料卡里传的(userProfile.avatar)，没有再回退旧的 avatar.user
  const userAvatar = userProfile.avatar || avatar.user;
  // ── 无声动作/系统占位（一二七批·用户0713"占位用气泡文字不好看"）──
  // "（起身去迎风小镇了…）/（从小镇回来了）…"这类系统动作行不再画成聊天气泡，
  // 改渲染成居中的一行"手账小注"（细线+衬线斜体，编辑感）。只认这批系统生成的固定句式，
  // TA自己正常说话里的括号（如"（笑）"）不受影响。回程消息"（从X回来了）后面还有话"时：小注+正文气泡分开。
  const ACTION_CAPTION_RE = /^(起身去|从.{1,16}回来了|去写了篇日记|去.{1,20}(?:坐坐了|写稿了|写了篇日记)|去.{1,16}(?:转了一圈|这趟没做成)|出门(?:转转去了|回来了|转了一圈回来了)|这次没能出发|这次没出成门|想去.{1,16}但|想出门但|到了.{1,16}门口|去.{1,16}的路上出错|去论坛发了条动态|寄了张明信片|看了眼你的屏幕|正在画|正在拍一张自拍|这张画不出来|安静地记了点什么|悄悄把一件事记进了心里|悄悄记下了|翻了翻记忆|把一件重要的事记进了心底|添了条待办|留了句碎碎念|去点了首歌|点了首|把一个梦记了下来|悄悄许了个心愿|在心情本上记了|在问答本上留了个问题|把一本书放进了共读书架|记下了一个纪念日|写了页加密手记|把此刻的感觉记了下来|把这件事记在了心上|把一桩心事放下了|把一件小心意送到了|说好.{1,6}分钟后接着聊|这条没等到回复|这条等得有点久|这条没接上|明信片没画成|陪你拆开了那封时光胶囊|这趟出门没走成)/;
  // 一六二批：小注判定=结构化 receipts 优先(结算/推送时登记的回执原文，永不漏)，白名单正则兜底(旧消息/刷新后)。
  const isCaptionInner = (inner: string): boolean => {
    if (ACTION_CAPTION_RE.test(inner)) return true;
    const rs = message.receipts || [];
    return rs.length > 0 && (rs.includes(inner) || rs.join('；') === inner || rs.some((r) => inner.startsWith(r)));
  };
  let actionLine = '';
  let bodyText = quotedMessage ? quotedMessage.body : inlineMedia.text;
  // 1110：用户自己录的语音条（整条正文就是一行 [我的语音 N秒…] 转写）显示成语音气泡；原文不变。
  const userVoice = isUser && !gameCardMode ? parseUserVoiceLine(bodyText) : null;
  // 断线/切后台找回提示是状态行，不应占成醒目的错误气泡。历史版本里这两种
  // 文案有时以纯系统消息落盘、有时包在全角括号里，统一在显示层收敛成同一条
  // 轻量的波动状态行；底层消息与核对按钮仍保留。
  const rawSystemText = inlineMedia.text.trim();
  const isRecoveryCaption = !isUser && !!message.isSystem && isReplyRecoveryNotice(rawSystemText);
  if (isRecoveryCaption) {
    actionLine = rawSystemText.replace(/^⚠️\s*/, '').replace(/^（|）$/g, '').trim();
    bodyText = '';
  }
  if (!isUser && !message.isStreaming) {
    const t = inlineMedia.text.trim();
    const m = /^（([^（）]{2,120})）\s*/.exec(t);
    if (!isRecoveryCaption && m && isCaptionInner(m[1])) { actionLine = m[1]; bodyText = t.slice(m[0].length); }
  }
  const compactText = (text: string) => text.replace(/\r\n/g, '\n').replace(/\n{2,}/g, '\n').trim();
  // 显示兜底：清掉可能漏进正文的 [心理:…]/【心理：…】(尤其修复前生成的旧消息)，别让括号内心话露在气泡里。
  // 含全角方括号 ［］(与 chatStore.normProto 一致)：全角形式的 ［心理：…］ 也要能兜底剥掉。
  const stripInner = (t: string) => t.replace(/[[【(（［]\s*(?:心声|心理旁白|心理活动|心理|内心活动|内心|心里话|没说出口的话)\s*[:：][^\]】)）］\n]*[\]】)）］]/g, '').replace(/^[ \t]*(?:心声|心理旁白|心理活动|心理|内心活动|内心|心里话|没说出口的话)\s*[:：].*$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  const stripDisplayInChatText = (value: string) => mapChatContentText(value, stripDisplayProtocols);
  const stripInnerInChatText = (value: string) => mapChatContentText(value, stripInner);
  const compactVisibleChatText = (value: string) => mapChatContentText(value, (part) => stripInner(compactText(part)));
  // 角色消息再兜一层 stripDisplayProtocols：把任何路径(看门狗落消息/断线恢复/历史旧消息)漏进正文的
  // [牵挂:…]/[碎碎念:…]/[记住:…] 等括号协议在显示层剥干净——结算层照常剥+执行，这里只是最后一道显示防线。
  // 每角色气泡模式（纯显示层，存储仍是一条消息）：short 按自然段/长句拆成 QQ、微信式小气泡；
  // long 把整次回复留在一个长气泡。用户自己的消息不拆（想发几条自己会发几条）。
  // 注意顺序：先在**原文**上拆(空行边界还在)，再对每段做 compactText/stripInner——
  // compactText 会把空行压掉，先压再拆就拆不出来了。协议剥离后留下的空段在 filter 里被丢掉，不产生空气泡。
  // 流式期(isStreaming)用 splitBubblesStreaming：空行边界前的段落已固化成独立泡，正在流的尾段单独一个泡继续长。
  // 游戏卡协议属于卡自身（任务、状态、心理/属性等标签都可能合法）；不能交给普通聊天的
  // [记住:]/[日记:]/[心理:] 显示剥离器处理。普通角色仍完全沿用原剥离链。
  const rawAdvancedBase = isUser || gameCardMode ? bodyText : stripDisplayInChatText(bodyText);
  // 历史层只能在高级渲染器拆出“纯剧情文字”后选择。若在整条原始 HTML 上直接 slice，
  // 会切断卡片的 <div>/<script> 外壳并把后半段 JavaScript 原样漏到正文。
  const gameArtifactVault = !isUser && gameCardMode
    ? vaultArtifactFences(rawAdvancedBase, (fence) => !isGameAssistantStateFence(fence, gameAssistantKnownVariables))
    : { text: rawAdvancedBase, entries: [] };
  const rawAdvancedSource = gameArtifactVault.text;
  // 修复前已落库的开局/变量协议不用删角色重导：只对明确的卡协议标记
  // 补一次显示层正则，已经生成的 HTML 和普通对话不会被二次改写。
  // 用户消息也要拿得到角色正则：placement=1 的 markdownOnly 条目对「我」的发言同样作用在显示层。
  // 所有消费点内部另有 !isUser 闸，放宽取数不会把助手协议挪给玩家。
  const gameRegex = gameCardMode && !!surfaceGameRole
    ? getRoleRegex(surfaceGameRole.regexIds, regexScripts)
    : [];
  const deferredGameRegex = partitionGameAssistantRegexScripts(gameRegex).deferred;
  // 当前状态栏始终代表“最新角色回复”；即使用户刚发出下一句、它在酒馆楼层计数里暂时变成 depth=1，
  // 也不能在等待新回复的几秒里消失。更早角色回复仍按真实深度隐藏。
  const effectiveRegexDepth = isLatestAssistant ? 0 : messageDepth;
  const hasLegacyVariableCalls = /_\.(?:set|add|remove|insert|delete|move)\s*\(/.test(rawAdvancedSource);
  const legacyCleanedSource = hasLegacyVariableCalls
    ? stripLegacyGameAssistantVariableCalls(rawAdvancedSource)
    : rawAdvancedSource;
  const hasStatusRenderer = isLatestAssistant && deferredGameRegex.some((group) => group.entries.some((entry) => (
    /StatusPlaceHolderImpl/i.test(entry.findRegex) && regexEntryMatchesDepth(entry, effectiveRegexDepth)
  )));
  const stateCleanedSource = gameCardMode
    ? stripGameAssistantStatePayloads(legacyCleanedSource, gameAssistantKnownVariables)
    : legacyCleanedSource;
  const hasStatePayload = stateCleanedSource !== legacyCleanedSource;
  // 早期版本已经把 _.set/_.add 或完整 JSON 状态快照原样落库的消息也在显示层救回来：
  // 隐藏控制载荷，有剧情就尾随状态栏，纯变量消息则直接显示状态栏。只改显示，不重复入账。
  let gameProtocolSource = !isUser && gameCardMode && !!surfaceGameRole && (hasLegacyVariableCalls || hasStatePayload)
    ? (stateCleanedSource.trim()
      ? appendGameAssistantStatusPlaceholder(surfaceGameRole, stateCleanedSource, gameRegex)
      : (hasStatusRenderer ? '<StatusPlaceHolderImpl/>' : ''))
    : rawAdvancedSource;
  if (!isUser && gameCardMode && !!surfaceGameRole) {
    gameProtocolSource = isLatestAssistant
      // 修复前落库的纯剧情可能没有占位符；最新回复也要补出唯一状态栏，
      // 并统一放在正文之前。启动/续档卡由 append 内部保持原样。
      ? (hasStatusRenderer
        ? appendGameAssistantStatusPlaceholder(surfaceGameRole, gameProtocolSource, gameRegex)
        : placeGameAssistantStatusPlaceholderFirst(gameProtocolSource))
      : stripGameAssistantStatusPlaceholders(gameProtocolSource);
  }
  // deferred 不只包含 <StatusPlaceHolderImpl/> / <UpdateVariable> 协议，也包含 ST 的
  // markdownOnly 显示正则。后者可能只认识 [状态栏] 这类卡自定义结构，不能再用协议标签作总闸。
  const shouldApplyDeferredGameRegex = !isUser && gameCardMode && !!surfaceGameRole
    && deferredGameRegex.length > 0;
  let advancedSource = gameProtocolSource;
  if (shouldApplyDeferredGameRegex) {
    if (/<StatusPlaceHolderImpl\s*\/?>/i.test(gameProtocolSource)) {
      const narrative = stripGameAssistantStatusPlaceholders(gameProtocolSource);
      const renderedStatus = applyRegex(deferredGameRegex, '<StatusPlaceHolderImpl/>', 2, effectiveRegexDepth);
      advancedSource = narrative
        ? `${renderedStatus}\n${GAME_ASSISTANT_NARRATIVE_BOUNDARY}\n${narrative}`
        : renderedStatus;
    } else advancedSource = applyRegex(deferredGameRegex, gameProtocolSource, 2, effectiveRegexDepth);
  }
  advancedSource = restoreNamedArtifactFences(advancedSource, gameArtifactVault);
  // 玩家消息按酒馆语义过 placement=1 的显示层条目（markdownOnly）：状态栏/格式条目对「我」
  // 的发言也只改展示；scope='display' 让 promptOnly 清洗器不碰展示，已发送原文不变。
  if (isUser && gameCardMode && gameRegex.length) {
    advancedSource = applyRegex(gameRegex, advancedSource, 1, messageDepth, 'display');
  }
  const assistantRendering = !!gameAssistantRole?.gameAssistant?.enabled;
  // 游戏卡的纯文字也必须进入同一条高级正文管线：历史层选择、Markdown 清洗与自然分段
  // 都在这里完成。若只在含 HTML 时进入，卡片偶尔少一个状态栏就会再次退回成一整坨原文。
  const useAdvancedContent = !message.isStreaming && (
    gameCardMode
    || splitStickerContent(advancedSource).some((part) => part.type === 'sticker')
    || containsChatArtifactMarkup(advancedSource)
    || ((advancedRenderEnabled || assistantRendering)
      && (containsAdvancedMarkup(advancedSource) || (formulaRenderEnabled && containsFormulaMarkup(advancedSource))))
  );
  // FE-2b（1106）：整条文本管线按输入值记忆——历史气泡在 props 不变时直接跳过拆行/清洗/贴纸拆分；
  // 流式气泡每个增量 bodyText 变化照常重算。逻辑与原来逐字相同，只是不再每次渲染都跑。
  const { segments: pipelineSegments, voiceRowIndexes } = useMemo(() => {
    const voiceRowIndexes = new Set<number>();
    const segments: string[] = useAdvancedContent
      ? gameCardMode || isUser
        ? [gameCardMode ? advancedSource.trim() : stripInnerInChatText(advancedSource.trim())].filter(Boolean)
        : (() => {
          const visible: string[] = [];
          for (const row of splitAdvancedMessageRows(stripInnerInChatText(advancedSource.trim()), role?.bubbleMode || 'short')) {
            const text = row.kind === 'rich' ? row.text.trim() : stripInner(compactText(row.text));
            if (!text) continue;
            if (row.kind === 'voice') voiceRowIndexes.add(visible.length);
            visible.push(text);
          }
          return visible;
        })()
      : isUser
        ? [compactVisibleChatText(bodyText)].filter((s) => !!s)
        : (() => {
          // 游戏卡走单气泡 splitRoleBubbles，普通角色走带语音条的 splitRoleMessageRows；各算各的，不再两套都跑一遍。
          const rows = gameCardMode
            ? splitRoleBubbles(stripDisplayInChatText(bodyText), gameCardMode ? 'long' : (role?.bubbleMode || 'short'), !!message.isStreaming)
              .map((text) => ({ kind: 'text' as const, text }))
            : splitRoleMessageRows(stripDisplayInChatText(bodyText), role?.bubbleMode || 'short', !!message.isStreaming);
          const visible: string[] = [];
          for (const row of rows) {
            const text = stripInner(compactText(row.text));
            if (!text) continue;
            if (row.kind === 'voice') voiceRowIndexes.add(visible.length);
            visible.push(text);
          }
          return visible;
        })();
    if (!gameCardMode) {
      const expanded: string[] = [], voices = new Set<number>();
      segments.forEach((segment, index) => {
        if (voiceRowIndexes.has(index)) { voices.add(expanded.length); expanded.push(segment); return; }
        for (const part of splitStickerContent(segment)) {
          const text = part.type === 'sticker' ? `![${part.alt}](${part.src})` : part.text;
          if (text.trim()) expanded.push(text);
        }
      });
      segments.splice(0, segments.length, ...expanded);
      voiceRowIndexes.clear(); voices.forEach((index) => voiceRowIndexes.add(index));
    }
    return { segments, voiceRowIndexes };
  }, [useAdvancedContent, gameCardMode, isUser, advancedSource, bodyText, role?.bubbleMode, message.isStreaming]);
  // thinking 显示层只剥旧版模型另写的 [心理:…] 包装；提供方真实事件不翻译、不改写、不按语言删行。
  const displayThinking = message.thinking ? compactText(cleanThinkingDisplay(message.thinking)) : '';
  const displayInnerVoice = message.innerVoice ? compactText(message.innerVoice) : envelopeInner?.innerVoice || '';
  // 一三三批·空回兜底(显示层，救历史上已存成空的消息)：角色消息剥完协议一个字不剩、又没图没小注时，
  // 别裸渲染"头像+空白"——有思考的给一句小注气泡(THINKING照常可点开)，纯空的给一行居中小注。
  // FE-2b：兜底句作为派生值，不再 push 进 useMemo 缓存的数组（渲染期不改记忆值；图片后到时也能按当次输入重算）。
  const emptyReply = !isUser && !message.isStreaming && !actionLine && !pipelineSegments.length && !messageImages.length;
  const segments: string[] = emptyReply && (displayThinking || displayInnerVoice) ? ['（有些话没说出口）'] : pipelineSegments;
  if (emptyReply && !(displayThinking || displayInnerVoice)) actionLine = '安静地记了点什么';
  // 角色的括号动作仍是角色消息的一部分，和台词一样留在角色气泡里；
  // 只有朗读时跳过纯动作段，避免 TTS 把舞台提示也念出来。
  const spokenSegments = isUser ? segments : segments.filter((segment) => unwrapStageDirection(segment) === null);
  // 语音条有自己的播放按钮，整条消息的小喇叭只读普通台词，避免同一句被合成两次。
  const manualSpokenSegments = isUser
    ? spokenSegments
    : segments.filter((segment, index) => !voiceRowIndexes.has(index) && unwrapStageDirection(segment) === null);

  // 头像元素（拆出的每个小气泡行都带，微信同款观感）——同一个 JSX 描述符复用即可。
  const avatarEl = !isUser && (role?.avatar || role?.color || role?.name) ? (
        // 多角色：用该角色自己的头像，点击可看/改角色资料
        <button onClick={onAvatarClick} className="shrink-0 active:scale-95 transition-transform" style={{ alignSelf: 'flex-start' }}>
          <RoleAvatar name={role.name} color={role.color} avatar={role.avatar} size={avatarSize} />
        </button>
      ) : (
        <div className={`shrink-0 rounded-full overflow-hidden flex items-center justify-center ${
          isUser
            ? 'bg-gradient-to-br from-accent/15 to-accent/5 border border-accent/10'
            : 'bg-gradient-to-br from-accent/10 to-accent/5 border border-accent/8'
        }`} style={{ width: avatarSize, height: avatarSize, alignSelf: 'flex-start' }}>
          {(isUser ? userAvatar : avatar.assistant) ? (
            <img
              src={isUser ? userAvatar : avatar.assistant}
              className="w-full h-full object-cover"
              alt=""
              loading="lazy"
              decoding="async"
            />
          ) : isUser ? (
            <svg width="12" height="12" viewBox="0 0 100 100" className="text-accent/50">
              <path d="M50 10 L55 30 L75 20 L65 40 L85 45 L65 50 L75 70 L55 60 L50 85 L45 60 L25 70 L35 50 L15 45 L35 40 L25 20 L45 30 Z" fill="currentColor"/>
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" className="text-accent/50">
              <path d="M12 3 C12.3 9 9 12.3 3 12 C9 12.3 12.3 15 12 21 C12 15 15 12.3 21 12 C15 12 12 9 12 3Z" fill="currentColor" opacity="0.7"/>
            </svg>
          )}
        </div>
      );

  // 没有任何文字段(比如只发图)也要渲染一行：头像/图片/时间戳照常显示，只是不出气泡。
  const rows = segments.length ? segments : [''];

  // 落地消息真·打字机（一四一批·用户0715二报"还是一次性全出来"）：GPT走codex CLI是憋到最后一次性吐全文，
  // 流式层的打字机接不到字——所以"没看着流完"的消息(freshPush标记)落地后在这里逐字放出、顺带逐泡出现。
  // useState 惰性初始化=每条消息只在首次挂载时消费标记，切页/重开永不重播（一三八批"播完即焚"原则不变）。
  const totalChars = useMemo(() => useAdvancedContent ? 0 : rows.reduce((a, s) => a + s.length, 0), [rows, useAdvancedContent]);
  // 一四二批：consumeFreshPush 返回起始字符位——流式层已看过的部分不重放，从断点接着打（全通道保底）。
  const [freshOffset] = useState<number | null>(
    () => !isUser && !message.isStreaming && totalChars > 0 && Date.now() - message.timestamp < 60000
      ? consumeFreshPush(message.id)
      : null,
  );
  const fresh = freshOffset !== null;
  const [revealed, setRevealed] = useState(() => (fresh ? Math.min(freshOffset, totalChars) : Number.MAX_SAFE_INTEGER));
  useEffect(() => {
    if (!fresh || revealed >= totalChars) return;
    // 阅读节奏≈45字/秒；剩余越长越快，剩余部分封顶约8秒打完。50ms一拍只重渲这一条消息。
    const cps = Math.max(45, (totalChars - revealed) / 8);
    const t = setInterval(() => {
      setRevealed((r) => {
        const n = r + cps * 0.05;
        if (n >= totalChars) { clearInterval(t); return Number.MAX_SAFE_INTEGER; }
        return n;
      });
    }, 50);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh]);
  // 每个小气泡在整条消息里的起始字符位（打字机推进到哪、哪个泡才出现/长大）
  const rowStarts = useMemo(() => {
    const d: number[] = []; let acc = 0;
    for (const s of rows) { d.push(acc); acc += s.length; }
    return d;
  }, [rows]);
  // 历史消息不挂淡入动画（一三八批·治"切页时全历史一起播动画，聊多了卡"）：
  // 只有正在流式或带一次性 freshPush 标记的消息才淡入。不能再按“60秒内”判断，
  // 否则刚聊完切页再回来会从 opacity:0 重播，气泡先闪透明再恢复磨砂。
  // iOS Safari 会把带 transform/will-change 的祖先单独合成，子气泡的 backdrop-filter
  // 会因此失去可采样的背景。新消息仍淡入，但绝不能复用通用的位移动画。
  const rowAnim = message.isStreaming || fresh ? 'chat-message-fade-in' : '';

  // 出发类小注在TA还没回来时带"进行中"呼吸点（像正在输入；CSS 有限次数动画≈10分钟后自己停，零轮询）。
  const actionInProgress = !!actionLine
    && /(回来会跟你说|出门转转去了|去工作台写稿了|正在画)/.test(actionLine)
    && Date.now() - message.timestamp < 20 * 60 * 1000;
  const softRecoveryCaption = isRecoveryCaption || isReplyRecoveryNotice(actionLine);
  // 手账小注：居中细线一行（长按仍可删这条）。整条消息只是动作时，只渲染小注不出头像/气泡/时间。
  const captionEl = actionLine ? (
    <div
      className="flex items-center justify-center gap-2.5 py-1 animate-fade-in select-none"
      onPointerDown={(e) => startLp(e, actionLine)}
      onPointerUp={clearLp}
      onPointerLeave={clearLp}
      onPointerMove={moveLp}
      onContextMenu={(e) => { if (onLongPress) { e.preventDefault(); onLongPress(actionLine); } }}
    >
      <span className={`h-px w-8 ${softRecoveryCaption ? 'bg-brown-light/12' : 'bg-brown-light/20'}`} aria-hidden="true" />
      <span
        className={`text-[10.5px] font-serif italic tracking-wide ${softRecoveryCaption ? 'text-brown-light/38' : 'text-brown-light/55'} max-w-[70%] text-center leading-relaxed ${silentDetails.length ? 'cursor-pointer active:text-brown-light/85' : ''}`}
        role={softRecoveryCaption ? 'status' : undefined}
        aria-live={softRecoveryCaption ? 'polite' : undefined}
        onClick={() => { if (silentDetails.length) setDetailsOpen((v) => !v); }}
      >
        {softRecoveryCaption ? (
          <>
            <span className="sr-only">{actionLine}</span>
            {/* 一〇一七批·B4：‹ › 与「正在恢复连接」同一画法（.pgy-wave-brackets 伪元素），两处系统提示一副面孔。 */}
            <span className="status-wave pgy-wave-brackets" aria-hidden="true">
              {Array.from(actionLine).map((char, index) => (
                <span key={`${index}-${char}`} style={{ animationDelay: `${(index % 12) * 70}ms` }}>{char}</span>
              ))}
            </span>
          </>
        ) : actionLine}
        {actionInProgress && (
          <span className="inline-flex gap-[3px] ml-1.5 align-middle" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <span key={i} className="w-[3px] h-[3px] rounded-full bg-brown-light/60" style={{ animation: `actdot 1.4s ease-in-out ${i * 0.22}s 430 both` }} />
            ))}
          </span>
        )}
        <span className="not-italic font-mono text-[7.5px] tracking-[0.18em] text-brown-light/30 ml-1.5">
          {new Date(message.timestamp).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit' })}
        </span>
      </span>
      <span className={`h-px w-8 ${softRecoveryCaption ? 'bg-brown-light/12' : 'bg-brown-light/20'}`} aria-hidden="true" />
    </div>
  ) : null;
  // 点开小注 → 无声动作的完整内容卡（带线条边框半透明模糊卡，与全站弹窗语言一致；再点小注收起）。
  const detailsEl = detailsOpen && silentDetails.length ? (
    <div className="flex justify-center py-1 animate-fade-in select-none" onClick={() => setDetailsOpen(false)}>
      <div className="max-w-[82%] rounded-xl border border-brown-light/25 bg-white/60 dark:bg-[#1c1a17]/60 backdrop-blur-sm px-3.5 py-2.5">
        {silentDetails.map((d, i) => (
          <div key={i} className="py-0.5 text-[11.5px] font-serif leading-relaxed text-brown dark:text-[#e4ddd4] opacity-80">{d}</div>
        ))}
      </div>
    </div>
  ) : null;
  if (actionLine && !segments.length && !messageImages.length) {
    return <div className="min-w-0 max-w-full">{captionEl}{detailsEl}</div>;
  }

  return (
    <div className="w-full min-w-0 max-w-full">
      {captionEl}
      {actionLine ? detailsEl : null}
      {rows.map((segFull, rowIdx) => {
        const first = rowIdx === 0;
        const last = rowIdx === rows.length - 1;
        // 打字机裁剪（一四一批）：打到哪个泡哪个泡才出现，泡内文字随打字机长出来。播完=Number.MAX_SAFE_INTEGER=全显。
        const visChars = revealed - rowStarts[rowIdx];
        if (visChars <= 0 && !first) return null; // 还没打到的泡先不渲染（首泡保留=头像/thinking/图片在位）
        const seg = visChars >= segFull.length ? segFull : segFull.slice(0, Math.max(0, Math.floor(visChars)));
        const stickerParts = splitStickerContent(seg);
        const stickerOnly = stickerParts.some((p) => p.type === 'sticker') && stickerParts.every((p) => p.type === 'sticker' || !p.text.trim());
        return (
          // 同一条消息拆出的连续气泡：行间距 mt-2.5(10px)，明显分开、不挤在一起，但仍小于不同消息间的 space-y-5——像连发。
          // key 用序号：流式期已固化段落的序号稳定，DOM 不重建、淡入动画不重放；新段追加时才淡入。
          // 头像只在第一个小气泡渲染一次(微信同款)，其余气泡用等宽占位对齐——省掉 N-1 个 RoleAvatar，长历史不再卡。
          <div
            key={rowIdx}
            className={`flex w-full min-w-0 max-w-full gap-2.5 ${gameCardMode ? 'game-card-row !gap-0' : ''} ${rowAnim} ${isUser ? 'flex-row-reverse' : ''} ${first ? '' : 'mt-2.5'}`}
          >
      {!gameCardMode && (first ? avatarEl : <div className="shrink-0" style={{ width: avatarSize, alignSelf: 'flex-start' }} aria-hidden="true" />)}

      <div className={gameCardMode
        ? 'game-card-column min-w-0 w-full max-w-none flex flex-col items-stretch'
        : `min-w-0 max-w-[78%] flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
        {/* 引用是消息内的独立信息层：来源、摘录、新正文各自清楚，旧版「> 引用：」也会自动升级显示。 */}
        {first && quotedMessage && (
          <div
            className={`chat-quote-card relative ${gameCardMode ? 'w-full' : 'w-[min(64vw,280px)]'} max-w-full mb-1.5 overflow-hidden rounded-2xl rounded-tr-md border border-accent/15 shadow-[0_5px_18px_rgba(69,53,35,0.06)] select-none`}
            onPointerDown={(e) => startLp(e, quotedMessage.quote)}
            onPointerUp={clearLp}
            onPointerLeave={clearLp}
            onPointerMove={moveLp}
            onContextMenu={(e) => { if (onLongPress) { e.preventDefault(); onLongPress(quotedMessage.quote); } }}
          >
            <span className="absolute inset-y-0 left-0 w-[3px] bg-accent/55" aria-hidden="true" />
            <div className="pl-3.5 pr-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[9px] font-medium tracking-wide text-accent/75">
                <Quote size={10} aria-hidden="true" />
                <span>{quotedMessage.author ? `引用 · ${quotedMessage.author}` : '引用的消息'}</span>
              </div>
              <div className="mt-1 text-[10.5px] leading-relaxed text-brown-light/60 dark:text-[#c8beb2]/68 line-clamp-3 break-words">
                {quotedMessage.quote}
              </div>
            </div>
          </div>
        )}

        {/* 心声和thinking各自独立；旧消息已经保存的心声不随当前开关关闭而消失。 */}
        {/* 第六四〇批：磨砂胶囊/羽毛图标/无短横线三个用户定稿不变，只把比例改成看得清的「封着的小纸条」——
            标签6.5px→9px、图标圆徽14px→18px、胶囊内加第一句预览（截断），点开的卡与AI气泡同几何(rounded-2xl+左上小角)、
            正文10.5px/1.65→11.5px/1.8并加玫瑰左轨，读起来像一段内心独白而不是挤在缝里的备注。 */}
        {first && displayInnerVoice && !innerVoiceExpanded && (
          <button
            onClick={() => setInnerVoiceExpanded(true)}
            className="inner-voice-glass group flex w-fit max-w-[min(70vw,300px)] items-center gap-1.5 rounded-full pl-1 pr-2 py-[3px] mb-1.5 text-left animate-fade-in"
            aria-expanded={false}
            aria-label="展开心声"
          >
            <span className="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full bg-lavender/[0.09] text-sky/85 ring-1 ring-lavender/15" aria-hidden="true">
              <Feather size={10} strokeWidth={2.1} />
            </span>
            <span className="shrink-0 text-[9px] font-medium tracking-[0.22em] text-rose-warm/70">心声</span>
            <span className="min-w-0 flex-1 truncate font-serif text-[9.5px] italic text-brown-light/45">{displayInnerVoice.split('\n')[0]}</span>
            <ChevronRight size={9} className="shrink-0 text-rose-warm/30 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </button>
        )}
        {first && displayInnerVoice && innerVoiceExpanded && (
          <div className="inner-voice-glass w-full rounded-2xl rounded-tl-md px-3.5 pt-2.5 pb-3 mb-1.5 animate-fade-in">
            <button
              onClick={() => setInnerVoiceExpanded(false)}
              className="flex w-full items-center gap-1.5 text-[9px] font-medium tracking-[0.22em] text-rose-warm/70"
              aria-expanded={true}
              aria-label="收起心声"
            >
              <span className="grid h-[18px] w-[18px] place-items-center rounded-full bg-lavender/[0.09] text-sky/85 ring-1 ring-lavender/15" aria-hidden="true">
                <Feather size={10} strokeWidth={2.1} />
              </span>
              心声
              <ChevronUp size={11} className="ml-auto text-brown-light/35" aria-hidden="true" />
            </button>
            <div className="mt-2 border-l-2 border-rose-warm/20 pl-2.5 max-h-44 overflow-y-auto overscroll-contain whitespace-pre-wrap font-serif text-[11.5px] italic leading-[1.8] text-brown-light/75">
              {displayInnerVoice}
            </div>
          </div>
        )}
        {/* thinking 磨砂玻璃折叠卡：只承接提供方真实可见事件，不让正文假写一段心理活动。 */}
        {/* 收起态：极淡的小字，无边框无底——不仔细看不显眼(用户要求调淡) */}
        {first && showThinking && displayThinking && !thinkingExpanded && (
          <button
            onClick={() => setThinkingExpanded(true)}
            className="flex items-center gap-0.5 px-1 py-0.5 mb-1 text-[9px] font-mono tracking-[0.2em] text-brown-light/25 hover:text-brown-light/60 transition-colors"
          >
            <Sparkles size={8} className="opacity-50" />
            thinking
            <ChevronRight size={8} />
          </button>
        )}
        {first && showThinking && displayThinking && thinkingExpanded && (
          <div className="thinking-glass w-full rounded-xl px-3.5 pt-2.5 pb-1 mb-1.5 animate-fade-in">
            <div className="flex items-center gap-1.5 text-[9px] font-mono tracking-[0.28em] text-brown-light/50 mb-1">
              <Sparkles size={9} className="text-lavender/80" /> thinking
              <ThinkingTranslationButton roleId={message.aiId || role?.id || 'companion'} messageId={message.id} roomId={message.roomId}
                text={displayThinking} onText={value => setThinkingTranslation(value === null ? null : { source: displayThinking, text: value })} />
            </div>
            <div className="text-[11.5px] font-serif italic text-brown-light/75 leading-relaxed max-h-40 overflow-y-auto whitespace-pre-wrap">
              {thinkingTranslation?.source === displayThinking ? thinkingTranslation.text : displayThinking}
            </div>
            <div className="flex justify-end">
              <button
                onClick={() => setThinkingExpanded(false)}
                className="flex items-center gap-0.5 px-1 py-1 text-[9px] tracking-wider text-brown-light/45 hover:text-brown-light transition-colors"
              >
                <ChevronUp size={10} /> 收起
              </button>
            </div>
          </div>
        )}

        {/* Images — 消息级，只挂在第一个气泡行 */}
        {first && messageImages.length > 0 && (
          <div className={`flex flex-wrap gap-1.5 mb-1 ${isUser ? 'justify-end' : 'justify-start'}`}>
            {messageImages.map((src, i) => (
              <img
                key={i}
                src={src}
                alt={inlineImageAlt(src)}
                loading="lazy"
                decoding="async"
                onClick={() => setLightboxIdx(i)}
                className="max-w-[200px] max-h-[200px] rounded-xl object-cover shadow-sm border border-accent/10 cursor-zoom-in"
              />
            ))}
          </div>
        )}
        {first && lightboxIdx !== null && (
          <Suspense fallback={null}>
            <ImageLightbox images={messageImages} initialIndex={lightboxIdx} onClose={() => setLightboxIdx(null)} />
          </Suspense>
        )}

        {/* 角色自己写出的动作描写属于角色消息：保留原括号、原文字，并使用与台词相同的角色气泡。
            只有上方 actionLine 白名单命中的系统动作回执，以及 ChatWindow 的系统通知，才使用气泡外样式。 */}
        {voiceRowIndexes.has(rowIdx) && roleTtsMode !== 'off' ? (
          <RoleVoiceMessageBubble
            playbackId={`${message.id}:voice:${rowIdx}`}
            text={segFull}
            roleId={role?.id || message.aiId}
            onLongPress={onLongPress}
          />
        ) : userVoice ? (
          <UserVoiceMessageBubble line={bodyText.trim()} voice={userVoice} onLongPress={onLongPress} />
        ) : stickerOnly ? (
          <div data-sticker-message className={`flex max-w-full min-w-0 flex-wrap gap-x-2 [&>img]:mx-0 ${isUser ? 'justify-end' : 'justify-start'}`} onPointerDown={(e) => startLp(e, segFull)} onPointerUp={clearLp} onPointerLeave={clearLp} onPointerMove={moveLp}
            onContextMenu={(e) => { if (onLongPress) { e.preventDefault(); onLongPress(segFull); } }}>
            <StickerContent text={seg} />
          </div>
        ) : seg ? (
          <div
            onPointerDown={(e) => startLp(e, segFull)}
            onPointerUp={clearLp}
            onPointerLeave={clearLp}
            onPointerMove={moveLp}
            onContextMenu={(e) => { if (onLongPress) { e.preventDefault(); onLongPress(segFull); } }}
            // 一四六批：TA说了话+末尾带动作回执（"（留了句碎碎念「…」）"整段成一个小泡）时，点那个回执泡也能展开完整内容。
            onClick={() => {
              if (silentDetails.length && /^（[^（）]{2,120}）$/.test(seg.trim()) && isCaptionInner(seg.trim().slice(1, -1))) setDetailsOpen((v) => !v);
            }}
            className={`${gameCardMode
              ? 'game-card-passage relative w-full max-w-full min-w-0 px-1.5 py-1.5 leading-[1.95] whitespace-pre-wrap [overflow-wrap:anywhere] [overflow-anchor:none] font-warm font-light text-brown dark:text-[#edf1f7] select-none'
              : `max-w-full min-w-0 rounded-2xl px-4 py-2.5 leading-[1.85] whitespace-pre-wrap [overflow-wrap:anywhere] font-warm font-light select-none ${
                  isUser
                    ? 'bubble-user bg-[#f2e4b0]/65 dark:bg-[#3a3520]/55 border border-[#dbc888]/50 dark:border-[#5a5030]/30 text-brown dark:text-[#e4ddd4] rounded-tr-sm'
                    : 'bubble-ai bg-white/95 dark:bg-[#1c1a17]/80 shadow-sm border border-[#e8e2d8]/60 dark:border-accent/8 text-brown dark:text-[#e4ddd4] rounded-tl-sm'
                } ${frostBubble ? 'bubble-frost' : ''}`}`}
            style={{
              fontSize: `${gameCardMode ? gameCardFontSize : chatFontSize}px`,
              ...(gameCardMode ? {
                color: gameCardTextColor,
                backgroundColor: 'transparent',
              } : {}),
              ...(!gameCardMode && isUser && effBubble?.userBg ? { backgroundColor: effBubble.userBg } : {}),
              ...(!gameCardMode && isUser && effBubble?.userText ? { color: effBubble.userText } : {}),
              ...(!gameCardMode && isUser && effBubble?.userBorder ? { borderColor: effBubble.userBorder } : {}),
              ...(!gameCardMode && !isUser && effBubble?.assistantBg ? { backgroundColor: effBubble.assistantBg } : {}),
              ...(!gameCardMode && !isUser && effBubble?.assistantText ? { color: effBubble.assistantText } : {}),
              ...(!gameCardMode && !isUser && effBubble?.assistantBorder ? { borderColor: effBubble.assistantBorder } : {}),
              // 磨砂玻璃：滑杆<100%时按透明度合成底色（自定义色/默认色都吃），必须放在上面自定义色之后才能赢
              ...(!gameCardMode && frostBubble ? { backgroundColor: isUser
                ? frostBg(effBubble?.userBg, isDark ? '#3a3520' : '#f2e4b0')
                : frostBg(effBubble?.assistantBg, isDark ? '#1c1a17' : '#ffffff') } : {}),
              ...(!gameCardMode && isUser && activeTavernTheme?.userBubble?.background ? { backgroundColor: activeTavernTheme.userBubble.background } : {}),
              ...(!gameCardMode && isUser && activeTavernTheme?.userBubble?.text ? { color: activeTavernTheme.userBubble.text } : {}),
              ...(!gameCardMode && !isUser && activeTavernTheme?.characterBubble?.background ? { backgroundColor: activeTavernTheme.characterBubble.background } : {}),
              ...(!gameCardMode && !isUser && activeTavernTheme?.characterBubble?.text ? { color: activeTavernTheme.characterBubble.text } : {}),
              ...(!gameCardMode && activeTavernTheme?.[isUser ? 'userBubble' : 'characterBubble']?.radius != null ? { borderRadius: `${activeTavernTheme[isUser ? 'userBubble' : 'characterBubble']!.radius}px` } : {}),
              ...(!gameCardMode && activeTavernTheme?.[isUser ? 'userBubble' : 'characterBubble']?.blur != null ? { backdropFilter: `blur(${activeTavernTheme[isUser ? 'userBubble' : 'characterBubble']!.blur}px)`, WebkitBackdropFilter: `blur(${activeTavernTheme[isUser ? 'userBubble' : 'characterBubble']!.blur}px)` } : {}),
              ...(!gameCardMode && activeTavernTheme?.[isUser ? 'userBubble' : 'characterBubble']?.fontSize != null ? { fontSize: `${activeTavernTheme[isUser ? 'userBubble' : 'characterBubble']!.fontSize}px` } : {}),
              ...(!gameCardMode && activeTavernTheme?.[isUser ? 'userBubble' : 'characterBubble']?.fontWeight != null ? { fontWeight: activeTavernTheme[isUser ? 'userBubble' : 'characterBubble']!.fontWeight } : {}),
            }}
          >
            {gameCardMode && first && (
              <div className={`mb-2.5 flex items-center gap-2 ${isUser ? 'flex-row-reverse text-right' : ''}`}>
                <button
                  type="button"
                  onClick={() => { if (!isUser) onAvatarClick?.(); }}
                  className={`shrink-0 rounded-full ${!isUser && onAvatarClick ? 'active:scale-95 transition-transform' : 'pointer-events-none'}`}
                  aria-label={isUser ? undefined : `查看${role?.name || '角色'}资料`}
                  tabIndex={isUser ? -1 : undefined}
                >
                  <RoleAvatar
                    name={isUser ? (userProfile.name || '我') : (role?.name || '角色')}
                    color={isUser ? undefined : role?.color}
                    avatar={isUser ? userAvatar : role?.avatar}
                    size={22}
                  />
                </button>
                <span className="min-w-0 truncate text-[10px] font-medium tracking-[0.14em]" style={{ color: gameCardAccent }}>
                  {isUser ? (userProfile.name || '我') : (role?.name || '角色')}
                </span>
                <span className={`game-card-speaker-line flex min-w-12 flex-1 items-center gap-2 ${isUser ? 'flex-row-reverse' : ''}`} aria-hidden="true">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rotate-45 rounded-[2px]"
                    style={{
                      backgroundColor: hexToRgba(gameCardAccent, isDark ? 0.5 : 0.42),
                      boxShadow: `0 0 0 3px ${hexToRgba(gameCardAccent, isDark ? 0.06 : 0.045)}`,
                    }}
                  />
                  <span
                    className="h-px flex-1 rounded-full"
                    style={{
                      background: `linear-gradient(${isUser ? '270deg' : '90deg'}, ${hexToRgba(gameCardAccent, isDark ? 0.34 : 0.27)} 0%, ${hexToRgba(gameCardAccent, isDark ? 0.1 : 0.08)} 58%, transparent 100%)`,
                    }}
                  />
                </span>
              </div>
            )}
            <div className={gameCardMode ? 'game-card-copy px-0.5' : undefined}>
              {useAdvancedContent ? (
                <Suspense fallback={<span className="whitespace-pre-wrap"><StickerContent text={seg} /></span>}>
                  <AdvancedMessageContent text={seg} messageId={message.id} roleId={role?.id} roleName={role?.name} gameCardMode={gameCardMode} contentWidth={gameCardContentWidth} textColor={gameCardMode ? gameCardTextColor : undefined} actionColor={actionTextColor} quoteColor={quoteTextColor} roomId={message.roomId} isStreaming={message.isStreaming} htmlRenderingEnabled={advancedRenderEnabled} allowRoleBridge={!isUser && gameCardMode} tavernSwipe={greetingSwipeBridge} onTavernSwipe={applyGreetingIndex} />
                </Suspense>
              ) : <StickerContent text={seg} renderText={(text) => <ChatMarkdownText text={text} actionColor={actionTextColor} quoteColor={quoteTextColor} />} />}
            </div>
          </div>
        ) : null}

        {/* Timestamp — 轻量编辑感：更小、更疏的字距；角色回复旁附低调但细看可读的 token 小字。
            消息级小字只出现在最后一个气泡下面，不逐段重复。 */}
        {last && (
        <span className="flex items-center gap-1.5 mt-1 px-1">
          <span className="text-[8px] text-brown-light/35 font-mono tracking-[0.2em]">
            {new Date(message.timestamp).toLocaleTimeString('zh-CN', {
              timeZone: 'Asia/Shanghai',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
          {/* 一〇一七·B10：本条用量小字。一〇二六·用户要求：只显示一个数「本条 N token」(本轮输入合计+输出)，
              拆分明细只在悬停 title；没有上游真实用量(历史/恢复/导入/上游没报)就什么都不显示，绝不显示 0/估算。
              与时间戳同一排、同字号、刻意极淡（1017 用户：不特意看就看不见）。
              一〇二七·用户要求：改「共 N · 本条新写 M」，字号更小、透明度更低、更不显眼。
              一一〇七·用户复评：只调颜色透明度，小字由10%略提到25%，闲置朗读图标也用25%，扫看低调、细看可读。 */}
          {tokenLabel && (
            <span className="text-[6px] font-mono tracking-wide text-brown-light/25 leading-none select-none whitespace-nowrap" title={tokenLabel.title} aria-label={tokenLabel.title}>
              {tokenLabel.text}
            </span>
          )}
          {/* 开场白滑页（酒馆 alternate_greetings）：导入卡的备选开场白在时间戳旁 ◀/▶ 轮切。
              多于一条才出现；正文被手改过（序号-1）就自动收起，不干涉普通角色的消息。 */}
          {!isUser && greetingIndex >= 0 && greetingVariants.length > 1 && (
            <span className="flex items-center gap-0.5 select-none" role="group" aria-label="切换开场白">
              <button
                type="button"
                className="p-0.5 -m-0.5 text-brown-light/30 transition-colors hover:text-accent"
                aria-label="上一条开场白"
                title="上一条开场白"
                onClick={() => switchGreeting(-1)}
              >
                <ChevronLeft size={10} />
              </button>
              <span className="text-[8px] font-mono tracking-wide text-brown-light/30 whitespace-nowrap">开场白 {greetingIndex + 1}/{greetingVariants.length}</span>
              <button
                type="button"
                className="p-0.5 -m-0.5 text-brown-light/30 transition-colors hover:text-accent"
                aria-label="下一条开场白"
                title="下一条开场白"
                onClick={() => switchGreeting(1)}
              >
                <ChevronRight size={10} />
              </button>
            </span>
          )}
          {/* TTS 小喇叭：点了才合成（省钱）；同条消息重听走内存缓存不重新扣费；再点=停 */}
          {!isUser && ttsEnabled && manualSpokenSegments.length > 0 && (
            <button
              onClick={async () => {
                setTtsErr('');
                const r = await ttsSpeak(message.id, manualSpokenSegments.join('。'), role?.id || message.aiId);
                if (!r.ok && r.msg) setTtsErr(r.msg);
              }}
              className={`p-0.5 -m-0.5 transition-colors ${ttsState === 'idle' ? 'text-brown-light/25 hover:text-accent' : 'text-accent'}`}
              title={ttsState === 'playing' ? '停止' : '听TA念这条'}
            >
              {ttsState === 'loading' ? <Loader2 size={10} className="animate-spin" /> : ttsState === 'playing' ? <Square size={9} /> : <Volume2 size={10} />}
            </button>
          )}
          {ttsErr && <span className="text-[8px] text-rose-warm/80">{ttsErr}</span>}
        </span>
        )}
      </div>
          </div>
        );
      })}
      {previewUrls.length > 0 && (
        <Suspense fallback={null}>
          <LinkPreviewCards urls={previewUrls} isUser={isUser} avatarSize={avatarSize} />
        </Suspense>
      )}
      {!isUser && attributionWarning && !gameCardMode && (
        <div
          role="note"
          data-bubble-note="attribution" className="chat-system-notice mt-1.5 flex max-w-[78%] items-start gap-1.5 px-2.5 py-1.5 text-[10px] leading-relaxed"
          style={{ marginLeft: avatarSize + 10 }}
        >
          <AlertTriangle size={10} className="mt-0.5 shrink-0 text-amber-700/70 dark:text-amber-200/70" aria-hidden="true" />
          <span>{attributionWarning}</span>
        </div>
      )}
      {!isUser && innerVoiceWarning && !displayInnerVoice && (
        <div
          role="status"
          data-bubble-note="inner-voice" className="chat-system-notice mt-1.5 flex max-w-[78%] items-start gap-1.5 px-2.5 py-1.5 text-[10px] leading-relaxed"
          style={{ marginLeft: avatarSize + 10 }}
        >
          <Feather size={11} strokeWidth={1.9} data-notice-icon="voice" className="mt-0.5 shrink-0 text-lavender" />
          <span>{innerVoiceWarning}</span>
        </div>
      )}
      {!actionLine ? detailsEl : null}
    </div>
  );
}, (prev, next) =>
  // 自定义比较：忽略每次渲染都会新建的 role 对象/回调闭包，只比真正影响显示的东西——
  // 否则父组件(ChatWindow)每次重渲(尤其流式期间)都会让整列气泡跟着全量重渲，thinking 逐字流式就会卡整个前端。
  prev.message === next.message
  && prev.showThinking === next.showThinking
  // 追加/删除消息会改变历史深度和最新回复，旧状态栏必须随之释放。
  && prev.messageDepth === next.messageDepth
  && prev.isLatestAssistant === next.isLatestAssistant
  // FE-2b：非游戏气泡的 depth 不再随新消息位移，换气泡模式/换角色不能再靠那次顺带刷新，要自己比。
  && prev.role?.bubbleMode === next.role?.bubbleMode
  && prev.role?.id === next.role?.id
  && prev.role?.name === next.role?.name
  && prev.role?.color === next.role?.color
  && prev.role?.avatar === next.role?.avatar
  && prev.role?.innerVoiceEnabled === next.role?.innerVoiceEnabled
  && prev.role?.tavernTheme === next.role?.tavernTheme
  && prev.attributionWarning === next.attributionWarning
  && prev.innerVoiceWarning === next.innerVoiceWarning
);

// One malformed historical message must not replace the whole chat with an error page.
export const MessageBubble = memo(function MessageBubble(props: ComponentProps<typeof MessageBubbleContent>) {
  return <MessageRenderBoundary message={props.message} onLongPress={props.onLongPress}>
    <MessageBubbleContent {...props} />
  </MessageRenderBoundary>;
});
