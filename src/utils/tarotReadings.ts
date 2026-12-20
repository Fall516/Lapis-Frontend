// ── 塔罗原件客户端（一一〇六批，001 P1）──
// 原件（问题/牌阵/种子/牌）由 tarotDeck 零模型抽出后立刻 POST 到服务器 /api/tarot/readings（同源 fetch 自动带接入密钥），
// 私聊/群聊/空间三处入口读同一份；重开不重抽。
// 解读不新增模型路径：私聊沿现有 runHiddenContinuation（与联网搜索把资料交给角色同一条路，带持久 requestId），
// 群聊沿现有 sendGroupMessage（角色按群聊既有规则各自回应）。派发前先用 CAS 在服务器登记回执（防两处入口重复请），
// 派发没发出去再把回执放回 none，让用户可以重试；已经发出去的不重买。
import { buildTarotReadingBrief, drawTarotCards, selectTarotCards, newTarotSeed, tarotCardTitle, TAROT_SPREADS_BY_ID, type TarotDrawnCard } from './tarotDeck.ts';

// chatStore 只在真正派发时动态加载：本模块可在 Node 单测里注入替身而不拖进整个聊天仓库。
// requireIdle：角色私聊在途（流槽或持久"正在生成"标记）时按"未离机"返回 false，准备期间被别的回合占槽也不覆盖——
// 两处判定都在 runHiddenContinuation 内部（hiddenContinuationGuard），这里只是声明"塔罗是用户随时触发的入口"。
const defaultRunHidden = async (aiId: string, text: string, o: { requestId: string }): Promise<boolean> =>
  (await import('../stores/chatStore')).useChatStore.getState().runHiddenContinuation(aiId, text, { ...o, requireIdle: true });
const defaultSendGroup = async (roomId: string, text: string): Promise<void> => {
  // 有意不等整轮群回合：sendGroupMessage 在首个 await 之前就把用户消息上屏并入缓存（或在群计划/并发时入持久发件箱），
  // 之后的多轮成员回复可能持续数分钟，由群聊机制自己呈现与记账；这里只接同步/导入期的失败（B 审 F6）。
  const p: unknown = (await import('../stores/chatStore')).useChatStore.getState().sendGroupMessage(roomId, text); // 接口声明为 void，实现是 async
  void Promise.resolve(p).catch(() => { /* 群回合内部的失败由群聊既有恢复/提示呈现 */ });
};
const defaultRoomExists = async (roomId: string): Promise<boolean> =>
  (await import('../stores/appStore')).useAppStore.getState().rooms.some((r) => r.id === roomId);

export interface TarotInterpretation { status: 'none' | 'requested' | 'shared'; requestId?: string; targetRoomId?: string | null; aiId?: string; at?: string; previousRequestIds?: string[] }
export interface TarotReading {
  id: string; aiId: string; roomId: string | null; source: 'space' | 'private' | 'group';
  question: string; spreadId: string; seed: string; cards: TarotDrawnCard[]; createdAt: string; rev: number; interpretation: TarotInterpretation;
}
type Fetcher = typeof fetch;
const api = (): Fetcher => globalThis.fetch.bind(globalThis);

export function newTarotReadingId(): string {
  return `tr-${Date.now().toString(36)}-${newTarotSeed().slice(0, 12)}`;
}

/** 本地先抽（确定性），再把原件送到服务器；服务器已有同 id 同内容则沿用（created=false）。 */
export function composeTarotReading(input: { aiId: string; roomId?: string | null; source: 'space' | 'private' | 'group'; question: string; spreadId: string; selection?: { seed: string; positions: readonly number[] } }): TarotReading {
  const seed = input.selection?.seed ?? newTarotSeed();
  if (input.selection && !/^[0-9a-f]{64}$/.test(seed)) throw new Error('这副牌的洗牌记录无效，请重新洗牌');
  const spread = TAROT_SPREADS_BY_ID[input.spreadId];
  if (!spread) throw new Error(`unknown spread ${input.spreadId}`);
  return {
    id: newTarotReadingId(), aiId: input.aiId, roomId: input.roomId || null, source: input.source,
    question: String(input.question || '').replace(/\s+/g, ' ').trim().slice(0, 200), spreadId: input.spreadId, seed,
    cards: input.selection ? selectTarotCards(input.spreadId, seed, input.selection.positions) : drawTarotCards(input.spreadId, seed), createdAt: new Date().toISOString(), rev: 0, interpretation: { status: 'none' },
  };
}

export async function saveTarotReading(reading: TarotReading, fetcher: Fetcher = api(), retried = false): Promise<{ ok: true; reading: TarotReading; created: boolean } | { ok: false; msg: string }> {
  try {
    const r = await fetcher('/api/tarot/readings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(reading), signal: AbortSignal.timeout(15000) });
    const d: any = await r.json().catch(() => ({}));
    if (r.status === 409) {
      // 两种 409 要分开：原件文件刚在别处被更新（服务器已改以磁盘为准；创建是幂等的，同一副牌原样再提交一次即可，不重抽）
      // ≠ 同编号不同牌（才需要重抽）。
      if (/primary changed on disk/.test(String(d?.reason || ''))) {
        if (!retried) return saveTarotReading(reading, fetcher, true);
        return { ok: false, msg: '占卜记录刚在别处被连续更新，这副牌没保存成；稍后再抽一次' };
      }
      return { ok: false, msg: '这副牌的编号已被另一次不同的抽牌占用，请重新抽一次' };
    }
    if (!r.ok || !d?.reading) return { ok: false, msg: serverErrorMessage(r.status, d) };
    return { ok: true, reading: d.reading as TarotReading, created: !!d.created };
  } catch (e: any) { return { ok: false, msg: e?.name === 'TimeoutError' ? '保存超时' : (e?.message || '网络问题') }; }
}
export async function listTarotReadings(filter: { aiId?: string; roomId?: string | null; limit?: number } = {}, fetcher: Fetcher = api()): Promise<TarotReading[]> {
  const q = new URLSearchParams();
  if (filter.aiId) q.set('aiId', filter.aiId);
  if (filter.roomId !== undefined) q.set('roomId', filter.roomId === null ? '' : filter.roomId);
  if (filter.limit) q.set('limit', String(filter.limit));
  const r = await fetcher(`/api/tarot/readings?${q.toString()}`, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const d: any = await r.json();
  return Array.isArray(d?.readings) ? d.readings : [];
}
export async function getTarotReading(id: string, fetcher: Fetcher = api()): Promise<TarotReading | null> {
  const r = await fetcher(`/api/tarot/readings/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(15000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return ((await r.json()) as any)?.reading || null;
}
/** 服务器 409 的原因 → 给用户看的话（服务器是唯一裁判：rev 冲突、旧请求未失败、请求号已用过、已到账本不能撤回、已分享终态）。 */
function conflictMessage(reason: string): string {
  if (/not failed/.test(reason)) return '上一次请求还没有被服务器确认为失败，不能重复请';
  if (/already used/.test(reason)) return '这个请求号之前用过了，不能再用';
  if (/reached the ledger/.test(reason)) return '这次请求已经到了服务器，不能撤回';
  if (/shared is terminal|cannot share/.test(reason)) return '这副牌已经分享或请过解读了';
  if (/claim too old to release/.test(reason)) return '这次认领已经过了可放回的时间窗，服务器不能确认它没发出去；先去聊天记录看看';
  if (/primary changed on disk/.test(reason)) return '占卜记录刚在别处被更新，已重新读取，请再点一次';
  return '另一处刚刚已经处理了这副牌';
}
function serverErrorMessage(status: number, d: any): string {
  if (status === 507) return `占卜记录已满（${d?.max ?? ''} 条）。为了不删旧记录，暂时不能新建；先整理或导出旧记录`;
  if (status === 503 && d?.error === 'hold') return `占卜记录文件被保护性冻结（${String(d?.reason || '')}），暂时只读，等整理后再试`;
  return String(d?.error ? `${d.error}${d.field ? `:${d.field}` : ''}` : `HTTP ${status}`);
}
export type TarotPatchResult = { ok: true; reading: TarotReading } | { ok: false; conflict: boolean; reason?: string; msg: string };
async function patchInterpretation(id: string, expectedRev: number, interpretation: TarotInterpretation, fetcher: Fetcher): Promise<TarotPatchResult> {
  try {
    const r = await fetcher(`/api/tarot/readings/${encodeURIComponent(id)}/interpretation`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedRev, interpretation }), signal: AbortSignal.timeout(15000) });
    const d: any = await r.json().catch(() => ({}));
    if (r.status === 409) { const reason = String(d?.reason || ''); return { ok: false, conflict: true, reason, msg: conflictMessage(reason) }; }
    if (!r.ok || !d?.reading) return { ok: false, conflict: false, msg: serverErrorMessage(r.status, d) };
    return { ok: true, reading: d.reading as TarotReading };
  } catch (e: any) { return { ok: false, conflict: false, msg: e?.name === 'TimeoutError' ? '登记超时' : (e?.message || '网络问题') }; }
}

/** 与服务器 nextTarotAttemptRequestId 同一算法：当前号与历史里最大的 aN（tarot:<id> 视为 1）再 +1，永不复用退役号。
 *  固定反例：旧写法 previousRequestIds.length+2 在历史满 10 条后永远给 a12，而 a12 早已派发过。 */
export function nextTarotAttemptRequestId(readingId: string, interpretation: TarotInterpretation): string {
  const ids = [interpretation.requestId, ...(interpretation.previousRequestIds || [])].filter((x): x is string => !!x);
  let max = 1;
  for (const id of ids) { const m = id.match(/:a(\d+)$/); const n = m ? parseInt(m[1], 10) : 1; if (n > max) max = n; }
  return `tarot:${readingId}:a${max + 1}`;
}

export type TarotAskResult =
  | { kind: 'sent'; reading: TarotReading }
  | { kind: 'already'; reading: TarotReading }
  | { kind: 'conflict'; msg?: string }
  | { kind: 'failed'; msg: string; reading?: TarotReading }
  /** 派发结果不明（发送链抛错，或放回认领时服务器说请求其实已到账）：认领原样保留，不重购；让用户查进度/看聊天。 */
  | { kind: 'uncertain'; msg: string; reading: TarotReading };

type RunHidden = (aiId: string, envText: string, o: { requestId: string }) => Promise<boolean>;
/** 派发一次隐藏续写并按三态结算：true=发送链已交接；false=发送链明确说载荷没离开本机（可放回认领）；'unknown'=抛错，结果不明（保留认领）。 */
async function dispatchHidden(runHidden: RunHidden, aiId: string, brief: string, requestId: string): Promise<true | false | 'unknown'> {
  try { return (await runHidden(aiId, brief, { requestId })) ? true : false; } catch { return 'unknown'; }
}
/** 放回认领（status/requestId 由调用方给出）。服务器若判定该请求号已到账本（或 rev 已变）会 409：那就保留认领、报结果不明，绝不伪造"没发出去"。 */
async function undoClaim(reading: TarotReading, claimed: TarotReading, undoTo: TarotInterpretation, fetcher: Fetcher): Promise<TarotAskResult> {
  const released = await patchInterpretation(reading.id, claimed.rev, undoTo, fetcher);
  if (released.ok) return { kind: 'failed', msg: '这次没能交给TA（TA 正在私聊里回复中，或连接暂时不可用），这次认领已放回；等TA说完再试', reading: released.reading };
  const latest = await getTarotReading(reading.id, fetcher).catch(() => null);
  return {
    kind: 'uncertain',
    msg: released.conflict && /reached the ledger|not failed|claim too old/.test(released.reason || '')
      ? '服务器不能确认这次请求没发出去（它可能已经到了TA那边），没有重复发；去聊天看或稍后查进度'
      : `这次没能确认是否交给了TA（${released.msg}），没有重复发；稍后查进度或去聊天看`,
    reading: latest || claimed,
  };
}

/** 私聊：先 CAS 登记"已请解读"，再沿隐藏续写把牌面交给角色。
 *  发送链明确未发出 → 放回 none（服务器核过该请求号从未到账才放行）；抛错/放回被拒 → 保留认领，报结果不明，不重购，也不承诺费用。 */
export async function askRoleToInterpret(reading: TarotReading, opts: { askerName?: string } = {}, deps: { fetcher?: Fetcher; runHidden?: RunHidden } = {}): Promise<TarotAskResult> {
  if (reading.interpretation.status !== 'none') return { kind: 'already', reading };
  const fetcher = deps.fetcher || api();
  // 第一次用 tarot:<id>；若之前认领过又放回（历史里已有号），用历史最大号 +1——放回过的号服务器不允许再用。
  const requestId = reading.interpretation.previousRequestIds?.length ? nextTarotAttemptRequestId(reading.id, reading.interpretation) : `tarot:${reading.id}`;
  const claimed = await patchInterpretation(reading.id, reading.rev, { status: 'requested', requestId, aiId: reading.aiId }, fetcher);
  if (!claimed.ok) return claimed.conflict ? { kind: 'conflict', msg: claimed.msg } : { kind: 'failed', msg: claimed.msg };
  const brief = buildTarotReadingBrief(reading, { askerName: opts.askerName });
  const handed = await dispatchHidden(deps.runHidden || defaultRunHidden, reading.aiId, brief, requestId);
  if (handed === true) return { kind: 'sent', reading: claimed.reading };
  if (handed === 'unknown') return { kind: 'uncertain', msg: '这次交给TA的结果没有确认到（连接中断）；没有重复发，稍后点"查进度"或去聊天看', reading: claimed.reading };
  return undoClaim(reading, claimed.reading, { status: 'none' }, fetcher);
}

/** 已请过解读后的真实进度：只读服务器请求账本（GET /api/chat/request/:id，零模型）。
 *  completed=TA 已回复；pending=还在进行（accepted/running/deferred）；failed=账本终态为失败/取消（唯一允许"再请一次"的情况）；
 *  interrupted=服务器重启时中断，可能已付费或迟到完成，结果待核实、不自动重发；
 *  unknown=账本里找不到这条（可能根本没到服务器，也可能正在途中）——不自动重发，让用户先看聊天记录。
 *  只对私聊 requested 的当前请求号有效；群聊 shared 不走这条账（群回执由群聊既有机制呈现）。 */
export type TarotProgress = 'completed' | 'pending' | 'failed' | 'interrupted' | 'unknown' | 'not-requested';
export async function checkInterpretationProgress(reading: TarotReading, fetcher: Fetcher = api()): Promise<TarotProgress> {
  const requestId = reading.interpretation.status === 'requested' ? reading.interpretation.requestId : '';
  if (!requestId) return 'not-requested';
  try {
    const r = await fetcher(`/api/chat/request/${encodeURIComponent(requestId)}`, { signal: AbortSignal.timeout(15000), cache: 'no-store' });
    if (r.status === 404) return 'unknown';
    if (!r.ok) return 'unknown';
    const d: any = await r.json().catch(() => ({}));
    const state = String(d?.request?.state || '');
    if (state === 'completed' || d?.completion) return 'completed';
    if (state === 'failed' || state === 'cancelled') return 'failed';
    if (state === 'interrupted') return 'interrupted';
    if (state === 'accepted' || state === 'running' || state === 'deferred') return 'pending';
    return 'unknown';
  } catch { return 'unknown'; }
}
export function tarotProgressMessage(progress: TarotProgress): string {
  switch (progress) {
    case 'completed': return 'TA 已经回复了，去私聊看';
    case 'pending': return 'TA 还在想…';
    case 'failed': return '这次解读没成功（服务器账本记为失败/取消），可以再请一次';
    case 'interrupted': return '上次请求在服务器重启时中断了，结果待核实：先去聊天记录看TA有没有回，这里不自动重发';
    case 'unknown': return '结果暂时没确认，不自动重发；先去聊天记录看看。聊天里也没有的话，可以重新抽一副（这副会留在记录里）';
    default: return '';
  }
}
/** 再请一次：现读账本确认上次派发已 failed/cancelled（这里只是预检，服务器 PATCH 会再用自己的账本核一遍），用历史最大号 +1 的新请求号认领；
 *  旧请求号进历史，不覆盖。发送链明确未发出 → 退回上一次的请求号；抛错/退回被拒 → 保留新认领，报结果不明。 */
export async function reaskRoleToInterpret(reading: TarotReading, opts: { askerName?: string } = {}, deps: { fetcher?: Fetcher; runHidden?: RunHidden } = {}): Promise<TarotAskResult> {
  const fetcher = deps.fetcher || api();
  const previousId = reading.interpretation.status === 'requested' ? reading.interpretation.requestId : '';
  if (!previousId) return { kind: 'failed', msg: '这副牌还没有请过解读', reading };
  const progress = await checkInterpretationProgress(reading, fetcher);
  if (progress !== 'failed') {
    return { kind: 'failed', msg: progress === 'completed' ? 'TA 已经回复过了，去聊天看' : progress === 'pending' ? 'TA 还在想，先别重复请' : tarotProgressMessage(progress), reading };
  }
  const requestId = nextTarotAttemptRequestId(reading.id, reading.interpretation);
  const claimed = await patchInterpretation(reading.id, reading.rev, { status: 'requested', requestId, aiId: reading.aiId }, fetcher);
  if (!claimed.ok) return claimed.conflict ? { kind: 'conflict', msg: claimed.msg } : { kind: 'failed', msg: claimed.msg };
  const handed = await dispatchHidden(deps.runHidden || defaultRunHidden, reading.aiId, buildTarotReadingBrief(reading, { askerName: opts.askerName }), requestId);
  if (handed === true) return { kind: 'sent', reading: claimed.reading };
  if (handed === 'unknown') return { kind: 'uncertain', msg: '这次重新交给TA的结果没有确认到（连接中断）；没有再发，稍后点"查进度"或去聊天看', reading: claimed.reading };
  // 没发出去：退回上一次的请求号（服务器只在新号从未到账时放行），新号留在历史里永不复用。
  return undoClaim(reading, claimed.reading, { status: 'requested', requestId: previousId, aiId: reading.aiId }, fetcher);
}

/** 群聊：登记后把牌面作为一条可见消息发进群，角色按群聊既有规则回应（不新增模型路径）。 */
export function buildTarotShareMessage(reading: TarotReading): string {
  const spread = TAROT_SPREADS_BY_ID[reading.spreadId];
  const lines = [`🔮 我刚抽了一副塔罗牌${reading.question ? `，问的是：${reading.question}` : ''}`, `牌阵：${spread ? `${spread.zh}（${spread.count} 张）` : reading.spreadId}`];
  reading.cards.forEach((c, i) => lines.push(`${i + 1}. ${spread?.slots[i]?.label || `第${i + 1}张`}：${tarotCardTitle(c)}`));
  lines.push('大家帮我看看这副牌？');
  return lines.join('\n');
}
export async function shareReadingToRoom(reading: TarotReading, roomId: string, deps: { fetcher?: Fetcher; sendGroup?: (roomId: string, text: string) => void | Promise<void>; roomExists?: (roomId: string) => Promise<boolean> } = {}): Promise<TarotAskResult> {
  if (reading.interpretation.status !== 'none') return { kind: 'already', reading };
  const fetcher = deps.fetcher || api();
  // sendGroupMessage 对不存在的房间会静默返回：登记前先核房间还在，否则会把一次没发出去的分享登记成终态。
  const roomExists = deps.roomExists || (deps.sendGroup ? async () => true : defaultRoomExists);
  if (!(await roomExists(roomId))) return { kind: 'failed', msg: '这个群聊已经不存在了，没有登记也没有发送', reading };
  const claimed = await patchInterpretation(reading.id, reading.rev, { status: 'shared', targetRoomId: roomId }, fetcher);
  if (!claimed.ok) return claimed.conflict ? { kind: 'conflict', msg: claimed.msg } : { kind: 'failed', msg: claimed.msg };
  const sendGroup = deps.sendGroup || defaultSendGroup;
  // 群聊分享只是把一条可见消息交给群聊既有发送链；这里没有 tarot 请求账可查，之后的群回执/费用由群聊机制自己呈现，不在本页冒充进度。
  try { await sendGroup(roomId, buildTarotShareMessage(reading)); } catch (e: any) {
    // shared 是终态，服务器不允许从 shared 放回 none：发送链同步抛错时如实报告，不伪造已发出，也不伪造未扣费。
    const latest = await getTarotReading(reading.id, fetcher).catch(() => null);
    return { kind: 'uncertain', msg: `发进群聊时出错（${e?.message || '未知'}）；这副牌已登记为分享到该群，请到群里确认是否已出现，这里不自动重发`, reading: latest || claimed.reading };
  }
  return { kind: 'sent', reading: claimed.reading };
}
