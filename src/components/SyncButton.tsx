import { useState } from 'react';
import { RefreshCw, Loader2, Check, AlertCircle } from 'lucide-react';
import { useChatStore } from '../stores/chatStore';
import { supabase } from '../utils/supabase';

interface QuickAIConfig {
  task: string;
  schema: Record<string, string>;
  table: string;
  extraFields?: Record<string, unknown>;
}

interface SyncButtonProps {
  label?: string;
  prompt: string;
  quickAI?: QuickAIConfig;
}

export function SyncButton({ label = '更新', prompt, quickAI }: SyncButtonProps) {
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');

  const handleSync = async () => {
    setStatus('sending');

    if (quickAI) {
      try {
        const resp = await fetch('/api/quick-ai', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ task: quickAI.task, schema: quickAI.schema }),
        });

        if (!resp.ok) {
          // 五〇九〇批：403（quick-ai上闸后无钥设备）与503（直连未启用）同走聊天静默兜底——
          // 对用户这两种情况等价于"快通道没开"，让name经正常聊天路把事办了，不甩"失败"红脸。
          const fallback = resp.status === 503 || resp.status === 403;
          if (fallback) {
            const { sendSilent } = useChatStore.getState();
            if (sendSilent) sendSilent(prompt);
            setStatus('sent');
            setTimeout(() => setStatus('idle'), 3000);
            return;
          }
          throw new Error(`API ${resp.status}`);
        }

        const { data } = await resp.json();
        const row = { ...data, ...quickAI.extraFields };
        const { error } = await supabase.from(quickAI.table).insert(row);
        if (error) throw error;

        setStatus('sent');
        setTimeout(() => setStatus('idle'), 3000);
      } catch (err) {
        console.error('[SyncButton quick-ai]', err);
        setStatus('error');
        setTimeout(() => setStatus('idle'), 3000);
      }
      return;
    }

    const { sendSilent } = useChatStore.getState();
    if (sendSilent) sendSilent(prompt);
    setStatus('sent');
    setTimeout(() => setStatus('idle'), 3000);
  };

  return (
    <button
      onClick={handleSync}
      disabled={status !== 'idle'}
      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold/10 text-gold text-xs font-medium hover:bg-gold/20 transition-colors disabled:opacity-50"
    >
      {status === 'sending' ? (
        <><Loader2 size={12} className="animate-spin" /> 发送中...</>
      ) : status === 'sent' ? (
        // 一三三〇批：完成/失败图标弹跳落定（pop-in；motion-off 下直接出现）
        <><Check size={12} className="animate-pop-in" /> 已完成</>
      ) : status === 'error' ? (
        <><AlertCircle size={12} className="animate-pop-in" /> 失败</>
      ) : (
        <><RefreshCw size={12} /> {label}</>
      )}
    </button>
  );
}
