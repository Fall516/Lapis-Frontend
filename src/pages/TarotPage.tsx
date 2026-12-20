import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Loader2, RefreshCw, Sparkles, Users, WandSparkles } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { privateReplyPendingFor, useChatStore } from '../stores/chatStore';
import {
  TAROT_CARDS_BY_ID, TAROT_DECK, TAROT_SPREADS, TAROT_SPREADS_BY_ID, recommendTarotSpread, newTarotSeed, type TarotDrawnCard, type TarotSpread,
} from '../utils/tarotDeck.ts';
import { TAROT_DATA_LICENSE } from '../utils/tarotDeck.data.ts';
import {
  askRoleToInterpret, checkInterpretationProgress, composeTarotReading, getTarotReading, listTarotReadings, reaskRoleToInterpret, saveTarotReading, shareReadingToRoom, tarotProgressMessage,
  type TarotAskResult, type TarotProgress, type TarotReading,
} from '../utils/tarotReadings.ts';
import { consumeTarotEntry, peekTarotEntry, type TarotEntryContext } from '../utils/tarotEntry.ts';
import '../tarot.css';

// ── 空间塔罗占卜（一一〇六批，001 P1）──
// 一页三入口：空间板块直接进；私聊右栏/群聊抽屉进来时带着"给谁解读/在哪个群"。
// 选牌零模型：先洗好78张牌背，由用户逐张选定；确认后存成服务器原件，重开读原件、不重抽。
// 解读不新增模型路径：私聊沿现有隐藏续写把牌面交给真实角色，群聊发一条可见消息让角色们按群聊规则回应；
// 派发前先在原件上登记回执（CAS），两处同时点只有一处生效，没发出去就放回可重试。

const GLYPH_BY_SUIT: Record<string, string> = { wands: '🜂', cups: '🜄', swords: '🜁', pentacles: '🜃' };
const MAJOR_GLYPHS: Record<string, string> = {
  M00: '☼', M01: '∞', M02: '☽', M03: '♀', M04: '♈', M05: '♉', M06: '♊', M07: '♋', M08: '♌', M09: '♍', M10: '♃',
  M11: '♎', M12: '♆', M13: '♏', M14: '♐', M15: '♑', M16: '♂', M17: '✦', M18: '☾', M19: '☉', M20: '♇', M21: '♄',
};
function glyphFor(cardId: string): string {
  const card = TAROT_CARDS_BY_ID[cardId];
  if (!card) return '✶';
  return card.major ? (MAJOR_GLYPHS[cardId] || '✶') : (GLYPH_BY_SUIT[card.suit || ''] || '✶');
}
function fmtTime(iso: string): string {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
}

/** 牌背：细线星象（原创线稿，纯 SVG，无图片）。 */
function CardBack() {
  return (
    <svg viewBox="0 0 100 160" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1" style={{ color: 'rgba(240,226,190,.75)' }}>
      <rect x="3" y="3" width="94" height="154" rx="9" />
      <rect x="9" y="9" width="82" height="142" rx="6" strokeDasharray="2 3" opacity=".6" />
      <circle cx="50" cy="80" r="26" opacity=".8" />
      <circle cx="50" cy="80" r="17" strokeDasharray="1.5 2.5" opacity=".7" />
      <path d="M50 54v52M24 80h52M31.6 61.6l36.8 36.8M68.4 61.6 31.6 98.4" opacity=".45" />
      <path d="M50 40l2.2 5.2 5.6.5-4.2 3.7 1.3 5.6-4.9-3-4.9 3 1.3-5.6-4.2-3.7 5.6-.5z" fill="currentColor" opacity=".8" />
      <circle cx="22" cy="28" r="1.2" fill="currentColor" /><circle cx="78" cy="30" r="1" fill="currentColor" /><circle cx="26" cy="132" r="1" fill="currentColor" /><circle cx="76" cy="128" r="1.3" fill="currentColor" /><circle cx="50" cy="135" r=".9" fill="currentColor" />
      <path d="M50 118c-7 0-11-5-11-9 4 3 8 3 11 3s7 0 11-3c0 4-4 9-11 9z" opacity=".7" />
    </svg>
  );
}

function SpreadTable({ spread, cards, flipped, onFlip }: { spread: TarotSpread; cards: TarotDrawnCard[]; flipped: Set<number>; onFlip: (i: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  const unit = width ? width / spread.layout.w : 0; // 一张牌的宽度（px）
  // 牌阵坐标按"牌宽=1、牌高≈1.5"的传统比例设计：凯尔特十字右列四牌间距 1.55，牌高超过 1.5 会叠到一起。
  const cardW = unit * 0.84;
  const cardH = cardW * 1.55; // 牌高 ≈1.3 单位，给紧凑竖列（间距 1.5–1.55）留出牌位标签的位置
  const cardFont = Math.max(7, Math.round(cardW * 0.19 * 10) / 10); // 牌面文字随牌宽缩放（10 张小牌阵在 320px 上也不溢出）
  return (
    <div ref={ref} className="tarot-table" style={{ aspectRatio: `${spread.layout.w} / ${spread.layout.h}` }} data-tarot-table>
      {width > 0 && cards.map((c, i) => {
        const slot = spread.slots[i];
        if (!slot) return null;
        const cx = width / 2 + slot.x * unit;
        const cy = (width * spread.layout.h / spread.layout.w) / 2 + slot.y * unit;
        const card = TAROT_CARDS_BY_ID[c.cardId];
        const up = flipped.has(i);
        return (
          <div key={i} className="tarot-slot" style={{ left: cx - cardW / 2, top: cy - cardH / 2, width: cardW, transform: `rotate(${slot.rot}rad)`, zIndex: slot.z ? 2 : 1, ['--card-fs' as string]: `${cardFont}px` }}>
            <button type="button" className={`tarot-card ${up ? 'is-up' : ''}`} onClick={() => onFlip(i)} aria-label={up ? `${slot.label}：${card?.zh || c.cardId}${c.reversed ? '，逆位' : ''}` : `翻开第 ${i + 1} 张：${slot.label}`} data-tarot-card={i} data-tarot-up={up ? '1' : '0'}>
              <div className="tarot-card-inner">
                <div className="tarot-face tarot-face-back"><CardBack /></div>
                <div className={`tarot-face tarot-face-front ${c.reversed ? 'is-reversed' : ''}`}>
                  <span className="tarot-numeral">{card?.numeral}</span>
                  <span className="tarot-glyph">{glyphFor(c.cardId)}</span>
                  <span><span className="tarot-name">{card?.zh || c.cardId}</span><br /><span className="tarot-en">{card?.en}</span></span>
                </div>
              </div>
            </button>
            {!slot.z && <span className="tarot-slot-label">{slot.label}</span>}
          </div>
        );
      })}
    </div>
  );
}

export function TarotPage() {
  const roles = useAppStore((s) => s.roles);
  const rooms = useAppStore((s) => s.rooms);
  const currentAiId = useAppStore((s) => s.currentAiId);
  // 入口上下文：渲染期只"看"（useMemo 在 StrictMode 开发态会跑两次，消费放这里会把上下文丢在被废弃的那次渲染里），
  // 挂载后再"消费"清掉，下一次直接从空间进来时不会误带上一次的角色/房间。
  const entry = useMemo<TarotEntryContext | null>(() => peekTarotEntry(), []);
  useEffect(() => { consumeTarotEntry(); }, []);
  const [readerId, setReaderId] = useState<string>(() => entry?.aiId || (entry?.roomId ? (rooms.find((r) => r.id === entry.roomId)?.memberIds[0] || currentAiId) : currentAiId));
  const [roomId] = useState<string | null>(() => entry?.roomId || null);
  const source: TarotReading['source'] = entry?.source || 'space';
  const reader = roles.find((r) => r.id === readerId) || roles[0];
  const room = roomId ? rooms.find((r) => r.id === roomId) || null : null;

  const [question, setQuestion] = useState('');
  const recommended = useMemo(() => recommendTarotSpread(question), [question]);
  const [spreadChoice, setSpreadChoice] = useState<string | null>(null);
  const spreadId = spreadChoice || recommended.spread.id;
  const spread = TAROT_SPREADS_BY_ID[spreadId] || TAROT_SPREADS[1];

  const [reading, setReading] = useState<TarotReading | null>(null);
  const [selection, setSelection] = useState<{ seed: string; positions: number[] } | null>(null);
  // 保存暂未确认时复用同一份原件和id，不因重试另抽一副。
  const preparedSelection = useRef<TarotReading | null>(null);
  // 展示/派发一律绑定原件自己的角色与房间（reading.aiId / reading.roomId），不跟上面的筛选芯片或入口上下文走：
  // 历史条目显示它自己的解读对象；切换芯片只是换"下一副牌请谁 + 看谁的记录"，不会暗换已存占卜的接收人。
  const readingReader = reading ? roles.find((r) => r.id === reading.aiId) || null : null;
  const readingRoom = reading?.roomId ? rooms.find((r) => r.id === reading.roomId) || null : null;
  // 角色私聊在途时不派发：流槽存在，或持久"正在生成"标记还在（刷新/重开后槽尚未恢复）。runHiddenContinuation(requireIdle)
  // 也会在入口与建槽前各核一次，这里只是省一次注定被退回的认领。标记在 localStorage，随流槽变化/原件切换时重读，不在选择器里逐 token 解析。
  const streamBusy = useChatStore((s) => !!(reading && s.streams[reading.aiId]));
  const [pendingBusy, setPendingBusy] = useState(false);
  const [flipped, setFlipped] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState<'draw' | 'ask' | 'share' | 'reask' | ''>('');
  useEffect(() => { setPendingBusy(!!reading && privateReplyPendingFor(reading.aiId)); }, [reading?.aiId, streamBusy, busy]);
  const readerBusy = streamBusy || pendingBusy;
  const [status, setStatus] = useState<{ text: string; kind: 'ok' | 'err' | '' }>({ text: '', kind: '' });
  const [history, setHistory] = useState<TarotReading[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [progress, setProgress] = useState<TarotProgress>('not-requested');
  // 已请过解读的原件：打开时只读服务器请求账本看一眼进度（零模型），失败才允许"再请一次"。
  useEffect(() => {
    let alive = true;
    if (!reading || reading.interpretation.status !== 'requested') { setProgress('not-requested'); return; }
    setProgress('pending');
    void checkInterpretationProgress(reading).then((p) => { if (alive) setProgress(p); });
    return () => { alive = false; };
  }, [reading?.id, reading?.interpretation.requestId, reading?.interpretation.status]);

  const loadHistory = useCallback(async () => {
    if (!reader) return;
    setHistoryLoading(true);
    try { setHistory(await listTarotReadings({ aiId: reader.id, limit: 30 })); } catch { /* 列表失败不影响抽牌 */ } finally { setHistoryLoading(false); }
  }, [reader?.id]);
  useEffect(() => { void loadHistory(); }, [loadHistory]);

  const draw = () => {
    if (!reader || busy) return;
    preparedSelection.current = null;
    setSelection({ seed: newTarotSeed(), positions: [] });
    setStatus({ text: '', kind: '' });
  };
  const pickCard = (position: number) => {
    if (busy || preparedSelection.current) return;
    setSelection((current) => {
      if (!current) return null;
      if (current.positions.includes(position)) return { ...current, positions: current.positions.filter((item) => item !== position) };
      if (current.positions.length >= spread.count) return current;
      return { ...current, positions: [...current.positions, position] };
    });
  };
  const confirmSelection = async () => {
    if (!reader || !selection || selection.positions.length !== spread.count || busy) return;
    setBusy('draw'); setStatus({ text: '', kind: '' });
    try {
      preparedSelection.current ??= composeTarotReading({ aiId: reader.id, roomId, source, question, spreadId, selection });
      const saved = await saveTarotReading(preparedSelection.current);
      if (!saved.ok) {
        setStatus({ text: `暂时没能保存：${saved.msg}。所选的牌已保留，再点确认只会重试保存这副牌。`, kind: 'err' });
        return;
      }
      setReading(saved.reading); setFlipped(new Set()); setSelection(null); preparedSelection.current = null;
      void loadHistory();
    } catch {
      setStatus({ text: '这副牌还没能保存，所选的牌已保留。可以重试保存，或重新洗牌。', kind: 'err' });
    } finally { setBusy(''); }
  };
  const flip = (i: number) => setFlipped((prev) => { const next = new Set(prev); next.add(i); return next; });
  const flipAll = () => reading && setFlipped(new Set(reading.cards.map((_, i) => i)));
  const allUp = !!reading && flipped.size === reading.cards.length;

  // 单条 GET 取最新原件（另一处入口可能已换请求号/改状态），返回最新值供调用方继续用，不依赖 30 条列表能否找到。
  const reload = async (): Promise<TarotReading | null> => {
    if (!reading) return null;
    const fresh = await getTarotReading(reading.id).catch(() => null);
    if (fresh) setReading(fresh);
    return fresh || reading;
  };
  // 三个动作共用一套结算：sent 成功；already 不重复；conflict 以服务器原因为准并刷新；failed 如实报错；
  // uncertain = 结果不明（发送链抛错 / 服务器说请求已到账）：认领保留在服务器，不重购，也不承诺"没扣费"。
  const settle = (r: TarotAskResult, sentText: string, alreadyText: string) => {
    if (r.kind === 'sent') { setReading(r.reading); setStatus({ text: sentText, kind: 'ok' }); }
    else if (r.kind === 'already') setStatus({ text: alreadyText, kind: '' });
    else if (r.kind === 'conflict') { setStatus({ text: r.msg || '另一处刚刚已经处理了这副牌', kind: '' }); void reload(); }
    else if (r.kind === 'uncertain') { setReading(r.reading); setStatus({ text: r.msg, kind: '' }); }
    else { if (r.reading) setReading(r.reading); setStatus({ text: r.msg, kind: 'err' }); }
    void loadHistory();
  };
  const ask = async () => {
    if (!reading || !readingReader || busy) return;
    if (readerBusy) { setStatus({ text: `${readingReader.name} 正在私聊里回复，等TA说完再请`, kind: '' }); return; }
    setBusy('ask');
    const r = await askRoleToInterpret(reading, { askerName: undefined });
    setBusy('');
    settle(r, `已经把牌面交给 ${readingReader.name}，去私聊看TA怎么说`, '这副牌已经请过解读了，不重复请');
  };
  const share = async () => {
    if (!reading || !readingRoom || busy) return;
    setBusy('share');
    const r = await shareReadingToRoom(reading, readingRoom.id);
    setBusy('');
    settle(r, `已经把牌面发进「${readingRoom.name}」，大家会按群聊规则回应；之后TA们的回应和用量都在群聊里，这里不另记进度`, '这副牌已经分享或请过解读了');
  };
  const reask = async () => {
    if (!reading || !readingReader || busy || progress !== 'failed') return;
    if (readerBusy) { setStatus({ text: `${readingReader.name} 正在私聊里回复，等TA说完再请`, kind: '' }); return; }
    setBusy('reask');
    // 不把页面上看到的 progress 传进去：reask 自己现读账本，服务器 PATCH 再用自己的账本核一遍。
    const r = await reaskRoleToInterpret(reading, {});
    setBusy('');
    settle(r, `已经重新把牌面交给 ${readingReader.name}，去私聊看TA怎么说`, '这副牌已经请过解读了');
  };
  const progressText = tarotProgressMessage(progress);
  // 手动再查一次：先把原件刷新到最新 rev（另一处入口可能已换请求号），再按最新原件只读服务器请求账本（零模型）。
  const recheck = async () => {
    if (!reading || busy) return;
    const fresh = await reload();
    if (!fresh) return;
    const p = await checkInterpretationProgress(fresh);
    setProgress(p);
  };
  const openHistory = (r: TarotReading) => { if (selection || busy) return; setReaderId(r.aiId); setReading(r); setFlipped(new Set(r.cards.map((_, i) => i))); setStatus({ text: '', kind: '' }); window.scrollTo({ top: 0 }); };
  // 切换"请谁解读"：只影响下一副牌与记录筛选；正在展示的原件不跟着改接收人，先收起（它仍在记录里）。
  const switchReader = (id: string) => { if (id === readerId || selection || busy) return; setReaderId(id); if (reading) { setReading(null); setFlipped(new Set()); setStatus({ text: '', kind: '' }); } };

  const interp = reading?.interpretation;
  const interpText = !interp || interp.status === 'none' ? '' : interp.status === 'requested' ? `已请 ${roles.find((r) => r.id === (interp.aiId || reading?.aiId))?.name || 'TA'} 解读 · ${fmtTime(interp.at || '')}` : `已分享到「${rooms.find((r) => r.id === interp.targetRoomId)?.name || '群聊'}」 · ${fmtTime(interp.at || '')}`;

  return (
    <div className="h-full overflow-y-auto tarot-page" data-tarot-page>
      <div className="px-3 pt-2 pb-28 space-y-3 sm:px-5 max-w-[720px] mx-auto">
        <section className="tarot-hero">
          <div className="tarot-stars" /><div className="tarot-moon" />
          <div className="flex items-center justify-between relative">
            <button type="button" onClick={() => useAppStore.getState().goBack()} className="w-9 h-9 rounded-full flex items-center justify-center bg-white/10 active:scale-90 transition" title="返回" aria-label="返回"><ArrowLeft size={17} /></button>
            <button type="button" onClick={() => void loadHistory()} className="w-9 h-9 rounded-full flex items-center justify-center bg-white/10 active:scale-90 transition mr-14" title="刷新记录" aria-label="刷新记录"><RefreshCw size={14} className={historyLoading ? 'animate-spin' : ''} /></button>
          </div>
          <div className="relative mt-2">
            <div className="tarot-kicker">Tarot reading</div>
            <h1>月下牌桌</h1>
            <p>{room ? `在「${room.name}」里抽一副牌，大家一起看` : reader ? `抽一副牌，请 ${reader.name} 为你读` : '抽一副牌'}</p>
          </div>
        </section>

        {!room && roles.length > 1 && (
          <section className="tarot-card-panel">
            <div className="tarot-section-title">READER · 请谁解读<i /></div>
            <div className="flex flex-wrap gap-1.5">
              {roles.map((r) => (
                <button key={r.id} type="button" onClick={() => switchReader(r.id)} disabled={!!selection || !!busy} className={`tarot-spread-chip ${r.id === reader?.id ? 'is-on' : ''}`} style={{ padding: '.35rem .65rem' }} data-tarot-reader={r.id}><b style={{ fontSize: '.75rem' }}>{r.name}</b></button>
              ))}
            </div>
          </section>
        )}

        <section className="tarot-card-panel">
          <div className="tarot-section-title">QUESTION · 起问<i /></div>
          <textarea className="tarot-textarea" rows={2} maxLength={200} placeholder="想问什么？可以不写，就当作此刻的一般指引" value={question} disabled={!!selection || !!busy} onChange={(e) => setQuestion(e.target.value)} data-tarot-question />
          <div className="tarot-section-title mt-3">SPREAD · 牌阵<i /></div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {TAROT_SPREADS.map((s) => (
              <button key={s.id} type="button" onClick={() => setSpreadChoice(s.id)} disabled={!!selection || !!busy} className={`tarot-spread-chip ${s.id === spreadId ? 'is-on' : ''}`} data-tarot-spread={s.id}>
                <b>{s.zh} · {s.count} 张</b><small>{s.bestFor}</small>
              </button>
            ))}
          </div>
          <div className="tarot-status mt-2">{spreadChoice ? spread.desc : `推荐「${recommended.spread.zh}」：${recommended.reason}`}</div>
          {!selection ? <button type="button" onClick={draw} disabled={!!busy || !reader} className="tarot-primary mt-3" data-tarot-draw>
            <WandSparkles size={15} />{reading ? '再选一副牌（这副会留在记录里）' : '洗牌 · 亲自选牌'}
          </button> : <div className="tarot-pick-panel" data-tarot-picker data-tarot-pick-required={spread.count}>
            <div className="tarot-pick-heading"><span>CHOOSE YOUR CARDS</span><b>把此刻的心意，留给这几张牌</b></div>
            <p className="tarot-status" aria-live="polite">78 张牌已经洗好 · 请依次选 {spread.count} 张 · 已选 {selection.positions.length}/{spread.count}</p>
            <div className="tarot-pick-grid" role="group" aria-label="从78张牌背中亲自选牌">
              {TAROT_DECK.map((_, position) => {
                const order = selection.positions.indexOf(position);
                return <button key={position} type="button" className={`tarot-pick-card ${order >= 0 ? 'is-picked' : ''}`} onClick={() => pickCard(position)}
                  disabled={!!busy || !!preparedSelection.current || (order < 0 && selection.positions.length >= spread.count)}
                  aria-label={`第 ${position + 1} 张牌${order >= 0 ? `，已选为第 ${order + 1} 张` : ''}`} aria-pressed={order >= 0} data-tarot-pick={position}>
                  <CardBack /><span className="tarot-pick-order">{order >= 0 ? order + 1 : '✦'}</span>
                </button>;
              })}
            </div>
            <div className="tarot-pick-actions">
              <button type="button" onClick={draw} disabled={!!busy} className="tarot-secondary" data-tarot-reshuffle><RefreshCw size={13} />重新洗牌</button>
              <button type="button" disabled={!!busy} className="tarot-link" onClick={() => { setSelection(null); preparedSelection.current = null; setStatus({ text: '', kind: '' }); }} data-tarot-cancel-pick>收起牌堆</button>
            </div>
            <button type="button" onClick={confirmSelection} disabled={!!busy || selection.positions.length !== spread.count} className="tarot-primary" data-tarot-confirm-selection>
              {busy === 'draw' ? <Loader2 size={15} className="animate-spin" /> : <WandSparkles size={15} />}{busy === 'draw' ? '正在收好这副牌…' : `确认这 ${spread.count} 张牌`}
            </button>
          </div>}
          {status.text && (selection || !reading) && <div className={`tarot-status mt-2 ${status.kind === 'err' ? 'is-err' : status.kind === 'ok' ? 'is-ok' : ''}`} data-tarot-status>{status.text}</div>}
        </section>

        {reading && !selection && (
          <section className="tarot-card-panel" data-tarot-reading={reading.id}>
            <div className="tarot-section-title">TABLE · {TAROT_SPREADS_BY_ID[reading.spreadId]?.zh || reading.spreadId}{reading.question ? ` · ${reading.question}` : ''}<i /></div>
            <SpreadTable spread={TAROT_SPREADS_BY_ID[reading.spreadId] || spread} cards={reading.cards} flipped={flipped} onFlip={flip} />
            <div className="flex items-center justify-between mt-6">
              <span className="tarot-status">{allUp ? '牌都翻开了' : `点牌翻开 · 已翻 ${flipped.size}/${reading.cards.length}`}</span>
              {!allUp && <button type="button" onClick={flipAll} className="tarot-secondary" data-tarot-flip-all>全部翻开</button>}
            </div>
            {allUp && (
              <div className="mt-2" data-tarot-meanings>
                {reading.cards.map((c, i) => {
                  const card = TAROT_CARDS_BY_ID[c.cardId]; const slot = (TAROT_SPREADS_BY_ID[reading.spreadId] || spread).slots[i];
                  return (
                    <div key={i} className="tarot-reading-row">
                      <div className="tarot-pos">{slot?.label}<br /><span style={{ opacity: .7 }}>{slot?.hint}</span></div>
                      <div>
                        <div className="tarot-title">{card?.zh || c.cardId}{c.reversed && <span className="tarot-rev-tag">逆位</span>}<span className="tarot-en" style={{ marginLeft: '.35rem', fontSize: '.6rem', color: 'var(--tarot-ink-soft)' }}>{card?.en}</span></div>
                        {card && <div className="tarot-kw">{c.reversed ? card.keywordsRev : card.keywordsUp}</div>}
                        {card && <div className="tarot-meaning">{c.reversed ? card.rev : card.up}</div>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="mt-3 space-y-2">
              {interpText ? (
                <>
                  <div className="tarot-status is-ok" data-tarot-interp>{interpText}</div>
                  {reading.interpretation.status === 'requested' && progressText && (
                    <div className={`tarot-status ${progress === 'failed' ? 'is-err' : ''}`} data-tarot-progress={progress}>
                      {progressText}
                      <button type="button" onClick={recheck} disabled={!!busy} className="tarot-link" data-tarot-recheck>查进度</button>
                    </div>
                  )}
                  {reading.interpretation.status === 'requested' && progress === 'failed' && (
                    <button type="button" onClick={reask} disabled={!!busy || readerBusy} className="tarot-secondary" data-tarot-reask data-tarot-reader-busy={readerBusy ? '1' : undefined}>{busy === 'reask' ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}再请 {readingReader?.name || 'TA'} 解读一次</button>
                  )}
                </>
              ) : (
                <>
                  {readingRoom ? (
                    <button type="button" onClick={share} disabled={!!busy} className="tarot-primary" data-tarot-share>{busy === 'share' ? <Loader2 size={15} className="animate-spin" /> : <Users size={15} />}发进「{readingRoom.name}」请大家解读</button>
                  ) : (
                    <button type="button" onClick={ask} disabled={!!busy || !readingReader || readerBusy} className="tarot-primary" data-tarot-ask data-tarot-reader-busy={readerBusy ? '1' : undefined}>{busy === 'ask' ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}请 {readingReader?.name || 'TA'} 解读（去私聊看回复）</button>
                  )}
                  <div className="tarot-status">{readerBusy && readingReader ? `${readingReader.name} 正在私聊里回复，等TA说完再请。` : ''}解读只请一次，不会因为重开页面再次请求；{readingRoom ? '群里每位都会按群聊规则各自回应。' : 'TA 会在私聊里按自己的方式说。'}</div>
                </>
              )}
              {status.text && <div className={`tarot-status ${status.kind === 'err' ? 'is-err' : status.kind === 'ok' ? 'is-ok' : ''}`} data-tarot-status>{status.text}</div>}
            </div>
          </section>
        )}

        <section className="tarot-card-panel">
          <div className="tarot-section-title">RECORDS · {reader?.name || ''} 的牌桌记录<i /></div>
          {history.length === 0 ? <div className="tarot-status">{historyLoading ? '读取中…' : '还没有记录'}</div> : (
            <div className="space-y-1.5">
              {history.map((r) => {
                const s = TAROT_SPREADS_BY_ID[r.spreadId];
                return (
                  <button key={r.id} type="button" onClick={() => openHistory(r)} disabled={!!selection || !!busy} className="tarot-history-item" data-tarot-history={r.id}>
                    <b>{s?.zh || r.spreadId} · {r.cards.map((c) => (TAROT_CARDS_BY_ID[c.cardId]?.zh || c.cardId) + (c.reversed ? '⁻' : '')).slice(0, 4).join(' / ')}{r.cards.length > 4 ? ' …' : ''}</b>
                    <small>{fmtTime(r.createdAt)}{r.question ? ` · ${r.question}` : ''}{r.interpretation.status === 'requested' ? ` · 已请 ${roles.find((x) => x.id === (r.interpretation.aiId || r.aiId))?.name || 'TA'} 解读` : r.interpretation.status === 'shared' ? ` · 已分享到「${rooms.find((x) => x.id === r.interpretation.targetRoomId)?.name || '群聊'}」` : ` · ${roles.find((x) => x.id === r.aiId)?.name || 'TA'} 的牌`}</small>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* 牌义数据改编自 ISC 许可的开源项目：构建会剥掉源码注释，许可文本须随分发到达用户，这里可展开查看全文（B 审 F4）。 */}
        <footer className="tarot-credits" data-tarot-credits>
          <details>
            <summary>牌义数据改编自开源项目 Tarot Ritual（ISC 许可）· 查看许可全文</summary>
            <pre>{TAROT_DATA_LICENSE}</pre>
          </details>
        </footer>
      </div>
    </div>
  );
}
