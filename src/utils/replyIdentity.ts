/**
 * 回复恢复的传输身份契约。
 *
 * 这里只处理“这个完成包是否属于当前问题”以及“哪条传输入口取得唯一处理权”，
 * 不读写消息正文、模型、记忆或缓存。保持为纯逻辑，便于用假账本做零模型回归测试。
 */
export interface PendingReplyIdentity {
  since: number;
  requestId?: string;
}

export interface CompletedReplyIdentity {
  timestamp?: number;
  requestId?: string | null;
}

export interface PersistedReplyMessageIdentity {
  id: string;
  replyRequestId?: string | null;
  replyCid?: string | null;
}

function compactIdentityHash(value: string): string {
  let a = 0x811c9dc5;
  let b = 5381;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b, 33) ^ code;
  }
  return `${value.length.toString(36)}-${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}

/**
 * 少数通道会在一个 result/完成包内部把整段正文原样拼两次。这与“两条气泡”不是同一个问题：
 * requestId/CID 去重只能拦两次投递，拦不住单个载荷自身已经是 A+A。
 *
 * 这里只折叠“完整正文由两个完全相同的长片段相邻组成”的极窄情况。要求单份至少24字，
 * 且有足够字符多样性和句子结构；“哈哈哈哈”、撒娇叠词、短句复述和不同用户轮的相同回答都不碰。
 */
export function collapseExactRepeatedAssistantPayload(value: string): string {
  const text = String(value || '').replace(/\r\n/g, '\n').trim();
  if (text.length < 48) return text;
  const middle = Math.floor(text.length / 2);
  for (let split = Math.max(24, middle - 8); split <= Math.min(text.length - 24, middle + 8); split++) {
    const left = text.slice(0, split).trimEnd();
    const right = text.slice(split).trimStart();
    if (left !== right || left.length < 24) continue;
    const distinct = new Set(left.replace(/\s/g, '').split('')).size;
    const structured = /[。！？!?；;\n]/.test(left) || left.length >= 60;
    if (distinct >= 8 && structured) return left;
  }
  return text;
}

/**
 * 同一服务器完成回复在实时result、WS connected和HTTP完成箱之间必须使用同一个消息ID。
 * requestId优先；老包没有requestId才退CID，再退服务器完成时间/原流槽ID。
 */
export function canonicalReplyMessageId(
  identity: { requestId?: unknown; cid?: unknown; timestamp?: unknown },
  fallbackId = '',
): string {
  const requestId = String(identity.requestId || '').trim();
  if (requestId) return `reply-r-${compactIdentityHash(requestId)}`;
  const cid = String(identity.cid || '').trim();
  if (cid) return `reply-c-${compactIdentityHash(cid)}`;
  const timestamp = Number(identity.timestamp || 0);
  if (Number.isFinite(timestamp) && timestamp > 0) return `reply-t-${Math.floor(timestamp)}`;
  return String(fallbackId || 'reply-unknown');
}

export function sameReplyMessageIdentity(
  left: Pick<PersistedReplyMessageIdentity, 'id' | 'replyRequestId' | 'replyCid'>,
  right: Pick<PersistedReplyMessageIdentity, 'id' | 'replyRequestId' | 'replyCid'>,
): boolean {
  if (left.id && right.id && left.id === right.id) return true;
  const lr = String(left.replyRequestId || '').trim();
  const rr = String(right.replyRequestId || '').trim();
  if (lr && rr && lr === rr) return true;
  const lc = String(left.replyCid || '').trim();
  const rc = String(right.replyCid || '').trim();
  return !!lc && !!rc && lc === rc;
}

/**
 * 缓存水合与回App瞬显竞速时按传输身份折成一条。正文等字段以后到的副本为准，
 * 但消息ID优先保留canonical reply-*，这样下一次加载仍能稳定合并。
 */
export function collapseReplyIdentityDuplicates<T extends PersistedReplyMessageIdentity>(
  messages: T[],
): { messages: T[]; removedIds: string[]; updatedMessages: T[] } {
  const out: T[] = [];
  const byRequest = new Map<string, number>();
  const byCid = new Map<string, number>();
  const byId = new Map<string, number>();
  const removed = new Set<string>();
  const updated = new Map<string, T>();

  const canonicalRank = (id: string): number => {
    if (id.startsWith('reply-r-')) return 3;
    if (id.startsWith('reply-c-')) return 2;
    if (id.startsWith('reply-t-')) return 1;
    return 0;
  };

  const putIndexes = (message: T, index: number): void => {
    const requestId = String(message.replyRequestId || '').trim();
    const cid = String(message.replyCid || '').trim();
    if (requestId) byRequest.set(requestId, index);
    if (cid) byCid.set(cid, index);
    if (message.id) byId.set(message.id, index);
  };

  for (const message of messages) {
    const requestId = String(message.replyRequestId || '').trim();
    const cid = String(message.replyCid || '').trim();
    const index = (requestId ? byRequest.get(requestId) : undefined)
      ?? (cid ? byCid.get(cid) : undefined)
      ?? byId.get(message.id);
    if (index === undefined) {
      const next = out.length;
      out.push(message);
      putIndexes(message, next);
      continue;
    }

    const previous = out[index];
    // requestId是服务器轮次的第一身份；升级期先到CID、稍后补到requestId时应把持久ID提升为reply-r-*。
    const keepId = canonicalRank(message.id) > canonicalRank(previous.id) ? message.id : previous.id;
    const oldIds = new Set([previous.id, message.id]);
    oldIds.delete(keepId);
    for (const id of oldIds) if (id) removed.add(id);
    const previousContent = String((previous as any).content || '');
    const incomingContent = String((message as any).content || '');
    const merged = {
      ...previous,
      ...message,
      id: keepId,
      replyRequestId: String(message.replyRequestId || previous.replyRequestId || '').trim() || undefined,
      replyCid: String(message.replyCid || previous.replyCid || '').trim() || undefined,
      // 半截缓存不能覆盖已经瞬显的完整完成包。
      ...(previousContent.length > incomingContent.length ? { content: previousContent } : {}),
      timestamp: Math.min(
        Number((previous as any).timestamp || Number.MAX_SAFE_INTEGER),
        Number((message as any).timestamp || Number.MAX_SAFE_INTEGER),
      ),
    } as T;
    out[index] = merged;
    updated.set(merged.id, merged);
    putIndexes(previous, index);
    putIndexes(message, index);
    putIndexes(merged, index);
  }
  return { messages: out, removedIds: [...removed], updatedMessages: [...updated.values()] };
}

export interface PendingInboxIdentity extends PendingReplyIdentity {
  aiId: string;
  roomId: string | null;
}

export interface ReplyInboxCandidate {
  lastCompletedList?: Array<CompletedReplyIdentity & { cid?: string | null; content?: unknown; aiId?: string; roomId?: string | null; truncated?: boolean }>;
  streamBuffers?: Array<{ content?: unknown; thinking?: unknown; aiId?: string; roomId?: string | null; requestId?: string | null }>;
}

export function completedReplyMatchesPending(
  completed: CompletedReplyIdentity | null | undefined,
  pending?: PendingReplyIdentity,
  legacyClockSkewMs = 3000,
): boolean {
  if (!pending) return false;
  const pendingRequest = String(pending.requestId || '').trim();
  const completedRequest = String(completed?.requestId || '').trim();
  // 两边都有requestId时，它是唯一权威归属。时间再接近也不能让上一轮完成包冒充本轮。
  if (pendingRequest && completedRequest) return pendingRequest === completedRequest;
  // 只兼容升级期缺requestId的旧完成包；容差只解决轻微时钟偏差，不复活72小时旧包。
  const timestamp = Number(completed?.timestamp || 0);
  return !!timestamp && timestamp >= pending.since - legacyClockSkewMs;
}

/**
 * 判断一次回复箱读取是否已经拿到“本机正在等的那一轮”的完成包或在途文字。
 * 用于0/120/320ms三拍抢收：第一拍只有空JSON时不能误当成功并取消后两拍。
 */
export function replyInboxHasPendingProgress(
  payload: ReplyInboxCandidate | null | undefined,
  pending: PendingInboxIdentity[],
): boolean {
  if (!payload || !pending.length) return false;
  for (const p of pending) {
    const completed = (payload.lastCompletedList || []).some((x) =>
      !!x?.content
      && (x.aiId || 'companion') === p.aiId
      && (x.roomId ?? null) === p.roomId
      && completedReplyMatchesPending(x, p),
    );
    if (completed) return true;
    const streaming = (payload.streamBuffers || []).some((x) => {
      if ((!x?.content && !x?.thinking)
        || (x.aiId || 'companion') !== p.aiId
        || (x.roomId ?? null) !== p.roomId) return false;
      const expected = String(p.requestId || '').trim();
      const actual = String(x.requestId || '').trim();
      return !(expected && actual && expected !== actual);
    });
    if (streaming) return true;
  }
  return false;
}

export interface ReplyClaimLedger {
  hasLandedCid(id: string): boolean;
  hasLandedRequest(id: string): boolean;
  hasHandledActionCid(id: string): boolean;
  hasHandledActionRequest(id: string): boolean;
  markLandedCid(id: string): void;
  markLandedRequest(id: string): void;
  markHandledActionCid(id: string): void;
  markHandledActionRequest(id: string): void;
}

/**
 * 同步认领一个完成包。调用者提供的mark方法必须同步更新运行期Set；
 * JS单线程下，HTTP抢收、connected整包和实时result只能有一个入口返回true。
 */
export function claimCompletedReplyIdentity(
  ledger: ReplyClaimLedger,
  cid?: string | null,
  requestId?: string | null,
  hasRepeatableAction = false,
): boolean {
  const c = String(cid || '').trim();
  const r = String(requestId || '').trim();
  if (hasRepeatableAction) {
    const handled = (c !== '' && ledger.hasHandledActionCid(c))
      || (r !== '' && ledger.hasHandledActionRequest(r));
    if (c) ledger.markLandedCid(c);
    if (r) ledger.markLandedRequest(r);
    if (handled) {
      if (c) ledger.markHandledActionCid(c);
      if (r) ledger.markHandledActionRequest(r);
      return false;
    }
    // 旧版可能只把回复CID记成“看过”，动作并未执行；不在动作账时仍允许补一次。
    return true;
  }

  const landed = (c !== '' && ledger.hasLandedCid(c))
    || (r !== '' && ledger.hasLandedRequest(r));
  if (c) ledger.markLandedCid(c);
  if (r) ledger.markLandedRequest(r);
  return !landed;
}

/**
 * 旧版本可能在“真正把消息写进本机缓存”之前就把CID/requestId记成已落地。
 * 服务器完成包仍与当前pending严格匹配、而本机在pending之后没有任何可见助手消息时，
 * 允许HTTP回复箱补落一次；正文指纹/消息ID闸仍会继续拦真正的重复。
 */
export function claimedReplyNeedsRepair(
  claimed: boolean,
  pending: PendingReplyIdentity | undefined,
  hasVisibleAssistantAfterPending: boolean,
  hasRepeatableAction = false,
  hasExactRequestMatch = false,
  hasMatchingVisibleReply = false,
): boolean {
  // 这条补救只服务于“已认领但旧版在写消息前中断”的极窄场景。时间容差只能用于
  // 正常认领兼容，不能作为重复补落的授权：回前台的 HTTP、connected 与实时 result
  // 并发到达时，它会把同一回复再写一遍。当前 requestId 精确相同且页面没有同身份消息
  // 才允许补一次；没有 requestId 的旧包仍可由首次正常认领恢复，不冒险二次补落。
  return !claimed
    && !!pending
    && hasExactRequestMatch
    && !hasVisibleAssistantAfterPending
    && !hasMatchingVisibleReply
    && !hasRepeatableAction;
}

export interface ReplyTimelineIdentity {
  id: string;
  role: 'user' | 'assistant' | string;
  timestamp: number;
  aiId?: string | null;
  roomId?: string | null;
  replyRequestId?: string | null;
  replyCid?: string | null;
  isSystem?: boolean;
  recoveryRequestId?: string;
  recoverySince?: number;
  recoveryChatSurface?: string;
  truncated?: boolean;
}

/** Status/partial bubbles retain a recovery identity, never a completed reply identity. */
export function replyRecoveryNoticeIdentity(
  notice: ReplyTimelineIdentity, messages: ReplyTimelineIdentity[], now: number,
): { requestId: string; since: number; aiId: string; roomId: string | null; chatSurface?: string } | null {
  if (!notice.id.startsWith('stuck-note-') && !(notice.truncated && notice.recoveryRequestId)) return null;
  const aiId = notice.aiId || 'companion';
  const roomId = notice.roomId ?? null;
  const exact = String(notice.recoveryRequestId || '').trim();
  const same = (m: ReplyTimelineIdentity) => (m.aiId || 'companion') === aiId && (m.roomId ?? null) === roomId;
  const user = [...messages].reverse().find((m) => m.role === 'user' && same(m)
    && (exact ? m.id === exact : m.timestamp <= notice.timestamp));
  // Old warnings have no member request identity: infer only a recent private user,
  // bounded by one hour overall and fifteen minutes between user and warning.
  if (!exact && (!user || roomId || now - user.timestamp > 60 * 60_000
    || notice.timestamp - user.timestamp > 15 * 60_000)) return null;
  const since = Number(notice.recoverySince || user?.timestamp || notice.timestamp);
  if (!since || since > now || now - since >= 72 * 60 * 60_000) return null;
  return { requestId: exact || user!.id, since, aiId, roomId,
    ...(notice.recoveryChatSurface ? { chatSurface: notice.recoveryChatSurface } : {}) };
}

/** Only the completed original request may retire its warning, including redelivery. */
export function replyRecoveryNoticeIds(
  messages: ReplyTimelineIdentity[],
  completed: { requestId?: unknown; aiId?: string | null; roomId?: string | null },
  now: number,
): string[] {
  const requestId = String(completed.requestId || '').trim();
  if (!requestId) return [];
  return messages.filter((m) => (m.id.startsWith('stuck-note-') || (!!m.truncated && !!m.recoveryRequestId))
    && (m.aiId || 'companion') === (completed.aiId || 'companion')
    && (m.roomId ?? null) === (completed.roomId ?? null)
    && replyRecoveryNoticeIdentity(m, messages, now)?.requestId === requestId).map((m) => m.id);
}

/** A private reply's explicit identity outranks time; only legacy rows lack both IDs. */
export function privateReplyAnswersUser(
  assistant: ReplyTimelineIdentity, user: ReplyTimelineIdentity, expectedCid = '', inclusive = true,
): boolean {
  if (assistant.role !== 'assistant' || assistant.isSystem || assistant.truncated || assistant.id.startsWith('stuck-note-')
    || (assistant.aiId || 'companion') !== (user.aiId || 'companion') || assistant.roomId || user.roomId) return false;
  const owner = String(assistant.replyRequestId || '').trim();
  if (owner) return owner === user.id;
  const cid = String(assistant.replyCid || '').trim();
  if (cid) return cid === expectedCid;
  return inclusive ? assistant.timestamp >= user.timestamp : assistant.timestamp > user.timestamp;
}

/**
 * 最后一层“服务器答完、手机却没落泡”修复。
 *
 * localStorage 的 landed 账只代表某条传输入口抢到了处理权，不足以证明 IndexedDB/React
 * 已经真正写入气泡。若页面恰在认领与写盘之间冻结，pending 也可能已被结束事件清掉，之后
 * 每次重连都会被 landed 账拦住，形成用户看到的永久无回复。
 *
 * 这里只接受最强身份链：完成包 requestId 必须精确等于本机一条用户消息 id，且同一会话在
 * 该请求没有已落回复；只有无身份的旧行才可使用时间兼容。旧完成包、时间猜测、
 * 协议动作均无权走这条补救，因此不会把上一轮回复重复贴回来。
 */
export function completedReplyRepairsUnansweredUser(
  completed: CompletedReplyIdentity & { cid?: string | null; aiId?: string | null; roomId?: string | null },
  messages: ReplyTimelineIdentity[],
  hasRepeatableAction = false,
): boolean {
  if (hasRepeatableAction) return false;
  const requestId = String(completed?.requestId || '').trim();
  if (!requestId) return false;
  const aiId = String(completed?.aiId || 'companion');
  const roomId = completed?.roomId ?? null;
  const user = messages.find((m) => m.role === 'user'
    && m.id === requestId
    && String(m.aiId || 'companion') === aiId
    && (m.roomId ?? null) === roomId);
  if (!user) return false;
  const completedAt = Number(completed?.timestamp || 0);
  if (completedAt && completedAt < Number(user.timestamp || 0) - 3000) return false;
  const cid = String(completed?.cid || '').trim();
  if (!roomId) return !messages.some((m) => privateReplyAnswersUser(m, user, cid));
  return !messages.some((m) => m.role === 'assistant'
    && String(m.aiId || 'companion') === aiId
    && (m.roomId ?? null) === roomId
    // “等得有点久”等救援小注只是状态，不是这个问题的回答。旧逻辑把它也算作
    // 已回答，恰好会永久挡住随后按精确 requestId 找回的真实完成正文。
    && !m.isSystem
    && !m.id.startsWith('stuck-note-')
    // 看门狗把已收到的半截正文标成 truncated；它同样不是最终回答，
    // 必须允许完成箱在 iOS 回前台时用同一 requestId 原地补全。
    && !m.truncated
    && (
      String(m.replyRequestId || '').trim() === requestId
      || (!!cid && String(m.replyCid || '').trim() === cid)
      || Number(m.timestamp || 0) >= Number(user.timestamp || 0)
    ));
}
