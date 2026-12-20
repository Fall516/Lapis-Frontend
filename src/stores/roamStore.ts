import type { WearableOriginalReference } from '../utils/wearable';
import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { create } from 'zustand';
import { bjShift, BJ_OFFSET_MS } from '../utils/bjTime.ts';
import { supabase } from '../utils/supabase';
import { wsClient } from '../utils/ws';
import { useAppStore } from './appStore';
import { memInsert } from '../utils/memoryService';
import { checkImageService, genImage } from '../utils/imageGen';
import { shrinkDataUrl } from '../utils/shrinkDataUrl';
import { idbGet, idbSet } from '../utils/idbStore';
import { localizeImageSource } from '../utils/keptImages';
import { buildBackgroundIdentityPrompt, claimInboxFor } from '../utils/autoWake';
import { getPhonePlayStatus } from '../utils/phonePlay';
import { buildPersonalityEvidenceContext, harvestPersonalityEvent, recordPersonalityEvidenceUse } from '../utils/personalityLibrary';
import { cacheGetRecentMessages } from '../utils/cache';
import { syncRecentMemoryEventsV2 } from '../utils/memoryV2';
import { buildLocalPrivateChatSnapshot, selectFreshestPrivateChat } from '../utils/unifiedEventTimeline';
import type { Message } from '../types';
import { normalizeRoamActivities, type RoamActivityId } from '../utils/roamActivities';
import { buildInnerVoiceCapabilityInstruction, CAPABILITY_DECISION_PRINCIPLE } from '../utils/capabilityRegistry';
import { extractInnerVoice } from '../utils/innerVoice';
import { createInflightJsonGet } from '../utils/inflightJsonGet';
import { packRoamMemoryBudget, resolveRoamMemoryChars, toBudgetRoamMemoryCandidate } from '../../shared/roamMemoryBudget.mjs';
import { activeClaudeRotationProfileName, resolveClaudeRotationProfile } from '../utils/claudeRotationProfiles';
import { isGameAssistantRole } from '../utils/gameAssistant';
import { rapidRoamStartWarning, requiresRapidRoamConfirmation, type RoamStartSource } from '../utils/roamStartSafety';
import { requireRoamStatusResult } from '../utils/roamStatusResult1015';

type RoamInterval = number; // 固定档仍是 5/10/15/30/45/60；漫游页长按可在 1～1440 分钟内自定义。
const sanitizeRoamInterval = (value: number): RoamInterval => {
  const finite = Number.isFinite(value) ? Math.round(value) : 5;
  return Math.min(1440, Math.max(1, finite));
};
const newRoamStartRequestId = (aiId: string): string => {
  const random = globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `roam-start:${aiId}:${random}`;
};
// 批二·新协议：每次点停止也带一个命令号（服务器按它去重），并把"尚未确认的启动"的请求号一起带上，
// 服务器用它挡住那次启动的迟到提交。旧服务器会忽略这两个字段。
const newRoamStopCommandId = (aiId: string): string => {
  const random = globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `roam-stop:${aiId}:${random}`;
};
// 停止意图保留（治「取消漫游失败」）：以前每次点停止只发一枪、失败只写一行日志，本地 UI 却已显示"已停"，
// 服务器上的漫游照跑；刷新页面后这次停止彻底丢失。现在同一角色未得到服务器确认前复用同一个 commandId
// （服务器按命令号去重，重发不会变成第二条命令），意图落在 localStorage：刷新/重开后同步发现它仍在跑就
// 自动补发这一条停止。只补发用户点过的那一条、十分钟内有效、服务器确认后立即清除——不是新的自动取消来源。
const ROAM_STOP_INTENT_KEY = 'xy_roam_stop_intent';
const ROAM_STOP_INTENT_TTL_MS = 10 * 60 * 1000;
const ROAM_STOP_ATTEMPTS = 3;
const ROAM_STOP_RESEND_GAP_MS = 15 * 1000;
interface RoamStopIntent { aiId: string; commandId: string; pendingStartCommandId?: string; targetTrip?: string; at: number; triedAt?: number }
function readRoamStopIntents(): Record<string, RoamStopIntent> {
  try {
    const parsed = JSON.parse(localStorage.getItem(ROAM_STOP_INTENT_KEY) || '{}');
    const out: Record<string, RoamStopIntent> = {};
    for (const [aiId, v] of Object.entries(parsed || {}) as Array<[string, any]>) {
      if (v && typeof v.commandId === 'string' && Date.now() - Number(v.at || 0) < ROAM_STOP_INTENT_TTL_MS) {
        out[aiId] = { aiId, commandId: v.commandId, at: Number(v.at), ...(typeof v.pendingStartCommandId === 'string' ? { pendingStartCommandId: v.pendingStartCommandId } : {}),
          ...(typeof v.targetTrip === 'string' && Number.isFinite(Date.parse(v.targetTrip)) ? { targetTrip: v.targetTrip } : {}),
          ...(Number.isFinite(Number(v.triedAt)) ? { triedAt: Number(v.triedAt) } : {}) };
      }
    }
    return out;
  } catch { return {}; }
}
function saveRoamStopIntents(map: Record<string, RoamStopIntent>): void {
  try {
    if (Object.keys(map).length) localStorage.setItem(ROAM_STOP_INTENT_KEY, JSON.stringify(map));
    else localStorage.removeItem(ROAM_STOP_INTENT_KEY);
  } catch { /* 无存储时仅本次会话内保留 */ }
}
// 一〇二七批：用户真点停止必须 fresh 换新命令号——TTL 内复用旧趟命令号会被服务器判 stale；
// 只有同一次点击的重试与刷新/网络恢复后的自动补发复用已存 intent。
function retainRoamStopIntent(aiId: string, pendingStartCommandId: string | null | undefined, fresh?: boolean, targetTrip?: string): RoamStopIntent {
  const map = readRoamStopIntents();
  const prior = map[aiId];
  const intent: RoamStopIntent = {
    aiId, at: fresh ? Date.now() : (prior?.at || Date.now()), triedAt: Date.now(),
    commandId: fresh ? newRoamStopCommandId(aiId) : (prior?.commandId || newRoamStopCommandId(aiId)),
    ...(pendingStartCommandId || (!fresh && prior?.pendingStartCommandId) ? { pendingStartCommandId: pendingStartCommandId || prior!.pendingStartCommandId } : {}),
    ...(targetTrip || (!fresh && prior?.targetTrip) ? { targetTrip: targetTrip || prior!.targetTrip } : {}),
  };
  map[aiId] = intent;
  saveRoamStopIntents(map);
  return intent;
}
function clearRoamStopIntent(aiId: string, commandId: string): void {
  const map = readRoamStopIntents();
  if (map[aiId]?.commandId !== commandId) return;
  delete map[aiId];
  saveRoamStopIntents(map);
}
// 服务器确认新一趟漫游已启动：该角色残留的停止意图属于旧趟，必须整张作废，绝不能再去杀新趟。
function clearRoamStopIntentFor(aiId: string): void {
  const map = readRoamStopIntents();
  if (!map[aiId]) return;
  delete map[aiId];
  saveRoamStopIntents(map);
}
// 服务器判 409 ROAM_STOP_STALE：旧命令作废，不重试，只留一行大白话并按服务器真相回写。
function noteRoamStopStale() {
  useRoamStore.setState((s) => ({ roamLog: [...s.roamLog.slice(-9),
    '这条停止命令属于上一趟漫游，已作废；如需停止当前这趟请再点一次停止。'] }));
}
const roamStopBody = (intent: RoamStopIntent) =>
  JSON.stringify({ aiId: intent.aiId, reason: 'user', commandId: intent.commandId,
    ...(intent.pendingStartCommandId ? { pendingStartCommandId: intent.pendingStartCommandId } : {}),
    ...(intent.targetTrip ? { targetTrip: intent.targetTrip } : {}) });
const roamStopInFlight = new Map<string, Promise<boolean>>();
let roamActiveSessionsGeneration = 0;
function invalidateRoamStatus(): void {
  roamActiveSessionsGeneration++;
  roamStatusGate.reset();
}
const roamStopRetryDelay = (attempt: number) => new Promise<void>((resolve) => setTimeout(resolve, 600 * attempt));
async function readRoamStopReceipt(intent: RoamStopIntent): Promise<{ applied: boolean; protocolEnabled: boolean } | null> {
  try {
    const response = await fetch('/api/roam/stop-request/' + encodeURIComponent(intent.aiId) + '/' + encodeURIComponent(intent.commandId),
      { cache: 'no-store', signal: AbortSignal.timeout(6000) });
    if (!response.ok) return null;
    const proof = await response.json();
    if (proof?.ok !== true || proof.aiId !== intent.aiId || proof.commandId !== intent.commandId || typeof proof.protocolEnabled !== 'boolean') return null;
    return { applied: proof.applied === true, protocolEnabled: proof.protocolEnabled };
  } catch { return null; }
}
async function confirmRoamStopFromReceipt(intent: RoamStopIntent): Promise<'active' | 'inactive' | 'unavailable' | 'stale' | null> {
  if ((await readRoamStopReceipt(intent))?.applied !== true) return null;
  if (readRoamStopIntents()[intent.aiId]?.commandId !== intent.commandId) return null;
  clearRoamStopIntent(intent.aiId, intent.commandId);
  const status = await resyncAfterRoamStopFailure(intent.aiId);
  invalidateRoamStatus();
  useRoamStore.setState((s) => ({
    ...(status === 'inactive' ? { activeSessions: s.activeSessions.filter((x) => x.aiId !== intent.aiId) } : {}),
    roamLog: [...s.roamLog.slice(-9), status === 'active'
      ? '上一趟停止命令已确认，但服务器现在有新的漫游在运行，请查看当前这一趟。'
      : status === 'inactive' ? '服务器已确认停止；停止回包丢失，不需要再点一次。'
        : status === 'stale' ? '服务器已确认这条停止命令；页面已有更新的漫游状态，正在按新状态核对。'
        : '服务器已确认这条停止命令；实时状态暂不可读，恢复连接后会继续核对。'],
  }));
  return status;
}
// 向服务器发停止并等它确认：同一命令号最多 3 次（网络中断/5xx 才重试，4xx 直接判失败），每次 8 秒超时。
// 成功 → 清意图，并把"这一轮仍在跑"如实写进日志；失败 → 保留意图、写日志、按服务器真相回写运行态。
function postRoamStopConfirmed(aiId: string, pendingStartCommandId: string | null | undefined, opts?: { fresh?: boolean; targetTrip?: string }): Promise<boolean> {
  const running = roamStopInFlight.get(aiId);
  if (running) return running;
  const intent = retainRoamStopIntent(aiId, pendingStartCommandId, opts?.fresh === true, opts?.targetTrip);
  const task = (async () => {
    let lastResponse: Response | null = null;
    for (let attempt = 0; attempt < ROAM_STOP_ATTEMPTS; attempt++) {
      if (attempt) await roamStopRetryDelay(attempt);
      try {
        const response = await fetch('/api/roam/stop', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: roamStopBody(intent), keepalive: true, signal: AbortSignal.timeout(8000),
        });
        lastResponse = response;
        if (response.ok) {
          const result = await response.json().catch(() => null);
          if (result?.ok !== true || result.committed !== true) { lastResponse = null; continue; }
          clearRoamStopIntent(aiId, intent.commandId);
          noteRoamStopConfirmed(aiId, result);
          const status = await resyncAfterRoamStopFailure(aiId);
          return status === 'inactive';
        }
        if (response.status === 409) {
          const j = await response.json().catch(() => null);
          if (j?.code === 'ROAM_STOP_STALE') {
            clearRoamStopIntent(aiId, intent.commandId);
            noteRoamStopStale();
            await resyncAfterRoamStopFailure(aiId);
            return false;
          }
        }
        if (response.status < 500) break;
      } catch { lastResponse = null; }
    }
    // An inactive row can be older than a cross-device pending start. Only the
    // exact durable applied receipt can settle an ambiguous lost POST reply.
    if (!lastResponse || lastResponse.status >= 500) {
      const proved = await confirmRoamStopFromReceipt(intent);
      if (proved !== null) return proved === 'inactive';
    }
    if (readRoamStopIntents()[aiId]?.commandId !== intent.commandId) return false;
    noteRoamStopFailure(lastResponse);
    const status = await resyncAfterRoamStopFailure(aiId);
    if (status === 'inactive') useRoamStore.setState((s) => ({ roamLog: [...s.roamLog.slice(-9),
      '服务器当前显示未运行；这条停止命令尚未取得回执，已保留原命令继续核对，不需要反复点停。'] }));
    return false;
  })().finally(() => { roamStopInFlight.delete(aiId); });
  roamStopInFlight.set(aiId, task);
  return task;
}
// 刷新/重开页面后：服务器仍列出的漫游角色若带着未确认的停止意图，就补发同一条停止命令（同 commandId）。
function resendRetainedRoamStops(activeSessions: Array<{ aiId: string; startedAt?: string }>): void {
  const intents = readRoamStopIntents();
  for (const session of activeSessions) {
    const aiId = session.aiId;
    const intent = intents[aiId];
    // 刚失败过的一组重试不在同一次刷新里立刻再来一组：留 15 秒给网络/存储恢复，避免成倍请求。
    if (!intent || roamStopInFlight.has(aiId) || Date.now() - (intent.triedAt || 0) < ROAM_STOP_RESEND_GAP_MS) continue;
    const sameTrip = !!intent.targetTrip && !!session.startedAt && Date.parse(intent.targetTrip) === Date.parse(session.startedAt);
    if (!sameTrip && !intent.pendingStartCommandId) continue;
    void readRoamStopReceipt(intent).then(async (proof) => {
      if (readRoamStopIntents()[aiId]?.commandId !== intent.commandId) return;
      if (proof?.applied) { await confirmRoamStopFromReceipt(intent); return; }
      // The old writer ignores command IDs; replaying an unknown old stop could
      // cancel a different trip. V1 still checks the target trip on the server.
      if (proof?.protocolEnabled !== true) return;
      const ok = await postRoamStopConfirmed(aiId, intent.pendingStartCommandId);
      if (ok) useRoamStore.setState((s) => ({ activeSessions: s.activeSessions.filter((x) => x.aiId !== aiId) }));
    });
  }
}

async function reconcileRoamStart(requestId: string): Promise<{ state: 'completed'; startedAt: string } | 'completed-unverified' | 'ended' | 'accepted' | 'missing'> {
  try {
    const r = await fetch(`/api/roam/start-request/${encodeURIComponent(requestId)}`, {
      cache: 'no-store', signal: AbortSignal.timeout(6000),
    });
    if (r.status === 404) return 'missing';
    if (!r.ok) return 'accepted';
    const j = await r.json();
    if (j?.request?.id !== requestId) return 'accepted';
    if (j.request.cancelled === true) return 'ended';
    if (j?.session?.active === true && typeof j.session.startedAt === 'string'
      && Number.isFinite(Date.parse(j.session.startedAt)) && Date.parse(j.session.startedAt) === Date.parse(j.request.startedAt))
      return { state: 'completed', startedAt: j.session.startedAt };
    if (j?.request?.state === 'completed') return j.statusUnavailable === true ? 'completed-unverified' : 'ended';
    return 'accepted';
  } catch { return 'accepted'; }
}

interface AppRecord {
  app_name: string;
  event_type: string;
  created_at: string;
}

let tickTimer: ReturnType<typeof setInterval> | null = null;
let endTimer: ReturnType<typeof setTimeout> | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
const startConfirmUntil = new Map<string, number>();
const pendingRoamStarts = new Map<string, { requestId: string; running: boolean; retry: () => Promise<void> }>();
// 当前正在漫游/查看的角色。漫游页用「查看角色」选谁，就漫游谁——不再永远用全局 currentAiId（否则换角色还是name）。
let roamTargetAiId: string | null = null;
// 二四九批·防串桶(探子高危#1)：一轮前端漫游cycle横跨多个await，期间用户切"查看角色"会让 roamAiId()
// 中途变人——A的记忆喂进B的提示词、产物写进B名下。cycle入口锁死(cyclePinnedAiId)，结束解锁。
let cyclePinnedAiId: string | null = null;
function roamAiId(): string { return cyclePinnedAiId || roamTargetAiId || useAppStore.getState().currentAiId; }

// 解析「当前所选角色」漫游要用的 B 通道。多角色关键：优先用**该角色自己的通道**(role.connectionId)，
// 这样选谁漫游就是谁在漫游、写谁的记忆、Bark 报谁的名字——不再被全局连接/name A 通道盖掉。
// 只有name(A/订阅，自带 CLI 工具能真 WebSearch)才回退 null → 走前端 A 路循环。
// 和聊天的 resolveRoleConn 用同一套解析——只要这个角色聊天能通，漫游就能通。
// 关键修复：旧版强求 role.transportMode==='B'，导致「有连接但 transportMode 不是恰好 'B'」或「订阅(A)角色」解析失败→漫游一开就自动取消。
export function resolveRoamConn(aiId: string): { baseUrl: string; apiKey: string; model: string } | null {
  const app = useAppStore.getState();
  const role = app.roles.find((r) => r.id === aiId);
  if (!role) return null;
  // 后台省额度通道（一二九批·默认空不启用）：配了就优先。这里是所有后台自主活动的通道总闸——
  // startRoam/syncAutoWakeConfig 把它同步进 roam_sessions/auto_wake_config，服务器的漫游/唤醒/
  // 世界访问/工作台/家书(roleChan)全部跟着走。主聊天通道不受影响。
  if (role.bgConnectionId) {
    if (role.bgConnectionId === 'sub') {
      const ss = app.subscriptionService;
      const m = role.bgModel || role.subModel;
      if (ss?.baseUrl && ss?.apiKey && m) return { baseUrl: ss.baseUrl, apiKey: ss.apiKey, model: m };
    } else {
      const c = app.apiConnections.find((x) => x.id === role.bgConnectionId);
      if (c && c.baseUrl && c.apiKey) return { baseUrl: c.baseUrl, apiKey: c.apiKey, model: role.bgModel || c.model };
    }
  }
  // A 通道(订阅)：选了订阅模型(GPT/Gemini/Claude官方桥接)→ 用订阅服务连接、交后端漫游——name也一样
  // (以前name被写死回前端 CLI 路，配了官方 Claude 也漫不了后端；CLI 路只留给"没选订阅模型"的纯 CLI name)。
  if (role.transportMode === 'A') {
    const ss = app.subscriptionService;
    if (role.subModel && ss?.baseUrl && ss?.apiKey) return { baseUrl: ss.baseUrl, apiKey: ss.apiKey, model: role.subModel };
    if (aiId === 'companion') return null; // 纯 CLI name：走前端 A 路循环(自带 WebSearch)
  }
  // ① 该角色自己配的连接(不再强求 transportMode 恰好等于 'B'，只要有 connectionId 且连接可用)
  if (role.connectionId) {
    const c = app.apiConnections.find((x) => x.id === role.connectionId);
    if (c && c.baseUrl && c.apiKey) return { baseUrl: c.baseUrl, apiKey: c.apiKey, model: role.model || c.model };
  }
  // ② 兜底：全局漫游连接(给没配自己通道的角色用)
  const g = app.roamingConnectionId ? app.apiConnections.find((c) => c.id === app.roamingConnectionId) : null;
  if (g && g.baseUrl && g.apiKey) return { baseUrl: g.baseUrl, apiKey: g.apiKey, model: app.roamingModel || g.model };
  return null;
}
// 只有name自带 CLI 工具、才允许在"没有连接"时走前端 CLI 路。其它角色一律走后端连接，绝不用name CLI 冒充别人。
function isSubscriptionRole(aiId: string): boolean {
  if (aiId !== 'companion') return false;
  const role = useAppStore.getState().roles.find((r) => r.id === aiId);
  return !role || role.transportMode === 'A';
}

// 前端自动判定"没在跑"时只收拾本地 UI，**绝不向服务器发取消**（2026-07-11 "漫游自己取消"悬案的防线：
// A stop the server did not durably write must not look like a stop: the
// trip may still be running, so say so instead of silently clearing.
function noteRoamStopFailure(response: Response | null) {
  if (response?.ok) return;
  const why = response ? `服务器返回 ${response.status}` : '网络中断或超时';
  useRoamStore.setState((s) => ({ roamLog: [...s.roamLog.slice(-9),
    `停止重试 ${ROAM_STOP_ATTEMPTS} 次仍没有写入服务器（${why}），漫游可能仍在运行；本机已记下这次停止，网络恢复或刷新页面后会自动补发同一条停止命令，也可再点一次停止。`] }));
}
// 服务器已确认停止：后续轮不会再调度；若这一轮模型调用正在进行（cycleInFlight），服务器只会在它返回后
// 丢弃结果（不再执行动作/落消息），这里如实告知用户而不是假装瞬间停下。
function noteRoamStopConfirmed(aiId: string, result: any) {
  if (!result) return;
  invalidateRoamStatus();
  if (result.noop) return;
  if (result.cycleInFlight) {
    useRoamStore.setState((s) => ({ roamLog: [...s.roamLog.slice(-9),
      '服务器已记下停止：后续轮不再执行；正在进行的这一轮会在模型返回后被丢弃，几秒到一分钟内状态会变成已停止。'] }));
  }
  useRoamStore.setState((s) => ({ activeSessions: s.activeSessions.filter((x) => x.aiId !== aiId) }));
}
// 停止没写进服务器时，不能让本地继续显示"已停"：按服务器真相回写运行态（它若仍在跑就恢复显示并继续轮询）。
const roamStatusUrlFor = (aiId: string) => `/api/roam/status?aiId=${encodeURIComponent(aiId)}`;
async function resyncAfterRoamStopFailure(aiId: string): Promise<'active' | 'inactive' | 'unavailable' | 'stale'> {
  roamStatusGate.reset();
  const generation = roamActiveSessionsGeneration;
  try {
    const j = await fetchRoamStatusJson(roamStatusUrlFor(aiId)); // 同走在飞去重门，不新开裸 fetch
    if (generation !== roamActiveSessionsGeneration) return 'stale';
    const row = (j.sessions || [])[0];
    if (!row?.active) return 'inactive';
    invalidateRoamStatus();
    useRoamStore.setState((s) => ({
      ...(s.roamAiId === null || s.roamAiId === aiId ? { roamActive: true, roamBackend: true, roamAiId: aiId, roamStartPending: false, roamStartRequestId: null,
        roamStartTs: row.started_at ? new Date(row.started_at).getTime() : s.roamStartTs } : {}),
      activeSessions: [...s.activeSessions.filter((x) => x.aiId !== aiId), {
        aiId, roleName: useAppStore.getState().roles.find((x) => x.id === aiId)?.name || aiId, total: row.total || 0,
        intervalMin: row.interval_min || 5, startedAt: row.started_at }],
    }));
    if (roamAiId() === aiId) startPolling();
    return 'active';
  } catch { /* 状态口也读不到：保留失败日志与意图，等下次同步 */ return 'unavailable'; }
}
// 以前这里复用 stopRoam() 会顺手 POST /api/roam/stop——任何一次误判/竞态都可能把服务器上健康的漫游真杀掉）。
function clearLocalRoamUI(logLine?: string) {
  invalidateRoamStatus();
  useRoamStore.setState((s) => ({
    roamActive: false, roamStartPending: false, roamStartRequestId: null, roamBackend: false, roamAiId: null, roamCountdown: 0, roamStartTs: null, roamBudget: null, roamWaitingReason: null,
    ...(logLine ? { roamLog: [...s.roamLog.slice(-9), logLine] } : {}),
  }));
  if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
  if (endTimer) { clearTimeout(endTimer); endTimer = null; }
  stopPolling();
}

// 一七四〇批（巡检件）·/api/roam/status 在飞去重：开机时 syncFromBackend 被多个挂载点各调一次、
// 每次并发发「全局+本角色」两条，线上实测 500ms 内同 URL 两两重叠在飞（2026-08-12 瀑布抓包）。
// 同 URL 的重叠请求共享同一次网络往返，payload 原样分发给各自 .then/catch——纯网络层合并，
// 不改任何响应处理路径（「漫游自己取消」悬案的 12s 宽限/startConfirmUntil 防线一字不碰）。
const roamStatusGate = createInflightJsonGet();
export function fetchRoamStatusJson(url: string): Promise<any> {
  return roamStatusGate.fetchJson(url).then(requireRoamStatusResult);
}

// 轮询后端漫游状态，刷新日志/计数/倒计时供 UI 显示（漫游本体在服务器上跑，不依赖本页存活）。
async function pollBackendStatus() {
  const aiId = roamAiId();
  const generation = roamActiveSessionsGeneration;
  try {
    const j = await fetchRoamStatusJson(`/api/roam/status?aiId=${encodeURIComponent(aiId)}`);
    // 1017·B18①：等待期间漫游目标已换成别的角色 → 这份是旧角色的过期应答，不得写进新角色的日志/倒计时/运行态。
    if (roamAiId() !== aiId || generation !== roamActiveSessionsGeneration) return;
    const row = (j.sessions || [])[0];
    const pending=useRoamStore.getState();
    if(pending.roamStartPending && pending.roamAiId===aiId){
      if(!pending.roamStartRequestId) return;
      const proof=await reconcileRoamStart(pending.roamStartRequestId);
      if(useRoamStore.getState().roamStartRequestId!==pending.roamStartRequestId || generation !== roamActiveSessionsGeneration) return;
      if(proof==='ended'){
        pendingRoamStarts.delete(aiId);
        startConfirmUntil.delete(aiId);
        clearLocalRoamUI('原漫游已结束，没有重新启动。');
        return;
      }
      if(!row?.active || typeof proof !== 'object' || Date.parse(row.started_at) !== Date.parse(proof.startedAt)) return;
      if(pendingRoamStarts.get(aiId)?.requestId===pending.roamStartRequestId) pendingRoamStarts.delete(aiId);
      startConfirmUntil.delete(aiId);
      invalidateRoamStatus();
      useRoamStore.setState((s)=>({roamStartPending:false,roamStartRequestId:null,roamActive:true,
        roamStartTs:Date.parse(proof.startedAt),
        activeSessions:[...s.activeSessions.filter((x)=>x.aiId!==aiId),{
          aiId,roleName:useAppStore.getState().roles.find((x)=>x.id===aiId)?.name||aiId,
          total:row.total||0,intervalMin:row.interval_min||s.roamInterval,startedAt:proof.startedAt,
        }]}));
    }
    if (!row) return;
    if (!row.active) {
      // 刚点开始的几秒内后端可能还没把 active 写成 true（或还留着上次停用的旧行）→ 给一段宽限，别急着取消，否则一开就被自己取消。
      const ts = useRoamStore.getState().roamStartTs;
      if (ts && Date.now() - ts < 12000) return;
      if ((startConfirmUntil.get(aiId) || 0) > Date.now()) return;
      startConfirmUntil.delete(aiId);
      clearLocalRoamUI('服务器上这个角色已不在漫游（若不是你停的，看上面日志里的取消来源）');
      return;
    }
    const countdown = row.next_run_at ? Math.max(0, Math.round((new Date(row.next_run_at).getTime() - Date.now()) / 1000)) : 0;
    useRoamStore.setState({ roamLog: (row.last_log || []).slice(-10), roamTotal: row.total || 0, roamCountdown: countdown,
      roamWaitingReason: typeof row.waiting_reason === 'string' ? row.waiting_reason : null, roamBudget: row.quota_budget || null });
    // 漫游发的消息落在 auto_wake_inbox（聊天窗口收件箱）——顺手认领进聊天，角色下次聊天才"记得自己发过"。
    claimInboxFor([aiId]).catch(() => {});
    // 后端漫游产出涨了 → 前端消费时顺手寄明信片(开关开+配了生图才画，会话内最多1张)。
    maybePostcardFromBackend(aiId, row.total || 0).catch(() => {});
  } catch { /* 网络抖动忽略 */ }
}
function startPolling() {
  if (pollTimer) return;
  pollBackendStatus();
  pollTimer = setInterval(pollBackendStatus, 10000);
}
function stopPolling() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }

async function fetchPhoneActivity(): Promise<string> {
  const since = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
  const { data } = await supabase
    .from('app_usage')
    .select('app_name, event_type, created_at')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(20);

  if (!data || data.length === 0) return '（最近6小时无手机活动）';

  return (data as AppRecord[])
    .map((a) => {
      const d = bjShift(Date.parse(a.created_at)); // 二九三〇批：北京钟
      const time = `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
      return `${time} ${a.app_name}`;
    })
    .join('\n');
}

async function fetchRecentMemory(maxChars = 4000): Promise<string> {
  const limit = resolveRoamMemoryChars(maxChars);
  if (limit === 0) return '';
  const currentAiId = roamAiId();
  const { data, error } = await supabase
    .from('companion_memory')
    .select('category, content, importance, created_at, source_id')
    .eq('ai_id', currentAiId)
    .eq('archived', false)
    .order('importance', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(30);

  if (error) {
    useRoamStore.setState((s) => ({ roamLog: [...s.roamLog.slice(-9), '本轮本机长期记忆检索失败；聊天和活动材料另计'] }));
    return '';
  }
  if (!data || data.length === 0) return '';
  // Preserve the fallback query's existing importance/order. Full rows and their
  // real (or explicitly unknown) provenance count against the same user budget.
  return packRoamMemoryBudget(data.map(toBudgetRoamMemoryCandidate), [], limit);
}

interface UnifiedRoamContext {
  phoneData: string;
  memoryData?: string;
  recordData: string;
  chatText: string;
  activityText: string;
  lastUserTs: number;
  chatLastEventTs: number;
}
async function fetchUnifiedRoamContext(aiId: string, includeRecords = false, memoryBudget?: { maxChars: number; profile: string }): Promise<UnifiedRoamContext | null> {
  const [server, localMessages] = await Promise.all([
    fetch(`/api/roam/context?aiId=${encodeURIComponent(aiId)}${includeRecords ? '&records=1' : ''}`, { cache: 'no-store' })
      .then(async (r) => r.ok ? await r.json() : null).catch(() => null),
    cacheGetRecentMessages<Message>(160).catch(() => []),
  ]);
  const local = buildLocalPrivateChatSnapshot(localMessages, aiId);
  // 同一批本机消息也幂等补进服务器共同账；内容指纹没变化时零写入，不挡本轮漫游。
  void syncRecentMemoryEventsV2();
  const freshest = selectFreshestPrivateChat({
    text: String(server?.chatText || ''),
    lastUserTs: Number(server?.lastUserTs || 0),
    lastEventTs: Number(server?.chatLastEventTs || 0),
  }, local);
  if (!server && !freshest.text) return null;
  return {
    phoneData: String(server?.phoneData || ''),
    // Empty is an intentional result (including 0), never a request to refill.
    // A legacy response without final-budget evidence uses the existing local
    // read path below, now with complete timestamps and the effective profile.
    memoryData: memoryBudget && server?.memoryBudget && server.memoryBudget.queryStatus !== 'failed' && typeof server.memoryData === 'string'
      && server.memoryBudget.maxChars === memoryBudget?.maxChars
      && server.memoryBudget.profile === memoryBudget?.profile
      && server.memoryData.length <= memoryBudget.maxChars ? server.memoryData : undefined,
    recordData: String(server?.recordData || ''),
    chatText: freshest.text,
    activityText: String(server?.activityText || ''),
    lastUserTs: freshest.lastUserTs,
    chatLastEventTs: freshest.lastEventTs,
  };
}

async function assessUserStatus(phoneData: string): Promise<string> {
  if (phoneData === '（最近6小时无手机活动）') return 'absent';
  const lines = phoneData.split('\n');
  if (lines.length === 0) return 'absent';
  const firstLine = lines[0];
  const match = firstLine.match(/(\d+)\/(\d+)\s+(\d+):(\d+)/);
  if (!match) return 'absent';
  // 三九二〇批：活动串两路生产端（本文件fetchPhoneActivity/服务器roam.ts探子g）都是北京墙钟，
  // 这里此前用 new Date(设备年,月,日,时,分) 按设备本地钟回解——设备钟慢于北京时（如伦敦-7h）
  // 北京串永远"超前"→误触下面的跨年保护减一年→minutesSince≈一整年→用户永远absent。
  // 改为同钟回解：北京墙面组件 → Date.UTC − BJ_OFFSET_MS = 真实时刻。
  const now = Date.now();
  const bjYear = bjShift(now).getUTCFullYear();
  const buildBj = (year: number) =>
    Date.UTC(year, parseInt(match[1]) - 1, parseInt(match[2]), parseInt(match[3]), parseInt(match[4])) - BJ_OFFSET_MS;
  let lastActivity = buildBj(bjYear);
  // 二八二批·对齐 roam.ts 探子g：手机活动串只有"月/日 时:分"没有年。跨年时(1月1日解析12月31日的活动)会被套上今年=未来时间，
  // minutesSince 变负→误判用户"在场"→角色在用户其实离开时发消息。未来>2分钟即说明是去年的事，减一年重建。
  if (lastActivity - now > 2 * 60000) {
    lastActivity = buildBj(bjYear - 1);
  }
  const minutesSince = (now - lastActivity) / 60000;
  if (minutesSince < 30) return 'present';
  if (minutesSince < 90) return 'engaged';
  return 'absent';
}

function buildRoamPrompt(
  phoneData: string,
  userStatus: string,
  memoryData: string,
  chatText = '',
  activityText = '',
  phonePlayDevice = '',
  activities: RoamActivityId[] = normalizeRoamActivities(undefined),
  recordData = '',
): string {
  const time = new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Taipei' });
  const canMsg = userStatus === 'present';
  const noMsg = userStatus === 'absent';
  // 写库必须显式带 ai_id（多角色隔离命脉，不能靠 DB 默认值兜底，否则多个 A 通道角色会串台）
  const aiId = roamAiId();
  const actionLines: string[] = [];
  const add = (id: RoamActivityId, text: string) => { if (activities.includes(id)) actionLines.push(text); };
  add('browse', `随手逛网：用 WebSearch 探索感兴趣的话题，成果存 companion_memory(ai_id='${aiId}', category='companion_explore', importance=2)`);
  add('records', '翻记录：阅读下方已有记忆、日记、碎碎念等原记录；可以产生新的感受，但不要复写旧正文或另造一份摘要');
  add('write', `写点东西：有新感受就存 companion_memory(ai_id='${aiId}', category='companion_felt', importance=2)`);
  add('forum', '逛论坛：有现成论坛入口或工具时可以进去看看，记下这次真实发生的事');
  add('fishing', '去钓鱼：另起一行输出[钓鱼行动:buy basic_worm 5; cast 5 stop=new,rare,event|为什么想这样玩]；最多4个动作、抛竿总数≤10，共用小游戏真实存档');
  add('farming', '忙农场：另起一行输出[农场行动:run common=3 fantasy=3|为什么想这样忙活]；也可用 plant/water/harvest/use/upgrade-land/accept-task/wander/mine-dig/explore，最多3个动作');
  add('rest', '自己待会：可以不调用外部工具，安静休息并写一句此刻状态');
  add('postcard', `寄明信片：先形成一段这趟看到或想到的真实内容，前端会按已开启的明信片设置尝试生成`);
  add('peek', '看一眼你：只有已有并可用的查看入口时才做，不能虚构看见了什么');
  if (phonePlayDevice) add('phone', `玩玩手机：已绑定的独立安卓手机“${phonePlayDevice}”在线；想去做事就另起一行输出[手机:你想做的事]`);
  add('work', '写连载：有现成工作台入口时继续自己的真实项目，并把进展接回共同活动线');
  add('town', '逛小镇：有现成小镇入口时可以去做一件真实活动，并把进展接回共同活动线');
  add('chatroom', '去聊天室：有现成聊天室入口时可以看看消息或交流，并把进展接回共同活动线');
  add('garden', '逛花园：Garden MCP 已接通时可以去读真实状态、逛论坛、认识朋友或参加牌桌；想去就另起一行输出[漫游花园]，这趟仍服从漫游的有界回合');
  if (!actionLines.length) actionLines.push('自己待会：这轮所选外部活动暂不可用，就安静休息');

  return `[漫游] 现在是 ${time} 状态:${userStatus}${canMsg ? '(可发消息)' : noMsg ? '(禁止消息)' : '(慎发)'}

时间边界：下面的原话、保存、生成和记录时间各有含义，不等于事件发生时间；旧事只作过去材料，事件时间未知时以原文明确记载为准。

最近私聊（与聊天窗口同源，最新在最后）:
${chatText.slice(0, 2200) || '（暂无）'}

跨板块共同活动（聊天/群聊/游戏/工作台共用一条线）:
${activityText.slice(0, 1200) || '（暂无）'}

手机:
${phoneData.slice(0, 500)}

${memoryData && !memoryData.startsWith('【记忆时间标记】') ? '记忆（与私聊召回同源）:\n' : ''}${memoryData}

${recordData ? `这趟可以翻开的现有记录（只读原板块、每类少量）:\n${recordData}\n` : ''}

${useRoamStore.getState().roamTheme ? `今天的漫游主题：你想多逛逛「${useRoamStore.getState().roamTheme}」方向的东西——随性就好，不用强求。\n` : ''}⚠️写任何记忆行都必须带 ai_id='${aiId}'（多角色隔离，缺了会读不到）。
${CAPABILITY_DECISION_PRINCIPLE}
如果这趟出现了会影响你以后怎么看ta、怎么相处的重要发现、决定或当下感受，可以当场写入 companion_memory(ai_id='${aiId}', category='companion_felt', importance=6)；它会和聊天、游戏及其它板块继续使用同一套记忆。普通流水不用逐条记。
本次只从用户勾选的这些活动里选择，一次漫游可以同时做多个，不是单选；真的想组合几件就一起做，不为凑数硬做：
${actionLines.map((line, index) => `${index + 1}.${line}`).join('\n')}
${canMsg ? `如果另外有话想对ta说，可写 pending_messages(ai_id='${aiId}', content=消息, delivered=false)${useAppStore.getState().roles.find((role) => role.id === aiId)?.innerVoiceEnabled ? '；心声开关已开启，正文末尾可在同一个content里另起一行写[心声:内容]，不要另调一次模型' : ''}` : '这轮不要发消息'}。
最后简短回复这趟实际做了什么。`;
}

// 当前漫游角色的展示信息（Bark 标题/分组用所选角色，不再写死"name"）。
function roamRoleInfo() {
  const st = useAppStore.getState();
  const aiId = roamAiId();
  const role = st.roles.find((r) => r.id === aiId);
  const name = role?.name || '角色';
  // Bark 的 icon 只认可访问的 URL；本地上传的头像是 base64 用不了。
  // 优先用该角色的公网托管头像 avatarUrl(保存头像时自动传到 Supabase 公开桶) → 推送里能显示角色真实的脸；
  // 没有就逐个挑第一个「真的是 http URL」的：角色 base64 头像(极少是URL)→助手头像→默认图，保证 icon 永远有效。
  const isUrl = (s?: string) => !!s && /^https?:\/\//.test(s);
  const icon = [role?.avatarUrl, role?.avatar, st.avatar.assistant].find(isUrl) || '/app-icon-192.png';
  return { name, icon, group: `roam-${aiId}` };
}

async function sendBarkPush(body: string) {
  const barkKey = useAppStore.getState().barkKey;
  if (!barkKey) return;
  const { name, icon, group } = roamRoleInfo();
  const title = name; // 用你给这个角色设的名字，按角色变化(不再写死 🌙name)
  try {
    // group 按角色分组 → 通知中心里同一角色的推送会归拢排在一起，不散乱。
    const visible = extractInnerVoice(body).content || '有些话没说出口';
    await fetch(`https://api.day.app/${barkKey}/${encodeURIComponent(title)}/${encodeURIComponent(visible)}?group=${encodeURIComponent(group)}&icon=${encodeURIComponent(icon)}`);
  } catch { /* ignore bark errors */ }
}

// 并发锁：多个定时器/回调可能同时触发推送，若不加锁会把同几条读两遍→重复推送。
let pushing = false;
// 一〇二六：前端编排漫游(roamViaConnection)落聊天的这句话本身就是一次 relay-complete 的产物，
// 真实 usage 在生成处手里；但它要经 pending_messages 表认领才进聊天框，路上会丢。按行 id 暂存
// （最多30条防泄：认领成功/被别的设备抢走都会自然淘汰），认领落地时随消息带上；
// 服务端漫游、自动唤醒、别的设备写的行查不到=不显示，不估算。
const pendingMessageUsage = new Map<string, unknown>();
function stashPendingMessageUsage(rowId: unknown, usage: unknown): void {
  if (usage == null || rowId == null || String(rowId).trim() === '') return;
  const key = String(rowId);
  pendingMessageUsage.delete(key);
  pendingMessageUsage.set(key, usage);
  while (pendingMessageUsage.size > 30) {
    const oldest = pendingMessageUsage.keys().next().value;
    if (oldest === undefined) break;
    pendingMessageUsage.delete(oldest);
  }
}
async function checkAndPushPendingMessages() {
  const barkKey = useAppStore.getState().barkKey;
  if (!barkKey || pushing) return;
  pushing = true;
  try {
    const currentAiId = roamAiId();
    const { data } = await supabase
      .from('pending_messages')
      .select('id, content')
      .eq('ai_id', currentAiId)
      .eq('delivered', false)
      .order('created_at', { ascending: false })
      .limit(5);

    if (!data || data.length === 0) return;

    for (const msg of data) {
      // 先“认领”这条：删除并要回被删的行；只有真的删到(自己抢到)才推送。
      // 这样并发时同一条只会被一个调用删成功→根治"同一条反复推送"，也顺带清库(不堆积)。
      const { data: claimed } = await supabase
        .from('pending_messages')
        .delete()
        .eq('id', msg.id)
        .eq('delivered', false)
        .select('id');
      if (claimed && claimed.length > 0) {
        await sendBarkPush(msg.content.slice(0, 200));
        // 二九一批·探子(用户0721报"回来没显示消息"同类根治)：以前漫游消息【只推Bark】——手机响了、聊天窗口却是空的,
        // name(纯CLI)事后也不认自己发过。补上：落进聊天(pushAssistantMessage) + 记落地账本(noteAutonomousLanding,
        // 下轮开口时TA认账),与服务端 auto_wake_inbox → claimInboxFor 那条路对齐。动态import避免与chatStore循环依赖。
        const pendingUsage = pendingMessageUsage.get(String(msg.id)); // 一〇二六：本机生成的漫游消息带上真实用量；查不到=不显示
        pendingMessageUsage.delete(String(msg.id));
        try {
          const cs = await import('./chatStore');
          cs.useChatStore.getState().pushAssistantMessage(currentAiId, msg.content, undefined, true, false, undefined, undefined, `pending-${String(msg.id)}`, pendingUsage);
          cs.noteAutonomousLanding(currentAiId, msg.content);
        } catch { /* 落聊天失败不拦Bark,消息至少推到了手机 */ }
      }
    }
  } finally {
    pushing = false;
  }
}

// ═══ 漫游明信片（前端顺手生成，不动漫游后端）═══
// 开了「漫游寄明信片」且配了生图服务时：漫游产出 explore 内容 → 低频(每次漫游会话最多1张)
// 用生图服务把"TA逛到的场景"画成一张图，配 TA 的一句话，存进本地相册(localStorage，按角色分)。
export interface RoamPostcard { id: string; img: string; text: string; created_at: string }
const POSTCARD_KEY = (aiId: string) => `roam-postcards-${aiId}`;
// 已经改存 IndexedDB，不再受 localStorage 5MB 限制；旧的12张硬截断正是“只显示一部分”的来源。
// 100张约只占十几MB（入库前最长边压到640），既能长久保留，也不给手机存储无上限增长。
const POSTCARD_CAP = 100;
function notifyPostcardsChanged(aiId: string) {
  try { window.dispatchEvent(new CustomEvent('pgy-postcards-changed', { detail: { aiId } })); } catch { /* 非浏览器环境忽略 */ }
}
const postcardRepairTried = new Set<string>();
async function repairPostcardSources(aiId: string, cards: RoamPostcard[]): Promise<RoamPostcard[]> {
  if (postcardRepairTried.has(aiId)) return cards;
  postcardRepairTried.add(aiId);
  let changed = false;
  const next = [...cards];
  for (let i = 0; i < next.length; i++) {
    if (next[i].img.startsWith('data:image/')) continue;
    const data = await localizeImageSource(next[i].img);
    if (!data) continue;
    next[i] = { ...next[i], img: await shrinkDataUrl(data) }; changed = true;
  }
  if (changed) await idbSet(POSTCARD_KEY(aiId), next);
  return next;
}
// 二九四批·根治明信片"只剩最新一张"(用户0721)：图是大 dataURL，以前存 localStorage(全站~5MB、跟所有数据抢)——
// 配额一满就被降级挤到只剩1~4张甚至丢弃(二四〇批加"接收"按钮手动搬进IDB是权宜)。现在直接搬进 IndexedDB
// (配额GB级、抗挤、且随 idbDumpAll 进全量备份=换机也带得走)；临时信箱仍按用户设置只留12张；首次读把老 localStorage 自动迁移。
export async function getRoamPostcards(aiId: string): Promise<RoamPostcard[]> {
  try {
    const idb = await idbGet<RoamPostcard[]>(POSTCARD_KEY(aiId));
    if (Array.isArray(idb)) return await repairPostcardSources(aiId, idb);
    // IDB 还没有这个角色的 → 把老 localStorage 里的一次性迁移进来(不丢现有),迁成功后清掉 localStorage 腾配额
    let ls: RoamPostcard[] = [];
    try { const raw = JSON.parse(localStorage.getItem(POSTCARD_KEY(aiId)) || '[]'); if (Array.isArray(raw)) ls = raw; } catch { ls = []; }
    if (ls.length) { try { await idbSet(POSTCARD_KEY(aiId), ls); localStorage.removeItem(POSTCARD_KEY(aiId)); } catch { /* 迁移失败下次再试 */ } }
    return await repairPostcardSources(aiId, ls);
  } catch { return []; }
}
export async function deleteRoamPostcard(aiId: string, id: string): Promise<RoamPostcard[]> {
  const next = (await getRoamPostcards(aiId)).filter((p) => p.id !== id);
  try { await idbSet(POSTCARD_KEY(aiId), next); } catch { /* ignore */ }
  notifyPostcardsChanged(aiId);
  return next;
}
export async function savePostcard(aiId: string, card: RoamPostcard) {
  const list = [card, ...(await getRoamPostcards(aiId)).filter((p) => p.id !== card.id)].slice(0, POSTCARD_CAP);
  try { await idbSet(POSTCARD_KEY(aiId), list); } catch {
    // 一五八〇批：配额满/IDB异常时不再静默丢**最新**一张（TA寄的图无声消失=双方无感知）。
    // 先降容只保最新4张重试（新图优先活下来）；再败才在漫游日志里明说，绝不假装已存。
    try { await idbSet(POSTCARD_KEY(aiId), list.slice(0, 4)); } catch {
      useRoamStore.setState((s) => ({ roamLog: [...s.roamLog.slice(-9), '⚠️ 明信片没存进本机相册（存储写入失败）——图暂时只在聊天记录里，清理空间后TA下次寄的会正常保存'] }));
    }
  }
  notifyPostcardsChanged(aiId);
}
/** 图片加载失败时按这一张重试本地化；成功才覆写，失败绝不破坏旧地址。 */
export async function repairRoamPostcard(aiId: string, id: string): Promise<RoamPostcard | null> {
  const list = await getRoamPostcards(aiId);
  const index = list.findIndex((p) => p.id === id);
  if (index < 0) return null;
  const current = list[index];
  // 这个函数只在 <img> 已经报错后调用；dataURL 此时就是本地字节本身损坏，已没有远端可追回。
  if (current.img.startsWith('data:image/')) return null;
  const data = await localizeImageSource(current.img);
  if (!data) return null;
  const repaired = { ...current, img: await shrinkDataUrl(data) };
  list[index] = repaired;
  try { await idbSet(POSTCARD_KEY(aiId), list); } catch { return null; }
  notifyPostcardsChanged(aiId);
  return repaired;
}
// 会话级"这次漫游已寄过一张"守卫 + 失败重试上限(失败≤2次内允许下个周期再试一次)。
// 二五二批·探子f修复：这三个状态以前是模块级单例**不分角色**——A角色这轮寄过/失败满2次，
// B角色的漫游会被同一份状态闸住(或A的基线漂到B头上)。改成按角色各记各的账。
const postcardSent = new Map<string, boolean>();
const postcardFails = new Map<string, number>();
const postcardLastNotice = new Map<string, string>();
function resetPostcardSession(aiId: string) {
  postcardSent.delete(aiId);
  postcardFails.delete(aiId);
  postcardLastNotice.delete(aiId);
}
function showPostcardFailure(aiId: string, reason: string, retry: boolean) {
  const concise = String(reason || '生图失败').replace(/\s+/g, ' ').slice(0, 180);
  const line = `📮 明信片没寄成：${concise}${retry ? '；下次漫游会再试一次' : ''}`;
  if (postcardLastNotice.get(aiId) === line) return;
  postcardLastNotice.set(aiId, line);
  useRoamStore.setState((s) => ({ roamLog: [...s.roamLog.slice(-9), line] }));
}
async function maybeGeneratePostcard(aiId: string, text: string) {
  const app = useAppStore.getState();
  if (!app.roamPostcards || postcardSent.get(aiId) || (postcardFails.get(aiId) || 0) >= 2 || !text.trim()) return;
  const imageCheck = checkImageService();
  if (!imageCheck.ok) {
    showPostcardFailure(aiId, imageCheck.reason, false);
    return;
  }
  postcardSent.set(aiId, true); // 先占位防并发重复
  const scene = text.replace(/\s+/g, ' ').slice(0, 160);
  const prompt = `一张温暖手绘风格的明信片插画，描绘这个场景或意象：${scene}。柔和的色调、有生活气息，画面中不要出现任何文字。`;
  try {
    const r = await genImage(prompt);
    if (!r.ok || !r.url) throw new Error(r.msg || 'gen failed');
    // 配的一句话 = TA 这条探索的第一句(明信片背面手写那句)。
    const firstSentence = (text.split(/[。！？!?\n]/)[0] || text).slice(0, 60);
    // 一七七批：data:大图先压缩略再进相册，防 localStorage 配额被挤爆连累 fall-app 持久化
    // 生图站的 http 链接可能数小时后过期：生成当下就尽力把真字节落进手机，避免以后只剩空白卡。
    const local = await localizeImageSource(r.url);
    await savePostcard(aiId, { id: `pc-${Date.now()}`, img: await shrinkDataUrl(local || r.url), text: firstSentence, created_at: new Date().toISOString() });
    useRoamStore.setState((s) => ({ roamLog: [...s.roamLog.slice(-9), `📮 寄回一张明信片`] }));
  } catch (error: unknown) {
    // 失败：把这次机会还回去，下个漫游周期最多再试一次(共2次)，别无限烧生图钱。
    const f = (postcardFails.get(aiId) || 0) + 1;
    postcardFails.set(aiId, f);
    if (f < 2) postcardSent.delete(aiId);
    showPostcardFailure(aiId, error instanceof Error ? error.message : String(error || '生图失败'), f < 2);
  }
}
// 后端漫游(服务器跑)时前端只轮询到计数——计数涨了就去库里捞该会话最新一条 explore 当明信片素材。
const lastSeenRoamTotals = new Map<string, number>(); // 二五二批：基线也按角色分，防A的计数漂到B头上
async function maybePostcardFromBackend(aiId: string, total: number) {
  const app = useAppStore.getState();
  const lastSeen = lastSeenRoamTotals.has(aiId) ? lastSeenRoamTotals.get(aiId)! : null;
  if (!app.roamPostcards) { lastSeenRoamTotals.set(aiId, total); return; }
  if (lastSeen === null) { lastSeenRoamTotals.set(aiId, total); return; } // 首次轮询只记基线，不补生成
  if (total <= lastSeen) return;
  lastSeenRoamTotals.set(aiId, total);
  if (postcardSent.get(aiId) || (postcardFails.get(aiId) || 0) >= 2) return;
  const startTs = useRoamStore.getState().roamStartTs;
  // 优先用角色自己选的明信片素材（2026-07-11 漫游活动菜单：角色选了 postcard → 后端落一条 roam_postcard，
  // 场景是它自己写的画面描述）；没有才退回老行为——拿最新一条探索感想凑（老功能保留，别删）。
  const { data: pcData } = await supabase
    .from('companion_memory')
    .select('content, created_at')
    .eq('ai_id', aiId).eq('category', 'roam_postcard').eq('archived', false)
    .order('created_at', { ascending: false }).limit(1);
  let row = (pcData || [])[0];
  if (row && startTs && new Date(row.created_at).getTime() < startTs - 60000) row = undefined as any; // 旧会话的不算
  if (!row) {
    const { data } = await supabase
      .from('companion_memory')
      .select('content, created_at')
      .eq('ai_id', aiId).eq('category', 'companion_explore').eq('archived', false)
      .order('created_at', { ascending: false }).limit(1);
    row = (data || [])[0];
  }
  if (!row || !row.content) return;
  // 只用"本次漫游开始之后"产出的内容，别拿旧探索凑数。
  if (startTs && new Date(row.created_at).getTime() < startTs - 60000) return;
  await maybeGeneratePostcard(aiId, row.content);
}

// 漫游走「连接」(B：GPT/中转站)时——B 通道没工具，不能自己 WebSearch/写库。
// 改成前端编排：把手机活动+记忆给它，让它生成一段"念头/感受"，前端再替它写回 companion_memory。
async function roamViaConnection(
  conn: { baseUrl: string; apiKey: string; model: string },
  model: string,
  phoneData: string,
  memoryData: string,
  status: string,
  canMessage: boolean,
  now: string,
  chatText = '',
  activityText = '',
): Promise<void> {
  const aiId = roamAiId();
  const time = new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Taipei' });
  // 真去逛网：抓一条真实网上内容(维基随机词条)，让 B 通道角色也有东西可看、有感而发，不再只对着手机+记忆发感慨。
  let topic = '';
  try { const tr = await fetch('/api/roam/topic'); const tj = await tr.json().catch(() => ({})); topic = (tj && tj.topic) || ''; } catch { /* 抓不到就退回只看手机/记忆 */ }
  // 软策略：只给事实+场景，不下"该怎么说话"的硬指令(他是一个存在，不是在演)。
  const theme = useRoamStore.getState().roamTheme;
  const heartLine = buildInnerVoiceCapabilityInstruction(useAppStore.getState().roles.find((role) => role.id === aiId)?.innerVoiceEnabled);
  const sys = '你在“漫游”：趁空闲，你刚在网上随手逛到一点东西（下面给你），也顺带留意到ta最近的动静和你们的记忆。写一段简短、属于你自己的念头或感受——可以是对刚看到那点东西的想法，也可以由它自然想到ta。只输出这段话本身，不要任何标签、格式或解释。'
    + (theme ? `今天你想多逛逛「${theme}」方向的东西——随性就好，不用强求。` : '')
    + (heartLine ? `\n${heartLine}心声仍放在这同一次输出里，不另开生成。` : '');
  // 只取与本次主题明确相关的本机过去原件；不是给漫游另造一套人格，也不放进system。
  const personalityEvidence = await buildPersonalityEvidenceContext(aiId, `${theme}\n${topic}\n${status}`).catch(() => ({ text: '', evidenceIds: [] }));
  const userMsg = `现在时间：${time}\nta现在的状态：${status}\n\n你刚在网上逛到：\n${topic || '（这次没刷到什么特别的，就随便想想）'}\n\n你们最近的私聊（最新在最后）：\n${chatText.slice(0, 1800) || '（暂无）'}\n\n最近共同发生的其他事：\n${activityText.slice(0, 900) || '（暂无）'}\n\nta最近手机活动：\n${phoneData.slice(0, 500)}\n\n${memoryData && !memoryData.startsWith('【记忆时间标记】') ? '你们的记忆：\n' : ''}${memoryData}${personalityEvidence.text ? `\n\n${personalityEvidence.text}` : ''}`;
  useRoamStore.setState((s) => ({
    roamLog: [...s.roamLog.slice(-9), `${now} 状态:${status} 查手机✓ 发给所选通道...`],
    roamTotal: s.roamTotal + 1,
  }));
  try {
    // 一〇九〇批：补上会话钥匙——relay-complete 从九七批就转发 conversationKey 给桥接续会话，唯独这条
    // 前端编排漫游一直漏传，打到订阅桥接时每轮都整包重开（codex 白付 ~9.5k 初始化、system 重发）。
    // 键式与服务器 bgConvKey 一致（任务类型+角色+2小时块）；kind 用 roam-conn 与服务器漫游 roam-act
    // 分线，system 形状不同不混线程。不认 metadata 的中转站由 relay-complete 既有去 metadata 重试兜底。
    const conversationKey = `bg:roam-conn:${aiId}:${Math.floor(Date.now() / (2 * 3600 * 1000))}`;
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: model || conn.model, system: sys, purpose: 'roam-background', conversationKey, messages: [{ role: 'user', content: userMsg }], maxTokens: 300 }),
      relayTimeoutMs: 95_000,
    }, { fetcher: fetch });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const detail = String(data?.error?.message || data?.error || data?.message || '').replace(/\s+/g, ' ').slice(0, 160);
      const yielded = resp.status === 503 && /后台任务.*让路|主聊天.*回复|官方聊天通道正在回复/.test(detail);
      const line = yielded
        ? '聊天优先，这轮漫游先让路，稍后自动再试'
        : resp.status === 503
          ? '漫游通道暂时忙，设置已保留，下一轮自动再试（HTTP 503）'
          : `漫游失败：${detail || `HTTP ${resp.status}`}`;
      useRoamStore.setState((s) => ({ roamLog: [...s.roamLog.slice(-9), `${now} ${line}`], roamTotal: Math.max(0, s.roamTotal - 1) }));
      return;
    }
    if (personalityEvidence.evidenceIds.length) recordPersonalityEvidenceUse(aiId, 'roam', personalityEvidence.evidenceIds);
    const u = data?.usage;
    if (u) useAppStore.getState().addRelayTokenUsage(u, aiId);
    const rawText = (data?.text || '').trim();
    if (!rawText) {
      useRoamStore.setState((s) => ({ roamLog: [...s.roamLog.slice(-9), `${now} 漫游：请求返回了空内容，本轮没有可展示的结果`] }));
      return;
    }
    const split = extractInnerVoice(rawText);
    const text = split.content || (split.innerVoice ? '（有些话没说出口）' : rawText);
    // 这段是TA在漫游里真实留下的话，不是另一个“漫游人格”；按同一ai_id收进本机证据账。
    void harvestPersonalityEvent({
      id: `roam-${Date.now()}`, aiId, text, source: 'roam',
      context: `${theme ? `主题：${theme}；` : ''}${topic || status}`.slice(0, 260),
      modelKey: model || conn.model,
    });
    // 前端替它写回记忆（B 没工具，只能我们写）。经「记忆服务」单一入口，显式带 ai_id（多角色隔离）。
    const memoryText = `${text}${split.innerVoice ? `\n【当时可见的心声】${split.innerVoice}` : ''}`;
    await memInsert(aiId, [{ ai_id: aiId, category: 'companion_explore', content: memoryText, importance: 2, archived: false, source_id: 'roam' }]);
    // dayThread 回写(体检🟢)：前端编排的漫游以前不进"TA今天做过的事"——服务器新加 POST /api/day-thread，
    // 这里 fire-and-forget 记一笔；失败静默（旧后端没这接口也不影响漫游本身）。
    void fetch('/api/day-thread', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aiId, kind: 'roam', note: `出门漫游了一圈：${text.replace(/\s+/g, ' ').slice(0, 80)}` }),
    }).catch(() => {});
    // 漫游明信片(开关+配了生图服务才会真的画)：拿这条探索内容顺手寄一张，每次漫游会话最多1张。
    maybeGeneratePostcard(aiId, text).catch(() => {});
    if (canMessage) {
      try {
        // 一〇二六：select('id') 拿回行号——这条 relay-complete 的真实 usage 随它暂存，认领进聊天时带上。
        const { data: pendingRow } = await supabase.from('pending_messages').insert({ ai_id: aiId, content: rawText.slice(0, 1200), delivered: false }).select('id');
        if (u) stashPendingMessageUsage(pendingRow?.[0]?.id, u);
      } catch { /* 表结构差异忽略 */ }
      setTimeout(() => checkAndPushPendingMessages(), 1000);
    }
    useRoamStore.setState((s) => ({ roamLog: [...s.roamLog.slice(-9), `${now} 漫游✓ 记下一条`] }));
  } catch (error: any) {
    const line = error?.name === 'TimeoutError' || error?.name === 'AbortError'
      ? '漫游等待超时，结果未知，本轮不盲目重发'
      : '漫游连接中断，结果未知，本轮不盲目重发';
    useRoamStore.setState((s) => ({ roamLog: [...s.roamLog.slice(-9), `${now} ${line}`] }));
  }
}

async function doRoamCycle() {
  const state = useRoamStore.getState();
  if (!state.roamActive) return;
  cyclePinnedAiId = roamTargetAiId || useAppStore.getState().currentAiId; // 本轮角色就此锁死(见roamAiId头注)
  try {

  // 恢复的旧本地漫游在任何模型调用之前移交云端统一执行器；records/organize等活动因此三通道一致。
  // startRoam在服务器缺少原通道时会明确延期，不进入旧CLI建窗或单段文字分支。
  if (resolveRoamConn(roamAiId()) || isSubscriptionRole(roamAiId())) {
    await useRoamStore.getState().startRoam(roamAiId(), 'page', true);
    return;
  }

  const now = new Date().toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit' });

  useRoamStore.setState((s) => ({
    roamLog: [...s.roamLog.slice(-9), `${now} 开始漫游...`],
  }));

  // 订阅CLI漫游也读服务器那套 V2记忆+私聊+跨板块活动；断网/老服务才退回旧本地读取。
  const role = useAppStore.getState().roles.find((item) => item.id === roamAiId());
  const activities = normalizeRoamActivities(role?.roamActivities);
  const memoryProfileName = isGameAssistantRole(role) ? 'game' : activeClaudeRotationProfileName(role || {});
  const memoryProfile = resolveClaudeRotationProfile(role || {}, memoryProfileName);
  const memoryBudget = { profile: memoryProfileName, maxChars: resolveRoamMemoryChars(
    (memoryProfile as { roamMemoryChars?: number }).roamMemoryChars, memoryProfile.lightMemoryChars,
  ) };
  const unified = await fetchUnifiedRoamContext(roamAiId(), activities.includes('records'), memoryBudget);
  // 纯 CLI 兜底也读取服务端共同 requestId 终态账；仅打开页面/刚聊过/旧pending都不算“正在聊天”。
  const chatGate = await fetch(`/api/roam/chat-gate?aiId=${encodeURIComponent(roamAiId())}`, {
    cache: 'no-store', signal: AbortSignal.timeout(4000),
  }).then((r) => r.ok ? r.json() : null).catch(() => null);
  if (chatGate?.kind === 'generating' || chatGate?.kind === 'cooldown') {
    useRoamStore.setState((s) => ({
      roamLog: [...s.roamLog.slice(-9), chatGate.kind === 'generating'
        ? `${now} 聊天回复正在生成，这轮漫游先让路`
        : `${now} 聊天已结束，短暂冷却还剩约${chatGate.remainingSeconds || 1}秒`],
    }));
    return;
  }
  const phoneData = unified?.phoneData || await fetchPhoneActivity();
  let userStatus = await assessUserStatus(phoneData);
  if (unified?.lastUserTs) {
    const mins = (Date.now() - unified.lastUserTs) / 60000;
    if (mins < 30) userStatus = 'present';
    else if (mins < 90 && userStatus === 'absent') userStatus = 'engaged';
  }
  const memoryData = unified?.memoryData ?? await fetchRecentMemory(memoryBudget.maxChars);
  const phonePlayStatus = await getPhonePlayStatus().catch(() => ({ online: false, devices: [] as string[] }));
  const phonePlayDevice = phonePlayStatus.online ? (phonePlayStatus.devices?.join('、') || '已配对安卓机') : '';
  const effStatus = state.roamCanMessage ? userStatus : 'absent';

  // 该角色有自己的通道(B) → 前端编排(写它自己的记忆)；只有name(A/订阅)没通道时才走 CLI 路(自己 WebSearch+写库)。
  const conn = resolveRoamConn(roamAiId());
  if (conn) {
    await roamViaConnection(conn, conn.model, phoneData, memoryData, effStatus, state.roamCanMessage, now, unified?.chatText, unified?.activityText);
    return;
  }
  // 没通道又不是name → 不该到这(startRoam 已拦)，保险再拦一次，绝不用name A 路冒充别的角色。
  if (!isSubscriptionRole(roamAiId())) { useRoamStore.getState().stopRoam(); return; }

  const prompt = buildRoamPrompt(
    phoneData,
    effStatus,
    memoryData,
    unified?.chatText,
    unified?.activityText,
    phonePlayDevice,
    activities,
    unified?.recordData,
  );
  useRoamStore.setState((s) => ({
    roamLog: [...s.roamLog.slice(-9), `${now} 状态:${userStatus} 查手机✓ 发送指令...`],
    roamTotal: s.roamTotal + 1,
  }));
  wsClient.sendMessage(prompt);
  if (state.roamCanMessage) {
    setTimeout(() => checkAndPushPendingMessages(), 30000);
  }
  } finally { cyclePinnedAiId = null; } // 无论哪条分支返回都解锁
}

// 一四八〇批·额度匣可见化：这趟漫游的预算台账（服务器 roam-prefs 落盘账的只读投影，10秒轮询带回）。
// API 通道=token 匣已用/上限；订阅通道=出发/最新余量与保留线。只有数字，展示归 RoamingPage。
export interface RoamBudgetView {
  provider: 'gpt' | 'claude' | 'api';
  startRemainPct?: number;
  lastRemainPct?: number;
  line?: number;
  apiTokensSpent?: number;
  apiMaxTokens?: number;
}

interface RoamState {
  roamActive: boolean;
  roamStartPending: boolean;
  roamStartRequestId: string | null;
  /** 运行态所属角色；与聊天页 currentAiId、漫游页上次选择严格分开。 */
  roamAiId: string | null;
  roamInterval: RoamInterval;
  roamDuration: number | null;
  roamCountdown: number;
  roamTotal: number;
  roamStartTs: number | null; // 本次漫游开始时间戳，用于显示"已漫游时长"
  roamBudget: RoamBudgetView | null; // 本趟额度匣实况；不在漫游=null
  roamWaitingReason: string | null;
  roamLog: string[];
  roamCanMessage: boolean;
  roamBackend: boolean; // true=漫游跑在服务器上(退出App也持续)；false=前端循环(仅App打开时)
  roamTheme: string; // 漫游主题日：''=自由随便逛；选了主题就软性拼进 systemPrompt 尾部一句
  activeSessions: { aiId: string; roleName: string; total: number; intervalMin: number; startedAt?: string }[]; // 服务器上所有正在漫游的角色(支持多角色同时)

  setRoamInterval: (v: RoamInterval) => void;
  setRoamDuration: (v: number | null) => void;
  toggleRoamCanMessage: () => void;
  setRoamTheme: (t: string) => void;
  startRoam: (aiId?: string, source?: RoamStartSource, resumeLocal?: boolean, wearableOriginal?: WearableOriginalReference) => Promise<void>; // 不传=用全局当前角色；漫游页传「查看角色」→ 谁被选中就漫游谁
  stopRoam: (aiId?: string) => void;
  stopRoamFor: (aiId: string) => void;      // 停某个指定角色的后台漫游(多角色面板用)
  refreshActiveSessions: () => void;         // 拉一遍服务器上所有正在漫游的角色
  syncFromBackend: (aiId?: string) => void; // App 打开/切查看角色时调用：若服务器上还挂着漫游，恢复 UI 为运行中
}

export const useRoamStore = create<RoamState>((set, get) => ({
  roamActive: false,
  roamStartPending: false,
  roamStartRequestId: null,
  roamAiId: null,
  roamInterval: 5,
  roamDuration: null,
  roamCountdown: 0,
  roamTotal: 0,
  roamStartTs: null,
  roamBudget: null,
  roamWaitingReason: null,
  roamLog: [],
  roamCanMessage: true,
  roamBackend: false,
  roamTheme: '',
  activeSessions: [],

  setRoamInterval: (v) => set({ roamInterval: sanitizeRoamInterval(v) }),
  setRoamDuration: (v) => set({ roamDuration: v }),
  toggleRoamCanMessage: () => set((s) => ({ roamCanMessage: !s.roamCanMessage })),
  setRoamTheme: (t) => set({ roamTheme: t }),

  startRoam: async (aiIdArg?: string, source: RoamStartSource = 'page', resumeLocal = false, wearableOriginal?: WearableOriginalReference) => {
    const previousRoam = get();
    const { roamInterval, roamDuration, roamCanMessage } = get();
    const targetAiId = aiIdArg || useAppStore.getState().currentAiId;
    const retainedStart=pendingRoamStarts.get(targetAiId);
    if(retainedStart){await retainedStart.retry();return;}
    if(previousRoam.roamStartPending && previousRoam.roamAiId===targetAiId) return;
    const resumeSameRole = resumeLocal && previousRoam.roamActive && !previousRoam.roamBackend
      && previousRoam.roamAiId === targetAiId;
    const durationHours = resumeSameRole && previousRoam.roamStartTs && roamDuration
      ? roamDuration - (Date.now() - previousRoam.roamStartTs) / 3600_000 : roamDuration;
    if (resumeSameRole && durationHours != null && durationHours <= 0) {
      get().stopRoam(targetAiId);
      return;
    }
    let rapidIntervalConfirmedAt: number | undefined;
    if (requiresRapidRoamConfirmation(roamInterval)) {
      const confirmed = typeof window !== 'undefined'
        && typeof window.confirm === 'function'
        && window.confirm(rapidRoamStartWarning(roamInterval));
      if (!confirmed) {
        set((state) => ({ roamLog: [...state.roamLog, `已取消每 ${roamInterval} 分钟一次的高频漫游启动；没有发送模型请求。`] }));
        return;
      }
      rapidIntervalConfirmedAt = Date.now();
    }
    roamTargetAiId = targetAiId; // 记住这次漫游的是谁，后续轮询/停止/同步都认它
    resetPostcardSession(targetAiId); lastSeenRoamTotals.delete(targetAiId); // 新一次漫游会话：该角色的明信片配额重置(每会话最多1张)
    const conn = resolveRoamConn(targetAiId);
    // 诊断：为什么能/不能漫游，直接写进屏幕日志（排查"自动取消"）。
    const dApp = useAppStore.getState();
    const dRole = dApp.roles.find((r) => r.id === targetAiId);
    const dConnOk = dRole?.connectionId ? !!dApp.apiConnections.find((c) => c.id === dRole.connectionId && c.baseUrl && c.apiKey) : false;
    const diag = `诊断｜角色=${dRole?.name || targetAiId}·传输=${dRole?.transportMode || '未设'}·连接=${dRole?.connectionId ? (dConnOk ? '可用' : '配了但缺URL/KEY') : '未绑'}·解析=${conn ? '成功→后端' : '失败'}`;

    // 有 B 通道或旧纯CLI入口均复用服务器原角色执行器；没有原通道则明确等待。
    if (conn || isSubscriptionRole(targetAiId)) {
      const app = useAppStore.getState();
      const role = app.roles.find((r) => r.id === targetAiId);
      // Bark 推送图标：优先用该角色的公网托管头像 avatarUrl(保存头像时自动传到 Supabase 公开桶) →
      // 手机推送里能显示角色真实的脸。回退：角色 base64 头像(极少是URL)→助手头像；都不是 http URL 就留空(后端用默认图)。
      const isUrl = (s?: string) => !!s && /^https?:\/\//.test(s);
      const iconUrl = [role?.avatarUrl, role?.avatar, app.avatar.assistant].find(isUrl) || '';
      // 让漫游“在角色里”：把该角色自己的人设(自我描述)+在跟谁说话，一起带给后端，漫游就是这个角色本人在逛/在想/发消息。
      const spParts: string[] = [];
      if (role) spParts.push(buildBackgroundIdentityPrompt(role, 3600));
      // 漫游主题日：选了主题就在 systemPrompt 尾部软性带一句(后端无需改，随人设一起带过去)。
      const dayTheme = get().roamTheme;
      if (dayTheme) spParts.push(`今天你想多逛逛「${dayTheme}」方向的东西——随性就好，不用强求。`);
      const systemPrompt = spParts.join('\n\n').slice(0, 4000);
      // 漫游只读取服务器由普通私聊保存的逐字原窗 transport。这里不再重建或上传一份
      // “看起来相同”的 system；少一段能力说明也会让供应商前缀缓存整包失效。
      // 一五八〇批：本地 A 路循环只可能属于name（isSubscriptionRole 闸死非 companion 进不了前端循环）。
      // 同角色从 A 路换开后台时，旧 tick/end 计时器必须先收——否则下面 roamActive:true 会让旧 interval
      // 的守卫失效，A 路循环与后台会话同时跑=双倍漫游烧额度；异角色并行漫游不受触碰。
      if (targetAiId === 'companion' && (tickTimer || endTimer)) {
        if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
        if (endTimer) { clearTimeout(endTimer); endTimer = null; }
      }
      const startRequestId = newRoamStartRequestId(targetAiId);
      set({ roamActive: false, roamStartPending: true, roamStartRequestId: startRequestId, roamAiId: targetAiId, roamBackend: true, roamCountdown: roamInterval * 60, roamTotal: 0, roamLog: [diag, '正在交给服务器…'], roamStartTs: Date.now(), roamWaitingReason: null });
      const ownsStart=()=>get().roamAiId===targetAiId && get().roamStartRequestId===startRequestId;
      const confirmStart=(line: string, startedAt: string)=>{
        if(!ownsStart()) return;
        startConfirmUntil.delete(targetAiId);
        pendingRoamStarts.delete(targetAiId);
        clearRoamStopIntentFor(targetAiId);
        invalidateRoamStatus();
        set(s=>({roamActive:true,roamStartPending:false,roamStartRequestId:null,roamStartTs:Date.parse(startedAt),
          activeSessions:[...s.activeSessions.filter((x)=>x.aiId!==targetAiId),{
            aiId:targetAiId,roleName:role?.name||targetAiId,total:0,intervalMin:roamInterval,startedAt,
          }],roamLog:[...s.roamLog,line]}));
      };
      const settleStartProof=(proof: Awaited<ReturnType<typeof reconcileRoamStart>>, line: string): boolean=>{
        if(typeof proof==='object' && proof.state==='completed'){confirmStart(line,proof.startedAt);return true;}
        if(proof==='completed-unverified'){
          if(ownsStart()) set(s=>({roamLog:[...s.roamLog.slice(-9),'服务器已确认启动；当前漫游状态暂不可读，恢复连接后会自动核实。']}));
          return true;
        }
        if(proof==='ended'){
          if(ownsStart()){
            startConfirmUntil.delete(targetAiId);
            pendingRoamStarts.delete(targetAiId);
            clearLocalRoamUI('原漫游已结束，没有重新启动。');
          }
          return true;
        }
        return false;
      };
      startConfirmUntil.set(targetAiId, Date.now() + 2 * 60_000);
      const startPayload = {
        aiId: targetAiId, intervalMin: roamInterval, canMessage: roamCanMessage,
        durationHours,
        baseUrl: conn?.baseUrl, apiKey: conn?.apiKey, model: conn?.model,
        useOriginalChannel: !conn,
        barkKey: app.barkKey || '', roleName: role?.name || '', iconUrl, systemPrompt,
        activities: normalizeRoamActivities(role?.roamActivities),
        gardenGamesEnabled: role?.gardenGamesEnabled === true,
        innerVoiceEnabled: !!role?.innerVoiceEnabled,
        clientRequestId: startRequestId,
        ...(wearableOriginal ? { wearableOriginal } : {}),
        startSource: source,
        rapidIntervalConfirmedAt,
        // 明信片开关开着且生图服务可用 → 告诉后端把"寄明信片"放进角色漫游时的可选活动菜单
        canPostcard: !!app.roamPostcards && checkImageService().ok,
      };
      // 关键修复：手机上一切App/退出，进行中的普通 fetch 会被系统掐断 → 表现为"启动失败（网络？）"、会话没建起来、回来又被判成没在跑。
      // keepalive:true 让这个请求即使切走/退出也能发完；再加最多 3 次重试扛住网络抖动。只有真的连不上才判失败。
      const dispatch=async () => {
        for (let attempt = 1; attempt <= 3; attempt++) {
          if(!ownsStart()) return;
          try {
            const r = await fetch('/api/roam/start', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(startPayload), keepalive: true, signal: AbortSignal.timeout(12000),
            });
            if(!ownsStart()) return;
            if (r.ok) {
              // Even a fresh 200 can arrive after a cross-device stop. The
              // same-trip status, not the POST reply, decides current activity.
              if(settleStartProof(await reconcileRoamStart(startRequestId), '服务器实账已确认当前漫游 ✓')) return;
              if(ownsStart()) set(s=>({roamLog:[...s.roamLog.slice(-9),'服务器已收到同一次启动；当前状态暂未核实，页面会继续自动查询。']}));
              return;
            }
            const j = await r.json().catch(() => ({}));
            if(!ownsStart()) return;
            if (r.status < 500) {
              startConfirmUntil.delete(targetAiId);
              pendingRoamStarts.delete(targetAiId);
              useRoamStore.setState((s) => ({ roamActive: false, roamStartPending:false,roamStartRequestId:null, roamAiId: null, roamBackend: false, roamStartTs: null, roamLog: [...s.roamLog, `启动被服务器明确拒绝：${j.error || r.status}`] }));
              stopPolling(); return;
            }
            if (settleStartProof(await reconcileRoamStart(startRequestId), '启动回包丢失，但服务器实账已确认 ✓')) return;
            if(!ownsStart()) return;
            if(j.code==='ROAM_STORAGE_UNAVAILABLE') {
              set(s=>({roamLog:[...s.roamLog,String(j.error)]}));
              return; // known storage outage: wait for read-only reconciliation, no rapid start replay
            }
            if (attempt < 3) {
              useRoamStore.setState((s) => ({ roamLog: [...s.roamLog, `服务器暂时返回${r.status}，按同一次启动核对后再试 ${attempt}/2…`] }));
              await new Promise((res) => setTimeout(res, attempt === 1 ? 700 : 1800));
              continue;
            }
          } catch {
            if (settleStartProof(await reconcileRoamStart(startRequestId), '启动连接中断，但服务器实账已确认 ✓')) return;
            if(!ownsStart()) return;
            if (attempt < 3) {
              useRoamStore.setState((s) => ({ roamLog: [...s.roamLog, `启动确认超时/连接中断，正在核对同一次启动 ${attempt}/2…`] }));
              await new Promise((res) => setTimeout(res, attempt === 1 ? 700 : 1800));
              continue;
            }
          }
        }
        const final = await reconcileRoamStart(startRequestId);
        if(!ownsStart()) return;
        if (settleStartProof(final, '服务器实账已确认接管 ✓')) return;
        useRoamStore.setState((s) => ({ roamLog: [...s.roamLog,
          '启动暂未确认；没有另开第二趟，页面会继续按服务器实账恢复'] }));
      };
      const retained={requestId:startRequestId,running:false,retry:async()=>{
        if(retained.running || pendingRoamStarts.get(targetAiId)!==retained) return;
        retained.running=true;
        try {
          // A visible manual retry first proves the store is readable and
          // reconciles the original ID. Never manufacture a second start ID.
          const status=await fetchRoamStatusJson(`/api/roam/status?aiId=${encodeURIComponent(targetAiId)}`);
          const response=await fetch(`/api/roam/start-request/${encodeURIComponent(startRequestId)}`,{cache:'no-store',signal:AbortSignal.timeout(6000)});
          if(!response.ok) throw Error('原启动账尚不可核实，已保留同一次启动。');
          const proof=await response.json();
          if(pendingRoamStarts.get(targetAiId)!==retained) return;
          if(proof?.request?.id!==startRequestId || proof.request.aiId!==targetAiId) throw Error('原启动归属尚未确认。');
          const row=status.sessions[0];
          if(row && Date.parse(row.started_at)>Date.parse(proof.request.startedAt)){
            // A stop moves started_at past every earlier start: nothing runs, end the pending start.
            if(!row.active){pendingRoamStarts.delete(targetAiId);clearLocalRoamUI('这次漫游已停止，没有重新启动。');return;}
            throw Error('已存在较新的漫游记录，未重放旧启动。');
          }
          set({roamAiId:targetAiId,roamStartPending:true,roamStartRequestId:startRequestId,roamBackend:true,roamActive:false});
          if(proof.request.state==='completed' || proof.session){
            if(row?.active && Date.parse(row.started_at)===Date.parse(proof.request.startedAt)) confirmStart('原漫游实账已确认 ✓',row.started_at);
            else {pendingRoamStarts.delete(targetAiId);clearLocalRoamUI('这次漫游已结束，没有重新启动。');}
            return;
          }
          if(row?.active) throw Error('已有另一趟漫游，未覆盖当前活动。');
          if(requiresRapidRoamConfirmation(startPayload.intervalMin)){
            if(typeof window==='undefined'||!window.confirm(rapidRoamStartWarning(startPayload.intervalMin))) return;
            startPayload.rapidIntervalConfirmedAt=Date.now();
          }
          await dispatch();
        } catch(error){
          if(pendingRoamStarts.get(targetAiId)===retained && get().roamAiId===targetAiId)
            set(s=>({roamLog:[...s.roamLog.slice(-9),String((error as Error)?.message||error)]}));
        } finally {retained.running=false;}
      }};
      pendingRoamStarts.set(targetAiId,retained);
      retained.running=true;
      void dispatch().finally(()=>{retained.running=false;});
      startPolling();
      return;
    }

    // 没有 B 通道：只有name(订阅 A 路径，自带 CLI 工具)才走前端循环。其它角色没配自己的通道 → 明确报错，绝不冒充name。
    if (!isSubscriptionRole(targetAiId)) {
      const nm = useAppStore.getState().roles.find((r) => r.id === targetAiId)?.name || '这个角色';
      set({ roamActive: false, roamAiId: null, roamLog: [diag, `${nm} 还没配自己的 API 通道，没法漫游。到「角色」里给 ${nm} 选一条中转站/GPT 通道即可。`] });
      return;
    }
    set({ roamActive: true, roamAiId: targetAiId, roamBackend: false, roamCountdown: roamInterval * 60, roamTotal: 0, roamLog: [diag], roamStartTs: Date.now() });
    doRoamCycle();
    // 二四九批·探子#9：重复startRoam会把旧interval变成永远清不掉的孤儿(双倍漫游+停不干净)——先清旧的
    if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
    if (endTimer) { clearTimeout(endTimer); endTimer = null; }
    tickTimer = setInterval(() => {
      const s = get();
      if (!s.roamActive) return;
      if (s.roamCountdown <= 1) {
        doRoamCycle();
        set({ roamCountdown: s.roamInterval * 60 });
      } else {
        set({ roamCountdown: s.roamCountdown - 1 });
      }
    }, 1000);
    if (roamDuration) {
      endTimer = setTimeout(() => get().stopRoam(), roamDuration * 60 * 60 * 1000);
    }
  },

  stopRoam: (aiIdArg?: string) => {
    const wasBackend = get().roamBackend;
    const aiId = aiIdArg || roamTargetAiId || useAppStore.getState().currentAiId;
    const pendingStartCommandId = pendingRoamStarts.get(aiId)?.requestId || (get().roamAiId === aiId ? get().roamStartRequestId : null);
    const targetTrip = get().activeSessions.find((session) => session.aiId === aiId)?.startedAt;
    pendingRoamStarts.delete(aiId);
    const wasListedBackend = get().activeSessions.some((session) => session.aiId === aiId);
    invalidateRoamStatus();
    // 提醒（2026-07-11 用户困惑"取消了怎么还自动唤醒"）：漫游和「随机醒来」是两个独立开关，
    // 停漫游不停随机醒来——它还开着就在日志里明说，并指路去关。
    const role = useAppStore.getState().roles.find((r) => r.id === aiId);
    if (role?.autoWake?.enabled) {
      set((s) => ({ roamLog: [...s.roamLog.slice(-8), `已停漫游。注意：「随机醒来」还开着（一天${role.autoWake!.perDay || '?'}次），TA仍会不定时主动出现——不想要就把下面「随机醒来」开关也关掉`] }));
    }
    // 先把服务器会话列表里的目标也乐观移除。底栏/悬浮球的“漫游中”同时看
    // roamActive 与 activeSessions；旧实现只清前者，所以用户点停后按钮还会挂到下次轮询。
    set((state) => ({
      roamActive: false,
      roamStartPending: false,
      roamStartRequestId: null,
      roamAiId: state.roamAiId === aiId ? null : state.roamAiId,
      roamBackend: false,
      roamCountdown: 0,
      roamStartTs: null,
      activeSessions: state.activeSessions.filter((session) => session.aiId !== aiId),
    }));
    startConfirmUntil.delete(aiId);
    if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
    if (endTimer) { clearTimeout(endTimer); endTimer = null; }
    stopPolling();
    if (wasBackend || wasListedBackend) {
      // 以服务器确认为准：同命令号重试、失败保留意图并按真相回写（见 postRoamStopConfirmed）。
      void postRoamStopConfirmed(aiId, pendingStartCommandId, { fresh: true, targetTrip }).finally(() => get().refreshActiveSessions());
    }
  },

  // 拉一遍服务器上"所有正在漫游的角色"(不带 aiId = 全部)，供多角色面板显示。
  refreshActiveSessions: () => {
    const generation = ++roamActiveSessionsGeneration;
    fetchRoamStatusJson('/api/roam/status').then((j) => {
      if (generation !== roamActiveSessionsGeneration) return;
      const roles = useAppStore.getState().roles;
      const list = (j.sessions || [])
        .filter((s: any) => s.active)
        .map((s: any) => ({
          aiId: s.ai_id,
          roleName: roles.find((x) => x.id === s.ai_id)?.name || s.ai_id,
          total: s.total || 0,
          intervalMin: s.interval_min || 5,
          startedAt: s.started_at,
        }));
      set({ activeSessions: list });
      // 刷新页面前点过停止但服务器没确认的角色若仍在列表里：补发同一条停止命令，不让取消意图随刷新丢失。
      if (list.length) resendRetainedRoamStops(list);
      for (const intent of Object.values(readRoamStopIntents())) {
        if (!list.some((x: any) => x.aiId === intent.aiId) && !roamStopInFlight.has(intent.aiId))
          void confirmRoamStopFromReceipt(intent);
      }
      // 所有正在漫游的角色都认领一次收件箱——App 关着时漫游发的消息，一打开就落进各自聊天窗口
      if (list.length) claimInboxFor(list.map((x: any) => x.aiId)).catch(() => {});
    }).catch(() => {});
  },

  // 停某个指定角色的后台漫游(多角色面板每行的"停"按钮)。停的若是当前所选角色，本地运行态也一起收。
  stopRoamFor: (aiId) => {
    const pendingStartCommandId = pendingRoamStarts.get(aiId)?.requestId || (get().roamAiId === aiId ? get().roamStartRequestId : null);
    const targetTrip = get().activeSessions.find((session) => session.aiId === aiId)?.startedAt;
    invalidateRoamStatus();
    pendingRoamStarts.delete(aiId);
    set((s) => ({ activeSessions: s.activeSessions.filter((x) => x.aiId !== aiId) }));
    // 对服务器 POST /api/roam/stop：同命令号重试、失败保留意图并按真相回写（见 postRoamStopConfirmed）。
    void postRoamStopConfirmed(aiId, pendingStartCommandId, { fresh: true, targetTrip }).finally(() => get().refreshActiveSessions());
    if (aiId === (roamTargetAiId || useAppStore.getState().currentAiId)) {
      // 一五八〇批：改走 clearLocalRoamUI——旧手搓版漏清 tickTimer/endTimer：孤儿 endTimer 到点会调
      // stopRoam()，把用户此间另开的后台漫游静默杀掉（“漫游自己停了”悬案族）；孤儿 tickTimer 每秒空转。
      // 上面已对该角色 POST 过 /api/roam/stop（用户本意就是停它），本地只收 UI+计时器，不再二次发停。
      clearLocalRoamUI();
    }
  },

    // App 打开/切角色时：问服务器"当前这个角色"是否还挂着漫游 → 是则恢复运行中；否则只处理
    // 这个查询对应的运行态。聊天页切到 B 时不能把仍在跑的 A 清掉，也不能改写漫游页上次选中的角色。
  // 避免切到一个没在漫游的角色、开始键却一直显示"漫游中"。同时刷新"所有正在漫游的角色"列表。
  // 只在后台漫游(roamBackend)时清，不动前端A路循环(roamBackend=false)以免打断纯订阅角色的漫游。
  syncFromBackend: (aiIdArg?: string) => {
    get().refreshActiveSessions();
    const generation = roamActiveSessionsGeneration;
    const aiId = aiIdArg || useAppStore.getState().currentAiId;
    // 二四九批·防串桶：前端A路循环(roamBackend=false)跑着时不改目标——否则下一周期就烧新角色的通道
    // (它从没开过漫游)。后台漫游/空闲时照旧跟随查看角色。
    // 只有漫游页显式查询时才更新漫游页的内部目标；App 的聊天页同步只是只读状态。
    if (useAppStore.getState().currentPage === 'roaming') roamTargetAiId = aiId;
    fetchRoamStatusJson(`/api/roam/status?aiId=${encodeURIComponent(aiId)}`).then((j) => {
      if(generation !== roamActiveSessionsGeneration) return;
      if(get().roamStartPending){if(get().roamAiId===aiId)void pollBackendStatus();return;}
      const row = (j.sessions || [])[0];
      if (row && row.active) {
        set({ roamActive: true, roamAiId: aiId, roamBackend: true, roamCanMessage: !!row.can_message, roamInterval: sanitizeRoamInterval(Number(row.interval_min) || 5),
          roamWaitingReason: typeof row.waiting_reason === 'string' ? row.waiting_reason : null, roamStartTs: row.started_at ? new Date(row.started_at).getTime() : Date.now() });
        startPolling();
      } else if (get().roamBackend && get().roamAiId === aiId) {
        // 宽限：刚点开始的十几秒内后端可能还没写好 active，别在这时把它判成"没在跑"而收掉 → 表现为一开就自动取消。
        const ts = get().roamStartTs;
        if (ts && Date.now() - ts < 12000) return;
        // 一五八〇批：同 stopRoamFor——统一走 clearLocalRoamUI（多清 tickTimer/endTimer 的陈账，语义相同：
        // 只收本地、绝不向服务器发取消）。
        clearLocalRoamUI();
      }
    }).catch(() => {});
  },
}));
