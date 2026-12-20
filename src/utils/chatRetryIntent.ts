type RetryIntent = { at: number; retryOfAttempt?: number };
type ExactState = { id?: string; state?: string; attempts?: number } | null;
export type RetryResolution = number | 'accepted' | 'running' | 'completed' | 'cancelled' | null | undefined;

/** Business retry permission is separate from transport/outbox redelivery. */
export class ChatRetryIntents {
  private intents: Record<string, RetryIntent> | null = null;
  private probes = new Map<string, Promise<RetryResolution>>();
  private storage: { load(): unknown; save(value: Record<string, RetryIntent>): void };
  private now: () => number;
  constructor(storage: { load(): unknown; save(value: Record<string, RetryIntent>): void }, now: () => number = Date.now) {
    this.storage = storage;
    this.now = now;
  }

  private read(): Record<string, RetryIntent> {
    if (this.intents) return this.intents;
    let saved: any;
    try { saved = this.storage.load(); } catch { saved = null; }
    this.intents = {};
    for (const [id, raw] of Object.entries(saved || {}).slice(-160)) {
      const value = raw as RetryIntent;
      if (value && Number.isFinite(value.at) && this.now() - value.at < 72 * 60 * 60_000
        && value.at <= this.now()) {
        this.intents[id] = { at: value.at,
          ...(Number.isSafeInteger(value.retryOfAttempt) && value.retryOfAttempt! > 0
            ? { retryOfAttempt: value.retryOfAttempt } : {}) };
      }
    }
    return this.intents;
  }
  private persist(): void { try { this.storage.save(this.read()); } catch { /* no durable permission is safer than inventing one */ } }
  has(id: string): boolean { return Object.hasOwn(this.read(), id); }
  authorize(id: string): void {
    if (!id || this.has(id)) return;
    this.read()[id] = { at: this.now() };
    const keys = Object.keys(this.read());
    if (keys.length > 160) delete this.read()[keys[0]];
    this.persist();
  }
  authorizeManualHoldResend(id: string, attempt: number): boolean {
    if (!id || !Number.isSafeInteger(attempt) || attempt < 1) return false;
    this.read()[id] = { at: this.now(), retryOfAttempt: attempt };
    const keys = Object.keys(this.read());
    if (keys.length > 160) delete this.read()[keys[0]];
    this.persist();
    return true;
  }
  authorizeOriginalRecovery(id: string, attempt: number,
    consumedPredecessor?: { requestId?: string; sourceAttempt?: number; consumedAttempt?: number }): boolean {
    if (!id || !Number.isSafeInteger(attempt) || attempt < 1) return false;
    const existing = this.read()[id];
    if (existing?.retryOfAttempt && existing.retryOfAttempt !== attempt) {
      // Only the original-recovery caller can supply this after fresh exact
      // readiness/approval and durable original preparation. A consumed previous
      // approval followed by another proven pre-dispatch deferral is a new
      // authorized attempt; an ordinary failed/unknown retry stays frozen.
      if (consumedPredecessor?.requestId !== id
        || consumedPredecessor.sourceAttempt !== attempt - 1
        || consumedPredecessor.consumedAttempt !== attempt
        || existing.retryOfAttempt > consumedPredecessor.sourceAttempt) return false;
    }
    this.read()[id] = { at: this.now(), retryOfAttempt: attempt };
    this.persist();
    return true;
  }
  resolve(id: string, fetchExact: () => Promise<ExactState>): Promise<RetryResolution> {
    const intent = this.read()[id];
    if (!intent) return Promise.resolve(undefined);
    if (intent.retryOfAttempt) return Promise.resolve(intent.retryOfAttempt);
    const current = this.probes.get(id);
    if (current) return current;
    const task: Promise<RetryResolution> = (async () => {
      const row = await fetchExact().catch(() => null);
      if (row?.id !== id) return null;
      if (row.state === 'accepted' || row.state === 'running' || row.state === 'completed' || row.state === 'cancelled') return row.state;
      if ((row.state !== 'failed' && row.state !== 'interrupted')
        || !Number.isSafeInteger(row.attempts) || row.attempts! < 1) return null;
      // One shared promise freezes the original attempt before either caller can dispatch.
      // ACKs and repeated authorization never upgrade this value to a later failed attempt.
      intent.retryOfAttempt = row.attempts;
      this.persist();
      return row.attempts!;
    })().finally(() => { if (this.probes.get(id) === task) this.probes.delete(id); });
    this.probes.set(id, task);
    return task;
  }
}
