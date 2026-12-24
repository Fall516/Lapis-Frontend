import { useState, useEffect, useId, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { Settings, Server, Brain, Database, Wifi, WifiOff, RefreshCw, Loader2, Camera, Moon, Sun, Image, X, Bell, BarChart3, Palette, Save, RotateCcw, MessageCircle, Minus, Plus, Link2, ChevronRight, ChevronDown, Paintbrush, Trash2, Clock, Search, Layers, Coins, HeartHandshake, HardDrive, Wrench, Download, Upload, Copy, TerminalSquare, BookMarked, Volume2, Pencil, GripVertical, Lock, Sparkles, ShieldCheck, Braces } from 'lucide-react';
import { copyText } from '../utils/clipboard';
import { TTS_VOICES, ttsPreview } from '../utils/tts';
import {
  createTtsProfile,
  effectiveTtsProfiles,
  profileProviderLabel,
  selectedTtsProfile,
  TTS_PROVIDER_OPTIONS,
  type TtsProfile,
  type TtsProviderKind,
} from '../utils/ttsProfiles';
import { bjShift, bjDayIndex } from '../utils/bjTime.ts';
import { DEFAULT_NIGHT_END_MINUTE, DEFAULT_NIGHT_START_MINUTE, normalizeNightMinute } from '../utils/nightSchedule.ts';
import { beginSecureVoiceHandoff } from '../utils/voiceHandoff';
import { ColorEditPill } from '../components/PageColorEditor';
import { PinLockCard } from '../components/PinLockCard';
import { chatBackupNow, chatBackupStatus, chatBackupRestore, ensureChatBackupTimer } from '../utils/chatBackup';
import { settingsCloudBackupNow, settingsCloudConflictCopies, settingsCloudConflictCopyFullSince, settingsCloudConflictSince, settingsCloudRestoreConflictCopyNow, settingsCloudRestoreNow, settingsCloudSaveConflictCopy, settingsCloudStatus, settingsCloudUnresolvedSince, type SettingsConflictCopySummary } from '../utils/settingsCloudBackup';
import { settingsBackupFeedback } from '../utils/backupUiFeedback';
import { readStoragePersistState, requestPersistentStorage, formatBytes, type StoragePersistState } from '../utils/storagePersist';
import { localStorageUsageApprox } from '../utils/storageFailure';
import { LocalStorageCleanup } from '../components/LocalStorageCleanup';
import { Expl } from '../components/Expl';
import { scanBoardDuplicates, deleteBoardDuplicates, type DupScanRow } from '../utils/dedupeBoards';
import { supabase } from '../utils/supabase';
import { propagateBarkKeyToServer } from '../utils/barkKeyPropagate';
import { memInsert } from '../utils/memoryService';
import { pushMemoriesToOmbre } from '../utils/ombreSync';
import { DEFAULT_CLAUDE_SUB_MODEL, useAppStore, usePageBg, QUIET_NIGHT_V3, QUIET_NIGHT_V3_BUBBLES, QUIET_NIGHT_V3_CARD_BORDER, linkChatTopAndSafeArea } from '../stores/appStore';
import { readImageScaled } from '../utils/image';
import { MINT_FROST_DAY_WALLPAPER, MINT_FROST_NIGHT_WALLPAPER } from '../utils/themeAssets';
import { MINT_FROST_SCHEME_DATA } from '../utils/mintFrostDefaults';
import { EXTRA_BUILTIN_SCHEMES } from '../utils/builtinSchemesExtra';
import { POLAR_RECORD_SCHEME_DATA, POLAR_RECORD_DAY_WALLPAPER, POLAR_RECORD_NIGHT_WALLPAPER } from '../utils/polarRecordTheme';
import { FARM_PIXEL_SCHEME_DATA, FARM_PIXEL_DAY_WALLPAPER, FARM_PIXEL_NIGHT_WALLPAPER } from '../utils/farmPixelTheme';
import { LINEN_NOTES_SCHEME_DATA, LINEN_NOTES_DAY_WALLPAPER, LINEN_NOTES_NIGHT_WALLPAPER } from '../utils/linenNotesTheme';
import { KOREAN_DOT_SCHEME_DATA, KOREAN_DOT_DAY_WALLPAPER, KOREAN_DOT_NIGHT_WALLPAPER } from '../utils/koreanDotTheme';
import { STARLINE_SCHEME_DATA } from '../utils/starlineTheme';
import { CELESTIAL_GARDEN_SCHEME_DATA, CELESTIAL_GARDEN_DAY_WALLPAPER, CELESTIAL_GARDEN_NIGHT_WALLPAPER } from '../utils/celestialGardenTheme';
import { MATERIAL_PALETTE_GENERATOR_VERSION, generatePaletteSchemeData, normalizePaletteActionRoles, suggestPaletteName } from '../utils/themePaletteGenerator';
import { idbGet, idbSet } from '../utils/idbStore';
import { NumInput } from '../components/NumInput';
import { CacheHeartbeatSyncNotice } from '../components/CacheHeartbeatSyncNotice';
import { QuotaBurnPanel } from '../components/QuotaBurnPanel';
import { isBridgeUrl } from '../utils/imageGen';
import { useChatStore, invalidateRolePromptCache, rescuePendingRepliesNow, distillHealthFor, groupDistillHealthFor } from '../stores/chatStore';
import type { TokenUsageEntry } from '../stores/chatStore';
import { ColorPicker } from '../components/ColorPicker';
import { RolePickerModal } from '../components/RolePickerModal';
import { isClaudeOfficialModelId, platformTag } from '../utils/modelOwners';
import { modelPickOptions } from '../utils/modelGrouping';
import { useSaveFlash } from '../utils/useSaveFlash';
import { MemoryInspectCard } from '../components/MemoryInspectCard';
import { KEY_LS } from '../components/PeekSettings';
import { MemoryCheckupCard } from '../components/MemoryCheckupCard';
import { MemoryRecallPreviewCard } from '../components/MemoryRecallPreviewCard';
import { useSysAiHealth, SYS_AI_PRIMARY_COOLDOWN_MS, SYS_AI_LEDGER_CAP, SYS_AI_INCIDENT_CAP, sysAiIncidentCauseLabel, sysAiPurposeLabel } from '../utils/sysAiHealth';
import { sysAiTestChannel } from '../utils/summaryGen';
import { fetchServiceVersions, type ServiceVersions } from '../utils/serviceVersions';
import { clearKbBoxEvents, describeKbBoxEvent, readKbBoxEvents, type KbBoxEvent } from '../utils/keyboardBlackBox';
import { syncRoleIdentityPrompts } from '../utils/autoWake';
import { ToggleSwitch } from '../components/ToggleSwitch';
import { MotionCollapse } from '../components/MotionCollapse';
import { applyPwaIdentity } from '../utils/pwaIdentity';
import { beginPageCheck } from '../utils/pageCheckLifetime';
import { navigateWhenVisible } from '../utils/reloadRecovery';

// The hand-authored pure palettes predate the semantic split between foreground
// accents and solid action fills. Normalize them once so all ten obey the same
// day-light/night-dark button contract as the algorithmic palette builder.
const DAY_NIGHT_FIXED_EXTRA_BUILTIN_SCHEMES = EXTRA_BUILTIN_SCHEMES.map((scheme) => ({
  ...scheme,
  data: normalizePaletteActionRoles(scheme.data),
}));

interface ModuleSummaryRow {
  module: string;
  token_estimate: number;
  summary: string;
  updated_at: string;
}

const MODULE_LABELS: Record<string, string> = {
  memory: '记忆中心', mumble: '碎碎念', diary: '日记', music: '点歌',
  mood: '心情', roaming: '漫游', phone: '手机', read: '共读',
  todo: '待办', money: '零花钱', qa: '问答',
};

function serviceVersionLine(label: string, row?: ServiceVersions['server']): string {
  if (!row?.releaseId) return `${label} —`;
  let started = '启动时间未知';
  try {
    started = new Date(row.startedAt).toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch { /* 保留未知 */ }
  return `${label} ${row.releaseId} · ${started}启动`;
}

function TokenUsageChart({ usage, inline }: { usage: TokenUsageEntry[]; inline?: boolean }) {
  const categories = [
    { key: 'startup' as const, label: '开局读取', color: 'bg-lavender' },
    { key: 'chat' as const, label: '聊天对话', color: 'bg-autumn' },
    { key: 'feature' as const, label: '功能板块', color: 'bg-sage' },
  ];

  const totals = categories.map(({ key }) => {
    const entries = usage.filter((e) => e.category === key);
    return {
      input: entries.reduce((s, e) => s + e.inputTokens, 0),
      output: entries.reduce((s, e) => s + e.outputTokens, 0),
      cacheRead: entries.reduce((s, e) => s + e.cacheReadTokens, 0),
      cacheCreate: entries.reduce((s, e) => s + e.cacheCreateTokens, 0),
    };
  });

  const grandTotal = totals.reduce((s, t) => s + t.input + t.output + t.cacheRead + t.cacheCreate, 0);

  if (grandTotal === 0) {
    if (inline) return null;
    return (
      <div className="page-card text-center py-6 text-[12px] text-brown-light/30 bg-gradient-to-br from-autumn/5 to-lavender-light/5">
        本窗口还没有 token 消耗记录
      </div>
    );
  }

  const percents = totals.map((t) => {
    const total = t.input + t.output + t.cacheRead + t.cacheCreate;
    return grandTotal > 0 ? Math.round((total / grandTotal) * 100) : 0;
  });

  return (
    <div className={inline ? 'space-y-2' : 'page-card space-y-3 bg-gradient-to-br from-autumn/5 to-lavender-light/5'}>
      {!inline && (
        <div className="flex items-center gap-3 mb-1">
          <div className="w-8 h-8 rounded-lg bg-autumn/10 flex items-center justify-center">
            <BarChart3 size={14} className="text-autumn" />
          </div>
          <div>
            <div className="text-[13px] text-brown">消耗分析</div>
            <div className="text-[10px] text-brown-light/30">总计 {grandTotal.toLocaleString()} tokens</div>
          </div>
        </div>
      )}
      {inline && <div className="text-[10px] text-brown-light/40">总计 {grandTotal.toLocaleString()} tokens</div>}

      <div className="flex h-5 rounded-full overflow-hidden bg-cream-dark/20">
        {categories.map((cat, i) => {
          const pct = percents[i];
          if (pct === 0) return null;
          return (
            <div
              key={cat.key}
              className={`${cat.color} transition-all`}
              style={{ width: `${pct}%` }}
            />
          );
        })}
      </div>

      <div className="space-y-2">
        {categories.map((cat, i) => {
          const t = totals[i];
          const total = t.input + t.output + t.cacheRead + t.cacheCreate;
          if (total === 0) return null;
          return (
            <div key={cat.key} className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className={`w-2.5 h-2.5 rounded-full ${cat.color}`} />
                <span className="text-[12px] text-brown">{cat.label}</span>
              </div>
              <div className="text-right">
                <span className="text-[12px] text-brown font-medium">{percents[i]}%</span>
                <span className="text-[10px] text-brown-light/40 ml-1.5">{total.toLocaleString()}</span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="subtle-divider my-1" />
      <div className="grid grid-cols-2 gap-2 text-[10px]">
        <div className="flex justify-between">
          <span className="text-brown-light/40">输入</span>
          <span className="text-brown">{totals.reduce((s, t) => s + t.input, 0).toLocaleString()}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-brown-light/40">输出</span>
          <span className="text-brown">{totals.reduce((s, t) => s + t.output, 0).toLocaleString()}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-brown-light/40">缓存读取</span>
          <span className="text-mint">{totals.reduce((s, t) => s + t.cacheRead, 0).toLocaleString()}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-brown-light/40">缓存写入</span>
          <span className="text-brown">{totals.reduce((s, t) => s + t.cacheCreate, 0).toLocaleString()}</span>
        </div>
        {(() => {
          // 缓存命中率 = 命中缓存的输入 / 总输入(命中+未命中)。越高越省钱(策略§3 命中率可视化)。
          const tin = totals.reduce((s, t) => s + t.input, 0);
          const tread = totals.reduce((s, t) => s + t.cacheRead, 0);
          const denom = tin + tread;
          if (denom <= 0) return null;
          const rate = Math.round((tread / denom) * 100);
          return (
            <div className="flex justify-between pt-1 border-t border-cream-dark/15 dark:border-accent/8 mt-1">
              <span className="text-brown-light/40">缓存命中率</span>
              <span className={rate >= 50 ? 'text-mint font-medium' : 'text-brown'} title="命中缓存的输入占总输入的比例，越高越省钱">{rate}%</span>
            </div>
          );
        })()}
      </div>
    </div>
  );
}

function BudgetRow({ label, val, set, save }: { label: string; val: string; set: (v: string) => void; save: () => void }) {
  const { saved, flash, savedClass } = useSaveFlash();
  return (
    <div className="flex items-center gap-2">
      <span className="text-[10px] text-brown-light/40 w-16 shrink-0">{label}</span>
      <input value={val} onChange={(e) => set(e.target.value)} className="w-16 text-center rounded-lg px-2 py-1 text-xs border border-cream-dark/20 dark:border-accent/10 dark:bg-transparent focus:outline-none focus:border-accent/40" />
      <span className="text-[9px] text-brown-light/30">t</span>
      <button onClick={() => { save(); flash(); }} className={`ml-auto shrink-0 px-2 py-1 bg-accent text-white rounded-lg text-[10px] ${saved ? savedClass : ''}`}>{saved ? '已保存 ✓' : '保存'}</button>
    </div>
  );
}

// 「我自己」用户档案卡：放设置页最上面。头像/名称/签名/相关资料 → 全局注入每个角色的系统提示。
function UserProfileCard() {
  const userProfile = useAppStore((s) => s.userProfile);
  const setUserProfile = useAppStore((s) => s.setUserProfile);
  const [name, setName] = useState(userProfile.name);
  const [signature, setSignature] = useState(userProfile.signature);
  const [bio, setBio] = useState(userProfile.bio);
  const [lifeContext, setLifeContext] = useState(userProfile.lifeContext || '');
  const [preferencesAndRelationship, setPreferencesAndRelationship] = useState(userProfile.preferencesAndRelationship || '');
  const [additionalNotes, setAdditionalNotes] = useState(userProfile.additionalNotes || '');
  const fileRef = useRef<HTMLInputElement>(null);
  const { saved, flash, savedClass } = useSaveFlash();
  const [expanded, setExpanded] = useState(false);
  // 四七〇〇批：保存后自动收起的定时器（组件卸载时清掉，防迟到的 setState）
  const collapseTimer = useRef<number | null>(null);
  useEffect(() => () => { if (collapseTimer.current) window.clearTimeout(collapseTimer.current); }, []);

  const pickAvatar = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || file.size > 5 * 1024 * 1024) return;
    const reader = new FileReader();
    reader.onload = () => setUserProfile({ avatar: reader.result as string });
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const save = () => {
    setUserProfile({
      name: name.trim(),
      signature: signature.trim(),
      bio: bio.trim(),
      lifeContext: lifeContext.trim(),
      preferencesAndRelationship: preferencesAndRelationship.trim(),
      additionalNotes: additionalNotes.trim(),
    });
    invalidateRolePromptCache(undefined, { preserveStableLayer: true }); // 资料立即重建，独立记忆慢层保留成功快照
    // 用户资料是全局共用：只在点保存时把已有后台配置/漫游会话同步一次，不启动模型或新任务。
    for (const role of useAppStore.getState().roles) void syncRoleIdentityPrompts(role);
    flash();
    // 四七〇〇批·保存后智能折叠：个人资料卡＝单一内容卡（一张表单一个保存），亮0.9秒「已保存✓」后
    // 自动收起；收起后的头行本来就回显最新名字/签名，折叠本身即“存好了”的确认。
    if (collapseTimer.current) window.clearTimeout(collapseTimer.current);
    collapseTimer.current = window.setTimeout(() => setExpanded(false), 900);
  };

  return (
    <div className="space-y-3">
      <div className="text-[10px] text-brown-light/35 uppercase tracking-[0.12em] flex items-center gap-1.5">
        <Camera size={10} className="text-accent/40" />
        个人资料
        {expanded && <button onClick={() => setExpanded(false)} className="ml-auto normal-case tracking-normal text-[11px] text-brown-light/45">收起 ⌃</button>}
      </div>
      {!expanded && (
        <button onClick={() => setExpanded(true)} className="page-card w-full flex items-center gap-3 px-4 py-3.5 active:scale-[0.99] transition-transform" style={{ borderRadius: '1rem 1.5rem 1rem 1.5rem' }}>
          <div className="w-9 h-9 rounded-xl overflow-hidden bg-accent/10 flex items-center justify-center shrink-0">
            {userProfile.avatar
              ? <img src={userProfile.avatar} alt="" className="w-full h-full object-cover" />
              : <Camera size={16} className="text-accent/60" />}
          </div>
          <div className="min-w-0 flex-1 text-left">
            <div className="text-[13px] text-brown font-light truncate">{userProfile.name || '未设置名字'}</div>
            <div className="text-[10px] text-brown-light/45 truncate">{userProfile.signature || '点这里填我的头像 / 名字 / 资料'}</div>
          </div>
          <ChevronRight size={16} className="text-brown-light/25 transition-transform" />
        </button>
      )}
      {expanded && (
      <div className="page-card space-y-3" style={{ borderRadius: '1.75rem 0.75rem 1.75rem 0.75rem' }}>
        <div className="flex items-center gap-3">
          <button onClick={() => fileRef.current?.click()} title="点按上传头像" className="relative w-14 h-14 rounded-2xl overflow-hidden bg-accent/10 flex items-center justify-center shrink-0 active:scale-95 transition-transform">
            {userProfile.avatar
              ? <img src={userProfile.avatar} alt="" className="w-full h-full object-cover" />
              : <Camera size={16} className="text-accent/60" />}
            <span className="absolute inset-0 hover: transition-colors pgy-overlay" />
          </button>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={pickAvatar} />
          <div className="flex-1 space-y-2">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="我的名字" className="w-full bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-sm text-brown border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40 transition-colors" />
            <input value={signature} onChange={(e) => setSignature(e.target.value)} placeholder="个性签名" className="w-full bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[13px] text-brown border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40 transition-colors" />
          </div>
        </div>
        <label className="block space-y-1">
          <span className="text-[10px] text-brown-light/40">基本资料</span>
          <textarea value={bio} onChange={(e) => setBio(e.target.value)} placeholder="你的身份、常用称呼、稳定背景…" rows={3} className="w-full bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[13px] text-brown leading-relaxed border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40 transition-colors resize-y" />
        </label>
        <label className="block space-y-1">
          <span className="text-[10px] text-brown-light/40">生活背景</span>
          <textarea value={lifeContext} onChange={(e) => setLifeContext(e.target.value)} placeholder="最近的生活阶段、作息、工作学习、重要环境…" rows={3} className="w-full bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[13px] text-brown leading-relaxed border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40 transition-colors resize-y" />
        </label>
        <label className="block space-y-1">
          <span className="text-[10px] text-brown-light/40">偏好与相处</span>
          <textarea value={preferencesAndRelationship} onChange={(e) => setPreferencesAndRelationship(e.target.value)} placeholder="你喜欢怎样交流、在意什么、希望彼此怎么相处…" rows={3} className="w-full bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[13px] text-brown leading-relaxed border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40 transition-colors resize-y" />
        </label>
        <label className="block space-y-1">
          <span className="text-[10px] text-brown-light/40">补充说明</span>
          <textarea value={additionalNotes} onChange={(e) => setAdditionalNotes(e.target.value)} placeholder="其他希望所有角色长期知道、但不适合放进聊天记忆的资料…" rows={2} className="w-full bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[13px] text-brown leading-relaxed border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40 transition-colors resize-y" />
        </label>
        <div className="flex items-center justify-between">
          {/* 七八〇批：说明收进可折叠，文案未改 */}
          <MiniExpl text="所有角色/通道共用；只在点保存时更新一次稳定缓存" />
          <button onClick={save} className={`px-4 py-1.5 bg-accent text-white rounded-xl text-xs font-medium transition-colors ${saved ? savedClass : ''}`}>{saved ? '已保存 ✓' : '保存'}</button>
        </div>
      </div>
      )}
    </div>
  );
}

// 用量走势小图（Token 管理卡里的"每日/每月用量"）：数据源 appStore.tokenDaily（按角色×按天流水）。
// 按天=最近14天、按月=最近6个月；可切角色（全部/单个）。上线前的老账没有日期，归"更早"一笔显示。
// 图表遵循单色系柱图规范：细柱+4px圆头+2px间隙、只给"最高的那根"和"当前这根"标数、悬停看逐日明细。
function UsageTrendSection() {
  const tokenDaily = useAppStore((s) => s.tokenDaily);
  const tokensByAi = useAppStore((s) => s.tokensByAi);
  const roles = useAppStore((s) => s.roles);
  const [viewRole, setViewRole] = useState<string>('all');
  const [mode, setMode] = useState<'day' | 'month'>('day');

  const roleName = (aiId: string) => roles.find((r) => r.id === aiId)?.name || (aiId === 'companion' ? 'name' : aiId);
  const sumT = (t?: { input: number; output: number; cacheRead: number; cacheCreate: number }) =>
    t ? t.input + t.output + t.cacheRead + t.cacheCreate : 0;
  // 有账可看的角色（总分账或按天流水里出现过的）
  const roleIds = Array.from(new Set([...Object.keys(tokensByAi || {}), ...Object.keys(tokenDaily || {})]))
    .filter((rid) => sumT((tokensByAi || {})[rid]) > 0 || Object.keys((tokenDaily || {})[rid] || {}).length > 0);

  // 汇总"日期 → 当日总量"（全部=各角色相加；单角色=它自己的流水）
  const dayTotals: Record<string, number> = {};
  const srcRoles = viewRole === 'all' ? Object.keys(tokenDaily || {}) : [viewRole];
  for (const rid of srcRoles) {
    for (const [day, t] of Object.entries((tokenDaily || {})[rid] || {})) dayTotals[day] = (dayTotals[day] || 0) + sumT(t);
  }

  const fmtK = (n: number) => (n >= 1000000 ? `${(n / 1000000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
  const dayKey = (d: Date) => d.toISOString().slice(0, 10); // d=承载北京日历日的UTC午夜Date

  // 组装序列：按天=最近14天，按月=最近6个月
  const series: { label: string; full: string; value: number; isNow: boolean }[] = [];
  if (mode === 'day') {
    for (let i = 13; i >= 0; i--) {
      const d = new Date((bjDayIndex() - i) * 86400000); // 承载北京日历日的UTC午夜
      series.push({ label: `${d.getUTCDate()}`, full: `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`, value: dayTotals[dayKey(d)] || 0, isNow: i === 0 });
    }
  } else {
    const b = bjShift();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth() - i, 1));
      const prefix = d.toISOString().slice(0, 7);
      const v = Object.entries(dayTotals).reduce((acc, [day, val]) => (day.startsWith(prefix) ? acc + val : acc), 0);
      series.push({ label: `${d.getUTCMonth() + 1}月`, full: `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月`, value: v, isNow: i === 0 });
    }
  }
  const maxVal = Math.max(...series.map((p) => p.value), 1);
  const maxIdx = series.reduce((best, p, i) => (p.value > series[best].value ? i : best), 0);
  const nowVal = series[series.length - 1]?.value || 0;
  const rangeTotal = series.reduce((acc, p) => acc + p.value, 0);
  // "更早"= 此功能上线前的老账（角色总分账 − 按天流水之和），只在确实有差值时显示
  const trackedSum = srcRoles.reduce((acc, rid) => acc + Object.values((tokenDaily || {})[rid] || {}).reduce((a, t) => a + sumT(t), 0), 0);
  const totalSum = (viewRole === 'all' ? Object.values(tokensByAi || {}) : [(tokensByAi || {})[viewRole]]).reduce((acc, t) => acc + sumT(t), 0);
  const earlier = Math.max(0, totalSum - trackedSum);
  const BAR_MAX = 48; // 柱区高度(px)，柱高按占比换算

  return (
    <div className="bg-accent/5 dark:bg-accent/8 rounded-xl p-3 space-y-2">
      <div className="flex items-center justify-between">
        <div className="text-[10px] text-accent/60">用量走势</div>
        <div className="flex gap-0.5 p-0.5 bg-cream-dark/20 dark:bg-[#252220] rounded-lg">
          {(['day', 'month'] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)} className={`px-2 py-0.5 text-[9px] rounded-md transition-colors ${mode === m ? 'bg-white dark:bg-[#2a2825] text-brown shadow-sm' : 'text-brown-light/40'}`}>
              {m === 'day' ? '按天' : '按月'}
            </button>
          ))}
        </div>
      </div>
      {roleIds.length > 1 && (
        <div className="flex gap-1 flex-wrap">
          {['all', ...roleIds].map((rid) => (
            <button key={rid} onClick={() => setViewRole(rid)} className={`px-2 py-0.5 text-[9px] rounded-full border transition-colors ${viewRole === rid ? 'bg-accent/15 border-accent/30 text-brown' : 'border-cream-dark/25 dark:border-accent/10 text-brown-light/40'}`}>
              {rid === 'all' ? '全部' : roleName(rid)}
            </button>
          ))}
        </div>
      )}
      {/* 柱状小图：悬停/长按每根柱看当天(当月)明细 */}
      <div className="flex items-end gap-[2px] pt-4" style={{ height: BAR_MAX + 22 }}>
        {series.map((p, i) => {
          const barH = p.value > 0 ? Math.max(4, Math.round((p.value / maxVal) * BAR_MAX)) : 2;
          const showLabel = p.value > 0 && (i === maxIdx || p.isNow);
          return (
            <div key={i} className="flex-1 relative flex justify-center items-end h-full" title={`${p.full}：${p.value.toLocaleString()} tokens`}>
              {showLabel && (
                <span className="absolute left-1/2 -translate-x-1/2 text-[8px] text-brown-light/55 font-mono leading-none whitespace-nowrap" style={{ bottom: barH + 3 }}>{fmtK(p.value)}</span>
              )}
              <div className={`w-full max-w-[16px] rounded-t-[4px] ${p.isNow ? 'bg-accent/70 dark:bg-accent/60' : p.value > 0 ? 'bg-accent/30 dark:bg-accent/25' : 'bg-cream-dark/30 dark:bg-[#2a2825]'}`} style={{ height: barH }} />
            </div>
          );
        })}
      </div>
      <div className="flex justify-between text-[8px] text-brown-light/35 font-mono -mt-1">
        <span>{series[0].full}</span>
        <span>{series[series.length - 1].full}</span>
      </div>
      <div className="flex gap-3 flex-wrap text-[9px] text-brown-light/50">
        <span>{mode === 'day' ? '今天' : '本月'} {nowVal.toLocaleString()}</span>
        <span>{mode === 'day' ? '近14天' : '近6个月'} {rangeTotal.toLocaleString()}</span>
        {earlier > 0 && <span className="text-brown-light/30">更早 {earlier.toLocaleString()}（此前未按天记账）</span>}
      </div>
      {rangeTotal === 0 && <div className="text-[10px] text-brown-light/45">按天记账刚开始，之后每次对话都会自动记到这里</div>}
    </div>
  );
}

function TokenManagementCard() {
  const tokenUsage = useChatStore((s) => s.tokenUsage);
  const singleSummaryBudget = useAppStore((s) => s.singleSummaryBudget);
  const setSingleSummaryBudget = useAppStore((s) => s.setSingleSummaryBudget);
  const batchSummaryBudget = useAppStore((s) => s.batchSummaryBudget);
  const setBatchSummaryBudget = useAppStore((s) => s.setBatchSummaryBudget);
  const [summaries, setSummaries] = useState<ModuleSummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [singleInput, setSingleInput] = useState(String(singleSummaryBudget));
  const [batchInput, setBatchInput] = useState(String(batchSummaryBudget));
  const cumulativeTokens = useAppStore((s) => s.cumulativeTokens);
  const tokensByAi = useAppStore((s) => s.tokensByAi);
  const roles = useAppStore((s) => s.roles);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const [activeView, setActiveView] = useState<'analysis' | 'budget'>('analysis');
  const [expanded, setExpanded] = useState(false); // 默认收起：只显示历史总消耗，点击才展开完整卡片

  const load = async () => {
    setLoading(true);
    const { data } = await supabase
      .from('module_summaries')
      .select('module, token_estimate, summary, updated_at')
      .eq('ai_id', currentAiId)
      .order('token_estimate', { ascending: false });
    if (data) setSummaries(data);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const totalTokens = summaries.reduce((sum, s) => sum + s.token_estimate, 0);
  const topModule = summaries[0];
  const grandTotal = cumulativeTokens.input + cumulativeTokens.output + cumulativeTokens.cacheRead + cumulativeTokens.cacheCreate;
  // 缓存命中率(2026-07-10 用户批准的优化③)：缓存读取 ÷ (缓存读取+新输入) ——
  // 这个比例越高，说明"稳定前缀吃厂商缓存"的省钱设计干得越好(缓存读取的价格通常只有原价的1/10)。
  const cacheDen = cumulativeTokens.cacheRead + cumulativeTokens.input;
  const cacheHitPct = cacheDen > 0 ? Math.round((cumulativeTokens.cacheRead / cacheDen) * 100) : null;
  // 按角色 token 分账（#8/#59）：每个角色各烧了多少，从高到低。
  const byAiRows = Object.entries(tokensByAi)
    .map(([aiId, t]) => ({ aiId, total: t.input + t.output + t.cacheRead + t.cacheCreate }))
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total);
  const roleName = (aiId: string) => roles.find((r) => r.id === aiId)?.name || (aiId === 'companion' ? 'name' : aiId);

  return (
    <div className="space-y-3">
      {/* 原"Token 管理"小标题已删——上面区标题已是"Token · 记忆 · 缓存"，两个标题重复(用户反馈)。 */}
      {!expanded ? (
        <button
          onClick={() => setExpanded(true)}
          className="page-card w-full flex items-center justify-between active:scale-[0.99] transition-transform"
          style={{ borderRadius: '0.75rem 1.75rem 0.75rem 1.75rem' }}
        >
          <div className="text-left">
            <div className="text-[10px] text-accent/60">历史总消耗</div>
            <div className="text-[18px] text-brown font-light font-mono">{grandTotal.toLocaleString()}<span className="text-[10px] text-brown-light/40 ml-1">tokens</span></div>
            {cacheHitPct !== null && (
              <div className="text-[9px] text-brown-light/40 mt-0.5" title="缓存读取÷(缓存读取+新输入)。越高越省钱——缓存读取通常只按原价1/10计费">
                缓存命中 <span className={`font-mono ${cacheHitPct >= 50 ? 'text-mint' : cacheHitPct >= 25 ? 'text-accent' : 'text-brown-light/50'}`}>{cacheHitPct}%</span>
                <span className="text-brown-light/30">（已省约 {Math.round(cumulativeTokens.cacheRead * 0.9).toLocaleString()} tokens 的钱）</span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-1 text-brown-light/30">
            <span className="text-[10px]">展开明细</span>
            <ChevronRight size={15} />
          </div>
        </button>
      ) : (
      <div className="page-card space-y-4" style={{ borderRadius: '0.75rem 1.75rem 0.75rem 1.75rem' }}>
        <button onClick={() => setExpanded(false)} className="w-full flex items-center justify-between text-brown-light/35 hover:text-brown transition-colors -mb-1">
          <span className="text-[11px]">收起</span>
          <ChevronRight size={14} className="rotate-90" />
        </button>
        <div className="flex gap-1 p-0.5 bg-cream-dark/20 dark:bg-[#252220] rounded-xl">
          <button
            onClick={() => setActiveView('analysis')}
            className={`flex-1 py-1.5 text-[11px] rounded-lg transition-colors ${
              activeView === 'analysis' ? 'bg-white dark:bg-[#2a2825] text-brown shadow-sm' : 'text-brown-light/40'
            }`}
          >
            消耗分析
          </button>
          <button
            onClick={() => setActiveView('budget')}
            className={`flex-1 py-1.5 text-[11px] rounded-lg transition-colors ${
              activeView === 'budget' ? 'bg-white dark:bg-[#2a2825] text-brown shadow-sm' : 'text-brown-light/40'
            }`}
          >
            预算设置
          </button>
        </div>

        {loading ? (
          <div className="text-center py-3"><Loader2 size={14} className="animate-spin text-brown-light/30 mx-auto" /></div>
        ) : activeView === 'analysis' ? (
          <div className="space-y-3">
            <div className="bg-accent/5 dark:bg-accent/8 rounded-xl p-3">
              <div className="flex items-center justify-between mb-2">
                <div className="text-[10px] text-accent/60">历史总消耗</div>
                <button onClick={load} title="刷新用量统计" aria-label="刷新用量统计" className="text-brown-light/25 hover:text-accent transition-colors"><RefreshCw size={11} /></button>
              </div>
              <div className="text-[18px] text-brown font-light font-mono">{(cumulativeTokens.input + cumulativeTokens.output + cumulativeTokens.cacheRead + cumulativeTokens.cacheCreate).toLocaleString()}<span className="text-[10px] text-brown-light/40 ml-1">tokens</span></div>
              <div className="flex gap-3 mt-2 text-[9px] text-brown-light/50">
                <span>输入 {cumulativeTokens.input.toLocaleString()}</span>
                <span>输出 {cumulativeTokens.output.toLocaleString()}</span>
                <span>缓存 {(cumulativeTokens.cacheRead + cumulativeTokens.cacheCreate).toLocaleString()}</span>
              </div>
            </div>
            <QuotaBurnPanel />
            <div className="rounded-xl border border-accent/10 bg-cream/10 dark:bg-white/[0.03] px-2.5 py-2 text-[9.5px] leading-relaxed text-brown-light/45">
              智能家居（Home Assistant）本身不烧 LLM 额度：开关灯、查状态走服务器直连 HA 的 REST 调用，不经过模型；它的 token 只记在「产生这条指令」的那一轮聊天或漫游里，所以报告里没有单独的「智能家居」一栏，不是漏记。
            </div>
            {byAiRows.length > 0 && (
              <div className="bg-accent/5 dark:bg-accent/8 rounded-xl p-3">
                <div className="text-[10px] text-accent/60 mb-2">按角色消耗</div>
                <div className="space-y-1.5">
                  {byAiRows.map((r) => {
                    const pct = grandTotal > 0 ? (r.total / grandTotal) * 100 : 0;
                    return (
                      <div key={r.aiId} className="flex items-center gap-2">
                        <span className="text-[10px] text-brown-light/55 w-14 truncate">{roleName(r.aiId)}</span>
                        <div className="flex-1 h-2 bg-cream-dark/20 dark:bg-[#252220] rounded-full overflow-hidden">
                          <div className="h-full rounded-full bg-accent/25 dark:bg-accent/20 transition-all" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="text-[9px] text-brown-light/30 w-12 text-right">{r.total.toLocaleString()}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            <UsageTrendSection />
            {summaries.length === 0 ? (
              <div className="text-[11px] text-brown-light/30 text-center py-2">还没有模块摘要数据</div>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <div className="text-[11px] text-brown-light/40">模块消耗 ~{totalTokens} tokens</div>
                </div>
                {topModule && (
                  <div className="bg-accent/5 dark:bg-accent/8 rounded-xl p-3">
                    <div className="text-[10px] text-accent/60 mb-1">最高消耗板块</div>
                    <div className="text-[13px] text-brown font-light">{MODULE_LABELS[topModule.module] || topModule.module}</div>
                    <div className="text-[10px] text-brown-light/35 mt-0.5">~{topModule.token_estimate} tokens · {totalTokens > 0 ? Math.round((topModule.token_estimate / totalTokens) * 100) : 0}%</div>
                  </div>
                )}
                <div className="space-y-1.5">
                  {summaries.map((s) => {
                    const pct = totalTokens > 0 ? (s.token_estimate / totalTokens) * 100 : 0;
                    return (
                      <div key={s.module} className="flex items-center gap-2">
                        <span className="text-[10px] text-brown-light/50 w-14 truncate">{MODULE_LABELS[s.module] || s.module}</span>
                        <div className="flex-1 h-2 bg-cream-dark/20 dark:bg-[#252220] rounded-full overflow-hidden">
                          <div className="h-full rounded-full bg-accent/25 dark:bg-accent/20 transition-all" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="text-[9px] text-brown-light/30 w-10 text-right">~{s.token_estimate}t</span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
            {tokenUsage.length > 0 && (
              <div className="border-t border-accent/8 pt-3 space-y-2">
                <div className="text-[11px] text-brown-light/40">当前窗口消耗</div>
                <TokenUsageChart usage={tokenUsage} inline />
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {[
              { label: '单板块上限', val: singleInput, set: setSingleInput, save: () => { const v = parseInt(singleInput); if (v > 0) setSingleSummaryBudget(v); } },
              { label: '批量总上限', val: batchInput, set: setBatchInput, save: () => { const v = parseInt(batchInput); if (v > 0) setBatchSummaryBudget(v); } },
            ].map(item => (
              <BudgetRow key={item.label} {...item} />
            ))}
          </div>
        )}

        <div className="border-t border-cream-dark/15 dark:border-accent/6 pt-3">
          <MiniExpl text="这两个上限只掐「生成摘要」的花销：单板块上限＝每个板块摘要最多用多少 token，批量总上限＝一次批量生成所有摘要的总和上限。生成摘要已移到「空间页」右上角 ✦ 按钮，按需生成，不在这里自动消耗 token。" /></div>
      </div>
      )}
    </div>
  );
}

// ── 主题定制 v9 ──
// v9 新增（用户点名一批，同源归并）：状态栏(时间条上面/meta theme-color)、小功能子页面背景、
// 聊天子页面背景(tavern)、聊天左右侧栏(两抽屉同源一项)、聊天输入框、主题定制页签栏(两条胶囊同源一项)、
// 聊天按钮外圈(orb-ring)、四芒星点缀色(star-decor：dock中键星+DAY星芒+页脚星+氛围星+重要度star-4 同源一项)。
// 可调色项清单：全面排查前端实际用色后，按【视觉占比从大到小】排序，每项标中文说明；全部无级调色。
// v8 新增：小卡片底色/边框、App框边框、UI栏 dock 边框、弹窗卡片底色/边框、漫游页主色、
// 设置页主色、底栏聊天按钮——把之前硬编码/走 CSS 默认的高频细节色全部接进来（白天/夜晚两套照旧）。
// kind='border' 是特殊行：直接读写 cardBorderColorDay / cardBorderColorNight（老"边框颜色"字段），
// 白天/夜晚跟随上面的模式切换，点 × 恢复该模式默认。
const DAY_BORDER_DEFAULT = 'rgba(160, 138, 108, 0.6)';
const COLOR_ROWS: Array<{ kind: 'theme' | 'bubble' | 'text' | 'border'; key: string; label: string; hint: string; def: string }> = [
  { kind: 'theme', key: 'cream', label: '页面背景', hint: '全局底色，占比最大（首页/空间的渐变底跟随）', def: '#ece1cb' },
  { kind: 'theme', key: 'cream-dark', label: '深背景', hint: '浅色分块 / 分隔带', def: '#dbcca9' },
  { kind: 'theme', key: 'subpage-bg', label: '小功能子页面背景', hint: '空间页里日记/记忆中心/点歌等所有小功能子页面的整页底色（默认跟页面背景）', def: '#ece1cb' },
  { kind: 'theme', key: 'tavern-bg', label: '聊天子页面背景', hint: '聊天里预设/世界书/正则那个页面的整页底色（默认跟页面背景）', def: '#ece1cb' },
  { kind: 'theme', key: 'card-bg', label: '小卡片底色', hint: '空间/设置等页白卡片的底色（配合"卡片透明度"）', def: '#ffffff' },
  { kind: 'border', key: 'card-border', label: '小卡片边框', hint: '白卡片的细线边框色（同"其他"里的边框颜色）', def: '#a08a6c' },
  { kind: 'theme', key: 'tile-bg', label: 'App框', hint: '首页/空间页玻璃格子底色（配合"App框透明度"）', def: '#ffffff' },
  { kind: 'theme', key: 'tile-border', label: 'App框边框', hint: '玻璃格子的细线边框色', def: '#c8a86f' },
  { kind: 'theme', key: 'tile-label', label: 'App框下文字', hint: '首页玻璃格子下面那行小字的颜色（透明度在"其他"页签里调）', def: '#7a6a5c' },
  { kind: 'theme', key: 'dock-bg', label: 'UI栏 dock', hint: '底部悬浮导航胶囊底色', def: '#ffffff' },
  { kind: 'theme', key: 'dock-border', label: 'UI栏 dock 边框', hint: '底部悬浮胶囊的细线边框色', def: '#c8a86f' },
  { kind: 'theme', key: 'modal-bg', label: '弹窗卡片底色', hint: '各种弹窗/下栏那张半透明模糊卡的底色', def: '#fbf8f2' },
  { kind: 'theme', key: 'modal-border', label: '弹窗卡片边框', hint: '弹窗卡的细线边框色', def: '#c8a470' },
  { kind: 'theme', key: 'chat-page-bg', label: '聊天页底色', hint: '聊天消息区整片的底色（默认跟"页面背景"一起变，想单独换再调这里）', def: '#ece1cb' },
  { kind: 'theme', key: 'chat-top-bg', label: '聊天顶栏＋顶部安全区', hint: '角色姓名栏与它上面的手机安全区始终同色', def: '#dbcca9' },
  // 二六〇〇批：底部dock退出本键管辖（全站统一走「UI栏dock颜色」磨砂），本键只染输入圆卡
  { kind: 'theme', key: 'chat-bottom-bg', label: '聊天底栏＋输入区外围', hint: '聊天页输入圆卡的底色；底部dock颜色全站统一走「UI栏dock颜色」', def: '#ffffff' },
  { kind: 'theme', key: 'chat-drawer-bg', label: '聊天左右侧栏', hint: '聊天页左侧(全部聊天)/右侧(角色设置)两个抽屉的底色，同源一起变', def: '#ece1cb' },
  { kind: 'theme', key: 'chat-input-bg', label: '聊天输入框', hint: '打字那个框本身的底色', def: '#e6dbc2' },
  { kind: 'theme', key: 'bar-top-bg', label: '顶部时间条', hint: '最顶上那条时间/天数小横条', def: '#dbcca9' },
  { kind: 'theme', key: 'roam-main', label: '漫游页主色', hint: '漫游页的橘色点睛（漫游中标识/星星/底栏横幅）', def: '#d67c43' },
  { kind: 'theme', key: 'settings-main', label: '设置页主色', hint: '设置页整页的强调色（图标/开关/按钮）', def: '#c8a470' },
  { kind: 'theme', key: 'theme-tab-bg', label: '主题定制页签栏', hint: '这里"配色/底图/方案/其他"和"白天/夜晚"两个切换胶囊的底色', def: '#dbcca9' },
  { kind: 'theme', key: 'floating-action', label: '右下角按钮', hint: '各页面右下角悬浮按钮、回到底部按钮的主色', def: '#c8a470' },
  { kind: 'bubble', key: 'userBg', label: '聊天气泡·我的底色', hint: '聊天里我发言的气泡（白天生效）', def: '#f2e4b0' },
  { kind: 'bubble', key: 'userText', label: '聊天气泡·我的文字', hint: '', def: '#3a2e26' },
  { kind: 'bubble', key: 'assistantBg', label: '聊天气泡·角色底色', hint: '聊天里角色的气泡（白天生效）', def: '#ffffff' },
  { kind: 'bubble', key: 'assistantText', label: '聊天气泡·角色文字', hint: '', def: '#3a2e26' },
  { kind: 'text', key: 'chat-action', label: '聊天·动作描写文字', hint: '所有角色与群聊括号内动作；留空继承正文并自动淡化', def: '#7a6a5c' },
  { kind: 'text', key: 'chat-quote', label: '聊天·双引号台词文字', hint: '所有角色与群聊完整双引号内的话；留空跟随主题重点色', def: '#9a6f78' },
  { kind: 'theme', key: 'send-btn', label: '聊天发送按钮', hint: '发送键颜色', def: '#bf8568' },
  { kind: 'theme', key: 'nav-orb', label: '聊天按钮（底栏）', hint: '底栏中央凸起圆形聊天钮的内芯颜色', def: '#bb8f56' },
  { kind: 'theme', key: 'orb-ring', label: '聊天按钮外圈', hint: '底栏中央聊天钮旁边那一圈描边/光环的颜色', def: '#c8a470' },
  { kind: 'theme', key: 'star-decor', label: '四芒星点缀色', hint: 'dock中键星星＋主页DAY背后星芒＋页脚/氛围小星等四芒星装饰一起变（中键星星默认白色）', def: '#c8a470' },
  { kind: 'theme', key: 'brown', label: '主文字', hint: '正文主色', def: '#3a2e26' },
  { kind: 'theme', key: 'brown-light', label: '次文字', hint: '辅助说明文字', def: '#7a6a5c' },
  { kind: 'text', key: 'page-title', label: '页面标题文字', hint: '各子页面的大标题', def: '#3a2e26' },
  { kind: 'theme', key: 'accent', label: '强调色', hint: '焦点/高亮，少量点睛', def: '#c8a470' },
  { kind: 'theme', key: 'accent-dim', label: '强调色·深', hint: '深一档的强调（标题点缀）', def: '#7a6545' },
];

// 每种模式六个主要背景，首页头图与栏图继续独立保留。
const PAGE_BG_ITEMS = [
  { id: 'page-bg-home', label: '主页' },
  { id: 'page-bg-space', label: '空间' },
  { id: 'page-bg-roaming', label: '漫游' },
  { id: 'page-bg-settings', label: '设置' },
  { id: 'chat-bg', label: '聊天' },
  { id: 'launch-bg', label: '开屏' },
];
const IMAGE_BLUR_ITEMS = [
  ...PAGE_BG_ITEMS.filter(item => item.id !== 'launch-bg'),
  { id: 'home-banner', label: '首页头图' },
  { id: 'chat-bar-top', label: '聊天顶栏' },
  { id: 'chat-bar-bottom', label: '聊天底栏' },
  { id: 'bar-top', label: '时间条' },
  { id: 'bar-bottom', label: '底部 dock' },
];

// ── 自定义方案（localStorage，多套可存、一键切换） ──
const SCHEMES_KEY = 'starlight-theme-schemes';
const LAUNCH_IDENTITIES = ['mint', 'botanical', 'celestial', 'polar', 'farm', 'linen', 'paper', 'korean-dot'] as const;
type LaunchIdentity = typeof LAUNCH_IDENTITIES[number];
const isLaunchIdentity = (value: unknown): value is LaunchIdentity =>
  typeof value === 'string' && (LAUNCH_IDENTITIES as readonly string[]).includes(value);

export interface ThemeScheme {
  id: string;
  name: string;
  savedAt: number;
  data: Record<string, any>;
  builtIn?: boolean;
  complete?: boolean; // 二〇三批·B8：保存时是"全字段快照"就带上——云同步剥图后 applyScheme 仍认得它是完整方案
  kind?: 'theme' | 'palette'; // 无极调色盘保存项只在十枚纯配色色板之后显示，不混进完整主题卡
  launchIdentity?: LaunchIdentity; // 正式主题卡显式声明开屏身份，不让方案继承上一套画面
  previewDay?: string;
  previewNight?: string;
  description?: string;
  paletteSeeds?: PaletteSeedSpec;
}

interface PaletteSeedSpec {
  generatorVersion: number;
  mode: 'single' | 'dual' | 'triple';
  primary: string;
  emphasis?: string;
  decoration?: string;
  glassTint?: boolean;
}

const PALETTE_SEED_HEX_RE = /#[0-9a-f]{6}\b/gi;

function normalizePaletteSeed(value: unknown): string | undefined {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value.trim())
    ? value.trim().toUpperCase()
    : undefined;
}

function paletteSeedsFromScheme(scheme: ThemeScheme): PaletteSeedSpec | null {
  if (scheme.kind !== 'palette') return null;
  const stored = scheme.paletteSeeds;
  const primary = normalizePaletteSeed(stored?.primary);
  if (primary) {
    const emphasis = normalizePaletteSeed(stored?.emphasis);
    const decoration = normalizePaletteSeed(stored?.decoration);
    const mode = decoration ? 'triple' : emphasis ? 'dual' : 'single';
    return {
      generatorVersion: Number(stored?.generatorVersion) || 0,
      mode,
      primary,
      emphasis,
      decoration,
      glassTint: stored?.glassTint === true,
    };
  }
  // 旧版把原始种子写进了说明文字，却只保存了最终色值。把这些精确种子找回来，
  // 就能在算法升级后重算，而不是让旧的“重点色淹没 UI”结果永久留在设备里。
  const matches = String(scheme.description || '').match(PALETTE_SEED_HEX_RE) || [];
  const seeds = matches.map(normalizePaletteSeed).filter((value): value is string => Boolean(value));
  if (!seeds.length) return null;
  return {
    generatorVersion: 0,
    mode: seeds[2] ? 'triple' : seeds[1] ? 'dual' : 'single',
    primary: seeds[0],
    emphasis: seeds[1],
    decoration: seeds[2],
    glassTint: false,
  };
}

function regeneratePaletteScheme(scheme: ThemeScheme): ThemeScheme {
  const seeds = paletteSeedsFromScheme(scheme);
  if (!seeds) return scheme;
  const normalized: PaletteSeedSpec = { ...seeds, generatorVersion: MATERIAL_PALETTE_GENERATOR_VERSION };
  if (scheme.paletteSeeds?.generatorVersion === MATERIAL_PALETTE_GENERATOR_VERSION) return scheme;
  return {
    ...scheme,
    savedAt: Date.now(),
    paletteSeeds: normalized,
    description: normalized.mode === 'triple'
      ? `${normalized.primary} × ${normalized.emphasis} × ${normalized.decoration} · Material HCT 角色配色${normalized.glassTint ? ' · 玻璃微染' : ''}`
      : normalized.mode === 'dual'
        ? `${normalized.primary} × ${normalized.emphasis} · Material HCT 角色配色${normalized.glassTint ? ' · 玻璃微染' : ''}`
        : `${normalized.primary} · Material HCT 角色配色${normalized.glassTint ? ' · 玻璃微染' : ''}`,
    data: generatePaletteSchemeData(normalized.primary, normalized.emphasis, normalized.decoration, { tintGlass: normalized.glassTint === true }),
  };
}

function paletteSchemeMatchesLive(scheme: ThemeScheme, live: ReturnType<typeof useAppStore.getState>): boolean {
  const data = scheme.data || {};
  const keys = ['cream', 'chat-top-bg', 'chat-bottom-bg', 'dock-bg', 'accent', 'floating-action', 'orb-ring'];
  return keys.every((key) => data.themeColors?.[key] === live.themeColors?.[key])
    && data.bubbleColors?.userBg === live.bubbleColors?.userBg
    && data.themeColorsNight?.accent === live.themeColorsNight?.accent;
}

function safeSchemeColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[0-9a-f]{3,8}$/i.test(value.trim()) ? value.trim() : fallback;
}

function schemePaletteStyle(colors: unknown, bubbles: unknown, night = false): CSSProperties {
  const c = colors && typeof colors === 'object' ? colors as Record<string, unknown> : {};
  const b = bubbles && typeof bubbles === 'object' ? bubbles as Record<string, unknown> : {};
  const page = safeSchemeColor(c.cream, night ? '#101012' : '#f5f2eb');
  const card = safeSchemeColor(c['card-bg'], night ? '#2a2a31' : '#f8f5ef');
  // This thumbnail previews surfaces, not foreground/display swatches. The old
  // version used bright night text colors and therefore made night look lighter
  // than day even though the applied page and buttons were dark.
  const playerBubble = safeSchemeColor(b.userBg, card);
  const roleBubble = safeSchemeColor(b.assistantBg, card);
  const input = safeSchemeColor(c['chat-input-bg'] ?? c['theme-tab-bg'], card);
  const dock = safeSchemeColor(c['dock-bg'] ?? c['modal-bg'], input);
  return {
    background: `linear-gradient(145deg, ${page} 0 18%, ${card} 18% 36%, ${playerBubble} 36% 54%, ${roleBubble} 54% 72%, ${input} 72% 88%, ${dock} 88% 100%)`,
  };
}

const SCHEME_FIELDS = [
  'themeSkin',
  'themeColors', 'textColors', 'bubbleColors',
  'themeColorsNight', 'textColorsNight', 'bubbleColorsNight',
  'cardBorderColorDay', 'cardBorderColorNight', 'cardBorderWidth',
  'cardOpacity', 'cardBgOpacity', 'tileOpacity', 'tileLabelOpacity', 'dockOpacity', 'bubbleAlpha', 'barAlpha', 'chatInputAlpha',
  'bubbleBlurPx', 'barBlurPx', 'chatInputBlurPx', 'tileBlurPx', 'cardBlurPx',
  'spaceCardMixPct', 'spaceCardBlurPx',
  'spaceBgBlurHomePx', 'spaceBgBlurDetailPx',
  'pageBgOpacity',
  'bubbleShadowStrength', 'cardShadowStrength',
  'watermarkDayOpacity', 'watermarkNightOpacity',
  'imageBlurDay', 'imageBlurNight',
  'chatBackground', 'pageBackgrounds', 'cardBackgrounds',
  'topBarBackground', 'bottomBarBackground', 'imagesNight',
  'chatTopBarImg', 'chatTopBarOpacity', 'chatBottomBarImg', 'chatBottomBarOpacity',
] as const;
// 二〇二批：像素皮肤已按用户要求整体下线，themeSkin 只留 'default' 一个值；
// 留在 SCHEME_FIELDS/SCHEME_DEFAULTS 里是为了让旧方案/旧导入文件里残留的 themeSkin 被"缺键写默认"洗干净。

// 体检M3·应用方案"残影"根治：SCHEME_FIELDS 每个字段的出厂默认值——逐个从 appStore.ts 初始 state 抄来，
// 两边必须保持一致（appStore 改默认值时这里同步）。用途见下面 applyScheme 的"缺键写默认"。
const SCHEME_DEFAULTS: Record<(typeof SCHEME_FIELDS)[number], any> = {
  themeSkin: 'default',
  themeColors: {}, textColors: {},
  bubbleColors: { userBg: '', userText: '', assistantBg: '', assistantText: '', userBorder: '', assistantBorder: '', actionText: '', quoteText: '' },
  themeColorsNight: {}, textColorsNight: {},
  bubbleColorsNight: { userBg: '', userText: '', assistantBg: '', assistantText: '', userBorder: '', assistantBorder: '', actionText: '', quoteText: '' },
  cardBorderColorDay: 'rgba(160, 138, 108, 0.6)', cardBorderColorNight: '', cardBorderWidth: 1.5,
  cardOpacity: 0.66, cardBgOpacity: 0.3, tileOpacity: 0.68, tileLabelOpacity: 0.96, dockOpacity: 0.66,
  bubbleAlpha: 0.54, barAlpha: 0.6, chatInputAlpha: 0.5,
  bubbleBlurPx: 13, barBlurPx: 18, chatInputBlurPx: 14, tileBlurPx: 16, cardBlurPx: 18,
  spaceCardMixPct: 0.52, spaceCardBlurPx: null,
  spaceBgBlurHomePx: 8, spaceBgBlurDetailPx: 24,
  pageBgOpacity: 1,
  bubbleShadowStrength: 1, cardShadowStrength: 1,
  watermarkDayOpacity: 0.3, watermarkNightOpacity: 0.22,
  imageBlurDay: {}, imageBlurNight: {},
  chatBackground: '', pageBackgrounds: {}, cardBackgrounds: {},
  topBarBackground: '', bottomBarBackground: '', imagesNight: {},
  chatTopBarImg: '', chatTopBarOpacity: 1, chatBottomBarImg: '', chatBottomBarOpacity: 1,
};

/** 角色级主题只读应用同一份“完整方案缺键回默认”语义，但不会改写全局设置。 */
export function materializeThemeSchemeData(sc: ThemeScheme): Record<string, any> {
  const source = regeneratePaletteScheme(sc);
  const patch: Record<string, any> = { ...(source?.data || {}) };
  const isFullScheme = sc?.complete === true || SCHEME_IMAGE_FIELDS.some((field) => field in patch);
  if (isFullScheme) {
    for (const field of SCHEME_FIELDS) {
      if (field in patch) continue;
      const value = SCHEME_DEFAULTS[field];
      patch[field] = value && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value;
    }
  }
  if (isFullScheme || 'themeSkin' in patch) {
    patch.themeSkin = patch.themeSkin === 'polar' || patch.themeSkin === 'farm' || patch.themeSkin === 'celestial' || patch.themeSkin === 'linen' || patch.themeSkin === 'starline'
      ? patch.themeSkin
      : 'default';
  } else {
    delete patch.themeSkin;
  }
  return normalizeSchemeChatSurfaces(patch);
}

function normalizeSchemeChatSurfaces(data: Record<string, any>): Record<string, any> {
  const next = { ...data };
  if (next.themeColors) next.themeColors = linkChatTopAndSafeArea(next.themeColors);
  if (next.themeColorsNight) next.themeColorsNight = linkChatTopAndSafeArea(next.themeColorsNight);
  return next;
}
// "完整方案"的判据：data 里含任何一个图类字段（保存时全字段快照的方案必带；纯配色方案一个都没有）
const SCHEME_IMAGE_FIELDS = [
  'pageBackgrounds', 'cardBackgrounds', 'imagesNight', 'chatBackground',
  'topBarBackground', 'bottomBarBackground', 'chatTopBarImg', 'chatBottomBarImg',
] as const;

// 参考图「静谧花纹」：作为内置方案常驻在“方案”里，不覆盖用户当前主题，也不替代原日/夜模式。
// 除页面大底之外，把所有 Tailwind 语义色、聊天气泡、栏位、弹窗和各级卡片一起收进来，
// 这样空间内的小功能页、游戏页和弹窗不会残留原来的暖棕色。
const BOTANICAL_QUIET_SCHEME: ThemeScheme = {
  id: 'builtin-botanical-quiet-v1',
  // 一五三批：v2 层次分明版成为主推，这套旧配色改名存档保留——用户用惯了旧版随时能一键回去。
  // 一九〇批·用户点名：方案区只留这一套内置，去掉"旧版存档"尾巴，就叫「静谧花纹」。
  name: '月白银青',
  savedAt: Date.UTC(2026, 6, 11),
  builtIn: true,
  // 这是无图的完整方案：明确落空图字段，切出带壁纸主题时不留下上一套的底图。
  complete: true,
  launchIdentity: 'botanical',
  data: {
    themeSkin: 'default',
    themeColors: {
      // 参考图白天：65% 米白 + 20% 花纹灰 + 10% 前景灰 + 5% 茶金。
      // 金色只留星芒/细圈等微小装饰；交互主色也用灰，避免整页“金灿灿”。
      cream: '#F5F2EB', 'cream-dark': '#ECE9E2', 'subpage-bg': '#F5F2EB', 'tavern-bg': '#F5F2EB',
      'card-bg': '#F8F5EF', 'tile-bg': '#F8F5EF', 'tile-border': '#C9C5BB', 'tile-label': '#7A766E',
      'dock-bg': '#F5F2EB', 'dock-border': '#D7D3CB', 'modal-bg': '#F5F2EB', 'modal-border': '#C9C5BB',
      'chat-page-bg': '#F5F2EB', 'chat-top-bg': '#ECE9E2', 'chat-bottom-bg': '#F8F5EF',
      'chat-drawer-bg': '#F5F2EB', 'chat-input-bg': '#F8F5EF', 'status-bar-bg': '#C9C5BB',
      'bar-top-bg': '#ECE9E2', 'theme-tab-bg': '#E8E4DD', 'floating-action': '#7A766E',
      // 白天聊天钮=暖瓷米白内芯+灰外圈+灰内圈+金星芒（v23 修：原深灰内芯像一坨墨，用户点名难看）；
      // 漫游大按钮 roam-cta 单独给茶金——它是漫游页唯一的金焦点，不再和灰强调色混出脏渐变。
      'roam-main': '#7A766E', 'settings-main': '#7A766E', 'send-btn': '#7A766E', 'nav-orb': '#EBE6DB',
      'orb-ring': '#C9C5BB', 'orb-inner-ring': '#C9C5BB', 'roam-cta': '#C8AA6A',
      'star-decor': '#C8AA6A', brown: '#57534E', 'brown-light': '#7A766E',
      accent: '#7A766E', 'accent-dim': '#5F5B55',
      // 图表/功能标签仍需互相可辨，但全部压到低饱和灰阶，不抢主题主体。
      'rose-warm': '#918783', 'rose-deep': '#746B67', lavender: '#96929A', 'lavender-light': '#DDD9D4',
      mint: '#8F9891', peach: '#A0958B', sky: '#8C9699', gold: '#C8AA6A', 'gold-light': '#E5DCC8',
      amber: '#A69675', maple: '#92837D', sage: '#90988C', rust: '#876F67', autumn: '#958077', 'warm-gray': '#9C9892',
    },
    textColors: { 'page-title': '#57534E' },
    bubbleColors: { userBg: '#E7E3DB', userText: '#57534E', assistantBg: '#F8F5EF', assistantText: '#57534E' },
    // 夜间 v3（用户纹身参考图）：纯黑主体+银灰+一条亮青细线；调色板与 v22 迁移共用 appStore.QUIET_NIGHT_V3。
    themeColorsNight: { ...QUIET_NIGHT_V3 },
    textColorsNight: { 'page-title': '#DEDEE1' },
    bubbleColorsNight: { ...QUIET_NIGHT_V3_BUBBLES },
    cardBorderColorDay: 'rgba(122, 118, 110, 0.24)', cardBorderColorNight: QUIET_NIGHT_V3_CARD_BORDER, cardBorderWidth: 1,
    cardOpacity: 0.66, cardBgOpacity: 0.3, tileOpacity: 0.68, tileLabelOpacity: 0.96, dockOpacity: 0.66,
    bubbleAlpha: 0.54, barAlpha: 0.6, chatInputAlpha: 0.5,
    bubbleBlurPx: 13, barBlurPx: 18, chatInputBlurPx: 14, tileBlurPx: 16, cardBlurPx: 18,
    spaceCardMixPct: 0.52, spaceCardBlurPx: null,
    spaceBgBlurHomePx: 8, spaceBgBlurDetailPx: 24,
    bubbleShadowStrength: 1, cardShadowStrength: 1,
    watermarkDayOpacity: 0.3, watermarkNightOpacity: 0.22,
    imageBlurDay: {}, imageBlurNight: {},
    chatBackground: '', pageBackgrounds: {}, cardBackgrounds: {},
    topBarBackground: '', bottomBarBackground: '', imagesNight: {},
    chatTopBarImg: '', chatBottomBarImg: '',
  },
};

// 八二五定稿：背景承担清透昼夜水纹，界面本体继续使用中性灰白玻璃；
// 保留既有完整方案 ID，确保老设备无损迁移到新名称与新壁纸。
const MINT_FROST_SCHEME: ThemeScheme = {
  id: 'builtin-mint-frost-v1',
  name: '澄澜水镜',
  savedAt: Date.UTC(2026, 6, 30),
  builtIn: true,
  complete: true,
  launchIdentity: 'mint',
  previewDay: MINT_FROST_DAY_WALLPAPER,
  previewNight: MINT_FROST_NIGHT_WALLPAPER,
  description: '晴昼浅澜 × 深蓝夜潮 · 清透水镜 · 出厂默认',
  // 五八八批：数据正本挪到 utils/mintFrostDefaults.ts（appStore 出厂默认/恢复默认/migrate v47 共用），只此一处。
  data: MINT_FROST_SCHEME_DATA,
};

export const LINEN_NOTES_SCHEME: ThemeScheme = {
  id: 'builtin-linen-notes-v1', name: '织光手记', savedAt: Date.UTC(2026, 8, 10),
  builtIn: true, complete: true, launchIdentity: 'linen',
  previewDay: LINEN_NOTES_DAY_WALLPAPER, previewNight: LINEN_NOTES_NIGHT_WALLPAPER,
  description: '柔白织纹 × 双孔纽扣 · 暖灰夜色', data: LINEN_NOTES_SCHEME_DATA,
};

const KOREAN_DOT_SCHEME: ThemeScheme = {
  id: 'builtin-korean-dot-v1',
  name: '月白波点',
  savedAt: Date.UTC(2026, 8, 23),
  builtIn: true,
  complete: true,
  launchIdentity: 'korean-dot',
  previewDay: KOREAN_DOT_DAY_WALLPAPER,
  previewNight: KOREAN_DOT_NIGHT_WALLPAPER,
  description: '冷白留白 × 规则圆点 · 炭灰夜色 · 默认主题',
  data: KOREAN_DOT_SCHEME_DATA,
};

const STARLINE_SCHEME: ThemeScheme = {
  id: 'builtin-starline-v1',
  name: '星线',
  savedAt: Date.UTC(2026, 10, 10),
  builtIn: true,
  complete: true,
  launchIdentity: 'paper',
  description: '暖米白昼 × 深黑夜色 · 细线与微星',
  data: STARLINE_SCHEME_DATA,
};

const CELESTIAL_GARDEN_SCHEME: ThemeScheme = {
  id: 'builtin-celestial-garden-v1',
  name: '月相花庭',
  savedAt: Date.UTC(2026, 7, 20),
  builtIn: true,
  complete: true,
  launchIdentity: 'celestial',
  previewDay: CELESTIAL_GARDEN_DAY_WALLPAPER,
  previewNight: CELESTIAL_GARDEN_NIGHT_WALLPAPER,
  description: '月白花枝 × 旧金星轨 · 石墨蓝月夜',
  data: CELESTIAL_GARDEN_SCHEME_DATA,
};

// 「静谧花纹 · 日夜」(builtin-botanical-quiet-v2) 已删（一六七批·用户0715点名）——
// 只删内置方案入口；已应用过它的用户颜色是拷贝进自己主题的，不受影响，旧版存档仍在。

// 「暖米黄纸」：一五三批把默认日/夜配色拉开层次之前的暖米黄观感。
// 颜色回到0714存档，但材质参数统一使用四二〇批指定的新默认基线。
// 作为无图完整方案，底图字段显式为空，切换时清空上一套留下的壁纸。
// 一九〇批曾把它移出方案列表（当时"恢复默认"按钮=这套观感，列表里留着重复）；
// 五九〇批把"恢复默认"改成澄澜水镜后再回列——不回列的话老暖棕观感就没有入口了，违反"不删旧设计"。
const CLASSIC_DEFAULT_SCHEME: ThemeScheme = {
  id: 'builtin-classic-2026-0714',
  name: '暖杏奶茶',
  savedAt: Date.UTC(2026, 6, 14),
  builtIn: true,
  complete: true,
  launchIdentity: 'paper',
  description: '暖米黄纸 × 经典暖棕 · 纯配色不带底图',
  data: {
    themeSkin: 'default',
    themeColors: {
      cream: '#f4efe8', 'cream-dark': '#efe8dc', 'subpage-bg': '#f4efe8', 'tavern-bg': '#f4efe8',
      'card-bg': '#ffffff', 'tile-bg': '#ffffff', 'tile-border': '#ffffff', 'tile-label': '#7a6a5c',
      'dock-bg': '#ffffff', 'dock-border': '#ffffff', 'modal-bg': '#f4efe8', 'modal-border': '#c8a470',
      'chat-page-bg': '#f4efe8', 'chat-top-bg': '#efe8dc', 'chat-bottom-bg': '#ffffff',
      'chat-drawer-bg': '#f4efe8', 'chat-input-bg': '#faf7f4', 'status-bar-bg': '#c8a470',
      'bar-top-bg': '#ebe4da', 'theme-tab-bg': '#efe8dc', 'floating-action': '#c8a470',
      'roam-main': '#d67c43', 'settings-main': '#c8a470', 'send-btn': '#bf8568', 'nav-orb': '#bb8f56',
      'orb-ring': '#c8a470', 'orb-inner-ring': '#b28c50', 'roam-cta': '#c9a86b',
      // 一九〇批·用户点名：白天聊天钮四芒星=米白（旧茶金在漆面内芯上看着像"被蒙版罩住的黄"）
      'star-decor': '#f4eede', brown: '#3a2e26', 'brown-light': '#7a6a5c',
      accent: '#c8a470', 'accent-dim': '#7a6545',
    },
    textColors: { 'page-title': '' },
    bubbleColors: { userBg: '#f2e4b0', userText: '#3a2e26', assistantBg: '#ffffff', assistantText: '#3a2e26' },
    // 夜间只存旧默认真正定过的那几个键，其余键留空=走 CSS 默认
    themeColorsNight: {
      cream: '#141210', 'cream-dark': '#1a1816', 'card-bg': '#1e1c18',
      brown: '#e4ddd4', 'brown-light': '#a09888',
      'modal-bg': '#15120f', 'chat-input-bg': '#1c1a17', 'theme-tab-bg': '#252220',
    },
    textColorsNight: { 'page-title': '' },
    bubbleColorsNight: {},
    // 🟢体检补漏：0714 存档漏了边框宽度——不带这键的话，应用后残留上一套的粗边框
    cardBorderColorDay: 'rgba(160, 138, 108, 0.6)', cardBorderColorNight: '', cardBorderWidth: 1.5,
    cardOpacity: 0.66, cardBgOpacity: 0.3, tileOpacity: 0.68, tileLabelOpacity: 0.96, dockOpacity: 0.66,
    bubbleAlpha: 0.54, barAlpha: 0.6, chatInputAlpha: 0.5,
    bubbleBlurPx: 13, barBlurPx: 18, chatInputBlurPx: 14, tileBlurPx: 16, cardBlurPx: 18,
    // 三七八〇批：空间磨砂两键补进材质基线（二五〇〇批新增键，此方案写在其之前）——
    // 纯配色方案走"只写自带键"，不带的话切过来空间卡不回出厂磨砂（体检M3残影口径）。
    spaceCardMixPct: 0.52, spaceCardBlurPx: null,
    spaceBgBlurHomePx: 8, spaceBgBlurDetailPx: 24,
    bubbleShadowStrength: 1, cardShadowStrength: 1,
    watermarkDayOpacity: 0.3, watermarkNightOpacity: 0.22,
    imageBlurDay: {}, imageBlurNight: {},
    chatBackground: '', pageBackgrounds: {}, cardBackgrounds: {},
    topBarBackground: '', bottomBarBackground: '', imagesNight: {},
    chatTopBarImg: '', chatBottomBarImg: '',
  },
};

// 一二二〇批：内置主题「极地记录」——第三套完整方案（数据正本 utils/polarRecordTheme.ts）。
// 带昼夜SVG壁纸与 themeSkin:'polar'（底栏极地图标+落雪/极光氛围层吃这个开关）；complete:true=
// 应用走"缺键写默认"完整方案语义（换上它=整套换装，和澄澜水镜同规矩）。
const POLAR_RECORD_SCHEME: ThemeScheme = {
  id: 'builtin-polar-record-v1',
  name: '极地记录',
  savedAt: Date.UTC(2026, 7, 12),
  builtIn: true,
  complete: true,
  launchIdentity: 'polar',
  previewDay: POLAR_RECORD_DAY_WALLPAPER,
  previewNight: POLAR_RECORD_NIGHT_WALLPAPER,
  description: '雪原考察日 × 探险橙 · 极光极夜',
  data: POLAR_RECORD_SCHEME_DATA,
};

// 五〇三〇批：内置主题「像素农场」——第四套完整方案（任务板N15，数据正本 utils/farmPixelTheme.ts）。
// 星露谷风格像素田园致敬（原创绘制）：昼夜成对像素壁纸+themeSkin:'farm'（底栏农具图标+
// 飘絮/萤火氛围层吃这个开关）；complete:true=整套换装同规矩。
// ⚠️名字/id 刻意避开二〇二批墓碑正则 /pixel-life|像素日常/（sanitizeOwnSchemes 只扫用户方案，
// 但名字撞上墓碑词照样会被云同步清洗误伤——契约随批自证不命中）。
const FARM_PIXEL_SCHEME: ThemeScheme = {
  id: 'builtin-farm-pixel-v1',
  name: '像素农场',
  savedAt: Date.UTC(2026, 7, 13),
  builtIn: true,
  complete: true,
  launchIdentity: 'farm',
  previewDay: FARM_PIXEL_DAY_WALLPAPER,
  previewNight: FARM_PIXEL_NIGHT_WALLPAPER,
  description: '春日垄亩 × 番茄红 · 萤火夏夜',
  data: FARM_PIXEL_SCHEME_DATA,
};

// 内置方案排位：出厂默认「澄澜水镜」打头，「暖米黄纸」殿后（五九〇批回列，见其定义处注释）。
// 二五七〇批·用户直令：一一二二批十套纯配色（青瓷雨窗→柠檬苏打）不再算「主题方案」——
// 方案卡列表只留完整方案（带壁纸/图标换装的整套换装，如极地记录；经典默认是找回老观感的
// 入口，保留）。十套改挂下方「纯配色」色板一键换色：数据正本 utils/builtinSchemesExtra.ts
// 未动，应用仍走 applyScheme 同一管线（无图字段+无 complete=「只写自带键」，用户壁纸底图纹丝不动）。
// Keep every complete built-in theme available. Pure palettes remain in their
// dedicated strip below, while these schemes retain their wallpapers and identity.
const BUILT_IN_THEME_SCHEMES: ThemeScheme[] = [
  MINT_FROST_SCHEME,
  BOTANICAL_QUIET_SCHEME,
  CELESTIAL_GARDEN_SCHEME,
  POLAR_RECORD_SCHEME,
  FARM_PIXEL_SCHEME,
  LINEN_NOTES_SCHEME,
  KOREAN_DOT_SCHEME,
  STARLINE_SCHEME,
  CLASSIC_DEFAULT_SCHEME,
];

// 方案存 IndexedDB（2026-07-11 从 localStorage 搬家）：localStorage 全站才 ~5MB 还和聊天设置共用，
// 一套方案带几张底图就"存不下"；IndexedDB 配额 GB 级，随便存。老用户第一次读时自动把旧数据搬过去。
export async function loadSchemesAsync(): Promise<ThemeScheme[]> {
  let own: ThemeScheme[] = [];
  try {
    const v = await idbGet<ThemeScheme[]>(SCHEMES_KEY);
    if (Array.isArray(v)) own = v;
    else {
      const old = JSON.parse(localStorage.getItem(SCHEMES_KEY) || '[]');
      if (Array.isArray(old) && old.length) {
        own = old;
        await idbSet(SCHEMES_KEY, old);
        localStorage.removeItem(SCHEMES_KEY); // 搬成功才删，顺手腾出 localStorage 配额
      }
    }
  } catch { /* 读不了就只剩内置方案，不崩 */ }
  // 内置方案不落 IndexedDB、也不上云（一九〇批立的规矩不变）；
  // 五九〇批起「经典默认·0714存档」重新在列——"恢复默认"按钮已改为澄澜水镜，老观感靠这条入口找回。
  const builtIns = BUILT_IN_THEME_SCHEMES;
  // 一九一批：own 先过清道夫——洗掉云同步灌回来的已退休内置(幽灵方案)，洗完顺手落盘让它们永久消失
  const cleaned = sanitizeOwnSchemes(own);
  if (cleaned.length !== own.length) void idbSet(SCHEMES_KEY, cleaned).catch(() => {});
  return applySchemeMeta([...builtIns, ...cleaned]);
}
async function persistSchemes(list: ThemeScheme[]): Promise<boolean> {
  try { await idbSet(SCHEMES_KEY, list.filter((s) => !s.builtIn)); return true; } catch { return false; }
}
// 方案元信息（一六八批·改名+长按排序）：名字覆盖表+顺序表存 localStorage（几十字节）。
// 内置方案不进 IndexedDB，靠这份覆盖表一样能改名/排序；自定义方案改名直接写方案本体，这里只兜内置。
const SCHEME_META_KEY = 'theme-scheme-meta';
function loadSchemeMeta(): { names: Record<string, string>; order: string[] } {
  try {
    const m = JSON.parse(localStorage.getItem(SCHEME_META_KEY) || '{}');
    const names = m?.names && typeof m.names === 'object' ? { ...m.names } : {};
    // 只迁移历史内置名；用户自己另起的名字不碰。这样手机上曾缓存的“默认方案/静谧花纹”
    // 不会继续盖过这次定下的颜色名。
    const migrations: Record<string, { old: string[]; next: string }> = {
      'builtin-botanical-quiet-v1': { old: ['静谧花纹'], next: '月白银青' },
      'builtin-classic-2026-0714': { old: ['默认', '默认方案', '暖米黄纸', '经典默认·0714存档'], next: '暖杏奶茶' },
    };
    let changed = false;
    for (const [id, migration] of Object.entries(migrations)) {
      if (migration.old.includes(names[id])) { names[id] = migration.next; changed = true; }
    }
    const meta = { names, order: Array.isArray(m?.order) ? m.order : [] };
    if (changed) localStorage.setItem(SCHEME_META_KEY, JSON.stringify(meta));
    return meta;
  } catch { return { names: {}, order: [] }; }
}
function saveSchemeMeta(meta: { names: Record<string, string>; order: string[] }): void {
  try { localStorage.setItem(SCHEME_META_KEY, JSON.stringify(meta)); } catch { /* 存不了下次再排 */ }
}
function applySchemeMeta(list: ThemeScheme[]): ThemeScheme[] {
  const meta = loadSchemeMeta();
  const named = list.map((s) => (meta.names[s.id] ? { ...s, name: meta.names[s.id] } : s));
  if (!meta.order.length) return named;
  const idx = new Map(meta.order.map((id, i) => [id, i] as const));
  // 不在顺序表里的（比如新存的）排在最后，保持彼此原有先后
  return [...named].sort((a, b) => (idx.get(a.id) ?? 1e9) - (idx.get(b.id) ?? 1e9));
}

// 方案云副本（2026-07-10 队列④·换设备/清缓存不再丢方案）：localStorage 仍是主，服务器 app-kv 留副本。
// 密钥与查岗/备份共用（localStorage 键名统一从 PeekSettings.KEY_LS 拿）；没填密钥=静默跳过，功能与以前完全一致。
function peekKeyQ(): string { const k = (localStorage.getItem(KEY_LS) || '').trim(); return k ? `key=${encodeURIComponent(k)}` : ''; }
// 一九一批·幽灵方案清道夫：老版 syncSchemesUp 把**整份列表连内置方案一起**传上云，pullSchemesDown 又把
// 已退休的内置(经典默认/静谧日夜)按"本地没有的id"拉回来——带着 builtIn 标记落进 IndexedDB，界面上
// 删不掉也没覆盖按钮(用户0717实锤"手机上还是好几套")。从此：内置一律不上云、云端/本地拉到的一律洗掉。
function sanitizeOwnSchemes(list: ThemeScheme[]): ThemeScheme[] {
  // 二〇二批：像素日常整体下线——本地/云端存过的像素方案(带像素结构皮肤、或名字/id还叫像素日常的)
  // 一并洗掉，云同步不再还魂；用户自己存的普通方案即使数据里残留 themeSkin='default' 也不受影响。
  return (list || []).filter((s) => s && s.id && !s.builtIn && !/^builtin-/.test(String(s.id))
    && (s.data as any)?.themeSkin !== 'pixel-life'
    && !/pixel-life|像素日常/.test(`${s.id} ${s.name || ''}`));
}
// 体检M4·方案云同步改"墓碑+瘦身"：
// ①删除记墓碑（IndexedDB 'starlight-scheme-tombstones'）——以前"本地删了→云端还有→同步又推回来"，
//   跨设备永远删不干净（用户0717"手机上还是好几套"同构）；
// ②上云剥掉全部图类字段（base64底图动辄MB级，弱网整包必失败且静默）——云端只存配色/透明度骨架+墓碑，
//   本地 IndexedDB 仍是带图完整版，合并时本地图字段永远保留（云端没图）。
const SCHEME_TOMBSTONES_KEY = 'starlight-scheme-tombstones';
interface SchemeTombstone { id: string; deletedAt: number }
async function loadTombstones(): Promise<SchemeTombstone[]> {
  try { const v = await idbGet<SchemeTombstone[]>(SCHEME_TOMBSTONES_KEY); return Array.isArray(v) ? v : []; } catch { return []; }
}
// 剥掉方案 data 里的全部图类字段（上云瘦身用；本地完整版不动）
function stripSchemeImages(s: ThemeScheme): ThemeScheme {
  const data: Record<string, any> = {};
  for (const [k, v] of Object.entries(s.data || {})) {
    if ((SCHEME_IMAGE_FIELDS as readonly string[]).includes(k)) continue;
    data[k] = v;
  }
  return { ...s, data };
}
function syncSchemesUp(list: ThemeScheme[], onNote?: (msg: string) => void): void {
  const q = peekKeyQ(); if (!q) return;
  void (async () => {
    const tombstones = await loadTombstones();
    const value = { v: 2, schemes: sanitizeOwnSchemes(list).map(stripSchemeImages), tombstones };
    const body = JSON.stringify({ k: 'theme-schemes', value });
    // 保险丝：剥图后正常远小于此；万一仍超 900KB 就跳过这次上云（云端保持上一版），给一句人话提示
    if (body.length > 900 * 1024) { onNote?.('方案云备份这次没传：数据太大（剥掉底图后仍超900KB，很罕见）。本地保存不受影响。'); return; }
    await fetch(`/api/app-kv?${q}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).catch(() => {});
  })();
}
async function pullSchemesDown(): Promise<{ schemes: ThemeScheme[]; tombstones: SchemeTombstone[] } | null> {
  const q = peekKeyQ(); if (!q) return null;
  try {
    const d = await (await fetch(`/api/app-kv?${q}&k=theme-schemes`, { signal: AbortSignal.timeout(12000) })).json();
    const v = d?.value;
    // 兼容老格式：v1 时代云端存的是整包方案数组（可能带图）
    if (Array.isArray(v)) return { schemes: v, tombstones: [] };
    if (v && typeof v === 'object' && Array.isArray(v.schemes)) {
      return { schemes: v.schemes, tombstones: Array.isArray(v.tombstones) ? v.tombstones : [] };
    }
    return null;
  } catch { return null; }
}

type ThemeTab = 'backgrounds' | 'opacity' | 'schemes' | 'others';



function UnifiedThemeEditor() {
  const avatarSize = useAppStore((s) => s.avatarSize);
  const setAvatarSize = useAppStore((s) => s.setAvatarSize);
  const chatFontSize = useAppStore((s) => s.chatFontSize);
  const setChatFontSize = useAppStore((s) => s.setChatFontSize);
  const globalFontSize = useAppStore((s) => s.globalFontSize);
  const setGlobalFontSize = useAppStore((s) => s.setGlobalFontSize);
  const watermarkDayOpacity = useAppStore((s) => s.watermarkDayOpacity);
  const setWatermarkDayOpacity = useAppStore((s) => s.setWatermarkDayOpacity);
  const watermarkNightOpacity = useAppStore((s) => s.watermarkNightOpacity);
  const setWatermarkNightOpacity = useAppStore((s) => s.setWatermarkNightOpacity);
  const themeColors = useAppStore((s) => s.themeColors);
  const setThemeColor = useAppStore((s) => s.setThemeColor);
  const textColors = useAppStore((s) => s.textColors);
  const setTextColor = useAppStore((s) => s.setTextColor);
  const bubbleColors = useAppStore((s) => s.bubbleColors);
  const setBubbleColor = useAppStore((s) => s.setBubbleColor);
  const cardBorderColorDay = useAppStore((s) => s.cardBorderColorDay);
  const cardBorderColorNight = useAppStore((s) => s.cardBorderColorNight);
  const setCardBorderColorDay = useAppStore((s) => s.setCardBorderColorDay);
  const setCardBorderColorNight = useAppStore((s) => s.setCardBorderColorNight);
  const cardBorderWidth = useAppStore((s) => s.cardBorderWidth);
  const setCardBorderWidth = useAppStore((s) => s.setCardBorderWidth);
  const topBarBackground = useAppStore((s) => s.topBarBackground);
  const bottomBarBackground = useAppStore((s) => s.bottomBarBackground);
  const dockOpacity = useAppStore((s) => s.dockOpacity);
  const setDockOpacity = useAppStore((s) => s.setDockOpacity);
  const chatTopBarImg = useAppStore((s) => s.chatTopBarImg);
  const chatTopBarOpacity = useAppStore((s) => s.chatTopBarOpacity);
  const chatBottomBarImg = useAppStore((s) => s.chatBottomBarImg);
  const chatBottomBarOpacity = useAppStore((s) => s.chatBottomBarOpacity);
  const setChatBarImg = useAppStore((s) => s.setChatBarImg);
  const setChatBarOpacity = useAppStore((s) => s.setChatBarOpacity);
  const pageBackgrounds = useAppStore((s) => s.pageBackgrounds);
  const setBarBackground = useAppStore((s) => s.setBarBackground);
  const setPageBackground = useAppStore((s) => s.setPageBackground);
  const clearPageBackground = useAppStore((s) => s.clearPageBackground);
  const chatBackground = useAppStore((s) => s.chatBackground);
  const setChatBackground = useAppStore((s) => s.setChatBackground);
  const resetThemeToDefaults = useAppStore((s) => s.resetThemeToDefaults);
  const fontScale = useAppStore((s) => s.fontScale);
  const setFontScale = useAppStore((s) => s.setFontScale);
  const cardOpacity = useAppStore((s) => s.cardOpacity);
  const bubbleAlpha = useAppStore((s) => s.bubbleAlpha ?? 0.54);
  const setBubbleAlpha = useAppStore((s) => s.setBubbleAlpha);
  const barAlpha = useAppStore((s) => s.barAlpha ?? null);
  const setBarAlpha = useAppStore((s) => s.setBarAlpha);
  const chatInputAlpha = useAppStore((s) => s.chatInputAlpha ?? 0.5);
  const setChatInputAlpha = useAppStore((s) => s.setChatInputAlpha);
  const setCardOpacity = useAppStore((s) => s.setCardOpacity);
  const cardBgOpacity = useAppStore((s) => s.cardBgOpacity);
  const setCardBgOpacity = useAppStore((s) => s.setCardBgOpacity);
  const tileOpacity = useAppStore((s) => s.tileOpacity);
  const setTileOpacity = useAppStore((s) => s.setTileOpacity);
  const tileLabelOpacity = useAppStore((s) => s.tileLabelOpacity);
  const setTileLabelOpacity = useAppStore((s) => s.setTileLabelOpacity);
  const bubbleBlurPx = useAppStore((s) => s.bubbleBlurPx ?? null);
  const barBlurPx = useAppStore((s) => s.barBlurPx ?? null);
  const chatInputBlurPx = useAppStore((s) => s.chatInputBlurPx);
  const tileBlurPx = useAppStore((s) => s.tileBlurPx ?? null);
  const cardBlurPx = useAppStore((s) => s.cardBlurPx ?? null);
  const setBlurPx = useAppStore((s) => s.setBlurPx);
  const spaceCardMixPct = useAppStore((s) => s.spaceCardMixPct ?? 0.52);
  const spaceCardBlurPx = useAppStore((s) => s.spaceCardBlurPx ?? null);
  const setSpaceCardFrost = useAppStore((s) => s.setSpaceCardFrost);
  const spaceBgBlurHomePx = useAppStore((s) => s.spaceBgBlurHomePx ?? 8);
  const spaceBgBlurDetailPx = useAppStore((s) => s.spaceBgBlurDetailPx ?? 24);
  const setSpaceBgFloor = useAppStore((s) => s.setSpaceBgFloor);
  const bubbleShadowStrength = useAppStore((s) => s.bubbleShadowStrength ?? 1);
  const cardShadowStrength = useAppStore((s) => s.cardShadowStrength ?? 1);
  const setShadowStrength = useAppStore((s) => s.setShadowStrength);
  const imageBlurDay = useAppStore((s) => s.imageBlurDay || {});
  const imageBlurNight = useAppStore((s) => s.imageBlurNight || {});
  const setImageBlur = useAppStore((s) => s.setImageBlur);
  const pageBgOpacity = useAppStore((s) => s.pageBgOpacity ?? 1);
  const setPageBgOpacity = useAppStore((s) => s.setPageBgOpacity);
  // 二一四批·模糊度拉杆（0718用户："放在每部分对应的下面"，不单独成组）：跟在各自透明度拉杆正下方。
  // 「自动」=模糊随透明度变淡的旧公式；拉动=固定模糊px；0=只透明不模糊。
  const blurRow = (k: 'bubble' | 'bar' | 'input' | 'tile' | 'card', v: number | null) => (
    <div className="flex items-center gap-2 mt-1">
      <span className="text-[9px] text-brown-light/35 w-12">↳ 模糊度</span>
      <input type="range" min="0" max="30" value={v ?? 12} onChange={(e) => setBlurPx(k, parseInt(e.target.value))} className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/20 dark:bg-[#1f1c19] accent-accent" />
      <span className="w-12 text-right text-[10px] text-brown-light/70 font-mono">{v == null ? '自动' : `${v}px`}</span>
      {v != null && (
        <button onClick={() => setBlurPx(k, null)} className="text-[9px] px-1.5 py-0.5 rounded-md text-brown-light/50 border border-cream-dark/30 dark:border-accent/15 hover:text-accent hover:border-accent/40 active:scale-95 transition-all shrink-0" title="回到「模糊跟着透明度走」的自动模式">自动</button>
      )}
    </div>
  );
  const opacitySection = (title: string, hint: string, children: ReactNode) => (
    <section className="border-t border-cream-dark/14 pt-3 first:border-t-0 first:pt-0 dark:border-accent/10">
      <div className="mb-2 flex items-baseline gap-2">
        <h3 className="text-[12px] font-semibold text-accent-dim dark:text-accent">{title}</h3>
        <span className="min-w-0 text-[8.5px] leading-snug text-brown-light/38 dark:text-[#c8d2db]/42">{hint}</span>
      </div>
      <div className="space-y-1.5">{children}</div>
    </section>
  );
  const pwaName = useAppStore((s) => s.pwaName);
  const setPwaName = useAppStore((s) => s.setPwaName);
  const pwaIcon = useAppStore((s) => s.pwaIcon);
  const setPwaIcon = useAppStore((s) => s.setPwaIcon);
  const minimalChatMode = useAppStore((s) => s.minimalChatMode);
  const setMinimalChatMode = useAppStore((s) => s.setMinimalChatMode);
  const compactBottomNav = useAppStore((s) => s.compactBottomNav);
  const setCompactBottomNav = useAppStore((s) => s.setCompactBottomNav);

  // 夜晚独立配色（三套 night 值；某项空=夜间走 CSS 默认）
  const themeColorsNight = useAppStore((s) => s.themeColorsNight);
  const setThemeColorNight = useAppStore((s) => s.setThemeColorNight);
  const textColorsNight = useAppStore((s) => s.textColorsNight);
  const setTextColorNight = useAppStore((s) => s.setTextColorNight);
  const bubbleColorsNight = useAppStore((s) => s.bubbleColorsNight);
  const activePaletteSeeds = useAppStore((s) => s.activePaletteSeeds);
  const setBubbleColorNight = useAppStore((s) => s.setBubbleColorNight);
  const darkModeNow = useAppStore((s) => s.darkMode);

  const pwaFlash = useSaveFlash();
  const schemeFlash = useSaveFlash();
  const [expanded, setExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<ThemeTab>('backgrounds');
  // 配色编辑模式：白天/夜晚各存各的。打开时跟随当前显示模式，可随时切换查看/编辑另一套。
  const [colorMode] = useState<'day' | 'night'>(darkModeNow === 'dark' ? 'night' : 'day'); // 只剩边框选色在用(配色页签已删)
  const [pickerTarget, setPickerTarget] = useState<{ type: string; key: string; mode: 'day' | 'night' } | null>(null);
  const [resetConfirm, setResetConfirm] = useState(false);
  const fileRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const pwaIconRef = useRef<HTMLInputElement>(null);
  // 自定义方案（IndexedDB 异步加载，先显示内置方案占位）
  const [schemes, setSchemes] = useState<ThemeScheme[]>([...BUILT_IN_THEME_SCHEMES]);
  const themeSchemes = useMemo(() => schemes.filter((scheme) => scheme.kind !== 'palette'), [schemes]);
  const savedPalettes = useMemo(() => schemes.filter((scheme) => scheme.kind === 'palette'), [schemes]);
  const initialPalettePrimary = normalizePaletteSeed(activePaletteSeeds?.primary) || '#6F7998';
  const initialPaletteSecondary = normalizePaletteSeed(activePaletteSeeds?.emphasis) || '#B69A68';
  const initialPaletteDecoration = normalizePaletteSeed(activePaletteSeeds?.decoration) || '#B86F87';
  const initialPaletteMode = initialPaletteDecoration !== '#B86F87' || activePaletteSeeds?.mode === 'triple'
    ? 'triple'
    : initialPaletteSecondary !== '#B69A68' || activePaletteSeeds?.mode === 'dual'
      ? 'dual'
      : 'single';
  const [paletteMode, setPaletteMode] = useState<'single' | 'dual' | 'triple'>(initialPaletteMode);
  const [palettePrimary, setPalettePrimary] = useState(initialPalettePrimary);
  const [paletteSecondary, setPaletteSecondary] = useState(initialPaletteSecondary);
  const [paletteDecoration, setPaletteDecoration] = useState(initialPaletteDecoration);
  const [paletteGlassTint, setPaletteGlassTint] = useState(activePaletteSeeds?.glassTint === true);
  const paletteSuggestedName = useMemo(
    () => suggestPaletteName(
      palettePrimary,
      paletteMode !== 'single' ? paletteSecondary : undefined,
      paletteMode === 'triple' ? paletteDecoration : undefined,
    ),
    [paletteDecoration, paletteMode, palettePrimary, paletteSecondary],
  );
  const [paletteName, setPaletteName] = useState(() => suggestPaletteName('#6F7998'));
  const [paletteNameDirty, setPaletteNameDirty] = useState(false);
  const generatedPaletteData = useMemo(
    () => generatePaletteSchemeData(
      palettePrimary,
      paletteMode !== 'single' ? paletteSecondary : undefined,
      paletteMode === 'triple' ? paletteDecoration : undefined,
      { tintGlass: paletteGlassTint },
    ),
    [paletteDecoration, paletteGlassTint, paletteMode, palettePrimary, paletteSecondary],
  );
  useEffect(() => {
    if (!paletteNameDirty) setPaletteName(paletteSuggestedName);
  }, [paletteNameDirty, paletteSuggestedName]);
  // 设置页曾每次挂载都把三个色球重置成演示色；保存方案虽然保留了原始种子，
  // 重新打开或点击已存色板时却看不到自己选的颜色。现在活动色板和已存色板
  // 都按原始种子回填编辑器，绝不拿 HCT 派生后的界面角色色冒充用户选色。
  useEffect(() => {
    const primary = normalizePaletteSeed(activePaletteSeeds?.primary);
    if (!primary) return;
    const emphasis = normalizePaletteSeed(activePaletteSeeds?.emphasis);
    const decoration = normalizePaletteSeed(activePaletteSeeds?.decoration);
    setPaletteMode(decoration ? 'triple' : emphasis ? 'dual' : 'single');
    setPalettePrimary(primary);
    if (emphasis) setPaletteSecondary(emphasis);
    if (decoration) setPaletteDecoration(decoration);
    setPaletteGlassTint(activePaletteSeeds?.glassTint === true);
    setPaletteNameDirty(false);
  }, [activePaletteSeeds]);
  useEffect(() => {
    if (!activePaletteSeeds || activePaletteSeeds.generatorVersion === MATERIAL_PALETTE_GENERATOR_VERSION) return;
    const nextSeeds = { ...activePaletteSeeds, generatorVersion: MATERIAL_PALETTE_GENERATOR_VERSION };
    const next = generatePaletteSchemeData(nextSeeds.primary, nextSeeds.emphasis, nextSeeds.decoration, { tintGlass: nextSeeds.glassTint === true });
    useAppStore.setState({ ...normalizeSchemeChatSurfaces(next), activePaletteSeeds: nextSeeds });
  }, [activePaletteSeeds]);
  // 本地加载 + 云副本合并（体检M4改造）：先从 IndexedDB 载入，再拉云端按墓碑/savedAt 三向合并——
  // 换设备/清缓存后的自愈照旧，但被删的方案不再借云副本还魂。没填密钥=静默跳过。
  useEffect(() => {
    void (async () => {
      const loaded = await loadSchemesAsync();
      const live = useAppStore.getState();
      const activeLegacy = loaded.find((scheme) => scheme.kind === 'palette'
        && scheme.paletteSeeds?.generatorVersion !== MATERIAL_PALETTE_GENERATOR_VERSION
        && paletteSchemeMatchesLive(scheme, live));
      const cur = loaded.map(regeneratePaletteScheme);
      const palettesMigrated = cur.some((scheme, index) => scheme !== loaded[index]);
      if (activeLegacy) {
        const upgraded = regeneratePaletteScheme(activeLegacy);
        const seeds = paletteSeedsFromScheme(upgraded);
        useAppStore.setState({
          ...normalizeSchemeChatSurfaces(upgraded.data),
          activePaletteSeeds: seeds ? { ...seeds, generatorVersion: MATERIAL_PALETTE_GENERATOR_VERSION } : null,
        });
      }
      if (palettesMigrated) {
        void persistSchemes(cur);
        syncSchemesUp(cur, setSchemeNote);
      }
      setSchemes(cur);
      const remote = await pullSchemesDown();
      if (!remote) return;
      // 一九一批清道夫照旧：云端拉回的先洗掉退休内置
      const remoteSchemes = sanitizeOwnSchemes(remote.schemes).map(regeneratePaletteScheme);
      // 云墓碑并进本地墓碑（同 id 取较新的 deletedAt），落盘后每次上云都带全量墓碑
      const tsMap = new Map((await loadTombstones()).map((t) => [t.id, t.deletedAt] as const));
      for (const t of remote.tombstones) {
        if (t?.id && (!tsMap.has(t.id) || t.deletedAt > (tsMap.get(t.id) || 0))) tsMap.set(t.id, t.deletedAt);
      }
      try { await idbSet(SCHEME_TOMBSTONES_KEY, [...tsMap.entries()].map(([id, deletedAt]) => ({ id, deletedAt }))); } catch { /* 存不上下次再并 */ }
      const builtIns = cur.filter((s) => s.builtIn);
      let own = cur.filter((s) => !s.builtIn);
      let changed = false;
      // ① 云端墓碑比本地这套的 savedAt 新 → 别的设备删过它 → 本地也删
      own = own.filter((s) => {
        const dAt = tsMap.get(s.id);
        if (dAt != null && dAt > (s.savedAt || 0)) { changed = true; return false; }
        return true;
      });
      // ② 同 id 两边都有 → savedAt 新者胜；但本地版本的图类字段永远保留（云端剥过图，不能让"没图"盖掉"有图"）
      const remoteById = new Map(remoteSchemes.map((s) => [s.id, s] as const));
      own = own.map((local) => {
        const r = remoteById.get(local.id);
        if (!r || (r.savedAt || 0) <= (local.savedAt || 0)) return local; // 本地不旧 → 本地胜
        changed = true;
        const data: Record<string, any> = { ...r.data };
        for (const f of SCHEME_IMAGE_FIELDS) if (local.data && f in local.data) data[f] = local.data[f];
        return { ...local, ...r, data };
      });
      // ③ 云端有本地没有 → 不在墓碑里才拉下来（在墓碑里=这台设备删过、云端还没除干净）
      const haveIds = new Set(own.map((s) => s.id));
      for (const r of remoteSchemes) {
        if (haveIds.has(r.id) || tsMap.has(r.id)) continue;
        own.push(r); changed = true;
      }
      const merged = applySchemeMeta([...builtIns, ...own]);
      if (changed) { void persistSchemes(merged); setSchemes(merged); }
      // ④ 本地有云端没有的(且不在墓碑) → 随整包推回云端；顺手把云副本升级成 v2 瘦身格式
      syncSchemesUp(merged, setSchemeNote);
    })();
  }, []);
  const [schemeName, setSchemeName] = useState('');
  const [schemeNote, setSchemeNote] = useState('');
  const [delScheme, setDelScheme] = useState<string | null>(null);
  const [ovwScheme, setOvwScheme] = useState<string | null>(null); // 一九〇批：待确认"用当前设置覆盖"的方案id
  const schemeImportRef = useRef<HTMLInputElement>(null);
  // ── 方案改名 + 长按拖动排序（一六八批·用户0715点名，内置方案也要能改名/排序）──
  const [renScheme, setRenScheme] = useState<{ id: string; name: string } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const schemesRef = useRef(schemes); schemesRef.current = schemes;
  const dragCtl = useRef<{ id: string; timer: number | null; active: boolean }>({ id: '', timer: null, active: false });
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const renameScheme = () => {
    if (!renScheme) return;
    const name = renScheme.name.trim().slice(0, 16);
    if (!name) { setRenScheme(null); return; }
    const target = schemes.find((s) => s.id === renScheme.id);
    const next = schemes.map((s) => (s.id === renScheme.id ? { ...s, name } : s));
    if (target?.builtIn) {
      const meta = loadSchemeMeta(); meta.names[renScheme.id] = name; saveSchemeMeta(meta);
    } else {
      void persistSchemes(next);
      syncSchemesUp(next, setSchemeNote);
    }
    setSchemes(next);
    setRenScheme(null);
  };
  const startSchemePress = (id: string) => {
    dragCtl.current.id = id;
    dragCtl.current.timer = window.setTimeout(() => {
      dragCtl.current.timer = null;
      dragCtl.current.active = true;
      setDragId(id);
      try { navigator.vibrate?.(12); } catch { /* 不支持就算了 */ }
    }, 400);
  };
  const cancelSchemePress = () => {
    if (dragCtl.current.timer) { window.clearTimeout(dragCtl.current.timer); dragCtl.current.timer = null; }
  };
  const moveSchemeDrag = (clientY: number) => {
    if (!dragCtl.current.active) return;
    const cur = schemesRef.current;
    const from = cur.findIndex((s) => s.id === dragCtl.current.id);
    if (from < 0) return;
    const others = cur.filter((s) => s.id !== dragCtl.current.id);
    let to = others.length;
    for (let i = 0; i < others.length; i++) {
      const el = rowRefs.current[others[i].id];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (clientY < r.top + r.height / 2) { to = i; break; }
    }
    const next = [...others.slice(0, to), cur[from], ...others.slice(to)];
    if (next.some((s, i) => s.id !== cur[i].id)) setSchemes(next);
  };
  const endSchemeDrag = () => {
    cancelSchemePress();
    if (!dragCtl.current.active) return;
    dragCtl.current.active = false;
    setDragId(null);
    const meta = loadSchemeMeta();
    meta.order = schemesRef.current.map((s) => s.id);
    saveSchemeMeta(meta);
  };
  // 拖动期间在 document 上接管手指/鼠标移动：非 passive 才能压住页面滚动
  useEffect(() => {
    if (!dragId) return;
    const tm = (e: TouchEvent) => { e.preventDefault(); moveSchemeDrag(e.touches[0]?.clientY ?? 0); };
    const te = () => endSchemeDrag();
    const mm = (e: MouseEvent) => moveSchemeDrag(e.clientY);
    document.addEventListener('touchmove', tm, { passive: false });
    document.addEventListener('touchend', te);
    document.addEventListener('mousemove', mm);
    document.addEventListener('mouseup', te);
    return () => {
      document.removeEventListener('touchmove', tm);
      document.removeEventListener('touchend', te);
      document.removeEventListener('mousemove', mm);
      document.removeEventListener('mouseup', te);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragId]);

  // 「配色」页签已整个删掉(2026-07-10 用户点名)：改颜色去各页面的「编辑→调色」。
  // 新增独立「透明度」页签(从"其他"搬来底纹/卡片/App框透明度)，放在底图和方案中间。
  const tabs: { id: ThemeTab; label: string; icon: any }[] = [
    { id: 'backgrounds', label: '底图', icon: Image },
    { id: 'opacity', label: '透明度', icon: Layers },
    { id: 'schemes', label: '方案', icon: Save },
    { id: 'others', label: '其他', icon: Settings },
  ];

  // 白天/夜晚各取各的一套（day=老字段，night=新三套）
  const getRowColor = (row: (typeof COLOR_ROWS)[number], mode: 'day' | 'night' = colorMode) => {
    if (row.kind === 'border') {
      // 小卡片边框：直接读老的日/夜边框字段；日间默认值视为"没自定义"（显示"默认"、不出 ×）
      if (mode === 'night') return cardBorderColorNight || '';
      return cardBorderColorDay === DAY_BORDER_DEFAULT ? '' : (cardBorderColorDay || '');
    }
    if (mode === 'night') {
      if (row.kind === 'theme') return themeColorsNight?.[row.key] || '';
      if (row.kind === 'bubble') return (bubbleColorsNight as any)?.[row.key] || '';
      return textColorsNight?.[row.key] || '';
    }
    if (row.kind === 'theme') return themeColors[row.key] || '';
    if (row.kind === 'bubble') return (bubbleColors as any)?.[row.key] || '';
    return textColors[row.key] || '';
  };
  const setRowColor = (row: (typeof COLOR_ROWS)[number], c: string, mode: 'day' | 'night' = colorMode) => {
    if (row.kind === 'border') {
      // 清空(恢复默认)时：日间回到默认暖棕、夜间回到空(走夜间 CSS 默认)
      if (mode === 'night') setCardBorderColorNight(c);
      else setCardBorderColorDay(c || DAY_BORDER_DEFAULT);
      return;
    }
    if (mode === 'night') {
      if (row.kind === 'theme') setThemeColorNight(row.key, c);
      else if (row.kind === 'bubble') setBubbleColorNight(row.key as any, c);
      else setTextColorNight(row.key, c);
      return;
    }
    if (row.kind === 'theme') setThemeColor(row.key, c);
    else if (row.kind === 'bubble') setBubbleColor(row.key as any, c);
    else setTextColor(row.key, c);
  };

  // 底图上传：立即生效（不再走"草稿+保存"两步）；自动缩图，手机原图也传得上——修"主页背景图上传不了"
  // 2026-07-11 底图分白天/夜晚两套：白天=老字段；夜晚存 imagesNight[槽位]（没设=跟随白天，'none'=夜晚不用图）。
  const [bgMode, setBgMode] = useState<'day' | 'night'>('day');
  const imagesNight = useAppStore((s) => s.imagesNight);
  const setImageNight = useAppStore((s) => s.setImageNight);
  const imageBlurValue = (id: string) => {
    const day = Number(imageBlurDay[id]);
    const night = Number(imageBlurNight[id]);
    if (bgMode === 'night' && Number.isFinite(night)) return Math.max(0, Math.min(30, night));
    return Math.max(0, Math.min(30, Number.isFinite(day) ? day : 0));
  };
  const renderImageBlurRow = ({ id, label }: { id: string; label: string }) => {
    const value = imageBlurValue(id);
    const nightOwn = bgMode === 'night' && Object.prototype.hasOwnProperty.call(imageBlurNight, id);
    return (
      <div key={id} className="flex items-center gap-1.5">
        <span className="w-14 shrink-0 truncate text-[9px] text-brown-light/50">{label}</span>
        <input
          aria-label={`${bgMode === 'night' ? '夜间' : '日间'}${label}底图模糊度`}
          type="range"
          min="0"
          max="30"
          value={value}
          onChange={(e) => setImageBlur(id, bgMode, parseInt(e.target.value))}
          className="min-w-0 flex-1 h-1 rounded-full appearance-none bg-cream-dark/20 dark:bg-[#1f1c19] accent-accent"
        />
        <span className="w-8 text-right text-[9px] text-brown-light/65 font-mono">{value}px</span>
        {bgMode === 'night' && (
          <button
            type="button"
            onClick={() => setImageBlur(id, 'night', nightOwn ? null : value)}
            className={`w-8 rounded-md border py-0.5 text-[8px] ${nightOwn ? 'border-accent/30 text-accent' : 'border-cream-dark/25 dark:border-accent/10 text-brown-light/35'}`}
            title={nightOwn ? '改为跟随白天模糊度' : '固定为夜间独立值'}
          >
            {nightOwn ? '独立' : '跟随'}
          </button>
        )}
      </div>
    );
  };
  const cardBackgrounds = useAppStore((s) => s.cardBackgrounds);
  const setCardBackground = useAppStore((s) => s.setCardBackground);
  const clearCardBackground = useAppStore((s) => s.clearCardBackground);
  const getDayBg = (id: string) => {
    if (id === 'bar-top') return topBarBackground;
    if (id === 'bar-bottom') return bottomBarBackground;
    if (id === 'chat-bar-top') return chatTopBarImg;
    if (id === 'chat-bar-bottom') return chatBottomBarImg;
    if (id === 'chat-bg') return chatBackground;
    if (id === 'home-banner') return cardBackgrounds['home-banner'] || ''; // 首页头图（头像后面那张）
    return pageBackgrounds?.[id] || '';
  };
  const applyBg = (id: string, url: string) => {
    if (bgMode === 'night') { setImageNight(id, url); return; } // ''=回到跟随白天
    if (id === 'bar-top') setBarBackground('top', url);
    else if (id === 'bar-bottom') setBarBackground('bottom', url);
    else if (id === 'chat-bar-top') setChatBarImg('top', url);
    else if (id === 'chat-bar-bottom') setChatBarImg('bottom', url);
    else if (id === 'chat-bg') setChatBackground(url);
    else if (id === 'home-banner') { if (url === '') clearCardBackground('home-banner'); else setCardBackground('home-banner', url); }
    else if (id.startsWith('page-bg-') || id === 'launch-bg') { if (url === '') clearPageBackground(id); else setPageBackground(id, url); }
  };
  const getBg = (id: string) => {
    if (bgMode === 'night') {
      const n = imagesNight?.[id];
      return n === 'none' ? '' : (n || getDayBg(id)); // 显示夜晚生效的图（跟随时显示白天那张）
    }
    return getDayBg(id);
  };
  const handleUpload = (id: string) => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    // 页面/聊天背景允许纵向长条图保留到 3072px 高；短图仍沿用原 1920px 宽度上限和 cover。
    applyBg(id, await readImageScaled(file, 1920, 3072));
  };

  // 一格底图（缩略 + 传/清），页面背景和各栏共用。
  // 注意：写成"渲染函数"而不是内联组件——内联组件每次父级重渲都会整棵重挂，滑杆拖一半会断。
  // 夜晚模式下：格子里显示夜晚实际生效的图；✕=恢复跟随白天；「无图」=夜晚干脆不放图。
  const renderBgSlot = (id: string, label: string) => {
    const bg = getBg(id);
    const isNight = bgMode === 'night';
    const nightState = imagesNight?.[id]; // undefined=跟随白天 'none'=无图 其他=夜晚专属图
    const showClear = isNight ? nightState !== undefined : !!bg;
    return (
      <div className="relative" key={id}>
        <button onClick={() => fileRefs.current[id]?.click()} title={`${label}·点按换图`} className="w-full aspect-square rounded-lg border border-cream-dark/30 dark:border-accent/10 overflow-hidden flex items-center justify-center bg-cream/30 dark:bg-[#1c1a17] hover:border-accent/40 transition-colors relative group">
          {bg ? <img src={bg} alt="" className={`w-full h-full object-contain ${isNight && !nightState ? 'opacity-45' : ''}`} /> : <Image size={10} className="text-brown-light/20" />}
          <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"><Camera size={10} className="text-white" /></div>
        </button>
        {showClear && <button onClick={() => applyBg(id, '')} title={isNight ? '恢复跟随白天' : '清除'} className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-rose-warm text-white flex items-center justify-center shadow-sm z-10"><X size={7} /></button>}
        <div className="text-[8px] text-brown-light/40 text-center mt-0.5 truncate">{label}</div>
        {isNight && (
          <button
            onClick={() => setImageNight(id, nightState === 'none' ? '' : 'none')}
            className={`w-full text-center text-[8px] mt-0.5 rounded-md py-0.5 transition-all ${nightState === 'none' ? 'bg-rose-warm/15 text-rose-warm' : nightState ? 'text-accent' : 'text-brown-light/35 hover:text-brown'}`}
          >
            {nightState === 'none' ? '夜晚无图·点开' : nightState ? '夜晚专属' : '随白天·点关'}
          </button>
        )}
        <input ref={el => { fileRefs.current[id] = el; }} type="file" accept="image/*" className="hidden" onChange={handleUpload(id)} />
      </div>
    );
  };

  // 一条"图 + 透明度"栏设置行（聊天顶栏/聊天底栏/UI栏dock 共用）——同上，渲染函数防重挂
  const renderBarRow = (id: string, label: string, hint: string, opacity: number, onOpacity: (v: number) => void) => {
    const bg = getBg(id);
    const isNight = bgMode === 'night';
    const nightState = imagesNight?.[id];
    const showClear = isNight ? nightState !== undefined : !!bg;
    return (
      <div className="flex items-center gap-2.5">
        <div className="relative shrink-0 w-12">
          <button onClick={() => fileRefs.current[id]?.click()} title={`${label}·点按换图`} className="w-12 h-12 rounded-lg border border-cream-dark/30 dark:border-accent/10 overflow-hidden flex items-center justify-center bg-cream/30 dark:bg-[#1c1a17] hover:border-accent/40 transition-colors relative group">
            {bg ? <img src={bg} alt="" className={`w-full h-full object-contain ${isNight && !nightState ? 'opacity-45' : ''}`} /> : <Image size={12} className="text-brown-light/20" />}
            <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"><Camera size={10} className="text-white" /></div>
          </button>
          {showClear && <button onClick={() => applyBg(id, '')} title={isNight ? '恢复跟随白天' : '清除'} className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-rose-warm text-white flex items-center justify-center shadow-sm z-10"><X size={7} /></button>}
          {isNight && (
            <button
              onClick={() => setImageNight(id, nightState === 'none' ? '' : 'none')}
              className={`w-full text-center text-[8px] mt-0.5 rounded-md py-0.5 transition-all ${nightState === 'none' ? 'bg-rose-warm/15 text-rose-warm' : nightState ? 'text-accent' : 'text-brown-light/35 hover:text-brown'}`}
            >
              {nightState === 'none' ? '夜晚无图' : nightState ? '夜晚专属' : '随白天'}
            </button>
          )}
          <input ref={el => { fileRefs.current[id] = el; }} type="file" accept="image/*" className="hidden" onChange={handleUpload(id)} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[11px] text-brown">{label}</div>
          <div className="text-[9px] text-brown-light/35 truncate">{hint}</div>
          <div className="flex items-center gap-1.5 mt-1">
            <span className="text-[9px] text-brown-light/40 shrink-0">图透明度</span>
            <input type="range" min="0" max="100" value={Math.round(opacity * 100)} onChange={(e) => onOpacity(parseInt(e.target.value) / 100)} className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/30 dark:bg-[#252220] accent-accent" />
            <span className="text-[9px] text-brown-light/40 w-8 text-right tabular-nums">{Math.round(opacity * 100)}%</span>
          </div>
        </div>
      </div>
    );
  };

  // ── 方案：保存当前全部个性化 / 应用 / 删除 ──
  const saveScheme = () => {
    const name = schemeName.trim() || `方案 ${themeSchemes.length + 1}`;
    const st = useAppStore.getState() as any;
    const data: Record<string, any> = {};
    for (const f of SCHEME_FIELDS) data[f] = st[f];
    // 三六七〇批：全字段快照连开屏户口一起带走（launchWater 不在 SCHEME_FIELDS——
    // 纯配色应用要对它免疫，不能进"缺键写默认"名单，这里单独抄）。
    data.launchWater = isLaunchIdentity(st.launchWater)
      ? st.launchWater
      : ((st.themeColors?.['pearl-material'] || st.themeColorsNight?.['pearl-material']) ? 'mint' : 'paper');
    Object.assign(data, normalizeSchemeChatSurfaces(data));
    const next = [...schemes, { id: `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`, name, savedAt: Date.now(), complete: true, data: JSON.parse(JSON.stringify(data)) }];
    void persistSchemes(next).then((ok) => {
      if (ok) {
        setSchemes(next);
        setSchemeName('');
        schemeFlash.flash();
        setSchemeNote('');
        syncSchemesUp(next, setSchemeNote); // 云副本(丢了能找回)，失败静默
      } else {
        setSchemeNote('存不下了：这套方案大到连 IndexedDB 都写不进（极少见）。检查一下手机/电脑存储空间，或删掉个别特别大的底图再试。');
      }
    });
  };
  const applyScheme = (sc: ThemeScheme) => {
    const effectiveScheme = regeneratePaletteScheme(sc);
    const patch: Record<string, any> = { ...(effectiveScheme.data as any) };
    const paletteSeeds = paletteSeedsFromScheme(effectiveScheme);
    patch.activePaletteSeeds = paletteSeeds
      ? { ...paletteSeeds, generatorVersion: MATERIAL_PALETTE_GENERATOR_VERSION }
      : null;
    // 体检M3·表驱动"缺键写默认"：data 里含任何图类字段=完整方案（保存时的全字段快照）——
    // SCHEME_FIELDS 里缺的键全部写出厂默认值，上一套的 bubbleAlpha/barAlpha/tileLabelOpacity/
    // 夜间专属图等不再"残影"留下。这吸收了一九九批的 imagesNight 特判（病根：imagesNight 是
    // 07-11 才进方案字段的，更老的带图方案没这个键→夜间图原地留下，日夜切换串成"白天新图/夜里旧图"；
    // 现在缺键统一按默认 {} 清空=夜间跟随白天）。
    // 不含任何图类字段且未标完整=纯配色方案→保持"只写 data 里有的"，用户底图/透明度纹丝不动。
    // 二〇三批·B8：云端剥图后完整方案会"降级"成纯配色（换设备拉回的方案应用时不清旧背景，
    // 与保存它的设备行为不一致）——显式 complete 标记优先，老方案（无标记）仍按"是否含图字段"判。
    const isFullScheme = sc.complete === true || SCHEME_IMAGE_FIELDS.some((f) => f in patch);
    if (isFullScheme) {
      for (const f of SCHEME_FIELDS) {
        if (f in patch) continue;
        const d = SCHEME_DEFAULTS[f];
        patch[f] = (d && typeof d === 'object') ? JSON.parse(JSON.stringify(d)) : d;
      }
    }
    // 二〇二批·像素方案下线：旧导入文件/云端旧存档即使还带着 themeSkin='pixel-life'，也只应用普通主题。
    // 一二二〇批：白名单放行 'polar'（极地记录的图标换装+氛围层开关）；其余残值仍一律洗回 default。
    // 五〇三〇批：白名单第三席 'farm'（像素农场）；'pixel-life' 等残值仍在洗回之列。
    if (isFullScheme || 'themeSkin' in patch) {
      patch.themeSkin = patch.themeSkin === 'polar' || patch.themeSkin === 'farm' || patch.themeSkin === 'celestial' || patch.themeSkin === 'linen' || patch.themeSkin === 'starline'
        ? patch.themeSkin
        : 'default';
    } else {
      // 新无极色板不带结构皮肤：只改颜色，保留当前主题的壁纸与图标换装。
      delete patch.themeSkin;
    }
    // 三六七〇批：开屏水波身份=主题户口，只随整套换装迁移。完整方案：带户口键用它，
    // 老快照没有则按方案自己的珍珠指纹补判。纯配色：连夹带的户口键也不放行——换色板
    // 只换颜色，开屏不动（薄荷用户点柠檬苏打，蓝水波仍在；此前指纹被整包替换无声洗掉）。
    // 内置正式主题卡必须比“是否带图”判据更强。静谧花纹/暖米黄纸虽不带底图，
    // 用户点的仍是一个主题而不是下方纯配色色板；五个正式主题都显式落籍。
    if (isLaunchIdentity(sc.launchIdentity)) {
      patch.launchWater = sc.launchIdentity;
    } else if (isFullScheme) {
      patch.launchWater = isLaunchIdentity(patch.launchWater)
        ? patch.launchWater
        : ((patch.themeColors?.['pearl-material'] || patch.themeColorsNight?.['pearl-material']) ? 'mint' : 'paper');
    } else {
      delete patch.launchWater;
    }
    // 五九〇批·用户点名：不管选哪套方案，聊天气泡和首页/空间App框都必须保持半透明磨砂玻璃——
    // 只兜"应用后会变成全实底"的情况（方案没带这键且当前值≈100%，或方案自己带了≈100%）；
    // 方案里写好的其它磨砂数值原样尊重。应用完四根滑杆照常可调，用户手动拉回100%不拦。
    const live = useAppStore.getState();
    const nextBubbleAlpha = Number(patch.bubbleAlpha ?? live.bubbleAlpha ?? 0.54);
    if (!Number.isFinite(nextBubbleAlpha) || nextBubbleAlpha >= 0.99) {
      patch.bubbleAlpha = 0.54;
      // 强制转磨砂时模糊不能是0（0=清玻璃，没有"砂"感）；null 不动（=模糊跟透明度走的自动档）
      const bb = patch.bubbleBlurPx ?? live.bubbleBlurPx;
      if (bb !== null && !(Number(bb) > 0)) patch.bubbleBlurPx = 13;
    }
    const nextTileOpacity = Number(patch.tileOpacity ?? live.tileOpacity ?? 0.68);
    if (!Number.isFinite(nextTileOpacity) || nextTileOpacity >= 0.99) {
      patch.tileOpacity = 0.68;
      const tb = patch.tileBlurPx ?? live.tileBlurPx;
      if (tb !== null && !(Number(tb) > 0)) patch.tileBlurPx = 16;
    }
    // 三七八〇批·用户0813追令「磨砂半透明要应用到全部方案」：五九〇批只兜了气泡和App框，
    // 这里把其余磨砂面全部拉进同一保护圈——各页大卡片/顶底栏/输入框/Dock 应用后≈100%实底
    // 就写回出厂磨砂（判据与写法同五九〇：方案带的其它数值照旧尊重，应用完手动拉回100%照旧不拦）。
    const nextCardOpacity = Number(patch.cardOpacity ?? live.cardOpacity ?? 0.66);
    if (!Number.isFinite(nextCardOpacity) || nextCardOpacity >= 0.99) {
      patch.cardOpacity = 0.66;
      const cb = patch.cardBlurPx ?? live.cardBlurPx;
      if (cb !== null && !(Number(cb) > 0)) patch.cardBlurPx = 18;
    }
    const nextBarAlpha = Number(patch.barAlpha ?? live.barAlpha ?? 0.6);
    if (!Number.isFinite(nextBarAlpha) || nextBarAlpha >= 0.99) {
      patch.barAlpha = 0.6;
      const hb = patch.barBlurPx ?? live.barBlurPx;
      if (hb !== null && !(Number(hb) > 0)) patch.barBlurPx = 18;
    }
    const nextChatInputAlpha = Number(patch.chatInputAlpha ?? live.chatInputAlpha ?? 0.5);
    if (!Number.isFinite(nextChatInputAlpha) || nextChatInputAlpha >= 0.99) {
      patch.chatInputAlpha = 0.5;
      const ib = patch.chatInputBlurPx ?? live.chatInputBlurPx;
      if (ib !== null && !(Number(ib) > 0)) patch.chatInputBlurPx = 14;
    }
    const nextDockOpacity = Number(patch.dockOpacity ?? live.dockOpacity ?? 0.66);
    if (!Number.isFinite(nextDockOpacity) || nextDockOpacity >= 0.99) patch.dockOpacity = 0.66;
    // 空间磨砂车道（二五〇〇批）：applyScheme 直写 setState 不过滑杆钳位——导入文件/老档的越界值
    // 在这里镜像 setSpaceCard 的钳位（mix∈[0.2,0.95] 上限本就到不了全实底，磨砂保底由钳位兜住；
    // blur null=自动档保留，非法值一律落回自动档）。
    if ('spaceCardMixPct' in patch) {
      const sm = Number(patch.spaceCardMixPct);
      patch.spaceCardMixPct = Number.isFinite(sm) ? Math.max(0.2, Math.min(0.95, Math.round(sm * 100) / 100)) : 0.52;
    }
    if ('spaceCardBlurPx' in patch && patch.spaceCardBlurPx !== null) {
      const sb = Number(patch.spaceCardBlurPx);
      patch.spaceCardBlurPx = Number.isFinite(sb) ? Math.max(0, Math.min(30, Math.round(sb))) : null;
    }
    useAppStore.setState(normalizeSchemeChatSurfaces(patch));
    schemeFlash.flash();
  };
  const currentGeneratedPalette = (): ThemeScheme => ({
    id: `palette-preview-${paletteMode}`,
    name: paletteName.trim().slice(0, 16) || paletteSuggestedName,
    savedAt: Date.now(),
    kind: 'palette',
    complete: false,
    paletteSeeds: {
      generatorVersion: MATERIAL_PALETTE_GENERATOR_VERSION,
      mode: paletteMode,
      primary: palettePrimary.toUpperCase(),
      emphasis: paletteMode !== 'single' ? paletteSecondary.toUpperCase() : undefined,
      decoration: paletteMode === 'triple' ? paletteDecoration.toUpperCase() : undefined,
      glassTint: paletteGlassTint,
    },
    description: paletteMode === 'triple'
      ? `${palettePrimary.toUpperCase()} × ${paletteSecondary.toUpperCase()} × ${paletteDecoration.toUpperCase()} · Material HCT 角色配色${paletteGlassTint ? ' · 玻璃微染' : ''}`
      : paletteMode === 'dual'
        ? `${palettePrimary.toUpperCase()} × ${paletteSecondary.toUpperCase()} · Material HCT 角色配色${paletteGlassTint ? ' · 玻璃微染' : ''}`
        : `${palettePrimary.toUpperCase()} · Material HCT 角色配色${paletteGlassTint ? ' · 玻璃微染' : ''}`,
    data: generatedPaletteData,
  });
  const applyGeneratedPalette = () => applyScheme(currentGeneratedPalette());
  const saveGeneratedPalette = () => {
    const palette = { ...currentGeneratedPalette(), id: `user-palette-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000)}` };
    const next = [...schemes, palette];
    void persistSchemes(next).then((ok) => {
      if (!ok) {
        setSchemeNote('这组颜色没存上：设备存储暂时不可写。');
        return;
      }
      setSchemes(next);
      setSchemeNote('');
      schemeFlash.flash();
      syncSchemesUp(next, setSchemeNote);
      setPaletteNameDirty(false);
    });
  };
  // 一九〇批·用户点名"我的存档可以覆盖"：把当前全部个性化写回这套已有方案(名字/位置不变,只换内容)。
  // 两步确认防手滑；内置方案不给覆盖(它不落盘,覆盖了重开就还原,反而困惑)。
  const overwriteScheme = (id: string) => {
    const st = useAppStore.getState() as any;
    const data: Record<string, any> = {};
    for (const f of SCHEME_FIELDS) data[f] = st[f];
    // 三六七〇批：覆盖存档同样带上开屏户口（与 saveScheme 同规，见彼处注释）。
    data.launchWater = isLaunchIdentity(st.launchWater)
      ? st.launchWater
      : ((st.themeColors?.['pearl-material'] || st.themeColorsNight?.['pearl-material']) ? 'mint' : 'paper');
    Object.assign(data, normalizeSchemeChatSurfaces(data));
    const next = schemes.map((s) => s.id === id && !s.builtIn ? { ...s, savedAt: Date.now(), complete: true, data: JSON.parse(JSON.stringify(data)) } : s);
    void persistSchemes(next).then((ok) => {
      if (ok) { setSchemes(next); setOvwScheme(null); schemeFlash.flash(); syncSchemesUp(next, setSchemeNote); }
      else setSchemeNote('覆盖没存上：这套方案太大写不进存储，检查存储空间或删掉大底图再试。');
    });
  };
  const removeScheme = (id: string) => {
    if (schemes.find((s) => s.id === id)?.builtIn) return;
    const next = schemes.filter((s) => s.id !== id);
    void persistSchemes(next); // 写失败也继续（内存里已删）
    setSchemes(next);
    setDelScheme(null);
    // 体检M4：删除先记墓碑再上云（串行，保证上云那次带上新墓碑）——跨设备这套才真删得干净
    void loadTombstones()
      .then((ts) => idbSet(SCHEME_TOMBSTONES_KEY, [...ts.filter((t) => t.id !== id), { id, deletedAt: Date.now() }]))
      .catch(() => { /* 墓碑存不上也照常同步（至少本地删了） */ })
      .then(() => syncSchemesUp(next, setSchemeNote));
  };
  // 导出：把一套方案存成 json 文件下载，可以发给别人/换设备导入
  const exportScheme = (sc: ThemeScheme) => {
    const payload = {
      kind: 'starlight-theme-scheme', version: 2, name: sc.name, savedAt: sc.savedAt,
      launchIdentity: sc.launchIdentity,
      schemeKind: sc.kind, description: sc.description, paletteSeeds: sc.paletteSeeds, data: sc.data,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `主题方案-${sc.name || '未命名'}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  // 导入：选一个导出的 json，校验格式后加为"新方案"（永远新增，不覆盖现有任何一套）
  const importSchemeFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const j = JSON.parse(String(reader.result || ''));
        const data = j && typeof j === 'object' && j.data && typeof j.data === 'object' && !Array.isArray(j.data) ? j.data : null;
        if (!data || !SCHEME_FIELDS.some((f) => f in data)) {
          setSchemeNote('这个文件不像主题方案（缺少配色/背景数据），没有导入。');
          return;
        }
        const clean: Record<string, any> = {};
        for (const f of SCHEME_FIELDS) if (f in data) clean[f] = data[f];
        // Images already travel in pageBackgrounds/imagesNight; retain the
        // matching scene identity when importing a full theme as well.
        if (j.schemeKind !== 'palette' && isLaunchIdentity(data.launchWater)) clean.launchWater = data.launchWater;
        let name = (typeof j.name === 'string' && j.name.trim() ? j.name.trim() : '导入的方案').slice(0, 16);
        if (schemes.some((s) => s.name === name)) name = `${name.slice(0, 12)}(导入)`;
        const imported: ThemeScheme = regeneratePaletteScheme({
          id: `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`,
          name,
          savedAt: Date.now(),
          kind: j.schemeKind === 'palette' ? 'palette' : 'theme',
          launchIdentity: j.schemeKind !== 'palette' && isLaunchIdentity(j.launchIdentity) ? j.launchIdentity : undefined,
          description: typeof j.description === 'string' ? j.description : undefined,
          paletteSeeds: j.paletteSeeds && typeof j.paletteSeeds === 'object' ? j.paletteSeeds : undefined,
          data: clean,
        });
        const next = [...schemes, imported];
        void persistSchemes(next);
        setSchemes(next);
        syncSchemesUp(next, setSchemeNote); // 云副本
        setSchemeNote(`已导入「${name}」，点"应用"即可换上。`);
      } catch {
        setSchemeNote('文件读不懂（不是有效的方案 JSON），没有导入。');
      }
    };
    reader.readAsText(file);
  };

  const openPicker = (type: string, key: string) => setPickerTarget({ type, key, mode: colorMode });

  // "其他"页里的老边框选色器用 type='border' + key='day'/'night'；配色清单里的"小卡片边框"行
  // 也是 kind='border' 但 key='card-border'（按 colorMode 决定日/夜）——两者都走下面的分支。
  const isLegacyBorderTarget = () => pickerTarget?.type === 'border' && (pickerTarget.key === 'day' || pickerTarget.key === 'night');

  const getPickerColor = () => {
    if (!pickerTarget) return '#808080';
    if (isLegacyBorderTarget()) return (pickerTarget!.key === 'night' ? cardBorderColorNight : cardBorderColorDay) || 'rgba(160, 138, 108, 0.6)';
    const row = COLOR_ROWS.find((r) => r.kind === pickerTarget.type && r.key === pickerTarget.key);
    if (!row) return '#808080';
    return getRowColor(row, pickerTarget.mode) || row.def;
  };

  const handlePickerChange = (c: string) => {
    if (!pickerTarget) return;
    if (isLegacyBorderTarget()) { if (pickerTarget.key === 'night') setCardBorderColorNight(c); else setCardBorderColorDay(c); return; }
    const row = COLOR_ROWS.find((r) => r.kind === pickerTarget.type && r.key === pickerTarget.key);
    if (row) setRowColor(row, c, pickerTarget.mode);
  };

  const getPickerLabel = () => {
    if (!pickerTarget) return '';
    if (isLegacyBorderTarget()) return pickerTarget!.key === 'night' ? '夜间卡片边框颜色' : '日间卡片边框颜色';
    const base = COLOR_ROWS.find((r) => r.kind === pickerTarget.type && r.key === pickerTarget.key)?.label || pickerTarget.key;
    return `${pickerTarget.mode === 'night' ? '夜晚 · ' : '白天 · '}${base}`;
  };

  return (
    <div className="space-y-3">
      {/* 顶层卡（B2·1017）：外形逐项对齐 SectionCard——卡片零内边距、头部 px-4 py-3.5、右箭头 16 号展开转 90°、
          展开区上沿细线；图标换画笔，免得与上方「外观与显示」同一调色板图标连成“一组分支”。 */}
      <div className="page-card" data-settings-top-card="theme" style={{ padding: 0, borderRadius: '1rem 1.5rem 1rem 1.5rem' }}>
        <button
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
          className="w-full flex items-center gap-3 px-4 py-3.5 active:scale-[0.99] transition-transform"
        >
          <div className="w-9 h-9 rounded-xl bg-accent/10 flex items-center justify-center shrink-0">
            <Paintbrush size={16} className="text-accent/60" />
          </div>
          <div className="flex-1 text-left">
            <div className="text-[13px] text-brown font-light">主题定制</div>
            <div className="text-[10px] text-brown-light/45">配色（白天/夜晚两套） · 底图 · 方案 · 其他</div>
          </div>
          <ChevronRight size={16} className={`text-brown-light/25 transition-transform ${expanded ? 'rotate-90' : ''}`} />
        </button>

        {expanded && (
          <div className="space-y-4 animate-fade-in px-3 pb-3 pt-2 border-t border-accent/10">
            <div className="flex gap-0.5 p-0.5 theme-tabbar rounded-xl overflow-x-auto">
              {tabs.map(tab => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex-1 py-1.5 text-[10px] rounded-lg transition-colors flex items-center justify-center gap-1 min-w-0 ${
                      activeTab === tab.id ? 'bg-white dark:bg-[#2a2825] text-brown shadow-sm' : 'text-brown-light/40'
                    }`}
                  >
                    <Icon size={10} />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {activeTab === 'schemes' && (
              <div className="space-y-3">
                <MiniExpl text="把当前的全部个性化（颜色 + 背景图 + 各透明度）存成一套命名方案，可存多套、一键切换。每套都能导出成文件带走，别人的方案文件也能导入进来（只会新增，不会覆盖你现有的）。铅笔可改名（内置方案也行）；长按一条上下拖动可调顺序。" />
                <div className="flex gap-2">
                  <input
                    value={schemeName}
                    onChange={(e) => setSchemeName(e.target.value)}
                    placeholder={`方案名（默认：方案 ${themeSchemes.length + 1}）`}
                    maxLength={16}
                    className="flex-1 min-w-0 bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[12px] text-brown border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40"
                  />
                  <button onClick={saveScheme} className={`shrink-0 px-3 py-2 bg-accent text-white rounded-xl text-[11px] font-medium flex items-center gap-1 ${schemeFlash.saved ? schemeFlash.savedClass : ''}`}>
                    {schemeFlash.saved ? '好了 ✓' : <><Save size={11} /> 存当前</>}
                  </button>
                  <button onClick={() => schemeImportRef.current?.click()} className="shrink-0 px-3 py-2 rounded-xl text-[11px] font-medium flex items-center gap-1 text-accent bg-accent/12 border border-accent/15">
                    <Upload size={11} /> 导入
                  </button>
                  <input ref={schemeImportRef} type="file" accept=".json,application/json" className="hidden" onChange={importSchemeFile} />
                </div>
                {schemeNote && <div className="text-[10px] text-rose-warm/80 leading-relaxed">{schemeNote}</div>}
                {themeSchemes.length === 0 ? (
                  <div className="text-[11px] text-brown-light/30 text-center py-3">还没存过方案</div>
                ) : (
                  <div className="space-y-1.5">
                    {themeSchemes.map((sc) => (
                      <div
                        key={sc.id}
                        data-testid={`theme-scheme-${sc.id}`}
                        ref={(el) => { rowRefs.current[sc.id] = el; }}
                        onTouchStart={() => startSchemePress(sc.id)}
                        onTouchMove={() => { if (!dragCtl.current.active) cancelSchemePress(); }}
                        onTouchEnd={endSchemeDrag}
                        onMouseDown={() => startSchemePress(sc.id)}
                        onMouseUp={endSchemeDrag}
                        className={`flex items-center gap-2 bg-cream-dark/10 dark:bg-[#252220] rounded-xl px-3 py-2 select-none transition-shadow ${
                          dragId === sc.id ? 'ring-1 ring-accent/50 shadow-lg scale-[1.015] relative z-10' : dragId ? 'opacity-80' : ''
                        }`}
                      >
                        {renScheme?.id === sc.id ? (
                          <>
                            <input
                              autoFocus
                              value={renScheme.name}
                              onChange={(e) => setRenScheme({ id: sc.id, name: e.target.value })}
                              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) renameScheme(); }}
                              maxLength={16}
                              className="flex-1 min-w-0 bg-white dark:bg-[#1c1a17] rounded-lg px-2 py-1.5 text-[12px] text-brown border border-accent/35 focus:outline-none"
                            />
                            <button onClick={renameScheme} className="shrink-0 text-[10px] px-2.5 py-1 rounded-lg bg-accent text-white font-medium">好</button>
                            <button onClick={() => setRenScheme(null)} className="shrink-0 text-[10px] px-2 py-1 rounded-lg text-brown-light/50 border border-cream-dark/30 dark:border-accent/15">取消</button>
                          </>
                        ) : (
                          <>
                            <GripVertical size={12} className={`shrink-0 ${dragId === sc.id ? 'text-accent' : 'text-brown-light/25'}`} />
                            <div className="pixel-scheme-preview shrink-0 flex w-[58px] h-[42px] overflow-hidden rounded-md border border-cream-dark/30 dark:border-accent/20 bg-cream-dark/15" aria-label="白天与夜晚预览">
                              {sc.previewDay
                                ? <img decoding="async" src={sc.previewDay} alt="白天预览" className="w-1/2 h-full object-contain object-top" />
                                : <span className="w-1/2 h-full" style={schemePaletteStyle(sc.data?.themeColors, sc.data?.bubbleColors)} aria-hidden="true" />}
                              {sc.previewNight
                                ? <img decoding="async" src={sc.previewNight} alt="夜晚预览" className="w-1/2 h-full object-contain object-top" />
                                : <span className="w-1/2 h-full" style={schemePaletteStyle(sc.data?.themeColorsNight, sc.data?.bubbleColorsNight, true)} aria-hidden="true" />}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1 min-w-0">
                                <span className="text-[12px] text-brown truncate">{sc.name}</span>
                                {/* 二七二〇批：二五七〇分类的可视化收尾——点「应用」前就能看清后果。
                                    判据镜像 applyScheme 的同一门槛（complete 标记 或 data 含图类字段），
                                    字字对得上真实行为：整套换装=缺键写默认、壁纸随方案换——澄澜水镜/
                                    极地记录/用户全量快照，也包括静谧花纹与暖米黄纸（它们带整组空图字段，应用=把底图
                                    清成素底）；纯配色=只写自带键（旧纯色存档，
                                    用户壁纸底图纹丝不动，与下方色板同语义）。 */}
                                {(sc.complete === true || SCHEME_IMAGE_FIELDS.some((f) => f in (sc.data ?? {})))
                                  ? <span className="shrink-0 text-[8px] leading-none px-1 py-0.5 rounded-md bg-accent/12 text-accent" title="应用=壁纸/图标/氛围整套换上（完整方案）">整套换装</span>
                                  : <span className="shrink-0 text-[8px] leading-none px-1 py-0.5 rounded-md bg-cream-dark/40 dark:bg-white/10 text-brown-light/55" title="应用=只改颜色类设置，不动你的壁纸和底图">纯配色</span>}
                              </div>
                              <div className="text-[9px] text-brown-light/45 leading-snug">{sc.description || (sc.builtIn ? '内置完整日间 / 夜间配色' : `${new Date(sc.savedAt).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })} 存`)}</div>
                            </div>
                            {delScheme === sc.id ? (
                              <>
                                <button onClick={() => setDelScheme(null)} className="text-[10px] px-2 py-1 rounded-lg text-brown-light/50 border border-cream-dark/30 dark:border-accent/15">取消</button>
                                <button onClick={() => removeScheme(sc.id)} className="text-[10px] px-2 py-1 rounded-lg bg-rose-warm text-white">确认删</button>
                              </>
                            ) : ovwScheme === sc.id ? (
                              <>
                                <button onClick={() => setOvwScheme(null)} className="text-[10px] px-2 py-1 rounded-lg text-brown-light/50 border border-cream-dark/30 dark:border-accent/15">取消</button>
                                <button onClick={() => overwriteScheme(sc.id)} className="text-[10px] px-2 py-1 rounded-lg bg-accent text-white">用当前设置覆盖</button>
                              </>
                            ) : (
                              <>
                                <button data-testid={`apply-theme-${sc.id}`} onClick={() => applyScheme(sc)} className="text-[10px] px-2.5 py-1 rounded-lg bg-accent/12 text-accent font-medium">应用</button>
                                <button onClick={() => setRenScheme({ id: sc.id, name: sc.name })} title="改名" className="text-brown-light/30 hover:text-accent p-1"><Pencil size={12} /></button>
                                {!sc.builtIn && <button onClick={() => setOvwScheme(sc.id)} title="用当前设置覆盖这套存档" className="text-brown-light/30 hover:text-accent p-1"><Save size={12} /></button>}
                                <button onClick={() => exportScheme(sc)} title="导出成 json 文件" className="text-brown-light/30 hover:text-accent p-1"><Download size={12} /></button>
                                {!sc.builtIn && <button onClick={() => setDelScheme(sc.id)} className="text-brown-light/30 hover:text-rose-warm p-1"><Trash2 size={12} /></button>}
                              </>
                            )}
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {/* 二五七〇批·用户直令：十套纯配色（青瓷雨窗→柠檬苏打）从「主题方案」卡列表拆出，
                    降级为轻量色板——它们只是整套颜色，不带壁纸/图标，不算主题方案。点色球=applyScheme
                    同一管线（纯配色语义：只写自带键，用户壁纸/底图/顶底栏图纹丝不动）。 */}
                <div className="space-y-1.5" data-testid="pure-palette-strip">
                  <div className="text-[10px] text-brown-light/40 pt-1">纯配色 · 一键换色</div>
                  <MiniExpl text="只换全套颜色（白天/夜晚两副面孔一起换），不动你的壁纸、底图和顶底栏图。想留住喜欢的颜色，换好后用上面「存当前」存成自己的方案即可。" />
                  <div className="grid grid-cols-5 gap-1.5">
                    {DAY_NIGHT_FIXED_EXTRA_BUILTIN_SCHEMES.map((p) => (
                      <button
                        key={p.id}
                        data-testid={`apply-palette-${p.id}`}
                        title={p.description}
                        onClick={() => applyScheme(p)}
                        className="flex flex-col items-center gap-1 py-1.5 rounded-xl bg-cream-dark/10 dark:bg-[#252220] border border-transparent active:border-accent/40"
                      >
                        <span className="w-7 h-7 rounded-full overflow-hidden flex border border-white/70 dark:border-white/10 shadow-sm" aria-hidden="true">
                          <span className="w-1/2 h-full" style={schemePaletteStyle(p.data?.themeColors, p.data?.bubbleColors)} />
                          <span className="w-1/2 h-full" style={schemePaletteStyle(p.data?.themeColorsNight, p.data?.bubbleColorsNight, true)} />
                        </span>
                        <span className="text-[9px] text-brown-light/60 leading-none whitespace-nowrap">{p.name}</span>
                      </button>
                    ))}
                    {savedPalettes.map((p) => (
                      <div key={p.id} className="relative flex flex-col items-center rounded-xl bg-cream-dark/10 dark:bg-[#252220]">
                        <button
                          data-testid={`apply-palette-${p.id}`}
                          title={p.description}
                          onClick={() => applyScheme(p)}
                          className="w-full flex flex-col items-center gap-1 py-1.5 px-0.5 rounded-xl border border-transparent active:border-accent/40"
                        >
                          <span className="w-7 h-7 rounded-full overflow-hidden flex border border-white/70 dark:border-white/10 shadow-sm" aria-hidden="true">
                            <span className="w-1/2 h-full" style={schemePaletteStyle(p.data?.themeColors, p.data?.bubbleColors)} />
                            <span className="w-1/2 h-full" style={schemePaletteStyle(p.data?.themeColorsNight, p.data?.bubbleColorsNight, true)} />
                          </span>
                          <span className="max-w-full text-[9px] text-brown-light/60 leading-none truncate">{p.name}</span>
                        </button>
                        <button
                          type="button"
                          title={`删除 ${p.name}`}
                          aria-label={`删除配色 ${p.name}`}
                          onClick={() => removeScheme(p.id)}
                          className="absolute -right-1 -top-1 w-4 h-4 rounded-full bg-cream dark:bg-[#18171c] border border-cream-dark/30 text-brown-light/45 flex items-center justify-center"
                        ><X size={8} /></button>
                      </div>
                    ))}
                  </div>
                </div>
                <section className="space-y-2.5 rounded-2xl border bg-cream-dark/8 dark:bg-white/[0.03] p-3" style={{ borderColor: 'color-mix(in srgb, var(--color-orb-ring) 38%, transparent)' }} data-testid="infinite-palette-builder">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-medium text-brown">无极调色盘</div>
                      <div className="mt-0.5"><MiniExpl text={<>基于 Material 3 HCT 生成昼夜语义角色。主色负责顶部结构、普通玻璃与聊天输入框；重点色负责发送、确认、选中重点和玩家气泡；装饰色负责角色气泡、中央导航印章、图标、星点、细环与引用文字。所有彩色底面和实心按钮固定白天清亮、夜晚更暗，文字与图标另算对比度。玻璃跟随配色默认关闭：关闭时 App框、额度框、空间卡片、输入区及同类普通玻璃保持中性半透明磨砂；打开后普通玻璃与聊天输入框统一使用一份主色色偏。玩家气泡和角色气泡不参加这个统一，始终各用自己的颜色；三者只共用半透明、模糊、高光和阴影材质。透明度与模糊度仍完全服从原有滑杆。未填写的颜色才自动求协调色。</>} /></div>
                    </div>
                    <div className="flex shrink-0 rounded-lg bg-cream-dark/20 dark:bg-black/20 p-0.5">
                      {(['single', 'dual', 'triple'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setPaletteMode(mode)}
                          className={`px-2 py-1 rounded-md text-[9px] ${paletteMode === mode ? 'bg-white dark:bg-white/10 text-accent shadow-sm' : 'text-brown-light/45'}`}
                        >{mode === 'single' ? '单色' : mode === 'dual' ? '双色' : '三色'}</button>
                      ))}
                    </div>
                  </div>
                  <div className={`grid gap-2 ${paletteMode === 'single' ? 'grid-cols-1' : paletteMode === 'dual' ? 'grid-cols-2' : 'grid-cols-3'}`}>
                    <label className="flex items-center gap-2 rounded-xl bg-white/55 dark:bg-black/15 px-2.5 py-2">
                      <input
                        data-testid="palette-primary"
                        type="color"
                        value={palettePrimary}
                        onChange={(event) => setPalettePrimary(event.target.value.toUpperCase())}
                        className="h-8 w-10 cursor-pointer rounded-lg border-0 bg-transparent p-0"
                      />
                      <span className="min-w-0">
                        <span className="block text-[9px] text-brown-light/45">主色</span>
                        <span className="block text-[10px] font-mono text-brown">{palettePrimary.toUpperCase()}</span>
                      </span>
                    </label>
                    {paletteMode !== 'single' && (
                      <label className="flex items-center gap-2 rounded-xl bg-white/55 dark:bg-black/15 px-2.5 py-2">
                        <input
                          data-testid="palette-secondary"
                          type="color"
                          value={paletteSecondary}
                          onChange={(event) => setPaletteSecondary(event.target.value.toUpperCase())}
                          className="h-8 w-10 cursor-pointer rounded-lg border-0 bg-transparent p-0"
                        />
                        <span className="min-w-0">
                          <span className="block text-[9px] text-brown-light/45">重点色</span>
                          <span className="block text-[10px] font-mono text-brown">{paletteSecondary.toUpperCase()}</span>
                        </span>
                      </label>
                    )}
                    {paletteMode === 'triple' && (
                      <label className="flex items-center gap-2 rounded-xl bg-white/55 dark:bg-black/15 px-2.5 py-2">
                        <input
                          data-testid="palette-decoration"
                          type="color"
                          value={paletteDecoration}
                          onChange={(event) => setPaletteDecoration(event.target.value.toUpperCase())}
                          className="h-8 w-10 cursor-pointer rounded-lg border-0 bg-transparent p-0"
                        />
                        <span className="min-w-0">
                          <span className="block text-[9px] text-brown-light/45">装饰色</span>
                          <span className="block text-[10px] font-mono text-brown">{paletteDecoration.toUpperCase()}</span>
                        </span>
                      </label>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-cream-dark/15 bg-white/35 px-2.5 py-2 dark:border-white/8 dark:bg-white/[0.025]">
                    <div className="min-w-0">
                      <div className="text-[10px] text-brown">玻璃跟随配色</div>
                      <div className="mt-0.5 text-[9px] leading-relaxed text-brown-light/45">打开后，App框、额度框、空间卡片和聊天输入框统一为主色玻璃；玩家气泡与角色气泡保持各自颜色，不会跟着并成同色</div>
                    </div>
                    <span data-testid="palette-glass-tint">
                      <ToggleSwitch
                        checked={paletteGlassTint}
                        onCheckedChange={setPaletteGlassTint}
                        label="玻璃跟随配色"
                      />
                    </span>
                  </div>
                  <div data-testid="palette-material-preview" className="grid grid-cols-2 gap-2" aria-label="玻璃材质白天与夜晚预览">
                    {([
                      { label: '白天', colors: generatedPaletteData.themeColors, bubbles: generatedPaletteData.bubbleColors, night: false },
                      { label: '夜晚', colors: generatedPaletteData.themeColorsNight, bubbles: generatedPaletteData.bubbleColorsNight, night: true },
                    ] as const).map(({ label, colors, bubbles, night }) => {
                      const page = safeSchemeColor(colors.cream, night ? '#101012' : '#f5f2eb');
                      const card = safeSchemeColor(colors['card-bg'], page);
                      const input = safeSchemeColor(colors['chat-input-bg'], card);
                      const playerBubble = safeSchemeColor(bubbles.userBg, card);
                      const roleBubble = safeSchemeColor(bubbles.assistantBg, card);
                      return (
                        <div key={label} className="rounded-xl border px-2 py-1.5" style={{ backgroundColor: page, borderColor: safeSchemeColor(colors['glass-border'], night ? '#34343a' : '#e5e1dc') }}>
                          <div className="mb-1 text-[8px]" style={{ color: safeSchemeColor(colors['brown-light'], night ? '#bbbcc4' : '#6d6a68') }}>{label}</div>
                          <div className="grid grid-cols-4 gap-1 text-center text-[7px]" style={{ color: safeSchemeColor(colors.brown, night ? '#f3f3f5' : '#252428') }}>
                            <span className="rounded-md px-0.5 py-1" style={{ background: `color-mix(in srgb, ${playerBubble} 62%, ${page})` }}>玩家泡</span>
                            <span className="rounded-md px-0.5 py-1" style={{ background: `color-mix(in srgb, ${roleBubble} 62%, ${page})` }}>角色泡</span>
                            <span className="rounded-md px-0.5 py-1" style={{ background: `color-mix(in srgb, ${input} 66%, ${page})` }}>输入框</span>
                            <span className="rounded-md px-0.5 py-1" style={{ background: `color-mix(in srgb, ${card} 66%, ${page})` }}>普通玻璃</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="flex h-9 w-14 shrink-0 overflow-hidden rounded-xl border border-white/60 dark:border-white/10 shadow-sm" aria-label="算法配色昼夜预览">
                      <span className="w-1/2" style={schemePaletteStyle(generatedPaletteData.themeColors, generatedPaletteData.bubbleColors)} />
                      <span className="w-1/2" style={schemePaletteStyle(generatedPaletteData.themeColorsNight, generatedPaletteData.bubbleColorsNight, true)} />
                    </span>
                    <input
                      data-testid="palette-name"
                      value={paletteName}
                      onChange={(event) => { setPaletteName(event.target.value); setPaletteNameDirty(true); }}
                      maxLength={16}
                      aria-label="配色名字"
                      className="min-w-0 flex-1 rounded-xl border border-cream-dark/25 bg-white/70 dark:bg-black/15 px-3 py-2 text-[11px] text-brown outline-none focus:border-accent/40"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={applyGeneratedPalette} className="rounded-xl py-2 text-[10px] font-medium" style={{ backgroundColor: (darkModeNow === 'dark' ? generatedPaletteData.themeColorsNight : generatedPaletteData.themeColors)['send-btn'], color: (darkModeNow === 'dark' ? generatedPaletteData.themeColorsNight : generatedPaletteData.themeColors)['send-btn-ink'] }}>应用这组配色</button>
                    <button type="button" onClick={saveGeneratedPalette} className="rounded-xl py-2 text-[10px] font-medium" style={{ backgroundColor: (darkModeNow === 'dark' ? generatedPaletteData.themeColorsNight : generatedPaletteData.themeColors)['roam-cta'], color: (darkModeNow === 'dark' ? generatedPaletteData.themeColorsNight : generatedPaletteData.themeColors)['on-roam-cta'] }}>命名并保存</button>
                  </div>
                  <div className="text-[9px] leading-relaxed text-brown-light/42">保存后会排在上面 10 个预设颜色后面；只换颜色，不动当前壁纸和主题图标。颜色由 Google Material Color Utilities 的 HCT TonalPalette 生成，正文按 WCAG AA 对比度保护。</div>
                </section>
                {/* 五九〇批·用户点名"方案里要能调"：磨砂玻璃就地微调。读写的就是全局磨砂字段，
                    与「透明度」页签同一份数值实时同步；调完点上面「存当前」或某套方案的覆盖钮即存进方案。 */}
                {opacitySection('磨砂玻璃', '每套方案应用后气泡与App框都保持半透明磨砂；这里就地微调，数值与「透明度」页签同步', <>
                  <div className="flex items-center gap-2">
                    <span className="text-[9px] text-brown-light/50 w-12">聊天气泡</span>
                    <input type="range" min="25" max="100" value={Math.round(bubbleAlpha * 100)} onChange={(e) => setBubbleAlpha(parseInt(e.target.value) / 100)} className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/30 dark:bg-[#252220] accent-accent" />
                    <NumInput step="5" value={Math.round(bubbleAlpha * 100)} onNum={(v) => setBubbleAlpha(v / 100)} className="w-12 text-right text-[10px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded py-0.5 px-1 outline-none focus:border-accent" />
                    <span className="text-[9px] text-brown-light/40">%</span>
                  </div>
                  {blurRow('bubble', bubbleBlurPx)}
                  <div className="flex items-center gap-2 mt-2">
                    <span className="text-[9px] text-brown-light/50 w-12">App框</span>
                    <input type="range" min="0" max="100" value={Math.round((tileOpacity ?? 0.68) * 100)} onChange={(e) => setTileOpacity(parseInt(e.target.value) / 100)} className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/30 dark:bg-[#252220] accent-accent" />
                    <NumInput step="5" value={Math.round((tileOpacity ?? 0.68) * 100)} onNum={(v) => setTileOpacity(v / 100)} className="w-12 text-right text-[10px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded py-0.5 px-1 outline-none focus:border-accent" />
                    <span className="text-[9px] text-brown-light/40">%</span>
                  </div>
                  {blurRow('tile', tileBlurPx)}
                  {/* 六四二批可读性契约：说明文字最低10px/45；七八〇批收进可折叠，文案未改 */}
                  <div className="mt-1"><MiniExpl text={<>百分比越低越透出壁纸，模糊 px 越大越"雾"。UI栏、聊天输入框、卡片等更细的玻璃调节在「透明度」页签。</>} /></div>
                </>)}
              </div>
            )}

            {activeTab === 'others' && (
              <div className="space-y-2.5">
                <div className="page-card px-3 py-2.5 flex items-center justify-between gap-3" style={{ borderRadius: '0.9rem' }}>
                  <div className="min-w-0">
                    <div className="text-[11px] text-brown">聊天极简模式</div>
                    <div className="mt-0.5"><MiniExpl text="只保留聊天，隐藏顶部状态、底部 UI 栏和其他页面；退出 App 后仍会记住" /></div>
                  </div>
                  <ToggleSwitch
                    checked={minimalChatMode}
                    onCheckedChange={setMinimalChatMode}
                    label="聊天极简模式"
                  />
                </div>
                <div className="page-card px-3 py-2.5 flex items-center justify-between gap-3" style={{ borderRadius: '0.9rem' }}>
                  <div className="min-w-0">
                    <div className="text-[11px] text-brown">收起底部 UI 栏</div>
                    <div className="mt-0.5"><MiniExpl text="隐藏常驻底栏，改用可拖动的半透明悬浮按钮；轻点展开主页、漫游、聊天、空间和设置" /></div>
                  </div>
                  <ToggleSwitch
                    checked={compactBottomNav}
                    onCheckedChange={setCompactBottomNav}
                    label="收起底部 UI 栏"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="text-[10px] text-brown-light/40 mb-1">页面缩放</div>
                    <div className="flex items-center gap-1">
                      <button onClick={() => setGlobalFontSize(globalFontSize - 1)} className="w-7 h-7 rounded-lg bg-cream-dark/20 dark:bg-[#252220] flex items-center justify-center text-brown-light/50" title="减小"><Minus size={12} /></button>
                      <NumInput value={Math.round((globalFontSize / 16) * 100)} onNum={(v) => setGlobalFontSize(Math.round(v * 16 / 100))} className="w-12 text-center text-[13px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded-lg py-0.5 outline-none focus:border-accent" />
                      <span className="text-[9px] text-brown-light/40">%</span>
                      <button onClick={() => setGlobalFontSize(globalFontSize + 1)} className="w-7 h-7 rounded-lg bg-cream-dark/20 dark:bg-[#252220] flex items-center justify-center text-brown-light/50" title="增大"><Plus size={12} /></button>
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-brown-light/40 mb-1">字号倍率</div>
                    <div className="flex items-center gap-1">
                      <button onClick={() => setFontScale(fontScale - 0.05)} className="w-7 h-7 rounded-lg bg-cream-dark/20 dark:bg-[#252220] flex items-center justify-center text-brown-light/50" title="减小"><Minus size={12} /></button>
                      <NumInput step="0.05" value={fontScale} onNum={(v) => setFontScale(v)} className="w-12 text-center text-[13px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded-lg py-0.5 outline-none focus:border-accent" />
                      <span className="text-[9px] text-brown-light/40">x</span>
                      <button onClick={() => setFontScale(fontScale + 0.05)} className="w-7 h-7 rounded-lg bg-cream-dark/20 dark:bg-[#252220] flex items-center justify-center text-brown-light/50" title="增大"><Plus size={12} /></button>
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="text-[10px] text-brown-light/40 mb-1">边框颜色（日 / 夜分开）</div>
                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-1">
                        <button onClick={() => openPicker('border', 'day')} title="日间边框颜色" className="w-7 h-7 rounded-lg border border-cream-dark/30 shadow-inner shrink-0" style={{ backgroundColor: cardBorderColorDay || '#a08a6c' }} />
                        <span className="text-[9px] text-brown-light/40">日</span>
                        {cardBorderColorDay && <button onClick={() => setCardBorderColorDay('')} title="恢复默认" className="text-rose-warm/70"><X size={9} /></button>}
                      </div>
                      <div className="flex items-center gap-1">
                        <button onClick={() => openPicker('border', 'night')} title="夜间边框颜色" className="w-7 h-7 rounded-lg border border-cream-dark/30 shadow-inner shrink-0" style={{ backgroundColor: cardBorderColorNight || '#3a342c' }} />
                        <span className="text-[9px] text-brown-light/40">夜</span>
                        {cardBorderColorNight && <button onClick={() => setCardBorderColorNight('')} title="恢复默认" className="text-rose-warm/70"><X size={9} /></button>}
                      </div>
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-brown-light/40 mb-1">边框粗细</div>
                    <div className="flex items-center gap-1">
                      <button onClick={() => setCardBorderWidth(Math.max(0.5, cardBorderWidth - 0.25))} className="w-7 h-7 rounded-lg bg-cream-dark/20 dark:bg-[#252220] flex items-center justify-center text-brown-light/50" title="减小"><Minus size={12} /></button>
                      <NumInput step="0.25" value={cardBorderWidth} onNum={(v) => setCardBorderWidth(v)} className="w-12 text-center text-[13px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded-lg py-0.5 outline-none focus:border-accent" />
                      <span className="text-[9px] text-brown-light/40">px</span>
                      <button onClick={() => setCardBorderWidth(Math.min(4, cardBorderWidth + 0.25))} className="w-7 h-7 rounded-lg bg-cream-dark/20 dark:bg-[#252220] flex items-center justify-center text-brown-light/50" title="增大"><Plus size={12} /></button>
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="text-[10px] text-brown-light/40 mb-1">头像大小</div>
                    <div className="flex items-center gap-1">
                      <button onClick={() => setAvatarSize(avatarSize - 4)} className="w-7 h-7 rounded-lg bg-cream-dark/20 dark:bg-[#252220] flex items-center justify-center text-brown-light/50" title="减小"><Minus size={12} /></button>
                      <NumInput value={avatarSize} onNum={(v) => setAvatarSize(Math.round(v))} className="w-12 text-center text-[13px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded-lg py-0.5 outline-none focus:border-accent" />
                      <span className="text-[9px] text-brown-light/40">px</span>
                      <button onClick={() => setAvatarSize(avatarSize + 4)} className="w-7 h-7 rounded-lg bg-cream-dark/20 dark:bg-[#252220] flex items-center justify-center text-brown-light/50" title="增大"><Plus size={12} /></button>
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-brown-light/40 mb-1">聊天字号</div>
                    <div className="flex items-center gap-1">
                      <button onClick={() => setChatFontSize(chatFontSize - 1)} className="w-7 h-7 rounded-lg bg-cream-dark/20 dark:bg-[#252220] flex items-center justify-center text-brown-light/50" title="减小"><Minus size={12} /></button>
                      <NumInput value={chatFontSize} onNum={(v) => setChatFontSize(Math.round(v))} className="w-12 text-center text-[13px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded-lg py-0.5 outline-none focus:border-accent" />
                      <span className="text-[9px] text-brown-light/40">px</span>
                      <button onClick={() => setChatFontSize(chatFontSize + 1)} className="w-7 h-7 rounded-lg bg-cream-dark/20 dark:bg-[#252220] flex items-center justify-center text-brown-light/50" title="增大"><Plus size={12} /></button>
                    </div>
                  </div>
                </div>
                {/* 一键重置颜色（原配色页签唯一保留的功能，页签删掉后搬到这）：日/夜各自恢复默认 */}
                <div className="border-t border-cream-dark/10 dark:border-accent/6 pt-2">
                  <div className="text-[10px] text-brown-light/40 mb-1.5">重置自定义颜色（各页调色盘改过的都恢复默认）</div>
                  <div className="flex gap-2">
                    <button onClick={() => {
                      Object.keys(themeColors).forEach(k => setThemeColor(k, ''));
                      Object.keys(textColors).forEach(k => setTextColor(k, ''));
                      COLOR_ROWS.filter(r => r.kind === 'bubble').forEach(r => setBubbleColor(r.key as any, ''));
                      setCardBorderColorDay(DAY_BORDER_DEFAULT);
                    }} className="flex-1 py-1.5 text-[10px] text-brown-light/45 hover:text-rose-warm bg-cream-dark/15 dark:bg-[#252220] rounded-lg flex items-center justify-center gap-1">
                      <RotateCcw size={9} /> 重置白天这套
                    </button>
                    <button onClick={() => {
                      Object.keys(themeColorsNight || {}).forEach(k => setThemeColorNight(k, ''));
                      Object.keys(textColorsNight || {}).forEach(k => setTextColorNight(k, ''));
                      COLOR_ROWS.filter(r => r.kind === 'bubble').forEach(r => setBubbleColorNight(r.key as any, ''));
                      setCardBorderColorNight('');
                    }} className="flex-1 py-1.5 text-[10px] text-brown-light/45 hover:text-rose-warm bg-cream-dark/15 dark:bg-[#252220] rounded-lg flex items-center justify-center gap-1">
                      <RotateCcw size={9} /> 重置夜晚这套
                    </button>
                  </div>
                </div>
                <div className="border-t border-cream-dark/10 dark:border-accent/6 pt-2">
                  <div className="text-[10px] text-brown-light/40 mb-1.5">主屏幕快捷方式</div>
                  <input type="file" ref={pwaIconRef} accept="image/*" className="hidden" onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    const icon = await readImageScaled(file, 512);
                    setPwaIcon(icon);
                    applyPwaIdentity(pwaName, icon);
                    pwaFlash.flash();
                  }} />
                  <div className="flex items-center gap-2">
                    <button onClick={() => pwaIconRef.current?.click()} title={pwaIcon ? '更换主屏幕图标' : '上传主屏幕图标'} className="w-10 h-10 rounded-xl border border-cream-dark/30 bg-cream-dark/10 flex items-center justify-center overflow-hidden shrink-0 shadow-sm">
                      <img src={pwaIcon || '/app-icon-180.png?v=6740'} alt={pwaIcon ? '自定义主屏幕图标' : 'Lapis 默认图标'} className="w-full h-full object-cover" />
                    </button>
                    <input type="text" value={pwaName} onChange={(e) => setPwaName(e.target.value)} placeholder="名称" className="flex-1 min-w-0 text-[12px] text-brown bg-transparent border border-cream-dark/30 rounded-lg px-2 py-1 outline-none focus:border-accent" />
                    <button onClick={() => {
                      applyPwaIdentity(pwaName, pwaIcon);
                      pwaFlash.flash();
                    }} className={`px-2.5 py-1 rounded-lg bg-accent/15 text-accent text-[10px] shrink-0 ${pwaFlash.saved ? pwaFlash.savedClass : ''}`}>{pwaFlash.saved ? '已保存 ✓' : '保存'}</button>
                  </div>
                  {pwaIcon && (
                    <button onClick={() => { setPwaIcon(''); applyPwaIdentity(pwaName, ''); }} className="text-[9px] text-rose-warm/70 flex items-center gap-1 mt-1" title="恢复默认主屏幕图标"><X size={9} /> 恢复默认图标</button>
                  )}
                  <p className="mt-1.5 text-[9px] leading-relaxed text-brown-light/42">未上传时使用本站默认图；上传后，浏览器标签与下一次“添加到主屏幕”优先使用你选的图。已经添加过的旧图标需要删除后重新添加，系统才会换图。</p>
                </div>
              </div>
            )}

            {activeTab === 'opacity' && (
              <div className="space-y-4">
                {/* 三组透明度从「其他」搬来（2026-07-10 用户点名：底图和方案中间放一个透明度页签） */}
                {opacitySection('页面底纹', '白天和夜晚分别调节底图上纹理的显色', <>
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <Sun size={11} className="text-accent/50 shrink-0" />
                      <span className="text-[9px] text-brown-light/50 w-8">日间</span>
                      <input type="range" min="0" max="1000" value={watermarkDayOpacity * 100} onChange={(e) => setWatermarkDayOpacity(parseInt(e.target.value) / 100)} className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/30 dark:bg-[#252220] accent-accent" />
                      <NumInput step="10" value={Math.round(watermarkDayOpacity * 100)} onNum={(v) => setWatermarkDayOpacity(v / 100)} className="w-12 text-right text-[10px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded py-0.5 px-1 outline-none focus:border-accent" />
                      <span className="text-[9px] text-brown-light/40">%</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Moon size={11} className="text-accent/50 shrink-0" />
                      <span className="text-[9px] text-brown-light/50 w-8">夜间</span>
                      <input type="range" min="0" max="1000" value={watermarkNightOpacity * 100} onChange={(e) => setWatermarkNightOpacity(parseInt(e.target.value) / 100)} className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/30 dark:bg-[#252220] accent-accent" />
                      <NumInput step="10" value={Math.round(watermarkNightOpacity * 100)} onNum={(v) => setWatermarkNightOpacity(v / 100)} className="w-12 text-right text-[10px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded py-0.5 px-1 outline-none focus:border-accent" />
                      <span className="text-[9px] text-brown-light/40">%</span>
                    </div>
                  </div>
                </>)}
                {opacitySection('页面底图', '只模糊图片，文字、按钮和卡片始终清楚', <>
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-[9px] text-brown-light/50 w-14">整页底图</span>
                    <input aria-label="全部页面底图透明度" type="range" min="20" max="100" value={Math.round(pageBgOpacity * 100)} onChange={(e) => setPageBgOpacity(parseInt(e.target.value) / 100)} className="min-w-0 flex-1 h-1 rounded-full appearance-none bg-cream-dark/20 dark:bg-[#1f1c19] accent-accent" />
                    <NumInput step="5" value={Math.round(pageBgOpacity * 100)} onNum={(v) => setPageBgOpacity(v / 100)} className="w-12 text-right text-[10px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded py-0.5 px-1 outline-none focus:border-accent" />
                    <span className="text-[9px] text-brown-light/40">%</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div>
                      <div className="text-[9px] text-brown-light/52">选择日夜</div>
                      <div className="text-[8px] text-brown-light/30 mt-0.5">夜晚可继续跟随白天，也可单独设置</div>
                    </div>
                    <div className="theme-tabbar flex rounded-full p-0.5 shrink-0">
                      <button type="button" onClick={() => setBgMode('day')} className={`px-2 py-0.5 rounded-full text-[8px] ${bgMode === 'day' ? 'bg-accent/15 text-accent' : 'text-brown-light/35'}`}>白天</button>
                      <button type="button" onClick={() => setBgMode('night')} className={`px-2 py-0.5 rounded-full text-[8px] ${bgMode === 'night' ? 'bg-accent/15 text-accent' : 'text-brown-light/35'}`}>夜晚</button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {IMAGE_BLUR_ITEMS.map(renderImageBlurRow)}
                  </div>
                  <div className="text-[8px] text-brown-light/30 mt-1.5">整页底图透明度同时作用于主页和所有深层详情页；每张图的模糊度仍可分白天/夜晚设置。0px=原图清晰。</div>
                  {/* 背景密度加糊与每图模糊杆同屋：叠在实际使用的背景图自身模糊之上，日夜同值。 */}
                  <div className="mt-2 pt-2 border-t border-cream-dark/15 dark:border-accent/8 space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="w-14 shrink-0 truncate text-[9px] text-brown-light/50">空间主页加糊</span>
                      <input aria-label="空间主页背景加糊" type="range" min="0" max="40" value={spaceBgBlurHomePx} onChange={(e) => setSpaceBgFloor({ homePx: parseInt(e.target.value) })} className="min-w-0 flex-1 h-1 rounded-full appearance-none bg-cream-dark/20 dark:bg-[#1f1c19] accent-accent" />
                      <span className="w-8 text-right text-[9px] text-brown-light/65 font-mono">+{spaceBgBlurHomePx}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="w-14 shrink-0 truncate text-[9px] text-brown-light/50">↳ 全部详情页</span>
                      <input aria-label="全部详情页背景加糊" type="range" min="0" max="40" value={spaceBgBlurDetailPx} onChange={(e) => setSpaceBgFloor({ detailPx: parseInt(e.target.value) })} className="min-w-0 flex-1 h-1 rounded-full appearance-none bg-cream-dark/20 dark:bg-[#1f1c19] accent-accent" />
                      <span className="w-8 text-right text-[9px] text-brown-light/65 font-mono">+{spaceBgBlurDetailPx}</span>
                    </div>
                    <MiniExpl text="在每张图片自己的模糊之上，空间主页轻加糊；设置、空间和其它入口点开的全部详情页使用详情档。调0=只跟每图模糊走；两档都随方案保存。" />
                  </div>
                </>)}
                {opacitySection('页面卡片', '设置页、侧栏和信息卡的玻璃材质', <>
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="text-[9px] text-brown-light/50 w-12">普通</span>
                      <input type="range" min="0" max="100" value={Math.round(cardOpacity * 100)} onChange={(e) => setCardOpacity(parseInt(e.target.value) / 100)} className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/30 dark:bg-[#252220] accent-accent" />
                      <NumInput step="5" value={Math.round(cardOpacity * 100)} onNum={(v) => setCardOpacity(v / 100)} className="w-12 text-right text-[10px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded py-0.5 px-1 outline-none focus:border-accent" />
                      <span className="text-[9px] text-brown-light/40">%</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[9px] text-brown-light/50 w-12">图片</span>
                      <input type="range" min="0" max="100" value={Math.round(cardBgOpacity * 100)} onChange={(e) => setCardBgOpacity(parseInt(e.target.value) / 100)} className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/30 dark:bg-[#252220] accent-accent" />
                      <NumInput step="5" value={Math.round(cardBgOpacity * 100)} onNum={(v) => setCardBgOpacity(v / 100)} className="w-12 text-right text-[10px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded py-0.5 px-1 outline-none focus:border-accent" />
                      <span className="text-[9px] text-brown-light/40">%</span>
                    </div>
                    {blurRow('card', cardBlurPx)}
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-[9px] text-brown-light/35 w-12">↳ 卡片阴影</span>
                      <input aria-label="其他页面卡片阴影深浅" type="range" min="0" max="100" value={Math.round(cardShadowStrength * 100)} onChange={(e) => setShadowStrength('card', parseInt(e.target.value) / 100)} className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/20 dark:bg-[#1f1c19] accent-accent" />
                      <span className="w-12 text-right text-[10px] text-brown-light/70 font-mono">{Math.round(cardShadowStrength * 100)}%</span>
                    </div>
                    {/* 壁纸详情页磨砂卡独立两杆（字段名兼容旧存档仍是 spaceCard*）。 */}
                    <div className="flex items-center gap-2 pt-2 mt-1 border-t border-cream-dark/15 dark:border-accent/8">
                      <span className="text-[9px] text-brown-light/50 w-12">详情卡浓度</span>
                      <input aria-label="全部详情页磨砂卡浓度" type="range" min="20" max="95" value={Math.round(spaceCardMixPct * 100)} onChange={(e) => setSpaceCardFrost({ mixPct: parseInt(e.target.value) / 100 })} className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/30 dark:bg-[#252220] accent-accent" />
                      <NumInput step="5" value={Math.round(spaceCardMixPct * 100)} onNum={(v) => setSpaceCardFrost({ mixPct: v / 100 })} className="w-12 text-right text-[10px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded py-0.5 px-1 outline-none focus:border-accent" />
                      <span className="text-[9px] text-brown-light/40">%</span>
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-[9px] text-brown-light/35 w-12">↳ 详情卡模糊</span>
                      <input aria-label="全部详情页磨砂卡模糊度" type="range" min="0" max="30" value={spaceCardBlurPx ?? Math.min(30, (cardBlurPx ?? 18) + 4)} onChange={(e) => setSpaceCardFrost({ blurPx: parseInt(e.target.value) })} className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/20 dark:bg-[#1f1c19] accent-accent" />
                      <span className="w-12 text-right text-[10px] text-brown-light/70 font-mono">{spaceCardBlurPx == null ? '自动' : `${spaceCardBlurPx}px`}</span>
                      {spaceCardBlurPx != null && (
                        <button onClick={() => setSpaceCardFrost({ blurPx: null })} className="text-[9px] px-1.5 py-0.5 rounded-md text-brown-light/50 border border-cream-dark/30 dark:border-accent/15 hover:text-accent hover:border-accent/40 transition-all shrink-0" title="回到「跟着卡片模糊+4px」的自动模式">自动</button>
                      )}
                    </div>
                    <MiniExpl text="全部有壁纸的详情页共用这套磨砂卡，包括设置与空间点开的页面；浓度越低越透，模糊越高玻璃越毛，不会模糊文字。" />
                  </div>
                </>)}
                {opacitySection('聊天材质', '气泡和输入框单独调，不会影响其它页面', <>
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="text-[9px] text-brown-light/50 w-12">聊天气泡</span>
                      <input type="range" min="25" max="100" value={Math.round((bubbleAlpha ?? 0.54) * 100)} onChange={(e) => setBubbleAlpha(parseInt(e.target.value) / 100)} className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/30 dark:bg-[#252220] accent-accent" />
                      <NumInput step="5" value={Math.round((bubbleAlpha ?? 0.54) * 100)} onNum={(v) => setBubbleAlpha(v / 100)} className="w-12 text-right text-[10px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded py-0.5 px-1 outline-none focus:border-accent" />
                      <span className="text-[9px] text-brown-light/40">%</span>
                    </div>
                    {blurRow('bubble', bubbleBlurPx)}
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-[9px] text-brown-light/35 w-12">↳ 气泡阴影</span>
                      <input aria-label="聊天气泡阴影深浅" type="range" min="0" max="100" value={Math.round(bubbleShadowStrength * 100)} onChange={(e) => setShadowStrength('bubble', parseInt(e.target.value) / 100)} className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/20 dark:bg-[#1f1c19] accent-accent" />
                      <span className="w-12 text-right text-[10px] text-brown-light/70 font-mono">{Math.round(bubbleShadowStrength * 100)}%</span>
                    </div>
                    <MiniExpl text="气泡低于100%时带磨砂玻璃效果；模糊度「自动」=越透明越清透，拉动=固定模糊想多糊多糊，0=清玻璃" />
                    <div className="flex items-center gap-2 pt-1">
                      <span className="text-[9px] text-brown-light/50 w-12">输入框</span>
                      <input type="range" min="10" max="100" value={Math.round(chatInputAlpha * 100)} onChange={(e) => setChatInputAlpha(parseInt(e.target.value) / 100)} className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/30 dark:bg-[#252220] accent-accent" />
                      <NumInput step="5" value={Math.round(chatInputAlpha * 100)} onNum={(v) => setChatInputAlpha(v / 100)} className="w-12 text-right text-[10px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded py-0.5 px-1 outline-none focus:border-accent" />
                      <span className="text-[9px] text-brown-light/40">%</span>
                    </div>
                    {blurRow('input', chatInputBlurPx)}
                    <MiniExpl text="只调聊天页悬浮输入框的玻璃浓度与背景模糊；文字、加号和发送键始终保持清楚" />
                  </div>
                </>)}
                {opacitySection('系统栏', '顶部系统区与紧邻栏始终同色，并和底部 Dock 一起保存进当前方案', <>
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="text-[9px] text-brown-light/50 w-12">共同透明</span>
                      <input type="range" min="25" max="100" value={Math.round((barAlpha ?? 1) * 100)} onChange={(e) => setBarAlpha(parseInt(e.target.value) / 100)} className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/30 dark:bg-[#252220] accent-accent" />
                      <NumInput step="5" value={Math.round((barAlpha ?? 1) * 100)} onNum={(v) => setBarAlpha(v / 100)} className="w-12 text-right text-[10px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded py-0.5 px-1 outline-none focus:border-accent" />
                      <span className="text-[9px] text-brown-light/40">%</span>
                      {/* 🟢体检补漏：以前"未定制"态不可逆——拉过一次滑杆永远回不到原样，给个小钮设回 null */}
                      {barAlpha != null && (
                        <button onClick={() => (setBarAlpha as any)(null)} className="text-[9px] px-1.5 py-0.5 rounded-md text-brown-light/50 border border-cream-dark/30 dark:border-accent/15 hover:text-accent hover:border-accent/40 active:scale-95 transition-all shrink-0" title="设回「没动过滑杆」的原样状态">
                          恢复未定制
                        </button>
                      )}
                    </div>
                    {blurRow('bar', barBlurPx)}
                    <MiniExpl text="iPhone系统状态区和下面的时间条/聊天顶栏是同一个连续玻璃面：颜色、透明度、模糊度一起变化。主页、漫游、聊天、空间、设置全部共用；100%=纯色实底，低于100%=半透明磨砂。" />
                  </div>
                </>)}
                {opacitySection('App框', '首页和空间页的功能格与其文字', <>
                  <div className="flex items-center gap-2">
                    <span className="text-[9px] text-brown-light/50 w-12">玻璃格</span>
                    <input type="range" min="0" max="100" value={Math.round((tileOpacity ?? 0.68) * 100)} onChange={(e) => setTileOpacity(parseInt(e.target.value) / 100)} className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/30 dark:bg-[#252220] accent-accent" />
                    <NumInput step="5" value={Math.round((tileOpacity ?? 0.68) * 100)} onNum={(v) => setTileOpacity(v / 100)} className="w-12 text-right text-[10px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded py-0.5 px-1 outline-none focus:border-accent" />
                    <span className="text-[9px] text-brown-light/40">%</span>
                  </div>
                  {blurRow('tile', tileBlurPx)}
                  <div className="text-[10px] text-brown-light/45 mt-1">首页/空间页那些玻璃格子的底色浓度，调低=更透出底图</div>
                  <div className="flex items-center gap-2 mt-2">
                    <span className="text-[9px] text-brown-light/50 w-12">框下文字</span>
                    <input type="range" min="0" max="100" value={Math.round((tileLabelOpacity ?? 0.96) * 100)} onChange={(e) => setTileLabelOpacity(parseInt(e.target.value) / 100)} className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/30 dark:bg-[#252220] accent-accent" />
                    <NumInput step="5" value={Math.round((tileLabelOpacity ?? 0.96) * 100)} onNum={(v) => setTileLabelOpacity(v / 100)} className="w-12 text-right text-[10px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded py-0.5 px-1 outline-none focus:border-accent" />
                    <span className="text-[9px] text-brown-light/40">%</span>
                  </div>
                  <div className="text-[10px] text-brown-light/45 mt-1">首页格子下面那行小字的透明度；颜色在首页「编辑→调色→App框下文字」里改</div>
                </>)}
              </div>
            )}

            {activeTab === 'backgrounds' && (
              <div className="space-y-4">
                {/* 底图白天/夜晚两套（2026-07-11 用户点名：白天放的图不能夜晚还是这张） */}
                <div className="flex items-center gap-2">
                  <div className="flex gap-0.5 rounded-full bg-cream-dark/25 dark:bg-[#1c1a17]/60 p-0.5 shrink-0">
                    <button onClick={() => setBgMode('day')} className={`px-3 py-1 rounded-full text-[10px] font-medium transition-all ${bgMode === 'day' ? 'bg-accent/15 text-accent-dim dark:text-accent border border-accent/35' : 'text-brown-light/50 border border-transparent'}`}>白天底图</button>
                    <button onClick={() => setBgMode('night')} className={`px-3 py-1 rounded-full text-[10px] font-medium transition-all ${bgMode === 'night' ? 'bg-accent/15 text-accent-dim dark:text-accent border border-accent/35' : 'text-brown-light/50 border border-transparent'}`}>夜晚底图</button>
                  </div>
                  <div className="text-[9px] text-brown-light/35 leading-snug">
                    {bgMode === 'night' ? '夜晚默认用白天的图；这里可给夜晚换专属图，或点格子下小字设「夜晚无图」' : '短图、纵向长图都能放；保留原比例并自动缩放，传完立即生效'}
                  </div>
                </div>

                {/* 白天/夜晚各六格，三列两行。 */}
                <div>
                  <div className="text-[10px] text-brown-light/40 uppercase tracking-wider mb-2">页面背景</div>
                  <div data-testid="theme-background-grid" className="grid grid-cols-3 gap-1.5">
                    {PAGE_BG_ITEMS.map((item) => renderBgSlot(item.id, item.label))}
                  </div>
                  <div className="text-[10px] text-brown-light/45 mt-1.5">主页背景在头图下方；开屏底图在下次首次打开时显示，返回应用不会重播。</div>
                </div>

                {/* 聊天背景 + 聊天顶栏/底栏：可传图 + 调透明度（颜色在「配色」里调）。
                    聊天背景从编辑器顶部挪进这组，和其它聊天底图放一起。 */}
                <div className="space-y-2.5">
                  <div className="text-[10px] text-brown-light/40 uppercase tracking-wider">头图与聊天栏</div>
                  <div className="flex items-center gap-2.5">
                    <div className="w-12 shrink-0">{renderBgSlot('home-banner', '首页头图')}</div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[11px] text-brown">首页头图</div>
                      <div className="text-[9px] text-brown-light/35">首页头像后面的图片，白天与夜晚可分别设置</div>
                    </div>
                  </div>
                  {renderBarRow('chat-bar-top', '聊天顶栏', '聊天页顶部那条栏（颜色在「配色」里调）', chatTopBarOpacity ?? 1, (v) => setChatBarOpacity('top', v))}
                  {renderBarRow('chat-bar-bottom', '聊天底栏', '聊天输入区那条栏（颜色在「配色」里调）', chatBottomBarOpacity ?? 1, (v) => setChatBarOpacity('bottom', v))}
                </div>

                {/* UI栏 dock：可传图 + 调透明度 + 顶部时间条传图 */}
                <div className="space-y-2.5">
                  <div className="text-[10px] text-brown-light/40 uppercase tracking-wider">UI栏</div>
                  {renderBarRow('bar-bottom', 'UI栏 dock', '底部悬浮导航胶囊（颜色在「配色」里调）', dockOpacity ?? 0.66, setDockOpacity)}
                  <div className="flex items-center gap-2.5">
                    <div className="w-12 shrink-0">{renderBgSlot('bar-top', '')}</div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[11px] text-brown">顶部时间条</div>
                      <div className="text-[9px] text-brown-light/35">最顶上那条时间/天数横条的背景图（颜色在「配色」里调）</div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="border-t border-cream-dark/15 dark:border-accent/6 pt-3">
              {!resetConfirm ? (
                <button onClick={() => setResetConfirm(true)} className="w-full py-2 bg-rose-warm/8 hover:bg-rose-warm/12 text-rose-warm rounded-xl text-[11px] font-medium transition-colors flex items-center justify-center gap-1.5">
                  <RotateCcw size={11} /> 恢复所有主题为默认
                </button>
              ) : (
                <div className="flex gap-3">
                  <button onClick={() => setResetConfirm(false)} className="flex-1 py-2 rounded-xl text-[11px] text-brown-light/50 border border-cream-dark/30 dark:border-accent/15">取消</button>
                  {/* 五九〇批·用户点名：出厂默认=「澄澜水镜」——resetThemeToDefaults 已整套恢复薄荷
                      （配色/气泡/材质/内置壁纸，正本 utils/mintFrostDefaults.ts），字号/头像也一并归位，
                      不再额外叠经典默认（旧写法会叠出"经典配色+薄荷壁纸"的混搭）。
                      老暖棕观感没删：方案列表里的「经典默认·0714存档」一键可回。 */}
                  <button onClick={() => { resetThemeToDefaults(); setResetConfirm(false); }} className="flex-1 py-2 rounded-xl text-[11px] font-medium bg-rose-warm text-white">确认恢复</button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {pickerTarget && (
        <ColorPicker
          color={getPickerColor()}
          onChange={handlePickerChange}
          onClose={() => setPickerTarget(null)}
          label={getPickerLabel()}
        />
      )}
    </div>
  );
}

// 「生图服务」：聊天里点"画图"用哪个接口。改成从已配置的「API连接」里选通道→再选模型(不再手填地址密钥)。
function ImageServiceCard({ embedded = false }: { embedded?: boolean }) {
  const imageService = useAppStore((s) => s.imageService);
  const setImageService = useAppStore((s) => s.setImageService);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const subscriptionService = useAppStore((s) => s.subscriptionService);
  const [models, setModels] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [showPick, setShowPick] = useState(false);
  const [showModelPick, setShowModelPick] = useState(false);
  const hasSub = !!(subscriptionService?.baseUrl && subscriptionService?.apiKey);
  // 订阅·桥接(GPT/Claude 命令行)没有生图接口，选了也画不出来——这里只列中转站 API 通道。
  const connOptions = apiConnections
    .filter((c) => !(c.kind === 'subscription' || isBridgeUrl(c.baseUrl)))
    .map((c) => ({ id: c.id, name: `API · ${platformTag(c.model) ? `${platformTag(c.model)}  ` : ''}${c.name}` }));
  const connOf = (id: string) => id === 'sub'
    ? (hasSub ? { baseUrl: subscriptionService.baseUrl, apiKey: subscriptionService.apiKey } : null)
    : (apiConnections.find((c) => c.id === id) || null);
  // 之前版本允许选订阅桥接当生图通道(实际不能生图)——老配置若还指着桥接，给出明确提醒。
  const pickedBridge = imageService.connectionId === 'sub' || isBridgeUrl(imageService.baseUrl);
  // 选通道→存下该通道的 baseUrl/apiKey→自动拉模型弹选择器
  const fetchModelsFor = async (baseUrl: string, apiKey: string) => {
    if (!baseUrl || !apiKey) return;
    setLoading(true);
    try {
      const r = await fetch('/api/relay-models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ baseUrl, apiKey }) });
      const d = await r.json().catch(() => ({}));
      const all: string[] = Array.isArray(d?.models) ? d.models : [];
      const img = all.filter((m) => /image|dall|flux|draw|绘|imagen|seedream|qwen-image/i.test(m));
      setModels(img.length ? img : all); // 优先像生图的模型，没有就全列
    } catch { setModels([]); } finally { setLoading(false); setShowModelPick(true); }
  };
  const pickChannel = (id: string) => {
    const pc = connOf(id);
    if (!pc) return;
    setImageService({ connectionId: id, baseUrl: pc.baseUrl, apiKey: pc.apiKey, model: '' });
    fetchModelsFor(pc.baseUrl, pc.apiKey);
  };
  const effConnName = connOptions.find((o) => o.id === imageService.connectionId)?.name
    || (imageService.baseUrl ? '已配置' : '未选通道');
  // 收纳（2026-07-10 设置页整理）：默认只显示一行"生图服务 · 当前通道"，点开才见说明和选择器。
  const [expanded, setExpanded] = useState(false);

  const innerCls = embedded ? '' : 'page-card';
  const innerStyle = embedded ? undefined : { borderRadius: '2rem 1rem 1rem 2rem' };
  if (!expanded) {
    return (
      <button onClick={() => setExpanded(true)} className={`${innerCls} w-full flex items-center gap-2 active:scale-[0.99] transition-transform`} style={innerStyle}>
        <Paintbrush size={14} className="text-lavender/60 shrink-0" />
        <span className="text-[12px] text-brown text-left">生图服务</span>
        <span className="text-[10px] text-brown-light/40 flex-1 text-right truncate">{effConnName}{imageService.model ? ` · ${imageService.model}` : ''}</span>
        <span className="text-brown-light/35 text-[11px] shrink-0">展开 ⌄</span>
      </button>
    );
  }
  return (
    <div className={`${innerCls} space-y-2.5`} style={innerStyle}>
      <div className="flex items-center gap-2">
        <Paintbrush size={14} className="text-lavender/60" />
        <span className="text-[12px] text-brown flex-1">生图服务</span>
        <button onClick={() => setExpanded(false)} className="text-[11px] text-brown-light/45">收起 ⌃</button>
      </div>
      <MiniExpl text="从你已配置的「API连接」里选一条能生图的中转站通道，再选模型。订阅·桥接（GPT/Claude 命令行）不能生图，所以不在列表里。生图与聊天通道互不影响：配好后任何聊天通道都能画。" />
      {pickedBridge && (
        <div className="text-[10px] text-rose-warm/85 leading-relaxed">当前选的是订阅·桥接通道，它画不出图——请重新选一条中转站 API 通道。</div>
      )}
      {/* 选通道（复用已配置连接）→ 选完自动弹生图模型选择；模型直接显示在这一行，不再单独一个模型按钮 */}
      <button onClick={() => setShowPick(true)} className="w-full flex items-center justify-between bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[12px] text-brown border border-cream-dark/20 dark:border-accent/10">
        <span className="truncate">{effConnName}{imageService.model ? ` · ${imageService.model}` : ''}</span>
        <span className="text-brown-light/35 text-[11px] shrink-0">{loading ? '拉取中…' : '选择 ›'}</span>
      </button>
      <RolePickerModal open={showPick} onClose={() => setShowPick(false)} title="选生图通道"
        options={connOptions.length ? connOptions : [{ id: '', name: '先去上面「API连接」加一条' }]}
        value={imageService.connectionId || ''} onSelect={pickChannel} noAvatar />
      <RolePickerModal open={showModelPick} onClose={() => setShowModelPick(false)} title="选生图模型"
        options={modelPickOptions(models.length ? models : (imageService.model ? [imageService.model] : []))}
        value={imageService.model} onSelect={(m) => setImageService({ model: m })} noAvatar />
    </div>
  );
}

// 「角色语音 TTS」：声音线路与角色/聊天通道解耦。可存多条 OpenAI兼容/ElevenLabs 线路，角色再单独选择。
function TtsCard() {
  const ttsEnabled = useAppStore((s) => s.ttsEnabled);
  const ttsApiKey = useAppStore((s) => s.ttsApiKey);
  const ttsVoice = useAppStore((s) => s.ttsVoice);
  const ttsSpeed = useAppStore((s) => s.ttsSpeed);
  const rawProfiles = useAppStore((s) => s.ttsProfiles);
  const ttsProfileId = useAppStore((s) => s.ttsProfileId);
  const setTts = useAppStore((s) => s.setTts);
  const [expanded, setExpanded] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState('');
  const profiles = useMemo(() => effectiveTtsProfiles({ ttsApiKey, ttsVoice, ttsProfiles: rawProfiles, ttsProfileId }), [ttsApiKey, ttsVoice, rawProfiles, ttsProfileId]);
  const activeProfile = useMemo(() => selectedTtsProfile({ ttsApiKey, ttsVoice, ttsProfiles: rawProfiles, ttsProfileId }), [ttsApiKey, ttsVoice, rawProfiles, ttsProfileId]);

  const saveProfiles = (next: TtsProfile[], activeId = activeProfile.id) => {
    const kept = next.slice(0, 12);
    setTts({ ttsProfiles: kept, ttsProfileId: kept.some((item) => item.id === activeId) ? activeId : (kept[0]?.id || '') });
  };
  const updateProfile = (patch: Partial<TtsProfile>) => {
    const base = rawProfiles.length ? rawProfiles : profiles;
    saveProfiles(base.map((item) => item.id === activeProfile.id ? { ...item, ...patch } : item), activeProfile.id);
  };
  const switchProvider = (provider: TtsProviderKind) => {
    const defaults = createTtsProfile(provider);
    updateProfile({ provider, baseUrl: defaults.baseUrl, model: defaults.model, voice: defaults.voice, apiKey: '', name: defaults.name });
  };
  const addProfile = (provider: TtsProviderKind) => {
    const profile = createTtsProfile(provider, Date.now() + profiles.length);
    saveProfiles([...(rawProfiles.length ? rawProfiles : profiles), profile], profile.id);
    setTestMsg('');
  };
  const removeProfile = () => {
    if (profiles.length <= 1) return;
    saveProfiles(profiles.filter((item) => item.id !== activeProfile.id));
    setTestMsg('');
  };
  const doTest = async () => {
    setTesting(true); setTestMsg('');
    try {
      const result = await ttsPreview(activeProfile, ttsSpeed);
      setTestMsg(result.ok ? '✓ 听到了就是通了' : (result.msg || '暂未播放'));
    } catch (e: any) { setTestMsg(`网络出错：${e?.message || e}`); } finally { setTesting(false); }
  };
  if (!expanded) {
    return (
      <button onClick={() => setExpanded(true)} className="w-full flex items-center gap-2 active:scale-[0.99] transition-transform">
        <Volume2 size={14} className="text-sky/60 shrink-0" />
        <span className="text-[12px] text-brown text-left">角色语音</span>
        <span className="text-[10px] text-brown-light/40 flex-1 text-right truncate">{ttsEnabled ? (activeProfile.apiKey ? `已开 · ${activeProfile.name}` : '已开·缺密钥') : '关'}</span>
        <span className="text-brown-light/35 text-[11px] shrink-0">展开 ⌄</span>
      </button>
    );
  }
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <Volume2 size={14} className="text-sky/60" />
        <span className="text-[12px] text-brown flex-1">角色语音（TTS）</span>
        <button onClick={() => setExpanded(false)} className="text-[11px] text-brown-light/45">收起 ⌃</button>
      </div>
      <MiniExpl text="角色声音现在和聊天通道、角色记忆完全分开。这里可保存多条**声音线路**：硅基流动、任意 OpenAI 兼容 TTS，或 ElevenLabs；再到「角色→编辑→角色声音」给每个角色选线路和音色 ID。自制/克隆音色先在对应服务商完成，再把 voice ID 粘进来。只有你点播放才合成计费；相同文字、线路、模型、音色和语速会在这台设备持久复用。API Key 不进 git，每日服务器快照会递归脱敏。" />
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-brown">启用</span>
        <ToggleSwitch
          checked={ttsEnabled}
          onCheckedChange={(checked) => setTts({ ttsEnabled: checked })}
          label="启用角色语音"
          size="compact"
        />
      </div>
      {/* 1106：这是全局默认开关；角色里单独设为「开」的角色不受它约束，点播放仍会合成并按线路计费。 */}
      <p className="text-[10px] leading-relaxed text-brown-light/45">这是全局默认；在「角色→编辑→角色声音」里单独设为「开」的角色即使这里关着也会合成并计费，设为「关」的角色永远不念。</p>
      <div className="rounded-2xl border border-cream-dark/20 dark:border-accent/10 p-2.5 space-y-2.5 bg-white/55 dark:bg-[#1c1a17]/55">
        <div className="flex items-center gap-2">
          <select value={activeProfile.id} onChange={(e) => setTts({ ttsProfileId: e.target.value })} className="min-w-0 flex-1 bg-white dark:bg-[#1c1a17] rounded-xl px-2.5 py-2 text-[11px] text-brown border border-cream-dark/20 dark:border-accent/10">
            {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name} · {profileProviderLabel(profile.provider)}</option>)}
          </select>
          <button type="button" onClick={removeProfile} disabled={profiles.length <= 1} title="删除当前线路" className="w-8 h-8 rounded-xl grid place-items-center text-rose-warm/70 bg-rose-warm/5 disabled:opacity-25"><Trash2 size={12} /></button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="text-[10px] text-brown-light/40 self-center mr-0.5">新增</span>
          {TTS_PROVIDER_OPTIONS.map((option) => <button type="button" key={option.id} onClick={() => addProfile(option.id)} disabled={profiles.length >= 12} className="px-2 py-1 rounded-lg text-[10px] bg-accent/8 border border-accent/15 text-accent-dim disabled:opacity-30"><Plus size={9} className="inline mr-0.5" />{option.id === 'siliconflow' ? '硅基' : option.id === 'elevenlabs' ? 'ElevenLabs' : '兼容接口'}</button>)}
        </div>
        <input value={activeProfile.name} onChange={(e) => updateProfile({ name: e.target.value })} placeholder="线路名称，例如：name专用克隆音色" className="w-full bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[12px] text-brown border border-cream-dark/20 dark:border-accent/10 placeholder:text-brown-light/30" />
        <select value={activeProfile.provider} onChange={(e) => switchProvider(e.target.value as TtsProviderKind)} className="w-full bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[12px] text-brown border border-cream-dark/20 dark:border-accent/10">
          {TTS_PROVIDER_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.name} · {option.hint}</option>)}
        </select>
        <input value={activeProfile.baseUrl} onChange={(e) => updateProfile({ baseUrl: e.target.value.trim() })} placeholder="服务地址，如 https://api.example.com/v1" autoCapitalize="none" spellCheck={false} className="w-full font-mono bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[11px] text-brown border border-cream-dark/20 dark:border-accent/10 placeholder:text-brown-light/30" />
        <input type="password" value={activeProfile.apiKey} onChange={(e) => updateProfile({ apiKey: e.target.value.trim() })} placeholder="这条线路的 API 密钥（设置档保存，git 快照脱敏）" autoCapitalize="none" spellCheck={false} className="w-full font-mono bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[11px] text-brown border border-cream-dark/20 dark:border-accent/10 placeholder:text-brown-light/30" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input value={activeProfile.model} onChange={(e) => updateProfile({ model: e.target.value.trim() })} placeholder="模型 ID" autoCapitalize="none" spellCheck={false} className="w-full font-mono bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[11px] text-brown border border-cream-dark/20 dark:border-accent/10 placeholder:text-brown-light/30" />
          <input value={activeProfile.voice} onChange={(e) => updateProfile({ voice: e.target.value.trim() })} placeholder={activeProfile.provider === 'elevenlabs' ? '预置音色 ID，也可粘贴克隆 voice_id' : '默认音色 / voice ID'} autoCapitalize="none" spellCheck={false} className="w-full font-mono bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[11px] text-brown border border-cream-dark/20 dark:border-accent/10 placeholder:text-brown-light/30" />
        </div>
        {activeProfile.provider === 'siliconflow' && <div className="flex flex-wrap gap-1.5">
          {TTS_VOICES.map((v) => <button type="button" key={v.id} onClick={() => updateProfile({ voice: v.id })} className={`px-2 py-1 rounded-lg text-[10px] transition-all ${activeProfile.voice === v.id ? 'bg-accent/15 border border-accent/35 text-accent-dim' : 'bg-cream-dark/10 dark:bg-[#252220] text-brown-light/60 border border-transparent'}`}>{v.name}</button>)}
        </div>}
        {activeProfile.provider === 'elevenlabs' && <a href="https://elevenlabs.io/app/voice-library" target="_blank" rel="noreferrer" className="inline-flex text-[11px] text-accent-dim underline underline-offset-4">选择预置音色或自己的音色 ↗</a>}
      </div>
      <div className="flex items-center gap-1.5">
        <span className="text-[10px] text-brown-light/40 shrink-0">语速</span>
        <input type="range" min="50" max="200" value={Math.round((ttsSpeed || 1) * 100)} onChange={(e) => setTts({ ttsSpeed: parseInt(e.target.value) / 100 })} className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/30 dark:bg-[#252220] accent-accent" />
        <span className="text-[10px] text-brown-light/40 w-9 text-right tabular-nums">{(ttsSpeed || 1).toFixed(2)}x</span>
      </div>
      <div className="flex items-center gap-2">
        <button onClick={doTest} disabled={testing || !activeProfile.apiKey || !activeProfile.voice || !activeProfile.model || !activeProfile.baseUrl} className="px-3 py-1.5 rounded-xl text-[11px] bg-accent/12 text-accent-dim border border-accent/25 disabled:opacity-40">
          {testing ? '合成中…' : '试听一句'}
        </button>
        {testMsg && <span className={`text-[10px] ${testMsg.startsWith('✓') ? 'text-mint' : 'text-rose-warm/85'}`}>{testMsg}</span>}
      </div>
    </div>
  );
}

// 「系统AI」：后台干活(生成摘要等)用哪条通道。空=自动(优先订阅连接/桥接GPT)；也可手动指定一条连接。
function SystemAiCard({ embedded = false }: { embedded?: boolean }) {
  const apiConnections = useAppStore((s) => s.apiConnections);
  const subscriptionService = useAppStore((s) => s.subscriptionService);
  const systemAiConnectionId = useAppStore((s) => s.systemAiConnectionId);
  const systemAiModel = useAppStore((s) => s.systemAiModel);
  const systemAiFallbackConnectionId = useAppStore((s) => s.systemAiFallbackConnectionId);
  const systemAiFallbackModel = useAppStore((s) => s.systemAiFallbackModel);
  const systemAiPatienceSec = useAppStore((s) => s.systemAiPatienceSec); // 四〇七〇批：主通道耐心（秒）
  const setSystemAi = useAppStore((s) => s.setSystemAi);
  const smartAssist = useAppStore((s) => s.smartAssist);
  const setSmartAssist = useAppStore((s) => s.setSmartAssist);
  // 系统AI健康状态（第九十六批）：主通道失灵/正在用保底 → 这里亮出来
  const sysAiDown = useSysAiHealth((s) => s.primaryDown);
  const sysAiDownSince = useSysAiHealth((s) => s.downSince);
  const sysAiEvent = useSysAiHealth((s) => s.lastEvent);
  // 一九一〇批·后台通道透明账：平时也看得见主通道干得怎么样、保底顶了几次（以前只在判死时亮红条）
  const sysAiLedger = useSysAiHealth((s) => s.ledger);
  const sysAiIncidents = useSysAiHealth((s) => s.incidents);
  const [expanded, setExpanded] = useState(false);
  const [showPick, setShowPick] = useState(false);
  const [showModelPick, setShowModelPick] = useState(false);
  const [showFbPick, setShowFbPick] = useState(false);
  const [showFbModelPick, setShowFbModelPick] = useState(false);
  const [testing, setTesting] = useState<'' | 'primary' | 'fallback'>(''); // 一〇五批：通道自检按钮
  const [testResult, setTestResult] = useState('');
  const [qline, setQline] = useState<number | null>(null); // 一一一批：额度让路线（服务器存）
  const [gptQline, setGptQline] = useState<number | null>(null); // 五四五批：GPT官方7天额度让路线（与Claude分开存）
  const [masterCut, setMasterCutUi] = useState(false); // 一五六批：统一总闸（服务器存，默认关）
  useEffect(() => {
    if (!expanded || (qline !== null && gptQline !== null)) return;
    fetch('/api/quota-line').then((r) => r.json()).then((d) => {
      setQline(Number(d?.claudePct ?? d?.pct) || 25);
      setGptQline(Number(d?.gptPct) || 25);
      setMasterCutUi(d?.masterCut === true);
    }).catch(() => { setQline(25); setGptQline(25); });
  }, [expanded, qline, gptQline]);
  // S1配套：POST /api/quota-line 服务器已挂查岗密钥门禁——请求带 ?key=（与体检页"接入密钥"同一把，
  // 就是本文件的 peekKeyQ）；密钥为空时不发请求，就地提示去填。
  const [qlineNote, setQlineNote] = useState('');
  const saveQline = (p: number) => {
    const q = peekKeyQ();
    if (!q) { setQlineNote('要先在 系统体检 页填一次接入密钥才能用这个功能'); return; }
    setQlineNote('');
    setQline(p);
    fetch(`/api/quota-line?${q}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ claudePct: p }) }).catch(() => {});
  };
  const saveGptQline = (p: number) => {
    const q = peekKeyQ();
    if (!q) { setQlineNote('要先在 系统体检 页填一次接入密钥才能用这个功能'); return; }
    setQlineNote('');
    setGptQline(p);
    fetch(`/api/quota-line?${q}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ gptPct: p }) }).catch(() => {});
  };
  const saveMasterCut = (on: boolean) => {
    const q = peekKeyQ();
    if (!q) { setQlineNote('要先在 系统体检 页填一次接入密钥才能用这个功能'); return; }
    setQlineNote('');
    setMasterCutUi(on);
    fetch(`/api/quota-line?${q}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ masterCut: on }) }).catch(() => {});
  };
  const [models, setModels] = useState<string[]>([]);
  const [modelOwners, setModelOwners] = useState<Record<string, string>>({});
  const [loadingModels, setLoadingModels] = useState(false);
  const hasSub = !!(subscriptionService?.baseUrl && subscriptionService?.apiKey);
  const connOptions = [
    { id: '', name: '自动（优先订阅 · 桥接GPT）' },
    ...(hasSub ? [{ id: 'sub', name: '订阅 · 桥接服务(GPT/Gemini)' }] : []),
    // 定稿v2（2026-07-12）：[平台]方括号在前+两空格：订阅 · [OpenAI]  gpt-5.5
    // 二六〇批·探子P1：Claude官方连接从入口就不给选(选了也会被解析层护栏拦成没配——杂活不烧5小时聊天额度)
    ...apiConnections
      .filter((c) => !(/:8787(\/|$)/.test(c.baseUrl || '') && isClaudeOfficialModelId(c.model)))
      .map((c) => ({ id: c.id, name: `${(c.kind === 'subscription' || /:8787(\/|$)/.test(c.baseUrl || '')) ? '订阅' : 'API'} · ${platformTag(c.model) ? `${platformTag(c.model)}  ` : ''}${c.name}` })),
  ];
  // 按通道id解析出 baseUrl/apiKey（用于拉取模型）
  const connOf = (id: string) => id === 'sub'
    ? (hasSub ? { baseUrl: subscriptionService.baseUrl, apiKey: subscriptionService.apiKey } : null)
    : (apiConnections.find((c) => c.id === id) || null);
  // 选完通道自动接着拉模型、弹模型选择器 → 一个选择器走完通道+模型
  const fetchModelsFor = async (id: string) => {
    const pc = connOf(id);
    if (!pc?.baseUrl || !pc?.apiKey) return;
    setLoadingModels(true);
    try {
      const r = await fetch('/api/relay-models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ baseUrl: pc.baseUrl, apiKey: pc.apiKey }) });
      const d = await r.json().catch(() => ({}));
      setModels(Array.isArray(d?.models) ? d.models : []);
      setModelOwners(d?.owners && typeof d.owners === 'object' ? d.owners : {}); // 桥接模型的平台归属，选择器里标出来
    } catch { setModels([]); setModelOwners({}); } finally { setLoadingModels(false); setShowModelPick(true); }
  };
  // 二一三批补·用户0718"选了配置好的通道还逼我从一堆模型里再选一遍"：连接里本来就配了模型，选完通道
  // 默认就用它（override=''=通道自带），不再强制弹模型列表——这也是"DeepSeek当系统AI不通"的暗坑：
  // 被逼重选时点了别家模型名(如gpt-5.5)，带给DeepSeek必被拒，而聊天走角色自己存的模型所以没事。
  // 想换模型点下面的「换模型›」。'sub'(订阅桥接)没有自带模型，仍自动弹选择器。
  const pickChannel = (id: string) => { setSystemAi({ systemAiConnectionId: id, systemAiModel: '' }); if (id === 'sub') fetchModelsFor(id); };
  // 保底通道：拉模型复用同一套，只是弹的是保底的模型选择器
  const fetchFbModelsFor = async (id: string) => {
    const pc = connOf(id);
    if (!pc?.baseUrl || !pc?.apiKey) return;
    setLoadingModels(true);
    try {
      const r = await fetch('/api/relay-models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ baseUrl: pc.baseUrl, apiKey: pc.apiKey }) });
      const d = await r.json().catch(() => ({}));
      setModels(Array.isArray(d?.models) ? d.models : []);
      setModelOwners(d?.owners && typeof d.owners === 'object' ? d.owners : {});
    } catch { setModels([]); setModelOwners({}); } finally { setLoadingModels(false); setShowFbModelPick(true); }
  };
  const pickFbChannel = (id: string) => { setSystemAi({ systemAiFallbackConnectionId: id, systemAiFallbackModel: '' }); if (id === 'sub') fetchFbModelsFor(id); }; // 同上：默认用通道自带模型，不强制重选
  const fbConnOptions = [{ id: '', name: '不设保底' }, ...connOptions.filter((o) => o.id !== '')];
  const fbChosenName = fbConnOptions.find((o) => o.id === systemAiFallbackConnectionId)?.name || '不设保底';
  const chosen = apiConnections.find((c) => c.id === systemAiConnectionId);
  const autoConn = apiConnections.find((c) => c.kind === 'subscription' || /:8787(\/|$)/.test(c.baseUrl || ''));
  const effName = systemAiConnectionId === 'sub' ? '订阅 · 桥接服务' : (chosen ? chosen.name : (autoConn ? `自动 · ${autoConn.name}` : '无可用通道'));
  // embedded：作为「API 连接」合并卡的下半部分时，不再套整张 page-card(避免卡中卡)，改用轻底色。
  const innerCls = embedded ? 'bg-cream-dark/10 dark:bg-[#252220] rounded-xl' : 'page-card';
  const innerStyle = embedded ? undefined : { borderRadius: '1.75rem 0.75rem 1.75rem 0.75rem' };

  return (
    <div className="space-y-3">
      <div className="text-[10px] text-brown-light/35 uppercase tracking-[0.12em] flex items-center gap-1.5">
        <Brain size={10} className="text-accent/40" />
        系统AI
        {expanded && <button onClick={() => setExpanded(false)} className="ml-auto normal-case tracking-normal text-[11px] text-brown-light/45">收起 ⌃</button>}
      </div>
      {!expanded ? (
        <button onClick={() => setExpanded(true)} className={`${innerCls} w-full flex items-center gap-3 active:scale-[0.99] transition-transform`} style={innerStyle}>
          <div className="min-w-0 flex-1 text-left">
            <div className="text-[12px] text-brown-light/55 truncate">当前：{effName}</div>
          </div>
          <span className="text-brown-light/35 text-[11px] shrink-0">展开 ⌄</span>
        </button>
      ) : (
        <div className={`${innerCls} space-y-2.5 ${embedded ? 'p-3' : ''}`} style={innerStyle}>
          {/* 只有一个选择器：点它选通道→(非自动)自动接着弹模型。按钮上直接显示 通道 · 模型。 */}
          <button
            onClick={() => setShowPick(true)}
            className="w-full flex items-center justify-between bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[13px] text-brown border border-cream-dark/20 dark:border-accent/10 active:scale-[0.99] transition"
          >
            <span className="truncate">
              {connOptions.find((o) => o.id === systemAiConnectionId)?.name || '自动（优先订阅通道）'}
              {systemAiConnectionId && <span className="text-brown-light/45"> · {systemAiModel || (systemAiConnectionId === 'sub' ? '还没选模型' : `${chosen?.model || '通道自带'}（自带）`)}</span>}
            </span>
            <span className="text-brown-light/35 text-[11px] shrink-0">{loadingModels ? '拉取模型…' : '选择 ›'}</span>
          </button>
          {systemAiConnectionId && systemAiConnectionId !== 'sub' && (
            <button onClick={() => void fetchModelsFor(systemAiConnectionId)} className="text-[10.5px] text-accent/75">
              换模型 ›（不换=用通道里配好的那个）
            </button>
          )}
          <RolePickerModal open={showPick} onClose={() => setShowPick(false)} title="系统AI用哪条通道" options={connOptions} value={systemAiConnectionId} onSelect={pickChannel} noAvatar />
          <RolePickerModal open={showModelPick} onClose={() => setShowModelPick(false)} title="系统AI用哪个模型"
            options={[{ id: '', name: '默认模型（用通道自带）' }, ...modelPickOptions(models.map((m) => ({ id: m, owner: modelOwners[m] })))]}
            value={systemAiModel} onSelect={(m) => setSystemAi({ systemAiModel: m })} noAvatar />
          <MiniExpl text="后台干活(生成摘要/整理记忆/语义哨兵等)用这里选的通道+模型。选好通道默认就用它配好的模型（不再逼你重选）；想换点「换模型」。建议选一条能用的 GPT / 中转站通道，不选容易卡。" />
          {/* 保底通道（第九十六批）：系统AI失灵时顶上；切换会在顶部横幅+这里亮出来，绝不静默换人 */}
          <button
            onClick={() => setShowFbPick(true)}
            className="w-full flex items-center justify-between bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[13px] text-brown border border-cream-dark/20 dark:border-accent/10 active:scale-[0.99] transition"
          >
            <span className="truncate">
              <span className="text-brown-light/50">保底：</span>{fbChosenName}
              {systemAiFallbackConnectionId && <span className="text-brown-light/45"> · {systemAiFallbackModel || (systemAiFallbackConnectionId === 'sub' ? '还没选模型' : `${apiConnections.find((c) => c.id === systemAiFallbackConnectionId)?.model || '通道自带'}（自带）`)}</span>}
            </span>
            <span className="text-brown-light/35 text-[11px] shrink-0">选择 ›</span>
          </button>
          {systemAiFallbackConnectionId && systemAiFallbackConnectionId !== 'sub' && (
            <button onClick={() => void fetchFbModelsFor(systemAiFallbackConnectionId)} className="text-[10.5px] text-accent/75">
              换保底模型 ›（不换=用通道里配好的那个）
            </button>
          )}
          <RolePickerModal open={showFbPick} onClose={() => setShowFbPick(false)} title="保底通道（系统AI失灵时顶上）" options={fbConnOptions} value={systemAiFallbackConnectionId} onSelect={pickFbChannel} noAvatar />
          <RolePickerModal open={showFbModelPick} onClose={() => setShowFbModelPick(false)} title="保底用哪个模型"
            options={[{ id: '', name: '默认模型（用通道自带）' }, ...modelPickOptions(models.map((m) => ({ id: m, owner: modelOwners[m] })))]}
            value={systemAiFallbackModel} onSelect={(m) => setSystemAi({ systemAiFallbackModel: m })} noAvatar />
          <MiniExpl text="保底=上面的系统AI没响应时自动顶上的备胎（建议选免费/便宜的模型）。切到保底时顶部会亮一条提示，设置里也能看到，不会不声不响换人。" />
          {/* 四〇七〇批·代完一三四一遗产·用户0812"免费模型只是慢，别动不动切保底"：主通道耐心可调 */}
          <div className="pt-1 space-y-1.5">
            <div className="text-[10.5px] text-brown-light/65">主通道最多等：<span className="text-accent">{systemAiPatienceSec ? `${systemAiPatienceSec}秒` : '自动（中转站75秒 · 订阅桥接90秒）'}</span></div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {[0, 60, 120, 180, 300].map((sec) => (
                <button key={sec} onClick={() => setSystemAi({ systemAiPatienceSec: sec })}
                  className={`px-2.5 py-1 rounded-lg text-[10.5px] border transition ${systemAiPatienceSec === sec ? 'bg-accent/15 text-accent border-accent/30' : 'bg-cream-dark/10 dark:bg-white/[0.05] text-brown-light/60 border-transparent'}`}>
                  {sec === 0 ? '自动' : `${sec}秒`}
                </button>
              ))}
            </div>
            <MiniExpl text="免费/便宜的模型常要排队，慢不等于坏。这个时限内没回话才算一次没接上，而且要连续两次没接上才会临时切保底（90秒后自动回来先试主通道）；推荐：免费模型选 120 秒。" />
          </div>
          {/* 一〇五批·用户点名"保底怎么用不了"：一键试通道——发一条极小的测试请求，通不通、死在哪，当场白话告诉你 */}
          <div className="flex items-center gap-2 flex-wrap">
            {(['primary', 'fallback'] as const).map((w) => (
              <button
                key={w}
                disabled={!!testing}
                onClick={async () => { setTesting(w); setTestResult(''); const r = await sysAiTestChannel(w).catch((e: any) => `✗ ${String(e?.message || e).slice(0, 120)}`); setTestResult(`${w === 'primary' ? '主通道' : '保底'}：${r}`); setTesting(''); }}
                className="px-2.5 py-1 rounded-lg text-[10.5px] bg-cream-dark/12 dark:bg-white/[0.05] text-brown-light/70 disabled:opacity-40"
              >
                {testing === w ? '试着…' : (w === 'primary' ? '试一下主通道' : '试一下保底')}
              </button>
            ))}
          </div>
          {testResult && <div className={`text-[10.5px] leading-relaxed ${testResult.includes('✓') ? 'text-mint' : 'text-rose-warm/90'}`}>{testResult}</div>}
          {sysAiDown && (
            <div className="text-[11px] text-rose-warm/90 bg-rose-warm/8 border border-rose-warm/25 rounded-xl px-3 py-2 leading-relaxed">
              ⚠️ 系统AI当前不可用{sysAiEvent?.kind === 'fallback' ? `，正在用保底「${sysAiEvent.detail}」顶着` : '，且没配可用的保底通道——摘要/哨兵/只读巡检等技术后台功能先歇着'}。
            </div>
          )}
          {sysAiLedger.length > 0 && (() => {
            // 一九一〇批·透明账汇总行：让"切没切保底"平时就有账可查，不是只在出事时冒红条。
            const pOkList = sysAiLedger.filter((r) => r.via === 'primary' && r.ok);
            const fbOk = sysAiLedger.filter((r) => r.via === 'fallback' && r.ok).length;
            const bothDead = sysAiLedger.filter((r) => r.via === 'fallback' && !r.ok).length;
            const avgS = pOkList.length ? (pOkList.reduce((a, r) => a + r.ms, 0) / pOkList.length / 1000) : 0;
            const coolLeft = sysAiDown ? Math.max(0, Math.ceil((SYS_AI_PRIMARY_COOLDOWN_MS - (Date.now() - sysAiDownSince)) / 1000)) : 0;
            return (
              <div className="text-[10.5px] text-brown-light/55 leading-relaxed">
                后台通道账（本次打开以来，近{SYS_AI_LEDGER_CAP}单）：主通道 {pOkList.length} 次成功{pOkList.length ? `（平均 ${avgS < 10 ? avgS.toFixed(1) : Math.round(avgS)} 秒）` : ''}
                {fbOk ? ` · 保底顶了 ${fbOk} 次` : ' · 保底没用上'}
                {bothDead ? ` · 两条都没接住 ${bothDead} 次` : ''}
                {coolLeft > 0 ? ` · 主通道冷却中（约剩 ${coolLeft} 秒）` : ''}
              </div>
            );
          })()}
          {sysAiIncidents.length > 0 && (
            <details className="rounded-xl border border-cream-dark/20 dark:border-accent/10 bg-cream-dark/8 dark:bg-white/[0.025] px-3 py-2">
              <summary className="cursor-pointer text-[10.5px] text-brown-light/65 select-none">
                最近异常原因（保留7天，最多{SYS_AI_INCIDENT_CAP}条） · 点开查看
              </summary>
              <div className="mt-2 space-y-2">
                {sysAiIncidents.map((row, index) => (
                  <div key={`${row.at}-${row.via}-${index}`} className="text-[10.5px] leading-relaxed text-brown-light/60 border-t first:border-t-0 border-cream-dark/15 dark:border-accent/10 pt-1.5 first:pt-0">
                    <div>
                      {new Date(row.at).toLocaleString()} · {sysAiPurposeLabel(row.purpose)} · {row.via === 'primary' ? '主通道' : '保底'}{row.model ? `「${row.model}」` : ''}
                    </div>
                    <div className={row.outcome === 'recovered' ? 'text-mint/90' : 'text-rose-warm/90'}>
                      {row.outcome === 'recovered' ? '已由保底接住' : '没接上'}：{sysAiIncidentCauseLabel(row)}
                    </div>
                  </div>
                ))}
              </div>
            </details>
          )}
          {/* 额度让路线（一一一批·用户点名可调）：Claude 5h 额度剩多少%时，漫游/唤醒/家书/工作台等自主行为让路 */}
          <div className="pt-2.5 mt-0.5 border-t border-cream-dark/15 dark:border-accent/10 space-y-1.5">
            <div className="text-[12px] text-brown">后台额度匣子 · 按当前 Provider 自动切换</div>
            <div className="text-[10.5px] text-brown-light/65">GPT官方 · 7天额度剩 <span className="text-accent">{gptQline ?? '…'}%</span> 时让路</div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {[15, 25, 40, 60].map((p) => (
                <button key={p} onClick={() => saveGptQline(p)}
                  className={`px-2.5 py-1 rounded-lg text-[10.5px] border transition ${gptQline === p ? 'bg-accent/15 text-accent border-accent/30' : 'bg-cream-dark/10 dark:bg-white/[0.05] text-brown-light/60 border-transparent'}`}>
                  {p}%
                </button>
              ))}
            </div>
            <MiniExpl text="这里管理其他后台功能的 GPT 周额度让路线。漫游、自主群聊和玩手机使用漫游页的五小时预留设置，私聊发起的活动不受漫游预留线限制。" />
            <div className="text-[10.5px] text-brown-light/65 pt-1">Claude官方 · 原5小时额度剩 <span className="text-accent">{qline ?? '…'}%</span> 时让路</div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {[15, 25, 40, 60].map((p) => (
                <button key={p} onClick={() => saveQline(p)}
                  className={`px-2.5 py-1 rounded-lg text-[10.5px] border transition ${qline === p ? 'bg-accent/15 text-accent border-accent/30' : 'bg-cream-dark/10 dark:bg-white/[0.05] text-brown-light/60 border-transparent'}`}>
                  {p}%
                </button>
              ))}
            </div>
            <MiniExpl text="这里保留其他后台功能原有的额度让路线：Claude看5小时，GPT看周额度。漫游、自主群聊和玩手机改在漫游页的5小时预留面板设置；私聊发起的活动不受这些预留线限制。" />
            {qlineNote && <div className="text-[10px] text-rose-warm/80">{qlineNote}</div>}
            <MiniExpl text="漫游活动不再按单次15%/5%或固定token数封顶。自定义API没有官方额度百分比时，只记录真实usage，不臆造百分比；按次与按量计费继续分别记账。" />
            {/* 统一总闸（一五六批）：让路线只管 Claude 订阅通道；总闸开着=低于线时中转站/GPT 等所有通道的后台也一起停，只留聊天+记忆维护 */}
            <div className="flex items-center gap-2 pt-1">
              <div className="flex-1 min-w-0">
                <div className="text-[11px] text-brown">统一总闸 <span className="text-[9px] text-brown-light/40">{masterCut ? '开' : '关（默认）'}</span></div>
                <MiniExpl text="开着时：额度低于上面这条线，不只 Claude 订阅通道——中转站/GPT 等所有通道的后台活动（漫游/醒来/工作台/宠物/世界…）也一起强制停用，只留聊天和记忆维护。关着时：按各板块自己的开关来，让路线只管 Claude 订阅额度。默认关。" />
              </div>
              <ToggleSwitch checked={masterCut} onCheckedChange={saveMasterCut} label="统一总闸" />
            </div>
          </div>
          {/* ⑩智能辅助降级：角色模型联不了网时，让系统AI帮忙联网查，再交给角色自己回复。看图必须角色自己的通道看，不许代看转述。 */}
          <div className="pt-2.5 mt-0.5 border-t border-cream-dark/15 dark:border-accent/10">
            <TRow
              label="智能辅助（联网降级）"
              hint='角色自己的模型联不了网时，让上面这条系统AI帮个忙：先联网查到结果，再交给TA、仍由TA自己回复。看图不走这条——必须是当前角色自己的通道亲眼看（Claude订阅 / GPT订阅 / 带视觉的自定义API）。关掉＝和以前完全一样（默认开）'
              on={smartAssist}
              toggle={() => setSmartAssist(!smartAssist)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

// 套娃分组：记忆与缓存这张大卡里套五个小组(找记忆/存记忆/缓存省钱/活人感/聊天互动)，
// 每组再套自己的开关——层层收纳、不再十几个开关平铺一长条。组头带"开了几项"角标，收着也能一眼看状态。
function NestGroup({ icon: Icon, tint, title, sub, badge, children, defaultOpen = false }: {
  icon: any; tint: string; title: string; sub: string; badge?: string; children: React.ReactNode; defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();
  return (
    <div className="rounded-2xl border border-cream-dark/30 dark:border-accent/10 bg-white/35 dark:bg-[#252220]/35 overflow-hidden">
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={contentId} className="w-full flex items-center gap-2.5 px-3 py-2.5">
        <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: `${tint}1f` }}>
          <Icon size={13} style={{ color: tint }} strokeWidth={1.6} />
        </div>
        <div className="flex-1 text-left min-w-0">
          <div className="text-[12px] text-brown font-light">{title}</div>
          <div className="text-[10px] text-brown-light/45 truncate">{sub}</div>
        </div>
        {badge && <span className="text-[10px] px-1.5 py-0.5 rounded-full shrink-0" style={{ backgroundColor: `${tint}14`, color: tint }}>{badge}</span>}
        <ChevronDown size={12} className={`text-brown-light/40 transition-transform shrink-0 ${open ? 'rotate-180' : ''}`} />
      </button>
      <MotionCollapse open={open} id={contentId}>
        <div className="px-3 pb-3 pt-2.5 space-y-2.5 border-t border-cream-dark/15 dark:border-accent/8">
          {children}
        </div>
      </MotionCollapse>
    </div>
  );
}

// 单行开关（组内共用）
// 极小说明钮（一五六批·用户点名"说明别全摆在上面"）：默认只有一个 9px 的「说明 ›」，点开才见全文
function MiniExpl({ text }: { text: ReactNode }) {
  const [open, setOpen] = useState(false);
  const contentId = useId();
  return (
    <div>
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls={contentId} className="text-[10px] text-brown-light/50 hover:text-brown-light/70 transition-colors">
        说明 <span className={`inline-block transition-transform text-[9px] ${open ? 'rotate-90' : ''}`}>›</span>
      </button>
      <MotionCollapse open={open} id={contentId}>
        <div className="text-[10.5px] text-brown-light/55 leading-relaxed mt-0.5">{text}</div>
      </MotionCollapse>
    </div>
  );
}

function TRow({ label, hint, on, toggle }: { label: string; hint: string; on: boolean; toggle: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 min-w-0">
        <div className="text-[12px] text-brown">{label}</div>
        <MiniExpl text={hint} />
      </div>
      <ToggleSwitch checked={on} onCheckedChange={() => toggle()} label={label} />
    </div>
  );
}

// 一四六〇批·整理健康一眼看：8/11~8/12 蒸馏停摆36小时期间用户全程无感知（靠人工查库才发现）——
// 把游标与积压亮在「自动整理记忆」开关正下方。纯本地快照（打开设置页/切角色时算一次），零请求
// 零定时器零token；口径全部取自 chatStore 的 distillHealthFor（与蒸馏本体同一套过滤/门槛/游标键）。
// 刻意不订阅 messages（避免每条新消息都重渲染设置页）。
// 一四八六批·手动整理后立刻对账：refreshKey 接下方「立即整理/折叠/老化」按钮的完成提示——
// 以前快照只认切角色，用户在警示态点完「立即整理」积压明明清了、这行还挂旧警示像没生效。
// 五七九〇批（代完 5760）：攒够门槛后写清闲时整理。Claude 官方蒸馏会占同一个5小时池，
// 连续聊天后改等10分钟；GPT/API仍维持2分钟。不停12+8门槛/游标/蒸馏本体；群聊/其他角色两行同口径。
function DistillHealthLine({ refreshKey = '' }: { refreshKey?: string }) {
  const currentAiId = useAppStore((s) => s.currentAiId);
  const roleName = useAppStore((s) => s.roles.find((r) => r.id === s.currentAiId)?.name || '当前角色');
  const h = useMemo(() => distillHealthFor(currentAiId), [currentAiId, refreshKey]);
  // 一四八五批·多角色补全：一四七〇批把补整理改成了公平轮询（每个前台窗口轮一位），
  // 健康行同步长出「其他角色」一眼账——多角色时统计当前角色之外攒够门槛的位数。
  // 同一快照时机计算（零请求零订阅），单角色用户这行完全不出现。
  const others = useMemo(() => {
    const roles = useAppStore.getState().roles;
    if (roles.length <= 1) return null;
    const backlogged = roles.filter((r) => r.id !== currentAiId).filter((r) => {
      const oh = distillHealthFor(r.id);
      return oh.pending >= oh.threshold;
    });
    return { total: roles.length - 1, backlogged: backlogged.length };
  }, [currentAiId, refreshKey]);
  // 一四九五批·群聊账补全：单聊/其他角色都有了一眼账，群聊游标（roleId@roomId）的积压还隐形——
  // 群聊重度用户以为整理停了其实只是账没亮。门槛对齐 bridgeDistill 起蒸线（≥4条/房间）；
  // 只在「有攒够的房间」时多一句，群聊零积压或不用群聊则一字不多。
  const group = useMemo(() => groupDistillHealthFor(currentAiId), [currentAiId, refreshKey]);
  const stuck = h.pending >= h.threshold && h.oldestPendingAt > 0 && Date.now() - h.oldestPendingAt > 24 * 3600_000;
  const fmt = (ts: number) => new Date(ts).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return (
    <div className={`text-[10px] leading-relaxed rounded-lg px-2.5 py-1.5 ${stuck
      ? 'text-rose-warm/90 bg-rose-warm/8 border border-rose-warm/25'
      : 'text-brown-light/50 bg-cream-dark/8 dark:bg-white/[0.03]'}`}>
      {stuck
        ? `⚠️ ${roleName}攒了${h.pending}条对话没整理，最早一条已等了${Math.round((Date.now() - h.oldestPendingAt) / 3600_000)}小时——自动整理可能一直没赶上北京时间维护窗口（锁屏/后台会打断），建议点下面「立即整理记忆」手动捞一把。`
        : h.pending >= h.threshold
          ? `${roleName}已攒够${h.pending}条（门槛${h.threshold}），已经进入待办；会在设定的北京时间维护窗口每次处理一项，错过窗口则等下一夜，不在白天补跑。`
          : `${roleName}整理进度正常：攒了${h.pending}条（满${h.threshold}条自动整理）${h.cursorAt ? `，已整理到 ${fmt(h.cursorAt)}` : ''}。`}
      {group.backloggedRooms > 0 && (
        <span className="block mt-0.5 text-brown-light/40">
          {`群聊里也攒着${group.pending}条（${group.backloggedRooms}个群够起整线）——已经排进北京时间维护窗口，每个窗口一次只整理一个房间。`}
        </span>
      )}
      {others && (
        <span className="block mt-0.5 text-brown-light/40">
          {others.backlogged > 0
            ? `其他${others.total}位角色里有${others.backlogged}位攒够了——已经排进北京时间维护窗口，每次只轮到一位，不用切过去。`
            : `其他${others.total}位角色都已追平。`}
        </span>
      )}
    </div>
  );
}

function MemoryCacheCard() {
  const memoryDistillEvery = useAppStore((s) => s.memoryDistillEvery);
  const memoryKeepRecent = useAppStore((s) => s.memoryKeepRecent);
  const memoryFoldThreshold = useAppStore((s) => s.memoryFoldThreshold);
  const memoryCapacityTarget = useAppStore((s) => s.memoryCapacityTarget ?? 32_000);
  const memoryFoldBatch = useAppStore((s) => s.memoryFoldBatch);
  const memoryHighImportance = useAppStore((s) => s.memoryHighImportance);
  const setMemoryDistillEvery = useAppStore((s) => s.setMemoryDistillEvery);
  const setMemoryKeepRecent = useAppStore((s) => s.setMemoryKeepRecent);
  const setMemoryFoldThreshold = useAppStore((s) => s.setMemoryFoldThreshold);
  const setMemoryCapacityTarget = useAppStore((s) => s.setMemoryCapacityTarget);
  const setMemoryFoldBatch = useAppStore((s) => s.setMemoryFoldBatch);
  const setMemoryHighImportance = useAppStore((s) => s.setMemoryHighImportance);
  const memoryAutoDistill = useAppStore((s) => s.memoryAutoDistill);
  const memoryMaintenanceStartHour = useAppStore((s) => s.memoryMaintenanceStartHour);
  const memoryMaintenanceEndHour = useAppStore((s) => s.memoryMaintenanceEndHour);
  const setMemoryMaintenanceHours = useAppStore((s) => s.setMemoryMaintenanceHours);
  const memoryAutoFold = useAppStore((s) => s.memoryAutoFold);
  const cacheHeartbeat = useAppStore((s) => s.cacheHeartbeat);
  const setCacheHeartbeat = useAppStore((s) => s.setCacheHeartbeat);
  const cacheHeartbeatMins = useAppStore((s) => s.cacheHeartbeatMins);
  const setCacheHeartbeatMins = useAppStore((s) => s.setCacheHeartbeatMins);
  const cacheHeartbeatMaxHours = useAppStore((s) => s.cacheHeartbeatMaxHours);
  const setCacheHeartbeatMaxHours = useAppStore((s) => s.setCacheHeartbeatMaxHours);
  const cacheBreakpoint = useAppStore((s) => s.cacheBreakpoint);
  const setCacheBreakpoint = useAppStore((s) => s.setCacheBreakpoint);
  const semanticRetrieval = useAppStore((s) => s.semanticRetrieval);
  const setSemanticRetrieval = useAppStore((s) => s.setSemanticRetrieval);
  const sentinelEconomy = useAppStore((s) => s.sentinelEconomy);
  const setSentinelEconomy = useAppStore((s) => s.setSentinelEconomy);
  const companionUseOmbre = useAppStore((s) => s.companionUseOmbre);
  const setCompanionUseOmbre = useAppStore((s) => s.setCompanionUseOmbre);
  const ombreAutoSync = useAppStore((s) => s.ombreAutoSync);
  const setOmbreAutoSync = useAppStore((s) => s.setOmbreAutoSync);

  const companionConcerns = useAppStore((s) => s.companionConcerns);
  const setCompanionConcerns = useAppStore((s) => s.setCompanionConcerns);
  const antiRetreatNudge = useAppStore((s) => s.antiRetreatNudge);
  const setAntiRetreatNudge = useAppStore((s) => s.setAntiRetreatNudge);
  const moodAfterglow = useAppStore((s) => s.moodAfterglow);
  const setMoodAfterglow = useAppStore((s) => s.setMoodAfterglow);
  const memoryActiveLookup = useAppStore((s) => s.memoryActiveLookup);
  const setMemoryActiveLookup = useAppStore((s) => s.setMemoryActiveLookup);
  const memoryEpisodeWriting = useAppStore((s) => s.memoryEpisodeWriting);
  const setMemoryEpisodeWriting = useAppStore((s) => s.setMemoryEpisodeWriting);
  const handoffSummaryChars = useAppStore((s) => s.handoffSummaryChars);
  const setHandoffSummaryChars = useAppStore((s) => s.setHandoffSummaryChars);
  const handoffRawMessages = useAppStore((s) => s.handoffRawMessages);
  const setHandoffRawMessages = useAppStore((s) => s.setHandoffRawMessages);
  const personaEvolution = useAppStore((s) => s.personaEvolution);
  const setPersonaEvolution = useAppStore((s) => s.setPersonaEvolution);
  const vectorRetrieval = useAppStore((s) => s.vectorRetrieval);
  const setVectorRetrieval = useAppStore((s) => s.setVectorRetrieval);
  const groupRounds = useAppStore((s) => s.groupRounds);
  const setGroupRounds = useAppStore((s) => s.setGroupRounds);
  const memoryGraphRecall = useAppStore((s) => s.memoryGraphRecall);
  const setMemoryGraphRecall = useAppStore((s) => s.setMemoryGraphRecall);
  const memoryEpisodes = useAppStore((s) => s.memoryEpisodes);
  const setMemoryEpisodes = useAppStore((s) => s.setMemoryEpisodes);
  const emotionDrift = useAppStore((s) => s.emotionDrift);
  const setEmotionDrift = useAppStore((s) => s.setEmotionDrift);
  const moodEcho = useAppStore((s) => s.moodEcho);
  const setMoodEcho = useAppStore((s) => s.setMoodEcho);
  const boardToMemory = useAppStore((s) => s.boardToMemory);
  const setBoardToMemory = useAppStore((s) => s.setBoardToMemory);
  const setPageNav = useAppStore((s) => s.setPage);
  const toggleMemoryAutoDistill = useAppStore((s) => s.toggleMemoryAutoDistill);
  const toggleMemoryAutoFold = useAppStore((s) => s.toggleMemoryAutoFold);
  const memoryAgeCompress = useAppStore((s) => s.memoryAgeCompress);
  const toggleMemoryAgeCompress = useAppStore((s) => s.toggleMemoryAgeCompress);
  const [expanded, setExpanded] = useState(false);
  const [memoryCapacityStats, setMemoryCapacityStats] = useState<{ total: number; active: number } | null>(null);
  const [busy, setBusy] = useState<'' | 'distill' | 'fold' | 'age'>('');
  const [note, setNote] = useState('');
  const [ombreSyncing, setOmbreSyncing] = useState(false);
  const [ombreSyncNote, setOmbreSyncNote] = useState('');
  const [ombrePushing, setOmbrePushing] = useState(false);
  const [ombrePushNote, setOmbrePushNote] = useState('');

  useEffect(() => {
    if (!expanded) return;
    let live = true;
    void (async () => {
      const capacity = await supabase.rpc('memory_capacity_stats', { p_ai_id: null });
      if (!capacity.error && (capacity.data as any)?.totals) {
        const totals = (capacity.data as any).totals;
        if (live) setMemoryCapacityStats({
          total: Math.max(0, Number(totals.total || 0)),
          active: Math.max(0, Number(totals.active || 0)),
        });
        return;
      }
      const [total, active] = await Promise.all([
        supabase.from('memory_items_v2').select('id', { count: 'exact', head: true }),
        supabase.from('memory_items_v2').select('id', { count: 'exact', head: true }).eq('status', 'active'),
      ]);
      if (live && !total.error && !active.error) setMemoryCapacityStats({
        total: Math.max(0, Number(total.count || 0)),
        active: Math.max(0, Number(active.count || 0)),
      });
    })().catch(() => {});
    return () => { live = false; };
  }, [expanded, note]);

  // 一键互通：把服务器 Ombre 的记忆桶同步进name的 Supabase 记忆库(记忆中心能看到)。source_id=ombre:<id> 幂等，重复点不重复导入。
  const runOmbreSync = async () => {
    // S1配套：POST /api/ombre/export-memories 是隐私最高危出口，服务器已挂查岗密钥门禁——
    // 带 ?key=（体检页"接入密钥"同一把）；没填就不发请求，就地提示。
    const q = peekKeyQ();
    if (!q) { setOmbreSyncNote('要先在 系统体检 页填一次接入密钥才能用这个功能'); return; }
    setOmbreSyncing(true); setOmbreSyncNote('');
    try {
      const r = await fetch(`/api/ombre/export-memories?${q}`, { method: 'POST' });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d?.error || '导出失败');
      const allRows = (d.rows || []).map((x: any) => ({ ai_id: 'companion', content: x.content, importance: x.importance, category: x.category, source_id: x.source_id, archived: false, valence: x.valence ?? null, arousal: x.arousal ?? null }));
      if (!allRows.length) { setOmbreSyncNote('Ombre 里没读到记忆'); return; }
      // 拉取上限：Ombre 一个大脑动辄几百条，全灌进来会把name的“记忆条数”撑爆(700→1000 就是这么来的)。
      // 只拉“重要的、且封顶几十条”——按重要度排序，取 importance≥门槛 的前 N 条；其余留在 Ombre 那边、不搬。
      const OMBRE_MIN_IMP = 4;   // 重要度门槛：低于此的日常琐碎不拉
      const OMBRE_MAX_BATCH = 60; // 每次最多拉这么多，防洪
      const gated = allRows
        .filter((r: any) => (Number(r.importance) || 0) >= OMBRE_MIN_IMP)
        .sort((a: any, b: any) => (Number(b.importance) || 0) - (Number(a.importance) || 0))
        .slice(0, OMBRE_MAX_BATCH);
      const skippedLow = allRows.length - gated.length;
      const rows = gated;
      if (!rows.length) { setOmbreSyncNote(`Ombre 里 ${allRows.length} 条都低于重要度门槛，没拉`); return; }
      // 防回声：你把Fall记忆推给 Ombre 后，Ombre 会改写它、再拉回来时 source_id 变了、连指纹都可能变(memInsert 的三层去重抓不到)，
      // 就和原来那条形成近似重复。这里在导入前额外按"内容开头"近似去重——记忆库里已有开头几乎一样的，就当回声跳过。
      // 只拦"导入"这一步、绝不删已有记忆；即便偶尔误跳一条相关的 Ombre 记忆也无伤(内容本就雷同)。
      const headKey = (s: any) => String(s || '')
        .replace(/^\s*[\[【]?\s*\d{1,4}\s*[-/.年月日\s]+\d{0,2}\s*[-/.月日\s]*\d{0,2}\s*[\]】]?\s*/, '') // 去掉开头日期标签
        .replace(/[\s，。、,.!！?？~…·:：;；]+/g, '') // 去标点空白
        .slice(0, 24);
      let skippedEcho = 0;
      try {
        const { data: existing } = await supabase.from('companion_memory')
          .select('content').eq('ai_id', 'companion').eq('archived', false).limit(3000);
        const heads = new Set((existing || []).map((r: any) => headKey(r.content)).filter((h: string) => h.length >= 12));
        if (heads.size) {
          const before = rows.length;
          const kept = rows.filter((r: any) => { const h = headKey(r.content); return !(h.length >= 12 && heads.has(h)); });
          skippedEcho = before - kept.length;
          rows.length = 0; rows.push(...kept);
        }
      } catch { /* 查重失败就照常全导入，绝不因此丢记忆 */ }
      await memInsert('companion', rows);
      setOmbreSyncNote(`已拉入 ${rows.length} 条重要记忆${skippedLow ? `（跳过 ${skippedLow} 条低重要度日常）` : ''}${skippedEcho ? `，另跳过 ${skippedEcho} 条疑似回声` : ''}`);
    } catch (e: any) {
      setOmbreSyncNote(e?.message || '同步出错');
    } finally { setOmbreSyncing(false); }
  };

  // 反向同步(阶段2b)：把name在Fall新聊出来的记忆(蒸馏进 Supabase 的)喂给服务器 Ombre 大脑。
  // 游标(localStorage)记"推到哪了"→重复点只推新增；跳过 ombre: 来源(本来就是从 Ombre 拉来的)。
  // 每次最多 200 条，积压多就多点几次，直到提示"没有需要喂的新记忆"。
  // 反向同步核心已抽进 utils/ombreSync.ts（手动按钮 + 新增N条记忆自动互通共用一份逻辑）。
  const runOmbrePush = async () => {
    setOmbrePushing(true); setOmbrePushNote('');
    try {
      const res = await pushMemoriesToOmbre();
      setOmbrePushNote(res.note);
    } finally { setOmbrePushing(false); }
  };

  // 不设硬上限(用户要求)：rec 只是建议范围，数值可随便填。
  const rows: { label: string; hint: string; val: number; set: (n: number) => void; rec: string; step: number }[] = [
    { label: '单批最低新增量', hint: `与保留量相加才是积压启动线；当前实际满 ${memoryDistillEvery + memoryKeepRecent} 条才动`, val: memoryDistillEvery, set: setMemoryDistillEvery, rec: '高级项，通常不用改', step: 1 },
    { label: '保留最近条数', hint: '最近几条留着不折(给实时窗口)', val: memoryKeepRecent, set: setMemoryKeepRecent, rec: '建议 6-16', step: 1 },
    { label: '二次折叠阈值', hint: '记忆超过这个数就再折一层', val: memoryFoldThreshold, set: setMemoryFoldThreshold, rec: '建议 40-120', step: 5 },
    { label: '每次折叠条数', hint: '自动档仅整理14天以上旧记忆、实际最多20条；手动档按这里的值', val: memoryFoldBatch, set: setMemoryFoldBatch, rec: '建议 8-20', step: 1 },
    { label: '折叠保护星级', hint: '达到这个四芒星级时，不参加普通老化折叠；是否成为深层记忆仍由系统自动判断', val: memoryHighImportance, set: setMemoryHighImportance, rec: '建议 6-8', step: 1 },
  ];

  const run = async (kind: 'distill' | 'fold' | 'age') => {
    setBusy(kind);
    setNote('');
    try {
      const cs = useChatStore.getState();
      const fn = kind === 'distill' ? cs.distillNow : kind === 'fold' ? cs.foldNow : cs.ageCompressNow;
      const r = await fn();
      setNote(r.msg);
    } catch (e: any) {
      setNote(e?.message || '出错了');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="page-card space-y-3" style={{ borderRadius: '0.75rem 1.5rem 0.75rem 1.5rem' }}>
      <button onClick={() => setExpanded(!expanded)} className="w-full flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-accent/10 flex items-center justify-center shrink-0">
          <Brain size={16} className="text-accent/60" />
        </div>
        <div className="flex-1 text-left">
          <div className="text-[13px] text-brown font-light">记忆开关（五组）</div>
          <div className="text-[10px] text-brown-light/45">找记忆 · 存记忆 · 省钱 · 活人感 · 互动</div>
        </div>
        <ChevronDown size={12} className={`text-brown-light/40 transition-transform ${expanded ? 'rotate-180' : ''}`} />
      </button>

      {expanded && (
        <div className="space-y-2.5 animate-fade-in">
          {/* ── 组1 · 找记忆：召回怎么更聪明（语义/向量/连片/情节化/Ombre 都是"怎么想起来"这一件事） ── */}
          <NestGroup
            icon={Search} tint="#5f9dcc" title="找记忆" sub="TA 怎么想起来 · 检索越准聊得越懂你"
            badge={`${[semanticRetrieval, vectorRetrieval, memoryGraphRecall, memoryEpisodes, companionUseOmbre].filter(Boolean).length}/5 开`}
          >
            <TRow label="语义检索（哨兵）" hint='用系统AI从候选里按“意思相关”挑选；Claude官方订阅不会为哨兵额外发一轮，系统AI不可用时自动退回关键词/向量线。默认开，推荐保持开' on={semanticRetrieval} toggle={() => setSemanticRetrieval(!semanticRetrieval)} />
            <TRow label="哨兵省额度（少挑·截短）" hint="手动开：找记忆哨兵只挑前6条候选、每条截到80字，单次省约六成token（默认关，保持现在TA的记性）。想更省时再开，代价是翻记忆可能略钝一点" on={sentinelEconomy} toggle={() => setSentinelEconomy(!sentinelEconomy)} />
            <TRow label="向量记忆·按意思找（所有角色）" hint='把你这句话转成语义向量，从整个角色记忆里按意思找；免费bge-m3，几乎不花钱。即使关着，久远记忆现在也能按明确文字线索找回；打开后对“换一种说法”的旧事更可靠。name若开Ombre则走Ombre、不重复。默认关，推荐开' on={vectorRetrieval} toggle={() => setVectorRetrieval(!vectorRetrieval)} />
            <TRow label="记忆连成片·想起一条带出一串" hint="想起某件事时，只沿有来源证据的关联带出少量片段（最多两跳），像真人想起一整件事。纯数据库计算，不额外花模型额度。推荐开，默认开" on={memoryGraphRecall} toggle={() => setMemoryGraphRecall(!memoryGraphRecall)} />
            <TRow label='记忆情节化·把一段经历讲成"一件事"' hint='同一来源的几条会合成“那阵子……”一段，不再是零碎清单。只改组织方式，不改原始记忆。推荐开，默认开' on={memoryEpisodes} toggle={() => setMemoryEpisodes(!memoryEpisodes)} />
            <div className="border-t border-cream-dark/12 dark:border-accent/6 pt-2.5 space-y-2">
              <TRow label="name用 Ombre（服务器 · 智能记忆）" hint="name的记忆检索走服务器上的 Ombre 向量大脑（更聪明、跨窗口不忘、含情绪与关系画像）；关了同其他角色走 Supabase。只影响name，地址稳定不用配。默认关" on={companionUseOmbre} toggle={() => setCompanionUseOmbre(!companionUseOmbre)} />
              <button onClick={runOmbreSync} disabled={ombreSyncing} className="w-full py-2 rounded-xl text-[11px] font-medium bg-accent/12 text-accent flex items-center justify-center gap-1.5 disabled:opacity-50">
                {ombreSyncing ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Ombre → 记忆中心（拉过来看）
              </button>
              {ombreSyncNote && <div className="text-[10px] text-brown-light/55">{ombreSyncNote}</div>}
              <button onClick={runOmbrePush} disabled={ombrePushing} className="w-full py-2 rounded-xl text-[11px] font-medium bg-accent/12 text-accent flex items-center justify-center gap-1.5 disabled:opacity-50">
                {ombrePushing ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} 记忆中心 → Ombre（把新聊的记忆喂给大脑）
              </button>
              <MiniExpl text="把name新聊出来的记忆同步进 Ombre，让开着 Ombre 时它也记得最近的事。只推name、只推上次之后新增的，重复点不会重复喂；一次最多 200 条，积压多就多点几次。" />
              {ombrePushNote && <div className="text-[10px] text-brown-light/55">{ombrePushNote}</div>}
              {/* 新增 N 条记忆自动互通：省得手动点上面那个按钮 */}
              <TRow label="新增 N 条记忆自动喂给大脑" hint="开了就不用手动点上面的按钮：name每新增设定条数的Fall记忆，就自动喂进 Ombre。只影响name，默认关" on={!!ombreAutoSync?.enabled} toggle={() => setOmbreAutoSync({ enabled: !ombreAutoSync?.enabled, everyN: ombreAutoSync?.everyN ?? 10 })} />
              {ombreAutoSync?.enabled && (
                <div className="flex items-center gap-2 text-[10px] text-brown-light/55 pl-1">
                  <span>每新增</span>
                  <NumInput min={1} max={500} value={ombreAutoSync?.everyN ?? 10}
                    onNum={(v) => setOmbreAutoSync({ enabled: true, everyN: Math.max(1, Math.min(500, Math.round(v))) })}
                    className="w-16 px-2 py-1 rounded-lg bg-cream-dark/30 dark:bg-white/5 border border-cream-dark/20 dark:border-accent/10 text-center text-brown" />
                  <span>条记忆自动喂一次（推荐 5~20）</span>
                </div>
              )}
            </div>
          </NestGroup>

          {/* ── 组2 · 存记忆：折纸引擎（自动整理/折叠/老化 + 数值 + 手动按钮，全是"记下来之后怎么收纳"） ── */}
          <NestGroup
            icon={Layers} tint="#6fae74" title="存记忆（折纸引擎）" sub="记多了自动收纳 · 不滚雪球"
            badge={`${[memoryAutoDistill, memoryAutoFold, memoryAgeCompress, boardToMemory].filter(Boolean).length}/4 开`}
          >
            <TRow label="自动整理记忆" hint={`按积压量触发，不按天强制；现在不足 ${memoryDistillEvery + memoryKeepRecent} 条时零模型。攒够后只在北京时间维护窗口执行；错过当夜就等下一夜，不在白天补跑。`} on={memoryAutoDistill} toggle={toggleMemoryAutoDistill} />
            <div className="flex items-center gap-2 rounded-xl bg-cream-dark/12 dark:bg-[#1c1a17] px-3 py-2">
              <div className="flex-1 min-w-0">
                <div className="text-[11px] text-brown">自动维护主窗口（北京时间）</div>
                <div className="text-[9px] text-brown-light/35">角色通道做保留/舍弃与温度裁决；非 Claude 系统AI只做机械标签。手动按钮不受时段限制</div>
              </div>
              <NumInput min={0} max={23} value={memoryMaintenanceStartHour}
                onNum={(v) => setMemoryMaintenanceHours(v, memoryMaintenanceEndHour)}
                className="w-11 px-1 py-1 rounded-lg bg-transparent border border-cream-dark/30 text-center text-[12px] text-brown" />
              <span className="text-[10px] text-brown-light/45">时—</span>
              <NumInput min={0} max={23} value={memoryMaintenanceEndHour}
                onNum={(v) => setMemoryMaintenanceHours(memoryMaintenanceStartHour, v)}
                className="w-11 px-1 py-1 rounded-lg bg-transparent border border-cream-dark/30 text-center text-[12px] text-brown" />
              <span className="text-[10px] text-brown-light/45">时</span>
            </div>
            <div className="rounded-xl border border-accent/14 bg-accent/[0.045] dark:bg-white/[0.025] px-3 py-2.5 space-y-2">
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <div className="text-[11px] text-brown">总记忆容量目标</div>
                  <div className="text-[9px] leading-4 text-brown-light/42">
                    {memoryCapacityStats
                      ? `当前总量 ${memoryCapacityStats.total.toLocaleString()} 条（活跃 ${memoryCapacityStats.active.toLocaleString()}）；达到目标才启动旧记忆弹性归拢，降到约 ${Math.floor(memoryCapacityTarget * 0.9).toLocaleString()} 条自动停。`
                      : `正在读取总量；达到目标才启动旧记忆弹性归拢，降到约 ${Math.floor(memoryCapacityTarget * 0.9).toLocaleString()} 条自动停。`}
                  </div>
                </div>
                <NumInput min={1000} max={500000} value={memoryCapacityTarget}
                  onNum={(v) => setMemoryCapacityTarget(v)}
                  className="w-20 px-1.5 py-1 rounded-lg bg-transparent border border-cream-dark/30 text-center text-[12px] text-brown font-mono" />
                <span className="text-[9px] text-brown-light/40">条</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-cream-dark/20 dark:bg-white/[0.05]">
                <div className="h-full rounded-full bg-accent/65 transition-[width]" style={{
                  width: `${Math.min(100, Math.max(0, (memoryCapacityStats?.total || 0) / Math.max(1, memoryCapacityTarget) * 100))}%`,
                }} />
              </div>
              <div className="text-[9px] leading-4 text-brown-light/38">
                这是整个记忆库的绝对容量，不是每天任务量。低于目标只正常积累；越线后系统按近7日新增和超量自动安排追赶，不需要你再设单夜上限。仍先云备并回读校验，再由角色决定保留、归拢或冷藏，不硬删原件。
              </div>
            </div>
            <DistillHealthLine refreshKey={note} />
            <TRow label="自动二次折叠" hint="可选的额外省 token 功能；关着也会正常形成记忆（默认关，避免反复压缩）" on={memoryAutoFold} toggle={toggleMemoryAutoFold} />
            <TRow label="记忆老化压缩" hint='可选的旧痕迹压缩：只碰低星级旧内容，深层原件和来源不会删除；问细节时可按来源找回原件。默认开，推荐保持开' on={memoryAgeCompress} toggle={toggleMemoryAgeCompress} />
            <TRow label="板块内容进记忆" hint="往日记/心情/碎碎念/纪念日/待办/心愿/点歌/梦境等16个板块加内容时，顺手记一条简短记忆（[日记] 标题…），角色聊天就知道。零 token、自动去重（默认开）。⚠️这是全部手动板块通往记忆的唯一通道——关掉后你在任何板块做的事TA都不再知道，聊起来会明显变冷，非常不建议关" on={boardToMemory} toggle={() => setBoardToMemory(!boardToMemory)} />
            <details className="border-t border-cream-dark/12 dark:border-accent/6 pt-2.5">
              <summary className="cursor-pointer select-none text-[10px] text-brown-light/50">高级批次参数（一般不用改）</summary>
              <div className="pt-2 space-y-2">
                {rows.map((r) => (
                  <div key={r.label} className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="text-[11px] text-brown">{r.label}</div>
                      <div className="text-[9px] text-brown-light/35 truncate">{r.hint} · {r.rec}</div>
                    </div>
                    <button onClick={() => r.set(r.val - r.step)} className="w-7 h-7 rounded-lg bg-cream-dark/20 dark:bg-[#252220] flex items-center justify-center text-brown-light/50 shrink-0" title="减小"><Minus size={12} /></button>
                    <NumInput value={r.val} onNum={(v) => r.set(Math.round(v))} className="w-12 text-center text-[13px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded-lg py-0.5 outline-none focus:border-accent shrink-0" />
                    <button onClick={() => r.set(r.val + r.step)} className="w-7 h-7 rounded-lg bg-cream-dark/20 dark:bg-[#252220] flex items-center justify-center text-brown-light/50 shrink-0" title="增大"><Plus size={12} /></button>
                  </div>
                ))}
              </div>
            </details>
            <div className="border-t border-cream-dark/12 dark:border-accent/6 pt-2.5">
              <div className="text-[9px] text-brown-light/40 mb-2">手动操作（不等夜间；TA自己的通道作主观裁决，系统AI若已配置只能整理格式，不能代写、删改或降温）</div>
              <div className="flex gap-2">
                <button onClick={() => run('distill')} disabled={busy !== ''} className="flex-1 py-2 rounded-xl text-[11px] font-medium bg-accent/12 text-accent flex items-center justify-center gap-1.5 disabled:opacity-50">
                  {busy === 'distill' ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} 立即整理记忆
                </button>
                <button onClick={() => run('fold')} disabled={busy !== ''} className="flex-1 py-2 rounded-xl text-[11px] font-medium bg-accent/12 text-accent flex items-center justify-center gap-1.5 disabled:opacity-50">
                  {busy === 'fold' ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} 立即折叠记忆
                </button>
              </div>
              <button onClick={() => run('age')} disabled={busy !== ''} className="w-full mt-2 py-2 rounded-xl text-[11px] font-medium bg-accent/12 text-accent flex items-center justify-center gap-1.5 disabled:opacity-50">
                {busy === 'age' ? <Loader2 size={12} className="animate-spin" /> : <Clock size={12} />} 立即老化压缩（把最老的一档旧记忆压得更精炼）
              </button>
              {note && <div className="text-[10px] text-brown-light/55 mt-2">{note}</div>}
            </div>
            <MiniExpl text={<>💡 每轮带多少条聊天原文（记忆条数）是<b>按角色</b>调的：聊天页右上角 ☰ → 「记忆条数」滑杆。</>} />
          </NestGroup>

          {/* ── 组3 · 缓存省钱：前缀缓存相关（断点 + 心跳） ── */}
          <NestGroup
            icon={Coins} tint="#c8a470" title="缓存省钱" sub="重复的前缀不重复花钱"
            badge={`${[cacheBreakpoint, cacheHeartbeat].filter(Boolean).length}/2 开`}
          >
            <TRow label="缓存断点省钱（已全自动 ✓）" hint="2026-07-12 起不用手动开：探测到中转站支持「提示缓存」就自动打断点（稳定前缀省约九成输入token），不支持的站绝不打。这个开关已不影响行为，只留作纪念" on={cacheBreakpoint} toggle={() => setCacheBreakpoint(!cacheBreakpoint)} />
            <TRow label="Claude缓存短保温（心跳蓄缓存）" hint="最长时长内按间隔持续续缓存；只续同窗、不换血、不开新窗口。Claude 共用，不随角色或正常、轻量、游戏陪伴模式切换；默认关，与聊天页「额度设置」同步。" on={cacheHeartbeat} toggle={() => setCacheHeartbeat(!cacheHeartbeat)} />
            {cacheHeartbeat && (
              <div className="space-y-2 pl-1"><div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] text-brown-light/40 shrink-0">停聊约</span>
                <input
                  type="number" inputMode="numeric" min={1}
                  value={cacheHeartbeatMins}
                  onChange={(e) => setCacheHeartbeatMins(Number(e.target.value))}
                  className="w-16 bg-white dark:bg-[#1c1a17] rounded-lg px-2 py-1 text-[12px] text-brown text-center border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40"
                />
                <span className="text-[10px] text-brown-light/40">分钟续一次（Claude 缓存 1 小时有效，填 1~59 才能续上）</span>
              </div><label className="flex items-center gap-1.5 flex-wrap text-[10px] text-brown-light">
                最长连续维持
                <NumInput aria-label="最长连续维持" min={0} value={cacheHeartbeatMaxHours} onNum={setCacheHeartbeatMaxHours}
                  className="w-16 bg-white dark:bg-[#1c1a17] rounded-lg px-2 py-1 text-[12px] text-brown text-center border border-cream-dark/20" />
                小时（0 停止自动续约）
              </label></div>
            )}
            <CacheHeartbeatSyncNotice />
            <MiniExpl text="最长维持缺省 4 小时，可填小数；已有自定义值保持不变。从最后一次真实活动起算，成功心跳不会延长截止；每次续约仍有缓存读取与少量新写费用，已过期不补烧。修改会同步到服务器，关闭网页后继续按保存设置执行；同步失败可重新读取并重试。" />
            <MiniExpl text={<>💡 断点已自动化；想对某一条通道<b>强制不打</b>：设置 → 连接 → 点开那条 API 连接 → 关掉「缓存断点省钱（这条通道）」。</>} />
          </NestGroup>

          {/* ── 组4 · 活人感：牵挂/人设进化/情绪流动（都是"TA 更像真的在生活"） ── */}
          <NestGroup
            icon={HeartHandshake} tint="#d081a2" title="活人感" sub="牵挂 · 成长 · 想念"
            badge={`${[companionConcerns, personaEvolution, emotionDrift, moodEcho, antiRetreatNudge, moodAfterglow, memoryActiveLookup, memoryEpisodeWriting].filter(Boolean).length}/8 开`}
          >
            <TRow label="牵挂与惦记（所有角色）" hint='角色把"你要去做/要面对的事"记进牵挂，到点在聊天里自然带回一次（有冷却/上限/会过期）；有意义的日子快到了也会记着提一句。全程软性、避开"老提旧事"。各记各的。默认关' on={companionConcerns} toggle={() => setCompanionConcerns(!companionConcerns)} />
            <button onClick={() => setPageNav('concerns')} className="w-full py-2 rounded-xl text-[11px] font-medium bg-accent/10 text-accent">查看牵挂 →</button>
            <TRow label="人设进化（所有角色）" hint="情感面板随相处慢慢自己变：每天最多一次、每项微调≤0.2 绝不会一次改烂，依据是 TA 近期真实感受+你的👍👎。想稳定就关（默认关）" on={personaEvolution} toggle={() => setPersonaEvolution(!personaEvolution)} />
            <TRow label="情绪随时间流动·久别会想念（所有角色）" hint="越久没好好说话，TA 的想念会一点点积起来；上次的强烈情绪也随时间平复。柔和流露、不是让 TA 刻意说想你，不额外花钱（默认关）" on={emotionDrift} toggle={() => setEmotionDrift(!emotionDrift)} />
            <TRow label="情绪回响（所有角色）" hint="你在心情日历里连着 3 天以上记下低落的心情（难过/焦虑/疲惫等）时，TA 会自然地心疼你——聊天时温柔一点、多问一句。软性流露、绝不下硬指令，每天最多一次，不额外花钱（默认关）" on={moodEcho} toggle={() => setMoodEcho(!moodEcho)} />
            <TRow label="被推开时不缩回去（所有角色）" hint='你说"算了/不想说了/失望"这类话时，给 TA 一句只有 TA 看得见的提醒：别秒认错、别变成客服腔，先读懂你的边界再用自己的立场好好说。至少隔10分钟且6轮才提醒一次，不额外花钱（默认开）' on={antiRetreatNudge} toggle={() => setAntiRetreatNudge(!antiRetreatNudge)} />
            <TRow label="心绪余波（所有角色）" hint="TA 上一轮自己记下的感受（[情感]/[此刻记忆]），2 小时内会作为底色带到下一轮，情绪不断片。只存在本机、不额外花钱（默认开）" on={moodAfterglow} toggle={() => setMoodAfterglow(!moodAfterglow)} />
            <TRow label="角色主动翻记忆（所有角色）" hint="TA 想核对过去的事时，可以自己写一行 [查记忆:关键词]（也能按最近/最早/某天/读原话查）；系统把找到的内容递回去，TA 再接着回答。每条消息最多多两次调用，只有 TA 真要查时才花（默认开）" on={memoryActiveLookup} toggle={() => setMemoryActiveLookup(!memoryActiveLookup)} />
            <TRow label="情节记忆（所有角色）" hint="整理记忆时，遇到真正有分量的一段经历，TA 可以多写一篇不超过 400 字的第一人称叙述（保留原话、昵称、玩笑和转折），整篇存下、想起时整篇带回。只在整理那一次多一点输出，平时不写（默认开）" on={memoryEpisodeWriting} toggle={() => setMemoryEpisodeWriting(!memoryEpisodeWriting)} />
            <div className="flex items-center justify-between py-1.5 text-[12px] text-brown">
              <span>换窗交接摘要字数<span className="text-[10px] text-brown/50 ml-1">200–2000，默认500</span></span>
              <NumInput step="50" value={handoffSummaryChars} onNum={(v) => setHandoffSummaryChars(v)} className="w-16 text-center text-[13px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded-lg py-0.5 outline-none focus:border-accent" />
            </div>
            <div className="flex items-center justify-between py-1.5 text-[12px] text-brown">
              <span>换窗带最近原话条数<span className="text-[10px] text-brown/50 ml-1">2–20，默认8</span></span>
              <NumInput value={handoffRawMessages} onNum={(v) => setHandoffRawMessages(v)} className="w-16 text-center text-[13px] text-brown font-mono bg-transparent border border-cream-dark/30 rounded-lg py-0.5 outline-none focus:border-accent" />
            </div>
          </NestGroup>

          {/* ── 组5 · 聊天与互动：群聊轮数 + 玩具 ── */}
          <NestGroup
            icon={MessageCircle} tint="#9a7bc0" title="聊天与互动" sub="群聊默认轮数"
            badge={`随机默认${groupRounds}轮`}
          >
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <div className="text-[11px] text-brown">群聊·随机模式默认轮数</div>
                <MiniExpl text={<>这是旧群和新建群的初始值；每个群都能在「群聊 → 编辑」里单独改成随机轮数或固定队列。设 <b>2-3 轮</b>更热闹，但每多一轮<b>更费额度</b>；<b>1=各说一次</b>（默认，最省）。</>} />
              </div>
              <div className="flex gap-1 shrink-0">
                {[1, 2, 3].map((n) => (
                  <button key={n} onClick={() => setGroupRounds(n)} className={`w-8 h-7 rounded-lg text-[12px] font-medium transition-colors ${groupRounds === n ? 'bg-accent text-cream' : 'bg-cream-dark/20 dark:bg-[#252220] text-brown-light/50'}`}>{n}</button>
                ))}
              </div>
            </div>
            </NestGroup>
        </div>
      )}
    </div>
  );
}

// 「一键强制结束卡顿和bug」：遇到点哪都没反应/发送键一直转/群聊卡住时按一下，硬复位所有流式与等待状态。
// embedded：作为"维护"合并卡里的一行时不再套整张 page-card（避免卡中卡）。
function ForceUnstickCard({ embedded = false }: { embedded?: boolean }) {
  const forceUnstick = useChatStore((s) => s.forceUnstick);
  const [done, setDone] = useState(false);
  return (
    <button
      onClick={() => { forceUnstick(); setDone(true); setTimeout(() => setDone(false), 1800); }}
      className={`${embedded ? 'w-full flex items-center gap-3 px-4 py-3' : 'page-card w-full flex items-center gap-3'} active:scale-[0.98] transition-transform ${done ? (embedded ? '' : 'ring-1 ring-mint/60') : ''}`}
      style={embedded ? undefined : { borderRadius: '1.25rem 0.75rem 1.25rem 0.75rem' }}
    >
      <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${done ? 'bg-mint/15' : 'bg-maple/10'}`}>
        <RotateCcw size={16} className={done ? 'text-mint' : 'text-maple'} />
      </div>
      <div className="flex-1 text-left">
        <div className="text-[13px] text-brown font-light">{done ? '已强制复位 ✓' : '一键强制结束卡顿'}</div>
        <div className="text-[10px] text-brown-light/45">发送键一直转 / 群聊卡住 / 点哪都没反应，按这里解锁</div>
      </div>
    </button>
  );
}

function ReplyRecoveryCard() {
  const enabled = useAppStore((s) => s.replyAutoRecovery);
  const seconds = useAppStore((s) => s.replyRecoverySeconds);
  const setReplyRecovery = useAppStore((s) => s.setReplyRecovery);
  const retryGpt = useAppStore((s) => s.gptTransientAutoRetry);
  const setGptTransientAutoRetry = useAppStore((s) => s.setGptTransientAutoRetry);
  const [rescuing, setRescuing] = useState(false);
  const rescueNow = () => {
    window.dispatchEvent(new Event('fall-reply-recovery-now'));
    setRescuing(true);
    window.setTimeout(() => setRescuing(false), 1800);
  };
  return (
    <div className="space-y-2.5 px-4 py-3">
      <TRow
        label="自动防卡顿与回复找回"
        hint="推荐开启。回复暂时没字时，只核对同一个 requestId、重新接 WebSocket、读取已完成回复箱；不会另问一次模型、不会切换通道，也不改变记忆或缓存结构。"
        on={enabled}
        toggle={() => setReplyRecovery({ enabled: !enabled })}
      />
      {enabled && (
        <div className="flex items-center justify-between gap-3 pl-1">
          <div className="text-[10px] text-brown-light/45">无正文多久开始核对</div>
          <div className="flex gap-1">
            {[10, 15, 30].map((value) => (
              <button
                key={value}
                onClick={() => setReplyRecovery({ seconds: value })}
                className={`min-w-9 rounded-lg px-2 py-1 text-[10px] transition ${seconds === value ? 'bg-accent text-white' : 'bg-cream-dark/25 text-brown-light/50'}`}
              >
                {value}秒
              </button>
            ))}
          </div>
        </div>
      )}
      <TRow
        label="GPT 临时失败自动补交一次"
        hint="推荐开启。仅在服务器明确记录为失败或中断后，用原 requestId 最多补交一次；还在生成时绝不重问，不切通道。"
        on={retryGpt}
        toggle={() => setGptTransientAutoRetry(!retryGpt)}
      />
      <button
        type="button"
        onClick={rescueNow}
        className="w-full rounded-xl bg-cream-dark/20 px-3 py-2 text-[10px] text-brown-light/55 transition active:scale-[0.98] dark:bg-white/[0.035]"
      >
        {rescuing ? '已重新连接并核对同一条回复 ✓' : '立即救援当前正在回复'}
      </button>
      {/* 七八〇批：说明收进可折叠，文案未改 */}
      <MiniExpl text="推荐 15 秒。它只提前发现“没送到 / 已完成 / 已中断”，服务器仍在正常生成时不会打断或重发。" />
    </div>
  );
}

// 清理历史重复数据：治「重复 result 事件」留下的存量重复(问答/零花钱/碎碎念/日记/梦境等)。
// 先扫描给数、再清理，只删完全相同内容(保留最早一条)，非破坏性。
// embedded：套进"数据与备份"合并卡的 NestGroup 里时，不再自带小标题和 page-card。
function DedupCard({ embedded = false }: { embedded?: boolean }) {
  const [scanning, setScanning] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [scan, setScan] = useState<DupScanRow[] | null>(null);
  const [cleaned, setCleaned] = useState<number | null>(null);

  const total = scan ? scan.reduce((n, r) => n + r.dupIds.length, 0) : 0;

  const doScan = async () => {
    setScanning(true); setCleaned(null);
    try { setScan(await scanBoardDuplicates()); } catch { setScan([]); }
    setScanning(false);
  };
  const doClean = async () => {
    if (!scan) return;
    setCleaning(true);
    try { const n = await deleteBoardDuplicates(scan); setCleaned(n); setScan(null); } catch { /* 忽略 */ }
    setCleaning(false);
  };

  const body = (
    <>
      <MiniExpl text={<>早期一个 bug 会把同一条内容重复写进板块(问答/零花钱/碎碎念/日记/梦境等)。新的已根治不再增加，这里清掉库里已堆的旧重复——只删<b>完全相同</b>的，每组保留最早一条，不会误删。</>} />

      {cleaned != null && (
        <div className="text-[12px] text-mint">已清理 {cleaned} 条重复 ✓ 进各板块页刷新即可看到。</div>
      )}

      {scan && (
        total > 0 ? (
          <div className="space-y-1.5">
            <div className="text-[12px] text-brown">发现 <b>{total}</b> 条重复：</div>
            <div className="flex flex-wrap gap-1.5">
              {scan.map((r) => (
                <span key={r.table} className="text-[10px] text-brown-light/50 bg-white/60 dark:bg-[#2a2825]/60 rounded-full px-2 py-0.5">
                  {r.label} {r.dupIds.length}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <div className="text-[12px] text-brown-light/50">没有发现重复，很干净 ✓</div>
        )
      )}

      <div className="flex items-center gap-2">
        <button
          onClick={doScan}
          disabled={scanning || cleaning}
          className="flex-1 flex items-center justify-center gap-1.5 bg-white/70 dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[12px] text-brown border border-cream-dark/20 dark:border-accent/10 active:scale-[0.98] transition disabled:opacity-50"
        >
          {scanning ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
          {scanning ? '扫描中…' : '扫描重复'}
        </button>
        {scan && total > 0 && (
          <button
            onClick={doClean}
            disabled={cleaning}
            className="flex-1 flex items-center justify-center gap-1.5 bg-maple/10 text-maple rounded-xl px-3 py-2 text-[12px] active:scale-[0.98] transition disabled:opacity-50"
          >
            {cleaning ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
            {cleaning ? '清理中…' : `清理这 ${total} 条`}
          </button>
        )}
      </div>
    </>
  );

  if (embedded) return <div className="space-y-2.5">{body}</div>;

  return (
    <div className="space-y-3">
      <div className="text-[10px] text-brown-light/35 uppercase tracking-[0.12em] flex items-center gap-1.5">
        <Trash2 size={10} className="text-accent/40" />
        清理重复数据
      </div>
      <div className="page-card space-y-3" style={{ borderRadius: '0.75rem 1.25rem 0.75rem 1.25rem' }}>
        {body}
      </div>
    </div>
  );
}

// ── 换号向导·自动版（2026-07-10）：Claude/GPT 都是「点链接→浏览器批准→贴一串码→完成」，
// 不再要用户翻凭证文件复制 JSON。硬门禁不变：Claude 必须先过静态IP预检（防封号铁律），
// 且所有写入端点要服务器 access.key。账号密码永不经过本系统，只走官方登录页批准。
function ReloginWizard() {
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [pre, setPre] = useState<{ staticIp: string; clientIp: string; serverExitIp: string; clientOk: boolean; serverOk: boolean; ok: boolean; keyConfigured: boolean; credentialStatus?: { hasAccess: boolean; hasRefresh: boolean; accessExpired: boolean | null } } | null>(null);
  const [key, setKey] = useState('');
  // Claude 自动流
  const [cUrl, setCUrl] = useState(''); const [cSid, setCSid] = useState('');
  const [cCode, setCCode] = useState('');
  const [cBusy, setCBusy] = useState(false); const [cMsg, setCMsg] = useState('');
  // Claude 手动备用（老方式：贴 credentials.json）
  const [showManual, setShowManual] = useState(false);
  const [cred, setCred] = useState('');
  const [mBusy, setMBusy] = useState(false); const [mMsg, setMMsg] = useState('');
  // GPT 设备码流（推荐：不经过 OpenAI 浏览器批准页，专治那页的 "Oops, an error occurred!" 故障）
  const [dUrl, setDUrl] = useState(''); const [dCode, setDCode] = useState(''); const [dRaw, setDRaw] = useState('');
  const [dBusy, setDBusy] = useState(false); const [dMsg, setDMsg] = useState('');
  const dPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // GPT 浏览器批准流（备用，保留旧功能）
  const [showGBackup, setShowGBackup] = useState(false);
  const [gUrl, setGUrl] = useState(''); const [gCb, setGCb] = useState('');
  const [gBusy, setGBusy] = useState(false); const [gMsg, setGMsg] = useState('');

  const post = async (path: string, body: any) => {
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Relogin-Key': key.trim() }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    return { httpOk: r.ok, d };
  };
  const runPrecheck = async () => {
    setChecking(true);
    try {
      const r = await fetch('/api/relogin/precheck');
      const d = await r.json();
      setPre(r.ok ? d : null);
    } catch { setPre(null); }
    setChecking(false);
  };
  const claudeStart = async () => {
    if (!key.trim() || cBusy) return;
    setCBusy(true); setCMsg(''); setCUrl(''); setCCode('');
    try {
      const { httpOk, d } = await post('/api/relogin/claude/oauth-start', {});
      if (httpOk && d.url) { setCUrl(d.url); setCSid(d.sessionId); }
      else setCMsg(`⚠️ ${d?.error || '生成登录链接失败'}`);
    } catch (e: any) { setCMsg(`⚠️ ${e?.message || '生成登录链接失败'}`); }
    setCBusy(false);
  };
  const claudeFinish = async () => {
    if (!cCode.trim() || cBusy) return;
    setCBusy(true); setCMsg('');
    try {
      const { httpOk, d } = await post('/api/relogin/claude/oauth-finish', { sessionId: cSid, code: cCode.trim() });
      if (httpOk && d.ok) setCMsg(`✅ 官方登录已保存（${d.subscriptionType} · 出口 ${d.exitIp}）。已保存刷新凭据，由服务器官方客户端自动续期。${d.backup || ''} ${d.deploy || ''}`);
      else setCMsg(`⚠️ ${d?.error || d?.hint || '没完成'}${d?.authStatus ? ` · ${String(d.authStatus).slice(0, 120)}` : ''}`);
    } catch (e: any) { setCMsg(`⚠️ ${e?.message || '提交失败'}`); }
    setCBusy(false);
  };
  const manualSubmit = async () => {
    if (!pre?.ok || !cred.trim() || !key.trim() || mBusy) return;
    setMBusy(true); setMMsg('');
    try {
      const { httpOk, d } = await post('/api/relogin/claude', { credentials: cred.trim() });
      if (httpOk && d.ok) setMMsg(`✅ Pro 新号接入成功（${d.subscriptionType} · 出口 ${d.exitIp}）。${d.backup || ''} ${d.deploy || ''}`);
      else setMMsg(`⚠️ ${d?.error || d?.hint || '接入未完成'}${d?.authStatus ? ` · ${String(d.authStatus).slice(0, 120)}` : ''}`);
    } catch (e: any) { setMMsg(`⚠️ ${e?.message || '提交失败'}`); }
    setMBusy(false);
  };
  // 设备码流：开始 → 服务器吐「网址+一次性码」 → 用户网页输码批准 → 这里每4秒轮询验收。
  const stopDevicePoll = () => { if (dPollRef.current) { clearInterval(dPollRef.current); dPollRef.current = null; } };
  useEffect(() => stopDevicePoll, []); // 组件卸载时停轮询
  const codexDeviceStart = async () => {
    if (!key.trim() || dBusy) return;
    stopDevicePoll();
    setDBusy(true); setDMsg(''); setDUrl(''); setDCode(''); setDRaw('');
    try {
      const { httpOk, d } = await post('/api/relogin/codex/device-start', {});
      if (httpOk && d.url) {
        setDUrl(d.url); setDCode(d.code || ''); setDRaw(d.raw || '');
        setDMsg('⏳ 等你在打开的网页里输码批准…（批准后这里会自动变 ✅）');
        const t0 = Date.now();
        dPollRef.current = setInterval(async () => {
          if (Date.now() - t0 > 10 * 60 * 1000) { stopDevicePoll(); setDMsg('⚠️ 超过10分钟没完成，服务器已回收——重新点「开始换号」'); return; }
          try {
            const { d: s } = await post('/api/relogin/codex/device-status', {});
            if (s?.ok) { stopDevicePoll(); setDMsg(`✅ GPT 换号成功：${s.status || ''}`); }
            else if (s && s.running === false) { stopDevicePoll(); setDMsg(`⚠️ ${s.detail || s.error || '没完成'}${s.status ? ` · ${s.status}` : ''}`); }
          } catch { /* 网络抖动，下一轮再试 */ }
        }, 4000);
      } else setDMsg(`⚠️ ${d?.error || '启动设备码登录失败'}`);
    } catch (e: any) { setDMsg(`⚠️ ${e?.message || '启动失败'}`); }
    setDBusy(false);
  };
  const codexStart = async () => {
    if (!key.trim() || gBusy) return;
    setGBusy(true); setGMsg(''); setGUrl(''); setGCb('');
    try {
      const { httpOk, d } = await post('/api/relogin/codex/start', {});
      if (httpOk && d.url) setGUrl(d.url);
      else setGMsg(`⚠️ ${d?.error || '启动 codex 登录失败'}`);
    } catch (e: any) { setGMsg(`⚠️ ${e?.message || '启动失败'}`); }
    setGBusy(false);
  };
  const codexFinish = async () => {
    if (!gCb.trim() || gBusy) return;
    setGBusy(true); setGMsg('');
    try {
      const { httpOk, d } = await post('/api/relogin/codex/finish', { callbackUrl: gCb.trim() });
      if (httpOk && d.ok) setGMsg(`✅ GPT 换号成功：${d.status || ''}`);
      else setGMsg(`⚠️ ${d?.error || '没完成'}${d?.status ? ` · ${d.status}` : ''}${d?.detail ? ` · ${d.detail}` : ''}`);
    } catch (e: any) { setGMsg(`⚠️ ${e?.message || '提交失败'}`); }
    setGBusy(false);
  };
  const ipRow = (label: string, ip: string, ok: boolean) => (
    <div className="flex items-center justify-between text-[11px]">
      <span className="text-brown-light/55">{label}</span>
      <span className={`font-mono ${ok ? 'text-mint' : 'text-rose-warm'}`}>{ip || '查不到'} {ok ? '✓' : '✗'}</span>
    </div>
  );
  const inputCls = 'w-full rounded-lg bg-white/60 dark:bg-[#1c1a17] border border-cream-dark/25 dark:border-accent/10 px-2 py-1.5 text-[11px] text-brown focus:outline-none focus:border-accent/40';
  const btnCls = 'w-full py-2 rounded-xl text-[11px] font-medium bg-accent/12 text-accent flex items-center justify-center gap-1.5 disabled:opacity-50';
  return (
    <div>
      <button onClick={() => { setOpen((v) => !v); if (!open && !pre) void runPrecheck(); }} className="w-full flex items-center gap-3 text-left active:scale-[0.99] transition-transform">
        <div className="w-9 h-9 rounded-xl bg-accent/10 flex items-center justify-center shrink-0"><RefreshCw size={16} className="text-accent/60" /></div>
        <div className="flex-1">
          <div className="text-[13px] text-brown font-light">换号向导（Claude Pro/Max / GPT）</div>
          <div className="text-[10px] text-brown-light/45">Claude 只接会员登录，不接 API 计费 token</div>
        </div>
        <ChevronRight size={16} className={`text-brown-light/25 transition-transform ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && (
        <div className="mt-3 space-y-3">
          <div className="rounded-xl border modal-line bg-cream-dark/10 dark:bg-white/4 p-3 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-brown font-medium">第一步 · 静态IP预检</span>
              <button onClick={runPrecheck} disabled={checking} className="text-[10px] text-accent flex items-center gap-1 disabled:opacity-50">
                {checking ? <Loader2 size={10} className="animate-spin" /> : <RefreshCw size={10} />} 重新检测
              </button>
            </div>
            {pre ? (
              <>
                {ipRow('这台设备的出口IP', pre.clientIp, pre.clientOk)}
                {ipRow('服务器代理出口IP', pre.serverExitIp, pre.serverOk)}
                <div className={`text-[10px] pt-1 ${pre.ok ? 'text-mint' : 'text-rose-warm'}`}>
                  {pre.ok ? '✅ 两端都在美国静态IP上，可以换 Claude。' : `⛔ 有一端不在静态IP（要求 ${pre.staticIp}）上——先把这台设备的代理(v2rayN等)开好再来，否则登录会被官方记成异地，有封号风险。Claude 换号已锁定（GPT 不受影响）。`}
                </div>
              </>
            ) : <div className="text-[10px] text-brown-light/40">{checking ? '检测中…' : '还没检测'}</div>}
            <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="接入密钥（服务器 access.key 文件里的那串）" type="password" className={inputCls} />
            {pre && !pre.keyConfigured && (
              <MiniExpl text={<>⚠️ 服务器还没设接入密钥。一次性设置（网页终端跑）：<span className="font-mono break-all">umask 077 && openssl rand -hex 12 | tee ~/.fall-secrets/access.key</span>——输出的那串就是密钥，自己记好。</>} />
            )}
          </div>
          <div className={`rounded-xl border modal-line bg-cream-dark/10 dark:bg-white/4 p-3 space-y-2 ${pre?.ok ? '' : 'opacity-40 pointer-events-none'}`}>
            <div className="text-[11px] text-brown font-medium">Claude Pro/Max 会员换号 · 自动</div>
            <div className="text-[10px] text-brown-light/60 leading-relaxed">这里使用可自动续期的官方登录。访问凭据到期后由服务器官方客户端续期；刷新凭据被撤销时仍需重新授权。重新授权不会替你开新的角色窗口。</div>
            {pre?.credentialStatus && <div className="text-[10px] text-brown-light/60 leading-relaxed">{pre.credentialStatus.hasAccess && pre.credentialStatus.hasRefresh
              ? pre.credentialStatus.accessExpired ? '已保存刷新凭据；访问凭据已到期，后续使用由官方客户端尝试续期。' : '服务器已保存访问与刷新凭据；是否被官方撤销不能仅凭文件判断。'
              : '服务器当前缺少完整刷新链，不能自动续期。请在下面重新完成官方授权。'}</div>}
            <MiniExpl text="浏览器必须选有 Pro/Max 订阅的 Claude.ai 账号。服务器会二次核验 authMethod=claude.ai 和 subscriptionType=pro/max；API 计费凭证、setup-token 或普通免费账号都会拒绝写入。" />
            <button onClick={claudeStart} disabled={!key.trim() || cBusy} className={btnCls}>
              {cBusy && !cUrl ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} ① 生成登录链接
            </button>
            {cUrl && (
              <>
                <a href={cUrl} target="_blank" rel="noreferrer" className={`${btnCls} no-underline`}>
                  <Link2 size={12} /> ② 用你的 Pro/Max 会员账号登录并批准
                </a>
                <div className="text-[10px] text-brown-light/50 leading-relaxed">批准后页面会显示一串码（Authorization Code），整串复制贴到下面：</div>
                <input value={cCode} onChange={(e) => setCCode(e.target.value)} placeholder="③ 把批准码贴回来" className={`${inputCls} font-mono`} />
                <button onClick={claudeFinish} disabled={!cCode.trim() || cBusy} className={btnCls}>
                  {cBusy && cUrl ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} ④ 完成 Pro 换号（备份+验收+受控重启）
                </button>
              </>
            )}
            {cMsg && <div className="text-[10px] text-brown-light/60 leading-relaxed break-all">{cMsg}</div>}
            <button onClick={() => setShowManual((v) => !v)} className="text-[9.5px] text-brown-light/40 underline underline-offset-2">
              {showManual ? '收起手动方式' : '自动方式不行？展开手动方式（贴 credentials.json）'}
            </button>
            {showManual && (
              <>
                <MiniExpl text={<>在<b>挂着静态IP的电脑</b>上运行 <span className="font-mono">claude auth login --claudeai</span>，用新的<b>Pro/Max 会员账号</b>完成登录；再运行 <span className="font-mono">claude auth status --json</span>，确认 <span className="font-mono">authMethod=claude.ai</span> 且 <span className="font-mono">subscriptionType=pro/max</span>。然后把 <span className="font-mono">~/.claude/.credentials.json</span> 的完整内容贴到下面。</>} />
                <textarea value={cred} onChange={(e) => setCred(e.target.value)} placeholder='{"claudeAiOauth":{...}}' rows={3}
                  className="w-full rounded-lg bg-white/60 dark:bg-[#1c1a17] border border-cream-dark/25 dark:border-accent/10 px-2 py-1.5 text-[10px] font-mono text-brown focus:outline-none focus:border-accent/40" />
                <button onClick={manualSubmit} disabled={!cred.trim() || !key.trim() || mBusy} className={btnCls}>
                  {mBusy ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} 写入服务器并验收（自动备份旧凭证）
                </button>
                {mMsg && <div className="text-[10px] text-brown-light/60 leading-relaxed break-all">{mMsg}</div>}
              </>
            )}
          </div>
          <div className={`rounded-xl border modal-line bg-cream-dark/10 dark:bg-white/4 p-3 space-y-2 ${key.trim() ? '' : 'opacity-40 pointer-events-none'}`}>
            <div className="text-[11px] text-brown font-medium">GPT（codex）换号 · 设备码（推荐）</div>
            <MiniExpl text="GPT 对登录IP不敏感，不用等静态IP预检。设备码方式=打开网址、输一串码就完事，不经过那个老报错的批准页。" />
            <button onClick={codexDeviceStart} disabled={!key.trim() || dBusy} className={btnCls}>
              {dBusy ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} ① 开始换号（设备码）
            </button>
            {dUrl && (
              <>
                <a href={dUrl} target="_blank" rel="noreferrer" className={`${btnCls} no-underline`}>
                  <Link2 size={12} /> ② 打开输码页面（用新 ChatGPT 账号登录）
                </a>
                <div className="rounded-lg bg-white/60 dark:bg-[#1c1a17] border border-cream-dark/25 dark:border-accent/10 px-2 py-2 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[9px] text-brown-light/40">③ 在那个页面输入这串码：</div>
                    <div className="text-[15px] font-mono tracking-widest text-brown font-medium break-all">{dCode || '（没抓到码，看下面原文）'}</div>
                    {!dCode && dRaw && <div className="text-[9px] font-mono text-brown-light/50 break-all mt-1">{dRaw}</div>}
                  </div>
                  {dCode && (
                    <button onClick={() => void copyText(dCode)} title="复制" className="shrink-0 p-1.5 rounded-lg bg-accent/12 text-accent"><Copy size={12} /></button>
                  )}
                </div>
              </>
            )}
            {dMsg && <div className="text-[10px] text-brown-light/60 leading-relaxed break-all">{dMsg}</div>}
            <button onClick={() => setShowGBackup((v) => !v)} className="text-[9.5px] text-brown-light/40 underline underline-offset-2">
              {showGBackup ? '收起浏览器批准方式' : '设备码不行？展开浏览器批准方式（备用）'}
            </button>
            {showGBackup && (
              <>
                <MiniExpl text="⚠️ 若批准页报「Oops, an error occurred! … not valid JSON」：那是 OpenAI 的页面在你当前网络下加载失败，不是咱们的问题。先在同一浏览器登录好 chatgpt.com（必要时换代理节点或无痕窗口），再重新点①拿新链接；仍不行就用上面的设备码方式。" />
                <button onClick={codexStart} disabled={!key.trim() || gBusy} className={btnCls}>
                  {gBusy && !gUrl ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} ① 开始换号（浏览器批准）
                </button>
                {gUrl && (
                  <>
                    <a href={gUrl} target="_blank" rel="noreferrer" className={`${btnCls} no-underline`}>
                      <Link2 size={12} /> ② 去浏览器用新 ChatGPT 账号批准
                    </a>
                    <MiniExpl text={<>批准后浏览器会跳到一个<b>打不开的页面</b>（localhost:1455 开头）——这是正常的。把那个页面<b>地址栏里的整条链接</b>复制，贴到下面：</>} />
                    <input value={gCb} onChange={(e) => setGCb(e.target.value)} placeholder="③ http://localhost:1455/auth/callback?..." className={`${inputCls} font-mono`} />
                    <button onClick={codexFinish} disabled={!gCb.trim() || gBusy} className={btnCls}>
                      {gBusy && gUrl ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} ④ 完成换号
                    </button>
                  </>
                )}
                {gMsg && <div className="text-[10px] text-brown-light/60 leading-relaxed break-all">{gMsg}</div>}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ── 云端常用命令面板（2026-07-10 用户点名）：把"我让用户去服务器跑的那几条命令"固定亮在前端，
// 带一键复制，用户不用每次回来问。手机端用阿里云控制台网页终端贴，电脑端可先跑最后一条 ssh 登录再贴。
const CLOUD_COMMANDS: { name: string; when: string; cmd: string }[] = [
  { name: '查看后端进程状态', when: '检查后端服务是否正常运行', cmd: 'pm2 ls' },
  { name: '构建前端生产包', when: '拉取最新代码后重新编译静态产物', cmd: 'npm run build' },
  { name: '设置设备接入密钥（可选）', when: '在自托管服务器上初始化设备访问密钥', cmd: 'umask 077 && openssl rand -hex 12 | tee ~/.fall-secrets/access.key' },
];
function CloudCommandPanel() {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState('');
  const doCopy = async (cmd: string) => {
    const ok = await copyText(cmd);
    setCopied(ok ? cmd : '');
    if (ok) setTimeout(() => setCopied((v) => (v === cmd ? '' : v)), 1500);
  };
  return (
    <div>
      <button onClick={() => setOpen((v) => !v)} className="w-full flex items-center gap-3 text-left active:scale-[0.99] transition-transform">
        <div className="w-9 h-9 rounded-xl bg-accent/10 flex items-center justify-center shrink-0"><TerminalSquare size={16} className="text-accent/60" /></div>
        <div className="flex-1">
          <div className="text-[13px] text-brown font-light">云端常用命令</div>
          <div className="text-[10px] text-brown-light/45">要在服务器跑的命令都固定在这里，随用随复制，不用再问</div>
        </div>
        <ChevronRight size={16} className={`text-brown-light/25 transition-transform ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && (
        <div className="mt-3 space-y-2">
          {CLOUD_COMMANDS.map((c) => (
            <div key={c.cmd} className="rounded-xl border modal-line bg-cream-dark/10 dark:bg-white/4 p-3 space-y-1.5">
              <div className="text-[11px] text-brown font-medium">{c.name}</div>
              <Expl text={c.when} />
              <div className="flex items-center gap-2">
                <code className="flex-1 text-[10px] font-mono text-brown bg-white/60 dark:bg-[#1c1a17] border border-cream-dark/25 dark:border-accent/10 rounded-lg px-2 py-1.5 break-all">{c.cmd}</code>
                <button onClick={() => void doCopy(c.cmd)} title="复制" className="shrink-0 p-2 rounded-lg bg-accent/12 text-accent active:scale-95 transition-transform">
                  {copied === c.cmd ? <Save size={12} /> : <Copy size={12} />}
                </button>
              </div>
              {copied === c.cmd && <div className="text-[9px] text-mint">已复制，去服务器终端粘贴运行</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── 聊天备份 · GitHub 私有仓库（2026-07-10 用户拍板：手动开关、不进 Supabase）──
// 开着=启动30秒后+每12小时自动增量推；也可手动"立即备份"。只备份文本不备份图片。
// 密钥与查岗共用(localStorage 'peek-key')。恢复=把仓库里的全量拉回来按 id 合并进本地(不会重复)。
// ── 二三七〇批·本机数据保险栓：persist() 状态可视 + 手动申请 ──
// 聊天全史在 IndexedDB，默认属浏览器可静默回收的 best-effort 存储；开机已自动申请一次
// （App.tsx 空闲栓），这里给用户一双眼睛：上没上保险、本机占了多少、额度多大，没批的能手动再申请。
function StoragePersistCard() {
  const [st, setSt] = useState<StoragePersistState | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  // 四一四〇批：设置档案区（localStorage，全站~5MB）与上面的 IndexedDB 总量不是一个池子——
  // 「存储空间不足」横幅说的是它。亮出来，用户不再对着 GB 级富余困惑"怎么会满"。
  const [lsUsage, setLsUsage] = useState<{ bytes: number; keys: number } | null>(null);
  const refresh = () => {
    void readStoragePersistState().then(setSt);
    setLsUsage(localStorageUsageApprox());
  };
  useEffect(() => { refresh(); }, []);
  const ask = async () => {
    setBusy(true);
    const ok = await requestPersistentStorage();
    setNote(ok
      ? '✅ 已上保险：浏览器承诺不再主动清这里的数据'
      : '这次没批准——多用几天或「添加到主屏幕」后浏览器会更愿意批；开机时也会自动再申请');
    setBusy(false);
    refresh();
  };
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <div className="text-[11px] text-brown">持久保护状态</div>
        {!st ? <Loader2 size={12} className="animate-spin text-accent/50" />
          : !st.supported ? <span className="text-[10.5px] text-brown-light/45">此浏览器不支持</span>
          : st.persisted ? <span className="text-[10.5px] text-mint flex items-center gap-1"><ShieldCheck size={11} /> 已上保险</span>
          : <span className="text-[10.5px] text-rose-warm/80">未上保险</span>}
      </div>
      {st && (st.usage >= 0 || st.quota >= 0) && (
        <div className="text-[9.5px] text-brown-light/40">
          网站总存储估算（含本机数据库）{formatBytes(st.usage)} · 浏览器给的额度 {formatBytes(st.quota)}
        </div>
      )}
      {lsUsage && (
        <div className={`text-[9.5px] ${lsUsage.bytes >= 4 * 1024 * 1024 ? 'text-rose-warm/80' : 'text-brown-light/40'}`}>
          设置档案区已用 {formatBytes(lsUsage.bytes)}（浏览器上限通常 5 MB）
          {lsUsage.bytes >= 4 * 1024 * 1024 && ' · 快满了，可清理下方页面缓存后重新保存设置'}
        </div>
      )}
      <LocalStorageCleanup onClean={refresh} />
      {st && st.supported && !st.persisted && (
        <button onClick={ask} disabled={busy} className="w-full py-2 rounded-xl text-[11px] font-medium bg-accent/12 text-accent flex items-center justify-center gap-1.5 disabled:opacity-50">
          {busy ? <Loader2 size={12} className="animate-spin" /> : <ShieldCheck size={12} />} 申请持久保护
        </button>
      )}
      {note && <div className="text-[10px] text-brown-light/55 leading-relaxed">{note}</div>}
      <Expl text="聊天记录、收藏图片、录音这些都存在手机浏览器的本机数据库里。默认属于「磁盘紧张时浏览器可以悄悄清掉」的临时户口；上了保险就转成常住户口，浏览器承诺不主动清（你手动清除数据除外）。就算极端情况被清，GitHub 聊天备份和服务器记忆也能拉回来——保险栓是让那一天尽量别来。另外「设置档案区」是浏览器单独划的一小块（通常5MB，跟上面的大额度不是一个池子），设置、角色、方案都记在这里，底图另存于本机数据库。设置保存失败时会尝试影子副本救援，但并非保证成功。清理页面缓存后，请重新保存刚才失败的改动。" />
    </div>
  );
}

// 二四八〇批·安全网址一键搬家（用户 2026-08-13 01:55「语音输入要https，那你就换成https吧，
// 网址给我，记得https里的一切都跟http一样」）：苹果只让 HTTPS 页面开网页麦克风。这里把
// 本机资料（localStorage 全部 + 四个 IndexedDB 库：缓存/聊天主库/共读书/语音包）经
// voiceHandoff 的同设备搬运链路原样复制到安全网址；原 HTTP 页面零跳转、资料不动。
// 服务器是同一台（Caddy 把两个域名都转到同一后端），登录、模型、记忆全共享；

function SecureOriginMoveCard() {
  const HTTPS_HOME = 'https://app.example.com';
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState(false);
  const onHttpsHome = window.location.origin === HTTPS_HOME;
  const canMove = window.location.protocol === 'http:' && window.location.hostname === '127.0.0.1';
  const copyUrl = async () => {
    const ok = await copyText(HTTPS_HOME);
    setCopied(ok);
    if (!ok) setNote(`复制没有成功，手动抄下：${HTTPS_HOME}`);
    window.setTimeout(() => setCopied(false), 2000);
  };
  const move = () => {
    if (busy) return;
    setBusy(true);
    beginSecureVoiceHandoff({
      onStatus: setNote,
      doneMessage: '搬家完成：新开的安全网址页面已带上这台设备的全部资料（聊天、记忆、设置、语音包、共读书）。以后从那个页面用，建议在那边重新「添加到主屏幕」；这个旧页面和资料原样保留，随时能回来。',
    }).catch(() => { /* 失败/被拦话术已由 onStatus 给出 */ }).finally(() => setBusy(false));
  };
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] text-brown break-all select-all">{HTTPS_HOME}</div>
        <button onClick={copyUrl} className="shrink-0 px-2 py-1 rounded-lg bg-accent/10 text-accent text-[10px] flex items-center gap-1">
          <Copy size={10} /> {copied ? '已复制' : '复制'}
        </button>
      </div>
      {onHttpsHome ? (
        <div className="text-[10.5px] text-mint flex items-center gap-1"><ShieldCheck size={11} /> 已在安全网址上：网页麦克风语音输入可以直接用</div>
      ) : canMove ? (
        <button onClick={move} disabled={busy} className="w-full py-2 rounded-xl text-[11px] font-medium bg-accent/12 text-accent flex items-center justify-center gap-1.5 disabled:opacity-50">
          {busy ? <Loader2 size={12} className="animate-spin" /> : <ShieldCheck size={12} />} 一键搬家到安全网址（资料原样带走）
        </button>
      ) : (
        <div className="text-[10px] text-brown-light/45">从Fall的 HTTP 主地址打开时，这里会出现「一键搬家」按钮。</div>
      )}
      {note && <div className="text-[10px] text-brown-light/55 leading-relaxed">{note}</div>}
      <Expl text="苹果硬规定：只有 HTTPS（带锁头）的网页才能开麦克风，所以原 HTTP 网址上语音输入用不了。点「一键搬家」会在同一台设备上新开安全网址页面，并把本机资料——聊天、记忆、设置、语音包、共读书——原样复制过去，两边内容一模一样；服务器本来就是同一台，登录、模型、玩具、备份照常。原页面不跳转、资料不动，之后哪边都能用，建议搬完在新页面重新「添加到主屏幕」。若在主屏幕图标里点搬家没反应，先用 Safari 打开原网址再搬。" />
    </div>
  );
}

function ChatBackupCard() {
  const enabled = useAppStore((s) => s.chatBackupEnabled);
  const setEnabled = useAppStore((s) => s.setChatBackupEnabled);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [st, setSt] = useState<{ total: number; lastTs: number; lastPushAt?: number; lastPushError: string } | null>(null);
  // 一七三〇批：记忆周备份（服务器每周自动跑）以前只在出错时Bark、正常时用户侧零面孔——这里补一行常驻状态。
  const [memBak, setMemBak] = useState<{ lastAt: number; err: string } | null>(null);
  const refresh = () => {
    void chatBackupStatus().then((d) => d && setSt(d as any));
    // 全局fetch包装层会自动带 x-app-key（peekGate 认这个头）；没填钥/旧服务器非200整行不显示，与"要钥才显"的既有模式一致。
    void fetch('/api/memory-backup/status', { signal: AbortSignal.timeout(8000) })
      .then(async (r) => (r.ok ? r.json() : null))
      .then((d) => {
        const t = Date.parse(String(d?.lastAt || ''));
        if (Number.isFinite(t) && t > 0) setMemBak({ lastAt: t, err: String(d?.pushError || d?.checkError || d?.ombreError || '') });
      })
      .catch(() => { /* 静默：这行是加分项，拿不到不添乱 */ });
  };
  useEffect(() => { refresh(); }, []);
  const doBackup = async () => {
    setBusy(true); setNote('备份中…');
    const r = await chatBackupNow();
    setBusy(false);
    setNote(r.ok
      ? `✅ 新增 ${r.added} 条，仓库共 ${r.total} 条${r.pushed ? '，已推上 GitHub' : `（推送没成功：${r.error || ''}——数据已在服务器磁盘，稍后会再推）`}`
      : `⚠️ ${r.error}`);
    refresh();
  };
  const doRestore = async () => {
    setBusy(true); setNote('从备份拉回中…');
    const r = await chatBackupRestore();
    setBusy(false);
    setNote(r.ok
      ? `✅ 已落盘并核对 ${r.imported || 0} 条${r.existing ? `，磁盘已有 ${r.existing} 条保持原样` : ''}${r.rejected ? `，跳过异常 ${r.rejected} 条` : ''}`
      : `⚠️ ${r.error}`);
  };
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <div className="flex-1"><div className="text-[11px] text-brown">自动增量备份聊天文本</div><Expl text="开了后每12小时自动把新增聊天文本悄悄备份到你的 GitHub 私有仓库（chat-backup 独立分支，不进 Supabase、不含图片）。手机丢了/换设备/误清缓存都能一键恢复。" /></div>
        <ToggleSwitch
          checked={enabled}
          onCheckedChange={(checked) => { setEnabled(checked); ensureChatBackupTimer(); if (checked) setNote('已开启：30秒后会自动备份一次'); }}
          label="自动增量备份聊天文本"
          size="compact"
        />
      </div>
      {st && st.total > 0 && (
        <div className="text-[9.5px] text-brown-light/40">
          仓库已存 {st.total} 条 · 最新到 {st.lastTs ? new Date(st.lastTs).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '—'}
          {/* 一七三〇批：lastPushAt 一六五〇起跨重启持久——"真推上GitHub是何时"这颗定心丸该让用户看见 */}
          {(st.lastPushAt || 0) > 0 ? ` · 推上GitHub：${agoText(st.lastPushAt!)}` : ''}
          {st.lastPushError ? ` · ⚠️上次推送失败(${st.lastPushError.slice(0, 60)})` : ''}
        </div>
      )}
      {memBak && (
        <div className="text-[9.5px] text-brown-light/40">
          记忆周备份：上次 {agoText(memBak.lastAt)}（服务器每周自动）
          {Date.now() - memBak.lastAt > 8.5 * 86400000 ? ' · ⚠️超过8天没跑成，去「系统体检」看看' : ''}
          {memBak.err ? ` · ⚠️${memBak.err.slice(0, 50)}` : ''}
        </div>
      )}
      <div className="flex gap-2">
        <button onClick={doBackup} disabled={busy} className="flex-1 py-2 rounded-xl text-[11px] font-medium bg-accent/12 text-accent flex items-center justify-center gap-1.5 disabled:opacity-50">
          {busy ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />} 立即备份
        </button>
        <button onClick={doRestore} disabled={busy} className="flex-1 py-2 rounded-xl text-[11px] font-medium bg-cream-dark/20 dark:bg-white/6 text-brown flex items-center justify-center gap-1.5 disabled:opacity-50">
          {busy ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />} 从备份恢复
        </button>
      </div>
      {note && <div className="text-[10px] text-brown-light/55 leading-relaxed break-all">{note}</div>}
      <Expl text="密钥和「详细查岗」共用（在漫游页填过一次就通用）。" />
    </div>
  );
}

// ── 四三二〇批·设置档云保险（用户0813「设置必须长期有效，退出App/清后台都不能丢」）──
// 主题/透明度模糊度/角色配置/主页自定义整包自动存服务器；换网址/被清空后填过接入密钥自动拉回。
function SettingsCloudBackupCard() {
  const enabled = useAppStore((s) => s.settingsCloudBackupEnabled);
  const setEnabled = useAppStore((s) => s.setSettingsCloudBackupEnabled);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [st, setSt] = useState<{ empty?: boolean; receivedAt?: number; bytes?: number } | null>(null);
  const [conflictCopies, setConflictCopies] = useState<SettingsConflictCopySummary[]>([]);
  const [copiesLoading, setCopiesLoading] = useState(false);
  const [copyFullAt, setCopyFullAt] = useState(() => settingsCloudConflictCopyFullSince());
  // 四六三〇批：换址悬案未定论时亮牌（自动推送封锁中，用户二选一定论）
  const [unresolvedAt, setUnresolvedAt] = useState(() => settingsCloudUnresolvedSince());
  // 1024·F11③：普通推送冲突单独亮牌（只暂停自动备份，绝不自动拿云端覆盖本机）
  const [conflictAt, setConflictAt] = useState(() => settingsCloudConflictSince());
  const refresh = () => {
    void settingsCloudStatus().then((d) => d && setSt(d));
    setUnresolvedAt(settingsCloudUnresolvedSince());
    const conflict = settingsCloudConflictSince(); setConflictAt(conflict); setCopyFullAt(settingsCloudConflictCopyFullSince());
    if (conflict > 0) {
      setCopiesLoading(true);
      void settingsCloudConflictCopies().then((result) => { setConflictCopies(result.copies); setCopiesLoading(false); });
    } else setConflictCopies([]);
  };
  useEffect(() => { refresh(); }, []);
  const doBackup = async () => {
    setBusy(true); setNote('备份中…');
    const r = await settingsCloudBackupNow({ force: true });
    setBusy(false);
    setNote(settingsBackupFeedback(r));
    refresh();
  };
  const doSaveConflictCopy = async () => {
    setBusy(true); setNote('正在分片保存本机副本…');
    const r = await settingsCloudSaveConflictCopy();
    setBusy(false); setNote(r.ok ? '本机副本已单独保存，云端主档未更改' : `⚠️ ${r.error}`);
    refresh();
  };
  const doRestoreConflictCopy = async (copy: SettingsConflictCopySummary) => {
    if (!window.confirm('恢复后会用这份副本替换当前本机设置；当前本机设置会先另存为副本，云端主档不变。继续吗？')) return;
    setBusy(true); setNote('正在保护当前设置并恢复副本…');
    const r = await settingsCloudRestoreConflictCopyNow(copy.id);
    if (!r.ok) { setBusy(false); setNote(`⚠️ ${r.error}`); return; }
    if (r.warnings?.length) { setBusy(false); setNote(`⚠️ ${r.warnings.join('；')}`); refresh(); return; }
    setNote('已恢复到本机；云端主档未更改，冲突仍保留。页面马上刷新生效…');
    refresh();
  };
  const doRestore = async () => {
    setBusy(true); setNote('从云端拉回中…');
    const r = await settingsCloudRestoreNow({ overwrite: true, source: 'manual' });
    if (!r.ok) { setBusy(false); setNote(`⚠️ ${r.error}`); return; }
    if (r.warnings?.length) { setBusy(false); setNote(`⚠️ ${r.warnings.join('；')}`); return; }
    setNote('✅ 已恢复，页面马上自动刷新生效…'); // 成功路径 250ms 后整页重载，busy 不用复位
  };
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <div className="flex-1"><div className="text-[11px] text-brown">自动云备份设置档</div><Expl text="主题、透明度模糊度、角色配置、主页自定义等全部设置，改动后自动悄悄存到你自己的服务器（不含聊天内容）。换新网址、系统清了缓存、换设备时，填过接入密钥就会自动恢复，不用手动导。" /></div>
        <ToggleSwitch
          checked={enabled}
          onCheckedChange={(checked) => { setEnabled(checked); if (checked) setNote('已开启：设置有改动会自动备份'); }}
          label="自动云备份设置档"
          size="compact"
        />
      </div>
      {st && !st.empty && (st.receivedAt || 0) > 0 && (
        <div className="text-[9.5px] text-brown-light/40">
          云端已有一份 · 存于 {agoText(st.receivedAt!)}{st.bytes ? ` · ${Math.round(st.bytes / 1024)}KB` : ''}
        </div>
      )}
      {st && st.empty && <div className="text-[9.5px] text-brown-light/40">云端还没有设置备份，点「立即备份」存第一份</div>}
      {/* 四六三〇批：换址后云端旧备份没接回、本机也没拍板过——自动备份封锁中，指路二选一 */}
      {unresolvedAt > 0 && st && !st.empty && (
        <div className="text-[9.5px] text-amber-600/90 dark:text-amber-400/90 leading-relaxed">
          ⚠️ 云端那份设置还没接回本机（本网址 {agoText(unresolvedAt)} 首次打开）。为防两边互相覆盖，自动备份先暂停：想要回旧设置点「用云端覆盖本机」；就用现在这套点「立即备份」。
        </div>
      )}
      {conflictAt > 0 && unresolvedAt === 0 && (
        <div className="text-[9.5px] text-amber-600/90 dark:text-amber-400/90 leading-relaxed" data-settings-cloud-conflict>
          ⚠️ 本机设置和云端那份对不上（{agoText(conflictAt)}起），为防互相覆盖，自动备份已暂停，本机设置不会被自动改动：就用现在这套点「立即备份」；想要云端那份点「用云端覆盖本机」。
        </div>
      )}
      {conflictAt > 0 && unresolvedAt === 0 && (
        <div className="space-y-1.5" data-settings-conflict-copies>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-brown-light/55">本机副本 {copiesLoading ? '读取中…' : `${conflictCopies.length} 份`}</span>
            <button onClick={doSaveConflictCopy} disabled={busy} className="text-[10px] text-accent disabled:opacity-50">保存当前本机副本</button>
          </div>
          {copyFullAt > 0 && (
            <div className="text-[9.5px] text-amber-600/90 dark:text-amber-400/90 leading-relaxed" data-settings-conflict-copy-full>副本空间已满，现有副本都保留；当前设置仍在本机。</div>
          )}
          {conflictCopies.length > 0 && (
            <details className="text-[10px] text-brown-light/55">
              <summary className="cursor-pointer">查看并恢复本机副本</summary>
              <div className="mt-1 divide-y divide-cream-dark/20 dark:divide-white/10">
                {conflictCopies.map((copy) => (
                  <div key={copy.id} className="flex items-center justify-between gap-2 py-1.5">
                    <span>{agoText(copy.createdAt)} · {Math.round(copy.bytes / 1024)} KB</span>
                    <button onClick={() => void doRestoreConflictCopy(copy)} disabled={busy} className="shrink-0 text-accent disabled:opacity-50">恢复到本机</button>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}
      <div className="flex gap-2">
        <button onClick={doBackup} disabled={busy} className="flex-1 py-2 rounded-xl text-[11px] font-medium bg-accent/12 text-accent flex items-center justify-center gap-1.5 disabled:opacity-50">
          {busy ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />} 立即备份
        </button>
        <button onClick={doRestore} disabled={busy} className="flex-1 py-2 rounded-xl text-[11px] font-medium bg-cream-dark/20 dark:bg-white/6 text-brown flex items-center justify-center gap-1.5 disabled:opacity-50">
          {busy ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />} 用云端覆盖本机
        </button>
      </div>
      {note && <div className="text-[10px] text-brown-light/55 leading-relaxed break-all">{note}</div>}
      <Expl text="密钥和「详细查岗」共用；新档案打开30分钟内填好密钥会自动恢复，无需手动点。「用云端覆盖本机」会把本机当前设置换成云端那份并刷新页面，聊天记录不受影响。" />
      <CacheHeartbeatSyncNotice />
    </div>
  );
}

// ── 系统体检与自愈（2026-07-10 用户点名"像换号向导那样，小白没有AI也能操作"）──
// 一键把全链路查一遍(含封号铁律的静态IP保险丝)，红项旁边直接给修复按钮——
// 修复动作全部复用自助部署端点(pull-deploy/restart)，和AI用的是同一套，安全且不需要懂命令。
type DoctorItem = { name: string; state: 'ok' | 'warn' | 'fail'; detail: string; fix?: { label: string; restart: string } };
// 一五五〇批：真机错误账进体检页。七八〇批以来所有设备的白屏/JS报错都会回传服务器，
// 但账本只能拿管理密钥 curl 查看——机主在 App 里反而看不到自己设备出过什么错。
// 体检单加一项聚合灯（最近1小时有新增=黄），下方给最近几条的大白话明细。
type DeviceErrorRow = { at: number; lastAt: number; count: number; k: string; m: string; p?: string; v?: string;
  resumeObservation?: boolean; resumeFailure?: { at: number; s: string } };
const deviceErrorKindText = (k: string) => (k === 'render' ? '渲染崩溃' : k === 'rejection' ? '异步没接住' : 'JS报错');
// 取证类记录仍留在同一张账里，供排查使用，但不应在体检明细里伪装成 JS 错误。
// 服务端 stats 已将它们排除出可告警水位；这里同步把明细标签说清楚。
const deviceErrorKindDetailText = (k: string, observation?: boolean) => (observation === true ? '恢复取证'
  : k === 'kb' ? '键盘取证' : k === 'storage' ? '存储取证' : deviceErrorKindText(k));
// 一七三〇批：从"真机错误账"专用改成通用相对时刻文案（备份状态行也用）；纯改名无行为变化。
const agoText = (ts: number) => {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return `${s}秒前`;
  if (s < 3600) return `${Math.round(s / 60)}分钟前`;
  if (s < 86400) return `${Math.round(s / 3600)}小时前`;
  return `${Math.round(s / 86400)}天前`;
};
function SystemDoctor() {
  const [items, setItems] = useState<DoctorItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [fixNote, setFixNote] = useState('');
  const [deviceErrors, setDeviceErrors] = useState<DeviceErrorRow[] | null>(null);
  // 一八六〇批：键盘位移黑匣子读数（纯本机数据，点「读取」才加载）。
  const [kbBox, setKbBox] = useState<KbBoxEvent[] | null>(null);
  const key = () => (localStorage.getItem('peek-key') || '').trim();

  // ── 五八五〇批·接入密钥改由新设备开屏统一验证；设置页只显示本机记忆状态，不再二次索要或允许拆锁。──
  const keyVal = localStorage.getItem(KEY_LS) || '';
  const [lock, setLock] = useState<boolean | null>(null);
  const [orgBusy, setOrgBusy] = useState(false);
  const [orgNote, setOrgNote] = useState('');
  const [nextAccessKey, setNextAccessKey] = useState('');
  const [nextAccessKeyAgain, setNextAccessKeyAgain] = useState('');
  const [rotateKeyBusy, setRotateKeyBusy] = useState(false);
  const [rotateKeyNote, setRotateKeyNote] = useState('');
  useEffect(() => {
    fetch('/api/app-lock').then((r) => r.json()).then((d) => setLock(!!d?.enforce)).catch(() => setLock(null));
  }, []);
  const inspectClaudeOrg = async () => {
    const k = key();
    if (!k) { setOrgNote('先在上面填好接入密钥'); return; }
    setOrgBusy(true); setOrgNote('正在服务器现有登录态里只读查找…');
    try {
      // 这条尤其不能把接入密钥放 URL：反代/access log 常会记录查询串。只放请求头，响应也禁缓存。
      const r = await fetch('/api/admin/claude-organization', {
        cache: 'no-store',
        headers: { 'x-peek-key': k },
        signal: AbortSignal.timeout(25000),
      });
      const d = await r.json().catch(() => ({}));
      setOrgNote(r.ok && d?.organizationId
        ? `Organization ID：${d.organizationId}（服务器出口 ${d.exitIp}；未返回/复制token、未刷新登录）`
        : `没有取到：${d?.error || `HTTP ${r.status}`}`);
    } catch { setOrgNote('服务器暂时没连上，稍后再试；不会改用本机登录'); }
    setOrgBusy(false);
  };

  const rotateAccessKey = async () => {
    const current = key();
    const next = nextAccessKey.trim();
    const again = nextAccessKeyAgain.trim();
    if (!current) { setRotateKeyNote('先在开屏输入当前接入密钥，才能验证你有权限换钥'); return; }
    if (next.length < 12) { setRotateKeyNote('新接入密钥至少需要12个字符'); return; }
    if (next !== again) { setRotateKeyNote('两次输入的新接入密钥不一致'); return; }
    setRotateKeyBusy(true); setRotateKeyNote('正在验证旧钥匙并写入新密钥…');
    try {
      const response = await fetch('/api/admin/peek-key', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'x-peek-key': current },
        body: JSON.stringify({ newKey: next, confirmKey: again }),
        signal: AbortSignal.timeout(15000),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result?.ok !== true) {
        setRotateKeyNote(`⚠️ ${result?.error || `HTTP ${response.status}，密钥未改动`}`);
        setRotateKeyBusy(false);
        return;
      }
      // 服务器已经原子写入；当前设备立刻换成本地新钥匙，避免自动重启后被旧钥匙挡在开屏。
      localStorage.setItem(KEY_LS, next);
      localStorage.setItem('pgy-access-verified-v1', '1');
      setNextAccessKey(''); setNextAccessKeyAgain('');
      setRotateKeyNote('✅ 新密钥已保存，服务器将在安全窗口自动重启；本页面约4秒后刷新。电脑端指挥程序和其他设备也要改成同一把新钥匙。');
      window.setTimeout(() => { void navigateWhenVisible(); }, Math.max(3500, Number(result?.reloadAfterMs) || 4000));
    } catch (error: any) {
      setRotateKeyNote(`⚠️ 换钥请求未完成：${error?.name === 'TimeoutError' ? '服务器响应超时，请稍后体检确认，先不要重复提交' : (error?.message || '网络不通')}`);
      setRotateKeyBusy(false);
    }
  };

  const runCheck = async (preserveNote = false) => {
    setBusy(true); if (!preserveNote) setFixNote(''); setItems(null); setDeviceErrors(null);
    const out: DoctorItem[] = [];
    const timeout = (ms: number) => AbortSignal.timeout(ms);
    // ① 主后端
    try {
      const r = await fetch('/api/health', { signal: timeout(6000) });
      const d = await r.json().catch(() => ({}));
      out.push({ name: '主后端（App 的心脏）', state: r.ok ? 'ok' : 'fail', detail: r.ok ? '在线' : `不健康(HTTP ${r.status})`, fix: r.ok ? undefined : { label: '重启后端', restart: 'fall-server' } });
      const frontend = d?.frontend;
      out.push({
        name: '开屏与正式资源自动自愈',
        state: frontend?.healthy ? 'ok' : (frontend ? 'fail' : 'warn'),
        detail: frontend?.healthy
          ? `正式页面完整，白屏时服务器会自动复核并恢复${frontend?.repairCount > 0 ? `（已自动修复 ${frontend.repairCount} 次）` : ''}`
          : frontend ? '正式页面仍不完整；服务器正在自动恢复，可直接打开救援页，不必先进入设置' : '后端版本较旧，暂未返回前端自愈状态',
      });
    } catch { out.push({ name: '主后端（App 的心脏）', state: 'fail', detail: '连不上——App 大概率整体不可用', fix: { label: '重启后端', restart: 'fall-server' } }); }
    // ② Claude 桥接 + 静态IP保险丝（封号铁律，最重要的一项）
    try {
      const ss = useAppStore.getState().subscriptionService;
      if (ss?.baseUrl) {
        const r = await fetch('/api/sub-quota', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ baseUrl: ss.baseUrl, model: DEFAULT_CLAUDE_SUB_MODEL }), signal: timeout(12000) });
        const d = await r.json().catch(() => ({}));
        const rt = d?.stats?.runtime;
        if (!rt) out.push({ name: 'Claude 桥接', state: 'fail', detail: '桥接没在跑——Claude/GPT 订阅通道全断', fix: { label: '重启桥接', restart: 'cli-bridge' } });
        else if (rt.claudeProxyRequired && !rt.claudeProxy) out.push({ name: '⚠️ 静态IP保险丝', state: 'fail', detail: '代理保险丝掉了！此时 Claude 请求会被拒发（保险丝在保护你不裸IP），重启桥接即可恢复', fix: { label: '重启桥接', restart: 'cli-bridge' } });
        else {
          out.push({ name: '静态IP保险丝（防封号）', state: 'ok', detail: '在位——Claude 出站走静态代理' });
          const c5 = d?.claude5h;
          out.push({
            name: 'Claude 官方额度/账号状态',
            state: c5 ? (c5.remainPct > 10 ? 'ok' : 'warn') : 'warn',
            detail: c5
              ? `5小时窗口剩 ${c5.remainPct}%（${c5.resetIn}后刷新）`
              : '当前查不到额度：这不等于额度用完，也不能直接说会员到期。聊天若报 Not logged in/401 是令牌失效；Opus 被403/套餐权限拒绝才是会员或模型权限。',
          });
        }
      } else out.push({ name: 'Claude 桥接', state: 'warn', detail: '没配订阅服务，跳过检查' });
    } catch { out.push({ name: 'Claude 桥接', state: 'fail', detail: '查不到状态', fix: { label: '重启桥接', restart: 'cli-bridge' } }); }
    // ③ Supabase
    try {
      const { error } = await supabase.from('companion_state').select('id').limit(1);
      out.push({ name: 'Supabase（记忆云端）', state: error ? 'fail' : 'ok', detail: error ? '连不上——记忆读写会失败' : '在线' });
    } catch { out.push({ name: 'Supabase（记忆云端）', state: 'fail', detail: '连不上' }); }
    // ④ Ombre
    try {
      const d = await (await fetch('/api/ombre-health', { signal: timeout(8000) })).json();
      out.push({ name: 'Ombre（深层记忆脑）', state: d?.status === 'ok' ? 'ok' : 'warn', detail: d?.status === 'ok' ? `在线（${d?.buckets ?? '?'} 个记忆桶）` : '不在线（只影响name的深层召回，其余照常）' });
    } catch { out.push({ name: 'Ombre（深层记忆脑）', state: 'warn', detail: '不在线（只影响name的深层召回，其余照常）' }); }
    // ⑤ 查岗与备份（要密钥）
    try {
      const d = await (await fetch('/api/peek/status', { signal: timeout(6000) })).json();
      const captureAgeSec = typeof d?.lastCaptureAgeSec === 'number'
        ? d.lastCaptureAgeSec
        : (typeof d?.lastShotAgeSec === 'number' ? d.lastShotAgeSec : null);
      out.push({ name: '详细查岗配置', state: d?.configured ? 'ok' : 'warn', detail: d?.configured ? `已配置${captureAgeSec !== null ? `（最近截图 ${Math.round(captureAgeSec / 60)} 分钟前）` : '（还没有可核对的成功截图记录）'}` : `未配置：${d?.reason || ''}` });
    } catch { /* 跳过 */ }
    if (key()) {
      try {
        const d = await (await fetch(`/api/chat-backup/status?key=${encodeURIComponent(key())}`, { signal: timeout(8000) })).json();
        const en = useAppStore.getState().chatBackupEnabled;
        out.push({ name: '聊天备份', state: en ? (d?.lastPushError ? 'warn' : 'ok') : 'warn', detail: en ? `已开 · 仓库存了 ${d?.total ?? 0} 条${d?.lastPushError ? ` · 上次推送失败(${String(d.lastPushError).slice(0, 40)})` : ''}` : '开关没开（建议打开，防聊天丢失）' });
      } catch { /* 跳过 */ }
    }
    // ⑥ 真机错误账（一五五〇批）：密钥走请求头不进 URL（反代/access log 会记查询串）。
    if (key()) {
      try {
        const r = await fetch('/api/admin/client-errors?limit=30', { cache: 'no-store', headers: { 'x-peek-key': key() }, signal: timeout(8000) });
        const d = await r.json().catch(() => ({}));
        if (r.ok && d?.ok) {
          const st = d.stats || {};
          const rows: DeviceErrorRow[] = Array.isArray(d.errors) ? d.errors : [];
          setDeviceErrors(rows);
          out.push({
            name: '真机错误账（所有设备的报错回传）',
            state: (st.lastHour || 0) > 0 ? 'warn' : 'ok',
            detail: (st.total || 0) === 0
              ? '干净——最近没有任何设备上报过错误'
              : `在账 ${st.total} 条 · 最近1小时新增 ${st.lastHour} 条${st.lastAt ? ` · 最后一条 ${agoText(st.lastAt)}` : ''}${rows.length ? '，明细在下面' : ''}`,
          });
        }
      } catch { /* 后端旧版没有这个口就跳过 */ }
    }
    setItems(out);
    setBusy(false);
  };

  const runAutoRescue = async () => {
    setBusy(true); setItems(null); setFixNote('正在先按同一 requestId 找回已完成回复，再检查服务…');
    const localReply = await rescuePendingRepliesNow().catch(() => ({ checked: 0, recovered: 0, remaining: 0 }));
    const k = key();
    if (!k) {
      setFixNote(localReply.recovered > 0
        ? `✅ 已找回 ${localReply.recovered} 条现成回复；填好接入密钥后还可继续检查服务器`
        : '已核对本机回复；填好接入密钥后才能继续检查服务器');
      setBusy(false);
      return;
    }
    setFixNote('已核对同一条回复；正在只读判断，有在途回复就只等、不重启…');
    try {
      const response = await fetch('/api/admin/auto-rescue', {
        method: 'POST',
        headers: { 'x-peek-key': k },
        cache: 'no-store',
        signal: AbortSignal.timeout(120000),
      });
      const result = await response.json().catch(() => ({}));
      const executed = Array.isArray(result?.executed)
        ? result.executed.map((row: any) => String(row?.detail || row?.action || '')).filter(Boolean)
        : [];
      const deferred = Array.isArray(result?.plan?.deferred) ? result.plan.deferred : [];
      const blocked = Array.isArray(result?.plan?.blocked) ? result.plan.blocked : [];
      const localNote = localReply.recovered > 0
        ? [`已找回${localReply.recovered}条服务器已完成回复`]
        : localReply.remaining > 0 ? [`${localReply.remaining}条原请求仍在生成或等待找回`] : [];
      const notes = [...localNote, ...executed, ...deferred, ...blocked].filter(Boolean);
      setFixNote(response.ok
        ? `${result?.ok ? '✅ 自动自救完成' : '🟡 已安全停在边界'}${notes.length ? `：${notes.join('；')}` : '：全链路健康，不需要重启'}`
        : `⚠️ ${result?.error || `HTTP ${response.status}`}`);
    } catch (error: any) {
      setFixNote(`⚠️ 自动自救未完成：${error?.name === 'TimeoutError' ? '等待超过120秒，服务可能仍在安全恢复' : (error?.message || '网络中断')}`);
    }
    setBusy(false);
    window.setTimeout(() => { void runCheck(true); }, 1200);
  };

  const doFix = async (restart: string) => {
    if (!key()) { setFixNote('要先填一次接入密钥（漫游页「详细查岗」里那把），修复按钮才能用'); return; }
    setBusy(true); setFixNote(`正在重启 ${restart}…（约20秒）`);
    try {
      const r = await fetch(`/api/admin/pull-deploy?key=${encodeURIComponent(key())}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ restart }), signal: AbortSignal.timeout(120000),
      });
      const d = await r.json().catch(() => ({}));
      setFixNote(r.ok ? '✅ 已重启，20秒后自动重新体检…' : `⚠️ ${d?.error || '没成功'}`);
      if (r.ok) setTimeout(() => { void runCheck(); }, 20000);
    } catch (e: any) { setFixNote(`⚠️ ${e?.message || '失败'}`); }
    setBusy(false);
  };

  const updateApp = async () => {
    if (!key()) { setFixNote('要先填一次接入密钥（漫游页「详细查岗」里那把）'); return; }
    setBusy(true); setFixNote('正在拉取最新版本…');
    try {
      const r = await fetch(`/api/admin/pull-deploy?key=${encodeURIComponent(key())}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}), signal: AbortSignal.timeout(120000),
      });
      const d = await r.json().catch(() => ({}));
      setFixNote(r.ok ? `✅ ${String(d?.head || '已是最新').slice(0, 80)}——强刷一下页面就是新版` : `⚠️ ${d?.error || '没成功'}`);
    } catch (e: any) { setFixNote(`⚠️ ${e?.message || '失败'}`); }
    setBusy(false);
  };

  const dot = (s: DoctorItem['state']) => s === 'ok' ? '🟢' : s === 'warn' ? '🟡' : '🔴';
  return (
    <div className="space-y-2">
      <Expl text="“自动检查并修复”会先看正式资源、GPT/Claude队列、静态IP保险丝和Ombre；只修明确的本机故障。有回复正在生成或美国静态出口没通过时会安全停下，不重启、不重问模型、不清缓存和记忆。" />
      <button onClick={runAutoRescue} disabled={busy} className="w-full py-2.5 rounded-xl text-[11px] font-medium bg-accent/12 text-accent flex items-center justify-center gap-1.5 disabled:opacity-50">
        {busy ? <Loader2 size={12} className="animate-spin" /> : <HeartHandshake size={12} />} 自动检查并修复
      </button>
      <div className="flex gap-2">
        <button onClick={() => void runCheck()} disabled={busy} className="flex-1 py-2 rounded-xl text-[11px] font-medium bg-accent/12 text-accent flex items-center justify-center gap-1.5 disabled:opacity-50">
          {busy ? <Loader2 size={12} className="animate-spin" /> : <HeartHandshake size={12} />} 一键体检
        </button>
        <button onClick={updateApp} disabled={busy} className="flex-1 py-2 rounded-xl text-[11px] font-medium bg-cream-dark/20 dark:bg-white/6 text-brown flex items-center justify-center gap-1.5 disabled:opacity-50">
          {busy ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />} 拉取最新版本
        </button>
      </div>
      {/* 一九七批·常驻手动重启(用户0717实锤"哨兵推送让我去体检页重启，但页面没有重启按钮"——旧版按钮只挂在
          变红的检查项旁边，全绿时(比如只是开始吃交换内存)一个按钮都没有)。重启走 doFix 同一条路(要接入密钥)。 */}
      <div className="flex items-center gap-2">
        <span className="text-[9.5px] text-brown-light/40 shrink-0">收到"变卡/交换内存"提醒时：</span>
        <button onClick={() => doFix('fall-server')} disabled={busy} className="px-2.5 py-1 rounded-lg bg-cream-dark/20 dark:bg-white/6 text-brown text-[10px] disabled:opacity-50">
          重启主后端
        </button>
        <button onClick={() => void doFix('cli-bridge')} disabled={busy} className="px-2.5 py-1 rounded-lg bg-cream-dark/20 dark:bg-white/6 text-brown text-[10px] disabled:opacity-50">
          安全修复桥接
        </button>
      </div>
      {/* 五八五〇批·接入密钥在新设备开屏一次验证；这里不再重复输入或提供解锁口。 */}
      <div className="space-y-1.5 rounded-xl border border-cream-dark/25 dark:border-white/8 p-2.5">
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-brown font-medium shrink-0">接入密钥</span>
          <span className="flex-1 text-[9px] text-brown-light/45 leading-relaxed">
            {keyVal.trim() ? '本机已验证并记住，整站功能直接通用' : '本机尚未保存；重新打开时会停在开屏验证'}
          </span>
        </div>
        <MiniExpl text="新设备只在开屏输入一次。验证通过后，漫游、手腕、查岗、重启、额度让路线和 Ombre 导入都会自动共用，不再到设置里重复输入。" />
        <div className="border-t border-cream-dark/20 dark:border-white/6 pt-2 mt-1 space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-brown font-medium">更换接入密钥</span>
            <span className="text-[9px] text-brown-light/45 flex-1">旧钥匙只用于本次验证，不会在页面显示</span>
          </div>
          <input
            type="password"
            value={nextAccessKey}
            onChange={(e) => setNextAccessKey(e.target.value)}
            placeholder="粘贴新密钥（至少12个字符）"
            autoComplete="new-password"
            className="w-full rounded-lg bg-white/60 dark:bg-[#1c1a17] border border-cream-dark/25 dark:border-accent/10 px-2.5 py-2 text-[11px] font-mono text-brown focus:outline-none focus:border-accent/40"
          />
          <input
            type="password"
            value={nextAccessKeyAgain}
            onChange={(e) => setNextAccessKeyAgain(e.target.value)}
            placeholder="再粘贴一次确认"
            autoComplete="new-password"
            className="w-full rounded-lg bg-white/60 dark:bg-[#1c1a17] border border-cream-dark/25 dark:border-accent/10 px-2.5 py-2 text-[11px] font-mono text-brown focus:outline-none focus:border-accent/40"
          />
          <button onClick={() => void rotateAccessKey()} disabled={busy || rotateKeyBusy} className="w-full py-2 rounded-lg text-[10.5px] font-medium bg-rose-warm/12 text-rose-warm flex items-center justify-center gap-1.5 disabled:opacity-50">
            {rotateKeyBusy ? <Loader2 size={12} className="animate-spin" /> : <ShieldCheck size={12} />} 保存新密钥并自动重启
          </button>
          <MiniExpl text="服务器会先校验当前钥匙，再原子替换 PEEK_KEY，并按 Claude 静态出口保险丝走低风险重启；写入失败不会破坏旧钥匙。换完后电脑端 ./secrets/.env 和其他设备也要粘贴新钥匙。" />
          {rotateKeyNote && <div className="text-[9.5px] text-brown-light/60 leading-relaxed break-all">{rotateKeyNote}</div>}
        </div>
        <div className="flex items-center gap-2 pt-0.5">
          <span className="text-[10px] text-brown font-medium shrink-0">设备访问锁</span>
          <span className="text-[9px] text-brown-light/45 flex-1 leading-relaxed">
            {lock == null ? '状态暂时查不到；正式服务器会永久要求密钥' : '永久开启：没通过开屏验证的设备不能进入，也碰不到 App 数据接口'}
          </span>
          <span className="shrink-0 px-2.5 py-1 rounded-lg text-[10px] bg-accent/12 text-accent">永久开启</span>
        </div>
        <div className="flex items-center gap-2 border-t border-cream-dark/20 dark:border-white/6 pt-2 mt-1">
          <span className="text-[10px] text-brown font-medium flex-1">Claude Organization ID</span>
          <button onClick={inspectClaudeOrg} disabled={busy || orgBusy} className="shrink-0 px-2.5 py-1 rounded-lg text-[10px] bg-accent/12 text-accent disabled:opacity-50">
            {orgBusy ? '只读检查中…' : '从服务器安全查看'}
          </button>
        </div>
        <MiniExpl text="只读取服务器现有 Claude CLI 配置里的 organization ID；先核验指定美国静态出口，不登录新设备、不复制或展示OAuth token、不刷新凭证，也不会写进手册/日志。" />
        {orgNote && <div className="text-[9px] text-brown-light/55 leading-relaxed break-all">{orgNote}</div>}
      </div>
      {items && (
        <div className="space-y-1.5">
          {items.map((it) => (
            <div key={it.name} className="flex items-start gap-2 text-[10.5px]">
              <span className="shrink-0">{dot(it.state)}</span>
              <div className="flex-1 min-w-0">
                <span className="text-brown">{it.name}</span>
                <span className="text-brown-light/45">：{it.detail}</span>
              </div>
              {it.fix && (
                <button onClick={() => doFix(it.fix!.restart)} disabled={busy} className="shrink-0 px-2 py-0.5 rounded-lg bg-rose-warm/12 text-rose-warm text-[10px] disabled:opacity-50">
                  {it.fix.label}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {deviceErrors && deviceErrors.length > 0 && (
        <div className="space-y-1 rounded-xl border border-cream-dark/25 dark:border-white/8 p-2.5">
          <div className="text-[10px] text-brown font-medium">真机错误明细（新的在上，同一种错只记一行并计次数）</div>
          {deviceErrors.slice(0, 6).map((e, i) => (
            <div key={`${e.at}-${i}`} className="text-[9.5px] leading-relaxed text-brown-light/60 break-all">
              <span className="text-brown-light/40">{agoText(e.lastAt || e.at)}</span>
              <span className={`mx-1 px-1 rounded ${e.k === 'render' && e.resumeObservation !== true ? 'bg-rose-warm/15 text-rose-warm' : 'bg-cream-dark/25 dark:bg-white/8 text-brown-light/70'}`}>{deviceErrorKindDetailText(e.k, e.resumeObservation)}</span>
              {e.count > 1 && <span className="text-brown-light/40">×{e.count} </span>}
              <span className="text-brown-light/75">{String(e.m || '').slice(0, 90)}</span>
              {e.p ? <span className="text-brown-light/35">（页面 {String(e.p).slice(0, 24)}）</span> : null}
              {e.resumeObservation === false && e.resumeFailure && Number.isSafeInteger(e.resumeFailure.at)
                && e.resumeFailure.at >= e.at && e.resumeFailure.at <= (e.lastAt || e.at) && typeof e.resumeFailure.s === 'string'
                && <div data-device-merged-failure className="text-brown-light/60">{agoText(e.resumeFailure.at)} · 异常详情：{e.resumeFailure.s.slice(0, 220) || '异常栈未回传'}</div>}
            </div>
          ))}
          <MiniExpl text="这是所有设备上报到服务器的报错账本：手机白屏/闪退后来这里点一次体检，就能看到当时报了什么错，不用再连电脑抓日志。绿灯=最近一小时没有新增；账本只留错误头一句话，不含聊天内容。" />
        </div>
      )}
      {/* 一八六〇批：键盘位移黑匣子——聊天页键盘每次开合在本机记的纯几何账，
          键盘缝隙/页面回不了位这类"只有截图说不清"的问题，读数即可定位。 */}
      <div className="space-y-1 rounded-xl border border-cream-dark/25 dark:border-white/8 p-2.5">
        <div className="flex items-center gap-2">
          <div className="flex-1 text-[10px] text-brown font-medium">键盘位移黑匣子（这台设备的几何账）</div>
          <button onClick={() => setKbBox(readKbBoxEvents().slice(-10).reverse())} className="shrink-0 px-2 py-0.5 rounded-lg bg-cream-dark/20 dark:bg-white/8 text-brown-light/80 text-[10px]">读取</button>
          <button onClick={() => { clearKbBoxEvents(); setKbBox([]); }} className="shrink-0 px-2 py-0.5 rounded-lg bg-cream-dark/20 dark:bg-white/8 text-brown-light/50 text-[10px]">清空</button>
        </div>
        {kbBox && (kbBox.length === 0
          ? <div className="text-[9.5px] text-brown-light/50">还没有记录——去聊天页点一下输入框、开合一次键盘，再回来点「读取」。</div>
          : kbBox.map((e, i) => (
            <div key={`${e.t}-${i}`} className="text-[9.5px] leading-relaxed font-mono text-brown-light/60 break-all">{describeKbBoxEvent(e)}</div>
          )))}
        <MiniExpl text="聊天页每次开合键盘，这台设备会在本机记几笔纯几何数字（视口高度、平移量、补偿垫高等，不含任何聊天内容）。几何明显不对劲的帧（大缝/收起回不了位）会自动把这几个数字回传给Fall自己的服务器帮 AI 定位，同样零聊天内容。如果键盘和输入框之间又出现缝隙、或收起后页面回不了位，来这里点「读取」，把最上面几行原样发给窗口里的 AI——按数字定位，不用再靠截图猜。「缝≈0」就是严丝合缝，正数是留了缝，负数是输入框被键盘压住。" />
      </div>
      {fixNote && <div className="text-[10px] text-brown-light/55 leading-relaxed break-all">{fixNote}</div>}
    </div>
  );
}

// ── 充值直达（2026-07-10 用户："做成可自定义的，后面想充的也能加"）──
// 预置硅基流动/Claude订阅两条；名称+链接+备注 全可加改删，存 appStore(持久化)。
function RechargeLinksCard() {
  const links = useAppStore((s) => s.rechargeLinks);
  const setLinks = useAppStore((s) => s.setRechargeLinks);
  const [adding, setAdding] = useState(false);
  const [nm, setNm] = useState(''); const [url, setUrl] = useState(''); const [note, setNote] = useState('');
  const add = () => {
    const u = url.trim();
    if (!nm.trim() || !/^https?:\/\//.test(u)) return;
    setLinks([...links, { id: `${Date.now().toString(36)}`, name: nm.trim().slice(0, 30), url: u, note: note.trim().slice(0, 60) || undefined }]);
    setNm(''); setUrl(''); setNote(''); setAdding(false);
  };
  return (
    <div className="space-y-2">
      <Expl text="token/额度花完了来这里，两秒找到该充哪。名称和链接都能自己加改删。" />
      {links.map((l) => (
        <div key={l.id} className="flex items-center gap-2">
          <a href={l.url} target="_blank" rel="noreferrer" className="flex-1 min-w-0 rounded-xl border modal-line bg-cream-dark/10 dark:bg-white/4 px-3 py-2 active:scale-[0.99] transition no-underline">
            <div className="text-[11.5px] text-brown flex items-center gap-1.5"><Link2 size={11} className="text-accent/60 shrink-0" />{l.name}</div>
            {l.note && <div className="text-[9px] text-brown-light/40 mt-0.5 leading-relaxed">{l.note}</div>}
          </a>
          <button onClick={() => setLinks(links.filter((x) => x.id !== l.id))} className="shrink-0 p-1.5 text-brown-light/30 hover:text-rose-warm" title="删除">
            <Trash2 size={12} />
          </button>
        </div>
      ))}
      {adding ? (
        <div className="space-y-1.5 rounded-xl border modal-line bg-cream-dark/10 dark:bg-white/4 p-2.5">
          <input value={nm} onChange={(e) => setNm(e.target.value)} placeholder="名称（比如：XX中转站）" className="w-full rounded-lg bg-white/60 dark:bg-[#1c1a17] border border-cream-dark/25 dark:border-accent/10 px-2 py-1.5 text-[11px] text-brown focus:outline-none focus:border-accent/40" />
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="链接（https:// 开头，充值页/官网都行）" className="w-full rounded-lg bg-white/60 dark:bg-[#1c1a17] border border-cream-dark/25 dark:border-accent/10 px-2 py-1.5 text-[11px] font-mono text-brown focus:outline-none focus:border-accent/40" />
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="备注（可不填，比如：GPT角色走这家）" className="w-full rounded-lg bg-white/60 dark:bg-[#1c1a17] border border-cream-dark/25 dark:border-accent/10 px-2 py-1.5 text-[11px] text-brown focus:outline-none focus:border-accent/40" />
          <div className="flex gap-2">
            <button onClick={add} className="flex-1 py-1.5 rounded-lg bg-accent/12 text-accent text-[11px]">添加</button>
            <button onClick={() => setAdding(false)} className="flex-1 py-1.5 rounded-lg bg-cream-dark/20 dark:bg-white/6 text-brown-light/60 text-[11px]">取消</button>
          </div>
        </div>
      ) : (
        <button onClick={() => setAdding(true)} className="w-full py-1.5 rounded-lg text-[10px] text-brown-light/45 bg-cream-dark/15 dark:bg-white/5 flex items-center justify-center gap-1">
          <Plus size={11} /> 添加一个充值入口
        </button>
      )}
    </div>
  );
}

// ── 救急手册（2026-07-10 用户："完全不懂代码，害怕AI用不了之后项目出问题"）──
// 每种灾难场景一条：白话判断 + 不需要AI的解法（能一键的给按钮/命令给复制钮）。内容静态、离线可看。
const SOS_ITEMS: { title: string; body: string; cmd?: string; href?: string; hrefLabel?: string }[] = [
  {
    title: '角色无响应或流式卡住',
    body: '点击上方「一键强制脱困」清理挂起的流式槽位，或在「系统体检与自愈」中检查 API 连接配置。',
  },
  {
    title: '备份与恢复聊天记录',
    body: '在「设置 → 数据与隐私」中导出本地完整备份包，或开启自托管备份接口同步文本记录。',
  },
  {
    title: '重启自托管后端服务',
    body: '若自托管服务器无响应，可在服务器终端重启进程。',
    cmd: 'pm2 restart all',
  },
];
function SosGuide() {
  const [copied, setCopied] = useState('');
  return (
    <div className="space-y-2.5">
      <Expl text="收藏这一页：就算没有 AI 帮忙，照着做也能把项目救回来。内容离线可看。" />
      {SOS_ITEMS.map((it) => (
        <div key={it.title} className="rounded-xl border modal-line bg-cream-dark/10 dark:bg-white/4 p-2.5 space-y-1">
          <div className="text-[11px] text-brown font-medium">{it.title}</div>
          <div className="text-[10px] text-brown-light/55 leading-relaxed">{it.body}</div>
          {it.cmd && (
            <div className="flex items-center gap-2">
              <code className="flex-1 text-[9.5px] font-mono text-brown bg-white/60 dark:bg-[#1c1a17] border border-cream-dark/25 dark:border-accent/10 rounded-lg px-2 py-1 break-all">{it.cmd}</code>
              <button onClick={() => { void copyText(it.cmd!).then((ok) => { if (ok) { setCopied(it.cmd!); setTimeout(() => setCopied(''), 1500); } }); }} title="复制" className="shrink-0 p-1.5 rounded-lg bg-accent/12 text-accent">
                {copied === it.cmd ? <Save size={11} /> : <Copy size={11} />}
              </button>
            </div>
          )}
          {it.href && (
            <a href={it.href} className="inline-flex items-center rounded-lg bg-accent/12 px-2.5 py-1.5 text-[10px] text-accent">
              {it.hrefLabel || '打开'}
            </a>
          )}
        </div>
      ))}
    </div>
  );
}

// ── 顶层分区折叠卡（2026-07-10 用户点名"设置太杂乱，要一层套一层"）──
// 整页收纳成一列分区卡：进页只见标题行，点开哪张才展开哪张，里面还能再套第二层折叠。
// 内容组件原样嵌入，功能一个不少。
function SectionCard({ icon: Icon, title, sub, badge, collapseSignal, children }: {
  icon: any; title: string; sub: string; badge?: string; collapseSignal?: number; children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const contentId = useId();
  // 四七〇〇批·保存后智能折叠：只有「单一内容」的分区卡才接这个信号（保存完自动收起）；
  // 多项内容的分区卡一律不接、保持展开——用户12:04直令「禁一刀切」。信号=递增计数，0是初始不触发。
  useEffect(() => { if ((collapseSignal ?? 0) > 0) setOpen(false); }, [collapseSignal]);
  return (
    <div className="page-card overflow-hidden" style={{ padding: 0, borderRadius: '1rem 1.5rem 1rem 1.5rem' }}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={contentId} className="w-full flex items-center gap-3 px-4 py-3.5 active:scale-[0.99] transition-transform">
        <div className="w-9 h-9 rounded-xl bg-accent/10 flex items-center justify-center shrink-0"><Icon size={16} className="text-accent/60" /></div>
        <div className="flex-1 text-left">
          <div className="text-[13px] text-brown font-light">{title}</div>
          <div className="text-[10px] text-brown-light/45">{sub}</div>
        </div>
        {badge && <span className="text-[10px] text-brown-light/40 bg-cream-dark/20 dark:bg-[#252220] rounded-full px-2 py-0.5 shrink-0">{badge}</span>}
        <ChevronRight size={16} className={`text-brown-light/25 transition-transform ${open ? 'rotate-90' : ''}`} />
      </button>
      <MotionCollapse open={open} id={contentId}>
        <div className="px-3 pb-3 pt-2 space-y-3 border-t border-accent/10">
          {children}
        </div>
      </MotionCollapse>
    </div>
  );
}

// 一六三〇批：服务状态第四态 locked——设备锁(appLock)拦下探针 ≠ 服务挂了。
// 没填接入密钥的设备以前把 Supabase 红标「离线」（db-proxy 403 是按设计拦截，云端活得好好的），
// 把用户往「服务坏了」方向带。现在 401/403 单独归为「需接入密钥」，真离线仍红标零弱化。
type SvcStatus = 'checking' | 'online' | 'offline' | 'locked';

export function SettingsPage() {
  const [serverStatus, setServerStatus] = useState<SvcStatus>('checking');
  const [supabaseStatus, setSupabaseStatus] = useState<SvcStatus>('checking');
  const [ombreStatus, setOmbreStatus] = useState<SvcStatus>('checking');
  const [serviceVersions, setServiceVersions] = useState<ServiceVersions | null>(null);
  const darkMode = useAppStore((s) => s.darkMode);
  const setManualDarkMode = useAppStore((s) => s.setManualDarkMode);
  const autoNightMode = useAppStore((s) => s.autoNightMode);
  const toggleAutoNightMode = useAppStore((s) => s.toggleAutoNightMode);
  const autoNightStartMinute = normalizeNightMinute(useAppStore((s) => s.autoNightStartMinute), DEFAULT_NIGHT_START_MINUTE);
  const autoNightEndMinute = normalizeNightMinute(useAppStore((s) => s.autoNightEndMinute), DEFAULT_NIGHT_END_MINUTE);
  const setAutoNightSchedule = useAppStore((s) => s.setAutoNightSchedule);
  const timeAmbient = useAppStore((s) => s.timeAmbient);
  const toggleTimeAmbient = useAppStore((s) => s.toggleTimeAmbient);
  const motionEffects = useAppStore((s) => s.motionEffects);
  const setMotionEffects = useAppStore((s) => s.setMotionEffects);
  const barkKey = useAppStore((s) => s.barkKey);
  const setBarkKey = useAppStore((s) => s.setBarkKey);
  const settingsBg = usePageBg('page-bg-settings'); // 页面背景图日/夜各一套
  const setPage = useAppStore((s) => s.setPage);
  const apiConnections = useAppStore((s) => s.apiConnections);
  // 设置页主色（主题定制"设置页主色"）：只作用于设置页这棵子树的 --color-accent，白天/夜晚各存各的
  const settingsMain = useAppStore((s) => (s.darkMode === 'dark' ? s.themeColorsNight?.['settings-main'] : s.themeColors['settings-main']));
  const [barkInput, setBarkInput] = useState(barkKey);
  // 一二四〇批：换钥同步结果微提示（服务器六处存钥点的扇出报告，见 barkKeyPropagate.ts 头注）
  const [barkSyncNote, setBarkSyncNote] = useState('');
  const [barkTestBusy, setBarkTestBusy] = useState(false);
  // 四七〇〇批·保存后智能折叠：通知卡＝单一内容卡（只有 Bark 一件事）。扇出全路干净才收起；
  // 有「没成功/跳过」时保持展开，报告必须留在眼前（纪律16：不丢一二四〇批的既有反馈）。
  const [notifyCollapsePulse, setNotifyCollapsePulse] = useState(0);
  const { saved, flash, savedClass } = useSaveFlash();

  // 旧钥匙/恢复档可能只回到浏览器，本地“已配置”不代表服务器六处副本都还新。
  // 打开设置页时每6小时零模型自动对账一次；失败不记成功时间，下次打开继续补。
  useEffect(() => {
    if (!barkKey) return;
    const stampKey = 'pgy-bark-server-sync-at-v1';
    const previous = Number(localStorage.getItem(stampKey) || 0);
    if (Date.now() - previous < 6 * 60 * 60 * 1000) return;
    setBarkSyncNote('正在核对服务器各处 Bark 推送存档…');
    void propagateBarkKeyToServer().then((report) => {
      if (!report.failed.length) localStorage.setItem(stampKey, String(Date.now()));
      const bits = [`服务器推送存档已核对 ${report.ok.length} 处`];
      if (report.failed.length) bits.push(`没成功：${report.failed.join('、')}（下次打开会继续补）`);
      if (report.skipped.length) bits.push(`跳过：${report.skipped.join('、')}`);
      setBarkSyncNote(bits.join('；'));
    }).catch(() => setBarkSyncNote('服务器 Bark 存档这次没有核对成功，下次打开会继续补'));
  }, [barkKey]);

  const testBark = async () => {
    const key = barkInput.trim();
    if (!key) { setBarkSyncNote('先填 Bark Key 再测试'); return; }
    setBarkTestBusy(true);
    setBarkSyncNote('正在从服务器发送一条 Bark 测试消息…');
    try {
      const response = await fetch('/api/bark/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ barkKey: key }),
        signal: AbortSignal.timeout(10_000),
      });
      const payload = await response.json().catch(() => ({}));
      setBarkSyncNote(response.ok && payload?.ok
        ? '✅ Bark 服务已接收测试；若手机仍没弹，请检查 Bark App 的系统通知权限、专注模式和该设备 Key'
        : `⚠️ ${payload?.error || `Bark 测试返回 ${response.status}`}`);
    } catch {
      setBarkSyncNote('⚠️ 服务器这次没有连通 Bark，请稍后再试');
    } finally {
      setBarkTestBusy(false);
    }
  };

  const checkServer = async () => {
    const pageCheck = beginPageCheck();
    setServerStatus('checking');
    try {
      // 相对地址：本地走 Vite proxy、服务器走同源，自动适应任何 host/port（不再写死 :3001）
      const res = await fetch(`/api/health`, { signal: AbortSignal.timeout(5000) });
      if (!pageCheck.active()) return;
      if (res.status === 401 || res.status === 403) { setServerStatus('locked'); return; } // 一六三〇批：锁≠挂
      setServerStatus(res.ok ? 'online' : 'offline');
      if (res.ok) {
        const versions = await fetchServiceVersions(AbortSignal.timeout(4000));
        if (pageCheck.active() && versions) setServiceVersions(versions);
      }
    } catch { if (pageCheck.active()) setServerStatus('offline'); }
    finally { pageCheck.finish(); }
  };

  const checkSupabase = async () => {
    const pageCheck = beginPageCheck();
    setSupabaseStatus('checking');
    try {
      const { error } = await supabase.from('companion_state').select('id').limit(1);
      if (!pageCheck.active()) return;
      if (error) throw error;
      setSupabaseStatus('online');
    } catch {
      if (!pageCheck.active()) return;
      // 一六三〇批：supabase 客户端走 db-proxy，设备锁 403 时报错形状与真断线难分——
      // 失败后轻量补探一次 /api/db-token（记忆链同一道门）拿精确 HTTP 状态：401/403=这台设备缺钥匙
      // （服务器还活着才拦得了你），其余才是真离线。常态在线路径零新增请求。
      try {
        const probe = await fetch('/api/db-token', { signal: AbortSignal.timeout(5000) });
        if (!pageCheck.active()) return;
        if (probe.status === 401 || probe.status === 403) { setSupabaseStatus('locked'); return; }
      } catch { /* 服务器整个打不通 → 按离线报 */ }
      if (pageCheck.active()) setSupabaseStatus('offline');
    }
    finally { pageCheck.finish(); }
  };

  const checkOmbre = async () => {
    const pageCheck = beginPageCheck();
    setOmbreStatus('checking');
    const once = async (): Promise<'online' | 'locked' | 'fail'> => {
      const res = await fetch(`/api/ombre-health`, { signal: AbortSignal.timeout(8000) });
      if (res.status === 401 || res.status === 403) return 'locked'; // 一六三〇批：锁≠挂（该口将来上锁也不误报）
      if (!res.ok) return 'fail';
      const data = await res.json();
      return data.status === 'ok' ? 'online' : 'fail';
    };
    // 单次失败先别急着报离线：等2秒重试一次（Ombre 在 1.6G 小内存机上偶尔喘口气，一次超时≠真挂了）
    try {
      try {
        const r1 = await once();
        if (!pageCheck.active()) return;
        if (r1 !== 'fail') { setOmbreStatus(r1); return; }
      } catch { /* 活跃页面继续正常重试 */ }
      if (!pageCheck.active() || !await pageCheck.wait(2000)) return;
      try {
        const r2 = await once();
        if (pageCheck.active()) setOmbreStatus(r2 === 'fail' ? 'offline' : r2);
      } catch { if (pageCheck.active()) setOmbreStatus('offline'); }
    } finally { pageCheck.finish(); }
  };

  // 状态检查：进设置页时查一次 + 右上角/服务状态里的刷新钮手动查。
  // ⚠️不要加定时自动重查（2026-07-10 用户明确：别在没必要的事上增加服务器负担）；
  // 防假警报靠 checkOmbre 里的"失败2秒后重试一次"，不靠轮询。
  useEffect(() => { checkServer(); checkSupabase(); checkOmbre(); }, []);

  const StatusDot = ({ status }: { status: string }) => {
    if (status === 'checking') return <Loader2 size={14} className="animate-spin text-brown-light/40" />;
    if (status === 'online') return <Wifi size={14} className="text-mint" />;
    if (status === 'locked') return <Lock size={14} className="text-gold" />; // 一六三〇批：琥珀锁≠红色离线
    return <WifiOff size={14} className="text-rose-warm" />;
  };

  const statusLabel = (s: string) => s === 'checking' ? '检查中...' : s === 'online' ? '在线' : s === 'locked' ? '需接入密钥' : '离线';

  const refreshAll = () => { checkServer(); checkSupabase(); checkOmbre(); };

  const onlineCount = [serverStatus, supabaseStatus, ombreStatus].filter((s) => s === 'online').length;
  // 一六三〇批：被设备锁拦下的不算离线也不算在线，徽章单独点一句，免得「2/3」看着像坏了一个
  const lockedCount = [serverStatus, supabaseStatus, ombreStatus].filter((s) => s === 'locked').length;
  const svcBadge = `${onlineCount}/3 在线${lockedCount ? `·${lockedCount}待解锁` : ''}`;

  // ── 设置页信息架构（重构）──
  // ① 个人资料 → ② 外观与显示 → ③ 聊天与模型 → ④ 记忆与额度 → ⑤ 图片与语音 → ⑥ 通知与自动化 → ⑦ 数据与隐私 → ⑧ 维护与诊断
  // 相关卡片归组进合并卡/NestGroup 套娃，减少平铺；功能一个不少（含新增的"备份与恢复"入口）。
  return (
    // v4-page-bg：与首页/空间页读同一个页面背景变量 --v4-bg（主题定制"页面背景"色，日夜各一套；没自定义走默认渐变）
    <div className="h-full overflow-hidden geo-pattern v4-page-bg relative isolate" style={{
      ...(settingsMain ? ({ '--color-accent': settingsMain } as React.CSSProperties) : {}),
      backgroundImage: settingsBg ? 'none' : undefined,
    }}>
      <div className="settings-compact absolute inset-0 overflow-y-auto p-4 pb-28 space-y-3">
      <svg className="absolute right-8 bottom-32 w-16 h-16 opacity-[0.02] dark:opacity-[0.035] pointer-events-none" viewBox="0 0 24 24">
        <path d="M12 2 C12.3 9 9 12.3 2 12 C9 12.3 12.3 15 12 22 C12 15 15 12.3 22 12 C15 12 12 9 12 2Z" fill="currentColor" className="text-accent"/>
      </svg>

      <div className="flex items-center justify-between relative z-[1]">
        <h2 className="font-display text-[2.4rem] font-normal hero-title tracking-[0.04em] leading-none flex items-center gap-2.5">
          <Settings size={20} className="text-brown-light/45" strokeWidth={1.3} />
          Settings
        </h2>
        <button onClick={refreshAll} title="刷新设置状态" aria-label="刷新设置状态" className="p-2 rounded-xl bg-white dark:bg-[#1c1a17] shadow-sm text-brown-light/40 hover:text-brown transition-colors">
          <RefreshCw size={16} />
        </button>
      </div>

      <div className="relative z-[1] space-y-3">
        {/* ① 个人资料 */}
        <UserProfileCard />

        {/* ② 外观与显示：只放日夜/氛围/动效四个开关。用户 10-16：主题定制与高级渲染不是「动态效果」的分支，
            要和这张卡并列成顶层卡，所以它们挪到下面单独成卡。 */}
        <SectionCard icon={Palette} title="外观与显示" sub="夜间模式 · 自动切换 · 时间氛围 · 动态效果">
        <div className="space-y-3 px-1 pt-1">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              {darkMode === 'dark' ? <Moon size={14} className="text-accent/60" /> : <Sun size={14} className="text-accent/60" />}
              <span className="text-[12px] text-brown">夜间模式</span>
            </div>
            <ToggleSwitch
              testId="toggle-night-mode"
              label={darkMode === 'dark' ? '切换到白天模式' : '切换到夜间模式'}
              checked={darkMode === 'dark'}
              onCheckedChange={() => {
                // 选择日间/夜间会同步关闭自动切换，并清掉旧版“仅当天有效”的标记。
                try { localStorage.removeItem('fall-dark-manual-day'); } catch { /* 主档与 IDB 影子仍保存选择。 */ }
                setManualDarkMode(darkMode === 'dark' ? 'light' : 'dark');
              }}
            />
          </div>
          <div className="h-[0.5px] bg-cream-dark/20 dark:bg-accent/8" />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Moon size={14} className="text-accent/50" />
              <span className="text-[12px] text-brown">自动切换</span>
              <span className="text-[10px] text-brown-light/45">{String(Math.floor(autoNightStartMinute / 60)).padStart(2, '0')}:{String(autoNightStartMinute % 60).padStart(2, '0')}-{String(Math.floor(autoNightEndMinute / 60)).padStart(2, '0')}:{String(autoNightEndMinute % 60).padStart(2, '0')}</span>
            </div>
            <ToggleSwitch
              testId="toggle-auto-night-mode"
              label={autoNightMode ? '关闭自动日夜切换' : '开启自动日夜切换'}
              checked={autoNightMode}
              onCheckedChange={() => {
                // 重新打开自动昼夜=用户把决定权交回自动——清掉"今天人工定过"标记立即恢复自动切换
                try { localStorage.removeItem('fall-dark-manual-day'); } catch { /* 清不掉也无妨 */ }
                toggleAutoNightMode();
              }}
            />
          </div>
          <div className="grid grid-cols-2 gap-2 pl-6">
            {([['开始夜间', autoNightStartMinute, true], ['结束夜间', autoNightEndMinute, false]] as const).map(([label, value, isStart]) => (
              <label key={label} className="flex items-center justify-between gap-2 rounded-xl bg-cream-dark/10 px-2.5 py-2 text-[10px] text-brown-light/55">
                <span>{label}</span>
                <input
                  type="time"
                  value={`${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`}
                  onChange={(event) => {
                    const [hours, minutes] = event.target.value.split(':').map(Number);
                    if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return;
                    setAutoNightSchedule(isStart ? hours * 60 + minutes : autoNightStartMinute, isStart ? autoNightEndMinute : hours * 60 + minutes);
                  }}
                  aria-label={label}
                  className="w-[4.7rem] rounded-lg border border-cream-dark/25 bg-white/55 px-1.5 py-1 text-center text-[11px] text-brown dark:border-white/10 dark:bg-white/[0.04]"
                />
              </label>
            ))}
          </div>
          <div className="h-[0.5px] bg-cream-dark/20 dark:bg-accent/8" />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 min-w-0">
              <Clock size={14} className="text-accent/50 shrink-0" />
              <div className="min-w-0">
                <span className="text-[12px] text-brown">时间氛围底色</span>
                <div className="text-[10px] text-brown-light/45 leading-tight">随真实时间叠一层极淡色温：清晨微冷·黄昏微暖·深夜更沉</div>
              </div>
            </div>
            <ToggleSwitch
              checked={timeAmbient}
              onCheckedChange={() => toggleTimeAmbient()}
              label={timeAmbient ? '关闭时间氛围底色' : '开启时间氛围底色'}
            />
          </div>
          <div className="h-[0.5px] bg-cream-dark/20 dark:bg-accent/8" />
          {/* 八〇〇批·动态效果总开关：管全部装饰性动画与环境氛围层；感觉卡顿/想省电可关 */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles size={14} className="text-accent/50 shrink-0" />
              <div className="min-w-0">
                <span className="text-[12px] text-brown">动态效果</span>
                <div className="text-[10px] text-brown-light/45 leading-tight">呼吸·旋转·飘散·交互回弹等装饰动画；觉得卡可关</div>
                <Expl text={<>管的是<b>装饰性动画</b>：漫游/玩手机的呼吸光、状态呼吸点、氛围星、流星、Fall种子飘散、柔光光斑、水波纹，以及旋转摆动类（顶栏漫游罗盘摆动、背景四芒星缓转、漫游卡种子微景）和交互回弹类（开关圆点压扁回弹、删除待确认摇头、保存成功弹跳）。关掉后它们全部静止、氛围层直接不渲染——旧手机/电量低时更省性能省电；开关、保存这些操作仍有颜色/滑动反馈，只是没有"花活"。<b>不影响功能</b>：加载转圈、「正在输入」小点、页面切换淡入这些提示动画照常，聊天记忆额度全都无关。系统开了「减少动态效果」（辅助功能）时这里也会自动静止。默认开。</>} />
              </div>
            </div>
            <ToggleSwitch
              testId="toggle-motion-effects"
              checked={motionEffects}
              onCheckedChange={() => setMotionEffects(!motionEffects)}
              label={motionEffects ? '关闭动态效果' : '开启动态效果'}
            />
          </div>
        </div>
        </SectionCard>

        {/* ②b 主题定制：与「外观与显示」并列的顶层卡（自带折叠头） */}
        <UnifiedThemeEditor />

        {/* ②c 高级渲染：顶层入口卡，外形与分区卡头一致（图标 · 标题/副标题 · 右箭头） */}
        <button
          onClick={() => setPage('advanced-rendering')}
          data-settings-top-card="advanced-rendering"
          className="page-card w-full flex items-center gap-3 active:scale-[0.99] transition-transform"
          style={{ padding: '0.875rem 1rem', borderRadius: '1rem 1.5rem 1rem 1.5rem' }}
        >
          <div className="w-9 h-9 rounded-xl bg-lavender/10 flex items-center justify-center shrink-0"><Braces size={16} className="text-lavender/70" /></div>
          <div className="flex-1 text-left">
            <div className="text-[13px] text-brown font-light">高级渲染</div>
            <div className="text-[10px] text-brown-light/45">HTML / CSS · JavaScript · TavoJS · 公式</div>
          </div>
          <ChevronRight size={16} className="text-brown-light/25" />
        </button>

        {/* ③ 聊天与模型：只放决定“角色用哪条聊天线路”的内容 */}
        <SectionCard icon={Link2} title="聊天与模型" sub="API 连接 · 系统AI · 订阅账号 · 充值" badge={apiConnections.length > 0 ? `${apiConnections.length} 条连接` : undefined}>
          <button
            onClick={() => setPage('api-connections')}
            className="w-full flex items-center gap-3 px-1 py-1.5 active:scale-[0.99] transition-transform"
          >
            <div className="w-9 h-9 rounded-xl bg-accent/10 flex items-center justify-center shrink-0">
              <Link2 size={16} className="text-accent/60" />
            </div>
            <div className="flex-1 text-left">
              <div className="text-[13px] text-brown font-light">API 连接</div>
              <div className="text-[10px] text-brown-light/45">中转站 / 多模型接入</div>
            </div>
            {apiConnections.length > 0 && (
              <span className="text-[10px] text-brown-light/40 bg-cream-dark/20 dark:bg-[#252220] rounded-full px-2 py-0.5">
                {apiConnections.length}
              </span>
            )}
            <ChevronRight size={16} className="text-brown-light/25" />
          </button>
          <div className="border-t border-accent/10" />
          <SystemAiCard embedded />
          <div className="border-t border-accent/10" />
          <ReloginWizard />
          <NestGroup icon={Coins} tint="#c8a470" title="充值直达" sub="额度花完两秒找到充哪 · 可自定义添加" badge={`${useAppStore.getState().rechargeLinks.length} 个`}>
            <RechargeLinksCard />
          </NestGroup>
        </SectionCard>

        {/* ④ 记忆与额度：钱和记忆放在相邻层级，排查“为什么贵/为什么没想起”不用跨区找 */}
        <SectionCard icon={Brain} title="记忆与额度" sub="Token 总账 · 记忆缓存 · 巡检 · 召回体检">
          <TokenManagementCard />
          <MemoryCacheCard />
          <MemoryInspectCard />
          <MemoryCheckupCard />
          <MemoryRecallPreviewCard />
        </SectionCard>

        {/* ⑤ 图片与语音：从聊天线路里拆出，避免把媒体能力误认成角色连接 */}
        <SectionCard icon={Image} title="图片与语音" sub="生图服务 · 语音合成">
          <ImageServiceCard embedded />
          <div className="border-t border-accent/10" />
          <TtsCard />
        </SectionCard>

        {/* ⑥ 通知与自动化 */}
        <SectionCard icon={Bell} title="通知与自动化" sub="Bark 推送 · 云端命令" badge={barkKey ? 'Bark 已配置' : undefined} collapseSignal={notifyCollapsePulse}>
          <div className="space-y-3 px-1 pt-1">
            <div className="flex gap-2">
              <input value={barkInput} onChange={(e) => setBarkInput(e.target.value)} placeholder="Bark Key..." className="flex-1 min-w-0 bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-sm border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40 transition-colors" />
              <button onClick={() => {
                setBarkKey(barkInput.trim()); flash();
                // 一二四〇批：只存本地会让服务器侧六处存钥点（唤醒/漫游/督促台/续费/宠物/日规划＋两个哨兵）拿死钥静默失败，
                // 保存即扇出同步；失败/跳过如实提示，用户能看出哪路没跟上。
                setBarkSyncNote('正在同步服务器各处推送存档…');
                void propagateBarkKeyToServer().then((rep) => {
                  const bits = [`服务器推送存档已同步 ${rep.ok.length} 处`];
                  if (rep.failed.length) bits.push(`没成功：${rep.failed.join('、')}（稍后再存一次即可）`);
                  if (rep.skipped.length) bits.push(`跳过：${rep.skipped.join('、')}（本机没配 peek 密钥）`);
                  setBarkSyncNote(bits.join('；'));
                  window.setTimeout(() => setBarkSyncNote(''), 10000);
                  // 四七〇〇批：全路同步干净（零失败零跳过）→让成功报告亮1.5秒再自动收起本卡；
                  // 任一路没跟上→不收，「哪路没跟上」留在眼前。
                  if (!rep.failed.length && !rep.skipped.length) window.setTimeout(() => setNotifyCollapsePulse((n) => n + 1), 1500);
                });
              }} className={`shrink-0 px-3 py-2 bg-accent text-white rounded-xl text-xs font-medium ${saved ? savedClass : ''}`}>{saved ? '已保存 ✓' : '保存'}</button>
            </div>
            <div className="flex items-center justify-between gap-2">
              {barkKey
                ? <div className="text-[10px] text-mint flex items-center gap-1"><Wifi size={10} /> 浏览器已配置</div>
                : <div className="text-[10px] text-brown-light/35">还没有 Bark Key</div>}
              <button
                type="button"
                disabled={barkTestBusy || !barkInput.trim()}
                onClick={() => void testBark()}
                className="inline-flex items-center gap-1 rounded-full border border-accent/20 bg-accent/8 px-2.5 py-1 text-[10px] text-accent disabled:opacity-40"
              >
                {barkTestBusy ? <Loader2 size={10} className="animate-spin" /> : <Bell size={10} />}
                {barkTestBusy ? '测试中…' : '发一条测试 Bark'}
              </button>
            </div>
            {barkSyncNote && <div className="text-[10px] text-brown-light/40">{barkSyncNote}</div>}
            <Expl text="换新钥匙后在这里保存一次，会自动同步到服务器的唤醒、漫游、督促台、续费提醒、宠物与日规划推送；其他设备仍需各自重填。" />
          </div>
          <div className="border-t border-accent/10" />
          <CloudCommandPanel />
        </SectionCard>

        {/* ⑦ 数据与隐私：备份/恢复、访问保护与清理都归到这里 */}
        <SectionCard icon={Database} title="数据与隐私" sub="锁屏密码 · 备份恢复 · 数据保险 · 清理重复">
          <button
            onClick={() => setPage('backup')}
            className="w-full flex items-center gap-3 px-1 py-1.5 active:scale-[0.99] transition-transform"
          >
            <div className="w-9 h-9 rounded-xl bg-accent/10 flex items-center justify-center shrink-0">
              <HardDrive size={16} className="text-accent/60" />
            </div>
            <div className="flex-1 text-left">
              <div className="text-[13px] text-brown font-light">备份与恢复</div>
              <div className="text-[10px] text-brown-light/45">聊天 / 记忆 / 设置的导出与导入</div>
            </div>
            <ChevronRight size={16} className="text-brown-light/25" />
          </button>
          {/* 二四八〇批·安全网址搬家：语音输入(网页麦克风)苹果只给HTTPS，从这里整套搬过去 */}
          <NestGroup icon={ShieldCheck} tint="#6aab8e" title="搬家到安全网址（语音输入用）" sub="HTTPS 网址 · 资料原样带走 · 一次就好" badge={window.location.protocol === 'https:' ? '已在安全网址' : undefined}>
            <SecureOriginMoveCard />
          </NestGroup>
          {/* 二五七批·锁屏密码（用户0719晚点名）：隐私类，归数据分区最上一格 */}
          <NestGroup icon={Lock} tint="#8a7f6d" title="锁屏密码" sub="进App要输数字密码 · 苹果风十宫格 · 日夜跟主题" badge={useAppStore.getState().pinLockEnabled ? '已开' : undefined}>
            <PinLockCard />
          </NestGroup>
          <NestGroup icon={ShieldCheck} tint="#6aab8e" title="本机数据保险栓" sub="让浏览器承诺不悄悄清掉聊天记录（持久存储）">
            <StoragePersistCard />
          </NestGroup>
          <NestGroup icon={HardDrive} tint="#5f9dcc" title="聊天备份 · GitHub 私有仓库" sub="每12小时增量备份聊天文本，一键恢复（默认关）" badge={useAppStore.getState().chatBackupEnabled ? '已开' : undefined}>
            <ChatBackupCard />
          </NestGroup>
          {/* 四三二〇批·设置档云保险：主题/透明模糊/角色/主页自定义自动存服务器，换网址/清缓存自动拉回 */}
          <NestGroup icon={ShieldCheck} tint="#b58a6b" title="设置云保险" sub="主题·透明度·角色等设置自动备份，换网址/清缓存自动恢复（默认开）" badge={useAppStore.getState().settingsCloudBackupEnabled ? '已开' : undefined}>
            <SettingsCloudBackupCard />
          </NestGroup>
          <NestGroup icon={Trash2} tint="#c07058" title="清理重复数据" sub="扫描并清掉早期 bug 堆的重复内容（非破坏性）">
            <DedupCard embedded />
          </NestGroup>
        </SectionCard>

        {/* ⑧ 维护与诊断：危险操作和排障统一放最底 */}
        <SectionCard icon={Wrench} title="维护与诊断" sub="自动修复 · 系统体检 · 救急 · 服务状态" badge={svcBadge}>
          {/* 一六三〇批b：给下方「服务状态」的锁定指路按钮当滚动锚——密钥统一入口(二〇一批)在体检区里 */}
          <div id="sys-doctor-key-anchor">
            <NestGroup icon={HeartHandshake} tint="#6aab8e" title="系统体检与自愈" sub="白屏无需进设置；服务器先自动修，这里可查结果和手动复核" defaultOpen>
              <SystemDoctor />
            </NestGroup>
          </div>
          <NestGroup icon={BookMarked} tint="#c07058" title="救急手册（没有 AI 也能自救）" sub="每种灾难场景一条白话解法，离线可看">
            <SosGuide />
          </NestGroup>
          <NestGroup icon={RefreshCw} tint="#6aab8e" title="回复防卡顿" sub="断流自动找回 · 同请求去重 · 默认开启" badge="推荐15秒">
            <ReplyRecoveryCard />
          </NestGroup>
          <ForceUnstickCard embedded />
          <div className="border-t border-accent/10" />
            <NestGroup icon={Server} tint="#5f9dcc" title="服务状态" sub="后端 · Supabase · Ombre（手动刷新，不自动查）" badge={svcBadge}>
              <div className="space-y-0">
                {[
                  { label: '后端服务', icon: Server, status: serverStatus },
                  { label: 'Supabase', icon: Database, status: supabaseStatus },
                  { label: 'Ombre', icon: Brain, status: ombreStatus },
                ].map((item, i, arr) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.label}>
                      <div className="flex items-center gap-3 py-2">
                        <Icon size={15} className="text-accent/50" />
                        <span className="text-[12px] text-brown flex-1">{item.label}</span>
                        <div className="flex items-center gap-1.5">
                          <StatusDot status={item.status} />
                          <span className="text-[10px] text-brown-light/40">{statusLabel(item.status)}</span>
                        </div>
                      </div>
                      {i < arr.length - 1 && <div className="h-[0.5px] bg-cream-dark/15 dark:bg-accent/6" />}
                    </div>
                  );
                })}
                {lockedCount > 0 && (
                  // 一六三〇批b：光说「需接入密钥」不给路等于让用户自己猜——指路按钮滚到体检区（密钥统一入口）
                  <button
                    onClick={() => document.getElementById('sys-doctor-key-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                    className="w-full mt-1.5 py-1.5 rounded-xl text-[10px] text-gold/90 bg-gold/8 border border-gold/15 flex items-center justify-center gap-1"
                  >
                    <Lock size={10} /> {lockedCount}项被设备锁拦住——点我去「系统体检与自愈」填一次接入密钥
                  </button>
                )}
                <button onClick={refreshAll} className="w-full mt-1.5 py-1.5 rounded-xl text-[10px] text-brown-light/45 bg-cream-dark/15 dark:bg-[#252220] flex items-center justify-center gap-1">
                  <RefreshCw size={10} /> 重新检查
                </button>
              </div>
            </NestGroup>

        </SectionCard>

        <button
          type="button"
          data-settings-shell-switch="abyssal_v2"
          onClick={() => useAppStore.getState().setUiShellMode('abyssal_v2')}
          className="page-card w-full flex items-center gap-3 text-left active:scale-[0.99] transition-transform"
          style={{ padding: '0.875rem 1rem', borderRadius: '1rem 1.5rem 1rem 1.5rem' }}
        >
          <div className="w-9 h-9 rounded-xl bg-[#242e7d]/15 dark:bg-[#3b44b3]/25 flex items-center justify-center shrink-0">
            <Sparkles size={16} className="text-[#2e388e] dark:text-[#7c90ff]" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[13px] text-brown font-light">切换至 Lapis 新前端</div>
            <div className="text-[10px] text-brown-light/45 truncate">ASCII 数字解构 × 皇家蓝宝石 3D 界面 · 设置最底层方块可随时切回旧前端</div>
          </div>
          <ChevronRight size={16} className="text-brown-light/25 shrink-0" />
        </button>

        {/* 每页调色（2026-07-10）：右下角淡入口，本页颜色就地改、当场看见 */}
        <div className="flex justify-end px-1">
          <ColorEditPill page="settings" />
        </div>

        <div className="text-center pt-6 pb-4 opacity-30">
          <div className="text-[11px] text-brown-light font-display italic tracking-[0.15em]">Lapis · Lapis</div>
          <div className="text-[9px] text-brown-light/60 mt-0.5 font-display italic">since 2026.01.01</div>
          <div className="text-[8px] text-brown-light/45 mt-1 font-mono tracking-wider">v1.2.0 · App构建 {typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__ : '—'}（北京）</div>
          <div className="text-[8px] text-brown-light/40 mt-0.5 font-mono tracking-wide">{serviceVersionLine('主后端', serviceVersions?.server)}</div>
          <div className="text-[8px] text-brown-light/40 mt-0.5 font-mono tracking-wide">{serviceVersionLine('Claude桥接', serviceVersions?.bridge)}</div>
        </div>


        {/* ⑨ 新旧前端双壳无损切换入口（放在设置页底部） */}

      </div>
    </div>
    </div>
  );
}
