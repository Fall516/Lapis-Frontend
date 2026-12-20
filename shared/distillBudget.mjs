import { officialWaitPlan, officialWaitBudget, OFFICIAL_WAIT_GRACE_MS } from './officialBridgeWait.mjs';
const officialLeaseMs = channel => officialWaitBudget(officialWaitPlan({ channel, background: true,
  protectedWindow: true, requiredCompact: channel === 'claude', claudeTextMs: 600_000, codexRunMs: 120_000 }))
  + OFFICIAL_WAIT_GRACE_MS + 180_000;
// Fallback caller waits stay unchanged. The lease covers the existing official
// processing plan so another owner cannot claim a still-running paid task.
export function distillBudget(claudeOfficial, gptOfficial = false) {
  return claudeOfficial
    ? { upstreamMs: 630_000, clientMs: 640_000, leaseMs: officialLeaseMs('claude') }
    : { upstreamMs: 90_000, clientMs: 90_000, leaseMs: gptOfficial ? officialLeaseMs('gpt') : 180_000 };
}
