export type MemoryPriorityLane = 'critical' | 'durable' | 'synthesis' | 'stable' | 'open';

export interface MemoryPriorityRow {
  id?: string | number | null;
  content?: string | null;
  importance?: number | null;
  cognitive_type?: string | null;
  source_id?: string | null;
  source_ref?: string | null;
  source_kind?: string | null;
  derived_kind?: string | null;
  memory_lane?: MemoryPriorityLane;
  [key: string]: unknown;
}

function rowKey(row: MemoryPriorityRow): string {
  if (row.id !== undefined && row.id !== null) return `id:${row.id}`;
  return `text:${String(row.content || '').replace(/\s+/g, '')}`;
}

/**
 * “重要”不是一张全库总榜。显式高重要度先完整进入候选，再给稳定认识和未完成事项各留独立赛道；
 * 同一认知类型设配额，避免几百条自动偏好/情绪或折叠摘要把其它记忆全部挤掉。
 * 这里只扩大本地候选，最终注入对话的记忆数量仍由 memoryService 的 MAX_TOTAL=6 控制。
 */
export function balanceMemoryPriorityRows(
  criticalRows: MemoryPriorityRow[],
  stableRows: MemoryPriorityRow[],
  openRows: MemoryPriorityRow[],
  limit = 260,
  durableRows: MemoryPriorityRow[] = [],
  synthesizedRows: MemoryPriorityRow[] = [],
): MemoryPriorityRow[] {
  const cap = Math.max(24, Math.min(320, Math.round(limit) || 260));
  const out: MemoryPriorityRow[] = [];
  const seen = new Set<string>();
  const add = (row: MemoryPriorityRow, lane: MemoryPriorityLane): boolean => {
    if (out.length >= cap || !String(row?.content || '').trim()) return false;
    const key = rowKey(row);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    out.push({ ...row, memory_lane: lane });
    return true;
  };

  // 当前库高重要度原件约百余条：在320的硬上限内尽量全部纳入，不再只见“总榜前40”。
  for (const row of criticalRows) add(row, 'critical');

  // 4–6分是“值得长期找得到、但不该常驻system”的中段。过去它们离开最近80条后没有独立入口；
  // 先按来源/认知类型各取少量，再补到最多32条，扩大本地候选但不扩大最终6条注入。
  const durableCap = Math.min(32, Math.max(12, Math.floor(cap / 8)));
  let durableAdded = 0;
  const durableGroupCount = new Map<string, number>();
  for (const row of durableRows) {
    if (durableAdded >= durableCap) break;
    const group = `${String(row.source_kind || 'other')}|${String(row.cognitive_type || 'other')}`;
    if ((durableGroupCount.get(group) || 0) >= 6) continue;
    if (add(row, 'durable')) {
      durableAdded++;
      durableGroupCount.set(group, (durableGroupCount.get(group) || 0) + 1);
    }
  }
  for (const row of durableRows) {
    if (durableAdded >= durableCap) break;
    if (add(row, 'durable')) durableAdded++;
  }

  // 已进入 settled/deep/schema 的折叠认识不再全局失明，但只给一个很小的独立配额。
  // 查询层还会要求 folded + importance>=6；这里每种认知最多3条、总共最多12条，
  // 既能找回“这个人/这段关系是谁”的浓缩认识，也不会让机械摘要重新淹没原件。
  const synthesisTypeCount = new Map<string, number>();
  let synthesisAdded = 0;
  for (const row of synthesizedRows) {
    if (synthesisAdded >= 12) break;
    const type = String(row.cognitive_type || 'other');
    if ((synthesisTypeCount.get(type) || 0) >= 3) continue;
    if (add(row, 'synthesis')) {
      synthesisAdded++;
      synthesisTypeCount.set(type, (synthesisTypeCount.get(type) || 0) + 1);
    }
  }

  // 稳定认识按认知类型轮流取。每型最多8条，防 preference_boundary/episodic 单类垄断。
  const stableTypeCount = new Map<string, number>();
  for (const row of stableRows) {
    const type = String(row.cognitive_type || 'other');
    if ((stableTypeCount.get(type) || 0) >= 8) continue;
    if (add(row, 'stable')) stableTypeCount.set(type, (stableTypeCount.get(type) || 0) + 1);
  }

  // 未完成事项最后补独立赛道；它不需要先被打成 importance>=4 才有资格出现。
  for (const row of openRows) add(row, 'open');
  return out;
}

/**
 * 不同写入来源的 raw importance 不能直接横比。这里只给轻微信号校准，不覆盖主题相关度：
 * 手动记忆/真实原件略加可信度，机械折叠和宽松 turngate 自动规则略降，避免再次垄断。
 */
export function memorySourceCalibration(row: MemoryPriorityRow): number {
  const source = String(row.source_id || row.source_ref || '');
  const derived = String(row.derived_kind || '');
  if (source === 'manual' || derived === 'manual') return 0.18;
  if (derived === 'original') return 0.08;
  if (derived === 'evolved') return 0.12;
  if (derived === 'folded' || /^(?:fold|srvfold|lightfold|age|cluster):/.test(source)) return -0.22;
  if (/^turngate:/.test(source)) return -0.12;
  return 0;
}

/**
 * 摘要的重要度代表“这一组整体有多重要”，不能复制组内单条最高分。
 * 用最高、次高和均值的稳健合成，避免一条10分把一整组机械摘要都复制成10分。
 */
export function inheritedSummaryImportance(
  values: Array<number | null | undefined>,
  cap = 8,
): number {
  const scores = values.map(Number).filter(Number.isFinite).map((n) => Math.max(0, Math.min(10, n))).sort((a, b) => b - a);
  if (!scores.length) return 1;
  if (scores.length === 1) return Math.min(cap, Math.max(1, Math.round(scores[0])));
  const mean = scores.reduce((sum, value) => sum + value, 0) / scores.length;
  return Math.min(cap, Math.max(1, Math.round((scores[0] + scores[1] + mean) / 3)));
}
