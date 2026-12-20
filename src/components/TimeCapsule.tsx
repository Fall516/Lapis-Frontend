import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { useState, useEffect, useCallback } from 'react';
import { bjDayKey, bjDayIndex } from '../utils/bjTime.ts';
import { createPortal } from 'react-dom';
import { Mail, MailOpen, Plus, X, Loader2, Feather } from 'lucide-react';
import { supabase } from '../utils/supabase';
import { boardMemory } from '../utils/memoryService';
import { useAppStore } from '../stores/appStore';
import { useChatStore, noteAutonomousLanding } from '../stores/chatStore';
import { resolveSystemAiConn } from '../utils/summaryGen';

// 时光胶囊（时间线页顶部）：写一封给未来的信 + 选开启日期 → 存 Supabase time_capsules。
// 未到期=封蜡样式+倒计时；到期后入口出现"有一封信可以开启"；开启时 TA 陪读——
// 配了通道(角色自己的通道优先，否则系统AI)就把信发过去让 TA 说一段陪读的话(relay-complete 一次性，
// 不碰正常聊天/记忆热路径)，陪读的话也会像 TA 主动说的一样落进聊天框；没通道=仪式感展示。

interface CapsuleRow {
  id: number;
  ai_id: string;
  content: string;
  open_at: string;       // YYYY-MM-DD
  opened: boolean;
  opened_at: string | null;
  companion_note: string | null;
  created_at: string;
}

// 三六二〇批：口径=北京日历（原设备本地）。open_at 是纯日期串→UTC午夜承载读 getUTC*；今天=北京日序。
function localToday(): string {
  return bjDayKey();
}
function daysUntil(dateStr: string): number {
  const t = Date.parse(`${dateStr}T00:00:00Z`);
  return Math.round(t / 86400000) - bjDayIndex();
}
function fmtDate(s: string): string {
  const d = new Date(s);
  return isNaN(d.getTime()) ? s : `${d.getUTCFullYear()}.${d.getUTCMonth() + 1}.${d.getUTCDate()}`;
}

// 陪读通道：角色自己的通道优先(B=绑定的中转站 / A+订阅模型=桥接)，都没有→系统AI通道，再没有→null(纯仪式感)。
function resolveCompanionConn(aiId: string): { baseUrl: string; apiKey: string; model: string } | null {
  const { roles, apiConnections, subscriptionService } = useAppStore.getState();
  const role = roles.find((r) => r.id === aiId);
  if (role) {
    if (role.transportMode === 'B') {
      const c = apiConnections.find((x) => x.id === role.connectionId);
      if (c && c.baseUrl && c.apiKey) return { baseUrl: c.baseUrl, apiKey: c.apiKey, model: role.model || c.model };
    } else if (role.subModel && subscriptionService.baseUrl && subscriptionService.apiKey) {
      return { baseUrl: subscriptionService.baseUrl, apiKey: subscriptionService.apiKey, model: role.subModel };
    }
  }
  const sys = resolveSystemAiConn();
  if (sys) return { baseUrl: sys.baseUrl, apiKey: sys.apiKey, model: sys.modelOverride || sys.model };
  return null;
}

// 写信弹窗：细线边框+半透明模糊卡（同 RolePickerModal 配方），禁原生 prompt。
function WriteModal({ onSave, onClose }: { onSave: (content: string, openAt: string) => Promise<void>; onClose: () => void }) {
  const [text, setText] = useState('');
  const [date, setDate] = useState('');
  const [saving, setSaving] = useState(false);
  const minDate = bjDayKey(Date.now() + 86400000); // 最早可选=明天(北京日历)
  const ok = text.trim().length > 0 && date >= minDate;
  const save = async () => {
    if (!ok || saving) return;
    setSaving(true);
    try { await onSave(text.trim(), date); onClose(); } finally { setSaving(false); }
  };
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center pgy-overlay">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative w-full max-w-sm m-5 modal-sheet backdrop-blur-xl rounded-2xl shadow-2xl p-4 border modal-line">
        <div className="flex items-center justify-between pb-2.5">
          <span className="text-[9px] text-brown-light/45 tracking-[0.4em] pl-[0.4em] uppercase font-display">Time Capsule</span>
          <button onClick={onClose} className="-my-2 -mr-2 min-w-9 min-h-9 inline-flex items-center justify-center text-brown-light/70 hover:text-brown" aria-label="关闭时光胶囊写信"><X size={18} /></button>
        </div>
        <p className="text-[11px] text-brown-light/50 font-serif italic mb-2.5">写一封给未来的信——封存到你选的那天才能拆开，到时候 TA 会陪你一起读。</p>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="亲爱的未来的我们…"
          className="w-full h-36 bg-white/55 dark:bg-white/10 border border-accent/25 dark:border-accent/20 rounded-xl px-3 py-2.5 text-[13px] font-serif text-brown dark:text-[#f2ead9] outline-none focus:border-accent/50 placeholder:text-brown-light/30 resize-none"
        />
        <div className="flex items-center gap-2 mt-2.5">
          <span className="text-[10px] text-brown-light/45 shrink-0">开启日期</span>
          <input
            type="date"
            value={date}
            min={minDate}
            onChange={(e) => setDate(e.target.value)}
            className="flex-1 bg-white/55 dark:bg-white/10 border border-accent/25 dark:border-accent/20 rounded-xl px-3 py-1.5 text-[12px] text-brown dark:text-[#f2ead9] outline-none focus:border-accent/50"
          />
        </div>
        <div className="flex justify-end gap-2 pt-3">
          <button onClick={onClose} className="text-[11px] px-3 py-1.5 rounded-full text-brown-light/50 hover:text-brown">取消</button>
          <button onClick={save} disabled={!ok || saving} className="text-[11px] px-3.5 py-1.5 rounded-full bg-accent/15 text-accent border border-accent/30 disabled:opacity-40 flex items-center gap-1.5">
            {saving && <Loader2 size={10} className="animate-spin" />} 封存这封信
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// 开启仪式弹窗：拆信展示 + TA 陪读（有通道时）。
function OpenModal({ cap, roleName, companion, loadingNote, onClose }: {
  cap: CapsuleRow; roleName: string; companion: string; loadingNote: boolean; onClose: () => void;
}) {
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center pgy-overlay">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative w-full max-w-sm m-5 modal-sheet backdrop-blur-xl rounded-2xl shadow-2xl p-5 border modal-line max-h-[76vh] overflow-y-auto animate-fade-in">
        <div className="flex items-center justify-between pb-3">
          <span className="text-[9px] text-brown-light/45 tracking-[0.4em] pl-[0.4em] uppercase font-display">A letter from the past</span>
          <button onClick={onClose} className="-my-2 -mr-2 min-w-9 min-h-9 inline-flex items-center justify-center text-brown-light/70 hover:text-brown" aria-label="关闭时光胶囊信件"><X size={18} /></button>
        </div>
        <div className="text-center mb-3">
          <MailOpen size={22} className="mx-auto text-accent/70 mb-1.5" strokeWidth={1.3} />
          <div className="text-[10px] text-brown-light/45">写于 {fmtDate(cap.created_at)} · 封存至 {fmtDate(cap.open_at)}</div>
        </div>
        {/* 信纸 */}
        <div className="rounded-xl border border-accent/20 bg-white/60 dark:bg-white/[0.06] px-4 py-3.5">
          <p className="font-serif text-[13px] text-brown dark:text-[#f2ead9]/90 leading-loose whitespace-pre-wrap">{cap.content}</p>
        </div>
        {/* TA 陪读 */}
        {(loadingNote || companion) && (
          <div className="mt-3.5 rounded-xl border border-accent/15 bg-accent/[0.06] px-4 py-3">
            <div className="flex items-center gap-1.5 mb-1.5">
              <Feather size={11} className="text-accent/70" strokeWidth={1.6} />
              <span className="text-[10px] text-accent/80">{roleName} 陪你读完了这封信</span>
            </div>
            {loadingNote ? (
              <div className="flex items-center gap-2 text-[11px] text-brown-light/40 py-1"><Loader2 size={11} className="animate-spin" /> TA 正在旁边慢慢读…</div>
            ) : (
              <p className="font-serif text-[12.5px] text-brown/90 dark:text-[#f2ead9]/85 leading-relaxed whitespace-pre-wrap">{companion}</p>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function TimeCapsuleSection({ aiFilter }: { aiFilter: string }) {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const roles = useAppStore((s) => s.roles);
  const effAiId = aiFilter || currentAiId;
  const roleName = roles.find((r) => r.id === effAiId)?.name || 'TA';
  const [caps, setCaps] = useState<CapsuleRow[]>([]);
  const [showWrite, setShowWrite] = useState(false);
  const [openCap, setOpenCap] = useState<CapsuleRow | null>(null);
  const [companion, setCompanion] = useState('');
  const [loadingNote, setLoadingNote] = useState(false);
  const [expandOpened, setExpandOpened] = useState(false);

  const load = useCallback(async () => {
    try {
      let q = supabase.from('time_capsules').select('*');
      if (aiFilter) q = q.eq('ai_id', aiFilter);
      const { data } = await q.order('created_at', { ascending: false }).limit(20);
      setCaps((data || []) as CapsuleRow[]);
    } catch { /* 读不到就先不显示 */ }
  }, [aiFilter]);

  useEffect(() => { load(); }, [load]);

  const save = async (content: string, openAt: string) => {
    // .select('id') 拿回插入行 id 给"板块内容进记忆"当幂等键（体检M1：时光胶囊以前零记忆）。
    // 封存时只记"有这么一封信+约定日期"，信的内容保密到拆开那天才进记忆。
    const { data: ins } = await supabase.from('time_capsules').insert({ ai_id: effAiId, content, open_at: openAt }).select('id');
    boardMemory(effAiId, 'time_capsules', (ins as any)?.[0]?.id, {
      text: `User封存了一封给未来的信（时光胶囊），约定 ${openAt} 拆开`,
    });
    await load();
  };

  const openCapsule = async (cap: CapsuleRow) => {
    // 先标记已开启 + 弹开仪式（不等陪读）
    setOpenCap(cap); setCompanion(cap.companion_note || '');
    if (!cap.opened) {
      supabase.from('time_capsules').update({ opened: true, opened_at: new Date().toISOString() }).eq('id', cap.id).then(() => load());
      // 体检M1：拆开时才把信的内容记进记忆（source_id 带 :opened 后缀，与封存那条分开各自幂等）
      boardMemory(cap.ai_id || effAiId, 'time_capsules', `${cap.id}:opened`, {
        text: `拆开了 ${fmtDate(cap.created_at)} 封存的时光胶囊`,
        content: cap.content,
      });
    }
    if (cap.companion_note) return; // 已有陪读的话(重看) → 不再花钱重新生成
    const conn = resolveCompanionConn(cap.ai_id || effAiId);
    if (!conn) return; // 没配通道 → 纯仪式感展示
    setLoadingNote(true);
    try {
      const sys = `你是「${roleName}」。ta 在 ${fmtDate(cap.created_at)} 写了一封给未来的信，封存到今天（${fmtDate(localToday())}）才拆开。此刻 ta 正拆开这封信，你陪在旁边一起读完了。自然地说一小段陪读的话——可以是读完的感触、回应信里的心事、或对此刻身边的 ta 说点什么。像平常说话一样就好，100字左右，只输出你要说的话本身。`;
      const r = await fetchRelayCompletion('/api/relay-complete', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        // 七七一批：拆信仪式当下用户就在等陪读——非后台级，别让并行漫游把这一刻挤成"这次没说出话"。
        // 五一九〇批(N3审计A5收尾)：陪读输入窗2000→4000字——超2000字长信拆开时TA只"读"到前半封，
        // 后段心事在陪读语境里失明（记忆侧无伤：拆信时全文进boardMemory零截断）。一生拆一次、
        // companion_note存回不重生成=只付一次input；仍设上限防极端长文粘贴炸token。
        body: JSON.stringify({ baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.model, system: sys, purpose: 'capsule-companion', messages: [{ role: 'user', content: `信的内容：\n${cap.content.slice(0, 4000)}` }], maxTokens: 500 }),
        relayTimeoutMs: 30000,
      }, { fetcher: fetch });
      const d = await r.json().catch(() => ({}));
      const text = String(d?.text || '').trim();
      if (r.ok && text) {
        setCompanion(text);
        // 陪读的话存回胶囊(重看不再花钱) + 像 TA 主动说的一样落进聊天框
        supabase.from('time_capsules').update({ companion_note: text }).eq('id', cap.id).then(() => load());
        try {
          const pushed = `（陪你拆开了那封时光胶囊）\n${text}`;
          useChatStore.getState().pushAssistantMessage(cap.ai_id || effAiId, pushed, undefined, false, true, undefined, undefined, undefined, d?.usage); // 一〇二六：真实上游用量随消息落库
          // 二三七批·落地回灌(同二二一/二三六批一类)：陪读的话是单发生成的，续用会话里的TA不知道自己说过
          noteAutonomousLanding(cap.ai_id || effAiId, pushed);
        } catch {}
        const u = d?.usage;
        if (u) useAppStore.getState().addRelayTokenUsage(u, cap.ai_id || effAiId);
      }
    } catch { /* 陪读失败不影响拆信本身 */ }
    setLoadingNote(false);
  };

  const sealed = caps.filter((c) => !c.opened && daysUntil(c.open_at) > 0);
  const ready = caps.filter((c) => !c.opened && daysUntil(c.open_at) <= 0);
  const opened = caps.filter((c) => c.opened);

  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <Mail size={12} className="text-brown-light/40" strokeWidth={1.6} />
        <span className="text-[10px] text-brown-light/50 tracking-[0.2em] uppercase font-display">时光胶囊</span>
        <div className="flex-1 h-[0.5px] bg-gradient-to-r from-accent/15 to-transparent" />
        <button onClick={() => setShowWrite(true)} className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] text-accent bg-accent/8 hover:bg-accent/15 active:scale-95 transition-all" title="写一封给未来的信">
          <Plus size={10} /> 给未来写信
        </button>
      </div>

      {/* 到期可开启：高亮入口 */}
      {ready.map((c) => (
        <button key={c.id} onClick={() => openCapsule(c)} className="w-full mb-2 flex items-center gap-3 px-3.5 py-3 rounded-xl border border-accent/35 bg-accent/[0.08] active:scale-[0.99] transition-all text-left">
          <span className="relative shrink-0">
            <Mail size={18} className="text-accent" strokeWidth={1.5} />
            <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-accent animate-pulse" />
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-[12px] text-brown dark:text-[#f2ead9]/90">有一封信可以开启了</span>
            <span className="block text-[9px] text-brown-light/40 mt-0.5">写于 {fmtDate(c.created_at)} · 约定 {fmtDate(c.open_at)} 拆开 · 点开由 {roleName} 陪你读</span>
          </span>
          <span className="text-[10px] text-accent shrink-0">拆开 →</span>
        </button>
      ))}

      {/* 未到期：封蜡 + 倒计时 */}
      {sealed.map((c) => (
        <div key={c.id} className="mb-2 flex items-center gap-3 px-3.5 py-2.5 rounded-xl border border-cream-dark/25 dark:border-accent/10 bg-white/35 dark:bg-[#252220]/35">
          <span className="relative w-8 h-8 shrink-0 flex items-center justify-center rounded-lg bg-cream/60 dark:bg-white/[0.05] border border-cream-dark/25 dark:border-accent/10">
            <Mail size={13} className="text-brown-light/50" strokeWidth={1.5} />
            {/* 封蜡 */}
            <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full border border-white/60 dark:border-[#15120f] shadow-sm" style={{ background: 'radial-gradient(circle at 35% 35%, #c96a5a, #8f3d33 70%)' }} />
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-[11.5px] text-brown-light/70 dark:text-[#f2ead9]/60">一封封存的信</span>
            <span className="block text-[9px] text-brown-light/35 mt-0.5">写于 {fmtDate(c.created_at)} · {fmtDate(c.open_at)} 才能拆</span>
          </span>
          <span className="text-[10px] text-brown-light/45 font-display shrink-0">还有 {daysUntil(c.open_at)} 天</span>
        </div>
      ))}

      {/* 已开启：收进一行可展开 */}
      {opened.length > 0 && (
        <div className="mb-1">
          <button onClick={() => setExpandOpened(!expandOpened)} className="text-[9px] text-brown-light/35 hover:text-accent transition-colors">
            {expandOpened ? '收起' : `已拆开的信 ${opened.length} 封 →`}
          </button>
          {expandOpened && opened.map((c) => (
            <button key={c.id} onClick={() => openCapsule(c)} className="w-full mt-1.5 flex items-center gap-2.5 px-3 py-2 rounded-xl border border-cream-dark/20 dark:border-accent/8 bg-white/25 dark:bg-[#252220]/25 text-left active:scale-[0.99] transition-all">
              <MailOpen size={12} className="text-brown-light/40 shrink-0" strokeWidth={1.5} />
              <span className="flex-1 text-[10.5px] text-brown-light/55 truncate font-serif">{c.content.slice(0, 40)}</span>
              <span className="text-[9px] text-brown-light/30 shrink-0">{fmtDate(c.open_at)}</span>
            </button>
          ))}
        </div>
      )}

      {showWrite && <WriteModal onSave={save} onClose={() => setShowWrite(false)} />}
      {openCap && (
        <OpenModal
          cap={openCap}
          roleName={roles.find((r) => r.id === (openCap.ai_id || effAiId))?.name || roleName}
          companion={companion}
          loadingNote={loadingNote}
          onClose={() => { setOpenCap(null); setCompanion(''); setLoadingNote(false); }}
        />
      )}
    </div>
  );
}
