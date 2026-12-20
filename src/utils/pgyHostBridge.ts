// 新旧双壳无损切换 · 真实状态与全量业务桥接层（Phase 1 Dual-Shell Host Bridge）
// 100% 复用唯一真实的 useAppStore / useChatStore / useRoamStore / useQuotaBadge / TTS / 备份 / 权威消除与记忆同步，零第二套存储。
import { useAppStore, type UiShellMode } from '../stores/appStore';
import { buildRoleSystemPrompt, conversationKeyFor, privateReplyPendingFor, streamKey, useChatStore } from '../stores/chatStore';
import { useRoamStore } from '../stores/roamStore';
import type { QuotaBadge } from '../components/chat/useQuotaBadge';
import { bjDayKey } from './bjTime';
import { boardMemory } from './memoryService';
import { generateModuleEntry, resolveRoleCreativeConn } from './summaryGen';
import { buildRoleIdentityForFeature } from './identityWorldbook';
import { chatBackupNow, chatBackupRestore, chatBackupStatus } from './chatBackup';
import { noteFreshExperience } from './freshExperience';
import {
  ABYSSAL_MAIN_TABS,
  ALL_SUBPAGE_ROUTES,
  buildAbyssalBlobHtml,
  buildProactiveOctopusSilentPrompt,
  isAllowedAbyssalStageUrl,
  isHiddenOctopusPrompt,
  normalizeBridgeRoute,
  normalizeOctopusTouch,
  splitVisibleAndHeart,
  summarizeOctopusTouches,
  type NormalizedOctopusTouch,
  type OctopusTouchEvent,
} from './pgyHostBridgeCore';
import { pickSpeechConnection, transcribeCallSegment } from './voiceCall/transcribe';
import { settingsCloudBackupNow, settingsCloudRestoreNow, settingsCloudStatus } from './settingsCloudBackup';
import { supabase } from './supabase';
import { TTS_VOICES, ttsPreview, ttsSpeak, ttsStop } from './tts';
import { parseModelId } from './modelGrouping';
import { buildRoleModelSelectionEdit, effectiveRoleModel } from './roleChannelSwitch';
import { effectiveTtsProfiles, selectedTtsProfile } from './ttsProfiles';
import { editClaudeRotationProfile, resolveClaudeRotationProfile, type ClaudeRotationProfileName } from './claudeRotationProfiles';
import { syncRoleMemorySettings } from './roleMemorySettingsSync';
import { extractInnerVoicePreservingArtifacts } from './innerVoice';
import { messageTokenLabel, type MessageTokenLabel } from './messageTokenLabel';
import { splitRoleBubbles, type RoleBubbleMode } from './splitBubbles';
import { propagateBarkKeyToServer } from './barkKeyPropagate';
import { pushMemoriesToOmbre } from './ombreSync';
import { readStoragePersistState, requestPersistentStorage } from './storagePersist';

export { ABYSSAL_MAIN_TABS, ALL_SUBPAGE_ROUTES, buildAbyssalBlobHtml, isAllowedAbyssalStageUrl, normalizeBridgeRoute, splitVisibleAndHeart, type OctopusTouchEvent };

export interface PgyBridgeMessageView {
  id: string;
  role: 'user' | 'assistant' | 'system';
  aiId?: string;
  roomId?: string;
  rawContent: string;
  text: string;
  segments?: string[];
  heart: string;
  images?: string[];
  timestamp: number;
  isSystem?: boolean;
  truncated?: boolean;
  usage?: unknown;
  tokenLabel?: MessageTokenLabel | null;
}

export interface PgyBridgeSnapshot {
  uiShellMode: UiShellMode;
  currentPage: string;
  currentAiId: string;
  currentRoomId: string | null;
  userProfile: { name: string; avatar: string; bio?: string };
  avatar?: { user?: string; assistant?: string };
  userAvatar?: string;
  assistantAvatarFallback?: string;
  roles: ReadonlyArray<any>;
  rooms: ReadonlyArray<any>;
  activeRole: any | null;
  activeRoom: any | null;
  darkMode: 'light' | 'dark';
  motionEffects: boolean;
  showThinking: boolean;
  innerVoiceEnabled: boolean;
  bubbleMode: RoleBubbleMode;
  stickerSwitches: {
    pixelStickerOn: boolean;
    stickerOn: boolean;
  };
  ttsEnabled: boolean;
  ttsSpeed: number;
  ttsProfiles: ReadonlyArray<any>;
  activeTtsProfile: any | null;
  apiConnections: ReadonlyArray<any>;
  subscriptionService: any;
  memorySettings: {
    singleSummaryBudget: number;
    batchSummaryBudget: number;
    startupOmbreLimit: number;
    startupMemoryLimit: number;
    startupSessionLogLimit: number;
    handoffSummaryChars: number;
  };
  todayTokens: number;
  tokenDaily: Record<string, Record<string, { input: number; output: number; cacheRead: number; cacheCreate: number }>>;
  cumulativeTokens: Record<string, number>;
  quotaBadge: QuotaBadge | null;
  activeModelInfo: {
    line: string;
    shortModel: string;
    effortLabel: string;
    badgeText: string;
    rawModelId: string;
  };
  safeArea: { top: number; bottom: number };
  isConnected: boolean;
  messages: PgyBridgeMessageView[];
  historyReady: boolean;
  historyHasEarlier: boolean;
  stream: {
    active: boolean;
    content: string;
    text: string;
    segments?: string[];
    heart: string;
    thinking: string;
    statusText: string;
    messageId?: string;
  };
  liveFlow: unknown;
  roam: {
    roamActive: boolean;
    roamStartPending: boolean;
    roamAiId: string | null;
    roamInterval: number;
    roamDuration: number | null;
    roamCountdown: number;
    roamTotal: number;
    roamStartTs: number | null;
    roamBudget: unknown;
    roamWaitingReason: string | null;
    roamLog: string[];
    roamCanMessage: boolean;
    roamTheme: string;
    activeSessions: ReadonlyArray<any>;
  };
  pendingOctopusTouches: number;
}

export interface PgyHostBridgeCallbacks {
  onOpenOverlayRoute: (route: string, payload?: Record<string, unknown>) => void;
  onOpenStandaloneStage: (url: string, title?: string) => void;
  onCloseOverlay: () => void;
  onOpenVoiceCall: (aiId?: string) => void;
  onOpenManualCompact: (aiId?: string) => void;
  onStagePainted?: (info: { ready: boolean; err?: string }) => void;
  getSafeArea?: () => { top: number; bottom: number };
  onOctopusTouchLogged?: (evt: NormalizedOctopusTouch, buffer: ReadonlyArray<NormalizedOctopusTouch>) => void;
}

export function createPgyHostBridge(callbacks: PgyHostBridgeCallbacks) {
  const octopusBuffer: NormalizedOctopusTouch[] = [];
  let octopusProactiveTimer: ReturnType<typeof setTimeout> | null = null;

  function syncOctopusFreshNote(aiId: string) {
    if (!aiId) return;
    try {
      const k = `fresh-exp-${aiId}`;
      const raw = JSON.parse(localStorage.getItem(k) || 'null');
      const arr = Array.isArray(raw) ? raw.filter((x: any) => x && typeof x.text === 'string' && !x.text.startsWith('刚才ta在')) : [];
      localStorage.setItem(k, JSON.stringify(arr));
      if (octopusBuffer.length > 0) {
        noteFreshExperience(aiId, summarizeOctopusTouches(octopusBuffer));
      }
    } catch { /* ignore storage errors */ }
  }
  let hostQuotaBadge: QuotaBadge | null = null;
  const manualListeners = new Set<() => void>();

  function emitManual() {
    manualListeners.forEach((fn) => {
      try { fn(); } catch { /* isolate */ }
    });
  }

  function resolveRoleModelDisplay(app: any, role: any): {
    line: string;
    shortModel: string;
    effortLabel: string;
    badgeText: string;
    rawModelId: string;
  } {
    const conns: any[] = Array.isArray(app?.apiConnections) ? app.apiConnections : [];
    const isSubA = !role || role.transportMode === 'A';
    const conn = !isSubA ? conns.find((c) => c.id === role?.connectionId) : null;
    const rawId = role ? effectiveRoleModel(role, conns).trim() : '';
    const parsed = rawId ? parseModelId(rawId) : null;
    const isGpt = parsed?.vendor === 'openai' || /^(?:gpt|o\d|codex|chatgpt)/i.test(rawId);
    const isClaude = parsed?.vendor === 'claude' || /^(?:claude|opus|sonnet|haiku|fable|default|best)/i.test(rawId);
    const line = isGpt ? 'GPT' : isClaude ? 'Claude' : (conn?.name || parsed?.vendorTag || 'API');
    let shortModel = parsed?.displayName
      ? parsed.displayName.replace(/^Anthropic\s+/i, '').replace(/^Claude\s+/i, '').replace(/^OpenAI\s+/i, '').trim()
      : rawId;
    if (rawId === 'default') shortModel = '套餐默认';
    else if (rawId === 'best') shortModel = '最高能力';
    if (!shortModel) shortModel = '未选择模型';
    const effortRaw = isGpt ? role?.gptReasoningEffort : role?.claudeReasoningEffort;
    const effortLabel = effortRaw === 'xhigh'
      ? '额外高'
      : (effortRaw === 'high' || effortRaw === 'max')
        ? '高'
        : (effortRaw === 'low' || effortRaw === 'minimal')
          ? '低'
          : effortRaw === 'medium'
            ? '中'
            : (isGpt ? '自动' : '默认');
    return {
      line,
      shortModel,
      effortLabel,
      badgeText: `${line} · ${shortModel} · ${effortLabel}`,
      rawModelId: rawId,
    };
  }

  function hideTriggeredSilentMessage(aiId: string, promptText: string) {
    try {
      const chatState = useChatStore.getState();
      const appState = useAppStore.getState();
      const hidden = new Set(appState.hiddenMsgIds || []);
      const candidates = chatState.messages.filter(
        (m) => m.role === 'user' && !m.roomId && (m.aiId || 'companion') === aiId && (m.content === promptText || isHiddenOctopusPrompt(m.content)),
      );
      for (const c of candidates) {
        if (!hidden.has(c.id)) {
          appState.toggleHideMsg(c.id);
        }
      }
    } catch { /* ignore */ }
  }

  function buildSnapshot(): PgyBridgeSnapshot {
    const app = useAppStore.getState();
    const chat = useChatStore.getState();
    const roam = useRoamStore.getState();
    const aiId = app.currentAiId || 'companion';
    const roomId = app.currentRoomId || null;
    const convKey = roomId ? `room:${roomId}` : aiId;
    const sKey = streamKey(aiId, roomId);
    const slot = chat.streams[sKey];

    const activeRole = (app.roles || []).find((r) => r.id === aiId) || null;
    const activeRoom = roomId ? (app.rooms || []).find((r) => r.id === roomId) || null : null;
    const innerVoiceEnabled = !!(activeRole as any)?.innerVoiceEnabled;
    const bubbleMode: RoleBubbleMode = (activeRole as any)?.bubbleMode === 'long' ? 'long' : 'short';
    const quotaModeKey: ClaudeRotationProfileName =
      (activeRole as any)?.quotaMode === 'light' || (activeRole as any)?.quotaMode === 'game' || (activeRole as any)?.quotaMode === 'minimal'
        ? (activeRole as any).quotaMode
        : 'normal';
    let stickerOn = true;
    let pixelStickerOn = quotaModeKey !== 'game';
    try {
      if (activeRole) {
        const rotProf = resolveClaudeRotationProfile(activeRole as any, quotaModeKey);
        stickerOn = rotProf?.stickerMenuOff !== true;
      }
      if (typeof localStorage !== 'undefined') {
        const rawPix = localStorage.getItem(`pgy_pixel_sticker_on:${aiId}:${quotaModeKey}`);
        if (rawPix === '0') pixelStickerOn = false;
        else if (rawPix === '1') pixelStickerOn = true;
      }
    } catch { /* ignore */ }

    const extractAssistantBodyAndHeart = (rawText: string, explicitInnerVoice?: unknown): { text: string; heart: string } => {
      const p1 = splitVisibleAndHeart(rawText);
      const p2 = extractInnerVoicePreservingArtifacts(p1.text);
      const explicitIv = typeof explicitInnerVoice === 'string' ? explicitInnerVoice.trim() : '';
      const uniqHearts: string[] = [];
      for (const h of [explicitIv, p1.heart, p2.innerVoice]) {
        const clean = String(h || '').trim();
        if (clean && !uniqHearts.includes(clean)) uniqHearts.push(clean);
      }
      return {
        text: p2.content || p1.text,
        heart: uniqHearts.join(' · '),
      };
    };

    const hiddenSet = new Set<string>(app.hiddenMsgIds || []);
    const convMsgs = chat.messages.filter((m) =>
      (roomId ? m.roomId === roomId : (!m.roomId && (m.aiId || 'companion') === aiId)) &&
      !hiddenSet.has(m.id) &&
      !(m as any).hidden &&
      !isHiddenOctopusPrompt(m.content),
    );
    const mappedMsgs: PgyBridgeMessageView[] = convMsgs.slice(-160).map((m) => {
      const parsed = m.role === 'assistant'
        ? extractAssistantBodyAndHeart(m.content, (m as any).innerVoice)
        : { text: String(m.content || ''), heart: '' };
      const segs = m.role === 'assistant' && !m.isSystem
        ? splitRoleBubbles(parsed.text, bubbleMode, false)
        : (parsed.text ? [parsed.text] : []);
      return {
        id: m.id,
        role: m.role,
        aiId: m.aiId,
        roomId: m.roomId,
        rawContent: m.content,
        text: parsed.text,
        segments: segs.length ? segs : (parsed.text ? [parsed.text] : []),
        heart: parsed.heart,
        tokenLabel: m.role === 'assistant' && !m.isSystem ? messageTokenLabel(m) : null,
        images: m.images,
        timestamp: m.timestamp,
        isSystem: m.isSystem,
        truncated: m.truncated,
        usage: (m as any).usage,
      };
    });

    const streamRaw = String(slot?.content || '');
    const streamParsed = (streamRaw || (slot as any)?.innerVoice)
      ? extractAssistantBodyAndHeart(streamRaw, (slot as any)?.innerVoice)
      : { text: '', heart: '' };
    const streamSegs = streamParsed.text ? splitRoleBubbles(streamParsed.text, bubbleMode, true) : [];

    const todayKey = bjDayKey();
    const tokenDaily = app.tokenDaily || {};
    const dayTotOf = (id: string) => {
      const c = tokenDaily?.[id]?.[todayKey];
      return c ? c.input + c.output + c.cacheRead + c.cacheCreate : 0;
    };
    const todayTokens = roomId
      ? (activeRoom?.memberIds || []).reduce((acc: number, id: string) => acc + dayTotOf(id), 0)
      : dayTotOf(aiId);

    const ttsProfiles = effectiveTtsProfiles(app as any);
    const activeTtsProfile = activeRole ? selectedTtsProfile(app as any, (activeRole as any).ttsProfileId) : null;
    const activeModelInfo = resolveRoleModelDisplay(app, activeRole);
    const safeArea = callbacks.getSafeArea ? callbacks.getSafeArea() : { top: 0, bottom: 0 };
    const enrichedRoles = (app.roles || []).map((r: any) => {
      const rm = resolveRoleModelDisplay(app, r);
      return { ...r, resolvedLine: rm.line, resolvedShortModel: rm.shortModel };
    });

    return {
      uiShellMode: app.uiShellMode || 'abyssal_v2',
      currentPage: app.currentPage,
      currentAiId: aiId,
      currentRoomId: roomId,
      userProfile: app.userProfile || { name: '', avatar: '' },
      avatar: app.avatar || { user: '', assistant: '' },
      userAvatar: String(app.userProfile?.avatar || app.avatar?.user || '').trim(),
      assistantAvatarFallback: String(app.avatar?.assistant || '').trim(),
      roles: enrichedRoles,
      rooms: app.rooms || [],
      activeRole,
      activeRoom,
      darkMode: app.darkMode,
      motionEffects: app.motionEffects,
      showThinking: app.showThinking,
      innerVoiceEnabled,
      bubbleMode,
      stickerSwitches: {
        pixelStickerOn,
        stickerOn,
      },
      ttsEnabled: app.ttsEnabled,
      ttsSpeed: app.ttsSpeed,
      ttsProfiles,
      activeTtsProfile,
      apiConnections: app.apiConnections || [],
      subscriptionService: app.subscriptionService,
      memorySettings: {
        singleSummaryBudget: app.singleSummaryBudget,
        batchSummaryBudget: app.batchSummaryBudget,
        startupOmbreLimit: app.startupOmbreLimit,
        startupMemoryLimit: app.startupMemoryLimit,
        startupSessionLogLimit: app.startupSessionLogLimit,
        handoffSummaryChars: app.handoffSummaryChars,
      },
      todayTokens,
      tokenDaily,
      cumulativeTokens: app.cumulativeTokens || {},
      quotaBadge: hostQuotaBadge,
      activeModelInfo,
      safeArea,
      isConnected: chat.isConnected,
      messages: mappedMsgs,
      historyReady: !!chat.historyReady[convKey],
      historyHasEarlier: !!chat.historyHasEarlier[convKey],
      stream: {
        active: !!slot,
        content: streamRaw,
        text: streamParsed.text,
        segments: streamSegs,
        heart: streamParsed.heart,
        thinking: String((slot as any)?.thinking || ''),
        statusText: String((slot as any)?.statusText || ''),
        messageId: slot?.messageId ?? undefined,
      },
      liveFlow: chat.liveFlow?.[sKey] || null,
      roam: {
        roamActive: roam.roamActive,
        roamStartPending: roam.roamStartPending,
        roamAiId: roam.roamAiId,
        roamInterval: roam.roamInterval,
        roamDuration: roam.roamDuration,
        roamCountdown: roam.roamCountdown,
        roamTotal: roam.roamTotal,
        roamStartTs: roam.roamStartTs,
        roamBudget: roam.roamBudget,
        roamWaitingReason: roam.roamWaitingReason,
        roamLog: roam.roamLog || [],
        roamCanMessage: roam.roamCanMessage,
        roamTheme: roam.roamTheme,
        activeSessions: roam.activeSessions || [],
      },
      pendingOctopusTouches: octopusBuffer.length,
      barkKey: app.barkKey || '',
      autoNightMode: !!app.autoNightMode,
      autoNightStartMinute: typeof app.autoNightStartMinute === 'number' ? app.autoNightStartMinute : 1380,
      autoNightEndMinute: typeof app.autoNightEndMinute === 'number' ? app.autoNightEndMinute : 420,
      timeAmbient: !!app.timeAmbient,
      globalFontSize: app.globalFontSize || 15,
      chatFontSize: app.chatFontSize || 15,
      avatarSize: app.avatarSize || 36,
      spaceCardAlpha: typeof app.spaceCardMixPct === 'number' ? app.spaceCardMixPct : 0.52,
      spaceCardMixPct: typeof app.spaceCardMixPct === 'number' ? app.spaceCardMixPct : 0.52,
      spaceCardBlurPx: typeof app.spaceCardBlurPx === 'number' ? app.spaceCardBlurPx : 18,
      systemAiConnectionId: app.systemAiConnectionId || '',
      systemAiPatienceSec: typeof app.systemAiPatienceSec === 'number' ? app.systemAiPatienceSec : 25,
      rechargeLinks: app.rechargeLinks || [],
      imageService: app.imageService || { connectionId: '', baseUrl: '', apiKey: '', model: '' },
      memoryFoldThreshold: app.memoryFoldThreshold || 80,
      memoryFoldBatch: app.memoryFoldBatch || 20,
      pinLockEnabled: !!(app as any).pinLockEnabled,
      chatBackupEnabled: !!(app as any).chatBackupEnabled,
      settingsCloudBackupEnabled: (app as any).settingsCloudBackupEnabled !== false,
    } as PgyBridgeSnapshot & Record<string, any>;
  }

  return {
    version: '1.1.0-abyssal-bridge',
    supabase,
    TTS_VOICES,
    getSnapshot: buildSnapshot,

    setHostQuotaBadge(next: QuotaBadge | null) {
      hostQuotaBadge = next;
      emitManual();
    },

    subscribe(listener: (snap: PgyBridgeSnapshot) => void): () => void {
      let rafId: number | null = null;
      const scheduleEmit = () => {
        if (rafId !== null) return;
        const run = () => {
          rafId = null;
          try { listener(buildSnapshot()); } catch { /* isolate subscriber errors */ }
        };
        if (typeof requestAnimationFrame === 'function') rafId = requestAnimationFrame(run);
        else rafId = setTimeout(run, 16) as unknown as number;
      };
      const u1 = useAppStore.subscribe(scheduleEmit);
      const u2 = useChatStore.subscribe(scheduleEmit);
      const u3 = useRoamStore.subscribe(scheduleEmit);
      manualListeners.add(scheduleEmit);
      return () => {
        u1(); u2(); u3();
        manualListeners.delete(scheduleEmit);
        if (rafId !== null) {
          if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
          else clearTimeout(rafId);
        }
      };
    },

    // ── 双壳无损切换与全量路由（44 个空间模块 + 10 个核心非注册表入口） ──
    notifyStagePainted(info: { ready: boolean; err?: string }) {
      callbacks.onStagePainted?.(info);
    },

    getSafeArea() {
      return callbacks.getSafeArea ? callbacks.getSafeArea() : { top: 0, bottom: 0 };
    },

    switchShell(mode: UiShellMode) {
      const next: UiShellMode = mode === 'abyssal_v2' ? 'abyssal_v2' : 'classic_v1';
      callbacks.onCloseOverlay();
      const appNow = useAppStore.getState();
      if (next === 'classic_v1' && !(ABYSSAL_MAIN_TABS as readonly string[]).includes(appNow.currentPage)) {
        appNow.setPage('chat');
      }
      appNow.setUiShellMode(next);
    },

    openStandaloneStage(url: string, title?: string) {
      if (!isAllowedAbyssalStageUrl(url)) return;
      callbacks.onOpenStandaloneStage(url.trim(), title);
    },

    openRoute(rawRoute: string, payload?: Record<string, unknown>) {
      if (!rawRoute) return;
      if (rawRoute.includes('switch-shell/classic') || rawRoute === 'classic_v1') {
        this.switchShell('classic_v1');
        return;
      }
      if (rawRoute.includes('switch-shell/abyssal') || rawRoute === 'abyssal_v2') {
        this.switchShell('abyssal_v2');
        return;
      }
      if (rawRoute === 'voice-call' || rawRoute === '/voice-call') {
        callbacks.onOpenVoiceCall(typeof payload?.aiId === 'string' ? payload.aiId : undefined);
        return;
      }
      if (rawRoute === 'manual-compact' || rawRoute === '/manual-compact') {
        callbacks.onOpenManualCompact(typeof payload?.aiId === 'string' ? payload.aiId : undefined);
        return;
      }
      if (typeof payload?.standaloneUrl === 'string' && payload.standaloneUrl) {
        if (isAllowedAbyssalStageUrl(payload.standaloneUrl)) {
          callbacks.onOpenStandaloneStage(payload.standaloneUrl.trim(), typeof payload.title === 'string' ? payload.title : undefined);
        }
        return;
      }
      const norm = normalizeBridgeRoute(rawRoute, typeof payload?.featureId === 'string' ? payload.featureId : undefined);
      if (norm === 'settings') {
        callbacks.onOpenOverlayRoute('settings', payload);
        return;
      }
      if ((ABYSSAL_MAIN_TABS as readonly string[]).includes(norm)) {
        callbacks.onOpenOverlayRoute(norm, payload);
        return;
      }
      callbacks.onOpenOverlayRoute(norm || rawRoute, payload);
    },

    closeOverlay() {
      callbacks.onCloseOverlay();
    },

    // ── 角色与群聊切换 ──
    selectRole(aiId: string) {
      if (!aiId) return;
      const app = useAppStore.getState();
      app.setCurrentRoom(null);
      app.setCurrentAiId(aiId);
      void useChatStore.getState().ensureConversationHistory(aiId, null);
    },

    selectRoom(roomId: string | null) {
      const app = useAppStore.getState();
      app.setCurrentRoom(roomId);
      if (roomId) void useChatStore.getState().ensureConversationHistory(app.currentAiId, roomId);
    },

    loadEarlierHistory() {
      const app = useAppStore.getState();
      return useChatStore.getState().loadEarlierHistory(app.currentAiId, app.currentRoomId);
    },

    // ── 聊天全套核心操作（100% 走真实发送事务与权威消除） ──
    sendMessage(text: string, images?: string[], opts?: { quoteText?: string }) {
      const app = useAppStore.getState();
      const chat = useChatStore.getState();
      const prefix = opts?.quoteText ? `> ${String(opts.quoteText).trim().replace(/\n/g, '\n> ')}\n\n` : '';
      const fullText = `${prefix}${String(text || '')}`;
      if (!fullText.trim() && !(images && images.length)) {
        chat.queueSilent('', app.currentRoomId || undefined, app.currentAiId);
        return;
      }
      if (octopusProactiveTimer) {
        clearTimeout(octopusProactiveTimer);
        octopusProactiveTimer = null;
      }
      if (octopusBuffer.length > 0 && !app.currentRoomId) {
        syncOctopusFreshNote(app.currentAiId);
        octopusBuffer.splice(0, octopusBuffer.length);
      }
      if (app.currentRoomId) {
        chat.queueGroupSend(app.currentRoomId, fullText, images);
      } else {
        chat.queueSend(fullText, images, app.currentAiId);
      }
    },

    stopGeneration() {
      const app = useAppStore.getState();
      useChatStore.getState().interrupt(streamKey(app.currentAiId, app.currentRoomId));
    },

    forceUnstick() {
      useChatStore.getState().forceUnstick();
    },

    async editMessage(messageId: string, newContent: string) {
      return useChatStore.getState().editMessage(messageId, newContent);
    },

    async deleteMessages(messageIds: string[]) {
      const chat = useChatStore.getState();
      const results = [];
      for (const id of messageIds) {
        if (id) results.push(await chat.deleteMessage(id));
      }
      return results;
    },

    async rollbackTo(messageId: string) {
      return useChatStore.getState().rollbackTo(messageId);
    },

    async regenerateAssistantMessage(assistantMessageId?: string) {
      const app = useAppStore.getState();
      const chat = useChatStore.getState();
      const aiId = app.currentAiId;
      const roomId = app.currentRoomId;
      const convMsgs = chat.messages.filter((m) =>
        roomId ? m.roomId === roomId : (!m.roomId && (m.aiId || 'companion') === aiId),
      );
      const target = assistantMessageId
        ? convMsgs.find((m) => m.id === assistantMessageId)
        : [...convMsgs].reverse().find((m) => m.role === 'assistant' && !m.isSystem);
      if (!target) return { ok: false, msg: '未找到可重生成的回复' };
      const idx = convMsgs.indexOf(target);
      const prevUser = idx > 0 ? [...convMsgs.slice(0, idx)].reverse().find((m) => m.role === 'user' && !m.isSystem) : null;
      const rb = await chat.rollbackTo(target.id);
      if (!rb.ok) return rb;
      if (prevUser) {
        if (roomId) chat.queueGroupSend(roomId, prevUser.content, prevUser.images);
        else chat.queueSend(prevUser.content, prevUser.images, aiId);
      } else {
        chat.queueSilent('', roomId || undefined, aiId);
      }
      return { ok: true, msg: '已重新生成' };
    },

    generateImage(prompt: string, aiId?: string) {
      return useChatStore.getState().generateImage(prompt, aiId || useAppStore.getState().currentAiId);
    },

    // ── 记忆整理、换窗、同窗压缩与实测额度控制 ──
    distillNow() {
      return useChatStore.getState().distillNow();
    },

    foldNow() {
      return useChatStore.getState().foldNow();
    },

    newWindowSession(opts?: { summaryRequested?: boolean; ombreSave?: boolean; ombreRead?: boolean; boardSave?: boolean; boardRead?: boolean }) {
      return useChatStore.getState().newSession({
        aiId: useAppStore.getState().currentAiId,
        summaryRequested: opts?.summaryRequested ?? true,
        ombreSave: opts?.ombreSave,
        ombreRead: opts?.ombreRead,
        boardSave: opts?.boardSave,
        boardRead: opts?.boardRead,
      });
    },

    openManualCompact(aiId?: string) {
      callbacks.onOpenManualCompact(aiId || useAppStore.getState().currentAiId);
    },

    refreshQuota() {
      hostQuotaBadge?.refresh?.();
    },

    resetQuotaMeasurement() {
      hostQuotaBadge?.resetMeasurement?.();
    },

    retryQuotaMeasurement() {
      hostQuotaBadge?.retryMeasurement?.();
    },

    openVoiceCall(aiId?: string) {
      const app = useAppStore.getState();
      const targetId = aiId || app.currentAiId;
      if (app.currentRoomId) app.setCurrentRoom(null);
      if (targetId && app.currentAiId !== targetId) app.setCurrentAiId(targetId);
      if (app.currentPage !== 'chat') app.setPage('chat');
      callbacks.onOpenVoiceCall(targetId);
    },

    startVoiceCall(arg?: string | { roleId?: string; aiId?: string; roleName?: string }) {
      const id = typeof arg === 'string' ? arg : (arg?.roleId || arg?.aiId);
      this.openVoiceCall(id);
    },

    // ── 语音朗读与试听 ──
    speakMessage(messageId: string, text: string, aiId?: string) {
      return ttsSpeak(messageId, text, aiId || useAppStore.getState().currentAiId);
    },

    previewVoice(profileId?: string, speedOverride?: number) {
      const app = useAppStore.getState();
      const activeRole = (app.roles || []).find((r) => r.id === app.currentAiId);
      const prof = selectedTtsProfile(app as any, profileId || (activeRole as any)?.ttsProfileId);
      return ttsPreview(prof, typeof speedOverride === 'number' ? speedOverride : app.ttsSpeed);
    },

    stopSpeaking() {
      ttsStop();
    },

    async transcribeAudio(blob: Blob): Promise<string> {
      const app = useAppStore.getState();
      const activeRole = (app.roles || []).find((r) => r.id === app.currentAiId);
      const roleConnId = (activeRole as any)?.connectionId || (activeRole as any)?.apiConnectionId;
      const roleConn = roleConnId
        ? (app.apiConnections || []).find((c) => c.id === roleConnId)
        : null;
      const sttConn = pickSpeechConnection(app.apiConnections || [], roleConn);
      return transcribeCallSegment(blob, sttConn);
    },

    // ── 漫游真实控制 ──
    startRoam(opts?: { aiId?: string; interval?: number; duration?: number | null; theme?: string }) {
      const roam = useRoamStore.getState();
      if (typeof opts?.interval === 'number') roam.setRoamInterval(opts.interval as any);
      if (opts?.duration !== undefined) roam.setRoamDuration(opts.duration);
      if (typeof opts?.theme === 'string') roam.setRoamTheme(opts.theme);
      return roam.startRoam(opts?.aiId || useAppStore.getState().currentAiId, 'page');
    },

    stopRoam(aiId?: string) {
      useRoamStore.getState().stopRoam(aiId || useAppStore.getState().currentAiId);
    },

    syncRoam(aiId?: string) {
      useRoamStore.getState().syncFromBackend(aiId || useAppStore.getState().currentAiId);
    },

    // ── 角色配置、额度档位、个人资料与全局设置写穿 ──
    setRoleQuotaMode(aiId: string, mode: 'normal' | 'light' | 'minimal') {
      const app = useAppStore.getState();
      app.updateRole(aiId || app.currentAiId, { quotaMode: mode } as any);
    },

    onUpdateQuotaStickerSwitch(payload: { mode?: string; key?: string; enabled?: boolean }) {
      const app = useAppStore.getState();
      const role = app.roles.find((r) => r.id === app.currentAiId);
      if (!role || !payload?.key) return;
      const profileName: ClaudeRotationProfileName =
        payload.mode === 'light' || payload.mode === 'game' || payload.mode === 'minimal' ? payload.mode : 'normal';
      if (payload.key === 'stickerOn') {
        const nextProfiles = editClaudeRotationProfile(role, profileName, { stickerMenuOff: payload.enabled === false });
        if (nextProfiles) {
          app.updateRole(role.id, { rotationProfiles: nextProfiles } as any);
          const updated = useAppStore.getState().roles.find((r) => r.id === role.id);
          if (updated) void syncRoleMemorySettings(updated);
        }
      } else if (payload.key === 'pixelStickerOn') {
        try {
          localStorage.setItem(`pgy_pixel_sticker_on:${role.id}:${profileName}`, payload.enabled === false ? '0' : '1');
        } catch { /* ignore */ }
      }
    },

    updateRole(aiId: string, patch: Record<string, unknown>) {
      const app = useAppStore.getState();
      app.updateRole(aiId || app.currentAiId, patch as any);
    },

    updateUserProfile(patch: { name?: string; avatar?: string; bio?: string; additionalNotes?: string }) {
      useAppStore.getState().setUserProfile(patch as any);
    },

    updateAppSettings(patch: Record<string, unknown>) {
      if (patch && typeof patch.spaceCardAlpha === 'number') {
        useAppStore.getState().setSpaceCardFrost({ mixPct: patch.spaceCardAlpha });
      }
      if (patch && ('spaceCardBlurPx' in patch)) {
        useAppStore.getState().setSpaceCardFrost({ blurPx: patch.spaceCardBlurPx as number | null });
      }
      useAppStore.setState(patch as any);
    },

    toggleShowThinking() {
      useAppStore.getState().toggleThinking();
    },

    setInnerVoiceEnabled(enabled: boolean, aiId?: string) {
      const app = useAppStore.getState();
      const targetId = aiId || app.currentAiId;
      if (!targetId) return;
      app.updateRole(targetId, { innerVoiceEnabled: !!enabled } as any);
      emitManual();
    },

    setBubbleMode(mode: RoleBubbleMode, aiId?: string) {
      const app = useAppStore.getState();
      const targetId = aiId || app.currentAiId;
      if (!targetId) return;
      app.updateRole(targetId, { bubbleMode: mode === 'long' ? 'long' : 'short' } as any);
      emitManual();
    },

    setRoamSettings(patch: { interval?: number; duration?: number | null; canMessage?: boolean; theme?: string }) {
      const roam = useRoamStore.getState() as any;
      if (typeof patch?.interval === 'number' && typeof roam.setRoamInterval === 'function') {
        roam.setRoamInterval(patch.interval);
      }
      if (patch?.duration !== undefined && typeof roam.setRoamDuration === 'function') {
        roam.setRoamDuration(patch.duration);
      }
      if (typeof patch?.theme === 'string' && typeof roam.setRoamTheme === 'function') {
        roam.setRoamTheme(patch.theme);
      }
      if (typeof patch?.canMessage === 'boolean') {
        if (typeof roam.setRoamCanMessage === 'function') roam.setRoamCanMessage(patch.canMessage);
        else useRoamStore.setState({ roamCanMessage: patch.canMessage } as any);
      }
      emitManual();
    },

    saveApiConnection(conn: Record<string, any>) {
      const app = useAppStore.getState();
      if (conn?.id && app.apiConnections.some((c) => c.id === conn.id)) {
        app.updateApiConnection(conn.id, conn as any);
        return conn.id;
      }
      return app.addApiConnection({
        name: String(conn?.name || '新建通道'),
        baseUrl: String(conn?.baseUrl || ''),
        apiKey: String(conn?.apiKey || ''),
        model: String(conn?.model || 'claude-opus-5-5'),
        ...(conn as any),
      });
    },

    deleteApiConnection(id: string) {
      if (!id) return;
      useAppStore.getState().deleteApiConnection(id);
    },

    setRoleChannelAndModel(opts: { aiId?: string; channel?: 'claude' | 'gpt' | 'api'; model?: string; effort?: string | null; connectionId?: string; apiThinkingEnabled?: boolean }) {
      const app = useAppStore.getState();
      const targetId = opts?.aiId || app.currentAiId;
      if (!targetId) return;
      const role = app.roles.find((r) => r.id === targetId);
      if (!role) return;
      const patch = buildRoleModelSelectionEdit(role, app.apiConnections, {
        channel: opts?.channel,
        model: opts?.model,
        effort: opts?.effort || undefined,
        connectionId: opts?.connectionId,
      }) as Record<string, any>;
      if (Object.prototype.hasOwnProperty.call(opts || {}, 'effort') && !opts?.effort) {
        const effModel = effectiveRoleModel({ ...role, ...patch } as any, app.apiConnections);
        if (/^(?:gpt|o\d|codex|chatgpt)/i.test(effModel)) patch.gptReasoningEffort = undefined;
        else patch.claudeReasoningEffort = undefined;
      }
      if (typeof opts?.apiThinkingEnabled === 'boolean') {
        patch.apiThinkingEnabled = opts.apiThinkingEnabled;
      }
      if (Object.keys(patch).length) app.updateRole(targetId, patch as any);
      emitManual();
    },

    async fetchConnectionModels(connectionId: string): Promise<{
      ok: boolean;
      connectionId: string;
      models: Array<{ id: string; name: string; vendor: string; vendorLabel: string; sub?: string }>;
      error?: string;
    }> {
      const app = useAppStore.getState();
      const conn = (app.apiConnections || []).find((c: any) => c.id === connectionId) as any;
      if (!conn) return { ok: false, connectionId, models: [], error: '未找到对应通道配置' };
      const formatList = (ids: string[], owners: Record<string, string> = {}) =>
        ids.map((id) => {
          const p = parseModelId(id);
          const vLabel = p.vendor === 'claude' ? 'ANTHROPIC · CLAUDE'
            : p.vendor === 'openai' ? 'OPENAI · GPT'
              : p.vendor === 'google' ? 'GOOGLE · GEMINI'
                : p.vendor === 'deepseek' ? 'DEEPSEEK'
                  : (p.vendorTag ? p.vendorTag.toUpperCase() : 'MODELS');
          const ownerTag = owners[id] ? String(owners[id]) : '';
          return {
            id,
            name: p.displayName || id,
            vendor: p.vendor || 'other',
            vendorLabel: vLabel,
            sub: [ownerTag, p.channelTag ? `渠道 ${p.channelTag}` : ''].filter(Boolean).join(' · ') || undefined,
          };
        });
      const fallback = conn.model ? formatList([String(conn.model)]) : [];
      try {
        const res = await fetch('/api/relay-models', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ baseUrl: conn.baseUrl, apiKey: conn.apiKey }),
        });
        if (!res.ok) return { ok: false, connectionId, models: fallback, error: `模型列表读取失败 (HTTP ${res.status})` };
        const data = await res.json();
        const owners = data?.owners && typeof data.owners === 'object' ? (data.owners as Record<string, string>) : {};
        const rawIds: string[] = Array.from(new Set<string>([
          ...(conn.model ? [String(conn.model)] : []),
          ...(Array.isArray(data?.models) ? data.models.filter((m: unknown): m is string => typeof m === 'string' && !!m.trim()) : []),
        ]));
        return { ok: true, connectionId, models: formatList(rawIds, owners) };
      } catch {
        return { ok: false, connectionId, models: fallback, error: '拉取通道模型失败，已展示默认模型' };
      }
    },

    // ── 真实云端与聊天金库备份动作 + Bark扇出 + 服务健康与系统自愈 + Ombre互通 ──
    backup: {
      chatBackupNow,
      chatBackupStatus,
      chatBackupRestore,
      settingsCloudBackupNow,
      settingsCloudRestoreNow,
      settingsCloudStatus,
    },

    storagePersist: {
      readState: readStoragePersistState,
      request: requestPersistentStorage,
    },

    async saveBarkKeyAndPropagate(nextKey: string) {
      const clean = String(nextKey || '').trim();
      useAppStore.getState().setBarkKey(clean);
      emitManual();
      if (!clean) return { ok: [], failed: [], skipped: [] };
      const report = await propagateBarkKeyToServer();
      emitManual();
      return report;
    },

    async testBarkPush(keyOverride?: string) {
      const key = String(keyOverride ?? useAppStore.getState().barkKey ?? '').trim();
      if (!key) return { ok: false, msg: '请先填写 Bark Key 再测试' };
      try {
        const res = await fetch('/api/bark/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ barkKey: key }),
          signal: AbortSignal.timeout(10000),
        });
        const payload = await res.json().catch(() => ({}));
        if (res.ok && payload?.ok) {
          return { ok: true, msg: 'Bark 服务已接收测试推送 ✓' };
        }
        return { ok: false, msg: payload?.error || `Bark 测试返回 ${res.status}` };
      } catch {
        return { ok: false, msg: '服务器暂未连通 Bark，请稍后再试' };
      }
    },

    async checkServicesHealth() {
      const checkHttp = async (url: string, checkJsonOk = false): Promise<'online' | 'locked' | 'offline'> => {
        try {
          const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
          if (res.status === 401 || res.status === 403) return 'locked';
          if (!res.ok) return 'offline';
          if (checkJsonOk) {
            const d = await res.json().catch(() => ({}));
            return d?.status === 'ok' ? 'online' : 'offline';
          }
          return 'online';
        } catch {
          return 'offline';
        }
      };
      const checkSupa = async (): Promise<'online' | 'locked' | 'offline'> => {
        try {
          const { error } = await supabase.from('companion_state').select('id').limit(1);
          if (!error) return 'online';
        } catch { /* fallthrough */ }
        try {
          const probe = await fetch('/api/db-token', { signal: AbortSignal.timeout(5000) });
          if (probe.status === 401 || probe.status === 403) return 'locked';
        } catch { /* ignore */ }
        return 'offline';
      };
      const [server, supa, ombre] = await Promise.all([
        checkHttp('/api/health', false),
        checkSupa(),
        checkHttp('/api/ombre-health', true),
      ]);
      return { server, supabase: supa, ombre };
    },

    async pushMemoriesToOmbre(_aiId?: string) {
      return pushMemoriesToOmbre();
    },

    // ── 收藏夹与语音转写直通 ──
    toggleCollectMessage(msgId: string, text: string, role: 'user' | 'assistant' = 'assistant') {
      const app = useAppStore.getState() as any;
      const aiId = app.currentAiId || 'companion';
      const cur: any[] = Array.isArray(app.collectedMsgs) ? app.collectedMsgs : [];
      const exists = cur.some((c) => c.id === msgId);
      if (exists && typeof app.removeCollectedMsg === 'function') {
        app.removeCollectedMsg(msgId);
        return false;
      }
      if (!exists && typeof app.addCollectedMsg === 'function') {
        app.addCollectedMsg({ id: msgId, aiId, role, content: text, timestamp: Date.now() });
        return true;
      }
      return !exists;
    },

    // ── 三端 3D/2D 小章鱼力度体感闭环（<10 次挂载下次消息 freshExperience，>=10 次无发消息 2.5s 防抖触发主动回应） ──
    onOctopusTouch(evt: OctopusTouchEvent) {
      const stamped = normalizeOctopusTouch(evt);
      octopusBuffer.push(stamped);
      if (octopusBuffer.length > 64) octopusBuffer.splice(0, octopusBuffer.length - 64);

      const app = useAppStore.getState();
      const aiId = app.currentAiId || 'companion';
      if (!app.currentRoomId) {
        syncOctopusFreshNote(aiId);
      }
      callbacks.onOctopusTouchLogged?.(stamped, octopusBuffer);

      if (octopusProactiveTimer) {
        clearTimeout(octopusProactiveTimer);
        octopusProactiveTimer = null;
      }
      if (octopusBuffer.length >= 10 && !app.currentRoomId) {
        octopusProactiveTimer = setTimeout(() => {
          octopusProactiveTimer = null;
          const latestApp = useAppStore.getState();
          const latestChat = useChatStore.getState();
          const targetAi = latestApp.currentAiId || 'companion';
          const sKey = streamKey(targetAi, latestApp.currentRoomId);
          if (octopusBuffer.length < 10 || latestApp.currentRoomId || latestChat.streams[sKey] || privateReplyPendingFor(targetAi)) return;
          const drained = octopusBuffer.splice(0, octopusBuffer.length);
          syncOctopusFreshNote(targetAi); // 清掉 fresh-exp 中的重复项，改走本轮主动回应
          const silentPrompt = buildProactiveOctopusSilentPrompt(drained);
          latestChat.queueSilent(silentPrompt, undefined, targetAi);
          hideTriggeredSilentMessage(targetAi, silentPrompt);
          setTimeout(() => hideTriggeredSilentMessage(targetAi, silentPrompt), 120);
          emitManual();
        }, 2500);
      }
      emitManual();
    },

    peekOctopusTouches(): ReadonlyArray<NormalizedOctopusTouch> {
      return [...octopusBuffer];
    },

    drainOctopusTouches(): NormalizedOctopusTouch[] {
      if (octopusProactiveTimer) {
        clearTimeout(octopusProactiveTimer);
        octopusProactiveTimer = null;
      }
      const drained = octopusBuffer.splice(0, octopusBuffer.length);
      if (drained.length) emitManual();
      return drained;
    },

    // ── 交换日记 & 加密手记（独立《第28轮 · 书桌到日记》高定舞台 100% 真实业务直连） ──
    verifyDiaryPassCode(input: string): boolean {
      const code = useAppStore.getState().diaryPassCode || '0000';
      return String(input || '') === code;
    },

    changeDiaryPassCode(oldPw: string, newPw: string): { ok: boolean; error?: string } {
      const app = useAppStore.getState();
      const current = app.diaryPassCode || '0000';
      if (String(oldPw || '') !== current) return { ok: false, error: '原密码不正确' };
      const trimmed = String(newPw || '').trim();
      if (trimmed.length < 4) return { ok: false, error: '新密码至少 4 位字符' };
      app.setDiaryPassCode(trimmed);
      return { ok: true };
    },

    async listDiaryEntries(view?: string): Promise<{ ok: boolean; entries: any[]; error?: string }> {
      try {
        const app = useAppStore.getState();
        const targetView = view || app.pageRoleViews?.diary || app.currentAiId || 'companion';
        let q = supabase.from('diary_entries').select('*').order('created_at', { ascending: false });
        if (targetView === '__me__') q = q.eq('author', 'user');
        else if (targetView && targetView !== '__all__') q = q.eq('ai_id', targetView);
        const { data, error } = await q.limit(120);
        if (error) return { ok: false, entries: [], error: error.message || '读取日记失败' };
        return { ok: true, entries: Array.isArray(data) ? data : [] };
      } catch (err: any) {
        return { ok: false, entries: [], error: err?.message || '读取日记异常' };
      }
    },

    async createDiaryEntry(input: {
      aiId?: string;
      title: string;
      content: string;
      date?: string;
      importance?: number;
    }): Promise<{ ok: boolean; entry?: any; error?: string }> {
      try {
        const app = useAppStore.getState();
        const aiId = (input.aiId && input.aiId !== '__all__' && input.aiId !== '__me__') ? input.aiId : app.currentAiId;
        const title = String(input.title || '').trim() || '无题';
        const content = String(input.content || '').trim();
        if (!content) return { ok: false, error: '正文还空着' };
        const date = String(input.date || '').trim() || bjDayKey();
        const importance = Number.isInteger(input.importance) ? Math.min(10, Math.max(1, Number(input.importance))) : 5;
        const { data, error } = await supabase
          .from('diary_entries')
          .insert({
            date,
            importance,
            importance_source: 'user',
            title,
            content,
            author: 'user',
            ai_id: aiId,
          })
          .select('*')
          .single();
        if (error) return { ok: false, error: error.message || '保存失败' };
        boardMemory(aiId, 'diary_entries', (data as any)?.id, { title, content });
        return { ok: true, entry: data };
      } catch (err: any) {
        return { ok: false, error: err?.message || '保存异常' };
      }
    },

    async toggleDiaryLock(id: number | string, isLocked: boolean): Promise<{ ok: boolean; error?: string }> {
      try {
        const { error } = await supabase.from('diary_entries').update({ is_locked: !!isLocked }).eq('id', id);
        if (error) return { ok: false, error: error.message || '状态更新失败' };
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: err?.message || '状态更新异常' };
      }
    },

    async deleteDiaryEntry(id: number | string): Promise<{ ok: boolean; error?: string }> {
      try {
        const { error } = await supabase.from('diary_entries').delete().eq('id', id);
        if (error) return { ok: false, error: error.message || '删除失败' };
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: err?.message || '删除异常' };
      }
    },

    async generateDiaryEntry(aiId?: string, moduleKey: 'diary' | 'doi' = 'diary'): Promise<{ ok: boolean; msg?: string }> {
      try {
        const app = useAppStore.getState();
        const targetAi = (aiId && aiId !== '__all__' && aiId !== '__me__') ? aiId : app.currentAiId;
        const conn = resolveRoleCreativeConn(targetAi);
        if (!conn) return { ok: false, msg: '请先给这个角色配好自己的通道；日记不由系统AI代写' };
        return await generateModuleEntry(targetAi, moduleKey, conn);
      } catch (err: any) {
        return { ok: false, msg: err?.message || '生成失败' };
      }
    },

    async getAutoDiary(aiId?: string): Promise<{ enabled: boolean; hour: number; lastDate?: string } | null> {
      try {
        const app = useAppStore.getState();
        const targetAi = (aiId && aiId !== '__all__' && aiId !== '__me__') ? aiId : app.currentAiId;
        if (!targetAi) return null;
        const res = await fetch(`/api/diary/auto?aiId=${encodeURIComponent(targetAi)}`);
        const d = await res.json();
        return d?.[targetAi] || { enabled: false, hour: 22 };
      } catch {
        return null;
      }
    },

    async toggleAutoDiary(aiId?: string, nextEnabled?: boolean): Promise<{ ok: boolean; enabled?: boolean; error?: string }> {
      try {
        const app = useAppStore.getState();
        const targetAi = (aiId && aiId !== '__all__' && aiId !== '__me__') ? aiId : app.currentAiId;
        if (!targetAi) return { ok: false, error: '未选中角色' };
        const cur = await this.getAutoDiary(targetAi);
        const next = typeof nextEnabled === 'boolean' ? nextEnabled : !(cur?.enabled);
        let body: Record<string, unknown> = { aiId: targetAi, enabled: next, hour: cur?.hour ?? 22 };
        if (next) {
          const conn = resolveRoleCreativeConn(targetAi);
          if (!conn) return { ok: false, error: '请先给这个角色配好通道' };
          const r = app.roles.find((x) => x.id === targetAi);
          const mainSystemPrompt = r ? await buildRoleSystemPrompt(r, { noEpochBump: true }).catch(() => '') : '';
          body = {
            ...body,
            baseUrl: conn.baseUrl,
            apiKey: conn.apiKey,
            model: conn.modelOverride || conn.model,
            roleName: r?.name || '',
            systemPrompt: r ? buildRoleIdentityForFeature(r, app.userProfile, 4000) : '',
            mainConversationKey: conversationKeyFor(targetAi, null),
            mainSystemPrompt,
          };
        }
        const res = await fetch('/api/diary/auto', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const d = await res.json();
        if (d?.ok) return { ok: true, enabled: next };
        return { ok: false, error: d?.error || '设置自动日记失败' };
      } catch (err: any) {
        return { ok: false, error: err?.message || '服务器未响应，稍后再试' };
      }
    },

    async listDoiEntries(aiId?: string): Promise<{ ok: boolean; entries: any[]; error?: string }> {
      try {
        const app = useAppStore.getState();
        const targetAi = aiId === '__all__' ? null : (aiId || app.currentAiId);
        let q = supabase.from('doi_diary').select('*');
        if (targetAi) q = q.eq('ai_id', targetAi);
        const { data, error } = await q.order('created_at', { ascending: false }).limit(300);
        if (error) return { ok: false, entries: [], error: error.message || '读取加密手记失败' };
        return { ok: true, entries: Array.isArray(data) ? data : [] };
      } catch (err: any) {
        return { ok: false, entries: [], error: err?.message || '读取加密手记异常' };
      }
    },

    async createDoiEntry(input: {
      aiId?: string;
      content: string;
      improvements?: string;
    }): Promise<{ ok: boolean; entry?: any; error?: string }> {
      try {
        const app = useAppStore.getState();
        const aiId = (input.aiId && input.aiId !== '__all__') ? input.aiId : app.currentAiId;
        const content = String(input.content || '').trim();
        if (!content) return { ok: false, error: '正文还空着' };
        const improvements = String(input.improvements || '').trim() || null;
        const { data, error } = await supabase
          .from('doi_diary')
          .insert({
            content,
            improvements,
            ai_id: aiId,
          })
          .select('*')
          .single();
        if (error) return { ok: false, error: error.message || '保存失败' };
        boardMemory(aiId, 'doi_diary', (data as any)?.id, { content });
        return { ok: true, entry: data };
      } catch (err: any) {
        return { ok: false, error: err?.message || '保存异常' };
      }
    },

    async deleteDoiEntry(id: number | string): Promise<{ ok: boolean; error?: string }> {
      try {
        const { error } = await supabase.from('doi_diary').delete().eq('id', id);
        if (error) return { ok: false, error: error.message || '删除失败' };
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: err?.message || '删除异常' };
      }
    },
  };
}

export type PgyHostBridge = ReturnType<typeof createPgyHostBridge>;

const standaloneOctopusBuffer: NormalizedOctopusTouch[] = [];
let standaloneOctopusTimer: ReturnType<typeof setTimeout> | null = null;

export function recordGlobalOctopusTouch(evt: OctopusTouchEvent): void {
  const wBridge = typeof window !== 'undefined' ? (window as any).PGY_HOST_BRIDGE : null;
  if (wBridge && typeof wBridge.onOctopusTouch === 'function') {
    wBridge.onOctopusTouch(evt);
    return;
  }
  const appCheck = useAppStore.getState();
  const checkAiId = appCheck.currentAiId || 'companion';
  if (standaloneOctopusBuffer.length > 0 && !appCheck.currentRoomId) {
    try {
      const existingRaw = JSON.parse(localStorage.getItem(`fresh-exp-${checkAiId}`) || 'null');
      const stillPending = Array.isArray(existingRaw) && existingRaw.some((x: any) => x && typeof x.text === 'string' && x.text.startsWith('刚才ta在'));
      if (!stillPending) standaloneOctopusBuffer.splice(0, standaloneOctopusBuffer.length);
    } catch { /* ignore */ }
  }
  const stamped = normalizeOctopusTouch(evt);
  standaloneOctopusBuffer.push(stamped);
  if (standaloneOctopusBuffer.length > 64) standaloneOctopusBuffer.splice(0, standaloneOctopusBuffer.length - 64);
  const app = useAppStore.getState();
  const aiId = app.currentAiId || 'companion';
  if (!app.currentRoomId) {
    try {
      const k = `fresh-exp-${aiId}`;
      const raw = JSON.parse(localStorage.getItem(k) || 'null');
      const arr = Array.isArray(raw) ? raw.filter((x: any) => x && typeof x.text === 'string' && !x.text.startsWith('刚才ta在')) : [];
      localStorage.setItem(k, JSON.stringify(arr));
      noteFreshExperience(aiId, summarizeOctopusTouches(standaloneOctopusBuffer));
    } catch { /* ignore */ }
  }
  if (standaloneOctopusTimer) clearTimeout(standaloneOctopusTimer);
  if (standaloneOctopusBuffer.length >= 10 && !app.currentRoomId) {
    standaloneOctopusTimer = setTimeout(() => {
      standaloneOctopusTimer = null;
      const latestApp = useAppStore.getState();
      const latestChat = useChatStore.getState();
      const targetAi = latestApp.currentAiId || 'companion';
      const sKey = streamKey(targetAi, latestApp.currentRoomId);
      if (standaloneOctopusBuffer.length < 10 || latestApp.currentRoomId || latestChat.streams[sKey] || privateReplyPendingFor(targetAi)) return;
      const drained = standaloneOctopusBuffer.splice(0, standaloneOctopusBuffer.length);
      try {
        const k = `fresh-exp-${targetAi}`;
        const raw = JSON.parse(localStorage.getItem(k) || 'null');
        const arr = Array.isArray(raw) ? raw.filter((x: any) => x && typeof x.text === 'string' && !x.text.startsWith('刚才ta在')) : [];
        localStorage.setItem(k, JSON.stringify(arr));
      } catch { /* ignore */ }
      latestChat.queueSilent(buildProactiveOctopusSilentPrompt(drained), undefined, targetAi);
    }, 2500);
  }
}
