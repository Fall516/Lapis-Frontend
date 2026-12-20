import { DEFAULT_CLAUDE_SUB_MODEL, useAppStore, type Role } from '../stores/appStore';
import { isGameAssistantRole } from './gameAssistant';
import { buildRoleIdentityForFeature } from './identityWorldbook';
import { buildInnerVoiceCapabilityInstruction } from './capabilityRegistry';

const CLIENT_ID_KEY = 'pgy-memory-presence-client-v1';
const LIVE_PULSE_MS = 45_000;
const FORCE_DEDUPE_MS = 1500;
const ROSTER_RESYNC_MS = 15 * 60_000;
const GAME_PAGES = new Set([
  'games', 'fishing', 'farming', 'tavern', 'coc', 'blackjack', 'gomoku', 'doudizhu',
  'cooking', 'tower-defense', 'destiny-game', 'ecosystem-game', 'parallel-world', 'game-card',
]);
let lastPulseAt = 0;
let lastSentAt = 0;
let lastPulseSignature = '';
let syncedDistillPoliciesJson = '';
let syncedDistillPoliciesAt = 0;
let distillSyncSeq = 0;
let syncedDistillPoliciesSeq = 0;
let inFlightDistillPoliciesJson: string | null = null;
let syncedRoleChannelsJson = '';
let syncedRoleChannelsAt = 0;
let roleChannelsSyncSeq = 0;
let syncedRoleChannelsSeq = 0;
let inFlightRoleChannelsJson: string | null = null;

function maintenanceRoleChannel(role: Role): { aiId: string; name: string; baseUrl: string; apiKey: string; model: string; persona: string } | null {
  const app = useAppStore.getState();
  let conn: { baseUrl: string; apiKey: string; model: string } | null = null;
  // 与聊天/后台工作的实际路由同序：角色专用后台通道 → 官方订阅桥接 → 角色API连接。
  if (role.bgConnectionId === 'sub') {
    const sub = app.subscriptionService;
    if (sub?.baseUrl && sub?.apiKey) conn = { baseUrl: sub.baseUrl, apiKey: sub.apiKey, model: role.bgModel || role.subModel || DEFAULT_CLAUDE_SUB_MODEL };
  } else if (role.bgConnectionId) {
    const background = app.apiConnections.find((row) => row.id === role.bgConnectionId);
    if (background?.baseUrl && background.apiKey) conn = { baseUrl: background.baseUrl, apiKey: background.apiKey, model: role.bgModel || background.model };
  }
  if (!conn && role.transportMode === 'A') {
    const sub = app.subscriptionService;
    if (sub?.baseUrl && sub?.apiKey) conn = { baseUrl: sub.baseUrl, apiKey: sub.apiKey, model: role.subModel || DEFAULT_CLAUDE_SUB_MODEL };
  }
  if (!conn && role.transportMode !== 'A') {
    const api = app.apiConnections.find((row) => row.id === role.connectionId);
    if (api?.baseUrl && api.apiKey) conn = { baseUrl: api.baseUrl, apiKey: api.apiKey, model: role.model || api.model };
  }
  if (!conn?.baseUrl || !conn.apiKey || !conn.model) return null;
  const identity = buildRoleIdentityForFeature(role, app.userProfile, 3600);
  const innerVoice = buildInnerVoiceCapabilityInstruction(role.innerVoiceEnabled);
  return {
    aiId: role.id, name: role.name || '', ...conn,
    persona: [identity, innerVoice].filter(Boolean).join('\n\n').slice(0, 4000),
  };
}

function clientId(): string {
  try {
    const old = sessionStorage.getItem(CLIENT_ID_KEY);
    if (old) return old;
    const next = `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(CLIENT_ID_KEY, next);
    return next;
  } catch { return `web-${Math.random().toString(36).slice(2, 12)}`; }
}

function context(): { kind: 'chat' | 'game-assistant' | 'game' | 'app'; surface: string; aiId?: string; live: boolean } {
  const app = useAppStore.getState();
  const page = app.minimalChatMode ? 'chat' : app.currentPage;
  const role = app.roles.find((row) => row.id === app.currentAiId);
  const room = app.currentRoomId ? app.rooms.find((row) => row.id === app.currentRoomId) : undefined;
  const gameAssistant = page === 'chat' && (room ? !!room.gameAssistantEnabled : isGameAssistantRole(role));
  if (gameAssistant) return { kind: 'game-assistant', surface: 'game-assistant', aiId: app.currentAiId, live: true };
  if (GAME_PAGES.has(page)) return { kind: 'game', surface: page, aiId: app.currentAiId, live: true };
  if (page === 'chat') return { kind: 'chat', surface: 'chat', aiId: app.currentAiId, live: false };
  return { kind: 'app', surface: page, aiId: app.currentAiId, live: false };
}

export function pulseMemoryMaintenancePresence(
  override?: Partial<{ kind: 'chat' | 'chat-stream' | 'game-assistant' | 'game' | 'app'; surface: string; aiId: string; live: boolean }>,
  force = false,
): void {
  const now = Date.now();
  if (!force && now - lastPulseAt < 1200) return;
  const cid = clientId();
  const row = { ...context(), ...(override || {}) };
  const app = useAppStore.getState();
  const distillPolicies = (app.roles || []).slice(0, 64).map((role) => ({
    roleId: role.id,
    enabled: app.memoryAutoDistill,
    every: app.memoryDistillEvery,
    keepRecent: app.memoryKeepRecent,
    startHour: app.memoryMaintenanceStartHour,
    endHour: app.memoryMaintenanceEndHour,
  }));
  const roleChannels = (app.roles || []).slice(0, 64)
    .map(maintenanceRoleChannel)
    .filter((channel): channel is NonNullable<ReturnType<typeof maintenanceRoleChannel>> => !!channel);
  const distillPoliciesJson = JSON.stringify(distillPolicies);
  const roleChannelsJson = JSON.stringify(roleChannels);
  const needDistillPolicies = (distillPoliciesJson !== syncedDistillPoliciesJson || now - syncedDistillPoliciesAt >= ROSTER_RESYNC_MS)
    && inFlightDistillPoliciesJson !== distillPoliciesJson;
  const needRoleChannels = (roleChannelsJson !== syncedRoleChannelsJson || now - syncedRoleChannelsAt >= ROSTER_RESYNC_MS)
    && inFlightRoleChannelsJson !== roleChannelsJson;
  const capacityTarget = app.memoryCapacityTarget ?? 32_000;
  const signature = JSON.stringify([cid, row.kind, row.surface, row.aiId || '', row.live, capacityTarget, distillPoliciesJson, roleChannelsJson]);
  if (force && signature === lastPulseSignature && now - lastSentAt < FORCE_DEDUPE_MS && !needDistillPolicies && !needRoleChannels) {
    return;
  }
  lastPulseAt = now;
  lastSentAt = now;
  lastPulseSignature = signature;
  const payload: Record<string, unknown> = {
    clientId: cid,
    ...row,
    memoryCapacityTarget: app.memoryCapacityTarget ?? 32_000,
  };
  let dSeq = 0;
  let rSeq = 0;
  if (needDistillPolicies) {
    dSeq = ++distillSyncSeq;
    payload.distillPolicies = distillPolicies;
    inFlightDistillPoliciesJson = distillPoliciesJson;
  }
  if (needRoleChannels) {
    rSeq = ++roleChannelsSyncSeq;
    payload.roleChannels = roleChannels;
    inFlightRoleChannelsJson = roleChannelsJson;
  }
  // 前台活跃让路脉冲只在前台交互期触发，严禁挂 keepalive:true：
  // 浏览器对同源所有在途 keepalive 请求共享 64 KiB 硬顶，大体积 presence 挂 keepalive
  // 会在点击发送瞬间抢光额度，导致同拍的 /api/chat/light-send 被浏览器直接拒发。
  void Promise.resolve(fetch('/api/memory-maintenance/presence', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })).then((res) => {
    if (res && res.ok) {
      const ackAt = Date.now();
      if (needDistillPolicies && dSeq > syncedDistillPoliciesSeq) {
        syncedDistillPoliciesSeq = dSeq;
        syncedDistillPoliciesJson = distillPoliciesJson;
        syncedDistillPoliciesAt = ackAt;
      }
      if (needRoleChannels && rSeq > syncedRoleChannelsSeq) {
        syncedRoleChannelsSeq = rSeq;
        syncedRoleChannelsJson = roleChannelsJson;
        syncedRoleChannelsAt = ackAt;
      }
    }
  }).catch(() => {}).finally(() => {
    if (needDistillPolicies && inFlightDistillPoliciesJson === distillPoliciesJson) inFlightDistillPoliciesJson = null;
    if (needRoleChannels && inFlightRoleChannelsJson === roleChannelsJson) inFlightRoleChannelsJson = null;
  });
}

export function installMemoryMaintenancePresence(): () => void {
  const onActivity = () => pulseMemoryMaintenancePresence(undefined, false);
  // 设置按钮在 pointerdown 后才真正改 zustand；click 冒泡结束再强制同步一次，确保“关闭自动整理”
  // 不会把旧的 enabled=true 留在云夜班。
  const onClickSettled = () => window.setTimeout(() => pulseMemoryMaintenancePresence(undefined, true), 0);
  const onVisible = () => { if (!document.hidden) pulseMemoryMaintenancePresence(undefined, true); };
  window.addEventListener('pointerdown', onActivity, true);
  window.addEventListener('keydown', onActivity, true);
  window.addEventListener('touchstart', onActivity, true);
  window.addEventListener('click', onClickSettled, false);
  window.addEventListener('pageshow', onVisible, true);
  document.addEventListener('visibilitychange', onVisible, true);
  onVisible();
  const timer = window.setInterval(() => {
    if (document.hidden) return;
    const row = context();
    // 游戏助手/小游戏页面持续可见时，阅读剧情和观察自动行动也算“正在玩”；普通聊天
    // 不常驻续租，只由真实输入、点击和在途回复刷新，避免开着网页整夜永远不维护。
    if (row.live) pulseMemoryMaintenancePresence(row, true);
  }, LIVE_PULSE_MS);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener('pointerdown', onActivity, true);
    window.removeEventListener('keydown', onActivity, true);
    window.removeEventListener('touchstart', onActivity, true);
    window.removeEventListener('click', onClickSettled, false);
    window.removeEventListener('pageshow', onVisible, true);
    document.removeEventListener('visibilitychange', onVisible, true);
  };
}
