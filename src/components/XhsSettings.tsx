import { useEffect, useRef, useState } from 'react';
import { XhsExtendedSettings } from './XhsExtendedSettings';
import { XhsTutorial } from './XhsTutorial';
import { BookOpen, ChevronDown } from 'lucide-react';
import { getXhsStatus, saveXhsSettings, getXhsLoginStatus, requestXhsLoginQr, stopXhsActivity,
  type XhsStatus, type XhsPermissions } from '../utils/xhsActivity';

type Props = { aiId: string; onEnabledChange?: (aiId: string, enabled: boolean) => void };
const PERMISSIONS: Array<[keyof XhsPermissions, string]> = [
  ['browse', '浏览与搜索'], ['like', '点赞'], ['favorite', '收藏'], ['comment', '评论'], ['publish', '发布笔记'],
  ['notifications', '通知读取与处理'], ['products', '发布时关联商品'],
];
// Only explicit units or a timestamp with a timezone establish a reliable deadline.
function qrDeadline(timeout?: string): number | null {
  if (!timeout) return null;
  const value = timeout.trim();
  if (/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    const time = Date.parse(value); return Number.isFinite(time) ? time : null;
  }
  const duration = /^(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s)?$/.exec(value);
  if (!duration || !duration.slice(1).some(Boolean)) return null;
  const ms = (Number(duration[1] || 0) * 3600 + Number(duration[2] || 0) * 60 + Number(duration[3] || 0)) * 1000;
  return Number.isFinite(ms) && ms > 0 ? Date.now() + ms : null;
}

/** A role change unmounts the old authority and all pending UI continuations. */
export function XhsSettings(props: Props) { return <XhsSettingsPanel key={props.aiId} {...props} />; }

function XhsSettingsPanel({ aiId, onEnabledChange }: Props) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<XhsStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [authNote, setAuthNote] = useState('尚未检查登录');
  const [qr, setQr] = useState<{ image: string; expiresAt: number | null } | null>(null);
  const [qrBusy, setQrBusy] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [authPaused, setAuthPaused] = useState(false);
  const alive = useRef(true), mutation = useRef(false), statusVersion = useRef(0), authVersion = useRef(0), loginVersion = useRef(0);
  const authInFlight = useRef(false), qrInFlight = useRef(false);
  const qrAbort = useRef<AbortController | null>(null), loginAbort = useRef<AbortController | null>(null);
  const callback = useRef(onEnabledChange); callback.current = onEnabledChange;
  function cancelAuth() {
    authVersion.current++; loginVersion.current++;
    qrAbort.current?.abort(); loginAbort.current?.abort();
    qrInFlight.current = false; authInFlight.current = false;
    if (alive.current) { setQrBusy(false); setLoginBusy(false); setAuthPaused(true); }
  }

  async function refresh() {
    if (mutation.current) return;
    const version = ++statusVersion.current;
    setLoading(true); setError('');
    try {
      const next = await getXhsStatus(aiId);
      if (alive.current && version === statusVersion.current) setStatus(next);
    } catch { if (alive.current && version === statusVersion.current) setError('读取失败，请重试。'); }
    finally { if (alive.current && version === statusVersion.current) setLoading(false); }
  }
  useEffect(() => {
    alive.current = true; void refresh();
    const hidden = () => { if (document.hidden) cancelAuth(); };
    document.addEventListener('visibilitychange', hidden);
    return () => {
      alive.current = false; statusVersion.current++; cancelAuth();
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [aiId]);

  async function save(patch: Parameters<typeof saveXhsSettings>[1]) {
    if (!status || mutation.current) return;
    mutation.current = true; const version = ++statusVersion.current;
    setBusy(true); setError('');
    try {
      const settings = await saveXhsSettings(aiId, patch);
      if (!alive.current || version !== statusVersion.current) return;
      setStatus(previous => previous ? { ...previous, settings, ...(patch.watch?.enabled === true ? { watch: { ...previous.watch, paused: false } } : {}) } : previous);
      callback.current?.(aiId, settings.enabled);
    } catch { if (alive.current && version === statusVersion.current) setError('保存失败，仍显示上次确认的设置；可以重试。'); }
    finally { if (alive.current && version === statusVersion.current) { mutation.current = false; setBusy(false); } }
  }
  async function stop() {
    if (mutation.current) return;
    const originalSession = status?.session;
    const intent = originalSession?.id ? { startedAt: originalSession.startedAt } : {};
    mutation.current = true; const version = ++statusVersion.current;
    setBusy(true); setLoading(false); setError('');
    try {
      const result = await stopXhsActivity(aiId, intent);
      if (alive.current && version === statusVersion.current) setStatus(previous => previous && previous.session?.id === originalSession?.id
        ? { ...previous, session: result.session, ...(result.stopped === false ? {} : { watch: { ...previous.watch, paused: true } }) } : previous);
    } catch (error) { if (alive.current && version === statusVersion.current) setError(error instanceof Error ? error.message : '停止尚未确认，请刷新当前活动后重试。'); }
    finally { if (alive.current && version === statusVersion.current) { mutation.current = false; setBusy(false); } }
  }
  async function showQr() {
    if (qrInFlight.current) return;
    cancelAuth();
    qrInFlight.current = true;
    const version = ++authVersion.current;
    setQrBusy(true); setAuthNote('正在获取二维码…');
    try {
      const controller = new AbortController(); qrAbort.current = controller;
      const result = await requestXhsLoginQr(controller.signal);
      if (!alive.current || version !== authVersion.current) return;
      if (result.isLoggedIn) { setQr(null); setAuthNote('已登录'); return; }
      // A remote URL, SVG, or HTML is never accepted as a login image.
      if (!/^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(result.image || '')) throw new Error('invalid-qr');
      const expiresAt = qrDeadline(result.timeout);
      setQr({ image: result.image, expiresAt });
      setAuthPaused(false);
      setAuthNote(expiresAt ? '请用小红书扫码；二维码到期后自动更新。' : '请用小红书扫码；有效期未知，失效时请手动刷新二维码。');
    } catch { if (alive.current && version === authVersion.current) { setQr(null); setAuthNote('二维码获取失败，请重试。'); } }
    finally { if (version === authVersion.current) { qrInFlight.current = false; if (alive.current) setQrBusy(false); } }
  }
  async function checkLogin(): Promise<boolean | null> {
    if (authInFlight.current || qrInFlight.current) return null;
    authInFlight.current = true;
    const version = authVersion.current, check = ++loginVersion.current;
    setLoginBusy(true);
    setAuthNote('正在检查登录…共享云端浏览器可能需要排队，请等待回执。');
    try {
      const controller = new AbortController(); loginAbort.current = controller;
      const result = await getXhsLoginStatus(controller.signal);
      if (!alive.current || version !== authVersion.current || check !== loginVersion.current) return null;
      if (typeof result.loggedIn !== 'boolean') throw new Error('unconfirmed-login');
      if (result.loggedIn) { authVersion.current++; setQr(null); setAuthNote('已登录'); }
      else setAuthNote('尚未登录，请扫码后确认。');
      setAuthPaused(false);
      return result.loggedIn;
    } catch {
      if (alive.current && version === authVersion.current && check === loginVersion.current) {
        setAuthPaused(true);
        setAuthNote('登录状态未确认，可手动重试检查。');
      }
      return null;
    }
    finally { if (check === loginVersion.current) { authInFlight.current = false; if (alive.current) setLoginBusy(false); } }
  }
  useEffect(() => {
    if (!open || !qr || authPaused) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (document.hidden || authInFlight.current || qrInFlight.current) {
        if (!cancelled) timer = setTimeout(() => { void poll(); }, 10_000);
        return;
      }
      const version = authVersion.current;
      const loggedIn = await checkLogin();
      // Finish the login check before replacing an expired QR: a successful scan wins.
      // A failed/aborted check does not prove logout and must not issue another QR.
      if (cancelled || loggedIn !== false) return;
      if (version !== authVersion.current) { timer = setTimeout(() => { void poll(); }, 10_000); return; }
      if (!document.hidden && !authInFlight.current && !qrInFlight.current && qr.expiresAt !== null && Date.now() >= qr.expiresAt) await showQr();
      if (!cancelled) timer = setTimeout(() => { void poll(); }, 10_000);
    };
    timer = setTimeout(() => { void poll(); }, 10_000);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [open, qr, authPaused]);

  const session = status?.session;
  const active = !!session && session.state !== 'stopped';
  const stateText = { running: '进行中', waiting: '等待中', paused: '已暂停', stopped: '已停止' };
  const toggleOpen = () => {
    if (open) {
      cancelAuth(); setQr(null);
    }
    setOpen(value => !value);
  };
  return <section data-xhs-settings className="col-span-3 space-y-1.5 pt-0.5 text-xs text-brown dark:text-[#e8e2d8]">
    <div className="flex items-center justify-between gap-3">
      <button type="button" aria-label="小红书设置" aria-expanded={open} onClick={toggleOpen} className="flex min-w-0 items-center gap-1.5 text-left text-[12px] text-brown/80">
        <BookOpen size={12} className="shrink-0 text-brown-light/50" />小红书
        <ChevronDown size={12} className={`shrink-0 text-brown-light/50 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      <button type="button" role="switch" aria-label="允许 TA 使用小红书" aria-checked={status?.settings.enabled === true}
        disabled={!status || loading || busy || (!status.configured && !status.settings.enabled)}
        onClick={() => void save({ enabled: !status?.settings.enabled })}
        className={`shrink-0 w-9 h-5 rounded-full relative transition-colors disabled:opacity-50 ${status?.settings.enabled ? 'bg-accent' : 'bg-brown-light/25'}`}>
        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${status?.settings.enabled ? 'left-[18px]' : 'left-0.5'}`} />
      </button>
    </div>
    {!open && error && <p role="alert" className="text-[10px] text-maple">{error} <button type="button" onClick={() => void refresh()} className="underline">重试</button></p>}
    {open && <div className="mt-3 space-y-3">
      <p className="text-[11px] leading-relaxed text-brown-light">通过第三方非官方服务接入，默认只读。点赞、收藏、评论和发布会代表你的小红书账号操作；私聊也必须遵守这里的权限。</p>
      <XhsTutorial notificationPaused={status?.watch?.paused === true} />
      <p role="status">云端服务：{loading ? '读取中' : status ? status.configured ? '已配置' : '未配置' : '状态未知'}</p>
      <fieldset disabled={!status || loading || busy} className="space-y-2"><legend className="mb-2">账号操作权限</legend>
        {PERMISSIONS.map(([key, label]) => <label key={key} className="flex items-center justify-between gap-3"><span>{label}</span><input type="checkbox" aria-label={label} checked={status?.settings.permissions[key] === true} onChange={() => void save({ permissions: { [key]: !status?.settings.permissions[key] } })} /></label>)}
      </fieldset>
      <p className="text-[11px] text-brown-light">通知列表会标记对应分区已读；回复通知仍需评论权限，给通知里的评论点赞仍需点赞权限。关联商品仅适用于已开通商品功能的账号。</p>
      <p role="status">活动：{session ? `${stateText[session.state] || '状态未知'} · 第 ${session.step} 步` : '暂无活动'}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || loading} onClick={() => void refresh()} className="rounded-lg bg-cream-dark/30 px-2 py-1.5">刷新状态</button>
        <button type="button" disabled={!active || busy} onClick={() => void stop()} className="rounded-lg bg-cream-dark/30 px-2 py-1.5">停止活动</button>
        <button type="button" disabled={!status?.configured || qrBusy} onClick={() => void showQr()} className="rounded-lg bg-cream-dark/30 px-2 py-1.5">{qr ? '刷新二维码' : '扫码登录'}</button>
        <button type="button" disabled={!status?.configured || loginBusy || qrBusy} onClick={() => void checkLogin()} className="rounded-lg bg-cream-dark/30 px-2 py-1.5">检查登录</button>
      </div>
      {error && <p role="alert" className="text-maple">{error}</p>}
      <p role="status">{authNote}</p>
      {qr && <div><img src={qr.image} alt="小红书登录二维码" className="mx-auto h-48 w-48 rounded-lg bg-white object-contain" /><p className="mt-1 text-center text-[10px] text-brown-light">只在二维码展示期间检查登录；确认登录后停止刷新。{qr.expiresAt === null && '有效期未知，失效时请手动刷新。'}</p></div>}
      {status && <XhsExtendedSettings aiId={aiId} settings={status.settings} watch={status.watch} videoConfigured={status.videoConfigured} disabled={busy || loading || !status.configured} save={save} onLogout={() => { cancelAuth(); setQr(null); setAuthNote('已退出，请扫码登录'); void refresh(); }} />}
    </div>}
  </section>;
}
