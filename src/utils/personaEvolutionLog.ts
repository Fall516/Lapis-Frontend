// ===== 人格变化证据差分账（一一一〇批）=====
// persona_values（人格面板情感雷达的数据源）有三条写入路径：自动/手动进化(personaEvolve)、
// 面板全量自评(PersonaPanel.rescoreRadar)、聊天[情感:]暗号(chatStore)。以前改完只剩终值——
// 被一次坏输出改烂了只能靠猜"以前是多少"。现在每次改动记一笔：改前/改后完整快照 + 缘由 +
// 当时依据的感受原件片段，面板「成长履历」能看每次差分、也能一键回到任意一次之前(回退也记账)。
// 纪律：①记账失败绝不影响主写入(静默吞错)；②零额外模型调用(内容全是主流程现成数据)；
// ③每角色只留最近80条、写入时顺手修剪(表恒小，久档在每周记忆云备份里)；④id 由前端生成
//   (pel-时间戳36进制-随机，与 persona_materials 文本主键同款——恢复备份整行原样插回，无自增序列可错位)。
// supabase 走动态 import：本模块顶层零副作用，node --test 契约测试可直接 import 真测 personaDiff。

export type PersonaLogMode = 'auto' | 'manual' | 'rescore' | 'chat' | 'revert';

export interface PersonaLogEntry {
  id: string;
  ai_id: string;
  mode: PersonaLogMode;
  before_values: Record<string, number>;
  after_values: Record<string, number>;
  reason: string | null;
  sources: string[] | null;
  created_at: string;
}

const KEEP_PER_ROLE = 80; // 自动进化≈每天最多1条，80条≈两个多月成长史，回看回退都够

export const PERSONA_LOG_MODE_CN: Record<PersonaLogMode, string> = {
  auto: '自动成长', manual: '手动长一次', rescore: '全量自评', chat: '聊天自评', revert: '回退',
};

// 16项情感字段的中文名（原在 personaEvolve 里私有，抽出来给差分账UI共用，单一真相源）
export const PERSONA_FIELD_CN: Record<string, string> = {
  tenderness: '温柔', possessiveness: '占有欲', longing: '想念', security: '安全感',
  desire: '渴望', jealousy: '吃醋', anxiety: '不安', sadness: '低落',
  playfulness: '爱闹', stubbornness: '固执', vulnerability: '柔软', affinity: '亲近',
  trust: '信任', defensiveness: '防备', dependence: '依赖', protectiveness: '保护欲',
};

// 中文别名反查：温柔→tenderness…（一一七〇批：TA即兴发[情感:]暗号常用中文名，两边都认）
const CN_TO_FIELD: Record<string, string> = Object.fromEntries(
  Object.entries(PERSONA_FIELD_CN).map(([en, cn]) => [cn, en]),
);

/** 清洗一份"TA报上来的情感键值"为合法 persona_values 片段（一一七〇批）。
 *  ①键白名单：只认16项正名(英文大小写不拘)或其中文别名，别的键静默丢弃——雷达与性格延续都只读这16项，
 *    历史上junk键只是隐形占库，并集合入时代若不清会永久滚存；②值：解析不出丢弃；(1,100]按百分制÷100
 *    （TA即兴常报"温柔=75"，旧逻辑会夹成1.0满格）；最后夹进0..1。 */
export function sanitizePersonaValues(raw: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k0, v] of Object.entries(raw || {})) {
    const k1 = String(k0).trim();
    const k = PERSONA_FIELD_CN[k1] ? k1 : PERSONA_FIELD_CN[k1.toLowerCase()] ? k1.toLowerCase() : CN_TO_FIELD[k1];
    if (!k) continue;
    let n = typeof v === 'number' ? v : parseFloat(String(v));
    if (isNaN(n)) continue;
    if (n > 1 && n <= 100) n = n / 100;
    out[k] = Math.max(0, Math.min(1, n));
  }
  return out;
}

async function sb() { return (await import('./supabase')).supabase; }

/** 两份 persona_values 的差分：[字段, 旧值|null, 新值|null]，按变化幅度降序；浮点噪声(<0.005)不算变化。 */
export function personaDiff(before: Record<string, number>, after: Record<string, number>): [string, number | null, number | null][] {
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  const out: [string, number | null, number | null][] = [];
  for (const k of keys) {
    const b = typeof before?.[k] === 'number' && !isNaN(before[k]) ? before[k] : null;
    const a = typeof after?.[k] === 'number' && !isNaN(after[k]) ? after[k] : null;
    if (b === a) continue;
    if (b != null && a != null && Math.abs(a - b) < 0.005) continue;
    out.push([k, b, a]);
  }
  out.sort((x, y) => Math.abs((y[2] ?? 0) - (y[1] ?? 0)) - Math.abs((x[2] ?? 0) - (x[1] ?? 0)));
  return out;
}

/** 记一笔人格变化账。前后无实变不写；失败静默（绝不影响人格更新主写入）。 */
export async function logPersonaChange(
  aiId: string, mode: PersonaLogMode,
  before: Record<string, number>, after: Record<string, number>,
  opts?: { reason?: string; sources?: string[] },
): Promise<void> {
  try {
    if (!aiId || !personaDiff(before, after).length) return;
    const db = await sb();
    const id = `pel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const { error } = await db.from('persona_evolution_log').insert({
      id, ai_id: aiId, mode,
      before_values: before || {}, after_values: after || {},
      reason: (opts?.reason || '').slice(0, 300) || null,
      sources: opts?.sources?.length ? opts.sources.slice(0, 8).map((s) => String(s).slice(0, 120)) : null,
    });
    if (error) return;
    // 顺手修剪：只留最近 KEEP_PER_ROLE 条（久档在每周记忆云备份里，表恒小不撑库）
    const { data: extra } = await db.from('persona_evolution_log').select('id')
      .eq('ai_id', aiId).order('created_at', { ascending: false }).range(KEEP_PER_ROLE, KEEP_PER_ROLE + 49);
    const ids = (extra || []).map((r: any) => r.id).filter(Boolean);
    if (ids.length) await db.from('persona_evolution_log').delete().in('id', ids);
  } catch { /* 记账失败不影响人格更新本身 */ }
}

/** 读某角色最近的成长账（新→旧）。失败返回空数组。 */
export async function fetchPersonaLog(aiId: string, limit = 30): Promise<PersonaLogEntry[]> {
  try {
    const db = await sb();
    const { data } = await db.from('persona_evolution_log').select('*')
      .eq('ai_id', aiId).order('created_at', { ascending: false }).limit(limit);
    return (data || []) as PersonaLogEntry[];
  } catch { return []; }
}
