/**
 * 记忆相关 AI 任务的通道归属。
 *
 * 红线：只要模型输出会决定角色记住什么、舍弃什么，或改变角色如何理解关系/自己，
 * 就只能走角色本身的通道；系统 AI 只能做不改写角色记忆含义的只读或技术性工作。
 */
export type MemoryAiTask =
  | 'turn-capture'
  | 'distill'
  | 'distill-format'
  | 'fold'
  | 'core-fold'
  | 'age-compress'
  | 'cluster-merge'
  | 'vibe'
  | 'persona-evolve'
  | 'persona-legacy'
  | 'recall-rerank'
  | 'memory-checkup'
  | 'inspection-report'
  | 'module-summary'
  | 'room-digest';

export type MemoryAiOwner = 'role' | 'system';

const ROLE_OWNED_TASKS = new Set<MemoryAiTask>([
  'turn-capture',
  'distill',
  'fold',
  'core-fold',
  'age-compress',
  'cluster-merge',
  'vibe',
  'persona-evolve',
  'persona-legacy',
]);

export function memoryAiOwner(task: MemoryAiTask): MemoryAiOwner {
  return ROLE_OWNED_TASKS.has(task) ? 'role' : 'system';
}

/**
 * 角色任务绝不回退系统 AI；系统任务也不会偷用角色额度。
 * 没有对应通道就返回 null，由调用方跳过或提示配置，不能跨边界代写。
 */
export function selectMemoryAiConnection<T>(
  task: MemoryAiTask,
  roleConnection: T | null | undefined,
  systemConnection: T | null | undefined,
): T | null {
  return (memoryAiOwner(task) === 'role' ? roleConnection : systemConnection) ?? null;
}
