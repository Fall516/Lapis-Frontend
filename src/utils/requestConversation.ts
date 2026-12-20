/**
 * A queued request must be rebuilt from the conversation as it existed when
 * that user message was created. Later replies may already have landed while
 * the request waited in the outbox; including them would move the request away
 * from the tail and can silently detach its images.
 */
export function conversationThroughRequest<T extends { id: string }>(messages: T[], requestId: string): T[] {
  const requestIndex = messages.findIndex((message) => message.id === requestId);
  return requestIndex >= 0 ? messages.slice(0, requestIndex + 1) : messages;
}
