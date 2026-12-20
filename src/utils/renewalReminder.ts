export type RenewalMode = 'days' | 'date';
export type RenewalStatus = 'active' | 'completed';
export type RenewalRepeat = 'none' | 'weekly' | 'monthly';

export interface RenewalReminderItem {
  id: string;
  title: string;
  note: string;
  mode: RenewalMode;
  daysSet?: number;
  targetDate: string;
  status: RenewalStatus;
  aiId: string;
  roleName: string;
  barkSet: boolean;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  roleNotifiedFor?: string;
  barkNotifiedFor?: string;
  repeat?: RenewalRepeat;
  anchorDay?: number;
  notifyDayBefore?: boolean;
  barkStages?: string[];
}

const TAIPEI_OFFSET_MS = 8 * 3600_000;

export function taipeiToday(now = Date.now()): string {
  return new Date(now + TAIPEI_OFFSET_MS).toISOString().slice(0, 10);
}

function ymdNumber(value: string): number {
  const at = Date.parse(`${value}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(at) ? Math.floor(at / 86400000) : Number.NaN;
}

export function renewalDaysLeft(targetDate: string, today = taipeiToday()): number {
  return ymdNumber(targetDate) - ymdNumber(today);
}

export function renewalDayLabel(targetDate: string, today = taipeiToday()): string {
  const days = renewalDaysLeft(targetDate, today);
  if (!Number.isFinite(days)) return '日期待确认';
  if (days < 0) return `已到期 ${Math.abs(days)} 天`;
  if (days === 0) return '今天到期';
  if (days === 1) return '明天到期';
  return `还剩 ${days} 天`;
}

export function renewalDateLabel(targetDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(targetDate);
  return match ? `${match[1]}年${Number(match[2])}月${Number(match[3])}日` : targetDate;
}

export function renewalRepeatLabel(repeat?: RenewalRepeat): string {
  if (repeat === 'weekly') return '每周循环';
  if (repeat === 'monthly') return '每月循环';
  return '';
}
