// ===== 记忆中心「按意思找」——纯读侧语义搜索（八八〇批） =====
// 复用聊天检索线的同一套零件：/api/embed（服务器代理免费 bge-m3，密钥不出服务器）
// + match_role_memory RPC + 与聊天线同款的 0.40 相似度地板。
// 零订阅额度（不走 Claude/GPT/自定义API 任何一条通道）、纯只读零写入，
// 结果只用于记忆中心页面显示，不进任何 prompt / 动态尾（缓存结构零接触）。
// 嵌入失败/超时/RPC失败一律返回 null → 调用方无缝退回纯关键词线，绝不因语义线不可用而卡住搜索。

import { supabase } from './supabase';
import { embedOne, toVectorLiteral } from './embed';
import {
  collectSemanticHits, pickSimilarIds, SEMANTIC_PER_ROLE, SEMANTIC_ROLE_CAP, SEMANTIC_TOTAL_CAP, SIMILAR_COUNT,
} from './memorySemanticSearchCore.ts';

export {
  collectSemanticHits, dedupeSemanticHits, pickSimilarIds, SEMANTIC_PER_ROLE, SEMANTIC_ROLE_CAP, SEMANTIC_SIM_FLOOR, SEMANTIC_TOTAL_CAP, SIMILAR_COUNT, SIMILAR_DUP_FLOOR,
} from './memorySemanticSearchCore.ts';

/** 一条语义命中的完整原件行（companion_memory 字段 + 相似度）。 */
export interface SemanticSearchRow {
  id: number;
  ai_id: string;
  category: string | null;
  content: string;
  importance: number | null;
  created_at: string;
  archived: boolean | null;
  source_id: string | null;
  last_recalled_at: string | null;
  similarity: number;
}

/**
 * 主入口：把搜索词嵌入 → 逐角色跑 match_role_memory → 按 id 取回完整原件行（带相似度，按相似度降序）。
 * 返回 null = 语义线不可用（嵌入失败/超时/查询失败），调用方应回退纯关键词结果；返回 [] = 语义线正常但没有相近记忆。
 */
export async function semanticMemorySearch(aiIds: string[], text: string, timeoutMs = 6000): Promise<SemanticSearchRow[] | null> {
  const t = (text || '').trim();
  // 搜索框是用户主动动作，两字中文词（如"搬家"）就值得嵌入；聊天线的<3字闸门是自动轮次的成本闸，语义不同。
  if (t.length < 2) return null;
  const roleIds = [...new Set((aiIds || []).filter(Boolean))].slice(0, SEMANTIC_ROLE_CAP);
  if (!roleIds.length) return null;
  const vec = await embedOne(t, timeoutMs);
  if (!vec) return null;
  const lit = toVectorLiteral(vec);
  const perRole = await Promise.all(roleIds.map(async (aiId) => {
    try {
      const { data, error } = await supabase.rpc('match_role_memory', {
        query_embedding: lit, match_ai_id: aiId, match_count: SEMANTIC_PER_ROLE,
      }).abortSignal(AbortSignal.timeout(timeoutMs));
      return error || !Array.isArray(data) ? [] : (data as any[]);
    } catch { return []; }
  }));
  const best = collectSemanticHits(perRole);
  if (!best.size) return [];
  const ids = [...best.entries()].sort((a, b) => b[1] - a[1]).slice(0, SEMANTIC_TOTAL_CAP).map(([id]) => id);
  try {
    // RPC 只回检索字段；渲染卡片需要完整原件（分类/时间/归档态），补一次有界的按 id 查询。
    const { data, error } = await supabase.from('companion_memory')
      .select('id,ai_id,category,content,importance,created_at,archived,source_id,last_recalled_at')
      .in('id', ids);
    if (error || !Array.isArray(data)) return null;
    return (data as any[])
      .map((r) => ({ ...r, id: Number(r.id), similarity: best.get(Number(r.id)) || 0 }) as SemanticSearchRow)
      .sort((a, b) => b.similarity - a.similarity);
  } catch { return null; }
}

// ---- 八八四批·「找相似」——单条记忆一键就近查找 ----

/**
 * 给记忆中心「找相似」用：以一条记忆为原点，在同一角色内找意思相近的其他原件。
 * 省额度的关键：优先直接复用该行在 companion_memory.embedding 里已存的向量（零嵌入调用）；
 * 只有没存向量的行（纯V2上层认识、还没被 embedBackfill 回填的行）才退回免费嵌入线嵌一次正文。
 * 收纳行的向量在收纳时已置空、天然不会被命中（与恢复→重嵌回填的八八一批契约一致）。
 * 返回 null = 向量线不可用；返回 [] = 正常但没有相近记忆。纯只读，不写任何表、不进任何 prompt。
 */
export async function similarToMemory(
  item: { legacy_id?: number | null; ai_id?: string; content?: string },
  timeoutMs = 6000,
): Promise<SemanticSearchRow[] | null> {
  const aiId = String(item?.ai_id || '').trim();
  if (!aiId) return null;
  const selfId = item?.legacy_id != null && Number.isFinite(Number(item.legacy_id)) ? Number(item.legacy_id) : null;
  let lit: string | null = null;
  if (selfId != null) {
    try {
      const { data } = await supabase.from('companion_memory').select('embedding').eq('id', selfId).limit(1)
        .abortSignal(AbortSignal.timeout(timeoutMs));
      const stored = (data as any[])?.[0]?.embedding;
      if (typeof stored === 'string' && stored.length > 2) lit = stored;
    } catch { /* 存量向量读不到就走兜底嵌入线 */ }
  }
  if (!lit) {
    const text = String(item?.content || '').trim();
    if (text.length < 2) return null;
    const vec = await embedOne(text, timeoutMs);
    if (!vec) return null;
    lit = toVectorLiteral(vec);
  }
  let rows: any[];
  try {
    const { data, error } = await supabase.rpc('match_role_memory', {
      query_embedding: lit, match_ai_id: aiId, match_count: SIMILAR_COUNT + 4,
    }).abortSignal(AbortSignal.timeout(timeoutMs));
    if (error || !Array.isArray(data)) return null;
    rows = data as any[];
  } catch { return null; }
  const picks = pickSimilarIds(collectSemanticHits([rows]), selfId);
  if (!picks.length) return [];
  const sims = new Map(picks);
  try {
    const { data, error } = await supabase.from('companion_memory')
      .select('id,ai_id,category,content,importance,created_at,archived,source_id,last_recalled_at')
      .in('id', picks.map(([id]) => id));
    if (error || !Array.isArray(data)) return null;
    return (data as any[])
      .map((r) => ({ ...r, id: Number(r.id), similarity: sims.get(Number(r.id)) || 0 }) as SemanticSearchRow)
      .sort((a, b) => b.similarity - a.similarity);
  } catch { return null; }
}
