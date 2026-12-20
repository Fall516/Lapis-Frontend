// Metadata only. No transport, retry, session or message decisions live here.
export const CHAT_DIAGNOSTIC_STAGES = ['business-error', 'handler-error', 'recovery-failed'] as const;
export const CHAT_DIAGNOSTIC_REASONS = ['authentication', 'permission-denied', 'model-unavailable', 'invalid-argument',
  'rate-limit', 'overloaded', 'execution-limit', 'event-handler', 'empty-output', 'timeout', 'network', 'proxy',
  'interrupted', 'cancelled', 'checkpoint', 'completion-missing', 'status-read-failed', 'handler-exception',
  'original-read', 'original-current', 'original-identity', 'original-approval', 'original-payload', 'original-retry-intent', 'unknown'] as const;
export type ChatDiagnosticStage = typeof CHAT_DIAGNOSTIC_STAGES[number];
export type ChatDiagnosticReason = typeof CHAT_DIAGNOSTIC_REASONS[number];
export type ChatDiagnosticInput = {
  requestId?: unknown; cid?: unknown; channel?: unknown;
  stage: ChatDiagnosticStage; reason: ChatDiagnosticReason;
  via: 'ws' | 'request-state' | 'reply-inbox';
};
type Note = { request: string; cid: string; at: number; order: number };
type Payload = { k: 'error'; m: string; s: string; p: string; v: string };
const HASH = /^[a-f0-9]{16}$/;
const RETAIN_MS = 30 * 60_000;

/** Raw failure strings are classification inputs only; never returned or stored. */
export function classifyChatRequestFailure(value: unknown): ChatDiagnosticReason {
  if (typeof value !== 'string') return 'unknown';
  const text = value.slice(0, 8000).trim();
  if (/^claude-auth-required:/.test(text)) return 'authentication';
  if (/^claude-proxy-transient:/.test(text)) return 'proxy';
  const explicit = /^claude-cli-failure:([a-z-]+):/.exec(text);
  if (explicit) return CHAT_DIAGNOSTIC_REASONS.includes(explicit[1] as ChatDiagnosticReason)
    ? explicit[1] as ChatDiagnosticReason : 'unknown';
  if (/^PGY_ROTATION_CHECKPOINT_REQUIRED:/.test(text)) return 'checkpoint';
  if (/\btimeout\b|timed out|超时|150秒|150 秒/i.test(text)) return 'timeout';
  if (/Failed to fetch|NetworkError|ECONNRESET|ECONNREFUSED|network connection was lost/i.test(text)) return 'network';
  if (/^interrupted$|^service restarted before completion$/i.test(text)) return 'interrupted';
  if (/^cancelled$|^client-disconnected$/i.test(text)) return 'cancelled';
  return 'unknown';
}

/** Same SHA-256/16 convention as the read-only production evidence collector. */
export async function chatDiagnosticHash(value: unknown): Promise<string> {
  if (typeof value !== 'string' || !value || value.length > 160) return '-';
  const input = new TextEncoder().encode(value);
  // Supported HTTP entries lack SubtleCrypto. Use the same UTF-8 bytes with a
  // pinned browser hash implementation; never fall back to an unhashed ID.
  if (!globalThis.crypto?.subtle) {
    const { sha256 } = await import('js-sha256');
    return sha256(input).slice(0, 16);
  }
  // An available but rejecting WebCrypto retains the existing safe-drop path.
  const bytes = await globalThis.crypto.subtle.digest('SHA-256', input);
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

/**
 * Successes use no report budget/network: retain at most 32 observed commits
 * for 30 minutes, and attach the previous/current observation to a failure.
 * Hash bursts beyond 24 pending commits are dropped to reserve failure slots;
 * zero/missing commit metadata is unknown, never proof a reply did not commit.
 * Call committed only AFTER messages have been submitted to the store. This
 * records an in-memory commit, not durable storage or pixels painted on screen.
 */
export function createChatRequestDiagnostics(options: {
  send: (payload: Payload) => void | Promise<void>;
  hash?: (value: unknown) => Promise<string>;
  now?: () => number;
}) {
  const hash = options.hash || chatDiagnosticHash;
  const now = options.now || Date.now;
  const commits = new Map<number, Note>();
  let sequence = 0;
  let latestCommitTask: Promise<Note | undefined> = Promise.resolve(undefined);
  let inFlight = 0;
  const cleanHash = (value: string) => HASH.test(value) ? value : '-';
  const identities = async (requestId: unknown, cid: unknown) => {
    const [request, completion] = await Promise.all([hash(requestId), hash(cid)]);
    return { request: cleanHash(request), cid: cleanHash(completion) };
  };
  const prune = (at: number) => {
    for (const [key, note] of commits) if (at - note.at > RETAIN_MS) commits.delete(key);
  };
  return {
    committed(requestId: unknown, cid?: unknown): void {
      // Leave eight hash slots for failures even during a recovery batch.
      if (inFlight >= 24) return;
      const at = now();
      const order = ++sequence;
      inFlight++;
      const prior = latestCommitTask;
      latestCommitTask = (async () => {
        const id = await identities(requestId, cid);
        const previous = await prior;
        if (id.request === '-' && id.cid === '-') return previous;
        prune(at);
        const note = { ...id, at, order };
        commits.set(order, note);
        while (commits.size > 32) commits.delete(commits.keys().next().value!);
        return note;
      })().catch(() => undefined).finally(() => { inFlight--; });
    },
    failure(input: ChatDiagnosticInput, version: unknown): void {
      try {
        if (!CHAT_DIAGNOSTIC_STAGES.includes(input.stage) || !CHAT_DIAGNOSTIC_REASONS.includes(input.reason)
          || !['ws', 'request-state', 'reply-inbox'].includes(input.via) || inFlight >= 32) return;
        // Snapshot before awaiting hashes. No event object/error/body is retained.
        const { requestId, cid, stage, reason, via } = input;
        const channel = ['claude', 'gpt', 'api'].includes(String(input.channel)) ? String(input.channel) : 'unknown';
        const v = typeof version === 'string' && /^index-[A-Za-z0-9_-]+\.js$/.test(version) && version.length <= 80 ? version : 'dev';
        const at = now(), order = ++sequence, prior = latestCommitTask;
        inFlight++;
        void (async () => {
          const id = await identities(requestId, cid);
          if (id.request === '-' && id.cid === '-') return;
          const priorCommit = await prior;
          prune(at);
          // Wall-clock milliseconds can tie. A later same-request commit must
          // never be described as present when this earlier failure occurred.
          const current = [...commits.values()].reverse().find(note => note.order < order
            && (id.request !== '-' ? note.request === id.request : note.cid === id.cid));
          const previous = priorCommit && priorCommit.at <= at && at - priorCommit.at <= RETAIN_MS ? priorCommit : undefined;
          // Identity belongs in m: the server merges by k/m/p/v, NOT by s.
          const m = `chat-request stage=${stage} reason=${reason} via=${via} channel=${channel} request=${id.request} cid=${id.cid}`;
          const s = `at=${at} currentCommitAt=${current?.at || 0} lastRequest=${previous?.request || '-'} lastCid=${previous?.cid || '-'} lastCommitAt=${previous?.at || 0}`;
          if (m.length > 200 || s.length > 220) return;
          await options.send({ k: 'error', m, s, p: 'chat-request', v });
        })().catch(() => {}).finally(() => { inFlight--; });
      } catch { /* Observation cannot change chat state. */ }
    },
  };
}
