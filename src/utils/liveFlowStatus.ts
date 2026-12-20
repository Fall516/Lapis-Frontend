// ── 〇九一一批·回合流程提示（整理记忆 / 自动开新窗口 / 存活提示）──────────────
// 纯状态模块：零网络、零轮询。所有提示都由 chatStore 里现成的事件流驱动：
//   · 整理记忆开始/失败 = 自动换血检查点（零模型原话落盘）的前置阶段
//   · 开新窗口开始/失败/沿用 = 检查点许可重发后的换窗阶段
//   · 整理完成 = 上游 system/compact_boundary 事件（官方压缩边界）
//   · 新窗口已就绪 = 换窗中槽位收到第一口正文/思考
//   · 回合静默(还在生成)不再由本卡重复：发送后输入框上方状态行(slot.statusText)
//     已有「已送达，正在生成…」/找回类阶段文案，新 token 一到即消失——只留输入框这一处。
// 幂等约定：同 id 且内容完全一致的提示，重复写入返回同一个 map 引用 → 组件不会闪屏。
// 文案红线：不得出现 额度/限流/配额/rate/百分比/% 等词（桥接失败提示正则可能误判）。
// Node 测试可直接 import：模块顶层不依赖 DOM；localStorage 通过参数注入。
//
// ── 〇九一一批·覆盖面矩阵（“看似卡住却无解释”的系统活动枚举）────────────────
// 1) 整理记忆（压缩） 开始:检查点蒸馏启动(chatStore recordFlowJournal 'memory-tidy')
//                    →「角色正在整理记忆…」；完成:system/compact_boundary →「整理完成，继续回复」；
//                    失败:检查点保存失败沿用旧窗 →「整理没有完成，已沿用原窗口继续回复」。
// 2) 自动开新窗口     开始:检查点许可重发(账本 'window-open')→「角色正在开新窗口…」；
//                    就绪:新窗首 token/正文/思考 →「新窗口已就绪」；
//                    失败:错误收口或极旧页面协议错 →「开新窗口没有完成，原窗口和消息都保留」；
//                    沿用:检查点失败/取消 → 上面的整理失败文案或「已取消，原窗口和消息都保留」。
// 3) 回合静默(还在生成) 由输入框上方的状态行(slot.statusText)直接呈现：
//                    发送后即有「已送达，正在生成…」；已有阶段文案时原样显示；新 token 一到即消失。
//                    玻璃卡不再重复该提示（用户反馈同一条信息出现两张卡，只保留输入框这一处）。
// 4) 排队等待         桥接 usage/stats 只有全局快照 claudeRunning/claudeWaiting（quota 卡轮询用），
//                    没有逐回合 phase 事件 → 不挂全局计数（会张冠李戴，违背“不误报”）；
//                    可推导的部分是群聊云计划槽 statusText（'已交给云端，等待这一位回复…'/
//                    '正在保护旧窗口记忆…'）→ 经第 3 条阶段文案原样呈现。
// 5) 冷启动整包重发   桥接 usage 的 cold*/bag* 字段是回合结束后的对账记录，不是回合内阶段事件；
//                    前端可观察的只有槽位在飞（'正在准备记忆与上下文…'/'已送达，正在生成…'/
//                    找回类文案）→ 全部经输入框状态行(slot.statusText)呈现，玻璃卡不重复。
// 6) 后台活动让路     记忆维护是 presence 上报+云端夜班调度（memoryMaintenancePresence），
//                    低优先级后台任务在桥接队列前就会被拒(shouldRejectLowPriorityBeforeQueue)，
//                    不会压住用户聊天回合 → 不误报，本批不发这类提示。
// 以上 4/5/6 的“事件源→文案→消失条件”同时由 liveFlowNotice0911.test.ts 的覆盖面用例锁住；
// 3 的单一呈现（输入框状态行）也由该用例断言「玻璃卡不再出现“还在生成”」锁定。

export type FlowNoticeKind = 'compaction' | 'rotation';
export type FlowNoticePhase = 'running' | 'done' | 'failed' | 'cancelled' | 'fallback';

export interface LiveFlowNotice {
  id: string;
  kind: FlowNoticeKind;
  phase: FlowNoticePhase;
  key: string;            // streamKey：单聊=角色id / 群聊=room:房间:成员
  aiId: string;
  roomId: string | null;
  requestId?: string;
  text: string;
  detail?: string;
  since: number;          // 本阶段开始时间
  expiresAt: number;      // 0=常驻（running）；>0=到点自动消失（done/failed/cancelled/fallback）
}

export type LiveFlowMap = Record<string, LiveFlowNotice>;

// 完成/失败/取消/沿用类提示的停留时长；到期自动消失，不残留。
export const LIVE_FLOW_DONE_MS = 6_000;
// 提示卡可见期间按需重算的最长节拍（审计 P2：全部消失即停表，只有可见/将可见才开表）。
export const LIVE_FLOW_TICK_MS = 1_000;

export const FORBIDDEN_FLOW_NOTICE_WORDS = ['额度', '限流', '配额', 'rate', '百分比', '%'];

export function flowNoticeTextSafe(text: string): boolean {
  const lower = String(text || '').toLowerCase();
  return !FORBIDDEN_FLOW_NOTICE_WORDS.some((word) => lower.includes(word.toLowerCase()));
}

export function flowNoticeId(kind: FlowNoticeKind, phase: FlowNoticePhase, key: string, requestId = ''): string {
  return `${kind}:${phase}:${key}:${requestId || 'turn'}`;
}

export interface FlowTextSpec { text: string; detail?: string; }

export function compactionRunningText(roleName: string): FlowTextSpec {
  return { text: `${roleName}正在整理记忆…`, detail: '把对话原样收好，马上继续' };
}
export function compactionDoneText(): FlowTextSpec {
  return { text: '整理完成，继续回复' };
}
export function compactionFailedText(): FlowTextSpec {
  return { text: '整理没有完成，已沿用原窗口继续回复' };
}
export function rotationRunningText(roleName: string): FlowTextSpec {
  return { text: `${roleName}正在开新窗口…`, detail: '换好后会自动继续回复，请勿重复发送' };
}
export function rotationDoneText(): FlowTextSpec {
  return { text: '新窗口已就绪' };
}
export function rotationFailedText(): FlowTextSpec {
  return { text: '开新窗口没有完成，原窗口和消息都保留' };
}
export function rotationFallbackText(): FlowTextSpec {
  return { text: '已沿用原窗口继续回复' };
}
export function cancelledFlowText(): FlowTextSpec {
  return { text: '已取消，原窗口和消息都保留' };
}

export interface NoticeSeed {
  kind: FlowNoticeKind;
  phase: FlowNoticePhase;
  key: string;
  aiId: string;
  roomId?: string | null;
  requestId?: string;
  spec: FlowTextSpec;
  now?: number;
  expiresMs?: number;
}

export function buildFlowNotice(seed: NoticeSeed): LiveFlowNotice {
  const now = seed.now ?? Date.now();
  return {
    id: flowNoticeId(seed.kind, seed.phase, seed.key, seed.requestId || ''),
    kind: seed.kind,
    phase: seed.phase,
    key: seed.key,
    aiId: seed.aiId,
    roomId: seed.roomId ?? null,
    ...(seed.requestId ? { requestId: seed.requestId } : {}),
    text: seed.spec.text,
    ...(seed.spec.detail ? { detail: seed.spec.detail } : {}),
    since: now,
    expiresAt: seed.phase === 'running' ? 0 : now + (seed.expiresMs ?? LIVE_FLOW_DONE_MS),
  };
}

// 同一会话同一回合内，新阶段提示顶掉旧阶段（running→done 不叠加、重复事件不闪屏）。
// 幂等：同 id 且文案一致时返回原引用，调用方可直接用于 setState。
export function setPhaseFlowNotice(map: LiveFlowMap, notice: LiveFlowNotice): LiveFlowMap {
  const existing = map[notice.id];
  if (existing && existing.kind === notice.kind && existing.phase === notice.phase
    && existing.text === notice.text && existing.detail === notice.detail
    && existing.key === notice.key && existing.aiId === notice.aiId
    && existing.requestId === notice.requestId) return map;
  const next: LiveFlowMap = {};
  for (const [id, item] of Object.entries(map)) {
    if (id === notice.id) continue;
    if (item.key === notice.key && item.requestId === notice.requestId) continue; // 旧阶段让位
    next[id] = item;
  }
  next[notice.id] = notice;
  return next;
}

export function removeFlowNotices(map: LiveFlowMap, predicate: (item: LiveFlowNotice) => boolean): LiveFlowMap {
  let changed = false;
  const next: LiveFlowMap = {};
  for (const [id, item] of Object.entries(map)) {
    if (predicate(item)) { changed = true; continue; }
    next[id] = item;
  }
  return changed ? next : map;
}

export function pruneExpiredFlowNotices(map: LiveFlowMap, now = Date.now()): LiveFlowMap {
  return removeFlowNotices(map, (item) => item.expiresAt > 0 && now >= item.expiresAt);
}

// 回合结算/槽位消失时清掉该回合的常驻提示（完成/失败类提示带时间戳，会自己到期消失）。
export function pruneSettledFlowNotices(map: LiveFlowMap, key: string, requestId?: string): LiveFlowMap {
  return removeFlowNotices(map, (item) => item.phase === 'running' && item.key === key
    && (!requestId || !item.requestId || item.requestId === requestId));
}

// ── 按需节拍（审计 P2）──────────────────────────────────────────────────
// 返回“下一次需要重算显示的毫秒数”；没有任何可显示/将显示的内容时返回 null → 组件不设任何计时器。
//   · 有常驻(running)提示 → 每 1 秒一拍（卡片可见期间，只做幂等重算，零网络）；
//   · 有到期提示 → 精确等到到期时刻（到时自动消失）；
//   · 全部消失/结算 → null，停表。
export function nextLiveFlowTickMs(flowMap: LiveFlowMap, now = Date.now()): number | null {
  const active = Object.values(flowMap).filter((item) => item.expiresAt <= 0 || now < item.expiresAt);
  if (active.some((item) => item.phase === 'running')) return LIVE_FLOW_TICK_MS;
  if (active.length) {
    const nextExpiry = Math.min(...active.map((item) => Math.max(1, item.expiresAt - now)));
    return nextExpiry;
  }
  return null;
}

// ── 与手动开窗卡的堆叠排布（审计 P3）────────────────────────────────────
// ManualWindowTaskNotice 固定在 safe-area + 3.4rem（其文件由其他负责人维护，本批不改它）。
// 两张卡同锚点必然互盖 → 手动开窗卡可见时，本卡下移到它的下方（z 也保持更低），
// 保证同屏不重叠；手动卡消失后回到原位。
export const LIVE_FLOW_TOP_CLASS_IDLE = 'top-[calc(env(safe-area-inset-top,0px)+3.4rem)]';
export const LIVE_FLOW_TOP_CLASS_STACKED = 'top-[calc(env(safe-area-inset-top,0px)+11.6rem)]';

export function liveFlowNoticeTopClass(manualWindowTaskVisible: boolean): string {
  return manualWindowTaskVisible ? LIVE_FLOW_TOP_CLASS_STACKED : LIVE_FLOW_TOP_CLASS_IDLE;
}

// ── 换窗/整理阶段的小账本（localStorage，72 小时内自洁）──────────────────
// 目的：断线重连/刷新后，同一 requestId 的槽位被恢复时，能接上“正在整理/正在开窗”的
// 显示状态——否则换窗提示会在重连后丢失，用户又回到“分不清卡没卡死”的老样子。
export type FlowJournalPhase = 'memory-tidy' | 'window-open';

export interface FlowJournalEntry {
  requestId: string;
  key: string;
  aiId: string;
  roomId: string | null;
  phase: FlowJournalPhase;
  at: number;
}

const FLOW_JOURNAL_KEY = 'pgy-flow-journal-v1';
export const FLOW_JOURNAL_TTL_MS = 72 * 60 * 60 * 1000;

export function flowJournalStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try { return window.localStorage; } catch { return null; }
}

export function readFlowJournal(storage: Storage | null = flowJournalStorage(), now = Date.now()): Record<string, FlowJournalEntry> {
  if (!storage) return {};
  try {
    const raw = JSON.parse(storage.getItem(FLOW_JOURNAL_KEY) || '{}');
    const out: Record<string, FlowJournalEntry> = {};
    if (raw && typeof raw === 'object') {
      for (const [requestId, value] of Object.entries(raw as Record<string, unknown>)) {
        const row = value as Partial<FlowJournalEntry> | null | undefined;
        if (!row || typeof row !== 'object' || typeof row.at !== 'number') continue;
        if (now - row.at > FLOW_JOURNAL_TTL_MS) continue;
        if (row.phase !== 'memory-tidy' && row.phase !== 'window-open') continue;
        out[requestId] = {
          requestId,
          key: String(row.key || ''),
          aiId: String(row.aiId || 'companion'),
          roomId: row.roomId ?? null,
          phase: row.phase,
          at: row.at,
        };
      }
    }
    return out;
  } catch { return {}; }
}

// now 全链路显式注入：契约测试/共享进程合跑时不依赖环境 Date.now（--test-isolation=none
// 下别的文件可能并发替换 Date.now，72 小时 TTL 边界会被误伤）。
export function writeFlowJournalEntry(entry: FlowJournalEntry, storage: Storage | null = flowJournalStorage(), now = Date.now()): void {
  if (!storage) return;
  try {
    const map = readFlowJournal(storage, now);
    map[entry.requestId] = entry;
    const kept: Record<string, FlowJournalEntry> = {};
    for (const [id, item] of Object.entries(map)) {
      if (now - item.at <= FLOW_JOURNAL_TTL_MS) kept[id] = item;
    }
    storage.setItem(FLOW_JOURNAL_KEY, JSON.stringify(kept));
  } catch { /* 隐私模式等写不进就算了：提示只是锦上添花 */ }
}

export function clearFlowJournalEntry(requestId?: string, storage: Storage | null = flowJournalStorage(), now = Date.now()): void {
  if (!storage || !requestId) return;
  try {
    const map = readFlowJournal(storage, now);
    if (!map[requestId]) return;
    delete map[requestId];
    storage.setItem(FLOW_JOURNAL_KEY, JSON.stringify(map));
  } catch { /* 同上 */ }
}

export function clearFlowJournal(storage: Storage | null = flowJournalStorage()): void {
  if (!storage) return;
  try { storage.removeItem(FLOW_JOURNAL_KEY); } catch { /* 同上 */ }
}
