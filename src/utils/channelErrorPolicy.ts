export type RuntimeChatChannel = 'claude' | 'gpt' | 'api' | 'other-subscription';

const VALID_CHANNELS = new Set<RuntimeChatChannel>(['claude', 'gpt', 'api', 'other-subscription']);
const CLAUDE_OFFICIAL_ALIASES = new Set([
  'default', 'best', 'fable', 'sonnet', 'haiku', 'opus',
  'sonnet[1m]', 'opus[1m]', 'opusplan', 'opusplan[1m]',
]);
const isClaudeOfficialModelId = (model?: string): boolean => {
  const id = String(model || '').trim().toLowerCase();
  return id.startsWith('claude') || CLAUDE_OFFICIAL_ALIASES.has(id);
};
const isGptSubscriptionModel = (model?: string): boolean => /^(?:gpt|chatgpt|codex|o\d)/i.test(String(model || '').trim());

/**
 * Server event metadata is authoritative. The connection/model fallback only
 * keeps compatibility with an older server during a rolling deployment.
 */
export function resolveRuntimeChatChannel(
  eventChannel: unknown,
  connection?: { baseUrl?: string; model?: string } | null,
): RuntimeChatChannel {
  const tagged = String(eventChannel || '') as RuntimeChatChannel;
  if (VALID_CHANNELS.has(tagged)) return tagged;
  const baseUrl = String(connection?.baseUrl || '').replace(/\/+$/, '').replace(/\/v1$/, '');
  if (!/:8787(?:\/|$)/.test(baseUrl)) return 'api';
  if (isClaudeOfficialModelId(connection?.model)) return 'claude';
  if (isGptSubscriptionModel(connection?.model)) return 'gpt';
  return 'other-subscription';
}

const GPT_NON_RETRYABLE_RE = /\b(?:HTTP\s*)?(?:400|401|402|403|404|409|422|429)\b|unauthori[sz]ed|forbidden|invalid.?token|invalid.?api.?key|not logged in|please run \/login|quota|rate.?limit|too many requests|credit balance|billing|payment|model.*(?:not found|unavailable)|额度|余额|欠费|登录|令牌|密钥|模型.*(?:不存在|不可用)|参数.*(?:错误|不兼容)/i;

/** GPT无正文故障只允许同一requestId自动补一次；权限/额度/参数类不盲重试。 */
export function shouldAutoRetryGptFailure(message: unknown, retries: number): boolean {
  if (retries >= 1) return false;
  const text = String(message || '').trim();
  if (text.startsWith('PGY_GPT_INPUT_UNCERTAIN:')) return false;
  return !GPT_NON_RETRYABLE_RE.test(text);
}

/** 非Claude通道绝不复用Claude诊断文案，避免账号/提供方串台。 */
export function formatNonClaudeChannelError(channel: Exclude<RuntimeChatChannel, 'claude'>, retried = false): string {
  if (channel === 'gpt') {
    return retried
      ? '⚠️ GPT 通道这次没有接上\n当前仍保持 GPT，不会切换到其他通道。系统已自动重试过一次；仍未得到回复时，可以直接点发送键继续上一句话。'
      : '⚠️ GPT 通道这次没有接上\n当前仍保持 GPT，不会切换到其他通道。这个错误不适合自动反复重试；可以直接点发送键继续上一句话。';
  }
  if (channel === 'api') {
    return '⚠️ 当前 API 通道这次没有接上\n没有切换模型或连接。请检查当前角色绑定的 API；也可以直接点发送键继续上一句话。';
  }
  return '⚠️ 当前订阅通道这次没有接上\n没有切换模型或连接。可以直接点发送键继续上一句话。';
}
