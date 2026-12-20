import { useState, useEffect, useRef } from 'react';
import { bjShift } from '../utils/bjTime.ts';
import { PiggyBank, Plus, X, TrendingUp, TrendingDown, RefreshCw, Pencil, Check, Loader2 } from 'lucide-react';
import { supabase } from '../utils/supabase';
import { EditorialHeader } from '../components/EditorialHeader';
import { EmptyState } from '../components/EmptyState';
import { SectionLabel } from '../components/SectionLabel';
import { TwoTapDelete } from '../components/TwoTapDelete';
import { RoleViewPicker, useRoleView } from '../components/RoleViewPicker';
import { GenerateOnceButton } from '../components/GenerateOnceButton';
import { getCache, setCache } from '../utils/dataCache';
import { useAppStore } from '../stores/appStore';
import { useSaveFlash } from '../utils/useSaveFlash';
import { boardMemory } from '../utils/memoryService';

interface WalletState {
  balance: number;
  total_received: number;
  total_spent: number;
}

interface Transaction {
  id: number;
  ai_id?: string;
  type: string;
  subtype: string;
  amount: number;
  reason: string | null;
  balance_after: number;
  created_at: string;
}

interface WishItem {
  id: number;
  name: string;
  target_price: number;
  saved: number;
  priority: number;
  status: string;
}

interface MoneyTrackerCache {
  wallet: WalletState;
  transactions: Transaction[];
  wishlist: WishItem[];
}

export function MoneyTracker() {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const { aiFilter, viewAiId } = useRoleView('money');
  const writeAiId = aiFilter || currentAiId;
  const txFlash = useSaveFlash();
  const wishFlash = useSaveFlash();
  const editWishFlash = useSaveFlash();
  const cacheKey = `money-tracker-${viewAiId}`;
  const cached = getCache<MoneyTrackerCache>(cacheKey);
  const [wallet, setWallet] = useState<WalletState>(cached?.wallet ?? { balance: 0, total_received: 0, total_spent: 0 });
  const [transactions, setTransactions] = useState<Transaction[]>(cached?.transactions ?? []);
  const [wishlist, setWishlist] = useState<WishItem[]>(cached?.wishlist ?? []);
  const [showForm, setShowForm] = useState(false);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [txType, setTxType] = useState<'income' | 'spend'>('income');
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [editWish, setEditWish] = useState<number | null>(null);
  const [editWishName, setEditWishName] = useState('');
  const [editWishPrice, setEditWishPrice] = useState('');
  const [newWishName, setNewWishName] = useState('');
  const [wishSaving, setWishSaving] = useState(false); // 九九三批：异步写库加载态
  const [newWishPrice, setNewWishPrice] = useState('');
  const [showAddWish, setShowAddWish] = useState(false);
  const [saveErr, setSaveErr] = useState('');
  // 九三三批·迟到响应闸：快速来回切角色时，上一位的慢响应只写缓存不再上屏（同八九六批doi口径，全页推开）
  const keyRef = useRef(cacheKey);
  keyRef.current = cacheKey;
  const load = async () => {
    const key = cacheKey;
    // 钱包是按角色单行，"全部"视图也只能显示某一个角色的钱包(用当前角色,避免 maybeSingle 多行报错)；
    // 交易/心愿单可聚合"全部"。
    let tq = supabase.from('wallet_transactions').select('*');
    if (aiFilter) tq = tq.eq('ai_id', aiFilter);
    let wlq = supabase.from('companion_wishlist').select('*');
    if (aiFilter) wlq = wlq.eq('ai_id', aiFilter);
    const [w, t, wl] = await Promise.all([
      supabase.from('companion_wallet').select('*').eq('ai_id', writeAiId).maybeSingle(),
      tq.order('created_at', { ascending: false }).limit(20),
      wlq.eq('status', 'saving').order('priority'),
    ]);
    // 该角色还没钱包行就建一个默认的（companion_wallet 按 ai_id 隔离，update 才有目标行）
    if (!w.data) {
      await supabase.from('companion_wallet').insert({ ai_id: writeAiId, balance: 0, total_received: 0, total_spent: 0 });
    }
    // 缓存兜底改用"该 key 自己的旧缓存"而不是组件当前 state——迟到响应时 state 已是别的角色，不能拿来垫
    const prevCache = getCache<MoneyTrackerCache>(key);
    setCache(key, {
      wallet: w.data ?? prevCache?.wallet ?? { balance: 0, total_received: 0, total_spent: 0 },
      transactions: t.data ?? prevCache?.transactions ?? [],
      wishlist: wl.data ?? prevCache?.wishlist ?? [],
    });
    if (keyRef.current !== key) return;
    if (w.data) setWallet(w.data);
    if (t.data) setTransactions(t.data);
    if (wl.data) setWishlist(wl.data);
  };

  // 缓存优先 + 按角色分键：有该角色缓存就只显示，没有才拉一次；切角色自动读对应缓存
  useEffect(() => {
    const c = getCache<MoneyTrackerCache>(cacheKey);
    if (c) {
      setWallet(c.wallet);
      setTransactions(c.transactions);
      setWishlist(c.wishlist);
    } else {
      // 九三三批·换角色串台修：先清成新角色的空账本，不再挂着上一位的钱包/流水等网络
      setWallet({ balance: 0, total_received: 0, total_spent: 0 });
      setTransactions([]);
      setWishlist([]);
      load();
    }
  }, [cacheKey]);

  const addTransaction = async () => {
    const amt = parseFloat(amount);
    if (!amt || amt <= 0) return;
    setSaving(true);
    setSaveErr('');
    const newBalance = txType === 'income' ? wallet.balance + amt : wallet.balance - amt;
    const { data: ins, error } = await supabase.from('wallet_transactions').insert({
      type: txType,
      subtype: 'manual',
      amount: amt,
      reason: reason || null,
      balance_after: newBalance,
      ai_id: writeAiId,
    }).select('id');
    // 二九六批·这笔没记上就【别更新余额】(防脱账)不假成功；八九五批·失败亮出来；九三三批·补一行原因
    if (error) { setSaving(false); setSaveErr(`没记上：${error.message || '网络或云端出错'}。这笔没动余额，稍后再点一次`); txFlash.flashFail(); return; }
    // 板块内容进记忆(一七七批补漏·与心愿单同款)：记账这件事以前零记忆，聊天里问起TA不知道
    boardMemory(writeAiId, 'wallet_transactions', (ins as any)?.[0]?.id, { text: `${txType === 'income' ? '收入' : '花了'} ¥${amt}${reason ? `（${reason}）` : ''}` });
    // 三〇二批·防余额脱账:交易行已记(带 balance_after=newBalance),但余额行更新可能失败。
    // 捕获错误:失败时重试一次(治瞬时抖动),仍失败则告警——交易已记录、下次load以余额行为准,彻底原子化需RPC(后续)。
    const updateWallet = () => txType === 'income'
      ? supabase.from('companion_wallet').update({ balance: newBalance, total_received: wallet.total_received + amt }).eq('ai_id', writeAiId)
      : supabase.from('companion_wallet').update({ balance: newBalance, total_spent: wallet.total_spent + amt }).eq('ai_id', writeAiId);
    let { error: wErr } = await updateWallet();
    if (wErr) { ({ error: wErr } = await updateWallet()); } // 重试一次
    if (wErr) console.warn('[wallet] 余额行更新失败(交易已记录,刷新会以余额行为准):', wErr.message);
    setAmount('');
    setReason('');
    setShowForm(false);
    setSaving(false);
    txFlash.flash();
    load();
  };

  const target = 50000;
  const progress = Math.min((wallet.balance / target) * 100, 100);

  const formatTime = (iso: string) => {
    const d = bjShift(Date.parse(iso));
    return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
  };

  return (
    <div className="h-full overflow-y-auto p-5 space-y-5">
      <EditorialHeader
        kicker="Allowance"
        title="零花钱"
        icon={<PiggyBank size={22} className="text-gold shrink-0" strokeWidth={1.8} />}
        subtitle="这是 TA 自己的零钱、花用和心愿"
        focusValue={<>¥{Number(wallet.balance).toLocaleString()}</>}
        focusLabel="balance"
        controls={<>
          <RoleViewPicker pageKey="money" />
          <div className="flex items-center gap-2">
            <GenerateOnceButton moduleKey="wish" aiId={(viewAiId && viewAiId !== '__all__') ? viewAiId : currentAiId} onDone={load} title="让 TA 许一个想买的小心愿" />
            <button onClick={async () => { setRefreshing(true); await load(); setRefreshing(false); window.dispatchEvent(new Event('viz-refresh')); }} className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all"><RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /></button>
          </div>
        </>}
      />

      {/* 原来这里有张 ModuleSummary「零花钱概览」摘要卡，和下面的「攒钱目标(余额/收入/支出)」重复、摘要又常空 →
          按用户要求删掉，让下面这块当唯一概览。 */}

      {/* ══ 攒钱目标 · 去盒子：进度条 + 收入/支出两栏（细线分隔）══ */}
      <section className="space-y-3 frost-lite">
        {/* 一一四〇批：手搓分节眉/空态收编进公共组件 */}
        <SectionLabel right={<span className="text-[10px] text-brown-light/40 font-serif">目标 ¥{target.toLocaleString()}</span>}>Savings Goal</SectionLabel>
        <div className="h-2 bg-cream-dark/20 dark:bg-accent/12 rounded-full overflow-hidden">
          <div className="h-full bg-peach rounded-full transition-all" style={{ width: `${progress}%` }} />
        </div>
        <div className="flex items-stretch text-center pt-0.5">
          <div className="flex-1 flex flex-col items-center gap-0.5">
            <span className="text-[9px] text-brown-light/40 tracking-[0.18em] uppercase font-display">Received</span>
            <span className="font-display text-[1.35rem] text-mint leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>¥{Number(wallet.total_received).toLocaleString()}</span>
            <span className="text-[10px] text-brown-light/40 font-serif">总收入</span>
          </div>
          <div className="w-px bg-brown-light/12 dark:bg-brown-light/10" />
          <div className="flex-1 flex flex-col items-center gap-0.5">
            <span className="text-[9px] text-brown-light/40 tracking-[0.18em] uppercase font-display">Spent</span>
            <span className="font-display text-[1.35rem] text-rose-warm leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>¥{Number(wallet.total_spent).toLocaleString()}</span>
            <span className="text-[10px] text-brown-light/40 font-serif">总支出</span>
          </div>
        </div>
      </section>

      {/* ══ 心愿单 · 栏目眉 + hairline ══ */}
      <section className="space-y-3 border-t border-brown-light/12 dark:border-brown-light/10 pt-4 frost-lite">
        <SectionLabel right={
          <button
            onClick={() => setShowAddWish(!showAddWish)}
            className="p-1 rounded-lg text-brown-light/35 hover:text-peach transition-colors shrink-0"
            title="加一个心愿"
          >
            {showAddWish ? <X size={14} /> : <Plus size={14} />}
          </button>
        }>Wishlist</SectionLabel>

        {showAddWish && (
          <div className="flex gap-2 animate-fade-in">
            <input
              value={newWishName}
              onChange={(e) => setNewWishName(e.target.value)}
              placeholder="想要的东西…"
              className="flex-1 min-w-0 bg-cream/40 dark:bg-[#1c1a17]/50 rounded-lg px-2.5 py-1.5 text-[12.5px] text-brown placeholder-brown-light/30 focus:outline-none"
            />
            <input
              type="text"
              inputMode="decimal"
              value={newWishPrice}
              onChange={(e) => setNewWishPrice(e.target.value)}
              placeholder="¥"
              className="w-16 bg-cream/40 dark:bg-[#1c1a17]/50 rounded-lg px-2 py-1.5 text-[12.5px] text-brown placeholder-brown-light/30 focus:outline-none"
            />
            <button
              onClick={async () => {
                if (!newWishName.trim() || !newWishPrice || wishSaving) return;
                setWishSaving(true); // 九九三批：写库期间转圈+防双击
                try {
                  const { data: ins, error } = await supabase.from('companion_wishlist').insert({
                    name: newWishName.trim(),
                    target_price: parseFloat(newWishPrice),
                    saved: 0,
                    priority: wishlist.length + 1,
                    status: 'saving',
                    ai_id: writeAiId,
                  }).select('id');
                  if (error) { wishFlash.flashFail(); return; } // 二九六批·失败保留你填的心愿不假成功；八九五批·失败亮出来
                  // 板块内容进记忆(开关 boardToMemory)：加的心愿顺手记一条简短记忆，零 token、按 id 幂等
                  boardMemory(writeAiId, 'companion_wishlist', (ins as any)?.[0]?.id, { name: `${newWishName.trim()}（目标 ¥${newWishPrice}）` });
                  setNewWishName('');
                  setNewWishPrice('');
                  setShowAddWish(false);
                  wishFlash.flash();
                  load();
                } finally { setWishSaving(false); }
              }}
              disabled={wishSaving}
              className={`shrink-0 px-3 py-1.5 bg-brown text-cream rounded-lg text-[12px] active:scale-[0.98] transition disabled:opacity-40 ${wishFlash.saved ? wishFlash.savedClass : wishFlash.failed ? wishFlash.failClass : ''}`}
            >
              {wishSaving ? <Loader2 size={12} className="animate-spin" /> : wishFlash.failed ? '没存上' : wishFlash.saved ? '✓' : '添加'}
            </button>
          </div>
        )}

        {wishlist.length === 0 && !showAddWish && (
          <EmptyState compact en="No Wishes" zh="还没有心愿，攒个念想吧" />
        )}

        <div className="divide-y divide-brown-light/10 dark:divide-brown-light/[0.08]">
          {wishlist.map((w) => (
            <div key={w.id} className="py-2.5 first:pt-0">
              {editWish === w.id ? (
                <div className="flex gap-2 items-center animate-fade-in">
                  <input
                    value={editWishName}
                    onChange={(e) => setEditWishName(e.target.value)}
                    className="flex-1 min-w-0 bg-cream/40 dark:bg-[#1c1a17]/50 rounded-lg px-2.5 py-1.5 text-[12.5px] text-brown focus:outline-none"
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    value={editWishPrice}
                    onChange={(e) => setEditWishPrice(e.target.value)}
                    className="w-16 bg-cream/40 dark:bg-[#1c1a17]/50 rounded-lg px-2 py-1.5 text-[12.5px] text-brown focus:outline-none"
                  />
                  <button
                    onClick={async () => {
                      const { error } = await supabase.from('companion_wishlist').update({
                        name: editWishName.trim(),
                        target_price: parseFloat(editWishPrice),
                      }).eq('id', w.id);
                      if (error) { editWishFlash.flashFail(); return; } // 三〇二批·心愿改了没存上就别关不假成功；八九五批·失败亮出来
                      setEditWish(null);
                      editWishFlash.flash();
                      load();
                    }}
                    className={editWishFlash.saved ? editWishFlash.savedClass : editWishFlash.failed ? `p-1 ${editWishFlash.failClass}` : 'text-mint p-1'}
                  >
                    <Check size={15} />
                  </button>
                  <button onClick={() => setEditWish(null)} className="text-brown-light/30 p-1">
                    <X size={15} />
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-3 group">
                  <div className="flex-1 min-w-0">
                    <div className="font-serif text-[13.5px] text-brown/90 truncate">{w.name}</div>
                    <div className="h-1.5 bg-cream-dark/20 dark:bg-accent/12 rounded-full mt-1.5 overflow-hidden">
                      <div className="h-full bg-peach rounded-full" style={{ width: `${(Number(w.saved) / Number(w.target_price)) * 100}%` }} />
                    </div>
                  </div>
                  <span className="text-[11px] text-brown-light/45 font-mono shrink-0" style={{ fontVariantNumeric: 'tabular-nums' }}>¥{Number(w.saved)}/{Number(w.target_price)}</span>
                  <button
                    onClick={() => { setEditWish(w.id); setEditWishName(w.name); setEditWishPrice(String(w.target_price)); }}
                    className="text-brown-light/20 hover:text-lavender transition-colors shrink-0 p-0.5"
                    title="编辑"
                  >
                    <Pencil size={12} />
                  </button>
                  <TwoTapDelete
                    onConfirm={async () => {
                      await supabase.from('companion_wishlist').update({ status: 'cancelled' }).eq('id', w.id);
                      load();
                    }}
                    title="删除心愿"
                    size={12}
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* ══ 记一笔 · 去盒子按钮 + 表单 ══ */}
      <button
        onClick={() => setShowForm(!showForm)}
        className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border border-cream-dark/30 dark:border-accent/12 text-[13px] text-brown-light/70 hover:text-brown hover:border-brown-light/30 transition-colors"
      >
        {showForm ? <X size={16} /> : <Plus size={16} />}
        {showForm ? '取消' : '记一笔'}
      </button>

      {showForm && (
        <div className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/50 dark:bg-[#1c1a17]/45 backdrop-blur-sm p-4 space-y-3.5 animate-fade-in">
          <div className="flex gap-2">
            <button
              onClick={() => setTxType('income')}
              className={`flex-1 py-2 rounded-xl text-[13px] border transition-all ${txType === 'income' ? 'border-transparent text-brown font-medium' : 'border-cream-dark/40 dark:border-accent/15 text-brown-light/60 hover:text-brown'}`}
              style={txType === 'income' ? { backgroundColor: 'rgba(122,193,163,0.18)', boxShadow: 'inset 0 0 0 1px rgba(122,193,163,0.5)' } : {}}
            >
              收入
            </button>
            <button
              onClick={() => setTxType('spend')}
              className={`flex-1 py-2 rounded-xl text-[13px] border transition-all ${txType === 'spend' ? 'border-transparent text-brown font-medium' : 'border-cream-dark/40 dark:border-accent/15 text-brown-light/60 hover:text-brown'}`}
              style={txType === 'spend' ? { backgroundColor: 'rgba(214,150,150,0.18)', boxShadow: 'inset 0 0 0 1px rgba(214,150,150,0.5)' } : {}}
            >
              支出
            </button>
          </div>
          <input
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="金额"
            className="w-full bg-transparent border-b border-brown-light/15 dark:border-brown-light/12 pb-2 font-display text-[1.5rem] text-brown placeholder-brown-light/25 focus:outline-none focus:border-accent/40 transition-colors"
            style={{ fontVariantNumeric: 'tabular-nums' }}
            autoFocus
          />
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="备注（选填）"
            className="w-full bg-transparent font-serif text-[13.5px] text-brown placeholder-brown-light/30 focus:outline-none"
          />
          {saveErr && <div className="text-[11px] text-rose-warm/85 font-serif">{saveErr}</div>}
          <button
            onClick={addTransaction}
            disabled={saving || !amount}
            className={`w-full py-2.5 bg-brown text-cream rounded-xl text-[13px] font-medium tracking-[0.08em] disabled:opacity-40 active:scale-[0.99] transition ${txFlash.saved ? txFlash.savedClass : txFlash.failed ? txFlash.failClass : ''}`}
          >
            {txFlash.failed ? '没记上，再点一次' : txFlash.saved ? '已记下 ✓' : saving ? '记录中…' : '记下这一笔'}
          </button>
        </div>
      )}

      {/* ══ 最近记录 · 档案式列表 ══ */}
      <section className="border-t border-brown-light/12 dark:border-brown-light/10 pt-4 frost-lite">
        <div className="text-[10px] text-brown-light/40 tracking-[0.22em] uppercase font-display mb-1">Ledger</div>
        {transactions.length === 0 ? (
          <EmptyState compact en="No Records" zh="还没有记录" />
        ) : (
          <div className="divide-y divide-brown-light/10 dark:divide-brown-light/[0.08]">
            {transactions.map((tx) => (
              <div key={tx.id} className="flex items-center gap-3 py-3">
                {tx.type === 'income' ? (
                  <TrendingUp size={15} className="text-mint shrink-0" strokeWidth={1.8} />
                ) : (
                  <TrendingDown size={15} className="text-rose-warm shrink-0" strokeWidth={1.8} />
                )}
                <div className="flex-1 min-w-0">
                  <div className="font-serif text-[13px] text-brown/90 truncate">{tx.reason || tx.subtype}</div>
                  <div className="text-[9px] font-mono text-brown-light/30 mt-0.5">{formatTime(tx.created_at)}</div>
                </div>
                <span className={`font-display text-[1.05rem] shrink-0 ${tx.type === 'income' ? 'text-mint' : 'text-rose-warm'}`} style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {tx.type === 'income' ? '+' : '−'}¥{Number(tx.amount)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
