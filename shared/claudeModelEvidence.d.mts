export function claudeActualModel(value: unknown): string;
export function claudeRequestedModel(value: unknown): string;
export function settleClaudeModelEvidence(records: Map<string, any>, sessionId: string | null, requestedModel: unknown, actualModel: unknown, succeeded: boolean): {
  requestedModel?: string; actualModel?: string; actualModelSource?: string; actualModelEpoch?: symbol; previousActualModel?: string;
};
export function hasClaudeModelChangeEvidence(turn?: {
  kind?: string; status?: string; usageKnown?: boolean; usageComplete?: boolean;
  actualModel?: unknown; previousActualModel?: unknown; actualModelSource?: unknown;
}): boolean;
