const GROUP_RE = /群聊|群里|群中|大家(?:刚才|之前|上次)?说|我们(?:在)?群|聊天室里/;
const GAME_RE = /游戏|小游戏|玩过|一起玩|对局|这局|那局|上局|跑团|剧情卡|平行时空|钓鱼|种地|农场|五子棋|斗地主|塔防/;

export type ActivityRecallType = 'group_chat' | 'game' | null;

export function groupRecallIsRelevant(query: string): boolean {
  return GROUP_RE.test(String(query || ''));
}

export function activityRecallType(query: string): ActivityRecallType {
  const value = String(query || '');
  if (GROUP_RE.test(value)) return 'group_chat';
  if (GAME_RE.test(value)) return 'game';
  return null;
}

/**
 * 普通跨板块连续性只看3天；用户明确问群聊或游戏时，才把对应原事件窗口扩到180天。
 * 这是按需读取，仍只注入最多10条，不会让每轮都携带半年活动。
 */
export function activityEventCutoffMs(eventType: string, query: string): number {
  const explicitType = activityRecallType(query);
  return (eventType === 'group_chat' && explicitType === 'group_chat')
    || (eventType === 'game' && explicitType === 'game')
    ? 180 * 86400000
    : 3 * 86400000;
}
