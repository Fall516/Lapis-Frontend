import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft, ChevronRight, Plus, ReceiptText, TrendingDown, TrendingUp, X,
} from 'lucide-react';
import { EditorialHeader } from '../components/EditorialHeader';
import { Expl } from '../components/Expl';
import { EmptyState } from '../components/EmptyState';
import { TwoTapDelete } from '../components/TwoTapDelete';
import { useAppStore } from '../stores/appStore';
import {
  EXPENSE_CATEGORIES, INCOME_CATEGORIES, LEDGER_CATEGORY_LABELS,
  taipeiMonthInput, taipeiTodayInput,
} from '../utils/ledgerPolicy';
import {
  readPersonalLedger, summarizePersonalLedger, writePersonalLedger, type PersonalLedgerEntry,
} from '../utils/personalLedger';
import { useSaveFlash } from '../utils/useSaveFlash';

function newId(): string {
  try { return crypto.randomUUID(); } catch { return `ledger-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; }
}

export function PersonalLedger() {
  const ledgerToMemory = useAppStore((s) => s.ledgerToMemory);
  const setLedgerToMemory = useAppStore((s) => s.setLedgerToMemory);
  const boardToMemory = useAppStore((s) => s.boardToMemory);
  const flash = useSaveFlash();
  const [entries, setEntries] = useState<PersonalLedgerEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [type, setType] = useState<'income' | 'expense'>('expense');
  const [category, setCategory] = useState('daily');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(taipeiTodayInput());
  const [month, setMonth] = useState(taipeiMonthInput());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    void readPersonalLedger().then((rows) => {
      if (alive) { setEntries(rows); setLoaded(true); }
    });
    return () => { alive = false; };
  }, []);

  const summary = useMemo(() => summarizePersonalLedger(entries, month), [entries, month]);
  const monthRows = useMemo(
    () => entries.filter((entry) => entry.date.startsWith(`${month}-`)),
    [entries, month],
  );
  const moveMonth = (delta: number) => {
    const [year, rawMonth] = month.split('-').map(Number);
    const d = new Date(Date.UTC(year, rawMonth - 1 + delta, 1));
    setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  };

  const save = async () => {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0 || !date) return;
    const row: PersonalLedgerEntry = {
      id: newId(), type, category, amount: value, note: note.trim().slice(0, 200), date, createdAt: Date.now(),
    };
    const next = [row, ...entries].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
    setSaving(true);
    setError('');
    try {
      await writePersonalLedger(next);
      setEntries(next);
      setAmount('');
      setNote('');
      setDate(taipeiTodayInput());
      setShowForm(false);
      flash.flash();
    } catch {
      setError('这笔还没保存成功，填写内容已保留，请再试一次。');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    const next = entries.filter((entry) => entry.id !== id);
    try {
      await writePersonalLedger(next);
      setEntries(next);
      setError('');
    } catch {
      setError('删除没有保存成功，原记录仍保留。');
    }
  };

  return (
    <div className="h-full overflow-y-auto p-5 space-y-5">
      <EditorialHeader
        kicker="Personal Ledger"
        title="记账本"
        icon={<ReceiptText size={22} className="text-lavender shrink-0" strokeWidth={1.8} />}
        subtitle="这是你的账本，与角色的零花钱分开"
        focusValue={<>¥{summary.net.toLocaleString()}</>}
        focusLabel="本月结余"
      />

      <section className="space-y-3 border-b border-brown-light/12 dark:border-brown-light/10 pb-4 frost-lite">
        <div className="flex items-center gap-2">
          <button onClick={() => moveMonth(-1)} className="p-1.5 rounded-lg text-brown-light/40 hover:text-accent" aria-label="上个月"><ChevronLeft size={14} /></button>
          <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)}
            className="flex-1 min-w-0 bg-transparent text-center font-display text-[13px] text-brown outline-none" />
          <button onClick={() => moveMonth(1)} disabled={month >= taipeiMonthInput()}
            className="p-1.5 rounded-lg text-brown-light/40 hover:text-accent disabled:opacity-20" aria-label="下个月"><ChevronRight size={14} /></button>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="py-2">
            <div className="text-[9px] text-brown-light/40 tracking-[0.15em] uppercase">Income</div>
            <div className="font-display text-[1.05rem] text-mint mt-1">¥{summary.income.toLocaleString()}</div>
          </div>
          <div className="py-2 border-x border-brown-light/10">
            <div className="text-[9px] text-brown-light/40 tracking-[0.15em] uppercase">Expense</div>
            <div className="font-display text-[1.05rem] text-rose-warm mt-1">¥{summary.expense.toLocaleString()}</div>
          </div>
          <div className="py-2">
            <div className="text-[9px] text-brown-light/40 tracking-[0.15em] uppercase">Net</div>
            <div className={`font-display text-[1.05rem] mt-1 ${summary.net >= 0 ? 'text-gold' : 'text-maple'}`}>¥{summary.net.toLocaleString()}</div>
          </div>
        </div>
        {summary.expenseCategories.length > 0 && (
          <div className="space-y-1.5">
            {summary.expenseCategories.slice(0, 6).map((item) => (
              <div key={item.category} className="flex items-center gap-2 text-[10.5px]">
                <span className="w-9 text-brown-light/55">{item.label}</span>
                <span className="flex-1 h-1.5 rounded-full bg-cream-dark/20 dark:bg-white/10 overflow-hidden">
                  <span className="block h-full rounded-full bg-lavender/75"
                    style={{ width: `${Math.max(4, summary.expense ? item.amount / summary.expense * 100 : 0)}%` }} />
                </span>
                <span className="w-16 text-right font-mono text-brown-light/50">¥{item.amount.toLocaleString()}</span>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-start gap-2 rounded-xl bg-cream-dark/10 dark:bg-white/[0.035] px-3 py-2">
          <ReceiptText size={13} className="text-lavender mt-0.5 shrink-0" />
          <div className="flex-1 text-[10px] leading-relaxed text-brown-light/50">
            让聊天中的 TA 知道记账
            {/* 七八〇批：说明收进可折叠，文案未改 */}
            <Expl text="只在你主动聊到账目时读取本月紧凑汇总；不把完整账本塞进提示词，也不会改动TA的零花钱。" />
            {!boardToMemory && <div className="text-maple/70">“板块内容进记忆”总开关目前已关，所以这里也暂不分享。</div>}
          </div>
          <button onClick={() => setLedgerToMemory(!ledgerToMemory)}
            className={`w-9 h-5 rounded-full transition-colors relative shrink-0 mt-0.5 ${ledgerToMemory ? 'bg-mint' : 'bg-brown-light/25'}`}
            aria-label="切换个人账本按需分享">
            <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${ledgerToMemory ? 'left-[18px]' : 'left-0.5'}`} />
          </button>
        </div>
      </section>

      <button onClick={() => setShowForm(!showForm)}
        className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border border-cream-dark/30 dark:border-accent/12 text-[13px] text-brown-light/70 hover:text-brown">
        {showForm ? <X size={16} /> : <Plus size={16} />}{showForm ? '取消' : '记一笔'}
      </button>

      {showForm && (
        <div className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/50 dark:bg-[#1c1a17]/45 backdrop-blur-sm p-4 space-y-3.5 animate-fade-in">
          <div className="flex gap-2">
            <button onClick={() => { setType('expense'); setCategory('daily'); }}
              className={`flex-1 py-2 rounded-xl text-[13px] border ${type === 'expense' ? 'border-rose-warm/40 bg-rose-warm/10 text-brown' : 'border-cream-dark/40 text-brown-light/60'}`}>支出</button>
            <button onClick={() => { setType('income'); setCategory('salary'); }}
              className={`flex-1 py-2 rounded-xl text-[13px] border ${type === 'income' ? 'border-mint/50 bg-mint/10 text-brown' : 'border-cream-dark/40 text-brown-light/60'}`}>收入</button>
          </div>
          <input type="text" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="金额" autoFocus
            className="w-full bg-transparent border-b border-brown-light/15 pb-2 font-display text-[1.5rem] text-brown placeholder-brown-light/25 focus:outline-none" />
          <div className="flex flex-wrap gap-1.5">
            {(type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map(([id, label]) => (
              <button key={id} onClick={() => setCategory(id)}
                className={`px-2.5 py-1 rounded-full text-[10.5px] border ${category === id ? 'border-lavender/50 bg-lavender/10 text-brown' : 'border-cream-dark/30 text-brown-light/55'}`}>
                {label}
              </button>
            ))}
          </div>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
            className="w-full bg-transparent border-b border-brown-light/15 pb-2 text-[12px] font-mono text-brown focus:outline-none" />
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="备注（选填）"
            className="w-full bg-transparent font-serif text-[13.5px] text-brown placeholder-brown-light/30 focus:outline-none" />
          <button onClick={save} disabled={saving || !amount}
            className={`w-full py-2.5 bg-brown text-cream rounded-xl text-[13px] disabled:opacity-40 ${flash.saved ? flash.savedClass : ''}`}>
            {flash.saved ? '已记下 ✓' : saving ? '保存中…' : '记下这一笔'}
          </button>
        </div>
      )}

      {error && <div className="text-[11px] text-maple/80 text-center">{error}</div>}

      <section className="border-t border-brown-light/12 dark:border-brown-light/10 pt-4 frost-lite">
        <div className="text-[10px] text-brown-light/40 tracking-[0.22em] uppercase font-display mb-1">Entries</div>
        {!loaded ? (
          <div className="py-10 text-center text-[11px] text-brown-light/35">正在读取本机账本…</div>
        ) : monthRows.length === 0 ? (
            <EmptyState en="No Records" zh="这个月还没有记录" />
        ) : (
          <div className="divide-y divide-brown-light/10 dark:divide-brown-light/[0.08]">
            {monthRows.map((entry) => (
              <div key={entry.id} className="flex items-center gap-3 py-3">
                {entry.type === 'income'
                  ? <TrendingUp size={15} className="text-mint shrink-0" />
                  : <TrendingDown size={15} className="text-rose-warm shrink-0" />}
                <div className="flex-1 min-w-0">
                  <div className="font-serif text-[13px] text-brown/90 truncate">{entry.note || LEDGER_CATEGORY_LABELS[entry.category] || '其他'}</div>
                  <div className="text-[9px] text-brown-light/35 mt-0.5">{entry.date.slice(5).replace('-', '/')} · {LEDGER_CATEGORY_LABELS[entry.category] || '其他'}</div>
                </div>
                <span className={`font-display text-[1.05rem] ${entry.type === 'income' ? 'text-mint' : 'text-rose-warm'}`}>
                  {entry.type === 'income' ? '+' : '−'}¥{entry.amount}
                </span>
                {/* 一一四〇批：手搓分节眉/空态收编进公共组件 */}
                <TwoTapDelete onConfirm={() => remove(entry.id)} title="删除记录" size={12} />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
