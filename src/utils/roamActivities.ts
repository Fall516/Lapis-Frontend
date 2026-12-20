export const ROAM_ACTIVITY_OPTIONS = [
  { id: 'browse', label: '随手逛网', costHint: '选中搜索时+1轮' },
  { id: 'records', label: '翻记录', costHint: '基础轮内' },
  { id: 'organize', label: '整理记忆', costHint: '现有轮内自主裁决' },
  { id: 'write', label: '写点东西', costHint: '基础轮内' },
  { id: 'forum', label: '逛论坛', costHint: '基础轮内' },
  { id: 'fishing', label: '去钓鱼', costHint: '基础轮内' },
  { id: 'farming', label: '忙农场', costHint: '基础轮内' },
  { id: 'rest', label: '自己待会', costHint: '基础轮内' },
  { id: 'postcard', label: '寄明信片', costHint: '生图另算' },
  { id: 'peek', label: '看一眼你', costHint: '选中时+1轮' },
  { id: 'phone', label: '玩玩手机', costHint: '基础轮内' },
  { id: 'xhs', label: '逛小红书', costHint: '需独立开启，活动轮另计' },
  { id: 'wearable', label: '碰一碰手腕', costHint: '基础轮内' },
  { id: 'work', label: '写连载', costHint: '额外多轮' },
  { id: 'town', label: '逛小镇', costHint: '常见再约6轮' },
  { id: 'chatroom', label: '去聊天室', costHint: '常见再约6轮' },
  { id: 'garden', label: '逛花园', costHint: '游戏持续' },
] as const;

export type RoamActivityId = (typeof ROAM_ACTIVITY_OPTIONS)[number]['id'];

const VALID = new Set<string>(ROAM_ACTIVITY_OPTIONS.map((item) => item.id));
export const DEFAULT_ROAM_ACTIVITIES: RoamActivityId[] = ROAM_ACTIVITY_OPTIONS.map((item) => item.id);
// 只收窄用户主动选择的活动池，不改变旧角色默认值，也不关闭任何功能。
// 这组动作都能在漫游基础生成内结算，不会再嵌套GPT文字轮或另开生图。
export const LOW_USAGE_ROAM_ACTIVITIES: RoamActivityId[] = [
  'records', 'write', 'forum', 'fishing', 'farming', 'rest', 'wearable',
];

/** 花园游戏是独立于“逛花园”社交活动的角色级开关，旧角色默认关闭。 */
export const GARDEN_GAME_OPTION = {
  id: 'garden-games' as const,
  label: '花园游戏/打牌',
  costHint: '开启后等真实牌局结束',
};

/** 老角色没有该字段时保持原行为：全部活动都可选；坏值/空数组也安全回到全部。 */
export function normalizeRoamActivities(value: unknown): RoamActivityId[] {
  if (!Array.isArray(value)) return [...DEFAULT_ROAM_ACTIVITIES];
  const next = [...new Set(value.map(String).filter((id): id is RoamActivityId => VALID.has(id)))];
  return next.length ? next : [...DEFAULT_ROAM_ACTIVITIES];
}

/**
 * 纯 CLI 漫游在用户开始聊天后整轮让路；开始漫游之前的旧聊天不算碰撞。
 * 后端通道使用同一判定，避免三种通道行为分叉。
 */
export function shouldYieldRoamForRecentChat(
  lastUserTs: number,
  roamStartedAt: number | null,
  now = Date.now(),
  quietWindowMs = 15 * 60_000,
): boolean {
  if (!lastUserTs || !roamStartedAt) return false;
  if (lastUserTs < roamStartedAt) return false;
  return now - lastUserTs < quietWindowMs;
}
