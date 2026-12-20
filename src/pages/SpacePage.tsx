import { useState, useEffect, useCallback, useRef, createContext, useContext } from 'react';
import { createPortal } from 'react-dom';
import {
  Heart, Brain,
  Smile, Sparkles,
  Music, BookOpenCheck,
  PiggyBank,
  Calendar, RefreshCw, Clock,
  ImagePlus, X, ChevronRight, Move, Plus, Pencil, Check, Folder, LayoutGrid,
  Type, Minus as MinusIcon, MoreHorizontal, Waves, Scan, Flower2, Wand2,
  Equal, Diamond, Mountain, Brackets, Grip,
} from 'lucide-react';
import { useAppStore, useSpaceLineBg } from '../stores/appStore';
import { supabase } from '../utils/supabase';
import { bjShift, bjDayCountFrom } from '../utils/bjTime.ts';
import { TileMenu, usePageUploader } from '../components/TileMenu';
import { readImageScaled } from '../utils/image';
import { useChatStore } from '../stores/chatStore';
import { SummaryGenerateModal } from '../components/SummaryGenerateModal';
import { ColorEditPill } from '../components/PageColorEditor';
import { RoleAvatar } from '../components/RoleAvatar';
import { RolePickerModal } from '../components/RolePickerModal';
import { buildSummaryPrompt } from '../utils/summaryModules';
import { generateSummaries, generateModuleEntry, resolveRoleCreativeConn } from '../utils/summaryGen';
import { useSaveFlash } from '../utils/useSaveFlash';
import { claimDailyRefresh, getCache, markDailyRefresh, releaseDailyRefresh, setCache } from '../utils/dataCache';
import { idbGet, idbSet } from '../utils/idbStore';
import { SPACE_FEATURES as ALL_FEATURES, SPACE_FEATURES_BY_ID as FEATURE_LOOKUP, SPACE_FEATURE_GROUPS, featureIcon } from '../utils/spaceFeatureRegistry';
import { reconcileSpaceFolders } from '../utils/spaceFolderReconcile';
import { planFolderPreview } from '../utils/folderPreviewPlan';
import { memoryCountText, type MemoryCountBasis } from '../utils/memoryCountDisplay';
import { DECO_TYPE_LABELS, DecoLayer, useDecoLayer, type DecoType } from '../components/WidgetDecos';
import { Expl } from '../components/Expl';
import { FallMark } from '../components/StarlightGlyphs';

// ══ v6 空间页 · 自由桌面（不再是固定网格）：每个 App框/文件夹/widget 都是画布上一块自由格子，
//    {x%, y(px), scale} 存 localStorage space-tiles-v2；首次无存档时按 v5.2 的 4 列 dense 混排
//    自动演算生成初始位置（顺序/大小读旧键 space-tile-order / space-tile-sizes，老布局无缝迁移）。
//    编辑模式＝任意拖动（自由摆放，不是交换）＋无级缩放(0.6~1.8 底部滑杆)＋添加App框(21板块可重复)
//    ＋删除格子(角上小×)＋传/删底图＋贴纸；画布编辑时底部多出 40vh 空白、完成后自动裁回。
//    原 16+ 板块入口一个不丢；短按跳转/长按菜单（传图/删图/重命名）/文件夹弹窗全保留。

interface ModulePreview {
  count: number;
  countBasis?: MemoryCountBasis;
  latest?: string;
  moodGrid?: Array<{ day: number; userColor: string; companionColor: string }>;
  book?: { title: string; cur: number; total: number };  // 共读 widget：最近一本书
  balance?: number;                                      // 零花钱 widget：余额（"全部"视图=各角色钱包求和）
}

const MODULE_TABLES: Record<string, string> = {
  memory: 'companion_memory',
  mumble: 'mumble_entries',
  music: 'song_requests',
  mood: 'mood_entries',
  diary: 'diary_entries',
  phone: 'app_usage',
  read: 'shared_reading',
  todo: 'todo_items',
  money: 'wallet_transactions',
  dream: 'dream_records',
  doi: 'doi_diary',
};

function getAnniversaryDays(): number {
  // 二九三〇批：北京台历数天（与顶栏/开屏/时刻卡同源同式）
  return bjDayCountFrom(2026, 0, 1);
}

const MOOD_COLORS: Record<string, string> = {
  happy: '#8cc8b0', calm: '#90b8d8', sad: '#a599b8', anxious: '#e8a0b0',
  angry: '#c07058', excited: '#c5a24e', tired: '#b0a090', love: '#bf8568',
  开心: '#8cc8b0', 平静: '#90b8d8', 难过: '#a599b8', 焦虑: '#e8a0b0',
  生气: '#c07058', 兴奋: '#c5a24e', 疲惫: '#b0a090', 甜蜜: '#bf8568',
  warm: '#d4a06a', lonely: '#8a9ab0', neutral: '#b0a090', content: '#88ac90',
  温暖: '#d4a06a', 孤独: '#8a9ab0', 满足: '#88ac90',
};

// ══ 长按（同 HomePage v4.1 配方）：pointerdown + 450ms，移动>10px 取消，长按后吞掉 click；
//    配合 .v4-lp（touch-callout/user-select:none）+ onContextMenu preventDefault，移动端可靠。
function useLongPress(onLongPress: () => void, onClick?: () => void) {
  const timerRef = useRef<number | null>(null);
  const firedRef = useRef(false);
  const startPos = useRef({ x: 0, y: 0 });
  const clear = () => {
    if (timerRef.current != null) { window.clearTimeout(timerRef.current); timerRef.current = null; }
  };
  return {
    onPointerDown: (e: React.PointerEvent) => {
      firedRef.current = false;
      startPos.current = { x: e.clientX, y: e.clientY };
      clear();
      timerRef.current = window.setTimeout(() => { timerRef.current = null; firedRef.current = true; onLongPress(); }, 450);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (timerRef.current != null && (Math.abs(e.clientX - startPos.current.x) > 10 || Math.abs(e.clientY - startPos.current.y) > 10)) clear();
    },
    onPointerUp: () => clear(),
    onPointerCancel: () => clear(),
    onPointerLeave: () => clear(),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onClick: (e: React.MouseEvent) => {
      if (firedRef.current) { e.preventDefault(); e.stopPropagation(); firedRef.current = false; return; }
      onClick?.();
    },
  };
}

// App 文件夹：items 永远从统一功能注册表按 group 派生。以后新增功能只要登记 group，
// 全新默认与「编辑→样板排版」共用的文件夹就一定能访问到，不再靠人工维护两份名单。
const GAME_SECTION_ITEMS = ['games', 'fishing', 'farming'] as const;
const GAME_SECTION_SET = new Set<string>(GAME_SECTION_ITEMS);
const registryItems = (group: string): string[] => ALL_FEATURES
  .filter((feature) => feature.group === group && feature.id !== 'roaming')
  .map((feature) => feature.id);
const FOLDERS: Array<{ key: string; name: string; en: string; items: string[] }> = [
  { key: 'daily', name: '生活', en: 'daily', items: registryItems('日常') },
  { key: 'memory', name: '记忆', en: 'memory', items: registryItems('记忆') },
  { key: 'together', name: '共同', en: 'together', items: registryItems('共同') },
  { key: 'games', name: '游戏', en: 'games', items: registryItems('玩耍') },
  { key: 'tools', name: '工具', en: 'tools', items: registryItems('工具') },
];

// ── v6 文件夹内容可编辑：每个文件夹装哪些功能，存 space-folders（默认=FOLDERS 里的分组） ──
const SPACE_FOLDERS_KEY = 'space-folders';
const SPACE_FOLDERS_SEEN_KEY = 'space-folders-seen-v1';
// 注册表分组 → 文件夹：新功能按分组自动落夹
const GROUP_TO_FOLDER: Record<string, string> = { 日常: 'daily', 记忆: 'memory', 共同: 'together', 玩耍: 'games', 工具: 'tools' };
const DEFAULT_SPACE_FOLDERS: Record<string, string[]> = Object.fromEntries(FOLDERS.map((f) => [f.key, f.items]));
function loadSpaceFolders(): Record<string, string[]> {
  let folders: Record<string, string[]> | null = null;
  let hadSaved = false;
  try {
    const saved = JSON.parse(localStorage.getItem(SPACE_FOLDERS_KEY) || 'null');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      hadSaved = true;
      const merged: Record<string, string[]> = { ...DEFAULT_SPACE_FOLDERS, ...saved };
      // 钓鱼/农场固定归游戏夹；历史配置若曾把它们放进工具夹或别的夹，在这里一次迁走。
      // 三个独立 App 定义仍保留，用户之前要求的“直接放空间桌面”不会被删。
      for (const key of Object.keys(merged)) {
        const list = Array.isArray(merged[key]) ? merged[key] : [];
        merged[key] = key === 'games'
          ? [...new Set([...GAME_SECTION_ITEMS, ...list])]
          : list.filter((id) => id !== 'fishing' && id !== 'farming');
      }
      folders = merged;
    }
  } catch {}
  if (!folders) folders = { ...DEFAULT_SPACE_FOLDERS };
  // 一三一〇批：注册表对账——凡不在任何文件夹、也没被用户单独摆上桌面的功能，按分组自动补进组夹；
  // seen 台账保证只补一次，用户此后删掉不会被回填（旧的 ledger/code-terminal/renewals 三把
  // 一次性迁移键即被本机制收编：已落过的效果留在存档里，没落过的由对账统一补上）。
  // roaming 是底栏主标签常驻可见，永不折进文件夹。
  try {
    const seenRaw = JSON.parse(localStorage.getItem(SPACE_FOLDERS_SEEN_KEY) || 'null');
    const desktopAppIds = (loadTilesV2() || [])
      .filter((t) => t.kind.startsWith('a-'))
      .map((t) => t.kind.slice(2));
    const r = reconcileSpaceFolders({
      folders,
      seen: Array.isArray(seenRaw) ? (seenRaw as string[]) : null,
      desktopAppIds,
      features: ALL_FEATURES,
      groupToFolder: GROUP_TO_FOLDER,
      skipIds: ['roaming'],
    });
    localStorage.setItem(SPACE_FOLDERS_SEEN_KEY, JSON.stringify(r.seen));
    folders = r.folders;
    if (r.foldersChanged || hadSaved) localStorage.setItem(SPACE_FOLDERS_KEY, JSON.stringify(folders));
  } catch { /* 对账失败用现状，绝不挡加载 */ }
  return folders;
}

// ══ 页面级上传请求 context：PressableTile 的「上传图片」统一走 SpacePage 根部那个常驻 input。
//    v7 修根因：input 原来埋在带长按 handler 的格子容器里——长按后 firedRef=true，
//    菜单点「上传图片」时 input.click() 冒泡回容器 onClick 被 preventDefault，文件对话框被取消。
const SpaceUploadCtx = createContext<((key: string) => void) | null>(null);

// ══ v5.1 通用可传图格子：长按(450ms)=弹小菜单（上传图片/删除当前图片/重命名/取消），短按=原功能。
//    有图→图当底、内容浮其上（可选一层极轻纱保可读）。上传经页面级 input（SpaceUploadCtx），
//    菜单按钮 onClick 同步触发 input.click()（真实手势）再关菜单，iOS/安卓都稳定。
function PressableTile({ bgKey, menuTitle, ariaLabel, onPress, onRename, className = '', style, dimWhenImg = true, children }: {
  bgKey: string;
  menuTitle?: string;
  // 一七七三批：纯图标磁贴（文件夹2x2预览/独立App图标）没有内文，无障碍名会退化成 title
  // 「长按换底图」——读屏用户满屏格子不可辨。显式传中文名补上；带内文的磁贴不传=沿用内文名。
  ariaLabel?: string;
  onPress?: () => void;
  onRename?: () => void;
  className?: string;
  style?: React.CSSProperties;
  dimWhenImg?: boolean;
  children?: React.ReactNode;
}) {
  const img = useAppStore((s) => s.cardBackgrounds[bgKey]);
  const clearCardBackground = useAppStore((s) => s.clearCardBackground);
  const requestUpload = useContext(SpaceUploadCtx);
  const [menuOpen, setMenuOpen] = useState(false);
  const lp = useLongPress(() => setMenuOpen(true), onPress);

  return (
    <div
      {...lp}
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      className={`relative overflow-hidden v4-lp cursor-pointer ${className}`}
      style={style}
      title="长按换底图"
    >
      {img && <img src={img} className="absolute inset-0 w-full h-full object-cover pointer-events-none" alt="" />}
      {img && dimWhenImg && <span className="absolute inset-0 bg-black/8 dark:bg-black/25 pointer-events-none" />}
      <div className="relative z-[1] w-full h-full pointer-events-none">{children}</div>
      {menuOpen && (
        <TileMenu
          title={menuTitle}
          hasImage={!!img}
          onUpload={() => { requestUpload?.(bgKey); setMenuOpen(false); }}
          onClear={() => { clearCardBackground(bgKey); setMenuOpen(false); }}
          onRename={onRename ? () => { setMenuOpen(false); onRename(); } : undefined}
          onClose={() => setMenuOpen(false)}
        />
      )}
    </div>
  );
}

// ── App 文件夹弹窗：细线边框 + 半透明模糊卡片（同 RolePickerModal 配方）。
//    普通态＝收纳的功能图标网格（点了跳转）；右上「编辑」→ 21 个功能多选勾选（存 space-folders）。──
function SpaceFolderModal({ folder, items, counts, onToggle, onGo, onClose }: {
  folder: (typeof FOLDERS)[number];
  items: string[];
  counts: Record<string, number>;
  onToggle: (id: string) => void;
  onGo: (id: string) => void;
  onClose: () => void;
}) {
  const [editMode, setEditMode] = useState(false);
  // 二九六〇批：极地皮肤下功能图标换考察装备系（featureIcon 皮肤感知，非极地原样）
  const polarSkin = useAppStore((s) => s.themeSkin === 'polar');
  // 五〇三〇批：像素农场第三席同走 featureIcon 三态
  const farmSkin = useAppStore((s) => s.themeSkin === 'farm');
  const celestialSkin = useAppStore((s) => s.themeSkin === 'celestial');
  const linenSkin = useAppStore((s) => s.themeSkin === 'linen');
  const iconSkin = linenSkin ? ('linen' as const) : celestialSkin ? ('celestial' as const) : farmSkin ? ('farm' as const) : polarSkin;
  const apps = items.map((id) => FEATURE_LOOKUP[id]).filter(Boolean);
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center pgy-overlay">
      {/* 一四六〇批·弹窗浮现：幕布淡入+纸面轻弹（motion-off 关闸=瞬时到位） */}
      <div className="absolute inset-0 space-veil-in pgy-overlay" onClick={onClose} />
      <div className="relative w-full max-w-sm m-5 modal-sheet backdrop-blur-xl rounded-2xl shadow-2xl p-4 max-h-[72vh] overflow-y-auto border modal-line space-sheet-pop">
        <div className="flex items-center justify-between pb-3">
          <span className="text-[9px] text-brown-light/45 tracking-[0.4em] pl-[0.4em] uppercase font-display">{folder.name} · {folder.en}</span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setEditMode(!editMode)}
              className={`flex items-center gap-1 text-[10px] px-2 py-1 rounded-full transition-colors ${editMode ? 'text-accent bg-accent/10' : 'text-brown-light/45 hover:text-accent'}`}
            >
              <Pencil size={9} /> {editMode ? '完成' : '编辑'}
            </button>
            <button onClick={onClose} className="text-brown-light/40 hover:text-brown p-1" title="关闭"><X size={16} /></button>
          </div>
        </div>
        {!editMode ? (
          apps.length > 0 ? (
            <div className="grid grid-cols-4 gap-x-2 gap-y-3.5 pb-1">
              {apps.map((app, ai) => {
                const c = counts[app.id] || 0;
                const Icon = featureIcon(app.id, iconSkin);
                return (
                  // 一四六〇批·图标列队：逐个弹现，延迟封顶11档≈200ms收齐；编辑态网格是模式切换不列队
                  <button key={app.id} onClick={() => onGo(app.id)} className="relative flex flex-col items-center gap-1.5 active:scale-95 transition-transform space-chip-pop" style={{ animationDelay: `${Math.min(ai, 11) * 18}ms` }}>
                    <span className="relative w-12 h-12 rounded-[15px] border border-accent/20 dark:border-accent/15 bg-white/60 dark:bg-white/10 flex items-center justify-center" data-memory-entry={app.group === '记忆' ? 'starlight-seed' : undefined}>
                      {app.group === '记忆' && <FallMark className="absolute w-10 h-10 text-accent opacity-[.17]" />}
                      <Icon size={18} className="text-brown/70 dark:text-[#f2ead9]/85" strokeWidth={1.6} />
                    </span>
                    {c > 0 && (
                      <span className="absolute -top-1.5 right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-accent/85 text-white text-[8px] flex items-center justify-center leading-none">{c > 99 ? '99+' : c}</span>
                    )}
                    <span className="text-[10px] text-brown/75 dark:text-[#f2ead9]/75 leading-none">{app.label}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-[11px] text-brown-light/40 dark:text-[#f2ead9]/40 text-center py-6">这个文件夹还是空的，点右上「编辑」放几个功能进来</p>
          )
        ) : (
          <div className="grid grid-cols-4 gap-x-2 gap-y-3.5 pb-1">
            {ALL_FEATURES.filter((app) => folder.key === 'games' || !GAME_SECTION_SET.has(app.id)).map((app) => {
              const on = items.includes(app.id);
              const locked = folder.key === 'games' && GAME_SECTION_SET.has(app.id);
              const Icon = featureIcon(app.id, iconSkin);
              return (
                <button key={app.id} onClick={() => { if (!locked) onToggle(app.id); }} className={`relative flex flex-col items-center gap-1.5 transition-transform ${locked ? 'cursor-default' : 'active:scale-95'}`}>
                  <span className={`relative w-12 h-12 rounded-[15px] border flex items-center justify-center transition-colors ${on ? 'border-accent/60 bg-accent/15' : 'border-cream-dark/30 dark:border-accent/10 bg-white/35 dark:bg-white/5 opacity-60'}`} data-memory-entry={app.group === '记忆' ? 'starlight-seed' : undefined}>
                    {app.group === '记忆' && <FallMark className="absolute w-10 h-10 text-accent opacity-[.15]" />}
                    <Icon size={18} className={on ? 'text-accent' : 'text-brown-light/50 dark:text-[#f2ead9]/50'} strokeWidth={1.6} />
                  </span>
                  {on && (
                    <span className="absolute -top-1.5 right-0.5 w-4 h-4 rounded-full bg-accent flex items-center justify-center">
                      <Check size={9} className="text-white" strokeWidth={3} />
                    </span>
                  )}
                  <span className={`text-[10px] leading-none ${on ? 'text-brown/80 dark:text-[#f2ead9]/85' : 'text-brown-light/45 dark:text-[#f2ead9]/45'}`}>{app.label}{locked ? '·固定' : ''}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

// ── v6 重命名弹窗：细线边框半透明模糊输入卡（禁原生 prompt）；留空保存=恢复默认名 ──
function RenameModal({ initial, placeholder, onSave, onClose }: {
  initial: string;
  placeholder: string;
  onSave: (v: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(initial);
  const save = () => { onSave(text.trim()); onClose(); };
  return createPortal(
    <div className="fixed inset-0 z-[110] flex items-center justify-center pgy-overlay">
      <div className="absolute inset-0 space-veil-in pgy-overlay" onClick={onClose} />
      <div className="relative w-full max-w-xs m-6 modal-sheet backdrop-blur-xl rounded-2xl shadow-2xl p-4 border modal-line space-sheet-pop">
        <div className="flex items-center justify-between pb-2.5">
          <span className="text-[9px] text-brown-light/45 tracking-[0.4em] pl-[0.4em] uppercase font-display">Rename</span>
          <button onClick={onClose} className="text-brown-light/40 hover:text-brown p-1" title="关闭"><X size={14} /></button>
        </div>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) save(); }}
          maxLength={12}
          placeholder={placeholder}
          className="w-full bg-white/55 dark:bg-white/10 border border-accent/25 dark:border-accent/20 rounded-xl px-3 py-2 text-[13px] text-brown dark:text-[#f2ead9] outline-none focus:border-accent/50 placeholder:text-brown-light/30"
        />
        <p className="text-[9px] text-brown-light/35 dark:text-[#f2ead9]/35 pt-1.5 px-0.5">留空保存＝恢复默认名字</p>
        <div className="flex justify-end gap-2 pt-2">
          <button onClick={onClose} className="text-[11px] px-3 py-1.5 rounded-full text-brown-light/50 hover:text-brown">取消</button>
          <button onClick={save} className="text-[11px] px-3.5 py-1.5 rounded-full bg-accent/15 text-accent border border-accent/30">保存</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ══ v6 自由桌面数据模型 ══
// 旧网格键（仅用于首次迁移：把用户在 v5.2 里排好的顺序/大小演算成初始坐标）
type TileSize = '1x1' | '2x1' | '3x1' | '2x2';
const TILE_ORDER_KEY = 'space-tile-order';
const TILE_SIZE_KEY = 'space-tile-sizes';
const SIZE_CYCLE: TileSize[] = ['1x1', '2x1', '3x1', '2x2'];
const TILE_SPAN: Record<TileSize, { c: number; r: number }> = {
  '1x1': { c: 1, r: 1 }, '2x1': { c: 2, r: 1 }, '3x1': { c: 3, r: 1 }, '2x2': { c: 2, r: 2 },
};
const DEFAULT_TILE_ORDER: string[] = [
  'photo', 'f-daily', 'f-memory', 'f-games', 'a-fishing', 'a-farming', 'a-forum', 'a-galatea-garden',
  'music', 'f-together', 'a-wishing-well',
  'day', 'f-tools', 'a-companion-space', 'mumble', 'a-persona', 'a-persona-box', 'a-dream', // 二一九批：人格匣子进默认桌面
  'money', 'a-ledger', 'a-roaming',
  'mood', 'read',
  'a-worlds', 'a-workbench', 'a-code-terminal', 'a-room', 'a-smart-home', // 智能家居属于默认/样板日常入口；已有桌面只一次性补入
];
const DEFAULT_TILE_SIZES: Record<string, TileSize> = {
  photo: '2x2', music: '3x1', day: '2x2', mumble: '2x2', money: '3x1', mood: '2x2', read: '2x2',
};

function loadTileOrder(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(TILE_ORDER_KEY) || 'null');
    if (Array.isArray(saved)) {
      const known = saved.filter((id: unknown): id is string => typeof id === 'string' && DEFAULT_TILE_ORDER.includes(id));
      // 项目终端是后加入的受控开发入口：新设备默认展示；已有旧版自定义顺序不强塞，
      // 用户仍可从“添加App框”、工具文件夹或“样板排版”加入。
      const missing = DEFAULT_TILE_ORDER.filter((id) => !known.includes(id) && id !== 'a-code-terminal');
      if (known.length > 0) return [...known, ...missing];
    }
  } catch {}
  return DEFAULT_TILE_ORDER;
}

function loadTileSizes(): Record<string, TileSize> {
  try {
    const saved = JSON.parse(localStorage.getItem(TILE_SIZE_KEY) || 'null');
    if (saved && typeof saved === 'object') {
      const out: Record<string, TileSize> = {};
      Object.entries(saved as Record<string, unknown>).forEach(([k, v]) => {
        if (typeof v === 'string' && SIZE_CYCLE.includes(v as TileSize)) out[k] = v as TileSize;
      });
      return out;
    }
  } catch {}
  return {};
}

// v6 自由桌面：一块格子 = {实例id, 种类, x(画布宽度%), y(px), 无级缩放, 基础跨列/跨行}
interface TileV2 { id: string; kind: string; x: number; y: number; scale: number; c: number; r: number }
const TILES_V2_KEY = 'space-tiles-v2';
const TILE_NAMES_KEY = 'space-tile-names';
const REMOVE_DEFAULT_GAMES_APP_KEY = 'space-remove-default-games-app-v1';
const CANVAS_GAP = 18;

function loadTilesV2(): TileV2[] | null {
  const raw = localStorage.getItem(TILES_V2_KEY);
  try {
    const saved = JSON.parse(raw || 'null');
    if (Array.isArray(saved)) {
      const out = saved.filter((t: any): t is TileV2 => t && typeof t.id === 'string' && typeof t.kind === 'string'
        && Number.isFinite(t.x) && Number.isFinite(t.y) && Number.isFinite(t.scale)
        && Number.isFinite(t.c) && Number.isFinite(t.r));
      // 二五九批·空间页探子：空数组也是有效存档——用户把格子删光是明确意图，
      // 以前被当"没存档"回落null→默认桌面整套复活，清空被推翻。存档键存在且合法=尊重原样。
      if (out.length > 0 || saved.length === 0) return out;
    }
  } catch { /* 落到下面的坏档取证 */ }
  // 二二五批·坏档取证（用户0718"清后台重进排版就没了"）：存档在但读不出来=被写坏/写了一半——
  // 原样留一份到 -bad 键（下次能查是怎么坏的），不再无声回落默认排版。
  if (raw) { try { localStorage.setItem(`${TILES_V2_KEY}-bad`, raw.slice(0, 200000)); } catch { /* 存不下算了 */ } }
  return null;
}

// ── 二二五批b·排版双写（用户0718复现"一键排版→清后台→回到排版前的样子"）──
// 实锤特征：回退到的是**旧存档**=新那一笔localStorage写入被iOS强杀吞了（iOS杀PWA会丢最近几秒的
// localStorage落盘，老值反而囫囵留着——底图当年搬IDB就是同一个坑）。修：localStorage照旧当快路，
// IndexedDB(事务落盘,强杀丢不掉)带时间戳镜像一份；重开时IDB比localStorage新=上次被吞了→自动找回。
function mirrorDeskToIdbNow() {
  try {
    const tiles = JSON.parse(localStorage.getItem(TILES_V2_KEY) || 'null');
    const names = JSON.parse(localStorage.getItem(TILE_NAMES_KEY) || 'null');
    // 二五九批：空桌面也镜像——用户删光是明确意图，IDB不该停在上一个非空快照(强杀找回时会复活删掉的)
    // 八九一批：空桌面镜像带 emptied 标记——开机对表凭它区分"用户删光的合法空桌面"与"来历不明的空记录"
    if (Array.isArray(tiles)) void idbSet('space-desk-v1', { at: Date.now(), tiles, emptied: tiles.length === 0, names: names || {} });
  } catch { /* 镜像失败不影响主存 */ }
}
let deskMirrorT: ReturnType<typeof setTimeout> | null = null;
function mirrorDeskToIdb() { // 300ms防抖：拖一次格子只镜像一次；names总在tiles几毫秒后写完，防抖顺带把它捎上
  if (deskMirrorT) clearTimeout(deskMirrorT);
  deskMirrorT = setTimeout(mirrorDeskToIdbNow, 300);
}
function persistTiles(tiles: TileV2[]) {
  // 二二五批·写失败不再静默：手机浏览器存储满时 setItem 会抛——以前直接炸在调用方，界面上排好了、
  // 存档却没落，清后台重进=排版凭空消失且无人知道为什么。失败广播一个事件，页面顶部亮一行说明。
  try {
    localStorage.setItem(TILES_V2_KEY, JSON.stringify(tiles));
    localStorage.setItem(`${TILES_V2_KEY}-at`, String(Date.now())); // IDB比对用的时间戳
  } catch {
    try { window.dispatchEvent(new CustomEvent('pgy-tiles-persist-fail')); } catch { /* 忽略 */ }
  }
  mirrorDeskToIdb();
}

function loadTileNames(): Record<string, string> {
  try {
    const saved = JSON.parse(localStorage.getItem(TILE_NAMES_KEY) || 'null');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) return saved as Record<string, string>;
  } catch {}
  return {};
}

type TemplateLayoutGroup = {
  divider?: string;
  label: string;
  items: Array<{ kind: string; c: number; r: number }>;
};

// 右下角「编辑 → 样板排版」与新设备默认桌面共用这一份定义，避免两套默认继续漂移。
const BASE_TEMPLATE_LAYOUT_GROUPS: TemplateLayoutGroup[] = [
  // 二〇八批·板块划分更合理：人设(a-persona)属"角色身份",从日常挪进记忆的抽屉,和梦境/关系图/回忆同组
  // 二一九批·重新组织：人格匣子(黑匣子/传承/性格延续)属"TA是谁"，和人格空间/情绪面板同排——身份一条线放一起
  { label: '记忆的抽屉', items: [{ kind: 'photo', c: 2, r: 2 }, { kind: 'f-memory', c: 1, r: 1 }, { kind: 'a-companion-space', c: 1, r: 1 }, { kind: 'a-persona-box', c: 1, r: 1 }, { kind: 'a-persona', c: 1, r: 1 }, { kind: 'a-dream', c: 1, r: 1 }, { kind: 'a-relationship-map', c: 1, r: 1 }] },
  { divider: 'deco-starline', label: '一起的日常', items: [{ kind: 'mood', c: 2, r: 2 }, { kind: 'f-daily', c: 1, r: 1 }, { kind: 'a-dailyplan', c: 1, r: 1 }, { kind: 'a-room', c: 1, r: 1 }, { kind: 'a-smart-home', c: 1, r: 1 }, { kind: 'a-wearable', c: 1, r: 1 }, { kind: 'mumble', c: 2, r: 2 }] }, // 智能家居和手腕互动都直接进入新默认与用户主动点的样板排版
  { divider: 'deco-wave', label: '共同的时光', items: [{ kind: 'music', c: 3, r: 1 }, { kind: 'f-together', c: 1, r: 1 }, { kind: 'a-parlor', c: 1, r: 1 }, { kind: 'a-wishing-well', c: 1, r: 1 }, { kind: 'day', c: 2, r: 2 }, { kind: 'read', c: 2, r: 2 }] },
  { divider: 'deco-dotline', label: '出门与玩耍', items: [{ kind: 'a-roaming', c: 1, r: 1 }, { kind: 'a-worlds', c: 1, r: 1 }, { kind: 'f-games', c: 1, r: 1 }, { kind: 'a-fishing', c: 1, r: 1 }, { kind: 'a-farming', c: 1, r: 1 }, { kind: 'a-forum', c: 1, r: 1 }, { kind: 'a-galatea-garden', c: 1, r: 1 }, { kind: 'a-pet', c: 1, r: 1 }] }, // 游戏夹固定收小游戏/钓鱼/农场；删掉重复的“小游戏”App框，具体游戏入口不动
  { divider: 'deco-line', label: '工具箱', items: [{ kind: 'money', c: 3, r: 1 }, { kind: 'a-ledger', c: 1, r: 1 }, { kind: 'f-tools', c: 1, r: 1 }, { kind: 'a-assistant', c: 1, r: 1 }, { kind: 'a-renewals', c: 1, r: 1 }, { kind: 'a-workbench', c: 1, r: 1 }, { kind: 'a-code-terminal', c: 1, r: 1 }, { kind: 'a-notif-center', c: 1, r: 1 }, { kind: 'a-annual-report', c: 1, r: 1 }] }, // 续期提醒与项目终端进入样板工具箱；现有自定义桌面只有用户主动排版才替换
];

// 六〇二〇批：样板里不再靠人工记住“最近又加了哪一个功能”。先认出已有的特色大组件
// （心情/碎碎念/点歌/纪念日/共读/零花钱），再把统一注册表中尚未出现的功能按 group
// 自动补成 1×1 App 格。这样 40/40 在「全新默认」和「编辑→样板排版」里都有独立入口；
// 会客厅仍保留共同组里的显式 a-parlor，后续第 41 项起也不会再次漏排。
const TEMPLATE_SPECIAL_FEATURE_BY_KIND: Record<string, string> = {
  mood: 'mood',
  mumble: 'mumble',
  music: 'music',
  day: 'countdown',
  read: 'read',
  money: 'money',
};
const TEMPLATE_LABEL_BY_GROUP: Record<(typeof ALL_FEATURES)[number]['group'], string> = {
  日常: '一起的日常',
  记忆: '记忆的抽屉',
  共同: '共同的时光',
  玩耍: '出门与玩耍',
  工具: '工具箱',
};
const featureIdForTemplateKind = (kind: string): string | null => (
  kind.startsWith('a-') ? kind.slice(2) : TEMPLATE_SPECIAL_FEATURE_BY_KIND[kind] || null
);
function completeTemplateLayoutGroups(base: TemplateLayoutGroup[]): TemplateLayoutGroup[] {
  const groups = base.map((group) => ({ ...group, items: group.items.map((item) => ({ ...item })) }));
  const covered = new Set(groups.flatMap((group) => group.items.map((item) => featureIdForTemplateKind(item.kind)).filter((id): id is string => !!id)));
  for (const feature of ALL_FEATURES) {
    if (covered.has(feature.id)) continue;
    const target = groups.find((group) => group.label === TEMPLATE_LABEL_BY_GROUP[feature.group]);
    if (!target) continue;
    target.items.push({ kind: `a-${feature.id}`, c: 1, r: 1 });
    covered.add(feature.id);
  }
  return groups;
}
const TEMPLATE_LAYOUT_GROUPS = completeTemplateLayoutGroups(BASE_TEMPLATE_LAYOUT_GROUPS);

// v5/v5.2 的旧网格键代表历史排版。仅迁移这类真实旧存档时保留旧演算，不把用户布局当成新默认覆盖。
function hasLegacyGridLayout(): boolean {
  return localStorage.getItem(TILE_ORDER_KEY) !== null || localStorage.getItem(TILE_SIZE_KEY) !== null;
}

// 旧设备首次进入 v6 且还没有 v2 存档：按旧 4 列 dense 网格流（顺序=space-tile-order、大小=space-tile-sizes）
// 逐块找"从上往下第一个塞得进的洞"，把格子演算成画布坐标——和 v5.2 的实际混排一模一样。
function genLegacyInitialTiles(width: number): TileV2[] {
  const order = loadTileOrder();
  const sizes = loadTileSizes();
  const colPx = (width - 3 * CANVAS_GAP) / 4;
  const rowPx = colPx + 14;
  const occ: boolean[][] = [];
  const ensure = (r: number) => { while (occ.length <= r) occ.push([false, false, false, false]); };
  const fits = (r: number, c: number, sc: number, sr: number) => {
    if (c + sc > 4) return false;
    for (let i = r; i < r + sr; i++) { ensure(i); for (let j = c; j < c + sc; j++) if (occ[i][j]) return false; }
    return true;
  };
  const tiles: TileV2[] = [];
  order.forEach((id) => {
    const size = sizes[id] ?? DEFAULT_TILE_SIZES[id] ?? '1x1';
    const span = TILE_SPAN[size];
    for (let r = 0; ; r++) {
      ensure(r);
      let placed = false;
      for (let c = 0; c <= 4 - span.c; c++) {
        if (fits(r, c, span.c, span.r)) {
          for (let i = r; i < r + span.r; i++) for (let j = c; j < c + span.c; j++) occ[i][j] = true;
          tiles.push({
            id, kind: id, scale: 1, c: span.c, r: span.r,
            x: (c * (colPx + CANVAS_GAP)) / width * 100,
            y: Math.round(r * (rowPx + CANVAS_GAP)),
          });
          placed = true;
          break;
        }
      }
      if (placed) break;
    }
  });
  return tiles;
}

/** 样板排版的唯一生成器：按钮重排与全新设备默认桌面必须调用同一个函数。 */
function genTemplateLayout(width: number, baseNames: Record<string, string> = {}): { tiles: TileV2[]; names: Record<string, string> } {
  const colPx = (width - 3 * CANVAS_GAP) / 4;
  const rowPx = colPx + 14;
  const uid = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 100000).toString(36)}`;
  const tiles: TileV2[] = [];
  const names: Record<string, string> = { ...baseNames };
  let y = 0;
  const colX = (c: number) => (c * (colPx + CANVAS_GAP)) / width * 100;

  for (const group of TEMPLATE_LAYOUT_GROUPS) {
    // 间距收紧（2026-07-12 用户点名"中间的间隔太大"）：分隔线/组标题各自只留刚好的呼吸，
    // 组间总空隙从 ~122px 收到 ~74px；组内行距(rowPx+GAP)不动。
    if (group.divider) {
      tiles.push({ id: `${group.divider}~${uid()}`, kind: group.divider, x: 0, y, scale: 1, c: 4, r: 1 });
      y += 24;
    }
    const labelId = `deco-label~${uid()}`;
    tiles.push({ id: labelId, kind: 'deco-label', x: 0, y, scale: 1, c: 4, r: 1 });
    names[labelId] = group.label;
    y += 32;

    // 组内 4 列密排（同 alignTiles 的"第一个塞得下的洞"）。
    const occ: boolean[][] = [];
    const ensure = (r: number) => { while (occ.length <= r) occ.push([false, false, false, false]); };
    const fits = (r: number, c: number, sc: number, sr: number) => {
      if (c + sc > 4) return false;
      for (let i = r; i < r + sr; i++) { ensure(i); for (let j = c; j < c + sc; j++) if (occ[i][j]) return false; }
      return true;
    };
    let rowsUsed = 0;
    for (const item of group.items) {
      for (let r = 0; ; r++) {
        ensure(r);
        let placed = false;
        for (let c = 0; c <= 4 - item.c; c++) {
          if (!fits(r, c, item.c, item.r)) continue;
          for (let i = r; i < r + item.r; i++) for (let j = c; j < c + item.c; j++) occ[i][j] = true;
          tiles.push({ id: `${item.kind}~${uid()}`, kind: item.kind, x: colX(c), y: y + r * (rowPx + CANVAS_GAP), scale: 1, c: item.c, r: item.r });
          rowsUsed = Math.max(rowsUsed, r + item.r);
          placed = true;
          break;
        }
        if (placed) break;
      }
    }
    y += rowsUsed * (rowPx + CANVAS_GAP);
  }

  return { tiles, names };
}

function genInitialLayout(width: number): { tiles: TileV2[]; names: Record<string, string> } {
  const names = loadTileNames();
  if (hasLegacyGridLayout()) return { tiles: genLegacyInitialTiles(width), names };
  return genTemplateLayout(width, names);
}

// 每格对应的底图存储键（按"种类"存——沿用原有键，老底图不丢；同功能多个入口共用一张底图）
function tileBgKey(kind: string): string {
  if (kind.startsWith('f-')) return `space-folder-${kind.slice(2)}`;
  if (kind.startsWith('a-')) return `space-app-${kind.slice(2)}`;
  const m: Record<string, string> = {
    photo: 'space-wbig', music: 'space-w-music', day: 'space-w-cd', mood: 'space-w-mood',
    mumble: 'space-w-mumble', read: 'space-w-read', money: 'space-w-money',
  };
  return m[kind] || `space-tile-${kind}`;
}

// 小组件种类（添加App框弹窗的"小组件"区 & 重命名默认名用）
const WIDGET_DEFS: Array<{ kind: string; label: string; icon: any }> = [
  { kind: 'photo', label: '照片', icon: ImagePlus },
  { kind: 'music', label: '点歌黑胶', icon: Music },
  { kind: 'day', label: '纪念日', icon: Calendar },
  { kind: 'mood', label: '心情格', icon: Smile },
  { kind: 'mumble', label: '便签', icon: Sparkles },
  { kind: 'read', label: '共读', icon: BookOpenCheck },
  { kind: 'money', label: '零花钱卡片', icon: PiggyBank },
];

// ── 风格装饰小组件（2026-07-12 用户点名"给DIY加风格的线/符号，能删能调大小，不要只有横线"）──
// 走格子系统本身：和App框一样可拖动/缩放/删除；「组标题」的字＝格子的重命名（长按/点按改字）。
// 透明无底，只画符号本身；细线一律 currentColor 跟主题墨色走，日夜都和谐。
const DECO_TILE_DEFS: Array<{ kind: string; label: string; icon: any }> = [
  { kind: 'deco-label', label: '组标题', icon: Type },
  { kind: 'deco-line', label: '渐隐线', icon: MinusIcon },
  { kind: 'deco-dotline', label: '点线', icon: MoreHorizontal },
  { kind: 'deco-starline', label: '星芒线', icon: Sparkles },
  { kind: 'deco-wave', label: '波浪线', icon: Waves },
  { kind: 'deco-corner', label: '四角框', icon: Scan },
  { kind: 'deco-flourish', label: '花纹', icon: Flower2 },
  // 二〇八批·新增异形装饰
  { kind: 'deco-double', label: '双线', icon: Equal },
  { kind: 'deco-diamond', label: '菱形串', icon: Diamond },
  { kind: 'deco-zigzag', label: '山脊线', icon: Mountain },
  { kind: 'deco-bracket', label: '书名括角', icon: Brackets },
  { kind: 'deco-arch', label: '拱窗框', icon: Grip },
];
const isDecoKind = (k: string) => k.startsWith('deco-');

// 装饰格子的绘制：横线类高度很矮（tileDims 里特判），角框是正常盒子高（框住一组App框用）。
function DecoTileBody({ kind, name, editMode, onEditName }: { kind: string; name?: string; editMode: boolean; onEditName: () => void }) {
  const ink = 'text-brown-light/55 dark:text-[#f2ead9]/40';
  if (kind === 'deco-label') {
    return (
      <div
        className={`w-full h-full flex items-center gap-2.5 ${ink} ${editMode ? '' : 'cursor-pointer'}`}
        onClick={editMode ? undefined : onEditName}
        title="点按改字"
      >
        <svg width="12" height="12" viewBox="0 0 24 24" className="shrink-0 opacity-70"><path d="M12 2 C12.3 9 9 12.3 2 12 C9 12.3 12.3 15 12 22 C12 15 15 12.3 22 12 C15 12 12 9 12 2Z" fill="currentColor"/></svg>
        <span className="font-serif text-[13px] text-brown/80 dark:text-[#f2ead9]/80 tracking-[0.08em] whitespace-nowrap shrink-0">{name || '组标题 · 点我改字'}</span>
        <span className="flex-1 h-px bg-gradient-to-r from-current to-transparent opacity-40" />
      </div>
    );
  }
  if (kind === 'deco-line') {
    return <div className={`w-full h-full flex items-center ${ink}`}><span className="w-full h-px bg-gradient-to-r from-transparent via-current to-transparent opacity-50" /></div>;
  }
  if (kind === 'deco-dotline') {
    return <div className={`w-full h-full flex items-center ${ink}`}><span className="w-full border-t-2 border-dotted border-current opacity-40" /></div>;
  }
  if (kind === 'deco-starline') {
    return (
      <div className={`w-full h-full flex items-center gap-2.5 ${ink}`}>
        <span className="flex-1 h-px bg-gradient-to-l from-current to-transparent opacity-40" />
        <svg width="14" height="14" viewBox="0 0 24 24" className="shrink-0 opacity-75"><path d="M12 2 C12.3 9 9 12.3 2 12 C9 12.3 12.3 15 12 22 C12 15 15 12.3 22 12 C15 12 12 9 12 2Z" fill="currentColor"/></svg>
        <span className="flex-1 h-px bg-gradient-to-r from-current to-transparent opacity-40" />
      </div>
    );
  }
  if (kind === 'deco-wave') {
    return (
      <div className={`w-full h-full flex items-center ${ink}`}>
        <svg viewBox="0 0 240 12" preserveAspectRatio="none" className="w-full h-[10px] opacity-50">
          <path d="M0 6 Q 10 0 20 6 T 40 6 T 60 6 T 80 6 T 100 6 T 120 6 T 140 6 T 160 6 T 180 6 T 200 6 T 220 6 T 240 6" fill="none" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      </div>
    );
  }
  if (kind === 'deco-corner') {
    return (
      <div className={`w-full h-full relative ${ink}`}>
        <span className="absolute top-0 left-0 w-6 h-6 border-t border-l border-current opacity-50 rounded-tl-[10px]" />
        <span className="absolute top-0 right-0 w-6 h-6 border-t border-r border-current opacity-50 rounded-tr-[10px]" />
        <span className="absolute bottom-0 left-0 w-6 h-6 border-b border-l border-current opacity-50 rounded-bl-[10px]" />
        <span className="absolute bottom-0 right-0 w-6 h-6 border-b border-r border-current opacity-50 rounded-br-[10px]" />
      </div>
    );
  }
  // ── 二〇八批·新增异形装饰（用户点名"多做一些不同的异形小组件"）──
  if (kind === 'deco-double') { // 双细线：编辑感经典分隔
    return <div className={`w-full h-full flex flex-col items-center justify-center gap-[3px] ${ink}`}><span className="w-full h-px bg-current opacity-45" /><span className="w-2/3 h-px bg-current opacity-30" /></div>;
  }
  if (kind === 'deco-diamond') { // 菱形串：一排小菱形
    return (
      <div className={`w-full h-full flex items-center gap-2 ${ink}`}>
        <span className="flex-1 h-px bg-gradient-to-l from-current to-transparent opacity-35" />
        <svg width="52" height="10" viewBox="0 0 52 10" className="shrink-0 opacity-70">{[6, 26, 46].map((cx) => <path key={cx} d={`M${cx} 1 L${cx + 4} 5 L${cx} 9 L${cx - 4} 5 Z`} fill="currentColor" />)}</svg>
        <span className="flex-1 h-px bg-gradient-to-r from-current to-transparent opacity-35" />
      </div>
    );
  }
  if (kind === 'deco-zigzag') { // 锯齿/山脊线
    return (
      <div className={`w-full h-full flex items-center ${ink}`}>
        <svg viewBox="0 0 240 12" preserveAspectRatio="none" className="w-full h-[9px] opacity-50"><path d="M0 10 L15 2 L30 10 L45 2 L60 10 L75 2 L90 10 L105 2 L120 10 L135 2 L150 10 L165 2 L180 10 L195 2 L210 10 L225 2 L240 10" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" /></svg>
      </div>
    );
  }
  if (kind === 'deco-bracket') { // 书名括角：「  」框住一行标题
    return (
      <div className={`w-full h-full flex items-center justify-between px-1 ${ink}`}>
        <svg width="14" height="16" viewBox="0 0 14 16" className="opacity-60"><path d="M12 2 H3 V14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
        <span className="flex-1 mx-2 border-t border-dashed border-current opacity-25" />
        <svg width="14" height="16" viewBox="0 0 14 16" className="opacity-60"><path d="M2 14 H11 V2" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
      </div>
    );
  }
  if (kind === 'deco-arch') { // 拱窗框：半圆顶 + 两侧竖边，框住一组（异形盒子）
    return (
      <div className={`w-full h-full relative ${ink}`}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="w-full h-full opacity-45"><path d="M4 100 L4 40 Q4 4 50 4 Q96 4 96 40 L96 100" fill="none" stroke="currentColor" strokeWidth="0.8" vectorEffect="non-scaling-stroke" /></svg>
      </div>
    );
  }
  // deco-flourish：对称小卷草 + 中心菱形
  return (
    <div className={`w-full h-full flex items-center justify-center ${ink}`}>
      <svg width="120" height="16" viewBox="0 0 120 16" className="opacity-60">
        <path d="M10 8 C 22 8 30 3 40 8 C 46 11 52 8 54 8" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
        <path d="M110 8 C 98 8 90 3 80 8 C 74 11 68 8 66 8" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
        <path d="M60 4 L63 8 L60 12 L57 8 Z" fill="currentColor" opacity="0.8" />
        <circle cx="12" cy="8" r="1.4" fill="currentColor" /><circle cx="108" cy="8" r="1.4" fill="currentColor" />
      </svg>
    </div>
  );
}

function defaultTileName(kind: string): string {
  if (kind.startsWith('f-')) return FOLDERS.find((f) => f.key === kind.slice(2))?.name || '文件夹';
  if (kind.startsWith('a-')) return FEATURE_LOOKUP[kind.slice(2)]?.label || 'App';
  if (isDecoKind(kind)) return DECO_TILE_DEFS.find((d) => d.kind === kind)?.label || '装饰';
  return WIDGET_DEFS.find((w) => w.kind === kind)?.label || '小组件';
}

// ── v6「添加App框」弹窗：细线边框半透明模糊卡；小组件/文件夹 + 全部 21 个 App 板块，
//    点一个就生成一块新格子（同一功能可以有多个入口） ──
function AddTileModal({ onAdd, onClose }: { onAdd: (kind: string) => void; onClose: () => void }) {
  const polarSkin = useAppStore((s) => s.themeSkin === 'polar'); // 二九六〇批：极地图标换装同步到添加清单
  const farmSkin = useAppStore((s) => s.themeSkin === 'farm'); // 五〇三〇批：农场同步
  const celestialSkin = useAppStore((s) => s.themeSkin === 'celestial');
  const linenSkin = useAppStore((s) => s.themeSkin === 'linen');
  const iconSkin = linenSkin ? ('linen' as const) : celestialSkin ? ('celestial' as const) : farmSkin ? ('farm' as const) : polarSkin;
  return createPortal(
    <div className="fixed inset-0 z-[105] flex items-center justify-center pgy-overlay">
      <div className="absolute inset-0 space-veil-in pgy-overlay" onClick={onClose} />
      <div className="relative w-full max-w-sm m-5 modal-sheet backdrop-blur-xl rounded-2xl shadow-2xl p-4 max-h-[72vh] overflow-y-auto border modal-line space-sheet-pop">
        <div className="flex items-center justify-between pb-2.5">
          <span className="text-[9px] text-brown-light/45 tracking-[0.4em] pl-[0.4em] uppercase font-display">添加 App 框</span>
          <button onClick={onClose} className="text-brown-light/40 hover:text-brown p-1" title="关闭"><X size={16} /></button>
        </div>
        <p className="text-[9px] text-brown-light/40 dark:text-[#f2ead9]/40 tracking-[0.2em] pb-2 uppercase font-display">widgets · 小组件 / 文件夹</p>
        <div className="grid grid-cols-4 gap-x-2 gap-y-3.5 pb-3">
          {WIDGET_DEFS.map((w) => (
            <button key={w.kind} onClick={() => onAdd(w.kind)} className="flex flex-col items-center gap-1.5 active:scale-95 transition-transform">
              <span className="w-11 h-11 rounded-[14px] border border-accent/20 dark:border-accent/15 bg-white/60 dark:bg-white/10 flex items-center justify-center">
                <w.icon size={17} className="text-brown/70 dark:text-[#f2ead9]/85" strokeWidth={1.6} />
              </span>
              <span className="text-[10px] text-brown/75 dark:text-[#f2ead9]/75 leading-none">{w.label}</span>
            </button>
          ))}
          {FOLDERS.map((f) => (
            <button key={f.key} onClick={() => onAdd(`f-${f.key}`)} className="flex flex-col items-center gap-1.5 active:scale-95 transition-transform">
              <span className="w-11 h-11 rounded-[14px] border border-accent/20 dark:border-accent/15 bg-white/60 dark:bg-white/10 flex items-center justify-center">
                <Folder size={17} className="text-brown/70 dark:text-[#f2ead9]/85" strokeWidth={1.6} />
              </span>
              <span className="text-[10px] text-brown/75 dark:text-[#f2ead9]/75 leading-none">{f.name}夹</span>
            </button>
          ))}
        </div>
        <p className="text-[9px] text-brown-light/40 dark:text-[#f2ead9]/40 tracking-[0.2em] pb-2 uppercase font-display">style · 风格装饰（线 / 标题 / 花纹，能拖能缩能删）</p>
        <div className="grid grid-cols-4 gap-x-2 gap-y-3.5 pb-3">
          {DECO_TILE_DEFS.map((d) => (
            <button key={d.kind} onClick={() => onAdd(d.kind)} className="flex flex-col items-center gap-1.5 active:scale-95 transition-transform">
              <span className="w-11 h-11 rounded-[14px] border border-accent/20 dark:border-accent/15 bg-white/60 dark:bg-white/10 flex items-center justify-center">
                <d.icon size={17} className="text-brown/70 dark:text-[#f2ead9]/85" strokeWidth={1.6} />
              </span>
              <span className="text-[10px] text-brown/75 dark:text-[#f2ead9]/75 leading-none">{d.label}</span>
            </button>
          ))}
        </div>
        <p className="text-[9px] text-brown-light/40 dark:text-[#f2ead9]/40 tracking-[0.2em] pb-2 uppercase font-display">apps · 全部 {ALL_FEATURES.length} 个板块</p>
        <div className="grid grid-cols-4 gap-x-2 gap-y-3.5 pb-1">
          {ALL_FEATURES.map((app) => {
            const Icon = featureIcon(app.id, iconSkin);
            return (
              <button key={app.id} onClick={() => onAdd(`a-${app.id}`)} className="flex flex-col items-center gap-1.5 active:scale-95 transition-transform">
                <span className="w-11 h-11 rounded-[14px] border border-accent/20 dark:border-accent/15 bg-white/60 dark:bg-white/10 flex items-center justify-center">
                  <Icon size={17} className="text-brown/70 dark:text-[#f2ead9]/85" strokeWidth={1.6} />
                </span>
                <span className="text-[10px] text-brown/75 dark:text-[#f2ead9]/75 leading-none">{app.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}

const ALL_ROLES = '__all__'; // 「全部」视图：不按 ai_id 过滤，看所有角色的汇总

export function SpacePage() {
  const setPage = useAppStore((s) => s.setPage);
  // 二九六〇批：极地皮肤下桌面功能图标换考察装备系，App格图标外加测绘刻度环（CSS）
  const polarSkin = useAppStore((s) => s.themeSkin === 'polar');
  // 五〇三〇批：像素农场桌面图标换农场说法系（刻度环 CSS 由 html.skin-polar 门控，农场不长环）
  const farmSkin = useAppStore((s) => s.themeSkin === 'farm');
  const celestialSkin = useAppStore((s) => s.themeSkin === 'celestial');
  const linenSkin = useAppStore((s) => s.themeSkin === 'linen');
  const iconSkin = linenSkin ? ('linen' as const) : celestialSkin ? ('celestial' as const) : farmSkin ? ('farm' as const) : polarSkin;
  // 页面背景图日/夜各一套；一三一〇批起走空间线回落链（没设空间壁纸时回落主页壁纸），
  // 与 App.tsx 常驻背景层同一口径——有图就关掉 --v4-bg 渐变让壁纸透上来。
  const spaceBg = useSpaceLineBg('page-bg-space');
  const currentAiId = useAppStore((s) => s.currentAiId);
  const currentPage = useAppStore((s) => s.currentPage); // 二〇八批·白屏兜底：本页变可见时补量画布宽度
  const roles = useAppStore((s) => s.roles);
  // 视图角色：决定概览读谁的数据。默认看当前聊天的角色，可切「全部」或任一角色。
  const spaceViewAiId = useAppStore((s) => s.spaceViewAiId);
  const setSpaceViewAiId = useAppStore((s) => s.setSpaceViewAiId);
  const collectedMsgs = useAppStore((s) => s.collectedMsgs);
  const viewAiId = spaceViewAiId || currentAiId;
  const selRole = roles.find((r) => r.id === viewAiId);
  const [showRolePicker, setShowRolePicker] = useState(false);
  const aiFilter = viewAiId === ALL_ROLES ? null : viewAiId;
  const cacheKey = `space-previews-v2-active-${viewAiId}`;
  const [previews, setPreviews] = useState<Record<string, ModulePreview>>(() => getCache<Record<string, ModulePreview>>(cacheKey) ?? {});
  const [refreshing, setRefreshing] = useState(false);
  const [showSummaryModal, setShowSummaryModal] = useState(false);
  const [openFolder, setOpenFolder] = useState<(typeof FOLDERS)[number] | null>(null);
  const [genErr, setGenErr] = useState('');
  const genFlash = useSaveFlash();

  // ── v6 自由桌面状态：格子数组 + 画布宽度 + 编辑/选中/拖拽 + 底图 + 贴纸层 ──
  const cardBackgrounds = useAppStore((s) => s.cardBackgrounds);
  const setCardBackground = useAppStore((s) => s.setCardBackground);
  const clearCardBackground = useAppStore((s) => s.clearCardBackground);
  const [tiles, setTiles] = useState<TileV2[] | null>(loadTilesV2);
  const [tileNames, setTileNames] = useState<Record<string, string>>(loadTileNames);
  const [spaceFolders, setSpaceFolders] = useState<Record<string, string[]>>(loadSpaceFolders);
  const [renaming, setRenaming] = useState<TileV2 | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [selTile, setSelTile] = useState<string | null>(null);
  // 头部文字可编辑(同首页系统)：编辑桌面模式下点 眉标/标题/副标 → 改内容+字号；存 space-text-custom
  const [spaceText, setSpaceText] = useState<Record<string, { text?: string; size?: number }>>(() => {
    try { return JSON.parse(localStorage.getItem('space-text-custom') || '{}'); } catch { return {}; }
  });
  const [spaceTextEdit, setSpaceTextEdit] = useState<{ id: string; def: string; defSize: number } | null>(null);
  const saveSpaceText = (id: string, patch: { text?: string; size?: number }) => {
    setSpaceText((prev) => {
      const next = { ...prev, [id]: { ...prev[id], ...patch } };
      try { localStorage.setItem('space-text-custom', JSON.stringify(next)); } catch { /* 忽略 */ }
      return next;
    });
  };
  const clearSpaceText = (id: string) => {
    setSpaceText((prev) => { const { [id]: _, ...rest } = prev; try { localStorage.setItem('space-text-custom', JSON.stringify(rest)); } catch { /* 忽略 */ } return rest; });
  };
  const stc = (id: string, def: string) => spaceText[id]?.text ?? def;
  const stsz = (id: string, def: number) => spaceText[id]?.size ?? def;
  const [showStickerMenu, setShowStickerMenu] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showTemplateConfirm, setShowTemplateConfirm] = useState(false);
  const spaceDecos = useDecoLayer('space-widgets');
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const [canvasW, setCanvasW] = useState(0);
  const [dragId, setDragId] = useState<string | null>(null);
  const dragRef = useRef<{ id: string; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);
  const editUploadKey = useRef<string | null>(null);
  const editFileRef = useRef<HTMLInputElement>(null);
  // v7 页面级共享上传器（长按菜单「上传图片」全走它）
  const spaceUploader = usePageUploader((key, url) => setCardBackground(key, url));

  // 量画布宽度（390px 手机 Web，但转屏/桌面也稳）
  // 二〇八批·白屏根治：空间页是 display:none 保活的常驻tab，隐藏时 clientWidth=0；原来会把0写进canvasW，
  // 回到本页若 ResizeObserver 没及时重触发，就用 canvasW=0 渲染→整页空白（切后台再回来才好）。修法：
  // ①量到0一律忽略(保留上次真实宽度,隐藏态不清零)②本页变可见时用 rAF 强制重量一次(等布局落定)。
  useEffect(() => {
    const el = canvasHostRef.current;
    if (!el) return;
    const update = () => { const w = el.clientWidth; if (w > 0) setCanvasW(w); };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // 本页从隐藏切到可见(currentPage→'space')时补量一次——ResizeObserver 对 display 切换偶尔不触发，这是兜底
  useEffect(() => {
    if (currentPage !== 'space') return;
    let raf1 = 0; let raf2 = 0;
    const measure = () => { const el = canvasHostRef.current; if (el && el.clientWidth > 0) setCanvasW(el.clientWidth); };
    raf1 = requestAnimationFrame(() => { measure(); raf2 = requestAnimationFrame(measure); });
    return () => { cancelAnimationFrame(raf1); cancelAnimationFrame(raf2); };
  }, [currentPage]);

  // 二二二批·默认桌面对账（修一类别修一例）：DEFAULT_TILE_ORDER 后来新增的板块，对已有 v2 存档的
  // 桌面从不出现（0714的小世界/工作台/TA的房间 + 0718人格匣子同病，只能自己去添加App框翻）。
  // 一次性对账：把"默认该有、存档里没有、且从没对过账"的板块追加到桌面最底部；对过账的 kind 记进
  // space-tiles-reconciled——之后用户自己删掉＝尊重，不再复活。首次对账的老桌面只补 v6 之后才进
  // 默认清单的四个（更早缺的当作用户删过的，不惊扰）。
  // 二二五批·排版保命三件套之二三：①写失败横幅（persistTiles 广播的事件在这亮一行字）
  // ②退后台补写一次——iOS 杀 PWA 有概率丢最近的 localStorage 写入，退到后台(必经之路)时把当前排版再落一次盘最稳。
  const [tilesPersistFail, setTilesPersistFail] = useState(false);
  const [idbChecked, setIdbChecked] = useState(false);
  const tilesRef = useRef<TileV2[] | null>(null);
  useEffect(() => { tilesRef.current = tiles; }, [tiles]);
  useEffect(() => {
    const onFail = () => setTilesPersistFail(true);
    // 退后台=iOS强杀前的最后一站：localStorage补写一次+IDB立即镜像(不等防抖)，两条腿都落
    const onHide = () => { if (document.visibilityState === 'hidden' && tilesRef.current) { persistTiles(tilesRef.current); mirrorDeskToIdbNow(); } };
    window.addEventListener('pgy-tiles-persist-fail', onFail);
    document.addEventListener('visibilitychange', onHide);
    return () => { window.removeEventListener('pgy-tiles-persist-fail', onFail); document.removeEventListener('visibilitychange', onHide); };
  }, []);

  // 二二五批b·开机对表：IDB镜像比localStorage新(带1.5秒余量)=上次强杀吞了写入 → 从IDB把排版找回来。
  // 对完表才放行下面的默认桌面对账(recon)，避免拿旧桌面对账后又被找回的新桌面盖掉。
  useEffect(() => {
    void (async () => {
      try {
        const rec: any = await idbGet('space-desk-v1');
        const lsAt = parseInt(localStorage.getItem(`${TILES_V2_KEY}-at`) || '0', 10);
        // 八九一批：空镜像若带 emptied 标记=用户删光的明确意图，同样按时间戳找回——
        // 以前这里要求 tiles.length>0，删光桌面后被强杀吞掉写入时，更新的空镜像被判无效→旧格子复活（P2遗留收口）。
        // 不带标记的空记录（老版本异常写入）维持旧口径不采用，防止误清用户桌面。
        if (rec && Array.isArray(rec.tiles) && (rec.tiles.length > 0 || rec.emptied === true) && rec.at > lsAt + 1500) {
          localStorage.setItem(TILES_V2_KEY, JSON.stringify(rec.tiles));
          localStorage.setItem(`${TILES_V2_KEY}-at`, String(rec.at));
          setTiles(rec.tiles as TileV2[]);
          if (rec.names && typeof rec.names === 'object') {
            localStorage.setItem(TILE_NAMES_KEY, JSON.stringify(rec.names));
            setTileNames(rec.names as Record<string, string>);
          }
          console.log('[空间桌面] 上次强杀吞了排版写入，已从IDB镜像找回');
        }
      } catch { /* IDB读不动就用localStorage现状 */ }
      setIdbChecked(true);
    })();
  }, []);

  // 首次无存档：全新设备直接采用右下角「编辑 → 样板排版」；只有真实 v5 旧网格键才走保留式迁移。
  // 二三〇批·校对修：必须等IDB对表完(idbChecked)——否则"localStorage被清而IDB镜像还在"的抢救场景里，
  // 这里会抢先生成默认桌面落盘+镜像，把IDB里的旧桌面盖掉，找回机制被自己人打死。
  // （本effect特意放在 idbChecked 声明之后——deps数组渲染期求值，放前面会撞TDZ崩页。）
  useEffect(() => {
    if (canvasW > 0 && tiles == null && idbChecked) {
      const initial = genInitialLayout(canvasW);
      setTiles(initial.tiles);
      persistTiles(initial.tiles);
      setTileNames(initial.names);
      localStorage.setItem(TILE_NAMES_KEY, JSON.stringify(initial.names));
    }
  }, [canvasW, tiles, idbChecked]);

  // 第三五六批：玩耍区已有“游戏”文件夹，旁边的“小游戏”App框是重复入口。
  // 新默认/一键排版不再生成；老桌面只迁一次删除现有 a-games，小游戏、钓鱼、农场和全部存档都不动。
  // 迁移后用户若从“添加App框”明确加回来会尊重，不会每次打开又删。
  useEffect(() => {
    if (!idbChecked || !tiles || localStorage.getItem(REMOVE_DEFAULT_GAMES_APP_KEY)) return;
    const next = tiles.filter((tile) => tile.kind !== 'a-games');
    if (next.length !== tiles.length) {
      setTiles(next);
      persistTiles(next);
      mirrorDeskToIdbNow();
    }
    try { localStorage.setItem(REMOVE_DEFAULT_GAMES_APP_KEY, '1'); } catch { /* 存储满时下次再迁 */ }
  }, [idbChecked, tiles]);

  const reconRan = useRef(false);
  useEffect(() => {
    if (canvasW <= 0 || !tiles || reconRan.current || !idbChecked) return; // 二二五批b：等IDB对表完再对账
    reconRan.current = true;
    const RECON_KEY = 'space-tiles-reconciled';
    // 二六〇批·自审：合法的空存档=用户删光是明确意图——recon首轮(账本缺失)也不给它补默认板块，
    // 只把账本seed上防下轮再判首轮。不加这道闸，二五九批"删光不复活"会被recon首轮补4个默认抵消。
    if (tiles.length === 0 && localStorage.getItem(TILES_V2_KEY) === '[]') {
      try { localStorage.setItem(RECON_KEY, JSON.stringify(DEFAULT_TILE_ORDER)); } catch { /* 记不上下次再对 */ }
      return;
    }
    let done: string[] = [];
    try { done = JSON.parse(localStorage.getItem(RECON_KEY) || '[]'); } catch { /* 当作首次 */ }
    const doneSet = new Set(done);
    const have = new Set(tiles.map((t) => t.kind));
    const missing = DEFAULT_TILE_ORDER.filter((k) => !have.has(k) && !doneSet.has(k));
    try { localStorage.setItem(RECON_KEY, JSON.stringify([...new Set([...done, ...DEFAULT_TILE_ORDER])])); } catch { /* 记不上下次再对 */ }
    const NEW_SINCE_V6 = new Set(['a-worlds', 'a-workbench', 'a-room', 'a-smart-home', 'a-persona-box', 'f-games', 'a-fishing', 'a-farming', 'a-ledger', 'a-galatea-garden']);
    const toAdd = done.length ? missing : missing.filter((k) => NEW_SINCE_V6.has(k));
    if (!toAdd.length) return;
    const colPxL = (canvasW - 3 * CANVAS_GAP) / 4;
    const rowPx = colPxL + 14;
    const yStart = tiles.length ? Math.max(...tiles.map((t) => t.y + (t.r || 1) * (rowPx + CANVAS_GAP))) : 0;
    const added: TileV2[] = toAdd.map((k, i) => ({
      id: k, kind: k, scale: 1, c: 1, r: 1,
      x: ((i % 4) * (colPxL + CANVAS_GAP)) / canvasW * 100,
      y: Math.round(yStart + Math.floor(i / 4) * (rowPx + CANVAS_GAP)),
    }));
    const next = [...tiles, ...added];
    setTiles(next);
    persistTiles(next);
  }, [canvasW, tiles, idbChecked]);

  const colPx = canvasW > 0 ? (canvasW - 3 * CANVAS_GAP) / 4 : 74;

  // 一块格子的基础尺寸(未缩放)与实际尺寸：widget 自定义了名字才在下方多出一行标签(+22)。
  // 风格装饰里的"线/标题"是很矮的横条（角框例外＝正常盒子高，框住一组用）。
  const tileDims = (t: TileV2) => {
    const isLabeled = t.kind.startsWith('f-') || t.kind.startsWith('a-');
    const isThinDeco = isDecoKind(t.kind) && t.kind !== 'deco-corner' && t.kind !== 'deco-arch'; // 二〇八批：拱窗框和四角框一样是"框一组"的盒子高度
    const labelExtra = !isLabeled && !isDecoKind(t.kind) && tileNames[t.id] ? 22 : 0;
    const bw = t.c * colPx + (t.c - 1) * CANVAS_GAP;
    const bh = isThinDeco ? (t.kind === 'deco-label' ? 34 : 26) : t.r * (colPx + 14) + (t.r - 1) * CANVAS_GAP + labelExtra;
    return { bw, bh, w: bw * t.scale, h: bh * t.scale };
  };

  // 画布高度：最低一块格子底部 + 边距；编辑模式再多 40vh 空白（拖得更低会跟着继续加长），
  // 点完成后自动裁回（高度公式立即少掉那 40vh）。
  const maxBottom = (tiles ?? []).reduce((acc, t) => Math.max(acc, t.y + tileDims(t).h), 0);

  // ── 编辑模式：自由拖动（不是交换）。按下记原点，移动>6px 判定为拖拽；没动过=点选（弹缩放滑杆）──
  const onTilePointerDown = (t: TileV2, e: React.PointerEvent) => {
    if (!editMode || canvasW <= 0) return;
    e.preventDefault();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch {}
    dragRef.current = { id: t.id, sx: e.clientX, sy: e.clientY, ox: (t.x / 100) * canvasW, oy: t.y, moved: false };
    setDragId(t.id);
  };

  const onTilePointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved && Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
    d.moved = true;
    setTiles((prev) => (prev ?? []).map((t) => {
      if (t.id !== d.id) return t;
      const { w } = tileDims(t);
      const wPct = (w / canvasW) * 100;
      const nx = Math.min(Math.max(((d.ox + dx) / canvasW) * 100, 0), Math.max(0, 100 - wPct));
      return { ...t, x: nx, y: Math.max(0, Math.round(d.oy + dy)) };
    }));
  };

  const onTilePointerUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    setDragId(null);
    if (!d) return;
    if (!d.moved) {
      setSelTile((cur) => (cur === d.id ? null : d.id));
      return;
    }
    setTiles((prev) => { if (prev) persistTiles(prev); return prev; });
  };

  // 无级缩放 0.6~1.8（底部滑杆连续调）
  const setTileScale = (id: string, scale: number) => {
    setTiles((prev) => {
      const next = (prev ?? []).map((t) => (t.id === id ? { ...t, scale } : t));
      persistTiles(next);
      return next;
    });
  };

  // 尺寸档位（1×1/2×1/3×1/2×2）恢复保留，与无级缩放并存：档位定格子"形状"（跨几列几行），滑杆微调大小。
  const setTileSpan = (id: string, size: TileSize) => {
    const span = TILE_SPAN[size];
    setTiles((prev) => {
      const next = (prev ?? []).map((t) => {
        if (t.id !== id) return t;
        const nt = { ...t, c: span.c, r: span.r };
        // 变宽后可能超出画布右缘：把 x 拉回可视范围
        if (canvasW > 0) {
          const bw = nt.c * colPx + (nt.c - 1) * CANVAS_GAP;
          const wPct = ((bw * nt.scale) / canvasW) * 100;
          nt.x = Math.min(nt.x, Math.max(0, 100 - wPct));
        }
        return nt;
      });
      persistTiles(next);
      return next;
    });
  };

  // 一键对齐：把所有格子自动吸附到 4 列网格——按当前位置从上到下、从左到右依次找"第一个塞得下的洞"，
  // 上下左右对齐、间距归一（格子按当前实际大小含缩放折算占几列几行）。不点就保持自由摆放。
  // 装饰小组件（线/组标题/花纹…）不参与对齐（2026-07-12 用户点名）——它们是你亲手摆的排版，原地不动。
  const alignTiles = () => {
    if (canvasW <= 0) return;
    const rowPx = colPx + 14;
    const sorted = [...(tiles ?? [])].filter((t) => !isDecoKind(t.kind)).sort((a, b) => (a.y - b.y) || (a.x - b.x));
    const occ: boolean[][] = [];
    const ensure = (r: number) => { while (occ.length <= r) occ.push([false, false, false, false]); };
    const fits = (r: number, c: number, sc: number, sr: number) => {
      if (c + sc > 4) return false;
      for (let i = r; i < r + sr; i++) { ensure(i); for (let j = c; j < c + sc; j++) if (occ[i][j]) return false; }
      return true;
    };
    // 装饰物=障碍物（2026-07-12 根治"对齐后App压到我的线/装饰上"）：装饰本身一格不动，
    // 把它们占着的格子先标成占用，App框只往剩下的洞里排——组标题/分隔线的分组视觉不再被对齐打散。
    // （之前只是"不动装饰"，但App全部往上打包会盖到装饰原来的位置，看起来就像线被移了。）
    for (const d of (tiles ?? [])) {
      if (!isDecoKind(d.kind)) continue;
      const { w, h } = tileDims(d);
      const px = (d.x / 100) * canvasW;
      const c0 = Math.max(0, Math.min(3, Math.floor(px / (colPx + CANVAS_GAP))));
      const c1 = Math.max(c0, Math.min(3, Math.ceil((px + w) / (colPx + CANVAS_GAP)) - 1));
      const r0 = Math.max(0, Math.floor(d.y / (rowPx + CANVAS_GAP)));
      const r1 = Math.max(r0, Math.floor((d.y + Math.max(1, h) - 1) / (rowPx + CANVAS_GAP)));
      for (let r = r0; r <= r1; r++) { ensure(r); for (let c = c0; c <= c1; c++) occ[r][c] = true; }
    }
    const byId = new Map<string, TileV2>();
    for (const t of sorted) {
      const { w, h } = tileDims(t);
      // 实际占几列几行（缩放>1 会多占一格，防对齐后互相压住）
      const sc = Math.min(4, Math.max(1, Math.ceil((w - CANVAS_GAP * 0.5) / (colPx + CANVAS_GAP))));
      const sr = Math.max(1, Math.ceil((h - CANVAS_GAP * 0.5) / (rowPx + CANVAS_GAP)));
      // 二〇八批·用户点名：对齐=**就地吸附到网格**，不是从左上角密集打包！——
      // 原来是"每行填满再换行"，把你故意留的空隙压掉、下面的格子吸上来填满、多的挤到下个板块。
      // 现在按格子**当前位置**算出它最近的目标列/行，只做吸附：留白保留、列不乱跑。
      const px = (t.x / 100) * canvasW;
      let cTarget = Math.round(px / (colPx + CANVAS_GAP));
      cTarget = Math.max(0, Math.min(4 - sc, cTarget)); // 卡进 0..(4-占列) 防越界
      const rTarget = Math.max(0, Math.round(t.y / (rowPx + CANVAS_GAP)));
      // 目标格若被占（和别的格子/装饰撞上），只在**同一列**往下找最近的空行，不横向重排、不上移
      let r = rTarget;
      for (let guard = 0; guard < 400; guard++) { ensure(r); if (fits(r, cTarget, sc, sr)) break; r++; }
      for (let i = r; i < r + sr; i++) for (let j = cTarget; j < cTarget + sc; j++) { ensure(i); occ[i][j] = true; }
      byId.set(t.id, {
        ...t,
        x: (cTarget * (colPx + CANVAS_GAP)) / canvasW * 100,
        y: Math.round(r * (rowPx + CANVAS_GAP)),
      });
    }
    setTiles((prev) => {
      const next = (prev ?? []).map((t) => byId.get(t.id) || t);
      persistTiles(next);
      return next;
    });
  };

  // ── 一键样板排版（2026-07-12 用户点名"板块太多太杂，帮我规划一个有序的布局"）──
  // 五组分区：记忆的抽屉 / 一起的日常 / 共同的时光 / 出门与玩耍 / 工具箱，每组一条组标题线、
  // 组间不同风格的装饰线隔开，组内 4 列密排。会整个重排桌面（底图/贴纸/文件夹内容都不动，只动格子位置）。
  const applyTemplateLayout = () => {
    if (canvasW <= 0) return;
    const layout = genTemplateLayout(canvasW, tileNames);
    setTiles(layout.tiles);
    persistTiles(layout.tiles);
    setTileNames(layout.names);
    localStorage.setItem(TILE_NAMES_KEY, JSON.stringify(layout.names));
    setSelTile(null);
    setShowTemplateConfirm(false);
  };

  // 添加新 App 框：放到画布最底下，直接选中方便马上调（装饰线/标题默认横着占3列，角框2x2）
  const addTile = (kind: string) => {
    const size = DEFAULT_TILE_SIZES[kind] ?? (isDecoKind(kind) ? ((kind === 'deco-corner' || kind === 'deco-arch') ? '2x2' : '3x1') : '1x1');
    const span = TILE_SPAN[size];
    const t: TileV2 = {
      id: `${kind}~${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`,
      kind, scale: 1, c: span.c, r: span.r,
      x: 6, y: Math.round(maxBottom + CANVAS_GAP),
    };
    setTiles((prev) => {
      const next = [...(prev ?? []), t];
      persistTiles(next);
      return next;
    });
    setSelTile(t.id);
    setShowAddModal(false);
  };

  // 删除格子（编辑态角上小×；随时能从「添加App框」加回来）
  const removeTile = (id: string) => {
    setTiles((prev) => {
      const next = (prev ?? []).filter((t) => t.id !== id);
      persistTiles(next);
      return next;
    });
    setSelTile((cur) => (cur === id ? null : cur));
  };

  // 重命名（存 space-tile-names，键=格子实例id；空=恢复默认）
  const renameTile = (id: string, name: string) => {
    setTileNames((prev) => {
      const next = { ...prev };
      if (name) next[id] = name;
      else delete next[id];
      localStorage.setItem(TILE_NAMES_KEY, JSON.stringify(next));
      return next;
    });
  };

  // 文件夹内容编辑（存 space-folders）
  const toggleFolderItem = (key: string, fid: string) => {
    setSpaceFolders((prev) => {
      const cur = prev[key] || [];
      if (GAME_SECTION_SET.has(fid)) {
        // 游戏夹里的三个入口固定不误删；别的夹不允许再把钓鱼/农场误放进去。
        if (key === 'games') return prev;
        const cleaned = cur.filter((x) => !GAME_SECTION_SET.has(x));
        if (cleaned.length === cur.length) return prev;
        const next = { ...prev, [key]: cleaned };
        localStorage.setItem(SPACE_FOLDERS_KEY, JSON.stringify(next));
        return next;
      }
      const next = { ...prev, [key]: cur.includes(fid) ? cur.filter((x) => x !== fid) : [...cur, fid] };
      localStorage.setItem(SPACE_FOLDERS_KEY, JSON.stringify(next));
      return next;
    });
  };

  const handleEditFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const key = editUploadKey.current;
    e.target.value = '';
    if (!file || !key) return;
    // 不再"超过5MB静默拒绝"：自动缩图，手机原图也传得上
    setCardBackground(key, await readImageScaled(file, 1600));
  };

  const loadPreviews = useCallback(async () => {
    const results: Record<string, ModulePreview> = {};
    const withAi = (q: any) => (aiFilter ? q.eq('ai_id', aiFilter) : q);
    // 二五九批·空间页探子HIGH：Supabase查询失败**不抛异常**(返回{count:null,error})——以前count||0把
    // 失败当成0条，无条件setCache后全0永久缓存(dataCache TTL=0)，桌面所有widget归零且刷新前不自愈。
    // 读取失败≠表空(二四九批summaryGen同款红线)：任一count查询带error→本轮不落缓存不盖显示。
    let anyErr = false;

    // memory 由下方容量聚合单独读取，避免先查一次 legacy 总量再立刻覆盖。
    const countQueries = Object.entries(MODULE_TABLES).filter(([mod]) => mod !== 'memory').map(async ([mod, table]) => {
      try {
        let q = supabase.from(table).select('id', { count: 'exact', head: true });
        // app_usage 是设备级数据、没有 ai_id 列，不按角色过滤
        if (table !== 'app_usage' && aiFilter) q = q.eq('ai_id', aiFilter);
        const { count, error } = await q;
        if (error || typeof count !== 'number') { anyErr = true; return; }
        results[mod] = { count };
      } catch {
        anyErr = true;
      }
    });
    await Promise.all(countQueries);

    // 空间卡和记忆中心必须共用 V2「当前在用」口径。旧卡只数 legacy 未归档行，
    // V2 原生记忆会漏掉，于是同一角色两个入口会相差几十条；RPC 不可用时才退旧表。
    let activeMemoryCount: number | null = null;
    let memoryCountBasis: ModulePreview['countBasis'] = 'v2-active';
    try {
      const capacity = await supabase.rpc('memory_capacity_stats', { p_ai_id: aiFilter || null });
      const activeRaw = (capacity.data as any)?.totals?.active;
      const active = Number(activeRaw);
      if (!capacity.error && activeRaw != null && Number.isFinite(active)) activeMemoryCount = Math.max(0, active);
    } catch { /* 下面走旧表只读兜底 */ }
    if (activeMemoryCount === null) {
      try {
        let mq = supabase.from('companion_memory').select('id', { count: 'exact', head: true }).eq('archived', false);
        if (aiFilter) mq = mq.eq('ai_id', aiFilter);
        const { count, error } = await mq;
        if (!error && typeof count === 'number') {
          activeMemoryCount = count;
          memoryCountBasis = 'legacy-active';
        }
      } catch { /* 统一在下方记失败 */ }
    }
    if (activeMemoryCount === null) anyErr = true;
    else results.memory = { count: activeMemoryCount, countBasis: memoryCountBasis };

    try {
      // 音乐横条 widget：最近一首点歌
      // 二二六〇批：widget查询也要认error——supabase查询失败不抛异常（返回{data:null,error}），
      // 以前只catch网络级抛错，RLS/4xx静默变"没有点歌"照常落缓存（读取失败≠没数据，二五九批同款红线）。
      const { data: song, error: songErr } = await withAi(supabase
        .from('song_requests').select('title, artist')).order('created_at', { ascending: false }).limit(1);
      if (songErr) anyErr = true;
      else if (song?.[0]) results.music = { ...results.music, latest: [song[0].title, song[0].artist].filter(Boolean).join(' · ') };
    } catch { anyErr = true; }

    try {
      // 心情方形 widget：本月心情小格
      const bNow = bjShift();
      // 二〇四批手拼"YYYY-MM-01"防 toISOString 挪日不变；三六二〇批把"本月"从设备本地月改北京月(date列=台北/北京口径)。
      const monthStartDate = `${bNow.getUTCFullYear()}-${String(bNow.getUTCMonth() + 1).padStart(2, '0')}-01`;
      const { data: moodData, error: moodErr } = await withAi(supabase
        .from('mood_entries').select('date, mood, updated_by').gte('date', monthStartDate));
      if (moodErr) anyErr = true;
      if (moodData && moodData.length > 0) {
        const dayMap: Record<number, { user?: string; companion?: string }> = {};
        moodData.forEach((m: any) => {
          const dateStr = String(m.date || '');
          const day = dateStr.includes('-') ? parseInt(dateStr.split('-')[2]) : new Date(dateStr).getDate();
          if (!day || isNaN(day)) return;
          if (!dayMap[day]) dayMap[day] = {};
          const color = MOOD_COLORS[m.mood] || '#c8a470';
          // 🟢体检补漏·二人假设：以前只认 updated_by==='companion'，第三角色记的心情被算进"我"那半格——
          // 角色侧=任何非User(user)的条目（与心情日历页 updated_by!=='user' 口径一致）。
          if (m.updated_by && m.updated_by !== 'user') dayMap[day].companion = color;
          else dayMap[day].user = color;
        });
        const grid: Array<{ day: number; userColor: string; companionColor: string }> = [];
        Object.entries(dayMap).forEach(([d, v]) => {
          grid.push({ day: parseInt(d), userColor: v.user || v.companion || 'transparent', companionColor: v.companion || v.user || 'transparent' });
        });
        results.mood = { ...results.mood, moodGrid: grid };
      }
    } catch { anyErr = true; }

    try {
      // 碎碎念便签 widget：最近一条碎碎念
      const { data: mb, error: mbErr } = await withAi(supabase
        .from('mumble_entries').select('content')).order('created_at', { ascending: false }).limit(1);
      if (mbErr) anyErr = true;
      else if (mb?.[0]?.content) results.mumble = { ...results.mumble, latest: mb[0].content };
    } catch { anyErr = true; }

    try {
      // 共读摊开书 widget：最近一本书的书名/进度
      const { data: bk, error: bkErr } = await withAi(supabase
        .from('shared_reading').select('book_title, current_page, total_pages')).order('created_at', { ascending: false }).limit(1);
      if (bkErr) anyErr = true;
      else if (bk?.[0]) results.read = { ...results.read, book: { title: bk[0].book_title || '还没有书', cur: bk[0].current_page || 0, total: bk[0].total_pages || 0 } };
    } catch { anyErr = true; }

    try {
      // 零花钱银行卡 widget：余额（单角色=该角色钱包；"全部"=各角色钱包求和）
      let wq = supabase.from('companion_wallet').select('balance');
      if (aiFilter) wq = wq.eq('ai_id', aiFilter);
      const { data: ws, error: wsErr } = await wq;
      if (wsErr) anyErr = true;
      else if (ws) results.money = { ...results.money, balance: ws.reduce((acc: number, r: any) => acc + (Number(r.balance) || 0), 0) };
    } catch { anyErr = true; }

    try {
      // 牵挂：只数"活跃"的（folder 角标用）
      let cq = supabase.from('concerns').select('id', { count: 'exact', head: true }).eq('status', 'active');
      if (aiFilter) cq = cq.eq('ai_id', aiFilter);
      const { count, error } = await cq;
      if (!error && typeof count === 'number') results.concerns = { count };
      else anyErr = true;
    } catch { anyErr = true; }

    if (anyErr) {
      // 有查询失败：只把这次拿到的部分**并进**现有显示，不落缓存、不清旧值——下次刷新有机会拿全。
      // 二六〇批·自审：必须字段级合并——同一模块count成/latest败(或反过来)时，键级浅并会把
      // prev里的latest/moodGrid/角标数整块盖丢。
      setPreviews((prev) => {
        const merged: Record<string, ModulePreview> = { ...prev };
        for (const [k, v] of Object.entries(results)) merged[k] = { ...(prev as any)[k], ...v };
        return merged;
      });
      // 二二六〇批（w8f1留观·2210时间线同款病）：失败还要把当日核对名额退回去——
      // 以前不退，首载失败（断网/db-token瞬断）后全天不再重试，空桌面钉死到明天。
      releaseDailyRefresh(cacheKey);
      return;
    }
    setCache(cacheKey, results);
    setPreviews(results);
  }, [aiFilter, cacheKey]);

  // 按角色分键：本机缓存秒开；重进/重启App不重复查云，过24小时至多自动核对一次。
  useEffect(() => {
    const cached = getCache<Record<string, ModulePreview>>(cacheKey) ?? {};
    if (Object.keys(cached).length > 0) setPreviews(cached);
    if (claimDailyRefresh(cacheKey)) void loadPreviews();
  }, [cacheKey, loadPreviews]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      markDailyRefresh(cacheKey);
      await loadPreviews();
    } catch {
      // 手动刷新遇到未预期的网络/解析异常时，退回当天名额，避免失败把桌面钉死 24 小时。
      releaseDailyRefresh(cacheKey);
    } finally {
      // 无论成功、部分失败还是异常，都必须收起刷新态。
      setTimeout(() => setRefreshing(false), 400);
    }
  };

  // SUMMARY_MODULES 的 key → generateModuleEntry(ENTRY_GEN) 的 key。多数同名，个别不同：零花钱→心愿。人格空间是状态面板无"写一条"，跳过。
  const CONTENT_MODULE_MAP: Record<string, string> = { money: 'wish' };
  const NO_CONTENT = new Set(['persona']);

  // 一键生成。mode='content'：让所选角色各板块真写一条新内容(存表+落聊天框)；mode='summary'：老的生成摘要+概览统计。
  const handleGenerateSummaries = async (roleIds: string[], moduleKeys: string[], mode: 'content' | 'summary' = 'summary') => {
    const st = useAppStore.getState();
    const per = (st as any).singleSummaryBudget ?? 500;

    if (mode === 'content') {
      genFlash.flash();
      const push = useChatStore.getState().pushAssistantMessage;
      (async () => {
        for (const rid of roleIds) {
          const conn = resolveRoleCreativeConn(rid);
          if (!conn) { setGenErr('先给角色配好自己的通道；角色内容不由系统AI代写'); setTimeout(() => setGenErr(''), 4500); continue; }
          for (const mk of moduleKeys) {
            if (NO_CONTENT.has(mk)) continue;
            const entryKey = CONTENT_MODULE_MAP[mk] || mk;
            try {
              const r = await generateModuleEntry(rid, entryKey, conn);
              if (r.ok && r.text) push(rid, r.text, undefined, false, false, undefined, undefined, undefined, r.usage); // 一〇二六：真实上游用量随消息落库
            } catch { /* 单个板块失败不阻断其余 */ }
          }
        }
        loadPreviews();
      })();
      return;
    }

    const res = await generateSummaries(roleIds, moduleKeys, per);
    if (res.channel) {
      genFlash.flash();
      setTimeout(() => loadPreviews(), 1000);
      return;
    }
    const { sendSilent } = useChatStore.getState();
    const total = (st as any).batchSummaryBudget ?? 4000;
    roleIds.forEach((rid) => {
      const role = st.roles.find((r) => r.id === rid);
      if (!role || !sendSilent) return;
      sendSilent(buildSummaryPrompt(rid, role.name, moduleKeys, per, total));
    });
    genFlash.flash();
  };

  // 文件夹角标数：收藏来自本地 store，其余来自概览缓存
  const collectedCount = (collectedMsgs || []).filter((c) => !aiFilter || c.aiId === aiFilter).length;
  const folderCounts: Record<string, number> = {
    memory: previews.memory?.count || 0,
    collections: collectedCount,
    concerns: previews.concerns?.count || 0,
    diary: previews.diary?.count || 0,
    mood: previews.mood?.count || 0,
    mumble: previews.mumble?.count || 0,
    music: previews.music?.count || 0,
    read: previews.read?.count || 0,
    doi: previews.doi?.count || 0,
    todo: previews.todo?.count || 0,
    money: previews.money?.count || 0,
    dream: previews.dream?.count || 0,
  };

  const days = getAnniversaryDays();
  // 二九三〇批：心情月历的「本月」按北京台历（服务端预览是东八口径，两头对齐）
  const bjNow = bjShift();
  const daysInMonth = new Date(Date.UTC(bjNow.getUTCFullYear(), bjNow.getUTCMonth() + 1, 0)).getUTCDate();
  const moodMap = new Map((previews.mood?.moodGrid || []).map((m) => [m.day, m]));

  // 格子下方标签：自定义名（space-tile-names）优先；文件夹/App 有默认名，widget 默认不显示
  const getTileLabel = (t: TileV2): React.ReactNode => {
    if (isDecoKind(t.kind)) return null; // 装饰格子的字画在里面（组标题=重命名），下方不再挂标签
    const custom = tileNames[t.id];
    if (custom) return custom;
    if (t.kind.startsWith('f-')) {
      const f = FOLDERS.find((x) => x.key === t.kind.slice(2));
      if (!f) return null;
      return (
        <>
          {f.name}
          <span className="text-[7px] v4-faint tracking-[0.18em] pl-1 uppercase font-display">{f.en}</span>
        </>
      );
    }
    if (t.kind.startsWith('a-')) return FEATURE_LOOKUP[t.kind.slice(2)]?.label ?? null;
    return null;
  };

  // ══ 每格的渲染（按"种类"出内容，返回填满格子的盒子本体；下方标签由画布层统一渲染）══
  const renderTile = (t: TileV2) => {
    const kind = t.kind;
    const onRename = () => setRenaming(t);

    // 风格装饰格子：透明无底只画符号；组标题的字＝重命名（非编辑态点一下就能改）
    if (isDecoKind(kind)) {
      return <DecoTileBody kind={kind} name={tileNames[t.id]} editMode={editMode} onEditName={onRename} />;
    }

    // ① 大照片 widget：长按=菜单传图（键 space-wbig）、点击进记忆中心；角落"N 条记忆"小胶囊
    if (kind === 'photo') return (
      <PressableTile
        bgKey="space-wbig"
        menuTitle="Photo"
        onPress={() => setPage('memory')}
        onRename={onRename}
        dimWhenImg={false}
        className="w-full h-full glass-v4 rounded-[1.6rem] active:opacity-80 transition-opacity"
      >
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-3 text-center">
          <ImagePlus size={18} className="v4-faint opacity-70" strokeWidth={1.2} />
          <span className="text-[8px] v4-faint tracking-[0.3em] pl-[0.3em] uppercase font-display leading-relaxed">long press<br />to add photo</span>
        </div>
        <div className="absolute left-2.5 bottom-2.5 glass-v4 rounded-full flex items-center gap-1.5 pl-2.5 pr-3 py-1.5">
          <Brain size={11} className="text-accent" strokeWidth={1.6} />
          <span className="text-[10px] v4-ink leading-none">{memoryCountText(previews.memory)}</span>
        </div>
      </PressableTile>
    );

    // ② 黑胶播放器 widget：旋转唱片 + 唱臂 + 最近点歌，点进点歌页（键 space-w-music）
    if (kind === 'music') return (
      <PressableTile
        bgKey="space-w-music"
        menuTitle="Music"
        onPress={() => setPage('music')}
        onRename={onRename}
        className="w-full h-full glass-v4 rounded-[1.35rem] active:opacity-80 transition-opacity"
      >
        <div className="flex items-center h-full pl-3 pr-2 gap-3">
          {/* 唱片：径向渐变胶面 + 沟纹圈 + 茶金圆标（偏心小亮点让旋转看得见），CSS 缓慢自转 */}
          <span className="relative shrink-0 w-[62px] h-[62px] block">
            <svg viewBox="0 0 94 94" className="vinyl-disc absolute inset-0 w-full h-full drop-shadow-md">
              <defs>
                <radialGradient id="sp-vinyl" cx="35%" cy="30%" r="80%">
                  <stop offset="0%" stopColor="#332d26" />
                  <stop offset="55%" stopColor="#1c1915" />
                  <stop offset="100%" stopColor="#26221c" />
                </radialGradient>
              </defs>
              <circle cx="47" cy="47" r="45" fill="url(#sp-vinyl)" />
              {[40, 35, 30, 25].map((r) => (
                <circle key={r} cx="47" cy="47" r={r} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="0.8" />
              ))}
              <circle cx="47" cy="47" r="15.5" fill="rgba(200,164,112,0.88)" />
              <circle cx="47" cy="47" r="15.5" fill="none" stroke="rgba(120,90,50,0.35)" strokeWidth="0.6" />
              <circle cx="53" cy="41" r="1.6" fill="rgba(255,250,240,0.75)" />
              <circle cx="47" cy="47" r="2.6" fill="#17130f" />
            </svg>
            {/* 唱臂：不随唱片转，压在右上 */}
            <svg viewBox="0 0 94 94" className="absolute inset-0 w-full h-full">
              <circle cx="84" cy="12" r="6" fill="rgba(120,102,84,0.5)" stroke="rgba(255,255,255,0.35)" strokeWidth="0.8" />
              <line x1="84" y1="12" x2="66" y2="40" stroke="rgba(120,102,84,0.75)" strokeWidth="2.2" strokeLinecap="round" />
              <line x1="66" y1="40" x2="60" y2="52" stroke="rgba(120,102,84,0.75)" strokeWidth="2.2" strokeLinecap="round" />
              <rect x="55.5" y="50" width="8" height="7" rx="1.6" fill="rgba(120,102,84,0.85)" transform="rotate(28 59.5 53.5)" />
            </svg>
          </span>
          <span className="flex-1 min-w-0">
            <span className="flex items-center gap-1.5 text-[8px] v4-faint tracking-[0.26em] pl-[0.26em] uppercase font-display">
              <Music size={9} strokeWidth={1.6} /> now playing
            </span>
            <span className="block text-[11.5px] v4-ink mt-0.5 font-serif leading-snug line-clamp-2">
              {previews.music?.latest || (previews.music?.count ? `共点过 ${previews.music.count} 首歌` : '还没有点歌，去点一首？')}
            </span>
            {previews.music?.count ? (
              <span className="block text-[9px] v4-faint mt-0.5 tracking-[0.12em]">{previews.music.count} songs · 点歌本</span>
            ) : null}
          </span>
          <ChevronRight size={14} className="v4-faint shrink-0" />
        </div>
      </PressableTile>
    );

    // ③ 日历 widget：纪念日天数大字，点进纪念日（键 space-w-cd）
    if (kind === 'day') return (
      <PressableTile
        bgKey="space-w-cd"
        menuTitle="Day"
        onPress={() => setPage('countdown')}
        onRename={onRename}
        className="w-full h-full glass-v4 rounded-[1.35rem] active:opacity-80 transition-opacity"
      >
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5">
          <span className="flex items-center gap-1 text-[8px] v4-faint tracking-[0.3em] pl-[0.3em] uppercase font-display">
            <Calendar size={9} strokeWidth={1.6} /> Day
          </span>
          <span className="font-display text-[2.4rem] font-light v4-gold leading-[1.05]">{days}</span>
          <span className="text-[9px] v4-sub tracking-[0.14em]">第 {days} 天 · 纪念日</span>
        </div>
      </PressableTile>
    );

    // ④ 心情 widget：本月心情小格缩略，点进心情日历（键 space-w-mood）
    if (kind === 'mood') return (
      <PressableTile
        bgKey="space-w-mood"
        menuTitle="Mood"
        onPress={() => setPage('mood')}
        onRename={onRename}
        className="w-full h-full glass-v4 rounded-[1.35rem] active:opacity-80 transition-opacity"
      >
        <div className="absolute inset-0 flex flex-col justify-between p-3 text-left">
          <span className="flex items-center gap-1 text-[8px] v4-faint tracking-[0.3em] pl-[0.3em] uppercase font-display">
            <Smile size={9} strokeWidth={1.6} /> Mood
          </span>
          <span className="grid grid-cols-7 gap-[3px]">
            {Array.from({ length: daysInMonth }, (_, i) => {
              const day = i + 1;
              const entry = moodMap.get(day);
              const hasData = entry && (entry.userColor !== 'transparent' || entry.companionColor !== 'transparent');
              const isPast = day <= bjNow.getUTCDate(); // 二九三〇批：北京台历的「今天」
              return (
                <span key={day} className="aspect-square rounded-[2px] overflow-hidden relative" style={{ backgroundColor: hasData ? undefined : (isPast ? 'rgba(200,164,112,0.16)' : 'rgba(200,180,150,0.07)') }}>
                  {hasData && (
                    <>
                      <span className="absolute inset-0" style={{ clipPath: 'polygon(0 0, 100% 0, 0 100%)', backgroundColor: entry!.userColor, opacity: 0.85 }} />
                      <span className="absolute inset-0" style={{ clipPath: 'polygon(100% 0, 100% 100%, 0 100%)', backgroundColor: entry!.companionColor, opacity: 0.85 }} />
                    </>
                  )}
                </span>
              );
            })}
          </span>
          <span className="text-[9px] v4-sub tracking-[0.14em]">本月心情</span>
        </div>
      </PressableTile>
    );

    // ⑤ 碎碎念＝歪斜小便签纸条：胶带贴角 + 最近一条碎碎念（键 space-w-mumble）
    if (kind === 'mumble') return (
      <PressableTile
        bgKey="space-w-mumble"
        menuTitle="Mumble"
        onPress={() => setPage('mumble')}
        onRename={onRename}
        className="note-paper rounded-[6px] w-full h-full rotate-[-2deg] active:scale-[0.98] transition-transform"
      >
        {/* 胶带：贴在左上角的半透明小条 */}
        <span className="absolute -top-1 left-4 w-12 h-4 rotate-[-8deg] rounded-[1px] bg-accent/18 dark:bg-accent/22 border border-white/40 dark:border-white/10 backdrop-blur-[1px]" />
        <div className="absolute inset-0 flex flex-col p-3 pt-4">
          <span className="flex items-center gap-1 text-[8px] v4-faint tracking-[0.26em] pl-[0.26em] uppercase font-display shrink-0">
            <Sparkles size={9} strokeWidth={1.6} /> mumble
          </span>
          <p className="font-serif text-[11px] v4-ink leading-[1.7] mt-1.5 flex-1 overflow-hidden line-clamp-4">
            {previews.mumble?.latest || '还没有碎碎念，等一句悄悄话…'}
          </p>
          <span className="text-[9px] v4-faint tracking-[0.14em] shrink-0">碎碎念 · {previews.mumble?.count || 0} 条</span>
        </div>
      </PressableTile>
    );

    // ⑥ 共读＝摊开的书：两页翻开 + 书名/进度（键 space-w-read）
    if (kind === 'read') return (
      <PressableTile
        bgKey="space-w-read"
        menuTitle="Reading"
        onPress={() => setPage('read')}
        onRename={onRename}
        className="w-full h-full glass-v4 rounded-[1.35rem] active:opacity-80 transition-opacity"
      >
        <div className="absolute inset-0 flex flex-col p-2.5">
          <span className="flex items-center gap-1 text-[8px] v4-faint tracking-[0.26em] pl-[0.26em] uppercase font-display px-1">
            <BookOpenCheck size={9} strokeWidth={1.6} /> reading
          </span>
          {/* 摊开的两页：中缝阴影 + 底部叠页边线（边框跟着"若有若无"基调减淡） */}
          <span className="relative flex-1 mt-1.5 grid grid-cols-2 rounded-[10px] overflow-hidden border border-white/30 dark:border-white/10" style={{ perspective: '300px' }}>
            <span className="relative flex flex-col justify-center px-2 py-1.5 bg-white/72 dark:bg-white/12" style={{ transform: 'rotateY(7deg)', transformOrigin: 'right center', backgroundImage: 'linear-gradient(90deg, rgba(255,255,255,0) 78%, rgba(90,70,50,0.12) 100%)' }}>
              <span className="font-serif text-[10.5px] v4-ink leading-snug line-clamp-3">{previews.read?.book?.title || '还没有书'}</span>
            </span>
            <span className="relative flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 bg-white/72 dark:bg-white/12" style={{ transform: 'rotateY(-7deg)', transformOrigin: 'left center', backgroundImage: 'linear-gradient(270deg, rgba(255,255,255,0) 78%, rgba(90,70,50,0.12) 100%)' }}>
              <span className="font-display text-[17px] font-light v4-gold leading-none">
                {previews.read?.book?.total ? `${Math.min(100, Math.round(((previews.read.book.cur || 0) / previews.read.book.total) * 100))}%` : '—'}
              </span>
              <span className="text-[8px] v4-faint tracking-[0.08em]">
                {previews.read?.book?.total ? `${previews.read.book.cur}/${previews.read.book.total} 页` : '去添一本'}
              </span>
            </span>
            {/* 中缝 */}
            <span className="absolute left-1/2 top-0 bottom-0 w-px bg-brown-light/25 dark:bg-white/15" />
          </span>
          <span className="text-[9px] v4-faint tracking-[0.14em] mt-1.5 px-1">共读 · {previews.read?.count || 0} 本</span>
        </div>
      </PressableTile>
    );

    // ⑦ 角色零花钱＝银行卡：芯片 + 余额大字（键 space-w-money）
    if (kind === 'money') return (
      <PressableTile
        bgKey="space-w-money"
        menuTitle="零花钱"
        onPress={() => setPage('money')}
        onRename={onRename}
        className="w-full h-full glass-v4 rounded-[1.2rem] active:opacity-80 transition-opacity"
      >
        <div className="absolute inset-0 px-4 py-2.5 flex flex-col justify-between">
          <div className="flex items-start justify-between">
            {/* 卡芯片 */}
            <span className="w-7 h-5 rounded-[4px] border border-accent/40 bg-gradient-to-br from-accent/30 to-accent/12 relative overflow-hidden">
              <span className="absolute inset-x-0 top-1/2 h-px bg-accent/40" />
              <span className="absolute inset-y-0 left-1/2 w-px bg-accent/40" />
            </span>
            <span className="text-[8px] v4-faint tracking-[0.3em] pl-[0.3em] uppercase font-display flex items-center gap-1">
              <PiggyBank size={10} strokeWidth={1.6} /> 零花钱
            </span>
          </div>
          <div className="flex items-end justify-between">
            <span className="font-display text-[1.55rem] font-light v4-gold leading-none">
              ¥ {(previews.money?.balance ?? 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}
            </span>
            <span className="text-[9px] v4-faint tracking-[0.18em] pb-0.5">•••• 小金库</span>
          </div>
        </div>
      </PressableTile>
    );

    // 文件夹：长按=菜单（传图/删图/重命名，键 space-folder-<key>），短按=开文件夹弹窗；
    // 迷你图标预览按 space-folders 实时内容渲染（对账后新功能进夹即可见）——未点开即知全貌。
    if (kind.startsWith('f-')) {
      const f = FOLDERS.find((x) => x.key === kind.slice(2));
      if (!f) return null;
      const items = (spaceFolders[f.key] || []).filter((iid) => FEATURE_LOOKUP[iid]);
      // 与主页文件夹同一个预览规划器（一三〇〇批 folderPreviewPlan，防两处各造算法）：
      // 不截断、全员可见，数量越多方块越小；空间夹格内净空≈70×70，取 sm 档预算天然装得下。
      const plan = planFolderPreview(items.length, 'sm');
      return (
        <PressableTile
          bgKey={`space-folder-${f.key}`}
          menuTitle={`Folder · ${f.en}`}
          ariaLabel={`打开「${f.name}」文件夹`}
          onPress={() => setOpenFolder(f)}
          onRename={onRename}
          className="w-full h-full glass-v4 rounded-[1.15rem] active:opacity-80 transition-opacity"
        >
          <div className="absolute inset-0 flex items-center justify-center">
            {f.key === 'memory' && <FallMark className="absolute inset-1 m-auto w-[78%] h-[78%] text-accent opacity-[.13]" />}
            <span className="relative grid" style={{ gridTemplateColumns: `repeat(${plan.cols}, ${plan.box}px)`, gap: plan.gap }} data-memory-folder={f.key === 'memory' ? 'starlight-constellation' : undefined}>
              {items.map((iid) => {
                const Icon = featureIcon(iid, iconSkin);
                return (
                  <span key={iid} className="bg-white/60 dark:bg-white/10 border border-white/35 dark:border-white/10 flex items-center justify-center" style={{ width: plan.box, height: plan.box, borderRadius: plan.radius }}>
                    <Icon size={plan.icon} className="v4-sub" strokeWidth={1.6} />
                  </span>
                );
              })}
              {items.length === 0 && <Plus size={12} className="v4-faint opacity-70 justify-self-center" strokeWidth={1.5} />}
            </span>
          </div>
        </PressableTile>
      );
    }

    // 独立 App 图标（21 个板块任一都可能出现在这，支持同功能多个入口）：
    // 长按=菜单（传图/删图/重命名，键 space-app-<id>），短按=进对应板块
    if (kind.startsWith('a-')) {
      const app = FEATURE_LOOKUP[kind.slice(2)];
      if (!app) return null;
      const Icon = featureIcon(app.id, iconSkin);
      return (
        <PressableTile
          bgKey={`space-app-${app.id}`}
          menuTitle={app.label}
          ariaLabel={`打开「${app.label}」`}
          onPress={() => setPage(app.id)}
          onRename={onRename}
          className="w-full h-full glass-v4 rounded-[1.15rem] active:opacity-80 transition-opacity"
        >
          <div className="absolute inset-0 flex items-center justify-center">
            {/* polar-glyph-ring：极地皮肤下 CSS 画一圈虚线测绘环+顶部北向刻点（index.css，同批） */}
            <span className="relative inline-flex items-center justify-center polar-glyph-ring" data-memory-entry={app.group === '记忆' ? 'starlight-seed' : undefined}>
              {app.group === '记忆' && <FallMark className="absolute w-12 h-12 text-accent opacity-[.18]" />}
              <Icon size={20} className="text-brown/70 dark:text-[#f2ead9]/85" strokeWidth={1.5} />
            </span>
          </div>
        </PressableTile>
      );
    }

    return null;
  };

  const selTileObj = editMode && selTile ? (tiles ?? []).find((t) => t.id === selTile) : undefined;

  return (
    <SpaceUploadCtx.Provider value={spaceUploader.request}>
    {/* 二八一〇批：壁纸在场给主页根也挂 .space-frost——App框(glass-v4)白天默认0.82近实底白，
        用户0813点名主页 App框/卡片同样要磨砂半透明；挂类后与40个详情页吃同一套
        --space-card-mix 玻璃档与「空间卡浓度/模糊」拉杆，主页/详情从此一个手感。无壁纸不挂=零变化。 */}
    <div className={`app-frost-scope h-full overflow-hidden v4-page-bg relative isolate${spaceBg ? ' space-frost' : ''}`} style={{ backgroundImage: spaceBg ? 'none' : undefined }}>
    <div ref={spaceDecos.containerRef} className="absolute inset-0 overflow-y-auto overflow-x-hidden">
      {/* 二二五批·排版存档写失败横幅：手机存储满时排版存不进本地，清后台重进会丢——明说，别让用户猜 */}
      {tilesPersistFail && (
        <div className="sticky top-0 z-[60] mx-3 mt-2 px-3 py-2 rounded-xl border border-rose-warm/30 bg-rose-warm/10 backdrop-blur-sm text-[11px] text-brown leading-relaxed">
          ⚠️ 排版没能存进手机（浏览器存储可能满了）——现在的布局清后台后会丢。去 设置→数据与隐私 导出一份，或清理浏览器存储后回来重新排一次。
        </div>
      )}
      {/* 装饰贴纸层（22 种造型，与首页同一套系统、独立存储键 space-widgets） */}
      <DecoLayer layer={spaceDecos} />

      {/* 头部文字编辑弹窗（编辑桌面模式点头部文字弹出）：改内容+字号+恢复默认；清空=隐藏该行 */}
      {spaceTextEdit && (
        <div className="fixed inset-0 z-[95] flex items-end justify-center pgy-overlay" onClick={() => setSpaceTextEdit(null)}>
          <div className="w-full max-w-md mx-3 mb-6 rounded-2xl border modal-line modal-sheet backdrop-blur-xl p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2.5">
              <span className="text-[10px] text-brown-light/70 dark:text-brown-light/40 tracking-[0.22em] uppercase font-display">Edit Text</span>
              <span className="flex-1 h-px bg-brown-light/15" />
              <span className="text-[10px] text-brown-light/40 font-serif">改这行字</span>
            </div>
            <input
              defaultValue={stc(spaceTextEdit.id, spaceTextEdit.def)}
              onChange={(e) => saveSpaceText(spaceTextEdit.id, { text: e.target.value })}
              placeholder={spaceTextEdit.id === 'title' ? '标题不能为空' : '留空 = 隐藏这行'}
              className="w-full bg-transparent border-b border-brown-light/15 pb-2 font-serif text-[14px] text-brown dark:text-[#f2ead9] placeholder-brown-light/30 focus:outline-none focus:border-accent/40 transition-colors"
            />
            <div className="flex items-center gap-2">
              <span className="text-[9px] text-brown-light/50 w-8 shrink-0">字号</span>
              <input
                type="range" min="8" max="48" step="1"
                value={stsz(spaceTextEdit.id, spaceTextEdit.defSize)}
                onChange={(e) => saveSpaceText(spaceTextEdit.id, { size: parseFloat(e.target.value) })}
                className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/30 dark:bg-[#252220] accent-accent"
              />
              <span className="text-[10px] text-brown font-mono w-9 text-right">{stsz(spaceTextEdit.id, spaceTextEdit.defSize)}px</span>
            </div>
            <div className="flex gap-2">
              <button onClick={() => { clearSpaceText(spaceTextEdit.id); setSpaceTextEdit(null); }} className="flex-1 py-2 rounded-xl bg-cream-dark/40 dark:bg-white/[0.08] text-brown dark:text-[#f2ead9] text-[12px]">恢复默认</button>
              <button onClick={() => setSpaceTextEdit(null)} className="flex-1 py-2 rounded-xl bg-brown text-cream text-[12px]">好了</button>
            </div>
          </div>
        </div>
      )}
      {/* 底部 pb-28 给悬浮 dock 让位（dock 不再占布局高度）。
          六八一批（2026-08-11 用户口述⑥"空间页面预留空白太多"）：区块间距 space-y-10→space-y-5、
          头部 pt-3→pt-1.5、页脚收薄——只压页面骨架的预留空隙，不动用户自排的格子坐标与画布逻辑。
          （八九〇批同题撞车合流：采本版；dock让位维持112px保守值，画布浏览余量24→12px已并入下方。） */}
      <div className="px-5 pt-2 pb-28 space-y-5 relative z-[1]">
        {/* Header — 编辑感 hero 保留（眉标 + 大字标题 + 衬线副标 + 时间线/一键生成/刷新） */}
        <div className="relative pt-1.5 flex items-start justify-between gap-2">
          <div className="min-w-0">
            {/* 头部三行文字：编辑桌面模式下点按=改内容+字号(清空=隐藏该行)，存 space-text-custom */}
            {stc('kicker', 'spaces of us') !== '' && (
              <div className="flex items-center gap-2.5 mb-1">
                <span className="h-[0.5px] w-5 bg-gradient-to-r from-transparent to-brown-light/30 shrink-0" />
                <span
                  {...(editMode ? { onClick: () => setSpaceTextEdit({ id: 'kicker', def: 'spaces of us', defSize: 10 }) } : {})}
                  className={`text-brown-light/50 tracking-[0.24em] uppercase font-display whitespace-nowrap ${editMode ? 'outline outline-1 outline-dashed outline-accent/40 rounded-sm cursor-pointer' : ''}`}
                  style={{ fontSize: `${stsz('kicker', 10)}px` }}
                >{stc('kicker', 'spaces of us')}</span>
              </div>
            )}
            <h1 className="font-display font-normal hero-title tracking-[0.04em] leading-none flex items-center gap-2.5">
              <Heart size={20} className="text-brown-light/45" strokeWidth={1.3} />
              <span
                {...(editMode ? { onClick: () => setSpaceTextEdit({ id: 'title', def: 'Space', defSize: 38 }) } : {})}
                className={editMode ? 'outline outline-1 outline-dashed outline-accent/40 rounded-sm cursor-pointer' : ''}
                style={{ fontSize: `${stsz('title', 38)}px` }}
              >{stc('title', 'Space') || 'Space'}</span>
            </h1>
            {stc('sub', '我们共同的空间') !== '' && (
              <p
                {...(editMode ? { onClick: () => setSpaceTextEdit({ id: 'sub', def: '我们共同的空间', defSize: 12 }) } : {})}
                className={`font-serif text-brown-light/45 mt-1.5 tracking-wide ${editMode ? 'outline outline-1 outline-dashed outline-accent/40 rounded-sm cursor-pointer inline-block' : ''}`}
                style={{ fontSize: `${stsz('sub', 12)}px` }}
              >{stc('sub', '我们共同的空间')}</p>
            )}
          </div>
          <div className="mt-1 flex items-center gap-1 shrink-0">
            <button
              onClick={() => setPage('timeline')}
              title="时间线 · 我们一路走来的痕迹"
              className="p-2 rounded-xl text-brown-light/30 hover:text-accent hover:bg-accent/5 transition-all"
            >
              <Clock size={15} />
            </button>
            <button
              onClick={() => setShowSummaryModal(true)}
              title="一键生成（内容进板块 / 摘要，可选角色·板块）"
              className={`px-2.5 py-2 rounded-xl text-[12px] flex items-center gap-1 transition-colors ${
                genFlash.saved ? genFlash.savedClass : 'text-brown-light/30 hover:text-accent hover:bg-accent/5'
              }`}
            >
              <Sparkles size={14} /> {genFlash.saved ? '已生成 ✓' : '一键生成'}
            </button>
            <button onClick={() => { handleRefresh(); window.dispatchEvent(new Event('viz-refresh')); }} title="刷新（只重读，不消耗 token）" className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all">
              <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {genErr && <div className="text-[11px] text-rose-warm/80 px-1 -mt-1">{genErr}</div>}

        {/* 角色切换 pill：点按 → 弹窗勾选(全部/某角色)。选择持久化，切换只重读缓存不烧token */}
        <button
          onClick={() => setShowRolePicker(true)}
          className="flex items-center gap-2 px-3.5 py-2 rounded-full glass-v4 text-[12px] text-brown dark:text-[#f2ead9] active:opacity-80 transition"
        >
          <span className="v4-faint text-[10px]">看</span>
          {viewAiId === ALL_ROLES
            ? <RoleAvatar group color="#c8a470" size={18} />
            : <RoleAvatar name={selRole?.name} color={selRole?.color} avatar={selRole?.avatar} size={18} />}
          <span className="font-medium">{viewAiId === ALL_ROLES ? '全部角色' : (selRole?.name || '全部角色')}</span>
          <span className="v4-faint">的空间 ⌄</span>
        </button>

        <RolePickerModal
          open={showRolePicker}
          onClose={() => setShowRolePicker(false)}
          title="看哪个角色的空间"
          options={[{ id: ALL_ROLES, name: '全部角色', color: '#c8a470', group: true }, ...roles]}
          value={viewAiId}
          onSelect={setSpaceViewAiId}
        />

        {/* ══ v6 自由画布桌面：每块格子绝对定位在 {x%, y(px)}，无级缩放；
            非编辑=固定布局（短按跳转/长按菜单照旧）；编辑=自由拖动+滑杆缩放+加删格子+传删底图。
            画布高度：最低一块格子底部+边距；编辑时再多 40vh 空白当"下一页"。 ══ */}
        <div
          ref={canvasHostRef}
          className="relative"
          style={{
            height: editMode ? `${Math.round(maxBottom) + 200}px` : `${Math.round(maxBottom) + 12}px`, // 2026-07-12 编辑模式底部拖拽余量 40vh→200px（用户点名"最后一节空白太多"）；第八九〇批浏览态下缘 24→12px
            transition: dragId ? undefined : 'height 0.25s ease',
          }}
        >
          {canvasW > 0 && (tiles ?? []).map((t, ti) => {
            const { bw, bh, w, h } = tileDims(t);
            const label = getTileLabel(t);
            return (
              <div
                key={t.id}
                data-space-tile={t.id}
                className="absolute space-tile-enter"
                style={{
                  left: `${t.x}%`,
                  top: t.y,
                  width: w,
                  height: h,
                  zIndex: dragId === t.id ? 40 : (editMode && selTile === t.id ? 20 : undefined),
                  // 一四六〇批·格子落座：错峰延迟封顶12档（后加的格子也只等最多480ms），关动效时 motion.css 置 none
                  animationDelay: `${Math.min(ti, 12) * 40}ms`,
                }}
              >
                {/* 内容按基础尺寸渲染、整体 transform 缩放——文字/图标随格子一起无级变大变小 */}
                <div
                  className="flex flex-col items-center gap-1"
                  style={{
                    width: bw,
                    height: bh,
                    transform: t.scale === 1 ? undefined : `scale(${t.scale})`,
                    transformOrigin: 'top left',
                  }}
                >
                  <div className="w-full flex-1 min-h-0 relative">{renderTile(t)}</div>
                  {label != null && (
                    <span className="text-[10px] text-brown/75 dark:text-[#f2ead9]/75 leading-none whitespace-nowrap max-w-full overflow-hidden text-ellipsis shrink-0">{label}</span>
                  )}
                </div>
                {editMode && (
                  <>
                    {/* 拖拽/点选层：盖住整格（编辑时格子原功能暂停）。拖=自由摆放；点一下=选中出缩放滑杆 */}
                    <div
                      className={`absolute inset-0 z-[5] rounded-[1.2rem] cursor-move ${selTile === t.id ? 'outline outline-2 outline-accent/70 bg-accent/5' : 'outline-dashed outline-1 outline-accent/35'}`}
                      style={{ touchAction: 'none' }}
                      onPointerDown={(e) => onTilePointerDown(t, e)}
                      onPointerMove={onTilePointerMove}
                      onPointerUp={onTilePointerUp}
                      onPointerCancel={onTilePointerUp}
                    />
                    {/* 左上角：删除格子（随时能从「添加App框」加回来） */}
                    <button
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => removeTile(t.id)}
                      className="glass-v4 rounded-full absolute -top-2 -left-1 z-[6] w-6 h-6 flex items-center justify-center"
                      title="删除这个格子"
                    >
                      <X size={10} className="text-rose-warm/90" />
                    </button>
                    {/* 右上角：传底图 /（有图时）删底图 */}
                    <div className="absolute -top-2 -right-1 z-[6] flex gap-1">
                      <button
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => { editUploadKey.current = tileBgKey(t.kind); editFileRef.current?.click(); }}
                        className="glass-v4 rounded-full w-6 h-6 flex items-center justify-center"
                        title="上传底图"
                      >
                        <ImagePlus size={10} className="v4-ink" />
                      </button>
                      {cardBackgrounds[tileBgKey(t.kind)] && (
                        <button
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => clearCardBackground(tileBgKey(t.kind))}
                          className="glass-v4 rounded-full w-6 h-6 flex items-center justify-center"
                          title="删除底图"
                        >
                          <X size={10} className="v4-ink" />
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/* 编辑桌面入口（右下角，淡）：拖格子/无级缩放/添加App框/删格子/传底图/摆贴纸 */}
        <div className="relative flex justify-end gap-2 px-1">
          {editMode ? (
            <>
              {/* 左下角「一键对齐」：把所有格子吸附对齐到网格（上下左右对齐、间距归一）；不点保持自由摆放 */}
              <button
                onClick={alignTiles}
                className="glass-v4 rounded-full flex items-center gap-1 text-[9px] text-accent/80 hover:text-accent px-2.5 py-1 transition-colors tracking-wider mr-auto"
                title="把所有格子自动吸附对齐到网格"
              >
                <LayoutGrid size={10} /> 一键对齐
              </button>
              <button
                onClick={() => setShowTemplateConfirm(true)}
                className="glass-v4 rounded-full flex items-center gap-1 text-[9px] text-accent/80 hover:text-accent px-2.5 py-1 transition-colors tracking-wider"
                title="按分组样板重排整个桌面（带组标题和分隔线）"
              >
                <Wand2 size={10} /> 样板排版
              </button>
              <button
                onClick={() => setShowAddModal(true)}
                className="glass-v4 rounded-full flex items-center gap-1 text-[9px] text-accent/80 hover:text-accent px-2.5 py-1 transition-colors tracking-wider"
              >
                <Plus size={10} /> 添加App框
              </button>
              <button
                onClick={() => setShowStickerMenu(!showStickerMenu)}
                className="glass-v4 rounded-full flex items-center gap-1 text-[9px] text-accent/80 hover:text-accent px-2.5 py-1 transition-colors tracking-wider"
              >
                <Plus size={10} /> 贴纸
              </button>
              {/* 调色收进编辑模式（2026-07-10 用户点名）：平时只有一个"编辑"入口 */}
              <ColorEditPill page="space" className="glass-v4 rounded-full flex items-center gap-1 text-[9px] text-accent/80 hover:text-accent px-2.5 py-1 transition-colors tracking-wider" />
              <button
                onClick={() => { setEditMode(false); setSelTile(null); spaceDecos.setEditing(false); setShowStickerMenu(false); spaceDecos.persist(); }}
                className="glass-v4 rounded-full flex items-center gap-1 text-[9px] text-sage hover:text-sage px-2.5 py-1 transition-colors tracking-wider"
              >
                完成
              </button>
            </>
          ) : (
            <button
              onClick={() => { setEditMode(true); spaceDecos.setEditing(true); }}
              className="flex items-center gap-1 text-[9px] text-brown-light/25 dark:text-[#f2ead9]/25 hover:text-accent px-2.5 py-1 transition-colors tracking-wider"
            >
              <Move size={9} /> 编辑
            </button>
          )}
          {showStickerMenu && (
            <div className="absolute right-0 bottom-full mb-1 bg-white/95 dark:bg-[#2a2825]/95 backdrop-blur-sm rounded-xl shadow-lg border border-cream-dark/15 dark:border-accent/10 p-2 z-40 grid grid-cols-4 gap-1 w-52">
              {(Object.keys(DECO_TYPE_LABELS) as DecoType[]).map((t) => (
                <button key={t} onClick={() => { spaceDecos.add(t); setShowStickerMenu(false); }} className="text-[9px] text-brown-light/60 hover:text-accent hover:bg-accent/5 px-1.5 py-1.5 rounded-lg transition-colors text-center">
                  {DECO_TYPE_LABELS[t]}
                </button>
              ))}
            </div>
          )}
        </div>
        <input ref={editFileRef} type="file" accept="image/*" className="hidden" onChange={handleEditFile} />
        {/* 页面级共享上传 input：所有格子长按菜单「上传图片」统一走它（不在任何长按容器内） */}
        {spaceUploader.input}

        {/* Footer */}
        <div className="flex items-center justify-center gap-3 pt-0 pb-1">
          <svg width="10" height="10" viewBox="0 0 24 24" className="text-accent/12">
            <path d="M12 2 C12.3 9 9 12.3 2 12 C9 12.3 12.3 15 12 22 C12 15 15 12.3 22 12 C15 12 12 9 12 2Z" fill="currentColor"/>
          </svg>
          <span className="text-[10px] text-brown-light/15 font-serif tracking-wider">traces of us</span>
          <svg width="10" height="10" viewBox="0 0 24 24" className="text-accent/12">
            <path d="M12 2 C12.3 9 9 12.3 2 12 C9 12.3 12.3 15 12 22 C12 15 15 12.3 22 12 C15 12 12 9 12 2Z" fill="currentColor"/>
          </svg>
        </div>
      </div>

      {/* ── 编辑模式 · 选中格子的无级缩放滑杆（0.6~1.8 连续调，细线边框半透明模糊卡） ── */}
      {selTileObj && createPortal(
        <div
          className="fixed left-5 right-5 bottom-24 z-[95]"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="modal-sheet backdrop-blur-xl rounded-2xl shadow-2xl border modal-line px-4 py-3 space-y-2.5">
            {/* 尺寸档位（恢复保留）：定格子形状——正方形/横长条/大正方形；与下面的无级缩放并存 */}
            <div className="flex items-center gap-2">
              <span className="text-[9px] text-brown-light/45 dark:text-[#f2ead9]/45 tracking-[0.3em] pl-[0.3em] uppercase font-display shrink-0">shape</span>
              <div className="flex gap-1 flex-1">
                {SIZE_CYCLE.map((sz) => {
                  const span = TILE_SPAN[sz];
                  const active = selTileObj.c === span.c && selTileObj.r === span.r;
                  return (
                    <button
                      key={sz}
                      onClick={() => setTileSpan(selTileObj.id, sz)}
                      className={`flex-1 py-1 rounded-lg text-[10px] font-medium transition-colors ${active ? 'bg-accent text-white shadow-sm' : 'bg-white/50 dark:bg-white/10 text-brown-light/60 dark:text-[#f2ead9]/55'}`}
                    >
                      {sz.replace('x', '×')}
                    </button>
                  );
                })}
              </div>
              <button onClick={() => setSelTile(null)} className="text-brown-light/40 hover:text-brown dark:text-[#f2ead9]/40 p-1 shrink-0" title="收起"><X size={13} /></button>
            </div>
            {/* 无级缩放：在档位形状基础上微调大小 */}
            <div className="flex items-center gap-3">
              <span className="text-[9px] text-brown-light/45 dark:text-[#f2ead9]/45 tracking-[0.3em] pl-[0.3em] uppercase font-display shrink-0">size</span>
              <input
                type="range"
                min={0.6}
                max={1.8}
                step={0.01}
                value={selTileObj.scale}
                onChange={(e) => setTileScale(selTileObj.id, parseFloat(e.target.value))}
                className="flex-1 h-1"
                style={{ accentColor: 'var(--color-accent, #c8a470)' }}
              />
              <span className="text-[10px] v4-ink w-10 text-right font-display">{Math.round(selTileObj.scale * 100)}%</span>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* App 文件夹弹窗（内容可编辑：右上「编辑」多选 21 个功能，存 space-folders） */}
      {openFolder && (
        <SpaceFolderModal
          folder={openFolder}
          items={spaceFolders[openFolder.key] || []}
          counts={folderCounts}
          onToggle={(id) => toggleFolderItem(openFolder.key, id)}
          onGo={(id) => { setOpenFolder(null); setPage(id); }}
          onClose={() => setOpenFolder(null)}
        />
      )}

      {/* 添加App框弹窗 */}
      {showAddModal && <AddTileModal onAdd={addTile} onClose={() => setShowAddModal(false)} />}

      {/* 样板排版确认（会整个重排桌面，先问一声；统一边框卡片不用原生confirm） */}
      {showTemplateConfirm && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center pgy-overlay">
          <div className="absolute inset-0 space-veil-in pgy-overlay" onClick={() => setShowTemplateConfirm(false)} />
          <div className="relative w-full max-w-xs m-6 modal-sheet backdrop-blur-xl rounded-2xl shadow-2xl p-4 border modal-line space-y-3 space-sheet-pop">
            <span className="text-[9px] text-brown-light/45 tracking-[0.4em] pl-[0.4em] uppercase font-display">Template Layout</span>
            <p className="text-[12.5px] text-brown dark:text-[#f2ead9] leading-relaxed">把全部 {ALL_FEATURES.length} 个功能，按五组排好。</p>
            <div className="max-h-44 overflow-y-auto space-y-2 rounded-xl border border-accent/10 bg-accent/[0.035] p-3" aria-label="本次排版包含的全部功能">
              {SPACE_FEATURE_GROUPS.map((group) => <div key={group}>
                <div className="mb-1 text-[10px] font-medium text-accent">{TEMPLATE_LABEL_BY_GROUP[group]}</div>
                <div className="flex flex-wrap gap-x-2 gap-y-1 text-[10px] leading-relaxed text-brown-light/80">
                  {ALL_FEATURES.filter((feature) => feature.group === group).map((feature) => <span key={feature.id} data-space-template-feature={feature.id}>{feature.label}</span>)}
                </div>
              </div>)}
            </div>
            <Expl label="查看重排内容与不受影响的项目" text="按「记忆 / 日常 / 共同 / 玩耍 / 工具」五组重排，智能家居和手腕互动都会放进「一起的日常」。这份样板就是全新设备使用的默认排版。每组带组标题和风格分隔线。现在的格子摆放会被替换；底图、贴纸、文件夹里的内容都不受影响，排完还能继续自由拖动微调。" />
            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => setShowTemplateConfirm(false)} className="text-[11px] px-3 py-1.5 rounded-full text-brown-light/50 hover:text-brown">取消</button>
              <button onClick={applyTemplateLayout} className="text-[11px] px-3.5 py-1.5 rounded-full bg-accent/15 text-accent border border-accent/30">排！</button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* 重命名弹窗（长按菜单 →「重命名」；留空=恢复默认名） */}
      {renaming && (
        <RenameModal
          initial={tileNames[renaming.id] || ''}
          placeholder={defaultTileName(renaming.kind)}
          onSave={(v) => renameTile(renaming.id, v)}
          onClose={() => setRenaming(null)}
        />
      )}

      <SummaryGenerateModal
        open={showSummaryModal}
        onClose={() => setShowSummaryModal(false)}
        defaultRoleIds={aiFilter ? [aiFilter] : undefined}
        allowContentMode
        onGenerate={handleGenerateSummaries}
      />
    </div>
    </div>
    </SpaceUploadCtx.Provider>
  );
}
