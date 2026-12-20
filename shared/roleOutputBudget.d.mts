export type RoleOutputBudget = { revision: number; baseUrl: string; model: string; maxTokens?: number; target?: never }
  | { revision: number; target: null; baseUrl?: never; model?: never; maxTokens?: never };
export const STATELESS_CHAT_MAX_TOKENS: number;
export function roleOutputTokens(input: { presetMaxTokens?: unknown; gameAssistant?: boolean; model?: string; hasPreset?: boolean; stateful?: boolean; statelessFallback?: boolean }): number | undefined;
export function outputBudgetBase(value: unknown): string;
export function normalizeRoleOutputBudget(value: unknown): RoleOutputBudget | null;
export function mergeRoleOutputBudget(previous: unknown, incoming: unknown): RoleOutputBudget | null;
export function roleOutputBudgetFields(transport: { baseUrl: string; model: string; outputBudget?: unknown }): { max_tokens?: number };
