import { useRef, useState } from 'react';
import { bjDayKey } from '../utils/bjTime.ts';
import { Check, Download, FileCheck2, Home, Loader2, ShieldCheck, Upload } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { useChatStore } from '../stores/chatStore';

interface ReturnPlan {
  planId: string;
  digest: string;
  roleId: string;
  counts: { apply: number; duplicate: number; quarantine: number; skip: number };
  rows: Array<{ action: string; reason: string; content: string; operationId: string }>;
}

async function readApiJson(response: Response): Promise<any> {
  let payload: any = null;
  try { payload = await response.json(); } catch { /* use status fallback */ }
  if (!response.ok) throw new Error(payload?.error || `请求失败（${response.status}）`);
  return payload;
}

async function saveHomecomingJson(value: unknown, filename: string): Promise<boolean> {
  const text = JSON.stringify(value, null, 2);
  const blob = new Blob([text], { type: 'application/json' });
  const w = window as any;
  if (typeof w.showSaveFilePicker === 'function') {
    try {
      const handle = await w.showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: 'Fall单个角色迁移包', accept: { 'application/json': ['.json'] } }],
      });
      const stream = await handle.createWritable();
      await stream.write(blob);
      await stream.close();
      return true;
    } catch (error: any) {
      if (error?.name === 'AbortError') return false;
    }
  }
  try {
    const file = new File([blob], filename, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: filename });
      return true;
    }
  } catch (error: any) {
    if (error?.name === 'AbortError') return false;
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return true;
}

export function HomecomingCard() {
  const currentAiId = useAppStore((state) => state.currentAiId);
  const roles = useAppStore((state) => state.roles);
  const userProfile = useAppStore((state) => state.userProfile);
  const messages = useChatStore((state) => state.messages);
  const [busy, setBusy] = useState<'export' | 'plan' | 'apply' | null>(null);
  const [notice, setNotice] = useState('');
  const [plan, setPlan] = useState<ReturnPlan | null>(null);
  const [applyDone, setApplyDone] = useState<{ applied: number; queued: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const role = roles.find((item) => item.id === currentAiId) || roles[0];

  const exportSnapshot = async () => {
    if (!role) return;
    setBusy('export'); setNotice(''); setPlan(null); setApplyDone(null);
    try {
      const recentMessages = messages
        .filter((message) => !message.roomId && !message.isSystem && (message.aiId || 'companion') === role.id)
        .slice(-80)
        .map(({ id, role: speaker, content, innerVoice, thinking, timestamp }) => ({ id, role: speaker, content, innerVoice, thinking, timestamp }));
      // 只挑身份连续性字段；通道、模型、API连接、头像dataURL、会话和代理都不进入请求。
      const identity = {
        role: { id: role.id, name: role.name, persona: role.persona || '', identityWorldbook: role.identityWorldbook || null },
        userProfile,
      };
      const response = await fetch('/api/homecoming/export', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roleId: role.id, identity, recentMessages }),
      });
      const snapshot = await readApiJson(response);
      const saved = await saveHomecomingJson(snapshot, `pgy-role-transfer-${role.id}-${bjDayKey()}.json`);
      setNotice(saved ? '单个角色迁移包已保存。它含该角色的对话与记忆，请像日记一样妥善保管。' : '已取消保存。');
    } catch (error: any) {
      setNotice(`导出失败：${error?.message || String(error)}`);
    } finally { setBusy(null); }
  };

  const previewReturn = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy('plan'); setNotice(''); setPlan(null); setApplyDone(null);
    try {
      if (file.size > 6 * 1024 * 1024) throw new Error('单个角色迁移包超过6MB上限');
      const snapshot = JSON.parse(await file.text());
      const response = await fetch('/api/homecoming/plan', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(snapshot),
      });
      const result = await readApiJson(response) as ReturnPlan;
      setPlan(result);
      setNotice('签名已核对。请先看预演结果；只有点“确认写回”后才会改动统一经历账。');
    } catch (error: any) {
      setNotice(`预演失败：${error?.message || String(error)}`);
    } finally {
      setBusy(null);
      event.target.value = '';
    }
  };

  const applyReturn = async () => {
    if (!plan) return;
    setBusy('apply'); setNotice(''); setApplyDone(null);
    let cursor = 0;
    let applied = 0;
    let queued = false;
    let retainedCursorRetries = 0;
    try {
      while (true) {
        const response = await fetch('/api/homecoming/apply', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ planId: plan.planId, digest: plan.digest, cursor, confirm: true }),
          signal: AbortSignal.timeout(25_000),
        });
        const result = await readApiJson(response);
        const nextCursor = Number(result.nextCursor ?? cursor);
        if (result.retryable && nextCursor === cursor) {
          queued ||= !!result.queued;
          if (retainedCursorRetries >= 2) {
            throw new Error(`事务闸仍在核对第${cursor + 1}批，游标已安全保留；稍后重新选择同一文件即可从这一批幂等续写`);
          }
          retainedCursorRetries += 1;
          setNotice(`第${cursor + 1}批尚未核验完整，正在自动重试（${retainedCursorRetries}/2）…`);
          await new Promise((resolve) => setTimeout(resolve, retainedCursorRetries * 750));
          continue;
        }
        if (nextCursor <= cursor && !result.complete) throw new Error('服务器未推进写回游标，已停止以避免重复空转');
        applied += Number(result.applied || 0);
        queued ||= !!result.queued;
        cursor = nextCursor;
        retainedCursorRetries = 0;
        if (result.complete) break;
      }
      setApplyDone({ applied, queued });
      setNotice(queued
        ? '已按批次交给统一经历账；短暂断网的部分进入现有持久补写队列。'
        : '角色迁移内容已按批次写入同一套统一经历账。');
      setPlan(null);
    } catch (error: any) {
      setNotice(`写回中断：${error?.message || String(error)}。再次选择文件会重新按来源去重预演。`);
    } finally { setBusy(null); }
  };

  const quarantined = plan?.rows.filter((row) => row.action === 'quarantine').slice(0, 5) || [];

  return (
    <div className="page-card bg-gradient-to-br from-lavender-light/12 to-sky/8 relative overflow-hidden space-y-3">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-lavender/12 flex items-center justify-center shrink-0"><Home size={19} className="text-lavender" /></div>
        <div className="min-w-0">
          <div className="text-[14px] font-medium text-brown">单个角色迁移包</div>
          <div className="text-[11px] leading-relaxed text-brown-light/45 mt-0.5">
            只用于把当前角色的身份与共同经历带到另一台设备；它不是整站备份。导入前会先预演，再把有证据的内容写回同一套记忆。
          </div>
        </div>
      </div>

      <div className="rounded-xl bg-white/35 dark:bg-black/10 px-3 py-2 text-[10px] leading-relaxed text-brown-light/45 flex gap-2">
        <ShieldCheck size={15} className="text-mint shrink-0 mt-0.5" />
        <span>这个小包不含 API、代理或登录密钥；整站数据与密件请用上方“完整备份”或“GitHub 灾备”。离线设备不能直连Claude；回到在线设备后仍走服务器受控美国出口（固定静态 IP）。</span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button onClick={exportSnapshot} disabled={busy !== null}
          className="min-h-[46px] rounded-xl bg-lavender text-white text-[12px] font-medium flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] transition-all">
          {busy === 'export' ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
          导出单个角色
        </button>
        <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={previewReturn} />
        <button onClick={() => fileRef.current?.click()} disabled={busy !== null}
          className="min-h-[46px] rounded-xl bg-sky text-white text-[12px] font-medium flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] transition-all">
          {busy === 'plan' ? <Loader2 size={16} className="animate-spin" /> : <FileCheck2 size={16} />}
          导入角色包并预演
        </button>
      </div>

      {plan && (
        <div className="rounded-xl border border-cream-dark/25 dark:border-accent/15 p-3 space-y-2">
          <div className="text-[11px] font-medium text-brown">预演：可写回 {plan.counts.apply} · 已存在 {plan.counts.duplicate} · 隔离 {plan.counts.quarantine} · 跳过 {plan.counts.skip}</div>
          {quarantined.map((row) => (
            <div key={row.operationId} className="text-[10px] text-rose-warm/80 leading-relaxed">
              隔离：{row.reason} · {row.content.slice(0, 80) || '空内容'}
            </div>
          ))}
          <button onClick={applyReturn} disabled={busy !== null || plan.counts.apply === 0}
            className="w-full min-h-[44px] rounded-xl bg-mint text-white text-[12px] font-medium flex items-center justify-center gap-2 disabled:opacity-45 active:scale-[0.98] transition-all">
            {busy === 'apply' ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
            确认写回同一套记忆
          </button>
        </div>
      )}

      {applyDone && <div className="text-[11px] text-mint">本次处理 {applyDone.applied} 条{applyDone.queued ? '（含持久补写队列）' : ''}</div>}
      {notice && <div className="text-[10px] leading-relaxed text-brown-light/55">{notice}</div>}
      <div className="text-[10px] text-brown-light/30 flex items-center gap-1.5"><Download size={12} />角色迁移包含私人对话与记忆，但不含任何登录凭据。</div>
    </div>
  );
}
