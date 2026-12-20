// ── 会客厅管理页（五二〇〇批·2026-08-13 用户开窗直令）──
// “会客厅”只是访客聊天入口的名字：用户选角色、开关总闸、配置单次码额度/0~24h有效期，
// 看现场与来访日志。角色知道来者是客人，并带上同一记忆和最近私聊，不构造物理场景。
// 设计红线自查：通道配置只在开门那一刻交给服务器（同漫游先例，apiKey 落服务器本机文件，
// 任何响应不回传）；LLM 调用走服务端 postChatCompletion 漏斗（额度闸+BG让路，主聊天永远优先）；
// 记忆走统一 memWrite/事件账（一角色一记忆）；本页零常驻——轮询只在页面挂载期间存在。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Armchair, Copy, Check, DoorOpen, DoorClosed, KeyRound, RefreshCw, Loader2, Users, ScrollText, ChevronDown, ChevronUp } from 'lucide-react';
import { EditorialHeader } from '../components/EditorialHeader';
import { NumInput } from '../components/NumInput';
import { Expl } from '../components/Expl';
import { RoleAvatar } from '../components/RoleAvatar';
import { useAppStore } from '../stores/appStore';
import { useChatStore } from '../stores/chatStore';
import { resolveRoleConn } from '../stores/chatStore';
import { buildBackgroundIdentityPrompt } from '../utils/autoWake';
import { copyText as copyToClipboard } from '../utils/clipboard';

interface ParlorConfigView {
  enabled: boolean;
  aiId: string;
  roleName: string;
  iconUrl: string;
  hasAvatar: boolean;
  ownerName: string;
  channelHost: string;
  model: string;
  password: string;
  provider: 'claude' | 'gpt' | 'api';
  codeBudgetPct: number;
  codeBudgetMaxPct: number;
  claudeBudgetPct: number;
  gptBudgetPct: number;
  apiMessageLimit: number;
  codeValidHours: number;
  codeExpiresAt: string;
  codeRemainingSeconds: number;
  globalQuotaRatio: number;
  guestMsgMaxChars: number;
  maxSessions: number;
  hasBark: boolean;
  updatedAt: string;
}
interface LiveGuest { guestName: string; ipMasked: string; sinceMin: number; turns: number; weightedUsed: number; }
interface VisitView {
  at: string; endedAt: string; guestName: string; ipMasked: string; turns: number;
  weightedUsed: number; endReason: string; transcript: Array<{ role: string; content: string }>; memoryNote: string;
}

const fmtTime = (iso: string): string => {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const recentOwnerContext = (aiId: string, ownerName: string, roleName: string): string =>
  useChatStore.getState().messages
    .filter((m) => !m.roomId && !m.isSystem && (m.aiId || 'companion') === aiId && m.content.trim())
    .slice(-18)
    .map((m) => `${m.role === 'user' ? (ownerName || '我') : (roleName || '角色')}：${m.content.replace(/\s+/g, ' ').slice(0, 360)}`)
    .join('\n')
    .slice(0, 6000);

const visitorAvatar = (...candidates: Array<string | undefined>): string =>
  candidates.find((value) => !!value && (/^https?:\/\//i.test(value) || /^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(value))) || '';

const parlorErrorText = (error: unknown, fallback = '暂时无法完成这次操作，请稍候再试。'): string => {
  const message = String((error as any)?.message || error || '').trim();
  if (/Load failed|Failed to fetch|NetworkError|network connection|AbortError|aborted|timeout/i.test(message)) {
    return '网络连接暂时有些不稳定，请稍候片刻再试。';
  }
  if (/^HTTP \d+$/i.test(message)) return fallback;
  return message || fallback;
};

const fetchParlorStatus = async (): Promise<Response> => {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await fetch('/api/parlor/admin/status', { signal: AbortSignal.timeout(9000), cache: 'no-store' });
    } catch (error) {
      lastError = error;
      if (attempt === 0) await new Promise((resolve) => window.setTimeout(resolve, 700));
    }
  }
  throw lastError;
};

export function ParlorPage() {
  const roles = useAppStore((s) => s.roles);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const [cfg, setCfg] = useState<ParlorConfigView | null>(null);
  const [live, setLive] = useState<LiveGuest[]>([]);
  const [visits, setVisits] = useState<VisitView[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pickedAiId, setPickedAiId] = useState('');
  const [copied, setCopied] = useState('');
  const [openVisit, setOpenVisit] = useState<number>(-1);
  const mountedRef = useRef(true);
  const avatarSyncRef = useRef('');

  const refresh = useCallback(async () => {
    try {
      const r = await fetchParlorStatus();
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      if (!mountedRef.current) return;
      setCfg(d.config || null);
      setLive(Array.isArray(d.live) ? d.live : []);
      setVisits(Array.isArray(d.visits) ? d.visits : []);
      setErr('');
    } catch (e: any) {
      if (mountedRef.current) setErr(parlorErrorText(e, '暂时无法读取会客厅状态，请稍候再试。'));
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  // 挂载期间轮询现场（10秒一拍；离开页面即停，零常驻）
  useEffect(() => {
    mountedRef.current = true;
    void refresh();
    const t = window.setInterval(() => { void refresh(); }, 10_000);
    return () => { mountedRef.current = false; window.clearInterval(t); };
  }, [refresh]);

  // 角色候选：有可解析通道的排前面；默认选中=已开门的角色 > 当前聊天角色
  // 会客厅延伸的是角色当前聊天，不走漫游的后台专用连接；这样 A 通道也沿用
  // 聊天的默认订阅模型，并与服务器原窗口唯一性校验保持同一口径。
  const candidates = useMemo(() => roles.map((r) => ({ role: r, conn: resolveRoleConn(r) }))
    .sort((a, b) => Number(!!b.conn) - Number(!!a.conn)), [roles]);
  const effectivePick = pickedAiId || cfg?.aiId || currentAiId;

  // 公网头像缺席时也把角色卡里的本地 data URL 安全同步给访客页；每次挂载每张头像只传一次。
  useEffect(() => {
    if (!cfg?.enabled || !cfg.aiId) return;
    const role = roles.find((item) => item.id === cfg.aiId);
    if (!role) return;
    const app = useAppStore.getState();
    const iconUrl = visitorAvatar(role.avatarUrl, role.avatar, app.avatar.assistant);
    if (!iconUrl) return;
    const syncKey = `${cfg.aiId}:${iconUrl.length}:${iconUrl.slice(-32)}`;
    if (avatarSyncRef.current === syncKey) return;
    avatarSyncRef.current = syncKey;
    void fetch('/api/parlor/admin/config', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ iconUrl }), signal: AbortSignal.timeout(12_000),
    }).then(async (r) => {
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || `HTTP ${r.status}`);
      if (mountedRef.current) setCfg(d.config || null);
    }).catch((e: any) => {
      if (mountedRef.current) setErr(parlorErrorText(e, '头像暂时未能同步，不影响继续使用会客厅。'));
    });
  }, [cfg?.enabled, cfg?.aiId, roles]);

  const doOpen = async () => {
    setErr('');
    const found = candidates.find((c) => c.role.id === effectivePick);
    if (!found) { setErr('请先选择一位接待角色。'); return; }
    const conn = found.conn;
    if (!conn) { setErr(`「${found.role.name}」目前还没有可用的聊天通道。可以先在角色卡中完成配置。`); return; }
    const app = useAppStore.getState();
    setBusy(true);
    try {
      const r = await fetch('/api/parlor/admin/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aiId: found.role.id,
          roleName: found.role.name || found.role.id,
          iconUrl: visitorAvatar(found.role.avatarUrl, found.role.avatar, app.avatar.assistant),
          ownerName: app.userProfile?.name || '',
          persona: buildBackgroundIdentityPrompt(found.role, 3600),
          ownerRecentContext: recentOwnerContext(found.role.id, app.userProfile?.name || '我', found.role.name || found.role.id),
          baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.model,
          barkKey: app.barkKey || '',
        }),
        signal: AbortSignal.timeout(12_000),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || `HTTP ${r.status}`);
      setCfg(d.config || null);
      await refresh();
    } catch (e: any) { setErr(parlorErrorText(e)); } finally { setBusy(false); }
  };

  const doClose = async () => {
    setBusy(true); setErr('');
    try {
      const r = await fetch('/api/parlor/admin/close', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(12_000) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || `HTTP ${r.status}`);
      await refresh();
    } catch (e: any) { setErr(parlorErrorText(e)); } finally { setBusy(false); }
  };

  const patchConfig = async (patch: Record<string, unknown>) => {
    setBusy(true); setErr('');
    try {
      const r = await fetch('/api/parlor/admin/config', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch), signal: AbortSignal.timeout(9000),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || `HTTP ${r.status}`);
      setCfg(d.config || null);
    } catch (e: any) { setErr(parlorErrorText(e)); } finally { setBusy(false); }
  };

  const copyText = async (label: string, text: string) => {
    const ok = await copyToClipboard(text);
    if (!ok) { setErr('暂时未能自动复制，可以长按文字手动复制。'); return; }
    setCopied(label);
    setTimeout(() => setCopied(''), 1600);
  };

  const guestUrl = `${window.location.origin}/parlor`;
  const enabled = !!cfg?.enabled;
  const codeTimeLabel = cfg ? (cfg.codeValidHours === 0 ? '当天有效' : `${Math.max(0, Math.ceil(cfg.codeRemainingSeconds / 60))}分钟后失效`) : '';

  return (
    <div className="h-full overflow-y-auto">
      <div className="px-5 pt-3 pb-8 space-y-5">
        <EditorialHeader
          kicker="Parlor"
          title="会客厅"
          icon={<Armchair size={20} className="text-brown-light/45" strokeWidth={1.3} />}
          subtitle="给朋友一份限时邀请，由你选择的角色接待"
          focusValue={live.length}
          focusLabel="guests"
          controls={
            <button onClick={() => { setLoading(true); void refresh(); }} title="刷新" className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all">
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </button>
          }
        />

        <Expl label="会客厅是什么">
          “会客厅”是一份给朋友使用的<b>访客聊天邀请</b>，并不对应现实中的房间。角色会知道对方是受邀来访的朋友，
          TA 是与你私聊的同一个 LLM，延续自己的身份、近期经历和长期记忆。访客谈话中确实发生的内容，也会回到 TA 的同一份记忆中。
          邀请码单次使用并限时有效；若连续10分钟没有新消息，本次谈话会自然结束。
        </Expl>

        {err && <div className="text-[11.5px] text-red-500/80 bg-red-500/5 border border-red-500/15 rounded-xl px-3 py-2">{err}</div>}

        {/* ── 开门/关门 ── */}
        <article className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm px-4 py-4 space-y-3">
          <div className="flex items-center gap-2">
            {enabled ? <DoorOpen size={16} className="text-accent" /> : <DoorClosed size={16} className="text-brown-light/40" />}
            <span className="font-serif text-[14px] text-brown/90">{enabled ? `访客邀请已开启 · ${cfg?.roleName || cfg?.aiId}` : '访客邀请暂未开启'}</span>
            {enabled && cfg && <span className="ml-auto text-[10px] text-brown-light/40">{cfg.channelHost} · {cfg.model}</span>}
          </div>

          <button type="button" role="switch" aria-checked={enabled} onClick={() => void (enabled ? doClose() : doOpen())} disabled={busy}
            className={`w-full flex items-center justify-between rounded-2xl border px-3.5 py-3 transition-all disabled:opacity-50 ${enabled ? 'bg-accent/10 border-accent/30' : 'bg-black/[0.02] dark:bg-white/[0.03] border-cream-dark/30 dark:border-accent/12'}`}>
            <span className="text-left">
              <b className="block text-[12.5px] text-brown/85 dark:text-cream/85">会客厅邀请</b>
              <span className="block text-[10px] text-brown-light/45 mt-0.5">关闭后会妥善结束当前访客谈话，未使用的邀请也会暂时停用</span>
            </span>
            <span className={`relative w-11 h-6 rounded-full shrink-0 transition-colors ${enabled ? 'bg-accent' : 'bg-brown-light/20'}`}>
              <span className={`absolute left-0.5 top-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${enabled ? 'translate-x-5' : 'translate-x-0'}`} />
            </span>
          </button>

          <div className="space-y-1.5">
            <div className="text-[11px] text-brown-light/50">由谁接待访客</div>
            <div className="flex flex-wrap gap-1.5">
              {candidates.map(({ role, conn }) => (
                <button key={role.id} disabled={!conn}
                  onClick={() => setPickedAiId(role.id)}
                  title={conn ? '' : '暂未配置聊天通道，可以先前往角色卡完成设置'}
                  className={`px-2.5 py-1.5 rounded-full text-[11.5px] border transition-all inline-flex items-center gap-1.5 ${effectivePick === role.id
                    ? 'bg-brown text-cream border-brown'
                    : conn
                      ? 'bg-white/45 dark:bg-white/[0.06] text-brown-light/70 border-cream-dark/30 dark:border-accent/15'
                      : 'bg-white/20 dark:bg-white/[0.03] text-brown-light/30 border-cream-dark/20 dark:border-accent/8'}`}>
                  <RoleAvatar name={role.name || role.id} color={role.color} avatar={role.avatar || role.avatarUrl} size={20} />
                  <span>{role.name || role.id}{!conn && ' ·待配置'}</span>
                </button>
              ))}
            </div>
          </div>

          {enabled && <button onClick={doOpen} disabled={busy}
            className="w-full py-2 rounded-xl border border-cream-dark/40 dark:border-accent/20 text-brown-light/70 text-[12.5px] disabled:opacity-50 transition-all">
            {busy ? <Loader2 size={14} className="animate-spin inline" /> : (effectivePick !== cfg?.aiId ? '换成这位角色接待' : '刷新角色资料与近期私聊')}
          </button>}
          {enabled && effectivePick !== cfg?.aiId && (
            <p className="text-[10px] text-brown-light/40">换角色开门时，在场客人的会话会先礼貌收尾。</p>
          )}
        </article>

        {/* ── 邀请信息与设置 ── */}
        {cfg && (
          <article className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm px-4 py-4 space-y-3.5">
            <div className="flex items-center gap-2">
              <KeyRound size={15} className="text-accent-dim dark:text-accent" />
              <span className="font-serif text-[13.5px] text-brown/90">邀请信息与设置</span>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-brown-light/50 w-[64px] shrink-0">访客链接</span>
                <code className="flex-1 text-[11px] text-brown/80 dark:text-cream/80 bg-black/[0.04] dark:bg-white/[0.05] rounded-lg px-2 py-1.5 truncate">{guestUrl}</code>
                <button onClick={() => copyText('url', guestUrl)} className="p-1.5 rounded-lg text-brown-light/40 hover:text-accent transition-all">
                  {copied === 'url' ? <Check size={13} className="text-accent" /> : <Copy size={13} />}
                </button>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-brown-light/50 w-[64px] shrink-0">一次性进入码</span>
                <code className="flex-1 text-[13px] tracking-[0.12em] text-brown/90 dark:text-cream/90 bg-black/[0.04] dark:bg-white/[0.05] rounded-lg px-2 py-1.5">{cfg.password}</code>
                <button onClick={() => copyText('pwd', cfg.password)} className="p-1.5 rounded-lg text-brown-light/40 hover:text-accent transition-all">
                  {copied === 'pwd' ? <Check size={13} className="text-accent" /> : <Copy size={13} />}
                </button>
                <button onClick={() => patchConfig({ regeneratePassword: true })} disabled={busy} title="生成新的进入码（现有进入码将停止使用）"
                  className="p-1.5 rounded-lg text-brown-light/40 hover:text-accent transition-all disabled:opacity-40">
                  <RefreshCw size={13} />
                </button>
              </div>
              <button onClick={() => copyText('invite', `邀请你来进行一次访客谈话：\n${guestUrl}\n一次性进入码：${cfg.password}\n有效期：${codeTimeLabel}\n若连续10分钟没有新消息，本次谈话会自然结束。`)}
                className="w-full py-2 rounded-xl bg-accent/10 border border-accent/20 text-[11.5px] text-accent-dim dark:text-accent transition-all">
                {copied === 'invite' ? <><Check size={13} className="inline mr-1" />已复制邀请信息</> : <><Copy size={13} className="inline mr-1" />一键复制链接和进入码</>}
              </button>
              <p className="text-[9.5px] text-brown-light/40">每次成功进入后，系统会自动换成新的进入码；{codeTimeLabel}。服务器每天也会更新一次，不保存邀请码历史。</p>
            </div>

            <div className="space-y-3 pt-1">
              <div className={`rounded-xl border px-3 py-2.5 ${cfg.provider === 'claude' ? 'border-accent/35 bg-accent/[0.06]' : 'border-cream-dark/25 dark:border-accent/10'}`}>
                <div className="flex items-baseline justify-between">
                  <span className="text-[11px] text-brown-light/55">Claude · 5小时额度估算{cfg.provider === 'claude' && <b className="ml-1 text-[9px] text-accent">当前通道</b>}</span>
                  <span className="text-[12px] text-accent-dim dark:text-accent font-medium">{cfg.claudeBudgetPct}%</span>
                </div>
                <input type="range" min={0} max={100} step={0.5} value={cfg.claudeBudgetPct}
                  onChange={(e) => setCfg({ ...cfg, claudeBudgetPct: Number(e.target.value) })}
                  onMouseUp={(e) => void patchConfig({ claudeBudgetPct: Number((e.target as HTMLInputElement).value) })}
                  onTouchEnd={(e) => void patchConfig({ claudeBudgetPct: Number((e.target as HTMLInputElement).value) })}
                  className="w-full accent-[#8a7a5c] mt-1" />
              </div>
              <div className={`rounded-xl border px-3 py-2.5 ${cfg.provider === 'gpt' ? 'border-accent/35 bg-accent/[0.06]' : 'border-cream-dark/25 dark:border-accent/10'}`}>
                <div className="flex items-baseline justify-between">
                  <span className="text-[11px] text-brown-light/55">GPT · 周额度估算{cfg.provider === 'gpt' && <b className="ml-1 text-[9px] text-accent">当前通道</b>}</span>
                  <span className="text-[12px] text-accent-dim dark:text-accent font-medium">{cfg.gptBudgetPct}%</span>
                </div>
                <input type="range" min={0} max={100} step={0.5} value={cfg.gptBudgetPct}
                  onChange={(e) => setCfg({ ...cfg, gptBudgetPct: Number(e.target.value) })}
                  onMouseUp={(e) => void patchConfig({ gptBudgetPct: Number((e.target as HTMLInputElement).value) })}
                  onTouchEnd={(e) => void patchConfig({ gptBudgetPct: Number((e.target as HTMLInputElement).value) })}
                  className="w-full accent-[#8a7a5c] mt-1" />
              </div>
              <label className={`block rounded-xl border px-3 py-2.5 text-[11px] text-brown-light/55 ${cfg.provider === 'api' ? 'border-accent/35 bg-accent/[0.06]' : 'border-cream-dark/25 dark:border-accent/10'}`}>
                自定义 API · 消息数{cfg.provider === 'api' && <b className="ml-1 text-[9px] text-accent">当前通道</b>}
                <NumInput value={cfg.apiMessageLimit}
                  onNum={(v) => setCfg({ ...cfg, apiMessageLimit: v })}
                  onBlur={() => void patchConfig({ apiMessageLimit: cfg.apiMessageLimit })}
                  className="mt-1 w-full bg-white/50 dark:bg-white/[0.06] border border-cream-dark/30 dark:border-accent/15 rounded-lg px-2 py-1.5 text-[12px] text-brown/85 dark:text-cream/85" />
                <span className="block text-[9.5px] text-brown-light/40 mt-1">API 通道按本次邀请码可发送的消息条数计算，不显示虚拟百分比。</span>
              </label>
              <p className="text-[9.5px] text-brown-light/40">三个额度分别保存。订阅只按本批访客回复的用量估算，不扣主人私聊或其他活动；估算百分比与官方读数可能有差异，单条回复也可能跨过预算。账户实际余量另受聊天预留线保护。手动刷新邀请码会开启新预算，不能恢复官方账户余额。</p>
              <label className="block text-[11px] text-brown-light/55">
                当前一次性码有效期
                <select value={cfg.codeValidHours} onChange={(e) => void patchConfig({ codeValidHours: Number(e.target.value) })}
                  className="mt-1 w-full bg-white/50 dark:bg-white/[0.06] border border-cream-dark/30 dark:border-accent/15 rounded-lg px-2 py-1.5 text-[12px] text-brown/85 dark:text-cream/85">
                  <option value={0}>当天有效 · 最晚于次日自动更新</option>
                  {[0.25, 0.5, 1, 2, 4, 6, 8, 12, 18, 24].map((n) => <option key={n} value={n}>{n} 小时</option>)}
                </select>
                <span className="block text-[9.5px] text-brown-light/40 mt-1">可在0～24小时内设置；调整有效期后会生成一个新的进入码。</span>
              </label>
              {cfg.provider !== 'api' && <div>
                <div className="flex justify-between text-[10px] text-brown-light/45 mb-1"><span>当前邀请预算 · 本地用量估算</span><span>{Math.round(cfg.globalQuotaRatio * 100)}%</span></div>
                <div className="h-1.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden"><i className="block h-full rounded-full bg-accent" style={{ width: `${Math.max(0, Math.min(1, cfg.globalQuotaRatio)) * 100}%` }} /></div>
              </div>}
              <div className="flex gap-4">
                <label className="flex-1 text-[11px] text-brown-light/55">
                  同时在场客人
                  <select value={cfg.maxSessions} onChange={(e) => void patchConfig({ maxSessions: Number(e.target.value) })}
                    className="mt-1 w-full bg-white/50 dark:bg-white/[0.06] border border-cream-dark/30 dark:border-accent/15 rounded-lg px-2 py-1.5 text-[12px] text-brown/85 dark:text-cream/85">
                    {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n} 位</option>)}
                  </select>
                </label>
                <label className="flex-1 text-[11px] text-brown-light/55">
                  单条消息长度
                  <select value={cfg.guestMsgMaxChars} onChange={(e) => void patchConfig({ guestMsgMaxChars: Number(e.target.value) })}
                    className="mt-1 w-full bg-white/50 dark:bg-white/[0.06] border border-cream-dark/30 dark:border-accent/15 rounded-lg px-2 py-1.5 text-[12px] text-brown/85 dark:text-cream/85">
                    {[200, 500, 1000, 2000].map((n) => <option key={n} value={n}>{n} 字</option>)}
                  </select>
                </label>
              </div>
            </div>
          </article>
        )}

        {/* ── 现场 ── */}
        {enabled && (
          <article className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm px-4 py-4 space-y-2.5">
            <div className="flex items-center gap-2">
              <Users size={15} className="text-accent-dim dark:text-accent" />
              <span className="font-serif text-[13.5px] text-brown/90">现在在场</span>
            </div>
            {live.length === 0 ? (
              <p className="text-[11.5px] text-brown-light/45">目前还没有访客，可以将邀请链接和进入码发给朋友。</p>
            ) : live.map((g, i) => (
              <div key={i} className="flex items-center gap-2 text-[12px] text-brown/80 dark:text-cream/80">
                <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
                <b>{g.guestName}</b>
                <span className="text-brown-light/45 text-[10.5px]">{g.ipMasked} · 已进入{g.sinceMin}分钟 · 已交流{g.turns}轮</span>
              </div>
            ))}
          </article>
        )}

        {/* ── 来访日志 ── */}
        <article className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm px-4 py-4 space-y-2.5">
          <div className="flex items-center gap-2">
            <ScrollText size={15} className="text-accent-dim dark:text-accent" />
            <span className="font-serif text-[13.5px] text-brown/90">来访日志</span>
            <span className="ml-auto text-[10px] text-brown-light/40">保留最近{30}次</span>
          </div>
          {visits.length === 0 ? (
            <p className="text-[11.5px] text-brown-light/45">目前还没有来访记录。</p>
          ) : visits.map((v, i) => (
            <div key={i} className="border-t border-cream-dark/20 dark:border-accent/8 pt-2 first:border-t-0 first:pt-0">
              <button onClick={() => setOpenVisit(openVisit === i ? -1 : i)} className="w-full flex items-center gap-2 text-left">
                <span className="text-[12px] text-brown/85 dark:text-cream/85"><b>{v.guestName}</b></span>
                <span className="text-[10px] text-brown-light/45">{fmtTime(v.at)} · {v.turns}轮 · {v.endReason}</span>
                <span className="ml-auto text-brown-light/35">{openVisit === i ? <ChevronUp size={13} /> : <ChevronDown size={13} />}</span>
              </button>
              {openVisit === i && (
                <div className="mt-2 space-y-1.5 max-h-[300px] overflow-y-auto pr-1">
                  {v.memoryNote && (
                    <p className="text-[10.5px] text-accent-dim dark:text-accent bg-accent/5 rounded-lg px-2 py-1.5">已记录到角色记忆的来访事实：{v.memoryNote}</p>
                  )}
                  {v.transcript.map((m, j) => (
                    <p key={j} className={`text-[11px] leading-relaxed rounded-lg px-2 py-1 ${m.role === 'user'
                      ? 'bg-black/[0.03] dark:bg-white/[0.04] text-brown-light/70'
                      : 'bg-accent/[0.06] text-brown/80 dark:text-cream/80'}`}>
                      <b className="text-[9.5px] mr-1 opacity-60">{m.role === 'user' ? v.guestName : (cfg?.roleName || 'TA')}</b>
                      {m.content}
                    </p>
                  ))}
                </div>
              )}
            </div>
          ))}
        </article>
      </div>
    </div>
  );
}
