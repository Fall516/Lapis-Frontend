// Ombre 反向同步（记忆中心 → Ombre 大脑）核心 + 自动互通。
// 抽成公用工具：设置页的手动按钮和"新增 N 条记忆自动互通"都调这里，逻辑只有一份。
import { supabase } from './supabase';
import { useAppStore } from '../stores/appStore';

const OMBRE_PUSH_CURSOR = 'ombre-push-cursor';        // 推到哪了（和设置页手动按钮共用同一个游标）

export interface OmbrePushResult { ok: boolean; pushed: number; note: string; more: boolean }

// name聊天里主动"深记"：直接喂给 Ombre，不等 N 条自动同步，也不反写回Fall，避免循环/重复。
export async function pushOneMemoryToOmbre(
  content: string,
  opts?: { importance?: number; category?: string; sourceId?: string },
): Promise<OmbrePushResult> {
  const clean = (content || '').trim().slice(0, 2000);
  if (!clean) return { ok: true, pushed: 0, note: '空内容，已跳过', more: false };
  try {
    const row = {
      content: clean,
      importance: opts?.importance ?? 8,
      category: opts?.category || 'name主动深记',
      created_at: new Date().toISOString(),
      source_id: opts?.sourceId || `chat-ombre:${Date.now()}`,
    };
    const r = await fetch('/api/ombre/push-memories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows: [row] }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.ok) throw new Error(d?.error || '推送失败');
    return { ok: true, pushed: d.pushed || 0, note: d.pushed ? '已深记' : '未写入', more: false };
  } catch (e: any) {
    return { ok: false, pushed: 0, note: e?.message || '深记失败', more: false };
  }
}

// 游标丢失/首次使用时的兜底（2026-07-10 根治重灌事故）：游标存在浏览器 localStorage，换设备或
// 清缓存就没了——以前会退回 1970 年，把全部历史记忆当"新增"重灌 Ombre。现在没游标=从此刻起步，
// 历史记忆永远不会因为游标丢失被重推（服务器端还有内容哈希台账兜第二层底）。
function ombreCursorOrInit(): string | null {
  const cur = localStorage.getItem(OMBRE_PUSH_CURSOR);
  if (cur) return cur;
  localStorage.setItem(OMBRE_PUSH_CURSOR, new Date().toISOString());
  return null;
}

// 把name在Fall新聊出来的记忆喂给 Ombre。游标只推新增、跳过 ombre: 回流、一次最多 200 条。
export async function pushMemoriesToOmbre(): Promise<OmbrePushResult> {
  try {
    const cursor = ombreCursorOrInit();
    if (!cursor) return { ok: true, pushed: 0, note: '这台设备第一次同步：从现在开始记新增，历史记忆不重灌（防重复）', more: false };
    const { data, error } = await supabase
      .from('companion_memory')
      .select('content, importance, category, created_at, valence, arousal, source_id')
      .eq('ai_id', 'companion').eq('archived', false)
      .gt('created_at', cursor)
      .order('created_at', { ascending: true })
      .limit(200);
    if (error) throw new Error(error.message);
    const rows = (data || []).filter((r: any) => !String(r.source_id || '').startsWith('ombre:'));
    if (!rows.length) {
      if (data && data.length) localStorage.setItem(OMBRE_PUSH_CURSOR, String(data[data.length - 1].created_at));
      return { ok: true, pushed: 0, note: '没有需要喂的新记忆（上次同步之后没有新增）', more: false };
    }
    const r = await fetch('/api/ombre/push-memories', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.ok) throw new Error(d?.error || '推送失败');
    if (d.lastPushedAt) localStorage.setItem(OMBRE_PUSH_CURSOR, String(d.lastPushedAt));
    const more = (data || []).length >= 200;
    const note = d.pushed > 0
      ? `已把 ${d.pushed} 条新记忆喂给 Ombre 大脑${d.errors?.length ? `（${d.errors.length} 条失败，下次会接着推）` : ''}${more ? '，积压较多，可再点一次继续' : ''}`
      : `这批没推成${d.errors?.length ? `：${d.errors[0]}` : ''}`;
    return { ok: true, pushed: d.pushed || 0, note, more };
  } catch (e: any) {
    return { ok: false, pushed: 0, note: e?.message || '同步出错', more: false };
  }
}

async function countPendingNameMemories(): Promise<number> {
  const cursor = ombreCursorOrInit();
  if (!cursor) return 0; // 游标刚初始化：从现在起步，没有"积压"
  const { count } = await supabase
    .from('companion_memory')
    .select('id', { count: 'exact', head: true })
    .eq('ai_id', 'companion')
    .eq('archived', false)
    .gt('created_at', cursor)
    .not('source_id', 'like', 'ombre:%');
  return count || 0;
}

// 自动互通：name新增 N 条Fall记忆后，自动喂一次 Ombre（后台静默）。只推 ai_id=companion，不碰其它角色。
let autoBusy = false;
export async function maybeAutoPushOmbre(): Promise<void> {
  const app = useAppStore.getState();
  const cfg = app.ombreAutoSync;
  if (!cfg?.enabled) return;                               // 没开自动互通就不动
  if (autoBusy) return;
  const everyN = Math.max(1, Math.min(500, cfg.everyN || 10));
  let pending = 0;
  try { pending = await countPendingNameMemories(); } catch { return; }
  if (pending < everyN) return;                            // 新增记忆还没够 N 条
  autoBusy = true;
  try {
    await pushMemoriesToOmbre();
  } finally {
    autoBusy = false;
  }
}
