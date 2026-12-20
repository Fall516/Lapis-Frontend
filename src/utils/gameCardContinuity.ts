import type { Message } from '../types';

// 游戏卡里的角色仍是聊天页里的同一个人。开局只截一份最近原话快照，整局复用：
// 既让TA记得进游戏前正在聊什么，也不让每轮 system 随聊天库变化、反复打碎前缀缓存。
export function buildRecentGameCardChatContext(
  messages: Message[],
  aiId: string,
  userName: string,
  roleName: string,
  maxRows = 12,
  maxChars = 2200,
): string {
  const rows = messages
    .filter((m) => !m.roomId && !m.isSystem && (m.aiId || 'companion') === aiId && String(m.content || '').trim())
    .slice(-Math.max(1, maxRows))
    .map((m) => `${m.role === 'user' ? userName : roleName}：${String(m.content).replace(/\s+/g, ' ').trim().slice(0, 520)}`);
  const kept: string[] = [];
  let used = 0;
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const line = rows[i];
    if (kept.length && used + line.length + 1 > maxChars) break;
    kept.unshift(line.slice(0, Math.max(1, maxChars - used)));
    used += line.length + 1;
  }
  if (!kept.length) return '';
  return `你和${userName}在进入游戏前的近期聊天原话（这是你们真实发生过的聊天，不是卡内剧情）：\n${kept.join('\n')}`;
}
