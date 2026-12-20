const LEGACY_EPOCH_KEY = 'fall-conv-epoch';
const ROLE_EPOCH_PREFIX = 'fall-conv-epoch-v2:';

export type ConversationEpochStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function finiteEpoch(value: unknown): number {
  const epoch = Math.floor(Number(value));
  return Number.isFinite(epoch) && epoch > 0 ? epoch : 0;
}

function roleKey(convId: string): string {
  return `${ROLE_EPOCH_PREFIX}${encodeURIComponent(convId)}`;
}

function legacyEpoch(storage: ConversationEpochStorage, convId: string): number {
  try {
    const parsed = JSON.parse(storage.getItem(LEGACY_EPOCH_KEY) || '{}');
    return finiteEpoch(parsed?.[convId]);
  } catch {
    return 0;
  }
}

/**
 * 每个角色单独保存换窗代数。旧的共享 JSON 只作一次兼容读取；即使它损坏，别的角色也不会被连带清零。
 */
export function readConversationEpoch(storage: ConversationEpochStorage, convId: string): number {
  try {
    const own = finiteEpoch(storage.getItem(roleKey(convId)));
    return own || legacyEpoch(storage, convId);
  } catch {
    return 0;
  }
}

export interface ConversationEpochAdvance {
  convId: string;
  previous: number;
  next: number;
}

/** 写入后必须原样读回；写失败或浏览器静默拒写都返回 null，调用方不得清屏或请求换窗。 */
export function advanceConversationEpoch(
  storage: ConversationEpochStorage,
  convId: string,
  now = Date.now(),
): ConversationEpochAdvance | null {
  if (!convId) return null;
  const previous = readConversationEpoch(storage, convId);
  const next = Math.max(previous + 1, finiteEpoch(now));
  try {
    storage.setItem(roleKey(convId), String(next));
    if (readConversationEpoch(storage, convId) !== next) return null;
    return { convId, previous, next };
  } catch {
    return null;
  }
}

/** 只回滚本次刚写的值；另一标签页已经推进时绝不覆盖。 */
export function rollbackConversationEpoch(
  storage: ConversationEpochStorage,
  advance: ConversationEpochAdvance,
): boolean {
  try {
    if (readConversationEpoch(storage, advance.convId) !== advance.next) return false;
    if (advance.previous > 0) storage.setItem(roleKey(advance.convId), String(advance.previous));
    else storage.removeItem(roleKey(advance.convId));
    return readConversationEpoch(storage, advance.convId) === advance.previous;
  } catch {
    return false;
  }
}
