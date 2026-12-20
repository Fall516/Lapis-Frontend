import type { MemoryEventInput } from './memoryV2';

/**
 * 功能板块保存后的共同时间线事件。
 * 与长期记忆使用同一个角色ai_id和同一个板块行id；纯结构化、零模型。
 */
export function buildBoardActivityEvent(
  aiId: string,
  table: string,
  id: unknown,
  label: string,
  brief: string,
  at = Date.now(),
): MemoryEventInput | null {
  const role = String(aiId || '').trim();
  const source = String(table || '').trim();
  const summary = `[${String(label || '板块').trim()}] ${String(brief || '').replace(/\s+/g, ' ').trim()}`.slice(0, 180);
  const sourceRef = String(id ?? '').trim();
  if (!role || !source || !sourceRef || summary.length < 4 || !Number.isFinite(at) || at <= 0) return null;
  return {
    ai_id: role,
    event_type: 'memory',
    event_at: new Date(at).toISOString(),
    source_kind: source,
    source_ref: sourceRef,
    actor_role: 'shared',
    summary,
    importance: 2,
    eligible_for_memory: false,
    payload: { board: source },
  };
}
