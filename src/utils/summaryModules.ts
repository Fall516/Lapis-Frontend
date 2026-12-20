// 摘要板块中央注册表 + 多角色生成指令构造器。
// 用于"空间页一键生成摘要"弹窗、漫游多角色生成等。所有摘要写入 module_summaries(ai_id, module)。

export interface SummaryModule {
  key: string;        // module_summaries.module 的值
  name: string;       // 中文名（弹窗里勾选显示）
  source: string;     // 数据源/统计口径（拼进生成指令，告诉 AI 读哪张表）
}

// 功能板块（与各页 ModuleSummary 的 module 对齐）
export const SUMMARY_MODULES: SummaryModule[] = [
  { key: 'memory',  name: '记忆中心', source: "companion_memory 未归档 top20，统计 category 分布" },
  { key: 'mumble',  name: '碎碎念',   source: 'mumble_entries top10' },
  { key: 'diary',   name: '日记',     source: 'diary_entries top5' },
  { key: 'music',   name: '点歌',     source: 'song_requests top10' },
  { key: 'mood',    name: '心情',     source: 'mood_entries 近7天，统计心情趋势' },
  { key: 'phone',   name: '看手机',   source: 'app_usage 最近记录 + companion_memory 手机观察' },
  { key: 'roaming', name: '漫游',     source: "companion_memory 中 category='companion_explore' 的完整历史（含已收纳记录）" },
  { key: 'todo',    name: '待办',     source: 'todo_items + pomodoro_records' },
  { key: 'money',   name: '零花钱',   source: 'companion_wallet + wallet_transactions，统计收支' },
  { key: 'qa',      name: '问答',     source: 'daily_qa top10' },
  { key: 'dream',   name: '梦境',     source: 'dream_records top10' },
  { key: 'reading', name: '共读',     source: 'shared_reading + reading_notes' },
  { key: 'doi',     name: '加密手记',  source: 'doi_diary top10' },
  { key: 'countdown', name: '纪念日', source: 'countdown_items 全部，统计已过/未到天数远近' },
  { key: 'persona',  name: '人格空间', source: "companion_state 的 persona_values + 近期 category='companion_felt' 记忆" },
  // 双盲诗已下架（2026-07-12 用户点名"这个功能是没有的"——PoemPage 早已不在路由里，不再出现在任何用户可见清单）
  { key: 'games',    name: '小游戏',   source: "companion_memory 中 category='companion_game' 未归档 top20" },
  // 八九三批：人格空间的两张摘要卡正名——带锁日记以前挂在 'diary' 上错读公开日记表还与日记本页摘要互相覆盖，
  // 漂流瓶以前不在注册表(批量/前端编排都出不了摘要)。数据源与 ENTRY_GEN.diary_space/bottle 写入口径一致。
  { key: 'diary_space', name: '带锁日记', source: "companion_memory 中 category='companion_diary' 未归档 top30" },
  { key: 'bottle',      name: '漂流瓶',   source: "companion_memory 中 category='companion_bottle' 未归档 top30" },
];

export const SUMMARY_MODULE_MAP: Record<string, SummaryModule> =
  Object.fromEntries(SUMMARY_MODULES.map((m) => [m.key, m]));

/**
 * 为单个角色构造"生成多个板块摘要"的指令（发给 AI 后台执行，UPSERT 到 module_summaries）。
 * 强调：① 只读写该 ai_id 的数据，不碰别的角色；② 同时产出 stats（驱动空间页概览图）。
 */
export function buildSummaryPrompt(
  aiId: string,
  roleName: string,
  moduleKeys: string[],
  perModuleBudget = 500,
  totalBudget = 4000,
): string {
  const mods = moduleKeys.map((k) => SUMMARY_MODULE_MAP[k]).filter(Boolean);
  const list = mods
    .map((m, i) => `${i + 1}. ${m.key}（${m.name}）：读取 ${m.source}（一律限定 ai_id='${aiId}'）`)
    .join('\n');
  return (
    `[指令-生成摘要] 为角色「${roleName}」(ai_id='${aiId}') 生成/更新下列板块的摘要与概览统计：\n` +
    `${list}\n\n` +
    `每个板块产出：summary=200字内有温度的自然概括；stats=JSON统计数字（用于空间页“概览图”，按板块给出关键数字如总数/分类占比/趋势）；latest_items=最新5条简要；token_estimate=估算token。\n` +
    `全部 UPSERT 到 module_summaries（ai_id='${aiId}', module=对应板块key, onConflict='ai_id,module'），updated_at=NOW()。\n` +
    `⚠️ 严格只读写 ai_id='${aiId}' 的数据，绝不读写其它角色。token预算：每板块≤${perModuleBudget}，总计≤${totalBudget}。全部做完后告诉我。`
  );
}
