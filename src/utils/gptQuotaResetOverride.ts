const STORAGE_KEY = 'gpt-quota-reset-overrides-v1';

function readAll(): Record<string, string> {
  try {
    const value = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

export function gptQuotaResetAccountKey(internalBridge: boolean, baseUrl?: string): string {
  if (internalBridge) return 'internal-chatgpt-subscription';
  try {
    const url = new URL(String(baseUrl || ''), window.location.origin);
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}` || 'external-chatgpt-subscription';
  } catch { return String(baseUrl || 'external-chatgpt-subscription').slice(0, 300); }
}

export function readGptQuotaResetOverride(accountKey: string): string {
  const value = readAll()[accountKey];
  return typeof value === 'string' && Number.isFinite(new Date(value).getTime()) ? value : '';
}

export function writeGptQuotaResetOverride(accountKey: string, value: string): void {
  try {
    const all = readAll();
    if (value && Number.isFinite(new Date(value).getTime())) all[accountKey] = new Date(value).toISOString();
    else delete all[accountKey];
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch { /* 私密模式写不了时只保留本次组件状态，不影响额度读取 */ }
}

export function toDateTimeLocalValue(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromDateTimeLocalValue(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : '';
}

export function gptResetCountdown(iso: string, now = Date.now()): string {
  const at = new Date(iso).getTime();
  if (!Number.isFinite(at)) return '刷新时间待查';
  const minutes = Math.ceil((at - now) / 60000);
  if (minutes <= 0) return '已到你填写的刷新时间';
  if (minutes < 60) return `还有${minutes}分钟`;
  const hours = Math.ceil(minutes / 60);
  if (hours < 24) return `还有${hours}小时`;
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return `还有${days}天${restHours ? `${restHours}小时` : ''}`;
}

export function formatManualGptReset(iso: string, now = Date.now()): string {
  const at = new Date(iso);
  if (!Number.isFinite(at.getTime())) return '刷新时间待查';
  const exact = at.toLocaleString('zh-CN', {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const countdown = gptResetCountdown(iso, now);
  return countdown.startsWith('已到') ? countdown : `${exact}刷新（${countdown}）`;
}
