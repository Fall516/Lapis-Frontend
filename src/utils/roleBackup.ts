// 角色档案独立快照：fall-app 仍是全设置主档，这一小块专门防 localStorage
// 配额写败/跨源搬家竞态让“页面里明明有的角色”没进备份。图片本体由 starlight-idb
// 单独保管；这里保存角色人设、群聊编排和它们引用的预设/世界书/正则。

const ROLE_ARCHIVE_FIELDS = [
  'roles',
  'rooms',
  'currentAiId',
  'currentRoomId',
  'presets',
  'worldbooks',
  'regexScripts',
  'userProfile',
] as const;

export interface RoleArchiveSnapshot {
  schemaVersion: 1;
  capturedAt: string;
  roles: Record<string, unknown>[];
  rooms: Record<string, unknown>[];
  currentAiId: string;
  currentRoomId: string | null;
  presets: Record<string, unknown>[];
  worldbooks: Record<string, unknown>[];
  regexScripts: Record<string, unknown>[];
  userProfile?: Record<string, unknown>;
}

const copyJson = <T>(value: T): T => {
  const encoded = JSON.stringify(value);
  return encoded === undefined ? value : JSON.parse(encoded) as T;
};

function stripLargeImages(row: Record<string, any>): Record<string, unknown> {
  const { avatar: _avatar, chatBackground: _chatBackground, ...rest } = row;
  return copyJson(rest);
}

function validRows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((row) => row && typeof row === 'object' && typeof row.id === 'string' && row.id.trim())
    .map((row) => stripLargeImages(row as Record<string, any>));
}

/** 从正在运行的 store 取角色真相；不依赖可能已经落后的 localStorage。 */
export function captureRoleArchive(state: Record<string, any>, now = Date.now()): RoleArchiveSnapshot {
  const roles = validRows(state.roles);
  const rooms = validRows(state.rooms);
  const roleIds = new Set(roles.map((role) => String(role.id)));
  const roomIds = new Set(rooms.map((room) => String(room.id)));
  const currentAiId = roleIds.has(String(state.currentAiId || ''))
    ? String(state.currentAiId)
    : String(roles[0]?.id || 'companion');
  const currentRoomId = roomIds.has(String(state.currentRoomId || '')) ? String(state.currentRoomId) : null;
  const userProfile = state.userProfile && typeof state.userProfile === 'object'
    ? (() => { const { avatar: _avatar, ...rest } = state.userProfile; return copyJson(rest); })()
    : undefined;
  return {
    schemaVersion: 1,
    capturedAt: new Date(now).toISOString(),
    roles,
    rooms,
    currentAiId,
    currentRoomId,
    presets: validRows(state.presets),
    worldbooks: validRows(state.worldbooks),
    regexScripts: validRows(state.regexScripts),
    ...(userProfile ? { userProfile } : {}),
  };
}

/**
 * 把独立角色档覆盖进 persist 主档的角色相关字段，同时保留主题、额度、连接等其它设置。
 * 主档缺失/损坏时也能由角色档重建一个最小 persist 壳，避免“档案明明在包里却无处落”。
 */
export function mergeRoleArchiveIntoPersisted(
  persistedRaw: string | null | undefined,
  snapshot: unknown,
): string | null {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return null;
  const snap = snapshot as Record<string, any>;
  const roles = validRows(snap.roles);
  if (Number(snap.schemaVersion) !== 1 || roles.length === 0) return null;

  let persisted: any = {};
  if (persistedRaw) {
    try { persisted = JSON.parse(persistedRaw); } catch { persisted = {}; }
  }
  if (!persisted || typeof persisted !== 'object' || Array.isArray(persisted)) persisted = {};
  const state = persisted.state && typeof persisted.state === 'object' && !Array.isArray(persisted.state)
    ? { ...persisted.state }
    : {};

  for (const field of ROLE_ARCHIVE_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(snap, field)) continue;
    if (field === 'roles') state.roles = roles;
    else if (field === 'rooms' || field === 'presets' || field === 'worldbooks' || field === 'regexScripts') {
      state[field] = validRows(snap[field]);
    } else if (field === 'userProfile' && snap.userProfile && typeof snap.userProfile === 'object') {
      state.userProfile = copyJson(snap.userProfile);
    }
  }

  const roleIds = new Set(roles.map((role) => String(role.id)));
  const rooms = Array.isArray(state.rooms) ? state.rooms : [];
  const roomIds = new Set(rooms.map((room: any) => String(room?.id || '')).filter(Boolean));
  state.currentAiId = roleIds.has(String(snap.currentAiId || ''))
    ? String(snap.currentAiId)
    : String(roles[0].id);
  state.currentRoomId = roomIds.has(String(snap.currentRoomId || '')) ? String(snap.currentRoomId) : null;
  return JSON.stringify({ ...persisted, state, version: Number.isFinite(Number(persisted.version)) ? persisted.version : 0 });
}

/** 当前恢复主档里的角色 ID，供后台配置恢复时剔除无角色可归属的任务行。 */
export function roleIdsFromPersisted(persistedRaw: string | null | undefined): Set<string> {
  if (!persistedRaw) return new Set();
  try {
    const persisted = JSON.parse(persistedRaw);
    return new Set(
      (Array.isArray(persisted?.state?.roles) ? persisted.state.roles : [])
        .map((role: any) => String(role?.id || '').trim())
        .filter(Boolean),
    );
  } catch {
    return new Set();
  }
}
