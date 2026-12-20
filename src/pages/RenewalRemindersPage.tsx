import { useCallback, useEffect, useMemo, useState } from 'react';
import { BellRing, CalendarDays, Check, CircleCheck, Pencil, Plus, RotateCcw, X } from 'lucide-react';
import { EditorialHeader } from '../components/EditorialHeader';
import { EmptyState } from '../components/EmptyState';
import { TwoTapDelete } from '../components/TwoTapDelete';
import { Expl } from '../components/Expl';
import { useAppStore } from '../stores/appStore';
import {
  renewalDateLabel,
  renewalDayLabel,
  renewalDaysLeft,
  renewalRepeatLabel,
  taipeiToday,
  type RenewalMode,
  type RenewalRepeat,
  type RenewalReminderItem,
} from '../utils/renewalReminder';

function dateAfter(days: number): string {
  const base = Date.parse(`${taipeiToday()}T00:00:00Z`);
  return new Date(base + days * 86400000).toISOString().slice(0, 10);
}

export function RenewalRemindersPage() {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const role = useAppStore((s) => s.roles.find((item) => item.id === s.currentAiId));
  const barkKey = useAppStore((s) => s.barkKey);
  const [items, setItems] = useState<RenewalReminderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState('');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [mode, setMode] = useState<RenewalMode>('days');
  const [days, setDays] = useState('30');
  const [targetDate, setTargetDate] = useState(dateAfter(30));
  const [repeat, setRepeat] = useState<RenewalRepeat>('none');
  const [notifyDayBefore, setNotifyDayBefore] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/renewals/state?aiId=${encodeURIComponent(currentAiId)}`, { cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      setItems(Array.isArray(payload?.items) ? payload.items : []);
      setError('');
    } catch { setError('续期提醒暂时没有读到，请稍后再试。'); }
    finally { setLoading(false); }
  }, [currentAiId]);

  useEffect(() => { setLoading(true); void load(); }, [load]);

  const active = useMemo(() => items.filter((item) => item.status === 'active'), [items]);
  const completed = useMemo(() => items.filter((item) => item.status === 'completed'), [items]);

  const resetForm = () => {
    setEditingId(''); setTitle(''); setNote(''); setMode('days'); setDays('30'); setTargetDate(dateAfter(30));
    setRepeat('none'); setNotifyDayBefore(true); setError('');
  };
  const closeForm = () => { setShowForm(false); resetForm(); };
  const startEdit = (item: RenewalReminderItem) => {
    setEditingId(item.id);
    setTitle(item.title);
    setNote(item.note || '');
    setMode(item.mode);
    setDays(String(Math.max(0, renewalDaysLeft(item.targetDate))));
    setTargetDate(item.targetDate);
    setRepeat(item.repeat === 'weekly' || item.repeat === 'monthly' ? item.repeat : 'none');
    setNotifyDayBefore(item.notifyDayBefore !== false);
    setShowForm(true);
    setError('');
  };

  const post = async (body: any) => {
    const response = await fetch('/api/renewals/op', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload?.ok === false) throw new Error(payload?.error || '操作没有保存成功');
    return payload;
  };

  const save = async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) { setError('先写这是什么续期事项。'); return; }
    const remaining = Math.floor(Number(days));
    if (mode === 'days' && (!Number.isFinite(remaining) || remaining < 0 || remaining > 3650)) {
      setError('剩余天数请填写 0～3650 的整数。'); return;
    }
    if (mode === 'date' && (!targetDate || targetDate < taipeiToday())) {
      setError('请选择今天或之后的到期日期。'); return;
    }
    setSaving(true); setError('');
    try {
      await post({
        op: 'upsert',
        item: {
          id: editingId || undefined,
          title: cleanTitle,
          note: note.trim(),
          mode,
          days: mode === 'days' ? remaining : undefined,
          targetDate: mode === 'date' ? targetDate : undefined,
          aiId: currentAiId,
          roleName: role?.name || 'TA',
          barkKey,
          iconUrl: role?.avatarUrl || '',
          repeat,
          notifyDayBefore,
        },
      });
      await load();
      window.dispatchEvent(new CustomEvent('pgy:renewals-changed', { detail: { aiId: currentAiId } }));
      closeForm();
    } catch (reason: any) { setError(String(reason?.message || reason || '保存失败').slice(0, 120)); }
    finally { setSaving(false); }
  };

  const changeStatus = async (item: RenewalReminderItem, status: 'active' | 'completed') => {
    try {
      await post({ op: 'status', id: item.id, status });
      await load();
      window.dispatchEvent(new CustomEvent('pgy:renewals-changed', { detail: { aiId: currentAiId } }));
    } catch (reason: any) { setError(String(reason?.message || '操作失败').slice(0, 120)); }
  };
  const remove = async (item: RenewalReminderItem) => {
    try {
      await post({ op: 'delete', id: item.id });
      await load();
      window.dispatchEvent(new CustomEvent('pgy:renewals-changed', { detail: { aiId: currentAiId } }));
    } catch (reason: any) { setError(String(reason?.message || '删除失败').slice(0, 120)); }
  };

  const renderItem = (item: RenewalReminderItem) => {
    const left = renewalDaysLeft(item.targetDate);
    const urgent = item.status === 'active' && left <= 1;
    const pre1dKey = `${item.targetDate}:pre1d`;
    const dueKey = `${item.targetDate}:due`;
    const barkStages = item.barkStages || [];
    const barkStatus = !item.barkSet
      ? '尚未配置 Bark；角色仍会知道这件事'
      : barkStages.includes(dueKey)
        ? 'Bark 已提醒（当天）'
        : barkStages.includes(pre1dKey)
          ? left === 0 ? 'Bark 已提醒（提前一天）；当天还会提醒' : 'Bark 已提醒（提前一天）'
          : item.barkNotifiedFor === item.targetDate
            ? 'Bark 已提醒'
            : item.notifyDayBefore === false
              ? '已关闭提前一天 Bark；到期当天会提醒'
              : left === 1
                ? '到期前一天上午9点和到期当天各发一次 Bark'
                : '到期当天会发送 Bark';
    const repeatLabel = renewalRepeatLabel(item.repeat);
    return (
      <article key={item.id} className={`rounded-2xl border px-3.5 py-3 backdrop-blur-sm ${item.status === 'completed' ? 'border-brown-light/10 opacity-55 bg-white/30 dark:bg-white/[0.02]' : urgent ? 'border-rose-warm/30 bg-rose-warm/[0.04]' : 'border-cream-dark/30 dark:border-accent/12 bg-white/40 dark:bg-white/[0.025]'}`}>
        <div className="flex items-start gap-2.5">
          <div className={`mt-0.5 w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${urgent ? 'bg-rose-warm/12 text-rose-warm' : 'bg-accent/8 text-accent'}`}>
            <CalendarDays size={15} strokeWidth={1.7} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-serif text-[13px] text-brown dark:text-[#f2ead9] truncate">{item.title}</h3>
                <p className={`mt-0.5 text-[11px] font-medium ${urgent ? 'text-rose-warm' : 'text-accent/80'}`}>{item.status === 'completed' ? '已处理' : renewalDayLabel(item.targetDate)}</p>
              </div>
              <div className="flex items-center gap-0.5 shrink-0">
                {item.status === 'active' ? (
                  <button onClick={() => void changeStatus(item, 'completed')} className="p-1.5 text-brown-light/35 hover:text-mint" title="标为已处理"><Check size={14} /></button>
                ) : (
                  <button onClick={() => void changeStatus(item, 'active')} className="p-1.5 text-brown-light/35 hover:text-accent" title="恢复提醒"><RotateCcw size={13} /></button>
                )}
                <button onClick={() => startEdit(item)} className="p-1.5 text-brown-light/35 hover:text-accent" title="编辑"><Pencil size={13} /></button>
                {/* 一一四〇批：手搓分节眉/空态收编进公共组件 */}
                <TwoTapDelete onConfirm={() => void remove(item)} />
              </div>
            </div>
            <p className="mt-1.5 text-[9.5px] text-brown-light/45">{renewalDateLabel(item.targetDate)} · {item.mode === 'days' ? '按剩余天数设置' : '按固定日期设置'}{repeatLabel ? ` · ${repeatLabel}` : ''}</p>
            {item.note && <p className="mt-1.5 text-[10.5px] leading-relaxed text-brown-light/55 whitespace-pre-wrap break-words">{item.note}</p>}
            {item.status === 'active' && left <= 1 && (
              <p className="mt-1.5 text-[9px] text-brown-light/40">{barkStatus}</p>
            )}
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="h-full overflow-y-auto p-5 space-y-5">
      <EditorialHeader
        kicker="Renewal Reminder"
        title="续期提醒"
        icon={<BellRing size={22} className="text-accent shrink-0" strokeWidth={1.7} />}
        subtitle={`VPN、服务器、会员和其它到期事项 · 由${role?.name || 'TA'}提醒`}
        focusValue={<>{active.length}</>}
        focusLabel="件待处理"
      />

      <Expl summary="提醒是怎么发的" text={<>到期前一天上午9点（台北时间）和到期当天各发一次 Bark（可关掉提前一天），并把同一件事交给{role?.name || 'TA'}；每周/每月循环的事项到期后会自动排到下一次，31号这类日子遇到小月按月底。聊天走 GPT、Claude 或 API 时都能自然提醒。这里不会改纪念日，也不会调用模型做定时检查。</>} />

      <button onClick={() => { if (showForm) closeForm(); else { resetForm(); setShowForm(true); } }}
        className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border border-cream-dark/30 dark:border-accent/12 text-[13px] text-brown-light/70 hover:text-brown active:scale-[0.99]">
        {showForm ? <X size={16} /> : <Plus size={16} />}{showForm ? '收起' : '添加续期事项'}
      </button>

      {showForm && (
        <section className="rounded-2xl border border-accent/20 bg-white/55 dark:bg-[#1c1a17]/55 backdrop-blur-sm p-4 space-y-3 animate-fade-in">
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="名称，例如：美国VPN、云服务器免费期"
            className="w-full rounded-xl border border-cream-dark/35 dark:border-accent/15 bg-white/60 dark:bg-white/5 px-3 py-2.5 text-[12px] text-brown outline-none focus:border-accent/40" />
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={240} rows={2} placeholder="备注（可选），例如续费入口或要处理的事情"
            className="w-full resize-none rounded-xl border border-cream-dark/35 dark:border-accent/15 bg-white/60 dark:bg-white/5 px-3 py-2.5 text-[11px] text-brown outline-none focus:border-accent/40" />
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setMode('days')} className={`rounded-xl border py-2 text-[11px] transition-colors ${mode === 'days' ? 'border-accent/45 bg-accent/10 text-accent' : 'border-cream-dark/30 text-brown-light/45'}`}>还剩多少天</button>
            <button onClick={() => setMode('date')} className={`rounded-xl border py-2 text-[11px] transition-colors ${mode === 'date' ? 'border-accent/45 bg-accent/10 text-accent' : 'border-cream-dark/30 text-brown-light/45'}`}>固定到期日期</button>
          </div>
          {mode === 'days' ? (
            <label className="flex items-center gap-2 rounded-xl border border-cream-dark/30 dark:border-accent/12 px-3 py-2">
              <span className="text-[10px] text-brown-light/50">从今天起还剩</span>
              <input type="text" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)}
                className="min-w-0 flex-1 bg-transparent text-center text-[13px] text-brown outline-none" />
              <span className="text-[10px] text-brown-light/50">天</span>
            </label>
          ) : (
            <label className="flex items-center gap-2 rounded-xl border border-cream-dark/30 dark:border-accent/12 px-3 py-2">
              <span className="text-[10px] text-brown-light/50">到期日</span>
              <input type="date" min={taipeiToday()} value={targetDate} onChange={(e) => setTargetDate(e.target.value)}
                className="min-w-0 flex-1 bg-transparent text-right text-[12px] text-brown outline-none" />
            </label>
          )}
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="循环频率">
            {([
              ['none', '不循环'],
              ['weekly', '每周'],
              ['monthly', '每月'],
            ] as const).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={repeat === value} onClick={() => setRepeat(value)}
                className={`rounded-xl border py-2 text-[11px] transition-colors ${repeat === value ? 'border-accent/45 bg-accent/10 text-accent' : 'border-cream-dark/30 text-brown-light/45'}`}>
                {label}
              </button>
            ))}
          </div>
          <label className="flex items-center justify-between rounded-xl border border-cream-dark/30 dark:border-accent/12 px-3 py-2">
            <span className="text-[10px] text-brown-light/50">提前一天也提醒</span>
            <input type="checkbox" checked={notifyDayBefore} onChange={(event) => setNotifyDayBefore(event.target.checked)}
              className="accent-accent" />
          </label>
          {error && <p className="text-[10px] text-rose-warm">{error}</p>}
          <button onClick={() => void save()} disabled={saving}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-accent/12 border border-accent/25 py-2.5 text-[12px] text-accent disabled:opacity-45">
            <CircleCheck size={15} />{saving ? '正在保存…' : editingId ? '保存修改' : '保存续期提醒'}
          </button>
        </section>
      )}

      {error && !showForm && <p className="text-center text-[10px] text-rose-warm">{error}</p>}
      {loading ? (
        <p className="py-10 text-center text-[11px] text-brown-light/35">正在读取续期事项…</p>
      ) : active.length === 0 && completed.length === 0 ? (
        <EmptyState en="Nothing Due" zh={<>还没有续期事项<br />VPN、服务器、试用会员都可以放在这里</>} icon={<BellRing size={20} strokeWidth={1.4} />} />
      ) : (
        <div className="space-y-3">
          {active.map(renderItem)}
          {completed.length > 0 && (
            <div className="pt-3">
              <div className="flex items-center gap-2 mb-2 text-[9px] tracking-[0.18em] uppercase text-brown-light/35"><CircleCheck size={11} /> 已处理</div>
              <div className="space-y-2">{completed.map(renderItem)}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
