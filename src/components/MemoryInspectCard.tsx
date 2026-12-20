import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { useEffect, useState } from 'react';
import { Stethoscope, Play, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import { supabase } from '../utils/supabase';
import { memInsert } from '../utils/memoryService';
import { resolveRoleCreativeConn, resolveSystemAiConn } from '../utils/summaryGen';
import { bgSessionConvKey } from '../utils/distillSessionKey';
import { selectMemoryAiConnection } from '../utils/memoryTaskRouting';
import { useAppStore } from '../stores/appStore';
import { Expl } from './Expl';

// B4 记忆质量巡检（记忆中心的一张折叠小卡）：
// 服务器每晚凌晨4:30用系统AI通道(建议硅基流动免费模型)把记忆库扫一遍，标出 重复/矛盾/过期；
// 这里看报告、勾选、批准清理——删除只在用户点了确认之后由本机执行，服务器只出报告不动库。
// 密钥与查岗/备份共用（localStorage 'peek-key'）。

const KEY_LS = 'peek-key';

interface Finding { type: 'dup' | 'conflict' | 'expired' | 'cluster'; aiId: string; ids: number[]; excerpts: string[]; reason?: string }
interface StructuralAlert { code: 'recent-fold'; aiId: string; severity: 'warning'; count: number; detail: string }
interface Status { configured: boolean; enabled: boolean; model: string; running: boolean; lastRunAt: number; lastError: string; report: { generatedAt: number; scanned: number; findings: Finding[]; structuralAlerts?: StructuralAlert[]; note?: string } | null }

const TYPE_LABEL: Record<Finding['type'], { name: string; color: string }> = {
  dup: { name: '重复', color: 'text-gold' },
  conflict: { name: '矛盾', color: 'text-maple' },
  expired: { name: '过期', color: 'text-brown-light/60' },
  cluster: { name: '可归拢', color: 'text-sage' }, // B5(一三八批)：同主题散记忆，勾选=并成一条、原件转归档(不删)
};

export function MemoryInspectCard({ onCleaned }: { onCleaned?: () => void }) {
  const roles = useAppStore((s) => s.roles);
  const [open, setOpen] = useState(false);
  const [st, setSt] = useState<Status | null>(null);
  const [note, setNote] = useState('');
  const [checked, setChecked] = useState<Record<string, boolean>>({}); // findingKey -> 选中要清理
  const [confirming, setConfirming] = useState(false);
  const key = (localStorage.getItem(KEY_LS) || '').trim();

  const load = async () => {
    if (!key) return;
    try {
      const r = await fetch(`/api/memory-inspect/status?key=${encodeURIComponent(key)}`);
      const d = await r.json();
      if (r.ok) setSt(d);
    } catch { /* 网络失败下次再说 */ }
  };
  useEffect(() => { if (open) void load(); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const flash = (m: string) => { setNote(m); setTimeout(() => setNote(''), 4000); };

  const pushConfig = async (enabled: boolean) => {
    const sys = resolveSystemAiConn();
    if (!sys) { flash('先到 设置→系统AI 配一条通道（建议硅基流动免费模型），巡检用它跑'); return; }
    try {
      const r = await fetch(`/api/memory-inspect/config?key=${encodeURIComponent(key)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled, baseUrl: sys.baseUrl, apiKey: sys.apiKey, model: sys.modelOverride || sys.model }),
      });
      if (r.ok) { flash(enabled ? '夜间巡检已开启（每天凌晨4:30低峰自动跑）' : '夜间巡检已关'); void load(); }
      else flash('没保存成功（密钥不对？）');
    } catch { flash('网络请求没发出去'); }
  };

  const runNow = async () => {
    try {
      const r = await fetch(`/api/memory-inspect/run?key=${encodeURIComponent(key)}`, { method: 'POST' });
      const d = await r.json();
      flash(d.msg || '已触发');
      setTimeout(() => void load(), 90 * 1000);
    } catch { flash('网络请求没发出去'); }
  };

  // 默认勾选建议：重复组=留第一条删其余（二一三批起服务器把信息最全的排在第一位）；过期=删；矛盾=默认不勾（需要人判断留哪边）
  const suggestIds = (f: Finding): number[] => f.type === 'dup' ? f.ids.slice(1) : f.type === 'expired' ? f.ids : [];
  const fKey = (f: Finding, i: number) => `${f.type}-${i}-${f.ids.join(',')}`;

  // B5 归拢：报告仍可由系统 AI 只读分析；真正把多条记忆并成一条会决定留下什么，必须由该角色本人完成。
  // 原件只转 archived、不删除，摘要确认落库后才收纳。请求仍经本站 relay 转发，角色若走订阅桥接也不会从手机直连内网端口。
  const mergeCluster = async (f: Finding): Promise<boolean> => {
    const { data, error } = await supabase.from('companion_memory')
      .select('id, content, importance, created_at').in('id', f.ids);
    if (error || !data || data.length < 2) return false;
    const src = data.map((r: any) => `[${String(r.created_at).slice(0, 10)}] ${r.content}`).join('\n');
    const mergePayload = src.slice(0, 3000);
    try {
      const role = roles.find((item) => item.id === f.aiId);
      const conn = selectMemoryAiConnection('cluster-merge', resolveRoleCreativeConn(f.aiId), null);
      if (!conn) return false;
      const resp = await fetchRelayCompletion('/api/relay-complete', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: conn.baseUrl, apiKey: conn.apiKey, model: conn.model,
          system: `你是「${role?.name || '这个角色'}」。下面几条是你自己记下的同主题零散记忆。由你决定怎样把它们并成一条凝练记忆：保留具体细节、时间线索、情感关系和有分量的原话，按时间自然叙述，不要编造，不要加标签或前缀。只输出并后的记忆正文。`,
          messages: [{ role: 'user', content: mergePayload }],
          maxTokens: 450,
          purpose: 'memory-inspect-background',
          conversationKey: bgSessionConvKey(`bg:mem-merge:${f.aiId}`, mergePayload.length),
        }),
        // 一一三〇批·会话钥匙：用户一口气归拢好几组时 system 恒定，挂 2 小时块钥匙让订阅桥接链式续会话
        // 不整包重开；键式与服务器 bgConvKey 一致，与夜间巡检 mem-inspect 分线（system 形状不同不混线程）。
        // 一七八〇批·代际封顶：各组归拢内容彼此独立（各并各的簇），旧组历史对新组零贡献——重归拢夜
        // 一口气几十组会滚出大包袱读租。同 distill/turngate 一味药：装满 2 万字符换代，轻负载钥匙
        // 与一一三〇批旧格式逐字节相同（<base>:<块>），零行为变化。
      }, { fetcher: fetch });
      const d = await resp.json().catch(() => ({}));
      if (!resp.ok) return false;
      const usage = d?.usage;
      if (usage) useAppStore.getState().addRelayTokenUsage(usage, f.aiId);
      const merged = String(d.text || '').trim();
      if (merged.length < 20) return false;
      const imp = Math.max(6, ...data.map((x: any) => Number(x.importance) || 0));
      // 一六二批体检修复：写入收口到 memInsert（三重去重）+ source_id 按 id 组幂等——
      // 同一组归拢点两次/归档失败后重试，都只会存一份，不再重复入库（原来是裸 insert + Date.now() 不幂等）。
      const sourceId = `cluster:${[...f.ids].sort((a, b) => a - b).join('-')}`;
      const stored = await memInsert(f.aiId, [{
        ai_id: f.aiId, category: '归拢', content: merged.slice(0, 1200), importance: imp, archived: false,
        source_id: sourceId,
      }]);
      if (!stored) return false;
      const { data: summary, error: summaryError } = await supabase.from('companion_memory').select('id')
        .eq('ai_id', f.aiId).eq('archived', false).eq('source_id', sourceId).limit(1)
        .abortSignal(AbortSignal.timeout(6000));
      if (summaryError || !summary?.length) return false;
      const { data: archivedRows, error: archiveError } = await supabase.from('companion_memory')
        .update({ archived: true, embedding: null }).in('id', f.ids).select('id,archived'); // 一九四批：归档顺手清向量
      if (archiveError) return false;
      const archivedIds = new Set((archivedRows || []).filter((row: any) => row.archived === true).map((row: any) => Number(row.id)));
      return f.ids.every((id) => archivedIds.has(Number(id)));
    } catch { return false; }
  };

  // 二一一批：报告是服务器上的静态文件——光删记忆它不会自己变短（用户0718实锤"一键处理完98项还在"）。
  // 处理成功的项按指纹报回服务器，从报告里划掉，刷回来才是真少了。
  const fp = (f: Finding) => `${f.type}:${f.aiId}:${[...f.ids].sort((a, b) => a - b).join('-')}`;

  const doClean = async () => {
    if (!st?.report) return;
    const ids: number[] = [];
    const clusters: Finding[] = [];
    const delFindings: Finding[] = [];
    st.report.findings.forEach((f, i) => {
      if (!checked[fKey(f, i)]) return;
      if (f.type === 'cluster') clusters.push(f);
      else { ids.push(...suggestIds(f)); delFindings.push(f); }
    });
    const uniq = [...new Set(ids)];
    if (!uniq.length && !clusters.length) { flash('没有勾选任何可处理项'); setConfirming(false); return; }
    setConfirming(false);
    let cleaned = 0; let mergedOk = 0;
    const doneFps: string[] = [];
    if (uniq.length) {
      // “清理”只让重复影子退出活跃召回，原文仍可备份/追溯；永久不做不可恢复硬删。
      const { error } = await supabase.from('companion_memory').update({ archived: true, embedding: null }).in('id', uniq);
      if (error) { flash(`清理失败：${error.message}`); return; }
      cleaned = uniq.length;
      doneFps.push(...delFindings.map(fp));
    }
    for (const f of clusters) { if (await mergeCluster(f)) { mergedOk += 1; doneFps.push(fp(f)); } }
    if (doneFps.length && key) {
      try {
        await fetch(`/api/memory-inspect/resolve?key=${encodeURIComponent(key)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fingerprints: doneFps }),
        });
      } catch { /* 划不掉下次巡检也会重新生成，不拦流程 */ }
    }
    const mergeFailMsg = clusters.length && mergedOk < clusters.length
      ? `归拢${clusters.length - mergedOk}组没成功（角色通道没配好或暂时没应答，稍后再试）` : '';
    flash([cleaned ? `清理 ${cleaned} 条` : '', mergedOk ? `归拢 ${mergedOk} 组（原件转归档，随时可翻）` : '', mergeFailMsg].filter(Boolean).join('；') || '完成');
    setChecked({});
    onCleaned?.();
    void load();
  };

  const roleName = (id: string) => roles.find((r) => r.id === id)?.name || id;
  const rep = st?.report;

  // 二一〇批·用户点名"条目多到划半天+要一条一条勾"：全选/一键智能处理。
  // "可处理"=重复(留第一条删其余)/过期(删)/可归拢(并条转归档)；矛盾项本来就禁勾(要人定夺)，全选自动跳过。
  const actionable = (f: Finding) => f.type === 'cluster' || suggestIds(f).length > 0;
  const actionableKeys = rep ? rep.findings.map((f, i) => (actionable(f) ? fKey(f, i) : '')).filter(Boolean) : [];
  const selectedCount = actionableKeys.filter((k) => checked[k]).length;
  const allSelected = actionableKeys.length > 0 && selectedCount === actionableKeys.length;
  const toggleAll = () => {
    if (allSelected) { setChecked({}); return; }
    const m: Record<string, boolean> = {};
    actionableKeys.forEach((k) => { m[k] = true; });
    setChecked(m);
  };
  // 一键智能处理=按每类的稳妥默认全选上，直接进确认（还差用户最后一下确认才真动手）
  // 二一三批：点完必须说清"还差一下确认"——用户0718反馈"点了智能处理却没处理"，一半是没发现按钮变成了确认键
  const smartAll = () => {
    if (!selectedCount) {
      const m: Record<string, boolean> = {};
      actionableKeys.forEach((k) => { m[k] = true; });
      setChecked(m);
    }
    setConfirming(true);
    flash('已自动勾好稳妥可处理的项——再点一次右边的红色确认键，才会真的动手');
  };

  return (
    <div className="rounded-2xl bg-white/55 dark:bg-[#1c1a17]/50 border border-cream-dark/25 dark:border-accent/12 backdrop-blur-sm">
      <button onClick={() => setOpen(!open)} className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-[12.5px] text-brown">
        <Stethoscope size={14} className="text-mint" />
        夜间记忆巡检
        {st?.enabled && <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-mint/12 text-mint">开</span>}
        {rep && rep.findings.length > 0 && <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-gold/15 text-gold">{rep.findings.length} 项待看</span>}
        {open ? <ChevronUp size={14} className="ml-auto text-brown-light/30" /> : <ChevronDown size={14} className="ml-auto text-brown-light/30" />}
      </button>
      {open && (
        <div className="px-3.5 pb-3.5 space-y-3">
          {/* 七八〇批：说明收进可折叠，文案未改 */}
          <Expl summary="它做什么、动不动我的记忆？">
            每天凌晨低峰，用系统AI通道（免费模型就行）只读扫描记忆库，把「重复 / 矛盾 / 过期 / 可归拢」挑出来给你过目——<b>报告不改记忆，动不动手全由你勾选决定</b>；真正归拢时由对应角色自己的通道决定怎样保留，原件只转归档（不删）。
          </Expl>
          {!key && <div className="text-[10.5px] text-maple">先到 漫游→详细查岗 里填一次接入密钥（和查岗/备份共用），这里就能用了。</div>}
          {key && (
            <div className="flex items-center gap-2 flex-wrap">
              <button onClick={() => pushConfig(!st?.enabled)} className={`px-3 py-1.5 rounded-xl text-[11px] ${st?.enabled ? 'bg-mint/15 text-mint' : 'bg-cream-dark/15 dark:bg-white/[0.06] text-brown-light/60'}`}>
                {st?.enabled ? '夜间自动巡检：开' : '夜间自动巡检：关'}
              </button>
              <button onClick={runNow} disabled={st?.running} className="px-3 py-1.5 rounded-xl text-[11px] bg-accent/10 text-accent disabled:opacity-40 flex items-center gap-1">
                <Play size={11} /> {st?.running ? '正在巡检…' : '立即巡检'}
              </button>
              <button onClick={() => void load()} className="p-1.5 rounded-xl text-brown-light/30 hover:text-accent"><RefreshCw size={12} /></button>
              {st?.lastRunAt ? <span className="text-[9.5px] text-brown-light/35">上次：{new Date(st.lastRunAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span> : null}
            </div>
          )}
          {note && <div className="text-[10.5px] text-accent/85">{note}</div>}
          {st?.lastError && <div className="text-[10px] text-maple/80">上次巡检小状况：{st.lastError}</div>}

          {rep && (
            <div className="space-y-2">
              <div className="text-[10px] text-brown-light/40">
                {new Date(rep.generatedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · 扫了 {rep.scanned} 条{rep.note ? ` · ${rep.note}` : ''}
              </div>
              {(rep.structuralAlerts || []).map((alert, i) => (
                <div key={`${alert.code}-${alert.aiId}-${i}`} className="rounded-xl border border-maple/20 bg-maple/8 px-2.5 py-2 text-[10.5px] leading-relaxed">
                  <span className="font-medium text-maple">[结构告警]</span>
                  <span className="text-brown-light/55"> {roleName(alert.aiId)} · {alert.detail}</span>
                </div>
              ))}
              {/* 二一〇批：操作按钮放列表顶上（不用划到底），列表限高自己滚 */}
              {rep.findings.length > 0 && (
                <div className="flex items-center gap-2">
                  <button onClick={toggleAll} className={`px-3 py-1.5 rounded-xl text-[11px] shrink-0 ${allSelected ? 'bg-accent/12 text-accent' : 'bg-cream-dark/15 dark:bg-white/[0.06] text-brown-light/60'}`}>
                    {allSelected ? '取消全选' : `全选（${actionableKeys.length}项可处理）`}
                  </button>
                  {confirming
                    ? <button onClick={doClean} className="flex-1 py-1.5 rounded-xl bg-maple/85 text-white text-[11px]">确认处理{selectedCount}项？（清理=真删；归拢=转归档）</button>
                    : <button onClick={smartAll} className="flex-1 py-1.5 rounded-xl bg-accent/12 text-accent text-[11px]">{selectedCount ? `处理勾选的${selectedCount}项` : '一键智能处理'}</button>}
                </div>
              )}
              {rep.findings.length > 0 && actionableKeys.length < rep.findings.length && (
                <div className="text-[9.5px] text-brown-light/40">矛盾项不进全选——两边留哪条要你自己定，去记忆列表里处理。</div>
              )}
              <div className="max-h-[45vh] overflow-y-auto space-y-2 overscroll-contain">
              {rep.findings.map((f, i) => {
                const k = fKey(f, i);
                const t = TYPE_LABEL[f.type];
                const delCount = suggestIds(f).length;
                return (
                  <label key={k} className="flex gap-2 items-start rounded-xl bg-cream-dark/8 dark:bg-white/[0.04] px-2.5 py-2 cursor-pointer">
                    <input type="checkbox" checked={!!checked[k]} onChange={(e) => setChecked((m) => ({ ...m, [k]: e.target.checked }))} className="mt-0.5 accent-[#bf8568]" disabled={delCount === 0 && f.type !== 'cluster'} />
                    <div className="min-w-0 text-[10.5px] leading-relaxed">
                      <span className={`${t.color} font-medium`}>[{t.name}]</span>
                      <span className="text-brown-light/40"> {roleName(f.aiId)} · {f.reason || ''}{f.type === 'cluster' ? `（勾选=把这${f.ids.length}条并成一条，原件转归档不删）` : delCount > 0 ? `（勾选=清理${delCount}条${f.type === 'dup' ? '，保留信息最全那条' : ''}）` : '（矛盾项请到记忆列表里自行定夺留哪条）'}</span>
                      {f.excerpts.map((ex, j) => (
                        <div key={j} className="text-brown-light/60 truncate">· {ex}</div>
                      ))}
                    </div>
                  </label>
                );
              })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
