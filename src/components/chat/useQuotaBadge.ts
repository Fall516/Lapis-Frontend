// 顶栏额度徽章的取数逻辑（2026-07-10 从 ChatWindow 抽出，行为逐字不变——候选⑦轻拆分）：
// 订阅角色 → 桥接 /quota（Claude 官方给真实5小时窗口剩余%+倒计时）；中转站角色 → /api/relay-quota 查真余额。
// 每60秒自动刷新(不闪占位)；showStreaming 进依赖=回复一结束立刻再查(桥接回合结束会作废缓存)，数字紧跟真实消耗。
import { useEffect, useRef, useState } from 'react';
import { DEFAULT_CLAUDE_SUB_MODEL, type Role } from '../../stores/appStore';
import { clearClaudeQuotaWindowAudit, formatClaudeLiveQuotaAudit, formatClaudeQuotaCompactEfficiency, updateClaudeQuotaWindowAudit, type ClaudeQuotaAuditView } from '../../utils/claudeQuotaAudit';
import { rotationAgeLabel, rotationLedgerRequest, saveRotationAudit } from '../../utils/rotationAudit';
import { isClaudeOfficialModelId } from '../../utils/modelOwners';
import { isGptSubscriptionModel } from '../../utils/roleChannelSwitch';
import { codexWindowLabel, formatCodexPercent, formatCodexReset, parseCodexQuotaPayload, type CodexQuotaWindow } from '../../utils/codexQuota';
import { estimateGptRemainingChats, formatGptQuotaCompactEfficiency, formatGptQuotaEfficiencyAudit, updateGptQuotaEfficiencyAudit, type GptChatCapacityEstimate, type GptQuotaEfficiencyAudit } from '../../utils/gptQuotaEfficiency';
import { parseClaudeDailyUsage, type ClaudeDailyUsageView } from '../../utils/claudeDailyUsage';
import { fetchSubQuota } from '../../utils/subQuotaClient';
import { claudeQuotaLoginIssue } from '../../utils/claudeQuota';
import { fetchRelayQuota, readRelayQuotaCache, relayQuotaDisplay } from '../../utils/relayQuotaClient';
import { beginClaudeMeasurement, fetchClaudeMeasurementBoundary, isStaleClaudeMeasurementResponse, measurementEstimate, measurementRetryAt, readClaudeMeasurement, readClaudeMeasurementWithRetry, saveClaudeMeasurement, type ClaudeQuotaMeasurement, type MeasurementPayload } from '../../utils/claudeQuotaMeasurement';
import { recoverClaudeMeasurement as advanceClaudeMeasurement, restartRequestedMeasurementScope } from '../../utils/claudeQuotaMeasurementRecovery';
import { measurementDiagnosticEvent } from '../../utils/claudeQuotaMeasurementDiagnostics';
import { reportQuotaMeasurementDiagnostic } from '../../utils/clientErrorReport';
import { resolveClaudeMeasurementScope } from '../../utils/claudeQuotaMeasurementScope';
import { measurementPendingDisplay } from '../../utils/claudeQuotaMeasurementDisplay';
import { measurementReadFailurePayload } from '../../utils/claudeQuotaMeasurementReadEvidence';
import { manualCompactFailureNotice } from '../../utils/manualCompactFeedback';
import { beginManualCompactTask, observeManualCompact, publishManualCompactTask, stopManualCompactObservation } from '../../utils/manualCompactTask';
import { activeClaudeRotationProfileName, resolveClaudeRotationProfile } from '../../utils/claudeRotationProfiles';
import { isGameAssistantRole } from '../../utils/gameAssistant';

const reportedZeroMeasurements = new Set<string>();
function saveObservedMeasurement(value: ClaudeQuotaMeasurement, payload?: MeasurementPayload) {
  const previous = readClaudeMeasurement(value.scope);
  const saved = saveClaudeMeasurement(value);
  const event = measurementDiagnosticEvent(previous, saved, payload);
  if (event && (event !== 'zero-after-success' || !reportedZeroMeasurements.has(saved.id))) {
    if (event === 'zero-after-success') {
      reportedZeroMeasurements.add(saved.id);
      if (reportedZeroMeasurements.size > 16) reportedZeroMeasurements.delete(reportedZeroMeasurements.values().next().value!);
    }
    reportQuotaMeasurementDiagnostic(event, saved, payload);
  }
  return saved;
}

// 七二〇批：GPT徽章点开面板的结构化视图（与 Claude 的 claudeAudit 面板对齐，纯显示层）。
export type GptQuotaPanelView = {
  planType: string;
  staleMin: number;
  windows: Array<{ label: string; remainText: string; resetText: string }>;
  weekRemainPct: number | null;
  resume: number;
  full: number;
  cacheRate: number | null;
  recentBreakdown: string;
  audit?: GptQuotaEfficiencyAudit;
  capacity?: GptChatCapacityEstimate;
};

export interface QuotaBadge {
  kind: 'sub' | 'api' | 'none';
  text: string;
  sub?: string;
  reset?: string;
  tip?: string;
  warn?: boolean;
  busy?: boolean;
  refreshing?: boolean;
  refresh?: () => void;
  /** 采集接下来的三条成功聊天；暖聊估算单独按原口径，不清原始账或官方百分比观测账。 */
  resetMeasurement?: () => void;
  measurement?: ClaudeQuotaMeasurement;
  measurementNotice?: string;
  retryMeasurement?: () => void;
  compactEfficiency?: string;
  claudeAudit?: ClaudeQuotaAuditView;
  claudeDaily?: ClaudeDailyUsageView;
  gptQuota?: GptQuotaPanelView;
  /** 当前角色当前底层窗口的上一模型轮输入足迹；只做显示，不参与换血判定。 */
  currentWindowBurden?: {
    tokens: number;
    rounds: number;
    pendingFirstTurn: boolean;
    /** 同窗整理完成后、首个真实 usage 落账前：tokens 是整理前旧值，禁止当当前包袱显示 */
    postCompactPending?: boolean;
    /** 桥接给出的整理后预估包袱（currentSession.compactProjectedBag；手动路径的 decision
        字面量没有 projectedBag——cli-bridge/server.mjs:4545，恒为 0；自动路径会写） */
    projectedTokens?: number;
    /** 压缩完成回执捎回的整理后实测包袱（post-compact usage；手动观察期拿到时填入） */
    measuredTokens?: number;
  };
  /** 明确确认后的手动压缩；请求只携带当前窗口身份。 */
  manualCompact?: (confirmedScope?: string) => void;
  manualCompactConfirmationScope?: string;
  manualCompactBusy?: boolean;
  manualCompactNotice?: string;
}

export function useQuotaBadge(args: {
  inRoom: boolean;
  currentAiId: string;
  currentRole: Role | undefined;
  apiConnections: Array<{ id: string; baseUrl?: string; apiKey?: string; model?: string; kind?: string; billingMode?: 'token' | 'request' }>;
  subscriptionService: { baseUrl?: string };
  showStreaming: boolean;
  conversationKey?: string;
}): QuotaBadge {
  const { inRoom, currentAiId, currentRole, apiConnections, subscriptionService, showStreaming, conversationKey } = args;
  const [quota, setQuota] = useState<QuotaBadge>({ kind: 'none', text: '' });
  const quotaAiRef = useRef('');
  const quotaConversationRef = useRef('');
  const quotaConversationReadyRef = useRef('');
  // 一六一批·治"额度动不动就不显示"：记住每个角色上一次查到的好数值，
  // 上游偶尔不回数据时先亮旧值+标注刷新中，不再直接退化成光秃秃的"订阅"两个字。
  const lastGoodRef = useRef<Record<string, { q: QuotaBadge; at: number }>>({});
  const [tick, setTick] = useState(0);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [manualCompactBusy, setManualCompactBusy] = useState(false);
  const [manualCompactNotice, setManualCompactNotice] = useState('');
  const manualCompactScopeRef = useRef({ scope: '', sequence: 0, pending: false });
  const manualCompactAbortRef = useRef<AbortController | null>(null);
  // 同窗压缩完成回执捎回的实测包袱：scope 绑定本窗口身份，只在 postCompactPending
  // 窗口期内顶进包袱格；下一条真实 usage 落账后该值自然退场（pending 转 false）。
  const postCompactMeasuredRef = useRef<{ scope: string; tokens: number; compactAt?: number } | null>(null);
  const displayConn = currentRole?.transportMode === 'B'
    ? apiConnections.find((connection) => connection.id === currentRole.connectionId)
    : undefined;
  const displayModel = currentRole
    ? ((currentRole.transportMode === 'A' ? currentRole.subModel : (currentRole.model || displayConn?.model)) || DEFAULT_CLAUDE_SUB_MODEL)
    : '';
  const displayIsSub = currentRole?.transportMode === 'A'
    || !!(displayConn && (displayConn.kind === 'subscription' || /:8787(\/|$)/.test(displayConn.baseUrl || '')));
  const displayBase = currentRole?.transportMode === 'A' ? subscriptionService.baseUrl : displayConn?.baseUrl;
  const measurementScope = JSON.stringify([currentAiId, conversationKey || '', currentRole?.transportMode,
    currentRole?.transportMode === 'A' ? undefined : currentRole?.connectionId, displayModel,
    displayIsSub ? 'sub' : 'api', currentRole?.transportMode === 'A' ? 'internal-bridge' : displayBase]);
  const [measurement, setMeasurement] = useState<ClaudeQuotaMeasurement | undefined>(() => readClaudeMeasurement(measurementScope));
  const manualCompactSupported = !!conversationKey && (isClaudeOfficialModelId(displayModel) || isGptSubscriptionModel(displayModel))
    && displayIsSub && (currentRole?.transportMode === 'A' || /:8787(\/|$)/.test(displayBase || ''));
  // 1107 游戏档 UI 诚实（主控第 40 条裁定 (2)，只加说明不改逻辑）：这里的档名只参与本地「手动压缩作用域」
  // 身份串（陈旧回执拒绝 / 确认作用域），不显示任何门槛数字，也不进请求体——下方 /api/sub-compact 只带
  // model / conversationKey / internalBridge / resumeInterrupted，服务端 index.ts 再只转发 model / conversationKey /
  // resumeInterrupted。桥接手动压缩读的是服务端正本有效档（cli-bridge/server.mjs readPolicy：
  // authority.roles[roleId].rotation.profile + claudeRequiredContextRuntime.inspect(key).compact；
  // claudeRoleContextRuntime.mjs readRoleContextAuthority：rotationProfiles[rotation.profile]），从不按 game 档。
  // 本地作用域身份保留原 normal-game 切换隔离（manualCompactScope1004）：它是陈旧回执围栏，
  // 不代表请求按 game 档压缩；后继修改仍须同时核作用域与服务端有效档。
  const manualCompactProfileName = isGameAssistantRole(currentRole) ? 'game' : activeClaudeRotationProfileName(currentRole || {});
  const manualCompactProfile = currentRole ? resolveClaudeRotationProfile(currentRole, manualCompactProfileName) : undefined;
  const manualCompactIdentity = JSON.stringify([measurementScope, inRoom, manualCompactProfileName,
    manualCompactProfile?.revision, manualCompactProfile?.sessionCompactOff, manualCompactProfile?.sessionCompactTokens]);
  // Render invalidation also rejects an old A reply after switching A -> B -> A.
  if (manualCompactScopeRef.current.scope !== manualCompactIdentity) {
    manualCompactScopeRef.current = { scope: manualCompactIdentity, sequence: manualCompactScopeRef.current.sequence + 1, pending: false };
  }
  useEffect(() => {
    setManualCompactBusy(false);
    setManualCompactNotice('');
    return () => { manualCompactScopeRef.current.sequence++; manualCompactScopeRef.current.pending = false;
      manualCompactAbortRef.current?.abort(); stopManualCompactObservation(manualCompactIdentity); };
  }, [manualCompactIdentity]);
  const [measurementNotice, setMeasurementNotice] = useState<string | undefined>(() => resolveClaudeMeasurementScope(measurementScope).notice);
  const measurementScopeRef = useRef(measurementScope);
  const measurementReadRef = useRef(0);
  const automaticRetryRef = useRef(0);
  measurementScopeRef.current = measurementScope;
  useEffect(() => {
    const resolution = resolveClaudeMeasurementScope(measurementScope);
    const restored = resolution.measurement;
    setMeasurementNotice(resolution.notice);
    setMeasurement(restored);
    if (restored?.status === 'starting') readMeasurement(restored);
    return () => { measurementReadRef.current++; };
  }, [measurementScope]);

  useEffect(() => {
    if (!measurement || measurement.scope !== measurementScope || inRoom
      || (!measurement.error && measurement.status !== 'interrupted')) {
      automaticRetryRef.current = 0;
      return;
    }
    // Only an already-requested measurement is retried. Pause offline/hidden;
    // existing visibility and online events pick it up without a model call.
    const delay = Math.max(Math.min(60000, 20000 * (1 + automaticRetryRef.current++)),
      Math.min(600000, (measurement.nextReadAfter || 0) - Date.now()));
    const timer = setTimeout(() => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) setTick(value => value + 1);
    }, delay);
    return () => clearTimeout(timer);
  }, [measurement, measurementScope, inRoom]);

  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 60000);
    // 一二八批·"额度显示不灵敏"：切回前台立即重查一次（后台时定时器被浏览器冻结，
    // 回来要干等下一个60秒周期——正是用户感觉"更新迟钝"的主因之一）。
    const onVis = () => { if (document.visibilityState === 'visible') setTick((t) => t + 1); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', onVis);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('online', onVis);
    };
  }, []);

  useEffect(() => {
    if (inRoom || !currentRole) { setQuota({ kind: 'none', text: '' }); return; }
    const conn = displayConn;
    const isSub = displayIsSub;
    // 只在切换角色时显示"查询中…"占位；每分钟自动刷新(tick)时不闪占位，让旧值平滑更新成新值(倒计时往下走)。
    const roleChanged = quotaAiRef.current !== currentAiId;
    const conversationChanged = quotaConversationRef.current !== (conversationKey || '');
    quotaAiRef.current = currentAiId;
    quotaConversationRef.current = conversationKey || '';
    let cancelled = false;
    if (isSub) {
      // #48：订阅角色显示真实额度状态（额度正常 / 用尽·X后重置，实时倒计时），从桥接 /quota 取，而非写死"不按量"。
      const subBase = displayBase;
      // 一二八批：纯CLIname(没选订阅模型)以前不带 model 去查 → 桥接回不了 claude5h，徽章只显示"订阅"两个字
      // ——这就是"额度显示不灵敏/没数"的另一半真相。没有 subModel 时默认按 Claude 官方查（CLI本来就是Claude）。
      const subModel = displayModel;
      const ledgerReq = rotationLedgerRequest(currentRole, apiConnections, subscriptionService.baseUrl || '');
      const isGpt = /^(gpt|codex|o[0-9])/i.test(subModel); // GPT订阅：桥接通过Codex官方app-server读取真实额度窗口（四九六批）
      const isClaude = !isGpt && isClaudeOfficialModelId(subModel);
      const useInternalBridge = currentRole.transportMode === 'A' || /:8787(\/|$)/.test(subBase || '');
      if (!subBase && !useInternalBridge) { setQuota({ kind: 'sub', text: isClaude ? 'Ⓒ用量查询中…' : '订阅·不按量' }); return; }
      const measurementAtReadStart = readClaudeMeasurement(measurementScope);
      const establishingMeasurement = isClaude && measurementAtReadStart?.status === 'starting';
      const stickyFallback = (error?: unknown) => {
        const active = readClaudeMeasurement(measurementScope);
        if (isClaude && active && active.id === measurementAtReadStart?.id
          && active.checkedAt <= measurementAtReadStart.checkedAt) setMeasurement(saveObservedMeasurement({ ...active,
          error: '实账读取自动重试后仍未成功，进度已保留；稍后会自动补读，也可点“重试读取”。', nextReadAfter: measurementRetryAt(error) }, measurementReadFailurePayload(error)));
        if (isClaude && (conversationChanged || quotaConversationReadyRef.current !== (conversationKey || ''))) {
          const previous = lastGoodRef.current[currentAiId]?.q;
          const previousFiveHourPct = Number(previous?.text.match(/5h(\d+)%/)?.[1]);
          setQuota(previous ? {
            kind: previous.kind, text: previous.text, sub: '最近一次账号额度 · 新窗口首轮尚未同步', reset: previous.reset,
            tip: '当前只保留最近一次账号额度；上一窗口的包袱、冷缓存和异常提示没有带进新窗口。',
            warn: Number.isFinite(previousFiveHourPct) && previousFiveHourPct <= 10,
            claudeDaily: previous.claudeDaily,
            currentWindowBurden: { tokens: 0, rounds: 0, pendingFirstTurn: true },
          } : { kind: 'sub', text: '额度同步中…', sub: '新窗口尚未取得首轮额度', currentWindowBurden: { tokens: 0, rounds: 0, pendingFirstTurn: true } });
          return;
        }
        const lg = lastGoodRef.current[currentAiId];
        if (lg && Date.now() - lg.at < 30 * 60000) setQuota({ ...lg.q, tip: `${lg.q.tip || ''}｜新查询暂时繁忙，当前保留最近一次可用额度，稍后自动更新`.replace(/^｜/, '') });
        else setQuota({
          kind: 'sub',
          text: isGpt ? 'Ⓖ状态待查' : 'Ⓒ状态待查',
          sub: '（点开看说明）',
          tip: '当前没有读到官方额度。这不等于额度用完，也不能据此判断会员到期；聊天失败时会进一步区分桥接、静态线路、令牌、额度和模型权限。可到「设置→系统体检」检查。',
          warn: true,
        });
      };
      if (roleChanged || conversationChanged) setQuota({
        kind: 'sub',
        text: '额度查询中…',
        ...(isClaude && conversationKey
          ? { currentWindowBurden: { tokens: 0, rounds: 0, pendingFirstTurn: true } }
          : {}),
      });
      // 一三五四批：统一客户端去重——开机同秒主页额度卡也在拉同体请求，共享一次桥接往返
      const quotaBody = { baseUrl: subBase, model: subModel, internalBridge: useInternalBridge, ...(isClaude && conversationKey ? { conversationKey } : {}) };
      const readQuota = () => establishingMeasurement ? fetchClaudeMeasurementBoundary(quotaBody) : fetchSubQuota(quotaBody);
      (isClaude && measurementAtReadStart
        ? readClaudeMeasurementWithRetry(readQuota, () => !cancelled && readClaudeMeasurement(measurementScope)?.id === measurementAtReadStart.id)
        : readQuota())
        .then((j) => {
          if (cancelled) return;
          if (isClaude) {
            const resolution = resolveClaudeMeasurementScope(measurementScope, j, true);
            setMeasurementNotice(resolution.notice);
            if (resolution.recovered && resolution.measurement) setMeasurement(saveObservedMeasurement(resolution.measurement, j));
            if (!resolution.measurement && !resolution.notice) {
              const restarted = restartRequestedMeasurementScope(measurementScope, j);
              if (restarted) setMeasurement(saveObservedMeasurement(restarted, j));
            }
          }
          const measurementBeforeResponse = readClaudeMeasurement(measurementScope);
          if (isClaude && measurementBeforeResponse && isStaleClaudeMeasurementResponse(measurementBeforeResponse, j, establishingMeasurement)) return;
          if (ledgerReq) saveRotationAudit(currentAiId, j);
          // 顶栏两行：第一行主标签(正常字号)，第二行重置时间(小字)；完整说明放 tip。避免一大坨长文案撑高顶栏。
          // Claude 官方订阅：桥接给了真实的"5小时窗口剩余% + 多久后刷新"→ 直接一行显示（比"正常/不足"两态精确）。
          const c5 = j?.claude5h;
          if (isClaude && j?.claudeAuth?.method !== 'setup-token' && j?.claudeAuth?.method !== 'none'
            && readClaudeMeasurement(measurementScope) && !Number.isFinite(c5?.remainPct)) { stickyFallback(); return; }
          const setupTokenUnreadable = isClaude && (j?.claudeAuth?.method === 'setup-token' || j?.claudeAuth?.method === 'none');
          if (setupTokenUnreadable) {
            const active = readClaudeMeasurement(measurementScope);
            if (active) setMeasurement(saveObservedMeasurement(advanceClaudeMeasurement(active, j), j));
            // 旧桥接可能还会带回 OAuth 缓存；身份不一致时不能继续把它留在聊天顶栏。
            delete lastGoodRef.current[currentAiId];
            clearClaudeQuotaWindowAudit();
            setQuota({
              kind: 'sub',
              text: 'Ⓒ额度同步中',
              sub: '5小时/7天暂未返回',
              tip: '当前通道暂未返回同一账号的官方额度；旧账号缓存已自动隔离，页面会自动更新。',
              ...claudeQuotaLoginIssue(j),
              ...(conversationKey
                ? { currentWindowBurden: { tokens: 0, rounds: 0, pendingFirstTurn: true } }
                : {}),
            });
          }
          else if (c5 && typeof c5.remainPct === 'number') {
            const activeMeasurement = readClaudeMeasurement(measurementScope);
            if (activeMeasurement && (activeMeasurement.status !== 'starting' || establishingMeasurement)) {
              setMeasurement(saveObservedMeasurement(advanceClaudeMeasurement(activeMeasurement, j, establishingMeasurement), j));
            }
            const weekPct = typeof c5.sevenDayRemainPct === 'number' ? c5.sevenDayRemainPct : null;
            const week = weekPct != null ? `本周额度还剩 ${weekPct}%` : '';
            const st = j?.stats || {};
            const rt = st.runtime || {};
            const claudeAudit = updateClaudeQuotaWindowAudit({
              remainPct: c5.remainPct,
              resetAt: c5.resetAt,
              stats: st,
              live: st.live,
              session: j?.currentSession,
            });
            const efficiencyLine = formatClaudeQuotaCompactEfficiency(claudeAudit);
            const bagTokens = Math.max(0, Number(j?.currentSession?.bagTokens) || 0);
            const bagRounds = Math.max(0, Number(j?.currentSession?.rounds) || 0);
            const compactAt = Math.max(0, Number(j?.currentSession?.compactAt) || 0);
            const lastActiveAt = Math.max(0, Number(j?.currentSession?.lastActiveAt) || 0);
            const projectedBag = Math.max(0, Number(j?.currentSession?.compactProjectedBag) || 0);
            // 回执只属于它那一次压缩：首次轮询记下当时的 compactAt，之后若出现更新的压缩
            // （如自动压缩）就作废，免得把上一次的实测数字标到这次压缩名下。
            const receipt = postCompactMeasuredRef.current;
            if (receipt && receipt.compactAt === undefined && compactAt > 0) receipt.compactAt = compactAt;
            else if (receipt && receipt.compactAt !== undefined && compactAt !== receipt.compactAt) postCompactMeasuredRef.current = null;
            const measuredPost = postCompactMeasuredRef.current?.scope === manualCompactIdentity
              ? Math.max(0, Math.floor(postCompactMeasuredRef.current.tokens)) : 0;
            // 同窗整理已完成、但整理后的首个真实 usage 还没落账：这段窗口期里 bagTokens
            // 仍是整理前旧值（手动路径 decision 无 projectedBag，server.mjs:773 的 rec.bag
            // 改写不执行；自动路径会写成预估——同样不是实测）。只能靠
            // compactAt>lastActiveAt 识别这段窗口期——lastActiveAt 只随真实轮次走。
            const postCompactPending = j?.currentSession?.exists !== false
              && compactAt > 0 && lastActiveAt < compactAt;
            const bagK = (value: number) => value >= 1000 ? `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)}k` : `${value}`;
            const bagLabel = j?.currentSession && j.currentSession.exists === false
              ? '包袱0（新窗待首轮）'
              : j?.currentSession
                ? postCompactPending
                  ? measuredPost > 0
                    ? `包袱${bagK(measuredPost)}（压缩后实测）`
                    : projectedBag > 0
                      ? `包袱约${bagK(projectedBag)}（整理后预估·待实测）`
                      : `整理前包袱${bagK(bagTokens)}${bagRounds ? `/${bagRounds}轮` : ''}·压缩后待实测`
                  : `包袱${bagK(bagTokens)}${bagRounds ? `/${bagRounds}轮` : ''}`
                : '';
            // 「压缩」本体单独记账（2026-09-11）：维护的写交接稿 + 官方原地压缩两笔调用不再混进普通聊天账。
            // 只展示本次桥接启动以来的累计，不冒充官方计费口径；回本数用桥接当时按实账估的预计轮数。
            const maint = st.maintenance || {};
            const maintWeighted = Math.round(
              (Number(maint.cacheRead) || 0) * 0.1 + (Number(maint.cacheCreate) || 0) * 1.25
              + (Number(maint.input) || 0) + (Number(maint.output) || 0) * 5,
            );
            const compactPayback = Math.max(0, Number(j?.currentSession?.compactPaybackTurns) || 0);
            const maintenanceLine = maintWeighted > 0
              ? `压缩本体 ${maintWeighted.toLocaleString()} 加权（本次启动 ${Number(maint.turns) || 0} 笔维护调用${compactPayback ? `，上次压缩预计 ${compactPayback} 轮回本` : ''}）`
              : '';
            const liveAudit = formatClaudeLiveQuotaAudit(st.live, j?.currentSession);
            const claudeDaily = parseClaudeDailyUsage(st.daily);
            // 主行已经标明“5h”；这里直接恢复官方返回的剩余刷新时间，不新增请求或模型调用。
            const fiveHourReset = c5.resetIn ? `${c5.resetIn}后刷新` : c5.remainPct >= 100 ? '满额' : '刷新待查';
            const latestRotationAt = Number(j?.latestRotation?.at);
            const health = [
              `resume ${st.resume ?? 0}`,
              `full ${st.full ?? 0}`,
              latestRotationAt > 0 ? `最近换血 ${rotationAgeLabel(latestRotationAt)}` : '',
              `后台让路 ${st.backgroundRejected ?? 0}`,
              `运行 ${rt.claudeRunning ?? 0}`,
              `排队 ${rt.claudeWaiting ?? 0}`,
            ].filter(Boolean).join(' · ');
            // 桥接查不到新数时仍保留最近百分比；查询暂忙和重置倒计时只放tooltip/详情，不再挤顶栏。
            const staleMin = typeof c5.staleMin === 'number' && c5.staleMin >= 3 ? c5.staleMin : 0;
            const good: QuotaBadge = {
              kind: 'sub',
              // 主标签只留官方两窗口；每1%聊天估算保留在 sub/compactEfficiency，供点开面板显示，
              // 收起态只显示刷新时间。当天/前10天、聊天/漫游也只在点开后展示。
              text: `周${weekPct ?? '—'}% · 5h${c5.remainPct}%`,
              sub: [efficiencyLine, bagLabel, maintenanceLine].filter(Boolean).join(' · '),
              compactEfficiency: efficiencyLine,
              reset: fiveHourReset,
              tip: ['Claude 官方订阅', week, `5小时额度还剩 ${c5.remainPct}%`, bagLabel ? `${bagLabel}（${postCompactPending
                ? measuredPost > 0
                  ? '压缩后包袱=整理完成以来首个真实轮次的官方输入足迹实测'
                  : projectedBag > 0
                    ? '整理后预估=桥接按会话底重+摘要余量估算；真实数字由下一条回复的官方用量回填'
                    : '压缩前最后一次实测，只留作参照；当前窗口包袱由下一条回复的官方用量回填'
                : '上一模型轮的输入足迹=缓存读+缓存写+新输入；不是各轮累计消耗，只算当前角色当前窗口，不与群聊/其他角色合计'}）` : '', maintenanceLine ? `${maintenanceLine}：压缩本体=角色本人写交接稿+官方原地压缩两笔调用，省的是之后每一轮的读租，前几轮先把这笔赚回来` : '', staleMin ? '新查询暂时繁忙，当前保留最近一次可用额度，会自动恢复' : '', c5.resetIn ? `${c5.resetIn}后重置` : '', efficiencyLine, ...liveAudit, health, j.hint].filter(Boolean).join(' · '),
              // full/resume 是全账户历史聚合，不是当前 conversation epoch 的异常证据；
              // 顶栏只让官方真实低额度染红，历史结构旗留在“额度去哪了”总账里。
              warn: c5.remainPct <= 10,
              busy: (rt.claudeRunning || 0) > 0 || (rt.claudeWaiting || 0) > 0,
              claudeAudit,
              claudeDaily: claudeDaily || undefined,
              currentWindowBurden: j?.currentSession ? {
                tokens: bagTokens,
                rounds: bagRounds,
                pendingFirstTurn: j.currentSession.exists === false,
                ...(postCompactPending ? {
                  postCompactPending: true,
                  ...(projectedBag > 0 ? { projectedTokens: projectedBag } : {}),
                  ...(measuredPost > 0 ? { measuredTokens: measuredPost } : {}),
                } : {}),
              } : conversationKey ? { tokens: 0, rounds: 0, pendingFirstTurn: true } : undefined,
            };
            if (j?.currentSession?.exists === true) quotaConversationReadyRef.current = conversationKey || '';
            lastGoodRef.current[currentAiId] = { q: good, at: Date.now() };
            setQuota(good);
          }
          else if (isGpt && parseCodexQuotaPayload(j).state === 'ready') {
            const gpt = parseCodexQuotaPayload(j);
            const windows = [gpt.primary, gpt.secondary].filter(Boolean) as CodexQuotaWindow[];
            const compactLabel = (window: CodexQuotaWindow) => {
              const label = codexWindowLabel(window.windowDurationMins);
              return `${label === '5小时' ? '5h' : label === '7天' ? '周' : label}${formatCodexPercent(window.remainPct)}`;
            };
            const first = windows[0];
            const st = j?.codex || {};
            const cacheTotal = Number(st.input || 0) + Number(st.cacheRead || 0);
            const cacheRate = cacheTotal > 0 ? Math.round(Number(st.cacheRead || 0) / cacheTotal * 100) : null;
            const recentTurns = Array.isArray(st.recentTurns) ? st.recentTurns.slice(-30) : [];
            const recentPurposeCount = (purpose: string) => recentTurns.filter((turn: any) => turn?.purpose === purpose).length;
            const recentBreakdown = recentTurns.length
              ? `最近${recentTurns.length}轮：聊天${recentPurposeCount('chat')} · 漫游基础${recentPurposeCount('roam-background')} · 外部世界${recentPurposeCount('world-background')}`
              : '';
            const weekWindow = windows.find((window) => window.windowDurationMins === 10080) || null;
            const chatPurpose = st.byPurpose?.chat || {};
            const successfulChatTurns = Number(chatPurpose.resume || 0) + Number(chatPurpose.full || 0);
            // 复用本来就会读取的官方周额度 + 桥接成功轮数做自然40条实账；不另起模型调用，不拿测试消息烧额度。
            const gptAudit = weekWindow && !gpt.staleMin
              ? updateGptQuotaEfficiencyAudit(successfulChatTurns, weekWindow)
              : undefined;
            const efficiencyLine = gptAudit ? formatGptQuotaEfficiencyAudit(gptAudit) : '';
            // 七二〇批：收起态第二行与 Claude 徽章对齐——显示"周1%≈几条"（只用40条自然实账，
            // 无实测不编造），重置倒计时挪到第三小行；实账暂停（快照保留/官方没回周窗）时维持旧显示。
            const compactEfficiency = formatGptQuotaCompactEfficiency(gptAudit);
            const capacity = estimateGptRemainingChats(gptAudit, weekWindow ? weekWindow.remainPct : undefined);
            const good: QuotaBadge = {
              kind: 'sub',
              text: windows.map(compactLabel).join(' · '),
              sub: compactEfficiency || (first ? formatCodexReset(first) : undefined),
              reset: compactEfficiency && first ? `${codexWindowLabel(first.windowDurationMins)} ${formatCodexReset(first)}` : undefined,
              tip: [
                'GPT 官方订阅额度',
                gpt.planType ? `套餐 ${gpt.planType}` : '',
                ...windows.map((window) => `${codexWindowLabel(window.windowDurationMins)}还剩 ${formatCodexPercent(window.remainPct)}，${formatCodexReset(window)}`),
                gpt.staleMin ? `保留${gpt.staleMin}分钟前的最近有效额度` : '',
                `续聊 ${st.resume || 0} · 全量 ${st.full || 0}`,
                cacheRate == null ? '' : `缓存命中 ${cacheRate}%`,
                recentBreakdown,
                efficiencyLine,
              ].filter(Boolean).join(' · '),
              warn: windows.some((window) => window.remainPct <= 10),
              gptQuota: {
                planType: gpt.planType,
                staleMin: gpt.staleMin,
                windows: windows.map((window) => ({
                  label: codexWindowLabel(window.windowDurationMins),
                  remainText: formatCodexPercent(window.remainPct),
                  resetText: formatCodexReset(window),
                })),
                weekRemainPct: weekWindow ? weekWindow.remainPct : null,
                resume: Number(st.resume || 0),
                full: Number(st.full || 0),
                cacheRate,
                recentBreakdown,
                audit: gptAudit,
                capacity,
              },
            };
            lastGoodRef.current[currentAiId] = { q: good, at: Date.now() };
            setQuota(good);
          }
          else if (!j || j.ok == null) stickyFallback();
          else if (j.ok === false) {
            const bad: QuotaBadge = {
              kind: 'sub',
              text: `${isGpt ? 'Ⓖ' : ''}${j.badge || '额度不足'}`,
              sub: j.reset ? `（约 ${j.reset} 后重置）` : undefined,
              tip: j.hint,
              warn: true,
              ...(isClaude && conversationKey && quotaConversationReadyRef.current !== conversationKey
                ? { currentWindowBurden: { tokens: 0, rounds: 0, pendingFirstTurn: true } }
                : {}),
            };
            lastGoodRef.current[currentAiId] = { q: bad, at: Date.now() };
            setQuota(bad);
          }
          else {
            if (isClaude && conversationKey && quotaConversationReadyRef.current !== conversationKey) {
              stickyFallback();
              return;
            }
            // 一八〇批·治"一会儿百分比一会儿'正常'来回跳"：状态正常但这次没拿到百分比(claude5h空)时，
            // 30分钟内的上一个百分比先亮着，别把好好的数字盖成光秃秃的"正常"两个字。
            const lg = lastGoodRef.current[currentAiId];
            if (!isGpt && lg && /周(?:\d+|—)% · 5h\d+%/.test(lg.q.text) && Date.now() - lg.at < 30 * 60000) {
              setQuota({ ...lg.q, tip: `${lg.q.tip || ''}｜新查询暂时繁忙，当前保留最近一次可用额度，稍后自动更新`.replace(/^｜/, '') });
              return;
            }
            const setupTokenUnreadable = isClaude && (j?.usageDebug?.step === 'no-token' || j?.claudeAuth?.method === 'setup-token');
            const okQ: QuotaBadge = setupTokenUnreadable
              ? {
                kind: 'sub',
                text: 'Ⓒ额度同步中',
                sub: '5小时/7天暂未返回',
                tip: '当前通道可正常聊天；官方额度暂未返回，页面会自动更新。',
                ...(conversationKey
                  ? { currentWindowBurden: { tokens: 0, rounds: 0, pendingFirstTurn: true } }
                  : {}),
              }
              : { kind: 'sub', text: isGpt ? 'Ⓖ额度暂不可读' : '订阅·正常', tip: isGpt ? '这次没有拿到GPT官方额度窗口，不等于额度正常或用完；稍后会自动再查。' : j.hint };
            lastGoodRef.current[currentAiId] = { q: okQ, at: Date.now() };
            setQuota(okQ);
          }
        })
        .catch(error => { if (!cancelled) stickyFallback(error); })
        .finally(() => { if (!cancelled) setManualRefreshing(false); });
      return () => { cancelled = true; };
    }
    if (!conn || !conn.baseUrl || !conn.apiKey) { setQuota({ kind: 'none', text: '' }); return; }
    const apiBillingMode: 'token' | 'request' = conn.billingMode === 'token' ? 'token' : 'request';
    const relayBody = { baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: currentRole.model || conn.model || '', billingMode: apiBillingMode };
    if (roleChanged) {
      const hit = readRelayQuotaCache(relayBody);
      const cached = hit ? relayQuotaDisplay(hit.payload, apiBillingMode) : null;
      setQuota({ kind: 'api', text: cached?.label ?? '用量查询中…', sub: cached?.sub, tip: cached?.note });
    }
    fetchRelayQuota(relayBody)
      .then((j) => {
        if (cancelled) return;
        const display = relayQuotaDisplay(j, apiBillingMode);
        setQuota({ kind: 'api', text: display.label, sub: display.sub, tip: display.note });
      })
      .catch(() => { if (!cancelled) setQuota({ kind: 'api', text: apiBillingMode === 'token' ? '按量 · 用量待查' : '按次 · 次数待查', tip: '新查询暂时失败，稍后会自动重试。' }); });
    return () => { cancelled = true; };
    // showStreaming 进依赖：回复一结束立刻再查一次额度(桥接在回合结束时会作废缓存)，
    // 头顶数字紧跟真实消耗，不再等最多 60 秒轮询(2026-07-10 用户反馈"显示老不准")。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentAiId, inRoom, tick, showStreaming, conversationKey, measurementScope]);

  const displayQuota: QuotaBadge = !inRoom && currentRole && quotaConversationRef.current !== (conversationKey || '')
    ? {
      kind: 'sub',
      text: '额度同步中…',
      ...(isClaudeOfficialModelId(displayModel) && conversationKey
        ? { currentWindowBurden: { tokens: 0, rounds: 0, pendingFirstTurn: true } }
        : {}),
    }
    : quota;
  const activeMeasurement = measurement?.scope === measurementScope && isClaudeOfficialModelId(displayModel) && displayQuota.kind === 'sub' ? measurement : undefined;
  const measurementAudit = activeMeasurement && displayQuota.claudeAudit
    ? { ...displayQuota.claudeAudit, liveWarm: measurementEstimate(activeMeasurement) } : undefined;
  const readMeasurement = (value: ClaudeQuotaMeasurement) => {
    const readSequence = ++measurementReadRef.current;
    const subBase = currentRole?.transportMode === 'A' ? subscriptionService.baseUrl : displayConn?.baseUrl;
    const apply = (next: ClaudeQuotaMeasurement, payload?: MeasurementPayload) => {
      if (readSequence !== measurementReadRef.current || readClaudeMeasurement(value.scope)?.id !== value.id) return;
      const saved = saveObservedMeasurement(next, payload);
      if (measurementScopeRef.current === value.scope) setMeasurement(saved);
    };
    readClaudeMeasurementWithRetry(() => fetchClaudeMeasurementBoundary({ baseUrl: subBase, model: displayModel,
      internalBridge: currentRole?.transportMode === 'A' || /:8787(\/|$)/.test(subBase || ''), conversationKey }),
    () => readSequence === measurementReadRef.current && measurementScopeRef.current === value.scope
      && readClaudeMeasurement(value.scope)?.id === value.id)
      .then(payload => {
        // A partial official window is not a successful boundary/retry read.
        // Keep unreadable identity on its existing explicit interruption path.
        if (payload.claudeAuth?.method !== 'setup-token' && payload.claudeAuth?.method !== 'none'
          && !Number.isFinite(payload.claude5h?.remainPct)) throw new Error('quota-read-incomplete');
        const current = readClaudeMeasurement(value.scope);
        if (current?.id === value.id) apply(advanceClaudeMeasurement(current, payload, true), payload);
      })
      .catch(error => {
        const current = readClaudeMeasurement(value.scope);
        if (current?.id === value.id && current.checkedAt <= value.checkedAt) apply({ ...current,
          error: '实账读取自动重试后仍未成功，进度已保留；稍后会自动补读，也可点“重试读取”。', nextReadAfter: measurementRetryAt(error) }, measurementReadFailurePayload(error));
      });
  };
  return {
    ...displayQuota,
    ...(measurementAudit ? { claudeAudit: measurementAudit,
      compactEfficiency: activeMeasurement?.status === 'ready' && measurementAudit.liveWarm?.status !== 'ready'
        ? '1%测算不足' : formatClaudeQuotaCompactEfficiency(measurementAudit) } : {}),
    ...(measurementPendingDisplay(activeMeasurement) ? { compactEfficiency: measurementPendingDisplay(activeMeasurement)!.compact } : {}),
    measurement: activeMeasurement,
    measurementNotice: isClaudeOfficialModelId(displayModel) && displayIsSub ? measurementNotice : undefined,
    refreshing: manualRefreshing,
    refresh: () => {
      setManualRefreshing(true);
      setTick((value) => value + 1);
    },
    resetMeasurement: () => {
      if ((!displayQuota.claudeAudit && !activeMeasurement && !measurementNotice) || !currentAiId || !conversationKey) return;
      const next = beginClaudeMeasurement(measurementScope, currentAiId);
      setMeasurementNotice(undefined);
      reportQuotaMeasurementDiagnostic('begin', next);
      setMeasurement(next);
      readMeasurement(next);
    },
    retryMeasurement: () => {
      if (activeMeasurement) readMeasurement(activeMeasurement);
      else if (measurementNotice) setTick(value => value + 1);
    },
    ...(manualCompactSupported ? {
      manualCompactBusy,
      manualCompactNotice,
      manualCompactConfirmationScope: JSON.stringify([manualCompactIdentity, manualCompactScopeRef.current.sequence]),
      manualCompact: (confirmedScope?: string) => {
        if (confirmedScope && confirmedScope !== JSON.stringify([manualCompactIdentity, manualCompactScopeRef.current.sequence])) return;
        if (manualCompactScopeRef.current.scope !== manualCompactIdentity || manualCompactScopeRef.current.pending || !conversationKey) return;
        const requestScope = manualCompactIdentity;
        const requestSequence = ++manualCompactScopeRef.current.sequence;
        manualCompactScopeRef.current.pending = true;
        const isCurrent = () => manualCompactScopeRef.current.scope === requestScope
          && manualCompactScopeRef.current.sequence === requestSequence;
        setManualCompactBusy(true);
        setManualCompactNotice('');
        beginManualCompactTask(requestScope, '正在提交同窗压缩请求；窗口和记忆保持不变。');
        fetch('/api/sub-compact', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
          body: JSON.stringify({ model: displayModel, conversationKey, internalBridge: true, resumeInterrupted: true }),
          // Bound only the acceptance response (including its body). Maintenance
          // keeps its existing operation deadline; a lost ACK remains unknown.
          signal: AbortSignal.timeout(15_000),
        })
          .then(async (response) => {
            const payload = await response.json().catch(() => ({ ok: false, error: 'bridge-invalid-response' }));
            // 明确的防重复拒绝不是未知付费结果，也不能当作本次压缩完成。
            // 只读刷新原窗用量，让已完成的自动/其他页面压缩不再留下旧包袱。
            if (response.status === 409 && payload?.ok === false && payload.error === 'no-new-turns') {
              if (isCurrent()) {
                const detail = manualCompactFailureNotice(payload.error);
                setManualCompactNotice(detail);
                publishManualCompactTask(requestScope, 'skipped', detail);
                setTick(value => value + 1);
              }
              return;
            }
            if (!response.ok || payload?.ok !== true) throw new Error(String(payload?.error || 'not-eligible'));
            if (isCurrent()) {
              setManualCompactNotice('已受理同窗压缩；前台聊天优先，尚未表示完成');
              setTick(value => value + 1);
              if (Number.isSafeInteger(payload.acceptedAt) && payload.acceptedAt > 0
                && typeof payload.operationId === 'string' && typeof payload.sessionFingerprint === 'string') {
                const controller = new AbortController();
                manualCompactAbortRef.current = controller;
                const result = await observeManualCompact({ model: displayModel, conversationKey,
                  after: payload.acceptedAt, operationId: payload.operationId, sessionFingerprint: payload.sessionFingerprint,
                  signal: controller.signal,
                  update: (detail) => { if (isCurrent()) publishManualCompactTask(requestScope, 'running', detail); } });
                if (isCurrent()) {
                  setManualCompactNotice(result.detail);
                  publishManualCompactTask(requestScope, result.done ? 'done' : 'unknown', result.detail);
                  if (result.done) {
                    const measured = Math.max(0, Math.floor(Number(result.tokens) || 0));
                    postCompactMeasuredRef.current = { scope: requestScope, tokens: measured };
                    // 不等下一轮 sub-quota 应答：立刻把包袱格切到"整理后"态，
                    // 不让压缩前旧数字再冒充当前上下文多停留几秒。
                    setQuota(q => q.currentWindowBurden && !q.currentWindowBurden.pendingFirstTurn
                      ? { ...q, currentWindowBurden: { ...q.currentWindowBurden, postCompactPending: true,
                          ...(measured > 0 ? { measuredTokens: measured } : {}) } }
                      : q);
                  }
                  setTick(value => value + 1);
                }
              } else publishManualCompactTask(requestScope, 'unknown', '请求已受理，但完成回执尚未取得；没有自动重试。');
            }
          })
          .catch((error) => {
            const reason = String(error?.message || 'not-eligible');
            if (!isCurrent()) return;
            setManualCompactNotice(manualCompactFailureNotice(reason));
            publishManualCompactTask(requestScope, 'unknown', manualCompactFailureNotice(reason));
          })
          .finally(() => {
            if (isCurrent()) { manualCompactScopeRef.current.pending = false; setManualCompactBusy(false); }
          });
      },
    } : {}),
  };
}
