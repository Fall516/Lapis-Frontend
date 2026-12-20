import { useEffect, useRef, useState } from 'react';
import { getXhsVideoAssets, uploadXhsVideo, removeXhsVideoAsset, logoutXhsAccount, type XhsVideoAsset, type XhsSettings, type XhsStatus } from '../utils/xhsActivity';

export function XhsExtendedSettings({ aiId, settings, watch, disabled, videoConfigured, save, onLogout }: {
  aiId: string; settings: XhsSettings; watch?: XhsStatus['watch']; disabled: boolean; videoConfigured?: boolean;
  save: (patch: { watch: Partial<NonNullable<XhsSettings['watch']>> }) => Promise<void>; onLogout: () => void;
}) {
  const [assets, setAssets] = useState<XhsVideoAsset[]>([]), [busy, setBusy] = useState(false), [note, setNote] = useState(''), [confirmLogout, setConfirmLogout] = useState(false);
  const live = useRef(true), operation = useRef(false), upload = useRef<AbortController | undefined>(undefined);
  useEffect(() => { live.current = true; return () => { live.current = false; upload.current?.abort(); }; }, []);
  async function perform(work: () => Promise<void>) {
    if (operation.current) return;
    operation.current = true; setBusy(true); setNote('');
    try { await work(); } catch (error) { if (live.current) setNote(error instanceof Error ? error.message : '操作未完成，请重试'); }
    finally { operation.current = false; if (live.current) setBusy(false); }
  }
  const button = 'rounded-lg bg-cream-dark/30 px-2 py-1.5';
  return <div className="space-y-3 border-t border-brown-light/15 pt-3">
    <label className="flex items-center justify-between gap-3"><span>自动检查新通知</span><input type="checkbox" aria-label="自动检查新通知" checked={settings.watch?.enabled === true} disabled={disabled || !settings.enabled || !settings.permissions.notifications} onChange={() => void save({ watch: { enabled: !settings.watch?.enabled } })} /></label>
    <p className="text-[11px] text-brown-light">同一账号由一个角色接收新通知；选 TA 会关闭其他角色的自动检查。没有新未读数时不唤醒角色，互动仍按上方权限执行。停止活动也会暂停检查，可重新开启。</p>
    {watch?.paused && settings.watch?.enabled && <button type="button" className={button} disabled={disabled || !settings.enabled || !settings.permissions.notifications} onClick={() => void save({ watch: { enabled: true } })}>恢复通知检查</button>}
    {settings.watch?.enabled && <label>检查间隔（分钟）<input aria-label="通知检查间隔" type="number" min="1" max="60" defaultValue={settings.watch.intervalMinutes} disabled={disabled} onBlur={event => { const intervalMinutes = Number(event.currentTarget.value); if (Number.isInteger(intervalMinutes) && intervalMinutes >= 1 && intervalMinutes <= 60) void save({ watch: { intervalMinutes } }); }} className="ml-2 w-16 rounded bg-cream-dark/30 p-1" /></label>}
    {watch && <p role="status">通知检查：{watch.paused ? `已暂停${watch.error ? `：${watch.error}` : ''}` : watch.error || (watch.lastCheckedAt ? new Date(watch.lastCheckedAt).toLocaleString() : '等待首次检查')}{watch.lastCounts && `；评论和@ ${watch.lastCounts.mentions}，赞和收藏 ${watch.lastCounts.likes}，新增关注 ${watch.lastCounts.connections}`}</p>}
    <div className="space-y-2"><p>视频素材</p><p className="text-[11px] text-brown-light">上传给当前角色使用，上传本身不会发帖。支持100MB以内MP4/MOV，全部素材共500MB。删除素材不会删除已发布笔记。</p>
      {!videoConfigured && <p role="status">视频存储尚未就绪，暂时不能上传。</p>}
      <input aria-label="上传小红书视频" type="file" accept="video/mp4,video/quicktime,.mp4,.mov" disabled={disabled || busy || !videoConfigured || !settings.enabled || !settings.permissions.publish} onChange={event => {
        const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (!file) return;
        void perform(async () => { const controller = new AbortController(); upload.current = controller; const asset = await uploadXhsVideo(aiId, file, controller.signal); if (live.current) { setAssets(previous => [...previous.filter(item => item.id !== asset.id), asset]); setNote('视频已上传，可以在聊天中告诉 TA 要发布哪个视频。'); } });
      }} />
      <button type="button" className={button} disabled={disabled || busy} onClick={() => void perform(async () => { const items = await getXhsVideoAssets(aiId); if (live.current) setAssets(items); })}>读取已上传视频</button>
      {assets.map(asset => <div key={asset.id} className="flex items-center justify-between gap-2"><span>{asset.name} · {(asset.bytes / 1048576).toFixed(1)}MB</span><button type="button" className={button} disabled={busy} onClick={() => void perform(async () => { await removeXhsVideoAsset(aiId, asset.id); if (live.current) setAssets(previous => previous.filter(item => item.id !== asset.id)); })}>删除素材</button></div>)}
    </div>
    <p className="text-[11px] text-brown-light">可以在聊天里指定1小时至14天后的时间发布。提交成功的定时笔记由小红书执行，停止这里的活动不会撤回定时发布。</p>
    {!confirmLogout ? <button type="button" className={button} disabled={disabled || busy} onClick={() => setConfirmLogout(true)}>退出小红书账号</button> : <div className="space-y-2"><p>所有角色共用这个云端账号。退出会停止全部小红书活动和通知检查，之后需要重新扫码。</p><button type="button" className={button} disabled={busy} onClick={() => void perform(async () => { await logoutXhsAccount(); if (live.current) { setConfirmLogout(false); setNote('已退出，请重新扫码登录。'); onLogout(); } })}>确认退出账号</button><button type="button" className={button} disabled={busy} onClick={() => setConfirmLogout(false)}>取消</button></div>}
    {busy && <p role="status">正在处理…</p>}{note && <p role="status">{note}</p>}
  </div>;
}
