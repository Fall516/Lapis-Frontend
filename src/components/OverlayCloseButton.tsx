import { X } from 'lucide-react';

export function OverlayCloseButton({
  onClose,
  disabled = false,
  label = '关闭弹窗',
  className = '',
}: {
  onClose: () => void;
  disabled?: boolean;
  label?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClose}
      disabled={disabled}
      aria-label={label}
      title="关闭"
      className={`absolute right-3 top-3 z-20 min-w-9 min-h-9 inline-flex items-center justify-center rounded-full
                  bg-white/55 dark:bg-black/20 text-brown-light/70 hover:text-brown active:scale-95
                  disabled:opacity-35 disabled:pointer-events-none transition ${className}`}
    >
      <X size={18} />
    </button>
  );
}
