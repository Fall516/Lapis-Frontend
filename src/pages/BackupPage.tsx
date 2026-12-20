import { pauseSettingsCloudSync } from '../utils/settingsRestoreGate';
import { previewBackupRoles } from '../utils/backupDiff';
import { useAppStore } from '../stores/appStore';
import { useState, useRef, useMemo, useEffect } from 'react';
import { Download, Upload, Database, Brain, MessageCircle, Check, Loader2, Leaf, Trash2, AlertTriangle, KeyRound, Lock, RefreshCw, WifiOff, Minus, FileSearch } from 'lucide-react';
import { clearLocalCacheDB, importAllData } from '../utils/cache';
import { getAppAccessKey } from '../utils/appKey';
import { describeBackupAge, backupAgeTone, CHAT_BACKUP_WARN_MS, CHAT_BACKUP_BAD_MS, MEMORY_BACKUP_WARN_MS, MEMORY_BACKUP_BAD_MS, readManualExportAt, MANUAL_EXPORT_WARN_MS, MANUAL_EXPORT_BAD_MS } from '../utils/backupFreshness';
import { inspectBackup, inspectBackupData, inspectionHeadline, type BackupInspection } from '../utils/backupInspect';
import { readBackupFile } from '../utils/backupArchive';
import { chatBackupNow } from '../utils/chatBackup';
import { settingsCloudBackupNow, settingsRestoredLocally, type SettingsSnapshot } from '../utils/settingsCloudBackup';
import { uploadCompleteDeviceBackup } from '../utils/githubDeviceBackup';
import { EditorialHeader } from '../components/EditorialHeader';
import { SectionLabel } from '../components/SectionLabel';
import { OverlayCloseButton } from '../components/OverlayCloseButton';
import { HomecomingCard } from '../components/HomecomingCard';
import { cancelFullBackupExport, startFullBackupExport, startFullBackupImport, useBackupTask } from '../utils/backupTask';
import { backupImportFeedback } from '../utils/backupUiFeedback';
import { navigateWhenVisible } from '../utils/reloadRecovery';

// ── 二一七〇批：云端自动备份新鲜度 ──
// 服务器一直在自动备份（聊天→GitHub私仓、记忆→每周快照），但健康状况此前前端零可见——
// token 过期/推送连败/快照停摆全是静默的，用户只会在灾难恢复那天才发现备份早断了。
// 这里只读两个现成状态口（peekGate 门禁，appKey 包装层自动带钥），零额度零写入。
// 纯逻辑（相对时刻/判色/阈值）在 utils/backupFreshness.ts，契约测试直啃那边。

type FreshView =
  | { kind: 'checking' }
  | { kind: 'locked' }
  | { kind: 'offline' }
  | { kind: 'ok'; chat: any; mem: any };

const toneCls = { ok: 'text-mint', warn: 'text-gold', bad: 'text-rose-warm' } as const;
type ProjectSnapshot = {
  slot: 'latest' | 'previous-1' | 'previous-2';
  createdAt: string;
  snapshotCommit: string;
  codeCommit: string;
  dataCommit: string;
  codeBranch: string;
  deviceCommit?: string;
  recoveryIncluded?: boolean;
};
type DisasterJob = {
  state: 'idle' | 'running' | 'succeeded' | 'failed';
  startedAt: number;
  finishedAt: number;
  detail: string;
  snapshots?: ProjectSnapshot[];
};
const snapshotSlotLabel: Record<ProjectSnapshot['slot'], string> = {
  latest: '最新', 'previous-1': '上一份', 'previous-2': '上两份',
};
type ProjectRestorePreview = {
  previewToken: string;
  slot: ProjectSnapshot['slot'];
  snapshotCommit: string;
  deviceCommit?: string;
  createdAt: string;
  secretFiles: number;
  serverFiles: number;
  structuredDataFiles: number;
  serverBytes: number;
  pinnedClaudeStaticIp: string;
  programWillRollback: false;
  existingBusinessDataPolicy: 'missing-only';
};

function CloudBackupFreshness() {
  const [view, setView] = useState<FreshView>({ kind: 'checking' });
  const load = async () => {
    setView({ kind: 'checking' });
    try {
      const [c, m] = await Promise.all([
        fetch('/api/chat-backup/status', { signal: AbortSignal.timeout(8000) }),
        fetch('/api/memory-backup/status', { signal: AbortSignal.timeout(8000) }),
      ]);
      // 设备锁≠离线（一六三〇批口径）：401/403=缺接入密钥，指路而不是吓人
      if ([c.status, m.status].some((s) => s === 401 || s === 403)) { setView({ kind: 'locked' }); return; }
      if (!c.ok && !m.ok) { setView({ kind: 'offline' }); return; }
      setView({ kind: 'ok', chat: c.ok ? await c.json() : null, mem: m.ok ? await m.json() : null });
    } catch { setView({ kind: 'offline' }); }
  };
  useEffect(() => { void load(); }, []);

  const now = Date.now();
  const rows: { icon: typeof MessageCircle; color: string; label: string; text: string; tone: 'ok' | 'warn' | 'bad' }[] = [];
  if (view.kind === 'ok') {
    const chat = view.chat;
    if (chat) {
      const pushAt = Number(chat.lastPushAt || 0);
      const err = String(chat.lastPushError || '');
      if (err) rows.push({ icon: MessageCircle, color: 'text-rose-warm', label: '聊天备份 · GitHub 私仓', text: `上次推送出错：${err.slice(0, 60)}`, tone: 'bad' });
      else if (!pushAt) rows.push({ icon: MessageCircle, color: 'text-rose-warm', label: '聊天备份 · GitHub 私仓', text: '还没成功推送过', tone: 'warn' });
      else rows.push({
        icon: MessageCircle, color: 'text-rose-warm', label: '聊天备份 · GitHub 私仓',
        text: `最近推送 ${describeBackupAge(now - pushAt)} · 已存 ${Number(chat.total || 0)} 条`,
        tone: backupAgeTone(now - pushAt, CHAT_BACKUP_WARN_MS, CHAT_BACKUP_BAD_MS),
      });
    }
    const mem = view.mem;
    if (mem) {
      const at = Date.parse(String(mem.lastAt || ''));
      const tableCount = mem.tables && typeof mem.tables === 'object' ? Object.keys(mem.tables).length : 0;
      if (!Number.isFinite(at)) rows.push({ icon: Brain, color: 'text-lavender', label: '记忆周快照', text: '还没跑过第一轮', tone: 'warn' });
      else rows.push({
        icon: Brain, color: 'text-lavender', label: '记忆周快照',
        text: `上次快照 ${describeBackupAge(now - at)} · ${tableCount} 张表`,
        tone: backupAgeTone(now - at, MEMORY_BACKUP_WARN_MS, MEMORY_BACKUP_BAD_MS),
      });
    }
  }

  return (
    <div className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm px-4 py-1">
      {view.kind === 'checking' && (
        <div className="flex items-center gap-2 py-3 text-[10.5px] text-brown-light/40"><Loader2 size={13} className="animate-spin" /> 正在问服务器要备份台账…</div>
      )}
      {view.kind === 'locked' && (
        <div className="flex items-start gap-2 py-3 text-[10.5px] text-gold/90 leading-relaxed">
          <Lock size={13} className="shrink-0 mt-0.5" />
          <span>这台设备还没填接入密钥，看不到云端备份台账——去 设置→系统体检与自愈 填一次即可点亮（数据本身照常在备份，只是这里读不到账）。</span>
        </div>
      )}
      {view.kind === 'offline' && (
        <div className="flex items-start gap-2 py-3 text-[10.5px] text-brown-light/45 leading-relaxed">
          <WifiOff size={13} className="shrink-0 mt-0.5" />
          <span>暂时问不到服务器（网络或服务器在忙）——不影响备份本身，稍后点右边刷新再看。</span>
        </div>
      )}
      {view.kind === 'ok' && rows.map((r) => {
        const Icon = r.icon;
        return (
          <div key={r.label} className="flex items-center gap-3 py-3 border-b border-brown-light/10 dark:border-brown-light/[0.08] last:border-0">
            <Icon size={15} className={r.color} />
            <div className="flex-1 min-w-0">
              <div className="font-serif text-[12.5px] text-brown dark:text-[#f2ead9]/90">{r.label}</div>
              <div className={`text-[10.5px] mt-0.5 ${toneCls[r.tone]}`}>{r.text}</div>
            </div>
            {r.tone === 'ok' && <Check size={14} className="text-mint/80 shrink-0" />}
            {r.tone !== 'ok' && <AlertTriangle size={14} className={`${toneCls[r.tone]} shrink-0`} />}
          </div>
        );
      })}
      {view.kind !== 'checking' && (
        <button onClick={() => void load()} className="w-full flex items-center justify-center gap-1 py-2 text-[10px] text-brown-light/40 active:scale-[0.98] transition-all">
          <RefreshCw size={10} /> 重新读一次
        </button>
      )}
    </div>
  );
}

// 二二四〇批：体检单渲染（确认恢复框与独立验货共用同一张单）
function InspectionReport({ report }: { report: BackupInspection }) {
  const tone = report.verdict === 'good' ? 'text-mint' : report.verdict === 'partial' ? 'text-gold' : 'text-rose-warm';
  return (
    <div className="space-y-1.5">
      <div className={`text-[11px] font-medium leading-relaxed ${tone}`}>{inspectionHeadline(report)}</div>
      {report.sections.map((s) => (
        <div key={s.label} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-1.5 gap-y-0.5 text-[10px] text-brown-light/55">
          {s.present ? <Check size={11} className="text-mint/80 shrink-0 mt-0.5" /> : <Minus size={11} className="text-brown-light/30 shrink-0 mt-0.5" />}
          <span className="min-w-0 break-words text-brown/70 dark:text-[#f2ead9]/70 leading-relaxed">{s.label}</span>
          <span className="col-start-2 min-w-0 break-words leading-relaxed">{s.detail}</span>
        </div>
      ))}
      {report.warnings.map((w) => (
        <div key={w} className="flex items-start gap-1.5 text-[10px] text-gold/90 leading-relaxed">
          <AlertTriangle size={11} className="shrink-0 mt-0.5" /> <span>{w}</span>
        </div>
      ))}
    </div>
  );
}

export function BackupPage() {
  const backupTask = useBackupTask();
  const exporting = backupTask.kind === 'full-export' && backupTask.phase === 'running';
  const exportReady = backupTask.kind === 'full-export' && backupTask.phase === 'ready';
  const exportDone = backupTask.kind === 'full-export' && backupTask.phase === 'done';
  const [taskStartError, setTaskStartError] = useState<string | null>(null);
  const exportError = backupTask.kind === 'full-export' && backupTask.phase === 'failed' ? backupTask.detail : taskStartError;
  const exportSummary = backupTask.kind === 'full-export' ? backupTask.summary || null : null;
  const [readingImport, setReadingImport] = useState(false);
  // 四二六〇批：导出/导入都改成分阶段推进度（cache.ts 的 onProgress 回调）——
  // 大库打包几十秒只有转圈=用户以为死了；现在按车道播报到哪一步。
  const [localProgressText, setLocalProgressText] = useState<string | null>(null);
  // 四四七〇批：本地设置/头像/角色只有手动导出这一份保险，这台设备多久没导出此前无账——
  // 导出真正交付后记戳（backupFreshness，键名含 -data- 刻意不进备份包），这里亮龄色提醒。
  const [manualExportAt, setManualExportAt] = useState<number | null>(() => readManualExportAt());
  const [localImportResult, setLocalImportResult] = useState<{ imported: number; errors: string[]; warnings?: string[] } | null>(null);
  const [pendingImport, setPendingImport] = useState<{ name: string; data: Record<string, any>; chars: number } | null>(null); // 八九四批：导入确认闸
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [disasterJob, setDisasterJob] = useState<DisasterJob>({ state: 'idle', startedAt: 0, finishedAt: 0, detail: '' });
  const [githubRestoreSlot, setGithubRestoreSlot] = useState<ProjectSnapshot['slot']>('latest');
  const [githubRecoveryKey, setGithubRecoveryKey] = useState('');
  const [githubRestoreBusy, setGithubRestoreBusy] = useState<'preview' | 'apply' | null>(null);
  const [githubRestorePreview, setGithubRestorePreview] = useState<ProjectRestorePreview | null>(null);
  const [githubRestoreNotice, setGithubRestoreNotice] = useState('');
  const [githubRestoreDone, setGithubRestoreDone] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const importingTask = backupTask.kind === 'full-import' && backupTask.phase === 'running';
  const importing = readingImport || importingTask;
  const progressText = importingTask || exporting ? backupTask.detail : localProgressText;
  const importResult = backupImportFeedback(backupTask, localImportResult, readingImport || pendingImport !== null);
  useEffect(() => {
    const refresh = () => setManualExportAt(readManualExportAt());
    window.addEventListener('pgy-manual-backup-saved', refresh);
    return () => window.removeEventListener('pgy-manual-backup-saved', refresh);
  }, []);
  // 一〇六〇批（备份回灌）追补·确认闸预检：备份里带 __server__ 快照而这台设备还没填接入密钥时，
  // 恢复会整体跳过服务器侧回灌（端点有门禁）——新机灾备正是最容易没填钥的场景，事后发现=整包重导一遍。
  // 在确认那一步就提醒"先填钥再确认"，一次导入全到位。检测用字面量包含（不为提示解析几十MB JSON）。
  const serverSnapNeedsKey = useMemo(
    () => !!pendingImport?.data?.__server__ && !getAppAccessKey(),
    [pendingImport],
  );
  // 二二四〇批：确认覆盖前先亮体检单——半截包（导出时断网静默跳过记忆块）最怕被当完整包导入
  const liveRoles = useAppStore((state) => state.roles);
  const roleDiff = useMemo(() => pendingImport ? previewBackupRoles(pendingImport.data, liveRoles) : null, [pendingImport, liveRoles]);
  const pendingInspection = useMemo(
    () => (pendingImport ? inspectBackupData(pendingImport.data, pendingImport.chars) : null),
    [pendingImport],
  );
  // 二二四〇批：独立「验一验」（只读体检，不导入）
  const checkFileRef = useRef<HTMLInputElement>(null);
  const [checkResult, setCheckResult] = useState<{ name: string; report: BackupInspection } | null>(null);
  const handleCheckFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setCheckResult({ name: file.name, report: inspectBackup(await readBackupFile(file)) });
    } catch (err: any) {
      setCheckResult({ name: file.name, report: { ok: false, verdict: 'bad', sections: [], chars: 0, warnings: [`文件读不出来：${err?.message || err}`] } });
    } finally { e.target.value = ''; }
  };

  const readDisasterStatus = async (): Promise<DisasterJob | null> => {
    try {
      const response = await fetch('/api/disaster-backup/status', { signal: AbortSignal.timeout(10000) });
      if (!response.ok) return null;
      return await response.json();
    } catch { return null; }
  };
  useEffect(() => { void readDisasterStatus().then((job) => { if (job) setDisasterJob(job); }); }, []);

  const handleDisasterBackup = async () => {
    if (!getAppAccessKey()) {
      setDisasterJob({ state: 'failed', startedAt: Date.now(), finishedAt: Date.now(), detail: '先在「设置→系统体检与自愈」填写接入密钥' });
      return;
    }
    setDisasterJob({ state: 'running', startedAt: Date.now(), finishedAt: 0, detail: '正在装箱当前设备全部数据' });
    try {
      const device = await uploadCompleteDeviceBackup((detail) => setDisasterJob((job) => ({ ...job, detail })));
      setDisasterJob((job) => ({ ...job, detail: '当前设备完整包已加密入库，正在对齐聊天增量' }));
      const chat = await chatBackupNow();
      if (!chat.ok || chat.error) throw new Error(chat.error || '聊天正文同步失败');
      setDisasterJob((job) => ({ ...job, detail: '正在刷新服务器设置档' }));
      const settings = await settingsCloudBackupNow({ force: true });
      if (!settings.ok) throw new Error(settings.error || '服务器设置档刷新失败');
      setDisasterJob((job) => ({ ...job, detail: '正在启动服务器与记忆灾备' }));
      const response = await fetch('/api/disaster-backup/now', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceCommit: device.deviceCommit }), signal: AbortSignal.timeout(15000),
      });
      const first = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(first?.error || `启动灾备失败（HTTP ${response.status}）`);
      setDisasterJob(first as DisasterJob);
      for (let attempt = 0; attempt < 200; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        const job = await readDisasterStatus();
        if (!job) continue;
        setDisasterJob(job);
        if (job.state !== 'running') return;
      }
      throw new Error('服务器仍在后台备份，可稍后回到本页查看结果');
    } catch (error: any) {
      setDisasterJob((job) => ({ ...job, state: 'failed', finishedAt: Date.now(), detail: error?.message || '整站灾备失败' }));
    }
  };

  const previewGithubRestore = async () => {
    if (!getAppAccessKey() && githubRecoveryKey.trim().length < 8) {
      setGithubRestoreNotice('当前服务器还没有接入密钥；请填写备份当时的恢复钥匙后再预演');
      return;
    }
    setGithubRestoreBusy('preview');
    setGithubRestorePreview(null);
    setGithubRestoreDone(false);
    setGithubRestoreNotice('正在从 GitHub 读取清单、核对密文和恢复钥匙…');
    try {
      const response = await fetch('/api/disaster-backup/restore/preview', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slot: githubRestoreSlot, ...(githubRecoveryKey.trim() ? { recoveryKey: githubRecoveryKey.trim() } : {}) }),
        signal: AbortSignal.timeout(120_000),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error || `HTTP ${response.status}`);
      setGithubRestorePreview(data as ProjectRestorePreview);
      setGithubRestoreNotice('预演通过：密文、清单、恢复钥匙和 Claude 静态 IP 都已核对；尚未改动任何数据。');
    } catch (error: any) {
      setGithubRestoreNotice(`预演失败：${error?.message || error}`);
    } finally { setGithubRestoreBusy(null); }
  };

  const applyGithubRestore = async () => {
    const preview = githubRestorePreview;
    if (!preview) return;
    setGithubRestoreBusy('apply');
    setGithubRestoreDone(false);
    setGithubRestoreNotice('正在恢复加密密件与服务器配置…');
    const resumeCloudSync = pauseSettingsCloudSync();
    let localSettingsRestored = false;
    try {
      const key = githubRecoveryKey.trim();
      const applyResponse = await fetch('/api/disaster-backup/restore/apply', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ previewToken: preview.previewToken, confirm: true, ...(key ? { recoveryKey: key } : {}) }),
        signal: AbortSignal.timeout(120_000),
      });
      const applied = await applyResponse.json().catch(() => ({}));
      if (!applyResponse.ok) throw new Error(applied?.error || `服务器配置恢复失败（HTTP ${applyResponse.status}）`);
      // 加密包的恢复钥匙就是当时的 PEEK_KEY；恢复旧快照后立即让本设备跟上，后续聊天/记忆导入才不会被新门禁挡掉。
      if (key) localStorage.setItem('peek-key', key);

      setGithubRestoreNotice('服务器密件已恢复，正在取回同一快照的当前设备完整包…');
      const deviceResponse = await fetch('/api/disaster-backup/restore/device-package', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ previewToken: preview.previewToken }),
        signal: AbortSignal.timeout(360_000),
      });
      let imported: { imported: number; errors: string[]; warnings?: string[] };
      const settingsSnapshot = applied.settingsSnapshot as SettingsSnapshot;
      if (deviceResponse.ok) {
        setGithubRestoreNotice('当前设备完整包已取回，正在校验并导入原图、录音、主题、书、角色和全部设置…');
        const text = await readBackupFile(await deviceResponse.blob());
        const completeData = JSON.parse(text);
        const inspection = inspectBackupData(completeData, text.length);
        if (!inspection.ok) throw new Error(inspection.warnings[0] || '当前设备完整包校验未通过');
        imported = await importAllData(completeData, (stage) => setGithubRestoreNotice(stage));
        localSettingsRestored = true;
      } else if (deviceResponse.status === 404) {
        // 兼容本功能上线前的旧三代：旧包没有原图/录音密文时，仍可把聊天正文、记忆和功能表救回来。
        setGithubRestoreNotice('这是一份旧灾备，正在按兼容模式导入聊天正文、记忆和全部云端功能表…');
        const packageResponse = await fetch('/api/disaster-backup/restore/browser-package', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ previewToken: preview.previewToken }),
          signal: AbortSignal.timeout(180_000),
        });
        const backupPackage = await packageResponse.json().catch(() => ({}));
        if (!packageResponse.ok) throw new Error(backupPackage?.error || `聊天与记忆恢复包读取失败（HTTP ${packageResponse.status}）`);
        const legacySettings = (backupPackage.__settingsSnapshot__ || settingsSnapshot) as SettingsSnapshot;
        if (!legacySettings?.archive?.state) throw new Error('旧灾备缺少有效设置主档，尚未开始本机导入');
        imported = await importAllData({
          __localStorage__: { ...(legacySettings.extras || {}), 'fall-app': JSON.stringify(legacySettings.archive) },
          messages: Array.isArray(backupPackage.messages) ? backupPackage.messages : [],
          __supabase__: backupPackage.__supabase__ && typeof backupPackage.__supabase__ === 'object' ? backupPackage.__supabase__ : {},
        }, (stage) => setGithubRestoreNotice(stage));
        localSettingsRestored = true;
      } else {
        const failed = await deviceResponse.json().catch(() => ({}));
        throw new Error(failed?.error || `当前设备完整包读取失败（HTTP ${deviceResponse.status}）`);
      }

      // The device package already restored live settings. A second cloud archive would undo them.
      const problems = [...imported.errors, ...(imported.warnings || [])];
      setGithubRestoreDone(true);
      setGithubRestorePreview(null);
      setGithubRestoreNotice(problems.length
        ? `主体已导入 ${imported.imported} 条；${problems.join('；')}`
        : `GitHub 导入完成：原图/录音/主题/书/聊天/记忆/功能表共恢复 ${imported.imported} 条，密件 ${Number(applied.secretsRestored) || 0} 份；当前程序版本没有回退。设置已生效，刷新可重新载入各页面。`);
    } catch (error: any) {
      setGithubRestoreNotice(`导入中断：${error?.message || error}`);
    } finally {
      resumeCloudSync();
      if (localSettingsRestored) settingsRestoredLocally();
      setGithubRestoreBusy(null);
    }
  };

  const handleExport = () => {
    setTaskStartError(null);
    const started = startFullBackupExport();
    if (!started.ok) setTaskStartError(started.error || '已有备份任务正在进行');
  };

  // 八九四批：以前选中文件立即覆盖恢复——手一滑选错旧备份，当前角色/设置/聊天全被旧数据顶掉且无法撤销。
  // 现在选完文件先停一步：亮出文件名+覆盖警告，用户确认才真正导入。
  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setReadingImport(true);
    setLocalImportResult(null);
    setLocalProgressText(file.name.endsWith('.gz') ? '正在解压并检查备份…' : '正在读取并检查备份…');
    try {
      const text = await readBackupFile(file);
      const data = JSON.parse(text);
      const inspection = inspectBackupData(data, text.length);
      if (!inspection.ok) throw new Error(inspection.warnings[0] || '不是可用的Fall备份');
      setPendingImport({ name: file.name, data, chars: text.length });
      setLocalImportResult(null);
    } catch (err: any) {
      setLocalImportResult({ imported: 0, errors: [err.message] });
    } finally {
      setReadingImport(false);
      setLocalProgressText(null);
      e.target.value = '';
    }
  };

  const runImport = () => {
    const p = pendingImport;
    if (!p) return;
    const started = startFullBackupImport(p.data, p.name);
    if (!started.ok) {
      setLocalImportResult({ imported: 0, errors: [started.error || '已有备份任务正在进行'] });
      return;
    }
    setPendingImport(null);
    setLocalImportResult(null);
  };

  const items = [
    { icon: MessageCircle, label: '聊天记录与原图', desc: '所有对话消息、群聊与聊天图片原件', color: 'text-rose-warm' },
    // 四二六〇批：Ombre 记忆桶镜像随包（只读资产，灾备可读、可经记忆中心一键导入）
    { icon: Brain, label: '记忆数据', desc: 'Supabase全部记忆 + Ombre记忆桶镜像（随包只读）', color: 'text-lavender' },
    { icon: Database, label: '全部功能与空间数据', desc: '主页/空间编辑、40+角色功能、日记/心情/待办/游戏/漫游进度（全部角色）', color: 'text-mint' },
    { icon: Database, label: '角色 / 群聊 / 连接与模型', desc: '完整人设、预设/世界书/正则、API 地址与密钥、逐角色通道、系统AI、生图与TTS', color: 'text-sky' },
    { icon: Database, label: '全部设置与本机资产', desc: '个性主题、昼夜配色、头像/背景/相册、书与录音、记忆参数及每个功能开关', color: 'text-peach' },
    // 九三〇批导出随包；一〇六〇批恢复也接通了：导入时自动灌回服务器（合并式只补缺，需接入密钥）
    // 四二六〇批扩容：服务器 data/ 白名单功能配置（漫游偏好/自动日记/额度线/世界身份/点歌凭据等）也随包
    { icon: Database, label: '服务器侧数据', desc: '督促台/续费/书稿、世界与游戏存档、手机游玩截图、穿戴配置、用量账和未完成任务', color: 'text-brown-light' },
  ];

  return (
    <div className="h-full overflow-y-auto px-5 pt-3 pb-5 space-y-4">
      {/* 一一四〇批：旧 SubPageHeader 平头 + 游离小字说明，合并成一张编辑刊头 */}
      <EditorialHeader
        kicker="Backup & Restore"
        title="备份与恢复"
        subtitle="导出备份或从备份文件恢复数据"
        focusValue={items.length}
        focusLabel="covered"
      />

      {/* 一一四〇批：六张独立小白卡收成一张清单卡（发丝线分行），读起来是"打包清单"而不是六块补丁 */}
      <SectionLabel count={items.length}>备份里有什么</SectionLabel>
      <div className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm px-4">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="flex items-center gap-3 py-3 border-b border-brown-light/10 dark:border-brown-light/[0.08] last:border-0">
              <Icon size={15} className={item.color} />
              <div className="flex-1 min-w-0">
                <div className="font-serif text-[12.5px] text-brown dark:text-[#f2ead9]/90">{item.label}</div>
                <div className="text-[10.5px] text-brown-light/40 mt-0.5">{item.desc}</div>
              </div>
              <Check size={14} className="text-mint/80 shrink-0" />
            </div>
          );
        })}
      </div>

      <div className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm p-4 relative overflow-hidden">
        <Leaf size={20} className="absolute -bottom-1 -right-1 text-sky/8 animate-leaf" />
        <button
          onClick={handleExport}
          disabled={exporting || exportReady}
          className="w-full relative z-10 flex items-center justify-center gap-2 py-3 min-h-[48px] bg-brown text-cream rounded-xl text-sm tracking-[0.04em] hover:opacity-95 active:scale-[0.98] transition-all disabled:opacity-50"
        >
          {exporting ? (
            <><Loader2 size={18} className="animate-spin" /> 导出中...</>
          ) : exportReady ? (
            <><Download size={18} /> 已打包，点上方通知保存</>
          ) : exportDone ? (
            <><Check size={18} /> 导出完成</>
          ) : (
            <><Upload size={18} /> 导出完整备份文件</>
          )}
        </button>
        {exporting && progressText && (
          <div className="mt-3 text-center text-[11px] text-brown-light/55 animate-fade-in">{progressText}</div>
        )}
        {exporting && (
          <button onClick={cancelFullBackupExport} className="relative z-10 mt-2 w-full py-2 text-[11px] text-brown-light/65">
            取消本次导出
          </button>
        )}
        {exportError && (
          <div className="mt-3 text-center text-xs text-rose-warm">导出出错：{exportError}</div>
        )}
        {exportSummary && !exportError && (
          <div className="mt-2 text-center text-[10.5px] text-mint">{exportSummary}</div>
        )}
        <div className="text-[10px] text-brown-light/30 text-center mt-2">文件名统一为 Lapis + 北京年月日时分秒，压缩时后缀为 .gz（旧浏览器自动退回 .json）</div>
        <div className="text-[10px] text-gold/80 text-center mt-1">全量存档包含 API 连接密钥，请只放在自己的安全位置</div>
        {/* 四四七〇批：手动导出是本地设置/头像/角色的唯一保险线——亮出这台设备的上次导出龄 */}
        {manualExportAt == null ? (
          <div className="text-[10px] text-gold/90 text-center mt-1">这台设备还没做过全量导出——本地设置与头像只有这份手动备份能保</div>
        ) : (
          <div className={`text-[10px] text-center mt-1 ${toneCls[backupAgeTone(Date.now() - manualExportAt, MANUAL_EXPORT_WARN_MS, MANUAL_EXPORT_BAD_MS)]}`}>
            这台设备上次全量导出：{describeBackupAge(Date.now() - manualExportAt)}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm p-4 relative overflow-hidden">
        <input ref={fileRef} type="file" accept=".json,.gz,.json.gz,application/json,application/gzip" className="hidden" onChange={handleImport} />
        <button
          onClick={() => fileRef.current?.click()}
          disabled={importing}
          className="w-full relative z-10 flex items-center justify-center gap-2 py-3 min-h-[48px] rounded-xl text-sm border border-brown/25 dark:border-[#f2ead9]/20 text-brown/80 dark:text-[#f2ead9]/80 bg-white/40 dark:bg-white/[0.05] hover:bg-white/60 active:scale-[0.98] transition-all disabled:opacity-50"
        >
          {importing ? (
            <><Loader2 size={18} className="animate-spin" /> 导入中...</>
          ) : (
            <><Download size={18} /> 导入完整备份文件</>
          )}
        </button>
        {importing && progressText && (
          <div className="mt-3 text-center text-[11px] text-brown-light/55 animate-fade-in">{progressText}</div>
        )}
        {pendingImport && (
          <div className="mt-3 relative z-10 rounded-xl border border-amber/30 bg-amber/8 p-3 space-y-2">
            <div className="flex items-start gap-2 text-[11.5px] text-brown/85 leading-relaxed">
              <AlertTriangle size={14} className="text-amber shrink-0 mt-0.5" />
              <span>将用「{pendingImport.name}」恢复：角色、设置等配置会被备份<b>覆盖</b>（覆盖后无法撤销）；聊天记录只补缺——本机已有的消息和图片原样保留，不会被备份里的旧版本顶掉。拿不准的话先导出一份现在的数据再恢复。</span>
            </div>
            {/* 二二四〇批：覆盖前先亮体检单——半截包最怕被当完整包导入 */}
            {pendingInspection && (
              <div className="rounded-lg bg-white/45 dark:bg-black/15 p-2.5">
                <InspectionReport report={pendingInspection} />
              </div>
            )}
            <details className="rounded-xl border border-accent/20 p-3 text-[12px] text-brown-light">
              <summary className="cursor-pointer text-brown">恢复前看看角色差异{roleDiff ? ` · ${roleDiff.length}项` : ''}</summary>
              <p className="mt-2">只读比较名称、人设和通道等配置，不展示密钥、不比较图片。包内记录数不是新增数；聊天仍按原规则只补缺。</p>
              {roleDiff ? <ul className="mt-2 space-y-2 max-h-64 overflow-auto">{roleDiff.map((row) => <li key={row.id}><b>{row.name}</b> · {row.status} · 包内记录 {row.rowsInFile} 条</li>)}</ul>
                : <p className="mt-2">这份备份没有可识别的角色配置，暂时无法比较；不会据此猜测数据为空。</p>}
            </details>            {serverSnapNeedsKey && (
              <div className="flex items-start gap-2 text-[11px] text-brown/70 leading-relaxed">
                <KeyRound size={13} className="text-amber shrink-0 mt-0.5" />
                <span>这份备份带<b>服务器侧数据</b>（督促台/续费/工作台书稿），但这台设备还没填接入密钥——现在恢复会跳过服务器侧回灌。想一次到位：先去 设置→服务器体检 填一次密钥，再回来点「确认恢复」。</span>
              </div>
            )}
            <div className="flex gap-2">
              <button
                onClick={runImport}
                disabled={pendingInspection?.verdict === 'bad'}
                className="flex-1 py-2 rounded-lg bg-mint text-white text-xs font-medium active:scale-[0.98] transition-all disabled:opacity-45"
              >
                {pendingInspection?.verdict === 'bad' ? '文件不能用来恢复' : '确认恢复'}
              </button>
              <button onClick={() => setPendingImport(null)} className="px-4 py-2 rounded-lg bg-cream-dark/20 dark:bg-white/[0.06] text-brown-light/60 text-xs active:scale-[0.98] transition-all">先不了</button>
            </div>
          </div>
        )}
        {importResult && (
          <div className="mt-3 text-center">
            {!!importResult.warnings?.length && <div className="mb-2 text-xs text-gold" role="status">{importResult.warnings.join('；')}</div>}
            {importResult.errors.length === 0 ? (
              <div className="text-xs text-mint">导入成功，共 {importResult.imported} 条；可继续使用，点全局通知“刷新生效”即可载入新设置</div>
            ) : (
              <div className="space-y-2">
                <div className="text-xs text-rose-warm">
                  导入 {importResult.imported} 条，错误：{importResult.errors.join('；')}
                </div>
                {importResult.imported > 0 && (
                  <button
                    onClick={() => { void navigateWhenVisible(); }}
                    className="px-4 py-2 rounded-lg bg-mint text-white text-xs font-medium active:scale-[0.98] transition-all"
                  >
                    刷新生效（已恢复的部分要刷新才可见）
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        <div className="text-[10px] text-brown-light/30 text-center mt-2">支持新的 .json.gz 压缩备份，也兼容以前的 .json</div>

        {/* 二二四〇批：独立验货口——不打算恢复也能先验一验手里的备份是不是完整包 */}
        <input ref={checkFileRef} type="file" accept=".json,.gz,.json.gz,application/json,application/gzip" className="hidden" onChange={handleCheckFile} />
        <button
          onClick={() => checkFileRef.current?.click()}
          className="w-full mt-3 py-2 rounded-xl text-[11px] text-brown-light/55 border border-cream-dark/30 dark:border-accent/15 bg-transparent hover:bg-cream-dark/10 flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all"
        >
          <FileSearch size={13} /> 验一验备份文件（只读体检，不会导入）
        </button>
        {checkResult && (
          <div className="mt-2 rounded-xl border border-cream-dark/25 dark:border-accent/12 bg-white/40 dark:bg-black/10 p-3 space-y-1.5">
            <div className="text-[10px] text-brown-light/40 truncate">{checkResult.name}</div>
            <InspectionReport report={checkResult.report} />
          </div>
        )}
      </div>

      {/* 二一七〇批：云端自动备份健康一直是暗的——服务器每天在推聊天备份、每周在拍记忆快照，
          断了没人知道。这里把两条线的"最后一次成功"亮出来，坏了当场看见。 */}
      <SectionLabel count={2}>云端自动备份（服务器自动跑，这里只看账）</SectionLabel>
      <CloudBackupFreshness />

      <SectionLabel>服务器迁移 / 损毁灾备</SectionLabel>
      <div className="rounded-2xl border border-cream-dark/30 dark:border-accent/12 bg-white/45 dark:bg-[#1c1a17]/40 backdrop-blur-sm p-4 space-y-3">
        <div className="flex items-start gap-3">
          <Upload size={18} className="text-brown/70 dark:text-[#f2ead9]/75 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="font-serif text-[12.5px] text-brown dark:text-[#f2ead9]/90">立即刷新 GitHub 整站灾备</div>
            <div className="text-[10.5px] text-brown-light/45 leading-relaxed mt-1">
              导出前端、后端、部署文件、聊天正文、角色/设置、服务器配置与书稿、全部记忆和功能表；API、代理、Bark、Supabase 与登录密钥只以加密恢复包入仓。最多保留三份，自动删除最旧一份。
            </div>
          </div>
        </div>
        <button
          onClick={() => { void handleDisasterBackup(); }}
          disabled={disasterJob.state === 'running'}
          className="w-full flex items-center justify-center gap-2 py-3 min-h-[48px] rounded-xl text-sm bg-brown text-cream active:scale-[0.98] transition-all disabled:opacity-50"
        >
          {disasterJob.state === 'running'
            ? <><Loader2 size={17} className="animate-spin" /> 灾备进行中…</>
            : <><Upload size={17} /> 导出并备份到 GitHub 私仓</>}
        </button>
        {disasterJob.detail && (
          <div className={`text-[10.5px] text-center leading-relaxed ${disasterJob.state === 'failed' ? 'text-rose-warm' : disasterJob.state === 'succeeded' ? 'text-mint' : 'text-brown-light/55'}`}>
            {disasterJob.detail}
          </div>
        )}
        {!!disasterJob.snapshots?.length && (
          <div className="rounded-xl border border-cream-dark/25 dark:border-accent/12 bg-white/35 dark:bg-black/10 px-3">
            {disasterJob.snapshots.map((snapshot) => (
              <div key={snapshot.slot} className="flex items-center gap-2.5 py-2.5 border-b border-brown-light/10 last:border-0">
                <Database size={12} className="text-mint/80 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-[10.5px] text-brown/75 dark:text-[#f2ead9]/75">{snapshotSlotLabel[snapshot.slot]} · 项目与数据已对齐</div>
                  <div className="mt-0.5 text-[9px] font-mono text-brown-light/40 truncate">
                    {snapshot.createdAt ? new Date(snapshot.createdAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '时间待同步'} · {snapshot.snapshotCommit.slice(0, 8)}
                  </div>
                </div>
                <Check size={12} className="text-mint/80 shrink-0" />
              </div>
            ))}
          </div>
        )}
        <div className="text-[10px] text-mint/90 leading-relaxed text-center">
          API、Claude 静态代理、Bark、邮箱、Supabase、Git/Claude/Codex 登录凭据均已加密备份；GitHub 中不出现明文密钥。Claude 恢复后仍必须通过 {`203.0.113.10`} 的安全启动核验。
        </div>

        <div className="border-t border-brown-light/10 pt-3 space-y-2.5">
          <div className="flex items-start gap-3">
            <Download size={18} className="text-mint/80 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="font-serif text-[12.5px] text-brown dark:text-[#f2ead9]/90">从 GitHub 导入恢复</div>
              <div className="text-[10.5px] text-brown-light/45 leading-relaxed mt-1">
                先预演再确认：恢复密件和服务器配置，并导入同一快照的聊天、记忆与功能表；当前程序代码不会降回旧版本，服务器已有的新业务文件只补缺、不被旧快照覆盖。
              </div>
            </div>
          </div>
          <div className="grid grid-cols-[112px_minmax(0,1fr)] gap-2">
            <select
              value={githubRestoreSlot}
              onChange={(event) => { setGithubRestoreSlot(event.target.value as ProjectSnapshot['slot']); setGithubRestorePreview(null); }}
              disabled={githubRestoreBusy !== null}
              aria-label="选择 GitHub 灾备版本"
              className="min-h-[42px] rounded-xl border border-cream-dark/40 dark:border-accent/15 bg-white/55 dark:bg-black/15 px-3 text-[11px] text-brown dark:text-[#f2ead9]/80"
            >
              <option value="latest">最新一份</option>
              <option value="previous-1">上一份</option>
              <option value="previous-2">上两份</option>
            </select>
            <input
              type="password"
              value={githubRecoveryKey}
              onChange={(event) => { setGithubRecoveryKey(event.target.value); setGithubRestorePreview(null); }}
              disabled={githubRestoreBusy !== null}
              autoComplete="off"
              placeholder="换过接入密钥时，填备份当时的旧密钥"
              aria-label="GitHub 灾备恢复钥匙"
              className="min-h-[42px] min-w-0 rounded-xl border border-cream-dark/40 dark:border-accent/15 bg-white/55 dark:bg-black/15 px-3 text-[11px] text-brown dark:text-[#f2ead9]/80 placeholder:text-brown-light/30"
            />
          </div>
          <button
            onClick={() => { void previewGithubRestore(); }}
            disabled={githubRestoreBusy !== null}
            className="w-full min-h-[46px] rounded-xl border border-mint/35 text-mint bg-mint/[0.06] text-[12px] flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-50"
          >
            {githubRestoreBusy === 'preview' ? <Loader2 size={16} className="animate-spin" /> : <FileSearch size={16} />}
            先检查这份 GitHub 备份
          </button>
          {githubRestorePreview && (
            <div className="rounded-xl border border-mint/25 bg-mint/[0.06] p-3 space-y-2">
              <div className="text-[11px] text-brown/75 dark:text-[#f2ead9]/75 leading-relaxed">
                {snapshotSlotLabel[githubRestorePreview.slot]} · {new Date(githubRestorePreview.createdAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })} · 密件 {githubRestorePreview.secretFiles} 份 · 服务器文件 {githubRestorePreview.serverFiles + githubRestorePreview.structuredDataFiles} 份
              </div>
              <div className="text-[10px] text-mint leading-relaxed">✓ 密文与恢复钥匙可用　✓ Claude 出口锁为 {githubRestorePreview.pinnedClaudeStaticIp}　✓ 不回退当前程序版本</div>
              <button
                onClick={() => { void applyGithubRestore(); }}
                disabled={githubRestoreBusy !== null}
                className="w-full min-h-[44px] rounded-xl bg-mint text-white text-[12px] font-medium flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-50"
              >
                {githubRestoreBusy === 'apply' ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
                确认从这份导入恢复
              </button>
            </div>
          )}
          {githubRestoreNotice && (
            <div className={`text-[10.5px] leading-relaxed text-center ${githubRestoreNotice.includes('失败') || githubRestoreNotice.includes('中断') ? 'text-rose-warm' : githubRestoreDone ? 'text-mint' : 'text-brown-light/55'}`}>
              {githubRestoreNotice}
            </div>
          )}
          {githubRestoreDone && (
            <button onClick={() => { void navigateWhenVisible(); }} className="w-full min-h-[42px] rounded-xl bg-brown text-cream text-[11px] flex items-center justify-center gap-2 active:scale-[0.98] transition-all">
              <RefreshCw size={14} /> 刷新并载入恢复后的设置
            </button>
          )}
        </div>

        <div className="text-[10px] text-gold/80 leading-relaxed text-center">
          点击 GitHub 导出时会先把当前设备的聊天原图、录音、主题底图、相册与书完整加密入库；其他离线设备尚未同步的独有资产，需要在那台设备上再点一次 GitHub 导出。
        </div>
      </div>

      <HomecomingCard />

      {/* Clear all frontend settings */}
      {/* 一一四〇批：危险区从大红实心降权成红描边幽灵钮——它是最不常用的操作，不该和导出一样重 */}
      <div className="rounded-2xl border border-rose-warm/20 bg-rose-warm/[0.04] dark:bg-rose-warm/[0.06] p-4">
        <button
          onClick={() => setShowClearConfirm(true)}
          className="w-full flex items-center justify-center gap-2 py-3 min-h-[48px] rounded-xl text-sm border border-rose-warm/35 text-rose-warm/90 bg-transparent hover:bg-rose-warm/8 active:scale-[0.98] transition-all"
        >
          <Trash2 size={16} /> 清除所有数据和缓存
        </button>
        <div className="text-[10px] text-brown-light/30 text-center mt-2">把本地所有数据和缓存清得干干净净，恢复初始状态</div>
      </div>

      {showClearConfirm && (
        <div className="fixed inset-0 flex items-center justify-center z-[999] p-6 pgy-overlay">
          <div className="relative w-full max-w-sm modal-sheet backdrop-blur-xl rounded-2xl border modal-line p-5 space-y-4 pt-14">
            <OverlayCloseButton onClose={() => setShowClearConfirm(false)} label="关闭清除数据确认" />
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-rose-warm/15 flex items-center justify-center">
                <AlertTriangle size={20} className="text-rose-warm" />
              </div>
              <div>
                <div className="text-[15px] font-medium text-brown">确认清除</div>
                <div className="text-[11px] text-brown-light/40">此操作不可撤销</div>
              </div>
            </div>
            <div className="text-[12px] text-brown-light/60 leading-relaxed">
              确定要清除所有数据和缓存吗？这会把本地存储的一切清得干干净净——主题设置、卡片背景、头像、角色/群聊/连接配置、聊天记录与各页缓存等全部清除，页面恢复到初始默认状态。（云端记忆不受影响）
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => setShowClearConfirm(false)}
                className="flex-1 py-2.5 rounded-xl text-sm text-brown-light/50 border border-cream-dark/30 dark:border-accent/15 hover:bg-cream-dark/10 transition-colors"
              >
                取消
              </button>
              <button
                onClick={async () => {
                  // 清得干干净净：localStorage + sessionStorage + 所有 IndexedDB 库 + 所有 Cache Storage。
                  try { localStorage.clear(); } catch { /* ignore */ }
                  try { sessionStorage.clear(); } catch { /* ignore */ }
                  await clearLocalCacheDB().catch(() => {}); // 已知库名先清(聊天记录等)
                  // 四〇九〇批：设置影子库(starlight-idb)也按已知库名显式删——老浏览器不支持
                  // databases() 枚举时，残留的影子+武装标记会在重开后把用户刚清除的设置整包
                  // 复活（settingsArchiveGuard 救援判据：武装在案+影子比空主档新=必救）。
                  await new Promise<void>((res) => { try { const r = indexedDB.deleteDatabase('starlight-idb'); r.onsuccess = r.onerror = r.onblocked = () => res(); } catch { res(); } });
                  try {
                    const dbs = (indexedDB as any).databases ? await (indexedDB as any).databases() : [];
                    await Promise.all((dbs || []).map((d: any) => d?.name ? new Promise<void>((res) => { const r = indexedDB.deleteDatabase(d.name); r.onsuccess = r.onerror = r.onblocked = () => res(); }) : Promise.resolve()));
                  } catch { /* 浏览器不支持 databases() 就跳过 */ }
                  try { if (window.caches) { const ks = await caches.keys(); await Promise.all(ks.map((k) => caches.delete(k))); } } catch { /* ignore */ }
                  setShowClearConfirm(false);
                  void navigateWhenVisible();
                }}
                className="flex-1 py-2.5 rounded-xl text-sm font-medium bg-rose-warm text-white hover:bg-rose-warm/90 transition-colors"
              >
                确认清除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
