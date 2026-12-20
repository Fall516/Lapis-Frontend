import { estimateClaudeRemainingChats, type ClaudeQuotaAuditView } from '../../utils/claudeQuotaAudit';
import { measurementEstimate, type ClaudeQuotaMeasurement } from '../../utils/claudeQuotaMeasurement';
import { measurementWaitingReason } from '../../utils/claudeQuotaMeasurementDiagnostics';

export function ClaudeQuotaMeasurementCard({ audit, measurement, measurementNotice, freshWindow, onStart, onRetry }: {
  audit?: ClaudeQuotaAuditView; measurement?: ClaudeQuotaMeasurement; freshWindow?: boolean;
  measurementNotice?: string;
  onStart?: () => void; onRetry?: () => void;
}) {
  const warm = measurement ? measurementEstimate(measurement) : audit?.liveWarm;
  const capacity = estimateClaudeRemainingChats(audit);
  const perPct = warm?.status === 'ready' ? warm.perPctChats : measurement ? undefined : capacity?.perPct;
  const count = measurement ? measurement.replySamples?.length || 0 : warm?.warmTurns || 0;
  const warmCount = warm?.warmTurns || 0;
  const insufficient = measurement?.status === 'ready' && warm?.status !== 'ready';
  const sampledReasons = Object.entries((measurement?.replySamples || []).reduce<Record<string, number>>((counts, reply) => {
    if (reply.excludedReason) counts[reply.excludedReason] = (counts[reply.excludedReason] || 0) + 1;
    return counts;
  }, {})).map(([reason, total]) => reason + ' ' + total + '条').join('；');
  return (
    <section className="rounded-xl border border-accent/18 bg-cream/12 p-2 space-y-2" aria-label="暖聊重新测算">
      <div className="flex items-center justify-between gap-2">
        <div className="text-brown font-medium">1% 能聊几条</div>
        <button type="button" onClick={onStart}
          className="shrink-0 rounded-full border border-accent/20 bg-cream/35 px-2.5 py-1 text-[10px] text-brown">
          {insufficient ? '重新采样未来3条' : '开始重新测算'}
        </button>
      </div>
      <div role="status" aria-live="polite" aria-atomic="true" className="rounded-lg border border-accent/10 bg-cream/15 px-2 py-1.5 text-[12px] text-brown">
        {measurement
          ? <><b>{count}/3</b> · {measurement.status === 'starting' ? (measurement.error ? '起点待同步，暂未开始采样' : '正在建立新起点…')
            : measurement.status === 'interrupted' ? '等待完整实账，随后自动恢复测算'
            : measurement.status === 'ready' ? (insufficient
              ? <>本次采样完成 · 结果不足（有效暖聊 {warmCount}/3）</>
              : <>本次测算完成 · 每1%约 <b>{perPct}</b> 条</>)
            : measurementWaitingReason(measurement)}{insufficient && sampledReasons ? <span className="mt-1 block text-[10px] text-brown-light">{sampledReasons}</span> : null}</>
          : measurementNotice ? measurementNotice
            : freshWindow ? '新窗测算中'
            : perPct ? <>每 1% ≈ <b>{perPct}</b> 条{capacity ? <> · 还能聊约 <b>{capacity.total}</b> 条</> : null}</>
              : <>测算中 {count}/3</>}
      </div>
      {((!measurement && measurementNotice) || (measurement?.status === 'interrupted' && !measurement.error)) && <button type="button" onClick={onRetry}
        className="text-[10px] text-brown underline underline-offset-2">重试读取</button>}
      {measurement?.error && <div className="text-[10px] leading-relaxed text-amber-800 dark:text-amber-200" role="alert">
        {measurement.error}<button type="button" onClick={onRetry} className="ml-2 underline underline-offset-2">重试读取</button>
      </div>}
      {insufficient && <p className="text-[10px] leading-relaxed text-brown-light">本批已结束，后续回复不会补入这一批。点击“重新采样未来3条”，取得新起点后再等待自然聊天；不会自动发送消息。</p>}
      {measurement?.note && measurement.status !== 'ready' && <div className="text-[10px] leading-relaxed text-brown">{measurement.note}</div>}
      <details className="text-[10px] leading-relaxed text-brown-light/70">
        <summary className="cursor-pointer">{measurement ? `采样说明 · 已观察 ${measurement.observed} 轮` : '查看测算规则'}</summary>
        <div className="mt-1 space-y-1">
          {measurement?.status === 'ready' && measurement.note && <p>本批起点记录：{measurement.note}</p>}
          <p>按当前会话代自然暖聊实测。新起点同步成功后，从下一次新发起的请求起，采集本角色未来3条可确认成功的聊天回复。同一请求只计1条；失败、后台、归属不明和起点前已排队的请求不推进采样。</p>
          <p>冷轮、看图和缺少用量的成功回复也推进采样，但不能进入暖聊估算。第三条后结束；不足3个合格暖文字样本就明确显示结果不足，不拿后续回复补齐。结果沿用现有加权估算，不是官方逐条扣点，也不重新标定官方额度。</p>
          <p>3/3后不再用后续回复改写这一批结果；再次点击会立即从0/3建立新起点。同设备重开页面保留进度。临时读取失败会自动补读并继续，不必手动点击；首次读取失败时尚未建立起点，成功同步后才开始。账号、5小时窗、物理会话换代或账本不连续时，取得完整实账后自动从0/3另起一批，旧批记录单独保留，不混合不同批次。原始实账与缓存设置不变。</p>
          {!!measurement?.previousRuns?.length && <details>
            <summary className="cursor-pointer">自动重新测算记录（最近{measurement.previousRuns.length}次）</summary>
            {measurement.previousRuns.map(run => <p key={run.id}>{run.reason} · 原进度{run.replySamples.length}/3，有效暖聊{run.samples.length}/3；旧样本未混入本批。</p>)}
          </details>}
          {measurement?.startAt ? <p>起点：{new Date(measurement.startAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}</p> : null}
          {Object.entries(measurement?.excluded || {}).map(([reason, total]) => <p key={reason}>{reason}：{total}轮未用于暖聊估算</p>)}
          {measurement?.storageWarning && <p>本机存储不可用：本页可继续测算，但重开后无法保证恢复。</p>}
        </div>
      </details>
    </section>
  );
}
