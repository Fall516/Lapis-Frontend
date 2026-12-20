export const CLAUDE_REASONING_EFFORTS = Object.freeze(['low', 'medium', 'high']);
export const GPT_REASONING_EFFORTS = Object.freeze(['low', 'medium', 'high', 'xhigh']);

export function normalizeRoleReasoningSettings(value) {
  if (!value || typeof value !== 'object' || !Number.isSafeInteger(value.revision) || value.revision < 0
    || typeof value.apiThinkingEnabled !== 'boolean'
    || (value.claudeEffort !== undefined && !CLAUDE_REASONING_EFFORTS.includes(value.claudeEffort))
    || (value.gptEffort !== undefined && !GPT_REASONING_EFFORTS.includes(value.gptEffort))) return null;
  return { revision: value.revision, apiThinkingEnabled: value.apiThinkingEnabled,
    ...(value.claudeEffort ? { claudeEffort: value.claudeEffort } : {}),
    ...(value.gptEffort ? { gptEffort: value.gptEffort } : {}) };
}

export function mergeRoleReasoningSettings(current, incoming) {
  const prior = normalizeRoleReasoningSettings(current);
  const next = normalizeRoleReasoningSettings(incoming);
  return prior && prior.revision > 0 && (!next || prior.revision >= next.revision) ? prior : next || prior;
}

export function isSwitchableThinkingApi(baseUrl) {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host === 'bigmodel.cn' || host.endsWith('.bigmodel.cn') || host === 'z.ai' || host.endsWith('.z.ai');
  } catch { return false; }
}

export function roleReasoningRequestOptions(baseUrl, model, settings) {
  const saved = normalizeRoleReasoningSettings(settings);
  if (isSwitchableThinkingApi(baseUrl)) return { thinking: { type: saved?.apiThinkingEnabled === true ? 'enabled' : 'disabled' } };
  try {
    const url = new URL(baseUrl);
    if (url.port !== '8787' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return {};
  } catch { return {}; }
  const id = String(model || '').toLowerCase();
  const effort = /^(?:gpt|chatgpt|codex|o\d)/.test(id) ? saved?.gptEffort
    : /^(?:claude.*|default|best|fable|sonnet(?:\[1m\])?|haiku|opus(?:plan)?(?:\[1m\])?)$/.test(id) ? saved?.claudeEffort : undefined;
  return effort ? { reasoningEffort: effort } : {};
}
