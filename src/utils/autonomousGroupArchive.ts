import { getAppAccessKey } from './appKey';
import { settingsCloudBackupNow } from './settingsCloudBackup';
import { useAppStore } from '../stores/appStore';

export type AutonomousGroupArchiveRoom = { id: string; memberIds: string[] };
export async function readAutonomousGroupArchiveRooms(): Promise<AutonomousGroupArchiveRoom[]> {
  const response = await fetch('/api/settings-backup', { cache: 'no-store',
    headers: { 'x-app-key': getAppAccessKey() }, signal: AbortSignal.timeout(8000) });
  const data = await response.json();
  const rooms = data?.snapshot?.archive?.state?.rooms;
  if (!response.ok || typeof data?.version !== 'string' || data?.snapshot?.v !== 1 || !Array.isArray(rooms)
    || new Set(rooms.map((room: any) => room?.id)).size !== rooms.length
    || rooms.some((room: any) => !room || typeof room.id !== 'string' || !room.id.trim()
      || !Array.isArray(room.memberIds) || room.memberIds.some((id: any) => typeof id !== 'string' || !id.trim()))) {
    throw Error('完整云端群聊资料尚未确认，未启用新群聊');
  }
  // Keep credentials, messages and the full archive out of diagnostics/prompts.
  return rooms.map((room: any) => ({ id: room.id, memberIds: [...room.memberIds] }));
}

export async function ensureAutonomousGroupArchive(rooms: AutonomousGroupArchiveRoom[], current: () => boolean): Promise<void> {
  if (!current()) throw Error('设置正在恢复，未启用新群聊');
  // Only the complete live store can establish a roster. A caller's subset or
  // a runtime POST chunk must never imply deletion of other cloud rooms.
  const live = useAppStore.getState().rooms;
  const roster = (values: AutonomousGroupArchiveRoom[]) => JSON.stringify(values.map(room => ({
    id: room.id, memberIds: [...room.memberIds].sort(),
  })).sort((a, b) => a.id.localeCompare(b.id)));
  const expected = roster(live);
  const matches = (saved: AutonomousGroupArchiveRoom[]) => expected === roster(saved);
  if (!rooms.every(room => live.some(value => value.id === room.id && room.memberIds.every(id => value.memberIds.includes(id))))) {
    throw Error('群聊设置已变化，未启用新群聊');
  }
  const unchanged = () => current() && useAppStore.getState().rooms === live;
  const saved = await readAutonomousGroupArchiveRooms();
  if (!unchanged()) throw Error('群聊设置已变化，未启用新群聊');
  if (matches(saved)) return;
  if (useAppStore.getState().settingsCloudBackupEnabled === false) {
    throw Error('新群的完整资料未在云端；云备份已关闭，请先在设置中手动确认备份再开启自主互聊');
  }
  // Use the existing versioned backup and conflict policy. Never force local
  // settings over another device's archive or authorize a runtime-only room.
  const result = await settingsCloudBackupNow({ reconcile: true });
  if (!unchanged()) throw Error('群聊设置已变化，未启用新群聊');
  if (!result.ok) throw Error(result.error || '新群聊完整资料尚未同步，请检查设置中的云备份');
  if (!matches(await readAutonomousGroupArchiveRooms())) {
    throw Error('新群聊完整资料尚未同步；请在设置的云备份中确认本机与云端设置后再开启');
  }
  if (!unchanged()) throw Error('群聊设置已变化，未启用新群聊');
}
