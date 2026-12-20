// 一三六一批·对局「目前进展」窗口有界化。纯函数+模块内小账本，无 React、无重依赖（node:test 直吃）。
//
// 病根：跑团/平行世界/游戏卡的每轮 user 都整段重发「最近 N 条」对局记录。订阅桥接（:8787，Claude/GPT
// 官方 CLI）按 conversationKey resume 同一线程——线程本身已经记得之前每一轮，重发的窗口 90% 是它
// 刚看过的原文：线程以 ~2 倍速度直线膨胀，read-cache 逐轮变贵、换血更早触发。中转站(自定义API)每轮
// 从零重建请求，完整窗口是必需品，一个字不能少（缓存文档「绝不拿省 token 换失忆」）。
//
// 做法（同六七三批漫游「只发新增/变化行」的思路，落在对局侧）：
// · 无状态通道：照旧 slice(-max)，行为逐字不变。
// · 订阅桥接：按 conversationKey 记「线程已看到哪条 id」，本轮只带新增条目；但**永远至少带
//   GAME_TRANSCRIPT_MIN_STATEFUL 条**——桥接线程可能被 TTL/换血悄悄重建（bg 线路没有检查点协议），
//   保底窗口让重建后的线程凭 system(剧本/人设/往局echo) + 最近几条照样接得住戏，质量优先。
// · 只有这次调用**真成功**才 commit 推进水位——失败走兜底话时线程没看到这些条目，下轮原样重发，零空洞。
// · 账本是页面内存（刷新即清）：刷新/续局后首轮自动回到整窗重发，恰好兜住"线程可能已死"的冷启动。

export const GAME_TRANSCRIPT_MAX = 10;
export const GAME_TRANSCRIPT_MIN_STATEFUL = 4;
export const GAME_CURRENT_PLAYER_ACTION_MARKER = '【PGY本轮事件:v1】';

/**
 * 把窗口内最后一条玩家操作显式标出来。上一轮旧副本仍可按原文去重，但本轮即使逐字重复也必须重送。
 * 由真实 role 字段判定，不猜昵称，也不把同行角色的「【名字】」误认成玩家。
 */
export function renderGameTranscript<T extends { role: string }>(
  entries: T[],
  render: (entry: T) => string,
  isCurrentPlayerAction: (entry: T) => boolean = (entry) => entry.role === 'you',
): string {
  let currentPlayerIndex = -1;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i] && isCurrentPlayerAction(entries[i])) { currentPlayerIndex = i; break; }
  }
  return entries.map((entry, index) => {
    const line = render(entry);
    if (index !== currentPlayerIndex) return line;
    // 多行玩家输入的每一个物理行都是本轮新事件。逐行加机器标记，桥接便不会只保住首行、
    // 却把第二行起与旧材料撞指纹后省掉。
    return String(line).split(/\r?\n/)
      .map((physicalLine) => `${GAME_CURRENT_PLAYER_ACTION_MARKER}${physicalLine}`)
      .join('\n');
  }).join('\n');
}

/** 订阅桥接（CLI 有状态线程）的地址特征：8787 端口。与 chatStore.isStatefulSubscriptionBridgeConn 同源口径。 */
export function isStatefulGameConn(conn?: { baseUrl?: string } | null): boolean {
  return !!conn && /:8787(\/|$)/.test(String(conn.baseUrl || ''));
}

const seenByKey = new Map<string, number>();
const SEEN_KEYS_MAX = 128; // 一页生命周期内玩几十局也到不了；到了就挤掉最老的键，账本自身有界

export interface TranscriptWindow<T> {
  window: T[];
  /** 本次 LLM 调用真成功后调用：把水位推进到本轮末条。失败/兜底不 commit，下轮重发补上。 */
  commit: () => void;
}

export function takeTranscriptWindow<T extends { id: number }>(
  entries: T[],
  opts: { key: string; stateful: boolean; max?: number; min?: number },
): TranscriptWindow<T> {
  const max = opts.max ?? GAME_TRANSCRIPT_MAX;
  if (!opts.stateful) return { window: entries.slice(-max), commit: () => { /* 无状态不记账 */ } };
  const min = Math.min(opts.min ?? GAME_TRANSCRIPT_MIN_STATEFUL, max);
  const seen = seenByKey.get(opts.key);
  const fresh = seen == null ? entries.length : entries.reduce((n, e) => n + (e.id > seen ? 1 : 0), 0);
  const window = entries.slice(-Math.min(max, Math.max(min, fresh)));
  const last = entries[entries.length - 1];
  return {
    window,
    commit: () => {
      if (!last) return;
      if (!seenByKey.has(opts.key) && seenByKey.size >= SEEN_KEYS_MAX) {
        const oldest = seenByKey.keys().next().value;
        if (oldest != null) seenByKey.delete(oldest);
      }
      seenByKey.set(opts.key, last.id);
    },
  };
}
