type WindowRecoveryMessage = {
  role: 'user' | 'assistant';
  content?: string;
  timestamp: number;
  aiId?: string;
  roomId?: string;
  isSystem?: boolean;
};

/**
 * A failed Claude resume remains unresolved until this same conversation receives a real
 * assistant reply. Time alone cannot heal the server-side session mapping, so this must not
 * use a short TTL or the optional close-window summary would eventually hit the same session.
 */
export function hasUnresolvedResumeFailure(
  messages: WindowRecoveryMessage[],
  aiId: string,
  roomId?: string | null,
): boolean {
  let unresolved = false;
  const scoped = messages
    .filter((message) => roomId
      ? message.roomId === roomId && (message.role === 'user' || (message.aiId || 'companion') === aiId)
      : !message.roomId && (message.aiId || 'companion') === aiId)
    .sort((a, b) => a.timestamp - b.timestamp);

  for (const message of scoped) {
    if (message.isSystem && /原会话这次恢复失败/.test(String(message.content || ''))) {
      unresolved = true;
    } else if (unresolved && message.role === 'assistant' && !message.isSystem && String(message.content || '').trim()) {
      unresolved = false;
    }
  }
  return unresolved;
}
