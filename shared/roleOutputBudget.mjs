import { deepSeekOutputTokenBudget, isDeepSeekReasoningModel } from './deepseekCachePolicy.mjs';

export const STATELESS_CHAT_MAX_TOKENS = 4096;
export function roleOutputTokens({ presetMaxTokens, gameAssistant, model, hasPreset, stateful, statelessFallback = true }) {
  let value = typeof presetMaxTokens === 'number' && Number.isFinite(presetMaxTokens) ? presetMaxTokens : undefined;
  const reasoning = /(?:reasoner|reasoning|thinking|deepseek[\w.-]*(?:r1|pro)|^o[134](?:[-.]|$)|^gpt-5(?:[-.]|$)|^glm[\w.-]*(?:reason|think|5(?:[.-]|$)))/i.test(model || '');
  if (isDeepSeekReasoningModel(model) || gameAssistant && reasoning) {
    value = isDeepSeekReasoningModel(model) ? (deepSeekOutputTokenBudget(model, value) || 4096) : Math.max(value || 0, 4096);
  }
  if (value === undefined && statelessFallback && !stateful && (hasPreset || gameAssistant)) value = STATELESS_CHAT_MAX_TOKENS;
  return value;
}
export const outputBudgetBase = value => String(value || '').trim().replace(/\/chat\/completions\/?$/i, '').replace(/\/+$/, '').toLowerCase();
export function normalizeRoleOutputBudget(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || !Number.isSafeInteger(value.revision) || value.revision < 0) return null;
  if (value.target === null) return { revision: value.revision, target: null };
  const baseUrl = outputBudgetBase(value.baseUrl), model = String(value.model || '').trim().toLowerCase();
  if (!baseUrl || baseUrl.length > 2048 || !model || model.length > 160) return null;
  if (value.maxTokens !== undefined && (!Number.isSafeInteger(value.maxTokens) || value.maxTokens < 16 || value.maxTokens > 32000)) return null;
  return { revision: value.revision, baseUrl, model, ...(value.maxTokens === undefined ? {} : { maxTokens: value.maxTokens }) };
}
export function mergeRoleOutputBudget(previous, incoming) {
  const old = normalizeRoleOutputBudget(previous), next = normalizeRoleOutputBudget(incoming);
  if (!next) return old;
  return old && old.revision >= next.revision ? old : next;
}
/** Missing legacy authority omits the task's artificial cap. Known revocation
 * or a changed route never lends its setting to the old provider. */
export function roleOutputBudgetFields(transport) {
  if (transport.outputBudget === undefined) return {};
  const budget = normalizeRoleOutputBudget(transport.outputBudget);
  if (!budget || budget.target === null || budget.baseUrl !== outputBudgetBase(transport.baseUrl)
    || budget.model !== String(transport.model || '').trim().toLowerCase()) throw Error('role-output-budget-unavailable');
  if (/open\.bigmodel\.cn\/api\/coding\/paas\/v4/i.test(transport.baseUrl)) return {};
  return budget.maxTokens === undefined ? {} : { max_tokens: budget.maxTokens };
}
