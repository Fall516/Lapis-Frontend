export interface ManualWindowReleaseIdentity {
  aiId: string;
  targetConversationKey: string;
  requestId: string;
}

export interface ManualWindowReleaseResult {
  ready: boolean;
  message: string;
}

/** 单次零模型收尾确认；网络未知、迟到身份与HTTP失败均不能冒充可发送。 */
export async function confirmManualWindowSummaryRelease(
  identity: ManualWindowReleaseIdentity,
  request: typeof fetch = fetch,
): Promise<ManualWindowReleaseResult> {
  const unknown = { ready: false, message: '发送恢复尚未确认，请重试确认；已确认的新窗口保持不变。' };
  const { aiId, targetConversationKey, requestId } = identity;
  if (!aiId || !targetConversationKey || !requestId) return unknown;
  try {
    const response = await request('/api/role-session/manual-summary-release', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roleId: aiId, conversationKey: targetConversationKey, requestId }),
      signal: AbortSignal.timeout(5000),
    });
    const result = await response.json();
    if (result?.roleId !== aiId || result?.conversationKey !== targetConversationKey || result?.requestId !== requestId) return unknown;
    if (response.ok && result.ok === true && result.gateAllowed === true) {
      return { ready: true, message: '服务器已确认可以在这个新窗口继续发送。' };
    }
    if (result.reason === 'summary-still-running') {
      return { ready: false, message: '交接摘要仍在服务器收尾，请稍后重试确认；不会再次请求摘要。' };
    }
    if (result.reason === 'persist-failed') {
      return { ready: false, message: '服务器尚未确认保存发送恢复状态，请重试确认；已确认的新窗口保持不变。' };
    }
    return unknown;
  } catch {
    return unknown;
  }
}
