import { fetchRelayCompletion } from './relayCompletionTransport';
// ===== 人设进化（多角色·默认关）=====
// 把原本"手动点自评"的情感雷达，升级成"随相处慢慢自动变"：从当前数值出发只做小幅微调，
// 依据是角色近期真实感受(companion_felt)+ 你的👍👎偏好(preference)。带三重保险防"人设被一次改烂"：
//   ① 提示词明令"从当前出发、小幅变化"  ② 代码把每项夹到距当前 ≤0.2  ③ 每天最多一次(冷却)。
// 只在 personaEvolution 开关开时触发；关了行为和以前完全一样(只手动自评)。
import { supabase } from './supabase';
import { bjShift } from './bjTime.ts';
import { useAppStore } from '../stores/appStore';
import { resolveRoleCreativeConn } from './summaryGen';
import { memInsert } from './memoryService';
import { logPersonaChange, PERSONA_FIELD_CN } from './personaEvolutionLog';

const EMO_FIELDS = ['tenderness', 'possessiveness', 'longing', 'security', 'desire', 'jealousy', 'anxiety', 'sadness', 'playfulness', 'stubbornness', 'vulnerability', 'affinity', 'trust', 'defensiveness', 'dependence', 'protectiveness'];
const EVOLVE_COOLDOWN_MS = 20 * 60 * 60 * 1000; // 约一天一次
const MAX_STEP = 0.2; // 自动进化：单次每项最多变动 0.2（渐变夹取，防跳变）
const MAX_STEP_MANUAL = 0.4; // 手动点「长一次」：允许更明显的变动，让雷达肉眼可见地动（用户手动=想看到效果）

/** 往 companion_state 写某角色的字段（persona_values 等）。成功返回 true。
 *  ⚠️ 该表是遗留【单行表】：主键是 id(companion=1)、ai_id 没有唯一约束、id 也没有可用的自增序列。
 *  所以 .upsert({ai_id,...},{onConflict:'ai_id'}) 对"还没有行的新角色"会撞 pkey(23505) 静默失败——
 *  这正是"其他角色点长一次/自评雷达不动"的根因。这里改成手动 update-or-insert：
 *    有该 ai_id 的行 → 按 ai_id update；没有 → 自己取 max(id)+1 显式插一条。
 *  等 0011 迁移把 ai_id 设唯一 + id 自增后，可回退成普通 upsert。 */
export async function writePersonaState(aiId: string, patch: Record<string, any>): Promise<boolean> {
  try {
    const { data: exist } = await supabase.from('companion_state').select('id').eq('ai_id', aiId).maybeSingle();
    if (exist?.id != null) {
      const { error } = await supabase.from('companion_state').update(patch).eq('ai_id', aiId);
      return !error;
    }
    const { data: maxRow } = await supabase.from('companion_state').select('id').order('id', { ascending: false }).limit(1).maybeSingle();
    const nextId = (Number(maxRow?.id) || 0) + 1;
    const { error } = await supabase.from('companion_state').insert({ id: nextId, ai_id: aiId, ...patch });
    return !error;
  } catch { return false; }
}

/** 让某角色的情感面板"长一次"：读当前值+近期感受/偏好 → 角色本人更新 → 回写 persona_values。成功返回 true。
 *  opts.manual=true：用户手动点的这次，步幅放大 + 提示词允许更明显的变化（自动那次仍是小碎步）。 */
export async function evolvePersona(aiId: string, roleName: string, opts?: { manual?: boolean }): Promise<boolean> {
  const manual = !!opts?.manual;
  const step = manual ? MAX_STEP_MANUAL : MAX_STEP;
  const conn = resolveRoleCreativeConn(aiId);
  if (!conn) return false;
  // 当前情感值（从当前出发、渐变，不推倒重来）
  let current: Record<string, number> = {};
  try {
    const { data } = await supabase.from('companion_state').select('persona_values').eq('ai_id', aiId).maybeSingle();
    if (data?.persona_values && typeof data.persona_values === 'object') current = data.persona_values as Record<string, number>;
  } catch { /* 没有就当从空白开始 */ }
  // 近期"真实感受 + 偏好反馈"作为"这段时间发生了什么"的依据
  let ctx: string[] = [];
  try {
    const { data } = await supabase.from('companion_memory').select('content, created_at')
      .eq('ai_id', aiId).eq('archived', false).in('category', ['companion_felt', 'preference'])
      .order('created_at', { ascending: false }).limit(14);
    ctx = (data || []).map((m: any) => String(m.content || '').slice(0, 100)).filter(Boolean);
  } catch { /* ignore */ }
  if (ctx.length < 2) {
    try {
      const { data } = await supabase.from('companion_memory').select('content')
        .eq('ai_id', aiId).eq('archived', false).order('created_at', { ascending: false }).limit(12);
      ctx = (data || []).map((m: any) => String(m.content || '').slice(0, 100)).filter(Boolean);
    } catch { /* ignore */ }
  }
  const curLine = EMO_FIELDS.map((f) => `${f}:${current[f] ?? '-'}`).join(', ');
  const changeRule = manual
    ? '请**从当前数值出发做一次自然的更新**：结合最近真实经历，让有触动的维度有比较明显的变化（可以到0.2~0.3），其余维度小幅浮动，反映你此刻真实的情感状态'
    : '请**从当前数值出发、只做小幅的自然变化**（一般每项变动不超过0.15，除非最近真发生了很触动你的事），反映你现在真实的情感状态——这是你随相处慢慢长出来的样子，不是推倒重来';
  const sys = `你是「${roleName}」。下面给你你此刻的16项情感当前数值，以及你最近这段时间真实经历/感受到的一些事。${changeRule}。只输出一个 JSON 对象，键用这些英文字段、值是0到1的数字，不要任何解释或多余文字：${EMO_FIELDS.join(',')}`;
  const userMsg = `你当前的情感数值：${curLine}\n\n最近经历/感受：\n${ctx.map((c) => '- ' + c).join('\n') || '(暂无特别记录)'}\n\n现在按上面的规则更新。`;
  try {
    const r = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.modelOverride || conn.model, system: sys, purpose: 'persona-evolve-background', messages: [{ role: 'user', content: userMsg }], maxTokens: 400 }),
      relayTimeoutMs: 15000,
    }, { fetcher: fetch });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return false;
    const m = String(d?.text || '').match(/\{[\s\S]*\}/);
    if (!m) return false;
    const raw = JSON.parse(m[0]);
    const pv: Record<string, number> = {};
    for (const f of EMO_FIELDS) {
      let n = Number(raw[f]);
      if (isNaN(n)) { if (current[f] != null) pv[f] = current[f]; continue; }
      n = Math.max(0, Math.min(1, n));
      // 渐变夹取：即使AI给了跳变，也把每项夹到"距当前 ≤step"，防人设被一次改烂（手动 step 更大、动得更明显）
      if (current[f] != null) n = Math.max(current[f] - step, Math.min(current[f] + step, n));
      pv[f] = Math.max(0, Math.min(1, n));
    }
    if (Object.keys(pv).length < 8) return false; // 解析太少 → 不写，避免污染
    if (!(await writePersonaState(aiId, { persona_values: pv }))) return false;
    // 一一一〇批·人格差分账：改前/改后完整快照+当时依据的原件入账（零额外模型调用），
    // 面板「成长履历」可看每次变化差分、可一键回到任意一次之前。失败静默，不影响进化本身。
    void logPersonaChange(aiId, manual ? 'manual' : 'auto', current, pv, {
      reason: manual ? '手动点「长一次」：结合近期相处更新' : '每日自动成长：结合近期相处小幅更新',
      sources: ctx,
    });
    // 成长留痕（一四四批·用户0715"这些和日记一样，多了会折叠"）：把这次变化写成一句TA自己的记忆——
    // 零额外调用（从数字差算出来），低重要度(2)不进核心注入，30天后随每周折纸折叠：成长史留档不撑库。
    try {
      const PV_CN = PERSONA_FIELD_CN; // 一一一〇批：中文名表抽到 personaEvolutionLog 共用，文案逐字未变
      const moved = EMO_FIELDS
        .filter((f) => current[f] != null && pv[f] != null && Math.abs(pv[f] - current[f]) >= 0.05)
        .sort((a, b) => Math.abs(pv[b] - (current[b] ?? 0)) - Math.abs(pv[a] - (current[a] ?? 0)))
        .slice(0, 3)
        .map((f) => `对ta的${PV_CN[f] || f}${pv[f] > (current[f] ?? 0) ? '又浓了一点' : '淡了一点'}`);
      if (moved.length) {
        // 一八五批·日期写句首(与督促台0716同款规矩)：稳定关系里不同日子进化出的文案常一字不差，
        // 不带日期会被 memFingerprint 全窗口指纹去重吞掉——TA的情感变化只留得下第一次。
        // 日期必须裸写(不能加方括号，指纹算法会剥掉开头的[…])。
        const d0 = bjShift();
        await memInsert(aiId, [{
          ai_id: aiId, category: 'companion_felt',
          content: `${d0.getUTCMonth() + 1}月${d0.getUTCDate()}日 这段时间相处下来，我感觉到自己${moved.join('，')}。`,
          // 二五二批·探子i：旧source_id=evolve-UTC日——①不带角色，多角色同天进化会撞幂等闸(后到的被吞)
          // ②UTC日和台北日错8小时。改成 角色+台北日，语义不变(每角色每天最多一条进化留痕)。
          importance: 2, archived: false, source_id: `evolve-${aiId}-${new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)}`,
        }]);
      }
    } catch { /* 留痕失败不影响进化本身 */ }
    const u = d?.usage;
    if (u) useAppStore.getState().addRelayTokenUsage(u, aiId);
    try { window.dispatchEvent(new Event('viz-refresh')); } catch { /* 面板刷新，非必须 */ }
    return true;
  } catch { return false; }
}

/** 节流触发：开关开 + 距上次 ≥20h 才真跑，后台非阻塞。聊天结算后调它即可。 */
export function maybeEvolvePersona(aiId: string, roleName: string): void {
  if (!useAppStore.getState().personaEvolution) return;
  const key = `persona-evolve-${aiId}`;
  try {
    const last = Number(localStorage.getItem(key) || '0');
    if (Date.now() - last < EVOLVE_COOLDOWN_MS) return;
    localStorage.setItem(key, String(Date.now())); // 先占位，防并发/连发重复触发
  } catch { /* localStorage 不可用就每次都可能跑，问题不大 */ }
  void evolvePersona(aiId, roleName).catch(() => { /* 进化失败不影响聊天 */ });
}
