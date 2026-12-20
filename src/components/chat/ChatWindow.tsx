import { ClaudeQuotaMeasurementCard } from './ClaudeQuotaMeasurementCard';
import { QuotaSettingCard, QuotaNumberField } from './QuotaSettingCard';
import { ManualCompactConfirmDialog } from './ManualCompactConfirmDialog';
import { MemoryContinuitySettings1107 } from '../MemoryContinuitySettings1107';
import { InitialBaseSettings1113 } from './InitialBaseSettings1113';
import { VoiceCallBoundary } from './VoiceCallBoundary';
import { CompactRecoveryStatus } from './CompactRecoveryStatus';
import { HoldTerminalCard } from './HoldTerminalCard';
import { HOLD_TERMINAL_ACTION_EVENT, type HoldTerminalActionDetail } from '../../utils/holdTerminal';
import { Fragment, useEffect, useLayoutEffect, useRef, useState, useCallback, useMemo, memo, Suspense, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { lazySafe } from '../../utils/lazySafe';
import { isReplyRecoveryNotice } from '../../utils/replyRecoveryNotice.ts';
import { PRIVATE_ASIDE_MAX_PER_DAY, clampPrivateAsidePerDay, privateAsideRemainingToday, privateAsideSettings } from '../../utils/privateAside.ts';
import { useAutomaticRotationDisplayRevision, useAutomaticRotationHiddenIds } from '../../utils/useAutomaticRotationDisplay.ts';

// 二二〇〇批·时刻卡片：点了「存成卡片」才拉画卡分包，聊天主包零增重（与 ImageLightbox 同款待遇）。
const MomentCardModal = lazySafe(() => import('./MomentCardModal'), (m) => m.MomentCardModal, 'MomentCardModal');
// 1106·实时语音通话壳：点「+」→「语音通话」才拉分包，首屏零增重；每一轮仍是一条经 handleSend 的普通消息。
const VoiceCallOverlay = lazySafe(() => import('./VoiceCallOverlay'), (m) => m.VoiceCallOverlay, 'VoiceCallOverlay');
import { answerIncomingRoleCall, declineIncomingRoleCall, pollRingingRoleCall, useIncomingRoleCall } from '../../utils/voiceCall/incomingRoleCall';
import { ensureCallAudioContext, unlockCallPlayer } from '../../utils/voiceCall/callAudio';

// 二三四批·用户0719点名：空发送键的静默续写以前发字面「继续」——TA会当成用户说了句"继续"来回应。
// 改成系统口吻的事实说明（这条气泡对用户隐藏、只有TA看见；留在历史里TA以后翻到也读得通）。
const CONTINUE_NUDGE = '（这不是ta发来的新消息——你上一条回复好像中途断了或没送出来，系统请你接着把想说的说完；要是你其实已经说完了，就自然接着聊。）';
// 二五一批·空发送分场景（用户0719"再按发送他没看到我发的那句"）：上面那句是"TA回了一半断了"的措辞——
// 可"我发了消息TA压根没回"时它反而把TA的注意力从没回的那条消息上引开(TA以为要续更早的话)。
// 这种场景用下面这句，明确指回ta还没回复的最后那条。
const PENDING_REPLY_NUDGE = '（这不是ta发来的新消息——ta上面最后发的那条消息你还没有回复，可能刚才没送到你这里。请现在看一眼ta最后说的话，自然地回复ta那条消息。）';
// 最新消息是用户刚刚看到、最不能接受“只透明不磨砂”的区域。这个小窗口由 React 直接标记，
// 不把首帧质量交给 DOM 兄弟计数或 iOS 的 IntersectionObserver 回调时序。
const PINNED_BUBBLE_FROST_ROWS = 24;
// 默认只挂载最近 15 条；更早记录仍由用户点按历史入口展开。
const INITIAL_CHAT_RENDER_LIMIT = 15;

// formatWindowBurdenWan 与窗口包袱格的"整理后"裁决已移到 utils/windowBurdenDisplay，
// 供单元测试直接断言；此处 import 保留原渲染点。

// 〇九一一批·同步探测：聚焦锁几何时图片原始尺寸可能还没异步读回，但壁纸此刻已经
// 画在屏上，图片必然已进解码缓存——new Image() 指向同一壁纸 URL 时 complete 会立即
// 为真，直接读出自然宽高。失败（未缓存/异常链路）返回 null，调用方保留异步 onload
// 读回路径，本会话暂时维持 cover 锁。
function probeThemeImageDimensionsSync(source: string): ThemeImageDimensions | null {
  if (!source || typeof Image === 'undefined') return null;
  const probe = new Image();
  probe.src = source;
  if (!probe.complete || probe.naturalWidth <= 0 || probe.naturalHeight <= 0) return null;
  return { width: probe.naturalWidth, height: probe.naturalHeight };
}

/* Composer 为躲开 iOS 裁切已常驻 portal 到 body；所有聊天全屏弹层也必须进入同一个
   根堆叠空间，否则 app-shell/chat-stage 的 isolate 会把再高的 z-index 关在输入框下面。 */
function ChatOverlayPortal({ children }: { children: ReactNode }) {
  if (typeof document === 'undefined') return null;
  return createPortal(children, document.body);
}

function isSystemNoticeMessage(message: Message): boolean {
  // Reply-recovery lines are intentionally rendered by MessageBubble as a
  // quiet, animated status caption. Keeping them in the generic system
  // notice branch would turn them back into a prominent warning row.
  return !isReplyRecoveryNotice(message.content)
    && (!!message.isSystem || (message.role === 'assistant' && message.content.trimStart().startsWith('⚠️')));
}

function ChatSystemNotice({ message }: { message: Message }) {
  return (
    <div className="chat-system-notice mx-auto flex w-full max-w-2xl items-start gap-2 px-3.5 py-2.5 text-[11px] leading-relaxed" role="note">
      <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-700/70 dark:text-amber-200/70" aria-hidden="true" />
      <span className="min-w-0 break-words">{message.content.replace(/^⚠️\s*/, '')}</span>
    </div>
  );
}
import { bjShift, bjDayKey } from '../../utils/bjTime.ts';
import { useChatStore, streamKey, retrieveDayThread, revealedLens, conversationKeyFor, hasQueuedOutbox, resetCliRounds, isCliChatRole, invalidatePreferenceTail, recentHistoryPolicyForChannel } from '../../stores/chatStore';
import { ChatSearchModal } from './ChatSearchModal';
import { useAppStore, effSlotImg } from '../../stores/appStore';
import { MessageBubble } from './MessageBubble';
import { RoleAvatar } from '../RoleAvatar';
import { MessageInput } from './MessageInput';
import { TopToast } from '../TopToast';
import { GameDanmakuOverlay } from './GameDanmakuOverlay';
import { LATE_CLOSE_RESTORE_DELAY_MS, escapeStuckKeyboardViewport, forceVisualViewportReclamp, isPanHostScrollTarget, isTrustedOpenKeyboardGeometry, isVisualOnlyViewportResidual, measureKeyboardViewportPan, resolveKeyboardCanvasHeight, resolveKeyboardViewport, resolveKeyboardWallpaperPan, resolvePhysiologicalKeyboardInset, resolveShrunkKeyboardWorld, resolveStuckKeyboardGeometryAction, resolveVisibleComposerInset, restoreOuterViewportPan, retainKeyboardViewportBaseline, shouldAllowOuterRestoreNow, shouldBlurAssistCloseRestore, shouldCommitKeyboardInset, shouldFireLateCloseRestore, shouldRestoreOuterViewportPan } from '../../utils/keyboardViewport';
import { readPersistedDrafts } from '../../utils/chatDraftPersistence';
import { recordKbBoxEvent } from '../../utils/keyboardBlackBox';
import { noteKbComposerFocusForTimeline } from '../../utils/keyboardBlackBox';
import { OverlayCloseButton } from '../OverlayCloseButton';
import { PetChatCompanion } from './PetChatCompanion';
import {
  activeClaudeRotationProfileName,
  createMinimalRotationProfile,
  editClaudeRotationProfile,
  resolveClaudeRotationProfile,
  resolveMinimalProfileSwitches,
  type ClaudeRotationProfileName,
} from '../../utils/claudeRotationProfiles';
import { AMBIENT_MEMORY_LINES_MAX, LIGHT_DEFAULT_AMBIENT_MEMORY_LINES } from '../../utils/claudeRotationDefaults';
import { useQuotaBadge } from './useQuotaBadge';
import { QuotaBusyDot } from '../QuotaBusyDot';
import { windowBurdenCellView } from '../../utils/windowBurdenDisplay';
import { QuotaBurnPanel } from '../QuotaBurnPanel';
import { RecentReplyCompositionReport } from './RecentReplyCompositionReport';
import { labelForPurpose } from '../../utils/quotaBurnMath';
import { useRoomMemberQuotas } from './useRoomMemberQuotas';
import { compactRoomQuotaLabel } from './roomMemberQuotaFormat';
import { ThinkingIndicator } from './ThinkingBlock';
import { RoleActivityDock } from './RoleActivityDock';
import { type RoleActivityProgress, useActivityStore } from '../../stores/activityStore';
import { isChatActivityVisibleAfterBoundary } from '../../utils/chatActivityVisibility';
import { RoleTavernCard } from './RoleTavernCard';
import { GameAssistantCard } from './GameAssistantCard';
import { GameCompanionDialog, type CompanionGame } from './GameCompanionDialog';
import { RoleThemeCard } from './RoleThemeCard';
import { IdentityWorldbookCard } from '../IdentityWorldbookCard';
import { RoomDrawer } from './RoomDrawer';
import { RoleStatusCard } from './RoleStatusCard';
import { Brain, Gamepad2, Sprout, Trash2, RotateCcw, ArrowDown, Menu, Search, SlidersHorizontal, Plus, Camera, ChevronLeft, ChevronDown, Image as ImageIcon, Eraser, Upload, Download, MoreVertical, Copy, Pencil, EyeOff, ListChecks, Minimize2, Bookmark, Check, ThumbsUp, ThumbsDown, Pin, Quote, AlertTriangle, ArrowLeftRight, ImageDown, Phone } from 'lucide-react';
import { memInsert } from '../../utils/memoryService';
import { useMinecraftEffectiveMode } from '../../utils/minecraftEffectiveMode';
import { useStardewEffectiveMode } from '../../utils/stardewEffectiveMode';
import { quotaModeSummary } from '../../utils/quotaModeDisplay';
import { buildQuotedMessage, quoteExcerpt } from '../../utils/quotedMessage';
import { buildUserQuoteAttributionWarnings } from '../../utils/userQuoteAttribution';
import { ActionSheet, type SheetAction } from '../ActionSheet';
import type { Role, Room } from '../../stores/appStore';
import type { Message } from '../../types';
import { readImageScaled, prepareChatImage, dataUrlByteLength } from '../../utils/image';
import { copyText } from '../../utils/clipboard';
import { cacheGetConversationMessagesBefore } from '../../utils/cache';
import { startRoleBackupExport } from '../../utils/backupTask';
import {
  beginManualWindowTask,
  awaitManualWindowRelease,
  failManualWindowTask,
  finishManualWindowTask,
  updateManualWindowTask,
  useManualWindowTask,
} from '../../utils/manualWindowTask';
import { confirmManualWindowSummaryRelease } from '../../utils/manualWindowSummaryRelease';
import { stripDisplayProtocols, cleanThinkingDisplay } from '../../utils/stripDisplay';
import { buildMomentCardText } from '../../utils/momentCardText';
import { buildResponseFeedbackContent } from '../../utils/responseFeedback';
import { markPersonalityFeedback } from '../../utils/personalityLibrary';
import { ColorEditPill } from '../PageColorEditor';
import { ToggleSwitch } from '../ToggleSwitch';
import { DrawerSection } from './DrawerSection';
import { uploadAvatarPublic } from '../../utils/avatarHost';
import { syncRoleIdentityPrompts } from '../../utils/autoWake';
import { Expl } from '../Expl';
import { CacheHeartbeatSyncNotice } from '../CacheHeartbeatSyncNotice';
import { ThemeBackgroundLayer } from '../ThemeBackgroundLayer';
import { roleThemeValue, useActiveRoleThemeData } from '../../utils/roleTheme';
import { CHAT_FILE_TOTAL_TEXT_CAP, chatFileMessage, isRasterChatImageFile, readChatFile } from '../../utils/chatFileContent';
import { resolveChatWallpaper } from '../../utils/chatWallpaperPriority';
import { readThemeImageDimensions, type ThemeImageDimensions } from '../../utils/themeImagePreload';
import { isGameOverlayShell } from '../../utils/gameOverlay';
import { resolveWallpaperCanvasGeometry } from '../../utils/themeBackgroundGeometry';
import { isGameAssistantRole } from '../../utils/gameAssistant';
import { memorySettingsSyncState, subscribeMemorySettingsSync, syncRoleMemorySettings } from '../../utils/roleMemorySettingsSync';
import { RoleRotationSyncNotice } from './RoleRotationSyncNotice';
import { buildRoleChannelSwitch, effectiveRoleChannel, effectiveRoleModel, type RoleChannelFamily, type SubscriptionTarget } from '../../utils/roleChannelSwitch';
import { claudeCompactCapForModel, claudeCompactTokensFromInput, effectiveClaudeCompactTokens } from '../../utils/claudeCompactCap';
import { chatModelWithEffortLabel } from '../../utils/modelOwners';
import { estimateClaudeRemainingChats, formatClaudeQuotaTurnEvidence } from '../../utils/claudeQuotaAudit';
import { measurementPendingDisplay } from '../../utils/claudeQuotaMeasurementDisplay';
import {
  readRotationAudit,
  rotationLedgerRequest,
  rotationAgeLabel,
  saveRotationAudit,
  selectRotationAuditForConversation,
  type RotationAudit,
} from '../../utils/rotationAudit';

// 会话换血卡片的极小说明钮（一七三批）：默认只有 9px「说明 ›」，点开才见全文（说明收起规矩）
function RotateExpl() {
  return <>「包袱」是原窗口积累的历史与本轮新增材料。达到你保存的门槛才自动开新窗口；包袱填 0 关闭本条。停聊、缓存变冷或后台任务都没有开窗权。系统不会替你改数字，也不限制 TA 的回复、思考或语言风格。</>;
}

// 二一〇批·用户点名：会话换血整卡默认折叠成一行（点开才见开关+数字），并从记忆条数下面挪到「开新窗口」下面。
export function RotateCard({ role, family = 'claude' }: { role: Role; family?: RoleChannelFamily }) {
  const updateRole = useAppStore((s) => s.updateRole);
  // 六四〇〇批·心跳蓄缓存开关：从设置页挪进换血卡片（用户点名"放设置里要点半天"）。全局单开关，Claude 专属。
  const cacheHeartbeat = useAppStore((s) => s.cacheHeartbeat);
  const setCacheHeartbeat = useAppStore((s) => s.setCacheHeartbeat);
  const cacheHeartbeatMins = useAppStore((s) => s.cacheHeartbeatMins);
  const setCacheHeartbeatMins = useAppStore((s) => s.setCacheHeartbeatMins);
  const cacheHeartbeatMaxHours = useAppStore((s) => s.cacheHeartbeatMaxHours);
  const setCacheHeartbeatMaxHours = useAppStore((s) => s.setCacheHeartbeatMaxHours);
  const [open, setOpen] = useState(false);
  const chatProfileName: ClaudeRotationProfileName = isGameAssistantRole(role) ? 'game' : activeClaudeRotationProfileName(role);
  const [profileName, setProfileName] = useState<ClaudeRotationProfileName>(() => chatProfileName);
  useEffect(() => { setProfileName(chatProfileName); }, [role.id, chatProfileName]);
  const profile = resolveClaudeRotationProfile(role, profileName);
  const on = !profile.sessionRotateOff;
  const updateProfile = (patch: Parameters<typeof editClaudeRotationProfile>[2]) => {
    const rotationProfiles = editClaudeRotationProfile(role, profileName, patch);
    if (rotationProfiles) updateRole(role.id, { rotationProfiles });
  };
  // 二六八批：纯CLIname前端拿不到token,换血按"轮数"(sessionRotateN)；其余角色走B路按"包袱token"。
  // 判据与发送/换血逻辑共用 isCliChatRole(修:填了subModel但没配订阅服务=仍走CLI,不能只查subModel)。
  useAppStore((s) => s.subscriptionService); // 订阅服务变了要重算isCli(触发重渲染)
  const isCli = isCliChatRole(role);
  const lightFallbackOn = profile.lightFallbackOff !== true;
  const lightGraceSeconds = profile.lightGraceSeconds || 8;
  const lightMemoryChars = profile.lightMemoryChars;
  const [memorySync, setMemorySync] = useState(() => memorySettingsSyncState(role.id));
  useEffect(() => {
    setMemorySync(memorySettingsSyncState(role.id));
    return subscribeMemorySettingsSync(() => setMemorySync(memorySettingsSyncState(role.id)));
  }, [role.id]);
  const memoryNumber = (value: number) => Number.isFinite(value) ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.round(value))) : 4000;
  const stickerMenuOn = profile.stickerMenuOff !== true;
  const stickerMenuRounds = profile.stickerMenuRounds || 8;
  const smartHomeOn = profile.smartHomeOff !== true;
  const smartHomeMinutes = profile.smartHomeMinutes || 5;
  const minimalSwitches = profileName === 'minimal' ? resolveMinimalProfileSwitches(role) : null;
  // 模型容量只作提示，显示、保存和实际请求均保留用户设置的原值。
  const roleApiConnections = useAppStore((s) => s.apiConnections);
  const compactModel = effectiveRoleModel(role, roleApiConnections);
  const compactCap = claudeCompactCapForModel(compactModel);
  const compactEffectiveTokens = effectiveClaudeCompactTokens(profile.sessionCompactTokens, compactModel);
  const windowGlance: { label: string; value: string; hint: string; off: boolean }[] = [
    ...(family === 'claude' || family === 'gpt' ? [{ label: '自动换血', off: !on, hint: isCli ? '聊满轮数' : '包袱达到',
      value: !on ? '关' : isCli ? `${profile.sessionRotateN > 0 ? profile.sessionRotateN : 150} 轮` : `${Math.round(profile.sessionRotateTokens / 10000)} 万` }] : []),
    ...(family === 'claude' && !isCli ? [{ label: '同窗自压缩', off: !!profile.sessionCompactOff, hint: '包袱达到',
      value: profile.sessionCompactOff ? '关' : `${compactEffectiveTokens / 10000} 万` }] : []),
    ...(family === 'gpt' ? [{ label: '同窗压缩', off: false, hint: 'Codex 原生', value: '自动' }] : []),
    ...(family === 'claude' ? [{ label: '心跳蓄缓存', off: !cacheHeartbeat, hint: cacheHeartbeat ? `最长 ${cacheHeartbeatMaxHours} 小时` : 'Claude 共用',
      value: cacheHeartbeat ? `${cacheHeartbeatMins} 分钟` : '关' }] : []),
  ];
  return (
    <div className="page-card p-3 space-y-3" style={{ borderRadius: '0.9rem' }}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="w-full flex items-center justify-between gap-3">
        <span className="text-[12px] font-medium text-brown">额度设置</span>
        <span className="text-[11px] text-brown-light">{open ? '收起' : '展开'} <span className={open ? 'inline-block rotate-90' : 'inline-block'}>›</span></span>
      </button>
      {open && (<>
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-cream-dark/10 p-1 dark:bg-white/[0.035]">
          {(['normal', 'light', 'minimal', 'game'] as const).map((name) => (
            <button key={name} type="button" aria-pressed={profileName === name} onClick={() => setProfileName(name)}
              className={'rounded-lg px-1 py-2 text-[11px] transition-colors ' + (profileName === name ? 'bg-accent/15 text-accent' : 'text-brown-light')}>
              {name === 'normal' ? '正常' : name === 'light' ? '轻量' : name === 'minimal' ? '极简' : '游戏陪伴'}
            </button>
          ))}
        </div>
        <Expl label="这些设置如何保存" text="每个角色的正常、轻量、游戏陪伴各存一份换血、压缩、切走补记忆、表情与家居设置。极简也单独存一份：第一次切到极简或第一次在极简页签里修改时，以轻量当前值为底建立，旧记忆的字数和条数减半，换窗、压缩门槛和其它设置照搬；另有三项极简专属开关。之后和其它模式各改各的。游戏陪伴档的压缩设置会单独保存，目前实际压缩仍按当前聊天的正常或轻量档执行；自动换血使用相应活动的设置。心跳蓄缓存是 Claude 通道共用开关，不随模式切换；不会影响 GPT 或自定义 API。切换这里的页签只编辑设置，不替你切换聊天模式。" />
        <RoleRotationSyncNotice role={role} legacyCli={isCli} />
        {family === 'api' && <p className="text-[10px] leading-5 text-brown-light">自定义 API 每次请求需要完整材料；已有的轮数与分钟设置仍保留，不会假定它能记住上轮而省略资料。</p>}
        {windowGlance.length > 0 && <div role="group" aria-label="当前页签的窗口设置一览" className="grid divide-x divide-accent/12 rounded-2xl border border-accent/20 bg-accent/5 py-2"
          style={{ gridTemplateColumns: `repeat(${windowGlance.length}, minmax(0, 1fr))` }}>
          {windowGlance.map((item) => <div key={item.label} className="min-w-0 px-1.5 text-center">
            <div className="text-[10px] leading-4 text-brown-light/70">{item.label}</div>
            <div className={'mt-0.5 break-words text-[13px] font-semibold leading-5 tabular-nums ' + (item.off ? 'text-brown-light/50' : 'text-brown')}>{item.value}</div>
            <div className="mt-0.5 text-[9px] leading-4 text-brown-light/50">{item.hint}</div>
          </div>)}
        </div>}
        {family !== 'api' && <section className="space-y-2 pt-1" aria-label="窗口与缓存">
          <div>
            <h3 className="text-[13px] font-semibold leading-5 text-brown">窗口与缓存</h3>
          </div>
          <div className="quota-settings-grid grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 15rem), 1fr))' }}>
            {(family === 'claude' || family === 'gpt') && <QuotaSettingCard title="自动换血" enabled={on} onToggle={() => {
              const nextOff = !profile.sessionRotateOff;
              updateProfile(isCli ? { sessionRotateOff: nextOff } : { sessionRotateOff: nextOff, sessionRotateTokensOff: nextOff });
            }} summary={!on ? '已关闭，设置仍保留' : isCli ? `聊满 ${profile.sessionRotateN > 0 ? profile.sessionRotateN : 150} 轮` : `包袱 ${Math.round(profile.sessionRotateTokens / 10000)} 万 token`}
              explanation={<RotateExpl />}>
              {on && (isCli
                ? <QuotaNumberField label="聊满" unit="轮" min={0} value={profile.sessionRotateN > 0 ? profile.sessionRotateN : 150}
                    onNum={(v) => updateProfile({ sessionRotateN: Number.isFinite(v) && v > 0 ? Math.round(v) : undefined })} />
                : <QuotaNumberField label="包袱达到" unit="万 token" value={Math.round(profile.sessionRotateTokens / 10000)}
                    onNum={(v) => updateProfile({ sessionRotateTokens: Number.isFinite(v) && v >= 0 ? Math.round(v * 10000) : undefined })} />)}
              {on && profile.sessionRotateTokens > 0 && profile.sessionRotateTokens < 15000 && <p className="text-[10px] leading-5 text-rose-warm">门槛可能低于新窗起步包袱，容易频繁换血；仍按你的设置执行。</p>}
            </QuotaSettingCard>}
            {family === 'claude' && !isCli && <QuotaSettingCard title="同窗自压缩" enabled={!profile.sessionCompactOff}
              summary={profile.sessionCompactOff ? '已关闭，设置仍保留' : `包袱 ${compactEffectiveTokens / 10000} 万 token`}
              onToggle={() => updateProfile({ sessionCompactOff: !profile.sessionCompactOff })}
              explanation="到门槛时由角色本人整理重点，在原窗口内压缩，不另开窗口。填 0 关闭；开关独立于自动换血。">
              {!profile.sessionCompactOff && <QuotaNumberField label="包袱达到" unit="万 token" value={compactEffectiveTokens / 10000}
                onNum={(v) => {
                  const tokens = claudeCompactTokensFromInput(v, compactModel);
                  if (tokens !== undefined) updateProfile({ sessionCompactTokens: tokens });
                }} />}
              {!profile.sessionCompactOff && compactCap !== undefined && <p className="text-[10px] leading-5 text-brown-light" data-testid="compact-kernel-cap-note">
                按你保存的门槛执行，不会因切换模型自动调低。模型服务自身的上下文限制可能先触发处理。
              </p>}
              <QuotaNumberField label="失败后等待" unit="小时" min={0} max={Number.MAX_SAFE_INTEGER / 3600000} step="any" value={profile.sessionCompactRetryHours}
                onNum={(v) => { if (Number.isFinite(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER / 3600000) updateProfile({ sessionCompactRetryHours: v }); }} />
              {/* 1107 UI 诚实（主控第 40 条裁定 (2)）：压缩线只取服务端正本有效档（normal|light，随 role.quotaMode），
                  game 档的压缩字段对所有活动惰性。字段照旧可编辑、照旧保存；普通聊天（包括游戏助手角色）按 normal/light。
                  这里只说明现行有效档，不把已明确的用户规则重新列为待确认，也不改变活动模式路由。 */}
              {profileName === 'game' && <p className="text-[10px] leading-5 text-brown-light" data-testid="compact-game-profile-note">
                游戏陪伴档的压缩设置会单独保存。目前实际压缩按当前聊天的正常或轻量档执行，游戏助手角色也遵循这一规则；自动换血使用相应活动的设置。
              </p>}
            </QuotaSettingCard>}
            {family === 'gpt' && <QuotaSettingCard title="同窗压缩" explanation="GPT 支持 Codex 原生自动压缩和当前原窗口手动压缩；请求只作用于当前 thread，不另建窗口。自动换血仍按你上面的设置执行。" />}
            {family === 'claude' && <QuotaSettingCard title="心跳蓄缓存" enabled={cacheHeartbeat} onToggle={() => setCacheHeartbeat(!cacheHeartbeat)}
              summary={cacheHeartbeat ? `${cacheHeartbeatMins} 分钟 · 最长 ${cacheHeartbeatMaxHours} 小时` : '已关闭 · Claude 共用'}
              status={<CacheHeartbeatSyncNotice />}
              explanation="Claude 共用设置，不随角色或正常、轻量、游戏陪伴页签切换。保存后同步到服务器，关闭网页仍可按间隔持续续原窗口。推荐间隔 52 分钟；最长维持按你保存的时长，可改为小数，填 0 停止自动续约。最长时长从最后一次真实活动起算，成功心跳不会延长截止；每次续约仍有缓存读取与少量新写费用，已过期不补烧。">
              {cacheHeartbeat && <>
                <QuotaNumberField label="停聊后续约" unit="分钟" min={1} max={59} value={cacheHeartbeatMins}
                  onNum={(v) => setCacheHeartbeatMins(Number.isFinite(v) ? Math.max(1, Math.min(59, Math.round(v))) : 52)} />
                <QuotaNumberField label="最长连续维持" unit="小时" min={0} value={cacheHeartbeatMaxHours}
                  onNum={setCacheHeartbeatMaxHours} />
                {cacheHeartbeatMaxHours === 0 && <p className="text-[10px] text-brown-light">最长时长已设为 0；同步到服务器后停止自动续约。</p>}
              </>}
            </QuotaSettingCard>}
          </div>
        </section>}
        <details className="group/attach rounded-xl border border-accent/12 bg-cream/20 p-2.5 dark:bg-white/[0.02]">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold leading-5 text-brown">每轮附带内容</span>
              <span className="block truncate text-[10px] leading-4 text-brown-light/70">表情 {stickerMenuOn ? '开' : '关'} · 家居 {smartHomeOn ? '开' : '关'} · 切走补记忆 {lightFallbackOn ? '开' : '关'}</span>
            </span>
            <span className="shrink-0 text-[11px] text-brown-light"><span className="group-open/attach:hidden">展开</span><span className="hidden group-open/attach:inline">收起</span> <span className="inline-block transition-transform group-open/attach:rotate-90">›</span></span>
          </summary>
          <div className="quota-settings-grid mt-3 hidden gap-2.5 group-open/attach:grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 15rem), 1fr))' }}>
            <QuotaSettingCard title="表情菜单" enabled={stickerMenuOn} onToggle={() => updateProfile({ stickerMenuOff: !profile.stickerMenuOff })}
              summary={stickerMenuOn ? `相同菜单 ${stickerMenuRounds} 轮后可重发` : '不附带表情目录'}
              explanation="开启后附带可选表情菜单；关闭后不再附带，TA 可能无法选择库里的表情。默认每 8 轮刷新相同菜单；已有逐行去重，新内容或变化项仍会送达。">
              {stickerMenuOn && <QuotaNumberField label="相同菜单重发间隔" unit="轮" min={1} max={50} value={stickerMenuRounds}
                onNum={(v) => updateProfile({ stickerMenuRounds: Number.isFinite(v) ? Math.max(1, Math.min(50, Math.round(v))) : 8 })} />}
            </QuotaSettingCard>
            <QuotaSettingCard title="智能家居状态" enabled={smartHomeOn} onToggle={() => updateProfile({ smartHomeOff: !profile.smartHomeOff })}
              summary={smartHomeOn ? `相同状态 ${smartHomeMinutes} 分钟后可重发` : '不附带家居目录'}
              explanation="关闭后聊天不附带设备清单，漫游也不能取得设备目录；需要 TA 使用家居时请开启。默认每 5 分钟可重发相同状态，新增或变化的设备仍立即送达。只随聊天附带，不为刷新另发模型请求。">
              {smartHomeOn && <QuotaNumberField label="相同状态重发间隔" unit="分钟" min={1} max={120} value={smartHomeMinutes}
                onNum={(v) => updateProfile({ smartHomeMinutes: Number.isFinite(v) ? Math.max(1, Math.min(120, Math.round(v))) : 5 })} />}
            </QuotaSettingCard>
            <QuotaSettingCard title="发完就切走时补记忆" enabled={lightFallbackOn} onToggle={() => updateProfile({ lightFallbackOff: !profile.lightFallbackOff })}
              summary="高级：等待时间与补充上限"
              explanation="只用于普通文字私聊。发完消息就切走时，服务器先等完整材料，默认宽限 8 秒；超时后按你保存的字符上限补记忆，含时间、来源和说明。关闭后仍会继续已有请求；填 0 也照发已有材料并补当前时间，可能少些相关旧记；图片、网页和游戏助手不走这一项。不是整轮输入或缓存新写 token 上限。">
              {lightFallbackOn && <QuotaNumberField label="等待完整材料" unit="秒" min={1} max={60} value={lightGraceSeconds}
                onNum={(v) => updateProfile({ lightGraceSeconds: Number.isFinite(v) ? Math.max(1, Math.min(60, Math.round(v))) : 8 })} />}
              <QuotaNumberField label="最多补记忆" unit="字" value={lightMemoryChars}
                onNum={(v) => updateProfile({ lightMemoryChars: memoryNumber(v) })} />
            </QuotaSettingCard>
          </div>
        </details>
        {minimalSwitches && <section className="space-y-2 pt-1" aria-label="极简专属材料">
          <div>
            <h3 className="text-[13px] font-semibold leading-5 text-brown">极简专属材料</h3>
          </div>
          <div className="quota-settings-grid grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 15rem), 1fr))' }}>
            <QuotaSettingCard title="情感手册" enabled={minimalSwitches.emotionManualOn} onToggle={() => updateProfile({ emotionManualOn: !minimalSwitches.emotionManualOn })}
              explanation="主动亲近和脆弱的心两段说明（角色自己的开关开着时才有）。极简默认不带，打开后极简里照常附带。只决定极简组装时带不带，角色的开关和原文一字不改，其它模式不读这一项。改动会让固定前缀变化，缓存重新写入一次。" />
            <QuotaSettingCard title="稳定绑定世界书" enabled={minimalSwitches.stableWorldbookOn} onToggle={() => updateProfile({ stableWorldbookOn: !minimalSwitches.stableWorldbookOn })}
              explanation="角色绑定、放在固定前缀里的世界书。极简默认不带，打开后极简里照常附带。只决定极简组装时带不带，世界书原文和绑定关系一字不改，其它模式不读这一项。改动会让固定前缀变化，缓存重新写入一次。" />
            <QuotaSettingCard title="身份世界书" enabled={minimalSwitches.identityWorldbookOn} onToggle={() => updateProfile({ identityWorldbookOn: !minimalSwitches.identityWorldbookOn })}
              explanation="固定前缀里的身份设定那一段。极简默认不带，打开后极简里照常附带。只决定极简组装时带不带，原文一字不改，其它模式不读这一项。改动会让固定前缀变化，缓存重新写入一次。" />
          </div>
          <p className="text-[10px] leading-5 text-brown-light" data-testid="minimal-fixed-limits">极简里人格辅助每轮最多 1 条、280 字；你标过的喜欢／不喜欢每次最多带 1 条；相处体感和心绪余波出现的次数是轻量的一半（都固定）。压缩或换窗后的第一轮按下面「压缩或换窗后的第一轮」补足，不受极简影响。</p>
        </section>}
        <section className="space-y-2 pt-1" aria-label="长期记忆与连续性">
          <div>
            <h3 className="text-[13px] font-semibold leading-5 text-brown">长期记忆与连续性</h3>
          </div>
          <div className="quota-settings-grid grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 15rem), 1fr))' }}>
            <QuotaSettingCard title="每轮带多少旧记忆"
              summary={`日常 ${profile.dailyMemoryChars} 字${profileName !== 'game' ? ` · ${profile.ambientMemoryLines} 条` : ''}；漫游 ${profile.roamMemoryChars} 字`}
              status={<>
                {memorySync === 'saving' && <p className="text-[10px] text-brown-light" role="status">正在同步服务器预算…</p>}
                {memorySync === 'saved' && <p className="text-[10px] text-brown-light" role="status">预算已同步</p>}
                {memorySync === 'first-chat' && <p className="text-[10px] text-brown-light" role="status">已保存在本机；首次聊天建立原窗口时同步。</p>}
                {memorySync === 'failed' && <p className="text-[10px] text-brown-light" role="status">已保存在本机，服务器尚未确认。<button type="button" className="text-accent underline" onClick={() => void syncRoleMemorySettings(role)}>重试同步</button></p>}
              </>}
              explanation="日常与漫游的字数是每轮自动附带的长期记忆字符上限，含时间、来源标签和说明包装；完整条装入，放不下整条就跳过，不截断原文。0 表示本项不自动附带；不删除记忆，不减少明确召回、链接正文或主动阅读。日常项只管动态旧记，稳定核心前缀保持。新字段未填写时继承本档「切走补记忆」的字数，再继承旧值，最后缺省 4000 字；保留你的个性化设置。条数只管普通聊天轮，点名问旧事（最多 9 条）和问「X 是什么」的证据不受它限制；群聊里同一角色也按这一档。">
              <p className="text-[10px] leading-5 text-brown-light">每轮自动带给 TA 的旧记忆：字数上限和条数上限，先到哪个算哪个。</p>
              <QuotaNumberField label="日常聊天" unit="字" value={profile.dailyMemoryChars}
                onNum={(v) => updateProfile({ dailyMemoryChars: memoryNumber(v) })} />
              <QuotaNumberField label="漫游" unit="字" value={profile.roamMemoryChars}
                onNum={(v) => updateProfile({ roamMemoryChars: memoryNumber(v) })} />
              {profileName !== 'game' && <>
                <QuotaNumberField label="普通聊天每轮最多浮起" unit="条" min={0} max={AMBIENT_MEMORY_LINES_MAX} value={profile.ambientMemoryLines}
                  onNum={(v) => { if (Number.isFinite(v)) updateProfile({ ambientMemoryLines: Math.max(0, Math.min(AMBIENT_MEMORY_LINES_MAX, Math.round(v))) }); }} />
                <p className="text-[10px] leading-5 text-brown-light" data-testid="ambient-memory-lines-note">
                  默认正常 {AMBIENT_MEMORY_LINES_MAX} 条、轻量 {LIGHT_DEFAULT_AMBIENT_MEMORY_LINES} 条。你点名问旧事或问「X 是什么」时不受这个数限制。
                </p>
              </>}
            </QuotaSettingCard>
            {(family === 'claude' || family === 'gpt') && <InitialBaseSettings1113 role={role} />}
          </div>
          <MemoryContinuitySettings1107 roleId={role.id} roleName={role.name} />
        </section>
      </>)}
    </div>
  );
}

// ── 打字机平滑层（一三八批·用户0715要"字一个一个蹦出来"）──
// 通道经常大块吐甚至一次吐完，槽内容会跳变；这层在显示侧按阅读节奏逐字放出：
// 50ms一拍(≈20fps，只重渲 StreamingSection 这个小组件)，基础≈40字/秒，积压越多追得越快、几秒内必追平。
// 已显示的字数每拍上报 revealedLens——结算层据此决定"没看着流完的"要不要补逐泡淡入。
function useTypewriter(viewKey: string, full: string): string {
  const fullRef = useRef(full); fullRef.current = full;
  const shownRef = useRef(0);
  const keyRef = useRef(viewKey);
  if (keyRef.current !== viewKey) { keyRef.current = viewKey; shownRef.current = 0; }
  // 协议闭合(如 [记住:…] 补上"]"被整段剥掉)会让剥离后的文本回缩——夹紧，别越界
  if (full.length < shownRef.current) shownRef.current = full.length;
  const [, force] = useState(0);
  useEffect(() => {
    const t = setInterval(() => {
      const target = fullRef.current.length;
      const backlog = target - shownRef.current;
      if (backlog <= 0) return; // 追平了这拍就歇着，不触发重渲
      shownRef.current = Math.min(target, shownRef.current + Math.max(2, Math.ceil(backlog / 12)));
      revealedLens.set(keyRef.current, shownRef.current);
      force((x) => x + 1);
    }, 50);
    return () => clearInterval(t);
  }, []);
  return full.slice(0, shownRef.current);
}

// ── 流式区独立小组件 ──
// 只有它订阅正在流式的槽(content/thinking 每 ~90ms 更新一次)：逐字增量只重渲这一小块，
// 不再牵动 ChatWindow 大树/整列历史气泡——根治"thinking 逐字流式卡整个前端"。
const StreamingSection = memo(function StreamingSection({ viewKey, currentAiId, inRoom, compactScope = '', compactConfirming, onCompact, onOpenWindow }: {
  viewKey: string; currentAiId: string; inRoom: boolean; compactScope?: string; compactConfirming?: boolean; onCompact?: (tryOriginal: () => Promise<boolean>) => void;
  onOpenWindow?: () => void;
}) {
  const slot = useChatStore((s) => s.streams[viewKey]);
  const showThinking = useAppStore((s) => s.showThinking);
  // 回复防卡顿是持久设置，不是某次组件挂载的临时动画状态。只要开关仍开且这条回复还在等，
  // 页面切走再回来也继续显示边框四芒星；真实找回阶段即便用户刚关开关，仍保留当轮状态提示。
  const replyAutoRecovery = useAppStore((s) => s.replyAutoRecovery);
  const streamingAiId = slot?.aiId || currentAiId; // 群聊里当前发言的成员，用于流式气泡头像
  const streamingRoleId = inRoom ? streamingAiId : currentAiId;
  // 1106 FE-2a：只订阅这一个角色对象（zustand 选择器返回数组里已有的引用，角色未变就 Object.is 相等），
  // roles 数组整体被替换（编辑别的角色/阈值同步等）时流式气泡不再跟着重渲。取值语义与原 roles.find 相同。
  const sr = useAppStore((s) => s.roles.find((x) => x.id === streamingRoleId));
  const gameCardStreaming = isGameAssistantRole(sr);
  // 先剥协议再进打字机：不然半截 [记住:… 会一个字一个字打出来又整段消失
  const strippedFull = useMemo(() => stripDisplayProtocols(slot?.content || ''), [slot?.content]);
  // 游戏卡回复常是 HTML/状态协议。逐字展示半截标签既会露源码，也会让滚动层每 50ms 改高；
  // 生成期固定显示加载态，结算后再由完整消息一次性渲染整张卡。
  const currentContent = useTypewriter(viewKey, gameCardStreaming ? '' : strippedFull);
  if (!slot) return null;
  // thinking 显示层清洗(剥 [心理:…] 重复段 + 滤系统腔行)；清洗后为空就当没有 thinking。
  const cleanedThinking = !gameCardStreaming && showThinking && slot.thinking
    ? cleanThinkingDisplay(slot.thinking)
    : '';
  if (!inRoom && slot.compactDeferred) return <CompactRecoveryStatus viewKey={viewKey}
    requestId={String(slot.requestId || '')} reason={slot.compactDeferred.reason} scope={compactScope}
    ordinaryDispatchStarted={slot.compactDeferred.ordinaryDispatchStarted}
    confirming={compactConfirming}
    onCompact={onCompact} onOpenWindow={onOpenWindow} onCancel={() => useChatStore.getState().interrupt(viewKey)} />;
  return (
    <>
      {/* 只留一层 thinking 卡：有 thinking 显示玻璃卡(头部自带打字点)；没 thinking 且还没正文才显示"正在回应"胶囊。
          以前 thinking 卡和"正在回应"胶囊会同时叠出两层(用户报的 thinking 套两层)，现在互斥。 */}
      {cleanedThinking ? (
        <ThinkingIndicator thinking={cleanedThinking} />
      ) : !currentContent ? (
        <ThinkingIndicator
          thinking=""
          recovering={replyAutoRecovery || slot.recovering || /找回|取回|重新/.test(slot.statusText || '')}
          paused={slot.recoveryPaused}
          statusText={gameCardStreaming && !slot.confirmOriginalOnly ? '正在生成完整游戏卡…' : slot.statusText}
          recoveryKey={viewKey}
          confirmOriginalOnly={slot.confirmOriginalOnly}
        />
      ) : null}
      {currentContent ? (
        <MessageBubble
          message={{
            id: 'streaming',
            role: 'assistant',
            // 协议已在进打字机前剥离(结算路径仍会真正剥离+执行+写库，这里只影响"边流边显"的观感)。
            content: currentContent,
            timestamp: Date.now(),
            isStreaming: true,
          }}
          showThinking={false}
          role={{ id: sr?.id, name: sr?.name, color: sr?.color, avatar: sr?.avatar, innerVoiceEnabled: sr?.innerVoiceEnabled, bubbleMode: sr?.bubbleMode, tavernTheme: sr?.tavernTheme }}
        />
      ) : null}
    </>
  );
});

type ChatQuotaMode = ReturnType<typeof activeClaudeRotationProfileName>;
const QUOTA_MODE_NAMES: Record<ChatQuotaMode, string> = { normal: '正常', light: '轻量', minimal: '极简' };

export function ChatWindow({ onBack }: { onBack?: () => void } = {}) {
  const roleTheme = useActiveRoleThemeData();
  // 性能关键：这里绝不能写 useChatStore() 整店订阅——流式回复每个字都会更新 store，
  // 整店订阅=每个字重渲染整个聊天页(含全部历史气泡)，低配手机连打字都会卡。逐字段选择器只在真变时才重渲染。
  const messages = useChatStore((s) => s.messages);
  const isConnected = useChatStore((s) => s.isConnected);
  const sendGroupMessage = useChatStore((s) => s.sendGroupMessage);
  const sendSilent = useChatStore((s) => s.sendSilent);
  const queueSend = useChatStore((s) => s.queueSend);
  const queueGroupSend = useChatStore((s) => s.queueGroupSend);
  const queueSilent = useChatStore((s) => s.queueSilent);
  const interrupt = useChatStore((s) => s.interrupt);
  const restartRoleData = useChatStore((s) => s.restartRoleData);
  const deleteMessage = useChatStore((s) => s.deleteMessage);
  const editMessage = useChatStore((s) => s.editMessage);
  const rollbackTo = useChatStore((s) => s.rollbackTo);
  const importMessagesDurably = useChatStore((s) => s.importMessagesDurably);
  const ensureConversationHistory = useChatStore((s) => s.ensureConversationHistory);
  const loadEarlierHistory = useChatStore((s) => s.loadEarlierHistory);
  const historyHasEarlier = useChatStore((s) => s.historyHasEarlier);

  // 聊天背景/顶栏图白天/夜晚各一套（imagesNight：没设=跟随白天，'none'=夜晚不用图）
  const globalChatBackground = useAppStore((s) => s.chatBackground);
  const globalImagesNight = useAppStore((s) => s.imagesNight);
  const darkTheme = useAppStore((s) => s.darkMode === 'dark');
  const activeImagesNight = roleThemeValue(roleTheme, 'imagesNight', globalImagesNight);
  const chatBackground = effSlotImg(roleThemeValue(roleTheme, 'chatBackground', globalChatBackground), activeImagesNight?.['chat-bg'], darkTheme);
  // 聊天顶栏个性化：可上传图片 + 调透明度 + 调颜色（主题定制里设；颜色白天/夜晚各一套）
  const globalChatTopBarImg = useAppStore((s) => s.chatTopBarImg);
  const globalChatTopBarOpacity = useAppStore((s) => s.chatTopBarOpacity);
  const isClassicShell = useAppStore((s) => s.uiShellMode === 'classic_v1');
  const configuredChatTopBarImg = effSlotImg(roleThemeValue(roleTheme, 'chatTopBarImg', globalChatTopBarImg), activeImagesNight?.['chat-bar-top'], darkTheme);
  // Classic 与 Lapis 共用聊天组件，但 Classic 不使用新版顶栏的图片/磨砂材质。
  // 直接在渲染入口隔离，避免旧存档里的 chatTopBarImg 跨前端泄漏到旧版。
  const chatTopBarImg = isClassicShell ? '' : configuredChatTopBarImg;
  const chatTopBarOpacity = roleThemeValue(roleTheme, 'chatTopBarOpacity', globalChatTopBarOpacity);
  // 五四二批真机二次纠正：聊天顶栏不能再由旧 UI 栏滑杆单独合成另一份 alpha。
  // 五个主页面顶部统一读取 Layout 计算出的同一 60% 表面；颜色项/顶栏图原件继续保留，
  // 但它们不再改变安全区与顶栏共同使用的透明材质账。
  const chatTopBarStyle = { backgroundColor: 'var(--app-chrome-surface-color)' };
  const showThinking = useAppStore((s) => s.showThinking);
  const toggleThinking = useAppStore((s) => s.toggleThinking);
  const petCompanionAll = useAppStore((s) => s.petCompanionAll);
  const roles = useAppStore((s) => s.roles);
  const rooms = useAppStore((s) => s.rooms);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const subscriptionService = useAppStore((s) => s.subscriptionService);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const manualWindowTask = useManualWindowTask();
  const showClaudeThinking = useAppStore((s) => s.showClaudeThinking); // GPT/Claude提供方真实可见thinking事件传输开关(右侧栏)
  const currentRoomId = useAppStore((s) => s.currentRoomId);
  const chatHiddenBefore = useAppStore((s) => s.chatHiddenBefore);
  const hideChatDisplay = useAppStore((s) => s.hideChatDisplay);
  const collectedMsgs = useAppStore((s) => s.collectedMsgs);
  const hiddenMsgIds = useAppStore((s) => s.hiddenMsgIds);
  const collapsedMsgIds = useAppStore((s) => s.collapsedMsgIds);
  const toggleCollectMsg = useAppStore((s) => s.toggleCollectMsg);
  const toggleHideMsg = useAppStore((s) => s.toggleHideMsg);
  const toggleCollapseMsg = useAppStore((s) => s.toggleCollapseMsg);
  const setCurrentAiId = useAppStore((s) => s.setCurrentAiId);
  const unreadChatRoles = useAppStore((s) => s.unreadChatRoles); // 二五六批：左抽屉未读红点
  const clearChatUnread = useAppStore((s) => s.clearChatUnread);
  const setCurrentRoom = useAppStore((s) => s.setCurrentRoom);
  const updateRole = useAppStore((s) => s.updateRole);
  const addRole = useAppStore((s) => s.addRole);
  const deleteRole = useAppStore((s) => s.deleteRole);
  const updateRoom = useAppStore((s) => s.updateRoom);
  const deleteRoom = useAppStore((s) => s.deleteRoom);
  const setPage = useAppStore((s) => s.setPage);
  const minimalChatMode = useAppStore((s) => s.minimalChatMode);
  const globalFontSize = useAppStore((s) => s.globalFontSize);
  const compactBottomNav = useAppStore((s) => s.compactBottomNav);
  const setMinimalChatMode = useAppStore((s) => s.setMinimalChatMode);
  const setRolesEditTarget = useAppStore((s) => s.setRolesEditTarget);
  const [roleMenu, setRoleMenu] = useState<Role | null>(null);
  const [gameCompanionTarget, setGameCompanionTarget] = useState<{ roleId: string; initialGame?: CompanionGame } | null>(null);
  const [renameTarget, setRenameTarget] = useState<Role | null>(null);
  const [renameText, setRenameText] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Role | null>(null);
  const [wipeTarget, setWipeTarget] = useState<Role | null>(null); // 「清空该角色全部数据」的确认目标(原"重启该聊天"无确认误删过数据，改成必须确认)
  const [delDetailOpen, setDelDetailOpen] = useState(false); // 删除确认里"会影响什么"详情默认折起、点开才见(危险提示保留醒目)
  const [roomMenu, setRoomMenu] = useState<Room | null>(null);
  const [roomRename, setRoomRename] = useState<Room | null>(null);
  const [roomRenameText, setRoomRenameText] = useState('');
  const [roomDelete, setRoomDelete] = useState<Room | null>(null);
  const clearRoomChat = useChatStore((s) => s.clearRoomChat);
  // 跳到某角色的编辑页(直接进编辑,不停在列表)
  const goEditRole = (id?: string) => { setRightDrawer(false); const rid = id || 'companion'; setCurrentAiId(rid); setRolesEditTarget(rid); setPage('roles'); };

  const avatarFileRef = useRef<HTMLInputElement>(null);
  const onPickRoleAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f || !currentRole) return;
    const small = await readImageScaled(f);
    const roleId = currentRole.id;
    updateRole(roleId, { avatar: small, avatarUrl: undefined });
    const cleared = useAppStore.getState().roles.find((role) => role.id === roleId);
    if (cleared) void syncRoleIdentityPrompts(cleared);
    // 聊天页换头像同样在上传完成后二次同步云端。慢上传只能认领自己对应的本地头像，
    // 不能把用户随后换的另一张脸覆盖回去。
    void uploadAvatarPublic(roleId, small).then(async (url) => {
      if (!url) return;
      const current = useAppStore.getState().roles.find((role) => role.id === roleId);
      if (!current || current.avatar !== small) return;
      updateRole(roleId, { avatarUrl: url });
      const published = useAppStore.getState().roles.find((role) => role.id === roleId);
      if (published) await syncRoleIdentityPrompts(published);
    });
    e.target.value = '';
  };
  const roomAvatarRef = useRef<HTMLInputElement>(null);
  const onPickRoomAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f || !currentRoom) return;
    updateRoom(currentRoom.id, { avatar: await readImageScaled(f) });
    e.target.value = '';
  };
  const bgFileRef = useRef<HTMLInputElement>(null);
  const onPickRoleBg = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f || !currentRole) return;
    // 一六二批修"上传的聊天背景是糊的"：以前走默认160px缩放(头像用的档位)，160px拉满全屏必糊。
    // 背景统一1600px（与首页/空间页背景同档）。旧上传的存量还是160px，重新传一次即清晰。
    const small = await readImageScaled(f, 1600, 2880);
    updateRole(currentRole.id, { chatBackground: small });
    e.target.value = '';
  };
  const [leftDrawer, setLeftDrawer] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false); // 二〇三批：聊天记录关键词搜索
  const [rightDrawer, setRightDrawer] = useState(false);
  const [statusRid, setStatusRid] = useState<string | null>(null); // 点角色头像 → 弹「此刻的TA」状态卡(卡里再进资料)
  const [forgetTarget, setForgetTarget] = useState<{ message: Message; mode: 'single' | 'rollback' } | null>(null); // 长按某条消息 → 权威消除确认
  const [forgetBusy, setForgetBusy] = useState(false);
  const [forgetFeedback, setForgetFeedback] = useState('');
  const [menuMsg, setMenuMsg] = useState<Message | null>(null); // 长按某条消息 → 弹操作菜单
  // B7·一〇一七：菜单来自气泡还是聊天搜索结果。搜索来的不给「多选」（目标多半不在当前列表）；跨会话的不给「引用/彻底回溯」。
  const [menuSource, setMenuSource] = useState<'bubble' | 'search'>('bubble');
  const [cardMsg, setCardMsg] = useState<Message | null>(null); // 二二〇〇批：存成时刻卡片的目标消息
  const [cardGroup, setCardGroup] = useState<Message[] | null>(null); // 二五五〇批：多选合卡的消息序列（时间序，2-6条）
  const [editMsg, setEditMsg] = useState<Message | null>(null); // 改写：正在编辑的消息
  const [editText, setEditText] = useState('');
  const [selectMode, setSelectMode] = useState(false); // 多选模式
  // FE-2b：气泡的 onLongPress 闭包不参与 memo 比较，气泡也不再因每条新消息顺带重渲；长按读 ref 永远拿到当前多选状态
  const selectModeRef = useRef(selectMode);
  selectModeRef.current = selectMode;
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [msgToast, setMsgToast] = useState(''); // 操作反馈(已复制/已收藏…)
  const exportCompleteRole = (role: Role) => {
    setRoleMenu(null);
    setLeftDrawer(false);
    const started = startRoleBackupExport(role.id, role.name);
    setMsgToast(started.ok ? `「${role.name}」已转到后台导出，可以继续聊天` : started.error || '已有备份任务正在进行');
    setTimeout(() => setMsgToast(''), started.ok ? 3200 : 6500);
  };
  const [quoteMsg, setQuoteMsg] = useState<Message | null>(null); // 引用回复：长按菜单选「引用」→ 输入框上方出一小条，发送时以「> 引用：…」拼进文本
  const [voiceCallAiId, setVoiceCallAiId] = useState<string | null>(null);
  const incomingCall = useIncomingRoleCall((st) => st.invite);
  const clearIncomingCall = useIncomingRoleCall((st) => st.clear);
  useEffect(() => {
    if (!currentRoomId && currentAiId) void pollRingingRoleCall(currentAiId);
  }, [currentRoomId, currentAiId]); // 1106·实时语音通话：打开时记住是和谁通话；切角色/群聊即挂断
  const [menuExcerpt, setMenuExcerpt] = useState(''); // 当前手指实际按住的子气泡；不是整条 assistant 回复
  const [quoteText, setQuoteText] = useState('');
  // B7·一〇一七：搜索结果长按出来的消息若不属于当前会话（「全部会话」范围），引用会塞进别的会话、回溯会删看不见的后半段。
  const menuCrossConv = !!menuMsg && menuSource === 'search' && (menuMsg.roomId
    ? menuMsg.roomId !== (currentRoomId || null)
    : (!!currentRoomId || (menuMsg.aiId || 'companion') !== (currentAiId || 'companion')));
  // B7·一〇一七：搜索来的菜单收起后（复制/收藏/喜欢/隐藏/折叠或点外面），回到原搜索结果；
  // 引用/改写/消除/存卡会打开别的界面，不抢回搜索。ChatSearchModal 常驻挂载，关键词与结果都还在。
  // 按「这次菜单实际点了哪个动作」判断（动作自己置 menuLeadsElsewhere），不拿已有引用条/弹窗状态去猜——
  // 原先已挂着引用条时，复制或点外面也该回搜索（GPT 审查 1017）。
  const menuLeadsElsewhere = useRef(false);
  useEffect(() => {
    if (menuMsg) return;
    // 每次菜单收起都清标记（气泡来源的菜单也会置它），免得残留到下一次搜索来源的菜单。
    const leadsElsewhere = menuLeadsElsewhere.current;
    menuLeadsElsewhere.current = false;
    if (menuSource !== 'search') return;
    setMenuSource('bubble');
    if (!leadsElsewhere) setSearchOpen(true);
  }, [menuMsg, menuSource]);

  const currentRole = roles.find((r) => r.id === currentAiId) || roles[0];
  const minecraftMode = useMinecraftEffectiveMode(currentRole?.id);
  const stardewMode = useStardewEffectiveMode(currentRole?.id);
  const gameModeActive = minecraftMode.activeForRole || stardewMode.activeForRole;
  const gameModeSelected = !!currentRole && (minecraftMode.selectedAiId === currentRole.id || stardewMode.selectedAiId === currentRole.id);
  const gameAssistantModeActive = !!currentRole && isGameAssistantRole(currentRole);
  const modeSummary = quotaModeSummary(
    currentRole?.quotaMode,
    minecraftMode.activeForRole,
    stardewMode.activeForRole,
    minecraftMode.selectedAiId === currentRole?.id,
    stardewMode.selectedAiId === currentRole?.id,
  );
  const gameCompanionRole = gameCompanionTarget ? roles.find((role) => role.id === gameCompanionTarget.roleId) : undefined;
  const innerVoiceEnabled = !!currentRole?.innerVoiceEnabled;
  const privateAside = privateAsideSettings(currentRole);
  const privateAsideLeftToday = currentRole && privateAside.enabled ? privateAsideRemainingToday(currentRole.id, currentRole) : 0;
  const currentRoom = currentRoomId ? rooms.find((r) => r.id === currentRoomId) : null;
  const inRoom = !!currentRoom;
  const currentChannelFamily = currentRole ? effectiveRoleChannel(currentRole, apiConnections) : 'api';
  const recentHistoryPolicy = currentRole
    ? recentHistoryPolicyForChannel(currentRole, currentChannelFamily)
    : null;
  const recentHistoryExpl = !recentHistoryPolicy ? '' : currentChannelFamily === 'claude'
    ? '这不是长期记忆库的数量。Claude 正常续聊依靠同一会话保留已经聊过的内容；只有开新窗口、自动换血或会话重建时，系统才回带最近 8 条原文，再由长期记忆库补齐更早的要点。为兼顾连续性和额度，这条线路固定为 8 条，无需手动调整。'
    : currentChannelFamily === 'gpt'
      ? '这不是长期记忆库的数量。GPT 正常续聊依靠同一线程保留已经聊过的内容；新线程或重建时才按这里回带近期原文。未自定义时线路默认 16 条，拖动后会按当前角色保存并真实生效。'
      : '这不是长期记忆库的数量。无状态 API 每次请求都会携带这里设置的近期聊天原文；拖动后会按当前角色保存并真实生效。更早的要点仍由长期记忆库按当前话题检索补齐。';
  const switchCurrentRoleChannel = (target: SubscriptionTarget) => {
    if (!currentRole || currentChannelFamily === target) return;
    updateRole(currentRole.id, buildRoleChannelSwitch(currentRole, apiConnections, target));
  };
  // thinking显示、右栏thinking传输、每角色心声都由用户分别保存。
  // 进入聊天页或识别到-thinking模型时不再替用户开回去；明确关闭就是关闭。
  // 四一五批·聊天底图必须属于整个聊天舞台，而不是只画在可滚动消息区。
  // 这样输入框外层保持透明时，后面直接透出同一张底图，不会再露出 Layout 的纯色承托块。
  const effectiveChatBackground = resolveChatWallpaper(
    inRoom ? currentRoom?.chatBackground : currentRole?.chatBackground,
    chatBackground,
  );

  // 「导出/导入该角色聊天记录」——只针对当前角色(单聊)的本地消息，存成 json 文件，可导回。
  const chatFileRef = useRef<HTMLInputElement>(null);
  const [chatIoMsg, setChatIoMsg] = useState('');
  const flashIo = (m: string) => { setChatIoMsg(m); setTimeout(() => setChatIoMsg(''), 3000); };
  const exportRoleChat = async () => {
    const rid = currentAiId;
    // 四八〇批：平时内存只放最近页；明确点导出时才从 IndexedDB 分页取该角色全量，导出不会缺旧消息。
    let beforeTs: number | undefined;
    const diskPages: Message[][] = [];
    try {
      for (let pageNo = 0; pageNo < 10000; pageNo++) {
        const page = await cacheGetConversationMessagesBefore<Message>({ aiId: rid }, beforeTs, 500);
        if (page.items.length) diskPages.unshift(page.items);
        if (!page.hasMore || !page.items.length) break;
        if (pageNo === 9999) throw new Error('too many pages');
        beforeTs = page.items[0].timestamp;
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    } catch {
      flashIo('完整聊天记录暂时读不出来，请稍后再导出');
      return;
    }
    const diskRows = diskPages.flat();
    const byId = new Map(diskRows.map((message) => [message.id, message]));
    for (const message of useChatStore.getState().messages) {
      if (!message.roomId && (message.aiId || 'companion') === rid) byId.set(message.id, message);
    }
    const rows = [...byId.values()].sort((a, b) => a.timestamp - b.timestamp);
    if (!rows.length) { flashIo('这个角色还没有聊天记录'); return; }
    const roleName = currentRole?.name || rid;
    const payload = { type: 'fall-role-chat', aiId: rid, roleName, exportedAt: Date.now(), messages: rows };
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${roleName}-聊天记录-${bjDayKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    flashIo(`已完整导出 ${rows.length} 条`);
  };
  const importRoleChat = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const msgs: Message[] = Array.isArray(data) ? data : (data?.messages || []);
      const result = await importMessagesDurably(msgs);
      flashIo(result.imported > 0
        ? `已落盘并核对 ${result.imported} 条`
        : '没有新增（磁盘里已存在或格式不符）');
    } catch {
      flashIo('文件读不了，请选之前导出的 json');
    }
  };
  const currentAiName = currentRole?.name || '角色';
  const headerName = inRoom ? (currentRoom?.name || '群聊') : currentAiName;
  // TA的此刻（一三五批·零LLM）：从 dayThread 只读口(5分钟缓存)拼一句"TA今天最近在干嘛"，挂在名字下面——
  // "刚从小镇回来/在写第7章"这种生活感。拿不到就不显示，绝不阻塞。
  const [nowLine, setNowLine] = useState('');
  useEffect(() => {
    let alive = true;
    setNowLine('');
    if (inRoom || !currentAiId) return;
    retrieveDayThread(currentAiId).then((t) => {
      if (!alive || !t) return;
      const ms = [...t.matchAll(/^- (\d{2}:\d{2}) ([^\n]+)$/gm)];
      const last = ms[ms.length - 1];
      if (!last) return;
      const label = last[2].split(/[：:「]/)[0].trim().slice(0, 16);
      if (label) setNowLine(`今天 ${last[1]} ${label}`);
    }).catch(() => {});
    return () => { alive = false; };
  }, [currentAiId, inRoom]);
  const roleTransportLabel = (r: typeof roles[number]) => {
    if (effectiveRoleChannel(r, apiConnections) === 'gpt') {
      const conn = r.transportMode === 'B' ? apiConnections.find((c) => c.id === r.connectionId) : undefined;
      return chatModelWithEffortLabel(r.transportMode === 'A' ? r.subModel : (r.model || conn?.model), r.gptReasoningEffort);
    }
    if (r.transportMode === 'A') return '订阅';
    const conn = apiConnections.find((c) => c.id === r.connectionId);
    return conn ? (r.model || conn.model || 'API') : '未配置';
  };
  // 通道标签：订阅 / API（订阅连接=kind subscription，或name Claude CLI=A）
  const roleChannelTag = (r?: typeof roles[number]) => {
    if (!r) return 'API';
    if (r.transportMode === 'A') return '订阅';
    const conn = apiConnections.find((c) => c.id === r.connectionId);
    if (!conn) return 'API';
    // kind 标记 或 连的是桥接(端口8787)都算订阅——兼容早期没带 kind 的订阅连接
    if (conn.kind === 'subscription' || /:8787(\/|$)/.test(conn.baseUrl || '')) return '订阅';
    return 'API';
  };
  const roleName = (id?: string) => roles.find((r) => r.id === id)?.name || id || 'AI';
  // 左侧栏排序：最近消息时间(用于置顶区按最新排)。
  // 一八〇〇批：原实现每行每渲染 [...messages].reverse().find()——整数组复制+反转，
  // 左抽屉 JSX 常驻在树里（关着也渲染）、置顶排序 lastTs 也逐项调，消息几千条时每次
  // ChatWindow 重渲染都是几万次元素拷贝（键盘开合动画期间 kbPad 高频更新雪上加霜）。
  // 改成对 messages 一趟正向遍历建表：后写覆盖先写=天然「最后一条」，查询 O(1)；
  // 键形 room:/solo: 与草稿账本同形，solo 语义与旧谓词逐字对齐(!roomId 且 aiId||'companion')。
  const lastMsgByConv = useMemo(() => {
    const byConv = new Map<string, (typeof messages)[number]>();
    for (const m of messages) byConv.set(m.roomId ? `room:${m.roomId}` : `solo:${m.aiId || 'companion'}`, m);
    return byConv;
  }, [messages]);
  const lastMsgOf = (isRoom: boolean, id: string) => lastMsgByConv.get(isRoom ? `room:${id}` : `solo:${id}`);
  const lastTs = (isRoom: boolean, id: string) => lastMsgOf(isRoom, id)?.timestamp ?? 0;
  // 一七六〇批：会话列表草稿角标。一七一〇让草稿跨运行永生后，「忘在某个角色那里的
  // 半截话」不会再自己消失——但它埋在账本里没人看得见。这里在抽屉打开的瞬间读一次
  // 持久账本（400ms 防抖意味着正在打字的当前会话可能还没落盘，但当前会话本就不标
  // ——它的草稿就在眼前的输入框里），非当前会话且有草稿的行，预览行换成微信式
  // 「[草稿] 头几个字」红标，一眼看见哪句话还没说完。纯显示层：不碰账本内容。
  const draftLedger = useMemo(() => (leftDrawer ? new Map(readPersistedDrafts()) : null), [leftDrawer]);
  const draftPreviewOf = (convKey: string, activeConv: boolean): string => {
    if (!draftLedger || activeConv) return '';
    return draftLedger.get(convKey) || '';
  };
  const roleRow = (r: Role) => {
    const last = lastMsgOf(false, r.id);
    const active = !currentRoomId && currentAiId === r.id;
    const draft = draftPreviewOf(`solo:${r.id}`, active);
    const unread = (unreadChatRoles || []).includes(r.id); // 二五六批：TA主动说过话而你还没看
    return (
      <div key={`role-${r.id}`} className={`w-full flex items-center transition-colors ${active ? 'bg-accent/8' : 'hover:bg-cream-dark/20'}`}>
        <button onClick={() => { setCurrentAiId(r.id); setLeftDrawer(false); }} className="flex-1 flex items-center gap-3 pl-4 py-3 text-left min-w-0">
          <span className="relative shrink-0">
            <RoleAvatar name={r.name} color={r.color} avatar={r.avatar} size={44} />
            {unread && <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-rose-warm border-2 border-white dark:border-[var(--color-chat-drawer-bg,#15120f)]" title="TA说了新话" />}
          </span>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[14px] text-brown truncate">{r.name}</span>
              <span className="text-[9px] text-brown-light/40 shrink-0 truncate max-w-[42%]">{roleTransportLabel(r)}</span>
            </div>
            <div className="text-[11px] text-brown-light/45 truncate">
              {draft
                ? <><span className="text-rose-warm/85">[草稿]</span> {draft.slice(0, 24)}</>
                : (last ? `${last.role === 'user' ? '我: ' : ''}${stripDisplayProtocols(last.content).slice(0, 24)}` : '还没聊过')}
            </div>
          </div>
        </button>
        <button onClick={() => setRoleMenu(r)} title="更多操作" className="px-2.5 py-3 text-brown-light/30 hover:text-brown shrink-0"><MoreVertical size={18} /></button>
      </div>
    );
  };
  const roomRow = (room: Room) => {
    const last = lastMsgOf(true, room.id);
    const active = currentRoomId === room.id;
    const draft = draftPreviewOf(`room:${room.id}`, active);
    return (
      <div key={`room-${room.id}`} className={`w-full flex items-center transition-colors ${active ? 'bg-accent/8' : 'hover:bg-cream-dark/20'}`}>
        <button onClick={() => { setCurrentRoom(room.id); setLeftDrawer(false); }} className="flex-1 flex items-center gap-3 pl-4 py-3 text-left min-w-0">
          <RoleAvatar name={room.name} group={!room.avatar} avatar={room.avatar} color="#94a683" size={44} />
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[14px] text-brown truncate">{room.name}</span>
              <span className="text-[9px] text-brown-light/40 shrink-0">{room.memberIds.length + 1}人</span>
            </div>
            <div className="text-[11px] text-brown-light/45 truncate">
              {draft
                ? <><span className="text-rose-warm/85">[草稿]</span> {draft.slice(0, 20)}</>
                : (last ? `${last.role === 'user' ? '我: ' : `${roleName(last.aiId)}: `}${stripDisplayProtocols(last.content).slice(0, 20)}` : '还没聊过')}
            </div>
          </div>
        </button>
        <button onClick={() => setRoomMenu(room)} title="更多操作" className="px-2.5 py-3 text-brown-light/30 hover:text-brown shrink-0"><MoreVertical size={18} /></button>
      </div>
    );
  };
  // 置顶区：角色+群混排，按"最新消息时间"从新到旧。未置顶的按类型(角色/群聊)分组。
  const pinnedMixed = [
    ...roles.filter((r) => r.pinned).map((r) => ({ kind: 'role' as const, id: r.id, data: r, ts: lastTs(false, r.id) })),
    ...rooms.filter((r) => r.pinned).map((r) => ({ kind: 'room' as const, id: r.id, data: r, ts: lastTs(true, r.id) })),
  ].sort((a, b) => b.ts - a.ts);
  const unpinnedRoles = roles.filter((r) => !r.pinned);
  const unpinnedRooms = rooms.filter((r) => !r.pinned);
  // 当前正在看的会话：单聊=角色槽；群聊=本房间的【所有成员槽】(并行群聊时房里每人各一个流式槽)。
  const singleKey = streamKey(currentAiId, null);
  const viewKey = singleKey; // 单聊用；群聊改渲染下面的 activeRoomKeys 多槽
  const sessionKey = inRoom && currentRoomId ? `room:${currentRoomId}` : singleKey; // 会话标识(切会话副作用用)
  const historyKey = inRoom && currentRoomId ? `room:${currentRoomId}` : `solo:${currentAiId}`;
  // 单聊：只订阅"这个角色槽有没有在流"这个布尔值(性能点，逐字增量走 StreamingSection)。
  const singleStreaming = useChatStore((s) => {
    const slot = s.streams[singleKey];
    return !!slot;
  });
  const activeRoomStreamKeys = useChatStore((s) => (inRoom && currentRoomId)
    ? Object.keys(s.streams).filter((k) => {
      const slot = s.streams[k];
      return slot?.roomId === currentRoomId;
    }).sort().join('|')
    : '');
  const activeRoomKeys = activeRoomStreamKeys ? activeRoomStreamKeys.split('|') : [];
  const showStreaming = inRoom ? activeRoomKeys.length > 0 : singleStreaming;
  // 有界找回已暂停（recovering && recoveryPaused 且无正文/思考/换窗/同窗压缩等待）：
  // 上方仍保留带重试/取消的静态提示胶囊，但底部输入栏不再冒充“正在生成”锁成停止方块；
  // 用户可直接发送新消息（flushOutbox 与 parkUncertainPrivateSlot 会安全泊走旧暂停槽）。
  const singleRecoveryPaused = useChatStore((s) => {
    const slot = s.streams[singleKey];
    return !!slot && !!slot.recoveryPaused && !!slot.recovering
      && !slot.compactDeferred && !slot.content && !slot.thinking && !slot.rotationPending;
  });
  const inputStreaming = inRoom ? showStreaming : (singleStreaming && !singleRecoveryPaused);
  // 切换会话(换角色/进出群聊)时清掉挂着的引用，别把上个会话的引用带过去；并恢复默认的最近消息窗口。
  // 二五四批·渲染层探子🔴：切会话必须清多选态——以前"已选N条"跨会话残留，此时点删除/收藏
  // 会按id对全局messages操作，静默删掉/收走另一个会话里当前根本看不见的消息(准数据丢失)。
  useEffect(() => {
    setQuoteMsg(null);
    setRenderLimit(INITIAL_CHAT_RENDER_LIMIT);
    setSelectMode(false);
    setSelectedIds(new Set());
    void ensureConversationHistory(currentAiId, inRoom ? currentRoomId : undefined);
  }, [sessionKey, currentAiId, currentRoomId, inRoom, ensureConversationHistory]);
  // 单聊只看无 roomId 且属于当前角色的消息；群聊只看当前房间的消息。
  const hiddenBefore = chatHiddenBefore?.[currentAiId] || 0;
  const roomHidden = currentRoomId ? (chatHiddenBefore?.[currentRoomId] || 0) : 0;
  const displayRoleIds = useMemo(() => inRoom
    ? messages.filter(message => message.roomId === currentRoomId).map(message => message.aiId || '').filter(Boolean)
    : [currentAiId], [messages, inRoom, currentRoomId, currentAiId]);
  const automaticHiddenIds = useAutomaticRotationHiddenIds(displayRoleIds);
  const automaticDisplayRevision = useAutomaticRotationDisplayRevision(displayRoleIds);
  // 菜单/额度/输入栏等状态变化不重新扫描已加载历史；只复用显示结果，不裁剪或删除原文。
  const visibleMessages = useMemo(() => {
    const hiddenSet = new Set([...(hiddenMsgIds || []), ...automaticHiddenIds]);
    return (inRoom
    ? messages.filter((m) => m.roomId === currentRoomId && m.timestamp > roomHidden)
    : messages.filter((m) => !m.roomId && (m.aiId || 'companion') === currentAiId && m.timestamp > hiddenBefore)
    ).filter((m) => !hiddenSet.has(m.id)); // 单条隐藏的不显示(记录不删，可在设置/收藏外恢复)
  }, [messages, inRoom, currentRoomId, currentAiId, roomHidden, hiddenBefore, hiddenMsgIds, automaticHiddenIds]);
  // 性能：只渲染最近 renderLimit 条(手机上历史几百条×每条拆多气泡=几千DOM会巨卡)。顶部按钮加载更早。
  // 2026-09-20 用户要求最近 15 条。首挂载和切会话共用同一默认值，避免 effect 又扩回 60 条。
  const [renderLimit, setRenderLimit] = useState(INITIAL_CHAT_RENDER_LIMIT);
  // A confirmed display-ledger change must also close an expanded history view.
  useEffect(() => {
    setRenderLimit(INITIAL_CHAT_RENDER_LIMIT);
    }, [sessionKey, hiddenBefore, roomHidden, automaticHiddenIds.length, automaticDisplayRevision]);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const shownMessages = visibleMessages.length > renderLimit ? visibleMessages.slice(-renderLimit) : visibleMessages;
  const latestAssistantIndexByRole = new Map<string, number>();
  shownMessages.forEach((message, index) => {
    if (message.role === 'assistant') latestAssistantIndexByRole.set(inRoom ? String(message.aiId || '') : String(currentAiId || ''), index);
  });
  const activities = useActivityStore((state) => state.activities);
  const dockActivities = useMemo(() => {
    const rows = Object.values(activities)
      .filter((activity) => !inRoom && activity.aiId === currentAiId
        // A task that was already running when the user opened a new window stays visible
        // while it is still running, so its progress cannot disappear mid-flight. Once it
        // reaches a terminal state, however, it belongs to the old window and must be
        // removed even if its final update arrived after the display boundary. Checking
        // updatedAt here used to keep every late completion pinned into the new window.
        && isChatActivityVisibleAfterBoundary(activity, hiddenBefore))
      .sort((a, b) => a.startedAt - b.startedAt || a.updatedAt - b.updatedAt);
    // 旧版本可能已经把同一 requestId 的看图/读网页卡保存成 canonical + :history: 两份。
    // 渲染前按“任务种类×角色×消息锚点”收成一张，并优先保留非 history 的权威行。
    const byLogicalTask = new Map<string, RoleActivityProgress>();
    for (const activity of rows) {
      const logicalKey = ['vision', 'read-webpage'].includes(activity.kind) && activity.anchorMessageId
        ? `${activity.kind}:${activity.aiId}:${activity.anchorMessageId}`
        : activity.id;
      const prior = byLogicalTask.get(logicalKey);
      if (!prior || (prior.id.includes(':history:') && !activity.id.includes(':history:'))) byLogicalTask.set(logicalKey, activity);
    }
    return [...byLogicalTask.values()].sort((a, b) => a.startedAt - b.startedAt || a.updatedAt - b.updatedAt);
  }, [activities, currentAiId, hiddenBefore, inRoom]);
  // 图片/网页回复可能从断线找回、重连整包或冷启动恢复路径落地。只要对应用户消息后已经有
  // 当前角色的真实回复，就把仍悬着的读取卡收成“已完成”，不再依赖某一种实时 result 事件。
  useEffect(() => {
    if (inRoom) return;
    for (const activity of Object.values(activities)) {
      if (activity.aiId !== currentAiId || !['vision', 'read-webpage'].includes(activity.kind)
        || ['completed', 'failed', 'interrupted'].includes(activity.state)) continue;
      const prefix = `${activity.kind}:${activity.aiId}:`;
      const anchorMessageId = activity.anchorMessageId
        || (activity.id.startsWith(prefix) ? activity.id.slice(prefix.length) : '');
      const anchorIndex = visibleMessages.findIndex((message) => message.id === anchorMessageId);
      if (anchorIndex < 0) continue;
      const reply = visibleMessages.slice(anchorIndex + 1).find((message) =>
        message.role === 'assistant'
        && !message.isSystem
        && (message.aiId || 'companion') === activity.aiId
        && (!message.replyRequestId || message.replyRequestId === anchorMessageId)
        && message.timestamp >= activity.startedAt - 2000);
      if (!reply) continue;
      if (!activity.anchorMessageId) useActivityStore.getState().updateLocal(activity.id, { anchorMessageId });
      useActivityStore.getState().finishLocal(
        activity.id,
        'completed',
        activity.kind === 'vision'
          ? '已收到本轮角色回复；是否看清图片，以角色的回复为准。'
          : '网页正文已经读取并交给当前角色，回复也已完成。',
        '已完成',
      );
    }
  }, [activities, currentAiId, inRoom, visibleMessages]);
  const attributionWarnings = useMemo(
    () => buildUserQuoteAttributionWarnings(visibleMessages),
    // visibleMessages 是过滤后的新数组；以下字段不变时，其来源内容也不变，避免流式期反复扫描长历史。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [messages, inRoom, currentRoomId, currentAiId, roomHidden, hiddenBefore, hiddenMsgIds],
  );
  // 消息数量到达渲染上限后，新消息会替换最早一条，length 不会变化。磨砂观察器必须依消息身份刷新，
  // 否则会继续观察已经卸载的旧行，导致新气泡只剩透明底色。
  const shownMessageIds = shownMessages.map((message) => message.id).join('|');
  // 自动贴底只能听当前会话的可见内容。messages 是所有角色共用的大数组；旧实现直接依赖它，
  // B 角色在后台补历史/漫游落消息时也会让正在看的 A 页面执行两次 rAF 贴底，正是“偶发抽一下”
  // 的来源之一。内容长度纳入指纹，兼容同 id 占位消息被原位替换为图片/正文的路径。
  const shownMessageLayoutKey = shownMessages.map((message) => [
    message.id,
    message.content?.length || 0,
    message.images?.length || 0,
    message.thinking?.length || 0,
    message.innerVoice?.length || 0,
  ].join(':')).join('|');
  // 主标签切换时 ChatWindow 会保留在 DOM 里但变成 display:none。可见性测量必须知道
  // 聊天页何时真正显示，不能在隐藏态把所有气泡误判成离屏后一直不再同步。
  const currentPage = useAppStore((s) => s.currentPage);
  // 短反馈统一挂到 document.body 顶部，避免被聊天舞台、键盘或底部导航裁掉。
  // 群聊按当前房间的任一成员槽显示换窗状态；单聊只看当前角色槽。
  const rotationPending = useChatStore((s) => inRoom && currentRoomId
    ? Object.values(s.streams).some((slot) => slot.roomId === currentRoomId && slot.rotationPending)
    : !!s.streams[singleKey]?.rotationPending);
  const topToast = rotationPending ? '正在自动换窗口，请不要重复发送；完成后会自动继续。' : msgToast;
  const chatToastVisible = currentPage === 'chat' || minimalChatMode || isGameOverlayShell();
  const earlierInMemory = Math.max(0, visibleMessages.length - shownMessages.length);
  const hasEarlier = earlierInMemory > 0 || !!historyHasEarlier[historyKey];
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  // 四二二批·磨砂气泡真实可调：旧省命阀只给最后24条消息开 backdrop-filter，往上翻后
  // 历史气泡会突然变成只有半透明、没有模糊，导致主题定制里的“模糊度”看似失效。
  // 改为只给视口附近的消息行开实时取样：任何正在看的新/旧气泡都真磨砂，同时始终把
  // GPU 合成层限制在约两屏范围，兼顾手机稳定性。最近24条仍由 CSS 兜底，避免首帧闪烁。
  useLayoutEffect(() => {
    // 主标签切换会把聊天页设为 display:none，此时根矩形是零高度。保留上次已知的
    // 可见状态，等回到聊天页后再用真实尺寸同步，避免磨砂被隐藏态的零尺寸测量清掉。
    if (currentPage !== 'chat') return;
    const root = scrollContainerRef.current;
    if (!root) return;
    // iOS PWA 的嵌套滚动容器偶尔不会及时送 IntersectionObserver 首帧/滚动回调。
    // 先用可见矩形同步一次，再在滚动时每帧补一遍；最多处理 renderLimit 的行，不扩大 GPU 取样范围。
    let frame = 0;
    let observer: IntersectionObserver | null = null;
    const observedRows = new WeakSet<HTMLElement>();
    const observeRows = () => {
      if (!observer) return;
      root.querySelectorAll<HTMLElement>('.msg-row').forEach((row) => {
        if (!observedRows.has(row)) {
          observedRows.add(row);
          observer?.observe(row);
        }
      });
    };
    const syncVisibleRows = () => {
      frame = 0;
      const rootRect = root.getBoundingClientRect();
      if (document.hidden || rootRect.width < 1 || rootRect.height < 1) return;
      const top = rootRect.top - 140;
      const bottom = rootRect.bottom + 140;
      const rows = Array.from(root.querySelectorAll<HTMLElement>('.msg-row'));
      const visibleRows = rows.filter((row) => {
        const rect = row.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && rect.bottom >= top && rect.top <= bottom;
      });
      // iOS 回前台时会短暂报告一帧空/错位几何。此时清掉全部 visible 类会让
      // 半透明气泡先失去磨砂再恢复；保留上一帧，等 ResizeObserver 给出有效尺寸。
      if (rows.length > 0 && visibleRows.length === 0) return;
      const visibleSet = new Set(visibleRows);
      rows.forEach((row) => row.classList.toggle('bubble-frost-visible', visibleSet.has(row)));
      observeRows();
    };
    const requestSync = () => {
      if (!frame) frame = requestAnimationFrame(syncVisibleRows);
    };
    const viewport = window.visualViewport;
    const syncWhenVisible = () => { if (!document.hidden) requestSync(); };
    const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(requestSync) : null;
    syncVisibleRows();
    resizeObserver?.observe(root);
    root.addEventListener('scroll', requestSync, { passive: true });
    window.addEventListener('resize', requestSync);
    window.addEventListener('pageshow', syncWhenVisible);
    document.addEventListener('visibilitychange', syncWhenVisible);
    viewport?.addEventListener('resize', requestSync);
    viewport?.addEventListener('scroll', requestSync);
    if (typeof IntersectionObserver === 'undefined') {
      return () => {
        resizeObserver?.disconnect();
        root.removeEventListener('scroll', requestSync);
        window.removeEventListener('resize', requestSync);
        window.removeEventListener('pageshow', syncWhenVisible);
        document.removeEventListener('visibilitychange', syncWhenVisible);
        viewport?.removeEventListener('resize', requestSync);
        viewport?.removeEventListener('scroll', requestSync);
        if (frame) cancelAnimationFrame(frame);
        root.querySelectorAll<HTMLElement>('.msg-row').forEach((row) => row.classList.remove('bubble-frost-visible'));
      };
    }
    observer = new IntersectionObserver(() => {
      // WebKit 偶尔给嵌套滚动容器过期的 isIntersecting；它只负责唤醒，最终状态一律按真实矩形写回。
      requestSync();
    }, {
      root,
      rootMargin: '140px 0px',
      threshold: 0,
    });
    observeRows();
    // 新消息、流式结算与加载更早历史都会插入/替换行。立即安排一次可见性同步，
    // 并把新行交给同一观察器，避免“新气泡只有透明度”的短暂或永久退化。
    const mutationObserver = new MutationObserver(requestSync);
    mutationObserver.observe(root, { childList: true });
    return () => {
      observer.disconnect();
      mutationObserver.disconnect();
      resizeObserver?.disconnect();
      root.removeEventListener('scroll', requestSync);
      window.removeEventListener('resize', requestSync);
      window.removeEventListener('pageshow', syncWhenVisible);
      document.removeEventListener('visibilitychange', syncWhenVisible);
      viewport?.removeEventListener('resize', requestSync);
      viewport?.removeEventListener('scroll', requestSync);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [sessionKey, currentPage, renderLimit, shownMessageIds]);
  // 四一六批：输入框必须真正悬在消息滚动层上方，气泡才能从它后面经过并透过磨砂被看见。
  // overlay 高度会随收纳模式、textarea多行、附件和引用卡变化；用 ResizeObserver 实测，
  // 再把同等高度补到消息内容末尾，保证“能经过玻璃”和“最后一条能完整滚到玻璃上方”同时成立。
  const composerOverlayRef = useRef<HTMLDivElement>(null);
  const [composerOverlayHeight, setComposerOverlayHeight] = useState(0);
  useLayoutEffect(() => {
    const el = composerOverlayRef.current;
    if (!el) return;
    const measure = () => {
      const next = Math.ceil(el.getBoundingClientRect().height);
      setComposerOverlayHeight((prev) => (prev === next ? prev : next));
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  // 二五四批：「查看更早」的滚动锚定——点按前记高度，渲染后回补scrollTop，正在读的内容不被顶飞。
  const loadEarlierAnchorRef = useRef<{ h: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = scrollContainerRef.current; const prev = loadEarlierAnchorRef.current;
    if (el && prev) { el.scrollTop = prev.top + (el.scrollHeight - prev.h); loadEarlierAnchorRef.current = null; }
  }, [renderLimit, visibleMessages.length]);
  // 二五六批：正在看这个单聊(且App在前台)就把该角色的未读点清掉——消息落地时正看着不打点，
  // 后台落的回到前台看见即清。依赖带visibleMessages.length：看着的时候新消息落地也即刻清。
  // 二五八批·自审P2：判据必须带currentPage——ChatWindow用display:none常驻挂载，人在别的tab时
  // 这个effect也在跑，不看页就清=红点永远亮不起来。
  useEffect(() => {
    const clearIfViewing = () => {
      const st = useAppStore.getState();
      if (!inRoom && currentAiId && document.visibilityState === 'visible'
        && (st.currentPage === 'chat' || st.minimalChatMode)) clearChatUnread(currentAiId); // 极简模式=人就在聊天页
    };
    clearIfViewing();
    document.addEventListener('visibilitychange', clearIfViewing);
    return () => document.removeEventListener('visibilitychange', clearIfViewing);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inRoom, currentAiId, visibleMessages.length, currentPage]);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showNewSessionConfirm, setShowNewSessionConfirm] = useState(false);
  // 额度模式必须二次确认：点模式按钮只预选，不得在确认前改角色配置。
  const [quotaModeConfirm, setQuotaModeConfirm] = useState<{
    roleId: string;
    roleName: string;
    from: ChatQuotaMode;
    to: ChatQuotaMode;
  } | null>(null);
  const quotaModeDialogRef = useRef<HTMLDivElement>(null);
  const quotaModeCancelRef = useRef<HTMLButtonElement>(null);
  const quotaModeTriggerRef = useRef<HTMLButtonElement | null>(null);
  // 安全默认焦点放在“取消”而不是确认；Esc、Tab 环与关闭后的焦点归还让键盘/读屏也是真二次确认。
  useEffect(() => {
    if (!quotaModeConfirm) return;
    const returnFocus = quotaModeTriggerRef.current;
    const focusFrame = window.requestAnimationFrame(() => quotaModeCancelRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setQuotaModeConfirm(null);
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = quotaModeDialogRef.current;
      if (!dialog) return;
      const focusable = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter((node) => !node.hasAttribute('hidden'));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', onKeyDown);
      window.requestAnimationFrame(() => returnFocus?.focus());
    };
  }, [quotaModeConfirm]);
  // 二四五批·开窗账认换血边界（用户0719"只算手动开窗根本不准确"）：弹窗打开时问一次桥接 /quota 的
  // rotatedAt（显式会话键→最近一次换血时刻），单聊里若这段对话换过血，就多显示"最新一段会话"的账。
  // 只读查询零额度；纯CLI角色/没配订阅=拿不到就不显示（那些路本来也没有换血）。
  const [rotationAudit, setRotationAudit] = useState<RotationAudit | null>(() => readRotationAudit(currentAiId));
  useEffect(() => {
    if (!showNewSessionConfirm) return;
    const { roles: rs, subscriptionService: sub, apiConnections: conns } = useAppStore.getState() as any;
    const role = rs.find((r: any) => r.id === currentAiId);
    const cached = readRotationAudit(currentAiId);
    setRotationAudit(cached);
    const ledgerReq = rotationLedgerRequest(role, conns || [], sub?.baseUrl || '');
    if (!ledgerReq) {
      if (!cached) setRotationAudit({ at: {}, meta: {}, latest: null, total: 0, cold: 0, unavailable: true });
      return;
    }
    fetch('/api/sub-quota', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify(ledgerReq),
    })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => {
        const fresh = saveRotationAudit(currentAiId, d);
        if (fresh) setRotationAudit(fresh);
        else if (!cached) setRotationAudit({ at: {}, meta: {}, latest: null, total: 0, cold: 0, unavailable: true });
      })
      .catch(() => {
        // 一次断网/401/桥接重启只能标记暂不可核对，绝不能把已保存的真实换血账覆盖成0。
        if (!cached) setRotationAudit({ at: {}, meta: {}, latest: null, total: 0, cold: 0, unavailable: true });
      });
  }, [showNewSessionConfirm, currentAiId]);
  // 手动开窗默认只做零模型共同时间线检查点；用户明确勾选时，才让角色自己的通道先整理一段交接。
  // 旧版默认勾选会在肥/坏原窗上反复烧额度；现在把选择权还给用户，且不再后台偷偷触发。
  const nsBusy = false; // 任务启动后立即转移到 App 级悬浮卡；确认层不再承担进度状态
  const [nsNote, setNsNote] = useState('');
  const [nsDistill, setNsDistill] = useState(false);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [showTokenPanel, setShowTokenPanel] = useState(false);
  const [manualCompactConfirm, setManualCompactConfirm] = useState<{ scope: string; roleName: string; submit: () => void; resumeOriginal?: boolean } | null>(null);
  const tokenUsage = useChatStore((s) => s.tokenUsage);
  const cumulativeTokens = useAppStore((s) => s.cumulativeTokens);
  // 顶栏 token 改成「当前角色·当天」总量（跨会话/刷新都对，读持久的 tokenDaily 按天流水）。
  const tokenDaily = useAppStore((s) => s.tokenDaily);
  const todayKey = bjDayKey(); // 三六二〇批：token日账三面(写appStore/读这里/设置页图表)同批同换北京日键
  const dayTotOf = (id: string) => { const c = tokenDaily?.[id]?.[todayKey]; return c ? c.input + c.output + c.cacheRead + c.cacheCreate : 0; };
  const todayTok = inRoom ? (currentRoom?.memberIds || []).reduce((a, id) => a + dayTotOf(id), 0) : dayTotOf(currentAiId);
  // 顶栏额度：订阅脑子(GPT/Gemini/Claude)平台不给真实剩余额度→老实标「订阅·不按量」；
  // 中转站(API)角色→查它的真实余额显示。不再用本地瞎估的"剩%"。
  // 额度徽章：取数逻辑抽在 useQuotaBadge(候选⑦轻拆分)，行为与旧内联版逐字一致。
  const quota = useQuotaBadge({
    inRoom, currentAiId, currentRole, apiConnections, subscriptionService, showStreaming,
    conversationKey: currentRole ? conversationKeyFor(currentRole.id, null) : undefined,
  });
  const closeManualCompactConfirm = useCallback(() => setManualCompactConfirm(null), []);
  useEffect(() => { setManualCompactConfirm(null); }, [quota.manualCompactConfirmationScope]);
  // 1112 I4：终态卡的「开新窗口 / 重试压缩」复用右侧抽屉里同一个确认层，不另起入口。
  const openNewWindowConfirm = useCallback(() => {
    setNsDistill(false); setNsNote(''); setRightDrawer(false); setShowNewSessionConfirm(true);
  }, []);
  useEffect(() => {
    const onAction = (rawEvent: Event) => {
      const detail = (rawEvent as CustomEvent<Partial<HoldTerminalActionDetail>>).detail;
      if (inRoom || !detail || detail.aiId !== currentAiId) return;
      if (detail.action === 'open-window') {
        openNewWindowConfirm();
      } else if (detail.action === 'compact') {
        if (!quota.manualCompact || !quota.manualCompactConfirmationScope || quota.manualCompactBusy) return;
        const submit = quota.manualCompact, scope = quota.manualCompactConfirmationScope;
        setManualCompactConfirm({ scope, roleName: currentRole?.name || '当前角色', submit: () => submit(scope) });
      }
    };
    window.addEventListener(HOLD_TERMINAL_ACTION_EVENT, onAction);
    return () => window.removeEventListener(HOLD_TERMINAL_ACTION_EVENT, onAction);
  }, [inRoom, currentAiId, currentRole?.name, openNewWindowConfirm, quota.manualCompact, quota.manualCompactConfirmationScope, quota.manualCompactBusy]);
  const roomQuotaRoles = useMemo(
    () => inRoom ? (currentRoom?.memberIds || []).map((id) => roles.find((role) => role.id === id)).filter((role): role is Role => !!role) : [],
    [inRoom, currentRoom, roles],
  );
  const roomQuota = useRoomMemberQuotas({
    // 进群即预取当前读数；用户点开面板时不再先看到群聊初始额度再跳到最新值。
    enabled: inRoom,
    roles: roomQuotaRoles,
    apiConnections,
    subscriptionService,
    showStreaming,
    roomId: currentRoomId || undefined,
  });
  const roomQuotaCompact = useMemo(() => {
    if (!inRoom || !roomQuota.rows.length) return '';
    const rows = roomQuota.rows.slice(0, 3).map(compactRoomQuotaLabel);
    const extra = roomQuota.rows.length > 3 ? ` +${roomQuota.rows.length - 3}` : '';
    return `${rows.join(' · ')}${extra}`;
  }, [inRoom, roomQuota.rows]);

  const nearBottomRef = useRef(true); // 用户是否本来就贴着底部(决定要不要自动跟随，滚上去看历史时不硬拽)
  // 附件转换发生在消息真正进入持久 outbox 之前；这段时间也属于同角色发送事务，手动开窗必须等它结束。
  const sendPreparationRoleRef = useRef<string | null>(null);
  // 硬贴到底：直接顶满 scrollTop，比 smooth scrollIntoView 更可靠——后者在内容高度还在变(图片/长回复)时会落在半空、贴不到底。
  const snapToBottom = useCallback(() => {
    const c = scrollContainerRef.current;
    if (c && !document.hidden && c.clientHeight > 0) c.scrollTop = c.scrollHeight;
  }, []);
  // 兼容旧调用签名(按钮/进页面用)；一律走硬贴底，保证一定到底。
  const scrollToBottom = useCallback((_behavior: ScrollBehavior = 'smooth') => {
    snapToBottom();
  }, [snapToBottom]);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el || document.hidden || el.clientHeight === 0) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    nearBottomRef.current = distanceFromBottom < 120;
    setShowScrollDown(distanceFromBottom > 150);
    // 二一五〇批：滚回底部即销「下面有新消息」的账（高频路径，0→0 走 React 空转直接跳过重渲染）。
    if (nearBottomRef.current) setNewBelow((v) => (v === 0 ? v : 0));
  }, []);

  // 二一五〇批：翻旧消息期间 TA 回话零提示——nearBottom 礼貌滚动（滚上去不硬拽）落地后，
  // 回到底部钮永远一个样，读历史时角色回话/群成员连发只能靠自己猜。这里给按钮记一本
  // 「下面来了几条新消息」的账：只数当前会话尾段新增的 assistant 非系统小注（自己发的、
  // 隐藏的催促都不算），贴底(<120px)/切会话/点按钮三路清零，99+ 封顶防爆版面。
  const [newBelow, setNewBelow] = useState(0);
  const newsBaseRef = useRef<{ key: string; len: number }>({ key: sessionKey, len: visibleMessages.length });
  useEffect(() => {
    const base = newsBaseRef.current;
    const len = visibleMessages.length;
    if (base.key !== sessionKey) {
      newsBaseRef.current = { key: sessionKey, len };
      setNewBelow(0);
      return;
    }
    if (len <= base.len) {
      // 清空/删除/隐藏导致缩短：只重定基线，不产生计数。
      newsBaseRef.current.len = len;
      return;
    }
    const appended = visibleMessages.slice(base.len - len);
    newsBaseRef.current.len = len;
    if (nearBottomRef.current) {
      setNewBelow((v) => (v === 0 ? v : 0));
      return;
    }
    const fresh = appended.filter((m) => m.role === 'assistant' && !isSystemNoticeMessage(m)).length;
    if (fresh > 0) setNewBelow((v) => Math.min(999, v + fresh));
    // visibleMessages 每帧新数组，真源是 messages+会话作用域；按真源触发即可。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, sessionKey]);

  // 发消息 / 收到回复 / 正在思考：只要用户本来就贴着底，就自动硬贴到底。
  // 首次同步写在 layout effect：切会话补回 IndexedDB 历史时，新列表在浏览器绘制前已经到底，
  // 不再先露出旧 scrollTop/空白再往下跳；rAF 与延时只兜底图片等迟到高度。
  useLayoutEffect(() => {
    if (!nearBottomRef.current) return;
    snapToBottom();
    // 图片等迟到布局仍可跟随，但排队期间用户已翻历史时不能再拉回底部。
    const followIfStillAtBottom = () => { if (nearBottomRef.current) snapToBottom(); };
    const raf = requestAnimationFrame(followIfStillAtBottom);
    const t = setTimeout(followIfStillAtBottom, 180);
    return () => { cancelAnimationFrame(raf); clearTimeout(t); };
  }, [shownMessageLayoutKey, showStreaming, snapToBottom]);

  // 流式增量的自动跟随：不经过 React 渲染(ChatWindow 已不订阅流式内容)，改用 store 瞬态订阅——
  // 本会话的槽一有新内容且用户贴着底，就 rAF 贴一次底。零重渲、跟手。
  useEffect(() => {
    const unsub = useChatStore.subscribe((s, prev) => {
      if (s.streams === prev.streams) return;
      let changed = false;
      if (inRoom && currentRoomId) {
        // 群聊：本房间任一成员槽有新内容，就跟随贴底(并行多槽都算)。
        for (const k of Object.keys(s.streams)) {
          if (s.streams[k]?.roomId === currentRoomId && s.streams[k] !== prev.streams[k]) { changed = true; break; }
        }
      } else {
        changed = s.streams[singleKey] !== prev.streams[singleKey];
      }
      if (changed && nearBottomRef.current) requestAnimationFrame(snapToBottom);
    });
    return unsub;
  }, [inRoom, currentRoomId, singleKey, snapToBottom]);

  const inputFocusedRef = useRef(false);
  const composerFocusEpochRef = useRef(0);
  const retainedKeyboardFocusRef = useRef<{ textarea: HTMLTextAreaElement; epoch: number } | null>(null);
  // 发送按钮 click 内的主动 blur 会比 iOS 键盘关闭几何先到；MessageInput 通过这枚
  // ref 预挂关闭闩，避免失焦后的过渡帧提前改写壁纸基线或启动第二套 composer 动画。
  const keyboardDismissPrearmRef = useRef<(() => void) | null>(null);
  // 七八〇批：composer 定位父容器(.chat-page-stage)的实测底边是键盘抬升量的锚——
  // WebKit 键盘期用文档滚动/内层容器UA滚动/盒子平移把页面上顶时，旧公式会把输入卡
  // 多抬整段位移量（输入框与键盘之间出现大缝）。
  const chatStageRef = useRef<HTMLDivElement | null>(null);
  // 四三五〇批更正：index.html 已拔除 interactive-widget=resizes-content（iOS 对它时灵时不灵，
  // 灵的会话里布局视口缩但 app 壳不缩＝UA 整页上滚+键盘账恒 0，0813 真机实锤），全会话统一
  // overlay 世界：键盘悬浮、布局视口不缩，抬升全靠下面这套 JS 键盘账(kbPad)——它就是唯一账本。
  // 这里只做"藏底部导航栏"，且关键：跟【键盘是否真的在】挂钩，不能只看输入框聚焦——
  // 否则用输入法自带"收起"键关掉键盘但输入框仍聚焦时，导航栏会一直不回来(用户报的正是这个)。
  // 检测法：持续记住无键盘可见底边；键盘打开时只补“布局底边仍高于视觉底边”的残余。
  // 因此原生全缩/部分缩/不缩都落在同一个底边，后续聚焦不会继承上一轮的兜底高度。
  const [kbPad, setKbPad] = useState(0);
  // 八二三收口：键盘开关与 kbPad 必须属于同一枚 React 布局快照。旧实现先在采样器里
  // 同步摘 body.kb-open，再异步 setKbPad(0)：两次绘制之间 composer 会短暂拿到
  // “上一帧键盘高 + 关闭态 74px dock 留位”，这就是实机所见的越位后回弹；壁纸壳也
  // 在同一条缝里先展开、后改画布。现在开关只在七一〇提交闸与 kbPad 同批写入，
  // useLayoutEffect 再在浏览器绘制前挂摘全局类，四份几何只存在一个可见终态。
  const [kbOpen, setKbOpen] = useState(false);
  // The native keyboard can snapshot the page canvas before React receives the
  // second focus/resize sequence. Keep a full, no-keyboard wallpaper canvas
  // alive for the whole time the chat page is mounted instead of creating it
  // only after `keyboardOpen` becomes true.
  const [keyboardCanvasHeight, setKeyboardCanvasHeight] = useState(() => {
    const vv = window.visualViewport;
    const baselineHeight = Math.max(1, Math.round(window.innerHeight || 0), Math.round((vv?.height || 0) + Math.max(0, vv?.offsetTop || 0)));
    return resolveKeyboardCanvasHeight({
      baselineHeight,
      layoutWidth: window.innerWidth,
      screenHeight: window.screen?.height,
      screenWidth: window.screen?.width,
    });
  });
  const [keyboardBridgeWidth, setKeyboardBridgeWidth] = useState(() => Math.max(1, Math.round(window.innerWidth || 0)));
  const [keyboardWallpaperDimensions, setKeyboardWallpaperDimensions] = useState<ThemeImageDimensions | null>(null);
  const restingWallpaperGeometryRef = useRef({ backgroundSize: 'cover', renderTop: 0 });
  // 〇九一一批·壁纸零缩放：聚焦锁存的几何在图片原始尺寸读到前还是相对关键字 cover——它没有
  // 固定像素，画布盒子在键盘期一变（可见底边+平移补高）就会被重新 cover＝壁纸跟着键盘缩放。
  // 根因修法：锁存瞬间用同一壁纸 URL 同步探测（壁纸已画在屏上＝必然已解码）读出自然尺寸，
  // 按静息画布盒子换算成 cover 等效像素值立即锁存；像素值一到位，盒子怎么动都不会重裁。
  // 同步探测失败才保留异步 onload 读回路径。画布盒子永不锁存、每帧发布实时值（六二一批
  // 物理下限、旋转/变宽实时生效）。锁只在键盘收起帧或 source 清空时释放。
  const keyboardWallpaperGeometryLockRef = useRef<{ backgroundSize: string; renderTop: number } | null>(null);
  const keyboardWallpaperDimensionsSourceRef = useRef<string | null>(null);
  const keyboardViewportBaselineRef = useRef(Math.max(
    1,
    Math.round(window.innerHeight || 0),
    Math.round((window.visualViewport?.height || 0) + Math.max(0, window.visualViewport?.offsetTop || 0)),
  ));
  const keyboardViewportWidthRef = useRef(keyboardBridgeWidth);
  const keyboardViewportPanHistoryRef = useRef(0);
  // ChatWindow 常驻挂载、页面用 display:none 切换。壁纸裁切不能只依赖首次挂载时的
  // 视口：Safari 工具栏、横竖屏和 PWA 返回都会让旧基线与当前聊天画布不一致。
  // revision 让“只改 ref、没改 state”的校准也一定触发一次 cover 重算。
  const [keyboardWallpaperBaselineRevision, setKeyboardWallpaperBaselineRevision] = useState(0);
  // 五五〇〇批：此处原有一二八〇跨会话终值记忆 + 一四五〇持久化 + 二四〇〇聚焦预抬
  // 三件投机机械，已整族拔除（立论翻转的完整依据见 keyboardViewport.ts 同批注释）。
  // 预抬那一件另有一条与「记忆准不准」无关的独立致命副作用，钉在这里防后窗重造：
  // 它挂在 textarea 的 pointerdown 上，而 iOS 的点击（继而聚焦、继而弹键盘）要等
  // 手指离开后按落点做命中测试——预抬在这两者之间就把整个 composer 上移一个键盘高，
  // textarea 从手指底下被搬走，那一次点击于是落在消息列表上：**键盘根本不会弹**，
  // 1700ms 回退计时器再把它放回原处。用户 20:35 的三段口述由此逐段闭合：「点一下飞
  // 得特别特别高」＝预抬瞬时上移；「这时不动键盘不会出来、输入框又掉回去」＝点击丢失
  // ＋计时器回退；「再点一下键盘才出来」＝第二次点击时 composer 已在预抬位、setKbPad
  // 同值不再移动，点击这才落到 textarea 上。任何「在点击尚未完成的时机搬动 composer」
  // 的机械都会重现这一段，禁再引入。
  useLayoutEffect(() => {
    let alive = true;
    const source = String(effectiveChatBackground || '').trim();
    if (!source) {
      // 只有真的没有聊天壁纸时才清空尺寸。日夜切换的非空新图仍由
      // ThemeBackgroundLayer 保留旧图直到 preload 成功；这里也必须保留旧尺寸，
      // 否则几何会短暂退回 cover，输入框恰在这帧聚焦就会锁住错误裁切。
      keyboardWallpaperDimensionsSourceRef.current = null;
      restingWallpaperGeometryRef.current = { backgroundSize: 'cover', renderTop: 0 };
      keyboardWallpaperGeometryLockRef.current = null;
      setKeyboardWallpaperDimensions(null);
      return () => { alive = false; };
    }
    // 非空 source 变化期间沿用上一张已验证尺寸，与显示层的旧图保持同一几何；
    // 新图读到原始宽高后由一次 state 提交原子替换，失败则继续显示旧图/旧裁切。
    void readThemeImageDimensions(effectiveChatBackground, 4000).then((dimensions) => {
      if (alive && dimensions) {
        keyboardWallpaperDimensionsSourceRef.current = source;
        setKeyboardWallpaperDimensions(dimensions);
      }
    });
    return () => { alive = false; };
  }, [effectiveChatBackground]);
  const refreshKeyboardWallpaperBaseline = useCallback((forceRevision = false) => {
    const vv = window.visualViewport;
    const body = document.body;
    const nativeInputFocused = document.activeElement instanceof HTMLTextAreaElement;
    // 原生 focus/resize 的事件顺序在 iOS 上并不固定。即使 React 的 onFocus 尚未
    // 回调，activeElement 也已经能证明这是键盘过渡帧；此时绝不能把缩短的视口写成
    // 无键盘基线，否则下一次 cover 会按更高裁切，表现为“点输入框背景放大”。
    if (inputFocusedRef.current || nativeInputFocused
      || body.classList.contains('kb-open')
      || body.classList.contains('kb-closing')) return false;
    const previousHeight = keyboardViewportBaselineRef.current;
    const previousWidth = keyboardViewportWidthRef.current;
    const next = retainKeyboardViewportBaseline({
      baselineHeight: previousHeight,
      baselineWidth: previousWidth,
      layoutHeight: window.innerHeight,
      layoutWidth: window.innerWidth,
      visualHeight: vv?.height || 0,
      visualOffsetTop: vv?.offsetTop || 0,
    });
    if (!next.baselineHeight) return false;
    keyboardViewportBaselineRef.current = next.baselineHeight;
    keyboardViewportWidthRef.current = next.baselineWidth || previousWidth || 1;
    if (previousWidth > 0 && Math.abs(next.baselineWidth - previousWidth) >= 48) {
      keyboardViewportPanHistoryRef.current = 0;
    }
    setKeyboardCanvasHeight(resolveKeyboardCanvasHeight({
      baselineHeight: next.baselineHeight || 1,
      layoutWidth: window.innerWidth,
      screenHeight: window.screen?.height,
      screenWidth: window.screen?.width,
      visibleBottom: Math.max(
        Math.round(window.innerHeight || 0),
        Math.round((vv?.height || 0) + Math.max(0, vv?.offsetTop || 0)),
      ),
      viewportPan: 0,
    }));
    setKeyboardBridgeWidth(next.baselineWidth || 1);
    if (forceRevision || next.baselineHeight !== previousHeight || next.baselineWidth !== previousWidth) {
      setKeyboardWallpaperBaselineRevision((value) => value + 1);
    }
    return true;
  }, []);
  // iOS 会在第二次聚焦、回 App 后的第一次聚焦以不同顺序派发 resize/scroll。
  // 持续记住“没有键盘时”的真实最大视口，不能每次 focus 重新拿可能已经缩过的 innerHeight。
  useEffect(() => {
    const vv = window.visualViewport;
    const recordBaseline = () => {
      // 六一四〇批：focus 先于 iOS 的第一帧 resize 到达，而 kb-open 要等几何采样后才挂。
      // 只看 kb-open 会让这枚过渡帧钻进来改写无键盘基线；正方形/横图随后按更高的
      // baseline 重新 cover，用户看到的就是“点输入框后背景放大”。输入已聚焦即冻结
      // 壁纸裁切基线，画布仍由下方 keyboardCanvasHeight 独立补高，不会因此露底。
      refreshKeyboardWallpaperBaseline();
    };
    recordBaseline();
    window.addEventListener('resize', recordBaseline);
    vv?.addEventListener('resize', recordBaseline);
    return () => {
      window.removeEventListener('resize', recordBaseline);
      vv?.removeEventListener('resize', recordBaseline);
    };
  }, [refreshKeyboardWallpaperBaseline]);
  // 进入聊天、从其它页返回、或更换聊天壁纸时重新取得当前“无键盘”基线。
  // 组件并未卸载，首次挂载 effect 无法覆盖这些生命周期；双采样只等待浏览器工具栏
  // 的一帧收敛，不做定时轮询，也不会在原生键盘已打开时改写基线。
  useLayoutEffect(() => {
    const active = currentPage === 'chat' || minimalChatMode;
    if (!active) return;
    refreshKeyboardWallpaperBaseline(true);
    const frame = requestAnimationFrame(() => refreshKeyboardWallpaperBaseline(true));
    return () => cancelAnimationFrame(frame);
  }, [currentPage, minimalChatMode, effectiveChatBackground, refreshKeyboardWallpaperBaseline]);
  useEffect(() => {
    const vv = window.visualViewport;
    const root = document.documentElement;
    const clearViewportRecovery = () => {
      document.body.classList.remove('kb-open');
      document.body.classList.remove('kb-closing');
      document.body.classList.remove('kb-focus-intent');
      root.classList.remove('kb-open');
      root.classList.remove('kb-closing');
      root.classList.remove('kb-chat-residual-pan');
      root.style.removeProperty('--kb-chat-viewport-offset-top');
      root.style.removeProperty('--kb-chat-stage-offset-top');
      // 四五一〇批：收缩世界门随全部退出路径一并关（壳高箍板撤除，回 100dvh）。
      root.classList.remove('kb-shrunk-world');
      root.style.removeProperty('--kb-shrunk-shell-height');
      // 五八八批：撤销补偿变量的同时把文档级残留平移一并收回（已在 0 时是无害空操作），
      // 不然壁纸校准归零后，前景仍卡在上移位、底部继续露 chrome 色带。
      restoreOuterViewportPan();
    };
    const chatVisible = currentPage === 'chat' || minimalChatMode;
    if (!chatVisible || !vv) {
      clearViewportRecovery();
      // Do not tear down the wallpaper canvas here. The native keyboard samples
      // it before the next focus event on repeated opens.
      setKbOpen(false);
      setKbPad(0);
      return;
    }
    let frame = 0;
    let pendingResize = false;
    let pendingViewportSettle = false;
    let viewportSettleTimer = 0;
    let focusOutSettleTimer = 0;
    let keyboardCloseMotionTimer = 0;
    let lastKeyboardOpen = false;
    let retainedCloseCandidate: { textarea: HTMLTextAreaElement; epoch: number } | null = null;
    let latchedViewportPan = 0;
    // 六一六〇批：这不是几何纠偏值，而是用户真正看见的壁纸像素原点。一次键盘
    // 打开会话内永远冻结，避免 resize/scroll 的矛盾过渡帧把背景来回抽动。
    let frozenWallpaperPan = Math.max(
      0,
      Math.round(Number.parseFloat(root.style.getPropertyValue('--kb-chat-viewport-offset-top')) || 0),
    );
    // How far the page boxes themselves sit above y=0. Unlike latchedViewportPan
    // (which only recalibrates the background pixel origin) a box pan moves the
    // canvas element upward too, so the canvas must gain the same extra height
    // to keep reaching the keyboard edge instead of exposing the html color.
    let latchedBoxPan = 0;
    // 一二八〇批：UA 露光标滚动落在文档/共享包装层（.app-shell 等）上时，绝对定位的
    // 壁纸画布跟着内容一起上移——它既不是盒子平移（latchedBoxPan 读 0）也不改
    // offsetTop，画布高度从没为它补过偿：滚动量一超过「基线−键盘顶」，画布底缘就升到
    // 键盘上缘之上，露出一条 html 实色带（用户截图二「输入框与键盘间大缝露纯色」的
    // 机械成因）。这里按与 latchedBoxPan 同一稳定帧语义记住内层滚动平移，只用于给
    // 画布加高，绝不参与归零判定（开态收内层滚动＝五七二拉锯教训，判定口径不动）。
    let latchedInnerPan = 0;
    // 六九〇批·防拉锯保险：同一份残留连续三次收不回去（WebKit 顶着不放）就罢手，
    // 等键盘状态翻转再重新武装，绝不与 UA 循环互搏。
    let restorePanStrikes = 0;
    let lastRestoredPanSignature = '';
    // 九一〇批·开态归零温和化（用户加急①"三段抽搐"执行侧）：①同一签名连续两次稳定
    // 采样都在才认定是卡死残留（转场帧/在飞的 UA 滚动两帧间必变，天然被排除）；
    // ②每个键盘会话（开→关算一个会话）最多归零一次，复发即 WebKit 坚持，罢手交给
    // 关闭态归零与七八〇舞台锚定，绝不当着用户面反复拉页面。关闭态不受影响照旧立即收。
    let openRestoresThisSession = 0;
    let pendingOpenRestoreSignature = '';
    // 语义见 resolveStuckKeyboardGeometryAction；这里只存状态，判定全在纯函数里。
    let stuckEscapeSignature = '';
    let stuckEscapesThisEpisode = 0;
    // 三〇四〇批：本会话上一次过闸的开态 inset——谎言帧的回落锚（见
    // resolvePhysiologicalKeyboardInset），翻转帧清零。
    let lastOpenCommittedInset = 0;
    // 三〇九〇批：关闭态聚焦锚拆除的每会话弹药（语义见 shouldBlurAssistCloseRestore）。
    let blurAssistUsedThisClose = false;
    // 三七一〇批：关闭态残留 500ms 迟发第四发的一次性定时器与每会话弹药
    // （语义见 shouldFireLateCloseRestore；关闭翻转帧武装、重开翻转帧撤销）。
    let lateCloseRestoreTimer = 0;
    let lateCloseRestoreUsedThisClose = false;
    // 六二五〇批：发送按钮会在原生键盘真正开始回落前先触发 blur。此后 WebKit 常把同一
    // 次关闭过程依次报成 overlay（ih=874/inset=435）和 shrunk（ih=439/inset=0）两套
    // 坐标；它们描述的是同一块正在下落的键盘，不是两个可以依次提交的 composer 位置。
    // 发送路径预挂关闭闩后，开态尾帧只读不提交，保留最后一个已经画上屏的 kbPad；等
    // 几何真正翻成关闭态再一次归零。否则 435→0 的中途提交就是用户看到的整栏抽一下。
    let keyboardClosePrearmed = false;
    // 五三九〇批：本会话已箍上屏的收缩世界壳高（摘门归零）。壳一箍，量程物理消失，
    // 浏览器会把 UA 那笔露光标平移自己退回去——那笔退回不一定自带几何事件，故壳高
    // 每次变化补排一次静默复查采样：新采样读到平移已退的真几何，壳高收敛到键盘顶沿。
    // 值不变即不再排＝收敛后自然停手，不构成轮询（五七二拉锯教训）。
    let lastShrunkShellHeight = 0;
    let lastSampledLayoutHeight = window.innerHeight;
    const clearKeyboardCloseMotion = () => {
      window.clearTimeout(keyboardCloseMotionTimer);
      keyboardCloseMotionTimer = 0;
      keyboardClosePrearmed = false;
      document.body.classList.remove('kb-closing');
      root.classList.remove('kb-closing');
    };
    const armKeyboardCloseMotion = () => {
      window.clearTimeout(keyboardCloseMotionTimer);
      keyboardClosePrearmed = true;
      document.body.classList.add('kb-closing');
      root.classList.add('kb-closing');
      keyboardCloseMotionTimer = window.setTimeout(() => {
        document.body.classList.remove('kb-closing');
        root.classList.remove('kb-closing');
        keyboardCloseMotionTimer = 0;
      }, 700);
    };
    keyboardDismissPrearmRef.current = armKeyboardCloseMotion;
    const update = () => {
      // A fixed element's base moves as soon as the native layout changes,
      // even while VisualViewport still reports the preceding animation frame.
      const layoutBaseChanged = Math.abs(window.innerHeight - lastSampledLayoutHeight) > 2;
      lastSampledLayoutHeight = window.innerHeight;
      const resizeSettled = pendingResize;
      const viewportSettled = pendingViewportSettle;
      pendingResize = false;
      pendingViewportSettle = false;
      const state = resolveKeyboardViewport({
        baselineHeight: keyboardViewportBaselineRef.current,
        layoutHeight: window.innerHeight,
        visualHeight: vv.height,
        visualOffsetTop: vv.offsetTop,
        // 七八〇批：composer 抬升锚定舞台实测底边——页面被顶上去多少就少抬多少，
        // 键盘与输入框之间不再留一条位移量大小的缝；未位移时与 innerHeight 等值。
        stageBottom: chatStageRef.current ? chatStageRef.current.getBoundingClientRect().bottom : 0,
      });
      const nativeInputFocused = document.activeElement instanceof HTMLTextAreaElement;
      // 六一四〇批：主采样器同样不能用聚焦后的过渡几何改写无键盘基线。第一帧
      // resize 时 lastKeyboardOpen 还可能为 false，所以必须同时认输入焦点；键盘关闭并
      // 完全失焦后，正常的旋转/浏览器栏高度变化仍会继续刷新基线。
      if (!inputFocusedRef.current && !nativeInputFocused && !lastKeyboardOpen && !root.classList.contains('kb-closing')) {
        if (state.nextBaselineHeight !== keyboardViewportBaselineRef.current) {
          keyboardViewportBaselineRef.current = state.nextBaselineHeight;
          setKeyboardWallpaperBaselineRevision((value) => value + 1);
        }
      }
      // Geometry is authoritative while the keyboard is animating. Focus is
      // only a hint: iOS can blur before the viewport has finished restoring,
      // or keep the textarea focused after the native dismiss button is used.
      const keyboardOpen = state.keyboardOpen && (inputFocusedRef.current || nativeInputFocused || lastKeyboardOpen);
      const keyboardStateChanged = keyboardOpen !== lastKeyboardOpen;
      // 六二二〇批·关闭态只准跟系统键盘回落一次。iOS 已经在动画 visualViewport、
      // ICB 和文档平移；旧 CSS 又给 composer bottom / 输入栏 padding 各补一段 200ms
      // 过渡，两套时钟不同步时就会出现用户看到的「背景先回、输入框再抽一下」。
      // 在关门翻转帧先挂无动效闩，再摘 kb-open，保证 React 随后提交 kbPad=0 时输入框、
      // 底栏和贴底按钮与同一帧几何直接落位；700ms 后仅撤闩，不改任何最终坐标。
      // 重开立即撤闩，绝不能把下一次键盘打开也误判成关闭回落。
      if (keyboardStateChanged) {
        if (keyboardOpen) {
          clearKeyboardCloseMotion();
        } else {
          armKeyboardCloseMotion();
        }
      }
      // kb-open 不在采样器里提前挂摘。它与 kbPad 在下方提交闸同批进入 React，
      // 再由 useLayoutEffect 于同一绘制前落到 body/root，消灭 class/state 跨帧窗口。
      // 五五〇〇批：一二八〇「翻转帧骑记忆终值」的改值块在此拔除。翻转帧此后与稳定帧
      // 同源——都提交本帧实测 inset，两次提交由 CSS 220ms 过渡连成一次单向上升；
      // 记忆与当刻世界错配造成的「送过头再被拽回」（用户「上下跳来跳去」）随之断根。
      // 三〇四〇批：稳定帧谎言防波堤——真机遥测实锤 WebKit 动画停摆超 96ms 后把
      // vh=149/inset=485（60% 基线）的生理不可能帧当稳定帧交出，七一〇闸只看静默
      // 不看值、六三六跳变逻辑同帧暂停过渡瞬时钉上屏＝「跳到非常高再跳下来」的
      // 机械本体。与一二八〇同款手法：只在提交闸前改这一帧的值，闸与 setKbPad
      // 字面零触碰；谎言帧回落本会话上一次提交值（composer 原地不动）并补排采样
      // 等真值。会话账翻转帧清零（独立块，前批被锁字面零触碰）。
      if (keyboardStateChanged) lastOpenCommittedInset = 0;
      if (keyboardOpen && (keyboardStateChanged || viewportSettled)) {
        const guardedInset = resolvePhysiologicalKeyboardInset({
          inset: state.keyboardInset,
          baselineHeight: keyboardViewportBaselineRef.current,
          lastCommittedInset: lastOpenCommittedInset,
        });
        if (guardedInset !== state.keyboardInset) {
          state.keyboardInset = guardedInset;
          scheduleViewportSettle();
        }
        lastOpenCommittedInset = state.keyboardInset;
      }
      // Scroll frames stay read-only while WebKit animates the keyboard. Once
      // those frames stop, commit exactly one final physical sample. A repeated
      // focus can expose the real pan through offsetTop or a shifted root box.
      if (keyboardStateChanged || resizeSettled || viewportSettled) {
      // A native keyboard dismissal can leave the caret active at zero pan.
      // Only a measured open -> settled close grants a later user tap recovery;
      // a fresh focus or a new open invalidates that exact candidate.
      if (keyboardOpen) { retainedCloseCandidate = null; retainedKeyboardFocusRef.current = null; }
      else if (keyboardStateChanged && document.activeElement instanceof HTMLTextAreaElement) {
        retainedCloseCandidate = { textarea: document.activeElement, epoch: composerFocusEpochRef.current };
      }
      if (!keyboardOpen && viewportSettled && retainedCloseCandidate
        && retainedCloseCandidate.epoch === composerFocusEpochRef.current
        && document.activeElement === retainedCloseCandidate.textarea) retainedKeyboardFocusRef.current = retainedCloseCandidate;
        const appShell = document.querySelector<HTMLElement>('.app-shell');
        const bodyTop = document.body.getBoundingClientRect().top;
        const appTop = appShell?.getBoundingClientRect().top || 0;
        const boxPan = Math.max(0, Math.round(-bodyTop), Math.round(-appTop));
        const measuredPan = measureKeyboardViewportPan({
          visualOffsetTop: vv.offsetTop,
          bodyTop,
          appTop,
          baselineHeight: keyboardViewportBaselineRef.current,
        });
        // （一二八〇批：本块从 wantOuterRestore 前原样上移，供下方内层平移锁存共用，
        // 六九〇统一判定口径与七八〇宿主清单语义不变。）
        const docScrollTop = Math.max(
          document.scrollingElement ? document.scrollingElement.scrollTop : 0,
          document.documentElement.scrollTop || 0,
          document.body ? document.body.scrollTop : 0,
          // 一二八〇批：.app-shell 在执行侧清理清单里、判定侧此前漏了它——UA 滚动落在
          // 它身上时归零永不触发＝收起后整页上移不回位的直接根因；契约锁清单对齐。
          document.querySelector<HTMLElement>('.app-shell')?.scrollTop || 0,
          // 七八〇批：UA 露光标滚动可落在 overflow:hidden 的共享包装层上（程序化滚动
          // 不受 overflow:hidden 限制），这份残留同样是"整页上移跨页跟随"的成因；
          // 计入判定后由扩展过的 restoreOuterViewportPan() 一并收回。
          document.querySelector<HTMLElement>('.app-content-shell')?.scrollTop || 0,
          document.getElementById('root')?.scrollTop || 0,
        );
        // Transition frames may read early zeros on a repeated iOS focus, so
        // between settle points the latch only grows (seeded by the previous
        // session). A settled quiet frame is the physical truth: a stale larger
        // latch from an earlier animation must drop with it, and the history
        // seed follows the settled value instead of the historical maximum.
        const settledSample = (resizeSettled || viewportSettled) && !keyboardStateChanged;
        if (keyboardOpen) {
          root.classList.remove('kb-chat-residual-pan');
          root.style.removeProperty('--kb-chat-stage-offset-top');
          latchedViewportPan = Math.max(
            measuredPan,
            settledSample ? 0 : latchedViewportPan,
            keyboardStateChanged ? keyboardViewportPanHistoryRef.current : 0,
          );
          latchedBoxPan = Math.max(boxPan, settledSample ? 0 : latchedBoxPan);
          latchedInnerPan = Math.max(Math.round(docScrollTop), settledSample ? 0 : latchedInnerPan);
          keyboardViewportPanHistoryRef.current = settledSample
            ? latchedViewportPan
            : Math.max(keyboardViewportPanHistoryRef.current, latchedViewportPan);
          const nextWallpaperPan = resolveKeyboardWallpaperPan({
            frozenPan: frozenWallpaperPan,
            measuredPan: latchedViewportPan,
            keyboardOpen,
            viewportSettled,
            keyboardStateChanged,
          });
          if (nextWallpaperPan !== frozenWallpaperPan) {
            frozenWallpaperPan = nextWallpaperPan;
            root.style.setProperty('--kb-chat-viewport-offset-top', `${frozenWallpaperPan}px`);
          }
        } else {
          latchedViewportPan = 0;
          // Never translate app-content-shell or the quota/header row after the
          // keyboard closes. The latest iPhone evidence shows that WebKit can
          // already restore the foreground while retaining stale geometry; a
          // second positive transform then moves the complete top row downward.
          // Only the single wallpaper canvas may compensate its pixel origin.
          const residualPan = measuredPan >= 2 ? measuredPan : 0;
          latchedBoxPan = boxPan >= 2 ? boxPan : 0;
          // 关闭态在归零真正生效前画布继续按实测内层滚动补高，生效后本值自然读 0。
          latchedInnerPan = docScrollTop >= 1 ? Math.round(docScrollTop) : 0;
          root.classList.remove('kb-chat-residual-pan');
          root.style.removeProperty('--kb-chat-stage-offset-top');
          const nextWallpaperPan = resolveKeyboardWallpaperPan({
            frozenPan: frozenWallpaperPan,
            measuredPan: residualPan,
            keyboardOpen,
            viewportSettled,
            keyboardStateChanged,
          });
          if (nextWallpaperPan !== frozenWallpaperPan) {
            frozenWallpaperPan = nextWallpaperPan;
            root.style.setProperty('--kb-chat-viewport-offset-top', `${frozenWallpaperPan}px`);
          }
          // 五八八批：残留平移不能只让壁纸补偿——文档面板整体被 WebKit 卡在上移状态时，
          // 前景整页错位、窗口底部露出一条 chrome 实色带，还会带到其它页面。在键盘确认
          // 关闭且这次稳定采样确实量到平移时，做一次性外层视口归零把平移本体收回；
          // 归零会触发新的 viewport 稳定采样，下一轮 residualPan 自然回 0，壁纸不再错位。
          // 只在稳定采样帧调用一次，不进滚动回调，不构成纠偏循环。
          if (residualPan > 0) restoreOuterViewportPan();
        }
        // 四五一〇批·收缩世界门（0813 10:48Z 无参包双账实锤，机理见 resolveShrunkKeyboardWorld
        // 文档注释）：稳定帧实测布局视口比基线塌陷 ≥120px＝iOS 自作主张收缩了 ICB，而壳链
        // 100dvh 不跟随——html 平白多出整键盘高的可卷量程，UA 为露光标卷它＝输入框飞出可视带
        // +顶栏滚出屏。门开即把壳高箍到收缩后的 ICB（CSS 变量+类，规则在 index.css 三六六〇
        // 段下方）：量程物理消失、composer 天然贴键盘顶。门关（键盘收/ih 回升/翻转帧）即撤。
        // 挂摘都只走稳定帧或翻转帧，动画连发帧一律保持现状（防抖，五七二拉锯教训）。
        // 五三九〇批（续五三三〇亡窗遗稿）：壳高改箍同帧 visibleBottom＝键盘顶沿，与
        // composer 抬升共用一把尺。浅收缩帧（ih=717 而键盘顶沿 472）此前壳低于键盘顶
        // 245px＝输入框沉进键盘、外加 95px 可卷量程让 UA 把整页卷飞——两症一个数。
        // sh＝本帧真箍上屏的壳高，随异常报文出账（下方黑匣），复发时自证是哪一环破。
        let shrunkShellApplied = 0;
        let shrunkWorldOn = false;
        let shellChangedThisFrame = false;
        // A native layout resize already moves fixed elements. Commit its
        // matching visual viewport in this frame instead of applying the old lift.
        const nativeLayoutResized = resizeSettled && isTrustedOpenKeyboardGeometry({
          baselineHeight: keyboardViewportBaselineRef.current,
          visualHeight: vv.height,
        })
          && (Math.abs(window.innerHeight - vv.height) <= 2 || layoutBaseChanged)
          && (keyboardViewportBaselineRef.current - window.innerHeight >= 80
            || (layoutBaseChanged && lastShrunkShellHeight > 0));
        {
          const visualHeightNow = Math.round(vv.height || 0);
          const shrunkWorld = resolveShrunkKeyboardWorld({
            keyboardOpen,
            viewportSettled,
            keyboardStateChanged,
            ...(nativeLayoutResized ? { viewportSettled: true } : {}),
            layoutHeight: Math.round(window.innerHeight || 0),
            // 唯一尺子：resolveKeyboardViewport 同帧算的 min(ih, vv顶+vv高)，即
            // keyboardInset 抬 composer 用的那一个值（禁在此另读 visualViewport＝
            // 第二个高度来源，四五一〇封印增补②）。
            visibleBottom: state.visibleBottom,
            visualHeight: visualHeightNow,
            baselineHeight: keyboardViewportBaselineRef.current,
            // 四七七〇批：分模式门槛（standalone 48 / 浏览器 80）。判定与 wearable.ts
            // isStandaloneApp 同款（私有不借，照 kbBundleVersion 先例内联）；每帧现读，
            // matchMedia 极廉且 iOS 上模式不会中途变。
            standalone: window.matchMedia?.('(display-mode: standalone)').matches === true
              || (navigator as Navigator & { standalone?: boolean }).standalone === true,
          });
          if (shrunkWorld.shrunk) {
            root.style.setProperty('--kb-shrunk-shell-height', `${shrunkWorld.shellHeight}px`);
            root.classList.add('kb-shrunk-world');
            shrunkShellApplied = shrunkWorld.shellHeight;
            shrunkWorldOn = true;
            if (shrunkWorld.shellHeight !== lastShrunkShellHeight) {
              lastShrunkShellHeight = shrunkWorld.shellHeight;
              // 五五五〇：箍壳首帧仍是打开动画半途，只排 96ms 静默、不把壳变当成已稳定去提交。
              void root.offsetHeight;
              scheduleViewportSettle();
            }
          } else if (viewportSettled || keyboardStateChanged || nativeLayoutResized) {
            // 关闭翻转时先保留上一帧壳到 React 的同批布局提交；立即摘壳会让背景先
            // 展开、composer/画布下一帧才归位。非关闭翻转（开态换世界）仍照旧即时摘。
            if (!(keyboardStateChanged && !keyboardOpen)) {
              root.classList.remove('kb-shrunk-world');
              root.style.removeProperty('--kb-shrunk-shell-height');
            }
            // 五四六〇批（真机 18:57:5x 三连账实锤）：门开→收回遗留平移→iOS 把 ICB 还原成
            // 满高（ih 812）→收缩签名消失→门在此关闭。此刻世界已从收缩世界翻回 overlay
            // 世界，composer 的正确姿势也从「壳底即键盘顶（inset=0）」变成「按 inset 抬起」
            // （812−377=435）；而本帧的 inset 是门还开着时算的 0，若不补一次采样就没人重算，
            // composer 原地留在 812 壳底＝又沉进键盘（探针 ib=699 越可视底 377 实锤）。
            // 只在「本会话真箍过壳」时补排一次静默采样：门从未开过的普通关门帧零多余动作。
            if (lastShrunkShellHeight > 0 && keyboardOpen) {
              // 五五五〇：同帧重测，不再空等 96ms（那 96ms 壳已满高、kbPad 仍是 0＝沉进键盘再被抬起＝下半段跳）。
              shellChangedThisFrame = true;
              void root.offsetHeight;
            }
            lastShrunkShellHeight = 0;
          }
        }
        // 五五〇〇批：二四〇〇预抬回填窗、一二八〇记忆写入、一四五〇落盘、二四〇〇记忆
        // 作废判定四块在此一并拔除——composer 位置自此只由上方那一次 setKbPad 决定，
        // 别处再无第二个写入点。任何后窗想把「上一次的键盘高度」存起来复用，先读
        // keyboardViewport.ts 五五〇〇注释与《键盘量程与输入框跳动》封印沿革。
        // 六九〇批：补五八八归零没覆盖的两个真机形态——①键盘开着、布局视口已完整
        // 收缩但 offsetTop 有残留（输入卡悬在键盘上方一条带）；②收起后盒子读 0、只剩
        // offsetTop 的纯视觉平移（"如影随形"的整页上移）。统一走 shouldRestoreOuterViewportPan
        // 判定（开态部分收缩=UA 露光标的功能性滚动，判定会拒绝，不拉锯），执行仍是幂等
        // 的一次性归零，且只在本稳定采样帧发生。归零后壁纸补偿的记忆值一并清零，否则
        // 开态壁纸会按已收回的旧平移继续错位。
        if (keyboardStateChanged) {
          restorePanStrikes = 0;
          lastRestoredPanSignature = '';
        }
        // 九一〇批会话重置（与上一块拆开写：六九〇契约测试锁了上块的字面形状）。
        if (keyboardStateChanged) {
          openRestoresThisSession = 0;
          pendingOpenRestoreSignature = '';
        }
        const wantOuterRestore = shouldRestoreOuterViewportPan({
          keyboardOpen,
          layoutHeight: window.innerHeight,
          visualHeight: vv.height,
          visualOffsetTop: vv.offsetTop,
          boxPan,
          docScrollTop,
          // 五四二〇批：门开＝壳已箍到键盘顶沿，平移不可能还是功能性的，解除开态拒收。
          shrunkWorld: shrunkWorldOn,
        });
        // 五七七〇：几何可信判定提前到收回平移之前——收缩世界第一帧可信稳定要跳过两连稳。
        const geometryTrusted = isTrustedOpenKeyboardGeometry({
          baselineHeight: keyboardViewportBaselineRef.current,
          visualHeight: vv.height,
        });
        // 七一〇批：开态归零只准落在 96ms 静默后的稳定帧——动画帧上瞬时读到的
        // 「布局已完整收缩」会让六九〇判定放行，scrollTo(0,0) 把 UA 的露光标平移
        // 整页往下拽（三段抽搐的"往下跳"），下一帧 UA 再顶回去（"再往上弹"）。
        // 关闭态维持六九〇原语义任意帧可归零。被时机闸拦下的帧不动 strikes。
        if (wantOuterRestore && restorePanStrikes < 3 && shouldAllowOuterRestoreNow({ keyboardOpen, viewportSettled })) {
          const panSignature = `${Math.max(0, Math.round(vv.offsetTop || 0))}:${boxPan}:${Math.round(docScrollTop)}:${Math.round(window.innerHeight || 0)}:${Math.round(vv.height)}`;
          // 九一〇批的开态路径已由五七九〇的 shouldAllowOuterRestoreNow
          // 完全拦住；本块只处理关闭态，不再当着用户拉动页面。
          const openCalm = !keyboardOpen
            || (openRestoresThisSession < 1 && panSignature === pendingOpenRestoreSignature);
          // 静止残留不会自己发事件：预算未用时补排一次确认采样，96ms 后同签名即收。
          // 在飞的 UA 滚动自带事件流，这里不会形成轮询（签名一变确认即失败重记）。
          if (!openCalm && keyboardOpen && openRestoresThisSession < 1) scheduleViewportSettle();
          pendingOpenRestoreSignature = panSignature;
          if (openCalm) {
            if (keyboardOpen) openRestoresThisSession += 1;
            restoreOuterViewportPan();
            latchedViewportPan = 0;
            latchedBoxPan = 0;
            keyboardViewportPanHistoryRef.current = 0;
            frozenWallpaperPan = 0;
            root.style.setProperty('--kb-chat-viewport-offset-top', '0px');
            latchedInnerPan = 0;
            // 一〇三〇批（用户 06:12 ③④仍复现的机械根因）：纯视觉残留形态下文档
            // 没有任何可收回的滚动量——上面的 restoreOuterViewportPan() 里 scrollTo
            // 全部是空操作，"归零"从未真正发生：开态＝输入框与键盘之间悬出一条
            // offsetTop 高的实色带（露 html chrome 色）；关态＝整页上移、底部露实色、
            // 顶栏被系统状态区盖住、切页跟随。命中该形态改走强制视口重钳制：
            // 借 2px 真实滚动溢出做一次同步滚动往返，逼合成器重新钳制视觉视口。
            // 依旧只落在稳定采样帧 + openCalm 门内，防拉锯语义与预算全部不变。
            // 五四二〇批：收缩世界里 iOS 那笔「露光标」平移是视觉视口偏移，文档侧
            // scrollTo 收不动它（门开后壳与 ICB 同高、可卷量程本来就是 0）——必须走
            // 一〇三〇的强制重钳制才真收回。门开且偏移仍在即钳，与纯视觉残留同路。
            if (isVisualOnlyViewportResidual({ visualOffsetTop: vv.offsetTop, boxPan, docScrollTop })
              || (shrunkWorldOn && Math.max(0, Math.round(vv.offsetTop || 0)) >= 2)) {
              forceVisualViewportReclamp();
            }
            restorePanStrikes = panSignature === lastRestoredPanSignature ? restorePanStrikes + 1 : 0;
            lastRestoredPanSignature = panSignature;
          }
        } else if (!wantOuterRestore) {
          restorePanStrikes = 0;
          lastRestoredPanSignature = '';
          pendingOpenRestoreSignature = '';
        }
        // 六三六批（用户 02:24"输入框和键盘向下弹一次再向上弹一次"残留根治）：稳定帧
        // 提交时若舞台底边相对上一次提交已经跳变（iOS resizes-content 在动画中途/结尾
        // 瞬时收缩布局视口），bottom 偏移与基座必须同帧落地——那一次提交暂停过渡瞬时
        // 落位、两帧后恢复；翻转起步帧的连续上升与七一〇提交闸语义逐字不变。
        // 五五五〇批：开态每一次提交都贴死（含首次稳定帧）——220ms 过渡正是「上下跳」
        // 的视觉半。提交放在平移收回之后，screen inset 用收回后的几何，避免先按
        // vt=297 贴 -204、再整页下落造成第二段跳。
        // 八二三回滚后对新：健康的打开翻转帧立即提交，不能再等 96ms 后突然摘掉
        // 关闭态导航留位；谎言帧继续由 geometryTrusted 拦住。收缩世界只准 bottom:0，
        // 混合坐标产生的负数绝不能交给 CSS（它会把 portal 输入框直接推出可见区域）。
        const commitSettled = viewportSettled || shellChangedThisFrame || nativeLayoutResized;
        if (!geometryTrusted && keyboardOpen && commitSettled) {
          scheduleViewportSettle();
        }
        if (shouldCommitKeyboardInset({ keyboardStateChanged, keyboardOpen, viewportSettled: commitSettled })
          && (!keyboardOpen || geometryTrusted)) {
          const overlay = composerOverlayRef.current;
          if (overlay && keyboardOpen) {
            overlay.style.transition = 'none';
            requestAnimationFrame(() => requestAnimationFrame(() => {
              overlay.style.removeProperty('transition');
            }));
          }
          const screenInset = resolveVisibleComposerInset({
            layoutHeight: window.innerHeight,
            visualHeight: vv.height,
            visualOffsetTop: vv.offsetTop,
            shrunkWorld: shrunkWorldOn,
          });
          // 八二五〇回滚：fixed composer 在 iOS 收缩世界已经跟随可见视口；任何负 bottom
          // 都会把整栏沉到键盘下面。resolveVisibleComposerInset 只交付非负可见区落点，
          // 再统一过生理高度防波堤，禁止为 offsetTop 另开第二套补偿。
          const guardedInset = keyboardOpen
            ? resolvePhysiologicalKeyboardInset({
              inset: screenInset,
              baselineHeight: keyboardViewportBaselineRef.current,
              lastCommittedInset: lastOpenCommittedInset,
            })
            : 0;
          const nextPad = keyboardOpen ? guardedInset : 0;
          // 发送预挂关闭闩以后，WebKit 的开态尾帧可能在 overlay/shrunk 两套坐标间换世界。
          // 冻结现有垫高，不让这批“键盘仍开”的关闭动画帧改写屏幕；真正 flip-close 时
          // keyboardOpen=false，仍会走到 setKbPad(0)，最终位置和原有关闭语义完全一致。
          if (!keyboardOpen || !keyboardClosePrearmed) {
            setKbOpen(keyboardOpen);
            setKbPad(nextPad);
          }
        }
        // 二九〇〇批：假开卡死逃生（用户 08-13 10:56 截图二「关输入框后整页位移不回位」
        // 的机械成因）。真键盘已收、输入已失焦，但 WebKit 把缩水视口高度卡死不还原：
        // 纯几何判定永真 +「上一帧开」自锁无限续命 ⇒ kb-open 永久假开、kbPad 钉在键盘高。
        // 失焦 + 稳定帧 + 几何仍报开 + 二连同签名（真收起动画的过渡帧签名必变）才放行；
        // 命中即 escapeStuckKeyboardViewport() 往返改写 viewport meta 逼 WebKit 重建视口
        // + 复用一〇三〇重钳制。每会话最多两发，判定纯函数化，绝不进滚动回调。
        if (state.keyboardOpen && !keyboardStateChanged && viewportSettled) {
          const stuckSignature = `${Math.round(window.innerHeight || 0)}:${Math.round(vv.height)}:${Math.round(vv.offsetTop)}`;
          const stuckAction = resolveStuckKeyboardGeometryAction({
            keyboardOpenByGeometry: state.keyboardOpen,
            keyboardStateChanged,
            viewportSettled,
            inputFocused: inputFocusedRef.current,
            stuckSignature,
            armedSignature: stuckEscapeSignature,
            escapesThisEpisode: stuckEscapesThisEpisode,
          });
          if (stuckAction === 'arm') {
            stuckEscapeSignature = stuckSignature;
            scheduleViewportSettle();
          } else if (stuckAction === 'escape') {
            stuckEscapesThisEpisode += 1;
            stuckEscapeSignature = '';
            escapeStuckKeyboardViewport();
            scheduleViewportSettle();
          }
        }
        // 二九〇〇批会话重置（拆开写：六九〇/九一〇契约锁了上方两个重置块的字面形状）。
        if (keyboardStateChanged) {
          stuckEscapeSignature = '';
          stuckEscapesThisEpisode = 0;
        }
        // 三〇九〇批：关闭态残留的聚焦锚拆除——真机遥测 100% 复现的 bp=36/ds=36：
        // 键盘用自带收起键关掉时输入框仍聚焦，iOS 为锚定光标把文档按在残留滚动位上，
        // 归零写入被逐帧顶回、六九〇 strikes 三发后罢手 ⇒「每次关输入框整页上移」。
        // 键盘已关 + 稳定帧 + 残留 ≥24 + 聚焦锚仍在 → 先 blur() 拆锚再归零一次即中；
        // 键盘本已收起，失焦零视觉副作用，再点输入框照常聚焦弹起。每关闭会话至多一发。
        if (shouldBlurAssistCloseRestore({
          keyboardOpen,
          viewportSettled,
          docScrollTop,
          boxPan,
          activeElementIsTextarea: document.activeElement instanceof HTMLTextAreaElement,
          usedThisClose: blurAssistUsedThisClose,
        })) {
          blurAssistUsedThisClose = true;
          (document.activeElement as HTMLTextAreaElement).blur();
          restoreOuterViewportPan();
          scheduleViewportSettle();
        }
        // 三〇九〇批会话重置（独立块，理由同上：不并入已封印的重置块）。
        if (keyboardStateChanged) blurAssistUsedThisClose = false;
        // 三七一〇批：关闭翻转帧武装 500ms 迟发第四发，重开翻转帧撤销（会话已翻页）。
        // 独立块不并入上方已封印的重置块；一次性定时器绝不进滚动/resize 回调
        // （五七二拉锯教训），到点判定与动作全在迟发回调与纯函数里。
        if (keyboardStateChanged) {
          window.clearTimeout(lateCloseRestoreTimer);
          lateCloseRestoreTimer = 0;
          lateCloseRestoreUsedThisClose = false;
          if (!keyboardOpen) {
            lateCloseRestoreTimer = window.setTimeout(fireLateCloseRestore, LATE_CLOSE_RESTORE_DELAY_MS);
          }
        }
        // 一八六〇批：键盘位移黑匣子（只读旁路，绝不影响任何键盘行为；写失败静默）。
        // 五八四〇对新：composer 已 portal 到 body，不能再用「舞台底−垫高」冒充它的底边；
        // 直接量 overlay 实际底缘与键盘顶（视口顶移+视高）的差。0 即严丝合缝，正值=有缝，
        // 负值=输入框被键盘压住；拿不到 overlay 才回退旧舞台估算。
        // 三七四〇批：帧级真话——只有 resizeSettled 的帧既不过三〇四〇防波堤
        // （1137 行守卫只认 keyboardStateChanged||viewportSettled）也不过七一〇
        // 提交闸（同条件），值从未上屏，却一直被标成 settle-* 混进异常判定：
        // 真机「settle-open inset=485/vh=149」幽灵帧曾误导三〇九〇批诊断。此类
        // 帧改标 drift-*（detectKbBoxAnomaly 只认 settle-*，假警报绝迹）；真 settle
        // 帧在 96ms 静默计时器到点后必然跟发，异常检测覆盖面零损失。
        recordKbBoxEvent({
          k: keyboardStateChanged
            ? (keyboardOpen ? 'flip-open' : 'flip-close')
            : viewportSettled
              ? (keyboardOpen ? 'settle-open' : 'settle-close')
              : (keyboardOpen ? 'drift-open' : 'drift-close'),
          inset: keyboardOpen ? state.keyboardInset : 0,
          ih: window.innerHeight,
          vh: Math.round(vv.height),
          vt: Math.round(vv.offsetTop),
          bp: boxPan,
          ds: Math.round(docScrollTop),
          lbp: latchedBoxPan,
          lip: latchedInnerPan,
          gap: (() => {
            if (!keyboardOpen) return 0;
            const cb = composerOverlayRef.current?.getBoundingClientRect().bottom || 0;
            if (cb > 0) return Math.round(cb - (vv.offsetTop + vv.height));
            const sb = chatStageRef.current ? chatStageRef.current.getBoundingClientRect().bottom : 0;
            return sb > 0 ? Math.round((sb - state.keyboardInset) - (vv.offsetTop + vv.height)) : 0;
          })(),
          // 四八六〇批·世界门测流仪：12:08Z 真机账「ih=570 而 vv 顶+高=619」物理矛盾
          // ＝ICB 收缩与 visualViewport 更新跨帧错位的过渡混合帧，光看几何分不清
          // 四五一〇门开了没治住还是账拍在门生效前。gw=本帧门决策果（挂类逻辑在本
          // 采样上方约 200 行已跑完，同帧读即所得）；bl=门的基线输入（回答「门没开
          // 是不是基线错了」——冷启动键盘先弹会把基线记成收缩高）。纯遥测零行为；
          // 旧账报文形状不变（compactEvent 键清单不扩，走异常 detail 尾巴，4480 纪律）。
          gw: root.classList.contains('kb-shrunk-world') ? 1 : 0,
          bl: Math.round(keyboardViewportBaselineRef.current || 0),
          // 五三九〇批：sh＝本帧箍上屏的壳高（门关＝0）。复发自证一步到位：gw=1 且
          // sh 明显大于 vt+vh＝壳没箍到键盘顶沿（本批修法失守）；gw=1 且 sh≈vt+vh 却
          // 仍报大缝＝病在别处（闩/画布/kbPad），不必再回来翻这条链。
          sh: shrunkShellApplied,
        });
      }
      setKeyboardCanvasHeight(resolveKeyboardCanvasHeight({
        baselineHeight: Math.max(1, state.nextBaselineHeight, state.layoutHeight, state.visibleBottom),
        layoutWidth: window.innerWidth,
        screenHeight: window.screen?.height,
        screenWidth: window.screen?.width,
        // The canvas may never end above what the user can physically see:
        // the deepest live viewport bottom plus how far the boxes moved up.
        visibleBottom: Math.max(
          state.layoutHeight,
          state.visibleBottom,
          Math.round(vv.height + Math.max(0, vv.offsetTop)),
        ),
        viewportPan: latchedBoxPan + latchedInnerPan,
      }));
      setKeyboardBridgeWidth(Math.max(1, keyboardViewportWidthRef.current, window.innerWidth));
      if (keyboardStateChanged && keyboardOpen) requestAnimationFrame(snapToBottom);
      // 九四〇批：只在翻转帧 snap 一次不够——那一帧取到的往往还是键盘半程的几何；
      // 七一〇批的提交闸让 kbPad 在稳定帧才落最终值，消息区 paddingBottom 随之长高、
      // composer 沿 bottom 过渡上升，此后再没人贴底的话，最后一条气泡刚好被升起的
      // 输入卡盖住（用户点名"打开键盘后要能看到最下面的气泡"）。开启期的稳定采样帧
      // 上，只要用户没有主动上滚看历史（nearBottom 仍真）就跟随贴底（下一帧执行，
      // React 已按新 kbPad 重渲完毕）；另补一枚翻转后 260ms 的兜底 snap，覆盖七一〇
      // composer bottom/padding 过渡（220/200ms）收尾后的最终几何。收起方向一律不加
      // 动作，六九〇/九一〇归零判定与五五三翻转帧契约零触碰。
      if (keyboardOpen && !keyboardStateChanged && (resizeSettled || viewportSettled) && nearBottomRef.current) {
        requestAnimationFrame(snapToBottom);
      }
      if (keyboardStateChanged && keyboardOpen) window.setTimeout(snapToBottom, 260);
      lastKeyboardOpen = keyboardOpen;
    };
    const scheduleFrame = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };
    const scheduleViewportSettle = () => {
      window.clearTimeout(viewportSettleTimer);
      viewportSettleTimer = window.setTimeout(() => {
        pendingViewportSettle = true;
        scheduleFrame();
      }, 96);
    };
    // A second iOS focus can resize only the layout viewport. Coalesce that event
    // with VisualViewport updates so the sample is taken after WebKit settles.
    const scheduleResize = () => {
      pendingResize = true;
      scheduleViewportSettle();
      scheduleFrame();
    };
    // 三七一〇批：关闭态残留的 500ms 迟发第四发（三〇九〇交接预案转正，判定见
    // shouldFireLateCloseRestore）。前三发（翻转帧首发/96ms 稳定帧/350ms focusout
    // 补采样）全部落在 iOS 收起动画或光标锚重断言的窗口内，写零被 UA 当帧顶回——
    // 真机遥测铁证：blur-assist 上线后 close-residual bp=36/ds=36 仍跨包 100% 复现。
    // 500ms 已在两窗之外，此刻的写零没有对手；到点现量残留 <24＝前几发已收干净，
    // 零动作零成本。无论开火与否都记一笔 late-close 复查笔迹：稳定帧的 close-residual
    // 记的是「修复动作之前」的瞬态，永远分不清「已修好」与「真常驻」，这笔迟到
    // 复查才是关门后的最终真相（残留 ≥24 经黑匣子 close-residual-late 类回传）。
    // 重开会话（键盘已开/输入框已重聚焦）零动作零笔迹，绝不拽 UA 的露光标滚动。
    const fireLateCloseRestore = () => {
      lateCloseRestoreTimer = 0;
      if (lastKeyboardOpen || inputFocusedRef.current) return;
      const appShell = document.querySelector<HTMLElement>('.app-shell');
      const boxPan = Math.max(
        0,
        Math.round(-document.body.getBoundingClientRect().top),
        Math.round(-(appShell?.getBoundingClientRect().top || 0)),
      );
      const docScrollTop = Math.max(
        document.scrollingElement ? document.scrollingElement.scrollTop : 0,
        document.documentElement.scrollTop || 0,
        document.body ? document.body.scrollTop : 0,
        appShell?.scrollTop || 0,
        document.querySelector<HTMLElement>('.app-content-shell')?.scrollTop || 0,
        document.getElementById('root')?.scrollTop || 0,
      );
      const visualOffsetTop = Math.max(0, Math.round(vv.offsetTop || 0));
      if (shouldFireLateCloseRestore({
        keyboardOpen: lastKeyboardOpen,
        inputFocused: inputFocusedRef.current,
        visualOffsetTop,
        boxPan,
        docScrollTop,
        usedThisClose: lateCloseRestoreUsedThisClose,
      })) {
        lateCloseRestoreUsedThisClose = true;
        restoreOuterViewportPan();
        if (isVisualOnlyViewportResidual({ visualOffsetTop: vv.offsetTop, boxPan, docScrollTop })) {
          forceVisualViewportReclamp();
        }
        scheduleViewportSettle();
      }
      recordKbBoxEvent({
        k: 'late-close',
        inset: 0,
        ih: window.innerHeight,
        vh: Math.round(vv.height),
        vt: visualOffsetTop,
        bp: boxPan,
        ds: Math.round(docScrollTop),
        lbp: 0,
        lip: 0,
        gap: 0,
      });
    };
    const scheduleViewportScroll = () => {
      // During motion this only detects open/closed transitions. The debounced
      // sample below writes the final foreground and wallpaper coordinates once.
      scheduleViewportSettle();
      scheduleFrame();
    };
    // 六九〇批：blur 之后 WebKit 可能一个几何事件都不再派发——残留平移就永远无人复查
    // （"整页上移如影随形"的直接成因）。输入失焦 350ms 后主动补一次稳定采样；从后台
    // 回 App（pageshow）同理。这里只排采样、不直接归零，归零判定统一在 update() 里。
    const scheduleFocusOutSettle = () => {
      window.clearTimeout(focusOutSettleTimer);
      focusOutSettleTimer = window.setTimeout(() => {
        pendingViewportSettle = true;
        scheduleFrame();
      }, 350);
    };
    // A foreground return can deliver only visibilitychange. Reuse the existing
    // settled geometry check so old keyboard state does not wait for a new touch.
    const scheduleVisibleSettle = () => {
      if (document.visibilityState === 'visible') scheduleFocusOutSettle();
      else window.clearTimeout(focusOutSettleTimer);
    };
    // 二四〇〇批：UA 露光标滚动可以落在文档/共享包装层上（七八〇实锤），且这种内层
    // 滚动不派发任何 visualViewport/window 事件——落在两次稳定采样之间就成了永远
    // 无人复查的滞留位移（整页上移不回位、画布不补高露底色的最后一条暗道）。scroll
    // 不冒泡但捕获阶段全局可听；只认 restoreOuterViewportPan 同族宿主（过滤器见
    // isPanHostScrollTarget），聊天气泡列表等页面内滚动一律不入耳。回调里只排采样、
    // 绝不直接滚动（五七二拉锯教训），96ms 去抖天然防轮询。
    const schedulePanHostScroll = (event: Event) => {
      const target = event.target;
      const isDocumentTarget = target === document || target === document.documentElement || target === document.body;
      const element = target instanceof HTMLElement ? target : null;
      if (!isPanHostScrollTarget({
        isDocumentTarget,
        id: element?.id,
        className: element ? element.className : '',
      })) return;
      scheduleViewportSettle();
      scheduleFrame();
    };
    // 二九〇〇批：kb-open 期的触摸采样心跳。WebKit 收起键盘后可能一个几何事件都不再
    // 派发（六九〇实锤），假开卡死便躺在两次采样之间永无人复查——用户下一次触屏就是
    // 最早可用的复查时机（键盘真开着时敲键盘不会触到页面，零打扰）。只排采样、
    // 绝不直接动作（五七二拉锯教训），96ms 去抖天然防抖动。
    const scheduleKeyboardTouchProbe = () => {
      if (!document.body.classList.contains('kb-open')) return;
      scheduleViewportSettle();
      scheduleFrame();
    };
    update();
    scheduleResize();
    window.addEventListener('resize', scheduleResize);
    vv.addEventListener('resize', scheduleResize);
    vv.addEventListener('scroll', scheduleViewportScroll);
    document.addEventListener('focusout', scheduleFocusOutSettle, true);
    window.addEventListener('pageshow', scheduleFocusOutSettle);
    document.addEventListener('visibilitychange', scheduleVisibleSettle);
    document.addEventListener('scroll', schedulePanHostScroll, true);
    document.addEventListener('touchstart', scheduleKeyboardTouchProbe, { capture: true, passive: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.clearTimeout(viewportSettleTimer);
      window.clearTimeout(focusOutSettleTimer);
      window.clearTimeout(lateCloseRestoreTimer);
      window.removeEventListener('resize', scheduleResize);
      vv.removeEventListener('resize', scheduleResize);
      vv.removeEventListener('scroll', scheduleViewportScroll);
      document.removeEventListener('focusout', scheduleFocusOutSettle, true);
      window.removeEventListener('pageshow', scheduleFocusOutSettle);
      document.removeEventListener('visibilitychange', scheduleVisibleSettle);
      document.removeEventListener('scroll', schedulePanHostScroll, true);
      document.removeEventListener('touchstart', scheduleKeyboardTouchProbe, true);
      if (keyboardDismissPrearmRef.current === armKeyboardCloseMotion) keyboardDismissPrearmRef.current = null;
      clearKeyboardCloseMotion();
      clearViewportRecovery();
      setKbOpen(false);
      setKbPad(0);
    };
  }, [currentPage, minimalChatMode, snapToBottom]);

  // React 已先把 composer bottom、消息尾留位和壁纸画布写进 DOM；layout effect 在
  // 同一帧绘制前才切全局键盘类。关闭态顺带摘收缩壳，杜绝“壳先长、画布后长”。
  useLayoutEffect(() => {
    const active = currentPage === 'chat' || minimalChatMode;
    const open = active && kbOpen;
    document.body.classList.toggle('kb-open', open);
    document.documentElement.classList.toggle('kb-open', open);
    if (!open) {
      document.documentElement.classList.remove('kb-shrunk-world');
      document.documentElement.style.removeProperty('--kb-shrunk-shell-height');
    }
  }, [currentPage, kbOpen, minimalChatMode]);

  // 五八四〇批：iOS 为修正光标会把“可绘制画布”临时补到 baseline + pan；这个补高只负责
  // 不露底色，不能反过来参与 cover 比例。否则每次开键盘，正方形/横图会按补高后的 1300px
  // 重新 cover，看起来就是背景微微放大。裁切永远只按无键盘基线，扩出来的画布沿用同一组像素。
  const keyboardWallpaperRenderHeight = useMemo(() => resolveKeyboardCanvasHeight({
    baselineHeight: Math.max(1, keyboardViewportBaselineRef.current),
    layoutWidth: Math.max(1, keyboardViewportWidthRef.current),
    screenHeight: window.screen?.height,
    screenWidth: window.screen?.width,
    visibleBottom: keyboardViewportBaselineRef.current,
    viewportPan: 0,
  }), [keyboardCanvasHeight, keyboardBridgeWidth, keyboardWallpaperBaselineRevision]);
  const keyboardWallpaperGeometry = useMemo(() => resolveWallpaperCanvasGeometry({
    imageWidth: keyboardWallpaperDimensions?.width || 0,
    imageHeight: keyboardWallpaperDimensions?.height || 0,
    canvasWidth: keyboardBridgeWidth,
    canvasHeight: keyboardWallpaperRenderHeight,
  }), [keyboardWallpaperDimensions, keyboardBridgeWidth, keyboardWallpaperRenderHeight]);

  // The existing PersistentMainBackgrounds layer is the only chat wallpaper
  // surface. This effect only marks chat ownership and publishes its full-screen
  // pixel geometry; html/body/root/app-shell must not paint the image again.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    const appRoot = document.getElementById('root');
    const appShell = document.querySelector<HTMLElement>('.app-shell');
    const active = currentPage === 'chat' || minimalChatMode;
    // These classes mark the one chat canvas' ownership across the document tree.
    // They intentionally carry no background-image: independently covering the
    // same asset on four boxes created the visible restart below the composer.
    const canvasElements = [root, body, appRoot, appShell].filter((element): element is HTMLElement => element !== null);
    canvasElements.forEach((element) => element.classList.toggle('kb-chat-wallpaper-underlay', active));
    return () => {
      canvasElements.forEach((element) => element.classList.remove('kb-chat-wallpaper-underlay'));
      root.style.removeProperty('--kb-chat-wallpaper-size');
      root.style.removeProperty('--kb-chat-wallpaper-render-top');
      root.style.removeProperty('--kb-chat-wallpaper-canvas-height');
      root.style.removeProperty('--kb-chat-wallpaper-canvas-width');
    };
  }, [currentPage, minimalChatMode]);

  // Update pixels without ever removing the underlay between viewport frames.
  // React effect cleanup during a repeated focus was enough for iOS to snapshot
  // the solid html/body fallback for the whole native-keyboard session.
  useLayoutEffect(() => {
    if ((currentPage !== 'chat' && !minimalChatMode) || keyboardCanvasHeight <= 0) return;
    const root = document.documentElement;
    const wallpaperSource = String(effectiveChatBackground || '').trim();
    const hasCurrentMeasurement = Boolean(wallpaperSource)
      && keyboardWallpaperDimensionsSourceRef.current === wallpaperSource;
    const measuredGeometry = hasCurrentMeasurement ? keyboardWallpaperGeometry : null;
    // 保留旧契约的显式字段读取，但只在尺寸确实属于当前 source 时使用；
    // pending 期间绝不能把上一张图的 dimensions 当成新图的几何。
    const measuredBackgroundSize = measuredGeometry ? keyboardWallpaperGeometry?.backgroundSize : undefined;
    const measuredRenderTop = measuredGeometry ? keyboardWallpaperGeometry?.renderTop : undefined;
    const nextGeometry = {
      // 尺寸读取尚未完成时保留上一组像素几何。非空主题切换期间显示层同样
      // 保留旧图，不能让 canvas 先按 cover 重算再在下一帧跳回新尺寸。
      backgroundSize: measuredBackgroundSize || restingWallpaperGeometryRef.current.backgroundSize,
      renderTop: measuredRenderTop ?? restingWallpaperGeometryRef.current.renderTop,
    };
    // 一个键盘开合周期只使用聚焦前最后一组裁切像素。iOS 的原生 focus
    // 常早于第一帧 visualViewport resize，而 kbOpen 又要等几何采样才翻转。如果只看
    // kbOpen，这个窗口会先把缩短后的尺寸写成 resting cover，就是“偶尔点输入框
    // 背景放大”的剩余暗道。原生 activeElement/ref 与 focus-intent 任一命中即锁定，
    // 不等 React 键盘状态；输入框本身与 composer 定位仍完全由原机械负责。
    const focusTransitionActive = inputFocusedRef.current
      || document.activeElement instanceof HTMLTextAreaElement
      || document.body.classList.contains('kb-focus-intent');
    const wallpaperGeometryLocked = kbOpen || focusTransitionActive;
    if (!wallpaperGeometryLocked) {
      restingWallpaperGeometryRef.current = nextGeometry;
      keyboardWallpaperGeometryLockRef.current = null;
    } else if (!keyboardWallpaperGeometryLockRef.current) {
      keyboardWallpaperGeometryLockRef.current = { ...restingWallpaperGeometryRef.current };
      // 锁住的仍是未测定的相对关键字 cover：用同一壁纸 URL 同步探测自然尺寸，按静息
      // 画布盒子换算成 cover 等效像素值并立即锁存。像素值一到位，键盘期盒子实时补高
      // （可见底边+平移）也不会重新 cover；同步探测失败才保留异步 onload 读回路径。
      if (keyboardWallpaperGeometryLockRef.current.backgroundSize === 'cover' && wallpaperSource) {
        const probedDimensions = probeThemeImageDimensionsSync(wallpaperSource);
        const probedGeometry = probedDimensions
          ? resolveWallpaperCanvasGeometry({
              imageWidth: probedDimensions.width,
              imageHeight: probedDimensions.height,
              canvasWidth: keyboardBridgeWidth,
              canvasHeight: keyboardWallpaperRenderHeight,
            })
          : null;
        if (probedGeometry) {
          keyboardWallpaperGeometryLockRef.current = {
            backgroundSize: probedGeometry.backgroundSize,
            renderTop: probedGeometry.renderTop,
          };
        }
      }
    }
    const publishedGeometry = wallpaperGeometryLocked ? keyboardWallpaperGeometryLockRef.current! : nextGeometry;
    // 画布盒子永远发布实时值：六二一批的「可见底边+平移」补高与旋转/变宽都实时生效，
    // 不再锁存聚焦当刻的过期宽高。
    root.style.setProperty('--kb-chat-wallpaper-size', publishedGeometry.backgroundSize);
    root.style.setProperty('--kb-chat-wallpaper-render-top', `${publishedGeometry.renderTop}px`);
    root.style.setProperty('--kb-chat-wallpaper-canvas-height', `${keyboardCanvasHeight}px`);
    root.style.setProperty('--kb-chat-wallpaper-canvas-width', `${keyboardBridgeWidth}px`);
  }, [currentPage, minimalChatMode, kbOpen, keyboardCanvasHeight, keyboardBridgeWidth, effectiveChatBackground, keyboardWallpaperGeometry]);

  // ChatWindow stays mounted while switching pages. Blur and clear the global body
  // state so a previously focused hidden textarea cannot make roaming hide its UI.
  useLayoutEffect(() => {
    if (currentPage === 'chat' || minimalChatMode) return;
    // 左右侧栏常驻 portal 到 body，ChatWindow 本体 display:none 时不会自动卸载。
    // 离开聊天页要在浏览器绘制新页面前同步收起，防止侧栏跨页残留在设置等页面上。
    setLeftDrawer(false);
    setRightDrawer(false);
  }, [currentPage, minimalChatMode]);

  useEffect(() => {
    if (currentPage === 'chat') return;
    const active = document.activeElement;
    if (active instanceof HTMLTextAreaElement) active.blur();
    document.body.classList.remove('kb-open');
    document.documentElement.classList.remove('kb-open');
    document.documentElement.classList.remove('kb-chat-residual-pan');
    document.documentElement.style.removeProperty('--kb-chat-viewport-offset-top');
    document.documentElement.style.removeProperty('--kb-chat-stage-offset-top');
    // 四五一〇批：离开聊天页时收缩世界门同步关（与 kb-open 双清点同纪律）。
    document.documentElement.classList.remove('kb-shrunk-world');
    document.documentElement.style.removeProperty('--kb-shrunk-shell-height');
    inputFocusedRef.current = false;
    setKbOpen(false);
    setKbPad(0);
    // 五八八批：键盘留下的文档级平移是全局状态——以前只清聊天页自己的类和变量，
    // 切到主页/漫游后整页仍向上错位、底部一条实色遮挡带跟着所有页面。离开聊天时
    // 一并做一次外层视口归零（无残留时是空操作）。
    restoreOuterViewportPan();
    // 一〇三〇批：纯视觉残留（offsetTop 卡住、盒子/滚动全零）时上面的归零全是
    // 空操作——"切到其他页面也错位"的形态正是它。命中就强制视口重钳制一次。
    const vv = window.visualViewport;
    if (vv && isVisualOnlyViewportResidual({
      visualOffsetTop: vv.offsetTop,
      boxPan: Math.max(0, Math.round(-(document.body?.getBoundingClientRect().top || 0))),
      docScrollTop: Math.max(
        document.scrollingElement ? document.scrollingElement.scrollTop : 0,
        document.documentElement.scrollTop || 0,
      ),
    })) {
      forceVisualViewportReclamp();
    }
  }, [currentPage]);

  // 只有首次进入/真正切换角色或群聊才重置位置。主标签返回同一聊天时保留历史阅读位置；
  // 原本就在底部才同步跟随后台新消息。全部在首帧前完成，不追加下一帧的第二次滚动。
  const lastPositionedSessionRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (currentPage !== 'chat') return;
    if (lastPositionedSessionRef.current === sessionKey) {
      if (nearBottomRef.current) snapToBottom();
      return;
    }
    lastPositionedSessionRef.current = sessionKey;
    nearBottomRef.current = true;
    snapToBottom();
  }, [currentPage, sessionKey, snapToBottom]);

  const totalTokens = tokenUsage.reduce((s, e) => s + e.inputTokens + e.outputTokens + e.cacheReadTokens + e.cacheCreateTokens, 0);
  // 五八三〇批：完整聊天 dock 现为真正覆盖层，不再占 Layout 的 flex 高度。
  // 关闭态用同尺寸 reserve 保持输入框原位置；键盘开态 CSS 把 reserve 归零，
  // composer 直接贴可视底，不会再被透明但占位的 nav 行裁掉。极简/悬浮球模式都没有完整 dock。
  // 关闭态的 dock 留位不再读取会被 body.kb-open 改写的 CSS 变量。否则全局类先变、
  // React 后变时仍可能出现一帧 0↔74px。这里把关闭终点写成稳定常量；开态分支完全
  // 不携带 dock 留位，二者由同一枚 kbOpen 快照二选一。
  const bottomNavReserveCss = minimalChatMode || compactBottomNav ? '0px' : '86px';
  // 八二三真机账：收纳底栏打开翻转 gap=-373，React 提交后稳定帧 gap=-345，唯一
  // 差值正是旧键盘底部补偿的 -28px。输入栏 padding 已经恒定，再把
  // 旧差值塞进外层 bottom 只会让整栏额外下沉一次；开态此后只认 kbPad 这一笔坐标。
  const composerBottomCss = kbOpen
    ? `${kbPad}px`
    : bottomNavReserveCss;
  const contentBottomCss = kbOpen
    ? `${Math.max(16, composerOverlayHeight + Math.max(0, kbPad) + 16)}px`
    : `calc(${Math.max(16, composerOverlayHeight + 16)}px + ${bottomNavReserveCss})`;
  // 本机这台累计已用 token（真数据，放进 tooltip）。
  const usedTotal = cumulativeTokens.input + cumulativeTokens.output + cumulativeTokens.cacheRead + cumulativeTokens.cacheCreate;
  const formatTokens = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${n}`;
  // 日期分隔（轻量编辑感小字距英文风）：JUL 06 · SUN，跨年补年份（二九三〇批：北京台历）
  const fmtDaySep = (ts: number) => {
    const d = new Date(ts);
    const md = d.toLocaleDateString('en-US', { timeZone: 'Asia/Shanghai', month: 'short', day: '2-digit' }).replace(',', '').toUpperCase();
    const wd = d.toLocaleDateString('en-US', { timeZone: 'Asia/Shanghai', weekday: 'short' }).toUpperCase();
    const yNow = bjShift().getUTCFullYear();
    const yMsg = bjShift(ts).getUTCFullYear();
    const y = yMsg !== yNow ? `${yMsg} ` : '';
    return `${y}${md} · ${wd}`;
  };

  // 把选中的文件拆成：三通道共用图片 + 文本/网页/数据 + 本机抽取的 Office 正文。
  // 内容仍随用户消息原文走既有 outbox/恢复/历史，不新增第二套附件数据库，也不把二进制/base64 塞进模型窗口。
  // 图片转换失败必须整条停下，不能显示为“已发图”却把纯文本交给角色。
  const IMG_ATTACH_CAP = 9; // 二〇五批·防token爆量：单条消息最多带9张图——几十张一次塞进请求会烧爆角色通道输入token
  const IMG_ATTACH_TOTAL_BYTES = 12 * 1024 * 1024;
  const processFiles = async (files: File[]): Promise<{ images: string[]; extraText: string; dropped: number; imageFailures: string[] }> => {
    const images: string[] = [];
    const textParts: string[] = [];
    const imageFailures: string[] = [];
    let imageBytes = 0;
    let fileTextChars = 0;
    let dropped = 0;
    for (const f of files) {
      if (isRasterChatImageFile(f)) {
        if (images.length >= IMG_ATTACH_CAP) { dropped++; continue; }
        try {
          const image = await prepareChatImage(f, 1024);
          const nextBytes = imageBytes + dataUrlByteLength(image);
          if (nextBytes > IMG_ATTACH_TOTAL_BYTES) throw new Error('本次图片合计超过大小上限');
          images.push(image);
          imageBytes = nextBytes;
        } catch (error) {
          const reason = error instanceof Error && error.message ? `（${error.message}）` : '';
          imageFailures.push(`${f.name || '未命名图片'}${reason}`);
        }
      } else {
        const remaining = Math.max(0, CHAT_FILE_TOTAL_TEXT_CAP - fileTextChars);
        const result = await readChatFile(f, remaining);
        if (remaining === 0 && result.truncated) result.note = '本条消息的附件正文合计已到36,000字；只发送了这个文件的名称和大小';
        fileTextChars += result.content.length;
        textParts.push(chatFileMessage(result));
      }
    }
    return { images, extraText: textParts.join('\n\n'), dropped, imageFailures };
  };

  // 二五一批：空发送时判断该用哪句措辞——TA还没回你最新那条(常见于"发了没接上")用"回复ta最后那条"；
  // TA已经回过(想让TA接着说/说完)用原来的续写措辞。系统小注(卡住提示/未配通道note/隐藏的催促)不算TA的真实回复。
  const pickNudge = (roomScope: string | null): string => {
    const hidden = new Set(useAppStore.getState().hiddenMsgIds || []);
    const msgs = useChatStore.getState().messages.filter((m) =>
      roomScope ? m.roomId === roomScope : (!m.roomId && (m.aiId || 'companion') === currentAiId));
    let lastUser = 0; let lastReply = 0;
    for (const m of msgs) {
      if (m.role === 'user') {
        if (!hidden.has(m.id)) lastUser = Math.max(lastUser, m.timestamp); // 隐藏的=以前的空发送催促，不算我说的话
        continue;
      }
      if (m.role !== 'assistant') continue;
      if (m.id.startsWith('stuck-note-') || m.id.startsWith('note-')) continue; // 看门狗小注/未配通道note≠TA回了
      lastReply = Math.max(lastReply, m.timestamp);
    }
    return lastUser > lastReply ? PENDING_REPLY_NUDGE : CONTINUE_NUDGE;
  };

  const handleSend = async (text: string, files?: File[]) => {
    const preparingRoleId = !inRoom && files?.length ? currentAiId : null;
    if (preparingRoleId) sendPreparationRoleRef.current = preparingRoleId;
    try {
      let images: string[] | undefined;
      let body = text;
      if (files && files.length > 0) {
        const { images: imgs, extraText, dropped, imageFailures } = await processFiles(files);
        if (imageFailures.length) {
          const names = imageFailures.slice(0, 2).join('、');
          const more = imageFailures.length > 2 ? `等 ${imageFailures.length} 张` : '';
          setMsgToast(`图片没有送出：${names}${more}。请重新选择 JPEG、PNG 或 WebP 图片`);
          setTimeout(() => setMsgToast(''), 4200);
          return;
        }
        images = imgs.length ? imgs : undefined;
        if (extraText) body = body ? `${body}\n\n${extraText}` : extraText;
        if (dropped > 0) { setMsgToast(`一次最多发 ${IMG_ATTACH_CAP} 张图，多出的 ${dropped} 张这次没带上`); setTimeout(() => setMsgToast(''), 2400); }
      }
      // 引用回复：仍以轻量文本协议随正文发送，模型/导出/历史都能理解；显示层会拆成独立引用卡。
      if (quoteMsg) {
        const q = quoteExcerpt(quoteText || quoteMsg.content || '');
        const quoteAuthor = quoteMsg.role === 'user'
          ? '我'
          : (roles.find((r) => r.id === (quoteMsg.aiId || 'companion'))?.name || '角色');
        if (q) body = buildQuotedMessage(quoteAuthor, q, body);
        setQuoteMsg(null);
        setQuoteText('');
      }
    // 群聊模式：发给房间（按本群随机轮数或固定队列编排），现已支持发图+文件。
    // 只发图不打字：消息气泡就显示图本身，别再塞"看看这张图"这种占位文字(用户不想看到)。
    // 给模型的提示词兜底在 apiMsgs 里单独加(text || '看看这张图')，不影响气泡显示。
      if (inRoom && currentRoomId) {
        if (body || images) {
        // 二五三批：本会话队列非空时新消息也排队(保先来后到)——重连后300ms冲队窗口里直发会插到老消息前面
          if (isConnected && !hasQueuedOutbox(undefined, currentRoomId)) sendGroupMessage(currentRoomId, body, images);
          else queueGroupSend(currentRoomId, body, images);
        } else if (isConnected) sendSilent(pickNudge(currentRoomId), currentRoomId); // 群聊也支持"空发送=静默续写"(2026-07-09 与单聊对齐)
        else queueSilent('继续', currentRoomId);
        return;
      }
      if (images || body) {
      // 三四〇批：聊天页普通发送也统一先落持久outbox，再由发送事务立即交接。以前只有“正在回复/断线”
      // 才入箱；空闲直发会先在手机端做记忆召回和上下文装配，用户点完立刻切后台时页面可能在真正
      // WS发送前被冻结，离开再久服务器也没收到。统一入口不删减任何记忆/上下文，只把原始消息凭据
      // 先保住；连接空闲时queueSend会在同一拍flush，正常发送体感不增加等待。
        // 读 DOCX/XLSX/HTML 等附件是异步的；用户若在读取期间切换角色，仍必须送给点击发送时的角色。
        queueSend(body, images, preparingRoleId || currentAiId);
        return;
      }
      if (isConnected) sendSilent(pickNudge(null)); // 空输入=静默续写(措辞按"TA回没回你最新那条"分场景)
      else queueSilent('继续');
    } finally {
      if (preparingRoleId && sendPreparationRoleRef.current === preparingRoleId) {
        sendPreparationRoleRef.current = null;
      }
    }
  };

  const handleClear = async () => {
    setShowClearConfirm(false);
    const result = await restartRoleData();
    setMsgToast(result.openingRestored ? '角色已重启，开场白已恢复' : '角色已重启');
    setTimeout(() => setMsgToast(''), 2400);
  };

  const confirmQuotaModeSwitch = () => {
    if (!quotaModeConfirm) return;
    const { roleId, to } = quotaModeConfirm;
    // 弹窗打开后角色可能已被删掉；这种情况下只关闭，不把配置写到别处。
    const liveRole = useAppStore.getState().roles.find((role) => role.id === roleId);
    if (!liveRole) {
      setQuotaModeConfirm(null);
      return;
    }
    const liveMode = activeClaudeRotationProfileName(liveRole);
    // 另一页面／同步在弹窗期间已经切到目标：不重复写、不制造一次假的“刚切换”。
    if (liveMode === to) {
      setQuotaModeConfirm(null);
      setMsgToast(`「${liveRole.name}」已经是${QUOTA_MODE_NAMES[to]}模式，没有重复修改`);
      setTimeout(() => setMsgToast(''), 2600);
      return;
    }
    // 极简档带新修订号整份同步，只能建在本次连接已装好的服务器正本上；正本未到时不切，免得极简按本机旧值建档。
    const minimalProfiles = to === 'minimal' && !liveRole.rotationProfiles?.minimal ? createMinimalRotationProfile(liveRole) : undefined;
    if (minimalProfiles === null) {
      setQuotaModeConfirm(null);
      setMsgToast('正在读取服务器上的设置，请稍后再切到极简模式');
      setTimeout(() => setMsgToast(''), 3200);
      return;
    }
    if (minimalProfiles) updateRole(roleId, { quotaMode: to, rotationProfiles: minimalProfiles });
    else updateRole(roleId, { quotaMode: to });
    setQuotaModeConfirm(null);
    setMsgToast(to === 'light'
      ? '已切到轻量模式；从下一条起加强同原窗重复动态资料去重，质量关键资料与角色输出不变'
      : to === 'minimal'
        ? '已切到极简模式；从下一条起按极简档少带可选材料，固定前缀变化、缓存重新写入一次；角色说话方式和输出不受限制'
        : '已恢复正常模式；质量关键资料、角色说话方式和输出内容都不受影响');
    setTimeout(() => setMsgToast(''), 3200);
  };

  // 游戏悬浮入口复用上面全部聊天事务，只替换最终视图。单聊仍走 queueSend，群聊仍走
  // sendGroupMessage/queueGroupSend；因此角色记忆、群聊计划与三通道没有第二套实现。
  if (isGameOverlayShell()) {
    const streamingContent = inRoom
      ? activeRoomKeys.map((key) => (
          <StreamingSection key={key} viewKey={key} currentAiId={currentAiId} inRoom={true} />
        ))
      : showStreaming
        ? <StreamingSection viewKey={viewKey} currentAiId={currentAiId} inRoom={false}
          compactConfirming={!!manualCompactConfirm?.resumeOriginal}
          compactScope={(() => { try { return JSON.parse(quota.manualCompactConfirmationScope || '[]')[0] || ''; } catch { return ''; } })()}
          onOpenWindow={openNewWindowConfirm}
          onCompact={tryOriginal => {
            if (!quota.manualCompact || !quota.manualCompactConfirmationScope || quota.manualCompactBusy) return;
            const submit = quota.manualCompact, scope = quota.manualCompactConfirmationScope;
            setManualCompactConfirm({ scope, roleName: currentRole?.name || '角色', resumeOriginal: true,
              submit: async () => { if (!await tryOriginal()) submit(scope); } });
          }} />
        : undefined;
    return (
      <>
        <TopToast message={topToast} visible={chatToastVisible} variant={!rotationPending && msgToast ? 'message-action' : undefined} />
        <GameDanmakuOverlay
          messages={shownMessages}
          streamingContent={streamingContent}
          isStreaming={inputStreaming}
          isConnected={isConnected}
          inRoom={inRoom}
          onSend={handleSend}
          onInterrupt={() => {
            if (inRoom) activeRoomKeys.forEach((key) => interrupt(key));
            else interrupt(viewKey);
          }}
        />
      </>
    );
  }

  return (
    <div
      ref={chatStageRef}
      className="chat-page-stage flex flex-col h-full relative isolate"
      style={{ backgroundColor: effectiveChatBackground ? 'transparent' : undefined }}
    >
      <TopToast message={topToast} visible={chatToastVisible} variant={!rotationPending && msgToast ? 'message-action' : undefined} />
      {/* 完整与极简模式都只由Layout里的PersistentMainBackgrounds绘制聊天底图；这里不再Portal
          另一张图，也不让html/body在输入框下方重新cover。 */}
      {/* 右侧聊天管理入口的“重启角色”确认 */}
      {showClearConfirm && (
        <ChatOverlayPortal>
        <div className="fixed inset-0 z-50 flex items-center justify-center pgy-overlay">
          <div className="relative mx-8 p-5 pt-14 text-center space-y-4 max-w-xs modal-sheet backdrop-blur-xl rounded-2xl border modal-line">
            <OverlayCloseButton onClose={() => setShowClearConfirm(false)} label="关闭重启角色确认" />
            <div className="text-sm text-brown font-medium">确认重启当前角色？</div>
            <div className="text-[11px] text-brown-light/50">聊天、记忆和所有功能数据会清空；角色卡、人设、通道及原始开场白保留，恢复成刚导入的样子。数据不可恢复。</div>
            <div className="flex gap-3">
              <button
                onClick={() => setShowClearConfirm(false)}
                className="flex-1 py-2 rounded-xl bg-cream-dark/40 text-brown text-sm"
              >
                取消
              </button>
              <button
                onClick={handleClear}
                className="flex-1 py-2 rounded-xl bg-rose-warm text-white text-sm"
              >
                确认重启
              </button>
            </div>
          </div>
        </div>
        </ChatOverlayPortal>
      )}

      {/* 正常/轻量模式二次确认：第一次点击只打开本层，确认后才写入角色配置。 */}
      {quotaModeConfirm && (
        <ChatOverlayPortal>
        <div className="fixed inset-0 z-[80] overflow-y-auto overscroll-contain pgy-overlay" onClick={() => setQuotaModeConfirm(null)}>
          <div className="min-h-full flex items-center justify-center p-4">
            <div
              ref={quotaModeDialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="quota-mode-confirm-title"
              aria-describedby="quota-mode-confirm-description"
              className="relative mx-auto w-full max-w-xs modal-sheet backdrop-blur-xl rounded-2xl border modal-line p-5 pt-14 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <OverlayCloseButton onClose={() => setQuotaModeConfirm(null)} label="关闭额度模式切换确认" />
              <div className="text-center space-y-1.5">
                <div id="quota-mode-confirm-title" className="text-sm text-brown font-medium">
                  确认切换为{QUOTA_MODE_NAMES[quotaModeConfirm.to]}模式？
                </div>
                <div className="text-[11px] text-brown-light/50 break-words">
                  仅应用于角色「{quotaModeConfirm.roleName}」 · {QUOTA_MODE_NAMES[quotaModeConfirm.from]} → {QUOTA_MODE_NAMES[quotaModeConfirm.to]}
                </div>
              </div>
              <div id="quota-mode-confirm-description" className="rounded-xl bg-cream-dark/20 px-3 py-2.5 text-[11.5px] leading-relaxed text-brown-light/60 space-y-1">
                {quotaModeConfirm.to === 'minimal' ? (
                  <>
                    <div>· 极简按本角色的极简档少带可选材料：情感手册（主动亲近、脆弱的心）、稳定绑定世界书和身份世界书默认不带，可在额度设置的极简页签里单独打开；每轮旧记忆按极简档的字数和条数，人格辅助最多 1 条、280 字，标过的喜欢／不喜欢每次最多 1 条，相处体感和心绪余波出现的次数是轻量的一半。</div>
                    <div>· 近期原文不减少；点名问旧事和问「X 是什么」的证据不受每轮旧记忆上限限制；可再生动态尾和轻量一样延长重复去重窗口。</div>
                    <div>· 压缩或换窗后的第一轮仍按「压缩或换窗后的第一轮」补足旧记忆和人格辅助（Claude、GPT 订阅私聊）。</div>
                    <div>· 不要求角色改变语言风格、说话方式、篇幅、主动性或内容。</div>
                    <div>· 固定前缀会变化，缓存要重新写入一次；这和界面里的「聊天极简模式」（只改界面显示）是两回事。</div>
                  </>
                ) : quotaModeConfirm.to === 'light' ? (
                  <>
                    <div>· 轻量只延长可再生动态尾的重复去重窗口；质量关键上下文仍完整保留。</div>
                    <div>· 不减少近期原文、稳定 system、命中记忆、世界书、状态或换窗交接内容。</div>
                    <div>· 不要求角色改变语言风格、说话方式、篇幅、主动性或内容。</div>
                    <div>· 自动记忆只在北京时间 03:00–07:00 检查；错过当晚直接等下一夜，不在白天补跑。</div>
                  </>
                ) : (
                  <div>· 正常与轻量的质量关键聊天资料和输出边界完全相同；轻量只多做可再生重复去重。</div>
                )}
                {quotaModeConfirm.from === 'minimal' && <div>· 离开极简会恢复情感手册和世界书等材料，固定前缀变化，缓存重新写入一次；极简档的设置保留。</div>}
                <div>· 正常、轻量、游戏陪伴各有一份独立自动换血设置；切换只读取目标模式那份，绝不改另外两份。</div>
                <div>· 极简也有自己的一份；第一次切到极简时以轻量当前值为底建立（旧记忆字数和条数减半，换窗、压缩门槛照搬），不改其它几份。</div>
                <div>· 切换本身不调用模型，从下一条消息开始生效。</div>
              </div>
              <div className="flex gap-3">
                <button
                  ref={quotaModeCancelRef}
                  type="button"
                  onClick={() => setQuotaModeConfirm(null)}
                  className="flex-1 min-h-11 py-2 rounded-xl bg-cream-dark/40 text-brown text-sm"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={confirmQuotaModeSwitch}
                  className="flex-1 min-h-11 py-2 rounded-xl bg-accent text-white text-sm"
                >
                  确认切换到{QUOTA_MODE_NAMES[quotaModeConfirm.to]}
                </button>
              </div>
            </div>
          </div>
        </div>
        </ChatOverlayPortal>
      )}

      {/* 左侧角色三点菜单的“重启角色”确认 */}
      {wipeTarget && (
        <ChatOverlayPortal>
        <div className="fixed inset-0 z-50 flex items-center justify-center pgy-overlay" onClick={() => setWipeTarget(null)}>
          <div onClick={(e) => e.stopPropagation()} className="relative mx-8 p-5 pt-14 text-center space-y-4 max-w-xs modal-sheet backdrop-blur-xl rounded-2xl border border-rose-warm/40">
            <OverlayCloseButton onClose={() => setWipeTarget(null)} label="关闭重启角色确认" />
            <div className="text-sm text-rose-warm font-medium">重启角色「{wipeTarget.name}」？</div>
            {!delDetailOpen ? (
              <button onClick={() => setDelDetailOpen(true)} className="text-[11px] text-rose-warm/90 hover:text-rose-warm underline underline-offset-2 transition-colors">重启会影响什么 ›</button>
            ) : (
              <div className="text-[11px] text-brown-light/60 leading-relaxed">会删除该角色的聊天、记忆、日记、心情、碎碎念、梦境、问答、待办、游戏进度和漫游状态等<b>全部数据，不可恢复</b>；角色卡配置与原始开场白会保留并重新显示。</div>
            )}
            <div className="flex gap-3">
              <button onClick={() => setWipeTarget(null)} className="flex-1 py-2 rounded-xl bg-cream-dark/40 text-brown text-sm">取消</button>
              <button onClick={() => { const id = wipeTarget.id; setWipeTarget(null); void restartRoleData(id).then((result) => { setMsgToast(result.openingRestored ? '角色已重启，开场白已恢复' : '角色已重启'); setTimeout(() => setMsgToast(''), 2400); }); }} className="flex-1 py-2 rounded-xl bg-rose-warm text-white text-sm">确认重启</button>
            </div>
          </div>
        </div>
        </ChatOverlayPortal>
      )}

      {/* 手动开新窗口：默认零模型；用户明确勾选时才由角色自己的通道整理交接。 */}
      {showNewSessionConfirm && currentChannelFamily === 'claude' && (
        <ChatOverlayPortal>
        <div className="fixed inset-0 z-50 flex items-center justify-center pgy-overlay" onClick={() => { if (!nsBusy) setShowNewSessionConfirm(false); }}>
          <div onClick={(e) => e.stopPropagation()} className="relative mx-8 p-5 pt-14 space-y-4 max-w-sm modal-sheet backdrop-blur-xl rounded-2xl border modal-line">
            <OverlayCloseButton onClose={() => setShowNewSessionConfirm(false)} disabled={nsBusy} label="关闭开新窗口确认" />
            <div className="text-sm text-brown font-medium text-center">开 Claude 新窗口？</div>
            {(() => { // 二二二批·开窗统计（用户0718点名）：这个窗口聊了多久/多少条 + 距上个窗口多久。纯本地计算零请求。
              // 二四二批·口径讲清（用户0719"几天前开的+1000多条不正常吧"）：这里的"窗口"=上次手动开新窗口以来
              // 的整段对话——后台省额度的「换血」是底层无感换会话，**不清这份记录也不重置计数**，几天没手动开窗
              // 数字就是会这么大。计数剔除被隐藏的小注（静默续写"继续"等），少虚胖一点。
              const key = inRoom && currentRoomId ? `room:${currentRoomId}` : `ai:${currentAiId}`;
              const hiddenIds = new Set(useAppStore.getState().hiddenMsgIds || []);
              const cur = messages.filter((m) => (inRoom ? m.roomId === currentRoomId : (!m.roomId && (m.aiId || 'companion') === currentAiId)) && !hiddenIds.has(m.id));
              const fmtDur = (ms: number) => {
                const mm = Math.floor(ms / 60000);
                if (mm < 60) return `${Math.max(1, mm)}分钟`;
                const h = Math.floor(mm / 60);
                if (h < 24) return `${h}小时${mm % 60 ? `${mm % 60}分` : ''}`;
                const d = Math.floor(h / 24);
                return `${d}天${h % 24 ? `${h % 24}小时` : ''}`;
              };
              let prev: { endedAt?: number; count?: number } | null = null;
              try { prev = JSON.parse(localStorage.getItem(`window-meta-${key}`) || 'null'); } catch { /* 没有就不显示 */ }
              // 二四五批：这段对话若换过血（桥接给了这个会话键的换血时刻），把"最新一段"的账单独亮出来。
              // 二七〇批·修检测(0720实测 rotatedAt 里是 …solo:companion:e7/e8，旧写法只查当前"窗口代数"e、
              // 代数一漂移就查不到、永远显示"还没换血")：改成按角色前缀(去掉 :e代数后缀)匹配、取最近一次换血。
              const selectedRotation = !inRoom
                ? selectRotationAuditForConversation(rotationAudit, conversationKeyFor(currentAiId, null))
                : null;
              const rotAt = selectedRotation?.at;
              const rotReason = selectedRotation?.reason || '';
              const rotIsGlobal = selectedRotation?.global === true;
              // 用户看到的是“底层会话边界”：自动重建和手动开新窗口都算一次边界，取两者中最近的时间。
              // 自动统计次数仍只在桥接账本里保留，不拿它影响额度审计。
              const manualAt = Number(prev?.endedAt) > 0 ? Number(prev?.endedAt) : 0;
              const boundaryAt = Math.max(Number(rotAt) || 0, manualAt);
              const boundaryIsManual = manualAt > (Number(rotAt) || 0);
              const seg = typeof rotAt === 'number' && rotAt > 0 && cur.length && rotAt > cur[0].timestamp ? cur.filter((m) => m.timestamp > rotAt) : null;
              const reasonLabel: Record<string, string> = { 'cold-adaptive': '历史版本缓存冷换窗（现已停用）', 'cold-fixed': '历史版本停聊换窗（现已停用）', bag: '包袱达到你设置的门槛', rounds: '轮数达到你设置的门槛', 'reply-shrinking': '历史版本回复体检（现已停用）', 'system-prefix-changed': '历史版本稳定背景换窗（现已停用）', 'system-hash-bootstrap': '稳定背景首次建会话', 'legacy-captured': '旧账升级前留存', 'legacy-audited': '升级前实账留存', auto: '历史自动规则' };
              const detail = `屏幕现存${cur.length}条消息${cur.length ? `，最早一条在${fmtDur(Date.now() - cur[0].timestamp)}前` : ''}。${manualAt ? `上次手动开新窗口在${fmtDur(Date.now() - manualAt)}前，当时共${prev?.count || 0}条。` : ''}${rotAt ? `${rotIsGlobal ? '桥接最近一次底层会话重建' : '当前TA最近一次底层会话重建'}原因：${reasonLabel[rotReason] || rotReason || '自动规则'}${seg && !rotIsGlobal ? `；之后聊了${seg.length}条` : ''}。` : ''}换血只重建底层会话，不清屏；手动开新窗口也会建立新的底层会话，并清空当前屏幕记录。`;
              return (
                <div className="text-[11px] text-brown-light/50 text-center space-y-1.5">
                  {boundaryAt > 0 ? <b>距上一次底层会话更换：{rotationAgeLabel(boundaryAt)}{boundaryIsManual ? '（含手动开新窗口）' : ''}</b>
                    : rotationAudit === null ? <b>正在核对上一次换血…</b>
                    : rotationAudit.unavailable ? <b>换血实账暂时没连上，稍后会自动再核对</b>
                    : <b>还没有可核对的换血记录</b>}
                  <div className="flex justify-center"><Expl label="查看窗口与换血明细" text={detail} /></div>
                </div>
              );
            })()}
            <Expl label="查看开新窗口会影响什么">
              <div className="space-y-1.5">
                <div>· 只影响<b>当前这个角色的聊天窗口</b>：旧消息只从屏幕隐藏，聊天原文仍保留；TA下条消息从新底层会话开始。</div>
                <div>· 平时从右侧栏一键切 Claude / GPT <b>不会清屏</b>，两边底层会话分开保存；只有在这里确认开新窗口，才会让这个角色整体进入新窗口代数。</div>
                <div>· <b>不会丢</b>：已经蒸馏的长期记忆、日记/心情等板块记录、其他角色和群聊。</div>
                <div>· 交接保底：先保存并核对整窗原文。默认不调用 Claude；如果你勾选下面的选项，才会让角色自己的通道整理交接。</div>
              </div>
            </Expl>
            <Expl label="查看交接说明" text="默认开新窗口只会把整窗原文写入共同时间线并读回核验，再把已有长期记忆和最后几句原话交给新窗口首轮，不请求 Claude 写摘要。勾选后，也会先切断旧大窗口，再在新窗口最多调用 Claude 一次整理交接；失败不会重试，也不会顺带启动折叠、老化或追平。普通12→8记忆整理仍按原机制在安全时机独立完成。" />
            <label className="flex items-start gap-2.5 rounded-xl border border-lavender/25 bg-lavender/6 px-3 py-2.5 text-[11px] text-brown-light/75 cursor-pointer">
              <input
                type="checkbox"
                checked={nsDistill}
                onChange={(e) => setNsDistill(e.target.checked)}
                disabled={nsBusy}
                className="mt-0.5 accent-lavender"
              />
              <span>
                <b className="text-brown">关窗前让角色整理一段交接摘要</b>
                <span className="block text-[10px] text-brown-light/55 mt-0.5">安全切断旧窗口后，在新窗口最多调用一次；失败不重试。不勾选则全程零模型。</span>
              </span>
            </label>
            <div className="flex gap-3">
              <button
                onClick={() => setShowNewSessionConfirm(false)} disabled={nsBusy}
                className="flex-1 py-2 rounded-xl bg-cream-dark/40 text-brown text-sm disabled:opacity-50"
              >
                取消
              </button>
              <button
                disabled={nsBusy}
                onClick={() => {
                  setNsNote('');
                  const roleId = currentAiId;
                  const roleName = currentRole?.name || currentAiId;
                  const withSummary = nsDistill;
                  if (showStreaming || hasQueuedOutbox(roleId, null) || sendPreparationRoleRef.current === roleId) {
                    setNsNote('这个角色还有一条消息正在发送或回复。请先点停止并等它结束，再安全开窗；这次没有调用模型。');
                    return;
                  }
                  const taskId = beginManualWindowTask(roleId, roleName, withSummary);
                  if (taskId == null) {
                    setNsNote('已有一个开窗任务正在运行，没有重复发起。');
                    return;
                  }
                  const capturedMessages = messages.filter((message) => !message.roomId && (message.aiId || 'companion') === roleId);
                  setShowNewSessionConfirm(false);
                  void (async () => {
                    try {
                      const store = useChatStore.getState();
                      updateManualWindowTask(taskId, '正在把整窗原文写入共同时间线并逐条读回核验…');
                      // The checkpoint retries its own steps but has no overall deadline; a stuck
                      // storage promise would leave this task spinning forever and block later opens.
                      const checkpointDeadline = AbortSignal.timeout(90_000);
                      const prepared = await Promise.race([
                        store.checkpointWindowHandoff(roleId),
                        new Promise<{ ok: false; msg: string }>((resolve) => checkpointDeadline.addEventListener('abort', () => resolve({
                          ok: false, msg: '原文核对超过 90 秒仍未完成（本地存储或网络卡住）；旧聊天保持不变，未调用 Claude，可稍后再试。' }), { once: true })),
                      ]);
                      if (!prepared.ok || !prepared.sourceConversationKey || (withSummary && !prepared.handoff)) {
                        failManualWindowTask(taskId, prepared.msg || '原文没有核对完成；旧聊天保持不变，未调用 Claude。');
                        return;
                      }
                      updateManualWindowTask(taskId, '原文已核对。正在写入全新的窗口标识并等待服务器确认…');
                      const opened = await store.newSession({ aiId: roleId, summaryRequested: withSummary });
                      if (!opened.ok) {
                        failManualWindowTask(taskId, opened.msg);
                        return;
                      }
                      try {
                        localStorage.setItem(`window-meta-ai:${roleId}`, JSON.stringify({
                          endedAt: Date.now(),
                          count: capturedMessages.length,
                          startedAt: capturedMessages[0]?.timestamp || null,
                        }));
                      } catch { /* 统计附属项失败不改变已确认的安全换窗 */ }
                      try { resetCliRounds(conversationKeyFor(roleId, null)); } catch { /* ignore */ }
                      if (!withSummary) {
                        finishManualWindowTask(taskId, '原文和交接袋都已核对；本次模型调用为 0。你可以直接发送下一句话。');
                        return;
                      }
                      updateManualWindowTask(taskId, '旧大窗口已经切断；正在新窗口用唯一一轮 Claude 整理交接…');
                      const summary = await useChatStore.getState().summarizeWindowHandoff({
                        aiId: roleId,
                        handoff: prepared.handoff || '',
                        requestId: opened.requestId || '',
                        sourceConversationKey: prepared.sourceConversationKey,
                        targetConversationKey: opened.targetConversationKey || '',
                      });
                      if (!summary.sendReady || conversationKeyFor(roleId, null) !== opened.targetConversationKey) {
                        awaitManualWindowRelease(taskId, summary.releaseMessage || '发送恢复尚未确认；已确认的新窗口保持不变。', async () => {
                          const release = await confirmManualWindowSummaryRelease({
                            aiId: roleId, requestId: opened.requestId || '', targetConversationKey: opened.targetConversationKey || '',
                          });
                          return conversationKeyFor(roleId, null) === opened.targetConversationKey ? release
                            : { ready: false, message: '当前窗口标识已经变化，请重新同步；这次确认不会更换窗口。' };
                        });
                        return;
                      }
                      if (summary.ok) {
                        finishManualWindowTask(taskId, summary.msg);
                        return;
                      }
                      // 桥接只在成功回合后登记 session；失败不会留下可续用映射。保留同一个用户明确
                      // 开出的新 key 即可，不能在背后再推进一次窗口代数。
                      finishManualWindowTask(taskId, `${summary.msg}；没有重试，也没有暗开第二个窗口。未被消除的聊天和已保存记忆仍保留，你可以直接发送下一句话。`);
                    } catch {
                      failManualWindowTask(taskId, '安全检查没有完整通过；没有继续发起新的模型调用。');
                    }
                  })();
                }}
                className="flex-1 py-2 rounded-xl bg-lavender text-white text-sm disabled:opacity-60"
              >
                {nsBusy ? (nsDistill ? '正在整理并核对…' : '正在核对原文…') : '开 Claude 新窗口'}
              </button>
            </div>
            {nsNote && <div className="text-[11px] leading-relaxed text-rose-warm/90 text-center">{nsNote}</div>}
          </div>
        </div>
        </ChatOverlayPortal>
      )}

      {/* Header — 支持自定义：颜色(行内 backgroundColor) + 背景图(独立图层，透明度可调) */}
      <div
        // 夜间兼容层把 dark:bg 类映射成 !important，会压死行内自定义/滑杆合成色（一五九批教训）——
        // 自定义了颜色或动过UI栏滑杆时都要摘掉这个类，让行内色在日/夜都赢。
        // 五八八批：去掉顶栏底部那条 border-accent/6 发丝线——顶栏与消息区之间那条
        // "上部缝隙"就是它（顶栏、安全区、系统状态区全是同一枚 chrome 实色，唯独这条
        // 6% 强调色细线横在中间）。分隔感交给顶栏磨砂与壁纸自身的明暗对比。
        className="chat-topbar relative isolate flex shrink-0 items-center justify-between px-4 py-1.5"
        style={chatTopBarStyle}
      >
        {chatTopBarImg && (
          <ThemeBackgroundLayer image={chatTopBarImg} slot="chat-bar-top" opacity={chatTopBarOpacity ?? 1} />
        )}
        <div className="relative z-[1] flex items-center gap-2">
          {onBack && (
            <button
              onClick={onBack}
              className="p-1.5 -ml-1.5 rounded-lg text-brown-light/80 hover:text-brown active:scale-95 transition"
              title="返回"
            >
              <ChevronLeft size={20} />
            </button>
          )}
          <button
            onClick={() => setLeftDrawer(true)}
            className="p-1.5 -ml-1.5 rounded-lg text-brown-light/80 hover:text-brown active:scale-95 transition"
            title="选择聊天对象"
          >
            <Menu size={18} />
          </button>
          <button
            onClick={() => { if (inRoom) setRightDrawer(true); else setStatusRid(currentAiId); }}
            className="shrink-0 active:scale-95 transition-transform"
            title={inRoom ? '群聊设置' : '看看此刻的TA'}
          >
            {inRoom
              ? <RoleAvatar name={currentRoom?.name} group={!currentRoom?.avatar} avatar={currentRoom?.avatar} color="#94a683" size={28} />
              : <RoleAvatar name={currentAiName} color={currentRole?.color} avatar={currentRole?.avatar} size={28} />}
          </button>
          <button onClick={() => setLeftDrawer(true)} className="flex items-center gap-2 active:scale-95 transition-transform min-w-0">
            <span className="flex flex-col items-start min-w-0">
              <span className="text-sm font-serif font-normal text-brown tracking-wide">{headerName}</span>
              {!inRoom && nowLine && (
                <span className="text-[9px] text-brown-light/80 leading-none mt-[1px] truncate max-w-[34vw]" title="TA今天最近做的事（点头像看更多）">{nowLine}</span>
              )}
            </span>
            {/* 一三八批·用户0715点名：头部的订阅/API小标签和呼吸点都去掉——通道信息在角色设置里看，顶栏留白 */}
            {inRoom && (
              <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-sage/12 border border-sage/25 text-sage/90 leading-none">{(currentRoom?.memberIds.length ?? 0) + 1}人</span>
            )}
          </button>
        </div>
        <div className="relative z-[1] flex items-center gap-1.5">
          {/* game 是服务端 live worker/session 的临时租约。有才挂裸手柄和一层轻柔光；租约释放后不留灰占位。 */}
          {!inRoom && minecraftMode.activeForRole && (
            <button
              type="button"
              onClick={() => setShowTokenPanel(true)}
              className="flex h-7 w-6 shrink-0 items-center justify-center text-emerald-600/55 drop-shadow-[0_0_4px_rgba(52,211,153,0.16)] transition-[color,filter,transform] active:scale-95 active:text-emerald-600/70 dark:text-emerald-300/55 dark:drop-shadow-[0_0_4px_rgba(110,231,183,0.13)]"
              title="正在游戏陪伴模式 · 点开额度详情"
              aria-label="正在游戏陪伴模式，点开额度详情"
            >
              <Gamepad2 size={17} strokeWidth={1.9} />
            </button>
          )}
          {!inRoom && !minecraftMode.activeForRole && stardewMode.activeForRole && (
            <button
              type="button"
              onClick={() => setShowTokenPanel(true)}
              className="flex h-7 w-6 shrink-0 items-center justify-center text-emerald-600/55 drop-shadow-[0_0_4px_rgba(52,211,153,0.16)] transition-[color,filter,transform] active:scale-95 active:text-emerald-600/70 dark:text-emerald-300/55 dark:drop-shadow-[0_0_4px_rgba(110,231,183,0.13)]"
              title="正在星露谷陪伴模式 · 点开额度详情"
              aria-label="正在星露谷陪伴模式，点开额度详情"
            >
              <Sprout size={17} strokeWidth={1.9} />
            </button>
          )}
          {/* 收起态保留用户原本依赖的“1%≈几条”：它是单位成本；点开后另显示“这个窗口还能说多少条”
              这一总容量。两者不能互相替代，也不能把单位成本藏进官方实账。 */}
          {(inRoom ? roomQuotaRoles.length > 0 : ((todayTok > 0 && currentAiId !== 'companion') || !!quota.text || gameModeActive)) && (
            <button
              onClick={() => setShowTokenPanel(!showTokenPanel)}
              className="chat-quota-pill shrink-0 min-w-max px-1.5 py-[3px] flex flex-col items-end leading-none transition-colors"
              title={inRoom
                ? '点击查看各角色剩余额度与今日消耗'
                : [quota.reset, !quota.compactEfficiency ? quota.tip : '', `本机累计 ${formatTokens(usedTotal)} tokens`, '点击看明细'].filter(Boolean).join(' · ')}
            >
              <span className={`inline-flex items-center gap-[3px] text-[8px] tracking-[0.02em] whitespace-nowrap ${quota.warn ? 'text-rose-warm/90 font-medium' : quota.kind === 'api' ? 'text-mint/80' : 'text-brown-light/80'}`}>
                {inRoom ? (roomQuotaCompact || '成员额度') : quota.text}
                {!inRoom && quota.busy ? <QuotaBusyDot /> : null}
              </span>
              {!inRoom && (quota.claudeAudit || measurementPendingDisplay(quota.measurement)) && (quota.compactEfficiency || quota.reset) ? (
                <span className="text-[8px] text-brown-light/80 whitespace-nowrap mt-[1px]">
                  {[quota.compactEfficiency, quota.reset].filter(Boolean).join(' · ')}
                </span>
              ) : null}
              {!inRoom && quota.gptQuota && (quota.compactEfficiency || quota.reset || quota.sub) ? (
                <span className="text-[8px] text-brown-light/80 whitespace-nowrap mt-[1px]">
                  {[quota.compactEfficiency || quota.sub, quota.reset].filter(Boolean).join(' · ')}
                </span>
              ) : null}
              {(!inRoom && !quota.claudeAudit && !quota.gptQuota && quota.text) && (quota.sub || (todayTok > 0 && currentAiId !== 'companion')) ? (
                <span className="text-[8px] text-brown-light/80 whitespace-nowrap mt-[1px]">
                  {[quota.sub?.replace(/[（）()]/g, ''), todayTok > 0 && currentAiId !== 'companion' ? `今日${formatTokens(todayTok)}` : ''].filter(Boolean).join(' · ')}
                </span>
              ) : null}
              {!inRoom && !quota.claudeAudit && !quota.gptQuota && quota.reset && <span className="text-[8px] text-brown-light/35 whitespace-nowrap mt-[1px]">{quota.reset}</span>}
            </button>
          )}
          {!inRoom && (
            <button
              type="button"
              onClick={() => {
                unlockCallPlayer(); ensureCallAudioContext();
                setQuoteMsg(null); setQuoteText('');
                setVoiceCallAiId(currentAiId);
              }}
              disabled={(!inRoom && manualWindowTask.phase === 'running' && manualWindowTask.roleId === currentAiId) || rotationPending || !currentAiId || currentRole?.ttsMode === 'off'}
              className="p-1.5 rounded-lg text-brown-light/80 hover:text-brown active:scale-95 transition disabled:opacity-35"
              title={currentRole?.ttsMode === 'off' ? '这个角色的语音已关闭（角色→编辑→角色声音 可改）' : '实时语音通话'}
              aria-label="语音通话"
            >
              <Phone size={16} />
            </button>
          )}
          {!inRoom && (
            <button
              onClick={toggleThinking}
              className={`p-1.5 rounded-lg active:scale-95 transition ${showThinking ? 'text-lavender' : 'text-brown-light/80 hover:text-brown'}`}
              title={showThinking ? 'thinking：开（点一下关闭）' : 'thinking：关（点一下开启）'}
            >
              <Brain size={16} />
            </button>
          )}
          <button
            onClick={() => setSearchOpen(true)}
            className="p-1.5 rounded-lg text-brown-light/80 hover:text-brown active:scale-95 transition"
            title="搜聊天记录"
          >
            <Search size={16} />
          </button>
          <button
            onClick={() => setRightDrawer(true)}
            className="p-1.5 -mr-1 rounded-lg text-brown-light/45 hover:text-brown active:scale-95 transition"
            title={inRoom ? '群聊设置' : '角色设置'}
          >
            <SlidersHorizontal size={16} />
          </button>
        </div>
      </div>

      {/* 聊天记录关键词搜索（微信/QQ式）：直查本机 IndexedDB 全量历史 */}
      <ChatOverlayPortal>
        <ChatSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} aiId={currentAiId} roomId={currentRoomId || null}
          onLongPress={(m, excerpt) => { if (selectMode) return; setSearchOpen(false); setMenuSource('search'); setMenuExcerpt(quoteExcerpt(excerpt || m.content || '')); setMenuMsg(m); }} />
      </ChatOverlayPortal>

      {/* 六〇一〇批：抽屉和 composer/悬浮底栏一样 portal 到 body，但抽屉层级更高。
          这样聊天页、输入框和底栏都仍在原位，只是自然留在遮罩后面，不再消失或压到侧栏前面。 */}
      {typeof document !== 'undefined' && createPortal((
      <>
      {/* 左抽屉：选择和谁聊天（角色/会话列表，QQ 风格） */}
      <div className={`chat-drawer-layer fixed inset-0 ${leftDrawer ? 'is-open' : 'pointer-events-none'}`}>
        <div className={`absolute inset-0 bg-black/30 transition-opacity duration-200 ${leftDrawer ? 'opacity-100' : 'opacity-0'}`} onClick={() => setLeftDrawer(false)} />
        <div className={`chat-drawer-panel chat-drawer-left absolute inset-y-0 left-0 w-72 max-w-[80%] chat-drawer-surface shadow-2xl flex flex-col transition-transform duration-200 ${leftDrawer ? 'translate-x-0' : '-translate-x-full'}`}>
          <div className="px-4 py-3.5 flex items-center justify-between border-b border-accent/10">
            <span className="text-sm font-serif text-brown tracking-wide">全部聊天</span>
            {!minimalChatMode && <button onClick={() => { setLeftDrawer(false); setPage('roles'); }} className="flex items-center gap-1 text-[12px] text-accent/80 active:scale-95 transition">
              <Plus size={14} /> 角色
            </button>}
          </div>
          {minimalChatMode && (
            <button
              onClick={() => { setMinimalChatMode(false); setLeftDrawer(false); }}
              className="mx-4 mt-3 py-2 rounded-xl border border-accent/15 text-[10px] text-brown-light/55 active:scale-[0.98] transition"
            >
              退出聊天极简模式
            </button>
          )}
          <div className="flex-1 overflow-y-auto">
            {/* 置顶：角色+群混排，按最新消息时间排 */}
            {pinnedMixed.length > 0 && (
              <>
                <div className="px-4 pt-2 pb-1"><span className="text-[10px] text-accent/60 tracking-wider inline-flex items-center gap-1"><Pin size={10} strokeWidth={1.8} /> 置顶</span></div>
                {pinnedMixed.map((it) => it.kind === 'role' ? roleRow(it.data) : roomRow(it.data))}
              </>
            )}

            {/* 角色（未置顶） */}
            {unpinnedRoles.length > 0 && (
              <>
                <div className="px-4 pt-3 pb-1"><span className="text-[10px] text-brown-light/35 tracking-wider">角色</span></div>
                {unpinnedRoles.map(roleRow)}
              </>
            )}

            {/* 群聊（未置顶） */}
            <div className="px-4 pt-3 pb-1 flex items-center justify-between">
              <span className="text-[10px] text-brown-light/35 tracking-wider">群聊</span>
              {!minimalChatMode && <button onClick={() => { setLeftDrawer(false); setPage('group-rooms'); }} className="text-[11px] text-accent/80 active:scale-95 transition">＋ 新建</button>}
            </div>
            {unpinnedRooms.map(roomRow)}
            {rooms.length === 0 && (
              <div className="px-4 py-2 text-[10px] text-brown-light/35 leading-relaxed">还没有群聊。点上面「＋新建」拉几个角色进来，发一条大家都回。</div>
            )}
          </div>
        </div>
      </div>

      {/* 右抽屉：对当前角色的个性化设置 */}
      <div className={`chat-drawer-layer fixed inset-0 ${rightDrawer ? 'is-open' : 'pointer-events-none'}`}>
        <div className={`absolute inset-0 bg-black/30 transition-opacity duration-200 ${rightDrawer ? 'opacity-100' : 'opacity-0'}`} onClick={() => setRightDrawer(false)} />
        <div className={`chat-drawer-panel chat-drawer-right absolute inset-y-0 right-0 w-72 max-w-[82%] chat-drawer-surface shadow-2xl flex flex-col transition-transform duration-200 ${rightDrawer ? 'translate-x-0' : 'translate-x-full'}`}>
          <div className="px-4 py-3.5 flex items-center gap-3 border-b border-accent/10">
            {inRoom && currentRoom ? (
              <>
                <button onClick={() => roomAvatarRef.current?.click()} className="relative shrink-0 active:scale-95 transition-transform" title="换群头像">
                  <RoleAvatar name={currentRoom.name} group={!currentRoom.avatar} avatar={currentRoom.avatar} size={48} />
                  <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-accent text-white flex items-center justify-center shadow"><Camera size={11} /></span>
                </button>
                <input ref={roomAvatarRef} type="file" accept="image/*" onChange={onPickRoomAvatar} className="hidden" />
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] text-brown truncate">{currentRoom.name}</div>
                  <div className="text-[10.5px] text-brown-light/50 truncate">{currentRoom.memberIds.length + 1} 个成员</div>
                </div>
              </>
            ) : (
              <>
                <button onClick={() => avatarFileRef.current?.click()} className="relative shrink-0 active:scale-95 transition-transform" title="换头像">
                  <RoleAvatar name={currentAiName} color={currentRole?.color} avatar={currentRole?.avatar} size={48} />
                  <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-accent text-white flex items-center justify-center shadow"><Camera size={11} /></span>
                </button>
                <input ref={avatarFileRef} type="file" accept="image/*" onChange={onPickRoleAvatar} className="hidden" />
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] text-brown truncate">{currentAiName}</div>
                  <div className="text-[10.5px] text-brown-light/50 truncate">{currentRole ? roleTransportLabel(currentRole) : ''}</div>
                </div>
              </>
            )}
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-3 text-[12px]">
            {inRoom && currentRoom && <RoomDrawer room={currentRoom} onClose={() => setRightDrawer(false)} />}
            {!inRoom && (<>
            {/* 六四一批：右栏按「线路与模型/人格与身份/记忆/预设与世界书/表达/外观/聊天管理」分组，
                每组一个小标题——治"一堆卡看不出哪块是哪块"；卡片本身的功能与文案全部保留。 */}
            <DrawerSection title="线路与模型" />
            {/* Claude/GPT 一键切换只放右侧栏；输入区不再占一颗按钮。每个角色独立记住两边线路。 */}
            <div className="page-card p-3 space-y-2.5 w-full" style={{ borderRadius: '0.9rem' }}>
              <div className="text-[10px] text-brown-light/40 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1"><ArrowLeftRight size={11} />当前线路、模型与推理强度</span>
                <button onClick={() => goEditRole(currentRole?.id)} className="text-accent active:scale-95 transition">详细设置 →</button>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-accent/12 text-accent shrink-0">{roleChannelTag(currentRole)}</span>
                <span className="text-[12px] text-brown truncate">{currentRole ? roleTransportLabel(currentRole) : ''}</span>
              </div>
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-cream-dark/15 dark:bg-white/[0.04] p-1" aria-label="切换当前角色的订阅通道">
                {(['claude', 'gpt'] as const).map((target) => {
                  const active = currentChannelFamily === target;
                  const label = target === 'claude' ? 'Claude' : 'GPT';
                  return (
                    <button
                      key={target}
                      onClick={() => switchCurrentRoleChannel(target)}
                      aria-pressed={active}
                      className={`rounded-lg px-2 py-2 text-[11px] transition active:scale-[0.97] ${active ? 'bg-accent/15 text-accent shadow-sm' : 'text-brown-light/55 hover:text-brown'}`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              {/* 七八〇批：说明收进可折叠（用户："解释说明都要可折叠，别铺在界面上"），文案一字未改 */}
              <Expl text={currentChannelFamily === 'gpt'
                ? '点输入框旁的“模型 · 强度”胶囊，可在同一个选择框里一起修改；统一记忆和另一边线路都保留。'
                : '只切当前角色；聊天、统一记忆和另一边的线路都保留。'} />
            </div>

            <DrawerSection title="人格与身份" />
            {currentRole?.persona && (
              <button
                onClick={() => goEditRole(currentRole?.id)}
                className="page-card p-3 space-y-1 w-full text-left active:scale-[0.99] transition"
                style={{ borderRadius: '0.9rem' }}
              >
                <div className="text-[10px] text-brown-light/40 flex items-center justify-between">人格设定 <span>编辑 →</span></div>
                <div className="text-[12px] text-brown/90 leading-relaxed whitespace-pre-wrap line-clamp-3">{currentRole.persona}</div>
              </button>
            )}
            {/* 身份世界书属于当前聊天角色，放右栏就地编辑；默认精简注入。 */}
            {currentRole && <IdentityWorldbookCard roleId={currentRole.id} />}

            <DrawerSection title="记忆" />
            {currentRole && recentHistoryPolicy && (
              <div className="page-card p-3 space-y-2" style={{ borderRadius: '0.9rem' }}>
                <div className="flex items-center justify-between">
                  <div className="text-[10px] text-brown-light/40">近期聊天原文（不是长期记忆条数）</div>
                  <span className="text-[11px] text-accent font-medium">
                    {recentHistoryPolicy.effectiveCount} 条
                    {currentChannelFamily === 'claude' ? ' · 系统固定' : (currentChannelFamily === 'gpt' && !recentHistoryPolicy.customized ? ' · 线路默认' : '')}
                  </span>
                </div>
                {recentHistoryPolicy.configurable ? (
                  <input
                    type="range" min={10} max={200} step={currentChannelFamily === 'gpt' ? 1 : 5}
                    value={recentHistoryPolicy.effectiveCount}
                    onChange={(e) => updateRole(currentRole.id, { memoryContextCount: Number(e.target.value) })}
                    aria-label={recentHistoryPolicy.scope === 'rebuild' ? '新会话回带的近期聊天原文条数' : '每次请求携带的近期聊天原文条数'}
                    className="w-full accent-accent"
                  />
                ) : (
                  <div className="text-[10px] text-brown-light/45">Claude 线路自动管理，无需手动调整。</div>
                )}
                <Expl text={recentHistoryExpl} />
              </div>
            )}

            <DrawerSection title="预设与世界书" />
            {currentRole && <RoleTavernCard role={currentRole} onNavigate={() => setRightDrawer(false)} />}

            <DrawerSection title="游戏助手" />
            {currentRole && <GameAssistantCard role={currentRole} />}

            <DrawerSection title="表达" />
            {/* thinking 只接提供方真正返回的可见事件；心声是角色主动给你看的表达层——两者彻底独立。
                六四一批：说明文字独立成行（不再塞进标签同一行），开关统一走全站 ToggleSwitch。
                七八〇批：说明收进 Expl 可折叠（用户总指令），文案一字未改。 */}
            <div className="page-card p-3 divide-y divide-cream-dark/12 dark:divide-accent/10" style={{ borderRadius: '0.9rem' }}>
              <div className="flex items-start gap-2.5 pb-2.5">
                <div className="flex-1 min-w-0">
                  <div className="text-[12.5px] text-brown">thinking</div>
                  <Expl className="mt-0.5" text="只显示 GPT / Claude 通道真实返回的可见 thinking 事件；与下面的心声无关，也不伪造未开放的隐藏思维" />
                </div>
                <ToggleSwitch
                  checked={showClaudeThinking}
                  onCheckedChange={() => useAppStore.getState().setShowClaudeThinking(!showClaudeThinking)}
                  label={showClaudeThinking ? '关闭 thinking 显示' : '开启 thinking 显示'}
                  className="mt-0.5 shrink-0"
                />
              </div>
              <div className="flex items-start gap-2.5 py-2.5">
                <div className="flex-1 min-w-0">
                  <div className="text-[12.5px] text-brown">心声</div>
                  <Expl className="mt-0.5" text="开启后，TA每次正常回复都会在独立小卡里留下没放进正文、但愿意让你看见的话；不是推理链，默认关闭" />
                </div>
                <ToggleSwitch
                  checked={innerVoiceEnabled}
                  onCheckedChange={() => currentRole && updateRole(currentRole.id, { innerVoiceEnabled: !innerVoiceEnabled })}
                  label={innerVoiceEnabled ? '关闭心声' : '开启心声'}
                  className="mt-0.5 shrink-0"
                />
              </div>
              <div className="pt-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 text-[12.5px] text-brown">群聊里顺手私聊</div>
                  <ToggleSwitch
                    checked={privateAside.enabled}
                    onCheckedChange={() => currentRole && updateRole(currentRole.id, { privateAsideOff: privateAside.enabled })}
                    label={privateAside.enabled ? '关闭群聊顺手私聊' : '开启群聊顺手私聊'}
                    className="shrink-0"
                  />
                </div>
                  {privateAside.enabled && currentRole && (
                    <div className="mt-2 rounded-lg bg-cream-dark/10 dark:bg-accent/5 px-2.5 py-2">
                    <div className="flex items-center justify-between gap-3 text-[11.5px] text-brown-light">
                      <span>每天最多</span>
                      <div className="flex shrink-0 items-center gap-2">
                      <button type="button" aria-label="少一条" disabled={privateAside.perDay <= 1}
                        onClick={() => updateRole(currentRole.id, { privateAsidePerDay: clampPrivateAsidePerDay(privateAside.perDay - 1) })}
                        className="w-7 h-7 rounded-full bg-cream-dark/20 dark:bg-accent/15 text-brown leading-none disabled:opacity-35 active:scale-95 transition">−</button>
                      <span className="min-w-[1.1em] text-center text-[12.5px] font-semibold text-brown">{privateAside.perDay}</span>
                      <button type="button" aria-label="多一条" disabled={privateAside.perDay >= PRIVATE_ASIDE_MAX_PER_DAY}
                        onClick={() => updateRole(currentRole.id, { privateAsidePerDay: clampPrivateAsidePerDay(privateAside.perDay + 1) })}
                        className="w-7 h-7 rounded-full bg-cream-dark/20 dark:bg-accent/15 text-brown leading-none disabled:opacity-35 active:scale-95 transition">+</button>
                      <span>条</span>
                      </div>
                    </div>
                    <div className="mt-1 text-[11px] text-accent">今天还剩 {privateAsideLeftToday} 条</div>
                    </div>
                  )}
                  <Expl className="mt-0.5" text="群聊时，TA若有只想对你说的话，会在同一次回复里顺手写好，悄悄放进你们的私聊：群里其他人看不到，也不多花一次模型调用。每轮群聊每人最多 1 条；你正在和TA私聊时，会等那句回完再放。关着或名额满时没送出的那句，群里只给你留一行小注，点开可看。默认开启" />
              </div>
            </div>

            <DrawerSection title="外观" />
            {currentRole && <RoleThemeCard role={currentRole} />}
            {/* 专属聊天背景：缩小成一行 */}
            {currentRole && (
              <div className="page-card px-3 py-2 flex items-center gap-2" style={{ borderRadius: '0.9rem' }}>
                <button onClick={() => bgFileRef.current?.click()} className="w-8 h-8 rounded-md overflow-hidden bg-cream-dark/15 dark:bg-[#1c1a17] flex items-center justify-center shrink-0 active:scale-95 transition">
                  {currentRole.chatBackground
                    ? <img src={currentRole.chatBackground} alt="" className="w-full h-full object-cover" />
                    : <ImageIcon size={13} className="text-brown-light/35" />}
                </button>
                <span className="flex-1 text-[10px] text-brown-light/45 truncate">{currentRole.chatBackground ? '专属聊天背景已设' : '专属聊天背景（点图上传）'}</span>
                {currentRole.chatBackground && (
                  <button onClick={() => updateRole(currentRole.id, { chatBackground: '' })} className="text-[10px] text-rose-warm/70 shrink-0">清除</button>
                )}
                <input ref={bgFileRef} type="file" accept="image/*" onChange={onPickRoleBg} className="hidden" />
              </div>
            )}

            <DrawerSection title="聊天管理" />
            {(currentChannelFamily === 'claude' || currentChannelFamily === 'gpt') && (<>
              {currentChannelFamily === 'claude' && (
                <button
                  onClick={() => { setNsDistill(false); setNsNote(''); setRightDrawer(false); setShowNewSessionConfirm(true); }}
                  className="w-full px-3 py-2.5 rounded-xl bg-cream-dark/15 dark:bg-[#1c1a17] text-brown flex items-center gap-2 active:scale-[0.98] transition"
                >
                  <RotateCcw size={14} className="text-lavender/70" /> 开新窗口（Claude·省 token）
                </button>
              )}

              {/* GPT 手动新窗走下方「重启」；同窗手动压缩使用当前原生 thread。 */}
            </>)}
            {currentRole && <RotateCard role={currentRole} family={currentChannelFamily} />}

            <div className="flex items-center justify-around pt-1">
              {[
                { key: 'hide', icon: <Eraser size={16} />, label: '清空', danger: false, onClick: () => { if (currentAiId) hideChatDisplay(currentAiId); } },
                { key: 'restart', icon: <RotateCcw size={16} />, label: '重启', danger: true, onClick: () => { setRightDrawer(false); setShowClearConfirm(true); } },
                { key: 'exp', icon: <Upload size={16} />, label: '导出', danger: false, onClick: exportRoleChat },
                { key: 'imp', icon: <Download size={16} />, label: '导入', danger: false, onClick: () => chatFileRef.current?.click() },
              ].map((b) => (
                <button key={b.key} onClick={b.onClick} className="flex flex-col items-center gap-1.5 active:scale-90 transition">
                  <span className={`w-11 h-11 rounded-full flex items-center justify-center ${b.danger ? 'bg-rose-warm/12 text-rose-warm/80' : 'bg-cream-dark/20 dark:bg-[#1c1a17] text-brown-light/55'}`}>{b.icon}</span>
                  <span className="text-[10px] text-brown-light/50">{b.label}</span>
                </button>
              ))}
            </div>
            {/* 导出/导入只针对当前角色的聊天记录；清空=只隐藏界面，重启=清数据并恢复开场白 */}
            <input ref={chatFileRef} type="file" accept="application/json,.json" className="hidden" onChange={importRoleChat} />
            {chatIoMsg && <div className="text-[10px] text-center text-autumn/70 pt-0.5">{chatIoMsg}</div>}
            </>)}
            {/* 每页调色（2026-07-10 用户点名"聊天的藏在右侧栏下面"）：气泡/底栏/输入框等聊天颜色就地改 */}
            <div className="flex justify-end pt-2 border-t border-cream-dark/15 dark:border-accent/8">
              <ColorEditPill page="chat" />
            </div>
          </div>
        </div>
      </div>
      </>
      ), document.body)}

      <ActionSheet
        open={!!roleMenu}
        onClose={() => setRoleMenu(null)}
        actions={(roleMenu ? [
          { label: roleMenu.pinned ? '取消置顶' : '置顶', onClick: () => updateRole(roleMenu.id, { pinned: !roleMenu.pinned }) },
          { label: '游戏陪伴设置', onClick: () => { setGameCompanionTarget({ roleId: roleMenu.id }); } },
          { label: '改名', onClick: () => { setRenameTarget(roleMenu); setRenameText(roleMenu.name); } },
          { label: '重启角色', danger: true, onClick: () => { setDelDetailOpen(false); setWipeTarget(roleMenu); } },
          { label: '克隆聊天', onClick: () => { const nid = addRole(roleMenu.name + ' 副本'); updateRole(nid, { color: roleMenu.color, avatar: roleMenu.avatar, transportMode: roleMenu.transportMode, connectionId: roleMenu.connectionId, model: roleMenu.model, gptReasoningEffort: roleMenu.gptReasoningEffort, claudeReasoningEffort: roleMenu.claudeReasoningEffort, apiThinkingEnabled: roleMenu.apiThinkingEnabled, persona: roleMenu.persona, identityWorldbook: roleMenu.identityWorldbook ? { ...roleMenu.identityWorldbook } : undefined, proactiveClosenessEnabled: roleMenu.proactiveClosenessEnabled, fragileHeartEnabled: roleMenu.fragileHeartEnabled, innerVoiceEnabled: roleMenu.innerVoiceEnabled, roamActivities: roleMenu.roamActivities ? [...roleMenu.roamActivities] : undefined, gardenGamesEnabled: roleMenu.gardenGamesEnabled, memoryContextCount: roleMenu.memoryContextCount, chatBackground: roleMenu.chatBackground, bubbleMode: roleMenu.bubbleMode, ttsProfileId: roleMenu.ttsProfileId, ttsVoice: roleMenu.ttsVoice, ttsSpeed: roleMenu.ttsSpeed, ttsMode: roleMenu.ttsMode, ttsLanguage: roleMenu.ttsLanguage, ttsStyle: roleMenu.ttsStyle, gameCardOpacity: roleMenu.gameCardOpacity, gameCardFontSize: roleMenu.gameCardFontSize, gameCardContentWidth: roleMenu.gameCardContentWidth, gameCardTextColor: roleMenu.gameCardTextColor, gameCardActionColor: roleMenu.gameCardActionColor, gameCardQuoteColor: roleMenu.gameCardQuoteColor, tavernTheme: roleMenu.tavernTheme, themeSchemeOverride: roleMenu.themeSchemeOverride, gameAssistant: roleMenu.gameAssistant, minecraftCompanion: roleMenu.minecraftCompanion ? { ...roleMenu.minecraftCompanion } : undefined, stardewCompanion: roleMenu.stardewCompanion ? { ...roleMenu.stardewCompanion } : undefined, tavernCreatorNotes: roleMenu.tavernCreatorNotes, tavernFirstMessage: roleMenu.tavernFirstMessage, tavernAlternateGreetings: roleMenu.tavernAlternateGreetings ? [...roleMenu.tavernAlternateGreetings] : undefined, subModel: roleMenu.subModel, lastClaudeTransportMode: roleMenu.lastClaudeTransportMode, lastClaudeConnectionId: roleMenu.lastClaudeConnectionId, lastClaudeModel: roleMenu.lastClaudeModel, lastGptTransportMode: roleMenu.lastGptTransportMode, lastGptConnectionId: roleMenu.lastGptConnectionId, lastGptModel: roleMenu.lastGptModel, lastApiConnectionId: roleMenu.lastApiConnectionId, lastApiModel: roleMenu.lastApiModel, presetId: roleMenu.presetId, worldbookIds: roleMenu.worldbookIds, regexIds: roleMenu.regexIds }); } },
          { label: '导出完整角色包', onClick: () => { void exportCompleteRole(roleMenu); } },
          { label: '删除', danger: true, onClick: () => { setDeleteTarget(roleMenu); } },
        ] : []) as SheetAction[]}
      />

      {gameCompanionRole && gameCompanionTarget && (
        <GameCompanionDialog
          role={gameCompanionRole}
          initialGame={gameCompanionTarget.initialGame}
          onClose={() => setGameCompanionTarget(null)}
        />
      )}

      {renameTarget && (
        <ChatOverlayPortal>
        <div className="fixed inset-0 z-[70] flex items-center justify-center pgy-overlay" onClick={() => setRenameTarget(null)}>
          <div className="absolute inset-0" />
          <div className="relative w-full max-w-xs m-5 modal-sheet backdrop-blur-xl rounded-2xl p-4 space-y-3 border modal-line" onClick={(e) => e.stopPropagation()}>
            <OverlayCloseButton onClose={() => setRenameTarget(null)} label="关闭改名弹窗" />
            <div className="text-[13px] text-brown font-medium">改名</div>
            <input value={renameText} onChange={(e) => setRenameText(e.target.value)} autoFocus className="w-full bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[13px] text-brown border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40" />
            <div className="flex gap-2">
              <button onClick={() => setRenameTarget(null)} className="flex-1 py-2 rounded-xl bg-cream-dark/30 text-brown text-[13px]">取消</button>
              <button onClick={() => { if (renameText.trim()) updateRole(renameTarget.id, { name: renameText.trim() }); setRenameTarget(null); }} className="flex-1 py-2 rounded-xl bg-accent text-white text-[13px]">保存</button>
            </div>
          </div>
        </div>
        </ChatOverlayPortal>
      )}
      {deleteTarget && (
        <ChatOverlayPortal>
        <div className="fixed inset-0 z-[70] flex items-center justify-center pgy-overlay" onClick={() => setDeleteTarget(null)}>
          <div className="absolute inset-0" />
          <div className="relative w-full max-w-xs m-5 modal-sheet backdrop-blur-xl rounded-2xl p-5 space-y-3 text-center border modal-line" onClick={(e) => e.stopPropagation()}>
            <OverlayCloseButton onClose={() => setDeleteTarget(null)} label="关闭删除角色确认" />
            <div className="text-[13px] text-brown font-medium">删除角色「{deleteTarget.name}」？</div>
            <div className="text-[11px] text-brown-light/50">聊天记录与设置都会移除，不可恢复</div>
            <div className="flex gap-2">
              <button onClick={() => setDeleteTarget(null)} className="flex-1 py-2 rounded-xl bg-cream-dark/30 text-brown text-[13px]">取消</button>
              <button onClick={() => { deleteRole(deleteTarget.id); setDeleteTarget(null); }} className="flex-1 py-2 rounded-xl bg-rose-warm text-white text-[13px]">删除</button>
            </div>
          </div>
        </div>
        </ChatOverlayPortal>
      )}

      {/* 长按气泡 → 操作菜单(复制/改写/回溯/删除/隐藏/多选/折叠/收藏) */}
      {menuMsg && (
        <ChatOverlayPortal>
        <div className="fixed inset-0 z-[71] flex items-center justify-center pgy-overlay" onClick={() => setMenuMsg(null)}>
          <div className="relative message-action-panel modal-sheet chat-context-sheet message-action-sheet border modal-line shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="grid grid-cols-3 gap-1">
              {[
                // 人设进化(多角色·软策略)：只在角色的回复上出现。赞/踩=把"User喜欢/不喜欢我这样回应"写成一条软偏好记忆，
                // 走正常召回自然影响以后的语气(不是改人设、不下硬指令)——像真人记着你爱听哪种。
                ...(menuMsg.role === 'assistant' ? [
                  { label: '喜欢', icon: ThumbsUp, danger: false, onClick: async () => {
                      const likedMsg = menuMsg;
                      const aid = likedMsg.aiId || 'companion';
                      const nm2 = roles.find((r) => r.id === aid)?.name || '角色';
                      setMenuMsg(null);
                      setMsgToast('正在保存喜欢…');
                      const ok = await memInsert(aid, [{
                        ai_id: aid,
                        content: buildResponseFeedbackContent('like', likedMsg.content || '', likedMsg.thinking, likedMsg.innerVoice),
                        importance: 6,
                        source_id: `pref-like-${likedMsg.id}`,
                        category: 'preference',
                        archived: false,
                      }]).catch(() => false);
                      if (ok) {
                        invalidatePreferenceTail(aid);
                        // 只给本机原件记“这次被喜欢”的证据标签；不是改人设，也不写稳定prompt。
                        void markPersonalityFeedback(likedMsg, 'like');
                      }
                      // 收藏是本机状态，偏好记忆写失败也照样收藏；重点喜欢只补写偏好，不会重复收藏。
                      const app = useAppStore.getState();
                      if (!(app.collectedMsgs || []).some((c) => c.id === likedMsg.id)) {
                        app.toggleCollectMsg({ id: likedMsg.id, aiId: aid, role: likedMsg.role, name: nm2, content: likedMsg.content || '', thinking: cleanThinkingDisplay(likedMsg.thinking || '') || undefined, innerVoice: likedMsg.innerVoice, timestamp: likedMsg.timestamp, collectedAt: Date.now() });
                      }
                      setMsgToast(ok ? `正文、thinking和心声已写进${nm2}的偏好并收藏` : '已收藏，但这次没写进偏好记忆，请再点一次喜欢'); setTimeout(() => setMsgToast(''), 2200);
                    } },
                  { label: '不喜欢', icon: ThumbsDown, danger: false, onClick: async () => {
                      const dislikedMsg = menuMsg;
                      const aid = dislikedMsg.aiId || 'companion';
                      const nm2 = roles.find((r) => r.id === aid)?.name || '角色';
                      setMenuMsg(null);
                      setMsgToast('正在保存不喜欢…');
                      const ok = await memInsert(aid, [{
                        ai_id: aid,
                        content: buildResponseFeedbackContent('dislike', dislikedMsg.content || '', dislikedMsg.thinking, dislikedMsg.innerVoice),
                        importance: 6,
                        source_id: `pref-dislike-${dislikedMsg.id}`,
                        category: 'preference',
                        archived: false,
                      }]).catch(() => false);
                      if (ok) {
                        invalidatePreferenceTail(aid);
                        void markPersonalityFeedback(dislikedMsg, 'dislike');
                      }
                      setMsgToast(ok ? `正文、thinking和心声已写进${nm2}的偏好记忆` : '这次没写进记忆，请再试一次'); setTimeout(() => setMsgToast(''), 2200);
                    } },
                ] : []),
                // B7·一〇一七：跨会话的搜索命中不给「引用」（会塞进当前会话输入框）。
                ...(menuCrossConv ? [] : [{ label: '引用', icon: Quote, onClick: () => { menuLeadsElsewhere.current = true; setQuoteMsg(menuMsg); setQuoteText(quoteExcerpt(menuExcerpt || menuMsg.content || '')); setMenuMsg(null); setMenuExcerpt(''); } }]),
                { label: '复制', icon: Copy, onClick: () => { const t = menuMsg.content || ''; setMenuMsg(null); copyText(t).then((ok) => { setMsgToast(ok ? '已复制' : '复制失败'); setTimeout(() => setMsgToast(''), 1400); }); } },
                { label: '改写', icon: Pencil, onClick: () => { menuLeadsElsewhere.current = true; setEditText(menuMsg.content || ''); setEditMsg(menuMsg); setMenuMsg(null); } },
                // B7·一〇一七：跨会话的搜索命中不给「彻底回溯」（会删掉看不见的那个会话后半段）；单条「彻底消除」有确认弹窗，保留。
                ...(menuCrossConv ? [] : [{ label: '彻底回溯', icon: RotateCcw, danger: true, onClick: () => { menuLeadsElsewhere.current = true; setForgetFeedback(''); setForgetTarget({ message: menuMsg, mode: 'rollback' }); setMenuMsg(null); } }]),
                { label: '彻底消除', icon: Trash2, danger: true, onClick: () => { menuLeadsElsewhere.current = true; setForgetFeedback(''); setForgetTarget({ message: menuMsg, mode: 'single' }); setMenuMsg(null); } },
                { label: hiddenMsgIds.includes(menuMsg.id) ? '取消隐藏' : '隐藏', icon: EyeOff, onClick: () => { toggleHideMsg(menuMsg.id); setMenuMsg(null); } },
                // B7·一〇一七：搜索命中多半不在当前列表里，「多选」会进入看不见选中项的多选态。
                ...(menuSource === 'search' ? [] : [{ label: '多选', icon: ListChecks, onClick: () => { setSelectedIds(new Set([menuMsg.id])); setSelectMode(true); setMenuMsg(null); } }]),
                { label: collapsedMsgIds.includes(menuMsg.id) ? '展开' : '折叠', icon: Minimize2, onClick: () => { toggleCollapseMsg(menuMsg.id); setMenuMsg(null); } },
                { label: collectedMsgs.some((c) => c.id === menuMsg.id) ? '取消收藏' : '收藏', icon: Bookmark, onClick: () => {
                    const target = menuMsg;
                    const wasCollected = collectedMsgs.some((c) => c.id === target.id);
                    const nm = target.role === 'user' ? '我' : (roles.find((r) => r.id === (target.aiId || 'companion'))?.name || '角色');
                    // 先让菜单收起和成功提示完成一帧，再做可能触发大份持久化账本序列化的收藏写入。
                    // 收藏动作本身是本地同步且无失败分支，因此这不是假成功，只是把反馈挪到重活前。
                    setMenuMsg(null); setMsgToast(wasCollected ? '已取消收藏' : '已收藏'); setTimeout(() => setMsgToast(''), 1000);
                    window.setTimeout(() => toggleCollectMsg({ id: target.id, aiId: target.aiId || 'companion', role: target.role, name: nm, content: target.content || '', thinking: cleanThinkingDisplay(target.thinking || '') || undefined, innerVoice: target.innerVoice, timestamp: target.timestamp, collectedAt: Date.now() }), 0);
                  } },
                // 二二〇〇批：把这句话画成一张纪念卡（收藏室/系统分享两条去向）。纯动作小注/纯协议消息没有正文，不开空卡。
                { label: '存成卡片', icon: ImageDown, onClick: () => {
                    const target = menuMsg;
                    setMenuMsg(null);
                    if (!buildMomentCardText(target)) { setMsgToast('这条没有可入卡的内容'); setTimeout(() => setMsgToast(''), 1600); return; }
                    menuLeadsElsewhere.current = true;
                    setCardMsg(target);
                  } },
              ].map((a) => {
                const Icon = a.icon;
                return (
                  <button key={a.label} onClick={a.onClick} className="flex min-h-14 flex-col items-center justify-center gap-1 py-2 rounded-lg hover:bg-accent/8 active:bg-accent/12 transition-colors">
                    <Icon size={16} className={a.danger ? 'text-rose-warm' : 'text-brown/70'} />
                    <span className={`text-[12px] ${a.danger ? 'text-rose-warm' : 'text-brown/80'}`}>{a.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        </ChatOverlayPortal>
      )}

      {/* 二二〇〇批·时刻卡片弹窗（懒加载：点开才拉分包）。二四四〇批：连同上一条可见消息传入，弹窗内可勾成对话卡。
          二五五〇批：多选合卡走 group 入参（2-6条全序列），message 传最后一条当账目锚。 */}
      {(cardMsg || cardGroup) && <ChatOverlayPortal>{(() => {
        const speakerOf = (m: Message) => m.role === 'user'
          ? { name: '我', accent: '#bf8568' }
          : {
              name: roles.find((r) => r.id === (m.aiId || 'companion'))?.name || '角色',
              accent: roles.find((r) => r.id === (m.aiId || 'companion'))?.color || '#bf8568',
            };
        if (cardGroup) {
          const last = cardGroup[cardGroup.length - 1];
          const lastSpeaker = speakerOf(last);
          return (
            <Suspense fallback={null}>
              <MomentCardModal
                message={last}
                name={lastSpeaker.name}
                accent={lastSpeaker.accent}
                group={cardGroup.map((m) => { const s = speakerOf(m); return { message: m, name: s.name, accent: s.accent }; })}
                onClose={() => setCardGroup(null)}
              />
            </Suspense>
          );
        }
        const target = cardMsg!;
        const me = speakerOf(target);
        const idx = visibleMessages.findIndex((m) => m.id === target.id);
        // 用户点名要的是“上一句我说的话”，不是紧挨着的任意系统/角色气泡。
        let prevMsg: Message | null = null;
        if (target.role === 'assistant' && idx > 0) {
          for (let cursor = idx - 1; cursor >= 0; cursor -= 1) {
            const candidate = visibleMessages[cursor];
            if (candidate.role === 'user' && buildMomentCardText(candidate)) { prevMsg = candidate; break; }
          }
        }
        const prevSpeaker = prevMsg ? speakerOf(prevMsg) : null;
        return (
          <Suspense fallback={null}>
            <MomentCardModal
              message={target}
              name={me.name}
              accent={me.accent}
              prev={prevMsg && prevSpeaker ? { message: prevMsg, name: prevSpeaker.name, accent: prevSpeaker.accent } : null}
              onClose={() => setCardMsg(null)}
            />
          </Suspense>
        );
      })()}</ChatOverlayPortal>}

      {/* 改写弹窗 */}
      {editMsg && (
        <ChatOverlayPortal>
        <div className="fixed inset-0 z-[72] flex items-center justify-center pgy-overlay" onClick={() => setEditMsg(null)}>
          <div className="absolute inset-0" />
          <div role="dialog" aria-modal="true" aria-labelledby="message-edit-title" className="relative message-action-panel modal-sheet chat-context-sheet message-action-sheet space-y-3 border modal-line" onClick={(e) => e.stopPropagation()}>
            <OverlayCloseButton onClose={() => setEditMsg(null)} label="关闭改写弹窗" />
            <div id="message-edit-title" className="pr-8 text-[13px] text-brown font-medium">改写这条消息</div>
            <textarea value={editText} onChange={(e) => setEditText(e.target.value)} rows={5} className="w-full bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[13px] text-brown border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40 resize-none leading-relaxed" />
            <div className="text-[12px] text-brown-light/60 leading-relaxed">只改本地显示的这条内容，不重新生成、不影响已存的记忆。</div>
            <div className="flex gap-2">
              <button onClick={() => setEditMsg(null)} className="flex-1 py-2 rounded-xl bg-cream-dark/30 text-brown text-[13px]">取消</button>
              <button onClick={async () => { const target = editMsg; setEditMsg(null); const ok = target ? await editMessage(target.id, editText) : false; setMsgToast(ok ? '已改写' : '没有找到这条消息，未改写'); setTimeout(() => setMsgToast(''), 1400); }} className="flex-1 py-2 rounded-xl bg-accent text-white text-[13px]">保存</button>
            </div>
          </div>
        </div>
        </ChatOverlayPortal>
      )}

      {/* 多选批量操作条 */}
      {selectMode && (
        <div className="absolute top-0 left-0 right-0 z-[66] flex items-center gap-2 px-4 py-2.5 modal-sheet backdrop-blur-xl border-b modal-line">
          <span className="text-[12px] text-brown">已选 {selectedIds.size} 条</span>
          <div className="flex-1" />
          <button onClick={() => {
            selectedIds.forEach((id) => {
              const m = messages.find((x) => x.id === id);
              if (m && !collectedMsgs.some((c) => c.id === id)) {
                const nm = m.role === 'user' ? '我' : (roles.find((r) => r.id === (m.aiId || 'companion'))?.name || '角色');
                toggleCollectMsg({ id: m.id, aiId: m.aiId || 'companion', role: m.role, name: nm, content: m.content || '', thinking: cleanThinkingDisplay(m.thinking || '') || undefined, innerVoice: m.innerVoice, timestamp: m.timestamp, collectedAt: Date.now() });
              }
            });
            const n = selectedIds.size; setSelectMode(false); setSelectedIds(new Set()); setMsgToast(`已收藏 ${n} 条`); setTimeout(() => setMsgToast(''), 1400);
          }} className="px-3 py-1.5 rounded-lg bg-accent/12 text-accent text-[12px]">收藏</button>
          {/* 二五五〇批·多选合卡：选2-6条画成一张分段纪念卡（时间序=可见列表序，与勾选先后无关） */}
          {selectedIds.size >= 2 && selectedIds.size <= 6 && (
            <button onClick={() => {
              const ordered = visibleMessages.filter((m) => selectedIds.has(m.id));
              const usable = ordered.filter((m) => buildMomentCardText(m)).length;
              if (usable < 2) { setMsgToast('选中的话里可入卡的不足两句'); setTimeout(() => setMsgToast(''), 1600); return; }
              setCardGroup(ordered);
              setSelectMode(false); setSelectedIds(new Set());
            }} className="px-3 py-1.5 rounded-lg bg-accent/12 text-accent text-[12px]">存成卡片</button>
          )}
          <button onClick={async () => {
            const ids = [...selectedIds];
            setSelectMode(false); setSelectedIds(new Set());
            let done = 0;
            for (const id of ids) {
              const result = await deleteMessage(id);
              if (result.ok) done += 1;
              else { setMsgToast(`已消除 ${done} 条；${result.msg}`); setTimeout(() => setMsgToast(''), 2600); return; }
            }
            setMsgToast(`已逐条彻底消除 ${done} 条`); setTimeout(() => setMsgToast(''), 1800);
          }} className="px-3 py-1.5 rounded-lg bg-rose-warm/15 text-rose-warm text-[12px]">彻底消除</button>
          <button onClick={() => { setSelectMode(false); setSelectedIds(new Set()); }} className="px-3 py-1.5 rounded-lg bg-cream-dark/30 text-brown text-[12px]">取消</button>
        </div>
      )}

      {forgetTarget && (
        <ChatOverlayPortal>
        <div className="fixed inset-0 z-[70] flex items-center justify-center pgy-overlay" onClick={() => { if (!forgetBusy) setForgetTarget(null); }}>
          <div className="absolute inset-0" />
          <div role="dialog" aria-modal="true" aria-labelledby="message-forget-title" aria-describedby="message-forget-description" className="relative message-action-panel modal-sheet chat-context-sheet message-action-sheet space-y-3 border modal-line" onClick={(e) => e.stopPropagation()}>
            <OverlayCloseButton onClose={() => { if (!forgetBusy) setForgetTarget(null); }} label="关闭消除消息确认" />
            <div id="message-forget-title" className="pr-8 text-[13px] text-brown font-medium">{forgetTarget.mode === 'rollback' ? '彻底回溯到这条之前？' : '彻底消除这条消息？'}</div>
            <div className="text-[12px] text-brown-light/60 line-clamp-2 break-words">{typeof forgetTarget.message.content === 'string' ? forgetTarget.message.content.slice(0, 60) : ''}</div>
            <div id="message-forget-description" className="text-[12px] text-brown-light/65 leading-relaxed">
              {forgetTarget.mode === 'rollback'
                ? '会删除同一会话中这条及之后的全部消息，并清服务器备份、统一记忆派生物和旧 GPT/Claude 会话续接。'
                : '会删除这条在前端、服务器备份、统一记忆派生物和恢复包中的副本，并弃用旧 GPT/Claude 会话。之后的消息仍保留；若坏内容已影响后续对话，推荐用“彻底回溯”。'}
            </div>
            <div className="text-[11px] text-brown-light/55 leading-relaxed">不可恢复。提供方或托管方自身的审计留存受其政策约束，但Fall不会再读取、续接或发送已删内容。</div>
            {forgetFeedback && <div role="status" aria-live="polite" className="rounded-xl border border-rose-warm/25 bg-rose-warm/10 p-3 text-[12px] text-brown leading-relaxed">{forgetFeedback}</div>}
            <div className="flex gap-2">
              <button disabled={forgetBusy} onClick={() => setForgetTarget(null)} className="flex-1 py-2 rounded-xl bg-cream-dark/30 text-brown text-[13px] disabled:opacity-50">取消</button>
              <button disabled={forgetBusy} onClick={async () => {
                const target = forgetTarget;
                setForgetFeedback('');
                setForgetBusy(true);
                const result = target.mode === 'rollback' ? await rollbackTo(target.message.id) : await deleteMessage(target.message.id);
                setForgetBusy(false);
                if (result.ok) {
                  setForgetTarget(null);
                  setMsgToast(result.msg); setTimeout(() => setMsgToast(''), 2000);
                } else setForgetFeedback(result.msg);
              }} className="flex-1 py-2 rounded-xl bg-rose-warm text-white text-[13px] disabled:opacity-60">{forgetBusy ? '正在彻底消除…' : (forgetTarget.mode === 'rollback' ? '确认回溯' : '确认消除')}</button>
            </div>
          </div>
        </div>
        </ChatOverlayPortal>
      )}

      <ActionSheet
        open={!!roomMenu}
        onClose={() => setRoomMenu(null)}
        actions={(roomMenu ? [
          { label: roomMenu.pinned ? '取消置顶' : '置顶', onClick: () => updateRoom(roomMenu.id, { pinned: !roomMenu.pinned }) },
          { label: '改名', onClick: () => { setRoomRename(roomMenu); setRoomRenameText(roomMenu.name); } },
          { label: '清空', onClick: () => hideChatDisplay(roomMenu.id) },
          { label: '导出', onClick: () => { setLeftDrawer(false); setPage('backup'); } },
          { label: '删除群聊', danger: true, onClick: () => setRoomDelete(roomMenu) },
        ] : []) as SheetAction[]}
      />
      {roomRename && (
        <ChatOverlayPortal>
        <div className="fixed inset-0 z-[70] flex items-center justify-center pgy-overlay" onClick={() => setRoomRename(null)}>
          <div className="absolute inset-0" />
          <div className="relative w-full max-w-xs m-5 modal-sheet backdrop-blur-xl rounded-2xl p-4 space-y-3 border modal-line" onClick={(e) => e.stopPropagation()}>
            <OverlayCloseButton onClose={() => setRoomRename(null)} label="关闭群聊改名" />
            <div className="text-[13px] text-brown font-medium">群聊改名</div>
            <input value={roomRenameText} onChange={(e) => setRoomRenameText(e.target.value)} autoFocus className="w-full bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[13px] text-brown border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40" />
            <div className="flex gap-2">
              <button onClick={() => setRoomRename(null)} className="flex-1 py-2 rounded-xl bg-cream-dark/30 text-brown text-[13px]">取消</button>
              <button onClick={() => { if (roomRenameText.trim()) updateRoom(roomRename.id, { name: roomRenameText.trim() }); setRoomRename(null); }} className="flex-1 py-2 rounded-xl bg-accent text-white text-[13px]">保存</button>
            </div>
          </div>
        </div>
        </ChatOverlayPortal>
      )}
      {roomDelete && (
        <ChatOverlayPortal>
        <div className="fixed inset-0 z-[70] flex items-center justify-center pgy-overlay" onClick={() => setRoomDelete(null)}>
          <div className="absolute inset-0" />
          <div className="relative w-full max-w-xs m-5 modal-sheet backdrop-blur-xl rounded-2xl p-5 space-y-3 text-center border modal-line" onClick={(e) => e.stopPropagation()}>
            <OverlayCloseButton onClose={() => setRoomDelete(null)} label="关闭删除群聊确认" />
            <div className="text-[13px] text-brown font-medium">删除群聊「{roomDelete.name}」？</div>
            <div className="text-[11px] text-brown-light/50">群聊及其聊天记录会移除（角色本身不删），不可恢复</div>
            <div className="flex gap-2">
              <button onClick={() => setRoomDelete(null)} className="flex-1 py-2 rounded-xl bg-cream-dark/30 text-brown text-[13px]">取消</button>
              <button onClick={async () => { try { await deleteRoom(roomDelete.id); clearRoomChat(roomDelete.id); if (currentRoomId === roomDelete.id) setCurrentRoom(null); setRoomDelete(null); } catch { /* storage banner explains failure; preserve room and chat */ } }} className="flex-1 py-2 rounded-xl bg-rose-warm text-white text-[13px]">删除</button>
            </div>
          </div>
        </div>
        </ChatOverlayPortal>
      )}

      {manualCompactConfirm && manualCompactConfirm.scope === quota.manualCompactConfirmationScope && (
        <ChatOverlayPortal>
          <ManualCompactConfirmDialog roleName={manualCompactConfirm.roleName} resumeOriginal={manualCompactConfirm.resumeOriginal} onCancel={closeManualCompactConfirm}
            onConfirm={() => {
              const confirmed = manualCompactConfirm;
              setManualCompactConfirm(null);
              if (!quota.manualCompactBusy && confirmed.scope === quota.manualCompactConfirmationScope) confirmed.submit();
            }} />
        </ChatOverlayPortal>
      )}

      {/* Token usage panel */}
      {showTokenPanel && ((inRoom && roomQuotaRoles.length > 0) || totalTokens > 0 || (!inRoom && quota.text) || todayTok > 0 || (!inRoom && gameModeActive)) && (
        <div className="absolute inset-0 z-20" onClick={() => setShowTokenPanel(false)}>
        <div
          className="absolute right-2 modal-sheet backdrop-blur-xl rounded-2xl border modal-line p-3 w-[min(23rem,calc(100vw-1rem))] overflow-y-auto shadow-lg text-[11px] space-y-2 animate-fade-in"
          style={{
            top: 'calc(env(safe-area-inset-top, 0px) + 3.5rem)',
            maxHeight: 'min(calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 13rem), 42rem)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="sticky -top-3 z-[2] -mx-3 -mt-3 mb-2 flex items-center justify-between border-b border-accent/10 bg-inherit px-3 py-2.5 backdrop-blur-xl">
            <div>
              <div className="text-[13px] font-medium text-brown">额度详情</div>
              <div className="text-[9px] text-brown-light/40">先看当前结果，需要时再展开账本与说明</div>
              {quota.manualCompactNotice && <div className="text-[9px] text-brown-light/55" role="status">{quota.manualCompactNotice}</div>}
            </div>
            <div className="flex items-center gap-1.5">
              {quota.manualCompact && (
                <button
                  type="button"
                  onClick={() => {
                    if (!quota.manualCompact || !quota.manualCompactConfirmationScope || quota.manualCompactBusy) return;
                    const submit = quota.manualCompact, scope = quota.manualCompactConfirmationScope;
                    setManualCompactConfirm({ scope: quota.manualCompactConfirmationScope,
                      roleName: currentRole?.name || '当前角色', submit: () => submit(scope) });
                  }}
                  disabled={quota.manualCompactBusy}
                  className="rounded-full border border-accent/20 bg-accent/5 px-2 py-1 text-[9px] text-brown-light/70 disabled:opacity-45"
                  title="手动整理当前原窗口，不修改自动阈值、不另开窗口；前台聊天优先"
                >
                  {quota.manualCompactBusy ? '提交中…' : '手动压缩'}
                </button>
              )}
              <button type="button" onClick={() => setShowTokenPanel(false)} className="rounded-full border border-accent/15 px-2.5 py-1 text-[10px] text-brown-light/60">关闭</button>
            </div>
          </div>
          {/* 二五一批：顶栏药丸合并后，额度/今日/累计的完整明细归位到这里（手机上tooltip看不到，这里是唯一正门） */}
          {inRoom && roomQuotaRoles.length > 0 && (
            <div className="space-y-2 pb-2 border-b border-accent/10">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-brown font-medium">各角色剩余额度</div>
                  <div className="text-[9px] text-brown-light/40">只读查询，不发送消息，也不调用模型</div>
                </div>
                <button
                  type="button"
                  onClick={() => roomQuota.refresh()}
                  disabled={roomQuota.refreshing}
                  className="shrink-0 rounded-full border border-accent/20 bg-cream/35 px-2.5 py-1 text-[10px] text-brown disabled:opacity-45"
                >
                  {roomQuota.refreshing ? '查询中…' : '刷新'}
                </button>
              </div>
              <div className="space-y-1.5">
                {(roomQuota.rows.length ? roomQuota.rows : roomQuotaRoles.map((role) => ({
                  roleId: role.id, name: role.name, color: role.color, avatar: role.avatar,
                  channel: '额度线路', remaining: '准备查询…', loading: true,
                  warn: undefined, reset: undefined, note: undefined,
                }))).map((row) => (
                  <div key={row.roleId} className="rounded-xl border border-accent/12 bg-cream/15 p-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <RoleAvatar name={row.name} color={row.color} avatar={row.avatar} size={28} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <span className="truncate text-brown font-medium">{row.name}</span>
                          <span className={`max-w-[65%] break-words text-right ${row.warn ? 'text-rose-warm/90 font-medium' : 'text-brown'}`}>{row.remaining}</span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2 text-[9px] text-brown-light/45">
                          <span className="truncate">{row.channel}{row.loading ? ' · 更新中' : ''}</span>
                          <span className="shrink-0">今日 {formatTokens(dayTotOf(row.roleId))}</span>
                        </div>
                        {row.reset && <div className="mt-0.5 text-[9px] text-brown-light/40 text-right">{row.reset}</div>}
                        {row.note && <div className="mt-1 text-[9px] leading-relaxed text-brown-light/45 break-words">{row.note}</div>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <Expl text="额度跟线路账号绑定；多个角色共用同一订阅或 API 连接时，会显示同一个共享剩余值，不会虚构成每个角色各有一份。" />
            </div>
          )}
          {/* Claude 首屏三项共用一张横向结论卡：不能把三张卡的高度简单叠加。 */}
          {!inRoom && quota.claudeAudit && (() => {
            const freshWindow = !!quota.currentWindowBurden?.pendingFirstTurn;
            const pendingMeasurement = measurementPendingDisplay(quota.measurement);
            const windowCapacity = freshWindow ? null : estimateClaudeRemainingChats(quota.claudeAudit);
            const warm = quota.claudeAudit.liveWarm;
            // 压缩后 pending 期的"整理前/预估/实测"裁决集中在 utils，这里只取结果渲染。
            const burdenCell = windowBurdenCellView(quota.currentWindowBurden);
            return (
              <section className="rounded-2xl border border-accent/22 bg-accent/5 px-2.5 py-2" aria-label="额度结论卡">
                <div className="grid grid-cols-3 divide-x divide-accent/12">
                  <div className="min-w-0 px-1.5 text-center" aria-label="这个窗口还能说多少条" aria-description="正在用当前会话代的自然暖聊收样；证据不足时不拿旧窗口或固定基准编一个剩余条数。" title="按当前5小时窗的自然暖聊实测估算，每次回复后自动更新">
                    <div className="text-[10px] font-medium leading-tight text-brown-light/60">还能聊</div>
                    <div className="mt-1 whitespace-nowrap text-[13px] font-semibold leading-none tabular-nums text-brown">
                      {pendingMeasurement
                        ? pendingMeasurement.label
                        : freshWindow
                        ? '新窗测算中'
                        : windowCapacity
                        ? `约 ${windowCapacity.total} 条`
                        : `测算中${warm?.status === 'collecting' ? ` ${warm.warmTurns}/${warm.requiredTurns}` : ''}`}
                    </div>
                    {pendingMeasurement && <div className="mt-1 text-[9px] leading-tight text-brown-light/60">{pendingMeasurement.detail}</div>}
                  </div>
                  <div className="min-w-0 px-1.5 text-center" title="包袱是上一模型轮的输入足迹，不是各轮累计消耗，只算当前角色当前窗口">
                    <div className="text-[10px] font-medium leading-tight text-brown-light/60">窗口包袱</div>
                    <div className="mt-1 whitespace-nowrap text-[12px] font-semibold leading-none tabular-nums text-brown">{burdenCell.main}</div>
                    {burdenCell.sub && <div className="mt-1 text-[8px] leading-tight text-brown-light/50">{burdenCell.sub}</div>}
                  </div>
                  <div className="min-w-0 px-1.5 text-center">
                    <div className="text-[10px] font-medium leading-tight text-brown-light/60">额度</div>
                    <div className={`mt-1 flex items-center justify-center gap-1 whitespace-nowrap text-[11px] font-semibold leading-none tabular-nums ${quota.warn ? 'text-rose-warm/90' : 'text-brown'}`}>
                      <span>{quota.text || '同步中'}</span>{quota.busy ? <QuotaBusyDot /> : null}
                    </div>
                  </div>
                </div>
                <div className="mt-1.5 border-t border-accent/10 pt-1 text-center text-[9px] leading-tight text-brown-light/45">
                  {quota.reset ? (quota.claudeAudit ? `5小时窗口 · ${quota.reset}` : quota.reset) : '只读实账 · 每次回复后自动更新'}
                </div>
              </section>
            );
          })()}
          {!inRoom && quota.text && !quota.claudeAudit && (
            <div className="space-y-1 pb-1.5 border-b border-accent/10">
              <div className="flex items-center justify-between">
                <span className="text-brown-light/60">额度</span>
                <span className={`inline-flex items-center gap-1 ${quota.warn ? 'text-rose-warm/90 font-medium' : 'text-brown'}`}><span>{quota.text}</span>{quota.busy ? <QuotaBusyDot /> : null}</span>
              </div>
              {quota.sub && !quota.claudeAudit && !quota.gptQuota && <div className="text-[9px] text-brown-light/45 text-right">{quota.sub}</div>}
              {/* 七二〇批：GPT 的 reset 自带窗口名（如"5小时 32分钟后刷新"），"5小时窗口·"前缀只属于Claude */}
              {quota.reset && <div className="text-[9px] text-brown-light/40 text-right">{quota.reset}</div>}
              {quota.tip && !quota.gptQuota && <Expl label="这个数字的来源" text={quota.tip} />}
            </div>
          )}
          {!inRoom && currentRole && (
            <details className="group rounded-xl border border-accent/16 bg-cream/15 p-2">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
                <div className="text-brown font-medium">模式与开新窗口</div>
                <span className="ml-auto flex items-center gap-1">
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] ${currentRole.quotaMode === 'light' || currentRole.quotaMode === 'minimal' ? 'bg-mint/15 text-mint' : 'bg-accent/10 text-brown-light/60'}`}>
                  <span className="inline-flex items-center gap-1">
                    {modeSummary.activeGame === 'minecraft' && <Gamepad2 size={10} className="text-emerald-600 dark:text-emerald-300" aria-label="Minecraft 陪伴" />}
                    {modeSummary.activeGame === 'stardew' && <Sprout size={10} className="text-emerald-600 dark:text-emerald-300" aria-label="星露谷陪伴" />}
                    <span>{modeSummary.label}</span>
                    {gameAssistantModeActive && !gameModeSelected && <span> · 游戏助手</span>}
                  </span>
                </span>
                  <ChevronDown size={12} className="text-brown-light/35 transition-transform group-open:rotate-180" />
                </span>
              </summary>
              <div className="mt-2 space-y-2">
              <div className="text-[10px] text-brown">本角色额度模式、游戏陪伴与游戏助手</div>
              <Expl text="正常（完整新鲜度）、清亮/轻量（延长已送达辅助尾的复用）、极简（少带可选材料：情感手册和两本世界书默认不带，旧记忆和人格辅助按极简档）、游戏陪伴（Minecraft 或星露谷的临时增量租约）和游戏助手（群聊游戏卡的剧情/变量渲染专用）各有侧重点。正常、轻量和游戏陪伴都按角色分别显示与保存；极简也按角色单独保存；五种模式都沿用角色原模型窗口、同一份聊天与记忆；游戏陪伴退出后恢复保存的正常、轻量或极简，游戏助手由游戏卡开关控制。" />
              <div role="group" aria-label="本角色模式" className={`grid ${gameModeSelected ? 'grid-cols-3' : 'grid-cols-4'} gap-1 rounded-xl bg-cream-dark/15 p-1`}>
                {(['normal', 'light', 'minimal'] as const).map((mode) => {
                  const active = activeClaudeRotationProfileName(currentRole) === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={active}
                      onClick={(event) => {
                        if (active) return;
                        quotaModeTriggerRef.current = event.currentTarget;
                        setQuotaModeConfirm({
                          roleId: currentRole.id,
                          roleName: currentRole.name,
                          from: activeClaudeRotationProfileName(currentRole),
                          to: mode,
                        });
                      }}
                      className={`rounded-lg px-2 py-1.5 text-[10px] transition-colors ${active ? 'bg-white/75 dark:bg-white/10 text-brown shadow-sm' : 'text-brown-light/45'}`}
                    >
                      {QUOTA_MODE_NAMES[mode]}模式
                    </button>
                  );
                })}
                {!gameModeSelected && (
                  <button
                    type="button"
                    aria-pressed={gameModeSelected}
                    onClick={() => setGameCompanionTarget({
                      roleId: currentRole.id,
                      initialGame: stardewMode.selectedAiId === currentRole.id ? 'stardew' : 'minecraft',
                    })}
                    className="rounded-lg px-2 py-1.5 text-[10px] transition-colors text-brown-light/45"
                  >
                    游戏陪伴
                  </button>
                )}
              </div>
              {gameModeSelected && (
                <div className="text-[9px] text-brown-light/45">
                  退出游戏后恢复：{QUOTA_MODE_NAMES[activeClaudeRotationProfileName(currentRole)]}模式
                </div>
              )}
              {gameAssistantModeActive && !gameModeSelected && (
                <div className="rounded-lg border border-emerald-500/15 bg-emerald-500/5 px-2 py-1.5 text-[9px] leading-relaxed text-brown-light/60">
                  游戏助手模式已由当前游戏卡开启：卡片脚本、变量和渲染在本机处理，群聊剧情仍使用每个角色自己的原窗口；卡片新增提示只在确有变化时随本轮发送。
                </div>
              )}
              <Expl label="查看四种模式的完整区别" text={
                gameModeSelected
                  ? `game 是 ${stardewMode.selectedAiId === currentRole.id ? '星露谷 KOA' : 'Minecraft'} 心跳和在线会话自动租出的临时模式。它通常最省可控的新增输入和可避免的模型调用：程序可确定的动作在本机完成，后台角色节点只接收新事件增量；主动游戏聊天仍会承担同一角色原窗口已有上下文的固定缓存读租。主动游戏聊天仍落进同一角色主历史，读取同一记忆和显式追忆证据，并只采用 game 自己的自动换血设置。game 同样不限制语言风格、说话方式、篇幅或内容。关闭游戏后自动恢复你保存的${currentRole.quotaMode === 'light' ? '轻量' : '正常'}模式。`
                  : '正常与轻量都保留同一份质量关键近期原文、稳定 system、命中记忆、世界书、状态和换窗交接；轻量另外延长可再生动态尾的重复去重窗口，正常保留较短窗口以优先新鲜度。两档的自动换血设置各自独立，模式切换不会改数值或调用模型。任何模式都不会改变角色的语言风格、说话方式、篇幅、主动性或输出内容。自动记忆只在北京时间 03:00–07:00 检查，错过当晚直接等下一夜。'
              } />
              </div>
            </details>
          )}
          {!quota.claudeAudit && (quota.measurement || quota.measurementNotice) && <ClaudeQuotaMeasurementCard measurement={quota.measurement} measurementNotice={quota.measurementNotice}
            onStart={quota.resetMeasurement} onRetry={quota.retryMeasurement} />}
          {quota.claudeAudit && (() => {
            const audit = quota.claudeAudit;
            const freshWindow = !!quota.currentWindowBurden?.pendingFirstTurn;
            const daily = quota.claudeDaily;
            const windowBook = audit.fiveHourAttribution;
            const captured = new Date(audit.capturedAt).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false });
            const tailSummary = (() => {
              const turns = audit.recentWindowTurns;
              const sum = (f: (t: typeof turns[number]) => number) => turns.reduce((s, t) => s + f(t), 0);
              const light = turns.filter((t) => t.quotaMode === 'light');
              const broken = light.filter((t) => t.rawChars === 0 && (t.memoryChars + t.otherTailChars) > 0).length;
              return { count: turns.length, memory: sum((t) => t.memoryChars), otherTail: sum((t) => t.otherTailChars), lightCount: light.length, broken };
            })();
            return (
              <>
              <details className="group rounded-xl border border-accent/12 bg-cream/10 p-2">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
                  <span className="text-brown font-medium">Claude 官方实账</span>
                  <span className="flex items-center gap-1 text-[9px] text-brown-light/45">5小时剩 {audit.currentRemainPct}% · 展开明细 <ChevronDown size={12} className="transition-transform group-open:rotate-180" /></span>
                </summary>
                <div className="mt-2 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-brown font-medium">Claude 最近额度实账</div>
                    <div className="text-[9px] text-brown-light/40">{captured} 更新 · 只读，不调用模型</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => quota.refresh?.()}
                    disabled={quota.refreshing || quota.busy}
                    className="shrink-0 rounded-full border border-accent/20 bg-cream/35 px-2.5 py-1 text-[10px] text-brown disabled:opacity-45"
                  >
                    {quota.refreshing ? '刷新中…' : quota.busy ? '生成中' : '刷新实账'}
                  </button>
                </div>

                <ClaudeQuotaMeasurementCard audit={audit} measurement={quota.measurement} measurementNotice={quota.measurementNotice} freshWindow={freshWindow}
                  onStart={quota.resetMeasurement} onRetry={quota.retryMeasurement} />

                <details className="group rounded-xl border border-accent/16 bg-cream/12 p-2">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
                    <span className="text-brown font-medium">① 本窗用量去向</span>
                    <span className="flex items-center gap-1 text-[9px] text-brown-light/40">用途 / 今天 / 前10天 <ChevronDown size={12} className="transition-transform group-open:rotate-180" /></span>
                  </summary>
                  <div className="mt-2 space-y-2">
                {windowBook && (
                  <details className="group rounded-xl border border-accent/20 bg-accent/5 p-2">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
                      <span className="text-brown font-medium">本次5小时守恒账</span>
                      <span className="flex items-center gap-1 text-[9px] text-brown-light/45">官方已用 {windowBook.usedPct}% <ChevronDown size={12} className="transition-transform group-open:rotate-180" /></span>
                    </summary>
                    <div className="mt-2 space-y-2">
                    <div className="text-[9px] text-brown-light/50 leading-relaxed">
                      当前桥接可见 {windowBook.totalTurns} 轮 Claude · {windowBook.totalWeighted.toLocaleString()} 加权当量
                      {windowBook.coverage === 'partial' ? ' · 账本可能晚于窗口开始或可见环已截断' : ' · 覆盖本窗口'}
                    </div>
                    {windowBook.purposes.length > 0 ? (
                      <div className="space-y-1">
                        {windowBook.purposes.map((row) => (
                          <div key={row.purpose} className="rounded-lg border border-accent/10 bg-cream/15 px-2 py-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-brown-light/65">{labelForPurpose(row.purpose)}</span>
                              <span className="text-brown font-medium">{row.turns}轮{windowBook.unknownTurns ? ' · 用量未齐' : ` · ${row.sharePct}%`}</span>
                            </div>
                            <div className="mt-0.5 text-[8px] text-brown-light/45">
                              {windowBook.unknownTurns ? `已知用量下限 ${row.weighted.toLocaleString()} 当量；有 ${windowBook.unknownTurns} 轮回执未齐，暂不分摊官方百分比` : `${row.weighted.toLocaleString()}当量 · 若只按可见当量比例分摊，约 ${row.proportionalPct}% 官方额度`}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[9px] text-brown-light/45">当前可见环里没有落在本窗口内的 Claude 模型轮。</div>
                    )}
                    <div className="text-[8px] text-brown-light/40 leading-relaxed">
                      百分比按整个账号整数延迟结算；上面的用途百分比只是同窗可见当量的比例估算，不冒充供应商逐轮账。最后一条消息后跳格，也可能包含此前漫游或其他调用的回补。
                    </div>
                    {windowBook.unknownTurns === 0 && windowBook.roamSharePct >= 25 && (
                      <div data-roam-share-note className="chat-system-notice px-2 py-1.5 text-[9px] leading-relaxed">
                        漫游占本窗可见成本 {windowBook.roamSharePct}%。系统不会擅自暂停漫游、减少 actions 或篡改轮数；需要省额时由你在漫游页主动决定。
                      </div>
                    )}
                    </div>
                  </details>
                )}

                {daily && (() => {
                  const recordingStartedAt = new Date(daily.coverageStartMs).toLocaleString('zh-CN', {
                    timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
                  });
                  const shortDate = (key: string) => key.slice(5).replace('-', '/');
                  const windows = [
                    { key: 'today', label: `今天 · ${shortDate(daily.today.startKey)}`, period: daily.today },
                    { key: 'previous10', label: `前10天（不含今天） · ${shortDate(daily.previous10Days.startKey)}–${shortDate(daily.previous10Days.endKey)}`, period: daily.previous10Days },
                  ];
                  return (
                    <details className="group rounded-xl border border-accent/20 bg-accent/5 p-2">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
                        <span className="text-brown font-medium">按时间和用途</span>
                        <span className="flex items-center gap-1 text-[9px] text-brown-light/40">今天 / 前10天 <ChevronDown size={12} className="transition-transform group-open:rotate-180" /></span>
                      </summary>
                      <div className="mt-2 space-y-2">
                      {windows.map(({ key, label, period }) => {
                        const purposeRows = Object.entries(period.byPurpose)
                          .map(([purpose, usage]) => ({ purpose, label: labelForPurpose(purpose), usage }))
                          .filter(({ usage }) => usage.resume + usage.full > 0)
                          .sort((a, b) => (b.usage.resume + b.usage.full) - (a.usage.resume + a.usage.full));
                        const recordingLabel = key === 'today'
                          ? (period.complete ? '全天已记录' : `从 ${recordingStartedAt} 起`)
                          : (period.complete ? '10天已记录' : `已记录 ${period.usageDays} 天`);
                        return (
                          <div key={key} className="rounded-lg border border-accent/10 bg-cream/10 px-2 py-2 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-brown-light/70 font-medium">{label}</span>
                              <span className="text-brown-light/45">
                                {recordingLabel}
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              {purposeRows.map(({ purpose, label: rowLabel, usage }) => (
                                <div key={purpose} className="rounded-lg border border-accent/10 bg-cream/15 px-2 py-1.5 min-w-0">
                                  <div className="flex items-baseline justify-between gap-1">
                                    <span className="text-brown-light/55">{rowLabel}</span>
                                    <span className="text-brown font-medium">{usage.resume + usage.full}轮</span>
                                  </div>
                                  <div className="mt-0.5 text-[8px] text-brown-light/45 leading-relaxed">
                                    续聊 {usage.resume} · 全量 {usage.full}<br />
                                    输入/输出 {formatTokens(usage.input)}/{formatTokens(usage.output)}<br />
                                    缓存读/新写（token） {formatTokens(usage.cacheRead)}/{formatTokens(usage.cacheCreate)}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                      <div className="text-[9px] text-brown-light/40 leading-relaxed">
                        “1轮”就是一次成功模型回复。次数可以按聊天、漫游分开；官方5小时百分比是整个账号的总数，不能准确拆成“聊天用了几%、漫游用了几%”。
                      </div>
                      </div>
                    </details>
                  );
                })()}
                  </div>
                </details>

                <RecentReplyCompositionReport key={currentAiId} roleId={currentAiId} />

                <details className="group rounded-xl border border-accent/16 bg-cream/12 p-2">
                  <summary aria-label="逐轮明细" className="flex cursor-pointer list-none items-center justify-between [&::-webkit-details-marker]:hidden">
                    <span className="text-brown font-medium">③ 原始逐轮账与规则</span>
                    <span className="flex items-center gap-1 text-[9px] text-brown-light/40">本窗最近 {audit.recentWindowTurns.length} 轮 Claude <ChevronDown size={12} className="transition-transform group-open:rotate-180" /></span>
                  </summary>
                  <div className="mt-2 space-y-1.5">
                  {tailSummary.count > 0 && (
                    <div className="rounded-lg border border-accent/10 bg-cream/15 px-2 py-1.5 text-[9px] text-brown-light/60 leading-relaxed">
                      <span className="font-medium text-brown-light/70">动态尾巴：</span>
                      近 {tailSummary.count} 轮合计 · 相关记忆 {tailSummary.memory.toLocaleString()} 字 · 其他动态尾（表情包/智能家居等）{tailSummary.otherTail.toLocaleString()} 字
                      {tailSummary.lightCount > 0 && (
                        <span className={tailSummary.broken > 0 ? ' font-medium text-rose-warm/90' : ' text-mint/90'}>
                          · 切走补记忆 {tailSummary.broken > 0 ? `${tailSummary.broken} 轮失灵` : `${tailSummary.lightCount} 轮正常`}
                        </span>
                      )}
                    </div>
                  )}
                  {audit.recentWindowTurns.length ? audit.recentWindowTurns.map((turn, index) => {
                    const time = turn.at ? new Date(turn.at).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false }) : '--:--';
                    const display = formatClaudeQuotaTurnEvidence(turn);
                    return (
                      <div key={`${turn.at}-${index}`} className="rounded-lg border border-accent/10 bg-cream/10 px-2 py-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-brown-light/50">#{index + 1} · {time} · {labelForPurpose(turn.purpose)}</span>
                          <span className={turn.kind === 'full' || turn.coldRewrite ? 'text-rose-warm/90 font-medium' : 'text-brown'}>{display.label}</span>
                        </div>
                        <div className="mt-0.5 text-[9px] text-brown-light/45 leading-relaxed">
                          {display.reason} · 模式 {turn.quotaMode === 'light' ? '轻量实跑' : turn.quotaMode === 'normal' ? '正常实跑' : turn.quotaMode === 'minimal' ? '极简实跑' : '旧账未记录'} · {turn.purpose === 'chat' ? `${turn.incrementalLabel} · ` : ''}{turn.kind === 'full' && turn.rotationCause !== 'none' ? '换窗前旧包袱' : '调用前包袱'} {display.bagBefore}{turn.bagBeforeKnown && turn.projectedBagBeforeKnown && turn.projectedBagBefore > turn.bagBefore ? `（本轮预计${turn.projectedBagBefore.toLocaleString()}）` : ''}{turn.usageState === 'unknown' ? <> · 本轮缓存读／<span className="text-[11px] font-semibold text-amber-800 dark:text-amber-200">新写</span>／输出 token 均未知</> : <> · {turn.usageState === 'partial' ? '已知下限：' : ''}本轮缓存读 {display.cacheRead} token · <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-200">本轮新写 {display.cacheCreate} token</span> · 输出 {display.output} token</>} · 间隔 {turn.idle}
                        </div>
                        <div className="mt-0.5 text-[8px] text-brown-light/45 leading-relaxed">
                          {display.dispatchLines.map(line => <div key={line}>{line}</div>)}
                        </div>
                        {(turn.rawChars > 0 || turn.memoryChars > 0 || turn.otherTailChars > 0 || turn.savedChars > 0 || turn.deferredChars > 0 || turn.lightPolicySavedChars > 0 || turn.quotaMode === 'light') && (
                          <div className="mt-0.5 text-[8px] text-brown-light/35 leading-relaxed">
                            {turn.quotaMode === 'light' && display.lightFallbackApplicable && (
                              <span className={turn.rawChars === 0 && (turn.memoryChars + turn.otherTailChars) > 0 ? 'font-medium text-rose-warm/90' : 'text-mint/90'}>
                                {turn.rawChars === 0 && (turn.memoryChars + turn.otherTailChars) > 0 ? '切走补记忆失灵' : '切走补记忆正常'} ·{' '}
                              </span>
                            )}
                            {display.inputSummary}
                            {turn.worldbookChars > 0 ? ` · 世界书 ${turn.worldbookChars.toLocaleString()}` : ''}
                            {turn.personaChars > 0 ? ` · 人格辅助 ${turn.personaChars.toLocaleString()}` : ''}
                            {turn.continuityChars > 0 ? ` · 连续性事实 ${turn.continuityChars.toLocaleString()}` : ''}
                            {turn.stateChars > 0 ? ` · 当前状态 ${turn.stateChars.toLocaleString()}` : ''}
                            {turn.rulesChars > 0 ? ` · 本轮规则 ${turn.rulesChars.toLocaleString()}` : ''}
                            {turn.deferredChars > 0 ? ` · 柔性让位 ${turn.deferredChars.toLocaleString()} 字` : ''}
                            {turn.savedChars > 0 ? ` · 本轮去重省 ${turn.savedChars.toLocaleString()} 字（${turn.originalChars.toLocaleString()}→${turn.sentChars.toLocaleString()}）` : ''}
                            {turn.lightPolicySavedChars > 0 ? ` · 其中轻量净省 ${turn.lightPolicySavedChars.toLocaleString()} 字（前端${turn.frontLightSavedChars.toLocaleString()} / 同窗去重${turn.bridgeLightSavedChars.toLocaleString()}）` : ''}
                          </div>
                        )}
                        <div className="mt-0.5 text-[8px] text-brown-light/35 leading-relaxed">
                          {turn.usageState === 'unknown' ? '用量未知，暂不估算额度' : turn.usageState === 'partial' ? `已知用量下限 ${turn.weighted.toLocaleString()} 当量，暂不估算整轮额度` : `${turn.weighted.toLocaleString()}当量 ≈ 工作标定 ${turn.estimatedPct}%（不是官方实际扣点） · 读租 ${turn.cacheReadKnown ? turn.rentWeighted.toLocaleString() : '未记录'} / 写入 ${turn.cacheCreateKnown ? turn.writeWeighted.toLocaleString() : '未记录'} / 输出 ${turn.outputKnown ? turn.outputWeighted.toLocaleString() : '未记录'}`}
                        </div>
                      </div>
                    );
                  }) : <div className="text-[9px] text-brown-light/45">当前可见账里还没有本5小时窗的Claude模型轮。</div>}
                  <Expl
                    label="查看轻量与官方计费说明"
                    text="GPT↔Claude切换会保留各自会话。轻量能减少可再生重复输入，但不会压缩角色回复、剥掉相关记忆，也无法阻止供应商缓存自然失效；冷写、长回复和明确追忆仍会按真实成本入账。官方百分比是整数且可能延迟，不能把最后一句自动认成整整1%。"
                  />
                  </div>
                </details>
                </div>
              </details>
              </>
            );
          })()}
          {/* 七二〇批：GPT 徽章点开面板结构化（与上方 Claude 面板对齐）；只在有40条自然实账时给估算，绝不编造基准 */}
          {quota.gptQuota && (() => {
            const g = quota.gptQuota;
            const perPct = (value: number) => Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, '');
            return (
              <details className="group rounded-xl border border-accent/12 bg-cream/10 p-2">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
                  <span className="text-brown font-medium">GPT 官方实账</span>
                  <span className="flex items-center gap-1 text-[9px] text-brown-light/45">{g.windows[0] ? `${g.windows[0].label}剩 ${g.windows[0].remainText}` : '额度待查'} · 展开明细 <ChevronDown size={12} className="transition-transform group-open:rotate-180" /></span>
                </summary>
                <div className="mt-2 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-brown font-medium">GPT 官方额度实账</div>
                    <div className="text-[9px] text-brown-light/40">
                      {g.planType ? `套餐 ${g.planType} · ` : ''}只读，不调用模型{g.staleMin ? ` · 保留${g.staleMin}分钟前快照` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => quota.refresh?.()}
                    disabled={quota.refreshing}
                    className="shrink-0 rounded-full border border-accent/20 bg-cream/35 px-2.5 py-1 text-[10px] text-brown disabled:opacity-45"
                  >
                    {quota.refreshing ? '刷新中…' : '刷新实账'}
                  </button>
                </div>

                <section className="rounded-xl border border-accent/18 bg-cream/12 p-2 space-y-2">
                  <div className="flex items-center justify-between gap-2 border-b border-accent/10 pb-1.5">
                    <span className="text-brown font-medium">① 先看结论</span>
                    <span className="text-[9px] text-brown-light/40">周期剩余 · 重置时间 · 还能聊多少</span>
                  </div>
                {g.capacity && g.weekRemainPct != null && (
                  <div className="rounded-xl border border-accent/20 bg-accent/5 p-2 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-brown font-medium">这周还能聊约</span>
                      <span className="text-[13px] text-brown font-semibold">{g.capacity.total} 条</span>
                    </div>
                    <div className="text-[9px] text-brown-light/45 leading-relaxed">
                      周剩 {g.weekRemainPct}% × 实测 {perPct(g.capacity.perPctChats)}条/1%（最近一组40条聊天用掉周额度 {perPct(g.capacity.per40Pct)}%，每满40条自动更新，下一组 {g.audit ? g.audit.progress : 0}/40）。
                      官方按整个账号算总账，漫游和后台也会消耗，这是估算不是承诺。
                    </div>
                  </div>
                )}

                <div className="rounded-xl border border-accent/20 bg-accent/5 p-2 space-y-1">
                  {g.windows.map((w) => (
                    <div key={w.label} className="flex items-center justify-between gap-2">
                      <span className="text-brown-light/60">{w.label}窗口</span>
                      <span className="text-brown">还剩 {w.remainText} · {w.resetText}</span>
                    </div>
                  ))}
                </div>
                </section>

                <details className="group rounded-xl border border-accent/16 bg-cream/12 p-2">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
                    <span className="text-brown font-medium">② 核算依据与完整账本</span>
                    <span className="flex items-center gap-1 text-[9px] text-brown-light/40">40条样本 / 桥接累计 / 说明 <ChevronDown size={12} className="transition-transform group-open:rotate-180" /></span>
                  </summary>
                  <div className="mt-2 space-y-2">
                {!g.capacity && (
                  <div className="rounded-xl border border-accent/12 bg-accent/5 p-2 space-y-1 leading-relaxed">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-brown font-medium">每周1%可聊几条</span>
                      <span className="text-brown">{g.audit ? `实账核对中 ${g.audit.progress}/40` : '核对暂停'}</span>
                    </div>
                    <div className="text-[9px] text-brown-light/50">
                      {g.audit
                        ? (g.audit.last && !(g.audit.last.per40Pct > 0)
                          ? '上一组40条聊天期间官方周百分比几乎没动（好事），暂时算不出单价；自然聊满下一组40条会再算一次。'
                          : 'GPT 这边不预设基准：自然聊满40条后，用官方7天窗口的百分比变化自动算一次"40条≈几%"，再折成每1%几条和还能聊几条。不发测试消息、不额外烧额度。')
                        : (g.staleMin ? '官方额度快照暂时保留旧值，恢复后自动继续核对。' : '官方这次没返回7天窗口，恢复后自动继续核对。')}
                    </div>
                  </div>
                )}

                <div className="rounded-xl border border-accent/10 bg-cream/10 p-2 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-brown-light/60">桥接累计</span>
                    <span className="text-brown font-mono text-[10px]">续聊 {g.resume} · 全量 {g.full}{g.cacheRate != null ? ` · 缓存命中 ${g.cacheRate}%` : ''}</span>
                  </div>
                  {g.recentBreakdown && <div className="text-[9px] text-brown-light/45">{g.recentBreakdown}</div>}
                </div>

                <Expl text="官方百分比可能延迟或整点跳动；40条实账只统计成功的聊天回复，漫游/后台走的是上面拆分里的另一本账。" />
                  </div>
                </details>
                </div>
              </details>
            );
          })()}
          {!inRoom && !quota.claudeAudit && <RecentReplyCompositionReport key={currentAiId} roleId={currentAiId} />}
          {/* 统一三通道用途榜与近期任务/尝试流水；只读既有账本，点开才请求，零模型调用。 */}
          {!inRoom && <QuotaBurnPanel suppressHistoricalWarnings={!!quota.currentWindowBurden?.pendingFirstTurn} />}
          {(todayTok > 0 || usedTotal > 0 || totalTokens > 0) && (
            <details className="group rounded-xl border border-accent/12 bg-cream/10 p-2">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
                <span className="text-brown font-medium">本机 token 记录</span>
                <span className="flex items-center gap-1 text-[9px] text-brown-light/45">今日 {formatTokens(todayTok)} · 展开明细 <ChevronDown size={12} className="transition-transform group-open:rotate-180" /></span>
              </summary>
              <div className="mt-2 space-y-1.5">
              {(todayTok > 0 || usedTotal > 0) && <div className="space-y-1 pb-1.5 border-b border-accent/10">
              {todayTok > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-brown-light/60">{inRoom ? '本群今日' : '今日消耗'}</span>
                  <span className="text-brown font-mono text-[10px]">{formatTokens(todayTok)}</span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-brown-light/60">本机累计</span>
                <span className="text-brown font-mono text-[10px]">{formatTokens(usedTotal)}</span>
              </div>
              </div>}
          {totalTokens > 0 && <div className="text-[12px] text-brown font-medium">窗口消耗 {formatTokens(totalTokens)}</div>}
          {(['startup', 'chat', 'feature'] as const).map((cat) => {
            const entries = tokenUsage.filter((e) => e.category === cat);
            const total = entries.reduce((s, e) => s + e.inputTokens + e.outputTokens + e.cacheReadTokens + e.cacheCreateTokens, 0);
            if (total === 0) return null;
            const label = cat === 'startup' ? '开局读取' : cat === 'chat' ? '聊天对话' : '功能板块';
            const color = cat === 'startup' ? 'bg-lavender' : cat === 'chat' ? 'bg-autumn' : 'bg-sage';
            const pct = Math.round((total / totalTokens) * 100);
            return (
              <div key={cat} className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <div className={`w-2 h-2 rounded-full ${color}`} />
                  <span className="text-brown-light/60">{label}</span>
                </div>
                <span className="text-brown">{pct}% <span className="text-brown-light/40">{formatTokens(total)}</span></span>
              </div>
            );
          })}
              </div>
            </details>
          )}
        </div>
        </div>
      )}

      {/* Messages */}
      <div className="chat-messages-shell relative flex-1 min-h-0" style={{ '--chat-app-zoom': globalFontSize / 16 } as CSSProperties}>
      <div
        key={sessionKey}
        data-chat-session={sessionKey}
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className={`chat-ambient h-full overflow-y-auto px-3 py-4 space-y-5 relative ${effectiveChatBackground ? 'chat-ambient-over-wallpaper' : ''}`}
        style={{ paddingBottom: contentBottomCss }}
      >
        {visibleMessages.length === 0 && !showStreaming && (
          <div className="flex flex-col items-center justify-center h-full text-brown-light/25 text-sm gap-3">
            <svg width="32" height="32" viewBox="0 0 24 24" className="star-decor opacity-20">
              <path d="M12 2 C12.4 10 10 12.4 2 12 C10 12.4 12.4 14 12 22 C12 14 14 12.4 22 12 C14 12 12 10 12 2Z" fill="currentColor" opacity="0.4"/>
              <path d="M6 4 C6.2 7 7 6.2 4 6 C7 6.2 6.2 7 6 10 C6 7 7 6.2 10 6 C7 6 6 7 6 4Z" fill="currentColor" opacity="0.2"/>
              <path d="M18 14 C18.1 16 16 18.1 14 18 C16 18.1 18.1 20 18 22 C18 20 20 18.1 22 18 C20 18 18 16 18 14Z" fill="currentColor" opacity="0.15"/>
            </svg>
            <span className="font-serif font-light tracking-wider">{inRoom ? `在「${headerName}」里说点什么吧` : `和${headerName}说点什么吧`}</span>
          </div>
        )}

        {hasEarlier && (
          <div className="flex justify-center pb-3">
            <button
              disabled={loadingEarlier}
              onClick={async () => {
                // 二五四批·渲染层探子🟠：加载更早的80条会把内容顶进视口上方——先记高度，渲染后回补scrollTop，
                // 用户正在读的那几条不再被顶飞。
                const el = scrollContainerRef.current;
                if (el) loadEarlierAnchorRef.current = { h: el.scrollHeight, top: el.scrollTop };
                if (earlierInMemory > 0) {
                  setRenderLimit((n) => n + 80);
                  return;
                }
                setLoadingEarlier(true);
                try {
                  const loaded = await loadEarlierHistory(currentAiId, inRoom ? currentRoomId : undefined);
                  if (loaded > 0) setRenderLimit((n) => n + 80);
                  else loadEarlierAnchorRef.current = null;
                } finally {
                  setLoadingEarlier(false);
                }
              }}
              className="px-4 py-1.5 rounded-full text-[11px] text-brown-light/55 border border-accent/12 bg-white/40 dark:bg-white/[0.06] active:scale-[0.98] transition-transform disabled:opacity-50"
            >
              {loadingEarlier
                ? '正在读取更早的消息…'
                : earlierInMemory > 0
                  ? `查看更早的消息（内存中还有 ${earlierInMemory} 条）`
                  : '查看更早的消息'}
            </button>
          </div>
        )}

        {shownMessages.map((msg, i) => {
          const pinFrost = i >= shownMessages.length - PINNED_BUBBLE_FROST_ROWS;
          const isCollapsed = collapsedMsgIds.includes(msg.id);
          const isSel = selectedIds.has(msg.id);
          const rid = inRoom ? msg.aiId : currentAiId;
          const r = msg.role === 'assistant' ? roles.find((x) => x.id === rid) : (!inRoom ? currentRole : null);
          const roleInfo = { id: r?.id, name: r?.name, color: r?.color, avatar: r?.avatar, innerVoiceEnabled: r?.innerVoiceEnabled, bubbleMode: r?.bubbleMode, tavernTheme: r?.tavernTheme };
          // FE-2b（1106）：深度只对游戏卡有意义（状态栏按楼层隐藏）；判据逐字同 MessageBubble 的 gameCardMode
          // （以 msg.roomId 为先）。普通气泡固定 0，否则每来一条消息整列可见气泡都因 depth 位移重渲。
          const depthSensitive = msg.roomId ? !!rooms.find((x) => x.id === msg.roomId)?.gameAssistantEnabled : isGameAssistantRole(r);
          const messageDepth = depthSensitive ? shownMessages.length - 1 - i : 0;
          const isLatestAssistant = msg.role === 'assistant'
            && latestAssistantIndexByRole.get(inRoom ? String(rid || '') : String(currentAiId || '')) === i;
          const isLatestVisibleReply = msg.id === visibleMessages[visibleMessages.length - 1]?.id;
          const innerVoiceWarning = msg.role === 'assistant'
            && isLatestVisibleReply
            && !msg.isStreaming
            && !isSystemNoticeMessage(msg)
            && !!r?.innerVoiceEnabled
            && !msg.innerVoice
            ? '心声开关仍是开启状态，但本条没有收到心声标签；页面没有替TA编写，也没有重复请求模型。'
            : undefined;
          // 点角色头像 → 弹「此刻的TA」状态卡（原来的资料/群设置入口保留在卡里的「查看资料」按钮）
          // 二五四批：群聊消息aiId缺失/成员已删时别兜底弹name的卡(错人)——不弹就是了。
          const onAvatar = () => { if (rid) setStatusRid(rid); };
          // 日期分隔：跨天的第一条消息前插一条编辑感小分隔（纯展示）
          const prev = shownMessages[i - 1];
          const daySep = (!prev || bjDayKey(prev.timestamp) !== bjDayKey(msg.timestamp)) ? (
            <div className="flex items-center justify-center gap-2.5 pb-3 select-none" aria-hidden>
              <span className="h-px w-10 bg-gradient-to-r from-transparent to-brown-light/25" />
              <span className="text-[8.5px] font-mono tracking-[0.3em] text-brown-light/40">{fmtDaySep(msg.timestamp)}</span>
              <span className="h-px w-10 bg-gradient-to-l from-transparent to-brown-light/25" />
            </div>
          ) : null;
          // 折叠：显示一行占位，点开展开
          const inner = msg.holdTerminal ? (
            <HoldTerminalCard message={msg} />
          ) : isSystemNoticeMessage(msg) ? (
            <ChatSystemNotice message={msg} />
          ) : isCollapsed ? (
            <button onClick={() => toggleCollapseMsg(msg.id)} className={`w-full flex items-center gap-1.5 px-3.5 py-1.5 my-0.5 rounded-full border border-accent/10 bg-white/35 dark:bg-white/6 backdrop-blur-sm text-brown-light/45 text-[11px] ${msg.role === 'user' ? 'justify-end' : ''}`}>
              <Minimize2 size={11} /> 已折叠 · 点开「{(msg.content || '').replace(/\s+/g, ' ').slice(0, 12)}…」
            </button>
          ) : (msg.role !== 'assistant'
            ? <MessageBubble message={msg} showThinking={showThinking} role={roleInfo} messageDepth={messageDepth} isLatestAssistant={false} onLongPress={(excerpt) => { if (!selectModeRef.current) { setMenuExcerpt(quoteExcerpt(excerpt || msg.content || '')); setMenuMsg(msg); } }} />
            : <MessageBubble message={msg} showThinking={showThinking} role={roleInfo} messageDepth={messageDepth} isLatestAssistant={isLatestAssistant} attributionWarning={attributionWarnings.get(msg.id)?.text} innerVoiceWarning={innerVoiceWarning} onAvatarClick={onAvatar} onLongPress={(excerpt) => { if (!selectModeRef.current) { setMenuExcerpt(quoteExcerpt(excerpt || msg.content || '')); setMenuMsg(msg); } }} />
          );
          if (selectMode) {
            return (
              <Fragment key={msg.id}>
              <div className={`msg-row${pinFrost ? ' bubble-frost-pinned' : ''}`}>
                {daySep}
                <div onClick={() => setSelectedIds((prev2) => { const n = new Set(prev2); if (n.has(msg.id)) n.delete(msg.id); else n.add(msg.id); return n; })}
                  className={`relative rounded-2xl cursor-pointer transition-colors ${isSel ? 'bg-accent/10 ring-1 ring-accent/40' : ''}`}>
                  <div className={`absolute top-1 ${msg.role === 'user' ? 'left-1' : 'right-1'} z-10 w-5 h-5 rounded-full flex items-center justify-center ${isSel ? 'bg-accent text-white' : 'bg-cream-dark/50 dark:bg-white/10 text-transparent'}`}><Check size={12} /></div>
                  <div className="pointer-events-none">{inner}</div>
                </div>
              </div>
              </Fragment>
            );
          }
          return <Fragment key={msg.id}><div className={`msg-row${pinFrost ? ' bubble-frost-pinned' : ''}`}>{daySep}{inner}</div></Fragment>;
        })}

        {/* 群聊：本房间每个正在流式的成员各渲一条流式气泡(带各自成员头像/名字/内容/思考)——并行"各答各的"。
            单聊：渲染当前角色的这一路流式。 */}
        {inRoom
          ? activeRoomKeys.map((k) => (
              // 每个成员的「正在回应」胶囊/流式气泡各占一整行 → 多个成员上下并排(不再因胶囊是 inline-flex 而左右挤成一排)
              <div key={k} className="msg-row bubble-frost-visible w-full">
                <StreamingSection viewKey={k} currentAiId={currentAiId} inRoom={true} />
              </div>
            ))
          : showStreaming && (
              <div className="msg-row bubble-frost-visible">
                <StreamingSection viewKey={viewKey} currentAiId={currentAiId} inRoom={false}
                  compactConfirming={!!manualCompactConfirm?.resumeOriginal}
                  compactScope={(() => { try { return JSON.parse(quota.manualCompactConfirmationScope || '[]')[0] || ''; } catch { return ''; } })()}
                  onOpenWindow={openNewWindowConfirm}
                  onCompact={tryOriginal => {
                    if (!quota.manualCompact || !quota.manualCompactConfirmationScope || quota.manualCompactBusy) return;
                    const submit = quota.manualCompact, scope = quota.manualCompactConfirmationScope;
                    setManualCompactConfirm({ scope, roleName: currentRole?.name || '角色', resumeOriginal: true,
                      submit: async () => { if (!await tryOriginal()) submit(scope); } });
                  }} />
              </div>
            )}

        <div ref={bottomRef} />
      </div>

      {/* Scroll to bottom button（二一五〇批：翻历史时下面来了新回复→圆钮变「N 条新消息」胶囊） */}
      {showScrollDown && (
        <button
          onClick={() => { setNewBelow(0); scrollToBottom('smooth'); }}
          className={`scroll-bottom-btn floating-action-btn${newBelow > 0 ? ' scroll-bottom-btn--news' : ''}`}
          style={{ bottom: contentBottomCss }}
          aria-label={newBelow > 0 ? `下面有 ${newBelow} 条新消息，点击回到最新` : '返回最新消息'}
          title={newBelow > 0 ? `下面有 ${newBelow} 条新消息` : '返回最新消息'}
        >
          {newBelow > 0 && <span className="scroll-bottom-btn-count">{newBelow > 99 ? '99+' : newBelow} 条新消息</span>}
          <ArrowDown size={16} />
        </button>
      )}
      </div>

      {/* 五八四〇批：composer 常驻 portal 到 body，直接越过 app-content-shell 的 clip。
          iOS 收缩世界会出现 stage=0..377、visualViewport=435..812；留在舞台里时即使 fixed
          也会被祖先裁掉。portal 从挂载起就不换容器，键盘开合不重建 textarea、不丢焦点。 */}
      {typeof document !== 'undefined' && createPortal((
      <div
        ref={composerOverlayRef}
        className="chat-composer-overlay fixed inset-x-0 z-[48] pointer-events-none"
        style={{
          bottom: composerBottomCss,
          display: currentPage === 'chat' || minimalChatMode ? undefined : 'none',
        } as CSSProperties}
      >
      {/* 引用回复卡：引用来源与新输入在视觉上分层；发送后仍按同一结构显示，不再混成一段字。 */}
      {quoteMsg && (
        <div className="pointer-events-auto px-3 pb-2 bg-transparent">
          <div className="chat-quote-card chat-quote-draft relative overflow-hidden rounded-2xl border border-accent/15 shadow-[0_8px_24px_rgba(69,53,35,0.07)]">
            <span className="absolute inset-y-0 left-0 w-[3px] bg-accent/55" aria-hidden="true" />
            <div className="flex items-start gap-2.5 pl-3.5 pr-2.5 py-2.5">
              <div className="mt-0.5 w-6 h-6 rounded-lg bg-accent/10 flex items-center justify-center shrink-0">
                <Quote size={12} className="text-accent/75" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-medium tracking-wide text-accent/80">正在引用</span>
                  <span className="text-[9px] text-brown-light/45">
                    {quoteMsg.role === 'user' ? '我的消息' : `${roles.find((r) => r.id === (quoteMsg.aiId || 'companion'))?.name || '角色'}的消息`}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-brown-light/65 dark:text-[#c8beb2]/72 leading-relaxed line-clamp-2 break-words">
                  {quoteText || quoteExcerpt(quoteMsg.content || '')}
                </div>
              </div>
              <button
                onClick={() => { setQuoteMsg(null); setQuoteText(''); }}
                className="shrink-0 mt-0.5 px-2 py-1 rounded-lg bg-cream-dark/25 dark:bg-white/5 text-[9px] text-brown-light/55 hover:text-rose-warm active:scale-95 transition-all"
                aria-label="取消引用"
                title="取消引用"
              >
                取消
              </button>
            </div>
          </div>
        </div>
      )}
      {/* 六二〇〇批：桌宠和 composer 共用 body portal/键盘位移坐标系。
          它必须在 MessageInput 前的零高锚点上，才能始终悬在输入框上方，而不是落回聊天舞台。 */}
      {!inRoom && (currentRole?.isPet || (petCompanionAll && roles.some((r) => r.isPet))) && (
        <PetChatCompanion aiId={currentRole?.isPet ? currentAiId : (roles.find((r) => r.isPet)?.id || '')} isPetChat={!!currentRole?.isPet} />
      )}
      {/* 1202·角色主动来电振铃壳（单独置于 caller 壳上方，保持 1106 切片字面零漂移） */}
      {!voiceCallAiId && incomingCall && incomingCall.fromAiId === currentAiId && !inRoom && (
        <ChatOverlayPortal>
          <VoiceCallBoundary onClose={() => { clearIncomingCall(incomingCall.id); }}>
            <Suspense fallback={null}>
              <VoiceCallOverlay
                aiId={incomingCall.fromAiId}
                mode="callee"
                invite={incomingCall}
                onAccept={answerIncomingRoleCall}
                onDecline={(inv) => { void declineIncomingRoleCall(inv); }}
                onSend={(text) => { void handleSend(text); }}
                onClose={() => { clearIncomingCall(incomingCall.id); }}
              />
            </Suspense>
          </VoiceCallBoundary>
        </ChatOverlayPortal>
      )}
      {!voiceCallAiId && incomingCall && incomingCall.fromAiId !== currentAiId && !inRoom && (
        <ChatOverlayPortal>
          <div className="fixed top-3 left-3 right-3 z-[9000] flex items-center justify-between gap-3 px-4 py-3 bg-[#171412]/95 text-white border-l-2 border-accent shadow-xl" style={{ marginTop: 'env(safe-area-inset-top, 0px)' }}>
            <div className="min-w-0">
              <div className="text-[12px] font-medium truncate">{roles.find((r) => r.id === incomingCall.fromAiId)?.name || '角色'} · 语音来电</div>
              <div className="text-[11px] text-white/65 truncate">{incomingCall.text || '想和你打一通语音电话'}</div>
            </div>
            <div className="flex items-center gap-3 shrink-0 text-[12px]">
              <button type="button" onClick={() => { void declineIncomingRoleCall(incomingCall); }} className="text-rose-300 border-b border-rose-300/50 pb-0.5">婉拒</button>
              <button type="button" onClick={() => { useAppStore.getState().setCurrentAiId(incomingCall.fromAiId); }} className="text-emerald-300 border-b border-emerald-300 pb-0.5">去接听</button>
            </div>
          </div>
        </ChatOverlayPortal>
      )}
      {/* 1106·实时语音通话壳：portal 进 body 根堆叠空间（与其它全屏弹层同款），局部错误边界只关闭通话不顶成恢复卡 */}
      {voiceCallAiId && !inRoom && (
        <ChatOverlayPortal>
          <VoiceCallBoundary onClose={() => setVoiceCallAiId(null)}>
            <Suspense fallback={null}>
              <VoiceCallOverlay
                aiId={voiceCallAiId}
                onSend={(text) => { void handleSend(text); }}
                onClose={() => setVoiceCallAiId(null)}
              />
            </Suspense>
          </VoiceCallBoundary>
        </ChatOverlayPortal>
      )}
      <MessageInput
        activityNotice={!inRoom && <RoleActivityDock key={currentAiId} activities={dockActivities} />}
        onVoiceCall={() => {
          // 通话发送不继承输入框的引用状态；通话每一轮都是一条独立的普通消息
          setQuoteMsg(null); setQuoteText('');
          setVoiceCallAiId(currentAiId);
        }}
        onSend={handleSend}
        onInterrupt={() => { if (inRoom) activeRoomKeys.forEach((k) => interrupt(k)); else interrupt(viewKey); }}
        isStreaming={inputStreaming}
        connecting={!isConnected}
        inRoom={inRoom}
        sendBlocked={!inRoom && manualWindowTask.phase === 'running' && manualWindowTask.roleId === currentAiId || rotationPending}
        sendBlockedReason="这个角色正在安全开新窗口。文字会保留在输入框里，等顶部小卡完成后再发送。"
        onFocus={() => {
          inputFocusedRef.current = true;
          composerFocusEpochRef.current++;
          retainedKeyboardFocusRef.current = null;
          // Focus arrives before iOS starts resizing the visual viewport. Disable the
          // closed-state bottom transition now, so the first keyboard geometry sample
          // cannot animate the composer from its dock position.
          document.body.classList.add('kb-focus-intent');
          noteKbComposerFocusForTimeline();
        }}
        onBlur={() => {
          setTimeout(() => {
            if (document.activeElement?.tagName !== 'TEXTAREA') {
              inputFocusedRef.current = false;
              document.body.classList.remove('kb-focus-intent');
            }
          }, 120);
        }}
        onBeforeKeyboardDismiss={() => keyboardDismissPrearmRef.current?.()}
        onComposerCompositionStart={() => {
          const permit = retainedKeyboardFocusRef.current;
          const closedBeforeComposition = permit?.textarea === document.activeElement
            && permit.epoch === composerFocusEpochRef.current;
          // Pending close samples cannot grant an older composition/focus epoch.
          // An already settled receipt stays suspended until this new IME ends.
          if (!closedBeforeComposition) composerFocusEpochRef.current++;
          return closedBeforeComposition ? permit : null;
        }}
        onRetainedKeyboardTap={(textarea, compositionClosePermit) => {
          const vv = window.visualViewport;
          const permit = retainedKeyboardFocusRef.current;
          if (permit?.textarea !== textarea || permit.epoch !== composerFocusEpochRef.current
            || permit === compositionClosePermit || document.activeElement !== textarea
            || document.visibilityState === 'hidden' || !vv || vv.height <= 0) return false;
          const current = resolveKeyboardViewport({ baselineHeight: keyboardViewportBaselineRef.current,
            layoutHeight: window.innerHeight, visualHeight: vv.height, visualOffsetTop: vv.offsetTop });
          if (current.keyboardOpen) return false;
          retainedKeyboardFocusRef.current = null;
          const { selectionStart, selectionEnd, selectionDirection } = textarea;
          textarea.blur();
          textarea.focus({ preventScroll: true });
          textarea.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
          return true;
        }}
      />
      </div>
      ), document.body)}
      {/* 「此刻的TA」状态卡：点角色头像弹出；「查看资料」始终深链到该角色的完整资料页。 */}
      {statusRid && (
        <ChatOverlayPortal>
        <RoleStatusCard
          roleId={statusRid}
          onClose={() => setStatusRid(null)}
          onViewProfile={() => goEditRole(statusRid)}
        />
        </ChatOverlayPortal>
      )}

    </div>
  );
}
