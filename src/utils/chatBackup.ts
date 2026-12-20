// ── 聊天备份到 GitHub 私有仓库 · 前端半边（2026-07-10）──
// 手动开关(设置→数据与隐私，默认关)。开着时：App 启动 30 秒后推一次增量，之后每 12 小时一次；
// 也可随时手动"立即备份"。只备份文本(图片 base64 会把仓库撑爆，不带)；不进 Supabase。
// 增量判定不依赖本地游标(Ombre 重灌事故的教训)：问服务器"你最新一条是什么时候"，
// 把它之前48小时到现在的都发过去，服务器按消息 id 去重——游标丢了也绝不重灌、不漏条。
import { useAppStore } from '../stores/appStore';
import { useChatStore } from '../stores/chatStore';
import { cacheGetMessagesSince } from './cache';

const KEY_LS = 'peek-key'; // 和查岗共用同一把接入密钥(都是 PEEK_KEY)

// 备份上送的字段白名单（文本与轻量元数据；图片 base64 绝不带）。深扫路与内存路共用同一份，防两处漂移。
const pickBackupFields = (m: any) => ({
  id: m.id, role: m.role, content: m.content, timestamp: m.timestamp,
  aiId: m.aiId, roomId: m.roomId, thinking: m.thinking, innerVoice: m.innerVoice, tokens: m.tokens, inputTokens: m.inputTokens, freshInputTokens: m.freshInputTokens, cacheReadTokens: m.cacheReadTokens, cacheWriteTokens: m.cacheWriteTokens,
  replyRequestId: m.replyRequestId, replyCid: m.replyCid,
  isSystem: m.isSystem, receipts: m.receipts, silentDetails: m.silentDetails, truncated: m.truncated,
  capabilityTraces: m.capabilityTraces,
});
const backupEligible = (m: any, since: number) => (m?.role === 'user' || m?.role === 'assistant')
  && typeof m?.content === 'string' && Number(m?.timestamp) > since;

function apiKeyQ(): string {
  const k = (localStorage.getItem(KEY_LS) || '').trim();
  return k ? `?key=${encodeURIComponent(k)}` : '';
}

export interface BackupResult { ok: boolean; added?: number; total?: number; pushed?: boolean; error?: string }

export async function chatBackupNow(opts?: { light?: boolean }): Promise<BackupResult> {
  if (!apiKeyQ()) return { ok: false, error: '先在漫游页「详细查岗」里填一次接入密钥（备份共用同一把）' };
  try {
    const st = await (await fetch(`/api/chat-backup/status${apiKeyQ()}`, { signal: AbortSignal.timeout(15000) })).json();
    const since = Math.max(0, Number(st?.lastTs || 0) - 48 * 3600 * 1000); // 48小时重叠，id去重兜底
    const mem = useChatStore.getState().messages.filter((m) => backupEligible(m, since));
    // 一六四〇批：内存窗口冷启只有约350条——服务器备份落后更多时（先聊后开备份/备份坏过一阵），
    // IDB 里更早但仍在 since 之后的正文以前永远不上送。全量轮补一次深扫（正序、封顶6000条自排水），
    // 与内存窗口按 id 去重（内存版优先=最新鲜）；light 轻推轮维持纯内存零额外IO；深扫失败回退老行为，绝不挡备份。
    let deep: any[] = [];
    if (!opts?.light) {
      try {
        const seen = new Set(mem.map((m) => m.id));
        deep = (await cacheGetMessagesSince<any>(since, 6000)).filter((m) => backupEligible(m, since) && !seen.has(m.id));
      } catch { deep = []; }
    }
    const all = [...deep, ...mem].sort((a, b) => a.timestamp - b.timestamp).map(pickBackupFields);
    // 分块发(每块500条)，防单请求过大
    let added = 0, total = 0, pushed = false, error: string | undefined;
    for (let i = 0; i < Math.max(1, Math.ceil(all.length / 500)); i++) {
      const chunk = all.slice(i * 500, (i + 1) * 500);
      const r = await fetch(`/api/chat-backup/push${apiKeyQ()}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: chunk, ...(opts?.light ? { light: true } : {}) }),
        signal: AbortSignal.timeout(120000),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return { ok: false, error: d?.error || `HTTP ${r.status}` };
      added += d.added || 0; total = d.total || total; pushed = !!d.pushed; error = d.error;
      if (!chunk.length) break;
    }
    return { ok: true, added, total, pushed, error };
  } catch (e: any) { return { ok: false, error: e?.message || '备份失败' }; }
}

export async function chatBackupStatus(): Promise<{ total: number; lastTs: number; months: string[]; lastPushAt: number; lastPushError: string } | null> {
  if (!apiKeyQ()) return null;
  try { return await (await fetch(`/api/chat-backup/status${apiKeyQ()}`, { signal: AbortSignal.timeout(15000) })).json(); } catch { return null; }
}

export async function chatBackupRestore(): Promise<{ ok: boolean; imported?: number; existing?: number; rejected?: number; error?: string }> {
  if (!apiKeyQ()) return { ok: false, error: '先填接入密钥' };
  try {
    const d = await (await fetch(`/api/chat-backup/export${apiKeyQ()}`, { signal: AbortSignal.timeout(120000) })).json();
    const msgs = Array.isArray(d?.messages) ? d.messages : [];
    const result = await useChatStore.getState().importMessagesDurably(msgs);
    return { ok: true, imported: result.imported, existing: result.existing, rejected: result.rejected };
  } catch (e: any) { return { ok: false, error: e?.message || '恢复失败' }; }
}

// 自动增量：开着开关才跑。启动30秒后一次 + 每12小时一次全量(git commit+push)。
// 一九三批·新鲜度轻推送：每30分钟一次 + 用户切出App那一刻一次(≥5分钟间隔)——只落服务器文件不碰git，
// 治"早上刚聊过，晚上漫游/Bark还说你没来"（recentChat 读的备份文件以前最多滞后12小时）。
let timer: ReturnType<typeof setInterval> | null = null;
let lightTimer: ReturnType<typeof setInterval> | null = null;
let lastLightAt = 0;
let hideHooked = false;
const lightPush = () => {
  if (!useAppStore.getState().chatBackupEnabled) return;
  if (Date.now() - lastLightAt < 5 * 60000) return;
  lastLightAt = Date.now();
  void chatBackupNow({ light: true });
};
export function ensureChatBackupTimer(): void {
  const on = useAppStore.getState().chatBackupEnabled;
  if (on && !timer) {
    setTimeout(() => { if (useAppStore.getState().chatBackupEnabled) void chatBackupNow(); }, 30000);
    timer = setInterval(() => { if (useAppStore.getState().chatBackupEnabled) void chatBackupNow(); }, 12 * 3600 * 1000);
    lightTimer = setInterval(lightPush, 30 * 60000);
    if (!hideHooked) {
      hideHooked = true; // 切出App=对话自然告一段落，正是漫游/唤醒接手前最该送鲜的时刻
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') lightPush(); });
    }
  } else if (!on && timer) {
    clearInterval(timer); timer = null;
    if (lightTimer) { clearInterval(lightTimer); lightTimer = null; }
  }
}
