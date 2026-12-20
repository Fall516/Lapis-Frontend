// ── 新鲜经历（"刚玩过想分享"）：零 LLM 的分享欲总线 ──
// 游戏(以后梦境/漫游也可推)结束时记一条，下次聊天消费一次就清——TA 会自然提起，不写库不花钱。
// 八五二批：独立的零依赖近期经历模块。角色虚构节律退役后，本模块继续保留游戏/跑团
// 与下一轮聊天之间的一次性真实经历接续；node:test 可直接 import 做行为验证。

export type FreshExperienceRow = { text: string; ts: number };

export function noteFreshExperience(aiId: string, text: string): void {
  if (!aiId || !text) return;
  try {
    const k = `fresh-exp-${aiId}`;
    // 二三五批·审计#2：原单键覆盖——连玩钓鱼/塔防/五子棋只会提最后一个。改小队列(≤3,去重,各带8h时效)。
    let arr: FreshExperienceRow[] = [];
    try {
      const raw = JSON.parse(localStorage.getItem(k) || 'null');
      if (Array.isArray(raw)) arr = raw;
      else if (raw && typeof raw.text === 'string') arr = [raw]; // 旧单键格式兼容
    } catch { /* 从空开始 */ }
    const t = text.slice(0, 120);
    arr = arr.filter((x) => x && typeof x.text === 'string' && x.text !== t && Date.now() - (x.ts || 0) <= 8 * 3600000);
    arr.push({ text: t, ts: Date.now() });
    localStorage.setItem(k, JSON.stringify(arr.slice(-3)));
  } catch { /* 忽略 */ }
}

/** 8小时内的新鲜经历取出来用一次（就清掉，防卡带重复提）。没有=''。多条时拼成一句。 */
export function consumeFreshExperience(aiId: string): string {
  return freshExperienceLine(takeFreshExperienceRows(aiId));
}
/** 八五二批·发送未交接恢复：take拆成「取原始行+排版」两步（销账语义一字不动），
 *  调用方留着rows——发送未交接（载荷从未离开本机）时能原样放回，TA不再永远错过"刚一起玩过"。 */
export function takeFreshExperienceRows(aiId: string): FreshExperienceRow[] {
  try {
    const k = `fresh-exp-${aiId}`;
    const raw = JSON.parse(localStorage.getItem(k) || 'null');
    localStorage.removeItem(k);
    const arr: FreshExperienceRow[] = Array.isArray(raw) ? raw : (raw && typeof (raw as any).text === 'string' ? [raw as any] : []);
    return arr.filter((x) => x && typeof x.text === 'string' && Date.now() - (x.ts || 0) <= 8 * 3600000);
  } catch { return []; }
}
export function freshExperienceLine(rows: FreshExperienceRow[]): string {
  const fresh = rows.map((x) => x.text);
  if (!fresh.length) return '';
  return fresh.length === 1 ? fresh[0] : fresh.join('；还有，');
}
/** 未交接时放回：与期间新到的合并（同文去重、新账在后），仍守 ≤3条 + 8小时时效，不变形。 */
export function restoreFreshExperienceRows(aiId: string, rows: FreshExperienceRow[]): void {
  if (!rows.length) return;
  try {
    const k = `fresh-exp-${aiId}`;
    let cur: FreshExperienceRow[] = [];
    try {
      const raw = JSON.parse(localStorage.getItem(k) || 'null');
      if (Array.isArray(raw)) cur = raw;
      else if (raw && typeof (raw as any).text === 'string') cur = [raw as any];
    } catch { /* 从空开始 */ }
    const seen = new Set(cur.filter((x) => x && typeof x.text === 'string').map((x) => x.text));
    const merged = [...rows.filter((x) => x && !seen.has(x.text)), ...cur]
      .filter((x) => x && typeof x.text === 'string' && Date.now() - (x.ts || 0) <= 8 * 3600000);
    localStorage.setItem(k, JSON.stringify(merged.slice(-3)));
  } catch { /* 忽略 */ }
}
