import { create } from 'zustand';

export type RoleActivityState = 'queued' | 'running' | 'waiting' | 'completed' | 'failed' | 'interrupted';

export interface RoleActivityProgress {
  id: string;
  aiId: string;
  kind: string;
  title: string;
  state: RoleActivityState;
  stage: string;
  detail: string;
  step?: number;
  total?: number;
  recent: string[];
  startedAt: number;
  updatedAt: number;
  /** 服务器时钟不被本地恢复/停止占位更新覆盖，用于拒绝乱序帧。 */
  serverUpdatedAt?: number;
  finishedAt?: number;
  /** Original task/message association, retained when progress is shown in the composer dock. */
  anchorMessageId?: string;
  /** Local pending start identity; never substitute another generation at stop time. */
  requestId?: string;
  source?: 'server' | 'local';
}

interface RoleActivityStateStore {
  activities: Record<string, RoleActivityProgress>;
  upsertServer: (activity: unknown) => void;
  syncServer: (activities: unknown) => void;
  beginLocal: (activity: Pick<RoleActivityProgress, 'id' | 'aiId' | 'kind' | 'title'> & Partial<RoleActivityProgress>) => void;
  updateLocal: (id: string, patch: Partial<RoleActivityProgress> & { addRecent?: string }) => void;
  finishLocal: (id: string, state: Extract<RoleActivityState, 'completed' | 'failed' | 'interrupted'>, detail: string, stage?: string) => void;
  stop: (id: string, originalStartedAt?: number) => Promise<void>;
  remove: (id: string) => void;
}

const STORAGE_KEY = 'pgy-role-activities-v2';
const terminal = (state: RoleActivityState): boolean => ['completed', 'failed', 'interrupted'].includes(state);
const text = (value: unknown, max: number): string => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);

// Server activity IDs can be reused across sessions (小红书 uses xhs:<aiId>).
// Ignore an older frame, or a same-session running frame after a terminal
// frame, while allowing a genuinely newer session to reopen the card.
const staleServerFrame = (prior: RoleActivityProgress, next: RoleActivityProgress): boolean =>
  next.startedAt < prior.startedAt
  || (next.startedAt === prior.startedAt && terminal(prior.state) && !terminal(next.state))
  || (next.startedAt === prior.startedAt && next.updatedAt < (prior.serverUpdatedAt ?? prior.updatedAt))
  || (prior.kind === 'xhs' && next.kind === 'xhs' && next.startedAt === prior.startedAt
    && typeof prior.step === 'number' && typeof next.step === 'number' && next.step < prior.step);

function inheritAnchor(prior: RoleActivityProgress | undefined, row: RoleActivityProgress): RoleActivityProgress {
  return prior?.anchorMessageId && !row.anchorMessageId && prior.startedAt === row.startedAt
    ? { ...row, anchorMessageId: prior.anchorMessageId } : row;
}

function archiveReplaced(activities: Record<string, RoleActivityProgress>, prior: RoleActivityProgress | undefined, row: RoleActivityProgress): void {
  if (!prior || !terminal(prior.state) || row.startedAt <= prior.startedAt) return;
  const id = `${prior.id}:history:${prior.startedAt}`.slice(0, 180);
  activities[id] = { ...prior, id };
}

function normalized(raw: any, source: 'server' | 'local'): RoleActivityProgress | null {
  if (!raw || !raw.id || !raw.aiId || !raw.title) return null;
  const now = Date.now();
  const state: RoleActivityState = ['queued', 'running', 'waiting', 'completed', 'failed', 'interrupted'].includes(raw.state)
    ? raw.state : 'running';
  const number = (value: unknown): number | undefined => Number.isFinite(Number(value)) && Number(value) >= 0 ? Math.floor(Number(value)) : undefined;
  return {
    id: text(raw.id, 180), aiId: text(raw.aiId, 64), kind: text(raw.kind, 48), title: text(raw.title, 80), state,
    stage: text(raw.stage, 80), detail: text(raw.detail, 220),
    ...(number(raw.step) !== undefined ? { step: number(raw.step) } : {}),
    ...(number(raw.total) !== undefined ? { total: number(raw.total) } : {}),
    recent: (Array.isArray(raw.recent) ? raw.recent : []).map((item: unknown) => text(item, 90)).filter(Boolean).slice(-4),
    startedAt: number(raw.startedAt) || now, updatedAt: number(raw.updatedAt) || now,
    ...(source === 'server' ? { serverUpdatedAt: number(raw.serverUpdatedAt) || number(raw.updatedAt) || now } : {}),
    ...(number(raw.finishedAt) ? { finishedAt: number(raw.finishedAt) } : {}), source,
    ...(text(raw.anchorMessageId, 180) ? { anchorMessageId: text(raw.anchorMessageId, 180) } : {}),
    ...(typeof raw.requestId === 'string' && raw.requestId ? { requestId: raw.requestId } : {}),
  };
}

function restoredActivities(): Record<string, RoleActivityProgress> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    const rows = Array.isArray(raw) ? raw : [];
    const out: Record<string, RoleActivityProgress> = {};
    for (const input of rows.slice(-120)) {
      const row = normalized(input, input?.source === 'server' ? 'server' : 'local');
      if (!row) continue;
      out[row.id] = terminal(row.state) ? row : {
        ...row,
        state: 'waiting',
        stage: 'App 已恢复，正在接回任务',
        detail: row.detail || '任务没有因页面关闭而丢失；等待执行器回报最新状态。',
        updatedAt: Date.now(),
      };
    }
    return out;
  } catch { return {}; }
}

function persistActivities(activities: Record<string, RoleActivityProgress>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const rows = Object.values(activities).sort((a, b) => a.startedAt - b.startedAt).slice(-120);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
  } catch { /* 任务显示缓存写不进不影响真实任务 */ }
}

function mutate(set: (fn: (state: RoleActivityStateStore) => Partial<RoleActivityStateStore>) => void, fn: (rows: Record<string, RoleActivityProgress>) => Record<string, RoleActivityProgress>): void {
  set((state) => {
    const activities = fn(state.activities);
    persistActivities(activities);
    return { activities };
  });
}

export const useActivityStore = create<RoleActivityStateStore>((set, get) => ({
  activities: restoredActivities(),
  upsertServer: (input) => {
    const row = normalized(input, 'server');
    if (!row) return;
    mutate(set, (activities) => {
      const prior = activities[row.id];
      // “结束”是用户明确动作；乱序到达的旧 running 帧不能把卡片重新点亮。
      if (prior && staleServerFrame(prior, row)) return activities;
      const next = { ...activities, [row.id]: inheritAnchor(prior, row) };
      archiveReplaced(next, prior, row);
      return next;
    });
  },
  syncServer: (input) => {
    const serverRows = (Array.isArray(input) ? input : []).map((row) => normalized(row, 'server')).filter(Boolean) as RoleActivityProgress[];
    mutate(set, (activities) => {
      // 本地农场/钓鱼/读网页等执行器自己恢复；服务器行按 id 覆盖世界/手机/漫游的临时占位。
      const next = Object.fromEntries(Object.entries(activities).filter(([, row]) => row.source === 'local' || terminal(row.state)));
      for (const row of serverRows) {
        const prior = next[row.id] || activities[row.id];
        next[row.id] = prior && staleServerFrame(prior, row)
          ? prior
          : inheritAnchor(prior, row);
        archiveReplaced(next, prior, row);
      }
      return next;
    });
  },
  beginLocal: (input) => {
    const now = Date.now();
    const prior = get().activities[input.id];
    // 看图/读网页用 requestId 作稳定身份。ACK 丢失后的同请求重放不能把已完成卡归档一份再新建一份，
    // 否则聊天里会出现两张完全相同的系统框。完成态保持原样；失败/中断重试则复用原卡。
    const sameAnchoredChatUtility = !!prior && ['vision', 'read-webpage'].includes(input.kind)
      && !!input.anchorMessageId && prior.anchorMessageId === input.anchorMessageId;
    if (sameAnchoredChatUtility && prior.state === 'completed') return;
    const archived = prior && terminal(prior.state) && !sameAnchoredChatUtility
      ? { ...prior, id: `${prior.id}:history:${prior.startedAt}`.slice(0, 180) }
      : null;
    const row = normalized({ state: 'running', stage: '正在准备', detail: '', recent: [], startedAt: now, updatedAt: now, ...input }, 'local');
    if (!row) return;
    mutate(set, (activities) => ({ ...activities, ...(archived ? { [archived.id]: archived } : {}), [row.id]: row }));
  },
  updateLocal: (id, patch) => {
    const prior = get().activities[id];
    if (!prior) return;
    // 已完成/已结束是单向终态；迟到的网络回包不能把用户刚结束的卡片重新点亮。
    if (terminal(prior.state)) return;
    const addRecent = text(patch.addRecent, 90);
    const nextState = patch.state || prior.state;
    const next = normalized({
      ...prior, ...patch, id: prior.id, aiId: prior.aiId, kind: prior.kind, title: prior.title,
      recent: addRecent ? [...prior.recent.filter((item) => item !== addRecent), addRecent].slice(-4) : (patch.recent || prior.recent),
      updatedAt: Date.now(),
      ...(terminal(nextState) ? { finishedAt: prior.finishedAt || Date.now() } : { finishedAt: undefined }),
    }, prior.source || 'local');
    if (!next) return;
    mutate(set, (activities) => ({ ...activities, [id]: next }));
  },
  finishLocal: (id, activityState, detail, stage) => {
    get().updateLocal(id, { state: activityState, detail, ...(stage ? { stage } : {}), finishedAt: Date.now() });
  },
  stop: async (id, originalStartedAt) => {
    const prior = get().activities[id];
    if ((prior?.kind === 'xhs' || (prior?.kind === 'world-garden' && originalStartedAt !== undefined))
      && (!Number.isSafeInteger(originalStartedAt) || originalStartedAt! <= 0 || prior.startedAt !== originalStartedAt)) {
      throw new Error('活动已更新或缺少原代际，请刷新或同步当前卡片后重试');
    }
    if (!prior || terminal(prior.state)) return;
    if (prior.kind === 'world-garden') {
      // Bind once at the click. Neither an HTTP retry nor a late ACK may select
      // the replacement trip currently occupying this reusable activity ID.
      const aiId = prior.aiId;
      let startedAt = prior.startedAt;
      const stillCurrent = () => {
        const current = get().activities[id];
        return current?.kind === 'world-garden' && current.aiId === aiId
          && current.startedAt === startedAt && !terminal(current.state);
      };
      try {
        const peekKey = typeof localStorage === 'undefined' ? '' : (localStorage.getItem('peek-key') || '').trim();
        if (prior.source !== 'server') {
          const snapshot = await fetch(`/api/activities?aiId=${encodeURIComponent(aiId)}`, {
            headers: { ...(peekKey ? { 'x-peek-key': peekKey } : {}) }, cache: 'no-store', signal: AbortSignal.timeout(5000),
          });
          const data = await snapshot.json();
          if (!stillCurrent()) return;
          if (!snapshot.ok) throw new Error('服务器活动尚未同步，请重试停止');
          const target = Array.isArray(data.activities) ? data.activities.find((row: any) => row.id === id
            && row.aiId === aiId && row.kind === 'world-garden' && !terminal(row.state)
            && Number.isSafeInteger(row.startedAt) && row.startedAt > 0) : undefined;
          if (!target) throw new Error('未找到当前花园行程，停止尚未确认');
          const bound = normalized(target, 'server');
          if (!bound) throw new Error('当前花园行程的身份未能确认');
          // Replace only the exact local placeholder observed at the click. Its
          // browser timestamp is not the server's trip identity.
          mutate(set, (rows) => ({ ...rows, [id]: { ...bound, anchorMessageId: prior.anchorMessageId } }));
          startedAt = bound.startedAt;
        }
        if (!stillCurrent()) return;
        get().updateLocal(id, { state: 'waiting', stage: '正在安全结束', detail: '已经完成的步骤会保留。' });
        try { window.dispatchEvent(new CustomEvent('pgy:stop-role-activity', { detail: { id, aiId, kind: prior.kind, startedAt } })); } catch { /* 非浏览器测试 */ }
        const response = await fetch('/api/activities/stop', {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(peekKey ? { 'x-peek-key': peekKey } : {}) },
          body: JSON.stringify({ id, startedAt }),
          signal: AbortSignal.timeout(5000),
        });
        const result = await response.json();
        if (!stillCurrent()) return;
        if (!response.ok || result.ok !== true) throw new Error(result.message || result.error || `服务器返回 ${response.status}`);
        get().finishLocal(id, 'interrupted', result.message || '指定的花园行程已经安全停止。', '已结束');
      } catch (error: any) {
        if (!stillCurrent()) return;
        get().updateLocal(id, { state: prior.state, stage: prior.stage, detail: `暂时没能结束：${text(error?.message || error, 160)}` });
        throw error;
      }
      return;
    }
    if (prior.kind === 'xhs' && prior.source !== 'server' && !prior.requestId) {
      throw new Error('缺少原始小红书请求，请先同步当前活动后重试');
    }
    get().updateLocal(id, { state: 'waiting', stage: '正在安全结束', detail: '已经完成的步骤会保留。' });
    const stoppingRow = get().activities[id];
    const stopDetail: { id: string; aiId: string; kind: string; confirmation?: Promise<boolean> } = { id, aiId: prior.aiId, kind: prior.kind };
    try { window.dispatchEvent(new CustomEvent('pgy:stop-role-activity', { detail: stopDetail })); } catch { /* 非浏览器测试 */ }
    if (stopDetail.confirmation) {
      const confirmed = await stopDetail.confirmation.catch(() => false);
      if (get().activities[id]?.startedAt !== prior.startedAt || get().activities[id] !== stoppingRow) return;
      if (!confirmed) {
        get().updateLocal(id, { state: 'waiting', stage: '结束尚未确认', detail: '停止记录暂未保存；当前页面已停止后续派发，请保留页面并稍后重试结束。' });
        return;
      }
    }
    const serverBacked = prior.source === 'server' || /^(world:|phone:|xhs:|roam-once:)/.test(id) || /^(world-|phone|xhs|roam)$/.test(prior.kind);
    if (!serverBacked) {
      get().finishLocal(id, 'interrupted', '你结束了这项任务；已经完成的步骤都保留。', '已结束');
      return;
    }
    try {
      const peekKey = typeof localStorage === 'undefined' ? '' : (localStorage.getItem('peek-key') || '').trim();
      const response = await fetch(prior.kind === 'xhs' ? '/api/xhs/stop' : '/api/activities/stop', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(peekKey ? { 'x-peek-key': peekKey } : {}) },
        body: JSON.stringify(prior.kind === 'xhs'
          ? { aiId: prior.aiId, ...(prior.source === 'server' ? { startedAt: originalStartedAt } : { cancelRequestIds: [prior.requestId] }) }
          : { id, startedAt: prior.startedAt }),
      });
      if (!response.ok) throw new Error(`服务器返回 ${response.status}`);
      const result = await response.json();
      if (result.ok !== true) throw new Error(result.error || '服务器尚未确认停止');
      if (get().activities[id]?.startedAt !== prior.startedAt) return;
      if (prior.kind === 'xhs' && get().activities[id] !== stoppingRow) return;
      if (prior.kind === 'xhs' && result.session?.resultUnconfirmed) {
        get().finishLocal(id, 'interrupted', '后续活动已停止；此前操作结果未确认，请先人工核实，不自动重发。', '结果未确认 · 已停止后续活动'); return;
      }
      if (prior.kind === 'xhs' && result.stopped === false) {
        get().finishLocal(id, 'interrupted', '仅取消原始待启动请求，没有停止其他代际的活动。', '原请求取消已确认'); return;
      }
      // WebSocket 会送来权威终态；断线时先本地收口，重连快照会覆盖。
      get().finishLocal(id, 'interrupted', '你结束了这项任务；已经完成的步骤都保留。', '已结束');
    } catch (error: any) {
      if (get().activities[id]?.startedAt !== prior.startedAt) return;
      if (prior.kind === 'xhs' && get().activities[id] !== stoppingRow) return;
      get().updateLocal(id, { state: prior.state, stage: prior.stage, detail: `暂时没能结束：${text(error?.message || error, 100)}` });
    }
  },
  remove: (id) => mutate(set, (activities) => {
    if (!activities[id]) return activities;
    const next = { ...activities }; delete next[id];
    return next;
  }),
}));
