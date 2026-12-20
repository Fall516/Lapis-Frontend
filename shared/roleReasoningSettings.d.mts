export type RoleReasoningSettings = {
  revision: number;
  apiThinkingEnabled: boolean;
  claudeEffort?: 'low' | 'medium' | 'high';
  gptEffort?: 'low' | 'medium' | 'high' | 'xhigh';
};
export const CLAUDE_REASONING_EFFORTS: readonly string[];
export const GPT_REASONING_EFFORTS: readonly string[];
export function normalizeRoleReasoningSettings(value: unknown): RoleReasoningSettings | null;
export function mergeRoleReasoningSettings(current: unknown, incoming: unknown): RoleReasoningSettings | null;
export function isSwitchableThinkingApi(baseUrl: string): boolean;
export function roleReasoningRequestOptions(baseUrl: string, model: string, settings: unknown): {
  reasoningEffort?: 'low' | 'medium' | 'high' | 'xhigh';
  thinking?: { type: 'enabled' | 'disabled' };
};
