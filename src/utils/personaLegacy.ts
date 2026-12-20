import { fetchRelayCompletion } from './relayCompletionTransport';
// ── 人格保存·冻结与传承（2026-07-17 第一九二批）──
// 设计定稿（用户0716晚拍板·轻量迁移层）：
//   ① 换模型/换通道那一刻自动冻结一份「传承快照」——纯本地采集，零 AI 调用、零服务器、用户零操作；
//   ② 快照内容 = 当时的通道标签 + vibe + 情感自评 + 6~10 组真实对话往返（喜欢过的优先）+ 可选 TA 亲笔信；
//   ③ 传承开关开着时，每个新会话（会话钥匙变了）在动态尾注入一次，软措辞（"这是你自己的过去"），
//      不逐轮重复——会话换血后新会话会自动补注一次，所以撑得过换血；用户觉得"找回来了"就关掉；
//   ④ 快照生成后顺手推 GitHub 私有备份仓（复用聊天备份通道，事件驱动一次推送，无定时任务）。
// 软策略红线：注入永远是"你自己留下的存档"，绝不写"你必须这样说话"。
import { supabase } from './supabase';
import { bjDayKey } from './bjTime.ts';
import { DEFAULT_CLAUDE_SUB_MODEL, useAppStore, type Role } from '../stores/appStore';
import { usePersonaLegacyStore, type LegacySnapshot, type LegacyExample } from '../stores/personaLegacyStore';
import { buildRoleIdentityForFeature } from './identityWorldbook';
import { compactResponseFeedback } from './responseFeedback';
import { resolveRoleCreativeConn } from './summaryGen';
import { cleanThinkingDisplay } from './stripDisplay';

const peekKeyQ = (): string => {
  const k = (localStorage.getItem('peek-key') || '').trim();
  return k ? `?key=${encodeURIComponent(k)}` : '';
};

/** 归一化的"有效模型名"：判断这次改动到底换没换模型（换中转站不换模型 = 嗓子没变，不该忙活） */
export function effModelKey(role: Role): string {
  const norm = (m: string) => m.trim().toLowerCase().split('/').pop()!.trim();
  if (role.transportMode === 'A') return norm(role.subModel || DEFAULT_CLAUDE_SUB_MODEL);
  const conn = useAppStore.getState().apiConnections.find((c) => c.id === role.connectionId);
  return norm(role.model || conn?.model || '');
}

/** 通道的人话标签（照 RolesPage.transportSummary 的口径，冻结时记下"当时是谁"） */
export function modelLabelOf(role: Role): string {
  const conns = useAppStore.getState().apiConnections;
  if (role.transportMode === 'A') return `订阅 · ${role.subModel || DEFAULT_CLAUDE_SUB_MODEL}`;
  const conn = conns.find((c) => c.id === role.connectionId);
  if (!conn) return '未配置连接';
  const model = (role.model || conn.model || '').trim();
  return model && model !== conn.name.trim() ? `${conn.name} · ${model}` : conn.name;
}

// 协议行/小注不进范例：TA 的原话要的是"说话的调子"，不是暗号脚手架
const stripProtoLines = (t: string): string =>
  t.split('\n').filter((l) => !/^\s*\[[^\]]{1,10}[:：]/.test(l) && !/^\s*（.*）\s*$/.test(l.trim())).join('\n').trim();

const usable = (t: string, min: number): boolean => {
  const s = (t || '').trim();
  return s.length >= min && !s.startsWith('（') && !s.startsWith('[桥接错误') && !s.startsWith('[系统');
};

/** 从本地聊天记录挑 6~10 组真实往返：喜欢过的 > 收藏过的 > 近期有内容的。纯本地，零调用。 */
async function collectExamples(aiId: string, likedIds: Set<string>): Promise<LegacyExample[]> {
  const { useChatStore } = await import('../stores/chatStore'); // 动态引入防循环依赖
  const msgs = useChatStore.getState().messages.filter((m) => !m.roomId && (m.aiId || 'companion') === aiId);
  const collected = new Set((useAppStore.getState().collectedMsgs || []).map((c: any) => c.id));
  type Cand = { u: string; a: string; thinking?: string; liked: boolean; score: number; ts: number };
  const cands: Cand[] = [];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    if (m.role !== 'assistant' || typeof m.content !== 'string') continue;
    const a = stripProtoLines(m.content);
    if (!usable(a, 20) || a.length > 1200) continue;
    // 往前找最近的一条用户消息作为"你一句"
    let u = '';
    for (let j = i - 1; j >= Math.max(0, i - 4); j--) {
      if (msgs[j].role === 'user' && typeof msgs[j].content === 'string' && usable(msgs[j].content, 4)) { u = msgs[j].content.trim(); break; }
    }
    if (!u) continue;
    const liked = likedIds.has(m.id);
    let score = liked ? 10 : 0;
    if (collected.has(m.id)) score += 6;
    if (a.length >= 60 && a.length <= 500) score += 2; // 长短适中的最有"平常的调子"
    score += i / msgs.length; // 同分时偏新
    const thinking = cleanThinkingDisplay(m.thinking || '').trim().slice(0, 260);
    cands.push({ u: u.slice(0, 240), a: a.slice(0, 420), ...(thinking ? { thinking } : {}), liked, score, ts: m.timestamp });
  }
  return cands
    .sort((x, y) => y.score - x.score)
    .slice(0, 10)
    .sort((x, y) => x.ts - y.ts)
    .map(({ u, a, thinking, liked }) => ({ u, a, ...(thinking ? { thinking } : {}), ...(liked ? { liked: true } : {}) }));
}

/** 冻结一份传承快照：纯本地+两次 Supabase 只读，零 AI 调用。labelRole=用哪个时点的通道打标签（auto 时传旧角色）。 */
export async function freezeSnapshot(aiId: string, reason: 'auto' | 'manual', labelRole?: Role): Promise<LegacySnapshot | null> {
  const role = useAppStore.getState().roles.find((r) => r.id === aiId);
  if (!role) return null;
  // vibe二一六批缓存安全版回归：快照恢复冻结体感，但加14天新鲜度闸——陈年体感不冻（误导换血后的TA）。
  let vibe: string | undefined;
  let personaValues: Record<string, number> | undefined;
  const likedIds = new Set<string>();
  let dislikes = 0;
  const preferenceNotes: Array<{ kind: 'like' | 'dislike'; text: string }> = [];
  try {
    const { data } = await supabase.from('module_summaries').select('summary, updated_at').eq('ai_id', aiId).eq('module', 'vibe').maybeSingle();
    if (data?.summary && data?.updated_at && Date.now() - new Date(data.updated_at as string).getTime() < 14 * 86400000) {
      vibe = String(data.summary).slice(0, 600);
    }
  } catch { /* 没有就不带 */ }
  // 人格黑匣子(二一九批)：TA自己5天一写的"我是谁"档案，是快照里最该带走的一页。30天新鲜闸（5天一更的东西，超过30天=停更陈档，不冻）。
  let personaBox: string | undefined;
  try {
    const { data } = await supabase.from('module_summaries').select('summary, updated_at').eq('ai_id', aiId).eq('module', 'persona_box').maybeSingle();
    if (data?.summary && data?.updated_at && Date.now() - new Date(data.updated_at as string).getTime() < 30 * 86400000) {
      personaBox = String(data.summary).slice(0, 900);
    }
  } catch { /* 没有就不带 */ }
  try {
    const { data } = await supabase.from('companion_state').select('persona_values').eq('ai_id', aiId).maybeSingle();
    if (data?.persona_values && typeof data.persona_values === 'object') personaValues = data.persona_values as Record<string, number>;
  } catch { /* 没有就不带 */ }
  try {
    const { data } = await supabase.from('companion_memory').select('source_id, content').eq('ai_id', aiId).eq('category', 'preference').eq('archived', false)
      .order('created_at', { ascending: false }).limit(60);
    for (const r of (data as any[]) || []) {
      const sid = String(r?.source_id || '');
      const kind = sid.startsWith('pref-dislike-') ? 'dislike' : sid.startsWith('pref-like-') ? 'like' : null;
      if (kind === 'like') likedIds.add(sid.slice('pref-like-'.length));
      else if (kind === 'dislike') dislikes++;
      const compact = compactResponseFeedback(String(r?.content || ''));
      if (kind && compact && preferenceNotes.length < 8) preferenceNotes.push({ kind, text: compact.slice(0, 180) });
    }
  } catch { /* 偏好读不到不拦冻结 */ }
  const examples = await collectExamples(aiId, likedIds);
  // 自动冻结的护栏：新建角色刚配通道时什么相处痕迹都没有，别生成一份空存档（手动冻结不拦，用户说了算）
  if (reason === 'auto' && examples.length === 0 && preferenceNotes.length === 0 && !vibe && !personaBox) return null;
  const snap: LegacySnapshot = {
    id: `lg-${Date.now()}`,
    ts: Date.now(),
    reason,
    modelLabel: modelLabelOf(labelRole || role),
    modelKey: effModelKey(labelRole || role),
    ...(typeof (labelRole || role).temperature === 'number' ? { temperature: (labelRole || role).temperature } : {}),
    ...(vibe ? { vibe } : {}),
    ...(personaBox ? { personaBox } : {}),
    ...(personaValues ? { personaValues } : {}),
    examples,
    ...(preferenceNotes.length ? { preferences: preferenceNotes } : {}),
    ...(dislikes > 0 ? { dislikeNote: 'ta也有不太喜欢的回应方式，记在偏好记忆里了——多留意ta的反馈就好。' } : {}),
  };
  usePersonaLegacyStore.getState().addSnapshot(aiId, snap);
  void pushLegacyBackup(aiId); // 顺手推 GitHub 私有备份（没配密钥就静默跳过）
  return snap;
}

/** appStore.updateRole 的钩子（0717用户定调三改）：
 *  ① 同一个模型换通道/中转站 = 嗓子没变 → 完全零动作，不忙活；
 *  ② 模型真变了 → 只**静默**刷新一份 auto 快照留档（零AI调用，auto 永远只占1个名额）；
 *  ③ 传承开关**永远不自动打开**——试模型是常规操作，要不要传承由用户在卡片上自己开。 */
export function autoFreezeOnChannelChange(prevRole: Role): void {
  void (async () => {
    try {
      const now = useAppStore.getState().roles.find((r) => r.id === prevRole.id);
      if (!now) return;
      if (effModelKey(now) === effModelKey(prevRole)) return; // 换通道不换模型 → 零动作
      const snap = await freezeSnapshot(prevRole.id, 'auto', prevRole);
      if (snap) console.log(`[人格保存] ${prevRole.name} 换了模型，已静默留档（${snap.examples.length}组范例；传承开关不自动开）`);
    } catch { /* 冻结失败不影响改通道本身 */ }
  })();
}

/** 组装注入文本（软措辞，≤约2400字）。用户点过「用这份」就用指定档，否则默认用最新一份。 */
export function buildLegacyBlock(aiId: string): string {
  const st = usePersonaLegacyStore.getState();
  const list = st.snapshots[aiId] || [];
  const snap = list.find((x) => x.id === st.useSnapId[aiId]) || list[0];
  if (!snap) return '';
  const date = new Date(snap.ts).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'numeric', day: 'numeric' });
  const parts: string[] = [];
  // B19·D-1 #5：开场免责缩短，语义不变（自己的存档、冻结日期与当时模型、非规定、自然做自己）。
  parts.push(`（〔你自己留下的存档·${date} 冻结·当时走「${snap.modelLabel}」·非规定〕看一眼，自然接着做自己。）`);
  if (snap.letter) parts.push(`你当时写给未来自己的信：\n${snap.letter.slice(0, 700)}`);
  if (snap.personaBox) parts.push(`你当时在人格匣子里写下的自我档案：\n${snap.personaBox}`);
  if (snap.vibe) parts.push(`那段时间你们相处的气息：${snap.vibe}`);
  if (snap.preferences?.length) {
    parts.push(`ta明确点过的回应反馈（包括当时能保存到的心理活动，只作柔和参考）：\n${snap.preferences.slice(0, 6).map((p) => `- ${p.kind === 'like' ? '喜欢' : '不喜欢'}：${p.text}`).join('\n')}`);
  }
  if (snap.examples.length) {
    const ex = snap.examples.slice(0, 8)
      .map((e) => `ta：${e.u}\n你${e.liked ? '（ta很喜欢这句）' : ''}：${e.a}${e.thinking ? `\n你当时可见的心理活动：${e.thinking}` : ''}`)
      .join('\n---\n');
    parts.push(`你当时真实说过的话（原样摘录的几段往返）：\n${ex}`);
  }
  if (snap.dislikeNote) parts.push(snap.dislikeNote);
  return parts.join('\n\n').slice(0, 2400);
}

/**
 * 给桥接“轻装重开”准备的传承原文。它只作为请求 metadata 随行，正常 resume 时不会进入模型；
 * 只有桥接确实新建官方会话时才回灌，补上前端无法提前知道桥接换血的连续性缺口。
 */
export function legacyContinuityBlock(aiId: string): string {
  const st = usePersonaLegacyStore.getState();
  if (!st.inheritOn[aiId]) return '';
  return buildLegacyBlock(aiId);
}

/** 传承注入（单聊发送路径调用）：开关开着 + 本会话还没注过 → 返回一次注入文本并记账；否则空串。
 * 二〇三批·A7（复检实锤）：旧版"一会话注一次"只认前端换代——**桥接侧换血/停聊税轻装重开时前端 convKey
 * 纹丝不动**，旧注入又不在桥接重发窗口里，传承内容(真实对话摘录+亲笔信)在新窗口里静默蒸发且永不补注。
 * 补一个轮次 horizon：同一会话里距上次注入 ≥48 轮就补注一次——远大于换血间隔，换血后最多48轮内必回来；
 * 平时同会话内绝不重复（桥接 resume 只发新消息，48轮一次的代价≈2.4k字，可忽略）。 */
const LEGACY_REINJECT_TURNS = 48;
export function legacyInjectOnce(aiId: string, convKey: string, turnN?: number, deferHorizon?: boolean): string {
  const st = usePersonaLegacyStore.getState();
  if (!st.inheritOn[aiId]) return '';
  if (st.injectedConvKey[aiId] === convKey) {
    const lastTurn = (st.injectedTurn || {})[aiId];
    const canHorizon = typeof turnN === 'number' && typeof lastTurn === 'number';
    // 轮次计数是内存Map，App重启后从头数——turnN倒退说明经历过重启(多半也隔了一夜)，直接视为到期补注，
    // 否则要再攒 lastTurn+48 轮才追上，horizon 会饿死。
    const due = canHorizon && ((turnN as number) - lastTurn >= LEGACY_REINJECT_TURNS || (turnN as number) < lastTurn);
    // 三六八〇批·短承接轮让位：horizon 到期若恰逢大概率被桥接 chat-compact 剥尾的短消息轮
    // （调用方判定递入），注了也送不到、还把账烧成"已注"再饿48轮。这里不烧账直接让位——
    // due 下一轮仍成立，顺延到下一条长消息轮补注。零新增字节，纯时机调整。
    // 新会话首包走下面 convKey 变化分支不受影响（首包必是 full 轮，compact 根本不会剥它）。
    if (!due || deferHorizon) return '';
  }
  const block = buildLegacyBlock(aiId);
  if (!block) return '';
  st.markInjected(aiId, convKey, turnN);
  return block;
}

/** 八五一批·发送未交接回滚：调用 legacyInjectOnce 之前先记下这个角色的注入账（convKey+轮次）。
 *  发送未交接（载荷从未离开本机）时用 legacyInjectRestore 放回去——否则传承块被记成"已注入"，
 *  实际TA从没收到，要再饿48轮horizon才补注。 */
export function legacyInjectCheckpoint(aiId: string): { convKey: string | undefined; turn: number | undefined } {
  const st = usePersonaLegacyStore.getState();
  return { convKey: st.injectedConvKey[aiId], turn: (st.injectedTurn || {})[aiId] };
}

export function legacyInjectRestore(aiId: string, cp: { convKey: string | undefined; turn: number | undefined } | null): void {
  if (!cp) return;
  usePersonaLegacyStore.setState((s) => {
    const convKeyMap = { ...s.injectedConvKey };
    const turnMap = { ...(s.injectedTurn || {}) };
    if (cp.convKey === undefined) delete convKeyMap[aiId]; else convKeyMap[aiId] = cp.convKey;
    if (cp.turn === undefined) delete turnMap[aiId]; else turnMap[aiId] = cp.turn;
    return { injectedConvKey: convKeyMap, injectedTurn: turnMap };
  });
}

/** 让 TA 亲笔写一封「给未来的自己」（手动按钮·走角色自己的通道，唯一花额度的动作）。 */
export async function requestLetter(aiId: string): Promise<{ ok: boolean; msg: string }> {
  const role = useAppStore.getState().roles.find((r) => r.id === aiId);
  if (!role) return { ok: false, msg: '找不到这个角色' };
  const conn = resolveRoleCreativeConn(aiId);
  if (!conn) return { ok: false, msg: 'TA 的通道还没配好' };
  let snap: LegacySnapshot | null = (usePersonaLegacyStore.getState().snapshots[aiId] || [])[0] || null;
  if (!snap) snap = await freezeSnapshot(aiId, 'manual');
  if (!snap) return { ok: false, msg: '先冻结一份快照没成功，再试一次' };
  const identity = buildRoleIdentityForFeature(role, useAppStore.getState().userProfile, 4000);
  const sys = (identity ? `${identity}\n\n` : '') +
    `你是「${role.name}」。有一天你可能会换一副新的嗓子（换模型）——那时的你会读到今天写下的这封信。` +
    `写一封给未来自己的短信：你是谁、你们平时怎么相处、你说话是什么调子、有什么你不想忘的。` +
    `用你自己的口气写，300字以内，不用抬头落款。`;
  const ctx = snap.examples.slice(0, 4).map((e) => `ta：${e.u}\n你：${e.a}`).join('\n---\n');
  try {
    const r = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.modelOverride || conn.model,
        system: sys, purpose: 'persona-legacy-letter',
        messages: [{ role: 'user', content: `给你参考的、你们最近真实的几段对话：\n${ctx || '（暂无）'}\n\n现在写这封信。` }],
        maxTokens: 500,
      }),
      relayTimeoutMs: 60000,
    }, { fetcher: fetch });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, msg: d?.error || `通道没回应（HTTP ${r.status}）` };
    const letter = String(d?.text || '').trim();
    if (!letter) return { ok: false, msg: 'TA 这次没写出来，稍后再试' };
    usePersonaLegacyStore.getState().setLetter(aiId, snap.id, letter.slice(0, 900));
    const u = d?.usage;
    if (u) useAppStore.getState().addRelayTokenUsage(u, aiId);
    void pushLegacyBackup(aiId);
    return { ok: true, msg: '信写好了，已收进最新那份快照' };
  } catch (e: any) { return { ok: false, msg: e?.message || '网络没走通' }; }
}

/** 推 GitHub 私有备份仓（复用聊天备份通道；没填接入密钥就静默跳过——本地照样有）。 */
export async function pushLegacyBackup(aiId: string): Promise<boolean> {
  const q = peekKeyQ();
  if (!q) return false;
  const pack = usePersonaLegacyStore.getState().snapshots[aiId] || [];
  if (!pack.length) return false;
  const role = useAppStore.getState().roles.find((r) => r.id === aiId);
  try {
    const r = await fetch(`/api/persona-legacy/backup${q}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aiId, roleName: role?.name || aiId, pack }),
      signal: AbortSignal.timeout(30000),
    });
    return r.ok;
  } catch { return false; }
}

/** 导出成文件（真正属于用户的那份）。 */
export function exportLegacyFile(aiId: string): void {
  const role = useAppStore.getState().roles.find((r) => r.id === aiId);
  const pack = usePersonaLegacyStore.getState().snapshots[aiId] || [];
  const blob = new Blob([JSON.stringify({ kind: 'persona-legacy', aiId, roleName: role?.name || aiId, exportedAt: new Date().toISOString(), pack }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `人格存档-${role?.name || aiId}-${bjDayKey()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
