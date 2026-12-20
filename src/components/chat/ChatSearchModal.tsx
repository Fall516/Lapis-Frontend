// 聊天记录关键词搜索（二〇三批·用户0717点名"像微信/QQ那样搜关键字找聊天记录"）
// 直查 IndexedDB 全量历史（内存里只有最近N条，翻不到老账），流式游标扫、分页"再往前找"。
// 点一条命中→就地展开"上下文"视图（同会话前后几条），比硬跳老消息稳（老消息不在内存列表里）。
// 弹窗遵守全局规矩：边框+半透明模糊卡片（modal-sheet/modal-line），不用原生 prompt/confirm。
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { X, ChevronLeft, Loader2 } from 'lucide-react';
import { SearchField } from '../SearchField';
import { useAppStore } from '../../stores/appStore';
import { cacheSearchMessages, cacheGetMessagesAround, type ChatSearchScope } from '../../utils/cache';
import type { Message } from '../../types';

interface Props {
  open: boolean;
  onClose: () => void;
  aiId: string;            // 当前单聊角色
  roomId: string | null;   // 在群聊里则为群id
  /** 一〇一七批（用户 10-16）：搜索结果也能像气泡一样长按，弹同一套操作菜单（引用/复制/收藏/隐藏…）。 */
  onLongPress?: (message: Message, excerpt: string) => void;
}
const LONG_PRESS_MS = 500; // 与 MessageBubble 的 startLp 同值
// B7·一〇一七：结果项/上下文项挂 .v4-lp（index.css）：禁 iOS 长按系统菜单与放大镜，长按只走我们自己的操作菜单。

const fmtTime = (ts: number) => new Date(ts).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

// 命中片段：关键词前后各留一截，关键词描色
function Snippet({ text, kw }: { text: string; kw: string }) {
  const i = text.toLowerCase().indexOf(kw.toLowerCase());
  if (i < 0) return <span>{text.slice(0, 60)}</span>;
  const start = Math.max(0, i - 24);
  const pre = (start > 0 ? '…' : '') + text.slice(start, i);
  const hit = text.slice(i, i + kw.length);
  const post = text.slice(i + kw.length, i + kw.length + 40) + (i + kw.length + 40 < text.length ? '…' : '');
  return <span>{pre}<span className="text-accent font-medium">{hit}</span>{post}</span>;
}

export function ChatSearchModal({ open, onClose, aiId, roomId, onLongPress }: Props) {
  const roles = useAppStore((s) => s.roles);
  const rooms = useAppStore((s) => s.rooms);
  // 长按：按住 500ms 不动即触发；手指挪动超过 10px 或抬起就取消（与气泡同一套手势口径）。
  const lpTimer = useRef<number | null>(null);
  const lpStart = useRef<{ x: number; y: number } | null>(null);
  const lpFired = useRef(false);
  const clearLp = () => { if (lpTimer.current) { clearTimeout(lpTimer.current); lpTimer.current = null; } lpStart.current = null; };
  const pressHandlers = (m: Message) => onLongPress ? {
    onPointerDown: (e: React.PointerEvent) => {
      clearLp(); lpFired.current = false; lpStart.current = { x: e.clientX, y: e.clientY };
      lpTimer.current = window.setTimeout(() => { lpFired.current = true; onLongPress(m, String(m.content || '')); }, LONG_PRESS_MS);
    },
    onPointerUp: clearLp, onPointerLeave: clearLp, onPointerCancel: clearLp,
    onPointerMove: (e: React.PointerEvent) => { if (!lpStart.current) return; const dx = e.clientX - lpStart.current.x, dy = e.clientY - lpStart.current.y; if (dx * dx + dy * dy > 100) clearLp(); },
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); lpFired.current = true; onLongPress(m, String(m.content || '')); },
    // 长按已弹菜单时，松手产生的 click 不再当成“点开上下文”
    onClickCapture: (e: React.MouseEvent) => { if (lpFired.current) { e.preventDefault(); e.stopPropagation(); lpFired.current = false; } },
  } : {};
  const [kw, setKw] = useState('');
  const [scopeAll, setScopeAll] = useState(false); // false=本会话 true=全部会话
  const [hits, setHits] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(true);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [scanned, setScanned] = useState(0);
  const [ctxOf, setCtxOf] = useState<Message | null>(null); // 展开上下文的那条
  const [ctxMsgs, setCtxMsgs] = useState<Message[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);
  // B7·一〇一七（GPT 审查）：长按菜单收起后重开搜索，不能用 300ms 重搜把已翻页的结果换回前 30 条。
  // 记住「已搜完的关键词+范围」与结果列表滚动位置；同一查询重开时原样保留结果、分页游标与滚动。
  const settledQuery = useRef('');
  const listRef = useRef<HTMLDivElement>(null);
  const listScrollTop = useRef(0);

  const scope: ChatSearchScope = useMemo(
    () => (scopeAll ? {} : roomId ? { roomId } : { aiId }),
    [scopeAll, aiId, roomId],
  );
  const nameOf = (m: Message) => {
    if (m.role === 'user') return 'ta';
    const r = roles.find((x) => x.id === (m.aiId || 'companion'));
    return r?.name || m.aiId || '角色';
  };
  const whereOf = (m: Message) => {
    if (m.roomId) { const rm = rooms.find((x) => x.id === m.roomId); return rm ? `群·${rm.name}` : '群聊'; }
    const r = roles.find((x) => x.id === (m.aiId || 'companion'));
    return r?.name || '单聊';
  };

  // 输入防抖搜索（300ms）；换范围立即重搜
  useEffect(() => {
    if (!open) return;
    const q = kw.trim();
    if (!q) { settledQuery.current = ''; listScrollTop.current = 0; setHits([]); setDone(true); setNextBefore(null); setScanned(0); return; }
    const queryKey = `${q}\u0000${JSON.stringify(scope)}`;
    if (settledQuery.current === queryKey) return; // 同一查询重开：保留已翻页结果
    settledQuery.current = '';
    listScrollTop.current = 0;
    const my = ++seq.current;
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        const r = await cacheSearchMessages<Message>(q, scope, { limit: 30 });
        if (seq.current !== my) return; // 已被更新的输入取代
        setHits(r.hits); setDone(r.done); setNextBefore(r.nextBeforeTs); setScanned(r.scanned);
        settledQuery.current = queryKey;
      } catch { if (seq.current === my) { setHits([]); setDone(true); } }
      finally { if (seq.current === my) setBusy(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [kw, scope, open]);

  const loadMore = async () => {
    const q = kw.trim();
    if (!q || nextBefore == null || busy) return;
    const my = ++seq.current;
    setBusy(true);
    try {
      const r = await cacheSearchMessages<Message>(q, scope, { limit: 30, beforeTs: nextBefore });
      if (seq.current !== my) return;
      // 分页含界会重现边界那条→按id去重，别让同一条出现两次
      setHits((h) => { const seen = new Set(h.map((x) => x.id)); return [...h, ...r.hits.filter((x) => !seen.has(x.id))]; });
      setDone(r.done); setNextBefore(r.nextBeforeTs); setScanned((n) => n + r.scanned);
    } catch { /* 翻不动就停在这页 */ }
    finally { if (seq.current === my) setBusy(false); }
  };

  const openCtx = async (m: Message) => {
    setCtxOf(m); setCtxMsgs([]);
    try {
      const around = await cacheGetMessagesAround<Message>(m.timestamp, m.roomId ? { roomId: m.roomId } : { aiId: m.aiId || 'companion' }, 4);
      setCtxMsgs(around);
    } catch { setCtxMsgs([m]); }
  };

  // 重开时：已有关键词（从长按菜单回来）不再抢焦点弹键盘；空搜索框才自动聚焦。
  useEffect(() => { if (open) { setCtxOf(null); if (!kw.trim()) setTimeout(() => inputRef.current?.focus(), 60); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  // 结果列表滚动位置：弹窗关闭时整个列表卸载，重开/从上下文返回时恢复。
  useLayoutEffect(() => { if (open && !ctxOf && listRef.current) listRef.current.scrollTop = listScrollTop.current; }, [open, ctxOf]);
  // 一〇一七批·B3/B5 顶部遮挡同类：搜索弹窗开着时，顶部反馈 toast（收藏/喜欢等）下移到搜索框下面，
  // 不再在回到搜索的约 1 秒内压住输入框。由 index.css 的 html.chat-search-open .pgy-top-toast 规则落位。
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    root.classList.add('chat-search-open');
    return () => root.classList.remove('chat-search-open');
  }, [open]);
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center pgy-overlay">
      {/* 一〇一七批：底层只负责点外关闭；磨砂不变暗由外层 .pgy-overlay 统一提供 */}
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative w-full max-w-sm mx-5 mt-[8vh] modal-sheet chat-context-sheet rounded-2xl shadow-2xl border modal-line flex flex-col max-h-[76vh]">
        {/* 头：输入框 */}
        <div className="p-3 pb-2 border-b border-accent/10">
          <div className="flex items-center gap-2">
            <SearchField
              ref={inputRef}
              value={kw}
              onChange={(e) => { setKw(e.target.value); setCtxOf(null); }}
              placeholder={roomId ? '搜这个群的聊天记录' : '搜聊天记录关键词'}
              onClear={() => { setKw(''); setCtxOf(null); }}
              clearLabel="清空聊天搜索"
              className="flex-1"
              leading={ctxOf ? <button onClick={() => setCtxOf(null)} className="p-1 -ml-1.5 shrink-0 text-brown-light/60 hover:text-brown" title="返回结果列表"><ChevronLeft size={16} /></button> : undefined}
              trailing={busy ? <Loader2 size={13} className="mr-1.5 shrink-0 animate-spin text-brown-light/50" /> : null}
            />
            <button onClick={onClose} className="-my-2 -mr-2 min-w-9 min-h-9 inline-flex items-center justify-center text-brown-light/70 hover:text-brown" aria-label="关闭聊天搜索"><X size={18} /></button>
          </div>
          {!ctxOf && (
            <div className="flex items-center gap-1.5 mt-2">
              <button onClick={() => setScopeAll(false)} className={`text-[10px] px-2.5 py-1 rounded-full border transition ${!scopeAll ? 'bg-accent/12 text-accent border-accent/25' : 'text-brown-light/45 border-cream-dark/40'}`}>{roomId ? '本群' : '本聊天'}</button>
              <button onClick={() => setScopeAll(true)} className={`text-[10px] px-2.5 py-1 rounded-full border transition ${scopeAll ? 'bg-accent/12 text-accent border-accent/25' : 'text-brown-light/45 border-cream-dark/40'}`}>全部会话</button>
              {kw.trim() && !busy && <span className="ml-auto text-[9px] text-brown-light/35">扫了{scanned}条·中{hits.length}条</span>}
            </div>
          )}
        </div>

        {/* 体：结果列表 或 上下文视图 */}
        <div ref={listRef} onScroll={(e) => { if (!ctxOf) listScrollTop.current = e.currentTarget.scrollTop; }} className="flex-1 overflow-y-auto overscroll-contain p-2">
          {ctxOf ? (
            <div className="space-y-2 py-1">
              <div className="text-[9px] text-brown-light/40 text-center">{whereOf(ctxOf)} · {fmtTime(ctxOf.timestamp)} 前后</div>
              {ctxMsgs.length === 0 && <div className="text-[11px] text-brown-light/40 text-center py-6">正在取上下文…</div>}
              {ctxMsgs.map((m) => (
                <div key={m.id} {...pressHandlers(m)} className={`v4-lp rounded-xl border px-3 py-2 select-none ${m.id === ctxOf.id ? 'border-accent/40 bg-accent/8' : 'border-cream-dark/30 bg-cream-dark/10'}`}>
                  <div className="text-[9px] text-brown-light/40 mb-0.5">{nameOf(m)} · {fmtTime(m.timestamp)}</div>
                  <div className="text-[12px] text-brown whitespace-pre-wrap break-words">{String(m.content || '').slice(0, 2000)}</div>
                </div>
              ))}
            </div>
          ) : !kw.trim() ? (
            <div className="text-[11px] text-brown-light/40 text-center py-10">输入关键词，像微信/QQ一样翻聊天旧账<br /><span className="text-[9px]">搜的是这台设备上的完整本地记录</span></div>
          ) : hits.length === 0 && !busy ? (
            <div className="text-[11px] text-brown-light/40 text-center py-10">{done ? '没找到，换个词试试' : '这一段没找到，可以继续往前找'}</div>
          ) : (
            <div>
              {hits.map((m) => (
                <button key={m.id} {...pressHandlers(m)} onClick={() => openCtx(m)} className="v4-lp w-full text-left px-2.5 py-2 rounded-xl hover:bg-cream-dark/20 active:bg-cream-dark/30 transition select-none">
                  <div className="flex items-center gap-1.5 text-[9px] text-brown-light/40 mb-0.5">
                    <span className="truncate">{nameOf(m)}</span>
                    {scopeAll && <span className="px-1 rounded bg-cream-dark/30 shrink-0">{whereOf(m)}</span>}
                    <span className="ml-auto shrink-0">{fmtTime(m.timestamp)}</span>
                  </div>
                  <div className="text-[12px] text-brown/90 leading-snug"><Snippet text={String(m.content || '')} kw={kw.trim()} /></div>
                </button>
              ))}
              {!done && (
                <button onClick={loadMore} disabled={busy} className="w-full text-center text-[11px] text-accent/80 py-2.5 disabled:opacity-40">
                  {busy ? '找着呢…' : '再往前找'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
