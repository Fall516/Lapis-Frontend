import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { DEFAULT_CLAUDE_SUB_MODEL } from '../../stores/appStore';
import { fetchSubQuota } from '../../utils/subQuotaClient';
import { aggregateReplyComposition, recentReplyComposition, type CompositionAggregate, type RecentReplyReport } from '../../utils/recentReplyComposition';
import { newWriteHeadline, newWriteTable, presenceText, type NewWriteCard as NewWriteCardData, type NewWritePart, type Presence } from '../../utils/newWriteComposition';

const BODY = { internalBridge: true, model: DEFAULT_CLAUDE_SUB_MODEL };
const labels = { claude: 'Claude 订阅', gpt: 'GPT 订阅', api: 'API 服务代发' };
const numberFormat = new Intl.NumberFormat('zh-CN');
const number = (value: number | null) => value == null ? '未知' : numberFormat.format(value);
const clock = (at: number) => new Date(at).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false, hour: '2-digit', minute: '2-digit' });

function SummaryTable({ title, items, sampleSize, unit }: {
  title: string; items: CompositionAggregate[]; sampleSize: number; unit: string;
}) {
  return <div className="min-w-0 overflow-x-auto" role="region" aria-label={title + '分类汇总'} tabIndex={0}>
    <table className="w-full border-collapse text-[10px]">
      <caption className="sr-only">{title}（{unit}），最近{sampleSize}条按类别汇总</caption>
      <thead><tr>
        <th scope="col" className="border-b border-accent/10 p-1 text-left font-medium">类别</th>
        <th scope="col" className="whitespace-nowrap border-b border-accent/10 p-1 text-right font-normal">已记录合计</th>
        <th scope="col" className="whitespace-nowrap border-b border-accent/10 p-1 text-right font-normal">有记录的条数</th>
        <th scope="col" className="whitespace-nowrap border-b border-accent/10 p-1 text-right font-normal">占比</th>
      </tr></thead>
      <tbody>{items.map(item => <tr key={item.label}>
        <th scope="row" className="max-w-36 border-b border-accent/10 p-1 text-left font-normal text-brown">{item.label}</th>
        <td className="border-b border-accent/10 p-1 text-right tabular-nums">{number(item.value)}</td>
        <td className="whitespace-nowrap border-b border-accent/10 p-1 text-right tabular-nums">{item.coverage}/{sampleSize}</td>
        <td className="whitespace-nowrap border-b border-accent/10 p-1 text-right tabular-nums">{item.percent == null ? '未知' : item.percent + '%'}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

function StackedBar({ parts, name, thin = false }: { parts: NewWritePart[]; name: string; thin?: boolean }) {
  return <div role="img" aria-label={name + '：' + parts.map(part => `${part.label} ${number(part.chars)} 字，占 ${part.percent}%`).join('；')}
    className={`flex w-full min-w-0 overflow-hidden rounded-full bg-cream-dark/40 ${thin ? 'h-1.5' : 'h-3'}`}>
    {parts.map(part => <span key={part.key} title={`${part.label} ${number(part.chars)} 字 · ${part.percent}%`}
      className={`h-full border-r border-card-bg/80 last:border-r-0 ${part.color}`} style={{ flexGrow: part.chars, flexBasis: 0, minWidth: 3 }} />)}
  </div>;
}

const carriedTone = {
  sticker: 'border-amber/50 bg-amber/15 font-medium text-brown',
  smartHome: 'border-mint/50 bg-mint/15 font-medium text-brown',
  memory: 'border-lavender/60 bg-lavender/15 font-medium text-brown',
};

function Badge({ name, value, tone, dot }: { name: string; value: Presence; tone: string; dot: string }) {
  const style = value.kind === 'carried' ? tone : value.kind === 'none' ? 'border-sage/40 bg-sage/10 text-brown-light/80'
    : 'border-dashed border-warm-gray/50 bg-warm-gray/10 text-brown-light/55';
  return <span className={`inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] ${style}`}>
    {value.kind === 'carried' ? <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
      : <span aria-hidden="true" className="shrink-0">{value.kind === 'none' ? '○' : '?'}</span>}
    <span className="min-w-0 break-words">{presenceText(name, value)}</span>
  </span>;
}

function NewWriteCard({ card, index }: { card: NewWriteCardData; index: number }) {
  return <li className="min-w-0 rounded-lg border border-accent/12 bg-card-bg/60 p-2">
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <div className="text-[9px] text-brown-light/55">本条新写</div>
        <div className={`text-base font-semibold leading-tight tabular-nums ${card.newWrite == null ? 'text-brown-light/45' : 'text-brown'}`}>
          {card.newWrite == null ? '未记录' : <>{number(card.newWrite)}<span className="ml-0.5 text-[10px] font-normal text-brown-light/60">token</span></>}
        </div>
        {card.newWriteNote && <div className="text-[9px] text-brown-light/45">{card.newWriteNote}</div>}
      </div>
      <div className="shrink-0 text-right text-[9px] leading-relaxed text-brown-light/55">
        <div>第{index + 1}条{index === 0 ? '（最新）' : ''}</div>
        <div>{labels[card.channel]} · {clock(card.at)}</div>
      </div>
    </div>
    {card.noDetail ? <p className="mt-1.5 rounded-md border border-dashed border-warm-gray/50 bg-warm-gray/10 px-2 py-1 text-[10px] text-brown-light/60">{card.noDetail}</p> : <div className="mt-1.5">
      <div className="mb-1 text-[9px] text-brown-light/55">这条临时带上的内容 · 共 {number(card.splitTotal)} 字</div>
      <StackedBar parts={card.parts} name="这条临时带上的内容" />
      <ul className="mt-1.5 flex flex-wrap gap-1">{card.parts.map(part => <li key={part.key}
        className="inline-flex max-w-full items-center gap-1 rounded-full bg-cream/40 px-1.5 py-0.5 text-[10px]">
        <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-sm ${part.color}`} />
        <span className="min-w-0 break-words text-brown">{part.label}</span>
        <span className="shrink-0 tabular-nums text-brown-light/65">{number(part.chars)}字 · {part.percent}%</span>
      </li>)}</ul>
      {card.legacy && <p className="mt-1 text-[9px] text-brown-light/45">旧记录：表情菜单混在规则里、智能家居混在状态里，没单独拆开。</p>}
      {card.partial && <p className="mt-1 text-[9px] text-brown-light/45">这条只记了部分分类，条里只画已记录的部分，百分比只按这部分算。</p>}
    </div>}
    <div className="mt-1.5 flex flex-wrap gap-1">
      <Badge name="表情菜单" value={card.sticker} tone={carriedTone.sticker} dot="bg-amber" />
      <Badge name="智能家居目录" value={card.smartHome} tone={carriedTone.smartHome} dot="bg-mint" />
      <Badge name="相关记忆" value={card.memory} tone={carriedTone.memory} dot="bg-lavender" />
    </div>
    {card.fixed && <div className="mt-1.5 space-y-1">
      <div className="text-[9px] text-brown-light/55">固定设定（角色卡、技艺等）另有 {number(card.fixed.total)} 字
        {card.fixed.parts.length > 0 && <>：{card.fixed.parts.map(part => `${part.label} ${number(part.chars)}字`).join(' · ')}</>}
      </div>
      {card.fixed.parts.length > 0 && <StackedBar parts={card.fixed.parts} name="固定设定" thin />}
    </div>}
  </li>;
}

/** 挂载及切角色读取一次，刷新沿用既有只读查询；无模型请求或轮询。 */
export function RecentReplyCompositionReport({ roleId }: { roleId: string }) {
  const detailsId = useId();
  const [expandedRole, setExpandedRole] = useState<string | null>(null);
  const expanded = expandedRole === roleId;
  const [state, setState] = useState<{ roleId: string; report: RecentReplyReport; at: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const activeRole = useRef(roleId);
  const sequence = useRef(0);
  const requested = useRef('');
  activeRole.current = roleId;
  const data = state?.roleId === roleId ? state : null;
  const summary = data ? aggregateReplyComposition(data.report) : null;
  const table = data ? newWriteTable(data.report) : null;
  const load = useCallback(async () => {
    const id = ++sequence.current;
    requested.current = roleId;
    setLoading(true);
    setError('');
    setState(null);
    try {
      const payload = await fetchSubQuota(BODY);
      if (id !== sequence.current || activeRole.current !== roleId) return;
      if (!payload || (!payload.stats && !payload.codex && !payload.apiUsage)) throw new Error('unavailable');
      setState({ roleId, report: recentReplyComposition(payload, roleId), at: Date.now() });
    } catch {
      if (id === sequence.current && activeRole.current === roleId) setError('本次读取失败，点击刷新重试；未使用旧数据冒充当前报告。');
    } finally {
      if (id === sequence.current && activeRole.current === roleId) setLoading(false);
    }
  }, [roleId]);
  useEffect(() => {
    activeRole.current = roleId;
    setExpandedRole(null);
    if (requested.current !== roleId) void load();
    return () => { activeRole.current = ''; };
  }, [roleId, load]);
  return <section aria-label="最近5条成分报告" className="min-w-0 rounded-xl border border-accent/16 bg-cream/12 p-2">
    <details key={roleId} className="group/report">
    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <h3 className="text-[11px] font-medium text-brown">② 最近5条成分报告</h3>
        <span className="rounded-full bg-accent/15 px-1.5 py-px text-[9px] font-medium text-accent-dim">新写成分表</span>
      </div>
      <ChevronDown size={12} aria-hidden="true" className="shrink-0 text-brown-light/40 transition-transform group-open/report:rotate-180" />
    </summary>
    <div className="hidden group-open/report:block">
    <div className="mt-2 flex justify-end">
      <button type="button" disabled={loading} onClick={() => void load()}
        className="shrink-0 rounded-lg border border-accent/20 px-2 py-1 text-[10px] text-brown disabled:opacity-45">
        {loading ? '读取中…' : '刷新报告'}
      </button>
    </div>
    <div className="mt-2 space-y-2 text-[10px] leading-relaxed text-brown-light/70">
      <p className="text-[9px] text-brown-light/45">{data ? new Date(data.at).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) + ' 读取' : '只读现有账本'}</p>
      {loading && <p role="status">正在读取…</p>}
      {error && <p role="status">{error}</p>}
      {data?.report.claudeUnavailable && <p>Claude 当前身份无法确认，已隔离旧 Claude 记录。</p>}
      {data && data.report.rows.length === 0 && <p>暂无可确认的聊天记录</p>}
      {table && table.sampleSize > 0 && <>
        <p className="rounded-lg bg-accent/10 px-2 py-1.5 text-[11px] font-medium leading-snug text-brown">{newWriteHeadline(table)}</p>
        <ol className="space-y-1.5">{table.cards.map((card, index) => <NewWriteCard key={card.key} card={card} index={index} />)}</ol>
        <p className="text-[9px] text-brown-light/45">成分按字数拆分，新写按 token 计，两种单位不能相加。</p>
      </>}
    </div>
    <button type="button" aria-expanded={expanded} aria-controls={detailsId}
      onClick={() => setExpandedRole(expanded ? null : roleId)}
      className="mt-2 flex appearance-none items-center gap-1 rounded-none border-0 bg-transparent p-0 text-[9px] font-normal text-brown-light/40 shadow-none">
      {expanded ? '收起详细数字' : '看详细数字'}
      <ChevronDown size={12} aria-hidden="true" className={`transition-transform ${expanded ? 'rotate-180' : ''}`} />
    </button>
    <div id={detailsId} hidden={!expanded} className="mt-2 space-y-2 text-[10px] leading-relaxed text-brown-light/70">
      {summary && summary.sampleSize > 0 && <>
        <section className="min-w-0 rounded-lg border border-accent/12 p-2">
          <h4 className="font-medium text-brown">各类内容字数（组装字符）· 最近{summary.sampleSize}条</h4>
          {summary.characters.map(group => <div key={group.title} className="mt-2">
            <p className="font-medium text-brown">{group.title} · {group.sampleSize}条</p>
            <SummaryTable title="组装字符" items={[group.total, ...group.items]} sampleSize={group.sampleSize} unit="字符" />
          </div>)}
        </section>
        <details className="min-w-0 rounded-lg border border-accent/12 p-2">
          <summary className="cursor-pointer font-medium text-brown">token 汇总（各通道输入、缓存、输出）· 最近{summary.sampleSize}条</summary>
          <div className="mt-2 space-y-2">{summary.tokens.map(group => <section key={group.channel}>
            <h4 className="font-medium text-brown">{labels[group.channel]} · {group.sampleSize}条</h4>
            <SummaryTable title="本轮 token" items={group.items} sampleSize={group.sampleSize} unit="token" />
          </section>)}</div>
        </details>
        <details className="min-w-0 rounded-lg border border-accent/12 p-2">
          <summary className="cursor-pointer font-medium text-brown">实发与省略（字符）</summary>
          <SummaryTable title="实发与省略（字符）" items={summary.delivery} sampleSize={summary.sampleSize} unit="字符" />
        </details>
      </>}
    </div>
    </div>
    </details>
  </section>;
}
