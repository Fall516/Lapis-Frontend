// ── 三八一〇批·漫游页「TA出门时发过的消息」回看卡纯函数层（零依赖：契约测试可直跑） ──
// 件由（3520/3610续篇）：0813用户两条漫游消息被旧实例抢删、全靠人工翻 companion_memory 找回原话。
// 投递层已修（幂等落地+宽限期+服务端围栏），这里补最后一环：漫游页给一个常设回看口——
// TA每次漫游/醒来发消息时，服务端本就同步写一行记忆（roam.ts：category='companion_said'、
// source_id='roam'、content='[漫游发消息] 正文\n【当时可见的心声】…'），这份记忆就是投递之外的
// 第二份真相。纯读该角色自己的记忆，零新写入、零模型调用、缓存/提示词零触碰。
export const ROAM_SENT_FETCH_LIMIT = 30;

export interface RoamSentMessage {
  body: string;
  innerVoice: string;
}

// 只认漫游发消息行（前缀严格匹配，别的 companion_said 记忆一律不认）；
// 心声行拆出来单独给UI淡显——它本来就是「当时可见」的（用户开了心声开关TA才会写），不算偷看。
export function parseRoamSaidMemory(content: unknown): RoamSentMessage | null {
  const s = String(content || '');
  const PREFIX = '[漫游发消息] ';
  if (!s.startsWith(PREFIX)) return null;
  const rest = s.slice(PREFIX.length);
  const MARK = '\n【当时可见的心声】';
  const at = rest.indexOf(MARK);
  if (at < 0) {
    const body = rest.trim();
    return body ? { body, innerVoice: '' } : null;
  }
  const body = rest.slice(0, at).trim();
  if (!body) return null;
  return { body, innerVoice: rest.slice(at + MARK.length).trim() };
}
