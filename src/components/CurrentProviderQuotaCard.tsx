import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pencil, RefreshCw, X } from 'lucide-react';
import { DEFAULT_CLAUDE_SUB_MODEL, useAppStore } from '../stores/appStore';
import { isClaudeOfficialModelId } from '../utils/modelOwners';
import {
  codexWindowLabel,
  formatCodexPercent,
  formatCodexReset,
  parseCodexQuotaPayload,
  type CodexQuotaSnapshot,
  type CodexQuotaWindow,
} from '../utils/codexQuota';
import { ClaudeQuotaCard } from './ClaudeQuotaCard';
import { fetchSubQuota, readSubQuotaCache } from '../utils/subQuotaClient';
import { fetchRelayQuota, readRelayQuotaCache, relayQuotaDisplay } from '../utils/relayQuotaClient';
import {
  formatManualGptReset,
  fromDateTimeLocalValue,
  gptQuotaResetAccountKey,
  readGptQuotaResetOverride,
  toDateTimeLocalValue,
  writeGptQuotaResetOverride,
} from '../utils/gptQuotaResetOverride';

type Props = { variant?: 'glass' | 'page'; className?: string };

const isGptModel = (model: string) => /^(gpt|codex|o[0-9])/i.test(model);

export function CurrentProviderQuotaCard({ variant = 'page', className = '' }: Props) {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const role = useAppStore((s) => s.roles.find((item) => item.id === s.currentAiId));
  const apiConnections = useAppStore((s) => s.apiConnections);
  const subscriptionService = useAppStore((s) => s.subscriptionService);
  const conn = role?.transportMode === 'B' ? apiConnections.find((item) => item.id === role.connectionId) : null;
  const isSubscription = role?.transportMode === 'A'
    || !!(conn && ((conn as any).kind === 'subscription' || /:8787(\/|$)/.test(conn.baseUrl || '')));
  const baseUrl = role?.transportMode === 'A' ? subscriptionService.baseUrl : conn?.baseUrl;
  const model = ((role?.transportMode === 'A' ? role.subModel : (role?.model || conn?.model)) || DEFAULT_CLAUDE_SUB_MODEL).trim();
  const internalBridge = !role || role.transportMode === 'A' || /:8787(\/|$)/.test(baseUrl || '');

  if (!role || (isSubscription && !isGptModel(model) && isClaudeOfficialModelId(model))) {
    return <ClaudeQuotaCard variant={variant} className={className} modelOverride={model} baseUrl={baseUrl} internalBridge={internalBridge} />;
  }
  if (isSubscription && isGptModel(model)) {
    return <GptQuotaCard key={`${currentAiId}:${model}`} variant={variant} className={className} model={model} baseUrl={baseUrl} internalBridge={internalBridge} />;
  }
  if (isSubscription) {
    return <GenericSubscriptionCard key={`${currentAiId}:${model}`} variant={variant} className={className} model={model} baseUrl={baseUrl} internalBridge={internalBridge} />;
  }
  return <ApiBalanceCard key={`${currentAiId}:${conn?.id || ''}`} variant={variant} className={className} baseUrl={conn?.baseUrl || ''} apiKey={conn?.apiKey || ''} model={model} billingMode={conn?.billingMode === 'token' ? 'token' : 'request'} />;
}

function GptQuotaCard({ variant, className, model, baseUrl, internalBridge }: Props & { model: string; baseUrl?: string; internalBridge: boolean }) {
  // 一三五四批：挂载先吃上次读数快照秒显，网络返回再对新（与 Claude 卡同法）
  const [snapshot, setSnapshot] = useState<CodexQuotaSnapshot | null>(() => {
    const hit = readSubQuotaCache({ internalBridge, baseUrl, model });
    return hit ? parseCodexQuotaPayload(hit.payload) : null;
  });
  const [stats, setStats] = useState<any>(() => readSubQuotaCache({ internalBridge, baseUrl, model })?.payload?.codex || null);
  const [refreshing, setRefreshing] = useState(false);
  const resetAccountKey = gptQuotaResetAccountKey(internalBridge, baseUrl);
  const [manualResetAt, setManualResetAt] = useState(() => readGptQuotaResetOverride(resetAccountKey));
  const [editingReset, setEditingReset] = useState(false);
  useEffect(() => { setManualResetAt(readGptQuotaResetOverride(resetAccountKey)); }, [resetAccountKey]);
  const refresh = useCallback(async (visible = true) => {
    if (visible) setRefreshing(true);
    try {
      const payload = await fetchSubQuota({ internalBridge, baseUrl, model });
      setSnapshot(parseCodexQuotaPayload(payload));
      setStats(payload?.codex || null);
    } catch { setSnapshot(parseCodexQuotaPayload(null)); }
    finally { if (visible) setRefreshing(false); }
  }, [baseUrl, internalBridge, model]);
  useAutoRefresh(refresh);
  const windows = [snapshot?.primary, snapshot?.secondary].filter(Boolean) as CodexQuotaWindow[];
  const longWindow = windows.find((window) => Number(window.windowDurationMins || 0) >= 1440)
    || [...windows].sort((a, b) => Number(b.windowDurationMins || 0) - Number(a.windowDurationMins || 0))[0];
  const cacheTotal = Number(stats?.input || 0) + Number(stats?.cacheRead || 0);
  const cacheRate = cacheTotal > 0 ? Math.round(Number(stats?.cacheRead || 0) / cacheTotal * 100) : null;
  const shell = variant === 'glass' ? 'glass-v4 rounded-[1.25rem]' : 'page-card';
  return (
    <section className={`${shell} ${className || ''} relative px-2.5 py-2`} style={variant === 'page' ? { borderRadius: '8px' } : undefined}>
      <div className="flex items-center justify-center gap-x-2 gap-y-1 flex-wrap px-4 text-center text-[9px] leading-none text-brown-light/65">
        <span className="font-medium text-accent">GPT</span>
        {snapshot?.planType && <span>套餐 <b className="font-normal text-brown/75 dark:text-[#f2ead9]/75">{snapshot.planType}</b></span>}
        {windows.map((window, index) => <QuotaMetric key={`${window.windowDurationMins}:${index}`} window={window} />)}
        <button onClick={() => void refresh()} className="absolute right-2.5 top-1.5 shrink-0 p-0.5 text-brown-light/45 hover:text-accent active:scale-95" title="刷新 GPT 官方额度">
          <RefreshCw size={10} className={refreshing ? 'animate-spin' : ''} />
        </button>
      </div>
      {snapshot?.state === 'ready' && windows.length > 0 && (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-x-1 text-center text-[8px] leading-relaxed text-brown-light/45">
          {windows.map((window, index) => (
            <span key={`${window.windowDurationMins}:${index}`} className="inline-flex items-center gap-0.5">
              {index > 0 && <span className="mr-0.5 opacity-35">·</span>}
              {window === longWindow ? (
                <button onClick={() => setEditingReset(true)} className="inline-flex items-center gap-0.5 hover:text-accent" title="手动填写这次实际刷新日期和时间">
                  {codexWindowLabel(window.windowDurationMins)}：{manualResetAt ? formatManualGptReset(manualResetAt) : formatCodexReset(window)}
                  <Pencil size={7} />
                </button>
              ) : <>{codexWindowLabel(window.windowDurationMins)}：{formatCodexReset(window)}</>}
            </span>
          ))}
        </div>
      )}
      {/* 七九〇批：按用户要求删掉"保留N分钟前的最近有效额度"前缀（快照仍60秒自动刷新）；续聊/全量/缓存命中账保留 */}
      {snapshot?.state === 'ready' && stats && (
        <div className="mt-1 text-center text-[8px] leading-relaxed text-brown-light/40">
          {`续聊${stats.resume || 0}次 · 全量${stats.full || 0}次${cacheRate == null ? '' : ` · 缓存命中${cacheRate}%`}`}
        </div>
      )}
      {snapshot?.state === 'unavailable' && <div className="mt-1 text-center text-[8px] leading-relaxed text-brown-light/45">{snapshot.issueTitle} · {snapshot.issueDetail}</div>}
      {!snapshot && <div className="mt-1 text-center text-[8px] text-brown-light/45">正在读取 GPT 官方额度…</div>}
      {editingReset && longWindow && (
        <GptResetEditor
          officialResetAt={longWindow.resetAt}
          value={manualResetAt}
          onClose={() => setEditingReset(false)}
          onSave={(value) => {
            setManualResetAt(value);
            writeGptQuotaResetOverride(resetAccountKey, value);
            setEditingReset(false);
          }}
        />
      )}
    </section>
  );
}

function GptResetEditor({ officialResetAt, value, onClose, onSave }: { officialResetAt: string; value: string; onClose: () => void; onSave: (value: string) => void }) {
  const [draft, setDraft] = useState(() => toDateTimeLocalValue(value || officialResetAt));
  const [error, setError] = useState('');
  const save = () => {
    const iso = fromDateTimeLocalValue(draft);
    if (!iso) { setError('请选择准确的日期和时间。'); return; }
    onSave(iso);
  };
  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-5 pgy-overlay">
      <button aria-label="关闭刷新时间编辑" className="absolute inset-0" onClick={onClose} />
      <div className="relative w-full max-w-xs rounded-2xl border modal-line modal-sheet backdrop-blur-xl shadow-2xl p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-serif text-[13px] text-brown dark:text-[#f2ead9]">周额度刷新时间</h3>
            <p className="mt-1 text-[9px] leading-relaxed text-brown-light/45">填写Codex现在这一次准确的刷新时刻；只改主页显示，不按七天自动顺延。</p>
          </div>
          <button onClick={onClose} className="p-1 text-brown-light/40" title="关闭"><X size={14} /></button>
        </div>
        <input type="datetime-local" value={draft} onChange={(event) => { setDraft(event.target.value); setError(''); }}
          className="mt-3 w-full rounded-xl border border-accent/20 bg-white/55 dark:bg-white/10 px-3 py-2.5 text-[12px] text-brown outline-none focus:border-accent/50" />
        {error && <p className="mt-1.5 text-[9px] text-rose-warm">{error}</p>}
        <div className="mt-3 flex items-center justify-between gap-2">
          <button onClick={() => onSave('')} className="text-[10px] text-brown-light/50 hover:text-accent">恢复官方时间</button>
          <div className="flex gap-2">
            <button onClick={onClose} className="rounded-full px-3 py-1.5 text-[10px] text-brown-light/55">取消</button>
            <button onClick={save} className="rounded-full border border-accent/25 bg-accent/12 px-3.5 py-1.5 text-[10px] text-accent">保存</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function QuotaMetric({ window }: { window: CodexQuotaWindow }) {
  return <span>{codexWindowLabel(window.windowDurationMins)} <b className={`font-normal ${window.remainPct <= 10 ? 'text-rose-warm' : 'text-brown/75 dark:text-[#f2ead9]/75'}`}>{formatCodexPercent(window.remainPct)}</b></span>;
}

const genericSubscriptionText = (payload: any) =>
  payload?.ok === false ? `${payload.badge || '额度不足'}${payload.reset ? ` · ${payload.reset}后重置` : ''}` : '订阅状态正常';

function GenericSubscriptionCard({ variant, className, model, baseUrl, internalBridge }: Props & { model: string; baseUrl?: string; internalBridge: boolean }) {
  // 一三五四批：有快照先给上次状态，无快照保持原"正在读取…"占位
  const [text, setText] = useState(() => {
    const hit = readSubQuotaCache({ internalBridge, baseUrl, model });
    return hit ? genericSubscriptionText(hit.payload) : '正在读取订阅状态…';
  });
  const refresh = useCallback(async () => {
    try {
      const payload = await fetchSubQuota({ internalBridge, baseUrl, model });
      setText(genericSubscriptionText(payload));
    } catch { setText('订阅状态暂不可读'); }
  }, [baseUrl, internalBridge, model]);
  useAutoRefresh(refresh);
  return <SimpleCard variant={variant} className={className} title="订阅" model={model} text={text} refresh={refresh} />;
}

function ApiBalanceCard({ variant, className, baseUrl, apiKey, model, billingMode }: Props & { baseUrl: string; apiKey: string; model: string; billingMode: 'token' | 'request' }) {
  const body = { baseUrl, apiKey, model, billingMode };
  const [text, setText] = useState(() => {
    const hit = baseUrl && apiKey ? readRelayQuotaCache(body) : null;
    return hit ? relayQuotaDisplay(hit.payload, billingMode).label : '正在读取API用量…';
  });
  const refresh = useCallback(async () => {
    if (!baseUrl || !apiKey) { setText('当前角色尚未配好通道'); return; }
    const cached = readRelayQuotaCache(body);
    if (cached) setText(relayQuotaDisplay(cached.payload, billingMode).label);
    try {
      const payload = await fetchRelayQuota(body);
      setText(relayQuotaDisplay(payload, billingMode).label);
    } catch { setText(billingMode === 'token' ? '按量用量暂不可读' : '按次次数暂不可读'); }
  }, [apiKey, baseUrl, billingMode, model]);
  useAutoRefresh(refresh);
  return <SimpleCard variant={variant} className={className} title="API" model={model} text={text} refresh={refresh} />;
}

function SimpleCard({ variant, className, title, model, text, refresh }: Props & { title: string; model: string; text: string; refresh: () => void | Promise<void> }) {
  const shell = variant === 'glass' ? 'glass-v4 rounded-[1.25rem]' : 'page-card';
  return (
    <section className={`${shell} ${className || ''} relative px-2.5 py-2`} style={variant === 'page' ? { borderRadius: '8px' } : undefined}>
      <div className="flex items-center justify-center gap-x-2 gap-y-1 px-4 text-center text-[9px] leading-none text-brown-light/65">
        <span className="font-medium text-accent">{title}</span><span className="opacity-25">·</span><span className="max-w-[38vw] truncate" title={model}>{model}</span><span className="text-brown/75 dark:text-[#f2ead9]/75">{text}</span>
        <button onClick={() => void refresh()} className="absolute right-2.5 top-1.5 p-0.5 text-brown-light/45 hover:text-accent" title="刷新当前通道额度"><RefreshCw size={10} /></button>
      </div>
    </section>
  );
}

function useAutoRefresh(refresh: (visible?: boolean) => Promise<void>) {
  useEffect(() => {
    void refresh(false);
    const pullVisible = () => { if (!document.hidden) void refresh(false); };
    const timer = window.setInterval(pullVisible, 60_000);
    document.addEventListener('visibilitychange', pullVisible);
    window.addEventListener('focus', pullVisible);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', pullVisible); window.removeEventListener('focus', pullVisible); };
  }, [refresh]);
}
