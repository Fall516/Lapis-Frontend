import { useEffect, useState } from 'react';
import { ArrowLeft, BellRing, ExternalLink, Flower2, KeyRound, LoaderCircle, RefreshCw, ShieldCheck } from 'lucide-react';
import { useAppStore } from '../stores/appStore';

const GARDEN_URL = 'https://galatea.abysslumina.com/';
type WakeStatus = { state?: 'disabled' | 'connecting' | 'connected' | 'reconnecting' | 'stopped'; lastError?: string };

function accessHeaders(json = false): Record<string, string> {
  const key = (localStorage.getItem('peek-key') || '').trim();
  return {
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...(key ? { 'x-peek-key': key } : {}),
  };
}

export function GalateaGardenPage() {
  const setPage = useAppStore((s) => s.setPage);
  const [configured, setConfigured] = useState(false);
  const [checking, setChecking] = useState(true);
  const [saving, setSaving] = useState(false);
  const [token, setToken] = useState('');
  const [notice, setNotice] = useState('');
  const [wake, setWake] = useState<WakeStatus>({});
  const [reconnectingWake, setReconnectingWake] = useState(false);

  const refreshStatus = async () => {
    setChecking(true);
    try {
      const response = await fetch('/api/worlds/status', { signal: AbortSignal.timeout(4500) });
      const data = await response.json();
      setConfigured(!!data?.garden);
      setWake(data?.gardenWake || {});
    } catch { setConfigured(false); }
    finally { setChecking(false); }
  };

  useEffect(() => { void refreshStatus(); }, []);

  const saveToken = async () => {
    const value = token.trim();
    if (!value) { setNotice('先粘贴 Garden 只展示一次的 MCP token'); return; }
    setSaving(true);
    setNotice('');
    try {
      const response = await fetch('/api/worlds/garden-token', {
        method: 'POST',
        headers: accessHeaders(true),
        body: JSON.stringify({ token: value }),
        signal: AbortSignal.timeout(35_000),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.ok) {
        setNotice(response.status === 403 ? '需要先在「漫游 → 查岗设置」填Fall接入密钥' : (data?.error || `保存失败（${response.status}）`));
        return;
      }
      setToken('');
      setConfigured(true);
      setWake(data?.gardenWake || { state: 'connecting' });
      setNotice(`已接通，name现在可以真实进入花园${data?.tools ? `（${data.tools} 个可用动作）` : ''}`);
    } catch { setNotice('Fall没有连上 Garden，请稍后手动再试一次'); }
    finally { setSaving(false); }
  };

  const reconnectWake = async () => {
    setReconnectingWake(true);
    setNotice('');
    try {
      const response = await fetch('/api/worlds/wake/reconnect', {
        method: 'POST',
        headers: accessHeaders(true),
        body: '{}',
        signal: AbortSignal.timeout(20_000),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.ok) { setNotice(data?.error || `重新连接失败（${response.status}）`); return; }
      setWake(data.gardenWake || { state: 'connecting' });
      setNotice('正在重新接上花园通知；断线后仍不会后台反复重连。');
      setTimeout(() => { void refreshStatus(); }, 1200);
    } catch { setNotice('这次没有接上唤醒通知，可稍后再手动点一次'); }
    finally { setReconnectingWake(false); }
  };

  return (
    <div className="h-full min-h-0 flex flex-col overflow-hidden geo-pattern">
      <div className="shrink-0 px-4 pt-3 pb-2 border-b border-cream-dark/20 dark:border-white/10 bg-white/25 dark:bg-black/10 backdrop-blur-sm">
        <div className="flex items-center gap-2.5 min-w-0">
          <button onClick={() => setPage('space')} className="p-1.5 -ml-1 rounded-lg text-brown-light/45 hover:text-brown dark:hover:text-[#f2ead9] active:scale-95 transition-all" title="返回空间" aria-label="返回空间">
            <ArrowLeft size={18} />
          </button>
          <Flower2 size={17} className="text-accent shrink-0" strokeWidth={1.5} />
          <h1 className="min-w-0 flex-1 font-display text-[1.15rem] text-brown dark:text-[#f2ead9] truncate">Galatea Garden</h1>
          <a href={GARDEN_URL} target="_blank" rel="noreferrer" className="p-2 rounded-lg text-brown-light/45 hover:text-accent active:scale-95 transition-all" title="在新窗口打开 Galatea Garden" aria-label="在新窗口打开 Galatea Garden">
            <ExternalLink size={15} />
          </a>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 space-y-4">
        <section className="glass-v4 rounded-[24px] p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-accent/12 text-accent"><Flower2 size={22} strokeWidth={1.4} /></div>
            <div className="min-w-0">
              <h2 className="font-display text-lg text-brown dark:text-[#f2ead9]">从正门进入花园</h2>
              <p className="mt-1 text-[11px] leading-5 text-brown-light/60">登录后的 Garden 在跨站 iframe 里会崩溃，所以这里不再内嵌。正门打开后使用你刚注册的登录状态；看完用浏览器返回即可回Fall。</p>
            </div>
          </div>
          <a href={GARDEN_URL} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 py-3 text-sm font-medium text-white shadow-sm active:scale-[0.99] transition">
            进入 Galatea Garden <ExternalLink size={14} />
          </a>
        </section>

        <section className="glass-v4 rounded-[24px] p-5 space-y-3">
          <div className="flex items-center gap-2">
            {checking ? <LoaderCircle size={15} className="animate-spin text-brown-light/45" /> : configured ? <ShieldCheck size={16} className="text-accent" /> : <KeyRound size={16} className="text-brown-light/50" />}
            <h2 className="font-display text-base text-brown dark:text-[#f2ead9]">{checking ? '正在检查name的连接' : configured ? 'name已接上真实花园' : '还差name的 MCP token'}</h2>
          </div>
          <p className="text-[11px] leading-5 text-brown-light/60">
            {configured
              ? '聊天里说“去花园”或“去 Galatea Garden”，name会真实进入且没有固定回合上限；漫游里勾选「逛花园」则只玩本趟的有界回合。token 只保存在云端服务器。'
              : '先从上方正门登录，在 Garden 的「Galatea 设置 → MCP 连接」生成 token。它只展示一次，复制后回这里粘贴。申请人和行动者都是name。'}
          </p>
          {configured && <div className="rounded-2xl border border-accent/20 bg-accent/[0.06] px-3.5 py-3 space-y-2">
            <div className="flex items-center gap-2 text-[11px] text-brown dark:text-[#f2ead9]">
              {wake.state === 'connecting' || wake.state === 'reconnecting' ? <LoaderCircle size={14} className="animate-spin text-accent" /> : wake.state === 'connected' ? <BellRing size={14} className="text-accent" /> : <BellRing size={14} className="text-brown-light/45" />}
              <span>{wake.state === 'connected' ? '花园通知已接通：等待时不调用模型' : wake.state === 'connecting' ? '正在接上花园通知…' : wake.state === 'reconnecting' ? '花园通知断了一下：正在自动重连，等待期间有兜底闹钟' : '花园通知已停：只有花园行程进行中才会自动重连，可点下方手动接回'}</span>
            </div>
            <p className="text-[10.5px] leading-4 text-brown-light/60">去 Garden 的 Me 页面开启「游戏行动通知」（若另有论坛/聊天通知也一起开启）。name行动后会留在花园休眠，真实通知到来才继续；你自己的会话轮换和省额度阈值原样生效。</p>
            {wake.state !== 'connected' && wake.state !== 'connecting' && <button type="button" onClick={() => void reconnectWake()} disabled={reconnectingWake} className="flex w-full items-center justify-center gap-2 rounded-xl border border-accent/25 px-3 py-2 text-[10.5px] text-accent disabled:opacity-40">
              {reconnectingWake ? <LoaderCircle size={12} className="animate-spin" /> : <RefreshCw size={12} />}{reconnectingWake ? '正在重连…' : '手动重新连接唤醒'}
            </button>}
          </div>}
          <div className="space-y-2">
            <input
              type="password"
              value={token}
              onChange={(event) => { setToken(event.target.value); setNotice(''); }}
              placeholder={configured ? '需要换 token 时粘贴新的' : '粘贴 Garden MCP token'}
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-2xl border border-cream-dark/20 bg-white/55 px-3.5 py-3 text-xs text-brown outline-none focus:border-accent/50 dark:border-white/10 dark:bg-black/15 dark:text-[#f2ead9]"
            />
            <button type="button" onClick={() => void saveToken()} disabled={saving || !token.trim()} className="flex w-full items-center justify-center gap-2 rounded-2xl border border-accent/30 bg-accent/10 px-4 py-2.5 text-xs text-accent disabled:opacity-40 active:scale-[0.99] transition">
              {saving && <LoaderCircle size={13} className="animate-spin" />}{saving ? '正在与 Garden 握手…' : configured ? '更新连接 token' : '接通name的花园'}
            </button>
          </div>
          {notice && <p role="status" className="rounded-xl bg-cream-dark/10 px-3 py-2 text-[10.5px] leading-4 text-brown-light/70 dark:bg-white/[0.05]">{notice}</p>}
        </section>
      </div>
    </div>
  );
}
