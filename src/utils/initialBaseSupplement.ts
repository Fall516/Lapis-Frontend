import { selectDailyMemoryLines } from './dailyMemoryBudget.ts';

export interface BaseSupplementLimits { dailyMemoryChars: number; ambientMemoryLines: number }

const EPISODE_MARK = '〔情节〕';

/** 初始底座待送达的那一轮：在本轮同一批候选里补上普通预算没装下、底座预算装得下的记忆。
 * 普通注入原样不动；补充与已发的普通行合计不超过底座的条数与字数（普通框架也算在内），
 * 计费规则与 selectDailyMemoryLines 一致：整条不裁剪，情节不占字数但整轮只带 1 篇。 */
export function selectBaseSupplementLines(candidates: readonly string[], sent: readonly string[],
  limits: BaseSupplementLimits, frameChars: number, sentFrameChars = 0): string[] {
  const room = Math.max(0, Math.floor(limits.ambientMemoryLines) - sent.length);
  if (!room) return [];
  const taken = new Set(sent);
  const episodeSent = sent.some((line) => line.includes(EPISODE_MARK));
  let spent = sent.length ? Math.max(0, sentFrameChars) : 0;
  sent.forEach((line, index) => { if (!line.includes(EPISODE_MARK)) spent += line.length + (index ? 1 : 0); });
  const pool = candidates.filter((line) => line && !taken.has(line) && !(episodeSent && line.includes(EPISODE_MARK)));
  return selectDailyMemoryLines(pool, limits.dailyMemoryChars - spent, frameChars, false).slice(0, room);
}
