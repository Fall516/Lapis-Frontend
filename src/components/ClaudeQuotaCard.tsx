import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { DEFAULT_CLAUDE_SUB_MODEL, useAppStore } from '../stores/appStore';
import { isClaudeOfficialModelId } from '../utils/modelOwners';
import { formatClaudeReset, parseClaudeQuotaPayload, type ClaudeQuotaSnapshot } from '../utils/claudeQuota';
import { clearClaudeQuotaWindowAudit, updateClaudeQuotaWindowAudit } from '../utils/claudeQuotaAudit';
import { fetchSubQuota, readSubQuotaCache } from '../utils/subQuotaClient';
import {
  calculateClaudeMembership,
  CLAUDE_MEMBERSHIP_CHANGE_EVENT,
  CLAUDE_MEMBERSHIP_START_KEY,
  currentChinaDateTimeInput,
  readClaudeMembershipStart,
} from '../utils/claudeMembership';

type Props = {
  variant?: 'glass' | 'page';
  className?: string;
  modelOverride?: string;
  baseUrl?: string;
  internalBridge?: boolean;
};

export function ClaudeQuotaCard({ variant = 'page', className = '', modelOverride, baseUrl, internalBridge = true }: Props) {
  const currentRole = useAppStore((s) => s.roles.find((role) => role.id === s.currentAiId));
  const model = modelOverride || (currentRole?.transportMode === 'A' && isClaudeOfficialModelId(currentRole.subModel)
    ? currentRole.subModel
    : DEFAULT_CLAUDE_SUB_MODEL);
  // 一三五四批：挂载先吃「上次读数」快照秒显（上游桥接一轮 1.6~5.2s，不再空等）；
  // 网络返回即对新。账户名不从快照水化——七九〇"setup-token 不复用 OAuth 名字"的
  // 身份纪律要求名字只跟本轮真实应答走；台账喂养（updateClaudeQuotaWindowAudit）
  // 同样只吃真实应答，快照绝不入台账。
  const [snapshot, setSnapshot] = useState<ClaudeQuotaSnapshot | null>(() => {
    const hit = readSubQuotaCache({ internalBridge, baseUrl, model });
    return hit ? parseClaudeQuotaPayload(hit.payload) : null;
  });
  const [refreshing, setRefreshing] = useState(false);
  const [accountName, setAccountName] = useState('');
  const [membershipStart, setMembershipStart] = useState(readClaudeMembershipStart);
  const [editingMembership, setEditingMembership] = useState(false);
  const membership = calculateClaudeMembership(membershipStart);
  const maxDateTime = currentChinaDateTimeInput();

  const saveMembershipStart = (value: string) => {
    setMembershipStart(value);
    if (value) window.localStorage.setItem(CLAUDE_MEMBERSHIP_START_KEY, value);
    else window.localStorage.removeItem(CLAUDE_MEMBERSHIP_START_KEY);
    window.dispatchEvent(new Event(CLAUDE_MEMBERSHIP_CHANGE_EVENT));
    if (value) setEditingMembership(false);
  };

  const refresh = useCallback(async (visible = true) => {
    if (visible) setRefreshing(true);
    try {
      // 一三五四批：统一客户端——与聊天角标/顶条的同体请求共享一次网络往返
      const payload = await fetchSubQuota({ internalBridge, baseUrl, model });
      const nextAccountName = typeof payload?.claudeAuth?.accountName === 'string' ? payload.claudeAuth.accountName.trim().slice(0, 48) : '';
      // 仅 OAuth 身份可显示账户摘要；setup-token 不复用上一轮或本机 OAuth 的名字。
      setAccountName(payload?.claudeAuth?.method === 'oauth' ? nextAccountName : '');
      const nextSnapshot = parseClaudeQuotaPayload(payload);
      setSnapshot(nextSnapshot);
      if (nextSnapshot.state === 'unavailable' && (payload?.claudeAuth?.method === 'setup-token' || payload?.claudeAuth?.method === 'none')) {
        clearClaudeQuotaWindowAudit();
      } else if (nextSnapshot.state === 'ready' && typeof payload?.claude5h?.remainPct === 'number') {
        // 七九〇批：主页不再显示"实账 …"行（用户点名删除），但台账喂养必须保留——
        // 聊天右上角徽章的"1%≈N条"实测样本有一半来自主页这条60秒轮询，砍掉调用会把实测饿死。
        updateClaudeQuotaWindowAudit({
          remainPct: payload.claude5h.remainPct,
          resetAt: payload.claude5h.resetAt,
          stats: payload?.stats,
          live: payload?.stats?.live,
        });
      }
    } catch {
      setAccountName('');
      setSnapshot(parseClaudeQuotaPayload(null));
    } finally {
      if (visible) setRefreshing(false);
    }
  }, [baseUrl, internalBridge, model]);

  useEffect(() => {
    void refresh(false);
    const pullVisible = () => { if (!document.hidden) void refresh(false); };
    const timer = window.setInterval(pullVisible, 60_000);
    document.addEventListener('visibilitychange', pullVisible);
    window.addEventListener('focus', pullVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', pullVisible);
      window.removeEventListener('focus', pullVisible);
    };
  }, [refresh]);

  const shell = variant === 'glass' ? 'glass-v4 rounded-[1.25rem]' : 'page-card';
  return (
    <section className={`${shell} ${className} relative px-2.5 py-2`} style={variant === 'page' ? { borderRadius: '8px' } : undefined}>
      <div className="quota-card-summary flex items-center justify-center gap-x-2 gap-y-1 flex-wrap px-4 text-center text-[9px] leading-none text-brown-light/65">
        <span className="font-medium text-accent">Claude</span>
        <span className="opacity-25">·</span>
        <span>账户 <b className="font-normal text-brown/75 dark:text-[#f2ead9]/75">{accountName || (snapshot ? '当前通道' : '读取中')}</b></span>
        <button
          type="button"
          onClick={() => setEditingMembership((value) => !value)}
          className="text-left hover:text-accent transition-colors"
          title="手动填写 Claude Pro 开通日"
        >
          会员 <b className="font-normal text-brown/75 dark:text-[#f2ead9]/75">{membership ? `还剩${membership.daysRemaining}天` : '点此填写'}</b>
        </button>
        <button onClick={() => void refresh()} className="absolute right-2.5 top-1.5 shrink-0 p-0.5 text-brown-light/45 hover:text-accent active:scale-95" title="刷新 Claude 状态">
          <RefreshCw size={10} className={refreshing ? 'animate-spin' : ''} />
        </button>
      </div>
      {/* 五八六批：两窗不再各占半张卡片，而是收拢成内容宽度、整体居中；
          5小时在左、7天在右的分隔关系与中缝分隔线保留。 */}
      <div className="quota-card-windows mt-2 flex items-stretch justify-center divide-x divide-accent/10 border-t border-accent/10 pt-2 text-[9px] leading-none text-brown-light/65">
        <QuotaWindow
          label="5小时额度"
          window={snapshot?.fiveHour}
          unavailable={snapshot?.state === 'unavailable'}
          unavailableLabel={snapshot?.unavailableLabel}
          low={snapshot?.fiveHour.remainPct != null && snapshot.fiveHour.remainPct <= 10}
          kind="five"
        />
        <QuotaWindow label="7天额度" window={snapshot?.sevenDay} unavailable={snapshot?.state === 'unavailable'} unavailableLabel={snapshot?.unavailableLabel} kind="week" />
      </div>
      {editingMembership && (
        <div className="quota-card-membership mt-1 flex items-center justify-center gap-1.5 text-center text-[8px] text-brown-light/50">
          <span className="shrink-0">大陆开通时间</span>
          <input
            type="datetime-local"
            value={membershipStart}
            max={maxDateTime}
            onChange={(event) => saveMembershipStart(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Escape') setEditingMembership(false); }}
            className="w-[9.75rem] max-w-[52vw] border-0 border-b border-brown-light/15 bg-transparent px-0.5 py-0.5 text-center text-[8px] text-brown-light/65 dark:text-[#f2ead9]/65 outline-none focus:border-accent/35"
          />
          {membershipStart && <button type="button" onClick={() => saveMembershipStart('')} className="shrink-0 text-brown-light/40 hover:text-rose-warm">清除</button>}
        </div>
      )}
      {snapshot?.state === 'unavailable' && (
        <div className="quota-card-issue mt-2 rounded-lg border border-accent/10 bg-accent/[0.035] px-2.5 py-1.5 text-center text-[8px] leading-relaxed text-brown-light/55">
          <b className="font-medium text-brown/70 dark:text-[#f2ead9]/70">{snapshot.issueTitle}</b>
          <span className="quota-card-issue-detail mt-0.5 block">{snapshot.issueDetail}</span>
        </div>
      )}
      {/* 七九〇批：按用户要求删掉"保留N分钟前的最近有效额度"提示（快照仍60秒自动刷新）；生成中提示保留 */}
      {snapshot?.state === 'ready' && snapshot.busy && (
        <div className="quota-card-status mt-1 text-center text-[8px] leading-relaxed text-brown-light/40">Claude 正在生成或排队</div>
      )}
      {!snapshot && <div className="quota-card-loading mt-1 text-center text-[8px] text-brown-light/45">正在读取官方状态…</div>}
    </section>
  );
}

function QuotaWindow({
  label,
  window,
  kind,
  unavailable = false,
  unavailableLabel,
  low = false,
  className = '',
}: {
  label: string;
  window?: ClaudeQuotaSnapshot['fiveHour'];
  kind: 'five' | 'week';
  unavailable?: boolean;
  unavailableLabel?: string;
  low?: boolean;
  className?: string;
}) {
  const value = window?.remainPct;
  return (
    <div className={`quota-window quota-window-${kind} min-w-0 text-center ${className}`}>
      <div className="flex items-baseline justify-center gap-1.5">
        <span>{label}</span>
        <b className={`font-medium ${low ? 'text-rose-warm' : 'text-brown/80 dark:text-[#f2ead9]/80'}`}>{typeof value === 'number' ? `${value}%` : '—'}</b>
      </div>
      <div className="mt-1 text-center text-[8px] leading-tight text-brown-light/45">{unavailableLabel || (unavailable ? '数据同步中' : window ? formatClaudeReset(window, kind) : '正在读取刷新时间…')}</div>
    </div>
  );
}
