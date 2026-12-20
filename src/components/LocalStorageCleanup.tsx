import { useEffect, useState } from 'react';
import { useAppStore } from '../stores/appStore';
import { clearLocalPageCaches, inspectLocalPageCaches } from '../utils/localCacheCleanup';
import { localStorageUsageApprox } from '../utils/storageFailure';
import { formatBytes } from '../utils/storagePersist';
import { readSettingsSaveStatus, SETTINGS_SAVE_EVENT } from '../utils/settingsArchiveGuard';
import { breakdownSettingsArchive, fieldLabel, groupLocalStorageUsage } from '../utils/settingsArchiveBreakdown';

// 1024·F11②：占用最多的几类（字符×2≈字节）；主档再拆出最大的两个字段。
function describeUsage(): string {
  const usage = groupLocalStorageUsage(localStorage);
  const archive = breakdownSettingsArchive(localStorage.getItem('fall-app'));
  return usage.groups.slice(0, 4).map((g) => {
    const inner = g.id === 'xa' && archive
      ? `（${archive.fields.slice(0, 2).map(f => `${fieldLabel(f.key)} ${formatBytes(f.chars * 2)}`).join('、')}）` : '';
    return `${g.label} ${formatBytes(g.chars * 2)}${g.count > 1 ? `·${g.count}项` : ''}${inner}`;
  }).join(' · ');
}

export function LocalStorageCleanup({ onClean, failedArea }: { onClean?: () => void; failedArea?: string }) {
  const roles = useAppStore(s => s.roles);
  const [usage, setUsage] = useState<number | null>(null);
  const [reclaimable, setReclaimable] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [largest, setLargest] = useState('');
  const [saveStatus, setSaveStatus] = useState(readSettingsSaveStatus);
  useEffect(() => {
    const update = () => setSaveStatus(readSettingsSaveStatus());
    window.addEventListener(SETTINGS_SAVE_EVENT, update);
    update();
    return () => window.removeEventListener(SETTINGS_SAVE_EVENT, update);
  }, []);
  const refresh = () => {
    setUsage(localStorageUsageApprox()?.bytes ?? null);
    try { setReclaimable(inspectLocalPageCaches(localStorage, roles.map(r => r.id)).reduce((sum, row) => sum + row.bytes, 0)); }
    catch { setReclaimable(null); }
  };
  useEffect(refresh, [roles]);
  // 分解要解析整份主档（满盘时约 4MB）：只在挂载与清理后算，不随每次角色变化重算。
  const refreshLargest = () => { try { setLargest(describeUsage()); } catch { setLargest(''); } };
  useEffect(refreshLargest, []);
  const clean = () => {
    try {
      const result = clearLocalPageCaches(localStorage, roles.map(r => r.id));
      setNote(!result.ok
        ? `清理未完成，已释放约 ${formatBytes(result.freedBytes)}。请稍后重试。`
        : result.removedKeys > 0
          ? `已释放约 ${formatBytes(result.freedBytes)}。请重新保存刚才失败的改动。`
          : '没有可清理的页面缓存。未删除任何用户内容。');
    } catch { setNote('浏览器暂时不允许访问设置档案区，请稍后重试。'); }
    refresh();
    refreshLargest();
    onClean?.();
  };
  return <div className="space-y-2 text-[11px] leading-relaxed" data-storage-cleanup>
    <p>设置档案区已用 {formatBytes(usage ?? -1)} · 可清理约 {formatBytes(reclaimable ?? -1)}</p>
    {largest && <p data-storage-largest>占用最多：{largest}</p>}
    <p role="status" data-settings-save-status={saveStatus.state}>{saveStatus.state === 'fallback'
      ? '设置主档已保存到本机备用存储，并已核验；重新打开后会恢复这份设置。'
      : saveStatus.state === 'pending' ? '正在保存设置，请稍候…'
        : saveStatus.state === 'failed' ? '设置尚未保存成功，请保留当前页面并重试。'
          : saveStatus.state === 'local' ? '设置主档已保存。' : '空间不足时会尝试保存到本机备用存储，结果会显示在这里。'}</p>
    {failedArea && <p role="status">上面的失败提示针对{failedArea}；设置主档的保存结果不代表它已保存成功。清理后请重试刚才失败的操作。</p>}
    <p>只清可从云端重新下载的页面缓存和额度显示快照；聊天、设置、底图、漫游进度、真实用量账和待发送内容都保留。清理后离线页面可能需要联网重新加载，额度读数需重新联网获取。</p>
    <div className="flex gap-3">
      <button type="button" onClick={clean} disabled={reclaimable === null || reclaimable === 0} className="rounded-xl bg-accent/12 px-3 py-2 text-accent disabled:opacity-50">清理可再生页面缓存</button>
      <button type="button" onClick={refresh} className="px-2 py-2">刷新用量</button>
      <button type="button" disabled={saveStatus.state === 'pending'} onClick={() => {
        try { useAppStore.setState({}); } catch { setNote('暂时无法保存设置，请稍后重试。'); }
      }} className="px-2 py-2 disabled:opacity-50">重试保存设置</button>
    </div>
    {reclaimable === 0 && <p>没有可清理的页面缓存。</p>}
    {reclaimable === null && <p>暂时无法读取缓存用量。</p>}
    {note && <p role="status">{note}</p>}
  </div>;
}
