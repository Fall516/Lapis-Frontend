/** 仅明确追忆游戏剧情/讲义/定义时允许点查原件；普通推进动作必须返回 false。 */
export function explicitGameEvidenceQueryIsRelevant(raw: string): boolean {
  const text = String(raw || '').trim();
  if (!text) return false;
  if (/记得|原文|是什么|设定|定义|怎么写|如何写|哪一句|哪一段/.test(text)) return true;
  if (/(上次|之前|前面|刚才|当时|第\s*\d+\s*轮).{0,14}(剧情|跑团|游戏卡|线索|讲义|进展|发生)/i.test(text)) return true;
  if (/(剧情|跑团|coc|游戏卡).{0,10}(玩到哪|什么进展|发生了什么)/i.test(text)) return true;
  return /(讲义|线索).{0,10}(内容|原文|是什么|怎么写)/.test(text);
}
