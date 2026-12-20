import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { RoleAvatar } from './RoleAvatar';

export interface PickOption {
  id: string;
  name: string;
  color?: string;
  avatar?: string;
  group?: boolean; // 「全部角色」用群图标
  // 一〇二六·模型选择分组：带 vendorLabel 的选项按厂商连续分组显示组标题；
  // sub=渠道/用途小字，title=悬停看原始模型id。角色选择器不传这三样，渲染和原来一样。
  vendorLabel?: string;
  vendorNote?: string;
  sub?: string;
  title?: string;
}

/**
 * 统一的角色选择弹窗：
 * - 用 createPortal 渲染到 body，避免被父级 overflow-hidden 裁切（主页状态卡就是这么被裁的）。
 * - 半透明 + 背景模糊；右上角 ✕ 可关，点弹窗外面也可关。
 */
export function RolePickerModal({ open, onClose, title = '看哪个角色', options, value, onSelect, noAvatar = false }: {
  open: boolean;
  onClose: () => void;
  title?: string;
  options: PickOption[];
  value: string;
  onSelect: (id: string) => void;
  noAvatar?: boolean; // 通道/非角色选择时不显示头像
}) {
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center pgy-overlay">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative w-full max-w-sm m-5 modal-sheet backdrop-blur-xl rounded-2xl shadow-2xl p-4 max-h-[72vh] overflow-y-auto border modal-line">
        <div className="flex items-center justify-between pb-2">
          <span className="text-[11px] text-brown-light/45">{title}</span>
          <button onClick={onClose} className="-my-2 -mr-2 min-w-9 min-h-9 inline-flex items-center justify-center text-brown-light/70 hover:text-brown" aria-label="关闭角色选择"><X size={18} /></button>
        </div>
        <div className="space-y-1">
          {options.map((r, i) => {
            const active = value === r.id;
            const groupHeader = r.vendorLabel && r.vendorLabel !== options[i - 1]?.vendorLabel ? r : null;
            return (
              <div key={r.id || `opt-${i}`}>
                {groupHeader && (
                  <div className="px-3 pt-2 pb-0.5 text-[10px] text-brown-light/40 flex items-baseline gap-1.5">
                    <span className="shrink-0">{groupHeader.vendorLabel}</span>
                    {groupHeader.vendorNote && <span className="min-w-0 text-[10px] text-brown-light/30 truncate">{groupHeader.vendorNote}</span>}
                  </div>
                )}
                <button
                  onClick={() => { onSelect(r.id); onClose(); }}
                  title={r.title}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[13px] transition-colors ${active ? 'bg-accent/15 text-accent' : 'text-brown hover:bg-cream-dark/15 dark:hover:bg-white/[0.06]'}`}
                >
                  {!noAvatar && <RoleAvatar name={r.name} color={r.color} avatar={r.avatar} group={r.group} size={24} />}
                  <span className="flex-1 min-w-0 text-left">
                    <span className="block">{r.name}</span>
                    {r.sub && <span className="block text-[10px] text-brown-light/40 leading-snug">{r.sub}</span>}
                  </span>
                  {active && <span className="text-accent">✓</span>}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}
