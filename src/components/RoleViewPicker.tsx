import { useState } from 'react';
import { useAppStore } from '../stores/appStore';
import { RoleAvatar } from './RoleAvatar';
import { RolePickerModal, type PickOption } from './RolePickerModal';

/** 「全部角色」视图哨兵值：选它时 aiFilter=null，不按 ai_id 过滤。 */
export const ALL_ROLES_VIEW = '__all__';

/**
 * 每个功能页"看哪个角色"的复用 hook。
 * - pageKey：页面标识（如 'diary'/'mood'），各页选择互相独立、持久化在 appStore。
 * - 返回 viewAiId（当前选中，''→跟随当前聊天角色）、aiFilter（'__all__'→null）、setView。
 */
export function useRoleView(pageKey: string, defaultViewAiId = '') {
  const roles = useAppStore((s) => s.roles);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const pageRoleViews = useAppStore((s) => s.pageRoleViews);
  const setPageRoleView = useAppStore((s) => s.setPageRoleView);
  const viewAiId = pageRoleViews[pageKey] || defaultViewAiId || currentAiId;
  const aiFilter = viewAiId === ALL_ROLES_VIEW ? null : viewAiId;
  return { viewAiId, aiFilter, roles, setView: (id: string) => setPageRoleView(pageKey, id) };
}

/**
 * 功能页里的"看哪个角色"按钮：点开统一弹窗(半透明+模糊+✕)勾选(带角色小头像)。选择持久化。
 * includeAll=false 时不提供「全部角色」（适合漫游等）。
 */
export function RoleViewPicker({ pageKey, includeAll = true, defaultViewAiId = '' }: { pageKey: string; includeAll?: boolean; defaultViewAiId?: string }) {
  const { viewAiId, roles, setView } = useRoleView(pageKey, defaultViewAiId);
  const [open, setOpen] = useState(false);
  const sel = roles.find((r) => r.id === viewAiId);
  const isAll = viewAiId === ALL_ROLES_VIEW;
  const options: PickOption[] = includeAll
    ? [{ id: ALL_ROLES_VIEW, name: '全部角色', color: '#c8a470', group: true }, ...roles]
    : roles;

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-white/70 dark:bg-[#2a2825]/70 text-[12px] text-brown shadow-sm active:scale-[0.98] transition min-w-0 max-w-[40vw]"
        title="看哪个角色"
      >
        {isAll ? <RoleAvatar group color="#c8a470" size={18} /> : <RoleAvatar name={sel?.name} color={sel?.color} avatar={sel?.avatar} size={18} />}
        <span className="font-medium truncate">{isAll ? '全部' : (sel?.name || '全部')}</span>
        <span className="text-brown-light/35 shrink-0">⌄</span>
      </button>
      <RolePickerModal open={open} onClose={() => setOpen(false)} options={options} value={viewAiId} onSelect={setView} />
    </>
  );
}
