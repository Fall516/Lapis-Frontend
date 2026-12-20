import { APP_STORE_PERSIST_VERSION } from './appSettingsBackup.ts';
import { mergeRoleArchiveIntoPersisted } from './roleBackup.ts';
import { mergeConnectionSettingsIntoPersisted } from './connectionBackup.ts';
import { isLocalOnlyBackupKey, isChatDeviceStateKey } from './backupPolicy.ts';
import { authoritativeInitialBase, authoritativeRoleRotation } from './roleSessionAuthority.ts';
import { markSettingsArchiveExternallyWritten } from './settingsArchiveGuard.ts';
import { beginSettingsEpoch } from './settingsRestoreEpoch.ts';
import { beginSettingsRestoreTransaction } from './settingsRestoreGate.ts';
import { GROUP_ROOM_REMOVAL_KEY, groupRoomRemovalRows, rollbackGroupRoomRemovalRows } from './roamGroupRuntimeRemoval.ts';
import { idbAtomicUpdate } from './idbStore.ts';
import { syncRoleMemorySettings } from './roleMemorySettingsSync.ts';
import { restoreRoleReasoningSettings } from './roleReasoningSettings.ts';
import { beginCacheHeartbeatSettingsRestore, syncCacheHeartbeatSettings } from './cacheHeartbeatSettingsSync.ts';
import { ROTATION_PROFILE_NAMES } from '../../shared/conversationModes.mjs';

const own = (obj: object, key: string) => Object.prototype.hasOwnProperty.call(obj, key);
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const modes = ROTATION_PROFILE_NAMES;
const rotationKeys = ['sessionRotateOff', 'sessionRotateN', 'sessionRotateTokens', 'sessionRotateTokensOff',
  'sessionCompactOff', 'sessionCompactTokens', 'sessionCompactRetryHours', 'coldRotateMins', 'coldRotateTokens',
  'dailyMemoryChars', 'lightMemoryChars', 'roamMemoryChars'];

/** Import is an explicit settings save, not a physical-window operation. Only revisions change. */
export function rebaseRestoredRotationRevisions(roles: any[], currentRoles: any[], now = Date.now()): any[] {
  return roles.map((role) => {
    const current = currentRoles.find((item) => item.id === role.id);
    const revisions = [now, role.rotationSettingsRevision, current?.rotationSettingsRevision];
    for (const mode of modes) revisions.push(role.rotationProfiles?.[mode]?.revision,
      current?.rotationProfiles?.[mode]?.revision, authoritativeRoleRotation(role.id, mode)?.revision,
      authoritativeRoleRotation(role.id, mode)?.memorySettingsRevision);
    revisions.push(role.initialBasePolicy?.revision, current?.initialBasePolicy?.revision, authoritativeInitialBase(role.id)?.revision);
    const revision = Math.max(...revisions.map((v) => Number.isFinite(v) ? v : 0)) + 1;
    const next = { ...role };
    // Keep absent modes absent: they continue inheriting the user's legacy scalars.
    if (rotationKeys.some((key) => own(role, key)) || role.rotationProfiles) next.rotationSettingsRevision = revision;
    if (role.rotationProfiles) {
      next.rotationProfiles = { ...role.rotationProfiles };
      for (const mode of modes) if (role.rotationProfiles[mode]) {
        next.rotationProfiles[mode] = { ...role.rotationProfiles[mode], revision };
      }
    }
    if (role.initialBasePolicy) next.initialBasePolicy = { ...role.initialBasePolicy, revision };
    return next;
  });
}

/** Small local transaction. Never log archive contents (private API credentials are included). */
export function writeSettingsPlan(storage: Storage, plan: Map<string, string | null>): () => void {
  const before = new Map([...plan.keys()].map((key) => [key, storage.getItem(key)]));
  const restore = () => {
    for (const [key, value] of before) if (value === null) storage.removeItem(key);
    for (const [key, value] of before) if (value !== null) storage.setItem(key, value);
    for (const [key, value] of before) if (storage.getItem(key) !== value) throw new Error('原设置回读校验失败');
  };
  try {
    for (const [key, value] of plan) {
      if (value === null) storage.removeItem(key); else storage.setItem(key, value);
      if (storage.getItem(key) !== value) throw new Error('设置写入回读校验失败');
    }
  } catch {
    try { restore(); } catch { throw new Error('设置恢复失败，原设置回滚未能完成；请保留备份文件后检查本机存储空间'); }
    throw new Error('设置恢复失败，原设置已回滚；请检查本机存储空间后重试');
  }
  return restore;
}

/** Restore persisted settings and their live stores before starting long cloud/message imports. */
export async function restoreBackupSettings(
  data: Record<string, any>, onHeartbeatSync?: (completion: Promise<string | undefined>) => void,
  options?: { heartbeatIntent?: 'explicit-restore' },
): Promise<number> {
  const plan = new Map<string, string | null>();
  for (const [key, value] of Object.entries(data.__localStorage__ || {})) {
    if (!isLocalOnlyBackupKey(key) && !isChatDeviceStateKey(key)) plan.set(key, String(value));
  }
  const [{ useAppStore, imageAssetsReady, IMG_FIELDS, IMG_IDB_KEY }, { usePersonaLegacyStore }, { useGameCards }] = await Promise.all([
    import('../stores/appStore'), import('../stores/personaLegacyStore'), import('../stores/gameCardStore'),
  ]);
  await imageAssetsReady; // Do not race the one-time image/shadow boot hydrator.
  let raw = plan.get('fall-app');
  if (data.__roleArchive__) {
    raw = mergeRoleArchiveIntoPersisted(raw ?? localStorage.getItem('fall-app'), data.__roleArchive__);
    if (!raw) throw new Error('角色独立档格式不完整，尚未恢复任何设置');
  }
  if (data.__connectionSettings__) {
    raw = mergeConnectionSettingsIntoPersisted(raw ?? localStorage.getItem('fall-app'), data.__connectionSettings__);
    if (!raw) throw new Error('连接设置格式不完整，尚未恢复任何设置');
  }
  let archive: any;
  const imagePatch: Record<string, any> = {};
  if (raw != null) {
    try { archive = JSON.parse(raw); } catch { throw new Error('设置主档不是有效 JSON，尚未恢复任何设置'); }
    if (!archive?.state || typeof archive.state !== 'object' || Array.isArray(archive.state)) {
      throw new Error('设置主档格式不完整，尚未恢复任何设置');
    }
    const original = clone(archive.state);
    const version = Number(archive.version) || 0;
    if (version > APP_STORE_PERSIST_VERSION) throw new Error('备份来自更新版本，请先更新Fall再导入');
    if (version !== APP_STORE_PERSIST_VERSION) {
      const migrate = useAppStore.persist.getOptions().migrate;
      archive.state = migrate ? await migrate(clone(original), version) : original;
      // Live exports previously mislabeled v54–56 as v53. Preserve explicit choices while
      // still executing structural migrations for genuinely old archives.
      if (data.__backupMeta__?.includesLiveSettings && version === 53) {
        for (const field of ['formulaRenderEnabled', 'themeColorsNight', 'bubbleColorsNight', 'textColorsNight', 'cardBorderColorNight']) {
          if (own(original, field)) archive.state[field] = original[field];
        }
      }
    }
    archive.version = APP_STORE_PERSIST_VERSION;
    if (Array.isArray(archive.state.roles)) archive.state.roles = rebaseRestoredRotationRevisions(
      archive.state.roles, useAppStore.getState().roles,
    );
    plan.set('fall-app', JSON.stringify(archive));
    // Secondary insurance keys must reflect the selected archive, not this device's stale copy.
    const compact: Record<string, any> = {};
    for (const field of ['compactBottomNav', 'compactNavPosition', 'compactNavShortcuts']) {
      if (own(archive.state, field)) compact[field] = archive.state[field];
    }
    plan.set('pgy-compact-ui-preferences-v1', JSON.stringify(compact));
    const preferences: Record<string, any> = {};
    for (const role of archive.state.roles || []) {
      preferences[role.id] = {};
      for (const field of ['proactiveClosenessEnabled', 'fragileHeartEnabled', 'innerVoiceEnabled', 'gardenGamesEnabled', 'roamGroupChatEnabled']) {
        if (typeof role[field] === 'boolean') preferences[role.id][field] = role[field];
      }
      if (Array.isArray(role.roamActivities)) preferences[role.id].roamActivities = [...role.roamActivities];
      if (typeof role.privateAsideOff === 'boolean') preferences[role.id].privateAsideOff = role.privateAsideOff;
      if (typeof role.privateAsidePerDay === 'number') preferences[role.id].privateAsidePerDay = role.privateAsidePerDay;
    }
    plan.set('pgy-role-interaction-preferences-v1', JSON.stringify(preferences));
    const prefix = 'companion-page-role-view:';
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index)!;
      if (key.startsWith(prefix)) plan.set(key, null);
    }
    for (const key of plan.keys()) if (key.startsWith(prefix)) plan.set(key, null);
    for (const [page, roleId] of Object.entries(archive.state.pageRoleViews || {})) plan.set(prefix + page, String(roleId));

    const images = data.__starlightIdb__?.[IMG_IDB_KEY];
    for (const field of IMG_FIELDS) {
      if (images && own(images, field)) imagePatch[field] = images[field];
      else if (own(original, field)) imagePatch[field] = original[field];
    }
    for (const [field, imageKey] of [['roles', '__roleImages'], ['rooms', '__roomImages']] as const) {
      if (images && own(images, imageKey)) imagePatch[field] = (archive.state[field] || []).map((row: any) => ({
        ...row, avatar: '', chatBackground: '', ...(images[imageKey]?.[row.id] || {}),
      }));
    }
    if (images && own(images, '__userAvatar')) imagePatch.userProfile = {
      ...archive.state.userProfile, avatar: images.__userAvatar,
    };
  }
  const stores: any[] = [useAppStore, usePersonaLegacyStore, useGameCards]
    .filter((store) => plan.has(store.persist.getOptions().name || ''));
  const held = stores.map((store) => ({
    store, state: store.getState(), storage: store.persist.getOptions().storage, merge: store.persist.getOptions().merge,
  }));
  const finishTransaction = archive ? beginSettingsRestoreTransaction() : undefined;
  let transactionCommitted = false;
  // Merge against the schema's initial values, without broadcasting an intermediate factory
  // state to subscribers. Missing legacy fields then behave like a clean-device boot.
  for (const row of held) row.store.persist.setOptions({
    storage: { ...row.storage, setItem: () => {} },
    merge: (saved: any) => {
      const initial = row.store === useAppStore
        ? { ...row.store.getInitialState(), pageRoleViews: {} } : row.store.getInitialState();
      return row.merge ? row.merge(saved, initial) : { ...initial, ...saved };
    },
  });
  let rollback: (() => void) | undefined;
  let epoch: ReturnType<typeof beginSettingsEpoch> | undefined;
  let rollbackImages: (() => Promise<unknown>) | undefined;
  const finishHeartbeatRestore = archive && own(data.__localStorage__ || {}, 'fall-app') ? beginCacheHeartbeatSettingsRestore() : undefined;
  let restoredHeartbeatSettings: Parameters<typeof syncCacheHeartbeatSettings>[0] | undefined;
  try {
    if (archive) epoch = beginSettingsEpoch();
    rollback = writeSettingsPlan(localStorage, plan);
    for (const { store } of held) {
      await store.persist.rehydrate();
      if (!store.persist.hasHydrated()) throw new Error('设置载入未完成');
    }
    if (finishHeartbeatRestore) {
      const restored = useAppStore.getState();
      restoredHeartbeatSettings = { cacheHeartbeat: restored.cacheHeartbeat, cacheHeartbeatMins: restored.cacheHeartbeatMins,
        cacheHeartbeatMaxHours: restored.cacheHeartbeatMaxHours };
    }
    if (archive) {
      // onRehydrate may repair legacy role identities/models. Add images to that live result,
      // rather than replacing its normalized role array with the older archive array.
      for (const field of ['roles', 'rooms'] as const) if (imagePatch[field]) {
        const pictures = new Map(imagePatch[field].map((row: any) => [row.id, { avatar: row.avatar, chatBackground: row.chatBackground }]));
        imagePatch[field] = useAppStore.getState()[field].map((row: any) => ({ ...row, ...(pictures.get(row.id) || {}) }));
      }
      useAppStore.setState(imagePatch);
      // Capture normalized runtime (including migration defaults) and verify the actual bytes.
      const { serializeLiveAppSettingsForBackup } = await import('./appSettingsBackup.ts');
      const normalized = serializeLiveAppSettingsForBackup(useAppStore.getState() as any, plan.get('fall-app'));
      localStorage.setItem('fall-app', normalized);
      if (localStorage.getItem('fall-app') !== normalized) throw new Error('运行设置回读校验失败');
      // Publish the new generation only after its image lane is durable too.
      const live = useAppStore.getState() as any;
      const picture = (rows: any[]) => Object.fromEntries(rows.map((row) => [row.id, { avatar: row.avatar || '', chatBackground: row.chatBackground || '' }]));
      const images = { ...Object.fromEntries(IMG_FIELDS.map((field) => [field, live[field]])),
        __roleImages: picture(live.roles), __roomImages: picture(live.rooms), __userAvatar: live.userProfile.avatar || '' };
      const entries = Object.fromEntries(Object.entries(images).map(([key, value]) => [IMG_IDB_KEY + ':' + key, value]));
      const oldRooms = held.find(row => row.store === useAppStore)?.state.rooms || [];
      const removedRooms = oldRooms.filter((room: any) => !live.rooms.some((next: any) => next.id === room.id));
      const legacyRemovals = removedRooms.length ? localStorage.getItem(GROUP_ROOM_REMOVAL_KEY) : null;
      // Closing intent must be durable before reporting success or allowing the next restore.
      // The same before-image also rolls it back if the epoch commit fails.
      let writtenRemovals: ReturnType<typeof groupRoomRemovalRows> | undefined;
      const previousImages = await idbAtomicUpdate([...Object.keys(entries), ...(removedRooms.length ? [GROUP_ROOM_REMOVAL_KEY] : [])], (before) => {
        if (removedRooms.length) writtenRemovals = groupRoomRemovalRows(removedRooms, before[GROUP_ROOM_REMOVAL_KEY], legacyRemovals);
        return { set: { ...entries, ...(writtenRemovals ? { [GROUP_ROOM_REMOVAL_KEY]: writtenRemovals } : {}) }, result: before };
      });
      rollbackImages = () => idbAtomicUpdate(writtenRemovals ? [GROUP_ROOM_REMOVAL_KEY] : [], (current) => {
        const set = Object.fromEntries(Object.entries(previousImages).filter(([key, value]) => key !== GROUP_ROOM_REMOVAL_KEY && value !== undefined));
        const del = Object.keys(previousImages).filter(key => key !== GROUP_ROOM_REMOVAL_KEY && previousImages[key] === undefined);
        if (writtenRemovals) {
          const rows = rollbackGroupRoomRemovalRows(current[GROUP_ROOM_REMOVAL_KEY], previousImages[GROUP_ROOM_REMOVAL_KEY], writtenRemovals);
          if (rows.length) set[GROUP_ROOM_REMOVAL_KEY] = rows; else del.push(GROUP_ROOM_REMOVAL_KEY);
        }
        return { set, del, result: undefined };
      });
      epoch?.commit();
      markSettingsArchiveExternallyWritten();
      transactionCommitted = true;
    }
  } catch (error) {
    for (const { store, state } of held) store.setState(state, true);
    try { rollback?.(); await rollbackImages?.(); epoch?.rollback(); } catch { throw new Error('设置恢复失败且回滚未能完成，请保留备份并检查存储空间'); }
    if (!rollback && error instanceof Error) throw error;
    throw new Error('设置恢复失败，原设置已回滚；未开始云端或聊天恢复');
  } finally {
    for (const { store, storage, merge } of held) store.persist.setOptions({ storage, merge });
    finishHeartbeatRestore?.();
    finishTransaction?.(transactionCommitted);
  }
  if (options?.heartbeatIntent === 'explicit-restore' && archive && own(data.__localStorage__ || {}, 'fall-app')) {
    // 显式导入是一次设置保存，必须在本地事务成功后同步；旧档缺字段沿初始值继承。
    // 单独角色/连接档没有全局心跳设置，不得借导入把本机旧值推回云端。
    const completion = syncCacheHeartbeatSettings(restoredHeartbeatSettings!, (revision, controls) => useAppStore.setState({ ...controls, cacheHeartbeatSettingsRevision: revision }))
      .then((outcome) => outcome === 'saved' ? undefined
        : `本机角色与设置已恢复；心跳云设置${outcome === 'conflict' ? '遇到并发修改' : '同步未完成'}，尚未在服务器生效。可在额度设置中“重新读取并重试”；本机恢复未回滚。`);
    // 主导入在其它数据恢复并行完成后统一收口警告，不阻塞聊天/云端恢复起步。
    onHeartbeatSync?.(completion);
  }
  if (archive && useAppStore.getState().roles.length) {
    // Local settings are already committed. Sync budgets without invoking a model
    // or rolling local recovery back because a remote endpoint is unavailable.
    // The quota settings card retains saving/failed/first-chat state and retry.
    for (const role of useAppStore.getState().roles) void syncRoleMemorySettings(role);
    const restoredRoles = Array.isArray(archive.state.roles) ? archive.state.roles : [];
    await Promise.all(restoredRoles.map((archivedRole: any) => {
      const role = useAppStore.getState().roles.find(row => row.id === archivedRole.id);
      return role ? restoreRoleReasoningSettings(role, archivedRole) : Promise.resolve(true);
    }));
  }
  return [...plan.values()].filter((value) => value !== null).length;
}
