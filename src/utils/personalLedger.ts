import { idbGet, idbSet } from './idbStore.ts';
import { LEDGER_CATEGORY_LABELS } from './ledgerPolicy.ts';
import { ASK_FACT_BLOCK_MARK } from './escortMarks.ts';

export type PersonalLedgerType = 'income' | 'expense';

export interface PersonalLedgerEntry {
  id: string;
  type: PersonalLedgerType;
  category: string;
  amount: number;
  note: string;
  date: string;       // 用户选择的台北自然日，YYYY-MM-DD
  createdAt: number;  // 本机真正保存时间
}

export interface PersonalLedgerMonthSummary {
  income: number;
  expense: number;
  net: number;
  expenseCategories: Array<{ category: string; label: string; amount: number }>;
  latest: PersonalLedgerEntry[];
}

export const PERSONAL_LEDGER_KEY = 'personal-ledger-v1';
const MAX_ENTRIES = 10_000;

function cleanEntry(value: unknown): PersonalLedgerEntry | null {
  const row = value as Partial<PersonalLedgerEntry> | null;
  if (!row || typeof row !== 'object') return null;
  const amount = Number(row.amount);
  const date = String(row.date || '');
  if (!String(row.id || '') || !Number.isFinite(amount) || amount <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return {
    id: String(row.id),
    type: row.type === 'income' ? 'income' : 'expense',
    category: String(row.category || (row.type === 'income' ? 'other-income' : 'other')),
    amount,
    note: String(row.note || '').slice(0, 200),
    date,
    createdAt: Number(row.createdAt) || Date.now(),
  };
}

export async function readPersonalLedger(): Promise<PersonalLedgerEntry[]> {
  try {
    const raw = await idbGet<unknown[]>(PERSONAL_LEDGER_KEY);
    if (!Array.isArray(raw)) return [];
    return raw.map(cleanEntry).filter((x): x is PersonalLedgerEntry => !!x)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export async function writePersonalLedger(entries: PersonalLedgerEntry[]): Promise<void> {
  const clean = entries.map(cleanEntry).filter((x): x is PersonalLedgerEntry => !!x)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
    .slice(0, MAX_ENTRIES);
  await idbSet(PERSONAL_LEDGER_KEY, clean);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('pgy:personal-ledger-changed'));
}

export function summarizePersonalLedger(entries: PersonalLedgerEntry[], month: string): PersonalLedgerMonthSummary {
  const rows = entries.filter((entry) => entry.date.startsWith(`${month}-`));
  const income = rows.filter((entry) => entry.type === 'income').reduce((sum, entry) => sum + entry.amount, 0);
  const expenses = rows.filter((entry) => entry.type === 'expense');
  const expense = expenses.reduce((sum, entry) => sum + entry.amount, 0);
  const grouped = new Map<string, number>();
  for (const entry of expenses) grouped.set(entry.category, (grouped.get(entry.category) || 0) + entry.amount);
  const expenseCategories = [...grouped.entries()]
    .map(([category, amount]) => ({ category, label: LEDGER_CATEGORY_LABELS[category] || '其他', amount }))
    .sort((a, b) => b.amount - a.amount);
  return { income, expense, net: income - expense, expenseCategories, latest: rows.slice(0, 5) };
}

export function personalLedgerContext(entries: PersonalLedgerEntry[], month: string): string {
  const summary = summarizePersonalLedger(entries, month);
  const [year, rawMonth] = month.split('-').map(Number);
  const categories = summary.expenseCategories.slice(0, 6).map((x) => `${x.label}¥${x.amount}`).join('、');
  const latest = summary.latest.map((entry) =>
    `${entry.date.slice(5).replace('-', '/')} ${entry.type === 'income' ? '收入' : '支出'}¥${entry.amount}·${LEDGER_CATEGORY_LABELS[entry.category] || '其他'}${entry.note ? `·${entry.note.slice(0, 40)}` : ''}`,
  );
  // 二七四〇批：标记行让 chat-compact 短承接轮护送本块（「这月花了多少」6字即触发本检索），见 escortMarks.ts。
  return `${ASK_FACT_BLOCK_MARK}（ta自己的个人记账本按需对账：这是${year}年${rawMonth}月的确定性账目，不是你的零花钱，也不是长期人格设定。本月收入¥${summary.income}、支出¥${summary.expense}、结余¥${summary.net}${categories ? `；支出分类：${categories}` : ''}${latest.length ? `；最近几笔：${latest.join('；')}` : '；本月还没有记录'}。只在聊到账目时自然使用，不要主动逐笔报隐私。）`;
}
