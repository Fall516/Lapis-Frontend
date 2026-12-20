// 钓鱼独立会话的有界记忆包：同一个TA带着自己的认识去玩，但不复制主聊天逐字历史。
// 只读现有V2记忆/活动/交接卡，10分钟缓存；失败返回空，不阻塞游戏，也不新增LLM调用。
import { fetchContinuityCardV2, fetchStableCoreV2, fetchUnifiedEvents } from './memoryV2';

const cache = new Map<string, { at: number; text: string }>();

export async function fishingMemoryPack(aiId: string): Promise<string> {
  const hit = cache.get(aiId);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.text;
  try {
    const [core, continuity, events] = await Promise.all([
      fetchStableCoreV2(aiId, 6).catch(() => null),
      fetchContinuityCardV2(aiId).catch(() => ''),
      fetchUnifiedEvents(aiId, 24, ['chat']).catch(() => null),
    ]);
    const gameEvents = (events || []).filter((e: any) => e.event_type === 'game').slice(0, 5);
    const parts = [
      core?.length ? `你已经形成、会自然带着的认识：\n${core.map((m) => `- ${String(m.content).slice(0, 180)}`).join('\n')}` : '',
      continuity,
      gameEvents.length ? `你最近真实经历过的游戏片段：\n${gameEvents.map((e: any) => `- ${String(e.summary).slice(0, 180)}`).join('\n')}` : '',
    ].filter(Boolean);
    const text = parts.join('\n\n').slice(0, 2600);
    cache.set(aiId, { at: Date.now(), text });
    return text;
  } catch { return hit?.text || ''; }
}
