export type ClaudeUsageTotals = {
  resume: number;
  full: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheCreate: number;
};

export type ClaudeUsagePeriod = {
  startKey: string;
  endKey: string;
  complete: boolean;
  usageDays: number;
  chat: ClaudeUsageTotals;
  roam: ClaudeUsageTotals;
  other: ClaudeUsageTotals;
  byPurpose: Record<string, ClaudeUsageTotals>;
};

export type ClaudeDailyUsageView = {
  timezone: 'Asia/Taipei';
  coverageStartMs: number;
  today: ClaudeUsagePeriod;
  previous10Days: ClaudeUsagePeriod;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;
const FIELDS = ['resume', 'full', 'input', 'output', 'cacheRead', 'cacheCreate'] as const;

const count = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};

const empty = (): ClaudeUsageTotals => ({ resume: 0, full: 0, input: 0, output: 0, cacheRead: 0, cacheCreate: 0 });

function add(target: ClaudeUsageTotals, raw: any): void {
  for (const field of FIELDS) target[field] += count(raw?.[field]);
}

function dayIndex(at: number): number {
  return Math.floor((at + TAIPEI_OFFSET_MS) / DAY_MS);
}

function keyFromDayIndex(index: number): string {
  return new Date(index * DAY_MS).toISOString().slice(0, 10);
}

function startMsFromDayIndex(index: number): number {
  return index * DAY_MS - TAIPEI_OFFSET_MS;
}

function period(days: any, startIndex: number, endIndex: number, coverageStartMs: number): ClaudeUsagePeriod {
  const value: ClaudeUsagePeriod = {
    startKey: keyFromDayIndex(startIndex),
    endKey: keyFromDayIndex(endIndex),
    complete: coverageStartMs <= startMsFromDayIndex(startIndex),
    usageDays: 0,
    chat: empty(),
    roam: empty(),
    other: empty(),
    byPurpose: {},
  };
  for (let index = startIndex; index <= endIndex; index += 1) {
    const row = days?.[keyFromDayIndex(index)];
    if (!row?.byPurpose || typeof row.byPurpose !== 'object') continue;
    value.usageDays += 1;
    for (const [purpose, usage] of Object.entries(row.byPurpose)) {
      const purposeBook = value.byPurpose[purpose] || (value.byPurpose[purpose] = empty());
      add(purposeBook, usage);
      if (purpose === 'chat') add(value.chat, usage);
      else if (/^roam(?:-|$)/.test(purpose)) add(value.roam, usage);
      else add(value.other, usage);
    }
  }
  return value;
}

/**
 * 解释bridge已有的无正文日账。当天与前10个完整自然日互不重叠；覆盖不完整时
 * 保留真实小计并明确标记，不把缺失日期补成0。
 */
export function parseClaudeDailyUsage(raw: any, now = Date.now()): ClaudeDailyUsageView | null {
  const coverageStartMs = count(raw?.coverageStartMs);
  if (!coverageStartMs || raw?.timezone !== 'Asia/Taipei' || !raw?.days || typeof raw.days !== 'object') return null;
  const todayIndex = dayIndex(now);
  return {
    timezone: 'Asia/Taipei',
    coverageStartMs,
    today: period(raw.days, todayIndex, todayIndex, coverageStartMs),
    previous10Days: period(raw.days, todayIndex - 10, todayIndex - 1, coverageStartMs),
  };
}

export function claudeUsageTurns(usage: ClaudeUsageTotals): number {
  return usage.resume + usage.full;
}

export function formatClaudeDailyUsageCompact(view: ClaudeDailyUsageView | null | undefined): string {
  if (!view) return '聊天/漫游记录待同步';
  const todayScope = view.today.complete ? '今' : '今(起记后)';
  const today = `${todayScope}聊${claudeUsageTurns(view.today.chat)}/漫${claudeUsageTurns(view.today.roam)}`;
  return `${today} · 前10聊${claudeUsageTurns(view.previous10Days.chat)}/漫${claudeUsageTurns(view.previous10Days.roam)}`;
}
