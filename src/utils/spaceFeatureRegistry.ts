import { LAPIS_EXTENSIONS } from '../extensions/registry.ts';
import { LINEN_FEATURE_ICONS } from './linenIcons.ts';
export { LINEN_FEATURE_ICONS } from './linenIcons.ts';
import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  AlarmClock,
  Album,
  Anchor,
  Archive,
  ArchiveRestore,
  Armchair,
  Bell,
  BellDot,
  BellRing,
  Bird,
  Boxes,
  BookOpen,
  BookOpenCheck,
  BookMarked,
  Bookmark,
  Briefcase,
  Calculator,
  Calendar,
  CalendarClock,
  CalendarDays,
  CalendarHeart,
  Camera,
  Cat,
  ChartNoAxesCombined,
  ClipboardList,
  Clock,
  CloudMoon,
  CloudSun,
  Cloudy,
  Compass,
  Dices,
  Disc,
  DoorOpen,
  Drama,
  Droplets,
  Download,
  Earth,
  Fingerprint,
  Fish,
  FlagTriangleRight,
  Flower2,
  Flower,
  Footprints,
  Gauge,
  Gem,
  Gift,
  Globe2,
  Ghost,
  Gamepad2,
  Guitar,
  Hammer,
  HardDriveDownload,
  Heart,
  HeartPulse,
  HeartHandshake,
  Home,
  HousePlug,
  HouseWifi,
  History,
  Hourglass,
  IdCard,
  KeyRound,
  LibraryBig,
  ListTodo,
  ListChecks,
  Lock,
  Map as MapIcon,
  MessageCircleMore,
  MessagesSquare,
  Megaphone,
  Moon,
  MoonStar,
  Music,
  Music2,
  Newspaper,
  NotebookPen,
  NotebookTabs,
  Orbit,
  Package,
  PanelsTopLeft,
  PawPrint,
  PiggyBank,
  Puzzle,
  Radio,
  RadioTower,
  Route,
  ReceiptText,
  Scale,
  ScrollText,
  Scroll,
  Share2,
  Shell,
  Smile,
  Spade,
  Sparkles,
  Sparkle,
  Smartphone,
  SquareTerminal,
  Star,
  Sprout,
  Sun,
  SunMedium,
  Sunrise,
  SunSnow,
  Target,
  Telescope,
  TentTree,
  Terminal,
  ThermometerSnowflake,
  TreeDeciduous,
  Users,
  Watch,
  WalletCards,
  WandSparkles,
  Waves,
  Waypoints,
  Wheat,
  Wind,
} from 'lucide-react';

export interface SpaceFeature {
  id: string;
  label: string;
  icon: LucideIcon;
  group: '日常' | '记忆' | '共同' | '玩耍' | '工具';
}

// 空间桌面、文件夹和收纳球“其他”共用这份注册表，避免新增板块只接了一处。
export const SPACE_FEATURES: SpaceFeature[] = [
  { id: 'diary', label: '日记', icon: BookOpen, group: '日常' },
  { id: 'mood', label: '心情日历', icon: Smile, group: '日常' },
  { id: 'weight', label: '每日打卡', icon: Scale, group: '日常' },
  { id: 'pet', label: '宠物小屋', icon: Ghost, group: '日常' },
  { id: 'dailyplan', label: '每日规划', icon: Sun, group: '日常' },
  { id: 'mumble', label: '碎碎念', icon: Sparkles, group: '日常' },
  { id: 'phone', label: '看手机', icon: Camera, group: '日常' },
  { id: 'wearable', label: '手腕互动', icon: Watch, group: '日常' },
  { id: 'room', label: 'TA的房间', icon: Home, group: '日常' },
  { id: 'smart-home', label: '智能家居', icon: HousePlug, group: '日常' },
  { id: 'worlds', label: 'TA的小世界', icon: Globe2, group: '日常' },
  { id: 'memory', label: '记忆中心', icon: Sparkles, group: '记忆' },
  { id: 'collections', label: '收藏', icon: Bookmark, group: '记忆' },
  { id: 'concerns', label: '牵挂', icon: HeartHandshake, group: '记忆' },
  { id: 'timeline', label: '时间线', icon: Clock, group: '记忆' },
  { id: 'companion-space', label: '人格空间', icon: Heart, group: '记忆' },
  { id: 'persona', label: '情绪面板', icon: Activity, group: '记忆' },
  { id: 'persona-box', label: '人格匣子', icon: Fingerprint, group: '记忆' },
  { id: 'dream', label: '梦境', icon: Moon, group: '记忆' },
  { id: 'capability-footprint', label: '能力足迹', icon: Footprints, group: '记忆' }, // 二〇三〇批：TA主动用能力的可见账

  { id: 'relationship-map', label: '关系网', icon: Share2, group: '记忆' },
  { id: 'music', label: '点歌', icon: Music, group: '共同' },
  { id: 'read', label: '共读', icon: BookOpenCheck, group: '共同' },
  { id: 'countdown', label: '纪念日', icon: Calendar, group: '共同' },
  { id: 'wishing-well', label: '许愿池', icon: Droplets, group: '共同' },
  { id: 'doi', label: '加密手记', icon: Lock, group: '共同' },
  { id: 'parlor', label: '会客厅', icon: Armchair, group: '共同' }, // 五二〇〇批：朋友拿门牌密码进来和TA聊天（Armchair 全皮肤唯一，不撞极地/农场映射）
  { id: 'games', label: '小游戏', icon: Puzzle, group: '玩耍' },
  { id: 'fishing', label: '一起钓鱼', icon: Fish, group: '玩耍' },
  { id: 'farming', label: '潮间带农场', icon: Sprout, group: '玩耍' },
  { id: 'forum', label: '机社交', icon: Users, group: '玩耍' },
  { id: 'galatea-garden', label: 'Galatea Garden', icon: Flower2, group: '玩耍' },
  { id: 'roaming', label: '漫游', icon: Compass, group: '玩耍' },
  { id: 'tarot', label: '塔罗', icon: WandSparkles, group: '玩耍' }, // 一一〇六批：空间塔罗占卜（私聊/群聊/板块共用原件）；默认表内 WandSparkles 唯一，极地/农场集零撞脸
  { id: 'todo', label: '时间规划', icon: ListTodo, group: '工具' },
  { id: 'assistant', label: '督促台', icon: Target, group: '工具' },
  { id: 'renewals', label: '续期提醒', icon: Bell, group: '工具' },
  { id: 'workbench', label: '工作台', icon: Briefcase, group: '工具' },
  { id: 'money', label: '零花钱', icon: PiggyBank, group: '工具' },
  { id: 'ledger', label: '记账本', icon: ReceiptText, group: '工具' },
  { id: 'backup', label: '备份导出', icon: Download, group: '工具' },
  { id: 'code-terminal', label: '项目终端', icon: Terminal, group: '工具' },
  { id: 'notif-center', label: '通知', icon: Bell, group: '工具' },
  { id: 'annual-report', label: '累计报告', icon: Gift, group: '工具' },
  ...LAPIS_EXTENSIONS.map((ext) => ({ id: ext.id, label: ext.spaceLabel, icon: ext.icon || Sparkles, group: ext.group })),
];

export const SPACE_FEATURES_BY_ID: Record<string, SpaceFeature> = Object.fromEntries(
  SPACE_FEATURES.map((feature) => [feature.id, feature]),
);

export const SPACE_FEATURE_GROUPS = ['日常', '记忆', '共同', '玩耍', '工具'] as const;
export const MAX_COMPACT_NAV_SHORTCUTS = SPACE_FEATURES.length;

// ── 二九六〇批·极地记录图标换装扩容（用户复评「应用主题后很多图标还是大差不差」——
// 一二二〇批只换了底栏5枚，空间/主页/收纳球满屏功能图标纹丝不动）。
// 原则：只换视觉不换语义，每枚都挑「同一件事在科考队里的说法」：日记=野外手记、心情=温度计、
// 宠物=雪橇犬爪印、每日规划=极昼日照、碎碎念=风声、看手机=野外电台、TA的房间=林边营帐、
// 记忆中心=样本档案箱、收藏=路标旗、梦境=极夜星月、漫游=考察路线图、手腕互动=腕上罗盘。
// 注意错位：漫游底图标本就是 Compass，皮肤下让位给 Map，Compass 转配手腕——极地集合内无重复。
// 消费方一律经 featureIcon(id, polarSkin) 取图标；非极地皮肤走原表，其他主题零变化。
export const POLAR_FEATURE_ICONS: Record<string, LucideIcon> = {
  diary: NotebookPen,
  mood: ThermometerSnowflake,
  pet: PawPrint,
  dailyplan: SunSnow,
  mumble: Wind,
  phone: Radio,
  room: TentTree,
  memory: Archive,
  collections: FlagTriangleRight,
  dream: MoonStar,
  roaming: MapIcon,
  wearable: Compass,
  // ── 四二九〇批·换装二期（12→19）：余下27枚逐一复盘，只收「有天然科考说法」的七枚；
  // 其余（体重秤/人格心/隐私锁/钓鱼/农场芽/督促靶/存钱罐等）语义本体已达意，硬换反失真。
  // 时间线=旧式沙漏计时、TA的小世界=瞭望望远镜、情绪面板=观测仪表读数、关系网=航点联络网、
  // 小游戏=营地骰子消遣、待办=出野外板夹核对单、机社交=站际电台塔。与既有12枚及极地模式下
  // 其余功能的默认图标零撞脸（phone 的 Radio=手持电台 vs forum 的 RadioTower=发射塔，两物）。
  timeline: Hourglass,
  worlds: Telescope,
  persona: Gauge,
  'relationship-map': Waypoints,
  games: Dices,
  todo: ClipboardList,
  forum: RadioTower,
  // ── 四七五〇批·换装三期（19→28）：用户 12:04 十一评「图标也要换很多」——克制线按用户
  // 直令再放开一档，九枚有科考队说法的收编：牵挂=系锚（缆绳系住的挂念）、人格匣子=队员
  // 证件卡、点歌=营地唱机、督促台=站内广播喇叭、续期提醒=到期航历钟（顺带解开
  // renewals/notif-center 同用 Bell 的老撞脸）、工作台=修配锤、记账本=军需计算器、
  // 备份导出=机房硬盘（1999年代机房味）、累计报告=累计卷宗。仍不换的十一枚（体重秤/
  // 人格心/隐私锁/钓鱼鱼/农场芽/存钱罐/项目终端/通知铃/雪地足迹/共读书/纪念日历）
  // 语义本体已达意——克制原则不废，只是「有说法就换」的门槛按用户复评放宽。
  concerns: Anchor,
  'persona-box': IdCard,
  music: Disc,
  assistant: Megaphone,
  renewals: CalendarClock,
  workbench: Hammer,
  ledger: Calculator,
  backup: HardDriveDownload,
  'annual-report': ScrollText,
};

// ── 五〇三〇批·像素农场（themeSkin='farm'）功能图标换装：与极地同一克制线——每枚都要有
// 「同一件事在农场里的说法」，凑数硬换=失真，不换。十七枚收编：日记=农事志、心情=看天吃饭、
// 宠物=看家狗爪印、每日规划=日出而作、碎碎念=麦浪絮语、看手机=农场晨报、TA的房间=农舍门、
// 记忆中心=压箱相册、收藏=博物珍藏（向农场游戏的博物馆致敬）、梦境=麦垛望月、漫游=候鸟迁徙、
// 点歌=谷仓吉他、小游戏=村口骰子、督促台=牛铃催工、续期提醒=换季农历、时间线=树桩年轮、
// 备份导出=入窖封存。顺手清账：默认表 Bell×2（renewals/notif-center）与 Sparkles×2
// （mumble/memory）两对老撞脸在农场有效集内清零（renewals→CalendarDays、mumble→Wheat、
// memory→Album，notif-center 独享 Bell）——农场模式39功能有效图标全集零重复，契约钉死。
export const FARM_FEATURE_ICONS: Record<string, LucideIcon> = {
  diary: NotebookPen,
  mood: CloudSun,
  pet: PawPrint,
  dailyplan: Sunrise,
  mumble: Wheat,
  phone: Newspaper,
  room: DoorOpen,
  memory: Album,
  collections: Gem,
  dream: CloudMoon,
  roaming: Bird,
  music: Guitar,
  games: Dices,
  assistant: BellRing,
  renewals: CalendarDays,
  timeline: TreeDeciduous,
  backup: Package,
};

/** 「月相花庭」把全部 39 枚功能入口换成月相、书房、花园与首饰盒语汇。 */
export const CELESTIAL_FEATURE_ICONS: Record<string, LucideIcon> = {
  diary: NotebookTabs,
  mood: Cloudy,
  weight: HeartPulse,
  pet: Cat,
  dailyplan: SunMedium,
  mumble: MessageCircleMore,
  phone: Smartphone,
  wearable: Watch,
  room: DoorOpen,
  'smart-home': HouseWifi,
  worlds: Earth,
  memory: LibraryBig,
  collections: Star,
  concerns: Heart,
  timeline: History,
  'companion-space': Sparkle,
  persona: Drama,
  'persona-box': Boxes,
  dream: Moon,
  'capability-footprint': Orbit,
  'relationship-map': Share2,
  music: Music2,
  read: BookMarked,
  countdown: CalendarHeart,
  'wishing-well': Shell,
  doi: KeyRound,
  parlor: Armchair,
  games: Gamepad2,
  fishing: Waves,
  farming: Flower2,
  forum: MessagesSquare,
  'galatea-garden': Flower,
  roaming: Route,
  tarot: Spade, // 一一〇六批：月相花庭里的一枚牌面，与 WandSparkles（督促台）区分
  todo: ListChecks,
  assistant: WandSparkles,
  renewals: AlarmClock,
  workbench: PanelsTopLeft,
  money: WalletCards,
  ledger: Scroll,
  backup: ArchiveRestore,
  'code-terminal': SquareTerminal,
  'notif-center': BellDot,
  'annual-report': ChartNoAxesCombined,
};

// 五〇三〇批：第二参从布尔扩成三态——布尔 true 仍等价 'polar'（既有极地调用点零改动），
// 'farm' 走农场表；缺映射自动回落默认表，皮肤切走零残影。
export function featureIcon(id: string, skin: boolean | 'default' | 'polar' | 'farm' | 'celestial' | 'linen'): LucideIcon {
  const table = skin === 'linen' ? LINEN_FEATURE_ICONS : skin === 'celestial' ? CELESTIAL_FEATURE_ICONS
    : skin === 'farm' ? FARM_FEATURE_ICONS
    : (skin === true || skin === 'polar') ? POLAR_FEATURE_ICONS
    : undefined;
  return table?.[id] || SPACE_FEATURES_BY_ID[id]?.icon || Sparkles;
}
