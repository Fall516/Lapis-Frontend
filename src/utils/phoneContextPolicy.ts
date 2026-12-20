/**
 * Decide whether a non-explicit message may trigger the optional phone peek.
 * The shared timeline must be checked first so a new device cannot turn its
 * stale local gap into a false "you were away" signal.
 */
export interface AutoPhonePeekInput {
  localGapMs: number;
  previousUserAt: number;
  sharedLatestChatAt: number;
  sharedTimelineChecked: boolean;
}

export const PHONE_AUTO_PEEK_MIN_GAP_MS = 5 * 60_000;
export const PHONE_AUTO_PEEK_MAX_GAP_MS = 12 * 3600_000;
export const PHONE_SHARED_AHEAD_MARGIN_MS = 120_000;
// 采集停更不是每轮都重复提醒：这是设备接入状态事实，不应变成聊天包袱。
export const PHONE_STALE_NOTICE_COOLDOWN_MS = 6 * 3600_000;

// 二四一〇批·设备实账护送标记：手机块（明确问/离开回来瞥一眼/停更提醒）统一以此行首标记开头。
// 桥接 chat-compact 对≤24字短消息剥掉整个动态尾，一二七〇批只给记忆点名召回修了 recallHint 护送；
// 「我开了什么app？」这类短问句的设备实账此前被剥光=Claude/GPT答不上（API每轮全量天然免疫）。
// 桥接 claudeStructuredPromptPolicy.extractDeviceFactBlock 按同一字面识别该块并随短消息送达。
// ⚠️ 改这个字面必须同步 cli-bridge/claudeStructuredPromptPolicy.mjs 的 DEVICE_FACT_BLOCK_MARK（契约锁死）。
export const PHONE_FACT_BLOCK_MARK = '【手机实账】';

// “我打开了什么App”过去没有命中旧查手机词表；GPT偶尔能靠既有会话猜到，
// 切到另一条官方会话就会暴露这处漏词。明确问App/应用/软件时必须读取同一份设备实账，
// 不能让是否知道当前App取决于Provider碰巧记不记得。
const LEGACY_PHONE_CONTEXT_TRIGGER = /在哪|在干嘛|在干什么|在做什么|在忙|忙什么|忙啥|看手机|查手机|手机记录|手机动静|刚才.{0,8}手机|手机.{0,8}刚才|玩手机|刷手机|在玩什么|在看什么|干啥呢|在鼓捣|在弄啥|在不在|睡了吗|睡了没|睡没|醒着|醒了吗|起了吗|起床了|到家了|到家没|下班了|下班没|下课了|回来了没|回来没|无聊|吃醋|嫉妒/;
const APP_WORD = /(?:app|应用|软件)/iu;
const APP_STATE_QUESTION = /(?:打开|开了|开着|刚开|刚用|正在用|现在|当前|前台|切到|什么|哪个|哪一个)/u;

export function isExplicitPhoneContextQuery(text: string): boolean {
  const input = String(text || '');
  return LEGACY_PHONE_CONTEXT_TRIGGER.test(input)
    || (APP_WORD.test(input) && APP_STATE_QUESTION.test(input));
}

export function currentPhoneAppFact(
  latest: { app_name?: unknown; event_type?: unknown } | null | undefined,
  ageMinutes: number,
): string {
  const app = String(latest?.app_name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!app || !Number.isFinite(ageMinutes) || ageMinutes > 30) return '';
  if (latest?.event_type === 'open') return `当前最可信的前台App实账：${app}（最近记录是打开）`;
  if (latest?.event_type === 'close') return `最近实账是${app}已经关闭；当前前台App还不能确定`;
  return '';
}

export function shouldAutoPeekPhone(input: AutoPhonePeekInput): boolean {
  if (!input.sharedTimelineChecked) return false;
  if (input.sharedLatestChatAt > input.previousUserAt + PHONE_SHARED_AHEAD_MARGIN_MS) return false;
  return input.localGapMs > PHONE_AUTO_PEEK_MIN_GAP_MS
    && input.localGapMs <= PHONE_AUTO_PEEK_MAX_GAP_MS;
}

export interface PhoneStaleNoticeInput {
  explicitTrigger: boolean;
  awayGap: boolean;
  stale: boolean;
  now: number;
  lastNoticeAt: number;
}

/**
 * 真实离开回来时可以提醒“手机采集停更”，但不能把最后一条旧记录当成当前状态。
 * 明确查手机的请求走原有实账说明，不受这个低频提醒闸门影响。
 */
export function shouldSurfacePhoneStaleNotice(input: PhoneStaleNoticeInput): boolean {
  if (input.explicitTrigger || !input.awayGap || !input.stale) return false;
  return input.now - input.lastNoticeAt >= PHONE_STALE_NOTICE_COOLDOWN_MS;
}
