import { BookOpenText, Layers, Sparkles, type LucideIcon } from 'lucide-react';

export type LapisExtensionLayout = 'chronicle' | 'accordion' | 'folio' | 'manuscript';

export interface LapisExtensionAccordionItem {
  id: string;
  title: string;
  status?: string;
  defaultOpen?: boolean;
  paragraphs: string[];
}

export type LapisExtensionControlField =
  | {
      kind: 'input' | 'textarea';
      key: string;
      label: string;
      placeholder?: string;
      defaultValue?: string;
    }
  | {
      kind: 'slider';
      key: string;
      label: string;
      min: number;
      max: number;
      step?: number;
      unit?: string;
      defaultValue: number;
    }
  | {
      kind: 'toggle';
      key: string;
      label: string;
      sub?: string;
      defaultValue: boolean;
    };

export type LapisExtensionBlock =
  | {
      type: 'callout';
      roman?: string;
      text: string;
      cite?: string;
    }
  | {
      type: 'prose';
      roman?: string;
      kicker?: string;
      heading?: string;
      paragraphs: string[];
      meta?: string;
    }
  | {
      type: 'accordion';
      roman?: string;
      items: LapisExtensionAccordionItem[];
    }
  | {
      type: 'table';
      roman?: string;
      columns: string[];
      rows: string[][];
    }
  | {
      type: 'kvList';
      roman?: string;
      dotted?: boolean;
      items: { label: string; sub?: string; value: string }[];
    }
  | {
      type: 'controls';
      roman?: string;
      fields: LapisExtensionControlField[];
      actions?: { id: string; label: string; toast?: string }[];
    };

export interface LapisExtensionTab {
  id: string;
  label: string;
  blocks: LapisExtensionBlock[];
}

export interface LapisExtensionDefinition {
  /** Unique route slug */
  id: string;
  /** Short Space label (2-5 chars) shown in Sanctuary / Classic Space */
  spaceLabel: string;
  /** Space group wing */
  group: '日常' | '记忆' | '共同' | '玩耍' | '工具';
  /** Classic Space icon */
  icon?: LucideIcon;
  /** Pre-built Lapis universal stage/template HTML URL opened inside Lapis shell */
  stageUrl?: string;
  /** Small uppercase cold-silver kicker */
  code: string;
  /** Copperplate Swash + Cormorant Light Italic English heading */
  titleEn: string;
  /** Chinese subtitle */
  titleCn: string;
  /** Top-right subtle telemetry tag */
  telemetry?: string;
  /** Spatial layout archetype */
  layout?: LapisExtensionLayout;
  /** Frameless underline tabs and content blocks (used in Classic shell & native React fallback) */
  tabs: LapisExtensionTab[];
}

/**
 * Built-in Pre-Designed Lapis Universal Pages & Templates Catalog.
 *
 * Open-source developers adding a new feature that does not yet have a bespoke 3D stage
 * can bind `stageUrl` to any of the pre-built Lapis universal templates under:
 * - `/abyssal/stages/custom_space_44.html?route=<your-key>` (6 non-stacking layouts × 9 optical backdrops × 65-plane raytraced Kashmir Sapphire)
 * - `/abyssal/templates/longtext_3d_morph_forms.html` (65-plane raytraced Sapphire morphs into clean frameless upper-right jewel + full-width optical backdrops for 3/4+ screen heavy text & frameless forms)
 * - `/abyssal/templates/spatial_4zone_backdrops_sampler.html` (4-zone spatial architecture & 15 full-width optical backdrops, expanding to 3/4+ screen on scroll)
 * - `/abyssal/stages/universal_hub.html` & `/abyssal/templates/universal_3scenes_10b.html` (rotatable 3D arc stages with full-width optical backdrops expanding from ~1/3 to 3/4+ screen on scroll)
 * - `/abyssal/templates/astrolabe_5pages_kit.html` (UNI-V1 pure vanilla JS/CSS universal component kit with optical backdrops & raytraced sapphire header)
 */
export const LAPIS_EXTENSIONS: LapisExtensionDefinition[] = [
  {
    id: 'ext-chronicle',
    spaceLabel: '长文母版',
    group: '工具',
    icon: BookOpenText,
    stageUrl: '/abyssal/templates/longtext_3d_morph_forms.html',
    code: '01 · UNIVERSAL LONG-TEXT TEMPLATE',
    titleEn: 'Core Strata',
    titleCn: '65面光追蓝宝缩为右上晶徽 · 全宽光学底衬长文与无框表单通用母版',
    telemetry: 'LAPIS · TPL-01',
    layout: 'chronicle',
    tabs: [
      {
        id: 'guide',
        label: '01 既有通用母版总览',
        blocks: [
          {
            type: 'callout',
            text: '当你在 Lapis 开源项目中新增自定义功能时，可直接选用项目内置的 6 套精修通用页面与高分光学底衬母版（均支持全宽光学底衬与上滑展至 3/4+ 屏高展示大量文字，详见 docs/UNIVERSAL_TEMPLATES_GUIDE.md）。',
            cite: 'FALL · PRE-BUILT UNIVERSAL TEMPLATES',
          },
          {
            type: 'table',
            columns: ['既有通用母版路径', '核心交互与底衬结构', '推荐适用新功能'],
            rows: [
              ['stages/custom_space_44.html', '65面光追蓝宝 × 6种非堆叠排法 × 9款底衬 × 上滑展至82%屏', '日常详情、日志流、双栏长文手稿、星轨索引'],
              ['templates/longtext_3d_morph_forms.html', '65面光追蓝宝缩为右上无框晶徽 + 全宽底衬 + 84%屏无框表单', '数千字长文阅读、多表单配置、排障手册'],
              ['templates/spatial_4zone_backdrops_sampler.html', '四重异构分境 + 全宽毛玻璃底衬 + 上滑展至78%屏长文', '高密度分章档案、带口令门禁弹窗专页'],
              ['stages/universal_hub.html', '日食月相历 × 潮汐星灯线 + 全宽底衬上滑展至75%屏', '按月相/时间线组织的打卡、心愿与账本'],
              ['templates/universal_3scenes_10b.html', '10B三境旋转弧盘 + 全宽底衬上滑展至76%屏工具面板', '轻量内联专注钟、流水账与月历网格'],
              ['templates/astrolabe_5pages_kit.html', 'UNI-V1 原子组件库 + 全宽底衬 + 光追蓝宝上滑收拢页头', '零框架依赖快速拼装任意列表/日历/抽屉页'],
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'ext-backdrops',
    spaceLabel: '底衬母版',
    group: '工具',
    icon: Layers,
    stageUrl: '/abyssal/templates/spatial_4zone_backdrops_sampler.html',
    code: '02 · OPTICAL BACKDROP SAMPLER',
    titleEn: 'Optical Bands',
    titleCn: '四重异构空间分境与全宽光学底衬上滑展卷母版',
    telemetry: 'LAPIS · TPL-02',
    layout: 'folio',
    tabs: [
      {
        id: 'backdrops',
        label: '01 光学底衬清单',
        blocks: [
          {
            type: 'prose',
            heading: '全宽左右贯通光学底衬 × 上滑展至 3/4+ 屏高阅读区',
            paragraphs: [
              '所有保留通用页均实装 left:0; right:0; width:100% 全宽羽化光学底衬带与 #03050a 深渊黑呼吸间隔；初见态保留 3D 光学雕塑呼吸感，向上滑动阅读时顶部器物平滑缩小收拢，文字底衬区自然扩展至 3/4 以上屏幕高度。',
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'ext-trilogy10b',
    spaceLabel: '三境弧盘',
    group: '工具',
    icon: Sparkles,
    stageUrl: '/abyssal/templates/universal_3scenes_10b.html',
    code: '03 · THREE-SCENE UNIVERSAL ARC',
    titleEn: 'Tidal Horizon',
    titleCn: '潮汐线 · 星河流 · 日食历三境通用弧盘与上滑展卷面板',
    telemetry: 'LAPIS · TPL-03',
    layout: 'manuscript',
    tabs: [
      {
        id: 'scenes',
        label: '01 三境弧盘映射',
        blocks: [
          {
            type: 'kvList',
            items: [
              { label: '01 · 潮汐星灯线 (Tidal Horizon)', value: '等深海平线垂丝星灯 · 上滑展至 76% 屏长列表' },
              { label: '02 · 星河棱镜流 (Starlight Stream)', value: '斜向星轨刻度 · 适合许愿、纪念与待办' },
              { label: '03 · 日食月相历 (Eclipse Phases)', value: '可拨动月相弧盘 · 适合月历、流水与月度胶囊' },
            ],
          },
        ],
      },
    ],
  },
];

export const LAPIS_EXTENSIONS_BY_ID: Record<string, LapisExtensionDefinition> = Object.fromEntries(
  LAPIS_EXTENSIONS.map((ext) => [ext.id, ext]),
);

export function getLapisExtensionStageUrl(routeId: string): string {
  const def = LAPIS_EXTENSIONS_BY_ID[routeId];
  if (def && def.stageUrl) return def.stageUrl;
  return `/abyssal/templates/longtext_3d_morph_forms.html?ext=${encodeURIComponent(routeId)}`;
}

export function getLapisExtensionOrFallback(routeId: string): LapisExtensionDefinition {
  if (LAPIS_EXTENSIONS_BY_ID[routeId]) return LAPIS_EXTENSIONS_BY_ID[routeId];
  const cleanEn = routeId.replace(/(^|[-_])([a-z])/g, (_m, _p, c: string) => ' ' + c.toUpperCase()).trim() || 'Custom Module';
  return {
    id: routeId,
    spaceLabel: routeId.slice(0, 6),
    group: '工具',
    stageUrl: `/abyssal/templates/longtext_3d_morph_forms.html?ext=${encodeURIComponent(routeId)}`,
    code: '00 · CUSTOM EXTENSION',
    titleEn: cleanEn,
    titleCn: `自定义扩展模块 · ${routeId}`,
    telemetry: 'LAPIS · CUSTOM',
    layout: 'chronicle',
    tabs: [
      {
        id: 'main',
        label: '01 模块正文',
        blocks: [
          {
            type: 'callout',
            text: `路由「${routeId}」可在 src/extensions/registry.ts 中指定 stageUrl 绑定任意既有 Lapis 通用模板（详见 docs/UNIVERSAL_TEMPLATES_GUIDE.md）。`,
            cite: 'LAPIS UNIVERSAL TEMPLATE HOST',
          },
        ],
      },
    ],
  };
}

if (typeof window !== 'undefined') {
  (window as unknown as { __LAPIS_EXTENSIONS__?: Record<string, LapisExtensionDefinition> }).__LAPIS_EXTENSIONS__ =
    LAPIS_EXTENSIONS_BY_ID;
}
