// 完整设置快照的叶子模块：Zustand persist、手动整库备份、设置云保险三条路共用。
// 不 import store/浏览器 API，契约测试可以真跑字段守恒而不触发 IndexedDB 副作用。

export const APP_SETTINGS_IMAGE_FIELDS = [
  'chatBackground',
  'cardBackgrounds',
  'pageBackgrounds',
  'topBarBackground',
  'bottomBarBackground',
  'chatTopBarImg',
  'chatBottomBarImg',
  'pwaIcon',
  'imagesNight',
  'homeCover',
  'momentsBg',
] as const;

export const APP_STORE_PERSIST_VERSION = 56;

/** 完整保留用户设置，只剥离已有独立 IDB 资产车道的大图。 */
export function persistableAppState(state: Record<string, any>): Record<string, any> {
  const rest = { ...state };
  for (const field of APP_SETTINGS_IMAGE_FIELDS) delete rest[field];
  if (Array.isArray(rest.roles)) rest.roles = rest.roles.map((role: any) => {
    const { avatar: _avatar, chatBackground: _chatBackground, ...savedRole } = role;
    return savedRole;
  });
  if (Array.isArray(rest.rooms)) rest.rooms = rest.rooms.map((room: any) => {
    const { avatar: _avatar, chatBackground: _chatBackground, ...savedRoom } = room;
    return savedRoom;
  });
  if (rest.userProfile?.avatar) rest.userProfile = { ...rest.userProfile, avatar: '' };
  return rest;
}

/** 生成可直接写回 fall-app 的实时全设置主档。 */
export function serializeLiveAppSettingsForBackup(
  state: Record<string, any>,
  previousRaw?: string | null,
): string {
  let envelope: Record<string, any> = {};
  if (previousRaw) {
    try {
      const parsed = JSON.parse(previousRaw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) envelope = parsed;
    } catch { /* 陈旧主档损坏时由实时 store 重建干净外壳 */ }
  }
  return JSON.stringify({
    ...envelope,
    state: persistableAppState(state),
    version: APP_STORE_PERSIST_VERSION,
  });
}
