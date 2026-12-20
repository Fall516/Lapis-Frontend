// DeepSeek OpenAI-format caching is automatic. Anthropic cache breakpoints and
// probe completions are unnecessary; preserve the actual prompt, not that wire
// annotation. Unknown proxy aliases retain the existing compatibility policy.
export function isDeepSeekConnection(connection) {
  const baseUrl = String(connection?.baseUrl || '');
  if (/:8787(?:\/|$)/.test(baseUrl)) return false;
  try {
    if (new URL(baseUrl).hostname.toLowerCase() === 'api.deepseek.com') return true;
  } catch { /* A named DeepSeek model can still identify a custom proxy. */ }
  return /^(?:[^/]+\/)*deepseek(?:$|[-_.:/]|\d)/i.test(String(connection?.model || '').trim());
}

export function isDeepSeekReasoningModel(model) {
  const id = String(model || '').trim().toLowerCase();
  if (!id.includes('deepseek')) return false;
  return /(?:^|[-_.:/])(?:reasoner|r1|r1\.5|reasoning|think|thinking|pro)(?:$|[-_.:/])/i.test(id)
    && !/(?:^|[-_.:/])chat(?:$|[-_.:/])/i.test(id);
}

/** DeepSeek reasoning spends part of max_tokens on hidden reasoning. */
export function deepSeekOutputTokenBudget(model, requested, floor = 4096) {
  const n = Number(requested);
  if (!isDeepSeekReasoningModel(model)) return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined;
  const minimum = Math.max(4096, Math.floor(Number(floor) || 4096));
  return Number.isFinite(n) && n > 0 ? Math.max(minimum, Math.floor(n)) : minimum;
}

function withoutCacheBreakpoint(content) {
  if (!Array.isArray(content)) return content;
  let changed = false;
  const parts = content.map((part) => {
    if (!part || typeof part !== 'object' || !Object.hasOwn(part, 'cache_control')) return part;
    const { cache_control: _cacheControl, ...rest } = part;
    changed = true;
    return rest;
  });
  // Old clients put otherwise plain text into Anthropic-style blocks. Concatenate
  // without adding/removing separators; preserve richer/multimodal blocks intact.
  if (parts.length && parts.every((part) => part?.type === 'text' && typeof part.text === 'string'
    && Object.keys(part).every((key) => key === 'type' || key === 'text'))) {
    return parts.map((part) => part.text).join('');
  }
  return changed ? parts : content;
}

export function deepSeekCacheMessages(messages, connection) {
  if (!isDeepSeekConnection(connection)) return messages;
  let changed = false;
  const result = messages.map((message) => {
    const content = withoutCacheBreakpoint(message.content);
    if (content === message.content) return message;
    changed = true;
    return { ...message, content };
  });
  return changed ? result : messages;
}

// Newer DeepSeek responses include both aliases; older/native responses expose
// only prompt_cache_hit_tokens. Fill the missing alias, never add cache hits to
// prompt_tokens or replace an explicit upstream cached_tokens value (even zero).
export function deepSeekCacheUsage(usage) {
  if (!usage || typeof usage !== 'object' || Array.isArray(usage)
    || usage.prompt_tokens_details?.cached_tokens != null
    || usage.prompt_cache_hit_tokens == null) return usage;
  const hit = Number(usage.prompt_cache_hit_tokens);
  if (!Number.isFinite(hit) || hit < 0) return usage;
  const details = usage.prompt_tokens_details;
  return {
    ...usage,
    prompt_tokens_details: {
      ...(details && typeof details === 'object' && !Array.isArray(details) ? details : {}),
      cached_tokens: hit,
    },
  };
}
