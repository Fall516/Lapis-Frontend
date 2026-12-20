// 一一一〇批·全站搜索框统一外观：放大镜 + 胶囊 + 磨砂玻璃 + 聚焦高亮 + 有内容才出现的清空键。
// 只管外观：value/onChange/onKeyDown/ref 等原生属性原样交给 input；清空键只调用各处传入的原清空路径。
// 样式在 searchField.css，由 main.tsx 全局装载——组件不自带 CSS import（esbuild 隔离打包的组件测试不支持）。
import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';

type SearchFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'className' | 'size' | 'value'> & {
  value: string;
  /** 该处原有的清空路径；不传就不出现清空键。 */
  onClear?: () => void;
  clearLabel?: string;
  /** 替换左侧放大镜（如聊天搜索看上下文时的「返回结果列表」键）。 */
  leading?: ReactNode;
  /** 胶囊内右侧的附加控件（加载圈、「按意思找」等）。 */
  trailing?: ReactNode;
  /** 只放外层布局类（flex-1、mb-3 等），外观由共用 class 决定。 */
  className?: string;
  size?: 'md' | 'sm';
};

export const SearchField = forwardRef<HTMLInputElement, SearchFieldProps>(function SearchField(
  { value, onClear, clearLabel = '清空搜索', leading, trailing, className, size = 'md', ...inputProps },
  ref,
) {
  return (
    <div className={`pgy-search${size === 'sm' ? ' pgy-search-sm' : ''}${className ? ` ${className}` : ''}`}>
      {leading ?? <span className="pgy-search-icon" aria-hidden="true"><Search size={size === 'sm' ? 14 : 15} strokeWidth={2} /></span>}
      <span className="pgy-search-input-frame">
        <input {...inputProps} ref={ref} value={value} className="pgy-search-input" />
      </span>
      {onClear && value ? (
        <button type="button" className="pgy-search-clear" aria-label={clearLabel} title={clearLabel} onClick={onClear}>
          <X size={12} strokeWidth={2.4} />
        </button>
      ) : null}
      {trailing}
    </div>
  );
});
