export interface WearableRoleSettings {
  enabled: boolean;
  roleName: string;
  chatNotifications: boolean;
  roamNotifications: boolean;
  groupNotifications: boolean;
  iphoneNotifications: boolean;
  // 三六三〇批：true=Bark 钥匙在位时手腕通知优先走 Bark 原生通道（服务端默认开）。
  barkPreferred: boolean;
  healthContext: boolean;
  dndEnabled: boolean;
  dndStart: string;
  dndEnd: string;
  timezoneOffsetMinutes: number;
}

export interface WearableHealthSnapshot {
  id: string;
  deviceId: string;
  // 三七六〇批：apple-health=iPhone 快捷指令桥（苹果健康 → 快捷指令定时 POST）。
  source: 'gadgetbridge' | 'huawei-health-kit' | 'health-connect' | 'manual' | 'apple-health';
  measuredAt: number;
  receivedAt: number;
  heartRate?: number;
  restingHeartRate?: number;
  steps?: number;
  sleepMinutes?: number;
  deepSleepMinutes?: number;
  lightSleepMinutes?: number;
  remSleepMinutes?: number;
  awakeMinutes?: number;
  calories?: number;
  distanceM?: number;
  battery?: number;
  spo2?: number;
  stress?: number;
}

// 三〇七〇批：最近通知去向条目——服务器手腕队列最近几条命令的结局，手腕页「最近通知去哪了」直读。
export interface WearableRecentOutcome {
  id: string;
  source: 'chat' | 'roam' | 'chat-touch' | 'roam-touch' | 'manual' | 'test';
  state: 'pending' | 'running' | 'delivered' | 'failed' | 'expired';
  createdAt: number;
  availableAt: number;
  deliveredAt: number | null;
  deliveredVia: 'iphone-push' | 'bark' | 'android' | null;
  error: string | null;
  preview: string;
}

// 去向条目的人话结局。delivered 讲清走了哪条路（「已交给苹果推送」≠「iPhone 一定弹了横幅」，
// 后一段是设备侧权限的事，排查指引里讲）；expired/failed 的 error 本就是服务器写好的人话原因
//（二四三〇批起：开关拦下/在场免震/补送收敛都有原因句），原样展示。
export function describeWearableOutcome(item: WearableRecentOutcome, now = Date.now()): string {
  if (item.state === 'delivered') {
    if (item.deliveredVia === 'bark') return '已由 Bark 通知送达 iPhone';
    if (item.deliveredVia === 'android') return '已由 Android 桥送到手表';
    if (item.deliveredVia === 'iphone-push') return '已交给苹果推送，作为 iPhone 系统通知送出';
    return '已送出';
  }
  if (item.state === 'failed' || item.state === 'expired') return item.error || '这条没有送出，已停止投递';
  if (item.state === 'running') return '正在投递…';
  return item.availableAt - now > 90_000 ? '按勿扰押后，到点自动送出' : '正在排队送出';
}

export function wearableSourceLabel(source: WearableRecentOutcome['source']): string {
  if (source === 'chat') return '聊天回复';
  if (source === 'roam') return '漫游消息';
  if (source === 'chat-touch' || source === 'roam-touch') return '碰手腕';
  if (source === 'test') return '连接测试';
  return '手动投递';
}

export interface WearableStatus {
  online: boolean;
  enabled: boolean;
  touch: boolean;
  // 新服务器按聊天/漫游各自开关细分主动碰手腕；可选兼容滚动发布窗口。
  chatTouch?: boolean;
  roamTouch?: boolean;
  replies: boolean;
  health: boolean;
  devices: string[];
  settings: WearableRoleSettings;
  workers: Array<{
    id: string;
    deviceName: string;
    deviceModel: string;
    adapter: 'huawei-health' | 'gadgetbridge' | 'android-notification';
    capabilities: string[];
    lastSeenAt: number;
  }>;
  // 一八九〇批：deferred/nextDeferredAt=勿扰押后可见性；可选是防「新前端+旧服务器」窗口期读崩。
  queue: { pending: number; running: number; failed: number; deferred?: number; nextDeferredAt?: number | null };
  iphone: {
    active: boolean;
    subscriptions: number;
    devices: string[];
    lastSeenAt: number | null;
    lastDeliveredAt: number | null;
  };
  // 一三七〇批：http 页面开不了 Web Push 时，服务器侧 Bark 备用路（configured=服务器已有可用 Bark 钥匙）。
  barkBridge?: { configured: boolean; lastDeliveredAt: number | null };
  // 三〇七〇批：最近通知去向；可选是防「新前端+旧服务器」窗口期读崩。
  recent?: WearableRecentOutcome[];
  latestHealth: WearableHealthSnapshot | null;
  // 四〇五〇批：健康趋势底料（新到旧、封顶20、紧凑字段）；可选同为新旧窗口期防读崩。
  healthHistory?: Array<Pick<WearableHealthSnapshot, 'measuredAt' | 'source' | 'steps' | 'sleepMinutes' | 'heartRate' | 'spo2'>>;
  boundaries: {
    deviceModel: string;
    gadgetbridgeSupport: string;
    iosReplies: boolean;
    healthMedicalUse: boolean;
  };
  reachable?: boolean;
  accessConfigured?: boolean;
}

export interface WearableReply {
  id: string;
  aiId: string;
  commandId?: string;
  text: string;
  createdAt: number;
  chatCustody?: 'received' | 'blocked';
  firstHandoff?: 'unattempted' | 'spent';
  directHandoff?: { kind: 'world' | 'roam' | 'farm'; requestId: string; acceptedAt?: number };
}

export type WearableOriginalReference = { requestId: string; token: string };

function key(): string {
  try { return (localStorage.getItem('peek-key') || '').trim(); } catch { return ''; }
}

export function hasWearableAccessKey(): boolean {
  return !!key();
}

/**
 * 独立前台心跳：不依赖任何角色是否开启手表入口。
 * 网页/PWA 正在前台时，服务器据此压掉“当前正在看的单聊角色”已经可见的重复 Bark。
 */
export async function signalWearableForegroundPresence(visible = true, chatAiId = ''): Promise<boolean> {
  if (!key()) return false;
  try {
    const response = await fetch('/api/wearable/presence', {
      method: 'POST', headers: headers(true),
      // 前台心跳同时把设备真实时区捎给服务器。设置页不打开也会自动对表，旅行/夏令时变化后
      // 已被旧时区误押到“早晨”的漫游通知也能立即按新几何重排。
      body: JSON.stringify({ visible, chatAiId: visible ? String(chatAiId || '').slice(0, 120) : '', timezoneOffsetMinutes: -new Date().getTimezoneOffset() }),
      cache: 'no-store', keepalive: !visible, signal: AbortSignal.timeout(4000),
    });
    return response.ok;
  } catch { return false; }
}

// 三七六〇批：手腕页「苹果健康快捷指令桥」指引需要展示带钥匙的成品送数地址（仅本机展示，钥匙本就存在本机）。
export function wearableAccessKey(): string {
  return key();
}

function headers(json = false): Record<string, string> {
  const accessKey = key();
  return {
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...(accessKey ? { 'x-peek-key': accessKey } : {}),
  };
}

let statusCache = new Map<string, { at: number; value: WearableStatus }>();

export const WEARABLE_UNAVAILABLE_CONTEXT = '【设备事实】本轮没有确认到已启用且可用的手表连接。不得描述“隔着手表碰了碰ta”、手腕震动、手表通知已经送达等并未发生的设备互动，也不要输出[手腕:…]或[碰手腕:…]；需要亲近或安慰时只用普通聊天与当前场景中真实可做的动作。';

/** 最近一次状态查询是否明确证明这个角色当前可以投递手腕动作。未知也按不可用处理。 */
export function wearableCanTouchCached(aiId: string): boolean {
  const cached = statusCache.get(String(aiId || ''));
  // “曾经连过”不等于“现在连着”：超过状态接口自身 30 秒 TTL 就降为未知/不可用。
  return !!cached?.value?.enabled
    && Date.now() - cached.at < 30_000
    && cached.value.online === true
    && (cached.value.chatTouch ?? (cached.value.settings?.chatNotifications === true && cached.value.touch === true));
}

/**
 * 最后一道显示/存储护栏：设备不可用时，删掉模型仍然臆造的“隔着手表碰手腕”整行动作。
 * 普通对白和“我的手腕有点疼”之类陈述不碰，只认括号整行且同时含设备词与互动动词。
 */
export function stripUnavailableWearableStageDirections(text: string, canTouch: boolean): string {
  if (canTouch || !text) return text;
  const interaction = /(?:隔着\s*手表|(?:手表|手腕).{0,24}(?:碰|触|敲|点|震|按|轻拍)|(?:碰|触|敲|点|轻拍).{0,24}(?:手表|手腕))/u;
  return String(text).replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => {
      const wrapped = /^[ \t]*[（(]([^（）()\r\n]{1,240})[）)][ \t]*$/u.exec(line);
      return !wrapped || !interaction.test(wrapped[1]);
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function getWearableStatus(aiId: string, force = false): Promise<WearableStatus | null> {
  if (!key()) return null;
  const cached = statusCache.get(aiId);
  if (!force && cached && Date.now() - cached.at < 30_000) return cached.value;
  try {
    const response = await fetch(`/api/wearable/status?aiId=${encodeURIComponent(aiId)}`, {
      headers: headers(), cache: 'no-store', signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) return null;
    const value = await response.json() as WearableStatus;
    value.reachable = true;
    value.accessConfigured = true;
    statusCache.set(aiId, { at: Date.now(), value });
    return value;
  } catch { return null; }
}

export async function saveWearableSettings(aiId: string, patch: Partial<WearableRoleSettings>): Promise<{ ok: boolean; error?: string }> {
  if (!key()) return { ok: false, error: '先在“设置 → 系统体检与自愈”填接入密钥' };
  try {
    const response = await fetch(`/api/wearable/settings/${encodeURIComponent(aiId)}`, {
      method: 'PUT', headers: headers(true), body: JSON.stringify(patch), signal: AbortSignal.timeout(5000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data?.ok) return { ok: false, error: data?.error || `服务器返回 ${response.status}` };
    statusCache.clear();
    window.dispatchEvent(new CustomEvent('fall-wearable-poke'));
    return { ok: true };
  } catch { return { ok: false, error: 'App 没有连上服务器' }; }
}

export async function sendWearableTouch(
  aiId: string,
  bodyRaw: string,
  source: 'chat-touch' | 'manual' | 'test' = 'chat-touch',
  requestId?: string,
): Promise<{ ok: boolean; skipped?: boolean; error?: string; commandId?: string; state?: WearableDeliveryStatus['state'] }> {
  const body = String(bodyRaw || '').replace(/\s+/g, ' ').trim().slice(0, 280);
  if (!body) return { ok: false, error: '没有要送到手腕上的文字' };
  if (!key()) return { ok: false, error: '先填接入密钥' };
  try {
    const response = await fetch('/api/wearable/commands', {
      method: 'POST', headers: headers(true), signal: AbortSignal.timeout(5000),
      body: JSON.stringify({
        aiId, body, source,
        sourceId: requestId || `${source}:${aiId}:${Date.now()}`,
        vibration: source === 'test' ? 'long' : 'double',
        priority: source === 'test' ? 'urgent' : 'normal',
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data?.ok) return { ok: false, error: data?.error || `服务器返回 ${response.status}` };
    statusCache.clear();
    return {
      ok: true,
      skipped: !!data?.skipped,
      commandId: String(data?.command?.id || '') || undefined,
      state: data?.command?.state,
    };
  } catch { return { ok: false, error: 'App 没有连上服务器' }; }
}

function healthLine(snapshot: WearableHealthSnapshot | null): string {
  if (!snapshot || Date.now() - snapshot.measuredAt > 36 * 60 * 60_000) return '';
  const bits: string[] = [];
  if (snapshot.heartRate !== undefined) bits.push(`心率${Math.round(snapshot.heartRate)}次/分`);
  if (snapshot.steps !== undefined) bits.push(`步数${Math.round(snapshot.steps)}`);
  if (snapshot.sleepMinutes !== undefined) bits.push(`睡眠约${Math.round(snapshot.sleepMinutes / 6) / 10}小时`);
  if (snapshot.battery !== undefined) bits.push(`电量${Math.round(snapshot.battery)}%`);
  if (snapshot.spo2 !== undefined) bits.push(`血氧${Math.round(snapshot.spo2)}%`);
  if (!bits.length) return '';
  const minutes = Math.max(0, Math.round((Date.now() - snapshot.measuredAt) / 60_000));
  const age = minutes < 2 ? '刚刚' : minutes < 60 ? `${minutes}分钟前` : `${Math.round(minutes / 60)}小时前`;
  return `手表最近同步的身体情境（${age}采样，可能不是实时、不能当医疗判断）：${bits.slice(0, 5).join('，')}。只在这轮确实相关时自然参考，不要机械报数。`;
}

// 只放动态尾部；同一段由 tailOnce 去重，不改变稳定 systemHash。
// 五八〇〇批：关闭/断线/查不到也必须注入明确的“不可用事实”。过去只在可用时说话，模型会从旧
// 记忆或角色习惯自行脑补手表动作；“没有正面能力块”不等于模型知道设备没连。
export async function wearableCapabilityLine(aiId: string): Promise<string> {
  const status = await getWearableStatus(aiId);
  const chatTouch = status?.chatTouch ?? (status?.settings?.chatNotifications === true && status?.touch === true);
  if (!status?.enabled || !status.online || !chatTouch) return WEARABLE_UNAVAILABLE_CONTEXT;
  const blocks: string[] = [];
  blocks.push('华为 Watch Fit 3 的手腕投递通道现在可用。你若此刻真的想隔着手表轻轻碰一碰ta，可在回复中另起一行写 [手腕:显示在手表上的短句]；系统会经随身 iPhone 通知或近场 Android 桥实际投递，不要只口头声称做过。不合适时不用。');
  if (status.settings?.healthContext) {
    const line = healthLine(status.latestHealth);
    if (line) blocks.push(line);
  }
  return blocks.join('\n');
}

export async function fetchWearableReplies(aiIds: string[], options?: { visible?: boolean; active?: boolean; chatAiId?: string }): Promise<{ replies: WearableReply[]; enabled: boolean }> {
  const ids = [...new Set(aiIds.map(String).filter(Boolean))].slice(0, 30);
  if (!ids.length || !key()) return { replies: [], enabled: false };
  try {
    // visible=1 表示Fall网页/PWA 正在前台；chatAiId 进一步说明当前真正在看的单聊角色。
    // 只有该角色的普通聊天可免重复推送，漫游与其它页面不吃这道闸。active=1 只供作息观察。
    const presence = options?.visible ? '&visible=1' : '';
    const activity = options?.active ? '&active=1' : '';
    const chatScope = options?.visible ? `&chatAiId=${encodeURIComponent(String(options.chatAiId || '').slice(0, 120))}` : '';
    const timezone = `&tz=${encodeURIComponent(String(-new Date().getTimezoneOffset()))}`;
    const response = await fetch(`/api/wearable/replies?aiIds=${encodeURIComponent(ids.join(','))}${presence}${activity}${chatScope}${timezone}&protocol=first-handoff-v1`, {
      headers: headers(), cache: 'no-store', signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return { replies: [], enabled: false };
    const data = await response.json();
    return {
      replies: Array.isArray(data?.replies) ? data.replies.slice(0, 96) : [],
      enabled: data?.enabled === true,
    };
  } catch { return { replies: [], enabled: false }; }
}

export async function wearableFirstHandoffAvailable(message: { id: string; aiId?: string; content: string; timestamp: number }): Promise<boolean> {
  if (!message.id.startsWith('wearable-user-') || !message.aiId) return false;
  const batch = await fetchWearableReplies([message.aiId]);
  return batch.replies.some(reply => `wearable-user-${reply.id}` === message.id && reply.aiId === message.aiId
    && reply.createdAt === message.timestamp && reply.text === message.content
    && reply.firstHandoff === 'unattempted' && !reply.chatCustody);
}

export async function claimWearableFirstHandoff(message: { id: string; aiId?: string; content: string; timestamp: number }): Promise<string | undefined> {
  if (!message.id.startsWith('wearable-user-') || !message.aiId || !key()) return undefined;
  try {
    const response = await fetch(`/api/wearable/replies/${encodeURIComponent(message.id.slice('wearable-user-'.length))}/first-handoff`, {
      method: 'POST', headers: headers(true), cache: 'no-store', signal: AbortSignal.timeout(5000),
      body: JSON.stringify({ aiId: message.aiId, createdAt: message.timestamp, text: message.content }),
    });
    if (!response.ok) return undefined;
    const data = await response.json();
    return data?.ok === true && typeof data.token === 'string' && /^[a-f0-9-]{36}$/.test(data.token) ? data.token : undefined;
  } catch { return undefined; }
}

export async function acknowledgeWearableReply(id: string): Promise<void> {
  if (!id || !key()) return;
  try {
    await fetch(`/api/wearable/replies/${encodeURIComponent(id)}/ack`, {
      method: 'POST', headers: headers(true), body: '{}', signal: AbortSignal.timeout(4000),
    });
  } catch { /* 本地幂等账会拦重复展示，下次继续补 ACK */ }
}

export interface IphonePushClientState {
  supported: boolean;
  ios: boolean;
  standalone: boolean;
  permission: NotificationPermission | 'unavailable';
  subscribed: boolean;
  ready: boolean;
  capabilities: WearablePushCapabilities;
  capabilityError?: string;
  preparationError?: string;
}

export interface WearablePushCapabilities {
  ios: boolean;
  standalone: boolean;
  secureContext: boolean;
  serviceWorker: boolean;
  notifications: boolean;
  pushManager: boolean;
}

interface PreparedIphonePush {
  registration: ServiceWorkerRegistration;
  publicKey: string;
  subscription: PushSubscription | null;
}

let preparedIphonePush: PreparedIphonePush | null = null;
let iphonePushPreparation: Promise<{ ok: boolean; error?: string }> | null = null;

async function waitForServiceWorkerReady(timeoutMs = 8000): Promise<ServiceWorkerRegistration> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new DOMException('Service Worker readiness timed out', 'TimeoutError')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function isIosDevice(): boolean {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isStandaloneApp(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches === true
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function wearablePushCapabilityError(capabilities: WearablePushCapabilities): string {
  // 一四八〇批·用户 0812 直令「不要https，就要用我原来的http」：安全上下文检查提到最前
  // （http 页面上主屏幕/能力引导全是无效步骤），且不再劝人换地址——http 下系统级 Web Push
  // 开不了是浏览器硬限制，解法=服务器侧 Bark 备用路，原 http 地址照用。
  if (!capabilities.secureContext) {
    return 'http 页面开不了系统级推送（浏览器硬限制，不是Fall的问题），不用换地址：手腕通知会自动改走 Bark 备用路——服务器直接推到 iPhone 的 Bark App，手表照样镜像震动。只要设置里保存过 Bark 钥匙就能送达。';
  }
  if (capabilities.ios && !capabilities.standalone) {
    return '你现在是在 iPhone 的 Chrome／普通浏览器标签页。Chrome 可以安装Fall，但普通标签页本身不能接收 iOS 后台推送：点“共享 → 添加到主屏幕”，保持“打开为网页 App／Open as Web App”开启，再从桌面的Fall图标打开。';
  }
  if (capabilities.ios && (!capabilities.serviceWorker || !capabilities.notifications || !capabilities.pushManager)) {
    return '这个 iPhone 主屏幕实例没有开放完整 Web Push。请确认 iOS 16.4 以上；若桌面图标是以前添加的普通书签，请删除旧图标，用 Chrome 重新“添加到主屏幕”，并保持“打开为网页 App”开启。';
  }
  if (!capabilities.serviceWorker) {
    return '当前 Chrome 没有开放 Service Worker；请退出应用内嵌页面，改用完整的 Chrome 打开Fall页面。';
  }
  if (!capabilities.notifications) {
    return '当前 Chrome 没有开放系统通知接口；请更新 Chrome，并检查系统或浏览器是否禁用了网站通知能力。';
  }
  if (!capabilities.pushManager) {
    return '当前 Chrome 没有开放后台 Push 接口；请更新 Chrome，并确认不是受限制的内嵌浏览器环境。';
  }
  return '';
}

function detectWearablePushCapabilities(): WearablePushCapabilities {
  const serviceWorker = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  const registrationPushManager = typeof ServiceWorkerRegistration !== 'undefined'
    && 'pushManager' in ServiceWorkerRegistration.prototype;
  return {
    ios: isIosDevice(),
    standalone: isStandaloneApp(),
    secureContext: typeof window !== 'undefined' && window.isSecureContext === true,
    serviceWorker,
    notifications: typeof Notification !== 'undefined',
    pushManager: typeof PushManager !== 'undefined' || registrationPushManager,
  };
}

function pushSupported(capabilities = detectWearablePushCapabilities()): boolean {
  return wearablePushCapabilityError(capabilities) === '';
}

export function pushDeviceId(): string {
  const storageKey = 'pgy-wearable-push-device-v1';
  try {
    const existing = localStorage.getItem(storageKey);
    if (existing) return existing;
    const created = `pwa-${crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
    localStorage.setItem(storageKey, created);
    return created;
  } catch { return `pwa-${Date.now()}`; }
}

function applicationServerKey(value: string): Uint8Array<ArrayBuffer> {
  const padded = value + '='.repeat((4 - value.length % 4) % 4);
  const raw = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function currentPushSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration('/');
  return registration?.pushManager.getSubscription() || null;
}

export async function prepareIphoneWearablePush(force = false): Promise<{ ok: boolean; error?: string }> {
  const capabilities = detectWearablePushCapabilities();
  const capabilityError = wearablePushCapabilityError(capabilities);
  if (capabilityError) return { ok: false, error: capabilityError };
  if (!key()) return { ok: false, error: '先在“设置 → 系统体检与自愈”填接入密钥' };
  if (force) {
    preparedIphonePush = null;
    iphonePushPreparation = null;
  }
  if (preparedIphonePush) return { ok: true };
  if (iphonePushPreparation) return iphonePushPreparation;
  iphonePushPreparation = (async () => {
    try {
      const registration = await navigator.serviceWorker.register('/wearable-sw.js', { scope: '/' });
      await waitForServiceWorkerReady();
      const keyResponse = await fetch('/api/wearable/iphone/public-key', {
        headers: headers(), cache: 'no-store', signal: AbortSignal.timeout(5000),
      });
      const keyData = await keyResponse.json().catch(() => ({}));
      const publicKey = String(keyData?.publicKey || '');
      if (!keyResponse.ok || !publicKey) return { ok: false, error: '服务器还没有准备好苹果通知密钥' };
      let subscription = await registration.pushManager.getSubscription();
      const savedKey = localStorage.getItem('pgy-wearable-vapid-public-v1');
      if (subscription && savedKey && savedKey !== publicKey) {
        await subscription.unsubscribe();
        subscription = null;
      }
      preparedIphonePush = {
        registration,
        publicKey,
        subscription,
      };
      return { ok: true };
    } catch {
      return { ok: false, error: '通知组件准备失败，请检查网络后点一次刷新' };
    } finally {
      iphonePushPreparation = null;
    }
  })();
  return iphonePushPreparation;
}

export async function getIphonePushClientState(forcePreparation = false): Promise<IphonePushClientState> {
  const capabilities = detectWearablePushCapabilities();
  const capabilityError = wearablePushCapabilityError(capabilities);
  const supported = !capabilityError;
  let subscribed = false;
  let preparationError = '';
  if (supported && key()) {
    const prepared = await prepareIphoneWearablePush(forcePreparation);
    if (!prepared.ok) preparationError = prepared.error || '通知组件还没有准备好';
  }
  if (supported) {
    try {
      const subscription = preparedIphonePush?.subscription || await currentPushSubscription();
      subscribed = !!subscription;
      if (preparedIphonePush) preparedIphonePush.subscription = subscription;
    } catch { /* Only report confirmed state. */ }
  }
  return {
    supported,
    ios: capabilities.ios,
    standalone: capabilities.standalone,
    permission: capabilities.notifications ? Notification.permission : 'unavailable',
    subscribed,
    ready: !!preparedIphonePush,
    capabilities,
    ...(capabilityError ? { capabilityError } : {}),
    ...(preparationError ? { preparationError } : {}),
  };
}

export async function enableIphoneWearablePush(): Promise<{ ok: boolean; error?: string }> {
  const capabilities = detectWearablePushCapabilities();
  const capabilityError = wearablePushCapabilityError(capabilities);
  if (capabilityError) return { ok: false, error: capabilityError };
  if (!key()) return { ok: false, error: '先在“设置 → 系统体检与自愈”填接入密钥' };
  if (Notification.permission === 'denied') {
    return { ok: false, error: '通知权限以前被拒绝了；请到 iPhone“设置 → 通知 → Lapis／Lapis”重新允许' };
  }
  // Apple 要求 PushSubscription 由本次点按直接触发。Service Worker 和 VAPID 公钥
  // 已在页面加载时预备好，这里不能先跨过网络 await 再调用 subscribe。
  if (!preparedIphonePush) {
    const prepared = await prepareIphoneWearablePush(true);
    return prepared.ok
      ? { ok: false, error: '通知组件刚准备好，请再点一次“开启通知”完成系统授权' }
      : prepared;
  }
  try {
    const { registration, publicKey } = preparedIphonePush;
    let subscription = preparedIphonePush.subscription;
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey(publicKey),
      });
    }
    preparedIphonePush.subscription = subscription;
    const response = await fetch('/api/wearable/iphone/subscribe', {
      method: 'POST', headers: headers(true), signal: AbortSignal.timeout(7000),
      body: JSON.stringify({
        subscription: subscription.toJSON(),
        deviceId: pushDeviceId(),
        deviceName: isIosDevice() ? '随身 iPhone' : '主屏幕 App',
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data?.ok) return { ok: false, error: data?.error || '服务器没有接住这台 iPhone 的通知订阅' };
    localStorage.setItem('pgy-wearable-vapid-public-v1', publicKey);
    statusCache.clear();
    return { ok: true };
  } catch (error) {
    const name = error instanceof DOMException ? error.name : '';
    const latestPermission: string = Notification.permission;
    if (name === 'NotAllowedError' || latestPermission === 'denied') {
      return { ok: false, error: '通知权限没有允许；请到 iPhone 设置的“通知”里允许 Lapis／Lapis' };
    }
    if (name === 'AbortError' || name === 'InvalidStateError') {
      return { ok: false, error: 'iPhone 没有完成系统订阅，请保持从主屏幕图标打开后再点一次' };
    }
    return { ok: false, error: error instanceof Error ? `通知接入失败：${error.message}` : 'iPhone 通知接入失败' };
  }
}

export async function disableIphoneWearablePush(): Promise<{ ok: boolean; error?: string }> {
  try {
    const subscription = await currentPushSubscription();
    if (!subscription) return { ok: true };
    if (key()) {
      await fetch('/api/wearable/iphone/unsubscribe', {
        method: 'POST', headers: headers(true), signal: AbortSignal.timeout(5000),
        body: JSON.stringify({ endpoint: subscription.endpoint }),
      }).catch(() => undefined);
    }
    await subscription.unsubscribe();
    if (preparedIphonePush) preparedIphonePush.subscription = null;
    statusCache.clear();
    return { ok: true };
  } catch { return { ok: false, error: '这台 iPhone 的通知订阅暂时无法关闭' }; }
}

export interface WearableDeliveryStatus {
  id: string;
  state: 'pending' | 'running' | 'delivered' | 'failed' | 'expired';
  attempts: number;
  error?: string;
  deliveredAt?: number;
  expiresAt: number;
}

export async function getWearableDeliveryStatus(id: string): Promise<WearableDeliveryStatus | null> {
  if (!id || !key()) return null;
  try {
    const response = await fetch(`/api/wearable/commands/${encodeURIComponent(id)}/status`, {
      headers: headers(), cache: 'no-store', signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return null;
    const data = await response.json().catch(() => ({}));
    return data?.ok && data?.command ? data.command as WearableDeliveryStatus : null;
  } catch { return null; }
}

export async function waitWearableDelivery(id: string, timeoutMs = 12_000): Promise<WearableDeliveryStatus | null> {
  const deadline = Date.now() + Math.max(1000, Math.min(20_000, timeoutMs));
  let latest: WearableDeliveryStatus | null = null;
  while (Date.now() < deadline) {
    latest = await getWearableDeliveryStatus(id) || latest;
    if (latest && ['delivered', 'failed', 'expired'].includes(latest.state)) return latest;
    await new Promise((resolve) => setTimeout(resolve, 800));
  }
  return latest;
}
