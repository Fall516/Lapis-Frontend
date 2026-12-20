import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  CircleAlert,
  Clock3,
  CornerDownRight,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Square,
  Terminal,
} from 'lucide-react';
import { EditorialHeader } from '../components/EditorialHeader';
import { ClaudeQuotaCard } from '../components/ClaudeQuotaCard';
import { EmptyState } from '../components/EmptyState';

type JobState = 'queued' | 'running' | 'waiting_for_build' | 'deploying' | 'succeeded' | 'failed' | 'cancelled';
type WindowMode = 'new' | 'continue';

interface TerminalJob {
  id: string;
  windowId: string;
  turnNumber: number;
  task: string;
  model: string;
  state: JobState;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  updatedAt: number;
  output: string;
  result?: string;
  error?: string;
  continuedFromJobId?: string;
  canResume?: boolean;
  deploy?: { state: string; note: string };
}

interface TerminalModel {
  id: string;
  label: string;
}

interface TerminalStatus {
  jobs: TerminalJob[];
  activeJobId: string | null;
  staticExitIp: string;
  models: TerminalModel[];
  defaultModel: string;
  permissionMode: 'auto_approve' | string;
}

const EMPTY_STATUS: TerminalStatus = {
  jobs: [],
  activeJobId: null,
  staticExitIp: '',
  models: [],
  defaultModel: '',
  permissionMode: 'auto_approve',
};

const STATUS: Record<JobState, { label: string; className: string; Icon: typeof Loader2 }> = {
  queued: { label: '排队中', className: 'text-brown-light/60', Icon: Clock3 },
  running: { label: '处理中', className: 'text-accent', Icon: Loader2 },
  waiting_for_build: { label: '等待生产包', className: 'text-sky', Icon: Loader2 },
  deploying: { label: '部署中', className: 'text-mint', Icon: Loader2 },
  succeeded: { label: '已完成', className: 'text-mint', Icon: CheckCircle2 },
  failed: { label: '未完成', className: 'text-rose-warm', Icon: CircleAlert },
  cancelled: { label: '已取消', className: 'text-brown-light/50', Icon: Square },
};

function formatTime(value?: number): string {
  if (!value) return '';
  return new Date(value).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', month: 'numeric', day: 'numeric' });
}

function taskTitle(value: string): string {
  const oneLine = value.replace(/\s+/g, ' ').trim();
  return oneLine.length > 22 ? `${oneLine.slice(0, 22)}…` : oneLine || '未命名窗口';
}

export function CodeTerminalPage() {
  const [status, setStatus] = useState<TerminalStatus>(EMPTY_STATUS);
  const [task, setTask] = useState('');
  const [model, setModel] = useState('');
  const [windowMode, setWindowMode] = useState<WindowMode>('new');
  const [resumeJobId, setResumeJobId] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState('');
  const composerRef = useRef<HTMLElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const hasActive = useMemo(
    () => status.jobs.some((job) => ['queued', 'running', 'waiting_for_build', 'deploying'].includes(job.state)),
    [status.jobs],
  );
  const resumableJobs = useMemo(() => status.jobs.filter((job) => job.canResume), [status.jobs]);
  const selectedResumeJob = useMemo(
    () => resumableJobs.find((job) => job.id === resumeJobId) || resumableJobs[0],
    [resumeJobId, resumableJobs],
  );
  const windowTitles = useMemo(() => {
    const titles = new Map<string, string>();
    for (const job of [...status.jobs].reverse()) {
      if (!titles.has(job.windowId)) titles.set(job.windowId, taskTitle(job.task));
    }
    return titles;
  }, [status.jobs]);

  const refresh = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const response = await fetch('/api/code-terminal/status', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error || `服务器返回 ${response.status}`);
      const jobs = Array.isArray(data.jobs) ? data.jobs : [];
      const models = Array.isArray(data.models)
        ? data.models.filter((item: any) => item && typeof item.id === 'string').map((item: any) => ({ id: item.id, label: String(item.label || item.id) }))
        : [];
      const next: TerminalStatus = {
        jobs,
        activeJobId: data.activeJobId || null,
        staticExitIp: String(data.staticExitIp || ''),
        models,
        defaultModel: String(data.defaultModel || models[0]?.id || ''),
        permissionMode: String(data.permissionMode || 'auto_approve'),
      };
      const resumable = jobs.filter((job: TerminalJob) => job.canResume);
      setStatus(next);
      setModel((current) => models.some((item: TerminalModel) => item.id === current) ? current : next.defaultModel);
      setResumeJobId((current) => resumable.some((job: TerminalJob) => job.id === current) ? current : (resumable[0]?.id || ''));
      setWindowMode((current) => current === 'continue' && resumable.length === 0 ? 'new' : current);
      if (!quiet) setNotice('');
    } catch (error: any) {
      if (!quiet) setNotice(error?.message || '读取终端状态失败');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const timer = window.setInterval(() => { void refresh(true); }, hasActive ? 2500 : 15000);
    return () => window.clearInterval(timer);
  }, [hasActive, refresh]);

  const chooseContinuation = (job: TerminalJob) => {
    setWindowMode('continue');
    setResumeJobId(job.id);
    if (status.models.some((item) => item.id === job.model)) setModel(job.model);
    composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.setTimeout(() => textareaRef.current?.focus(), 250);
  };

  const submit = async () => {
    const text = task.trim();
    if (!text || !model || submitting) return;
    if (windowMode === 'continue' && !selectedResumeJob) {
      setNotice('先选择一个可以继续的项目窗口。');
      return;
    }
    setSubmitting(true);
    setNotice('');
    try {
      const response = await fetch('/api/code-terminal/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: text,
          model,
          ...(windowMode === 'continue' && selectedResumeJob ? { resumeJobId: selectedResumeJob.id } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error || `服务器返回 ${response.status}`);
      setTask('');
      setWindowMode('new');
      setResumeJobId('');
      await refresh(true);
    } catch (error: any) {
      setNotice(error?.message || '任务没有发出');
    } finally {
      setSubmitting(false);
    }
  };

  const cancel = async (job: TerminalJob) => {
    try {
      const response = await fetch(`/api/code-terminal/jobs/${encodeURIComponent(job.id)}/cancel`, { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error || `服务器返回 ${response.status}`);
      await refresh(true);
    } catch (error: any) {
      setNotice(error?.message || '取消失败');
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 pt-3 pb-28 space-y-4">
      {/* 一一四〇批：旧 SubPageHeader 平头换全站统一编辑刊头（金焦点=任务数） */}
      <EditorialHeader
        kicker="Terminal"
        title="项目终端"
        icon={<Terminal size={20} className="text-brown-light/45" strokeWidth={1.3} />}
        subtitle="在手机上把活儿派给云上的 Claude"
        focusValue={status.jobs.length}
        focusLabel="jobs"
        controls={<button onClick={() => void refresh()} className="w-9 h-9 grid place-items-center rounded-lg text-brown-light/60 hover:text-brown active:scale-95" title="刷新任务状态"><RefreshCw size={16} className={loading ? 'animate-spin' : ''} /></button>}
      />

      <ClaudeQuotaCard />

      <section ref={composerRef} className="page-card p-3 space-y-3" style={{ borderRadius: '8px' }}>
        <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-cream-dark/15 dark:bg-white/5 p-1">
          <button
            onClick={() => setWindowMode('new')}
            className={`h-9 rounded-md flex items-center justify-center gap-1.5 text-[11px] transition ${windowMode === 'new' ? 'bg-white/75 dark:bg-white/10 text-brown shadow-sm' : 'text-brown-light/50'}`}
          >
            <Plus size={13} /> 开新窗口
          </button>
          <button
            onClick={() => { if (resumableJobs.length) setWindowMode('continue'); }}
            disabled={resumableJobs.length === 0}
            className={`h-9 rounded-md flex items-center justify-center gap-1.5 text-[11px] transition disabled:opacity-35 ${windowMode === 'continue' ? 'bg-white/75 dark:bg-white/10 text-brown shadow-sm' : 'text-brown-light/50'}`}
          >
            <History size={13} /> 继续某个窗口
          </button>
        </div>

        {windowMode === 'continue' && (
          <label className="block space-y-1.5">
            <span className="text-[9px] tracking-[0.16em] uppercase text-brown-light/45">选择要续接的窗口</span>
            <select
              value={selectedResumeJob?.id || ''}
              onChange={(event) => {
                const job = resumableJobs.find((item) => item.id === event.target.value);
                setResumeJobId(event.target.value);
                if (job && status.models.some((item) => item.id === job.model)) setModel(job.model);
              }}
              className="w-full h-10 rounded-lg border border-cream-dark/20 dark:border-white/10 bg-white/45 dark:bg-white/5 px-2.5 text-[11px] text-brown outline-none"
            >
              {resumableJobs.map((job) => (
                <option key={job.id} value={job.id}>{windowTitles.get(job.windowId) || '项目窗口'} · 已到第{job.turnNumber}轮</option>
              ))}
            </select>
          </label>
        )}

        <label className="block space-y-1.5">
          <span className="text-[9px] tracking-[0.16em] uppercase text-brown-light/45">Claude Code 模型</span>
          <select
            value={model}
            onChange={(event) => setModel(event.target.value)}
            className="w-full h-10 rounded-lg border border-cream-dark/20 dark:border-white/10 bg-white/45 dark:bg-white/5 px-2.5 text-[11px] text-brown outline-none"
          >
            {status.models.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>

        <textarea
          ref={textareaRef}
          value={task}
          onChange={(event) => setTask(event.target.value)}
          maxLength={6000}
          rows={4}
          placeholder={windowMode === 'continue' ? '接着告诉这个窗口下一步要做什么' : '描述这次要修改的Fall项目内容'}
          className="w-full resize-none bg-transparent text-[13px] leading-relaxed text-brown placeholder:text-brown-light/40 outline-none"
        />
        <div className="flex items-end justify-between gap-3 border-t border-cream-dark/20 pt-2.5">
          <div className="min-w-0 space-y-1">
            <span className="flex items-center gap-1 text-[10px] text-mint/85"><ShieldCheck size={11} /> 权限自动批准</span>
            <span className="block text-[9.5px] text-brown-light/45 truncate">美国静态出口 {status.staticExitIp || '核验中'} · 仍受项目/分支/部署门禁保护</span>
          </div>
          <button
            onClick={() => void submit()}
            disabled={!task.trim() || !model || submitting}
            className="w-10 h-10 shrink-0 grid place-items-center rounded-lg bg-accent text-white disabled:opacity-35 active:scale-95 transition"
            title={windowMode === 'continue' ? '继续这个项目窗口' : '提交到新项目窗口'}
          >
            {submitting ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}
          </button>
        </div>
      </section>

      {notice && <div className="px-3 py-2 text-[11px] leading-relaxed text-rose-warm bg-rose-warm/10 border border-rose-warm/20" style={{ borderRadius: '8px' }}>{notice}</div>}

      <section className="space-y-2.5">
        {status.jobs.map((job) => {
          const meta = STATUS[job.state] || STATUS.failed;
          const Icon = meta.Icon;
          const cancellable = ['queued', 'running', 'waiting_for_build'].includes(job.state);
          const terminalText = job.result || job.error || job.output;
          return (
            <article key={job.id} className="page-card p-3 space-y-2.5" style={{ borderRadius: '8px' }}>
              <div className="flex items-start gap-2">
                <Icon size={16} className={`${meta.className} shrink-0 mt-0.5 ${['running', 'waiting_for_build', 'deploying'].includes(job.state) ? 'animate-spin' : ''}`} />
                <div className="min-w-0 flex-1">
                  <div className="text-[9px] text-brown-light/40 truncate mb-1">{windowTitles.get(job.windowId) || '项目窗口'} · 第{job.turnNumber}轮 · {job.model}</div>
                  <p className="text-[12px] text-brown leading-relaxed whitespace-pre-wrap break-words line-clamp-3">{job.task}</p>
                  <div className={`mt-1 text-[10px] ${meta.className}`}>{meta.label}{formatTime(job.updatedAt) ? ` · ${formatTime(job.updatedAt)}` : ''}</div>
                </div>
                {cancellable && <button onClick={() => void cancel(job)} className="w-8 h-8 shrink-0 grid place-items-center rounded-lg text-rose-warm/75 hover:bg-rose-warm/10 active:scale-95" title="取消任务"><Square size={14} fill="currentColor" /></button>}
              </div>
              {job.deploy?.note && <p className="text-[10.5px] leading-relaxed text-brown-light/60 border-l-2 border-accent/30 pl-2">{job.deploy.note}</p>}
              {terminalText && (
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words border-t border-cream-dark/20 pt-2.5 font-mono text-[10.5px] leading-relaxed text-brown-light/80">{terminalText}</pre>
              )}
              {job.canResume && (
                <button onClick={() => chooseContinuation(job)} className="w-full h-9 rounded-lg border border-accent/20 text-accent text-[10.5px] flex items-center justify-center gap-1.5 active:scale-[0.99]">
                  <CornerDownRight size={13} /> 继续这个窗口
                </button>
              )}
            </article>
          );
        })}
          {!loading && status.jobs.length === 0 && <EmptyState compact en="No Jobs Yet" zh="还没有项目任务" />}
      </section>
    </div>
  );
}
