import type { ReactNode } from 'react';
import { NumInput } from '../NumInput';
import { Expl } from '../Expl';

export function QuotaSettingCard({ title, enabled, onToggle, children, explanation, summary, status }: {
  title: string; enabled?: boolean; onToggle?: () => void; children?: ReactNode; explanation: ReactNode; summary?: string; status?: ReactNode;
}) {
  return <section className="quota-setting-card min-w-0 rounded-xl border border-accent/15 bg-cream/60 p-3 dark:bg-white/[0.035]">
    <div className="flex min-w-0 items-center justify-between gap-3">
      <h4 className="min-w-0 text-[12px] font-medium leading-5 text-brown">{title}</h4>
      {onToggle && <button type="button" role="switch" aria-checked={enabled} aria-label={title}
        onClick={onToggle} className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${enabled ? 'bg-accent' : 'bg-cream-dark'}`}>
        <span className={`toggle-thumb absolute top-1 h-4 w-4 rounded-full shadow-sm transition-transform ${enabled ? 'translate-x-5 left-0' : 'translate-x-1 left-0'}`} />
      </button>}
    </div>
    {summary !== undefined ? <details className="group/control mt-1.5">
      <summary className="flex min-h-7 cursor-pointer list-none items-start justify-between gap-2 text-[11px] leading-5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 text-brown-light">{summary}</span>
        <span className="shrink-0 text-[10px] text-accent"><span className="group-open/control:hidden">调整</span><span className="hidden group-open/control:inline">收起</span> <span className="inline-block transition-transform group-open/control:rotate-90">›</span></span>
      </summary>
      <div className="mt-2.5 hidden space-y-2.5 border-t border-accent/10 pt-2.5 group-open/control:block">
        {children}
        <Expl text={explanation} />
      </div>
    </details> : <>
      {children && <div className="mt-3 space-y-2.5">{children}</div>}
      <Expl className="mt-2.5" text={explanation} />
    </>}
    {status && <div className="mt-1.5">{status}</div>}
  </section>;
}

export function QuotaNumberField({ label, unit, value, onNum, min = 0, max, step }: {
  label: string; unit: string; value: number; onNum: (value: number) => void; min?: number; max?: number; step?: number | 'any';
}) {
  return <label className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-[11px] leading-5 text-brown-light">
    <span className="min-w-0">{label}</span>
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
      <NumInput aria-label={label} min={min} max={max} step={step} value={value} onNum={onNum}
        className="w-[4.5rem] rounded-lg border border-accent/20 bg-white px-2 py-1.5 text-center text-[13px] tabular-nums text-brown outline-none focus:border-accent dark:bg-[#1c1a17]" />
      <span className="min-w-[2rem] text-[10px]">{unit}</span>
    </span>
  </label>;
}
