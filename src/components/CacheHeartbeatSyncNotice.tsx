import { useSyncExternalStore } from 'react';
import { useAppStore } from '../stores/appStore';
import { cacheHeartbeatSyncState, subscribeCacheHeartbeatSync, retryCacheHeartbeatSettings } from '../utils/cacheHeartbeatSettingsSync';

export function CacheHeartbeatSyncNotice() {
  const state = useSyncExternalStore(subscribeCacheHeartbeatSync, cacheHeartbeatSyncState, cacheHeartbeatSyncState);
  if (state === 'idle') return null;
  return <p role="status" className="mt-2 text-[10px] leading-5 text-brown-light">
    {state === 'saving' ? '正在同步心跳设置…' : state === 'saved' ? '心跳设置已同步到服务器。'
      : state === 'restored' ? '恢复操作已更新设置，旧的心跳修改已取消。请重新检查后修改。' : <>
      {state === 'conflict' ? '服务器设置已变化，本次修改尚未同步。' : '已保存在本机，服务器同步未完成。'}
      <button type="button" className="ml-1 text-accent underline" onClick={() => {
        void retryCacheHeartbeatSettings((revision, controls) => useAppStore.setState({ ...controls, cacheHeartbeatSettingsRevision: revision }));
      }}>重新读取并重试</button>
    </>}
  </p>;
}
