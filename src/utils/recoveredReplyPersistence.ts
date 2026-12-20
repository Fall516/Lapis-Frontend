import type { Message } from '../types';

export interface RecoveredReplyPersistenceDriver {
  read(id: string): Promise<unknown>;
  /** Resolve only after the storage transaction has committed. */
  write(message: Message): Promise<void>;
  /** The caller checks request identity, cancellation and the current reply body. */
  stillCurrent(): boolean;
}

const scalarFields = [
  'id', 'role', 'content', 'timestamp', 'aiId', 'roomId', 'replyRequestId', 'replyCid',
  'thinking', 'innerVoice', 'isSystem', 'truncated', 'isStreaming', 'tokens', 'inputTokens', 'freshInputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'source',
  'recoveryRequestId', 'recoverySince', 'recoveryChatSurface',
] as const;
const listFields = ['images', 'silentDetails', 'receipts', 'capabilityTraces'] as const;

function matchesPersistedReply(value: unknown, expected: Message): boolean {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  if (!scalarFields.every(field => row[field] === expected[field])) return false;
  return listFields.every(field => {
    const actual = row[field], wanted = expected[field];
    if (wanted === undefined) return actual === undefined;
    return Array.isArray(actual) && actual.length === wanted.length
      && wanted.every((item, index) => actual[index] === item);
  });
}

/** A visible bubble is not a durable receipt. Never authorizes a model request. */
export async function ensureRecoveredReplyPersisted(
  message: Message,
  driver: RecoveredReplyPersistenceDriver,
): Promise<boolean> {
  try {
    if (!message.id || message.role !== 'assistant' || !message.content?.trim()
      || message.isSystem || message.truncated || message.isStreaming
      || !Number.isFinite(message.timestamp) || !driver.stillCurrent()) return false;
    // Freeze the exact body and metadata we are checking across asynchronous I/O.
    const expected: Message = { ...message };
    for (const field of listFields) if (message[field]) expected[field] = [...message[field]];
    const existing = await driver.read(expected.id);
    if (!driver.stillCurrent()) return false;
    if (matchesPersistedReply(existing, expected)) return true;
    if (existing !== undefined && existing !== null) {
      const row = existing as Partial<Message>;
      // A same-ID collision is not permission to overwrite another request or conversation.
      if (row.id !== expected.id || row.role !== expected.role
        || (row.aiId || 'companion') !== (expected.aiId || 'companion')
        || (row.roomId || null) !== (expected.roomId || null)
        || (row.replyRequestId && expected.replyRequestId && row.replyRequestId !== expected.replyRequestId)
        || (row.replyCid && expected.replyCid && row.replyCid !== expected.replyCid)
        || (row.recoveryRequestId && expected.replyRequestId && row.recoveryRequestId !== expected.replyRequestId)) return false;
    }
    await driver.write(expected);
    if (!driver.stillCurrent()) return false;
    const persisted = await driver.read(expected.id);
    return driver.stillCurrent() && matchesPersistedReply(persisted, expected);
  } catch {
    // Leave the original request's recovery pointer intact; the caller can retry storage.
    return false;
  }
}
