// ── 每页调色盘（2026-07-10 用户点名）──
// 改颜色不用再钻设置→主题定制：在当前页面右下角点「调色」，就地改、当场看见。
// 数据仍是主题定制那三套存储（themeColors/textColors/bubbleColors，白天/夜晚各一套），
// 所以「方案」保存/导入导出/夜间独立配色全部照旧兼容；主题定制「配色」页签已改为指路牌，
// 颜色清单只在本文件维护一份（不重复出现两遍——用户点名）。
// 分组规则：每页 = 本页专属颜色 + 全局通用颜色（全局改一处、全 App 一起变，每页都列是为了"这页看到的都能改"）。
import { useState } from 'react';
import { X, Palette, Sun, Moon } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { ColorPicker } from './ColorPicker';

export interface ColorRowDef { kind: 'theme' | 'bubble' | 'text' | 'border'; key: string; label: string; hint?: string; def: string }

const DAY_BORDER_DEFAULT = 'rgba(160, 138, 108, 0.6)'; // 与主题定制同值：日间默认边框=视为"没自定义"

// 全局通用（每页都会列在"全局"组里；改了整个 App 一起变）
const GLOBAL_ROWS: ColorRowDef[] = [
  { kind: 'theme', key: 'cream', label: '页面背景', hint: '全局底色，占比最大', def: '#ece1cb' },
  { kind: 'theme', key: 'cream-dark', label: '深背景', hint: '浅色分块/分隔带', def: '#dbcca9' },
  { kind: 'theme', key: 'brown', label: '主文字', hint: '正文主色', def: '#3a2e26' },
  { kind: 'theme', key: 'brown-light', label: '次文字', hint: '辅助说明文字', def: '#7a6a5c' },
  { kind: 'text', key: 'page-title', label: '页面标题文字', hint: '各子页面的大标题', def: '#3a2e26' },
  { kind: 'theme', key: 'accent', label: '强调色', hint: '焦点/高亮点睛', def: '#c8a470' },
  { kind: 'theme', key: 'accent-dim', label: '强调色·深', hint: '深一档的强调', def: '#7a6545' },
  { kind: 'theme', key: 'card-bg', label: '小卡片底色', hint: '各页白卡片底色', def: '#ffffff' },
  { kind: 'border', key: 'card-border', label: '小卡片边框', hint: '白卡片的细线边框', def: '#a08a6c' },
  { kind: 'theme', key: 'modal-bg', label: '弹窗卡片底色', hint: '弹窗/下栏半透明模糊卡', def: '#fbf8f2' },
  { kind: 'theme', key: 'modal-border', label: '弹窗卡片边框', hint: '', def: '#c8a470' },
  { kind: 'theme', key: 'dock-bg', label: '底部导航 dock', hint: '底部悬浮胶囊底色', def: '#ffffff' },
  { kind: 'theme', key: 'dock-border', label: 'dock 边框', hint: '', def: '#c8a86f' },
  { kind: 'theme', key: 'nav-orb', label: '聊天按钮（底栏）', hint: '底栏中央圆钮内芯', def: '#bb8f56' },
  { kind: 'theme', key: 'orb-ring', label: '聊天按钮外圈', hint: '中央圆钮的描边光环', def: '#c8a470' },
  { kind: 'theme', key: 'orb-inner-ring', label: '聊天按钮内圈', hint: '圆钮内芯里那圈细线', def: '#b28c50' },
  { kind: 'theme', key: 'star-decor', label: '四芒星点缀', hint: 'dock星星/星芒/页脚小星', def: '#c8a470' },
  { kind: 'theme', key: 'bar-top-bg', label: '顶部时间条', hint: '最顶上时间/天数横条', def: '#dbcca9' },
  { kind: 'theme', key: 'status-bar-bg', label: '系统状态栏', hint: '时间条上面那块（安卓/PWA 生效）', def: '#c8a470' },
  { kind: 'theme', key: 'floating-action', label: '右下角悬浮按钮', hint: '各页右下角按钮主色', def: '#c8a470' },
];

// 每页专属
const PAGE_ROWS: Record<string, ColorRowDef[]> = {
  home: [
    { kind: 'theme', key: 'tile-bg', label: 'App框底色', hint: '玻璃格子（透明度在主题定制·其他）', def: '#ffffff' },
    { kind: 'theme', key: 'tile-border', label: 'App框边框', hint: '', def: '#c8a86f' },
    { kind: 'theme', key: 'tile-label', label: 'App框下文字', hint: '格子下面那行小字', def: '#7a6a5c' },
  ],
  space: [
    { kind: 'theme', key: 'tile-bg', label: 'App框底色', hint: '与主页同一套玻璃格子', def: '#ffffff' },
    { kind: 'theme', key: 'tile-border', label: 'App框边框', hint: '', def: '#c8a86f' },
    { kind: 'theme', key: 'subpage-bg', label: '小功能子页面背景', hint: '日记/记忆中心/点歌等子页整页底色', def: '#ece1cb' },
  ],
  roam: [
    { kind: 'theme', key: 'roam-main', label: '漫游页主色', hint: '漫游中标识/星星/横幅的橘色点睛', def: '#d67c43' },
    { kind: 'theme', key: 'roam-cta', label: '开始漫游大按钮', hint: '页面底部那颗轻透描边按钮（柔光随主题配）', def: '#c9a86b' },
  ],
  chat: [
    { kind: 'bubble', key: 'userBg', label: '我的气泡底色', hint: '', def: '#f2e4b0' },
    { kind: 'bubble', key: 'userText', label: '我的气泡文字', hint: '', def: '#3a2e26' },
    { kind: 'bubble', key: 'userBorder', label: '我的气泡边框', hint: '', def: '#dbc888' },
    { kind: 'bubble', key: 'assistantBg', label: '角色气泡底色', hint: '', def: '#ffffff' },
    { kind: 'bubble', key: 'assistantText', label: '角色气泡文字', hint: '', def: '#3a2e26' },
    { kind: 'bubble', key: 'assistantBorder', label: '角色气泡边框', hint: '', def: '#e8e2d8' },
    { kind: 'text', key: 'chat-action', label: '角色动作描写', hint: '默认继承正文颜色，只降低透明度；选色后才单独改色相', def: '#3a2e26' },
    { kind: 'text', key: 'chat-quote', label: '双引号台词文字', hint: '所有角色与群聊完整双引号内的话；留空跟随主题重点色', def: '#9a6f78' },
    { kind: 'theme', key: 'chat-page-bg', label: '聊天页底色', hint: '消息区整片底色', def: '#ece1cb' },
    { kind: 'theme', key: 'chat-top-bg', label: '聊天顶栏', hint: '', def: '#dbcca9' },
    { kind: 'theme', key: 'chat-bottom-bg', label: '聊天底栏', hint: '输入区底色', def: '#ffffff' },
    { kind: 'theme', key: 'chat-input-bg', label: '输入框', hint: '打字的框本身', def: '#e6dbc2' },
    { kind: 'theme', key: 'chat-drawer-bg', label: '左右侧栏', hint: '左（全部聊天）/右（角色设置）抽屉', def: '#ece1cb' },
    { kind: 'theme', key: 'send-btn', label: '发送按钮', hint: '', def: '#bf8568' },
    { kind: 'theme', key: 'tavern-bg', label: '聊天子页面背景', hint: '预设/世界书/正则那个页面', def: '#ece1cb' },
  ],
  settings: [
    { kind: 'theme', key: 'settings-main', label: '设置页主色', hint: '本页图标/开关/按钮的强调色', def: '#c8a470' },
    { kind: 'theme', key: 'theme-tab-bg', label: '主题定制页签栏', hint: '配色/底图等切换胶囊底色', def: '#dbcca9' },
  ],
};

const PAGE_NAMES: Record<string, string> = { home: '主页', space: '空间', roam: '漫游', chat: '聊天', settings: '设置' };

export function PageColorEditor({ page, open, onClose }: { page: 'home' | 'space' | 'roam' | 'chat' | 'settings'; open: boolean; onClose: () => void }) {
  const darkModeNow = useAppStore((s) => s.darkMode);
  const themeColors = useAppStore((s) => s.themeColors);
  const setThemeColor = useAppStore((s) => s.setThemeColor);
  const textColors = useAppStore((s) => s.textColors);
  const setTextColor = useAppStore((s) => s.setTextColor);
  const bubbleColors = useAppStore((s) => s.bubbleColors);
  const setBubbleColor = useAppStore((s) => s.setBubbleColor);
  const themeColorsNight = useAppStore((s) => s.themeColorsNight);
  const setThemeColorNight = useAppStore((s) => s.setThemeColorNight);
  const textColorsNight = useAppStore((s) => s.textColorsNight);
  const setTextColorNight = useAppStore((s) => s.setTextColorNight);
  const bubbleColorsNight = useAppStore((s) => s.bubbleColorsNight);
  const setBubbleColorNight = useAppStore((s) => s.setBubbleColorNight);
  const cardBorderColorDay = useAppStore((s) => s.cardBorderColorDay);
  const setCardBorderColorDay = useAppStore((s) => s.setCardBorderColorDay);
  const cardBorderColorNight = useAppStore((s) => s.cardBorderColorNight);
  const setCardBorderColorNight = useAppStore((s) => s.setCardBorderColorNight);

  // 默认编辑"当前正在显示"的那套（白天/夜晚），改了当场看见；也可以切过去改另一套（改了但看不见，切模式才见）
  const [mode, setMode] = useState<'day' | 'night'>(darkModeNow === 'dark' ? 'night' : 'day');
  const [picker, setPicker] = useState<ColorRowDef | null>(null);

  const getColor = (row: ColorRowDef): string => {
    if (row.kind === 'border') {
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
  const setColor = (row: ColorRowDef, c: string) => {
    if (row.kind === 'border') {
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

  if (!open) return null;
  const editingVisible = (mode === 'night') === (darkModeNow === 'dark');
  const fallbackColor = (row: ColorRowDef): string => {
    if (row.key !== 'chat-action') return row.def;
    return mode === 'night'
      ? ((bubbleColorsNight as any)?.assistantText || themeColorsNight?.brown || '#e4ddd4')
      : ((bubbleColors as any)?.assistantText || themeColors?.brown || '#3a2e26');
  };
  const rowEl = (row: ColorRowDef) => {
    const cur = getColor(row);
    return (
      <div key={`${row.kind}-${row.key}`} className="flex items-center gap-2 py-1.5">
        <div className="flex-1 min-w-0">
          <div className="text-[11px] text-brown">{row.label}</div>
          {row.hint ? <div className="text-[9px] text-brown-light/35 leading-tight">{row.hint}</div> : null}
        </div>
        {cur && (
          <button onClick={() => setColor(row, '')} className="p-1 text-brown-light/35 hover:text-rose-warm" title="恢复默认">
            <X size={11} />
          </button>
        )}
        <button
          onClick={() => setPicker(row)}
          className="w-9 h-7 rounded-lg border border-cream-dark/35 dark:border-accent/15 shrink-0 flex items-center justify-center"
          style={{ backgroundColor: cur || fallbackColor(row) }}
          title={cur || '默认'}
        >
          {!cur && <span className="text-[8px] text-brown-light/50 bg-white/60 dark:bg-black/30 rounded px-0.5">默认</span>}
        </button>
      </div>
    );
  };
  return (
    <div className="fixed inset-0 z-[90]">
      <div className="absolute inset-0 pgy-overlay" onClick={onClose} />
      {/* 下栏式边框半透明模糊卡（全站弹窗统一规范）。
          夜间可读性修复(2026-07-10 用户反馈"夜晚看不清")：白天/夜晚各给一套底色，
          不再依赖 --color-modal-bg（夜间没自定义时它回落到浅奶油色 → 浅底浅字看不清）。 */}
      <div className="absolute left-0 right-0 bottom-0 max-h-[72vh] rounded-t-3xl border border-b-0 modal-line bg-[#f6f2ea]/95 dark:bg-[#201c18]/95 backdrop-blur-md flex flex-col">
        <div className="px-4 pt-3 pb-2 flex items-center gap-2 border-b border-accent/10">
          <Palette size={14} className="text-accent/60" />
          <div className="flex-1">
            <div className="text-[13px] text-brown font-light">{PAGE_NAMES[page]}页调色</div>
            <div className="text-[9px] text-brown-light/35">点色块改颜色，当场生效 · 点 × 恢复默认</div>
          </div>
          {/* 白天/夜晚各一套：默认改当前显示的这套 */}
          <div className="flex gap-0.5 p-0.5 bg-cream-dark/25 dark:bg-white/6 rounded-full">
            {(['day', 'night'] as const).map((m) => (
              <button key={m} onClick={() => setMode(m)}
                className={`px-2 py-1 rounded-full text-[10px] flex items-center gap-1 transition-colors ${mode === m ? 'bg-white dark:bg-[#2a2825] text-brown shadow-sm' : 'text-brown-light/40'}`}>
                {m === 'day' ? <Sun size={10} /> : <Moon size={10} />}{m === 'day' ? '白天' : '夜晚'}
              </button>
            ))}
          </div>
          <button onClick={onClose} className="-my-2 -mr-2 min-w-9 min-h-9 inline-flex items-center justify-center rounded-lg text-brown-light/70 hover:text-brown" aria-label="关闭页面配色"><X size={18} /></button>
        </div>
        {!editingVisible && (
          <div className="px-4 py-1.5 text-[9.5px] text-autumn/75 bg-autumn/8">正在编辑「{mode === 'day' ? '白天' : '夜晚'}」那套——现在屏幕显示的是另一套，改了要切过去才看得见。</div>
        )}
        <div className="flex-1 overflow-y-auto px-4 pb-6 pt-1">
          <div className="text-[9px] text-brown-light/40 uppercase tracking-[0.12em] pt-2 pb-0.5">本页专属</div>
          {(PAGE_ROWS[page] || []).map(rowEl)}
          <div className="text-[9px] text-brown-light/40 uppercase tracking-[0.12em] pt-3 pb-0.5 border-t border-accent/8 mt-2">全局 · 改了整个 App 一起变</div>
          {GLOBAL_ROWS.map(rowEl)}
        </div>
      </div>
      {picker && (
        <ColorPicker
          color={getColor(picker) || fallbackColor(picker)}
          onChange={(c) => setColor(picker, c)}
          onClose={() => setPicker(null)}
          label={`${mode === 'night' ? '夜晚 · ' : '白天 · '}${picker.label}`}
        />
      )}
    </div>
  );
}

// 右下角"调色"小胶囊（主页/空间的编辑入口排、漫游/设置页脚同款淡入口）
export function ColorEditPill({ page, className }: { page: 'home' | 'space' | 'roam' | 'chat' | 'settings'; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className={className || 'flex items-center gap-1 text-[9px] text-brown-light/25 dark:text-[#f2ead9]/25 hover:text-accent px-2.5 py-1 transition-colors tracking-wider'}
      >
        <Palette size={9} /> 调色
      </button>
      <PageColorEditor page={page} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
