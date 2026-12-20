import { formatClaudeReset, parseClaudeQuotaPayload } from '../../utils/claudeQuota.ts';
import { codexWindowLabel, formatCodexPercent, formatCodexReset, parseCodexQuotaPayload, type CodexQuotaWindow } from '../../utils/codexQuota.ts';
import { isClaudeOfficialModelId } from '../../utils/modelOwners.ts';
import { relayQuotaDisplay } from '../../utils/relayQuotaClient.ts';

export type RoomMemberQuotaDisplay = {
  remaining: string;
  /** 顶栏窄位摘要；详情抽屉仍显示完整 remaining。 */
  compactRemaining?: string;
  reset?: string;
  note?: string;
  warn?: boolean;
};

export const isGptSubscription = (model: string) => /^(gpt|codex|o[0-9])/i.test(model);

/** 顶栏只保留已核对的剩余比例，次数/token/余额仍在展开明细中。 */
export function compactRoomQuotaLabel(row: RoomMemberQuotaDisplay & { name: string }): string {
  const percent = row.compactRemaining?.match(/(?:^|\s)(\d+(?:\.\d+)?)%/);
  return `${row.name} ${percent ? `${percent[1]}%` : '暂无额度'}`;
}

export function formatRoomSubscriptionQuota(payload: any, model: string): RoomMemberQuotaDisplay {
  if (isGptSubscription(model)) {
    const quota = parseCodexQuotaPayload(payload);
    if (quota.state !== 'ready') {
      return {
        remaining: '剩余额度暂不可读',
        note: [quota.issueTitle, quota.issueDetail].filter(Boolean).join('：'),
      };
    }
    const windows = [quota.primary, quota.secondary].filter(Boolean) as CodexQuotaWindow[];
    return {
      remaining: windows.map((window) => `${codexWindowLabel(window.windowDurationMins)}剩 ${formatCodexPercent(window.remainPct)}`).join(' · '),
      compactRemaining: windows[0] ? `${codexWindowLabel(windows[0].windowDurationMins)}剩 ${formatCodexPercent(windows[0].remainPct)}` : undefined,
      reset: windows[0] ? `${codexWindowLabel(windows[0].windowDurationMins)} ${formatCodexReset(windows[0])}` : undefined,
      note: quota.staleMin ? `当前保留 ${quota.staleMin} 分钟前的最近有效额度。` : undefined,
      warn: windows.some((window) => window.remainPct <= 10),
    };
  }

  if (isClaudeOfficialModelId(model)) {
    const quota = parseClaudeQuotaPayload(payload);
    if (quota.state !== 'ready') {
      return {
        remaining: '剩余额度暂不可读',
        note: [quota.issueTitle, quota.issueDetail].filter(Boolean).join('：'),
      };
    }
    const five = quota.fiveHour.remainPct;
    const week = quota.sevenDay.remainPct;
    const bag = payload?.currentSession;
    const bagTokens = Math.max(0, Number(bag?.bagTokens) || 0);
    const bagText = bag
      ? bag.exists === false
        ? '包袱 0（群聊会话待首轮）'
        : `包袱 ${bagTokens >= 1000 ? `${(bagTokens / 1000).toFixed(bagTokens >= 10000 ? 0 : 1)}k` : bagTokens}`
      : '';
    return {
      remaining: [`周剩 ${week == null ? '—' : week}% · 5小时剩 ${five == null ? '—' : five}%`, bagText].filter(Boolean).join(' · '),
      compactRemaining: `5小时剩 ${five == null ? '—' : five}%`,
      reset: formatClaudeReset(quota.fiveHour, 'five'),
      note: [bagText ? '包袱只算该角色在本群的当前底层会话，不与其他成员或私聊合计；私聊记忆通过统一记忆和受控近况交接，不复制私聊全文。' : '', quota.staleMin ? `当前保留 ${quota.staleMin} 分钟前的最近有效额度。` : '', quota.busy ? '这个账号当前正在生成回复。' : ''].filter(Boolean).join(' ') || undefined,
      warn: (five != null && five <= 10) || (week != null && week <= 10),
    };
  }

  if (payload?.ok === false) {
    return {
      remaining: payload?.badge || '订阅额度暂不可用',
      reset: payload?.reset ? `约 ${payload.reset} 后重置` : undefined,
      note: payload?.hint || '当前线路没有返回可核对的剩余额度。',
      warn: true,
    };
  }
  return {
    remaining: '官方未提供剩余数值',
    note: payload?.hint || '订阅线路可用，但当前平台没有返回可核对的剩余额度。',
  };
}

export function formatRoomApiQuota(payload: any, billingMode?: 'token' | 'request'): RoomMemberQuotaDisplay {
  const display = relayQuotaDisplay(payload, billingMode);
  return { remaining: display.label, note: [display.sub, display.note, payload?.hint].filter(Boolean).join(' ') || undefined };
}
