// 二〇三〇批·能力足迹（一三四〇售后创新）：把 capabilityTraces 变成用户看得见的账。
// 一三四〇为治"能力该用也不用"给每条**已真实执行**的记录类动作留了规范协议行（[记住:…]/[日记:…]，
// 存在消息的 capabilityTraces 字段里），但那只喂给模型当少样本示例，用户自己从没有入口看见
// "TA到底用没用、用了什么"。本模块做纯读侧聚合：数据全部来自本机 IDB 已持久化的消息，
// 不发一条消息、不碰提示词/缓存/记忆结构；这里数的每一笔都是当轮结算真跑成功的动作，不是嘴上说说。
import { bjDayKey } from './bjTime.ts';

export interface FootprintStat {
  label: string;       // 规范能力名（[记住:…] → 记住）
  count: number;       // 窗口内真实执行次数
  lastTs: number;      // 最近一次执行所在消息的时间
  lastSample: string;  // 最近一次记的内容梗概（≤60字）
  roleIds: string[];   // 哪些角色用过（按出现顺序去重，最多8个）
}

export interface FootprintSummary {
  total: number;          // 窗口内执行总次数
  kinds: number;          // 用过几种能力
  activeDays: number;     // 有脚印的天数（本地时区）
  stats: FootprintStat[]; // 按次数降序，其次按最近使用
}

// 消息里的痕迹行形态固定为 [标签:内容]（chatStore pushCapabilityTrace 拼装，标签≤12字不含冒号/方括号）。
const TRACE_RE = /^\[([^:[\]]{1,12}):([\s\S]*)\]$/;

export function parseTraceLine(line: unknown): { label: string; body: string } | null {
  if (typeof line !== 'string') return null;
  const m = TRACE_RE.exec(line.trim());
  if (!m) return null;
  const label = m[1].trim();
  if (!label) return null;
  return { label, body: m[2].trim() };
}

/** 聚合只需要消息的这几个字段；页面把 IDB 深扫与内存消息合并后喂进来。 */
export interface FootprintMessage {
  role?: string;
  aiId?: string;
  timestamp?: number;
  capabilityTraces?: unknown;
}

function localDayKey(ts: number): string {
  return bjDayKey(ts); // 三六二〇批：活跃天数按北京日数(原设备本地日)
}

export function aggregateFootprints(
  messages: FootprintMessage[],
  opts: { aiFilter?: string | null; sinceMs: number; untilMs?: number },
): FootprintSummary {
  const byLabel = new Map<string, { count: number; lastTs: number; lastSample: string; roles: string[] }>();
  const days = new Set<string>();
  let total = 0;
  const untilMs = Number.isFinite(opts.untilMs) ? Number(opts.untilMs) : undefined;
  for (const m of Array.isArray(messages) ? messages : []) {
    if (!m || m.role !== 'assistant') continue;
    const ts = Number(m.timestamp) || 0;
    if (ts < opts.sinceMs) continue;
    // 五六一〇批：untilMs 给月度胶囊切「这个月」用（足迹页仍只传 sinceMs，行为一字不变）
    if (untilMs != null && ts >= untilMs) continue;
    const aiId = String(m.aiId || 'companion'); // 老消息缺 aiId=name，与全应用口径一致
    if (opts.aiFilter && aiId !== opts.aiFilter) continue;
    const traces = Array.isArray(m.capabilityTraces) ? m.capabilityTraces : [];
    for (const line of traces) {
      const parsed = parseTraceLine(line);
      if (!parsed) continue;
      total += 1;
      days.add(localDayKey(ts));
      const cur = byLabel.get(parsed.label) || { count: 0, lastTs: 0, lastSample: '', roles: [] };
      cur.count += 1;
      if (ts >= cur.lastTs) {
        cur.lastTs = ts;
        cur.lastSample = parsed.body.slice(0, 60);
      }
      if (!cur.roles.includes(aiId) && cur.roles.length < 8) cur.roles.push(aiId);
      byLabel.set(parsed.label, cur);
    }
  }
  const stats: FootprintStat[] = [...byLabel.entries()]
    .map(([label, v]) => ({ label, count: v.count, lastTs: v.lastTs, lastSample: v.lastSample, roleIds: v.roles }))
    .sort((a, b) => b.count - a.count || b.lastTs - a.lastTs);
  return { total, kinds: stats.length, activeDays: days.size, stats };
}

/** 「3小时前 / 昨天 / 5天前」式相对时间，给足迹卡用；未来时间与非法值给空串。 */
export function relativeTimeLabel(ts: number, now = Date.now()): string {
  if (!Number.isFinite(ts) || ts <= 0 || ts > now + 60_000) return '';
  const diff = Math.max(0, now - ts);
  const min = Math.floor(diff / 60_000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min}分钟前`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}小时前`;
  const day = Math.round(hr / 24);
  if (day === 1) return '昨天';
  if (day < 30) return `${day}天前`;
  return `${Math.round(day / 30)}个月前`;
}
