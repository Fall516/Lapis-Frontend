export interface ClientSyncEvent {
  seq: number;
  eventId: string;
  entityType: string;
  entityId: string;
  operation: 'create' | 'update' | 'delete' | 'status';
  roleId?: string;
  version?: string;
  createdAt: number;
  payload?: Record<string, unknown>;
}

interface SyncResponse {
  ok?: boolean;
  resetRequired?: boolean;
  latestSeq?: number;
  events?: ClientSyncEvent[];
}

const CURSOR_KEY = 'xy-sync-journal-cursor-v1';
let running: Promise<ClientSyncEvent[]> | null = null;

function readCursor(): number {
  try {
    const value = Number(localStorage.getItem(CURSOR_KEY) || 0);
    return Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
  } catch { return 0; }
}

function writeCursor(value: number): void {
  try { localStorage.setItem(CURSOR_KEY, String(Math.max(0, Math.floor(value)))); } catch { /* 隐私模式不阻断聊天 */ }
}

/**
 * Replays only lightweight invalidation envelopes. Actual replies and memories
 * still come from their existing authoritative stores, so this adds no prompt
 * text, model call, duplicate memory, or cache-key variation.
 */
export function catchUpSyncJournal(): Promise<ClientSyncEvent[]> {
  if (running) return running;
  running = (async () => {
    const cursor = readCursor();
    const response = await fetch(`/api/sync/changes?after=${cursor}&limit=300`, { cache: 'no-store' });
    if (!response.ok) return [];
    const data = await response.json() as SyncResponse;
    const events = Array.isArray(data.events) ? data.events : [];
    if (data.resetRequired) {
      writeCursor(Number(data.latestSeq || 0));
      try { window.dispatchEvent(new CustomEvent('xy-sync-invalidated', { detail: { reset: true, events: [] } })); } catch { /* no-op */ }
      return [];
    }
    // A limited page must advance only to its last returned event, never skip to latestSeq.
    const next = events.length ? Number(events[events.length - 1].seq || cursor) : Number(data.latestSeq ?? cursor);
    writeCursor(next);
    if (events.length) {
      try { window.dispatchEvent(new CustomEvent('xy-sync-invalidated', { detail: { reset: false, events } })); } catch { /* no-op */ }
    }
    return events;
  })().catch(() => []).finally(() => { running = null; });
  return running;
}
