import type { Message } from '../types';

export interface UnifiedTimelineEvent {
  aiId: string;
  eventType: string;
  eventAt: number;
  sourceKind: string;
  sourceRef: string;
  actorRole: 'user' | 'assistant';
  summary: string;
}

export interface PrivateChatSnapshot {
  text: string;
  lastUserTs: number;
  lastEventTs: number;
  events: UnifiedTimelineEvent[];
}

function cleanSummary(value: unknown, max = 1200): string {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function identity(event: UnifiedTimelineEvent): string {
  if (event.sourceKind && event.sourceRef) return `${event.sourceKind}:${event.sourceRef}`;
  return `${event.eventType}:${event.actorRole}:${cleanSummary(event.summary).replace(/\s+/g, '').toLowerCase().slice(0, 180)}`;
}

export function mergeUnifiedTimelineEvents(rows: UnifiedTimelineEvent[], limit = 12): UnifiedTimelineEvent[] {
  const byIdentity = new Map<string, UnifiedTimelineEvent>();
  const sorted = [...rows].filter((row) =>
    !!row.aiId && Number.isFinite(row.eventAt) && row.eventAt > 0 && !!cleanSummary(row.summary)
  ).sort((a, b) => a.eventAt - b.eventAt);
  for (const row of sorted) byIdentity.set(identity(row), { ...row, summary: cleanSummary(row.summary) });
  return [...byIdentity.values()].sort((a, b) => a.eventAt - b.eventAt).slice(-Math.max(1, limit));
}

function taipeiLabel(timestamp: number): string {
  const d = new Date(timestamp + 8 * 3600 * 1000);
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

function boundedTailLines(events: UnifiedTimelineEvent[], budget: number): string {
  const out: string[] = [];
  let used = 0;
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    const line = `[${taipeiLabel(event.eventAt)}] ${event.actorRole === 'user' ? 'ta' : '你'}：${cleanSummary(event.summary, 160)}`;
    const cost = line.length + (out.length ? 1 : 0);
    if (used + cost > budget) {
      if (!out.length) out.unshift(line.slice(0, budget));
      break;
    }
    out.unshift(line);
    used += cost;
  }
  return out.join('\n');
}

export function buildLocalPrivateChatSnapshot(
  messages: Message[],
  aiId: string,
  opts?: { now?: number; limit?: number; budget?: number },
): PrivateChatSnapshot {
  const now = opts?.now ?? Date.now();
  const cutoff = now - 3 * 86400000;
  const target = aiId || 'companion';
  const rows: UnifiedTimelineEvent[] = [];
  for (const message of messages) {
    const ts = Number(message?.timestamp || 0);
    if (!message?.id || message.roomId || (message.aiId || 'companion') !== target) continue;
    if ((message.role !== 'user' && message.role !== 'assistant') || !Number.isFinite(ts) || ts < cutoff || ts > now + 5 * 60000) continue;
    if (message.receipts?.length) continue;
    const body = cleanSummary(message.content);
    const mediaNote = message.images?.length ? ` [${message.images.length}张图片]` : '';
    const summary = `${body}${mediaNote}`.trim();
    if (!summary || (message.role === 'assistant' && /^（[^（）]{1,120}）$/.test(summary))) continue;
    rows.push({
      aiId: target,
      eventType: 'chat',
      eventAt: ts,
      sourceKind: 'chat_message',
      sourceRef: String(message.id),
      actorRole: message.role,
      summary,
    });
  }
  const events = mergeUnifiedTimelineEvents(rows, opts?.limit ?? 12);
  const lastUserTs = events.reduce((latest, event) => event.actorRole === 'user' ? Math.max(latest, event.eventAt) : latest, 0);
  const lastEventTs = events.reduce((latest, event) => Math.max(latest, event.eventAt), 0);
  return {
    text: boundedTailLines(events, Math.max(200, Math.min(2400, opts?.budget ?? 2200))),
    lastUserTs,
    lastEventTs,
    events,
  };
}

export function selectFreshestPrivateChat(
  server: Omit<PrivateChatSnapshot, 'events'>,
  local: Omit<PrivateChatSnapshot, 'events'>,
): Omit<PrivateChatSnapshot, 'events'> {
  const candidates = [server, local].filter((item) => !!item.text);
  const chosen = candidates.sort((a, b) => b.lastEventTs - a.lastEventTs)[0] || { text: '', lastUserTs: 0, lastEventTs: 0 };
  return {
    text: chosen.text,
    lastUserTs: Math.max(server.lastUserTs || 0, local.lastUserTs || 0),
    lastEventTs: chosen.lastEventTs || 0,
  };
}
