export type ClaudeQuotaWindow = {
  remainPct: number | null;
  resetIn: string;
  resetAt: string;
};

export type ClaudeQuotaSnapshot = {
  state: 'ready' | 'unavailable';
  fiveHour: ClaudeQuotaWindow;
  sevenDay: ClaudeQuotaWindow;
  staleMin: number;
  busy: boolean;
  issueTitle: string;
  issueDetail: string;
  unavailableLabel?: string;
};

function percent(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Explicit missing credentials, distinct from setup-token's unreadable usage. */
export function claudeQuotaLoginIssue(payload: any) {
  if (payload?.claudeAuth?.method !== 'none') return null;
  return {
    text: 'Ⓒ登录待授权',
    sub: '请重新授权原账号',
    tip: '服务器未读取到 Claude 登录凭据，额度暂不可查。请在设置的「Claude 换号」入口重新授权原账号；原窗口和记忆保留。',
    warn: true,
  };
}

/** 只解释现有 /quota 数据，不发模型请求，也不推断会员到期。 */
export function parseClaudeQuotaPayload(payload: any): ClaudeQuotaSnapshot {
  const loginIssue = claudeQuotaLoginIssue(payload);
  if (loginIssue) {
    return { state: 'unavailable', fiveHour: { remainPct: null, resetIn: '', resetAt: '' },
      sevenDay: { remainPct: null, resetIn: '', resetAt: '' }, staleMin: 0, busy: false,
      issueTitle: loginIssue.text.replace(/^Ⓒ/, ''), issueDetail: loginIssue.tip, unavailableLabel: '登录待授权' };
  }
  // setup-token 可以聊天，但无法证明磁盘 OAuth 缓存属于同一账号。旧桥接在这个场景
  // 仍可能带回旧账号的 c5 数据，前端也必须拒绝渲染，直到安全部署完成。
  if (text(payload?.claudeAuth?.method).toLowerCase() === 'setup-token') {
    const unavailable: ClaudeQuotaWindow = { remainPct: null, resetIn: '', resetAt: '' };
    return {
      state: 'unavailable',
      fiveHour: unavailable,
      sevenDay: { ...unavailable },
      staleMin: 0,
      busy: false,
      issueTitle: '当前账号额度数据正在同步',
      issueDetail: '当前通道暂未返回同一账号的5小时和7天官方数据；旧账号缓存已自动隔离，页面会自动更新。',
    };
  }
  const quota = payload?.claude5h;
  const runtime = payload?.stats?.runtime;
  const fiveHour: ClaudeQuotaWindow = {
    remainPct: percent(quota?.remainPct),
    resetIn: text(quota?.resetIn),
    resetAt: text(quota?.resetAt),
  };
  const sevenDay: ClaudeQuotaWindow = {
    remainPct: percent(quota?.sevenDayRemainPct),
    resetIn: text(quota?.sevenDayResetIn),
    resetAt: text(quota?.sevenDayResetAt),
  };
  if (fiveHour.remainPct != null) {
    return {
      state: 'ready',
      fiveHour,
      sevenDay,
      staleMin: Math.max(0, Math.round(Number(quota?.staleMin) || 0)),
      busy: Number(runtime?.claudeRunning || 0) > 0 || Number(runtime?.claudeWaiting || 0) > 0,
      issueTitle: '',
      issueDetail: '',
    };
  }

  const step = text(payload?.usageDebug?.step).toLowerCase();
  const hint = text(payload?.hint).toLowerCase();
  if (payload?.claudeAuth?.method === 'setup-token' || (step === 'no-token' && payload?.claudeAuth?.loggedIn)) {
    return { state: 'unavailable', fiveHour, sevenDay, staleMin: 0, busy: false, issueTitle: '额度数据正在同步', issueDetail: '当前通道可以正常聊天；5小时和7天官方数据暂未返回，页面会自动更新。' };
  }
  if (!runtime) {
    return { state: 'unavailable', fiveHour, sevenDay, staleMin: 0, busy: false, issueTitle: '桥接没有返回状态', issueDetail: '先到“设置→系统体检”检查 Claude 桥接；不要连续点击发送。' };
  }
  if (runtime?.claudeProxyRequired && runtime?.claudeProxy === false || step.includes('proxy-fuse')) {
    return { state: 'unavailable', fiveHour, sevenDay, staleMin: 0, busy: false, issueTitle: '美国静态线路被保护性拦截', issueDetail: '额度查询没有裸连，先恢复静态IP保险丝；线路恢复前不要换号或发送。' };
  }
  if (step.includes('no-token') || /not logged in|unauthorized|token|login/.test(hint)) {
    return { state: 'unavailable', fiveHour, sevenDay, staleMin: 0, busy: false, issueTitle: 'Claude 令牌/登录态不可用', issueDetail: '这不是额度用完，也不能据此判断会员到期；请通过美国静态线路重新授权。' };
  }
  if (/rate.?limit|backoff/.test(step)) {
    return { state: 'unavailable', fiveHour, sevenDay, staleMin: 0, busy: false, issueTitle: '额度状态查询暂时限流', issueDetail: '这里只是只读额度查询在退避，不等于5小时或7天聊天额度已经用完；页面会自动再查。' };
  }
  return { state: 'unavailable', fiveHour, sevenDay, staleMin: 0, busy: false, issueTitle: 'Claude 额度暂时查不到', issueDetail: '不显示0%，也不推断会员到期；页面会自动更新，聊天报错会另行区分额度、令牌、套餐和桥接。' };
}

export function formatClaudeReset(window: ClaudeQuotaWindow, kind: 'five' | 'week'): string {
  if (window.resetIn) return `${window.resetIn}后刷新`;
  if (window.resetAt) {
    const remainingMs = new Date(window.resetAt).getTime() - Date.now();
    if (Number.isFinite(remainingMs) && remainingMs > 0) {
      const totalMinutes = Math.ceil(remainingMs / 60_000);
      const days = Math.floor(totalMinutes / (24 * 60));
      const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
      const minutes = totalMinutes % 60;
      const parts = [days ? `${days}天` : '', hours ? `${hours}小时` : '', minutes || (!days && !hours) ? `${minutes || 1}分` : ''].filter(Boolean);
      return `${parts.join('')}后刷新`;
    }
  }
  if (window.remainPct === 100 && kind === 'five') return '满额；首次使用后开始5小时窗口';
  return '官方暂未返回';
}
