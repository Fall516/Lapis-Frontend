import { useState } from 'react';
import { X, AlertTriangle } from 'lucide-react';
import { sysAiIncidentCauseLabel, useSysAiHealth } from '../utils/sysAiHealth';

// 系统AI失灵提示条（第九十六批）：主系统AI没响应时亮出来——
// 切到了保底通道就写明"这次是保底在干活"，没配保底就明说"部分后台功能暂停"。
// 用户点名：被切换后一定要显示出来，不然还以为用的是自己选的通道。
// 点 × 只关"这一轮"（downSince 变了=新一轮失灵会再弹）；主通道恢复自动消失。
export function SysAiBanner() {
  const primaryDown = useSysAiHealth((s) => s.primaryDown);
  const downSince = useSysAiHealth((s) => s.downSince);
  const lastEvent = useSysAiHealth((s) => s.lastEvent);
  const incidents = useSysAiHealth((s) => s.incidents);
  const [dismissedAt, setDismissedAt] = useState(0);

  if (!primaryDown || !lastEvent || dismissedAt >= downSince) return null;
  const primaryIncident = incidents.find((row) => row.via === 'primary' && row.outcome === 'failed' && row.at >= downSince - 10_000);
  const fallbackIncident = incidents.find((row) => row.via === 'fallback' && row.outcome === 'failed' && row.at >= downSince - 10_000);
  const primaryCause = sysAiIncidentCauseLabel(primaryIncident);
  const msg = lastEvent.kind === 'fallback'
    ? <>系统AI已配置，但连续两次后台任务没有从主通道取得结果（{primaryCause}）· 本次改由保底<span className="text-accent font-medium">「{lastEvent.detail}」</span></>
    : fallbackIncident
      ? <>系统AI已配置，但这次后台任务的主通道返回错误（{primaryCause}）· 保底任务也失败（{sysAiIncidentCauseLabel(fallbackIncident)}），本次没有生成结果</>
      : primaryIncident
        ? <>系统AI已配置，但连续两次后台任务没有从主通道取得结果（{primaryCause}）· 没有可用保底，本次后台任务暂停</>
        : <>系统AI没有可用配置 · 请到设置→系统AI检查通道、模型和密钥</>;

  // pgy-top-float（四四六〇批）：异常态横幅入顶浮件家族——开屏期/罩子淡出期/悬浮球
  // 展开期统一隐身（二四七〇/四〇〇〇/四四一〇三卷契约罩）。
  return (
    <div
      className="pgy-top-float fixed top-0 inset-x-0 z-[59] flex items-start gap-2 py-2 px-4
                 bg-cream-dark/95 dark:bg-[#1c1a17]/95 backdrop-blur-xl border-b border-rose-warm/35
                 text-[13px] text-brown dark:text-[#e4ddd4] animate-fade-in"
      style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
    >
      <AlertTriangle size={15} className="text-rose-warm shrink-0 mt-[2px]" />
      <span className="min-w-0 flex-1 leading-relaxed text-center">{msg}</span>
      <button onClick={() => setDismissedAt(downSince)} className="-my-2 -mr-2 min-w-9 min-h-9 inline-flex items-center justify-center text-brown-light/70 shrink-0" aria-label="关闭系统AI提示">
        <X size={18} />
      </button>
    </div>
  );
}
