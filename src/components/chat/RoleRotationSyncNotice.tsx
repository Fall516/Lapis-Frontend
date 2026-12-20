import { useEffect, useState } from 'react';
import { roleRotationSyncState, roleSessionAuthoritiesCurrent, subscribeRoleRotationSync, subscribeRoleSessionAuthoritiesCurrent, syncRoleRotationSettings } from '../../utils/roleRotationSettingsSync';
import type { ClaudeRotationProfileRole } from '../../utils/claudeRotationProfiles';

export function RoleRotationSyncNotice({ role, legacyCli }: { role: ClaudeRotationProfileRole & { id: string }; legacyCli: boolean }) {
  const [state, setState] = useState(() => roleRotationSyncState(role.id));
  const [authorityReady, setAuthorityReady] = useState(roleSessionAuthoritiesCurrent);
  useEffect(() => {
    setState(roleRotationSyncState(role.id));
    return subscribeRoleRotationSync(() => setState(roleRotationSyncState(role.id)));
  }, [role.id]);
  useEffect(() => {
    setAuthorityReady(roleSessionAuthoritiesCurrent());
    return subscribeRoleSessionAuthoritiesCurrent(() => setAuthorityReady(roleSessionAuthoritiesCurrent()));
  }, []);
  const pending = !authorityReady && <p className="text-[10px] leading-5 text-brown-light" role="status" data-testid="rotation-authority-pending">
    正在读取服务器上保存的设置；读到之前这里的修改不会保存，免得本机旧值或默认值盖掉你保存的数字。
  </p>;
  if (state === 'idle') return pending || null;
  return <>{pending}<p className="text-[10px] text-brown-light" role="status">
    {state === 'saving' ? '正在同步换窗设置…' : state === 'saved' ? '换窗设置已同步到服务器。'
      : state === 'first-chat' ? '换窗设置已保存在本机；首次聊天建立原窗口时同步。' : '换窗设置已存本机，服务器尚未确认。'}
    {state === 'failed' && <button type="button" className="ml-1 text-accent underline" onClick={() => void syncRoleRotationSettings(role, legacyCli)}>重试同步</button>}
  </p></>;
}
