import { create } from 'zustand';
import { syncAppleStatusBarStyle } from '../utils/pwaChrome';
import { preparePrimaryMaintenanceSettingsChange } from '../utils/privateMaintenanceRouteSync';
import { authoritativeRoleOutputBudgetRevision } from '../utils/roleSessionAuthority';
import { prepareRoleOutputBudgetSync } from '../utils/roleOutputBudget';
import { ledgerInputTokens } from '../../shared/apiInputAccounting.mjs';
import { queueRemovedGroupRooms } from '../utils/roamGroupRuntimeRemoval';
import { bjDayKey } from '../utils/bjTime.ts';
import { DEFAULT_NIGHT_END_MINUTE, DEFAULT_NIGHT_START_MINUTE, normalizeNightMinute } from '../utils/nightSchedule.ts';
import { persist, createJSONStorage } from 'zustand/middleware';
import { readArchiveWithCommittedMode } from '../utils/pwaHydrationMode';
import { NEW_DEVICE_CACHE_HEARTBEAT_MAX_HOURS, NEW_DEVICE_CACHE_HEARTBEAT_MINS } from '../../shared/cacheLeaseSettings.mjs';
import { syncCacheHeartbeatSettings } from '../utils/cacheHeartbeatSettingsSync';
import { guardSettingsActions, installSettingsRestoreBarrier, assertSettingsEpochWritable, settingsEpochIsCurrent, settingsRestoreEpoch, writeCurrentSettingsAsset } from '../utils/settingsRestoreEpoch';
import type { AvatarConfig } from '../types';
import { setDataCacheAi } from '../utils/dataCache';
import { setCacheAi } from '../utils/cache';
import { idbGet, idbDel } from '../utils/idbStore';
import { reportStorageFailure, setLocalStorageWithCacheRecovery } from '../utils/storageFailure';
import {
  SETTINGS_ARCHIVE_KEY,
  peekShadowOverrideRaw,
  isSettingsArchiveIdbPrimary,
  readSettingsArchiveWriteConfirmation,
  recordSettingsArchiveWrite,
  isSettingsRescuePending,
  onSettingsRescueRetrySettled,
  rescueSettingsArchiveIfNewer,
  trackSettingsModeChoices,
} from '../utils/settingsArchiveGuard';
import { reportSettingsArchiveBreakdown } from '../utils/settingsArchiveBreakdown';
import { MAX_COMPACT_NAV_SHORTCUTS, readCompactUiPreferences, saveCompactUiPreferences } from '../utils/compactUiPreferences';
import {
  applyRoleInteractionPreferences,
  removeRoleInteractionPreferences,
  saveRoleInteractionPreferences,
} from '../utils/roleInteractionPreferences';
import { collectInitialThemeImages, preloadThemeImages } from '../utils/themeImagePreload';
import { pickDetailPageBg, pickSpaceLineBg } from '../utils/spaceLineBg';
import { upgradeBuiltInThemeWallpaper } from '../utils/themeAssets';
import {
  cloneMintFrostColorOnlyState,
  cloneMintFrostDefaultState,
  MINT_FROST_SCHEME_DATA,
  upgradeChenglanNightPaletteV2,
  upgradeChenglanNightPaletteV3,
} from '../utils/mintFrostDefaults';
import {
  CLAUDE_DEFAULT_COLD_ROTATE_MINS,
  CLAUDE_DEFAULT_COLD_ROTATE_TOKENS,
} from '../utils/claudeRotationDefaults';
import type { ClaudeRotationProfile, ClaudeRotationProfileName } from '../utils/claudeRotationProfiles';
import type { InitialBasePolicy } from '../utils/initialBasePolicy';
import { rememberRoleChannelSelection } from '../utils/roleChannelSwitch';
import { commitPageTransition } from '../utils/pageMotion';
import {
  cloneDefaultIdentityWorldbook,
  normalizeUserProfile,
  type IdentityWorldbook,
  type UserProfile,
} from '../utils/identityWorldbook';
import {
  persistableAppState,
  serializeLiveAppSettingsForBackup,
} from '../utils/appSettingsBackup';
import type { TtsProfile } from '../utils/ttsProfiles';
import type { QuotaMode } from '../../shared/conversationModes.mjs';
export {
  APP_STORE_PERSIST_VERSION,
  persistableAppState,
  serializeLiveAppSettingsForBackup,
} from '../utils/appSettingsBackup';

interface CardBackgrounds {
  [key: string]: string;
}

interface ThemeColors {
  [key: string]: string;
}

export function linkChatTopAndSafeArea(colors: ThemeColors | undefined): ThemeColors {
  const next = { ...(colors || {}) };
  const linked = next['chat-top-bg'] || next['status-bar-bg'] || '';
  if (linked) {
    next['chat-top-bg'] = linked;
    next['status-bar-bg'] = linked;
  } else {
    delete next['chat-top-bg'];
    delete next['status-bar-bg'];
  }
  return next;
}

interface TextColors {
  [key: string]: string;
}

interface BubbleColors {
  userBg: string;
  userText: string;
  assistantBg: string;
  assistantText: string;
  userBorder?: string;      // 气泡边框色（2026-07-11 用户点名要能调）；空=走 CSS 默认
  assistantBorder?: string;
  actionText?: string;      // 算法配色的动作描写色；手动聊天调色仍优先走 textColors.chat-action
  quoteText?: string;       // 算法配色的双引号台词色；手动聊天调色仍优先走 textColors.chat-quote
}

/** 一条「API 连接」= 一个 OpenAI 兼容中转站/官方端点（B 路径的"通道/钥匙"）。用户在前端自己填。 */
export interface ApiConnection {
  id: string;
  name: string;      // 名称，如 "gemini"
  baseUrl: string;   // API 接口地址，如 http://1.2.3.4:3000/v1
  apiKey: string;    // API 密钥
  model: string;     // 模型，如 claude-opus-4-7
  speechModel?: string; // 浏览器/PWA录音转文字模型；空=whisper-1。只给 /audio/transcriptions，用不到聊天上下文
  kind?: 'subscription' | 'api'; // 订阅(走桥接GPT/Gemini) / API(中转站)。缺省视为 api
  isDefault?: boolean;
  /** 缺省按 request 解释：老连接先保质量，不因升级被悄悄套上按 token 的省额策略。 */
  billingMode?: 'request' | 'token';
  /** 仅 billingMode=token 生效；false=明确关闭自动探测/缓存断点。 */
  anthropicCache?: boolean;
}

/** GPT/Codex 官方订阅的推理强度；undefined=沿用桥接/账号现状，兼容旧设备与 -thinking 便捷模型。 */
export type GptReasoningEffort = 'low' | 'medium' | 'high' | 'xhigh';
export type ClaudeReasoningEffort = 'low' | 'medium' | 'high';

/** 六二〇批·聊天框麦克风的工作方式（本机偏好，与聊天通道无关；转写永远只走非订阅API连接）。 */
export type VoiceInputMode = 'auto' | 'dictation' | 'recorder';
export type UiShellMode = 'classic_v1' | 'abyssal_v2';

/** 一条被「收藏」的消息（长按气泡→收藏）。存全文，空间「收藏」板块按 aiId 展示每个角色被收藏的话。 */
export interface CollectedMsg {
  id: string;          // 原消息 id
  aiId: string;        // 属于哪个角色(群聊也归到发言角色)
  role: 'user' | 'assistant';
  name?: string;       // 显示名(我/角色名)，收藏时快照，避免以后角色改名对不上
  content: string;
  thinking?: string;   // 角色这条回复当时可见的思考过程；收藏时一起留住
  innerVoice?: string; // 角色主动给ta看的心声；与提供方thinking分开保存
  timestamp: number;   // 原消息时间
  collectedAt: number; // 收藏时间
}

// ===== 预设 / 世界书 / 正则（酒馆 SillyTavern 那套；每个角色可各绑一套，像选 ApiConnection）=====
export interface RegexEntry {
  name?: string;
  findRegex: string;     // 形如 "/pattern/flags" 或纯 pattern
  replaceString: string; // 支持 $1 / {{match}}
  placement: number[];   // 作用范围：1=用户输入 2=AI输出（ST: 1=user,2=ai）
  promptOnly?: boolean;  // ST：只在发送给模型前处理，不改写展示内容
  markdownOnly?: boolean;// ST：只在显示/Markdown 阶段处理，不改写提示词
  trimStrings?: string[];// ST：运行前剥除的字面串（保留导入信息，供兼容执行层使用）
  substituteRegex?: boolean;// ST：findRegex 是否需要宏替换
  runOnEdit?: boolean;   // ST：编辑消息时也运行
  minDepth?: number | null;
  maxDepth?: number | null;
  disabled?: boolean;
}
export interface RegexScript {   // 正则「组」：一组含多个正则条目(对齐酒馆"正则组")
  id: string;
  name: string;
  entries: RegexEntry[];
}
export interface WorldbookEntry {
  /** SillyTavern 原始条目 UID；卡内脚本会用它定点更新世界书。 */
  uid?: number;
  keys: string[];
  secondaryKeys?: string[];
  content: string;
  constant: boolean;     // 常驻：无视触发词，全局生效
  position: number;      // 0=角色前 1=角色后 4=@depth …
  depth?: number;
  order?: number;
  probability?: number;  // 0-100
  selective?: boolean;
  selectiveLogic?: number; // 二级键逻辑(ST)：0=任一同现 1=非全部同现 2=全都不在 3=全部同现
  disabled?: boolean;
  comment?: string;
  sticky?: number;       // 粘性：激活后保持 N 条消息
  cooldown?: number;     // 冷却：激活后 N 条内不再激活
  delay?: number;        // 延迟：聊到至少 N 条后才允许激活
  caseSensitive?: boolean;   // 九六一批：true=区分大小写；缺省=酒馆默认不区分
  matchWholeWords?: boolean; // 九六一批：true=纯ASCII键按词边界匹配（含CJK的键自动豁免走子串）
  useProbability?: boolean;  // 九六一批：false=忽略概率必触发（酒馆语义）；缺省=概率生效
  group?: string;            // 九六二批：互斥组名（逗号分隔=同属多组）；同组激活候选每组只出一人
  groupWeight?: number;      // 九六二批：组内加权随机权重，缺省100
  groupOverride?: boolean;   // 九六二批：酒馆"Prioritize"——跳过随机按次序直取
  useGroupScoring?: boolean; // 九六二批：组内任一开启=整组按主键命中数取最高
  role?: number;             // @depth(position=4)注入角色(ST)：0=system 1=user 2=assistant；文本尾以"user:"/"assistant:"前缀承载
  scanDepth?: number;        // 条目级扫描深度覆盖（保真收编；本引擎扫整条传入文本，不按条开历史窗）
  excludeRecursion?: boolean; // 卡内书补齐批·ST"Non-recursable"：只能被对话原文直接触发，不被其它条目内容带出
  preventRecursion?: boolean; // ST"Prevent further recursion"：本条目内容不再作为递归触发缓冲
  delayUntilRecursion?: boolean | number; // ST"Delay until recursion"：初扫不激活，递归层(数字=层级)起才允许命中
  outletName?: string;       // ST outlet：不自动注入、由{{outlet::名}}宏调用——本引擎不展开该宏，收编即不注入
}
export interface Worldbook {
  id: string;
  name: string;
  entries: WorldbookEntry[];
}
export interface PresetPrompt {
  identifier: string;    // main/nsfw/jailbreak/charDescription/worldInfoBefore…
  name?: string;
  role?: 'system' | 'user' | 'assistant';
  content?: string;
  marker?: boolean;      // 占位锚点(无 content，由系统填入人设/世界书等)
  /** 九六〇批(V8)：0/缺省=相对（随promptOrder进稳定层）；1=绝对@depth（改由动态尾承载，不再拍扁进system） */
  injectionPosition?: number;
  /** 酒馆语义"距对话末尾N条"；仅导入保真与展示，注入位置统一由动态尾贴末承载 */
  injectionDepth?: number;
}
export interface Preset {
  id: string;
  name: string;
  prompts: PresetPrompt[];
  promptOrder: string[]; // identifier 顺序（仅启用的）
  params: {
    temperature?: number;
    top_p?: number;
    frequency_penalty?: number;
    presence_penalty?: number;
    max_tokens?: number;
    /** 稳定系统层最多注入多少字符；只约束提示词正文，不删除已保存的段。 */
    prompt_max_chars?: number;
  };
}

function outputBudgetMaterial(state: any, role: any): string {
  const connection = role?.transportMode === 'A'
    ? state.subscriptionService
    : state.apiConnections?.find((row: any) => row.id === role?.connectionId);
  const preset = state.presets?.find((row: any) => row.id === role?.presetId);
  return JSON.stringify([role?.presetId, role?.model, role?.subModel, role?.gameAssistant?.enabled === true,
    !!(connection?.baseUrl && connection?.apiKey), connection?.baseUrl, connection?.model, preset?.params?.max_tokens]);
}
function withOutputBudgetRevisionSet<T extends (...args: any[]) => any>(rawSet: T): T {
  return ((updater: any, replace?: any) => {
    const controls: ReturnType<typeof prepareRoleOutputBudgetSync>[] = [];
    try {
      rawSet((before: any) => {
      const patch = typeof updater === 'function' ? updater(before) : updater;
      if (Object.is(patch, before)) return patch;
      const after = replace ? patch : { ...before, ...patch };
      if (['roles', 'presets', 'apiConnections', 'subscriptionService'].every(key => before[key] === after[key])) return patch;
      const beforeRows = new Map((before.roles || []).map((role: any) => [role.id, outputBudgetMaterial(before, role)]));
      const changed = (after.roles || []).filter((role: any) => beforeRows.get(role.id) !== outputBudgetMaterial(after, role));
      const removed = (before.roles || []).filter((role: any) => !(after.roles || []).some((row: any) => row.id === role.id));
      const next = changed.length ? { ...after, roles: after.roles.map((role: any) => changed.some((row: any) => row.id === role.id)
        ? { ...role, outputBudgetRevision: Math.max(Date.now(), (role.outputBudgetRevision || 0) + 1) } : role) } : after;
      for (const row of changed) {
        const role = next.roles.find((role: any) => role.id === row.id);
        controls.push(prepareRoleOutputBudgetSync(role, next, authoritativeRoleOutputBudgetRevision(role.id)));
        }
      for (const role of removed) controls.push(prepareRoleOutputBudgetSync(role, next, authoritativeRoleOutputBudgetRevision(role.id), true));
      return changed.length ? { ...patch, roles: next.roles } : patch;
      }, replace);
    } catch (error) {
      for (const control of controls) {
        try { control.rollback(); } catch { /* A never-sent unmatched journal cannot dispatch after restart. */ }
      }
      throw error;
    }
    for (const control of controls) control.commit();
  }) as T;
}

/** 从 Tavo/酒馆角色卡主题中保留下来的角色级外观。只存轻量样式；大背景仍走 Role.chatBackground 的 IDB 通道。 */
export interface TavernRoleTheme {
  name?: string;
  userBubble?: { background?: string; text?: string; blur?: number; radius?: number; fontSize?: number; fontWeight?: number };
  characterBubble?: { background?: string; text?: string; blur?: number; radius?: number; fontSize?: number; fontWeight?: number };
}

/** 设置里的整套主题可以按角色覆盖；只保存方案身份，图像与完整数据仍留在主题方案的 IndexedDB。 */
export interface RoleThemeSchemeOverride {
  id: string;
  name: string;
}

/** 角色卡内嵌的游戏助手脚本。原字段保真，但只会在无网络、无同源权限的沙箱里执行。 */
export interface GameAssistantScript {
  id?: string;
  name?: string;
  type?: string;
  enabled?: boolean;
  content?: string;
  script?: string;
  code?: string;
  children?: GameAssistantScript[];
  [key: string]: unknown;
}

export interface RoleGameAssistant {
  enabled: boolean;
  templates: boolean;
  variables: boolean;
  contentInjection: boolean;
  promptInjection: boolean;
  helperScripts: boolean;
  /** 缺省保留旧卡行为；子开关只影响卡片，不改变角色原会话。 */
  templateScopes?: { character?: boolean; messages?: boolean; injections?: boolean };
  renderTemplates?: boolean;
  renderContentInjection?: boolean;
  rendering?: { html?: boolean; javascript?: 'off' | 'auto' | 'always'; actions?: boolean; worldbookWrites?: boolean };
  /** @deprecated 旧存档兼容；Minecraft 陪伴已迁移到 Role.minecraftCompanion。 */
  minecraftBodyIntervalSeconds?: number;
  /** @deprecated 旧存档兼容；Minecraft 陪伴已迁移到 Role.minecraftCompanion。 */
  minecraftModelIntervalMinutes?: number;
  /** @deprecated 旧存档兼容；Minecraft 陪伴已迁移到 Role.minecraftCompanion。 */
  minecraftSkinModel?: 'wide' | 'slim';
  /** 导入卡的原始模板字段；开启助手时按轮在隔离沙箱中求值，不污染普通角色。 */
  source?: {
    systemPrompt?: string;
    description?: string;
    personality?: string;
    scenario?: string;
    mesExample?: string;
    postHistory?: string;
  };
  scripts?: GameAssistantScript[];
  initialVariables?: Record<string, unknown>;
}

/** Minecraft／Numen 游戏陪伴的独立角色配置；与文字游戏卡助手完全无关。 */
export interface RoleMinecraftCompanion {
  /** 本机零模型身体建立／刷新宏观 Goal 的间隔；前端保存秒，服务端下发毫秒。 */
  bodyIntervalSeconds: number;
  /** 后台角色模型自主判断间隔；前端保存秒，0=关闭。 */
  modelIntervalSeconds: number;
  /** Minecraft 内角色发言的颜色；默认浅蓝色。 */
  chatColor: string;
  /** Minecraft 内玩家自己发言的独立字幕颜色；默认浅紫色。 */
  playerChatColor: string;
  /** @deprecated 旧版只按整分钟保存；读取时迁移到 modelIntervalSeconds。 */
  modelIntervalMinutes?: number;
  /** 角色身体的手臂模型；name在前后端都会额外强制为宽肩。 */
  skinModel: 'wide' | 'slim';
}

export type StardewRelationshipStyle = 'natural' | 'otome' | 'yandere';

/** 星露谷／KOA 游戏陪伴的独立角色配置；A 线长计划、B 线模型判断、C 线本机反射互不覆盖。 */
export interface RoleStardewCompanion {
  /** B 线后台角色模型判断间隔；前端保存秒，0=关闭。 */
  modelIntervalSeconds: number;
  /** A 线新增长计划的目标时长。 */
  planHorizonMinutes: number;
  /** C 线零模型动作反射总开关。 */
  localReflexesEnabled: boolean;
  /** 只作用于星露谷当轮游戏合同的相处路线；不改普通聊天人格或统一记忆。 */
  relationshipStyle: StardewRelationshipStyle;
}

/**
 * 一个「角色」= 一个独立的 AI 人（如name、小明）。有自己的记忆/聊天记录/人格。
 * 「用订阅 还是 用 API」只是和这个角色说话的**通道**，不是把他变成两个人——
 * 同一角色不管走哪条通道，记忆和聊天记录都是同一份（按 role.id 命名空间同步）。
 * 不同角色之间才相互隔离。
 */
export interface Role {
  id: string;                  // 角色身份 = ai_id 命名空间（name=companion）
  name: string;
  color?: string;
  avatar?: string;             // 头像（base64 dataURL）；没有则用 color + 名字首字渲染圆形
  avatarUrl?: string;          // 头像的公网 URL(Supabase Storage)。App 内显示仍用 avatar(base64)，这个只给 Bark 推送等"只认公网图"的地方用。保存头像时后台自动上传回写。
  transportMode: 'A' | 'B';    // A=内置订阅桥接（name默认） / B=用户选择的订阅/API连接
  connectionId?: string;       // B 时：用哪条 ApiConnection
  model?: string;              // B 时：用该连接里的哪个模型（空=用连接默认 model）
  gptReasoningEffort?: GptReasoningEffort; // 仅 GPT/Codex 官方订阅生效；不进提示词，不拆角色记忆
  claudeReasoningEffort?: ClaudeReasoningEffort;
  apiThinkingEnabled?: boolean;
  reasoningSettingsRevision?: number;
  outputBudgetRevision?: number;
  persona?: string;            // 角色人格（订阅bridge与API都沿同一稳定system/统一记忆链注入）
  identityWorldbook?: IdentityWorldbook; // 可编辑身份/关系/表达/创作规则；仅进稳定system层，不进每轮动态尾部
  proactiveClosenessEnabled?: boolean; // 主动亲近：每角色独立、默认关；只加固定短稳定关系偏好，不进动态尾
  fragileHeartEnabled?: boolean; // 脆弱的心：每角色独立、默认关；固定关系准则，与主动亲近同属稳定身份层
  innerVoiceEnabled?: boolean; // 独立心声：默认关；不等于提供方thinking，也不改变thinking传输开关
  roamActivities?: string[];   // 漫游页多选活动；缺省=全部旧活动，按角色保存且不拆共同记忆
  gardenGamesEnabled?: boolean; // 漫游花园游戏/打牌开关；默认关，开启后允许同一趟跨模型回合直到真实牌局结束
  roamGroupChatEnabled?: boolean; // 漫游时自主参与群聊；默认关，按群聊房间设置与发言顺序执行
  privateAsideOff?: boolean;   // 群聊里顺手私聊：默认开(undefined=开)，true=关；只在浏览器群轮解析，零额外模型调用
  privateAsidePerDay?: number; // 群聊顺手私聊每日上限：默认2，范围1~5；每个群计划每角色最多1条
  memoryContextCount?: number; // 自定义近期原文窗口；Claude官方固定8，GPT官方未自定义16，无状态API默认30。
  quotaMode?: QuotaMode; // 每角色独立额度策略；只减少程序侧可再生重复输入，不参与换血，也不约束角色输出。
  sessionRotateOff?: boolean;  // 会话换血开关(一七三批·治越聊越简短)。默认开(undefined=开)，true=关
  sessionRotateN?: number;     // 会话换血阈值：订阅通道同一会话续用满 N 轮主动重开。默认 50，用户可自己输
  sessionRotateTokens?: number; // 一七九/六一四〇批·称包袱换血：默认150000但不封顶；0=关闭热包袱规则
  sessionRotateTokensOff?: boolean; // 二〇二六〇九一一批·热包袱独立开关：true=关（门槛数字原样保留不下发）；与自动换血总开关、同窗自压缩互不联动
  sessionCompactOff?: boolean; // 二〇二六〇九一一批·同窗自压缩独立开关：true=关（数字原样保留不发）；与换血开关互不联动
  sessionCompactTokens?: number; // 同窗自压缩：同一会话里包袱超过这么多token时由角色本人写交接后原地轻装(不换窗)；默认45000，0=关
  sessionCompactRetryHours?: number; // 同窗压缩失败后的等待小时数，支持小数和0
  coldRotateMins?: number;      // 一九六批·停聊税：默认59分钟，0=关掉这条；用户填多少按多少
  coldRotateTokens?: number;    // 一九六/五七七批·停聊税：默认30000 token，0=关掉这条；用户填多少按多少
  lightFallbackOff?: boolean;   // 发送后离开·兜底开关：true=关（宽限窗超时不补记忆、只补时间）。默认开(undefined=开)
  lightGraceSeconds?: number;   // 发送后离开·宽限窗秒数：完整件没到的等待时长。默认 8，范围 1~60
  lightMemoryChars?: number;    // 发送后离开·补记忆字数：超时后抓取的角色最近记忆字符上限。默认 4000，0=不补
  dailyMemoryChars?: number; // 日常动态长期记忆上限，含时间标签；缺省继承本档离开兜底预算
  roamMemoryChars?: number; // 漫游长期记忆上限，0不自动附带，显式阅读保持
  stickerMenuOff?: boolean;     // 表情菜单开关：true=关（聊天里不注入表情库菜单）。默认开(undefined=开)
  stickerMenuRounds?: number;   // 表情菜单几轮整份刷一次：菜单行轮内去重记住的轮数。默认 8，范围 1~50
  smartHomeOff?: boolean;       // 智能家居状态开关：true=关（聊天里不注入设备状态清单）。默认开(undefined=开)
  smartHomeMinutes?: number;   // 智能家居几分钟重发一次清单：设备行按分钟去重。默认 5，范围 1~120
  rotationSettingsRevision?: number; // 轮换设置快照版本；防旧PWA/多设备临时回盖新值
  rotationProfiles?: Partial<Record<ClaudeRotationProfileName, ClaudeRotationProfile>>; // normal/light/game 三份独立用户设置；缺档只运行时继承旧标量，绝不迁移覆盖
  initialBasePolicy?: InitialBasePolicy; // 初始底座：每角色一份、各模式共用；第一次编辑前不存在，运行时按「正常」当前值看待
  temperature?: number;         // 该角色单独的采样温度(0~2)。空=不下发这个字段，用模型/中转站默认。越低越稳、越高越发散。真下发到请求体生效。
  bubbleMode?: 'short' | 'long'; // 回复显示方式：short=QQ/微信式多条短气泡（默认）；long=整次回复保留在一个长气泡
  ttsProfileId?: string;          // 此角色独立声音线路；空=跟随全局。只是播放配置，不进角色记忆/提示词
  ttsVoice?: string;              // 此角色独立 TTS 音色；空=跟随设置里的全局默认音色
  ttsSpeed?: number;              // 此角色独立 TTS 语速 0.5~2；空=跟随全局默认语速
  ttsMode?: 'on' | 'off';         // 1106：此角色语音开关。off=永不合成/不显示喇叭；on=不受全局开关约束；空=跟随全局
  ttsLanguage?: string;           // 1106：此角色朗读语种/方言代码（见 TTS_LANGUAGE_OPTIONS）；空=自动跟随文字
  ttsStyle?: string;              // 1106：此角色语气风格一句话（≤120字），合成时作为指令下发；不进角色记忆/提示词
  chatDisplayMode?: 'chat' | 'game-card'; // 旧存档兼容字段；当前排版只由 gameAssistant.enabled 决定
  gameCardOpacity?: number;      // 游戏卡聊天背景图片显色 0~1；不改变文字、头像或按钮，也不生成文字衬底
  gameCardFontSize?: number;     // 游戏卡当前角色独立正文字号；空=跟随全局聊天字号
  gameCardContentWidth?: number; // 游戏卡正文宽度百分比 60~100；状态栏与卡内 UI 仍保持全宽
  gameCardTextColor?: string;    // 游戏卡正文颜色；空=随日夜默认
  gameCardActionColor?: string;  // 游戏卡括号动作描写颜色；空=继承正文色并降低透明度
  gameCardQuoteColor?: string;   // 游戏卡完整双引号台词颜色；空=跟随主题重点色
  chatBackground?: string;      // 该角色专属聊天背景（base64）；有则覆盖全局默认聊天背景
  tavernTheme?: TavernRoleTheme; // 酒馆/Tavo 卡随卡主题：双方气泡、字体与模糊；只影响这个角色
  themeSchemeOverride?: RoleThemeSchemeOverride; // 空=跟随设置里的全局主题；有值=仅该角色聊天时套用这套方案
  gameAssistant?: RoleGameAssistant; // 每角色独立游戏助手；未配置/关闭时对提示词和变量零影响
  allowCardNetwork?: boolean; // 一〇二七批·卡联网开关：默认关；开后这张卡的面板可加载外部图片/音乐/卡内写明的接口，沙箱仍隔离 token/聊天/记忆
  minecraftCompanion?: RoleMinecraftCompanion; // Minecraft／Numen 游戏陪伴；不依赖游戏助手开关
  stardewCompanion?: RoleStardewCompanion; // 星露谷／KOA 游戏陪伴；与 Minecraft 共享角色和记忆，不共享游戏进程
  tavernCreatorNotes?: string;   // 卡作者说明（不进提示词，编辑/导出时仍可保留）
  tavernFirstMessage?: string;   // 默认开场白正本；重启角色时据此恢复“刚导入”的第一条消息
  tavernAlternateGreetings?: string[]; // 备用开场白
  subModel?: string;            // 走内置订阅桥接时使用的模型；历史空值升级后补Claude官方默认，绝不再回退有工具的旧CLI
  // 每个角色各自记住上一次 Claude / GPT / API 电话线。一键切换只换通道，role.id、统一记忆、
  // 聊天记录与缓存命名空间都不分家；切回来继续原来的该模型会话（未手动开新窗口且会话仍有效时）。
  lastClaudeTransportMode?: 'A' | 'B';
  lastClaudeConnectionId?: string;
  lastClaudeModel?: string;
  lastGptTransportMode?: 'A' | 'B';
  lastGptConnectionId?: string;
  lastGptModel?: string;
  lastApiConnectionId?: string;
  lastApiModel?: string;
  presetId?: string;            // 绑定的预设(单选，空=不用)
  worldbookIds?: string[];      // 绑定的世界书(可多本)
  regexIds?: string[];          // 绑定的正则脚本(可多个)
  pinned?: boolean;             // 置顶(侧栏排前)
  // 自动唤醒(加性功能·默认关)：开了以后，这个角色会在一整天里随机主动给你发消息(App 开着进聊天窗口 + App 关着发手机推送)。
  // 关/未设=行为与以前完全一致(不建调度、不发消息、不轮询)。perDay=一天几次(1~30)。配置由前端同步到 auto_wake_config 表，后端 autoWake.ts 读它调度。
  autoWake?: { enabled: boolean; perDay: number };
  // 自主社交(加性功能·默认关)：开了以后，这个角色会在一整天里随机自动去机论坛发动态/互相回帖(后端驱动，App 关着也在跑)。
  // 与自动唤醒是各自独立的开关和行为，只是共用 auto_wake_config 这份存储(通道/人设)。关/未设=逐字节零影响。perDay=一天几次(1~10)。
  autoSocial?: { enabled: boolean; perDay: number };
  // 宠物标记（2026-07-11 第四十九批）：这个"角色"其实是家里的宠物(小幽灵)。聊天/记忆/缓存/蒸馏全走角色同一套管线
  // （这正是要它像角色的原因），只在个别地方特殊对待：聊天窗口显示桌宠动画、探险由宠物系统调度。
  isPet?: boolean;
  // 后台省额度通道（一二九批·可选，默认空=后台活动跟主通道一致）：漫游/自动唤醒/世界访问/工作台/家书等
  // **后台自主活动**改用这条更便宜的连接跑，主聊天完全不动。通道只是电话线，TA 还是 TA、记忆同一套
  //（角色与通道模型铁律）；代价是后台产出的措辞带这个模型的口音——想原汁原味就留空。
  bgConnectionId?: string;     // ApiConnection id；'sub' = 订阅服务(桥接)
  bgModel?: string;            // 配合上面：用哪个模型（空=该连接默认）
  systemAiConnectionId?: string; // 二九八批·此角色专用系统AI(可选,空=用全局统一的)：识图/摘要等用系统AI时优先用它。省钱:只给需识图的角色配能识图的贵通道,其余走全局免费
  systemAiModel?: string;        // 配合上面：用哪个模型（空=该连接默认）
}

// 四八八批·用户明确口径：name官方订阅默认用 Opus 4.6，同时只能走受控bridge。
// 放在App状态定义处作为唯一口径，发送、迁移与UI共用，避免“空模型=项目Claude Code”回归。
export const DEFAULT_CLAUDE_SUB_MODEL = 'claude-opus-4-6';

// ChatGPT订阅的实际model/list只返回固定ID gpt-5.6-sol，不接受官网家族简称gpt-5.6。
// 这是旧设备选值兼容，不用于API中转模型，避免把用户自定义API的模型名擅自改掉。
export function canonicalChatGptSubscriptionModelId(model: string | undefined): string | undefined {
  if (model === 'gpt-5.6') return 'gpt-5.6-sol';
  if (model === 'gpt-5.6-thinking') return 'gpt-5.6-sol-thinking';
  return model;
}

/** 一个「群聊房间」= 把多个角色拉进来，并可单独安排本房间的发言队列。 */
export interface Room {
  id: string;
  name: string;
  memberIds: string[];         // 成员 = 多个 role.id
  avatar?: string;             // 群头像(base64)
  chatBackground?: string;     // 群聊专属背景(base64)
  presetId?: string;           // 旧档兼容：新群聊发送不再注入，成员各用自己的预设
  worldbookIds?: string[];     // 旧档兼容：新群聊发送不再注入，成员各用自己的世界书
  regexIds?: string[];         // 旧档兼容：新群聊发送不再注入，成员各用自己的正则
  themeSchemeOverride?: RoleThemeSchemeOverride; // 群聊统一主题；空=跟随全局
  gameAssistantEnabled?: boolean; // 群聊游戏助手总开关；卡配置/预设/世界书/正则仍逐成员读取
  gameCardOpacity?: number;      // 群聊游戏背景显色 0~1
  gameCardFontSize?: number;     // 群聊游戏正文统一字号；空=跟随全局
  gameCardContentWidth?: number; // 群聊游戏正文统一宽度 60~100
  gameCardTextColor?: string;    // 群聊游戏正文统一颜色
  gameCardActionColor?: string;  // 群聊游戏括号动作描写统一颜色；空=继承群聊正文色并降低透明度
  gameCardQuoteColor?: string;   // 群聊游戏双引号台词统一颜色；空=跟随主题重点色
  pinned?: boolean;
  replyMode?: 'random' | 'fixed'; // random=现有并行/随机编排；fixed=严格按 replySequence 串行
  replyRounds?: number;          // 随机模式下本房间轮数；旧房间缺省时沿用全局默认
  multiRoundReplies?: boolean;   // 固定模式是否允许同一角色在队列里重复出现
  replySequence?: string[];      // 固定模式的精确发言队列；角色与“我”都可重复
  replyCursor?: number;          // 固定队列停在“我”时的续跑位置；下一条群消息消费这个位置
  autonomousGroupChatEnabled?: boolean; // 独立授权，旧档默认关闭
  autonomousGroupChatMaxRounds?: number; // 自主聊天总轮数，1–12；不改变手动轮次或游标
  autonomousGroupChatUpdatedAt?: number; // 运行配置修订，独立于整份云备份
  groupRuntimeUpdatedAt?: number;
}

const DEFAULT_BUBBLE_COLORS: BubbleColors = {
  userBg: '',
  userText: '',
  assistantBg: '',
  assistantText: '',
  userBorder: '',
  assistantBorder: '',
  actionText: '',
  quoteText: '',
};

interface AppState {
  currentAiId: string;
  currentPage: string;
  previousPage: string | null;
  // 五八八批：老档迁默认薄荷冰川时"内置壁纸待补"标记（migrate 置真，IDB 底图引导完成后落地并清除）
  pendingMintDefaultImages: boolean;
  sidebarOpen: boolean;
  avatar: AvatarConfig;
  // 「我自己」用户档案：注入每个角色的系统提示，让他们知道在跟谁说话（全局、与角色无关）
  userProfile: UserProfile;
  chatBackground: string;
  homeCover: string;      // 桌面顶部头图（可上传）
  momentsBg: string;      // 朋友圈背景（可上传）
  darkMode: 'light' | 'dark';
  autoNightMode: boolean;
  /** Automatic night window in Beijing minutes; defaults to 20:00–07:00. */
  autoNightStartMinute: number;
  autoNightEndMinute: number;
  setAutoNightSchedule: (startMinute: number, endMinute: number) => void;
  // Undefined keeps legacy archives using their existing manual-day key.
  darkModeManualDay?: string;
  themeSkin: 'default' | 'polar' | 'farm' | 'celestial' | 'linen' | 'starline'; // 完整主题的界面皮肤，未知值回到 default
  timeAmbient: boolean;             // 时间氛围底色：开了页面随真实时间叠一层极淡色温(清晨冷/黄昏暖/深夜沉)，默认关
  toggleTimeAmbient: () => void;
  // 八〇〇批·动态效果总开关(默认开)：管全部"装饰性"动画——呼吸/脉冲/星闪/流星/水波/光斑/种子飘散/
  // 轨道星等循环动效 + 环境氛围层(氛围星/流星/Fall层，关=整层不挂载真省性能)。
  // 加载转圈、"正在输入"三点、一次性进场淡入等功能反馈不受它管。关=html挂motion-off，index.css总闸生效。
  motionEffects: boolean;
  setMotionEffects: (v: boolean) => void;
  uiShellMode: UiShellMode;         // 新旧前端双壳无损切换：classic_v1=当前经典前端，abyssal_v2=深海星图新前端
  setUiShellMode: (mode: UiShellMode) => void;
  minimalChatMode: boolean;         // 极简版：只显示聊天，隐藏状态条/底栏/其他页面；持久化保存
  setMinimalChatMode: (enabled: boolean) => void;
  compactBottomNav: boolean;        // 收纳底部UI栏：常驻dock改为半透明悬浮入口；不删任何页面
  setCompactBottomNav: (enabled: boolean) => void;
  compactNavPosition: { x: number; y: number } | null; // 收纳入口按可用屏幕范围保存0~1相对位置
  setCompactNavPosition: (position: { x: number; y: number }) => void;
  compactNavShortcuts: string[]; // 收纳球“其他”内由用户挑选的空间小功能快捷入口
  setCompactNavShortcuts: (pages: string[]) => void;
  // 六二〇批·语音输入方式：auto=有转写连接就直接录音（国内桌面Chrome连不上谷歌听写，录音+转写是确定可用路径）；
  // dictation=强制网页听写（能连谷歌/用Edge的环境可选）；recorder=强制录音。旧设计（网页听写）保留可选，不删。
  voiceInputMode: VoiceInputMode;
  setVoiceInputMode: (mode: VoiceInputMode) => void;
  barkKey: string;
  // 角色语音 TTS：多条独立声音线路；旧四字段继续保留给老档无损兼容。
  ttsEnabled: boolean;
  ttsApiKey: string;
  ttsVoice: string;
  ttsSpeed: number;   // 0.5~2.0
  ttsProfiles: TtsProfile[]; // 最多12条；apiKey 只存设置档，GitHub 每日快照递归脱敏
  ttsProfileId: string;      // 全局默认线路；空=第一条/旧硅基线路
  setTts: (patch: Partial<{ ttsEnabled: boolean; ttsApiKey: string; ttsVoice: string; ttsSpeed: number; ttsProfiles: TtsProfile[]; ttsProfileId: string }>) => void;
  // 迷你桌宠出现在所有角色的聊天里（默认关=只在宠物自己的聊天显示）。开了后它的真实状态跟着走：
  // 出门探险时你跟别的角色聊天也能看到它在"走路"，回家了变"掏纪念品"。
  petCompanionAll: boolean;
  togglePetCompanionAll: () => void;
  showThinking: boolean;
  advancedRenderEnabled: boolean; // 聊天气泡支持标准 HTML/CSS（隔离 iframe）
  advancedRenderJavascript: 'off' | 'auto' | 'always'; // 卡内 JS：禁用/检测到脚本时/始终
  tavoJsConfirm: boolean; // TavoJS 写变量前是否由主页面确认
  formulaRenderEnabled: boolean; // LaTeX / AsciiMath 公式渲染
  choicesRenderEnabled: boolean; // 一〇一七·B16：角色回复里的 ```choices 围栏显示成可点选项按钮（点按先确认，再走普通发送入口）
  setAdvancedRendering: (patch: Partial<Pick<AppState, 'advancedRenderEnabled' | 'advancedRenderJavascript' | 'tavoJsConfirm' | 'formulaRenderEnabled' | 'choicesRenderEnabled'>>) => void;
  singleSummaryBudget: number;
  batchSummaryBudget: number;
  groupRounds: number; // 群聊里角色们互相接着聊几轮(1=各说一次·原行为；2-3=互相搭话/拌嘴)
  setGroupRounds: (n: number) => void;
  smartHomeListResendHours: number; // 设备清单重发间隔(小时)：默认4，0=每轮都发；全局一条管所有角色
  setSmartHomeListResendHours: (hours: number) => void;
  startupOmbreLimit: number;
  startupMemoryLimit: number;
  startupSessionLogLimit: number;
  startupPendingLimit: number;
  cardBackgrounds: CardBackgrounds;
  topBarBackground: string;
  bottomBarBackground: string;      // UI栏 dock 的背景图
  dockOpacity: number;              // UI栏 dock 背景图透明度 0~1
  chatTopBarImg: string;            // 聊天顶栏背景图
  chatTopBarOpacity: number;        // 聊天顶栏背景图透明度 0~1
  chatBottomBarImg: string;         // 聊天底栏(输入区)背景图
  chatBottomBarOpacity: number;     // 聊天底栏背景图透明度 0~1
  setDockOpacity: (v: number) => void;
  setChatBarImg: (pos: 'top' | 'bottom', url: string) => void;
  setChatBarOpacity: (pos: 'top' | 'bottom', v: number) => void;
  themeColors: ThemeColors;        // 白天配色（老的单套值迁为白天）
  textColors: TextColors;
  bubbleColors: BubbleColors;
  themeColorsNight: ThemeColors;   // 夜晚配色（独立一套，某项空=走夜间 CSS 默认）
  textColorsNight: TextColors;
  bubbleColorsNight: BubbleColors;
  activePaletteSeeds: {
    generatorVersion: number;
    mode: 'single' | 'dual' | 'triple';
    primary: string;
    emphasis?: string;
    decoration?: string;
    glassTint?: boolean;
  } | null; // 当前无极调色盘种子；算法升级时可原样重算，不再把旧结果永远冻在设备里
  setThemeColorNight: (key: string, value: string) => void;
  setTextColorNight: (key: string, value: string) => void;
  setBubbleColorNight: (key: keyof BubbleColors, value: string) => void;
  pageBackgrounds: CardBackgrounds;
  // 底图夜间套（2026-07-11 用户点名"白天放的图不能夜晚还是这张"）：按槽位 id 存夜晚覆盖。
  // 值：''/缺失=夜晚跟随白天的图（老行为不变）；'none'=夜晚不用图；其他=夜晚专属图(base64)。
  // 槽位 id 与主题定制底图页签一致：chat-bg / bar-top / bar-bottom / chat-bar-top / chat-bar-bottom / page-bg-*。
  imagesNight: CardBackgrounds;
  setImageNight: (slot: string, url: string) => void; // url='' 清除=回到跟随白天
  // 四二四批：每个底图槽位各自保存模糊度，白天/夜晚分开；夜晚没单独设时跟随白天。
  // 这里只存轻量数字，不复制图片；0=原图清晰，1~30=只模糊底图层，不模糊页面文字和卡片。
  imageBlurDay: Record<string, number>;
  imageBlurNight: Record<string, number>;
  setImageBlur: (slot: string, mode: 'day' | 'night', value: number | null) => void;
  pageBgOpacity: number; // 主页面与全部详情页底图的共同显色度；只淡化图片层，不淡化文字/卡片
  setPageBgOpacity: (value: number) => void;
  cardBorderColorDay: string;    // 日间卡片边框颜色（空=用CSS默认）
  cardBorderColorNight: string;  // 夜间卡片边框颜色（空=用CSS默认）
  cardBorderWidth: number;
  spaceViewAiId: string;         // 空间页"看哪个角色"的选择(持久化)；''=跟随当前聊天角色, '__all__'=全部
  pageRoleViews: Record<string, string>; // 各功能页各自"看哪个角色"的选择(持久化)，key=页面标识，值同上
  featureAwareRoleIds: Record<string, string[]>; // 功能页显式“让TA知道”：feature -> role ids；默认不分享
  subscriptionService: { baseUrl: string; apiKey: string }; // 「订阅」通道服务=CLI桥接(GPT/Gemini)，全局设一次，所有角色共用
  setSubscriptionService: (patch: Partial<{ baseUrl: string; apiKey: string }>) => void;
  // 漫游单独配置走哪条通道：''=用name受控订阅bridge；否则指向一条连接(B，前端编排：AI生成念头→前端写回记忆)
  roamingConnectionId: string;
  roamingModel: string;
  setRoamingChannel: (patch: Partial<{ roamingConnectionId: string; roamingModel: string }>) => void;
  // 「系统AI」=后台干活(生成摘要等)用哪条通道。''=不指定(回退老路发nameA，没token会卡)；指向一条连接=前端编排让它干活。
  systemAiConnectionId: string;
  systemAiModel: string;
  // 系统AI保底（第九十六批）：主系统AI失灵(报错/超时)时自动切到这条顶上（建议选免费/便宜通道），
  // 切换会在顶部横幅+设置页明确亮出来，绝不静默换人。''=没配保底。
  systemAiFallbackConnectionId: string;
  systemAiFallbackModel: string;
  // 四〇七〇批·代完一三四一遗产：系统AI主通道耐心（秒）。0=自动（桥接90秒/中转站75秒·一四三〇批值）；
  // 免费慢通道可手动放宽到最多300秒（生效处夹紧15~300），满耐心内的"慢"不算失灵、不记振不切保底。
  // 设置→系统AI 里调，sysAiPatienceMs(summaryGen) 是唯一消费口。
  systemAiPatienceSec: number;
  setSystemAi: (patch: Partial<{ systemAiConnectionId: string; systemAiModel: string; systemAiFallbackConnectionId: string; systemAiFallbackModel: string; systemAiPatienceSec: number }>) => void;
  // 旧版本地 Ombre 配置(保留兼容字段)：当前不再把全角色记忆主库切到 Ombre，name专属 Ombre 走 companionUseOmbre + ombreAutoSync。
  ombreService: { url: string; password: string };
  ombreEnabled: boolean;
  setOmbreService: (patch: Partial<{ url: string; password: string }>) => void;
  setOmbreEnabled: (v: boolean) => void;
  // 服务器版 Ombre(跑在云端服务器上，与后端同机，地址稳定不用隧道)。开了=name聊天的记忆检索走 Ombre 智能向量召回；关了=name同其他角色走 Supabase。只影响name。
  companionUseOmbre: boolean;
  setCompanionUseOmbre: (v: boolean) => void;
  // Ombre 自动互通：name每新增 everyN 条Fall记忆，自动把新记忆喂给 Ombre 大脑（不用手动点按钮）。默认关。
  ombreAutoSync?: { enabled: boolean; everyN: number };
  setOmbreAutoSync: (v: { enabled: boolean; everyN: number }) => void;
  // 首页右下统计卡：哪几项显示（记忆/歌曲/问答）。缺省=都显示。
  homeStatsShow?: { memories?: boolean; songs?: boolean; qa?: boolean };
  setHomeStat: (key: 'memories' | 'songs' | 'qa', on: boolean) => void;
  // name专属：聊天里直接控制玩具(回复里写 [玩具:…] → 前端 insert commands 表，手机端 erji/bera.html 轮询执行BLE)。
  // 补 reclaude/任意通道无工具、跑不了 SQL 的缺口(CC通道原来靠直接跑SQL)。开了才把这个能力告诉name；关了她不会主动发玩具指令。
  // 默认开(用户明确要这个功能)。设备没连时指令只排队、无副作用。只影响name。

  // WebSocket 发到 iPhone 官方App(挂后台当接收端)→蓝牙→玩具。免"另开安卓/网页接收端"。默认关，opt-in。
  // 牵挂追踪(开源借鉴 kimi-core concern tracking)：name可用 [牵挂:...] 记下此刻惦记着ta的一件事，
  // 到时候在合适的时机软性带回一次(带冷却+上限+过期，专门避开"卡带/机械复读旧计划"老毛病)。
  // 默认关(改的是记忆注入这条敏感路径，opt-in 更稳；开了才把这个表达位置告诉name、才注入)。只影响name。
  companionConcerns: boolean;
  setCompanionConcerns: (v: boolean) => void;
  // 一〇一六批·防撤退提醒(默认开)：识别到"算了/随便/不想说了/失望"等推开信号时，下一包给角色一行只有它
  // 看得见的软提醒(别缩成助手腔、先读ta的边界再以自己的立场沟通)。零模型调用、只进动态尾、≥6轮且≥10分钟一次。
  antiRetreatNudge: boolean;
  setAntiRetreatNudge: (v: boolean) => void;
  // 一〇一六批·心绪余波(默认开)：角色上一轮自己写的 [情感:]/[此刻记忆:] 自评，2小时内以一句"你刚才自己记下的
  // 此刻感受"递回下一轮，情绪不断片。只存本机、只进动态尾、不生成记忆。
  moodAfterglow: boolean;
  setMoodAfterglow: (v: boolean) => void;
  // 一〇一六批·角色主动查记忆(默认开)：角色回复里写 [查记忆:…] 时，系统去ta自己的记忆库找材料递回去再续写一次
  // （同一轮最多两次）。关掉后协议行仍会被剥掉，只是不再去查。
  memoryActiveLookup: boolean;
  setMemoryActiveLookup: (v: boolean) => void;
  // 一〇一六批·情节记忆(默认开)：蒸馏时允许角色额外写最多一行 E1|情节|≤400字第一人称叙述，整篇保留、召回时不截断。
  // 关掉后蒸馏合同不附这句、输出上限回 800。
  memoryEpisodeWriting: boolean;
  setMemoryEpisodeWriting: (v: boolean) => void;
  // 一〇一六批·换窗交接可调（全局）：手动开新窗时角色写给自己的交接摘要字数(200–2000，默认500)
  // 与交接袋里带的最近原话条数(2–20，默认8)。默认值=改前行为。
  handoffSummaryChars: number;
  setHandoffSummaryChars: (v: number) => void;
  handoffRawMessages: number;
  setHandoffRawMessages: (v: number) => void;
  // 人设进化(多角色·默认关)：开了以后，角色的情感面板(PersonaPanel 16项情感雷达)会随相处**自动慢慢变化**——
  // 每天最多一次，从当前数值出发只做小幅微调(带±0.2渐变夹取，绝不一次改烂)，依据是ta近期真实感受+你的👍👎偏好。
  // 关了就只在你手动点"自评"时更新。碰的是"角色是谁"的表达，默认关更稳。
  personaEvolution: boolean;
  setPersonaEvolution: (v: boolean) => void;
  // 全角色向量记忆(pgvector·默认开)：检索时把这句话实时嵌入(bge-m3)→按语义余弦从该角色记忆里搂候选，
  // 比关键词更懂"意思相关"。新写入也顺手嵌入；不调用Claude、不扩大最终6条预算，设置里仍可手动关闭。
  vectorRetrieval: boolean;
  memoryGraphRecall: boolean; // 图扩散召回(默认开)：想起一条记忆时把有证据的关联片段带出来
  memoryEpisodes: boolean; // 情节化记忆(默认开)：把同一段经历的零散记忆合成"一件事"讲
  emotionDrift: boolean; // 情绪随时间变化(默认关)：越久没聊想念越积、上次情绪随时间沉淀，作为柔和心境注入
  moodEcho: boolean; // 情绪回响(opt-in·默认关)：你连着≥3天记下低落心情时，TA 聊天时自然温柔一点(软性心境注入，绝不下硬指令，天级冷却)
  roleAura: boolean; // 千人千面(默认关)：切到某角色时全局强调色轻混该角色色(30%)，房间气场跟人走；自定义强调色时不生效
  smartAssist: boolean; // 智能辅助降级(默认开·工单⑩)：角色的模型不能联网时，让系统AI通道先搜出结果喂给角色，仍由角色自己回复。看图必须角色自己的通道看，不许代看转述。关了=联网降级关闭
  setSmartAssist: (v: boolean) => void;
  replyAutoRecovery: boolean; // 回复断流自动找回：只查同requestId状态/完成箱，不另问模型、不切通道
  replyRecoverySeconds: number; // 多久无正文后开始核对请求状态；只影响救援时机
  setReplyRecovery: (patch: Partial<{ enabled: boolean; seconds: number }>) => void;
  gptTransientAutoRetry: boolean; // GPT 明确失败/中断后，同requestId最多补交一次；绝不在仍生成时并发重问
  setGptTransientAutoRetry: (v: boolean) => void;
  showClaudeThinking: boolean; // 提供方可见thinking事件传输开关：真实事件但不是未开放的完整隐藏思维；完全尊重用户保存值
  setShowClaudeThinking: (v: boolean) => void;
  boardToMemory: boolean; // 板块内容进记忆(默认开)：手动往日记/心情/碎碎念/纪念日/待办/心愿/点歌/梦境等板块加内容时，顺手记一条简短记忆(零token)
  ledgerToMemory: boolean; // 个人记账让聊天中的TA按需知道(默认开、可单独关)：仍受boardToMemory总闸；只读本机月汇总，不写角色事件/记忆
  roamPostcards: boolean; // 漫游寄明信片(默认关)：开了后漫游产出探索内容时，低频(每次漫游会话最多1张)用生图服务把"TA逛到的场景"画成明信片存本地相册。需先配好生图服务。
  setRoamPostcards: (v: boolean) => void;
  chatBackupEnabled: boolean; // 聊天备份到GitHub私有仓库(默认关，2026-07-10)：开了后每12小时把新增聊天文本增量推到服务器→仓库chat-backup分支；不进Supabase、不备份图片
  setChatBackupEnabled: (v: boolean) => void;
  settingsCloudBackupEnabled: boolean; // 四三二〇批·设置云保险(默认开)：设置档(主题/透明模糊/角色/主页自定义)自动备份到服务器；新设备/被清空后填过接入密钥自动恢复
  setSettingsCloudBackupEnabled: (v: boolean) => void;
  rechargeLinks: { id: string; name: string; url: string; note?: string }[]; // 充值直达(2026-07-10)：可自定义的充值/续费入口，token花完两秒找到充哪
  setRechargeLinks: (v: { id: string; name: string; url: string; note?: string }[]) => void;
  lastChatAt: Record<string, number>; // 每个角色上次好好说话的时间戳(算"多久没见")
  setVectorRetrieval: (v: boolean) => void;
  setMemoryGraphRecall: (v: boolean) => void;
  setMemoryEpisodes: (v: boolean) => void;
  setEmotionDrift: (v: boolean) => void;
  setMoodEcho: (v: boolean) => void;
  setRoleAura: (v: boolean) => void;
  setBoardToMemory: (v: boolean) => void;
  setLedgerToMemory: (v: boolean) => void;
  setLastChat: (aiId: string, ts: number) => void;
  // 生图服务(手填 中转站/官方 的 url/key/生图模型，如 gpt-image-2)。聊天里点"画图"用它。
  imageService: { baseUrl: string; apiKey: string; model: string; connectionId?: string };
  setImageService: (patch: Partial<{ baseUrl: string; apiKey: string; model: string; connectionId: string }>) => void;
  rolesEditTarget: string | null;   // 要在角色页直接打开编辑的角色id(深链)；RolesPage 读后清空
  setRolesEditTarget: (id: string | null) => void;
  avatarSize: number;
  chatFontSize: number;
  watermarkDayOpacity: number;
  watermarkNightOpacity: number;
  globalFontSize: number;
  fontScale: number;
  cardOpacity: number;
  cardBgOpacity: number;
  bubbleAlpha: number; // 聊天气泡透明度（一六二批）：1=不透明(默认观感)；<1 时气泡自动带磨砂玻璃(backdrop blur)
  setBubbleAlpha: (v: number) => void;
  // UI栏透明度（一六三批·用户点名"UI栏也要100%=纯色、<100%=磨砂玻璃"）：管顶部时间条/底部dock/聊天顶栏/聊天底栏四条栏。
  // null=没定制(各栏保持原本观感，dock维持默认磨砂)；1=纯色实底；<1=半透明+磨砂模糊。
  barAlpha: number | null;
  setBarAlpha: (v: number | null) => void; // 传 null=回到"未定制"状态（设置页"恢复默认"按钮的契约）；数字照旧钳到 0.25~1
  // 四一三批：聊天输入框从“整套UI栏”拆出独立玻璃参数。只改变输入框表面，不降低文字/按钮本身 opacity。
  chatInputAlpha: number;
  setChatInputAlpha: (v: number) => void;
  tileOpacity: number;   // App框(首页/空间页玻璃格子)透明度：1=默认，0=全透明。挂到 CSS 变量 --tile-opacity
  tileLabelOpacity: number; // App框下面那行小字的透明度：1=默认
  // 模糊度拉杆（二一四批·用户0718"半透明还在但模糊没了，给各自加一个拉杆挑模糊度"）：
  // null=自动（保持一九九批"模糊强度随透明度变淡"的公式，老用户观感零变化）；数字=固定模糊px(0~30)，
  // 由 App.tsx 挂成 --bubble-blur-px 等 CSS 变量，压过自动公式。0=清玻璃(只透明不模糊)。
  bubbleBlurPx: number | null;   // 聊天气泡
  barBlurPx: number | null;      // UI栏（顶部时间条/聊天顶栏/聊天底栏/底部dock 一起管）
  chatInputBlurPx: number | null; // 聊天输入框；null=随透明度自动，0=清玻璃
  tileBlurPx: number | null;     // App框（首页/空间页玻璃格子+便签纸）
  cardBlurPx: number | null;     // 卡片（各页 page-card）
  setBlurPx: (which: 'bubble' | 'bar' | 'input' | 'tile' | 'card', v: number | null) => void;
  // 二五〇〇批：壁纸详情页磨砂卡的独立拉杆（字段名为兼容旧存档仍保留 spaceCard*）。
  // mixPct=卡片保留底色的比例(0.2~0.95，越小越透)；blurPx null=自动(卡片模糊+4px)，数字=固定px。
  // 挂成 --space-card-mix / --space-card-blur-px，作用于全部 .space-frost 壁纸详情页，不影响聊天。
  spaceCardMixPct: number;
  spaceCardBlurPx: number | null;
  setSpaceCardFrost: (patch: { mixPct?: number; blurPx?: number | null }) => void;
  // 三四七〇批：壁纸「密度自适应加糊」——空间主页轻糊，所有功能详情页重糊。
  // 05:42追补定稿叠加语义：渲染时**叠加**在该壁纸自己的模糊度之上（不是取大值——取大值会让
  // 「页面底图」区五根每图模糊杆在空间线上出现死区）；调成0=完全跟随壁纸自身设置（旧行为）。
  // 只作用于背景图层（ThemeBackgroundLayer），卡片与文字永远不糊；聊天不吃这两个值。
  spaceBgBlurHomePx: number;   // 空间主页加糊（默认8=轻糊一点）
  spaceBgBlurDetailPx: number; // 全部详情页加糊（默认24=糊很多）
  setSpaceBgFloor: (patch: { homePx?: number; detailPx?: number }) => void;
  bubbleShadowStrength: number;  // 0~1，只调聊天气泡外投影；内高光/边线不跟着消失
  cardShadowStrength: number;    // 0~1，页面/App/设置/侧栏等通用卡片外投影
  setShadowStrength: (which: 'bubble' | 'card', value: number) => void;
  pwaName: string;
  pwaIcon: string;
  cumulativeTokens: { input: number; output: number; cacheRead: number; cacheCreate: number };
  // 同上四项，但按角色(ai_id)分桶——让 token 管理能看"每个角色各烧了多少"，不再全混一起(#8/#59)。
  // 全局 cumulativeTokens 仍是总账(向后兼容、历史总消耗显示不变)；这里是明细分账。
  tokensByAi: Record<string, { input: number; output: number; cacheRead: number; cacheCreate: number }>;
  // 按角色×按天的用量流水（键：aiId → 'YYYY-MM-DD'）。设置页"每日/每月用量"小图的数据源。
  // 只从上线后开始记；上线前的老账在 tokensByAi 里，界面上归"更早"。每角色最多留 400 天，写入时裁旧。
  tokenDaily: Record<string, Record<string, { input: number; output: number; cacheRead: number; cacheCreate: number }>>;
  apiConnections: ApiConnection[];
  presets: Preset[];
  worldbooks: Worldbook[];
  regexScripts: RegexScript[];
  chatHiddenBefore: Record<string, number>; // 每角色"清空显示"的时间戳：聊天页只显示晚于它的消息(记录不删)
  // ===== 消息级操作(长按气泡菜单)：收藏 / 单条隐藏 / 单条折叠 =====
  collectedMsgs: CollectedMsg[];         // 收藏的消息(存全文)，空间「收藏」板块用
  hiddenMsgIds: string[];                // 被单条隐藏的消息 id(聊天页不显示，记录不删)
  collapsedMsgIds: string[];             // 被折叠的消息 id(聊天页显示为一行占位，点开展开)
  toggleCollectMsg: (m: CollectedMsg) => void; // 收藏/取消收藏(按 id)
  removeCollectedMsg: (id: string) => void;    // 从收藏板块移除
  toggleHideMsg: (id: string) => void;
  toggleCollapseMsg: (id: string) => void;
  forgetMessageArtifacts: (ids: string[]) => void; // 权威删除后清收藏全文/隐藏/折叠等本机副本
  // 二五六批·通知链路探子：TA的主动消息(漫游/唤醒/仪式/工作台)落进聊天时若用户不在那个聊天页——
  // 以前静默落底没有任何"有新消息"提示。这里记未读角色，左抽屉角色行亮小红点，点进聊天即清。
  unreadChatRoles: string[];
  markChatUnread: (aiId: string) => void;
  clearChatUnread: (aiId: string) => void;
  // 二五七批·锁屏模式(用户0719晚点名)：进App数字密码锁(十宫格,苹果风,日夜跟主题)。纯本机UI锁。
  pinLockEnabled: boolean;
  pinLockCode: string; // 初始000000(用户定)；设置→数据与隐私→锁屏密码 里修改
  setPinLockEnabled: (v: boolean) => void;
  setPinLockCode: (code: string) => void;
  // 九三二批·带锁板块密码(人格空间带锁日记+doi加密手记共用一把)：以前两页各自硬编码同一串
  // 明文密码在源码里(打包后谁翻bundle都看得见还改不了)。收进 persist；默认沿用旧值防老用户被锁死。
  diaryPassCode: string;
  setDiaryPassCode: (code: string) => void;
  tavernSeeded: boolean; // 是否已播种内置默认预设(只播一次，用户删了也不再加回)
  tavernTab: 'preset' | 'worldbook' | 'regex'; // 从侧栏点哪个横条进 TavernPage 时打开哪个 tab
  tavernBindRoomId: string | null; // 非空=TavernPage 的开关绑定到这个群(而非当前角色)
  roles: Role[];
  rooms: Room[];
  currentRoomId: string | null;   // 不为空=当前在看某个群聊；为空=在看单聊角色(currentAiId)
  // 记忆蒸馏游标：roleId -> 已蒸馏到的消息时间戳。B 通道对话超过这个时间戳的才需要折叠写回记忆。
  memoryDistillCursor: Record<string, number>;
  // 折纸阈值：某角色"非归档记忆"超过这个数，就二次折叠(把最老最不重要的一批合并、归档原件)。可调。
  memoryFoldThreshold: number;
  memoryCapacityTarget: number;  // 总记忆库容量目标（含休眠/归档），默认32000；越线才弹性归拢
  memoryDistillEvery: number;    // 攒够多少条未蒸馏就折一次(写回记忆)。默认 12
  memoryKeepRecent: number;      // 蒸馏时留最近多少条不动(给实时窗口)。默认 8
  memoryFoldBatch: number;       // 二次折叠每次合并多少条旧记忆。默认 12
  memoryHighImportance: number;  // importance≥此值=重要/永不忘，折叠时跳过。默认 7
  memoryAutoDistill: boolean;    // 自动整理(蒸馏写回)开关。关掉则只手动触发。默认开
  memoryMaintenanceStartHour: number; // 自动角色记忆维护主窗口（北京时间），默认 03:00
  memoryMaintenanceEndHour: number;   // 自动角色记忆维护主窗口结束（北京时间），默认 07:00
  memoryAutoFold: boolean;       // 自动二次折叠开关。**默认关**(它反复压缩旧记忆造成过重复大乱，改成只手动触发)
  memoryAgeCompress: boolean;    // 记忆老化压缩开关(策略 route 1)。**默认开**；自动档仅处理15天以上1~3星原件且每日每角色最多1批，角色亲自整理，先确认摘要落库再收纳原件
  uiTheme: 'a' | 'b' | 'c';      // UI 风格试衣间：a=温柔陪伴系 b=干净现代 c=编辑感(当前默认)。挂在 <html data-ui> 上，index.css 按主题覆盖令牌
  setUiTheme: (t: 'a' | 'b' | 'c') => void;
  cacheHeartbeat: boolean;       // Claude共用续约开关，默认关；只续既有原窗，不影响GPT/API。
  cacheHeartbeatMins: number;    // 二〇二六〇九一四批·心跳续约间隔自定义(分钟)。默认52；停聊满N分钟续一次缓存(1小时缓存档)，用户自己定
  cacheHeartbeatMaxHours: number; // 从最后真实活动起的最长连续维持小时，0停止；成功心跳不顺延。
  cacheHeartbeatSettingsRevision: number; // 服务器保存ACK，防旧聊天控制字段覆盖新设置。
  cacheBreakpoint: boolean;      // 缓存断点开关(全局)。**默认关**(手动开)。给稳定前缀打 cache_control，支持的中转站可省一大半token；不支持的站可能报错，所以手动开、慎用
  semanticRetrieval: boolean;    // 语义检索(哨兵)开关。开了则每轮用"系统AI/角色通道"做一次极小调用，从候选记忆里按语义挑相关的(不靠关键词死磕字面)。走订阅≈不额外花钱；关了退回关键词检索。默认开
  sentinelEconomy: boolean;      // 找记忆哨兵省额度开关。默认关(保持现在TA的召回质量)；开了则哨兵只挑更少候选、每条截更短，单次省约六成token，代价是TA翻记忆可能略钝一点

  setCacheHeartbeat: (v: boolean) => void;
  setCacheHeartbeatMins: (n: number) => void;
  setCacheHeartbeatMaxHours: (n: number) => void;
  setCacheBreakpoint: (v: boolean) => void;
  setSemanticRetrieval: (v: boolean) => void;
  setSentinelEconomy: (v: boolean) => void;
  setMemoryDistillCursor: (roleId: string, ts: number) => void;
  setMemoryFoldThreshold: (n: number) => void;
  setMemoryCapacityTarget: (n: number) => void;
  setMemoryDistillEvery: (n: number) => void;
  setMemoryKeepRecent: (n: number) => void;
  setMemoryFoldBatch: (n: number) => void;
  setMemoryHighImportance: (n: number) => void;
  setMemoryMaintenanceHours: (startHour: number, endHour: number) => void;
  toggleMemoryAutoDistill: () => void;
  toggleMemoryAutoFold: () => void;
  toggleMemoryAgeCompress: () => void;
  setCurrentAiId: (aiId: string) => void;
  setCurrentRoom: (roomId: string | null) => void;
  addRoom: (name: string, memberIds?: string[]) => string;
  updateRoom: (id: string, patch: Partial<Omit<Room, 'id'>>) => void;
  deleteRoom: (id: string) => Promise<void>;
  addApiConnection: (conn: Omit<ApiConnection, 'id'>) => string;
  updateApiConnection: (id: string, patch: Partial<Omit<ApiConnection, 'id'>>) => void;
  deleteApiConnection: (id: string) => void;
  setDefaultApiConnection: (id: string) => void;
  addPreset: (p: Omit<Preset, 'id'>) => string;
  updatePreset: (id: string, patch: Partial<Omit<Preset, 'id'>>) => void;
  deletePreset: (id: string) => void;
  addWorldbook: (w: Omit<Worldbook, 'id'>) => string;
  updateWorldbook: (id: string, patch: Partial<Omit<Worldbook, 'id'>>) => void;
  deleteWorldbook: (id: string) => void;
  addRegexScript: (r: Omit<RegexScript, 'id'>) => string;
  updateRegexScript: (id: string, patch: Partial<Omit<RegexScript, 'id'>>) => void;
  deleteRegexScript: (id: string) => void;
  reorderPresets: (next: Preset[]) => void;         // 长按拖动改预设列表顺序
  reorderWorldbooks: (next: Worldbook[]) => void;   // 长按拖动改世界书列表顺序
  reorderRegexScripts: (next: RegexScript[]) => void; // 长按拖动改正则列表顺序
  reorderApiConnections: (kind: 'subscription' | 'api', ordered: ApiConnection[]) => void; // 长按拖动改连接顺序(按分组)
  hideChatDisplay: (aiId: string) => void; // 「清空显示」：只隐藏，不删记录
  setTavernSeeded: () => void;
  setTavernTab: (t: 'preset' | 'worldbook' | 'regex') => void;
  setTavernBindRoom: (id: string | null) => void;
  addRole: (name: string) => string;
  updateRole: (id: string, patch: Partial<Omit<Role, 'id'>>) => void;
  deleteRole: (id: string) => void;
  setPage: (page: string) => void;
  goBack: () => void;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  setAvatar: (type: 'user' | 'assistant', url: string) => void;
  setUserProfile: (patch: Partial<UserProfile>) => void;
  setChatBackground: (url: string) => void;
  setHomeCover: (url: string) => void;
  setMomentsBg: (url: string) => void;
  setDarkMode: (mode: 'light' | 'dark') => void;
  setManualDarkMode: (mode: 'light' | 'dark', source?: 'legacy-promotion') => void;
  toggleAutoNightMode: () => void;
  setBarkKey: (key: string) => void;
  toggleThinking: () => void;
  setSingleSummaryBudget: (budget: number) => void;
  setBatchSummaryBudget: (budget: number) => void;
  setStartupOmbreLimit: (n: number) => void;
  setStartupMemoryLimit: (n: number) => void;
  setStartupSessionLogLimit: (n: number) => void;
  setStartupPendingLimit: (n: number) => void;
  setCardBackground: (cardId: string, url: string) => void;
  setBarBackground: (bar: 'top' | 'bottom', url: string) => void;
  clearCardBackground: (cardId: string) => void;
  setThemeColor: (key: string, value: string) => void;
  setTextColor: (key: string, value: string) => void;
  setBubbleColor: (key: keyof BubbleColors, value: string) => void;
  setPageBackground: (pageId: string, url: string) => void;
  clearPageBackground: (pageId: string) => void;
  setCardBorderColorDay: (color: string) => void;
  setCardBorderColorNight: (color: string) => void;
  setCardBorderWidth: (width: number) => void;
  setSpaceViewAiId: (id: string) => void;
  setPageRoleView: (pageKey: string, aiId: string) => void;
  setFeatureRoleAware: (feature: string, roleId: string, aware: boolean) => void;
  setAvatarSize: (size: number) => void;
  setChatFontSize: (size: number) => void;
  setWatermarkDayOpacity: (opacity: number) => void;
  setWatermarkNightOpacity: (opacity: number) => void;
  setGlobalFontSize: (size: number) => void;
  setFontScale: (scale: number) => void;
  setCardOpacity: (opacity: number) => void;
  setCardBgOpacity: (opacity: number) => void;
  setTileOpacity: (opacity: number) => void;
  setTileLabelOpacity: (opacity: number) => void;
  setPwaName: (name: string) => void;
  setPwaIcon: (icon: string) => void;
  addTokenUsage: (input: number, output: number, cacheRead: number, cacheCreate: number, aiId?: string) => void;
  addRelayTokenUsage: (usage: unknown, aiId?: string) => void;
  resetThemeToDefaults: () => void;
}

const MAIN_TABS = ['home', 'roaming', 'chat', 'space', 'settings'];

// 可调色项：按前端实际用色的视觉占比从大到小排（每项带中文说明）。
// 旧的一排调色板色（薰衣草/薄荷/蜜桃/天蓝/金色/玫瑰/枫叶/鼠尾草）已从可调清单删掉
// （它们只是点缀色、几乎不影响整体观感）；老用户之前存过的自定义值仍会继续生效（useThemeColors 照常应用）。
export const DEFAULT_THEME_COLORS: Record<string, { label: string; value: string; hint?: string }> = {
  cream: { label: '页面背景', value: '#ece1cb', hint: '全局底色，视觉占比最大（首页/空间的渐变底也跟随）' },
  // 一五七批：底色/分块带/边框默认值与 index.css 同步压深，三档层次(页面底<分块带<卡片)真正拉开
  'cream-dark': { label: '深背景', value: '#dbcca9', hint: '浅色分块 / 分隔带' },
  'card-bg': { label: '小卡片底色', value: '#ffffff', hint: '空间/设置等页那些白卡片的底色（配合"卡片透明度"）' },
  'tile-bg': { label: 'App框（玻璃格子）', value: '#ffffff', hint: '首页/空间页玻璃格子的底色，配合"App框透明度"' },
  'tile-border': { label: 'App框边框', value: '#c8a86f', hint: '玻璃格子的细线边框色' },
  'tile-label': { label: 'App框下文字', value: '#7a6a5c', hint: '首页玻璃格子下面那行小字的颜色（透明度在"其他"里单独调）' },
  'dock-bg': { label: 'UI栏 dock', value: '#ffffff', hint: '底部悬浮导航胶囊的底色' },
  'dock-border': { label: 'UI栏 dock 边框', value: '#c8a86f', hint: '底部悬浮胶囊的细线边框色' },
  'modal-bg': { label: '弹窗卡片底色', value: '#fbf8f2', hint: '各种弹窗/下栏那张半透明模糊卡的底色' },
  'modal-border': { label: '弹窗卡片边框', value: '#c8a470', hint: '弹窗卡的细线边框色' },
  'chat-top-bg': { label: '聊天顶栏', value: '#dbcca9', hint: '聊天页顶部栏底色' },
  'chat-bottom-bg': { label: '聊天底栏', value: '#ffffff', hint: '聊天输入区底色' },
  'chat-page-bg': { label: '聊天页底色', value: '#ece1cb', hint: '聊天消息区整片的底色（默认跟"页面背景"一起变，想单独换再调这里）' },
  'bar-top-bg': { label: '顶部时间条', value: '#dbcca9', hint: '最顶上那条时间/天数小横条' },
  // 一七八批：这两项以前是"只有方案能设"的隐藏键，用户没法覆盖方案给的值——现在放进可调清单，自定义永远压过方案。
  'status-bar-bg': { label: '状态栏（顶部安全区）', value: '#c8a470', hint: '手机状态栏/顶部UI栏上方那一块的颜色（每个方案都有色，可在此覆盖）' },
  'star-decor': { label: '四芒星点缀', value: '#f4eede', hint: '聊天按钮中间的四角星、各处小星芒的颜色（默认米白）' },
  'roam-main': { label: '漫游页主色', value: '#d67c43', hint: '漫游页的橘色点睛（漫游中标识/星星/底栏横幅）' },
  'settings-main': { label: '设置页主色', value: '#c8a470', hint: '设置页整页的强调色（图标/开关/按钮）' },
  'send-btn': { label: '聊天发送按钮', value: '#bf8568', hint: '发送键的颜色' },
  'nav-orb': { label: '聊天按钮（底栏）', value: '#bb8f56', hint: '底栏中央那颗凸起圆形聊天钮的内芯颜色' },
  'orb-inner-ring': { label: '聊天按钮内圈', value: '#b28c50', hint: '圆钮内芯里那圈细线' },
  'roam-cta': { label: '开始漫游大按钮', value: '#c9a86b', hint: '漫游页底部那颗轻透描边主按钮（柔光随主题配）' },
  brown: { label: '主文字', value: '#3a2e26', hint: '正文主色' },
  'brown-light': { label: '次文字', value: '#7a6a5c', hint: '辅助说明文字' },
  accent: { label: '强调色', value: '#c8a470', hint: '焦点/高亮，少量点睛' },
  'accent-dim': { label: '强调色·深', value: '#7a6545', hint: '深一档的强调（标题点缀）' },
};

// 文字色：页面标题 + 聊天动作描写。动作色为空时继承所在正文颜色，仅降低透明度；所有主题自然跟色。
export const DEFAULT_TEXT_COLORS: Record<string, { label: string; value: string }> = {
  'page-title': { label: '页面标题文字', value: '' },
  'chat-action': { label: '角色动作描写', value: '' },
};

// 「静谧花纹」夜间配色 v3（2026-07-11 按用户纹身参考图重做）：纯黑主体 + 银灰花纹/文字 + 一条亮青细线。
// 供两处共用：①SettingsPage 内置方案 ②migrate 里给已应用旧版的用户就地升级——只在这里改，别两处漂移。
export const QUIET_NIGHT_V3: Record<string, string> = {
  cream: '#101012', 'cream-dark': '#0A0A0C', 'subpage-bg': '#101012', 'tavern-bg': '#101012',
  'card-bg': '#19191C', 'tile-bg': '#19191C', 'tile-border': '#38383D', 'tile-label': '#ACACB0',
  'dock-bg': '#0C0C0E', 'dock-border': '#333338', 'modal-bg': '#131316', 'modal-border': '#3E3E44',
  'chat-page-bg': '#101012', 'chat-top-bg': '#0A0A0C', 'chat-bottom-bg': '#151518',
  'chat-drawer-bg': '#101012', 'chat-input-bg': '#1B1B1E', 'status-bar-bg': '#0A0A0C',
  'bar-top-bg': '#0A0A0C', 'theme-tab-bg': '#1B1B1E', 'floating-action': '#96969B',
  'roam-main': '#96969B', 'settings-main': '#96969B', 'send-btn': '#8A8A90', 'nav-orb': '#1E1E22',
  // 聊天钮外圈/内圈都用浅灰细线（用户 07-11 点名：青色外圈+金色内圈都换浅灰），星芒/装饰银灰，夜间不留金。
  'orb-ring': '#9EA0A4', 'orb-inner-ring': '#84868B', 'star-decor': '#C6C6CA', brown: '#DEDEE1', 'brown-light': '#98989D',
  'text-bright': '#DEDEE1', accent: '#B0B0B5', 'accent-dim': '#808086',
  'rose-warm': '#A29AA0', 'rose-deep': '#7F767C', lavender: '#9E9BA8', 'lavender-light': '#45444D',
  mint: '#8F9A94', peach: '#A59A90', sky: '#8F9AA0', gold: '#B3AA96', 'gold-light': '#57534A',
  amber: '#A29782', maple: '#998B87', sage: '#909992', rust: '#8E7C76', autumn: '#998C82', 'warm-gray': '#97979B',
};
export const QUIET_NIGHT_V3_BUBBLES = { userBg: '#202024', userText: '#DEDEE1', assistantBg: '#17171A', assistantText: '#DEDEE1' };
export const QUIET_NIGHT_V3_CARD_BORDER = 'rgba(160, 160, 165, 0.2)';

// 「静谧花纹」夜间 v4（一五三批立、一五八批用户点名"夜间卡片/按钮要浅灰"再提亮）：
// 底色体系与 v3 相同，但卡片/弹窗/输入框/气泡全部换明确的浅灰面——和纯黑页面底一眼分层，
// 不带一点暖棕；聊天钮内芯/dock 也跟灰。v3 别删：migrate v<22/v<23 仍引用，旧版存档方案也用它。
export const QUIET_NIGHT_V4: Record<string, string> = {
  ...QUIET_NIGHT_V3,
  'card-bg': '#2A2A31', 'tile-bg': '#2A2A31', 'tile-border': '#55555E',
  'modal-bg': '#26262C', 'chat-input-bg': '#30303A',
  'dock-bg': '#1B1B20', 'dock-border': '#4A4A52',
  'chat-bottom-bg': '#1D1D22', 'theme-tab-bg': '#26262C', 'nav-orb': '#2E2E36',
};
export const QUIET_NIGHT_V4_BUBBLES = { userBg: '#34343C', userText: '#E2E2E5', assistantBg: '#26262C', assistantText: '#E2E2E5' };

// 底图/图标(base64 大块)字段：不进 localStorage，单独存 IndexedDB（引导代码在文件底部）。
// 必须声明在 useAppStore 创建之前——persist 初始化时就会调 partialize。
// export 给 utils/cache.ts 的备份恢复直接引用（0717体检：以前那边手抄一份清单，漏了 imagesNight 漂移过）。
// 二五五批：homeCover/momentsBg 是"可上传"死字段(还没接UI)——预防性入清单，将来谁接上传器也不会炸localStorage。
export const IMG_FIELDS = ['chatBackground', 'cardBackgrounds', 'pageBackgrounds', 'topBarBackground', 'bottomBarBackground', 'chatTopBarImg', 'chatBottomBarImg', 'pwaIcon', 'imagesNight', 'homeCover', 'momentsBg'] as const;
// S3(0717体检)·角色/群聊大图也不进 localStorage：role.avatar/chatBackground、room.avatar/chatBackground
// 是 1600px base64(单张几百KB)，以前随 roles/rooms 数组整包写 localStorage——两三张就逼近 5MB 配额，
// QuotaExceeded 后 zustand 静默吞错、之后改的所有设置全不落盘。现在 partialize 剥掉这四个图字段，
// 图本体进 IDB 快照的这两把键（{角色或群id: {avatar?, chatBackground?}}），启动时按 id 合并回数组。
// 二五五批·探子HIGH-1：'__userAvatar'=用户自己的头像(SettingsPage传base64,以前整个躺localStorage主档里=配额炸弹)。
// ⚠️ cache.ts按下标引用[0]/[1]，新键只许往后追加。
export const IMG_EXTRA_FIELDS = ['__roleImages', '__roomImages', '__userAvatar'] as const;
type ImgMap = Record<string, { avatar?: string; chatBackground?: string }>;

// 从 roles/rooms 数组收集图字段 → { id: {avatar, chatBackground} }（没图的条目不占键）。备份恢复也复用。
export function collectImgMap(list: Array<{ id: string; avatar?: string; chatBackground?: string }> | undefined): ImgMap {
  const out: ImgMap = {};
  for (const it of list || []) {
    if (!it || !it.id) continue;
    const e: { avatar?: string; chatBackground?: string } = {};
    if (it.avatar) e.avatar = it.avatar;
    if (it.chatBackground) e.chatBackground = it.chatBackground;
    if (e.avatar || e.chatBackground) out[it.id] = e;
  }
  return out;
}
// 两份图集是否一致（大图是长字符串，=== 比较足够快；一致就不重写 IDB，改个角色名不用重搬几MB图）
function imgMapEquals(a: ImgMap | undefined, b: ImgMap | undefined): boolean {
  if (!a || !b) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) {
    const x = a[k]; const y = b[k];
    if (!y || x.avatar !== y.avatar || x.chatBackground !== y.chatBackground) return false;
  }
  return true;
}
// 把 IDB 里存的图按 id 并回 roles/rooms：localStorage rehydrate 出的条目缺图才补（剥过图=一定缺）；
// 数组里已经没有这个 id 的（角色/群已删）直接忽略，绝不复活已删条目。
function mergeImgIntoList<T extends { id: string; avatar?: string; chatBackground?: string }>(list: T[] | undefined, imgs: ImgMap): T[] | undefined {
  if (!Array.isArray(list)) return list;
  return list.map((it) => {
    const e = it && imgs[it.id];
    if (!e) return it;
    const next: any = { ...it };
    if (!next.avatar && e.avatar) next.avatar = e.avatar;
    if (!next.chatBackground && e.chatBackground) next.chatBackground = e.chatBackground;
    return next as T;
  });
}

// 保留旧导出名给现有调用方；真正的异常分类与全局15分钟节流统一在 storageFailure。
export function notifyStorageFull(error?: unknown, area = '设置', confirmed = false, backend: 'localStorage' | 'indexedDB' | 'unknown' = 'unknown') {
  reportStorageFailure(error, area, { confirmed, backend });
}

// 底图日夜取值：夜间没设=跟随白天（老行为）；'none'=夜间不用图；否则用夜间专属图。
export function effSlotImg(day: string, night: string | undefined, isDark: boolean): string {
  const dayImage = String(upgradeBuiltInThemeWallpaper(day) || '');
  if (!isDark || night === undefined || night === '') return dayImage;
  return night === 'none' ? '' : String(upgradeBuiltInThemeWallpaper(night) || '');
}
// 页面背景图（page-bg-home/space/roaming/settings）按当前日/夜取有效图
export function usePageBg(pageId: string): string {
  return useAppStore((s) => effSlotImg(s.pageBackgrounds?.[pageId] || '', s.imagesNight?.[pageId], s.darkMode === 'dark'));
}
// 一三一〇批：空间线有效背景（带回落链：自身槽位→空间壁纸→主页壁纸）。
// SpacePage 根容器用它判断要不要关掉 --v4-bg 渐变，必须与 App.tsx 背景层同一口径，
// 否则「层里画了回落壁纸、页根还糊着渐变」两边打架。
export function useSpaceLineBg(ownSlot?: string): string {
  return useAppStore((s) => {
    const dark = s.darkMode === 'dark';
    return pickSpaceLineBg((slot) => effSlotImg(s.pageBackgrounds?.[slot] || '', s.imagesNight?.[slot], dark), ownSlot).image;
  });
}
// 全部详情页有效背景：空间功能走空间链，其余页面走自身→设置→主页→空间→漫游。
export function useDetailPageBg(page: string, ownSlot?: string): string {
  return useAppStore((s) => {
    const dark = s.darkMode === 'dark';
    return pickDetailPageBg(
      (slot) => effSlotImg(s.pageBackgrounds?.[slot] || '', s.imagesNight?.[slot], dark),
      page,
      ownSlot,
    ).image;
  });
}
// 底图模糊跟底图本身使用同一套日夜语义：夜间没单独动过就跟随白天，避免同一张跟随图突然换手感。
export function useImageBlur(slot: string): number {
  return useAppStore((s) => {
    const day = Number(s.imageBlurDay?.[slot]);
    const night = Number(s.imageBlurNight?.[slot]);
    const raw = s.darkMode === 'dark' && Number.isFinite(night) ? night : day;
    return Math.max(0, Math.min(30, Number.isFinite(raw) ? raw : 0));
  });
}
// 老的整包快照键（M11 前的格式，读到就迁移）；新格式=分字段键 `fall-app-images:<字段>`，
// 只写有变化的字段——多标签页不再整包互踩。两个常量 export 给 utils/cache.ts 备份恢复对齐键名。
export const IMG_IDB_KEY = 'fall-app-images';
export const IMG_IDB_PREFIX = 'fall-app-images:';

// 五八八批：默认方案=薄荷冰川。只有本机完全没有 fall-app 存档（全新安装/清库重来）时，
// 初始状态直接以"已应用薄荷冰川"出厂（含内置壁纸路径，IDB 引导零快照不会覆盖它们）；
// 已有存档一律不走这里，改由 migrate v47 按"从未自定义过配色"同一条件补齐，绝不覆盖用户已保存的选择。
const FRESH_INSTALL_MINT = (() => {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem('fall-app') === null;
  } catch { return false; }
})();

// 页面角色视角很小，却过去只跟着整包设置一起写。设置档接近配额、或 IDB 影子
// 在启动时接管时，刚选的角色可能被旧整包盖回；另存逐页小保险让最后选择胜出。
const PAGE_ROLE_VIEW_PREF_PREFIX = 'companion-page-role-view:';
function readPageRoleViewPreferences(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index) || '';
      if (!key.startsWith(PAGE_ROLE_VIEW_PREF_PREFIX)) continue;
      const pageKey = key.slice(PAGE_ROLE_VIEW_PREF_PREFIX.length).trim();
      const aiId = String(localStorage.getItem(key) || '').trim();
      if (pageKey && pageKey.length <= 64 && aiId && aiId.length <= 160) out[pageKey] = aiId;
    }
  } catch { /* 隐私模式下仍由 zustand 主档工作 */ }
  return out;
}
function savePageRoleViewPreference(pageKey: string, aiId: string) {
  const safePage = String(pageKey || '').trim();
  const safeAi = String(aiId || '').trim();
  if (!safePage || safePage.length > 64 || !safeAi || safeAi.length > 160) return;
  try { localStorage.setItem(`${PAGE_ROLE_VIEW_PREF_PREFIX}${safePage}`, safeAi); } catch { /* 主档仍会尝试保存 */ }
}

export const useAppStore = create<AppState>()(
  persist(
    (rawSet, get) => {
      const set = withOutputBudgetRevisionSet(rawSet);
      return guardSettingsActions<AppState>({
      currentAiId: 'companion',
      currentPage: 'home',
      previousPage: null,
      sidebarOpen: false,
      avatar: {
        user: '',
        assistant: '',
      },
      userProfile: normalizeUserProfile(),
      chatBackground: '',
      homeCover: '',
      momentsBg: '',
      darkMode: 'light' as const,
      autoNightMode: false, // Only a saved explicit choice enables the configured schedule.
      autoNightStartMinute: 20 * 60,
      autoNightEndMinute: 7 * 60,
      themeSkin: 'default' as const,
      timeAmbient: false,
      motionEffects: true, // 八〇〇批·动态效果总开关默认开。新增键不升 persist version(缺省自动并入)
      uiShellMode: 'abyssal_v2' as UiShellMode,
      setUiShellMode: (mode) => {
        const next: UiShellMode = mode === 'abyssal_v2' ? 'abyssal_v2' : 'classic_v1';
        if (typeof document !== 'undefined') {
          const root = document.documentElement;
          if (next === 'abyssal_v2') {
            root.dataset.pgyShell = 'abyssal_v2';
            root.style.colorScheme = 'dark';
            root.style.backgroundColor = '#03050a';
            root.style.setProperty('--pgy-resume-paint-color', '#03050a');
            root.style.setProperty('--pgy-boot-chrome-color', '#03050a');
            if (document.body) document.body.style.backgroundColor = '#03050a';
            document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#03050a');
            syncAppleStatusBarStyle('abyssal_v2', true);
            document.title = 'Lapis';
          } else {
            delete root.dataset.pgyShell;
            const resolvedMode = typeof (window as any).__pgyReadCurrentMode === 'function'
              ? (window as any).__pgyReadCurrentMode()
              : undefined;
            const isNight = (resolvedMode || get().darkMode) === 'dark';
            const classicBg = isNight ? '#101011' : '#ffffff';
            root.classList.toggle('dark', isNight);
            root.style.colorScheme = isNight ? 'dark' : 'light';
            root.style.backgroundColor = classicBg;
            root.style.setProperty('--pgy-resume-paint-color', classicBg);
            root.style.setProperty('--pgy-boot-chrome-color', classicBg);
            // Clear keyboard and visual viewport state left by the previous shell before the next paint.
            root.classList.remove('kb-open', 'kb-chat-residual-pan', 'kb-shrunk-world', 'kb-closing', 'kb-focus-intent');
            root.style.removeProperty('--kb-chat-viewport-offset-top');
            root.style.removeProperty('--kb-chat-stage-offset-top');
            root.style.removeProperty('--kb-shrunk-shell-height');
            root.style.removeProperty('--kb-chat-wallpaper-render-top');
            root.style.removeProperty('--kb-chat-wallpaper-canvas-height');
            try { window.scrollTo(0, 0); } catch { /* ignore */ }
            if (document.body) {
              document.body.style.backgroundColor = classicBg;
              document.body.style.transform = '';
            }
            root.style.transform = '';
            const underlay = document.getElementById('pgy-resume-underlay');
            if (underlay instanceof HTMLElement) underlay.style.backgroundColor = classicBg;
            document.querySelector('meta[name="theme-color"]')?.setAttribute('content', classicBg);
            syncAppleStatusBarStyle('classic_v1', isNight);
            document.title = 'Lapis';
            try {
              (window as any).__pgyThemeAssetsReady = true;
              (window as any).__pgyReleaseLaunchCover?.();
              const lingeringCover = document.getElementById('launch-cover');
              if (lingeringCover && !lingeringCover.classList.contains('launch-access-required')) {
                lingeringCover.remove();
              }
            } catch { /* ignore */ }
          }
        }
        set({ uiShellMode: next });
      },
      minimalChatMode: false,
      compactBottomNav: false,
      compactNavPosition: null,
      compactNavShortcuts: [],
      voiceInputMode: 'auto' as VoiceInputMode,
      // 一一九〇批·安全根治：出厂默认不得硬编码任何人的真实 Bark 设备钥匙——它会随生产包/公开分享仓外泄，
      // 任何人拿到就能往那台手机推送。每台设备各自在 设置→通知→Bark 里填自己的钥匙（与 ttsApiKey 同款空默认）。
      // 运维告警用的私钥另存服务器私密文件（secrets/.env 的 OMBRE_BARK_KEY），永不进仓库/前端包。
      barkKey: '',
      ttsEnabled: false,
      ttsApiKey: '',
      ttsVoice: 'anna',
      ttsSpeed: 1,
      ttsProfiles: [],
      ttsProfileId: '',
      setTts: (patch) => set(patch as any),
      petCompanionAll: false,
      togglePetCompanionAll: () => set((s) => ({ petCompanionAll: !s.petCompanionAll })),
      showThinking: false,
      advancedRenderEnabled: true,
      advancedRenderJavascript: 'auto' as const,
      tavoJsConfirm: true,
      formulaRenderEnabled: true,
      // 新字段默认开；旧档缺这个键时 persist 浅合并沿用这里的 true，无需迁移版本号。
      choicesRenderEnabled: true,
      setAdvancedRendering: (patch) => set(patch),
      singleSummaryBudget: 1500,
      batchSummaryBudget: 6000,
      groupRounds: 1,
      setGroupRounds: (n) => set({ groupRounds: Math.min(3, Math.max(1, (n as number) | 0)) }),
      smartHomeListResendHours: 4,
      setSmartHomeListResendHours: (hours) => {
        const n = Number(hours);
        set({ smartHomeListResendHours: Number.isFinite(n) ? Math.max(0, Math.min(168, Math.round(n * 2) / 2)) : 4 });
      },
      startupOmbreLimit: 0,
      startupMemoryLimit: 50,
      startupSessionLogLimit: 10,
      startupPendingLimit: 20,
      cardBackgrounds: {} as CardBackgrounds,
      topBarBackground: '',
      bottomBarBackground: '',
      dockOpacity: 0.66,
      chatTopBarImg: '',
      chatTopBarOpacity: 1,
      chatBottomBarImg: '',
      chatBottomBarOpacity: 1,
      setDockOpacity: (v) => set({ dockOpacity: Math.max(0, Math.min(1, Math.round(v * 100) / 100)) }),
      setChatBarImg: (pos, url) => set(pos === 'top' ? { chatTopBarImg: url } : { chatBottomBarImg: url }),
      setChatBarOpacity: (pos, v) => {
        const c = Math.max(0, Math.min(1, Math.round(v * 100) / 100));
        set(pos === 'top' ? { chatTopBarOpacity: c } : { chatBottomBarOpacity: c });
      },
      themeColors: {} as ThemeColors,
      textColors: {} as TextColors,
      bubbleColors: { ...DEFAULT_BUBBLE_COLORS },
      themeColorsNight: {} as ThemeColors,
      textColorsNight: {} as TextColors,
      bubbleColorsNight: { ...DEFAULT_BUBBLE_COLORS },
      activePaletteSeeds: null,
      // 五八八批：migrate v47 给"从未自定义配色"的老档补薄荷冰川时，图类字段（内置壁纸）
      // 不能在 migrate 里直接写——IDB 底图引导会把老档存过的空值合并回来盖掉。标记待补，
      // 引导合并完成后只给仍为空的图槽补出厂壁纸（用户自己的底图永远优先）。
      pendingMintDefaultImages: false,
      setThemeColorNight: (key, value) =>
        set((s) => {
          const next = { ...s.themeColorsNight, [key]: value };
          if (key === 'chat-top-bg' || key === 'status-bar-bg') {
            if (value) {
              next['chat-top-bg'] = value;
              next['status-bar-bg'] = value;
            } else {
              delete next['chat-top-bg'];
              delete next['status-bar-bg'];
            }
          }
          return {
            themeColorsNight: next,
          };
        }),
      setTextColorNight: (key, value) =>
        set((s) => ({ textColorsNight: { ...s.textColorsNight, [key]: value } })),
      setBubbleColorNight: (key, value) =>
        set((s) => ({ bubbleColorsNight: { ...s.bubbleColorsNight, [key]: value } })),
      pageBackgrounds: {} as CardBackgrounds,
      imagesNight: {} as CardBackgrounds,
      setImageNight: (slot, url) =>
        set((s) => {
          if (!url) { const { [slot]: _, ...rest } = s.imagesNight; return { imagesNight: rest }; }
          return { imagesNight: { ...s.imagesNight, [slot]: url } };
        }),
      imageBlurDay: {},
      imageBlurNight: {},
      setImageBlur: (slot, mode, value) => set((s) => {
        const key = mode === 'night' ? 'imageBlurNight' : 'imageBlurDay';
        const current = s[key] || {};
        if (value == null) {
          const { [slot]: _, ...rest } = current;
          return { [key]: rest } as Pick<AppState, typeof key>;
        }
        const clamped = Math.max(0, Math.min(30, Math.round(value)));
        return { [key]: { ...current, [slot]: clamped } } as Pick<AppState, typeof key>;
      }),
      pageBgOpacity: 1,
      setPageBgOpacity: (value) => set({ pageBgOpacity: Math.max(0.2, Math.min(1, Math.round(value * 100) / 100)) }),
      cardBorderColorDay: 'rgba(160, 138, 108, 0.6)',
      cardBorderColorNight: '',
      cardBorderWidth: 1.5,
      spaceViewAiId: '',
      pageRoleViews: readPageRoleViewPreferences(),
      featureAwareRoleIds: {},
      subscriptionService: { baseUrl: '', apiKey: '' },
      roamingConnectionId: '',
      roamingModel: '',
      systemAiConnectionId: '',
      systemAiModel: '',
      systemAiFallbackConnectionId: '',
      systemAiFallbackModel: '',
      systemAiPatienceSec: 0,
      ombreService: { url: '', password: '' },
      ombreEnabled: false,
      setOmbreService: (patch) => set((s) => ({ ombreService: { ...s.ombreService, ...patch } })),
      setOmbreEnabled: (v) => set({ ombreEnabled: !!v }),
      companionUseOmbre: false,
      setCompanionUseOmbre: (v) => set({ companionUseOmbre: !!v }),
      ombreAutoSync: { enabled: false, everyN: 10 },
      setOmbreAutoSync: (v) => set({ ombreAutoSync: { enabled: !!v.enabled, everyN: Math.max(1, Math.min(500, Math.round(v.everyN || 10))) } }),
      setHomeStat: (key, on) => set((s) => ({ homeStatsShow: { ...(s.homeStatsShow || {}), [key]: on } })),
      companionConcerns: false,
      setCompanionConcerns: (v) => set({ companionConcerns: !!v }),
      antiRetreatNudge: true, // 一〇一六批默认开：新增键不升 persist version(缺省自动并入)
      setAntiRetreatNudge: (v) => set({ antiRetreatNudge: !!v }),
      moodAfterglow: true,
      setMoodAfterglow: (v) => set({ moodAfterglow: !!v }),
      memoryActiveLookup: true,
      setMemoryActiveLookup: (v) => set({ memoryActiveLookup: !!v }),
      memoryEpisodeWriting: true,
      setMemoryEpisodeWriting: (v) => set({ memoryEpisodeWriting: !!v }),
      handoffSummaryChars: 500,
      setHandoffSummaryChars: (v) => set({ handoffSummaryChars: Number.isFinite(Number(v)) ? Math.max(200, Math.min(2000, Math.round(Number(v)))) : 500 }),
      handoffRawMessages: 8,
      setHandoffRawMessages: (v) => set({ handoffRawMessages: Number.isFinite(Number(v)) ? Math.max(2, Math.min(20, Math.round(Number(v)))) : 8 }),
      personaEvolution: false,
      setPersonaEvolution: (v) => set({ personaEvolution: !!v }),
      // 三九七批：记忆按意思找是主库的基础召回，不再默认缺席。走SiliconFlow BGE向量，
      // 不调用Claude、不改变稳定前缀/12触发8保留/MAX_TOTAL=6；太短口水话仍由召回闸门跳过。
      vectorRetrieval: true,
      setVectorRetrieval: (v) => set({ vectorRetrieval: !!v }),
      memoryGraphRecall: true,
      setMemoryGraphRecall: (v) => set({ memoryGraphRecall: !!v }),
      memoryEpisodes: true,
      setMemoryEpisodes: (v) => set({ memoryEpisodes: !!v }),
      emotionDrift: false,
      setEmotionDrift: (v) => set({ emotionDrift: !!v }),
      moodEcho: false,
      setMoodEcho: (v) => set({ moodEcho: !!v }),
      roleAura: false, // 千人千面默认关
      setRoleAura: (v) => set({ roleAura: !!v }),
      smartAssist: true, // 默认开：识图/联网降级辅助。新增键不升 persist version(缺省自动并入)
      setSmartAssist: (v) => set({ smartAssist: !!v }),
      replyAutoRecovery: true,
      replyRecoverySeconds: 15,
      setReplyRecovery: (patch) => set((s) => ({
        replyAutoRecovery: patch.enabled === undefined ? s.replyAutoRecovery : !!patch.enabled,
        replyRecoverySeconds: patch.seconds === undefined
          ? s.replyRecoverySeconds
          : Math.max(10, Math.min(60, Math.round(patch.seconds))),
      })),
      gptTransientAutoRetry: true,
      setGptTransientAutoRetry: (v) => set({ gptTransientAutoRetry: !!v }),
      showClaudeThinking: false, // 默认关；模型/页面切换都不得覆盖用户明确保存的选择
      setShowClaudeThinking: (v) => set({ showClaudeThinking: !!v }),
      boardToMemory: true,
      setBoardToMemory: (v) => set({ boardToMemory: !!v }),
      ledgerToMemory: true,
      setLedgerToMemory: (v) => set({ ledgerToMemory: !!v }),
      roamPostcards: false,
      setRoamPostcards: (v) => set({ roamPostcards: !!v }),
      chatBackupEnabled: false,
      setChatBackupEnabled: (v) => set({ chatBackupEnabled: !!v }),
      settingsCloudBackupEnabled: true,
      setSettingsCloudBackupEnabled: (v) => set({ settingsCloudBackupEnabled: !!v }),
      rechargeLinks: [
        { id: 'sf', name: '硅基流动（向量/系统AI/生图常用）', url: 'https://cloud.siliconflow.cn/', note: '登录后进「费用中心」充值；本项目的向量记忆和 Ombre 都吃它的免费/低价模型' },
        { id: 'claude', name: 'Claude 订阅管理', url: 'https://claude.ai/settings/billing', note: 'name主聊天的官方订阅（注意：要挂着美国静态IP再登录）' },
      ],
      setRechargeLinks: (v) => set({ rechargeLinks: Array.isArray(v) ? v : [] }),
      lastChatAt: {},
      setLastChat: (aiId, ts) => set((s) => ({ lastChatAt: { ...s.lastChatAt, [aiId]: ts } })),
      imageService: { baseUrl: '', apiKey: '', model: '', connectionId: '' },
      setImageService: (patch) => set((s) => ({ imageService: { ...s.imageService, ...patch } })),
      avatarSize: 40,
      chatFontSize: 15,
      watermarkDayOpacity: 0.3,
      watermarkNightOpacity: 0.22,
      globalFontSize: 16,
      fontScale: 1.0,
      // 四二〇批：所有内置方案与经典默认共用同一套清透材质基线；颜色/底图仍各自独立。
      cardOpacity: 0.66,
      cardBgOpacity: 0.3,
      tileOpacity: 0.68,
      bubbleBlurPx: 13,
      barBlurPx: 18,
      chatInputBlurPx: 14,
      tileBlurPx: 16,
      cardBlurPx: 18,
      setBlurPx: (which, v) => {
        const c = v == null ? null : Math.max(0, Math.min(30, Math.round(v)));
        set(which === 'bubble'
          ? { bubbleBlurPx: c }
          : which === 'bar'
            ? { barBlurPx: c }
            : which === 'input'
              ? { chatInputBlurPx: c }
              : which === 'tile'
                ? { tileBlurPx: c }
                : { cardBlurPx: c });
      },
      // 二五〇〇批：空间卡默认比通用卡"更透一点、更糊一点"（原 CSS 写死 60% 不可调）。
      spaceCardMixPct: 0.52,
      spaceCardBlurPx: null,
      setSpaceCardFrost: (patch) => set((s) => ({
        spaceCardMixPct: patch.mixPct == null ? s.spaceCardMixPct : Math.max(0.2, Math.min(0.95, Math.round(patch.mixPct * 100) / 100)),
        spaceCardBlurPx: patch.blurPx === undefined ? s.spaceCardBlurPx : (patch.blurPx == null ? null : Math.max(0, Math.min(30, Math.round(patch.blurPx)))),
      })),
      // 三四七〇批：主页轻糊/详情页重糊的出厂默认；夹取 0~40 防坏值进持久化。
      spaceBgBlurHomePx: 8,
      spaceBgBlurDetailPx: 24,
      setSpaceBgFloor: (patch) => set((s) => ({
        spaceBgBlurHomePx: patch.homePx == null ? s.spaceBgBlurHomePx : Math.max(0, Math.min(40, Math.round(patch.homePx))),
        spaceBgBlurDetailPx: patch.detailPx == null ? s.spaceBgBlurDetailPx : Math.max(0, Math.min(40, Math.round(patch.detailPx))),
      })),
      bubbleShadowStrength: 1,
      cardShadowStrength: 1,
      setShadowStrength: (which, value) => {
        const clamped = Math.max(0, Math.min(1, Math.round(value * 100) / 100));
        set(which === 'bubble' ? { bubbleShadowStrength: clamped } : { cardShadowStrength: clamped });
      },
      pwaName: 'name',
      pwaIcon: '',
      cumulativeTokens: { input: 0, output: 0, cacheRead: 0, cacheCreate: 0 },
      tokensByAi: {},
      tokenDaily: {},
      apiConnections: [],
      presets: [],
      worldbooks: [],
      regexScripts: [],
      chatHiddenBefore: {},
      collectedMsgs: [],
      hiddenMsgIds: [],
      collapsedMsgIds: [],
      toggleCollectMsg: (m) => {
        const has = (get().collectedMsgs || []).some((c) => c.id === m.id);
        // 八九四批：收藏存的是消息全文且随 persist 进 localStorage，以前无上限——收藏党迟早把 5MB 配额
        // 挤爆连累全部设置存不进(雪球)。封顶500条(新的在前、最老的自然退出)；写侧收口即可，老数据下次收藏时自动修剪。
        set((s) => ({ collectedMsgs: has ? s.collectedMsgs.filter((c) => c.id !== m.id) : [m, ...(s.collectedMsgs || [])].slice(0, 500) }));
        // 人格证据库只记“这条原件曾被收藏/已取消”，不把收藏改写成性格命令；纯本机、零模型。
        if (m.role === 'assistant') {
          void import('../utils/personalityLibrary').then((p) => p.markPersonalityCollected(m as any, !has)).catch(() => {});
          // 四二二〇批·候选G：收藏TA的话=TA自己也记得（取消=对称删除）；零模型，失败静默不拦收藏。
          void import('../utils/memoryService').then((ms) => ms.noteCollectedMemory(m as any, !has)).catch(() => {});
        }
      },
      removeCollectedMsg: (id) => {
        const old = (get().collectedMsgs || []).find((c) => c.id === id);
        set((s) => ({ collectedMsgs: (s.collectedMsgs || []).filter((c) => c.id !== id) }));
        if (old?.role === 'assistant') {
          void import('../utils/personalityLibrary').then((p) => p.markPersonalityCollected(old as any, false)).catch(() => {});
          // 四二二〇批·候选G：从收藏室移除同样撤掉"被收藏"记忆（与长按取消收藏同一对称语义）。
          void import('../utils/memoryService').then((ms) => ms.noteCollectedMemory(old as any, false)).catch(() => {});
        }
      },
      // 二五五批·探子HIGH-2：这两个id数组只增不减(删聊天也不清理)，长期用会无限膨胀拖累每次persist序列化。
      // FIFO封顶1200——纯显示态，最老的隐藏/折叠标记丢了只是那条老消息重新显示，无数据损失。
      toggleHideMsg: (id) => set((s) => {
        const h = s.hiddenMsgIds || [];
        return { hiddenMsgIds: h.includes(id) ? h.filter((x) => x !== id) : [...h, id].slice(-1200) };
      }),
      toggleCollapseMsg: (id) => set((s) => {
        const c = s.collapsedMsgIds || [];
        return { collapsedMsgIds: c.includes(id) ? c.filter((x) => x !== id) : [...c, id].slice(-1200) };
      }),
      forgetMessageArtifacts: (rawIds) => set((s) => {
        const ids = new Set((rawIds || []).map(String).filter(Boolean));
        if (!ids.size) return {};
        return {
          collectedMsgs: (s.collectedMsgs || []).filter((row) => !ids.has(row.id)),
          hiddenMsgIds: (s.hiddenMsgIds || []).filter((id) => !ids.has(id)),
          collapsedMsgIds: (s.collapsedMsgIds || []).filter((id) => !ids.has(id)),
        };
      }),
      unreadChatRoles: [],
      // 1106 FE-2a：无需变化时不调 set。以前返回 {} 也会让 zustand 换新 state 对象 → persist 整份设置 stringify + 写盘
      // + IDB 影子 + 云备份指纹；ChatWindow 每来一条消息都会调一次 clearChatUnread，等于每条消息多一次整包序列化。语义不变。
      markChatUnread: (aiId) => { if ((get().unreadChatRoles || []).includes(aiId)) return; set((s) => ({ unreadChatRoles: [...(s.unreadChatRoles || []), aiId].slice(-50) })); },
      clearChatUnread: (aiId) => { if (!(get().unreadChatRoles || []).includes(aiId)) return; set((s) => ({ unreadChatRoles: (s.unreadChatRoles || []).filter((x) => x !== aiId) })); },
      pinLockEnabled: false,
      pinLockCode: '000000',
      setPinLockEnabled: (v) => set({ pinLockEnabled: !!v }),
      setPinLockCode: (code) => set({ pinLockCode: String(code || '').replace(/\D/g, '').slice(0, 8) || '000000' }),
      diaryPassCode: '0000',
      setDiaryPassCode: (code) => set({ diaryPassCode: String(code || '').trim().slice(0, 32) || '0000' }),
      tavernSeeded: false,
      tavernTab: 'preset',
      tavernBindRoomId: null,
      roles: [{
        id: 'companion', name: 'name', color: '#bf8568', transportMode: 'A', subModel: DEFAULT_CLAUDE_SUB_MODEL,
        identityWorldbook: cloneDefaultIdentityWorldbook(),
        proactiveClosenessEnabled: false,
        fragileHeartEnabled: false,
        innerVoiceEnabled: false,
        // 换血/压缩门槛不写旧标量：旧标量算用户已存值，会挡住三模式各自的默认。
        coldRotateMins: CLAUDE_DEFAULT_COLD_ROTATE_MINS,
        coldRotateTokens: CLAUDE_DEFAULT_COLD_ROTATE_TOKENS,
      }],
      rooms: [],
      currentRoomId: null,
      memoryDistillCursor: {},
      memoryFoldThreshold: 60,
      memoryCapacityTarget: 32_000,
      memoryDistillEvery: 12,
      memoryKeepRecent: 8,
      memoryFoldBatch: 12,
      memoryHighImportance: 7,
      memoryAutoDistill: true,
      memoryMaintenanceStartHour: 3,
      memoryMaintenanceEndHour: 7,
      memoryAutoFold: false, // 默认关：自动折叠反复压缩旧记忆造成过重复大乱，改成默认不自动、需要时手动折
      memoryAgeCompress: true, // 2026-07-13 改默认开（用户定调省token优先；"回溯原文"保险网同批上线，细节可按需捞回）
      uiTheme: 'c', // 默认 c=当前编辑感；试衣间在设置里切
      setUiTheme: (t: 'a' | 'b' | 'c') => set({ uiTheme: t }),
      cacheHeartbeat: false, // 默认关：短保温本身也是真实额度调用，只能由用户手动开
      cacheHeartbeatMins: NEW_DEVICE_CACHE_HEARTBEAT_MINS, // 停聊约52分钟续一次(1小时缓存档)，三模式共用，用户可自定义
      cacheHeartbeatMaxHours: NEW_DEVICE_CACHE_HEARTBEAT_MAX_HOURS, // 本机缺字段时的初值；不覆盖已保存值。
      cacheHeartbeatSettingsRevision: 0,
      cacheBreakpoint: false, // 默认关：缓存断点手动开
      semanticRetrieval: true, // 默认开：语义检索(哨兵)，走订阅≈不额外花钱
      sentinelEconomy: false, // 默认关：哨兵省额度手动开
      setCacheHeartbeat: (v: boolean) => {
        set({ cacheHeartbeat: !!v });
        void syncCacheHeartbeatSettings(get(), (revision, controls) => set({ ...controls, cacheHeartbeatSettingsRevision: revision }), 'cacheHeartbeat');
      },
      setCacheHeartbeatMins: (n: number) => {
        set({ cacheHeartbeatMins: Number.isFinite(n) && n >= 1 ? Math.round(n) : 52 });
        void syncCacheHeartbeatSettings(get(), (revision, controls) => set({ ...controls, cacheHeartbeatSettingsRevision: revision }), 'cacheHeartbeatMins');
      },
      setCacheHeartbeatMaxHours: (n: number) => {
        if (!Number.isFinite(n) || n < 0) return;
        set({ cacheHeartbeatMaxHours: n });
        void syncCacheHeartbeatSettings(get(), (revision, controls) => set({ ...controls, cacheHeartbeatSettingsRevision: revision }), 'cacheHeartbeatMaxHours');
      },
      setCacheBreakpoint: (v: boolean) => set({ cacheBreakpoint: !!v }),
      setSemanticRetrieval: (v: boolean) => set({ semanticRetrieval: !!v }),
      setSentinelEconomy: (v: boolean) => set({ sentinelEconomy: !!v }),

      setMemoryDistillCursor: (roleId, ts) =>
        set((s) => ({ memoryDistillCursor: { ...s.memoryDistillCursor, [roleId]: ts } })),
      // 不设上限(用户要求)：只留防崩的最小值，往上随便填。
      setMemoryFoldThreshold: (n) => set({ memoryFoldThreshold: Math.max(1, Math.round(n)) }),
      setMemoryCapacityTarget: (n) => set({ memoryCapacityTarget: Math.max(1_000, Math.min(500_000, Math.round(n / 100) * 100)) }),
      setMemoryDistillEvery: (n) => set({ memoryDistillEvery: Math.max(1, Math.round(n)) }),
      setMemoryKeepRecent: (n) => set({ memoryKeepRecent: Math.max(0, Math.round(n)) }),
      setMemoryFoldBatch: (n) => set({ memoryFoldBatch: Math.max(1, Math.round(n)) }),
      setMemoryHighImportance: (n) => set({ memoryHighImportance: Math.max(1, Math.round(n)) }),
      setMemoryMaintenanceHours: (startHour, endHour) => set({
        memoryMaintenanceStartHour: ((Math.round(startHour) % 24) + 24) % 24,
        memoryMaintenanceEndHour: ((Math.round(endHour) % 24) + 24) % 24,
      }),
      toggleMemoryAutoDistill: () => set((s) => ({ memoryAutoDistill: !s.memoryAutoDistill })),
      toggleMemoryAutoFold: () => set((s) => ({ memoryAutoFold: !s.memoryAutoFold })),
      toggleMemoryAgeCompress: () => set((s) => ({ memoryAgeCompress: !s.memoryAgeCompress })),
      setCurrentAiId: (aiId) => {
        const next = aiId || 'companion';
        // 同步切换缓存层命名空间，确保各 AI 的本地缓存互不污染
        setDataCacheAi(next);
        setCacheAi(next);
        set((s) => ({ currentAiId: next, currentRoomId: null, unreadChatRoles: (s.unreadChatRoles || []).filter((x) => x !== next) })); // 切到单聊角色，退出群聊；顺手清该角色未读点
      },
      setCurrentRoom: (roomId) => set({ currentRoomId: roomId }),
      addRoom: (name, memberIds) => {
        const id = `room-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        set((s) => ({ rooms: [...s.rooms, { id, name: name || '新群聊', memberIds: memberIds || [] }] }));
        return id;
      },
      updateRoom: (id, patch) =>
        set((s) => ({ rooms: s.rooms.map((r) => (r.id === id ? { ...r, ...patch,
          ...(patch.memberIds?.length === 0 ? { autonomousGroupChatEnabled: false } : {}),
          ...('autonomousGroupChatEnabled' in patch || 'autonomousGroupChatMaxRounds' in patch || patch.memberIds?.length === 0 ? { autonomousGroupChatUpdatedAt: Math.max(Date.now(), (r.autonomousGroupChatUpdatedAt || 0) + 1) } : {}),
          ...(['name', 'memberIds', 'replyMode', 'replySequence', 'multiRoundReplies', 'replyRounds'].some(key => key in patch) ? { groupRuntimeUpdatedAt: Math.max(Date.now(), (r.groupRuntimeUpdatedAt || 0) + 1) } : {}),
        } : r)) })),
      deleteRoom: async (id) => {
        await queueRemovedGroupRooms(get().rooms.filter((r) => r.id === id));
        set((s) => {
          const rooms = s.rooms.filter((r) => r.id !== id);
          return s.currentRoomId === id ? { rooms, currentRoomId: null } : { rooms };
        });
      },
      addApiConnection: (conn) => {
        const id = `api-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
        set((s) => {
          const isFirst = s.apiConnections.length === 0;
          return { apiConnections: [...s.apiConnections, { ...conn, id, isDefault: isFirst }] };
        });
        return id;
      },
      updateApiConnection: (id, patch) => {
        const before = get();
        const synchronize = preparePrimaryMaintenanceSettingsChange(before, {
          ...before, apiConnections: before.apiConnections.map(c => c.id === id ? { ...c, ...patch } : c),
        });
        try { set((s) => {
          const imageService = s.imageService.connectionId === id
            ? {
                ...s.imageService,
                ...(patch.baseUrl !== undefined ? { baseUrl: patch.baseUrl } : {}),
                ...(patch.apiKey !== undefined ? { apiKey: patch.apiKey } : {}),
              }
            : s.imageService;
          return {
            apiConnections: s.apiConnections.map((c) => (c.id === id ? { ...c, ...patch } : c)),
            imageService,
          };
        }); } catch (error) { synchronize.rollback(); throw error; }
        synchronize();
      },
      deleteApiConnection: (id) => {
        const before = get();
        const synchronize = preparePrimaryMaintenanceSettingsChange(before, {
          ...before, apiConnections: before.apiConnections.filter(c => c.id !== id),
        });
        try { set((s) => {
          const remaining = s.apiConnections.filter((c) => c.id !== id);
          // 若删掉的是默认项，自动把第一条设为默认
          if (!remaining.some((c) => c.isDefault) && remaining.length > 0) {
            remaining[0] = { ...remaining[0], isDefault: true };
          }
          return {
            apiConnections: remaining,
            imageService: s.imageService.connectionId === id
              ? { baseUrl: '', apiKey: '', model: '', connectionId: '' }
              : s.imageService,
          };
        }); } catch (error) { synchronize.rollback(); throw error; }
        synchronize();
      },
      setDefaultApiConnection: (id) =>
        set((s) => ({
          apiConnections: s.apiConnections.map((c) => ({ ...c, isDefault: c.id === id })),
        })),
      addPreset: (p) => {
        const id = `preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
        set((s) => ({ presets: [...s.presets, { ...p, id }] }));
        return id;
      },
      updatePreset: (id, patch) =>
        set((s) => ({ presets: s.presets.map((p) => (p.id === id ? { ...p, ...patch } : p)) })),
      // 八三三批(V6)：删除预设/世界书/正则时群聊(rooms)的群级绑定也要清——以前只清roles，
      // 群里留下悬空id：酒馆绑定页显示"已绑N项"数目虚高，发送侧按id查不到只能静默跳过。
      deletePreset: (id) =>
        set((s) => ({
          presets: s.presets.filter((p) => p.id !== id),
          roles: s.roles.map((r) => (r.presetId === id ? { ...r, presetId: undefined } : r)),
          rooms: s.rooms.map((r) => (r.presetId === id ? { ...r, presetId: undefined } : r)),
        })),
      addWorldbook: (w) => {
        const id = `wb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
        set((s) => ({ worldbooks: [...s.worldbooks, { ...w, id }] }));
        return id;
      },
      updateWorldbook: (id, patch) =>
        set((s) => ({ worldbooks: s.worldbooks.map((w) => (w.id === id ? { ...w, ...patch } : w)) })),
      deleteWorldbook: (id) =>
        set((s) => ({
          worldbooks: s.worldbooks.filter((w) => w.id !== id),
          roles: s.roles.map((r) => (r.worldbookIds?.includes(id) ? { ...r, worldbookIds: r.worldbookIds.filter((x) => x !== id) } : r)),
          rooms: s.rooms.map((r) => (r.worldbookIds?.includes(id) ? { ...r, worldbookIds: r.worldbookIds.filter((x) => x !== id) } : r)),
        })),
      addRegexScript: (r) => {
        const id = `rgx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
        set((s) => ({ regexScripts: [...s.regexScripts, { ...r, id }] }));
        return id;
      },
      updateRegexScript: (id, patch) =>
        set((s) => ({ regexScripts: s.regexScripts.map((r) => (r.id === id ? { ...r, ...patch } : r)) })),
      deleteRegexScript: (id) =>
        set((s) => ({
          regexScripts: s.regexScripts.filter((r) => r.id !== id),
          roles: s.roles.map((r) => (r.regexIds?.includes(id) ? { ...r, regexIds: r.regexIds.filter((x) => x !== id) } : r)),
          rooms: s.rooms.map((r) => (r.regexIds?.includes(id) ? { ...r, regexIds: r.regexIds.filter((x) => x !== id) } : r)),
        })),
      reorderPresets: (next) => set({ presets: next }),
      reorderWorldbooks: (next) => set({ worldbooks: next }),
      reorderRegexScripts: (next) => set({ regexScripts: next }),
      // 连接列表按"订阅/API"分组展示，排序只在组内进行：换掉本组的顺序，另一组原样保留
      reorderApiConnections: (kind, ordered) =>
        set((s) => {
          const isKind = (c: ApiConnection) => (kind === 'subscription' ? c.kind === 'subscription' : c.kind !== 'subscription');
          const others = s.apiConnections.filter((c) => !isKind(c));
          return { apiConnections: kind === 'subscription' ? [...ordered, ...others] : [...others, ...ordered] };
        }),
      hideChatDisplay: (aiId) =>
        set((s) => ({ chatHiddenBefore: { ...(s.chatHiddenBefore || {}), [aiId]: Date.now() } })),
      setTavernSeeded: () => set({ tavernSeeded: true }),
      setTavernTab: (t) => set({ tavernTab: t }),
      setTavernBindRoom: (id) => set({ tavernBindRoomId: id }),
      addRole: (name) => {
        const id = `role-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        // 新角色默认走 B（API），等用户在角色页选连接+模型。
        set((s) => ({ roles: [...s.roles, {
          id, name: name || '新角色', transportMode: 'B' as const,
          identityWorldbook: cloneDefaultIdentityWorldbook(),
          proactiveClosenessEnabled: false,
          fragileHeartEnabled: false,
          innerVoiceEnabled: false,
        }] }));
        return id;
      },
      updateRole: (id, patch) => {
        const before = get();
        // 人格保存·自动冻结（一九二批）：通道/模型真变了 → 换之前的状态自动冻成传承快照
        //（事件驱动、零AI调用、用户零操作）。动态 import 防循环依赖；失败绝不拦保存本身。
        const prev = get().roles.find((r) => r.id === id);
        const chanChanged = !!prev && (['transportMode', 'connectionId', 'model', 'subModel'] as const)
          .some((k) => k in patch && (patch as any)[k] !== (prev as any)[k]);
        const rotationKeys = ['sessionRotateOff', 'sessionRotateN', 'sessionRotateTokens', 'sessionRotateTokensOff', 'sessionCompactOff', 'sessionCompactTokens', 'sessionCompactRetryHours', 'coldRotateMins', 'coldRotateTokens', 'dailyMemoryChars', 'lightMemoryChars', 'roamMemoryChars'] as const;
        const rotationChanged = !!prev && rotationKeys.some((k) => k in patch && (patch as any)[k] !== (prev as any)[k]);
        // 思考档只把真正改动的字段交给读-改-写同步；本机修订号只认服务器确认值，未确认的本机快照不能随聊天反盖云端。
        const reasoningFields = !prev ? [] : ([['claudeEffort', 'claudeReasoningEffort'], ['gptEffort', 'gptReasoningEffort'], ['apiThinkingEnabled', 'apiThinkingEnabled']] as const)
          .filter(([, k]) => k in patch && (k === 'apiThinkingEnabled' ? (patch[k] === true) !== (prev[k] === true) : patch[k] !== prev[k]))
          .map(([field]) => field);
        const effectivePatch = rotationChanged && !('rotationSettingsRevision' in patch)
          ? { ...patch, rotationSettingsRevision: Date.now() }
          : patch;
        const synchronize: (() => void) & { rollback?: () => void } = chanChanged ? preparePrimaryMaintenanceSettingsChange(before, {
          ...before, roles: before.roles.map(r => r.id === id ? { ...r, ...effectivePatch } : r),
        }) : () => {};
        try { set((s) => ({
          roles: s.roles.map((r) => {
            if (r.id !== id) return r;
            const next = { ...r, ...effectivePatch };
            return { ...next, ...rememberRoleChannelSelection(next, s.apiConnections) };
          }),
        })); } catch (error) { synchronize.rollback?.(); throw error; }
        synchronize();
        if ('proactiveClosenessEnabled' in patch || 'fragileHeartEnabled' in patch || 'innerVoiceEnabled' in patch
            || 'roamActivities' in patch || 'gardenGamesEnabled' in patch || 'roamGroupChatEnabled' in patch
            || 'privateAsideOff' in patch || 'privateAsidePerDay' in patch) {
          const updated = get().roles.find((r) => r.id === id);
          if (updated) {
            if (!isSettingsArchiveIdbPrimary()) saveRoleInteractionPreferences(id, {
              proactiveClosenessEnabled: !!updated.proactiveClosenessEnabled,
              fragileHeartEnabled: !!updated.fragileHeartEnabled,
              innerVoiceEnabled: !!updated.innerVoiceEnabled,
              roamActivities: updated.roamActivities,
              gardenGamesEnabled: updated.gardenGamesEnabled,
              roamGroupChatEnabled: updated.roamGroupChatEnabled,
              privateAsideOff: updated.privateAsideOff,
              privateAsidePerDay: updated.privateAsidePerDay,
            }, localStorage, readSettingsArchiveWriteConfirmation());
          }
        }
        if (rotationChanged || 'rotationProfiles' in patch) {
          const updated = get().roles.find((r) => r.id === id);
          if (updated) void import('../utils/roleMemorySettingsSync').then((m) => m.syncRoleMemorySettings(updated)).catch(() => {});
          const subscription = get().subscriptionService;
          const legacyCli = updated?.transportMode === 'A' && !(subscription.baseUrl && subscription.apiKey);
          if (updated) void import('../utils/roleRotationSettingsSync').then((m) => m.syncRoleRotationSettings(updated, legacyCli)).catch(() => {});
        } else if ('initialBasePolicy' in patch) {
          // 初始底座与记忆预算同一条同步通道；不动换血设置。
          const updated = get().roles.find((r) => r.id === id);
          if (updated) void import('../utils/roleMemorySettingsSync').then((m) => m.syncRoleMemorySettings(updated)).catch(() => {});
        }
        if (reasoningFields.length && !('reasoningSettingsRevision' in patch)) {
          const updated = get().roles.find(r => r.id === id);
          if (updated) void import('../utils/roleReasoningSettings').then(m => m.saveRoleReasoningEdit(updated, reasoningFields, confirmed => {
            const current = get().roles.find(r => r.id === id);
            if (current && (current.reasoningSettingsRevision || 0) <= confirmed.reasoningSettingsRevision) get().updateRole(id, confirmed);
          })).catch(() => {});
        }
        if (chanChanged && prev) {
          import('../utils/personaLegacy').then((m) => m.autoFreezeOnChannelChange(prev)).catch(() => {});
          // 小幽灵自主行程在服务器有一份连接快照。任何入口（角色页、聊天侧栏快捷切GPT/Claude等）
          // 真正换线后都刷新已开启的那份配置；关闭状态不会被打开，也不会因此调用模型或新开行程。
          if (id === 'pet:home') {
            import('../utils/petConnections').then((m) => m.syncPetAutoConnectionIfEnabled()).catch(() => {});
          }
        }
      },
      deleteRole: (id) => {
        if (id === 'companion') return; // name不可删
        const before = get();
        const synchronize = preparePrimaryMaintenanceSettingsChange(before, { ...before, roles: before.roles.filter(r => r.id !== id) });
        try { set((s) => {
          const roles = s.roles.filter((r) => r.id !== id);
          // 二八三批·探子#3：把删掉的角色从所有群聊成员里剔除。
          const rooms = s.rooms.some((r) => r.memberIds?.includes(id))
            ? s.rooms.map((r) => (r.memberIds?.includes(id) ? { ...r, memberIds: r.memberIds.filter((x) => x !== id),
              groupRuntimeUpdatedAt: Math.max(Date.now(), (r.groupRuntimeUpdatedAt || 0) + 1),
              ...(r.memberIds.length === 1 ? { autonomousGroupChatEnabled: false, autonomousGroupChatUpdatedAt: Math.max(Date.now(), (r.autonomousGroupChatUpdatedAt || 0) + 1) } : {}),
            } : r))
            : s.rooms;
          return { roles, rooms, ...(s.currentAiId === id ? { currentAiId: 'companion' } : {}) };
        }); } catch (error) { synchronize.rollback(); throw error; }
        removeRoleInteractionPreferences(id);
          // 二〇四批：删角色时扫掉所有 per-role 的 localStorage 键——原来只清签名小环一个，其余
          // farming-/fishing-/office-/fresh-exp-/memory-checkup:/postcards- 等一大串成孤儿，
          // 反复建删逼近5MB配额后设置静默存不上。遍历一遍，键里带这个角色id的整批清掉。
          try {
            const kill: string[] = [];
            for (let i = 0; i < localStorage.length; i++) {
              const k = localStorage.key(i);
              if (k && (k.endsWith(`-${id}`) || k.endsWith(`:${id}`))) kill.push(k); // per-role键都是"前缀-id"/"前缀:id"，id是完整后缀，endsWith精确不误伤全局键
            }
            for (const k of kill) localStorage.removeItem(k);
          } catch { /* 清不掉也无妨 */ }
          if (before.currentAiId === id) {
            setDataCacheAi('companion');
            setCacheAi('companion');
          }
        synchronize();
      },
      setPage: (page) => {
        const current = get().currentPage;
        commitPageTransition(current, page, () => {
          set({
            currentPage: page,
            previousPage: MAIN_TABS.includes(page) ? null : current,
            sidebarOpen: false,
          });
        });
      },
      goBack: () => {
        const prev = get().previousPage;
        const current = get().currentPage;
        const target = prev || 'home';
        commitPageTransition(current, target, () => {
          if (prev) set({ currentPage: prev, previousPage: null });
          else set({ currentPage: 'home' });
        }, { back: true });
      },
      toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
      setSidebarOpen: (open) => set({ sidebarOpen: open }),
      setAvatar: (type, url) =>
        set((s) => ({
          avatar: { ...s.avatar, [type]: url },
        })),
      setUserProfile: (patch) =>
        set((s) => ({ userProfile: { ...s.userProfile, ...patch } })),
      setChatBackground: (url) => set({ chatBackground: url }),
      setHomeCover: (url) => set({ homeCover: url }),
      setMomentsBg: (url) => set({ momentsBg: url }),
      setDarkMode: (mode) => set({ darkMode: mode }),
      setAutoNightSchedule: (startMinute, endMinute) => {
        const current = get();
        // A malformed input must not silently rewrite the other endpoint (or
        // move an existing custom schedule to midnight). Keep the last valid
        // value and only fall back to the product default for an old archive.
        const previousStart = normalizeNightMinute(current.autoNightStartMinute, DEFAULT_NIGHT_START_MINUTE);
        const previousEnd = normalizeNightMinute(current.autoNightEndMinute, DEFAULT_NIGHT_END_MINUTE);
        const start = normalizeNightMinute(startMinute, previousStart);
        const end = normalizeNightMinute(endMinute, previousEnd);
        if (start === end) return;
        set({ autoNightStartMinute: start, autoNightEndMinute: end });
      },
      // A manual choice remains active until automatic switching is explicitly
      // enabled again. The former day-scoped override reverted at midnight.
      setManualDarkMode: (mode) => set({ darkMode: mode, autoNightMode: false, darkModeManualDay: '' }),
      toggleAutoNightMode: () => set((s) => ({ autoNightMode: !s.autoNightMode, darkModeManualDay: '' })),
      toggleTimeAmbient: () => set((s) => ({ timeAmbient: !s.timeAmbient })),
      setMotionEffects: (v) => set({ motionEffects: !!v }),
      setMinimalChatMode: (enabled) => set({ minimalChatMode: enabled, ...(enabled ? { currentPage: 'chat', previousPage: null } : {}) }),
      setCompactBottomNav: (enabled) => {
        saveCompactUiPreferences({ compactBottomNav: enabled });
        set({ compactBottomNav: enabled });
      },
      setVoiceInputMode: (mode) => set({ voiceInputMode: mode }),
      setCompactNavPosition: (position) => {
        saveCompactUiPreferences({ compactNavPosition: position });
        set({ compactNavPosition: position });
      },
      setCompactNavShortcuts: (pages) => {
        const next = [...new Set(pages.map((page) => String(page).trim()).filter(Boolean))].slice(0, MAX_COMPACT_NAV_SHORTCUTS);
        saveCompactUiPreferences({ compactNavShortcuts: next });
        set({ compactNavShortcuts: next });
      },
      setBarkKey: (key) => set({ barkKey: key }),
      toggleThinking: () => set((s) => ({ showThinking: !s.showThinking })),
      setSingleSummaryBudget: (budget) => set({ singleSummaryBudget: budget }),
      setBatchSummaryBudget: (budget) => set({ batchSummaryBudget: budget }),
      setStartupOmbreLimit: (n) => set({ startupOmbreLimit: n }),
      setStartupMemoryLimit: (n) => set({ startupMemoryLimit: n }),
      setStartupSessionLogLimit: (n) => set({ startupSessionLogLimit: n }),
      setStartupPendingLimit: (n) => set({ startupPendingLimit: n }),
      setCardBackground: (cardId, url) =>
        set((s) => ({ cardBackgrounds: { ...s.cardBackgrounds, [cardId]: url } })),
      setBarBackground: (bar, url) =>
        set(bar === 'top' ? { topBarBackground: url } : { bottomBarBackground: url }),
      clearCardBackground: (cardId) =>
        set((s) => {
          const { [cardId]: _, ...rest } = s.cardBackgrounds;
          return { cardBackgrounds: rest };
        }),
      setThemeColor: (key, value) =>
        set((s) => {
          const next = { ...s.themeColors, [key]: value };
          if (key === 'chat-top-bg' || key === 'status-bar-bg') {
            if (value) {
              next['chat-top-bg'] = value;
              next['status-bar-bg'] = value;
            } else {
              delete next['chat-top-bg'];
              delete next['status-bar-bg'];
            }
          }
          return {
            themeColors: next,
          };
        }),
      setTextColor: (key, value) =>
        set((s) => ({ textColors: { ...s.textColors, [key]: value } })),
      setBubbleColor: (key, value) =>
        set((s) => ({ bubbleColors: { ...s.bubbleColors, [key]: value } })),
      setPageBackground: (pageId, url) =>
        set((s) => ({ pageBackgrounds: { ...s.pageBackgrounds, [pageId]: url } })),
      clearPageBackground: (pageId) =>
        set((s) => {
          const { [pageId]: _, ...rest } = s.pageBackgrounds;
          return { pageBackgrounds: rest };
        }),
      setCardBorderColorDay: (color) => set({ cardBorderColorDay: color }),
      setCardBorderColorNight: (color) => set({ cardBorderColorNight: color }),
      setCardBorderWidth: (width) => set({ cardBorderWidth: width }),
      setSpaceViewAiId: (id) => set({ spaceViewAiId: id }),
      setPageRoleView: (pageKey, aiId) => {
        savePageRoleViewPreference(pageKey, aiId);
        set((s) => ({ pageRoleViews: { ...s.pageRoleViews, [pageKey]: aiId } }));
      },
      setFeatureRoleAware: (feature, roleId, aware) => set((s) => {
        const current = new Set(s.featureAwareRoleIds?.[feature] || []);
        if (aware) current.add(roleId); else current.delete(roleId);
        return { featureAwareRoleIds: { ...(s.featureAwareRoleIds || {}), [feature]: [...current] } };
      }),
      setSubscriptionService: (patch) => {
        const before = get();
        const synchronize = preparePrimaryMaintenanceSettingsChange(before, {
          ...before, subscriptionService: { ...before.subscriptionService, ...patch },
        });
        try { set((s) => ({ subscriptionService: { ...s.subscriptionService, ...patch } })); }
        catch (error) { synchronize.rollback(); throw error; }
        synchronize();
      },
      setRoamingChannel: (patch) => set(() => ({ ...patch })),
      setSystemAi: (patch) => set(() => ({ ...patch })),
      rolesEditTarget: null,
      setRolesEditTarget: (id) => set({ rolesEditTarget: id }),
      setAvatarSize: (size) => set({ avatarSize: Math.max(28, Math.min(56, size)) }),
      setChatFontSize: (size) => set({ chatFontSize: Math.max(12, Math.min(20, size)) }),
      setWatermarkDayOpacity: (opacity) => set({ watermarkDayOpacity: Math.max(0, Math.min(10, opacity)) }),
      setWatermarkNightOpacity: (opacity) => set({ watermarkNightOpacity: Math.max(0, Math.min(10, opacity)) }),
      setGlobalFontSize: (size) => set({ globalFontSize: Math.max(12, Math.min(28, size)) }),
      setFontScale: (scale) => set({ fontScale: Math.max(0.5, Math.min(2.0, Math.round(scale * 100) / 100)) }),
      setCardOpacity: (opacity) => set({ cardOpacity: Math.max(0, Math.min(1, Math.round(opacity * 100) / 100)) }),
      bubbleAlpha: 0.54,
      setBubbleAlpha: (v) => set({ bubbleAlpha: Math.max(0.25, Math.min(1, Math.round(v * 100) / 100)) }),
      barAlpha: 0.6,
      // null=回到"未定制"（各栏恢复原本观感，dock 维持默认磨砂）——给设置页"恢复默认"按钮用；数字照旧钳到 0.25~1
      setBarAlpha: (v) => set({ barAlpha: v == null ? null : Math.max(0.25, Math.min(1, Math.round(v * 100) / 100)) }),
      chatInputAlpha: 0.5,
      setChatInputAlpha: (v) => set({ chatInputAlpha: Math.max(0.1, Math.min(1, Math.round(v * 100) / 100)) }),
      setCardBgOpacity: (opacity) => set({ cardBgOpacity: Math.max(0, Math.min(1, Math.round(opacity * 100) / 100)) }),
      setTileOpacity: (opacity) => set({ tileOpacity: Math.max(0, Math.min(1, Math.round(opacity * 100) / 100)) }),
      tileLabelOpacity: 0.96,
      setTileLabelOpacity: (opacity) => set({ tileLabelOpacity: Math.max(0, Math.min(1, Math.round(opacity * 100) / 100)) }),
      setPwaName: (name) => set({ pwaName: name }),
      setPwaIcon: (icon) => set({ pwaIcon: icon }),
      addRelayTokenUsage: (usage, aiId) => {
        if (!usage || typeof usage !== 'object') return;
        const u = usage as any;
        const input = ledgerInputTokens(u), output = u.output_tokens ?? u.completion_tokens;
        const cacheRead = u.cache_read_input_tokens ?? u.prompt_tokens_details?.cached_tokens, cacheCreate = u.cache_creation_input_tokens;
        if (![input, output, cacheRead, cacheCreate].some(value => typeof value === 'number' && Number.isFinite(value) && value >= 0)) return;
        const n = (value: unknown) => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
        get().addTokenUsage(n(input), n(output),
          n(cacheRead), n(cacheCreate), aiId);
      },
      addTokenUsage: (input, output, cacheRead, cacheCreate, aiId) =>
        set((s) => {
          const next: any = {
            cumulativeTokens: {
              input: s.cumulativeTokens.input + input,
              output: s.cumulativeTokens.output + output,
              cacheRead: s.cumulativeTokens.cacheRead + cacheRead,
              cacheCreate: s.cumulativeTokens.cacheCreate + cacheCreate,
            },
          };
          // 有角色 id 就同时记进该角色的分账（缺省=老调用，只进总账，不丢数）。
          if (aiId) {
            const cur = s.tokensByAi[aiId] || { input: 0, output: 0, cacheRead: 0, cacheCreate: 0 };
            next.tokensByAi = {
              ...s.tokensByAi,
              [aiId]: {
                input: cur.input + input,
                output: cur.output + output,
                cacheRead: cur.cacheRead + cacheRead,
                cacheCreate: cur.cacheCreate + cacheCreate,
              },
            };
            // 同一笔再记进"按天流水"（设置页每日/每月用量图的数据源）。
            // 上线前的老账没有日期，界面上归"更早"（= tokensByAi 总数 − 按天流水之和）。
            const day = bjDayKey(); // 三六二〇批：北京日键(读侧 ChatWindow 顶栏/设置页图表同批同换)
            const roleDays = { ...((s.tokenDaily || {})[aiId] || {}) };
            const dc = roleDays[day] || { input: 0, output: 0, cacheRead: 0, cacheCreate: 0 };
            roleDays[day] = {
              input: dc.input + input,
              output: dc.output + output,
              cacheRead: dc.cacheRead + cacheRead,
              cacheCreate: dc.cacheCreate + cacheCreate,
            };
            // 防止无限膨胀：每角色最多留 400 天，超了裁最旧的（YYYY-MM-DD 字典序=时间序）。
            const keys = Object.keys(roleDays);
            if (keys.length > 400) {
              keys.sort();
              for (const k of keys.slice(0, keys.length - 400)) delete roleDays[k];
            }
            next.tokenDaily = { ...(s.tokenDaily || {}), [aiId]: roleDays };
          }
          return next;
        }),
      // 恢复所有主题为默认（F5·0717体检修）：**只**重置外观/主题字段。
      // 以前这里混进了通道与视图配置——subscriptionService(桥接地址+密钥)、roamingConnectionId/Model(漫游通道)、
      // systemAi 四项(系统AI主+保底)、spaceViewAiId/pageRoleViews(各页"看哪个角色")——恢复个配色，
      // 后台摘要/漫游通道全被清成未配置，属于误伤，已全部摘出去（恢复主题不该动通道/视图）。
      // 五八八批：默认方案改为「薄荷冰川」——恢复默认=回到出厂薄荷整套
      // （配色/气泡/材质/内置壁纸，正本在 utils/mintFrostDefaults.ts），字号/头像尺寸仍回各自默认。
      resetThemeToDefaults: () =>
        set({
          ...(cloneMintFrostDefaultState() as any),
          // 三六七〇批：恢复出厂=回薄荷整套，开屏水波户口一并回 mint
          // （户口键不在薄荷数据正本里，见 mintFrostDefaults.ts 注）。
          launchWater: 'korean-dot',
          avatarSize: 40,
          chatFontSize: 15,
          globalFontSize: 16,
          fontScale: 1.0,
          pageBgOpacity: 1,
          pendingMintDefaultImages: false,
        }),
      // 五八八批：全新安装（本机无 fall-app 存档）直接以"已应用薄荷冰川"出厂。
      // 必须放在状态字面量最后，才能覆盖上面的经典空默认；老档由 migrate v47 处理。
      // 三六七〇批：出厂即带开屏水波户口（老档的户口由 migrate v49 落籍）。
      ...(FRESH_INSTALL_MINT ? ({ ...cloneMintFrostDefaultState(), launchWater: 'korean-dot' } as any) : {}),
    }); },
    {
      name: 'fall-app',
      // 底图/图标(base64 大块)不进 localStorage(全站才~5MB,几张图就挤爆整个设置存储)，
      // 单独存 IndexedDB(见文件底部 IMG_FIELDS 引导代码)。老库里已存的图第一次启动会自动搬家。
      partialize: (s) => {
        const rest = persistableAppState(s as any);
        // The helper already follows this list; retain the canonical local loop
        // as a second guard and as an auditable persistence contract.
        for (const f of IMG_FIELDS) delete rest[f];
        return rest;
      },
      // 四〇六批：设置主档写满时先只回收最旧的 `*-data-*` 页面镜像缓存并重试。
      // 页面缓存可从服务器重新取得；聊天/记忆/收藏/角色/底图/补写箱等本机唯一数据绝不清。
      // 自愈仍失败才广播存储横幅，避免每改一个小开关都反复误报。
      // 三八五〇批：回收后仍写不进＝zustand 静默吞错——内存看着改好了、盘上还是旧档，关App即回档
      //（用户主诉「模糊度等设置随关App被取消」的病根；四〇八批只给「收起底栏」保了单字段小档）。
      // 现在每次写盘无论成败都把整包送进 IDB 影子（写败=立即+武装救援；写成=防抖追平），
      // 启动时武装在案且影子更新就用影子 rehydrate 接管——设置从此不再静默丢档。详 settingsArchiveGuard.ts。
      storage: createJSONStorage(() => ({
        getItem: (name: string) => {
          const override = peekShadowOverrideRaw();
          if (override !== null && name === SETTINGS_ARCHIVE_KEY) return override;
          const raw = localStorage.getItem(name);
          return name === SETTINGS_ARCHIVE_KEY ? readArchiveWithCommittedMode(raw) : raw;
        },
        setItem: (name: string, value: string) => {
          assertSettingsEpochWritable();
          const result = name === SETTINGS_ARCHIVE_KEY && isSettingsArchiveIdbPrimary()
            ? { ok: false as const, error: undefined }
            : setLocalStorageWithCacheRecovery(localStorage, name, value);
          const pending = recordSettingsArchiveWrite(value, result.ok);
          if (!result.ok) void Promise.resolve(pending).then((saved) => {
            if (saved?.ok || saved?.current === false) return;
            // 一〇一七批：影子落盘遇 15 秒一次性超时（2026-10-16 22:11 真机遥测 idb-transaction-timeout）时，
            // 同一份内容再记一次写（连接已退、会重开）；只有第二次也失败才报横幅。按键 put 幂等，不会多存一份。
            const retryable = /^idb-(transaction-timeout|open-timeout)/.test(String((saved?.error as Error)?.message || saved?.error || ''));
            const report = (error: unknown) => notifyStorageFull(error || result.error, '设置', true, error ? 'indexedDB' : 'localStorage');
            if (!retryable) { report(saved?.error); return; }
            void Promise.resolve(recordSettingsArchiveWrite(value, false)).then((again) => {
              if (again?.ok || again?.current === false) return;
              report(again?.error);
            });
          });
        },
        removeItem: (name: string) => localStorage.removeItem(name),
      })),
      // 升级版本号 = 强制让"改了默认值的设置"在老浏览器上也生效。
      // 不写 version/migrate 时，浏览器 localStorage 里的旧值会一直盖过新代码默认值，
      // 表现就是"我更新了你却看不见"。每次要让某个被持久化的设置默认值生效，就 +1 这里。
      // Keep the literal in this canonical persistence declaration: several
      // compatibility audits intentionally read it without executing TS.
      version: 56,
      migrate: (persisted: any, fromVersion: number) => {
        const s = (persisted || {}) as any;
        // v56（六五二〇追补）：聊天富内容出厂默认全部可见。HTML/CSS、文件、字号/颜色本来已默认开，
        // 本次把此前唯一默认关闭的公式渲染也统一开启。旧档里的 false 无法区分“沿用旧默认”和
        // “曾手动关闭”，因此按用户本次明确裁决只在这次升级时翻开；升级后仍可随时手动关闭。
        // 显式关闭过高级渲染或 JavaScript 的选择不覆盖，TavoJS 写操作确认也继续默认保留。
        if (fromVersion < 56) {
          if (s.advancedRenderEnabled === undefined) s.advancedRenderEnabled = true;
          if (s.advancedRenderJavascript === undefined) s.advancedRenderJavascript = 'auto';
          if (s.tavoJsConfirm === undefined) s.tavoJsConfirm = true;
          s.formulaRenderEnabled = true;
        }
        // v54（八二五澄澜夜色返工）：逐键升级仍等于上一版内置值的夜间色；白天和用户手调值不动。
        // 纯显示层迁移，不读写消息、统一记忆、模型通道、会话或缓存阈值。
        if (fromVersion < 54) upgradeChenglanNightPaletteV2(s);
        // v55（八二五澄澜夜色二次返工）：把与深海壁纸过度同色的 v54 UI 逐键换成
        // 雾紫灰冷玻璃。与 v54 改同一组键，故必须排在 v54 之后；白天、用户手调色和业务数据不动。
        if (fromVersion < 55) upgradeChenglanNightPaletteV3(s);
        // v53：轮换设置改为 normal/light/game 三份独立档案。这里故意零写入：
        // 旧五个标量仍是用户当前正本，未单独编辑的模式只在运行时继承；任何升级、恢复、
        // 模式切换都无权猜测用户想要的数字，更不能再次写成 4万/5分/3万。
        // v49（三六七〇批）：开屏水波身份从"themeColors 里的珍珠指纹"升为显式户口 launchWater。
        // 指纹会被纯配色色板应用时的整包 themeColors 替换无声洗掉（蓝水波变米色的根因）；
        // 户口一次落籍后只随"整套换装"迁移（applyScheme 完整方案分支），换色板永不再动开屏。
        // 落籍规则=index.html 引导脚本的原判据原样：带珍珠指纹或从未自定义过配色 → mint。
        if (fromVersion < 49 && s.launchWater !== 'mint' && s.launchWater !== 'classic') {
          const neverCustomized = (!s.themeColors || Object.keys(s.themeColors).length === 0)
            && (!s.themeColorsNight || Object.keys(s.themeColorsNight).length === 0);
          s.launchWater = (s.themeColors?.['pearl-material'] || s.themeColorsNight?.['pearl-material'] || neverCustomized)
            ? 'mint'
            : 'classic';
        }
        // v47（第五八八批）：默认方案=薄荷冰川。只迁移"从未自定义过配色"的老档
        // （themeColors 与 themeColorsNight 都是空对象——出厂经典米色其实就是这两个空集）。
        // 用户改过任何一个颜色键、或应用过任何方案（含薄荷本身）都非空，一律不动；
        // 自定义过气泡色（与出厂默认不一致）时保留用户气泡，只上薄荷的页面/材质配色；
        // 图类字段（内置壁纸）不在这里写——IDB 底图引导会把老档存过的空值合并回来盖掉，
        // 改用 pendingMintDefaultImages 标记，引导完成后只补仍为空的图槽（见文件底部）。
        if (fromVersion < 47) {
          const dayEmpty = !s.themeColors || Object.keys(s.themeColors).length === 0;
          const nightEmpty = !s.themeColorsNight || Object.keys(s.themeColorsNight).length === 0;
          if (dayEmpty && nightEmpty) {
            const mintPatch = cloneMintFrostColorOnlyState();
            const bubblesFactory = JSON.stringify(s.bubbleColors ?? DEFAULT_BUBBLE_COLORS) === JSON.stringify(DEFAULT_BUBBLE_COLORS)
              && JSON.stringify(s.bubbleColorsNight ?? DEFAULT_BUBBLE_COLORS) === JSON.stringify(DEFAULT_BUBBLE_COLORS);
            if (!bubblesFactory) {
              delete mintPatch.bubbleColors;
              delete mintPatch.bubbleColorsNight;
            }
            const borderFactory = (s.cardBorderColorDay === undefined || s.cardBorderColorDay === 'rgba(160, 138, 108, 0.6)')
              && !s.cardBorderColorNight
              && (s.cardBorderWidth === undefined || s.cardBorderWidth === 1.5);
            if (!borderFactory) {
              delete mintPatch.cardBorderColorDay;
              delete mintPatch.cardBorderColorNight;
              delete mintPatch.cardBorderWidth;
            }
            Object.assign(s, mintPatch);
            s.pendingMintDefaultImages = true;
          }
        }
        // v44（第五四一批）：只把精确命中的薄荷冰川旧内置昼夜路径迁到 1:3 长图。
        // 用户上传图、其它方案、透明度、聊天/角色/共同记忆与 Provider 设置一项不碰。
        if (fromVersion < 44) {
          const upgradeMap = (value: any) => value && typeof value === 'object'
            ? Object.fromEntries(Object.entries(value).map(([key, image]) => [key, upgradeBuiltInThemeWallpaper(image)]))
            : value;
          // 一四八〇批：这三个字段属 IMG_FIELDS（partialize 剥出 localStorage、本体在 IDB），
          // <v44 老档案迁移时读到的必是 undefined——此前无条件赋值会把「显式 undefined 键」
          // 写进迁移结果，浅合并时清掉默认 {}，首帧渲染 pageBackgrounds[slot] 直接 TypeError
          // 崩整棵树（真机错误账 2026-08-12T10:40Z 实锤，恢复旧备份的真实用户同样可踩中）。
          // 字段缺席时保持缺席，让默认值活下来；有真值（远古档案图曾在 localStorage）照常升级。
          if (s.chatBackground !== undefined) s.chatBackground = upgradeBuiltInThemeWallpaper(s.chatBackground);
          if (s.pageBackgrounds !== undefined) s.pageBackgrounds = upgradeMap(s.pageBackgrounds);
          if (s.imagesNight !== undefined) s.imagesNight = upgradeMap(s.imagesNight);
          if (Array.isArray(s.roles)) s.roles = s.roles.map((role: any) => role
            ? { ...role, chatBackground: upgradeBuiltInThemeWallpaper(role.chatBackground) }
            : role);
          if (Array.isArray(s.rooms)) s.rooms = s.rooms.map((room: any) => room
            ? { ...room, chatBackground: upgradeBuiltInThemeWallpaper(room.chatBackground) }
            : room);
        }
        // ⚠️ migrate 链的真实约定（二〇三批把注释改准，别被误导）：**只有写同一字段的分支必须按版本升序**——
        // 目前唯一同字段冲突是 globalFontSize（v<3=20 / v<6=16），所以这三条最老的挪到链首保证"先20后16"；
        // 其余分支互不碰同字段，主体按"新的在上"排（阅读习惯），顺序无所谓。
        // 新加分支时自查一句：改的字段有没有别的分支也在改？有→必须排在它之后（版本高的在后）。
        // v43（第五〇三批）：新增可编辑身份世界书与结构化用户资料。只给“缺字段”的老角色补公开默认，
        // 已有人设/persona、用户资料、消息、统一记忆、通道和缓存阈值一项不覆盖。世界书属于稳定system，
        // 升级后下一句只发生一次受控systemHash变化；以后只有用户点保存才会再变化。
        if (fromVersion < 43) {
          s.userProfile = normalizeUserProfile(s.userProfile);
          if (Array.isArray(s.roles)) {
            s.roles = s.roles.map((r: any) => r && r.identityWorldbook === undefined
              ? { ...r, identityWorldbook: cloneDefaultIdentityWorldbook() }
              : r);
          }
        }
        // v40（四八八批）：用户明确name验收模型必须是Opus。v39为了止损给空模型补成Sonnet；
        // 本次只把nameA路的“空值或v39默认Sonnet”迁到Opus 4.6。已经选择其它模型的角色不碰，
        // 用户升级后仍可手动换模型；不改消息、统一记忆、缓存前缀、会话换血或任何阈值。
        if (fromVersion < 40 && Array.isArray(s.roles)) {
          s.roles = s.roles.map((r: any) => {
            if (r?.id !== 'companion' || r.transportMode !== 'A') return r;
            const model = String(r.subModel || '').trim();
            return !model || model === 'claude-sonnet-4-6'
              ? { ...r, subModel: DEFAULT_CLAUDE_SUB_MODEL }
              : r;
          });
        }
        // v39（四八七批）：旧A路在subModel为空时会启动项目目录Claude Code。一次普通短句被扩成
        // 17轮工具调用并消耗13%五小时额度。所有历史nameA路空模型明确迁到官方bridge默认模型；
        // 不改角色id、消息、统一记忆、system缓存、会话换血数值或用户已选择的其它模型。
        if (fromVersion < 39 && Array.isArray(s.roles)) {
          s.roles = s.roles.map((r: any) => r?.id === 'companion' && r.transportMode === 'A' && !String(r.subModel || '').trim()
            ? { ...r, subModel: DEFAULT_CLAUDE_SUB_MODEL }
            : r);
        }
        // v42（第四九六批线上补验）：官网已列出GPT-5.6家族，但当前ChatGPT订阅的官方model/list
        // 只接受gpt-5.6-sol固定ID；通用简称会400。它与v39/v40同写subModel，故按版本升序放在二者之后。
        // 只迁移A路订阅角色这两个旧简称，API中转不碰。
        if (fromVersion < 42 && Array.isArray(s.roles)) {
          s.roles = s.roles.map((r: any) => r?.transportMode === 'A'
            ? { ...r, subModel: canonicalChatGptSubscriptionModelId(r.subModel) }
            : r);
        }
        // v36（四四九批）：再收口一次已经升到v35但仍残留实底的设备。
        // 上一版只覆盖v34及更早；部分PWA可能先保存了v35，再继续沿用bubbleAlpha=1，
        // 于是新用户/角色气泡共同不挂bubble-frost。只要不是用户明确选的0px清玻璃，
        // 仍把这类旧实底回到54%+13px；升级完成后用户再手动选100%仍会被尊重。
        // v35（四三六批）：修复旧设备/旧方案把气泡透明度留在100%后，
        // MessageBubble不再挂bubble-frost、导致用户与角色的新气泡同时退成实色片的问题。
        // 这是显示层迁移，不读写消息、缓存、记忆、Claude会话或通道；只有用户明确把模糊度设为0px
        // 时才保留100%清玻璃（该值是设置页唯一的明确“不要模糊”选择）。
        if (fromVersion < 36 && Number(s.bubbleAlpha) >= 0.99 && s.bubbleBlurPx !== 0) {
          s.bubbleAlpha = 0.54;
        }
        // v34（四二四批）：只新增外观参数。不同底图的模糊度用两个轻量字典保存；
        // 气泡/卡片阴影分闸但默认100%保持升级前观感。消息、缓存、记忆、Claude会话与通道一项不碰。
        if (fromVersion < 34) {
          s.imageBlurDay = s.imageBlurDay && typeof s.imageBlurDay === 'object' ? s.imageBlurDay : {};
          s.imageBlurNight = s.imageBlurNight && typeof s.imageBlurNight === 'object' ? s.imageBlurNight : {};
          s.bubbleShadowStrength = typeof s.bubbleShadowStrength === 'number' ? s.bubbleShadowStrength : 1;
          s.cardShadowStrength = typeof s.cardShadowStrength === 'number' ? s.cardShadowStrength : 1;
        }
        // v31（四一五批）：只迁移仍精确等于旧“薄荷冰川”内置值的外观项。
        // 用户自己调过的透明度/模糊度/顶部颜色全部尊重；缓存、消息、记忆和通道字段一项不碰。
        if (fromVersion < 31) {
          const day = s.themeColors || {};
          const night = s.themeColorsNight || {};
          if (day['pearl-material'] || night['pearl-material']) {
            const dayBubbles = s.bubbleColors || {};
            const nightBubbles = s.bubbleColorsNight || {};
            if (s.bubbleAlpha === 0.78) s.bubbleAlpha = 0.58;
            if (s.bubbleBlurPx === 16) s.bubbleBlurPx = 8;
            if (dayBubbles.userBg === '#D7E9E9') dayBubbles.userBg = '#C5E4E2';
            if (dayBubbles.userBorder === '#F8FFFF') dayBubbles.userBorder = 'rgba(250, 255, 255, 0.62)';
            if (dayBubbles.assistantBg === '#EDF1F4') dayBubbles.assistantBg = '#F0F2F4';
            if (dayBubbles.assistantBorder === '#FFFFFF') dayBubbles.assistantBorder = 'rgba(255, 255, 255, 0.68)';
            if (nightBubbles.userBg === '#7489A5') nightBubbles.userBg = '#557D87';
            if (nightBubbles.userBorder === '#DCE8F3') nightBubbles.userBorder = 'rgba(220, 239, 242, 0.48)';
            if (nightBubbles.assistantBg === '#68758F') nightBubbles.assistantBg = '#69758F';
            if (nightBubbles.assistantBorder === '#C6D2E3') nightBubbles.assistantBorder = 'rgba(224, 233, 246, 0.44)';
            if (day['chat-top-bg'] === '#E7EDF2') day['chat-top-bg'] = '#D6E1E6';
            if (day['status-bar-bg'] === '#DDE6EC') day['status-bar-bg'] = '#D6E1E6';
            if (day['bar-top-bg'] === '#E7EDF2') day['bar-top-bg'] = '#D6E1E6';
            if (night['chat-top-bg'] === '#748197') night['chat-top-bg'] = '#46526C';
            if (night['status-bar-bg'] === '#3A465F') night['status-bar-bg'] = '#46526C';
            if (night['bar-top-bg'] === '#6B778D') night['bar-top-bg'] = '#46526C';
          }
        }
        // v32（四一七批）：薄荷冰川从“偏白塑料层”收成轻薄磨砂。
        // 仍只改精确等于上一版内置推荐值的外观项；用户手调值、缓存、消息、记忆和通道完全不碰。
        // 这段必须放在 v31 之后：老于 v31 的设备要先从 0.78 迁到 0.58，再从 0.58 迁到 0.42。
        if (fromVersion < 32) {
          const day = s.themeColors || {};
          const night = s.themeColorsNight || {};
          if (day['pearl-material'] || night['pearl-material']) {
            const dayBubbles = s.bubbleColors || {};
            const nightBubbles = s.bubbleColorsNight || {};
            if (s.cardOpacity === 0.76) s.cardOpacity = 0.66;
            if (s.cardBgOpacity === 0.38) s.cardBgOpacity = 0.3;
            if (s.tileOpacity === 1) s.tileOpacity = 0.68;
            if (s.dockOpacity === 0.76) s.dockOpacity = 0.7;
            if (s.bubbleAlpha === 0.58) s.bubbleAlpha = 0.42;
            if (s.barAlpha === 0.72) s.barAlpha = 0.66;
            if (day['send-btn'] === '#5FC8BC') day['send-btn'] = '#7FA4B5';
            if (night['send-btn'] === '#78CDBF') night['send-btn'] = '#8EA9BF';
            if (dayBubbles.userBg === '#C5E4E2') dayBubbles.userBg = '#DCEBED';
            if (dayBubbles.userBorder === 'rgba(250, 255, 255, 0.62)') dayBubbles.userBorder = 'rgba(250, 255, 255, 0.44)';
            if (dayBubbles.assistantBg === '#F0F2F4') dayBubbles.assistantBg = '#F2F5F7';
            if (dayBubbles.assistantBorder === 'rgba(255, 255, 255, 0.68)') dayBubbles.assistantBorder = 'rgba(255, 255, 255, 0.5)';
            if (nightBubbles.userBg === '#557D87') nightBubbles.userBg = '#688792';
            if (nightBubbles.userBorder === 'rgba(220, 239, 242, 0.48)') nightBubbles.userBorder = 'rgba(220, 239, 242, 0.34)';
            if (nightBubbles.assistantBg === '#69758F') nightBubbles.assistantBg = '#7B879C';
            if (nightBubbles.assistantBorder === 'rgba(224, 233, 246, 0.44)') nightBubbles.assistantBorder = 'rgba(224, 233, 246, 0.32)';
          }
        }
        // v30（四一三批）：输入框成为独立磨砂悬浮面，不能再借用整套UI栏参数。
        // 老设备补推荐的64%表面显色与18px模糊；只新增外观字段，不碰任何通道/消息/记忆设置。
        if (fromVersion < 30) {
          s.chatInputAlpha = 0.64;
          s.chatInputBlurPx = 18;
        }
        // v32（四一八批）：薄荷输入面要能真正看见气泡从后方经过。
        // 放在 v30 之后，确保更老设备先补齐旧默认再选择性迁移；非薄荷主题和手调值不动。
        if (fromVersion < 32) {
          const day = s.themeColors || {};
          const night = s.themeColorsNight || {};
          if (day['pearl-material'] || night['pearl-material']) {
            if (s.chatInputAlpha === 0.64) s.chatInputAlpha = 0.5;
            if (s.chatInputBlurPx === 18) s.chatInputBlurPx = 14;
          }
        }
        // v33（四二〇批）：用户把真机截图中的这套数值指定为“所有内置方案＋经典默认”的统一材质基线。
        // 这是一次明确的全局外观换底，因此老设备当前主题也统一迁到同一组值；只写主题显示字段，
        // 不碰消息、记忆、缓存、Claude会话/通道、模型或任何额度相关设置。
        if (fromVersion < 33) {
          s.watermarkDayOpacity = 0.3;
          s.watermarkNightOpacity = 0.22;
          s.cardOpacity = 0.66;
          s.cardBgOpacity = 0.3;
          s.tileOpacity = 0.68;
          s.tileLabelOpacity = 0.96;
          s.dockOpacity = 0.66;
          s.bubbleAlpha = 0.54;
          s.barAlpha = 0.66;
          s.chatInputAlpha = 0.5;
          s.bubbleBlurPx = 13;
          s.barBlurPx = 18;
          s.chatInputBlurPx = 14;
          s.tileBlurPx = 16;
          s.cardBlurPx = 18;
        }
        // v45（第五四二批）：用户按iPhone真机截图明确把全局UI栏透明度设为60%。
        // 必须放在所有旧barAlpha迁移之后，确保已持久化为66%/100%的设备也一次迁到本次选择；
        // 只改显示字段，不碰消息、Provider缓存、会话、统一记忆或设备订阅。
        if (fromVersion < 45) {
          s.barAlpha = 0.6;
        }
        // v29（三九七批）：线上758条活跃重要记忆只靠“总榜前40”覆盖5.28%，换种说法时更依赖语义线。
        // 向量召回改为主库默认基础能力；它走轻量BGE，不走Claude额度，也不扩大最终6条动态记忆预算。
        // 老设备统一开启，设置里仍可随时手动关闭。
        if (fromVersion < 29) {
          s.vectorRetrieval = true;
        }
        // v28（第三一六批）：有证据的联想与同事件情节化已成为统一大脑默认能力。
        // 老设备也统一开启；仍保留设置开关，用户可以随时关闭。
        if (fromVersion < 28) {
          s.memoryGraphRecall = true;
          s.memoryEpisodes = true;
        }
        // v<2：修掉"双重放大"导致的排版松散/左右能拉——根字号倍率拉回基准。
        if (fromVersion < 2) {
          s.fontScale = 1.0; // 根字号回到 16px（之前 1.15）
        }
        // v<3：把"页面缩放"基准设为用户选定的甜点值 20（设置里显示 100%、实际 zoom 1.25）。
        if (fromVersion < 3) {
          s.globalFontSize = 20;
        }
        // v<4：记忆折纸参数设为"常年聊+保质量+省钱"的推荐默认值（无硬上限，可随便改）。
        if (fromVersion < 4) {
          s.memoryDistillEvery = 12;
          s.memoryKeepRecent = 8;
          s.memoryFoldThreshold = 60;
          s.memoryFoldBatch = 12;
          s.memoryHighImportance = 7;
        }
        // v27（二〇二批）：像素主题方案已按用户要求下线。已应用像素构建的设备存档版本是26，
        // 所以这里必须是27才追得上它们；统一安全退回默认主题——只回退结构皮肤(themeSkin)，
        // 不动用户自己上传的图和其他主题设置。
        // 一二二〇批：'polar'（极地记录）是合法在册皮肤，洗档白名单放行，未来版本升档不再误伤。
        // 五〇三〇批：'farm'（像素农场）同席入册；旧 'pixel-life' 残值仍在洗回 default 之列。
        if (fromVersion < 27 || (s.themeSkin !== 'default' && s.themeSkin !== 'polar' && s.themeSkin !== 'farm' && s.themeSkin !== 'celestial' && s.themeSkin !== 'linen' && s.themeSkin !== 'starline')) {
          s.themeSkin = 'default';
        }
        // v<25（一九〇批·用户点名"默认白天四芒星应是米白不是黄"）：注册表默认早已是米白#f4eede，
        // 但老存档里从旧默认/旧方案带下来的茶金#c8a470会永远盖住新默认（persist版本号坑教科书案例）。
        // 只精确匹配旧默认值，自己调过别的颜色（含静谧花纹的金星）一律不碰。
        if (fromVersion < 25) {
          if (s.themeColors && s.themeColors['star-decor'] === '#c8a470') s.themeColors['star-decor'] = '#f4eede';
        }
        // v<24：记忆老化压缩改默认开（2026-07-13 用户定调"省token优先"——AionsHome 头牌省token招，
        // 只压30天+低重要度、重要/永不忘不碰、原件归档不删；同批上了"回溯原文"保险网(问细节时按需捞回原文)，
        // 折狠了细节也找得回，可以放心开）。老设备一律翻开；不想要的在 设置→记忆与缓存→存记忆 一键关回。
        if (fromVersion < 24) {
          s.memoryAgeCompress = true;
        }
        // v<23：静谧花纹按钮细节修（用户 07-11 指认）——只精确匹配方案旧值，自己改过的不碰：
        // ①夜间聊天钮：青色外圈→浅灰、补内圈浅灰（原内圈是 CSS 默认金线）；
        // ②白天聊天钮：深灰内芯→暖瓷米白（配灰外圈+金星芒才不是一坨深色）；
        // ③白天漫游大按钮：新调色项 roam-cta 给回茶金（原来灰强调色混硬编码深金=脏渐变）。
        if (fromVersion < 23) {
          const n = s.themeColorsNight;
          if (n && typeof n === 'object' && n['orb-ring'] === '#3FC6CB') {
            n['orb-ring'] = '#9EA0A4';
            if (!n['orb-inner-ring']) n['orb-inner-ring'] = '#84868B';
          }
          const d = s.themeColors;
          if (d && typeof d === 'object' && d.cream === '#F5F2EB' && d['nav-orb'] === '#706C65') {
            d['nav-orb'] = '#EBE6DB';
            if (!d['orb-inner-ring']) d['orb-inner-ring'] = '#C9C5BB';
            if (!d['roam-cta']) d['roam-cta'] = '#C8AA6A';
          }
        }
        // v<22：静谧花纹夜间 v3（用户纹身参考图：纯黑+银灰+一道亮青）。已应用过旧炭灰版的就地整套升级。
        // 识别指纹 = 旧方案的 cream+brown 组合（v21 前后都命中）；用户没应用过方案的完全不受影响。
        if (fromVersion < 22 && s.themeColorsNight && typeof s.themeColorsNight === 'object') {
          const n = s.themeColorsNight as Record<string, string>;
          if (n.cream === '#2A2A2E' && n.brown === '#E6E6E6') {
            s.themeColorsNight = { ...QUIET_NIGHT_V3 };
            if (s.textColorsNight && s.textColorsNight['page-title'] === '#E6E6E6') s.textColorsNight['page-title'] = '#DEDEE1';
            const b = s.bubbleColorsNight;
            if (b && b.userBg === '#3A3A40' && b.assistantBg === '#303035') s.bubbleColorsNight = { ...QUIET_NIGHT_V3_BUBBLES };
            if (s.cardBorderColorNight === 'rgba(155, 155, 159, 0.22)') s.cardBorderColorNight = QUIET_NIGHT_V3_CARD_BORDER;
          }
        }
        // v<21：聊天正文默认字号 16→15（用户点名）。只迁老默认值：用户自己调过别的字号就不动。
        if (fromVersion < 21 && (s.chatFontSize == null || s.chatFontSize === 16)) {
          s.chatFontSize = 15;
        }
        // v<21：已应用过旧版「静谧花纹」夜间配色的，就地升级——荧光青外圈→雾青、补 text-bright
        // （只精确匹配旧方案的值，用户自己改过的颜色不碰）。
        if (fromVersion < 21 && s.themeColorsNight && typeof s.themeColorsNight === 'object') {
          const n = s.themeColorsNight as Record<string, string>;
          if (n['orb-ring'] === '#00B8C4') n['orb-ring'] = '#6FA3A8';
          if (n.cream === '#2A2A2E' && n.brown === '#E6E6E6' && !n['text-bright']) n['text-bright'] = '#E6E6E6';
        }
        // v<20：用户点名改名——订阅连接「re 4.6s」是 ReClaude 时代起的名，桥接背后已换成官方账号，
        // 统一改成「Claude官方」，模型列表不再迷惑。只动名字，不动 baseUrl/key/model。
        if (fromVersion < 20 && Array.isArray(s.apiConnections)) {
          for (const c of s.apiConnections) {
            if (c && typeof c.name === 'string' && c.name.trim() === 're 4.6s') c.name = 'Claude官方';
          }
        }
        // v<19：新增按角色×按天的 token 用量流水。老库没这字段补空对象，防 addTokenUsage/统计图读 undefined。
        if (fromVersion < 19 || !s.tokenDaily) {
          s.tokenDaily = s.tokenDaily || {};
        }
        // v<18：配色分白天/夜晚两套——老的单套值保留为白天(themeColors 等原字段不动)，
        // 夜间三套新字段补空默认(空=走夜间 CSS 默认)，防老库读到 undefined。
        if (fromVersion < 18) {
          s.themeColorsNight = s.themeColorsNight || {};
          s.textColorsNight = s.textColorsNight || {};
          s.bubbleColorsNight = s.bubbleColorsNight || { userBg: '', userText: '', assistantBg: '', assistantText: '' };
        }
        // v<17：主题定制大改——新增聊天顶/底栏与 dock 的"图+透明度"字段，老库补默认值防 undefined。
        if (fromVersion < 17) {
          s.dockOpacity = typeof s.dockOpacity === 'number' ? s.dockOpacity : 1;
          s.chatTopBarImg = s.chatTopBarImg || '';
          s.chatTopBarOpacity = typeof s.chatTopBarOpacity === 'number' ? s.chatTopBarOpacity : 1;
          s.chatBottomBarImg = s.chatBottomBarImg || '';
          s.chatBottomBarOpacity = typeof s.chatBottomBarOpacity === 'number' ? s.chatBottomBarOpacity : 1;
        }
        // v<16：把用户认可的「缩放88% / 白天底纹600%」烘进代码基数(font 14.08、wmDay×1.32)，
        // 这里把持久化的自定义值重置回 1.0，使滑块回到 100% 为默认、观感不变。
        if (fromVersion < 16) {
          s.fontScale = 1.0;
          s.watermarkDayOpacity = 1.0;
        }
        // v<15：配色体系改「淡紫」，正式写进代码默认令牌(index.css)。删掉本地 themeColors 里这6个调色板键，
        // 让代码默认接管、换设备也一致；不动 bubbleColors/背景等其它自定义。
        if (fromVersion < 15 && s.themeColors && typeof s.themeColors === 'object') {
          for (const k of ['cream', 'cream-dark', 'brown', 'brown-light', 'accent', 'accent-dim']) {
            delete s.themeColors[k];
          }
        }
        // v<14：自动二次折叠默认关。它反复压缩旧记忆造成过几百条重复的大乱，强制现有设备也关掉(需要时手动折)。
        if (fromVersion < 14) {
          s.memoryAutoFold = false;
        }
        // v<13：正则从"一条=一个正则"改成"一组=多个条目"。老的单条包成只有一个条目的组。
        if (fromVersion < 13 && Array.isArray(s.regexScripts)) {
          s.regexScripts = s.regexScripts.map((r: any) => (r && Array.isArray(r.entries)) ? r : ({ id: r.id, name: r.name, entries: [{ name: r.name, findRegex: r.findRegex || '', replaceString: r.replaceString || '', placement: r.placement || [1, 2], minDepth: r.minDepth ?? null, maxDepth: r.maxDepth ?? null, disabled: !!r.disabled }] }));
        }
        // v<12：内置默认预设原来叫"小狗之神"，改名"默认"(用户要求；含旧名的都改)。
        if (fromVersion < 12 && Array.isArray(s.presets)) {
          s.presets = s.presets.map((p: any) => (p && typeof p.name === 'string' && p.name.includes('小狗之神')) ? { ...p, name: '默认' } : p);
        }
        // v<11：新增 预设/世界书/正则 三个数组。老库没有 → 补空数组，否则读到 undefined 崩。
        if (fromVersion < 11) {
          s.presets = s.presets || [];
          s.worldbooks = s.worldbooks || [];
          s.regexScripts = s.regexScripts || [];
        }
        // v<10：底纹(水印)日间透明度默认从 4.5(450%) 改回 1.0(100%)，强制重置旧值(否则旧localStorage盖住新默认)。
        if (fromVersion < 10) {
          s.watermarkDayOpacity = 1.0;
        }
        // A loopback endpoint can be user-configured. Only fill missing fields.
        if (fromVersion < 9 && s.subscriptionService) {
          s.subscriptionService.baseUrl ??= '';
          s.subscriptionService.apiKey ??= '';
        }
        // v<8：新增按角色 token 分账。老浏览器没这字段会读到 undefined → 给空对象，避免 addTokenUsage 读 s.tokensByAi 崩。
        if (fromVersion < 8 || !s.tokensByAi) {
          s.tokensByAi = s.tokensByAi || {};
        }
        // v<6：页面整体缩放默认拉回真实 100%(zoom=globalFontSize/16，16→1.0 倍)。
        // 之前默认 20→zoom 1.25，且旧值存 localStorage 赖着不走 → 用户报"页面越来越大、要缩到75%才正常"。
        if (fromVersion < 6) {
          s.globalFontSize = 16;
        }
        // v<7：卡片边框颜色拆成日/夜两套。老的单值 cardBorderColor 迁到日间；
        // 日间默认给个稍深的暖棕(原来日夜共用一色，用户要分开且日间更显一点)。
        if (fromVersion < 7) {
          s.cardBorderColorDay = s.cardBorderColor || 'rgba(160, 138, 108, 0.6)';
          s.cardBorderColorNight = '';
          delete s.cardBorderColor;
        }
        // v<5：补「我自己」用户档案默认空值（老浏览器没这个字段会读到 undefined）。
        if (fromVersion < 5 && !s.userProfile) {
          s.userProfile = { name: '', signature: '', bio: '', avatar: '' };
        }
        // （v<2/v<3/v<4 三条最老的分支已挪到本函数链首——migrate 必须按版本升序生效，见顶部注释）
        // 一五五〇批·出闸总闸：统删「值为显式 undefined」的键。JSON.parse 产不出 undefined，
        // 能带着 undefined 走出 migrate 的只有某分支的赋值失手——zustand 浅合并 { ...默认, ...快照 }
        // 会让显式 undefined 盖掉代码默认值（0812 生产白屏实录，元凶 v<44 图字段已由一四八〇批
        // 在源头与读点两侧修死；本闸管的是"未来任何新分支再犯"）。删键=回落代码默认，
        // 正是这类失手真正想要的语义。
        for (const key of Object.keys(s)) { if (s[key] === undefined) delete s[key]; }
        return s;
      },
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        // 四〇八批：收纳UI另有一份极小保险存档。主设置整包曾因网页配额写失败时，
        // 这里以用户最后一次明确操作为准，避免重开后“收起底栏”又自己变回关闭。
        const compactUi = readCompactUiPreferences();
        // 小保险比可能回档的设置整包更新；退出 App / 清后台后仍回到最后选中的角色。
        state.pageRoleViews = { ...(state.pageRoleViews || {}), ...readPageRoleViewPreferences() };
        if (typeof compactUi.compactBottomNav === 'boolean') state.compactBottomNav = compactUi.compactBottomNav;
        if (compactUi.compactNavPosition !== undefined) state.compactNavPosition = compactUi.compactNavPosition;
        if (compactUi.compactNavShortcuts !== undefined) state.compactNavShortcuts = compactUi.compactNavShortcuts;
        // 确保始终有name这个角色（老数据没有 roles 字段时补上）
        if (!state.roles || state.roles.length === 0) {
          state.roles = [{ id: 'companion', name: 'name', color: '#bf8568', transportMode: 'A', subModel: DEFAULT_CLAUDE_SUB_MODEL }];
        } else if (!state.roles.some((r) => r.id === 'companion')) {
          state.roles = [{ id: 'companion', name: 'name', color: '#bf8568', transportMode: 'A', subModel: DEFAULT_CLAUDE_SUB_MODEL }, ...state.roles];
        }
        // rehydrate再兜一层：极端情况下整包设置写失败却从独立缓存恢复了旧角色，也不能重新落回旧CLI。
        const companionRole = state.roles.find((r) => r.id === 'companion');
        // 用户1104正名：仅纠正默认角色旧内置名，不动其他角色/自定义名/历史原话。
        if (companionRole?.name === 'name') companionRole.name = 'name';
        if (companionRole?.transportMode === 'A' && !String(companionRole.subModel || '').trim()) {
          companionRole.subModel = DEFAULT_CLAUDE_SUB_MODEL;
        }
        // 即使极端情况下设备已经保存到v42、却被旧页面再次写回简称，也在加载时无损纠正。
        state.roles = state.roles.map((r) => r.transportMode === 'A'
          ? { ...r, subModel: canonicalChatGptSubscriptionModelId(r.subModel) }
          : r);
        // 第五三一／五五四批：三个角色互动开关另有一份极小保险存档。主设置整包曾因配额写失败时，
        // 以用户最后一次明确切换为准；没有保险条目的旧角色仍沿用主档/默认关闭。
        // A verified complete IDB archive is newer than this unversioned LS copy.
        if (peekShadowOverrideRaw() === null && !isSettingsArchiveIdbPrimary()) {
          state.roles = applyRoleInteractionPreferences(state.roles);
        }
        // 当前角色若已不存在（如老的 currentAiId 指向某条连接），回落到name
        if (!state.currentAiId || !state.roles.some((r) => r.id === state.currentAiId)) {
          state.currentAiId = 'companion';
        }
        if (!state.rooms) state.rooms = [];
        if (state.currentRoomId && !state.rooms.some((r) => r.id === state.currentRoomId)) {
          state.currentRoomId = null;
        }
        // 一次性迁移：name旧的"设置里"头像 → 它的角色头像（头像不再塞设置里）
        const xy = state.roles.find((r) => r.id === 'companion');
        if (xy && !xy.avatar && state.avatar?.assistant) xy.avatar = state.avatar.assistant;
        // 二五五批·探子MED-3：嵌套token账本补齐四键——zustand是浅合并，老档缺cacheRead/cacheCreate时
        // addTokenUsage 会算出 undefined+n=NaN 并永久毒化累计显示。每次rehydrate归一化一遍，零成本。
        const norm4 = (t: any) => ({ input: t?.input || 0, output: t?.output || 0, cacheRead: t?.cacheRead || 0, cacheCreate: t?.cacheCreate || 0 });
        state.cumulativeTokens = norm4(state.cumulativeTokens);
        if (state.tokensByAi && typeof state.tokensByAi === 'object') {
          for (const k of Object.keys(state.tokensByAi)) (state.tokensByAi as any)[k] = norm4((state.tokensByAi as any)[k]);
        }
        if (state.tokenDaily && typeof state.tokenDaily === 'object') { // 二五六批：按天流水同账本同护栏
          for (const rk of Object.keys(state.tokenDaily)) {
            const days: any = (state.tokenDaily as any)[rk];
            if (days && typeof days === 'object') for (const dk of Object.keys(days)) days[dk] = norm4(days[dk]);
          }
        }
        // 二五五批·探子HIGH-2一次性收口：已经膨胀过头的旧档也裁到上限（新增走toggle里的封顶）
        if (Array.isArray(state.hiddenMsgIds) && state.hiddenMsgIds.length > 1200) state.hiddenMsgIds = state.hiddenMsgIds.slice(-1200);
        if (Array.isArray(state.collapsedMsgIds) && state.collapsedMsgIds.length > 1200) state.collapsedMsgIds = state.collapsedMsgIds.slice(-1200);
        // 同步缓存层命名空间到当前角色
        setDataCacheAi(state.currentAiId);
        setCacheAi(state.currentAiId);
      },
    }
  )
);

// ── 三八五〇批：设置主档影子救援引导 ──
// localStorage 配额满时主档写盘静默失败（内存态照常、关App回档=「设置自动被取消」主诉本体）。
// 守卫模块在每次写盘时已把整包送进 IDB 影子；这里启动时核一次账：只有「武装标记在案（真发生过
// 写失败）且影子严格比主档新」才用影子整树 rehydrate 并尝试写回主档。健康设备两次 IDB 读后即返回，
// 零副作用；与下方底图 IDB 引导互不依赖（影子剥过图字段，rehydrate 的浅合并保留内存里已恢复的图）。
// 备份恢复/搬家等直写主档的路径见 markSettingsArchiveExternallyWritten 调用点，旧影子绝不反盖新档。
trackSettingsModeChoices(useAppStore);
const settingsRescue = rescueSettingsArchiveIfNewer({
  rehydrate: () => useAppStore.persist.rehydrate(),
  writeBack: (raw) => setLocalStorageWithCacheRecovery(localStorage, SETTINGS_ARCHIVE_KEY, raw).ok,
  captureState: () => useAppStore.getState(),
  serializeState: (state) => serializeLiveAppSettingsForBackup(state as any, null),
});
// Existing archives can contain a manual choice scoped to this Beijing day.
// Promote only that unexpired explicit choice after IDB rescue has selected the
// authoritative archive. An expired date is ambiguous and stays automatic.
const promoteCurrentManualMode = () => {
  const current = useAppStore.getState();
  let manualDay = current.darkModeManualDay;
  // Before the archive had this field, explicit choices used the legacy key.
  // An explicit empty field means auto was re-enabled and must win over that key.
  if (manualDay === undefined) {
    try { manualDay = localStorage.getItem('fall-dark-manual-day') || undefined; } catch { /* no confirmed legacy choice */ }
  }
  if (current.autoNightMode === true && manualDay === bjDayKey()) {
    current.setManualDarkMode(current.darkMode, 'legacy-promotion');
  }
};
// 救援仍挂着（IDB 首读失败、会重试）时先不提升：此刻状态源自旧主档，提升写入会被合并当成本会话修改而盖掉影子
// 里较新的昼夜设置；重试链落定后再提升。
void settingsRescue.then(() => { if (!isSettingsRescuePending()) promoteCurrentManualMode(); }, promoteCurrentManualMode);
onSettingsRescueRetrySettled(promoteCurrentManualMode);
// 1024·F11②：接近满或救援没回到常态时，本会话上报一次设置档案区用量分解（按类汇总，零内容）。
// 推迟到开屏/挂载之后（近满时要解析约 4MB 主档），避开启动窗口。
const reportBreakdownLater = (outcome: string) => { setTimeout(() => reportSettingsArchiveBreakdown(outcome), 10_000); };
void settingsRescue.then(reportBreakdownLater, () => reportBreakdownLater('error'));

// ── 底图搬家 IndexedDB（2026-07-11 立；2026-07-17 体检修 S3/M11）──
// 这些字段都是 base64 大图，放 localStorage 会把 5MB 配额挤爆（表现="存不下了"、重开图丢失）。
// 上面 partialize 已把它们排除出 localStorage；这里启动时从 IndexedDB 载回、每次变更后保存。
// 老用户第一次跑到这段：IDB 还是空的 → 把 localStorage 恢复出来的现值写进去完成搬家。
// 0717 三处升级：
//  ① 快照多了 __roleImages/__roomImages 两键（S3）：roles/rooms 数组里剥出来的角色/群聊大图；
//  ② 整包键改分字段键 `fall-app-images:<字段>`，只写有变化的字段（M11：多标签不再整包互踩）；
//     启动先读分字段键，全空再回退老整包键完成迁移（迁完写成分字段、删老键）；
//  ③ 切后台/关页立即 flush 未落盘的保存（传完图立刻关 PWA 也不丢），idbSet 失败弹存储满横幅。
let imgSaveTimer: ReturnType<typeof setTimeout> | null = null;
let imgHydrating = true;
let imgHydrationInFlight: string | null = null;
// A failed read is not an empty archive. Keep the initial state only as an edit
// baseline; nothing may write image defaults until the stored assets were read.
let imgHydrationBaseline = useAppStore.getState() as any;
let imgHydrationAfterRestore = false;
let imgHydrationAddedRows = { roles: new Map<string, ImgMap[string]>(), rooms: new Map<string, ImgMap[string]>() };
// "已落盘"记号：普通字段记 state 引用（引用没变=没改过=这轮不写）；
// roles/rooms 额外记上次落盘的图集内容（改个角色名数组引用也变，比对内容避免重搬几MB大图）。
let imgSavedRefs: Record<string, unknown> = {};
let imgSavedRoleMap: ImgMap | undefined;
let imgSavedRoomMap: ImgMap | undefined;
let imgSavedUserAvatar: string | undefined; // 二五五批：用户头像上次落盘值(引用变了才比内容,同roles打法)
let resolveImageAssetsReady: () => void = () => {};
/** 开屏幕布等这批主页面底图从 IDB 恢复并预解码后再撤，切页不再先露底色后一秒补图。 */
export const imageAssetsReady = new Promise<void>((resolve) => { resolveImageAssetsReady = resolve; });

// 把有变化的字段立即写进 IDB（分字段增量）。防抖到点、切后台 flush 都走这里。
async function flushImgSave(): Promise<void> {
  if (imgSaveTimer) { clearTimeout(imgSaveTimer); imgSaveTimer = null; }
  if (imgHydrating || !settingsEpochIsCurrent()) return;
  const st = useAppStore.getState() as any;
  const writes: Promise<void>[] = [];
  for (const f of IMG_FIELDS) {
    if (st[f] !== imgSavedRefs[f]) {
      imgSavedRefs[f] = st[f];
      writes.push(writeCurrentSettingsAsset(IMG_IDB_PREFIX + f, st[f]));
    }
  }
  // 角色/群聊大图（S3）：数组引用变了才重新收集；收集结果和上次落盘一样（如只改了名字）就跳过
  if (st.roles !== imgSavedRefs.roles) {
    imgSavedRefs.roles = st.roles;
    const map = collectImgMap(st.roles);
    if (!imgMapEquals(map, imgSavedRoleMap)) { imgSavedRoleMap = map; writes.push(writeCurrentSettingsAsset(IMG_IDB_PREFIX + '__roleImages', map)); }
  }
  if (st.rooms !== imgSavedRefs.rooms) {
    imgSavedRefs.rooms = st.rooms;
    const map = collectImgMap(st.rooms);
    if (!imgMapEquals(map, imgSavedRoomMap)) { imgSavedRoomMap = map; writes.push(writeCurrentSettingsAsset(IMG_IDB_PREFIX + '__roomImages', map)); }
  }
  // 二五五批：用户自己的头像(HIGH-1)——partialize已从主档剥掉，本体在这落IDB
  if (st.userProfile !== imgSavedRefs.userProfile) {
    imgSavedRefs.userProfile = st.userProfile;
    const av = String(st.userProfile?.avatar || '');
    if (av !== imgSavedUserAvatar) { imgSavedUserAvatar = av; writes.push(writeCurrentSettingsAsset(IMG_IDB_PREFIX + '__userAvatar', av)); }
  }
  if (writes.length === 0) return;
  try { await Promise.all(writes); }
  catch (error) {
    // M11③：IDB 底图保存失败别静默——弹存储满横幅（与 localStorage 写失败共用一条），
    // 并清掉记号让下一轮把没写成的全量重试。
    imgSavedRefs = {}; imgSavedRoleMap = undefined; imgSavedRoomMap = undefined; imgSavedUserAvatar = undefined;
    notifyStorageFull(error, '底图或头像', false, 'indexedDB');
  }
}
function scheduleImgSave() {
  if (imgSaveTimer) clearTimeout(imgSaveTimer);
  imgSaveTimer = setTimeout(() => { imgSaveTimer = null; void flushImgSave(); }, 400);
}
// M11②·flush：切后台(hidden)/关页(pagehide)时清掉防抖定时器立即落盘——传完图立刻关 PWA 也不丢
function flushImgNow() {
  if (imgHydrating || !imgSaveTimer) return; // 没有挂起的保存就不动
  clearTimeout(imgSaveTimer); imgSaveTimer = null;
  void flushImgSave();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushImgNow(); });
window.addEventListener('pagehide', flushImgNow);

// Image maps contain independent slots: editing home must not discard an unread
// space wallpaper. Respect both replacing a slot and explicitly removing it.
function mergeHydratedImageField(stored: any, current: any, before: any): any {
  if (current === before) return stored;
  if (stored && typeof stored === 'object' && !Array.isArray(stored)
    && current && typeof current === 'object' && !Array.isArray(current)
    && (before == null || (typeof before === 'object' && !Array.isArray(before)))) {
    const merged = { ...stored };
    for (const slot of new Set([...Object.keys(before || {}), ...Object.keys(current)])) {
      if (current[slot] === before?.[slot]) continue;
      if (Object.prototype.hasOwnProperty.call(current, slot)) merged[slot] = current[slot];
      else delete merged[slot];
    }
    return merged;
  }
  return current;
}

async function hydrateImageAssets(): Promise<void> {
  const epoch = settingsRestoreEpoch();
  if (imgHydrationInFlight === epoch || !imgHydrating || !settingsEpochIsCurrent()) return;
  imgHydrationInFlight = epoch;
  const baseline = imgHydrationBaseline;
  const restoring = imgHydrationAfterRestore;
  const addedRows = imgHydrationAddedRows;
  try {
  // Shadow rescue can add roles missing from the localStorage archive. Finish
  // that read before persisting an image map built from the partial role list.
  await settingsRescue;
  if (epoch !== settingsRestoreEpoch() || !settingsEpochIsCurrent()) return;
  try {
    // 老整包键打底、分字段新键覆盖（上次迁移半途失败也不丢字段）；读到老键就把合并结果
    // 写成分字段、删老键，完成一次性迁移。
    const fields: string[] = [...IMG_FIELDS, ...IMG_EXTRA_FIELDS];
    const legacy = await idbGet<Record<string, unknown>>(IMG_IDB_KEY);
    const vals = await Promise.all(fields.map((f) => idbGet(IMG_IDB_PREFIX + f)));
    if (epoch !== settingsRestoreEpoch() || !settingsEpochIsCurrent()) return;
    const snap: Record<string, unknown> = {};
    if (legacy && typeof legacy === 'object') Object.assign(snap, legacy);
    vals.forEach((v, i) => { if (v !== undefined) snap[fields[i]] = v; });
    if (legacy && typeof legacy === 'object') {
      try {
        await Promise.all(Object.entries(snap).map(([k, v]) => writeCurrentSettingsAsset(IMG_IDB_PREFIX + k, v, epoch)));
        if (epoch !== settingsRestoreEpoch() || !settingsEpochIsCurrent()) return;
        await idbDel(IMG_IDB_KEY);
      } catch { /* 迁移写失败：老键还在，下次启动再迁 */ }
    }
    if (Object.keys(snap).length > 0) {
      const st = useAppStore.getState() as any;
      const patch: any = {};
      for (const f of IMG_FIELDS) if (snap[f] !== undefined) patch[f] = snap[f];
      // 角色/群聊图按 id 合并回数组（S3）：rehydrate 出的条目缺图就补上，角色已删的忽略
      if (snap.__roleImages) patch.roles = mergeImgIntoList(st.roles, snap.__roleImages as ImgMap);
      if (snap.__roomImages) patch.rooms = mergeImgIntoList(st.rooms, snap.__roomImages as ImgMap);
      // 二五五批：用户头像从IDB并回(rehydrate剥过图=一定缺)；内存里已有(旧档首迁)就不动，下面兜底保存会落IDB
      if (typeof snap.__userAvatar === 'string' && snap.__userAvatar && !(st.userProfile?.avatar)) {
        patch.userProfile = { ...st.userProfile, avatar: snap.__userAvatar };
      }
      // 先解码再把图补进响应式状态。开屏幕布仍在，主页面第一次出现时浏览器可直接合成底图；
      // 只预热当前主题的四张主页面底图、当前聊天底图和栏图，不把全部头像/角色图压进内存。
      await preloadThemeImages(collectInitialThemeImages({ ...st, ...patch }));
      if (epoch !== settingsRestoreEpoch() || !settingsEpochIsCurrent()) return;
      const latest = useAppStore.getState() as any;
      for (const f of IMG_FIELDS) {
        if (snap[f] !== undefined) patch[f] = mergeHydratedImageField(snap[f], latest[f], baseline[f]);
      }
      // Preserve explicit edits (including removing a picture) made during the
      // failed/slow read, while restoring untouched images by their stable id.
      for (const [field, key] of [['roles', '__roleImages'], ['rooms', '__roomImages']] as const) {
        if (!snap[key]) continue;
        const images = snap[key] as ImgMap;
        patch[field] = latest[field].map((row: any) => {
          const baselineRow = baseline[field]?.find((item: any) => item.id === row.id);
          const old = baselineRow || addedRows[field].get(row.id) || row;
          const restoreExisting = restoring && !!baselineRow;
          const next = { ...row };
          for (const image of ['avatar', 'chatBackground'] as const) {
            if (row[image] === old[image] && (restoreExisting || !row[image])) {
              if (restoreExisting || images[row.id]?.[image] !== undefined) next[image] = images[row.id]?.[image] || '';
            }
          }
          return next;
        });
      }
      if (restoring && typeof snap.__userAvatar === 'string') patch.userProfile = { ...latest.userProfile, avatar: snap.__userAvatar };
      if (latest.userProfile?.avatar !== baseline.userProfile?.avatar) delete patch.userProfile;
      else if (patch.userProfile) patch.userProfile = { ...latest.userProfile, avatar: patch.userProfile.avatar };
      useAppStore.setState(patch);
      // 打"已落盘"记号：IDB 里已有的字段引用/内容对齐；快照里缺的字段不打记号 → 下面兜底保存会补写
      for (const f of IMG_FIELDS) if (snap[f] !== undefined) imgSavedRefs[f] = snap[f];
      imgSavedRoleMap = snap.__roleImages as ImgMap | undefined;
      imgSavedRoomMap = snap.__roomImages as ImgMap | undefined;
      if (typeof snap.__userAvatar === 'string') { imgSavedRefs.userProfile = undefined; imgSavedUserAvatar = snap.__userAvatar; }
    }
    // 二五六批·自审加固(修一类)：首次升级(IDB还没这几把键)且内存里有图的，**立即await落盘**——
    // 以前只靠 imgHydrating=false 之后的400ms防抖兜底，且hydration期间pagehide抢救闸是关的：
    // localStorage已被partialize剥图、IDB还没写的这几百毫秒里强杀App=头像/角色图永久丢。
    try {
      const st2 = useAppStore.getState() as any;
      const urgent: Promise<void>[] = [];
      if (snap.__userAvatar === undefined && st2.userProfile?.avatar) {
        imgSavedRefs.userProfile = st2.userProfile; imgSavedUserAvatar = String(st2.userProfile.avatar);
        urgent.push(writeCurrentSettingsAsset(IMG_IDB_PREFIX + '__userAvatar', imgSavedUserAvatar, epoch));
      }
      if (snap.__roleImages === undefined) {
        const map = collectImgMap(st2.roles);
        if (Object.keys(map).length) { imgSavedRefs.roles = st2.roles; imgSavedRoleMap = map; urgent.push(writeCurrentSettingsAsset(IMG_IDB_PREFIX + '__roleImages', map, epoch)); }
      }
      if (snap.__roomImages === undefined) {
        const map = collectImgMap(st2.rooms);
        if (Object.keys(map).length) { imgSavedRefs.rooms = st2.rooms; imgSavedRoomMap = map; urgent.push(writeCurrentSettingsAsset(IMG_IDB_PREFIX + '__roomImages', map, epoch)); }
      }
      if (urgent.length) await Promise.all(urgent);
    } catch {
      // 立即落盘没写成：清记号让后面的兜底防抖保存全量重试
      imgSavedRefs = {}; imgSavedRoleMap = undefined; imgSavedRoomMap = undefined; imgSavedUserAvatar = undefined;
    }
  } catch (error) {
    notifyStorageFull(error, '底图或头像读取', true, 'indexedDB');
    return; // keep writes paused; never replace unread originals with defaults
  }
  if (epoch !== settingsRestoreEpoch() || !settingsEpochIsCurrent()) return;
  // 五八八批：migrate v47 标记的"薄荷出厂壁纸待补"在 IDB 底图引导合并完成后才落地——
  // 老档的 IDB 快照里存过空值，migrate 里直接写会在上面 setState(patch) 时被合并回来盖掉。
  // 这里只补仍为空的图槽（imagesNight 的显式 'none'=用户明确"夜里不用图"，原样尊重），
  // 用户存过的任何自定义底图永远优先。落完清标记；随后的 scheduleImgSave 会把补上的
  // 路径写进 IDB，下次启动直接从快照拿到。
  try {
    const stMint = useAppStore.getState() as any;
    if (stMint.pendingMintDefaultImages) {
      const patch: any = { pendingMintDefaultImages: false };
      if (!stMint.chatBackground) patch.chatBackground = MINT_FROST_SCHEME_DATA.chatBackground;
      const pageBackgrounds = { ...(stMint.pageBackgrounds || {}) };
      let pageChanged = false;
      for (const [slot, image] of Object.entries(MINT_FROST_SCHEME_DATA.pageBackgrounds as Record<string, string>)) {
        if (!pageBackgrounds[slot]) { pageBackgrounds[slot] = image; pageChanged = true; }
      }
      if (pageChanged) patch.pageBackgrounds = pageBackgrounds;
      const imagesNight = { ...(stMint.imagesNight || {}) };
      let nightChanged = false;
      for (const [slot, image] of Object.entries(MINT_FROST_SCHEME_DATA.imagesNight as Record<string, string>)) {
        if (imagesNight[slot] === undefined) { imagesNight[slot] = image; nightChanged = true; }
      }
      if (nightChanged) patch.imagesNight = imagesNight;
      useAppStore.setState(patch);
    }
  } catch { /* 补不上不拦启动；标记还在，下次启动再补 */ }
  imgHydrating = false;
  imgHydrationAfterRestore = false;
  // 兜底保存（老用户迁移链的关键一环）：IDB 全空的首次搬家、老整包缺 __roleImages、
  // 或旧 localStorage 的 roles/rooms 里还带着图（第一次升级到剥图版）——这轮统统落进 IDB；
  // 之后 persist 写回 localStorage 时 partialize 已剥图，自动瘦身。全都已落盘时这轮零写入。
  scheduleImgSave();
  } finally {
    if (imgHydrationInFlight === epoch) imgHydrationInFlight = null;
    resolveImageAssetsReady();
    resolveImageAssetsReady = () => {};
  }
}
void hydrateImageAssets();
window.addEventListener('online', () => { void hydrateImageAssets(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void hydrateImageAssets();
});
useAppStore.subscribe((s: any, prev: any) => {
  if (imgHydrating) {
    for (const field of ['roles', 'rooms'] as const) {
      if (s[field] === prev[field]) continue;
      for (const row of s[field] || []) {
        if (!imgHydrationAddedRows[field].has(row.id)) {
          imgHydrationAddedRows[field].set(row.id, { avatar: row.avatar, chatBackground: row.chatBackground });
        }
      }
    }
    void hydrateImageAssets(); return;
  }
  // roles/rooms/userProfile 引用变化也要触发（大图跟着对象走；具体写不写由 flush 里比对内容决定）
  if (s.roles !== prev.roles || s.rooms !== prev.rooms || s.userProfile !== prev.userProfile) { scheduleImgSave(); return; }
  for (const f of IMG_FIELDS) {
    if (s[f] !== prev[f]) { scheduleImgSave(); return; }
  }
});

// A stale tab adopts restored settings before its next action. Reload only unchanged image
// fields from IDB; edits made by this tab while those reads wait remain the user's own edits.
installSettingsRestoreBarrier(useAppStore, () => {
  const epoch = settingsRestoreEpoch();
  const before = useAppStore.getState() as any;
  imgHydrationBaseline = before;
  imgHydrationAfterRestore = true;
  imgHydrationAddedRows = { roles: new Map(), rooms: new Map() };
  imgHydrating = true;
  imgHydrationInFlight = epoch;
  if (imgSaveTimer) { clearTimeout(imgSaveTimer); imgSaveTimer = null; }
  void (async () => {
    let readSucceeded = false;
    try {
      const fields = [...IMG_FIELDS, '__roleImages', '__roomImages', '__userAvatar'];
      const values = await Promise.all(fields.map((field) => idbGet(IMG_IDB_PREFIX + field)));
      if (epoch !== settingsRestoreEpoch() || !settingsEpochIsCurrent()) return;
      const images = Object.fromEntries(fields.map((field, index) => [field, values[index]]));
      const current = useAppStore.getState() as any;
      const patch: any = {};
      for (const field of IMG_FIELDS) {
        if (images[field] !== undefined) patch[field] = mergeHydratedImageField(images[field], current[field], before[field]);
        imgSavedRefs[field] = images[field];
      }
      for (const [field, key] of [['roles', '__roleImages'], ['rooms', '__roomImages']] as const) {
        const map = (images[key] || {}) as ImgMap;
        patch[field] = current[field].map((row: any) => {
          const old = before[field].find((item: any) => item.id === row.id);
          const next = { ...row };
          for (const image of ['avatar', 'chatBackground'] as const) {
            if (old && row[image] === old[image]) next[image] = map[row.id]?.[image] || '';
          }
          return next;
        });
        imgSavedRefs[field] = undefined;
        if (field === 'roles') imgSavedRoleMap = map; else imgSavedRoomMap = map;
      }
      if (current.userProfile.avatar === before.userProfile.avatar && typeof images.__userAvatar === 'string') {
        patch.userProfile = { ...current.userProfile, avatar: images.__userAvatar };
      }
      imgSavedRefs.userProfile = undefined;
      imgSavedUserAvatar = String(images.__userAvatar || '');
      useAppStore.setState(patch);
      readSucceeded = true;
    } finally {
      if (imgHydrationInFlight === epoch) imgHydrationInFlight = null;
      if (epoch === settingsRestoreEpoch()) {
        imgHydrating = !readSucceeded;
        if (readSucceeded) imgHydrationAfterRestore = false;
        if (readSucceeded) scheduleImgSave();
      }
    }
  })().catch((error) => { notifyStorageFull(error, '底图或头像读取', true, 'indexedDB'); });
});
