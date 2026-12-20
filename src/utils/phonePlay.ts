export type PhonePlayOrigin = 'chat' | 'roam';

export interface PhonePlayStatus {
  online: boolean;
  workers: number;
  devices: string[];
  pending: number;
  running: number;
  sessions?: Array<{
    id: string;
    aiId: string;
    roleName?: string;
    deviceName?: string;
    origin?: PhonePlayOrigin;
    status: 'active' | 'deciding' | 'paused' | 'stopped';
    segment: number;
    createdAt: number;
    updatedAt: number;
    stopReason?: string;
  }>;
  /** 能否读到服务器状态；false 可能是网络或接入密钥问题，不等同于 worker 离线。 */
  reachable?: boolean;
  accessConfigured?: boolean;
  /** 接收端进程活着但手机不可用时的降级报到：解释 OFFLINE 的真实原因。 */
  receiver?: { deviceName: string; deviceState: string; reportedAt: number };
}

export interface PhonePlayResult {
  id: string;
  aiId: string;
  roleName?: string;
  intent: string;
  status: 'done' | 'failed' | 'cancelled';
  result?: string;
  screenshotDataUrl?: string;
  finishedAt?: number;
  mode?: 'single' | 'continuous';
  sessionId?: string;
  segment?: number;
  sessionStatus?: 'active' | 'deciding' | 'paused' | 'stopped';
}

export interface PhonePlayRuntime {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt?: string;
  barkKey?: string;
  iconUrl?: string;
  roleName?: string;
}

function accessHeaders(json = false): Record<string, string> {
  const key = (localStorage.getItem('peek-key') || '').trim();
  return {
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...(key ? { 'x-peek-key': key } : {}),
  };
}

function hasAccessKey(): boolean {
  return !!(localStorage.getItem('peek-key') || '').trim();
}

let cachedStatus: { at: number; value: PhonePlayStatus } | null = null;

function notifyPhonePlayChanged(): void {
  try { window.dispatchEvent(new CustomEvent('pgy-phone-play-changed')); } catch { /* 非浏览器测试环境 */ }
}

export async function getPhonePlayStatus(force = false): Promise<PhonePlayStatus> {
  if (!hasAccessKey()) return { online: false, workers: 0, devices: [], pending: 0, running: 0, reachable: false, accessConfigured: false };
  if (!force && cachedStatus && Date.now() - cachedStatus.at < 45_000) return cachedStatus.value;
  try {
    const r = await fetch('/api/phone-play/status', {
      headers: accessHeaders(),
      signal: AbortSignal.timeout(3500),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const d = await r.json();
    const value = {
      online: !!d?.online,
      workers: Math.max(0, Number(d?.workers) || 0),
      devices: Array.isArray(d?.devices) ? d.devices.map((x: unknown) => String(x || '').trim()).filter(Boolean).slice(0, 8) : [],
      pending: Math.max(0, Number(d?.pending) || 0),
      running: Math.max(0, Number(d?.running) || 0),
      sessions: Array.isArray(d?.sessions) ? d.sessions.slice(0, 24) : [],
      reachable: true,
      accessConfigured: true,
      ...(d?.receiver && typeof d.receiver === 'object' ? {
        receiver: {
          deviceName: String(d.receiver.deviceName || '').slice(0, 80),
          deviceState: String(d.receiver.deviceState || '').slice(0, 24),
          reportedAt: Math.max(0, Number(d.receiver.reportedAt) || 0),
        },
      } : {}),
    };
    cachedStatus = { at: Date.now(), value };
    return value;
  } catch {
    return { online: false, workers: 0, devices: [], pending: 0, running: 0, reachable: false, accessConfigured: true };
  }
}

// 这句只放动态尾部：接收端离线时完全不注入，也不会改变 Claude 的稳定 system/cache 前缀。
export async function phonePlayCapabilityLine(aiId?: string): Promise<string> {
  const s = await getPhonePlayStatus();
  if (!s.online) return '';
  const busy = s.pending + s.running;
  const device = s.devices.length ? `已明确绑定的独立安卓手机“${s.devices.join('、')}”` : '已明确绑定的独立安卓手机';
  const session = aiId ? s.sessions?.find((item) => item.aiId === aiId && (item.status === 'active' || item.status === 'deciding')) : undefined;
  if (session) {
    return `（你正在${device}里连续玩，已经到第${session.segment}段；真实操作会自己接着进行，不会被普通聊天的一次回复截断。你仍可以像平常一样给ta发消息，发完也会继续；你自己想停可以自然说出来，ta明确说“停下来/别玩了/回来”时系统会立即收口。）`;
  }
  return `（${device}的本地游玩接收端现在在线${busy ? `，已有${busy}趟在路上` : ''}。它不是ta平时聊天用的iPhone。只想完成一件事时可另起一行写 [手机:你想做的事]；如果ta明确给你一段自由时间、允许你一直玩到自己想停或ta叫停，可写 [手机连续:第一件想做的事]。连续游玩时你可以途中给ta发消息，发完仍会继续。结果和末屏截图会回到同一聊天与共同活动线。用不上就当没看见。）`;
}

export async function startPhonePlay(
  aiId: string,
  intentRaw: string,
  origin: PhonePlayOrigin = 'chat',
  requestId?: string,
  options?: { continuous?: boolean; runtime?: PhonePlayRuntime; roleName?: string },
): Promise<{ ok: boolean; id?: string; error?: string }> {
  const intent = String(intentRaw || '').trim().slice(0, 320);
  if (!aiId || intent.length < 2) return { ok: false, error: '没有说清想在手机上做什么' };
  if (!hasAccessKey()) return { ok: false, error: '需要先在漫游页的查岗设置里填接入密钥' };
  try {
    const r = await fetch('/api/phone-play/tasks', {
      method: 'POST',
      headers: accessHeaders(true),
      body: JSON.stringify({
        aiId, intent, origin, requestId,
        roleName: options?.roleName || options?.runtime?.roleName || '',
        mode: options?.continuous ? 'continuous' : 'single',
        ...(options?.continuous && options.runtime ? { runtime: options.runtime } : {}),
      }),
      signal: AbortSignal.timeout(5000),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d?.ok) return { ok: false, error: d?.error || `服务器返回 ${r.status}` };
    cachedStatus = null;
    notifyPhonePlayChanged();
    return { ok: true, id: String(d?.task?.id || '') || undefined };
  } catch {
    return { ok: false, error: 'App 没有连上服务器' };
  }
}

export async function stopPhonePlay(aiId: string, reason = 'ta在聊天里叫我停下来，我已经停下了'): Promise<boolean> {
  if (!aiId || !hasAccessKey()) return false;
  try {
    const r = await fetch('/api/phone-play/stop', {
      method: 'POST',
      headers: accessHeaders(true),
      body: JSON.stringify({ aiId, reason }),
      keepalive: true,
      signal: AbortSignal.timeout(5000),
    });
    if (r.ok) { cachedStatus = null; notifyPhonePlayChanged(); }
    return r.ok;
  } catch { return false; }
}

export async function stopAllPhonePlay(reason = 'ta按下了手机停止键，我已经立即停下了'): Promise<boolean> {
  if (!hasAccessKey()) return false;
  try {
    const r = await fetch('/api/phone-play/stop', {
      method: 'POST',
      headers: accessHeaders(true),
      body: JSON.stringify({ all: true, reason }),
      keepalive: true,
      signal: AbortSignal.timeout(5000),
    });
    if (r.ok) { cachedStatus = null; notifyPhonePlayChanged(); }
    return r.ok;
  } catch { return false; }
}

export async function fetchPhonePlayResults(aiIds: string[]): Promise<PhonePlayResult[]> {
  const ids = [...new Set(aiIds.map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 20);
  if (!ids.length || !hasAccessKey()) return [];
  try {
    const q = encodeURIComponent(ids.join(','));
    const r = await fetch(`/api/phone-play/results?aiIds=${q}`, {
      headers: accessHeaders(),
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) return [];
    const d = await r.json();
    return Array.isArray(d?.tasks) ? d.tasks.slice(0, 20) : [];
  } catch {
    return [];
  }
}

export async function ackPhonePlayResult(id: string): Promise<void> {
  if (!id || !hasAccessKey()) return;
  try {
    await fetch(`/api/phone-play/results/${encodeURIComponent(id)}/ack`, {
      method: 'POST',
      headers: accessHeaders(true),
      body: '{}',
      signal: AbortSignal.timeout(3500),
    });
  } catch { /* 下次轮询会按本地账本再补 ack，不重复展示 */ }
}
