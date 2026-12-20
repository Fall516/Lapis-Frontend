import { useRef } from 'react';
import { createPortal } from 'react-dom';
import { ImagePlus, Pencil, Trash2, X } from 'lucide-react';
import { readImageScaled } from '../utils/image';

// ══ 页面级共享上传器（修"长按后菜单里点上传弹不出文件框"的根因）：
//    隐藏 <input type=file> 以前埋在带长按 handler 的格子容器里——长按后 firedRef=true，
//    菜单里点「上传图片」触发 input.click()，click 冒泡回容器 onClick 被 preventDefault，文件对话框被取消。
//    改成：整页只养一个常驻 input（挂在页面根部、任何长按容器之外）+ targetKey ref，
//    菜单按钮 onClick 里同步 requestUpload(key)（真实手势内 input.click()）再关菜单。
//    顺手把老的"超过5MB静默拒绝"换成自动缩图（≤maxPx、JPEG），修"图太大传不上"的坑。
export function usePageUploader(onDone: (key: string, dataUrl: string) => void, maxPx = 1600) {
  const keyRef = useRef<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const request = (key: string) => {
    keyRef.current = key;
    inputRef.current?.click();
  };
  const input = (
    <input
      ref={inputRef}
      type="file"
      accept="image/*"
      className="hidden"
      onChange={async (e) => {
        const file = e.target.files?.[0];
        const key = keyRef.current;
        e.target.value = '';
        if (!file || !key) return;
        try {
          const url = await readImageScaled(file, maxPx);
          onDone(key, url);
        } catch { /* 读图失败忽略 */ }
      }}
    />
  );
  return { request, input };
}

// ══ 长按格子弹出的小菜单：细线边框 + 半透明模糊卡（同 RolePickerModal 配方，项目弹窗规矩）。
//    为什么必须走菜单：iOS 上"长按定时器 450ms 后直接 fileInput.click()"没有用户手势授权，
//    文件选择器根本弹不出来（表现=长按坏了只响应短按）；改成长按先开这个 React 菜单，
//    用户再点「上传图片」——那一下是真实点击手势，input.click() 才可靠生效。
//    onRename 可选：空间页格子传了就多一项「重命名」（自定义格子下方名字）。
export function TileMenu({ title, hasImage, onUpload, onClear, clearLabel, onRename, onClose }: {
  title?: string;
  hasImage: boolean;
  onUpload: () => void;
  onClear: () => void;
  clearLabel?: string; // 删除项文案可覆盖（日/夜清除语义不同的槽位用，如漫游 hero）
  onRename?: () => void;
  onClose: () => void;
}) {
  return createPortal(
    // stopPropagation：portal 事件会沿 React 树冒泡回长按的那个格子，不拦会把菜单里的点击当成格子短按
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center pgy-overlay"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
    >
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative w-full max-w-[260px] m-6 modal-sheet backdrop-blur-xl rounded-2xl shadow-2xl border modal-line p-2">
        <div className="flex items-center justify-between px-2 pt-1 pb-1.5">
          <span className="text-[9px] text-brown-light/45 tracking-[0.32em] pl-[0.32em] uppercase font-display">{title || 'Photo'}</span>
          <button onClick={onClose} className="-my-2 -mr-2 min-w-9 min-h-9 inline-flex items-center justify-center text-brown-light/70 hover:text-brown" aria-label="关闭图片菜单"><X size={18} /></button>
        </div>
        <button
          onClick={onUpload}
          className="w-full flex items-center gap-2.5 text-left text-[13px] text-brown dark:text-[#f2ead9] px-3 py-2.5 rounded-xl active:bg-accent/10 transition-colors"
        >
          <ImagePlus size={14} className="text-accent" strokeWidth={1.7} /> 上传图片
        </button>
        {hasImage && (
          <button
            onClick={onClear}
            className="w-full flex items-center gap-2.5 text-left text-[13px] text-rose-warm/85 px-3 py-2.5 rounded-xl active:bg-rose-warm/10 transition-colors"
          >
            <Trash2 size={14} strokeWidth={1.7} /> {clearLabel || '删除当前图片'}
          </button>
        )}
        {onRename && (
          <button
            onClick={onRename}
            className="w-full flex items-center gap-2.5 text-left text-[13px] text-brown dark:text-[#f2ead9] px-3 py-2.5 rounded-xl active:bg-accent/10 transition-colors"
          >
            <Pencil size={14} className="text-accent" strokeWidth={1.7} /> 重命名
          </button>
        )}
        <button
          onClick={onClose}
          className="w-full text-center text-[12px] text-brown-light/50 px-3 py-2 rounded-xl active:bg-cream-dark/20 transition-colors"
        >
          取消
        </button>
      </div>
    </div>,
    document.body,
  );
}
