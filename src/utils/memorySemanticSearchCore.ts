// ===== 「按意思找」纯逻辑核（八八〇批） =====
// 零依赖纯函数，供 memorySemanticSearch.ts 入口调用；单独成文件是为了契约测试能在 node 里直接 import
//（入口文件引 supabase 客户端，模块顶层有 import.meta.env，测试运行时进不来）。

/** 与聊天检索线同款地板：bge-m3 余弦 < 0.40 基本是"意思不沾边"的噪声。 */
export const SEMANTIC_SIM_FLOOR = 0.40;
/** 全部角色视图也有界：最多同时查 8 个角色。 */
export const SEMANTIC_ROLE_CAP = 8;
/** 每个角色取前 20 条语义命中。 */
export const SEMANTIC_PER_ROLE = 20;
/** 合并后总量封顶 60，防止一次搜索打出无界查询。 */
export const SEMANTIC_TOTAL_CAP = 60;

/** 纯函数：多角色 RPC 结果合并——同一条记忆保留最高相似度，低于地板的丢弃。 */
export function collectSemanticHits(perRoleRows: any[][], floor = SEMANTIC_SIM_FLOOR): Map<number, number> {
  const best = new Map<number, number>();
  for (const rows of perRoleRows || []) {
    if (!Array.isArray(rows)) continue;
    for (const m of rows) {
      const id = Number(m?.id);
      const sim = Number(m?.similarity ?? 0);
      if (!Number.isFinite(id) || !(sim >= floor)) continue;
      if ((best.get(id) || 0) < sim) best.set(id, sim);
    }
  }
  return best;
}

// ---- 八八四批·「找相似」（单条记忆就近查找） ----

/** 相似度高于这个值基本是同一件事换了说法，界面标「疑似同一件事」提示用户治理重复。 */
export const SIMILAR_DUP_FLOOR = 0.92;
/** 「找相似」每次最多显示 8 条，有界查询。 */
export const SIMILAR_COUNT = 8;

/** 纯函数：从 RPC 命中里挑出给「找相似」显示的 id——去掉这条记忆自己，按相似度降序封顶。 */
export function pickSimilarIds(best: Map<number, number>, selfId: number | null, cap = SIMILAR_COUNT): [number, number][] {
  return [...best.entries()]
    .filter(([id]) => selfId == null || id !== selfId)
    .sort((a, b) => b[1] - a[1])
    .slice(0, Math.max(1, cap));
}

/** 纯函数：把语义命中和关键词结果去重——关键词线已有的（legacy_id 同号或内容一字不差）不再重复出现。 */
export function dedupeSemanticHits<T extends { id: number; content: string }>(
  hits: T[],
  existing: { legacy_id?: number | null; content?: string }[],
): T[] {
  const ids = new Set<number>();
  const texts = new Set<string>();
  for (const r of existing || []) {
    const lid = Number(r?.legacy_id);
    if (r?.legacy_id != null && Number.isFinite(lid)) ids.add(lid);
    const t = String(r?.content || '').trim();
    if (t) texts.add(t);
  }
  return (hits || []).filter((h) => !ids.has(h.id) && !texts.has(String(h.content || '').trim()));
}
