import type { CodexQuotaWindow } from './codexQuota';

const KEY = 'xy_gpt_40_turn_quota_audit_v1';

type StoredAudit = {
  resetAt: string;
  baseTurns: number;
  baseUsedPct: number;
  last?: { turns: number; usedPct: number; per40Pct: number; at: number };
};

export type GptQuotaEfficiencyAudit = {
  progress: number;
  last?: StoredAudit['last'];
};

function readAudit(): StoredAudit | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(KEY) || 'null');
    return parsed && typeof parsed.baseTurns === 'number' && typeof parsed.baseUsedPct === 'number' ? parsed : null;
  } catch { return null; }
}

function writeAudit(value: StoredAudit): void {
  try { window.localStorage.setItem(KEY, JSON.stringify(value)); } catch { /* 私密模式写不了也不影响聊天 */ }
}

/**
 * Use only the official seven-day snapshot and bridge-persisted successful chat
 * count. This adds no model call: the existing quota badge already reads both.
 */
export function updateGptQuotaEfficiencyAudit(chatTurns: number, week: CodexQuotaWindow): GptQuotaEfficiencyAudit {
  const turns = Math.max(0, Math.floor(Number(chatTurns) || 0));
  const resetAt = String(week.resetAt || '');
  let audit = readAudit();
  if (!audit || (audit.resetAt && resetAt && audit.resetAt !== resetAt) || turns < audit.baseTurns || week.usedPct < audit.baseUsedPct) {
    audit = { resetAt, baseTurns: turns, baseUsedPct: week.usedPct, last: audit?.last };
    writeAudit(audit);
    return { progress: 0, last: audit.last };
  }

  const deltaTurns = turns - audit.baseTurns;
  if (deltaTurns >= 40) {
    const usedPct = Math.max(0, week.usedPct - audit.baseUsedPct);
    audit.last = {
      turns: deltaTurns,
      usedPct,
      per40Pct: deltaTurns > 0 ? usedPct * 40 / deltaTurns : usedPct,
      at: Date.now(),
    };
    audit.baseTurns = turns;
    audit.baseUsedPct = week.usedPct;
    audit.resetAt = resetAt;
    writeAudit(audit);
    return { progress: 0, last: audit.last };
  }

  return { progress: deltaTurns, last: audit.last };
}

export function formatGptQuotaEfficiencyAudit(audit: GptQuotaEfficiencyAudit): string {
  if (!audit.last) return `40条周额度目标核对 ${audit.progress}/40`;
  const pct = audit.last.per40Pct;
  const shown = Number.isInteger(pct) ? String(pct) : pct.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return `40条周额度实账：约 ${shown}%（下一组 ${audit.progress}/40）`;
}

// ——第七二〇批·GPT徽章一致性——
// 下面全部是对既有40条实账的只读换算：绝不写 xy_gpt_40_turn_quota_audit_v1，
// 也绝不编造基准——Claude 有用户锚定的"约5条≈1%"，GPT 没有，所以无实测时只报核对进度。

export type GptChatCapacityEstimate = {
  perPctChats: number;
  total: number;
  per40Pct: number;
};

function measuredPer40Pct(audit: GptQuotaEfficiencyAudit | undefined): number | undefined {
  const per40 = audit?.last?.per40Pct;
  return per40 != null && per40 > 0 ? per40 : undefined;
}

export function formatGptQuotaCompactEfficiency(audit: GptQuotaEfficiencyAudit | undefined): string {
  if (!audit) return '';
  const per40 = measuredPer40Pct(audit);
  if (per40 != null) {
    const perPct = 40 / per40;
    const value = perPct < 10 ? perPct.toFixed(1).replace(/\.0$/, '') : String(Math.round(perPct));
    return `周1%≈${value}条`;
  }
  if (audit.last) return `40条实账≈0% · 下一组 ${audit.progress}/40`;
  return `实账核对中 ${audit.progress}/40`;
}

export function estimateGptRemainingChats(
  audit: GptQuotaEfficiencyAudit | undefined,
  weekRemainPct: number | undefined,
): GptChatCapacityEstimate | undefined {
  const per40 = measuredPer40Pct(audit);
  if (per40 == null) return undefined;
  if (typeof weekRemainPct !== 'number' || !(weekRemainPct > 0)) return undefined;
  const perPctChats = 40 / per40;
  return { perPctChats, total: Math.round(weekRemainPct * perPctChats), per40Pct: per40 };
}
