// ── 一七九批·L4动态尾巴"会话内去重"——额度根治主刀 ──
// 病根（0716实锤）：检索记忆/世界书/日程线等资料每轮重复注入并永留官方会话历史，
// 会话以每轮~1900 token 发福（对话本体只有一两百），70轮滚到13万——TA回两个字也要重读13万。
// 修法：同一条对话里，同一条资料在 HORIZON 轮内注入过就不再重发——它还在会话历史里，
// TA看得见，信息一个字不少（质量红线：只去重"重复"，首次注入量一点不减）。
// HORIZON=8 的讲究：桥接换血(重开官方会话)只重发"最近窗口"的干净消息，旧尾巴不搬家——
// 8轮的横向窗口保证换血后最多8轮内相关资料一定重新注入，质量洞自愈；
// 同时连续聊同一话题时8轮只重复1次，砍掉约85%的重复注入。
// 三〇九批·恢复原状：账本只存“内容指纹+轮号”，不存任何记忆正文；跨App更新/重载继续沿用，
// 避免同一条桥接session仍在、前端却忘账后把整批旧记忆再塞一遍。真正新窗口的convKey会变，仍完整首注；
// 桥接侧无感换血仍靠原8轮horizon自愈，规则和内容一个字不改。
const turnByConv = new Map<string, number>();
const seenByConv = new Map<string, Map<string, number>>();
// 快照只在本进程内有效。每次实际写账分配独立身份，避免同指纹/同轮号的撤销再写 ABA。
// WeakMap 不改持久格式，也不持有已淘汰的对话；身份表只含当前仍存在的条目。
const turnProofIdentities = new WeakMap<Map<string, number>, Map<string, object>>();
function writeTurnProof(seen: Map<string, number>, key: string, turn: number): void {
  seen.set(key, turn);
  let identities = turnProofIdentities.get(seen);
  if (!identities) { identities = new Map(); turnProofIdentities.set(seen, identities); }
  identities.set(key, {});
}
function deleteTurnProof(seen: Map<string, number>, key: string): void {
  seen.delete(key);
  turnProofIdentities.get(seen)?.delete(key);
}
const touchedByConv = new Map<string, number>();
// 时间窗去重账（与上面"轮数"账分离）：给"每轮都原样重发、内容又基本稳定"的固定大块
// （如智能家居设备清单）按真实时钟的复用期。存的是注入时间戳，不是轮号。
const timeSeenByConv = new Map<string, Map<string, number>>();
const MAX_CONVS = 48;   // 防内存长草（群聊多成员×多群）
const DEF_HORIZON = 8;
const scopeQuotaModeByConv = new Map<string, string>();

export function tailSetScopeQuotaMode(convKey: string, mode?: string): void {
  if (!convKey) return;
  if (mode === 'minimal' || mode === 'light') scopeQuotaModeByConv.set(convKey, mode);
  else scopeQuotaModeByConv.delete(convKey);
}

function defaultHorizonForScope(convKey: string, kind: string): number {
  if (kind === 'wb' || kind === 'psd') {
    const mode = scopeQuotaModeByConv.get(convKey);
    if (mode === 'minimal') return 32;
    if (mode === 'light') return 16;
  }
  return DEF_HORIZON;
}
const LEDGER_KEY = 'xy-tail-dedup-v1';
// 桥接会话映射默认只保留24小时；前端账本稍早到期，绝不让“旧账本”活得比真实Claude session更久。
const LEDGER_TTL_MS = 23 * 60 * 60 * 1000;
let saveQueued = false;

type SavedConv = [convKey: string, turn: number, touchedAt: number, seen: Array<[string, number]>, timeSeen: Array<[string, number]>];

function saveLedgerNow(): void {
  saveQueued = false;
  try {
    if (typeof localStorage === 'undefined') return;
    const rows: SavedConv[] = [...turnByConv.entries()]
      .map(([convKey, turn]): SavedConv => [convKey, turn, touchedByConv.get(convKey) || Date.now(), [...(seenByConv.get(convKey) || new Map<string, number>())], [...(timeSeenByConv.get(convKey) || new Map<string, number>())]])
      .sort((a, b) => b[2] - a[2])
      .slice(0, MAX_CONVS);
    localStorage.setItem(LEDGER_KEY, JSON.stringify({ v: 1, rows }));
  } catch { /* 隐私模式/存储满时退回原内存行为，不阻塞聊天 */ }
}

function saveLedgerSoon(): void {
  if (saveQueued) return;
  saveQueued = true;
  if (typeof queueMicrotask === 'function') queueMicrotask(saveLedgerNow);
  else setTimeout(saveLedgerNow, 0);
}

function loadLedger(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const raw = JSON.parse(localStorage.getItem(LEDGER_KEY) || 'null');
    if (!raw || raw.v !== 1 || !Array.isArray(raw.rows)) return;
    const cutoff = Date.now() - LEDGER_TTL_MS;
    for (const row of (raw.rows as SavedConv[]).slice(0, MAX_CONVS)) {
      if (!Array.isArray(row) || typeof row[0] !== 'string' || row[0].length > 500) continue;
      const turn = Math.max(0, Math.floor(Number(row[1]) || 0));
      const touchedAt = Number(row[2]) || 0;
      if (touchedAt < cutoff) continue;
      const seen = new Map<string, number>();
      if (Array.isArray(row[3])) {
        for (const pair of row[3].slice(-400)) {
          if (!Array.isArray(pair) || typeof pair[0] !== 'string' || pair[0].length > 160) continue;
          const last = Math.max(0, Math.floor(Number(pair[1]) || 0));
          writeTurnProof(seen, pair[0], last);
        }
      }
      const timeSeen = new Map<string, number>();
      if (Array.isArray(row[4])) {
        for (const pair of row[4].slice(-200)) {
          if (!Array.isArray(pair) || typeof pair[0] !== 'string' || pair[0].length > 160) continue;
          const at = Math.max(0, Math.floor(Number(pair[1]) || 0));
          if (at > cutoff) timeSeen.set(pair[0], at);
        }
      }
      turnByConv.set(row[0], turn);
      seenByConv.set(row[0], seen);
      timeSeenByConv.set(row[0], timeSeen);
      touchedByConv.set(row[0], touchedAt);
    }
  } catch { /* 坏档忽略，退回原内存行为 */ }
}

loadLedger();
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', saveLedgerNow);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveLedgerNow(); });
}

function fp(s: string): string {
  // 二三四批·审计缓存风险#2：原来只取前96字——长世界书条目第96字后的改动指纹不变=8轮内既不重发也不更新；
  // 两条前缀相同的条目还会指纹碰撞互相压。改为 长度+djb2全文哈希：改一个字指纹必变，零碰撞压制。
  // 部署后旧账本指纹全换=每个源一次性重注一遍(几百字)，之后照常8轮去重，无持续代价。
  const t = String(s || '').replace(/\s+/g, '').toLowerCase();
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) >>> 0;
  return `${t.length}:${h.toString(36)}`;
}

/**
 * L4 去重账必须跟着“真正保存上下文的Provider会话”走。
 * GPT thread 与 Claude session 虽复用同一角色/共同记忆/可见聊天，但桥接按 model+conversationKey
 * 保存为两条独立会话；若只用 conversationKey，GPT见过的手机实账会误压住Claude的第一次注入。
 * 这里只把无凭据的 endpoint+model 做指纹，不改变发给桥接的 conversationKey，也不拆聊天或记忆。
 *
 * 六〇〇批·无状态通道记忆真空修复：整套“N轮内注过就不重发”的前提是资料永留Provider会话历史
 * （Claude session / GPT thread）。自定义API每轮从零重建请求，上一轮的动态尾不会随行——压制=真空，
 * TA会在压制窗内对刚召回的记忆彻底失明。调用方把 stateless:true 传进来时，作用域键带上 `:nostate`
 * 标记；tailOnce/tailFilterLines 对带标记的键跳过内容压制（每轮该发什么发什么，“完整重发”与
 * isStatefulSubscriptionBridgeConn 的既有口径一致），tailKindGate 频率闸照常生效（防僵化是行为
 * 问题，与缓存无关）。Claude/GPT有状态通道不带标记，账本键与压制行为一字不变。
 */
const STATELESS_SUFFIX = ':nostate';

export function tailScopeIsStateless(convKey: string): boolean {
  return typeof convKey === 'string' && convKey.endsWith(STATELESS_SUFFIX);
}

export function tailChannelScope(
  conversationKey: string,
  channel?: { baseUrl?: string; model?: string } | null,
  opts?: { stateless?: boolean },
): string {
  if (!conversationKey) return '';
  const model = String(channel?.model || '').trim().toLowerCase().slice(0, 180);
  const rawBase = String(channel?.baseUrl || '').trim();
  let endpoint = '';
  if (rawBase) {
    try {
      const url = new URL(rawBase);
      endpoint = `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}`.toLowerCase();
    } catch {
      // 非标准本机地址也只进指纹；去掉可能存在的URL凭据与查询串，绝不把原文写进账本键。
      endpoint = rawBase.replace(/^[^@/]+@/, '').split(/[?#]/, 1)[0].toLowerCase().slice(0, 240);
    }
  }
  const mark = opts?.stateless ? STATELESS_SUFFIX : '';
  if (!endpoint && !model) return `${conversationKey}${mark}`;
  return `${conversationKey}:channel:${fp(`${endpoint}|${model}`)}${mark}`;
}

/** 每真正发出一轮消息前调用一次：这条对话的"轮号"+1（三条发送路都要调，口径一致）。 */
export function tailTurnBump(convKey: string): number {
  if (!convKey) return 0;
  if (!turnByConv.has(convKey) && turnByConv.size >= MAX_CONVS) {
    const oldest = [...touchedByConv.entries()].sort((a, b) => a[1] - b[1])[0]?.[0];
    if (oldest !== undefined) { turnByConv.delete(oldest); seenByConv.delete(oldest); timeSeenByConv.delete(oldest); touchedByConv.delete(oldest); }
  }
  const turn = (turnByConv.get(convKey) || 0) + 1;
  turnByConv.set(convKey, turn);
  touchedByConv.set(convKey, Date.now());
  saveLedgerSoon();
  return turn;
}

/** 单块内容（目标小抄/日程线/世界书条目…）：HORIZON 轮内发过同样内容→返回 ''；否则记账并原样放行。
 *  六〇〇批：无状态作用域（`:nostate`）直接放行不记账——Provider那边没有会话历史，压制=真空。 */
export function tailOnce(convKey: string, kind: string, content: string, horizon?: number): string {
  if (!convKey || !content) return content || '';
  if (tailScopeIsStateless(convKey)) return content;
  const effHorizon = horizon ?? defaultHorizonForScope(convKey, kind);
  const turn = turnByConv.get(convKey) || 0;
  let seen = seenByConv.get(convKey);
  if (!seen) { seen = new Map(); seenByConv.set(convKey, seen); }
  const key = `${kind}:${fp(content)}`;
  const last = seen.get(key);
  if (last != null && turn - last < effHorizon) return '';
  writeTurnProof(seen, key, turn);
  touchedByConv.set(convKey, Date.now());
  if (seen.size > 400) { // 账本封顶：删最旧的一半
    const es = [...seen.entries()].sort((a, b) => a[1] - b[1]);
    for (let i = 0; i < es.length >> 1; i++) deleteTurnProof(seen, es[i][0]);
  }
  saveLedgerSoon();
  return content;
}

/** 时间窗去重（与 tailOnce 的"轮数"互补）：同一内容在 ms 毫秒内注过就不再重发。
 *  给"每轮都原样重发、内容又基本稳定"的固定大块（如智能家居设备清单）一个按真实时钟的复用期。
 *  内容一变指纹即变、当轮立刻重发；无状态作用域（:nostate）直接放行（Provider 无会话历史，压制=真空）。
 *  时间戳进同一本持久账本（第5列），PWA 重载不清零——几小时窗口跨重载依然成立。 */
export function tailOnceEveryMs(convKey: string, kind: string, content: string, ms: number): string {
  if (!convKey || !content) return content || '';
  if (tailScopeIsStateless(convKey)) return content;
  const now = Date.now();
  let seen = timeSeenByConv.get(convKey);
  if (!seen) { seen = new Map(); timeSeenByConv.set(convKey, seen); }
  const key = `${kind}:${fp(content)}`;
  const last = seen.get(key);
  if (last != null && now - last < ms) return '';
  seen.set(key, now);
  touchedByConv.set(convKey, now);
  if (seen.size > 200) { // 时间账封顶：删最旧一半
    const es = [...seen.entries()].sort((a, b) => a[1] - b[1]);
    for (let i = 0; i < es.length >> 1; i++) seen.delete(es[i][0]);
  }
  saveLedgerSoon();
  return content;
}

/** 三七二批·kind级节流（反僵化）：同一注入源距上次真实注入不足 minGap 轮 → false。
 *  与 tailOnce 的内容指纹互补：内容每轮都在换的源（如人格证据，每轮选出的旧话不同）光靠指纹
 *  拦不住"每轮都注一条新的"——TA每轮都被旧话锚一次，越说越像在复读自己。标记与轮号一起
 *  存进同一本持久账本，App重载不重置。 */
export function tailLastTurn(convKey: string, kind: string): number | undefined {
  if (!convKey || !kind) return undefined;
  return seenByConv.get(convKey)?.get(`${kind}:@last`);
}

export function tailNoteTurn(convKey: string, kind: string, turn?: number): void {
  if (!convKey || !kind) return;
  const t = turn ?? (turnByConv.get(convKey) || 0);
  let seen = seenByConv.get(convKey);
  if (!seen) { seen = new Map(); seenByConv.set(convKey, seen); }
  writeTurnProof(seen, `${kind}:@last`, t);
  touchedByConv.set(convKey, Date.now());
  saveLedgerSoon();
}

export function tailKindGate(convKey: string, kind: string, minGap: number): boolean {
  if (!convKey) return true;
  const turn = turnByConv.get(convKey) || 0;
  let seen = seenByConv.get(convKey);
  if (!seen) { seen = new Map(); seenByConv.set(convKey, seen); }
  const key = `${kind}:@last`;
  const last = seen.get(key);
  if (last != null && turn - last < minGap) return false;
  writeTurnProof(seen, key, turn);
  touchedByConv.set(convKey, Date.now());
  saveLedgerSoon();
  return true;
}

/** 一组行（检索出的每条记忆）：逐行去重，返回本轮还该发的行。无状态作用域整组放行（见 tailOnce）。 */
export function tailFilterLines(convKey: string, kind: string, lines: string[], horizon = DEF_HORIZON): string[] {
  if (!convKey) return lines;
  return lines.filter((l) => tailOnce(convKey, kind, l, horizon) !== '');
}

/**
 * 柔性目标带若决定把一个“可再取回”的块延后一轮，撤销它刚才的内容送达凭证；人格证据还可一并
 * 撤销 kind 频率闸。只删精确 kind+全文指纹，不碰同轮其他记忆，也不保存正文。
 */
export function tailRelease(convKey: string, kind: string, content: string, releaseKindGate = false): void {
  if (!convKey || !kind || !content) return;
  const seen = seenByConv.get(convKey);
  if (!seen) return;
  deleteTurnProof(seen, `${kind}:${fp(content)}`);
  if (releaseKindGate) deleteTurnProof(seen, `${kind}:@last`);
  touchedByConv.set(convKey, Date.now());
  saveLedgerSoon();
}

/** 八五一批·发送未交接回滚：装配动态尾之前先给这条对话的账本拍快照（轮号+全部内容/kind标记）。
 *  发送路拿到 !handedOff（载荷从未离开本机）时用 tailLedgerRestore 整体回滚——否则重试轮的重新装配
 *  会被"幽灵记账"误压：记忆/世界书/pbox 在8轮闸内不再注入，TA平白失忆。快照只存指纹+轮号（与账本
 *  本体同规格，不含任何记忆正文），正常成功路径上快照随函数作用域丢弃，零持久成本。 */
export type TailLedgerCheckpoint = { hadTurn: boolean; turn: number; seen: Array<[string, number]> | null };
const checkpointProofIdentities = new WeakMap<TailLedgerCheckpoint, Map<string, object>>();

export function tailLedgerCheckpoint(convKey: string): TailLedgerCheckpoint | null {
  if (!convKey) return null;
  const seen = seenByConv.get(convKey);
  const cp: TailLedgerCheckpoint = {
    hadTurn: turnByConv.has(convKey),
    turn: turnByConv.get(convKey) || 0,
    seen: seen ? [...seen] : null,
  };
  checkpointProofIdentities.set(cp, new Map(seen ? turnProofIdentities.get(seen) : undefined));
  return cp;
}

/** 恢复到 checkpoint 时刻：轮号退回、快照之后的所有记账（tailOnce内容指纹/tailKindGate标记）作废。
 *  只动这一条 convKey，别的对话账本零影响；快照为 null（当时没给出键）时不动任何东西。 */
export function tailLedgerRestore(convKey: string, cp: TailLedgerCheckpoint | null): void {
  if (!convKey || !cp) return;
  if (cp.hadTurn) turnByConv.set(convKey, cp.turn);
  else turnByConv.delete(convKey);
  // 一一〇七批（塔罗独审 Low-H）：不再用快照整体替换 seen。整体替换会把"快照之后被别人撤销的键"随快照一起复活——
  // 典型：用户轮快照取在隐藏轮记账之后、隐藏轮被拒后 tailLedgerRevokeTurn 撤掉自己的账、随后用户轮 !handedOff 回滚 → 幽灵账回魂，下一轮漏送。
  // 只保留当前账本与快照中身份仍相同的交集，并退回快照轮号；已撤或重写的键**不复活**。
  // 并发 restore 会回退共享轮号，快照后尚未交接的新账也可能带更小的轮号，不能据此推断已送达。
  // 因此快照外的键全部作废；并发真送达材料可能保守多送一次，但绝不凭未交接幽灵账压掉记忆或人格证据。
  const current = seenByConv.get(convKey);
  if (current) {
    const snapshot = cp.seen ? new Map(cp.seen) : null;
    const snapshotIdentities = checkpointProofIdentities.get(cp);
    const currentIdentities = turnProofIdentities.get(current);
    for (const key of [...current.keys()]) {
      const snapAt = snapshot ? snapshot.get(key) : undefined;
      const identity = currentIdentities?.get(key);
      if (snapAt !== undefined && identity && snapshotIdentities?.get(key) === identity) current.set(key, snapAt);
      else deleteTurnProof(current, key);
    }
    if (current.size === 0) seenByConv.delete(convKey);
  }
  touchedByConv.set(convKey, Date.now());
  saveLedgerSoon();
}

/** 一一〇七批（塔罗独审 Low-1）：只撤销某一个轮号写下的记账（tailOnce 内容指纹 / tailKindGate 标记），轮号与别的轮的记账原样保留。
 *  隐藏续写在快照之后 bump 了自己的轮号，准备期间若用户私聊也 bump 并记了账，再整体 tailLedgerRestore 会把用户轮的真实记账一并作废
 *  （下一轮把刚送过的人格证据/口径修正行再送一次）；此时只撤自己轮号的条目即可。时间窗账本（tailOnceEveryMs）不按轮号记，不在此列。 */
export function tailLedgerRevokeTurn(convKey: string, turn: number): number {
  if (!convKey || !Number.isFinite(turn)) return 0;
  const seen = seenByConv.get(convKey);
  if (!seen) return 0;
  let revoked = 0;
  for (const [key, at] of [...seen.entries()]) {
    if (at === turn) { deleteTurnProof(seen, key); revoked++; }
  }
  if (revoked) { touchedByConv.set(convKey, Date.now()); saveLedgerSoon(); }
  return revoked;
}
