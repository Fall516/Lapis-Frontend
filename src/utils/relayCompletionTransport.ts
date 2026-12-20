import { acceptOfficialWaitFrame, officialWaitChannel, OFFICIAL_WAIT_HEADER,
  OFFICIAL_WAIT_RESPONSE_HEADER } from '../../shared/officialBridgeWait.mjs';

export type RelayCompletionInit = RequestInit & {
  relayTimeoutMs?: number;
  relayAllowOfficialWait?: boolean;
};
type RelayCompletionOptions = {
  fetcher?: typeof fetch;
  origin?: string;
  isStillValid?: () => boolean;
};

// Transport-only options never enter the model body. Explicit cancellation
// remains separate from the automatic fallback timer and cannot be extended.
export async function fetchRelayCompletion(input: string | URL, init: RelayCompletionInit = {},
  { fetcher = fetch, origin = globalThis.location?.origin, isStillValid }: RelayCompletionOptions = {}): Promise<Response> {
  const { relayTimeoutMs, relayAllowOfficialWait = true, ...request } = init;
  let payload: any, target: URL | undefined;
  try { payload = typeof request.body === 'string' ? JSON.parse(request.body) : null;
    if (origin) target = new URL(String(input), origin); } catch { /* Retain ordinary fetch behavior. */ }
  const channel = relayAllowOfficialWait && payload?.purpose !== 'sys-sentinel-background'
    && !!target && !!origin && target.origin === origin && target.pathname === '/api/relay-complete' && !target.search
    ? officialWaitChannel(String(payload?.baseUrl || ''), String(payload?.model || '')) : null;
  const withTimeout = () => relayTimeoutMs && relayTimeoutMs > 0
    ? request.signal ? AbortSignal.any([request.signal, AbortSignal.timeout(relayTimeoutMs)]) : AbortSignal.timeout(relayTimeoutMs)
    : request.signal;
  if (!channel || !globalThis.crypto?.randomUUID) {
    request.signal?.throwIfAborted();
    return fetcher(input, { ...request, signal: withTimeout() });
  }
  if (isStillValid && !isStillValid()) throw Error('relay context changed before dispatch');
  const nonce = crypto.randomUUID(), controller = new AbortController();
  const signal = request.signal ? AbortSignal.any([request.signal, controller.signal]) : controller.signal;
  const headers = new Headers(request.headers); headers.set(OFFICIAL_WAIT_HEADER, nonce);
  let timer: ReturnType<typeof setTimeout>;
  let issued = false;
  let response: Response | undefined, abortListener: (() => void) | undefined;
  const ended = new Promise<never>((_resolve, reject) => {
    abortListener = () => reject(signal.reason || new DOMException('Relay completion cancelled', 'AbortError'));
    signal.addEventListener('abort', abortListener, { once: true });
  });
  const arm = (ms: number) => { clearTimeout(timer);
    timer = setTimeout(() => controller.abort(new DOMException('Relay completion deadline exceeded', 'TimeoutError')), ms); };
  arm(relayTimeoutMs && relayTimeoutMs > 0 ? relayTimeoutMs : 95000);
  try {
    signal.throwIfAborted();
    issued = true;
    response = await Promise.race([fetcher(input, { ...request, headers: Object.fromEntries(headers), signal }), ended]);
    let waitMs: number | null = null;
    const frame = response.headers.get(OFFICIAL_WAIT_RESPONSE_HEADER);
    if (!response.redirected && (!response.url || new URL(response.url).origin === origin)
      && frame && frame.length <= 4096) {
      try { waitMs = acceptOfficialWaitFrame(JSON.parse(frame), { channel, nonce, accepted: false }); }
      catch { /* Invalid controls retain the original deadline. */ }
    }
    if (waitMs !== null) arm(waitMs);
    const text = await Promise.race([response.text(), ended]);
    signal.throwIfAborted();
    if (isStillValid && !isStillValid()) throw Error('relay context changed during completion');
    let status = response.status, body = text;
    if (waitMs !== null) {
      let envelope: any;
      try { envelope = JSON.parse(text)?.pgy_relay_response; } catch {}
      if (!envelope || !Number.isSafeInteger(envelope.status) || envelope.status < 200 || envelope.status > 599
        || typeof envelope.body !== 'string') throw Error('Relay terminal response missing; outcome unknown');
      let data: any;
      try { data = JSON.parse(envelope.body); } catch { throw Error('Relay terminal response incomplete; outcome unknown'); }
      if (envelope.status < 300 && (typeof data?.text !== 'string' || data.error !== undefined)) {
        throw Error('Relay terminal success unconfirmed; outcome unknown');
      }
      status = envelope.status; body = envelope.body;
      if (data?.officialRelayOutcomeUnknown === true) {
        throw Object.assign(new Error('Relay completion outcome unknown; original not replayed'), { officialRelayOutcomeUnknown: true });
      }
    } else if (response.ok) {
      let data: any; try { data = JSON.parse(text); } catch { throw Error('Relay response incomplete; outcome unknown'); }
      if (data?.pgy_relay_response) throw Error('Relay control receipt unconfirmed; outcome unknown');
      if (data?.error !== undefined) status = 500;
      if (data?.officialRelayOutcomeUnknown === true) {
        throw Object.assign(new Error('Relay completion outcome unknown; original not replayed'), { officialRelayOutcomeUnknown: true });
      }
    }
    const resultHeaders = new Headers(response.headers); resultHeaders.delete('content-length'); resultHeaders.delete('content-encoding');
    return new Response(body, { status, statusText: status === response.status ? response.statusText : '', headers: resultHeaders });
  } catch (error) {
    controller.abort(error); void response?.body?.cancel().catch(() => {});
    if (issued && !request.signal?.aborted) {
      const uncertain = error && typeof error === 'object' ? error : new Error(String(error));
      Object.assign(uncertain, { officialRelayOutcomeUnknown: true });
      throw uncertain;
    }
    throw error;
  } finally { clearTimeout(timer!); if (abortListener) signal.removeEventListener('abort', abortListener); }
}
