export type CodexQuotaWindow = {
  usedPct: number;
  remainPct: number;
  windowDurationMins: number | null;
  resetAt: string;
  resetIn: string;
};

export type CodexQuotaSnapshot = {
  state: 'ready' | 'unavailable';
  planType: string;
  primary: CodexQuotaWindow | null;
  secondary: CodexQuotaWindow | null;
  staleMin: number;
  issueTitle?: string;
  issueDetail?: string;
};

function quotaWindow(raw: any): CodexQuotaWindow | null {
  if (!raw || typeof raw.remainPct !== 'number' || !Number.isFinite(raw.remainPct)) return null;
  return {
    usedPct: typeof raw.usedPct === 'number' ? raw.usedPct : Math.max(0, 100 - raw.remainPct),
    remainPct: Math.min(100, Math.max(0, raw.remainPct)),
    windowDurationMins: typeof raw.windowDurationMins === 'number' ? raw.windowDurationMins : null,
    resetAt: typeof raw.resetAt === 'string' ? raw.resetAt : '',
    resetIn: typeof raw.resetIn === 'string' ? raw.resetIn : '',
  };
}
export function parseCodexQuotaPayload(payload: any): CodexQuotaSnapshot {
  const raw = payload?.codexQuota;
  const primary = quotaWindow(raw?.primary);
  const secondary = quotaWindow(raw?.secondary);
  if (primary || secondary) {
    return {
      state: 'ready',
      planType: typeof raw?.planType === 'string' ? raw.planType : '',
      primary,
      secondary,
      staleMin: typeof raw?.staleMin === 'number' ? Math.max(0, raw.staleMin) : 0,
    };
  }
  return {
    state: 'unavailable',
    planType: '', primary: null, secondary: null, staleMin: 0,
    issueTitle: 'GPT额度暂不可读',
    issueDetail: payload?.ok === false
      ? (payload?.hint || '官方当前判定额度受限')
      : '没有拿到官方窗口；这不代表额度用完，稍后会自动再查',
  };
}

export function codexWindowLabel(minutes: number | null): string {
  if (!minutes) return '额度';
  if (minutes === 10080) return '7天';
  if (minutes === 300) return '5小时';
  if (minutes % 1440 === 0) return `${minutes / 1440}天`;
  if (minutes % 60 === 0) return `${minutes / 60}小时`;
  return `${minutes}分钟`;
}

export function formatCodexPercent(value: number): string {
  return Number.isInteger(value) ? `${value}%` : `${value.toFixed(1)}%`;
}

export function formatCodexReset(window: CodexQuotaWindow): string {
  if (window.resetIn) return `${window.resetIn}后刷新`;
  if (window.resetAt) {
    const at = new Date(window.resetAt).getTime();
    if (Number.isFinite(at) && at > Date.now()) {
      const mins = Math.max(1, Math.ceil((at - Date.now()) / 60000));
      if (mins < 60) return `${mins}分钟后刷新`;
      const hours = Math.ceil(mins / 60);
      return `${hours}小时后刷新`;
    }
  }
  return window.remainPct >= 100 ? '满额' : '刷新时间待查';
}
