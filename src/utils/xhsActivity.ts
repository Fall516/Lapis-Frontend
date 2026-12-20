import { getAppAccessKey } from './appKey';

export interface XhsPermissions { browse: boolean; like: boolean; favorite: boolean; comment: boolean; publish: boolean; notifications?: boolean; products?: boolean }
export interface XhsSettings { enabled: boolean; permissions: XhsPermissions; updatedAt: number; watch?: { enabled: boolean; intervalMinutes: number } }
export interface XhsSession {
  id: string; aiId: string; origin: 'chat' | 'roam'; state: 'running' | 'waiting' | 'paused' | 'stopped';
  step: number; startedAt: number; updatedAt: number; nextRunAt?: number; lastResult?: string; stopReason?: string;
  resultUnconfirmed?: boolean;
}
export interface XhsStatus { configured: boolean; videoConfigured?: boolean; settings: XhsSettings; session: XhsSession | null; watch?: { paused?: boolean; lastCheckedAt?: number; lastCounts?: { mentions: number; likes: number; connections: number }; error?: string } | null }
export interface XhsStopIntent { sessionId?: string; startedAt?: number; requestId?: string; cancelRequestIds?: string[] }
type XhsIntentMessage = { xhsStopIntents?: Record<string, XhsStopIntent> };
function copyStopIntent(raw: any): XhsStopIntent {
  return {
    ...(typeof raw?.sessionId === 'string' && raw.sessionId ? { sessionId: raw.sessionId } : {}),
    ...(Number.isSafeInteger(raw?.startedAt) && raw.startedAt > 0 ? { startedAt: raw.startedAt } : {}),
    ...(typeof raw?.requestId === 'string' && raw.requestId ? { requestId: raw.requestId } : {}),
    ...(Array.isArray(raw?.cancelRequestIds) ? { cancelRequestIds: raw.cancelRequestIds.filter((id: unknown) => typeof id === 'string' && !!id) } : {}),
  };
}
export function bindXhsStopIntent(message: object, aiId: string, intent: XhsStopIntent): void {
  const target = message as XhsIntentMessage;
  if (Object.hasOwn(target.xhsStopIntents || {}, aiId)) return;
  target.xhsStopIntents = { ...target.xhsStopIntents, [aiId]: copyStopIntent(intent) };
}
/** Missing legacy metadata stays unbound; replay must never look up a replacement session. */
export function xhsStopIntentFor(message: unknown, aiId: string): XhsStopIntent {
  return copyStopIntent((message as XhsIntentMessage | null)?.xhsStopIntents?.[aiId]);
}
export function xhsStopOutboxFields(message: unknown): XhsIntentMessage {
  const value = (message as XhsIntentMessage | null)?.xhsStopIntents;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return { xhsStopIntents: Object.fromEntries(Object.entries(value).map(([aiId, intent]) => [aiId, copyStopIntent(intent)])) };
}
export function restoreXhsStopOutbox(message: object, saved: unknown): void {
  Object.assign(message, xhsStopOutboxFields(saved));
}
const knownSessions = new Map<string, XhsSession>();
const activeStarts = new Map<string, Set<{ requestId: string; stops: XhsStopIntent[] }>>();
const pendingRequests = new Map<string, Set<string>>();
function rememberSession(aiId: string, session: XhsSession | null | undefined) {
  if (!session?.id || session.aiId !== aiId) return;
  const previous = knownSessions.get(aiId);
  if (previous && session.id !== previous.id && (!Number.isSafeInteger(session.startedAt) || session.startedAt < previous.startedAt)) return;
  knownSessions.set(aiId, { ...session });
}
/** Synchronous capture only: never fetch a replacement generation while sending/retrying a stop. */
export function captureXhsStopIntent(aiId: string, original?: XhsStopIntent): XhsStopIntent {
  if (original) return { ...original, ...(original.cancelRequestIds ? { cancelRequestIds: [...original.cancelRequestIds] } : {}) };
  const session = knownSessions.get(aiId), pending = [...(pendingRequests.get(aiId) || [])];
  if (session && (session.state !== 'stopped' || !pending.length)) return { startedAt: session.startedAt };
  return { cancelRequestIds: pending };
}

async function request(path: string, body?: unknown, signal?: AbortSignal): Promise<any> {
  const key = getAppAccessKey();
  if (!key) throw new Error('请先填写Fall接入密钥');
  const response = await fetch(`/api/xhs/${path}`, {
    method: body === undefined ? 'GET' : 'POST', cache: 'no-store',
    headers: { 'x-app-key': key, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(path.startsWith('login/') ? 90_000 : 20_000)]) : AbortSignal.timeout(path.startsWith('login/') ? 90_000 : 20_000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.ok !== true) {
    if (path === 'stop' && data?.error === 'stale-session') throw new Error('stale-session');
    throw new Error(response.status === 401 ? '接入密钥未通过验证' : '小红书云端请求未完成，请检查状态后重试');
  }
  return data;
}
function settings(raw: any): XhsSettings {
  if (typeof raw?.enabled !== 'boolean' || !raw.permissions) throw new Error('小红书设置回执不完整');
  return { enabled: raw.enabled, permissions: {
    browse: raw.permissions.browse === true, like: raw.permissions.like === true,
    favorite: raw.permissions.favorite === true, comment: raw.permissions.comment === true, publish: raw.permissions.publish === true,
    notifications: raw.permissions.notifications === true, products: raw.permissions.products === true,
  }, watch: { enabled: raw.watch?.enabled === true, intervalMinutes: Number(raw.watch?.intervalMinutes) || 10 }, updatedAt: Number(raw.updatedAt) || 0 };
}
export async function getXhsStatus(aiId: string): Promise<XhsStatus> {
  const previous = knownSessions.get(aiId);
  const data = await request(`status?aiId=${encodeURIComponent(aiId)}`);
  if (knownSessions.get(aiId) === previous) {
    if (data.session === null) knownSessions.delete(aiId); else rememberSession(aiId, data.session);
  }
  return { configured: data.configured === true, videoConfigured: data.videoConfigured === true, settings: settings(data.settings), session: data.session || null, watch: data.watch || null };
}
export async function saveXhsSettings(aiId: string, patch: { enabled?: boolean; permissions?: Partial<XhsPermissions>; watch?: Partial<NonNullable<XhsSettings['watch']>> }): Promise<XhsSettings> {
  const data = await request('settings', { aiId, ...patch });
  return settings(data.settings);
}
export interface XhsVideoAsset { id: string; aiId: string; name: string; bytes: number; createdAt: number }
export async function getXhsVideoAssets(aiId: string): Promise<XhsVideoAsset[]> { return (await request(`media?aiId=${encodeURIComponent(aiId)}`)).assets; }
export async function removeXhsVideoAsset(aiId: string, id: string) { return request('media/remove', { aiId, id }); }
export async function logoutXhsAccount() { return request('login/logout', {}); }
export async function uploadXhsVideo(aiId: string, file: File, signal?: AbortSignal): Promise<XhsVideoAsset> {
  if (file.size > 100 * 1024 * 1024 || !/\.(?:mp4|mov)$/i.test(file.name)) throw Error('请选择100MB以内的MP4或MOV视频');
  const key = getAppAccessKey(); if (!key) throw Error('请先填写Fall接入密钥');
  const response = await fetch(`/api/xhs/media/upload?aiId=${encodeURIComponent(aiId)}&name=${encodeURIComponent(file.name)}`, {
    method: 'POST', headers: { 'x-app-key': key, 'Content-Type': file.type || 'application/octet-stream' }, body: file,
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(300000)]) : AbortSignal.timeout(300000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.ok || data.asset?.aiId !== aiId || typeof data.asset?.id !== 'string') throw Error('视频上传未确认，请刷新素材列表后再试');
  return data.asset;
}
export async function getXhsLoginStatus(signal?: AbortSignal): Promise<{ loggedIn: boolean; username?: string }> {
  const data = await request('login/status', undefined, signal);
  return { loggedIn: data.loggedIn === true, ...(typeof data.username === 'string' ? { username: data.username.slice(0, 80) } : {}) };
}
export async function requestXhsLoginQr(signal?: AbortSignal): Promise<{ image: string; timeout?: string; isLoggedIn?: boolean }> {
  const data = await request('login/qr', {}, signal);
  if (data.isLoggedIn === true) return { image: '', isLoggedIn: true };
  if (typeof data.image !== 'string' || !/^data:image\/(?:png|jpe?g|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(data.image)) {
    throw new Error('云端未返回可显示的登录二维码');
  }
  return { image: data.image, ...(typeof data.timeout === 'string' ? { timeout: data.timeout } : {}) };
}
export async function stopXhsActivity(aiId: string, original?: XhsStopIntent): Promise<{ ok: true; session: XhsSession | null; stopped?: boolean }> {
  const intent = captureXhsStopIntent(aiId, original);
  if (!intent.sessionId && !intent.requestId && !Number.isSafeInteger(intent.startedAt) && !intent.cancelRequestIds?.length) {
    throw new Error('请先刷新或同步当前小红书活动，再发起新的停止请求');
  }
  // Bind currently in-flight starts to this original intent, not a role-wide version.
  for (const ticket of activeStarts.get(aiId) || []) ticket.stops.push(captureXhsStopIntent(aiId, intent));
  let data: any;
  try { data = await request('stop', { aiId, ...intent }); }
  catch (error) {
    if (error instanceof Error && error.message.includes('stale-session')) throw new Error('小红书活动已经换代，请刷新当前活动后重新发起停止');
    throw error;
  }
  for (const id of intent.cancelRequestIds || []) pendingRequests.get(aiId)?.delete(id);
  rememberSession(aiId, data.session);
  return { ok: true, session: data.session || null, ...(typeof data.stopped === 'boolean' ? { stopped: data.stopped } : {}) };
}
export async function startXhsActivity(aiId: string, intent: string, requestId: string): Promise<{ ok: true; reused?: boolean; session: XhsSession }> {
  if (!aiId || !requestId || !intent.trim()) throw new Error('缺少小红书活动意图');
  const ticket = { requestId, stops: [] as XhsStopIntent[] };
  let active = activeStarts.get(aiId);
  if (!active) { active = new Set(); activeStarts.set(aiId, active); }
  active.add(ticket);
  let pending = pendingRequests.get(aiId);
  if (!pending) { pending = new Set(); pendingRequests.set(aiId, pending); }
  pending.add(requestId);
  let confirmed = false;
  try {
    const data = await request('start', { aiId, intent: intent.trim(), requestId });
    if (!data.session?.id || data.session.aiId !== aiId) throw new Error('小红书活动回执不完整，请检查云端状态');
    confirmed = true;
    if (ticket.stops.some(intent => intent.cancelRequestIds?.includes(requestId)
      || ((!!intent.sessionId || intent.startedAt !== undefined || !!intent.requestId)
        && (!intent.sessionId || intent.sessionId === data.session.id)
        && (intent.startedAt === undefined || intent.startedAt === data.session.startedAt)
        && (!intent.requestId || intent.requestId === requestId)))) {
      await request('stop', { aiId, sessionId: data.session.id, requestId, cancelRequestIds: [requestId] });
      throw new Error('这次小红书活动已被你停止');
    }
    rememberSession(aiId, data.session);
    return { ok: true, reused: data.reused === true, session: data.session };
  } finally {
    active.delete(ticket); if (!active.size) activeStarts.delete(aiId);
    // A timeout has an unknown outcome: retain its identity so a later user stop can cancel it.
    if (confirmed) pending.delete(requestId);
    if (!pending.size) pendingRequests.delete(aiId);
  }
}
export function explicitXhsStopText(text: string): boolean {
  const value = String(text || '').replace(/\s+/g, '');
  if (/别停|不要停|不用停|别结束|不要结束|继续(?:刷|看|逛)小红书/.test(value)) return false;
  return /(?:停止|结束|暂停)(?:这次|本次)?(?:刷|看|逛)?小红书|(?:别|不要)(?:再)?(?:刷|看|逛)小红书|从小红书(?:里)?回来/.test(value);
}
export async function xhsCapabilityLine(aiId: string): Promise<string> {
  try {
    const status = await getXhsStatus(aiId);
    if (!status.configured || !status.settings.enabled) return '（本轮小红书入口未配置或本角色未开启，不能声称已经浏览或操作。）';
    const names: Array<[keyof XhsPermissions, string]> = [['browse', '浏览推荐、搜索、详情和自己/他人主页'], ['notifications', '查看未读数与通知（读取列表会标记已读）'], ['like', '点赞'], ['favorite', '收藏'], ['comment', '评论与回复'], ['publish', '图文/已上传视频发布及定时发布'], ['products', '在发布中关联用户指定商品']];
    const permissions = names.filter(([key]) => status.settings.permissions[key]).map(([, label]) => label).join('、') || '无';
    return `【小红书权限】本角色已开启云端第三方小红书接入，允许：${permissions}。只有这些权限可用，私聊请求也不能越过权限；登录状态由执行器确认，受理不等于已执行。可另起一行 [小红书:具体浏览或互动意图]，停止用 [停止小红书]。${status.session && status.session.state !== 'stopped' ? '当前已有云端活动，普通聊天不会结束它。' : ''}结果会回到本角色共同活动记录。`;
  } catch { return '（本轮无法确认小红书云端权限，请勿沿用旧授权或声称操作成功。）'; }
}

export interface XhsJournalItem {
  at: number;
  step: number;
  kind: string;
  tool: string;
  toolLabel: string;
  noteTitle?: string;
  imageCount?: number;
  feedCount?: number;
  feedTitles?: string[];
  commentPreview?: string;
  note?: string;
}
export async function getXhsJournal(aiId: string): Promise<{ session: XhsSession | null; entries: XhsJournalItem[] }> {
  const data = await request(`status?aiId=${encodeURIComponent(aiId)}&journal=1`);
  rememberSession(aiId, data.session);
  return { session: data.session || null, entries: Array.isArray(data.entries) ? data.entries : [] };
}
