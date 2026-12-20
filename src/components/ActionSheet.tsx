import { createPortal } from 'react-dom';
import { OverlayCloseButton } from './OverlayCloseButton';
import { useMotionPresence } from './MotionCollapse';

// 可复用的"下栏"底部动作菜单(参考 Tavo)。普通动作叠成一张卡，破坏性(danger)动作单独分一张卡。
export interface SheetAction {
  label: string;
  onClick: () => void;
  danger?: boolean;
}

export function ActionSheet({ open, onClose, title, actions }: {
  open: boolean;
  onClose: () => void;
  title?: string;
  actions: SheetAction[];
}) {
  const { present, visible } = useMotionPresence(open);
  if (!present) return null;
  const normal = actions.filter((a) => !a.danger);
  const danger = actions.filter((a) => a.danger);
  return createPortal(
    // 一〇一七批·B3：全局弹窗规格①——居中（不再贴底弹出）、整屏磨砂不变暗、卡片半透明磨砂。
    <div className="motion-overlay fixed inset-0 z-[60] flex items-center justify-center p-4 pgy-overlay" data-open={visible ? 'true' : 'false'} onClick={onClose}>
      <div className="motion-sheet-surface relative w-full max-w-sm p-3 pt-12 pb-5 space-y-2.5" onClick={(e) => e.stopPropagation()}>
        <OverlayCloseButton onClose={onClose} className="right-3 top-2 bg-white/80" label="关闭操作菜单" />
        {title && <div className="text-center text-[11px] text-brown-light/70 dark:text-[#e4ddd4]/70 pb-0.5">{title}</div>}
        <div className="rounded-2xl overflow-hidden modal-sheet backdrop-blur-xl border modal-line">
          {normal.map((a, i) => (
            <button
              key={i}
              onClick={() => { onClose(); a.onClick(); }}
              className={`w-full py-3.5 text-[15px] text-brown active:bg-cream-dark/20 transition-colors ${i > 0 ? 'border-t border-accent/12 dark:border-accent/10' : ''}`}
            >
              {a.label}
            </button>
          ))}
        </div>
        {danger.map((a, i) => (
          <button
            key={i}
            onClick={() => { onClose(); a.onClick(); }}
            className="w-full py-3.5 rounded-2xl modal-sheet backdrop-blur-xl text-[15px] text-rose-warm font-medium active:bg-cream-dark/20 transition-colors border border-rose-warm/25"
          >
            {a.label}
          </button>
        ))}
        <button onClick={onClose} className="w-full py-3.5 rounded-2xl modal-sheet backdrop-blur-xl text-[15px] text-brown-light/60 border modal-line">取消</button>
      </div>
    </div>,
    document.body,
  );
}
