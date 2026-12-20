import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import type { GptReasoningEffort, ClaudeReasoningEffort } from '../stores/appStore';
import { RoleReasoningControls, RoleReasoningSaveStatus } from './RoleReasoningControls';
import {
  chatModelLabel,
  chatModelWithEffortLabel,
  GPT_REASONING_EFFORT_OPTIONS,
} from '../utils/modelOwners';
import type { PickOption } from './RolePickerModal';

export function ModelEffortPickerModal({
  open,
  onClose,
  title = '模型与推理强度',
  options,
  value,
  reasoningEffort,
  showReasoningEffort,
  claudeReasoningEffort, showClaudeReasoningEffort = false, onSelectClaudeEffort,
  showApiThinking = false, apiThinkingEnabled, onApiThinkingChange,
  roleId,
  loading = false,
  error = '',
  onRetry,
  onChangeConnection,
  onSelectModel,
  onSelectEffort,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  options: PickOption[];
  value: string;
  reasoningEffort?: GptReasoningEffort;
  showReasoningEffort: boolean;
  claudeReasoningEffort?: ClaudeReasoningEffort;
  showClaudeReasoningEffort?: boolean;
  onSelectClaudeEffort?: (effort?: ClaudeReasoningEffort) => void;
  showApiThinking?: boolean; apiThinkingEnabled?: boolean;
  roleId?: string;
  onApiThinkingChange?: (enabled: boolean) => void;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  onChangeConnection: () => void;
  onSelectModel: (modelId: string) => void;
  onSelectEffort: (effort?: GptReasoningEffort) => void;
}) {
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center pgy-overlay">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative w-full max-w-sm m-5 modal-sheet backdrop-blur-xl rounded-2xl shadow-2xl p-4 max-h-[78vh] overflow-y-auto border modal-line">
        <div className="flex items-center justify-between pb-2">
          <span className="text-[11px] text-brown-light/45">{loading ? '正在读取模型列表…' : title}</span>
          <button onClick={onClose} className="-my-2 -mr-2 min-w-9 min-h-9 inline-flex items-center justify-center text-brown-light/70 hover:text-brown" aria-label="关闭模型与推理强度选择">
            <X size={18} />
          </button>
        </div>

        <button
          type="button"
          onClick={onChangeConnection}
          className="mb-2 w-full rounded-xl px-3 py-2 text-left text-[11px] text-accent transition-colors hover:bg-accent/8"
        >
          ← 先换一条聊天通道
        </button>

        {error && (
          <div className="mb-2 rounded-xl bg-amber-50/60 px-3 py-2 text-[11px] leading-relaxed text-brown dark:bg-amber-900/10" role="status">
            <p>{error}</p>
            {onRetry && <button type="button" disabled={loading} onClick={onRetry}
              className="mt-1 min-h-9 text-accent underline disabled:opacity-50">重试读取模型列表</button>}
          </div>
        )}

        <div className="max-h-[34vh] space-y-1 overflow-y-auto pr-0.5" aria-label="选择聊天模型">
          {options.map((option, i) => {
            const active = value === option.id;
            // 一〇二六：按厂商分组显示组标题；sub=渠道/thinking等用途小字；title=原始id
            const groupHeader = option.vendorLabel && option.vendorLabel !== options[i - 1]?.vendorLabel ? option : null;
            return (
              <div key={option.id || `opt-${i}`}>
                {groupHeader && (
                  <div className="px-3 pt-2 pb-0.5 text-[10px] text-brown-light/40 flex items-baseline gap-1.5">
                    <span className="shrink-0">{groupHeader.vendorLabel}</span>
                    {groupHeader.vendorNote && <span className="min-w-0 text-[10px] text-brown-light/30 truncate" title={groupHeader.vendorNote}>{groupHeader.vendorNote}</span>}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onSelectModel(option.id)}
                  aria-pressed={active}
                  title={option.title}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[13px] transition-colors ${active ? 'bg-accent/15 text-accent' : 'text-brown hover:bg-cream-dark/15 dark:hover:bg-[#1c1a17]'}`}
                >
                  <span className="min-w-0 flex-1 text-left">
                    <span className="block break-words">{option.name}</span>
                    {option.sub && <span className="block text-[10px] text-brown-light/40 leading-snug break-words">{option.sub}</span>}
                  </span>
                  {active && <Check size={15} className="shrink-0" />}
                </button>
              </div>
            );
          })}
          {!loading && !error && options.length === 0 && (
            <div className="px-3 py-4 text-[11px] leading-relaxed text-brown-light/45">这条通道暂时没有返回模型清单，可以先换通道或到角色详细设置里手填模型。</div>
          )}
        </div>

        {showReasoningEffort && value && (
          <div className="mt-3 border-t border-cream-dark/25 pt-3 dark:border-accent/10">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-brown">给 {chatModelLabel(value)} 选择强度</span>
              <span className="text-[10px] text-accent">{chatModelWithEffortLabel(value, reasoningEffort)}</span>
            </div>
            <div className="mt-2 grid grid-cols-5 gap-1" aria-label="选择当前模型的推理强度">
              {GPT_REASONING_EFFORT_OPTIONS.map((option) => {
                const active = reasoningEffort === option.value;
                return (
                  <button
                    type="button"
                    key={option.value || 'auto'}
                    onClick={() => onSelectEffort(option.value)}
                    aria-pressed={active}
                    className={`rounded-lg border px-1 py-1.5 text-[10px] transition active:scale-[0.97] ${active ? 'bg-accent/12 border-accent/30 text-accent' : 'border-cream-dark/25 text-brown-light/55'}`}
                  >
                    {option.value ? option.compactLabel : '自动'}
                  </button>
                );
              })}
            </div>
            <div className="mt-1.5 text-[10px] leading-relaxed text-brown-light/45">推荐日常用“中”，复杂分析用“高/额外高”。强度跟当前模型一起保存在这个角色上，不改变 thinking 显示开关。</div>
          </div>
        )}

        {value && <RoleReasoningControls claude={showClaudeReasoningEffort} effort={claudeReasoningEffort}
          onEffort={onSelectClaudeEffort} api={showApiThinking} apiEnabled={apiThinkingEnabled} onApiEnabled={onApiThinkingChange} />}
        <RoleReasoningSaveStatus roleId={roleId} />
        <button type="button" onClick={onClose} className="mt-3 w-full rounded-xl bg-accent px-3 py-2.5 text-[12px] text-white active:scale-[0.98] transition">
          选好了
        </button>
      </div>
    </div>,
    document.body,
  );
}
