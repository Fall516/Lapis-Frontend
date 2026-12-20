export const CLAUDE_MEMBERSHIP_START_KEY = 'claude-membership-start-date';
export const CLAUDE_MEMBERSHIP_CHANGE_EVENT = 'claude-membership-change';

export interface ClaudeMembershipSnapshot {
  startDateChina: string;
  renewalDateUS: string;
  renewalDateChina: string;
  daysRemaining: number;
}

type DateParts = { year: number; month: number; day: number; hour: number; minute: number };

const CHINA_TIME_ZONE = 'Asia/Shanghai';
const US_TIME_ZONE = 'America/Los_Angeles';
const CHINA_INPUT_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/;
const DAY_MS = 24 * 60 * 60 * 1000;

function partsInTimeZone(date: Date, timeZone: string): DateParts {
  const entries = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(entries.find((part) => part.type === type)?.value || 0);
  return { year: value('year'), month: value('month'), day: value('day'), hour: value('hour'), minute: value('minute') };
}

function parseChinaInput(value: string): Date | null {
  const match = CHINA_INPUT_RE.exec(value);
  if (!match) return null;
  const parts: DateParts = {
    year: Number(match[1]), month: Number(match[2]), day: Number(match[3]),
    hour: match[4] == null ? 12 : Number(match[4]), minute: match[5] == null ? 0 : Number(match[5]),
  };
  const utc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour - 8, parts.minute);
  const check = partsInTimeZone(new Date(utc), CHINA_TIME_ZONE);
  if (check.year !== parts.year || check.month !== parts.month || check.day !== parts.day || check.hour !== parts.hour || check.minute !== parts.minute) return null;
  return new Date(utc);
}

function zonedWallTimeToUtc(parts: DateParts, timeZone: string): number {
  const wanted = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  let guess = wanted;
  for (let i = 0; i < 4; i++) {
    const actual = partsInTimeZone(new Date(guess), timeZone);
    const actualWall = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute);
    const delta = wanted - actualWall;
    guess += delta;
    if (delta === 0) break;
  }
  return guess;
}

function billingWallTime(anchor: DateParts, monthOffset: number): DateParts {
  const targetMonth = new Date(Date.UTC(anchor.year, anchor.month - 1 + monthOffset, 1));
  const year = targetMonth.getUTCFullYear();
  const month = targetMonth.getUTCMonth() + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { year, month, day: Math.min(anchor.day, lastDay), hour: anchor.hour, minute: anchor.minute };
}

function formatDate(parts: DateParts): string {
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

export function calculateClaudeMembership(startDateChina: string, now = new Date()): ClaudeMembershipSnapshot | null {
  const startedAt = parseChinaInput(startDateChina);
  if (!startedAt || startedAt.getTime() > now.getTime()) return null;

  const anchorUS = partsInTimeZone(startedAt, US_TIME_ZONE);
  const nowUS = partsInTimeZone(now, US_TIME_ZONE);
  let offset = (nowUS.year - anchorUS.year) * 12 + (nowUS.month - anchorUS.month);
  if (offset < 0) return null;
  let renewalAt = zonedWallTimeToUtc(billingWallTime(anchorUS, offset), US_TIME_ZONE);
  if (renewalAt <= now.getTime()) renewalAt = zonedWallTimeToUtc(billingWallTime(anchorUS, offset + 1), US_TIME_ZONE);

  return {
    startDateChina,
    renewalDateUS: formatDate(partsInTimeZone(new Date(renewalAt), US_TIME_ZONE)),
    renewalDateChina: formatDate(partsInTimeZone(new Date(renewalAt), CHINA_TIME_ZONE)),
    daysRemaining: Math.max(0, Math.ceil((renewalAt - now.getTime()) / DAY_MS)),
  };
}

export function readClaudeMembershipStart(): string {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(CLAUDE_MEMBERSHIP_START_KEY) || '';
}

export function formatMembershipMonthDay(dateOnly: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOnly);
  return match ? `${match[2]}-${match[3]}` : dateOnly;
}

export function currentChinaDateTimeInput(now = new Date()): string {
  const parts = partsInTimeZone(now, CHINA_TIME_ZONE);
  return `${formatDate(parts)}T${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
}
