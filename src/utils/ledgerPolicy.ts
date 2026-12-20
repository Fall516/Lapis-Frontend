export const EXPENSE_CATEGORIES = [
  ['daily', '日常'],
  ['food', '餐饮'],
  ['transport', '交通'],
  ['entertainment', '娱乐'],
  ['shopping', '购物'],
  ['housing', '居住'],
  ['health', '医疗'],
  ['learning', '学习'],
  ['social', '人情'],
  ['other', '其他'],
] as const;

export const INCOME_CATEGORIES = [
  ['salary', '工资'],
  ['allowance', '零花钱'],
  ['gift', '礼物'],
  ['refund', '退款'],
  ['other-income', '其他收入'],
] as const;

export const LEDGER_CATEGORY_LABELS = Object.fromEntries(
  [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES],
) as Record<string, string>;

// “零花钱/钱包”属于角色自己的 MoneyTracker，不能再把它误接到用户个人账本。
const LEDGER_QUERY_RE = /记账|账本|开支|支出|消费|花了|花钱|收入|预算|日常开销|餐饮|吃饭钱|交通费|娱乐开支|购物|工资/;
const ROLE_MONEY_RE = /零花钱|钱包|(?:你|TA|ta|他|她)(?:自己|的)?(?:最近|这个月|上个月|今天|刚才|平时|总共|还)?(?:花了|花钱|开支|支出|消费|收入|预算)/;

export function ledgerQueryIsRelevant(query: string): boolean {
  const text = String(query || '');
  return !ROLE_MONEY_RE.test(text) && LEDGER_QUERY_RE.test(text);
}

export function taipeiTodayInput(nowMs = Date.now()): string {
  const now = new Date(nowMs + 8 * 3600 * 1000);
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}`;
}

export function taipeiMonthInput(nowMs = Date.now()): string {
  return taipeiTodayInput(nowMs).slice(0, 7);
}

export function taipeiMonthBounds(month: string): [string, string] {
  const [year, rawMonth] = String(month || '').split('-').map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(rawMonth) || rawMonth < 1 || rawMonth > 12) {
    throw new Error('invalid-ledger-month');
  }
  const offsetMs = 8 * 3600 * 1000;
  const start = new Date(Date.UTC(year, rawMonth - 1, 1) - offsetMs);
  const end = new Date(Date.UTC(year, rawMonth, 1) - offsetMs);
  return [start.toISOString(), end.toISOString()];
}
