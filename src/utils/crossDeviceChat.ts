// ── 跨设备最近对话接续（第三六七批·治"换台设备TA就接不上刚聊的话"）──
// 病根：普通召回刻意排除 event_type='chat' 的云端镜像（本机原文窗口已有同样内容，不重复占预算），
// 但换一台设备时"本机原文"是另一段历史，云端聊天镜像又被排除 → 在A设备刚聊的话，B设备上TA完全接不上，
// 只能等蒸馏批次落库。这里只在"云端最新聊天镜像明显比本机新"时，把那段差值接进 L4 动态尾巴：
// 平时只多一次 limit=1 的轻查询就返回空；不新增表、不进稳定 system、不碰 Prompt Cache 前缀，
// 注入内容走 tailOnce 账本（没变化8轮内不重复塞）。
import { CROSS_DEVICE_BLOCK_MARK } from './escortMarks.ts';

export interface CrossDeviceChatEventRow {
  event_at?: string | null;
  actor_role?: string | null;
  summary?: string | null;
  source_ref?: string | null;
}

export const CROSS_DEVICE_FRESH_MARGIN_MS = 120_000;
export const CROSS_DEVICE_BLOCK_BUDGET = 1300;
export const CROSS_DEVICE_LOOKBACK_MS = 48 * 3600_000;

/** 云端最新聊天镜像比本机最新一条还新出2分钟以上 = 存在别的设备聊出的差值。 */
export function crossDeviceGapExists(newestServerEventAt: number, localNewestTs: number): boolean {
  return newestServerEventAt > 0 && newestServerEventAt > localNewestTs + CROSS_DEVICE_FRESH_MARGIN_MS;
}

export function buildCrossDeviceChatBlock(
  rows: CrossDeviceChatEventRow[],
  localNewestTs: number,
  userName: string,
  roleName: string,
  opts?: {
    budget?: number;
    marginMs?: number;
    knownSourceRefs?: Iterable<string>;
    now?: number;
  },
): string {
  const budget = opts?.budget ?? CROSS_DEVICE_BLOCK_BUDGET;
  const margin = opts?.marginMs ?? CROSS_DEVICE_FRESH_MARGIN_MS;
  const knownSourceRefs = opts?.knownSourceRefs ? new Set(opts.knownSourceRefs) : null;
  const cutoff = (opts?.now ?? Date.now()) - CROSS_DEVICE_LOOKBACK_MS;
  const seen = new Set<string>();
  const fresh = rows
    .map((row) => ({
      at: row.event_at ? new Date(row.event_at).getTime() : 0,
      who: row.actor_role === 'user' ? userName : roleName,
      text: String(row.summary || '').replace(/\s+/g, ' ').trim(),
      ref: String(row.source_ref || ''),
    }))
    // 四八九批：换设备后刚发出的“当前消息”会同时成为本机/云端最新一条，单纯比较 newest
    // 会把它之前那段云端聊天整个遮住。拿得到本机消息ID时改按原件身份判断：云端有、本机没有，
    // 才是真正的跨设备差值；仍只看48小时且预算有界。旧调用方没给ID时保留原时间判断。
    .filter((row) => row.text && (
      knownSourceRefs
        ? row.at >= cutoff && !!row.ref && !knownSourceRefs.has(row.ref)
        : row.at > localNewestTs + margin
    ))
    .filter((row) => {
      const key = row.ref || `${row.at}|${row.text.slice(0, 60)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.at - b.at);
  if (!fresh.length) return '';
  // 预算内优先保留最新的连续尾巴：从最新往回装，再按时间正序输出。
  const lines: string[] = [];
  let used = 0;
  for (let i = fresh.length - 1; i >= 0; i--) {
    const line = `- ${fresh[i].who}：${fresh[i].text.slice(0, 160)}`;
    if (used + line.length + 1 > budget) break;
    used += line.length + 1;
    lines.unshift(line);
  }
  if (!lines.length) return '';
  // 二七四〇批：标记行让 chat-compact 短承接轮护送本块——本块专为短承接轮设计（三六七/六四〇批），
  // 被 compact 剥掉等于功能在目标场景整个失效。见 escortMarks.ts。
  return `${CROSS_DEVICE_BLOCK_MARK}（你们刚才还在另一台设备上聊过这些——同一段对话的延续，衔接着说就好，不用当成新话题重新问：\n${lines.join('\n')}）`;
}
