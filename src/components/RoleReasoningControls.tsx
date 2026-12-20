import type { ClaudeReasoningEffort } from '../stores/appStore';
import { useSyncExternalStore } from 'react';
import { RefreshCw } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { reasoningSettingsSyncState, subscribeReasoningSettingsSync, retryRoleReasoningSettings } from '../utils/roleReasoningSettings';
import { ToggleSwitch } from './ToggleSwitch';

export function RoleReasoningSaveStatus({ roleId }: { roleId?: string }) {
  const state = useSyncExternalStore(subscribeReasoningSettingsSync, () => reasoningSettingsSyncState(roleId || ''));
  if (state === 'idle' || !roleId) return null;
  return <div className="mt-1 flex min-h-6 items-center gap-1 text-[10px] text-brown-light/55" role="status">
    <span>{state === 'saving' ? '正在保存' : state === 'saved' ? '已保存'
      : state === 'conflict' ? '服务器上的思考设置已变化，本次修改尚未同步' : '尚未同步：没读到服务器设置或服务器未确认，本次修改还没生效'}</span>
    {(state === 'failed' || state === 'conflict') && <button type="button" title="重试保存思考设置" aria-label="重试保存思考设置"
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center" onClick={() => {
        const role = useAppStore.getState().roles.find(row => row.id === roleId);
        if (role) void retryRoleReasoningSettings(role);
      }}><RefreshCw size={12} /></button>}
  </div>;
}

export function RoleReasoningControls({ claude, effort, onEffort, api, apiEnabled, onApiEnabled }: {
  claude?: boolean; effort?: ClaudeReasoningEffort; onEffort?: (effort?: ClaudeReasoningEffort) => void;
  api?: boolean; apiEnabled?: boolean; onApiEnabled?: (enabled: boolean) => void;
}) {
  if (!claude && !api) return null;
  return <div className="mt-3 space-y-2 border-t border-cream-dark/25 pt-3 dark:border-accent/10">
    {claude && <>
      <div className="text-[11px] text-brown">Claude 思考强度</div>
      <div className="grid grid-cols-4 gap-1" aria-label="Claude 思考强度">
        {([{ value: undefined, label: '默认' }, { value: 'low', label: '低' },
          { value: 'medium', label: '中' }, { value: 'high', label: '高' }] as const).map(option =>
          <button type="button" key={option.label} aria-pressed={effort === option.value}
            onClick={() => onEffort?.(option.value)}
            className={`rounded-lg border px-1 py-1.5 text-[10px] ${effort === option.value
              ? 'bg-accent/12 border-accent/30 text-accent' : 'border-cream-dark/25 text-brown-light/55'}`}>
            {option.label}
          </button>)}
      </div>
    </>}
    {api && <div className="flex items-center justify-between gap-3">
      <span className="text-[11px] text-brown">智谱 / Z.ai 思考</span>
      <ToggleSwitch checked={apiEnabled === true} onCheckedChange={enabled => onApiEnabled?.(enabled)}
        label="智谱 / Z.ai 思考" />
    </div>}
  </div>;
}
