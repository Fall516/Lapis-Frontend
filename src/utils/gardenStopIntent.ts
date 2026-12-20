export interface GardenStopIntent { id: string; aiId: string; startedAt: number | null }
type Carrier = { id: string; gardenStopIntents?: Record<string, GardenStopIntent> };
type Activity = { aiId: string; kind: string; source?: string; startedAt: number };
const generation = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const key = (messageId: string, aiId: string) => `${messageId}:garden-stop:${aiId}`;

// Capture only at a NEW user intent, never when an old outbox message replays.
// null is a durable unbound marker, not permission to adopt a later activity.
export function bindGardenStopIntents(message: Carrier, aiIds: string[], activities: Record<string, Activity>, replay = false): void {
  const intents = { ...message.gardenStopIntents };
  for (const aiId of aiIds) {
    if (Object.hasOwn(intents, aiId)) continue;
    const activity = activities[`world:${aiId}:garden`];
    const startedAt = !replay && activity?.aiId === aiId && activity.kind === 'world-garden'
      && activity.source === 'server' && generation(activity.startedAt) ? activity.startedAt : null;
    Object.defineProperty(intents, aiId, { value: { id: key(message.id, aiId), aiId, startedAt }, enumerable: true, writable: true, configurable: true });
  }
  message.gardenStopIntents = intents;
}

export function gardenStopIntentFor(message: Carrier, aiId: string): GardenStopIntent {
  const raw = message.gardenStopIntents && Object.hasOwn(message.gardenStopIntents, aiId) ? message.gardenStopIntents[aiId] : undefined;
  return { id: key(message.id, aiId), aiId, startedAt: raw?.id === key(message.id, aiId) && raw.aiId === aiId && generation(raw.startedAt) ? raw.startedAt : null };
}

const pendingCaptures = new Map<string, Promise<void>>();
const attemptedCaptures = new WeakMap<Carrier, Set<string>>();
// A fresh user action may resolve a local display placeholder once. Replays
// only await that original capture; a saved unbound intent is never retargeted.
export async function resolveGardenStopIntentAtClick(
  message: Carrier, aiId: string, fresh: boolean,
  currentActivities: () => Record<string, Activity>, headers: Record<string, string>,
): Promise<void> {
  const identity = key(message.id, aiId);
  const pending = pendingCaptures.get(identity);
  if (pending) return pending;
  if (!fresh || gardenStopIntentFor(message, aiId).startedAt !== null) return;
  const observed = currentActivities()[`world:${aiId}:garden`];
  if (observed?.aiId !== aiId || observed.kind !== 'world-garden' || observed.source !== 'local') return;
  const attempted = attemptedCaptures.get(message) || new Set<string>();
  if (attempted.has(aiId)) return;
  attempted.add(aiId); attemptedCaptures.set(message, attempted);
  const capture = (async () => {
    try {
      const response = await fetch(`/api/activities?aiId=${encodeURIComponent(aiId)}`, { headers, cache: 'no-store', signal: AbortSignal.timeout(5000) });
      const data = await response.json();
      const current = currentActivities()[`world:${aiId}:garden`];
      if (current?.startedAt !== observed?.startedAt || current?.source !== observed?.source) return;
      const row = Array.isArray(data.activities) ? data.activities.find((item: any) => item.id === `world:${aiId}:garden`
        && item.aiId === aiId && item.kind === 'world-garden' && generation(item.startedAt)
        && !['completed', 'failed', 'interrupted'].includes(item.state)) : undefined;
      if (!response.ok || !row || gardenStopIntentFor(message, aiId).startedAt !== null) return;
      message.gardenStopIntents![aiId] = { id: identity, aiId, startedAt: row.startedAt };
    } catch { /* Preserve the unbound marker when the original lookup fails. */ }
  })();
  pendingCaptures.set(identity, capture);
  try { await capture; } finally { pendingCaptures.delete(identity); }
}

export function gardenStopOutboxFields(message: Carrier): { gardenStopIntents?: Record<string, GardenStopIntent> } {
  if (!message.gardenStopIntents) return {};
  return { gardenStopIntents: Object.fromEntries(Object.keys(message.gardenStopIntents).map(aiId => [aiId, gardenStopIntentFor(message, aiId)])) };
}

// The light pointer survives even when the larger message cache was not saved.
// Conflicting copies fail closed; neither can silently select the current trip.
export function restoreGardenStopOutbox(message: Carrier, reference: { gardenStopIntents?: Record<string, GardenStopIntent> }): void {
  if (!reference.gardenStopIntents || typeof reference.gardenStopIntents !== 'object') return;
  const restored = { id: message.id, gardenStopIntents: reference.gardenStopIntents };
  const intents = { ...message.gardenStopIntents };
  for (const aiId of Object.keys(reference.gardenStopIntents)) {
    const next = gardenStopIntentFor(restored, aiId);
    if (Object.hasOwn(intents, aiId) && gardenStopIntentFor(message, aiId).startedAt !== next.startedAt) next.startedAt = null;
    Object.defineProperty(intents, aiId, { value: next, enumerable: true, writable: true, configurable: true });
  }
  message.gardenStopIntents = intents;
}
