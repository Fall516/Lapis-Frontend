import { useState } from 'react';

/**
 * 统一「保存」按钮：点了先变绿+「已保存 ✓」给点击反馈，短暂停留后再执行真正的保存(onSave)。
 * onSave 里可包含关闭弹窗等逻辑——反馈会先显示再执行，用户能看见"保存成功"。
 * 用法：<SaveButton onSave={save} className="flex-1 py-2.5 rounded-xl bg-accent text-white ..." />
 */
export function SaveButton({ onSave, className = '', label = '保存', savedLabel = '已保存 ✓', disabled = false }:
  { onSave: () => void; className?: string; label?: string; savedLabel?: string; disabled?: boolean }) {
  const [saved, setSaved] = useState(false);
  return (
    <button
      disabled={disabled || saved}
      onClick={() => { if (saved) return; setSaved(true); setTimeout(() => onSave(), 480); }}
      className={`${className} transition-colors ${saved ? '!bg-mint !text-white' : ''}`}
    >
      {/* 一三三〇批：保存成功文案弹跳落定（pop-in，motion-off 下退化为直接出现，绿色反馈不变） */}
      {saved ? <span className="animate-pop-in">{savedLabel}</span> : label}
    </button>
  );
}
