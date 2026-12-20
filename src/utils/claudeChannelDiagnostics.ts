// Claude 官方订阅通道故障分流（只读、零模型调用）。
// 这份判断只把已经收到的 HTTP/CLI 文案翻成人话，不改变发送、记忆或缓存路径。

export type ClaudeChannelCategory =
  | 'bridge'
  | 'static_ip'
  | 'proxy'
  | 'quota'
  | 'oauth_rate_limit'
  | 'token'
  | 'membership'
  | 'model_access'
  | 'model_unavailable'
  | 'invalid_argument'
  | 'execution_limit'
  | 'event_handler'
  | 'empty_output'
  | 'upstream'
  | 'timeout'
  | 'session_resume'
  | 'continuity'
  | 'unknown';

export interface ClaudeChannelDiagnostic {
  category: ClaudeChannelCategory;
  title: string;
  message: string;
  action: string;
  raw: string;
}

type DiagnoseInput = {
  message?: unknown;
  status?: number;
  model?: string;
  stage?: 'chat' | 'oauth' | 'quota' | 'bridge' | 'unknown';
  bridge?: { up?: boolean; claudeProxy?: boolean; claudeProxyRequired?: boolean };
};

function compactRaw(value: unknown): string {
  return String(value ?? '')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [已隐藏]')
    .replace(/(access_token|refresh_token|api[_-]?key|token)\s*[:=]\s*[^\s,;}]+/gi, '$1=[已隐藏]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

function make(category: ClaudeChannelCategory, title: string, message: string, action: string, raw: string): ClaudeChannelDiagnostic {
  return { category, title, message, action, raw };
}

function permissionDenied(raw: string, model: string): ClaudeChannelDiagnostic {
  const name = /^(?:claude-)?opus(?:$|-|\[)/.test(model) ? 'Opus' : 'Claude';
  return make('model_access', `${name} 请求权限被拒绝`, '官方拒绝了本次请求的访问权限；原窗口和记忆已保留，没有自动切换模型。', '核对当前账号、组织与所选模型的权限；这条拒绝本身不能证明会员到期。', raw);
}

// The bridge has already classified an explicit CLI failure envelope. Its
// category takes precedence over wrapper status, health snapshots and prose.
function classifiedFailure(kind: string, raw: string, model: string): ClaudeChannelDiagnostic {
  switch (kind) {
    case 'proxy':
      return make('proxy', 'Claude 代理连接暂时失败', '本次代理连接未完成，原窗口和记忆已保留；上游未知用量不按零计算。', '稍后发送新消息；保留失败反馈供核对线路，不要连续重发。', raw);
    case 'authentication':
      return make('token', 'Claude 登录已失效', '原窗口和记忆都保留着；这次不是包袱到线，也不是额度耗尽。', '在设置的「Claude 换号」入口重新授权；按页面要求先核验美国静态出口。换窗口、清缓存或重启桥接不能恢复登录。', raw);
    case 'permission-denied': return permissionDenied(raw, model);
    case 'model-unavailable':
      return make('model_unavailable', '所选 Claude 模型不可用', '官方无法识别或提供所选模型，尚不能确定是否与账号权限有关。', '核对所选模型标识与官方开放范围；保留原窗口，不自动切换模型。', raw);
    case 'invalid-argument':
      if (raw.includes('CLI 已明确报告上下文过长')) {
        return make('invalid_argument', 'Claude 上下文过长', 'CLI 报告所选模型无法接受本轮过长的上下文；原窗口和记忆已保留，未知用量不按零计算。', '核对你保存的模型及其上下文限制；程序保留模型选择和压缩门槛，不自动处理这条失败请求。', raw);
      }
      return make('invalid_argument', 'Claude 请求参数被拒绝', 'CLI 或官方拒绝了本次请求参数，这不等于账号没有模型权限。', '保留反馈，检查 CLI 与所选模型的参数兼容性；不要先换号或清除原窗口。', raw);
    case 'rate-limit':
      return make('quota', 'Claude 官方额度/短时限流', '官方返回了请求频率或用量限制，原窗口和记忆已保留。', '查看官方额度与恢复时间；不要连续发送或根据此错误换号。', raw);
    case 'overloaded':
      return make('upstream', 'Claude 官方服务暂时异常', '官方服务暂时繁忙或不可用，不能据此判断账号模型权限。', '稍后再试；无需换号或清除原窗口。', raw);
    case 'execution-limit':
      return make('execution_limit', 'Claude 本次执行达到限制', '本次执行达到 CLI 限制，回复尚未完成，不代表账号额度已经耗尽。', '保留反馈以核对执行限制；原窗口保留，上游未知用量不按零计算。', raw);
    case 'event-handler':
      return make('event_handler', 'Claude 回复处理失败', '桥接处理回复事件时失败，本次回复没有标记为完成。', '保留反馈供排查；不要把此错误当作账号或模型权限问题，也不要清除原窗口。', raw);
    case 'empty-output':
      return make('empty_output', 'Claude 未返回可用正文', '本次请求没有得到可用正文，尚不能确定原因或实际用量。', '保留原窗口和反馈；不要连续发送，也不要按零消耗计算。', raw);
    default:
      return make('unknown', 'Claude 通道异常', 'CLI 或官方未提供可确认的错误分类，不能据此判断账号或模型权限。', '保留这条反馈供排查；原窗口和记忆已保留，不要先清缓存或换号。', raw);
  }
}

/** 将 Claude 官方通道的失败分成“哪里坏了 + 下一步做什么”。 */
export function diagnoseClaudeChannel(input: DiagnoseInput): ClaudeChannelDiagnostic {
  const raw = compactRaw(input.message);
  const text = raw.toLowerCase();
  const status = Number(input.status || raw.match(/\bHTTP\s+(\d{3})\b/i)?.[1] || 0);
  const model = String(input.model || '').toLowerCase();
  const stage = input.stage || 'unknown';

  const failure = text.match(/(?:^|[\s\]:])claude-cli-failure:([a-z-]+):/);
  if (failure) return classifiedFailure(failure[1], raw, model);
  if (/(?:^|[\s\]:])claude-proxy-transient:/.test(text)) return classifiedFailure('proxy', raw, model);

  if (/claude-auth-required|authentication_failed/.test(text)) {
    return classifiedFailure('authentication', raw, model);
  }

  // Display diagnosis only: text cannot prove dispatch/charge state or grant a
  // retry. Explicit CLI/proxy/authentication envelopes above keep precedence.
  if (/^(?:\[桥接错误(?:·Claude\s*订阅)?\]\s*)?PGY_(?:CONTINUITY_PLANNED_REQUEST_UNCONFIRMED|PREPARATION_RECOVERY_UNCONFIRMED):\S/.test(raw)) {
    return make('continuity', '发送校验未确认', '这次发送的准备或原窗口校验没有得到确认，不能仅凭这条反馈判断是否已调用模型或扣费。', '保留原消息和这条完整反馈供排查；不要连续重发、清缓存或换号。', raw);
  }

  if (/角色原窗保险丝[：:]\s*(?:这个角色会话曾有原窗口，但当前映射缺失|当前角色原窗口映射无法唯一确认)/.test(raw)) {
    return make('session_resume', '原窗口映射暂不可用', '系统未找到当前选择对应的原窗口映射，已在模型调用前停止，本次没有新建窗口。', '保留这条错误供排查和恢复原窗口映射；这条错误不代表模型权限不足，也不应据此重启桥接或清除聊天。若决定另开窗口，请使用手动开新窗口。', raw);
  }

  // A broken response stream cannot tell us whether this message reached the model.
  // Accept legacy shutdown text and the provider’s HTTP 503 wrapper during rollout.
  const bridgeDisconnectText = raw.replace(/^(?:\[桥接错误(?:·Claude\s*订阅)?\]\s*)/, '')
    .replace(/^(?:中转站返回错误[^。]*HTTP 503[^。]*。原始信息：|HTTP 503\s+)(?:\{\s*"error"\s*:\s*\{\s*"message"\s*:\s*")?/, '');
  if (/^(?:与订阅桥接的连接中断|订阅桥接(?:刚自护重启|内存超限自重启|进程遇到内部错误))/.test(bridgeDisconnectText)) {
    const detail = bridgeDisconnectText.match(/技术细节：(.+)$/)?.[1] ?? '';
    return make('bridge', '桥接连接中断', '本条送达与用量暂未确认。', '先查看原消息状态。持续断开时，在「设置→系统体检」检查桥接。', detail);
  }

  if (input.bridge && input.bridge.up === false) {
    return make('bridge', '桥接故障', 'Claude 桥接服务没有响应，消息还没有送到官方。', '到「设置→系统体检」重启“Claude 桥接”；不要重试很多次。', raw);
  }
  if (input.bridge && input.bridge.claudeProxyRequired && input.bridge.claudeProxy === false) {
    return make('static_ip', '美国静态线路被保护性拦截', '服务器当前没有确认美国静态IP保险丝，Claude 请求已被拒绝，避免裸IP触发异地风控。', '先恢复服务器的 claude-proxy.env/桥接代理，确认出口是 203.0.113.10；线路恢复前不要换号或反复发送。', raw);
  }
  if (/static.?ip|static-ip fuse|claude proxy env|proxy.*(fuse|required|missing)|代理保险丝|静态.*(线路|出口|ip)|proxy connect aborted|http 407/.test(text)) {
    return make('static_ip', '美国静态线路被保护性拦截', '服务器没有确认指定美国静态线路，Claude 请求已被保护性拒绝，不会改走裸IP。', '先在系统体检确认桥接代理保险丝和出口 203.0.113.10；恢复前不要反复发送或换号。', raw);
  }

  if (/原会话这次恢复失败|原窗口此前恢复失败/.test(raw)) {
    return make('session_resume', '原窗口未完成回复', '原窗口已保留，这次没有自动换窗。没有完整回复也可能产生上游用量，不能按零消耗计算。', '可稍后在原窗口重试；需要换窗时点手动开新窗口。后台任务会等待恢复，不需要重启桥接。', raw);
  }

  // OAuth 的 429 是授权服务冷却，不等于账号 5 小时额度耗尽。
  if (stage === 'oauth' && (status === 429 || /rate.?limit|rate limited|too many requests|限流/.test(text))) {
    return make('oauth_rate_limit', '官方换号授权限流', '这是 OAuth 令牌交换被 Claude 官方暂时限流，不代表会员额度用完，也没有写入新凭证。', '等待官方冷却（建议至少 15 分钟），重新生成新的授权链接和 code#state；不要重复粘贴旧码。', raw);
  }

  const membership = /subscription.*(expired|inactive)|membership.*(expired|inactive)|billing.*(past.?due|required)|套餐|会员.*(到期|过期|暂停)|订阅.*(到期|过期|暂停)/.test(text);
  if (membership) {
    return make('membership', '会员/套餐状态异常', '官方登录请求已经到达，但会员、付款或组织权限可能到期、暂停或不再包含当前额度。', '到 Claude 官方账号页确认订阅、付款状态和组织权限；确认前不改动记忆缓存。', raw);
  }

  if (status === 401 || /invalid.?token|token.*(expired|invalid|revoked)|authentication.?error|unauthorized|not logged in|please run \/login|登录态|令牌.*(失效|过期|无效)|凭证/.test(text)) {
    return make('token', 'Claude 令牌/登录态失效', '服务器桥接还在，但官方不再接受这枚令牌；这不是额度不足。', '只走「Claude 换号」重新授权并让服务器验收；必须先通过美国静态IP核验，不能直接复制旧 token。', raw);
  }

  if (status === 402 || status === 429 || /credit balance|usage.?limit|quota|rate.?limit|too many requests|额度|用量上限|余额不足|限额/.test(text)) {
    return make('quota', 'Claude 官方额度/短时限流', '官方通道已收到请求，但当前 5 小时窗口、7 天窗口或短时请求限制不允许继续生成。', '先看主页额度卡的两个剩余百分比和刷新时间；等窗口恢复或降低后台活动。不要换号，也不要清聊天、记忆或缓存。', raw);
  }

  if (status === 529 || status >= 500 || /overloaded|service unavailable|bad gateway|upstream|官方服务|服务器繁忙/.test(text)) {
    return make('upstream', 'Claude 官方服务暂时异常', '桥接本身不一定坏，官方上游当前返回了服务错误或过载。', '稍后重试一次；如果连续出现，再看官方状态页。此类问题不会通过换号或清缓存解决。', raw);
  }

  if (/timeout|timed out|idle|没有新内容|超时|连接超时/.test(text)) {
    return make('timeout', '通道等待超时', '请求在等待官方回复时超时，暂时不能判断是额度还是令牌。', '先等几秒再发送一次；连续超时再跑系统体检，避免连续点击造成重复请求。', raw);
  }

  if (status === 403 || /permission[_ -]denied|\bforbidden\b|not available for (?:your|this|the) (?:plan|subscription|account)|plan.*(?:does not|not).*include|(?:do(?:es)? not have|don't have|no) access to (?:the )?(?:model|claude)|无权使用/.test(text)) {
    return permissionDenied(raw, model);
  }
  if (/model[_ -](?:not[_ -]found|not[_ -]available)|(?:unknown|unsupported|invalid) model\b|\bmodel\b.{0,100}\b(?:not found|unavailable|not available|does not exist|not supported)\b/.test(text)) {
    return classifiedFailure('model-unavailable', raw, model);
  }

  if (stage === 'bridge' || /bridge|cli.?bridge|8787|econnrefused|connection refused|spawn.*claude|claude process|桥接|子进程/.test(text)) {
    return make('bridge', '桥接故障', '服务器上的 Claude 桥接/CLI 没有正常接住请求。', '到「设置→系统体检」检查桥接和静态IP保险丝；必要时只重启 cli-bridge。', raw);
  }

  return make('unknown', 'Claude 通道异常', '已经收到异常，但现有信息不足以确认是额度、令牌、会员还是桥接。', '先跑一次「设置→系统体检」；把这条完整反馈保留给排查，不要先清缓存或换号。', raw);
}

/** 用于聊天气泡：保留原始错误的短尾巴，但先给出明确类别。 */
export function formatClaudeChannelError(input: DiagnoseInput): string {
  const d = diagnoseClaudeChannel(input);
  const raw = d.raw ? `\n原始信息：${d.raw}` : '';
  return `⚠️ ${d.title}\n${d.message}\n下一步：${d.action}${raw}`;
}
