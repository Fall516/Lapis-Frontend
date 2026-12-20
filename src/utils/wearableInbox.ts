import type { Message } from '../types';
import { useAppStore } from '../stores/appStore';
import { isOutboxMessagePending, settleWearableDirectOriginal, useChatStore } from '../stores/chatStore';
import { acknowledgeWearableReply, fetchWearableReplies, signalWearableForegroundPresence } from './wearable';

let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;
let presenceTimer: ReturnType<typeof setTimeout> | null = null;
let presenceRunning = false;
let presencePending = false;
let lastPresenceAt = 0;
let lastPresenceChatAiId = '';
// 通知在场和作息活跃必须分开：网页/PWA 只要处于前台就免重复推送；近3分钟真实输入只喂作息观察。
let lastInputAt = 0;
const PRESENCE_INPUT_FRESH_MS = 3 * 60_000;
const PRESENCE_HEARTBEAT_MS = 45_000;

function userPresent(): boolean {
  return document.visibilityState === 'visible';
}

function userRecentlyActive(): boolean {
  return userPresent() && Date.now() - lastInputAt < PRESENCE_INPUT_FRESH_MS;
}

function viewingChatAiId(): string {
  if (!userPresent()) return '';
  const app = useAppStore.getState();
  const onChatPage = app.currentPage === 'chat' || app.minimalChatMode;
  return onChatPage && !app.currentRoomId ? String(app.currentAiId || '') : '';
}

function scheduleForegroundPresence(): void {
  if (presenceTimer) clearTimeout(presenceTimer);
  presenceTimer = null;
  if (!userPresent()) return;
  presenceTimer = setTimeout(() => {
    presenceTimer = null;
    void announceForegroundPresence();
  }, PRESENCE_HEARTBEAT_MS);
}

async function announceForegroundPresence(force = false): Promise<void> {
  if (!userPresent()) return;
  const chatAiId = viewingChatAiId();
  if (!force && chatAiId === lastPresenceChatAiId && Date.now() - lastPresenceAt < 10_000) { scheduleForegroundPresence(); return; }
  if (presenceRunning) { presencePending = true; return; }
  presenceRunning = true;
  try {
    if (await signalWearableForegroundPresence(true, chatAiId)) {
      lastPresenceAt = Date.now();
      lastPresenceChatAiId = chatAiId;
    }
  } finally {
    presenceRunning = false;
    if (presencePending) {
      presencePending = false;
      void announceForegroundPresence(true);
    } else scheduleForegroundPresence();
  }
}

async function pump(): Promise<boolean> {
  if (running || document.hidden) return false;
  running = true;
  try {
    const app = useAppStore.getState();
    const aiIds = app.roles.map((role) => role.id).filter(Boolean);
    if (!aiIds.length) return false;
    const batch = await fetchWearableReplies(aiIds, { visible: userPresent(), active: userRecentlyActive(), chatAiId: viewingChatAiId() });
    const replies = batch.replies;
    for (const reply of replies) {
      if (!useAppStore.getState().roles.some((role) => role.id === reply.aiId) || reply.chatCustody === 'blocked') continue;
      const current = useChatStore.getState().messages;
      const messageId = `wearable-user-${reply.id}`;
      if (reply.chatCustody === 'received') {
        if (reply.directHandoff) settleWearableDirectOriginal(messageId);
        await acknowledgeWearableReply(reply.id);
        continue;
      }
      if (reply.firstHandoff !== 'unattempted') continue;
      // Local history only proves we saw the original, not that chat received it.
      // Wait for the exact receipt without ACKing the inbox or assembling again.
      if (isOutboxMessagePending(messageId)
        || current.some((message) => message.id === messageId)) continue;
      const message: Message = {
        id: messageId,
        role: 'user',
        content: String(reply.text || '').slice(0, 320),
        timestamp: Number(reply.createdAt) || Date.now(),
        aiId: reply.aiId,
        source: 'wearable',
      };
      try {
        await Promise.resolve(useChatStore.getState().sendMessage(message.content, undefined, { presetMsg: message, forAiId: reply.aiId }));
      } catch (error: any) {
        if (['manual-window-running', 'automatic-window-running', 'cancelled-preparation-settling',
          'role-compact-deferred', 'role-authority-sync-pending', 'wearable-original-pending', 'wearable-channel-unavailable'].includes(String(error?.message || ''))) continue;
        throw error;
      }
      // Returning (including an early return or a direct command's handled
      // error) is not a server receipt. The next read verifies the exact row.
    }
    // 任一角色启用就继续收件；不能只看当前角色，否则切到未启用角色会漏掉别的角色的手表回复。
    return batch.enabled;
  } finally { running = false; }
}

function schedule(): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(async () => {
    timer = null;
    const enabled = await pump();
    if (enabled) schedule();
  }, 30_000);
}

export function pokeWearableInbox(): void {
  if (timer) { clearTimeout(timer); timer = null; }
  void pump().then((enabled) => { if (enabled) schedule(); });
}

export function ensureWearableInbox(): void {
  void announceForegroundPresence(true);
  pokeWearableInbox();
}

if (typeof window !== 'undefined') {
  window.addEventListener('fall-wearable-poke', pokeWearableInbox);
  window.addEventListener('pageshow', () => { void announceForegroundPresence(true); pokeWearableInbox(); });
  window.addEventListener('focus', () => { void announceForegroundPresence(true); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { void announceForegroundPresence(true); pokeWearableInbox(); }
    else {
      if (presenceTimer) { clearTimeout(presenceTimer); presenceTimer = null; }
      // 明确告诉服务器页面已退到后台，刚生成且在等“前台确认”的通知立即放行。
      void signalWearableForegroundPresence(false);
    }
  });
  const noteInput = () => {
    lastInputAt = Date.now();
    void announceForegroundPresence();
  };
  window.addEventListener('pointerdown', noteInput, { passive: true });
  window.addEventListener('keydown', noteInput, { passive: true });
  useAppStore.subscribe((state, previous) => {
    if (state.currentPage === previous.currentPage
      && state.currentAiId === previous.currentAiId
      && state.currentRoomId === previous.currentRoomId
      && state.minimalChatMode === previous.minimalChatMode) return;
    // 切页、切角色、单聊/群聊切换时立即换“正在看谁”的票，不等下一拍45秒心跳。
    void announceForegroundPresence(true);
  });
}
