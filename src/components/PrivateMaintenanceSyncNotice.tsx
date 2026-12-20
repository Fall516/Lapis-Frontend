import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { TOP_NOTICE_CARD, TOP_NOTICE_TOP } from './overlaySpec';
import { useFloatingTaskOffset } from '../utils/useFloatingTaskOffset';
import { canRetryPrivateMaintenanceSync, confirmCurrentPrivateMaintenanceConnection,
  dismissPrivateMaintenanceSyncNotice, privateMaintenanceSyncNotice, privateMaintenanceSyncWillRevoke, retryPrivateMaintenanceSync,
  subscribePrivateMaintenanceSync } from '../utils/privateMaintenanceRouteSync';

export function PrivateMaintenanceSyncNotice() {
  const message = useSyncExternalStore(subscribePrivateMaintenanceSync, privateMaintenanceSyncNotice);
  const offset = useFloatingTaskOffset(message
    ? '[data-manual-window-task-notice],[data-manual-compact-task-notice],[data-backup-task-notice],[data-live-flow-notice],[data-compact-recovery-status]'
    : '');
  if (!message) return null;
  const retry = canRetryPrivateMaintenanceSync();
  return createPortal(
    <div role="status" aria-live="polite" data-private-maintenance-sync-notice data-top-notice-glass
      style={{ top: `calc(${TOP_NOTICE_TOP} + ${offset}px)` }} className={`${TOP_NOTICE_CARD} z-[2147482980]`}>
      <div className="flex min-h-[66px] flex-col">
        <div className="text-[12.5px] font-medium text-brown dark:text-[#f2ead9]">自动整理连接待确认</div>
        <p className="mt-1 text-[10.5px] leading-relaxed text-brown-light/70 break-words">{message}</p>
        <div className="mt-auto flex justify-end gap-3 pt-1 text-[10.5px]">
          <button type="button" onClick={dismissPrivateMaintenanceSyncNotice} className="py-1 text-brown-light/70">稍后处理</button>
          <button type="button" onClick={retry ? retryPrivateMaintenanceSync : confirmCurrentPrivateMaintenanceConnection} className="py-1 text-accent underline underline-offset-2">{retry ? '重试同步' : privateMaintenanceSyncWillRevoke() ? '确认停用自动整理连接' : '确认使用本机主连接'}</button>
        </div>
      </div>
    </div>, document.body,
  );
}
