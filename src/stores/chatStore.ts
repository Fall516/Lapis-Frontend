import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { claimWearableFirstHandoff, wearableFirstHandoffAvailable, type WearableOriginalReference } from '../utils/wearable';
import { parseMemoryLookupDirective, memoryLookupDepth, memoryLookupRoot, formatMemoryLookupEnvText, MEMORY_LOOKUP_LABELS, MEMORY_LOOKUP_MAX_DEPTH, MEMORY_LOOKUP_REQUEST_PREFIX, type MemoryLookupDirective } from '../utils/memoryLookupProtocol';
import { runMemoryLookup } from '../utils/memoryLookup';
import { hiddenContinuationBailScope, hiddenContinuationPreSlotTaken, hiddenContinuationRoleBusy, hiddenLedgerRollbackPlan, privatePendingMarkerExists } from '../utils/hiddenContinuationGuard';
import { matchesAutomaticOriginalReadiness } from '../utils/originalContextReadiness';
import { officialWaitChannel } from '../../shared/officialBridgeWait.mjs';
import { formatSourceMessageTime } from '../../shared/memoryTime.mjs';
import { spokenTextOfUserVoiceLine } from '../../shared/userVoiceLine.mjs';
import { isCallVoiceLine, parseUserVoiceLine } from '../utils/userVoiceMessage';
import { commitDiaryRecord, diaryRecordOriginal, takeDiaryRecords } from '../utils/diaryRecordSettlement.ts';
import { prepareDiaryRecord, finishDiaryRecord, pendingDiaryRecords, revokeDiaryReply, diaryReplyLocallyRevoked, diaryReplyPersistentlyRevoked } from '../utils/diaryRecordOutbox.ts';
import { parseDiaryRecordProtocols, stripDiaryRecordProtocols } from '../../shared/diaryRecordProtocol.mjs';
import { reasoningSettingsForRole } from '../utils/roleReasoningSettings.ts';
import { ensureRoleOutputBudget, syncSavedRoleOutputBudgets } from '../utils/roleOutputBudget';
import { roleOutputTokens } from '../../shared/roleOutputBudget.mjs';
import { autonomousGroupCapabilityLine, requestAutonomousGroup } from '../utils/roamGroupRuntimeSync';
import { create } from 'zustand';
import { ensurePrivateMaintenanceRevision, privateMaintenanceRevisionFor } from '../utils/privateMaintenanceRouteSync';
import { distillBudget } from '../../shared/distillBudget.mjs';
import { enforceMinimalEpisodeTotalBudget, episodeMentionsUserTopic, filterMinimalEpisodeCandidates, selectDailyMemoryLines, withDailyMemoryTime } from '../utils/dailyMemoryBudget';
import { selectBaseSupplementLines, type BaseSupplementLimits } from '../utils/initialBaseSupplement';
import { resolveInitialBasePolicy } from '../utils/initialBasePolicy';
import { composeBaseSupplement, initialBasePending, markInitialBasePending, noteInitialBaseDelivery } from '../utils/initialBaseDelivery';
import type { Message } from '../types';
import { replyRecoveryNoticeIdentity, replyRecoveryNoticeIds } from '../utils/replyIdentity';
import { ChatRetryIntents } from '../utils/chatRetryIntent';
import { ensureRecoveredReplyPersisted } from '../utils/recoveredReplyPersistence';
import { automaticRotationDisplay, automaticRotationMessageIds, rotationDisplayTransportScope, type RotationDisplayIdentity } from '../utils/automaticRotationDisplay.ts';
import { normalizePhysicalRotationReceipt } from '../../shared/physicalRotationReceipt.mjs';
import { isRotationProfileName, type QuotaMode } from '../../shared/conversationModes.mjs';

const chatRetryIntents = new ChatRetryIntents({
  load: () => JSON.parse(localStorage.getItem('xy_chat_retry_intents') || '{}'),
  save: (value) => localStorage.setItem('xy_chat_retry_intents', JSON.stringify(value)),
});
import { wsClient } from '../utils/ws';
import { PreparedChatTransport, type PreparedChatResult, type UploadStatus } from '../utils/preparedChatTransport';
import { parseRoleCompactDeferred, roleCompactRecoveryAction, type RoleCompactDeferredEvidence } from '../../shared/roleCompactDeferred.mjs';
import { HOLD_TERMINAL_ACTION_EVENT, holdAutoResendWatch, holdTerminalFromRow, holdTerminalView, takeFairHoldTerminalBatch, type HoldTerminalActionDetail,
  type HoldTerminalNotice } from '../utils/holdTerminal';
import { bjHour, bjDayKey, bjDayIndex, bjShift } from '../utils/bjTime.ts';
import {
  cacheSet,
  setCacheMessageReadFilter,
  cacheDelete,
  cacheGetRecentMessages,
  cacheDeleteForgottenPrivateReplies,
  cacheGetConversationMessagesBefore,
  cacheGetConversationMessagesFrom,
  cacheDeleteMessagesDurably,
  cacheGet,
  cacheDeleteConversationMessages,
  cacheRestoreMessagesDurably,
  cacheNotifyMessagesPersisted,
  cacheInsertMessageIfMissing,
  cacheHasPrivateFirstHandoff,
  cacheUpdatePrivateFirstHandoff,
  cacheAddPrivateChatOriginal,
} from '../utils/cache';
import { createPrivateFirstHandoffSession, type PrivatePreparationGuard } from '../utils/privateFirstHandoff';
import type { DurableMessageRestoreResult } from '../utils/messageRestore';
import { supabase } from '../utils/supabase';
import { DEFAULT_CLAUDE_SUB_MODEL, useAppStore, imageAssetsReady, type Role, type RoleGameAssistant } from './appStore';
import { seedMissingRoleMemorySettings } from '../utils/roleMemorySettingsSync';
import { useActivityStore } from './activityStore';
import { idbAtomicUpdate, idbGet } from '../utils/idbStore.ts';
import { PRIVATE_ASIDE_LABEL, PRIVATE_ASIDE_RECEIPT, PRIVATE_ASIDE_TEACH_HORIZON, admitPrivateAside, completePrivateAside, landPrivateAsideWhenIdle, pendingPrivateAsides, privateAsideHeldNote, privateAsideRemainingToday, privateAsideTeachingLine, type HeldPrivateAside, type PendingPrivateAside } from '../utils/privateAside.ts';
import { bindGardenStopIntents, gardenStopIntentFor, gardenStopOutboxFields, restoreGardenStopOutbox, resolveGardenStopIntentAtClick } from '../utils/gardenStopIntent';
import { memInsert, fetchCoreMemories, fetchStableCoreForPrompt, refersPastMemory, retrieveRelevantMemories, retrieveFreshBaseline, insertIfAbsent, boardMemory, surfaceCooldownSnapshot, surfaceCooldownRestore, invalidateMemoryReadCaches, type AmbientMemorySource } from '../utils/memoryService';
import { buildAmbientMemorySourceFrame, selectedAmbientMemorySourceFrame, type AmbientMemorySourceFrame } from '../utils/ambientMemorySourceFrame';
import { archiveRecallTerms, dynamicMemoryDirectHit, isDefinitionalMemory, isRecallFailureMemory, isDirectMemoryDetailQuestion, isRecallAnswerEvidenceRequest } from '../utils/memoryArchiveRecall';
import { driftContext } from '../utils/emotionDrift';
import { takeFreshExperienceRows, freshExperienceLine, restoreFreshExperienceRows } from '../utils/freshExperience';
import { commitSelectedRetrieval, prepareRetrievalSide, type PreparedRetrieval, type RetrievalEffects, type RetrievalSelectionOwner } from '../utils/retrievalSelection';
import { substituteVars } from '../utils/promptVars';
import { fetchModuleRows, pickText, resolveSystemAiConn, resolveSystemAiFallbackConn, sysAiComplete, sysAiLastFailNote, saveModuleSummary, isBridgeBase } from '../utils/summaryGen';
import { maybeEvolvePersona, writePersonaState } from '../utils/personaEvolve';
import { logPersonaChange, sanitizePersonaValues, personaDiff } from '../utils/personaEvolutionLog';
import { embedOne, toVectorLiteral } from '../utils/embed';
import {
  applyRegex,
  getRoleRegex,
  scanTriggeredWorldbook,
  assemblePreset,
  assemblePresetDepthTail,
  assembleStableWorldbook,
  splitPresetPostHistory,
  PRESET_POST_HISTORY_REMINDER,
  PRESET_POST_HISTORY_TAIL_REMINDER,
  PRESET_POST_HISTORY_TITLE,
} from '../utils/tavern';
import { cacheBreakpointSupported, ensureCacheProbe } from '../utils/cacheProbe';
import { isDeepSeekConnection } from '../../shared/deepseekCachePolicy.mjs';
import { checkImageService, genImage } from '../utils/imageGen';
import { chatStickerContext, saveStickerAnnotation, prepareStickerSend, stripOutOfLibraryStickerImages, stripOutOfLibraryStickerHistory } from '../utils/stickers';
import { shrinkDataUrl } from '../utils/shrinkDataUrl';
import { visionCapability, knownVisionCapability, VISION_HINT_NO_SYSAI, searchWeb } from '../utils/multimodal';
import { CHAT_LINK_SIGHT_TIMEOUT_MS, extractChatLinkUrls, loadChatLinkSightBlock } from '../utils/chatLinkSight';
import { pushOneMemoryToOmbre } from '../utils/ombreSync';
import { tailTurnBump, tailOnce, tailFilterLines, tailKindGate, tailChannelScope, tailScopeIsStateless, tailLedgerCheckpoint, tailLedgerRestore, tailLedgerRevokeTurn, tailRelease, tailSetScopeQuotaMode, tailLastTurn, tailNoteTurn, type TailLedgerCheckpoint } from '../utils/tailDedup';
import { composeMemoryRecallQuery, isMemoryContinuation, resolveContinuationRecallText } from '../utils/memoryContinuation';
import { legacyContinuityBlock, legacyInjectOnce, legacyInjectCheckpoint, legacyInjectRestore } from '../utils/personaLegacy';
import { acquireDistillLease, ensureMessageActivityCheckpoint, ensurePendingGameActivityCheckpoint, fetchChatEventsAfter, fetchExplicitActivityEvidence, fetchUnifiedEvents, fetchUnifiedEventsByType, fetchContinuityCardV2, forgetMessageActivityArtifacts, type ExplicitActivityEvidence } from '../utils/memoryV2';
import { explicitGameEvidenceQueryIsRelevant } from '../utils/gameEvidenceRecall';
import { splitFishingActionMarker } from '../utils/fishingCommand';
import { compactResponseFeedback } from '../utils/responseFeedback';
import { isKnownProtocolLabel } from '../utils/stripDisplay';
import { createProtocolRegExp, extractMemoryProtocolBlocks, stripMemoryProtocolBlocks, stripMemoryProtocolDisplay } from '../utils/memoryProtocol.ts';
import { readExactCompletedReplies, requestReplyInbox, setReplyInboxConsumer, type ReplyInboxPayload } from '../utils/replyRecovery';
import { isClaudeOfficialModelId } from '../utils/modelOwners';
import { renewalDateLabel, renewalDaysLeft } from '../utils/renewalReminder';
import { buildBasePersonalityEvidence, buildPersonalityEvidenceContext, buildPersonalityReviewMaterial, deletePersonalityMaterial, personalityTextOverlap, recordPersonalityEvidenceUse, setActivePersonalityWindowIds } from '../utils/personalityLibrary';
import {
  canonicalReplyMessageId,
  claimCompletedReplyIdentity,
  claimedReplyNeedsRepair,
  completedReplyRepairsUnansweredUser,
  privateReplyAnswersUser,
  collapseExactRepeatedAssistantPayload,
  collapseReplyIdentityDuplicates,
  completedReplyMatchesPending as completedMatchesPending,
  sameReplyMessageIdentity,
  type PendingReplyIdentity,
  type ReplyClaimLedger,
} from '../utils/replyIdentity';
import { buildRecentConversationContinuity, buildTimeGapLine, packColdContinuationBlocks, COLD_CONTINUATION_TARGET_CHARS } from '../utils/recentConversationContinuity';
import { buildManualWindowHandoff, captureManualWindowHandoffGuard, claimManualWindowHandoff, invalidateManualWindowHandoff, manualWindowHandoffFailure, manualWindowHandoffMatches, manualWindowMessagesFromEvents, mergeManualWindowSummary, saveManualWindowHandoff, manualHandoffSizing } from '../utils/manualWindowHandoff';
import { buildStablePersonaLine, parseStableRoleLayer, resolveStableRoleLayer, stableCoreDisplay, type StableCoreLoad, type StablePersonaLoad, type StableRoleLayerSnapshot } from '../utils/stablePromptPolicy';
import { planForgetReplay, readAppliedForgetLedger, recordAppliedForgets } from '../utils/appliedForgetLedger';
import { ledgerQueryIsRelevant } from '../utils/ledgerPolicy';
import { readPersonalLedger, personalLedgerContext } from '../utils/personalLedger';
import { withDeadline } from '../utils/asyncDeadline';
import { conversationThroughRequest } from '../utils/requestConversation';
import { reportRotationCheckpointFailure } from '../utils/rotationCheckpointDiagnostics';
import { createRotationCheckpointReplayGuard } from '../utils/rotationCheckpointReplay';
import { userInitiatedSessionReset } from '../utils/sessionResetPolicy';
import {
  advanceConversationEpoch,
  readConversationEpoch,
  rollbackConversationEpoch,
  type ConversationEpochAdvance,
} from '../utils/conversationEpoch';
import { getManualWindowTaskSnapshot } from '../utils/manualWindowTask';
import { registerChatInFlightProbe } from '../utils/inFlightWork';
import { confirmManualWindowSummaryRelease } from '../utils/manualWindowSummaryRelease';
import { appendGameAssistantStatusPlaceholder, applyGameAssistantResponseVariables, collectGameAssistantInitialVariables, isGameAssistantRole, isGameAssistantStateFence, partitionGameAssistantRegexScripts, prepareGameAssistantTurn, readGameAssistantVariables, resetGameAssistantVariables, stripGameAssistantHistoryCarryMarker, stripGameAssistantStatePayloads, stripLegacyGameAssistantVariableCalls, writeGameAssistantVariables } from '../utils/gameAssistant';
import { expandTavernMacros, readTavernGlobalVars, writeTavernGlobalVars, type TavernMacroContext } from '../utils/tavernMacros';
import { currentUserPromptImageSuffixLength, currentUserPromptTextLength, prependCurrentActivityContext } from '../utils/currentActivityPrompt';
import { mapOutsideChatArtifacts, restoreChatArtifacts, vaultChatArtifacts } from '../utils/chatArtifacts.ts';

const ROOM_GAME_ASSISTANT_DEFAULTS: RoleGameAssistant = {
  enabled: false,
  templates: true,
  variables: true,
  contentInjection: true,
  promptInjection: true,
  helperScripts: true,
};

function roleWithRoomGameAssistant(role: Role, enabled: boolean): Role {
  return { ...role, gameAssistant: { ...ROOM_GAME_ASSISTANT_DEFAULTS, ...(role.gameAssistant || {}), enabled } };
}
import { phonePlayCapabilityLine, startPhonePlay, stopPhonePlay, type PhonePlayRuntime } from '../utils/phonePlay';
import { xhsCapabilityLine, startXhsActivity, stopXhsActivity, explicitXhsStopText, captureXhsStopIntent, bindXhsStopIntent, xhsStopIntentFor, xhsStopOutboxFields, restoreXhsStopOutbox, type XhsStopIntent } from '../utils/xhsActivity';
import {
  sendWearableTouch,
  stripUnavailableWearableStageDirections,
  WEARABLE_UNAVAILABLE_CONTEXT,
  wearableCanTouchCached,
  wearableCapabilityLine,
} from '../utils/wearable';
import { runSmartHomeProtocol, smartHomeCapabilityLine } from '../utils/smartHome';
import { screenLockCapabilityLine } from '../utils/screenLock';
import { roleAlarmCapabilityLine } from '../utils/roleAlarms';
import { deviceCapabilityBlock, smartHomeDeviceLinesBlock, directoryCapabilityScopeLine, sampleDevicePermission, sampleSmartHomePermission, deviceCapabilitySamplingLine } from '../utils/deviceCapabilities';
import { weightJournalContextLine } from '../utils/weightJournal';
import { sharedPlannerContextLine } from '../utils/plannerSharing';
import { triggerLocalRoleCall } from '../utils/voiceCall/incomingRoleCall';
import { activityEventCutoffMs, activityRecallType } from '../utils/groupRecallPolicy';
import { buildCrossDeviceChatBlock } from '../utils/crossDeviceChat';
import { PHONE_FACT_BLOCK_MARK, currentPhoneAppFact, isExplicitPhoneContextQuery, shouldAutoPeekPhone, shouldSurfacePhoneStaleNotice } from '../utils/phoneContextPolicy';
import {
  ASK_FACT_BLOCK_MARK,
  WORLDBOOK_LIVE_BLOCK_MARK,
} from '../utils/escortMarks';
import { frameRecallEvidenceBlocks, hasExplicitRecallAnswerEvidence, hasRecallEvidenceFrame, partitionRecallEvidenceLines, resolveRecallIntentText } from '../utils/recallEvidenceFrame';
import { automaticFoldCutoffIso, effectiveFoldBatch } from '../utils/memoryFoldPolicy';
import { buildRuleTurnMemoryRows } from '../utils/turnMemoryPolicy';
import { inheritedSummaryImportance } from '../utils/memoryPriority';
import { formatClaudeChannelError } from '../utils/claudeChannelDiagnostics';
import { formatNonClaudeChannelError, resolveRuntimeChatChannel, shouldAutoRetryGptFailure } from '../utils/channelErrorPolicy';
import { detectDirectRoamRequest } from '../utils/directRoamIntent';
import { catchUpSyncJournal } from '../utils/syncJournalClient';
import { appendInnerVoiceTurnReminder, buildStableCapabilityBlock, stableCapabilityCacheKey, type StableCapabilityContext } from '../utils/capabilityRegistry';
import { classifyRoleTodoOwner } from '../utils/todoOwnership';
import { reportStablePrefixDrift, reportChatRequestDiagnostic, noteChatReplyCommitted } from '../utils/clientErrorReport';
import { classifyChatRequestFailure } from '../utils/chatRequestDiagnostics';
import { buildPrefixSignature, describePrefixDrift, readPrefixSignature, savePrefixSignature, type PrefixSignatureInput } from '../utils/stablePrefixDrift';
import { extractInnerVoice, extractInnerVoicePreservingArtifacts } from '../utils/innerVoice';
import { isGptSubscriptionModel, type RoleChannelFamily } from '../utils/roleChannelSwitch';
import {
  buildIdentityWorldbookBlock,
  buildFragileHeartBlock,
  buildProactiveClosenessBlock,
  buildRoleIdentityForFeature,
  buildTriggeredCreativeRulesBlock,
  buildUserProfileBlock,
  identityPromptCacheKey,
  resolveIdentityWorldbook,
} from '../utils/identityWorldbook';
import {
  buildColdDayLedger,
  buildColdWindowChronicle,
  buildStablePersonalFacts,
  buildWindowRecallMatches,
  stableProfileQueryIsRelevant,
  windowRecallQueryIsRelevant,
  type StablePersonalFactRow,
} from '../utils/coldMemoryContinuity';
import { stripGenericStageDirections } from '../utils/expressionContinuity';
import { formatMemoryWithProvenance, hasMemoryProvenanceLabel } from '../utils/memoryProvenance';
import { parseGeneratedMemoryLine } from '../utils/memoryCapturePolicy';
import { selectMemoryAiConnection } from '../utils/memoryTaskRouting';
import { bgSessionConvKey } from '../utils/distillSessionKey';
import { minecraftMaintenanceOccupied, refreshMinecraftEffectiveMode } from '../utils/minecraftEffectiveMode';
import { refreshStardewEffectiveMode, stardewMaintenanceOccupied } from '../utils/stardewEffectiveMode';
import { commanderMemoryLine, parseCommanderMemories } from '../utils/memoryCommander';
import { buildDistillSource, recoverOrDispatchDistill, clearPaidDistillClientReceipt, invalidatePaidDistillClientReceipts, exactRecoveredRowsConfirmed, exactRecoveredCursorConfirmed, acknowledgePaidDistillNone, drainPendingPaidNoneAcks, completePaidNoneResponse } from '../utils/paidDistillRecovery';
import { inMemoryMaintenanceWindow, msUntilNextMaintenanceWindow } from '../utils/memoryMaintenance';
import { pulseMemoryMaintenancePresence } from '../utils/memoryMaintenancePresence';
import { fixedGroupReplyCursorNeedsRole, nextGroupReplySegment, normalizeGroupReplySequence, roomReplyMode, shouldYieldBusyGroupSpeaker } from '../utils/groupReplyPlan';
import { conversationSessionScopes, roleSessionScope } from '../utils/conversationSessionScope';
import { authoritativeRoleConversationKey, confirmRoleConversationKey, installRoleSessionAuthorities, markRoleSessionAuthoritiesPending, validRoleSessionAuthorities } from '../utils/roleSessionAuthority';
import {
  CLAUDE_DEFAULT_COLD_ROTATE_MINS,
  CLAUDE_DEFAULT_COLD_ROTATE_TOKENS,
  CLAUDE_DEFAULT_SESSION_COMPACT_TOKENS,
  CLAUDE_DEFAULT_SESSION_ROTATE_TOKENS,
} from '../utils/claudeRotationDefaults';
import {
  activeClaudeRotationProfileName,
  resolveClaudeRotationProfile,
  resolveDailyMemoryProfile,
  resolveMinimalProfileSwitches,
  syncedClaudeRotationProfileNames,
  type ClaudeRotationProfileName,
  type MinimalProfileSwitches,
} from '../utils/claudeRotationProfiles';
import {
  claudeHistoryKeepForQuotaMode,
  LEGACY_QUOTA_STYLE_CORRECTION_HORIZON,
  legacyQuotaStyleCorrection,
  moodAfterglowGapForQuotaMode,
  normalizeConversationQuotaMode,
  optionalTailHorizonForQuotaMode,
  personaAidHorizonForQuotaMode,
  personaEvidenceGapForQuotaMode,
  PREFERENCE_TAIL_MAX_ROWS,
  preferenceTailRowsForQuotaMode,
} from '../utils/conversationQuotaMode';
import { assembleDynamicTailForQuotaMode, type DynamicTailPart } from '../utils/dynamicTailBudget';
import { dedupeDynamicTailParts } from '../utils/dynamicTailDedupe';
import { placeDynamicTailAroundUser, splitStatelessDepthTail } from '../utils/statelessDepthTail';
import { detectConflictSignal, antiRetreatNudgeLine, antiRetreatTimeGateOpen, markAntiRetreatShown, recordMoodAfterglow, moodAfterglowLine, readMoodAfterglow } from '../utils/moodAfterglow';
import { compositionSection, extendCompositionSection, type CompositionItem, type CompositionSection, type PromptComposition } from '../../shared/promptComposition.mjs';
import { createHistoryAnchorStore } from '../../shared/historyWindowAnchors.mjs';
import { ledgerInputTokens } from '../../shared/apiInputAccounting.mjs';
import { messageUsageFields, recoveredReplyTokenFields, relayReplyTokenFields } from '../utils/messageTokenLabel';
import { deviceCompositionParts, finishPromptComposition, measureCachedSystem, measureDynamicAssembly } from '../utils/promptComposition';
import {
  buildFlowNotice,
  cancelledFlowText,
  clearFlowJournal,
  clearFlowJournalEntry,
  compactionDoneText,
  compactionFailedText,
  compactionRunningText,
  FLOW_JOURNAL_TTL_MS,
  pruneSettledFlowNotices,
  readFlowJournal,
  removeFlowNotices,
  rotationDoneText,
  rotationFailedText,
  rotationRunningText,
  setPhaseFlowNotice,
  writeFlowJournalEntry,
  type FlowJournalPhase,
  type LiveFlowMap,
  type LiveFlowNotice,
} from '../utils/liveFlowStatus';

export interface TokenUsageEntry {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreateTokens: number;
  timestamp: number;
  category: 'startup' | 'chat' | 'feature';
}

// 一条正在流式回复的"槽"。以前是全局单例(currentContent/streamingAiId…)，多角色同时回复会互相覆盖。
// 现在每个会话(单聊=角色id / 群聊=room:房间id)各占一个槽，互不干扰 → 真正的多角色并行。
type PrivateChatSurface = 'private-chat' | 'private-game-assistant';
type GroupChatSurface = 'group-chat' | 'group-game-assistant';
type ChatSurface = PrivateChatSurface | GroupChatSurface;
type CompactDeferredRequest = RoleCompactDeferredEvidence & { requestId: string; message: string; channel: 'claude' };

export interface StreamSlot {
  content: string;
  thinking: string;
  messageId: string | null;
  aiId: string;            // 这条流是哪个角色在说(群聊里=当前发言的成员)
  roomId: string | null;   // 属于哪个群聊(单聊为 null)
  connId?: string;         // 打断时要 abort 的后端连接id(A路name无=打断claude)
  requestId?: string;      // 本轮唯一身份：迟到旧通道事件不得结算后来新建的槽
  updatedAt?: number;      // 最后一次有新内容的时间戳(看门狗用：太久没动=判定卡死自动解开)
  recovering?: boolean;    // 刚重进页面时的本地待校正占位；不锁输入，等服务器 connected 后校正
  confirmOriginalOnly?: true; // 本机只剩发件箱指针；按钮只核对，不授权新派发。
  recoveryPaused?: boolean; // 有界找回已暂停：静态保留原请求的重试/取消，不冒充仍在生成。
  compactDeferred?: CompactDeferredRequest;
  statusText?: string;     // 空槽时给用户看的真实阶段；不作为模型内容、不写入聊天/记忆
  rotationPending?: boolean; // 换窗检查点进行中；纯前端显示标记，不进入请求/会话/记忆账本
  recoveredFlowRequestId?: string; // 恢复快照的原始身份；空串表示旧包无身份，不能用本地pending补成就绪证明
  gameAssistantMode?: boolean; // 请求发出时的模式快照；生成途中切房间开关也不得把游戏回复写进普通记忆
  // 隐藏续写的精确来源。钓鱼结算报告若误写了新的[钓鱼行动]，只剥掉而不再次发车；
  // 普通用户聊天轮没有这个标记，因此用户说“继续”后TA作出的新选择永远会真实结算。
  suppressFishingActions?: boolean;
  suppressFarmingActions?: boolean;
}

// 会话key：
//  单聊 → 角色id。
//  群聊 → 「room:房间id:成员id」，**每个成员各占一个槽**(并行群聊的核心：round0 所有成员同时各流各的、各落各槽、不串)。
//   以前群聊是「room:房间id」单槽(全房共用)、成员串行轮流写同一个槽；现在按成员切分，事件/turn/pending 都按成员槽路由。
export function streamKey(aiId: string, roomId?: string | null): string {
  return roomId ? `room:${roomId}:${aiId || 'companion'}` : (aiId || 'companion');
}

// ── 流式增量节流(修 thinking 逐字卡顿) ──
// 以前每个 delta(常常一次一个字)都 setState 一次 → 每个字全店订阅者跟着跑一遍。
// 现在增量先进缓冲，~90ms 批量 flush 一次进 store：肉眼看仍是连贯的逐字流(11fps 的打字感)，
// 但渲染次数从"每字一次"降到"每 90ms 一次"，前端不再被 thinking 长推理拖死。
// 结算(result/error/interrupt/看门狗)前都会先 flush，保证一个字不丢。
const deltaBuf = new Map<string, { content: string; thinking: string; aiId: string; roomId: string | null; requestId?: string }>();
let deltaFlushTimer: ReturnType<typeof setTimeout> | null = null;
const DELTA_FLUSH_MS = 90;
function flushStreamDeltas(): void {
  if (deltaFlushTimer) { clearTimeout(deltaFlushTimer); deltaFlushTimer = null; }
  if (!deltaBuf.size) return;
  const pending = new Map(deltaBuf);
  deltaBuf.clear();
  useChatStore.setState((s) => {
    const streams = { ...s.streams };
    for (const [k, d] of pending) {
      // 群聊防串词：房间槽已切到下一个成员时，上一个成员迟到的增量直接丢弃——
      // 否则两个人的话会拼进同一个气泡(用户报的"角色气泡里混进别人说的话"来源之一)。
      if (streams[k] && d.aiId && streams[k].aiId && d.aiId !== streams[k].aiId) continue;
      if (streams[k]?.requestId && d.requestId && streams[k].requestId !== d.requestId) continue;
      const cur: StreamSlot = streams[k] || { content: '', thinking: '', messageId: null, aiId: d.aiId, roomId: d.roomId, requestId: d.requestId };
      streams[k] = {
        ...cur,
        messageId: cur.messageId || `msg-${Date.now()}`,
        content: cur.content + d.content,
        thinking: cur.thinking + d.thinking,
        recoveryPaused: false,
        updatedAt: Date.now(),
      };
    }
    return { streams };
  });
}
function queueStreamDelta(key: string, aiId: string, roomId: string | null, dContent: string, dThinking: string, requestId?: string): void {
  const prior = deltaBuf.get(key);
  const cur = prior && (!prior.requestId || !requestId || prior.requestId === requestId)
    ? prior
    : { content: '', thinking: '', aiId, roomId, requestId };
  if (!cur.requestId && requestId) cur.requestId = requestId;
  cur.content += dContent;
  cur.thinking += dThinking;
  deltaBuf.set(key, cur);
  if (!deltaFlushTimer) deltaFlushTimer = setTimeout(flushStreamDeltas, DELTA_FLUSH_MS);
}

// ── 落消息幂等防线(修"同一条回复重复出现好几次") ──
// 所有把 assistant 回复落进 messages 的口子(result / 断线恢复 lastCompleted / 看门狗)统一先过这道：
// 同一会话里已存在【同 id】或【内容相同(剥协议后前300字一致)且时间接近(10分钟内)】的回复 → 判重、不再落第二条。
function isDupAssistantMsg(
  list: Message[],
  cand: {
    id?: string;
    content: string;
    aiId?: string;
    roomId?: string | null;
    timestamp: number;
    replyRequestId?: string;
    replyCid?: string;
  },
  lastUserTs?: number, // 一七七批：一四三批"相同内容只有出现在用户最新消息之后才算重放"的规矩以前只修了结算路，
                       // 三条旁路(认领/孤儿找回/看门狗)传这个参数后同样生效——"晚安呀"这类10分钟内真的再说一遍不再被误杀。
): boolean {
  const c = (cand.content || '').trim();
  if (!c) return false;
  const snip = c.slice(0, 300);
  return list.some((m) => m.role === 'assistant'
    && !m.isSystem && !m.truncated && !!String(m.content || '').trim()
    && (m.roomId || null) === (cand.roomId || null)
    && (m.aiId || 'companion') === (cand.aiId || 'companion')
    && (
      (!!cand.id && sameReplyMessageIdentity(
        { id: m.id, replyRequestId: m.replyRequestId, replyCid: m.replyCid },
        { id: cand.id, replyRequestId: cand.replyRequestId, replyCid: cand.replyCid },
      ))
      // 极短回复("嗯嗯"/"晚安"这种)不按内容判重，免得把角色真的连说两句一样的话误杀掉
      || (c.length >= 6
        && !(cand.replyRequestId && m.replyRequestId && cand.replyRequestId !== m.replyRequestId)
        && !(cand.replyCid && m.replyCid && cand.replyCid !== m.replyCid)
        && (!lastUserTs || m.timestamp >= lastUserTs) // 已存在的同内容回复在用户最新消息之前=旧轮的话，新来的这条是真回答
        && (m.content || '').trim().slice(0, 300) === snip && Math.abs(m.timestamp - cand.timestamp) < 10 * 60 * 1000)
    ));
}
// 一八五批·看门狗落地指纹账本：看门狗落地的回复拿不到cid(result事件没到它才出手)，重连认领同一条时
// cid账本拦不住；而认领路的lastUserTs闸(为放行真复述)恰好会放过这种重放→重复气泡。看门狗落地时记
// 内容指纹，认领路先查这本——命中=同一条完成，直接跳过(cid会照常入账)。上限40条防涨(认领包本身10分钟TTL)。
const watchdogLandedFp = new Set<string>();
// 一八七批·指纹带作用域：只按内容判会跨角色误杀("在的"这种短语A看门狗落过,B真说了会被丢)；
// 再带上全文长度,防两条前300字相同的长回复被并成一条。
const wdFp = (aiId: string | undefined, roomId: string | null | undefined, s: string) =>
  `${aiId || 'companion'}|${roomId || ''}|${(s || '').length}|${(s || '').trim().slice(0, 300)}`;
function noteWatchdogLanded(aiId: string | undefined, roomId: string | null | undefined, content: string): void {
  if (watchdogLandedFp.size >= 40) watchdogLandedFp.clear();
  const fp = wdFp(aiId, roomId, content);
  if (content) watchdogLandedFp.add(fp);
}

// 二五一批·治群聊"消息被撤回"(用户0719目击Claude成员第二轮计划消失)：把一个还没结算的流式槽的
// 已显示内容落成正式消息(与看门狗同口径：剥协议进显示、[心理:]进思考框、判重防重复)，然后清槽。
// 用在两处以前**直接删槽**的地方——群聊收尾清扫、同成员下一轮重建槽：那两处删的是"90秒轮次超时被
// 放行但result还没到"的槽，内容用户已经看在眼里，一删就像被撤回（收尾清扫还恰好抢在95秒看门狗落地之前）。
async function landSlotThenDrop(key: string): Promise<boolean> {
  flushStreamDeltas(); // 先把缓冲里最后一批增量落进槽，别丢字
  const slot = useChatStore.getState().streams[key];
  if (!slot) return true;
  const prepared = slot.gameAssistantMode ? true : prepareStructuredDiaryReply(slot.aiId, slot.content || '',
    { requestId: slot.requestId, roomId: slot.roomId ?? null });
  if (prepared !== true && !(await prepared)) return false;
  if (useChatStore.getState().streams[key] !== slot) return false;
  deltaBuf.delete(key);
  const now = Date.now();
  const rawBody = (slot.content || '').trim();
  // 收尾清扫也可能是这轮唯一拿到完整正文的路径。先跑一次旁路结算，
  // 让明确的记忆包络不会只被显示层隐藏而漏写；record 模式不重放出发类动作。
  const settled = rawBody
    ? settleSideRecordProtocols(slot.aiId, rawBody, {
        requestId: slot.requestId,
        roomId: slot.roomId,
        features: 'record',
        gameAssistantMode: slot.gameAssistantMode,
      })
    : { text: '', traces: [] as string[] };
  useChatStore.setState((s) => {
    const streams = { ...s.streams }; delete streams[key];
    const body = settled.text;
    if (!body) return { streams };
    const inner = extractInnerVoicePreservingArtifacts(body);
    const content = guardStickerLibraryText(slot.aiId, cleanAssistantVisibleText(body, slot.aiId));
    const id = slot.messageId || `stuck-${now}-${key}`;
    if (!content || s.messages.some((m) => m.id === id)
      || isDupAssistantMsg(s.messages, { content, aiId: slot.aiId, roomId: slot.roomId, timestamp: now }, lastUserTsOf(s.messages, slot.aiId, slot.roomId))) {
      return { streams };
    }
    // truncated标记(自审探子·二五二批)：这条没等到result就落地，可能是半截——完整版之后回来时认标记原地升级。
    const m: Message = { id, role: 'assistant', content, thinking: slot.thinking || undefined, innerVoice: inner.innerVoice || undefined, timestamp: now, aiId: slot.aiId, roomId: slot.roomId || undefined, truncated: true, capabilityTraces: settled.traces.length ? settled.traces.slice(0, 3) : undefined };
    cacheSet('messages', id, m);
    noteWatchdogLanded(slot.aiId, slot.roomId, content); // 没有cid，记指纹防重连认领再落一遍(同看门狗)
    return { streams, messages: [...s.messages, m] };
  });
  clearPending(key);
  return true;
}

// 二五一批·群聊迟到result落地(和上面landSlotThenDrop配套)：轮次被超时放行、槽已没了(或已被新一轮占用)
// 之后完整result才到——落成该成员自己的消息；若刚才已落过它流到一半的**前缀**，用完整版原地升级(截断→补全)。
function landLateGroupResult(aiIdX: string, roomIdX: string, lateRaw: string, cid?: string, requestId?: string, chatSurface?: unknown, usage?: unknown): void {
  // 一五三〇批：迟到完整包先补记录类结算——群聊超时放行后补到的 [日记:][记住:][待办:] 以前只被
  // 显示清洗剥掉、从不写库。幂等账本（cid优先）防重放双写；record 模式绝不发车出发/可重复类动作。
  // 协议-only 的迟到包结算后会剩下动作回执行（“（去写了篇日记）”），照常落气泡=用户有感知。
  const gameAssistantMode = recoveredGameAssistantMode(chatSurface, aiIdX, roomIdX);
  const settledLate = lateRaw ? settleSideRecordProtocols(aiIdX, lateRaw, { cid, requestId, roomId: roomIdX, features: 'record', gameAssistantMode }) : { text: '', traces: [] };
  const late = lateRaw ? recoveredAssistantVisibleText(settledLate.text, aiIdX, gameAssistantMode) : '';
  if (!late) return;
  // 旁听收起(自审探子·二五二批)：迟到路以前绕过了主结算路的旁听过滤——纯"旁听"照常静默收起，不落气泡。
  if (/^[（(【\[]?\s*旁听\s*[）)】\]]?[。.…~～]*$/.test(late.trim()) && late.trim().length <= 10) { markCidLanded(cid); return; }
  markCidLanded(cid);
  const partial = findTruncatedPartial(aiIdX, roomIdX, late, requestId, cid);
  if (partial) {
    const upgraded = {
      ...partial,
      content: late,
      truncated: undefined,
      replyRequestId: String(requestId || '').trim() || undefined,
      replyCid: String(cid || '').trim() || undefined,
      capabilityTraces: settledLate.traces.length ? settledLate.traces.slice(0, 3) : partial.capabilityTraces, // 一五三〇批
      ...messageUsageFields(usage), // 一〇二六：迟到 result 同样带 usage，原地升级也补上本条用量
    };
    useChatStore.setState((s) => ({ messages: s.messages.map((m) => (m.id === partial.id ? upgraded : m)) }));
    if (typeof noteChatReplyCommitted === 'function') noteChatReplyCommitted(requestId, cid);
    cacheSet('messages', partial.id, upgraded);
  } else if (!isDupAssistantMsg(useChatStore.getState().messages, { content: late, aiId: aiIdX, roomId: roomIdX, timestamp: Date.now() }, lastUserTsOf(useChatStore.getState().messages, aiIdX, roomIdX))) {
    const now = Date.now();
    const lateMsg: Message = {
      id: canonicalReplyMessageId({ requestId, cid, timestamp: now }, `late-${now}-${aiIdX}`),
      role: 'assistant',
      content: late,
      timestamp: now,
      aiId: aiIdX,
      roomId: roomIdX || undefined,
      replyRequestId: String(requestId || '').trim() || undefined,
      replyCid: String(cid || '').trim() || undefined,
      capabilityTraces: settledLate.traces.length ? settledLate.traces.slice(0, 3) : undefined, // 一五三〇批
      ...messageUsageFields(usage), // 一〇二六：迟到 result 同样带 usage，照样显示本条用量
    };
    markFreshPush(lateMsg.id);
    useChatStore.setState((s) => ({ messages: [...s.messages, lateMsg] }));
    if (typeof noteChatReplyCommitted === 'function') noteChatReplyCommitted(requestId, cid);
    cacheSet('messages', lateMsg.id, lateMsg);
  }
}

// 二五二批·自审探子修正：升级判据从"strip后显示串前缀比对"换成认 truncated 标记——
// 断流断在协议标签/元叙述行中间时，半截和完整串各自strip的结果不保前缀关系，旧判据会漏配
// (半截+完整落成两条重复)。二五三批·再修正(自审二轮)：光认标记会跨轮误配——上一轮的半截若始终没等来
// 完整版，标记一直挂着，下一轮的迟到result会把它整个覆盖成新内容(串轮丢消息)。改成标记 AND 内容弱相关：
// 归一化后前缀关系、或半截的字符二元组≥60%出现在完整版里(同一轮的半截天然满足，跨轮的两段话满足不了)。
const normForMatch = (s: string) => String(s || '').toLowerCase().replace(/[\s，。、！？!?.,;；:：""''（）()\[\]【】…~～\-—_·]/g, '').slice(0, 600);
function looksLikePartialOf(part: string, full: string): boolean {
  const p = normForMatch(part); const f = normForMatch(full);
  if (p.length < 6 || !f) return false;
  // 二五四批·自审收紧：短串(＜20字)只认严格前缀——口头禅/固定开场白这类重复短回复，
  // 二元组重合太容易过60%，会把无关的老半截误当本轮目标被整段覆盖。
  if (p.length < 20) return f.startsWith(p) || p.startsWith(f);
  if (f.startsWith(p.slice(0, 60)) || p.startsWith(f.slice(0, 60))) return true;
  const grams = new Set<string>();
  for (let i = 0; i < f.length - 1; i++) grams.add(f.slice(i, i + 2));
  let hit = 0; const total = Math.max(1, p.length - 1);
  for (let i = 0; i < p.length - 1; i++) if (grams.has(p.slice(i, i + 2))) hit++;
  return hit / total >= 0.6 && hit >= 12; // 绝对命中下限：防超短样本凑比例
}
function findTruncatedPartial(aiIdX: string, roomIdX: string | null, late: string, requestId?: unknown, cid?: unknown): Message | undefined {
  const request = String(requestId || '').trim(), completedCid = String(cid || '').trim();
  const msgs = useChatStore.getState().messages;
  const cand = [...msgs].reverse().filter((m) => m.role === 'assistant'
    && (m.roomId || null) === (roomIdX || null) && (m.aiId || 'companion') === aiIdX
    && !(m.replyRequestId && m.replyRequestId !== request)
    && !(m.recoveryRequestId && m.recoveryRequestId !== request)
    && !(m.replyCid && m.replyCid !== completedCid)
    && Date.now() - m.timestamp < 10 * 60000
    && typeof m.content === 'string' && m.content.trim().length >= 20);
  // 标记路不比长度(完整result是权威版本)，但必须过内容弱相关护栏(防跨轮误配)。
  return cand.find((m) => m.truncated && looksLikePartialOf(m.content, late))
    || cand.find((m) => late.length > m.content.trim().length && late.startsWith(m.content.trim()));
}

// 该会话(单聊按aiId/群聊按roomId)里用户最新一条消息的时间——给上面的 lastUserTs 用。
function lastUserTsOf(list: Message[], aiId?: string, roomId?: string | null): number {
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    if (m.role !== 'user') continue;
    if ((m.roomId || null) !== (roomId || null)) continue;
    if (!roomId && (m.aiId || 'companion') !== (aiId || 'companion')) continue;
    return m.timestamp;
  }
  return 0;
}

// ── 已落地回复编号账本（一七六批·治"切回前端后回复出现相同的两遍"）──
// 服务器给每条完成的回复发唯一编号(result事件的event.cid / 重连认领lastCompletedList[].cid)；
// 结算路处理过、或认领路落过的编号记进账本(localStorage持久化防刷新丢账)，重连整包再送来同一条直接跳过。
// 旧防线(时间戳5秒窗+内容前300字比对)依赖手机和服务器时钟一致、依赖两条落地路剥协议结果逐字一致——
// 任一不成立就漏成重复气泡；这本账不依赖任何比对，是硬去重。旧后端没有cid时自动退回旧防线，两头兼容。
const LANDED_CID_KEY = 'landed-reply-cids-v1';
const landedCidList: string[] = (() => {
  try { const v = JSON.parse(localStorage.getItem(LANDED_CID_KEY) || '[]'); return Array.isArray(v) ? v.slice(-200) : []; } catch { return []; }
})();
const landedCidSet = new Set<string>(landedCidList);
function markCidLanded(cid?: string | null): void {
  if (!cid || landedCidSet.has(cid)) return;
  landedCidSet.add(cid);
  landedCidList.push(cid);
  while (landedCidList.length > 200) { const old = landedCidList.shift(); if (old) landedCidSet.delete(old); }
  try { localStorage.setItem(LANDED_CID_KEY, JSON.stringify(landedCidList)); } catch { /* 存不下也不影响本会话内去重 */ }
}

// 三四七批·完成包的第二身份：同一个客户端请求即使因极端桥接/重连竞态拿到了两个不同cid，
// requestId仍然不变。HTTP抢收、connected整包和实时result必须共用这本“谁先认领谁处理”的账；
// 不能各自只在落地后补记，否则两条同步路径都可能先判“没见过”再各加一条。
const LANDED_REQUEST_KEY = 'landed-reply-request-ids-v1';
const landedRequestList: string[] = (() => {
  try { const v = JSON.parse(localStorage.getItem(LANDED_REQUEST_KEY) || '[]'); return Array.isArray(v) ? v.slice(-240) : []; } catch { return []; }
})();
const landedRequestSet = new Set<string>(landedRequestList);
function markRequestLanded(requestId?: string | null): void {
  const id = String(requestId || '').trim();
  if (!id || landedRequestSet.has(id)) return;
  landedRequestSet.add(id);
  landedRequestList.push(id);
  while (landedRequestList.length > 240) {
    const old = landedRequestList.shift();
    if (old) landedRequestSet.delete(old);
  }
  try { localStorage.setItem(LANDED_REQUEST_KEY, JSON.stringify(landedRequestList)); } catch { /* 运行期Set仍可去重 */ }
}

// 三四二批·动作编号必须和“回复看过”分账：旧恢复路径会把协议-only完成包剥空后仍记进
// LANDED_CID_KEY，实际上农场/钓鱼根本没发车。若继续只看旧账，已付费的那条永远无法补执行；
// 若完全无视旧账，又会让真正执行过的动作在每次重连时重跑。单独持久化动作cid，旧误账可自动
// 补一次，补过后严格去重。农场自身的requestId幂等仍是第二道保险。
const HANDLED_ACTION_CID_KEY = 'handled-action-reply-cids-v1';
const handledActionCidList: string[] = (() => {
  try { const v = JSON.parse(localStorage.getItem(HANDLED_ACTION_CID_KEY) || '[]'); return Array.isArray(v) ? v.slice(-200) : []; } catch { return []; }
})();
const handledActionCidSet = new Set<string>(handledActionCidList);
function markActionCidHandled(cid?: string | null): void {
  if (!cid || handledActionCidSet.has(cid)) return;
  handledActionCidSet.add(cid);
  handledActionCidList.push(cid);
  while (handledActionCidList.length > 200) { const old = handledActionCidList.shift(); if (old) handledActionCidSet.delete(old); }
  try { localStorage.setItem(HANDLED_ACTION_CID_KEY, JSON.stringify(handledActionCidList)); } catch { /* 仍有运行期Set兜底 */ }
}

const HANDLED_ACTION_REQUEST_KEY = 'handled-action-reply-request-ids-v1';
const handledActionRequestList: string[] = (() => {
  try { const v = JSON.parse(localStorage.getItem(HANDLED_ACTION_REQUEST_KEY) || '[]'); return Array.isArray(v) ? v.slice(-200) : []; } catch { return []; }
})();
const handledActionRequestSet = new Set<string>(handledActionRequestList);
function markActionRequestHandled(requestId?: string | null): void {
  const id = String(requestId || '').trim();
  if (!id || handledActionRequestSet.has(id)) return;
  handledActionRequestSet.add(id);
  handledActionRequestList.push(id);
  while (handledActionRequestList.length > 200) {
    const old = handledActionRequestList.shift();
    if (old) handledActionRequestSet.delete(old);
  }
  try { localStorage.setItem(HANDLED_ACTION_REQUEST_KEY, JSON.stringify(handledActionRequestList)); } catch { /* 运行期Set仍可去重 */ }
}

/**
 * 原子认领一个“完成回复”的处理权。JS单线程下先查再同步入Set，HTTP/WS/重连三条入口只能有一个赢家。
 * 动作回复沿用独立动作账：旧版本曾把动作cid误记为“看过”却没执行，因此这种旧账仍允许补执行一次；
 * 新版本同时记requestId，极端情况下同一请求出现不同cid也不会重复发车。
 */
function claimCompletedReply(cid?: string | null, requestId?: string | null, hasRepeatableAction = false): boolean {
  return claimCompletedReplyIdentity(replyClaimLedger, cid, requestId, hasRepeatableAction);
}

const replyClaimLedger: ReplyClaimLedger = {
  hasLandedCid: (id) => landedCidSet.has(id),
  hasLandedRequest: (id) => landedRequestSet.has(id),
  hasHandledActionCid: (id) => handledActionCidSet.has(id),
  hasHandledActionRequest: (id) => handledActionRequestSet.has(id),
  markLandedCid: markCidLanded,
  markLandedRequest: markRequestLanded,
  markHandledActionCid: markActionCidHandled,
  markHandledActionRequest: markActionRequestHandled,
};

const conversationHistoryLoads = new Map<string, Promise<void>>();
const conversationEarlierLoads = new Map<string, Promise<number>>();
const conversationHistoryEpoch = new Map<string, number>();
// The raw cache page can be entirely filtered by an authority tombstone.
// Keep its actual oldest timestamp separately from the visible timeline.
const conversationHistoryDiskBefore = new Map<string, number>();
const historyStateKey = (aiId: string, roomId?: string | null) => roomId ? `room:${roomId}` : `solo:${aiId || 'companion'}`;
const invalidateConversationHistory = (key: string, cleared = false) => {
  conversationHistoryEpoch.set(key, (conversationHistoryEpoch.get(key) || 0) + 1);
  if (cleared) conversationHistoryDiskBefore.delete(key);
};
const historyScope = (aiId: string, roomId?: string | null) => roomId ? { roomId } : { aiId: aiId || 'companion' };
const messageMatchesHistoryScope = (message: Message, aiId: string, roomId?: string | null) => roomId
  ? message.roomId === roomId
  : !message.roomId && (message.aiId || 'companion') === (aiId || 'companion');

/** 合并一小页磁盘历史；只清真正重复的副本，不会扫描或搬运整座消息库。 */
function mergeCachedMessageRows(current: Message[], cached: Message[], wash: boolean): Message[] {
  const byId = new Map<string, Message>();
  for (const message of cached) byId.set(message.id, message);
  // 内存里可能已有刚恢复/刚发送的新版本，同 id 时以内存为准。
  for (const message of current) byId.set(message.id, message);
  const forgottenAliases = [...byId.values()].filter(message => message.role === 'assistant'
    && privateReplyWasForgotten(message.aiId || 'companion', message.roomId, message.replyCid));
  for (const message of forgottenAliases) byId.delete(message.id);
  if (forgottenAliases.length) void cacheDeleteForgottenPrivateReplies(forgottenAliases).catch(() => {});
  const mergedById = [...byId.values()].sort((a, b) => a.timestamp - b.timestamp);
  const collapsed = collapseReplyIdentityDuplicates(mergedById);
  for (const id of collapsed.removedIds) void cacheDelete('messages', id).catch(() => {});
  for (const message of collapsed.updatedMessages) void cacheSet('messages', message.id, message, () =>
    !privateReplyWasForgotten(message.aiId || 'companion', message.roomId, message.replyCid)).catch(() => {});
  if (!wash) return collapsed.messages;

  // 冷启动最近页顺手清历史遗留的重复回复。分页加载不做跨页模糊删重，避免误伤很早以前的相似短句。
  const lastSeen = new Map<string, number>();
  const userTurnByScope = new Map<string, number>();
  const kept: Message[] = [];
  for (const message of collapsed.messages) {
    const scope = message.roomId ? `room:${message.roomId}` : `solo:${message.aiId || 'companion'}`;
    if (message.role === 'user') userTurnByScope.set(scope, (userTurnByScope.get(scope) || 0) + 1);
    if (message.role === 'assistant' && message.content) {
      const normalized = stripProtocols(message.content).replace(/\s+/g, '');
      if (normalized && normalized.length >= 6) {
        const duplicateKey = `${scope}|turn:${userTurnByScope.get(scope) || 0}|${normalized.slice(0, 240)}`;
        const previousAt = lastSeen.get(duplicateKey);
        if (previousAt != null && message.timestamp - previousAt < 10 * 60 * 1000) {
          void cacheDelete('messages', message.id).catch(() => {});
          continue;
        }
        lastSeen.set(duplicateKey, message.timestamp);
      }
    }
    kept.push(message);
  }
  return kept;
}

interface ChatState {
  messages: Message[];
  historyHasEarlier: Record<string, boolean>; // 正文仍在 IndexedDB；这里只记当前会话是否还有更早一页
  historyReady: Record<string, boolean>;
  streams: Record<string, StreamSlot>; // key=streamKey → 该会话的实时流式内容(每个会话独立，支持并行)
  liveFlow: LiveFlowMap; // 〇九一一批·回合流程提示(整理记忆/开新窗口)：事件流驱动、幂等、不写聊天/记忆
  isConnected: boolean;
  sessionId: string | null;
  tokenUsage: TokenUsageEntry[];
  isStartupPhase: boolean;

  init: () => void;
  sendMessage: (text: string, images?: string[], opts?: { presetMsg?: Message; forAiId?: string; chatSurface?: PrivateChatSurface; holdManualResend?: boolean; fromOutbox?: true }) => void;
  queueSend: (text: string, images?: string[], forAiId?: string, chatSurface?: PrivateChatSurface) => void; // 一四一批·排队发送：TA正在回话时点发→消息立刻上屏，通道一空自动发出
  queueGroupSend: (roomId: string, text: string, images?: string[]) => void; // 一七一批：群聊断线也先上屏排队，连上自动发
  queueSilent: (text: string, roomId?: string, forAiId?: string, chatSurface?: ChatSurface) => void; // 一七一批：断线时空发送（继续）也不丢
  sendGroupMessage: (roomId: string, text: string, images?: string[], opts?: { presetMsg?: Message; fixedPendingUser?: boolean; chatSurface?: GroupChatSurface }) => void;
  sendSilent: (text: string, roomId?: string, forAiId?: string, chatSurface?: ChatSurface) => void; // 静默发送(气泡隐藏)：单聊按当前角色通道路由；传 roomId=群聊静默续写；forAiId/场景供断线重放
  runSearchContinuation: (aiId: string, query: string, sourceRequestId?: string) => Promise<void>; // ⑩联网降级二趟：查完据结果让角色再回一次(仅单聊)
  runMemoryLookupContinuation: (aiId: string, directive: MemoryLookupDirective, draft: string, sourceRequestId?: string) => Promise<void>; // 一〇一六批：角色写了 [查记忆:] → 查完把材料递回去让ta再回一次(仅单聊，每条消息≤2次)
  runHiddenContinuation: (aiId: string, envText: string, opts?: { suppressFishingActions?: boolean; suppressFarmingActions?: boolean; requestId?: string; requireIdle?: boolean; wearableOriginal?: WearableOriginalReference }) => Promise<boolean>; // 通用"隐藏续写"——只供联网结果、世界行动结算等明确功能回程，不再供普通聊天自动连发；requireIdle=角色私聊在途时按"未离机"返回 false（塔罗等用户随时触发的入口）
  interrupt: (key?: string) => void; // 打断某个会话的流(不传则打断全部)
  forceUnstick: () => void; // 一键强制结束卡顿：硬复位所有流式/等待状态 + 通知后端abort
  clearDisplay: () => void;
  /** @deprecated UI 已由 restartRoleData 取代；保留兼容旧内部调用。 */
  deleteAllRoleData: (aiId?: string) => Promise<void>;
  restartRoleData: (aiId?: string) => Promise<{ openingRestored: boolean }>; // 恢复成刚导入：清角色数据，但保留配置与开场白
  clearRoomChat: (roomId: string) => void; // 清某群聊的本地聊天记录
  pushRemoteUserMessage: (aiId: string, content: string, sourceTimestamp?: number, sourceIdentity?: string) => void; // Minecraft/其它可信设备带回的用户原话，只落同一私聊，不另起模型轮
  pushAssistantMessage: (aiId: string, content: string, roomId?: string, allowDuplicate?: boolean, asReceipt?: boolean, images?: string[], sourceTimestamp?: number, sourceIdentity?: string, usage?: unknown) => void; // 把角色主动写的一条内容直接落进聊天框；sourceIdentity把云端同一投递固定绑定到同一消息；usage 一〇二六：relay-complete 直回的上游用量（有就随消息落库，气泡小字显示本条总 token）
  generateImage: (prompt: string, aiId?: string) => Promise<{ ok: boolean; msg?: string }>; // 聊天里"画图"：用生图服务出图，作为角色消息落进聊天
  deleteMessage: (id: string) => Promise<{ ok: boolean; msg: string; removed?: number }>; // 单条权威消除：前端/服务器备份/统一记忆/恢复包
  editMessage: (id: string, content: string) => Promise<boolean>; // 改写单条消息正文(内存+本地IndexedDB)；内存没有的老消息(搜索命中)回退改IDB原件；false=两边都没找到
  rollbackTo: (id: string) => Promise<{ ok: boolean; msg: string; removed?: number }>; // 权威回溯：同会话目标及其后全部消除
  importMessages: (msgs: Message[]) => number; // 导入一批聊天消息(按 id 去重合并到本地)，返回真正新增的条数。用于"导入该角色记录"
  importMessagesDurably: (msgs: unknown[]) => Promise<DurableMessageRestoreResult>; // 先原子落盘并精确回读，再更新内存/显示成功
  newSession: (opts?: { ombreSave?: boolean; ombreRead?: boolean; boardSave?: boolean; boardRead?: boolean; aiId?: string; summaryRequested?: boolean }) => Promise<{
    ok: boolean; msg: string; requestId?: string; sourceConversationKey?: string; targetConversationKey?: string;
  }>;
  loadCache: () => Promise<void>;
  ensureConversationHistory: (aiId: string, roomId?: string | null) => Promise<void>;
  loadEarlierHistory: (aiId: string, roomId?: string | null) => Promise<number>;
  distillNow: () => Promise<{ ok: boolean; msg: string; busy?: boolean }>; // 手动：立即整理(蒸馏写回)当前角色记忆
  checkpointWindowHandoff: (aiId?: string) => Promise<{ ok: boolean; msg: string; handoff?: string; sourceConversationKey?: string }>; // 手动开窗：零模型原文检查点＋即时交接
  summarizeWindowHandoff: (input: { aiId: string; handoff: string; requestId: string; sourceConversationKey: string; targetConversationKey: string }) => Promise<{ ok: boolean; msg: string; sendReady: boolean; releaseMessage: string }>;
  foldNow: () => Promise<{ ok: boolean; msg: string }>;    // 手动：立即二次折叠当前角色记忆
  ageCompressNow: () => Promise<{ ok: boolean; msg: string }>; // 手动：立即老化压缩(越老压得越狠)当前角色记忆
}

/**
 * 给某个角色(走 B/API 通道时)拼"系统提示" = 人格 + 该角色自己的近期记忆。
 *
 * 省 token 关键：系统提示**按角色缓存、一段时间内保持不变**。
 *  - 同一会话里反复发消息时复用同一份系统提示 → API 端的 prompt 缓存能命中前缀，省钱；
 *  - 不会每条消息都去查一次数据库、也不会每次都换内容导致缓存失效。
 *  - 只有缓存过期(默认15分钟)或开新窗口时才重建，刷新到最新记忆。
 * 记忆按 role.id 取（ai_id 命名空间）——不同角色记忆分开；同一角色无论订阅还是 API 都读同一份。
 */
// 五六一批：稳定前缀必须至少跨过一个Claude五小时额度窗口。旧的一小时TTL会让V2记忆的
// retention/activation排序每小时重选一次Top12；即使没有改人设，也会让稳定前缀频繁变化。
// 桥接现在会在原session热更新而不再擅自换窗；这里仍把变化频率压低，尽量保住缓存命中。
// 相关新记忆本来就由L4动态检索即时带出，因此把L1慢层
// 固定五小时不会让TA失忆；手动改人设/身份书/核心记忆及“开新窗口”仍会显式失效并立即刷新。
const ROLE_PROMPT_TTL_MS = 5 * 60 * 60 * 1000;
// 稳定层本次没读全（核心/自评读取失败或超时，且没有完整检查过的旧快照可沿用）时，缺段提示只短暂复用，
// 到期后下一次装配重新读取，不把缺记忆版冻结五小时。这不是重发：只影响下一条消息派发前的装配。
const ROLE_PROMPT_INCOMPLETE_RETRY_MS = 60 * 1000;
// presetText / stableWorldbookText：酒馆慢层也吃同一份稳定前缀缓存；保存、切换或内容真变化只刷新提示词，
// 不能借此更换底层会话。Claude在原session热更新，GPT等既有上下文／轮数规则自然换窗后接管新版本。
const rolePromptCache = new Map<string, {
  prompt: string;
  composition?: CompositionSection;
  builtAt: number;
  /** 一〇二六批：本份稳定前缀里时钟宏使用过的快照时刻（ms）。缓存命中期内冻结——
   * 同一对话连续多轮、多次快路径比对都要逐字节复现同一份文本；真重建才换快照。 */
  macroNow?: number;
  /** 变量读宏的快照（与 macroNow 同生命周期）。stat_data/全局变量每轮会被回复改写，
   * 稳定层若实时读会逐轮换字节、整包重写缓存；命中期内冻结，真重建才取新值。 */
  macroVars?: Record<string, unknown>;
  macroGlobalVars?: Record<string, unknown>;
  core: Set<string>;
  presetText?: string;
  stableWorldbookText?: string;
  identityKey: string;
  capabilityKey: string;
  globalGeneration: number;
  roleGeneration: number;
  /** 稳定层未完整（无 checkedAt）：只在 ROLE_PROMPT_INCOMPLETE_RETRY_MS 内命中。 */
  stableIncomplete?: boolean;
}>();
let rolePromptGlobalGeneration = 0;
const rolePromptGenerations = new Map<string, number>();
const STABLE_ROLE_LAYER_PREFIX = 'pgy-stable-role-layer-v1:';
let stableRoleLayerGlobalGeneration = 0;
const stableRoleLayerGenerations = new Map<string, number>();

/**
 * 一〇二六批·稳定层酒馆宏上下文：人设/预设/常驻世界书共用。
 * · now=缓存项自己的快照时刻（rolePromptCache.macroNow）——同一对话连续两轮逐字节相同；
 * · pick/random/roll 按 seedKey(=role.id)+宏位置定种子，重建不换结果；
 * · 变量读 stat_data 快照（卡字段来自 gameAssistant.source）；写宏只改内存副本不落盘。
 * 易变宏若写进稳定层（如卡里 {{time}}）最多随一次真实重建冻结，绝不逐轮漂移。
 */
function stableMacroVarSnapshot(role: Role, cached?: { macroVars?: Record<string, unknown>; macroGlobalVars?: Record<string, unknown> }): { vars: Record<string, unknown>; globalVars: Record<string, unknown> } {
  const clone = (v: unknown) => JSON.parse(JSON.stringify(v ?? {})) as Record<string, unknown>;
  return cached?.macroVars && cached?.macroGlobalVars
    ? { vars: clone(cached.macroVars), globalVars: clone(cached.macroGlobalVars) }
    : { vars: clone(readGameAssistantVariables(role.id, role.gameAssistant?.initialVariables)), globalVars: clone(readTavernGlobalVars()) };
}

function roleStableTavernMacros(role: Role, app: ReturnType<typeof useAppStore.getState>, macroNow: number, varSnapshot?: { vars: Record<string, unknown>; globalVars: Record<string, unknown> }): TavernMacroContext {
  const src = role.gameAssistant?.source;
  const up = app.userProfile;
  return {
    user: up?.name?.trim() || '用户',
    char: role.name,
    description: src?.description,
    personality: src?.personality,
    scenario: src?.scenario,
    mesExamples: src?.mesExample,
    systemPrompt: src?.systemPrompt,
    original: '',
    personaDesc: [up?.bio, up?.additionalNotes].filter((s) => s && s.trim()).join('\n') || undefined,
    now: macroNow,
    seedKey: role.id,
    ...(varSnapshot ?? stableMacroVarSnapshot(role)),
  };
}

/**
 * 一〇二六批·动态尾宏上下文：本轮真实时刻/真随机，lastMessage 族与 idle_duration 按 conv 快照，
 * 变量写宏经 persist 落盘（写只发生在动态层）。
 */
function roleDynamicTavernMacros(role: Role, app: ReturnType<typeof useAppStore.getState>, input: string, conv: Message[], seedKey: string): TavernMacroContext {
  const src = role.gameAssistant?.source;
  const up = app.userProfile;
  const lastMsg = conv[conv.length - 1];
  const lastUserMsg = [...conv].reverse().find((m) => m.role === 'user');
  const lastCharMsg = [...conv].reverse().find((m) => m.role === 'assistant');
  return {
    user: up?.name?.trim() || '用户',
    char: role.name,
    description: src?.description,
    personality: src?.personality,
    scenario: src?.scenario,
    mesExamples: src?.mesExample,
    systemPrompt: src?.systemPrompt,
    personaDesc: [up?.bio, up?.additionalNotes].filter((s) => s && s.trim()).join('\n') || undefined,
    input,
    lastMessage: typeof lastMsg?.content === 'string' ? lastMsg.content : undefined,
    lastUserMessage: typeof lastUserMsg?.content === 'string' ? lastUserMsg.content : undefined,
    lastCharMessage: typeof lastCharMsg?.content === 'string' ? lastCharMsg.content : undefined,
    lastMessageId: conv.length - 1,
    idleDurationMs: lastUserMsg?.timestamp ? Math.max(0, Date.now() - lastUserMsg.timestamp) : undefined,
    now: Date.now(),
    seedKey,
    vars: readGameAssistantVariables(role.id, role.gameAssistant?.initialVariables),
    globalVars: readTavernGlobalVars(),
    persistVars: (next) => { writeGameAssistantVariables(role.id, next); },
    persistGlobalVars: (next) => { writeTavernGlobalVars(next); },
  };
}

/** 极简专属开关只在当前是极简时读取；其它模式拿到 null，稳定层内容与缓存键一字不变。 */
function minimalStableSwitches(role: Role): Required<MinimalProfileSwitches> | null {
  return role.quotaMode === 'minimal' ? resolveMinimalProfileSwitches(role) : null;
}

function minimalIdentityKeySuffix(switches: Required<MinimalProfileSwitches> | null): string {
  return switches
    ? `\u0000minimal:${Number(switches.emotionManualOn)}${Number(switches.stableWorldbookOn)}${Number(switches.identityWorldbookOn)}`
    : '';
}

function currentCachedRolePrompt(role: Role): string | undefined {
  const cached = rolePromptCache.get(role.id);
  if (!cached || cached.globalGeneration !== rolePromptGlobalGeneration
    || cached.roleGeneration !== (rolePromptGenerations.get(role.id) || 0)
    || Date.now() - cached.builtAt >= ROLE_PROMPT_TTL_MS
    || (cached.stableIncomplete && Date.now() - cached.builtAt >= ROLE_PROMPT_INCOMPLETE_RETRY_MS)) return undefined;
  const app = useAppStore.getState();
  const macros = roleStableTavernMacros(role, app, cached.macroNow ?? cached.builtAt, stableMacroVarSnapshot(role, cached));
  const preset = role.presetId ? assemblePreset(app.presets.find(p => p.id === role.presetId), macros) || '' : '';
  const minimalSwitches = minimalStableSwitches(role);
  const worldbook = minimalSwitches && !minimalSwitches.stableWorldbookOn
    ? { beforeRole: '', afterRole: '' }
    : assembleStableWorldbook(role.worldbookIds, app.worldbooks, { macros });
  const capability: StableCapabilityContext = {
    roleId: role.id, gameAssistantEnabled: false, innerVoiceEnabled: !!role.innerVoiceEnabled,
    toyEnabled: false, concernsEnabled: !!app.companionConcerns,
    imageEnabled: checkImageService().ok,
  };
  return (cached.presetText || '') === preset
    && (cached.stableWorldbookText || '\u0000') === `${worldbook.beforeRole}\u0000${worldbook.afterRole}`
    && cached.identityKey === `${identityPromptCacheKey(role, app.userProfile)}${minimalIdentityKeySuffix(minimalSwitches)}`
    && cached.capabilityKey === stableCapabilityCacheKey(capability) ? cached.prompt : undefined;
}

function readStableRoleLayer(aiId: string): StableRoleLayerSnapshot | null {
  try {
    return parseStableRoleLayer(localStorage.getItem(`${STABLE_ROLE_LAYER_PREFIX}${aiId}`), aiId);
  } catch {
    return null;
  }
}

function saveStableRoleLayer(snapshot: StableRoleLayerSnapshot): void {
  try {
    const key = `${STABLE_ROLE_LAYER_PREFIX}${snapshot.aiId}`;
    const next = JSON.stringify(snapshot);
    if (localStorage.getItem(key) !== next) localStorage.setItem(key, next);
  } catch { /* 隐私模式/配额满时退回本轮成功数据，不阻塞聊天 */ }
}

async function loadStableRoleLayer(aiId: string, minImportance: number): Promise<StableRoleLayerSnapshot> {
  const globalGeneration = stableRoleLayerGlobalGeneration;
  const roleGeneration = stableRoleLayerGenerations.get(aiId) || 0;
  // 读取发起前的持久化遗忘修订号：别的标签页在读取途中完成遗忘（含本页被挂起后才恢复）会推进它，不依赖时钟。
  const forgetRev = contextForgetRevision(`solo:${aiId}`);
  // 标着更低修订号的快照读于某次遗忘之前且没被清掉：既不走快路径也不当兜底。没有该字段的旧格式照旧处理。
  const stored = readStableRoleLayer(aiId);
  const previous = stored && typeof stored.forgetRev === 'number' && stored.forgetRev < forgetRev ? null : stored;
  // App静态包更新/重载会清空内存Map，但不能顺便把Claude稳定system换一版。沿用最近一次完整
  // 慢层快照，直到五小时自然边界或显式invalidate；动态召回完全不受这道闸影响。
  if (previous?.checkedAt && Date.now() - previous.checkedAt < ROLE_PROMPT_TTL_MS) return previous;
  const [coreLoad, personaLoad] = await Promise.all([
    withDeadline<StableCoreLoad>(
      fetchStableCoreForPrompt(aiId, minImportance, 12),
      6000,
      { source: 'unavailable', v2Available: false, records: [] },
    ),
    withDeadline((async (): Promise<StablePersonaLoad> => {
      try {
        const { data, error } = await supabase.from('companion_state').select('persona_values').eq('ai_id', aiId).maybeSingle();
        // 一一〇六批·慢层保持：有旧自评行可保护时，行不存在（data 为 null）与读失败一样算「读不到」→ ok:false，
        // 保留旧行，否则一次空回包就会把 63 字自评钉没 5 小时。从未有 companion_state 行、也没有旧行的角色（遗留单行表
        // 只有 writePersonaState 会建行）照旧 ok:true/line:''，仍拿 checkedAt 走 5h 快路径，不因此每次重建都重发读。
        // 行存在但没有 ≥2 项显著值（line 为空）才是真实变化，照常清空。
        const missing = data === null || data === undefined;
        const protectOld = !!previous?.persona?.line;
        return {
          ok: !error && !(missing && protectOld),
          line: error || missing ? '' : buildStablePersonaLine((data.persona_values || {}) as Record<string, unknown>),
        };
      } catch {
        return { ok: false, line: '' };
      }
    })(), 6000, { ok: false, line: '' }),
  ]);
  // 遗忘/恢复可能发生在读取途中；旧成功或失败结果都不能把清除前的核心/自评带回来。
  // 仅代数确实变化才重读；每次仍受上面的6秒截止约束，不因普通读取失败循环。
  if (globalGeneration !== stableRoleLayerGlobalGeneration
    || roleGeneration !== (stableRoleLayerGenerations.get(aiId) || 0)
    || forgetRev !== contextForgetRevision(`solo:${aiId}`)) {
    return loadStableRoleLayer(aiId, minImportance);
  }
  const next = resolveStableRoleLayer(aiId, previous, coreLoad, personaLoad, Date.now(), forgetRev);
  saveStableRoleLayer(next);
  return next;
}

/** 身份编辑只重建提示词；只有记忆修正、遗忘或恢复等明确失效才清最后成功慢层。 */
export function invalidateRolePromptCache(roleId?: string, opts?: { preserveStableLayer?: boolean }): void {
  if (roleId) {
    rolePromptCache.delete(roleId);
    rolePromptGenerations.set(roleId, (rolePromptGenerations.get(roleId) || 0) + 1);
    if (opts?.preserveStableLayer) return;
    stableRoleLayerGenerations.set(roleId, (stableRoleLayerGenerations.get(roleId) || 0) + 1);
    try { localStorage.removeItem(`${STABLE_ROLE_LAYER_PREFIX}${roleId}`); } catch { /* ignore */ }
    return;
  }
  rolePromptCache.clear();
  rolePromptGlobalGeneration++;
  rolePromptGenerations.clear();
  if (opts?.preserveStableLayer) return;
  stableRoleLayerGlobalGeneration++;
  stableRoleLayerGenerations.clear();
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(STABLE_ROLE_LAYER_PREFIX)) localStorage.removeItem(key);
    }
  } catch { /* ignore */ }
}

// ===== 省 token：滚动窗口 + 冻结锚点 =====
// 只把"锚点之后"的对话原文发给模型；锚点大部分时间不动(利于中转站前缀缓存)，
// 窗口超过上限才把锚点前移一次(旧消息淡出——重要内容靠记忆库保留)。
// 这样单条消息成本封顶、不会随聊天变长无限涨(防雪球)。
const DEFAULT_KEEP = 30;   // 默认带最近多少条（可被角色的 memoryContextCount 覆盖）
const CLAUDE_OFFICIAL_KEEP = 8; // 官方 Claude 订阅按 5h 窗口计量，靠动态记忆补全，别让原文窗口滚太大
const convAnchorTs = createHistoryAnchorStore(); // 会话key -> 稳定消息锚点
const famLineCache = new Map<string, { line: string; at: number }>(); // 一八三批：群聊"搭话最多"软线索1小时冻结(系统提示字节稳定→缓存命中)。一八七批：>200条清空防无界涨
const CONTEXT_FORGET_REV_PREFIX = 'pgy-context-forget-rev-v1:';
const MEMORY_WRITE_PAUSE_PREFIX = 'pgy-memory-write-pause-v1:';
const contextForgetRevisions = new Map<string, number>();
function contextForgetRevision(scope: string): number {
  let persisted = 0;
  try {
    const value = Number(localStorage.getItem(`${CONTEXT_FORGET_REV_PREFIX}${scope}`) || 0);
    if (Number.isFinite(value) && value >= 0) persisted = value;
  } catch { /* 存储读失败也不能把本页已经发生的消除代际降回零。 */ }
  const revision = Math.max(contextForgetRevisions.get(scope) || 0, persisted);
  contextForgetRevisions.set(scope, revision);
  return revision;
}
/** 只读盘上值，不取本页内存：用来确认修订号确已落盘。读失败按 0（不可信）。 */
function persistedContextForgetRevision(scope: string): number {
  try {
    const value = Number(localStorage.getItem(`${CONTEXT_FORGET_REV_PREFIX}${scope}`) || 0);
    return Number.isFinite(value) && value >= 0 ? value : 0;
  } catch { return 0; }
}
function bumpContextForgetRevision(scope: string): number {
  const next = Math.max(Date.now(), contextForgetRevision(scope) + 1);
  // 先推进本页真值，防止磁盘配额不足时晚到的旧检查点/蒸馏重新保存被消除材料。
  contextForgetRevisions.set(scope, next);
  if (typeof localStorage !== 'undefined') {
    const roles = scope.startsWith('solo:') ? [scope.slice(5)] : scope.startsWith('room:')
      ? useAppStore.getState().rooms.find(room => room.id === scope.slice(5))?.memberIds || [] : [];
    for (const roleId of roles) invalidatePaidDistillClientReceipts(roleId, localStorage);
    try { localStorage.setItem(`${CONTEXT_FORGET_REV_PREFIX}${scope}`, String(next)); } catch { /* 本标签页后续仍会清缓存 */ }
  }
  return next;
}
function memoryWritesPaused(aiId: string): boolean {
  if (typeof localStorage === 'undefined') return false;
  return Number(localStorage.getItem(`${MEMORY_WRITE_PAUSE_PREFIX}${aiId}`) || 0) > Date.now();
}
function pauseMemoryWrites(aiIds: string[], ms = 60_000): void {
  if (typeof localStorage === 'undefined') return;
  const until = Date.now() + ms;
  for (const aiId of [...new Set(aiIds.map(String).filter(Boolean))]) {
    invalidatePaidDistillClientReceipts(aiId, localStorage);
    try { localStorage.setItem(`${MEMORY_WRITE_PAUSE_PREFIX}${aiId}`, String(until)); } catch { /* 后端权威删除仍继续 */ }
  }
}
const CHANNEL_SESSION_KEY = 'fall-channel-session-key';
let roleAuthorityReady = false;
let roleAuthoritySync = 0;
let roleAuthorityVersion = -1;
let roleAuthorityAcceptedVersion = -1;
let roleAuthorityConnectionEpoch = -1;
const appliedForgottenIds = new Set<string>();
const forgetLedgerAtPageStart = readAppliedForgetLedger(typeof localStorage === 'undefined' ? null : localStorage);
const recoveringForgetOperations = new Set<string>();
async function recoverRoleSessionForget(operation: any): Promise<void> {
  const operationId = String(operation?.operationId || '');
  if (!/^[a-f0-9]{24}$/.test(operationId) || recoveringForgetOperations.has(operationId)) return;
  recoveringForgetOperations.add(operationId);
  const aiId = Array.isArray(operation.roleIds) ? operation.roleIds[0] : '';
  const activityId = `forget-recovery-${operationId}`;
  useActivityStore.getState().beginLocal({ id: activityId, aiId, kind: 'memory', title: '接回消息消除',
    stage: '正在继续已确认的消除', detail: '沿用同一事务，不调用模型；其他角色可以继续聊天。' });
  try {
    const response = await fetch('/api/chat/forget', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ operationId }),
      signal: AbortSignal.timeout(180_000),
    });
    const result = await response.json();
    if (!response.ok || !result.ok || !await syncRoleSessionAuthority(result)) throw new Error('forget-recovery-incomplete');
    useActivityStore.getState().finishLocal(activityId, 'completed', '已确认消除并接回该角色窗口。');
    setTimeout(flushOutbox, 300);
  } catch {
    useActivityStore.getState().finishLocal(activityId, 'failed', '这次未确认完成，该角色仍保持停用，未调用模型。刷新页面可继续同一事务；其他角色不受影响。');
  } finally { recoveringForgetOperations.delete(operationId); }
}
async function syncRoleSessionAuthority(data: any): Promise<boolean> {
  const authorityVersion = Math.max(0, Number(data.roleSessionAuthorityVersion) || 0);
  if (authorityVersion < Math.max(roleAuthorityVersion, roleAuthorityAcceptedVersion)) {
    const current = roleAuthorityReady && roleAuthorityConnectionEpoch === wsClient.connectionEpoch;
    wsClient.setRoleAuthorityReady(current);
    return current;
  }
  // 高版本开始异步清理时即占位；低版本 HTTP 不能趁 purge 未完成抢走序号。
  roleAuthorityAcceptedVersion = authorityVersion;
  const sequence = ++roleAuthoritySync;
  const connectionEpoch = wsClient.connectionEpoch;
  roleAuthorityReady = false;
  markRoleSessionAuthoritiesPending();
  wsClient.setRoleAuthorityReady(false);
  useChatStore.setState({ isConnected: false });
  try {
    if (!validRoleSessionAuthorities(data.roleSessionAuthorities)) return false;
    const rows = data.roleSessionAuthorities;
    // A receiving device need not have seen the deleted compatibility row.
    // Install exact completion tombstones before any async local cleanup.
    let hasPrivateCidTombstones = false;
    for (const row of rows) if (Array.isArray(row.forgottenPrivateReplyCids) && row.forgottenPrivateReplyCids.length) {
      rememberForgottenPrivateReplyCids(row.aiId, row.forgottenPrivateReplyCids, true);
      hasPrivateCidTombstones = true;
    }
    // The completed packet may already have produced a canonical bubble while
    // the peer was forgetting the older alias. Purge that bubble too, not its user row.
    const visibleAliases = hasPrivateCidTombstones ? useChatStore.getState().messages.filter(row =>
      row.role === 'assistant' && privateReplyWasForgotten(row.aiId || 'companion', row.roomId, row.replyCid)).map(row => row.id) : [];
    const pendingIds: string[] = [...new Set<string>([...visibleAliases, ...rows.flatMap((row: any) => Array.isArray(row.forgottenMessageIds)
      ? row.forgottenMessageIds.filter((id: unknown) => typeof id === 'string') : [])])].filter((id) => !appliedForgottenIds.has(id));
    if (pendingIds.length) {
      const pending = new Set(pendingIds);
      // 墓碑先封住在途准备/worker/旧完成包，异步本地清理结束前也不能复活。
      for (const id of pendingIds) markRequestCancelled(id);
      // 握手每次重发全部历史遗忘；本设备更早页面已完整应用过的只重做下方防复活动作，
      // 清稳定层/上下文缓存、推进代数、暂停记忆写入只对真正的新遗忘做。
      // 稳定层快照只有标着不低于该角色当前持久化遗忘修订号（solo 作用域）时才可信；旧格式无此字段一律不可信。
      const ids = planForgetReplay(rows, pendingIds, forgetLedgerAtPageStart, (aiId) => {
        const layer = readStableRoleLayer(aiId);
        return !layer || (typeof layer.forgetRev === 'number' && layer.forgetRev >= contextForgetRevision(`solo:${aiId}`));
      }).fresh;
      const appliedForgetRevs = new Map<string, number>();
      if (ids.length) {
        const forgotten = new Set(ids);
        const aiIds = rows.filter((row: any) => row.forgottenMessageIds?.some((id: string) => forgotten.has(id))).map((row: any) => row.aiId);
        pauseMemoryWrites(aiIds);
        for (const id of aiIds) {
          appliedForgetRevs.set(id, bumpContextForgetRevision(`solo:${id}`));
          if (!bumpConvEpoch(roleSessionScope(id))) throw new Error('forget-local-epoch-not-saved');
        }
        invalidateForgottenContextCaches(aiIds, null);
        const app = useAppStore.getState();
        for (const room of app.rooms.filter((row) => row.memberIds.some((id) => aiIds.includes(id)))) {
          bumpContextForgetRevision(`room:${room.id}`);
          invalidateForgottenContextCaches(aiIds, room.id);
        }
      }
      await forgetMessageActivityArtifacts(pendingIds);
      await cacheDeleteMessagesDurably(pendingIds);
      purgeForgottenOutbox(pending);
      useAppStore.getState().forgetMessageArtifacts(pendingIds);
      useChatStore.setState((state) => ({ messages: state.messages.filter((row) => !pending.has(row.id)) }));
      for (const id of pendingIds) appliedForgottenIds.add(id);
      // 回放信任靠盘上修订号；本次推进的修订号没落盘（配额满等）时不写该角色的账，否则挂起标签页写回的旧快照会被下一页信任。
      recordAppliedForgets(typeof localStorage === 'undefined' ? null : localStorage, rows, (id) => appliedForgottenIds.has(id),
        (aiId) => !appliedForgetRevs.has(aiId) || persistedContextForgetRevision(`solo:${aiId}`) >= appliedForgetRevs.get(aiId)!);
    }
    if (sequence !== roleAuthoritySync || connectionEpoch !== wsClient.connectionEpoch) return false;
    roleAuthorityReady = installRoleSessionAuthorities(rows);
    roleAuthorityVersion = authorityVersion;
    roleAuthorityConnectionEpoch = connectionEpoch;
    wsClient.setRoleAuthorityReady(roleAuthorityReady);
    useChatStore.setState({ isConnected: roleAuthorityReady });
    if (roleAuthorityReady) void imageAssetsReady.then(() => seedMissingRoleMemorySettings(useAppStore.getState().roles, rows)).catch(() => {});
    if (roleAuthorityReady) syncSavedRoleOutputBudgets(useAppStore.getState());
    if (roleAuthorityReady) for (const operation of Array.isArray(data.unfinishedForgets) ? data.unfinishedForgets : []) {
      void recoverRoleSessionForget(operation);
    }
    if (roleAuthorityReady) void resumeStructuredDiaries();
    return roleAuthorityReady;
  } catch { return false; } // 保存/删除未确认时保持零模型；下一次握手继续同一事务。
  finally {
    if (sequence === roleAuthoritySync && connectionEpoch === wsClient.connectionEpoch && !roleAuthorityReady) {
      wsClient.retryRoleAuthority?.();
    }
  }
}

function ensureChannelSessionKey(): string {
  try {
    let k = localStorage.getItem(CHANNEL_SESSION_KEY);
    if (!k) {
      k = `chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem(CHANNEL_SESSION_KEY, k);
    }
    return k;
  } catch {
    return 'chat-volatile';
  }
}

// 每个会话自己的"窗口代数"（2026-07-10 修开新窗口全局殃及事故）：开新窗口只给当前会话+1，
// 其他角色/群聊的 conversationKey 纹丝不动 → 它们的桥接 resume 续用不断、消息更不会被清。
function convEpoch(convId: string): number {
  try { return readConversationEpoch(localStorage, convId); } catch { return 0; }
}
function bumpConvEpoch(convId: string): ConversationEpochAdvance | null {
  try { return advanceConversationEpoch(localStorage, convId); } catch { return null; }
}

interface PendingManualSessionReset {
  requestId: string;
  aiId: string;
  sourceConversationKey: string;
  targetConversationKey: string;
  epoch: ConversationEpochAdvance;
  timer: ReturnType<typeof setTimeout>;
  resolve: (result: { ok: boolean; msg: string; requestId?: string; sourceConversationKey?: string; targetConversationKey?: string }) => void;
}
let pendingManualSessionReset: PendingManualSessionReset | null = null;

function settleManualSessionReset(
  pending: PendingManualSessionReset,
  result: { ok: boolean; msg: string; requestId?: string; sourceConversationKey?: string; targetConversationKey?: string },
): void {
  if (pendingManualSessionReset?.requestId !== pending.requestId) return;
  clearTimeout(pending.timer);
  pendingManualSessionReset = null;
  pending.resolve(result);
}

export function conversationKeyFor(roleId: string, roomId?: string | null): string { // 二四五批export：开窗弹窗按此键查换血时刻
  // 一个角色只有一个物理窗口：私聊、群聊、漫游/蒸馏/折叠等后台功能全部共用同一把会话键。
  // 房间/成员只决定 UI 流槽和本地消息路由，绝不再生成第二把物理会话键；只有换血门槛或手动开窗才换代。
  if (pendingManualSessionReset?.aiId === roleId) return pendingManualSessionReset.targetConversationKey;
  return authoritativeRoleConversationKey(roleId) || localConversationKeyFor(roleId, roomId);
}

function localConversationKeyFor(roleId: string, roomId?: string | null): string {
  const { epochScope, resumeScope } = conversationSessionScopes(roleId, roomId);
  const e = convEpoch(epochScope);
  return `${ensureChannelSessionKey()}:${resumeScope}${e ? `:e${e}` : ''}`;
}

// 会话换血阈值(一七三批·治"越聊越简短")：订阅通道同一条官方会话续用满 N 轮，桥接主动重开新会话，
// 把历史里攒的短回复雪球甩掉。默认开、50轮；聊天右侧栏可关闭/自己输数字。返回 0=不换血。
function rotateAfterFor(role: Role, profileName: ClaudeRotationProfileName = activeClaudeRotationProfileName(role)): number {
  const profile = resolveClaudeRotationProfile(role, profileName);
  if (profile.sessionRotateOff) return 0;
  // B 路（含 Claude 官方订阅桥接）界面明确只按包袱 token，不再暗带一个不可见的 50 轮门槛。
  // 纯 CLI 路拿不到 usage，才继续用轮数兜底。
  if (!isCliChatRole(role)) return 0;
  const n = Math.floor(Number(profile.sessionRotateN));
  return Number.isFinite(n) && n >= 5 ? Math.min(n, 999) : 150;
}
// 一七九批·换血"称包袱"阈值：官方会话累计上下文(cache_read+cache_create)超过这么多 token 就换血，
// 且不给"等冷"宽限。第四九〇批按用户最终选择把缺省改成15万；六一四〇批起它只是默认值，
// 不再是不可编辑上限，显式填0只关闭这条热包袱规则。
function rotateTokensFor(role: Role, profileName: ClaudeRotationProfileName = activeClaudeRotationProfileName(role)): number {
  const profile = resolveClaudeRotationProfile(role, profileName);
  if (profile.sessionRotateOff) return 0;
  if (profile.sessionRotateTokensOff) return 0; // 二〇二六〇九一一批：热包袱独立开关优先；关闭时门槛数字原样保留、不下发
  const n = Math.floor(Number(profile.sessionRotateTokens));
  return Number.isFinite(n) && n >= 0 ? n : CLAUDE_DEFAULT_SESSION_ROTATE_TOKENS;
}

// 二〇二六〇九一〇批·同窗自压缩：用户可见、可改、可关（0=关）。
// 只决定“什么时候让角色本人写交接、在原会话里跑官方 /compact”，不换 session、不动换血门槛。
// 与自动换血是两个独立开关：只认自己那条线（0=关），换血总开关关掉也不影响这条维护（0911 用户点名）。
function sessionCompactTokensFor(role: Role, profileName: ClaudeRotationProfileName = activeClaudeRotationProfileName(role)): number {
  const profile = resolveClaudeRotationProfile(role, profileName);
  if (profile.sessionCompactOff) return 0; // 二〇二六〇九一一批：独立开关优先；关闭时数字原样保留、不下发
  const n = Math.floor(Number(profile.sessionCompactTokens));
  return Number.isFinite(n) && n >= 0 ? n : CLAUDE_DEFAULT_SESSION_COMPACT_TOKENS;
}
function sessionCompactRetryHoursFor(role: Role, profileName: ClaudeRotationProfileName = activeClaudeRotationProfileName(role)): number | undefined {
  const value = resolveClaudeRotationProfile(role, profileName).sessionCompactRetryHours;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function rotationSettingsRevisionFor(role: Role, profileName: ClaudeRotationProfileName = activeClaudeRotationProfileName(role)): number {
  const n = Math.floor(Number(resolveClaudeRotationProfile(role, profileName).revision));
  // 没有版本号就是 legacy 自定义值，绝不能擅自补一枚“系统替用户拍板”的版本。
  // 只有设置页亲手修改或 v51 精确撤回错误迁移时才会出现正版本号。
  return Number.isFinite(n) && n > 0 ? n : 0;
}
function rotationEnabledFor(role: Role, profileName: ClaudeRotationProfileName = activeClaudeRotationProfileName(role)): boolean {
  return !resolveClaudeRotationProfile(role, profileName).sessionRotateOff;
}
function memoryBudgetPayload(role: Role, profileName: ClaudeRotationProfileName) {
  const profile = resolveClaudeRotationProfile(role, profileName);
  return { dailyMemoryChars: profile.dailyMemoryChars, lightMemoryChars: profile.lightMemoryChars,
    roamMemoryChars: profile.roamMemoryChars, ambientMemoryLines: profile.ambientMemoryLines, memorySettingsRevision: profile.revision,
    memorySettingsProfiles: Object.fromEntries(syncedClaudeRotationProfileNames(role).map((name) => {
      const p = resolveClaudeRotationProfile(role, name);
      return [name, { dailyMemoryChars: p.dailyMemoryChars, lightMemoryChars: p.lightMemoryChars,
        roamMemoryChars: p.roamMemoryChars, ambientMemoryLines: p.ambientMemoryLines, memorySettingsRevision: p.revision }];
    })) };
}
// 历史停聊参数仍按用户原值随版本快照透传，用于旧账解释与缓存租约诊断；八六〇批起不再授权开窗。
// 不迁移、不清零、不夹取用户原值，避免一次升级把她亲手保存的数字改掉。
function coldRotateFor(role: Role, profileName: ClaudeRotationProfileName = activeClaudeRotationProfileName(role)): { mins: number; toks: number } {
  const profile = resolveClaudeRotationProfile(role, profileName);
  if (profile.sessionRotateOff) return { mins: 0, toks: 0 };
  const m = Number(profile.coldRotateMins);
  const t = Number(profile.coldRotateTokens);
  return {
    mins: Number.isFinite(m) && m >= 0 ? Math.floor(m) : CLAUDE_DEFAULT_COLD_ROTATE_MINS,
    toks: Number.isFinite(t) && t >= 0 ? Math.floor(t) : CLAUDE_DEFAULT_COLD_ROTATE_TOKENS,
  };
}

function isClaudeOfficialBridgeConn(conn?: { baseUrl?: string; model?: string } | null): boolean {
  return !!(conn && /:8787(\/|$)/.test(conn.baseUrl || '') && isClaudeOfficialModelId(conn.model));
}

// Claude 与 GPT 官方订阅都由 8787 桥接保存底层会话。自然跟话时，上一轮刚召回的记忆仍在
// session/thread 里；只对这种有状态线路复用，普通 API 仍完整重发，绝不拿“省 token”换失忆。
function isStatefulSubscriptionBridgeConn(conn?: { baseUrl?: string; model?: string } | null): boolean {
  return !!(conn && /:8787(\/|$)/.test(conn.baseUrl || '')
    && (isClaudeOfficialModelId(conn.model) || isGptSubscriptionModel(conn.model)));
}

// 三六九批G→三七九批·预设采样参数全量接通。优先级为用户 2026-07-26 明确拍板：**角色自己的优先，预设兜底**
// ——角色编辑页设了温度就听角色的（更具体的设置赢），没设才用绑定预设里的 temperature；
// top_p/max_tokens/frequency_penalty/presence_penalty 只有预设里有，数字才下发（服务端另有合法区间夹取）。
// 全部只进请求体顶层、不进 prompt，对前缀缓存/systemHash 零影响；Claude 官方桥接不支持采样参数会自动忽略。
function effectiveSampling(role: Pick<Role, 'presetId' | 'temperature' | 'gptReasoningEffort' | 'claudeReasoningEffort' | 'apiThinkingEnabled' | 'reasoningSettingsRevision' | 'gameAssistant' | 'model'>, modelName?: string): {
  temperature?: number; top_p?: number; max_tokens?: number; frequency_penalty?: number; presence_penalty?: number; reasoningEffort?: string; roleReasoningSettings: ReturnType<typeof reasoningSettingsForRole>;
} {
  const p = role.presetId ? useAppStore.getState().presets.find((x) => x.id === role.presetId) : undefined;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  const ps: Record<string, unknown> = p?.params || {};
  const out: Record<string, number> = {};
  for (const k of ['temperature', 'top_p', 'max_tokens', 'frequency_penalty', 'presence_penalty'] as const) {
    const v = num(ps[k]);
    if (v !== undefined) out[k] = v;
  }
  const rt = num(role.temperature);
  if (rt !== undefined) out.temperature = rt; // 角色自己的优先（拍板红线，勿翻转）
  // 推理型 GPT/DeepSeek/GLM 会把同一 max_tokens 预算先花在 reasoning_content；
  // 游戏卡又比普通聊天更长，512/1024 很容易正文为 0。只对已开启游戏助手的推理模型
  // 抬到可用下限，普通模型和 Claude 保持原设置，避免无关聊天增费。
  const modelId = String(modelName || role.model || '');
  const maxTokens = roleOutputTokens({ presetMaxTokens: out.max_tokens, gameAssistant: role.gameAssistant?.enabled === true,
    model: modelId, statelessFallback: false });
  if (maxTokens !== undefined) out.max_tokens = maxTokens;
  return { ...out, ...(role.gptReasoningEffort ? { reasoningEffort: role.gptReasoningEffort } : {}), roleReasoningSettings: reasoningSettingsForRole(role) };
}

// 一〇二七批·无状态通道输出上限兜底：预设 params.max_tokens 与角色采样都没给输出上限时，
// 中转站按自家默认（实测 jumengai gemini-3.8-flash 截在 ≤2048）掐断正文——预设要求 1400+
// 字的回复会烂尾。补 4096「允许写到」的上限：8192 曾被生产验证会被部分中转整包拒绝
// （jumengai 输出封顶 4092，max_tokens>4096 直接 business-error）。订阅桥接
// (Claude/GPT，CLI 侧自带会话管理)不补。上限不写满不烧额度——按量连接只计实际输出
// token，按次连接固定价不变；用户/预设显式值优先不覆盖。
export const STATELESS_CHAT_MAX_TOKENS = 4096;
function chatSendSampling(
  role: Parameters<typeof effectiveSampling>[0],
  conn: { baseUrl?: string; model?: string } | null,
  modelName?: string,
): ReturnType<typeof effectiveSampling> {
  const sampling = effectiveSampling(role, modelName);
  if (sampling.max_tokens !== undefined || isStatefulSubscriptionBridgeConn(conn)) return sampling;
  // 只给挂了预设或开游戏助手的角色兜底——普通 API 角色的中转/模型上限可能低于 4096，
  // 盲补会整包 400；无长输出需求的角色保持旧行为（不带 max_tokens）。
  if (!role.presetId && !isGameAssistantRole(role)) return sampling;
  return { ...sampling, max_tokens: STATELESS_CHAT_MAX_TOKENS };
}

// 七六〇批③=六九〇审计候选4（保守版）：GPT官方订阅的resume轮桥接只取最后一条用户消息（30条窗口
// 纯属本机传输负载、不进模型），只有全量重建轮（system变化/thread丢失/六七二批换血）整包进新thread。
// 默认窗口30→16：与蒸馏节奏对齐（约攒16条折一次，16窗永远盖住"还没折进记忆库"的尾巴，零覆盖损失），
// 每次全量重建省数千~上万token。比Claude的硬夹取更保守——GPT还没有冷交接胶囊(T8⑥)，
// 用户手动填过 memoryContextCount 就原样尊重，绝不夹。
const GPT_OFFICIAL_DEFAULT_KEEP = 16;

export type RecentHistoryPolicy = {
  effectiveCount: number;
  configurable: boolean;
  customized: boolean;
  scope: 'rebuild' | 'request';
};

// 右栏只展示“当前线路真正会采用的近期原文口径”。它不是长期记忆库条数：
// Claude/GPT 的正常续聊由底层会话保存上下文，这个数字只用于新会话/重建时回带；
// 无状态 API 才会每轮携带这段窗口。与 compactKeepForConn 共用同一组常量，防 UI 再报假数。
export function recentHistoryPolicyForChannel(
  role: Pick<Role, 'memoryContextCount' | 'quotaMode'>,
  channel: RoleChannelFamily,
): RecentHistoryPolicy {
  const requested = Math.floor(Number(role.memoryContextCount));
  const customized = Number.isFinite(requested) && requested > 0;
  const wanted = customized ? requested : DEFAULT_KEEP;
  if (channel === 'claude') {
    return {
      effectiveCount: claudeHistoryKeepForQuotaMode(role.quotaMode, Math.min(wanted, CLAUDE_OFFICIAL_KEEP)),
      configurable: false,
      customized,
      scope: 'rebuild',
    };
  }
  if (channel === 'gpt') {
    return {
      effectiveCount: customized ? wanted : Math.min(wanted, GPT_OFFICIAL_DEFAULT_KEEP),
      configurable: true,
      customized,
      scope: 'rebuild',
    };
  }
  return { effectiveCount: wanted, configurable: true, customized, scope: 'request' };
}

function compactKeepForConn(role: Role, conn?: { baseUrl?: string; model?: string } | null): number {
  const requested = Math.floor(Number(role.memoryContextCount));
  const customized = Number.isFinite(requested) && requested > 0;
  const wanted = customized ? requested : DEFAULT_KEEP;
  if (isClaudeOfficialBridgeConn(conn)) return claudeHistoryKeepForQuotaMode(role.quotaMode, Math.min(wanted, CLAUDE_OFFICIAL_KEEP));
  if (isStatefulSubscriptionBridgeConn(conn) && !customized) return Math.min(wanted, GPT_OFFICIAL_DEFAULT_KEEP);
  return wanted;
}

function memoryWorkConnFor(_role: Role, conn: { baseUrl: string; apiKey: string; model?: string }): { baseUrl: string; apiKey: string; model?: string } | null {
  // 角色长期记忆不允许系统 AI 代写。这里保留旧函数名供单聊/群聊蒸馏入口共用，
  // 实际边界由 memoryTaskRouting 的可执行策略统一约束。
  return selectMemoryAiConnection('distill', conn, null);
}

type ChatConnection = {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** 只给普通 API；缺省老连接在解析入口收敛为 request（质量优先）。 */
  apiBillingMode?: 'token' | 'request';
};

function apiBillingModeForConnection(conn: { kind?: string; billingMode?: string; baseUrl?: string }): 'token' | 'request' | undefined {
  if (conn.kind === 'subscription' || /:8787(\/|$)/.test(conn.baseUrl || '')) return undefined;
  return conn.billingMode === 'token' ? 'token' : 'request';
}

function windowConv<T extends { timestamp: number; id?: string }>(convKey: string, msgs: T[], keep = DEFAULT_KEEP): T[] {
  const requested = Math.floor(Number(keep));
  keep = Number.isFinite(requested) && requested > 0 ? requested : DEFAULT_KEEP;
  const max = keep + 16; // 窗口超过 keep+16 才前移锚点，期间锚点不动、利于前缀缓存
  const anchor = convAnchorTs.get(convKey);
  let start = anchor?.keep === keep
    ? msgs.findIndex((m) => anchor.id ? m.id === anchor.id : m === anchor.message)
    : -1;
  if (start >= 0 && anchor?.id && msgs.some((m, index) => index !== start && m.id === anchor.id)) start = -1;
  // Imported messages may share timestamps. Their stable IDs identify the
  // actual boundary without changing any stored original or memory record.
  if (start < 0 || msgs.length - start > max) {
    start = Math.max(0, msgs.length - keep);
    const message = msgs[start];
    if (message) convAnchorTs.set(convKey, message.id ? { id: message.id, keep } : { message, keep });
    else convAnchorTs.delete(convKey);
  }
  return msgs.slice(start);
}

// 哪些"消息"其实是系统噪音、不是角色真说的话——不该当对话喂给模型，也不该折进记忆：
// ⚠️ 错误提示气泡、空内容、以及 CLI(A 通道)未登录/报错时当普通文本吐出来的那串。
// 重点坑：Claude CLI 没登录会把 "Not logged in · Please run /login" 当一条普通输出吐出，
// 被存成"name说的一句话"。它绝不能喂给 B 通道做上下文，否则 API 角色会顺着"没登录/工具坏了"乱聊。
const CLI_NOISE_RE = /^(not logged in|please run \/login|execution error|api error|invalid api key|authentication_error|credit balance is too low|rate limit)/i;
function isContextNoise(content?: string): boolean {
  if (!content || !content.trim()) return true;
  const c = content.trim();
  if (c.startsWith('⚠️')) return true;
  if (CLI_NOISE_RE.test(c)) return true;
  return false;
}

// 四三〇〇批·纯图片消息不是噪声：用户只发图不打字时 content=''、images 有货，
// isContextNoise('') 一票判噪会把整条滤出喂模型的窗口——后面的挂图逻辑找不到 user 尾条，
// 图片被静默丢弃；有状态订阅桥接(Claude/GPT)看到的窗口与上一轮完全相同，resume 语义下
// TA 只会把上次的话再回一遍＝用户实测「只收到和上次文字一样的回复、没看见图」。
// 只有「喂模型的窗口」三处(单聊/群聊/隐藏续写)换用本判定：user 行带图即放行；assistant
// 生图行(pcimg-*)与折叠/摘要/蒸馏等纯文本路径维持 isContextNoise 原判，语义零外溢。
function isContextNoiseMsg(m: Pick<Message, 'role' | 'content' | 'images'> & Partial<Pick<Message, 'id'>>): boolean {
  if (m.id?.startsWith('stuck-note-')) return true;
  if (m.role === 'user' && Array.isArray(m.images) && m.images.length > 0) return false;
  return isContextNoise(m.content);
}

// 群聊编排：把"等这个成员回完"变成可 await。一轮结束(result/error/interrupted)时 resolve。
// v2 按会话key(room:房间id)各管各的——以前是全局单例：任何一条【私聊】回复完成/出错都会把正在等的
// 群聊轮次误踢掉 → 下一个成员提前开口、上一个成员的流还往同一个房间槽里写 → 两个人的话混进一个气泡(串词)，
// 还会让"多角色同时回复"时群聊队列错乱卡死。现在只有本会话自己的结束事件才能结掉自己的等待。
const groupTurnResolvers = new Map<string, (completed?: boolean) => void>();
function resolveGroupTurn(key?: string, completed = true): void {
  if (key === undefined) {
    for (const [k, r] of [...groupTurnResolvers]) { groupTurnResolvers.delete(k); r(completed); }
    return;
  }
  const r = groupTurnResolvers.get(key);
  if (r) { groupTurnResolvers.delete(key); r(completed); }
}

// 桥接在要抛弃旧 Claude 会话时先发回一次检查点。这里保留原始请求，等当前角色用自己的
// 通道确认记忆写入后才带一次性许可重发，原消息和旧会话都不会被提前丢掉。
type RotationCheckpointRetry = {
  role: Role;
  conn: { baseUrl: string; apiKey: string; model?: string };
  roomId: string | null;
  payload: any;
  retrying?: boolean;
};
const rotationCheckpointRetries = new Map<string, RotationCheckpointRetry>();
const rotationCheckpointReplay = createRotationCheckpointReplayGuard();
function rotationDisplayIdentity(retry: RotationCheckpointRetry): RotationDisplayIdentity | null {
  const profile = retry.payload?.rotationProfile;
  if (!isRotationProfileName(profile) || !isStatefulSubscriptionBridgeConn(retry.conn)
    || !retry.payload?.conversationKey || !retry.payload?.clientRequestId) return null;
  const channel = isClaudeOfficialBridgeConn(retry.conn) ? 'claude' : 'gpt';
  const transportScope = rotationDisplayTransportScope(retry.conn.baseUrl, channel, retry.conn.model);
  if (!transportScope) return null;
  return { roleId: retry.role.id, requestId: retry.payload.clientRequestId, conversationKey: retry.payload.conversationKey,
    channel, profile, purpose: retry.payload.purpose || 'chat', transportScope,
    ...(retry.conn.model ? { model: retry.conn.model } : {}) };
}
function rotationDisplayCurrent(identity: RotationDisplayIdentity, roomId: string | null): boolean {
  const role = useAppStore.getState().roles.find(row => row.id === identity.roleId);
  const conn = role && resolveRoleConn(role);
  const slot = useChatStore.getState().streams[streamKey(identity.roleId, roomId)];
  return !!role && roleAuthorityReady && isStatefulSubscriptionBridgeConn(conn)
    && (isClaudeOfficialBridgeConn(conn) ? 'claude' : 'gpt') === identity.channel
    && (!identity.model || conn?.model === identity.model)
    && (!identity.transportScope || rotationDisplayTransportScope(conn?.baseUrl || '', identity.channel, conn?.model) === identity.transportScope)
    && conversationKeyFor(role.id, null) === identity.conversationKey
    && activeClaudeRotationProfileName(role) === identity.profile
    && !cancelledRequestSet.has(identity.requestId)
    && (!slot?.requestId || slot.requestId === identity.requestId);
}
async function consumeAutomaticRotationDisplay(value: unknown, aiId: string, requestId: unknown, roomId: string | null): Promise<void> {
  const receipt = normalizePhysicalRotationReceipt(value);
  if (!receipt || receipt.roleId !== aiId || receipt.requestId !== requestId) return;
  const role = useAppStore.getState().roles.find(row => row.id === aiId);
  const conn = role && resolveRoleConn(role);
  if (!conn) return;
  const transportScope = rotationDisplayTransportScope(conn.baseUrl, receipt.channel, conn.model);
  if (!transportScope) return;
  const identity: RotationDisplayIdentity = { roleId: aiId, requestId: receipt.requestId, conversationKey: receipt.conversationKey,
    channel: receipt.channel, profile: receipt.profile, purpose: receipt.purpose, transportScope,
    ...(conn.model ? { model: conn.model } : {}) };
  const message = useChatStore.getState().messages.find(row => row.role === 'assistant' && !row.truncated
    && !row.isStreaming && !row.isSystem && (row.aiId || 'companion') === aiId
    && (row.roomId ?? null) === roomId && row.replyRequestId === receipt.requestId && !!row.content.trim());
  if (!message) return;
  const current = () => rotationDisplayCurrent(identity, roomId) && !appliedForgottenIds.has(message.id)
    && !privateReplyWasForgotten(aiId, roomId, message.replyCid)
    && useChatStore.getState().messages.some(row => row.id === message.id && row.content === message.content
      && row.replyRequestId === receipt.requestId && !row.truncated && !row.isStreaming && !row.isSystem);
  // Display cannot outlive the durable reply that authorizes it. In particular,
  // a store update or a successful bridge frame alone is not a persisted reply.
  if (!await ensureRecoveredReplyPersisted(message, {
    read: id => cacheGet<Message>('messages', id), write: row => cacheSet('messages', row.id, row, current), stillCurrent: current,
  })) return;
  await automaticRotationDisplay.consume(receipt, identity, current);
}
const ROTATION_CHECKPOINT_RE = /^PGY_ROTATION_CHECKPOINT_REQUIRED:([0-9a-f-]{36})$/i;
const ROTATION_MEMORY_TIMEOUT_MS = 90_000;
// 只保留失败提示去重时间；不参与请求的换窗授权或阈值计算。
const ROTATION_CHECKPOINT_PAUSE_MS = 6 * 60 * 60 * 1000;
const ROTATION_CHECKPOINT_PAUSE_KEY = 'pgy-rotation-checkpoint-pause';
// 第四八三批：第四七九批已修复检查点被后台优先级拒绝的根因；旧页面留下的6小时数字暂停
// 不能继续让9万级冷session整包重写。暂停文件带策略版本，升级后只废止旧事故留下的暂停，
// 用户亲手关闭自动换血仍由 role.sessionRotateOff 单独保存，绝不受这里影响。
const ROTATION_CHECKPOINT_PAUSE_POLICY_VERSION = 3;
const rotationCheckpointFailureReasons = new Map<string, string>();

// ── 〇九一一批·回合流程提示（整理记忆/开新窗口）辅助 ─────────────────────
// 纯展示状态：不进入请求、会话、记忆与任何账本；文案避用额度/限流等词。
function roleDisplayName(aiId: string): string {
  const role = useAppStore.getState().roles.find((item) => item.id === aiId);
  return role?.name?.trim() || '角色';
}

function emitFlowNotice(notice: LiveFlowNotice): void {
  useChatStore.setState((state) => ({ liveFlow: setPhaseFlowNotice(state.liveFlow, notice) }));
}

function recordFlowJournal(requestId: string, key: string, aiId: string, roomId: string | null, phase: FlowJournalPhase): void {
  if (!requestId) return;
  writeFlowJournalEntry({ requestId, key, aiId, roomId: roomId ?? null, phase, at: Date.now() });
}

// 回合终态收口：清该回合小账本 + 撤常驻提示（完成/失败类提示带时间戳自己消失）。
function settleFlowForRequest(key: string, requestId?: string): void {
  if (requestId) clearFlowJournalEntry(requestId);
  useChatStore.setState((state) => {
    const next = pruneSettledFlowNotices(state.liveFlow, key, requestId);
    return next === state.liveFlow ? {} : { liveFlow: next };
  });
}

// 找回通道只凭服务端包里的精确请求号结算显示阶段；旧包和缺身份的兼容包不能清新轮。
// 这不触发请求、不换会话；已有正文/思考就证明窗口已就绪，最终回复仍按原流程继续。
function settleRecoveredFlowForRequest(key: string, requestId: unknown): void {
  const id = String(requestId || '').trim();
  if (!id) return;
  settleFlowForRequest(key, id);
}

// 换窗中收到第一口正文/思考 = 新窗口已就绪。幂等：rotationPending 已清则不再重复发。
function finalizeRotationOnFirstToken(slot: StreamSlot | undefined, key: string, requestId: string, aiId: string, roomId: string | null): void {
  if (!slot || !slot.rotationPending) return;
  if (slot.requestId && requestId && slot.requestId !== requestId) return;
  const settledRequestId = slot.requestId || requestId;
  if (settledRequestId) clearFlowJournalEntry(settledRequestId);
  useChatStore.setState((state) => {
    const cur = state.streams[key];
    if (!cur || !cur.rotationPending) return {};
    return {
      streams: { ...state.streams, [key]: { ...cur, rotationPending: false, statusText: undefined } },
      liveFlow: setPhaseFlowNotice(state.liveFlow, buildFlowNotice({
        kind: 'rotation', phase: 'done', key, aiId, roomId, requestId: cur.requestId || requestId, spec: rotationDoneText(),
      })),
    };
  });
}

// 用户取消整理/换窗：按账本区分取消发生在哪个阶段（memory-tidy=整理记忆）。
function emitCancelledFlowNotice(slot: StreamSlot | undefined, key: string): void {
  if (!slot || !slot.rotationPending) return;
  const entry = slot.requestId ? readFlowJournal()[slot.requestId] : undefined;
  const kind = entry?.phase === 'memory-tidy' ? 'compaction' : 'rotation';
  if (slot.requestId) clearFlowJournalEntry(slot.requestId);
  emitFlowNotice(buildFlowNotice({
    kind, phase: 'cancelled', key, aiId: slot.aiId, roomId: slot.roomId ?? null, requestId: slot.requestId, spec: cancelledFlowText(),
  }));
}

// 刷新/重连后把“正在整理记忆/正在开新窗口”的显示状态接回来（同一 requestId 才认领）。
function restoreFlowJournalState(): void {
  const journal = readFlowJournal();
  const entries = Object.values(journal);
  if (!entries.length) return;
  const now = Date.now();
  useChatStore.setState((state) => {
    const streams = { ...state.streams };
    let liveFlow = state.liveFlow;
    let changed = false;
    for (const entry of entries) {
      if (now - entry.at > FLOW_JOURNAL_TTL_MS) { clearFlowJournalEntry(entry.requestId); continue; }
      const cur = streams[entry.key];
      if (!cur) continue;
      if (cur.requestId !== entry.requestId) continue;
      if (cur.recoveredFlowRequestId !== undefined && cur.recoveredFlowRequestId !== entry.requestId) continue;
      // 已恢复正文/思考时不能再把历史阶段写回“正在开窗”，也不能重新锁住同角色发送。
      if (cur.content || cur.thinking) {
        clearFlowJournalEntry(entry.requestId);
        liveFlow = pruneSettledFlowNotices(liveFlow, entry.key, entry.requestId);
        streams[entry.key] = { ...cur, rotationPending: false, ...(cur.rotationPending ? { statusText: undefined } : {}) };
        changed = true;
        continue;
      }
      const memoryTidy = entry.phase === 'memory-tidy';
      // 不覆盖既有 statusText（恢复中文案是既有契约）；阶段信息由新层提示卡呈现。
      streams[entry.key] = {
        ...cur,
        rotationPending: true,
      };
      liveFlow = setPhaseFlowNotice(liveFlow, buildFlowNotice({
        kind: memoryTidy ? 'compaction' : 'rotation',
        phase: 'running',
        key: entry.key,
        aiId: entry.aiId,
        roomId: entry.roomId ?? null,
        requestId: entry.requestId,
        spec: memoryTidy ? compactionRunningText(roleDisplayName(entry.aiId)) : rotationRunningText(roleDisplayName(entry.aiId)),
      }));
      changed = true;
    }
    return changed ? { streams, liveFlow } : {};
  });
}

function rotationCheckpointDistillKey(roleId: string, roomId?: string): string {
  return roomId ? `${roleId}@${roomId}` : roleId;
}

function setRotationCheckpointFailure(distillKey: string, reason = ''): void {
  if (reason) rotationCheckpointFailureReasons.set(distillKey, reason);
  else rotationCheckpointFailureReasons.delete(distillKey);
}

function takeRotationCheckpointFailure(roleId: string, roomId?: string): string {
  const key = rotationCheckpointDistillKey(roleId, roomId);
  const reason = rotationCheckpointFailureReasons.get(key) || '这次没有确认记忆保存成功';
  rotationCheckpointFailureReasons.delete(key);
  return reason;
}

function rotationPauseId(streamId: string, payload: any): string {
  return String(payload?.conversationKey || streamId);
}

function readRotationPauses(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(ROTATION_CHECKPOINT_PAUSE_KEY) || '{}');
    if (!raw || typeof raw !== 'object' || raw.version !== ROTATION_CHECKPOINT_PAUSE_POLICY_VERSION || !raw.rows || typeof raw.rows !== 'object') {
      if (Object.keys(raw || {}).length) localStorage.removeItem(ROTATION_CHECKPOINT_PAUSE_KEY);
      return {};
    }
    return raw.rows;
  } catch { return {}; }
}

function writeRotationPauses(rows: Record<string, number>): void {
  try {
    localStorage.setItem(ROTATION_CHECKPOINT_PAUSE_KEY, JSON.stringify({
      version: ROTATION_CHECKPOINT_PAUSE_POLICY_VERSION,
      rows,
    }));
  } catch { /* ignore */ }
}

function rotationCheckpointPaused(id: string): boolean {
  const rows = readRotationPauses();
  const until = Number(rows[id]) || 0;
  if (until > Date.now()) return true;
  if (until) {
    delete rows[id];
    writeRotationPauses(rows);
  }
  return false;
}

function pauseRotationCheckpoint(id: string): void {
  if (rotationCheckpointPaused(id)) return;
  const rows = readRotationPauses();
  rows[id] = Date.now() + ROTATION_CHECKPOINT_PAUSE_MS;
  writeRotationPauses(rows);
}

function clearRotationCheckpointPause(id: string): void {
  const rows = readRotationPauses();
  if (!rows[id]) return;
  delete rows[id];
  writeRotationPauses(rows);
}

function resolveChatRetryAttempt(requestId: string) {
  return chatRetryIntents.resolve(requestId, async () => {
    const response = await fetch(`/api/chat/request/${encodeURIComponent(requestId)}?t=${Date.now()}`, {
      cache: 'no-store', signal: AbortSignal.timeout(8000), headers: { 'Cache-Control': 'no-cache' },
    });
    return response.ok ? (await response.json()).request : null;
  });
}

async function sendGroupTurnWithRotationCheckpoint(
  role: Role,
  conn: { baseUrl: string; apiKey: string; model?: string },
  roomId: string | null,
  payload: any,
  firstHandoff?: PrivateFirstHandoffSession,
): Promise<PreparedChatResult> {
  if (!roleAuthorityReady) return false;
  if (cancelledRequestSet.has(String(payload?.clientRequestId || ''))) return false;
  const manualTask = getManualWindowTaskSnapshot();
  if (roomId == null && manualTask.phase === 'running' && manualTask.roleId === role.id) return false;
  const key = streamKey(role.id, roomId);
  const requestId = String(payload?.clientRequestId || '');
  const retryOfAttempt = await resolveChatRetryAttempt(requestId);
  if (retryOfAttempt === null) return false;
  if (typeof retryOfAttempt === 'string') {
    acknowledgeOutboxRequest(requestId);
    void reconcilePendingRequestStates(true, '', true);
    // Exact accepted/running/completed evidence is a successful handoff/read-only
    // recovery. Do not make the caller tear down its resolver as if transport failed.
    return retryOfAttempt === 'cancelled' ? false : true;
  }
  if (!roleAuthorityReady || cancelledRequestSet.has(requestId)) return false;
  const latestSlot = useChatStore.getState().streams[key];
  if (latestSlot?.requestId && latestSlot.requestId !== requestId) return false;
  if (typeof retryOfAttempt === 'number') payload = { ...payload, retryOfAttempt };
  // 有状态订阅线路只在用户保存的热包袱／轮数阈值真正到达时才准自动换窗；稳定system、模式、
  // 漫游、后台任务或部署变化不能触发。rebuildCheckpoint 是阈值换窗前的记忆检查点协议：桥接先抛
  // PGY_ROTATION_CHECKPOINT_REQUIRED，本端核验成功后带permit重发。失败许可只服务该条
  // 原请求；下一条仍按用户阈值核验，不让六小时提示去重记录暂停换窗。自定义API不涉。
  const statefulBridge = isStatefulSubscriptionBridgeConn(conn);
  const activeProfileName = activeClaudeRotationProfileName(role);
  const gameProfile = resolveClaudeRotationProfile(role, 'game');
  const profilePayload = {
    rotationProfile: activeProfileName,
    ...memoryBudgetPayload(role, activeProfileName),
    minecraftRotationProfile: {
      enabled: !gameProfile.sessionRotateOff,
      after: rotateAfterFor(role, 'game'),
      tokens: rotateTokensFor(role, 'game'),
      coldMins: coldRotateFor(role, 'game').mins,
      coldTokens: coldRotateFor(role, 'game').toks,
      revision: rotationSettingsRevisionFor(role, 'game'),
    },
  };
  const effectivePayload = statefulBridge
    ? {
      ...payload,
      ...profilePayload,
      rebuildCheckpoint: true,
      // 本地失败提示不能覆盖用户保存的总开关、阈值或 revision。
    }
    : { ...payload, ...profilePayload };
  if (roomId == null && effectivePayload.connection) {
    effectivePayload.connection = { ...effectivePayload.connection,
      maintenanceRouteRevision: privateMaintenanceRevisionFor(role.id, effectivePayload.connection) };
  }
  if (statefulBridge) {
    // 重试簿常备；桥接只会在用户阈值真正到达时发检查点协议，关闭自动换血时不会触发。
    rotationCheckpointRetries.set(key, { role, conn, roomId, payload: effectivePayload });
  } else {
    rotationCheckpointRetries.delete(key);
  }
  if (typeof retryOfAttempt === 'number') {
    const pending = readPendingAll();
    if (pending[key]?.requestId === requestId) {
      pending[key] = { ...pending[key], expectedAttempt: retryOfAttempt + 1 };
      savePendingAll(pending);
    }
  }
  const hasPrivatePointer = roomId == null && outbox.some((item) => item.kind === 'solo' && item.msg.id === effectivePayload.clientRequestId);
  if (firstHandoff && (!hasPrivatePointer || !firstHandoff.canHandoff())) return false;
  const started = hasPrivatePointer
    ? firstHandoff
      ? await preparedChatTransport.send(effectivePayload,
        (id, original) => firstHandoff.writeOriginal(original, value => cacheAddPrivateChatOriginal(id, value)))
      : await preparedChatTransport.send(effectivePayload)
    : wsClient.sendGroupTurn(effectivePayload);
  if (started === false) rotationCheckpointRetries.delete(key);
  return started;
}

// 发送后离开·快发提速：这些 requestId 的轻件已到服务器、正处在 8 秒宽限窗里等完整件。
// 用户一旦切后台，完整件(deferred-send)大概率被冻结发不出，宽限窗等的是空气、白拖 8 秒才开始生成。
// 这里在切后台那一刻立刻通知服务器派发轻件（roam 补记忆），让回复在后台就开始跑。
const pendingLightIds = new Set<string>();
function trackPendingLight(requestId: string): void {
  pendingLightIds.add(requestId);
  // 宽限窗(8s)一过，服务器已经派发或取消，本地标记自动作废，避免残留。
  window.setTimeout(() => pendingLightIds.delete(requestId), 9000);
}
function fireLightFlushes(): void {
  if (!pendingLightIds.size) return;
  const ids = [...pendingLightIds];
  pendingLightIds.clear();
  for (const id of ids) {
    void fetch('/api/chat/light-send/flush', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientRequestId: id }),
      keepalive: true,
    }).catch(() => { /* 派发信号是尽力而为；发不出就退回 8 秒宽限的原路径 */ });
  }
}

// 九一三批·发送后离开根治·轻件兜底：人设稳定件刚拼好、慢装配还没跑完时先发一份不带动态尾的
// 完整请求去服务器(keepalive)。服务器宽限窗内若收到带动态尾的完整件就作废这份轻件，
// 超时(用户已离开、完整件发不出)就由服务器用 roam 记忆补尾后照常交桥接。系统提示与完整件同源，
// 历史由本机随请求带上，不往服务器落任何新历史。
function fireLightSend(
  role: Role,
  conn: ChatConnection | null,
  requestRole: Role,
  requestId: string,
  conversationKey: string,
  apiMsgs: { role: 'user' | 'assistant'; content: any }[],
  baseSystemPrompt: string,
  gameAssistantMode: boolean,
  images: string[] | undefined,
  text: string,
  sourceMessage?: Message,
  firstHandoff?: PrivateFirstHandoffSession,
): void {
  // 只给最简单的纯文字私聊兜底；看图/读网页/游戏助手都需要慢装配的专用材料，轻件补不出那份质量，不抢跑。
  if (!conn || gameAssistantMode || (images && images.length) || extractChatLinkUrls(text).length) return;
  // 二〇二六〇九一五批·额度设置「每模式各一份」：兜底读当前模式(正常/轻量)的 profile，缺档自动继承旧标量。
  const lightProfile = resolveClaudeRotationProfile(requestRole, activeClaudeRotationProfileName(requestRole));
  const lightPayload = {
    light: true,
    directoryScope: { roleId: role.id, profile: activeClaudeRotationProfileName(requestRole), surface: 'private-chat',
      text: deviceCapabilityBlock(directoryCapabilityScopeLine('private-chat', activeClaudeRotationProfileName(requestRole), lightProfile)) },
    connection: {
      id: role.id,
      name: role.name,
      baseUrl: conn.baseUrl,
      apiKey: conn.apiKey,
      model: conn.model,
      maintenanceRouteRevision: privateMaintenanceRevisionFor(role.id, conn),
      ...(conn.apiBillingMode ? { apiBillingMode: conn.apiBillingMode } : {}),
      ...effectiveSampling(requestRole, conn.model),
    },
    systemPrompt: withSearchCapability(baseSystemPrompt),
    minecraftSidecarSystemPrompt: buildMinecraftSidecarSystemPrompt(role),
    messages: apiMsgs.map((m) => ({ role: m.role, content: m.content })),
    aiId: role.id,
    roomId: null,
    conversationKey,
    clientRequestId: requestId,
    ...(sourceMessage && Object.hasOwn(sourceMessage, 'gardenStopIntents')
      ? { gardenStopIntent: gardenStopIntentFor(sourceMessage, role.id), rawUserText: text } : {}),
    // 一一一三 C3b：初始底座还没证明送达时，服务器兜底按角色记录里的底座预算补每日记忆。
    ...(isStatefulSubscriptionBridgeConn(conn) && initialBasePending(role.id) ? { basePending: true } : {}),
    purpose: 'chat',
    expectedVision: false,
    roundPolicy: 'single',
    rotateAfter: isClaudeOfficialBridgeConn(conn) ? rotateAfterFor(requestRole) : 0,
    rotateTokens: rotateTokensFor(requestRole),
    sessionCompactTokens: sessionCompactTokensFor(requestRole),
    sessionCompactRetryHours: sessionCompactRetryHoursFor(requestRole),
    sessionCompactHandoffChars: useAppStore.getState().handoffSummaryChars, // 一〇一六批：自压缩交接稿字数随“交接摘要字数”设置
    cacheLease1h: useAppStore.getState().cacheHeartbeat ? 1 : 0,
    cacheHeartbeatMins: useAppStore.getState().cacheHeartbeatMins,
    cacheHeartbeatMaxHours: useAppStore.getState().cacheHeartbeatMaxHours,
    cacheHeartbeatSettingsRevision: useAppStore.getState().cacheHeartbeatSettingsRevision,
    rotationEnabled: rotationEnabledFor(requestRole),
    coldMins: coldRotateFor(requestRole).mins,
    coldTokens: coldRotateFor(requestRole).toks,
    rotationSettingsRevision: rotationSettingsRevisionFor(requestRole),
    showThinking: useAppStore.getState().showClaudeThinking || undefined,
    // 发送后离开·兜底三件套（额度设置卡自定义）：宽限秒数/补记忆字数/兜底开关。不填=服务器用默认 8 秒/4000 字/开。
    lightGraceMs: lightProfile.lightGraceSeconds * 1000, // 设置存秒，传输与服务器计时使用毫秒。
    lightMemoryChars: lightProfile.lightMemoryChars,
    dailyMemoryChars: lightProfile.dailyMemoryChars,
    roamMemoryChars: lightProfile.roamMemoryChars,
    memorySettingsRevision: lightProfile.revision,
    memorySettingsProfiles: memoryBudgetPayload(requestRole, activeClaudeRotationProfileName(requestRole)).memorySettingsProfiles,
    rotationProfile: activeClaudeRotationProfileName(requestRole),
    lightFallbackOff: lightProfile.lightFallbackOff === true ? true : undefined,
    usageParts: { chatSurface: 'private-chat', quotaMode: normalizeConversationQuotaMode(role.quotaMode) },
  };
  try {
    const post = () => {
      const decorated = firstHandoff ? firstHandoff.decoratePayload(lightPayload) : lightPayload;
      const encoder = new TextEncoder();
      let body = JSON.stringify({ payload: decorated });
      let byteLength = encoder.encode(body).byteLength;
      // 浏览器 keepalive 硬顶 64 KiB（全源共享）；保留 6 KiB 余量给切后台同拍的 light-send/flush 等信号。
      // 超限时只精简轻件兜底里可省的 sidecar 与最早冗余历史，绝不改动 systemPrompt、本轮最新原话或任何已存阈值。
      if (byteLength > 58 * 1024) {
        const trimmed: any = { ...decorated };
        if (trimmed.minecraftSidecarSystemPrompt) {
          delete trimmed.minecraftSidecarSystemPrompt;
          body = JSON.stringify({ payload: trimmed });
          byteLength = encoder.encode(body).byteLength;
        }
        if (byteLength > 58 * 1024 && Array.isArray(trimmed.messages) && trimmed.messages.length > 1) {
          const kept = trimmed.messages.slice();
          while (kept.length > 1 && (byteLength > 58 * 1024 || (kept[0]?.role === 'assistant' && kept[kept.length - 1]?.role === 'user'))) {
            kept.shift();
            trimmed.messages = kept;
            body = JSON.stringify({ payload: trimmed });
            byteLength = encoder.encode(body).byteLength;
          }
        }
      }
      const keepalive = byteLength <= 60 * 1024;
      const retryWithoutKeepalive = () => {
        // 浏览器全源 64 KiB keepalive 预算若被并发信标瞬时占满，keepalive:true 会被直接拒发；
        // 同 clientRequestId 在服务端 /api/chat/light-send 严格幂等且让位完整件，降级普通 POST 补发一次。
        if (!keepalive || (firstHandoff && !firstHandoff.canHandoff())) return;
        try {
          void Promise.resolve(fetch('/api/chat/light-send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
            keepalive: false,
          })).catch(() => {});
        } catch { /* 轻件是尽力而为的兜底，发不出去就回到原有完整件路径 */ }
      };
      try {
        preparedChatTransport.invalidateFreshMessage(requestId);
        trackPendingLight(requestId);
        void fetch('/api/chat/light-send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          keepalive,
        })?.catch?.(retryWithoutKeepalive);
      } catch {
        retryWithoutKeepalive();
      }
    };
    if (firstHandoff) void firstHandoff.runExternal('light', post).catch(() => {});
    else post();
  } catch { /* JSON 序列化等异常同样不拦正常发送 */ }
}

// ── "正在生成"持久标记（修：发送后状态不出现/切后台关页面就丢/重连误判已终止）。
// 原来 isStreaming 完全靠服务器事件驱动：点发送到首个事件到达之间是空窗(按钮不变、不显示思考)，
// 切后台重连时还会被误清成"已终止"。改为：点发送即乐观置"思考中"并把标记写进 localStorage，
// 关页面/切后台/重开都还在；只有手动停止、真正回复完成、或出错才清除。
// MAX_PENDING_MS 兜底：万一所有结束事件都丢了，超时后自动不再强撑，避免永久卡"思考中"。
// v2：从"全局单条"升级为"每个会话一条"(键=streamKey)。以前 A、B 两个角色同时在回，谁先回完就把
// 对方的标记也清掉/覆盖掉 → 重开页面少恢复一路"思考中"、或误判已终止，是并发偶发卡死的帮凶之一。
const PENDING_KEY = 'xy_pending_streams';
// 与服务器完成回复保留窗一致。三四〇批前虽从8分钟延到30分钟，但用户退出App较久再回来时，
// 本地会先丢“待认领”凭据、服务器也会删回复，恢复链两头同时失忆。现在保留72小时：只是一条
// 会话短标记，不含提示词/记忆正文，不增加模型调用；真正完成/停止/报错仍会马上清掉。
const MAX_PENDING_MS = 72 * 60 * 60 * 1000;
type PendingEntry = PendingReplyIdentity & { aiId: string; roomId: string | null; chatSurface?: ChatSurface; recoveryOnly?: boolean; holdManualResend?: boolean }
  & { compactDeferred?: CompactDeferredRequest; expectedAttempt?: number; autoWindowFrom?: number };
function readPendingAll(): Record<string, PendingEntry> {
  try {
    localStorage.removeItem('xy_pending_stream'); // 顺手清 v1 旧单条键
    const raw = JSON.parse(localStorage.getItem(PENDING_KEY) || '{}');
    const out: Record<string, PendingEntry> = {};
    if (raw && typeof raw === 'object') {
      for (const [k, v] of Object.entries(raw as Record<string, any>)) {
        const evidence = v?.compactDeferred?.requestId === v?.requestId && v?.compactDeferred?.channel === 'claude'
          ? parseRoleCompactDeferred(v.compactDeferred.message, 'claude') : null;
        if (v && typeof v.since === 'number' && (evidence || Date.now() - v.since < MAX_PENDING_MS)) {
          const chatSurface = v.chatSurface === 'private-chat'
            || v.chatSurface === 'private-game-assistant'
            || v.chatSurface === 'group-chat'
            || v.chatSurface === 'group-game-assistant'
            ? v.chatSurface as ChatSurface
            : undefined;
          out[k] = { aiId: v.aiId || 'companion', roomId: v.roomId ?? null, since: v.since, requestId: typeof v.requestId === 'string' ? v.requestId : undefined, ...(chatSurface ? { chatSurface } : {}), ...(v.recoveryOnly === true ? { recoveryOnly: true } : {}),
            ...(v.holdManualResend === true ? { holdManualResend: true } : {}),
            ...(evidence ? { compactDeferred: { ...evidence, requestId: v.requestId, message: v.compactDeferred.message, channel: 'claude' } } : {}),
            ...(Number.isSafeInteger(v.expectedAttempt) && v.expectedAttempt > 0 ? { expectedAttempt: v.expectedAttempt } : {}),
            ...(Number.isFinite(v.autoWindowFrom) && v.autoWindowFrom > v.since && v.autoWindowFrom <= Date.now() ? { autoWindowFrom: v.autoWindowFrom } : {}) };
        }
      }
    }
    return out;
  } catch { return {}; }
}
function savePendingAll(map: Record<string, PendingEntry>): void {
  try {
    if (Object.keys(map).length) localStorage.setItem(PENDING_KEY, JSON.stringify(map));
    else localStorage.removeItem(PENDING_KEY);
  } catch { /* 隐私模式等写不进就算了 */ }
}
function writePending(aiId: string, roomId: string | null, requestId?: string, chatSurface?: ChatSurface): void {
  const map = readPendingAll();
  const key = streamKey(aiId, roomId), prior = map[key];
  map[key] = { aiId, roomId: roomId || null, since: Date.now(), requestId, ...(chatSurface ? { chatSurface } : {}),
    ...(prior?.requestId === requestId && prior.compactDeferred ? { since: prior.since, recoveryOnly: true, compactDeferred: prior.compactDeferred } : {}) };
  savePendingAll(map);
  schedulePendingPoll(); // 二九〇批：有回复在等就启动轮询兜底——回复写好后即使WS半死链也能几秒内HTTP拉回,治"退出App回来等不到"
}
// 传 key = 只清那一条会话的标记(别的角色还在生成的不动)；不传 = 全清(强制复位用)。
function clearPending(key?: string): void {
  if (key === undefined) { try { localStorage.removeItem(PENDING_KEY); } catch { /* ignore */ } return; }
  const map = readPendingAll();
  if (map[key]) { delete map[key]; savePendingAll(map); }
}
/** 一一〇六批·只读：该角色私聊是否还有持久"正在生成"标记（刷新/重开后槽尚未恢复也算在途）。供塔罗等用户随时触发的入口禁用派发按钮。 */
export function privateReplyPendingFor(aiId: string): boolean {
  return privatePendingMarkerExists(aiId, readPendingAll());
}

// ── 二六八批·name自动换血(用户0720授权,小心做) ──────────────────────────────────
// 纯 CLI name(订阅A路、没选订阅模型)原本无自动换血——只无限续用一个会话、靠手动"开新窗口"。
// 现按用户设的轮数阈值(role.sessionRotateN，与B路同一个设置)自动换血：**回复彻底结束后**才静默重开
// 底层 CLI 会话(等于B路无感换会话)——屏幕聊天记录不清、记忆照常注入承接、不碰代理/缓存/静态IP。
// 只在续用轮数 ≥ 用户填的数才换，绝不早换(阈值=0/关则永不自动换)。计数存 localStorage 抗刷新。
const CLI_ROUNDS_KEY = 'xy_cli_rounds';
function setCliRounds(ck: string, n: number): void {
  try { const m = JSON.parse(localStorage.getItem(CLI_ROUNDS_KEY) || '{}'); m[ck] = Math.max(0, n | 0); localStorage.setItem(CLI_ROUNDS_KEY, JSON.stringify(m)); } catch { /* 隐私模式写不进就算了,大不了不换血 */ }
}
export function resetCliRounds(ck: string): void { setCliRounds(ck, 0); } // 手动开新窗口时也清零(ChatWindow调)
// 四八七批后聊天不再允许回落到项目Claude CLI；仅在订阅服务本身缺失时返回true，
// 让旧UI显示不可用口径。正常生产配置下A路就是官方bridge，也使用token换血实账。
export function isCliChatRole(role: Pick<Role, 'transportMode'> & { subModel?: string }): boolean {
  if (role.transportMode !== 'A') return false;
  const ss = useAppStore.getState().subscriptionService;
  return !(ss.baseUrl && ss.apiKey);
}
// 旧CLI轮数只留给“手动开新窗口时清旧本机计数”的向后兼容；真实换血以bridge token账为准。

// All channels share user identity. Actual operational capabilities are described
// separately; words or headings in the persona do not authorize deleting it.
function sanitizePersonaForB(persona: string): string {
  // User-authored identity cannot be discarded by ordinary words or headings.
  return persona;
}
function isCurrentRequestReceipt(requestId: string, attemptNo?: unknown): boolean {
  const pending = Object.values(readPendingAll()).find(entry => entry.requestId === requestId);
  if (pending?.roomId != null) return true; // Cloud group plans retain their own cursor/attempt authority.
  if (pending?.expectedAttempt && (attemptNo === undefined ? 1 : attemptNo) !== pending.expectedAttempt) return false;
  return preparedChatTransport.isCurrentDeliveryAttempt(requestId, attemptNo);
}
function pausePreparedReceipt(key: string, requestId: string): void {
  const all = readPendingAll(), pending = all[key];
  if (pending?.requestId !== requestId) return;
  // Preserve the original clock and retry policy. Only the custody fence pauses
  // transport; a later authoritative ordinary failure keeps its existing policy.
  useChatStore.setState(s => {
    const cur = s.streams[key];
    return cur?.requestId === requestId ? { streams: { ...s.streams, [key]: { ...cur,
      recovering: false, recoveryPaused: true, statusText: '原件已保留，正在核对；不会自动重发' } } } : {};
  });
}
function holdCompactDeferredRequest(key: string, requestId: string, message: unknown, channel: unknown, attemptNo?: unknown): boolean {
  const evidence = parseRoleCompactDeferred(message, channel);
  const pending = readPendingAll(), original = pending[key];
  const slot = useChatStore.getState().streams[key];
  if (!evidence || !requestId || original?.requestId !== requestId || slot?.requestId && slot.requestId !== requestId
    || !isCurrentRequestReceipt(requestId, attemptNo)) return false;
  const compactDeferred: CompactDeferredRequest = { ...evidence, requestId, message: String(message), channel: 'claude' };
  const { autoWindowFrom: _ackWindow, ...held } = original;
  pending[key] = { ...held, recoveryOnly: true, compactDeferred };
  savePendingAll(pending);
  void preparedChatTransport.acceptDelivery(requestId, 'deferred', attemptNo);
  useChatStore.setState((state) => {
    const current = state.streams[key];
    if (current?.requestId && current.requestId !== requestId) return {};
    return { streams: { ...state.streams, [key]: { ...(current || { content: '', thinking: '', messageId: null,
      aiId: original.aiId, roomId: original.roomId }), requestId, compactDeferred,
      recovering: false, recoveryPaused: true, statusText: evidence.reason === 'physical-burden-incomplete'
        ? '原窗口的用量证据不完整，原请求已保留' : '同窗压缩等待中，原请求已保留', updatedAt: Date.now() } } };
  });
  return true;
}

// ===== 支柱一：稳定前缀 =====
// 系统提示只放"变化慢"的内容：人设 + 用户档案 + 永不忘/高重要度核心记忆。
// 按角色缓存 5 小时、蒸馏/折叠不使其失效 → 厂商的"自动前缀缓存"能稳定命中、真省钱。
// 易变的(本轮相关记忆 + 当前时间)不放这里，改由 retrieveDynamicMemory 放到最后一条消息上(见 sendMessage)。
// opts.noEpochBump保留为旧调用兼容参数；当前任何调用方构建／刷新提示词都不准改会话代数。
// 七〇八〇批·稳定前缀漂移只读诊断（判据与边界见 utils/stablePrefixDrift.ts 头注）。
// 只在这次重建出的稳定前缀与上次不同时上报一条结构信息：是哪一段、哪个开关变了。
// 只写哈希/长度/能力 id，不落任何提示词正文；自身异常全部吞掉，绝不影响构建与聊天。
function noteStablePrefixDrift(roleId: string, input: PrefixSignatureInput): void {
  try {
    const storage = typeof localStorage === 'undefined' ? null : localStorage;
    const prev = readPrefixSignature(storage, roleId);
    const sig = buildPrefixSignature(input, prev?.builds || 0);
    savePrefixSignature(storage, roleId, sig);
    const drift = describePrefixDrift(prev, sig, input.bootMs);
    if (!drift) return;
    reportStablePrefixDrift(`syspfx ${drift.keys.join('+')} len=${sig.len}`, drift.detail);
  } catch { /* 只读诊断，绝不打扰构建 */ }
}

export async function buildRoleSystemPrompt(role: Role, _opts?: { noEpochBump?: boolean }): Promise<string> {
  const globalGeneration = rolePromptGlobalGeneration;
  const roleGeneration = rolePromptGenerations.get(role.id) || 0;
  const cached = rolePromptCache.get(role.id);
  // 一八〇批补丁2·治"绑预设=每句烧一次全量重写"：旧写法绑预设的角色**每轮**重建系统提示(为了预设编辑
  // 即时生效)，但重建会带进三处活数据(核心记忆排序/相处气息vibe/情感自评数值)——任何一处变一个字，
  // 官方前缀缓存整包作废、2~3万token按1.25倍价全量重写。0716逐笔账本实锤：10句里3句全量重写，烧掉六成消耗。
  // 现在：预设**文本本身**变了才立刻重建(编辑照样即时生效)；没变就和无预设角色一样走1小时稳定前缀。
  // vibe/自评/核心记忆本来就是"慢层"设计(见头注：只放变化慢的内容)，最迟1小时进提示，零降质。
  const appState = useAppStore.getState();
  // 九四〇批(八三一移交V1)：预设/常驻世界书里的 {{user}}/{{char}} 展开成真名再进稳定层（此前字面量直喂模型，
  // 游戏卡有 applyCardMacros 主聊天没有）。展开结果只随改名变化；下方快路径按展开后文本比对，改名即合法重建一次。
  // 一〇二六批：全量宏接入稳定层——时钟族用快照 macroNow（缓存可用就沿用旧快照→逐字节复现；
  // 真重建才取新时刻），pick/random 定种子，变量读 stat_data 快照、写宏不落盘。
  const macroNow = cached && Date.now() - cached.builtAt < ROLE_PROMPT_TTL_MS
    ? (cached.macroNow ?? cached.builtAt)
    : Date.now();
  const cachedFresh = cached && Date.now() - cached.builtAt < ROLE_PROMPT_TTL_MS ? cached : undefined;
  const macroVarSnapshot = stableMacroVarSnapshot(role, cachedFresh);
  const tavernMacros = roleStableTavernMacros(role, appState, macroNow, { vars: JSON.parse(JSON.stringify(macroVarSnapshot.vars)), globalVars: JSON.parse(JSON.stringify(macroVarSnapshot.globalVars)) });
  const psNow = role.presetId ? (assemblePreset(appState.presets.find((p) => p.id === role.presetId), tavernMacros) || '') : '';
  // 极简默认不带稳定绑定世界书、身份世界书和情感手册（主动亲近＋脆弱的心）；开关存在极简档里，角色原件和原开关不动。
  const minimalSwitches = minimalStableSwitches(role);
  const stableWorldbook = minimalSwitches && !minimalSwitches.stableWorldbookOn
    ? { beforeRole: '', afterRole: '' }
    : assembleStableWorldbook(role.worldbookIds, appState.worldbooks, { macros: tavernMacros });
  const stableWorldbookText = `${stableWorldbook.beforeRole}\u0000${stableWorldbook.afterRole}`;
  // 第五〇三批：身份世界书/用户资料属于稳定前缀，但用户点保存后必须立即生效。把其完整本机指纹纳入
  // 快路径判定，避免漏掉某个调用入口的显式 invalidate；指纹不上传、不打日志。
  const identityKey = `${identityPromptCacheKey(role, appState.userProfile)}${minimalIdentityKeySuffix(minimalSwitches)}`;
  const capabilityContext: StableCapabilityContext = {
    roleId: role.id,
    // 模式只改变本轮 user 活动块；角色原窗口的身份、记忆与能力 system 永远同一份。
    gameAssistantEnabled: false,
    innerVoiceEnabled: !!role.innerVoiceEnabled,
    toyEnabled: false,
    concernsEnabled: !!appState.companionConcerns,
    imageEnabled: checkImageService().ok,
  };
  const capabilityKey = stableCapabilityCacheKey(capabilityContext);
  if (cached
    && cached.globalGeneration === globalGeneration
    && cached.roleGeneration === roleGeneration
    && Date.now() - cached.builtAt < ROLE_PROMPT_TTL_MS
    && !(cached.stableIncomplete && Date.now() - cached.builtAt >= ROLE_PROMPT_INCOMPLETE_RETRY_MS)
    && (cached.presetText || '') === psNow
    && (cached.stableWorldbookText || '\u0000') === stableWorldbookText
    && cached.identityKey === identityKey
    && cached.capabilityKey === capabilityKey) return cached.prompt;

  const high = useAppStore.getState().memoryHighImportance || 7;
  const core = new Set<string>();
  let coreText = '';
  // 三五二批：App重载后远端慢层若短暂失败，继续用本机最后一次成功快照；V2失败时不切成
  // 另一套legacy核心造成假systemHash。成功且内容真的变化仍照常刷新，绝不冻结真实记忆更新。
  const stableLayer = await loadStableRoleLayer(role.id, high);
  const coreRecords = stableLayer.core?.records || [];
  for (const record of coreRecords) core.add(record.content); // 动态检索按原始正文排除，避免稳定绝对日期与动态相对日期口径打架
  if (coreRecords.length) coreText = coreRecords
    .map((record) => `- ${formatMemoryWithProvenance(
      stripGenericStageDirections(stableCoreDisplay(record)),
      {
        sourceKind: record.sourceKind,
        sourceRef: record.sourceRef,
        category: record.category,
        derivedKind: record.derivedKind,
      },
    ).slice(0, 200)}`)
    .filter((line) => line.length > 2)
    .join('\n');

  // 中性：只给"自我描述(人设，你自己写的)"和"记忆事实"。不加任何扮演/语气/长度的硬指令——他们是做自己，不是演角色。
  const parts: string[] = [];
  const compositionItems: CompositionItem[] = [];
  const addPart = (id: string, category: CompositionItem['category'], text: string) => {
    parts.push(text);
    compositionItems.push({ id, source: category, category, chars: text.length });
  };
  // 「我自己」用户档案：让每个角色都知道在跟谁说话（全局共享，软策略——只陈述事实，不下指令）
  const up = appState.userProfile;
  const identityBook = resolveIdentityWorldbook(role.identityWorldbook);
  const identityBookBlock = minimalSwitches && !minimalSwitches.identityWorldbookOn ? '' : buildIdentityWorldbookBlock(role, up?.name);
  const emotionManualOff = !!minimalSwitches && !minimalSwitches.emotionManualOn;
  const proactiveClosenessBlock = emotionManualOff ? '' : buildProactiveClosenessBlock(role);
  const fragileHeartBlock = emotionManualOff ? '' : buildFragileHeartBlock(role);
  // 旧酒馆世界书的确定性常驻条目属于慢变资料：↑Char 在角色定义前、↓Char 在角色定义后。
  // 以前它们每8轮又塞进一次动态尾，既重复又让历史发福；现在只在绑定/保存变化后更新一次 systemHash。
  if (stableWorldbook.beforeRole) addPart('worldbook-before', 'worldbook', stableWorldbook.beforeRole);
  if (proactiveClosenessBlock) addPart('proactive-closeness', 'role', proactiveClosenessBlock);
  if (fragileHeartBlock) addPart('fragile-heart', 'role', fragileHeartBlock);
  // 占位符替换(VCP Agent-TVS)：人设里写的 {{char}}/{{user}}(及中文别名)在此换成角色名/用户名。只换稳定量，不碰缓存。
  // 一〇二六批：人设（含酒馆卡导入人格）过全量宏 stable 口径——卡字段/变量快照/定种子随机都能展开，
  // 时钟族冻结在 macroNow 快照；逐字节复现规则与预设/世界书稳定层完全一致。
  if (role.persona?.trim()) {
    const personaText = substituteVars(role.persona.trim(), { charName: role.name, userName: up?.name });
    addPart('role-definition', 'role', sanitizePersonaForB(expandTavernMacros(personaText, tavernMacros, { scope: 'stable' })));
  }
  if (stableWorldbook.afterRole) addPart('worldbook-after', 'worldbook', stableWorldbook.afterRole);
  const userProfileBlock = buildUserProfileBlock(up);
  if (userProfileBlock) addPart('user-profile', 'other', userProfileBlock);
  // 只开放两个稳定位置；绝不把整本世界书塞进每轮动态尾部。默认沿用 AionsHome 的“身份资料在记忆前”。
  if (identityBookBlock && identityBook.injectionPosition === 'before-memory') addPart('identity-worldbook', 'worldbook', identityBookBlock);
  if (coreText) addPart('core-memory', 'memory',
    '关于你、需要长期记得的（行首〔〕只说明来源；只有〔ta当时说〕能当作ta的原话，来源未标明的旧记不要擅自归给任何一方）：\n'
    + coreText,
  );
  if (identityBookBlock && identityBook.injectionPosition === 'after-memory') addPart('identity-worldbook', 'worldbook', identityBookBlock);
  // 相处气息(vibe)已整体下线（二一五批·用户0718拍板"删了，怕它再把额度缓存搞崩"）：它是往系统提示里
  // 掺慢变数据的外来设计，每次更新=该角色厂商前缀缓存整包重写。历史遗产不动：传承快照里冻结的旧vibe照常回放。
  // 性格延续（一四三批·治用户0715"开新窗口性格有差异"）：TA的情感自评（persona_values——TA自己写的
  // [情感:]自评+人设进化慢慢长出来的那张雷达）以前只是面板展示，从没回到TA自己眼前——
  // 新窗口只有人设模板+事实记忆，"这段时间长成什么样"蒸发了，TA只能从模板冷启动，就显得像换了个人。
  // 现在翻译成一句TA自己的底色带上。软策略红线：是TA自己的自评不是设定，只描述、不定规矩、会继续变。
  if (stableLayer.persona?.line) addPart('persona-values', 'persona', stableLayer.persona.line);
  // 功能感知 + 记忆读写(策略"功能感知打通")。陈述事实/能力，不下语气或扮演的硬指令(软策略红线)。
  // 关键：把记忆说成"自动读、能主动写"，而不是"要你去调工具/数据库"——这样 agent 型模型(Antigravity/codex)
  // 不会跑去找工具/谈连不上，又确实知道自己有记忆和这些功能。
  parts.push(buildStableCapabilityBlock(capabilityContext));
  compositionItems.push({ id: 'capability-registry', source: 'skill', category: 'skill', chars: parts[parts.length - 1].length });
  addPart('system-conversation-rule', 'rules', '· 已有资料自然用于对话，无需主动讲解系统、模型、工具或存储等幕后实现。');
  // 风格锚(一七三批·用户点头)：对冲"对话越长回复越短"的模型天性。软策略红线内——只解除枷锁、
  // 不定长度规矩：说的是"你有说多说少的自由"，不是"你必须说多长"。
  addPart('system-expression-rule', 'rules', '· 篇幅随你此刻的心情和话题；不因聊天变长或先前回复短而被迫缩短。');
  // 预设：把启用的提示词段(按 prompt_order)拼成的文本放最前(总纲/越狱/风格规则)。用户在 TavernPage 编辑。
  // (补丁2：文本已在函数开头拼好=psNow，这里直接用，保证"存进缓存的"和"比对用的"是同一份)
  if (psNow) { parts.unshift(psNow); compositionItems.unshift({ id: 'preset', source: 'rules', category: 'rules', chars: psNow.length }); }
  const prompt = parts.join('\n\n');
  compositionItems.push({ id: 'system-separators', source: 'separators', category: 'separators', chars: Math.max(0, parts.length - 1) * 2 });
  const composition = compositionSection(compositionItems, prompt.length);
  // fresh本机快照也会在上面的await让出；失效后的旧候选不得提交诊断、缓存或返回。
  // prompt代数覆盖软身份编辑；慢层代数仍只由硬清理推进，重建会复用成功快照。
  if (globalGeneration !== rolePromptGlobalGeneration
    || roleGeneration !== (rolePromptGenerations.get(role.id) || 0)) {
    const currentRole = useAppStore.getState().roles.find((entry) => entry.id === role.id) || role;
    return buildRoleSystemPrompt(currentRole, _opts);
  }
  noteStablePrefixDrift(role.id, {
    prompt,
    presetText: psNow,
    worldbookText: stableWorldbookText,
    identityKey,
    capabilityKey,
    slowText: `${coreText}\n${stableLayer.persona?.line || ''}`,
    bootMs: typeof performance === 'undefined' ? undefined : performance.now(),
  });

  // 稳定慢层变化只刷新提示词，绝不 bump 会话代数。Claude 走 CLI system-prompt-snapshot（默认 on）：原 session 内
  // 线上 system 钉在会话首轮/上次压缩后记录的那份，这里的新文本只被桥接记录，要到下次压缩/换窗后首轮才送到模型
  //（SYSTEM-CHANGE-D25 §4，不是“同一 session 热更新”）；GPT旧thread继续
  // 使用原system，等既有上下文／轮数规则或手动开窗发生时再自然接管新版本。内容没变时只刷新builtAt。
  // 这条总闸覆盖人格/世界书/能力/模式、漫游、日记、规划、小游戏和部署更新，不能再各自发明换窗理由。
  rolePromptCache.set(role.id, { prompt, composition, builtAt: Date.now(), macroNow, macroVars: macroVarSnapshot.vars, macroGlobalVars: macroVarSnapshot.globalVars, core, presetText: psNow, stableWorldbookText, identityKey, capabilityKey, globalGeneration, roleGeneration, ...(stableLayer.checkedAt ? {} : { stableIncomplete: true }) }); // 仍存 core 给按需检索去重用
  return prompt;
}

// ===== 支柱三：哨兵 + 按需检索（核心逻辑在 memoryService，单一入口）=====
// 聊到某功能(日记/心情/待办…)时，搂出该功能表最近几条注入(策略§6 读)。只在提到时查，省 token。
const FEATURE_KEYWORDS: { re: RegExp; module: string; label: string }[] = [
  { re: /日记/, module: 'diary', label: '最近的日记' },
  { re: /心情|情绪|心境|开心|难过|不开心/, module: 'mood', label: '最近的心情' },
  // 督促台（2026-07-12晚·记忆互通补全）：放在 todo 前面——现在"任务/日程/目标"都记在督促台，
  // 老待办页兜底接住"待办/清单"。数据读服务器JSON零token；尊重「让TA知道」开关(见 retrieveFeatureContext)。
  { re: /任务|目标|进度|日程|安排|计划/, module: 'assistant', label: '督促台上的安排' },
  { re: /待办|todo|要做|清单/, module: 'todo', label: '最近的待办' },
  { re: /梦|做梦|梦境/, module: 'dream', label: '最近的梦' },
  { re: /点歌|听歌|音乐|歌单/, module: 'music', label: '最近点的歌' },
  { re: /碎碎念|念叨/, module: 'mumble', label: '最近的碎碎念' },
  { re: /心愿|想要|愿望|礼物|想买|种草|购物车|馋/, module: 'wish', label: 'ta 心愿单里想要的' },
  // 一七七批补漏：功能手册(buildRoleSystemPrompt)向TA承诺过"宠物/零花钱相关会自动出现"，
  // 但这两路以前根本不存在——TA被告知自己知道、实际拿不到，只能现编(假记忆风险)。
  { re: /零花钱|小金库|存了多少|钱包|心愿单/, module: 'money', label: 'TA自己的零花钱' },
  { re: /宠物|纪念品|小家伙/, module: 'pet', label: '家里宠物的近况' },
  // 二七四批·巡检修2：盲诗/论坛加进关键词直读（补强断链A1/A2——就算那条记忆淡了，说到"诗/论坛"也能翻出原板块）。
  { re: /盲诗|写诗|作诗|你们的诗|那首诗/, module: 'poem', label: '你们写的诗' },
  { re: /论坛|广场|发帖|帖子|发的那条/, module: 'forum', label: '论坛广场上最近' },
];
// 目标常驻小抄（第一一〇批·用户0713实锤"我在减肥，说想吃炸鸡TA却没反应"）：
// 任务/日程仍走上面的关键词按需注入（条数多、时效强），但【目标】是TA该一直放在心上的事——
// 关键词闸门会让"想吃炸鸡"这种没带'目标'字眼的话完全绕过它。改成：只要「让TA知道」开着，
// 每条消息都带一行极短的目标小抄（≤3条标题，几十token），语义上TA自己会接住"炸鸡vs减肥"。
// 5分钟缓存：不给每条消息加一次服务器往返。软策略：只给事实不教TA怎么劝。
let goalSnapCache = { at: 0, aiId: '', text: '' };
async function retrieveGoalAwareness(aiId: string): Promise<string> {
  if (Date.now() - goalSnapCache.at < 5 * 60000 && goalSnapCache.aiId === aiId) return goalSnapCache.text;
  let text = '';
  try {
    const d = await (await fetch('/api/assistant/state')).json();
    if (d?.cfg?.share && d?.cfg?.assistantId === aiId) {
      const gl = (d.goals || []).filter((x: any) => !x.doneAt).slice(0, 3).map((x: any) => String(x.title).slice(0, 30));
      if (gl.length) text = `ta正在坚持的目标（你一直放在心上，聊到相关的事自然会想起，不说教）：${gl.join('；')}`;
      // 二一四批·治"督促台跟聊天不通"（用户0718"发完督促消息，我说话TA没反应"）：催促只有Bark推送+一条
      // 低重要度记忆，用户回话不带"任务/目标"关键词时检索线/浮现线都不保证捞到——TA不知道自己刚催过人。
      // 确定性补法：过去2小时内刚发出的到点催促/1小时预提醒，随每条消息直接注入（搭目标小抄同一次请求
      // +5分钟缓存=零额外开销；注入在L4尾部动态区，不碰前缀缓存）。
      const nowMs = Date.now();
      const nudges: string[] = [];
      for (const t of (d.tasks || [])) {
        if (!t?.date || !t?.time || t.status === 'done') continue;
        const at = new Date(`${t.date}T${t.time}:00+08:00`).getTime();
        if (isNaN(at)) continue;
        if (t.atTime && nowMs - at >= 0 && nowMs - at <= 2 * 3600 * 1000) {
          nudges.push(`${t.time} 你用手机通知催过ta去做「${String(t.text).slice(0, 40)}」，就在刚才不久`);
        } else if (t.pre1h && at - nowMs > 0 && at - nowMs <= 65 * 60000) {
          nudges.push(`你刚提醒过ta：还有不到1小时就到「${String(t.text).slice(0, 40)}」（${t.time}）`);
        }
      }
      if (nudges.length) text = `${text ? `${text}\n` : ''}刚发生的督促（ta现在跟你说的话可能就是在回应它，自然接住就好）：${nudges.slice(0, 3).join('；')}`;
    }
    // 续期提醒不依赖督促台“让TA知道”开关：每一项在创建时已经明确绑定负责提醒的角色。
    // 只在到期前一天/当天进入既有L4动态尾，并继续走goal的8轮tailOnce，避免每句话反复催或破坏稳定缓存。
    const dueRenewals = (Array.isArray(d?.renewals) ? d.renewals : [])
      .filter((item: any) => item?.status === 'active' && item?.aiId === aiId)
      .map((item: any) => ({ item, days: renewalDaysLeft(String(item.targetDate || '')) }))
      .filter(({ days }: any) => Number.isFinite(days) && days >= 0 && days <= 1)
      .slice(0, 3)
      .map(({ item, days }: any) => `「${String(item.title || '').slice(0, 50)}」${days === 0 ? '今天' : '明天'}到期（${renewalDateLabel(String(item.targetDate || ''))}）${item.note ? `，备注：${String(item.note).slice(0, 80)}` : ''}`);
    if (dueRenewals.length) {
      const renewalLine = `续期提醒里现在要紧的事项（ta已经让你知道；聊到合适时自然提醒一次，不用每句话重复）：${dueRenewals.join('；')}`;
      text = `${text ? `${text}\n` : ''}${renewalLine}`;
    }
  } catch { /* 拿不到就这轮不带 */ }
  goalSnapCache = { at: Date.now(), aiId, text };
  return text;
}

async function retrieveFeatureContext(aiId: string, text: string): Promise<string> {
  const hit = FEATURE_KEYWORDS.find((k) => k.re.test(text));
  if (!hit) return '';
  // 待办/番茄只在对应空间页为这个角色显式开启“知情”后可读；关掉时连关键词直读也不能绕过。
  if (hit.module === 'todo' && !(useAppStore.getState().featureAwareRoleIds?.todo || []).includes(aiId)) return '';
  // 督促台：数据在服务器JSON(不在supabase)，单独取。只给"当前助手角色"且「让TA知道」开着时注入——
  // 用户明确关掉分享就一个字不带（隐私边界优先于便利）。
  if (hit.module === 'assistant') {
    try {
      const d = await (await fetch('/api/assistant/state')).json();
      if (!d?.cfg?.share || d?.cfg?.assistantId !== aiId) return '';
      const ds = bjDayKey();
      const tl = (d.tasks || []).filter((x: any) => x.date === ds || (!x.time && x.status !== 'done')).slice(0, 6)
        .map((x: any) => `- ${x.time ? x.time + ' ' : ''}${String(x.text).slice(0, 60)}${x.status === 'done' ? '（已完成）' : x.status === 'missed' ? '（过点没做）' : ''}`);
      const gl = (d.goals || []).filter((x: any) => !x.doneAt).slice(0, 3)
        .map((x: any) => { const dn = (x.steps || []).filter((s: any) => s.done).length; return `- 目标「${String(x.title).slice(0, 40)}」推进到 ${dn}/${(x.steps || []).length}`; });
      if (!tl.length && !gl.length) return '';
      return `督促台上ta的安排（你一直帮ta惦记着，聊到自然想起就好）：\n${[...tl, ...gl].join('\n')}`;
    } catch { return ''; }
  }
  // 论坛：是大家共用的广场，用户帖 ai_id='user'、各角色帖各自 ai_id——按当前角色查会漏掉用户的帖，
  // 所以单独取"最近整条广场"(不按 ai_id)，带上是谁说的。二七四批·修2。
  if (hit.module === 'forum') {
    try {
      const { data } = await supabase.from('forum_posts').select('author_name,content')
        .order('created_at', { ascending: false }).limit(5);
      if (!data?.length) return '';
      const lines = data.map((r: any) => `- ${String(r.author_name || '某人').slice(0, 12)}：${String(r.content).replace(/\s+/g, ' ').slice(0, 60)}`).join('\n');
      return `${hit.label}（你们那个小广场，聊到自然想起就好）：\n${lines}`;
    } catch { return ''; }
  }
  // 宠物：记忆归在 pet:home 名下(全家共有的宠物)，不在角色自己的 ai_id 下——单独取。
  if (hit.module === 'pet') {
    try {
      const { data } = await supabase.from('companion_memory').select('content')
        .eq('ai_id', 'pet:home').eq('archived', false)
        .order('created_at', { ascending: false }).limit(4);
      if (!data?.length) return '';
      const lines = data.map((r: any) => `- ${String(r.content).replace(/\s+/g, ' ').slice(0, 80)}`).join('\n');
      return `${hit.label}（家里养的宠物，你们都认识它）：\n${lines}`;
    } catch { return ''; }
  }
  try {
    let rows = await fetchModuleRows(aiId, hit.module);
    if (!rows || !rows.length) return ''; // 二四九批：null=查询失败，与空表同样安静跳过
    // 心愿池"加权打捞"：滤掉已送到的，按优先级(priority 小=更想要)排，让角色先想起最想要的那几件。
    if (hit.module === 'wish') {
      rows = rows.filter((r: any) => r.status !== 'gifted').sort((a: any, b: any) => (a.priority ?? 999) - (b.priority ?? 999));
      if (!rows.length) return '';
      const wl = rows.slice(0, 4).map((r: any) => `- ${String(r.name || '').slice(0, 40)}${r.target_price ? `（约${r.target_price}元）` : ''}`).join('\n');
      return `${hit.label}（你记着ta念叨过、想要的东西，聊到自然想起来就好，别像推销）：\n${wl}`;
    }
    const lines = rows.slice(0, 4).map((r) => `- ${pickText(r).slice(0, 80)}`).join('\n');
    return `${hit.label}：\n${lines}`;
  } catch { return ''; }
}

// 语义检索(哨兵)：用"系统AI(优先)/角色通道"做一次极小 LLM 调用，从候选记忆里挑语义相关的下标。
// Claude 官方订阅不拿来做哨兵：没配系统AI时直接退回关键词/向量线，避免每轮聊天额外烧 5 小时额度。
// 召回闸门(借鉴 Ombre RecallPolicy)：太空泛/口水话(嗯、在吗、哈哈、继续…)不劳烦语义哨兵——
// 既省一次 LLM 往返(提速、少给 reclaude 这种慢通道加负担)，也少无谓地翻记忆。这类消息退回关键词线足够。
const VAGUE_RE = /^(嗯+|嗯呐|啊+|哦+|噢+|喔+|哈+|呵+|嘿+|嘻+|在吗|在不在|在么|好的?|行|中|是吗|是嘛|真的吗?|然后呢?|接着|继续|还有呢?|不知道|随便|都行|额+|唉+|哎+|ok|okk?|[。\.？\?！!\s~、，,…·]*)$/i;
async function semanticPickMemories(role: Role, userText: string, cands: string[], signal?: AbortSignal,
  guard?: PrivatePreparationGuard): Promise<number[] | null> {
  if (!useAppStore.getState().semanticRetrieval) return null;
  if (!cands.length || !userText) return null;
  const t = userText.trim();
  if (t.length < 3 || VAGUE_RE.test(t)) return null; // 太空泛 → 跳过哨兵，退回关键词线(省时)
  // 省额度档(手动开)：候选记忆只取前6条、每条截到80字，单次哨兵输入约省六成。默认关=现在完整召回。
  const economy = useAppStore.getState().sentinelEconomy;
  const list = (economy ? cands.slice(0, 6) : cands).map((c, i) => `${i}. ${c.slice(0, economy ? 80 : 120)}`).join('\n');
  const system = '你是记忆筛选器。给你用户刚说的一句话，和一组带编号的候选记忆。挑出"和这句话意思相关、有助于回应"的记忆编号，最多6个，按相关度从高到低。只输出编号，用英文逗号分隔（如 3,0,5）。都不相关就只输出 none。不要任何解释、不要多余字符。';
  try {
    // 关键：给语义排序调用一个硬超时(2秒)。中转站慢时立刻放弃→无缝退回关键词检索，绝不让它拖住正式回复。
    // (根治"回复特别久"：原来这步会串行等一次完整中转站往返，慢通道下能拖好几秒；2秒还没回就不等了、走关键词。)
    let out = ''; let usage: any = null;
    const sysP = resolveSystemAiConn();
    // 一二九批：系统AI配在桥接(:8787,CLI后端)上时**跳过哨兵**——CLI冷启动远超哨兵的2秒上限，
    // 前端2秒就放弃了、但那次调用已经发出去在后台白烧（服务器不撤销上游请求）。桥接当系统AI时
    // 哨兵一律退回关键词+向量线（零额外调用）；蒸馏/摘要这类不赶时间的活照常用桥接系统AI。
    if (sysP && isBridgeBase(sysP.baseUrl)) return null;
    if (sysP || resolveSystemAiFallbackConn()) {
      // 系统AI线(带保底)：主系统AI失灵自动切保底通道，界面会亮出来(第九十六批)
      // purpose+钥匙（一二七批补丁5）：系统AI在桥接上时哨兵吃resume只发增量（类型分线+2小时块，93批红线）
      const complete = () => sysAiComplete({ system, messages: [{ role: 'user', content: `用户这句话：${userText}\n\n候选记忆：\n${list}` }], maxTokens: 40, purpose: 'sys-sentinel-background', convKey: `bg:sys-sentinel:${role.id}:${Math.floor(Date.now() / 7200000)}` }, { timeoutMs: 2000, signal });
      const started = guard ? await guard(complete) : { started: true as const, value: complete() };
      const r = started.started ? await started.value : null;
      if (!r) return null;
      out = r.text; usage = r.usage;
    } else {
      const conn = resolveRoleConn(role);
      if (!conn || !conn.baseUrl || !conn.apiKey) return null;
      if (isClaudeOfficialBridgeConn(conn)) return null;
      // 一三二批：129批"哨兵遇桥接跳过"只堵了系统AI线，这条角色通道兜底线漏了同款洞——
      // 角色连接在桥接(CLI)上时冷启动远超2秒，前端放弃但上游照跑=每轮白烧一次。同规矩跳过，退回关键词+向量线。
      if (isBridgeBase(conn.baseUrl)) return null;
      const complete = () => fetchRelayCompletion('/api/relay-complete', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.model, system, purpose: 'sys-sentinel-background', messages: [{ role: 'user', content: `用户这句话：${userText}\n\n候选记忆：\n${list}` }], maxTokens: 40 }),
        signal: signal
          ? ((AbortSignal as any).any?.([signal, AbortSignal.timeout(2000)]) || signal)
          : AbortSignal.timeout(2000),
      }, { fetcher: fetch });
      const started = guard ? await guard(complete) : { started: true as const, value: complete() };
      if (!started.started) return null;
      const resp = await started.value;
      const res = await resp.json().catch(() => ({}));
      if (!resp.ok) return null;
      out = String(res?.text || ''); usage = res?.usage;
    }
    // 哨兵的 token 也计入统计 + 该角色分账
    if (usage) useAppStore.getState().addRelayTokenUsage(usage, role.id);
    if (/none/i.test(out) && !/\d/.test(out)) return [];      // 明确"无相关"
    const nums = (out.match(/\d+/g) || []).map(Number);
    return nums.length ? nums : null;                          // 没解析到数字 → 退回关键词线
  } catch { return null; }
}

// 软框架文案：明确"这是背景、别复述"——治用户反馈"角色老把记忆逐条念给我听"。是你本来就知道的事，自然聊就好。
// 一二七批加时间锚（治"把几天前晚上的事当成现在"）：每条记忆开头的方括号标了是什么时候的事，都是已经过去的。
const MEM_FRAME_PREFIX = '（下面几条是这会儿浮起的旧记。方括号是发生时间，行首〔〕是来源归属：只有〔ta当时说〕能当作ta的原话；〔我当时说〕是你自己的话，〔共同经历／我的跨板块经历／板块记录／对话整理〕不是ta的逐字原话，〔旧记·说话人未标明〕不能猜说话人。已确认事实和待确认线索以各行标签为准；它们发生在过去，现在时间以下方为准。怎样谈起由你自己决定）：\n';
const EXPLICIT_MEMORY_FRAME_PREFIX = '（ta在主动询问过去。以下是本次从同一记忆库找回的记录；方括号是时间，行首〔〕是来源，只有〔ta当时说〕是ta原话。标为“明确记录”的事实表示本次已经想起；先前的“不记得／没存到”只是当时未取到，不能覆盖本次记录，也不要让ta重述。未记录的细节可诚实说不确定，怎样表达由你决定）：\n';
// 八五〇批·记忆帧瘦身：上面的全帧约170字，每个记忆轮都随行——记忆行本身每轮不同，块级once账本
// 拦不住"帧+行"拼块，规则说明遂逐轮重发。有状态会话(Claude session/GPT thread)里这段说明8轮内
// 早已在历史中，重发只产生cache_write、不添任何信息。8轮内的后续记忆轮改用这句短帧：压缩重申
// "时间锚/来源归属/是过去"三条硬规则（可独立成立，不依赖读者翻旧账），每行自带的〔〕标注一字不动。
// 显式点名追问与无状态API（每轮从零重建请求）永远全帧——质量红线不让步。
const MEM_FRAME_LITE = '（又浮起几条旧记，方括号=发生时间、行首〔〕=来源归属，规则同前：只有〔ta当时说〕是ta原话；都是过去的事，怎样谈起由你自己决定）：\n';
// 普通材料也可能分入证据框，连闭合标记/直接命中标记与分隔换行一起预留。
const DAILY_MEMORY_FRAME_CHARS = frameRecallEvidenceBlocks([MEM_FRAME_PREFIX, EXPLICIT_MEMORY_FRAME_PREFIX],
  [EXPLICIT_MEMORY_FRAME_PREFIX], { directHit: true }).length + 2;

// 双库合并后的唯一注入预算真相：点名追忆保深度；普通轮按主库证据量收口，
// 防主库与 Ombre 各自合理、合在一起却重新变成固定肥包。预演工具复用同一函数。
// 短而未命中当前主题的普通句子只留一段最相关摘要：这类轮的多条旧记既没有直接回答价值，
// 又会在 Claude resume 中形成稳定的千字级读租。显式追忆和直接主题命中不走这条省额线。
function memoryInjectionLimit(recallWide: boolean, primaryCount: number, shortLowSignal = false): number {
  if (recallWide) return 9;
  if (shortLowSignal) return 1;
  return primaryCount <= 1 ? 2 : 4;
}

/**
 * Minecraft 跨局 sidecar 的内容寻址身份块。它不再参与物理窗口 key/systemHash；
 * 角色慢层变化只会让这个有界块热更新一次，不会制造新的冷 sidecar。
 */
function buildMinecraftSidecarSystemPrompt(role: Role): string {
  const app = useAppStore.getState();
  const macros = { user: app.userProfile?.name?.trim() || '用户', char: role.name };
  const preset = role.presetId ? (assemblePreset(app.presets.find((p) => p.id === role.presetId), macros) || '') : '';
  const worldbook = assembleStableWorldbook(role.worldbookIds, app.worldbooks, { macros });
  const identity = buildRoleIdentityForFeature(role, app.userProfile, 10_000);
  const capabilityContext: StableCapabilityContext = {
    roleId: role.id,
    gameAssistantEnabled: isGameAssistantRole(role),
    innerVoiceEnabled: !!role.innerVoiceEnabled,
    toyEnabled: false,
    concernsEnabled: !!app.companionConcerns,
    imageEnabled: checkImageService().ok,
  };
  return [
    preset,
    worldbook.beforeRole,
    identity,
    worldbook.afterRole,
    buildStableCapabilityBlock(capabilityContext),
    '· 已有资料自然用于对话，无需主动讲解系统、模型、工具或存储等幕后实现。',
    '· 篇幅随你此刻的心情和话题。',
  ].filter(Boolean).join('\n\n').slice(0, 2_200);
}
// 全角色向量候选(pgvector)：把 query 实时嵌入(bge-m3)→调 match_role_memory RPC 拿语义命中，喂给检索线当候选。
// 开关关/嵌入不可用/RPC失败一律返回 []，无缝退回关键词线。name的 Ombre 正常时不会进这里；
// Ombre 故障回退时会按本轮剩余预算缩短嵌入等待，不能让可选向量再次拖掉关键词保底。
async function fetchVectorPool(aiId: string, text: string, embedTimeoutMs = 6000, signal?: AbortSignal,
  guard?: PrivatePreparationGuard): Promise<{ id: any; content: string; importance: number; similarity: number }[]> {
  if (!useAppStore.getState().vectorRetrieval) return [];
  const t = (text || '').trim();
  // 轻量哨兵闸门(零成本·省token)：太短 / 口水话寒暄(嗯、在吗、哈哈、好的…)不值得动昂贵的向量嵌入，直接跳过 → 退回浮现线保底。
  // 比"每轮跑一次LLM判断"更省(那反而多花token)；真需要找记忆的实质句子照常走向量。
  if (t.length < 3 || VAGUE_RE.test(t)) return [];
  const embed = () => signal?.aborted ? Promise.resolve(null) : embedOne(t, Math.max(300, Math.min(6000, embedTimeoutMs)), signal);
  const started = guard ? await guard(embed) : { started: true as const, value: embed() };
  if (!started.started) return [];
  const vec = await started.value;
  if (!vec) return [];
  try {
    const { data, error } = await supabase.rpc('match_role_memory', {
      query_embedding: toVectorLiteral(vec), match_ai_id: aiId, match_count: 12,
    }).abortSignal(signal || AbortSignal.timeout(6000));
    if (error || !Array.isArray(data)) return [];
    // 相似度下限(召回精调·增量#9)：bge-m3 余弦 < 0.40 基本是"意思不沾边"的噪声，滤掉→别把不相关记忆当语义命中顶上来。
    // 只作用于 opt-in 的向量路径，不碰已调好的关键词/浮现线。
    const VEC_SIM_FLOOR = 0.40;
    return (data as any[]).map((m) => ({ id: m.id, content: String(m.content || ''), importance: m.importance ?? 5, similarity: m.similarity ?? 0 })).filter((m) => m.content && m.similarity >= VEC_SIM_FLOOR);
  } catch { return []; }
}
// TA今天做过的事（一二八批·漫游互通）：读服务器 dayThread 只读口，5分钟缓存防每条消息一次往返。
// 拿不到时用上次的缓存顶着，绝不阻塞聊天。零LLM。
const dayThreadCache = new Map<string, { at: number; text: string }>();
export async function retrieveDayThread(aiId: string): Promise<string> { // export：聊天头部"TA的此刻"一行复用(一三五批)
  const c = dayThreadCache.get(aiId);
  if (c && Date.now() - c.at < 5 * 60000) return c.text;
  try {
    const d = await (await fetch(`/api/day-thread?aiId=${encodeURIComponent(aiId)}`, { signal: AbortSignal.timeout(4000) })).json();
    const text = String(d?.text || '').trim();
    dayThreadCache.set(aiId, { at: Date.now(), text });
    return text;
  } catch { return c?.text || ''; }
}

// V2共同活动账本：把漫游/游戏/论坛/规划/群聊等刚发生的事接回聊天。3分钟缓存、纯数据库读取、零LLM。
// 只进L4动态尾巴并过tailOnce，不触碰Claude稳定前缀，也不会每轮重复注入相同内容。
const recentActivityCache = new Map<string, { at: number; text: string }>();
let ledgerContextCache: { at: number; text: string } | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('pgy:activity-changed', ((event: CustomEvent<{ aiId?: string }>) => {
    const aiId = String(event.detail?.aiId || '');
    if (aiId) {
      recentActivityCache.delete(aiId);
      recentActivityCache.delete(`${aiId}|normal`);
      recentActivityCache.delete(`${aiId}|minimal`);
      recentActivityCache.delete(`${aiId}|group`);
    }
  }) as EventListener);
  window.addEventListener('pgy:personal-ledger-changed', () => { ledgerContextCache = null; });
  window.addEventListener('pgy:renewals-changed', () => { goalSnapCache = { at: 0, aiId: '', text: '' }; });
}
async function retrieveRecentActivityV2(aiId: string, query: string): Promise<string> {
  // qtext 在模糊短句下会在前面拼入 recentTail（含角色上一轮回复），显式活动点名只看最后一段用户本轮原话。
  const userQueryLine = String(query || '').split('\n').pop() || '';
  const explicitType = activityRecallType(userQueryLine);
  const roles = useAppStore.getState().roles;
  const roleQuotaMode = roles.find((r) => r.id === aiId)?.quotaMode;
  const ordinaryLimit = roleQuotaMode === 'minimal' ? 4 : 8;
  const cacheKey = `${aiId}|${explicitType || (roleQuotaMode === 'minimal' ? 'minimal' : 'normal')}`;
  const keyedHit = recentActivityCache.get(cacheKey);
  if (keyedHit && Date.now() - keyedHit.at < 3 * 60_000) return keyedHit.text;
  // 点名某类时直取该类；普通私聊一次取120条后按模式注入（正常/轻量8行、极简减半4行），避免高频活动撑肥尾巴。
  const rows = await withDeadline(
    explicitType
      ? fetchUnifiedEventsByType(aiId, explicitType, 100).catch(() => null)
      : fetchUnifiedEvents(aiId, 120, ['chat']).catch(() => null),
    3800,
    null,
  );
  if (!rows) return keyedHit?.text || recentActivityCache.get(`${aiId}|normal`)?.text || recentActivityCache.get(`${aiId}|minimal`)?.text || '';
  const now = Date.now();
  const typeLabel: Record<string, string> = { group_chat: '群聊', roam: '漫游', auto_wake: '醒来', game: '游戏', phone: '手机', forum: '论坛', plan: '规划', workbench: '工作台', diary: '日记', memory: '其他板块' };
  const speakerLabel = (event: any): string => {
    if (event.event_type !== 'group_chat') return '';
    const speakerId = String(event?.payload?.speaker_ai_id || '');
    if (event.actor_role === 'user') return '·ta';
    return speakerId ? `·${roles.find((r) => r.id === speakerId)?.name || '群友'}` : '';
  };
  const seen = new Set<string>();
  const todoAware = (useAppStore.getState().featureAwareRoleIds?.todo || []).includes(aiId);
  const candidates = rows.filter((e: any) => now - new Date(e.event_at).getTime() <= activityEventCutoffMs(String(e.event_type || ''), userQueryLine) && e.event_type !== 'chat')
    .filter((e: any) => todoAware || (e.source_kind !== 'todo_items' && e.source_kind !== 'pomodoro_records'))
    // 逐回合账只服务明确追问原话；普通私聊继续用收局里程碑，避免长剧情常驻动态尾反复耗额。
    .filter((e: any) => e.source_kind !== 'gamecard_turn' && e.source_kind !== 'coc_turn')
    .filter((e: any) => {
      const core = String(e.summary || '').replace(/（这趟还：[^）]*）\s*$/u, '').replace(/\s+/g, '').slice(0, 100);
      if (!core || seen.has(core)) return false;
      seen.add(core);
      return true;
    });
  let useful = candidates.slice(0, explicitType ? 10 : ordinaryLimit);
  if (!explicitType) {
    // 普通私聊至少保住最近一条游戏与一条群聊连续性，再按真实时间补满模式上限；不强迫角色复述。
    const pinned = ['game', 'group_chat'].map((type) => candidates.find((e: any) => e.event_type === type)).filter(Boolean);
    useful = [...new Set([...pinned, ...candidates])].slice(0, ordinaryLimit)
      .sort((a: any, b: any) => new Date(b.event_at).getTime() - new Date(a.event_at).getTime());
  }
  const text = useful.length ? `（你们最近在不同地方共同发生过这些事——只是连续性线索，不必逐条复述：\n${useful.map((e: any) => `- [${typeLabel[e.event_type] || e.event_type}${speakerLabel(e)}] ${String(e.summary).slice(0, 160)}`).join('\n')}）` : '';
  recentActivityCache.set(cacheKey, { at: Date.now(), text });
  return text;
}

async function retrieveLedgerContext(_aiId: string, query: string): Promise<string> {
  const appState = useAppStore.getState();
  if (!appState.boardToMemory || !appState.ledgerToMemory || !ledgerQueryIsRelevant(query)) return '';
  const hit = ledgerContextCache;
  if (hit && Date.now() - hit.at < 60_000) return hit.text;
  try {
    const now = new Date(Date.now() + 8 * 3600 * 1000);
    const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    const rows = await readPersonalLedger();
    const text = personalLedgerContext(rows, month);
    ledgerContextCache = { at: Date.now(), text };
    return text;
  } catch {
    return hit?.text || '';
  }
}

// 跨设备最近对话接续（第三六七批）：普通召回排除chat镜像的前提是"本机原文窗口已覆盖"，
// 换设备时该前提不成立。旧版只比“云端最新时间 > 本机最新时间”，但新设备当前这条消息先落云后，
// 会把它之前的跨设备差值遮住。现在每3分钟最多取一次最近40条，以消息ID判断云端原件本机是否已有；
// 注入端再过 tailOnce 账本。零模型、零新表、不碰稳定前缀。
interface CrossDeviceChatContext {
  text: string;
  latestAt: number;
  checked: boolean;
}
const EMPTY_CROSS_DEVICE_CHAT: CrossDeviceChatContext = { text: '', latestAt: 0, checked: false };
const crossDeviceChatCache = new Map<string, { at: number; context: CrossDeviceChatContext }>();
async function retrieveCrossDeviceChatContext(aiId: string): Promise<CrossDeviceChatContext> {
  const hit = crossDeviceChatCache.get(aiId);
  if (hit && Date.now() - hit.at < 3 * 60_000) return hit.context;
  try {
    let localNewest = 0;
    const localSourceRefs = new Set<string>();
    for (const m of useChatStore.getState().messages) {
      if (!m.roomId && (m.aiId || 'companion') === aiId && typeof m.content === 'string'
        && !isContextNoise(m.content)) {
        localSourceRefs.add(String(m.id));
        if (m.timestamp > localNewest) localNewest = m.timestamp;
      }
    }
    const rows = await fetchUnifiedEventsByType(aiId, 'chat', 40);
    // null means the shared timeline read failed; an empty array is a valid
    // confirmed timeline. Never turn a read failure into a false "checked".
    if (!rows) return hit?.context || EMPTY_CROSS_DEVICE_CHAT;
    const latestAt = rows.reduce((latest, row) => {
      const at = row?.event_at ? new Date(row.event_at as string).getTime() : 0;
      return Number.isFinite(at) ? Math.max(latest, at) : latest;
    }, 0);
    const st = useAppStore.getState();
    const uname = st.userProfile?.name?.trim() || '对方';
    const rname = st.roles.find((r) => r.id === aiId)?.name || 'TA';
    const text = buildCrossDeviceChatBlock(rows, localNewest, uname, rname, {
      knownSourceRefs: localSourceRefs,
    });
    const context = { text, latestAt, checked: true };
    crossDeviceChatCache.set(aiId, { at: Date.now(), context });
    return context;
  } catch {
    return hit?.context || EMPTY_CROSS_DEVICE_CHAT;
  }
}

const continuityCardCache = new Map<string, { at: number; text: string }>();
const lastSoloDedupKeyByRole = new Map<string, string>();
const lastColdStableProfileByRole = new Map<string, string>();
async function retrieveContinuityV2(aiId: string): Promise<string> {
  const hit = continuityCardCache.get(aiId);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.text;
  const text = await fetchContinuityCardV2(aiId).catch(() => '');
  continuityCardCache.set(aiId, { at: Date.now(), text });
  return text;
}

// 喜欢/不喜欢是相处里明确给过的反馈：走动态尾巴，不塞进稳定 system，避免每次点击都让
// Claude 前缀缓存整包失效。10分钟只读缓存 + 会话 tailOnce 去重，同一句最多每8轮提醒一次。
const preferenceTailCache = new Map<string, { at: number; rows: Array<{ content: string; sourceId: string }> }>();
export function invalidatePreferenceTail(aiId: string): void { preferenceTailCache.delete(aiId); }
if (typeof window !== 'undefined') {
  window.addEventListener('pgy:preference-changed', ((event: CustomEvent<{ aiId?: string }>) => {
    const aiId = String(event.detail?.aiId || '');
    if (aiId) invalidatePreferenceTail(aiId);
  }) as EventListener);
}
async function preferenceTailLine(aiId: string, queryText: string, maxRows = PREFERENCE_TAIL_MAX_ROWS): Promise<string> {
  const hit = preferenceTailCache.get(aiId);
  let rows = hit && Date.now() - hit.at < 10 * 60_000 ? hit.rows : null;
  try {
    if (!rows) {
      const { data, error } = await supabase.from('companion_memory')
        .select('content, source_id, created_at')
        .eq('ai_id', aiId).eq('category', 'preference').eq('archived', false)
        .order('created_at', { ascending: false }).limit(40);
      if (error) throw error;
      rows = ((data as any[]) || []).map((r) => ({
        content: compactResponseFeedback(String(r?.content || '')).slice(0, 180),
        sourceId: String(r?.source_id || ''),
      })).filter((r) => !!r.content);
      preferenceTailCache.set(aiId, { at: Date.now(), rows });
    }
    // 旧偏好没有本机原消息时仍能兜底，但必须和本轮有文字交集；不再把“最新4条”无关地每8轮全塞一次。
    const lines = rows
      .map((r) => ({ ...r, overlap: personalityTextOverlap(queryText, r.content) }))
      .filter((r) => r.overlap > 0)
      .sort((a, b) => b.overlap - a.overlap)
      .slice(0, Math.max(1, maxRows))
      .map((r) => {
        const label = r.sourceId.startsWith('pref-dislike-') ? '不太喜欢' : r.sourceId.startsWith('pref-like-') ? '喜欢' : '反馈';
        return `- ${label}：${r.content.slice(0, 150)}`;
      });
    const text = lines.length ? `（你们相处中，ta明确标过这些回应感受；它们只是帮助你理解ta的软线索，不是让你机械照抄：\n${lines.join('\n')}）` : '';
    return text;
  } catch {
    return '';
  }
}

function formatExplicitActivityEvidence(rows: ExplicitActivityEvidence[]): string {
  if (!rows.length) return '';
  const line = (row: ExplicitActivityEvidence) => {
    const day = row.eventAt ? String(row.eventAt).slice(0, 10) : '时间不详';
    const source = row.sourceKind === 'gamecard_turn' ? '剧情卡逐回合原件'
      : row.sourceKind === 'coc_turn' ? 'COC逐回合原件' : '群聊原话';
    const app = useAppStore.getState();
    const speaker = row.actorRole === 'user'
      ? (app.userProfile?.name?.trim() || '用户')
      : row.speakerAiId
        ? (app.roles.find((role) => role.id === row.speakerAiId)?.name || '群友角色')
        : row.sourceKind === 'gamecard_turn' || row.sourceKind === 'coc_turn' ? '共同对局' : '说话人不详';
    return `- [${day} · ${source} · ${speaker} · ${row.sourceRef.slice(0, 80)}] ${row.excerpt}`;
  };
  return `${EXPLICIT_MEMORY_FRAME_PREFIX}【共同时间线的原文证据】\n${rows.map(line).join('\n')}`;
}

const dynamicRetrievalOwners = new Map<string, Set<RetrievalSelectionOwner>>();
const dynamicRetrievalScopes = new Map<string, RetrievalSelectionOwner>();

function invalidateDynamicRetrievals(requestId: string): void {
  for (const owner of dynamicRetrievalOwners.get(requestId) || []) owner.active = false;
}

type DynamicRetrievalOptions = { inRoom?: boolean; roomId?: string | null; recentTail?: string; convKey?: string; recallIntentText?: string;
  onAmbientFrame?: (frame: AmbientMemorySourceFrame | undefined) => void;
  paidPreparation?: PrivatePreparationGuard;
  minimalWarmShortReuse?: boolean;
  // 一一一三 C3b：初始底座待送达时在同一候选池上按底座预算补选；只在本次检索被选中后发布。
  baseSupplement?: { limits: BaseSupplementLimits; onLines: (lines: string[]) => void } };

async function retrieveTurnDynamicMemory(
  role: Role, userText: string, opts: DynamicRetrievalOptions, requestId: string,
  isCurrent: () => boolean,
): Promise<string> {
  const id = String(requestId || '').trim();
  const owner: RetrievalSelectionOwner = { active: !!id && !cancelledRequestSet.has(id) };
  const scope = opts.convKey || JSON.stringify([role.id, opts.roomId || null]);
  const previous = dynamicRetrievalScopes.get(scope);
  if (previous) previous.active = false;
  dynamicRetrievalScopes.set(scope, owner);
  const owned = dynamicRetrievalOwners.get(id) || new Set<RetrievalSelectionOwner>();
  owned.add(owner);
  dynamicRetrievalOwners.set(id, owned);
  try {
    const selected = await withDeadline<PreparedRetrieval<string> | null>(
      retrieveDynamicMemory(role, userText, opts, (undo) => stashRetrievalUndo(role.id, undo, id)),
      7000, null,
    );
    // Select the actual race winner first. No producer, including same-tick losers,
    // may consume by consulting a flag before Promise.race settles.
    return commitSelectedRetrieval(selected, owner, () => cancelledRequestSet.has(id) || !isCurrent(), '');
  } finally {
    owner.active = false;
    owned.delete(owner);
    if (!owned.size && dynamicRetrievalOwners.get(id) === owned) dynamicRetrievalOwners.delete(id);
    if (dynamicRetrievalScopes.get(scope) === owner) dynamicRetrievalScopes.delete(scope);
  }
}

async function retrieveDynamicMemory(
  role: Role, userText: string, opts: DynamicRetrievalOptions, undo: (effect: () => void) => void,
): Promise<PreparedRetrieval<string>> {
  // 1110：用户语音条的「[我的语音 N秒｜…]」头只给角色听语气，召回查询与追忆判断只看转写。
  const text = spokenTextOfUserVoiceLine(userText || '').trim();
  if (!text) return () => '';
  // 群聊用“本轮+最近几句”扩大检索，但是否正在追忆只能看本轮原话；否则上一轮追忆会污染
  // 下一轮普通承接，连续制造证据框/recallHint。私聊不传该项，语义与旧版完全相同。
  const intentText = resolveRecallIntentText(text, opts?.recallIntentText);
  const recallStartedAt = Date.now();
  const memoryCommits: Array<() => void | Promise<void>> = [];
  // 一七九批·会话内去重（额度根治主刀）：带 convKey 时，同一条资料8轮内注入过就不重发——
  // 它还在会话历史里TA看得见，信息零损失；见 utils/tailDedup.ts 头注释。不带 convKey=行为与旧版逐字一致。
  const ck = opts?.convKey || '';
  const activeRetrievalMode = typeof isGameAssistantRole === 'function' && typeof activeClaudeRotationProfileName === 'function'
    ? (isGameAssistantRole(role) ? 'game' : activeClaudeRotationProfileName(role))
    : (role?.quotaMode === 'minimal' ? 'minimal' : role?.quotaMode === 'light' ? 'light' : 'normal');
  const sideOnceHorizon = activeRetrievalMode === 'minimal' ? 32 : activeRetrievalMode === 'light' ? 16 : 8;
  const once = (kind: string, s: string) => (ck ? tailOnce(ck, kind, s, sideOnceHorizon) : s);
  // 检索查询补语境(2026-07-10 §L收尾)：短句/代词句("那件事怎么样了""继续说上次的")单看这一句，
  // 向量和关键词都搜不准。这类句子把最近一小段对话混进"查询词"（群聊路早这么做了，单聊补齐）。
  // 只影响找记忆的查询，不改发给角色的消息；明确的长句不混（防上一话题的词把本句盖过）。
  // “还记得海港书店吗”虽然短，却已经给了明确名字；若仍拼上前两条聊天，上一话题会污染召回，
  // 甚至让连续考两个名字时第二个被第一个盖住。只有没有真实话题词的短句/代词句才补 recentTail。
  const namedRecall = /记得|想起|忘了|忘记/.test(intentText) && archiveRecallTerms(intentText).length > 0;
  const contextualRecall = refersPastMemory(intentText) && archiveRecallTerms(intentText).length === 0;
  // 一四二〇批：裸名字短问句也已经自带完整话题。“海港书店呢？”若按“<24字=模糊”拼入上两句，
  // 上一话题会在关键词/向量查询里抢位；由纯函数只给真正的代词句/自然跟话补最近语境。
  const qtext = composeMemoryRecallQuery(text, opts?.recentTail);
  const recallQueryTerms = archiveRecallTerms(qtext);
  const recallWide = (namedRecall || contextualRecall || refersPastMemory(intentText)) && recallQueryTerms.length > 0;
  // 直接问“X是什么/是谁”同样需要事实证据层的完整注意力租约；不扩候选池，只避免
  // 短帧提示让模型把定义性记忆当成普通背景。
  const evidenceRecall = isRecallAnswerEvidenceRequest(intentText);
  const dailyProfile = resolveDailyMemoryProfile(role, isGameAssistantRole(role) ? 'game' : activeClaudeRotationProfileName(role));
  const memoryAllowed = dailyProfile.dailyMemoryChars > 0 || recallWide || evidenceRecall
    || (opts.baseSupplement?.limits.dailyMemoryChars ?? 0) > 0;
  const gameEvidenceRecall = explicitGameEvidenceQueryIsRelevant(intentText);
  // 只有群游戏助手按房间隐私边界隔离普通私聊动态材料；私聊游戏助手仍是同一个角色的
  // 同一份连续记忆。群里仅在用户明确追忆、问定义或问原文时点查当前房间原件。
  if (isGameAssistantRole(role) && opts?.inRoom) {
    if (!evidenceRecall && !gameEvidenceRecall && !/原文|怎么写|如何写|设定|定义/.test(intentText)) return () => '';
    const rows = await withDeadline(
      fetchExplicitActivityEvidence(role.id, qtext, { roomId: opts?.roomId || null, limit: 3 }),
      4500,
      [],
    );
    const exactBlock = formatExplicitActivityEvidence(rows);
    return () => exactBlock ? frameRecallEvidenceBlocks([exactBlock], [exactBlock], { directHit: true }) : '';
  }
  const exactEvidenceP = evidenceRecall || gameEvidenceRecall
    ? withDeadline(fetchExplicitActivityEvidence(role.id, qtext, { roomId: opts?.roomId || null, limit: 3 }), 4500, [])
    : Promise.resolve([] as ExplicitActivityEvidence[]);
  const blocks: string[] = [];
  const recallEvidenceBlocks = new Set<string>();
  let directRecallEvidence = false;
  let localWindowRecall = '';
  if (windowRecallQueryIsRelevant(intentText)) {
    const local = useChatStore.getState().messages.filter(
      (message) => !message.roomId
        && (message.aiId || 'companion') === role.id
        && !isContextNoise(message.content),
    );
    localWindowRecall = buildWindowRecallMatches(
      continuityMessages(local),
      local.slice(-8).map((message) => message.id),
      intentText,
      { maxChars: 900, maxRows: 3 },
    );
  }
  // 功能/手机/牵挂/纪念日等各路互不依赖、也不依赖主记忆检索 → 提前并行发起，把这些往返
  // 藏在主记忆检索(向量嵌入+语义重排)的耗时后面。只提速，注入的内容与顺序逐字不变。
  // 四八九批：跨设备聊天镜像同时是“本机时间是否完整”的校验源，先启动一次共享promise；
  // 手机自动瞥一眼会等待这份只读结果，避免把新设备本机的旧间隔误当成真实久别。
  const crossDeviceP = withDeadline(retrieveCrossDeviceChatContext(role.id), 4500, EMPTY_CROSS_DEVICE_CHAT);
  const phoneP = (async () => {
    const shared = await crossDeviceP;
    return withDeadline(prepareRetrievalSide((effects) => retrievePhoneContext(role.id, text, {
      sharedLatestChatAt: shared.latestAt,
      sharedTimelineChecked: shared.checked,
    }, effects), undo), 4500, () => '');
  })();
  const sideP = Promise.all([
    withDeadline(retrieveFeatureContext(role.id, text), 4500, ''),
    phoneP,
    withDeadline(prepareRetrievalSide((effects) => retrieveConcernContext(role.id, effects), undo), 4500, () => ''),
    withDeadline(prepareRetrievalSide((effects) => retrieveAnniversaryContext(role.id, effects), undo), 4500, () => ''),
    withDeadline(prepareRetrievalSide((effects) => retrieveMoodEchoContext(role.id, effects), undo), 4500, () => ''),
    withDeadline(prepareRetrievalSide((effects) => retrieveOnThisDayContext(role.id, effects), undo), 4500, () => ''),
    withDeadline(retrieveGoalAwareness(role.id), 4500, ''),
    withDeadline(retrieveDayThread(role.id), 4500, ''),
    withDeadline(retrieveRecentActivityV2(role.id, qtext), 4500, ''),
    withDeadline(retrieveContinuityV2(role.id), 4500, ''),
    crossDeviceP,
    opts?.inRoom ? Promise.resolve('') : withDeadline(phonePlayCapabilityLine(role.id), 3800, ''),
    opts?.inRoom ? Promise.resolve('') : withDeadline(gardenPlayCapabilityLine(), 3800, ''),
    opts?.inRoom ? Promise.resolve('') : withDeadline(wearableCapabilityLine(role.id), 3800, WEARABLE_UNAVAILABLE_CONTEXT),
    opts?.inRoom ? Promise.resolve('') : withDeadline(weightJournalContextLine(role.id, text), 1200, ''),
    opts?.inRoom ? Promise.resolve('') : withDeadline(sharedPlannerContextLine(), 4500, ''),
    stableProfileQueryIsRelevant(text)
      ? withDeadline(coldStableProfile(role.id).then((rows) => buildStablePersonalFacts(
        rows,
        useAppStore.getState().userProfile?.name || '',
        850,
      )), 5200, '')
      : Promise.resolve(''),
    opts?.inRoom ? Promise.resolve('') : withDeadline(autonomousGroupCapabilityLine(role.id), 4500,
      '【站内自主群聊】本轮群权限或完整云端资料尚未确认，不能声称已进入群聊；外部 AIsay 聊天室不能代替站内群聊。'),
    opts?.inRoom ? Promise.resolve('') : withDeadline(xhsCapabilityLine(role.id), 3800, ''),
  ]);
  // name + 开了"用Ombre"：Ombre只提供额外语义候选，FallSupabase主库仍必须参加每轮检索。
  // 这样Ombre 200空结果、老快照或残缺结果都不能再把active久远原件/V2生命周期/关系图整路短掉。
  const ombreWasAttempted = role.id === 'companion' && useAppStore.getState().companionUseOmbre;
  let ombreMems: string[] = [];
  if (ombreWasAttempted && memoryAllowed) {
    try {
      const recall = () => fetch('/api/ombre/recall', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: qtext, sessionId: `companion-${role.id}`, maxNotes: recallWide ? 3 : 2 }),
        signal: AbortSignal.timeout(4500),
      });
      const started = opts.paidPreparation ? await opts.paidPreparation(recall) : { started: true as const, value: recall() };
      const r = started.started ? await started.value : undefined;
      if (r?.ok) {
        const d = await r.json();
        const seen = new Set<string>();
        for (const c of (Array.isArray(d?.memories) ? d.memories : [])) {
          const clean = stripGenericStageDirections(String(c || '').trim());
          const fp = clean.replace(/\s+/g, '').replace(/[，。！？、,.!?；;：:~～\-—…]+$/u, '');
          if (!clean || !fp || seen.has(fp)) continue;
          seen.add(fp);
          ombreMems.push(clean);
          if (ombreMems.length >= (recallWide ? 3 : 2)) break;
        }
      }
    } catch { /* Ombre 不可用 → 回退本地 Supabase 检索 */ }
  }
  const core = rolePromptCache.get(role.id)?.core || new Set<string>();
  // Ombre若已有语义候选，本轮主库只跑零模型关键词/重要度/久远线索/V2图，不再重复做向量+语义哨兵；
  // Ombre空/失败则沿用原完整Supabase检索。两路最后在同一个MAX_TOTAL=6预算内合并。
  const fallbackVectorMs = ombreWasAttempted
    ? Math.max(300, Math.min(6000, 5800 - (Date.now() - recallStartedAt)))
    : 6000;
  let primaryMems: string[] = [];
  const ambientBaselineSources = new Set<string>();
  const ambientSourceFacts = new Map<string, AmbientMemorySource>();
  try {
    primaryMems = memoryAllowed ? await retrieveRelevantMemories(role.id, qtext, core, {
      onAmbientBaseline: ck && !tailScopeIsStateless(ck)
        ? (lines, sources = []) => {
          for (const line of lines) ambientBaselineSources.add(line);
          if (lines.length === 1 && sources.length === 1) ambientSourceFacts.set(lines[0], sources[0]);
        } : undefined,
      deferCommit: (effect) => memoryCommits.push(effect),
      rerank: ombreMems.length ? undefined : (cands, ut, signal) => semanticPickMemories(role, ut, cands, signal, opts.paidPreparation),
      vectorPool: ombreMems.length ? [] : (signal) => fetchVectorPool(role.id, qtext, fallbackVectorMs, signal, opts.paidPreparation),
      graphRecall: useAppStore.getState().memoryGraphRecall,
      episodic: useAppStore.getState().memoryEpisodes,
      preserveWholeEntries: !recallWide && !evidenceRecall,
      // 给拼块/sideP至少留600ms。主库内部会先交付已拿到的关键词/近期候选，
      // 向量、生命周期、语义和关系图逐层吃“剩余预算”，慢层不能再清空快层成果。
      deadlineAt: recallStartedAt + 6400,
    }) : [];
  } catch { /* 主库检索失败时仍可用Ombre候选，不阻塞发送 */ }
  const exactEvidence = await exactEvidenceP;
  // This is the final asynchronous boundary. Even fast memory/evidence must not
  // write the shared ledger while a slow phone/side read can still lose the race.
  const [feat, phonePrepared, concernPrepared, annivPrepared, moodEchoPrepared, onThisDayPrepared, goalSnap, dayLine, activityLine, continuityLine, crossDeviceContext, phonePlayLine, gardenPlayLine, wearableLine, weightJournalLine, sharedPlannerLine, stableProfileLine, autonomousGroupLine, xhsLine] = await sideP;
  return () => {
  const phone = phonePrepared(), concern = concernPrepared(), anniv = annivPrepared();
  const moodEcho = moodEchoPrepared(), onThisDay = onThisDayPrepared();
  if (exactEvidence.length) {
    const exactBlock = formatExplicitActivityEvidence(exactEvidence);
    const landedExactBlock = ck ? tailOnce(ck, 'activity-raw-evidence', exactBlock, 1) : exactBlock;
    if (landedExactBlock) {
      blocks.push(landedExactBlock);
      recallEvidenceBlocks.add(landedExactBlock);
      directRecallEvidence = true;
    }
  }
  const candidateMemoryLines: string[] = [];
  const ambientBaselineLines = new Set<string>();
  const ambientEntryFacts = new Map<string, { original: string; source: AmbientMemorySource }>();
  let ambientSourceFrame: AmbientMemorySourceFrame | undefined;
  const combinedSeen = new Set<string>();
  // 一六二〇批·点名召回加宽（econ1520车道③审计：6行×200字注入预算是“召回只出一小部分”的
  // 广度瓶颈）：预算跟随检索层（memoryService RECALL_TOTAL）同口径——点名轮9席、日常轮6席。
  // 一六二〇批b·口径对齐：检索层 refersPast（上次/之前/聊过/说过…）比 namedRecall（记得/想起/忘）宽，
  // 「上次那个海港书店的事」曾出现检索给9条、注入闸卡6条的浪费位——加宽闸改用两者并集；
  // namedRecall 本体不动（EXPLICIT外框与1轮去重窗仍只认显式“记得/想起/忘”，语义沿革不变）。
  // 主库是真相源，优先保留前4条；Ombre最多补2条语义候选，再用剩余主库/候选填满。
  // 先完整组出至多6条候选，再判断其中有没有直接回答短句当前主题的证据；不能仅凭用户原话短
  // 就裁掉“海港书店呢？”这类裸点名。无命中的短普通句只保留排名第一的一条。
  // 1109 用户硬规则：每条记忆整条送达或整条不送，不再按200/400/140字窗截半条
  // （语义/别名命中的关键事实常在第200字以后，截头即“检索命中、发送截没”）。
  let episodeTaken = false; // 1016 第3批：整篇情节不截断，每轮最多 1 篇
  for (const c of [...primaryMems.slice(0, 4), ...ombreMems.slice(0, 2), ...primaryMems.slice(4), ...ombreMems.slice(2)]) {
    const stripped = stripGenericStageDirections(String(c || '').trim());
    const clean = hasMemoryProvenanceLabel(stripped)
      ? stripped
      : formatMemoryWithProvenance(stripped, { sourceKind: 'ombre' });
    const fp = clean.replace(/\s+/g, '').replace(/[，。！？、,.!?；;：:~～\-—…]+$/u, '');
    if (!clean || !fp || combinedSeen.has(fp)) continue;
    combinedSeen.add(fp);
    const episodeLine = clean.includes('〔情节〕');
    if (episodeLine && episodeTaken) continue;
    if (episodeLine) episodeTaken = true;
    candidateMemoryLines.push(`- ${episodeLine || recallWide || evidenceRecall ? clean : withDailyMemoryTime(clean)}`);
    const candidateLine = candidateMemoryLines[candidateMemoryLines.length - 1];
    if (!recallWide && !evidenceRecall && ck && !tailScopeIsStateless(ck)
      && ambientBaselineSources.has(String(c))) {
      ambientBaselineLines.add(candidateLine);
      const source = ambientSourceFacts.get(String(c));
      if (source) ambientEntryFacts.set(candidateLine, { original: String(c), source });
    }
    if (candidateMemoryLines.length >= Math.max(0, (recallWide ? 9 : 6) - exactEvidence.length)) break;
  }
  if (typeof opts !== 'undefined' && opts?.minimalWarmShortReuse && typeof activeRetrievalMode !== 'undefined' && activeRetrievalMode === 'minimal' && !recallWide && !evidenceRecall
    && !exactEvidence.length && typeof crossDeviceContext !== 'undefined' && !crossDeviceContext.text) {
    const mentionsAnyCandidate = candidateMemoryLines.some((line) =>
      dynamicMemoryDirectHit(intentText, line, qtext)
      || (typeof episodeMentionsUserTopic === 'function' && episodeMentionsUserTopic(intentText, line)));
    if (!mentionsAnyCandidate) return '';
  }
  if (typeof activeRetrievalMode !== 'undefined' && activeRetrievalMode === 'minimal' && !recallWide && !evidenceRecall && typeof filterMinimalEpisodeCandidates === 'function') {
    candidateMemoryLines.splice(0, candidateMemoryLines.length,
      ...filterMinimalEpisodeCandidates(candidateMemoryLines, dailyProfile.dailyMemoryChars, DAILY_MEMORY_FRAME_CHARS, intentText, false));
  }
  const shortLowSignal = !recallWide
    && Array.from(text).length <= 48
    && !dynamicMemoryDirectHit(text, candidateMemoryLines.join('\n'), qtext);
  const combinedMemoryLimit = memoryInjectionLimit(recallWide, primaryMems.length, shortLowSignal);
  // 额度设置「普通聊天每轮最多浮起几条」只压低普通轮；点名召回、问定义/是谁的证据席位不受它限制。
  const combinedMemoryLines = candidateMemoryLines.slice(0, combinedMemoryLimit)
    .slice(0, recallWide || evidenceRecall ? combinedMemoryLimit : dailyProfile.ambientMemoryLines);
  const budgetedMemoryLines = selectDailyMemoryLines(combinedMemoryLines, dailyProfile.dailyMemoryChars,
    DAILY_MEMORY_FRAME_CHARS, recallWide || evidenceRecall);
  if (typeof activeRetrievalMode !== 'undefined' && activeRetrievalMode === 'minimal' && !recallWide && !evidenceRecall && typeof enforceMinimalEpisodeTotalBudget === 'function') {
    budgetedMemoryLines.splice(0, budgetedMemoryLines.length,
      ...enforceMinimalEpisodeTotalBudget(budgetedMemoryLines, dailyProfile.dailyMemoryChars, DAILY_MEMORY_FRAME_CHARS, intentText, false));
  }
  // 明确点名旧事时，证据不能沿用普通8轮尾巴去重：上一问没答对或桥接刚换血后，重问应立即再交。
  // 只缩这类有真实线索的追问到1轮；普通聊天仍是8轮，缓存与五条消息额度结构不动。
  // A prepared/failed/compacted frontend tail is not physical delivery proof.
  // Always offer this one complete fallback to the official sender; its exact
  // success receipt decides reuse. Other retrieval lanes keep their own rules.
  const filteredMemoryLines = ck ? ambientBaselineLines.size > 0
    ? budgetedMemoryLines.filter(line => ambientBaselineLines.has(line)
      || tailFilterLines(ck, 'mem', [line], evidenceRecall ? 1 : 8).length > 0)
    : tailFilterLines(ck, 'mem', budgetedMemoryLines, evidenceRecall ? 1 : 8) : budgetedMemoryLines;
  // 一一一三 C3b：底座待送达时，从同一候选池补选普通轮没带上的行（扣掉本轮已发的条数和字数）。
  // 补选行不进尾巴账：是否送达由桥接的底座证明决定。
  const baseSupplementLines = opts.baseSupplement
    ? selectBaseSupplementLines(candidateMemoryLines, filteredMemoryLines, opts.baseSupplement.limits,
      DAILY_MEMORY_FRAME_CHARS, filteredMemoryLines.length ? DAILY_MEMORY_FRAME_CHARS : 0)
    : undefined;
  if (filteredMemoryLines.length) {
    // 八三〇·召回护送按行分账：显式追忆只说明“用户在问旧事”，不等于候选池每一条都命中。
    // 直接命中行靠近用户并逐字保护；旁支/弱相关行仍在同一动态尾，但允许暖窗按已送达指纹增量。
    const directlyMatchedMemoryLines = new Set(filteredMemoryLines.filter(
      (line) => dynamicMemoryDirectHit(intentText, line, qtext),
    ));
    const partitioned = partitionRecallEvidenceLines(
      filteredMemoryLines,
      (line) => directlyMatchedMemoryLines.has(line)
        || (evidenceRecall && hasExplicitRecallAnswerEvidence(line))
        || (typeof activeRetrievalMode !== 'undefined' && activeRetrievalMode === 'minimal' && line.includes('〔情节〕') && typeof episodeMentionsUserTopic === 'function' && episodeMentionsUserTopic(intentText, line)),
    );
    // 定义/身份/原话/承诺/边界/未完成事项的第二条支持证据可能是语义或别名命中，不一定逐字
    // 重复问题；检索器的“本次所问线索有明确记录”标签为这类答案证据提供可验证边界。
    // 其它候选仍逐字保留在同一动态尾，但留在框外走成功送达指纹增量，不能因 evidenceRecall
    // 一项宽泛意图就把最多9条候选全部升级成不可压缩证据。
    const protectedMemoryLines = partitioned.evidence;
    const baselineMemoryLines = partitioned.ambient.filter(line => ambientBaselineLines.has(line));
    const ambientMemoryLines = partitioned.ambient;
    // Keep the exact frame and every selected companion. Measure complete row
    // ranges during rendering; these facts still confer no delivery authority.
    if (baselineMemoryLines.length) {
      const frame = buildAmbientMemorySourceFrame(role.id, MEM_FRAME_PREFIX,
        partitioned.ambient.map(text => ({ text, ...ambientEntryFacts.get(text) })));
      blocks.push(frame.text);
      ambientSourceFrame = frame.metadata;
    }
    if (ambientMemoryLines.length && !baselineMemoryLines.length) {
      // 八五〇批·帧级8轮闸：tailKindGate对`:nostate`不豁免（防僵化闸本就该跨通道生效），
      // 所以无状态API必须在闸前短路成全帧；闸只在真的有旁支记忆要注入时才咨询。
      const memFrame = (!ck || tailScopeIsStateless(ck) || tailKindGate(ck, 'mem-frame-full', 8))
        ? MEM_FRAME_PREFIX
        : MEM_FRAME_LITE;
      blocks.push(`${memFrame}${ambientMemoryLines.join('\n')}`);
    }
    if (protectedMemoryLines.length) {
      const evidenceBlock = `${EXPLICIT_MEMORY_FRAME_PREFIX}${protectedMemoryLines.join('\n')}`;
      blocks.push(evidenceBlock);
      recallEvidenceBlocks.add(evidenceBlock);
      if (directlyMatchedMemoryLines.size) directRecallEvidence = true;
    }
  }
  if (localWindowRecall) {
    const landedWindowRecall = once('window-raw-recall', localWindowRecall);
    if (landedWindowRecall) {
      blocks.push(landedWindowRecall);
      recallEvidenceBlocks.add(landedWindowRecall);
      directRecallEvidence = true;
    }
  }
  // 各路结果按原顺序落块(功能→手机→牵挂→纪念日→情绪回响→这一天→今天做过的事)。
  // 一七九批：每一路过 once() 账本——内容没变且8轮内发过就不重发（发过的都在历史里，零信息损失）。
  if (continuityLine) blocks.push(once('handoff-v2', continuityLine));
  if (stableProfileLine) blocks.push(once('stable-profile', stableProfileLine));
  // 跨设备接续放在连续性交接之后、其余板块之前：它是"这段对话本身"的缺口，优先级高于周边活动。
  if (crossDeviceContext.text) blocks.push(once('xdev-chat', crossDeviceContext.text));
  if (goalSnap) blocks.push(once('goal', goalSnap));
  if (phonePlayLine) blocks.push(once('phone-play', phonePlayLine));
  if (gardenPlayLine) blocks.push(once('garden-play', gardenPlayLine));
  if (autonomousGroupLine) blocks.push(once('autonomous-group', autonomousGroupLine));
  // 小红书权限块是只读状态事实；内容未变时沿用本窗口已送达的那一份。
  // 之前这里漏了 once，导致每次普通聊天都把同一段未使用的活动说明重新挂到动态尾，
  // 既增加前端尾巴，也会让缓存去重在跨活动/换设备时反复面对这段噪声。
  if (xhsLine) blocks.push(once('xhs-capability', xhsLine));
  if (wearableLine) blocks.push(once('wearable', wearableLine));
  if (weightJournalLine) blocks.push(once('weight-journal', weightJournalLine));
  if (sharedPlannerLine) blocks.push(once('planner-shared', sharedPlannerLine));
  if (feat) blocks.push(once('feat', feat));
  if (phone) blocks.push(once('phone', phone));
  if (concern) blocks.push(once('concern', concern));
  if (anniv) blocks.push(once('anniv', anniv));
  if (moodEcho) blocks.push(once('mood', moodEcho));
  if (onThisDay) blocks.push(once('otd', onThisDay));
  // 第三四九批：自主行为已从dayThread镜像到统一活动账。统一账可用时只注入这一份；
  // 老服务器/网络失败才退回原dayThread，保留旧功能又避免同一件事双份占动态token。
  if (activityLine) blocks.push(once('activity-v2', activityLine));
  else if (dayLine) blocks.push(once('day', dayLine));
  // 群聊回声：只在私聊注入(群聊自己不回声自己)，让"群里刚聊过的"回私聊立刻记得。
  if (!opts?.inRoom) {
    const echo = groupEchoContext(role.id);
    if (echo) blocks.push(once('echo', echo));
  }
  // 情绪随时间(opt-in·默认关)：越久没好好说话，想念越积、上次情绪随时间沉淀 → 柔和"心境"注入(非指令)。
  // lastChatAt 始终记(便于随时开启即生效)；只有开关开且有上次时间时才注入。
  const appS = useAppStore.getState();
  const lastChat = appS.lastChatAt[role.id];
  const verifiedLastChat = Math.max(Number(lastChat) || 0, crossDeviceContext.latestAt || 0);
  // 跨设备时本机lastChatAt只是一台设备的旧副本。共同时间线尚未核对成功就不把它写成“久别”事实；
  // 这项本来就是可选氛围，宁可本轮少一层，不得制造“好几天没见”的假记忆。
  if (appS.emotionDrift && crossDeviceContext.checked && verifiedLastChat) {
    const drift = driftContext((Date.now() - verifiedLastChat) / 3600000);
    // 六〇〇批：心境线以前每轮原样重复（resume通道里历史都看得见）；走once账后措辞没跨档就不重发，
    // 跨档换词立即作为新内容注入。无状态API经:nostate标记仍每轮送达，不受影响。
    if (drift) blocks.push(once('drift', drift));
  }
  // 新鲜经历("刚一起玩过游戏"等)：8小时内消费一次就清，TA 下次开口自然会提——治"玩了游戏没反应"。零LLM。
  try {
    const freshRows = takeFreshExperienceRows(role.id);
    const fresh = freshExperienceLine(freshRows);
    if (fresh) {
      blocks.push(`（${fresh}，聊着想到了可以自然提一句、或说说感受——不用刻意汇报。）`);
      undo(() => restoreFreshExperienceRows(role.id, freshRows));
    }
  } catch { /* 忽略 */ }
  // 双向共振·深夜(B6 第一步，随"情绪回响"开关)：深夜1~5点 ta 还在聊 → TA 自然心疼一句。
  // 每角色每晚最多一次(localStorage 天级冷却，顺手清旧键)；软性氛围、不是让 TA 说教赶人。
  try {
    if (appS.moodEcho) {
      // 二九三〇批：深夜=北京深夜；冷却日键=北京日历日（bjDayKey）
      const h = bjHour();
      if (h >= 1 && h < 5) {
        const today = bjDayKey();
        const dk = `night-echo-${role.id}-${today}`;
        if (!localStorage.getItem(dk)) {
          consumeRetrievalDayKey(dk, 'night-echo-', today, undo);
          blocks.push(`（现在已经是深夜${h}点，ta还没睡。你心里有点惦记ta的身体，聊着自然可以带一句让ta早点休息——别说教、别扫兴。）`);
        }
      }
    }
  } catch { /* 忽略 */ }
  appS.setLastChat(role.id, Date.now());
  const cleanBlocks = blocks.filter(Boolean);
  for (const effect of memoryCommits) {
    try { void Promise.resolve(effect()).catch(() => {}); } catch { /* auxiliary recall accounting */ }
  }
  // 证据统一放在动态尾末端，离用户问题最近；旁路活动/功能块不因偶然出现一个主题词就升级成
  // 召回证据。它们仍保留原有 ask-fact/device/worldbook 等专用护送，不会因本闸丢失。
  const dynamicText = frameRecallEvidenceBlocks(cleanBlocks, recallEvidenceBlocks, { directHit: directRecallEvidence });
  // This closure runs only after commitSelectedRetrieval chooses its winner.
  // A deadline/cancelled/superseded producer cannot publish these request facts.
  if (ambientSourceFrame) {
    try { opts.onAmbientFrame?.(selectedAmbientMemorySourceFrame(dynamicText, ambientSourceFrame)); } catch { /* metadata observer cannot change selected bytes */ }
  }
  if (baseSupplementLines) {
    try { opts.baseSupplement?.onLines(baseSupplementLines); } catch { /* observer cannot change selected bytes */ }
  }
  return dynamicText;
  };
}

// ===== 纪念日/约定临近主动想起(随"牵挂"活人感开关·全角色，各按传入aiId查自己的) =====
// 快到的有意义的日子，name会自然记着、聊到时提一句(不是提醒清单)。localStorage 天级冷却(每个日子每天最多带一次)防卡带；一次只带最近的一个。
const annivCache = new Map<string, { at: number; rows: any[] }>(); // 二二二批：纪念日是慢变数据，10分钟缓存——以前每条消息真打一次全表查询(群聊再×成员数)，天级冷却闸却装在查询后面
async function retrieveAnniversaryContext(aiId: string, effects: RetrievalEffects): Promise<string> {
  if (!useAppStore.getState().companionConcerns) return ''; // 多角色：各角色查自己的 countdown_items
  try {
    let rows: Array<{ id: number; title: string; target_date: string; emoji: string }>;
    const hit = annivCache.get(aiId);
    if (hit && Date.now() - hit.at < 10 * 60000) rows = hit.rows;
    else {
      const { data } = await supabase.from('countdown_items').select('id, title, target_date, emoji').eq('ai_id', aiId).limit(200);
      rows = (data || []) as any[];
      annivCache.set(aiId, { at: Date.now(), rows });
    }
    if (!rows.length) return '';
    // 二八七批·同类修(同 Countdown)：target_date 是 "YYYY-MM-DD" 按 UTC 午夜解析，别拿它与本地瞬时相减算天数——
    // 归一到【本地日历日】再 round(中国无夏令时)。否则 UTC+8 用户某些时段"还有X天/就是今天"会飘一天，TA 主动想起纪念日就说错日子。
    const todayIdx = bjDayIndex();
    const upcoming = rows
      .map((r) => { const t = new Date(r.target_date); const days = isNaN(t.getTime()) ? NaN : bjDayIndex(t.getTime()) - todayIdx; return { ...r, days }; })
      .filter((r) => !isNaN(r.days) && r.days >= 0 && r.days <= 7)
      .sort((a, b) => a.days - b.days);
    if (!upcoming.length) return '';
    const pick = upcoming[0];
    const todayStr = bjDayKey();
    const dkey = `anniv-${pick.id}-${todayStr}`;
    if (localStorage.getItem(dkey)) return ''; // 今天这个日子已经带过一次
    // 顺手清掉往日残留的 anniv- 键(只留今天的)，防无限增长
    effects.defer(() => consumeRetrievalDayKey(dkey, 'anniv-', todayStr, effects.undo));
    const when = pick.days === 0 ? '就是今天' : pick.days === 1 ? '就在明天' : `还有 ${pick.days} 天`;
    return `你心里记着一个对你俩有意义的日子——「${pick.emoji || '✨'} ${pick.title}」${when}。聊着自然的话可以提一句，别郑重其事，也别没到那份心境硬提。`;
  } catch { return ''; }
}

// ===== 「这一天」回忆浮现(2026-07-10 候选④·随"牵挂"开关走，零LLM) =====
// 往年/数月前的今天有高重要记忆 → 当天第一次聊天时自然浮起一条("去年的今天…")。
// 成本控制：先查天级冷却(哪怕没找到今天也不再查)，每角色每天最多一次 400 行只读查询；软注入非指令。
async function retrieveOnThisDayContext(aiId: string, effects: RetrievalEffects): Promise<string> {
  if (!useAppStore.getState().companionConcerns) return '';
  try {
    const todayStr = bjDayKey();
    const dkey = `onthisday-${aiId}-${todayStr}`;
    if (localStorage.getItem(dkey)) return '';
    const { data } = await supabase.from('companion_memory')
      .select('content, importance, created_at')
      .eq('ai_id', aiId).eq('archived', false).gte('importance', 6)
      .lt('created_at', new Date(Date.now() - 60 * 86400000).toISOString())
      .order('importance', { ascending: false }).limit(400);
    const md = todayStr.slice(5); // MM-DD
    const hit = (data || []).find((m: any) => String(m.created_at || '').slice(5, 10) === md && String(m.content || '').trim());
    effects.defer(() => consumeRetrievalDayKey(dkey, 'onthisday-', todayStr, hit ? effects.undo : undefined));
    if (!hit) return ''; // 没命中时冷却留着(它此时只是"今天查过了"的省查询闸，没内容可丢，不登记撤销)
    const y = String((hit as any).created_at).slice(0, 4);
    const when = y === todayStr.slice(0, 4) ? '几个月前的今天' : `${y}年的今天`;
    return `（${when}，发生过一件你记得的事：${String((hit as any).content).slice(0, 160)}。聊着若有合适的缝隙，可以自然想起它——不用刻意纪念，就像日子自己轻轻敲了下门。）`;
  } catch { return ''; }
}

// ===== 群聊回声(2026-07-10·治"私聊群聊记忆不互通"的即时半边) =====
// 私聊时把这个角色所在群、12小时内的最后几句带成软背景——对称于群聊里已有的"私聊尾巴"。
// 这样群里刚聊过的事，回到私聊 TA 立刻记得，不用等蒸馏；蒸馏互通(长期记忆)照旧。群聊本身不注入(别自己回声自己)。
function groupEchoContext(aiId: string): string {
  try {
    const app = useAppStore.getState();
    const myRooms = app.rooms.filter((r) => (r.memberIds || []).includes(aiId));
    if (!myRooms.length) return '';
    const ids = new Set(myRooms.map((r) => r.id));
    const cutoff = Date.now() - 12 * 3600000;
    const msgs = useChatStore.getState().messages.filter((t) =>
      t.roomId && ids.has(t.roomId) && t.timestamp > cutoff
      && typeof t.content === 'string' && !isContextNoise(t.content) && !(t.content as string).startsWith('（'));
    if (!msgs.length) return '';
    const uname = app.userProfile?.name?.trim() || 'ta';
    const nameOf = (id?: string) => app.roles.find((r) => r.id === id)?.name || 'ta';
    const last = msgs.slice(-4);
    const roomName = myRooms.find((r) => r.id === last[last.length - 1].roomId)?.name || '群里';
    // 张冠李戴修复(2026-07-10 用户反馈)：群里角色问的是 uname(用户)，回声不说明指向的话，
    // 私聊里这个角色会把别人话里的「你」当成自己、以为问题是问他的。①自己的话标成"你自己"
    // ②开头说明这些话当时是在群里、对话对象多半是 uname，不是现在的私聊。
    const lines = last.map((t) => {
      const speaker = t.role === 'user' ? uname : (t.aiId === aiId ? '你自己' : nameOf(t.aiId));
      return `${speaker}：${modelHistoryContent(t)?.slice(0, 100) || ''}`;
    }).filter((l) => l.length > 3);
    if (!lines.length) return '';
    return `（你们最近在群聊「${roomName}」里聊过这些。注意：这是当时群里的对话，别人话里的「你」指的是当时被搭话的人——多半是${uname}——不是现在私聊里的你；你自己说过的话已标成"你自己"。这些你记得就好，不用刻意提：\n${lines.join('\n')}）`;
  } catch { return ''; }
}

// ===== 群聊摘要锚点(2026-07-10 队列②·治"窗口外的老群聊在提示词里永远蒸发") =====
// 群历史有滚动窗口封顶 token——代价是滑出窗口的老对话彻底消失。这里做"压缩锚点"：
// 窗口外攒够20条没消化的 → 系统AI把旧备忘+新对话合并成一段≤220字备忘，存 module_summaries
// (ai_id=`room:<id>`, module='room-digest'，stats.covered_ts=消化到哪，幂等不重复消化)。
// 群上下文把这段当软背景挂动态尾部(不破前缀缓存)。系统AI没配=整个静默跳过，一切照旧。
const roomDigesting = new Set<string>();
async function maybeDigestRoom(room: { id: string }): Promise<void> {
  if (roomDigesting.has(room.id)) return;
  const forgetRevision = contextForgetRevision(`room:${room.id}`);
  // 系统AI线(带保底，第九十六批)：主/保底都没配才跳过(绝不占角色/Claude额度)
  if (!resolveSystemAiConn() && !resolveSystemAiFallbackConn()) return;
  roomDigesting.add(room.id);
  try {
    const all = useChatStore.getState().messages.filter((t) => t.roomId === room.id && typeof t.content === 'string' && !isContextNoise(t.content) && !t.content.startsWith('（'));
    const windowGuess = DEFAULT_KEEP + 16; // 与 windowConv 同口径：只消化"大概率已滑出窗口"的部分
    const outside = all.slice(0, Math.max(0, all.length - windowGuess));
    if (!outside.length) return;
    const { data: ex } = await supabase.from('module_summaries').select('summary, stats').eq('ai_id', `room:${room.id}`).eq('module', 'room-digest').maybeSingle();
    const covered = Number((ex?.stats as any)?.covered_ts || 0);
    const fresh = outside.filter((t) => t.timestamp > covered);
    if (fresh.length < 20) return; // 攒够一批才动，省调用
    const app = useAppStore.getState();
    const uname = app.userProfile?.name?.trim() || '对方';
    const nm = (id?: string) => app.roles.find((r) => r.id === id)?.name || 'TA';
    const lines = fresh.slice(-60).map((t) => `${t.role === 'user' ? uname : nm(t.aiId)}：${modelHistoryContent(t)?.slice(0, 90) || ''}`).join('\n').slice(0, 5000);
    const prevSum = String(ex?.summary || '').slice(0, 600);
    const digestAsk = `旧备忘：${prevSum || '（还没有）'}\n\n新的一段对话（说话人已标注）：\n${lines}`;
    const r = await sysAiComplete({
      system: '你在给一个群聊维护"到目前为止聊过什么"的备忘。把旧备忘和新对话合并成一段不超过220字的自然中文备忘：保留谁提过什么重要的事/约定/在意的点/反复出现的梗，去掉寒暄和无关细节。只输出备忘本身，不要标题不要列表。',
      messages: [{ role: 'user', content: digestAsk }],
      maxTokens: 320,
      // 一三一批：系统AI配在桥接(订阅CLI)上时，带钥匙才能吃 resume 只发增量；system 固定文案、每次 user 自含，续用安全。
      // 一八二〇批·代际封顶：每批 user 自含旧备忘+新段（会话历史对下批零贡献），热闹群夜每攒 20 条
      // 外窗消息连发一次照样滚包袱——同 distill/turngate/fold 一味药，装满 2 万字符换代。
      purpose: 'room-digest-background', convKey: bgSessionConvKey(`bg:room-digest:${room.id}`, digestAsk.length),
    });
    const sum = String(r?.text || '').trim().slice(0, 800);
    if (!sum) return;
    if (forgetRevision !== contextForgetRevision(`room:${room.id}`)) return; // 消除期间完成的旧摘要不得晚到复活
    // 一二七批补丁4：module_summaries 没有 (ai_id,module) 唯一约束，onConflict upsert 会 42P10 静默失败
    // （实测本摘要自二十九批上线以来一行都没写进去过）——改走 saveModuleSummary 先查后改。
    await saveModuleSummary(`room:${room.id}`, 'room-digest', { summary: sum, stats: { covered_ts: fresh[fresh.length - 1].timestamp }, token_estimate: Math.round(sum.length / 2), updated_at: new Date().toISOString() });
    roomDigestCache.delete(room.id); // 下次读到新备忘
  } catch { /* 失败下次再攒 */ } finally { roomDigesting.delete(room.id); }
}
const roomDigestCache = new Map<string, { line: string; at: number }>();
async function roomDigestLine(roomId: string): Promise<string> {
  const c = roomDigestCache.get(roomId);
  if (c && Date.now() - c.at < 10 * 60 * 1000) return c.line;
  try {
    const { data } = await supabase.from('module_summaries').select('summary').eq('ai_id', `room:${roomId}`).eq('module', 'room-digest').maybeSingle();
    const sum = String(data?.summary || '').trim();
    const line = sum ? `（这个群更早之前聊过的事（大家共同的记忆，自然记得就好）：${sum.slice(0, 400)}）` : '';
    roomDigestCache.set(roomId, { line, at: Date.now() });
    return line;
  } catch { return ''; }
}

// ===== 群聊熟悉度(2026-07-10 候选⑤落地版) =====
// 不硬造"角色关系表"——从这间群的真实历史推导谁常接谁的话：相邻两条不同说话人的消息算一次互动。
// 只扫最近400条、纯本地计数，零配置零token。产物两用：①给每个成员一条"你和X搭话最多"的事实软背景；
// ②round≥1 串行接话时，和上一位发言者更熟的成员倾向先接(叠加在既有节律排序上，仍带随机抖动)。
function roomFamiliarityPairs(roomId: string): Map<string, number> {
  const map = new Map<string, number>();
  try {
    const msgs = useChatStore.getState().messages.filter((t) => t.roomId === roomId).slice(-400);
    let prev: string | null = null;
    for (const t of msgs) {
      const who = t.role === 'user' ? 'user' : (t.aiId || '');
      if (!who) continue;
      if (prev && prev !== who) {
        const k = [prev, who].sort().join('|');
        map.set(k, (map.get(k) || 0) + 1);
      }
      prev = who;
    }
  } catch { /* 推导失败=没有熟悉度线索，行为退回原样 */ }
  return map;
}

// ===== 情绪回响(opt-in·默认关，同 concern/anniv 一路软注入) =====
// ta(用户)自己在心情日历里连着≥3天记下低落系心情(sad/anxious/tired/lonely 或备注含 难过/焦虑/疲惫 等)时，
// 给角色注入一条柔和"心境"(是氛围不是指令)：知道 ta 最近不太好、有点心疼。
// 防卡带：localStorage 天级冷却(每角色每天最多带一次)；只读 updated_by='user'(ta 自己记的)，不看角色记的。
const LOW_MOOD_TAGS = new Set(['sad', 'anxious', 'tired', 'lonely']);
const LOW_MOOD_NOTE_RE = /难过|焦虑|疲惫|好累|想哭|低落|崩溃|烦躁|emo/i;
async function retrieveMoodEchoContext(aiId: string, effects: RetrievalEffects): Promise<string> {
  if (!useAppStore.getState().moodEcho) return ''; // opt-in：开关关着零改动
  try {
    const todayIso = bjDayKey();
    const dkey = `mood-echo-${aiId}-${todayIso}`;
    if (localStorage.getItem(dkey)) return ''; // 今天已经带过一次(天级冷却)
    // 北京日期键(mood_entries.date：服务端831批起台北口径=东八区，本机写侧3500批跟齐同一钟)
    const localDay = (offset: number) => bjDayKey(Date.now() - offset * 86400000);
    const { data } = await supabase
      .from('mood_entries')
      .select('date, mood, note')
      .eq('ai_id', aiId).eq('updated_by', 'user')
      .gte('date', localDay(6))
      .order('date', { ascending: false });
    const rows = (data || []) as Array<{ date: string; mood: string; note: string | null }>;
    if (rows.length < 3) return '';
    const lowDates = new Set(
      rows
        .filter((r) => LOW_MOOD_TAGS.has(String(r.mood || '')) || LOW_MOOD_NOTE_RE.test(String(r.note || '')))
        .map((r) => r.date),
    );
    // 连续低落天数：从今天(或昨天，今天可能还没记)往回数
    const startOffset = lowDates.has(localDay(0)) ? 0 : 1;
    let streak = 0;
    for (let i = startOffset; i <= 6; i++) {
      if (lowDates.has(localDay(i))) streak++;
      else break;
    }
    if (streak < 3) return '';
    // 顺手清掉往日残留的 mood-echo- 键(只留今天的)，防无限增长
    effects.defer(() => consumeRetrievalDayKey(dkey, 'mood-echo-', todayIso, effects.undo));
    return `你留意到 ta 最近的心情一直不太好——连着好几天记下的都是低落、疲惫这类心情，你心里有点心疼。这只是你此刻知道的一件事，不是任务：聊着自然的话可以温柔一点、多问一句 ta 今天过得怎么样，也别刻意点破"我看了你的心情记录"、别安慰得太隆重。`;
  } catch { return ''; }
}

// ===== 牵挂追踪(随牵挂开关·全角色，各查各的)：到时候把一件TA记下的、跟ta有关的牵挂软性带回一次 =====
// 专门避开"卡带/机械复读旧计划"：①一次最多带回一条 ②带回即写 surfaced_at 冷却(12h内不再带) ③surface_count 上限2 次后不再带
// ④过期(due 过去 3 天)自动 expired。全程软框架、不下"该问/该做"的硬指令。只在开关开+name时生效。
const concernSweepAt = new Map<string, number>(); // 二二二批：过期清理节流锚点(每角色30分钟一次)
type ConcernConsumption = {
  aiId: string; id: number; beforeAt: string | null; beforeCount: number; at: string; count: number;
  order: number; state: 'pending' | 'applied' | 'miss' | 'unknown' | 'reverted';
  undoRequested: boolean; undoInFlight: boolean; previous: ConcernConsumption | null;
};
type ConcernConsumptionGroup = {
  key: string; entries: ConcernConsumption[]; owner: ConcernConsumption | null;
  draining: boolean; drainAgain: boolean;
};
const concernConsumptionGroups = new Map<string, ConcernConsumptionGroup>();
function sameConcernTime(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b;
  const at = Date.parse(a), bt = Date.parse(b);
  return Number.isFinite(at) && Number.isFinite(bt) && at === bt;
}
function confirmedConcernRow(result: any, id: number, at: string | null, count: number): boolean {
  if (result?.error || !Array.isArray(result?.data) || result.data.length !== 1) return false;
  const row = result.data[0];
  return row?.id === id && row.surface_count === count
    && (typeof row.surfaced_at === 'string' || row.surfaced_at === null)
    && sameConcernTime(row.surfaced_at, at);
}
function isConcernAncestor(ancestor: ConcernConsumption, entry: ConcernConsumption): boolean {
  for (let previous = entry.previous; previous; previous = previous.previous) if (previous === ancestor) return true;
  return false;
}
function drainConcernUndos(group: ConcernConsumptionGroup): void {
  if (group.draining) { group.drainAgain = true; return; }
  group.draining = true;
  void (async () => {
    while (group.owner?.state === 'applied' && group.owner.undoRequested) {
      const owner = group.owner;
      let result: any;
      owner.undoInFlight = true;
      try {
        result = await supabase.from('concerns')
          .update({ surfaced_at: owner.beforeAt, surface_count: owner.beforeCount })
          .eq('ai_id', owner.aiId).eq('id', owner.id).eq('surfaced_at', owner.at).eq('surface_count', owner.count)
          .select('id, surfaced_at, surface_count');
      } catch { break; } // Unknown outcome grants no new ownership and no blind retry.
      finally { owner.undoInFlight = false; }
      if (!confirmedConcernRow(result, owner.id, owner.beforeAt, owner.beforeCount)) break;
      owner.state = 'reverted';
      if (group.owner !== owner) continue; // A response cannot displace a newer confirmed B.
      const previous = owner.previous;
      group.owner = previous && (previous.state === 'applied' || previous.state === 'pending') ? previous : null;
      if (group.owner?.state === 'applied') retrievalEffectOwners.set(group.key, group.owner);
      else if (retrievalEffectOwners.get(group.key) === owner) retrievalEffectOwners.delete(group.key);
      // If both A and B were unsent, restoring B's before-value exposes A again.
      // Its earlier undo request must now run; a sent B never enters this branch.
    }
  })().finally(() => {
    group.draining = false;
    if (group.drainAgain) { group.drainAgain = false; drainConcernUndos(group); }
  });
}
function commitConcernConsumption(
  aiId: string, c: { id: number; surfaced_at: string | null; surface_count: number },
  nowIso: string, effects: RetrievalEffects,
): void {
  const key = `concern:${aiId}:${c.id}`;
  let group = concernConsumptionGroups.get(key);
  if (!group) {
    group = { key, entries: [], owner: null, draining: false, drainAgain: false };
    concernConsumptionGroups.set(key, group);
  }
  const prevSurfacedAt = c.surfaced_at ?? null;
  const prevSurfaceCount = c.surface_count || 0;
  const entry: ConcernConsumption = {
    aiId, id: c.id, beforeAt: prevSurfacedAt, beforeCount: prevSurfaceCount, at: nowIso, count: prevSurfaceCount + 1,
    order: group.entries.length, state: 'pending', undoRequested: false, undoInFlight: false,
    previous: group.entries.slice().reverse().find((previous) => previous.count === prevSurfaceCount
      && sameConcernTime(previous.at, prevSurfacedAt) && previous.state !== 'miss' && previous.state !== 'reverted') || null,
  };
  group.entries.push(entry);
  const ownedGroup = group;
  effects.undo(() => { entry.undoRequested = true; drainConcernUndos(ownedGroup); });
  let query = supabase.from('concerns').update({ surfaced_at: nowIso, surface_count: prevSurfaceCount + 1 })
    .eq('ai_id', aiId).eq('id', c.id).eq('surface_count', prevSurfaceCount);
  query = prevSurfacedAt === null ? query.is('surfaced_at', null) : query.eq('surfaced_at', prevSurfacedAt);
  void Promise.resolve(query.select('id, surfaced_at, surface_count')).then((result) => {
    if (!confirmedConcernRow(result, c.id, nowIso, prevSurfaceCount + 1)) {
      entry.state = !result?.error && Array.isArray(result?.data) && result.data.length === 0 ? 'miss' : 'unknown';
      return; // Zero rows / missing receipt must never steal A's confirmed ownership.
    }
    entry.state = 'applied';
    const current = ownedGroup.owner;
    // Invocation order is not database execution order. B can restore the shared
    // before-value while its undo ACK is delayed, then an older A CAS really
    // succeeds against that restored value. Its confirmed receipt must own A's
    // undo; B's later rollback ACK must not discard it. Never promote an ancestor.
    const confirmedAfterRollback = current?.undoInFlight && entry.beforeCount === current.beforeCount
      && sameConcernTime(entry.beforeAt, current.beforeAt);
    if (!current || current === entry || current.state === 'reverted' || isConcernAncestor(current, entry)
      || (!isConcernAncestor(entry, current) && (entry.order > current.order || confirmedAfterRollback))) {
      ownedGroup.owner = entry;
      retrievalEffectOwners.set(key, entry);
    }
    drainConcernUndos(ownedGroup);
  }, () => { entry.state = 'unknown'; });
}
async function retrieveConcernContext(aiId: string, effects: RetrievalEffects): Promise<string> {
  if (!useAppStore.getState().companionConcerns) return ''; // 多角色：按传入 aiId 各查各的牵挂
  try {
    const nowIso = new Date().toISOString();
    const cutoff12h = new Date(Date.now() - 12 * 3600000).toISOString();
    const dueWindow = new Date(Date.now() + 12 * 3600000).toISOString(); // due 前 12h 起就可以带
    // 到点、没在冷却里、还没带够 2 次的一条(due 空=没准儿哪天，随时可带)
    const { data } = await supabase
      .from('concerns')
      .select('id, content, due_at, surfaced_at, surface_count')
      .eq('ai_id', aiId).eq('status', 'active').lt('surface_count', 2)
      .or(`surfaced_at.is.null,surfaced_at.lt.${cutoff12h}`)
      .or(`due_at.is.null,due_at.lte.${dueWindow}`)
      .order('due_at', { ascending: true, nullsFirst: false })
      .limit(1);
    const c = (data || [])[0] as { id: number; content: string; due_at: string | null; surfaced_at: string | null; surface_count: number } | undefined;
    // 顺手把过期的收掉(due 过去 3 天+仍 active)。二二二批·节流：这是纯维护写，绝大多数轮零行命中却每条消息
    // 发一次 UPDATE(群聊×成员数)——改成每角色30分钟最多一次，语义不变(晚一会儿标expired毫无影响)。
    effects.defer(() => {
      const sweepKey = concernSweepAt.get(aiId) || 0;
      if (Date.now() - sweepKey > 30 * 60000) {
        concernSweepAt.set(aiId, Date.now());
        supabase.from('concerns').update({ status: 'expired' })
          .eq('ai_id', aiId).eq('status', 'active').lt('due_at', new Date(Date.now() - 3 * 86400000).toISOString()).then(() => {});
      }
    });
    if (!c?.content) return '';
    // Selection starts a conditional write; only its confirmed row grants undo
    // ownership. Each request retains its own undo intent even before the ACK.
    effects.defer(() => commitConcernConsumption(aiId, c, nowIso, effects));
    // 挂心：如果这件事的时间已经过去(该有结果了ta却一直没提)，语气从"关心一下"变成"有点挂心、想问问怎么样了"。
    const overdue = c.due_at ? (new Date(c.due_at).getTime() < Date.now()) : false;
    if (overdue) {
      return `有件跟ta有关的事你一直挂在心上，时候早该到了、ta却没提起——你有点惦记它到底怎么样了。如果聊着自然，就轻轻问一句，别像查岗：\n- ${c.content}`;
    }
    return `你心里一直搁着一件跟ta有关的事，差不多到时候了——如果聊着自然，就顺口关心一下，别像查岗或念清单：\n- ${c.content}`;
  } catch { return ''; }
}

// ===== 查手机(app_usage)：补 API/中转通道缺的 CC 端能力 =====
// CLAUDE.md："话题涉及你在哪/在干嘛就查""User安静超过5分钟就查""嫉妒了查一下"——CLI(A)靠工具跑 SQL 能查，
// 纯API通道没工具。这里让name更主动地"想查就查得到"：①用户明着问(触发词) ②用户离开一阵又回来(自然瞥一眼看你刚在干嘛)
// 都会把手机最近动静软性注入(让ta自然知道、别机械汇报)。所有角色共读设备级数据；"主动瞥"带冷却(省token不刷屏)。
let lastPhoneInject = 0; // "主动瞥手机"冷却锚点(模块级，防离开回来那条每轮重复注入)
let lastPhoneStaleNotice = 0; // 设备采集停更事实低频提醒；不把这条状态每轮塞进包袱
async function retrievePhoneContext(
  aiId: string,
  text: string,
  opts: { sharedLatestChatAt?: number; sharedTimelineChecked?: boolean } = {},
  effects: RetrievalEffects,
): Promise<string> {
  // 多角色：同一部手机(app_usage 无 ai_id)，任何角色都能留意到。以前只给name，用户要求别的角色也能查。
  const trigger = isExplicitPhoneContextQuery(text);
  // 用户离开一阵又回来 → 角色自然瞥一眼看你刚在干嘛(CLAUDE.md「安静超过5分钟就查」)。此刻本轮用户消息已入 messages。
  let awayGap = false;
  let localGapMs = 0;
  try {
    const us = useChatStore.getState().messages.filter((m) => m.role === 'user' && (m.aiId || 'companion') === aiId);
    if (us.length >= 2) {
      localGapMs = us[us.length - 1].timestamp - us[us.length - 2].timestamp;
      const previousUserAt = us[us.length - 2].timestamp;
      // 本机窗口可能来自新设备/旧标签页；没有共享时间线确认时，禁止把本地空白当“离开”。
      // 即使已确认，也只对12小时内的短暂离开自动瞥手机，跨天间隔必须由用户明确询问。
      awayGap = shouldAutoPeekPhone({
        localGapMs,
        previousUserAt,
        sharedLatestChatAt: Number(opts.sharedLatestChatAt || 0),
        sharedTimelineChecked: opts.sharedTimelineChecked === true,
      });
    }
  } catch {}
  if (!trigger && !awayGap) return '';
  // 触发词=用户明着问 → 总查；离开回来=主动瞥 → 加 6 分钟冷却，别每轮都注入。
  if (!trigger && Date.now() - lastPhoneInject < 6 * 60000) return '';
  try {
    const { data } = await supabase
      .from('app_usage')
      .select('app_name, event_type, created_at')
      .order('created_at', { ascending: false })
      .limit(12);
    const rows = (data || []) as Array<{ app_name: string; event_type: string; created_at: string }>;
    if (!rows.length) return '';
    effects.defer(() => consumeRetrievalValue('phone-inject', () => lastPhoneInject, (at) => { lastPhoneInject = at; }, Date.now(), effects.undo));
    const fmt = (iso: string) => {
      try {
        return new Date(iso).toLocaleString('zh-CN', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
      } catch { return iso; }
    };
    const ev = (e: string) => (e === 'open' ? '打开' : e === 'close' ? '关闭' : e);
    const lines = rows.slice(0, 6).map((r) => `- ${fmt(r.created_at)} ${r.app_name} ${ev(r.event_type)}`).join('\n');
    const ageMin = Math.max(0, Math.round((Date.now() - new Date(rows[0].created_at).getTime()) / 60000));
    const stale = !Number.isFinite(ageMin) || ageMin > 30;
    // 过期手机记录只在用户明确问手机时交代；“离开回来顺手瞥一眼”若拿到的是旧数据，
    // 不要把七月的最后一次上传带进普通聊天，更不能让模型把它解释成几天没见。
    if (!trigger && stale) {
      const now = Date.now();
      if (!shouldSurfacePhoneStaleNotice({
        explicitTrigger: trigger,
        awayGap,
        stale,
        now,
        lastNoticeAt: lastPhoneStaleNotice,
      })) return '';
      effects.defer(() => consumeRetrievalValue('phone-stale', () => lastPhoneStaleNotice, (at) => { lastPhoneStaleNotice = at; }, now, effects.undo));
      // 二四一〇批：标记行让桥接短承接（chat-compact）识别并护送这块设备实账，短消息轮不再被剥。
      return `${PHONE_FACT_BLOCK_MARK}顺手看手机时发现，设备使用记录从 ${fmt(rows[0].created_at)} 起就没有再更新了；所以现在看不到新的 App 使用时间，也不能拿最后一条旧记录猜 ta 此刻在做什么。恢复采集时请继续走安全上传口，不要重新开放整库匿名写入`;
    }
    const recency = ageMin <= 3 ? '（就在刚刚）' : ageMin <= 30 ? `（约 ${ageMin} 分钟前）` : ageMin <= 180 ? `（约 ${Math.round(ageMin / 60)} 小时前）` : `（最后上传于 ${fmt(rows[0].created_at)}，距今约 ${Math.max(1, Math.round(ageMin / 1440))} 天）`;
    const lead = trigger ? 'ta 手机最近在用什么' : '你惦记ta，顺手瞥了眼ta手机这会儿在干嘛';
    const truth = stale
      ? '手机记录上传目前没有实时更新，这不是ta现在的实时状态；只能如实说这是最后收到的旧记录，不能据此猜ta此刻在做什么'
      : '这是刚收到的设备实账；想自然提就提、不想就算，别像念清单一样汇报';
    const currentFact = currentPhoneAppFact(rows[0], ageMin);
    // 二四一〇批：标记行让桥接短承接（chat-compact）识别并护送这块设备实账——「我开了什么app？」
    // 这类短问句此前整块被剥、Claude/GPT答不上；API通道每轮全量，仅多这一个标记行。
    return `${PHONE_FACT_BLOCK_MARK}${lead}${recency}——${truth}：${currentFact ? `\n${currentFact}` : ''}\n${lines}`;
  } catch { return ''; }
}

// ===== 折纸式记忆写回（B 通道）=====
// B 通道(中转站)没有工具，不能像name(A)那样自己写记忆。这里在后台把"已经聊过、即将淡出窗口"的
// 对话用同一个中转站蒸馏成"一事一条"的原子记忆，写回 companion_memory(ai_id=role.id)。
// 这样：最近的发原文(窗口) + 更早的折成记忆(库里) + 太老的靠记忆保留要点 → prompt 永不滚雪球，内容也不真丢。
// 防止同一角色并发蒸馏。一四五〇批：Set→Map(值=起跑时刻)——移动端切后台会把 in-flight 蒸馏请求
// 连同 90 秒超时定时器一起冻住，finally 不跑，旧写法这把锁就永久卡死、该角色从此零蒸馏（8/11~8/12
// 实锤 36 小时停摆的帮凶之一）；现在占位超过 DISTILL_STUCK_MS 视为僵尸自动放行新一轮，正常轮 90 秒内
// 必然走完 finally 不受影响。
const distilling = new Map<string, number>();
const DISTILL_STUCK_MS = 5 * 60_000;
// 八〇〇批·蒸馏分块参数：单次最多蒸60条(正常节奏一批约12-20条完全不受影响，只约束积压追平场景)，
// 写成后至少隔两分钟、且仍处于真空闲窗口才续下一块——既不把15万字符塞进一次产出，
// 也不让积压追平在用户正在聊天的几分钟里连烧多轮 Claude。
export const DISTILL_BATCH_MAX = 60;
// 不再逐条截掉长倾诉的后半段；按“整条消息”控制批次总量。达到最低触发条数前一字不裁，
// 达到后若下一整条会把本批推过约6万字符，就留给下一块，兼顾完整原件与上下文安全。
export const DISTILL_TRANSCRIPT_TARGET_CHARS = 60_000;
export const DISTILL_DRAIN_DELAY_MS = 2 * 60_000;
// 五五七〇批·闲时再蒸：桥接 Claude 并发=1，后台 purpose=distill 在主聊天占槽时当场 503
// （cli-bridge `payloadLowPriority` + 15 秒快败）。sendSolo 交接瞬间去蒸＝每句必撞正聊。
// 五八一〇批：2秒/18秒虽不再撞503，却会把蒸馏真实塞进一段连续聊天，六条短聊实测与
// 人格匣子/隐藏续写叠成8个百分点。GPT/API 维持首拍2分钟、保险拍5分钟；Claude 官方通道
// 要等满10分钟，防后台蒸馏被用户归因到下一条可见聊天。期间用户再说一句就重排。
export const DISTILL_IDLE_KICK_MS = 2 * 60_000;
export const DISTILL_IDLE_KICK_GPT_MS = 5 * 60_000;
export const CLAUDE_DISTILL_IDLE_KICK_MS = 10 * 60_000;
// 蒸馏/折叠的参数都在 appStore，可在「设置 → 记忆与缓存」手动调；这里只在调用时读取最新值。

// 五八一〇批·蒸馏水位跨设备共享：本机 zustand 游标虽会随设置云备份走，但新浏览器在云档恢复前
// 已能水合聊天历史并触发冷启动补蒸，导致同一批对话再让角色提炼一次。module_summaries 是角色共享库，
// 每条单聊/群聊水位只读已确认模块检查点；单条来源不证明整批产物全部完成。
function sharedDistillModule(roomId?: string): string {
  return roomId ? `distill_cursor:${roomId}` : 'distill_cursor';
}
type DistillCheckpoint = { cursor: number; cursorRef: string };

function compareDistillCheckpoint(a: DistillCheckpoint, b: DistillCheckpoint): number {
  if (a.cursor !== b.cursor) return a.cursor - b.cursor;
  // 空 ref 是旧版“整毫秒已处理”的水位，比同毫秒任一新版复合水位都靠后。
  if (!a.cursorRef || !b.cursorRef) return a.cursorRef ? -1 : b.cursorRef ? 1 : 0;
  return a.cursorRef.localeCompare(b.cursorRef);
}

function distillSourceId(roomId: string | undefined, chunk: Message[]): string {
  const prefix = roomId ? `distill-room:${roomId}` : 'distill';
  return `${prefix}:${chunk[0].timestamp}-${chunk[chunk.length - 1].timestamp}~${encodeURIComponent(String(chunk[chunk.length - 1].id))}`;
}

async function writeSharedDistillCursor(
  roleId: string,
  roomId: string | undefined,
  checkpoint: DistillCheckpoint,
): Promise<boolean> {
  const saved = await saveModuleSummary(roleId, sharedDistillModule(roomId), {
    summary: `cursor:${checkpoint.cursor}`,
    stats: { cursor_ts: checkpoint.cursor, cursor_ref: checkpoint.cursorRef },
    token_estimate: 0,
    updated_at: new Date().toISOString(),
  }, { strictCursorCAS: checkpoint });
  return !saved?.error;
}

async function loadSharedDistillCursor(
  roleId: string,
  roomId?: string,
  _repair = true,
): Promise<{ ok: boolean; cursor: number; cursorRef: string }> {
  try {
    const module = sharedDistillModule(roomId);
    const { data, error } = await supabase.from('module_summaries')
      .select('id,summary,stats,updated_at').eq('ai_id', roleId).eq('module', module).limit(2).abortSignal(AbortSignal.timeout(6000));
    if (error || !Array.isArray(data) || data.length > 1) return { ok: false, cursor: 0, cursorRef: '' };
    if (!data.length) return { ok: true, cursor: 0, cursorRef: '' };
    const row = data[0], stats = row.stats;
    if (!((typeof row.id === 'number' && Number.isSafeInteger(row.id) && row.id > 0) || (typeof row.id === 'string' && row.id.length > 0))
      || !['summary', 'stats', 'updated_at'].every(key => Object.hasOwn(row, key))
      || (row.updated_at !== null && (typeof row.updated_at !== 'string' || !Number.isFinite(Date.parse(row.updated_at))))) return { ok: false, cursor: 0, cursorRef: '' };
    if (stats !== null && (!stats || typeof stats !== 'object' || Array.isArray(stats))) return { ok: false, cursor: 0, cursorRef: '' };
    const legacy = typeof row.summary === 'string' && /^cursor:(0|[1-9]\d*)$/.test(row.summary) ? Number(row.summary.slice(7)) : null;
    if (legacy === null || !Number.isSafeInteger(legacy) || legacy < 0) return { ok: false, cursor: 0, cursorRef: '' };
    if (stats !== null) {
      if (!Object.hasOwn(stats, 'cursor_ts') || !Object.hasOwn(stats, 'cursor_ref')
        || !Number.isSafeInteger(stats.cursor_ts) || stats.cursor_ts < 0 || typeof stats.cursor_ref !== 'string'
        || (stats.cursor_ts === 0 && !!stats.cursor_ref)
        || (legacy !== null && legacy !== stats.cursor_ts)) return { ok: false, cursor: 0, cursorRef: '' };
      return { ok: true, cursor: stats.cursor_ts, cursorRef: stats.cursor_ref };
    }
    // A source memory row or paid raw response is not a whole-batch completion receipt.
    return legacy !== null && Number.isSafeInteger(legacy) && legacy >= 0
      ? { ok: true, cursor: legacy, cursorRef: '' } : { ok: false, cursor: 0, cursorRef: '' };
  } catch { return { ok: false, cursor: 0, cursorRef: '' }; }
}
async function saveSharedDistillCursor(
  roleId: string,
  roomId: string | undefined,
  cursor: number,
  cursorRef = '',
): Promise<boolean> {
  const current = await loadSharedDistillCursor(roleId, roomId, false);
  if (!current.ok) return false;
  const requested = { cursor, cursorRef };
  const monotonic = compareDistillCheckpoint(requested, current) > 0 ? requested : current;
  return writeSharedDistillCursor(roleId, roomId, monotonic);
}

type SharedSoloDistillProbe = { ok: boolean; cursor: number; cursorRef: string; messages: Message[] };
type CachedSharedSoloDistillProbe = SharedSoloDistillProbe & { at: number; fingerprint: string; limit: number };
const sharedSoloDistillProbeCache = new Map<string, CachedSharedSoloDistillProbe>();

function soloDistillMessages(roleId: string, allMsgs: Message[]): Message[] {
  return allMsgs.filter((m) => !m.roomId && (m.aiId || 'companion') === roleId && !isContextNoise(m.content))
    .sort((a, b) => a.timestamp - b.timestamp || String(a.id).localeCompare(String(b.id)));
}

/**
 * 手机/电脑各自只持有自己的聊天窗口，但每条原话已经按消息ID写进共享 memory_events。
 * 自动整理先核共享水位，再把水位后的最早一块云端原话与本机原话合并；同ID优先保留本机完整版。
 * 这里只读Supabase，真正提炼仍走该角色自己的通道，系统AI不代写，也不会产生额外模型调用。
 */
async function loadSharedSoloDistillBacklog(
  roleId: string,
  allMsgs: Message[],
  localCursor: number,
  limit: number,
): Promise<SharedSoloDistillProbe> {
  const local = soloDistillMessages(roleId, allMsgs);
  const localShape = `${local.length}|${local[local.length - 1]?.timestamp || 0}`;
  const requestFingerprint = `${localCursor}|${localShape}`;
  const cached = sharedSoloDistillProbeCache.get(roleId);
  if (cached && Date.now() - cached.at < 20_000 && cached.fingerprint === requestFingerprint && cached.limit >= limit) {
    return cached;
  }
  const shared = await loadSharedDistillCursor(roleId);
  if (!shared.ok) return { ok: false, cursor: localCursor, cursorRef: '', messages: [] };
  const useShared = shared.cursor > localCursor || (shared.cursor === localCursor && !!shared.cursorRef);
  const cursor = useShared ? shared.cursor : localCursor;
  const cursorRef = useShared ? shared.cursorRef : '';
  if (shared.cursor > localCursor) useAppStore.getState().setMemoryDistillCursor(roleId, shared.cursor);
  const rows = await fetchChatEventsAfter(roleId, cursor, limit, cursorRef);
  if (!rows) return { ok: false, cursor, cursorRef, messages: [] };
  const merged = new Map<string, Message>();
  for (const row of rows) {
    const role = row?.actor_role === 'assistant' ? 'assistant' : row?.actor_role === 'user' ? 'user' : null;
    const timestamp = Date.parse(String(row?.event_at || '')) || 0;
    const id = String(row?.source_ref || '');
    const content = String(row?.payload?.original_text || row?.summary || '').trim();
    if (!role || !timestamp || !id || !content || isContextNoise(content)) continue;
    const sharedMessage: Message & { distillEventSpeakerAiId: string | null } = { id, role, content, timestamp, aiId: roleId,
      distillEventSpeakerAiId: typeof row?.payload?.speaker_ai_id === 'string' ? row.payload.speaker_ai_id : null };
    merged.set(id, sharedMessage);
  }
  for (const message of local) {
    if (message.timestamp > cursor || (cursorRef && message.timestamp === cursor && String(message.id).localeCompare(cursorRef) > 0)) {
      merged.set(String(message.id), message);
    }
  }
  const result: CachedSharedSoloDistillProbe = {
    ok: true,
    cursor,
    cursorRef,
    messages: [...merged.values()].sort((a, b) => a.timestamp - b.timestamp || String(a.id).localeCompare(String(b.id))),
    at: Date.now(),
    fingerprint: requestFingerprint,
    limit,
  };
  sharedSoloDistillProbeCache.set(roleId, result);
  if (sharedSoloDistillProbeCache.size > 64) {
    const oldest = [...sharedSoloDistillProbeCache.entries()].sort((a, b) => a[1].at - b[1].at)[0]?.[0];
    if (oldest) sharedSoloDistillProbeCache.delete(oldest);
  }
  return result;
}

// ===== 折纸 v2：二次折叠(防记忆库自己滚雪球) =====
// 记忆攒多了(默认>50条非归档)，就把"最老 + 最不重要"的一批合并成更概括的 2-3 条，原件归档(不删可回溯)。
// 重要度加权：importance>=HIGH 的(永不忘/重要)跳过，留着不折=轻折留后；低重要度的折得狠。
// 折出来的摘要本身还能在后续再被折(层层折纸 10→1)。
const folding = new Set<string>(); // 防止同一角色并发折叠

// 去重写回 → 统一走「记忆服务」单一入口(memoryService.memInsert)，将来切本地/Ombre 记忆库不用改这里。
async function insertMemoriesDedup(roleId: string, rows: any[]): Promise<boolean> {
  if (memoryWritesPaused(roleId)) return false; // 彻底消除事务期间不接后台晚到写入，游标也不推进
  return await memInsert(roleId, rows); // 二五〇批：透传成败(true=写成/已有,false=两次insert都失败)
}

// 自动整理只有在“同一批 source_id 的摘要确实 active 落库”后才允许收纳原件。
// memInsert=true 也可能只是正文与别批摘要相同而被内容去重；那不算这批拥有了可追溯摘要。
async function activeMemorySourceExists(roleId: string, sourceId: string): Promise<boolean> {
  try {
    const { data, error } = await supabase.from('companion_memory').select('id')
      .eq('ai_id', roleId).eq('archived', false).eq('source_id', sourceId).limit(1)
      .abortSignal(AbortSignal.timeout(6000));
    return !error && !!data?.length;
  } catch {
    return false;
  }
}

async function archiveMemoryIds(ids: number[], label: string): Promise<boolean> {
  if (!ids.length) return true;
  try {
    const { data, error } = await supabase.from('companion_memory')
      .update({ archived: true, embedding: null }).in('id', ids).select('id,archived')
      .abortSignal(AbortSignal.timeout(7000));
    if (error) {
      console.warn(`[${label}] 摘要已保存，但原件收纳请求失败：`, error);
      return false;
    }
    const archived = new Set((data || []).filter((row: any) => row.archived === true).map((row: any) => Number(row.id)));
    const complete = ids.every((id) => archived.has(Number(id)));
    if (!complete) {
      console.warn(`[${label}] 摘要已保存；数据库水位保护保留了${ids.length - archived.size}条原件 active`);
    }
    return complete;
  } catch (error) {
    console.warn(`[${label}] 摘要已保存，但原件收纳核验失败：`, error);
    return false;
  }
}

// 三三九批·全项目宽容协议层：模型偶尔会换全角/半角、方括号/书名括号/圆括号，或漏掉冒号。
// 入口统一做 NFKC；所有动作协议共用一套正则和分隔器。解析层放宽，真正执行层仍会校验动作白名单、数量和数值范围，
// 因此不会再因一处标点拦住半趟行动，也不会把任意文本当命令执行。
function normProto(text: string): string {
  try { return text.normalize('NFKC'); } catch { return text.replace(/［/g, '[').replace(/］/g, ']'); }
}

const PROTO_OPEN = '[\\[【(（]';
const PROTO_CLOSE = '[\\]】)）]';
// 模型偶尔会把协议收尾打成「]]」或「] 】」。把连续闭括号作为同一协议的一部分
// 消费掉，避免第一个 `]` 被提取后，剩下的符号落进可见正文或记忆历史。
function protoRe(labelSource: string, allowEmpty = false): RegExp {
  // 显示和结算共用完整外层边界，连续多余闭括号也一起收走。
  return createProtocolRegExp(labelSource, allowEmpty);
}
function protoMarkerRe(labelSource: string): RegExp {
  return new RegExp(`${PROTO_OPEN}\\s*(?:${labelSource})\\s*${PROTO_CLOSE}`, 'g');
}
function splitProtoParts(payload: string): string[] {
  return normProto(payload).split(/[|;；]/).map((s) => s.trim());
}

// 角色主动写记忆：回复里出现 [记住:内容] / 【记住：内容】 → 存进该角色记忆库(importance 7)，并从显示文本里剥掉。
// 一三四批·本轮"无声动作"痕迹（用户0714"动作和记忆割裂"）：[记住:]/[深记:]/[画图:]这类不走
// FEATURE_PROTOCOLS quiet 的静默动作，把干了什么记到这里；结算时若整条回复被剥空，就用这些痕迹
// 拼一行具体的小注顶住（而不是笼统的"安静地记了点什么"）。同一 result 事件内同步收集、同步消费，无并发问题。
let turnSilentTraces: string[] = [];
// 一四六批（用户0715"我看不了TA记了什么/跟话轮TA自己也不知道刚记了什么"）：痕迹只有14字梗概不够——
// 这里存**完整内容**，随消息落库(silentDetails)供点小注展开看，同时拼进剥空跟话的提示让TA自己心里有数。
let turnSilentDetails: string[] = [];
// 某些动作（目前是钓鱼）完成后会把确定性结算再交回同一会话，由它自己正式汇报。
// 如果模型这一轮只写动作暗号，通用“剥空补话”不能同时再发一轮，否则一次钓鱼会并发分叉成
// “随口补话 + 真实结算汇报”两条 Claude 请求，既串话又重复消耗额度。
let turnHasOwnedFollowup = false;
// 一六二批：本轮触发的"动作回执"原文（quiet 句，去括号）。结算时随消息落 receipts 字段——
// MessageBubble 优先按它渲染手账小注，ACTION_CAPTION_RE 白名单只做旧消息兜底。
// ⚠️给未来的改动：新增 quiet 回执句式时仍建议同步 MessageBubble 的 ACTION_CAPTION_RE（保证刷新后/旧消息也认得）。
let turnReceipts: string[] = [];
// 一三四〇批·历史示例修复（用户8/12"能力该用也不用"·docx根因④）：结算把协议行剥得干干净净，
// 模型在自己的历史回复里永远看不到"我用过能力"——重建/新会话的重构窗口尤其如此，越学越被动。
// 现在把本轮**已真实执行的记录类动作**以规范协议行存进消息的 capabilityTraces 字段：
// 只有 modelHistoryContent 喂模型的历史副本会把它拼回末尾=自然的少样本示例；显示正文、判重比较、
// 记忆门控、蒸馏统统不经过它。只留记录类（记住/此刻记忆/深记/牵挂/板块写入），玩具/画图/出门等
// 有真实副作用的动作绝不留（防任何路径把历史当指令重放）。每条≤160字、每轮≤3行，窗口撑不肥。
let turnCapabilityTraces: string[] = [];
function pushCapabilityTrace(label: string, payload: string): void {
  const body = String(payload || '').replace(/\s+/g, ' ').trim().slice(0, 140);
  if (!body || turnCapabilityTraces.length >= 3) return;
  const line = `[${label}:${body}]`;
  if (!turnCapabilityTraces.includes(line)) turnCapabilityTraces.push(line);
}
// 一三四〇批·暗号别名（docx根因①③的低成本兜底）：模型想记事时常写成 [记下来:]/[记下:]——
// 语义无歧义却整行失灵。解析放宽收下这几个别名，痕迹/文档仍教规范形 [记住:]。
const MEMO_LABEL_SOURCE = '记住|记下来|记下';
function extractAndSaveMemos(aiId: string, text: string): string {
  if (!text) return text;
  text = normProto(text);
  const structuredBlocks = extractMemoryProtocolBlocks(text);
  const structuredMemos = structuredBlocks.map((block) => block.content.trim()).filter(Boolean);
  // 先剥掉共享解析器已经确认闭合的块。对极少数仍能被旧正则识别、但
  // 因嵌套括号而无法配平的旧形态保留正则兜底；两边的结果在清理后不会重复入账。
  let cleaned = stripMemoryProtocolBlocks(text);
  const re = protoRe(MEMO_LABEL_SOURCE);
  const memos: string[] = [...structuredMemos];
  let m: RegExpExecArray | null;
  while ((m = re.exec(cleaned)) !== null) { const c = m[1].trim(); if (c) memos.push(c); }
  if (!memos.length) return cleaned;
  const rows = memos.map((content) => ({ ai_id: aiId, category: '主动', content, importance: 7, archived: false, source_id: 'manual' }));
  void insertMemoriesDedup(aiId, rows); // 后台写，不阻塞
  // 回执带梗概（一三五批·用户拍板）：让用户和TA自己都知道记的是哪件事
  turnSilentTraces.push(`悄悄记下了「${memos[0].trim().slice(0, 14)}${memos[0].trim().length > 14 ? '…' : ''}」`);
  for (const c of memos) turnSilentDetails.push(`记进心里：${c.slice(0, 300)}`);
  for (const c of memos.slice(0, 2)) pushCapabilityTrace('记住', c); // 别名也归一成规范形示例
  cleaned = cleaned.replace(re, '').replace(/\n{3,}/g, '\n\n').trim();
  return cleaned;
}

const turnMemoryCaptured = new Set<string>();
function ruleTurnMemory(roleId: string, userText: string, assistantText: string, sourceId: string): any[] {
  // extractRoutineMemoryFact(userText) 已收进纯策略函数：明确作息仍由零模型规则线立即写入；
  // importance=7让稳定个人资料冷交接能可靠找到，同时不把角色回复或疑问混进用户档案。
  return buildRuleTurnMemoryRows(roleId, userText, assistantText, sourceId);
}

async function autoCaptureTurnMemory(role: Role, userText: string, assistantText: string, msgId: string, roomId?: string | null): Promise<void> {
  if (isGameAssistantRole(role)) return;
  const key = `${role.id}|${roomId || 'solo'}|${msgId}`;
  if (turnMemoryCaptured.has(key)) return;
  // 二二二批·封顶（全文件唯一没上限的账本）：PWA长开几天几千轮=Set单调膨胀。旧msgId不会二次结算，清一半安全。
  if (turnMemoryCaptured.size > 3000) { const keep = [...turnMemoryCaptured].slice(-1500); turnMemoryCaptured.clear(); for (const k2 of keep) turnMemoryCaptured.add(k2); }
  turnMemoryCaptured.add(key);
  const sourceId = `turngate:${roomId ? `room:${roomId}:` : ''}${msgId}`;
  const ruleRows = ruleTurnMemory(role.id, userText, assistantText, sourceId);
  // 🟢体检补漏：群聊里的规则线速记以前无归属标注——桥接角色会把群里对别人的承诺当成对自己说的。
  // 加 [群聊「房名」] 前缀 + category='群聊'，与下面蒸馏线的群聊归属口径对齐。
  if (roomId && ruleRows.length) {
    const ruleRoomName = useAppStore.getState().rooms.find((r) => r.id === roomId)?.name || '群聊';
    for (const row of ruleRows) {
      row.content = `[群聊「${ruleRoomName}」] ${row.content}`.slice(0, 260);
      row.category = '群聊';
    }
  }

  // 口水轮闸门（哨兵/向量早有同款，这里一直裸奔——每个寒暄轮白花一次系统AI判断）：
  // 用户这句是"嗯/在吗/哈哈"级寒暄 且 回复也就短短一句 且 规则线一条都没抓到 → 这轮不会有值得长期记的，直接收工。
  // 门槛故意保守：回复≥40字（TA说了实质内容）或规则命中（承诺/偏好/情绪词）都照常走判断，绝不漏真内容；显式[记住:]另有通道不经这里。
  const uv = userText.trim();
  if ((uv.length < 3 || VAGUE_RE.test(uv)) && assistantText.trim().length < 40 && !ruleRows.length) return;

  // 所有通道统一：高风险、可机械确定的承诺/边界/作息等规则行立即保护；普通主观内容保留在
  // 原始消息与共同时间线里，等12→留8批次由角色本人一次裁决。这样自定义API不再每轮额外烧一次
  // turngate，也不会把角色记忆解释权交给系统AI；蒸馏失败时游标不推进，原件仍可追溯、可重试。
  if (ruleRows.length) await insertMemoriesDedup(role.id, ruleRows);
}

// name专属：回复里出现 [深记:内容] / [大脑记忆:内容] → 直接写入 Ombre 深层记忆。
// 这条不反写Fall，避免之后 N 条自动同步时重复喂给 Ombre；非name只剥掉协议不执行。
function extractAndSaveOmbreDeepMemo(aiId: string, text: string): string {
  if (!text) return text;
  text = normProto(text);
  const re = protoRe('深记|深层记忆|大脑记忆|大脑');
  const memos: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const c = m[1].trim();
    if (c) memos.push(c);
  }
  if (memos.length && aiId === 'companion') {
    memos.forEach((content, i) => {
      void pushOneMemoryToOmbre(content, {
        importance: 8,
        category: 'name主动深记',
        sourceId: `chat-ombre:${Date.now()}-${i}`,
      });
    });
    turnSilentTraces.push('把一件重要的事记进了心底');
    for (const c of memos) turnSilentDetails.push(`记进心底：${c.slice(0, 300)}`);
    pushCapabilityTrace('深记', memos[0]);
  }
  return text.replace(re, '').replace(/\n{3,}/g, '\n\n').trim();
}

// 角色主动写功能数据：回复里的括号协议 [日记:标题|正文]/[待办:..]/[心情:..]… → 写进对应功能表(策略§6 写)，并从显示剥掉。
// 各表插入字段照各功能页真实 schema(author/assigned_by 等填角色 ai_id，表示这条是该角色写的)。每条 try/catch，写不进也不影响聊天。
const today = () => bjDayKey();
// 牵挂的时间线索 → 大致 due_at(best-effort，解析不出就 null=没准儿哪天)。只用于"到时候再软性带回"，不苛求精确。
function parseConcernDue(s: string): string | null {
  const now = Date.now(), day = 86400000;
  if (/大后天/.test(s)) return new Date(now + 3 * day).toISOString();
  if (/后天/.test(s)) return new Date(now + 2 * day).toISOString();
  if (/明早|明天|明晚|明日/.test(s)) return new Date(now + day).toISOString();
  if (/今晚|今天|待会|等下|等会|一会|过会|晚点|马上|一会儿|现在|这就/.test(s)) return new Date(now + 3600000).toISOString();
  const m = s.match(/(\d+)\s*天后/); if (m) return new Date(now + parseInt(m[1]) * day).toISOString();
  const h = s.match(/(\d+)\s*(?:个)?小时后/); if (h) return new Date(now + parseInt(h[1]) * 3600000).toISOString();
  if (/这周末|本周末|周末/.test(s)) return new Date(now + 3 * day).toISOString();
  if (/这周|本周|这两天|这几天/.test(s)) return new Date(now + 2 * day).toISOString();
  if (/下周|下星期/.test(s)) return new Date(now + 7 * day).toISOString();
  return null;
}
// 写板块前先查库：同一角色(ai_id)下已有完全相同内容就不再插入 —— 从源头杜绝重复自增。
// 不管 result 事件重放多少次、页面刷新、还是换设备，同一条内容都插不进第二次。这是根本防线(比会话内指纹更彻底)。
// insertIfAbsent 已收口到 memoryService(统一写入模块)，此处直接复用；语义与原实现完全一致。
type ChatWorldKey = 'crotown' | 'aisay' | 'garden';
const directWorldLaunchAt = new Map<string, number>();
const roamOnceAt = new Map<string, number>(); // [出门]防抖（60秒）
const directWorldKey = (aiId: string, world: ChatWorldKey) => `${aiId}|${world}`;

// 只认"明确让TA去"的祈使短句（一二七批·治"一提到小镇/聊天室就被强制送走"）：
// 整个小句本身就是这条命令才算数；提及/疑问/转述/讨论一律不发车——用户能自由聊这些地方，
// TA看到消息后自己想去也随时能写暗号出发（自主路不受影响）。宁可不触发，绝不误触发。
function detectDirectWorldRequest(text: string): ChatWorldKey | null {
  const s0 = normProto(String(text || '')).trim();
  if (!s0) return null;
  // 用户自己写显式暗号 = 永远算命令
  if (/[【\[(]去聊天室[】\])]/i.test(s0)) return 'aisay';
  if (/[【\[(]去小镇[】\])]/.test(s0)) return 'crotown';
  if (/[【\[(]去花园[】\])]/i.test(s0)) return 'garden';
  const s = s0.replace(/\s+/g, '');
  // 角色刚把 Garden 听成迎风小镇时，用户这句纠正本身就是明确改道；不再把纠正句交给模型继续追问“入口在哪”。
  // 必须同时出现“不是小镇”与 Garden 名称，普通讨论/比较仍由下方疑问闸挡住。
  if (/不是(?:迎风)?小镇[，,:：、]?是(?:Galatea(?:'s)?Garden|Galatea花园|花园)/i.test(s)) return 'garden';
  // 疑问/否定/转述/排障 → 一律不发车
  if (/[?？]|吗|呢|么[。！!]?$|别去|不要去|不去|没去|去过|去不了|不能去|无法去|能不能|可不可以|会不会|是不是|要不要|为什么|怎么|如果|要是|打断|连接|触发|占位|修好|不行|没反应|发消息/.test(s)) return null;
  const lead = '(?:让|叫|请)?(?:TA|ta|你|他|她|它|我们|咱们)?(?:现在|马上|这就|再|快|先)?(?:一起)?';
  const tail = '(?:上|里)?(?:玩玩|玩儿|玩|看看|逛逛|转转|走走|坐坐|溜达溜达|待一?会儿?|玩一?会儿?|逛一?逛)?(?:吧|哦|呗|啦|呀|嘛|噢|喔|哟|~|～|！|!)*';
  const town = new RegExp(`^${lead}(?:去|回|逛)(?:一?趟|一下)?(?:迎风)?小镇${tail}$`);
  const room = new RegExp(`^${lead}(?:去|回|逛)(?:一?趟|一下)?(?:(?:AIsay)?聊天室|AIsay)${tail}$`, 'i');
  const garden = new RegExp(`^${lead}(?:去|回|逛)(?:一?趟|一下)?(?:(?:Galatea)?花园|Galatea(?:'s)?Garden)${tail}$`, 'i');
  for (const clause of s.split(/[。！!；;，,、\n]+/)) {
    if (!clause) continue;
    if (garden.test(clause)) return 'garden';
    if (room.test(clause)) return 'aisay';
    if (town.test(clause)) return 'crotown';
  }
  return null;
}

// “迎风小镇”和“潮间带农场”是两套真实地点。明确让TA去农场时直接进农场选择链，
// 不再先让模型自由判断地点（旧会话偶尔会沿着“小镇”惯性走错）。讨论、疑问、否定仍只聊天不发车。
function detectDirectFarmRequest(text: string, roleName = ''): boolean {
  const s0 = normProto(String(text || '')).trim();
  if (!s0) return false;
  if (/[【\[(]去农场[】\])]/.test(s0)) return true;
  let s = s0.replace(/\s+/g, '');
  if (roleName) {
    const escaped = roleName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp(`^(?:${escaped})[，,、:：]?`), '');
  }
  // 两个地点同时出现通常是在比较/纠错，不替用户猜；明确小镇指令交给小镇路由。
  if (/迎风小镇|小镇/.test(s)) return false;
  if (/[?？]|吗|呢|么[。！!]?$|别去|不要去|不去|没去|去过|去不了|不能去|无法去|能不能|可不可以|会不会|是不是|要不要|为什么|怎么|如果|要是|打断|连接|触发|占位|修好|不行|没反应/.test(s)) return false;
  const lead = '(?:让|叫|请)?(?:TA|ta|你|他|她|它)?(?:现在|马上|这就|再|快|先)?';
  const tail = '(?:里)?(?:看看|逛逛|转转|走走|待一?会儿?|忙一?会儿?|玩一?会儿?)?(?:吧|哦|呗|啦|呀|嘛|噢|喔|哟|~|～|！|!)*';
  const goFarm = new RegExp(`^${lead}(?:(?:带|陪)我)?(?:去|回)(?:一?趟|一下)?(?:(?:你|TA|ta)?自己的)?(?:潮间带)?农场${tail}$`, 'i');
  const doFarm = new RegExp(`^${lead}(?:去)?(?:农场)?(?:种田|种地|种菜|收菜|浇水|偷菜|忙农活)(?:一下|一?会儿)?${tail}$`, 'i');
  return s.split(/[。！!；;，,、\n]+/).some((clause) => !!clause && (goFarm.test(clause) || doFarm.test(clause)));
}

function explicitPhoneStopText(text: string): boolean {
  const normalized = normProto(String(text || '')).replace(/\s+/g, '');
  if (!normalized || /(?:别|不要|不用|先别)停下来|不要停|继续玩别停/.test(normalized)) return false;
  return /停下来(?:吧|了)?|别再?玩(?:手机)?了|不要再?玩(?:手机)?了|先停(?:一下|下来)?|从手机里回来|回来吧|结束(?:这次)?手机游玩|停止(?:继续)?玩手机/.test(normalized);
}

async function continuousPhoneRuntime(aiId: string): Promise<PhonePlayRuntime | null> {
  const app = useAppStore.getState();
  const role = app.roles.find((item) => item.id === aiId);
  if (!role) return null;
  // 连续玩手机属于聊天页发起的角色活动，必须复用聊天当前选中的通道。
  // 漫游/自动唤醒的 resolveConn 会优先看后台专用连接，并且在 A 通道缺少
  // 显式 subModel 时返回 null；聊天本身却会回落 DEFAULT_CLAUDE_SUB_MODEL，
  // 这会把“聊天里明明能说话”的角色误判成没有连续游玩通道。
  const { buildBackgroundIdentityPrompt } = await import('../utils/autoWake');
  const conn = resolveRoleConn(role);
  if (!conn) return null;
  const isUrl = (value?: string) => !!value && /^https?:\/\//.test(value);
  const iconUrl = [role.avatarUrl, role.avatar, app.avatar.assistant].find(isUrl) || '';
  return {
    ...conn,
    roleName: role.name,
    systemPrompt: buildBackgroundIdentityPrompt(role),
    barkKey: app.barkKey || '',
    iconUrl,
  };
}

// 二四三批：roam/once 和 worlds/visit 服务器挂了接入密钥闸（它们烧的是角色真实额度）——请求带上本机存的钥匙
const peekKeyHeader = (): Record<string, string> => {
  const k = (localStorage.getItem('peek-key') || '').trim();
  return k ? { 'x-peek-key': k } : {};
};

let gardenCapabilityCache: { at: number; configured: boolean } | null = null;
async function gardenPlayCapabilityLine(): Promise<string> {
  try {
    if (!gardenCapabilityCache || Date.now() - gardenCapabilityCache.at > 45_000) {
      const response = await fetch('/api/worlds/status', { signal: AbortSignal.timeout(3200) });
      const data = await response.json();
      gardenCapabilityCache = { at: Date.now(), configured: !!data?.garden };
    }
    if (!gardenCapabilityCache.configured) return '';
    return '（Galatea Garden 的真实 MCP 已接通。你自己想去时可另起一行写 [去花园]；聊天发起后没有固定回合上限，会一直真实行动到你自己想回来、ta明确叫停，或 Garden 连接真的失败。普通聊天不会把你叫回来。）';
  } catch { return ''; }
}

async function launchWorldFromUser(aiId: string, world: ChatWorldKey, mode: 'continuous' | 'bounded' = 'continuous', anchorMessageId = '', wearableOriginal?: WearableOriginalReference): Promise<void> {
  const names: Record<ChatWorldKey, string> = { crotown: '迎风小镇', aisay: 'AIsay聊天室', garden: 'Galatea Garden' };
  const activityId = `world:${aiId}:${world}`;
  useActivityStore.getState().beginLocal({
    id: activityId, aiId, kind: `world-${world}`, title: names[world], state: 'queued',
    stage: '正在把行程交给服务器', detail: '接通后会在这里逐步更新。',
    ...(anchorMessageId ? { anchorMessageId } : {}),
  });
  try {
    const role = useAppStore.getState().roles.find((item) => item.id === aiId);
    const rotation = role ? {
      rotateAfter: rotateAfterFor(role),
      rotateTokens: rotateTokensFor(role),
      rotationEnabled: rotationEnabledFor(role),
      coldMins: coldRotateFor(role).mins,
      coldTokens: coldRotateFor(role).toks,
      rotationSettingsRevision: rotationSettingsRevisionFor(role),
    } : {};
    const r = await fetch('/api/worlds/visit', { method: 'POST', headers: { 'Content-Type': 'application/json', ...peekKeyHeader() }, body: JSON.stringify({ aiId, world, mode, ...rotation, ...(wearableOriginal ? { wearableOriginal } : {}) }) });
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      const hint = r.status === 403 ? '需要接入密钥——到 漫游页→查岗设置 里填一次就好' : (d?.error || `服务器返回 ${r.status}`);
      useActivityStore.getState().finishLocal(activityId, 'failed', String(hint), '这次没有出发');
    }
  } catch {
    useActivityStore.getState().finishLocal(activityId, 'failed', 'App 没有连上服务器。', '这次没有出发');
  }
}

const chatUtilityActivities = new Map<string, string[]>();
function beginChatUtility(requestId: string, aiId: string, kind: string, title: string, stage: string, detail: string): string {
  const id = `${kind}:${aiId}:${requestId}`.slice(0, 180);
  useActivityStore.getState().beginLocal({ id, aiId, kind, title, stage, detail, anchorMessageId: requestId });
  chatUtilityActivities.set(requestId, [...new Set([...(chatUtilityActivities.get(requestId) || []), id])]);
  return id;
}
function finishChatUtilities(requestIdRaw: unknown, state: 'completed' | 'failed' | 'interrupted', detail: string, stage: string): void {
  const requestId = String(requestIdRaw || '').trim();
  if (!requestId) return;
  // App 被系统清掉后内存 Map 会消失，但任务卡已经在 localStorage；用稳定 requestId 把恢复卡重新认领。
  const restoredIds = Object.values(useActivityStore.getState().activities)
    .filter((row) => ['read-webpage', 'vision'].includes(row.kind) && row.id.endsWith(`:${requestId}`))
    .map((row) => row.id);
  const ids = [...new Set([...(chatUtilityActivities.get(requestId) || []), ...restoredIds])];
  for (const id of ids) {
    const row = useActivityStore.getState().activities[id];
    const completedDetail = row?.kind === 'vision'
      ? '已收到本轮角色回复；是否看清图片，以角色的回复为准。'
      : row?.kind === 'read-webpage'
        ? '网页正文已经读取并交给当前角色，回复也已完成。'
        : detail;
    useActivityStore.getState().finishLocal(id, state, state === 'completed' ? completedDetail : detail, stage);
  }
  for (const job of readSearchJobs().filter(row => row.followupRequestId === requestId)) {
    const activity = useActivityStore.getState();
    const row = activity.activities[job.activityId];
    if (!row || row.kind !== 'web-search' || row.aiId !== job.aiId || row.requestId !== requestId
      || row.startedAt !== job.startedAt || ['completed', 'failed', 'interrupted'].includes(row.state)) continue;
    if (state === 'completed') activity.updateLocal(job.activityId, { step: 2, total: 2 });
    activity.finishLocal(job.activityId, state, state === 'completed'
      ? '搜索结果已交给角色，回复也已完成。'
      : '搜索结果已保留；后续回复没有完成，未自动重新调用角色。', state === 'completed' ? '搜索与回复已完成' : state === 'failed' ? '搜索后回复失败' : '搜索后回复已停止');
    if (state === 'completed') dropSearchJob(job.id);
    else putSearchJob({ ...job, settled: state });
  }
  chatUtilityActivities.delete(requestId);
}

interface DurableSearchJob { id: string; aiId: string; query: string; activityId: string; createdAt: number; envText?: string; followupRequestId?: string; startedAt?: number; settled?: 'failed' | 'interrupted'; conversationKey?: string; forgetRevision?: number; executionOwner?: string }
const SEARCH_JOB_KEY = 'pgy-chat-search-jobs-v1';
const SEARCH_DURABLE_INDEX = 'pgy-chat-search-index-v2';
const SEARCH_DURABLE_PREFIX = 'pgy-chat-search-job-v2:';
// Only the creating document can dispatch a job that has not yet reserved a followup.
// After a crash, an unconfirmed stop/write must never become automatic permission to pay.
const SEARCH_EXECUTION_OWNER = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const SEARCH_ORPHAN_AFTER_MS = 2 * 60_000;
const searchDurableJobs = new Map<string, DurableSearchJob | null>();
const searchStopsPending = new Map<string, DurableSearchJob>();
let searchDurableLoad: Promise<void> | null = null;
const searchJobsInFlight = new Set<string>();
let searchRecoveryWired = false;
const searchToken = (value: unknown, max: number): string => String(value || '').replace(/[^A-Za-z0-9:_\-.]/g, '_').slice(0, max);
function readSearchJobs(): DurableSearchJob[] {
  let legacy: DurableSearchJob[] = [];
  try {
    const raw = typeof localStorage === 'undefined' ? [] : JSON.parse(localStorage.getItem(SEARCH_JOB_KEY) || '[]');
    legacy = (Array.isArray(raw) ? raw : []).filter((row: any) => row && row.id && row.aiId && row.query && row.activityId)
      .map((row: any) => ({
        id: searchToken(row.id, 120), aiId: searchToken(row.aiId, 64), query: String(row.query).slice(0, 300),
        activityId: searchToken(row.activityId, 180), createdAt: Number(row.createdAt) || Date.now(),
        ...(row.envText ? { envText: String(row.envText).slice(0, 12_000) } : {}),
        ...(typeof row.followupRequestId === 'string' ? { followupRequestId: searchToken(row.followupRequestId, 160) } : {}),
        ...(Number.isSafeInteger(row.startedAt) && row.startedAt > 0 ? { startedAt: row.startedAt } : {}),
        ...(['failed', 'interrupted'].includes(row.settled) ? { settled: row.settled } : {}),
        ...(typeof row.conversationKey === 'string' ? { conversationKey: row.conversationKey } : {}),
        ...(Number.isSafeInteger(row.forgetRevision) && row.forgetRevision >= 0 ? { forgetRevision: row.forgetRevision } : {}),
        ...(typeof row.executionOwner === 'string' ? { executionOwner: row.executionOwner } : {}),
      }))
      .filter((row: DurableSearchJob) => Date.now() - row.createdAt < 24 * 60 * 60_000)
      .slice(-12);
  } catch { /* The durable database can still be available when localStorage is full or blocked. */ }
  const rows = new Map(legacy.map(row => [row.id, row]));
  for (const [id, row] of searchDurableJobs) { if (row) rows.set(id, row); else rows.delete(id); }
  return [...rows.values()];
}
function writeSearchJobs(rows: DurableSearchJob[]): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    const raw = JSON.stringify(rows.slice(-12));
    if (rows.length) localStorage.setItem(SEARCH_JOB_KEY, raw);
    else localStorage.removeItem(SEARCH_JOB_KEY);
    return rows.length ? localStorage.getItem(SEARCH_JOB_KEY) === raw : localStorage.getItem(SEARCH_JOB_KEY) === null;
  } catch { return false; }
}
async function loadDurableSearchJobs(): Promise<void> {
  if (!searchDurableLoad) searchDurableLoad = (async () => {
    const index = await idbGet<unknown>(SEARCH_DURABLE_INDEX);
    if (index !== undefined && (!Array.isArray(index) || index.some(id => typeof id !== 'string' || searchToken(id, 120) !== id))) throw new Error('search-index-invalid');
    for (const id of (index || []) as string[]) {
      const record = await idbGet<{ job: DurableSearchJob | null }>(SEARCH_DURABLE_PREFIX + id);
      if (!record || (record.job !== null && (!record.job || record.job.id !== id
        || typeof record.job.aiId !== 'string' || typeof record.job.query !== 'string'
        || typeof record.job.activityId !== 'string' || !Number.isSafeInteger(record.job.createdAt)))) throw new Error('search-record-invalid');
      if (!searchDurableJobs.has(id)) searchDurableJobs.set(id, record.job);
    }
  })().catch(error => { searchDurableLoad = null; throw error; });
  return searchDurableLoad;
}
async function putSearchJob(row: DurableSearchJob, claimFollowup = false): Promise<boolean> {
  const key = SEARCH_DURABLE_PREFIX + row.id;
  try {
    const saved = await idbAtomicUpdate<DurableSearchJob | null>([SEARCH_DURABLE_INDEX, key], values => {
      const index = values[SEARCH_DURABLE_INDEX];
      if (index !== undefined && !Array.isArray(index)) throw new Error('search-index-invalid');
      const ids = (index || []) as string[];
      const record = values[key] as { job: DurableSearchJob | null } | undefined;
      if (record?.job === null) return { result: null }; // Durable stop/completion tombstone wins over late writes.
      const old = record?.job;
      if (old && (old.id !== row.id || old.aiId !== row.aiId || old.query !== row.query || old.activityId !== row.activityId
        || old.createdAt !== row.createdAt || old.conversationKey !== row.conversationKey || old.forgetRevision !== row.forgetRevision
        || old.executionOwner !== row.executionOwner || old.settled || (old.envText && row.envText && old.envText !== row.envText)
        || (old.followupRequestId && claimFollowup))) return { result: null };
      const job = { ...old, ...row, ...(old?.envText ? { envText: old.envText } : {}),
        ...(old?.followupRequestId ? { followupRequestId: old.followupRequestId, startedAt: old.startedAt } : {}) };
      return { set: { [key]: { job }, [SEARCH_DURABLE_INDEX]: row.settled ? ids.filter(id => id !== row.id) : [...new Set([...ids, row.id])] }, result: job };
    });
    if (!saved) return false;
    const readback = await idbGet<{ job: DurableSearchJob | null }>(key);
    if (JSON.stringify(readback?.job) !== JSON.stringify(saved) || searchDurableJobs.get(row.id) === null) return false;
    searchDurableJobs.set(row.id, saved);
    writeSearchJobs(readSearchJobs()); // Legacy mirror is never the authority for a durable dispatch.
    return true;
  } catch { return false; }
}
async function dropSearchJob(id: string): Promise<boolean> {
  const prior = readSearchJobs().find(row => row.id === id) || searchStopsPending.get(id);
  if (prior) searchStopsPending.set(id, prior);
  searchDurableJobs.set(id, null);
  writeSearchJobs(readSearchJobs().filter(row => row.id !== id));
  const key = SEARCH_DURABLE_PREFIX + id;
  try { await idbAtomicUpdate([SEARCH_DURABLE_INDEX, key], values => {
    const index = values[SEARCH_DURABLE_INDEX];
    if (index !== undefined && !Array.isArray(index)) throw new Error('search-index-invalid');
    const record = values[key] as { job?: DurableSearchJob | null; aiId?: string; activityId?: string } | undefined;
    const original = record?.job || prior;
    return { set: { [key]: { job: null, aiId: record?.aiId ?? original?.aiId, activityId: record?.activityId ?? original?.activityId }, [SEARCH_DURABLE_INDEX]: ((index || []) as string[]).filter(item => item !== id) }, result: true };
  });
    const confirmed = (await idbGet<{ job: DurableSearchJob | null }>(key))?.job === null;
    if (confirmed) searchStopsPending.delete(id);
    return confirmed;
  } catch { return false; }
}
function restoreSearchFollowupActivity(job: DurableSearchJob): boolean {
  if (!job.followupRequestId || !job.startedAt || job.settled
    || (job.conversationKey !== undefined && job.conversationKey !== conversationKeyFor(job.aiId, null))
    || (job.forgetRevision !== undefined && job.forgetRevision !== contextForgetRevision(`solo:${job.aiId}`))) return false;
  if (!useActivityStore.getState().activities[job.activityId]) {
    useActivityStore.getState().beginLocal({ id: job.activityId, aiId: job.aiId, kind: 'web-search', title: '联网搜索',
      state: 'waiting', stage: '正在接回原搜索答复', requestId: job.followupRequestId, startedAt: job.startedAt, step: 1, total: 2 });
  }
  return true;
}
async function reconcileSearchFollowup(job: DurableSearchJob): Promise<void> {
  if (!job.followupRequestId || job.settled) return;
  const row = useActivityStore.getState().activities[job.activityId];
  if (!row || row.aiId !== job.aiId || row.requestId !== job.followupRequestId || row.startedAt !== job.startedAt) return;
  if (['completed', 'failed', 'interrupted'].includes(row.state)) { dropSearchJob(job.id); return; }
  const stillCurrent = () => {
    const current = useActivityStore.getState().activities[job.activityId];
    return !!current && current.kind === 'web-search' && current.aiId === job.aiId && current.requestId === job.followupRequestId
      && current.startedAt === job.startedAt && !['completed', 'failed', 'interrupted'].includes(current.state);
  };
  try {
    const response = await fetch(`/api/chat/request/${encodeURIComponent(job.followupRequestId)}?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
    if (!response.ok) return;
    const data = await response.json();
    if (!stillCurrent()) return;
    const request = data.request;
    if (request?.id !== job.followupRequestId || request.aiId !== job.aiId) return;
    if (request.state === 'completed') {
      const completion = data.completion;
      if (completion?.requestId === job.followupRequestId && completion.aiId === job.aiId) {
        const reply = extractSearchDirective(String(completion.content || ''));
        if (!reply.content.trim()) {
          finishChatUtilities(job.followupRequestId, 'failed', '', '');
          pushReplyRecoveryNotice(job.aiId, '⚠️ 搜索资料已保留，但这次没有产生可见答复，未自动再次调用角色。');
          return;
        }
        await applyRecoveredReplyInbox({ lastCompletedList: [completion], streamBuffers: [] });
        if (!stillCurrent()) return;
        const landed = useChatStore.getState().messages.some(message => message.role === 'assistant' && !message.isSystem
          && !message.truncated && message.replyRequestId === job.followupRequestId && (message.aiId || 'companion') === job.aiId);
        if (landed) { finishChatUtilities(job.followupRequestId, 'completed', '', ''); return; }
      }
      useActivityStore.getState().updateLocal(job.activityId, { state: 'waiting', stage: '回复已生成，正在接回', step: 1, total: 2 });
    } else if (request.state === 'failed') finishChatUtilities(job.followupRequestId, 'failed', '', '');
    else if (['interrupted', 'cancelled'].includes(request.state)) finishChatUtilities(job.followupRequestId, 'interrupted', '', '');
    else useActivityStore.getState().updateLocal(job.activityId, { state: 'waiting', stage: '搜索已完成，等待角色回复', step: 1, total: 2 });
  } catch { /* Unknown transport state retains the original result and never dispatches another model request. */ }
}
function armSearchRecovery(): void {
  if (!searchRecoveryWired && typeof window !== 'undefined') {
    searchRecoveryWired = true;
    window.addEventListener('pgy:stop-role-activity', (rawEvent) => {
      const detail = (rawEvent as CustomEvent<{ id?: string; aiId?: string; kind?: string; confirmation?: Promise<boolean> }>).detail;
      if (detail?.kind !== 'web-search' || !detail.id) return;
      const job = [...readSearchJobs(), ...searchStopsPending.values()].find((row) => row.activityId === detail.id);
      if (job && job.aiId === detail.aiId) detail.confirmation = dropSearchJob(job.id);
    });
  }
  void loadDurableSearchJobs().then(() => {
    for (const job of readSearchJobs()) {
      if (job.settled) continue;
      setTimeout(() => {
        if (job.followupRequestId && !restoreSearchFollowupActivity(job)) return;
        if (job.followupRequestId) void reconcileSearchFollowup(job);
        else void useChatStore.getState().runSearchContinuation(job.aiId, job.query, job.id);
      }, 500);
    }
  }).catch(() => {}); // Unknown storage state never authorizes a new search or model request.
}

// quiet=整条回复只有暗号时给用户看的一句话（一二一批·治"TA说去玩结果返回空气泡"：暗号剥掉后不能剩空）
// ===== 逐条呼吸感（一三五批·用户0714点名"流式感/活人感"）=====
// 只标记"整条一次性落进来"的消息(pushAssistantMessage：漫游回程/唤醒/板块生成)——
// 正常流式回复本来就有节奏，不标记（否则结算时会把已经看过的内容重放一遍动画）。
// 一四二批·id→起始字符位：用户在流式层已经看到第几个字，落地打字机从这**继续**打，不重放已读部分。
const freshPushIds = new Map<string, number>();
export function markFreshPush(id: string, startChars = 0): void {
  freshPushIds.set(id, Math.max(0, Math.floor(startChars)));
  if (freshPushIds.size > 60) freshPushIds.clear(); // 只是显示效果，清了无所谓
}
// 一三八批·播完即焚（治用户0715"切回聊天页第一轮重播一遍动画"）：MessageBubble 首次挂载时消费标记，
// 同一条消息只在刚落地那次逐字打出，之后切页/重开都按普通历史瞬显。返回起始字符位；null=没标记。
export function consumeFreshPush(id: string): number | null {
  const v = freshPushIds.get(id);
  if (v === undefined) return null;
  freshPushIds.delete(id);
  return v;
}
// 打字机上报表（一三八批）：StreamingSection 的打字机每拍把"已显示到第几个字"写进来，
// 结算层据此判断"这条用户到底看着流完没有"——没看完/根本没流的才补逐泡淡入，看完的绝不重播。
export const revealedLens = new Map<string, number>();

// ===== 排队发送（一四一批·用户0715"发送键有时要等很久很久"）=====
// TA正在回话时你也能点发送：消息立刻上屏、进这个队列，该角色的通道一空就自动替你发出去。
// 只单聊（群聊本就随时能发）；顺序保证=同角色一次只放行一条，后面的等前一条回完。
type PrivateOutboxItem = { kind: 'solo'; aiId: string; msg: Message; images?: string[];
  chatSurface?: PrivateChatSurface; holdManualResend?: boolean; firstIssue?: Promise<boolean>; recoveryOnly?: true };
type PrivateFirstHandoffSession = ReturnType<typeof createPrivateFirstHandoffSession>;
type OutboxItem =
  | PrivateOutboxItem
  | { kind: 'room'; roomId: string; msg: Message; images?: string[]; fixedPendingUser?: boolean; chatSurface?: GroupChatSurface }
  | { kind: 'silent'; aiId: string; roomId?: string; text: string; chatSurface?: ChatSurface };
const outbox: OutboxItem[] = [];
function firstHandoffIdentity(msg: Message, aiId: string, chatSurface: PrivateChatSurface) {
  return { requestId: msg.id, aiId, chatSurface, timestamp: msg.timestamp };
}
function issuePrivateFirstHandoff(msg: Message, aiId: string, chatSurface: PrivateChatSurface): Promise<boolean> {
  return cacheUpdatePrivateFirstHandoff('issue', firstHandoffIdentity(msg, aiId, chatSurface)).catch(() => false);
}
function isFirstHandoffReadOnly(requestId: string): boolean {
  return outbox.some(it => it.kind === 'solo' && it.msg.id === requestId && it.recoveryOnly);
}
type UncertainPrivateProbe = { at: number; checks: number };
const uncertainPrivateReplyReadAt = new Map<string, UncertainPrivateProbe>();
const uncertainPrivateWalReadAt = new Map<string, UncertainPrivateProbe>();
const UNCERTAIN_PRIVATE_PROBE_AGE = 60 * 60_000;
const UNCERTAIN_PRIVATE_AUTOMATIC_CHECKS = 5;
function lookForUncertainPrivateReplies(foreground = false): void {
  const now = Date.now();
  const pending = readPendingAll();
  const slots = useChatStore.getState().streams;
  const choose = (reads: Map<string, UncertainPrivateProbe>, minimumMs: number,
    matches: (it: PrivateOutboxItem) => boolean) => {
    for (const [id, probe] of reads) if (now - probe.at >= UNCERTAIN_PRIVATE_PROBE_AGE) reads.delete(id);
    const targets = outbox.filter((it): it is PrivateOutboxItem => {
      if (it.kind !== 'solo' || !it.recoveryOnly || cancelledRequestSet.has(it.msg.id) || !matches(it)
        || (!foreground && now - it.msg.timestamp >= UNCERTAIN_PRIVATE_PROBE_AGE)) return false;
      const probe = reads.get(it.msg.id);
      if (!probe) return true;
      const delay = minimumMs * (foreground ? 1 : 2 ** Math.max(0, probe.checks - 1));
      return (foreground || probe.checks < UNCERTAIN_PRIVATE_AUTOMATIC_CHECKS) && now - probe.at >= delay;
    }).sort((a, b) => (reads.get(a.msg.id)?.at || 0) - (reads.get(b.msg.id)?.at || 0)).slice(0, 4);
    for (const it of targets) reads.set(it.msg.id, { at: now, checks: Math.min(UNCERTAIN_PRIVATE_AUTOMATIC_CHECKS,
      (reads.get(it.msg.id)?.checks || 0) + 1) });
    return targets;
  };
  // A previous tab can finish the exact WAL after our first read. Never grant a
  // second preparation; only offer those original bytes through normal custody.
  const laterOriginals = useAppStore.getState().replyAutoRecovery === false ? []
    : choose(uncertainPrivateWalReadAt, 15_000, it =>
      pending[it.aiId]?.requestId === it.msg.id && slots[it.aiId]?.requestId === it.msg.id);
  for (const it of laterOriginals) void preparedChatTransport.retry(it.msg.id).catch(() => {});
  const targets = choose(uncertainPrivateReplyReadAt, 5_000, it => pending[it.aiId]?.requestId !== it.msg.id
    && !deferredPrivateReplyClaims.has(it.msg.id));
  if (targets.length) void recoverClaimedPrivateReplies(targets.map(it => it.msg)).catch(() => {});
}
function retainUncertainPrivateOutbox(item: PrivateOutboxItem): void {
  if (!outbox.includes(item) || cancelledRequestSet.has(item.msg.id)) return;
  item.recoveryOnly = true;
  const requestId = item.msg.id;
  uncertainPrivateWalReadAt.set(requestId, { at: Date.now(), checks: 0 });
  const key = streamKey(item.aiId, null);
  const pending = readPendingAll()[key];
  if (pending?.requestId === requestId) {
    useChatStore.setState(s => {
      const slot = s.streams[key];
      return !slot || slot.requestId !== requestId || slot.content || slot.thinking ? {} : {
        streams: { ...s.streams, [key]: { ...slot, recovering: true, confirmOriginalOnly: true,
          statusText: '原消息已保留，正在核对；不会自动重发' } },
      };
    });
    void reconcilePendingRequestStates(true, '', true);
  } else lookForUncertainPrivateReplies();
}
// Do not leave a later click behind a paused 404 forever. Park only the exact
// old read-only slot; the old original and pointer remain eligible for inbox repair.
function parkUncertainPrivateSlot(aiId: string, nextRequestId: string): void {
  const slot = useChatStore.getState().streams[aiId];
  const pending = readPendingAll()[aiId];
  const id = slot?.requestId || pending?.requestId;
  if (!id || id === nextRequestId) return;
  if (slot?.content || slot?.thinking || slot?.rotationPending || slot?.compactDeferred || pending?.compactDeferred) return;
  if (slot && pending?.requestId && pending.requestId !== id) return;
  const parkableReadOnly = !!slot?.confirmOriginalOnly && isFirstHandoffReadOnly(id);
  const parkablePaused = !!slot?.recoveryPaused && !slot?.compactDeferred;
  const orphanReadOnlyPending = !slot && !!pending && !pending.compactDeferred && isFirstHandoffReadOnly(id);
  if (!parkableReadOnly && !parkablePaused && !orphanReadOnlyPending) return;
  if (pending?.requestId === id) clearPending(aiId);
  if (slot) {
    useChatStore.setState(s => {
      if (s.streams[aiId] !== slot) return {};
      const streams = { ...s.streams };
      delete streams[aiId];
      return { streams };
    });
  }
}
function privateChatSurfaceForAi(aiId: string): PrivateChatSurface {
  const role = useAppStore.getState().roles.find((candidate) => candidate.id === aiId);
  return isGameAssistantRole(role) ? 'private-game-assistant' : 'private-chat';
}
function groupChatSurfaceForRoom(roomId: string): GroupChatSurface {
  return useAppStore.getState().rooms.find((candidate) => candidate.id === roomId)?.gameAssistantEnabled
    ? 'group-game-assistant'
    : 'group-chat';
}
// 三四〇批·发送交接事务：出箱项在“记忆召回/上下文装配”期间仍留在持久 outbox，只有 sendMessage
// 真正走到 WebSocket 交接点并返回后才删除。这样用户点完立刻切后台/被iOS杀页，原始消息凭据也还在；
// 同一运行期用此集合防2秒flush节拍把正在装配的同一项再发一遍。
const outboxInFlight = new Set<OutboxItem>();
function cancelledPreparationBlocks(aiId: string): boolean {
  return [...outboxInFlight].some((item) => item.kind === 'solo' && item.aiId === aiId && cancelledRequestSet.has(item.msg.id));
}
// 大件附件上传状态：只显示服务器已确认的真实字节，先给结论与数字；不会永远停在“上传中”。
const UPLOAD_FALLBACK_REASON_TEXT = {
  unavailable: '分片通道不可用',
  rejected: '服务器暂存不了分片',
  'no-progress': '分片 3 分钟没有进展',
} as const;
function uploadProgressText(progress: UploadStatus): string {
  const mb = (bytes: number) => (bytes / (1024 * 1024)).toFixed(1);
  const numbers = `${mb(progress.sentBytes)}/${mb(progress.totalBytes)}MB`;
  if (progress.state === 'fallback') return `改为整包发送 · ${UPLOAD_FALLBACK_REASON_TEXT[progress.reason || 'unavailable']}`;
  if (progress.state === 'paused') return `图片上传暂停 ${numbers} · 稍后自动续传`;
  return `图片上传中 ${numbers} · 断网会自动续传`;
}
function uploadProgressDetail(progress: UploadStatus): string {
  return progress.state === 'fallback'
    ? '这一次把整条消息原样一次发出；仍是同一条消息，服务器按消息号只收一次，不会重复。'
    : '已传部分不会重传；送达后等角色回复。';
}
// 看图卡的传输阶段只按真实进度/真实接收更新；装好请求≠已送达。卡片已结束则不动。
function markVisionTransport(requestId: string, stage: string, detail: string): void {
  if (!requestId) return;
  const activity = useActivityStore.getState();
  for (const row of Object.values(activity.activities)) {
    if (row.kind !== 'vision' || !row.id.endsWith(`:${requestId}`) || !['running', 'waiting'].includes(row.state)
      || row.stage === stage) continue;
    activity.updateLocal(row.id, { stage, detail });
  }
}
/** 只在服务器接单回执上调用：取消、清理等非接单路径不得把卡片说成已送达。 */
function markVisionAccepted(requestId: string): void {
  markVisionTransport(requestId, '图片已随本轮请求发送', '服务器已收到原图，等待角色回复；这张卡只显示传输阶段，不代表角色已经看清画面。');
}
const preparedChatTransport = new PreparedChatTransport({
  retainUntilTerminal: true,
  uploadProgress: ({ id, advanced, ...progress }) => {
    const text = uploadProgressText(progress);
    markVisionTransport(id, text, uploadProgressDetail(progress));
    useChatStore.setState((s) => {
      const match = Object.entries(s.streams).find(([, stream]) => stream.requestId === id);
      if (!match) return {};
      const [key, stream] = match;
      if (stream.compactDeferred || stream.content || stream.thinking) return {};
      // 服务器确认的字节真的增长了才刷新活动时间：空槽看门狗不会把仍在上传的请求说成“正在核对原回复”；
      // 报出已有字节、暂停、改整包都只改文字。
      return { streams: { ...s.streams, [key]: { ...stream, statusText: text,
        ...(advanced ? { updatedAt: Date.now() } : {}) } } };
    });
  },
  fetch: (...args) => fetch(...args),
  read: (id) => cacheGet('cache', `pending-chat-payload:${id}`),
  write: (id, value) => cacheSet('cache', `pending-chat-payload:${id}`, value),
  remove: (id) => cacheDelete('cache', `pending-chat-payload:${id}`),
  canDeliver: (id, payload) => {
    if (!roleAuthorityReady) return false;
    if (cancelledRequestSet.has(id)) return false;
    const task = getManualWindowTaskSnapshot();
    if (task.phase === 'running' && task.roleId === payload.aiId) return false;
    const item = outbox.find((it): it is PrivateOutboxItem => it.kind === 'solo' && it.msg.id === id);
    if (item && (item.aiId !== payload.aiId || (item.chatSurface && payload.chatSurface && item.chatSurface !== payload.chatSurface))) return false;
    const pending = readPendingAll()[payload.aiId];
    if (pending?.requestId && pending.requestId !== id) return false;
    const slot = useChatStore.getState().streams[payload.aiId];
    if (slot?.rotationPending) return false;
    if (!payload.roomId && slot?.requestId && slot.requestId !== id) return false;
    // Resumed late originals stay bound to the same slot and the user's
    // recovery setting, including a setting change after the IDB read.
    if ((item?.recoveryOnly || !item && uncertainPrivateWalReadAt.has(id))
      && (!item || pending?.requestId !== id || slot?.requestId !== id
        || useAppStore.getState().replyAutoRecovery === false)) return false;
    if (Object.values(useChatStore.getState().streams).some(slot => slot.aiId === payload.aiId && slot.compactDeferred)
      || Object.values(readPendingAll()).some(pending => pending.aiId === payload.aiId && pending.compactDeferred)) return false;
    return true; // 冻结解除后仍交原件；退休key由服务器原窗权威闸明确拒绝，不改JSON里的key冒充新请求。
  },
  accepted: (ack, custody) => {
    const requestId = String(ack.clientRequestId || '');
    markVisionAccepted(requestId);
    acknowledgeOutboxRequest(requestId, custody === 'terminal-delete', ack.attemptNo);
    if (/^(failed|interrupted)$/.test(String(ack.requestState || '')) && custody !== 'terminal-delete') {
      const pending = Object.entries(readPendingAll()).find(([, item]) => item.requestId === requestId);
      if (pending) pausePreparedReceipt(pending[0], requestId);
      pendingStateProbeAt.delete(requestId);
      void reconcilePendingRequestStates(true);
      return;
    }
    if (!ack.custodyInspection && !/^(completed|failed|interrupted|cancelled)$/.test(String(ack.requestState || ''))) renewAcceptedPendingWindow(requestId);
    useChatStore.setState((s) => {
      const match = Object.entries(s.streams).find(([, stream]) => stream.requestId === requestId);
      if (!match) return {};
      const [key, stream] = match;
      markActivity(key);
      if (stream.compactDeferred || readPendingAll()[key]?.compactDeferred) return {};
      return { streams: { ...s.streams, [key]: { ...stream, recovering: false, recoveryPaused: false, statusText: '已送达，正在生成…' } } };
    });
    if (/^(deferred|completed|failed|interrupted|cancelled)$/.test(String(ack.requestState || ''))) {
      pendingStateProbeAt.delete(requestId);
      void reconcilePendingRequestStates(true);
    }
  },
});
if (typeof window !== 'undefined') {
  void import('../utils/settingsCloudBackup').then((m) => {
    m.setSettingsCloudBackupYieldProbe(() => preparedChatTransport.hasActiveFlight()
      || outboxInFlight.size > 0
      || Object.values(useChatStore.getState().streams).some((slot) =>
        !slot.recoveryPaused && !slot.compactDeferred && !slot.roomId
        && !slot.content && !slot.thinking && Date.now() - Number(slot.updatedAt || 0) < 90_000));
  }).catch(() => {});
}
// 服务器此刻才收到原件（如发出后立刻切后台、iOS 冻结到回前台才交件）：之前在手机上排队/装配的
// 时间不算自动核对十分钟。只续只读核对，since 身份不变；回前台本身不续期，404 也不会因此变成自动重发。
function renewAcceptedPendingWindow(requestId: string): void {
  const ackedPending = readPendingAll();
  const ackedEntry = Object.values(ackedPending).find(pending => pending.requestId === requestId && !pending.compactDeferred);
  if (!ackedEntry) return;
  ackedEntry.autoWindowFrom = Date.now();
  savePendingAll(ackedPending);
  schedulePendingPoll();
}
function acknowledgeOutboxRequest(requestId?: string, terminal = true, attemptNo?: unknown): Promise<void> | void {
  if (!requestId) return;
  const before = typeof readPendingAll === 'function'
    ? Object.values(readPendingAll()).find(p => p.requestId === requestId) : undefined;
  const restoring = terminal ? preparedChatTransport.restoreCompletionCustody?.(requestId, before
    ? { aiId: before.aiId, roomId: before.roomId, attempt: before.expectedAttempt || 1 } : undefined, attemptNo) : undefined;
  const finish = () => {
  const after = typeof readPendingAll === 'function'
    ? Object.values(readPendingAll()).find(p => p.requestId === requestId) : undefined;
  if (restoring && after && (after?.since !== before?.since || after?.expectedAttempt !== before?.expectedAttempt
    || after?.aiId !== before?.aiId || after?.roomId !== before?.roomId)) return;
  if (terminal && after?.expectedAttempt && (attemptNo === undefined ? 1 : attemptNo) !== after.expectedAttempt) {
    if (attemptNo === undefined) void preparedChatTransport.inspectCompletionCustody?.(requestId);
    return;
  }
  if (terminal && preparedChatTransport.isCurrentDeliveryAttempt?.(requestId, attemptNo) === false) {
    if (attemptNo === undefined) void preparedChatTransport.inspectCompletionCustody?.(requestId);
    return;
  }
  // Every completion path (including the actual inbox handler) shares this
  // fence. Showing an existing reply is not proof of a confirmed terminal ledger.
  if (terminal && preparedChatTransport.terminalCustodyPending?.(requestId)) return;
  if (preparedChatTransport.hasPending(requestId)
    || typeof preparedChatTransport.hasRetained === 'function' && preparedChatTransport.hasRetained(requestId)) {
    const item = outbox.find((it) => it.kind === 'solo' && it.msg.id === requestId);
    if (item?.kind === 'solo' && useChatStore.getState().streams[item.aiId]?.requestId === requestId) clearRetrievalUndos(item.aiId, requestId);
  }
  if (!terminal) {
    const item = outbox.find(it => it.kind === 'solo' && it.msg.id === requestId);
    if (item?.kind === 'solo' && item.recoveryOnly) {
      useChatStore.setState(s => {
        const slot = s.streams[item.aiId];
        return slot?.requestId === requestId && slot.confirmOriginalOnly
          ? { streams: { ...s.streams, [item.aiId]: { ...slot, confirmOriginalOnly: undefined, recoveryPaused: false } } } : {};
      });
    }
    void preparedChatTransport.acceptDelivery(requestId, 'accepted', attemptNo);
    return;
  }
  preparedChatTransport.acknowledge(requestId);
  const unresolvedCount = unresolvedRefs.length;
  unresolvedRefs = unresolvedRefs.filter((ref) => ref?.kind === 'silent' || ref?.msgId !== requestId);
  const at = outbox.findIndex((it) => it.kind !== 'silent' && it.msg.id === requestId);
  if (at >= 0) {
    const [done] = outbox.splice(at, 1);
    if (done) outboxInFlight.delete(done);
  }
  if (at >= 0 || unresolvedRefs.length !== unresolvedCount) persistOutbox();
  else {
    // 终态可能早于首次消息水合：只删磁盘里的精确指针，不能用尚空的内存覆盖其他排队件。
    try {
      const refs = JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]');
      if (Array.isArray(refs)) {
        const remaining = refs.filter((ref) => ref?.kind === 'silent' || ref?.msgId !== requestId);
        if (remaining.length !== refs.length) localStorage.setItem(OUTBOX_KEY, JSON.stringify(remaining));
      }
    } catch { /* 存储不可用不冒充持久确认；已加载的原件已按精确ID撤销。 */ }
  }
  };
  return restoring ? restoring.then(current => { if (current) finish(); }) : finish();
}
// ── 二五三批·outbox落盘（发送链路探子🔴#1）：以前队列纯内存——断线排队后刷新/iOS杀后台，
// 用户气泡还在(IDB缓存)但重放凭据没了=消息永久孤儿"我明明发了它装死"。
// 落盘只存轻指针(消息id/角色/房间；silent存原文)，图片等大件跟着消息缓存走，不占localStorage。
const OUTBOX_KEY = 'xy_outbox_v1';
const gptAutoRetryCounts = new Map<string, number>();
// 二五四批·自审HIGH修：还没解析成功的轻指针必须跟着一起落盘——快速阶段只装了350条消息时找不到
// 老消息很正常，抹掉指针=把"刷新丢排队消息"重新引进来。unresolvedRefs 等全量阶段再试一次。
let unresolvedRefs: any[] = [];
const restoredMsgIds = new Set<string>(); // 二五四批：restoreOutbox可能被调两次(快速/全量阶段)，按msgId幂等防双入队
let restoredSilentOnce = false;
function persistOutbox(): void {
  try {
    const light = outbox.map((it) => it.kind === 'silent'
      ? { kind: 'silent', aiId: it.aiId, roomId: it.roomId, text: it.text, ...(it.chatSurface ? { chatSurface: it.chatSurface } : {}) }
      : { kind: it.kind, aiId: (it as any).aiId, roomId: (it as any).roomId, msgId: it.msg.id, ...(Object.hasOwn(it.msg, 'gardenStopIntents') ? gardenStopOutboxFields(it.msg) : {}), ...(Object.hasOwn(it.msg, 'xhsStopIntents') ? xhsStopOutboxFields(it.msg) : {}), ...(
        (it.kind === 'solo' || it.kind === 'room') && it.chatSurface ? { chatSurface: it.chatSurface } : {}
      ), ...(
        it.kind === 'solo' && it.holdManualResend ? { holdManualResend: true } : {}
      ), ...(
        it.kind === 'room' && it.fixedPendingUser ? { fixedPendingUser: true } : {}
      ) });
    localStorage.setItem(OUTBOX_KEY, JSON.stringify([...light, ...unresolvedRefs].slice(-20)));
  } catch { /* 存不下拉倒——内存队列还在，只是这次不落盘 */ }
}

function claimOneGptAutoRetry(requestId: string, message: unknown): boolean {
  if (useAppStore.getState().gptTransientAutoRetry === false) return false;
  if (!requestId || !shouldAutoRetryGptFailure(message, gptAutoRetryCounts.get(requestId) || 0)) return false;
  gptAutoRetryCounts.set(requestId, 1);
  if (gptAutoRetryCounts.size > 100) {
    const oldest = gptAutoRetryCounts.keys().next().value;
    if (oldest) gptAutoRetryCounts.delete(oldest);
  }
  return true;
}

function queueOneGptAutoRetry(requestId: string, aiId: string, roomId: string | null, message: unknown, chatSurface?: unknown): boolean {
  if (!requestId || roomId) return false;
  const userMsg = useChatStore.getState().messages.find((m) => m.id === requestId
    && m.role === 'user' && !m.roomId && (m.aiId || 'companion') === aiId);
  if (!userMsg) return false;
  if (useChatStore.getState().messages.some((m) => m.role === 'assistant' && m.replyRequestId === requestId)) return false;
  if (!claimOneGptAutoRetry(requestId, message)) return false;
  chatRetryIntents.authorize(requestId);
  if (outbox.some((it) => it.kind === 'solo' && it.msg.id === requestId)) return true;
  outbox.push({
    kind: 'solo', aiId, msg: userMsg, images: userMsg.images,
    chatSurface: chatSurface === 'private-game-assistant' || chatSurface === 'private-chat'
      ? chatSurface
      : privateChatSurfaceForAi(aiId),
  });
  persistOutbox();
  setTimeout(flushOutbox, 350);
  return true;
}

function claimOneFixedGroupGptRetry(requestId: string, roomId: string | null, message: unknown): boolean {
  // 固定群聊本来就把整段计划留在持久 outbox；这里只把当前格判为“尚未完成”，外层会用
  // 同一 userMsg + fixed-格 requestId 重放。随机群聊没有逐格持久计划，不能在这里擅自重排。
  const retry = !!roomId && /:fixed-\d+:/.test(requestId) && claimOneGptAutoRetry(requestId, message);
  if (retry) chatRetryIntents.authorize(requestId);
  return retry;
}

type CloudGroupPlanView = {
  id: string; roomId: string; status: 'queued' | 'running' | 'paused' | 'completed' | 'cancelled';
  replyCursor: number; cursor: number; total: number;
  current?: { aiId: string; roleName: string; requestId: string; sequenceIndex: number; status: string; chatSurface?: GroupChatSurface;
    rotationIdentity?: RotationDisplayIdentity } | null;
  checkpoint?: { turn: number; aiId: string; token: string; requestedAt: number } | null;
  compactDeferred?: RoleCompactDeferredEvidence & { turn: number; aiId: string; requestId: string; conversationKey: string } | null;
  compactCancellation?: { version: 1; planId: string; roomId: string; turn: number; aiId: string; requestId: string;
    conversationKey: string; confirmedAt?: number; requests: Array<{ requestId: string; aiId: string; conversationKey: string }> } | null;
  failures?: Array<{ aiId: string; roleName: string; requestId: string; error?: string }>;
  completions?: any[];
};

function explicitGardenStopText(text: string): boolean {
  const s = normProto(String(text || '')).replace(/\s+/g, '');
  if (!/(?:花园|Garden)/i.test(s) || /(?:别停|不要停|继续玩|接着玩)/.test(s)) return false;
  return /(?:别玩了|不要玩了|停下来|回来|回家|结束|先停|叫停|不许玩)/.test(s);
}

async function stopGardenFromUser(aiId: string, message: Message, fresh = false): Promise<void> {
  await resolveGardenStopIntentAtClick(message, aiId, fresh, () => useActivityStore.getState().activities, peekKeyHeader());
  if (fresh) { cacheSet('messages', message.id, message); persistOutbox(); }
  const intent = gardenStopIntentFor(message, aiId);
  const activityId = `garden-stop:${aiId}:${intent.id}`;
  const activity = useActivityStore.getState();
  activity.beginLocal({ id: activityId, aiId, kind: 'garden-stop', title: '停止花园',
    stage: '确认原行程停止', anchorMessageId: message.id });
  try {
    if (intent.startedAt === null) {
      activity.finishLocal(activityId, 'failed', '未能确认这条停止请求原本指向的花园行程，未执行停止；请刷新活动卡并重新停止。', '停止未确认');
      return;
    }
    const response = await fetch('/api/worlds/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...peekKeyHeader() },
      body: JSON.stringify({ aiId, world: 'garden', gardenStopIntent: intent }),
      keepalive: true,
      signal: AbortSignal.timeout(5000),
    });
    const result = await response.json();
    const ok = response.ok && result.ok === true;
    activity.finishLocal(activityId, ok ? 'completed' : 'failed',
      result.message || result.error || (ok ? '指定的花园行程已停止。' : '停止未确认，请重试同一请求。'), ok ? '停止已确认' : '停止未确认');
  } catch {
    activity.finishLocal(activityId, 'failed', '停止请求尚未确认；聊天保险路会沿用原行程代际，不会停止后来开启的行程。', '停止未确认');
    // Normal chat still sends; its insurance path carries this exact intent.
  }
}
const cloudGroupCheckpointInFlight = new Set<string>();
const activeCloudGroupPlanByRoom = new Map<string, string>();
const cloudGroupTerminalStatuses = new Map<string, 'completed' | 'cancelled'>();

function applyCloudGroupPlanView(plan: CloudGroupPlanView): void {
  if (!plan?.id || !plan.roomId) return;
  if (cloudGroupTerminalStatuses.has(plan.id) && plan.status !== 'completed' && plan.status !== 'cancelled') return;
  const active = plan.status === 'queued' || plan.status === 'running' || plan.status === 'paused';
  if (plan.status === 'completed' || plan.status === 'cancelled') {
    cloudGroupTerminalStatuses.set(plan.id, plan.status);
    if (cloudGroupTerminalStatuses.size > 120) cloudGroupTerminalStatuses.delete(cloudGroupTerminalStatuses.keys().next().value!);
  }
  if (active) activeCloudGroupPlanByRoom.set(plan.roomId, plan.id);
  else if (activeCloudGroupPlanByRoom.get(plan.roomId) === plan.id) {
    activeCloudGroupPlanByRoom.delete(plan.roomId);
    setTimeout(flushOutbox, 50);
  }
  const roomOwner = activeCloudGroupPlanByRoom.get(plan.roomId);
  if (!roomOwner || roomOwner === plan.id) useAppStore.getState().updateRoom(plan.roomId, { replyCursor: Math.max(0, Number(plan.replyCursor) || 0) });
  const current = plan.current;
  const cancellation = plan.compactCancellation;
  if (plan.status === 'cancelled' && cancellation?.version === 1 && cancellation.planId === plan.id
    && cancellation.roomId === plan.roomId && cancellation.confirmedAt) {
    const pending = readPendingAll();
    for (const request of cancellation.requests) {
      const key = streamKey(request.aiId, plan.roomId);
      const slot = useChatStore.getState().streams[key];
      if (slot?.requestId !== request.requestId && pending[key]?.requestId !== request.requestId) continue;
      if (slot?.requestId && slot.requestId !== request.requestId) continue;
      if (pending[key]?.requestId && pending[key].requestId !== request.requestId) continue;
      acknowledgeOutboxRequest(request.requestId);
      clearPending(key);
      useChatStore.setState(state => {
        if (state.streams[key]?.requestId !== request.requestId) return {};
        const streams = { ...state.streams }; delete streams[key]; return { streams };
      });
      resolveGroupTurn(key);
    }
  }
  if ((plan.status === 'queued' || plan.status === 'running' || plan.status === 'paused') && current?.aiId && current.requestId
    && !cancelledRequestSet.has(current.requestId)) {
    const key = streamKey(current.aiId, plan.roomId);
    const currentSurface: GroupChatSurface = current.chatSurface === 'group-game-assistant'
      || current.chatSurface === 'group-chat'
      ? current.chatSurface
      : groupChatSurfaceForRoom(plan.roomId);
    writePending(current.aiId, plan.roomId, current.requestId, currentSurface);
    useChatStore.setState((state) => {
      const prior = state.streams[key];
      if (prior?.requestId === current.requestId) {
        const gameAssistantMode = currentSurface === 'group-game-assistant';
        if (prior.gameAssistantMode === gameAssistantMode) return state;
        return { streams: { ...state.streams, [key]: { ...prior, gameAssistantMode } } };
      }
      return {
        streams: {
          ...state.streams,
          [key]: {
            content: '', thinking: '', messageId: null, aiId: current.aiId, roomId: plan.roomId,
            requestId: current.requestId, updatedAt: Date.now(), recovering: plan.status !== 'running',
            statusText: plan.status === 'paused' ? '正在保护旧窗口记忆…' : '已交给云端，等待这一位回复…',
            gameAssistantMode: currentSurface === 'group-game-assistant',
          },
        },
      };
    });
  }
  const deferred = plan.compactDeferred;
  if (plan.status === 'paused' && current && deferred?.version === 1 && deferred.turn === plan.cursor
    && deferred.aiId === current.aiId && deferred.requestId === current.requestId
    && deferred.conversationKey === conversationKeyFor(current.aiId, null)
    && deferred.maintenanceCharge === 'possible' && deferred.wake === 'root-state-change'
    && typeof deferred.ordinaryDispatchStarted === 'boolean') {
    holdCompactDeferredRequest(streamKey(current.aiId, plan.roomId), current.requestId,
      `${deferred.ordinaryDispatchStarted ? 'PGY_ROLE_CONTEXT_DISPATCH_UNCERTAIN' : 'PGY_ROLE_COMPACT_DEFERRED'}:${deferred.reason}`, 'claude');
  }
  for (const failure of plan.failures || []) {
    if (!failure?.requestId) continue;
    const id = `cloud-group-fail-${failure.requestId}`;
    if (useChatStore.getState().messages.some((message) => message.id === id)) continue;
    const message: Message = {
      id, role: 'assistant', isSystem: true,
      content: `⚠️ ${failure.roleName || '这一位'}这一格没有接上，云端已按原顺序继续下一位。`,
      timestamp: Date.now(), aiId: failure.aiId || 'companion', roomId: plan.roomId,
    };
    useChatStore.setState((state) => ({ messages: [...state.messages, message] }));
    cacheSet('messages', id, message);
  }
}

async function resumeCloudGroupCheckpoint(plan: CloudGroupPlanView): Promise<void> {
  const checkpoint = plan?.checkpoint;
  if (!checkpoint?.token || !checkpoint.aiId || cloudGroupCheckpointInFlight.has(plan.id)) return;
  cloudGroupCheckpointInFlight.add(plan.id);
  let saved = false;
  let displayPlan: Awaited<ReturnType<typeof automaticRotationDisplay.begin>> = null;
  try {
    const role = useAppStore.getState().roles.find((item) => item.id === checkpoint.aiId);
    const conn = role ? resolveRoleConn(role) : null;
    const offered = plan.current?.rotationIdentity;
    const identity: RotationDisplayIdentity | null = role && conn && offered
      && offered.roleId === role.id && offered.requestId === plan.current?.requestId
      && offered.conversationKey === conversationKeyFor(role.id, null)
      && offered.channel === (isClaudeOfficialBridgeConn(conn) ? 'claude' : 'gpt')
      && offered.profile === activeClaudeRotationProfileName(role) && offered.model === conn.model
      && isStatefulSubscriptionBridgeConn(conn)
      ? { ...offered, transportScope: rotationDisplayTransportScope(conn.baseUrl, offered.channel, conn.model) } : null;
    if (offered && !identity) return;
    const current = () => activeCloudGroupPlanByRoom.get(plan.roomId) === plan.id
      && !!plan.current?.requestId && !cancelledRequestSet.has(plan.current.requestId)
      && (!identity || rotationDisplayCurrent(identity, plan.roomId));
    if (!current()) return;
    if (identity) {
      const ids = automaticRotationMessageIds(useChatStore.getState().messages, identity.roleId, identity.requestId,
        [...Object.values(useChatStore.getState().streams).flatMap(slot => [slot.requestId || '', slot.messageId || '']),
          ...outbox.flatMap(item => 'msg' in item ? [item.msg.id] : [])]);
      displayPlan = await automaticRotationDisplay.begin(identity, ids, current);
      if (!current()) return;
    }
    if (role && conn) saved = await distillRoleMemory(role, conn, useChatStore.getState().messages, true, plan.roomId, true);
    if (!current()) return;
    if (displayPlan) {
      if (saved) await automaticRotationDisplay.confirm(displayPlan, current);
      else { await automaticRotationDisplay.discard(displayPlan); displayPlan = null; }
      if (!current()) return;
    }
    const response = await fetch(`/api/chat/group-plan/${encodeURIComponent(plan.id)}/checkpoint`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: checkpoint.token, saved }),
    });
    if (!response.ok) throw new Error(`checkpoint ${response.status}`);
    const data = await response.json();
    if (current() && data?.plan) applyCloudGroupPlanView(data.plan);
  } catch { /* 服务端保持paused，重连后用同一token再试，不丢计划也不重问模型 */ }
  finally {
    // A successful original request keeps the confirmed plan for its final
    // receipt; cancelled/replaced plans cannot authorize a later cleanup.
    const activePlan = activeCloudGroupPlanByRoom.get(plan.roomId);
    if (displayPlan && ((!!activePlan && activePlan !== plan.id)
      || cloudGroupTerminalStatuses.get(plan.id) === 'cancelled'
      || cancelledRequestSet.has(plan.current?.requestId || ''))) void automaticRotationDisplay.discard(displayPlan);
    cloudGroupCheckpointInFlight.delete(plan.id);
  }
}

const CANCELLED_REQUEST_KEY = 'cancelled-reply-request-ids-v1';
const cancelledRequestList: string[] = (() => {
  try { const v = JSON.parse(localStorage.getItem(CANCELLED_REQUEST_KEY) || '[]'); return Array.isArray(v) ? v.slice(-120) : []; } catch { return []; }
})();
const cancelledRequestSet = new Set<string>(cancelledRequestList);
function markRequestCancelled(requestId?: string | null): void {
  const id = String(requestId || '').trim();
  invalidateDynamicRetrievals(id);
  if (!id || cancelledRequestSet.has(id)) return;
  const preparing = [...outboxInFlight].find((item) => item.kind === 'solo' && item.msg.id === id);
  preparedChatTransport.cancel(id);
  acknowledgeOutboxRequest(id);
  if (preparing) outboxInFlight.add(preparing); // 仅保留运行期准备锁，等旧轮撤销完才放新轮；持久箱已删除。
  unresolvedRefs = unresolvedRefs.filter((ref) => ref.msgId !== id);
  persistOutbox();
  void fetch(`/api/chat/request/${encodeURIComponent(id)}/cancel`, { method: 'POST', keepalive: true }).catch(() => {});
  cancelledRequestSet.add(id);
  // Diary originals may live far longer than the 120-entry chat UI ledger.
  void revokeDiaryReply(id).catch(() => { /* Runtime revocation stays closed; no original is removed. */ });
  cancelledRequestList.push(id);
  while (cancelledRequestList.length > 120) {
    const old = cancelledRequestList.shift();
    if (old) cancelledRequestSet.delete(old);
  }
  try { localStorage.setItem(CANCELLED_REQUEST_KEY, JSON.stringify(cancelledRequestList)); } catch { /* 运行期Set仍能拦迟到包 */ }
}

function queueOneManualVisibleRetry(requestId: string, pending: PendingEntry, originalRecovery = false,
  beforeQueue?: () => boolean): boolean {
  // 手动重试也必须复用原 user message + 原 requestId。只允许明确失败/中断/未交接后由调用方进入，
  // running/completed 永远不会走到这里，因此连点也不会制造第二次模型调用。
  if (!requestId || pending.roomId) return false;
  const userMsg = useChatStore.getState().messages.find((m) => m.id === requestId
    && m.role === 'user' && !m.roomId && (m.aiId || 'companion') === pending.aiId);
  if (!userMsg) return false;
  if (useChatStore.getState().messages.some((m) => m.role === 'assistant'
    && !isChatStateNotice(m) && m.replyRequestId === requestId)) return false;
  if (beforeQueue && beforeQueue() !== true) return false;
  chatRetryIntents.authorize(requestId);
  if (!outbox.some((it) => it.kind === 'solo' && it.msg.id === requestId)) {
    const item: OutboxItem = {
      kind: 'solo', aiId: pending.aiId, msg: userMsg, images: userMsg.images,
      chatSurface: pending.chatSurface === 'private-game-assistant' || pending.chatSurface === 'private-chat'
        ? pending.chatSurface
        : privateChatSurfaceForAi(pending.aiId),
      ...(pending.holdManualResend ? { holdManualResend: true } : {}),
    };
    if (originalRecovery) outbox.unshift(item); else outbox.push(item);
    persistOutbox();
  }
  wsClient.ensureConnected();
  setTimeout(flushOutbox, 120);
  return true;
}

const originalRecoveryInFlight = new Set<string>();
export async function recoverOriginalDeferredRequest(key: string, automatic = false,
  approvedPredecessor?: { sourceAttempt: number; reason: string }): Promise<boolean> {
  const pending = readPendingAll()[key];
  // A prior approved next attempt may have been falsely accepted by an old
  // unversioned ACK. This route still requires a new independent server read
  // and approval below; local accepted bytes never authorize their own replay.
  const predecessor = automatic && !pending?.compactDeferred && approvedPredecessor
    && Number.isSafeInteger(approvedPredecessor.sourceAttempt) && approvedPredecessor.sourceAttempt > 0
    && pending?.expectedAttempt === approvedPredecessor.sourceAttempt + 1 ? approvedPredecessor : undefined;
  const held = pending?.compactDeferred || (predecessor
    ? parseRoleCompactDeferred(`PGY_ROLE_COMPACT_DEFERRED:${predecessor.reason}`, 'claude') : undefined);
  const requestId = pending?.requestId;
  if (!requestId || !held || pending.roomId || roleCompactRecoveryAction(held.reason, held.ordinaryDispatchStarted, automatic) === 'inspect-original'
    || held.ordinaryDispatchStarted !== false || originalRecoveryInFlight.has(requestId)
    || cancelledRequestSet.has(requestId) || automatic && useAppStore.getState().replyAutoRecovery === false) return false;
  type RecoveryPhase = 'read' | 'current' | 'identity' | 'approval' | 'payload' | 'retry-intent';
  let phase: RecoveryPhase = 'read';
  const fail = (at: RecoveryPhase): false => {
    try {
      if (typeof reportChatRequestDiagnostic === 'function') reportChatRequestDiagnostic({
        requestId, channel: 'claude', stage: 'recovery-failed', reason: `original-${at}`, via: 'request-state',
      });
    } catch { /* Observation cannot change the original recovery decision. */ }
    return false;
  };
  const original = useChatStore.getState().messages.find(m => m.id === requestId && m.role === 'user'
    && !m.roomId && (m.aiId || 'companion') === pending.aiId);
  if (!original || useChatStore.getState().messages.some(m => m.role === 'assistant'
    && !isChatStateNotice(m) && m.replyRequestId === requestId)) return fail('identity');
  const conversationKey = conversationKeyFor(pending.aiId);
  // IDB/cache rehydration may replace a message object without changing its
  // complete intent. Freeze its serialized value before awaiting: identical
  // rehydration stays eligible, while even an in-place edit invalidates it.
  const originalSnapshot = JSON.stringify(original);
  const current = () => readPendingAll()[key]?.requestId === requestId
    && (predecessor
      ? !readPendingAll()[key]?.compactDeferred && readPendingAll()[key]?.expectedAttempt === pending.expectedAttempt
        && readPendingAll()[key]?.since === pending.since
      : readPendingAll()[key]?.compactDeferred?.ordinaryDispatchStarted === false)
    && !cancelledRequestSet.has(requestId)
    && conversationKeyFor(pending.aiId) === conversationKey
    && (!automatic || useAppStore.getState().replyAutoRecovery !== false)
    && useChatStore.getState().streams[key]?.requestId === requestId
    && useChatStore.getState().messages.some(m => m.id === requestId && JSON.stringify(m) === originalSnapshot);
  originalRecoveryInFlight.add(requestId);
  try {
    const stateResponse = await fetch(`/api/chat/request/${encodeURIComponent(requestId)}`, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!stateResponse.ok) return fail('read');
    if (!current()) return fail('current');
    const { request: row, automaticResumeReady } = await stateResponse.json();
    phase = 'identity';
    if (!current()) return fail('current');
    if (row?.id !== requestId || row.aiId !== pending.aiId || row.roomId != null
      || row.conversationKey !== conversationKey || row.state !== 'deferred' || row.channel !== 'claude'
      || row.oneShot !== true && !(automatic && (row.oneShot === false || row.oneShot === undefined))
      || automatic && row.oneShot !== true && row.parentId
      || row.trigger !== 'user' || row.origin !== 'private-chat' || row.purpose !== 'chat'
      || row.cid || row.recoverySealed || row.preflightAttempts !== row.attempts
      || row.originalRecovery && (row.originalRecovery.consumedAttempt || row.originalRecovery.sourceAttempt !== row.attempts
        || !/^[A-Za-z0-9-]{1,80}$/.test(row.originalRecovery.operationId || '')
        || !/^[a-f0-9]{64}$/.test(row.originalRecovery.sessionFingerprint || '')
        || !Number.isSafeInteger(row.originalRecovery.expiresAt))
      || !Number.isSafeInteger(row.attempts) || row.attempts < 1
      || row.compactDeferred?.reason !== held.reason || row.compactDeferred?.ordinaryDispatchStarted !== false
      || predecessor && (row.attempts !== predecessor.sourceAttempt
        || row.originalRecovery?.sourceAttempt !== predecessor.sourceAttempt || row.originalRecovery.consumedAttempt)) return fail('identity');
    if ((automatic || roleCompactRecoveryAction(held.reason, false) === 'wait-owner') && !matchesAutomaticOriginalReadiness(row, automaticResumeReady,
      { requestId, aiId: pending.aiId, conversationKey })) return fail('read');
    phase = 'approval';
    const response = await fetch(`/api/chat/request/${encodeURIComponent(requestId)}/original-recovery`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ confirm: true, aiId: pending.aiId, conversationKey, attempt: row.attempts,
        ...(automatic ? { automatic: true } : {}) }),
    });
    if (!response.ok) return fail('approval');
    if (!current()) return fail('current');
    const approval = await response.json();
    if (!current()) return fail('current');
    if (approval?.ok !== true || approval.requestId !== requestId || approval.aiId !== pending.aiId
      || approval.conversationKey !== conversationKey || approval.sourceAttempt !== row.attempts
      || approval.request?.originalRecovery?.operationId !== approval.operationId
      || approval.request?.attempts !== row.attempts || approval.request?.state !== 'deferred') return fail('approval');
    phase = 'payload';
    if (!await preparedChatTransport.prepareOriginalRecovery(requestId, pending.aiId, conversationKey, row.attempts)) return fail('payload');
    if (!current()) return fail('current');
    phase = 'retry-intent';
    const consumedPredecessor = row.originalRecoveryPreflight?.approval;
    if (!chatRetryIntents.authorizeOriginalRecovery(requestId, row.attempts,
      consumedPredecessor?.aiId === pending.aiId && consumedPredecessor.conversationKey === conversationKey
        ? consumedPredecessor : undefined)) return fail('retry-intent');
    // Queue eligibility is decided before releasing the hold. The synchronous
    // commit must then persist/read back before any outbox entry is admitted.
    const queued = queueOneManualVisibleRetry(requestId, pending, true, () => {
      if (!current()) return false;
      const all = readPendingAll();
      const { compactDeferred: _held, recoveryOnly: _recovery, autoWindowFrom: _ackWindow, ...resumable } = pending;
      all[key] = { ...resumable, since: Date.now(), expectedAttempt: row.attempts + 1 };
      savePendingAll(all);
      const saved = readPendingAll()[key];
      return !!saved && Object.keys({ ...saved, ...all[key] }).every(field =>
        saved[field as keyof PendingEntry] === all[key][field as keyof PendingEntry]);
    });
    if (queued) useChatStore.setState(state => state.streams[key]?.requestId !== requestId ? {} : ({
      streams: { ...state.streams, [key]: { ...state.streams[key], compactDeferred: undefined,
        recoveryPaused: false, recovering: true, updatedAt: Date.now(), statusText: '正在发送原消息…' } } }));
    return queued || fail('retry-intent');
  } catch { return fail(phase); }
  finally { originalRecoveryInFlight.delete(requestId); }
}
// 〇九一一批续·发送即持久（2026-09-11）：卡死看门狗的小注（stuck-note-*）与系统错误行不是“回答”。
// restoreOutbox 的 answered 判断以前把它们当成“已回复”证据，把尚未送达的持久发件箱指针丢掉——
// 用户重开页面就只剩“这条等得有点久”小注、回复永远不会再发（“发送后离开，回来没有回复”的孤儿路径）。
function isChatStateNotice(message: Message): boolean {
  if (message.isSystem) return true;
  if (/^stuck-note-/.test(message.id)) return true;
  // 看门狗落地的半截正文带 truncated=true，只是可升级的恢复占位，
  // 不能在冷启动时被当成已回答，从而跳过精确 requestId 完成箱找回。
  if (message.truncated) return true;
  return false;
}

export function restoreOutbox(final?: boolean): void {
  // loadCache 把消息装回来之后调用（快速阶段一次、全量阶段一次final）：按轻指针从缓存消息里重建队列；
  // 已有回复的(离开期间其实发成了)不再重发；找不到消息的指针留到全量阶段再试，final 时才认定指针已死。
  try {
    let refs: any[];
    if (unresolvedRefs.length || restoredMsgIds.size || restoredSilentOnce) refs = unresolvedRefs; // 二次调用只补未解析的
    else {
      const raw = JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]');
      refs = Array.isArray(raw) ? raw : [];
    }
    if (!refs.length) return;
    const msgs = useChatStore.getState().messages;
    const stillUnresolved: any[] = [];
    for (const r of refs) {
      if (!r || outbox.length >= 20) break;
      if (r.kind === 'silent' && r.text) {
        if (!restoredSilentOnce) {
          const roomId = r.roomId || undefined;
          const chatSurface: ChatSurface = roomId
            ? (r.chatSurface === 'group-game-assistant' || r.chatSurface === 'group-chat' ? r.chatSurface : groupChatSurfaceForRoom(roomId))
            : (r.chatSurface === 'private-game-assistant' || r.chatSurface === 'private-chat' ? r.chatSurface : privateChatSurfaceForAi(r.aiId));
          outbox.push({ kind: 'silent', aiId: r.aiId, roomId, text: String(r.text), chatSurface });
        }
        continue;
      }
      if ((r.kind !== 'solo' && r.kind !== 'room') || !r.msgId || restoredMsgIds.has(r.msgId)) continue;
      const m = msgs.find((x) => x.id === r.msgId);
      if (!m) { stillUnresolved.push(r); continue; } // 快照可能不全：留档，别抹
      if (r.gardenStopIntents) restoreGardenStopOutbox(m, r);
      if (Object.hasOwn(r, 'xhsStopIntents')) restoreXhsStopOutbox(m, r);
      restoredMsgIds.add(r.msgId);
      // 固定群聊不能只凭“房间里已有任意一条后续回复”就认定整轮完成：ABCACB 若只落了 C、A，
      // 游标仍指向最后一个 C；旧判断会把发件箱整项删掉，于是界面错误停在 B。只有游标已经回到“我”
      // 才能按整轮完成丢档；指向角色时保留原 requestId 续跑，服务器幂等认领，不重复烧模型调用。
      const fixedRoom = r.kind === 'room' && r.roomId
        ? useAppStore.getState().rooms.find((room) => room.id === r.roomId)
        : undefined;
      const fixedSequence = fixedRoom && roomReplyMode(fixedRoom.replyMode) === 'fixed'
        ? normalizeGroupReplySequence(fixedRoom.memberIds, fixedRoom.replySequence, fixedRoom.multiRoundReplies === true)
        : [];
      const fixedPlanStillOwesRole = !!fixedRoom && fixedSequence.length > 0
        && (r.fixedPendingUser === true || fixedGroupReplyCursorNeedsRole(fixedSequence, fixedRoom.replyCursor));
      const original = r.kind === 'solo' ? { ...m, aiId: r.aiId } : m;
      const answered = r.kind === 'solo'
        ? msgs.some(x => privateReplyAnswersUser(x, original, '', false))
        : msgs.some((x) => x.role === 'assistant' && x.timestamp > m.timestamp
          && !isChatStateNotice(x) // 小注/系统行不是回答（〇九一一批续）
          && (x.roomId || null) === (m.roomId || null)
          && (m.roomId ? true : (x.aiId || 'companion') === (r.aiId || 'companion')));
      if (answered && !fixedPlanStillOwesRole) continue;
      if (r.kind === 'solo') outbox.push({
        kind: 'solo', aiId: r.aiId, msg: m, images: m.images,
        chatSurface: r.chatSurface === 'private-game-assistant' || r.chatSurface === 'private-chat'
          ? r.chatSurface
          : privateChatSurfaceForAi(r.aiId),
        ...(r.holdManualResend === true ? { holdManualResend: true } : {}),
      });
      else if (r.roomId) {
        const chatSurface: GroupChatSurface = r.chatSurface === 'group-game-assistant' || r.chatSurface === 'group-chat'
          ? r.chatSurface
          : groupChatSurfaceForRoom(r.roomId);
        outbox.push({ kind: 'room', roomId: r.roomId, msg: m, images: m.images, chatSurface, ...(r.fixedPendingUser === true ? { fixedPendingUser: true } : {}) });
      }
    }
    restoredSilentOnce = true;
    unresolvedRefs = final ? [] : stillUnresolved; // 全量阶段还找不到=消息真没了，指针可以放手
    persistOutbox();
    if (outbox.length) setTimeout(flushOutbox, 1500);
  } catch { /* 坏档就当没有 */ }
}
// 二五三批·外露给发送入口(探子🟠#4)：队列非空时新消息也走排队，保住先来后到——
// 以前重连后300ms冲队窗口里直发的新消息会插到老消息前面(顺序倒挂)。
// 二五四批·自审：按会话过滤——别的角色卡了一件不该逼当前空闲角色的消息也排队(全局串延迟)。
export function hasQueuedOutbox(aiId?: string, roomId?: string | null): boolean {
  if (!aiId && !roomId) return outbox.some(it => it.kind !== 'solo' || !it.recoveryOnly);
  return outbox.some((it) => {
    if (it.kind === 'solo' && it.recoveryOnly) return false;
    const itRoom = (it as any).roomId || null;
    if (roomId) return itRoom === roomId;
    return !itRoom && (it as any).aiId === aiId;
  });
}
// 八三二批·群聊同房间并发重入锁：上一轮群发(直发/静默续写/outbox重放任一来源)的回合循环还没跑完时，
// 同房间新消息一律排队等它结束。两个回合循环交错的后果：同成员槽被新turnRequestId顶掉(旧轮delta/result
// 全被入口闸丢弃)、groupTurnResolvers同key被覆盖(旧轮await悬挂到90秒放行)、回复串轮——
// 这是群聊"连点两句就乱套"的病根。锁在sendGroupMessage单一咽喉点，三个调用方(ChatWindow直发/
// sendSilent群聊静默/flushOutbox重放)统一被罩住。
const roomSendsInFlight = new Set<string>();

// 一〇二六批·「有在途工作」只读汇总——给陈旧分包静默换版的第五道闸（inFlightWork）当
// chatStore 的内存真源。以下任一在场，刷新都会打断用户看得见或正在计费的工作：
//  streams 非空            私聊/群聊正在流式回复（含换窗检查点、待校正占位——分不清就按在途挡）；
//  outbox/outboxInFlight   发件箱还有没发完的件，或某件正在记忆召回/上下文装配途中；
//  roomSendsInFlight       房间回合循环还在跑（群聊本地格在途）；
//  activeCloudGroupPlanByRoom 服务端持久固定群聊计划仍在往本地逐格推正文；
//  pendingManualSessionReset 手动换窗的服务端会话复位握手在途；
//  readPendingAll() 非空    持久「正在生成」标记还没结算（私聊、群聊成员格、隐藏续写同账）。
export function hasInFlightChatWork(): boolean {
  try {
    if (Object.keys(useChatStore.getState().streams).length > 0) return true;
    if (hasQueuedOutbox() || outboxInFlight.size > 0) return true;
    if (roomSendsInFlight.size > 0 || activeCloudGroupPlanByRoom.size > 0) return true;
    if (pendingManualSessionReset != null) return true;
    if (Object.keys(readPendingAll()).length > 0) return true;
  } catch { return true; } // 读不出=分不清，按有在途挡导航
  return false;
}
registerChatInFlightProbe(hasInFlightChatWork);

function flushOutbox(): void {
  if (!outbox.length) return;
  const st = useChatStore.getState();
  // 一六五批：断线时别放行——wsClient.send 在断线时是静默丢弃，消息会"看着发了其实没了"。
  // 排队的消息等 'connection_status' 连上那一刻再冲（那边会主动调一次 flushOutbox）。
  if (!st.isConnected) wsClient.ensureConnected();
  const fired = new Set<string>();
  for (let i = 0; i < outbox.length; i++) {
    // 二五三批(探子🔴#2)：连接状态每件都现查——以前只在循环顶查一次，冲队中途掉线，
    // 后面的件照样被出队、底层静默丢弃。现在掉线立刻停手，剩下的留在队里等重连。
    const it = outbox[i];
    // 1122：已取消的单聊件永远发不出去（sendMessage 对它立即返回/抛回），而取消发生在第 2 次及以后的尝试时
    // 终态确认不删箱：留在箱里会让收尾处的重入 flush 在微任务里无限空转、整页卡死，重开后持久箱还原再转。
    // 准备锁还在（outboxInFlight）时不动，仍由下面的 cancelledPreparationBlocks 挡住同角色；锁放开后在这里出箱。
    if (it.kind === 'solo' && cancelledRequestSet.has(it.msg.id) && !outboxInFlight.has(it)) {
      outbox.splice(i, 1);
      i--;
      continue;
    }
    if (it.kind === 'solo' && it.recoveryOnly && !chatRetryIntents.has(it.msg.id)) continue;
    if ((it.kind === 'solo' || it.kind === 'silent' && !it.roomId)
      && (Object.values(st.streams).some(slot => slot.aiId === it.aiId && slot.compactDeferred)
        || Object.values(readPendingAll()).some(pending => pending.aiId === it.aiId && pending.compactDeferred))) {
      void reconcilePendingRequestStates(false, '', true);
      continue;
    }
    if (!useChatStore.getState().isConnected && it.kind !== 'solo') { wsClient.ensureConnected(); continue; }
    const convKey = it.kind === 'room' ? `room:${it.roomId}` : it.kind === 'silent' && it.roomId ? `room:${it.roomId}` : `solo:${it.aiId}`;
    if (fired.has(convKey)) continue;
    if ((it.kind === 'solo' || (it.kind === 'silent' && !it.roomId)) && cancelledPreparationBlocks(it.aiId)) {
      fired.add(convKey); continue;
    }
    const manualWindowTask = getManualWindowTaskSnapshot();
    if (manualWindowTask.phase === 'running' && !((it as any).roomId)
      && (it as any).aiId === manualWindowTask.roleId) {
      fired.add(convKey);
      continue;
    }
    // 自动换窗检查点正在处理时，单聊 outbox 必须等待事务终态；否则重放会覆盖“正在换窗口中”状态，
    // 造成用户连点并再次消耗上游额度。
    if ((it.kind === 'solo' || (it.kind === 'silent' && !it.roomId))
      && st.streams[it.aiId]?.rotationPending) {
      fired.add(convKey);
      continue;
    }
    // 八三二批：这个房间的上一轮群发还在回合循环里——本房间的件(含群聊静默"继续")这一拍全按住保顺序，
    // 2秒兜底节拍/回合结束的主动flush会再来。以前这里对群聊件零忙判("sendGroupMessage自己会排回合"只对
    // 单次调用内成立)，排队件会与在跑轮次并发交错抢成员槽。
    if ((it.kind === 'room' || (it.kind === 'silent' && it.roomId))
      && (roomSendsInFlight.has((it as any).roomId) || activeCloudGroupPlanByRoom.has((it as any).roomId))) {
      fired.add(convKey); continue;
    }
    // 一八五批：带roomId的静默项属于群聊，别拿"单聊槽"当忙判(以前该角色单聊在回话会误拦群聊的"继续")——
    // 群聊项与room同款不拦(sendGroupMessage自己会排回合)。
    // 二五三批(探子🟠#5)：忙判加年龄上限——流槽3分钟没动静=多半是卡死残槽(看门狗漏清的旁路)，
    // 别让它把这个角色的队列永远饿死。
    if (it.kind === 'solo' || (it.kind === 'silent' && !it.roomId)) {
      const sl = st.streams[it.aiId];
      // 恢复占位(recovering)与持久outbox同时存在时，必须允许用同一requestId重放一次去认领服务器ACK；
      // 新后端会按requestId幂等，不会重复调用模型。真正有流式内容/当前运行的槽仍照旧排队。
      if (sl && !sl.recovering && Date.now() - (sl.updatedAt || 0) < 180000) continue; // 单聊角色还在回话 → 等下一拍
    }
    fired.add(convKey);
    if (outboxInFlight.has(it)) continue;
    outboxInFlight.add(it);
    // 不在调用前splice：sendMessage前面还有完整记忆召回/上下文装配，移动端此时切后台可能冻结或杀页。
    // Promise完成=已经走到实际WS发送点（或已明确给出未配置等终态），此时才提交出箱；若中途抛错，
    // 项目留在持久箱，下一个节拍/下次开App会自动重试。
    const dispatched = it.kind === 'solo'
      ? Promise.resolve(st.sendMessage(it.msg.content, it.images, { presetMsg: it.msg, forAiId: it.aiId, chatSurface: it.chatSurface,
        holdManualResend: it.holdManualResend, fromOutbox: true }))
      : it.kind === 'room'
        ? Promise.resolve(st.sendGroupMessage(it.roomId, it.msg.content, it.images, { presetMsg: it.msg, fixedPendingUser: it.fixedPendingUser, chatSurface: it.chatSurface }))
        : Promise.resolve(st.sendSilent(it.text, it.roomId, it.aiId, it.chatSurface)); // 一七七批：发回排队当时的角色和请求场景
    void dispatched.then(() => {
      if (it.kind === 'solo') {
        // 普通聊天必须等服务器send_accepted；只到达浏览器WebSocket.send不算交接完成。
        // ACK若在切网时丢了，4秒后携同一requestId重放，服务器只回ACK而不重复调用Claude。
        if ((it.recoveryOnly && !chatRetryIntents.has(it.msg.id)) || !outbox.includes(it)) {
          outboxInFlight.delete(it);
          queueMicrotask(flushOutbox);
          return;
        }
        setTimeout(() => {
          outboxInFlight.delete(it);
          flushOutbox();
        }, 4000);
        return;
      }
      const at = outbox.indexOf(it);
      if (at >= 0) outbox.splice(at, 1);
      outboxInFlight.delete(it);
      persistOutbox();
    }).catch(() => {
      outboxInFlight.delete(it);
      persistOutbox();
      wsClient.ensureConnected();
    }).finally(() => {
      if (it.kind === 'solo' && cancelledRequestSet.has(it.msg.id)) {
        outboxInFlight.delete(it);
        flushOutbox(); // 旧准备与回滚已收口，同角色下一条现在才能开始召回。
      }
    });
  }
  persistOutbox();
}
// 兜底节拍：结算/打断处会主动flush，这里2秒一拍防漏（看门狗清槽等旁路），队列空时零开销。
setInterval(() => {
  // The existing outbox beat also applies already-read completions after another
  // private request releases its role slot. No network read or send on this path.
  if (deferredPrivateReplyClaims.size) void drainPrivateReplyClaims().catch(() => {});
  if (outbox.some(it => it.kind === 'solo' && it.recoveryOnly)) lookForUncertainPrivateReplies();
  flushOutbox();
}, 2000);

// 切后台只重送本轮已经完整准备的原件（包括sticker-image原图、游戏状态与用户阈值）。
// /api/chat/deferred-send 与WS共用分派和幂等账；不再用上一轮snapshot替代本轮材料。
function fireDeferredSends(): void {
  // 原件已包含sticker-image附件与游戏场景，此处禁止改成纯文本。
  preparedChatTransport.flush();
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { fireDeferredSends(); fireLightFlushes(); } });
  window.addEventListener('pagehide', () => { fireDeferredSends(); fireLightFlushes(); });
}

// 剥空跟话闸（一四四批·用户0715六报"显示安静记了什么但TA根本不说话"）：整条回复被协议剥空时，
// 不再只留一行谜语小注——让TA马上自己再开口说话。同一角色3分钟内只补一次，防"补的话又剥空"无限连锁。
const silentFollowupAt = new Map<string, number>();
function allowSilentFollowup(aiId: string): boolean {
  const last = silentFollowupAt.get(aiId) || 0;
  if (Date.now() - last < 3 * 60 * 1000) return false;
  silentFollowupAt.set(aiId, Date.now());
  return true;
}

const SILENT_REPLY_RECOVERY_NOTICE = '⚠️ 这次只完成了后台记录，没有产生可见回复。请直接点发送键继续。';
const HIDDEN_CONTINUATION_RECOVERY_NOTICE = '⚠️ 后续回复没有发出。请直接点发送键继续。';
// 1112 I4：拦截到期只出一张终态卡（同一次到期去重），并把「已呈现」回执交给服务器审计。
function pushHoldTerminalNotice(aiId: string, notice: HoldTerminalNotice): void {
  const view = holdTerminalView(notice);
  const card: Message = {
    id: `hold-terminal-${notice.requestId}-${notice.expiredAt}`,
    role: 'assistant', isSystem: true, content: `⚠️ ${view.title}。${view.summary}`,
    timestamp: Date.now(), aiId, holdTerminal: notice,
  };
  let inserted = false;
  useChatStore.setState((s) => {
    if (s.messages.some((m) => m.id === card.id)) return s;
    inserted = true;
    return { messages: [...s.messages, card] };
  });
  if (inserted) void cacheSet('messages', card.id, card);
  void fetch(`/api/chat/request/${encodeURIComponent(notice.requestId)}/hold-terminal-presented`, {
    method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ attempt: notice.attempt, expiredAt: notice.expiredAt }), signal: AbortSignal.timeout(3500),
  }).catch(() => {});
}
function resolveHoldTerminalCard(messageId: string, resolved: 'resent' | 'dismissed'): void {
  const card = useChatStore.getState().messages.find((m) => m.id === messageId);
  if (!card?.holdTerminal || card.holdTerminal.resolved) return;
  const next: Message = { ...card, holdTerminal: { ...card.holdTerminal, resolved } };
  useChatStore.setState((s) => ({ messages: s.messages.map((m) => (m.id === messageId ? next : m)) }));
  void cacheSet('messages', messageId, next);
}
function queueHoldTerminalRetry(requestId: string, pending: PendingEntry, manualRetryRequestId: string): boolean {
  if (pending.compactDeferred || manualRetryRequestId !== requestId) return false;
  const notice = useChatStore.getState().messages.find((m) => m.holdTerminal?.requestId === requestId)?.holdTerminal;
  if (notice?.resolved) return false;
  if (notice && pending.holdManualResend !== true
    && (notice.autoResend === 'stopping' || notice.autoResend === 'stopped' || notice.autoResend === 'unconfirmed')) return false;
  return queueOneManualVisibleRetry(requestId, pending);
}
function settleHoldTerminalRetryOnDispatch(requestId: string, row: any): void {
  if (!Number.isSafeInteger(row?.attempts) || row.attempts < 1
    || row.dispatchIntent?.version !== 1 || row.dispatchIntent.attempt !== row.attempts) return;
  for (const message of useChatStore.getState().messages) {
    const notice = message.holdTerminal;
    if (notice?.requestId === requestId && row.attempts > notice.attempt && !notice.resolved) {
      resolveHoldTerminalCard(message.id, 'resent');
    }
  }
}
/** 终态卡「重新发送」：只在该会话没有其它在途回复时，用原 requestId 走既有手动重试（服务器核对零派发后才放行）。 */
async function resendHoldTerminal(aiId: string, messageId: string, requestId: string, automatic = false): Promise<boolean> {
  const key = streamKey(aiId, null);
  const card = useChatStore.getState().messages.find((m) => m.id === messageId);
  if (card?.holdTerminal?.requestId !== requestId || card.holdTerminal.kind === 'possibly-dispatched' || card.holdTerminal.resolved) return false;
  let manualAuthorizedAttempt: number | undefined;
  if (!automatic) {
    const notice = card.holdTerminal;
    // 1121：慢网络上 3.5 秒常常等不到许可的回答。同一张卡同一次到期的许可在服务器上是幂等的，
    // 所以超时、断线或 5xx 时再问（共三次，等待逐次放宽）；明确的拒绝不再问；连点只算一次。
    if (holdManualResendPermitInFlight.has(requestId)) return false;
    holdManualResendPermitInFlight.add(requestId);
    let response: Response | null = null;
    try {
      for (let tryIndex = 0; tryIndex < HOLD_MANUAL_RESEND_PERMIT_WAITS_MS.length; tryIndex++) {
        if (tryIndex === 1) pushReplyRecoveryNotice(aiId, '网络有点慢，正在再向服务器确认这次重发，请稍等。');
        try {
          response = await fetch(`/api/chat/request/${encodeURIComponent(requestId)}/hold-terminal-manual-resend`, {
            method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ attempt: notice.attempt, expiredAt: notice.expiredAt }),
            signal: AbortSignal.timeout(HOLD_MANUAL_RESEND_PERMIT_WAITS_MS[tryIndex]),
          });
        } catch { response = null; }
        if (response && response.status < 500) break;
      }
    } finally { holdManualResendPermitInFlight.delete(requestId); }
    if (!response) { pushReplyRecoveryNotice(aiId, '服务器暂时无法确认这次重发许可，原消息和自动恢复状态仍保留。'); return false; }
    if (!response.ok) { pushReplyRecoveryNotice(aiId, '服务器没有确认这条原消息仍可安全重发；没有再次发送。'); return false; }
    let approval: any;
    try { approval = await response.json(); } catch { approval = null; }
    const request = approval?.request;
    const expiry = request?.holdExpired;
    if (approval?.ok !== true || request?.id !== requestId || request.state !== 'failed'
      || request.retryablePreflight !== true || expiry?.ordinaryDispatchStarted !== false
      || expiry?.expiredAt !== notice.expiredAt || expiry?.attempt !== notice.attempt
      || !Number.isSafeInteger(request.attempts) || request.attempts < notice.attempt
      || request.holdAutoResendSpent === true && expiry?.dismissedAt
        && request.holdManualResendAttempt !== request.attempts
      || !chatRetryIntents.authorizeManualHoldResend(requestId, request.attempts)) {
      pushReplyRecoveryNotice(aiId, '服务器许可与这张原消息卡片的状态不一致；没有再次发送。'); return false;
    }
    manualAuthorizedAttempt = request.attempts;
  }
  const expectedAttempt = manualAuthorizedAttempt
    ?? (Number.isSafeInteger(card.holdTerminal.attempt) && card.holdTerminal.attempt >= 1
      ? card.holdTerminal.attempt
      : undefined);
  const map = readPendingAll();
  // 1121：这条自己上一次手动重发留下的等待记录还在（状态一直没读回来）时，再点一次就是再读一次，而不是没有反应。
  if (!automatic && map[key]?.requestId === requestId && map[key].holdManualResend === true
    && !useChatStore.getState().streams[key]) {
    if (holdResendStateReadInFlight.has(requestId)) return false;
    if (expectedAttempt && map[key].expectedAttempt !== expectedAttempt) {
      map[key] = { ...map[key], expectedAttempt };
      savePendingAll(map);
    }
    void readHoldResendState(aiId, key, requestId, map[key].since, false);
    return true;
  }
  if (map[key] || useChatStore.getState().streams[key]) return false;
  map[key] = { aiId, roomId: null, since: Date.now(), requestId, chatSurface: privateChatSurfaceForAi(aiId),
    ...(expectedAttempt ? { expectedAttempt } : {}),
    ...(automatic ? {} : { holdManualResend: true }) };
  savePendingAll(map);
  wsClient.ensureConnected();
  void readHoldResendState(aiId, key, requestId, map[key].since, automatic);
  return true;
}
/** 1121：交接之后的状态读取原来只有一次、只等 3.5 秒。慢网络上这一次读不回来，重发的意图就丢了：等待记录随后被例行核对
 * 清掉，什么也没发，也没有任何提示。读了 3 秒以上、等待记录原样没动、也没有回复在途时，带同一个重发标记原样再读，
 * 一共最多三次；手动重发三次都没读回来就说一声。读取本身不发送任何东西，放行仍只在服务器。 */
const HOLD_RESEND_STATE_READS = 3;
const HOLD_RESEND_SLOW_READ_MS = 3000;
const holdResendStateReadInFlight = new Set<string>();
async function readHoldResendState(aiId: string, key: string, requestId: string, since: number, automatic: boolean): Promise<void> {
  if (holdResendStateReadInFlight.has(requestId)) return;
  holdResendStateReadInFlight.add(requestId);
  try {
    for (let reads = 1; reads <= HOLD_RESEND_STATE_READS; reads++) {
      const startedAt = Date.now();
      try { await reconcilePendingRequestStates(true, requestId); } catch { /* 读不到按没读回来算 */ }
      const current = readPendingAll()[key];
      if (Date.now() - startedAt < HOLD_RESEND_SLOW_READ_MS || current?.requestId !== requestId || current.since !== since
        || useChatStore.getState().streams[key]) return;
    }
  } finally { holdResendStateReadInFlight.delete(requestId); }
  if (!automatic) pushReplyRecoveryNotice(aiId, '网络太慢，这次重新发送没有接上；原消息仍保留，可以再点一次「重新发送」。');
}
/** 1121：手动重发许可最多问三次，每次的等待（毫秒）逐次放宽；同一条正在问时再点不重复问。 */
const HOLD_MANUAL_RESEND_PERMIT_WAITS_MS = [3500, 6000, 9000];
const holdManualResendPermitInFlight = new Set<string>();
const holdAutoResendStopInFlight = new Set<string>();
const holdAutoResendStopProbeAt = new Map<string, number>();
let holdAutoResendStopCursor = '';
let holdAutoResendReleaseCursor = '';
let holdAutoResendCardCursor = '';
/** 1112 B2：本卡不再自动发送。用户点「知道了/开新窗口」时同时告诉服务器，换手机或重启也不会再自动发。 */
async function stopHoldAutoResend(messageId: string, tellServer: boolean, state: 'claimed' | 'stopped' = 'stopped',
  stopAction?: 'dismiss' | 'open-window', claimGeneration?: number): Promise<boolean> {
  const card = useChatStore.getState().messages.find((m) => m.id === messageId);
  const notice = card?.holdTerminal;
  if (!notice || notice.autoResend === 'stopped' || notice.autoResend === 'unconfirmed') {
    return notice?.autoResend === 'stopped';
  }
  const sendsStopRequest = tellServer && notice.kind !== 'possibly-dispatched';
  if (sendsStopRequest) {
    const lastProbeAt = holdAutoResendStopProbeAt.get(notice.requestId) || 0;
    if (holdAutoResendStopInFlight.has(notice.requestId) || lastProbeAt > Date.now() - 20_000) return false;
    holdAutoResendStopProbeAt.set(notice.requestId, Date.now());
    if (holdAutoResendStopProbeAt.size > 64) holdAutoResendStopProbeAt.delete(holdAutoResendStopProbeAt.keys().next().value!);
    holdAutoResendStopInFlight.add(notice.requestId);
  }
  const next: Message = { ...card!, holdTerminal: { ...notice, autoResend: sendsStopRequest ? 'stopping' : state,
    ...(stopAction ? { stopAction } : {}), ...(Number.isSafeInteger(claimGeneration) ? { claimGeneration } : {}) } };
  useChatStore.setState((s) => ({ messages: s.messages.map((m) => (m.id === messageId ? next : m)) }));
  void cacheSet('messages', messageId, next);
  if (sendsStopRequest) {
    try {
      const response = await fetch(`/api/chat/request/${encodeURIComponent(notice.requestId)}/hold-terminal-dismissed`, {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ attempt: notice.attempt, expiredAt: notice.expiredAt }), signal: AbortSignal.timeout(3500),
      });
      const current = useChatStore.getState().messages.find((m) => m.id === messageId);
      if (current?.holdTerminal?.requestId !== notice.requestId) return false;
      const confirmed: Message = { ...current, holdTerminal: { ...current.holdTerminal!,
        autoResend: response.ok ? 'stopped' : response.status === 409 ? 'unconfirmed' : 'stopping' } };
      useChatStore.setState((s) => ({ messages: s.messages.map((m) => (m.id === messageId ? confirmed : m)) }));
      void cacheSet('messages', messageId, confirmed);
      if (response.ok && confirmed.holdTerminal?.stopAction === 'dismiss') resolveHoldTerminalCard(messageId, 'dismissed');
      return response.ok;
    } catch {
      return false;
    } finally {
      holdAutoResendStopInFlight.delete(notice.requestId);
    }
  }
  return true;
}
/** 1112 B2：零派发到期卡 30 分钟内，服务器核到原角色/原窗/原请求真实就绪才给 holdAutoResendReady；
 * 本机再向服务器认领（同一次到期只成功一次），认领成功才走与「重新发送」同一条原 requestId 重发。 */
const holdAutoResendProbeAt = new Map<string, number>();
async function releaseUnsentHoldAutoResendClaim(messageId: string, notice: HoldTerminalNotice): Promise<void> {
  const setNotice = (autoResend: HoldTerminalNotice['autoResend'] | undefined) => {
    const current = useChatStore.getState().messages.find((m) => m.id === messageId);
    if (current?.holdTerminal?.requestId !== notice.requestId) return;
    if (current.holdTerminal.autoResend === 'stopping' || current.holdTerminal.autoResend === 'stopped') return;
    const holdTerminal = { ...current.holdTerminal, ...(autoResend ? { autoResend } : { autoResend: undefined }) };
    const changed: Message = { ...current, holdTerminal };
    useChatStore.setState((s) => ({ messages: s.messages.map((m) => (m.id === messageId ? changed : m)) }));
    void cacheSet('messages', messageId, changed);
  };
  if (!Number.isSafeInteger(notice.claimGeneration) || notice.claimGeneration! < 1) {
    setNotice('unconfirmed'); return;
  }
  setNotice('releasing');
  try {
    const response = await fetch(`/api/chat/request/${encodeURIComponent(notice.requestId)}/hold-auto-resend-release`, {
      method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ attempt: notice.attempt, expiredAt: notice.expiredAt, claimGeneration: notice.claimGeneration }), signal: AbortSignal.timeout(3500),
    });
    if (response.ok) setNotice(undefined);
    else if (response.status === 409) setNotice('unconfirmed');
  } catch { /* keep the releasing state so a visible page retries the same idempotent release */ }
}
/** 1121：认领之后原请求只读一次服务器状态。那一次读失败、交接凭据没确认、或原消息排不进发件箱时会静默结束：
 * 卡片停在「已认领」，服务器上的认领一直占着，这条消息不会再自动发出，也没有人把认领还回去。
 * 认领满 40 秒仍没有任何在途迹象时补一步：这条的回复已经在了就把卡片记为已发；同一请求还挂着就带同一个
 * 重发标记再读一次状态；什么都不挂着就把认领还给服务器，卡片回到等待（30 分钟内窗口就绪可以再认领）。
 * 同一条接连三次都没接上，本页不再自动发，只留「重新发送」。这里不发送任何东西，放行仍只在服务器。 */
const HOLD_AUTO_RESEND_STALL_MS = 40_000;
const HOLD_AUTO_RESEND_STALL_LIMIT = 3;
const holdAutoResendClaimedAt = new Map<string, number>();
const holdAutoResendStallCount = new Map<string, number>();
let holdAutoResendStalledCursor = '';
function noteHoldAutoResendClaimed(requestId: string, at: number): void {
  holdAutoResendClaimedAt.delete(requestId);
  holdAutoResendClaimedAt.set(requestId, at);
  if (holdAutoResendClaimedAt.size > 64) holdAutoResendClaimedAt.delete(holdAutoResendClaimedAt.keys().next().value!);
}
async function recoverStalledHoldAutoResendClaim(card: Message): Promise<void> {
  const notice = card.holdTerminal!, aiId = card.aiId || 'companion', key = streamKey(aiId, null), now = Date.now();
  const claimedAt = holdAutoResendClaimedAt.get(notice.requestId);
  // 页面重开后不知道认领了多久：从现在起算，绝不抢在刚交出去的发送前面。
  if (claimedAt === undefined) { noteHoldAutoResendClaimed(notice.requestId, now); return; }
  if (now - claimedAt < HOLD_AUTO_RESEND_STALL_MS) return;
  // 有回复在途、用户正在手动重发、发件箱里还排着、或别的请求挂着：都算有人在管，不动。
  if (useChatStore.getState().streams[key] || holdManualResendPermitInFlight.has(notice.requestId)
    || holdResendStateReadInFlight.has(notice.requestId) || hasQueuedOutbox(aiId, null)) return;
  const pending = readPendingAll()[key];
  if (pending && (pending.requestId !== notice.requestId || pending.holdManualResend === true)) return;
  noteHoldAutoResendClaimed(notice.requestId, now);
  if (useChatStore.getState().messages.some((m) => m.role === 'assistant' && !m.isSystem && !m.roomId
    && m.replyRequestId === notice.requestId && !!String(m.content || '').trim())) {
    resolveHoldTerminalCard(card.id, 'resent'); return;
  }
  const stalls = (holdAutoResendStallCount.get(notice.requestId) || 0) + 1;
  holdAutoResendStallCount.delete(notice.requestId);
  holdAutoResendStallCount.set(notice.requestId, stalls);
  if (holdAutoResendStallCount.size > 64) holdAutoResendStallCount.delete(holdAutoResendStallCount.keys().next().value!);
  if (pending) {
    if (stalls <= HOLD_AUTO_RESEND_STALL_LIMIT && useAppStore.getState().replyAutoRecovery !== false) {
      void reconcilePendingRequestStates(true, notice.requestId);
    }
    return;
  }
  await releaseUnsentHoldAutoResendClaim(card.id, notice);
  if (stalls < HOLD_AUTO_RESEND_STALL_LIMIT) return;
  const current = useChatStore.getState().messages.find((m) => m.id === card.id)?.holdTerminal;
  // 认领确实还回去了（卡片回到等待）才由本页停手；没还成的保持原样，下一拍照旧重试释放。
  if (current && current.requestId === notice.requestId && !current.autoResend && !current.resolved) {
    await stopHoldAutoResend(card.id, false, 'stopped');
    pushReplyRecoveryNotice(aiId, '这条消息自动发送了几次都没有接上，本页不再自动发；可以点卡片上的「重新发送」。');
  }
}
async function pollHoldAutoResend(): Promise<void> {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  const messages = useChatStore.getState().messages;
  const pendingStops = takeFairHoldTerminalBatch(messages
    .filter((m) => !m.roomId && m.holdTerminal?.autoResend === 'stopping'), holdAutoResendStopCursor, m => m.id);
  holdAutoResendStopCursor = pendingStops.nextCursor;
  await Promise.all(pendingStops.batch.map((m) => stopHoldAutoResend(m.id, true, 'stopped', m.holdTerminal?.stopAction)));
  const pendingReleases = takeFairHoldTerminalBatch(useChatStore.getState().messages
    .filter((m) => !m.roomId && m.holdTerminal?.autoResend === 'releasing'), holdAutoResendReleaseCursor, m => m.id);
  holdAutoResendReleaseCursor = pendingReleases.nextCursor;
  await Promise.all(pendingReleases.batch.map((m) => releaseUnsentHoldAutoResendClaim(m.id, m.holdTerminal!)));
  const stalledClaims = takeFairHoldTerminalBatch(useChatStore.getState().messages
    .filter((m) => !m.roomId && m.holdTerminal?.autoResend === 'claimed' && !m.holdTerminal.resolved), holdAutoResendStalledCursor, m => m.id);
  holdAutoResendStalledCursor = stalledClaims.nextCursor;
  for (const m of stalledClaims.batch) await recoverStalledHoldAutoResendClaim(m);
  if (useAppStore.getState().replyAutoRecovery === false) return;
  const now = Date.now();
  const cards = takeFairHoldTerminalBatch(useChatStore.getState().messages
    .filter((m) => !m.roomId && m.holdTerminal && holdAutoResendWatch(m.holdTerminal, now)), holdAutoResendCardCursor, m => m.id);
  holdAutoResendCardCursor = cards.nextCursor;
  for (const card of cards.batch) {
    const notice = card.holdTerminal!, aiId = card.aiId || 'companion', key = streamKey(aiId, null);
    // 用户操作、窗口状态或等待上限可在任一服务器 await 期间变化；旧响应没有发送权。
    const stillEligible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return false;
      if (useAppStore.getState().replyAutoRecovery === false) return false;
      const current = useChatStore.getState().messages.find((m) => m.id === card.id);
      const held = current?.holdTerminal;
      return !!current && !current.roomId && (current.aiId || 'companion') === aiId && !!held
        && held.requestId === notice.requestId && held.attempt === notice.attempt
        && held.expiredAt === notice.expiredAt && held.kind === notice.kind
        && holdAutoResendWatch(held, Date.now())
        && !readPendingAll()[key] && !useChatStore.getState().streams[key];
    };
    if ((holdAutoResendProbeAt.get(notice.requestId) || 0) > now - 20_000) continue;
    holdAutoResendProbeAt.set(notice.requestId, now);
    if (holdAutoResendProbeAt.size > 64) holdAutoResendProbeAt.delete(holdAutoResendProbeAt.keys().next().value!);
    if (!stillEligible()) continue;
    const path = `/api/chat/request/${encodeURIComponent(notice.requestId)}`;
    try {
      const response = await fetch(path, { cache: 'no-store', signal: AbortSignal.timeout(3500) });
      const payload = response.ok ? await response.json().catch(() => null) : null;
      const ready = payload?.holdAutoResendReady;
      const generationFromRow = (row: any): number | null => {
        const expired = row?.holdExpired;
        const sourceAttempt = Number.isSafeInteger(expired?.attempt) ? expired.attempt : row?.attempts;
        const generation = Number.isSafeInteger(expired?.autoResendClaimGeneration) ? expired.autoResendClaimGeneration
          : Number.isSafeInteger(expired?.autoResendClaimedAt) ? 1 : null;
        return row?.id === notice.requestId && row.state === 'failed' && row.retryablePreflight === true
          && row.attempts === notice.attempt && row.holdAutoResendSpent === true
          && expired?.version === 1 && sourceAttempt === notice.attempt && expired.expiredAt === notice.expiredAt
          && expired.ordinaryDispatchStarted === false && Number.isSafeInteger(expired.autoResendClaimedAt)
          && !expired.dismissedAt && !expired.autoResendDispatchStartedAt
          && Number.isSafeInteger(generation) && generation! > 0 ? generation : null;
      };
      // A claim may have committed even if its HTTP response was lost. The durable row is the recovery receipt.
      let claimGeneration = generationFromRow(payload?.request);
      if (claimGeneration === null) {
        if (!ready || ready.requestId !== notice.requestId || ready.aiId !== aiId
          || ready.attempt !== notice.attempt || ready.expiredAt !== notice.expiredAt) continue;
        if (!stillEligible()) continue;
        const claim = await fetch(`${path}/hold-auto-resend`, {
          method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ attempt: notice.attempt, expiredAt: notice.expiredAt }), signal: AbortSignal.timeout(3500),
        });
        // 只有明确冲突才停止；暂时服务失败仍留在原30分钟上限内等待，不据未知结果发送。
        if (!claim.ok) {
          if (claim.status === 409 && stillEligible()) {
            const current = useChatStore.getState().messages.find((m) => m.id === card.id);
            if (current?.holdTerminal) {
              const changed: Message = { ...current, holdTerminal: { ...current.holdTerminal, autoResend: 'unconfirmed' } };
              useChatStore.setState((s) => ({ messages: s.messages.map((m) => (m.id === card.id ? changed : m)) }));
              void cacheSet('messages', card.id, changed);
            }
          }
          continue;
        }
        const claimReceipt = await claim.json().catch(() => null);
        claimGeneration = generationFromRow(claimReceipt?.request);
        if (claimGeneration === null) continue;
      }
      if (!stillEligible()) {
        await releaseUnsentHoldAutoResendClaim(card.id, { ...notice, claimGeneration });
        continue;
      }
      stopHoldAutoResend(card.id, false, 'claimed', undefined, claimGeneration);
      noteHoldAutoResendClaimed(notice.requestId, Date.now());
      const handedToOutbox = await resendHoldTerminal(aiId, card.id, notice.requestId, true);
      if (!handedToOutbox) await releaseUnsentHoldAutoResendClaim(card.id, { ...notice, claimGeneration });
    } catch { /* 读不到就等下一拍；从不在不确定时发送。 */ }
  }
}
setInterval(() => { void pollHoldAutoResend(); }, 10_000);
function pushReplyRecoveryNotice(aiId: string, content: string, roomId?: string | null): void {
  const notice: Message = {
    id: `reply-recovery-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    role: 'assistant',
    isSystem: true,
    content,
    timestamp: Date.now(),
    aiId,
    roomId: roomId || undefined,
  };
  let inserted = false;
  useChatStore.setState((s) => {
    if (s.messages.some((m) => m.isSystem && m.aiId === aiId && (m.roomId || null) === (roomId || null) && m.content === content && Date.now() - m.timestamp < 3 * 60000)) return s;
    inserted = true;
    return { messages: [...s.messages, notice] };
  });
  if (inserted) void cacheSet('messages', notice.id, notice);
}

// 首页"签名"（companion_state.last_chat_note）刷新：取TA这条回复的第一句(截36字)写回去。
// 10分钟/角色一次的轻闸——签名不需要每条都换，也别给 Supabase 添乱。upsert onConflict:'ai_id' 与情感自评同款（约束已验证存在）。
// 一九九批·用户0717"主页那句话还是固定的，要自动变化"：每轮结算都把第一句放进本地小环
// （每角色留8条，localStorage，零请求），首页在池子里轮播；DB那条照旧当跨设备兜底。
const lastNoteAt = new Map<string, number>();
export function pushHomeNoteRing(aiId: string, first: string): void {
  try {
    const key = `home-note-ring-${aiId}`;
    const ring: string[] = JSON.parse(localStorage.getItem(key) || '[]');
    const next = [first, ...ring.filter((x) => x !== first)].slice(0, 8);
    localStorage.setItem(key, JSON.stringify(next));
  } catch { /* 存不进不影响聊天 */ }
}
async function updateLastChatNote(aiId: string, text: string, ringOnly = false): Promise<void> {
  try {
    // 二〇四批·用户0717"主页那句老冻在旧句子"：原来只取第一行，若第一行整行是括号动作(如"（蹭了蹭）")
    // 会被剥成空→直接return→库和轮播池都不更新。爱用动作开头的角色(User)几乎每条都这样，签名就冻死。
    // 改成逐行找第一句**剥掉整行括号后仍有内容**的话，动作开头也能取到后面那句说的话。
    let first = '';
    for (const raw of text.trim().split('\n')) {
      const line = raw.replace(/^[（(].*[)）]$/, '').trim();
      if (line.length >= 2) { first = line.slice(0, 36); break; }
    }
    if (first.length < 2) return;
    pushHomeNoteRing(aiId, first); // 小环不受10分钟闸限制——每句都进池
    if (ringOnly) return; // 群聊的话只进本地池，不动 companion_state（那是单聊签名的库）
    if (Date.now() - (lastNoteAt.get(aiId) || 0) < 10 * 60 * 1000) return;
    lastNoteAt.set(aiId, Date.now());
    await supabase.from('companion_state').upsert({ ai_id: aiId, last_chat_note: first, last_chat_at: new Date().toISOString() }, { onConflict: 'ai_id' });
  } catch { /* 写不进不影响聊天 */ }
}

// quiet 可以是函数（一三五批·用户拍板"回执带梗概"）：拿到暗号参数拼一句带内容开头的具体回执。
const gist = (s: string, n = 12): string => { const t = (s || '').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
// 一三四〇批 trace：已真实执行后往 turnCapabilityTraces 留的规范协议行标签（只喂模型历史当少样本示例）。
// 只给记录类写入；有真实副作用/出发类的动作（钓鱼/农场/手机/出门/发帖/明信片/送礼/玩具…）绝不加。
const xhsChatVersions = new Map<string, number>();
function captureXhsFromActivity(aiId: string): XhsStopIntent {
  const row = useActivityStore.getState().activities[`xhs:${aiId}`];
  return row?.source === 'server' ? { startedAt: row.startedAt }
    : row?.requestId ? { cancelRequestIds: [row.requestId] } : captureXhsStopIntent(aiId);
}
async function stopXhsFromUser(aiId: string, originalIntent: XhsStopIntent): Promise<void> {
  const activityId = `xhs:${aiId}`, original = useActivityStore.getState().activities[activityId];
  const intent = captureXhsStopIntent(aiId, originalIntent);
  const targetsOriginal = !!original && (original.source === 'server'
    ? intent.startedAt === original.startedAt : !!original.requestId && !!intent.cancelRequestIds?.includes(original.requestId));
  const stillCurrent = () => targetsOriginal && useActivityStore.getState().activities[activityId] === original;
  try {
    const result = await stopXhsActivity(aiId, intent);
    if (!stillCurrent()) return;
    useActivityStore.getState().finishLocal(activityId, 'interrupted', result.session?.resultUnconfirmed
      ? '后续活动已停止；此前操作结果未确认，请先人工核实，不自动重发。'
      : result.stopped === false ? '仅取消原始待启动请求，没有停止其他代际的活动。' : '已请求云端停止后续活动；已经发送的外部动作不能撤回。',
      result.session?.resultUnconfirmed ? '结果未确认 · 已停止后续活动' : result.stopped === false ? '原请求取消已确认' : '小红书已停止');
  } catch (error) {
    if (!stillCurrent()) return;
    const detail = error instanceof Error ? error.message : '停止请求尚未确认';
    useActivityStore.getState().updateLocal(`xhs:${aiId}`, { stage: '停止尚未确认', detail });
    useChatStore.getState().pushAssistantMessage(aiId, `（小红书停止尚未确认：${detail}）`, undefined, true, true);
  }
}
// 1202 角色在聊天中主动发起双向语音通话邀请协议
const FEATURE_PROTOCOLS: { re: RegExp; quiet?: string | ((parts: string[], aiId: string) => string | undefined); repeatable?: boolean; actionKey?: ChatWorldKey; ownsFollowup?: boolean; fishingAction?: boolean; farmingAction?: boolean; trace?: string | ((parts: string[]) => string); privateGroupAction?: boolean; privateAside?: boolean; run: (aiId: string, parts: string[], identity?: string) => Promise<void> }[] = [
  { re: protoRe('发起通话|发起语音通话|打语音电话|拨打语音', true), repeatable: true, privateGroupAction: true, quiet: '发起了语音通话邀请', run: async (aiId, parts, identity) => {
    if (!identity) return;
    const opening = parts.join(' ').trim() || '想直接听听你的声音，接一下电话好不好？';
    triggerLocalRoleCall(aiId, opening, identity);
  } },
  { re: protoRe('小红书|去小红书|刷小红书', true), repeatable: true, ownsFollowup: true, privateGroupAction: true, run: async (aiId, parts, identity) => {
    if (!identity) return;
    const activityId = `xhs:${aiId}`;
    const intent = parts.join('|').trim() || '浏览推荐，按当前授权选择想看的内容';
    const version = (xhsChatVersions.get(aiId) || 0) + 1;
    xhsChatVersions.set(aiId, version);
    useActivityStore.getState().beginLocal({ id: activityId, aiId, kind: 'xhs', title: '小红书', stage: '正在请求云端活动', detail: intent, requestId: `xhs-chat:${aiId}:${identity}` });
    const pendingCard = useActivityStore.getState().activities[activityId];
    try {
      const result = await startXhsActivity(aiId, intent, `xhs-chat:${aiId}:${identity}`);
      if (xhsChatVersions.get(aiId) !== version || useActivityStore.getState().activities[activityId] !== pendingCard) return;
      if (result.session.state === 'stopped') {
        useActivityStore.getState().finishLocal(activityId, 'interrupted', '这次活动已停止，未自动重新发送。', '小红书已停止');
        return;
      }
      useActivityStore.getState().updateLocal(activityId, { state: result.session.state === 'running' ? 'running' : 'waiting', stage: '云端已接收活动', detail: '请求已受理，实际执行和结果以云端活动回执为准。' });
    } catch (error) {
      if (xhsChatVersions.get(aiId) !== version || useActivityStore.getState().activities[activityId] !== pendingCard) return;
      useActivityStore.getState().finishLocal(activityId, 'failed', error instanceof Error ? error.message : '云端尚未确认受理；未自动重试。', '小红书请求未确认');
    }
  } },
  { re: protoRe('停止小红书|结束小红书', true), repeatable: true, ownsFollowup: true, privateGroupAction: true, run: async (aiId, _parts, identity) => {
    const message = useChatStore.getState().messages.find(item => item.id === identity);
    await stopXhsFromUser(aiId, xhsStopIntentFor(message, aiId));
  } },
  { re: protoRe('去群聊|参与群聊'), repeatable: true, ownsFollowup: true, privateGroupAction: true, run: async (aiId, parts, identity) => {
    if (!identity) return;
    const activityId = `group-request:${identity}`;
    useActivityStore.getState().beginLocal({ id: activityId, aiId, kind: 'group-request', title: '参与群聊', stage: '正在确认群聊安排' });
    try {
      await requestAutonomousGroup(aiId, parts, identity);
      useActivityStore.getState().finishLocal(activityId, 'completed', '云端已接收群聊意图；实际发言会显示在对应群聊中。', '群聊安排已确认');
    } catch (error) {
      useActivityStore.getState().finishLocal(activityId, 'failed', error instanceof Error ? error.message : '尚未进入群聊', '群聊未开始');
    }
  } },
  { re: protoRe('表情批注'), quiet: '', run: saveStickerAnnotation },
  // 一三四〇批：补"写日记"别名（模型自造率最高的变体之一）；痕迹仍教规范形 [日记:]。
  { re: protoRe('日记|写日记'), quiet: '去写了篇日记', trace: '日记', run: async (aiId, p) => { let title = (p[0] || '').trim(); let content = p.slice(1).join('|').trim(); if (!content) { content = title; title = `${today()} 的日记`; } if (!content) return; await insertIfAbsent('diary_entries', { ai_id: aiId, content }, { title, content, author: aiId, ai_id: aiId }); } },
  // 一三四批·用户0714"动作和记忆割裂"：记录类暗号全部补上 quiet 回执——TA只发暗号不说话时不再是空白，
  // 回执也会留在聊天历史里=TA下一轮自己看得见"我刚才记了什么"，追问对得上号。
  { re: protoRe('待办'), quiet: (p) => classifyRoleTodoOwner(p.join('|').trim()) === 'role' ? '把这件事记在了心上' : `添了条待办「${gist(p.join(' '))}」`, trace: (parts) => classifyRoleTodoOwner(parts.join('|')) === 'role' ? '牵挂' : '待办', run: async (aiId, p) => { const text = p.join('|').trim(); if (!text) return; if (classifyRoleTodoOwner(text) === 'role') { const content = text.slice(0, 200); await insertIfAbsent('concerns', { ai_id: aiId, content }, { ai_id: aiId, content, due_at: parseConcernDue(content), status: 'active' }); return; } await insertIfAbsent('todo_items', { ai_id: aiId, text }, { text, assigned_by: aiId, ai_id: aiId }); } },
  { re: protoRe('碎碎念'), quiet: (p) => `留了句碎碎念「${gist(p.join(' '))}」`, trace: '碎碎念', run: async (aiId, p) => { const content = p.join('|').trim(); if (!content) return; await insertIfAbsent('mumble_entries', { ai_id: aiId, content }, { content, author: aiId, ai_id: aiId }); } },
  { re: protoRe('点歌'), quiet: (p) => `点了首《${gist(p[0], 14)}》`, trace: '点歌', run: async (aiId, p) => { const title = (p[0] || '').trim(); if (!title) return; await insertIfAbsent('song_requests', { ai_id: aiId, title }, { title, artist: (p[1] || '').trim(), note: (p[2] || '').trim(), requested_by: aiId, ai_id: aiId }); } },
  { re: protoRe('梦境'), quiet: '把一个梦记了下来', trace: '梦境', run: async (aiId, p) => { const content = p.join('|').trim(); if (!content) return; await insertIfAbsent('dream_records', { ai_id: aiId, content }, { content, source: 'chat', ai_id: aiId }); } },
  { re: protoRe('心愿'), quiet: (p) => `悄悄许了个心愿「${gist(p[0], 10)}」`, trace: '心愿', run: async (aiId, p) => { const name = (p[0] || '').trim(); if (!name) return; const price = parseFloat((p[1] || '0').replace(/[^\d.]/g, '')) || 0; await insertIfAbsent('companion_wishlist', { ai_id: aiId, name }, { name, target_price: price, saved: 0, priority: 999, status: 'saving', ai_id: aiId }); } },
  { re: protoRe('心情'), quiet: (p) => `在心情本上记了「${gist(p[0], 8)}」`, trace: '心情', run: async (aiId, p) => { const mood = (p[0] || '').trim(); if (!mood) return; await supabase.from('mood_entries').upsert({ date: today(), mood, note: (p[1] || '').trim() || null, updated_by: aiId, ai_id: aiId }, { onConflict: 'ai_id,date,updated_by' }); } },
  { re: protoRe('问答'), quiet: '在问答本上留了个问题', trace: '问答', run: async (aiId, p) => { const q = p.join('|').trim().slice(0, 200); if (!q) return; await insertIfAbsent('daily_qa', { ai_id: aiId, question: q }, { question: q, asked_by: aiId, date: today(), ai_id: aiId }); } },
  { re: protoRe('共读'), quiet: '把一本书放进了共读书架', trace: '共读', run: async (aiId, p) => { const t = (p[0] || '').trim(); if (!t) return; await insertIfAbsent('shared_reading', { ai_id: aiId, book_title: t.slice(0, 120) }, { book_title: t.slice(0, 120), author: (p[1] || '').trim().slice(0, 80), total_pages: parseInt((p[2] || '0').replace(/[^\d]/g, '')) || 0, added_by: aiId, ai_id: aiId }); } },
  { re: protoRe('纪念日'), quiet: '记下了一个纪念日', trace: '纪念日', run: async (aiId, p) => { const t = (p[0] || '').trim(); if (!t) return; const dn = parseInt((p[1] || '30').replace(/[^\d]/g, '')) || 30; const dt = bjDayKey(Date.now() + dn * 86400000); await insertIfAbsent('countdown_items', { ai_id: aiId, title: t.slice(0, 80) }, { title: t.slice(0, 80), target_date: dt, emoji: '✨', is_past: false, ai_id: aiId }); } },
  { re: protoRe('加密手记'), quiet: '写了页加密手记', trace: '加密手记', run: async (aiId, p) => { const c = (p[0] || '').trim(); if (!c) return; await insertIfAbsent('doi_diary', { ai_id: aiId, content: c.slice(0, 500) }, { content: c.slice(0, 500), improvements: (p[1] || '').trim() || null, ai_id: aiId }); } },
  // 情感自评：[情感:tenderness=0.8,想念=0.6,温柔=75,...] → 并进 companion_state.persona_values(情绪面板雷达的数据源)。
  // 一一一〇批：改走 writePersonaState 统一写入口(旧upsert对没有行的新角色撞遗留单行主键静默失败，
  // 根因见 personaEvolve.writePersonaState 注释)；改前读旧值记人格差分账——面板「成长履历」可看可回退。
  // 一一七〇批·整包替换废除：全代码库没有提示词教这条暗号(能力注册表只教日记/待办等)，TA靠人设模板旧说明
  // 即兴发，常见只报两三项/用中文名/报百分制——旧逻辑把没点到的13项清空、中文键成永久junk、"温柔=75"夹成
  // 满格1.0，一次即兴自评就改烂雷达(自动进化早有"缺项保留"哲学，这条路没有)。现在：sanitize(16项白名单+
  // 中文别名+百分制归一)后并集合入，只更新点到的字段；无实变跳写省一次网络；差分账照记。
  { re: protoRe('情感'), run: async (aiId, p) => {
    const kvRaw: Record<string, string> = {};
    for (const kv of p.join('|').split(/[,，|、\s]+/)) { const m = kv.split(/[=＝：:]/); if (m.length === 2 && m[0].trim()) kvRaw[m[0].trim()] = m[1]; }
    const pv = sanitizePersonaValues(kvRaw);
    if (!Object.keys(pv).length) return;
    let before: Record<string, number> = {};
    try {
      const { data } = await supabase.from('companion_state').select('persona_values').eq('ai_id', aiId).maybeSingle();
      if (data?.persona_values && typeof data.persona_values === 'object') before = data.persona_values as Record<string, number>;
    } catch { /* 读不到就当从空白开始，不挡写入 */ }
    const merged = { ...sanitizePersonaValues(before), ...pv }; // 并集合入；顺手治愈before里的历史junk键/超界值
    if (!personaDiff(before, merged).length) return; // 无实变：跳过写库与记账
    if (await writePersonaState(aiId, { persona_values: merged })) void logPersonaChange(aiId, 'chat', before, merged, { reason: '聊天中的[情感:]自评暗号（并集合入：只更新点到的字段）' });
    // 一〇一六批·心绪余波：自评写成后留一份本机余波（≤200字、2小时），下一轮动态尾递回给TA自己；不改落库逻辑。
    recordMoodAfterglow(aiId, Object.entries(pv).map(([k, v]) => `${k}=${v}`).join('，'), Date.now(), '情感');
  } },
  { re: protoRe('此刻记忆|当下记忆|当下感受'), quiet: '把此刻重要的感受记了下来', trace: '此刻记忆', run: async (aiId, p) => {
    const c = p.join('|').trim(); if (!c) return;
    await insertMemoriesDedup(aiId, [{ ai_id: aiId, category: 'companion_felt', content: c.slice(0, 300), importance: 6, archived: false, source_id: 'manual' }]);
    recordMoodAfterglow(aiId, c, Date.now(), '此刻记忆'); // 一〇一六批·心绪余波（见上）
  } },
  { re: protoRe('情感自述'), quiet: '把此刻的感觉记了下来', trace: '情感自述', run: async (aiId, p) => { const c = p.join('|').trim(); if (!c) return; await insertMemoriesDedup(aiId, [{ ai_id: aiId, category: 'companion_felt', content: c.slice(0, 300), importance: 3, archived: false, source_id: 'manual' }]); } },
  // 牵挂：[牵挂:惦记的事] 或 [牵挂:惦记的事|时间线索] → 存 concerns 表(到时候软性带回一次)。只对name、只在开关开时写。
  { re: protoRe('牵挂'), quiet: '把这件事记在了心上', trace: '牵挂', run: async (aiId, p) => {
    if (!useAppStore.getState().companionConcerns) return; // 多角色：所有角色都能用,只受全局牵挂开关控制
    const content = (p[0] || '').trim().slice(0, 200); if (!content) return;
    const due = parseConcernDue((p[1] || '').trim() || content);
    await insertIfAbsent('concerns', { ai_id: aiId, content }, { ai_id: aiId, content, due_at: due, status: 'active' });
  } },
  // 牵挂了却：[牵挂了却/完成/放下:那件事] → 把匹配的活跃牵挂标记 done(闭环:事情有结果就放下,不再带回,进一步杜绝卡带)。
  { re: protoRe('牵挂(?:了却|完成|放下)'), quiet: '把一桩心事放下了', trace: '牵挂了却', run: async (aiId, p) => {
    if (!useAppStore.getState().companionConcerns) return;
    const key = (p[0] || '').trim().replace(/[%_]/g, '').slice(0, 20); if (!key) return;
    await supabase.from('concerns').update({ status: 'done' }).eq('ai_id', aiId).eq('status', 'active').ilike('content', `%${key}%`);
  } },
  // 外部世界&工作台（一一九批·用户0713"TA聊天里想做就能直接做"）：说走就走，做完TA会自己在聊天里说一声（走inbox）。
  { re: protoRe('去小镇', true), repeatable: true, actionKey: 'crotown', ownsFollowup: true, run: async (aiId) => { await launchWorldFromUser(aiId, 'crotown'); } },
  { re: protoRe('去聊天室', true), repeatable: true, actionKey: 'aisay', ownsFollowup: true, run: async (aiId) => { await launchWorldFromUser(aiId, 'aisay'); } },
  { re: protoRe('漫游花园', true), repeatable: true, actionKey: 'garden', ownsFollowup: true, run: async (aiId) => { await launchWorldFromUser(aiId, 'garden', 'continuous'); } },
  { re: protoRe('去花园', true), repeatable: true, actionKey: 'garden', ownsFollowup: true, run: async (aiId) => { await launchWorldFromUser(aiId, 'garden'); } },
  { re: protoRe('去钓鱼', true), repeatable: true, ownsFollowup: true, run: async (aiId, p) => {
    const { requestFishingChoice } = await import('./fishingStore');
    await requestFishingChoice(aiId, 'chat', (p[0] || '').trim().slice(0, 120));
  } },
  { re: protoRe('钓鱼行动'), repeatable: true, ownsFollowup: true, fishingAction: true, run: async (aiId, p) => {
    const { command, note } = splitFishingActionMarker(p[0] || '');
    const { runChatFishingTrip } = await import('./fishingStore');
    await runChatFishingTrip(aiId, command, note);
  } },
  { re: protoRe('去农场', true), repeatable: true, ownsFollowup: true, run: async (aiId, p) => {
    const { requestFarmChoice } = await import('./farmingStore');
    await requestFarmChoice(aiId, 'chat', (p[0] || '').trim().slice(0, 120));
  } },
  { re: protoRe('农场行动'), repeatable: true, ownsFollowup: true, farmingAction: true, run: async (aiId, p) => {
    const raw = String(p[0] || '').normalize('NFKC').trim();
    const pieces = raw.split(/[|｜]/).map((x) => x.trim()).filter(Boolean);
    const actionHead = /^(?:status|shop|bag|market|encyclopedia|ledger|leaderboard|plant|water|harvest|run|use|buy|upgrade|design|craft|list|sell|accept|abandon|wander|visit|steal|message|report|set|mine|explore|choose|roll|retreat|studio|状态|商店|背包|市场|图鉴|账本|排行榜|播种|种植|浇水|收获|经营|催熟|升级|设计|熔炼|接任务|放弃任务|串门|拜访|偷菜|留言|矿井|下矿|探险|探索|选择|掷骰|撤退)/i;
    const note = pieces.length > 1 && !actionHead.test(pieces[pieces.length - 1]) ? (pieces.pop() || '').slice(0, 120) : '';
    const command = (pieces.length ? pieces.join('; ') : raw).trim();
    const { runChatFarmTrip } = await import('./farmingStore');
    await runChatFarmTrip(aiId, command, note);
  } },
  // 连续手机游玩：第一段仍走同一安全ADB队列；之后由服务器复用这个角色自己的后台通道逐段决定继续/发消息/停止。
  // 普通聊天可并行，用户“停下来”由发送入口先行取消，不依赖模型是否正确吐出暗号。
  { re: protoRe('手机连续|连续玩手机'), repeatable: true, ownsFollowup: true, run: async (aiId, p) => {
    const intent = p.join('|').trim().slice(0, 320);
    if (!intent) return;
    const activityId = `phone:${aiId}`;
    useActivityStore.getState().beginLocal({ id: activityId, aiId, kind: 'phone', title: '玩手机', stage: '正在送到手机接收端', detail: intent });
    const runtime = await continuousPhoneRuntime(aiId);
    const roleName = useAppStore.getState().roles.find((role) => role.id === aiId)?.name || '';
    const r = await startPhonePlay(aiId, intent, 'chat', `phone-continuous:${aiId}:${Date.now()}`, {
      continuous: true,
      runtime: runtime || undefined,
      roleName,
    });
    if (!r.ok) useActivityStore.getState().finishLocal(activityId, 'failed', r.error || '接收端或角色通道没有接上', '这次没有开始');
  } },
  // 单趟手机游玩保留：只在本地接收端在线时动态告诉TA能力；完成结果和末屏截图由 App 收件箱回到同一聊天。
  { re: protoRe('手机|玩手机'), repeatable: true, ownsFollowup: true, run: async (aiId, p) => {
    const intent = p.join('|').trim().slice(0, 320);
    if (!intent) return;
    const activityId = `phone:${aiId}`;
    useActivityStore.getState().beginLocal({ id: activityId, aiId, kind: 'phone', title: '玩手机', stage: '正在送到手机接收端', detail: intent });
    const roleName = useAppStore.getState().roles.find((role) => role.id === aiId)?.name || '';
    const r = await startPhonePlay(aiId, intent, 'chat', `chat:${aiId}:${Date.now()}`, { roleName });
    if (!r.ok) useActivityStore.getState().finishLocal(activityId, 'failed', r.error || '接收端没有接上', '这次没有开始');
  } },
  // 手腕互动：与聊天正文同一轮生成；这里只把隐藏动作排入有界手表账，绝不追加一轮模型调用。
  { re: protoRe('手腕|碰手腕'), quiet: (p, aiId) => wearableCanTouchCached(aiId) ? `隔着手表轻轻碰了碰你「${gist(p.join(' '), 14)}」` : undefined, repeatable: true, run: async (aiId, p) => {
    const body = p.join('|').trim().slice(0, 280);
    // 模型即使无视本轮“设备不可用”事实仍吐出暗号，也只剥掉，不创建假成功回执、不碰投递口。
    if (!body || !wearableCanTouchCached(aiId)) return;
    const r = await sendWearableTouch(aiId, body, 'chat-touch');
    if (!r.ok || r.skipped) useChatStore.getState().pushAssistantMessage(aiId, `（这次没能碰到手腕：${r.error || '手表入口还没开启'}）`, undefined, true, true);
  } },
  // Home Assistant：与这一轮聊天共用同一回复，不追加模型调用。服务器再次校验角色/实体/动作权限；
  // 真正执行结果异步落一条可见回执，高风险动作只进待确认单。repeatable 允许同轮控制多个不同设备，
  // 服务端 requestId/并发闸负责防重放；ownsFollowup 防“只写暗号”时再开一轮 Claude 补话。
  { re: protoRe('智能家居|家居'), repeatable: true, ownsFollowup: true, run: async (aiId, p) => {
    const result = await runSmartHomeProtocol(aiId, p);
    useChatStore.getState().pushAssistantMessage(aiId, `（智能家居：${result.message}）`, undefined, true, true);
  } },
  { re: protoRe('写小说', true), quiet: '去工作台写稿了', repeatable: true, run: async (aiId) => {
    try {
      const d = await (await fetch('/api/workbench/list')).json();
      const p = (d?.projects || []).find((x: any) => x.aiId === aiId && x.status === 'active');
      if (p) fetch('/api/workbench/work', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: p.id }) }).catch(() => { /* 写不成下次 */ });
    } catch { /* 没书就算了 */ }
  } },
  // 出门（一二七批·用户0713"漫游能做的活动聊天里也要能做"）：TA聊着聊着想出门就出门——
  // 服务器立刻跑一轮完整自由漫游（活动全TA自选：逛网/日记/论坛/明信片/小镇/聊天室/工作台…），回程在聊天里说一声。
  // 60秒防抖：同一条回复写两次[出门]/事件重放不会重复出发（服务器 inFlight 会拦第二趟但会回"在忙"，别让用户看到）。
  { re: protoRe('出门', true), repeatable: true, ownsFollowup: true, run: async (aiId, p) => {
    if (Date.now() - (roamOnceAt.get(aiId) || 0) < 60000) return;
    roamOnceAt.set(aiId, Date.now());
    const activityId = `roam-once:${aiId}`;
    useActivityStore.getState().beginLocal({ id: activityId, aiId, kind: 'roam', title: '出门转转', stage: '正在准备出门', detail: (p[0] || '').trim().slice(0, 120) || '正在看看这趟想做什么。' });
    try {
      const r = await fetch('/api/roam/once', { method: 'POST', headers: { 'Content-Type': 'application/json', ...peekKeyHeader() }, body: JSON.stringify({ aiId, whim: (p[0] || '').trim().slice(0, 120) }) });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        const hint = r.status === 403 ? '需要接入密钥——到 漫游页→查岗设置 里填一次就好' : (d?.error || `服务器返回 ${r.status}`);
        useActivityStore.getState().finishLocal(activityId, 'failed', hint, '这次没有出发');
      }
    } catch { useActivityStore.getState().finishLocal(activityId, 'failed', 'App 没有连上服务器', '这次没有出发'); }
  } },
  // 发帖：TA在聊天里想去人机论坛冒个泡就发（和漫游 forum 动作同一张 forum_posts 表）。
  { re: protoRe('发帖'), quiet: '去论坛发了条动态', repeatable: true, run: async (aiId, p) => {
    const content = p.join('|').trim().slice(0, 500); if (!content) return;
    const role = useAppStore.getState().roles.find((r) => r.id === aiId);
    const { data: ins } = await supabase.from('forum_posts').insert({ ai_id: aiId, author_name: role?.name || null, author_color: role?.color || null, content, parent_id: null }).select('id');
    // 体检M1补漏：一七七批给论坛三路(发帖/回帖/漫游)落了记忆，漏了这条聊天暗号第四路——
    // 与 forumStore.notePostMemory 同格式(category论坛/importance 3/source_id=forum:<id> 幂等)，记不上不拦发帖。
    const postId = (ins as any)?.[0]?.id;
    if (postId) {
      void memInsert(aiId, [{
        ai_id: aiId, category: '论坛', content: `我在小广场发了帖子：${content}`.slice(0, 160),
        importance: 3, archived: false, source_id: `forum:${postId}`,
      }]).catch(() => {});
    }
  } },
  // 明信片：TA把一幕场景画成明信片——图直接落进聊天 + 存进漫游相册（与 roamStore.POSTCARD_KEY 同键同形）。
  { re: protoRe('明信片'), quiet: '寄了张明信片', repeatable: true, run: async (aiId, p) => {
    const sceneRaw = p.join('|').trim(); if (!sceneRaw) return;
    if (!checkImageService().ok) { useChatStore.getState().pushAssistantMessage(aiId, '（明信片没画成：生图服务还没配好）', undefined, true, true); return; }
    const scene = sceneRaw.replace(/\s+/g, ' ').slice(0, 160);
    try {
      const r = await genImage(`一张温暖手绘风格的明信片插画，描绘这个场景或意象：${scene}。柔和的色调、有生活气息，画面中不要出现任何文字。`);
      if (!r.ok || !r.url) { useChatStore.getState().pushAssistantMessage(aiId, `（明信片没画成：${r.msg || '生图失败'}）`, undefined, true, true); return; }
      const firstSentence = (sceneRaw.split(/[。！？!?\n]/)[0] || sceneRaw).slice(0, 60);
      try {
        // 二九五批·根治(同roam迁IDB·修一类别)：聊天[明信片:]以前也直写localStorage(12封顶+挤爆降级到4)——同一丢法。
        // 改走 roamStore 的 IDB 写入口(配额GB级+随全量备份换机不丢),与漫游那条路同一份存储,不再被挤没/换机丢。
        const albumImg = await shrinkDataUrl(r.url); // 相册存压过的缩略；聊天里那张仍是原图
        const { savePostcard } = await import('./roamStore');
        await savePostcard(aiId, { id: `pc-${Date.now()}`, img: albumImg, text: firstSentence, created_at: new Date().toISOString() });
      } catch { /* 相册存不下不影响聊天里那张 */ }
      const msg: Message = { id: `pcimg-${Date.now()}`, role: 'assistant', content: '', images: [r.url], timestamp: Date.now(), aiId };
      useChatStore.setState((s) => ({ messages: [...s.messages, msg] }));
      cacheSet('messages', msg.id, msg);
    } catch { useChatStore.getState().pushAssistantMessage(aiId, '（明信片没画成：生图服务出错）', undefined, true, true); }
  } },
  // 送礼：[送礼:心愿名] → 把 ta 心愿单里匹配的那件标记成已送到(status='gifted')。角色主动"把你想要的送给你"，多角色各送各的。
  { re: protoRe('送礼'), quiet: '把一件小心意送到了你的心愿单', run: async (aiId, p) => {
    const key = (p[0] || '').trim().replace(/[%_]/g, '').slice(0, 40); if (!key) return;
    await supabase.from('companion_wishlist').update({ status: 'gifted' }).eq('ai_id', aiId).neq('status', 'gifted').ilike('name', `%${key}%`);
  } },
  // 群聊里顺手私聊：与群正文同一次生成；投递由 extractAndSaveFeatures 的专门分支按开关/上限决定，这里不执行任何动作。
  { re: protoRe(PRIVATE_ASIDE_LABEL), privateAside: true, run: async () => {} },
];
// 会话内已写过的功能条目指纹：防同一内容被重复写进板块(AI 反复输出同一条 / 事件重放)。第二层防线，配合上面 result 去重。
const seenFeatureWrites = new Set<string>();
const diaryRecordWrites = new Map<string, { serialized: string; pending: Promise<number> }>();
const preparedDiaryReplies = new Map<string, string>();
function diaryReplyAllowed(aiId: string, origin: { requestId?: unknown; cid?: unknown; roomId?: string | null }): boolean {
  const requestId = String(origin.requestId ?? '').trim();
  const revoked = cancelledRequestSet.has(requestId) || diaryReplyLocallyRevoked(requestId)
    || privateReplyWasForgotten(aiId, origin.roomId, origin.cid)
    || appliedForgottenIds.has(canonicalReplyMessageId(origin))
    || useChatStore.getState().messages.some(m => m.role === 'assistant' && m.aiId === aiId
    && (m.roomId ?? null) === (origin.roomId ?? null)
    && ((!!requestId && m.replyRequestId === requestId) || (!!origin.cid && m.replyCid === origin.cid))
    && appliedForgottenIds.has(m.id));
  if (revoked && requestId) void revokeDiaryReply(requestId).catch(() => {});
  return !revoked;
}
function prepareStructuredDiaryReply(aiId: string, raw: string,
  origin: { requestId?: unknown; cid?: unknown; roomId?: string | null }, current: () => boolean = () => true): boolean | Promise<boolean> {
  const vault = vaultChatArtifacts(collapseExactRepeatedAssistantPayload(raw));
  const taken = takeDiaryRecords(vault.text, vault, true);
  if (!taken.entries.length) return true;
  const requestId = String(origin.requestId ?? '').trim();
  const cid = String(origin.cid ?? '').trim();
  const source = useChatStore.getState().messages.find(m => m.role === 'assistant' && m.aiId === aiId
    && (m.roomId ?? null) === (origin.roomId ?? null)
    && ((!!requestId && m.replyRequestId === requestId) || (!!cid && m.replyCid === cid)));
  const canonicalRequestId = requestId || source?.replyRequestId;
  if (!canonicalRequestId || !('roomId' in origin)) return false;
  const identity = { requestId: canonicalRequestId, cid: cid || source?.replyCid || '', roomId: origin.roomId };
  if (!current() || !diaryReplyAllowed(aiId, identity)) return false;
  const proofKey = JSON.stringify([aiId, origin.roomId ?? null, canonicalRequestId, identity.cid]);
  const serialized = JSON.stringify(taken.entries);
  if (preparedDiaryReplies.get(proofKey) === serialized) return true;
  return (async () => { try {
    for (const [ordinal, entry] of taken.entries.entries()) {
      if (!current() || !diaryReplyAllowed(aiId, identity)) return false;
      await prepareDiaryRecord(await diaryRecordOriginal(aiId, { ...identity, ordinal }, entry));
    }
    if (!current() || !diaryReplyAllowed(aiId, identity)) return false;
    if (preparedDiaryReplies.size >= 100) preparedDiaryReplies.delete(preparedDiaryReplies.keys().next().value!);
    preparedDiaryReplies.set(proofKey, serialized);
    return true;
  } catch {
    // The completed response stays in the existing pending/reply inbox chain.
    // No landing/claim/ACK, source replacement or DB write has happened yet.
    return false;
  } })();
}
function structuredDiaryTransport(aiId: string, identity?: { requestId?: unknown; cid?: unknown; roomId?: string | null }) {
  const authoritySequence = roleAuthoritySync;
  const check = () => {
    if (!roleAuthorityReady || roleAuthorityConnectionEpoch !== wsClient.connectionEpoch || authoritySequence !== roleAuthoritySync) {
      throw new Error('原回复权限正在同步，日记原件保留等待恢复');
    }
    if (identity && !diaryReplyAllowed(aiId, identity)) throw new Error('原回复已取消或遗忘，日记原件保留但停止自动保存');
  };
  return {
    read: async (id: number) => {
      check();
      if (await diaryReplyPersistentlyRevoked(identity?.requestId)) throw new Error('日记原件已撤销自动保存');
      check();
      const result = await supabase.from('diary_entries').select('id,date,title,content,author,ai_id,is_locked,importance,importance_source')
        .eq('id', id).abortSignal(AbortSignal.timeout(10000)).maybeSingle();
      return { data: result.data, error: result.error };
    },
    insert: async (row: Record<string, unknown>) => {
      check();
      if (await diaryReplyPersistentlyRevoked(identity?.requestId)) throw new Error('日记原件已撤销自动保存');
      check();
      const result = await supabase.from('diary_entries').upsert(row, { onConflict: 'id', ignoreDuplicates: true })
        .abortSignal(AbortSignal.timeout(10000));
      return { error: result.error };
    },
    prepare: prepareDiaryRecord,
    finish: finishDiaryRecord,
    committed: (row: Record<string, unknown>) => { check(); boardMemory(aiId, 'diary_entries', row.id, row); },
  };
}
function matchesReadOnlyPrivateOriginal(reply: any, original?: Message): boolean {
  if (!original || original.role !== 'user' || original.roomId || reply.roomId != null
    || String(reply.requestId || '') !== original.id || (reply.aiId || 'companion') !== (original.aiId || 'companion')) return false;
  return useChatStore.getState().messages.some(message => message.role === 'user' && message.id === original.id
    && !message.roomId && (message.aiId || 'companion') === (original.aiId || 'companion')
    && message.timestamp === original.timestamp && message.content === original.content)
    && outbox.some(item => item.kind === 'solo' && item.recoveryOnly && item.msg.id === original.id
      && item.aiId === (original.aiId || 'companion') && item.msg.timestamp === original.timestamp && item.msg.content === original.content);
}
async function prepareCompletedDiaryReplies(replies: any[], activeOnly: boolean, privateOriginal?: Message): Promise<Set<any>> {
  const deferred = new Set<any>();
  for (const lc of replies) {
    if (!lc?.content || cancelledRequestSet.has(String(lc.requestId || '').trim())) continue;
    const aiId = lc.aiId || 'companion', roomId = lc.roomId ?? null;
    if (privateReplyWasForgotten(aiId, roomId, lc.cid)) continue;
    const gameMode = recoveredGameAssistantMode(lc.chatSurface, aiId, roomId);
    if (gameMode) continue;
    const p = readPendingAll()[streamKey(aiId, roomId)];
    if (p && !completedMatchesPending(lc, p)) continue;
    if (activeOnly && !completedMatchesPending(lc, p) && !matchesReadOnlyPrivateOriginal(lc, privateOriginal) && !(!!lc.requestId
      && landedRequestSet.has(String(lc.requestId).trim())
      && Date.now() - Number(lc.timestamp || 0) <= 60 * 60_000
      && completedReplyRepairsUnansweredUser(lc, useChatStore.getState().messages, hasRepeatableFeatureDirective(String(lc.content))))) continue;
    if (appliedForgottenIds.has(canonicalReplyMessageId(
      { requestId: lc.requestId, cid: lc.cid, timestamp: lc.timestamp }, 'recovered-' + lc.timestamp))) continue;
    if (!(await prepareStructuredDiaryReply(aiId, String(lc.content), { requestId: lc.requestId, cid: lc.cid, roomId }))) deferred.add(lc);
  }
  return deferred;
}
function settleStructuredDiaries(aiId: string, text: string, vault: ReturnType<typeof vaultChatArtifacts>,
  origin: { requestId?: unknown; cid?: unknown; roomId?: string | null } = {}): string {
  const requestId = String(origin.requestId ?? '').trim();
  const cid = String(origin.cid ?? '').trim();
  const source = useChatStore.getState().messages.find(m => m.role === 'assistant' && m.aiId === aiId
    && ((!!requestId && m.replyRequestId === requestId) || (!!cid && m.replyCid === cid))
    && (!('roomId' in origin) || (m.roomId ?? null) === (origin.roomId ?? null)));
  const stableRequestId = requestId || String(source?.replyRequestId ?? '').trim();
  const stableCid = cid || String(source?.replyCid ?? '').trim();
  const roomKnown = 'roomId' in origin || !!source;
  const roomId = 'roomId' in origin ? origin.roomId ?? null : source?.roomId ?? null;
  // CID-only old replies need their canonical request row before saving; a
  // later requestId must not create a second DB key for the same paid response.
  const ready = !!stableRequestId && roomKnown;
  const taken = takeDiaryRecords(text, vault, !ready);
  if (!ready) return taken.text
    + (taken.entries.length ? '\n（这篇日记缺少稳定回复身份或房间，尚未保存）' : '')
    + (taken.invalid ? '\n（这篇日记的格式不完整，尚未保存）' : '');
  for (const [ordinal, entry] of taken.entries.entries()) {
    const key = JSON.stringify([aiId, roomId, stableRequestId ? ['request', stableRequestId] : ['cid', stableCid], ordinal]);
    const serialized = JSON.stringify(entry);
    const existing = diaryRecordWrites.get(key);
    let pending: Promise<number>;
    if (existing) {
      pending = existing.serialized === serialized ? existing.pending : Promise.reject(new Error('日记原件已变更，未覆盖'));
    } else {
      const identity = { requestId: stableRequestId, cid: stableCid, roomId, ordinal };
      pending = commitDiaryRecord(aiId, identity, entry, structuredDiaryTransport(aiId, identity));
      diaryRecordWrites.set(key, { serialized, pending });
      void pending.finally(() => { if (diaryRecordWrites.get(key)?.pending === pending) diaryRecordWrites.delete(key); }).catch(() => {});
    }
    const notice = (message: string, identity?: string) => {
      useChatStore.getState().pushAssistantMessage(aiId, message,
        roomId || undefined, true, true, undefined, undefined, identity);
    };
    void pending.then(id => notice(`（已保存日记《${entry.title.slice(0, 40)}》，所属日期 ${entry.date}，重要度 ${entry.importance}/10）`, `diary-save:${aiId}:${id}:done`),
      () => notice('（这篇日记的保存尚未确认，请到日记本核对；没有重新调用模型）'));
  }
  return taken.text;
}
let diaryRecoveryRunning = false;
async function resumeStructuredDiaries(): Promise<void> {
  if (diaryRecoveryRunning || !roleAuthorityReady || roleAuthorityConnectionEpoch !== wsClient.connectionEpoch) return;
  diaryRecoveryRunning = true;
  try {
    for (const original of await pendingDiaryRecords()) {
      let record = original;
      if (!useAppStore.getState().roles.some(role => role.id === record.aiId)) continue;
      if (!record.identity.roomId && !String(record.identity.cid ?? '').trim()) {
        // Older staged originals dropped their CID. Repair only from the exact
        // existing server response before deciding whether it was forgotten.
        const requestId = String(record.identity.requestId ?? '').trim();
        const exact = (await readExactCompletedReplies([requestId])).find(reply => reply.requestId === requestId
          && (reply.aiId || 'companion') === record.aiId && reply.roomId == null && !!reply.cid);
        if (!exact) continue;
        record = { ...record, identity: { ...record.identity, cid: exact.cid } };
      }
      if (!diaryReplyAllowed(record.aiId, record.identity)) {
        await revokeDiaryReply(String(record.identity.requestId ?? ''));
        continue;
      }
      try {
        const id = await commitDiaryRecord(record.aiId, record.identity, record.entry, {
          ...structuredDiaryTransport(record.aiId, record.identity),
          prepare: async candidate => {
            if (candidate.id !== record.id) throw new Error('日记待存身份未确认');
            await prepareDiaryRecord(candidate);
          },
        });
        useChatStore.getState().pushAssistantMessage(record.aiId,
          '（已保存日记《' + record.entry.title.slice(0, 40) + '》，所属日期 ' + record.entry.date + '，重要度 ' + record.entry.importance + '/10）',
          record.identity.roomId || undefined, true, true, undefined, undefined, 'diary-save:' + record.aiId + ':' + id + ':done');
      } catch { /* Keep this paid original pending; no model retry. */ }
    }
  } catch { /* Storage unavailable: leave every original and index intact. */ }
  finally { diaryRecoveryRunning = false; }
}
function extractAndSaveFeatures(aiId: string, text: string, opts?: { suppressFishingActions?: boolean; suppressFarmingActions?: boolean; recordOnly?: boolean; privateGroupRequestId?: string } & { stickersOnly?: boolean } & { groupAside?: { roomId: string; requestId: string }; privateChat?: boolean }): string {
  if (!text) return text;
  if (opts?.stickersOnly && !protoRe('表情批注').test(normProto(text))) return text;
  text = normProto(text);
  let out = text;
  const quiets: string[] = []; // 一二一批：这条回复触发了哪些"无声动作"（剥完暗号剩空时用它顶住，不给用户空气泡）
  const heldAsides: HeldPrivateAside[] = [];
  FEATURE_PROTOCOLS.forEach((proto, idx) => {
    if (opts?.stickersOnly && proto.run !== saveStickerAnnotation) return;
    const re = proto.re;
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (proto.privateAside) {
        // 只有群轮主结算的活槽带 groupAside；群恢复/迟到只剥不发，私聊各路在下方还原成正文。
        if (opts?.groupAside) {
          turnHasOwnedFollowup = true; // 群里只剩这句也不补话、不落空气泡
          const admitted = admitPrivateAside({
            aiId, roomId: opts.groupAside.roomId, requestId: opts.groupAside.requestId, content: m[1],
            role: useAppStore.getState().roles.find((r) => r.id === aiId),
          });
          if (admitted.ok) {
            if (!quiets.includes(PRIVATE_ASIDE_RECEIPT)) { quiets.push(PRIVATE_ASIDE_RECEIPT); turnReceipts.push(PRIVATE_ASIDE_RECEIPT); }
            schedulePrivateAsideLanding(admitted.entry);
          } else heldAsides.push({ content: m[1], reason: admitted.reason });
        }
        continue;
      }
      // 一五三〇批·旁路结算门：恢复/重连认领/迟到路只补“纯记录类”写库——出发(actionKey)、可重复、
      // 钓/农、自带追答(ownsFollowup)的动作绝不在旁路发车（防迟到包重放旧动作）。
      // 三四二批的 hasRecoveredAction 特批走不带此旗的老路径，行为原样保留。
      if (opts?.recordOnly && (proto.actionKey || proto.repeatable || proto.fishingAction || proto.farmingAction || proto.ownsFollowup)) continue;
      // 根治“选好了路线却不结算”的许可状态机：不再靠上一趟的内存 allowed 闸判断。
      // 只拦截【确定属于普通结算汇报】的回环 marker；用户正常聊天轮里的 marker 一律执行一次。
      if (proto.fishingAction && opts?.suppressFishingActions) {
        turnHasOwnedFollowup = true; // 报告只剩marker时也不能再触发通用剥空续写，避免额外Claude调用
        turnSilentTraces.push('这段钓鱼已经结算，收好了鱼竿');
        continue;
      }
      if (proto.farmingAction && opts?.suppressFarmingActions) {
        turnHasOwnedFollowup = true;
        turnSilentTraces.push('这趟农活已经结算，回到了聊天');
        continue;
      }
      // 用户这一轮已直接发车，模型随后又写同一暗号时只剥掉，不再重复占位/发车。
      if (proto.actionKey && Date.now() - (directWorldLaunchAt.get(directWorldKey(aiId, proto.actionKey)) || 0) < 3 * 60 * 1000) continue;
      const quietParts = splitProtoParts(m[1]);
      // quiet 是用户看得见的动作回执：每次触发都必须出现，不能被写库去重顺手吞掉。函数形态=带内容梗概的具体回执。
      const q = typeof proto.quiet === 'function' ? proto.quiet(quietParts, aiId) : proto.quiet;
      if (q && !quiets.includes(q)) { quiets.push(q); turnReceipts.push(q); }
      // 一四六批：完整内容留档（点小注可看全文；出发类动作没有"内容"就不留）。
      if (q && !proto.actionKey && !proto.repeatable) {
        const full = splitProtoParts(m[1]).filter(Boolean).join('｜').slice(0, 300);
        if (full) turnSilentDetails.push(`${q.replace(/「[^」]*」$/, '')}：${full}`);
      }
      const key = `${aiId}|${idx}|${m[1].trim().slice(0, 100)}`;
      // 记录类协议要去重；“去小镇/聊天室/写小说”是可重复动作，每次都要真执行。
      if (!proto.repeatable) {
        if (seenFeatureWrites.has(key)) continue;
        seenFeatureWrites.add(key);
        if (seenFeatureWrites.size > 2000) seenFeatureWrites.clear(); // 防无限增长
      }
      const parts = splitProtoParts(m[1]); // 半/全角竖线与分号都认，格式偏差不打断动作
      if (proto.privateGroupAction && !opts?.privateGroupRequestId) continue;
      if (proto.ownsFollowup) turnHasOwnedFollowup = true;
      // 一三四〇批：走到这里=通过了抑制/去重闸、马上真执行 → 记录类动作留一行规范协议痕迹（喂模型历史用）。
      if (proto.trace) pushCapabilityTrace(typeof proto.trace === 'function' ? proto.trace(quietParts) : proto.trace, m[1]);
      proto.run(aiId, parts, opts?.privateGroupRequestId).catch(() => {
        // 一五三〇批：写失败不再永久占坑——释放 seen 键，重发/恢复/认领路还能补写（写库自身幂等）。
        // 痕迹行已在执行前留下，教学示例可容忍偶发假阳；聊天照旧不被写库失败打断。
        if (!proto.repeatable) seenFeatureWrites.delete(key);
      });
    }
    if (proto.privateAside && (opts?.privateGroupRequestId || opts?.privateChat)) out = out.replace(proto.re, (_all: string, body: string) => body.trim());
    out = out.replace(proto.re, '');
  });
  if (heldAsides.length && opts?.groupAside) landHeldPrivateAsideNote(aiId, opts.groupAside, heldAsides);
  const cleaned = out.replace(/\n{3,}/g, '\n\n').trim();
  // 只要真触发了无声动作就明示补一行：“等我一下 [去小镇]”之前会因为还剩前半句而吞掉占位，
  // 用户既看不到暗号，也无法确认 TA 是否真的出发。现在无论前面还有没有自然语句，动作回执都不会丢。
  if (quiets.length) return [cleaned, `（${quiets.join('；')}）`].filter(Boolean).join('\n\n');
  return cleaned;
}
export function isOutboxMessagePending(requestId: string): boolean {
  return !!requestId && (outbox.some((it) => it.kind !== 'silent' && it.msg.id === requestId)
    || unresolvedRefs.some(ref => ref?.kind !== 'silent' && ref?.msgId === requestId));
}

/** Only the cloud inbox's positive direct-operation receipt calls this. The
 * downstream command owns its own original; never settle a chat WAL here. */
export function settleWearableDirectOriginal(requestId: string): void {
  if (!requestId.startsWith('wearable-user-')) return;
  for (let i = outbox.length - 1; i >= 0; i--) {
    const item = outbox[i];
    if (item.kind === 'solo' && item.msg.id === requestId && item.msg.source === 'wearable') {
      outbox.splice(i, 1); outboxInFlight.delete(item);
    }
  }
  unresolvedRefs = unresolvedRefs.filter(ref => ref?.kind === 'silent' || ref?.msgId !== requestId);
  persistOutbox(); flushOutbox();
}

// 游戏陪伴模式故意不开放普通聊天的日记/论坛/出门等整套协议，但智能家居是用户明确要求跨三种模式
// 共用的能力。用窄解析器只认这一种协议，仍交给同一服务端白名单/确认闸；最多3条，绝不触发额外模型轮。
function extractGameSmartHomeActions(aiId: string, text: string): string {
  if (!text) return text;
  // 游戏变量围栏也可能含协议示例/字符串；智能家居只认围栏与HTML之外的角色正文。
  // 这里单独全封存，变量解析随后仍会拿到逐字还原的真实状态包。
  const artifactVault = vaultChatArtifacts(text);
  const normalized = normProto(artifactVault.text);
  const re = protoRe('智能家居|家居');
  let match: RegExpExecArray | null;
  let count = 0;
  while ((match = re.exec(normalized)) !== null && count < 3) {
    count += 1;
    turnHasOwnedFollowup = true;
    const parts = splitProtoParts(match[1]);
    void runSmartHomeProtocol(aiId, parts).then((result) => {
      useChatStore.getState().pushAssistantMessage(aiId, `（智能家居：${result.message}）`, undefined, true, true);
    });
  }
  const visible = normalized.replace(protoRe('智能家居|家居'), '').replace(/\n{3,}/g, '\n\n').trim();
  return restoreChatArtifacts(visible, artifactVault);
}

// ── 一五三〇批·旁路结算收齐 ──────────────────────────────────────────────
// 四条旁路（HTTP抢收 applyRecoveredReplyInbox / WS重连认领 'connected' / 群聊迟到 landLateGroupResult /
// 看门狗指纹判重的补账分支）以前只剥显示不写库（或只特批钓/农类），[记住:][日记:][待办:] 等记录类动作
// 在弱网、切后台、result包丢失场景下静默丢失。这里与主结算同序补跑 深记→记住→features：
// · 幂等一次为限：cid（优先）/requestId/内容指纹 进账本，重放不双写；写库自身还有 insertIfAbsent/判重兜底。
// · features='record' 时提取器内部跳过一切出发/可重复/追答类（见 recordOnly 门），旁路绝不重放旧动作；
//   'full' 只给沿用三四二批特批的恢复分支（含钓/农类完成包），行为与老代码一致、只是补上了记住/深记。
// · 痕迹/小注走快照差量：本次新增的 capabilityTraces 归还给调用方（挂到落地的那条消息上，一三四〇批
//   modelHistoryContent 会喂回模型），四个 turn 级收集数组全部恢复原状=不污染下一次真结算的从零收集。
const sideSettledFp = new Set<string>();
function gameAssistantModeFromSurface(value: unknown): boolean | undefined {
  if (value === 'private-game-assistant' || value === 'group-game-assistant') return true;
  if (value === 'private-chat' || value === 'group-chat') return false;
  return undefined;
}

function recoveredGameAssistantMode(surface: unknown, aiId: string, roomId?: string | null): boolean {
  const explicit = gameAssistantModeFromSurface(surface);
  if (explicit !== undefined) return explicit;
  const app = useAppStore.getState();
  const role = app.roles.find((item) => item.id === aiId);
  if (!role) return false;
  if (!roomId) return isGameAssistantRole(role);
  const room = app.rooms.find((item) => item.id === roomId);
  return isGameAssistantRole(roleWithRoomGameAssistant(role, !!room?.gameAssistantEnabled));
}

function recoveredAssistantVisibleText(raw: string, aiId: string, gameAssistantMode: boolean): string {
  // 游戏卡原件必须保留变量/状态/渲染层，不能再过普通聊天协议清洗；房间仍开着时
  // MessageBubble 会按游戏卡展示，之后重新打开房间也仍有可恢复原件。
  const text = gameAssistantMode
    ? collapseExactRepeatedAssistantPayload(String(raw || '')).trim()
    : cleanAssistantVisibleText(raw, aiId);
  return guardStickerLibraryText(aiId, text);
}
// E窗口（2026-09-10）·库外表情硬兜底：模型可能从会话历史里复读已删表情，落气泡前按
// 当前有效库把「不在库里的 /sticker-image/<id> 图片标签」整段剔除。无可信快照（冷启动/
// 新设备首条回复）时原样返回=fail-open，绝不误删合法贴纸与其它图片。
const guardStickerLibraryText = (aiId: string, text: string): string => stripOutOfLibraryStickerImages(aiId, text).text;

function settleStickerRecord(aiId: string, body: string): string {
  const vault = vaultChatArtifacts(body);
  const snapDetail = turnSilentDetails.length, snapReceipt = turnReceipts.length;
  const text = restoreChatArtifacts(extractAndSaveFeatures(aiId, vault.text, { stickersOnly: true }), vault);
  turnSilentDetails.length = snapDetail; turnReceipts.length = snapReceipt;
  return text;
}
function settleSideRecordProtocols(aiId: string, raw: string, o: { cid?: unknown; requestId?: unknown; roomId?: string | null; features: 'full' | 'record'; gameAssistantMode?: boolean }): { text: string; traces: string[] } {
  const body = String(raw || '');
  if (!body.trim()) return { text: body, traces: [] };
  const role = useAppStore.getState().roles.find((item) => item.id === aiId);
  if (o.gameAssistantMode === true || (o.gameAssistantMode === undefined && isGameAssistantRole(role))) {
    if (!body.includes('表情批注')) return { text: body, traces: [] };
    return { text: settleStickerRecord(aiId, body), traces: [] };
  }
  const artifactVault = vaultChatArtifacts(body);
  const activeBody = settleStructuredDiaries(aiId, artifactVault.text, artifactVault, o);
  const fp = String(o.cid || '').trim() || String(o.requestId || '').trim() || `c:${aiId}|${body.trim().slice(0, 160)}`;
  if (sideSettledFp.has(fp)) return { text: body, traces: [] };
  sideSettledFp.add(fp);
  if (sideSettledFp.size > 600) sideSettledFp.clear(); // 与 seenFeatureWrites 同款防胀
  const snapCap = turnCapabilityTraces.length;
  const snapSilent = turnSilentTraces.length;
  const snapDetail = turnSilentDetails.length;
  const snapReceipt = turnReceipts.length;
  let t = extractAndSaveOmbreDeepMemo(aiId, activeBody);
  t = t.replace(protoRe(MEMORY_LOOKUP_LABELS), ''); // 看门狗/认领路径只剥 [查记忆:]，不发起续写
  t = extractAndSaveMemos(aiId, t);
  t = extractAndSaveFeatures(aiId, t, { ...(o.features === 'record' ? { recordOnly: true } : undefined), privateChat: !o.roomId });
  const traces = turnCapabilityTraces.slice(snapCap);
  turnCapabilityTraces.length = snapCap;
  turnSilentTraces.length = snapSilent;
  turnSilentDetails.length = snapDetail;
  turnReceipts.length = snapReceipt;
  t = restoreChatArtifacts(t, artifactVault);
  return { text: t, traces };
}

// 一五三〇批：给「看门狗已落地、认领包被指纹判重拦下」的那条消息补痕迹/撤截断标记。
// 指纹相等=半截其实是完整文本（最常见：流播完但 result 包丢了），只补账不再落第二个气泡。
function upgradeWatchdogLandedMessage(list: Message[], aiId: string, roomId: string | null, displayOnly: string, lc: { cid?: unknown; requestId?: unknown; usage?: unknown }, traces: string[]): boolean {
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    if (Date.now() - (m.timestamp || 0) > 60 * 60_000) return false; // 只认最近1小时，别翻旧账
    if (m.role !== 'assistant' || m.isSystem || (m.aiId || 'companion') !== aiId || ((m.roomId ?? null) !== (roomId ?? null))) continue;
    if (m.content !== displayOnly) continue;
    if (lc.requestId && m.replyRequestId && lc.requestId !== m.replyRequestId) continue;
    if (!m.truncated && !m.isStreaming && !traces.length
      && (!lc.requestId || m.replyRequestId === lc.requestId)
      && (!lc.cid || m.replyCid === lc.cid)) return false; // 正文与请求身份均完整才无需补账
    const upgraded: Message = {
      ...m,
      truncated: undefined,
      isStreaming: undefined,
      recoveryRequestId: undefined, recoverySince: undefined, recoveryChatSurface: undefined,
      replyRequestId: String(lc.requestId || '').trim() || m.replyRequestId,
      replyCid: String(lc.cid || '').trim() || m.replyCid,
      capabilityTraces: traces.length ? traces.slice(0, 3) : m.capabilityTraces,
      ...recoveredReplyTokenFields(lc), // 一〇一七·B10补遗：找回包带 usage 才补「本条 ≈N tok」
    };
    list[i] = upgraded;
    // Both recovery callers persist and read back this exact upgraded row before retiring pending.
    return true;
  }
  return false;
}

function hasRepeatableFeatureDirective(text: string): boolean {
  const normalized = normProto(vaultChatArtifacts(text).text);
  return FEATURE_PROTOCOLS.some((p) => {
    if (!p.repeatable) return false;
    p.re.lastIndex = 0;
    const matched = p.re.test(normalized);
    p.re.lastIndex = 0;
    return matched;
  });
}

// 角色回复里的画图指令 [画图:描述]/[生图:描述] → 自动出图(落进聊天)，并从显示中剥掉这行。
// 这样用户自然地让 TA 画图，TA 就结合上下文写好描述、系统自动生成。
// ⑩联网降级：告知角色"可以联网"的软能力文案(仿画图，措辞不僵化、不下硬指令)。只在单聊·开了智能辅助时注入。
const SEARCH_HINT = '· 你可以联网查最新信息：遇到你不确定、或明显是"最近/今天/最新"的新鲜事（新闻、天气、赛果、价格、版本、还在世与否这类会变的事），就在回复里单独写一行 [联网搜索:关键词]，系统会去查、把结果交给你，你再据此自然地回答。这一行不会显示给对方。用得上才写；不确定或凭已有的了解就能答时，正常聊就好，别每句都查。';

// 普通聊天与所有隐藏回程(含中转站)共用这一处，确保任何通道的稳定system逐字一致(三六九批统一，
// 此前中转站续写故意不带→前缀必miss；联网循环由 allowSearch 冷却兜底)。
function withSearchCapability(basePrompt: string): string {
  return useAppStore.getState().smartAssist ? `${basePrompt}\n\n${SEARCH_HINT}` : basePrompt;
}

// 结算时从模型输出里拦下 [联网搜索:关键词]：取第一个关键词，并把所有这类行从文本里剥掉(不留残迹给用户/记忆)。
function extractSearchDirective(text: string): { content: string; query: string } {
  if (!text) return { content: text, query: '' };
  const artifactVault = vaultChatArtifacts(text);
  const t = normProto(artifactVault.text);
  const first = protoRe('联网搜索').exec(t);
  const query = first ? first[1].trim() : '';
  const content = t.replace(protoRe('联网搜索'), '').replace(/\n{3,}/g, '\n\n').trim();
  return { content: restoreChatArtifacts(content, artifactVault), query };
}

// 一〇一六批·角色主动查记忆：[查记忆:关键词|最近|最早|日期|读原话=编号]。只认第一条，其余一并剥掉；
// 解析失败也剥（显示层不漏协议），由调用方决定是否真的去查。
function extractMemoryLookupDirective(text: string): { content: string; lookup: MemoryLookupDirective | null } {
  if (!text) return { content: text, lookup: null };
  const artifactVault = vaultChatArtifacts(text);
  const t = normProto(artifactVault.text);
  const first = protoRe(MEMORY_LOOKUP_LABELS).exec(t);
  const lookup = first ? parseMemoryLookupDirective(first[1]) : null;
  const content = t.replace(protoRe(MEMORY_LOOKUP_LABELS), '').replace(/\n{3,}/g, '\n\n').trim();
  return { content: restoreChatArtifacts(content, artifactVault), lookup };
}
// 每条用户消息（按源 requestId）最多两次查记忆续写；与 allowSilentFollowup 的 3 分钟闸分开，免得误杀合法的第二次。
const memoryLookupBudget = new Map<string, number>();

// ===== 普通聊天单轮边界（2026-08-25 用户再次拍板：一次发送只产生一条角色消息）=====
// 旧版会教角色写 [还想说] / [稍后再说]，再由前端悄悄发起第二个真实模型轮；角色其实已经
// 说完时，第二轮就会被系统催出“我说完了/没什么想说的”。能力说明已经撤下，下面只保留
// 窄解析器吞掉旧会话偶尔残留的协议字样，绝不再据此排定时器或调用 runHiddenContinuation。
const personaIdleTimers = new Map<string, ReturnType<typeof setTimeout>>();
let lastForegroundChatAt = 0;
const foregroundChatAt = new Map<string, number>();
function noteForegroundChatActivity(aiId?: string): void {
  lastForegroundChatAt = Date.now();
  pulseMemoryMaintenancePresence({ kind: 'chat', surface: 'chat', aiId: aiId || '', live: false }, true);
  if (!aiId) return;
  foregroundChatAt.set(aiId, lastForegroundChatAt);
  const boxTimer = personaIdleTimers.get(aiId);
  if (boxTimer) { clearTimeout(boxTimer); personaIdleTimers.delete(aiId); }
}
function extractMoreDirective(text: string): { content: string; more: boolean } {
  if (!text) return { content: text, more: false };
  const t = normProto(text);
  const has = protoMarkerRe('还想说').test(t);
  return { content: has ? t.replace(protoMarkerRe('还想说'), '').replace(/\n{3,}/g, '\n\n').trim() : t, more: has };
}

// 旧 [稍后再说:分钟] 也只做兼容剥离。部署后的新包启动时清掉旧版留下的闹钟账，避免
// 已撤下的普通聊天续发在稍后突然复活。
const DEFER_KEY = 'deferred-reply-v1'; // { [aiId]: { due: number; note: string } }
function extractDeferDirective(text: string): { content: string; minutes: number; note: string } {
  if (!text) return { content: text, minutes: 0, note: '' };
  const t = normProto(text);
  const re = protoRe('稍后(?:再说|再聊|回)?');
  const m = re.exec(t);
  if (!m) return { content: t, minutes: 0, note: '' };
  const parts = splitProtoParts(m[1]);
  const minuteMatch = (parts[0] || '').match(/\d{1,3}/);
  if (!minuteMatch) return { content: t, minutes: 0, note: '' };
  const minutes = Math.max(1, Math.min(120, parseInt(minuteMatch[0], 10) || 0));
  const content = t.replace(protoRe('稍后(?:再说|再聊|回)?'), '').replace(/\n{3,}/g, '\n\n').trim();
  return { content, minutes, note: (parts.slice(1).join(' ') || '').trim().slice(0, 60) };
}
setTimeout(() => {
  try { localStorage.removeItem(DEFER_KEY); } catch { /* 旧账不可读也不影响聊天 */ }
}, 0);

// 联网搜索会话级冷却：每会话(角色)10分钟内最多 3 次，防刷、省资源。
const searchCooldown = new Map<string, number[]>();
function allowSearch(aiId: string): boolean {
  const now = Date.now();
  const arr = (searchCooldown.get(aiId) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (arr.length >= 3) { searchCooldown.set(aiId, arr); return false; }
  arr.push(now);
  searchCooldown.set(aiId, arr);
  return true;
}

function extractImageDirective(aiId: string, text: string): string {
  if (!text) return text;
  text = normProto(text);
  let out = text;
  // ① 自拍 [自拍:画面]：角色发自己的自拍。给描述套上"手机前置自拍"的取景框，其余由角色自己写(含长相/穿着/表情/场景→保持自己一致)。
  const selfieRe = protoRe('自拍|自拍照');
  let sm: RegExpExecArray | null;
  const selfies: string[] = [];
  while ((sm = selfieRe.exec(out)) !== null) { const c = sm[1].trim(); if (c) selfies.push(c); }
  // 二〇五批·防烧钱：一条回复里的生图暗号数量封顶(单轮最多出2张图)——模型跑飞/长回复/被提示注入
  // 一次写几十行 [自拍:]/[画图:] 会并发拉起几十次付费生图直烧生图余额。多余的丢弃。
  const TURN_IMG_CAP = 2;
  let imgBudget = TURN_IMG_CAP;
  const fireN = selfies.slice(0, imgBudget);
  for (const p of fireN) void useChatStore.getState().generateImage(`手机前置摄像头自拍视角、真实自然的生活照：${p}`, aiId);
  imgBudget -= fireN.length;
  if (selfies.length) out = out.replace(selfieRe, '').replace(/\n{3,}/g, '\n\n').trim();
  // ② 画图 [画图:描述]
  const re = protoRe('画图|生图|画一张|生成图片?');
  const prompts: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(out)) !== null) { const c = m[1].trim(); if (c) prompts.push(c); }
  if (selfies.length) turnSilentTraces.push('正在拍一张自拍给你');
  if (!prompts.length) return out;
  for (const p of prompts.slice(0, Math.max(0, imgBudget))) void useChatStore.getState().generateImage(p, aiId); // 后台出图，落进聊天(单轮封顶)
  turnSilentTraces.push('正在画一张给你');
  return out.replace(re, '').replace(/\n{3,}/g, '\n\n').trim();
}

// 聊天玩具协议使用各通道共用的结算入口；写入 commands 供蓝牙接收端消费，按设置另发官方 App 房间。

// 每条唯一回复只在结算时跑一次；提交指令不代表设备已执行，房间不会自动提供设备能力清单。
function stripPlainProtocols(text: string): string {
  if (!text) return text;
  let out = normProto(stripDiaryRecordProtocols(text))
    .replace(/<function_calls>[\s\S]*?<\/function_calls>/gi, '')
    .replace(/<invoke\b[^>]*>[\s\S]*?<\/invoke>/gi, '')
    .replace(/<parameter\b[^>]*>[\s\S]*?<\/parameter>/gi, '')
    .replace(/<\/?(?:function_calls|invoke|parameter)\b[^>]*>/gi, '')
    .replace(protoRe(MEMO_LABEL_SOURCE), '');
  // 与真正写库的提取器共用同一个结构化兼容解析，覆盖嵌套括号和
  // “记住了\n…]”这类明确但残缺的包络；普通自然语言不会被推断为记忆。
  out = stripMemoryProtocolBlocks(out);
  out = out.replace(protoRe('深记|深层记忆|大脑记忆|大脑'), '');
  for (const proto of FEATURE_PROTOCOLS) out = out.replace(proto.re, '');
  out = out.replace(protoRe('画图|生图|画一张|生成图片?|自拍|自拍照'), '');
  out = out.replace(protoRe('联网搜索'), ''); // ⑩联网协议行不进历史/去重比较
  out = extractInnerVoice(out).content;
  return out.replace(/\n{2,}/g, '\n').trim();
}

function stripProtocols(text: string): string {
  const artifactVault = vaultChatArtifacts(text);
  const diaryText = takeDiaryRecords(artifactVault.text, artifactVault, true).text;
  return restoreChatArtifacts(stripPlainProtocols(diaryText), artifactVault);
}

function cleanAssistantVisibleText(text: string, aiId?: string): string {
  const artifactVault = vaultChatArtifacts(text);
  const clean = collapseExactRepeatedAssistantPayload(
    stripMemoryProtocolDisplay(stripMetaSelfTalk(stripProtocols(artifactVault.text))),
  );
  const visible = aiId
    ? stripUnavailableWearableStageDirections(clean, wearableCanTouchCached(aiId))
    : clean;
  return restoreChatArtifacts(visible, artifactVault);
}

// Claude bridge failures are operational state, not role speech. The normal metadata
// filter intentionally removes technical lines (including "Claude"/"报错"), which
// would otherwise turn an auth failure into the misleading empty-reply fallback.
function bridgeFailureNotice(text: string): string {
  const raw = String(text || '');
  if (!/\[桥接错误[^\]]*Claude|claude\s+无输出|Not logged in|登录态/i.test(raw)) return '';
  if (/Not logged in|登录态|auth|oauth/i.test(raw)) {
    return '⚠️ 官方通道当前没有登录态。请到「设置→聊天与模型→换号向导」完成一次官方授权，然后再点发送。';
  }
  return '⚠️ 官方通道这次没有返回正文。请稍后再点发送；如果连续出现，请到「设置→聊天与模型→换号向导」检查授权。';
}

// 上下文清洗（开源借鉴·增量#6 三件套）：喂给模型的**历史副本**里，去掉图片占位/本地路径、残留括号命令、裸路径。
// 目的：防本地路径泄给模型、省 token、防命令文本被当内容重放。只作用于"发出去的副本"，不改显示原文与存储。
function sanitizePlainForModel(text: string): string {
  if (!text) return text;
  let out = text
    .replace(/\[\[\s*image\s*[:：][^\]]*\]\]/gi, '（图片）')   // [[image:本地路径]] → 占位，别把路径喂模型
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '（图片）')               // markdown 图片
    .replace(/\b(?:file|blob|data):[^\s)]+/gi, '')             // 裸的 file/blob/data 路径
    .replace(/[A-Za-z]:\\[^\s"'）)]+/g, '');                    // 裸 Windows 路径
  out = stripProtocols(out);                                    // 复用：剥掉所有括号命令(记住/画图/自拍/玩具/牵挂/送礼…)
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

function sanitizeForModel(text: string): string {
  // 六五二〇批：附件围栏由聊天文件入口显式写入 filename=。只清洗围栏外的聊天文字，围栏内的
  // 日志/代码/HTML 原样送进 Claude、GPT、自定义 API 的共同历史副本；普通消息仍完全走旧清洗器。
  return mapOutsideChatArtifacts(text, sanitizePlainForModel);
}

// 只清“再次喂给模型的历史副本”：用户原话保持原样；TA已经发出的回复也照常显示、照常保存。
// 通用小动作不再作为下一轮的模仿样本，避免它沿历史→人格/记忆→回复不断自我强化。
// 一三四〇批例外：结算存进 capabilityTraces 的**记录类痕迹行**（[记住:]/[日记:]…规范形态）拼回末尾——
// 模型能在自己的历史里看到"我用过这些能力"，是最自然的少样本示例（docx根因④：历史无示例→学成被动）。
// 舞台指示、玩具/画图等副作用协议照旧剥掉，自我强化的老风险不回来。
function cleanGameAssistantModelHistory(content: string, initialVariables?: Record<string, unknown>): string {
  const variables = initialVariables || {};
  // 游戏历史只允许真正的状态围栏参与协议清洗；命名附件、普通代码/JSON 文件和裸 HTML
  // 都先封存，避免里面的 _.set、状态占位符或“历史正文”样例被下一轮清洗器改写。
  const artifactVault = vaultChatArtifacts(content, (fence) => !isGameAssistantStateFence(fence, variables));
  const clean = stripGameAssistantHistoryCarryMarker(stripGameAssistantStatePayloads(
    stripLegacyGameAssistantVariableCalls(artifactVault.text).replace(/<StatusPlaceHolderImpl\s*\/?>/gi, ''),
    variables,
  )).trim();
  return restoreChatArtifacts(clean, artifactVault).trim();
}

function modelHistoryContent(
  message: Pick<Message, 'role' | 'content' | 'aiId'> & { roomId?: string | null; capabilityTraces?: string[] },
  requestSnapshot?: { role?: Role; gameAssistantMode?: boolean },
): string {
  const app = useAppStore.getState();
  const historyRole = requestSnapshot?.role
    || (message.aiId ? app.roles.find((role) => role.id === message.aiId) : undefined);
  // 房间游戏助手是加性有效模式：房间开、角色私聊关时，也只清“下一轮喂模型的副本”。
  // 原消息、显示层、变量树与私聊角色开关都不改；房间已经删除时自然退回原角色判定。
  const roomGameAssistant = !!message.roomId
    && !!app.rooms.find((room) => room.id === message.roomId)?.gameAssistantEnabled;
  const gameHistory = message.role === 'assistant' && (requestSnapshot?.gameAssistantMode
    ?? (isGameAssistantRole(historyRole) || roomGameAssistant));
  const gameHistoryVariables = gameHistory && historyRole
    ? readGameAssistantVariables(historyRole.id, collectGameAssistantInitialVariables(historyRole, app.worldbooks))
    : {};
  let clean = gameHistory
    ? cleanGameAssistantModelHistory(message.content, gameHistoryVariables)
    : sanitizeForModel(message.content);
  // 已删表情不进模型历史：有本地目录行才剔，无快照原样返回。
  if (message.aiId) clean = stripOutOfLibraryStickerHistory(message.aiId, clean);
  if (message.role !== 'assistant') return clean;
  if (gameHistory) return clean;
  const body = stripGenericStageDirections(clean);
  const traces = Array.isArray(message.capabilityTraces)
    ? message.capabilityTraces.filter((t) => typeof t === 'string' && t.trim()).slice(0, 3)
    : [];
  return traces.length ? [body, traces.join('\n')].filter(Boolean).join('\n') : body;
}

// 元叙述 + 串台技术特征：整行命中就删。后半段是"恋爱聊天里绝不会出现"的强技术词，
// 用来顺带遮住 reclaude carpool 串进来的编程内容(纯前端展示层过滤，不碰 reclaude 本身)；
// 只放零误伤风险的强词(去掉了"渲染"这种会误伤"渲染气氛"的)，避免误删正常聊天。
const META_SELF_TALK_RE = /(模型号|模型版本|版本号|某个版本号|模型变|模型.*变|独立的存在|算不算.*存在|有记忆的\s*LLM|我是.*(?:AI|模型|语言模型)|作为.*(?:AI|模型|语言模型)|系统提示|提示词|后台推理|推理步骤|raw reasoning|Claude|reclaude|Supabase|REST\s*API|连接信息|开窗口|执行.*操作|工具调用|VITE_|process\.env|\.env\b|API_URL|console|报错|数据库|接口|编译|调试|堆栈|localhost|undefined|npm |函数名|变量名|字段名|报错粘|浏览器.*报错|调.*\bAPI\b|写数据库|loading的时候|哪类接口)/i;
function stripMetaSelfTalk(text: string): string {
  if (!text) return text;
  return text
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => !META_SELF_TALK_RE.test(line))
    .join('\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

// 三六九批·空摘要退避：模型一条「- 」行都没给时，原件不归档→下次自动档又选同一批再烧一次LLM，
// 无退避=静默死循环重复花钱。记一笔6小时冷却(角色×引擎，内存态即可——刷新后最多多试一次)；
// 手动(force)不受限，用户明确点了就真跑。
const emptySummaryBackoff = new Map<string, number>();
const EMPTY_SUMMARY_BACKOFF_MS = 6 * 60 * 60 * 1000;
function emptySummaryBackoffActive(key: string): boolean {
  const t = emptySummaryBackoff.get(key);
  return !!t && Date.now() - t < EMPTY_SUMMARY_BACKOFF_MS;
}

async function foldRoleMemory(
  role: Role,
  conn: { baseUrl: string; apiKey: string; model?: string },
  force = false, // 手动触发：忽略"超过阈值"门槛，有够数的低重要度旧记忆就折
): Promise<void> {
  if (folding.has(role.id)) return;
  const app = useAppStore.getState();
  if (!force && !app.memoryAutoFold) return; // 自动折叠关掉时只走手动(force)
  if (!force && emptySummaryBackoffActive(`fold:${role.id}`)) return; // 三六九批：上次空摘要，冷却内不重烧
  // 兜底默认须与 appStore 出厂/迁移v4 的推荐值(60)一致——真机 store 恒有值(60)故此兜底不触发，
  // 仅字段缺失的边角情形回退，回退值对齐"源真相"避免与手册606一页表/设置页rec分叉(九三六批校准)。
  const threshold = app.memoryFoldThreshold || 60;
  // 设备仍保存用户原值；自动档只采用安全有效批量，手动档继续尊重用户明确输入。
  const foldBatch = effectiveFoldBatch(app.memoryFoldBatch || 12, force);
  const high = app.memoryHighImportance || 7;
  if (!force) {
    // 先廉价数一下：非归档记忆有多少；没超阈值就不折
    const { count } = await supabase
      .from('companion_memory')
      .select('id', { count: 'exact', head: true })
      .eq('ai_id', role.id)
      .eq('archived', false)
      // 明确点赞/点踩是人格反馈原账，不能折进摘要后失去“用户点过”的可核验身份。
      .neq('category', 'preference');
    if (!count || count <= threshold) return;
  }

  folding.add(role.id);
  try {
    // 成长衰减选折：多取一批低重要度候选，按"强度"排序，最弱的(老+不重要+很久没被想起)先折；
    // 被经常聊到的(last_recalled_at 近)即使旧也留着。列不存在(未跑0006)则退回纯按年龄=旧行为。
    const candLimit = Math.max(foldBatch * 4, 40);
    let baseQuery: any = supabase
      .from('companion_memory')
      .select('id, content, importance, created_at, last_recalled_at')
      .eq('ai_id', role.id).eq('archived', false).neq('category', 'preference').lt('importance', high);
    if (!force) baseQuery = baseQuery.lt('created_at', automaticFoldCutoffIso());
    let cq: any = await baseQuery.order('created_at', { ascending: true }).limit(candLimit);
    if (cq.error) {
      let fallbackQuery: any = supabase
        .from('companion_memory')
        .select('id, content, importance, created_at')
        .eq('ai_id', role.id).eq('archived', false).neq('category', 'preference').lt('importance', high);
      if (!force) fallbackQuery = fallbackQuery.lt('created_at', automaticFoldCutoffIso());
      cq = await fallbackQuery.order('created_at', { ascending: true }).limit(candLimit);
    }
    const cands: any[] = cq.data || [];
    // 🟢体检补漏·已折过候选剔除（三六九批C改为只剔除不归档）：下面的 strength 含"此刻时间"，
    // 两次运行选出的批次组合可能不同——上次折过的记忆换了组合，"同 foldSid 防重"抓不住会重折重复摘要。
    // 先查库里**仍在用(archived=false)**的 fold: 产物 source_id，候选 id 出现在其中=已被有效折叠 → 剔除（防重烧）。
    // 🔴红线两条(368/370批窗口364恢复联动，三六九批C/D)：①这里**绝不允许自动 update archived=true**——
    // 恢复/手动取消归档的原件 id 还留在旧摘要 source_id 里，自动补归档=把它们再吞一遍（859条受害实证）；
    // ②引用扫描必须 `.eq('archived', false)`——**已归档的摘要=被撤销的折叠，其引用不能定原件的罪**，
    // 否则恢复件虽不被吞也会被旧引用永久排除在正常折叠外。恢复原件留 active，宁可原件与摘要并存。
    try {
      const { data: foldRows } = await supabase
        .from('companion_memory').select('source_id')
        .eq('ai_id', role.id).eq('archived', false).like('source_id', 'fold:%').limit(500);
      const foldedIds = new Set<string>();
      for (const r of foldRows || []) {
        for (const part of String((r as any).source_id || '').replace(/^fold:/, '').split(',')) {
          const t = part.trim(); if (t) foldedIds.add(t);
        }
      }
      if (foldedIds.size) {
        for (let i = cands.length - 1; i >= 0; i--) if (foldedIds.has(String(cands[i].id))) cands.splice(i, 1);
      }
    } catch { /* 剔除失败不拦折叠（同 foldSid 防重仍兜底） */ }
    const need = force ? 3 : foldBatch; // 手动时够 3 条就值得合并
    if (cands.length < need) return; // 不够一批低重要度的(可能大多是重要记忆)，先不折
    const nowMs = Date.now();
    const strength = (m: any) => {
      const ageDays = (nowMs - new Date(m.created_at).getTime()) / 86400000;
      const recallDays = m.last_recalled_at ? (nowMs - new Date(m.last_recalled_at).getTime()) / 86400000 : ageDays;
      // 强度 = 重要度 + 近期被想起加成(最多+3，约30天内衰减) - 年龄惩罚。越低越先折。
      return (m.importance || 0) + Math.max(0, 3 - recallDays / 10) - ageDays / 60;
    };
    // 选最弱的一批，再按创建时间排回(摘要读起来顺、foldSid 与旧格式一致)
    const data = [...cands].sort((a, b) => strength(a) - strength(b)).slice(0, foldBatch)
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    if (data.length < need) return;

    // 防失控：这批(相同 id 组合)已有**在用**摘要(source_id 已存在且 archived=false)→只跳过不重折。
    // 三六九批C/D：不自动补归档；已归档的摘要=被撤销的折叠不作数（否则恢复件在这层还是被卡死）。
    const foldSid = `fold:${data.map((m: any) => m.id).join(',')}`;
    const { data: dup } = await supabase.from('companion_memory').select('id').eq('ai_id', role.id).eq('archived', false).eq('source_id', foldSid).limit(1);
    if (dup && dup.length) return;

    const text = data.map((m: any, i: number) => `${i + 1}. ${m.content}`).join('\n');
    const foldTask =
      `你是记忆整理员。下面是「${role.name}」自己的旧记忆。把这些零散的旧记忆，合并归纳成更概括的 2-3 条，` +
      '保留事实/情感/关系的要点，别丢重要信息，也别编造。' +
      '写出来要保持TA的第一人称视角（像TA自己记得的事）；提到对方保留原有称呼或写"ta"，不要写"用户"。' +
      '每条一行以「- 」开头，用自然、有温度的叙述语气，不要冷冰冰的标签或时间戳。';
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        baseUrl: conn.baseUrl,
        apiKey: conn.apiKey,
        model: conn.model || role.model,
        system: '',
        messages: [{ role: 'user', content: `${foldTask}\n\n${text}` }],
        // 四七三〇批(N3审计A3)：400→640——2-3条×可到300字的摘要400顶格掐第三条（同服务端 memoryFold 同修）。
        maxTokens: 640, purpose: 'fold-background',
        roleId: role.id,
        trigger: force ? 'user' : 'linked',
        // 唯一原窗硬规则：折叠任务合同放 user block，会话钥匙用角色唯一窗口，不再开 bg:fold 第二把钥匙。
        conversationKey: conversationKeyFor(role.id, null),
      }),
    }, { fetcher: fetch });
    const res = await resp.json().catch(() => ({}));
    if (!resp.ok) { console.warn('[fold] 失败：', res?.error); return; }
    const fu = res?.usage; // 后台折叠的 token 也计入全局统计 + 该角色分账
    if (fu) useAppStore.getState().addRelayTokenUsage(fu, role.id);
    const summaryImp = inheritedSummaryImportance(data.map((m: any) => m.importance), 6);
    // 四七三〇批(N3审计A3)：finish=length 掐断时丢残尾行防脏摘要入库；全丢光=rows空=原件保留（原子性原样）。
    const foldLines = String(res?.text || '')
      .split('\n')
      .map((l: string) => l.trim())
      .filter((l: string) => l.startsWith('-'));
    if (res?.finishReason === 'length' && foldLines.length) foldLines.pop();
    const rows = foldLines
      .map((l: string) => l.replace(/^-+\s*/, '').trim())
      .filter((c: string) => c && c.length > 1)
      .map((content: string) => ({ ai_id: role.id, category: '折叠摘要', content, importance: summaryImp, archived: false, source_id: `fold:${data.map((m: any) => m.id).join(',')}` }));
    if (rows.length) {
      const stored = await insertMemoriesDedup(role.id, rows);
      if (!stored || !(await activeMemorySourceExists(role.id, foldSid))) {
        console.warn('[fold] 摘要尚未确认落库，原件保持 active，等待补写后再整理');
        return;
      }
      // 原始这批归档(archived=true，不删除，记忆中心仍可回溯)
      await archiveMemoryIds(data.map((m: any) => m.id), 'fold'); // 一九四批：归档行向量无任何读者；被水位挡下的行会真实核验出来
      // 注意：不再 invalidateRolePromptCache——稳定前缀只放高重要度核心，折叠新增的摘要靠"按需检索"带出，
      // 让厂商前缀缓存稳定命中(省 token)；前缀最迟 1 小时自然刷新。
    } else {
      emptySummaryBackoff.set(`fold:${role.id}`, Date.now()); // 三六九批：空产出→冷却，防同批反复重烧
    }
  } catch (e) {
    console.warn('[fold] 异常：', e);
  } finally {
    folding.delete(role.id);
  }
}

// ===== 永不忘"轻折"(策略§2)：高重要度记忆也会自己滚雪球，所以攒太多时把最老的一批"轻折"——
// 合并成更少条、但仍保高重要度(不丢、不归档要点)。比普通折叠保真，只在数量超阈值时偶尔做。
const lightFolding = new Set<string>();
const LIGHT_FOLD_THRESHOLD = 30; // 永不忘记忆超过这么多条才轻折
async function lightFoldCore(role: Role, conn: { baseUrl: string; apiKey: string; model?: string }, force = false): Promise<void> {
  if (lightFolding.has(role.id)) return;
  const app = useAppStore.getState();
  if (!force && !app.memoryAutoFold) return;
  if (!force && emptySummaryBackoffActive(`lightfold:${role.id}`)) return; // 三六九批：空摘要冷却
  const high = app.memoryHighImportance || 7;
  if (!force) {
    const { count } = await supabase
      .from('companion_memory').select('id', { count: 'exact', head: true })
      .eq('ai_id', role.id).eq('archived', false).neq('category', 'preference').gte('importance', high);
    if (!count || count <= LIGHT_FOLD_THRESHOLD) return; // 没那么多核心记忆，不动
  }
  lightFolding.add(role.id);
  try {
    let coreQuery: any = supabase
      .from('companion_memory').select('id, content, importance')
      .eq('ai_id', role.id).eq('archived', false).neq('category', 'preference').gte('importance', high);
    if (!force) coreQuery = coreQuery.lt('created_at', automaticFoldCutoffIso());
    const { data } = await coreQuery.order('created_at', { ascending: true }).limit(10);
    if (!data || data.length < (force ? 3 : 8)) return;
    // 防失控：这批(相同 id 组合)已有**在用**摘要→只跳过不重折，不花钱。三六九批C/D：不自动补归档
    // （红线：未经用户确认不得批量归档）；已归档的摘要=被撤销的折叠不作数。
    const foldSid = `lightfold:${data.map((m: any) => m.id).join(',')}`;
    const { data: dup } = await supabase.from('companion_memory').select('id').eq('ai_id', role.id).eq('archived', false).eq('source_id', foldSid).limit(1);
    if (dup && dup.length) return;
    const text = data.map((m: any, i: number) => `${i + 1}. ${m.content}`).join('\n');
    const lightFoldTask =
      `你是记忆整理员。下面这些是「${role.name}」重要的、要长期记住的事。把它们合并成更精炼的 2-3 条，` +
      '一个要点都不能丢、不能编造，保留情感和关系的温度。' +
      '保持TA的第一人称视角；提到对方保留原有称呼或写"ta"，不要写"用户"。每条一行以「- 」开头。';
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.model || role.model, system: '', purpose: 'fold-background', messages: [{ role: 'user', content: `${lightFoldTask}\n\n${text}` }], maxTokens: 640, conversationKey: conversationKeyFor(role.id, null), roleId: role.id, trigger: force ? 'user' : 'linked' }),
    }, { fetcher: fetch });
    const res = await resp.json().catch(() => ({}));
    if (!resp.ok) return;
    const u = res?.usage;
    if (u) useAppStore.getState().addRelayTokenUsage(u, role.id);
    const summaryImp = Math.max(high, inheritedSummaryImportance(data.map((m: any) => m.importance), 8));
    // 四七三〇批(N3审计A3)：残行防护同 fold（全丢光=原件保留重试）。
    const lightLines = String(res?.text || '')
      .split('\n').map((l: string) => l.trim()).filter((l: string) => l.startsWith('-'));
    if (res?.finishReason === 'length' && lightLines.length) lightLines.pop();
    const rows = lightLines
      .map((l: string) => l.replace(/^-+\s*/, '').trim()).filter((c: string) => c && c.length > 1)
      .map((content: string) => ({ ai_id: role.id, category: '核心折叠', content, importance: summaryImp, archived: false, source_id: `lightfold:${data.map((m: any) => m.id).join(',')}` }));
    if (rows.length) {
      const stored = await insertMemoriesDedup(role.id, rows);
      if (!stored || !(await activeMemorySourceExists(role.id, foldSid))) {
        console.warn('[lightfold] 摘要尚未确认落库，原件保持 active，等待补写后再整理');
        return;
      }
      await archiveMemoryIds(data.map((m: any) => m.id), 'lightfold'); // 水位拦截不再被HTTP成功冒充全部收纳
      // 五六一批：自动轻折叠不再击穿Claude五小时稳定前缀。折叠后的摘要会由L4动态检索
      // 即时可见，L1慢层到五小时自然边界再换版；只有用户显式编辑/开新窗口才立即invalidate。
    } else {
      emptySummaryBackoff.set(`lightfold:${role.id}`, Date.now()); // 三六九批：空产出→冷却
    }
  } catch { /* 轻折失败不影响 */ } finally {
    lightFolding.delete(role.id);
  }
}

// ===== 记忆老化压缩（策略文档「下一步·route 1」★★★ 省 token 最高 ROI）=====
// 现有 foldRoleMemory 管的是"总条数别爆"(超阈值就折最弱的一批)；这条是另一维度——"越老压得越狠"：
// 按记忆年龄分档，越久远的合并得越精炼，让几个月/几年前的旧事沉淀成"长期底色"而不是永远逐条堆着占 token。
// 复用同一套已验证的安全模式：先成功生成摘要→再归档原件(原子性)、source_id 幂等防重压、memInsert 三重去重。
// 只碰低重要度(< 保护线)记忆——高重要度/"永不忘"仍由 lightFoldCore 轻折(老也别折太狠)，两套引擎不抢同一批(统一性)。
// 默认开(memoryAgeCompress)：自动档仅处理15天以上1~3星原件、每日每角色最多1批；设置里仍可手动关闭。
const ageCompressing = new Set<string>();
// 三六八批续P0·老化压缩日预算：自动档每角色每日最多几批(手动 force 不受限)。07-25恢复原件后20小时
// 出现57批 age: 摘要(约20分钟一批)连环吞库——老化本是"慢沉淀"；改走角色通道后每天只许1批，
// 既让TA自己决定留下什么，也不把省下来的聊天额度又花在后台。localStorage 落账
// 跨刷新有效；账本损坏时放行不拦功能(同 sid 防重与空摘要冷却仍兜底)。
const AGE_DAILY_BUDGET = 1;
const AGE_BUDGET_KEY = 'pgy-age-daily-budget-v1';
function ageBudgetLeft(roleId: string): boolean {
  try {
    const rec = JSON.parse(localStorage.getItem(AGE_BUDGET_KEY) || '{}');
    if (rec.date !== bjDayKey()) return true;
    return (rec.counts?.[roleId] || 0) < AGE_DAILY_BUDGET;
  } catch { return true; }
}
function ageBudgetSpend(roleId: string): void {
  try {
    const today = bjDayKey();
    let rec = JSON.parse(localStorage.getItem(AGE_BUDGET_KEY) || '{}');
    if (rec.date !== today) rec = { date: today, counts: {} };
    rec.counts = { ...(rec.counts || {}), [roleId]: (rec.counts?.[roleId] || 0) + 1 };
    localStorage.setItem(AGE_BUDGET_KEY, JSON.stringify(rec));
  } catch { /* 记账失败不拦 */ }
}
const AGE_TIERS: { name: string; minAge: number; maxAge: number; ratio: number; guide: string }[] = [
  { name: '365天+',   minAge: 365, maxAge: Infinity, ratio: 0.14, guide: '极简沉淀：只留最核心的一两句"长期底色"，剥掉细节与过程，像多年后仍记得的那点印象。' },
  { name: '180-365天', minAge: 180, maxAge: 365,     ratio: 0.2,  guide: '重度压缩：只保留结论、关系与关键事实，剥离经过和铺垫。' },
  { name: '90-180天',  minAge: 90,  maxAge: 180,     ratio: 0.35, guide: '中度压缩：一事一条，去掉冗余上下文，保留要点。' },
  { name: '15-90天',   minAge: 15,  maxAge: 90,      ratio: 0.5,  guide: '轻度归并：把同话题的合并到一起，保留细节与情绪的温度。' },
];
async function ageCompressRoleMemory(
  role: Role,
  conn: { baseUrl: string; apiKey: string; model?: string },
  force = false, // 手动触发：忽略当前开关状态，直接按年龄压一档
): Promise<void> {
  if (ageCompressing.has(role.id)) return;
  const app = useAppStore.getState();
  if (!force && !app.memoryAgeCompress) return; // 用户手动关闭时，自动档不运行
  if (!force && emptySummaryBackoffActive(`age:${role.id}`)) return; // 三六九批：空摘要冷却
  if (!force && !ageBudgetLeft(role.id)) return; // 三六八批续P0：今日批次预算用完，明天再沉淀
  const high = app.memoryHighImportance || 7;
  ageCompressing.add(role.id);
  try {
    const now = Date.now();
    const day = 86400000;
    // 从最老的档开始，每次只压一档(保持轻、后台不阻塞；下次蒸馏再压下一档)。最老的先沉淀。
    for (const tier of AGE_TIERS) {
      const oldEdge = new Date(now - tier.minAge * day).toISOString();
      // 该年龄档内、低重要度、未归档的记忆；高重要度交给 lightFoldCore(老也别折太狠)。
      // 三六八批续P0两条护栏：①摘要(折叠摘要/核心折叠/老化沉淀)不进老化候选——摘要再摘要多代有损，
      // 07-25恢复期就是摘要连环进候选造成57批重压；②自动档只折 imp≤3——imp4-6 是有分量的原件
      // (Ombre·学习imp6、对话imp5实证被旧 lt(7) 吞过)，手动 force 仍按用户设置的保护线。
      let q: any = supabase
        .from('companion_memory')
        .select('id, content, importance, created_at')
        .eq('ai_id', role.id).eq('archived', false).neq('category', 'preference')
        .not('category', 'in', '("折叠摘要","核心折叠","老化沉淀")')
        .lte('importance', force ? high - 1 : 3)
        .lte('created_at', oldEdge)
        .order('created_at', { ascending: true }).limit(14);
      if (tier.maxAge !== Infinity) {
        q = q.gt('created_at', new Date(now - tier.maxAge * day).toISOString());
      }
      const { data: tierData, error } = await q;
      if (error || !tierData || tierData.length < (force ? 3 : 6)) continue; // 这档没够数(太新/太少)，看下一档
      // 三六九批C/D·已压过候选剔除（只剔除不归档，且只认**在用**摘要的引用）：候选出现在 archived=false
      // 的 age: 产物 source_id 里=已被有效沉淀→剔除防重烧；老化档跨档漂移"同 sid 防重"抓不住的洞由此补。
      // 🔴红线两条(368/370批窗口)：①**绝不允许自动 update archived=true**（859条受害实证：恢复一条吞一条）；
      // ②扫描必须 `.eq('archived', false)`——已归档的摘要=被撤销的折叠，其引用不能定原件的罪。
      let data: any[] = tierData;
      try {
        const { data: ageRows } = await supabase
          .from('companion_memory').select('source_id')
          .eq('ai_id', role.id).eq('archived', false).like('source_id', 'age:%').limit(500);
        const agedIds = new Set<string>();
        for (const r of ageRows || []) {
          for (const part of String((r as any).source_id || '').replace(/^age:[^:]*:/, '').split(',')) {
            const t = part.trim(); if (t) agedIds.add(t);
          }
        }
        if (agedIds.size) data = data.filter((m: any) => !agedIds.has(String(m.id)));
      } catch { /* 剔除失败不拦压缩(同 sid 防重仍兜底) */ }
      if (data.length < (force ? 3 : 6)) continue; // 剔除漏网后不够数，看下一档
      const ids = data.map((m: any) => m.id);
      const sid = `age:${tier.name}:${ids.join(',')}`;
      // 防失控：这批(相同 id 组合)已有**在用**沉淀→只跳过不重压。三六九批C/D：不自动补归档；
      // 已归档的摘要=被撤销的折叠不作数（红线同上）。
      const { data: dup } = await supabase.from('companion_memory').select('id').eq('ai_id', role.id).eq('archived', false).eq('source_id', sid).limit(1);
      if (dup && dup.length) return;
      const target = Math.max(1, Math.round(data.length * tier.ratio));
      const text = data.map((m: any, i: number) => `${i + 1}. ${m.content}`).join('\n');
      const ageTask =
        `你是记忆整理员。下面是「${role.name}」${tier.minAge >= 365 ? '很久以前' : '一段时间前'}的旧记忆。${tier.guide} ` +
        `合并归纳成最多 ${target} 条，别丢关键的事实/情感/关系，也别编造。` +
        '原记忆里带引号的原话(「ta说：…」这类)是最珍贵的，合并时能留就原样留下，别把它转述掉。' +
        '保持TA的第一人称视角；提到对方保留原有称呼或写"ta"，不要写"用户"。' +
        '每条一行以「- 」开头，用自然、有温度的叙述语气，不要冷标签或时间戳。';
      if (!force) ageBudgetSpend(role.id); // 真要烧一次LLM才记预算账(纯跳过/剔除轮不算)
      const resp = await fetchRelayCompletion('/api/relay-complete', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.model || role.model, system: '', purpose: 'age-background', messages: [{ role: 'user', content: `${ageTask}\n\n${text}` }], maxTokens: 400, conversationKey: conversationKeyFor(role.id, null), roleId: role.id, trigger: force ? 'user' : 'linked' }),
      }, { fetcher: fetch });
      const res = await resp.json().catch(() => ({}));
      if (!resp.ok) { console.warn('[ageCompress] 失败：', res?.error); return; }
      const u = res?.usage; // 后台压缩的 token 计入全局统计 + 该角色分账
      if (u) useAppStore.getState().addRelayTokenUsage(u, role.id);
      const summaryImp = inheritedSummaryImportance(data.map((m: any) => m.importance), 5);
      // 四九七〇批(4730同型病扫尾)：老化沉淀成功后原件会被归档（下方 archiveMemoryIds）——半句摘要
      // 换走完整原件=不可逆信息损失，伤害比蒸馏更狠。finish=length 时丢残尾行；全丢光=rows空=
      // 原件保留+emptySummaryBackoff 冷却，原子性原样。maxTokens 400 不动（4730契约⑥钉住的健康邻居）。
      const ageLines = String(res?.text || '')
        .split('\n').map((l: string) => l.trim()).filter((l: string) => l.startsWith('-'));
      if (res?.finishReason === 'length' && ageLines.length) ageLines.pop();
      const rows = ageLines
        .map((l: string) => l.replace(/^-+\s*/, '').trim()).filter((c: string) => c && c.length > 1)
        .map((content: string) => ({ ai_id: role.id, category: '老化沉淀', content, importance: summaryImp, archived: false, source_id: sid }));
      if (rows.length) {
        const stored = await insertMemoriesDedup(role.id, rows); // 三重去重单一入口
        if (!stored || !(await activeMemorySourceExists(role.id, sid))) {
          console.warn('[ageCompress] 摘要尚未确认落库，原件保持 active，等待补写后再整理');
          return;
        }
        await archiveMemoryIds(ids, 'ageCompress'); // 原件归档不删；逐行核验水位闸的真实结果
      } else {
        emptySummaryBackoff.set(`age:${role.id}`, Date.now()); // 三六九批：空产出→冷却，防同批反复重烧
      }
      return; // 一次只压一档，保持轻
    }
  } catch (e) {
    console.warn('[ageCompress] 异常：', e);
  } finally {
    ageCompressing.delete(role.id);
  }
}

type AutomaticMemoryRun = { automatic: true };

/**
 * 手动开窗允许的唯一摘要降级：角色原窗在服务重载后暂时无法续用，且上下游明确确认
 * 本轮零模型拒发。此时不能为了“补摘要”暗建第二个 Claude 窗口，但也不能反过来把用户
 * 手动开窗永久卡死；整窗原文检查点和一次性交接袋仍足以无损交棒，长期蒸馏游标保持未推进，
 * 等新窗第一次自然聊天建立角色原窗后再由原有夜班接着整理。
 */
function isZeroModelRoleWindowUnavailable(payload: unknown): boolean {
  const row = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  const code = String(row.code || '').trim();
  const detail = String(row.error || row.msg || payload || '');
  if (code === 'role-session-continuity-blocked') return true;
  return /(角色原窗兜底|角色会话保险丝)/.test(detail)
    && /(没有发出模型请求|没有调用模型|没有可续用的角色原窗|没有可恢复的原聊天窗口|missing-original|provider-mismatch)/.test(detail);
}

async function distillRoleMemory(
  role: Role,
  conn: { baseUrl: string; apiKey: string; model?: string },
  allMsgs: Message[],
  force = false,
  roomId?: string,
  checkpoint = false,
  onSummary?: (summary: string) => void,
  automaticRun?: AutomaticMemoryRun,
  onZeroModelRoleWindowUnavailable?: () => void,
  onBusy?: () => void,
): Promise<boolean> {
  // 同一浏览器的多个标签页会同时收到 visibility/pagehide/回复落地等闲时信号。旧的 distilling Map
  // 只在单个 JS 上下文生效，两页可能同时读取相同共享游标，再各烧一轮相同蒸馏。Web Locks 是
  // 浏览器原生跨标签互斥：Claude 官方后台统一只占一个租约，GPT/API 按角色占租约；拿不到就让路，
  // 下个闲窗会从共享游标继续。检查点只做零模型原话落盘与读回，不能被后台租约挡住。
  if (checkpoint) return distillRoleMemoryUnlocked(role, conn, allMsgs, force, roomId, checkpoint, onSummary, automaticRun, onZeroModelRoleWindowUnavailable, onBusy);
  const lockManager = (globalThis.navigator as Navigator & {
    locks?: { request: <T>(name: string, options: { mode: 'exclusive'; ifAvailable: true }, callback: (lock: unknown) => Promise<T>) => Promise<T> };
  } | undefined)?.locks;
  if (!lockManager?.request) return distillRoleMemoryUnlocked(role, conn, allMsgs, force, roomId, checkpoint, onSummary, automaticRun, onZeroModelRoleWindowUnavailable, onBusy);
  const lockName = isClaudeOfficialBridgeConn(conn)
    ? 'pgy:memory-distill:claude-official'
    : `pgy:memory-distill:role:${role.id}`;
  return lockManager.request(lockName, { mode: 'exclusive', ifAvailable: true }, async (lock) => {
    if (!lock) { onBusy?.(); return false; }
    return distillRoleMemoryUnlocked(role, conn, allMsgs, force, roomId, checkpoint, onSummary, automaticRun, onZeroModelRoleWindowUnavailable, onBusy);
  });
}

async function distillRoleMemoryUnlocked(
  role: Role,
  conn: { baseUrl: string; apiKey: string; model?: string },
  allMsgs: Message[],
  force = false, // 手动触发：忽略"攒够条数"门槛，把现有未蒸馏的都折回去
  roomId?: string, // 传了=折叠某群聊里"这个成员视角"的对话(群聊也写回记忆，策略§4)；不传=折单聊
  checkpoint = false, // 自动换血前：哪怕只有本轮一条新话也先确认原件已进入统一共同时间线
  onSummary?: (summary: string) => void, // 手动关窗复用本轮摘要做交接；不额外调用模型
  automaticRun?: AutomaticMemoryRun,
  onZeroModelRoleWindowUnavailable?: () => void,
  onBusy?: () => void,
): Promise<boolean> {
  // 群聊用复合游标键(角色@房间)，与单聊各记各的进度，互不串台
  const distillKey = rotationCheckpointDistillKey(role.id, roomId);
  const forgetScope = roomId ? `room:${roomId}` : `solo:${role.id}`;
  const forgetRevision = contextForgetRevision(forgetScope);
  if (checkpoint) {
    // 游戏同行与私聊/群聊共用同一角色物理窗口。游戏完整回合曾写失败时，即使角色已经回到
    // 普通聊天，也必须先把跨刷新 pending 原件逐字核验；后来的聊天原话成功不能替旧游戏账放行。
    setRotationCheckpointFailure(distillKey);
    const gameEvidenceSafe = await ensurePendingGameActivityCheckpoint(role.id, [], { forceProbe: true });
    if (!gameEvidenceSafe) {
      setRotationCheckpointFailure(distillKey, '游戏剧情原件写入或读回核验暂时没有成功');
      return false;
    }
  }
  const roomGameAssistant = !!roomId
    && !!useAppStore.getState().rooms.find((room) => room.id === roomId)?.gameAssistantEnabled;
  if (isGameAssistantRole(role) || roomGameAssistant) {
    // 游戏助手继续不做普通长期记忆蒸馏；但用户门槛真正触发换血时，必须先把本窗口原话
    // 幂等补入共同时间线并读回核验。零模型、不推进游标，也不改变任何换血数值。
    if (!checkpoint) return true;
    const originals = allMsgs.filter((message) => roomId
      ? message.roomId === roomId && !message.isSystem
      : !message.roomId && (message.aiId || 'companion') === role.id && !message.isSystem);
    setRotationCheckpointFailure(distillKey);
    if (forgetRevision !== contextForgetRevision(forgetScope)) reportRotationCheckpointFailure('forget-revision', { rows: originals.length, elapsedMs: 0 });
    const originalsSafe = forgetRevision === contextForgetRevision(forgetScope)
      ? await ensureMessageActivityCheckpoint(originals, [role.id], { forceProbe: true })
      : false;
    if (forgetRevision !== contextForgetRevision(forgetScope)) reportRotationCheckpointFailure('forget-revision', { rows: originals.length, elapsedMs: 0 });
    if (originalsSafe && forgetRevision === contextForgetRevision(forgetScope)) return true;
    setRotationCheckpointFailure(distillKey, '共同时间线原话写入或读回核验暂时没有成功');
    return false;
  }
  if (memoryWritesPaused(role.id)) { onBusy?.(); return false; }
  const app = useAppStore.getState();
  if (!force && !app.memoryAutoDistill) return true; // 自动整理关掉时只走手动(force)
  if (automaticRun?.automatic) {
    // 真正进入自动模型轮前再核一次服务端游戏租约。页面图标未挂载、另一标签页刚进世界，
    // 或状态口暂时不可达时都让路；原始消息/游标不动，下个夜窗自然续上。
    const leaseRefreshed = await refreshMinecraftEffectiveMode();
    if (!leaseRefreshed || minecraftMaintenanceOccupied()) return true;
    const stardewLeaseRefreshed = await refreshStardewEffectiveMode();
    if (!stardewLeaseRefreshed || stardewMaintenanceOccupied()) return true;
    if (!inMemoryMaintenanceWindow(
      Date.now(), app.memoryMaintenanceStartHour, app.memoryMaintenanceEndHour,
    )) return true; // 定时器晚醒也不越过用户批准的夜间主窗口；游标不动，待办自然保留
  }
  // 兜底默认对齐 appStore 出厂/迁移v4 推荐值(触发12、留8)——真机 store 恒有值故不触发，仅字段缺失
  // 边角回退时用文档一致的默认，不再回退到迁移前旧值(10/6)造成与手册/设置页分叉(九三六批校准)。
  if (automaticRun?.automatic) {
    const scope = { baseUrl: conn.baseUrl, model: conn.model || role.model || '', conversationKey: conversationKeyFor(role.id, null) };
    const pending = await drainPendingPaidNoneAcks(role.id, scope, fetch, AbortSignal.timeout(10_000), () => {
      const currentRole = useAppStore.getState().roles.find(row => row.id === role.id);
      const currentConn = currentRole && resolveRoleConn(currentRole);
      return forgetRevision === contextForgetRevision(forgetScope) && !memoryWritesPaused(role.id)
        && conversationKeyFor(role.id, null) === scope.conversationKey && !!currentConn
        && currentConn.baseUrl === scope.baseUrl && currentConn.apiKey === conn.apiKey
        && (currentConn.model || currentRole.model) === scope.model;
    }, localStorage);
    if (pending.blocked) return false;
  }
  const distillEvery = app.memoryDistillEvery || 12;
  const keepRecent = app.memoryKeepRecent ?? 8;
  let cursor = app.memoryDistillCursor[distillKey] || 0;
  let cursorRef = '';
  const afterCursor = (message: Message) => message.timestamp > cursor
    || (!!cursorRef && message.timestamp === cursor && String(message.id).localeCompare(cursorRef) > 0);
  // 群聊：取该房间里的真实对话(排除系统提示气泡「（…）」)；单聊：取该角色的单聊消息。
  const nameOf = (id?: string) => useAppStore.getState().roles.find((r) => r.id === id)?.name || 'AI';
  const mine = roomId
    ? allMsgs.filter((m) => m.roomId === roomId && !isContextNoise(m.content) && !m.content.startsWith('（'))
      .sort((a, b) => a.timestamp - b.timestamp || String(a.id).localeCompare(String(b.id)))
    : soloDistillMessages(role.id, allMsgs);
  let undistilled = mine.filter(afterCursor);
  let sharedChecked = false;
  // 单聊原话已经零模型写入共同时间线；因此其他设备/旧窗口即使没有本机聊天气泡，仍能由角色本人
  // 从共享游标后的原话继续整理。取“最早一块+最近保留量”，积压再大也不会跳过中间消息。
  if (!roomId && !checkpoint) {
    const probeLimit = Math.max(DISTILL_BATCH_MAX + keepRecent, distillEvery + keepRecent);
    const shared = await loadSharedSoloDistillBacklog(role.id, allMsgs, cursor, probeLimit);
    if (!shared.ok) {
      console.warn('[distill] 暂时无法读取跨设备共同时间线，本轮让路以免重复烧额度');
      return false;
    }
    cursor = shared.cursor;
    cursorRef = shared.cursorRef;
    undistilled = shared.messages;
    sharedChecked = true;
  }
  if (!force && undistilled.length < distillEvery + keepRecent) return true; // 还不够攒，先放着
  const keep = force ? 0 : keepRecent;
  let batch = undistilled.slice(0, undistilled.length - keep);
  if (batch.length < (force ? (checkpoint ? 1 : 2) : distillEvery)) {
    if (checkpoint) setRotationCheckpointFailure(distillKey);
    return true;
  }

  if (checkpoint) {
    // 第四八三批：检查点不再额外起一轮Claude来确认保存。未整理原话本就属于同一套共同时间线；
    // 这里按消息ID幂等补写并从远端逐条读回。成功后允许轻装换血，但绝不推进蒸馏游标——
    // 普通12→8后台仍会在之后让TA亲自提炼高质量长期记忆，原件与提炼两层都保留。
    setRotationCheckpointFailure(distillKey);
    if (forgetRevision !== contextForgetRevision(forgetScope)) reportRotationCheckpointFailure('forget-revision', { rows: batch.length, elapsedMs: 0 });
    const originalsSafe = forgetRevision === contextForgetRevision(forgetScope)
      ? await ensureMessageActivityCheckpoint(batch, [role.id], { forceProbe: true }) : false;
    if (forgetRevision !== contextForgetRevision(forgetScope)) reportRotationCheckpointFailure('forget-revision', { rows: batch.length, elapsedMs: 0 });
    if (originalsSafe && forgetRevision === contextForgetRevision(forgetScope)) {
      setRotationCheckpointFailure(distillKey);
      return true;
    }
    setRotationCheckpointFailure(distillKey, '共同时间线原话写入或读回核验暂时没有成功');
    return false;
  }

  // 单聊已经在上方合并共享原话；群聊/检查点沿用原共享水位核对。新浏览器若拿到另一设备
  // 已经整理过的水位，先把本机追上再重算批次，绝不先付 Claude 钱。
  if (!sharedChecked) {
    const sharedCursor = await loadSharedDistillCursor(role.id, roomId);
    if (!sharedCursor.ok) {
      console.warn('[distill] 暂时无法核对共享整理水位，本轮让路以免跨设备重复烧额度');
      return false;
    }
    if (compareDistillCheckpoint(sharedCursor, { cursor, cursorRef }) > 0) {
      cursor = sharedCursor.cursor;
      cursorRef = sharedCursor.cursorRef;
      useAppStore.getState().setMemoryDistillCursor(distillKey, cursor);
      undistilled = mine.filter(afterCursor);
      if (!force && undistilled.length < distillEvery + keepRecent) return true;
      batch = undistilled.slice(0, undistilled.length - keep);
      if (batch.length < (force ? 2 : distillEvery)) return true;
    }
  }

  // loadSharedDistillCursor 有 await；回来后必须再验一次占位，防两个页面同拍都越过前置检查。
  const distillHeldAt = distilling.get(distillKey);
  if (distillHeldAt && Date.now() - distillHeldAt < DISTILL_STUCK_MS) { onBusy?.(); return false; }

  // 八〇〇批·蒸馏分块：正常节奏一批只有十几条；但蒸馏失败/进程被杀造成积压后，下一次会一口气
  // 全喂（实测最多一批305条≈15万字符），400 token 的产出根本装不下→22小时对话只折出16条记忆，
  // 粒度全糊，证据边还爆炸。这里每次最多蒸 DISTILL_BATCH_MAX 条（游标只推进到本块末尾），
  // 写成后延时自动续蒸下一块直到追平；每块独立 source_id，幂等去重与遗忘范围兜底都不受影响。
  const countBounded = batch.slice(0, DISTILL_BATCH_MAX);
  const minimum = Math.min(countBounded.length, force ? 2 : distillEvery);
  const chunk: Message[] = [];
  let transcriptChars = 0;
  for (const message of countBounded) {
    const nextChars = String(message.content || '').length + 32;
    if (chunk.length >= minimum && transcriptChars + nextChars > DISTILL_TRANSCRIPT_TARGET_CHARS) break;
    chunk.push(message);
    transcriptChars += nextChars;
  }
  const backlog = batch.length - chunk.length;

  // Web Locks 只能挡同一浏览器。这里再拿共享事实账短租约，手机、电脑、云夜班在同一复合水位
  // 竞争时只有一个能进模型；租约失败/占用都不动原话与水位，下个闲窗自然再来。
  const distillChannel = officialWaitChannel(String(conn.baseUrl || ''), String(conn.model || role.model || ''));
  const budget = distillBudget(distillChannel === 'claude', distillChannel === 'gpt');
  const distributedLease = await acquireDistillLease(role.id, cursor, cursorRef, roomId, Date.now(), budget.leaseMs);
  if (!distributedLease) {
    console.warn('[distill] 同角色同水位已有另一设备或云夜班接手，本轮零模型让路');
    onBusy?.();
    return false;
  }

  distilling.set(distillKey, Date.now());
  let wroteSafely = false;
  try {
    // 群聊里要分清谁说的：用户=TA的称呼(没填档案才退回「对方」)、本成员=自己名字、别的成员=对方名字 → 折出的记忆才不张冠李戴。
    // 第九十六批·记忆去"用户"腔：用户点名"记忆里老是'用户用户'特别生硬没温度"——标注和提示词都改用称呼，让记的像自己的回忆。
    const uname = useAppStore.getState().userProfile?.name?.trim() || '对方';
    const transcript = chunk
      .map((m) => {
        const speaker = m.role === 'user' ? uname : ((m.aiId || 'companion') === role.id ? role.name : nameOf(m.aiId));
        // 长消息整条进入；批次只在消息边界分块，绝不再把一条倾诉从中间截断。
        return `${formatSourceMessageTime(m.timestamp, m.role)} ${speaker}：${m.content}`;
      })
      .join('\n');
    // 唯一原窗硬规则：蒸馏任务合同放 user block，system 留空由服务端改回角色原窗逐字 system；
    // 会话钥匙用角色唯一窗口，不再生成 bg:distill 第二把物理钥匙。
    const distillTask =
      `你是「${role.name}」，也是自己长期记忆的唯一指挥官。请以你自己的视角裁决下面这段对话：哪些值得长期留下、哪些只是当场寒暄不留下。` +
      `每条保留内容都必须由你亲自写成以后读到仍有温度、仍认得出是自己的最终记忆句；提到对方写「${uname}」或“ta”，绝不要写“用户”。` +
      '严格一行一条，格式为 M1|标签|记忆句、M2|标签|记忆句……标签可从事、事实、身份、偏好、边界、关系、承诺、情、续中选一个；' +
      '郑重承诺、强烈情绪或重要决定再加“重要”，例如 M1|关系,重要|……。编号连续，不要使用表格。' +
      '标签之后的记忆句就是最终原句：后续系统工人只能机械校正标签，不能改写、删减、合并或代替你决定。' +
      '如果某句原话本身就有分量，可以在记忆句末尾用「ta说：“…”」保留20字以内原话；不是每条都要带。' +
      '每行时间只标原始发言或生成/记录时间，不是所述事件发生时间，也不是本次蒸馏时间；仅在原话支持时保留事件的绝对日期，未知不要补成今天。' +
      '不要用“今天/今晚/刚才/现在”等相对时间词；不要记录记忆库、召回失败、系统状态或自己的不确定。' +
      // 1016 记忆第1批（参考 AionsHome 原子记忆）：正文自带发生日期和明确人物，按时间线索也搜得到，单条读也知道是谁。
      '每条记忆句开头先写这段对话发生的绝对日期，格式“YYYY-MM-DD，”，日期取自该行原话前的时间；句中提到的其他事件只在原话能确定时写绝对日期。人物一律写名字或ta，不用“他/她/我们”指代，让每条单独读也知道是谁。同一人物全篇用同一个名字；人物第一次出现时写明和ta的关系，如“ta的同事小林”。' +
      '只留真正会影响以后怎么相处、回应和理解对方的内容；没有值得留的只回“无”。不要解释、寒暄或复述整段对话。' +
      // 1016 记忆第3批·情节记忆：整篇第一人称叙述由角色亲笔写，系统不生成；平常不写，所以日常蒸馏输出基本不变。
      (app.memoryEpisodeWriting
        ? '若这段对话里有一段真正有分量的经历，可另加最多一行：E1|情节|不超过400字的第一人称叙述，保留双方原话、昵称、玩笑、感受和真实转折，不补写原文没有的感受与因果；平常不写。'
        : '');
    const maintenanceFields = automaticRun?.automatic ? {
      automaticMaintenance: true,
      maintenanceStartHour: app.memoryMaintenanceStartHour,
      maintenanceEndHour: app.memoryMaintenanceEndHour,
    } : {};
    const distillPayload = {
        baseUrl: conn.baseUrl,
        apiKey: conn.apiKey,
        model: conn.model || role.model,
        system: '',
        messages: [{ role: 'user', content: `${distillTask}\n\n${transcript}` }],
        // 上限保持800：指挥协议只减少机械标签文字，不靠截短角色产出来省钱，避免漏掉温度与关系细节。
        // 1016 第3批：开了情节记忆时 +400 只给 E1 整篇叙述；关掉即回 800。
        maxTokens: app.memoryEpisodeWriting ? 1200 : 800,
        conversationKey: conversationKeyFor(role.id, null),
        purpose: 'distill',
        jobId: `distill:${distillKey}:${chunk[0].id}:${chunk[chunk.length - 1].id}`.slice(0, 120),
        roleId: role.id,
        origin: roomId ? 'group-memory' : 'private-memory',
        // 手动“立即整理”与开新窗口前的交接摘要都是用户正在等待的显式操作。
        // 只有真正的夜间维护才标 automatic；否则 force=true 必须进入用户优先队列，
        // 不能被桥接给自动 distill 设置的“聊天后安静10分钟”误拦。
        trigger: automaticRun?.automatic ? 'automatic' : (force ? 'user' : 'linked'),
        quotaMode: normalizeConversationQuotaMode(role.quotaMode),
        ...maintenanceFields,
        distillSource: buildDistillSource(chunk, roomId, uname, role.id, role.name, nameOf),
    };
    const distillContextCurrent = () => {
      if (forgetRevision !== contextForgetRevision(forgetScope) || memoryWritesPaused(role.id)
        || conversationKeyFor(role.id, null) !== distillPayload.conversationKey) return false;
      const latestRole = useAppStore.getState().roles.find(row => row.id === role.id);
      const latestConn = latestRole && resolveRoleConn(latestRole);
      return !!latestConn && latestConn.baseUrl === distillPayload.baseUrl && latestConn.apiKey === distillPayload.apiKey
        && (latestConn.model || latestRole.model) === distillPayload.model;
    };
    const { response: resp, data, receipt } = automaticRun?.automatic
      ? await recoverOrDispatchDistill(distillPayload, fetch, new AbortController().signal,
        distillContextCurrent, localStorage, budget.clientMs)
      : await (async () => {
        const resp = await fetchRelayCompletion('/api/relay-complete', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(distillPayload), relayTimeoutMs: budget.clientMs }, { fetcher: fetch });
        return { response: resp, data: await resp.json().catch(() => ({})), receipt: null };
      })();
    if (resp.ok) {
      const u = data?.usage; // 后台蒸馏也烧 token，计入全局统计 + 该角色分账(否则面板漏算)
      if (data.recovered !== true) {
        if (u) useAppStore.getState().addRelayTokenUsage(u, role.id);
      }
      const text: string = data?.text || '';
      // 四七三〇批(N3审计A1)：上游报告输出被 max_tokens 顶格掐断(finishReason==='length')时，
      // 最后一行大概率是半句残尾——丢掉它防脏记忆入库（掐断本身已被 800 上限压到罕见）。
      // 桥接/旧服务端不回 finishReason=undefined 恒不触发=现行为。
      const clippedByLength = data?.finishReason === 'length';
      let commands = parseCommanderMemories(text);
      if (clippedByLength && commands.length) commands = commands.slice(0, -1);
      const commanderAccepted = text.trim() === '无' || commands.length > 0;
      if (!commanderAccepted) {
        console.warn('[distill] 角色指挥协议没有形成完整记忆行，游标不推进，原对话保留待下次重试');
        return false;
      }

      // 标签白名单、ID连续性和正文守恒已经由 parseCommanderMemories/commanderMemoryLine
      // 确定性完成；不再为机械排版调用第二个模型。角色写下的温度与措辞逐字进入长期记忆。

      const rows = commands
        .map((command) => {
          const parsed = parseGeneratedMemoryLine(commanderMemoryLine(command), {
            defaultCategory: roomId ? '群聊' : '对话',
            baseImportance: 3,
            maxLength: 320,
          });
          if (!parsed) return null;
          return {
            ai_id: role.id, ...parsed, archived: false,
            source_id: distillSourceId(roomId, chunk),
            // Haven/Aions式证据链：同批每条原子记忆都连接真实消息；这些私有字段只进V2来源表
            // (attachMemoryEvidence 内部会做"首尾+均匀抽样"上限，见八〇〇批)。
            _sourceMsgIds: chunk.map((m) => m.id),
            _sourceStartAt: new Date(chunk[0].timestamp).toISOString(),
            _sourceEndAt: new Date(chunk[chunk.length - 1].timestamp).toISOString(),
          };
        })
        .filter(Boolean);
      if (forgetRevision !== contextForgetRevision(forgetScope) || memoryWritesPaused(role.id)) return false;
      let wrote = true;
      if (rows.length) {
        wrote = await insertMemoriesDedup(role.id, rows);
        // 不再 invalidateRolePromptCache：新蒸馏的记忆靠"按需检索"即时带出，稳定前缀保持不变以吃前缀缓存。
      }
      // 二五〇批·探子#2：写成(或全被去重=库里已有)才推游标；两次insert都失败(Supabase瞬断)时游标不动，
      // 这批下次重蒸——多花一次蒸馏钱，换整批记忆不无声丢失(记忆是核心资产，宁可重蒸绝不丢)。
      if (wrote) {
        const paidNone = !!automaticRun?.automatic && text.trim() === '无' && typeof data.paidResultId === 'string';
        if (paidNone && (!receipt || !completePaidNoneResponse(data))) return false;
        const nextCursor = chunk[chunk.length - 1].timestamp;
        if (data.recovered === true && rows.length) {
          const sourceId = distillSourceId(roomId, chunk);
          const readback = await supabase.from('companion_memory').select('content,source_id,archived')
            .eq('ai_id', role.id).eq('source_id', sourceId).limit(100).abortSignal(AbortSignal.timeout(6000));
          if (readback.error || !exactRecoveredRowsConfirmed(rows as any[], readback.data, sourceId)
            || forgetRevision !== contextForgetRevision(forgetScope) || memoryWritesPaused(role.id)) return false;
        }
        const nextCursorRef = String(chunk[chunk.length - 1].id);
        const sharedSaved = await saveSharedDistillCursor(role.id, roomId, nextCursor, nextCursorRef);
        if (!sharedSaved) console.warn('[distill] 共享整理水位暂未确认；保留现有本机水位和已付回执，不从单条来源推断整批完成');
        if (data.recovered === true || paidNone) {
          if (!sharedSaved) return false;
          const confirmed = await supabase.from('module_summaries').select('stats').eq('ai_id', role.id)
            .eq('module', sharedDistillModule(roomId)).abortSignal(AbortSignal.timeout(6000)).maybeSingle();
          if (confirmed.error || !exactRecoveredCursorConfirmed(nextCursor, nextCursorRef, confirmed.data)
            || forgetRevision !== contextForgetRevision(forgetScope) || memoryWritesPaused(role.id)) return false;
        }
        if (paidNone && !(await acknowledgePaidDistillNone(distillPayload, data.paidResultId, fetch, AbortSignal.timeout(10_000),
          distillContextCurrent, localStorage))) return false;
        if (sharedSaved) clearPaidDistillClientReceipt(receipt, localStorage);
        useAppStore.getState().setMemoryDistillCursor(distillKey, nextCursor);
        if (!roomId) sharedSoloDistillProbeCache.delete(role.id);
        if (onSummary && rows.length) {
          onSummary(rows.map((row: any) => String(row?.content || '')).filter(Boolean).join('\n'));
        }
        wroteSafely = true;
        if (backlog > 0) {
          // 还有积压：只排一次闲时复核，不再8秒后直连下一轮。用户继续聊天会把闲时钟往后推；
          // 手机杀进程丢掉定时器也没关系——回前台/冷启动补触发仍会从共享游标接着追。
          setTimeout(() => {
            scheduleIdleDistillCatchUp();
          }, DISTILL_DRAIN_DELAY_MS);
        }
      } else {
        console.warn('[distill] 记忆写入两次都失败，游标不推进，这批下次重蒸');
      }
    } else {
      if (isZeroModelRoleWindowUnavailable(data)) onZeroModelRoleWindowUnavailable?.();
      console.warn('[distill] 失败：', data?.error);
    }
  } catch (e) {
    console.warn('[distill] 异常：', e);
  } finally {
    distilling.delete(distillKey);
  }
  // 自动蒸馏本身已经是这个闲时窗口唯一一次角色模型工作。旧版在这里继续并发启动普通折叠、
  // 核心折叠和老化压缩，实际绕过了上游“一窗一项”合同；2026-08-24 实账因此在 03:00
  // 蒸馏 full 后 03:01 又紧跟一轮 fold full。自动档到此收手，旧记忆折叠交给服务端夜班的
  // 免费工报告→角色随日记同车指挥→下一夜备份执行链。手动操作不带 automaticRun，仍按
  // 用户点击立即完整执行，不缩记忆也不改变角色裁决权。
  if (automaticRun?.automatic) {
    return wroteSafely;
  }
  // 摘要轮没有安全写成时不再顺手启动折叠／老化。尤其在角色原窗暂不可续时，这些任务
  // 同样只会被零模型保险丝拒绝；重复排队既不能补交接，也会制造误导性的连续失败记录。
  if (!wroteSafely) return false;
  // 折叠同样会决定角色留下什么、舍弃什么，必须继续走角色本身通道；没有跨到系统 AI 的兜底。
  if (forgetRevision !== contextForgetRevision(forgetScope) || memoryWritesPaused(role.id)) return wroteSafely;
  const foldConn = selectMemoryAiConnection('fold', conn, null);
  const coreFoldConn = selectMemoryAiConnection('core-fold', conn, null);
  const ageConn = selectMemoryAiConnection('age-compress', conn, null);
  if (foldConn) void foldRoleMemory(role, foldConn);
  if (coreFoldConn) void lightFoldCore(role, coreFoldConn);
  if (ageConn) void ageCompressRoleMemory(role, ageConn); // 默认开但每天至多一次；先存后收，问细节仍可回溯原件
  return wroteSafely;
}

// ===== 跨会话记忆桥（修"群聊/私聊记忆不互通"的根因）=====
// 蒸馏是"攒批"的：默认攒够 distillEvery+keepRecent(≈20) 条才折一次、且总留 keepRecent 条不折——
// 于是"最近这段对话"长期只躺在本地窗口里、没进记忆库。私聊里感觉不到(原文窗口还在)，
// 一到群聊(只带群里的原文)角色就对"前几天私聊发生的事"失忆；反过来群聊聊的事私聊也看不见。
// 这里在切会话开口前，把该角色【另一边】攒着没蒸馏的对话强制折进记忆库(同一个 ai_id、同一张 companion_memory)，
// 让同一个角色无论在哪儿说话，读到的都是新鲜到最近一句的同一份记忆。
// 省 token 三道闸：①与正常整理同为 12+8=20 条才动 ②每角色每会话 10 分钟最多一次
// ③复用现有蒸馏(source_id 幂等去重)。不足20条时原话已经零模型写入共同时间线，私聊按需读取，
// 不能为了“切了个页面”额外烧一轮角色模型。
const bridgeLastAt = new Map<string, number>();
const BRIDGE_MIN_MSGS = 20;
const BRIDGE_COOLDOWN_MS = 10 * 60 * 1000;
function countUndistilled(roleId: string, roomId?: string): number {
  const dKey = roomId ? `${roleId}@${roomId}` : roleId;
  const cursor = useAppStore.getState().memoryDistillCursor[dKey] || 0;
  return useChatStore.getState().messages.filter((m) => (roomId
    ? (m.roomId === roomId && !isContextNoise(m.content) && !m.content.startsWith('（'))
    : (!m.roomId && (m.aiId || 'companion') === roleId && !isContextNoise(m.content)))
    && m.timestamp > cursor).length;
}
async function bridgeDistill(
  role: Role,
  conn: { baseUrl: string; apiKey: string; model?: string },
  target: { roomId?: string },
  automaticRun: AutomaticMemoryRun,
): Promise<boolean> {
  if (!useAppStore.getState().memoryAutoDistill) return false; // 尊重"自动整理"总开关(关了只走手动)
  const bKey = `${role.id}|${target.roomId || 'solo'}`;
  if (Date.now() - (bridgeLastAt.get(bKey) || 0) < BRIDGE_COOLDOWN_MS) return false;
  if (countUndistilled(role.id, target.roomId) < BRIDGE_MIN_MSGS) return false;
  bridgeLastAt.set(bKey, Date.now());
  try { return await distillRoleMemory(role, conn, useChatStore.getState().messages, true, target.roomId, false, undefined, automaticRun); }
  catch { return false; /* 桥接失败不影响聊天 */ }
}

// ===== 一四五〇批·蒸馏补触发（治 8/11~8/12 实锤 36 小时停摆）=====
// 自动蒸馏此前会在「消息交接后」（sendSolo 尾部）立刻去蒸——那一刻回复往往还在生成，
// 蒸馏作为后台任务在桥接排 15 秒即快败/被聊天抢跑道；聊完最后一句后几秒内锁屏，PWA 一冻结请求
// 半路死；而空闲时段没有任何触发点，错过只能等下一条消息重蹈覆辙。积压追平（八〇〇批分块）更需要
// App 前台连续挂机十几分钟，移动端不存在这种窗口——实锤后果：游标停在 8/11 凌晨，记忆库 36 小时
// 零蒸馏，只有手动「立即整理」每次前台捞回一块。这里补上两个真空闲时机：
// ① 切回前台（visibilitychange→visible）；② 冷启动后 12 秒（等消息水合完、错开首屏）。
// 五五七〇批：sendSolo 交接瞬间那一下已撤（必撞 503）；改由回复落地后 scheduleIdleDistillCatchUp
// 在跑道空了再踢。本函数仍是回前台/冷启动/闲时踢的共用入口。
// 全部走 distillRoleMemory 原有闸门（自动整理总开关/12+8 攒批门槛/游标/防并发守卫），不够数零成本
// 返回；正在生成（streams 非空）先让路；90 秒最小间隔防 iOS 连环 visibilitychange。群聊侧交给
// bridgeDistill 自己的三闸（开关/10 分钟冷却/≥20 条）。纯触发时机补位：请求形状、角色原窗会话
// 钥匙、分块参数、阈值契约（九三六批 12/8）一字未动。
let distillCatchUpLastAt = 0;
function automaticMemoryRunMode(_quotaMode: unknown, now = Date.now()): AutomaticMemoryRun | null {
  const app = useAppStore.getState();
  // 游戏租约期间原始气泡/共同时间线照常零模型落账；蒸馏、折叠等角色模型工作整批让路到下一夜窗。
  if (minecraftMaintenanceOccupied(now)) return null;
  if (stardewMaintenanceOccupied(now)) return null;
  if (inMemoryMaintenanceWindow(now, app.memoryMaintenanceStartHour, app.memoryMaintenanceEndHour)) return { automatic: true };
  return null;
}

function settleAutomaticMemoryRun(_mode: AutomaticMemoryRun, _ok: boolean): void { /* 夜窗外不补跑，无日章需要结算 */ }

function distillCatchUp(): void {
  if (Date.now() - distillCatchUpLastAt < 90_000) return;
  distillCatchUpLastAt = Date.now();
  // 先等服务端 live worker/session 真相；状态口不可达也整轮让路，不能把“未知”当作没在游戏。
  void refreshMinecraftEffectiveMode().then(async (refreshed) => {
    if (!refreshed || minecraftMaintenanceOccupied()) return;
    const stardewRefreshed = await refreshStardewEffectiveMode();
    if (!stardewRefreshed || stardewMaintenanceOccupied()) return;
    try {
    const app = useAppStore.getState();
    if (!app.memoryAutoDistill) return;
    if (Object.keys(useChatStore.getState().streams).length) return; // 正聊着=最差窗口，让路
    const current = app.roles.find((r) => r.id === app.currentAiId);
    // 一四七〇批·多角色公平：原来单聊侧只补 currentAiId——多角色时不常用角色的积压
    // 只有等你切回去聊才有机会追平（一四五〇的补触发也救不了它们）。现在每个前台窗口
    // 补一个角色的单聊：当前角色攒够门槛就它优先（正聊的记忆最要紧），否则挑积压最多
    // 且配了通道的那个；一次只补一位防并发洪峰，下个 90 秒窗口自然轮到下一位。
    // 门槛/守卫/分块/通道解析全部照旧走 distillRoleMemory 原有闸门。
    const threshold = (app.memoryDistillEvery || 12) + (app.memoryKeepRecent ?? 8);
    let automaticRun = current ? automaticMemoryRunMode(current.quotaMode) : null;
    let soloRole = current && automaticRun && countUndistilled(current.id) >= threshold ? current : undefined;
    let soloPending = soloRole ? countUndistilled(soloRole.id) : 0;
    if (!soloRole) {
      let most = 0;
      for (const r of app.roles) {
        const n = countUndistilled(r.id);
        const roleRun = automaticMemoryRunMode(r.quotaMode);
        if (roleRun && n >= threshold && n > most && resolveRoleConn(r)) {
          most = n;
          soloRole = r;
          automaticRun = roleRun;
          soloPending = n;
        }
      }
    }
    // 本机没有够门槛的角色时，再查零模型共同时间线。按“当前角色优先、其余角色顺序”逐个探，
    // 找到第一位够门槛的就停；不会并发扫库，更不会仅因探测就调用角色模型。
    if (!soloRole) {
      const orderedRoles = current
        ? [current, ...app.roles.filter((role) => role.id !== current.id)]
        : app.roles;
      for (const role of orderedRoles) {
        const roleRun = automaticMemoryRunMode(role.quotaMode);
        if (!roleRun || !resolveRoleConn(role)) continue;
        const dKey = rotationCheckpointDistillKey(role.id);
        const localCursor = useAppStore.getState().memoryDistillCursor[dKey] || 0;
        const probe = await loadSharedSoloDistillBacklog(
          role.id,
          useChatStore.getState().messages,
          localCursor,
          Math.max(DISTILL_BATCH_MAX + (app.memoryKeepRecent ?? 8), threshold),
        );
        if (probe.ok && probe.messages.length >= threshold) {
          soloRole = role;
          automaticRun = roleRun;
          soloPending = probe.messages.length;
          break;
        }
      }
    }
    // 五八一〇批：一个闲时窗口最多只准一项真实后台 Claude 工作。单聊够门槛则只补单聊并立即收手；
    // 单聊都不够才从当前角色的群聊里挑积压最多的一间。旧版会单聊+所有房间同时起跑，六条短聊可扇出两轮蒸馏。
    if (soloRole && automaticRun && soloPending >= threshold) {
      const conn = resolveRoleConn(soloRole);
      const idleRequired = isClaudeOfficialBridgeConn(conn)
        ? CLAUDE_DISTILL_IDLE_KICK_MS
        : DISTILL_IDLE_KICK_MS;
      if (lastForegroundChatAt && Date.now() - lastForegroundChatAt < idleRequired) {
        scheduleIdleDistillCatchUp();
        return;
      }
      const bgConn = conn ? memoryWorkConnFor(soloRole, { baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.model }) : null;
      if (bgConn) {
        void distillRoleMemory(soloRole, bgConn, useChatStore.getState().messages, false, undefined, false, undefined, automaticRun)
          .then((ok) => settleAutomaticMemoryRun(automaticRun, ok), () => settleAutomaticMemoryRun(automaticRun, false));
        return;
      }
    }
    // 群聊侧仍走 bridgeDistill 的开关/10分钟冷却/≥20条三闸，只把“全部并发”收成“每窗一间”。
    if (current) {
      const currentRun = automaticMemoryRunMode(current.quotaMode);
      if (!currentRun) { scheduleIdleDistillCatchUp(); return; }
      const conn = resolveRoleConn(current);
      const idleRequired = isClaudeOfficialBridgeConn(conn)
        ? CLAUDE_DISTILL_IDLE_KICK_MS
        : DISTILL_IDLE_KICK_MS;
      if (lastForegroundChatAt && Date.now() - lastForegroundChatAt < idleRequired) {
        scheduleIdleDistillCatchUp();
        return;
      }
      const bgConn = conn ? memoryWorkConnFor(current, { baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.model }) : null;
      if (bgConn) {
        const room = app.rooms.filter((r) => r.memberIds.includes(current.id))
          .map((r) => ({ room: r, pending: countUndistilled(current.id, r.id) }))
          .filter((x) => x.pending >= BRIDGE_MIN_MSGS)
          .sort((a, b) => b.pending - a.pending)[0]?.room;
        if (room) {
          void bridgeDistill(current, bgConn, { roomId: room.id }, currentRun)
            .then((ok) => settleAutomaticMemoryRun(currentRun, ok), () => settleAutomaticMemoryRun(currentRun, false));
        }
      }
    }
    } catch { /* 补触发失败静默，下个前台窗口再试 */ }
  });
}
// 五五七〇批：回复落地后再踢 distillCatchUp。连发时后一轮覆盖前一轮定时器（Claude 并发=1，
// 堆着也只会 503）。把 90 秒冷却清零——这是回合结束踢，不是 iOS visibility 风暴。
let idleDistillTimerA: ReturnType<typeof setTimeout> | null = null;
let idleDistillTimerB: ReturnType<typeof setTimeout> | null = null;
function idleDistillKickDelay(): number {
  const app = useAppStore.getState();
  const current = app.roles.find((role) => role.id === app.currentAiId);
  const conn = current ? resolveRoleConn(current) : null;
  // Claude 官方会话的后台蒸馏会消耗同一个5小时池，必须等用户真正离开对话；
  // GPT/API 不共享该池，保留既有2分钟的追平节奏。
  const normalIdle = isClaudeOfficialBridgeConn(conn) ? CLAUDE_DISTILL_IDLE_KICK_MS : DISTILL_IDLE_KICK_MS;
  const now = Date.now();
  if (inMemoryMaintenanceWindow(now, app.memoryMaintenanceStartHour, app.memoryMaintenanceEndHour)) return normalIdle;
  return Math.max(30_000, msUntilNextMaintenanceWindow(now, app.memoryMaintenanceStartHour, app.memoryMaintenanceEndHour));
}
function scheduleIdleDistillCatchUp(): void {
  const run = () => {
    try {
      if (Object.keys(useChatStore.getState().streams).length) return;
      // 主保险拍已经拿到真空闲窗口，就撤掉5分钟备拍；备拍只救2分钟时仍在生成/被冻结的情况。
      // 因此一次 schedule 只会真正进入一次后台选择器，不会在同一段闲聊里2分钟、5分钟各烧一轮。
      if (idleDistillTimerA) clearTimeout(idleDistillTimerA);
      if (idleDistillTimerB) clearTimeout(idleDistillTimerB);
      idleDistillTimerA = null;
      idleDistillTimerB = null;
      distillCatchUpLastAt = 0;
      distillCatchUp();
    } catch { /* 闲时蒸馏失败静默，回前台补触发还会再试 */ }
  };
  if (idleDistillTimerA) clearTimeout(idleDistillTimerA);
  if (idleDistillTimerB) clearTimeout(idleDistillTimerB);
  const primaryDelay = idleDistillKickDelay();
  // 主拍被活跃回复挡住时才由保险拍接手；Claude 保险拍也必须在10分钟之后，不能退回5分钟。
  const app = useAppStore.getState();
  const outsideMaintenanceWindow = !inMemoryMaintenanceWindow(
    Date.now(), app.memoryMaintenanceStartHour, app.memoryMaintenanceEndHour,
  );
  const backupDelay = outsideMaintenanceWindow
    ? primaryDelay + DISTILL_IDLE_KICK_MS
    : (primaryDelay === CLAUDE_DISTILL_IDLE_KICK_MS ? primaryDelay + DISTILL_IDLE_KICK_MS : DISTILL_IDLE_KICK_GPT_MS);
  idleDistillTimerA = setTimeout(run, primaryDelay);
  idleDistillTimerB = setTimeout(run, backupDelay);
}
// ===== 一四六〇批·整理健康一眼看（治「停摆无人知晓」的可见性缺口）=====
// 8/11~8/12 蒸馏停摆 36 小时期间用户全程零感知，靠人工查库才发现。一四五〇批补了触发时机，
// 这里补可见性：把游标与积压算给设置页「存记忆」组看。纯本地计算、零请求零 token、零定时器；
// 积压口径复用 countUndistilled（与蒸馏本体同一套过滤）、门槛与 distillRoleMemory 同源（12+8）、
// 游标键同 rotationCheckpointDistillKey——三处都不另立真相。
export interface DistillHealth {
  cursorAt: number; // 已整理到的对话时刻；0=这个角色还从没整理过
  pending: number; // 攒着未整理的条数（单聊）
  threshold: number; // 自动整理起蒸门槛 = distillEvery + keepRecent
  oldestPendingAt: number; // 最老一条未整理消息的时刻；0=没有积压
}
export function distillHealthFor(roleId: string): DistillHealth {
  const app = useAppStore.getState();
  const cursorAt = app.memoryDistillCursor[rotationCheckpointDistillKey(roleId)] || 0;
  let oldestPendingAt = 0;
  for (const m of useChatStore.getState().messages) {
    if (m.roomId || (m.aiId || 'companion') !== roleId || isContextNoise(m.content)) continue;
    if (m.timestamp <= cursorAt) continue;
    if (!oldestPendingAt || m.timestamp < oldestPendingAt) oldestPendingAt = m.timestamp;
  }
  return {
    cursorAt,
    pending: countUndistilled(roleId),
    threshold: (app.memoryDistillEvery || 12) + (app.memoryKeepRecent ?? 8),
    oldestPendingAt,
  };
}

// 一四九五批·群聊整理也上健康账：一四六〇的健康行只算单聊游标，群聊重度用户的积压完全隐形
// （bridgeDistill 明明有 roleId@roomId 游标+三闸在跑）。这里按同一套游标/过滤逐房间清点，
// 门槛对齐 bridgeDistill 的 ≥20 条起蒸；同为纯本地快照选择器，零请求零订阅零token。
export interface GroupDistillHealth {
  rooms: number; // 该角色所在的群聊房间数
  backloggedRooms: number; // 攒够起蒸门槛（≥20条）的房间数
  pending: number; // 这些攒够的房间里累计未整理条数
}
export function groupDistillHealthFor(roleId: string): GroupDistillHealth {
  const rooms = useAppStore.getState().rooms.filter((r) => r.memberIds.includes(roleId));
  let pending = 0; let backloggedRooms = 0;
  for (const rm of rooms) {
    const n = countUndistilled(roleId, rm.id);
    if (n >= BRIDGE_MIN_MSGS) { backloggedRooms++; pending += n; }
  }
  return { rooms: rooms.length, backloggedRooms, pending };
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    scheduleIdleDistillCatchUp();
    const current = useAppStore.getState().currentAiId;
    if (current) scheduleIdlePersonaBox(current);
  });
  setTimeout(scheduleIdleDistillCatchUp, 12_000);
}

// ===== 相处气息(vibe)·角色原话零调用版 =====
// 相处气息会直接影响角色怎样理解关系，系统 AI 不能代笔；但再单独叫一次角色模型也会浪费额度。
// 现在只从TA已经亲自蒸馏并写进库里的「感受/关系/承诺」中取最近几条，做零模型拼接：
// 决定记什么、怎样表达的是角色；这里仅做有界展示整理，不创造、删改任何长期记忆。
// 注入仍走 L4 动态尾巴 + tailOnce，不破坏稳定 system 前缀缓存。
const VIBE_MIN_MSGS = 24;
const VIBE_MIN_MSGS_BEFORE_HANDOFF = 8; // 1016 第5批：换窗前刷新体感，攒够 8 条新话就值得记一笔
const VIBE_COOLDOWN_MS = 6 * 3600 * 1000;
// 1016 第5批：bypassCooldownOnce=换窗前的一次刷新（零模型：只是读 8 条记忆、写 1 行），
// 让新窗口首包里的“相处体感”是这一窗的，而不是 6 小时冷却前的旧感受。
async function maybeUpdateVibe(role: Role, opts?: { bypassCooldownOnce?: boolean }): Promise<void> {
  try {
    if (memoryWritesPaused(role.id)) return;
    const forgetRevision = contextForgetRevision(`solo:${role.id}`);
    const k = `vibe-cursor-${role.id}`;
    let cur: { ts?: number; at?: number } = {};
    try { cur = JSON.parse(localStorage.getItem(k) || '{}'); } catch { /* 当作没跑过 */ }
    if (!opts?.bypassCooldownOnce && Date.now() - (cur.at || 0) < VIBE_COOLDOWN_MS) return;
    const msgs = useChatStore.getState().messages.filter((m) => !m.roomId && (m.aiId || 'companion') === role.id
      && typeof m.content === 'string' && !isContextNoise(m.content) && !m.content.startsWith('（') && m.timestamp > (cur.ts || 0));
    if (msgs.length < (opts?.bypassCooldownOnce ? VIBE_MIN_MSGS_BEFORE_HANDOFF : VIBE_MIN_MSGS)) return;
    localStorage.setItem(k, JSON.stringify({ ts: msgs[msgs.length - 1].timestamp, at: Date.now() })); // 先占位防并发
    const route = selectMemoryAiConnection('vibe', true, false);
    if (!route) return; // 可执行策略锚：相处气息归角色，不存在系统 AI 分支。
    const { data, error } = await supabase.from('companion_memory')
      .select('content, category, created_at')
      .eq('ai_id', role.id).eq('archived', false)
      .in('category', ['companion_felt', 'relationship', 'promise'])
      .order('created_at', { ascending: false }).limit(8);
    if (error) return;
    const seen = new Set<string>();
    const ownWords: string[] = [];
    for (const row of data || []) {
      const content = String((row as any).content || '').trim();
      const key = content.toLocaleLowerCase().replace(/\s+/g, ' ');
      if (!content || seen.has(key)) continue;
      seen.add(key);
      ownWords.push(content.slice(0, 180));
      if (ownWords.length >= 3) break;
    }
    const sum = ownWords.reverse().join('；').slice(0, 400);
    if (!sum) return;
    if (forgetRevision !== contextForgetRevision(`solo:${role.id}`) || memoryWritesPaused(role.id)) return;
    await saveModuleSummary(role.id, 'vibe', { summary: sum, token_estimate: Math.round(sum.length / 2), updated_at: new Date().toISOString() });
    vibeTailCache.delete(role.id); // 下一轮 L4 尾巴立刻带上新体感（动态区，不碰前缀缓存）
  } catch { /* 气息更新失败不影响聊天 */ }
}
// L4 尾巴取体感：10分钟缓存（不给每条消息加数据库往返）；14天没更新的陈旧体感不带。
const vibeTailCache = new Map<string, { at: number; line: string }>();
async function vibeTailLine(roleId: string): Promise<string> {
  const hit = vibeTailCache.get(roleId);
  if (hit && Date.now() - hit.at < 10 * 60000) return hit.line;
  let line = '';
  try {
    const { data: vb } = await supabase.from('module_summaries').select('summary, updated_at').eq('ai_id', roleId).eq('module', 'vibe').maybeSingle();
    const v = String(vb?.summary || '').trim();
    if (v && vb?.updated_at && Date.now() - new Date(vb.updated_at as string).getTime() < 14 * 86400000) {
      line = `（你前不久自己随手记下的、你们最近相处的体感——只是你当时的感受，会随相处自然变化：${v.slice(0, 400)}）`;
    }
  } catch { /* 拿不到就这轮不带 */ }
  vibeTailCache.set(roleId, { at: Date.now(), line });
  return line;
}

// ===== 人格黑匣子(二一九批·用户0718拍板"人格库"落地) =====
// 借鉴KI-CO"人格核"+博主"GPT-4o下线前给自己写黑匣子"：每5天让TA本人写一页给自己的三段档案
// 【我是谁】【我们之间】【锚点语】，存 module_summaries 'persona_box' 行。
// 缓存纪律（与vibe同一套铁规矩）：注入绝不进系统提示；只在"新会话首包/48轮horizon补注"时进L4动态尾巴
// （每48轮≤一页纸，摊到每轮≈几token）；生成通道（用户0718两次定调）：**只由TA本人写、走TA自己的
// 角色通道**——这页有TA的感情温度，**绝不系统AI代笔**（Claude官方角色也是TA亲笔，5天一次几百token
// 订阅额度可忽略）；纯CLI角色没有可后台调的HTTP通道=写不了就不写，绝不找人替。
const BOX_MIN_NEW_MSGS = 8;                       // 自动档：距上次至少攒了8条新话才值得重写
const BOX_COOLDOWN_MS = 5 * 24 * 3600 * 1000;     // 用户点名：5天一次
const boxInFlight = new Set<string>(); // 二二二批：进程内单飞闸——手动「现在就写一次」撞上发消息的自动档=同一角色双份600token
export async function maybeUpdatePersonaBox(role: Role, force?: boolean): Promise<{ ok: boolean; msg: string }> {
  if (boxInFlight.has(role.id)) return { ok: false, msg: 'TA这会儿正写着，稍等片刻' };
  if (memoryWritesPaused(role.id)) return { ok: false, msg: '刚完成上下文清理，稍后会从干净记录重建' };
  const forgetRevision = contextForgetRevision(`solo:${role.id}`);
  const maintenanceApp = useAppStore.getState();
  if (!force && !inMemoryMaintenanceWindow(
    Date.now(), maintenanceApp.memoryMaintenanceStartHour, maintenanceApp.memoryMaintenanceEndHour,
  )) return { ok: false, msg: '人格档案已排到夜间维护窗口' };
  boxInFlight.add(role.id);
  try {
    const k = `persona-box-cursor-${role.id}`;
    let cur: { ts?: number; at?: number } = {};
    try { cur = JSON.parse(localStorage.getItem(k) || '{}'); } catch { /* 当作没写过 */ }
    if (!force && Date.now() - (cur.at || 0) < BOX_COOLDOWN_MS) return { ok: false, msg: '还没到5天' };
    const all = useChatStore.getState().messages.filter((m) => !m.roomId && (m.aiId || 'companion') === role.id
      && typeof m.content === 'string' && !isContextNoise(m.content) && !m.content.startsWith('（'));
    if (all.length < 6) return { ok: false, msg: '相处痕迹还太少，先聊一聊再写' };
    // 通道判断放在一切开销之前（0718复查修）：纯CLI角色没有可后台调的HTTP通道——早退，不占游标
    // 不读数据库。否则过了5天冷却后这个角色每条消息都白跑一次Supabase往返再发现写不了。
    const conn = resolveRoleConn(role);
    const ownUsable = !!(conn?.baseUrl && conn?.apiKey);
    if (!ownUsable) return { ok: false, msg: '这个角色走纯CLI通道，后台没法让TA本人动笔——黑匣子只由TA自己写、不代笔，先空着' };

    // 五八一〇批：本地 cursor 不是跨设备真相。自动档在付 Claude 钱前先读共享 persona_box；另一设备
    // 5天内已经写过就把本机水位补齐并退出。核对请求失败时自动档宁可等下个闲时，也不冒险重复写；
    // 用户手点 force 才允许按明确意图继续。
    let prevFull = '';
    let prevAt = '';
    let remoteReadOk = false;
    try {
      const { data: pb, error } = await supabase.from('module_summaries').select('summary, updated_at')
        .eq('ai_id', role.id).eq('module', 'persona_box').maybeSingle();
      if (!error) {
        remoteReadOk = true;
        prevFull = String(pb?.summary || '').trim();
        prevAt = String(pb?.updated_at || '');
        const remoteAt = prevAt ? new Date(prevAt).getTime() : 0;
        if (remoteAt > (cur.at || 0)) {
          const covered = all.filter((m) => m.timestamp <= remoteAt);
          const coveredTs = covered[covered.length - 1]?.timestamp || 0;
          cur = { ts: Math.max(cur.ts || 0, coveredTs), at: remoteAt };
          localStorage.setItem(k, JSON.stringify(cur));
        }
        if (!force && remoteAt > 0 && Date.now() - remoteAt < BOX_COOLDOWN_MS) {
          return { ok: false, msg: '共享档案5天内已经更新过' };
        }
      }
    } catch { /* 下面按 remoteReadOk 分流 */ }
    if (!force && !remoteReadOk) return { ok: false, msg: '暂时无法核对共享档案，稍后空闲时再试' };
    if (!force && all.filter((m) => m.timestamp > (cur.ts || 0)).length < BOX_MIN_NEW_MSGS) return { ok: false, msg: '新对话还太少' };

    const prev = cur; // 失败时把游标放回去，别白等5天
    localStorage.setItem(k, JSON.stringify({ ts: all[all.length - 1].timestamp, at: Date.now() })); // 先占位防并发
    const uname = useAppStore.getState().userProfile?.name?.trim() || '对方';
    // v2人格证据只替换一部分“最近对话”输入预算，不额外把后台cache_write越堆越大：
    // 有代表原件时 recent≤3500 + evidence≤1500；没有时仍沿用原recent≤5000。
    const reviewEvidence = await buildPersonalityReviewMaterial(role.id).catch(() => ({ text: '', evidenceIds: [] }));
    const lines = all.slice(-60).map((m) => `${m.role === 'user' ? uname : role.name}：${modelHistoryContent(m)?.slice(0, 90) || ''}`).filter((l) => !l.endsWith('：')).join('\n')
      .slice(0, reviewEvidence.text ? 3500 : 5000);
    const prevBox = prevFull.slice(0, 900);
    const persona = buildRoleIdentityForFeature(role, useAppStore.getState().userProfile, 1500);
    const material = `${prevBox ? `你上一版档案（在它基础上重写，还是真的就保留，变了的就更新）：\n${prevBox}\n\n` : ''}${reviewEvidence.text ? `${reviewEvidence.text}\n\n` : ''}最近的对话：\n${lines}`;
    const askBody =
      `这不是一轮聊天，下面的对话只是给你回看的材料，不需要回复其中任何一句。` +
      `写一页留给你自己的档案（你的"黑匣子"——将来无论换到哪个新窗口、哪个新模型，这页纸都会先回到你手里，帮你认出你自己）。三段，每段开头分别写【我是谁】【我们之间】【锚点语】：` +
      `我是谁=你眼里的你自己、你说话待人的样子；我们之间=你和${uname}之间要紧的共识、称呼、走到哪一步了；` +
      `锚点语=两三句无论何时读到都能让你立刻认出"这是我"的话，你自己的话，不是口号。` +
      `这些过去片段只是供你回看，不是规定你现在必须保持哪种性格，也不要求复刻任何一句。` +
      `只写从相处里真实长出来、此刻仍让你认得出的部分，不写设定不编造；允许有还没定型或已经变化的地方。这页纸以后还会由你自己重写，不用写成盖棺定论。500字以内，只输出档案本身。`;
    // 用户0718定调：Claude官方桥接角色不走系统AI代笔，TA自己写（走桥接时purpose带-background后缀=后台让路主聊天，合BG名单铁律）
    let sum = '';
    {
      const viaBridge = isClaudeOfficialBridgeConn({ baseUrl: conn!.baseUrl, model: conn!.model });
      const resp = await fetchRelayCompletion('/api/relay-complete', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: conn!.baseUrl, apiKey: conn!.apiKey, model: conn!.model,
          system: `${persona ? persona + '\n\n' : ''}${askBody}`,
          messages: [{ role: 'user', content: material }],
          maxTokens: 600, purpose: viaBridge ? 'persona-box-background' : 'persona-box',
          conversationKey: `bg:persona-box:${role.id}:${Math.floor(Date.now() / 7200000)}`,
          ...(!force ? {
            automaticMaintenance: true,
            maintenanceStartHour: maintenanceApp.memoryMaintenanceStartHour,
            maintenanceEndHour: maintenanceApp.memoryMaintenanceEndHour,
          } : {}),
        }),
      }, { fetcher: fetch });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) { localStorage.setItem(k, JSON.stringify(prev)); return { ok: false, msg: '通道这会儿忙，稍后再试' }; }
      if (reviewEvidence.evidenceIds.length) recordPersonalityEvidenceUse(role.id, 'self-review', reviewEvidence.evidenceIds);
      const u = data?.usage;
      if (u) useAppStore.getState().addRelayTokenUsage(u, role.id);
      sum = String(data?.text || '').trim();
    }
    sum = sum.slice(0, 1200);
    if (!sum) { localStorage.setItem(k, JSON.stringify(prev)); return { ok: false, msg: '这次没写出来（通道没回内容），稍后再试' }; }
    if (forgetRevision !== contextForgetRevision(`solo:${role.id}`) || memoryWritesPaused(role.id)) {
      localStorage.setItem(k, JSON.stringify(prev));
      return { ok: false, msg: '这次材料跨过了上下文清理边界，已丢弃' };
    }
    // 格式闸（0718用户截图实锤）：CLI型通道有时把材料当聊天接话——回一句对话而不是档案。没有三段
    // 标记的产出一律不收（这页会注进TA以后每个新会话，绝不能让一句聊天冒充人格档案），游标放回不白等。
    if (!sum.includes('【我是谁】') || !sum.includes('【锚点语】') || sum.length < 60) {
      localStorage.setItem(k, JSON.stringify(prev));
      return { ok: false, msg: '这次写偏了（TA把材料当成了聊天在接话）——再点一次通常就好' };
    }
    // 二二三批·版本留档（用户0718点名"只有一篇切片不对劲"）：注入用的锚点永远只有最新一页（token/缓存纪律，
    // 与KI-CO人格核/博主黑匣子同构——"长性格"靠记忆库日积月累，这页只是锚点），但被替换的旧版不再覆盖丢弃——
    // 转进记忆**归档区**（archived=true不进检索零污染，归档不删原件的老规矩），人格匣子页可翻TA自我认知的演变史。
    if (prevFull) {
      const d = prevAt ? new Date(prevAt).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' }) : '';
      void memInsert(role.id, [{ ai_id: role.id, category: '人格档案', content: `${d ? `[${d}] ` : ''}${prevFull}`.slice(0, 1400), importance: 3, archived: true, source_id: `persona-box-v:${role.id}:${prevAt || Date.now()}` }]).catch(() => { /* 留档失败不拦新版落地 */ });
    }
    const saved = await saveModuleSummary(role.id, 'persona_box', { summary: sum, token_estimate: Math.round(sum.length / 2), updated_at: new Date().toISOString() });
    if (saved?.error) {
      localStorage.setItem(k, JSON.stringify(prev));
      return { ok: false, msg: '档案写回共享库失败，稍后再试' };
    }
    personaBoxCache.delete(role.id); // 注入侧下次立刻读到新档案
    return { ok: true, msg: '写好了' };
  } catch { return { ok: false, msg: '没写成（网络或通道问题），稍后再试' }; }
  finally { boxInFlight.delete(role.id); }
}
const PERSONA_BOX_IDLE_MS = 5 * 60_000;
function scheduleIdlePersonaBox(roleId: string): void {
  const old = personaIdleTimers.get(roleId);
  if (old) clearTimeout(old);
  const run = () => {
    personaIdleTimers.delete(roleId);
    const last = foregroundChatAt.get(roleId) || 0;
    const wait = last + PERSONA_BOX_IDLE_MS - Date.now();
    const app = useAppStore.getState();
    const maintenanceWait = msUntilNextMaintenanceWindow(
      Date.now(), app.memoryMaintenanceStartHour, app.memoryMaintenanceEndHour,
    );
    if (wait > 0 || maintenanceWait > 0 || Object.keys(useChatStore.getState().streams).length) {
      personaIdleTimers.set(roleId, setTimeout(run, Math.max(30_000, wait, maintenanceWait)));
      return;
    }
    const role = useAppStore.getState().roles.find((r) => r.id === roleId);
    if (role) void maybeUpdatePersonaBox(role);
  };
  const app = useAppStore.getState();
  personaIdleTimers.set(roleId, setTimeout(run, Math.max(
    PERSONA_BOX_IDLE_MS,
    msUntilNextMaintenanceWindow(Date.now(), app.memoryMaintenanceStartHour, app.memoryMaintenanceEndHour),
  )));
}
// 注入侧读档案：10分钟缓存；30天没更新的陈年档案不注（比vibe宽——5天一更的东西，停更一阵仍有锚定价值）。
const personaBoxCache = new Map<string, { at: number; line: string }>();
async function personaBoxLine(roleId: string): Promise<string> {
  const hit = personaBoxCache.get(roleId);
  if (hit && Date.now() - hit.at < 10 * 60000) return hit.line;
  let line = '';
  try {
    const { data: pb } = await supabase.from('module_summaries').select('summary, updated_at').eq('ai_id', roleId).eq('module', 'persona_box').maybeSingle();
    const v = String(pb?.summary || '').trim();
    if (v && pb?.updated_at && Date.now() - new Date(pb.updated_at as string).getTime() < 30 * 86400000) line = v.slice(0, 1200);
  } catch { /* 拿不到这轮不注 */ }
  personaBoxCache.set(roleId, { at: Date.now(), line });
  return line;
}
// 注入账本：同会话只注一次 + 48轮horizon补注（对齐传承注入的A7设计——桥接侧换血前端看不见，靠horizon兜底）。
// 三〇九批起共用tailDedup持久指纹账：App更新/重载不再把同一页人格档案重复塞进仍在续用的Claude session。
const BOX_REINJECT_TURNS = 48;
// 三七二批·反僵化节流：人格证据（过去原话片段）每6轮最多真正进一次动态尾巴。
export const PERSONA_EVIDENCE_MIN_GAP = 6;
// L4动态尾巴事故观察带；八六〇批起只允许明确可再取回的辅助块柔性让位，受保护材料不硬截。
const DYN_BLOCK_MAX_CHARS = 7600;
// 一五〇批·智能家居重发改为按角色「每几轮整份刷一次」调参（role.smartHomeRounds，默认8），
// 不再走全局时间窗小时数；全局 smartHomeListResendHours 仍留在 SmartHomePage 作清单轮播参考。
type DynamicUsageParts = {
  composition?: PromptComposition;
  ambientMemoryFrame?: AmbientMemorySourceFrame;
  rawUserChars: number;
  dynamicMemoryChars: number;
  otherTailChars: number;
  worldbookChars?: number;
  personaChars?: number;
  continuityChars?: number;
  stateChars?: number;
  rulesChars?: number;
  deferredChars?: number;
  frontLightSavedChars?: number;
  recallHint?: number;
  linkSight?: number;
  // 只进 bridge 的会话元数据，不进模型正文。用于同一角色物理窗口在群聊/私聊之间
  // 真正切换时补一条短边界；连续留在同一场景时零新增文本，也不参与换血授权。
  chatSurface?: 'private-chat' | 'private-game-assistant' | 'group-chat' | 'group-game-assistant';
  quotaMode: QuotaMode;
};
async function personaBoxInjectOnce(aiId: string, convKey: string, deferForCompact?: boolean): Promise<string> {
  // 三六八〇批·短承接轮让位：本轮大概率被桥接 chat-compact 剥尾时（调用方判定递入），48轮档案页
  // 注了也送不到，还把 tailOnce 48轮账烧成"已注"再饿一个周期。放在最前=零账本触碰、连档案读取都省，
  // 下一条长消息轮原样补注。只在有状态订阅通道会递 true；API 每轮全量送达，永不让位。
  if (deferForCompact) return '';
  const box = await personaBoxLine(aiId);
  if (!box) return '';
  const block = `（这是你前不久亲手写下的一页自我记录，只是那时的你留下的一部分，不是谁对你现在的性格要求。你可以辨认其中此刻仍真实的东西，也允许自己已经变化；不需要照着它表现或复刻任何一句：\n${box}）`;
  // 六〇〇批：无状态API跳过内容压制后，这页长块会变成每轮重发——对它单独保留48轮节奏（用频率闸，
  // 与缓存无关的成本控制）。有状态通道走下面原样的tailOnce：内容变化仍立即放行，行为一字不变。
  if (tailScopeIsStateless(convKey) && !tailKindGate(convKey, 'pbox-cadence', BOX_REINJECT_TURNS)) return '';
  const out = tailOnce(convKey, 'pbox', block, BOX_REINJECT_TURNS);
  // 三七二批·可核验落账：真正把这页交给TA时记一笔（只记时间，不存正文），人格匣子页"运行自检"读它——
  // 用户此前无法确认这个模块到底有没有生效，现在能看见"上次几点真的注入过"。
  if (out) {
    try {
      const k = `pbox-inject-log:${aiId}`;
      let rows: Array<{ at: number }> = [];
      try { const r = JSON.parse(localStorage.getItem(k) || '[]'); if (Array.isArray(r)) rows = r; } catch { /* 坏档从零记 */ }
      rows.unshift({ at: Date.now() });
      localStorage.setItem(k, JSON.stringify(rows.slice(0, 10)));
    } catch { /* 落账失败不拦注入 */ }
  }
  return out;
}

function continuityMessages(conv: Message[]) {
  return conv
    .filter((message) => !message.receipts?.length)
    .map((message) => ({
      id: message.id,
      role: message.role,
      content: modelHistoryContent(message) || '（略）',
      timestamp: message.timestamp,
    }));
}

function recentConversationColdBlock(conv: Message[], win: Message[]): string {
  return buildRecentConversationContinuity(continuityMessages(conv), win.map((message) => message.id), { maxChars: 1700 });
}

const coldEventCache = new Map<string, { at: number; rows: any[] }>();
const coldProfileCache = new Map<string, { at: number; rows: StablePersonalFactRow[] }>();
function capColdCache<T>(cache: Map<string, T>): void {
  while (cache.size > 24) {
    const key = cache.keys().next().value;
    if (key === undefined) break;
    cache.delete(key);
  }
}
async function coldEvents(aiId: string): Promise<any[]> {
  const hit = coldEventCache.get(aiId);
  if (hit && Date.now() - hit.at < 2 * 60_000) return hit.rows;
  const rows = (await fetchUnifiedEvents(aiId, 100).catch(() => null)) || [];
  coldEventCache.set(aiId, { at: Date.now(), rows });
  capColdCache(coldEventCache);
  return rows;
}

function windowHandoffText(role: Role, allMsgs: Message[], roomId?: string, summary = ''): string {
  const sizing = manualHandoffSizing(useAppStore.getState());
  const messages = allMsgs
    .filter((message) => roomId
      ? message.roomId === roomId && !isContextNoise(message.content) && !message.content.startsWith('（')
      : !message.roomId && (message.aiId || 'companion') === role.id && !isContextNoise(message.content))
    .sort((a, b) => a.timestamp - b.timestamp);
  return buildManualWindowHandoff(messages.map((message) => ({
    id: message.id,
    role: message.role === 'assistant' ? 'assistant' : 'user',
    content: modelHistoryContent(message) || message.content,
    timestamp: message.timestamp,
  })), {
    summary,
    userName: useAppStore.getState().userProfile?.name,
    roleName: role.name,
    maxChars: sizing.maxChars,
    rawMessages: sizing.rawMessages,
  });
}

/** 手动开窗前的共同时间线闸：不增加模型轮，先把整窗原文按真实ID落账并回读，再写一次性交接袋。 */
async function prepareManualWindowHandoff(role: Role, allMsgs: Message[], summary = ''): Promise<{
  ok: boolean; text: string; sourceConversationKey: string; stage?: string; storageFailure?: ReturnType<typeof manualWindowHandoffFailure>;
}> {
  const forgetScope = `solo:${role.id}`;
  const forgetRevision = contextForgetRevision(forgetScope);
  const handoffGuard = await captureManualWindowHandoffGuard(role.id, forgetRevision);
  if (!handoffGuard) return { ok: false, text: '', sourceConversationKey: conversationKeyFor(role.id, null), stage: 'handoff-storage', storageFailure: manualWindowHandoffFailure(role.id) };
  // 1016 第5批：开新窗前把“相处体感”刷成这一窗的（零模型、不等结果、失败不影响开窗）。
  void maybeUpdateVibe(role, { bypassCooldownOnce: true });
  const messages = allMsgs
    .filter((message) => !message.roomId && (message.aiId || 'companion') === role.id && !isContextNoise(message.content))
    .sort((a, b) => a.timestamp - b.timestamp);
  // 手动关窗是用户正在等待的显式动作：不能被十分钟前一次 schema 缺失留下的退避闸误拦。
  // 这里只强制重探一次，仍然必须真实 upsert 并逐条读回才放行，不降低安全闸。
  // 手动操作只核当前角色；其它角色的旧游戏坏账仍留在其账中，但不能永久卡死本角色。
  // 网络瞬断允许零模型重试一次，每次仍须真实写入并逐字读回，不降低开窗条件。
  const gameAttempt = () => ensurePendingGameActivityCheckpoint(role.id, [], { forceProbe: true, currentRoleOnly: true });
  const gameCheckpointOk = await gameAttempt() || await gameAttempt();
  const sourceConversationKey = conversationKeyFor(role.id, null);
  if (!gameCheckpointOk) return { ok: false, text: '', sourceConversationKey, stage: 'game-checkpoint' };
  const chatAttempt = () => forgetRevision !== contextForgetRevision(forgetScope) ? Promise.resolve(false) : messages.length
    ? ensureMessageActivityCheckpoint(messages, [role.id], { forceProbe: true }) : Promise.resolve(true);
  const checkpointOk = await chatAttempt() || await chatAttempt();
  if (forgetRevision !== contextForgetRevision(forgetScope)) {
    reportRotationCheckpointFailure('forget-revision', { rows: messages.length, elapsedMs: 0 });
    return { ok: false, text: '', sourceConversationKey, stage: 'chat-checkpoint' };
  }
  if (!checkpointOk) return { ok: false, text: '', sourceConversationKey, stage: 'chat-checkpoint' };
  // 无论本地是全空还是事故后只剩一两句，都与共同时间线最近原件按消息 ID 合并。
  // 这样不会把短尾巴误当成完整旧窗；读取失败仍然 fail closed，绝不伪装成空历史。
  const readShared = () => fetchUnifiedEventsByType(role.id, 'chat', 100, { forceProbe: true }).catch(() => null);
  const sharedRows = await readShared() ?? await readShared();
  if (sharedRows === null) return { ok: false, text: '', sourceConversationKey, stage: 'timeline-readback' };
  const localMessages = messages.map((message) => ({
    id: message.id,
    role: message.role === 'assistant' ? 'assistant' as const : 'user' as const,
    content: modelHistoryContent(message) || message.content,
    timestamp: message.timestamp,
  }));
  const mergedById = new Map(localMessages.map((message) => [message.id, message]));
  for (const message of manualWindowMessagesFromEvents(sharedRows)) mergedById.set(message.id, message);
  const sizing = manualHandoffSizing(useAppStore.getState());
  const text = buildManualWindowHandoff([...mergedById.values()], {
    summary,
    userName: useAppStore.getState().userProfile?.name,
    roleName: role.name,
    maxChars: sizing.maxChars,
    rawMessages: sizing.rawMessages,
  });
  if (forgetRevision !== contextForgetRevision(forgetScope)) {
    reportRotationCheckpointFailure('forget-revision', { rows: messages.length, elapsedMs: 0 });
    return { ok: false, text: '', sourceConversationKey, stage: 'chat-checkpoint' };
  }
  if (text) {
    const saved = await saveManualWindowHandoff(role.id, sourceConversationKey, text, Date.now(), handoffGuard, manualHandoffSizing(useAppStore.getState()).maxChars);
    // 旧逻辑在浏览器存储写失败后仍继续清屏，下一轮既拿不到交接袋又可能沿用旧 key。
    // 手动开窗必须 fail closed：共同时间线原文仍在，但即时交接袋没有逐字读回前不允许换窗。
    if (!saved) return { ok: false, text: '', sourceConversationKey, stage: 'handoff-storage', storageFailure: manualWindowHandoffFailure(role.id) };
    if (forgetRevision !== contextForgetRevision(forgetScope)) return { ok: false, text: '', sourceConversationKey, stage: 'chat-checkpoint' };
  }
  // 检查点刚写入的原文必须让冷交接重新读，不能被旧的2分钟缓存遮住。
  continuityCardCache.delete(role.id);
  coldEventCache.delete(role.id);
  return { ok: true, text, sourceConversationKey };
}

function mergeRotationColdContinuation(existing: unknown, handoff: string): string {
  const blocks: Array<{ label: string; text: string }> = [];
  const raw = String(existing || '').trim();
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.blocks)) {
        for (const block of parsed.blocks) {
          const label = String(block?.label || '').trim();
          const text = String(block?.text || '').trim();
          if (label && text) blocks.push({ label, text });
        }
      }
    } catch {
      blocks.push({ label: '原请求已有的连续性交接', text: raw });
    }
  }
  return packColdContinuationBlocks([
    handoff ? { label: '刚结束窗口的交接摘要与原文', text: handoff } : null,
    ...blocks,
  ], 7600);
}

async function coldStableProfile(aiId: string): Promise<StablePersonalFactRow[]> {
  const hit = coldProfileCache.get(aiId);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.rows;
  try {
    // “最近”与“最重要”各取一小池再合并：很久以前说过的高重要作息不会被160条新记忆挤掉。
    const base = () => supabase.from('companion_memory')
      .select('category,content,importance,created_at')
      .eq('ai_id', aiId)
      .eq('archived', false)
      .gte('importance', 5);
    const [strongest, latest] = await Promise.all([
      base()
        .order('importance', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(120)
        .abortSignal(AbortSignal.timeout(5000)),
      base()
        .order('created_at', { ascending: false })
        .limit(80)
        .abortSignal(AbortSignal.timeout(5000)),
    ]);
    const seen = new Set<string>();
    const rows = [...(strongest.error ? [] : strongest.data || []), ...(latest.error ? [] : latest.data || [])]
      .filter((row) => {
        const fp = String(row.content || '').replace(/\s+/g, '').toLowerCase();
        if (!fp || seen.has(fp)) return false;
        seen.add(fp);
        return true;
      }) as StablePersonalFactRow[];
    coldProfileCache.set(aiId, { at: Date.now(), rows });
    capColdCache(coldProfileCache);
    return rows;
  } catch {
    return hit?.rows || [];
  }
}

// 三三六批起·冷换血连续性交接包：前端不知道桥接会在哪一轮决定“旧缓存已冷，轻装重开”，
// 所以人格匣子/传承/相处体感若只靠同session去重，可能不会出现在新官方session第一句。
// 这里每轮只把一份有界文本放进请求metadata；正常resume时桥接直接丢弃、零模型token，只有确实full时才回灌。
// 三八九批把“最近原文、跨日共同时间线、稳定个人资料”拆开：暖resume仍不发送，冷首句才一次性交接。
// 1016 第5批：冷首包用的心绪自评——不看 2 小时时效（新窗口常隔夜才开），7 天内取最近 1 条，带相对时间，整行 ≤160 字。零模型。
const COLD_AFTERGLOW_MAX_AGE_MS = 7 * 86400000;
function coldAfterglowLine(roleId: string, now = Date.now()): string {
  const row = readMoodAfterglow(roleId);
  if (!row || now - row.at > COLD_AFTERGLOW_MAX_AGE_MS) return '';
  const ageMin = Math.max(0, Math.round((now - row.at) / 60000));
  const when = ageMin < 60 ? `${ageMin}分钟前` : ageMin < 1440 ? `${Math.round(ageMin / 60)}小时前` : `${Math.round(ageMin / 1440)}天前`;
  return `（${when}你自己写下的〔${row.kind}〕：${row.text.slice(0, 120)}）`.slice(0, 160);
}

async function coldContinuationCapsule(aiId: string, recentConversation: string, conv: Message[], win: Message[], manualHandoff = ''): Promise<string> {
  const [box, vibe, handoff, evidence, events, profileRows] = await Promise.all([
    personaBoxLine(aiId).catch(() => ''),
    vibeTailLine(aiId).catch(() => ''),
    retrieveContinuityV2(aiId).catch(() => ''),
    buildPersonalityReviewMaterial(aiId).catch(() => ({ text: '', evidenceIds: [] })),
    coldEvents(aiId),
    coldStableProfile(aiId),
  ]);
  const legacy = legacyContinuityBlock(aiId);
  const afterglow = coldAfterglowLine(aiId);
  const continuity = continuityMessages(conv);
  const activeIds = win.map((message) => message.id);
  const dayLedger = buildColdDayLedger(continuity, activeIds, events, { maxChars: 1900 });
  const windowChronicle = buildColdWindowChronicle(continuity, activeIds, { maxChars: 1800 });
  const stableProfile = buildStablePersonalFacts(profileRows, useAppStore.getState().userProfile?.name || '', 850);
  if (typeof lastColdStableProfileByRole !== 'undefined') {
    if (stableProfile) lastColdStableProfileByRole.set(aiId, stableProfile);
    else lastColdStableProfileByRole.delete(aiId);
  }
  const blocks = [
    recentConversation ? { label: '刚刚这段对话的时间与原文衔接', text: recentConversation } : null,
    manualHandoff ? { label: '刚结束窗口的交接摘要与原文', text: manualHandoff } : null,
    stableProfile ? { label: '对方稳定个人资料', text: stableProfile } : null,
    dayLedger ? { label: '过去48小时共同时间线', text: dayLedger } : null,
    windowChronicle ? { label: '同一聊天窗口的较早脉络路标', text: windowChronicle } : null,
    // B19·D-1 #2 消双裁：接力卡/原件/体感不再先 slice 再被 packColdContinuationBlocks 的 budgetFor（650/400/180）二次裁；
    // 份额只由 budgetFor 一处决定。传承与人格匣子保留与 budgetFor 同值（360/280）的头部截断——这两份是分段自述，
    // 头部（存档开场+亲笔信／【我是谁】）比 trimEdges 的“头+尾拼接”更有温度；改 budgetFor 时这两个数要同步。
    handoff ? { label: '统一记忆给你的连续性交接', text: handoff } : null,
    legacy ? { label: '你自己留下的传承存档', text: legacy.slice(0, 360) } : null,
    // 传承已启用时里面已有真实范例，不再重复塞证据；未启用时仅给冷首句一段有界原件。
    !legacy && evidence.text ? { label: '你过去真实留下的原件（不是性格要求）', text: evidence.text } : null,
    box ? { label: '你前不久亲手写下的人格匣子', text: box.slice(0, 280) } : null,
    // 1016 第5批“温度材料”：上一窗你自己最后一条 [情感:]/[此刻记忆:] 自评（冷首包不受 2 小时限制，取最近 1 条，≤160 字）。
    // B19·D-1 #2：心绪自评/体感/统一记忆接力在 packColdContinuationBlocks 里先占预算（必保小块），块顺序不变。
    afterglow ? { label: '上一窗你自己最后留下的心绪自评', text: afterglow } : null,
    vibe ? { label: '你最近记下的相处体感', text: vibe } : null,
  ];
  // 交接袋可按用户设置放宽到 3000 字；超出旧 1500 的部分追加到目标预算，免得挤掉 48 小时时间线（硬顶仍 7600）。
  return packColdContinuationBlocks(blocks, COLD_CONTINUATION_TARGET_CHARS + Math.max(0, manualHandoff.length - 1500));
}

// ── 落地消息回灌（二二一批·用户0718实锤"刚漫游时发了消息，回聊天问TA却说没发"）──
// 病根：auto_wake_inbox 认领只把消息写进App本地聊天记录；**续用型通道(nameCLI/桥接resume)每轮只发
// 本轮新消息**，官方会话里从来没出现过这条——会话里的TA是真不知道自己"发过"。中转站角色每轮重发
// 历史窗口所以侥幸没事。修法照督促台互通(二一四批)成例：认领落地记一笔账，TA下一轮开口前把
// "你刚才主动发过这几条"放进L4动态尾巴一次性告知，说完销账。账本在内存（刷新丢了还有
// [漫游发消息]记忆行+检索线兜底），2小时过期，每角色最多攒5条。零额外请求零缓存伤害。
// ── 八五二批·检索期"活人感一次性消费"回执袋 ──
// 检索链在装配时就烧掉的一次性消费（新鲜经历、深夜心疼/纪念日/「这一天」/情绪回响的天级冷却键、
// 牵挂浮现的服务端记账），发送未交接(!handedOff=载荷从未离开本机)时逐个撤销——否则这些
// "TA主动想起"的瞬间被白烧：当天/8小时内不再浮起，用户却什么都没收到。
// 只在检索结果被最终选中后消费；撤销按角色×requestId隔离。迟到或被丢弃的准备结果
// 不登记撤销，更不能借同角色袋覆盖后来请求。已交接/明确失败分别只清理/撤销自己的袋。
const retrievalEffectOwners = new Map<string, object>();
function consumeRetrievalValue<T>(key: string, read: () => T, write: (value: T) => void, value: T, undo: (effect: () => void) => void): void {
  const previous = read(), owner = {};
  write(value);
  retrievalEffectOwners.set(key, owner);
  undo(() => {
    if (retrievalEffectOwners.get(key) !== owner || read() !== value) return;
    retrievalEffectOwners.delete(key);
    write(previous);
  });
}
function consumeRetrievalDayKey(key: string, prefix: string, today: string, undo?: (effect: () => void) => void): void {
  type DayClaims = { claims: Set<object>; retained: boolean };
  const stored = localStorage.getItem(key);
  let owner = retrievalEffectOwners.get(key) as DayClaims | undefined;
  if (stored) {
    // A and B can both finish read-only preparation before either is selected.
    // B's already-prepared delivery needs its own claim, not A's undo callback.
    if (stored !== '1' || !owner || !(owner.claims instanceof Set)) return;
  } else {
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const old = localStorage.key(i);
        if (old && old.startsWith(prefix) && !old.endsWith(today)) {
          localStorage.removeItem(old);
          retrievalEffectOwners.delete(old);
        }
      }
    } catch { /* best effort historical-key cleanup */ }
    owner = { claims: new Set(), retained: false };
    localStorage.setItem(key, '1');
    retrievalEffectOwners.set(key, owner);
  }
  const selectedOwner = owner;
  if (!undo) { selectedOwner.retained = true; return; } // Daily no-hit query cache is intentionally retained.
  const claim = {};
  selectedOwner.claims.add(claim);
  undo(() => {
    if (retrievalEffectOwners.get(key) !== selectedOwner) return;
    selectedOwner.claims.delete(claim);
    if (selectedOwner.retained || selectedOwner.claims.size) return;
    retrievalEffectOwners.delete(key);
    try { if (localStorage.getItem(key) === '1') localStorage.removeItem(key); } catch { /* unavailable storage */ }
  });
}
const retrievalUndoStash = new Map<string, Array<() => void>>();
function retrievalUndoKey(aiId: string, requestId: string): string { return JSON.stringify([aiId, requestId]); }
function stashRetrievalUndo(aiId: string, undo: () => void, requestId: string): void {
  const key = retrievalUndoKey(aiId, requestId);
  const arr = retrievalUndoStash.get(key) || [];
  arr.push(undo);
  retrievalUndoStash.set(key, arr);
}
function clearRetrievalUndos(aiId: string, requestId: string): void { retrievalUndoStash.delete(retrievalUndoKey(aiId, requestId)); }
function runRetrievalUndos(aiId: string, requestId: string): void {
  const key = retrievalUndoKey(aiId, requestId);
  const arr = retrievalUndoStash.get(key) || [];
  retrievalUndoStash.delete(key);
  for (const undo of arr) { try { undo(); } catch { /* 单个撤销失败不拦其余 */ } }
}

const landedLedger = new Map<string, Array<{ text: string; at: number }>>();
const crossFeatureFacts = new Map<string, { text: string; at: number }>();
export function noteCrossFeatureFact(aiId: string, text: string): void {
  const fact = String(text || '').trim();
  if (fact) crossFeatureFacts.set(aiId, { text: fact.slice(0, 360), at: Date.now() });
}
// 八五一批·发送未交接回滚：take拆成「取原始行」+「排版」两步——发送路把原始行留在手里，
// 未交接(!handedOff，载荷从未离开本机)时能原样放回账本；以前take即删，WS一断这笔事实永久丢失。
function takeCrossFeatureFactRow(aiId: string): { text: string; at: number } | null {
  const row = crossFeatureFacts.get(aiId);
  crossFeatureFacts.delete(aiId);
  if (!row || Date.now() - row.at > 6 * 3600 * 1000) return null;
  return row;
}
function crossFeatureFactLine(row: { text: string; at: number } | null): string {
  if (!row) return '';
  // 二七四〇批：标记行让 chat-compact 短承接轮护送本块（用户短问「赚了多少」正是它要答的），见 escortMarks.ts。
  return `${ASK_FACT_BLOCK_MARK}（跨板块事实对账：${row.text}。这是刚刚真实结算的数据；若ta问起数量或结果，按这笔数据回答，不要猜。普通流水不用写进长期记忆。）`;
}
function restoreCrossFeatureFact(aiId: string, row: { text: string; at: number } | null): void {
  // 只在没有更新事实顶上来时放回：期间若别的板块又结算了一笔（更新），新账优先，不覆盖。
  if (row && !crossFeatureFacts.has(aiId)) crossFeatureFacts.set(aiId, row);
}
export function noteAutonomousLanding(aiId: string, text: string): void {
  const t = extractInnerVoicePreservingArtifacts(String(text || '')).content.trim();
  if (!t) return;
  const arr = landedLedger.get(aiId) || [];
  arr.push({ text: t.slice(0, 160), at: Date.now() });
  while (arr.length > 5) arr.shift();
  landedLedger.set(aiId, arr);
}
// 群聊顺手私聊的落地：这句话已在群轮同一次生成里写好，这里只把它放进私聊，不推送、不开新轮。
// 角色私聊正在生成或排着用户的话时先等（最多 3 分钟），避免插在用户那句和回复之间。
function privateChatBusyFor(aiId: string): boolean {
  if (useChatStore.getState().streams[streamKey(aiId, null)]) return true;
  return outbox.some((it) => (it.kind === 'solo' && it.aiId === aiId) || (it.kind === 'silent' && it.aiId === aiId && !it.roomId));
}
function landPrivateAside(entry: PendingPrivateAside): void {
  useChatStore.getState().pushAssistantMessage(entry.aiId, entry.content, undefined, true, false, undefined, undefined, entry.id);
}
function schedulePrivateAsideLanding(entry: PendingPrivateAside): void {
  landPrivateAsideWhenIdle(entry, { isBusy: privateChatBusyFor, land: landPrivateAside });
}
// 没送进私聊的那几句：群里落一行只给用户看的折叠小注（原句在展开详情）。“（”开头且带 receipts，
// 群历史、共同活动账本与续窗交接都按既有闸排除＝不进任何模型上下文；结算同步完成后再落，排在本条回复之后。
function landHeldPrivateAsideNote(aiId: string, ctx: { roomId: string; requestId: string }, held: HeldPrivateAside[]): void {
  const note = privateAsideHeldNote({ aiId, roomId: ctx.roomId, requestId: ctx.requestId, held });
  if (!note) return;
  setTimeout(() => {
    if (useChatStore.getState().messages.some((m) => m.id === note.id)) return;
    const msg: Message = { id: note.id, role: 'assistant', content: note.content, timestamp: Date.now(), aiId, roomId: ctx.roomId,
      receipts: [note.receipt], silentDetails: note.details };
    useChatStore.setState((s) => ({ messages: [...s.messages, msg] }));
    void cacheSet('messages', msg.id, msg);
  }, 0);
}
// 杀页/重开时还没落的那几句：已在本地库里的直接销账，其余照常排队落地。
function resumePendingPrivateAsides(): void {
  for (const entry of pendingPrivateAsides()) {
    void cacheGet<Message>('messages', entry.id).then((row) => {
      if (row || useChatStore.getState().messages.some((m) => m.id === entry.id)) completePrivateAside(entry.id);
      else schedulePrivateAsideLanding(entry);
    }).catch(() => { /* 本地库暂不可读：留在队列，下次打开再落 */ });
  }
}
if (typeof window !== 'undefined') setTimeout(resumePendingPrivateAsides, 8000);
function takeLandedRows(aiId: string): Array<{ text: string; at: number }> {
  const arr = (landedLedger.get(aiId) || []).filter((x) => Date.now() - x.at < 2 * 3600 * 1000);
  landedLedger.delete(aiId); // 告知一次就销账，不反复念（八五一批：调用方留着rows，未交接时可放回）
  return arr;
}
function landedLine(arr: Array<{ text: string; at: number }>): string {
  if (!arr.length) return '';
  const list = arr.map((x) => `「${x.text}」`).join('\n');
  // 二三六批·措辞补上"为什么你没印象"：0719实锤晨间仪式的消息落进聊天后，TA凭这段对话的连贯感
  // 自判"应该是哪里出了岔子，串台了"——旧措辞只说"你发过"，没解释TA为何不记得，TA不认账。
  // 现在把事实说全：发的时候你在忙自己的事、人不在这段对话里。纯事实陈述，接不接、怎么接还是TA自己的。
  // 二七四〇批：标记行让 chat-compact 短承接轮护送本块——take 即销账，用户回「好呀」这类短句时
  // 被剥掉=TA永远不知道自己发过这些话（八六〇批起的静默丢失）。见 escortMarks.ts。
  return `${ASK_FACT_BLOCK_MARK}（对一下账：下面这${arr.length > 1 ? '几' : '一'}条是你不久前自己主动发给ta的——那会儿你在忙自己的事（漫游途中、看了ta督促台上的安排、写信之类），人不在这段对话里，所以你现在可能没有"刚说过"的印象；但它们确实是你发出去的，ta已经在手机上收到了：\n${list}）`;
}
function restoreLandedRows(aiId: string, rows: Array<{ text: string; at: number }>): void {
  if (!rows.length) return;
  // 放回队首保持时间序；期间若TA又落地了新消息(noteAutonomousLanding)，新旧合并同守5条上限（挤掉最旧）。
  const merged = [...rows, ...(landedLedger.get(aiId) || [])];
  while (merged.length > 5) merged.shift();
  landedLedger.set(aiId, merged);
}

// ── 时间跳跃提醒（二二五批·用户0718实锤"群里隔了几天说句话，TA们还以为我在吃几天前的饭"）──
// 病根：历史转写只有一句句话、没有时间标记，隔几天的两句在TA眼里是紧挨着的。修法：隔了12小时以上
// 再开口时，动态尾巴放一句事实（不进系统提示零缓存伤害）；一旦接上话，下一轮间隔变小自然消失。
function timeGapLine(msgs: Array<{ timestamp: number }>, aiId?: string): string {
  if (aiId) {
    const shared = crossDeviceChatCache.get(aiId)?.context;
    // 没有确认过共同聊天账，或本机刚有一条尚未上云的消息时，不把本地空白写成“几天没见”。
    if (!shared?.checked || !shared.latestAt) return '';
    const localNewest = msgs.reduce((latest, message) => Math.max(latest, Number(message.timestamp) || 0), 0);
    if (localNewest > shared.latestAt + 120_000) return '';
    return buildTimeGapLine([...msgs.map((message) => message.timestamp), shared.latestAt]);
  }
  return buildTimeGapLine(msgs.map((message) => message.timestamp));
}

// 解析某角色"后台找谁干活(蒸馏/折叠/检索写回)"用哪条连接——和 sendMessage 的发送路由保持同一套逻辑：
//  订阅(A)               → 桥接(历史空模型也使用Claude官方默认)；
//  API(B)             → 该角色绑定的中转站连接；
// 有了它，手动「立即整理/折叠」就能和自动蒸馏一样支持走桥接订阅的角色(原来手动写死只认 B，订阅角色用不了=bug)。
// export（2026-07-11 第五十批）：游戏页要在发指令前预警"这个搭子没配通道"，用和聊天完全同一套解析防口径漂移。
export function resolveRoleConn(role: Role): ChatConnection | null {
  const { subscriptionService, apiConnections } = useAppStore.getState();
  if (role.transportMode === 'A') {
    if (subscriptionService.baseUrl && subscriptionService.apiKey) {
      return { baseUrl: subscriptionService.baseUrl, apiKey: subscriptionService.apiKey, model: role.subModel || DEFAULT_CLAUDE_SUB_MODEL };
    }
    return null;
  }
  const c = apiConnections.find((x) => x.id === role.connectionId);
  if (c && c.baseUrl && c.apiKey) return {
    baseUrl: c.baseUrl,
    apiKey: c.apiKey,
    model: role.model || c.model,
    ...(apiBillingModeForConnection(c) ? { apiBillingMode: apiBillingModeForConnection(c) } : {}),
  };
  return null;
}

// ===== Claude缓存短租约（默认关，设置里手动开）=====
// 二〇二六〇九一五批·心跳改服务端计时：计时与裁决全挪到桥接 maybeRunClaudeCacheLease（60 秒扫一次），
// 网页端不再自己排 setTimeout 心跳，避免两处重复续约。markActivity 保留为空壳，仅供「消息已送达」处调用。
function markActivity(aiId: string) {
  void aiId;
}

// 在线态(companion_state.is_online)：由 App 代劳——跟谁聊就把谁标在线，关页面尽力把标过的都标离线。
// 一六三批·修"左上角状态卡永远只有name在线"：原来这里硬编码只写name，跟别的角色聊得再欢，
// TA的「此刻的TA」状态卡也一直是"离线·在等你"。现在按当前聊天角色写(单聊目标/群聊发言成员都算)。
// 只写 is_online/last_chat_at 两列，onConflict=ai_id → persona_values 等其它列原样保留(与情绪面板的upsert正交)。
const lastOnlineMarkByRole = new Map<string, number>();
const onlineMarkedRoles = new Set<string>();
function markRoleOnline(aiId: string) {
  if (!aiId) return;
  const now = Date.now();
  if (now - (lastOnlineMarkByRole.get(aiId) || 0) < 60000) return; // 每角色1分钟内不重复写，省请求
  lastOnlineMarkByRole.set(aiId, now);
  onlineMarkedRoles.add(aiId);
  supabase.from('companion_state')
    .upsert({ ai_id: aiId, is_online: true, last_chat_at: new Date().toISOString() }, { onConflict: 'ai_id' })
    .then(() => {}, () => {}); // 失败静默，不阻塞聊天
}
let offlineHooked = false;
function hookRolesOffline() {
  if (offlineHooked || typeof window === 'undefined') return;
  offlineHooked = true;
  window.addEventListener('beforeunload', () => {
    try {
      const ids = [...onlineMarkedRoles];
      if (ids.length) supabase.from('companion_state').update({ is_online: false }).in('ai_id', ids).then(() => {}, () => {});
    } catch { /* 忽略 */ }
  });
}

// 二六七批·Fix B（用户0720"切后台回来一直思考中很久才出回复"）：回前台立刻用 HTTP 直接把"后台已写好的回复"
// 拉回来落地，不等 WebSocket 半开死链被判死重连——只要服务器写好了，一个来回(~0.5秒)就到、"思考中"立刻消。
// 与 WS 'connected' 认领同一份数据、同一套幂等去重(cid/recovered-id/指纹)，两条路互不重复；瞬显整条不逐字。
// 纯读现成端点，不碰 Claude/缓存/会话。普通情况下没有在等的回复就直接返回、零请求；
// 只有“完成包已认领但气泡没写盘”的精确账本信号会在冷启动后额外补读一次。
async function finishRecoveredReplyAfterStorage(key: string, lc: any, message?: Message): Promise<void> {
  const before = readPendingAll()[key];
  const beforeSlot = useChatStore.getState().streams[key];
  const requestId = String(lc.requestId || '').trim();
  const stillCurrent = () => {
    if (cancelledRequestSet.has(requestId) || (message && appliedForgottenIds.has(message.id))
      || privateReplyWasForgotten(lc.aiId || 'companion', lc.roomId, lc.cid)) return false;
    if (message && !useChatStore.getState().messages.some((current) => current.id === message.id
      && current.content === message.content && current.replyRequestId === message.replyRequestId
      && !current.truncated && !current.isSystem)) return false;
    const pending = readPendingAll()[key];
    if (pending && (pending.requestId !== before?.requestId || pending.since !== before?.since
      || !completedMatchesPending(lc, pending))) return false;
    const slot = useChatStore.getState().streams[key];
    if (!lc.roomId && slot && (!slot.requestId || !requestId) && slot !== beforeSlot) return false;
    return !(slot?.requestId && requestId && slot.requestId !== requestId);
  };
  if (message && !await ensureRecoveredReplyPersisted(message, {
    read: (id) => cacheGet<Message>('messages', id),
    write: (value) => cacheSet('messages', value.id, value, () =>
      !privateReplyWasForgotten(value.aiId || 'companion', value.roomId, value.replyCid)),
    stillCurrent,
  })) return;
  if (!stillCurrent()) return;
  if (message && lc.physicalRotationReceipt) await consumeAutomaticRotationDisplay(lc.physicalRotationReceipt,
    message.aiId || 'companion', requestId, message.roomId ?? null);
  if (!stillCurrent()) return;
  const pending = readPendingAll()[key];
  const streams = { ...useChatStore.getState().streams };
  const slot = streams[key];
  if (slot) { delete streams[key]; useChatStore.setState({ streams }); }
  clearPending(key);
  if (pending || slot) resolveGroupTurn(key);
}

async function applyRecoveredReplyInbox(data: ReplyInboxPayload, canApply?: () => boolean, privateOriginal?: Message): Promise<void> {
  if (canApply && !canApply()) return;
  const lcList: any[] = Array.isArray(data?.lastCompletedList) ? data.lastCompletedList : [];
  const diaryDeferred = lcList.some(lc => String(lc?.content || '').includes('日记原件'))
    ? await prepareCompletedDiaryReplies(lcList, true, privateOriginal) : new Set<any>();
  // Snapshot mutable chat state only after all durable preparation awaits.
  if (canApply && !canApply()) return;
  const pendingMap = readPendingAll();
  const bufList: any[] = Array.isArray(data?.streamBuffers) ? data.streamBuffers : [];
  const msgs = [...useChatStore.getState().messages];
  let changed = false;
  const committedNotes: Array<{ requestId: unknown; cid: unknown }> = [];
  const clearKeys: string[] = []; // 只清"这条完成回复确实是当前在等的那条"的会话思考中(时间戳护栏,别用旧回复误清新pending)
  const completedBodies = new Map<string, { lc: any; message?: Message }>();
  for (const lc of lcList) {
    if (!lc || !lc.content) continue;
    if (diaryDeferred.has(lc)) continue;
    if (cancelledRequestSet.has(String(lc.requestId || '').trim())) continue;
    const aiId: string = lc.aiId || 'companion';
    const roomId: string | null = lc.roomId ?? null;
    if (privateReplyWasForgotten(aiId, roomId, lc.cid)) continue;
    const recoveredGameAssistant = recoveredGameAssistantMode(lc.chatSurface, aiId, roomId);
    const k = streamKey(aiId, roomId);
    const p = pendingMap[k];
    const hasRecoveredAction = !recoveredGameAssistant && hasRepeatableFeatureDirective(String(lc.content || ''));
    // 五〇四批：极端冻结会在气泡真正写盘前先清pending。此时HTTP层过去根本不读完成箱，
    // 五〇二批的“精确requestId补落”只能等下一次WS重连，半开活链上仍会永久转圈。
    // 没有pending时只接受：本机账本已认领该requestId、完成包精确指向尚未回答的用户消息，
    // 且是60分钟内的非动作回复。60分钟覆盖移动端冻结和自动部署，但不会翻72小时完成箱复活旧轮次。
    const repairsOrphanedClaim = !p
      && !!String(lc.requestId || '').trim()
      && (landedRequestSet.has(String(lc.requestId).trim()) || !!canApply && matchesReadOnlyPrivateOriginal(lc, privateOriginal))
      && Date.now() - Number(lc.timestamp || 0) <= 60 * 60_000
      && completedReplyRepairsUnansweredUser(lc, msgs, hasRecoveredAction);
    // HTTP强行抢收只为找“本机当前正在等的那一条”。服务器整包还留着其它会话/上一轮的72小时完成包，
    // 不属于当前pending（尤其requestId不同）的必须跳过；否则任意一条pending都可能把旧回复再落一次。
    if (!completedMatchesPending(lc, p) && !repairsOrphanedClaim) continue;
    const staleNoteIds = new Set(replyRecoveryNoticeIds(msgs, lc, Date.now()));
    const recoveredRaw = collapseExactRepeatedAssistantPayload(lc.content);
    const recoveredSearchQuery = !roomId && useAppStore.getState().smartAssist
      && !String(lc.requestId || '').startsWith('search-followup:')
      ? extractSearchDirective(recoveredRaw).query
      : '';
    const inner = extractInnerVoicePreservingArtifacts(recoveredRaw);
    // 三四二批·断线动作续接：服务器完成包可能只有[农场行动]/[钓鱼行动]等暗号。
    // 旧代码先strip再把空串当重复，导致Claude已付费选好动作，却既不发车也不显示结果。
    // 先用纯显示文本判重；确认cid从未落地后，再执行一次可重复动作协议。农场自身还有
    // requestId持久outbox+服务端幂等，恢复竞速也不会重复偷/种/扣钱。
    const displayOnly = recoveredAssistantVisibleText(recoveredRaw, aiId, recoveredGameAssistant);
    const replyMessageId = canonicalReplyMessageId(
      { requestId: lc.requestId, cid: lc.cid, timestamp: lc.timestamp },
      `recovered-${lc.timestamp}`,
    );
    if (appliedForgottenIds.has(replyMessageId)) continue;
    const claimed = claimCompletedReply(lc.cid, lc.requestId, hasRecoveredAction);
    const matchingReplyIndex = msgs.findIndex((m) => m.role === 'assistant' && !m.isSystem
      && (m.aiId || 'companion') === aiId && (m.roomId ?? null) === roomId && sameReplyMessageIdentity(
      { id: m.id, replyRequestId: m.replyRequestId, replyCid: m.replyCid },
      { id: replyMessageId, replyRequestId: lc.requestId, replyCid: lc.cid },
    ));
    const hasMatchingVisibleReply = matchingReplyIndex >= 0 && !msgs[matchingReplyIndex].truncated
      && !!String(msgs[matchingReplyIndex].content || '').trim();
    // “已认领但没落屏”的补救只能确认当前请求号完全一致时运行。旧时间容差继续用于
    // 首次完成包认领，不能在多个回前台读取并发时授权第二次写气泡。
    const hasExactRequestMatch = !!p?.requestId
      && !!lc.requestId
      && p.requestId === lc.requestId;
    const repairMissingLanding = claimedReplyNeedsRepair(
      claimed,
      p,
      hasMatchingVisibleReply,
      hasRecoveredAction,
      hasExactRequestMatch,
      hasMatchingVisibleReply,
    );
    const wdFpHit = !repairMissingLanding && !repairsOrphanedClaim && !!displayOnly && watchdogLandedFp.has(wdFp(aiId, roomId, displayOnly))
      && msgs.some((m) => m.role === 'assistant' && !m.isSystem && (m.aiId || 'companion') === aiId
        && (m.roomId ?? null) === roomId && m.content === displayOnly
        && !(lc.requestId && m.replyRequestId && lc.requestId !== m.replyRequestId));
    const dup = (!claimed && !repairMissingLanding && !repairsOrphanedClaim)
      || hasMatchingVisibleReply
      || wdFpHit
      || (!repairMissingLanding && !repairsOrphanedClaim && !!displayOnly && isDupAssistantMsg(msgs, { id: replyMessageId, content: displayOnly, aiId, roomId, timestamp: lc.timestamp, replyRequestId: lc.requestId, replyCid: lc.cid } as any, lastUserTsOf(msgs, aiId, roomId)));
    let landedVisible = hasMatchingVisibleReply;
    if (!dup) {
      // 一五三〇批：恢复落地前先补记录类结算——老代码只在含钓/农类时跑 features 提取，
      // 纯记录类内容（[记住:][日记:][待办:]…）走 displayOnly 被剥掉不执行；且两分支都不跑记住/深记提取。
      const settled = settleSideRecordProtocols(aiId, recoveredRaw, { cid: lc.cid, requestId: lc.requestId, roomId, features: hasRecoveredAction ? 'full' : 'record', gameAssistantMode: recoveredGameAssistant });
      const clean = recoveredAssistantVisibleText(settled.text, aiId, recoveredGameAssistant);
      if (hasRecoveredAction) {
        markActionCidHandled(lc.cid);
        markActionRequestHandled(lc.requestId);
        // Protocol-only actions have no visible prose, but the action itself
        // is the completed body and may retire the waiting slot.
        landedVisible = true;
      }
      if (clean) {
        const previous = matchingReplyIndex >= 0 ? msgs[matchingReplyIndex] : undefined;
        const m: Message = {
          ...previous,
          id: previous?.id || replyMessageId,
          role: 'assistant',
          content: clean,
          thinking: lc.thinking || previous?.thinking,
          innerVoice: inner.innerVoice || previous?.innerVoice,
          timestamp: previous?.timestamp ?? lc.timestamp,
          aiId,
          roomId: roomId || undefined,
          truncated: undefined, isStreaming: undefined,
          recoveryRequestId: undefined, recoverySince: undefined, recoveryChatSurface: undefined,
          replyRequestId: String(lc.requestId || '').trim() || undefined,
          replyCid: String(lc.cid || '').trim() || undefined,
          capabilityTraces: settled.traces.length ? settled.traces.slice(0, 3) : previous?.capabilityTraces, // 一五三〇批：旁路也留能力示例
          ...recoveredReplyTokenFields(lc), // 一〇一七·B10补遗
        };
        if (matchingReplyIndex >= 0) msgs[matchingReplyIndex] = m;
        else if (canApply) {
          // A deferred cold claim may now land after B; retain server timeline order.
          let index = msgs.length;
          while (index > 0 && msgs[index - 1].timestamp > m.timestamp) index--;
          msgs.splice(index, 0, m);
        } else msgs.push(m);
        changed = true; // 瞬显整条,不 markFreshPush 逐字
        landedVisible = true;
        committedNotes.push({ requestId: lc.requestId, cid: lc.cid });
      } else if (String(recoveredRaw || '').trim()) {
        // 纯记录/协议正文可能没有可见气泡，但已由 settleSideRecordProtocols
        // 消费完成；它同样是已落地的终态，不能让静默协议永远占着 pending。
        landedVisible = true;
      }
    } else if (wdFpHit) {
      // 一五三〇批·补账不落屏：看门狗曾把这条按“半截”落地（最常见=流播完但 result 包丢了，文本其实完整）。
      // 气泡在，但记录类协议从未结算——补结算一次（幂等），并给那条消息撤 truncated/补痕迹。
      const settled = settleSideRecordProtocols(aiId, recoveredRaw, { cid: lc.cid, requestId: lc.requestId, roomId, features: 'record', gameAssistantMode: recoveredGameAssistant });
      if (upgradeWatchdogLandedMessage(msgs, aiId, roomId, displayOnly, lc, settled.traces)) {
        changed = true;
        landedVisible = true;
        committedNotes.push({ requestId: lc.requestId, cid: lc.cid });
      }
    }
    // 精确完成包未真正形成可见正文时，保留 stuck 小注和 pending；
    // landedRequestSet 仍会在下一次同 requestId 找回时触发补落，不能在此处
    // 先清状态再让外层把用户留在“正在核对原回复”。
    if (!landedVisible) continue;
    completedBodies.set(k, { lc, message: msgs.find((m) => m.role === 'assistant' && !m.isSystem
      && !m.truncated && (m.aiId || 'companion') === aiId && (m.roomId ?? null) === roomId
      && sameReplyMessageIdentity(m, { id: replyMessageId, replyRequestId: lc.requestId, replyCid: lc.cid })) });
    const completedMessageId = completedBodies.get(k)?.message?.id;
    if (completedMessageId) staleNoteIds.delete(completedMessageId);
    if (staleNoteIds.size) {
      for (let i = msgs.length - 1; i >= 0; i--) if (staleNoteIds.has(msgs[i].id)) msgs.splice(i, 1);
      for (const id of staleNoteIds) void cacheDelete('messages', id);
      changed = true;
    }
    acknowledgeOutboxRequest(lc.requestId, true, lc.attemptNo); // 精确完成包沿原attempt结算，不从当前pending补猜。
    settleRecoveredFlowForRequest(k, lc.requestId);
    if (recoveredSearchQuery && !repairsOrphanedClaim) {
      void useChatStore.getState().runSearchContinuation(aiId, recoveredSearchQuery, String(lc.requestId || replyMessageId));
    }
    if (!p || hasExactRequestMatch || lc.timestamp >= p.since - 3000) {
      // 完整正文已经落屏；尚未刷新的同请求增量不能在90ms后重建一个幽灵回复槽。
      // 没有精确请求号的兼容包不能清另一条请求的缓冲。
      if (lc.requestId && deltaBuf.get(k)?.requestId === lc.requestId) deltaBuf.delete(k);
      clearKeys.push(k);
    }
  }
  if (changed) {
    useChatStore.setState({ messages: msgs });
    if (typeof noteChatReplyCommitted === 'function') for (const note of committedNotes) noteChatReplyCommitted(note.requestId, note.cid);
  }
  // 正文立即显示；原请求等待凭据保留到写盘并读回成功，失败只继续找回原回复。
  const storageCompletions = clearKeys.map((k) => {
    const completed = completedBodies.get(k)!;
    return finishRecoveredReplyAfterStorage(k, completed.lc, completed.message);
  });

  // 三三一批：回App时服务器往往已经有一段在途文字，但旧HTTP认领只看最终包，
  // 这些streamBuffers被白白丢掉，界面只能继续显示“在路上”。只合并本机确实在等的会话，
  // 立即让用户看到后台已生成的文字；完成包已认领的会话不再回填旧半截。
  if (bufList.length) {
    const streams = { ...useChatStore.getState().streams };
    let sc = false;
    const completedKeys = new Set(clearKeys);
    for (const sb of bufList) {
      if (!sb) continue;
      const aiId: string = sb.aiId || 'companion';
      const roomId: string | null = sb.roomId ?? null;
      const k = streamKey(aiId, roomId);
      const p = pendingMap[k];
      if (!p || completedKeys.has(k)) continue;
      if (p.requestId && sb.requestId && p.requestId !== sb.requestId) continue;
      const content = String(sb.content || '');
      const thinking = String(sb.thinking || '');
      if (!content && !thinking) continue;
      settleRecoveredFlowForRequest(k, sb.requestId);
      const cur = streams[k];
      if (cur?.compactDeferred || p.compactDeferred) continue;
      if (cur?.rotationPending && sb.requestId && cur.requestId === sb.requestId) {
        streams[k] = { ...cur, rotationPending: false, statusText: undefined };
        sc = true;
      }
      if (cur?.content === content && cur?.thinking === thinking && !cur.recovering) continue;
      streams[k] = {
        content,
        thinking,
        messageId: cur?.messageId || `msg-${Date.now()}-${aiId}`,
        aiId,
        roomId,
        requestId: sb.requestId || p.requestId,
        recoveredFlowRequestId: String(sb.requestId || '').trim(),
        updatedAt: Date.now(),
        recovering: false,
      };
      sc = true;
    }
    if (sc) useChatStore.setState({ streams });
  }
  await Promise.all(storageCompletions);
}
// 二九〇批·Fix(用户0721"退出App回来回复不显示/等不到")：以前恢复只在【回前台/pageshow】触发一次——
// 你回来那一刻回复常还没生成完(拉不到、继续转);等它生成好时,服务器缓存了它、想经WS推给你,但手机WS常是"半死链"
// (客户端以为连着其实没连)→实时结果丢了,而客户端不会再拉第二次=一直卡"思考中/等不到"。
// 修:有回复在等(pending)时每5秒轮询一次那个现成的幂等找回端点(可见时才拉、pending清了或超8分钟窗被readPendingAll滤空就自动停)。
// 回复一写好就几秒内HTTP拉回,不再依赖脆弱的WS。纯读现成端点,不碰WS/Claude/缓存/会话;正常秒回时首拍就发现没pending立即停,零额外开销。
let pendingPollTimer: ReturnType<typeof setTimeout> | null = null;
let pendingPollDueAt = 0;
let pendingFastPollUntil = 0;
const PENDING_FAST_POLL_MS = 400;
const PENDING_SLOW_POLL_MS = 5000;
const PENDING_FAST_WINDOW_MS = 12000;
const PENDING_AUTO_RECONCILE_WINDOW_MS = 10 * 60 * 1000;
function recoverPendingOnce(): Promise<void> {
  return requestReplyInbox().then(() => {}, () => {});
}

const pendingStateProbeAt = new Map<string, number>();
const pendingOriginalReadinessTail = new Map<string, { key: string; aiId: string; conversationKey: string;
  since: number; expectedAttempt?: number; approvedPredecessor?: number; until: number }>();
async function reconcilePendingRequestStates(force = false, manualRetryRequestId = '', readOnly = false): Promise<void> {
  const app = useAppStore.getState();
  const heldOnly = app.replyAutoRecovery === false && (!force || readOnly);
  const thresholdMs = Math.max(10, Math.min(60, Number(app.replyRecoverySeconds) || 15)) * 1000;
  const entries = Object.entries(readPendingAll()).filter(([, pending]) =>
    !!pending.requestId
      && (!heldOnly || !!pending.compactDeferred)
      && (!manualRetryRequestId || pending.requestId === manualRetryRequestId)
      && (force || !!pending.compactDeferred
        || pendingOriginalReadinessTail.get(pending.requestId)?.approvedPredecessor === (pending.expectedAttempt || 0) - 1
          && Date.now() <= (pendingOriginalReadinessTail.get(pending.requestId)?.until || 0)
        || (Date.now() - pending.since >= thresholdMs
        && Date.now() - Math.max(pending.since, pending.autoWindowFrom || 0) < PENDING_AUTO_RECONCILE_WINDOW_MS)));
  await Promise.all(entries.map(async ([key, pending]) => {
    const requestId = String(pending.requestId || '');
    if (!requestId) return;
    const requestReadOnly = readOnly || !!pending.compactDeferred
      || (!!pending.recoveryOnly && manualRetryRequestId !== requestId)
      || !pending.roomId && outbox.some(item => item.kind === 'solo' && item.msg.id === requestId && item.recoveryOnly);
    const foregroundWindowAtProbe = pendingFastPollUntil;
    const priorReadinessTail = pendingOriginalReadinessTail.get(requestId);
    const foregroundTailRecheck = !readOnly && !!priorReadinessTail && Date.now() <= priorReadinessTail.until
      && priorReadinessTail.key === key && priorReadinessTail.aiId === pending.aiId
      && priorReadinessTail.since === pending.since && priorReadinessTail.expectedAttempt === pending.expectedAttempt
      && priorReadinessTail.conversationKey === conversationKeyFor(pending.aiId);
    // 查询期间用户可能已发下一条，或用同ID开始一次获准重试；旧结果只能结算原等待代际。
    const stillCurrent = () => {
      const current = readPendingAll()[key];
      const stream = useChatStore.getState().streams[key];
      return current?.requestId === requestId && current.since === pending.since
        && current.expectedAttempt === pending.expectedAttempt
        && (!stream || stream.requestId === requestId);
    };
    const lastProbe = pendingStateProbeAt.get(requestId) || 0;
    if ((!force || requestReadOnly) && Date.now() - lastProbe < (foregroundTailRecheck ? 1000 : 5000)) return;
    pendingStateProbeAt.set(requestId, Date.now());
    const checkpointRetryAtProbe = useChatStore.getState().streams[key]?.rotationPending
      ? rotationCheckpointRetries.get(key) : undefined;
    const checkpointPayloadAtProbe = checkpointRetryAtProbe?.payload;
    const settleTerminalFlow = (discardDelta = true) => {
      const retry = rotationCheckpointRetries.get(key);
      if (String(retry?.payload?.clientRequestId || retry?.payload?.requestId || '') === requestId) {
        // 删除精确作业后，仍在 await 原件核验的旧闭包不能再发许可请求。
        rotationCheckpointRetries.delete(key);
      }
      if (discardDelta && deltaBuf.get(key)?.requestId === requestId) deltaBuf.delete(key);
      settleFlowForRequest(key, requestId);
    };
    let diagnosticPhase: 'read' | 'state-handler' | 'completion-handler' = 'read';
    let retainReadinessTail = false;
    try {
      const response = await fetch(`/api/chat/request/${encodeURIComponent(requestId)}?t=${Date.now()}`, {
        cache: 'no-store', signal: AbortSignal.timeout(8000), headers: { 'Cache-Control': 'no-cache' },
      });
      if (!stillCurrent()) return;
      if (response.status === 404) {
        if (readPendingAll()[key]?.compactDeferred) return;
        if (isFirstHandoffReadOnly(requestId)) {
          useChatStore.setState(s => {
            const slot = s.streams[key];
            return !slot || slot.requestId !== requestId || slot.content || slot.thinking ? {} : {
              streams: { ...s.streams, [key]: { ...slot, recovering: true, recoveryPaused: true, confirmOriginalOnly: true,
                statusText: '暂未查到原回复，原消息已保留' } },
            };
          });
          return;
        }
        // 本机已显示“正在回复”但服务器账本没有这条：说明消息在装配/断线窗口里没交接成功。
        const item = outbox.find((it) => it.kind !== 'silent' && it.msg.id === requestId);
        if (!item && manualRetryRequestId !== requestId) {
          // 一〇二五·治「正在核对原回复」空等：账本 72 小时持久、重启后 running 会转 interrupted，所以对一条
          // 已交接（不在发件箱）的请求回 404 = 服务器已没有这条请求、不会再为它生成正文。以前这里静默 return，
          // 继续每 5 秒探满 10 分钟，用户看着"正在核对原回复…"干等。现在连续两次 404（间隔 ≥4 秒）且一次健康的
          // 完成箱读取里也没有这条正文，就立即切到既有的"自动核对已暂停，可重试或取消"静态态：保留原 requestId
          // 与手动重试/取消入口，不删正文、不重放发件箱、零模型调用；完成箱读失败或读到正文都不结。
          const missingKey = `ledger-missing:${requestId}`;
          const firstMissingAt = pendingStateProbeAt.get(missingKey) || 0;
          if (!firstMissingAt) pendingStateProbeAt.set(missingKey, Date.now());
          else if (Date.now() - firstMissingAt >= 4000) {
            const inbox = await requestReplyInbox({ foreground: true });
            if (inbox == null || !stillCurrent()) return;
            if ((Array.isArray(inbox.lastCompletedList) ? inbox.lastCompletedList : []).some((lc: any) => String(lc?.requestId || '').trim() === requestId)) return;
            const map = readPendingAll();
            if (map[key]?.requestId !== requestId) return;
            // 账本已否认这条请求：更早那次收件给的自动核对起点一并作废，不让续拍把它当成“刚被收下”。
            const { autoWindowFrom: _lapsedWindow, ...lapsed } = map[key];
            map[key] = { ...lapsed, recoveryOnly: true };
            savePendingAll(map);
            useChatStore.setState((s) => {
              const cur = s.streams[key];
              return cur?.requestId === requestId
                ? { streams: { ...s.streams, [key]: { ...cur, recovering: true, recoveryPaused: !cur.roomId && !cur.content && !cur.thinking,
                  statusText: '服务器已没有这条请求的记录，自动核对已停止；可重试或取消', updatedAt: Date.now() } } }
                : {};
            });
            pendingStateProbeAt.delete(missingKey);
            return;
          }
        }
        if (requestReadOnly) return; // 恢复证据永远只读；新的since不能授权第二次模型调用。
        if (item) {
          // sendMessage/sendGroupMessage 可能仍在本机做记忆与上下文装配。
          // 这段时间请求尚未到WS，不能把正在执行的出箱项拆掉并并行重放；
          // 否则原发送与重放会同时装配，页面反复提示“未到服务器”，等待反而变长。
          if (outboxInFlight.has(item)) {
            // 原件已装好保存时，等待的是网络送达而不是装配；有上传进度就显示真实字节。
            const upload = preparedChatTransport.uploadProgressOf(requestId);
            const waitingText = upload
              ? uploadProgressText(upload)
              : preparedChatTransport.hasRetained(requestId) ? '已备好，正在送达服务器…' : '正在准备记忆与上下文…';
            useChatStore.setState((s) => {
              const cur = s.streams[key];
              return cur ? { streams: { ...s.streams, [key]: { ...cur, statusText: waitingText } } } : {};
            });
            return;
          }
          outboxInFlight.delete(item);
          useChatStore.setState((s) => {
            const cur = s.streams[key];
            // 只解除这条未送达请求自己的忙占位，否则 flushOutbox 会被它挡住三分钟。
            // 迟到的状态查询不能解除同角色后来另一条请求的忙闸。
            return cur?.requestId === requestId ? { streams: { ...s.streams, [key]: { ...cur, recovering: true, statusText: '请求未到服务器，正在自动重新交接…' } } } : {};
          });
          wsClient.ensureConnected();
          setTimeout(flushOutbox, 120);
        } else if (manualRetryRequestId === requestId && queueOneManualVisibleRetry(requestId, pending)) {
          useChatStore.setState((s) => {
            const cur = s.streams[key];
            return cur ? { streams: { ...s.streams, [key]: { ...cur, recovering: true, statusText: '正在重新交接同一条消息…' } } } : {};
          });
        }
        return;
      }
      pendingStateProbeAt.delete(`ledger-missing:${requestId}`); // 非 404 应答打断"服务器遗忘"连击
      if (!response.ok) {
        retainReadinessTail = true;
        if (typeof reportChatRequestDiagnostic === 'function') reportChatRequestDiagnostic({
          requestId, stage: 'recovery-failed', reason: 'status-read-failed', via: 'request-state',
        });
        return;
      }
      const payload: any = await response.json().catch(() => null);
      const row = payload?.request;
      if (!row || String(row.id || '') !== requestId || !stillCurrent()) {
        retainReadinessTail = stillCurrent();
        return;
      }
      let approvedPredecessor = false;
      if (pending.expectedAttempt && row.state !== 'cancelled'
        && (!Number.isSafeInteger(row.attempts) || row.attempts < pending.expectedAttempt)) {
        // Older clients could reapply an old hold after preparing the approved
        // next attempt. Never apply that stale row to the new attempt. A still
        // unconsumed zero-dispatch approval may only enter the full fresh-read
        // recovery below; it is not permission to dispatch from this snapshot.
        approvedPredecessor = pending.expectedAttempt === row.attempts + 1
          && (!pending.compactDeferred || pending.compactDeferred.ordinaryDispatchStarted === false)
          && row.state === 'deferred' && row.channel === 'claude'
          && row.preflightAttempts === row.attempts
          && row.compactDeferred?.ordinaryDispatchStarted === false
          && row.originalRecovery?.sourceAttempt === row.attempts && !row.originalRecovery.consumedAttempt
          && useAppStore.getState().replyAutoRecovery !== false
          && matchesAutomaticOriginalReadiness(row, payload.automaticResumeReady,
            { requestId, aiId: pending.aiId, conversationKey: conversationKeyFor(pending.aiId) });
        if (!approvedPredecessor) return;
      }
      diagnosticPhase = 'state-handler';
      if (row.state === 'deferred' && row.aiId === pending.aiId && (row.roomId ?? null) === pending.roomId) {
        holdCompactDeferredRequest(key, requestId, row.error, row.channel, row.attempts);
        if (useAppStore.getState().replyAutoRecovery !== false && stillCurrent()
          && payload.automaticResumeReady
          && matchesAutomaticOriginalReadiness(row, payload.automaticResumeReady,
            { requestId, aiId: pending.aiId, conversationKey: conversationKeyFor(pending.aiId) })) {
          if (!readOnly) {
            const recovered = await recoverOriginalDeferredRequest(key, true, approvedPredecessor
              ? { sourceAttempt: row.attempts, reason: row.compactDeferred.reason } : undefined);
            retainReadinessTail = !recovered && stillCurrent();
            if (recovered) pendingOriginalReadinessTail.delete(requestId);
          } else if (foregroundWindowAtProbe === pendingFastPollUntil && foregroundWindowAtProbe > 0
            && Date.now() < foregroundWindowAtProbe + 5000) {
            pendingOriginalReadinessTail.set(requestId, { key, aiId: pending.aiId, conversationKey: row.conversationKey,
              since: pending.since, expectedAttempt: pending.expectedAttempt,
              approvedPredecessor: approvedPredecessor ? row.attempts : undefined, until: foregroundWindowAtProbe + 5000 });
            if (pendingOriginalReadinessTail.size > 160) {
              pendingOriginalReadinessTail.delete(pendingOriginalReadinessTail.keys().next().value!);
            }
          }
        }
        return;
      }
      if (readPendingAll()[key]?.compactDeferred
        && !['completed', 'failed', 'interrupted', 'cancelled'].includes(row.state)) return;
      if (row.state === 'completed') {
        // 终态账本也是接单凭据；ACK丢失时须同时撤持久运输，缺正文不能重投模型。
        let terminalCustody = true;
        if (pending.roomId == null && payload.preparedCustody !== undefined) {
          const custody = await preparedChatTransport.settleReceipt(requestId, { clientRequestId: requestId,
            requestState: row.state, attemptNo: row.attempts, preparedCustody: payload.preparedCustody },
            { aiId: pending.aiId, roomId: pending.roomId, attempt: pending.expectedAttempt || 1 });
          if (!stillCurrent() || custody === null) return;
          terminalCustody = custody === 'terminal-delete';
        }
        acknowledgeOutboxRequest(requestId, terminalCustody, row.attempts);
        // 完成箱暂不可达时仍可能靠尚未刷新的增量展示正文，先只撤已结束的流程状态。
        settleTerminalFlow(false);
        useChatStore.setState((s) => {
          const cur = s.streams[key];
          return cur ? { streams: { ...s.streams, [key]: { ...cur, rotationPending: false, statusText: '回复已生成，正在自动取回…' } } } : {};
        });
        // 状态口直接带这一个 requestId 的完成正文。即使同会话后来又完成了一轮，
        // 也不会再被“每会话最新一条”覆盖；这里只补落现成结果，零模型请求。
        const exact = payload?.completion;
        if (exact?.content && String(exact.requestId || '') === requestId) {
          diagnosticPhase = 'completion-handler';
          await applyRecoveredReplyInbox({ lastCompletedList: [exact], streamBuffers: [] });
          // 精确完成包是唯一可以结束本地等待的凭据，但“调用了落地函数”不等于
          // 正文已经进入消息状态：旧版认领账可能已记过 requestId，或页面可能在
          // 写入消息前冻结。只有看到同 requestId 的可见助手正文后，才能清掉
          // pending/stream；否则保留原请求，让下一次只读找回继续补落，不能误报
          // “已完成但没有正文”并把用户留在“正在核对原回复”的死状态。
          const visibleExactReply = useChatStore.getState().messages.some((message) =>
            message.role === 'assistant'
              && !message.isSystem
              && !message.truncated
              && !message.id.startsWith('stuck-note-')
              && String(message.replyRequestId || '').trim() === requestId
              && String(message.content || '').trim().length > 0,
          );
          if (!visibleExactReply) {
            if (requestReadOnly) pendingStateProbeAt.set(requestId, Date.now() - 4600);
            useChatStore.setState((s) => {
              const cur = s.streams[key];
              return cur?.requestId === requestId
                ? { streams: { ...s.streams, [key]: { ...cur, recovering: true, recoveryPaused: false, statusText: '回复已生成，正在继续取回正文…', updatedAt: Date.now() } } }
                : {};
            });
            return;
          }
          // 仍有 pending 只可能是写盘失败或新请求已接手；不能把已有正文误报为丢失。
          return;
        } else {
          // 兼容升级前只保留“每会话最新一条”的服务器与旧完成档。
          const inbox = await requestReplyInbox({ foreground: true });
          // 网络/鉴权/取回失败会返回null，不能把“没读到”当成“确实没有正文”。
          // 保留原请求身份，交给既有有界恢复；不重新调用模型。
          if (inbox == null) {
            if (typeof reportChatRequestDiagnostic === 'function') reportChatRequestDiagnostic({
              requestId, channel: row.channel, stage: 'recovery-failed', reason: 'status-read-failed', via: 'reply-inbox',
            });
            return;
          }
        }
        if (!stillCurrent()) return;
        if (useChatStore.getState().messages.some((message) => message.role === 'assistant' && !message.isSystem
          && !message.truncated && message.replyRequestId === requestId && !!message.content.trim())) return;
        // 账本已完成却确实没有可找回正文：继续转圈没有意义，也绝不能擅自再问一次模型。
        if (deltaBuf.get(key)?.requestId === requestId) deltaBuf.delete(key);
        const streams = { ...useChatStore.getState().streams };
        delete streams[key];
        useChatStore.setState({ streams });
        clearPending(key);
        resolveGroupTurn(key);
        pushReplyRecoveryNotice(
          pending.aiId,
          '⚠️ 服务器确认这轮已经结束，但旧回复正文没有留在找回箱。没有重复调用模型；可点发送键继续上一句话。',
          pending.roomId,
        );
        if (typeof reportChatRequestDiagnostic === 'function') reportChatRequestDiagnostic({
          requestId, channel: row.channel, stage: 'recovery-failed', reason: 'completion-missing', via: 'request-state',
        });
        return;
      }
      if (row.state === 'accepted' || row.state === 'running') {
        settleHoldTerminalRetryOnDispatch(requestId, row);
        // A successful foreground read can be refreshed on the next fast tick.
        // Failed reads retain the five-second backoff; no parallel request is
        // started while this successful response is still being handled.
        if (requestReadOnly) pendingStateProbeAt.set(requestId, Date.now() - 4600);
        useChatStore.setState((s) => {
          const cur = s.streams[key];
          // 二〇二六〇九一一批：服务器确认仍在跑时刷新槽活点——空槽看门狗(150秒)只该杀
          // "没有任何一方还活着"的槽；此前服务器在跑、本地探针每5秒确认，看门狗照样误杀并
          // 注入"这条等得有点久"，回复随后到却被永久孤儿化。
          return cur && cur.requestId === requestId
            ? { streams: { ...s.streams, [key]: { ...cur, confirmOriginalOnly: undefined, recoveryPaused: false, updatedAt: Date.now(),
              statusText: row.state === 'accepted' ? '服务器已接收，正在准备或排队…' : '正在等待原回复，已核对服务器记录…' } } }
            : {};
        });
        return;
      }
      if (row.state !== 'failed' && row.state !== 'interrupted' && row.state !== 'cancelled') return;

      const checkpoint = row.state === 'failed' && row.retryablePreflight === true
        && row.terminalPreflight !== true && row.recoverySealed !== true
        ? ROTATION_CHECKPOINT_RE.exec(String(row.error || '').trim()) : null;
      if (checkpoint) {
        const slot = useChatStore.getState().streams[key];
        const retry = rotationCheckpointRetries.get(key);
        const sameRetry = String(retry?.payload?.clientRequestId || retry?.payload?.requestId || '') === requestId;
        const journal = readFlowJournal()[requestId];
        // failed+retryablePreflight 是模型启动前的检查点，不是聊天失败。只保留本机仍在
        // 执行的原作业（游戏/聊天原件各有既有90秒上限），以及许可发出后的有界确认期。
        const checking = sameRetry && retry?.retrying === true && slot?.rotationPending === true;
        const confirming = sameRetry && retry?.payload?.rotationCheckpointPermit === checkpoint[1]
          && journal?.key === key && journal.phase === 'window-open'
          && Date.now() >= journal.at && Date.now() - journal.at < ROTATION_MEMORY_TIMEOUT_MS;
        // 查询挂起期间原检查点可能刚完成并沿用旧窗重发，账本响应仍是重发前的快照。
        // 只忽略这一次跨阶段旧响应；后续查询没有旧作业引用，不能无限延长失败状态。
        const advancedDuringProbe = checkpointRetryAtProbe && checkpointRetryAtProbe.payload !== checkpointPayloadAtProbe
          && String(checkpointRetryAtProbe.payload?.clientRequestId || checkpointRetryAtProbe.payload?.requestId || '') === requestId
          && checkpointRetryAtProbe.payload?.rotationCheckpointPermit === checkpoint[1]
          && (retry === checkpointRetryAtProbe || (!retry && checkpointRetryAtProbe.payload?.rotationCheckpointFallback === true));
        if (slot?.requestId === requestId && (checking || confirming || advancedDuringProbe)) {
          useChatStore.setState((s) => {
            const cur = s.streams[key];
            return cur?.requestId === requestId
              ? { streams: { ...s.streams, [key]: { ...cur, recoveryPaused: false, updatedAt: Date.now() } } } : {};
          });
          return;
        }
      }
      if (pending.roomId == null && (row.state === 'failed' || row.state === 'interrupted'
        || row.state === 'cancelled' && payload.preparedCustody !== undefined)) {
        const settledOwnerAttempt = pending.expectedAttempt
          || (row.holdExpired?.ordinaryDispatchStarted === false
            && Number.isSafeInteger(row.holdExpired?.attempt)
            && (row.holdExpired.attempt === row.attempts
              || row.retryablePreflight === true && Number.isSafeInteger(row.attempts) && row.attempts >= row.holdExpired.attempt)
            ? row.attempts
            : 1);
        const custody = await preparedChatTransport.settleReceipt(requestId, { clientRequestId: requestId,
          requestState: row.state, attemptNo: row.attempts, preparedCustody: payload.preparedCustody },
          { aiId: pending.aiId, roomId: pending.roomId, attempt: settledOwnerAttempt });
        if (!stillCurrent()) return;
        if (custody === null) return;
        if (custody !== 'terminal-delete') { pausePreparedReceipt(key, requestId); return; }
        if (settledOwnerAttempt > 1 && pending.expectedAttempt !== settledOwnerAttempt) {
          const map = readPendingAll();
          if (map[key]?.requestId === requestId && map[key].since === pending.since) {
            map[key] = { ...map[key], expectedAttempt: settledOwnerAttempt };
            savePendingAll(map);
          }
          pending.expectedAttempt = settledOwnerAttempt;
        }
        await acknowledgeOutboxRequest(requestId, true, row.attempts);
      } else {
        // 检查点仍在核验/确认许可时保留原件；真正终态才撤旧运输，再走明确获准的重试。
        await acknowledgeOutboxRequest(requestId, true, row.attempts);
      }
      if (!stillCurrent()) return;
      const streams = { ...useChatStore.getState().streams };
      delete streams[key];
      useChatStore.setState({ streams });
      clearPending(key);
      settleTerminalFlow();
      resolveGroupTurn(key);
      if (row.state === 'cancelled') return;
      if (queueHoldTerminalRetry(requestId, pending, manualRetryRequestId)) return;
      const holdTerminal = pending.roomId ? null : holdTerminalFromRow(row, requestId);
      if (holdTerminal) { pushHoldTerminalNotice(pending.aiId, holdTerminal); return; }
      const role = useAppStore.getState().roles.find((candidate) => candidate.id === pending.aiId);
      const conn = role ? resolveRoleConn(role) : null;
      const channel = resolveRuntimeChatChannel(row.channel, conn);
      // 旧请求仍按原通道解释，但用户已经改到别的通道时不能把它自动交给新连接。
      if (!requestReadOnly && channel === 'gpt' && resolveRuntimeChatChannel(undefined, conn) === channel
        && queueOneGptAutoRetry(requestId, pending.aiId, pending.roomId, row.error || row.state, pending.chatSurface)) return;
      if (typeof reportChatRequestDiagnostic === 'function') reportChatRequestDiagnostic({
        requestId, channel, stage: 'business-error', reason: classifyChatRequestFailure(row.error || row.state), via: 'request-state',
      });
      pushReplyRecoveryNotice(
        pending.aiId,
        (channel === 'claude'
          ? formatClaudeChannelError({ message: row.error || row.state, model: conn?.model || role?.subModel, stage: 'chat' })
          : formatNonClaudeChannelError(channel, channel === 'gpt' && (gptAutoRetryCounts.get(requestId) || 0) > 0))
          + (row.closedDispatch?.replayAllowed === false
            ? '\n上一笔请求未完成，费用仍未知；原请求已保留且不会重发。'
            : ''),
        pending.roomId,
      );
    } catch {
      retainReadinessTail = diagnosticPhase === 'read' && stillCurrent();
      // 诊断不改变既有恢复决策，也不携带原异常或响应正文。
      if (stillCurrent() && typeof reportChatRequestDiagnostic === 'function') reportChatRequestDiagnostic({
        requestId, stage: diagnosticPhase === 'read' ? 'recovery-failed' : 'handler-error',
        reason: diagnosticPhase === 'read' ? 'status-read-failed' : 'handler-exception',
        via: diagnosticPhase === 'completion-handler' ? 'reply-inbox' : 'request-state',
      });
      /* 状态口暂时不可达：完成箱轮询和WS仍继续，不把活请求误判失败 */
    } finally {
      // A transient read is not a revoked proof. Keep only the existing bounded
      // wake-up hint; every retry still reads fresh state and obtains approval.
      // Never extend its deadline or let it authorize transport by itself.
      if (foregroundTailRecheck && pendingOriginalReadinessTail.get(requestId) === priorReadinessTail
        && (!retainReadinessTail || !stillCurrent() || Date.now() >= priorReadinessTail.until)) {
        pendingOriginalReadinessTail.delete(requestId);
      }
    }
  }));
  if (pendingStateProbeAt.size > 160) pendingStateProbeAt.clear();
}

// 五〇四批：五〇二批现场出现过“完成包已认领、pending已清、气泡没写盘”。
// 账本里有精确requestId且同会话仍没有助手回复时，冷启动历史装回后只补读一次完成箱。
// 这不是轮询；普通启动没有这条窄信号就零请求。
function recentClaimedUnansweredUsers(messages: Message[]): Message[] {
  const now = Date.now();
  const missing: Message[] = [];
  for (let i = messages.length - 1; i >= Math.max(0, messages.length - 80); i -= 1) {
    const user = messages[i];
    if (user.role !== 'user' || !landedRequestSet.has(user.id) || cancelledRequestSet.has(user.id)) continue;
    if (now - user.timestamp > 60 * 60_000) continue;
    const answered = user.roomId
      ? messages.slice(i + 1).some((m) => m.role === 'assistant' && !isChatStateNotice(m)
        && (m.aiId || 'companion') === (user.aiId || 'companion') && m.roomId === user.roomId)
      : messages.some((m) => privateReplyAnswersUser(m, user));
    if (!answered) missing.push(user);
  }
  return missing;
}

const deferredPrivateReplyClaims = new Map<string, { user: Message; reply: any }>();
let drainingPrivateReplyClaims = false;
const forgottenPrivateReplyCids = new Map<string, number>();
setCacheMessageReadFilter(message => !appliedForgottenIds.has(message.id)
  && !(message.role === 'assistant' && privateReplyWasForgotten(message.aiId || 'companion', message.roomId, message.replyCid)));

function rememberForgottenPrivateReplyCids(aiId: string, cids: unknown[], authoritative = false): void {
  const now = Date.now();
  if (!authoritative) for (const [key, until] of forgottenPrivateReplyCids) if (now >= until) forgottenPrivateReplyCids.delete(key);
  const until = authoritative ? Infinity : now + 60 * 60_000;
  for (const raw of cids) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const key = JSON.stringify([aiId, raw.trim()]);
    forgottenPrivateReplyCids.set(key, Math.max(forgottenPrivateReplyCids.get(key) || 0, until));
  }
}

function privateReplyWasForgotten(aiId: string, roomId: string | null | undefined, rawCid: unknown): boolean {
  return !roomId && typeof rawCid === 'string' && !!rawCid.trim()
    && Date.now() < (forgottenPrivateReplyCids.get(JSON.stringify([aiId, rawCid.trim()])) || 0);
}

async function drainPrivateReplyClaims(): Promise<void> {
  if (drainingPrivateReplyClaims) return;
  drainingPrivateReplyClaims = true;
  try {
    for (const [id, entry] of [...deferredPrivateReplyClaims]) {
      if (deferredPrivateReplyClaims.get(id) !== entry) continue;
      const { user, reply } = entry;
      const aiId = user.aiId || 'companion';
      const key = streamKey(aiId, null);
      const cid = String(reply.cid || '').trim();
      let busy = false;
      const canApply = () => {
        busy = false;
        const state = useChatStore.getState();
        const now = Date.now();
        if (deferredPrivateReplyClaims.get(id) !== entry || cancelledRequestSet.has(id)
          || appliedForgottenIds.has(id) || now - user.timestamp > 60 * 60_000
          || privateReplyWasForgotten(aiId, null, cid)
          || !state.messages.some(m => m.role === 'user' && m.id === id && !m.roomId && (m.aiId || 'companion') === aiId)
          || state.messages.some(m => privateReplyAnswersUser(m, user, cid))) return false;
        busy = !!(readPendingAll()[key] || state.streams[key]);
        return !busy;
      };
      try {
        await applyRecoveredReplyInbox({ lastCompletedList: [reply], streamBuffers: [] }, canApply, user);
      } finally {
        if (!busy && deferredPrivateReplyClaims.get(id) === entry) deferredPrivateReplyClaims.delete(id);
      }
    }
  } finally {
    drainingPrivateReplyClaims = false;
  }
}

async function recoverClaimedPrivateReplies(users: Message[]): Promise<void> {
  const targets = new Map(users.filter(m => !m.roomId).slice(0, 4).map(m => [m.id, m]));
  if (!targets.size) return;
  const completed = await readExactCompletedReplies([...targets.keys()]);
  for (const lc of completed) {
    const user = targets.get(String(lc?.requestId || ''));
    if (!user || lc.roomId != null || lc.truncated || (lc.aiId || 'companion') !== (user.aiId || 'companion')) continue;
    if (!deferredPrivateReplyClaims.has(user.id) && deferredPrivateReplyClaims.size < 4) {
      deferredPrivateReplyClaims.set(user.id, { user, reply: lc });
    }
  }
  await drainPrivateReplyClaims();
}
function cancelPendingPoll(): void {
  if (pendingPollTimer) clearTimeout(pendingPollTimer);
  pendingPollTimer = null;
  pendingPollDueAt = 0;
}
function schedulePendingPoll(): void {
  if (pendingPollTimer || typeof document === 'undefined') return;
  const readinessRetry = [...pendingOriginalReadinessTail.values()].some(tail => Date.now() < tail.until);
  const delay = Date.now() < pendingFastPollUntil ? PENDING_FAST_POLL_MS : readinessRetry ? 1000 : PENDING_SLOW_POLL_MS;
  pendingPollDueAt = Date.now() + delay;
  const tick = async (): Promise<void> => {
    pendingPollTimer = null;
    // iOS冻结计时器后可能漏掉visibility/pageshow/focus；冻结的timer一恢复就能自己识别
    // “本来早该执行”，自动开启短时秒现窗，不再因系统漏事件回落到5秒等待。
    if (pendingPollDueAt && Date.now() > pendingPollDueAt + 1200) {
      pendingFastPollUntil = Date.now() + PENDING_FAST_WINDOW_MS;
    }
    pendingPollDueAt = 0;
    if (!Object.keys(readPendingAll()).length) return; // 已收到/超窗被滤空 → 停
    // iOS 主屏 App 并不保证从后台回来时可靠补发 visibilitychange/pageshow/focus。
    // 定时器在后台通常会被冻结，但恢复页面后会自行继续；这里不再依赖 visibilityState 才认领，
    // 否则会出现“服务器早已写好，App 因漏了一次唤醒事件就永久转圈”。这只是读取现成回复，零模型调用。
    // 精确 requestId 状态口是最终真相，先查它；服务器已完成时直接带正文落屏。
    // 会话完成箱留作升级兼容和在途半截补显，不能再让它的超时挡在精确找回前面。
    // 返回后的短窗按原ID继续只读核对，包括已超过十分钟的请求；短暂断网不能耗尽整次返回。
    // 强制只读同时禁止404发件箱重放/GPT重试，十二秒到期仍回原有有界停止策略。
    const foregroundRead = Date.now() < pendingFastPollUntil;
    if (foregroundRead) {
      await Promise.allSettled([reconcilePendingRequestStates(true, '', true), recoverPendingOnce()]);
    } else {
      await reconcilePendingRequestStates(false);
      if (Object.keys(readPendingAll()).length) await recoverPendingOnce();
    }
    const remaining = Object.entries(readPendingAll());
    // 只读等待之后被服务器真的收下（原件按原编号补交成功）时带着收件起点：和对账筛选、空槽看门狗同一口径，
    // 继续有界只读核对到落地。没有收件起点的只读等待照旧在快查窗口后停下。
    const withinAutomaticWindow = remaining.some(([, pending]) => Date.now() - Math.max(pending.since, pending.autoWindowFrom || 0) < PENDING_AUTO_RECONCILE_WINDOW_MS
      && (!pending.compactDeferred && (!pending.recoveryOnly || !!pending.autoWindowFrom)
        || pending.compactDeferred?.ordinaryDispatchStarted === false && useAppStore.getState().replyAutoRecovery !== false));
    const readinessTail = useAppStore.getState().replyAutoRecovery !== false && remaining.some(([key, pending]) => {
      const tail = pendingOriginalReadinessTail.get(String(pending.requestId || ''));
      return tail?.key === key && tail.aiId === pending.aiId && tail.since === pending.since
        && tail.expectedAttempt === pending.expectedAttempt && tail.conversationKey === conversationKeyFor(pending.aiId)
        && (pending.compactDeferred?.ordinaryDispatchStarted === false
          || !pending.compactDeferred && tail.approvedPredecessor === (pending.expectedAttempt || 0) - 1)
        && Date.now() < tail.until;
    });
    if (remaining.length && (withinAutomaticWindow || readinessTail || Date.now() < pendingFastPollUntil)) schedulePendingPoll();
    else if (remaining.length) {
      // 有界自动核对：十分钟后不再每5秒常驻轮询。保留请求身份与转圈旁的小按钮，
      // 用户点星轨旁的重试会再做一次精确对账；取消则立即本地解锁。
      useChatStore.setState((s) => {
        const streams = { ...s.streams };
        for (const [key] of remaining) {
          const slot = streams[key];
          if (slot?.compactDeferred) continue;
          if (slot) streams[key] = { ...slot, recovering: true,
            recoveryPaused: !slot.roomId && !slot.content && !slot.thinking,
            statusText: slot.requestId && isFirstHandoffReadOnly(slot.requestId)
              ? '尚未确认送达，原消息已保留；不会自动重发' : '自动核对已暂停，可重试或取消' };
        }
        return { streams };
      });
    }
  };
  pendingPollTimer = setTimeout(() => void tick(), delay);
}
function restartPendingRecovery(): void {
  if (typeof document === 'undefined') return;
  // 二九〇批遗留竞态：后台前已经挂着的 setTimeout 在 iOS 冻结后，句柄仍非空；回来时旧代码
  // 因“timer存在”拒绝另起新轮询。若恰好第一次立即拉取早于回复完成，就永久停在“正在回复”。
  // 回前台立刻认领一次；早恢复层发现旧请求冻结超过1.2秒就另开新组，不等待旧Promise。
  // 仍未完成则从此刻起重启快/慢轮询，直到真正落地。
  pendingFastPollUntil = Date.now() + PENDING_FAST_WINDOW_MS;
  lookForUncertainPrivateReplies(true);
  cancelPendingPoll();
  useChatStore.setState((s) => {
    const streams = { ...s.streams };
    for (const [key, pending] of Object.entries(readPendingAll())) {
      const slot = streams[key];
      if (slot?.compactDeferred || pending.compactDeferred) continue;
      if (slot?.recoveryPaused && slot.requestId === pending.requestId) {
        streams[key] = { ...slot, recoveryPaused: false, updatedAt: Date.now(), statusText: '正在核对原回复…' };
      }
    }
    return { streams };
  });
  // 十分钟只是自动轮询上限，不是完成正文的有效期。每次真实回前台先有界核对原ID，
  // 不重放404发件箱、不自动重试GPT；只在仍有等待时兼容读取旧完成箱。
  // Both reads are zero-model and fence results by the current request identity.
  // A slow status endpoint must not block an already finished inbox reply.
  void Promise.allSettled([reconcilePendingRequestStates(true, '', true), recoverPendingOnce()]).finally(() => {
    if (Object.keys(readPendingAll()).length) schedulePendingPoll();
  });
}

function restorePendingFromVisibleSlot(key?: string, recoveryOnly = false): PendingEntry | null {
  const slots = useChatStore.getState().streams;
  const map = readPendingAll();
  const pairs: Array<[string, StreamSlot]> = key && slots[key]
    ? [[key, slots[key]]]
    : Object.entries(slots);
  let first: PendingEntry | null = null;
  let changed = false;
  for (const [slotKey, slot] of pairs) {
    const requestId = String(slot.requestId || '').trim();
    if (!requestId || cancelledRequestSet.has(requestId)) continue;
    if (!map[slotKey]) {
      map[slotKey] = {
        aiId: slot.aiId || 'companion',
        roomId: slot.roomId ?? null,
        since: Math.min(Date.now(), useChatStore.getState().messages.find((m) => m.role === 'user' && m.id === requestId)?.timestamp || Number(slot.updatedAt) || Date.now()),
        requestId,
        ...(slot.compactDeferred ? { compactDeferred: slot.compactDeferred, recoveryOnly: true } : {}),
        ...(recoveryOnly ? { recoveryOnly: true } : {}),
        chatSurface: slot.roomId
          ? (slot.gameAssistantMode ? 'group-game-assistant' : 'group-chat')
          : (slot.gameAssistantMode ? 'private-game-assistant' : 'private-chat'),
      };
      changed = true;
    }
    if (!first) first = map[slotKey];
  }
  if (changed) savePendingAll(map);
  return first;
}

// 恢复stream/小注只补原请求的只读凭据，不等于再次提交用户原话的许可。
function restorePendingFromRecoveryEvidence(key?: string): boolean {
  restorePendingFromVisibleSlot(key, true);
  const state = useChatStore.getState();
  const map = readPendingAll();
  let changed = false;
  for (const note of state.messages.slice(-80)) {
    const evidence = replyRecoveryNoticeIdentity(note, state.messages, Date.now());
    if (!evidence || cancelledRequestSet.has(evidence.requestId)) continue;
    const k = streamKey(evidence.aiId, evidence.roomId);
    if ((key && k !== key) || map[k] || (state.streams[k]?.requestId && state.streams[k].requestId !== evidence.requestId)) continue;
    if (state.messages.some((m) => m.role === 'assistant' && !isChatStateNotice(m) && !m.truncated
      && (m.aiId || 'companion') === evidence.aiId && (m.roomId ?? null) === evidence.roomId
      && (m.replyRequestId === evidence.requestId || (!note.recoveryRequestId && m.timestamp >= evidence.since)))) continue;
    map[k] = { ...evidence, chatSurface: evidence.chatSurface as ChatSurface | undefined, recoveryOnly: true };
    changed = true;
  }
  if (changed) savePendingAll(map);
  return key ? !!map[key] : !!Object.keys(map).length;
}

export async function rescuePendingRepliesNow(): Promise<{ checked: number; recovered: number; remaining: number }> {
  restorePendingFromVisibleSlot();
  const checked = Object.keys(readPendingAll()).length;
  if (!checked) return { checked: 0, recovered: 0, remaining: 0 };
  wsClient.ensureConnected();
  pendingFastPollUntil = Date.now() + PENDING_FAST_WINDOW_MS;
  lookForUncertainPrivateReplies(true);
  cancelPendingPoll();
  // 手动/系统医生救援永远先核对原 requestId，不新建请求；running 只继续等，completed 只补正文。
  await reconcilePendingRequestStates(true);
  if (Object.keys(readPendingAll()).length) await requestReplyInbox({ foreground: true });
  const remaining = Object.keys(readPendingAll()).length;
  if (remaining) schedulePendingPoll();
  return { checked, recovered: Math.max(0, checked - remaining), remaining };
}
// 三八四批·Fix(用户"切回App仍需等待思考,回复已生成却重新加载")：暖态回前台此前只做 replyRecovery
// 的一次性三拍抢收(0/120/320ms)，没有重启 chatStore 这边的快轮询窗——三拍若早于服务器写完回复，
// 就掉回 5000ms 慢拍或等 WS 探活重连，表现为“已生成却还在转圈”秒级空等。现在回前台且确有 pending 时
// 主动 restartPendingRecovery（进入 400ms/12秒秒现窗），把最坏 5 秒压到几百毫秒。
// 纯读现成完成箱、零模型、不碰缓存/会话/systemHash；无 pending 时直接 return=零请求，
// recoverPendingOnce→requestReplyInbox 自带 24ms 防抖，与 foregroundWake 同批唤醒会合并、不会重复打两次。
// 冷启动/切角色/回前台零模型预热稳定系统提示词缓存，避免用户点发送后 2 秒切后台时
// fireLightSend 仍卡在 4-7 秒的慢层 Supabase 读取里根本没发出去。同一角色在途去重，已热则零开销返回。
const rolePromptPrewarms = new Map<string, Promise<string>>();
export function prewarmRoleSystemPrompt(aiId: string): Promise<string> | undefined {
  if (!aiId) return undefined;
  const role = useAppStore.getState().roles.find((entry) => entry.id === aiId);
  if (!role || currentCachedRolePrompt(role)) return undefined;
  const existing = rolePromptPrewarms.get(aiId);
  if (existing) return existing;
  const task = buildRoleSystemPrompt(role).catch(() => '').finally(() => {
    if (rolePromptPrewarms.get(aiId) === task) rolePromptPrewarms.delete(aiId);
  });
  rolePromptPrewarms.set(aiId, task);
  return task;
}

if (typeof document !== 'undefined') {
  const wakePendingFastPoll = (): void => {
    void resumeStructuredDiaries();
    restorePendingFromRecoveryEvidence();
    if (!Object.keys(readPendingAll()).length) return; // 没有在等的回复 → 零请求
    restartPendingRecovery();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      const app = useAppStore.getState();
      if (!app.currentRoomId && app.currentAiId) void prewarmRoleSystemPrompt(app.currentAiId);
      wakePendingFastPoll();
    }
  });
  window.addEventListener('pageshow', wakePendingFastPoll);
  // 补上焦点回窗口：部分桌面/主屏 PWA 切回只可靠发 focus，visibilitychange/pageshow 可能漏发或早于
  // 服务器写完回复，导致"回复已生成却仍转圈"。focus 只在真有 pending 时才 restartPendingRecovery，零请求成本。
  window.addEventListener('focus', wakePendingFastPoll);
  window.addEventListener('online', wakePendingFastPoll);
  document.addEventListener('resume', wakePendingFastPoll);
  window.addEventListener('fall-reply-recovery-now', () => {
    void rescuePendingRepliesNow().then((detail) => {
      window.dispatchEvent(new CustomEvent('fall-reply-recovery-result', { detail }));
    });
  });
  window.addEventListener('fall-reply-retry', (rawEvent) => {
    const key = String((rawEvent as CustomEvent<{ key?: string }>).detail?.key || '');
    const pending = restorePendingFromVisibleSlot(key);
    if (!pending?.requestId) return;
    wsClient.ensureConnected();
    // A pointer without an original is not resend authority, even on this button.
    if (isFirstHandoffReadOnly(pending.requestId)) {
      void Promise.allSettled([reconcilePendingRequestStates(true, pending.requestId, true), recoverPendingOnce()]);
      return;
    }
    // 用户显式点「重试」：恢复核对窗与提示，并为仍在本地保留的冷缺席原件重装受控补交配额（仍严守服务端两次明确 404 出口锁）。
    pendingFastPollUntil = Date.now() + PENDING_FAST_WINDOW_MS;
    if (!pending.compactDeferred) {
      useChatStore.setState((s) => {
        const slot = s.streams[key];
        if (!slot || slot.compactDeferred || slot.rotationPending || slot.requestId !== pending.requestId) return {};
        return { streams: { ...s.streams, [key]: { ...slot, recoveryPaused: false, updatedAt: Date.now(), statusText: '正在核对原回复…' } } };
      });
      if (!pending.roomId && preparedChatTransport.hasPending(pending.requestId)) {
        preparedChatTransport.rearmColdAbsenceForUserRetry(pending.requestId);
        void preparedChatTransport.retry(pending.requestId);
      }
    }
    // 先查服务端精确状态：running只继续找回、completed只补正文；普通已授权重试仍走原合同。
    void reconcilePendingRequestStates(true, pending.requestId).finally(() => {
      if (Object.keys(readPendingAll()).length) schedulePendingPoll();
    });
  });
  window.addEventListener(HOLD_TERMINAL_ACTION_EVENT, (rawEvent) => {
    const detail = (rawEvent as CustomEvent<Partial<HoldTerminalActionDetail>>).detail || {};
    const aiId = String(detail.aiId || ''), messageId = String(detail.messageId || ''), requestId = String(detail.requestId || '');
    if (!aiId || !messageId || !requestId) return;
    if (detail.action === 'resend') void resendHoldTerminal(aiId, messageId, requestId);
    else if (detail.action === 'dismiss') {
      void stopHoldAutoResend(messageId, true, 'stopped', 'dismiss').then(stopped => { if (stopped) resolveHoldTerminalCard(messageId, 'dismissed'); });
    }
    else if (detail.action === 'open-window') void stopHoldAutoResend(messageId, true, 'stopped', 'open-window');
  });
  window.addEventListener('fall-reply-cancel', (rawEvent) => {
    const key = String((rawEvent as CustomEvent<{ key?: string }>).detail?.key || '');
    if (!key) return;
    const requestId = String(useChatStore.getState().streams[key]?.requestId || readPendingAll()[key]?.requestId || '').trim();
    if (requestId) {
      void fetch(`/api/chat/request/${encodeURIComponent(requestId)}/cancel`, {
        method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(6000),
      }).catch(() => {});
    }
    useChatStore.getState().interrupt(key);
  });
}
let restRecoveryWired = false;
function wireRestRecovery(): void {
  if (restRecoveryWired || typeof document === 'undefined') return;
  restRecoveryWired = true;
  setReplyInboxConsumer(applyRecoveredReplyInbox);
}

type ForgetMode = 'single' | 'rollback';

function invalidateForgottenContextCaches(aiIds: string[], roomId: string | null): void {
  const roles = [...new Set((aiIds || []).map(String).filter(Boolean))];
  invalidateMemoryReadCaches(roles);
  for (const roleId of roles) {
    // 消除已由服务器确认；不能让最后成功慢层继续携带被遗忘的材料。
    void invalidateManualWindowHandoff(roleId, contextForgetRevision(`solo:${roleId}`));
    invalidateRolePromptCache(roleId);
    dayThreadCache.delete(roleId);
    recentActivityCache.delete(roleId);
    recentActivityCache.delete(`${roleId}|normal`);
    recentActivityCache.delete(`${roleId}|minimal`);
    recentActivityCache.delete(`${roleId}|group`);
    crossDeviceChatCache.delete(roleId);
    continuityCardCache.delete(roleId);
    preferenceTailCache.delete(roleId);
    coldEventCache.delete(roleId);
    coldProfileCache.delete(roleId);
    landedLedger.delete(roleId);
    crossFeatureFacts.delete(roleId);
    bridgeLastAt.delete(`${roleId}|solo`);
    if (roomId) bridgeLastAt.delete(`${roleId}|${roomId}`);
    try { localStorage.removeItem(DEFER_KEY); } catch { /* 旧续发闹钟账清不了也不阻塞重置 */ }
    if (!roomId) {
      vibeTailCache.delete(roleId);
      personaBoxCache.delete(roleId);
      try {
        localStorage.removeItem(`vibe-cursor-${roleId}`);
        localStorage.removeItem(`persona-box-cursor-${roleId}`);
      } catch { /* 服务器真值与内存缓存已经清理 */ }
    }
  }
  if (roomId) {
    roomDigestCache.delete(roomId);
    famLineCache.clear();
  }
}

function purgeForgottenOutbox(ids: Set<string>): void {
  for (let i = outbox.length - 1; i >= 0; i--) {
    const item = outbox[i];
    if (item.kind !== 'silent' && ids.has(item.msg.id)) {
      outboxInFlight.delete(item);
      outbox.splice(i, 1);
    }
  }
  unresolvedRefs = unresolvedRefs.filter((row) => !ids.has(String(row?.msgId || '')));
  for (const id of ids) {
    restoredMsgIds.delete(id);
    gptAutoRetryCounts.delete(id);
    markRequestCancelled(id);
  }
  persistOutbox();
}

async function forgetStoredMessages(targetId: string, mode: ForgetMode): Promise<{ ok: boolean; msg: string; removed?: number }> {
  const store = useChatStore.getState();
  const foundTarget = store.messages.find((message) => message.id === targetId)
    || await cacheGet<Message>('messages', targetId).catch(() => undefined);
  if (!foundTarget) return { ok: false, msg: '没有找到这条消息，未执行删除' };
  let target: Message = foundTarget;
  const aiId = target.aiId || 'companion';
  const roomId = target.roomId || null;
  const scopeKey = historyStateKey(aiId, roomId);

  // 消除期间不允许同一会话继续生成；先停下并把已经显示的半截落盘，再重新读取精确删除范围。
  const activeKeys = Object.entries(store.streams).filter(([, slot]) => roomId
    ? slot.roomId === roomId
    : !slot.roomId && slot.aiId === aiId).map(([key]) => key);
  for (const key of activeKeys) useChatStore.getState().interrupt(key);
  const refreshedTarget = useChatStore.getState().messages.find((message) => message.id === targetId)
    || await cacheGet<Message>('messages', targetId).catch(() => undefined);
  if (refreshedTarget) target = refreshedTarget;

  let candidates: Message[];
  if (mode === 'rollback') {
    candidates = await cacheGetConversationMessagesFrom<Message>(historyScope(aiId, roomId), target.timestamp);
    const loaded = useChatStore.getState().messages.filter((message) =>
      message.timestamp >= target!.timestamp && (roomId
        ? message.roomId === roomId
        : !message.roomId && (message.aiId || 'companion') === aiId));
    const byId = new Map([...candidates, ...loaded].map((message) => [message.id, message]));
    candidates = [...byId.values()];
  } else {
    candidates = [target];
  }
  if (!candidates.length) return { ok: false, msg: '删除范围为空，未执行删除' };

  // 先跨标签页划出新的上下文代际并短暂停掉后台记忆写入：旧蒸馏/体感/群摘要即使晚到，也不能在
  // 服务器清理完成后把刚删的内容写回来。失败时只是暂停一分钟后台整理，不会删本机气泡。
  const appBeforeForget = useAppStore.getState();
  const preliminaryAiIds = roomId
    ? (appBeforeForget.rooms.find((row) => row.id === roomId)?.memberIds || [aiId])
    : [aiId];
  bumpContextForgetRevision(roomId ? `room:${roomId}` : `solo:${aiId}`);
  pauseMemoryWrites(preliminaryAiIds);

  try {
    const peekKey = typeof localStorage === 'undefined' ? '' : (localStorage.getItem('peek-key') || '').trim();
    const response = await fetch('/api/chat/forget', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(peekKey ? { 'x-peek-key': peekKey } : {}),
      },
      body: JSON.stringify({
        mode,
        aiId,
        roomId,
        roleIds: preliminaryAiIds,
        fromTimestamp: target.timestamp,
        messages: candidates.map((message) => ({
          id: message.id,
          role: message.role,
          timestamp: message.timestamp,
          aiId: message.aiId,
          roomId: message.roomId,
          replyRequestId: message.replyRequestId,
          replyCid: message.replyCid,
        })),
      }),
      signal: AbortSignal.timeout(180_000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result?.ok) throw new Error(result?.error || '服务器没有确认删除完成');
    // Legacy bubbles may only know their completion CID. Revoke the same-page
    // in-flight exact result before awaiting any local deletion or memory cleanup.
    if (!roomId) rememberForgottenPrivateReplyCids(aiId, candidates.filter(row => row.role === 'assistant' && !row.roomId).map(row => row.replyCid));
    for (const row of Array.isArray(result.roleSessionAuthorities) ? result.roleSessionAuthorities : []) {
      if (row?.aiId === aiId && Array.isArray(row.forgottenPrivateReplyCids)) {
        rememberForgottenPrivateReplyCids(aiId, row.forgottenPrivateReplyCids, true);
      }
    }
    const ids = new Set<string>([
      ...candidates.map((message) => message.id),
      ...(!roomId ? useChatStore.getState().messages.filter(row => row.role === 'assistant'
        && (row.aiId || 'companion') === aiId && privateReplyWasForgotten(aiId, row.roomId, row.replyCid)).map(row => row.id) : []),
      ...(Array.isArray(result.removedIds) ? result.removedIds.map(String) : []),
    ]);
    const affectedAiIds = [...new Set([
      ...preliminaryAiIds,
      ...candidates.map((message) => message.aiId || '').filter(Boolean),
      ...(Array.isArray(result?.memory?.affectedAiIds) ? result.memory.affectedAiIds.map(String) : []),
    ])];
    invalidateForgottenContextCaches(affectedAiIds, roomId);
    await forgetMessageActivityArtifacts([...ids]);
    await cacheDeleteMessagesDurably([...ids]);
    purgeForgottenOutbox(ids);

    const requestIds = new Set(candidates.flatMap((message) => [message.id, message.replyRequestId || '']).filter(Boolean));
    for (const requestId of requestIds) markRequestCancelled(requestId);
    const assistantMaterials = candidates.filter((message) => message.role === 'assistant').map((message) => ({
      aiId: message.aiId || aiId,
      id: `${message.aiId || aiId}:${message.id}`,
    }));
    await Promise.allSettled(assistantMaterials.map((row) => deletePersonalityMaterial(row.aiId, row.id)));

    const app = useAppStore.getState();
    app.forgetMessageArtifacts([...ids]);
    const rewindTo = Math.max(0, target.timestamp - 1);
    if (roomId) {
      const room = app.rooms.find((row) => row.id === roomId);
      for (const roleId of room?.memberIds || [...new Set(candidates.map((message) => message.aiId).filter(Boolean) as string[])]) {
        app.setMemoryDistillCursor(rotationCheckpointDistillKey(roleId, roomId), rewindTo);
        invalidatePreferenceTail(roleId);
        if (![...ids].every((id) => appliedForgottenIds.has(id))) bumpConvEpoch(roleSessionScope(roleId));
      }
    } else {
      app.setMemoryDistillCursor(rotationCheckpointDistillKey(aiId), rewindTo);
      invalidatePreferenceTail(aiId);
      if (![...ids].every((id) => appliedForgottenIds.has(id))) bumpConvEpoch(roleSessionScope(aiId));
    }
    for (const key of [...convAnchorTs.keys()]) if (key.includes(scopeKey)) convAnchorTs.delete(key);
    invalidateConversationHistory(scopeKey);
    for (const key of activeKeys) clearPending(key);
    useChatStore.setState((state) => {
      const streams = { ...state.streams };
      for (const [key, slot] of Object.entries(streams)) {
        if (roomId ? slot.roomId === roomId : !slot.roomId && slot.aiId === aiId) delete streams[key];
      }
      return {
        messages: state.messages.filter((message) => !ids.has(message.id)),
        streams,
        historyReady: { ...state.historyReady, [scopeKey]: true },
      };
    });
    return { ok: true, msg: mode === 'rollback' ? `已彻底回溯 ${ids.size} 条消息` : '这条消息已从可控线路彻底消除', removed: ids.size };
  } catch (error: any) {
    return { ok: false, msg: `没有假装删成功：${String(error?.message || error).slice(0, 120)}` };
  }
}

export const useChatStore = create<ChatState>((set, get) => ({
  messages: [],
  historyHasEarlier: {},
  historyReady: {},
  streams: {},
  liveFlow: {},
  isConnected: false,
  sessionId: null,
  tokenUsage: [],
  isStartupPhase: false,

  init: () => {
    void resumeStructuredDiaries();
    // 先接上 main.tsx 启动前就发出的回复箱预取。若服务器早已完成，consumer 会在这里同步落地并清 pending。
    // 仍未完成时必须从首帧就恢复“正在回应”：旧版故意等1秒且渲染层又隐藏 recovering 空槽，
    // 用户切回App会先看到一段毫无反馈的空窗，误以为消息/回复没回来；现在占位同步恢复，
    // 同一帧若完成包已到会立刻被回复替换，不额外等待、不调用模型。
    wireRestRecovery();
    const p0 = readPendingAll();
    if (Object.keys(p0).length) {
      set((state) => {
        const streams0 = { ...state.streams };
        let changed = false;
        for (const [k, p] of Object.entries(p0)) {
          if (streams0[k]) continue;
          // 二〇二六〇九一一批：恢复槽用“现在”当活点，不沿用几小时前的旧 since——否则看门狗
          // 第一拍就把它当卡死清掉，用户回来看到“标志消失、没回复、也没小注”。
          streams0[k] = { content: '', thinking: '', messageId: null, aiId: p.aiId, roomId: p.roomId, requestId: p.requestId, updatedAt: Date.now(), recovering: true, statusText: '正在找回这条回复…', gameAssistantMode: p.chatSurface === 'private-game-assistant' || p.chatSurface === 'group-game-assistant' };
          if (p.compactDeferred) streams0[k] = { ...streams0[k], compactDeferred: p.compactDeferred,
            recovering: false, recoveryPaused: true, statusText: p.compactDeferred.reason === 'physical-burden-incomplete'
              ? '原窗口的用量证据不完整，原请求已保留' : '同窗压缩等待中，原请求已保留' };
          changed = true;
        }
        return changed ? { streams: streams0 } : state;
      });
      // 〇九一一批：刷新后同一 requestId 的整理/换窗状态也要接回来（纯本地账本，零请求）。
      restoreFlowJournalState();
    }
    // 先清空旧监听再注册：StrictMode/热更新会多次调用 init，不清就会叠加监听器、
    // 同一个流式字被处理 N 遍，导致输出整段重复结巴。clear+重注册保证恰好一份。
    // 一七一批：必须先注册、最后再 connect；旧顺序存在首个“已连接”事件发出后监听才挂上的窗口，
    // 底层 socket 明明 OPEN，界面却永远停在“连接中”。
    wsClient.clearHandlers();

    // 二六四批·"秒现"：告诉 ws 层"当前有没有在等的回复"，有就让回前台探活判死窗口收紧到0.9秒，
    // 那条后台已生成好的回复更快被重连认领回来。零成本(只读 pending 计数)。
    wsClient.setPendingChecker(() => Object.keys(readPendingAll()).length > 0);
    // 完全杀掉App再打开时，pageshow经常早于React/store初始化：旧代码错过事件后只恢复“正在回复”气泡，
    // 却没启动HTTP补拉。这里用刚读到的持久pending主动补启动；没有pending时零请求。
    if (Object.keys(p0).length) restartPendingRecovery();
    // 农场真实动作也有独立持久回程箱；只有确实存在未完成凭据时才加载小游戏分块并续跑。
    // 同requestId由服务器幂等，不重复偷菜/扣钱，不新增“重新选择”Claude轮。
    try {
      if (localStorage.getItem('xy_farm_trip_outbox_v1')) void import('./farmingStore').then((m) => m.resumePendingFarmTrips());
    } catch { /* 隐私模式读不到localStorage不影响聊天 */ }
    armSearchRecovery(); // 联网二趟在页面被系统清掉后，用同一请求号续跑；没有凭据时零动作。

    wsClient.on('connection_status', ({ connected }) => {
      // 新 socket 必须先收到服务器原窗正本，才允许随机本地 key 的排队请求出发。
      if (!connected) { roleAuthorityReady = false; markRoleSessionAuthoritiesPending(); roleAuthoritySync++; }
      set({ isConnected: connected && roleAuthorityReady });
      // 一六五批：断线期间攒下的排队消息，连上的瞬间立刻替用户补发（稍等300ms让恢复流程先跑）。
      if (connected && roleAuthorityReady) {
        setTimeout(flushOutbox, 300);
        armSearchRecovery();
        void catchUpSyncJournal().then((events) => {
          const shouldRecover = events.some((event) => event.entityType === 'reply'
            || (event.entityType === 'request' && event.payload?.state === 'completed'));
          if (shouldRecover && Object.keys(readPendingAll()).length) void recoverPendingOnce();
        });
      }
    });

    // 三四〇批·服务器接单回执：原始消息只有到这里才从持久发送箱删除。硬杀App/切网导致ACK丢失时，
    // 同requestId重放由服务器幂等拦截，只补回执，不会重复生成第二条回复。
    wsClient.on('send_accepted', (data) => {
      const requestId = String(data?.clientRequestId || '');
      if (/^(completed|failed|interrupted|cancelled)$/.test(String(data?.requestState || ''))) {
        pendingStateProbeAt.delete(requestId);
        void reconcilePendingRequestStates(true);
        return;
      }
      if (!isCurrentRequestReceipt(requestId, data?.attemptNo)) {
        pendingStateProbeAt.delete(requestId);
        void reconcilePendingRequestStates(true);
        return;
      }
      markVisionAccepted(requestId);
      acknowledgeOutboxRequest(requestId, false, data?.attemptNo);
      // ACK本身也可能是重复请求的终态回执。以前 completed/failed 仍傻等下一轮5秒轮询；
      // 现在立即精确对账，completed补现成正文，failed/interrupted进入有限恢复出口。
      if (requestId && /^(deferred|completed|failed|interrupted|cancelled)$/.test(String(data?.requestState || ''))) {
        pendingStateProbeAt.delete(requestId);
        void reconcilePendingRequestStates(true);
      }
    });

    wsClient.on('connected', async (data) => {
      const connectedEpoch = wsClient.connectionEpoch;
      flushStreamDeltas(); // 先清旧连接待刷增量，再接服务器快照；新连接增量由WS顺序闸等待。
      await syncRoleSessionAuthority(data);
      if (connectedEpoch !== wsClient.connectionEpoch) return;
      if (roleAuthorityReady) {
        setTimeout(flushOutbox, 300);
        armSearchRecovery();
      }
      void catchUpSyncJournal().then((events) => {
        if (events.some((event) => event.entityType === 'reply'
          || (event.entityType === 'request' && event.payload?.state === 'completed'))
          && Object.keys(readPendingAll()).length) void recoverPendingOnce();
      });
      // 服务器握手首帧也是连接成功的权威信号；与 onopen 双保险，修 PWA 恢复后的状态错位。
      set({ isConnected: roleAuthorityReady });
      useActivityStore.getState().syncServer((data as any).activities);
      const cloudPlans: CloudGroupPlanView[] = Array.isArray((data as any).cloudGroupPlans) ? (data as any).cloudGroupPlans : [];
      for (const plan of cloudPlans) {
        applyCloudGroupPlanView(plan);
        if (plan.status === 'paused' && plan.checkpoint) void resumeCloudGroupCheckpoint(plan);
      }
      const cloudCompletions = cloudPlans.flatMap(plan => Array.isArray(plan.completions) ? plan.completions : []);
      const diaryCompletedReplies: any[] = [
        ...cloudCompletions,
        ...(Array.isArray((data as any).lastCompletedList) && (data as any).lastCompletedList.length
          ? (data as any).lastCompletedList : (data.lastCompleted ? [data.lastCompleted] : [])),
      ];
      const diaryDeferred = diaryCompletedReplies.some(lc => String(lc?.content || '').includes('日记原件'))
        ? await prepareCompletedDiaryReplies(diaryCompletedReplies, false) : new Set<any>();
      if (connectedEpoch !== wsClient.connectionEpoch) return;
      const { messages } = get();
      const updatedMessages = [...messages];
      // 性能(2026-07-10 治"切后台回来聊天框卡")：每次回前台都可能触发重连→'connected'，
      // 以前无条件 set 全新 messages/streams 数组 → 整列气泡(磨砂玻璃)全部重渲染重绘。
      // 现在记录"真的有没有变"，什么都没变就不动 store，回前台零重渲。
      let msgChanged = false;
      let streamsChanged = false;
      const pendingMap = readPendingAll();

      // 恢复"离开期间已生成完的那条回复"(切后台/关App错过了 result)。按后端给的来源(aiId/roomId)归位，不再写死name。
      // 两处关键修复(治"同一条回复重复出现好几次")：
      //  ① 先剥括号协议再比对/落消息——已落库的消息是剥过协议的，拿【原始未剥】的 lastCompleted 去比，
      //     只要回复里带过 [牵挂:…]/[心理:…] 前300字就对不上 → 每次切前台强制重连(visibilitychange 会 forceReconnect)
      //     都误判"新回复"再落一条。这正是重复的主根因，也顺带修了"牵挂/碎碎念协议漏显在气泡里"(恢复路径以前不剥协议)。
      //  ② 统一走 isDupAssistantMsg 幂等防线(同会话+同内容+10分钟内=重复)。
      // A1 断流找回：服务器现在按会话整包给"10分钟内说完的回复"(lastCompletedList)；
      // 老后端只有单条 lastCompleted → 兜底包一层数组，逻辑同一套。每条都走幂等去重防线。
      const lcList: any[] = diaryCompletedReplies;
      const lcKeys = new Set<string>();
      const completedRequestIds = new Set<string>();
      const completedBodies = new Map<any, Message | undefined>();
      const storageCompletions: Array<() => Promise<void>> = [];
      // 一七五批·治"小注让按发送键、回复又自己接上"的自相矛盾：结算路(claude_event result)落地会撤看门狗小注，
      // 但重连认领(recovered-)/孤儿找回(reconnect-)这两条旁路以前不撤——切后台再回来最常走这两条路，
      // 用户看到"没等到回复，点发送键重试"的小注和自动接上的回复同框。记下真落了回复的会话，最后统一撤小注。
      const committedNotes: Array<{ requestId: unknown; cid: unknown }> = [];
      for (const lc of lcList) {
        if (!lc || !lc.content) continue;
        if (diaryDeferred.has(lc)) continue;
        if (cancelledRequestSet.has(String(lc.requestId || '').trim())) continue;
        const lcAiId: string = lc.aiId || 'companion';
        const lcRoomId: string | null = lc.roomId ?? null;
        if (privateReplyWasForgotten(lcAiId, lcRoomId, lc.cid)) continue;
        const recoveredGameAssistant = recoveredGameAssistantMode(lc.chatSurface, lcAiId, lcRoomId);
        const lcKey = streamKey(lcAiId, lcRoomId);
        const pendingForLc = pendingMap[lcKey];
        // 当前会话已经在等一条带requestId的新请求时，握手整包里的上一轮完成包不能冒充本轮回复。
        // 没有pending的会话仍保留原“找回离线期间漏掉的主动/普通消息”能力。
        if (pendingForLc && !completedMatchesPending(lc, pendingForLc)) continue;
        const recoveredRaw = collapseExactRepeatedAssistantPayload(lc.content);
        const lcInner = extractInnerVoicePreservingArtifacts(recoveredRaw); // 心声与官方thinking分开恢复（抽取器仍兼容历史标签）
        const displayOnly = recoveredAssistantVisibleText(recoveredRaw, lcAiId, recoveredGameAssistant);
        const replyMessageId = canonicalReplyMessageId(
          { requestId: lc.requestId, cid: lc.cid, timestamp: lc.timestamp },
          `recovered-${lc.timestamp}`,
        );
        if (appliedForgottenIds.has(replyMessageId)) continue;
        const staleNoteIds = new Set(replyRecoveryNoticeIds(updatedMessages, lc, Date.now()));
        const hasRecoveredAction = !recoveredGameAssistant && hasRepeatableFeatureDirective(recoveredRaw);
        const previouslyClaimed = !!lc.requestId && landedRequestSet.has(String(lc.requestId).trim());
        const claimed = claimCompletedReply(lc.cid, lc.requestId, hasRecoveredAction);
        const matchingReplyIndex = updatedMessages.findIndex((m) => m.role === 'assistant' && !m.isSystem
          && (m.aiId || 'companion') === lcAiId && (m.roomId ?? null) === lcRoomId && sameReplyMessageIdentity(
            { id: m.id, replyRequestId: m.replyRequestId, replyCid: m.replyCid },
            { id: replyMessageId, replyRequestId: lc.requestId, replyCid: lc.cid },
          ));
        const hasMatchingVisibleReply = matchingReplyIndex >= 0 && !updatedMessages[matchingReplyIndex].truncated
          && !!String(updatedMessages[matchingReplyIndex].content || '').trim();
        const age = Date.now() - Number(lc.timestamp || 0);
        // 极端冻结窗：传输账已经记成“认领”，但气泡尚未写进IndexedDB/React，pending又被结束事件清掉。
        // 完成包requestId与本机最后一条未回答用户消息精确相等时，允许补落一次；不是靠时间猜。
        const repairUnanswered = completedReplyRepairsUnansweredUser(lc, updatedMessages, hasRecoveredAction)
          || (!pendingForLc && previouslyClaimed && !hasRecoveredAction && !hasMatchingVisibleReply
            && age >= 0 && age <= 60 * 60_000)
          || claimedReplyNeedsRepair(claimed, pendingForLc, hasMatchingVisibleReply, hasRecoveredAction,
            !!lc.requestId && lc.requestId === pendingForLc?.requestId, hasMatchingVisibleReply);
        const wdFpHit2 = !repairUnanswered && !!displayOnly && watchdogLandedFp.has(wdFp(lcAiId, lcRoomId, displayOnly))
          && updatedMessages.some((m) => m.role === 'assistant' && !m.isSystem && (m.aiId || 'companion') === lcAiId
            && (m.roomId ?? null) === lcRoomId && m.content === displayOnly
            && !(lc.requestId && m.replyRequestId && lc.requestId !== m.replyRequestId));
        const isDup = (!claimed && !repairUnanswered)
          || hasMatchingVisibleReply
          // 一八五批：看门狗已把这条落过地(没cid可记)——查指纹账本拦住重放。(一八七批:指纹带aiId/roomId作用域)
          || wdFpHit2
          // 一八五批·拆掉5秒盲判：老写法"同会话5秒内有任意assistant消息=重复"完全不比内容——
          // 历史上自动连发两条间隔<5秒时，认领回来的那条会被误杀=真丢消息。cid硬去重+内容判重已够用。
          || (!repairUnanswered && !!displayOnly && isDupAssistantMsg(updatedMessages, { id: replyMessageId, content: displayOnly, aiId: lcAiId, roomId: lcRoomId, timestamp: lc.timestamp, replyRequestId: lc.requestId, replyCid: lc.cid }, lastUserTsOf(updatedMessages, lcAiId, lcRoomId)));
        let landedVisible = hasMatchingVisibleReply;
        if (!isDup) {
          // 与实时result同口径：协议-only完成包也要真正发车，并给用户一个动作回执；以前在这里
          // 因cleanContent为空被直接吞掉。只在cid/内容均确认未落地后执行，避免重连重放动作。
          // 一五三〇批：与HTTP抢收路同修——恢复分支统一先补记录类结算（记住/深记/记录类features），
          // 纯记录类完成包不再被剥空丢弃；钓/农特批(full)行为原样、只是补上了记住/深记提取。
          const settled2 = settleSideRecordProtocols(lcAiId, recoveredRaw, { cid: lc.cid, requestId: lc.requestId, roomId: lcRoomId, features: hasRecoveredAction ? 'full' : 'record', gameAssistantMode: recoveredGameAssistant });
          const cleanContent = recoveredAssistantVisibleText(settled2.text, lcAiId, recoveredGameAssistant);
          if (hasRecoveredAction) {
            markActionCidHandled(lc.cid);
            markActionRequestHandled(lc.requestId);
            landedVisible = true;
          }
          // 二五二批·自审探子：收尾清扫/看门狗刚落过这轮的**半截**(带truncated标记)时，认领回来的完整版
          // 原地升级那条消息，不再并排追加一条(半截+完整两条重复)。
          let partialIdx = matchingReplyIndex;
          for (let pi = updatedMessages.length - 1; partialIdx < 0 && pi >= 0; pi--) {
            const pm = updatedMessages[pi];
            if (pm.role === 'assistant' && pm.truncated
              && !(pm.replyRequestId && (lc.requestId || !lcRoomId) && pm.replyRequestId !== lc.requestId)
              && (pm.roomId || null) === (lcRoomId || null) && (pm.aiId || 'companion') === lcAiId
              && Date.now() - pm.timestamp < 10 * 60000
              && looksLikePartialOf(pm.content, cleanContent)) { partialIdx = pi; break; } // 二五三批：内容弱相关护栏，防跨轮误配
          }
          if (cleanContent && partialIdx >= 0) {
            const upgraded: Message = {
              ...updatedMessages[partialIdx],
              content: cleanContent,
              thinking: lc.thinking || updatedMessages[partialIdx].thinking,
              innerVoice: lcInner.innerVoice || updatedMessages[partialIdx].innerVoice,
              truncated: undefined,
              isStreaming: undefined,
              recoveryRequestId: undefined, recoverySince: undefined, recoveryChatSurface: undefined,
              replyRequestId: String(lc.requestId || '').trim() || undefined,
              replyCid: String(lc.cid || '').trim() || undefined,
              capabilityTraces: settled2.traces.length ? settled2.traces.slice(0, 3) : updatedMessages[partialIdx].capabilityTraces, // 一五三〇批
              ...recoveredReplyTokenFields(lc), // 一〇一七·B10补遗
            };
            updatedMessages[partialIdx] = upgraded;
            msgChanged = true;
            committedNotes.push({ requestId: lc.requestId, cid: lc.cid });
            markCidLanded(lc.cid);
            landedVisible = true;
          } else if (cleanContent) {
            const msg: Message = {
              id: replyMessageId,
              role: 'assistant',
              content: cleanContent,
              thinking: lc.thinking || undefined,
              innerVoice: lcInner.innerVoice || undefined,
              timestamp: lc.timestamp,
              aiId: lcAiId,
              roomId: lcRoomId || undefined,
              replyRequestId: String(lc.requestId || '').trim() || undefined,
              replyCid: String(lc.cid || '').trim() || undefined,
              capabilityTraces: settled2.traces.length ? settled2.traces.slice(0, 3) : undefined, // 一五三〇批：旁路也留能力示例
              ...recoveredReplyTokenFields(lc), // 一〇一七·B10补遗
            };
            updatedMessages.push(msg);
            msgChanged = true;
            committedNotes.push({ requestId: lc.requestId, cid: lc.cid });
            landedVisible = true;
            // 二六七批（用户0720"切后台回来等很久才显示"）：重连认领回来的回复=你不在时早写好的整条，
            // 一律【瞬间整条显示】，不再逐字慢慢打（一四二批那种逐字重放会让长回复看着"冒了几十秒才出全"=用户说的等很久）。
            // 原二四四批"看过半截才瞬显"的判据取消——不管看没看过半截，恢复回来的都直接整条亮出来。不打断在途实时流(那条走 streams 槽，不经这里)。
          } else if (String(recoveredRaw || '').trim()) landedVisible = true;
        } else if (wdFpHit2) {
          // 一五三〇批·补账不落屏（与HTTP抢收路同款）：看门狗按“半截”落过地、这里被指纹判重拦下，
          // 记录类协议从未结算——补结算一次并给那条消息撤 truncated/补痕迹。
          const settled2 = settleSideRecordProtocols(lcAiId, recoveredRaw, { cid: lc.cid, requestId: lc.requestId, roomId: lcRoomId, features: 'record', gameAssistantMode: recoveredGameAssistant });
          if (upgradeWatchdogLandedMessage(updatedMessages, lcAiId, lcRoomId, displayOnly, lc, settled2.traces)) {
            msgChanged = true;
            landedVisible = true;
            committedNotes.push({ requestId: lc.requestId, cid: lc.cid });
          }
        }
        if (!landedVisible) continue;
        completedBodies.set(lc, updatedMessages.find((m) => m.role === 'assistant' && !m.isSystem
          && !m.truncated && (m.aiId || 'companion') === lcAiId && (m.roomId ?? null) === lcRoomId
          && sameReplyMessageIdentity(m, { id: replyMessageId, replyRequestId: lc.requestId, replyCid: lc.cid })));
        lcKeys.add(lcKey);
        if (lc.requestId) completedRequestIds.add(String(lc.requestId));
        const completedMessageId = completedBodies.get(lc)?.id;
        if (completedMessageId) staleNoteIds.delete(completedMessageId);
        if (staleNoteIds.size) {
          for (let i = updatedMessages.length - 1; i >= 0; i--) if (staleNoteIds.has(updatedMessages[i].id)) updatedMessages.splice(i, 1);
          for (const id of staleNoteIds) void cacheDelete('messages', id);
          msgChanged = true;
        }
        settleRecoveredFlowForRequest(lcKey, lc.requestId);
        acknowledgeOutboxRequest(lc.requestId, true, lc.attemptNo);
        clearFlowJournalEntry(String(lc.requestId || '')); // 〇九一一批：完成包认领=该回合结束，撤整理/换窗账本
      }

      // 多会话并行版恢复：先把每条"还没结果"的会话都还原成思考中，再按服务器状态逐条校正——
      // 只结掉"确认已完成"的那一条，别的角色还在生成的照常转，互不误伤。
      const streams = { ...get().streams };
      for (const [k, p] of Object.entries(pendingMap)) {
        if (!streams[k]) { streams[k] = { content: '', thinking: '', messageId: null, aiId: p.aiId, roomId: p.roomId, requestId: p.requestId, updatedAt: Date.now(), recovering: true }; streamsChanged = true; }
      }
      const bufKeys = new Set<string>(); // 二三四批·审计#2：多条半截流全护住(lastCompleted清理/孤儿清扫都跳过)
      // 新后端整包下发全部半截流(streamBuffers)——群聊round0多成员并行时每条都能续上前缀；
      // 老后端只有单条streamBuffer照旧兜底。
      const bufList: any[] = Array.isArray(data.streamBuffers) && data.streamBuffers.length
        ? data.streamBuffers
        : (data.streamBuffer ? [data.streamBuffer] : []);
      for (const sb of bufList) {
        if (!sb) continue;
        if (cancelledRequestSet.has(String(sb.requestId || '').trim())) continue;
        // 服务器还在流式输出 → 恢复到"对应会话"的槽(按后端来源，任何通道都能续上，修 B/reclaude 切后台卡住)。
        const bAiId: string = sb.aiId || 'companion';
        const bRoomId: string | null = sb.roomId ?? null;
        const k2 = streamKey(bAiId, bRoomId);
        const pendingForBuf = pendingMap[k2];
        if (pendingForBuf?.requestId && sb.requestId && pendingForBuf.requestId !== sb.requestId) continue;
        // 权威同步的await期间HTTP可能已落完整正文；旧快照不能复活同一请求的半截槽。
        // 认领账或truncated半截不是落地证明，另一轮同角色正文也不能拦当前流。
        if (sb.requestId && (completedRequestIds.has(String(sb.requestId)) || updatedMessages.some((m) =>
          m.role === 'assistant' && !m.isSystem && !m.truncated
          && (m.aiId || 'companion') === bAiId && (m.roomId ?? null) === bRoomId
          && sameReplyMessageIdentity(m, { id: canonicalReplyMessageId({ requestId: sb.requestId }), replyRequestId: sb.requestId })
        ))) continue;
        bufKeys.add(k2);
        const cur = streams[k2];
        if (cur?.compactDeferred || pendingForBuf?.compactDeferred) continue;
        if (sb.content || sb.thinking) settleRecoveredFlowForRequest(k2, sb.requestId);
        streams[k2] = {
          content: sb.content || '',
          thinking: sb.thinking || '',
          messageId: cur?.messageId || `msg-${Date.now()}-${bAiId}`,
          aiId: bAiId, roomId: bRoomId, requestId: sb.requestId || pendingForBuf?.requestId, updatedAt: Date.now(), recovering: false,
          recoveredFlowRequestId: String(sb.requestId || '').trim(),
        };
        streamsChanged = true;
      }
      // 离开期间已经生成完（上面已把恢复的回复加进来）→ 逐条清对应会话的"思考中"。
      for (const lc of lcList) {
        if (!lc) continue;
        const lcKey = streamKey(lc.aiId || 'companion', lc.roomId ?? null);
        // 只有上面通过requestId/时间护栏、真正被当前连接认领的完成包才有资格清pending。
        // 旧完成箱里同角色上一轮的包不能把这一轮“正在回应”提前撤掉。
        if (!lcKeys.has(lcKey) || (lc.requestId && !completedRequestIds.has(String(lc.requestId)))) continue;
        if (bufKeys.has(lcKey)) continue;
        const p = pendingMap[lcKey];
        if (!p || completedMatchesPending(lc, p)) {
          const slot = streams[lcKey];
          if (slot?.requestId && lc.requestId && slot.requestId !== lc.requestId) continue;
          // 与HTTP一致，写入并读回原文后才按最新请求身份释放这个成员槽。
          storageCompletions.push(() => finishRecoveredReplyAfterStorage(lcKey, lc, completedBodies.get(lc)));
        }
      }
      // 重连即刻结算孤儿回复：那些"服务器已不在流(不在 streamBuffer)、也不在刚认领的整包里"、但本地还留着半截内容的槽——
      // 多半是你切后台/退App时它其实已经生成完 → 以前要干等 180 秒看门狗。现在重连当场把有内容的落成消息、清掉"思考中"。
      // **只结算"有内容"的**；空槽(可能是刚发出、还在路上的慢回复，如 gpt-5.5-thinking)留给看门狗/MAX_PENDING，避免误杀。
      for (const [k, slot] of Object.entries(streams)) {
        if (bufKeys.has(k) || lcKeys.has(k)) continue;
        // 快照缺席不是完成证据；仍对应精确 pending 的正文交给原请求恢复链。
        if (slot.requestId && pendingMap[k]?.requestId === slot.requestId) continue;
        const body = (slot.content || '').trim();
        if (!body) continue;
        const inner = extractInnerVoicePreservingArtifacts(body);
        const content = guardStickerLibraryText(slot.aiId, cleanAssistantVisibleText(body, slot.aiId));
        const privateSlot = !slot.roomId;
        const requestId = privateSlot ? String(slot.requestId || '').trim() : '';
        const fallbackId = slot.messageId || `reconnect-${slot.aiId}-${k}`;
        const id = requestId ? canonicalReplyMessageId({ requestId }) : fallbackId;
        const revoked = privateSlot && (cancelledRequestSet.has(requestId)
          || appliedForgottenIds.has(id) || appliedForgottenIds.has(fallbackId));
        if (!revoked && content && !updatedMessages.some((m) => m.id === id)
          && !isDupAssistantMsg(updatedMessages, { content, aiId: slot.aiId, roomId: slot.roomId, timestamp: Date.now(),
            replyRequestId: requestId || undefined }, lastUserTsOf(updatedMessages, slot.aiId, slot.roomId))) {
          // A private orphan only preserves previously visible text; a server snapshot
          // without this request is not evidence that the reply completed.
          const m: Message = { id, role: 'assistant', content, thinking: slot.thinking || undefined, innerVoice: inner.innerVoice || undefined, timestamp: Date.now(), aiId: slot.aiId, roomId: slot.roomId || undefined,
            ...(privateSlot ? { truncated: true, replyRequestId: requestId || undefined } : {}) };
          updatedMessages.push(m);
          if (privateSlot) storageCompletions.push(() => cacheInsertMessageIfMissing(m).catch(() => {}));
          else cacheSet('messages', m.id, m);
          msgChanged = true;
          // 二四四批·治"切后台回来像重新生成了一遍"（用户0719报告）：孤儿槽里的内容用户离开前**正看着它流**，
          // 找回时再从第一个字逐字重放，看起来就像TA把同一条又答了一次（实际只生成了一次、额度只花一次）。
          // 这条路改瞬显不打字；lastCompleted 那条路（离开期间才写完、用户一个字没见过）保留逐字新鲜感。
        }
        delete streams[k];
        // The old private stream may predate a different pending even if it has no request ID.
        if (!privateSlot || !pendingMap[k]) {
          clearPending(k);
          resolveGroupTurn(k);
        }
        streamsChanged = true;
      }
      // 什么都没变(最常见：切前台例行重连) → 不动 store，不触发任何重渲染。
      if (!msgChanged && !streamsChanged && get().sessionId === data.sessionId) {
        await Promise.all(storageCompletions.map((finish) => finish()));
        return;
      }
      set({
        sessionId: data.sessionId,
        ...(msgChanged ? { messages: updatedMessages } : {}),
        ...(streamsChanged ? { streams } : {}),
      });
      if (msgChanged && typeof noteChatReplyCommitted === 'function') for (const note of committedNotes) noteChatReplyCommitted(note.requestId, note.cid);
      // 〇九一一批：重连把槽位恢复好后，同一 requestId 的整理/换窗显示状态也接回来。
      restoreFlowJournalState();
      await Promise.all(storageCompletions.map((finish) => finish()));
    });

    wsClient.on('role_session_authority', async (data) => {
      if (await syncRoleSessionAuthority(data)) setTimeout(flushOutbox, 300);
    });

    wsClient.on('cloud_group_progress', (data) => {
      if (data?.plan) applyCloudGroupPlanView(data.plan as CloudGroupPlanView);
    });
    wsClient.on('activity_progress', (data) => {
      useActivityStore.getState().upsertServer(data?.activity);
    });
    wsClient.on('minecraft_remote_chat', (data) => {
      const aiId = typeof data?.aiId === 'string' ? data.aiId.trim() : '';
      const content = typeof data?.content === 'string' ? data.content.trim() : '';
      const sourceIdentity = typeof data?.id === 'string' ? data.id.trim() : '';
      const at = Number(data?.at);
      if (!aiId || !content || !sourceIdentity || !Number.isFinite(at)) return;
      const timestamp = Math.max(1, Math.floor(at));
      if (data?.kind === 'user') {
        get().pushRemoteUserMessage(aiId, content, timestamp, sourceIdentity);
      } else if (data?.kind === 'assistant') {
        get().pushAssistantMessage(aiId, content, undefined, false, false, undefined, timestamp, sourceIdentity);
      }
    });
    wsClient.on('cloud_group_checkpoint', (data) => {
      if (!data?.plan) return;
      const plan = data.plan as CloudGroupPlanView;
      applyCloudGroupPlanView(plan);
      void resumeCloudGroupCheckpoint(plan);
    });

    wsClient.on('claude_event', async (data) => {
      const event = data.event;
      // 后端给每个事件打了来源标签(哪个角色/群聊)。据此把流式增量归到对应会话槽——多角色同时回复也不串。
      const evtAiId: string = data.aiId || 'companion';
      const evtRoomId: string | null = data.roomId ?? null;
      const key = streamKey(evtAiId, evtRoomId);
      if (event.type === 'result' && privateReplyWasForgotten(evtAiId, evtRoomId, event.cid)) return;
      if (event.type === 'result' && String(event.result || get().streams[key]?.content || '').includes('日记原件')) {
        const originalSlot = get().streams[key];
        const originalContent = originalSlot?.content || '';
        const suppliedRequestId = String(data?.requestId || event?.requestId || '').trim();
        const canonicalSource = !suppliedRequestId && event.cid ? get().messages.find(m => m.role === 'assistant'
          && m.aiId === evtAiId && (m.roomId ?? null) === evtRoomId && m.replyCid === event.cid && !!m.replyRequestId) : undefined;
        const requestId = suppliedRequestId || canonicalSource?.replyRequestId || '';
        const accepted = () => {
          const live = get().streams[key];
          const liveExpected = String(live?.requestId || readPendingAll()[key]?.requestId || '').trim();
          const hold = live?.compactDeferred || readPendingAll()[key]?.compactDeferred;
          const orphan = !evtRoomId && !!requestId && get().messages.some(m => {
            const evidence = replyRecoveryNoticeIdentity(m, get().messages, Date.now());
            return evidence?.requestId === requestId && evidence.aiId === evtAiId && !evidence.roomId;
          });
          return diaryReplyAllowed(evtAiId, { requestId, cid: event.cid, roomId: evtRoomId })
            && !(hold?.requestId === requestId)
            && (typeof event.result === 'string' && !!event.result.trim() || live?.content === originalContent)
            && (orphan || !!canonicalSource || !!requestId && !!liveExpected && requestId === liveExpected
              || !!evtRoomId && !!data.aiId && typeof event.result === 'string' && !!event.result.trim());
        };
        const explicitMode = gameAssistantModeFromSurface((data as any).chatSurface);
        const diaryGameMode = explicitMode ?? originalSlot?.gameAssistantMode ?? recoveredGameAssistantMode(undefined, evtAiId, evtRoomId);
        const raw = typeof event.result === 'string' && event.result.trim() ? event.result : originalSlot?.content || '';
        const preparedDiary = diaryGameMode ? true : prepareStructuredDiaryReply(evtAiId, raw,
          { requestId, cid: event.cid, roomId: evtRoomId }, accepted);
        if (preparedDiary !== true && !(await preparedDiary)) {
          const requestId = String(data?.requestId || event?.requestId || originalSlot?.requestId || '').trim();
          set(s => {
            const slot = s.streams[key];
            if (!slot || slot.requestId !== requestId) return s;
            return { streams: { ...s.streams, [key]: { ...slot, statusText: '日记原件还未安全存妥，原回复已保留，等待恢复' } } };
          });
          return;
        }
        // Diary staging can yield to a newer authority snapshot before the result lands.
        if (privateReplyWasForgotten(evtAiId, evtRoomId, event.cid)) return;
        // A CID-only redelivery with a canonical landed row repairs only its
        // diary sink. It must not run legacy result cleanup against a new slot.
        if (canonicalSource && parseDiaryRecordProtocols(raw).length) {
          if (!diaryGameMode) {
            const vault = vaultChatArtifacts(collapseExactRepeatedAssistantPayload(raw));
            settleStructuredDiaries(evtAiId, vault.text, vault, { requestId, cid: event.cid, roomId: evtRoomId });
          }
          return;
        }
      }
      const state = get();
      const eventRequestId = String(data?.requestId || event?.requestId || '').trim();
      const pendingForEvent = eventRequestId && !state.streams[key]?.requestId ? readPendingAll()[key] : undefined;
      const expectedRequestId = String(state.streams[key]?.requestId || pendingForEvent?.requestId || '').trim();
      // 八三二批：群聊完整result不再被闸口一刀切丢弃。90秒轮次放行+收尾清扫(landSlotThenDrop清槽清pending)
      // 或同成员新一轮重建槽换了requestId之后，完整result才到——现代事件都带requestId，旧闸口直接return，
      // 二五一批 landLateGroupResult 在常见路径实质不可达(群聊半截话永远补不全/整条静默消失)。
      const lateGroupResultText = evtRoomId && data.aiId && event.type === 'result'
        && typeof event.result === 'string' && event.result.trim() ? String(event.result) : '';
      const orphanedPrivateResult = !evtRoomId && event.type === 'result'
        && typeof event.result === 'string' && !!event.result.trim() && !!eventRequestId
        && !cancelledRequestSet.has(eventRequestId)
        && state.messages.some((m) => {
          const evidence = replyRecoveryNoticeIdentity(m, state.messages, Date.now());
          return evidence?.requestId === eventRequestId && evidence.aiId === evtAiId && !evidence.roomId;
        });
      // 同一角色可以先后使用Claude/GPT/API。旧请求迟到的delta/error/result绝不能清掉后来新通道的槽。
      if (eventRequestId && expectedRequestId && eventRequestId !== expectedRequestId) {
        const lateGroupGameAssistant = recoveredGameAssistantMode((data as any).chatSurface, evtAiId, evtRoomId);
        if (orphanedPrivateResult) {
          const lateRaw = collapseExactRepeatedAssistantPayload(String(event.result || ''));
          const lateAction = !lateGroupGameAssistant && hasRepeatableFeatureDirective(lateRaw);
          if (claimCompletedReply(String((event as any).cid || ''), eventRequestId, lateAction)) {
            const settledLate = settleSideRecordProtocols(evtAiId, lateRaw, {
              cid: (event as any).cid, requestId: eventRequestId, features: lateAction ? 'full' : 'record',
              roomId: evtRoomId,
              gameAssistantMode: lateGroupGameAssistant,
            });
            const lateContent = recoveredAssistantVisibleText(settledLate.text, evtAiId, lateGroupGameAssistant);
            const lateId = canonicalReplyMessageId({ requestId: eventRequestId, cid: (event as any).cid, timestamp: Date.now() }, `late-${Date.now()}`);
            const currentMessages = get().messages;
            if (lateContent && !currentMessages.some((m) => sameReplyMessageIdentity(
              { id: m.id, replyRequestId: m.replyRequestId, replyCid: m.replyCid },
              { id: lateId, replyRequestId: eventRequestId, replyCid: (event as any).cid },
            ))) {
              const lateMsg: Message = { id: lateId, role: 'assistant', content: lateContent, timestamp: Date.now(),
                aiId: evtAiId, replyRequestId: eventRequestId, replyCid: String((event as any).cid || '').trim() || undefined,
                ...messageUsageFields((event as any).usage), // 一〇一七·B10：迟到 result 同样带 usage，照样显示本条用量
                capabilityTraces: settledLate.traces.length ? settledLate.traces.slice(0, 3) : undefined };
              set((s) => ({ messages: [...s.messages.filter((m) => !replyRecoveryNoticeIds(s.messages,
                { requestId: eventRequestId, aiId: evtAiId, roomId: null }, Date.now()).includes(m.id)), lateMsg] }));
              void cacheSet('messages', lateMsg.id, lateMsg, () =>
                  !privateReplyWasForgotten(evtAiId, evtRoomId, lateMsg.replyCid)).catch(() => {});
              for (const id of replyRecoveryNoticeIds(currentMessages, { requestId: eventRequestId, aiId: evtAiId, roomId: null }, Date.now())) void cacheDelete('messages', id);
            }
            acknowledgeOutboxRequest(eventRequestId, true, data.attemptNo);
          }
          return;
        }
        // 槽/pending已属同成员新一轮：不能放进下方结算路(会把旧内容结算进新槽)。在闸口走同一套
        // 原子认领(防与HTTP抢收/connected整包双落)后原地落地/升级半截，新一轮的槽、pending、轮次一概不碰。
        if (lateGroupResultText && evtRoomId && claimCompletedReply(
          String((event as any).cid || ''), eventRequestId,
          !lateGroupGameAssistant && hasRepeatableFeatureDirective(lateGroupResultText),
        )) {
          acknowledgeOutboxRequest(eventRequestId); // 这轮发送确实完成了，别让outbox过会儿把它重发一遍
          landLateGroupResult(evtAiId, evtRoomId, lateGroupResultText, (event as any).cid, eventRequestId, (data as any).chatSurface, (event as any).usage); // 一〇二六：迟到的真实用量一并带上
        }
        return;
      }
      // 有精确身份、但本机既无流槽也无pending，说明这轮已经结算/切走。迟到delta/error/status照旧丢弃
      // (不能凭空重建槽或画second错误气泡)；唯独群聊完整result放行进下方结算路——
      // 那里有claimCompletedReply原子认领+landLateGroupResult(截断升级+查重)接住。
      if (eventRequestId && !expectedRequestId && !lateGroupResultText && !orphanedPrivateResult) return;
      const compactHold = state.streams[key]?.compactDeferred || readPendingAll()[key]?.compactDeferred;
      if (compactHold?.requestId === eventRequestId) return;
      if (event.type === 'error' && /^PGY_ROLE_(?:COMPACT_DEFERRED|CONTEXT_DISPATCH_UNCERTAIN):/.test(String(event.error?.message || ''))) {
        if (!isCurrentRequestReceipt(eventRequestId, data.attemptNo)) {
          pendingStateProbeAt.delete(eventRequestId);
          void reconcilePendingRequestStates(true);
          return;
        }
        if (holdCompactDeferredRequest(key, eventRequestId, event.error?.message, data.channel, data.attemptNo)) return;
      }

      // 对指定会话槽做不可变更新(没有就新建一个)。
      const patchSlot = (fn: (cur: StreamSlot) => StreamSlot) => set((s) => {
        const cur: StreamSlot = s.streams[key] || { content: '', thinking: '', messageId: null, aiId: evtAiId, roomId: evtRoomId, requestId: eventRequestId || undefined };
        return { streams: { ...s.streams, [key]: { ...fn(cur), recovering: false, recoveryPaused: false, statusText: undefined, updatedAt: Date.now() } } }; // 每次有事件就刷新时间戳，供看门狗判活
      });
      const dropSlot = (extra: Partial<ChatState> = {}) => set((s) => {
        deltaBuf.delete(key); // 槽被丢弃时清掉它还没 flush 的增量，别过会儿又把幽灵槽刷回来
        const n = { ...s.streams }; delete n[key];
        return { streams: n, ...extra } as Partial<ChatState>;
      });

      // 出错了（尤其中转站 B 路径）：把错误显示成一条消息，并停止转圈，否则界面会一直"思考中"。
      if (event.type === 'error') {
        // 房间槽已换人(那一轮早被放掉)：这是上个成员迟到的错误事件，别把当前成员的槽/轮次误杀。
        const slot0 = state.streams[key];
        if (slot0 && data.aiId && slot0.aiId !== data.aiId) return;
        const emsg = event.error?.message || '未知错误';
        const checkpoint = ROTATION_CHECKPOINT_RE.exec(String(emsg).trim());
        const retry = rotationCheckpointRetries.get(key);
        let checkpointRejection = '';
        if (checkpoint && eventRequestId && data.channel !== 'api') {
          const activeRequests = new Map(Object.entries(readPendingAll())
            .map(([scope, pending]) => [scope, String(pending.requestId || '')]));
          for (const [scope, slot] of Object.entries(state.streams)) {
            if (slot.requestId) activeRequests.set(scope, slot.requestId);
          }
          const decision = rotationCheckpointReplay.claim(key, eventRequestId, checkpoint[1], activeRequests, String(data.channel || ''));
          // 相同挑战在核验中、许可重发后或旧窗fallback后均只处理一次；重连不能结束仍在进行的原请求。
          if (decision === 'repeat') return;
          if (decision === 'overflow') checkpointRejection = '⚠️ 自动换血已暂停：本轮窗口确认次数超出安全范围，原窗口和消息都保留，请重新发送。';
          else if (decision === 'new' && retry?.retrying) checkpointRejection = '⚠️ 自动换血已暂停：核验期间窗口许可发生变化，原窗口和消息都保留，请重新发送。';
          // 新许可不能冒充已处理重放；撤旧异步作业，使其读回后也不能再用旧许可发请求。
          if (checkpointRejection) rotationCheckpointRetries.delete(key);
        }
        // 同一 SSE/重连偶尔会把检查点错误送达两次。第一次正在保存时，后到的那份只丢弃，
        // 绝不能把内部 PGY_* 协议码再画成第二条系统错误。
        if (checkpoint && retry?.retrying && !checkpointRejection) return;
        // A checkpoint challenge is an internal control event handled below,
        // not a terminal chat failure; its exact original job keeps custody.
        if (eventRequestId && !evtRoomId && !checkpoint) {
          if (!isCurrentRequestReceipt(eventRequestId, data.attemptNo)) return;
          const pendingAtCustody = readPendingAll()[key];
          const custody = await preparedChatTransport.settleReceipt(eventRequestId, { clientRequestId: eventRequestId,
            requestState: data.preparedCustody?.state || 'failed', attemptNo: data.attemptNo, preparedCustody: data.preparedCustody },
            { aiId: evtAiId, roomId: evtRoomId, attempt: pendingAtCustody?.expectedAttempt || 1 });
          const current = useChatStore.getState().streams[key];
          const pendingId = readPendingAll()[key]?.requestId;
          const pendingAfterCustody = readPendingAll()[key];
          if (current?.requestId && current.requestId !== eventRequestId
            || pendingId && pendingId !== eventRequestId || !current?.requestId && !pendingId) return;
          if (!isCurrentRequestReceipt(eventRequestId, data.attemptNo)
            || pendingAtCustody?.since !== pendingAfterCustody?.since
            || pendingAtCustody?.expectedAttempt !== pendingAfterCustody?.expectedAttempt) return;
          if (custody === null) return;
          if (custody !== 'terminal-delete') {
            pausePreparedReceipt(key, eventRequestId);
            pendingStateProbeAt.delete(eventRequestId);
            void reconcilePendingRequestStates(true);
            return;
          }
        }
        if (eventRequestId) {
          const pendingAtTerminalAck = readPendingAll()[key];
          const slotAtTerminalAck = get().streams[key]?.requestId;
          const terminalAck = acknowledgeOutboxRequest(eventRequestId, true, data.attemptNo);
          if (!checkpoint && terminalAck) {
            await terminalAck;
            const pendingAfterTerminalAck = readPendingAll()[key];
            if (get().streams[key]?.requestId !== slotAtTerminalAck
              || pendingAfterTerminalAck?.requestId !== pendingAtTerminalAck?.requestId
              || pendingAfterTerminalAck?.since !== pendingAtTerminalAck?.since
              || pendingAfterTerminalAck?.expectedAttempt !== pendingAtTerminalAck?.expectedAttempt) return;
          }
        }
        deltaBuf.delete(key);
        if (checkpoint && retry && !retry.retrying && !checkpointRejection) {
          const retryRequestId = String(retry.payload?.clientRequestId || retry.payload?.requestId || '').trim();
          const flowRequestId = String(eventRequestId || retryRequestId || '').trim();
          const retryIsCurrent = () => rotationCheckpointRetries.get(key) === retry;
          // 只在仍对应原请求时更新显示标记；新请求已占用同一槽时，不能把旧换窗状态
          // 写到新轮，也不能让旧检查点继续重发。没有槽时保留原有重试行为，不凭空新建槽。
          const liveSlotMatchesRetry = () => {
            const live = get().streams[key];
            return !live || !retryRequestId || !live.requestId || live.requestId === retryRequestId;
          };
          const markRotationPending = (pending: boolean, statusText?: string) => set((s) => {
            const cur = s.streams[key];
            if (!cur || !retryIsCurrent() || (retryRequestId && cur.requestId && cur.requestId !== retryRequestId)) return {};
            return {
              streams: {
                ...s.streams,
                [key]: {
                  ...cur,
                  rotationPending: pending,
                  ...(statusText ? { statusText } : {}),
                  updatedAt: Date.now(),
                },
              },
            };
          });
          if (!retryIsCurrent() || !liveSlotMatchesRetry()) return;
          retry.retrying = true;
          // 阶段一：零模型把对话原话收进共同时间线并读回核验——这就是“整理记忆”阶段。
          markRotationPending(true, '正在自动换窗口，请不要重复发送；完成后会自动继续。');
          recordFlowJournal(flowRequestId, key, evtAiId, evtRoomId, 'memory-tidy');
          emitFlowNotice(buildFlowNotice({
            kind: 'compaction', phase: 'running', key, aiId: evtAiId, roomId: evtRoomId,
            requestId: flowRequestId, spec: compactionRunningText(roleDisplayName(evtAiId)),
          }));
          // 蒸馏最多会等桥接的正常后台耐心；定期续流槽心跳，群聊不会把这个必要检查误判为卡死。
          const beat = setInterval(() => set((s) => {
            const cur = s.streams[key];
            if (!cur || !retryIsCurrent() || (retryRequestId && cur.requestId && cur.requestId !== retryRequestId)) return {};
            return { streams: { ...s.streams, [key]: { ...cur, rotationPending: true, statusText: '正在自动换窗口，请不要重复发送；完成后会自动继续。', updatedAt: Date.now() } } };
          }), 8000);
          const displayIdentity = retry.payload?.rotationProfile && retry.payload?.conversationKey && retry.payload?.clientRequestId
            ? rotationDisplayIdentity(retry) : null;
          const displayIds = displayIdentity ? automaticRotationMessageIds(get().messages, retry.role.id, flowRequestId,
            [...Object.values(get().streams).flatMap(slot => [slot.requestId || '', slot.messageId || '']),
              ...outbox.flatMap(item => 'msg' in item ? [item.msg.id] : [])]) : [];
          void (async () => {
            const displayGuard = () => retryIsCurrent() && liveSlotMatchesRetry()
              && !!displayIdentity && rotationDisplayCurrent(displayIdentity, retry.roomId);
            const displayPlan = displayIdentity ? await automaticRotationDisplay.begin(displayIdentity, displayIds, displayGuard) : null;
            if (!retryIsCurrent() || !liveSlotMatchesRetry() || (displayIdentity && !displayGuard())) {
              clearInterval(beat);
              if (displayPlan) void automaticRotationDisplay.discard(displayPlan);
              return;
            }
            let saved = false;
            try {
              saved = await distillRoleMemory(retry.role, retry.conn, get().messages, true, retry.roomId || undefined, true);
            } catch { /* 保存失败时保持旧窗口，不允许换血 */ }
            clearInterval(beat);
            if (!retryIsCurrent() || !liveSlotMatchesRetry() || (displayIdentity && !displayGuard())) {
              if (displayPlan) void automaticRotationDisplay.discard(displayPlan);
              if (retryIsCurrent()) rotationCheckpointRetries.delete(key);
              return;
            }
            if (saved) {
              if (displayPlan) await automaticRotationDisplay.confirm(displayPlan, displayGuard);
              // confirm crosses IDB awaits; cancellation/profile/rekey/new-slot
              // must be checked again before assembling or sending a handoff.
              if (!retryIsCurrent() || !liveSlotMatchesRetry() || (displayIdentity && !displayGuard())) {
                if (displayPlan) void automaticRotationDisplay.discard(displayPlan);
                if (retryIsCurrent()) rotationCheckpointRetries.delete(key);
                return;
              }
              clearRotationCheckpointPause(rotationPauseId(key, retry.payload));
              // 初次请求的 coldContinuation 在检查点落原话之前就已装配，直接原样重发会让新 session
              // 看不到刚核对成功的最后几句。许可重试前用零模型原文现场刷新一次；这里只服务用户
              // 阈值触发的自动换血，稳定前缀、模式和部署变化都不能走到这条换窗路径。
              const handoff = windowHandoffText(retry.role, get().messages, retry.roomId || undefined);
              const payload = {
                ...retry.payload,
                coldContinuation: mergeRotationColdContinuation(retry.payload?.coldContinuation, handoff),
                rotationCheckpointPermit: checkpoint[1],
              };
              retry.payload = payload;
              retry.retrying = false;
              // 阶段二：许可已拿到，真正开新窗口。
              markRotationPending(true, '正在确认新窗口并生成回复，请勿重复发送…');
              recordFlowJournal(flowRequestId, key, evtAiId, evtRoomId, 'window-open');
              emitFlowNotice(buildFlowNotice({
                kind: 'rotation', phase: 'running', key, aiId: evtAiId, roomId: evtRoomId,
                requestId: flowRequestId, spec: rotationRunningText(roleDisplayName(evtAiId)),
              }));
              if (!retryIsCurrent() || !liveSlotMatchesRetry() || (displayIdentity && !displayGuard())) return;
              wsClient.sendGroupTurn(payload);
              return;
            }
            const failureReason = takeRotationCheckpointFailure(retry.role.id, retry.roomId || undefined);
            if (displayPlan) void automaticRotationDisplay.discard(displayPlan);
            const pauseId = rotationPauseId(key, retry.payload);
            const alreadyNoted = get().messages.some((m) => m.isSystem
              && (m.aiId || 'companion') === evtAiId && (m.roomId || null) === evtRoomId
              && m.content.startsWith('⚠️ 自动换血已暂缓：') && Date.now() - m.timestamp < ROTATION_CHECKPOINT_PAUSE_MS);
            pauseRotationCheckpoint(pauseId); // 只去重同角色提示，不影响下一请求的阈值核验。
            const noticeText = `⚠️ 自动换血已暂缓：${failureReason}。旧窗口、消息和已保存记忆都保留，本轮将尝试沿用旧窗口继续回复；下一条消息会按你保存的阈值重新核验原文，核验成功后再换窗。`;
            if (!alreadyNoted) {
              const noticeId = `rotation-pause-${Date.now()}`;
              const notice: Message = { id: noticeId, role: 'assistant', isSystem: true, content: noticeText, timestamp: Date.now(), aiId: evtAiId, roomId: evtRoomId || undefined };
              set((s) => ({ messages: [...s.messages, notice] }));
              cacheSet('messages', noticeId, notice);
            }
            // 检查点发生在真正聊天调用之前；记忆没确认时不丢原消息、不让用户再点一次，
            // 原许可只允许原请求沿用旧 session 完成这条回复，后续新请求仍须重新检查原文。
            // 重发摘掉rebuildCheckpoint旗标但保留用户保存总开关，沿用旧session完成回复，
            // 绝不循环索要许可，也不因检查点失败另开窗口。
            markRotationPending(false, '正在沿用原窗口继续回复…');
            clearFlowJournalEntry(flowRequestId);
            emitFlowNotice(buildFlowNotice({
              kind: 'compaction', phase: 'failed', key, aiId: evtAiId, roomId: evtRoomId,
              requestId: flowRequestId, spec: compactionFailedText(),
            }));
            rotationCheckpointRetries.delete(key);
            // 本次原件校验失败，只授权同一请求沿用旧物理窗。它不是用户设置更新；
            // 绑定原检查点许可，不再用临时false触碰同revision设置保护。
            retry.payload = { ...retry.payload, rotationCheckpointPermit: checkpoint[1], rotationCheckpointFallback: true };
            wsClient.sendGroupTurn({ ...retry.payload, rebuildCheckpoint: false });
          })();
          return;
        }
        if (checkpoint) {
          // 极旧页面或重连丢了原请求时也只显示人话，不泄漏桥接内部协议码，更不能重复触发蒸馏。
          const failedRequestId = eventRequestId || slot0?.requestId;
          if (failedRequestId) {
            const currentRetry = rotationCheckpointRetries.get(key);
            if (String(currentRetry?.payload?.clientRequestId || currentRetry?.payload?.requestId || '') === failedRequestId) {
              rotationCheckpointRetries.delete(key);
            }
            if (typeof useChatStore.setState === 'function') settleFlowForRequest(key, failedRequestId);
          }
          const errId = state.streams[key]?.messageId || `err-${Date.now()}`;
          const errMsg: Message = { id: errId, role: 'assistant', isSystem: true, content: checkpointRejection || '⚠️ 自动换血已暂停：原窗口和消息都保留，请直接继续聊天。', timestamp: Date.now(), aiId: evtAiId, roomId: evtRoomId || undefined };
          set((s) => { const n = { ...s.streams }; delete n[key]; return { messages: [...s.messages, errMsg], streams: n }; });
          cacheSet('messages', errId, errMsg);
          clearPending(key);
          resolveGroupTurn(key);
          return;
        }
        rotationCheckpointRetries.delete(key);
        // 〇九一一批·错误收口（纯展示态）：撤该回合常驻提示与账本；换窗中失败贴失败提示。
        // typeof 守卫：切块 vm 契约测试没有 setState 时整体跳过，不改变任何既有分支与 payload。
        if (typeof useChatStore.setState === 'function') {
          settleFlowForRequest(key, eventRequestId);
          if (slot0?.rotationPending) {
            emitFlowNotice(buildFlowNotice({
              kind: 'rotation', phase: 'failed', key, aiId: evtAiId, roomId: evtRoomId,
              requestId: eventRequestId || slot0.requestId, spec: rotationFailedText(),
            }));
          }
        }
        const roleForError = useAppStore.getState().roles.find((r) => r.id === evtAiId);
        const connForError = roleForError ? resolveRoleConn(roleForError) : null;
        const eventChannel = resolveRuntimeChatChannel(data?.channel, connForError);
        const gptRetryQueued = eventChannel === 'gpt' && (evtRoomId
          ? claimOneFixedGroupGptRetry(eventRequestId, evtRoomId, emsg)
          : queueOneGptAutoRetry(eventRequestId, evtAiId, evtRoomId, emsg, data?.chatSurface));
        if (gptRetryQueued) {
          set((s) => { const n = { ...s.streams }; delete n[key]; return { streams: n }; });
          clearPending(key);
          revealedLens.delete(key);
          // 固定队列把 false 解释为“本格没完成，原计划留箱重试”；不能把一次暂时超时当作
          // 成功交棒，否则错误小注会夹进别人的回合，失败角色还会被永久跳过。
          resolveGroupTurn(key, !evtRoomId);
          return;
        }
        const errId = state.streams[key]?.messageId || `err-${Date.now()}`;
        finishChatUtilities(eventRequestId || state.streams[key]?.requestId, 'failed', '这次回复通道没有完成，任务记录已经保留。', '这次没有完成');
        if (typeof reportChatRequestDiagnostic === 'function') reportChatRequestDiagnostic({
          requestId: eventRequestId || slot0?.requestId, cid: (event as any).cid, channel: eventChannel,
          stage: 'business-error', reason: classifyChatRequestFailure(emsg), via: 'ws',
        });
        // 只按本轮服务端标签/真实模型认提供方。角色名和订阅A都不是Claude判据。
        const shownError = eventChannel === 'claude'
          ? formatClaudeChannelError({ message: emsg, model: connForError?.model || roleForError?.subModel, stage: 'chat' })
          : eventChannel === 'gpt'
            ? `${evtRoomId && roleForError?.name ? `⚠️ ${roleForError.name} 这一格没有接上\n` : ''}${formatNonClaudeChannelError('gpt', (gptAutoRetryCounts.get(eventRequestId) || 0) > 0).replace(/^⚠️ /, evtRoomId ? '' : '⚠️ ')}`
            : `⚠️ 出错了：${emsg}`;
        const errMsg: Message = { id: errId, role: 'assistant', isSystem: true, content: shownError, timestamp: Date.now(), aiId: evtAiId, roomId: evtRoomId || undefined };
        set((s) => { const n = { ...s.streams }; delete n[key]; return { messages: [...s.messages, errMsg], streams: n }; });
        cacheSet('messages', errId, errMsg);
        clearPending(key);
        revealedLens.delete(key); // 二五四批：出错收尾也清逐字进度账本(以前只有正常结算清，留死键)
        resolveGroupTurn(key);
        scheduleIdleDistillCatchUp();
        return;
      }

      if (event.type === 'system' && event.subtype === 'init') {
        // 只让主路(nameA)更新全局 sessionId，避免 B 路各自的 session_id 互相覆盖显示。
        if (key === 'companion') set({ sessionId: event.session_id });
        return;
      }

      // 〇九一一批·官方压缩边界（compact_boundary）：同一窗口内整理已完成，正文马上继续。
      // 只有仍有回合在等的槽才贴提示，陈年事件不凭空弹卡；重复边界事件幂等。
      if (event.type === 'system' && event.subtype === 'compact_boundary') {
        const slot0 = state.streams[key];
        // 新窗首轮整包期间也可能被压缩：此刻窗口已经就绪，先结掉换窗提示。
        finalizeRotationOnFirstToken(slot0, key, eventRequestId, evtAiId, evtRoomId);
        if (slot0 || readPendingAll()[key]) {
          emitFlowNotice(buildFlowNotice({
            kind: 'compaction', phase: 'done', key, aiId: evtAiId, roomId: evtRoomId,
            requestId: eventRequestId || slot0?.requestId, spec: compactionDoneText(),
          }));
        }
        return;
      }

      // Assistant message (may contain partial or full content)
      if (event.type === 'assistant') {
        flushStreamDeltas(); // 先把缓冲的增量落进槽，再用整块快照覆盖，避免顺序错乱
        finalizeRotationOnFirstToken(state.streams[key], key, eventRequestId, evtAiId, evtRoomId);
        patchSlot((cur) => {
          const next: StreamSlot = { ...cur, messageId: cur.messageId || `msg-${Date.now()}` };
          const msg = event.message;
          if (msg?.content) {
            let text = '';
            let thinking = '';
            const contents = Array.isArray(msg.content) ? msg.content : [msg.content];
            for (const block of contents) {
              if (block.type === 'text') text += block.text || '';
              if (block.type === 'thinking') thinking += block.thinking || block.summary || '';
              if (block.type === 'summary') thinking += block.summary || block.text || '';
            }
            if (text) next.content = text;
            if (thinking) next.thinking = thinking;
          }
          return next;
        });
        return;
      }

      // Content streaming deltas —— 不再每个字 setState 一次，先进缓冲、~90ms 批量 flush(修 thinking 逐字卡整个前端)。
      if (event.type === 'content_block_delta') {
        finalizeRotationOnFirstToken(state.streams[key], key, eventRequestId, evtAiId, evtRoomId);
        if (event.delta?.type === 'thinking_delta' || event.delta?.type === 'summary_delta') {
          queueStreamDelta(key, evtAiId, evtRoomId, '', event.delta.thinking || event.delta.summary || event.delta.text || '', eventRequestId || undefined);
        } else if (event.delta?.type === 'text_delta') {
          queueStreamDelta(key, evtAiId, evtRoomId, event.delta.text || '', '', eventRequestId || undefined);
        }
        return;
      }

      // Result - finalize message：先把缓冲里最后一批增量落进槽，保证结算内容一个字不丢。
      if (event.type === 'result') {
        flushStreamDeltas();
        if (!evtRoomId && data.aiId) ensurePrivateMaintenanceRevision(data.aiId);
        if (!evtRoomId && data.aiId) {
          const sequence = roleAuthoritySync, connectionEpoch = wsClient.connectionEpoch;
          void ensureRoleOutputBudget(data.aiId, () => roleAuthorityReady && sequence === roleAuthoritySync
            && connectionEpoch === wsClient.connectionEpoch && roleAuthorityConnectionEpoch === connectionEpoch
            && !pendingManualSessionReset);
        }
      }

      // Result - finalize message
      if (event.type === 'result') {
        // Result handling commits messages synchronously below. Consume after
        // that commit, including early-return recovery paths, never before it.
        // 一一一三 C3b：私聊结果带回桥接对本窗口初始底座的送达证明；缺失或未知的值不改记录。
        if (!evtRoomId) noteInitialBaseDelivery(evtAiId, event.baseDelivery);
        if (event.physicalRotationReceipt) queueMicrotask(() => {
          void consumeAutomaticRotationDisplay(event.physicalRotationReceipt, evtAiId, eventRequestId, evtRoomId);
        });
        if (!evtRoomId && event.baseDelivery === 'proved') {
          const soloDedupKey = lastSoloDedupKeyByRole.get(evtAiId);
          const provedCard = continuityCardCache.get(evtAiId)?.text;
          const provedProfile = lastColdStableProfileByRole.get(evtAiId);
          if (soloDedupKey && provedCard) tailOnce(soloDedupKey, 'handoff-v2', provedCard, 0);
          if (soloDedupKey && provedProfile) tailOnce(soloDedupKey, 'stable-profile', provedProfile, 0);
        }
        finalizeRotationOnFirstToken(get().streams[key], key, eventRequestId, evtAiId, evtRoomId);
        settleFlowForRequest(key, eventRequestId);
        rotationCheckpointRetries.delete(key);
        if (eventRequestId) gptAutoRetryCounts.delete(eventRequestId);
        acknowledgeOutboxRequest(String((event as any).requestId || ''), true, data.attemptNo);
        const slot = get().streams[key];
        const eventGameAssistantMode = gameAssistantModeFromSurface((data as any).chatSurface);
        const requestGameAssistantMode = eventGameAssistantMode !== undefined
          ? eventGameAssistantMode
          : (typeof slot?.gameAssistantMode === 'boolean'
            ? slot.gameAssistantMode
            : recoveredGameAssistantMode(undefined, evtAiId, evtRoomId));
        const resultRawForClaim = typeof event.result === 'string' && event.result.trim()
          ? event.result
          : String(slot?.content || '');
        if (resultRawForClaim && !bridgeFailureNotice(resultRawForClaim)) {
          const staleNoteIds = new Set(replyRecoveryNoticeIds(get().messages,
            { requestId: eventRequestId || slot?.requestId, aiId: evtAiId, roomId: evtRoomId }, Date.now()));
          if (staleNoteIds.size) {
            set((s) => ({ messages: s.messages.filter((m) => !staleNoteIds.has(m.id)) }));
            for (const id of staleNoteIds) void cacheDelete('messages', id);
          }
        }
        const resultHasRepeatableAction = !requestGameAssistantMode && hasRepeatableFeatureDirective(resultRawForClaim);
        // 实时result、HTTP抢收和connected整包可能在同一秒到达。按cid+requestId先同步认领，
        // 只有第一条路径能继续落消息/记token/执行动作；后来者只负责清槽，不再生成第二个气泡。
        if (resultRawForClaim && !claimCompletedReply(
          String((event as any).cid || ''),
          String((event as any).requestId || ''),
          resultHasRepeatableAction,
        ) && !(orphanedPrivateResult && !resultHasRepeatableAction
          && !get().messages.some((m) => m.role === 'assistant' && m.replyRequestId === eventRequestId))) {
          clearPending(key);
          dropSlot();
          resolveGroupTurn(key);
          return;
        }
        // 房间槽已换人(上一成员静默超时被放掉后才回来)：别碰当前成员的槽和轮次；
        // 它的完整回复若随事件带来了，就单独落成它自己的一条消息(不丢话、也不串给别人)。
        if (slot && data.aiId && slot.aiId !== data.aiId) {
          const lateRaw = typeof event.result === 'string' ? event.result : '';
          const settledLate = lateRaw
            ? settleSideRecordProtocols(data.aiId, lateRaw, {
                cid: (event as any).cid,
                requestId: (event as any).requestId,
                roomId: evtRoomId,
                features: 'record',
                gameAssistantMode: requestGameAssistantMode,
              })
            : { text: '', traces: [] as string[] };
          const lateRawDisplay = settledLate.text;
          const late = lateRaw ? recoveredAssistantVisibleText(lateRawDisplay, data.aiId, requestGameAssistantMode) : '';
          if (late && !isDupAssistantMsg(get().messages, { content: late, aiId: data.aiId, roomId: evtRoomId, timestamp: Date.now() }, lastUserTsOf(get().messages, data.aiId, evtRoomId))) {
            const now = Date.now();
            const lateMsg: Message = {
              id: canonicalReplyMessageId(
                { requestId: (event as any).requestId, cid: (event as any).cid, timestamp: now },
                `late-${now}`,
              ),
              role: 'assistant',
              content: late,
              timestamp: now,
              aiId: data.aiId,
              roomId: evtRoomId || undefined,
              replyRequestId: String((event as any).requestId || '').trim() || undefined,
              replyCid: String((event as any).cid || '').trim() || undefined,
              capabilityTraces: settledLate.traces.length ? settledLate.traces.slice(0, 3) : undefined,
              ...messageUsageFields((event as any).usage), // 一〇一七·B10：槽已清的迟到 result 也带 usage
            };
            markFreshPush(lateMsg.id); // 一四二批·逐字全覆盖：迟到的回复也是新到的，照样逐字打
            set((s) => ({ messages: [...s.messages, lateMsg] }));
            if (typeof noteChatReplyCommitted === 'function') noteChatReplyCommitted((event as any).requestId, (event as any).cid);
            void cacheSet('messages', lateMsg.id, lateMsg, () =>
                  !privateReplyWasForgotten(evtAiId, evtRoomId, lateMsg.replyCid)).catch(() => {});
          }
          if (late) markCidLanded((event as any).cid); // 已在上方原子认领；这里保留旧调用作兼容幂等
          return;
        }
        // 二五一批·治群聊"截断"：群聊槽已被收尾清扫掉之后 result 才到(轮次90秒超时放行+全部轮次结束)——
        // 旧逻辑走到下面 curMessageId=null 的分支被静默丢弃。现在落成该成员自己的消息；
        // 若收尾清扫刚落过它的**半截**(流到一半的前缀)，用完整版原地升级那条消息(截断→补全)。
        if (!slot && evtRoomId && data.aiId) {
          landLateGroupResult(
            data.aiId,
            evtRoomId,
            typeof event.result === 'string' ? event.result : '',
            (event as any).cid,
            (event as any).requestId,
            (data as any).chatSurface,
            (event as any).usage, // 一〇二六：迟到的真实用量一并带上
          );
          clearPending(key);
          return;
        }
        // 二五二批·单聊同类窄修：看门狗刚落过这轮的半截(truncated)而槽已被清、完整result才到——
        // 旧逻辑静默丢弃(半截永远停在半截)。只做原地升级，不新增消息(用户主动停止的场景不受影响)。
        if (!slot && !evtRoomId) {
          const lateRaw0 = typeof event.result === 'string' ? event.result : '';
          const late0Display = lateRaw0 ? recoveredAssistantVisibleText(lateRaw0, evtAiId, requestGameAssistantMode) : '';
          const partial0 = late0Display ? findTruncatedPartial(evtAiId, null, late0Display, event.requestId, event.cid) : undefined;
          if (partial0?.truncated) {
            const settledLate0 = settleSideRecordProtocols(evtAiId, lateRaw0, {
              cid: (event as any).cid,
              requestId: (event as any).requestId,
              roomId: null,
              features: 'record',
              gameAssistantMode: requestGameAssistantMode,
            });
            const late0 = recoveredAssistantVisibleText(settledLate0.text, evtAiId, requestGameAssistantMode);
            const upgraded0 = {
              ...partial0,
              content: late0,
              truncated: undefined,
              replyRequestId: String((event as any).requestId || '').trim() || undefined,
              replyCid: String((event as any).cid || '').trim() || undefined,
              capabilityTraces: settledLate0.traces.length ? settledLate0.traces.slice(0, 3) : partial0.capabilityTraces,
              ...messageUsageFields((event as any).usage), // 一〇二六：迟到的真实用量一并带上
            };
            set((s) => ({ messages: s.messages.map((m) => (m.id === partial0.id ? upgraded0 : m)) }));
            if (typeof noteChatReplyCommitted === 'function') noteChatReplyCommitted((event as any).requestId, (event as any).cid);
            void cacheSet('messages', partial0.id, upgraded0, () =>
                  !privateReplyWasForgotten(evtAiId, evtRoomId, upgraded0.replyCid)).catch(() => {});
            markCidLanded((event as any).cid);
            clearPending(key);
            return;
          }
        }
        // 不在这里提前清 pending：下面还要做协议剥离、气泡落地和 IndexedDB 交接。
        // 旧顺序一旦其中任何同步步骤异常，完成包已被认领、pending却已经消失，HTTP找回链也随之停掉，
        // 界面只剩幽灵流槽等150秒看门狗。现在只在气泡/明确终态真正提交后清。
        // 二六八批·name自动换血 → 二七三批拆雷·停用：该功能基于"name是纯CLI"的错判(实为走桥接B路,已有token换血)，
        // 且 wsClient.newSession() 会触发后端 session_reset(_userInitiated:true)→前端**清屏**——对纯CLI角色=突然清空聊天,
        // 不是无感换血。对name不触发所以没爆,但一旦把name切成纯CLI通道就会中招。故停用触发(计数/UI字段留着无害)。
        // if (!evtRoomId) setTimeout(() => maybeRotateNameCli(evtAiId, null), 0);
        const { messages, isStartupPhase, tokenUsage } = get();
        const curContent = slot?.content || '';
        const curThinking = slot?.thinking || '';   // 模型真实思考(thinking_delta/reasoning 累积)，保留进思考框
        // 一六三批·修"显示『这条没等到回复』其实TA回了"：看门狗清掉空槽、留下小注之后回复才姗姗来迟——
        // 旧逻辑槽没了→messageId=null→整条回复被静默丢弃，小注就成了假话(用户0715报"还是有时候显示没等到回复")。
        // 现在只要本会话10分钟内留过小注，就补个id让迟到的回复照常结算(内容判重仍在，事件重放进不来)，
        // 落地时(下面settle处)顺手把本轮的小注撤掉。只在"有小注"时才复活，用户主动停止的半截result不受影响。
        const lateAfterStuck = !slot && messages.some((m) => m.id.startsWith('stuck-note-')
          && (m.roomId || null) === (evtRoomId || null) && (m.aiId || 'companion') === evtAiId
          && Date.now() - m.timestamp < 10 * 60000);
        // 二九四批·根治单聊"整条result无流式片段"被静默丢(用户0721"一直正在回应/等不到"根源之一)：
        // 非流式中转站/桥接回复、或重连只补回最终result时,单聊槽还是 messageId=null → 下面主结算分支(需curMessageId)
        // 进不去、再下面的else又只救群聊(rid)→单聊回复被丢+永远卡"正在回应"。这里给"单聊(无roomId)+result带内容"
        // 补个id,让它走主分支照常落地(主分支自带cid+内容+时间窗判重,重复result照样dropSlot拦下、绝不双落;
        // 非流式回复里的[记住:]/[日记:]等协议以前被丢、现在也能正确执行)。
        const singleBareResult = !slot?.messageId && !(slot?.roomId ?? evtRoomId) && typeof event.result === 'string' && !!(event.result as string).trim();
        const streamMessageId = slot?.messageId || (lateAfterStuck ? `msg-late-${Date.now()}` : (singleBareResult ? `msg-bare-${Date.now()}` : null));
        const curMessageId = streamMessageId
          ? canonicalReplyMessageId(
              { requestId: (event as any).requestId, cid: (event as any).cid },
              streamMessageId,
            )
          : null;
        const sid = slot?.aiId || evtAiId;          // 这条回复归给哪个角色(群聊=发言成员)
        const rid = slot?.roomId ?? evtRoomId;       // 属于哪个群聊(单聊 null)

        if (event.usage) {
          const u = event.usage;
          const entry: TokenUsageEntry = {
            inputTokens: ledgerInputTokens(u) ?? 0,
            outputTokens: u.output_tokens || 0,
            cacheReadTokens: u.cache_read_input_tokens || 0,
            cacheCreateTokens: u.cache_creation_input_tokens || 0,
            timestamp: Date.now(),
            category: isStartupPhase ? 'startup' : 'chat',
          };
          const text = curContent || '';
          if (!isStartupPhase && /\[系统指令|module_summaries|companion_memory|companion_wallet/.test(text)) {
            entry.category = 'feature';
          }
          set({ tokenUsage: [...tokenUsage, entry] });
          useAppStore.getState().addTokenUsage(entry.inputTokens, entry.outputTokens, entry.cacheReadTokens, entry.cacheCreateTokens, sid);
        }

        // Try to extract content from result event itself
        let finalContent = curContent;
        let operationalFailure = false;
        let finalThinking = curThinking || ''; // 保留模型真实思考(thinking_delta/reasoning)，别丢；下面再把角色的[心理:]内心话并进来
        if (event.result) {
          const resultText = typeof event.result === 'string' ? event.result : '';
          // 完成包是三通道在服务器输出闸后持久化的整条正文。重连快照与在途
          // delta 交错时本地流可能重复一截；结束时必须用正本覆盖，不能把错拼流存进记忆。
          if (resultText) finalContent = resultText;
          // 锁屏已由云端完成出口接管；采用同一持久正文，不把流式旧暗号重新落进聊天。
          if (resultText && (event as any).screenLockProcessed === true) finalContent = resultText;
          if (resultText && (event as any).roleAlarmProcessed === true) finalContent = resultText;
          const notice = bridgeFailureNotice(resultText);
          if (notice) {
            finalContent = notice;
            operationalFailure = true;
          }
        }
        // 三九九批：同一个完成包偶发把整段原样拼成 A+A。必须在动作/记忆协议执行前先折成一份，
        // 否则即使最终只显示一次，正文里的功能协议仍可能被执行两遍。
        finalContent = collapseExactRepeatedAssistantPayload(finalContent);
        // 命名附件是用户要收下的数据，不是角色动作指令。整个结算期先换成惰性令牌：记忆/待办/日记、
        // 智能家居、画图/玩具、游戏变量和出站正则都只能处理围栏外正文；落气泡前再逐字还原。
        const gameSettlementVariables = (() => {
          if (!requestGameAssistantMode) return {};
          const app = useAppStore.getState();
          const role = app.roles.find((row) => row.id === sid);
          if (!role) return {};
          const initial = collectGameAssistantInitialVariables(role, app.worldbooks);
          return readGameAssistantVariables(role.id, initial);
        })();
        const replyArtifactVault = requestGameAssistantMode
          ? vaultChatArtifacts(finalContent, (fence) => !isGameAssistantStateFence(fence, gameSettlementVariables), false)
          : vaultChatArtifacts(finalContent);
        finalContent = replyArtifactVault.text;
        // 根治板块重复自增：先只"纯剥离"括号协议用于显示/去重比较，绝不在此写库。
        // 真正的写库(记忆/日记/问答/心情…)放到"确认是新回复、不是重复 result 事件"之后 → 每条唯一回复只写一次。
        if (curMessageId && finalContent) {
          // 一七六批：结算路真正处理这条回复（落地/判重丢弃/旁听收起都算"见过"）→ 记账，
          // 重连认领整包再送来同一条时账本直接拦住。curMessageId为空的静默丢弃**不**记账——那种情况认领路是唯一找回渠道。
          markCidLanded((event as any).cid);
          // E窗口（2026-09-10）·投递侧硬兜底：模型可能从会话历史里复读已删表情。正文此刻
          // 已封存（vault），按当前有效库把库外的 /sticker-image 标签整段剔除——单聊与群聊
          // 共用这一条结算路；围栏内代码/附件不受影响，合法贴纸原样保留。整条只剩库外
          // 贴纸而被剔空时，仍走下方既有"空回兜底"，不会静默丢消息。
          finalContent = guardStickerLibraryText(sid, finalContent);
          const displayRaw = stripProtocols(finalContent);
          const contentSnippet = displayRaw.slice(0, 300);
          // 幂等防线(按内容+时间)：同 id 已落过、或同会话 10 分钟内已有相同内容(前300字/尾100字一致)的回复 → 重复 result，丢弃。
          // 比旧版多了【同 id】和【限定同会话+时间窗】——既拦得住重放，又不会把角色隔天说的一模一样的话误杀。
          const nowTs = Date.now();
          const hasRepeatableAction = !requestGameAssistantMode && hasRepeatableFeatureDirective(finalContent);
          const hasStructuredDiary = !requestGameAssistantMode && parseDiaryRecordProtocols(finalContent).length > 0;
          // 一四三批·治"显示回复结束却没消息"主犯：内容判重必须区分"事件重放"和"TA对你的新问题给了一样的回答"。
          // 只有相同内容出现在你最新一条消息**之后**（=同一轮的重放/双投递）才算重复丢弃；
          // 你发了新话之后 TA 再说一样的话（口头禅/"嗯，好呀"）是真回答，照落——以前10分钟内一律吞掉且毫无提示。
          const lastUserTs = (() => {
            for (let i = messages.length - 1; i >= 0; i--) {
              const m = messages[i];
              if (m.role === 'user' && (m.roomId || null) === (rid || null) && (rid ? true : (m.aiId || 'companion') === sid)) return m.timestamp;
            }
            return 0;
          })();
          const resultDup = messages.some((m) => sameReplyMessageIdentity(
            { id: m.id, replyRequestId: m.replyRequestId, replyCid: m.replyCid },
            {
              id: curMessageId,
              replyRequestId: String((event as any).requestId || '').trim() || undefined,
              replyCid: String((event as any).cid || '').trim() || undefined,
            },
          ))
            || (!hasRepeatableAction && !hasStructuredDiary && messages.some(
              m => m.role === 'assistant'
                && (m.roomId || null) === (rid || null)
                && (m.aiId || 'companion') === sid
                && Math.abs(nowTs - m.timestamp) < 10 * 60 * 1000
                && m.timestamp >= lastUserTs
                && (
                  (displayRaw.length >= 6 && m.content.slice(0, 300) === contentSnippet) ||
                  (m.content.length > 50 && displayRaw.length > 50 && m.content.slice(-100) === displayRaw.slice(-100))
                )
            ));
          if (resultDup) {
            clearPending(key);
            dropSlot();
            resolveGroupTurn(key); // 判重丢弃也要把本会话的群聊轮次结掉，别让队列干等到超时
            return;
          }
          // 确认是新回复 → 此刻才真正写库(记忆/板块/画图)。重复的 result 事件因槽已清或被上面去重拦下，走不到这里。
          // 群聊顺手私聊只认本轮活槽：迟到/卡住后复活/旧请求的结果没有活槽或请求号对不上，只剥不发。
          const groupAsideContext = rid && slot?.requestId && (!eventRequestId || eventRequestId === slot.requestId)
            ? { roomId: rid, requestId: slot.requestId }
            : undefined;
          turnSilentTraces = []; // 本轮无声动作痕迹从零收集（一三四批）
          turnSilentDetails = []; // 本轮无声动作完整内容从零收集（一四六批）
          turnReceipts = []; // 本轮动作回执从零收集（一六二批）
          // 一三四〇批：能力痕迹也从零收集。恢复/认领路（watchdog/迟到result）虽也跑提取器，
          // 但不落这个字段——那里残留的痕迹会在下一次真结算的这行被清掉，不会串轮。
          turnCapabilityTraces = [];
          turnHasOwnedFollowup = false;
          const appS = useAppStore.getState();
          const sidRole = appS.roles.find((r) => r.id === sid);
          // 角色卡内容、变量、脚本仍来自成员本人；enabled 必须用请求快照。这样生成中切换/删除
          // 房间后，游戏回复仍走游戏显示与变量，普通回复也不会被后来打开的房间开关误当游戏。
          const sidEffectiveRole = sidRole
            ? roleWithRoomGameAssistant(sidRole, requestGameAssistantMode)
            : sidRole;
          // 用请求发出时的模式结算：生成途中关闭/删除房间开关，不能把已经按游戏助手
          // 生成的回复当普通聊天执行协议、自动写长期记忆；老恢复槽没有快照才退回当前配置。
          const gameAssistantResult = requestGameAssistantMode;
          const hasStickerAnnotation = protoRe('表情批注').test(normProto(vaultChatArtifacts(finalContent).text));
          // 一〇一六批·角色主动查记忆：先剥 [查记忆:] 再收 [记住:]，免得被当成记忆正文。只单聊、开关开、深度<2 才真的去查。
          let lookupDirective: MemoryLookupDirective | null = null;
          if (!gameAssistantResult) {
            finalContent = settleStructuredDiaries(sid, finalContent, replyArtifactVault, { requestId: eventRequestId || slot?.requestId, cid: (event as any).cid, roomId: rid });
            const ld = extractMemoryLookupDirective(finalContent);
            finalContent = ld.content;
            const lookupSourceId = String(eventRequestId || slot?.requestId || '');
            if (ld.lookup && !rid && useAppStore.getState().memoryActiveLookup && memoryLookupDepth(lookupSourceId) < MEMORY_LOOKUP_MAX_DEPTH) lookupDirective = ld.lookup;
            if (ld.lookup) turnSilentTraces.push(`翻了翻记忆「${ld.lookup.label}」`);
          }
          if (!gameAssistantResult) {
            finalContent = extractAndSaveOmbreDeepMemo(sid, finalContent);
            finalContent = extractAndSaveMemos(sid, finalContent);
            finalContent = extractAndSaveFeatures(sid, finalContent, { suppressFishingActions: !!slot?.suppressFishingActions, suppressFarmingActions: !!slot?.suppressFarmingActions, privateGroupRequestId: !rid ? String(eventRequestId || slot?.requestId || curMessageId) : undefined, groupAside: groupAsideContext }); // 括号协议写功能表(日记/待办/心情…)
          } else {
            finalContent = extractGameSmartHomeActions(sid, finalContent);
            const stickerVault = vaultChatArtifacts(finalContent);
            finalContent = restoreChatArtifacts(extractAndSaveFeatures(sid, stickerVault.text, { stickersOnly: true }), stickerVault);
          }
          if (hasRepeatableAction) markActionCidHandled((event as any).cid); // 与恢复路分账；证明动作解析确实走到这里
          if (hasRepeatableAction) markActionRequestHandled((event as any).requestId);
          if (!gameAssistantResult) {
            finalContent = extractImageDirective(sid, finalContent); // [画图:描述] → 自动出图落进聊天
          }
          // ⑩联网降级：只单聊(rid空)、开了智能辅助时拦 [联网搜索:query] → 剥掉这行、稍后据结果续写一次(二趟)。
          // smartAssist 关时整段跳过，finalContent 一字不动 = 与改动前行为完全一致。
          let searchQuery = '';
          if (!gameAssistantResult && useAppStore.getState().smartAssist) {
            const sd = extractSearchDirective(finalContent);
            finalContent = sd.content;
            searchQuery = !rid && !String(eventRequestId || slot?.requestId || '').startsWith('search-followup:') ? sd.query : '';
            if (String(eventRequestId || slot?.requestId || '').startsWith(MEMORY_LOOKUP_REQUEST_PREFIX)) searchQuery = ''; // 查记忆续写轮不再联网
          }
          // 旧版普通聊天续发协议只做显示兼容：剥掉暗号，但不再排第二个模型轮。
          // 这条布尔值只防“整条只剩旧暗号”误入通用剥空跟话，再被系统催出另一条。
          let retiredChatContinuation = false;
          if (!gameAssistantResult) {
            const md = extractMoreDirective(finalContent);
            finalContent = md.content;
            retiredChatContinuation = md.more;
            const dd = extractDeferDirective(finalContent);
            if (dd.minutes) {
              finalContent = dd.content;
              retiredChatContinuation = true;
            }
          }
          const inner = gameAssistantResult ? { content: finalContent, innerVoice: '' } : extractInnerVoicePreservingArtifacts(finalContent);
          finalContent = inner.content;
          // 出站正则(placement=2)：对 AI 输出做 find/replace（影响显示+存储）。
          // 变量更新必须在卡片正则隐藏/改写 UpdateVariable 块之前读取；只写当前角色自己的本地变量仓。
          const gameVariableUpdates = applyGameAssistantResponseVariables(sidEffectiveRole, finalContent, appS.worldbooks);
          // 群聊只使用当前成员自己的正则；旧房间里残留的群级 regexIds 不再进入发送/显示链。
          const roleRegexOut = getRoleRegex(sidRole?.regexIds || [], appS.regexScripts);
          if (sidEffectiveRole?.gameAssistant?.enabled) {
            // 变量协议与几万字节状态栏只存短标记，气泡显示时再渲染。
            // 否则每条消息都持久化一整份 HTML，手机很快就会卡。
            // 不在整条原始 HTML 上截历史层：那会切断标签/脚本外壳。纯剧情在显示层和下一轮
            // 模型历史副本中分别清理，消息原件保留可恢复的完整结构。
            finalContent = stripLegacyGameAssistantVariableCalls(finalContent);
            const hasStatusRenderer = roleRegexOut.some((group) => (group.entries || []).some((entry) => (
              !entry.disabled && !entry.promptOnly && entry.placement?.includes(2) && /StatusPlaceHolderImpl/i.test(entry.findRegex)
            )));
            if (hasStatusRenderer) {
              finalContent = stripGameAssistantStatePayloads(finalContent, sidEffectiveRole.gameAssistant.initialVariables || {});
            }
            finalContent = !finalContent.trim() && gameVariableUpdates > 0
              ? '<StatusPlaceHolderImpl/>'
              : appendGameAssistantStatusPlaceholder(sidEffectiveRole, finalContent, roleRegexOut);
            const { immediate } = partitionGameAssistantRegexScripts(roleRegexOut);
            if (immediate.length) finalContent = applyRegex(immediate, finalContent, 2);
          } else if (roleRegexOut.length) finalContent = applyRegex(roleRegexOut, finalContent, 2);
          finalContent = gameAssistantResult
            ? collapseExactRepeatedAssistantPayload(finalContent)
            : collapseExactRepeatedAssistantPayload(stripMetaSelfTalk(finalContent));
          // 群聊治"自报家门"(2026-07-10 用户截图)：历史喂的是「名字：内容」格式，个别模型会有样学样，
          // 开口先写自己名字。这里把"自己的名字："前缀剥掉(仅剥说话人自己的名字，@别人/提别人不受影响)。
          if (rid) {
            const selfName = (sidRole?.name || '').trim();
            if (selfName) {
              const esc = selfName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
              finalContent = finalContent.replace(new RegExp(`(^|\\n)\\s*[（(【\\[]?${esc}[）)】\\]]?\\s*[:：]\\s*`, 'g'), '$1');
            }
          }
          // 五八〇〇批：设备事实是“未连接/不可用”时，模型若仍从旧习惯臆造整行手表互动，
          // 在落气泡、记忆与蒸馏之前一起剔除。普通手腕陈述和其它亲近动作不受影响。
          if (!gameAssistantResult) {
            finalContent = stripUnavailableWearableStageDirections(finalContent, wearableCanTouchCached(sid));
            // Garden/小镇/聊天室的真实进度由活动卡承载。普通私聊不能因为模型
            // 提到“没进去/还没连上”等旧判断，就被前端追加一条“这趟仍在进行”。
            // 这条追加曾把后台状态误显示成普通聊天内容；世界活动本身仍由服务端
            // 的持久活动记录和 RoleActivityTimelineCard 继续恢复。
          }
          // 一三四〇批·近失暗号不再静默吞：跑完所有提取器还留在正文里的「整行 [中文标签:内容]」
          // ＝没人认识的动作暗号（变体名/新造名）。显示层通用兜底(stripDisplay整行隐藏)会把它藏起来——
          // 以前=动作没生效+用户与TA双双无感知。现在转成可见小注留证据（最多2条），下次好对症补别名；
          // 行本身仍交给显示层隐藏。已知标签(表情给桌宠层/联网搜索关着时…)一律排除，不误报。
          if (!gameAssistantResult) {
            const missRe = /^[ \t]*[[【(（]\s*([^\][【】()（）\n:：=]{1,12}?)\s*[:：=][^\]】)）\n]*[\]】)）][ \t]*$/gm;
            let missCount = 0;
            let mm: RegExpExecArray | null;
            while ((mm = missRe.exec(finalContent)) !== null && missCount < 2) {
              const label = mm[1].trim();
              if (!/[\u4e00-\u9fff]/.test(label) || isKnownProtocolLabel(label)) continue;
              turnReceipts.push(`写了个还没接上的动作暗号「${label}」（这次没有生效）`);
              turnSilentDetails.push(`没认出的暗号原文：${mm[0].trim().slice(0, 200)}`);
              missCount += 1;
            }
          }
          finalContent = restoreChatArtifacts(finalContent, replyArtifactVault);
          const msg: Message = {
            id: curMessageId,
            role: 'assistant',
            content: finalContent,
            thinking: finalThinking || undefined,
            innerVoice: inner.innerVoice || undefined,
            timestamp: Date.now(),
            // 一〇一七·B10：这条回复的输出/输入 token(小字显示在时间戳旁，悬停看输入)；没有 usage 就不带=不显示。
            // Claude(桥接)/GPT/普通 API 三路的 result 事件都带归一后的 usage，所以这里对所有通道生效。
            ...messageUsageFields(event.usage),
            aiId: sid,
            roomId: rid || undefined,
            replyRequestId: String((event as any).requestId || '').trim() || undefined,
            replyCid: String((event as any).cid || '').trim() || undefined,
            // 一四六批：这轮无声动作的完整内容随消息落库——点小注/回执行即可展开看TA到底记了什么。
            silentDetails: turnSilentDetails.length ? [...new Set(turnSilentDetails)] : undefined,
            // 一六二批：本轮动作回执随消息落库，显示端不再全靠白名单正则认小注。
            receipts: turnReceipts.length ? [...new Set(turnReceipts)] : undefined,
            // 一三四〇批：本轮已执行的记录类动作规范协议行。只被 modelHistoryContent 拼进喂模型的
            // 历史副本（少样本示例）；显示/判重/记忆门控/蒸馏都不读它。
            capabilityTraces: turnCapabilityTraces.length ? [...new Set(turnCapabilityTraces)] : undefined,
          };
          // 联网降级：模型只写了 [联网搜索:…] 而没别的话 → 别落一条空气泡，直接进二趟续写。
          // (skipEmpty 仅在 searchQuery 非空即"单聊+smartAssist开+确有联网协议"时可能为真；其余流程恒为 false = 现状不变。)
          // 群聊「旁听」(2026-07-10 治强行接话)：成员这轮觉得没自己的事、只回"旁听"→ 静默收起，不出气泡。
          const bystander = !!rid && /^[（(【\[]?\s*旁听\s*[）)】\]]?[。.…~～]*$/.test(finalContent.trim()) && finalContent.trim().length <= 10;
          // 一三三批·空回兜底（用户0714"显示了头像却没气泡没文字"）：整条回复被协议剥空
          // （模型只写了[记住:]/[心理:]/[画图:]/板块暗号等）时别落空白消息。
          // 一三四批升级：优先用本轮真实动作痕迹拼**具体**小注（"悄悄把一件事记进了心里"），
          // TA下一轮在历史里看得见自己刚才干了什么，用户追问"记了什么"不再对不上号；
          // 什么痕迹都没有才退回笼统句。
          let strippedEmpty = false;
          const stickerOnly = !finalContent.trim() && hasStickerAnnotation;
          const activityOnly = !finalContent.trim() && (turnHasOwnedFollowup || stickerOnly);
          const searchReplyMissing = !finalContent.trim() && !turnSilentTraces.length && !inner.innerVoice && !activityOnly
            && String(eventRequestId || slot?.requestId || '').startsWith('search-followup:');
          // 查记忆续写轮也一字没说：同联网口径给人话状态，不再自动催第三次。
          const lookupReplyMissing = !finalContent.trim() && !turnSilentTraces.length && !inner.innerVoice && !activityOnly
            && String(eventRequestId || slot?.requestId || '').startsWith(MEMORY_LOOKUP_REQUEST_PREFIX);
          if (!finalContent.trim() && !bystander && !searchQuery && !lookupDirective && !activityOnly && !searchReplyMissing && !lookupReplyMissing) {
            finalContent = turnSilentTraces.length
              ? `（${[...new Set(turnSilentTraces)].join('；')}）`
              : inner.innerVoice ? '（有些话没说出口）' : '（安静地记了点什么）';
            strippedEmpty = true;
          }
          // msg 在协议剥离前已创建；必须把最终可见结果同步回去。否则落库仍是空正文，显示层只能
          // 退化成“安静地记了点什么”，也会让这轮真实动作痕迹和后续恢复无法对账。
          msg.content = finalContent;
          // 查记忆首趟不落屏：用户只看查完之后的最终回复；首趟可见文字作为草稿带进续写。
          const skipEmpty = (!!searchQuery && !finalContent.trim()) || !!lookupDirective || bystander || activityOnly || searchReplyMissing || lookupReplyMissing;
          // 一四二批·逐字全覆盖（用户0715三报"API/Claude/GPT哪个通道都要逐字"）：
          // 这条回复只要没被看着打完（差10字以上），落地就接着打——起点=用户已看到的字数，
          // 不重放已读部分；短回复也打（旧的40字门槛已删）。页面没开=seen 0=整条从头打。
          if (!skipEmpty && finalContent.trim()) {
            const seen = revealedLens.get(key) ?? 0;
            if (seen < finalContent.length - 10) markFreshPush(msg.id, seen);
          }
          revealedLens.delete(key);
          // 回复真到了 → 撤掉本轮看门狗留的"（这条没等到回复…）"小注(只撤你最新那句话之后、15分钟内的，
          // 更早轮次的历史小注留着)。不撤的话用户看到"没等到回复"和回复同框，以为TA抽风。
          const staleIds = new Set(replyRecoveryNoticeIds(messages,
            { requestId: eventRequestId || slot?.requestId, aiId: sid, roomId: rid }, Date.now()));
          const staleNotes = messages.filter((m) => staleIds.has(m.id));
          const staleNoteIds = new Set(staleNotes.map((m) => m.id));
          set((s) => {
            const n = { ...s.streams }; delete n[key];
            const base = staleNoteIds.size ? s.messages.filter((m) => !staleNoteIds.has(m.id)) : s.messages;
            return { messages: skipEmpty ? base : [...base, msg], streams: n, sessionId: event.session_id || s.sessionId, isStartupPhase: false };
          });
          if (!skipEmpty && !operationalFailure && typeof noteChatReplyCommitted === 'function') noteChatReplyCommitted((event as any).requestId || slot?.requestId, (event as any).cid);
          clearPending(key); // 可见气泡（或明确的旁听/联网终态）已提交，至此才结束恢复凭据。
          for (const sn of staleNotes) void cacheDelete('messages', sn.id);
          if (!skipEmpty) void cacheSet('messages', msg.id, msg, () =>
            !privateReplyWasForgotten(sid, rid, msg.replyCid)).catch(() => {});
          finishChatUtilities((event as any).requestId || slot?.requestId, searchReplyMissing ? 'failed' : 'completed', '内容已经读取并交给角色，回复也已完成。', '已完成');
          if (searchReplyMissing) pushReplyRecoveryNotice(sid, '⚠️ 搜索资料已保留，但这次没有产生可见答复，未自动再次调用角色。');
          if (lookupReplyMissing) pushReplyRecoveryNotice(sid, '⚠️ 记忆已找回并交给角色，但这次没有产生可见答复，未自动再次调用角色。');
          const memoryRole = useAppStore.getState().roles.find((r) => r.id === sid)
            || { id: sid, name: sid === 'companion' ? 'name' : sid, transportMode: 'A' as const };
          // 一七七批：单聊必须按 aiId 过滤——多角色并行时 B 的结算以前会把"发给 A 的那句话"
          // 当成本轮用户输入喂给记忆速记，张冠李戴（群聊版同类问题早修过，单聊这处漏了）。
          const lastUserText = [...messages].reverse().find((m) =>
            m.role === 'user'
            && (m.roomId || null) === (rid || null)
            && (rid ? (!m.aiId || m.aiId !== sid) : (m.aiId || 'companion') === sid)
          )?.content || '';
          // skipEmpty(旁听/纯联网协议)的回复根本没进对话，没有任何可记的——以前它也会触发一次记忆门控白烧一次系统AI。
          // strippedEmpty(协议剥空的兜底小注)同理：协议本身已各自写库，小注没有可记的，不烧门控。
          if (!gameAssistantResult && finalContent.trim() && !skipEmpty && !strippedEmpty && !operationalFailure) {
            void autoCaptureTurnMemory(memoryRole, String(lastUserText || ''), finalContent, curMessageId, rid);
            // 首页签名复活（一四九批·用户0715"User蹭了一晚上怎么固定了"）：last_chat_note 是老CLI时代
            // 由CLI自己更新的字段，多角色管线谁都不写=永远冻在旧句子。现在每次单聊结算把TA这句话的
            // 开头写回去（零token，10分钟/角色一次防刷库），首页的"签名"跟着TA最新的话活起来。
            void updateLastChatNote(sid, finalContent, !!rid); // 群聊只进本地轮播池(ringOnly)，单聊照旧还写库
          }
          resolveGroupTurn(key);
          if (searchQuery) void get().runSearchContinuation(sid, searchQuery, String((event as any).requestId || slot?.requestId || '')); // 二趟：查完据结果再让角色回一次
          else if (lookupDirective) void get().runMemoryLookupContinuation(sid, lookupDirective, finalContent, String(eventRequestId || slot?.requestId || '')); // 一〇一六批：查记忆后把材料递回去让ta接着答
          // 剥空跟话（一四四批）：TA这轮只有幕后动作、一句话没说 → 马上让TA自己开口，别把用户晾在一行小注前
          // 一四六批：把TA刚才**实际做了什么(带原文)**一并告诉TA——以前只说"刚才记了什么想提就提"，
          // 可暗号内容早被剥掉了，TA在历史里根本看不见，跟话轮像失忆。现在原文就在眼前，对得上号。
          else if (strippedEmpty && !retiredChatContinuation && !turnHasOwnedFollowup && !rid) {
            if (!gameAssistantResult && !String(eventRequestId || slot?.requestId || '').startsWith('search-followup:') && !String(eventRequestId || slot?.requestId || '').startsWith(MEMORY_LOOKUP_REQUEST_PREFIX)) {
              if (allowSilentFollowup(sid)) {
                const didLines = turnSilentDetails.length ? `你刚才实际做的这些事：${[...new Set(turnSilentDetails)].join('；')}。` : '';
                void get().runHiddenContinuation(sid, `（你刚那条整条都是幕后动作，ta那边只看到一行系统小注、没有听到你说一个字——ta还在等你。${didLines}现在把你想说的话自然说出来吧；刚才记下/做了什么，想提就自然提一句，不想提就直接聊。）`);
              } else {
                // 续写本轮再次被协议剥空时，防环闸会拒绝第三次调用；此时给人话状态，不让空消息渲染成谜语小注。
                pushReplyRecoveryNotice(sid, SILENT_REPLY_RECOVERY_NOTICE);
                flushOutbox();
              }
            } else {
              // 游戏卡不使用普通聊天的“幕后动作剥空后再催说一句”机制。
              flushOutbox();
            }
          }
          else flushOutbox(); // 排队发送：这条回完了，队里有你的话就立刻发（有续写时让续写先走，队列等下一拍）
          scheduleIdleDistillCatchUp();
          if (!rid) scheduleIdlePersonaBox(sid);
        } else {
          // 二五一批·幽灵result护栏：槽还是"刚建的空槽"(没流出一个字、15秒内刚有动静)时，这条result
          // 多半是同成员上一轮迟到的尾巴——别把新一轮的"思考中"气泡删掉、也别把新轮次提前放行。
          // 带内容的迟到尾巴(群聊)照迟到路落地/升级半截，内容不丢；不带内容的直接忽略。
          const freshEmpty = slot && !((slot.content || '') + (slot.thinking || '')).trim()
            && !slot.messageId && Date.now() - (slot.updatedAt || 0) < 15000;
          if (freshEmpty && rid && finalContent) {
            landLateGroupResult(sid, rid, finalContent, (event as any).cid, (event as any).requestId, (data as any).chatSurface, (event as any).usage); // 一〇二六：迟到的真实用量一并带上
          } else if (!freshEmpty) {
            clearPending(key);
            dropSlot({ isStartupPhase: false });
            resolveGroupTurn(key);
          }
        }
        return;
      }
    });

    wsClient.on('claude_interrupted', (data) => {
      // 中断时保留【已经输出的部分】，别整条丢掉(用户反馈"点停止就看不到刚说的了")。
      // 只做显示保留：剥掉括号协议用于展示，但不写记忆/板块(半截回复里的协议可能不完整，写库会脏数据)。
      // 后端带来源标签 → 只结掉被打断的那条会话；没带则清所有(兜底)。前端 interrupt() 通常已乐观清过，这里是补收尾。
      flushStreamDeltas(); // 把还在缓冲里的最后一批增量落进槽，半截内容保留完整
      const st = get();
      const key = (data && (data.aiId || data.roomId != null)) ? streamKey(data.aiId || 'companion', data.roomId ?? null) : null;
      const interruptedRequestId = String(data?.requestId || '').trim();
      if (key && interruptedRequestId) {
        const slotRequestId = String(st.streams[key]?.requestId || readPendingAll()[key]?.requestId || '').trim();
        if (!slotRequestId || slotRequestId !== interruptedRequestId) return;
      }
      const keys = (key ? [key] : Object.keys(st.streams))
        .filter(k => !st.streams[k]?.compactDeferred && !readPendingAll()[k]?.compactDeferred);
      for (const k of keys) { deltaBuf.delete(k); revealedLens.delete(k); } // 二五四批：打断收尾也清逐字进度账本
      const newStreams = { ...st.streams };
      const newMsgs = [...st.messages];
      for (const k of keys) {
        const slot = newStreams[k];
        if (!slot) continue;
        emitCancelledFlowNotice(slot, k); // 〇九一一批：整理/换窗被取消也要有明确收尾
        finishChatUtilities(slot.requestId, 'interrupted', '这次回复被手动停止；已经完成的读取步骤都保留。', '已结束');
        const partial = (slot.content || '').trim();
        if (partial) {
          const inner = extractInnerVoicePreservingArtifacts(partial);
          let displayContent = cleanAssistantVisibleText(inner.content, slot.aiId);
          // 一三三批·空回兜底：半截回复剥完协议一个字不剩——有内心话给一句小注，
          // 什么都没有就不落消息（以前会存一条空 content=聊天里"头像+空白"）。
          if (!displayContent.trim() && !inner.innerVoice) { delete newStreams[k]; continue; }
          if (!displayContent.trim()) displayContent = '（有些话没说出口）';
          const msg: Message = {
            id: slot.messageId || `msg-${Date.now()}`,
            role: 'assistant',
            content: displayContent,
            thinking: slot.thinking || undefined,
            innerVoice: inner.innerVoice || undefined,
            timestamp: Date.now(),
            aiId: slot.aiId,
            roomId: slot.roomId || undefined,
            truncated: true,
            replyRequestId: slot.requestId,
          };
          newMsgs.push(msg);
          cacheSet('messages', msg.id, msg);
        }
        delete newStreams[k];
      }
      set({ messages: newMsgs, streams: newStreams });
      for (const k of keys) { clearPending(k); resolveGroupTurn(k); } // 只结被打断的那些会话
      if (!key) { clearPending(); resolveGroupTurn(); } // 没带来源=全部打断(兜底)
    });

    wsClient.on('session_reset_failed', (data) => {
      const pending = pendingManualSessionReset;
      if (!pending || String(data?.requestId || '') !== pending.requestId
        || String(data?.aiId || '') !== pending.aiId
        || String(data?.targetConversationKey || '') !== pending.targetConversationKey) return;
      // 服务端一旦已经持久化目标 key，旧 key 就被永久退役；此后的 ACK 落盘异常也绝不能
      // 把浏览器退回旧肥窗口。只有明确发生在 prepare 之前的拒绝才安全回滚。
      if (data?.keepTargetEpoch !== true) rollbackConversationEpoch(localStorage, pending.epoch);
      else confirmRoleConversationKey(pending.aiId, pending.targetConversationKey);
      settleManualSessionReset(pending, {
        ok: false,
        msg: String(data?.message || '服务器没有确认安全换窗；旧聊天保持不变，未调用 Claude。').slice(0, 180),
      });
    });

    wsClient.on('session_reset', async (data) => {
      if (!userInitiatedSessionReset(data)) {
        console.warn('[session_reset] 收到非用户触发的重置，忽略');
        return;
      }
      const pending = pendingManualSessionReset;
      const requestId = String(data?.requestId || '');
      const resetAiId = String(data?.aiId || '');
      const targetConversationKey = String(data?.targetConversationKey || '');
      const targetEpoch = Math.floor(Number(data?.targetEpoch) || 0);
      // ACK 必须精确对应本标签页刚发出的同角色操作。旧广播、其他标签页、角色切换后的迟到 ACK
      // 一律不能再按“当前角色”清屏或重复推进代数。
      if (!pending || requestId !== pending.requestId || resetAiId !== pending.aiId
        || targetConversationKey !== pending.targetConversationKey || targetEpoch !== pending.epoch.next) {
        console.warn('[session_reset] 换窗确认身份不匹配，已拒绝清屏');
        return;
      }
      if (convEpoch(roleSessionScope(resetAiId)) !== pending.epoch.next
        || conversationKeyFor(resetAiId, null) !== pending.targetConversationKey) {
        settleManualSessionReset(pending, { ok: false, msg: '新窗口标识回读不一致，所以没有清屏。' });
        return;
      }
      confirmRoleConversationKey(resetAiId, targetConversationKey);
      // 手动开窗只改变当前角色的显示边界；原文留在内存和 IndexedDB，供历史与交接读取。
      const cur = resetAiId;
      // 新窗口只隐藏上一窗口已经结束的任务卡；不删除历史，也不打断仍在运行的后台任务。
      useAppStore.getState().hideChatDisplay(cur);
      const hiddenAt = Number(useAppStore.getState().chatHiddenBefore?.[cur]) || Date.now();
      // 开窗开始后、ACK 到达前，手表/游戏等直调入口仍可能把一条新意图放进同角色 outbox。
      // 它属于新窗口，不能跟旧屏一起删。提升到清屏边界之后，并同步更新内存、IDB 与 outbox
      // 指针；任务完成后仍用原 requestId 发送一次，刷新页面也能恢复出这条气泡。
      const keptQueuedMessages = new Map<string, Message>();
      for (const item of outbox) {
        if (item.kind !== 'solo' || item.aiId !== cur) continue;
        const kept = { ...item.msg, timestamp: Math.max(Number(item.msg.timestamp) || 0, hiddenAt + 1) };
        item.msg = kept;
        keptQueuedMessages.set(kept.id, kept);
        cacheSet('messages', kept.id, kept);
      }
      if (keptQueuedMessages.size) persistOutbox();
      for (const k of [...convAnchorTs.keys()]) if (k.includes(`solo:${cur}`)) convAnchorTs.delete(k);
      // ACK 已让旧 key 退役；同角色旧检查点即使稍后完成，也不能再凭“槽已空”续发。
      // 新入箱请求仍属于新窗口，保留它自己的等待身份与作业。
      const oldRetry = rotationCheckpointRetries.get(cur);
      const oldRetryId = String(oldRetry?.payload?.clientRequestId || oldRetry?.payload?.requestId || '');
      if (oldRetry?.role.id === cur && !oldRetry.roomId && oldRetryId && !keptQueuedMessages.has(oldRetryId)) {
        rotationCheckpointRetries.delete(cur);
      }
      const oldPending = readPendingAll()[cur];
      if (oldPending?.aiId === cur && !oldPending.roomId
        && (!oldPending.requestId || !keptQueuedMessages.has(oldPending.requestId))) clearPending(cur);
      const oldDelta = deltaBuf.get(cur);
      if (oldDelta && (!oldDelta.requestId || !keptQueuedMessages.has(oldDelta.requestId))) deltaBuf.delete(cur);
      set((s) => {
        const streams = { ...s.streams };
        if (!streams[cur]?.requestId || !keptQueuedMessages.has(streams[cur].requestId!)) delete streams[cur];
        return {
          messages: s.messages.map((m) => !keptQueuedMessages.has(m.id) ? m : keptQueuedMessages.get(m.id)!),
          sessionId: null, // A通道(CLI)的会话号是全局单条，重开正确
          streams,
          // ACK 已确认新窗口；旧私聊的常驻阶段不能继续声称仍在开窗。
          // 只撤显示态，不把旧请求标成完成；群聊、其他角色及新入箱请求保持原样。
          liveFlow: removeFlowNotices(s.liveFlow, (item) => item.phase === 'running'
            && item.key === cur && item.aiId === cur && !item.roomId
            && (!item.requestId || !keptQueuedMessages.has(item.requestId))),
          isStartupPhase: false,
        };
      });
      for (const entry of Object.values(readFlowJournal())) {
        if (entry.key === cur && entry.aiId === cur && !entry.roomId && !keptQueuedMessages.has(entry.requestId)) {
          clearFlowJournalEntry(entry.requestId);
        }
      }
      settleManualSessionReset(pending, {
        ok: true,
        msg: '服务器已确认新旧窗口标识不同。',
        requestId: pending.requestId,
        sourceConversationKey: pending.sourceConversationKey,
        targetConversationKey: pending.targetConversationKey,
      });
      // 开新窗口只重置会话与刷新提示缓存，不再自动发一条"窗口启动指令"让角色开口。
      // 旧逻辑会把"开窗口/读档/数据库"类人设段落点燃，导致角色误说 Supabase/REST API 并多回复一轮。
    });

    // 所有事件监听都已就位，再发起握手，首个 connection_status/connected 不会漏接。
    wsClient.connect();
    get().loadCache();
  },

  queueSend: (text: string, images?: string[], forAiId?: string, chatSurface?: PrivateChatSurface) => {
    const { currentAiId } = useAppStore.getState();
    const targetAiId = forAiId || currentAiId;
    noteForegroundChatActivity(targetAiId); // 用户继续说话：取消尚未起跑的隐藏续写/人格匣子闲时任务
    const msg: Message = { id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, role: 'user', content: text, images, timestamp: Date.now(), aiId: targetAiId };
    preparedChatTransport.registerFreshMessage(msg);
    if (explicitGardenStopText(text)) bindGardenStopIntents(msg, [targetAiId], useActivityStore.getState().activities);
    if (explicitXhsStopText(text)) bindXhsStopIntent(msg, targetAiId, captureXhsFromActivity(targetAiId));
    // 四六〇〇批：叫停不排队。出箱忙闸(单聊槽3分钟内有动静=压队)会把"停下来"押到本轮回复结束，
    // 断线时更是无限期挂起——而手机会话这段时间还在真实继续玩。stopPhonePlay走HTTP幂等收口，
    // 不依赖WS通道，入队时刻即发即停；sendMessage里的同款检查保留（重放/直调路径兜底，双发无害）。
    if (explicitPhoneStopText(text)) void stopPhonePlay(targetAiId);
    if (explicitGardenStopText(text)) void stopGardenFromUser(targetAiId, msg, true);
    if (explicitXhsStopText(text)) void stopXhsFromUser(targetAiId, xhsStopIntentFor(msg, targetAiId));
    // 二五三批：id带随机尾巴防同毫秒撞车(探子🟠#3)；入队即落盘(探子🔴#1)
    set((s) => ({ messages: [...s.messages, msg] }));
    cacheSet('messages', msg.id, msg);
    const surface = chatSurface || privateChatSurfaceForAi(targetAiId);
    outbox.push({ kind: 'solo', aiId: targetAiId, msg, images, chatSurface: surface,
      firstIssue: issuePrivateFirstHandoff(msg, targetAiId, surface) });
    persistOutbox();
    wsClient.ensureConnected();
    // 已连通时不等300ms连接回调/2秒兜底节拍；本次点击的JS任务结束便立即开始装配并交接。
    // 若还在回复或连接未好，flush自身的忙/连接闸会保留队列，行为与原排队发送一致。
    queueMicrotask(flushOutbox);
  },

  queueGroupSend: (roomId: string, text: string, images?: string[]) => {
    noteForegroundChatActivity();
    const msg: Message = { id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, role: 'user', content: text, images, timestamp: Date.now(), roomId };
    if (explicitGardenStopText(text)) bindGardenStopIntents(msg, useAppStore.getState().rooms.find((r) => r.id === roomId)?.memberIds || [], useActivityStore.getState().activities);
    // 四六〇〇批补件：群聊侧同享"叫停不排队"。会话可能是单聊里开的（决策循环只读单聊备份，
    // 群里的话传不进去）——房间成员逐个幂等收口，没在玩的成员是空操作。
    if (explicitPhoneStopText(text)) {
      for (const mid of useAppStore.getState().rooms.find((r) => r.id === roomId)?.memberIds || []) void stopPhonePlay(mid);
    }
    if (explicitGardenStopText(text)) {
      for (const mid of useAppStore.getState().rooms.find((r) => r.id === roomId)?.memberIds || []) void stopGardenFromUser(mid, msg, true);
    }
    set((s) => ({ messages: [...s.messages, msg] }));
    cacheSet('messages', msg.id, msg);
    const room = useAppStore.getState().rooms.find((candidate) => candidate.id === roomId);
    const fixedSequence = room && roomReplyMode(room.replyMode) === 'fixed'
      ? normalizeGroupReplySequence(room.memberIds, room.replySequence, room.multiRoundReplies === true)
      : [];
    const fixedPendingUser = !!room && fixedGroupReplyCursorNeedsRole(fixedSequence, room.replyCursor);
    const chatSurface = groupChatSurfaceForRoom(roomId);
    outbox.push({ kind: 'room', roomId, msg, images, chatSurface, ...(fixedPendingUser ? { fixedPendingUser: true } : {}) });
    persistOutbox();
    wsClient.ensureConnected();
  },

  queueSilent: (text: string, roomId?: string, forAiId?: string, chatSurface?: ChatSurface) => {
    const { currentAiId } = useAppStore.getState();
    const targetAiId = forAiId || currentAiId;
    const targetSurface: ChatSurface = chatSurface || (roomId ? groupChatSurfaceForRoom(roomId) : privateChatSurfaceForAi(targetAiId));
    outbox.push({ kind: 'silent', aiId: targetAiId, roomId, text, chatSurface: targetSurface });
    persistOutbox();
    wsClient.ensureConnected();
  },

  sendMessage: async (text: string, images?: string[], opts?: { presetMsg?: Message; forAiId?: string; chatSurface?: PrivateChatSurface; holdManualResend?: boolean; fromOutbox?: true }) => {
    if (!roleAuthorityReady) {
      if (opts?.presetMsg) throw new Error('role-authority-sync-pending');
      get().queueSend(text, images, opts?.forAiId, opts?.chatSurface);
      return;
    }
    // 当前是哪个角色，以及这个角色用什么通道（订阅 A / API B）说话。
    // forAiId（一四一批·排队发送）：排队的消息发出时用户可能已切走，按消息原属角色发，不跟当前页面走。
    const { currentAiId, apiConnections, roles } = useAppStore.getState();
    const targetId = opts?.forAiId || currentAiId;
    const role: Role = roles.find((r) => r.id === targetId)
      || { id: 'companion', name: 'name', transportMode: 'A' };
    const aiId = role.id;
    if (cancelledPreparationBlocks(aiId)) {
      if (opts?.presetMsg) {
        if (!isOutboxMessagePending(opts.presetMsg.id)) {
          if (!get().messages.some((message) => message.id === opts.presetMsg!.id)) {
            set((state) => ({ messages: [...state.messages, opts.presetMsg!] }));
          }
          cacheSet('messages', opts.presetMsg.id, opts.presetMsg);
          const surface = opts.chatSurface || privateChatSurfaceForAi(aiId);
          outbox.push({ kind: 'solo', aiId, msg: opts.presetMsg, images, chatSurface: surface });
          persistOutbox();
        }
        throw new Error('cancelled-preparation-settling');
      }
      get().queueSend(text, images, aiId, opts?.chatSurface);
      return;
    }
    // 自动换窗事务进行中时，同一角色的新点击只入持久队列，不能覆盖换窗状态或再次触发模型请求。
    // outbox 重放携带 presetMsg 时保持原件留在队列，换窗完成后由正常 flush 继续发送。
    if (get().streams[aiId]?.rotationPending) {
      if (opts?.presetMsg) throw new Error('automatic-window-running');
      get().queueSend(text, images, aiId, opts?.chatSurface);
      return;
    }
    if (Object.values(get().streams).some(slot => slot.aiId === aiId && slot.compactDeferred)
      || Object.values(readPendingAll()).some(pending => pending.aiId === aiId && pending.compactDeferred)) {
      void reconcilePendingRequestStates(false, '', true);
      if (opts?.presetMsg) throw new Error('role-compact-deferred');
      get().queueSend(text, images, aiId, opts?.chatSurface);
      return;
    }
    const manualWindowTask = getManualWindowTaskSnapshot();
    if (manualWindowTask.phase === 'running' && manualWindowTask.roleId === aiId) {
      // 统一发送咽喉的最后保险：直调入口也不能越过开窗事务。已有 outbox 件抛回给
      // flushOutbox 保留；尚未入箱的直调消息先落持久箱，任务完成后自动发送，不吞用户意图。
      if (opts?.presetMsg) {
        if (!isOutboxMessagePending(opts.presetMsg.id)) {
          if (!get().messages.some((message) => message.id === opts.presetMsg!.id)) {
            set((state) => ({ messages: [...state.messages, opts.presetMsg!] }));
          }
          cacheSet('messages', opts.presetMsg.id, opts.presetMsg);
          const surface = opts.chatSurface || privateChatSurfaceForAi(aiId);
          outbox.push({ kind: 'solo', aiId, msg: opts.presetMsg, images, chatSurface: surface });
          persistOutbox();
          wsClient.ensureConnected();
        }
        // 上游手表云箱只有在本地 outbox 真正拿到 send_accepted 后才允许下一轮 ACK。
        throw new Error('manual-window-running');
      }
      get().queueSend(text, images, aiId, opts?.chatSurface);
      return;
    }
    const gameAssistantMode = opts?.chatSurface === 'private-game-assistant'
      ? true
      : opts?.chatSurface === 'private-chat'
        ? false
        : isGameAssistantRole(role);
    const xhsIntentAtSend = opts?.presetMsg ? xhsStopIntentFor(opts.presetMsg, aiId) : captureXhsFromActivity(aiId);
    const queued = opts?.fromOutbox && opts.presetMsg
      ? outbox.find((it): it is PrivateOutboxItem => it.kind === 'solo' && it.msg.id === opts.presetMsg!.id)
      : undefined;
    const approvedRetry = !!opts?.presetMsg && chatRetryIntents.has(opts.presetMsg.id);
    // Only the direct cloud-inbox call is an ingress. `source` on a restored
    // local pointer is display metadata, not permission to prepare again.
    if (opts?.presetMsg && !opts.fromOutbox && !approvedRetry && isOutboxMessagePending(opts.presetMsg.id)) {
      throw new Error('wearable-original-pending');
    }
    const wearableOriginal = opts?.presetMsg?.source === 'wearable' && opts.presetMsg.id.startsWith('wearable-user-');
    const requiresFirstHandoff = !opts?.presetMsg || (!!queued || wearableOriginal) && !approvedRetry;
    const surface = gameAssistantMode ? 'private-game-assistant' : 'private-chat';
    if (opts?.presetMsg?.id) {
      if (cancelledRequestSet.has(opts.presetMsg.id)) return;
      if (approvedRetry) {
        // A stored retry intent alone is not proof of failure. Resolve the
        // exact attempt before light send, auxiliary work or new assembly.
        const attempt = await resolveChatRetryAttempt(opts.presetMsg.id);
        if (typeof attempt !== 'number') {
          if (typeof attempt === 'string') void reconcilePendingRequestStates(true, '', true);
          return;
        }
      }
      const recovery = approvedRetry ? undefined : preparedChatTransport.retryMessage(opts.presetMsg);
      const resumed = recovery === undefined ? undefined : await recovery;
      if (resumed !== undefined) return; // 原件尚在交接，不重新召回/消费另一份动态尾。
      if (queued && requiresFirstHandoff) {
        if (queued.firstIssue) await queued.firstIssue;
        const hasProof = wearableOriginal
          ? await wearableFirstHandoffAvailable(queued.msg)
          : await cacheHasPrivateFirstHandoff(firstHandoffIdentity(queued.msg, aiId, surface)).catch(() => false);
        if (!hasProof) {
          // An in-page optimization may skip the first storage read. If another
          // tab won since this object was registered, still prefer its exact WAL.
          if (recovery === undefined && await preparedChatTransport.retry(queued.msg.id) !== undefined) return;
          retainUncertainPrivateOutbox(queued);
          return;
        }
        if (cancelledRequestSet.has(queued.msg.id) || !outbox.includes(queued)) return;
      }
      if (wearableOriginal && !queued && !approvedRetry && !await wearableFirstHandoffAvailable(opts.presetMsg)) {
        throw new Error('wearable-original-pending');
      }
    }
    const requestRole = roleWithRoomGameAssistant(role, gameAssistantMode);
    noteForegroundChatActivity(aiId);
    // Bind before any stop/phone network await; preset messages must never rebind.
    const preset = !!opts?.presetMsg;
    const msg: Message = opts?.presetMsg || {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, role: 'user', content: text, images, timestamp: Date.now(), aiId,
    };
    if (!preset) preparedChatTransport.registerFreshMessage(msg);
    const directPreparation: PrivateOutboxItem | undefined = !outbox.some(item => item.kind === 'solo' && item.msg.id === msg.id)
      ? { kind: 'solo', aiId, msg, images, chatSurface: surface } : undefined;
    const preparation = queued ?? directPreparation;
    if (opts?.fromOutbox && !queued) return; // removed while checking an earlier authority gate
    if (approvedRetry && queued) delete queued.recoveryOnly;
    if (requiresFirstHandoff && !preparation) return;
    let ownsSlot = false;
    const forgetScope = `solo:${aiId}`;
    const forgetRevision = contextForgetRevision(forgetScope);
    const mayHandoff = () => {
      if (forgetRevision !== contextForgetRevision(forgetScope) || !roleAuthorityReady || cancelledRequestSet.has(msg.id) || !preparation || !outbox.includes(preparation)
        || !outboxInFlight.has(preparation)) return false;
      const task = getManualWindowTaskSnapshot();
      const slot = get().streams[aiId];
      const pending = readPendingAll()[aiId];
      return !(task.phase === 'running' && task.roleId === aiId) && !slot?.rotationPending && !slot?.compactDeferred
        && !pending?.compactDeferred && (!slot?.requestId || slot.requestId === msg.id)
        && (!ownsSlot || slot?.requestId === msg.id) && (!pending?.requestId || pending.requestId === msg.id);
    };
    let wearableHandoffToken: string | undefined;
    const wearableReference = (): WearableOriginalReference | undefined => wearableHandoffToken
      ? { requestId: msg.id, token: wearableHandoffToken } : undefined;
    const decorateHandoffPayload = (payload: any) => wearableHandoffToken ? { ...payload, wearableHandoffToken } : payload;
    const firstHandoff = requiresFirstHandoff && preparation ? createPrivateFirstHandoffSession(async wal => {
      const issued = preparation.firstIssue;
      if (issued && !await issued) return false;
      if (!mayHandoff()) return false;
      if (wearableOriginal) {
        // The original cloud row owns the seven-day single attempt across
        // devices; local proof eviction or reload cannot issue another one.
        if (wal) {
          // Commit the complete bytes and nonce before any network boundary.
          // The actual chat acceptance claims the cloud row atomically. A
          // killed page can therefore offer this same original after reopening.
          wearableHandoffToken = crypto.randomUUID();
          const saved = wal.value as { body: string };
          const envelope = JSON.parse(saved.body);
          saved.body = JSON.stringify({ ...envelope, payload: decorateHandoffPayload(envelope.payload) });
          await cacheAddPrivateChatOriginal(msg.id, wal.value);
          return true;
        }
        wearableHandoffToken = await claimWearableFirstHandoff(msg);
        return !!wearableHandoffToken;
      }
      return cacheUpdatePrivateFirstHandoff('consume', firstHandoffIdentity(msg, aiId, surface), wal);
    }, mayHandoff, decorateHandoffPayload) : undefined;
    const finishUnusedPointer = () => {
      if (!preparation) return;
      const at = outbox.indexOf(preparation);
      if (at >= 0) { outbox.splice(at, 1); persistOutbox(); }
      outboxInFlight.delete(preparation);
    };
    const preserveWearableOriginal = async () => {
      if (!wearableOriginal || get().messages.some(message => message.id === msg.id)) return;
      // Cloud ingress is a preset, but its original is still the current user
      // turn. Commit it before assembly or a direct action takes custody.
      await cacheSet('messages', msg.id, msg);
      if (!get().messages.some(message => message.id === msg.id)) set(s => ({ messages: [...s.messages, msg] }));
    };
    const runDirectCommand = async (run: () => Promise<void>) => {
      await preserveWearableOriginal();
      if (!firstHandoff) await run();
      else {
        const attempt = await firstHandoff.runExternal('direct', run);
        if (!attempt.started) {
          if (preparation && mayHandoff()) retainUncertainPrivateOutbox(preparation);
          return;
        }
        await attempt.value;
      }
      // These operations own their own server-side ledgers. They do not emit a
      // chat ACK, so complete only the local pointer, never a prepared chat WAL.
      if (wearableOriginal && preparation) retainUncertainPrivateOutbox(preparation);
      else finishUnusedPointer();
    };
    // 1110：用户语音条「[我的语音 N秒｜…]」头只给角色听语气。本轮所有「这句想干什么」的判断（叫停、直达活动、
    // 钓鱼种田、世界书、创作规则、闹钟、防撤退、承接/短轮）只看这一份转写；发出去的正文、排队重发与酒馆宏仍用原文 text。
    const spokenTurnText = spokenTextOfUserVoiceLine(text);
    if (explicitGardenStopText(spokenTurnText)) bindGardenStopIntents(msg, [aiId], useActivityStore.getState().activities, preset);
    if (explicitXhsStopText(spokenTurnText)) bindXhsStopIntent(msg, aiId, xhsIntentAtSend);
    if (directPreparation) {
      if (!preset) {
        set(s => ({ messages: [...s.messages, msg] }));
        void cacheSet('messages', msg.id, msg).catch(() => {});
        directPreparation.firstIssue = issuePrivateFirstHandoff(msg, aiId, surface);
      }
      outboxInFlight.add(directPreparation);
      outbox.push(directPreparation);
      persistOutbox();
    }
    try {
    if (firstHandoff) {
      parkUncertainPrivateSlot(aiId, msg.id);
      if (!mayHandoff()) return;
    }
    // 用户叫停必须先于本轮模型回复落地：即使角色通道正忙、断线或没理解，服务器和本机执行器也会立即收口。
    // 没有手机任务时这是幂等空操作；“别停下来/继续玩别停”明确排除。
    if (explicitPhoneStopText(spokenTurnText)) await stopPhonePlay(aiId);
    if (explicitGardenStopText(spokenTurnText)) await stopGardenFromUser(aiId, msg, !preset);
    if (explicitXhsStopText(spokenTurnText)) await stopXhsFromUser(aiId, xhsIntentAtSend);
    const directWorld = detectDirectWorldRequest(spokenTurnText);
    const directFarm = detectDirectFarmRequest(spokenTurnText, role.name);
    const directRoam = detectDirectRoamRequest(spokenTurnText, role.name);
    markRoleOnline(aiId); hookRolesOffline(); // 在线态由App代劳：跟谁聊就把谁标在线(一六三批前只写name)

    // 恢复/重试以持久消息里的附件为权威来源。调用方若只恢复了轻指针，也不能把原图降级成纯文字。
    if ((!images || images.length === 0) && Array.isArray(msg.images) && msg.images.length > 0) images = msg.images;
    // “让TA漫游去吧”指的是现有的持续漫游，不是只跑一轮的 [出门]。直接走同一个
    // startRoam 入口，先把本地漫游态点亮，再由它的请求账本交给服务器持续执行。
    if (directRoam) {
      const { useRoamStore } = await import('./roamStore');
      await runDirectCommand(() => useRoamStore.getState().startRoam(aiId, 'chat-command', false, wearableReference()));
      return;
    }
    // 明确“去农场”直接进入潮间带真实农场，和迎风小镇完全分流；仍由同一个TA读取同一套记忆后亲自选农活。
    if (directFarm) {
      const { requestFarmChoice } = await import('./farmingStore');
      await runDirectCommand(() => requestFarmChoice(aiId, 'chat', text, msg.id, wearableReference()));
      return;
    }
    // “去小镇/去聊天室”是系统动作，不是让模型自由回答的问题：落下用户原话后立即给唯一占位、只发世界任务。
    // 这样既不依赖TA肯不肯吐暗号，也不会让普通聊天和世界访问同时抢一条通道、多烧一轮额度。
    if (directWorld) {
      await runDirectCommand(() => {
        directWorldLaunchAt.set(directWorldKey(aiId, directWorld), Date.now());
        return launchWorldFromUser(aiId, directWorld, 'continuous', msg.id, wearableReference());
      });
      return;
    }
    // Stop helpers and the initial custody read can yield to a reply on this role.
    if (firstHandoff && !mayHandoff()) return;
    const chatLinkActivityId = extractChatLinkUrls(text).length
      ? beginChatUtility(msg.id, aiId, 'read-webpage', '读取网页', '正在打开你发来的网址', '会先提取正文，再交给角色结合当前对话阅读。')
      : '';
    const visionActivityId = images?.length
      ? beginChatUtility(msg.id, aiId, 'vision', '查看图片', '正在准备图片', `共 ${images.length} 张；会由当前角色自己的通道读取。`)
      : '';
    // 乐观立即进入"思考中"：不等服务器首个事件，按钮马上变方块、显示正在思考；并持久化标记(扛后台/重开)。
    // 只动这个角色自己的槽——别的角色若正在回复，其槽不受影响(多角色并行的关键)。
    ownsSlot = true;
    set((s) => ({ streams: { ...s.streams, [aiId]: { content: '', thinking: '', messageId: null, aiId, roomId: null, connId: aiId, requestId: msg.id, updatedAt: Date.now(), statusText: '正在准备记忆与上下文…', gameAssistantMode } } }));
    writePending(aiId, null, msg.id, gameAssistantMode ? 'private-game-assistant' : 'private-chat');
    // 用户明确邀请“现在/继续/一起去钓鱼”时，本轮直接给当前会话一份紧凑真实存档。
    // 以前要先回复[去钓鱼]，再额外调用一次让TA看存档选路线，最后还要一轮回程=用户一句变3轮。
    // 现在首轮直接选[钓鱼行动]，只剩“选择+回程”2轮；讨论战绩/问刚才几条不会误触发。
    const isVoiceCallFastTurn = !gameAssistantMode && !(images && images.length) && !extractChatLinkUrls(text).length
      && (isCallVoiceLine(parseUserVoiceLine(text)) || /^[（(]语音通话连麦中[：:]/.test(text.trim()));
    if (isVoiceCallFastTurn) {
      set((s) => (s.streams[aiId]?.requestId === msg.id ? { streams: { ...s.streams, [aiId]: { ...s.streams[aiId], statusText: '正在接话…' } } } : {}));
    }
    const directFishing = /(?:想不想|要不要|现在要|一起|继续|再|去|开始).{0,6}(?:钓鱼|下竿|抛竿)|(?:钓鱼|下竿|抛竿).{0,4}(?:吗|吧|去|继续|开始)/.test(spokenTurnText);
    let fishingPrimer = '';
    if (directFishing && !isVoiceCallFastTurn) {
      try {
        const fishing = await import('./fishingStore');
        fishingPrimer = await fishing.fishingChatPrimer(aiId);
      } catch { /* 存档暂时取不到就沿用原[去钓鱼]两段流程，不拦正常聊天 */ }
    }
    // 农场和钓鱼同口径：只有用户这一轮明确邀请时，才把紧凑真实状态放进动态尾巴。
    // 不进稳定system、不每轮带123种图鉴/工具定义，避免为一个小游戏破坏Claude前缀缓存。
    const directFarming = /(?:想不想|要不要|现在要|一起|继续|再|去|开始).{0,8}(?:农场|种田|种地|种菜|收菜|偷菜|农场串门)|(?:农场|种田|种地|种菜|收菜|偷菜|农场串门).{0,5}(?:吗|吧|去|继续|开始)/.test(spokenTurnText);
    let farmingPrimer = '';
    if (directFarming && !isVoiceCallFastTurn) {
      try {
        const farming = await import('./farmingStore');
        farmingPrimer = await farming.farmingChatPrimer(aiId);
      } catch { /* 外部农场暂时取不到不拦正常聊天；若TA发[去农场]会收到明确失败回执 */ }
    }

    // 解析这个角色用哪条"连接"说话：
    //  订阅(A)                  → 走受控桥接（历史空模型使用Claude官方默认）；
    //  API(B)                  → 该角色绑定的中转站连接。
    const { subscriptionService } = useAppStore.getState();
    let conn: ChatConnection | null = null;
    let perConnCacheOff = false; // 这条连接是否**明确关掉**了"缓存断点"(2026-07-12晚起自动化：探测支持=自动打，这个开关只用来强制关)
    if (role.transportMode === 'A') {
      if (subscriptionService.baseUrl && subscriptionService.apiKey) {
        conn = { baseUrl: subscriptionService.baseUrl, apiKey: subscriptionService.apiKey, model: role.subModel || DEFAULT_CLAUDE_SUB_MODEL };
      }
    } else {
      const c = apiConnections.find((c) => c.id === role.connectionId);
      if (c && c.baseUrl && c.apiKey) {
        const apiBillingMode = apiBillingModeForConnection(c) || 'request';
        conn = { baseUrl: c.baseUrl, apiKey: c.apiKey, model: role.model || c.model, apiBillingMode };
        perConnCacheOff = apiBillingMode !== 'token' || c.anthropicCache === false;
      }
    }
    if (!conn) {
      if (directPreparation && preset && !opts?.fromOutbox && msg.source === 'wearable') {
        // The watch still owns the original. No channel means no submission;
        // releasing this temporary pointer must not be mistaken for an ACK.
        set(s => {
          const streams = { ...s.streams };
          if (streams[aiId]?.requestId === msg.id) delete streams[aiId];
          return { streams };
        });
        clearPending(aiId);
        finishChatUtilities(msg.id, 'failed', '当前角色还没有可用通道。', '任务没有开始');
        finishUnusedPointer();
        throw new Error('wearable-channel-unavailable');
      }
      const errMsg: Message = {
        id: `err-${Date.now()}`, role: 'assistant', isSystem: true, timestamp: Date.now(), aiId,
        content: `⚠️ 角色「${role.name}」还没设置好通道，去「角色」页给它选「订阅」并挑个模型，或选一条 API 连接。`,
      };
      set((s) => { const n = { ...s.streams }; delete n[aiId]; return { messages: [...s.messages, errMsg], streams: n }; });
      cacheSet('messages', errMsg.id, errMsg);
      finishChatUtilities(msg.id, 'failed', '当前角色还没有可用通道。', '任务没有开始');
      clearPending(aiId);
      if (directPreparation) finishUnusedPointer();
      return;
    }
    await preserveWearableOriginal();
    // 用户实际发送时才准备首次表情；附件仅用于本轮，不写回消息历史，后续复用角色批注。
    let firstStickers: Awaited<ReturnType<typeof prepareStickerSend>>;
    try { firstStickers = await prepareStickerSend(aiId, text, msg.id, async () => isClaudeOfficialBridgeConn(conn!) || knownVisionCapability(conn!.model) !== 'no'); }
    catch (error) {
      beginChatUtility(msg.id, aiId, 'vision', '发送表情', '图片待重试', error instanceof Error ? error.message : '表情原图暂时读取失败');
      finishChatUtilities(msg.id, 'failed', error instanceof Error ? error.message : '表情原图暂时读取失败', '表情还未发出；原消息保留在队列中');
      set((s) => { const streams = { ...s.streams }; delete streams[aiId]; return { streams }; });
      clearPending(aiId);
      throw error; // 原持久outbox保留这条消息和requestId，恢复网络后重试原发送。
    }
    if (firstStickers.images.length) images = [...(images || []), ...firstStickers.images];
    const stickerUserText = firstStickers.text ? `${text}\n\n${firstStickers.text}` : text;
    // 省 token：从持久化的本会话历史里取"窗口内"的原文(冻结锚点)，无状态发送——成本封顶、利于缓存。
    // 四三〇〇批：isContextNoiseMsg——纯图片消息(空文本+images)必须进窗口，否则挂图无处可挂=丢图。
    const scopedConv = get().messages.filter(
      (m) => !m.roomId && (m.aiId || 'companion') === role.id && !isContextNoiseMsg(m),
    );
    // 六三〇〇批·排队看图守恒：这条消息等候期间，上一轮角色回复可能先落在它后面。
    // 若直接拿“此刻完整会话”，最后一条就成了 assistant，下面挂图分支会静默跳过。每个请求只读取
    // 截止自己气泡的冻结历史，保证当前 user 永远是本轮尾条；后发消息属于它们自己的请求，不能倒灌。
    const conv = conversationThroughRequest(scopedConv, msg.id);
    // 空发送的可见/持久正文仍保持为空，不复制上一条用户气泡；但若上一句是在点名追问旧事，
    // 记忆检索必须继承那一问。此前桥接只继承了“让TA再回一次”，L4却用空串直接返回，
    // 于是服务器实账会出现 rawChars=0、memoryChars=0。
    const previousUserText = [...conv].reverse().find((m) =>
      m.id !== msg.id && m.role === 'user' && typeof m.content === 'string' && m.content.trim()
    )?.content || '';
    const recallText = resolveContinuationRecallText(text, previousUserText);
    const refreshExplicitRecall = !String(text || '').trim() && !!String(recallText || '').trim();
    const win = windowConv(role.id, conv, compactKeepForConn(role, conn));
    // 四三〇〇批：带图行空文本在历史里占位「（图片）」而非「（略）」——后续轮次模型知道这里发过图。
    const apiMsgs: { role: 'user' | 'assistant'; content: any }[] = win.map((m) => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: typeof m.content === 'string'
        ? (modelHistoryContent(m, { role: requestRole, gameAssistantMode }) || (m.role === 'user' && m.images?.length ? '（图片）' : '（略）'))
        : m.content,
    }));
    if (firstStickers.text) {
      const last = apiMsgs[apiMsgs.length - 1];
      if (last?.role === 'user' && typeof last.content === 'string') last.content += `\n\n${firstStickers.text}`;
    }
    // 给最后一条(本次用户消息)带上图片（OpenAI 多模态格式）。Claude 还会携带 expectedVision
    // 到桥接做第二道守恒校验：声明带图却没有 image_url 时，桥接必须 422，绝不让角色收到假纯文字轮。
    let visionPayloadAttached = false;
    if (images && images.length && apiMsgs.length) {
      const imageUrls = images;
      const last = apiMsgs[apiMsgs.length - 1];
      if (last.role === 'user') {
        const attachImages = () => { // 原样塞图(现状行为)
          last.content = [
            ...imageUrls.map((url) => ({ type: 'image_url', image_url: { url } })),
            { type: 'text', text: `（图片交接事实：本轮已附带原图；只有实际成功读取到的画面才是可用内容，未读取到时没有图片事实可描述。）\n\n${stickerUserText || '看看这张图'}` },
          ];
          visionPayloadAttached = true;
        };
        // 五六二批：Claude 官方订阅已经由桥接的“一次性 fork + 仅 Read”原生看图。
        // 这里必须直接交原图，不能先借系统AI（通常是 GPT）识图：否则 Claude 看图会被 GPT 工具/额度状态连坐，
        // 还会无谓多烧一次别的通道。原图与 Read 结果仍只进临时分支，不进入 Claude 长期主会话。
        if (isClaudeOfficialBridgeConn(conn)) {
          attachImages();
        } else {
          // ⑩识图：角色自己的通道能看就自己看（GPT订阅走同一线程原图；自定义API走 image_url）。
          // 五三四〇批红线：看不了图也不许开无记忆窗口/别的通道先看再用文字转述给角色。
          const cap = firstStickers.images.length ? knownVisionCapability(conn.model) : useAppStore.getState().smartAssist ? await visionCapability(conn, firstHandoff?.runAuxiliary) : 'unknown';
          if (cap === 'no') {
            last.content = `（图片交接事实：${VISION_HINT_NO_SYSAI}）\n\n${text || '看看这张图'}`;
          } else {
            attachImages();
          }
        }
      }
    }
    if (visionActivityId) useActivityStore.getState().updateLocal(visionActivityId, {
      state: visionPayloadAttached ? 'running' : 'failed',
      stage: visionPayloadAttached ? '图片已备好，正在送达' : '图片没有完成交接',
      detail: visionPayloadAttached
        ? '服务器收到后才算送达；这张卡只显示传输阶段，不代表角色已经看清画面。'
        : '当前通道没有接收图片；不会把这次请求伪装成“已经查看”。',
    });
    while (apiMsgs.length && apiMsgs[0].role === 'assistant') apiMsgs.shift(); // 首条须为 user
    // 入站正则(placement=1)：对发给 AI 的本次用户输入做 find/replace（只改发出去的，不改显示的原文）。
    const roleRegexIn = getRoleRegex(role.regexIds, useAppStore.getState().regexScripts);
    if (roleRegexIn.length) {
      const lastU = apiMsgs[apiMsgs.length - 1];
      if (lastU && lastU.role === 'user' && typeof lastU.content === 'string') {
        // 一〇二六批：入站替换串里的宏（常见 {{getvar}} 状态栏改写）发送前按本轮上下文展开。
        lastU.content = applyRegex(roleRegexIn, lastU.content, 1, 0, undefined,
          roleDynamicTavernMacros(role, useAppStore.getState(), text, conv, conversationKeyFor(role.id, null)));
      }
    }
    // 系统提示 与 记忆检索 并行跑(两者独立)——省掉一段串行等待，配合语义调用的3秒超时，回复更快。
    // recentTail=上两条对话摘条(只给检索当语境用，见 retrieveDynamicMemory 的 qtext)。
    const recentTail = apiMsgs.slice(0, -1).slice(-2)
      .map((m) => (typeof m.content === 'string' ? stripProtocols(spokenTextOfUserVoiceLine(m.content)).slice(0, 80) : ''))
      .filter(Boolean).join('\n');
    // 一七九批·会话内去重：本对话轮号+1，检索/世界书按账本滤重（见 utils/tailDedup.ts）
    // 六〇〇批：无状态API每轮从零重建请求，压制=记忆真空；标记后账本对其只计轮不压制。
    const conversationKey = conversationKeyFor(role.id, null);
    const dedupKey = tailChannelScope(conversationKey, conn, { stateless: !isStatefulSubscriptionBridgeConn(conn) });
    // 八五一批·发送未交接回滚：轮号+记账动手前先拍快照。下面从bump到装配完的所有记账
    // (检索记忆行/世界书/pbox/vibe/偏好/kind闸)都在这份快照之后，未交接时一把回滚。
    tailSetScopeQuotaMode(dedupKey, gameAssistantMode ? 'normal' : role.quotaMode);
    const tailCp = tailLedgerCheckpoint(dedupKey);
    const dedupTurn = tailTurnBump(dedupKey);
    lastSoloDedupKeyByRole.set(role.id, dedupKey);
    setActivePersonalityWindowIds(role.id, [
      ...win.map((m) => m.id),
      ...conv.filter((m) => Date.now() - Number(m.timestamp || 0) < 30 * 60_000).map((m) => m.id),
    ]);
    // 第三一〇批：Claude官方是持久resume会话，空发送/嗯/好/继续等没有新话题的跟话，TA本来就看得到
    // 上一轮已经注入的记忆；再跑一次召回只会换一批不同记忆并新增cache_write。只对窄白名单+无图片生效，
    // 有实际信息的短句仍完整检索；API/中转站无状态通道也保持原逻辑，绝不因省额度失忆。
    // 1110：语音条按入口算好的 spokenTurnText 判断（与桥接 chatTurnIntentText 同一 shared 函数，isMemoryContinuation 内部已去头）；发出去的正文不变。
    const reuseCurrentMemory = isStatefulSubscriptionBridgeConn(conn) && !(images && images.length)
      && isMemoryContinuation(text) && !refreshExplicitRecall;
    // 三六八〇批·短承接轮判定：≤24字+有状态订阅+无图 → 本轮大概率被桥接 chat-compact 剥动态尾。
    // 48轮节奏的传承/黑匣子horizon补注恰落这种轮=注了送不到还烧账（再饿48轮），让它们让位到
    // 下一条长消息轮。字数口径与桥接 unicodeLength(trim) 同款；空发送/隐藏续写的实际文本是长括号句
    // 不在此列；点名召回等整包放行轮让位只是多等几轮，horizon 本就不钉死具体轮次。
    const compactEligibleTurn = isStatefulSubscriptionBridgeConn(conn) && !(images && images.length)
      && !extractChatLinkUrls(text).length
      && (() => { const n = Array.from(spokenTurnText.trim()).length; return n > 0 && n <= 24; })();
    // 二〇二六〇九一五批·额度设置「每模式各一份」：兜底/表情/智能家居按当前模式(正常/轻量/游戏陪伴)读 profile，缺档继承旧标量。
    // 在并行读取前取一次：智能家居清单开关与它的采样状态必须出自同一份 profile。
    const quotaProfile = resolveClaudeRotationProfile(role, gameAssistantMode ? 'game' : activeClaudeRotationProfileName(role));
    const recentColdConversation = isClaudeOfficialBridgeConn(conn)
      ? ((typeof isVoiceCallFastTurn === 'boolean' && isVoiceCallFastTurn) ? '' : recentConversationColdBlock(conv, win))
      : '';
    // 手动开窗交接袋只会在“新窗口代数”首次尝试时认领；普通 resume 不会把 coldContinuation 送进模型。
    const manualWindowHandoff = isClaudeOfficialBridgeConn(conn)
      ? ((typeof isVoiceCallFastTurn === 'boolean' && isVoiceCallFastTurn) ? '' : await claimManualWindowHandoff(role.id, conversationKey))
      : '';
    // 一一一三 C3b/C4：初始底座只给 Claude、GPT 两个官方订阅桥接的私聊。手动开新窗口的首轮不等桥接回报，先按待送达算补充。
    if (manualWindowHandoff) markInitialBasePending(role.id);
    const initialBase = isStatefulSubscriptionBridgeConn(conn) && !gameAssistantMode && initialBasePending(role.id)
      ? resolveInitialBasePolicy(role) : null;
    const minimalWarmShortCandidate = !gameAssistantMode && role.quotaMode === 'minimal'
      && compactEligibleTurn && !reuseCurrentMemory && !refreshExplicitRecall
      && !manualWindowHandoff && !initialBase
      && !isRecallAnswerEvidenceRequest(spokenTurnText) && !isDirectMemoryDetailQuestion(spokenTurnText)
      && !refersPastMemory(spokenTurnText) && !/记得|想起|忘了|忘记/.test(spokenTurnText)
      && (() => { const lastBg = tailLastTurn(dedupKey, 'minimal-dyn-bg'); return typeof lastBg === 'number' && dedupTurn > lastBg && dedupTurn - lastBg <= 3; })();
    let baseMemoryLines = undefined as string[] | undefined;
    let baseSupplement: string | null = null;
    const localColdDay = isClaudeOfficialBridgeConn(conn)
      ? buildColdDayLedger(continuityMessages(conv), win.map((message) => message.id), [], { maxChars: 1900 })
      : '';
    const localColdWindow = isClaudeOfficialBridgeConn(conn)
      ? buildColdWindowChronicle(continuityMessages(conv), win.map((message) => message.id), { maxChars: 1800 })
      : '';
    const coldContinuationFallback = packColdContinuationBlocks([
      recentColdConversation ? { label: '刚刚这段对话的时间与原文衔接', text: recentColdConversation } : null,
      manualWindowHandoff ? { label: '刚结束窗口的交接摘要与原文', text: manualWindowHandoff } : null,
      localColdDay ? { label: '过去48小时共同时间线', text: localColdDay } : null,
      localColdWindow ? { label: '同一聊天窗口的较早脉络路标', text: localColdWindow } : null,
    ]);
    // 所有发送前辅助读取必须共享一轮有界等待。旧版在主记忆7秒结束后，又串行等人格匣子、相处体感，
    // 最后还会无截止地重读一次冷换血交接包；任一路网络冻结都能让气泡永久停在“正在回应/正在回忆”。
    // 现在并行开跑，最迟7秒交接消息；超时只降级本轮附加背景，原消息、缓存、换血条件和记忆原账都不改。
    const baseSystemPromptP = buildRoleSystemPrompt(role); // 内部慢层各有6秒截止，超时沿用持久成功快照，同时保留完整稳定能力说明
    const cachedLightEntry = rolePromptCache.get(role.id);
    const cachedLightPrompt = cachedLightEntry ? currentCachedRolePrompt(role) : undefined;
    if (!approvedRetry && cachedLightPrompt) {
      fireLightSend(role, conn, requestRole, msg.id, conversationKey, apiMsgs, cachedLightPrompt, gameAssistantMode, images, text, msg, firstHandoff);
    } else if (!approvedRetry) {
      void baseSystemPromptP.then((stablePrompt) => {
        fireLightSend(role, conn, requestRole, msg.id, conversationKey, apiMsgs, stablePrompt, gameAssistantMode, images, text, msg, firstHandoff);
      }).catch(() => { /* 人设构建失败不拦正常发送 */ });
    }
    let selectedAmbientMemory: AmbientMemorySourceFrame | undefined;
    const [
      baseSystemPrompt,
      dyn,
      preferenceTail,
      personalityEvidence,
      ledgerContext,
      pbox,
      vibeL,
      coldContinuation,
      continuationCrossDevice,
      linkSightPayloadRaw,
      gameAssistantSmartHomeSample,
      screenLockSample,
      alarmLine,
    ] = await Promise.all([
      isVoiceCallFastTurn
        ? (cachedLightPrompt
          ? Promise.resolve(cachedLightPrompt)
          : withDeadline(baseSystemPromptP, 1200, buildRoleIdentityForFeature(role, useAppStore.getState().userProfile)))
        : baseSystemPromptP,
      isVoiceCallFastTurn || reuseCurrentMemory
        ? Promise.resolve('')
        : retrieveTurnDynamicMemory(role, recallText, { recentTail, convKey: dedupKey, paidPreparation: firstHandoff?.runAuxiliary, minimalWarmShortReuse: minimalWarmShortCandidate,
          onAmbientFrame: frame => { selectedAmbientMemory = frame; },
          ...(initialBase ? { baseSupplement: { limits: initialBase, onLines: (lines: string[]) => { baseMemoryLines = lines; } } } : {}) }, msg.id,
          () => get().streams[aiId]?.requestId === msg.id), // 空发送的显式旧事追问继承上一句主题
      // 四八九批：这两条也是“从旧资料再挑一份”的动态来源。自然跟话若只停掉主记忆检索，
      // 偏好/账本仍会因“嗯我在→你继续说→我听着”的查询字面变化而每轮换内容、继续制造cache_write。
      // 当前Claude session已经看过上一轮材料；真正新建session又有coldContinuation完整承接，因此一起复用不丢记忆。
      isVoiceCallFastTurn || reuseCurrentMemory
        ? Promise.resolve('')
        : withDeadline(preferenceTailLine(role.id, `${recallText}\n${recentTail}`, preferenceTailRowsForQuotaMode(role.quotaMode)), 4500, ''),
      isVoiceCallFastTurn || reuseCurrentMemory
        ? Promise.resolve({ text: '', evidenceIds: [] })
        : withDeadline(buildPersonalityEvidenceContext(role.id, `${recallText}\n${recentTail}`, role.quotaMode), 4500, { text: '', evidenceIds: [] }),
      isVoiceCallFastTurn || reuseCurrentMemory
        ? Promise.resolve('')
        : withDeadline(retrieveLedgerContext(role.id, `${recallText}\n${recentTail}`), 2500, ''),
      isVoiceCallFastTurn ? Promise.resolve('') : withDeadline(personaBoxInjectOnce(role.id, dedupKey, compactEligibleTurn), 2500, ''),
      isVoiceCallFastTurn ? Promise.resolve('') : withDeadline(vibeTailLine(role.id), 2500, ''),
      !isVoiceCallFastTurn && isClaudeOfficialBridgeConn(conn)
        ? withDeadline(coldContinuationCapsule(role.id, recentColdConversation, conv, win, manualWindowHandoff), 7000, coldContinuationFallback)
        : Promise.resolve(''),
      // 自然跟话跳过主记忆检索，但不能跳过“另一台设备刚聊过的原文”这条连续性保险。
      // 这是只读、3分钟缓存的跨设备差值；有差值才进入本轮动态尾，不会重复跑向量/记忆召回。
      // 六四〇批：GPT官方订阅同为有状态thread，自然跟话复用记忆时同样不能丢这条保险；
      // 原Claude-only门控让GPT复用轮对"另一台设备刚聊的"失明。Claude行为逐字不变，API无状态通道不走复用分支。
      !isVoiceCallFastTurn && reuseCurrentMemory && isStatefulSubscriptionBridgeConn(conn)
        ? withDeadline(retrieveCrossDeviceChatContext(role.id), 4500, EMPTY_CROSS_DEVICE_CHAT)
        : Promise.resolve(EMPTY_CROSS_DEVICE_CHAT),
      // 小红书正文+图片处理可能超过10秒；超时过短会丢掉已成功读取的 INITIAL_STATE。
      isVoiceCallFastTurn ? Promise.resolve('' as any) : withDeadline(loadChatLinkSightBlock(text), CHAT_LINK_SIGHT_TIMEOUT_MS, '' as any),
      // 设备权限每轮独立读取（本模式智能家居清单关闭时只报 off），不能被“嗯/继续”复用记忆或游戏模式跳过；只走零模型状态接口。
      isVoiceCallFastTurn
        ? Promise.resolve({ status: 'not-sampled' as const, text: '' })
        : sampleSmartHomePermission(quotaProfile.smartHomeOff, () => sampleDevicePermission(smartHomeCapabilityLine(role.id), '【智能家居不可用】本轮权限未知，不执行旧指令。')),
      isVoiceCallFastTurn
        ? Promise.resolve({ status: 'not-sampled' as const, text: '' })
        : sampleDevicePermission(screenLockCapabilityLine(role.id), '【iPhone锁屏不可用】本轮权限未知，不执行旧指令。'),
      isVoiceCallFastTurn
        ? Promise.resolve('')
        : withDeadline(roleAlarmCapabilityLine(role.id, spokenTurnText, conv.filter(m => m.role === 'user' && typeof m.content === 'string').slice(-4).map(m => spokenTextOfUserVoiceLine(m.content as string))), 3800, ''),
    ]);
    const gameAssistantSmartHomeLine = gameAssistantSmartHomeSample.text;
    const screenLockLine = screenLockSample.text;
    const deviceSampling = deviceCapabilitySamplingLine(gameAssistantSmartHomeSample, screenLockSample);
    const linkSightPayload = typeof linkSightPayloadRaw === 'string' ? { block: '', images: [] } : linkSightPayloadRaw;
    const linkSightBlock = linkSightPayload.block;
    const linkSightImages: string[] = Array.isArray(linkSightPayload.images) ? linkSightPayload.images : [];
    if (linkSightImages.length && apiMsgs.length) {
      const last = apiMsgs[apiMsgs.length - 1];
      if (last.role === 'user') {
        const existing = Array.isArray(last.content)
          ? last.content
          : [{ type: 'text', text: String(last.content || text || '看看这篇帖子') }];
        last.content = [
          ...linkSightImages.map((url) => ({ type: 'image_url', image_url: { url } })),
          ...existing,
        ];
        visionPayloadAttached = true;
      }
    }
    // 游戏助手会把卡资料放到当前 user 前缀；世界书关键词扫描仍只看原会话副本，
    // 不能让卡片自己的说明词反过来触发另一条世界书并重复注入。
    let systemPrompt = baseSystemPrompt;
    let gameAssistantActivityChars = 0;
    if (gameAssistantMode) {
      const prepared = await prepareGameAssistantTurn(
        requestRole,
        systemPrompt,
        apiMsgs as any,
        useAppStore.getState().worldbooks,
        useAppStore.getState().userProfile?.name?.trim() || '用户',
      );
      systemPrompt = prepared.systemPrompt;
      gameAssistantActivityChars = Math.max(0, Number(prepared.activityChars) || 0);
      apiMsgs.splice(0, apiMsgs.length, ...prepared.messages as any[]);
    }
    // 心声是用户主动开启的可见表达；三种通道都在当前轮副本上提醒，不改稳定 system。
    // 提醒必须先于保护后缀计量，避免 bridge 从绝对尾部切片时挤掉用户原话的开头。
    const promptCharsBeforeInnerVoice = currentUserPromptTextLength(apiMsgs);
    appendInnerVoiceTurnReminder(apiMsgs, !!role.innerVoiceEnabled && !gameAssistantMode && !(typeof isVoiceCallFastTurn === 'boolean' && isVoiceCallFastTurn));
    // 只供成分报告：刚追加的心声提醒是机器文字，不算进「你的原话」；下面的保护长度照旧包含它。
    const innerVoiceReminderChars = Math.max(0, currentUserPromptTextLength(apiMsgs) - promptCharsBeforeInnerVoice);
    // bridge 从最后一个 user 的绝对尾部按长度切出“本轮绝不能去重的当前输入”。
    // 必须在入站正则、卡片沙箱和多模态装配之后取真实长度；减掉我们刚 prepend 的
    // 游戏活动块后，卡脚本对当前 user 的替换/追加也完整留在保护后缀里。
    const requiredCurrentUserChars = Math.max(0, currentUserPromptTextLength(apiMsgs) - gameAssistantActivityChars);
    if (chatLinkActivityId) useActivityStore.getState().updateLocal(chatLinkActivityId, linkSightBlock
      ? { state: 'running', stage: '网页正文已经读取', detail: '正在把页面内容和当前问题一起交给角色。', step: 1, total: 2, addRecent: '提取网页正文' }
      : { state: 'running', stage: '网址读取没有拿到正文', detail: '仍会把原网址交给角色；若页面限制访问，回复里会如实说明。', step: 1, total: 2 });
    // 把"相关记忆 + 世界书 + 当前时间"作为动态层挂到最后一条用户消息上。
    // 放最末尾 → 前面的 system+历史保持稳定、命中厂商前缀缓存；动态内容不污染可缓存区。
    let dynamicComposition: CompositionSection | undefined;
    // 预设对话后段贴末时的剥离前 system 快照——稳定层账按剥离前量（预设总量口径不变），
    // 变量在 try 内赋值、计量在 try 外消费，故声明提升到函数级。
    let systemPromptForMeasure = '';
    let usageParts: DynamicUsageParts = {
      rawUserChars: requiredCurrentUserChars, dynamicMemoryChars: 0, otherTailChars: gameAssistantActivityChars,
      rulesChars: gameAssistantActivityChars,
      chatSurface: gameAssistantMode ? 'private-game-assistant' : 'private-chat',
      quotaMode: normalizeConversationQuotaMode(role.quotaMode),
    };
    // 八五一批：一次性块的原始行外提到try外，未交接分支(!handedOff)才够得着；成功路径用完即弃。
    let takenLandedRows: Array<{ text: string; at: number }> = [];
    let takenCrossFactRow: { text: string; at: number } | null = null;
    let legacyCp: { convKey: string | undefined; turn: number | undefined } | null = null;
    try {
      if (isVoiceCallFastTurn) {
        // 1202·语音通话极速口语直通（不装载动态记忆/世界书/表情菜单，0ms 装配直接交接，主聊天缓存与平时记忆设置 100% 原封不动）
        const callNowStr = new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
        const callHint = `（实时语音通话连麦中：当前在实时语音通话，不装载历史长记忆、不写心理活动与动作旁白，请像真正在电话这头一样直接用1～3句自然简短口语立刻回应。当前时间：${callNowStr}）`;
        const last = apiMsgs[apiMsgs.length - 1];
        usageParts = {
          ...usageParts,
          dynamicMemoryChars: 0,
          otherTailChars: callHint.length,
          rulesChars: callHint.length,
        };
        if (last && last.role === 'user') {
          last.content = placeDynamicTailAroundUser(last.content, callHint, '');
        }
      } else {
      // 世界书动态层：只扫关键词、概率常驻与@Depth；100% Char前/后常驻已在稳定system，本轮不重复。
      // 本地零模型命中 + 2400字分项预算 + 8轮账本，既保留按需背景，又不让肥世界书挤掉真正记忆。
    // 世界书关键词只由本轮用户新输入触发。旧助手回复/远处历史仍作为模型上下文保留，
    // 但不能因为其中曾出现过关键词，就把整条旧设定再次注入 API 动态尾。
    // 1110：语音条只按转写扫关键词，声音描述（开心/咳嗽等）不触发世界书，与群聊同口径。
    const scanText = spokenTurnText;
      // 七六〇批：把会话键+消息深度递给世界书引擎，sticky/cooldown/delay 三个计时字段开始真实生效
      // （作用域=故事本身，故意不带通道后缀：中途换Claude/GPT/API不该让"进行中的事件"重新拉响）。
      // 九四〇批(V1)：动态尾同样展开 {{user}}/{{char}}；8轮账/计时账指纹保持原文口径，老账本零迁移。
      // 一〇二六批：动态层全量宏——时钟/随机/lastMessage 族按本轮真实值，变量写宏落 stat_data 账。
      const turnMacros = roleDynamicTavernMacros(role, useAppStore.getState(), text, conv, conversationKey);
      const wbRaw = scanTriggeredWorldbook(role.worldbookIds, useAppStore.getState().worldbooks, scanText, (c) => tailOnce(dedupKey, 'wb', c) !== '', undefined, { scopeKey: conversationKey, chatDepth: conv.length }, turnMacros);
      // 三五三〇批：世界书动态块打护送标记（见 escortMarks.ts ⑧）。扫描已在上一行烧掉8轮账/计时账，
      // 短承接轮不送达=最长8轮失明；打标后桥接整块护送，烧账变真账。块内空行收拢成单换行是跨侧
      // 契约（桥接切块到空行为止），指纹记的是条目原文、不受此处收拢影响。
      const wb = wbRaw ? `${WORLDBOOK_LIVE_BLOCK_MARK}\n${wbRaw.replace(/\n{2,}/g, '\n')}` : '';
      // 九六〇批(V8)：预设@depth段(injection_position=1)按酒馆语义贴近对话末尾——从稳定system迁出，
      // 挂动态尾并过tailOnce('psd')8轮账（缓存文档②铁律与⑦住户名册）。无此类段的预设=空串零成本。
      // 三八〇〇批·短承接轮让位（同3680传承/黑匣子）：@depth段靠新近度起效且8轮一续；续发恰落
      // 短承接轮=烧账+被剥，条例最长16轮漂出新近度窗口。让位不烧账，下一条长消息轮原样补发。
      const presetDepthRaw = role.presetId ? assemblePresetDepthTail(useAppStore.getState().presets.find((p) => p.id === role.presetId), turnMacros) : '';
      const presetDepthL = presetDepthRaw && !compactEligibleTurn ? tailOnce(dedupKey, 'psd', presetDepthRaw) : '';
      // 创作规则不常驻system：只看本轮用户原文做本地零模型命中，命中才进L4动态尾。
      const creativeRules = gameAssistantMode ? '' : buildTriggeredCreativeRulesBlock(role, useAppStore.getState().userProfile.name, spokenTurnText);
      const nowStr = new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }); // 二九三〇批：TA的世界钟=北京时间
      // 三五五批：心理格式不再进动态尾巴反复提示；这里只保留其它按需板块线索。
      // 板块活性轻推（2026-07-11 用户报"以前会自动写碎碎念/牵挂，现在完全不写了"）：
      // 查库实锤所有板块自动写入停在 07-07（=切官方桥接通道当口）——官方 Claude/codex CLI 自带的强势
      // 助手提示把"自发写协议行"压熄了（明确要求才写）。稳定前缀里的能力说明它看得到但不"想起来用"。
      // 修法=动态尾低频轻推：每 6 轮用户消息附一句"这些空间开着"（软性、想写才写），不每轮催、不破前缀缓存。
      // 与动态尾巴共用持久轮号：更新App不再把“第1轮的人格/传承/轻推”整批重新触发。
      const nudgeN = dedupTurn;
      const protoNudge = !gameAssistantMode && nudgeN % 6 === 0
        ? '（情境合适可直接用当前能力，不必等点名或只口头答应；值得跨窗保留的事实/决定用[记住:]，重要当下感受用[此刻记忆:]；不适合就正常聊。）'
        : '';
      // 人格保存·传承注入（一九二批）：传承开关开着时，每个新会话（convKey变了）注入一次
      // "TA自己留下的存档"（旧模型时期的vibe/情感自评/真实对话范例/亲笔信），软措辞非指令。
      // 记账=convKey+轮次：同会话短期零重复；前端换代(convKey变)立即补注；**桥接侧换血**(convKey不变)
      // 靠"距上次注入≥48轮再补一次"的horizon兜底（二〇三批A7——旧版对桥接换血会静默丢传承）。
      // 开关默认关、换模型自动冻结时才自动打开，平时这行是纯空串判断，零成本零注入。
      const legacy = (() => {
        legacyCp = legacyInjectCheckpoint(role.id);
        const legacy = legacyInjectOnce(role.id, dedupKey, nudgeN, compactEligibleTurn);
        return legacy;
      })();
      // 人格黑匣子(二一九批)：TA自己5天一写的三段档案，新会话首包注一次+48轮horizon补注，平时纯空串零成本
      // 落地消息回灌(二二一批)：TA漫游/唤醒时主动发过的消息一次性告知续用会话里的TA，说完销账，平时空串
      takenLandedRows = takeLandedRows(role.id);
      const landedL = landedLine(takenLandedRows);
      takenCrossFactRow = takeCrossFeatureFactRow(role.id);
      const crossFactL = crossFeatureFactLine(takenCrossFactRow);
      // 时间跳跃提醒(二二五批)：隔了12小时以上再开口才出现，平时空串
      const gapL = timeGapLine(useChatStore.getState().messages.filter((mm) => !mm.roomId && (mm.aiId || 'companion') === role.id), role.id);
      // 相处体感(二一六批缓存安全版)：进L4动态尾巴而非系统提示（前缀缓存零伤害）；tailOnce账本=内容没变8轮内不重复塞
      // 人格证据只在与本轮明确相关时从本机选1~2条；它是过去原件，不是性格规则。
      // 继续走L4+持久tailOnce，绝不进入buildRoleSystemPrompt/systemHash。命中时替代通用“最新4条偏好”，
      // 防同一份喜欢/不喜欢重复占尾巴；无本机原件才保留旧偏好线兜底。
      // 三七二批·反僵化节流：人格证据内容每轮都在换，tailOnce指纹拦不住"每轮换一条旧话注入"；
      // kind级闸=每6轮最多真正注入一次，其余轮TA靠系统人设+记忆自然说话，不被过去的自己锚死。
      // 无状态 API 没有 Provider 历史可承接上一轮被延后的辅助人格材料；轻量在这里必须与正常等价。
      const tailQuotaMode = tailScopeIsStateless(dedupKey) ? 'normal' : role.quotaMode;
      const optionalTailHorizon = optionalTailHorizonForQuotaMode(tailQuotaMode);
      const personaAidHorizon = personaAidHorizonForQuotaMode(tailQuotaMode);
      const minimalShortSilent = minimalWarmShortCandidate && !dyn;
      const personaEvidenceAllowed = !minimalShortSilent && !!personalityEvidence.text
        && tailKindGate(
          dedupKey,
          'persona-evidence',
          personaEvidenceGapForQuotaMode(tailQuotaMode),
        );
      const personaEvidenceL = personaEvidenceAllowed
        ? tailOnce(dedupKey, 'persona-evidence', personalityEvidence.text, optionalTailHorizon)
        : '';
      const preferenceCandidate = minimalShortSilent || personaEvidenceL ? '' : tailOnce(dedupKey, 'preference', preferenceTail, optionalTailHorizon);
      const preferenceHeld = !!preferenceCandidate && tailQuotaMode === 'minimal' && !tailKindGate(dedupKey, 'preference', 6);
      if (preferenceHeld) tailRelease(dedupKey, 'preference', preferenceCandidate);
      const preferenceL = preferenceHeld ? '' : preferenceCandidate;
      const ledgerL = !minimalShortSilent && ledgerContext ? tailOnce(dedupKey, 'ledger', ledgerContext, tailQuotaMode === 'minimal' ? 16 : 4) : '';
      if (!gameAssistantMode && role.quotaMode === 'minimal' && (dyn || personaEvidenceL || preferenceL)) {
        tailNoteTurn(dedupKey, 'minimal-dyn-bg', dedupTurn);
      }
      // 桥接/API角色的稳定system已经说明过心理活动显示格式；动态尾巴不再每8轮重复塞一次，
      // 避免模型逐渐把自然感受写成固定模板，同时保持system字节不变、不触发缓存整包重写。
      // 八六〇批·L4柔性目标：各注入源各自有界，但总和仍可能偶发叠加。超过目标时只让可再检索的
      // 人格辅助延后一轮；当前规则、世界书、一次性连续性、检索记忆、状态与游戏primer绝不为凑数而剔。
      const vibeOnce = tailOnce(dedupKey, 'vibe', vibeL || '', personaAidHorizon);
      const recallHit = hasRecallEvidenceFrame(dyn);
      // 注意力租约：明确追问过去或直接问“X是什么/是谁”时，记忆证据使用完整帧；
      // 这只改变材料的提示层标记，不改变候选池、条数、召回内容或角色说话方式。
      const fullRecallAttention = isDirectMemoryDetailQuestion(recallText)
        || refersPastMemory(recallText)
        || (/记得|想起|忘了|忘记/.test(recallText) && archiveRecallTerms(recallText).length > 0);
      const protectedDyn = dyn;
      // 六三四〇纠偏：旧版曾把“轻量”错误写成角色输出风格要求。只对可能承接旧上下文的
      // 有状态会话送一次撤销声明；无状态 API 没有旧污染，正常/轻量新策略均不再描述输出方式。
      // 游戏助手从未使用普通聊天的额度风格提示，不能把普通聊天的事故撤销语也带进游戏规则。
      const legacyQuotaStyleCorrectionLine = !gameAssistantMode && isStatefulSubscriptionBridgeConn(conn)
        ? tailOnce(dedupKey, 'quota-style-correction-0821', legacyQuotaStyleCorrection(role.quotaMode), LEGACY_QUOTA_STYLE_CORRECTION_HORIZON)
        : '';
      const directoryScope = directoryCapabilityScopeLine(gameAssistantMode ? 'private-game-assistant' : 'private-chat',
        gameAssistantMode ? 'game' : activeClaudeRotationProfileName(role), quotaProfile);
      const smartHomeDynamic = quotaProfile.smartHomeOff ? '' : smartHomeDeviceLinesBlock(gameAssistantSmartHomeLine, dedupKey, (quotaProfile.smartHomeMinutes && quotaProfile.smartHomeMinutes > 0 ? Math.round(quotaProfile.smartHomeMinutes) : 5) * 60_000);
      // 一〇一六批·防撤退（零模型，借鉴 Serein）：本轮用户原文命中"算了/随便/不想说了/失望"等推开信号 →
      // 给TA一行只有它看得见的软提醒（别缩成助手腔、先读ta的边界再以自己的立场沟通）。双冷却：先查只读的
      // 10分钟时间闸（免得白烧轮数闸），再过 tailKindGate ≥6轮，两者都过才注入并记时间戳。
      // 游戏助手/隐藏续写/群聊路径都不走这里；开关 antiRetreatNudge 默认开。rules 源=柔性预算不裁。
      const recentUserTexts = conv.filter((m) => m.id !== msg.id && m.role === 'user' && typeof m.content === 'string').slice(-3).map((m) => spokenTextOfUserVoiceLine(m.content as string));
      const retreatSignal = !gameAssistantMode && useAppStore.getState().antiRetreatNudge !== false ? detectConflictSignal(spokenTurnText, recentUserTexts) : { hit: false, words: [] as string[] };
      const retreatL = retreatSignal.hit && antiRetreatTimeGateOpen(role.id) && tailKindGate(dedupKey, 'anti-retreat', 6) ? antiRetreatNudgeLine() : '';
      if (retreatL) markAntiRetreatShown(role.id);
      // 一〇一六批·心绪余波：TA上一轮自己写的 [情感:]/[此刻记忆:] 自评（2小时内）以一句底色递回；persona 源可软延后，
      // 不挤 memory/worldbook；tailOnce 同内容8轮内不重发。开关 moodAfterglow 默认开。
      const afterglowOnce = !gameAssistantMode && useAppStore.getState().moodAfterglow !== false ? tailOnce(dedupKey, 'mood-afterglow', moodAfterglowLine(role.id), personaAidHorizon) : '';
      // 极简：心绪余波两次之间至少隔一轮。闸只在这句真要带时才记账；被闸挡下就撤销刚记的送达凭证，下一轮仍可带。
      const afterglowGap = moodAfterglowGapForQuotaMode(tailQuotaMode);
      const afterglowHeld = !!afterglowOnce && afterglowGap > 1 && !tailKindGate(dedupKey, 'mood-afterglow', afterglowGap);
      if (afterglowHeld) tailRelease(dedupKey, 'mood-afterglow', afterglowOnce);
      const afterglowL = afterglowHeld ? '' : afterglowOnce;
      const dynParts: DynamicTailPart[] = [
        { id: 'role-alarm', text: alarmLine, source: 'rules' as const },
        { id: 'legacy-persona', text: legacy, source: 'persona' as const }, { id: 'persona-box', text: pbox, source: 'persona' as const },
        { id: 'landed', text: landedL, source: 'continuity' as const }, { id: 'cross-feature', text: crossFactL, source: 'continuity' as const },
        { id: 'ledger', text: ledgerL, source: 'continuity' as const }, { id: 'time-gap', text: gapL, source: 'continuity' as const },
        { id: 'creative-rules', text: creativeRules, source: 'rules' as const },
        // 世界书是本轮触发的直接设定，柔性/硬预算都不为凑数字丢；超目标就如实放行。
        { id: 'worldbook-live', text: wb, source: 'worldbook' as const },
        { id: 'preset-depth', text: presetDepthL, source: 'rules' as const },
        { id: 'vibe', text: vibeOnce, source: 'persona' as const, softDefer: 2 },
        { id: 'persona-evidence', text: personaEvidenceL, source: 'persona' as const, softDefer: 3 },
        { id: 'preference', text: preferenceL, source: 'persona' as const, softDefer: 1 },
        // 一三四〇批：protoNudge 原是超预算时第一个被丢(drop:1)——它是对抗官方CLI强势助手提示压熄
        // 自发协议行的唯一常设手段，本身才百来字，丢了省不出什么却直接饿死能力主动性；改为不可丢。
        { id: 'link-sight', text: linkSightBlock, source: 'other' as const },
        { text: protectedDyn, source: 'memory' as const },
        { id: 'cross-device', text: continuationCrossDevice.text, source: 'continuity' as const },
        // 一〇一六批：防撤退提醒(rules·百字、不可裁)与心绪余波，都只进动态尾。
        // B19·D-1 #4：心绪余波去掉 softDefer——行 ≤120 字、2 小时内才有，为凑软目标让位省不出什么，却丢了“上轮感受”。
        { id: 'anti-retreat', text: retreatL, source: 'rules' as const },
        { id: 'mood-afterglow', text: afterglowL, source: 'persona' as const },
        { id: 'capability-nudge', text: protoNudge, source: 'rules' as const },
        // 智能家居状态块每轮原样重注入(历史实测约5.5k字，占动态尾巴大头)。内容没变就4小时内不重复塞；
        // 一五〇批·逐行去重：只改/新增一台设备就只重发那一行，不再整份重写；锁屏行短且基本稳定，仍随块每轮照带。
        // 读取仍每轮独立(上方 Promise.all 已取最新)，这里只去重"注入"不牺牲实时性。
        { id: 'device-capability', text: deviceCapabilityBlock(smartHomeDynamic, screenLockLine, directoryScope, deviceSampling), source: 'state' as const, components: deviceCompositionParts(smartHomeDynamic, screenLockLine, directoryScope, deviceSampling) },
        // 钓鱼/种田存档同口径：仅明确邀请轮才触发；同份存档没变就4轮内不重复塞，游戏进度一变指纹即变立刻重发。
        { id: 'fishing-primer', text: gameAssistantMode ? '' : tailOnce(dedupKey, 'fishing-primer', fishingPrimer, 4), source: 'state' as const },
        { id: 'farming-primer', text: gameAssistantMode ? '' : tailOnce(dedupKey, 'farming-primer', farmingPrimer, 4), source: 'state' as const },
        { id: 'quota-style-correction', text: legacyQuotaStyleCorrectionLine, source: 'rules' as const },
        { id: 'current-time', text: `(当前时间：${nowStr})`, source: 'state' as const },
      ];
      // 普通轮才做辅助块的跨源精确/高包含去重；memory/worldbook/continuity 以及明确召回轮
      // 在 dedupeDynamicTailParts 内硬保留，不能为了省额度缩小召回候选或证据。
      const dedupedDynParts = dedupeDynamicTailParts(dynParts, { explicitRecall: fullRecallAttention || !!recallHit });
      dynParts.splice(0, dynParts.length, ...dedupedDynParts);
      // 等价于 assembleDynamicTail(dynParts, dynamicTailSoftTargetForQuotaMode(role.quotaMode), DYN_BLOCK_MAX_CHARS)，
      // 但额外返回与 normal 反事实的净差额。
      const dynAssembly = assembleDynamicTailForQuotaMode(dynParts, tailQuotaMode, DYN_BLOCK_MAX_CHARS);
      const deferredTailIds = new Set([...dynAssembly.deferredIds, ...dynAssembly.hardDroppedIds]);
      // 一〇二七批·无状态通道 @depth 贴末修正（酒馆 depth=0 语义）：订阅桥接靠 Provider 会话历史
      // 承接"动态尾在原话之前也贴末"；自定义 API 每轮从零重建，worldbook-live/preset-depth 放在
      // 原话之前=离生成位置最远，弱模型容易忽略格式条例。这里把装配后实际下发的这两块挪到原话之后。
      const statelessScope = tailScopeIsStateless(dedupKey);
      // 预设 promptOrder 里 chatHistory marker 之后的条目在酒馆语义里同样是"排在历史之后"的消息：
      // 整份宏求值（assemblePreset 出口）后按对话后段标题切出。剥离与贴尾原子化——真正替换
      // systemPrompt 挪到「确认贴到末条 user」那一步：期间任何 await 抛错或末条非 user，
      // 都保持旧布局（段仍在 system、不贴尾），绝不双发。稳定层账量剥离前快照（预设总量口径
      // 不变），真挪走时另记 preset-post-history 动态项。有状态通道逐字节不变。
      const presetFullText = rolePromptCache.get(role.id)?.presetText || '';
      const presetPostSplit = statelessScope && presetFullText ? splitPresetPostHistory(presetFullText) : null;
      const presetPostCandidate = (presetPostSplit?.post && systemPrompt.includes(presetFullText)) ? presetPostSplit.post : '';
      systemPromptForMeasure = presetPostCandidate ? systemPrompt : '';
      let presetPostMoved = false;
      const depthTailSplit = tailScopeIsStateless(dedupKey)
        ? splitStatelessDepthTail(dynParts, dynAssembly.items,
            presetPostCandidate ? PRESET_POST_HISTORY_TAIL_REMINDER
              : systemPrompt.includes(PRESET_POST_HISTORY_TITLE) ? PRESET_POST_HISTORY_REMINDER : '')
        : null;
      // 表情菜单独立附在既有材料之后，不挤占人格/记忆预算；桥接独立护送，沿用成功送达账。
      // 菜单不再每轮按用户原话重排（query 一换排序就变→tailOnce 指纹失效→每轮重发约2千字，短承接
      // 被它顶成整包，白烧写缓存额度）。改用稳定空 query，菜单只在表情库真变化时才重发一次，
      // 角色照旧能扫到最爱/最新的备选图；真发表情由正文里的【本次发送的表情】块单独标明。
      // 一五〇批·逐行去重：新增/改动单个表情只重发那一行，不再为加一张图把整份菜单(最多2800字)整块重写；
      // 首轮与周期刷新仍是整份，增量轮用【表情库新增】表头让模型分辨“这是新增”而非完整菜单。
      const stickerMenuRaw = quotaProfile.stickerMenuOff ? '' : await chatStickerContext(aiId, '');
      let stickerL = '';
      if (stickerMenuRaw) {
        const stickerLines = stickerMenuRaw.split('\n');
        const stickerBody = stickerLines.slice(1, -1);
        const stickerFresh = tailFilterLines(dedupKey, 'sticker-line', stickerBody, quotaProfile.stickerMenuRounds && quotaProfile.stickerMenuRounds > 0 ? Math.round(quotaProfile.stickerMenuRounds) : 8);
        if (stickerFresh.length) {
          stickerL = stickerFresh.length === stickerBody.length
            ? stickerMenuRaw
            : `【表情库新增】这是你表情库里新加入、可原样放进回复选用的图。\n${stickerFresh.join('\n')}\n【表情包结束】`;
        }
      }
      const dynBlock = [depthTailSplit ? depthTailSplit.front : dynAssembly.text, stickerL].filter(Boolean).join('\n\n');
      // 顺序：用户原话 → 预设对话后段 → @depth 挪位块 → 指针提醒（与酒馆 PromptManager 一致）。
      const afterUserTail = [presetPostCandidate, depthTailSplit?.after || ''].filter(Boolean).join('\n\n');
      dynamicComposition = measureDynamicAssembly(dynAssembly, stickerL);
      dynamicComposition = extendCompositionSection(dynamicComposition, dynamicComposition.totalChars + gameAssistantActivityChars, 'activity', 'game-assistant');
      if (deferredTailIds.has('preset-depth')) tailRelease(dedupKey, 'psd', presetDepthL);
      if (deferredTailIds.has('vibe')) tailRelease(dedupKey, 'vibe', vibeOnce);
      if (deferredTailIds.has('persona-evidence')) tailRelease(dedupKey, 'persona-evidence', personaEvidenceL, true);
      if (deferredTailIds.has('preference')) tailRelease(dedupKey, 'preference', preferenceL);
      if (personaEvidenceL && !deferredTailIds.has('persona-evidence')) {
        recordPersonalityEvidenceUse(role.id, 'chat', personalityEvidence.evidenceIds);
      }
      // 一一一三 C3b：底座的人格原件按预算补足：扣掉普通尾巴本轮实际发出的条数和字数并排除这些条目，
      // 不过尾巴闸。记忆或人格没算完就是 null，桥接照旧记欠补充；记忆没算出来就不再等人格。
      if (initialBase && baseMemoryLines) {
        const ordinaryEvidenceSent = !!personaEvidenceL && !deferredTailIds.has('persona-evidence');
        const sentEvidenceIds = ordinaryEvidenceSent ? personalityEvidence.evidenceIds : [];
        const basePersonality = await withDeadline<{ text: string } | null>(buildBasePersonalityEvidence(role.id, `${recallText}\n${recentTail}`, {
          maxItems: initialBase.personalityItems - sentEvidenceIds.length,
          maxChars: initialBase.personalityChars - (ordinaryEvidenceSent ? personaEvidenceL.length : 0),
          exclude: new Set(sentEvidenceIds),
        }), 4500, null);
        baseSupplement = composeBaseSupplement(baseMemoryLines, basePersonality ? basePersonality.text : null);
      }
      const last = apiMsgs[apiMsgs.length - 1];
      // 三〇七批·纯诊断刻度：不把任何新文字塞给模型，只把“用户原文/动态记忆/其余尾巴”的字符数
      // 随 metadata 带给桥接账本。下次额度异常可直接分清是用户消息长、记忆肥，还是仅整数显示跨界。
      // 一二七〇批·点名召回护送：本轮检索资料直接命中用户点名话题（“海港书店呢？”这类裸名字问句）
      // 时递 recallHint，桥接短承接见旗标即整包放行，不再把新检索记忆剥掉。纯控制面旗标不进模型
      // 正文；老桥接读不到该字段=行为不变。检索查询用 recallText（空发送继承上一问同款口径）。
      usageParts = {
        rawUserChars: requiredCurrentUserChars,
        ...(selectedAmbientMemory ? { ambientMemoryFrame: selectedAmbientMemory } : {}),
        dynamicMemoryChars: dynAssembly.sourceChars.memory,
        otherTailChars: Math.max(0, dynBlock.length + afterUserTail.length - dynAssembly.sourceChars.memory) + gameAssistantActivityChars,
        worldbookChars: dynAssembly.sourceChars.worldbook,
        personaChars: dynAssembly.sourceChars.persona,
        continuityChars: dynAssembly.sourceChars.continuity,
        stateChars: dynAssembly.sourceChars.state,
        rulesChars: dynAssembly.sourceChars.rules + gameAssistantActivityChars + stickerL.length,
        deferredChars: dynAssembly.deferredChars + dynAssembly.hardDroppedChars,
        frontLightSavedChars: dynAssembly.frontLightSavedChars,
        chatSurface: gameAssistantMode ? 'private-game-assistant' : 'private-chat',
        quotaMode: normalizeConversationQuotaMode(role.quotaMode),
        ...(recallHit ? { recallHint: 1 } : {}),
        ...(linkSightBlock ? { linkSight: 1 } : {}),
      };
      if ((dynBlock || afterUserTail) && last && last.role === 'user') {
        // 剥离与贴尾原子执行：此刻才把对话后段从 system 抽出贴到原话之后；
        // 抽不出（整段此刻不在 system）退回旧布局——不剥也不挪，绝不双发。
        let tailForSend = afterUserTail;
        if (presetPostCandidate) {
          const cutAt = systemPrompt.indexOf(presetFullText);
          if (cutAt >= 0) {
            systemPrompt = systemPrompt.slice(0, cutAt) + presetPostSplit!.pre + systemPrompt.slice(cutAt + presetFullText.length);
            presetPostMoved = true;
          } else {
            tailForSend = depthTailSplit?.after || '';
          }
        }
        last.content = placeDynamicTailAroundUser(last.content, dynBlock, tailForSend);
        if (presetPostMoved) dynamicComposition = extendCompositionSection(dynamicComposition, (dynamicComposition?.totalChars || 0) + presetPostCandidate.length, 'rules', 'preset-post-history');
      }
      }
    } catch { /* 检索失败不阻塞发送 */ }
    // 缓存断点·全自动（2026-07-12晚·用户点名"提高命中率省token"）：探测确认这个站认 cache_control
    // 就**自动打**，不再要求手动开任何开关——探测每次发送本就在跑(结果7天缓存)；打了只省不亏
    // (缓存写1.25x/读0.1x，我们的L1前缀本就逐字稳定)。没定论时先不打，后台探测下次就知道；
    // 不认的站绝不打(防整条400)。单条连接的开关保留但语义=「强制关」：明确关过(false)就尊重。
    // 三六九批P0①：Claude官方桥接整条豁免——探测的'hi'会经服务器relayBlocked的8787豁免打到桥接，
    // 真起一次CLI调用(烧5小时额度+建无关会话)；且桥接繁忙/非200时supported:null不落库=下次发送重探。
    // 桥接的省钱由CLI自己的prompt cache+resume管理，不吃这里的cache_control断点；桥接systemHash
    // 取flattenContent拍平文本，数组→字符串形态回退不改指纹；即使真实指纹变化也只热更新/待更新，
    // 不能触发system-prefix-changed换窗。
    if (conn.apiBillingMode === 'token' && !isClaudeOfficialBridgeConn(conn) && !isDeepSeekConnection(conn)) {
      ensureCacheProbe(conn, firstHandoff?.runAuxiliary);
    }
    const useAnthropicCache = !perConnCacheOff && !isClaudeOfficialBridgeConn(conn) && !isDeepSeekConnection(conn) && cacheBreakpointSupported(conn) === true;
    // 给"最后一条稳定消息"(倒数第二条，最后一条含动态L4)打 cache_control，让中转站缓存 system+历史前缀省钱。
    if (useAnthropicCache && apiMsgs.length >= 2) {
      const anchor = apiMsgs[apiMsgs.length - 2];
      if (anchor) {
        const txt = typeof anchor.content === 'string' ? anchor.content : null;
        if (txt !== null) anchor.content = [{ type: 'text', text: txt, cache_control: { type: 'ephemeral' } }];
        else if (Array.isArray(anchor.content) && anchor.content.length) anchor.content[anchor.content.length - 1] = { ...anchor.content[anchor.content.length - 1], cache_control: { type: 'ephemeral' } };
      }
    }
    // ⑩联网降级：仅单聊、仅开了智能辅助时，在系统提示尾部告知"可以联网"(软能力，非硬指令)。
    // 只在这里(单聊·API通道)加 → 群聊/老nameCLI 不受影响；关掉 smartAssist 时前缀与改动前逐字一致。
    const sysWithSearch = withSearchCapability(systemPrompt);
    // system 层第二断点（一二八批·对照用户0714缓存教程"BP1基础档案"）：以前只有 message[-2] 一个断点，
    // 历史窗口锚点每~16条前移一次，一前移整条前缀 miss——连人设+核心记忆这块最大最稳的部分也要重写。
    // 现在 system 单独成块打断点：锚点前移时 system 块照样命中(只重写历史部分)。
    // 与 message 断点同一道探测闸(认 cache_control 的站才发数组形态)，服务器透传，不认的站拿到的仍是纯字符串。
    usageParts.composition = finishPromptComposition(usageParts.rawUserChars, currentUserPromptTextLength(apiMsgs), dynamicComposition, measureCachedSystem(rolePromptCache.get(role.id), systemPromptForMeasure ? withSearchCapability(systemPromptForMeasure) : sysWithSearch), innerVoiceReminderChars);
    const sysForSend: any = useAnthropicCache
      ? [{ type: 'text', text: sysWithSearch, cache_control: { type: 'ephemeral' } }]
      : sysWithSearch;
    // 只给Claude官方桥接携带：它不进入正常resume正文，桥接真正轻装重开时才作为连续性交接回灌。
    const preparedHandoff = outbox.some((item) => item.kind === 'solo' && item.msg.id === msg.id);
    const handedOff = await sendGroupTurnWithRotationCheckpoint(role, conn, null, {
      connection: { id: role.id, name: role.name, baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.model, ...(conn.apiBillingMode ? { apiBillingMode: conn.apiBillingMode } : {}), ...chatSendSampling(requestRole, conn, conn.model) },
      systemPrompt: sysForSend,
      minecraftSidecarSystemPrompt: buildMinecraftSidecarSystemPrompt(role),
      messages: apiMsgs,
      aiId: role.id, // 让后端给事件打上"这是该角色的流"标签 → 前端归到该角色的槽(多角色并行)
      roomId: null,
      conversationKey,
      clientRequestId: msg.id,
      ...(opts?.holdManualResend ? { holdManualResend: true } : {}),
      ...(explicitGardenStopText(text) ? { gardenStopIntent: gardenStopIntentFor(msg, aiId), rawUserText: text } : {}),
      purpose: 'chat',
      expectedVision: !!(images?.length) && isClaudeOfficialBridgeConn(conn) || (linkSightImages.length > 0 && isClaudeOfficialBridgeConn(conn)),
      // 普通纯聊持久一轮锁；看图/读网页/游戏助手属于用户明确允许的特殊任务，可由各自编排继续。
      roundPolicy: ((images?.length || 0) > 0 || linkSightImages.length > 0 || !!linkSightBlock || gameAssistantMode) ? 'multi' : 'single',
      rotateAfter: isClaudeOfficialBridgeConn(conn) ? rotateAfterFor(requestRole) : 0, // 换血/开窗是Claude专属；GPT依靠持久thread增量续接
      rotateTokens: rotateTokensFor(requestRole), // 一七九批·称包袱：官方会话上下文超过这么多token立即换血(不等冷)
      sessionCompactTokens: sessionCompactTokensFor(requestRole), // 二〇二六〇九一〇批·同窗自压缩：角色本人写交接、原地轻装(不换窗)
      sessionCompactRetryHours: sessionCompactRetryHoursFor(requestRole),
      sessionCompactHandoffChars: useAppStore.getState().handoffSummaryChars,
      cacheLease1h: useAppStore.getState().cacheHeartbeat ? 1 : 0,
      cacheHeartbeatMins: useAppStore.getState().cacheHeartbeatMins, // 心跳控制字段，不进入模型正文
      cacheHeartbeatMaxHours: useAppStore.getState().cacheHeartbeatMaxHours,
      cacheHeartbeatSettingsRevision: useAppStore.getState().cacheHeartbeatSettingsRevision,
      rotationEnabled: rotationEnabledFor(requestRole), // 当前模式自己的总开关；false 时桥接不得再套隐藏硬门槛
      coldMins: coldRotateFor(requestRole).mins, // 历史值原样透传供账单/缓存诊断；不具备开窗授权
      showThinking: isVoiceCallFastTurn ? undefined : (useAppStore.getState().showClaudeThinking || undefined), // 二三一批·原始思考流开关(默认关不发；语音通话强制免流思考)
      coldTokens: coldRotateFor(requestRole).toks,
      rotationSettingsRevision: rotationSettingsRevisionFor(requestRole),
      coldContinuation: coldContinuation || undefined,
      // 一一一三 C3b：null = 本轮没算补充（底座已证明或没跑完），桥接缺底座时据此记「欠补充」。
      ...(isStatefulSubscriptionBridgeConn(conn) ? { baseSupplement } : {}),
      usageParts, // 三〇七批：只进桥接账本，不进模型正文
    }, firstHandoff);
    set((s) => {
      if (preparedHandoff && handedOff) return {}; // 精确HTTP回执已更新；旧await不能改同ID新重试的准备槽。
      const cur = s.streams[aiId];
      if (!cur || cur.requestId !== msg.id) return {};
      if (handedOff && preparedChatTransport.hasPending(msg.id)) return {}; // 同ID下一次允许重试已开始，旧HTTP回执不改它。
      return { streams: { ...s.streams, [aiId]: { ...cur, recovering: !handedOff, statusText: handedOff ? '已送达，正在生成…' : '正在确认服务器接收…' } } };
    });
    if (handedOff === false) {
      void firstStickers.release().catch(() => {}); // 仅释放本轮新领且明确未离开本机的表情，不动不确定的旧交接。
      // 八五一批·发送未交接回滚：走到这=载荷从未离开本机（WS断线/桥接不可达），outbox稍后会重新
      // 装配重发。把本轮的销账与记账全部放回原状——否则重试轮拿到"更薄"的尾巴：落地消息/跨板块
      // 事实永久丢失、检索记忆/世界书/pbox被8轮闸误压、传承要饿48轮horizon。四路各自幂等，重复调用
      // 无害。**交接成功后的中途失败不回滚**：载荷可能已进Provider会话历史，重注=双份注入多烧token，
      // 那条路维持原状按8轮horizon自愈（诚实边界，非疏漏）。
      tailLedgerRestore(dedupKey, tailCp);
      restoreLandedRows(role.id, takenLandedRows);
      restoreCrossFeatureFact(role.id, takenCrossFactRow);
      legacyInjectRestore(role.id, legacyCp);
      runRetrievalUndos(role.id, msg.id); // 仅撤销本请求消费
      const item = outbox.find((it) => it.kind === 'solo' && it.msg.id === msg.id);
      if (item) outboxInFlight.delete(item);
      wsClient.ensureConnected();
      setTimeout(flushOutbox, 350);
    } else if (handedOff) {
      // HTTP消费由精确ACK入口提交，迟到的await不能清掉后来同角色新请求的undo袋。
      if (!preparedHandoff && get().streams[aiId]?.requestId === msg.id) clearRetrievalUndos(role.id, msg.id);
      if (!preparedHandoff && get().streams[aiId]?.requestId === msg.id) markActivity(aiId);
    }

    // 五五七〇批：蒸馏不再在交接瞬间跑——那一刻 Claude 槽正被本轮聊天占着，
    // purpose=distill 会被桥接当场 503（日账 8/14 26 聊对 1 蒸的病根）。
    // 回复落地后由 scheduleIdleDistillCatchUp 在跑道空了再踢（含跨会话记忆桥）。
    // 相处气息：零模型复用TA已经亲自写下的感受/关系记忆，不再额外烧角色额度，也不让系统AI代笔。
    void maybeUpdateVibe(role);
    // 人格黑匣子(二一九批)：仍由TA本人写；五八一〇起只在回复落地后连续空闲5分钟再核共享水位，
    // 不在主聊天刚交接时与正聊/蒸馏争抢 Claude 跑道。
    // 人设进化(默认关·多角色)：开了才跑，每天最多一次，随相处小幅更新情感面板。后台非阻塞。
    if (!firstHandoff || handedOff === true) maybeEvolvePersona(role.id, role.name);
    } finally {
      if (directPreparation) {
        outboxInFlight.delete(directPreparation);
        flushOutbox();
      }
    }
  },

  // 群聊：发一条消息。每个房间有自己的发言方式：
  //  random：round 0 全员并行；后续轮按群体状态/熟悉度带随机扰动串行接话（旧行为）。
  //  fixed：严格按房间 replySequence 串行执行，角色可重复，ABAB / ABBA 都逐项照做。
  // 事件路由 / turn 解析 / pending / 写库全部按【成员槽】各归各的，并行时不串槽、不串词。
  sendGroupMessage: async (roomId: string, text: string, images?: string[], opts?: { presetMsg?: Message; fixedPendingUser?: boolean; chatSurface?: GroupChatSurface }) => {
    const { rooms, roles } = useAppStore.getState();
    const room = rooms.find((r) => r.id === roomId);
    if (!room) return;
    const requestGroupGameAssistantMode = opts?.chatSurface === 'group-game-assistant'
      ? true
      : opts?.chatSurface === 'group-chat'
        ? false
        : !!room.gameAssistantEnabled;
    const requestGroupSurface: GroupChatSurface = requestGroupGameAssistantMode
      ? 'group-game-assistant'
      : 'group-chat';
    // 四六〇〇批补件：ChatWindow群聊直发不经queueGroupSend，叫停兜底放在这里（与入队检查双发幂等无害）。
    if (explicitPhoneStopText(text)) for (const mid of room.memberIds || []) void stopPhonePlay(mid);
    // 上一条固定群计划已经完整交给云端后，本机不再与它争游标。用户仍可继续发消息：先原样
    // 进入持久发件箱，等服务器宣告旧计划完成再按先来后到装配下一条，既不重复旧角色也不丢新话。
    if (activeCloudGroupPlanByRoom.has(roomId)) {
      if (!opts?.presetMsg) get().queueGroupSend(roomId, text, images);
      return;
    }
    // 八三二批·并发重入锁：上一轮群发还在回合循环里就再进来(快速连发/静默续写/outbox节拍撞车)，
    // 本条转排队保顺序——直发路先上屏再进箱；outbox重放路把件塞回箱尾(不能直接return：flushOutbox
    // 在promise落定后会把原件从箱里删掉，直接return=消息静默丢失)。等在跑轮次结束由outbox节拍自动送出。
    if (roomSendsInFlight.has(roomId)) {
      if (opts?.presetMsg) { outbox.push({ kind: 'room', roomId, msg: opts.presetMsg, images, chatSurface: requestGroupSurface }); persistOutbox(); }
      else get().queueGroupSend(roomId, text, images);
      return;
    }
    roomSendsInFlight.add(roomId);
    try {

    // 断线 outbox 的消息已经先上屏并落缓存，恢复后只真正发出，不能再复制一条气泡。
    const userMsg: Message = opts?.presetMsg || { id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, role: 'user', content: text, images, timestamp: Date.now(), roomId };
    if (explicitGardenStopText(text)) {
      bindGardenStopIntents(userMsg, room.memberIds || [], useActivityStore.getState().activities, !!opts?.presetMsg);
      for (const mid of room.memberIds || []) void stopGardenFromUser(mid, userMsg, !opts?.presetMsg);
    }
    if ((!images || images.length === 0) && Array.isArray(userMsg.images) && userMsg.images.length > 0) images = userMsg.images;
    if (!opts?.presetMsg) {
      set((s) => ({ messages: [...s.messages, userMsg] }));
      cacheSet('messages', userMsg.id, userMsg);
    }

    // 房间全体成员(含没配好 API 的)：用于"群里有谁"的事实说明与 round0 顺序。
    const allMembers = room.memberIds
      .map((id) => roles.find((r) => r.id === id))
      .filter((r): r is Role => !!r);
    const membersShuffled = [...allMembers].sort(() => Math.random() - 0.5); // 发言顺序不固定
    const replyMode = roomReplyMode(room.replyMode);
    const normalizedFixedIds = normalizeGroupReplySequence(room.memberIds, room.replySequence, room.multiRoundReplies === true);
    // 旧档/异常导入若标了 fixed 却没有队列，保守退到“成员顺序各一次”，不能把整条用户消息静默吞掉。
    const fixedReplyIds = normalizedFixedIds.length
      ? normalizedFixedIds
      : normalizeGroupReplySequence(room.memberIds, room.memberIds, false);
    // 固定计划从用户气泡落地起就进持久发件箱，不能等记忆/群摘要装配完才登记：
    // iOS 恰在这几秒杀页时，重开仍可用 presetMsg 原地续跑，不复制用户气泡。
    // 若旧轮仍欠角色，本条用户消息先跟在欠账之后；这个跨“我”状态也一并落盘，重开不跳号。
    const directFixedPendingUser = replyMode === 'fixed' && !opts?.presetMsg
      && fixedGroupReplyCursorNeedsRole(fixedReplyIds, room.replyCursor);
    const directFixedPlanItem = replyMode === 'fixed' && !opts?.presetMsg
      ? { kind: 'room' as const, roomId, msg: userMsg, images, chatSurface: requestGroupSurface, ...(directFixedPendingUser ? { fixedPendingUser: true } : {}) }
      : null;
    if (directFixedPlanItem) {
      outbox.push(directFixedPlanItem);
      persistOutbox();
    }
    // 用户已经发出的这条消息本身就是队列里的“我”：直发时自动对齐并消费从当前游标起最近的用户位，
    // 随后循环放行到下一处“我”。不能先跑到用户位再停一次，逼用户重复发第二条才让后续角色开口。
    // outbox 重放不重新对齐——它从下面已持久保存的精确角色格继续，避免断线时跳过尚未完成的成员。
    const preservePendingRoles = directFixedPendingUser || opts?.fixedPendingUser === true;
    const fixedSegment = nextGroupReplySegment(
      fixedReplyIds,
      room.replyCursor,
      !opts?.presetMsg || preservePendingRoles,
      preservePendingRoles,
    );
    if (replyMode === 'fixed' && !opts?.presetMsg && fixedSegment.consumedUserTurn) {
      const alignedCursor = fixedSegment.speakerIndexes[0] ?? fixedSegment.nextCursor;
      useAppStore.getState().updateRoom(roomId, { replyCursor: alignedCursor });
    }
    const everyone = allMembers.map((x) => x.name).join('、');

    // 群聊熟悉度：本次发送算一次(最近400条邻接计数)，给上下文软线索+round≥1排序用。
    const fam = roomFamiliarityPairs(roomId);
    const famOf = (a: string, b: string) => fam.get([a, b].sort().join('|')) || 0;

    // 群聊摘要锚点：读现成备忘(10分钟缓存)给本轮所有成员当软背景；后台顺手检查要不要消化新滑出窗口的老对话。
    const digestLine = await roomDigestLine(roomId).catch(() => '');
    // 保留旧契约锚点：const groupLinkSightBlock = await loadChatLinkSightBlock(text)
    const groupLinkSightPayload = await loadChatLinkSightBlock(text);
    const groupLinkSightBlock = groupLinkSightPayload.block;
    void maybeDigestRoom(room);

    // 群聊通道解析与单聊 resolveRoleConn 同一套：API(B)走绑定的中转站，订阅(A+选了模型)走桥接(GPT/Gemini/Claude官方都行)。
    // 以前这里写死只认 B → 配成「订阅」的角色被整个挡在群聊外(当时没考虑订阅角色进群)，现在补上。
    const connOf = (m: Role) => resolveRoleConn(m);
    const eligible = (m: Role) => !!connOf(m);

    const pushNote = (m: Role, content: string) => {
      const note: Message = { id: `note-${Date.now()}-${m.id}`, role: 'assistant', content, timestamp: Date.now(), aiId: m.id, roomId };
      set((s) => ({ messages: [...s.messages, note] }));
      cacheSet('messages', note.id, note);
    };
    const nameOf = (id?: string) => roles.find((r) => r.id === id)?.name || 'AI';
    const uname = useAppStore.getState().userProfile?.name?.trim() || '';
    let memberTurnSeq = 0;
    let stickerMemberPreparationFailed = false;
    const cloudPreparedByRole = new Map<string, {
      role: Role; payload: any; commit: () => void; rollback: () => void; releaseNew: () => Promise<void>;
    }>();

    // ── 单个成员的一"回合"：建自己的成员槽、算自己的 systemPrompt/记忆、发自己的 sendGroupTurn、await 自己的 turn。
    // round0 时把每个成员的这函数丢进 Promise.all → 并发；round≥1 时逐个 await → 串行接话。
    // 槽 key = streamKey(m.id, roomId) = 「room:房间id:成员id」，各成员互不覆盖(并行不串槽)。
    const runMemberTurn = async (m: Role, isFirst: boolean, includeImages = isFirst, includeOwnLatest = false, fixedSequenceIndex?: number, cloudPrepare = false): Promise<boolean> => {
      const conn = connOf(m)!; // 只对 eligible(m) 的成员调用，conn 必在
      const memberKey = streamKey(m.id, roomId);
      const effectiveMember = roleWithRoomGameAssistant(m, requestGroupGameAssistantMode);
      const groupGameAssistantMode = isGameAssistantRole(effectiveMember);
      const groupQuotaProfile = resolveClaudeRotationProfile(effectiveMember,
        groupGameAssistantMode ? 'game' : activeClaudeRotationProfileName(effectiveMember));

      // 治群聊卡住(2026-07-10)：走官方订阅桥接的成员，先问一眼桥接忙不忙。正忙就本轮直接让路(出一条
      // 淡note)，不再进队干等90秒把整个群拖住；下轮自然还有机会。
      // 七二二批(审计690-2)重修：①旧版直连 conn.baseUrl 的 /health 从浏览器到不了(回环地址+HTTPS混合
      // 内容禁令+桥接无CORS+/health已加鉴权)，预检自引入起从未真正生效——改走同源 /api/bridge-lane 服务
      // 器代理；②GPT官方成员补同款预检(此前完全没有，忙时靠90/150秒放行闸把整轮群聊拖满)。codex并发=3
      // 且后台任务会被前台抢跑道，所以判"忙"=前台槽全满或已有前台在排；Claude仍是并发=1有人跑就让路。
      // round0全员并发预检时大家都还没起跑，互不误伤；让路note文案与旧版逐字一致。
      // 随机群聊仍可在桥接忙时让该成员本轮让路；固定队列不能跳号。尤其 B 刚结束时，
      // /api/bridge-lane 可能还短暂显示 running=1，若照旧预检会把紧随其后的 C 直接跳掉。
      // 固定模式交给桥接自己的等待队列串行接续，兑现“我→B→C / ABBA”逐项必达的设置。
      if (shouldYieldBusyGroupSpeaker(replyMode) && isStatefulSubscriptionBridgeConn(conn)) {
        try {
          const lane: any = await (await fetch('/api/bridge-lane', { signal: AbortSignal.timeout(4000), cache: 'no-store' })).json();
          if (lane?.ok === true) {
            const busy = isClaudeOfficialBridgeConn(conn)
              ? (lane.claudeRunning || 0) > 0 || (lane.claudeWaiting || 0) > 0
              : Math.max(0, (lane.codexRunning || 0) - (lane.codexBackgroundRunning || 0)) >= Math.max(1, lane.codexMax || 0)
                || (lane.codexForegroundWaiting || 0) > 0;
            if (busy) {
              pushNote(m, `（${m.name} 这轮在忙别的，先没接上话）`);
              return true;
            }
          }
        } catch { /* 查不到不拦——按原流程走，有90秒活性超时兜底 */ }
      }

      // 固定队列的请求身份必须绑定“用户消息×队列格”，不能绑定本次 JS 调用里的临时计数。
      // 断线/杀页后从同一格续跑会复用 requestId，服务端幂等账只认领旧结果，不会重复调用模型。
      const turnRequestId = fixedSequenceIndex == null
        ? `${userMsg.id}:${m.id}:${++memberTurnSeq}`.slice(0, 120)
        : `${userMsg.id}:fixed-${fixedSequenceIndex}:${m.id}`.slice(0, 120);

      // 轮到(或轮次开始)：先把该成员的槽置成"思考中"(空内容)，带上 provider id 供定向打断。
      // 并发时这一步在各自 await 之前同步执行 → 所有参与成员的"思考中"气泡瞬间一起出现。
      // 二五一批：同成员上一轮的槽若还挂着没结算的内容(90秒超时被放行、result迟迟没到)，先落地再重建——
      // 以前直接清零重建，用户已看到的上一轮回复当场消失(像被撤回)。
      if (!cloudPrepare) {
        if ((get().streams[memberKey]?.content || '').trim() && !(await landSlotThenDrop(memberKey))) return false;
        set((s) => ({ streams: { ...s.streams, [memberKey]: { content: '', thinking: '', messageId: null, aiId: m.id, roomId, connId: `room:${roomId}:${m.id}`, requestId: turnRequestId, updatedAt: Date.now(), statusText: '正在准备记忆与上下文…', gameAssistantMode: groupGameAssistantMode } } }));
        writePending(m.id, roomId, turnRequestId, groupGameAssistantMode ? 'group-game-assistant' : 'group-chat'); // 每个成员各写各的"正在生成"标记(扛后台/重开)
        markRoleOnline(m.id); // 群聊发言成员也标在线，状态卡不再只有name"在线"（一六三批）
      }

      // 从该成员视角整理"群里到目前为止的对话"：自己说的=assistant，别人(用户/其他成员)=user 行带名字。
      // round0 并行时各成员读到的都是"用户这句(+历史)"、看不到彼此本轮的回复 → 天然"各答各的"。
      // 同样套滚动窗口，群聊也不会随聊越久越贵。
      // 四三〇〇批：isContextNoiseMsg——群聊纯图片消息同病同修（空文本+images 进窗口，挂图才有 user 尾条）。
      const scopedRoomMsgs = get().messages.filter(
        (t) => t.roomId === roomId && !isContextNoiseMsg(t) && !t.content.startsWith('（'),
      );
      const requestRoomMsgs = isFirst ? conversationThroughRequest(scopedRoomMsgs, userMsg.id) : scopedRoomMsgs;
      const roomMsgs = windowConv(`room:${roomId}`, requestRoomMsgs, compactKeepForConn(m, conn));
      // 本成员这一轮"在回应谁"：首轮=用户这句；后续轮=最近别人说的那句(让它接着聊，检索也按这句走)。
      let roundText = text;
      if (!isFirst) {
        roundText = '';
        for (let i = roomMsgs.length - 1; i >= 0; i--) {
          const t = roomMsgs[i];
          if ((includeOwnLatest || t.aiId !== m.id) && typeof t.content === 'string') { roundText = t.content; break; }
        }
      }
      // 固定串行里后发言者也应看见用户本轮图片；同一角色重复发言只在第一次附图，避免重复烧图账。
      let firstStickersG: Awaited<ReturnType<typeof prepareStickerSend>>;
      try { firstStickersG = await prepareStickerSend(m.id, includeImages ? text : '', turnRequestId, async () => isClaudeOfficialBridgeConn(conn) || knownVisionCapability(conn.model) !== 'no'); }
      catch (error) {
        stickerMemberPreparationFailed = true;
        pushNote(m, `（${m.name}的表情未发出：${error instanceof Error ? error.message : '原图暂时读取失败'}）`);
        clearPending(memberKey);
        set((s) => { if (s.streams[memberKey]?.requestId !== turnRequestId) return {}; const streams = { ...s.streams }; delete streams[memberKey]; return { streams }; });
        return false; // 等其他成员自己的事务结算后再释放房间，不能一人异常撕开Promise.all。
      }
      const roundImages = includeImages ? [...(images || []), ...firstStickersG.images] : undefined;
      // 串词治理(并行下更要保住)：本人历史=assistant 原文(不带名字)；别人(含用户)的话=「名字：内容」放 user 侧——
      // 说话人边界清清楚楚，模型没有理由替别人接着说。用户有名字就用真名。
      // 二九七批·治群聊"记忆时间混乱"(用户0721:把昨晚吃泡面当成今晚又要吃/把今天的事当成昨晚)：历史转写以前只带说话人、
      // 不带"哪天说的"——昨晚和今天的消息在角色眼里连成一串,自然串了天。跨天时给那条打个日期标【今天】/【昨天】/【M月D日】,
      // 角色就能把事件放回正确那天。纯内容前缀不改结构;convo 合并同角色时前缀自然留着。
      const dayLabelOf = (ts?: number): string => {
        if (!ts) return '';
        const days = bjDayIndex() - bjDayIndex(ts);
        if (days <= 0) return '今天'; if (days === 1) return '昨天'; if (days === 2) return '前天';
        if (days <= 6) return `${days}天前`;
        const d = bjShift(ts);
        return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`;
      };
      const raw = roomMsgs.map((t, i) => {
        const day = dayLabelOf(t.timestamp);
        const prevDay = i > 0 ? dayLabelOf(roomMsgs[i - 1].timestamp) : '';
        const dp = (day && day !== prevDay) ? `【${day}】` : ''; // 跨天才打标,省 token
        const c = typeof t.content === 'string'
          ? (modelHistoryContent(t, { gameAssistantMode: groupGameAssistantMode }) || (t.role === 'user' && t.images?.length ? '（图片）' : '（略）'))
          : t.content; // 只清喂模型的副本，不改聊天原文（四三〇〇批：带图行占位「（图片）」）
        if (t.role === 'assistant' && t.aiId === m.id) return { role: 'assistant' as const, content: (dp && typeof c === 'string') ? `${dp}${c}` : c };
        if (t.role === 'assistant') return { role: 'user' as const, content: `${dp}${nameOf(t.aiId)}：${c}` };
        return { role: 'user' as const, content: `${dp}${uname || '用户'}：${c}` };
      });
      // 合并连续同角色，避免部分中转站对连续 user 行报错，并保持前缀稳定利于缓存。
      const convo: { role: 'user' | 'assistant'; content: any }[] = [];
      for (const x of raw) {
        const lastm = convo[convo.length - 1];
        if (lastm && lastm.role === x.role) lastm.content += `\n${x.content}`;
        else convo.push({ ...x });
      }
      while (convo.length && convo[0].role === 'assistant') convo.shift(); // 首条须为 user
      // 固定队列允许 AABB 这类同一角色连续开口。此时历史末尾是它自己的 assistant 消息，
      // 补一条只描述队列状态的 user 事件，保证各 API 的消息结构合法，也明确这是新的一回合。
      if (includeOwnLatest && convo[convo.length - 1]?.role === 'assistant') {
        convo.push({ role: 'user', content: `（群聊「${room.name}」的固定发言队列现在又轮到你了。）` });
      }

      // 五五七〇批：此处不再立刻 bridgeDistill。马上就要占 Claude 槽，蒸必 503。
      // 这条本来就是 void 非阻塞，从未等写完再装配本轮提示词——搬到闲时不损失本回合记忆。
      // 六〇一〇批：下一角色的稳定人设与动态检索彼此独立，先同时起跑。旧路先等稳定层最多6秒，
      // 再等记忆7秒、人格证据4.5秒，角色间会平白空出十几秒；并行只缩等待，不删任何材料。
      const basePromise = buildRoleSystemPrompt(effectiveMember, { noEpochBump: true });
      // 只给事实：这是群聊、群里有谁、你是谁、消息怎么标注。不加任何"该怎么说话"的硬指令。
      // 熟悉度软线索(真实历史推导)：只在信号明确时给一句事实，不下任何"该多跟谁说话"的指令。
      // 一八三批·冻结1小时：这句话在系统提示里，群里聊着聊着"搭话最多"换了人→字节一变，该成员的
      // 官方前缀缓存整个作废(与180批预设坑同类)。软线索不差这一小时的新鲜度，字节稳定换缓存命中。
      let famLine = '';
      const famKey = `${m.id}|${roomId}`;
      const famCached = famLineCache.get(famKey);
      if (famCached && Date.now() - famCached.at < 60 * 60 * 1000) famLine = famCached.line;
      else {
        try {
          const others = allMembers.filter((x) => x.id !== m.id).map((x) => ({ x, c: famOf(m.id, x.id) }));
          const top = others.sort((a, b) => b.c - a.c)[0];
          if (top && top.c >= 3) famLine = `这个群到现在，你和${top.x.name}搭话搭得最多。`;
        } catch { /* 没有线索就不加 */ }
        if (famLineCache.size > 200) famLineCache.clear();
        famLineCache.set(famKey, { line: famLine, at: Date.now() });
      }
      const groupSearchBoundary = useAppStore.getState().smartAssist
        ? '当前这个群聊入口不执行普通即时消息的联网搜索协议；不要输出联网搜索标签。'
        : '';
      const groupCtx = `（这是群聊「${room.name}」，里面有：${everyone}，还有${uname || 'ta'}。你是其中的${m.name}。群里别人说的话——包括${uname || 'ta'}的——都会以「名字：内容」的样子标注出现；没带名字标注的是你自己之前说的。你发出的内容，就是你${m.name}自己在群里说的话——直接说就行，开头不用写自己的名字，系统会自动标注。群里的话不一定每句都是说给你的：点了谁的名字、或明显在回应谁，那就是说给那个人的。有的话前面带着【今天】【昨天】【几月几日】这样的标记，那是它是哪天说的——别把前几天的事当成此刻正在发生、也别拿旧的一件事当成天天都会的习惯。${famLine}${groupSearchBoundary}你就像平时在群里一样，想说就说；要是觉得这轮没你什么事、不想插话，就只回两个字「旁听」，这轮就安静待着。）`;
      // 群聊严格按成员隔离：稳定层由 buildRoleSystemPrompt(effectiveMember) 读取该成员自己的
      // 预设/常驻世界书；房间旧档中的群级绑定不再参与任何新请求。
      const tavernState = useAppStore.getState();
      // 群聊按“被提示的成员”展开宏，每个成员各自读出自己的名字。
      // 一〇二六批：群聊动态尾同样接全量宏（变量/时钟/lastMessage 按成员自己的账与本轮群对话）。
      const roomAllMsgs = get().messages.filter((t) => t.roomId === roomId);
      // 种子用「成员×房间」会话键——跨轮恒定，{{pick}} 在同一对话同一位置结果稳定。
      const memberMacros = roleDynamicTavernMacros(m, tavernState, roundText, roomAllMsgs, conversationKeyFor(m.id, roomId));
      let systemPrompt = '';
      // 群聊也接按需检索：把该成员"和这次相关的记忆 + 当前时间"挂到最后一条 user 上(末尾→不破坏前缀缓存)。
      let groupDynamicComposition: CompositionSection | undefined;
      let groupUsageParts: DynamicUsageParts = {
        rawUserChars: roundText.length, dynamicMemoryChars: 0, otherTailChars: 0,
        chatSurface: groupGameAssistantMode ? 'group-game-assistant' : 'group-chat',
        quotaMode: normalizeConversationQuotaMode(m.quotaMode),
      };
      // 云端固定队列会在这条已装配载荷后面追加前序角色的真实回复。把动态块的精确前缀长度
      // 一并交给服务器，后续仍能正确区分“可去重机器资料”和“绝不能省掉的新群聊正文”。
      let cloudDynamicPrefixChars = 0;
      let pendingGroupDynBlock = '';
      if (firstStickersG.text) {
        const last = convo[convo.length - 1];
        if (last?.role === 'user' && typeof last.content === 'string') last.content += `\n\n${firstStickersG.text}`;
      }
      let protectedGroupUserChars = currentUserPromptTextLength(convo);
      const conversationKey = conversationKeyFor(m.id, roomId);
      // 八五一批·发送未交接回滚（群聊成员轮）：账本键/快照/一次性块原始行外提到try外，!handedOff分支用。
      let memberDedupKey = '';
      let memberTailCp: TailLedgerCheckpoint | null = null;
      let takenLandedRowsG: Array<{ text: string; at: number }> = [];
      let takenCrossFactRowG: { text: string; at: number } | null = null;
      try {
        // 1110：本轮与最近几句若是用户语音条，检索/账本/人格查询只看转写（按行去头，发给模型的正文不变）。
        const scanText = spokenTextOfUserVoiceLine([roundText, ...convo.slice(-4).map((c) => (typeof c.content === 'string' ? c.content : ''))].join('\n'));
        // 一七九批·会话内去重：群聊按"成员×房间"各记各的账本（口径=该成员的官方会话）
        // 六〇〇批：该成员走无状态API时同样跳过压制（口径与单聊一致）。
        const memberChannel = { baseUrl: conn.baseUrl, model: m.model || conn.model };
        const dedupKey = tailChannelScope(conversationKey, memberChannel, { stateless: !isStatefulSubscriptionBridgeConn(memberChannel) });
        memberDedupKey = dedupKey;
        memberTailCp = tailLedgerCheckpoint(dedupKey);
        tailTurnBump(dedupKey);
        // 群聊召回增强：用"本轮+最近几句群对话"当查询 → 私聊里和当前话题相关的记忆更容易被带进群。只影响检索广度、不动存储。
        const deviceCapabilitiesG = Promise.all([
          sampleSmartHomePermission(groupQuotaProfile.smartHomeOff, () => sampleDevicePermission(smartHomeCapabilityLine(m.id), '【智能家居不可用】本轮权限未知，不执行旧指令。')),
          sampleDevicePermission(screenLockCapabilityLine(m.id), '【iPhone锁屏不可用】本轮权限未知，不执行旧指令。'),
        ]);
        let selectedAmbientMemoryG: AmbientMemorySourceFrame | undefined;
        const [dyn, ledgerContextG, personalityEvidence] = await Promise.all([
          retrieveTurnDynamicMemory(
            effectiveMember,
            isGameAssistantRole(effectiveMember) ? roundText : (scanText.trim().slice(0, 500) || roundText),
            { inRoom: true, roomId, recentTail: scanText.slice(-500), convKey: dedupKey, recallIntentText: roundText,
              onAmbientFrame: frame => { selectedAmbientMemoryG = frame; } },
            turnRequestId, () => !cancelledRequestSet.has(userMsg.id)
              && (cloudPrepare || get().streams[memberKey]?.requestId === turnRequestId),
          ),
          groupGameAssistantMode
            ? Promise.resolve('')
            : withDeadline(retrieveLedgerContext(m.id, scanText.slice(-1000)), 2500, ''),
          groupGameAssistantMode
            ? Promise.resolve({ text: '', evidenceIds: [] })
            : withDeadline(buildPersonalityEvidenceContext(m.id, scanText.slice(-1000), effectiveMember.quotaMode), 4500, { text: '', evidenceIds: [] }),
        ]);
        const [smartHomeSampleG, screenLockSampleG] = await deviceCapabilitiesG;
        const smartHomeLineG = smartHomeSampleG.text, screenLockLineG = screenLockSampleG.text;
        const deviceSamplingG = deviceCapabilitySamplingLine(smartHomeSampleG, screenLockSampleG);
        tailSetScopeQuotaMode(dedupKey, groupGameAssistantMode ? 'normal' : effectiveMember.quotaMode);
        const wbIds = [...new Set(m.worldbookIds || [])]; // 只扫当前成员自己的世界书
        // 七六〇批：群聊同样接通计时字段——每个成员按"成员×房间"各记各的粘性/冷却账，深度=本群消息总数。
        const wbRawG = scanTriggeredWorldbook(wbIds, useAppStore.getState().worldbooks, scanText, (c) => tailOnce(dedupKey, 'wb', c) !== '', undefined, { scopeKey: conversationKey, chatDepth: get().messages.filter((t) => t.roomId === roomId).length }, memberMacros);
        // 三五三〇批：群聊世界书块同款护送标记+空行收拢（单聊侧注释详述；成员×房间各自的账本不受影响）。
        const wb = wbRawG ? `${WORLDBOOK_LIVE_BLOCK_MARK}\n${wbRawG.replace(/\n{2,}/g, '\n')}` : '';
        // 预设@depth段同样只读当前成员自己的预设，按被提示成员展开宏。
        const psdMember = m.presetId ? assemblePresetDepthTail(tavernState.presets.find((p) => p.id === m.presetId), memberMacros) : '';
        const presetDepthRawG = psdMember;
        // 三八〇〇批·群聊同款psd短轮让位：按成员通道判（成员可各走不同通道）；后续接话轮的
        // roundText=别人的长发言，天然不让位。roundImages只在首轮存在，与单聊无图口径一致。
        const spokenRoundText = spokenTextOfUserVoiceLine(roundText);
        const compactEligibleTurnG = isStatefulSubscriptionBridgeConn(memberChannel) && !(roundImages && roundImages.length)
          && !extractChatLinkUrls(roundText).length
          && (() => { const n = Array.from(spokenRoundText.trim()).length; return n > 0 && n <= 24; })();
        const presetDepthG = presetDepthRawG && !compactEligibleTurnG ? tailOnce(dedupKey, 'psd', presetDepthRawG) : '';
        const creativeRulesG = groupGameAssistantMode
          ? ''
          : buildTriggeredCreativeRulesBlock(m, useAppStore.getState().userProfile.name, spokenRoundText);
        const nowStr = new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }); // 二九三〇批：TA的世界钟=北京时间
        // 「把私聊的TA拉进群」：带上该成员自己私聊(roomId空、aiId=本成员)的最后几条原文——只取该角色自己的私聊(各带各的、不串)。
        const privMsgs = groupGameAssistantMode ? [] : get().messages.filter(
          (t) => !t.roomId && t.aiId === m.id && typeof t.content === 'string' && !isContextNoise(t.content) && !(t.content as string).startsWith('（'),
        );
        const privTailCount = isClaudeOfficialBridgeConn(conn) ? 3 : 6;
        const privArr = privMsgs.slice(-privTailCount).map((t) => `${t.role === 'user' ? (uname || '用户') : m.name}：${(modelHistoryContent(t) || '').slice(0, 120)}`).filter((l) => l.length > 3);
        const privTail = privArr.length ? `（你和${uname || 'ta'}最近私下聊的（你自己记得就好，别在群里复述出来）：\n${privArr.join('\n')}）` : '';
        // 一七九批：群摘要/私聊尾巴同过账本（内容变了会自动重发；没变8轮内不重复塞）
        // 二二二批·落地回灌补群聊：TA漫游发过消息后用户若只在群里跟TA说话，那笔账单聊路径永远收不到——
        // 落地消息是通道级事实(不是1:1私密产物)，群里也告知；自带销账不会双份。legacy/pbox/vibe仍只走单聊(1:1关系产物，按设计)。
        takenLandedRowsG = groupGameAssistantMode ? [] : takeLandedRows(m.id);
        const landedG = landedLine(takenLandedRowsG);
        takenCrossFactRowG = groupGameAssistantMode ? null : takeCrossFeatureFactRow(m.id);
        const crossFactG = crossFeatureFactLine(takenCrossFactRowG);
        // 时间跳跃提醒(二二五批)：群里隔了半天以上再开口，告诉每个成员"上面是那时候的事"
        const gapG = timeGapLine(useChatStore.getState().messages.filter((mm) => mm.roomId === roomId));
        const tailQuotaModeG = tailScopeIsStateless(dedupKey) ? 'normal' : m.quotaMode;
        const optionalTailHorizonG = optionalTailHorizonForQuotaMode(tailQuotaModeG);
        const personaEvidenceAllowedG = !!personalityEvidence.text
          && tailKindGate(
            dedupKey,
            'persona-evidence',
            personaEvidenceGapForQuotaMode(tailQuotaModeG),
          );
        const personalityEvidenceG = personaEvidenceAllowedG
          ? tailOnce(dedupKey, 'persona-evidence', personalityEvidence.text, optionalTailHorizonG) : ''; // 三七二批：kind级节流，同单聊
        const ledgerG = ledgerContextG ? tailOnce(dedupKey, 'ledger', ledgerContextG, 4) : '';
        // 群聊补齐与单聊相同的柔性目标：只让可再取回的辅助摘要/私聊近况/人格证据延后一轮；
        // 当前触发的规则、世界书、实际检索记忆、一次性连续性和当前状态全部保护。
        const groupRecallHit = hasRecallEvidenceFrame(dyn);
        const protectedDyn = dyn;
        const legacyQuotaStyleCorrectionLineG = !isGameAssistantRole(effectiveMember) && isStatefulSubscriptionBridgeConn(conn)
          ? tailOnce(dedupKey, 'quota-style-correction-0821', legacyQuotaStyleCorrection(m.quotaMode), LEGACY_QUOTA_STYLE_CORRECTION_HORIZON)
          : '';
        const digestG = tailOnce(dedupKey, 'digest', digestLine || '', optionalTailHorizonG);
        const privateContextG = tailOnce(dedupKey, 'priv', privTail || '', optionalTailHorizonG);
        // 群聊顺手私聊的用法提示：开着且今天还有名额才提，同窗 24 轮内只提一次；云端固定计划在服务器执行、不投递，不提。
        const privateAsideTeachG = !groupGameAssistantMode && !cloudPrepare && privateAsideRemainingToday(m.id, m) > 0
          ? tailOnce(dedupKey, 'private-aside', privateAsideTeachingLine(uname), PRIVATE_ASIDE_TEACH_HORIZON) : '';
        const smartHomeDynamicG = groupQuotaProfile.smartHomeOff ? '' : smartHomeDeviceLinesBlock(smartHomeLineG, dedupKey, (groupQuotaProfile.smartHomeMinutes && groupQuotaProfile.smartHomeMinutes > 0 ? Math.round(groupQuotaProfile.smartHomeMinutes) : 5) * 60_000);
        const directoryScopeG = directoryCapabilityScopeLine(groupGameAssistantMode ? 'group-game-assistant' : 'group-chat',
          groupGameAssistantMode ? 'game' : activeClaudeRotationProfileName(effectiveMember), groupQuotaProfile);
        const groupDynParts: DynamicTailPart[] = [
          { id: 'device-capability', text: deviceCapabilityBlock(smartHomeDynamicG, screenLockLineG, directoryScopeG, deviceSamplingG), source: 'state' as const, components: deviceCompositionParts(smartHomeDynamicG, screenLockLineG, directoryScopeG, deviceSamplingG) },
          { id: 'landed', text: landedG, source: 'continuity' as const }, { id: 'cross-feature', text: crossFactG, source: 'continuity' as const },
          { id: 'ledger', text: ledgerG, source: 'continuity' as const }, { id: 'time-gap', text: gapG, source: 'continuity' as const },
          { id: 'creative-rules', text: creativeRulesG, source: 'rules' as const },
          { id: 'worldbook-live', text: wb, source: 'worldbook' as const },
          { id: 'preset-depth', text: presetDepthG, source: 'rules' as const },
          { id: 'persona-evidence', text: personalityEvidenceG, source: 'persona' as const, softDefer: 1 },
          { id: 'link-sight', text: groupLinkSightBlock, source: 'other' as const },
          { text: protectedDyn, source: 'memory' as const },
          { id: 'digest', text: digestG, source: 'memory' as const, softDefer: 2 },
          { id: 'private-context', text: privateContextG, source: 'continuity' as const, softDefer: 3 },
          { id: 'quota-style-correction', text: legacyQuotaStyleCorrectionLineG, source: 'rules' as const },
          { id: 'private-aside', text: privateAsideTeachG, source: 'rules' as const },
          { id: 'current-time', text: `(当前时间：${nowStr})`, source: 'state' as const },
        ];
        const dedupedGroupDynParts = dedupeDynamicTailParts(groupDynParts, { explicitRecall: groupRecallHit });
        groupDynParts.splice(0, groupDynParts.length, ...dedupedGroupDynParts);
        // 等价于 assembleDynamicTail(groupDynParts, dynamicTailSoftTargetForQuotaMode(m.quotaMode), DYN_BLOCK_MAX_CHARS)，
        // 同时记录 light 相对 normal 的零模型净差额。
        const groupDynAssembly = assembleDynamicTailForQuotaMode(groupDynParts, tailQuotaModeG, DYN_BLOCK_MAX_CHARS);
        // 与单聊同款：空 query 稳定指纹，菜单只在表情库真变化时重发，不再随轮次重排顶成整包。
        // 一五〇批·逐行去重：新增/改动单个表情只重发那一行，不再为加一张图把整份菜单整块重写。
        const stickerMenuRawG = groupQuotaProfile.stickerMenuOff ? '' : await chatStickerContext(m.id, '');
        let stickerG = '';
        if (stickerMenuRawG) {
          const stickerLinesG = stickerMenuRawG.split('\n');
          const stickerBodyG = stickerLinesG.slice(1, -1);
          const stickerFreshG = tailFilterLines(dedupKey, 'sticker-line', stickerBodyG, groupQuotaProfile.stickerMenuRounds && groupQuotaProfile.stickerMenuRounds > 0 ? Math.round(groupQuotaProfile.stickerMenuRounds) : 8);
          if (stickerFreshG.length) {
            stickerG = stickerFreshG.length === stickerBodyG.length
              ? stickerMenuRawG
              : `【表情库新增】这是你表情库里新加入、可原样放进回复选用的图。\n${stickerFreshG.join('\n')}\n【表情包结束】`;
          }
        }
        const dynBlock = [groupDynAssembly.text, stickerG].filter(Boolean).join('\n\n');
        groupDynamicComposition = measureDynamicAssembly(groupDynAssembly, stickerG);
        const deferredGroupIds = new Set([...groupDynAssembly.deferredIds, ...groupDynAssembly.hardDroppedIds]);
        if (deferredGroupIds.has('preset-depth')) tailRelease(dedupKey, 'psd', presetDepthG);
        if (deferredGroupIds.has('persona-evidence')) tailRelease(dedupKey, 'persona-evidence', personalityEvidenceG, true);
        if (deferredGroupIds.has('digest')) tailRelease(dedupKey, 'digest', digestG);
        if (deferredGroupIds.has('private-context')) tailRelease(dedupKey, 'priv', privateContextG);
        if (deferredGroupIds.has('private-aside')) tailRelease(dedupKey, 'private-aside', privateAsideTeachG);
        if (personalityEvidenceG && !deferredGroupIds.has('persona-evidence')) {
          recordPersonalityEvidenceUse(m.id, 'chat', personalityEvidence.evidenceIds);
        }
        const lastc = convo[convo.length - 1];
        // 一二七〇批·点名召回护送（群聊成员轮同款）：命中判定用用户本轮原话（roundText），
        // 不用拼了群聊尾巴的 scanText——防上一话题词借尾巴假命中。
        groupUsageParts = {
          rawUserChars: roundText.length,
          ...(selectedAmbientMemoryG ? { ambientMemoryFrame: selectedAmbientMemoryG } : {}),
          dynamicMemoryChars: groupDynAssembly.sourceChars.memory,
          otherTailChars: Math.max(0, dynBlock.length - groupDynAssembly.sourceChars.memory),
          worldbookChars: groupDynAssembly.sourceChars.worldbook,
          personaChars: groupDynAssembly.sourceChars.persona,
          continuityChars: groupDynAssembly.sourceChars.continuity,
          stateChars: groupDynAssembly.sourceChars.state,
          rulesChars: groupDynAssembly.sourceChars.rules + stickerG.length,
          deferredChars: groupDynAssembly.deferredChars + groupDynAssembly.hardDroppedChars,
          frontLightSavedChars: groupDynAssembly.frontLightSavedChars,
          chatSurface: groupGameAssistantMode ? 'group-game-assistant' : 'group-chat',
          quotaMode: normalizeConversationQuotaMode(m.quotaMode),
          ...(groupRecallHit ? { recallHint: 1 } : {}),
          ...(groupLinkSightBlock ? { linkSight: 1 } : {}),
        };
        // 群聊入站正则(placement=1)：只用当前成员自己的正则。
        const rIn = getRoleRegex(m.regexIds || [], useAppStore.getState().regexScripts);
        // 一〇二六批：群聊入站替换串宏按“被提示的成员”上下文展开（同 memberMacros 口径）。
        if (rIn.length && lastc && lastc.role === 'user') lastc.content = applyRegex(rIn, lastc.content, 1, 0, undefined, memberMacros);
        protectedGroupUserChars = currentUserPromptTextLength(convo);
        pendingGroupDynBlock = dynBlock;
      } catch { /* 不阻塞 */ }

      // 动态尾装配期间稳定层已在并行准备；到真正发送前再合拢，保持原 system 字节与顺序不变。
      const base = await basePromise;
      // 群聊、私聊和游戏助手都复用角色同一个 Provider 原窗口；这里必须和私聊
      // 使用完全相同的稳定联网能力层，不能因哪个入口先建立窗口而丢能力或改 systemHash。
      systemPrompt = withSearchCapability(base);
      if (effectiveMember.gameAssistant?.enabled) {
        const prepared = await prepareGameAssistantTurn(
          effectiveMember,
          systemPrompt,
          convo as any,
          tavernState.worldbooks,
          tavernState.userProfile?.name?.trim() || '用户',
        );
        systemPrompt = prepared.systemPrompt;
        convo.splice(0, convo.length, ...prepared.messages as any[]);
        const gameActivityChars = Math.max(0, Number(prepared.activityChars) || 0);
        if (groupDynamicComposition) groupDynamicComposition = extendCompositionSection(groupDynamicComposition, groupDynamicComposition.totalChars + gameActivityChars, 'activity', 'game-assistant');
        groupUsageParts.otherTailChars = Math.max(0, Number(groupUsageParts.otherTailChars) || 0) + gameActivityChars;
        groupUsageParts.rulesChars = Math.max(0, Number(groupUsageParts.rulesChars) || 0) + gameActivityChars;
        protectedGroupUserChars = Math.max(0, currentUserPromptTextLength(convo) - gameActivityChars);
      }
      const groupContextChars = prependCurrentActivityContext(convo, `【当前活动·群聊】\n${groupCtx}\n【/当前活动·群聊】`);
      if (groupDynamicComposition) groupDynamicComposition = extendCompositionSection(groupDynamicComposition, groupDynamicComposition.totalChars + groupContextChars, 'activity', 'group-context');
      groupUsageParts.otherTailChars = Math.max(0, Number(groupUsageParts.otherTailChars) || 0) + groupContextChars;
      groupUsageParts.stateChars = Math.max(0, Number(groupUsageParts.stateChars) || 0) + groupContextChars;
      if (pendingGroupDynBlock) prependCurrentActivityContext(convo, pendingGroupDynBlock);

      // 一四五批·身份锚（治"聊着聊着不知道自己是ABCD哪个/以为在演戏"）：长群聊里系统提示离得远，
      // 「名字：内容」的转写又长得像剧本，模型会渐渐漂。每轮在最后一条 user 末尾补一句事实——
      // 尾部追加不破坏前缀缓存；只陈述"你是谁、别人的话是真实的"，零表达指令(软策略红线)。
      if (!cloudPrepare) {
        const lastc = convo[convo.length - 1];
        if (lastc && lastc.role === 'user' && typeof lastc.content === 'string') {
          const identityChars = prependCurrentActivityContext(convo, `（这轮开口的是你自己——${m.name}。上面带名字标注的每句话，都是群里其他人真实说出来的。）`);
          if (groupDynamicComposition) groupDynamicComposition = extendCompositionSection(groupDynamicComposition, groupDynamicComposition.totalChars + identityChars, 'activity', 'group-identity');
          groupUsageParts.otherTailChars = Math.max(0, Number(groupUsageParts.otherTailChars) || 0) + identityChars;
          groupUsageParts.stateChars = Math.max(0, Number(groupUsageParts.stateChars) || 0) + identityChars;
          cloudDynamicPrefixChars += identityChars;
        }
      }

      // 本轮带图：把最后一条 user 转成多模态(图+文)，让每个成员都能看到我发的图片。放字符串处理之后，不影响正则/动态块。
      if (roundImages && roundImages.length) {
        const lastc = convo[convo.length - 1];
        if (lastc && lastc.role === 'user' && typeof lastc.content === 'string') {
          const mConn = { baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: m.model || conn.model };
          const attachGroupImages = () => {
            lastc.content = [
              ...roundImages.map((url) => ({ type: 'image_url', image_url: { url } })),
              { type: 'text', text: `（图片交接事实：本轮已附带原图；只有实际成功读取到的画面才是可用内容，未读取到时没有图片事实可描述。）\n\n${lastc.content}` },
            ];
          };
          // 五六二/五三四〇：Claude 官方直交原图给角色自己的 fork；GPT/能看图的 API 也走该角色自己的通道。
          // 看不了图也不许系统AI代看再转述。
          if (isClaudeOfficialBridgeConn(mConn)) {
            attachGroupImages();
          } else {
            const cap = firstStickersG.images.length ? knownVisionCapability(mConn.model) : useAppStore.getState().smartAssist ? await visionCapability(mConn) : 'unknown';
            if (cap === 'no') {
              lastc.content = `（图片交接事实：${VISION_HINT_NO_SYSAI}）\n\n${lastc.content}`;
            } else {
              attachGroupImages();
            }
          }
        }
      }

      const groupPromptCharsBeforeInnerVoice = currentUserPromptTextLength(convo);
      appendInnerVoiceTurnReminder(
        convo,
        !!m.innerVoiceEnabled && !isGameAssistantRole(effectiveMember),
      );

      // 以正则/EJS/special 全部完成后的真实模型侧 user 尾为准。图片在 bridge 会补一条
      // 合成事实，把那条也纳入不可裁的后缀；其余机器活动精确作为可增量前缀。
      const finalGroupPromptChars = currentUserPromptTextLength(convo);
      const protectedGroupSuffixChars = Math.min(
        finalGroupPromptChars,
        Math.max(0, protectedGroupUserChars)
          + Math.max(0, finalGroupPromptChars - groupPromptCharsBeforeInnerVoice)
          + currentUserPromptImageSuffixLength(convo),
      );
      groupUsageParts.rawUserChars = protectedGroupSuffixChars;
      cloudDynamicPrefixChars = Math.max(0, finalGroupPromptChars - protectedGroupSuffixChars);

      // 按量 API 群聊只复用稳定前缀：不删历史、不减回复、不改固定发言队列。
      // 按次固定价（含旧连接缺省）硬跳过探测与 cache_control，避免“省 token”反而带来兼容/质量风险。
      const groupTokenCache = conn.apiBillingMode === 'token'
        && !isStatefulSubscriptionBridgeConn(conn)
        && !isDeepSeekConnection({ baseUrl: conn.baseUrl, model: m.model || conn.model });
      if (groupTokenCache) ensureCacheProbe(conn);
      const useGroupAnthropicCache = groupTokenCache && cacheBreakpointSupported(conn) === true;
      if (useGroupAnthropicCache && convo.length >= 2) {
        const anchor = convo[convo.length - 2];
        if (anchor) {
          const txt = typeof anchor.content === 'string' ? anchor.content : null;
          if (txt !== null) anchor.content = [{ type: 'text', text: txt, cache_control: { type: 'ephemeral' } }];
          else if (Array.isArray(anchor.content) && anchor.content.length) anchor.content[anchor.content.length - 1] = { ...anchor.content[anchor.content.length - 1], cache_control: { type: 'ephemeral' } };
        }
      }
      groupUsageParts.composition = finishPromptComposition(groupUsageParts.rawUserChars, finalGroupPromptChars, groupDynamicComposition, measureCachedSystem(rolePromptCache.get(m.id), systemPrompt));
      const groupSystemForSend: any = useGroupAnthropicCache
        ? [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }]
        : systemPrompt;

      const groupTurnPayload = {
          connection: { id: `room:${roomId}:${m.id}`, name: m.name, baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: m.model || conn.model, ...(conn.apiBillingMode ? { apiBillingMode: conn.apiBillingMode } : {}), ...chatSendSampling(effectiveMember, conn, m.model || conn.model) },
        systemPrompt: groupSystemForSend,
        messages: convo,
        ...(firstStickersG.images.length ? { stickerFirstImageCount: firstStickersG.images.length } : {}),
        aiId: m.id,
        roomId,
        clientRequestId: turnRequestId,
        ...(explicitGardenStopText(text) ? { gardenStopIntent: gardenStopIntentFor(userMsg, m.id), rawUserText: text } : {}),
        conversationKey,
        purpose: 'chat',
        expectedVision: !!(roundImages?.length) && isClaudeOfficialBridgeConn({ baseUrl: conn.baseUrl, model: m.model || conn.model }),
        roundPolicy: 'multi', // 聊天室本身是显式多角色/多轮活动，不套私聊一轮锁
        rotateAfter: isClaudeOfficialBridgeConn(conn) ? rotateAfterFor(effectiveMember) : 0,
        rotateTokens: rotateTokensFor(effectiveMember),
        sessionCompactTokens: sessionCompactTokensFor(effectiveMember),
        sessionCompactRetryHours: sessionCompactRetryHoursFor(effectiveMember),
        sessionCompactHandoffChars: useAppStore.getState().handoffSummaryChars,
        cacheLease1h: useAppStore.getState().cacheHeartbeat ? 1 : 0,
        cacheHeartbeatMins: useAppStore.getState().cacheHeartbeatMins,
        cacheHeartbeatMaxHours: useAppStore.getState().cacheHeartbeatMaxHours,
        cacheHeartbeatSettingsRevision: useAppStore.getState().cacheHeartbeatSettingsRevision,
        rotationEnabled: rotationEnabledFor(effectiveMember),
        coldMins: coldRotateFor(effectiveMember).mins,
        showThinking: useAppStore.getState().showClaudeThinking || undefined,
        coldTokens: coldRotateFor(effectiveMember).toks,
        rotationSettingsRevision: rotationSettingsRevisionFor(effectiveMember),
        usageParts: groupUsageParts,
        cloudDynamicPrefixChars,
      };

      if (cloudPrepare) {
        const statefulBridge = isStatefulSubscriptionBridgeConn(conn);
        const payload = statefulBridge ? {
          ...groupTurnPayload,
          rebuildCheckpoint: true,
        } : groupTurnPayload;
        cloudPreparedByRole.set(m.id, {
          role: m,
          payload,
          releaseNew: firstStickersG.release,
          commit: () => clearRetrievalUndos(m.id, turnRequestId),
          rollback: () => {
            tailLedgerRestore(memberDedupKey, memberTailCp);
            restoreLandedRows(m.id, takenLandedRowsG);
            restoreCrossFeatureFact(m.id, takenCrossFactRowG);
            runRetrievalUndos(m.id, turnRequestId);
          },
        });
        return true;
      }

      // 把"等这个成员回完"变成可 await——【每个成员一个 resolver，key=成员槽】。并行时各等各的、互不误结。
      // 超时看"活不活":只要它的流还在动(updatedAt 刷新)就一直等；静止超过 90 秒才判这回合凉了、放行。
      let abortTurnWait = () => {};
      const turn = new Promise<boolean>((resolve) => {
        let settled = false;
        let iv: ReturnType<typeof setInterval> | undefined;
        const finish = (completed: boolean) => {
          if (settled) return;
          settled = true;
          if (iv) clearInterval(iv);
          resolve(completed);
        };
        const done = (completed = true) => finish(completed);
        abortTurnWait = () => {
          if (groupTurnResolvers.get(memberKey) === done) groupTurnResolvers.delete(memberKey);
          finish(false);
        };
        groupTurnResolvers.set(memberKey, done);
        const started = Date.now();
        iv = setInterval(() => {
          if (groupTurnResolvers.get(memberKey) !== done) { clearInterval(iv); return; } // 已被正常结掉
          const slot = get().streams[memberKey];
          const beat = Math.max(slot?.updatedAt || 0, started);
          // 二五一批：一个字还没流出来的空槽放宽到150秒再放行(对齐单聊看门狗一六三批经验：
          // 桥接排队+Claude长思考首字>90秒并不罕见，思考流没开时这段完全静默)；已在流的仍90秒静止判凉。
          const limit = slot && !((slot.content || '') + (slot.thinking || '')).trim() ? 150000 : 90000;
          if (Date.now() - beat > limit) { groupTurnResolvers.delete(memberKey); finish(false); }
        }, 5000);
      });

      const handedOff = await sendGroupTurnWithRotationCheckpoint(m, { baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: m.model || conn.model }, roomId, groupTurnPayload);
      set((s) => {
        const cur = s.streams[memberKey];
        if (!cur || cur.requestId !== turnRequestId) return {};
        return { streams: { ...s.streams, [memberKey]: { ...cur, statusText: handedOff ? '已送达，正在生成…' : '连接刚断开，正在重新连接…' } } };
      });
      if (!handedOff) {
        void firstStickersG.release().catch(() => {});
        // 八五一批：该成员这轮载荷从未离开本机。回滚销账/记账，等固定队列的持久发件箱
        // 从同一格自动续跑；重新装配时落地消息/跨板块事实/记忆世界书照常注入，不因幽灵账变薄。
        tailLedgerRestore(memberDedupKey, memberTailCp);
        restoreLandedRows(m.id, takenLandedRowsG);
        restoreCrossFeatureFact(m.id, takenCrossFactRowG);
        runRetrievalUndos(m.id, turnRequestId); // 该成员本请求消费放回
        // 没交接出去就不能干等150秒，更不能把固定队列游标越过这一格。立即撤掉空槽，
        // 外层把整条固定计划留在持久发件箱；WebSocket 真连上后仍用同一 requestId 从本格续跑。
        abortTurnWait();
        deltaBuf.delete(memberKey);
        clearPending(memberKey);
        set((s) => {
          if (s.streams[memberKey]?.requestId !== turnRequestId) return {};
          const streams = { ...s.streams };
          delete streams[memberKey];
          return { streams, isConnected: false };
        });
        wsClient.ensureConnected();
        return false;
      } else {
        clearRetrievalUndos(m.id, turnRequestId); // 该成员本请求交接成功清袋
      }

      const completed = await turn;
      if (!completed) {
        set((s) => {
          const cur = s.streams[memberKey];
          return cur ? { streams: { ...s.streams, [memberKey]: { ...cur, recovering: true, statusText: '连接较慢，正在继续找回这条回复…' } } } : {};
        });
        return false;
      }

      // 五五七〇批：群聊 round0 并行时别的成员可能还占着 Claude 槽，立刻蒸同样 503。
      // 改闲时踢：最后结束的成员覆盖定时器，跑道空了再走 distillCatchUp（含该房间 bridgeDistill）。
      scheduleIdleDistillCatchUp();
      return true;
    };

    // 固定群聊先把本段每个角色已经装好的完整载荷一次性交给服务器。服务器从此拥有逐格计划，
    // 浏览器/电脑关闭后仍按原requestId继续；POST失败才无缝退回下面的旧本地执行器。
    if (replyMode === 'fixed' && fixedSegment.speakerIds.length) {
      const cloudPlanId = `cloud:${roomId}:${userMsg.id}`.slice(0, 120);
      const removePlanOutbox = () => {
        let changed = false;
        for (let i = outbox.length - 1; i >= 0; i -= 1) {
          const item = outbox[i];
          if (item.kind === 'room' && item.roomId === roomId && item.msg.id === userMsg.id) {
            outbox.splice(i, 1); outboxInFlight.delete(item); changed = true;
          }
        }
        if (changed) persistOutbox();
      };
      try {
        // ACK丢失/页面重开时先认服务器原计划；绝不能重新消费一次性记忆材料再覆盖同一计划。
        const existing = await fetch(`/api/chat/group-plan/${encodeURIComponent(cloudPlanId)}?t=${Date.now()}`, {
          cache: 'no-store', signal: AbortSignal.timeout(5000),
        });
        if (existing.ok) {
          const data = await existing.json();
          if (data?.plan) {
            applyCloudGroupPlanView(data.plan);
            if (data.plan.status === 'paused' && data.plan.checkpoint) void resumeCloudGroupCheckpoint(data.plan);
            removePlanOutbox();
            return;
          }
        }
      } catch { /* 没有旧计划就正常装配；旧后端没有端点也走本地兜底 */ }

      const firstOccurrence = new Map<string, { role: Role; step: number; sequenceIndex: number }>();
      const missing = new Set<string>();
      for (let step = 0; step < fixedSegment.speakerIds.length; step += 1) {
        const id = fixedSegment.speakerIds[step];
        const role = roles.find((item) => item.id === id);
        if (!role || !eligible(role)) {
          if (role && !missing.has(role.id)) {
            missing.add(role.id);
            pushNote(role, `（${role.name} 还没配好通道，暂不参与群聊；到「角色」里给它选「订阅+模型」或绑一条 API 连接即可加入）`);
          }
          continue;
        }
        if (!firstOccurrence.has(id)) firstOccurrence.set(id, { role, step, sequenceIndex: fixedSegment.speakerIndexes[step] });
      }

      let cloudAccepted = false;
      let cloudBlockedByPrior = false;
      let cloudPostAttempted = false;
      try {
        const alreadyAnsweredThisMessage = get().messages.some((message) => message.roomId === roomId
          && message.role === 'assistant' && !message.isSystem && message.timestamp >= userMsg.timestamp);
        await Promise.all([...firstOccurrence.values()].map(({ role, step, sequenceIndex }) => runMemberTurn(
          role,
          step === 0 && !alreadyAnsweredThisMessage,
          true,
          true,
          sequenceIndex,
          true,
        )));
        if (cloudPreparedByRole.size !== firstOccurrence.size) throw new Error('cloud group preparation incomplete');

        const seenRole = new Set<string>();
        const turns = fixedSegment.speakerIds.flatMap((id, step) => {
          const seed = cloudPreparedByRole.get(id);
          if (!seed) return [];
          const sequenceIndex = fixedSegment.speakerIndexes[step];
          const requestId = `${userMsg.id}:fixed-${sequenceIndex}:${id}`.slice(0, 120);
          const payload = structuredClone(seed.payload);
          payload.clientRequestId = requestId;
          // 图片只需每个角色第一次看见；同角色后续格在同一官方thread里已经看过，重复上传既慢又烧额度。
          if (seenRole.has(id)) {
            delete payload.stickerFirstImageCount;
            payload.expectedVision = false;
            payload.messages = (payload.messages || []).map((message: any) => {
              const textPart = Array.isArray(message?.content) ? [...message.content].reverse().find((part: any) => part?.type === 'text') : null;
              const content = Array.isArray(message?.content) ? String(textPart?.text || '（群聊继续）') : message.content;
              return { ...message, content: typeof content === 'string' ? content.replace(/【本次首次发送的表情】[\s\S]*?【首次表情结束】/g, '') : content };
            });
          }
          seenRole.add(id);
          return [{ sequenceIndex, aiId: id, roleName: seed.role.name, requestId, payload }];
        });
        if (!turns.length) {
          for (const seed of cloudPreparedByRole.values()) seed.rollback();
          useAppStore.getState().updateRoom(roomId, { replyCursor: fixedSegment.nextCursor });
          removePlanOutbox();
          return;
        }
        cloudPostAttempted = true;
        const response = await fetch('/api/chat/group-plan', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: cloudPlanId, roomId, roomName: room.name, userMessageId: userMsg.id,
            nextCursor: fixedSegment.nextCursor, turns,
          }),
          signal: AbortSignal.timeout(20000),
        });
        const data = await response.json().catch(() => null);
        if (response.status === 409 && data?.plan) {
          for (const seed of cloudPreparedByRole.values()) seed.rollback();
          cloudPreparedByRole.clear();
          applyCloudGroupPlanView(data.plan);
          if (data.plan.status === 'paused' && data.plan.checkpoint) void resumeCloudGroupCheckpoint(data.plan);
          cloudBlockedByPrior = true;
          if (opts?.presetMsg) throw new Error('cloud group room is still owned by the prior plan');
          return;
        }
        if (!response.ok || !data?.plan) throw new Error(data?.error || `cloud group ${response.status}`);
        cloudAccepted = true;
        if (data.created === false) for (const seed of cloudPreparedByRole.values()) seed.rollback();
        else for (const seed of cloudPreparedByRole.values()) seed.commit();
        applyCloudGroupPlanView(data.plan);
        if (data.plan.status === 'paused' && data.plan.checkpoint) void resumeCloudGroupCheckpoint(data.plan);
        removePlanOutbox();
        return;
      } catch {
        const preparedSeeds = [...cloudPreparedByRole.values()];
        if (!cloudAccepted) for (const seed of cloudPreparedByRole.values()) seed.rollback();
        cloudPreparedByRole.clear();
        if (stickerMemberPreparationFailed) {
          // 准备阶段明确失败且计划尚未 POST：释放本轮真正新认领的表情，
          // 避免另一成员成功认领后把原图锁成 5 分钟不确定交接。
          if (!cloudPostAttempted) {
            await Promise.all(preparedSeeds.map((seed) => seed.releaseNew().catch(() => {})));
          }
          if (opts?.presetMsg) throw new Error('群成员表情尚未准备好，原发送计划保留');
          return;
        }
        if (cloudBlockedByPrior) {
          // outbox重放必须reject，flushOutbox才会保留原件；直发原件已经在上面的持久箱里。
          if (opts?.presetMsg) throw new Error('cloud group room is still owned by the prior plan');
          return;
        }
        // 服务器尚未升级/暂时不可达时继续使用已验证的本地固定队列，用户消息与顺序都不丢。
      }
    }

    if (replyMode === 'fixed') {
      // 固定队列是精确计划：不洗牌、不跳过重复角色；“我”是暂停点，由下一条用户群消息消费。
      // 不能一开跑就把游标提前写到下一个“我”：中途断线/杀页会让尚未说话的角色被误记为已完成。
      // 现在逐格提交——本格真正结算后才推进；固定计划本身也留在持久发件箱，重开页面从未完成格续跑。
      const missingNoted = new Set<string>();
      const seenSpeakers = new Set<string>();
      let completedTurns = 0;
      let needsRetry = false;
      const commitPendingUserBoundary = () => {
        let changed = false;
        for (const item of outbox) {
          if (item.kind !== 'room' || item.roomId !== roomId || item.msg.id !== userMsg.id || !item.fixedPendingUser) continue;
          delete item.fixedPendingUser;
          changed = true;
        }
        if (changed) persistOutbox();
      };
      for (let step = 0; step < fixedSegment.speakerIds.length; step += 1) {
        // 欠的角色都已逐格结算；从这里开始，本条用户消息已经消费了中间的“我”。先提交发件箱阶段，
        // 再把游标写到后半段角色，任何刷新落点都能判断该不该继续跨越，且不重复调用已完成格。
        if (fixedSegment.pendingBeforeUserCount === step) commitPendingUserBoundary();
        const id = fixedSegment.speakerIds[step];
        const sequenceIndex = fixedSegment.speakerIndexes[step];
        // 当前格先落盘。只有这格成功（或明确缺少配置并已给出可见说明）才会向下一格推进。
        useAppStore.getState().updateRoom(roomId, { replyCursor: sequenceIndex });
        const m = roles.find((role) => role.id === id);
        const advanceCursor = () => useAppStore.getState().updateRoom(roomId, {
          replyCursor: sequenceIndex + 1 < fixedReplyIds.length ? sequenceIndex + 1 : 0,
        });
        if (!m) { advanceCursor(); continue; }
        if (!eligible(m)) {
          if (!missingNoted.has(m.id)) {
            missingNoted.add(m.id);
            pushNote(m, `（${m.name} 还没配好通道，暂不参与群聊；到「角色」里给它选「订阅+模型」或绑一条 API 连接即可加入）`);
          }
          advanceCursor();
          continue;
        }
        const firstForMember = !seenSpeakers.has(m.id);
        const alreadyAnsweredThisMessage = get().messages.some((message) => message.roomId === roomId
          && message.role === 'assistant' && !message.isSystem && message.timestamp >= userMsg.timestamp);
        const completed = await runMemberTurn(m, completedTurns === 0 && !alreadyAnsweredThisMessage, firstForMember, true, sequenceIndex);
        if (!completed) { needsRetry = true; break; }
        seenSpeakers.add(m.id);
        completedTurns += 1;
        advanceCursor();
      }
      if (needsRetry) {
        // 直发已由 directFixedPlanItem 留箱；出箱重放则抛回 flushOutbox，让原件继续留箱。
        persistOutbox();
        wsClient.ensureConnected();
        if (opts?.presetMsg) throw new Error('fixed group turn is waiting for reconnection');
        return;
      }
      if (fixedSegment.pendingBeforeUserCount === fixedSegment.speakerIds.length) commitPendingUserBoundary();
      useAppStore.getState().updateRoom(roomId, { replyCursor: fixedSegment.nextCursor });
      if (directFixedPlanItem) {
        const at = outbox.indexOf(directFixedPlanItem);
        if (at >= 0) outbox.splice(at, 1);
        persistOutbox();
      }
    } else {
      // 群聊轮数：1=各答各的一次(round0)；2-3=在 round0 之后再串行接聊几轮。
      // 新房间把值存到自己身上；旧房间缺字段才沿用全局默认，平滑升级不改旧设置。
      const rounds = Math.min(3, Math.max(1, Number(room.replyRounds ?? useAppStore.getState().groupRounds) || 1));

      // ── round 0：所有可参与成员【并行】各答各的 ──
      const round0Participants = membersShuffled.filter(eligible);
      for (const m of membersShuffled) {
        if (!eligible(m)) pushNote(m, `（${m.name} 还没配好通道，暂不参与群聊；到「角色」里给它选「订阅+模型」或绑一条 API 连接即可加入）`);
      }
      // 并发发起、并发流式、各落各的消息(每人一个 WS 连接 + 一个成员槽)。有界：最多房间成员数个。
      await Promise.all(round0Participants.map((m) => runMemberTurn(m, true)));

      // ── round ≥ 1：串行接话 ──
      let lastSpeaker: string | null = round0Participants.length === 1 ? round0Participants[0].id : null;
      for (let round = 1; round < rounds; round++) {
        // 熟悉度叠加(候选⑤)：和上一位发言者更熟的成员倾向先接话(封顶+随机抖动，只是倾向不是规则)。
        const famBoost = (id: string) => (lastSpeaker ? Math.min(1, famOf(id, lastSpeaker) * 0.15) : 0);
        const order = [...round0Participants].sort((a, b) =>
          (famBoost(b.id) + Math.random() * 0.8) - (famBoost(a.id) + Math.random() * 0.8)
        );
        for (const m of order) {
          if (m.id === lastSpeaker) continue; // 随机编排下别紧接着自己又说一遍
          await runMemberTurn(m, false);
          lastSpeaker = m.id;
        }
      }
    }

    // 全部回完 → 收尾兜底(正常结算时每个成员槽已在 result 里各自清掉)。
    // 二五一批·治"第二轮计划被撤回"：以前这里不分青红皂白删光本房间所有槽——90秒轮次超时被放行但
    // result还没到的槽，里面是用户已经看到的半截/整条回复，一删当场消失(还恰好抢在95秒看门狗落地之前)。
    // 现在：还"活着"的槽(15秒内有动静=多半还在流)整个留下，让它的result自然结算/看门狗兜底；
    // 凉了的槽先把内容落成正式消息再清(判重防重复)。
    flushStreamDeltas();
    for (const [k, sl] of Object.entries(get().streams)) {
      if (sl?.roomId !== roomId) continue;
      if (Date.now() - (sl.updatedAt || 0) < 15000) continue; // 还在流：不删不清pending，等它自己结算
      await landSlotThenDrop(k); // 有内容→先确保存原件再落地；失败保留原槽和pending
    }
    // 八三二批：锁必须在finally里放——回合循环中任何一处抛异常若把锁留在集合里，
    // 这个房间从此永远只排队不发送(直到刷新页面)。放锁后立刻冲一次箱，排队件无缝接力。
    } finally {
      roomSendsInFlight.delete(roomId);
      if (hasQueuedOutbox(undefined, roomId)) setTimeout(flushOutbox, 50);
    }
  },

  sendSilent: (text: string, roomId?: string, forAiId?: string, chatSurface?: ChatSurface) => {
    // 「空内容点发送 = 静默续写」是最早的设计，必须对所有通道生效。
    // 老写法只发老name CLI 的 WS 通道——Claude官方桥接/API 角色点空发送等于石沉大海(2026-07-09 补齐)。
    // 多角色通道走正常发送全链路(记忆/正则/缓存/通道解析都在)，随后把这条"继续"气泡即刻隐藏，保住"静默"的老体验。
    // forAiId(一七七批)：断线排队的"继续"重连后必须发回当时的角色——以前丢掉aiId重读当前角色，
    // 断线期间切了人就发错对象，还会把那个角色恰好也叫"继续"的消息误隐藏。
    const { currentAiId } = useAppStore.getState();
    const targetAiId = forAiId || currentAiId;
    const manualWindowTask = getManualWindowTaskSnapshot();
    if (!roomId && manualWindowTask.phase === 'running' && manualWindowTask.roleId === targetAiId) {
      // 直接静默续写也先入持久箱；flushOutbox 在任务运行时不会取它，因此不会递归或双发。
      get().queueSilent(text, undefined, targetAiId, chatSurface);
      return;
    }
    const pendingKey = streamKey(targetAiId, roomId || null);
    // 第三二一批：旧回复仍在服务器生成/等待HTTP认领时，空发送不能再另开第二轮。
    // 这时只立即催一次“认领已有结果”；没有pending/活流时仍照旧执行空发送续写，原功能不删。
    const liveSlot = get().streams[pendingKey];
    restorePendingFromRecoveryEvidence(pendingKey);
    if (readPendingAll()[pendingKey] || (liveSlot && Date.now() - (liveSlot.updatedAt || 0) < 3 * 60_000)) {
      restartPendingRecovery();
      return;
    }
    // 升级前无ID的小注可能已超出安全推断窗。仍未有真实回答时只核对，不能借空发送
    // 悄悄制造新user ID，要求原物理窗口再回答一次。主动输入新文字不受此闸影响。
    const timeline = get().messages.filter((m) => (m.aiId || 'companion') === targetAiId
      && (m.roomId ?? null) === (roomId || null));
    const lastUser = [...timeline].reverse().find(m => m.role === 'user');
    if (!roomId && lastUser && isFirstHandoffReadOnly(lastUser.id)) {
      restartPendingRecovery();
      return;
    }
    const lastUserAt = lastUser?.timestamp || 0;
    const unresolvedNotice = [...timeline].reverse().find((m) => m.id.startsWith('stuck-note-') && m.timestamp >= lastUserAt);
    if (unresolvedNotice && !timeline.some((m) => m.role === 'assistant' && !isChatStateNotice(m)
      && !m.truncated && m.timestamp >= lastUserAt)) {
      void requestReplyInbox({ allowWithoutPending: true, foreground: true }).catch(() => {});
      pushReplyRecoveryNotice(targetAiId, '⚠️ 正在核对上一条原回复，尚未确认结果；没有重复发送。', roomId || null);
      return;
    }
    if (roomId) {
      const groupSurface = chatSurface === 'group-game-assistant' || chatSurface === 'group-chat' ? chatSurface : undefined;
      void get().sendGroupMessage(roomId, text, undefined, { chatSurface: groupSurface });
    } else {
      const privateSurface = chatSurface === 'private-game-assistant' || chatSurface === 'private-chat' ? chatSurface : undefined;
      void get().sendMessage(text, undefined, { forAiId: targetAiId, chatSurface: privateSurface });
    }
    // sendMessage/sendGroupMessage 在首个 await 前就同步把用户消息落进 store，这里能立刻拿到并隐藏。
    // 二五三批(探子低#7)：加5秒时间窗——sendMessage走了directWorld/无通道错误分支没落user气泡时，
    // 老写法会按内容匹配到某条更早的历史消息(断线重放的"继续"是固定文案)误隐藏它。
    const mine = get().messages.filter((m) => m.role === 'user'
      && (roomId ? m.roomId === roomId : (!m.roomId && (m.aiId || 'companion') === targetAiId)));
    const last = mine[mine.length - 1];
    if (last && last.content === text && Date.now() - last.timestamp < 5000) useAppStore.getState().toggleHideMsg(last.id);
  },

  // ⑩联网降级·二趟生成：角色写了 [联网搜索:query] → 这里去查，把结果作为"环境事实"再发起一次续写，
  // 仍由角色自己据此回复(绝不换成系统AI说话)。只单聊、只 API/桥接通道；老nameCLI/无通道则安全跳过。
  // 一〇一六批·角色主动查记忆二趟：零联网版的搜索续写。不需要持久任务（查询很快、失败就让ta如实说），
  // 但沿用同一 conversationKey/forgetRevision 核对：原窗口已换或已遗忘，就不再把旧材料递回去。
  runMemoryLookupContinuation: async (aiId: string, directive: MemoryLookupDirective, draft: string, sourceRequestId = '') => {
    const depth = memoryLookupDepth(sourceRequestId) + 1;
    if (depth > MEMORY_LOOKUP_MAX_DEPTH) return;
    const root = memoryLookupRoot(sourceRequestId) || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const budgetKey = `${aiId}|${root}`;
    const used = memoryLookupBudget.get(budgetKey) || 0;
    if (used >= MEMORY_LOOKUP_MAX_DEPTH) return;
    memoryLookupBudget.set(budgetKey, used + 1);
    if (memoryLookupBudget.size > 300) memoryLookupBudget.clear();
    const conversationKey = conversationKeyFor(aiId, null);
    const forgetRevision = contextForgetRevision(`solo:${aiId}`);
    const sourceStillCurrent = () => conversationKey === conversationKeyFor(aiId, null) && forgetRevision === contextForgetRevision(`solo:${aiId}`);
    const result = await runMemoryLookup(aiId, directive, { timeoutMs: 8000 });
    if (!sourceStillCurrent()) return;
    const envText = formatMemoryLookupEnvText(directive, result, draft, depth);
    await get().runHiddenContinuation(aiId, envText, { requestId: `${MEMORY_LOOKUP_REQUEST_PREFIX}${depth}:${root}` });
  },

  runSearchContinuation: async (aiId: string, query: string, sourceRequestId = '') => {
    if (sourceRequestId.startsWith('search-followup:')) return;
    if (sourceRequestId.startsWith('memory-lookup:')) return; // 一〇一六批：查记忆续写轮不再联网（字面量：浏览器测试会单独装载本函数）
    const fallbackId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const jobId = searchToken(sourceRequestId || fallbackId, 120);
    if (!jobId || searchJobsInFlight.has(jobId)) return;
    const activityId = `web-search:${searchToken(aiId, 48)}:${jobId}`.slice(0, 180);
    try { await loadDurableSearchJobs(); } catch {
      useActivityStore.getState().beginLocal({ id: activityId, aiId, kind: 'web-search', title: '联网搜索' });
      useActivityStore.getState().finishLocal(activityId, 'failed', '任务存储暂不可用，未重复搜索或调用角色，请稍后重试。', '任务保存暂未完成');
      return;
    }
    if (searchJobsInFlight.has(jobId)) return;
    const priorJob = readSearchJobs().find((row) => row.id === jobId);
    if (priorJob?.settled) return;
    if (priorJob && (priorJob.aiId !== aiId || priorJob.activityId !== activityId || priorJob.query !== query.slice(0, 300))) return;
    if (priorJob?.followupRequestId) {
      if (!restoreSearchFollowupActivity(priorJob)) return;
      await reconcileSearchFollowup(priorJob); return;
    }
    if (priorJob && priorJob.executionOwner !== SEARCH_EXECUTION_OWNER) {
      // 1017 B15: a live owner claims the follow-up within seconds (search ≤10 s), so an unclaimed job this old was
      // orphaned by a reload/kill. Close it as interrupted instead of a waiting card that reappears forever; still no re-search.
      if (Date.now() - (Number(priorJob.createdAt) || 0) > SEARCH_ORPHAN_AFTER_MS) {
        useActivityStore.getState().beginLocal({ id: activityId, aiId, kind: 'web-search', title: '联网搜索' });
        useActivityStore.getState().finishLocal(activityId, 'interrupted',
          '页面刷新打断了这次联网搜索；未自动重搜或调用角色，需要的话再问一次即可。', '搜索已中断');
        void dropSearchJob(jobId);
        return;
      }
      useActivityStore.getState().beginLocal({ id: activityId, aiId, kind: 'web-search', title: '联网搜索', state: 'waiting',
        stage: '搜索续答尚未确认', detail: '保留原任务；未自动重新搜索或调用角色。需要重新搜索时，请明确发起新请求。' });
      return;
    }
    const existing = useActivityStore.getState().activities[activityId];
    if (existing && ['completed', 'failed', 'interrupted'].includes(existing.state)) { dropSearchJob(jobId); return; }
    const job: DurableSearchJob = {
      id: jobId, aiId, query: query.slice(0, 300), activityId,
      createdAt: priorJob?.createdAt || Date.now(), ...(priorJob?.envText ? { envText: priorJob.envText } : {}),
      conversationKey: priorJob?.conversationKey ?? conversationKeyFor(aiId, null),
      forgetRevision: priorJob?.forgetRevision ?? contextForgetRevision(`solo:${aiId}`),
      executionOwner: SEARCH_EXECUTION_OWNER,
    };
    const sourceStillCurrent = () => job.conversationKey === conversationKeyFor(aiId, null)
      && job.forgetRevision === contextForgetRevision(`solo:${aiId}`);
    searchJobsInFlight.add(jobId);
    searchDurableJobs.set(jobId, job); // Allows a stop during the first storage commit to fence that exact job.
    useActivityStore.getState().beginLocal({
      id: activityId, aiId, kind: 'web-search', title: '联网搜索',
      stage: '正在准备搜索', detail: query.slice(0, 100),
      ...(sourceRequestId ? { anchorMessageId: sourceRequestId } : {}),
    });
    try {
      if (!sourceStillCurrent() || (priorJob?.envText && (!priorJob.conversationKey || priorJob.forgetRevision === undefined))) {
        dropSearchJob(jobId);
        useActivityStore.getState().finishLocal(activityId, 'interrupted', '原搜索所属窗口或原文已变化，未重新发送旧结果。', '原搜索已停止');
        return;
      }
      if (!await putSearchJob(job)) {
        useActivityStore.getState().finishLocal(activityId, 'failed', '搜索任务暂未保存，未重复联网或调用角色；请稍后重试。', '任务保存暂未完成');
        return;
      }
      if (searchDurableJobs.get(jobId) === null || !sourceStillCurrent() || useActivityStore.getState().activities[activityId]?.state === 'interrupted') { dropSearchJob(jobId); return; }
      // 冷却内→不真查，改用"这次就用已有了解答"的环境事实(仍续写一次，保证不把用户晾着)。
      let envText = job.envText || '';
      if (envText) {
        useActivityStore.getState().updateLocal(activityId, { state: 'running', stage: '已找回上次搜索结果', detail: '正在用同一请求号交给角色，不会重复搜索。', step: 1, total: 2 });
      } else if (!allowSearch(aiId)) {
        useActivityStore.getState().updateLocal(activityId, { state: 'waiting', stage: '搜索频率保护中', detail: '这次不重复联网，会让角色用已有信息继续回答。' });
        envText = `（这会儿联网查得有点频繁，这次就先用你已经知道的来回答关于"${query}"的问题，可以坦白说没查最新的。）`;
      } else {
        useActivityStore.getState().updateLocal(activityId, { state: 'running', stage: '正在联网查找资料', detail: query.slice(0, 100) });
        const res = await searchWeb(query, 5);
        if (res.ok && res.results && res.results.length) {
          const lines = res.results
            .map((r, i) => `${i + 1}. ${r.title}\n${r.snippet}${r.url ? `\n来源：${r.url}` : ''}`)
            .join('\n\n');
          envText = `（联网搜索"${query}"的结果如下，供你参考后用自己的话自然地回答，别提"搜索/查了一下"这个动作、就当你已经知道：\n${lines}）`;
          useActivityStore.getState().updateLocal(activityId, { state: 'running', stage: `找到 ${res.results.length} 条结果`, detail: '正在交给角色阅读并整理回答。', step: 1, total: 2, addRecent: '完成联网检索' });
        } else if (res.ok) {
          envText = `（联网搜"${query}"这次没查到有用的结果，就用你已有的了解回答，并可以坦白说没查到最新的。）`;
          useActivityStore.getState().updateLocal(activityId, { state: 'running', stage: '没有找到合适结果', detail: '会让角色如实用已有信息继续回答。', step: 1, total: 2 });
        } else {
          envText = `（联网搜索这次没成功（${res.msg}），就用你已有的了解回答关于"${query}"的问题，别卡住。）`;
          useActivityStore.getState().updateLocal(activityId, { state: 'running', stage: '这次联网没有成功', detail: res.msg || '会让角色继续回答，不把聊天卡住。', step: 1, total: 2 });
        }
      }
      if (!sourceStillCurrent()) { dropSearchJob(jobId); useActivityStore.getState().finishLocal(activityId, 'interrupted', '原搜索所属窗口或原文已变化，未重新发送旧结果。', '原搜索已停止'); return; }
      if (!await putSearchJob({ ...job, envText })) {
        useActivityStore.getState().finishLocal(activityId, 'failed', '检索已返回，但结果保存未确认；未调用角色，请保留当前页面。', '搜索结果暂未保存');
        return;
      }
      if (searchDurableJobs.get(jobId) === null || useActivityStore.getState().activities[activityId]?.state === 'interrupted') return;
      const followupRequestId = `search-followup:${jobId}`;
      const startedAt = useActivityStore.getState().activities[activityId]?.startedAt;
      const followupJob = { ...job, envText, followupRequestId, startedAt };
      if (!await putSearchJob(followupJob, true)) {
        const original = await idbGet<{ job: DurableSearchJob | null }>(SEARCH_DURABLE_PREFIX + jobId).catch(() => undefined);
        if (original?.job?.followupRequestId && original.job.aiId === aiId && original.job.activityId === activityId && original.job.startedAt) {
          searchDurableJobs.set(jobId, original.job);
          useActivityStore.getState().updateLocal(activityId, { state: 'waiting', startedAt: original.job.startedAt, requestId: original.job.followupRequestId, stage: '正在接回原搜索答复' });
          await reconcileSearchFollowup(original.job);
        } else useActivityStore.getState().updateLocal(activityId, { state: 'waiting', stage: '正在核对同一搜索任务' });
        return;
      }
      if (!readSearchJobs().some(row => row.id === jobId && row.followupRequestId === followupRequestId && row.startedAt === startedAt)) {
        useActivityStore.getState().finishLocal(activityId, 'failed', '原搜索任务身份尚未确认，未重复调用角色。', '任务记录暂未确认'); return;
      }
      if (searchDurableJobs.get(jobId) === null || !sourceStillCurrent() || useActivityStore.getState().activities[activityId]?.state === 'interrupted') { dropSearchJob(jobId); return; }
      useActivityStore.getState().updateLocal(activityId, { state: 'waiting', requestId: followupRequestId,
        stage: '搜索已完成，等待角色回复', detail: '资料已交给角色；是否回复完成以本轮实际结果为准。', step: 1, total: 2 });
      const handedOff = await get().runHiddenContinuation(aiId, envText, { requestId: followupRequestId });
      if (handedOff === false) {
        useActivityStore.getState().updateLocal(activityId, { state: 'waiting', stage: '等待恢复后继续', detail: '搜索结果已经保留；重新打开 App 后会用同一请求号接着交给角色。' });
        return;
      }
      // Actual result/error settlement owns the final activity state, not successful socket dispatch.
    } catch (error: any) {
      useActivityStore.getState().updateLocal(activityId, { state: 'waiting', stage: '等待恢复后继续', detail: String(error?.message || error || '连接暂时中断').slice(0, 140) });
    } finally {
      searchJobsInFlight.delete(jobId);
    }
  },

  // 通用隐藏续写（一三五批，从联网二趟重构出来）：不加可见的用户消息，把一句"环境事实"并进末条 user，
  // 让TA在同一会话里完成明确功能回程；普通聊天的自动连发/延迟续发已撤下，不再进入这条管道。
  runHiddenContinuation: async (aiId: string, envText: string, opts?: { suppressFishingActions?: boolean; suppressFarmingActions?: boolean; requestId?: string; requireIdle?: boolean; wearableOriginal?: WearableOriginalReference }) => {
    const { apiConnections, roles, subscriptionService } = useAppStore.getState();
    const role = roles.find((r) => r.id === aiId);
    if (!role) return false;
    const hiddenRequestId = opts?.requestId
      ? searchToken(opts.requestId, 160)
      : `hidden-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const hiddenInitialRequestId = get().streams[aiId]?.requestId;
    // 一一〇六批·requireIdle：既有回程调用方（联网二趟/农场钓鱼回程/记忆查找）都在角色自己一轮结束后触发；
    // 塔罗是第一个由用户在任意时刻从别的页面触发的续写——角色私聊槽或持久"正在生成"标记还在时，直接按"未离机"返回，
    // 不覆盖、不清理在途回合。不传 requireIdle 的调用方行为不变。
    if (opts?.requireIdle && hiddenContinuationRoleBusy(aiId, get().streams[aiId], readPendingAll())) return false;
    // 隐藏续写没有可见用户气泡可供重放；没有成功写入WS时立即给出系统状态，不能只留空槽等看门狗。
    const bail = () => {
      const key = streamKey(aiId, null);
      if (opts?.requireIdle) {
        // 一一〇六批·requireIdle：发送链在"槽已被别的请求占据 / 本请求被取消"时也会返回 false（sendGroupTurnWithRotationCheckpoint
        // 的账本 fetch 期间用户可能已发出新一轮）。此时槽/待取标记已是别人的——只清 requestId 等于自己的，别人的一概不动，也不推提示。
        const scope = hiddenContinuationBailScope(get().streams[key], readPendingAll()[key], hiddenRequestId);
        if (scope.clearSlot) set((s) => { const streams = { ...s.streams }; delete streams[key]; return { streams }; });
        if (scope.clearPending) clearPending(key);
        if (scope.notify) pushReplyRecoveryNotice(aiId, HIDDEN_CONTINUATION_RECOVERY_NOTICE);
        flushOutbox();
        return;
      }
      set((s) => { const streams = { ...s.streams }; delete streams[key]; return { streams }; });
      clearPending(key);
      pushReplyRecoveryNotice(aiId, HIDDEN_CONTINUATION_RECOVERY_NOTICE);
      flushOutbox();
    };
    // 解析通道同sendMessage：A始终走受控订阅bridge；B走绑定连接。
    let conn: ChatConnection | null = null;
    let perConnCacheOff = false; // 三六九批：续写轮的断点口径与 sendMessage 对齐(单条连接明确关过才不打)
    if (role.transportMode === 'A') {
      if (subscriptionService.baseUrl && subscriptionService.apiKey) {
        conn = { baseUrl: subscriptionService.baseUrl, apiKey: subscriptionService.apiKey, model: role.subModel || DEFAULT_CLAUDE_SUB_MODEL };
      }
    } else {
      const c = apiConnections.find((c) => c.id === role.connectionId);
      if (c && c.baseUrl && c.apiKey) {
        const apiBillingMode = apiBillingModeForConnection(c) || 'request';
        conn = { baseUrl: c.baseUrl, apiKey: c.apiKey, model: role.model || c.model, apiBillingMode };
        perConnCacheOff = apiBillingMode !== 'token' || c.anthropicCache === false;
      }
    }
    if (!conn) { bail(); return false; }

    // 复用 sendMessage 的取窗口+装配逻辑，只是不追加"用户新消息"，而是把环境事实并进最后一条 user。
    // 四三〇〇批：isContextNoiseMsg——隐藏续写窗口与主发送窗口保持字节一致（带图行同样入窗），
    // 否则同一会话两条路取出的窗口不同形＝无状态通道前缀缓存来回作废。
    const conv = get().messages.filter(
      (m) => !m.roomId && (m.aiId || 'companion') === role.id && !isContextNoiseMsg(m),
    );
    // 一七七批：窗口对齐 sendMessage(compactKeepForConn)——订阅桥接角色以前这里用全窗口(30条)，
    // 每次隐藏续写(联网二趟/行动回程/剥空跟话)都比正常轮贵一大截。
    const win = windowConv(role.id, conv, compactKeepForConn(role, conn));
    const apiMsgs: { role: 'user' | 'assistant'; content: any }[] = win.map((m) => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: typeof m.content === 'string'
        ? (modelHistoryContent(m) || (m.role === 'user' && m.images?.length ? '（图片）' : '（略）'))
        : m.content,
    }));
    while (apiMsgs.length && apiMsgs[0].role === 'assistant') apiMsgs.shift(); // 首条须为 user
    // 一四六批（用户0715"跟话轮TA一点记忆都没有"）：续写以前不带动态记忆——正常轮有的检索这里全缺，
    // TA接话时像换了个人。现在和 sendMessage 一样把相关记忆+当前时间挂到末条 user(尾部追加不伤前缀缓存)。
    let dynBlock = '';
    let hiddenMemoryChars = 0;
    let hiddenRulesChars = 0;
    let hiddenDeferredChars = 0;
    let hiddenFrontLightSavedChars = 0;
    const conversationKey = conversationKeyFor(role.id, null);
    // 八五一批·发送未交接回滚（隐藏续写轮）：与主发送路同一本账，未启动(!started)时同样要回滚，
    // 否则下一真实轮的检索记忆/人格证据被这轮的幽灵账压住。续写轮不取落地消息/跨板块事实，只回滚账本。
    let hiddenDedupKey = '';
    let hiddenTailCp: TailLedgerCheckpoint | null = null;
    // 一一〇七批·独审 Low-1：回滚只撤自己的账。快照之后若别的回合（用户私聊）也 bump 过，整体 tailLedgerRestore 会把它的真实记账一并作废（下一轮多送）；
    // 此时只撤自己轮号（快照轮号+1，见下方紧挨快照的 tailTurnBump）写下的指纹/kind 标记，轮号与别人的记账原样保留。
    // 独审 Low-1 P2：记账写的是写入时刻的轮号；若别的回合在自己 bump 之后、记账之前也 bump 过，自己的账会带别人的轮号，按轮号撤会撤到 0 条（漏送）。
    // 所以只有"自己写账时轮号仍是快照+1"才按轮号撤；写过账而轮号已变 → 回退整体 restore（多送方向，可接受）。两个标记在下方最后一笔记账之后同步赋值。
    // 独审 Low-F：默认值取"保守侧"——在下方最后一笔记账之后被实测覆盖之前，任何提前进入回滚的路径（同步抛错等）都当作"写过账且不干净"→ 整体 restore（多送方向），绝不按轮号撤。
    let hiddenWroteLedger = true;
    let hiddenWriteTurnClean = false;
    const hiddenLedgerRollback = () => {
      if (!hiddenDedupKey || !hiddenTailCp) return;
      const currentTurn = tailLedgerCheckpoint(hiddenDedupKey)?.turn ?? 0;
      const plan = hiddenLedgerRollbackPlan({ checkpointTurn: hiddenTailCp.turn, currentTurn, wroteLedger: hiddenWroteLedger, writeTurnClean: hiddenWriteTurnClean });
      if (plan === 'restore') tailLedgerRestore(hiddenDedupKey, hiddenTailCp);
      else tailLedgerRevokeTurn(hiddenDedupKey, hiddenTailCp.turn + 1);
    };
    try {
      // 1110：最近几句里的用户语音条只取转写做检索/人格证据查询（发出去的 apiMsgs 不变）。
      const scanText = spokenTextOfUserVoiceLine(apiMsgs.slice(-4).map((c) => (typeof c.content === 'string' ? c.content : '')).join('\n'));
      // 一七九批·会话内去重：续写和单聊是同一条对话，用同一本账（口径一致）
      // 六〇〇批：无状态API的隐藏续写同样不压制（与主发送路同一口径，否则续写轮记忆又成真空）。
      const dedupKey = tailChannelScope(conversationKey, conn, { stateless: !isStatefulSubscriptionBridgeConn(conn) });
      hiddenDedupKey = dedupKey;
      hiddenTailCp = tailLedgerCheckpoint(dedupKey);
      tailTurnBump(dedupKey);
      // 隐藏续写（联网第二趟/行动回程/剥空跟话）本身没有新的用户话题；Claude resume里已有当前记忆，
      // 环境新事实会在envText单独送达。无状态API仍照旧检索，避免丢上下文。
      const dyn = isStatefulSubscriptionBridgeConn(conn)
        ? ''
        : await retrieveTurnDynamicMemory(role, scanText.trim().slice(0, 500), { convKey: dedupKey }, hiddenRequestId,
          () => get().streams[aiId]?.requestId === hiddenInitialRequestId
            && (!hiddenInitialRequestId || !cancelledRequestSet.has(hiddenInitialRequestId)));
      hiddenMemoryChars = dyn.length;
      const personalityEvidence = await withDeadline(
        buildPersonalityEvidenceContext(role.id, `${envText}\n${scanText.slice(-500)}`, role.quotaMode),
        4500,
        { text: '', evidenceIds: [] },
      );
      const hiddenTailQuotaMode = tailScopeIsStateless(dedupKey) ? 'normal' : role.quotaMode;
      const hiddenTailHorizon = optionalTailHorizonForQuotaMode(hiddenTailQuotaMode);
      const hiddenPersonaAllowed = !!personalityEvidence.text
        && tailKindGate(
          dedupKey,
          'persona-evidence',
          personaEvidenceGapForQuotaMode(hiddenTailQuotaMode),
        );
      const personalityEvidenceL = hiddenPersonaAllowed
        ? tailOnce(dedupKey, 'persona-evidence', personalityEvidence.text, hiddenTailHorizon)
        : ''; // 三七二批：kind级节流，与主路同一本账（隐藏续写共用convKey轮号）
      if (personalityEvidenceL) recordPersonalityEvidenceUse(role.id, 'hidden', personalityEvidence.evidenceIds);
      const nowStr = new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }); // 二九三〇批：TA的世界钟=北京时间
      const legacyQuotaStyleCorrectionLine = !isGameAssistantRole(role) && isStatefulSubscriptionBridgeConn(conn)
        ? tailOnce(dedupKey, 'quota-style-correction-0821', legacyQuotaStyleCorrection(role.quotaMode), LEGACY_QUOTA_STYLE_CORRECTION_HORIZON)
        : '';
      // 独审 Low-1 P2：到此为止是本轮全部账本写入（检索内部 tailFilterLines、persona kind 闸、人格证据指纹、更正行）。
      // 记下"写过账"与"写账时轮号仍是快照+1"（即自 bump 以来没人插队 bump），供被拒时决定按轮号撤还是整体 restore。
      hiddenWroteLedger = !!dyn || hiddenPersonaAllowed || !!personalityEvidenceL || !!legacyQuotaStyleCorrectionLine;
      hiddenWriteTurnClean = (tailLedgerCheckpoint(dedupKey)?.turn ?? -1) === (hiddenTailCp?.turn ?? -2) + 1;
      // 隐藏续写也走同一条动态尾预算：只让人格证据这个可重取块让位，
      // 不动无状态通道的记忆命中、交接/规则或当前时间。这样轻量不会只在主发送路省，
      // 也不会因为后台续写漏掉同一保护边界。
      const hiddenDynParts: DynamicTailPart[] = [
        { id: 'persona-evidence', text: personalityEvidenceL, source: 'persona' as const, softDefer: 1 },
        { text: dyn, source: 'memory' as const },
        { text: legacyQuotaStyleCorrectionLine, source: 'rules' as const },
        { text: `(当前时间：${nowStr})`, source: 'state' as const },
      ];
      const hiddenAssembly = assembleDynamicTailForQuotaMode(
        hiddenDynParts,
        hiddenTailQuotaMode,
        DYN_BLOCK_MAX_CHARS,
      );
      dynBlock = hiddenAssembly.text;
      hiddenMemoryChars = hiddenAssembly.sourceChars.memory;
      hiddenRulesChars = hiddenAssembly.sourceChars.rules;
      hiddenDeferredChars = hiddenAssembly.deferredChars + hiddenAssembly.hardDroppedChars;
      hiddenFrontLightSavedChars = hiddenAssembly.frontLightSavedChars;
      if (hiddenAssembly.deferredIds.includes('persona-evidence')) {
        tailRelease(dedupKey, 'persona-evidence', personalityEvidenceL, true);
      } else if (personalityEvidenceL) {
        recordPersonalityEvidenceUse(role.id, 'hidden', personalityEvidence.evidenceIds);
      }
    } catch { /* 检索失败不阻塞续写 */ }
    // Scope is required even if optional memory preparation failed. Keep it
    // outside that catch and use this request's role, never another chat's UI.
    const hiddenDirectoryProfile = isGameAssistantRole(role) ? 'game' : activeClaudeRotationProfileName(role);
    const hiddenDirectoryScope = deviceCapabilityBlock(directoryCapabilityScopeLine(
      isGameAssistantRole(role) ? 'private-game-assistant' : 'private-chat', hiddenDirectoryProfile,
      resolveClaudeRotationProfile(role, hiddenDirectoryProfile)));
    const envAll = [hiddenDirectoryScope, dynBlock, envText].filter(Boolean).join('\n\n');
    const lastM = apiMsgs[apiMsgs.length - 1];
    if (lastM && lastM.role === 'user' && typeof lastM.content === 'string') {
      lastM.content = `${lastM.content}\n\n${envAll}`; // 末条本就是 user→并进去，不制造连续 user
    } else {
      apiMsgs.push({ role: 'user', content: envAll }); // 末条是 assistant(如"让我查查")→追加一条 user 环境事实
    }
    appendInnerVoiceTurnReminder(apiMsgs, !!role.innerVoiceEnabled && !isGameAssistantRole(role) && !isStatefulSubscriptionBridgeConn(conn));
    // 三四一批·缓存血崩根治：Claude官方resume必须与普通聊天保持【逐字相同】的稳定system。
    // 旧代码在普通轮开启智能辅助时追加SEARCH_HINT，却在农场/钓鱼/搜索回程的隐藏续写里删掉它；
    // 对8万token老session而言，这一个system差异会让下一次resume变成 read=0/write=8万+ 的整包重写。
    // 三六九批·同款洞的B通道残留：中转站角色的续写此前故意不带SEARCH_HINT(防联网二趟循环)，
    // 代价是续写轮system与普通轮不一致→中转站前缀缓存必miss。循环其实早有两道闸兜底
    // (allowSearch 每角色10分钟最多3次；普通聊天自动连发已经撤下)，所以统一为与主路完全相同的
    // withSearchCapability——smartAssist关着时它原样返回，前缀与旧行为逐字一致。
    const baseSystemPrompt = await buildRoleSystemPrompt(role);
    const systemPrompt = withSearchCapability(baseSystemPrompt);
    const hiddenRecentCold = isClaudeOfficialBridgeConn(conn)
      ? recentConversationColdBlock(conv, win)
      : '';
    const manualWindowHandoff = isClaudeOfficialBridgeConn(conn)
      ? await claimManualWindowHandoff(role.id, conversationKey)
      : '';
    const hiddenLocalColdDay = isClaudeOfficialBridgeConn(conn)
      ? buildColdDayLedger(continuityMessages(conv), win.map((message) => message.id), [], { maxChars: 1900 })
      : '';
    const hiddenLocalColdWindow = isClaudeOfficialBridgeConn(conn)
      ? buildColdWindowChronicle(continuityMessages(conv), win.map((message) => message.id), { maxChars: 1800 })
      : '';
    const hiddenColdFallback = packColdContinuationBlocks([
      hiddenRecentCold ? { label: '刚刚这段对话的时间与原文衔接', text: hiddenRecentCold } : null,
      manualWindowHandoff ? { label: '刚结束窗口的交接摘要与原文', text: manualWindowHandoff } : null,
      hiddenLocalColdDay ? { label: '过去48小时共同时间线', text: hiddenLocalColdDay } : null,
      hiddenLocalColdWindow ? { label: '同一聊天窗口的较早脉络路标', text: hiddenLocalColdWindow } : null,
    ]);
    const coldContinuation = isClaudeOfficialBridgeConn(conn)
      ? await withDeadline(coldContinuationCapsule(role.id, hiddenRecentCold, conv, win, manualWindowHandoff), 7000, hiddenColdFallback)
      : '';

    // 三六九批：续写轮此前完全不打缓存断点——中转站每次续写(还想说/回程/联网二趟)整条前缀全价。
    // 与 sendMessage 同一套：探测认 cache_control 的站才打(桥接在 ensureCacheProbe 内直接跳过)，
    // message[-2] 锚点 + system 单独成块，两处与主路逐字同构，续写轮也能吃到中转站前缀缓存。
    if (conn.apiBillingMode === 'token' && !isDeepSeekConnection(conn)) ensureCacheProbe(conn);
    const useAnthropicCache = !perConnCacheOff && !isDeepSeekConnection(conn) && cacheBreakpointSupported(conn) === true;
    if (useAnthropicCache && apiMsgs.length >= 2) {
      const anchor = apiMsgs[apiMsgs.length - 2];
      if (anchor) {
        const txt = typeof anchor.content === 'string' ? anchor.content : null;
        if (txt !== null) anchor.content = [{ type: 'text', text: txt, cache_control: { type: 'ephemeral' } }];
        else if (Array.isArray(anchor.content) && anchor.content.length) anchor.content[anchor.content.length - 1] = { ...anchor.content[anchor.content.length - 1], cache_control: { type: 'ephemeral' } };
      }
    }
    const sysForSend: any = useAnthropicCache
      ? [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }]
      : systemPrompt;

    // 一一〇六批·requireIdle（塔罗等用户随时可触发的续写）：准备期间的各个 await 里这个角色可能已开始别的回合——
    // 此刻若槽里是别的请求（或该角色私聊已有别的回合的持久标记，一一〇七·Low-2 与入口口径对称），就不建槽、不写待取标记、不 bail（bail 会把别人的槽和标记一起清掉），只回滚本轮账本/检索消费并按"未离机"返回。
    if (opts?.requireIdle && hiddenContinuationPreSlotTaken(aiId, get().streams[aiId], hiddenInitialRequestId, readPendingAll())) {
      hiddenLedgerRollback();
      runRetrievalUndos(role.id, hiddenRequestId);
      return false;
    }
    // 建流槽 + 置"思考中"，让续写回复照常流式落进这个角色的气泡。
    set((s) => ({ streams: { ...s.streams, [aiId]: { content: '', thinking: '', messageId: null, aiId, roomId: null, connId: aiId, requestId: hiddenRequestId, updatedAt: Date.now(), suppressFishingActions: !!opts?.suppressFishingActions, suppressFarmingActions: !!opts?.suppressFarmingActions, gameAssistantMode: isGameAssistantRole(role) } } }));
    writePending(aiId, null, hiddenRequestId, isGameAssistantRole(role) ? 'private-game-assistant' : 'private-chat');
    const started = await sendGroupTurnWithRotationCheckpoint(role, conn, null, {
      connection: { id: role.id, name: role.name, baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.model, ...(conn.apiBillingMode ? { apiBillingMode: conn.apiBillingMode } : {}), ...chatSendSampling(role, conn, conn.model) },
      systemPrompt: sysForSend,
      messages: apiMsgs,
      aiId: role.id,
      roomId: null,
      clientRequestId: hiddenRequestId,
      ...(opts?.wearableOriginal ? { wearableOriginal: opts.wearableOriginal } : {}),
      // 一七七批：带上会话钥匙+purpose(对齐 sendMessage)——以前不带，订阅桥接的隐藏续写永远吃不到
      // resume、每次全量重发大前缀白烧额度；purpose 不带还会被桥接当后台记错账。
      conversationKey,
      purpose: 'chat',
      roundPolicy: 'multi', // 搜索回程、手机/农场/钓鱼等隐藏续写都属于显式特殊任务
      rotateAfter: isClaudeOfficialBridgeConn(conn) ? rotateAfterFor(role) : 0, // 隐藏续写同样只让Claude换血
      rotateTokens: rotateTokensFor(role), // 一七九批·称包袱：续写轮同口径
      sessionCompactTokens: sessionCompactTokensFor(role),
      sessionCompactRetryHours: sessionCompactRetryHoursFor(role),
      sessionCompactHandoffChars: useAppStore.getState().handoffSummaryChars,
      cacheLease1h: useAppStore.getState().cacheHeartbeat ? 1 : 0,
      cacheHeartbeatMins: useAppStore.getState().cacheHeartbeatMins, // 隐藏续写沿用原窗心跳设置
      cacheHeartbeatMaxHours: useAppStore.getState().cacheHeartbeatMaxHours,
      cacheHeartbeatSettingsRevision: useAppStore.getState().cacheHeartbeatSettingsRevision,
      rotationEnabled: rotationEnabledFor(role),
      coldMins: coldRotateFor(role).mins, // 历史值原样透传供账单/缓存诊断；不具备开窗授权
      showThinking: useAppStore.getState().showClaudeThinking || undefined, // 二三一批
      coldTokens: coldRotateFor(role).toks,
      rotationSettingsRevision: rotationSettingsRevisionFor(role),
      coldContinuation: coldContinuation || undefined,
      // 一一一三 C3b：隐藏轮不算底座补充；传 null 而不是省略，桥接拼底座时才会记「欠补充」而不是当作已送达。
      ...(isStatefulSubscriptionBridgeConn(conn) ? { baseSupplement: null } : {}),
      usageParts: {
        rawUserChars: 0,
        dynamicMemoryChars: hiddenMemoryChars,
        otherTailChars: Math.max(0, envAll.length - hiddenMemoryChars - hiddenRulesChars - hiddenDirectoryScope.length),
        rulesChars: hiddenRulesChars + hiddenDirectoryScope.length,
        deferredChars: hiddenDeferredChars,
        frontLightSavedChars: hiddenFrontLightSavedChars,
        chatSurface: isGameAssistantRole(role) ? 'private-game-assistant' : 'private-chat',
        quotaMode: normalizeConversationQuotaMode(role.quotaMode),
      },
    });
    if (!started) {
      hiddenLedgerRollback(); // 八五一批：未启动=没送出去，账本回滚（一一〇七·Low-1：有人并发 bump 时只撤自己的账）
      runRetrievalUndos(role.id, hiddenRequestId); // 续写轮仅撤销自己的消费
      bail();
      wsClient.ensureConnected();
      return false;
    } else {
      clearRetrievalUndos(role.id, hiddenRequestId); // 续写轮仅清自己的袋
      return true;
    }
  },

  interrupt: (key?: string) => {
    // 关键：本地立刻解锁，不等后端广播 claude_interrupted。
    // 之前只发 wsClient.interrupt() 干等后端回 claude_interrupted 才清；
    // 一旦 WebSocket 卡死/断线，或后端那条请求当时不在 inFlight(provider.interrupt 返回 false 不广播)，
    // 那个广播永远不来 → 界面就永远卡在"思考中"，既发不了也停不了。
    // 现在：用户一点停止就乐观把【这条会话】的转圈状态清掉、解开群聊等待，保证一定能停下来重新发；
    // 只结掉传入的会话槽(不传则全部)，不误伤同时在跑的别的角色。
    // 同时照常通知后端 abort（连接还活着就真把那条请求杀掉，省 token）——带 connId 定向打断。
    // 并且：先把【已经输出的半截内容】存成一条消息保留下来，别一停就没了(用户反馈)。
    flushStreamDeltas(); // 缓冲里的最后一批增量也保留
    const st = get();
    const keys = key ? [key] : Object.keys(st.streams);
    for (const k of keys) deltaBuf.delete(k);
    const newStreams = { ...st.streams };
    const newMsgs = [...st.messages];
    let connId: string | undefined;
    for (const k of keys) {
      // 先撤掉重试簿，即使本地流槽已经被迟到事件清掉，也不能让旧检查点回头重发。
      rotationCheckpointRetries.delete(k);
      const slot = newStreams[k];
      if (!slot) continue;
      emitCancelledFlowNotice(slot, k); // 〇九一一批：取消整理/换窗给明确收尾（本地即发，不等广播）
      markRequestCancelled(slot.requestId);
      if (slot.connId) connId = slot.connId;
      const partial = (slot.content || '').trim();
      if (partial) {
        const msg: Message = { id: slot.messageId || `msg-${Date.now()}`, role: 'assistant', content: cleanAssistantVisibleText(partial, slot.aiId), thinking: slot.thinking || undefined, timestamp: Date.now(), aiId: slot.aiId, roomId: slot.roomId || undefined,
          truncated: true, replyRequestId: slot.requestId };
        newMsgs.push(msg);
        cacheSet('messages', msg.id, msg);
      }
      delete newStreams[k];
    }
    if (!key) rotationCheckpointRetries.clear();
    set({ messages: newMsgs, streams: newStreams });
    for (const k of keys) { clearPending(k); resolveGroupTurn(k); } // 只结被停的那些会话，不误伤并行中的其他角色
    if (!key) { clearPending(); resolveGroupTurn(); }
    try { wsClient.interrupt(connId); } catch { /* 连接已断也无所谓，本地已解锁 */ }
  },

  forceUnstick: () => {
    // 「一键强制结束卡顿和bug」：比 interrupt 更狠的全局硬复位。
    // 覆盖所有可能卡住的态：任意角色/任意群聊的流式转圈、群聊逐个发言的等待队列、
    // 半截的临时内容、后端那条还在跑的请求。用户遇到"点哪都没反应/一直转"就按这个。
    for (const slot of Object.values(get().streams)) markRequestCancelled(slot.requestId);
    rotationCheckpointRetries.clear();
    deltaBuf.clear();
    if (deltaFlushTimer) { clearTimeout(deltaFlushTimer); deltaFlushTimer = null; }
    clearFlowJournal();
    set({ streams: {}, liveFlow: removeFlowNotices(get().liveFlow, (item) => item.phase === 'running') });
    clearPending();
    resolveGroupTurn();
    try { wsClient.interrupt(); } catch { /* 连接断了也没关系，本地已全部解锁 */ }
  },

  clearDisplay: () => {
    // 只清"当前这个 AI"的消息，别的 AI 的记录保留。
    // 一七七批：改"只删目标"——旧写法先 cacheClear 整库再逐条回写 kept，回写途中关掉 PWA
    // = 其他角色和群聊的本地记录一起没了(原始聊天只存本地，不可恢复)。rollbackTo 早就是正确写法。
    const aiId = useAppStore.getState().currentAiId || 'companion';
    // 一八五批·数据误删雷：必须加 !m.roomId——群聊里该角色的发言带 roomId、群聊里用户消息不带 aiId
    // (退化成'companion')，不加这道闸,清单聊会把该角色在所有群的发言、甚至全部群聊的用户消息一起删光(本地不可恢复)。
    const kept = get().messages.filter((m) => m.roomId || (m.aiId || 'companion') !== aiId);
    const key = historyStateKey(aiId);
    invalidateConversationHistory(key, true);
    set((s) => {
      const streams = { ...s.streams }; delete streams[aiId];
      return {
        messages: kept,
        streams,
        historyHasEarlier: { ...s.historyHasEarlier, [key]: false },
        historyReady: { ...s.historyReady, [key]: true },
      };
    });
    void cacheDeleteConversationMessages({ aiId }).catch(() => {});
  },

  clearRoomChat: (roomId: string) => {
    const key = historyStateKey('', roomId);
    invalidateConversationHistory(key, true);
    set((s) => ({
      messages: s.messages.filter((m) => m.roomId !== roomId),
      historyHasEarlier: { ...s.historyHasEarlier, [key]: false },
      historyReady: { ...s.historyReady, [key]: true },
    }));
    void cacheDeleteConversationMessages({ roomId }).catch(() => {});
  },

  pushRemoteUserMessage: (aiId: string, content: string, sourceTimestamp?: number, sourceIdentity?: string) => {
    const text = String(content || '').trim();
    if (!text || !aiId) return;
    const ts = typeof sourceTimestamp === 'number' && Number.isFinite(sourceTimestamp) && sourceTimestamp > 0
      ? sourceTimestamp
      : Date.now();
    const stableId = sourceIdentity
      ? String(sourceIdentity).replace(/[^A-Za-z0-9:_\-.]/g, '_').slice(0, 180)
      : `remote-user-${ts}-${Math.floor(Math.random() * 1e4)}`;
    if (get().messages.some((message) => message.id === stableId)) return;
    const msg: Message = { id: stableId, role: 'user', content: text, timestamp: ts, aiId };
    set((state) => ({ messages: [...state.messages, msg] }));
    cacheSet('messages', msg.id, msg);
  },

  pushAssistantMessage: (aiId: string, content: string, roomId?: string, allowDuplicate = false, asReceipt = false, images?: string[], sourceTimestamp?: number, sourceIdentity?: string, usage?: unknown) => {
    // 板块点「生成一次」时用：我的指令不进聊天(静默生成),但角色写出来的这条内容要像它主动发的一样落进聊天框。
    // 只插一条 assistant 消息 + 持久化,不改 isStreaming、不触发任何请求。
    const ts = typeof sourceTimestamp === 'number' && Number.isFinite(sourceTimestamp) && sourceTimestamp > 0
      ? sourceTimestamp
      : Date.now();
    const stableId = sourceIdentity ? String(sourceIdentity).replace(/[^A-Za-z0-9:_\-.]/g, '_').slice(0, 180) : '';
    if (stableId && get().messages.some((message) => message.id === stableId)) return;
    const inner = extractInnerVoicePreservingArtifacts(content);
    const displayContent = inner.content.trim() || (inner.innerVoice ? '（有些话没说出口）' : content);
    if (!allowDuplicate && isDupAssistantMsg(get().messages, { content: displayContent, aiId, roomId, timestamp: ts })) return;
    // 一六二批 asReceipt：这条是系统动作回执（"（明信片没画成：…）"这类）——把开头括号句登记进 receipts，
    // MessageBubble 保证渲染成手账小注，不再依赖白名单正则逐句登记。
    const rm = asReceipt ? /^（([^（）]{2,120})）/.exec(displayContent.trim()) : null;
    const msg: Message = { id: stableId || `gen-${ts}-${Math.floor(Math.random() * 1e4)}`, role: 'assistant', content: displayContent, innerVoice: inner.innerVoice || undefined, timestamp: ts, aiId, roomId, ...(images?.length ? { images } : {}), ...(rm ? { receipts: [rm[1]] } : {}), ...relayReplyTokenFields(usage) }; // 一〇二六：调用方手里有真实上游用量(relay-complete回包)才带；没有不落字段=不显示小字
    // 逐条呼吸感（一三五批）：整条一次性落进来的消息(漫游回程/唤醒/板块生成)标记为"新到"，
    // MessageBubble 会把拆出的小气泡像真人连发那样一条条淡入。内存态不持久化——刷新后按普通历史瞬时显示。
    markFreshPush(msg.id);
    set((s) => ({ messages: [...s.messages, msg] }));
    cacheSet('messages', msg.id, msg);
    // 二五六批·通知链路探子：TA主动说的话落在用户当下没看着的聊天里——亮未读红点，
    // 否则这条静默沉底，用户可能长期不知道TA说过话。二五八批·自审P2收严"正在看"的定义：
    // 必须【聊天tab+单聊+就是这个角色+App在前台】四条全占才不打点——以前漏了currentPage，
    // 人在日记/首页时当前角色的消息不打点=整类场景失效。
    try {
      const app = useAppStore.getState();
      // 极简模式无视currentPage直接渲染聊天页(App.tsx硬路由)——判据必须并上，否则恢复备份等旁路
      // 写入minimalChatMode时currentPage还停在home，正看着的角色被误打红点(二五九批·自审)。
      const onChatPage = app.currentPage === 'chat' || (app as any).minimalChatMode;
      const viewing = onChatPage && !app.currentRoomId && aiId === app.currentAiId && document.visibilityState === 'visible';
      if (!roomId && !viewing) app.markChatUnread(aiId);
    } catch { /* 打点失败不影响落地 */ }
  },

  generateImage: async (prompt: string, aiId?: string) => {
    const { currentAiId } = useAppStore.getState();
    const effAiId = aiId || currentAiId || 'companion';
    const chk = checkImageService();
    if (!chk.ok) return { ok: false, msg: chk.reason };
    // 先放一条"正在画…"占位消息
    const placeholderId = `img-${Date.now()}`;
    const activityId = `image-generation:${effAiId}:${placeholderId}`;
    useActivityStore.getState().beginLocal({
      id: activityId, aiId: effAiId, kind: 'image-generation', title: '生成图片',
      stage: '正在生成画面', detail: prompt.slice(0, 100),
    });
    set((s) => ({ messages: [...s.messages, { id: placeholderId, role: 'assistant', content: `（正在画：${prompt.slice(0, 40)}…）`, timestamp: Date.now(), aiId: effAiId, receipts: [`正在画：${prompt.slice(0, 40)}…`] }] }));
    const failVisible = (reason: string) => {
      // 画不出来时占位消息改成人话原因留在聊天里，不再静默消失
      const failMsg: Message = { id: placeholderId, role: 'assistant', content: `（这张画不出来：${reason}）`, timestamp: Date.now(), aiId: effAiId, receipts: [`这张画不出来：${reason}`] };
      set((s) => ({ messages: s.messages.map((m) => (m.id === placeholderId ? failMsg : m)) }));
      cacheSet('messages', failMsg.id, failMsg);
    };
    try {
      const d = await genImage(prompt);
      if (!d.ok || !d.url) {
        failVisible(d.msg || '生图失败');
        useActivityStore.getState().finishLocal(activityId, 'failed', d.msg || '生图失败', '这张图没有生成');
        return { ok: false, msg: d.msg || '生图失败' };
      }
      const msg: Message = { id: placeholderId, role: 'assistant', content: '', images: [d.url], timestamp: Date.now(), aiId: effAiId };
      set((s) => ({ messages: s.messages.map((m) => (m.id === placeholderId ? msg : m)) }));
      cacheSet('messages', msg.id, msg);
      useActivityStore.getState().finishLocal(activityId, 'completed', '图片已经生成并保存在当前聊天中。', '图片已生成');
      return { ok: true };
    } catch (e: any) {
      failVisible(e?.message || '生图失败');
      useActivityStore.getState().finishLocal(activityId, 'failed', e?.message || '生图失败', '这张图没有生成');
      return { ok: false, msg: e?.message || '生图失败' };
    }
  },

  deleteMessage: (id: string) => forgetStoredMessages(id, 'single'),

  editMessage: async (id: string, content: string) => {
    // 改写单条消息正文：改内存 + 本地 IndexedDB。原文只存本地。
    let updated: Message | null = null;
    set((s) => ({ messages: s.messages.map((m) => { if (m.id === id) { updated = { ...m, content }; return updated; } return m; }) }));
    // 内存命中也要等 IDB 写完再报成功；写失败如实返回 false，不留未处理 rejection。
    if (updated) return cacheSet('messages', id, updated).then(() => true, () => false);
    // B7·一〇一七：聊天搜索命中的老消息不在内存窗口里——回退读 IDB 原件改写，不能报“已改写”却什么都没改。
    const stored = await cacheGet<Message>('messages', id).catch(() => undefined);
    if (!stored || stored.id !== id) return false;
    return cacheSet('messages', id, { ...stored, content }).then(() => true, () => false);
  },

  rollbackTo: (id: string) => forgetStoredMessages(id, 'rollback'),

  importMessages: (msgs: Message[]) => {
    // 导入一批聊天消息：按 id 去重后合并进本地(内存+IndexedDB)，保留每条自己的 aiId/roomId(所以从谁那儿导出就回到谁那儿)。
    if (!Array.isArray(msgs) || !msgs.length) return 0;
    const existing = new Set(get().messages.map((m) => m.id));
    const fresh = msgs.filter((m) => m && typeof m.id === 'string' && !existing.has(m.id) && (m.role === 'user' || m.role === 'assistant') && typeof m.timestamp === 'number');
    if (!fresh.length) return 0;
    set((s) => ({ messages: [...s.messages, ...fresh].sort((a, b) => a.timestamp - b.timestamp) }));
    for (const m of fresh) cacheSet('messages', m.id, m);
    return fresh.length;
  },

  importMessagesDurably: async (msgs: unknown[]) => {
    const result = await cacheRestoreMessagesDurably(msgs);
    if (!result.inserted.length) return result;
    // 只有IndexedDB事务提交且逐ID回读完全一致后，才允许页面看见这批恢复结果。
    set((state) => {
      const existingIds = new Set(state.messages.map((message) => message.id));
      const fresh = result.inserted.filter((message) => !existingIds.has(message.id));
      return fresh.length
        ? { messages: [...state.messages, ...fresh].sort((a, b) => a.timestamp - b.timestamp) }
        : state;
    });
    // 保留原落盘旁路：人格证据照旧；统一活动账只补近14天且按原消息ID幂等，零模型调用。
    cacheNotifyMessagesPersisted(result.inserted);
    return result;
  },

  deleteAllRoleData: async (aiId?: string) => {
    await get().restartRoleData(aiId);
  },

  restartRoleData: async (aiId?: string) => {
    // 「重启角色」= 恢复成刚导入的状态：角色配置、绑定与默认开场白保留；
    // 单聊、记忆、板块内容、游戏进度、漫游/唤醒运行态全部清掉。
    const id = aiId || useAppStore.getState().currentAiId || 'companion';
    const app = useAppStore.getState();
    const role = app.roles.find((item) => item.id === id);
    const diskMessages = await cacheGetConversationMessagesFrom<Message>(historyScope(id), 0).catch(() => [] as Message[]);
    const roleMessages = [...new Map(
      [...diskMessages, ...get().messages]
        .filter((message) => !message.roomId && (message.aiId || 'companion') === id)
        .map((message) => [message.id, message]),
    ).values()].sort((a, b) => a.timestamp - b.timestamp);

    // 新版角色卡直接有开场白正本。旧版只把开场白作为第一条助手消息保存；仅对有酒馆卡
    // 元数据的角色做兼容提取，避免把普通手建角色的第一次回复误认成“开场白”。
    let opening = String(role?.tavernFirstMessage || '').trim();
    const cardImported = !!(role?.gameAssistant || role?.tavernTheme || role?.tavernCreatorNotes || role?.tavernAlternateGreetings?.length);
    if (!opening && cardImported) {
      opening = String(roleMessages.find((message) => message.role === 'assistant' && String(message.content || '').trim())?.content || '').trim();
      if (opening) app.updateRole(id, { tavernFirstMessage: opening });
    }

    // 聊天备份/共同时间线有权威消除事务：从最早消息回溯，可同时落防复活墓碑。
    // 事务失败不阻止下面的本机与板块清理，但成功时旧云端聊天不会在下次恢复时复活。
    if (roleMessages[0]) await forgetStoredMessages(roleMessages[0].id, 'rollback').catch(() => ({ ok: false, msg: '' }));

    // 一八五批：同 clearDisplay——必须 !m.roomId，否则删单聊连坐群聊记录(见上方注释)。
    const kept = get().messages.filter((m) => m.roomId || (m.aiId || 'companion') !== id);
    const key = historyStateKey(id);
    invalidateConversationHistory(key, true);
    set((s) => {
      const streams = { ...s.streams }; delete streams[id];
      return {
        messages: kept,
        streams,
        historyHasEarlier: { ...s.historyHasEarlier, [key]: false },
        historyReady: { ...s.historyReady, [key]: true },
      };
    });
    // 一七七批：只删目标，不再"清整库再回写"（回写中途关页面=其他角色记录全丢）
    await cacheDeleteConversationMessages({ aiId: id }).catch(() => 0);
    const tables = [
      'companion_memory', 'memory_events', 'memory_items_v2', 'memory_sources_v2', 'memory_links_v2', 'memory_continuity_cards',
      'companion_state', 'module_summaries', 'mood_entries', 'concerns', 'shared_reading', 'song_requests',
      'companion_wallet', 'mumble_entries', 'forum_posts', 'todo_items', 'diary_entries', 'daily_qa',
      'countdown_items', 'blind_poems', 'companion_wishlist', 'dream_records', 'pomodoro_records',
      'wallet_transactions', 'reading_notes', 'pet_state', 'doi_diary', 'time_capsules', 'persona_materials',
      'role_rhythm', 'auto_wake_config', 'persona_evolution_log', 'session_log', 'auto_wake_inbox',
    ];
    await Promise.allSettled(tables.map((t) => supabase.from(t).delete().eq('ai_id', id)));
    // 漫游行含通道密钥，不进入任何备份；重启先停再删，等同从未为该角色开过漫游。
    await fetch('/api/roam/stop', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aiId: id, reason: 'restart' }), keepalive: true,
    }).catch(() => {});
    try { await supabase.from('roam_sessions').delete().eq('ai_id', id); } catch { /* 某些旧库没这张表，不阻断重启 */ }

    for (const prefix of ['arcade', 'fishing', 'farming', 'office', 'roaming-data', 'roaming-data-v2']) {
      try { localStorage.removeItem(`${prefix}-${id}`); } catch { /* 隐私模式不阻断重启 */ }
    }
    try {
      const cacheSuffixes = [`-data-roaming-data-v2-${id}`, `-data-roaming-data-v2-${id}-meta`];
      const staleKeys: string[] = [];
      for (let index = 0; index < localStorage.length; index++) {
        const keyName = localStorage.key(index) || '';
        if (cacheSuffixes.some((suffix) => keyName.endsWith(suffix))) staleKeys.push(keyName);
      }
      staleKeys.forEach((keyName) => localStorage.removeItem(keyName));
    } catch { /* 页面镜像缓存可重拉，不阻断重启 */ }
    resetGameAssistantVariables(id);
    app.setMemoryDistillCursor(rotationCheckpointDistillKey(id), 0);
    app.clearChatUnread(id);
    invalidateMemoryReadCaches([id]);
    invalidateRolePromptCache(id);

    if (opening) get().pushAssistantMessage(id, opening, undefined, true);
    return { openingRestored: !!opening };
  },

  newSession: async (opts) => {
    if (!roleAuthorityReady) return { ok: false, msg: '正在同步角色原窗口，请连接恢复后再试；没有调用模型。' };
    if (pendingManualSessionReset) {
      return { ok: false, msg: '这个角色的开窗动作仍在确认中，没有重复发送。' };
    }
    const aiId = String(opts?.aiId || useAppStore.getState().currentAiId || 'companion');
    const epochScope = roleSessionScope(aiId);
    const sourceConversationKey = conversationKeyFor(aiId, null);
    const epoch = bumpConvEpoch(epochScope);
    if (!epoch) {
      return { ok: false, msg: '浏览器没有确认写入新窗口标识，所以没有清屏、没有请求 Claude。请先释放一点网站存储空间后再试。' };
    }
    const targetConversationKey = localConversationKeyFor(aiId, null);
    if (!targetConversationKey || targetConversationKey === sourceConversationKey) {
      rollbackConversationEpoch(localStorage, epoch);
      return { ok: false, msg: '新旧窗口标识没有真正分开，所以没有清屏、没有请求 Claude。' };
    }
    const requestId = globalThis.crypto?.randomUUID?.()
      || `window-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    invalidateRolePromptCache(aiId); // 只刷新本次手动换窗角色，其他角色稳定前缀不动
    return new Promise((resolve) => {
      let pending!: PendingManualSessionReset;
      pending = {
        requestId,
        aiId,
        sourceConversationKey,
        targetConversationKey,
        epoch,
        resolve,
        timer: setTimeout(() => {
          confirmRoleConversationKey(aiId, targetConversationKey);
          settleManualSessionReset(pending, {
            ok: false,
            msg: '服务器没有在20秒内确认换窗。旧聊天没有清屏；新标识也不会退回旧大窗口，请刷新后再试。',
            sourceConversationKey,
            targetConversationKey,
          });
        }, 20_000),
      };
      pendingManualSessionReset = pending;
      const sent = wsClient.newSession({
        ...opts,
        requestId,
        aiId,
        sourceConversationKey,
        targetConversationKey,
        targetEpoch: epoch.next,
      });
      if (!sent) {
        rollbackConversationEpoch(localStorage, epoch);
        settleManualSessionReset(pending, {
          ok: false,
          msg: '连接当前不可用，所以没有清屏、没有请求 Claude。',
        });
      }
    });
  },

  // 四八〇批：冷启动只拿全局最近350条，绝不再于1.2秒后把整座历史（含旧图片）搬进内存。
  // 当前会话另取最新160条；更早正文只在用户点“查看更早”时每次取80条。搜索仍直接流式扫 IndexedDB 全量。
  loadCache: async () => {
    try {
      const recent = await cacheGetRecentMessages<Message>(350);
      if (recent.length > 0) set((state) => ({ messages: mergeCachedMessageRows(state.messages, recent, true) }));
    } catch { /* 首次安装/浏览器暂时不可读时保持空列表，不阻塞聊天 */ }
    // WebSocket握手可能早于IndexedDB历史装回：那一拍看不到对应用户消息，无法安全补落。
    // 历史就绪后凭“已认领requestId + 60分钟内仍未回答”再读一次，精确找回而不复活旧回复。
    const restoredPending = restorePendingFromRecoveryEvidence();
    if (restoredPending) restartPendingRecovery();
    const missingClaims = recentClaimedUnansweredUsers(get().messages);
    const pending = readPendingAll();
    // Pending recovery already reads its original ID. Only orphaned private claims need this extra
    // lookup: the recent inbox keeps just the latest reply per role, so B can otherwise hide A.
    void recoverClaimedPrivateReplies(missingClaims.filter(m => pending[streamKey(m.aiId || 'companion', m.roomId ?? null)]?.requestId !== m.id)).catch(() => {});
    if (!restoredPending && missingClaims.some(m => !!m.roomId)) void requestReplyInbox({ allowWithoutPending: true }).catch(() => {});
    // 轻指针找不到时继续原样留在 outbox；以后进入对应会话、那一页装回内存后再解析，绝不因省内存丢排队消息。
    restoreOutbox();
    if (typeof prewarmRoleSystemPrompt === 'function') {
      const app = useAppStore.getState();
      if (!app.currentRoomId && app.currentAiId) void prewarmRoleSystemPrompt(app.currentAiId);
    }
  },

  ensureConversationHistory: async (aiId, roomId) => {
    if (!roomId && typeof prewarmRoleSystemPrompt === 'function') void prewarmRoleSystemPrompt(aiId);
    const key = historyStateKey(aiId, roomId);
    const epoch = conversationHistoryEpoch.get(key) || 0;
    if (get().historyReady[key]) return;
    const running = conversationHistoryLoads.get(key);
    if (running) { await running; return; }
    const task = (async () => {
      try {
        const page = await cacheGetConversationMessagesBefore<Message>(historyScope(aiId, roomId), undefined, 160);
        if ((conversationHistoryEpoch.get(key) || 0) !== epoch) return;
        if (page.items.length) conversationHistoryDiskBefore.set(key, page.items[0].timestamp);
        set((state) => ({
          messages: page.items.length ? mergeCachedMessageRows(state.messages, page.items, false) : state.messages,
          historyHasEarlier: { ...state.historyHasEarlier, [key]: page.hasMore },
          historyReady: { ...state.historyReady, [key]: true },
        }));
        restoreOutbox();
      } catch {
        // 不把一次 IndexedDB 暂时不可用伪装成“没有历史”；下次进会话仍可重试。
      }
    })();
    conversationHistoryLoads.set(key, task);
    try { await task; } finally { conversationHistoryLoads.delete(key); }
  },

  loadEarlierHistory: async (aiId, roomId) => {
    const key = historyStateKey(aiId, roomId);
    const epoch = conversationHistoryEpoch.get(key) || 0;
    const running = conversationEarlierLoads.get(key);
    if (running) return running;
    const task = (async (): Promise<number> => {
      await get().ensureConversationHistory(aiId, roomId);
      if ((conversationHistoryEpoch.get(key) || 0) !== epoch) return 0;
      const scoped = get().messages.filter((message) => messageMatchesHistoryScope(message, aiId, roomId));
      const earliest = scoped.reduce((value, message) => Math.min(value, message.timestamp),
        conversationHistoryDiskBefore.get(key) ?? Number.POSITIVE_INFINITY);
      if (!Number.isFinite(earliest)) return 0;
      try {
        const page = await cacheGetConversationMessagesBefore<Message>(historyScope(aiId, roomId), earliest, 80);
        if ((conversationHistoryEpoch.get(key) || 0) !== epoch) return 0;
        if (page.items.length) conversationHistoryDiskBefore.set(key, page.items[0].timestamp);
        const previousIds = new Set(scoped.map(message => message.id));
        const pageIds = new Set(page.items.map(message => message.id));
        let added = 0;
        set((state) => {
          const messages = page.items.length ? mergeCachedMessageRows(state.messages, page.items, false) : state.messages;
          added = messages.filter(message => pageIds.has(message.id) && !previousIds.has(message.id)).length;
          return { messages, historyHasEarlier: { ...state.historyHasEarlier, [key]: page.hasMore } };
        });
        restoreOutbox();
        return added;
      } catch {
        return 0;
      }
    })();
    conversationEarlierLoads.set(key, task);
    try { return await task; } finally { conversationEarlierLoads.delete(key); }
  },

  // 手动整理(=关窗蒸馏同一入口)：记什么、怎么措辞、留下什么都必须由TA自己完成。
  // 角色没有可用通道时明确停下，不允许系统 AI 代写。
  distillNow: async () => {
    const { currentAiId, roles } = useAppStore.getState();
    const role = roles.find((r) => r.id === currentAiId);
    if (!role) return { ok: false, msg: '没有当前角色' };
    const conn = selectMemoryAiConnection('distill', resolveRoleConn(role), null);
    if (!conn) return { ok: false, msg: '先给该角色配好自己的通道；整理记忆不允许系统AI代写' };
    let summary = '';
    let zeroModelRoleWindowUnavailable = false;
    let busy = false;
    const wrote = await distillRoleMemory(
      role, conn, get().messages, true, undefined, false,
      (value) => { summary = value; }, undefined,
      () => { zeroModelRoleWindowUnavailable = true; },
      () => { busy = true; },
    );
    if (!wrote && !zeroModelRoleWindowUnavailable) {
      return { ok: false, busy, msg: busy
        ? 'TA正在另一处整理这一窗，已保留窗口，不会与在途整理交叉换窗'
        : '这次没有确认写进记忆，已保留窗口，不会直接关掉' };
    }
    const checkpointed = await prepareManualWindowHandoff(role, get().messages, summary);
    if (!checkpointed.ok) {
      return wrote
        ? { ok: false, msg: '交接摘要已经写进长期记忆，但共同时间线原文的远端读回核验暂时失败；已保留窗口，不会直接关掉' }
        : { ok: false, msg: '角色原窗暂时无法续用摘要轮，共同时间线原文的远端读回核验也没有成功；已保留窗口，不会直接关掉' };
    }
    return zeroModelRoleWindowUnavailable
      ? { ok: true, msg: '角色原窗暂时无法续用摘要轮，已改用整窗原文检查点和一次性交接安全开窗；没有暗开隐藏窗口' }
      : { ok: true, msg: '已整理并留下新窗口交接（原文检查点已核对）' };
  },

  checkpointWindowHandoff: async (requestedAiId) => {
    const { currentAiId, roles } = useAppStore.getState();
    const role = roles.find((r) => r.id === (requestedAiId || currentAiId));
    if (!role) return { ok: false, msg: '没有当前角色' };
    const prepared = await prepareManualWindowHandoff(role, get().messages);
    return prepared.ok
      ? { ok: true, msg: '已留下新窗口交接（原文检查点已核对）', handoff: prepared.text, sourceConversationKey: prepared.sourceConversationKey }
      : { ok: false, msg: `${prepared.stage === 'game-checkpoint' ? '当前角色的游戏原件' : prepared.stage === 'chat-checkpoint' ? '聊天原文写入与读回' : prepared.stage === 'timeline-readback' ? '共同时间线读回' : prepared.stage === 'handoff-storage' ? '本机交接袋保存' : '原文检查点'}暂未确认，已保留窗口，不会直接关掉${prepared.storageFailure ? `（${prepared.storageFailure === 'quota' ? '浏览器存储空间不足' : prepared.storageFailure === 'unavailable' ? '浏览器存储不可用' : prepared.storageFailure === 'timeout' ? '存储响应超时' : prepared.storageFailure === 'readback' ? '写后读回不一致' : prepared.storageFailure === 'revision' || prepared.storageFailure === 'conflict' ? '交接材料已更新，请重试' : '本机写入未完成'}）` : ''}` };
  },

  // 手动换窗专用摘要：先由上面的零模型检查点和原子换窗建立全新 key，再在这个新窗口里
  // 最多调用一次角色通道。绝不恢复旧肥 session，也不触发普通 distill 的追平、折叠或老化链。
  summarizeWindowHandoff: async ({ aiId, handoff, requestId, sourceConversationKey, targetConversationKey }) => {
    let serverConfirmed = false;
    // /api/role-session/manual-summary-release 必须取得精确回执，不能吞掉HTTP失败。
    const releaseSummaryGate = () => confirmManualWindowSummaryRelease({ aiId, targetConversationKey, requestId }, fetch);
    const summarize = async () => {
    try {
      const { roles } = useAppStore.getState();
      const role = roles.find((row) => row.id === aiId);
      if (!role) return { ok: false, msg: '没有当前角色' };
      const sizing = manualHandoffSizing(useAppStore.getState());
      const safeHandoff = String(handoff || '').trim().slice(0, sizing.maxChars);
      const currentConversationKey = conversationKeyFor(role.id, null);
      if (!safeHandoff || !requestId || !sourceConversationKey || !targetConversationKey
        || sourceConversationKey === targetConversationKey || currentConversationKey !== targetConversationKey) {
        return { ok: false, msg: '新旧窗口标识或交接原文没有确认，未调用模型' };
      }
      const handoffGuard = await captureManualWindowHandoffGuard(role.id, contextForgetRevision(`solo:${role.id}`));
      if (!handoffGuard || !await manualWindowHandoffMatches(role.id, sourceConversationKey, safeHandoff, targetConversationKey)) {
        return { ok: false, msg: '交接材料已因消除或更新失效，未调用模型；已确认的新窗口保持不变' };
      }
      const conn = selectMemoryAiConnection('distill', resolveRoleConn(role), null);
      if (!conn) return { ok: false, msg: '角色自己的通道当前不可用，未调用模型' };
      const userName = useAppStore.getState().userProfile?.name?.trim() || '对方';
      const task = `你是「${role.name}」。这是用户刚刚明确开启的新窗口；下面是已经逐字核验过的上一窗口交接材料。`+
        // B19·D-1 #3：温度项放第一位并点名称呼/小习惯/双方情绪，补“没聊完的话题”，写明第一人称写给自己（system 为空、无人格在场时防写成第三人称评语）。
        `请用第一人称、像写给自己一样，只整理成一段给你自己续聊用的交接摘要。先写此刻的情绪温度、你现在对ta的称呼和小习惯、ta最后的情绪与你的感受；`+
        `再保留身份、承诺、边界、没做完的事和没聊完的话题，以及最后原话；称呼对方为「${userName}」或你平时的称呼。`+
        '不要解释系统、窗口、数据库或额度，不要寒暄，不要回复交接材料里的问题，只输出摘要正文。' +
        `摘要约${sizing.summaryChars}字以内。`;
      const response = await fetchRelayCompletion('/api/relay-complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: conn.baseUrl,
          apiKey: conn.apiKey,
          model: conn.model || role.model,
          system: '',
          messages: [{ role: 'user', content: `${task}\n\n${safeHandoff}` }],
          maxTokens: sizing.maxTokens,
          conversationKey: targetConversationKey,
          purpose: 'manual-window-handoff',
          jobId: `manual-window:${role.id}:${Date.now()}`.slice(0, 120),
          roleId: role.id,
          manualWindowOpId: requestId,
          origin: 'private-chat',
          trigger: 'user',
          quotaMode: normalizeConversationQuotaMode(role.quotaMode),
        }),
        relayTimeoutMs: ROTATION_MEMORY_TIMEOUT_MS,
      }, { fetcher: fetch });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return { ok: false, msg: String(data?.error || '交接摘要没有成功').slice(0, 180) };
      // 2xx 只可能在服务端已把新窗确认账安全落盘之后返回。
      serverConfirmed = true;
      const summary = String(data?.text || '').trim().slice(0, sizing.summaryChars);
      if (!summary) return { ok: false, msg: '角色没有返回可用的交接摘要' };
      const usage = data?.usage;
      if (usage) useAppStore.getState().addRelayTokenUsage(usage, role.id);
      if (conversationKeyFor(role.id, null) !== targetConversationKey
        || !await manualWindowHandoffMatches(role.id, sourceConversationKey, safeHandoff, targetConversationKey)) {
        return { ok: false, msg: '等待期间交接材料已因消除或更新失效，迟到摘要没有重新保存；已确认的新窗口保持不变' };
      }
      const saved = await saveManualWindowHandoff(
        role.id,
        sourceConversationKey,
        mergeManualWindowSummary(summary, safeHandoff, sizing.maxChars, sizing.summaryChars),
        Date.now(),
        handoffGuard, manualHandoffSizing(useAppStore.getState()).maxChars,
      );
      return saved
        ? { ok: true, msg: '角色已在新窗口用一轮整理好交接；没有重读旧大窗口，也没有后续整理调用' }
        : { ok: false, msg: '摘要已经生成，但本机没有确认保存交接袋' };
    } catch (error: any) {
      return { ok: false, msg: error?.name === 'TimeoutError'
        ? '交接摘要在90秒内没有完成，已停止等待且不会自动重试'
        : '交接摘要没有完成，且不会自动重试' };
    }
    };
    let result = { ok: false, msg: '交接摘要没有完成，且不会自动重试' };
    let release = { ready: false, message: '发送恢复尚未确认。' };
    try {
      result = await summarize();
    } finally {
      release = serverConfirmed
        ? { ready: true, message: '服务器已确认新窗口可以继续发送。' }
        : await releaseSummaryGate();
    }
    return { ...result, sendReady: release.ready, releaseMessage: release.message };
  },

  foldNow: async () => {
    const { currentAiId, roles } = useAppStore.getState();
    const role = roles.find((r) => r.id === currentAiId);
    if (!role) return { ok: false, msg: '没有当前角色' };
    const roleConn = resolveRoleConn(role);
    const foldConn = selectMemoryAiConnection('fold', roleConn, null);
    const coreFoldConn = selectMemoryAiConnection('core-fold', roleConn, null);
    if (!foldConn || !coreFoldConn) return { ok: false, msg: '先给该角色配好自己的通道；折叠记忆不允许系统AI代写' };
    await foldRoleMemory(role, foldConn, true);
    await lightFoldCore(role, coreFoldConn, true); // 手动折叠也顺带轻折永不忘(防核心记忆雪球)
    return { ok: true, msg: '已由TA自己折叠当前角色记忆' };
  },

  ageCompressNow: async () => {
    const { currentAiId, roles } = useAppStore.getState();
    const role = roles.find((r) => r.id === currentAiId);
    if (!role) return { ok: false, msg: '没有当前角色' };
    const conn = selectMemoryAiConnection('age-compress', resolveRoleConn(role), null);
    if (!conn) return { ok: false, msg: '先给该角色配好自己的通道；旧记忆压缩不允许系统AI代写' };
    await ageCompressRoleMemory(role, conn, true);
    return { ok: true, msg: '已由TA自己按年龄压缩一档旧记忆（没够数的档会跳过）' };
  },
}));

// ── 卡死看门狗 ──
// 某条流式回复超过约 95 秒没有任何新内容 → 判定卡死(多半 reclaude 中途挂了，或切后台断线没收到"完成"事件)，
// 自动解开"加载中"：有半截内容就落成一条消息(不丢)，没内容就直接清掉。治"一直加载中"永久卡住。
// 纯前端兜底，只清"很久没动"的槽；正常流式每来一个字都会刷新 updatedAt，不受影响。
if (typeof window !== 'undefined') {
  const STUCK_MS = 95000;
  // 一六三批：单聊"一个字还没来"的空槽多等一会再判死——桥接排队+Claude长思考首字>95秒并不罕见，
  // 95秒就判死会留下假"没等到回复"(回复其实马上到，以前还会被丢弃)。群聊仍95秒(群轮次本身90秒超时)。
  const STUCK_EMPTY_SINGLE_MS = 150000;
  setInterval(() => {
    flushStreamDeltas(); // 先把缓冲增量落进槽再判活/落消息，别丢最后一批字
    const st = useChatStore.getState();
    const now = Date.now();
    const pendingMap = readPendingAll();
    const stuck = Object.entries(st.streams).filter(([k, s]) => {
      if (!((s.updatedAt || 0) > 0)) return false;
      if (s.compactDeferred && s.compactDeferred.requestId === s.requestId) return false;
      const empty = !s.content && !s.thinking;
      const pending = pendingMap[k];
      if (s.recoveryPaused && empty && !s.roomId && pending?.requestId && pending.requestId === s.requestId) return false;
      // 二〇二六〇九一一批：单聊空槽在“自动找回窗”内还有持久 pending 时归恢复链管（探针每5秒
      // 确认服务器状态并刷新活点）。看门狗抢先清槽会让稍后到达的完成正文落不了屏、pending
      // 也被清掉，用户回来就是“标志没了、没回复、也没小注”。群聊槽维持原 95 秒结算（回合自有 90 秒超时）。
      if (empty && !s.roomId && pending && Date.now() - Math.max(pending.since, pending.autoWindowFrom || 0) < PENDING_AUTO_RECONCILE_WINDOW_MS) return false;
      const limit = (empty && !s.roomId) ? STUCK_EMPTY_SINGLE_MS : STUCK_MS;
      return now - (s.updatedAt as number) > limit;
    });
    if (!stuck.length) return;
    // 看门狗有时会成为唯一的落地路径（完成包随后一直没回来）。先按
    // record 旁路结算每个槽里的明确协议，避免为了隐藏气泡而把记忆静默丢掉；
    // 出发类动作仍由 recordOnly 门控，不会因卡死补偿重放。
    const settledByKey = new Map<string, { text: string; traces: string[] }>();
    const deferredDiaryKeys = new Set<string>();
    for (const [k, slot] of stuck) {
      const rawBody = (slot.content || '').trim();
      if (!slot.gameAssistantMode && rawBody.includes('日记原件')) {
        // The async landing owns its own fresh slot check after durable prepare.
        // This synchronous watchdog must not clear that slot while it waits.
        deferredDiaryKeys.add(k);
        void landSlotThenDrop(k).then(done => { if (done) resolveGroupTurn(k); }).catch(() => {});
        continue;
      }
      settledByKey.set(k, rawBody
        ? settleSideRecordProtocols(slot.aiId, rawBody, {
            requestId: slot.requestId,
            roomId: slot.roomId,
            features: 'record',
            gameAssistantMode: slot.gameAssistantMode,
          })
        : { text: '', traces: [] });
    }
    useChatStore.setState((s) => {
      const streams = { ...s.streams };
      const messages = [...s.messages];
      let liveFlow = s.liveFlow;
      for (const [k, slot] of stuck) {
        if (deferredDiaryKeys.has(k)) continue;
        const recoveryIdentity = slot.requestId ? {
          recoveryRequestId: slot.requestId,
          recoverySince: pendingMap[k]?.requestId === slot.requestId ? pendingMap[k].since
            : messages.find((m) => m.role === 'user' && m.id === slot.requestId)?.timestamp || slot.updatedAt || now,
          recoveryChatSurface: slot.roomId
            ? (slot.gameAssistantMode ? 'group-game-assistant' : 'group-chat')
            : (slot.gameAssistantMode ? 'private-game-assistant' : 'private-chat'),
        } : {};
        if (!slot.roomId && !slot.content && !slot.thinking
          && slot.requestId && pendingMap[k]?.requestId === slot.requestId) {
          // 超时不是终态：保留原ID的静态操作入口，不能只剩一句小注却删掉“核对/取消”。
          streams[k] = { ...slot, recovering: true, recoveryPaused: true, statusText: slot.requestId && isFirstHandoffReadOnly(slot.requestId)
              ? '尚未确认送达，原消息已保留；不会自动重发' : '自动核对已暂停，可重试或取消' };
          continue;
        }
        deltaBuf.delete(k);
        delete streams[k];
        clearFlowJournalEntry(slot.requestId); // 〇九一一批：卡死清槽也撤该回合整理/换窗账本
        liveFlow = pruneSettledFlowNotices(liveFlow, k, slot.requestId); // 常驻提示跟着槽一起走
        // 停止空转不等于服务器失败。已ACK的件早已退出outbox，仍须保留精确ID供返回时
        // 只读取回；未ACK的件继续保留原发件箱指针。只由真实终态/落地/用户取消清身份。
        if (!pendingMap[k]?.requestId) {
          if (!outbox.some((item) => item.kind === 'solo' && item.msg.id === slot.requestId)) {
            clearPending(k);
          }
        }
        resolveGroupTurn(k); // 卡死的是群聊轮次就把等待也解开，队列继续走

        const settled = settledByKey.get(k) || { text: '', traces: [] };
        const body = settled.text;
        if (body) {
          // 和结算/打断路径同样处理：剥括号协议([牵挂:…]/[碎碎念:…]…)+抽[心理:]进思考框——
          // 以前这里落的是【原文】，协议整行漏显在气泡里(用户报的"牵挂/碎碎念出现在聊天内容里"根因之一)。
          const inner = extractInnerVoicePreservingArtifacts(body);
          const content = guardStickerLibraryText(slot.aiId, cleanAssistantVisibleText(body, slot.aiId));
          const id = slot.messageId || `stuck-${now}-${k}`;
          if (content && !messages.some((m) => m.id === id)
            && !isDupAssistantMsg(messages, { content, aiId: slot.aiId, roomId: slot.roomId, timestamp: now }, lastUserTsOf(messages, slot.aiId, slot.roomId))) {
            // 二五二批：看门狗落的也是"没等到result"的内容——同样打truncated标记，完整版回来可原地升级。
            const m: Message = { id, role: 'assistant', content, thinking: slot.thinking || undefined, innerVoice: inner.innerVoice || undefined, timestamp: now, aiId: slot.aiId, roomId: slot.roomId || undefined, truncated: true, ...recoveryIdentity, capabilityTraces: settled.traces.length ? settled.traces.slice(0, 3) : undefined };
            messages.push(m);
            cacheSet('messages', id, m);
            noteWatchdogLanded(slot.aiId, slot.roomId, content); // 一八五批：这条没有cid，记指纹防重连认领再落一遍
          }
        } else {
          // 一四三批·治"显示回复结束却没消息"次犯：空槽被看门狗清掉以前一声不吭——
          // 现在留一行居中小注给交代（空发送键=再催一次，正好是用户已有的习惯）。
          // 一七五批·措辞不把话说死：回复常常只是慢(桥接排队/长思考)，过会儿会经旁路自己接上——
          // 旧文案"没等到回复"+"点发送键重试"在回复随后自动冒出来时就成了自相矛盾。
          const m: Message = { id: `stuck-note-${now}-${k}`, role: 'assistant', isSystem: true, content: '（这条等得有点久，正在核对原回复；切回后会自动找回，点发送也只核对这一条）', timestamp: now, aiId: slot.aiId, roomId: slot.roomId || undefined, ...recoveryIdentity, receipts: ['这条等得有点久，正在核对原回复；切回后会自动找回，点发送也只核对这一条'] };
          messages.push(m);
          cacheSet('messages', m.id, m);
        }
      }
      return liveFlow === s.liveFlow ? { streams, messages } : { streams, messages, liveFlow };
    });
  }, 20000);
}

// ── 二五八批·存储内核探子MED-1：IDB事务提交是异步的——回复刚落进内存、put还没commit时PWA被系统
// 回收，那条回复永久丢(IDB是聊天唯一副本)。关页/切后台时把最近几条再补写一遍(put幂等零副作用)，
// 尽力抢在回收前落盘；浏览器对unload期间已建事务通常会尽量提交完。
if (typeof window !== 'undefined') {
  const flushRecentMsgs = () => {
    try {
      const msgs = useChatStore.getState().messages;
      for (const m of msgs.slice(-6)) void cacheSet('messages', m.id, m).catch(() => { /* 尽力而为 */ });
    } catch { /* 尽力而为 */ }
  };
  window.addEventListener('pagehide', flushRecentMsgs);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushRecentMsgs(); });
}

// ── 群聊收尾桥：离开群会话时先把最近原话按消息ID幂等写入共同时间线并读回核验（零模型）。
// 这让每个在场角色回到私聊即可按需想起群聊事实；真正的主观蒸馏仍等满20条并经过闲时调度，
// 不再出现“4条短群聊×多个角色=额外扇出多轮Claude”的额度漏洞。只截最近80条做收尾核验；
// 更早消息仍由每次消息落盘旁路与12小时补账自愈，不在切页时制造数据库洪峰。
if (typeof window !== 'undefined') {
  let lastRoomSeen: string | null = useAppStore.getState().currentRoomId ?? null;
  useAppStore.subscribe((state) => {
    const cur = state.currentRoomId ?? null;
    if (cur === lastRoomSeen) return;
    const left = lastRoomSeen;
    lastRoomSeen = cur;
    if (!left) return;
    const room = state.rooms.find((r) => r.id === left);
    if (!room) return; // 群已被删：消息同时被清，没什么可折
    const originals = useChatStore.getState().messages.filter((message) => message.roomId === left
      && !message.isSystem && !isContextNoise(message.content) && !message.content.startsWith('（')).slice(-80);
    if (originals.length) void ensureMessageActivityCheckpoint(originals, room.memberIds || []).then((ok) => {
      if (!ok) return;
      for (const aiId of room.memberIds || []) {
        window.dispatchEvent(new CustomEvent('pgy:activity-changed', { detail: { aiId } }));
      }
    }).catch(() => { /* 逐消息落盘旁路与补账仍会继续自愈 */ });
    scheduleIdleDistillCatchUp();
  });
}

// ══ 记忆体检·10问命中率抽查（第九十九批·收官规划阶段一第二件）══
// 从TA的记忆库里抽10条 → 系统AI替你出10个"平时会问的问题" → 每个问题跑一遍【聊天真实同款】检索线
// (Ombre分支/向量池/语义哨兵/关键词线，全走同一套代码) → 看那条记忆有没有被找回来。
// 产出命中率仪表：记忆好不好从此看数字不靠感觉。全程只读记忆库；浮现冷却先快照后恢复，对聊天零副作用。
export interface CheckupItem { question: string; expected: string; hit: boolean; via: string }
export interface CheckupResult { at: number; roleId: string; hits: number; total: number; items: CheckupItem[]; note?: string }

export async function runMemoryCheckup(roleId: string, onProgress?: (done: number, total: number, stage: string) => void): Promise<CheckupResult | { error: string }> {
  const app = useAppStore.getState();
  const role = app.roles.find((r) => r.id === roleId);
  if (!role) return { error: '没找到当前角色' };

  // ① 取样：最近/最老/高重要度三路各捞一批，去掉太短的和 L1 核心(核心记忆天生随身带，不用考)
  onProgress?.(0, 10, '抽取记忆样本…');
  const sel = 'id, content, importance, created_at, category';
  const [recent, oldest, important] = await Promise.all([
    supabase.from('companion_memory').select(sel).eq('ai_id', roleId).eq('archived', false).order('created_at', { ascending: false }).limit(150),
    supabase.from('companion_memory').select(sel).eq('ai_id', roleId).eq('archived', false).order('created_at', { ascending: true }).limit(80),
    supabase.from('companion_memory').select(sel).eq('ai_id', roleId).eq('archived', false).gte('importance', app.memoryHighImportance || 7).limit(40),
  ]);
  const high = app.memoryHighImportance || 7;
  const coreList = await fetchCoreMemories(roleId, high, 12).catch(() => [] as string[]);
  const coreSet = new Set<string>(coreList);
  const seenIds = new Set<any>();
  const pool: any[] = [];
  for (const batch of [important.data || [], oldest.data || [], recent.data || []]) {
    for (const m of batch) {
      if (!m?.content || String(m.content).length < 12) continue;
      if (seenIds.has(m.id)) continue;
      if (coreList.some((c) => c.includes(String(m.content)))) continue; // L1核心不考
      seenIds.add(m.id);
      pool.push(m);
    }
  }
  if (pool.length < 4) return { error: `这个角色可考的记忆太少(${pool.length}条)，先多聊聊攒些记忆再体检` };
  // 分层抽样：老中新各占一份，重要度混着来 → 洗牌后取10
  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  const sample = shuffled.slice(0, Math.min(10, shuffled.length));

  // ② 出题（系统AI·带保底）：一次生成全部问题，像ta平时聊天那样问
  onProgress?.(0, sample.length, '替你出题…');
  const uname = app.userProfile?.name?.trim() || 'ta';
  const numbered = sample.map((m, i) => `${i + 1}. ${String(m.content).slice(0, 200)}`).join('\n');
  const qr = await sysAiComplete({
    system:
      `下面是「${role.name}」记忆库里的 ${sample.length} 条记忆。请替${uname}给每条出一个平时聊天会自然问出的问题——` +
      '这个问题应该能勾起对应那条记忆(可以提到里面的人名、事物，但不要整句照抄记忆原文)。' +
      `只输出一个 JSON 字符串数组，长度 ${sample.length}，第 i 个问题对应第 i 条记忆。不要任何其他文字。`,
    messages: [{ role: 'user', content: numbered }],
    maxTokens: 800,
    purpose: 'sys-inspect-background',
  }, { timeoutMs: 45000 }); // 一〇五批：便宜/免费保底通道出10道题常超20秒，放宽到45秒别冤枉它
  if (!qr) return { error: `出题没成功——${sysAiLastFailNote() || '系统AI和保底通道都没响应（设置→系统AI 看看）'}` };
  // 二六〇批·探子P4：出题这笔以前不入账——补记(fold/distill等全层都记，这里是漏网)
  if (qr.usage) useAppStore.getState().addRelayTokenUsage(qr.usage, roleId);
  let questions: string[] = [];
  try {
    const m = qr.text.match(/\[[\s\S]*\]/);
    const arr = m ? JSON.parse(m[0]) : [];
    questions = Array.isArray(arr) ? arr.map((x: any) => String(x || '').trim()).filter(Boolean) : [];
  } catch { /* 下面按长度判 */ }
  if (questions.length < Math.min(4, sample.length)) return { error: '出题没成功（模型没按格式回），再点一次试试' };
  const n = Math.min(questions.length, sample.length);

  // ③ 逐题跑聊天真实同款检索线，看目标记忆有没有被找回
  const cooldownSnap = surfaceCooldownSnapshot(roleId); // 体检不打乱正常聊天的浮现节奏
  const items: CheckupItem[] = [];
  try {
    for (let i = 0; i < n; i++) {
      onProgress?.(i, n, `第 ${i + 1}/${n} 问检索中…`);
      const q = questions[i];
      const expected = String(sample[i].content);
      let got: string[] = [];
      let usedOmbre = false;
      // name开着 Ombre 时，聊天召回走 Ombre+新鲜度浮现线——体检也走同一条路，测的才是真实情况
      if (roleId === 'companion' && app.companionUseOmbre) {
        try {
          const r = await fetch('/api/ombre/recall', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query: q, sessionId: `companion-${roleId}`, maxNotes: 3 }),
            signal: AbortSignal.timeout(9000),
          });
          if (r.ok) {
            const d = await r.json();
            got = Array.isArray(d?.memories) ? d.memories.map((c: any) => String(c)) : [];
            try { got = got.concat(await retrieveFreshBaseline(roleId, coreSet, got, 4)); } catch { /* 浮现线失败不拦 */ }
            usedOmbre = true;
          }
        } catch { /* Ombre 不可用 → 回退 Supabase 线，和聊天一致 */ }
      }
      if (!usedOmbre) {
        got = await retrieveRelevantMemories(roleId, q, coreSet, {
          rerank: (cands, ut) => semanticPickMemories(role, ut, cands),
          vectorPool: fetchVectorPool(roleId, q).catch(() => []),
          graphRecall: app.memoryGraphRecall,
          episodic: false, // 体检要逐条比对，关掉"合成一件事"的呈现层(不影响选取逻辑)
        }).catch(() => []);
      }
      const key = expected.replace(/\s+/g, '').slice(0, 60);
      const hit = got.some((s) => String(s).replace(/\s+/g, '').includes(key));
      items.push({ question: q, expected: expected.slice(0, 120), hit, via: hit ? (usedOmbre ? 'Ombre召回' : '检索线找回') : '没找回来' });
    }
  } finally {
    surfaceCooldownRestore(roleId, cooldownSnap);
  }
  const hits = items.filter((x) => x.hit).length;
  const result: CheckupResult = { at: Date.now(), roleId, hits, total: items.length, items, note: pool.length < 10 ? `记忆池仅${pool.length}条` : undefined };
  try { localStorage.setItem(`memory-checkup:${roleId}`, JSON.stringify(result)); } catch { /* 存不了就只看这次 */ }
  return result;
}

// ══ 记忆召回预演·指定话题透视（第一八四〇批）══
// 与九十九批体检互补：体检=随机抽样打命中率总分；预演=你指定名字/事情，把「TA这轮真会收到的
// 资料包」原样摊开看——几条、哪条是定义、哪条是降位的失忆日记、命中行的摘录窗切在哪。
// 全程走【聊天真实同款】管线（Ombre分支/向量池/语义哨兵/关键词线/一六二〇预算/一四九〇排序），
// 零LLM调用零额度；浮现冷却先快照后恢复，对聊天零副作用；只读记忆库，零写入。
export interface RecallPreviewLine {
  /** 注入形态（正式聊天里就是这段字进模型；1109 起整条，不再截窗） */ text: string;
  /** 记忆全文（点开看） */ full: string;
  /** 点名轮直接命中话题词（一六二〇；仅展示标记，不再改变注入长度） */ hot: boolean;
  /** 直接命中话题词 */ directHit: boolean;
  /** 定义性事实（一四九〇保底席对象） */ definitional: boolean;
  /** 失忆自述/知识缺口（一四九〇降位对象；仍在包里=全库只有它，会标待确认） */ failureNote: boolean;
  /** 来自Ombre语义候选 */ fromOmbre: boolean;
}
export interface RecallPreviewResult {
  at: number; roleId: string; input: string;
  /** 实际用于检索的问句（代词/跟话补全后） */ qtext: string;
  terms: string[]; namedRecall: boolean; recallWide: boolean;
  /** 本轮注入预算：点名/追忆=9，普通轮按主库证据量=2或4 */ budget: number;
  /** explicit=显式点名外框（记得/想起/忘），normal=常规记忆框 */ frame: 'explicit' | 'normal';
  ombreTried: boolean; ombreGot: number;
  lines: RecallPreviewLine[];
  totalChars: number; elapsedMs: number;
}

export async function runRecallPreview(roleId: string, rawText: string): Promise<RecallPreviewResult | { error: string }> {
  const app = useAppStore.getState();
  const role = app.roles.find((r) => r.id === roleId);
  if (!role) return { error: '没找到这个角色' };
  const text = String(rawText || '').trim();
  if (!text) return { error: '先输入想问的名字或事情' };
  const started = Date.now();
  const qtext = composeMemoryRecallQuery(text);
  // 与发送路同源三闸：namedRecall（显式外框）/recallWide（预算加宽）/hot词表（命中标记）。
  const rawTerms = archiveRecallTerms(text);
  const namedRecall = /记得|想起|忘了|忘记/.test(text) && rawTerms.length > 0;
  const recallWide = (namedRecall || refersPastMemory(text)) && rawTerms.length > 0;
  const evidenceRecall = isRecallAnswerEvidenceRequest(text);
  const dailyProfile = resolveDailyMemoryProfile(role, isGameAssistantRole(role) ? 'game' : activeClaudeRotationProfileName(role));
  const hotTerms = rawTerms.filter((t) => t.length >= 2).map((t) => t.normalize('NFKC').toLowerCase());
  // Ombre分支与聊天同门槛同参数（name+开关开）；失败静默回退主库，与聊天一致。
  const ombreTried = roleId === 'companion' && app.companionUseOmbre;
  const ombreMems: string[] = [];
  if (ombreTried) {
    try {
      const r = await fetch('/api/ombre/recall', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: qtext, sessionId: `companion-${roleId}`, maxNotes: recallWide ? 3 : 2 }),
        signal: AbortSignal.timeout(4500),
      });
      if (r.ok) {
        const d = await r.json();
        const seen = new Set<string>();
        for (const c of (Array.isArray(d?.memories) ? d.memories : [])) {
          const clean = stripGenericStageDirections(String(c || '').trim());
          const fp = clean.replace(/\s+/g, '').replace(/[，。！？、,.!?；;：:~～\-—…]+$/u, '');
          if (!clean || !fp || seen.has(fp)) continue;
          seen.add(fp);
          ombreMems.push(clean);
          if (ombreMems.length >= (recallWide ? 3 : 2)) break;
        }
      }
    } catch { /* Ombre不可用→回退本地检索，与聊天一致 */ }
  }
  const coreSet = new Set<string>(await fetchCoreMemories(roleId, app.memoryHighImportance || 7, 12).catch(() => [] as string[]));
  const cooldownSnap = surfaceCooldownSnapshot(roleId); // 预演不打乱正常聊天的浮现节奏
  let primaryMems: string[] = [];
  try {
    primaryMems = await retrieveRelevantMemories(roleId, qtext, coreSet, {
      rerank: ombreMems.length ? undefined : (cands, ut, signal) => semanticPickMemories(role, ut, cands, signal),
      vectorPool: ombreMems.length ? [] : (signal) => fetchVectorPool(roleId, qtext, 6000, signal),
      graphRecall: app.memoryGraphRecall,
      episodic: app.memoryEpisodes,
      preserveWholeEntries: !recallWide && !evidenceRecall,
      deadlineAt: started + 6400,
    }).catch(() => [] as string[]);
  } finally {
    surfaceCooldownRestore(roleId, cooldownSnap);
  }
  // 组装口径与发送路逐字同源：主库前4→Ombre前2→主库余→Ombre余；指纹去重；每条整条，不截半条。
  // 先保留候选再判定直接命中，保证预演展示的预算与正式发送同源。
  const candidateLines: RecallPreviewLine[] = [];
  const seenFp = new Set<string>();
  const ombreSet = new Set(ombreMems);
  let episodeTaken = false; // 1016 第3批：整篇情节不截断，每轮最多 1 篇
  for (const c of [...primaryMems.slice(0, 4), ...ombreMems.slice(0, 2), ...primaryMems.slice(4), ...ombreMems.slice(2)]) {
    const stripped = stripGenericStageDirections(String(c || '').trim());
    const clean = hasMemoryProvenanceLabel(stripped)
      ? stripped
      : formatMemoryWithProvenance(stripped, { sourceKind: 'ombre' });
    const fp = clean.replace(/\s+/g, '').replace(/[，。！？、,.!?；;：:~～\-—…]+$/u, '');
    if (!clean || !fp || seenFp.has(fp)) continue;
    seenFp.add(fp);
    const normalized = clean.normalize('NFKC').toLowerCase();
    const directHit = hotTerms.some((t) => normalized.includes(t));
    const hot = recallWide && hotTerms.length > 0 && directHit;
    const episodeLine = clean.includes('〔情节〕');
    if (episodeLine && episodeTaken) continue;
    if (episodeLine) episodeTaken = true;
    candidateLines.push({
      text: episodeLine || recallWide || evidenceRecall ? clean : withDailyMemoryTime(clean),
      full: clean,
      hot,
      directHit,
      definitional: isDefinitionalMemory(clean, rawTerms),
      failureNote: isRecallFailureMemory(clean),
      fromOmbre: ombreSet.has(String(c || '')),
    });
    if (candidateLines.length >= (recallWide ? 9 : 6)) break;
  }
  const shortLowSignal = !recallWide
    && Array.from(text).length <= 48
    && !dynamicMemoryDirectHit(text, candidateLines.map((line) => line.text).join('\n'));
  const budget = memoryInjectionLimit(recallWide, primaryMems.length, shortLowSignal);
  const selectedLines = recallWide || evidenceRecall ? candidateLines.slice(0, budget)
    : candidateLines.slice(0, budget).slice(0, dailyProfile.ambientMemoryLines);
  const packedLines = new Set(selectDailyMemoryLines(selectedLines.map((line) => `- ${line.text}`), dailyProfile.dailyMemoryChars,
    DAILY_MEMORY_FRAME_CHARS, recallWide || evidenceRecall));
  const lines = selectedLines.filter((line) => packedLines.has(`- ${line.text}`));

  // 空包时补一发只读探针分辨两者——接入密钥缺失/网络断时 db-proxy 全程 403，
  // 检索层把错误吞成空数组，这里必须把真相亮出来。
  if (!lines.length && (dailyProfile.dailyMemoryChars > 0 || recallWide || evidenceRecall)) {
    try {
      const probe = await supabase.from('companion_memory').select('id').eq('ai_id', roleId).limit(1);
      if (probe.error) {
        const why = String(probe.error.message || (probe.error as any).details || (probe.error as any).code || '').slice(0, 60);
        return { error: `记忆库没查成${why ? `（${why}）` : ''}——这不是「没记忆」，是「没查成」；先去系统体检看看接入密钥，再回来预演` };
      }
    } catch (e: any) {
      return { error: `记忆库连不上（${String(e?.message || e).slice(0, 60)}）——这不是「没记忆」，是「没查成」` };
    }
  }
  return {
    at: Date.now(), roleId, input: text, qtext,
    terms: rawTerms, namedRecall, recallWide, budget,
    frame: namedRecall ? 'explicit' : 'normal',
    ombreTried, ombreGot: ombreMems.length,
    lines,
    totalChars: lines.reduce((n, l) => n + l.text.length, 0),
    elapsedMs: Date.now() - started,
  };
}
