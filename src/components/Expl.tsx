// ── 说明文字收纳（2026-07-10 用户："解释要有，但太多影响观感——不点开就不显示"）──
// 用法：把原来的长说明段落换成 <Expl text="..." />。平时只是一行极小的「ⓘ 说明」，
// 点开显示全文（再点收起）。全站说明文字统一走这个，别再平铺大段小字。
import { useState, type ReactNode } from 'react';
import { ChevronRight, Info } from 'lucide-react';

export function Expl({ text, children, label = '查看说明', summary, className = '' }: { text?: ReactNode; children?: ReactNode; label?: string; summary?: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const content = children ?? text;
  if (content == null) return null;
  if (!open) {
    return (
      <button type="button" aria-expanded={false} onClick={() => setOpen(true)} className={`flex items-center gap-1 text-[10px] text-brown-light/50 hover:text-accent transition-colors ${className}`}>
        <Info size={10} /> {summary || label} <ChevronRight size={10} />
      </button>
    );
  }
  return (
    <div className={`space-y-1 ${className}`}>
      <button type="button" aria-expanded={true} onClick={() => setOpen(false)} className="flex items-center gap-1 text-[10px] text-accent/70">
        <Info size={10} /> 收起说明 <ChevronRight size={10} className="rotate-90" />
      </button>
      <div className="text-left text-[10.5px] text-brown-light/55 leading-relaxed">{content}</div>
    </div>
  );
}
