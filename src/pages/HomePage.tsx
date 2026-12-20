import { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  RefreshCw, Plus, X, ImagePlus, Move, Bell, RotateCcw,
  Brain, Music, Check, Pencil, Search, MessageCircleQuestion, Eye, EyeOff,
} from 'lucide-react';
import { supabase } from '../utils/supabase';
import { bjHour, bjDayCountFrom } from '../utils/bjTime.ts';
import { SPACE_FEATURES, featureIcon } from '../utils/spaceFeatureRegistry';
import { planFolderPreview } from '../utils/folderPreviewPlan';
import { getCache, setCache } from '../utils/dataCache';
import { notifUnreadCount } from '../utils/notif';
import { readImageScaled } from '../utils/image';
import { useAppStore, usePageBg, useImageBlur, effSlotImg } from '../stores/appStore';
import { TileMenu, usePageUploader } from '../components/TileMenu';
import { DECO_TYPE_LABELS, DecoLayer, useDecoLayer, type DecoType, type WidgetDeco } from '../components/WidgetDecos';
import { AnniversaryPetals } from '../components/AnniversaryPetals';
import { ColorEditPill } from '../components/PageColorEditor';
import { CurrentProviderQuotaCard } from '../components/CurrentProviderQuotaCard';
import { memoryCountText, type MemoryCountBasis } from '../utils/memoryCountDisplay';

interface HomeStats { memories: number | null; memoryCountBasis?: MemoryCountBasis; songs: number; qa: number; books: number }
interface HomeCache { stats: HomeStats; online: boolean; lastNote: string }

const EMPTY_HOME_STATS: HomeStats = { memories: null, songs: 0, qa: 0, books: 0 };

// 存量首页缓存没有 memoryCountBasis 时，不能把旧版曾写入的 0 当成当前真实值。
// 其它小卡仍可继续复用；记忆数交给本次 V2/legacy 只读核对。
function normalizeHomeStats(raw?: Partial<HomeStats> | null): HomeStats {
  const trustedMemory = raw?.memoryCountBasis === 'v2-active' || raw?.memoryCountBasis === 'legacy-active';
  return {
    memories: trustedMemory && typeof raw?.memories === 'number' && Number.isFinite(raw.memories) ? raw.memories : null,
    memoryCountBasis: trustedMemory ? raw?.memoryCountBasis : undefined,
    songs: typeof raw?.songs === 'number' && Number.isFinite(raw.songs) ? raw.songs : 0,
    qa: typeof raw?.qa === 'number' && Number.isFinite(raw.qa) ? raw.qa : 0,
    books: typeof raw?.books === 'number' && Number.isFinite(raw.books) ? raw.books : 0,
  };
}

// 贴纸系统本体在 components/WidgetDecos.tsx（22 种造型，空间页共用）；首页存储键不变。
// 一一〇六批（用户 09:34"编辑的两个自定义小装饰我没设置，不要自动出现在主页"）：
// 曾经默认种的 polaroid/filmstrip 两张贴纸清零——贴纸只由用户在右下角编辑里自己加。
const DECO_STORAGE_KEY = 'companion-home-widgets';
const DEFAULT_HOME_DECOS: WidgetDeco[] = [];
// 一次性迁移：老存档里若躺着原封未动的种子贴纸（id/造型/坐标/角度/比例与出厂值逐项相同＝
// 用户从没碰过它们），视为"非用户设置"就地清除；被移动或缩放过的视为用户自己的，保留。
try {
  const raw = localStorage.getItem(DECO_STORAGE_KEY);
  if (raw) {
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) {
      const isUntouchedSeed = (d: any) =>
        (d?.id === '1' && d?.type === 'polaroid' && d?.rotation === 6 && d?.x === 88 && d?.y === 2 && d?.scale === 1.3)
        || (d?.id === '2' && d?.type === 'filmstrip' && d?.rotation === -2 && d?.x === 85 && d?.y === 42 && d?.scale === 1);
      const next = arr.filter((d) => !isUntouchedSeed(d));
      if (next.length !== arr.length) localStorage.setItem(DECO_STORAGE_KEY, JSON.stringify(next));
    }
  }
} catch { /* 存档解析不动就交给 useDecoLayer 原有的容错路径 */ }

function getDayCount(): number {
  // 二九三〇批：北京台历数天（起始日=北京2026-01-01零点=第1天），与顶栏/开屏同源同式
  return bjDayCountFrom(2026, 0, 1);
}

function FourStarRating({ count, max = 5 }: { count: number; max?: number }) {
  return (
    <span className="inline-flex gap-[2px]">
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={`star-4 ${i < count ? 'lit' : 'dim'}`} />
      ))}
    </span>
  );
}

export { FourStarRating };

// ══ v4.1 长按工具：pointerdown + ~450ms 定时器，移动>10px 取消；长按后吞掉随后的 click。
//    iOS 系统长按菜单靠 .v4-lp（touch-callout/user-select:none）+ onContextMenu preventDefault 双保险。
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

// ══ v4.1 文件夹可收纳的功能清单（id 对应 useAppStore.setPage）。
//    一三〇〇批（用户真机反馈"后来新加进去的功能从外面完全看不出来"）：不再手抄快照——
//    直接从空间功能注册表派生（SpacePage/收纳球同一份真相源）。今后注册表每登记一个
//    新板块，主页文件夹的编辑清单与格面预览自动跟上，不用再来这里补名单。
const FEATURES: Array<{ id: string; label: string; icon: any }> = SPACE_FEATURES.map((f) => ({ id: f.id, label: f.label, icon: f.icon }));
const FEATURE_MAP: Record<string, (typeof FEATURES)[number]> = Object.fromEntries(FEATURES.map((f) => [f.id, f]));

type FolderKey = 'w1' | 'w2' | 'w3' | 'w4';
const FOLDERS_STORAGE_KEY = 'home-folders';
const FOLDER_LABELS: Record<FolderKey, string> = { w1: 'memory', w2: 'daily', w3: 'together', w4: 'tools' };
const DEFAULT_FOLDERS: Record<FolderKey, string[]> = {
  w1: ['memory', 'collections', 'timeline'],
  w2: ['diary', 'mood', 'mumble'],
  w3: ['music', 'read', 'countdown'],
  w4: ['games', 'todo', 'ledger', 'money'],
};

function loadFolders(): Record<FolderKey, string[]> {
  try {
    const saved = localStorage.getItem(FOLDERS_STORAGE_KEY);
    if (saved) return { ...DEFAULT_FOLDERS, ...JSON.parse(saved) };
  } catch {}
  return DEFAULT_FOLDERS;
}

// ══ v4.1 文件夹弹窗：项目规矩的「细线边框 + 半透明模糊」卡片（同 RolePickerModal 配方），禁原生 confirm。
//    普通态=收纳的功能图标网格（点了跳转）；编辑态=全清单多选勾选。
function FolderModal({ label, selected, onToggle, onGo, onClose }: {
  label: string;
  selected: string[];
  onToggle: (id: string) => void;
  onGo: (id: string) => void;
  onClose: () => void;
}) {
  const [editMode, setEditMode] = useState(false);
  // 二九六〇批：极地皮肤下功能图标换考察装备系（featureIcon 皮肤感知，非极地原样）
  const polarSkin = useAppStore((s) => s.themeSkin === 'polar');
  // 五〇三〇批：像素农场第三席——农场说法系图标同走 featureIcon 三态
  const farmSkin = useAppStore((s) => s.themeSkin === 'farm');
  const celestialSkin = useAppStore((s) => s.themeSkin === 'celestial');
  const linenSkin = useAppStore((s) => s.themeSkin === 'linen');
  const iconSkin = linenSkin ? ('linen' as const) : celestialSkin ? ('celestial' as const) : farmSkin ? ('farm' as const) : polarSkin;
  const items = selected.map((id) => FEATURE_MAP[id]).filter(Boolean);
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center pgy-overlay">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative w-full max-w-sm m-5 modal-sheet backdrop-blur-xl rounded-2xl shadow-2xl p-4 max-h-[72vh] overflow-y-auto border modal-line">
        <div className="flex items-center justify-between pb-2.5">
          <span className="text-[9px] text-brown-light/45 tracking-[0.4em] pl-[0.4em] uppercase font-display">Folder · {label}</span>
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
          items.length > 0 ? (
            <div className="grid grid-cols-4 gap-x-2 gap-y-3.5 pt-1 pb-1">
              {items.map((f) => {
                const Icon = featureIcon(f.id, iconSkin);
                return (
                  <button key={f.id} onClick={() => onGo(f.id)} className="flex flex-col items-center gap-1.5 active:scale-95 transition-transform">
                    <span className="w-11 h-11 rounded-[14px] border border-accent/20 dark:border-accent/15 bg-white/60 dark:bg-white/10 flex items-center justify-center">
                      <Icon size={17} className="text-brown/70 dark:text-[#f2ead9]/85" strokeWidth={1.6} />
                    </span>
                    <span className="text-[10px] text-brown/75 dark:text-[#f2ead9]/75 leading-none">{f.label}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-[11px] text-brown-light/40 text-center py-6">这个文件夹还是空的，点右上「编辑」放几个功能进来</p>
          )
        ) : (
          <div className="grid grid-cols-4 gap-x-2 gap-y-3.5 pt-1 pb-1">
            {FEATURES.map((f) => {
              const on = selected.includes(f.id);
              const Icon = featureIcon(f.id, iconSkin);
              return (
                <button key={f.id} onClick={() => onToggle(f.id)} className="relative flex flex-col items-center gap-1.5 active:scale-95 transition-transform">
                  <span className={`w-11 h-11 rounded-[14px] border flex items-center justify-center transition-colors ${on ? 'border-accent/60 bg-accent/15' : 'border-cream-dark/30 dark:border-accent/10 bg-white/35 dark:bg-white/5 opacity-60'}`}>
                    <Icon size={17} className={on ? 'text-accent' : 'text-brown-light/50 dark:text-[#f2ead9]/50'} strokeWidth={1.6} />
                  </span>
                  {on && (
                    <span className="absolute -top-1 right-1 w-4 h-4 rounded-full bg-accent flex items-center justify-center">
                      <Check size={9} className="text-white" strokeWidth={3} />
                    </span>
                  )}
                  <span className={`text-[10px] leading-none ${on ? 'text-brown/80 dark:text-[#f2ead9]/85' : 'text-brown-light/45 dark:text-[#f2ead9]/45'}`}>{f.label}</span>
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

// ══ v4.2 首页标题自定义弹窗：细线边框 + 半透明模糊卡片（同 RolePickerModal 配方），禁原生 prompt。
//    存 localStorage 键 home-title，默认 "Lapis"。
const HOME_TITLE_KEY = 'home-title';
function TitleEditModal({ value, onSave, onClose }: { value: string; onSave: (t: string) => void; onClose: () => void }) {
  const [text, setText] = useState(value);
  const save = () => { onSave(text.trim() || 'Lapis'); onClose(); };
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center pgy-overlay">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative w-full max-w-xs m-6 modal-sheet backdrop-blur-xl rounded-2xl shadow-2xl p-4 border modal-line">
        <div className="flex items-center justify-between pb-2.5">
          <span className="text-[9px] text-brown-light/45 tracking-[0.4em] pl-[0.4em] uppercase font-display">Home Title</span>
          <button onClick={onClose} className="text-brown-light/40 hover:text-brown p-1" title="关闭"><X size={14} /></button>
        </div>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) save(); }}
          maxLength={24}
          placeholder="Lapis"
          className="w-full bg-white/55 dark:bg-white/10 border border-accent/25 dark:border-accent/20 rounded-xl px-3 py-2 text-[13px] text-brown dark:text-[#f2ead9] outline-none focus:border-accent/50 placeholder:text-brown-light/30"
        />
        <div className="flex justify-end gap-2 pt-3">
          <button onClick={onClose} className="text-[11px] px-3 py-1.5 rounded-full text-brown-light/50 hover:text-brown">取消</button>
          <button onClick={save} className="text-[11px] px-3.5 py-1.5 rounded-full bg-accent/15 text-accent border border-accent/30">保存</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ══ v4.3 左侧 2x2「手机桌面 App 文件夹」格：长按(450ms)=弹小菜单（上传图片/删除当前图片/取消），
//    点按=打开文件夹弹窗。
//    v7 修根因：隐藏 input 原来埋在这个带长按 handler 的容器里——长按后 firedRef=true，
//    菜单点「上传图片」时 input.click() 冒泡回容器 onClick 被 preventDefault，文件对话框被取消。
//    现在改用页面级常驻 input（usePageUploader），菜单按钮 onClick 同步 onRequestUpload() 再关菜单。
function FolderCell({ folderKey, editing, featureIds, onOpen, onRequestUpload, variant = 'sm' }: {
  folderKey: FolderKey;
  editing: boolean;
  featureIds: string[];
  onOpen: () => void;
  onRequestUpload: () => void;
  /** 一一〇二批便当盒：lg=2×2 大方格 / wide=2×1 横格 / sm=1×1 小方格 */
  variant?: 'lg' | 'wide' | 'sm';
}) {
  const bgKey = `home-${folderKey}`;
  const img = useAppStore((s) => s.cardBackgrounds[bgKey]);
  const clearCardBackground = useAppStore((s) => s.clearCardBackground);
  // App框下文字：颜色走主题定制「App框下文字」(日/夜各一套)，透明度走"其他"里的滑杆
  const labelColor = useAppStore((s) => (s.darkMode === 'dark' ? s.themeColorsNight?.['tile-label'] : s.themeColors['tile-label']));
  const labelOpacity = useAppStore((s) => s.tileLabelOpacity);
  const [menuOpen, setMenuOpen] = useState(false);
  const lp = useLongPress(() => setMenuOpen(true), onOpen);
  const polarSkin = useAppStore((s) => s.themeSkin === 'polar'); // 二九六〇批：迷你预览同步极地图标
  const farmSkin = useAppStore((s) => s.themeSkin === 'farm'); // 五〇三〇批：农场同步
  const celestialSkin = useAppStore((s) => s.themeSkin === 'celestial');
  const linenSkin = useAppStore((s) => s.themeSkin === 'linen');
  const iconSkin = linenSkin ? ('linen' as const) : celestialSkin ? ('celestial' as const) : farmSkin ? ('farm' as const) : polarSkin;

  // 一三〇〇批：预览废除 slice 截断——收纳了几个就画几个，数量越多小方块越小
  // （planFolderPreview 按格子变体保证全员装得下）；新加进文件夹的功能未点开也看得见。
  const preview = featureIds.map((id) => FEATURE_MAP[id]).filter(Boolean);
  const previewPlan = planFolderPreview(preview.length, variant);

  return (
    // 一一〇二批（用户 08:15"我说的是各个框的大小排版设计"）：v12 的"格外下方标签"收进格内底部，
    // 四等格改便当盒——lg 大方格占 2×2、wide 横格占 2×1、sm 小方格 1×1，尺寸由外层 grid 行高统一撑开；
    // 点按开弹窗/长按换封面/主题标签色与透明度等接线全保留。
    <div className={`home-folder-cell relative min-w-0 ${variant === 'lg' ? 'col-span-2 row-span-2' : variant === 'wide' ? 'col-span-2' : ''}`}>
    {/* 二〇〇一批：主页文件夹卡原是裸 div——读屏不知可点、键盘够不着；补 role/tabIndex/中文名（一七七三空间磁贴同族） */}
    <div className={`glass-v4 ${variant === 'lg' ? 'rounded-[1.7rem]' : 'rounded-[1.35rem]'} relative overflow-hidden w-full h-full v4-lp cursor-pointer`} {...lp} role="button" tabIndex={0} aria-label={`打开「${FOLDER_LABELS[folderKey]}」文件夹`} onKeyDown={(e) => { if (e.target === e.currentTarget && !e.repeat && !e.nativeEvent.isComposing && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen(); } }} title="点按打开文件夹 · 长按换封面">
      {img ? (
        <img decoding="async" src={img} className="absolute inset-0 w-full h-full object-cover pointer-events-none" alt="" />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center pb-3 pointer-events-none">
          {preview.length > 0 ? (
            <div
              className="home-folder-preview-grid grid"
              style={{ gridTemplateColumns: `repeat(${previewPlan.cols}, minmax(0, 1fr))`, gap: `${previewPlan.gap}px` }}
            >
              {preview.map((f) => {
                const Icon = featureIcon(f.id, iconSkin);
                return (
                  <span
                    key={f.id}
                    className="bg-white/60 dark:bg-white/10 border border-white/70 dark:border-white/20 flex items-center justify-center"
                    style={{ width: `${previewPlan.box}px`, height: `${previewPlan.box}px`, borderRadius: `${previewPlan.radius}px` }}
                  >
                    <Icon size={previewPlan.icon} className="v4-sub" strokeWidth={1.6} />
                  </span>
                );
              })}
            </div>
          ) : (
            <Plus size={14} className="v4-faint opacity-70" strokeWidth={1.5} />
          )}
        </div>
      )}
      {/* 格内底部标签：有封面图时先垫一层向上渐隐柔光 scrim，字不糊在图上 */}
      {img && <div aria-hidden className="absolute bottom-0 left-0 right-0 h-8 bg-gradient-to-t from-white/60 dark:from-black/45 to-transparent pointer-events-none z-[1]" />}
      <span
        className={`absolute z-[2] pointer-events-none v4-sub font-medium truncate ${variant === 'lg' ? 'bottom-2 left-3 right-3 text-left text-[10px] tracking-[0.06em]' : 'bottom-1.5 left-1.5 right-1.5 text-center text-[8.5px] tracking-[0.04em]'}`}
        style={{ ...(labelColor ? { color: labelColor } : {}), opacity: labelOpacity ?? 1 }}
      >{FOLDER_LABELS[folderKey]}</span>
      {img && editing && (
        <div className="absolute top-1.5 right-1.5 flex gap-1 z-[3]">
          <button
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); onRequestUpload(); }}
            className="glass-v4 rounded-full w-6 h-6 flex items-center justify-center" title="更换"
          >
            <ImagePlus size={10} className="v4-ink" />
          </button>
          <button
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); clearCardBackground(bgKey); }}
            className="glass-v4 rounded-full w-6 h-6 flex items-center justify-center" title="清除"
          >
            <X size={10} className="v4-ink" />
          </button>
        </div>
      )}
      {menuOpen && (
        <TileMenu
          title={`Folder · ${FOLDER_LABELS[folderKey]}`}
          hasImage={!!img}
          onUpload={() => { onRequestUpload(); setMenuOpen(false); }}
          onClear={() => { clearCardBackground(bgKey); setMenuOpen(false); }}
          onClose={() => setMenuOpen(false)}
        />
      )}
    </div>
    </div>
  );
}

// ── v12.2 自由布局的"块"包装（原在 HomePage 函数体内的内联组件，提到模块级）：
//    内联组件每次重渲都是全新类型 → React 整棵子树卸载重挂（签名15秒轮换会加剧），
//    拖动贴纸/手柄中途 DOM 被换掉导致拖动断。提出来后类型稳定，只重渲不重挂。
//    所需状态/回调全部经 fb 这个 props 包传入，行为一字不变。
type HomeLayoutBit = { dx: number; dy: number; scale: number };

// 六〇四〇批：用户在 1206×2622（3× DPR）真机图上微调出的定稿基线。
// 两张同尺寸图逐块对齐后，其他主页块均为 0px；主句下移 7px、
// 尾注下移 3px。6050 用户先定稿水平基线为主句右 2px、尾注左 2px；
// 6060 复评各向外拉开至 4px；6070 再各向外拉开到 6px，
// 用户仍反馈视觉无变化，6080 改为明显档：主句右 12px、尾注左 12px。
// 把它们放在 FreeBit 默认值而非再改文档流：旧用户已存的
// home-layout-custom 仍是绝对值、视觉不变；「一键复原所有」清档后则正好回到这张定稿图。
const HOME_LAYOUT_ORIGIN: HomeLayoutBit = { dx: 0, dy: 0, scale: 1 };
const HOME_LAYOUT_DEFAULTS: Readonly<Record<string, HomeLayoutBit>> = {
  insQuote: { dx: 12, dy: 7, scale: 1 },
  insFoot: { dx: -12, dy: 3, scale: 1 },
};
const homeLayoutDefaultOf = (id: string): HomeLayoutBit => HOME_LAYOUT_DEFAULTS[id] || HOME_LAYOUT_ORIGIN;
const HOME_BIO_82_MIGRATION_KEY = 'home-bio-default-size-82-v1';

type FreeBitFb = {
  bitOf: (id: string) => HomeLayoutBit;
  editingDecos: boolean;
  selBit: string | null;
  startBitDrag: (id: string, e: React.PointerEvent) => void;
};
function FreeBit({ id, fb, children, className = '' }: { id: string; fb: FreeBitFb; children: React.ReactNode; className?: string }) {
  const { bitOf, editingDecos, selBit, startBitDrag } = fb;
  const b = bitOf(id);
  const has = b.dx !== 0 || b.dy !== 0 || b.scale !== 1;
  return (
    <div
      className={`relative ${editingDecos ? 'outline outline-1 outline-dashed outline-accent/30 rounded-lg' : ''} ${selBit === id && editingDecos ? 'outline-accent/80' : ''} ${className}`}
      style={has ? { transform: `translate(${b.dx}px, ${b.dy}px) scale(${b.scale})`, transformOrigin: 'center top' } : undefined}
    >
      {children}
      {editingDecos && (
        <span
          onPointerDown={(e) => startBitDrag(id, e)}
          className="absolute -top-2.5 -left-2.5 z-30 w-6 h-6 rounded-full bg-accent text-white flex items-center justify-center shadow-md cursor-move touch-none select-none"
          title="拖=移动位置 · 点=调大小"
        >
          <Move size={11} />
        </span>
      )}
    </div>
  );
}

export function HomePage() {
  const setPage = useAppStore((s) => s.setPage);
  const currentPage = useAppStore((s) => s.currentPage);
  const cardBgs = useAppStore((s) => s.cardBackgrounds);
  const setCardBackground = useAppStore((s) => s.setCardBackground);
  const clearCardBackground = useAppStore((s) => s.clearCardBackground);
  const homeBg = usePageBg('page-bg-home'); // 页面背景图日/夜各一套
  const currentAiId = useAppStore((s) => s.currentAiId);
  const cacheKey = `home-${currentAiId}`;
  const [stats, setStats] = useState<HomeStats>(() => normalizeHomeStats(getCache<HomeCache>(cacheKey)?.stats));
  const [lastNote, setLastNote] = useState(() => getCache<HomeCache>(cacheKey)?.lastNote ?? '');
  // 一九九批·状态一句话自动变化：签名不再钉死在一句——最近8句(本地小环,chatStore每轮结算喂)+库里那句
  // 组成池子，每15秒轮一句、淡入切换。只有一句时保持原observ观感不动。
  // 二〇四批·用户0717"签名老显示旧的"：原来 noteRing 只在 lastNote 变时才重读 localStorage，而 chatStore
  // 每轮都往小环写新句、lastNote(库)却是缓存优先很少变→首页一直拿旧快照、旧句子反复轮回。改成用一个 tick
  // 每次轮播都重新读一遍小环，新说的话立刻进池；且把小环(最新的)排在库那句前面，别让旧的库句子老占开头。
  const [ringTick, setRingTick] = useState(0);
  const ringRaw = useRef('');
  const noteRing = useMemo<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(`home-note-ring-${currentAiId}`) || '[]'); } catch { return []; }
  }, [currentAiId, lastNote, ringTick]);
  const notePool = useMemo(() => [...new Set([...noteRing, lastNote].filter(Boolean))], [lastNote, noteRing]);
  const notePoolLenRef = useRef(notePool.length);
  notePoolLenRef.current = notePool.length;
  const [noteIdx, setNoteIdx] = useState(0);
  useEffect(() => {
    setNoteIdx(0);
    ringRaw.current = localStorage.getItem(`home-note-ring-${currentAiId}`) || '';
    // 一八五〇批：keep-alive 藏页时轮播冻结（纯本地但每15秒白 setState 重渲藏页）；
    // 切回主页 effect 重跑=从头轮起并重读小环。
    if (currentPage !== 'home') return;
    const t = setInterval(() => {
      // 每15秒：先看小环有没有真变（chatStore喂了新句）——变了才 setState 重读，避免无谓整页重渲；
      // 池里≥2句时才推进轮播下标（只有一句没得轮，不动）。
      const raw = localStorage.getItem(`home-note-ring-${currentAiId}`) || '';
      if (raw !== ringRaw.current) { ringRaw.current = raw; setRingTick((n) => n + 1); }
      setNoteIdx((i) => (notePoolLenRef.current >= 2 ? i + 1 : i));
    }, 15000);
    return () => clearInterval(t);
  }, [currentAiId, currentPage]);
  const shownNote = notePool.length ? notePool[noteIdx % notePool.length] : '';
  // v4.2 头像下那行字＝自定义文字（与角色彻底脱钩），长按弹输入弹窗，存 home-title
  const [homeTitle, setHomeTitle] = useState(() => localStorage.getItem(HOME_TITLE_KEY) || 'Lapis');
  const [showTitleEdit, setShowTitleEdit] = useState(false);
  // v12.1 中段排版文字可编辑（编辑模式点文字=改内容+改字号）：存 home-text-custom {id:{text,size}}
  const [textCustom, setTextCustom] = useState<Record<string, { text?: string; size?: number }>>(() => {
    try { return JSON.parse(localStorage.getItem('home-text-custom') || '{}'); } catch { return {}; }
  });
  const [textEdit, setTextEdit] = useState<{ id: string; def: string; defSize: number } | null>(null);
  const saveTextCustom = (id: string, patch: { text?: string; size?: number }) => {
    setTextCustom((prev) => {
      const next = { ...prev, [id]: { ...prev[id], ...patch } };
      try { localStorage.setItem('home-text-custom', JSON.stringify(next)); } catch { /* 存不下算了 */ }
      return next;
    });
  };
  const clearTextCustom = (id: string) => {
    setTextCustom((prev) => {
      const { [id]: _, ...rest } = prev;
      try { localStorage.setItem('home-text-custom', JSON.stringify(rest)); } catch { /* 忽略 */ }
      return rest;
    });
  };
  const tc = (id: string, def: string) => textCustom[id]?.text ?? def;   // 自定义内容(空串=隐藏该行)
  const tsz = (id: string, def: number) => textCustom[id]?.size ?? def;  // 自定义字号(px)
  // 编辑模式下给可编辑文字加虚线框提示 + 点按进编辑
  const editableProps = (id: string, def: string, defSize: number) =>
    editingDecos ? {
      onClick: (e: React.MouseEvent) => { e.stopPropagation(); setTextEdit({ id, def, defSize }); },
      className: 'outline outline-1 outline-dashed outline-accent/40 rounded-sm cursor-pointer',
    } : { className: '' };

  // ── v12.2 中段自由布局：每块(名字/@行/签名/状态行/胶囊/节题/文件夹块/统计卡/搜索)在编辑模式下
  //    左上角出一颗拖动手柄——拖=移位置(translate)，点=弹缩放滑杆。存 home-layout-custom {id:{dx,dy,scale}}。
  //    用"手柄"而不是整块盖罩，块里原有交互(点文字改字/文件夹传图/眼睛开关)全部不受影响。 ──
  const [layoutCustom, setLayoutCustom] = useState<Record<string, HomeLayoutBit>>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('home-layout-custom') || '{}') as Record<string, HomeLayoutBit>;
      // 六〇五〇批：用户先在编辑器把 Lapis 下方签名调到 82%，
      // 再要求把这个视觉大小收编为新的 100%。基础字号乘 0.82 后，
      // 只在升级首次把已存的 bio=82% 对译成 100%，dx/dy 一字不动；
      // 版本标记防止用户日后主动再选 82% 时被误迁移。
      if (localStorage.getItem(HOME_BIO_82_MIGRATION_KEY) !== '1') {
        const bio = stored.bio;
        if (bio && Number.isFinite(bio.scale) && Math.abs(bio.scale - 0.82) < 0.011) {
          stored.bio = { ...bio, scale: 1 };
          try { localStorage.setItem('home-layout-custom', JSON.stringify(stored)); } catch { /* 不阻断启动 */ }
        }
        try { localStorage.setItem(HOME_BIO_82_MIGRATION_KEY, '1'); } catch { /* 不阻断启动 */ }
      }
      return stored;
    } catch { return {}; }
  });
  const [selBit, setSelBit] = useState<string | null>(null);
  const layoutRef = useRef(layoutCustom); layoutRef.current = layoutCustom;
  const persistLayout = (next: Record<string, HomeLayoutBit>) => {
    try { localStorage.setItem('home-layout-custom', JSON.stringify(next)); } catch { /* 忽略 */ }
  };
  const bitOf = (id: string) => layoutCustom[id] || homeLayoutDefaultOf(id);
  const setBit = (id: string, patch: Partial<HomeLayoutBit>, persist = true) => {
    setLayoutCustom((prev) => {
      const cur = prev[id] || homeLayoutDefaultOf(id);
      const next = { ...prev, [id]: { ...cur, ...patch } };
      if (persist) persistLayout(next);
      return next;
    });
  };
  const clearBit = (id: string) => {
    setLayoutCustom((prev) => { const { [id]: _, ...rest } = prev; persistLayout(rest); return rest; });
  };
  const startBitDrag = (id: string, e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture?.(e.pointerId);
    const sx = e.clientX, sy = e.clientY;
    const start = layoutRef.current[id] || homeLayoutDefaultOf(id);
    let moved = false;
    const onMove = (ev: PointerEvent) => {
      const ddx = ev.clientX - sx, ddy = ev.clientY - sy;
      if (Math.abs(ddx) > 6 || Math.abs(ddy) > 6) moved = true;
      if (moved) setBit(id, { dx: start.dx + ddx, dy: start.dy + ddy }, false);
    };
    const onUp = (ev: PointerEvent) => {
      el.removeEventListener('pointermove', onMove as any);
      el.removeEventListener('pointerup', onUp as any);
      el.removeEventListener('pointercancel', onUp as any);
      if (moved) {
        const ddx = ev.clientX - sx, ddy = ev.clientY - sy;
        setLayoutCustom((prev) => {
          const cur = prev[id] || { dx: 0, dy: 0, scale: 1 };
          const next = { ...prev, [id]: { ...cur, dx: start.dx + ddx, dy: start.dy + ddy } };
          persistLayout(next); return next;
        });
      } else setSelBit((s) => (s === id ? null : id)); // 没拖=点选，弹缩放滑杆
    };
    el.addEventListener('pointermove', onMove as any);
    el.addEventListener('pointerup', onUp as any);
    el.addEventListener('pointercancel', onUp as any);
  };
  const [refreshing, setRefreshing] = useState(false);
  const fetchSeqRef = useRef(0);
  // v5.2 贴纸系统抽到 components/WidgetDecos 与空间页共用（首页存储键不变：companion-home-widgets）
  const decoLayer = useDecoLayer(DECO_STORAGE_KEY, DEFAULT_HOME_DECOS);
  const { editing: editingDecos, setEditing: setEditingDecos, containerRef } = decoLayer;
  // 包一层：编辑模式=虚线框+左上角拖动手柄；transform 常驻(有自定义才有值)
  // FreeBit 本体已提到模块级（见文件上方），这里只打包它需要的状态/回调（必须在 editingDecos 解构之后）
  const fb: FreeBitFb = { bitOf, editingDecos, selBit, startBitDrag };
  // 六〇三〇批：6020 刚上线时标题图腾作为一整块可拖。现在图标与标题拆成两枚独立
  // FreeBit；若用户已经移动过旧的 titleLockup，先把那层变换作为无把手兼容层保留，
  // 不让升级本身把既有位置弹回去。「一键复原所有」会连这枚旧键一起清掉。
  const legacyTitleLockupBit = bitOf('titleLockup');
  const legacyTitleLockupHas = legacyTitleLockupBit.dx !== 0 || legacyTitleLockupBit.dy !== 0 || legacyTitleLockupBit.scale !== 1;
  const legacyTitleLockupStyle = legacyTitleLockupHas ? {
    transform: `translate(${legacyTitleLockupBit.dx}px, ${legacyTitleLockupBit.dy}px) scale(${legacyTitleLockupBit.scale})`,
    transformOrigin: 'center top',
  } : undefined;
  // 首页右下统计卡：哪几项显示（记忆/歌曲/问答）；编辑装饰模式下用眼睛图标逐项开关
  const homeStatsShow = useAppStore((s) => s.homeStatsShow);
  const setHomeStat = useAppStore((s) => s.setHomeStat);
  const bannerInputRef = useRef<HTMLInputElement>(null);

  // 首页被主 tab keep-alive 后不会卸载；只在它真正可见时锁住文档根滚动。
  // 这样长背景图、模糊 bleed 或 Safari 的安全区取整都不能再把 body 撑出一条纵向滚动缝，
  // 切到其它需要内部滚动的页面时会立即解除，不影响既有页面容器。
  useEffect(() => {
    if (currentPage !== 'home') return;
    const targets = [document.documentElement, document.body, document.getElementById('root')].filter(Boolean) as HTMLElement[];
    targets.forEach((target) => target.classList.add('home-document-scroll-lock'));
    return () => targets.forEach((target) => target.classList.remove('home-document-scroll-lock'));
  }, [currentPage]);
  // v4.1 手机桌面式文件夹：每格收纳哪些功能，存 localStorage 键 home-folders
  const [folders, setFolders] = useState<Record<FolderKey, string[]>>(loadFolders);
  const [openFolder, setOpenFolder] = useState<FolderKey | null>(null);
  // v7 页面级共享上传器：格子长按菜单里的「上传图片」统一走它（input 常驻页面根部、不在长按容器内）
  const uploader = usePageUploader((key, url) => setCardBackground(key, url));
  // 通知未读数（读本地缓存，零请求）——进首页时算一次给铃铛角标用
  const notifUnread = notifUnreadCount();
  // v9：右侧统计卡也保留「长按上传背景图」——键仍 home-wbig（与旧大格同键，老图不丢）；图垫在药丸底下。
  const [wbigMenu, setWbigMenu] = useState(false);
  const wbigLp = useLongPress(() => setWbigMenu(true), () => { if (!cardBgs['home-wbig']) uploader.request('home-wbig'); });

  const toggleFolderFeature = (k: FolderKey, id: string) => {
    setFolders((prev) => {
      const cur = prev[k] || [];
      const next = { ...prev, [k]: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] };
      localStorage.setItem(FOLDERS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  };

  const fetchData = async () => {
    const targetAiId = currentAiId;
    const targetCacheKey = `home-${targetAiId}`;
    const requestSeq = ++fetchSeqRef.current;
    const cachedForTarget = getCache<HomeCache>(targetCacheKey);
    const previousTargetStats = normalizeHomeStats(cachedForTarget?.stats);
    const isCurrentRequest = () => requestSeq === fetchSeqRef.current && useAppStore.getState().currentAiId === targetAiId;
    // 首页、空间页和记忆中心统一读 V2 当前在用口径；RPC 不可用时才退旧表，
    // 双失败保留上次真实值，不把网络异常冒充成 0。这样角色有 5000+ 条时，
    // 各入口不会因为 legacy/V2 口径不同显示互相矛盾的数字。
    const fetchMemoryCount = async (): Promise<{ count: number | null; basis?: MemoryCountBasis }> => {
      try {
        const capacity = await supabase.rpc('memory_capacity_stats', { p_ai_id: targetAiId });
        const raw = (capacity.data as any)?.totals?.active;
        const count = Number(raw);
        if (!capacity.error && raw != null && Number.isFinite(count)) return { count: Math.max(0, Math.floor(count)), basis: 'v2-active' };
      } catch { /* 网络异常：走旧表只读退路 */ }
      try {
        const { count, error } = await supabase.from('companion_memory').select('id', { count: 'exact', head: true })
          .eq('ai_id', targetAiId).eq('archived', false);
        if (!error && typeof count === 'number') return { count: Math.max(0, Math.floor(count)), basis: 'legacy-active' };
      } catch { /* 双失败时保持已有显示 */ }
      return { count: null };
    };
    let result: Awaited<ReturnType<typeof fetchMemoryCount>> | null = null;
    let songs: any, qa: any, _books: any, state: any;
    try {
      [result, songs, qa, _books, state] = await Promise.all([
        fetchMemoryCount(),
        supabase.from('song_requests').select('id', { count: 'exact', head: true }).eq('ai_id', targetAiId),
        supabase.from('daily_qa').select('id', { count: 'exact', head: true }).eq('ai_id', targetAiId),
        supabase.from('shared_reading').select('id', { count: 'exact', head: true }).eq('ai_id', targetAiId),
        supabase.from('companion_state').select('*').eq('ai_id', targetAiId).maybeSingle(),
      ]);
    } catch {
      // 网络层失败不覆盖当前角色的缓存或显示；手动刷新会在 finally 收起转圈。
      return;
    }
    if (!isCurrentRequest() || !result) return;
    const memory = result;
    const newStats = {
      memories: memory.count,
      memoryCountBasis: memory.basis,
      songs: songs.count || 0,
      qa: qa.count || 0,
      books: _books.count || 0,
    };
    const online = state.data?.is_online ?? false;
    const note = state.data?.last_chat_note || '';
    // 统计读失败时保留上一笔真实数字；首次失败则显示“待核对”而不是假 0。
    const mergedStats: HomeStats = {
      ...newStats,
      memories: memory.count ?? previousTargetStats.memories,
      memoryCountBasis: memory.count == null ? previousTargetStats.memoryCountBasis : memory.basis,
    };
    if (!isCurrentRequest()) return;
    setStats(mergedStats);
    if (state.data) setLastNote(note);
    setCache<HomeCache>(targetCacheKey, { stats: mergedStats, online, lastNote: note });
  };

  // 缓存优先：有缓存就只显示、不自动拉；只有第一次完全没缓存才拉一次。想更新点右上角刷新键。
  // 缓存按角色分键（home-<ai_id>），切角色不会串台显示上一个角色的数据。
  // 主tab keep-alive不卸载、useState惰性初始化只跑一次——切角色时有缓存必须回填state，
  // 否则仍显示上一个角色的记忆数/签名（照 RoamingPage 同款写法）。
  useEffect(() => {
    const cached = getCache<HomeCache>(cacheKey);
    if (cached) {
      const normalized = normalizeHomeStats(cached.stats);
      setStats(normalized);
      setLastNote(cached.lastNote ?? '');
      if (normalized.memories == null) fetchData();
    } else {
      setStats(EMPTY_HOME_STATS);
      setLastNote('');
      fetchData();
    }
  }, [cacheKey]);

  const [showTypeMenu, setShowTypeMenu] = useState(false);
  const resetAllHomeLayout = () => {
    setLayoutCustom({});
    persistLayout({});
    setSelBit(null);
    setShowTypeMenu(false);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try { await fetchData(); }
    finally { setTimeout(() => setRefreshing(false), 400); }
  };

  const memoryCountLabel = memoryCountText(stats.memories == null
    ? undefined
    : { count: stats.memories, countBasis: stats.memoryCountBasis });
  const memoryCountValue = stats.memories == null ? '—' : new Intl.NumberFormat('zh-CN').format(stats.memories);

  const dayCount = getDayCount();
  // 随时辰变化的问候——给首页一点"活着、有人在"的温度，而不是固定标题。（二九三〇批：北京钟）
  const hr = bjHour();
  const timeGreeting = hr < 5 ? '夜深了' : hr < 8 ? '清晨' : hr < 11 ? '早安' : hr < 14 ? '午安' : hr < 18 ? '午后' : hr < 22 ? '晚上好' : '夜里';

  // 首页头图（头像后面那张 banner）也分白天/夜晚两套（2026-07-11 用户点名）：
  // 夜晚版在 设置→主题定制→底图→切到"夜晚" 里传；这里长按上传的始终是白天版。
  const bannerNight = useAppStore((s) => s.imagesNight?.['home-banner']);
  const isDarkNow = useAppStore((s) => s.darkMode === 'dark');
  const bannerImg = effSlotImg(cardBgs['home-banner'] || '', bannerNight, isDarkNow);
  const bannerBlurPx = useImageBlur('home-banner');

  // v7：不再"超过5MB静默拒绝"，改自动缩图——手机原图很大也传得上
  // 2026-07-11 用户点名"一换图白天黑夜就统一了"：上传随当前模式走——夜间模式下长按传的图=夜晚专属版，
  // 白天传的=白天版（夜晚没设专属图时仍跟随白天，老行为不变）。清除按钮同理只清当前模式那套。
  const handleBannerFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const url = await readImageScaled(file, 1600);
    if (isDarkNow) useAppStore.getState().setImageNight('home-banner', url);
    else setCardBackground('home-banner', url);
  };

  // v4.1 长按=传图：banner 空白时点按也可传
  const bannerLp = useLongPress(
    () => bannerInputRef.current?.click(),
    () => { if (!bannerImg) bannerInputRef.current?.click(); },
  );
  // 标题长按=编辑
  const titleLp = useLongPress(() => setShowTitleEdit(true));

  return (
    <div className="home-page-screen h-full overflow-hidden v4-page-bg relative isolate" style={{ backgroundImage: homeBg ? 'none' : undefined }}>
      <div className="home-page-canvas absolute inset-0 overflow-hidden" ref={containerRef}>
      {/* Widget decorations — 贴纸系统整层保留（22种/拖拽/缩放/旋转/翻转/传图），本体已抽共用 */}
      <DecoLayer layer={decoLayer} />

      {/* 纪念日彩蛋：今天正好是某个纪念日/生日 → 低透明花瓣/星屑飘落 + 一行小字（可×收起，只当天） */}
      <AnniversaryPetals />

      {/* v4 只留极轻星点，页面底色干净灰白渐变（.v4-page-bg），底图/封面当主角 */}
      <div className="spark w-[3px] h-[3px]" style={{ left: '12%', top: '34%' }} />
      <div className="spark w-[2px] h-[2px]" style={{ right: '10%', top: '40%', animationDelay: '-2s' }} />
      <div className="spark w-[3px] h-[3px]" style={{ left: '68%', top: '58%', animationDelay: '-4s' }} />

      {/* 首页压进一屏：dock 仍悬浮，整体不再生成页面级纵向滚动条。
          五八六批：内容列改为弹性画布——真实内容块全部 shrink-0，四个 home-flex-space 空隙
          按比例吸收剩余高度，让主体（名字→额度→组件→搜索）在扣除底部悬浮导航后的可视区里
          稳定落在垂直中心；短屏时空隙先被压缩，720/620 两级媒体查询再收紧基准间距。 */}
      <div className="home-page-content px-4 pt-0.5 pb-16 relative z-[1] flex h-full flex-col">
        {/* ══ 第一眼：封面 banner（v4.5：彻底融进背景——去掉一切边框/圆角/玻璃底，只剩图片本体
               通铺到屏幕左右边缘(-mx-5 全出血)，底缘靠 mask 多级渐变从 35% 起渐隐到彻底消失，
               左右下都不会露出任何卡片边界线；占位态同样无边框。
               九一〇批（用户21:21④"图像位置太高/整体排版不好看"）：banner 从"顶端一条薄雾"
               升格为真正的主视觉——占位高 11vh→16vh、画面高 19vh→26vh，图像重心整体下移，
               页面有了一个「大」元素做锚点，其余信息才有层级可言（参考 Taste Skill 层级对比原则）。
               一三五一批（用户 15:40"主页排版都有点小巧了，最好再放大一些，特别是上半部分"）：
               占位 14vh→16vh、画面 23vh→26vh 整档放大回九一〇量级、px 夹层同步上调——
               一一〇四当年减档是为省高度给大块留白，一三〇〇把 d 配重收回大头后底部有余量，放大不再挤。
               二六〇〇批（用户 8-13 真机对照浏览器排版"我想要你的效果"）：刘海机独立模式顶部
               chrome 比浏览器多吃约 59px（安全区），四缝按比例吸收后全被压到保底、标题从设计的
               ≈23% 屏高沉到 ≈30%——整列"又低又挤"。补偿落在 banner 自己身上：占位高减
               0.75×安全区（96px 保底）、画面高减 0.35×安全区（画面比占位少减，保住封面主视觉
               分量，代价只是渐隐尾巴多垫进锁排底下一小段）。浏览器/无刘海机 env()=0，
               一三五一的 16vh/26vh 逐像素不变；720/620 矮屏档 !important 覆盖不受影响。
               长按=上传/更换，空白时点按也可传 ══ */}
        {/* 六〇二〇批：封面（连同通知/刷新）也纳入统一 FreeBit。此前编辑页能挪正文，
            但第一眼最大的封面仍被钉死，用户说的“主页所有东西都能调整”实际没有闭环。 */}
        <FreeBit fb={fb} id="banner">
        <div className="home-banner-frame relative -mx-4 shrink-0" style={{ height: 'clamp(96px, calc(16vh - 0.75 * env(safe-area-inset-top, 0px)), 164px)' }}>
          <button
            {...bannerLp}
            className="home-banner-art absolute top-0 left-0 right-0 w-full v4-fade-b text-left v4-lp"
            style={{ height: 'clamp(188px, calc(26vh - 0.35 * env(safe-area-inset-top, 0px)), 248px)' }}
            title={bannerImg ? '长按更换封面' : undefined}
            aria-label={bannerImg ? '封面图，长按更换' : '上传封面图'}
          >
            {bannerImg ? (
              <img
                decoding="async"
                src={bannerImg}
                className="w-full h-full object-cover"
                style={bannerBlurPx > 0 ? { filter: `blur(${bannerBlurPx}px)`, transform: `scale(${1 + Math.min(0.08, bannerBlurPx / 400)})` } : undefined}
                alt=""
              />
            ) : (
              /* 未上传头图：完全无暗示——不垫灰底、不放图标提示，页面背景直接透出来（点按仍可上传） */
              <div className="w-full h-full" />
            )}
          </button>
          {/* 右上角：通知铃铛(带未读红点) + 刷新小圆钮 */}
          <button
            onClick={(e) => { e.stopPropagation(); setPage('notif-center'); }}
            className="glass-v4 rounded-full absolute top-2 right-[3.25rem] z-[3] w-7 h-7 flex items-center justify-center v4-sub"
            title="通知"
          >
            <Bell size={13} />
            {notifUnread > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-warm text-white text-[8px] font-medium flex items-center justify-center leading-none">
                {notifUnread > 99 ? '99+' : notifUnread}
              </span>
            )}
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); handleRefresh(); window.dispatchEvent(new Event('viz-refresh')); }}
            className="glass-v4 rounded-full absolute top-2 right-4 z-[3] w-7 h-7 flex items-center justify-center v4-sub"
            title="刷新"
          >
            <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} />
          </button>
          {editingDecos && bannerImg && (
            <button
              onClick={() => { if (isDarkNow && bannerNight) useAppStore.getState().setImageNight('home-banner', ''); else clearCardBackground('home-banner'); }}
              className="glass-v4 rounded-full absolute top-2 left-4 z-[3] w-7 h-7 flex items-center justify-center v4-sub"
              title={isDarkNow && bannerNight ? '清除夜晚封面(回到跟随白天)' : '清除封面'}
            >
              <X size={12} />
            </button>
          )}
          <input ref={bannerInputRef} type="file" accept="image/*" className="hidden" onChange={handleBannerFile} />

          {/* 一一〇六批（用户 09:34 附参考图"排版不要和这张图片相似"）：参考图的招牌构图=
                圆头像骑在横幅下沿正中、名字在下的竖向图腾——头像从这里撤走，挪到下方与名字
                并排的"署名锁排"（见 home-title-lockup），横幅下缘从此干干净净。 */}
        </div>
        </FreeBit>

        {/* 五八六批弹性空隙①：头像与名字之间——高屏自动多留呼吸，短屏先行收缩 */}
        <div aria-hidden className="home-flex-space home-flex-space-a pointer-events-none" />

        {/* ══ v12「TA的个人主页」式中段：名字 → @手账小字 → 签名(最后留言) → 「TA此刻」状态呼吸行 →
               两颗玻璃小胶囊标签。长按改标题/上传等接线一根没动。
               一〇三〇批（用户 06:12："一会儿左居中一会儿右居中我要对称居中"）：一〇一〇的
               「左文右衬」双轨收回，全部信息回到同一条中轴上下对齐——对称居中由用户点名拍板；
               「不要上轻下重的三角形」由下方组件区收窄到与额度卡同宽解决（等宽中央柱，
               宽度不再逐层向下变宽）。
               一〇五〇批（用户 07:03"特别是头像和它下面的，不要紧凑要呼吸感"）：头像→标题
               呼吸距 3.25rem→4rem（垂出 44px 后留 20px 空气），中段各行间距同步放松。
               一三五三批（用户 20:22"上半部分还要再往上移动一下"）：pt-5→pt-2.5——
               一〇五〇"呼吸感"当年防的是头像垂出贴标题（垂出构图已在一一〇六拆除），
               现口径=英雄簇整体钉顶；省出的 10px 全数流向大分隔带。
               2860批（用户 03:57"上半部分还要再往上移动一点"）：pt-2.5→pt-1.5，
               与 a 缝再收（0.1/0.1rem）合计英雄簇再上约 9px；三档递减秩序重排
               0.375>0.3>0.25rem（index.css 同批）。 ══ */}
        <div className="home-profile relative z-[1] flex shrink-0 flex-col items-center text-center px-1 pt-1.5">
          {/* 九一〇批：标题升为页面第一字阶（19→24px），宽字距收窄——大字自带分量。
              一一〇六批：头像离开横幅下沿，缩成小圆与名字并排"署名锁排"。
              一三五一批：锁排整体升档——头像 40→48px、标题 24→28px。
              3960批（用户 08:17「帮我设置成一个图标，不要插入头像…插入之后重心是偏右的」）：
              照片头像退役——横排「圆图+名字」构图里图占位天然把居中文字往右挤约 29px，
              重心偏右是构造性的；上传/更换/清除接线一并撤编（键 home-avatar 冷藏，存量图不删）。
              换竖排图腾：一枚 20px Fall绒球线描图标（8 辐+梢点+芯点，纯径向对称）居中
              叠在标题正上——图标与文字同轴，偏右从构造上归零，对称中轴教义（一〇三〇）加固。
              矮屏预算：720 档图标 18px、620 极矮档隐藏（横幅同批让高，收支见 index.css）。 */}
          <div className="home-title-lockup flex flex-col items-center gap-1.5" style={legacyTitleLockupStyle}>
            {/* 五八八〇批：真机反馈 72 秒一圈过慢，提到 36 秒一圈；仍是安静的线性中慢速。
                绒球本体保持原来的 20px 与上浮位置，外加一枚不占版面的偏心星点。八辐本身
                近乎完全对称，只有偏心星点
                才能让人感到它确实在转；旋转轴钉在上浮后的视觉中心，不会绕圈晃标题。 */}
            <FreeBit fb={fb} id="titleMark" className="leading-none">
            <span className="home-title-mark-wrap" aria-hidden="true">
              <svg
                className="home-title-mark v4-sub opacity-80"
                viewBox="0 0 24 24"
                width={20}
                height={20}
                fill="none"
                stroke="currentColor"
                strokeWidth={1.2}
                strokeLinecap="round"
                aria-hidden="true"
              >
                <circle cx={12} cy={12} r={1.3} fill="currentColor" stroke="none" />
                {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
                  const a = (deg * Math.PI) / 180;
                  const n = (v: number) => Number(v.toFixed(2));
                  return (
                    <g key={deg}>
                      <line x1={n(12 + 3 * Math.cos(a))} y1={n(12 - 3 * Math.sin(a))} x2={n(12 + 8.2 * Math.cos(a))} y2={n(12 - 8.2 * Math.sin(a))} />
                      <circle cx={n(12 + 10.2 * Math.cos(a))} cy={n(12 - 10.2 * Math.sin(a))} r={0.85} fill="currentColor" stroke="none" />
                    </g>
                  );
                })}
              </svg>
              <i className="home-title-mark-orbit" />
            </span>
            </FreeBit>
            <FreeBit fb={fb} id="title">
              <button
                {...titleLp}
                className="font-serif text-[28px] v4-ink tracking-[0.03em] pl-[0.03em] leading-snug v4-lp inline-block"
                title="长按修改这行字"
              >
                {homeTitle}
              </button>
            </FreeBit>
          </div>
          {/* ═ 3820批·两组团字排（用户 07:03「找排版skill…再做」，Taste Skill v2 §11.D
                杠杆1字排+杠杆2节奏 / Impeccable「tight groupings, generous separations」落地）：
                标题下四行 9.5~12px 小字原本 8/10/8/14px 均匀爬坡＝「满屏同级小字」反模式。
                重排成两组团——身份组（锁排+签名紧贴，签名升 13px 做第二字阶，28/13/9.5~11
                三阶步进≥1.25）＋档案牌组（眉行/胶囊紧排成一块金属铭牌），
                组间 16px 大停顿；眉行从标题与签名之间移到档案牌组开头——它本质是元数据，
                不该把名字和签名隔开。眉行默认文案的「at 号+大写站名」与标题 Lapis 字面重复
                （Impeccable「don't repeat information」），默认改 DAY 计数单独成句；
                用户自定义过的 home-text-custom 文字不受默认值影响。 ═ */}
          {shownNote && (
            <FreeBit fb={fb} id="bio" className="mt-2">
              <p key={shownNote} className="home-note-swap font-serif italic v4-sub px-6 leading-relaxed tracking-[0.04em] line-clamp-1">“{shownNote}”</p>
            </FreeBit>
          )}
          {tc('handle', `DAY ${dayCount}`) !== '' && (
            <FreeBit fb={fb} id="handle" className="home-handle mt-4">
              <div
                {...editableProps('handle', `DAY ${dayCount}`, 10.5)}
                className={`v4-faint tracking-[0.24em] pl-[0.24em] font-display ${editingDecos ? 'cursor-pointer' : ''}`}
                style={{ fontSize: `${tsz('handle', 10.5)}px` }}
              >{tc('handle', `DAY ${dayCount}`)}</div>
            </FreeBit>
          )}
          {/* 一〇三〇批：胶囊回到中轴（用户点名对称居中），与标题/签名同轴。
              一一〇五批（用户 09:11"框太多了"）：玻璃胶囊底退场——问候与 SINCE 直接以小字
              排在壁纸上、中间一枚细点分隔（一一〇一微倾随框一起退场）；编辑点改/拖拽接线不动。
              页面"真框"从此只留额度卡与四文件夹格两组。 */}
          <div className="home-profile-pills flex items-center gap-2.5 mt-1.5 self-center">
            {tc('pill1', timeGreeting) !== '' && (
              <FreeBit fb={fb} id="pill1">
                <span
                  {...(editingDecos ? { onClick: (e: React.MouseEvent) => { e.stopPropagation(); setTextEdit({ id: 'pill1', def: timeGreeting, defSize: 9.5 }); } } : {})}
                  className={`inline-block font-display v4-sub tracking-[0.22em] leading-none ${editingDecos ? 'cursor-pointer' : ''}`}
                  style={{ fontSize: `${tsz('pill1', 9.5)}px` }}
                >{tc('pill1', timeGreeting)}</span>
              </FreeBit>
            )}
            {tc('pill1', timeGreeting) !== '' && tc('pill2', '✦ SINCE 2026.01.01') !== '' && (
              <span aria-hidden className="w-[3px] h-[3px] rounded-full bg-current v4-faint opacity-45 shrink-0" />
            )}
            {tc('pill2', '✦ SINCE 2026.01.01') !== '' && (
              <FreeBit fb={fb} id="pill2">
                <span
                  {...(editingDecos ? { onClick: (e: React.MouseEvent) => { e.stopPropagation(); setTextEdit({ id: 'pill2', def: '✦ SINCE 2026.01.01', defSize: 9.5 }); } } : {})}
                  className={`inline-block font-display v4-sub tracking-[0.22em] leading-none ${editingDecos ? 'cursor-pointer' : ''}`}
                  style={{ fontSize: `${tsz('pill2', 9.5)}px` }}
                >{tc('pill2', '✦ SINCE 2026.01.01')}</span>
              </FreeBit>
            )}
          </div>
        </div>

        {/* 当前角色通道额度：切 Claude/GPT/API 时同步切卡片；只读额度接口，不调用模型。
            七九〇批：用户点名收窄一点点——不再通栏，收到 88% 宽（大屏封顶 330px）。
            一〇三〇批：靠右挂收回、回到中轴（self-center）——与下方组件区同宽同轴成中央柱。
            一〇五〇批：mt-3→mt-4，与整列呼吸感放松同步。 */}
        <FreeBit fb={fb} id="quota" className="home-quota-card mt-4 self-center w-[90%] max-w-[345px] shrink-0">
          <CurrentProviderQuotaCard variant="glass" />
        </FreeBit>

        {/* 五八六批弹性空隙②：额度卡与组件区之间
            一三五三批（用户 20:22「就算不扣在一起，中间也要有一些设计上的过渡」）：大分隔带
            从纯空气升级为「Fall茎絮」过渡——中轴细茎+飞絮，视线顺茎从英雄簇滑向 Meadow。
            二四九〇批（用户 8-13 02:12「中间空出来的空格做些排版和美化，不要突兀的一块空白」）：
            单茎两粒 2px 飞絮太隐约仍被读作空白——升级为书籍章节饰造型：短茎垂入 → 中轴一行
            微文案（编辑模式点按可改可藏，走 home-text-custom 键 pass，同 sect/pill 一族）→
            两翼对称渐隐短饰线；飞絮加到三粒。装饰绝对定位在缝内自适应缝高（overflow 裁切），
            720 矮屏只留文案行居中、620 极矮档整组隐藏，不占一像素排版高度。
            2860批曾扩编五絮+双星尖+三落絮，3170批减法提浓后文案首次真正可见——
            3180批（移除旧版冗余主题配色）：
            微文案路线整体证伪，茎/絮/翼/文案全组撤编，只留一条居中细分隔线。
            3960批（用户 08:17「中间那个地方不好看，你用了一条横线」）：细线路线也证伪——
            下方 Meadow 节题自带「细线-标签-细线」对称刊头，带内再画一条线＝两层分隔符
            紧挨着堆叠（Impeccable：分隔符能省则省，留白即分组）。装饰历经四代全部退役，
            中带定稿为纯空气；带高与保底原样不动（Meadow 与额度卡的距离一分不变）。
            4560批（用户 12:04 N10「余额下面一段空白，加点装饰，美观高级」）：第六代=「絮航迹」。
            前五代两大证伪点绕开：无文字（文案路线 3180 证伪）、非通栏（横线路线 3960 证伪，
            本幅宽 120px 不足屏宽 1/3，无分隔线读感）。造型与顶部绒球图腾同笔——四粒渐显
            航迹点沿缓弧升起，末端一粒单絮（冠毛三丝+梢点+瘦果珠，笔宽 1.1 同族）；叙事＝
            绒球飞出的一粒絮正掠过中带、落向下方花田，把 3960 图腾与 Meadow 节题接成一条
            视线动线。带高/保底/flex 值一分不动；5940 起 FreeBit 键改为 insseed 可拖可缩；
            基准 64px、720 档 36px、620 极矮档隐藏（.home-pass-drift，index.css 同批）。 */}
        <div aria-hidden={!editingDecos} className="home-flex-space home-flex-space-b home-cluster-pass pointer-events-none flex items-center justify-center">
          {/* 六〇〇〇批：5940 的三行 grid 收得太紧，视觉上仍像把英文逐行堆起来。改成真正的
              杂志内页刊签：眉题由双细线框住，主句拥有独立的大字阶与引号锚点，Fall航迹
              成为两段文字之间的中央插图，尾注再以短基线收束。四层都围绕同一中轴，但间距
              有“眉题→主句→插图→尾注”的大小节奏；无卡底、无圆形、无左右散架。三句英文
              仍沿用原自定义键，右下角编辑后逐行可改。 */}
          <div className={`home-ins-collage ${editingDecos ? 'is-editing' : ''}`}>
            <div className={`home-ins-editorial ${editingDecos ? 'is-editing' : ''}`}>
              {tc('insHead', '— Lapis · 手记 01 —') !== '' && (
                <FreeBit fb={fb} id="insHead" className={`w-full ${editingDecos ? 'pointer-events-auto' : 'pointer-events-none'}`}>
                <div className="home-ins-masthead">
                  <span className="home-ins-rule" />
                  <span
                    {...(editingDecos ? {
                      role: 'button', tabIndex: 0, title: '点按修改这行文字',
                      onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
                      onClick: (e: React.MouseEvent) => { e.stopPropagation(); setTextEdit({ id: 'insHead', def: '— Lapis · 手记 01 —', defSize: 7.5 }); },
                      onKeyDown: (e: React.KeyboardEvent) => { if (!e.nativeEvent.isComposing && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setTextEdit({ id: 'insHead', def: '— Lapis · 手记 01 —', defSize: 7.5 }); } },
                    } : {})}
                    className={`home-ins-kicker home-ins-editable ${editingDecos ? 'cursor-pointer' : ''}`}
                    style={textCustom.insHead?.size ? { fontSize: `${tsz('insHead', 7.5)}px` } : undefined}
                  >{tc('insHead', '— Lapis · 手记 01 —')}</span>
                  <span className="home-ins-rule" />
                </div>
                </FreeBit>
              )}
              {tc('insQuote', 'a quiet place / 慢慢回来') !== '' && (
                <FreeBit fb={fb} id="insQuote" className={editingDecos ? 'pointer-events-auto' : 'pointer-events-none'}>
                <div className="home-ins-feature">
                  <span className="home-ins-quote-mark" aria-hidden="true">“</span>
                  <span
                    {...(editingDecos ? {
                      role: 'button', tabIndex: 0, title: '点按修改这行文字',
                      onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
                      onClick: (e: React.MouseEvent) => { e.stopPropagation(); setTextEdit({ id: 'insQuote', def: 'a quiet place / 慢慢回来', defSize: 11 }); },
                      onKeyDown: (e: React.KeyboardEvent) => { if (!e.nativeEvent.isComposing && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setTextEdit({ id: 'insQuote', def: 'a quiet place / 慢慢回来', defSize: 11 }); } },
                    } : {})}
                    className={`home-ins-headline home-ins-editable ${editingDecos ? 'cursor-pointer' : ''}`}
                    style={textCustom.insQuote?.size ? { fontSize: `${tsz('insQuote', 11)}px` } : undefined}
                  >{tc('insQuote', 'a quiet place / 慢慢回来')}</span>
                </div>
                </FreeBit>
              )}
            </div>
            <FreeBit fb={fb} id="insseed" className="home-ins-seed pointer-events-auto">
              {/* 航迹与单絮作为上下文字之间的中央插图；两侧短线由 CSS 衔接成刊签分隔。 */}
              <svg
                className="home-pass-drift v4-sub"
                viewBox="0 0 120 28"
                width={120}
                height={28}
                fill="none"
                stroke="currentColor"
                strokeWidth={1.2}
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M 6 23 C 32 21.5, 60 17, 86 9.5" strokeDasharray="0.1 5.4" opacity={0.5} />
                <g transform="rotate(16 97 14)" opacity={0.95}>
                  <line x1={97} y1={13.5} x2={97} y2={19.2} />
                  <circle cx={97} cy={20.4} r={1.1} fill="currentColor" stroke="none" />
                  {[142, 116, 90, 64, 38].map((deg) => {
                    const a = (deg * Math.PI) / 180;
                    const n = (v: number) => Number(v.toFixed(2));
                    return (
                      <g key={deg}>
                        <line x1={97} y1={13.5} x2={n(97 + 7.2 * Math.cos(a))} y2={n(13.5 - 7.2 * Math.sin(a))} />
                        <circle cx={n(97 + 8.4 * Math.cos(a))} cy={n(13.5 - 8.4 * Math.sin(a))} r={0.55} fill="currentColor" stroke="none" />
                      </g>
                    );
                  })}
                </g>
              </svg>
            </FreeBit>
            {tc('insFoot', 'PRIVATE ARCHIVE · 只属于我们') !== '' && (
              <FreeBit fb={fb} id="insFoot" className={`home-ins-foot-bit ${editingDecos ? 'pointer-events-auto' : 'pointer-events-none'}`}>
              <div className="home-ins-colophon">
                <span className="home-ins-colophon-rule" aria-hidden="true" />
                <span
                  {...(editingDecos ? {
                    role: 'button', tabIndex: 0, title: '点按修改这行文字',
                    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
                    onClick: (e: React.MouseEvent) => { e.stopPropagation(); setTextEdit({ id: 'insFoot', def: 'PRIVATE ARCHIVE · 只属于我们', defSize: 6.2 }); },
                    onKeyDown: (e: React.KeyboardEvent) => { if (!e.nativeEvent.isComposing && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setTextEdit({ id: 'insFoot', def: 'PRIVATE ARCHIVE · 只属于我们', defSize: 6.2 }); } },
                  } : {})}
                  className={`home-ins-editorial-foot home-ins-editable ${editingDecos ? 'cursor-pointer' : ''}`}
                  style={textCustom.insFoot?.size ? { fontSize: `${tsz('insFoot', 6.2)}px` } : undefined}
                >{tc('insFoot', 'PRIVATE ARCHIVE · 只属于我们')}</span>
                <span className="home-ins-colophon-rule" aria-hidden="true" />
              </div>
              </FreeBit>
            )}
          </div>
        </div>

        {/* 小节标题——编辑模式点按可改内容/字号。
            七九〇批：默认词换成Fall自己的"Meadow ✦"（花田），与参考 App 系列文案脱钩；
            一〇一〇批曾改非对称单细线；一〇三〇批按用户"对称居中"回到中轴分节符——
            标签居中、两根细线向左右对称生长；分节符意图（九一〇）不变；
            用户自定义过的文字（home-text-custom）原样生效不受影响。
            一三〇〇批（用户"Meadow 和上面那部分之间还可以再隔开一点"）：pt-3→pt-4，
            与 b 缝保底加大（index.css）一起拉开节题与额度卡的距离。 */}
        {tc('sect', 'Meadow ✦') !== '' && (
          <div className="home-widgets-heading relative z-[1] flex shrink-0 items-center gap-3 px-1 pt-4">
            <span aria-hidden className="v4-hairline h-px flex-1 opacity-60" />
            <FreeBit fb={fb} id="sect">
              <span
                {...(editingDecos ? { onClick: (e: React.MouseEvent) => { e.stopPropagation(); setTextEdit({ id: 'sect', def: 'Meadow ✦', defSize: 13.5 }); } } : {})}
                className={`font-display v4-ink font-medium tracking-[0.06em] whitespace-nowrap ${editingDecos ? 'cursor-pointer' : ''}`}
                style={{ fontSize: `${tsz('sect', 13.5)}px` }}
              >{tc('sect', 'Meadow ✦')}</span>
            </FreeBit>
            <span aria-hidden className="v4-hairline h-px flex-1 opacity-60" />
          </div>
        )}

        {/* ══ 组件区（七九〇批重排）：整行 4 个 App 文件夹横排 + 下方横向统计条。
               旧版"左 2×2 格 + 右侧竖排药丸卡"与用户所附参考截图构图同形，按用户要求换构图；
               文件夹键(home-w1~4)/点按开弹窗/长按换封面/统计眼睛开关/背景图(home-wbig)等旧功能一件不丢。
               一〇三〇批（用户："不要上轻下重的三角形"）：通宽收到与额度卡同宽（88%/330px）居中——
               额度卡/文件夹/统计条等宽同轴，页面轮廓从"越往下越宽"的三角变成一根中央柱。 ══ */}
        {/* 一一〇三批（用户 08:40"太紧凑了"）：组件区纵向 gap-2.5→4、便当盒格间 gap-2.5→3.5、
               搜索栏 mt-3→4——便当盒的框够大了，框与框之间也要留得开才有呼吸感 */}
        {/* 一三五一批（"排版都有点小巧"）：中央柱 88%/330px→90%/345px 整柱放宽一号，
               额度卡/便当盒/搜索行三者等宽同轴（一〇三〇中柱意图不变），便当盒随宽度等比长高 */}
        <div className="home-widgets-grid flex shrink-0 flex-col gap-4 pt-2.5 self-center w-[90%] max-w-[345px]">
          {/* 「手机桌面 App 文件夹」——点按开文件夹弹窗，长按弹菜单换封面。
                 一一〇二批（用户"我说的是各个框的大小排版设计"）：一行四等格改便当盒构图——
                 w1 大方格(2×2 主锚) + w2 横格(2×1) + w3/w4 小方格(1×1)，行高与整体高宽比在
                 index.css 的 .home-folders-grid 里统一定（620 矮屏另有压扁档） */}
          <FreeBit fb={fb} id="folders">
          <div className="home-folders-grid grid grid-cols-4 gap-3.5">
            {(['w1', 'w2', 'w3', 'w4'] as FolderKey[]).map((k) => (
              <FolderCell
                key={k}
                folderKey={k}
                variant={k === 'w1' ? 'lg' : k === 'w2' ? 'wide' : 'sm'}
                editing={editingDecos}
                featureIds={folders[k] || []}
                onOpen={() => setOpenFolder(k)}
                onRequestUpload={() => uploader.request(`home-${k}`)}
              />
            ))}
          </div>
          </FreeBit>
          {/* 统计条：标题居左 + 细分隔线 + 数字横排（数字上、名字下）——不再是竖排小药丸列表；
                 长按=上传背景图(键 home-wbig)、编辑模式眼睛开关，功能全保留。
                 一一〇一批：略收窄到 94% 居中——三块内容不再等宽死板堆叠，中柱轮廓有收放；
                 一一〇二批：随上方便当盒长高，统计条压扁成细条(py-2.5→2、min-h 38→34)拉开尺寸对比；
                 一一〇五批（"框太多了"）：默认去玻璃框——数字直接排在壁纸上，只有用户长按传了
                 背景图时才回到玻璃卡承载图片；长按上传/TileMenu/眼睛开关接线全保留 */}
          <FreeBit fb={fb} id="archive" className="w-[94%] self-center">
          <div className={`home-archive-card relative v4-lp ${cardBgs['home-wbig'] ? 'glass-v4 rounded-[1.6rem] px-4 py-2 overflow-hidden' : 'px-2 py-1'}`} {...wbigLp} title={cardBgs['home-wbig'] ? '长按换背景图' : '长按上传背景图'}>
            {/* 可选背景图 + 压一层柔白/柔暗蒙版，保证文字读得清 */}
            {cardBgs['home-wbig'] && (
              <>
                <img decoding="async" src={cardBgs['home-wbig']} className="absolute inset-0 w-full h-full object-cover pointer-events-none" alt="" />
                <div className="absolute inset-0 pointer-events-none bg-white/45 dark:bg-black/40" />
              </>
            )}
            {cardBgs['home-wbig'] && editingDecos && (
              <div className="absolute top-1.5 right-1.5 flex gap-1 z-[3]">
                <button onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); uploader.request('home-wbig'); }} className="glass-v4 rounded-full w-6 h-6 flex items-center justify-center" title="更换"><ImagePlus size={10} className="v4-ink" /></button>
                <button onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); clearCardBackground('home-wbig'); }} className="glass-v4 rounded-full w-6 h-6 flex items-center justify-center" title="清除"><X size={10} className="v4-ink" /></button>
              </div>
            )}
            <div className="home-archive-content relative z-[1] flex items-center gap-3 min-h-[34px]">
              {/* 内部小标题居左——编辑模式点按可改内容/字号；留空=隐藏（分隔线一起收起） */}
              {tc('arch', 'Our Archive') !== '' && (
                <>
                  <div className="flex shrink-0 items-center gap-1">
                    <span
                      {...(editingDecos ? { onPointerDown: (e: React.PointerEvent) => e.stopPropagation(), onClick: (e: React.MouseEvent) => { e.stopPropagation(); setTextEdit({ id: 'arch', def: 'Our Archive', defSize: 11 }); } } : {})}
                      className={`font-display v4-ink font-medium tracking-[0.1em] ${editingDecos ? 'outline outline-1 outline-dashed outline-accent/40 rounded-sm cursor-pointer' : ''}`}
                      style={{ fontSize: `${tsz('arch', 11)}px` }}
                    >{tc('arch', 'Our Archive')}</span>
                    <span className="v4-gold text-[9px] leading-none">✧</span>
                  </div>
                  <span aria-hidden className="h-6 w-px shrink-0 bg-accent/15 dark:bg-white/10" />
                </>
              )}
              <div className="flex min-w-0 flex-1 items-center justify-evenly gap-2">
                {([
                  [memoryCountValue, 'Memories', Brain, 'memories'],
                  [stats.songs, 'Songs', Music, 'songs'],
                  [stats.qa, 'Q&A', MessageCircleQuestion, 'qa'],
                ] as Array<[number | string, string, any, 'memories' | 'songs' | 'qa']>)
                  // 缺省全显；编辑装饰模式下全部列出(带眼睛开关)，非编辑模式只显示开着的
                  .filter(([, , , key]) => editingDecos || homeStatsShow?.[key] !== false)
                  .map(([n, label, Icon, key]) => {
                    const on = homeStatsShow?.[key] !== false;
                    return (
                      <div key={label} aria-label={key === 'memories' ? memoryCountLabel : undefined} title={key === 'memories' ? memoryCountLabel : undefined} className={`home-archive-stat flex min-w-0 flex-col items-center gap-1 ${editingDecos && !on ? 'opacity-40' : ''}`}>
                        <span className="inline-flex items-center gap-1">
                          <Icon size={11} className="v4-gold" strokeWidth={1.6} />
                          <span className="font-display text-[17px] v4-gold leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{n}</span>
                          {editingDecos && (
                            <button onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); setHomeStat(key, !on); }} className="shrink-0 p-0.5 rounded-lg v4-faint hover:text-accent transition-colors" title={on ? '点击隐藏这项' : '点击显示这项'}>
                              {on ? <Eye size={12} /> : <EyeOff size={12} />}
                            </button>
                          )}
                        </span>
                        <span className="max-w-full truncate font-serif italic text-[9px] v4-faint tracking-[0.08em]">{label}</span>
                      </div>
                    );
                  })}
              </div>
            </div>
            {wbigMenu && (
              <TileMenu
                hasImage={!!cardBgs['home-wbig']}
                onUpload={() => { uploader.request('home-wbig'); setWbigMenu(false); }}
                onClear={() => { clearCardBackground('home-wbig'); setWbigMenu(false); }}
                onClose={() => setWbigMenu(false)}
              />
            )}
          </div>
          </FreeBit>
        </div>

        {/* 五八六批弹性空隙③：组件区与搜索胶囊之间——用户点名要拉开的距离 */}
        <div aria-hidden className="home-flex-space home-flex-space-c pointer-events-none" />

        {/* ══ 搜索 —— 点进全局搜索页（搜聊天/记忆/日记/碎碎念/梦境/牵挂/收藏）。
               一〇三〇批：回到中轴；一一〇二批曾拉宽成玻璃长条；
               一一〇五批（"框太多了"）：玻璃条退场——居中小字+下划细线的杂志式检索入口，
               页面底部从"又一个框"变成一行轻盈的字 ══ */}
        <div className="home-search-row mt-4 flex shrink-0 justify-center self-center w-[90%] max-w-[345px]">
          <FreeBit fb={fb} id="search" className="w-[74%]">
            <button
              onClick={() => setPage('search')}
              className="w-full flex flex-col items-center gap-1.5 pt-1 active:opacity-60 transition-opacity"
            >
              <span className="flex items-center gap-2">
                <Search size={13} className="v4-faint opacity-70" strokeWidth={1.8} />
                {/* 3820批：间隔点配给（Taste 9.F「·每行最多一枚」）——检索占位从两枚·改中文顿号 */}
                <span className="font-serif text-[12.5px] v4-faint tracking-[0.08em]">搜聊天、记忆、日记…</span>
              </span>
              <span aria-hidden className="v4-hairline h-px w-full opacity-70" />
            </button>
          </FreeBit>
        </div>
        {/* 页面级共享上传 input（长按菜单「上传图片」都指到这，不在任何长按容器内） */}
        {uploader.input}

        {/* 编辑装饰入口（贴纸 + 格子图片的编辑模式共用这个开关） */}
        <div className="home-edit-row relative flex shrink-0 justify-end gap-2 px-1 pt-1.5">
          {editingDecos && (
            <>
              <button
                onClick={resetAllHomeLayout}
                title="恢复主页所有内容块的默认位置和大小；不会删除文字、图片或贴纸"
                aria-label="一键复原所有主页位置和大小"
                className="glass-v4 rounded-full flex items-center gap-1 text-[9px] text-brown-light/65 hover:text-accent px-2.5 py-1 transition-colors tracking-wider"
              >
                <RotateCcw size={10} /> 一键复原所有
              </button>
              <button
                onClick={() => setShowTypeMenu(!showTypeMenu)}
                className="glass-v4 rounded-full flex items-center gap-1 text-[9px] text-accent/80 hover:text-accent px-2.5 py-1 transition-colors tracking-wider"
              >
                <Plus size={10} /> 添加
              </button>
              {/* 调色收进编辑模式（2026-07-10 用户点名）：平时只有一个"编辑"入口，进来才见调色 */}
              <ColorEditPill page="home" className="glass-v4 rounded-full flex items-center gap-1 text-[9px] text-accent/80 hover:text-accent px-2.5 py-1 transition-colors tracking-wider" />
              <button
                onClick={() => { setEditingDecos(false); setShowTypeMenu(false); decoLayer.persist(); }}
                className="glass-v4 rounded-full flex items-center gap-1 text-[9px] text-sage hover:text-sage px-2.5 py-1 transition-colors tracking-wider"
              >
                完成
              </button>
            </>
          )}
          {!editingDecos && (
            <button
              onClick={() => setEditingDecos(true)}
              className="flex items-center gap-1 text-[9px] text-brown-light/25 dark:text-[#f2ead9]/25 hover:text-accent px-2.5 py-1 transition-colors tracking-wider"
            >
              <Move size={9} /> 编辑
            </button>
          )}
          {showTypeMenu && (
            <div className="absolute right-0 bottom-full mb-1 bg-white/95 dark:bg-[#2a2825]/95 backdrop-blur-sm rounded-xl shadow-lg border border-cream-dark/15 dark:border-accent/10 p-2 z-40 grid grid-cols-4 gap-1 w-52">
              {(Object.keys(DECO_TYPE_LABELS) as DecoType[]).map(t => (
                <button key={t} onClick={() => { decoLayer.add(t); setShowTypeMenu(false); }} className="text-[9px] text-brown-light/60 hover:text-accent hover:bg-accent/5 px-1.5 py-1.5 rounded-lg transition-colors text-center">
                  {DECO_TYPE_LABELS[t]}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 五八六批弹性空隙④：搜索行之后——把主体从「中上」拉回视觉中心的配重 */}
        <div aria-hidden className="home-flex-space home-flex-space-d pointer-events-none" />

        {/* Footer「Lapis · Lapis」已按用户要求删除(2026-07-08)，只留一点底部留白 */}
        <div className="pb-1" />

        {/* v4.2 标题编辑弹窗（细线边框半透明模糊，存 home-title） */}
        {showTitleEdit && (
          <TitleEditModal
            value={homeTitle}
            onSave={(t) => { setHomeTitle(t); localStorage.setItem(HOME_TITLE_KEY, t); }}
            onClose={() => setShowTitleEdit(false)}
          />
        )}

        {/* v12.2 块缩放面板：编辑模式点某块的拖动手柄弹出——大小滑杆 + 位置归零 + 恢复默认 */}
        {editingDecos && selBit && (
          <div className="fixed left-3 right-3 bottom-[110px] z-[80] rounded-2xl border modal-line modal-sheet backdrop-blur-xl px-4 py-3 space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-[9px] text-brown-light/50 tracking-[0.15em] uppercase font-display">Resize</span>
              <span className="flex-1 h-px bg-brown-light/15" />
              <button onClick={() => setSelBit(null)} className="p-1 text-brown-light/40"><X size={12} /></button>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[9px] text-brown-light/50 w-8 shrink-0">大小</span>
              <input
                type="range" min="0.5" max="1.8" step="0.02"
                value={bitOf(selBit).scale}
                onChange={(e) => setBit(selBit, { scale: parseFloat(e.target.value) })}
                className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/30 dark:bg-[#252220] accent-accent"
              />
              <span className="text-[10px] text-brown font-mono w-10 text-right">{Math.round(bitOf(selBit).scale * 100)}%</span>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setBit(selBit, { dx: 0, dy: 0 })} className="flex-1 py-1.5 rounded-lg bg-cream-dark/40 dark:bg-white/[0.08] text-brown dark:text-[#f2ead9] text-[11px]">位置归零</button>
              <button onClick={() => { clearBit(selBit); setSelBit(null); }} className="flex-1 py-1.5 rounded-lg bg-cream-dark/40 dark:bg-white/[0.08] text-brown dark:text-[#f2ead9] text-[11px]">恢复默认</button>
            </div>
          </div>
        )}

        {/* v12.1 中段文字编辑弹窗（编辑模式点文字弹出）：改内容+字号滑杆+恢复默认；清空内容=隐藏该行 */}
        {textEdit && (
          <div className="fixed inset-0 z-[95] flex items-end justify-center pgy-overlay" onClick={() => setTextEdit(null)}>
            <div className="w-full max-w-md mx-3 mb-6 rounded-2xl border modal-line modal-sheet backdrop-blur-xl p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-2.5">
                <span className="text-[10px] text-brown-light/70 dark:text-brown-light/40 tracking-[0.22em] uppercase font-display">Edit Text</span>
                <span className="flex-1 h-px bg-brown-light/15" />
                <span className="text-[10px] text-brown-light/40 font-serif">改这行字</span>
              </div>
              <input
                defaultValue={tc(textEdit.id, textEdit.def)}
                onChange={(e) => saveTextCustom(textEdit.id, { text: e.target.value })}
                placeholder="留空 = 隐藏这行"
                className="w-full bg-transparent border-b border-brown-light/15 pb-2 font-serif text-[14px] text-brown dark:text-[#f2ead9] placeholder-brown-light/30 focus:outline-none focus:border-accent/40 transition-colors"
              />
              <div className="flex items-center gap-2">
                <span className="text-[9px] text-brown-light/50 w-8 shrink-0">字号</span>
                <input
                  type="range" min="7" max="30" step="0.5"
                  value={tsz(textEdit.id, textEdit.defSize)}
                  onChange={(e) => saveTextCustom(textEdit.id, { size: parseFloat(e.target.value) })}
                  className="flex-1 h-1 rounded-full appearance-none bg-cream-dark/30 dark:bg-[#252220] accent-accent"
                />
                <span className="text-[10px] text-brown font-mono w-9 text-right">{tsz(textEdit.id, textEdit.defSize)}px</span>
              </div>
              <div className="flex gap-2">
                <button onClick={() => { clearTextCustom(textEdit.id); setTextEdit(null); }} className="flex-1 py-2 rounded-xl bg-cream-dark/40 dark:bg-white/[0.08] text-brown dark:text-[#f2ead9] text-[12px]">恢复默认</button>
                <button onClick={() => setTextEdit(null)} className="flex-1 py-2 rounded-xl bg-brown text-cream text-[12px]">好了</button>
              </div>
            </div>
          </div>
        )}

        {/* v4.1 文件夹弹窗：细线边框半透明模糊卡片；编辑态可勾选收纳哪些功能（存 home-folders） */}
        {openFolder && (
          <FolderModal
            label={FOLDER_LABELS[openFolder]}
            selected={folders[openFolder] || []}
            onToggle={(id) => toggleFolderFeature(openFolder, id)}
            onGo={(id) => { setOpenFolder(null); setPage(id); }}
            onClose={() => setOpenFolder(null)}
          />
        )}
      </div>
    </div>
    </div>
  );
}
