export function distillBudget(claudeOfficial: boolean, gptOfficial?: boolean): {
  upstreamMs: number;
  clientMs: number;
  leaseMs: number;
};
