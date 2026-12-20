import { useEffect, useRef, useState } from 'react';
import { LockKeyhole, RefreshCw } from 'lucide-react';
import { copyText } from '../utils/clipboard';
import { ROAM_QUIET_DETAILS, ROAM_QUIET_SUMMARY } from './roamSettingsLayout';
import { getAppAccessKey } from '../utils/appKey';
import { screenLockCapabilityLine, screenLockJson, type ScreenLockStatus } from '../utils/screenLock';

export function ScreenLockSettings({ aiId }: { aiId: string }) {
  const [loaded, setLoaded] = useState<{ aiId: string; status: ScreenLockStatus } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const current = useRef(aiId); current.current = aiId;
  const status = loaded?.aiId === aiId ? loaded.status : null;
  const origin = window.location.protocol === 'https:' ? window.location.origin : 'https://app.example.com';
  const refresh = async () => {
    try {
      const result = await screenLockJson<ScreenLockStatus>(`status?aiId=${encodeURIComponent(aiId)}`);
      if (current.current === aiId) setLoaded({ aiId, status: result });
    } catch { if (current.current === aiId) setNote('暂时连不上锁屏服务，请检查接入密钥或稍后刷新。'); }
  };
  useEffect(() => { setNote(''); setBusy(false); void refresh(); }, [aiId]); // eslint-disable-line react-hooks/exhaustive-deps
  const requests = Array.isArray(status?.requests) ? status.requests : [];
  const waiting = requests.some(r => ['pending', 'issued'].includes(r.state) && Date.now() - r.requestedAt < 12 * 60_000);
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, 5000);
    return () => window.clearInterval(timer);
  }, [aiId, waiting]); // eslint-disable-line react-hooks/exhaustive-deps
  const change = async (path: string, body: unknown, method = 'POST') => {
    setBusy(true); setNote('');
    try {
      await screenLockJson(path, body, method);
      if (current.current === aiId) await refresh();
    } catch (e) { if (current.current === aiId) setNote(e instanceof Error ? e.message : '操作未完成'); }
    finally { if (current.current === aiId) setBusy(false); }
  };
  const testLock = async () => {
    setBusy(true); setNote('');
    try {
      const line = await screenLockCapabilityLine(aiId);
      const ticket = line.match(/\[锁屏:([a-f0-9-]{36})\|/)?.[1];
      if (!ticket) throw new Error('请先开启当前角色的锁屏权限。');
      const result = await screenLockJson<{ message: string }>('request', { aiId, ticket, reason: '这是你手动发起的锁屏测试', source: 'test' });
      if (current.current === aiId) { setNote(result.message); await refresh(); }
    } catch (e) { if (current.current === aiId) setNote(e instanceof Error ? e.message : '测试未完成'); }
    finally { if (current.current === aiId) setBusy(false); }
  };
  const copy = async (value: string) => { setNote(value && await copyText(value) ? '已复制' : '没有可复制的内容，请先设置接入密钥'); };
  return <section className="space-y-1.5 pt-0.5" aria-label="角色锁屏">
    <div className="flex items-center justify-between gap-3">
      <h3 className="min-w-0 flex items-center gap-1.5 text-[12px] text-brown/80"><LockKeyhole size={12} className="shrink-0 text-brown-light/50" aria-hidden="true" />让 TA 锁住手机</h3>
      <button type="button" role="switch" aria-label="允许当前角色锁屏" aria-checked={status?.enabled === true}
        disabled={!status || busy || (!status.enabled && !status.configured)}
        className={`shrink-0 w-9 h-5 rounded-full relative transition-colors disabled:opacity-40 ${status?.enabled ? 'bg-accent' : 'bg-brown-light/25'}`}
        onClick={() => void change('policy', { aiId, enabled: !status?.enabled }, 'PUT')}>
        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${status?.enabled ? 'left-[18px]' : 'left-0.5'}`} />
      </button>
    </div>
    {status && !status.configured && <p className="text-[10px] leading-relaxed text-brown-light/60">服务器尚未配置查岗用的收发邮箱，配置好后可复用。</p>}
    <details className={`${ROAM_QUIET_DETAILS} text-xs leading-relaxed`}>
      <summary className={ROAM_QUIET_SUMMARY}>第一次用：连接手机与使用说明</summary>
      <div className="space-y-3 pt-2 opacity-80">
        <p>聊天和漫游都可以 · iPhone 快捷指令</p>
        <button type="button" aria-label="刷新锁屏状态" className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] bg-accent/10 text-accent" onClick={() => void refresh()}><RefreshCw size={12} />刷新锁屏状态</button>
        <p>开启后，TA 可以自己决定什么时候锁定你的 iPhone，不限夜间，也不需要先查岗。你可以随时关掉权限；已经被手机领取的指令无法撤回。解锁仍使用你原来的 Face ID 或密码。</p>
        <p>网页本身不能锁定 iPhone。请在手机做一次下面的快捷指令与邮件自动化；只配置你想被锁屏的那一台手机。电脑和网页关闭后，云端邮件仍可触发。</p>
        <ol className="list-decimal pl-5 space-y-2">
          <li>新建普通快捷指令，命名「Fall锁屏」。用「获取文本」读取快捷指令输入，再用「匹配文本」提取 <code className="break-all">[a-f0-9-]&#123;36&#125;</code>；只有匹配数量等于 1 才继续，否则「停止此快捷指令」。取第一项，设变量「请求编号」。请确认取的是匹配结果的第一项。</li>
          <li>添加「获取 URL 内容」，地址用下方“领取地址”，方法 POST，请求体 JSON：<code>requestId</code> 选择「请求编号」变量。添加请求头 <code>x-app-key</code>，值粘贴下方复制的接入密钥。</li>
          <li>从刚才 URL 请求结果「获取词典值」，键填 <code>lock</code>。添加「如果」，只有这个值为布尔“真”时，依次执行：「显示通知」（正文可取响应里的 <code>reason</code>）→「锁定屏幕」→「获取 URL 内容」（下方“回执地址”，POST，仍用相同请求头和 JSON 的 <code>requestId</code>）。其他分支直接停止。不要用会等你点击的「显示提醒」。</li>
          <li>新建「电子邮件」个人自动化：选择查岗接收邮箱，主题包含「Fall锁屏」，选「立即运行」。动作先取收到邮件的“正文”（里面只有请求编号），再「运行快捷指令」选择「Fall锁屏」，把正文作为输入。不要把整封邮件对象或主题当请求编号。</li>
          <li>第一次需要允许快捷指令联网、通知等权限。完成后点下面的“发送一次锁屏测试”，手机会真的锁屏。回到这里刷新，核对领取与运行回执。</li>
        </ol>
        <div className="flex flex-wrap gap-2">
          <button className="rounded-lg border px-3 py-3" onClick={() => void copy(`${origin}/api/screen-lock/claim`)}>复制领取地址</button>
          <button className="rounded-lg border px-3 py-3" onClick={() => void copy(`${origin}/api/screen-lock/receipt`)}>复制回执地址</button>
          <button className="rounded-lg border px-3 py-3" onClick={() => void copy(getAppAccessKey())}>复制接入密钥</button>
        </div>
        <p>密钥只填在自己手机的请求头里，勿分享快捷指令或密钥。邮件延迟超过 2 分钟，请求就过期；旧邮件、重复领取都不会再次锁屏。网络中断或 iOS 暂停自动化可能没有回执，页面不会把“已发邮件”写成“锁屏成功”。</p>
        <p>这是角色主动锁屏，不自动增加 App 打开/关闭巡检或宽限计时。</p>
        <p>Apple 官方说明：<a className="underline" href="https://support.apple.com/guide/shortcuts/apd602971e63/ios" target="_blank" rel="noreferrer">允许个人自动化自动运行</a>。</p>
        <button disabled={!status?.enabled || busy} className="rounded-lg border px-3 py-3 disabled:opacity-40" onClick={() => void testLock()}>发送一次锁屏测试（会真的锁屏）</button>
      </div>
    </details>
    {!!requests.length && <div className="space-y-2 text-xs">
      <p className="font-medium">最近回执</p>
      {requests.slice(0, 3).map(r => <div key={r.id} className="rounded-lg bg-brown/5 dark:bg-cream/5 p-3"><p>{r.message}</p><p className="opacity-60 mt-1">{new Date(r.requestedAt).toLocaleString()} · {r.reason}</p></div>)}
      {requests.some(r => r.state === 'pending') && <button disabled={busy} className="rounded-lg border px-3 py-3" onClick={() => void change('cancel', { aiId })}>取消尚未领取的请求</button>}
    </div>}
    {note && <p role="status" className="text-xs">{note}</p>}
  </section>;
}
