import { deepSeekCacheUsage } from './deepseekCachePolicy.mjs';

const whole = value => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

// OpenAI prompt_tokens already includes cached input; native input_tokens uses
// separate cache counters. Keep raw upstream counters in the durable ledger.
export function apiInputAccounting(value) {
  const usage = deepSeekCacheUsage(value);
  if (!usage || typeof usage !== 'object') return null;
  const cached = usage.prompt_tokens_details?.cached_tokens ?? usage.cache_read_input_tokens;
  const created = usage.cache_creation_input_tokens;
  if (usage.prompt_tokens_details?.cached_tokens !== undefined && usage.cache_read_input_tokens !== undefined
    && usage.prompt_tokens_details.cached_tokens !== usage.cache_read_input_tokens) return null;
  if (cached !== undefined && !whole(cached) || created !== undefined && !whole(created)) return null;
  const read = cached ?? 0, write = created ?? 0;
  if (usage.prompt_tokens !== undefined) {
    if (!whole(usage.prompt_tokens) || read + write > usage.prompt_tokens) return null;
    return { kind: 'openai-total', total: usage.prompt_tokens, input: usage.prompt_tokens - read - write,
      read, write, readKnown: cached !== undefined };
  }
  if (!whole(usage.input_tokens) || cached === undefined || created === undefined) return null;
  const total = usage.input_tokens + read + write;
  return whole(total) ? { kind: 'native-components', total, input: usage.input_tokens,
    read, write, readKnown: cached !== undefined } : null;
}

export function ledgerInputTokens(usage) {
  const raw = usage?.prompt_tokens ?? usage?.input_tokens;
  if (usage?.prompt_tokens_details?.cached_tokens !== undefined && usage?.cache_read_input_tokens !== undefined
    && usage.prompt_tokens_details.cached_tokens !== usage.cache_read_input_tokens) return raw;
  const input = usage?.uncached_input_tokens, total = usage?.total_input_tokens;
  const read = usage?.cache_read_input_tokens ?? usage?.prompt_tokens_details?.cached_tokens ?? 0;
  const write = usage?.cache_creation_input_tokens ?? 0;
  const compatible = usage?.prompt_tokens !== undefined ? total === usage.prompt_tokens
    : total === raw || total === raw + read + write;
  return whole(input) && whole(total) && whole(read) && whole(write) && input + read + write === total && compatible
    ? input : raw;
}

export function annotatedApiUsage(usage) {
  return apiInputAccounting(usage) ? { ...compatibleUsageCounters(usage), ...usage } : usage;
}

export function compatibleUsageCounters(usage, subscription = false) {
  const measured = subscription ? null : apiInputAccounting(usage);
  return {
    input_tokens: usage.prompt_tokens ?? usage.input_tokens ?? 0,
    output_tokens: usage.completion_tokens ?? usage.output_tokens ?? 0,
    cache_read_input_tokens: measured?.read ?? usage.prompt_tokens_details?.cached_tokens ?? usage.cache_read_input_tokens ?? 0,
    cache_creation_input_tokens: measured?.write ?? usage.cache_creation_input_tokens ?? 0,
    ...(measured ? { uncached_input_tokens: measured.input, total_input_tokens: measured.total } : {}),
  };
}

export function apiPromptTextMetrics(messages) {
  if (!Array.isArray(messages)) return undefined;
  let current = -1, systemChars = 0, historyChars = 0, currentUserChars = 0, hasNonText = false;
  for (let index = messages.length - 1; index >= 0; index--) if (messages[index]?.role === 'user') { current = index; break; }
  const chars = content => {
    if (typeof content === 'string') return content.length;
    if (!Array.isArray(content)) { hasNonText = true; return 0; }
    return content.reduce((sum, part) => {
      if (part?.type === 'text' && typeof part.text === 'string') return sum + part.text.length;
      hasNonText = true; return sum;
    }, 0);
  };
  for (let index = 0; index < messages.length; index++) {
    const value = chars(messages[index]?.content);
    if (messages[index]?.role === 'system') systemChars += value;
    else if (index === current) currentUserChars += value;
    else historyChars += value;
  }
  return { messageCount: messages.length, systemChars, historyChars, currentUserChars,
    textChars: systemChars + historyChars + currentUserChars, hasNonText };
}

export function normalizeApiPromptTextMetrics(value) {
  const fields = ['messageCount', 'systemChars', 'historyChars', 'currentUserChars', 'textChars'];
  if (!value || !fields.every(field => whole(value[field])) || typeof value.hasNonText !== 'boolean'
    || value.textChars !== value.systemChars + value.historyChars + value.currentUserChars) return undefined;
  return { ...Object.fromEntries(fields.map(field => [field, value[field]])), hasNonText: value.hasNonText };
}
