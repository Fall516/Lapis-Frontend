import { stageUploadBody, uploadBlob, UPLOAD_BLOB_STALL_MS, type StagedUpload, type UploadFailureKind, type UploadOutcome } from './uploadBlobChannel.ts';
import { classifyPreparedCustody, type PreparedCustodyDisposition, type PreparedCustodyEvidence, type PreparedCustodyIdentity } from '../../shared/preparedCustody1118.mjs';

export type PreparedChatResult = true | false | null;
type SavedTurn = { body: string; at: number; deliveryState?: 'accepted' | 'deferred'; terminalCustodyUnconfirmed?: true;
  custody?: { version: 1; identity: PreparedCustodyIdentity; handoffStarted: boolean } };
type CustodyOwner = Pick<PreparedCustodyIdentity, 'aiId' | 'roomId' | 'attempt'>;
/** uploading=服务器在确认分片；paused=这次没传完，已确认的保留、稍后续传；fallback=这次改为整包发送。 */
export type UploadStatus = {
  sentBytes: number; totalBytes: number; state: 'uploading' | 'paused' | 'fallback';
  reason?: 'unavailable' | 'rejected' | 'no-progress';
};
/** advanced=这次回报里服务器确认的字节确实比上一次多（start 报出已有字节不算）。 */
export type PreparedUploadProgress = UploadStatus & { id: string; advanced: boolean };
// 原件超过这个体积，附件先经分片通道上传，完整件只带引用：实测最慢上行约 66KB/s，
// 8 秒整体截止只适合小件；大件整包重发每次都会在半途被截断、从 0 重来。
const UPLOAD_INLINE_BODY_MAX = 192 * 1024;
// 通道的退路（同一消息号，服务器按消息号去重，不会双派发）：
// 通道不存在/不认线上编码（404/405/422）→ 整包，并在冷却期内不再试通道；
// 连续 3 次被拒收（400/413：盘满、权限、校验）→ 整包；
// 3 分钟没有任何服务器确认的进展 → 这一次整包，下一次仍先试通道续传。3 分钟依据：实测最慢上行 66KB/s
// 传一片约 4 秒，3 分钟一片都没确认说明通道这条路不通；其间退避重试（5/10/20/40/80 秒）已给通道约 5 次机会。
const UPLOAD_NO_PROGRESS_FALLBACK_MS = 3 * 60_000;
const UPLOAD_REJECT_FALLBACK_COUNT = 3;
const UPLOAD_UNAVAILABLE_COOLDOWN_MS = 10 * 60_000;
// 冷原件核对到服务器明确回答“没有这条请求”（HTTP 404 且 JSON 恰为 ok:false / reason:'not-found'）时，
// 才可能按原编号把同一份原件再交一次；别的 404、5xx、超时、断网都仍是“不确定”，照旧只核对。
// 要连续两次、相隔至少 4 秒（与 chatStore 账本缺失判定同一先例），给迟到的第一份留出落账时间。
// 只限 24 小时内的第一次尝试：服务器身份账只保留 72 小时，更旧的“没有”证明不了从未派发。
// 每个页面实例每条原件最多补交 3 次，每次都要重新拿到两次明确回答。
const COLD_ABSENT_CONFIRM_GAP_MS = 4000;
const COLD_ABSENT_MAX_AGE_MS = 24 * 60 * 60_000;
const COLD_ABSENT_REDELIVER_LIMIT = 3;
type UploadFailure = { failure: Exclude<UploadOutcome, { ok: true }> };
type SubmitResult = PreparedChatResult | 'blob-missing' | 'blob-invalid';
type ChannelState = { lastProgressAt: number; rejections: number; unavailableUntil: number };
type UploadWorkerOffer = (job: {
  requestId: string; body: string; stallMs: number;
  parts: { sha256: string; mime: string; totalBytes: number; chunkBytes: number; chunks: { index: number; sha256: string; bytes: Uint8Array }[] }[];
}, onProgress: (sentBytes: number, totalBytes: number) => void, onAlive: () => void, confirm: () => boolean) => Promise<
  { response: Response } | { declined: true } | { uploadFailed: { kind: UploadFailureKind; status?: number } }> | null;
// 冻结/断网会让一次投递长时间悬着。悬太久按未知复位允许重投；失败后排退避重试。
// 同ID重投由服务器幂等账去重，绝不重复调用模型。
type TransportRetryTuning = { baseMs: number; maxMs: number; stuckMs: number };
type TransportDependencies = {
  fetch: typeof fetch;
  read: (id: string) => Promise<SavedTurn | undefined>;
  write: (id: string, value: SavedTurn) => Promise<void>;
  remove: (id: string) => Promise<void>;
  accepted: (ack: any, custody?: PreparedCustodyDisposition) => void;
  canDeliver?: (id: string, payload: any) => boolean;
  retry?: Partial<TransportRetryTuning>;
  retainUntilTerminal?: boolean;
  /** 大件附件经分片通道上传时，服务器已确认的真实字节；只用于界面显示。 */
  uploadProgress?: (progress: PreparedUploadProgress) => void;
};

let offerWorker: ((body: string) => Promise<Response> | null) | undefined;
let offerUploadWorker: UploadWorkerOffer | undefined;
let cancelUploadWorker: ((requestId: string) => void) | undefined;
if (typeof window !== 'undefined' && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  // 提前准备现有后台worker；不阻塞首屏/发送，也不请求通知权限。
  void import('./preparedChatWorker').then((module) => {
    offerWorker = module.offerPreparedChatToWorker;
    offerUploadWorker = module.offerPreparedUploadToWorker;
    cancelUploadWorker = module.cancelPreparedUploadInWorker;
    void module.preparePreparedChatWorker();
  }).catch(() => {});
}

/** 同一请求只运输装配完成的原件；null表示交接尚未确认，绝不是未发送或成功。 */
export class PreparedChatTransport {
  // Proof belongs to the exact object created in this page, never an ID/time heuristic.
  // Tokens contain no message/prompt data. Recovery objects and other page instances
  // have no proof and must still consult the persisted original.
  private freshMessages = new WeakMap<object, { id: string; revoked: boolean }>();
  private freshById = new Map<string, { id: string; revoked: boolean }>();
  private turns = new Map<string, SavedTurn>();
  private flights = new Map<string, Promise<PreparedChatResult>>();
  // 在途投递的“悬挂”截止时刻：过了才允许另起一次。分片通道每发一个请求、每有一次确认就顺延，
  // 慢网下的 finish/交件不会被误判悬挂而起第二路。
  private flightDeadline = new Map<string, number>();
  private retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private retryAttempts = new Map<string, number>();
  private writes = new Map<string, Promise<void>>();
  private restorations = new Map<string, { token: object; promise: Promise<SavedTurn | undefined | null> }>();
  private confirmed = new WeakSet<SavedTurn>();
  private persistedDelivery = new WeakMap<SavedTurn, 'accepted' | 'deferred'>();
  // Pause before cold reads/writes. These tokens never authorize resumption.
  private custodyFences = new Map<string, { terminalUnconfirmed?: boolean; terminalAbsentConfirmed?: boolean; owner?: CustodyOwner }>();
  private coldHandoffs = new WeakSet<SavedTurn>();
  // Consecutive explicit "no such request" answers per cold original. Times only; never authority by themselves.
  private coldAbsences = new WeakMap<SavedTurn, { firstAt: number; lastAt: number }>();
  private coldAbsentRedeliveries = new WeakMap<SavedTurn, number>();
  // 同一份原件字节只算一次线上信封（附件摘要/引用），重试复用；原件本身不改。
  private staged = new WeakMap<SavedTurn, Promise<StagedUpload | null>>();
  private uploads = new Map<string, UploadStatus>();
  private channels = new Map<string, ChannelState>();
  private keepaliveBytes = 0;
  private deps: TransportDependencies;
  private retryTuning: TransportRetryTuning;
  constructor(deps: TransportDependencies) {
    this.deps = deps;
    const tuning = deps.retry || {};
    this.retryTuning = {
      baseMs: Math.max(1, Number(tuning.baseMs) || 5000),
      maxMs: Math.max(1, Number(tuning.maxMs) || 120000),
      stuckMs: Math.max(1, Number(tuning.stuckMs) || 34000),
    };
    // 回前台立即再冲一遍未确认的原件（隐藏/卸载路径已由调用方接好）。
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') this.flush();
      });
    }
  }

  registerFreshMessage(message: { id: string }): void {
    if (!message.id || this.freshMessages.has(message) || this.freshById.has(message.id) || this.turns.has(message.id)) return;
    const proof = { id: message.id, revoked: false };
    this.freshMessages.set(message, proof);
    this.freshById.set(message.id, proof);
    // Abandoned activity/no-connection branches may never attempt chat transport.
    // Bound only the optimization tokens; evicted messages retain normal recovery.
    while (this.freshById.size > 256) this.invalidateFreshMessage(this.freshById.keys().next().value!);
  }

  invalidateFreshMessage(id: string): void {
    const proof = this.freshById.get(id);
    if (proof) proof.revoked = true;
    this.freshById.delete(id);
  }

  retryMessage(message: { id: string }): Promise<PreparedChatResult | undefined> | undefined {
    if (this.custodyFences.has(message.id)) return this.terminalCustodyPending(message.id)
      ? this.retry(message.id) : Promise.resolve(null);
    const proof = this.freshMessages.get(message);
    if (proof && !proof.revoked && proof.id === message.id
      && this.freshById.get(message.id) === proof && !this.turns.has(message.id)) return undefined;
    return this.retry(message.id);
  }

  async send(payload: any, writeFirst?: TransportDependencies['write']): Promise<PreparedChatResult> {
    const id = String(payload?.clientRequestId || '');
    // Revoke before any write/await, even if the attempt fails or is later cancelled.
    this.invalidateFreshMessage(id);
    if (!id || !Array.isArray(payload?.messages) || !payload.connection) return false;
    if (this.custodyFences.has(id)) return null;
    if (!this.turns.has(id)) {
      this.restorations.delete(id);
      const saved = { body: JSON.stringify({ payload }), at: Date.now() };
      if (this.deps.retainUntilTerminal) (saved as SavedTurn).custody = { version: 1, handoffStarted: false,
        identity: { requestId: id, aiId: payload.aiId, roomId: payload.roomId ?? null, conversationKey: payload.conversationKey,
          attempt: payload.retryOfAttempt === undefined ? 1 : payload.retryOfAttempt + 1 } };
      this.turns.set(id, saved);
      // 原件先落既有IDB，重开后不能用已消费的动态尾重新装配另一份请求。
      const previous = this.writes.get(id);
      // Some first attempts need to atomically consume a local first-handoff proof
      // along with the original write. Later receipt/attempt writes stay unchanged.
      const writeIfCurrent = () => this.turns.get(id) === saved
        ? writeFirst ? writeFirst(id, saved) : this.deps.write(id, saved)
        : undefined;
      const write = previous ? previous.catch(() => {}).then(writeIfCurrent)
        : writeFirst ? Promise.resolve().then(writeIfCurrent) : this.deps.write(id, saved);
      this.writes.set(id, write);
      try { await write; } catch { if (this.turns.get(id) === saved) this.turns.delete(id); return false; }
      finally { if (this.writes.get(id) === write) this.writes.delete(id); }
    }
    return this.deliver(id);
  }

  async retry(id: string): Promise<PreparedChatResult | undefined> {
    if (!this.turns.has(id)) {
      const saved = await this.restoreRetained(id);
      if (saved === undefined && this.custodyFences.has(id)) {
        const fence = this.custodyFences.get(id)!;
        return fence.terminalUnconfirmed && fence.owner ? this.inspectColdHandoff(id, undefined, fence.owner) : null;
      }
      if (saved === undefined) return undefined;
      if (saved === null) return null;
    }
    return this.deliver(id);
  }

  async prepareOriginalRecovery(id: string, aiId: string, conversationKey: string, sourceAttempt: number): Promise<boolean> {
    try {
      await this.restorations.get(id)?.promise;
      await this.writes.get(id);
      const saved = this.turns.get(id) || await this.restoreRetained(id);
      if (!saved || this.turns.get(id) !== saved || this.flights.has(id)) return false;
      if (saved.deliveryState && !['accepted', 'deferred'].includes(saved.deliveryState)) return false;
      const payload = JSON.parse(saved.body)?.payload;
      if (payload?.clientRequestId !== id || payload.aiId !== aiId || payload.roomId != null
        || payload.conversationKey !== conversationKey || !Number.isSafeInteger(sourceAttempt) || sourceAttempt < 1
        || !Array.isArray(payload.messages) || !payload.messages.length) return false;
      if (!saved.deliveryState && payload.retryOfAttempt !== sourceAttempt) return false;
      // Called only after a fresh exact server approval. Older clients could
      // stamp the approved next payload accepted with the predecessor's ACK.
      // Its retry identity must already match; ordinary accepted originals stay closed.
      if (saved.deliveryState === 'accepted' && payload.retryOfAttempt !== sourceAttempt) return false;
      // Keep all original model materials and budgets; only replace the transport attempt identity.
      const next: SavedTurn = { body: JSON.stringify({ payload: { ...payload, retryOfAttempt: sourceAttempt } }), at: Date.now(),
        ...(saved.custody?.version === 1 ? { custody: { ...saved.custody, handoffStarted: false,
          identity: { ...saved.custody.identity, attempt: sourceAttempt + 1 } } } : {}) };
      let recovered = false;
      const previous = this.writes.get(id);
      const write = (async () => {
        await previous;
        if (this.turns.get(id) !== saved) return;
        // An in-memory receipt whose persistence failed is not authority.
        const original = await this.deps.read(id);
        if (this.turns.get(id) !== saved || original?.body !== saved.body
          || original.deliveryState !== saved.deliveryState) return;
        await this.deps.write(id, next);
        const readback = await this.deps.read(id);
        if (this.turns.get(id) !== saved || readback?.body !== next.body || readback.deliveryState) return;
        this.clearRetry(id);
        this.turns.set(id, next);
        this.custodyFences.delete(id);
        recovered = true;
      })();
      this.writes.set(id, write);
      try { await write; return recovered; }
      finally { if (this.writes.get(id) === write) this.writes.delete(id); }
    } catch { return false; }
  }

  acknowledge(id: string): void {
    if (this.terminalCustodyPending(id)) return;
    this.custodyFences.delete(id);
    this.invalidateFreshMessage(id);
    this.uploads.delete(id);
    this.channels.delete(id);
    this.restorations.delete(id);
    const saved = this.turns.get(id);
    if (saved && typeof saved === 'object') this.confirmed.add(saved);
    this.turns.delete(id);
    this.flights.delete(id);
    this.flightDeadline.delete(id);
    this.clearRetry(id);
    this.removeSaved(id);
  }

  isCurrentDeliveryAttempt(id: string, attemptNo?: unknown): boolean {
    // An unversioned legacy receipt can only describe the first delivery.
    const received = attemptNo === undefined ? 1 : attemptNo;
    if (!Number.isSafeInteger(received) || (received as number) < 1) return false;
    const saved = this.turns.get(id);
    if (!saved) return true; // Cold callers also check pending authority; recheck after restoring the exact bytes below.
    try {
      const payload = JSON.parse(saved.body)?.payload;
      if (payload?.clientRequestId !== id) return false;
      const source = payload.retryOfAttempt;
      if (source !== undefined && (!Number.isSafeInteger(source) || source < 1)) return false;
      return received === (source === undefined ? 1 : source + 1);
    } catch {
      const identity = saved.custody?.version === 1 ? saved.custody.identity : null;
      return !!identity && identity.requestId === id && Number.isSafeInteger(identity.attempt)
        && identity.attempt >= 1 && received === identity.attempt;
    }
  }

  async acceptDelivery(id: string, state: 'accepted' | 'deferred' = 'accepted', attemptNo?: unknown): Promise<boolean> {
    this.invalidateFreshMessage(id);
    if (!this.deps.retainUntilTerminal) { this.acknowledge(id); return true; }
    const saved = this.turns.get(id) || await this.restoreRetained(id);
    if (!saved || this.turns.get(id) !== saved || !this.isCurrentDeliveryAttempt(id, attemptNo)) return false;
    try {
      if (typeof saved.body !== 'string' || JSON.parse(saved.body)?.payload?.clientRequestId !== id) return false;
    } catch { return false; }
    // A late ordinary ACK cannot unpause a later exact root deferral.
    if (saved.deliveryState === 'deferred') state = 'deferred';
    this.confirmed.add(saved);
    this.uploads.delete(id);
    this.channels.delete(id);
    this.clearRetry(id);
    if (this.persistedDelivery.get(saved) === state && !this.writes.has(id) && !saved.terminalCustodyUnconfirmed) return true;
    saved.deliveryState = state;
    const previous = this.writes.get(id);
    const write = (async () => {
      await previous?.catch(() => {});
      if (this.turns.get(id) !== saved) return;
      const snapshot = { ...saved };
      await this.deps.write(id, snapshot);
      this.persistedDelivery.set(saved, snapshot.deliveryState!);
      if (!this.turns.has(id)) await this.deps.remove(id);
    })();
    this.writes.set(id, write);
    try { await write; return this.turns.get(id) === saved; }
    catch { return false; }
    finally { if (this.writes.get(id) === write) this.writes.delete(id); }
  }

  /** Common HTTP/GET/WS custody seam. Preservation is not resumption. */
  async settleReceipt(id: string, evidence: PreparedCustodyEvidence,
    owner?: CustodyOwner): Promise<PreparedCustodyDisposition | null> {
    if (evidence.clientRequestId !== id || !this.isCurrentDeliveryAttempt(id, evidence.attemptNo)) return null;
    const priorFence = this.custodyFences.get(id), token = { terminalUnconfirmed: priorFence?.terminalUnconfirmed,
      terminalAbsentConfirmed: false,
      owner: priorFence?.owner || owner };
    this.custodyFences.set(id, token);
    this.clearRetry(id);
    const saved = this.turns.get(id) || await this.restoreRetained(id);
    if (this.custodyFences.get(id) !== token) return null;
    if (!saved) {
      // A definitely absent full piece is normal after a light-send. An exact
      // server terminal proof may release the existing retry boundary; a failed
      // read, corrupt original, missing owner or incomplete proof never does.
      const proof = evidence.preparedCustody as any;
      const disposition = owner ? classifyPreparedCustody(evidence,
        { requestId: id, ...owner, conversationKey: proof?.conversationKey }) : null;
      if (saved === undefined && disposition === 'terminal-delete') {
        // Keep this exact GET's owner/CAS token until the synchronous terminal
        // ACK closes it. A second cold read would discard already-confirmed
        // absence and could strand the same outbox again on a transient error.
        token.terminalUnconfirmed = false;
        token.terminalAbsentConfirmed = true;
        return 'terminal-delete';
      }
      // Definite absence is not a terminal proof. Keep this owner fenced even
      // when a separately delivered completion later passes the common ACK.
      // Only a positively complete foreign identity can be ignored. A null or
      // partial projection is missing evidence, not a different owner's proof.
      const completeIdentity = typeof proof?.requestId === 'string' && !!proof.requestId
        && typeof proof.aiId === 'string' && !!proof.aiId
        && typeof proof.conversationKey === 'string' && !!proof.conversationKey
        && (proof.roomId === null || typeof proof.roomId === 'string' && !!proof.roomId)
        && Number.isSafeInteger(proof.attempt) && proof.attempt >= 1;
      const foreignIdentity = completeIdentity && owner && (proof.requestId !== id || proof.aiId !== owner.aiId
        || proof.roomId !== (owner.roomId ?? null) || proof.attempt !== owner.attempt);
      if (!foreignIdentity) token.terminalUnconfirmed = true;
      return 'insufficient-inspect';
    }
    let payload: any;
    try { payload = JSON.parse(saved.body)?.payload; } catch { /* Durable identity can settle custody, never authorize retry. */ }
    const retryOfAttempt = payload?.retryOfAttempt;
    const attempt = retryOfAttempt === undefined ? 1
      : Number.isSafeInteger(retryOfAttempt) && retryOfAttempt >= 1 ? retryOfAttempt + 1 : 0;
    const identity = payload ? { requestId: payload.clientRequestId, aiId: payload.aiId,
      roomId: payload.roomId ?? null, conversationKey: payload.conversationKey, attempt }
      : saved.custody?.version === 1 ? saved.custody.identity : null;
    if (!identity) return 'insufficient-inspect';
    const disposition = saved.terminalCustodyUnconfirmed && evidence.preparedCustody === undefined
      && (evidence.requestState === 'completed' || evidence.requestState === 'cancelled')
      ? 'insufficient-inspect' : classifyPreparedCustody(evidence, identity);
    if (!disposition) {
      if (priorFence) this.custodyFences.set(id, priorFence); else this.custodyFences.delete(id);
      return null;
    }
    if (disposition !== 'terminal-delete' && evidence.preparedCustody !== undefined
      && (evidence.requestState === 'completed' || evidence.requestState === 'cancelled')) {
      token.terminalUnconfirmed = true;
      saved.terminalCustodyUnconfirmed = true;
    }
    if (disposition === 'terminal-delete') { token.terminalUnconfirmed = false; delete saved.terminalCustodyUnconfirmed; }
    if (disposition !== 'terminal-delete') {
      const persisted = await this.acceptDelivery(id, evidence.requestState === 'deferred' ? 'deferred' : 'accepted', evidence.attemptNo);
      if (this.custodyFences.get(id) !== token || this.turns.get(id) !== saved) return null;
      if (!persisted) return 'insufficient-inspect';
    }
    return this.custodyFences.get(id) === token ? disposition : null;
  }

  cancel(id: string): void {
    this.custodyFences.delete(id);
    this.invalidateFreshMessage(id);
    this.uploads.delete(id);
    this.channels.delete(id);
    // 不看本页有没有在途投递：worker 的任务可能比本页这次投递（或上一个页面实例）活得更久。
    try { cancelUploadWorker?.(id); } catch { /* 尽力：worker 不在就没有要取消的 */ }
    this.restorations.delete(id);
    this.turns.delete(id);
    this.flights.delete(id);
    this.flightDeadline.delete(id);
    this.clearRetry(id);
    this.removeSaved(id);
  }

  flush(): void {
    for (const id of this.turns.keys()) void this.deliver(id);
  }

  hasPending(id: string): boolean {
    if (this.custodyFences.has(id)) return false;
    const saved = this.turns.get(id);
    return this.turns.has(id) && saved?.deliveryState !== 'accepted' && saved?.deliveryState !== 'deferred';
  }
  hasRetained(id: string): boolean { return this.turns.has(id); }
  terminalCustodyPending(id: string): boolean {
    return this.custodyFences.get(id)?.terminalUnconfirmed === true || this.turns.get(id)?.terminalCustodyUnconfirmed === true;
  }
  /** Completion landing reads custody first, including on a reopened page. */
  restoreCompletionCustody(id: string, owner?: CustodyOwner, attemptNo?: unknown): Promise<boolean> | undefined {
    if (this.turns.has(id)) return;
    // Fence synchronously, using the existing custody token. Cancellation,
    // an exact terminal receipt or authorized recovery can revoke it while IDB
    // is pending; a late read must never create a replacement fence.
    const priorFence = this.custodyFences.get(id);
    const sameOwner = !owner || !priorFence?.owner || owner.aiId === priorFence.owner.aiId
      && (owner.roomId ?? null) === (priorFence.owner.roomId ?? null) && owner.attempt === priorFence.owner.attempt;
    if (sameOwner && priorFence?.terminalAbsentConfirmed) return;
    const fence = sameOwner && priorFence ? priorFence : { owner };
    if (!fence.owner && owner) fence.owner = owner;
    const wasTerminalUnconfirmed = fence.terminalUnconfirmed === true;
    const receiptAttempt = attemptNo === undefined ? 1 : attemptNo;
    const needsAttemptInspection = !!owner && owner.attempt !== receiptAttempt;
    fence.terminalUnconfirmed = true;
    this.custodyFences.set(id, fence);
    return this.restoreRetained(id).then(saved => {
      if (this.custodyFences.get(id) !== fence) return false;
      if (saved !== null && !wasTerminalUnconfirmed && !saved?.terminalCustodyUnconfirmed && !needsAttemptInspection) {
        if (priorFence) fence.terminalUnconfirmed = false;
        else this.custodyFences.delete(id);
      }
      return true;
    });
  }

  /** A legacy completion cannot guess a later attempt. Keep its accepted
   * original in the same WAL and converge through the existing GET-only seam. */
  async inspectCompletionCustody(id: string): Promise<PreparedChatResult> {
    const saved = this.turns.get(id);
    if (!saved) {
      const fence = this.custodyFences.get(id);
      return fence?.terminalUnconfirmed && fence.owner ? this.inspectColdHandoff(id, undefined, fence.owner) : null;
    }
    if (!saved.deliveryState) return null;
    let attempt: number;
    try { const source = JSON.parse(saved.body)?.payload?.retryOfAttempt; attempt = source === undefined ? 1 : source + 1; }
    catch { return null; }
    if (!this.isCurrentDeliveryAttempt(id, attempt)) return null;
    saved.terminalCustodyUnconfirmed = true;
    const token = this.custodyFences.get(id) || {};
    token.terminalUnconfirmed = true;
    this.custodyFences.set(id, token);
    if (!await this.acceptDelivery(id, saved.deliveryState, attempt)
      || this.custodyFences.get(id) !== token || this.turns.get(id) !== saved) return null;
    return this.inspectColdHandoff(id, saved);
  }

  /** A reopened page receives the deferred state before retry has loaded IDB.
   * Restore only its exact retained bytes; terminal settlement fences late reads.
   * This loads/records an ACK, never grants recovery or starts transport.
   */
  private restoreRetained(id: string): Promise<SavedTurn | undefined | null> {
    const existing = this.restorations.get(id);
    if (existing) return existing.promise;
    const token = {};
    const promise = (async () => {
      try {
        const pendingWrite = this.writes.get(id);
        // Start the cold lookup immediately, preserving the fresh-message seam.
        // If a write was already pending, re-read after it before using a snapshot.
        let saved = await this.deps.read(id);
        if (pendingWrite) {
          await pendingWrite;
          if (this.restorations.get(id)?.token !== token) return null;
          saved = await this.deps.read(id);
        }
        if (this.restorations.get(id)?.token !== token || this.turns.has(id)) return null;
        if (saved === undefined) return undefined;
        // Corrupt originals remain retained/unknown; consumers validate them.
        // Absence alone may allow the caller to assemble a new original.
        this.turns.set(id, saved);
        // This WAL describes full-piece transport only. A light-send may have
        // entered the model before it was written, so a cold false is not zero dispatch.
        if (saved?.custody?.version === 1 && !saved.deliveryState) this.coldHandoffs.add(saved);
        return saved;
      } catch { return null; }
    })().finally(() => {
      if (this.restorations.get(id)?.token === token) this.restorations.delete(id);
    });
    this.restorations.set(id, { token, promise });
    return promise;
  }

  private removeSaved(id: string): void {
    const previous = this.writes.get(id);
    const removal = previous
      ? previous.catch(() => {}).then(() => this.deps.remove(id))
      : this.deps.remove(id);
    this.writes.set(id, removal);
    void removal.catch(() => {}).finally(() => {
      if (this.writes.get(id) === removal) this.writes.delete(id);
    });
  }

  private deliver(id: string): Promise<PreparedChatResult> {
    if (this.custodyFences.has(id)) {
      const held = this.turns.get(id);
      if (held && this.terminalCustodyPending(id)) return this.inspectColdHandoff(id, held);
      return Promise.resolve(true);
    }
    const active = this.flights.get(id);
    if (active) {
      // 悬着的早先投递还没结算：只有过了悬挂截止才允许另起一次（绝不当作成功）。
      if (Date.now() < (this.flightDeadline.get(id) || 0)) return active;
      this.flights.delete(id);
      this.flightDeadline.delete(id);
    }
    const saved = this.turns.get(id);
    if (saved?.terminalCustodyUnconfirmed) return this.inspectColdHandoff(id, saved);
    let payload: any;
    try {
      // 持久值也可能损坏或串键；保留原件待核实，不能当作不存在而重新消费动态尾。
      if (!saved || typeof saved.body !== 'string') return Promise.resolve(null);
      payload = JSON.parse(saved.body)?.payload;
      if (!payload || payload.clientRequestId !== id || !Array.isArray(payload.messages) || !payload.messages.length
        || !payload.connection?.baseUrl || !payload.connection?.apiKey || payload.roomId != null
        || !(typeof payload.systemPrompt === 'string' || (Array.isArray(payload.systemPrompt)
          && payload.systemPrompt.every((part: any) => part?.type === 'text' && typeof part.text === 'string')))) return Promise.resolve(null);
      if (saved.deliveryState === 'accepted' || saved.deliveryState === 'deferred') return Promise.resolve(true);
      if (this.deps.canDeliver?.(id, payload) === false) return Promise.resolve(null);
    } catch { return Promise.resolve(null); }
    const run = async (): Promise<PreparedChatResult> => {
      try { await this.writes.get(id); } catch { return false; }
      try {
        if (this.turns.get(id) !== saved || this.deps.canDeliver?.(id, payload) === false) return null;
        // A cold root receipt may settle while this original is waiting for IDB.
        if (saved.deliveryState) return true;
      } catch { return null; }
      if (this.coldHandoffs.has(saved)) {
        const absence = { definite: false };
        const inspected = await this.inspectColdHandoff(id, saved, undefined, absence);
        if (inspected !== null || !absence.definite || !this.coldAbsenceConfirmed(id, saved, payload)) return inspected;
        // The server has twice stated that it never received this request: hand the same bytes
        // over once more under the same ID. The original stays cold, so the next entry inspects again.
      }
      const originalBytes = new TextEncoder().encode(saved.body).byteLength;
      if (originalBytes > UPLOAD_INLINE_BODY_MAX) {
        // 附件先走分片通道；只改线上编码，持久原件与服务器还原后的字节都不变。
        // 没有可提取的图片时照旧整包发送；通道这次走不通时回落整包（同一消息号）。
        // 算附件摘要是有界的纯计算（HTTP 入口用 js-sha256 可能要几秒）：期间与算完都不算悬挂。
        this.touchFlight(id);
        const staged = await this.stageFor(saved);
        if (this.flights.has(id)) {
          this.flightDeadline.set(id, Date.now() + (staged ? Math.max(this.retryTuning.stuckMs, UPLOAD_BLOB_STALL_MS + 10_000)
            : this.retryTuning.stuckMs));
        }
        if (staged) {
          const viaChannel = await this.deliverStaged(id, saved, payload, staged);
          if (viaChannel !== 'whole') return viaChannel;
        }
      }
      const result = await this.submit(id, saved, payload, saved.body);
      return typeof result === 'string' ? null : result;
    };
    const flight = run().finally(() => {
      if (this.flights.get(id) === flight) { this.flights.delete(id); this.flightDeadline.delete(id); }
    });
    this.flights.set(id, flight);
    this.flightDeadline.set(id, Date.now() + this.retryTuning.stuckMs);
    flight.then((result) => this.scheduleRetry(id, result), () => this.scheduleRetry(id, null));
    return flight;
  }

  /** 某条原件附件上传的真实状态（服务器已确认字节、暂停或改整包）；没有在传返回 undefined。 */
  uploadProgressOf(id: string): UploadStatus | undefined {
    const progress = this.uploads.get(id);
    return progress ? { ...progress } : undefined;
  }

  /** 分片通道的每个请求都有自己的停滞上限；在途期间把悬挂截止顺延到“上限 + 余量”之后。 */
  private touchFlight(id: string): void {
    if (!this.flights.has(id)) return;
    const window = Math.max(this.retryTuning.stuckMs, UPLOAD_BLOB_STALL_MS + 10_000);
    this.flightDeadline.set(id, Math.max(this.flightDeadline.get(id) || 0, Date.now() + window));
  }

  private channelStateFor(id: string): ChannelState {
    let state = this.channels.get(id);
    if (!state) {
      state = { lastProgressAt: Date.now(), rejections: 0, unavailableUntil: 0 };
      this.channels.set(id, state);
    }
    return state;
  }

  private reportUpload(id: string, staged: StagedUpload, state: UploadStatus['state'], sentBytes?: number,
    reason?: UploadStatus['reason']): void {
    const prior = this.uploads.get(id);
    const sent = Math.min(staged.totalBytes, Math.max(0, sentBytes ?? prior?.sentBytes ?? 0));
    const advanced = state === 'uploading' && prior !== undefined && sent > prior.sentBytes;
    if (state === 'uploading' && sent > (prior?.sentBytes ?? -1)) {
      // 只有服务器确认的字节增长才算进展；无进展计时与拒收计数据此重置。
      const channel = this.channelStateFor(id);
      channel.lastProgressAt = Date.now();
      if (prior && sent > prior.sentBytes) channel.rejections = 0;
      this.touchFlight(id);
    }
    const progress: UploadStatus = { sentBytes: sent, totalBytes: staged.totalBytes, state, ...(reason ? { reason } : {}) };
    this.uploads.set(id, progress);
    try { this.deps.uploadProgress?.({ id, ...progress, advanced }); } catch { /* 界面回调不影响运输 */ }
  }

  /** 'whole'=这一次改发原整包（同一消息号）；其它为本次投递结果。 */
  private async deliverStaged(id: string, saved: SavedTurn, payload: any, staged: StagedUpload): Promise<PreparedChatResult | 'whole'> {
    const channel = this.channelStateFor(id);
    const fallBack = (reason: NonNullable<UploadStatus['reason']>): 'whole' => {
      this.reportUpload(id, staged, 'fallback', undefined, reason);
      return 'whole';
    };
    if (Date.now() < channel.unavailableUntil) return fallBack('unavailable');
    if (Date.now() - channel.lastProgressAt >= UPLOAD_NO_PROGRESS_FALLBACK_MS) {
      // 这一次整包；重新起算，下一次仍先试通道续传（已确认的分片服务器还留着）。
      channel.lastProgressAt = Date.now();
      return fallBack('no-progress');
    }
    // 服务器明确未接单（附件过期/被淘汰）时补传一次，再用同一消息号、同一份线上信封交件。
    for (let pass = 0; pass < 2; pass++) {
      const outcome = await this.transferStaged(id, saved, payload, staged);
      if (outcome === 'blob-missing') continue;
      if (outcome === 'blob-invalid') {
        channel.unavailableUntil = Date.now() + UPLOAD_UNAVAILABLE_COOLDOWN_MS;
        return fallBack('unavailable');
      }
      if (outcome !== null && typeof outcome === 'object') {
        const { kind } = outcome.failure;
        if (kind === 'cancelled') return this.confirmed.has(saved) ? true : null;
        if (kind === 'unavailable') {
          channel.unavailableUntil = Date.now() + UPLOAD_UNAVAILABLE_COOLDOWN_MS;
          return fallBack('unavailable');
        }
        if (kind === 'rejected' && ++channel.rejections >= UPLOAD_REJECT_FALLBACK_COUNT) {
          channel.rejections = 0;
          return fallBack('rejected');
        }
        this.reportUpload(id, staged, 'paused');
        return this.confirmed.has(saved) ? true : null;
      }
      if (outcome === null) this.reportUpload(id, staged, 'paused');
      return outcome;
    }
    this.reportUpload(id, staged, 'paused');
    return this.confirmed.has(saved) ? true : null;
  }

  /** 先交给支持分片的后台 worker 整件“传附件+交件”（页面冻结也能完成）；worker 交件前回问本页是否仍要发；没有、退回或失败时页面自己续传再交件。 */
  private async transferStaged(id: string, saved: SavedTurn, payload: any, staged: StagedUpload): Promise<SubmitResult | UploadFailure> {
    const stillWanted = () => {
      try { return this.turns.get(id) === saved && !saved.deliveryState && !this.custodyFences.has(id) && this.deps.canDeliver?.(id, payload) !== false; }
      catch { return false; }
    };
    const cancelled = (): SubmitResult | UploadFailure => this.confirmed.has(saved) ? true : { failure: { ok: false, kind: 'cancelled' } };
    if (!stillWanted()) return cancelled();
    let offered: ReturnType<UploadWorkerOffer> = null;
    if (offerUploadWorker && !await this.armHandoff(id, saved)) return this.coldHandoffs.has(saved)
      ? this.inspectColdHandoff(id, saved) : cancelled();
    try {
      offered = offerUploadWorker?.({
        requestId: id, body: staged.wireBody, stallMs: UPLOAD_BLOB_STALL_MS,
        parts: staged.blobs.map((part) => ({
          sha256: part.sha256, mime: part.mime, totalBytes: part.bytes.byteLength, chunkBytes: part.chunkBytes, chunks: part.chunks,
        })),
      }, (sentBytes) => this.reportUpload(id, staged, 'uploading', sentBytes), () => this.touchFlight(id), stillWanted) ?? null;
    } catch {
      if (saved.custody?.version === 1) return this.inspectColdHandoff(id, saved);
      // Legacy unversioned originals retain their established fallback contract.
    }
    if (offered) {
      this.touchFlight(id);
      try {
        const reply = await offered;
        if ('response' in reply) {
          try { return await this.settle(id, saved, payload, staged.wireBody, reply.response); }
          catch { return this.confirmed.has(saved) ? true : null; }
        }
        // declined：worker 一个请求都没发就退回，页面自己传。
        if ('uploadFailed' in reply && reply.uploadFailed.kind !== 'network') return { failure: { ok: false, ...reply.uploadFailed } };
      } catch {
        if (saved.custody?.version === 1) return this.inspectColdHandoff(id, saved);
        // Legacy unversioned originals retain their established fallback contract.
      }
      if (this.confirmed.has(saved)) return true;
      if (!stillWanted()) return cancelled();
    }
    let before = 0;
    for (const part of staged.blobs) {
      if (!stillWanted()) return cancelled();
      const outcome = await uploadBlob(this.deps.fetch, part, {
        onProgress: (confirmed) => this.reportUpload(id, staged, 'uploading', before + confirmed),
        stillWanted,
        beforeRequest: () => this.touchFlight(id),
      });
      if (!outcome.ok) return outcome.kind === 'cancelled' ? cancelled() : { failure: outcome };
      before += part.bytes.byteLength;
      this.reportUpload(id, staged, 'uploading', before);
    }
    this.touchFlight(id);
    return this.submit(id, saved, payload, staged.wireBody);
  }

  private stageFor(saved: SavedTurn): Promise<StagedUpload | null> {
    let staged = this.staged.get(saved);
    if (!staged) {
      staged = stageUploadBody(saved.body).catch(() => null);
      this.staged.set(saved, staged);
    }
    return staged;
  }

  /** 是否有在途发送或正在活跃上传的大附件（所有活跃上传均在 flights 生命周期内；不含已退出/paused/fallback，防止长期饿死后台云备份）。 */
  hasActiveFlight(): boolean {
    return this.flights.size > 0;
  }

  /** 仅限用户显式点击「重试」调用：重装本页冷缺席补交配额与退避，并清空陈旧缺席计数，
   * 绝不绕过服务端两次全新明确 404 not-found 核验与消息出口锁。 */
  rearmColdAbsenceForUserRetry(id: string): void {
    const saved = this.turns.get(id);
    if (saved && !saved.deliveryState && !saved.terminalCustodyUnconfirmed) {
      this.coldAbsentRedeliveries.delete(saved);
      this.coldAbsences.delete(saved);
    }
    this.clearRetry(id);
  }

  private async submit(id: string, saved: SavedTurn, payload: any, wireBody: string): Promise<SubmitResult> {
    // 附件上传可能很久；交件前按原有同一道闸重新确认原件仍是当前、仍允许交接。
    try {
      if (this.turns.get(id) !== saved || this.deps.canDeliver?.(id, payload) === false) return null;
      if (saved.deliveryState) return true;
    } catch { return null; }
    if (!await this.armHandoff(id, saved)) return this.coldHandoffs.has(saved)
      ? this.inspectColdHandoff(id, saved) : this.confirmed.has(saved) ? true : null;
    if (this.turns.get(id) !== saved || saved.deliveryState || this.custodyFences.has(id)
      || this.deps.canDeliver?.(id, payload) === false) return this.confirmed.has(saved) ? true : null;
    const bytes = new TextEncoder().encode(wireBody).byteLength;
    // keepalive限额是所有在途请求共享的字节预算；大图/长记忆原样走普通HTTP。
    const keepalive = bytes + this.keepaliveBytes <= 60 * 1024;
    if (keepalive) this.keepaliveBytes += bytes;
    try {
      const sendPage = () => this.deps.fetch('/api/chat/deferred-send', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-pgy-request-id': id }, body: wireBody,
        keepalive, signal: AbortSignal.timeout(20000),
      });
      let offered: Promise<Response> | null = null;
      try { offered = offerWorker?.(wireBody) ?? null; } catch {
        if (saved.custody?.version === 1) return this.inspectColdHandoff(id, saved);
      }
      let response: Response;
      if (offered) {
        try { response = await offered; }
        catch {
          // A worker timeout is unknown delivery. The server deduplicates the
          // exact same request/body; never rebuild it or assign another ID.
          // Cancellation, ACK or a newer attempt may have arrived meanwhile.
          if (this.confirmed.has(saved)) return true;
          if (this.turns.get(id) !== saved || this.deps.canDeliver?.(id, payload) === false) return null;
          if (saved.custody?.version === 1) return this.inspectColdHandoff(id, saved);
          response = await sendPage();
        }
      } else response = await sendPage();
      return await this.settle(id, saved, payload, wireBody, response);
    } catch { return this.confirmed.has(saved) ? true : null; }
    finally { if (keepalive) this.keepaliveBytes -= bytes; }
  }

  /** Write-ahead state in the existing original, not a new delivery ledger.
   * If ACK persistence later fails, a reopened page must inspect, never POST;
   * the one exception is coldAbsenceConfirmed (the server explicitly has no such request).
   */
  private async armHandoff(id: string, saved: SavedTurn): Promise<boolean> {
    if (saved.custody?.version !== 1 || saved.custody.handoffStarted) return true;
    const previous = this.writes.get(id);
    let armed = false;
    const write = (async () => {
      await previous?.catch(() => {});
      if (this.turns.get(id) !== saved || saved.deliveryState || this.custodyFences.has(id)) return;
      const before = await this.deps.read(id);
      if (this.turns.get(id) !== saved || saved.deliveryState || this.custodyFences.has(id) || before?.body !== saved.body) return;
      if (before.deliveryState) { saved.deliveryState = before.deliveryState; this.confirmed.add(saved); return; }
      if (before.custody?.version === 1 && before.custody.handoffStarted) {
        saved.custody = before.custody; this.coldHandoffs.add(saved); return;
      }
      if (JSON.stringify(before.custody) !== JSON.stringify(saved.custody)) return;
      const next: SavedTurn = { ...saved, custody: { ...saved.custody!, handoffStarted: true } };
      await this.deps.write(id, next);
      const readback = await this.deps.read(id);
      if (this.turns.get(id) !== saved || saved.deliveryState || this.custodyFences.has(id)
        || readback?.body !== saved.body || JSON.stringify(readback.custody) !== JSON.stringify(next.custody)) return;
      saved.custody = next.custody;
      // The current run owns the first handoff. Any later/stuck deliver entry
      // must inspect this same original, even when its HTTP/worker result was lost.
      this.coldHandoffs.add(saved);
      armed = true;
    })();
    this.writes.set(id, write);
    try { await write; return armed; } catch { return false; }
    finally { if (this.writes.get(id) === write) this.writes.delete(id); }
  }

  private async inspectColdHandoff(id: string, saved: SavedTurn | undefined, owner?: CustodyOwner,
    absence?: { definite: boolean }): Promise<PreparedChatResult> {
    const priorFence = this.custodyFences.get(id);
    const token = { terminalUnconfirmed: priorFence?.terminalUnconfirmed, owner: priorFence?.owner || owner };
    this.custodyFences.set(id, token);
    this.clearRetry(id);
    try {
      const response = await this.deps.fetch(`/api/chat/request/${encodeURIComponent(id)}`, {
        method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (!response.ok) {
        const definite = await this.noteColdAbsence(id, saved, token, response);
        if (absence) absence.definite = definite;
        return null;
      }
      if (saved) this.coldAbsences.delete(saved);
      const data = await response.json(), row = data?.request;
      if (this.custodyFences.get(id) !== token || this.turns.get(id) !== saved || row?.id !== id) return null;
      const ack = { type: 'send_accepted', clientRequestId: id, attemptNo: row.attempts,
        requestState: row.state, preparedCustody: data.preparedCustody, custodyInspection: true };
      const custody = await this.settleReceipt(id, ack, token.owner);
      if (!custody || this.turns.get(id) !== saved) return null;
      if (!saved && !this.custodyFences.get(id)?.terminalAbsentConfirmed) return null;
      if (custody !== 'terminal-delete' && (!saved || this.persistedDelivery.get(saved) !== saved.deliveryState)) return null;
      this.deps.accepted(ack, custody);
      if (custody === 'terminal-delete' && this.turns.get(id) === saved) this.acknowledge(id);
      return true;
    } catch { return null; }
    finally {
      // Failed/foreign GET results are not accepted receipts. Permit another
      // read, never another POST; a successful settleReceipt owns its own fence.
      // An explicit not-found is only noted above; run() alone may act on two of them.
      if (this.custodyFences.get(id) === token && !token.terminalUnconfirmed) this.custodyFences.delete(id);
    }
  }

  /** Records one explicit "the ledger has no such request" answer for a cold, never-accepted
   * original. Any other HTTP answer breaks the streak; a thrown read is no answer either way. */
  private async noteColdAbsence(id: string, saved: SavedTurn | undefined,
    token: { terminalUnconfirmed?: boolean }, response: Response): Promise<boolean> {
    if (!saved) return false;
    let definite = false;
    if (response.status === 404) {
      const body: any = await response.json().catch(() => null);
      definite = !!body && typeof body === 'object' && !Array.isArray(body)
        && body.ok === false && body.reason === 'not-found' && body.request === undefined;
    }
    if (!definite || token.terminalUnconfirmed || saved.deliveryState || saved.terminalCustodyUnconfirmed
      || this.custodyFences.get(id) !== token || this.turns.get(id) !== saved) {
      this.coldAbsences.delete(saved);
      return false;
    }
    const now = Date.now(), prior = this.coldAbsences.get(saved);
    this.coldAbsences.set(saved, { firstAt: prior ? prior.firstAt : now, lastAt: now });
    return true;
  }

  /** May this cold original be handed over once more? Only asked right after an inspection
   * that itself returned the explicit absence. Consumes the two answers and one of the page
   * instance's three hand-overs, so every further one needs two new answers. */
  private coldAbsenceConfirmed(id: string, saved: SavedTurn, payload: any): boolean {
    const seen = this.coldAbsences.get(saved), now = Date.now();
    if (!seen || seen.lastAt - seen.firstAt < COLD_ABSENT_CONFIRM_GAP_MS) return false;
    const identity = saved.custody?.version === 1 ? saved.custody.identity : null;
    if (!identity || identity.requestId !== id || identity.attempt !== 1 || payload?.retryOfAttempt !== undefined) return false;
    if (this.turns.get(id) !== saved || saved.deliveryState || saved.terminalCustodyUnconfirmed
      || this.custodyFences.has(id)) return false;
    if (!Number.isFinite(saved.at) || now < saved.at || now - saved.at > COLD_ABSENT_MAX_AGE_MS) return false;
    try { if (this.deps.canDeliver?.(id, payload) === false) return false; } catch { return false; }
    const spent = this.coldAbsentRedeliveries.get(saved) || 0;
    if (spent >= COLD_ABSENT_REDELIVER_LIMIT) return false;
    this.coldAbsentRedeliveries.set(saved, spent + 1);
    this.coldAbsences.delete(saved);
    return true;
  }

  /** 交件回执的唯一结算处：页面交件与后台 worker 交件共用，同一套 ACK/代际/持久化规则。 */
  private async settle(id: string, saved: SavedTurn, payload: any, wireBody: string, response: Response): Promise<SubmitResult> {
    if (wireBody !== saved.body && (response.status === 409 || response.status === 422)) {
      // 引用件被明确拒收且未派发：409=附件不在服务器（补传）；422=附件不合格（这次改整包）。
      const refusal = await response.clone().json().catch(() => null);
      if (refusal?.reason === 'upload-blob-missing') return this.confirmed.has(saved) ? true : 'blob-missing';
      if (refusal?.reason === 'upload-blob-invalid') return this.confirmed.has(saved) ? true : 'blob-invalid';
    }
    const ack = response.ok ? await response.json() : null;
    if (ack?.type !== 'send_accepted' || ack.clientRequestId !== id) return this.confirmed.has(saved) ? true : null;
    if (this.turns.get(id) !== saved) return true; // 较早运输的迟到ACK不能删除同ID后来一次允许的重试。
    const receiptAttempt = ack.attemptNo === undefined
      ? (Number.isSafeInteger(payload.retryOfAttempt) ? payload.retryOfAttempt + 1 : 1) : ack.attemptNo;
    if (!this.isCurrentDeliveryAttempt(id, receiptAttempt)) return null;
    if (this.deps.retainUntilTerminal) {
      // The HTTP response is bound to these exact submitted bytes. WS receipts
      // have no such object binding and must carry their own attempt number.
      const custody = await this.settleReceipt(id, { ...ack, attemptNo: receiptAttempt });
      if (!custody) return this.confirmed.has(saved) ? true : null;
      if (custody === 'terminal-delete') {
        this.deps.accepted(ack, custody);
        if (this.turns.get(id) === saved) this.acknowledge(id);
        return true;
      }
      if (this.turns.get(id) !== saved) return true;
      if (this.persistedDelivery.get(saved) !== saved.deliveryState) return null;
      this.deps.accepted(ack, custody);
      return true;
    }
    this.deps.accepted(ack);
    if (this.turns.get(id) === saved) this.acknowledge(id);
    return true;
  }

  private clearRetry(id: string): void {
    const timer = this.retryTimers.get(id);
    if (timer) clearTimeout(timer);
    this.retryTimers.delete(id);
    this.retryAttempts.delete(id);
  }

  private scheduleRetry(id: string, result: PreparedChatResult): void {
    if (this.custodyFences.has(id)) { this.clearRetry(id); return; }
    if (result !== null) { this.clearRetry(id); return; } // true=已送达；false=明确无效件，不值得重试
    if (!this.turns.has(id)) { this.clearRetry(id); return; }
    if (this.turns.get(id)?.deliveryState) { this.clearRetry(id); return; }
    if (this.retryTimers.has(id)) return;
    const attempt = (this.retryAttempts.get(id) || 0) + 1;
    this.retryAttempts.set(id, attempt);
    const delay = Math.min(this.retryTuning.maxMs, this.retryTuning.baseMs * Math.pow(2, Math.min(attempt - 1, 6)));
    const timer = setTimeout(() => {
      this.retryTimers.delete(id);
      if (this.turns.has(id)) void this.deliver(id);
    }, delay);
    (timer as any)?.unref?.();
    this.retryTimers.set(id, timer);
  }
}
