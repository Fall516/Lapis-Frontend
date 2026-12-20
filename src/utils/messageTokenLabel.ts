// 一〇一七·B10：每条角色回复气泡下的用量小字。一〇二六·用户要求：可见文字只显示一个数——
// 「本条 N token」（这一轮一共花了多少），明细只放悬停 title；以前一排「输出·新写·缓存读」太复杂。
// 数据来源：服务端 result 事件里的 usage（openai-compat-provider / claude-process 已归一成
// input_tokens / output_tokens / cache_read_input_tokens / cache_creation_input_tokens，
// API 计费通道另带 total_input_tokens）。Claude(桥接 8787)/GPT/普通 API 三路都走同一事件，
// 所以这里只认归一后的字段；没有可信数字的字段一律不出现（绝不落 0 / NaN，没数据就不显示）。
import type { Message } from '../types';

export interface MessageTokenFields {
  /** 本条输出 token。 */
  tokens?: number;
  /** 本条喂给模型的输入上下文总量（未缓存输入 + 缓存读 + 缓存新写）。 */
  inputTokens?: number;
  /** 一〇二五·本条用量拆分：本轮未命中缓存、需要模型新读的输入 token；上游没拆分时缺省。 */
  freshInputTokens?: number;
  /** 本轮命中缓存读到的输入 token；上游没报时缺省。 */
  cacheReadTokens?: number;
  /** 本轮新写进缓存的输入 token；上游没报时缺省。 */
  cacheWriteTokens?: number;
}

function positiveInt(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : (typeof value === 'string' && value.trim() ? Number(value) : NaN);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
}

/** 从 result 事件的 usage 取要随消息落库的两个数字；字段缺失/非正数就不带。 */
export function messageUsageFields(usage: unknown): MessageTokenFields {
  if (!usage || typeof usage !== 'object') return {};
  const u = usage as Record<string, unknown>;
  const out: MessageTokenFields = {};
  const output = positiveInt(u.output_tokens ?? u.completion_tokens);
  if (output !== undefined) out.tokens = output;
  const read = positiveInt(u.cache_read_input_tokens);
  const write = positiveInt(u.cache_creation_input_tokens);
  // API 通道的 total_input_tokens 已含缓存；原生 Claude 计数把三者分开报，需要相加。
  const total = positiveInt(u.total_input_tokens);
  const input = total ?? ((positiveInt(u.input_tokens ?? u.prompt_tokens) ?? 0) + (read ?? 0) + (write ?? 0));
  if (input > 0) out.inputTokens = input;
  // 只有上游真的拆了缓存字段才记录拆分；没拆的（纯 prompt_tokens）不把整段输入冒充成“新写入”。
  const details = u.prompt_tokens_details && typeof u.prompt_tokens_details === 'object' ? u.prompt_tokens_details as Record<string, unknown> : undefined;
  const cachedPrompt = positiveInt(details?.cached_tokens);
  const splitReported = ['cache_read_input_tokens', 'cache_creation_input_tokens', 'uncached_input_tokens'].some((key) => key in u) || cachedPrompt !== undefined;
  if (!splitReported) return out;
  const uncached = positiveInt(u.uncached_input_tokens);
  let fresh: number | undefined;
  if (uncached !== undefined) fresh = uncached;
  else if (total !== undefined) fresh = Math.max(0, total - (read ?? 0) - (write ?? 0));
  else if (cachedPrompt !== undefined) fresh = Math.max(0, (positiveInt(u.prompt_tokens ?? u.input_tokens) ?? 0) - cachedPrompt);
  else fresh = positiveInt(u.input_tokens ?? u.prompt_tokens) ?? 0;
  if (fresh > 0) out.freshInputTokens = fresh;
  const readTokens = read ?? cachedPrompt;
  if (readTokens !== undefined) out.cacheReadTokens = readTokens;
  if (write !== undefined) out.cacheWriteTokens = write;
  return out;
}

/** 860 → "860"；1234 → "1.2k"；12345 → "12k"；1234567 → "1.2m"。 */
export function formatTokenCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}m`;
}

/** 中文"万"口径：860 → "860"；9999 → "9999"；12345 → "1.2万"；98765 → "9.9万"；123456 → "12万"。 */
export function formatTokenWan(n: number): string {
  if (n < 10_000) return String(n);
  if (n < 100_000) return `${(n / 10_000).toFixed(1).replace(/\.0$/, '')}万`;
  return `${Math.round(n / 10_000)}万`;
}

export interface MessageTokenLabel {
  /** 气泡下直接显示的短文本。 */
  text: string;
  /** 悬停/长按时的完整说明（输入·输出）。 */
  title: string;
}

/**
 * 只对带可信用量的角色回复给标签；用户消息、系统小注、没有 usage 的历史/恢复/导入消息都返回 null = 不渲染。
 * 一〇二六·用户要求：可见文字只有一个数「本条 N token」= 这条消息这一轮的总 token，
 * 即输入合计 + 输出。口径与开源 ccusage（github.com/ryoppippi/ccusage）对 Claude usage 的
 * total 一致：input_tokens + output_tokens + cache_creation_input_tokens + cache_read_input_tokens——
 * 落库的 inputTokens 正是这三项输入之和；OpenAI/API 通道 prompt_tokens 已含 cached_tokens，
 * messageUsageFields 归一时用的是 total_input_tokens，不会重复加缓存。
 * 输入/输出拆分只进 title 悬停说明；没有上游回传的真实用量一律不显示，不估算冒充。
 */
export function messageTokenLabel(message: Pick<Message, 'role' | 'isSystem' | 'tokens' | 'inputTokens' | 'freshInputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'>): MessageTokenLabel | null {
  if (message.role !== 'assistant' || message.isSystem) return null;
  const output = positiveInt(message.tokens);
  const input = positiveInt(message.inputTokens);
  const total = (output ?? 0) + (input ?? 0);
  // 一〇二六：没有上游回传的真实用量（恢复/导入/旧消息/上游没报）什么都不显示，不再显示“—”，也不估算。
  if (total <= 0) return null;
  const fresh = positiveInt(message.freshInputTokens);
  const read = positiveInt(message.cacheReadTokens);
  const write = positiveInt(message.cacheWriteTokens);
  const split = fresh !== undefined || read !== undefined || write !== undefined;
  const newWrite = (fresh ?? 0) + (write ?? 0);
  const n = (value: number) => value.toLocaleString('en-US');
  const head = input !== undefined && output !== undefined
    ? `输入 ${n(input)} + 输出 ${n(output)}`
    : input !== undefined ? `输入 ${n(input)}` : `输出 ${n(output as number)}`;
  const detail: string[] = [head];
  if (split) detail.push(`输入＝未缓存 ${n(fresh ?? 0)} + 缓存读 ${n(read ?? 0)} + 缓存新写 ${n(write ?? 0)}`);
  else if (input !== undefined) detail.push('上游未拆分缓存');
  // 一〇二七·用户要求：「本条 N」读起来像这一条花的，实际是整段上下文+输出 → 改称「共 N」；
  // 另显「本条新写 M」= 未缓存输入 + 缓存新写（这一轮没吃到缓存、真正新算的输入）。上游没拆缓存就只显示「共」。
  const text = split
    ? `共 ${formatTokenWan(total)} · 本条新写 ${formatTokenWan(newWrite)}`
    : `共 ${formatTokenWan(total)}`;
  if (split) detail.push(`本条新写＝未缓存 ${n(fresh ?? 0)} + 缓存新写 ${n(write ?? 0)} = ${n(newWrite)}`);
  return { text, title: `共（上下文+回复）合计 ${n(total)} token（${detail.join('；')}；上游回传，仅供参考）` };
}

/**
 * 一〇一七·B10补遗：找回的完成包（HTTP 抢收 `/api/chat/request/:id` 的 completion、重连握手 lastCompletedList、
 * 孤儿槽结算）现在由服务端完成记录多带一份归一 `usage`。找回落地处展开它即可；老服务端/没 usage 的包返回 {}，
 * 展开后不覆盖已有字段、不落 0/NaN（= 不显示小字）。
 */
export function recoveredReplyTokenFields(completion: unknown): MessageTokenFields {
  if (!completion || typeof completion !== 'object') return {};
  return messageUsageFields((completion as { usage?: unknown }).usage);
}

/**
 * 一〇二六：/api/relay-complete 直回的上游 usage（「生成一次」、时光胶囊陪读、体重说两句/周报等
 * 前端自己发的单轮中转调用）。与流式 result 不同，这里拿到的是**未归一**的原始 usage，两种口径：
 * ① 订阅桥(:8787，Claude/GPT)：按 Claude 原生口径报——prompt_tokens=未缓存新输入（不是 OpenAI 的
 *    含缓存总输入）、缓存读在 prompt_tokens_details.cached_tokens、新写在 cache_creation_input_tokens；
 *    桥必带 usageKnown/usageComplete/partial 自有标记字段，凭标记认出桥口径、先重排再归一。
 *    （上游用量未知/半截时 usageKnown=false/partial=true，计数多为 0，正数门照样不落字段。）
 * ② 普通 API：OpenAI 口径 prompt_tokens 已含缓存读，或经服务端 annotatedApiUsage 注解带
 *    total_input_tokens/uncached_input_tokens——不含桥标记，直接走 messageUsageFields。
 */
export function relayReplyTokenFields(usage: unknown): MessageTokenFields {
  if (!usage || typeof usage !== 'object') return {};
  const u = usage as Record<string, unknown>;
  const bridgeMarked = typeof u.usageKnown === 'boolean' || typeof u.usageComplete === 'boolean' || typeof u.partial === 'boolean';
  if (!bridgeMarked) return messageUsageFields(usage);
  const details = u.prompt_tokens_details && typeof u.prompt_tokens_details === 'object'
    ? u.prompt_tokens_details as Record<string, unknown> : undefined;
  return messageUsageFields({
    input_tokens: u.prompt_tokens,
    output_tokens: u.completion_tokens,
    cache_read_input_tokens: details?.cached_tokens,
    cache_creation_input_tokens: u.cache_creation_input_tokens,
  });
}
