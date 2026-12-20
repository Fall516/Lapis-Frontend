export interface ApiInputAccounting {
  kind: 'openai-total' | 'native-components';
  total: number; input: number; read: number; write: number; readKnown: boolean;
}
export function apiInputAccounting(usage: unknown): ApiInputAccounting | null;
export function ledgerInputTokens(usage: any): number | undefined;
export function annotatedApiUsage(usage: any): any;
export function compatibleUsageCounters(usage: any, subscription?: boolean): {
  input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number;
  uncached_input_tokens?: number; total_input_tokens?: number;
};
export interface ApiPromptTextMetrics {
  messageCount: number; systemChars: number; historyChars: number; currentUserChars: number; textChars: number; hasNonText: boolean;
}
export function apiPromptTextMetrics(messages: unknown): ApiPromptTextMetrics | undefined;
export function normalizeApiPromptTextMetrics(value: unknown): ApiPromptTextMetrics | undefined;
