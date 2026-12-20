import { useAppStore, type Room } from '../stores/appStore';
import { getAppAccessKey } from './appKey';
import { sha256 } from 'js-sha256';
import { autonomousGroupRounds } from '../../shared/roamGroupRounds.mjs';
import { removedGroupRooms, acknowledgeRemovedGroupRooms, queueRemovedGroupRooms } from './roamGroupRuntimeRemoval';
import { isSettingsRestoreTransactionActive, settingsRestoreRevision, subscribeSettingsRestoreTransaction } from './settingsRestoreGate';
import { settingsEpochIsCurrent } from './settingsRestoreEpoch';
import { ensureAutonomousGroupArchive } from './autonomousGroupArchive';

const wire = (room: Room) => ({ id: room.id, name: room.name, memberIds: room.memberIds,
  replyMode: room.replyMode, replySequence: room.replySequence, multiRoundReplies: room.multiRoundReplies,
  replyRounds: room.replyRounds, autonomousGroupChatEnabled: room.autonomousGroupChatEnabled === true,
  autonomousGroupChatMaxRounds: autonomousGroupRounds(room.autonomousGroupChatMaxRounds),
  autonomousGroupChatUpdatedAt: room.autonomousGroupChatUpdatedAt || 0, groupRuntimeUpdatedAt: room.groupRuntimeUpdatedAt || 0 });
let tail: Promise<void> = Promise.resolve();
let confirmed = '';
export function syncAutonomousRooms(rooms?: Room[], options: { requireConfirmed?: boolean } = {}): Promise<{ assertCurrent(): void } | undefined> {
  const revision = settingsRestoreRevision();
  const requireConfirmed = options.requireConfirmed === true;
  const current = () => !isSettingsRestoreTransactionActive() && settingsEpochIsCurrent() && revision === settingsRestoreRevision();
  const run = async () => {
    let liveRooms = useAppStore.getState().rooms;
    const unchanged = () => {
      const valid = current() && useAppStore.getState().rooms === liveRooms;
      if (!valid && requireConfirmed) throw Error('群聊设置已变化或正在恢复，请稍后重新开启');
      return valid;
    };
    if (!unchanged()) return;
    const tombstones = await removedGroupRooms();
    if (!unchanged()) return;
    // ACK can update these rows. Keep independent revisions for the final read.
    const removalRevisions = new Map(tombstones.map(row => [row.id, row.autonomousGroupChatUpdatedAt || 0]));
    const pendingRemovals = tombstones.filter(row => !row.confirmed);
    const currentRooms = rooms || liveRooms;
    const deleted = new Set(tombstones.map(row => row.id));
    if (useAppStore.getState().rooms.some(room => deleted.has(room.id))) {
      useAppStore.setState(state => ({ rooms: state.rooms.filter(room => !deleted.has(room.id)),
        currentRoomId: state.currentRoomId && deleted.has(state.currentRoomId) ? null : state.currentRoomId }));
      liveRooms = useAppStore.getState().rooms;
    }
    const rows = [...currentRooms.filter(room => !deleted.has(room.id)), ...tombstones.filter(row => !row.confirmed).map(row => ({ ...row,
      memberIds: [], groupRuntimeUpdatedAt: row.autonomousGroupChatUpdatedAt }))].map(room => wire({ ...room, autonomousGroupChatEnabled: room.memberIds.length > 0 && room.autonomousGroupChatEnabled === true } as Room));
    const serialized = JSON.stringify({ rooms: rows });
    let archiveError: unknown;
    try {
      const enabled = rows.filter(room => room.memberIds.length > 0);
      await ensureAutonomousGroupArchive(enabled, () => current()
        && useAppStore.getState().rooms === liveRooms);
    } catch (error) { archiveError = error; }
    if (!unchanged()) return;
    const uploadRequired = rows.length > 0 && (Boolean(archiveError) || confirmed !== serialized);
    // The server intersects membership with its current authority on failure.
    // Removals still land while a different new room cannot yet be confirmed.
    const submittedRows = rows;
    const result: { rooms: any[] } = { rooms: [] };
    for (let index = 0; uploadRequired && index < submittedRows.length; index += 200) {
    const response = await fetch('/api/roam/group-chat/rooms', { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-app-key': getAppAccessKey() },
      body: JSON.stringify({ rooms: submittedRows.slice(index, index + 200), ...(archiveError ? { restrictMembersOnly: true } : {}) }), signal: AbortSignal.timeout(8000) });
    const chunk = await response.json();
    if (!unchanged()) return;
    if (!response.ok || chunk.ok !== true || !Array.isArray(chunk.rooms)) throw Error(chunk.error || '群聊设置未同步到云端');
    result.rooms.push(...chunk.rooms);
    }
    if (Array.isArray(result.rooms)) {
      for (const accepted of result.rooms) {
        const submitted = rows.find(row => row.id === accepted.id);
        const current = useAppStore.getState().rooms.find(room => room.id === accepted.id);
        if (submitted && current && Number(accepted.autonomousGroupChatUpdatedAt) >= (current.autonomousGroupChatUpdatedAt || 0)
          && (accepted.autonomousGroupChatEnabled !== (current.autonomousGroupChatEnabled === true)
            || accepted.autonomousGroupChatMaxRounds !== autonomousGroupRounds(current.autonomousGroupChatMaxRounds)
            || accepted.autonomousGroupChatUpdatedAt !== (current.autonomousGroupChatUpdatedAt || 0))) {
          useAppStore.setState(state => ({ rooms: state.rooms.map(room => room.id === current.id ? { ...room,
            autonomousGroupChatEnabled: accepted.autonomousGroupChatEnabled === true,
            autonomousGroupChatMaxRounds: accepted.autonomousGroupChatMaxRounds,
            autonomousGroupChatUpdatedAt: accepted.autonomousGroupChatUpdatedAt } : room) }));
        }
      }
      // Accepting server settings above can replace our own rooms reference.
      // Capture it before the next await, never after a concurrent store change.
      liveRooms = useAppStore.getState().rooms;
      // Ordinary room ACKs and already-confirmed markers require no journal write.
      if (uploadRequired && pendingRemovals.length) {
        await acknowledgeRemovedGroupRooms(result.rooms);
        if (!unchanged()) return;
      }
    }
    // Include cache hits and empty rosters: neither proves that a concurrent
    // deletion (even one already ACKed by another tab) was in this snapshot.
    const latestRemovals = await removedGroupRooms();
    if (!unchanged()) return;
    if (latestRemovals.some(row => !row.confirmed)) throw Error('群聊关闭等待云端确认，将在重连时继续同步');
    if (latestRemovals.length !== removalRevisions.size || latestRemovals.some(row =>
      !removalRevisions.has(row.id) || removalRevisions.get(row.id) !== (row.autonomousGroupChatUpdatedAt || 0))) {
      throw Error('群聊关闭记录已变化，请稍后重新开启');
    }
    if (archiveError) throw archiveError;
    confirmed = serialized;
    // Promise consumers resume in a later microtask. They must recheck this
    // same proof synchronously with the protected request, without another await.
    if (requireConfirmed) return { assertCurrent: () => { unchanged(); } };
  };
  const pending = tail.then(run, run); tail = pending.then(() => {}, () => {}); return pending;
}
export function startAutonomousRoomSync(): () => void {
  let previous = useAppStore.getState().rooms;
  const retry = () => { if (!document.hidden) void syncAutonomousRooms().catch(() => {}); };
  const changed = (committed = true) => {
    if (isSettingsRestoreTransactionActive()) return;
    const state = useAppStore.getState();
    if (state.rooms === previous) return;
    const removed = committed ? previous.filter(room => !state.rooms.some(next => next.id === room.id)) : [];
    previous = state.rooms;
    if (!settingsEpochIsCurrent()) return;
    const revision = settingsRestoreRevision();
    void (async () => {
      if (removed.length) {
        // B9：读不出已有关闭记录（IDB 连接断/超时）时不能因此放弃记这次关闭——全部入队，
        // 已在队里的只是把时间戳往后推一格并重发一次，幂等无害。
        const pending = await removedGroupRooms().catch(() => [] as Awaited<ReturnType<typeof removedGroupRooms>>);
        if (isSettingsRestoreTransactionActive() || !settingsEpochIsCurrent() || revision !== settingsRestoreRevision()) return;
        await queueRemovedGroupRooms(removed.filter(room => !pending.some(row => row.id === room.id)));
      }
      await syncAutonomousRooms();
    })().catch(() => {});
  };
  const unsubscribe = useAppStore.subscribe(() => changed());
  const unsubscribeRestore = subscribeSettingsRestoreTransaction(committed => {
    changed(committed);
    retry();
  });
  retry(); window.addEventListener('online', retry); document.addEventListener('visibilitychange', retry);
  return () => { unsubscribe(); unsubscribeRestore(); window.removeEventListener('online', retry); document.removeEventListener('visibilitychange', retry); };
}
export async function autonomousGroupCapabilityLine(aiId: string): Promise<string> {
  await syncAutonomousRooms();
  const response = await fetch(`/api/roam/group-chat/rooms?aiId=${encodeURIComponent(aiId)}`, {
    headers: { 'x-app-key': getAppAccessKey() }, signal: AbortSignal.timeout(3500), cache: 'no-store' });
  const data = await response.json();
  if (!response.ok || data.ok !== true) throw Error('站内群聊权限尚未确认');
  const rooms = Array.isArray(data.rooms) ? data.rooms : [];
  if (!rooms.length) return '【站内自主群聊】这是Fall内部已有的小群，与外部 AIsay 聊天室、Garden 社区分别独立。当前没有可参与的群；需要角色开启“自主参与群聊”且已加入完整资料确认的站内群，不能声称已去群里发言，也不能改去外部聊天室代替。';
  return `【站内自主群聊】这是Fall内部的小群，与外部 AIsay 聊天室、Garden 社区分别独立。你可以去这些已有群聊参与交流：${JSON.stringify(rooms)}。想去时写 [去群聊:房间ID|想交流的话题]；[去聊天室] 去的是外部 AIsay，不能代替站内群聊。系统会按群内顺序及用户保存的规则执行。不需要用户在线，不新建角色窗口；回执确认前不要说已经发出。`;
}
export async function requestAutonomousGroup(aiId: string, parts: string[], identity: string): Promise<void> {
  await syncAutonomousRooms();
  const roomId = (parts[0] || '').trim(), content = parts.slice(1).join('|').trim();
  if (!roomId || !content) throw Error('群聊意图不完整');
  const intentId = 'chat-group-' + sha256(JSON.stringify([aiId, identity, roomId, content]));
  const response = await fetch('/api/roam/group-chat/request', { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-app-key': getAppAccessKey() },
    body: JSON.stringify({ aiId, roomId, content, intentId }), signal: AbortSignal.timeout(12000) });
  const result = await response.json();
  if (!response.ok || result.status !== 'accepted') throw Error(result.reason || result.error || '自主群聊尚未开始');
}
