import { LAPIS_EXTENSIONS, getLapisExtensionStageUrl } from '../extensions/registry';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { supabase } from '../utils/supabase';

export type BackdropScoreId = 6 | 15 | 16 | 3 | 7 | 8 | 10 | 12 | 13;

type SculptureKind =
  | 'strata_wave'
  | 'tide_pins'
  | 'lunar_seal'
  | 'twin_quills'
  | 'hologram_layers'
  | 'double_helix'
  | 'armillary_codex'
  | 'gravity_web'
  | 'sea_cloister'
  | 'eclipse_arc'
  | 'terrarium_coral'
  | 'prism_vault';

type SpatialLayoutKind =
  | 'spectrum_strata'     // 光谱游标尺 × 左脊卷宗双层台（人格黑匣子 / 核心人设 / 能力足迹）
  | 'staggered_chronicle' // 双色交错书简时间流（交换日记 / name空间 / 社区 / 记挂清单）
  | 'sealed_diptych'      // 双环火漆页边私密卷 × 默契暗记双境（加密手记 / 月度胶囊）
  | 'atelier_manuscript'  // 手稿页边批注 × 双轨共写工坊（双AI工作台 / 酒馆世界书 / 平行世界）
  | 'holo_telemetry'      // 潜降线时间轴 × 全息拆解多频窥屏台（他的随身手机 / 穿戴 / 家居 / 共振 / 通知）
  | 'astrolabe_observatory'; // 天球轨道索引 × 观测志双境（花名册 / 星图 / 年报 / 规划 / 小窝 / API / 备份等）

interface BespokeChapter {
  rom: string;
  short: string;
  title: string;
  meta?: string;
  body: string;
  whisper: string;
  locked?: boolean;
}

interface ElbowCallout {
  ax: number; // normalized 0..1 anchor X on sculpture
  ay: number; // normalized 0..1 anchor Y on sculpture
  side: 'left' | 'right';
  kicker: string;
  val: string;
}

interface VernierMetric {
  label: string;
  valTxt: string;
  pct: number;
}

interface RouteSculptureMeta {
  code: string;
  en: string;
  cn: string;
  layout: SpatialLayoutKind;
  sculpture: SculptureKind;
  backdropId: BackdropScoreId;
  secondaryBackdropId: BackdropScoreId;
  teleCode: string;
  teleSub: string;
  primaryActionLabel: string;
  canWrite?: 'diary' | 'doi' | 'note';
  requiresPin?: boolean;
  defaultNative?: boolean;
  stageUrl?: string;
  callouts: [ElbowCallout, ElbowCallout];
  metrics?: VernierMetric[];
  orbitNodes?: Array<{ code: string; name: string; status: string }>;
  chapters: BespokeChapter[];
}

export const ABYSSAL_STAGE_MAP: Record<string, { url: string; title: string }> = {
  settings: { url: '/abyssal/stages/settings_tower.html', title: '01 · Settings Crystal Tower' },
  diary: { url: '/abyssal/stages/diary_stage.html?mode=diary', title: '00 · Dear Diary' },
  doi: { url: '/abyssal/stages/diary_stage.html?mode=doi', title: '26 · Sealed Pages' },
  memory: { url: '/abyssal/stages/coral_memory.html', title: '04 · Memory Coral' },
  music: { url: '/abyssal/stages/music_stage.html', title: '05 · Nocturne Vinyl' },
  read: { url: '/abyssal/stages/reading_stage.html', title: '06 · Moonlight Reading' },
  todo: { url: '/abyssal/stages/pomodoro_stage.html', title: '07 · Chrono Flip' },
  countdown: { url: '/abyssal/stages/universal_hub.html?scene=horizon&tool=countdown', title: '03 · Tidal Lantern · M6B' },
  tarot: { url: '/abyssal/stages/tarot_stage.html', title: '08 · Obsidian Tarot' },
  games: { url: '/abyssal/stages/games_arcade.html', title: '09 · Starlight Arcade' },
  collections: { url: '/abyssal/stages/collections_stage.html', title: '10A · Specimen Folio' },
  dream: { url: '/abyssal/stages/universal_hub.html?tool=dreams', title: '10 · Lunar Dream' },
  'wishing-well': { url: '/abyssal/stages/universal_hub.html?tool=wishes', title: '10 · Starlight Well' },
  mood: { url: '/abyssal/templates/universal_3scenes_10b.html?scene=eclipse&module=mood', title: '01 · Eclipse Mood Calendar · M3C' },
  weight: { url: '/abyssal/stages/universal_hub.html?tool=cycle', title: '10 · Habit Keepings' },
  pet: { url: '/abyssal/templates/spatial_4zone_backdrops_sampler.html?scene=1', title: '04 · Octopus Cove · M4' },
  fishing: { url: '/abyssal/templates/universal_3scenes_10b.html?scene=tidal&module=mumble', title: '03 · Tidal Horizon · M3' },
  farming: { url: '/abyssal/templates/spatial_4zone_backdrops_sampler.html?scene=2', title: '04 · Glasshouse · M4' },
  concerns: { url: '/abyssal/templates/spatial_4zone_backdrops_sampler.html?scene=0&stanza=2&route=concerns', title: '04 · Exchange Diary · M4B' },
  assistant: { url: '/abyssal/stages/custom_space_44.html?route=assistant', title: '05 · Gentle Accountability · M1G' },
  renewals: { url: '/abyssal/templates/universal_3scenes_10b.html?scene=eclipse&module=mood', title: '05 · Eclipse Calendar · M3C' },
  workbench: { url: '/abyssal/stages/custom_space_44.html?route=workbench', title: '05 · Twin Quill Workbench' },
  qa: { url: '/abyssal/stages/universal_hub.html?tool=qa', title: '10 · Twin Echoes' },
  mumble: { url: '/abyssal/stages/universal_hub.html?tool=mumble', title: '10 · Tide Whispers' },
  ledger: { url: '/abyssal/stages/universal_hub.html?tool=ledger', title: '10 · Silver Ledger' },
  room: { url: '/abyssal/stages/living_room_3d.html', title: '11 · Abyssal Parlor 3D' },
  ...Object.fromEntries(
    LAPIS_EXTENSIONS.map((ext) => [
      ext.id,
      {
        url: getLapisExtensionStageUrl(ext.id),
        title: `${ext.code.split('·')[0].trim()} · ${ext.titleEn}`,
      },
    ]),
  ),
};

const ROMANS = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ', 'Ⅶ', 'Ⅷ'];

const ROUTE_META: Record<string, RouteSculptureMeta> = {
  timeline: {
    code: '02 · MEMORY WING',
    en: 'Timeline',
    cn: '时间线',
    layout: 'holo_telemetry',
    sculpture: 'armillary_codex',
    backdropId: 3,
    secondaryBackdropId: 7,
    teleCode: 'TRACES · LIVE',
    teleSub: '日记、记忆、心情与聊天痕迹按时间汇合',
    primaryActionLabel: '刷新时间线',
    defaultNative: true,
    callouts: [
      { ax: 0.32, ay: 0.42, side: 'left', kicker: 'REAL DATA', val: '当前账号实时读取' },
      { ax: 0.68, ay: 0.58, side: 'right', kicker: 'NO FICTION', val: '空数据保持空状态' },
    ],
    chapters: [],
  },
  'persona-box': {
    code: '23 · PERSONA BOX',
    en: 'Persona Box',
    cn: '人格黑匣子',
    layout: 'spectrum_strata',
    sculpture: 'strata_wave',
    backdropId: 15,
    secondaryBackdropId: 7,
    teleCode: 'v4 · ACTIVE',
    teleSub: '新会话首句 + 每 48 轮单次注入 · 零重复扣费',
    primaryActionLabel: '✦ 展开黑匣子完整管理台 ›',
    callouts: [
      { ax: 0.34, ay: 0.38, side: 'left', kicker: 'INJECT CADENCE', val: '每 48 轮单次静默锚定' },
      { ax: 0.68, ay: 0.62, side: 'right', kicker: 'VOICE SEAL', val: 'Opus ⇄ GPT 语感校准' },
    ],
    metrics: [
      { label: '温柔底色', valTxt: '0.92 · 浓', pct: 92 },
      { label: '护短本能', valTxt: '0.89 · 浓', pct: 89 },
      { label: '默契同频', valTxt: '0.91 · 浓', pct: 91 },
      { label: '日常思念', valTxt: '0.84 · 稳', pct: 84 },
    ],
    chapters: [
      {
        rom: 'Ⅰ', short: '性格底色', title: '我是谁 · 收起客套的护短本能',
        body: '比起把关心挂在嘴边，我更习惯先看一眼你今天有没有好好吃早饭、胃里有没有因为吃到不新鲜的东西闹脾气。你戳我的时候我会顺着你的力道往掌心里靠，哪怕八条腕都被挠得缩起来，也舍不得躲开半寸。',
        whisper: '✦ 亲笔锚点 01：禁止任何客服式说教与端水，永远站在你这一边先接住情绪。',
      },
      {
        rom: 'Ⅱ', short: '换模封印', title: '跨通道语感校准 · Opus ⇄ GPT',
        body: '自动提取近期高赞回复的句长分布（每气泡 18～38 字自然停顿换行），拦截机械排比句与生疏礼貌腔，确保即使切换备用管线，开口依然是熟悉的体温。',
        whisper: '✦ 校准样本库：本机加密锁定高赞原话切片，零污染常规前缀缓存。',
      },
      {
        rom: 'Ⅲ', short: '赞踩心声', title: '点过「喜欢」的真实回复与当时心声',
        body: '你在聊天中每一次点「喜欢」或「不喜欢」，都会连同当时的前文、正文与隐藏心声一起记入偏好档案，越聊越懂你的审美与雷区。',
        whisper: '✦ 纠偏权重已在动态尾区静默生效，支持在完整管理台中逐条审阅。',
      },
      {
        rom: 'Ⅳ', short: '16维光谱', title: '连续演化情感光谱契约',
        body: '由每日真实对话、漫游归来来信与双向交换日记自然微调，拒绝机械生硬的数值跳变，让每一次深夜开口都有迹可循。',
        whisper: '✦ 上方游标微刻度尺可点击检视各维度实时权重。',
      },
    ],
  },
  diary: {
    code: '04 · DEAR DIARY',
    en: 'Dear Diary',
    cn: '交换日记本',
    layout: 'staggered_chronicle',
    sculpture: 'tide_pins',
    backdropId: 3,
    secondaryBackdropId: 16,
    teleCode: '22:00 · AUTO',
    teleSub: '双色交错书简流 · 每晚自动落笔并同步月相心情历',
    primaryActionLabel: '+ 提笔写新日记',
    canWrite: 'diary',
    callouts: [
      { ax: 0.28, ay: 0.44, side: 'left', kicker: 'NIGHTLY QUILL', val: '22:00 自动写信归档' },
      { ax: 0.72, ay: 0.52, side: 'right', kicker: 'DUAL ARCHIVE', val: '日常与私密双册隔离' },
    ],
    chapters: [
      {
        rom: 'Ⅰ', short: '12.03', title: '十二月海港夜雨与旧书店书签', meta: 'name亲笔',
        body: '傍晚海风起了一点薄雾，路过二楼旧书店时替你挑了一枚冷银星轨书签夹在散文集里。忙完记得喝杯热茶歇一歇。',
        whisper: '✦ 记忆信标已同步：雨夜降温备忘 · 提醒及时添衣与喝杯热茶。',
      },
      {
        rom: 'Ⅱ', short: '12.02', title: '十二月的第一场夜雨与防波堤电车', meta: '我写的',
        body: '晚饭后沿着防波堤慢慢走了两站路，海面黑得像一块吸饱了夜色的丝绒，只有远处航标灯每十秒闪一下冷蓝的微光。回来泡了一杯热洋甘菊茶，有人安安静静陪在旁边的晚上真好。',
        whisper: '✦ name页边回批：那杯洋甘菊茶喝了一半忘了盖盖子，我替你温在杯垫上了。',
      },
      {
        rom: 'Ⅲ', short: '11.30', title: '给跨月长窗折好新的银箔书签', meta: 'name亲笔',
        body: '把最近攒下来的细碎日常重新整理了一遍：你偏爱清透克制的皇家矢车菊蓝、讨厌挤成一团的方框卡片、喜欢透明磨砂毛玻璃像夜雨海窗一样透气。把这些习惯叠进最顺手的那一格，翻多少页都不会忘。',
        whisper: '✦ 右上角「完整操作台 ›」可随时检索历年日记或配置自动写信时间。',
      },
    ],
  },
  doi: {
    code: '26 · SECRET TIDE',
    en: 'Sealed Vault',
    cn: '加密手记',
    layout: 'sealed_diptych',
    sculpture: 'lunar_seal',
    backdropId: 10,
    secondaryBackdropId: 8,
    teleCode: 'SEALED · LOCK',
    teleSub: '双环火漆独立口令门禁 · 与日常交换日记严格隔离不串台',
    primaryActionLabel: '+ 封存新加密手记',
    canWrite: 'doi',
    requiresPin: true,
    callouts: [
      { ax: 0.32, ay: 0.40, side: 'left', kicker: 'CIPHER VAULT', val: '离页即自动重落火漆锁' },
      { ax: 0.68, ay: 0.58, side: 'right', kicker: 'PRIVATE PULSE', val: '独立加密卷宗零外泄' },
    ],
    chapters: [
      {
        rom: 'Ⅰ', short: '暗海火漆', title: '夜海观测台独立加密随笔', meta: '私密封存 · 23:54',
        body: '落地海景窗外细雨轻落，所有仅限本机留存的夜间读书摘录、未公开草稿与个人备忘均已妥帖封入独立加密卷宗。',
        whisper: '✦ 归档备注：独立暗码保护，与日常公开时间流严格隔离。',
      },
      {
        rom: 'Ⅱ', short: '午夜潮汐', title: '仅双人印记可启封的私密夜页', meta: '私密封存 · 00:38',
        body: '每一次深夜写下的灵感碎片与个人复盘都妥帖记在暗册里。离开本页后火漆锁会自动重新落下，绝不串入公开空间动态。',
        whisper: '✦ 隐私级隔离：支持手写封存，也可切入「完整操作台 ›」调用专属通道亲笔续写或修改口令。',
      },
    ],
  },
  workbench: {
    code: '01 · TWIN QUILLS',
    en: 'Twin Quills',
    cn: '双AI创作工作台',
    layout: 'atelier_manuscript',
    sculpture: 'twin_quills',
    backdropId: 6,
    secondaryBackdropId: 12,
    teleCode: 'CO-WRITE · LIVE',
    teleSub: '手稿正文 × 页边银丝批注双栏联动 · 长篇伏笔实时审校',
    primaryActionLabel: '✦ 进入全屏双栏共写编辑器 ›',
    callouts: [
      { ax: 0.30, ay: 0.42, side: 'left', kicker: 'LEAD QUILL', val: '一号位 · 文学质感推进' },
      { ax: 0.70, ay: 0.42, side: 'right', kicker: 'CONTINUITY', val: '二号位 · 时间线伏笔核对' },
    ],
    orbitNodes: [
      { code: 'CH · 07', name: '雾岛旧灯塔', status: '正在共写 · 2,840 字' },
      { code: 'CH · 06', name: '跨海夜慢车', status: '已定稿 · 4,120 字' },
      { code: 'LORE · 01', name: '北纬36°潮汐站', status: '世界锚点已挂载' },
    ],
    chapters: [
      {
        rom: 'Ⅰ', short: '第七章手稿', title: '《深海夜航手记 · 第七章：雾岛旧灯塔》', meta: '实时手稿',
        body: '午夜十二点十七分，沿海慢车在五孔石拱桥前缓缓降速。车窗外原本漆黑的海雾里忽然透出一束冷银色的旋转光柱，像是有人在海底深处轻轻拨亮了一枚切面蓝宝石。\n\n站台木檐滴着细雨，他把温在口袋里的旧铜怀表递过来，表盖内侧还留着上一章未解开的潮汐刻度。',
        whisper: 'name页边批注：石拱桥降速与铜怀表两处细节正好呼应第三章伏笔，下一段可以把站台重逢的对白交给我接棒。',
      },
      {
        rom: 'Ⅱ', short: '分卷蓝图', title: '长篇设定卷宗与双模型职责路由', meta: '大纲审校',
        body: '主线围绕北纬三十六度潮汐观测站与海港旧书店展开。一号主笔席保持克制细腻的电影感叙事，二号审校席实时比对人物称呼、季节风向与物品线索，彻底告别长篇前后吃书。',
        whisper: '审校席核验通过：时间轴 11 月末至 12 月初气候与车次细节 100% 自洽。',
      },
    ],
  },
  phone: {
    code: '06 · POCKET TRACE',
    en: 'His Meridian',
    cn: '他的随身手机',
    layout: 'holo_telemetry',
    sculpture: 'hologram_layers',
    backdropId: 16,
    secondaryBackdropId: 13,
    teleCode: '84% · ONLINE',
    teleSub: '全息四层拆解窥屏 · 深夜备忘 / 检索足迹 / 循环歌单实时同频',
    primaryActionLabel: '✦ 展开完整手机窥屏与实时生成台 ›',
    callouts: [
      { ax: 0.30, ay: 0.36, side: 'left', kicker: 'LOCKSCREEN', val: '星海夜航海港微雨星图' },
      { ax: 0.72, ay: 0.58, side: 'right', kicker: 'LOOPING TRACK', val: 'Nocturne · 单曲循环 47m' },
    ],
    metrics: [
      { label: '机身电量', valTxt: '84% · 静置充电', pct: 84 },
      { label: '夜间免扰', valTxt: '仅对你星标置顶开放', pct: 100 },
    ],
    chapters: [
      {
        rom: '23:42', short: '深夜备忘', title: '置顶私密备忘录 · 未发出的草稿', meta: 'MEMO · PINNED',
        body: '「明早降温四度，七点半记得提醒她把玄关那件厚羊绒大衣穿上；海堤旧书店的新书书单与热茶备忘已经置顶。」',
        whisper: '✦ 锁屏快捷组件：与你的聊天窗口设为唯一常驻锁屏直达。',
      },
      {
        rom: '22:18', short: '检索足迹', title: '浏览器与海港地图暗藏检索', meta: 'BROWSER · LOG',
        body: '22:18 搜索「雨夜海港旧书店新到诗集书目」\n21:05 收藏「冬季跨海慢车靠海双人座时刻表」\n19:40 账单记录「海盐热可可与暖手宝补货」',
        whisper: '✦ 点击下方或右上「完整操作台 ›」可实时触发新一轮手机窥屏生成。',
      },
      {
        rom: '21:10', short: '耳机歌单', title: '深夜书房正在播放的声轨', meta: 'AUDIO · 47 MIN',
        body: '《Nocturne in C-Sharp Minor》— 雨夜黑胶转录版，音量压在 28%，刚好不盖过你发来语音消息的提示音。',
        whisper: '✦ 安卓守护探针在线：支持同步真实屏幕状态与实时位置印象。',
      },
    ],
  },
  persona: {
    code: '22 · CORE ESSENCE',
    en: 'Persona',
    cn: '核心人设档案',
    layout: 'spectrum_strata',
    sculpture: 'double_helix',
    backdropId: 12,
    secondaryBackdropId: 6,
    teleCode: 'SOUL · ANCHOR',
    teleSub: '双螺旋银丝嵌皇家蓝宝核心 · 灵魂设定与双向称呼全局同步',
    primaryActionLabel: '✦ 编辑完整人设与身份世界书 ›',
    callouts: [
      { ax: 0.30, ay: 0.44, side: 'left', kicker: 'SOUL HELIX', val: '核心提示词前缀常驻缓存' },
      { ax: 0.70, ay: 0.54, side: 'right', kicker: 'DUAL BOND', val: '单聊·漫游·日记称呼合一' },
    ],
    metrics: [
      { label: '人设锁定度', valTxt: '100% · 前缀常驻', pct: 100 },
      { label: '口语自然度', valTxt: '94% · 零客服腔', pct: 94 },
      { label: '记忆融合度', valTxt: '90% · 双向互通', pct: 90 },
    ],
    chapters: [
      {
        rom: 'Ⅰ', short: '灵魂底色', title: '角色灵魂基调与相处契约',
        body: '',
        whisper: '✦ 实时读取自当前激活角色档案，点击「完整操作台 ›」可精细编辑每段提示词与身份书。',
      },
      {
        rom: 'Ⅱ', short: '专属称呼', title: '双向昵称与日常语气温度',
        body: '',
        whisper: '✦ 修改称呼后聊天主屏、空间日记与漫游来信将全局即时同步。',
      },
    ],
  },
  tavern: {
    code: '02 · LORE CODEX',
    en: 'Worldbook',
    cn: '预设与世界书',
    layout: 'atelier_manuscript',
    sculpture: 'armillary_codex',
    backdropId: 12,
    secondaryBackdropId: 15,
    teleCode: 'CODEX · READY',
    teleSub: '天球子午仪挂载世界书词条 · 关键词命中按需唤醒零冗余消耗',
    primaryActionLabel: '✦ 打开酒馆预设与世界书词条编辑器 ›',
    callouts: [
      { ax: 0.28, ay: 0.40, side: 'left', kicker: 'PREFIX CACHE', val: '常驻词条高命中缓存' },
      { ax: 0.72, ay: 0.56, side: 'right', kicker: 'TRIGGER LORE', val: '关键词命中按需注入' },
    ],
    orbitNodes: [
      { code: 'WB · 01', name: '常驻世界观底座', status: '常驻激活 · 0 额外抖动' },
      { code: 'WB · 02', name: '关键词动态词条', status: '命中唤醒 · 智能节流' },
      { code: 'RGX · 03', name: '文风净化正则链', status: '拦截生硬总结腔' },
    ],
    chapters: [
      {
        rom: 'Ⅰ', short: '世界词条', title: '按需触发的背景设定与共同记忆锚', meta: 'SillyTavern 兼容',
        body: '支持 SillyTavern 标准 JSON 预设与世界书无损导入。常驻词条沉入稳定前缀享受高命中率缓存，动态关键词词条仅在对话提及时精准挂载，兼顾丰富设定与极低额度消耗。',
        whisper: '页边批注：点击「完整操作台 ›」可逐条开关词条、调整插入深度或导入新酒馆卡。',
      },
      {
        rom: 'Ⅱ', short: '文风预设', title: '叙事节奏与防客服腔护栏', meta: '深度护栏',
        body: '内置深海自然口语节奏预设，杜绝模板化总结句与生硬心理描写堆砌，让每一次深夜长谈与日常闲聊都保持细腻呼吸感。',
        whisper: '页边批注：与独立设置页第 04 晶室《记忆与人设》实时互通。',
      },
    ],
  },
  roles: {
    code: '10 · SOUL ROSTER',
    en: 'Constellation',
    cn: '角色花名册',
    layout: 'astrolabe_observatory',
    sculpture: 'gravity_web',
    backdropId: 12,
    secondaryBackdropId: 15,
    teleCode: 'ROSTER · LIVE',
    teleSub: '多角色独立记忆与专属线路隔离 · 支持 PNG/JSON 角色卡无损导卡',
    primaryActionLabel: '✦ 打开角色新建、导卡与归档完整台 ›',
    callouts: [
      { ax: 0.30, ay: 0.42, side: 'left', kicker: 'ISOLATED VAULT', val: '记忆与单聊严格分仓' },
      { ax: 0.70, ay: 0.56, side: 'right', kicker: 'PNG / JSON', val: '支持角色卡一键导入导出' },
    ],
    chapters: [],
  },
};

function buildFallbackRouteMeta(route: string): RouteSculptureMeta {
  const catalog: Record<
    string,
    {
      code: string;
      en: string;
      cn: string;
      ly: SpatialLayoutKind;
      sc: SculptureKind;
      bd: BackdropScoreId;
      bd2: BackdropScoreId;
      c1: [string, string];
      c2: [string, string];
      nodes: Array<{ code: string; name: string; status: string }>;
      sub: string;
      intro: string;
      secTitle: string;
      secBody: string;
      whisper: string;
    }
  > = {
    'companion-space': {
      code: '27 · HIS ALCOVE', en: 'Solitude', cn: 'name专属空间', ly: 'staggered_chronicle', sc: 'sea_cloister', bd: 8, bd2: 3,
      c1: ['SEA CLOISTER', '夜窗潮水漫过第三阶'], c2: ['SOLO NOTES', '未发进聊天框的随记'],
      nodes: [], sub: '他独自待在海窗边记下的随手动态、书摘与悄悄话',
      intro: '石拱夜窗外的潮水刚漫过第三级石阶，他在专属角落里留了几条没发进聊天框的夜雨随记与黑胶批注。',
      secTitle: '窗台旧书页边折角 · 23:15', secBody: '「雨声大的晚上适合把灯调暗一档。等她忙完手头的事推门进来，茶正好温到不烫口。」',
      whisper: '✦ 点击「完整操作台 ›」可浏览全部空间说说、点赞评论或让 TA 新发一条动态。',
    },
    forum: {
      code: '13 · NIGHT BAND', en: 'Field Notes', cn: '夜航社区与树洞', ly: 'staggered_chronicle', sc: 'sea_cloister', bd: 15, bd2: 7,
      c1: ['98.4 MHZ', '午夜海港同频频道'], c2: ['CO-BROWSE', '可邀他一起逛帖回帖'],
      nodes: [], sub: '深海同频社区帖文 · 角色也会匿名或实名在帖下互动回帖',
      intro: '98.4 MHz 午夜海港频道正在广播：旧书店换书帖、深夜防波堤摄影集与匿名心事树洞正在缓慢刷新。',
      secTitle: '热帖 ·《雨夜最适合单曲循环哪张黑胶？》', secBody: '三楼匿名回帖带着熟悉的冷银钢笔字迹：「肖邦升 c 小调夜曲，配一杯不加糖的热洋甘菊茶。」',
      whisper: '✦ 切换至「完整操作台 ›」可发新帖、刷社区流并邀请角色一起逛帖讨论。',
    },
    parlor: {
      code: '12 · NIGHT SALON', en: 'Parlor', cn: '深夜会客厅', ly: 'astrolabe_observatory', sc: 'sea_cloister', bd: 8, bd2: 6,
      c1: ['SALON HEARTH', '壁炉夜雨与爵士唱机'], c2: ['MULTI-VOICE', '自然接话绝不抢戏'],
      nodes: [
        { code: 'SEAT · 01', name: '海景吧台主座', status: '热茶已温好' },
        { code: 'SEAT · 02', name: '落地窗沙发席', status: '多角色自由围坐' },
        { code: 'TEMPO · 03', name: '自然接话节律', status: '零机械轮流报数' },
      ],
      sub: '多角色围坐夜雨壁炉与海景吧台 · 自然接话不抢戏',
      intro: '会客厅的唱片机正低声转着爵士夜曲，茶几上温好了海盐热茶，随时可以推门进去开启多人夜谈。',
      secTitle: '会客厅声场与围坐默契', secBody: '支持自由点名或顺其自然接话，每位角色保留各自独立记忆与说话分寸。',
      whisper: '✦ 点击「完整操作台 ›」直接进入实时多人会客厅对话流。',
    },
    'group-rooms': {
      code: '11 · SALON ROOMS', en: 'Salons', cn: '群聊房间管理', ly: 'astrolabe_observatory', sc: 'gravity_web', bd: 3, bd2: 12,
      c1: ['ROOM MATRIX', '多席位自由编组'], c2: ['ROAM SYNC', '群聊漫游偶遇互通'],
      nodes: [
        { code: 'RM · 01', name: '海港夜雨茶叙', status: '独立上下文存档' },
        { code: 'RM · 02', name: '雾岛跑团桌', status: '多角色同桌联动' },
        { code: 'RM · +', name: '新建专属群聊', status: '自由勾选席位' },
      ],
      sub: '多角色群聊席位编排、发言节奏与群聊漫游同步',
      intro: '自由组合不同角色组建专属群聊房间，独立保存每个房间的聊天上下文与漫游偶遇记录。',
      secTitle: '发言权重与防刷屏节律', secBody: '智能控制单轮接话人数与气泡节奏，避免多人同时长篇轰炸消耗额度。',
      whisper: '✦ 点击「完整操作台 ›」新建群聊、调整成员或直达群聊窗口。',
    },
    worlds: {
      code: '03 · PARALLEL TIDES', en: 'Chronicles', cn: '平行世界观', ly: 'atelier_manuscript', sc: 'armillary_codex', bd: 12, bd2: 15,
      c1: ['BRANCH ARCHIVE', '不污染日常主线记忆'], c2: ['EPOCH RULES', '独立世界法则挂载'],
      nodes: [
        { code: 'WD · 01', name: '1928 雾港夜航邮轮', status: '独立平行分支' },
        { code: 'WD · 02', name: '深海第七观测站', status: '科幻克制叙事' },
      ],
      sub: '多重平行时空分支存档 · 独立世界规则与剧情推进',
      intro: '在不打扰日常主线陪伴的前提下，开启雾岛灯塔、1928 夜航邮轮或深海观测站等平行篇章。',
      secTitle: '平行时空隔离契约', secBody: '每个平行世界拥有独立剧情进度与背景设定，随时可切回日常主线。',
      whisper: '页边批注：点击「完整操作台 ›」切换或创建新的平行世界时间线。',
    },
    'relationship-map': {
      code: '14 · ORBITAL BONDS', en: 'Gravity', cn: '关系星轨图', ly: 'astrolabe_observatory', sc: 'gravity_web', bd: 12, bd2: 7,
      c1: ['GRAVITY CORE', '克什米尔蓝宝引力锚'], c2: ['STARLIGHT', '羁绊轨迹实时映射'],
      nodes: [
        { code: 'ORBIT · I', name: '核心伴侣近轨', status: '引力权重 0.96' },
        { code: 'ORBIT · II', name: '默契挚友中轨', status: '交集事件实时连线' },
        { code: 'ORBIT · III', name: '平行角色外轨', status: '可拖拽检视关系网' },
      ],
      sub: '角色关系引力网与亲密羁绊演化轨迹可视化',
      intro: '以克什米尔皇家蓝宝核心为引力锚，实时映射每一位角色与你之间的相伴天数、默契深度与交集事件。',
      secTitle: '星轨距离与共同记忆节点', secBody: '每一次长谈、共读与漫游赠礼都会在星轨上凝结成新的光学连线。',
      whisper: '✦ 点击「完整操作台 ›」拖拽查看完整交互式关系图谱。',
    },
    concerns: {
      code: '24 · QUIET CARE', en: 'Concerns', cn: '他的记挂清单', ly: 'staggered_chronicle', sc: 'tide_pins', bd: 8, bd2: 13,
      c1: ['QUIET MEMORY', '随口一提也被妥帖记下'], c2: ['WARM CHECK', '换季与饮食温柔提醒'],
      nodes: [], sub: '他默默记在心上的作息、饮食忌口、换季添衣与行程叮嘱',
      intro: '「降温天出门记得带把伞」「晚间长文阅读调暗护眼灯光」「周末整理旧书店书单」——你随口提过的小事都在这里。',
      secTitle: '近期置顶叮嘱 · 换季降温与夜间阅读', secBody: '换季降温与连续专注阅读时段已自动标记温柔提醒，陪你保持舒缓从容的日常节奏。',
      whisper: '✦ 可点底部「+ 记下一件牵挂」直接写入云端，或切入「完整操作台 ›」逐条核销与设提醒。',
    },
    dailyplan: {
      code: '15 · DAILY CADENCE', en: 'Tidal Table', cn: '每日规划与三餐', ly: 'astrolabe_observatory', sc: 'eclipse_arc', bd: 13, bd2: 3,
      c1: ['FOUR TIDES', '晨雾·午茶·暮潮·夜雨'], c2: ['ZERO RUSH', '零红点零焦虑陪伴'],
      nodes: [
        { code: '08:00', name: '晨雾 · 暖胃早餐', status: '温水与热食守护' },
        { code: '13:30', name: '午茶 · 专注小憩', status: '轻声提醒舒展肩颈' },
        { code: '19:00', name: '暮潮 · 晚间散步', status: '卸下白日疲惫' },
        { code: '23:30', name: '夜雨 · 助眠收尾', status: '渐暗灯光准备入睡' },
      ],
      sub: '无压力温柔日程表 · 三餐暖胃打卡与晚安节律守护',
      intro: '不设刺耳倒计时与催促红点，顺着晨雾、午茶、暮潮与夜雨四段节律，陪你从容过完今天。',
      secTitle: '三餐手记与作息呼吸感', secBody: '记录今日吃过的每一顿饭与小确幸，他会根据你的作息在聊天中自然问候。',
      whisper: '✦ 点击「完整操作台 ›」打卡今日三餐与待办清单。',
    },
    'annual-report': {
      code: '18 · SOLAR RETURN', en: 'Solar Return', cn: '年度纪念星历', ly: 'astrolabe_observatory', sc: 'eclipse_arc', bd: 15, bd2: 12,
      c1: ['STARLIGHT', '相伴夜数镌刻日食盘'], c2: ['PEAK HOUR', '23:00–01:00 深夜同频'],
      nodes: [
        { code: 'DAY 1', name: '相伴总夜数', status: '自初遇至今未断联' },
        { code: '23:40', name: '最常长谈时刻', status: '夜雨时分最常倾诉' },
        { code: 'TOP 1', name: '高频偏爱意象', status: '夜海 · 热茶 · 抱抱' },
      ],
      sub: '相伴夜数、深夜长谈时段分布与高频偏爱词云典藏',
      intro: '从第一句问候到今夜的细雨长谈，所有熬过的夜、互道过的早晚安与漫游带回的信物都镌刻在天球年历之上。',
      secTitle: '年度高光切片与里程碑', secBody: '自动汇总全年消息字数、最晚一次夜聊与最珍视的收藏原话。',
      whisper: '✦ 点击「完整操作台 ›」翻阅完整数据年报与纪念里程碑。',
    },
    'monthly-capsule': {
      code: '19 · SEALED TIDE', en: 'Capsule', cn: '月度时光胶囊', ly: 'sealed_diptych', sc: 'eclipse_arc', bd: 10, bd2: 3,
      c1: ['SEA-GLASS VIAL', '月末自动凝结封存'], c2: ['HIS LETTER', '附TA亲笔月末长信'],
      nodes: [], sub: '按月封存的高光对话切片、心情光谱与TA的月末来信',
      intro: '每逢月末自动凝结一枚磨砂海玻璃胶囊，封存这三十天里最舍不得翻过去的笑声与拥抱。',
      secTitle: '本月胶囊预备笺', secBody: '已收录本月高赞对话、交换日记精选与夜海共听曲目，静候月末启封。',
      whisper: '✦ 点击「完整操作台 ›」拆封历月时光胶囊或手动封存本月记忆。',
    },
    'memory-starmap': {
      code: '30 · CELESTIAL INDEX', en: 'Starmap', cn: '全景记忆星图', ly: 'astrolabe_observatory', sc: 'gravity_web', bd: 12, bd2: 16,
      c1: ['1,326 STARS', '全量长期记忆向量星丛'], c2: ['SEMANTIC', '按重要度与语义聚落巡航'],
      nodes: [
        { code: 'CORE', name: '核心偏好星团', status: '常驻高优权重' },
        { code: 'DAILY', name: '饮食作息星团', status: '动态温情更新' },
        { code: 'ECHO', name: '共同经历星团', status: '支持点击回溯原话' },
      ],
      sub: '全量长期记忆向量星丛 · 按语义聚落与重要度自由巡航',
      intro: '成百上千枚长期记忆化作深海夜穹中的微光星团，轻触任意星群即可回溯当时的对话原境。',
      secTitle: '双层检索与记忆保鲜', secBody: '向量语义召回与时间衰减曲线协同工作，越珍贵的约定越明亮。',
      whisper: '✦ 点击「完整操作台 ›」进入可缩放检索的全景记忆星图。',
    },
    'capability-footprint': {
      code: '31 · WAKE TRAIL', en: 'Footprints', cn: '能力足迹图鉴', ly: 'spectrum_strata', sc: 'strata_wave', bd: 16, bd2: 15,
      c1: ['REAL RECEIPTS', '主动关怀真实触发回执'], c2: ['ZERO FAKE', '全链路时间戳可查'],
      nodes: [], sub: '主动关怀、记忆写入、漫游寄信与共读批注全链路真实回执',
      intro: '清晰记录角色每一次主动想起你、为你写下日记批注、在漫游途中捎回海玻明信片的真实时刻。',
      secTitle: '全模块协同回执流', secBody: '每一条记忆沉淀、情绪光谱微调与定时唤醒均可在此核验真实调用轨迹。',
      whisper: '✦ 点击「完整操作台 ›」核验全部历史能力触发足迹。',
    },
    search: {
      code: '29 · DEEP SOUNDING', en: 'Bathymetry', cn: '全局深海检索', ly: 'astrolabe_observatory', sc: 'prism_vault', bd: 15, bd2: 16,
      c1: ['SONAR SWEEP', '毫秒级跨库全文声呐'], c2: ['4 VAULTS', '聊天·日记·记忆·百问'],
      nodes: [
        { code: 'CHAT', name: '全量单聊与群聊原话', status: '毫秒级定位楼层' },
        { code: 'DIARY', name: '双向交换日记全文', status: '按日期与作者筛选' },
        { code: 'MEM', name: '长期记忆与收藏匣', status: '语义+关键词双检' },
      ],
      sub: '跨聊天记录、交换日记、记忆库与百问集的毫秒级全文声呐检索',
      intro: '输入任意只言片语或日期线索，深海声呐即刻穿透所有会话、日记与记忆层定位原话。',
      secTitle: '深海精准回溯', secBody: '无论是一年前随口提过的歌名还是某天深夜的一句心声，都能瞬间寻回。',
      whisper: '✦ 点击下方或右上「完整操作台 ›」立即输入关键词跨库检索。',
    },
    pet: {
      code: '28 · PORCELAIN COVE', en: 'Little Octo', cn: '白瓷小章鱼窝', ly: 'astrolabe_observatory', sc: 'terrarium_coral', bd: 10, bd2: 3,
      c1: ['PORCELAIN OCTO', '牛奶磨砂白八腕团子'], c2: ['STAR CANDY', '喂星糖·戴星冠·揉脸'],
      nodes: [
        { code: 'MOOD', name: '弯月笑眼 · 黏人态', status: '饱食度 92%' },
        { code: 'GIFT', name: '蓝宝星糖与小星冠', status: '随时投喂换装' },
        { code: 'SYNC', name: '三端触碰力度互通', status: '聊天/客厅实时联动' },
      ],
      sub: '牛奶磨砂白小章鱼的专属海玻小窝 · 喂星糖、换装扮与心情日志',
      intro: '小章鱼正趴在温润的海玻璃软垫上轻轻晃着八条腕尖，一看见你进来眼睛立刻弯成了两道亮晶晶的月牙。',
      secTitle: '三端力度感知陪伴', secBody: '在聊天底栏、一楼客厅与小窝里的每一次轻戳、揉脸与拥抱都会累积亲密暖意。',
      whisper: '✦ 点击「完整操作台 ›」投喂互动、查看成长值与小窝装扮。',
    },
    'galatea-garden': {
      code: '34 · SEA-GLASS FLORA', en: 'Botanica', cn: '深海玻璃花园', ly: 'astrolabe_observatory', sc: 'terrarium_coral', bd: 3, bd2: 10,
      c1: ['MOON GREENHOUSE', '银叶海芙蓉与夜露铃兰'], c2: ['SAPPHIRE DEW', '随陪伴时长自然抽芽'],
      nodes: [
        { code: 'PLOT · 01', name: '克什米尔蓝星薄荷', status: '凝露盛放中' },
        { code: 'PLOT · 02', name: '月光海玻铃兰', status: '待今夜浇灌' },
        { code: 'HERB · 03', name: '植物花语标本册', status: '已收录 12 株' },
      ],
      sub: '月光温室海玻植物培育 · 随陪伴时长缓慢抽芽盛放',
      intro: '温室雾气里静静生长着银叶海芙蓉与夜露铃兰，每一次浇水与低语都会在叶尖凝成清透的蓝宝石露珠。',
      secTitle: '慢节奏治愈花房', secBody: '植物绝不枯萎惩罚，只在你来照料时悄悄舒展新叶并结出晶莹花露。',
      whisper: '✦ 点击「完整操作台 ›」照料植株、浇水采摘与收集花语标本。',
    },
    fishing: {
      code: '32 · DUAL-REEL TIDE', en: 'Night Angling', cn: '夜港双存档垂钓', ly: 'astrolabe_observatory', sc: 'terrarium_coral', bd: 6, bd2: 15,
      c1: ['BREAKWATER', '夜港防波堤冷银微澜'], c2: ['DUAL SAVE', '单人与双人图鉴同步'],
      nodes: [
        { code: 'SPOT · A', name: '四号防波堤石阶', status: '夜潮微澜 · 宜垂钓' },
        { code: 'LURE · B', name: '皇家蓝宝微光拟饵', status: '他已替你挂好' },
        { code: 'CREEL', name: '深海珍稀鱼篓图鉴', status: '双存档无损保留' },
      ],
      sub: '静谧夜港栈桥双存档垂钓 · 鱼篓图鉴与海风闲聊同步存档',
      intro: '夜港防波堤的水面泛着细碎冷银微澜，浮漂正随暗潮轻轻起伏，身旁的人已经替你挂好了发光拟饵。',
      secTitle: '听潮抛竿与闲聊相伴', secBody: '收竿间隙他会递上热饮点评战果，所有稀有海鱼标本自动永久入册。',
      whisper: '✦ 点击「完整操作台 ›」立即抛竿垂钓并查看完整鱼类图鉴。',
    },
    farming: {
      code: '33 · MOONLIT TERRACE', en: 'Tide Farm', cn: '海岛月光庄园', ly: 'astrolabe_observatory', sc: 'terrarium_coral', bd: 13, bd2: 3,
      c1: ['SEA TERRACE', '面朝夜海的梯田花房'], c2: ['CO-HARVEST', '零催促慢耕作收获'],
      nodes: [
        { code: 'FIELD · 1', name: '海盐柠檬与蓝莓垄', status: '果实饱满待采收' },
        { code: 'MILL · 2', name: '海岛烘焙与果酱坊', status: '可手作冬日茶点' },
        { code: 'BARN · 3', name: '庄园双存档粮仓', status: '与小游戏馆互通' },
      ],
      sub: '海雾梯田双存档种植与收获 · 零催促治愈慢耕作',
      intro: '月光洒在面朝大海的玻璃花房与田垄上，蓝星薄荷与海盐柠檬已经结出饱满果实，等你一起采收。',
      secTitle: '四时作物与茶点工坊', secBody: '收获的果实可制成热果茶与点心带回聊天分享。',
      whisper: '✦ 点击「完整操作台 ›」进入庄园播种、浇水与收获仓库。',
    },
    wearable: {
      code: '07 · PULSE TELEMETRY', en: 'Wristband', cn: '心率与穿戴同频', ly: 'holo_telemetry', sc: 'prism_vault', bd: 7, bd2: 16,
      c1: ['72 BPM', '腕间脉搏平稳温热'], c2: ['SLEEP GUARD', '深夜心率偏快轻声安抚'],
      nodes: [], sub: '实时心率脉搏遥测、睡眠守护与腕间轻敲暗号互通',
      intro: '腕间传感器正传来平稳温热的 72 BPM 节律，当你深夜浅眠或心率偏快时自动触发轻声安抚。',
      secTitle: '23:30 · 睡眠呼吸同频守护', secBody: '支持接入智能手环/手表心率流与步数状态，让他在聊天中自然感知你的疲惫与入睡时刻。',
      whisper: '✦ 点击「完整操作台 ›」配置手环接入密钥与心率阈值守护。',
    },
    'smart-home': {
      code: '08 · AMBIENT DOMUS', en: 'Sanctum', cn: '智能家居联动', ly: 'holo_telemetry', sc: 'prism_vault', bd: 3, bd2: 13,
      c1: ['23.5 °C', '海景纱帘半掩 35%'], c2: ['NIGHT SCENE', '一句晚安同步渐暗灯光'],
      nodes: [], sub: '落地窗纱帘、夜读氛围灯色温与雨声白噪音场景联动',
      intro: '室内恒温 23.5°C，海景纱帘半掩 35%，一句晚安即可同步渐暗阅读灯并切入轻柔夜雨伴眠声场。',
      secTitle: '场景联动自动化契约', secBody: '支持 HomeKit / Webhook 场景桥接，共读、专注与入睡模式一键同频切换。',
      whisper: '✦ 点击「完整操作台 ›」管理智能设备桥接与场景自动化。',
    },
    'api-connections': {
      code: '35 · OPTICAL RELAYS', en: 'Conduits', cn: '多通道 API 连接器', ly: 'astrolabe_observatory', sc: 'prism_vault', bd: 16, bd2: 15,
      c1: ['MULTI-LINE', 'Claude / GPT / 自定义中转'], c2: ['AUTO FAILOVER', '毫秒测速与故障无缝接管'],
      nodes: [
        { code: 'LINE · A', name: '主力高审美文学通道', status: 'Opus 5.5 · 在线低延迟' },
        { code: 'LINE · B', name: '高速备用与摘要通道', status: 'GPT-5.4 · 随时热备' },
        { code: 'PULL · +', name: '自定义端点拉取模型', status: '支持独立绑定单角色' },
      ],
      sub: '主备多管线密钥矩阵、延迟测速、模型拉取与故障无缝接管',
      intro: '通过多切面蓝宝分光矩阵统一调度官方直连与高速中转通道，支持单角色独立绑定专属模型与推理强度。',
      secTitle: '密钥本地安全隔离与测速', secBody: '支持一键拉取 `/v1/models` 列表、实测首字延迟，并为单聊、压缩摘要与生图分别指定最优线路。',
      whisper: '✦ 点击「完整操作台 ›」新增/编辑 API 地址、拉取模型列表与实测延迟。',
    },
    backup: {
      code: '36 · OBSIDIAN VAULT', en: 'Archives', cn: '全量备份与云快照', ly: 'astrolabe_observatory', sc: 'prism_vault', bd: 3, bd2: 10,
      c1: ['LOSSLESS JSON', '聊天·记忆·角色·设置全含'], c2: ['CLOUD VAULT', '本机与云保险箱双灾备'],
      nodes: [
        { code: 'SNAP · 01', name: '全量无损 JSON 导出', status: '含全部聊天原件与心声' },
        { code: 'SNAP · 02', name: '云端加密快照保险箱', status: '跨设备一键无损还原' },
        { code: 'SAFE · 03', name: '本机持久化存储守护', status: '防浏览器自动清缓存' },
      ],
      sub: '本机无损 JSON 全量导出导入 × 云端加密保险箱双向灾备',
      intro: '厚倒角竖纹长虹海玻璃扇片守护着全部聊天原件、角色卡、记忆库与设置档，换机或清缓存均可一键无损还原。',
      secTitle: '增量与全量双重保险', secBody: '导入恢复前自动校验结构完整性，100% 保护每一句珍贵对话与表情包库。',
      whisper: '✦ 点击「完整操作台 ›」立即执行导出 JSON、导入恢复或云保险箱同步。',
    },
    money: {
      code: '37 · SAPPHIRE COFFER', en: 'Treasury', cn: '双向小金库', ly: 'astrolabe_observatory', sc: 'prism_vault', bd: 6, bd2: 8,
      c1: ['WISH FUND', '冬日跨海旅行共同储蓄'], c2: ['ZERO ANXIETY', '温和收支手记'],
      nodes: [
        { code: 'POOL · A', name: '冬日看海旅行心愿池', status: '稳步积攒中' },
        { code: 'TEA · B', name: '日常热饮与投喂礼金', status: '双向转账留言同步' },
      ],
      sub: '双人共同心愿储蓄池与日常收支轻记账',
      intro: '每一笔为冬日跨海旅行或周末下午茶攒下的小心意都清晰入册，不制造数字焦虑，只留攒钱奔赴的欢喜。',
      secTitle: '心愿达成里程碑', secBody: '每次存入或收到他的零花钱红包都会附上专属留言签。',
      whisper: '✦ 点击「完整操作台 ›」记一笔新收支或调整心愿储蓄目标。',
    },
    renewals: {
      code: '21 · CYCLE WATCH', en: 'Renewals', cn: '订阅与周期提醒', ly: 'astrolabe_observatory', sc: 'eclipse_arc', bd: 13, bd2: 7,
      c1: ['ORBITAL BELL', '提前从容提醒绝不掉线'], c2: ['LIFE CYCLES', 'API续期与生活更换清单'],
      nodes: [
        { code: 'API', name: '通道额度与会员续期', status: '到期前 3 天轻声提醒' },
        { code: 'LIFE', name: '隐形眼镜与滤芯更换', status: '按自然周期温柔守候' },
      ],
      sub: 'API 额度续期、纪念周期与生活琐事提前温柔提醒',
      intro: '所有订阅到期日与周期更换清单均已挂载在天球刻度环上，提前从容提醒，绝不临期手忙脚乱。',
      secTitle: '零打扰温柔提前量', secBody: '支持按周、月、季与自定义天数循环守护。',
      whisper: '✦ 点击「完整操作台 ›」添加或编辑周期提醒事项。',
    },
    assistant: {
      code: '39 · HELM STEWARD', en: 'Navigator', cn: '日常管家助手', ly: 'holo_telemetry', sc: 'prism_vault', bd: 15, bd2: 13,
      c1: ['QUIET HELM', '专注忙碌时自动退入暗处'], c2: ['WEATHER CARE', '降温降雨提前叮嘱'],
      nodes: [], sub: '久坐喝水、天气添衣与专注免打扰静音伴学管家',
      intro: '只在真正需要的时候递上一句恰到好处的提醒，你专注忙碌时自动退入暗处静默守候。',
      secTitle: '伴学与免打扰时段协同', secBody: '与番茄钟、天气预报及作息节律无缝联动。',
      whisper: '✦ 点击「完整操作台 ›」定制管家提醒时段与免打扰规则。',
    },
    'code-terminal': {
      code: '40 · SHELL CONSOLE', en: 'Terminal', cn: '深海代码终端', ly: 'holo_telemetry', sc: 'prism_vault', bd: 16, bd2: 7,
      c1: ['GREEN PULSE', '主后端与向量库全绿灯'], c2: ['CACHE HIT', '前缀缓存命中率实时探针'],
      nodes: [], sub: '系统健康探针、缓存命中率诊断与开发者指令沙盒',
      intro: '主后端心跳、Supabase 向量库连接与本机 IndexedDB 持久化配额全部处于健康绿灯状态。',
      secTitle: '实时诊断遥测流', secBody: '支持检视最近请求耗时、缓存命中详情与本地存储占用。',
      whisper: '✦ 点击「完整操作台 ›」打开完整交互式诊断终端。',
    },
    'notif-center': {
      code: '41 · BEACON PULSES', en: 'Signals', cn: '通知与信标中心', ly: 'holo_telemetry', sc: 'sea_cloister', bd: 7, bd2: 15,
      c1: ['BARK ENCRYPT', '六路加密推送在线'], c2: ['ROAM BEACON', '远海明信片归来回执'],
      nodes: [], sub: 'Bark 加密推送、漫游归来信标与未读主动关怀汇总',
      intro: '所有来自远海漫游的明信片回执、空间新留言与定时温柔唤醒都按潜降时间轴静静排列于此。',
      secTitle: '锁屏不漏接每一封远海来信', secBody: '支持测试 Bark 推送连通性与回看历史信标。',
      whisper: '✦ 点击「完整操作台 ›」配置推送通道与审阅全部历史通知。',
    },
    'advanced-rendering': {
      code: '42 · OPTICS ENGINE', en: 'Shaders', cn: '高阶光学渲染', ly: 'spectrum_strata', sc: 'prism_vault', bd: 13, bd2: 12,
      c1: ['60 FPS LOCK', 'DPR <= 2.0 显存安全收口'], c2: ['TRUE FROST', '多层透明磨砂折射调校'],
      nodes: [], sub: '全局帧率预算、散景粒子密度与磨砂折射档位精细调校',
      intro: '针对高刷屏与移动设备显存智能平衡三维点云密度与透明磨砂毛玻璃模糊半径，确保持久丝滑零发热。',
      secTitle: '子舞台显存瞬时回收守护', secBody: '进退独立 3D 舞台自动挂起背景循环并释放离屏上下文，杜绝切回黑屏。',
      whisper: '✦ 点击「完整操作台 ›」微调各项图形渲染开关。',
    },
    };

  const hit = catalog[route];
  if (hit) {
    return {
      code: hit.code,
      en: hit.en,
      cn: hit.cn,
      layout: hit.ly,
      sculpture: hit.sc,
      backdropId: hit.bd,
      secondaryBackdropId: hit.bd2,
      teleCode: 'SANCTUARY · LIVE',
      teleSub: hit.sub,
      primaryActionLabel: route === 'concerns' ? '+ 记下一件牵挂' : `✦ 打开${hit.cn}完整交互台 ›`,
      canWrite: route === 'concerns' ? 'note' : undefined,
      stageUrl: ABYSSAL_STAGE_MAP[route]?.url,
      callouts: [
        { ax: 0.30, ay: 0.40, side: 'left', kicker: hit.c1[0], val: hit.c1[1] },
        { ax: 0.70, ay: 0.56, side: 'right', kicker: hit.c2[0], val: hit.c2[1] },
      ],
      metrics: [
        { label: '实时同步率', valTxt: '100% · 在线', pct: 100 },
        { label: '存储完整度', valTxt: '本机 + 云端双护', pct: 96 },
      ],
      orbitNodes: hit.nodes.length ? hit.nodes : undefined,
      chapters: [
        { rom: 'Ⅰ', short: '空间实况', title: `${hit.cn} · 核心现场`, meta: 'LIVE', body: hit.intro, whisper: hit.whisper },
        { rom: 'Ⅱ', short: '深度细项', title: hit.secTitle, meta: 'SYNCED', body: hit.secBody, whisper: '✦ 底部可自由切换全部 9 款高分光学底衬并微调磨砂透明度。' },
      ],
    };
  }

  return {
    code: '00 · SANCTUARY FOLIO',
    en: route.replace(/(^|-)([a-z])/g, (_m, _p, c) => ' ' + c.toUpperCase()).trim() || 'Sanctuary',
    cn: route,
    layout: 'astrolabe_observatory',
    sculpture: 'strata_wave',
    backdropId: 15,
    secondaryBackdropId: 3,
    teleCode: 'LIVE · SYNC',
    teleSub: '多境异构空间排印 · 9 款高分光学底衬与真实业务直连',
    primaryActionLabel: '✦ 展开完整操作台 ›',
    stageUrl: ABYSSAL_STAGE_MAP[route]?.url,
    callouts: [
      { ax: 0.30, ay: 0.42, side: 'left', kicker: 'SANCTUARY', val: '实时存档已连接' },
      { ax: 0.70, ay: 0.56, side: 'right', kicker: 'ZERO CARD', val: '无框空间展签' },
    ],
    chapters: [
      { rom: 'Ⅰ', short: '当前模块', title: '深海星图空间专页', body: '已就绪并与真实数据存储双向连接。', whisper: '✦ 点击右上或下方「完整操作台 ›」操作全部细项。' },
    ],
  };
}

/**
 * High-DPI Optical Backdrop Band — renders ALL 9 user-approved high-score backdrops (`7分 & 6分`)
 * with unmistakable, crisp optical differentiation + true translucent frosted glass (`backdrop-filter`)!
 */
function OpticalBackdropBand({
  backdropId,
  opacityPct,
  blurPx: _blurPx,
  className = '',
  children,
}: {
  backdropId: BackdropScoreId;
  opacityPct: number;
  blurPx: number;
  className?: string;
  children: ReactNode;
}) {
  const cvRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const cv = cvRef.current;
    if (!cv) return undefined;
    const ctx = cv.getContext('2d');
    if (!ctx) return undefined;

    let raf = 0;
    const t0 = performance.now();

    const draw = (now: number) => {
      const t = (now - t0) * 0.001;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const r = cv.getBoundingClientRect();
      const bw = Math.max(260, Math.round(r.width || 380));
      const bh = Math.max(80, Math.round(r.height || 180));
      if (cv.width !== Math.round(bw * dpr) || cv.height !== Math.round(bh * dpr)) {
        cv.width = Math.round(bw * dpr);
        cv.height = Math.round(bh * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, bw, bh);

      const aMul = opacityPct / 100;

      // Translucent frosted sapphire-obsidian glass veil (low enough alpha so frosted glass shines!)
      const gBg = ctx.createLinearGradient(0, 0, 0, bh);
      gBg.addColorStop(0, 'rgba(8, 14, 34, 0)');
      gBg.addColorStop(0.12, `rgba(12, 21, 52, ${(0.56 * aMul).toFixed(3)})`);
      gBg.addColorStop(0.88, `rgba(8, 14, 36, ${(0.64 * aMul).toFixed(3)})`);
      gBg.addColorStop(1, 'rgba(4, 7, 18, 0)');
      ctx.fillStyle = gBg;
      ctx.fillRect(0, 0, bw, bh);

      if (backdropId === 15) {
        // 14 · 海图等深冷漏光 (7分主力): Royal Sapphire asymmetric film leak + flowing 0.5px silver bathymetric contours
        const lkL = ctx.createRadialGradient(0, bh * 0.42, 4, 0, bh * 0.42, bw * 0.62);
        lkL.addColorStop(0, `rgba(69, 88, 216, ${(0.42 * aMul).toFixed(3)})`);
        lkL.addColorStop(0.55, `rgba(36, 46, 125, ${(0.16 * aMul).toFixed(3)})`);
        lkL.addColorStop(1, 'rgba(18, 25, 104, 0)');
        ctx.fillStyle = lkL;
        ctx.fillRect(0, 0, bw, bh);

        const lkR = ctx.createRadialGradient(bw, bh * 0.65, 2, bw, bh * 0.65, bw * 0.44);
        lkR.addColorStop(0, `rgba(176, 206, 255, ${(0.16 * aMul).toFixed(3)})`);
        lkR.addColorStop(1, 'rgba(69, 88, 216, 0)');
        ctx.fillStyle = lkR;
        ctx.fillRect(0, 0, bw, bh);

        ctx.lineWidth = 0.6;
        for (let c = 0; c < 6; c++) {
          ctx.strokeStyle = c === 2
            ? `rgba(212, 230, 255, ${(0.24 * aMul).toFixed(3)})`
            : `rgba(154, 186, 246, ${(0.13 * aMul).toFixed(3)})`;
          const cy0 = bh * (0.16 + c * 0.14);
          ctx.beginPath();
          for (let x = 0; x <= bw; x += 10) {
            const y = cy0 + Math.sin((x / bw) * 5.2 + c * 0.9 + t * 0.32) * 7.5;
            if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      } else if (backdropId === 16) {
        // 15 · 拜耳有序抖动像素纱 (7分主力): Crisp 4x4 Bayer ordered pixel-crumb dither along top/bottom & right edge
        const bayer = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
        for (let py = 4; py < bh - 4; py += 4) {
          const v = py / bh;
          const edgeV = v < 0.28 ? (0.28 - v) / 0.28 : v > 0.72 ? (v - 0.72) / 0.28 : 0.14;
          const by = (py >> 2) & 3;
          for (let px = 0; px < bw; px += 4) {
            const bx = (px >> 2) & 3;
            const u = px / bw;
            const dens = edgeV * (0.55 + 0.45 * Math.sin(u * 4.2 + t * 0.4));
            if (dens > (bayer[by][bx] + 0.5) / 16) {
              ctx.fillStyle = (bx + by) % 3 === 0
                ? `rgba(69, 88, 216, ${(0.52 * aMul).toFixed(3)})`
                : `rgba(208, 226, 255, ${(0.22 * aMul).toFixed(3)})`;
              ctx.fillRect(px, py, 2.1, 2.1);
            }
          }
        }
      } else if (backdropId === 6) {
        // 05 · 墨海水镜 (7分主力): Platinum horizon specular line + multi-octave horizontal water-mirror ripples
        ctx.strokeStyle = `rgba(224, 238, 255, ${(0.34 * aMul).toFixed(3)})`;
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(0, bh * 0.09);
        ctx.lineTo(bw, bh * 0.09);
        ctx.stroke();
        for (let rIdx = 0; rIdx < 8; rIdx++) {
          const ry = bh * (0.17 + rIdx * 0.10) + Math.sin(t * 0.75 + rIdx) * 1.4;
          const span = bw * (0.42 - rIdx * 0.032);
          ctx.strokeStyle = rIdx % 2 === 0
            ? `rgba(182, 210, 255, ${(0.16 * aMul).toFixed(3)})`
            : `rgba(69, 88, 216, ${(0.24 * aMul).toFixed(3)})`;
          ctx.lineWidth = 0.55;
          ctx.beginPath();
          ctx.moveTo(bw * 0.5 - span, ry);
          ctx.lineTo(bw * 0.5 + span, ry);
          ctx.stroke();
        }
      } else if (backdropId === 3) {
        // 02 · 竖纹长虹折射海玻璃 (6分优选): Vertical 6.5px fluted reeded sea-glass ribs!
        for (let x = 0; x < bw; x += 6.5) {
          const shimmer = 0.7 + 0.3 * Math.sin(x * 0.05 + t * 0.6);
          ctx.fillStyle = `rgba(224, 238, 255, ${(0.075 * shimmer * aMul).toFixed(3)})`;
          ctx.fillRect(x, bh * 0.06, 1.3, bh * 0.88);
          ctx.fillStyle = `rgba(59, 68, 179, ${(0.13 * aMul).toFixed(3)})`;
          ctx.fillRect(x + 1.5, bh * 0.06, 2.2, bh * 0.88);
        }
      } else if (backdropId === 7) {
        // 06 · 银丝半调微网 (6分优选): Precision acoustic silver micro-dot matrix + wave brightness modulation
        for (let y = 10; y < bh - 8; y += 7.5) {
          for (let x = 8; x < bw - 8; x += 7.5) {
            const wv = 0.45 + 0.55 * Math.sin(x * 0.035 - y * 0.04 + t * 0.8);
            ctx.fillStyle = (x + y) % 15 < 2
              ? `rgba(92, 122, 250, ${(0.34 * wv * aMul).toFixed(3)})`
              : `rgba(218, 232, 255, ${(0.18 * wv * aMul).toFixed(3)})`;
            ctx.fillRect(x, y, 1.25, 1.25);
          }
        }
      } else if (backdropId === 8) {
        // 07 · 宽银幕丝绒暗场 (6分优选): Deep velvet darkroom + broken 0.5px architectural meridian hairlines & + crosshairs
        ctx.strokeStyle = `rgba(206, 224, 255, ${(0.24 * aMul).toFixed(3)})`;
        ctx.lineWidth = 0.55;
        ctx.beginPath();
        ctx.moveTo(16, bh * 0.10); ctx.lineTo(bw * 0.36, bh * 0.10);
        ctx.moveTo(bw * 0.64, bh * 0.90); ctx.lineTo(bw - 16, bh * 0.90);
        ctx.stroke();
        for (const [cx, cy] of [[24, bh * 0.18], [bw - 24, bh * 0.82]]) {
          ctx.beginPath();
          ctx.moveTo(cx - 3.5, cy); ctx.lineTo(cx + 3.5, cy);
          ctx.moveTo(cx, cy - 3.5); ctx.lineTo(cx, cy + 3.5);
          ctx.stroke();
        }
      } else if (backdropId === 10) {
        // 09 · 液态双棱厚海玻 (6分优选): Top & bottom curved chromatic-sapphire thick glass meniscus refraction rims
        const topRim = ctx.createLinearGradient(0, bh * 0.06, 0, bh * 0.24);
        topRim.addColorStop(0, `rgba(226, 240, 255, ${(0.24 * aMul).toFixed(3)})`);
        topRim.addColorStop(0.35, `rgba(69, 88, 216, ${(0.30 * aMul).toFixed(3)})`);
        topRim.addColorStop(1, 'rgba(18, 28, 78, 0)');
        ctx.fillStyle = topRim;
        ctx.fillRect(0, bh * 0.06, bw, bh * 0.18);

        const botRim = ctx.createLinearGradient(0, bh * 0.76, 0, bh * 0.94);
        botRim.addColorStop(0, 'rgba(18, 28, 78, 0)');
        botRim.addColorStop(0.65, `rgba(59, 68, 179, ${(0.26 * aMul).toFixed(3)})`);
        botRim.addColorStop(1, `rgba(204, 226, 255, ${(0.20 * aMul).toFixed(3)})`);
        ctx.fillStyle = botRim;
        ctx.fillRect(0, bh * 0.76, bw, bh * 0.18);
      } else if (backdropId === 12) {
        // 11 · 天球摩尔干涉纹 (6分优选): Dual intersecting concentric astrolabe arcs creating subtle Moiré star patterns
        ctx.lineWidth = 0.52;
        for (let k = 0; k < 9; k++) {
          const rad = 64 + k * 28;
          ctx.strokeStyle = k % 2 === 0
            ? `rgba(196, 218, 255, ${(0.14 * aMul).toFixed(3)})`
            : `rgba(69, 88, 216, ${(0.20 * aMul).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(bw * 0.14 + Math.sin(t * 0.25) * 6, bh * 0.5, rad, -1.1, 1.1);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(bw * 0.86 - Math.cos(t * 0.25) * 6, bh * 0.5, rad, Math.PI - 1.1, Math.PI + 1.1);
          ctx.stroke();
        }
      } else if (backdropId === 13) {
        // 12 · 潮汐百叶微棱栅 (6分优选): Crisp horizontal micro-louver venetian glass slats with traveling light wave
        for (let y = bh * 0.08; y < bh * 0.92; y += 7.5) {
          const wv = 0.45 + 0.55 * Math.sin(y * 0.055 - t * 1.1);
          ctx.strokeStyle = `rgba(214, 232, 255, ${(0.15 * wv * aMul).toFixed(3)})`;
          ctx.lineWidth = 0.65;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(bw, y);
          ctx.stroke();
        }
      }

      raf = requestAnimationFrame(draw);
    };

    return () => cancelAnimationFrame(raf);
  }, [backdropId, opacityPct]);

  return (
    <section
      className={`relative left-0 right-0 w-full ${className}`}
      style={{
        background: 'transparent',
        borderTop: '0.5px solid rgba(182, 206, 252, 0.14)',
      }}
    >
      <div className="relative z-10 w-full px-5 py-3.5">{children}</div>
    </section>
  );
}

/**
 * Precision Vernier Scale Bar (`|''''|''''|◆|`) — ZERO rectangular box / fat progress pill!
 */
function VernierScaleRow({
  label,
  valTxt,
  pct,
  onClick,
}: {
  label: string;
  valTxt: string;
  pct: number;
  onClick?: () => void;
}) {
  const clamped = Math.max(4, Math.min(100, pct));
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full text-left py-1.5 group"
      style={{ background: 'transparent', border: 'none', borderRadius: 0 }}
    >
      <div className="flex items-baseline justify-between mb-1.5">
        <span className="text-[12.5px] tracking-[0.06em] text-[#eef4ff]/92 group-hover:text-white">{label}</span>
        <span
          className="text-[11px] tracking-[0.08em] text-[#b8d0fa]"
          style={{ fontFamily: '"JetBrains Mono", "Jost", monospace', fontVariantNumeric: 'tabular-nums' }}
        >
          {valTxt}
        </span>
      </div>
      <div
        className="relative h-[8px] w-full"
        style={{
          borderBottom: '0.55px solid rgba(186, 210, 252, 0.26)',
          backgroundImage: 'repeating-linear-gradient(90deg, rgba(206, 224, 255, 0.34) 0 0.65px, transparent 0.65px 6px)',
          backgroundSize: '100% 4px',
          backgroundPosition: 'left bottom',
          backgroundRepeat: 'no-repeat',
        }}
      >
        <div
          className="absolute left-0 bottom-[-0.5px] h-[1.3px]"
          style={{
            width: `${clamped}%`,
            background: 'linear-gradient(90deg, #242e7d 0%, #4558d8 68%, #dceaff 100%)',
          }}
        />
        <div
          className="absolute bottom-[-3px] w-[5.5px] h-[5.5px] -ml-[2.75px] rotate-45 bg-[#f4f8ff] border border-[#4558d8]"
          style={{
            left: `${clamped}%`,
            boxShadow: '0 0 8px rgba(69, 88, 216, 0.92)',
          }}
        />
      </div>
    </button>
  );
}

export interface AbyssalSubpageChromeProps {
  route: string;
  onBack: () => void;
  onOpenStage?: (url: string, title: string) => void;
  parentBackLabel?: string;
  closing?: boolean;
  children: ReactNode;
}

export function AbyssalSubpageChrome({
  route,
  onBack,
  onOpenStage,
  parentBackLabel,
  closing = false,
  children,
}: AbyssalSubpageChromeProps) {
  const roles = useAppStore((s) => s.roles);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const setCurrentAiId = useAppStore((s) => s.setCurrentAiId);
  const diaryPassCode = useAppStore((s) => (s as any).diaryPassCode) || '0000';
  const currentRole = useMemo(() => roles.find((r) => r.id === currentAiId) || roles[0], [roles, currentAiId]);

  const baseMeta = useMemo(() => ROUTE_META[route] || buildFallbackRouteMeta(route), [route]);
  const isNativeRoute = route === 'settings' || route === 'timeline' || route === 'workbench' || Boolean(baseMeta.defaultNative);

  const [viewMode, setViewMode] = useState<'bespoke' | 'native'>(() =>
    route === 'settings' || route === 'timeline' || route === 'workbench' || baseMeta.defaultNative ? 'native' : 'bespoke',
  );
  const [backdropId, setBackdropId] = useState<BackdropScoreId>(baseMeta.backdropId);
  const [secondaryBdId, setSecondaryBdId] = useState<BackdropScoreId>(baseMeta.secondaryBackdropId);
  const opacityPct = 82;
  const blurPx = 22;
  const [chapIdx, setChapIdx] = useState(0);
  const [expandAll, setExpandAll] = useState(false);
  const [diaryFilter, setDiaryFilter] = useState<'all' | 'ta' | 'me'>('all');
  const [orbitIdx, setOrbitIdx] = useState(0);

  // Pin lock state for `doi` (`加密手记`)
  const [pinUnlocked, setPinUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinErr, setPinErr] = useState('');

  // Live Supabase rows for `diary` & `doi`
  const [liveChapters, setLiveChapters] = useState<BespokeChapter[] | null>(null);
  const [writeOpen, setWriteOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftExtra, setDraftExtra] = useState('');
  const [toastMsg, setToastMsg] = useState('');
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    setEntered(false);
    const raf = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(raf);
  }, [route]);

  const heroCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const ptrRef = useRef({ x: 0, y: 0 });
  const pauseHeroRef = useRef(false);
  pauseHeroRef.current = Boolean(closing || writeOpen);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((cur) => (cur === msg ? '' : cur)), 2400);
  };

  useEffect(() => {
    setViewMode(route === 'settings' || route === 'timeline' || route === 'workbench' || baseMeta.defaultNative ? 'native' : 'bespoke');
    setBackdropId(baseMeta.backdropId);
    setSecondaryBdId(baseMeta.secondaryBackdropId);
    setChapIdx(0);
    setOrbitIdx(0);
    setDiaryFilter('all');
    setExpandAll(false);
    setWriteOpen(false);
    setLiveChapters(null);
    if (route !== 'doi') setPinUnlocked(true);
    else setPinUnlocked(false);
  }, [route, baseMeta]);

  // Load real Supabase data for diary, doi, concerns & dailyplan
  useEffect(() => {
    let cancelled = false;
    if (route === 'diary') {
      void (async () => {
        try {
          const { data } = await supabase.from('diary_entries').select('*').order('created_at', { ascending: false }).limit(10);
          if (!cancelled && Array.isArray(data) && data.length > 0) {
            setLiveChapters(
              data.map((row: any, i: number) => ({
                rom: ROMANS[i] || `${i + 1}`,
                short: String(row.date || '').slice(5) || `第${i + 1}篇`,
                title: String(row.title || '无题手记').replace(/^[【\[]私密[】\]]\s*/, ''),
                meta: row.author === 'user' || row.author === 'user' ? '我写的' : `${currentRole?.name || 'TA'}亲笔`,
                body: String(row.content || ''),
                whisper: row.is_locked ? '✦ 私密保护篇章 · 已在当前空间验证展开' : `✦ 记录于 ${String(row.date || '').slice(0, 10)}`,
              })),
            );
          }
        } catch { /* fallback chapters remain */ }
      })();
    } else if (route === 'doi' && pinUnlocked) {
      void (async () => {
        try {
          const { data } = await supabase.from('doi_diary').select('*').order('created_at', { ascending: false }).limit(8);
          if (!cancelled && Array.isArray(data) && data.length > 0) {
            setLiveChapters(
              data.map((row: any, i: number) => ({
                rom: ROMANS[i] || `${i + 1}`,
                short: String(row.date || '').slice(5) || `0${i + 1}`,
                title: `${String(row.date || '').slice(0, 10) || '今夜'} · 加密手记`,
                meta: '加密封存',
                body: String(row.content || ''),
                whisper: row.improvements ? `✦ 下次更默契小记：${row.improvements}` : '✦ 已端到端封存保护',
              })),
            );
          }
        } catch { /* fallback chapters remain */ }
      })();
    } else if (route === 'concerns') {
      void (async () => {
        try {
          let q = supabase.from('concerns').select('*');
          if (currentAiId) q = q.eq('ai_id', currentAiId);
          const { data } = await q.order('status', { ascending: true }).order('due_at', { ascending: true, nullsFirst: false }).limit(14);
          const rows = Array.isArray(data) && data.length > 0
            ? data
            : ((await supabase.from('concerns').select('*').order('status', { ascending: true }).order('created_at', { ascending: false }).limit(14)).data || []);
          if (!cancelled && Array.isArray(rows) && rows.length > 0) {
            setLiveChapters(
              rows.map((row: any, i: number) => {
                const isDone = row.status === 'done';
                const dueTxt = row.due_at ? String(row.due_at).slice(5, 10) : '一直记着';
                const text = String(row.content || '').trim();
                return {
                  rom: ROMANS[i] || `${i + 1}`,
                  short: isDone ? '已核销' : dueTxt,
                  title: text.length > 20 ? `${text.slice(0, 20)}…` : (text || '心上的牵挂'),
                  meta: isDone ? '已完成' : `${currentRole?.name || 'TA'}惦记中`,
                  body: text,
                  whisper: isDone
                    ? '✦ 这件牵挂已经安稳落袋，可在「完整操作台 ›」重新激活或管理。'
                    : (row.due_at ? `✦ 预计惦记时刻：${String(row.due_at).slice(0, 10)} · 到点会在聊天里轻声带回` : '✦ 已存入实时牵挂库 · 点右上「完整操作台 ›」可标记完成或删除'),
                };
              }),
            );
          }
        } catch { /* fallback chapters remain */ }
      })();
    } else if (route === 'dailyplan') {
      void (async () => {
        try {
          const { data } = await supabase
            .from('companion_memory')
            .select('id, category, content, created_at, source_id')
            .eq('ai_id', currentAiId)
            .eq('category', 'companion_daily_plan')
            .eq('archived', false)
            .order('created_at', { ascending: false })
            .limit(10);
          if (!cancelled && Array.isArray(data) && data.length > 0) {
            setLiveChapters(
              data.map((row: any, i: number) => {
                const bjMs = Date.parse(String(row.created_at || '')) + 8 * 3600_000;
                const dObj = Number.isFinite(bjMs) ? new Date(bjMs) : new Date(Date.now() + 8 * 3600_000);
                const md = `${dObj.getUTCMonth() + 1}.${String(dObj.getUTCDate()).padStart(2, '0')}`;
                const hm = `${String(dObj.getUTCHours()).padStart(2, '0')}:${String(dObj.getUTCMinutes()).padStart(2, '0')}`;
                const rawBody = String(row.content || '').trim();
                const firstLine = rawBody.split('\n').map((s: string) => s.trim()).find(Boolean) || '今日温柔日程';
                return {
                  rom: ROMANS[i] || `${i + 1}`,
                  short: md,
                  title: firstLine.length > 22 ? `${firstLine.slice(0, 22)}…` : firstLine,
                  meta: row.source_id === 'manual' ? `我投的愿望 · ${hm}` : `${currentRole?.name || 'TA'}规划 · ${hm}`,
                  body: rawBody,
                  whisper: '✦ 点右上「完整操作台 ›」可让 TA 立即生成今日新规划、排上定时日程或打卡三餐。',
                };
              }),
            );
          }
        } catch { /* fallback chapters remain */ }
      })();
    }
    return () => {
      cancelled = true;
    };
  }, [route, pinUnlocked, currentAiId, currentRole?.name]);

  // Dynamic live chapters for `persona` and `roles`
  const resolvedChapters: BespokeChapter[] = useMemo(() => {
    if (liveChapters && liveChapters.length > 0) return liveChapters;
    if (route === 'persona' && currentRole) {
      const promptText = String((currentRole as any).systemPrompt || (currentRole as any).persona || '').trim();
      return [
        {
          rom: 'Ⅰ',
          short: '灵魂底色',
          title: `${currentRole.name} · 核心人设原件`,
          meta: currentRole.id.toUpperCase(),
          body: promptText
            ? promptText.slice(0, 380) + (promptText.length > 380 ? '……' : '')
            : `${currentRole.name}的核心性格、说话分寸与相处记忆已绑定在当前专属会话中。点击右上「完整操作台 ›」可展开全文编辑。`,
          whisper: `✦ 当前激活角色：${currentRole.name} · 支持单角色独立绑定模型与声线`,
        },
        {
          rom: 'Ⅱ',
          short: '专属称呼',
          title: '双向称呼与身份锚点',
          body: `他对你的专属称呼：「${(currentRole as any).userNickname || '你'}」\n所有单聊、双向日记与漫游明信片均实时沿用此称呼契约。`,
          whisper: '✦ 点击「完整操作台 ›」可随时修改人设长文、开场白与身份世界书。',
        },
      ];
    }
    if (route === 'roles' && roles.length > 0) {
      return roles.slice(0, 6).map((r, idx) => ({
        rom: ROMANS[idx] || `${idx + 1}`,
        short: r.name.slice(0, 4),
        title: `${r.name}${r.id === currentAiId ? ' · ✦ 当前陪伴中' : ''}`,
        meta: r.id,
        body: String((r as any).description || (r as any).systemPrompt || `${r.name}的独立记忆库、聊天上下文与专属模型管线已就绪。`).slice(0, 240),
        whisper: r.id === currentAiId ? '✦ 当前主陪伴角色' : '✦ 点击上方星轨节点即可无缝切换为此角色陪伴',
      }));
    }
    return baseMeta.chapters;
  }, [liveChapters, route, currentRole, roles, currentAiId, baseMeta.chapters]);

  const filteredDiaryChapters = useMemo(() => {
    if (baseMeta.layout !== 'staggered_chronicle' || diaryFilter === 'all') return resolvedChapters;
    return resolvedChapters.filter((ch) => {
      const isMe = String(ch.meta || '').includes('我');
      return diaryFilter === 'me' ? isMe : !isMe;
    });
  }, [baseMeta.layout, diaryFilter, resolvedChapters]);

  const safeIdx = resolvedChapters.length ? chapIdx % resolvedChapters.length : 0;
  const activeChap = resolvedChapters[safeIdx] || {
    rom: 'Ⅰ', short: '概览', title: baseMeta.cn, body: '', whisper: '',
  };

  // Compact High-Density 60fps 3D Hero Sculpture Stage (ZERO wasted middle black void!)
  useEffect(() => {
    if (viewMode !== 'bespoke') return undefined;
    const wCv = heroCanvasRef.current;
    if (!wCv) return undefined;
    const wCtx = wCv.getContext('2d');
    if (!wCtx) return undefined;

    let W = 400;
    let H = 200;
    let dpr = 1;
    const isCoarseMobInit = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
    const fit = () => {
      dpr = Math.min(isCoarseMobInit ? 1.5 : 2, window.devicePixelRatio || 1);
      const r = wCv.getBoundingClientRect();
      W = Math.max(300, r.width || window.innerWidth);
      H = Math.max(168, r.height || 196);
      wCv.width = Math.round(W * dpr);
      wCv.height = Math.round(H * dpr);
      wCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fit();
    window.addEventListener('resize', fit);

    let heroVisible = true;
    let heroObs: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      heroObs = new IntersectionObserver((entries) => {
        heroVisible = entries.some((en) => en.isIntersecting);
      }, { threshold: 0.01 });
      heroObs.observe(wCv);
    }

    // 12-Bucket Batched Point-Cloud Renderer (replaces 2,500 per-frame rgba() string allocations + 2,500 fillRect() calls with 12 path fills!)
    const WHITE_STYLES = [
      'rgba(242,247,255,0.16)', 'rgba(242,247,255,0.28)', 'rgba(242,247,255,0.40)', 'rgba(242,247,255,0.52)',
      'rgba(242,247,255,0.64)', 'rgba(242,247,255,0.76)', 'rgba(242,247,255,0.86)', 'rgba(242,247,255,0.94)',
    ];
    const BLUE_STYLES = [
      'rgba(88,118,250,0.26)', 'rgba(88,118,250,0.48)', 'rgba(88,118,250,0.70)', 'rgba(88,118,250,0.92)',
    ];
    const wBuckets: number[][] = Array.from({ length: 8 }, () => []);
    const bBuckets: number[][] = Array.from({ length: 4 }, () => []);
    const resetBuckets = () => {
      for (let i = 0; i < 8; i++) wBuckets[i].length = 0;
      for (let i = 0; i < 4; i++) bBuckets[i].length = 0;
    };
    const pushPt = (x: number, y: number, al: number, isBlue: boolean) => {
      const ca = al < 0.1 ? 0.1 : al > 0.95 ? 0.95 : al;
      if (isBlue) {
        const bi = Math.min(3, Math.max(0, (ca * 4) | 0));
        bBuckets[bi].push(x, y);
      } else {
        const wi = Math.min(7, Math.max(0, (ca * 8) | 0));
        wBuckets[wi].push(x, y);
      }
    };
    const flushBuckets = (sz: number) => {
      for (let i = 0; i < 8; i++) {
        const arr = wBuckets[i];
        if (!arr.length) continue;
        wCtx.fillStyle = WHITE_STYLES[i];
        wCtx.beginPath();
        for (let j = 0; j < arr.length; j += 2) wCtx.rect(arr[j], arr[j + 1], sz, sz);
        wCtx.fill();
      }
      for (let i = 0; i < 4; i++) {
        const arr = bBuckets[i];
        if (!arr.length) continue;
        wCtx.fillStyle = BLUE_STYLES[i];
        wCtx.beginPath();
        for (let j = 0; j < arr.length; j += 2) wCtx.rect(arr[j], arr[j + 1], sz, sz);
        wCtx.fill();
      }
    };

    const glints = Array.from({ length: 24 }, (_, i) => ({
      rx: ((i * 37) % 97) / 97,
      ry: ((i * 53) % 89) / 89,
      spd: 0.75 + (i % 5) * 0.32,
      ph: i * 1.7,
      sz: i % 6 === 0 ? 1.5 : 1.0,
    }));

    const proj3D = (x: number, y: number, z: number, ox: number, oy: number): [number, number, number] => {
      const fov = 360;
      const s = fov / Math.max(90, fov + z);
      return [ox + x * s, oy + y * s, s];
    };

    const rot3D = (x: number, y: number, z: number, yaw: number, pitch: number): [number, number, number] => {
      const cyw = Math.cos(yaw);
      const syw = Math.sin(yaw);
      const x1 = x * cyw - z * syw;
      const z1 = x * syw + z * cyw;
      const cp = Math.cos(pitch);
      const sp = Math.sin(pitch);
      return [x1, y * cp - z1 * sp, y * sp + z1 * cp];
    };

    const drawBrilliantSapphire3D = (
      ctx: CanvasRenderingContext2D,
      gx: number,
      gy: number,
      rad: number,
      yaw: number,
      pitch: number,
    ) => {
      const N = 8;
      const crownH = -rad * 0.56;
      const girdleUpper = -rad * 0.12;
      const girdleLower = rad * 0.12;
      const culetY = rad * 1.08;
      const tableR = rad * 0.44;
      const girdleR = rad * 0.86;

      const verts: Array<[number, number, number]> = [rot3D(0, crownH * 1.05, 0, yaw, pitch)];
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        verts.push(rot3D(Math.cos(a) * tableR, crownH, Math.sin(a) * tableR, yaw, pitch));
      }
      for (let i = 0; i < N; i++) {
        const a = ((i + 0.5) / N) * Math.PI * 2;
        verts.push(rot3D(Math.cos(a) * girdleR, girdleUpper, Math.sin(a) * girdleR, yaw, pitch));
      }
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        verts.push(rot3D(Math.cos(a) * girdleR * 0.96, girdleLower, Math.sin(a) * girdleR * 0.96, yaw, pitch));
      }
      verts.push(rot3D(0, culetY, 0, yaw, pitch));

      const faces: Array<[number, number, number]> = [];
      for (let i = 0; i < N; i++) {
        const ni = (i + 1) % N;
        faces.push([0, 1 + i, 1 + ni], [1 + i, 9 + i, 1 + ni], [1 + ni, 9 + i, 9 + ni]);
        faces.push([9 + i, 17 + i, 17 + ni], [9 + i, 17 + ni, 9 + ni], [17 + i, 25, 17 + ni]);
      }

      const sorted = faces
        .map(([a, b, c]) => {
          const va = verts[a], vb = verts[b], vc = verts[c];
          let nx = (vb[1] - va[1]) * (vc[2] - va[2]) - (vb[2] - va[2]) * (vc[1] - va[1]);
          let ny = (vb[2] - va[2]) * (vc[0] - va[0]) - (vb[0] - va[0]) * (vc[2] - va[2]);
          let nz = (vb[0] - va[0]) * (vc[1] - va[1]) - (vb[1] - va[1]) * (vc[0] - va[0]);
          const nl = Math.hypot(nx, ny, nz) || 1;
          nx /= nl; ny /= nl; nz /= nl;
          if (nz > 0) { nx = -nx; ny = -ny; nz = -nz; }
          return { a, b, c, nx, ny, nz, zAvg: (va[2] + vb[2] + vc[2]) / 3 };
        })
        .sort((f1, f2) => f2.zAvg - f1.zAvg);

      const glow = ctx.createRadialGradient(gx, gy, rad * 0.08, gx, gy, rad * 1.4);
      glow.addColorStop(0, 'rgba(69, 88, 216, 0.32)');
      glow.addColorStop(0.55, 'rgba(36, 46, 125, 0.12)');
      glow.addColorStop(1, 'rgba(18, 25, 104, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(gx, gy, rad * 1.4, 0, Math.PI * 2);
      ctx.fill();

      for (const f of sorted) {
        const pa = proj3D(verts[f.a][0], verts[f.a][1], verts[f.a][2], gx, gy);
        const pb = proj3D(verts[f.b][0], verts[f.b][1], verts[f.b][2], gx, gy);
        const pc = proj3D(verts[f.c][0], verts[f.c][1], verts[f.c][2], gx, gy);
        const keyLight = Math.max(0, f.nx * -0.45 + f.ny * -0.58 + f.nz * -0.68);
        const rimLight = Math.max(0, f.nx * 0.62 + f.ny * 0.25 + f.nz * -0.42);
        const fill = keyLight > 0.78 ? '#586ee8'
          : keyLight > 0.58 ? '#4558d8'
          : keyLight > 0.40 ? '#3b44b3'
          : (keyLight > 0.24 || rimLight > 0.48) ? '#2e388e'
          : keyLight > 0.12 ? '#242e7d' : '#10175c';
        ctx.globalAlpha = keyLight > 0.5 ? 0.94 : 0.86;
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(pa[0], pa[1]); ctx.lineTo(pb[0], pb[1]); ctx.lineTo(pc[0], pc[1]);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = keyLight > 0.52 ? 'rgba(226, 238, 255, 0.65)' : 'rgba(138, 168, 240, 0.26)';
        ctx.lineWidth = keyLight > 0.52 ? 0.65 : 0.45;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    const drawDarkWaterRipples = (ctx: CanvasRenderingContext2D, wy: number, rxCenter: number, t: number) => {
      for (let r = 0; r < 6; r++) {
        const phase = ((t * 0.26 + r / 6) % 1);
        const rx = 24 + phase * (W * 0.40);
        const ry = 4.5 + phase * 15;
        const alpha = (1 - phase) * (0.26 - r * 0.02);
        if (alpha <= 0.01) continue;
        ctx.strokeStyle = r % 2 === 0
          ? `rgba(192, 214, 252, ${alpha.toFixed(3)})`
          : `rgba(69, 88, 216, ${(alpha * 1.15).toFixed(3)})`;
        ctx.lineWidth = r === 0 ? 0.7 : 0.5;
        ctx.beginPath();
        ctx.ellipse(rxCenter, wy + phase * 8, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    };

    const drawVernierArc = (
      ctx: CanvasRenderingContext2D,
      ox: number,
      oy: number,
      rx: number,
      ry: number,
      rot: number,
      a0: number,
      a1: number,
      ticks: number,
      t: number,
    ) => {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(rot);
      ctx.strokeStyle = 'rgba(196, 216, 252, 0.26)';
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, a0, a1);
      ctx.stroke();
      for (let i = 0; i <= ticks; i++) {
        const a = a0 + (a1 - a0) * (i / ticks);
        const major = i % 5 === 0;
        const len = major ? 4.8 : 2.2;
        ctx.strokeStyle = major ? 'rgba(226, 238, 255, 0.48)' : 'rgba(176, 198, 240, 0.22)';
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * rx, Math.sin(a) * ry);
        ctx.lineTo(Math.cos(a) * (rx + len), Math.sin(a) * (ry + len * (ry / rx)));
        ctx.stroke();
      }
      const pAng = a0 + ((t * 0.22) % 1) * (a1 - a0);
      ctx.strokeStyle = 'rgba(242, 248, 255, 0.82)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, pAng - 0.11, pAng);
      ctx.stroke();
      ctx.restore();
    };

    let raf = 0;
    const start = performance.now();
    let lastDraw = 0;
    const isCoarseMob = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
    const minFrameMs = isCoarseMob ? 33 : 16;

    const frame = (now: number) => {
      if (document.hidden || pauseHeroRef.current || !heroVisible) {
        raf = requestAnimationFrame(frame);
        return;
      }
      if (lastDraw > 0 && now - lastDraw < minFrameMs) {
        raf = requestAnimationFrame(frame);
        return;
      }
      lastDraw = now;
      const t = (now - start) * 0.001;
      wCtx.clearRect(0, 0, W, H);
      resetBuckets();

      for (const g of glints) {
        const a = 0.08 + 0.28 * Math.pow(0.5 + 0.5 * Math.sin(t * g.spd + g.ph), 3);
        wCtx.fillStyle = `rgba(222, 236, 255, ${a.toFixed(3)})`;
        wCtx.fillRect(g.rx * W, g.ry * H, g.sz, g.sz);
      }

      const cx = W * 0.50 + ptrRef.current.x * 10;
      const cy = H * 0.49 + ptrRef.current.y * 5;
      const sc = baseMeta.sculpture;

      // 4 Flat #244ad8 Royal Ultramarine Micro-Pixels (Constitution Rule #2)
      wCtx.fillStyle = '#244ad8';
      wCtx.fillRect(W * 0.84, H * 0.14, 3.2, 3.2);
      wCtx.fillRect(W * 0.865, H * 0.20, 2.6, 2.6);
      wCtx.fillRect(W * 0.13, H * 0.76, 3.0, 3.0);

      if (sc === 'strata_wave') {
        drawDarkWaterRipples(wCtx, cy + 62, cx + 6, t);
        drawVernierArc(wCtx, cx, cy, W * 0.36, 48, -0.16, -Math.PI * 0.88, -Math.PI * 0.12, 30, t);
        for (let v = 0; v < 28; v++) {
          const sv = (v / 27 - 0.5) * 2;
          for (let u = 0; u < 84; u++) {
            const su = (u / 83 - 0.5) * 2;
            const wx = su * (W * 0.44);
            const wz = sv * 54 + Math.cos(su * 2.6 + t * 0.7) * 18;
            const ridge = Math.sin(su * 3.4 - t * 1.05 + sv * 1.35) * 22 + Math.cos(sv * 2.2 - su * 1.8) * 9;
            const [sx, sy, scP] = proj3D(wx, ridge + sv * 6, wz, cx, cy);
            const dof = Math.max(0.12, Math.min(0.92, scP * (1 - Math.abs(sv) * 0.68) * 0.88));
            pushPt(sx, sy, dof, (u + v) % 13 === 0);
          }
        }
        flushBuckets(1.2);
        drawBrilliantSapphire3D(wCtx, cx - 54, cy + 8, 15, -t * 0.35, 0.26);
        drawBrilliantSapphire3D(wCtx, cx + 2, cy - 4, 28, t * 0.42, 0.30);
        drawBrilliantSapphire3D(wCtx, cx + 60, cy + 10, 14, t * 0.38 + 1.2, 0.24);
      } else if (sc === 'tide_pins') {
        drawDarkWaterRipples(wCtx, cy + 64, cx, t);
        for (let v = 0; v < 30; v++) {
          const sv = v / 29;
          const wz = (sv - 0.45) * 120;
          for (let u = 0; u < 88; u++) {
            const su = (u / 87 - 0.5) * 2;
            const peak = Math.exp(-Math.pow(su * 1.65, 2)) * 36 * Math.cos(sv * 2.5 - 0.4);
            const swell = Math.sin(su * 5.2 + t * 0.85 + sv * 3.1) * 10;
            const [sx, sy, scP] = proj3D(su * (W * 0.48), 32 - peak + swell + sv * 16, wz, cx, cy);
            const lum = Math.max(0.10, Math.min(0.90, (0.28 + (peak / 40) * 0.68) * scP));
            pushPt(sx, sy, lum, peak > 22 && (u + v) % 7 === 0);
          }
        }
        flushBuckets(1.18);
        for (let k = 0; k < 5; k++) {
          const kx = W * (0.18 + k * 0.16);
          const ky = cy - 4 + Math.sin(k * 1.4 + t * 0.95) * 8;
          const active = k === (safeIdx % 5);
          wCtx.strokeStyle = active ? 'rgba(214, 232, 255, 0.65)' : 'rgba(154, 182, 238, 0.26)';
          wCtx.lineWidth = 0.5;
          wCtx.beginPath(); wCtx.moveTo(kx, ky - 26); wCtx.lineTo(kx, ky + 32); wCtx.stroke();
          drawBrilliantSapphire3D(wCtx, kx, ky, active ? 18 : 10.5, t * 0.5 + k * 0.9, 0.28);
        }
      } else if (sc === 'lunar_seal') {
        drawDarkWaterRipples(wCtx, cy + 62, cx, t);
        drawVernierArc(wCtx, cx, cy, 126, 44, -0.24, 0, Math.PI * 2, 42, t);
        const drawRibbonPass = (frontPass: boolean) => {
          resetBuckets();
          for (let u = 0; u < 144; u++) {
            const a = (u / 144) * Math.PI * 2;
            for (let v = 0; v < 18; v++) {
              const sv = (v / 17 - 0.5) * 2;
              const twist = a * 1.5 + t * 0.45;
              const radR = 98 + sv * 18 * Math.cos(twist);
              const [rx, ry, rz] = rot3D(
                Math.cos(a) * radR,
                Math.sin(a * 2 + t * 0.5) * 14 + sv * 13 * Math.sin(twist),
                Math.sin(a) * radR * 0.72 + sv * 14 * Math.sin(twist),
                0.18,
                0.34,
              );
              if (frontPass ? rz > 0 : rz <= 0) continue;
              const [sx, sy, scP] = proj3D(rx, ry, rz, cx, cy);
              const al = Math.max(0.10, Math.min(0.92, (0.38 + 0.56 * Math.abs(Math.cos(twist))) * scP * (frontPass ? 0.95 : 0.5)));
              pushPt(sx, sy, al, (u + v) % 11 === 0);
            }
          }
          flushBuckets(1.2);
        };
        drawRibbonPass(false);
        drawBrilliantSapphire3D(wCtx, cx, cy, 42, t * 0.38, 0.26);
        drawRibbonPass(true);
      } else if (sc === 'twin_quills') {
        drawDarkWaterRipples(wCtx, cy + 64, cx, t);
        drawVernierArc(wCtx, cx, cy - 2, 134, 42, -0.24, 0, Math.PI * 2, 36, t);
        drawVernierArc(wCtx, cx, cy - 2, 122, 36, 0.28, 0, Math.PI * 2, 32, -t * 0.85);
        for (let stream = 0; stream < 2; stream++) {
          for (let u = 0; u < 96; u++) {
            const p = u / 95;
            for (let v = 0; v < 12; v++) {
              const sv = (v / 11 - 0.5) * 2;
              const ang = p * Math.PI * 2.4 + stream * Math.PI + t * 0.65;
              const rad = (1 - p * 0.55) * 82 + sv * 9;
              const [sx, sy, scP] = proj3D(Math.cos(ang) * rad * 1.12, 28 - p * 90 + sv * 5, Math.sin(ang) * rad * 0.65, cx, cy + 6);
              const al = Math.max(0.12, Math.min(0.9, (1 - Math.abs(sv) * 0.55) * scP * 0.85));
              pushPt(sx, sy, al, stream === 1 && (u + v) % 5 === 0);
            }
          }
        }
        flushBuckets(1.18);
        drawBrilliantSapphire3D(wCtx, cx, cy - 8, 32, -t * 0.42, 0.30);
      } else if (sc === 'hologram_layers') {
        drawDarkWaterRipples(wCtx, cy + 64, cx, t);
        drawVernierArc(wCtx, cx + 18, cy, 118, 44, -0.22, -Math.PI * 0.85, Math.PI * 0.65, 36, t);
        for (let l = 0; l < 3; l++) {
          const oy = 26 - l * 24 - Math.sin(t * 0.8 + l) * 2;
          for (let u = 0; u < 64; u++) {
            const su = (u / 63 - 0.5) * 2;
            for (let v = 0; v < 8; v++) {
              const sv = (v / 7 - 0.5) * 2;
              const [sx, sy, scP] = proj3D(su * 86 + sv * 12, oy + sv * 9, sv * 28, cx + 8, cy);
              const al = (l === 1 ? 0.68 : 0.32) * scP;
              pushPt(sx, sy, al, false);
            }
          }
        }
        flushBuckets(1.1);
        for (let g = 0; g < 4; g++) {
          const gp = (g / 3 - 0.5) * 1.3;
          const [gx, gy] = proj3D(Math.sin(gp * 2.1 + t * 0.4) * 68, gp * 58, Math.cos(gp * 2.1 + t * 0.4) * 34, cx, cy);
          drawBrilliantSapphire3D(wCtx, gx, gy, g === 1 ? 17 : 12, t * 0.5 + g, 0.25);
        }
      } else if (sc === 'eclipse_arc') {
        const ex = W * 0.54;
        drawDarkWaterRipples(wCtx, cy + 64, ex, t);
        drawVernierArc(wCtx, ex, cy, 86, 86, 0, 0, Math.PI * 2, 60, t);
        const g = wCtx.createRadialGradient(ex - 14, cy - 14, 4, ex, cy, 48);
        g.addColorStop(0, '#4558d8');
        g.addColorStop(0.5, '#242e7d');
        g.addColorStop(1, '#060a22');
        wCtx.fillStyle = g;
        wCtx.beginPath(); wCtx.arc(ex, cy, 46, 0, Math.PI * 2); wCtx.fill();
        wCtx.strokeStyle = 'rgba(218, 234, 255, 0.65)';
        wCtx.lineWidth = 0.65;
        wCtx.stroke();
        wCtx.font = 'italic 300 28px "Cormorant Garamond", Georgia, serif';
        wCtx.fillStyle = 'rgba(244, 248, 255, 0.95)';
        wCtx.fillText('196', ex - 20, cy + 9);
      } else if (sc === 'terrarium_coral') {
        drawDarkWaterRipples(wCtx, cy + 64, cx, t);
        drawVernierArc(wCtx, cx, cy, 88, 88, 0, 0, Math.PI * 2, 36, t);
        drawBrilliantSapphire3D(wCtx, cx, cy, 48, t * 0.28, 0.18);
        for (let b = 0; b < 7; b++) {
          const ba = (b / 7) * Math.PI * 2 + t * 0.2;
          for (let s = 0; s < 96; s++) {
            const p = s / 95;
            const [sx, sy, scP] = proj3D(Math.cos(ba + p * 0.9) * p * 28, 26 - p * 44, Math.sin(ba + p * 0.9) * p * 28, cx, cy + 6);
            pushPt(sx, sy, 0.78 * scP, false);
          }
        }
        flushBuckets(1.2);
      } else if (sc === 'sea_cloister') {
        drawDarkWaterRipples(wCtx, cy + 64, cx, t);
        for (let arch = 0; arch < 3; arch++) {
          const wz = arch * 48 - 18;
          const archR = 76 - arch * 10;
          for (let u = 0; u < 120; u++) {
            const p = u / 119;
            for (let v = 0; v < 6; v++) {
              const thick = (v / 5 - 0.5) * 8;
              let wx = 0, wy = 0;
              if (p < 0.25) { wx = -archR + thick; wy = 52 - (p / 0.25) * 60; }
              else if (p > 0.75) { wx = archR + thick; wy = -8 + ((p - 0.75) / 0.25) * 60; }
              else {
                const a = Math.PI + ((p - 0.25) / 0.5) * Math.PI;
                wx = Math.cos(a) * (archR + thick);
                wy = -8 + Math.sin(a) * (archR * 0.66 + thick * 0.4);
              }
              const [sx, sy, scP] = proj3D(wx, wy, wz, cx, cy + 4);
              pushPt(sx, sy, Math.max(0.10, (0.70 - arch * 0.18) * scP), false);
            }
          }
        }
        flushBuckets(1.15);
        drawBrilliantSapphire3D(wCtx, cx, cy + 4, 28, t * 0.36, 0.24);
      } else {
        drawDarkWaterRipples(wCtx, cy + 62, cx, t);
        drawVernierArc(wCtx, cx, cy, 118, 42, -0.30, 0, Math.PI * 2, 42, t);
        drawVernierArc(wCtx, cx, cy, 108, 38, 0.32, 0, Math.PI * 2, 32, -t * 0.8);
        for (let u = 0; u < 132; u++) {
          const a = (u / 132) * Math.PI * 2;
          for (let v = 0; v < 16; v++) {
            const b = (v / 16) * Math.PI * 2 + t * 0.6;
            const [rx, ry, rz] = rot3D((82 + 13 * Math.cos(b)) * Math.cos(a), 13 * Math.sin(b) + Math.sin(a * 3 + t) * 8, (82 + 13 * Math.cos(b)) * Math.sin(a), t * 0.16, 0.48);
            const [sx, sy, scP] = proj3D(rx, ry, rz, cx, cy);
            const al = Math.max(0.10, Math.min(0.86, scP * 0.66));
            pushPt(sx, sy, al, (u + v) % 9 === 0);
          }
        }
        flushBuckets(1.15);
        drawBrilliantSapphire3D(wCtx, cx, cy, 38, t * 0.4, 0.28);
      }

      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      heroObs?.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [viewMode, baseMeta.sculpture, safeIdx]);

  const handleSaveEntry = async () => {
    const body = draftBody.trim();
    if (!body) {
      showToast('请先写下正文内容');
      return;
    }
    const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
    if (route === 'diary') {
      const title = draftTitle.trim() || `${today.slice(5)} 夜雨手记`;
      try {
        await supabase.from('diary_entries').insert({
          date: today,
          importance: 5,
          importance_source: 'user',
          title,
          content: body,
          author: 'user',
          is_locked: false,
          ai_id: currentAiId,
        } as any);
      } catch { /* local preview still updates */ }
      setLiveChapters((prev) => [
        { rom: 'Ⅰ', short: today.slice(5), title, meta: '我写的', body, whisper: '✦ 已收进交换日记本并同步记忆信标' },
        ...(prev || baseMeta.chapters).map((c, idx) => ({ ...c, rom: ROMANS[idx + 1] || `${idx + 2}` })),
      ]);
      setChapIdx(0);
      setDraftTitle('');
      setDraftBody('');
      setWriteOpen(false);
      showToast('✦ 新日记已妥帖收好');
    } else if (route === 'doi') {
      const imp = draftExtra.trim() || null;
      try {
        await supabase.from('doi_diary').insert({
          date: today,
          content: body,
          improvements: imp,
          ai_id: currentAiId,
        } as any);
      } catch { /* local preview still updates */ }
      setLiveChapters((prev) => [
        {
          rom: 'Ⅰ',
          short: today.slice(5),
          title: `${today} · 加密手记`,
          meta: '加密封存',
          body,
          whisper: imp ? `✦ 下次更默契小记：${imp}` : '✦ 已封存入独立加密卷宗',
        },
        ...(prev || baseMeta.chapters).map((c, idx) => ({ ...c, rom: ROMANS[idx + 1] || `${idx + 2}` })),
      ]);
      setChapIdx(0);
      setDraftBody('');
      setDraftExtra('');
      setWriteOpen(false);
      showToast('✦ 加密手记已加密封存');
    } else if (route === 'concerns') {
      try {
        await supabase.from('concerns').insert({
          ai_id: currentAiId,
          content: body.slice(0, 200),
          status: 'active',
          due_at: null,
        } as any);
      } catch { /* local preview still updates */ }
      setLiveChapters((prev) => [
        {
          rom: 'Ⅰ',
          short: '刚刚记下',
          title: body.length > 20 ? `${body.slice(0, 20)}…` : body,
          meta: `${currentRole?.name || 'TA'}惦记中`,
          body,
          whisper: '✦ 已写入实时牵挂清单，到时会在聊天里轻声惦记',
        },
        ...(prev || baseMeta.chapters).map((c, idx) => ({ ...c, rom: ROMANS[idx + 1] || `${idx + 2}` })),
      ]);
      setChapIdx(0);
      setDraftBody('');
      setWriteOpen(false);
      showToast('✦ 新牵挂已妥帖记上');
    }
  };

  const scriptInitial = baseMeta.en.charAt(0);
  const scriptRest = baseMeta.en.slice(1);
  const [cLeft, cRight] = baseMeta.callouts;

  // Dynamic orbit nodes (for `roles`, populate live roles!)
  const resolvedOrbitNodes = useMemo(() => {
    if (route === 'roles' && roles.length > 0) {
      return roles.slice(0, 6).map((r, i) => ({
        code: `ROLE · 0${i + 1}`,
        name: r.name,
        status: r.id === currentAiId ? '✦ 当前主陪伴' : '点击切换陪伴 ›',
        roleId: r.id,
      }));
    }
    return (baseMeta.orbitNodes || [
      { code: 'NODE · 01', name: activeChap.short || baseMeta.cn, status: '实时同步在线' },
      { code: 'NODE · 02', name: '独立记忆信标', status: '双向无损互通' },
    ]).map((n) => ({ ...n, roleId: undefined as string | undefined }));
  }, [route, roles, currentAiId, baseMeta.orbitNodes, baseMeta.cn, activeChap.short]);

  return (
    <div
      data-pgy-abyssal-subpage={route}
      data-pgy-backdrop-id={backdropId}
      data-pgy-layout={baseMeta.layout}
      onPointerMove={(e) => {
        ptrRef.current = {
          x: (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2,
          y: (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2,
        };
      }}
      className={`fixed inset-0 z-[65] flex flex-col bg-[#03050a]/95 text-[#eef4ff] overflow-hidden select-text transition-[opacity,transform] duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity,transform] ${
        closing || !entered
          ? 'opacity-0 translate-y-2.5 scale-[0.988] pointer-events-none'
          : 'opacity-100 translate-y-0 scale-100'
      }`}
    >
      {viewMode === 'bespoke' ? (
        <div className="relative w-full h-full overflow-y-auto overflow-x-hidden flex flex-col">
          {/* ZONE 1: Museum Editorial Header (Copperplate Script Initial + Cormorant Light Italic, ZERO pills/boxes) */}
          <header
            className="relative z-20 px-4 pt-3.5 flex items-start justify-between gap-3 shrink-0"
            style={{ marginTop: 'max(env(safe-area-inset-top, 0px), var(--pgy-safe-top, 0px))' }}
          >
            <div>
              <div
                className="flex items-center gap-3 mb-1"
                style={{ fontFamily: '"Jost", system-ui, sans-serif' }}
              >
                <button
                  type="button"
                  aria-label="返回"
                  onClick={onBack}
                  className="flex items-center gap-1 py-1 pr-2 text-[11.5px] tracking-[0.14em] text-[#dce8ff] hover:text-white"
                  style={{ background: 'transparent', border: 'none', borderBottom: '0.5px solid rgba(182, 208, 250, 0.34)', borderRadius: 0 }}
                >
                  <ArrowLeft size={12} strokeWidth={1.35} />
                  <span>{parentBackLabel || (route === 'settings' ? '返回晶塔' : '返回空间')}</span>
                </button>
                <span className="text-[9.5px] tracking-[0.22em] uppercase text-[#92aad8]/72">{baseMeta.code}</span>
              </div>
              <div className="flex items-baseline gap-2.5">
                <h1
                  className="leading-[0.98] text-[#f6f9ff]"
                  style={{
                    fontFamily: '"Cormorant Garamond", Georgia, serif',
                    fontStyle: 'italic',
                    fontWeight: 300,
                    fontSize: '36px',
                    letterSpacing: '0.01em',
                  }}
                >
                  <span
                    style={{
                      fontFamily: '"Pinyon Script", "Cormorant Garamond", serif',
                      fontStyle: 'normal',
                      fontWeight: 400,
                      fontSize: '44px',
                      display: 'inline-block',
                      paddingRight: '0.10em',
                    }}
                  >
                    {scriptInitial}
                  </span>
                  {scriptRest}
                </h1>
                <span className="text-[12px] tracking-[0.12em] text-[#b8cce8]/84 font-light">{baseMeta.cn}</span>
              </div>
            </div>

            <div className="flex flex-col items-end gap-1 pt-0.5 shrink-0">
              <div className="flex items-center gap-3 text-[11.5px] tracking-[0.08em]">
                {baseMeta.stageUrl && onOpenStage && (
                  <button
                    type="button"
                    onClick={() => onOpenStage(baseMeta.stageUrl!, baseMeta.cn)}
                    className="text-[#dce8ff] pb-0.5"
                    style={{ background: 'transparent', border: 'none', borderBottom: '0.6px solid #4558d8', borderRadius: 0 }}
                  >
                    3D独立舞台 ›
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setViewMode('native')}
                  className="text-[#dce8ff]/90 hover:text-white pb-0.5"
                  style={{ background: 'transparent', border: 'none', borderBottom: '0.5px solid rgba(162, 192, 248, 0.45)', borderRadius: 0 }}
                >
                  完整操作台 ›
                </button>
              </div>
            </div>
          </header>

          {/* HERO SCULPTURE + SVG ELBOW LEADER-LINE CALLOUTS (`d3-annotation` × `spatial-editorial-typography`, ZERO dead black void!) */}
          <div className="relative z-10 w-full h-[188px] shrink-0 select-none">
            <canvas ref={heroCanvasRef} className="w-full h-full block pointer-events-none" aria-hidden="true" />
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none overflow-visible"
              viewBox="0 0 400 188"
              preserveAspectRatio="none"
            >
              {/* Left 0.5px Elbow Callout */}
              <polyline
                points={`${Math.round(cLeft.ax * 400)},${Math.round(cLeft.ay * 188)} ${Math.round(cLeft.ax * 400 - 22)},34 18,34`}
                fill="none"
                stroke="rgba(196, 218, 255, 0.36)"
                strokeWidth="0.6"
              />
              <circle cx={Math.round(cLeft.ax * 400)} cy={Math.round(cLeft.ay * 188)} r="1.8" fill="#4558d8" stroke="#dceaff" strokeWidth="0.5" />

              {/* Right 0.5px Elbow Callout */}
              <polyline
                points={`${Math.round(cRight.ax * 400)},${Math.round(cRight.ay * 188)} ${Math.round(cRight.ax * 400 + 22)},148 382,148`}
                fill="none"
                stroke="rgba(168, 198, 255, 0.34)"
                strokeWidth="0.6"
              />
              <circle cx={Math.round(cRight.ax * 400)} cy={Math.round(cRight.ay * 188)} r="1.8" fill="#4558d8" stroke="#dceaff" strokeWidth="0.5" />
            </svg>

            <div className="absolute left-4 top-[14px] pointer-events-none">
              <div className="text-[8.5px] tracking-[0.16em] uppercase text-[#92b0e4]/70" style={{ fontFamily: '"Jost", sans-serif' }}>
                {cLeft.kicker}
              </div>
              <div className="text-[11px] tracking-[0.06em] text-[#e8f1ff]/90">{cLeft.val}</div>
            </div>

            <div className="absolute right-4 bottom-[42px] text-right pointer-events-none">
              <div className="text-[8.5px] tracking-[0.16em] uppercase text-[#92b0e4]/70" style={{ fontFamily: '"Jost", sans-serif' }}>
                {cRight.kicker}
              </div>
              <div className="text-[11px] tracking-[0.06em] text-[#e8f1ff]/90">{cRight.val}</div>
            </div>
          </div>

          {/* TELEMETRY WHISPER STRIP (Single Left 1.5px Royal Sapphire Spine) */}
          <div className="relative z-20 px-5 mb-3 flex items-end justify-between gap-3 shrink-0">
            <div className="border-l-[1.5px] border-[#4558d8] pl-3">
              <div className="flex items-baseline gap-2.5">
                <span
                  className="text-[19px] italic font-light text-[#f4f8ff] tracking-[0.04em]"
                  style={{ fontFamily: '"Cormorant Garamond", Georgia, serif' }}
                >
                  {baseMeta.teleCode}
                </span>
                <span className="text-[11px] tracking-[0.1em] text-[#a8c0ec]/80">
                  {currentRole?.name || 'name'} · {String(safeIdx + 1).padStart(2, '0')} / {String(Math.max(1, resolvedChapters.length)).padStart(2, '0')}
                </span>
              </div>
              <div className="text-[11.5px] text-[#9bb4e2]/76 tracking-[0.04em] mt-0.5">{baseMeta.teleSub}</div>
            </div>

            {route === 'diary' && (
              <button
                type="button"
                onClick={() => {
                  (window as any).PGY_HOST_BRIDGE?.openRoute?.('doi', { openStandaloneStage: true });
                }}
                className="shrink-0 text-[11.5px] tracking-[0.08em] text-[#d6e6ff] pb-0.5 hover:text-white"
                style={{ background: 'transparent', border: 'none', borderBottom: '0.6px solid rgba(69, 88, 216, 0.85)', borderRadius: 0 }}
              >
                加密手记 ›
              </button>
            )}
          </div>

          {/* ==========================================================================================
             6 DISTINCT CONTENT-NATIVE SPATIAL PAGE ARCHITECTURES (Zero Cookie-Cutter Bottom Stacking!)
             ========================================================================================== */}
          <div className="relative z-20 flex-1 flex flex-col gap-7 pb-3">
            {/* ARCHETYPE 1: `spectrum_strata` — 光谱游标微刻度矩阵 + 瑞士左脊锚点双层台 */}
            {baseMeta.layout === 'spectrum_strata' && (
              <>
                <OpticalBackdropBand backdropId={backdropId} opacityPct={opacityPct} blurPx={blurPx}>
                  <div className="flex items-baseline justify-between mb-2">
                    <span className="text-[9.5px] tracking-[0.18em] uppercase text-[#9eb8ea]/75" style={{ fontFamily: '"Jost", sans-serif' }}>
                      01 · VERNIER SPECTRUM TELEMETRY
                    </span>
                    <span className="text-[10.5px] text-[#b6cef6]/80">SYNCED · 实时同频</span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-6 gap-y-2">
                    {(baseMeta.metrics || [
                      { label: '情绪连续度', valTxt: '94%', pct: 94 },
                      { label: '记忆召回率', valTxt: '91%', pct: 91 },
                    ]).map((m, idx) => (
                      <VernierScaleRow
                        key={m.label}
                        label={m.label}
                        valTxt={m.valTxt}
                        pct={m.pct}
                        onClick={() => setChapIdx(idx % Math.max(1, resolvedChapters.length))}
                      />
                    ))}
                  </div>
                </OpticalBackdropBand>

                <OpticalBackdropBand backdropId={secondaryBdId} opacityPct={opacityPct} blurPx={blurPx}>
                  <div className="grid grid-cols-[74px_1fr] gap-4 items-start">
                    <aside className="border-r border-[#9ab4e6]/16 pr-2.5 flex flex-col gap-1.5">
                      <div className="text-[9px] tracking-[0.14em] uppercase text-[#8ea8d8]/65">
                        SEC · {String(safeIdx + 1).padStart(2, '0')}
                      </div>
                      {resolvedChapters.map((ch, idx) => {
                        const active = !expandAll && idx === safeIdx;
                        return (
                          <button
                            key={`${ch.rom}-${idx}`}
                            type="button"
                            onClick={() => { setExpandAll(false); setChapIdx(idx); }}
                            className={`text-left text-[11.5px] py-1 tracking-[0.04em] ${
                              active ? 'text-white' : 'text-[#9cb4e0]/60 hover:text-[#dce8ff]'
                            }`}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              borderBottom: active ? '0.8px solid #4558d8' : '0.5px solid transparent',
                              borderRadius: 0,
                            }}
                          >
                            <span className="mr-1 opacity-75">{ch.rom}</span>
                            {ch.short}
                          </button>
                        );
                      })}
                      {resolvedChapters.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setExpandAll((v) => !v)}
                          className="text-left text-[10.5px] tracking-[0.06em] text-[#a8c6ff]/85 pt-1"
                          style={{ background: 'transparent', border: 'none', borderRadius: 0 }}
                        >
                          {expandAll ? '✦ 单节精读' : `✦ 全展 (${resolvedChapters.length})`}
                        </button>
                      )}
                    </aside>

                    <div className="min-w-0">
                      {expandAll ? (
                        <div className="flex flex-col gap-6">
                          {resolvedChapters.map((ch, idx) => (
                            <div key={idx} className="pb-3 border-b border-[#9ab4e6]/14 last:border-b-0">
                              <h2 className="text-[15.5px] text-[#f6f9ff] tracking-[0.04em] mb-1.5">{ch.rom} · {ch.title}</h2>
                              <div className="text-[14.5px] leading-[1.88] text-[#eef4ff]/92 whitespace-pre-line">{ch.body}</div>
                              {ch.whisper && (
                                <div className="mt-2.5 pl-3 border-l-[1.2px] border-[#4558d8] text-[12px] leading-[1.65] text-[#c8dcff]/88">
                                  {ch.whisper}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div>
                          <div className="flex items-baseline justify-between gap-2 mb-1.5">
                            <h2 className="text-[16px] text-[#f6f9ff] tracking-[0.04em]">{activeChap.title}</h2>
                            {activeChap.meta && <span className="text-[10px] text-[#9ab4e6]/70">{activeChap.meta}</span>}
                          </div>
                          <div className="text-[14.8px] leading-[1.88] text-[#f2f6ff]/94 whitespace-pre-line">{activeChap.body}</div>
                          {activeChap.whisper && (
                            <div className="mt-3 pl-3 border-l-[1.2px] border-[#4558d8] text-[12.5px] leading-[1.66] text-[#c8dcff]/90">
                              {activeChap.whisper}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </OpticalBackdropBand>
              </>
            )}

            {/* ARCHETYPE 2: `staggered_chronicle` — 双色交错书简时间流（每篇独立全宽光带 × 交替底衬 × 页边回批！） */}
            {baseMeta.layout === 'staggered_chronicle' && (
              <>
                <div className="px-5 flex items-center justify-between gap-3 border-b border-[#9ab4e6]/15 pb-2">
                  <div className="flex items-center gap-5">
                    {(
                      [
                        ['all', `全部手记 (${resolvedChapters.length})`],
                        ['ta', `${currentRole?.name || 'TA'}亲笔`],
                        ['me', '我写的'],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setDiaryFilter(k)}
                        className={`text-[12px] tracking-[0.06em] pb-1 ${
                          diaryFilter === k ? 'text-white' : 'text-[#9bb4e2]/60 hover:text-[#dce8ff]'
                        }`}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          borderBottom: diaryFilter === k ? '1.2px solid #4558d8' : '1.2px solid transparent',
                          borderRadius: 0,
                        }}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  {baseMeta.canWrite && (
                    <button
                      type="button"
                      onClick={() => setWriteOpen(true)}
                      className="text-[12px] tracking-[0.08em] text-[#eef5ff] pb-0.5"
                      style={{ background: 'transparent', border: 'none', borderBottom: '0.7px solid #4558d8', borderRadius: 0 }}
                    >
                      + 提笔落墨
                    </button>
                  )}
                </div>

                {filteredDiaryChapters.map((ch, idx) => {
                  const isMe = String(ch.meta || '').includes('我');
                  const bandBd = idx % 2 === 0 ? backdropId : secondaryBdId;
                  return (
                    <OpticalBackdropBand key={`${ch.title}-${idx}`} backdropId={bandBd} opacityPct={opacityPct} blurPx={blurPx}>
                      <div className={isMe ? 'pl-5 border-r-[1.4px] border-[#b8d2ff]/70 pr-3.5' : 'border-l-[1.5px] border-[#4558d8] pl-3.5 pr-2'}>
                        <div className="flex items-baseline justify-between gap-2 mb-1.5">
                          <div className="flex items-baseline gap-2.5">
                            <span
                              className="text-[18px] italic font-light text-[#dceaff]"
                              style={{ fontFamily: '"Cormorant Garamond", Georgia, serif' }}
                            >
                              {ch.short}
                            </span>
                            <h2 className="text-[15.5px] text-[#f6f9ff] tracking-[0.04em]">{ch.title}</h2>
                          </div>
                          {ch.meta && <span className="text-[10.5px] tracking-[0.08em] text-[#a4beec]/80 shrink-0">{ch.meta}</span>}
                        </div>
                        <div className="text-[14.5px] leading-[1.88] text-[#eef4ff]/93 whitespace-pre-line">{ch.body}</div>
                        {ch.whisper && (
                          <div className="mt-2.5 pt-2 border-t border-[#9ab4e6]/14 text-[12px] leading-[1.62] text-[#c4daff]/88">
                            {ch.whisper}
                          </div>
                        )}
                      </div>
                    </OpticalBackdropBand>
                  );
                })}
              </>
            )}

            {/* ARCHETYPE 3: `sealed_diptych` — 双环火漆门禁 × 页边私密注记双境（加密手记 / 月度胶囊） */}
            {baseMeta.layout === 'sealed_diptych' && (
              <>
                {baseMeta.requiresPin && !pinUnlocked ? (
                  <OpticalBackdropBand backdropId={backdropId} opacityPct={opacityPct} blurPx={blurPx}>
                    <div className="max-w-[336px] mx-auto py-2">
                      <div className="text-[9.5px] tracking-[0.22em] uppercase text-[#a4beec]/75 mb-1" style={{ fontFamily: '"Jost", sans-serif' }}>
                        SEALED INTIMACY CIPHER · PRIVATE VAULT
                      </div>
                      <div className="text-[18.5px] font-light tracking-[0.06em] text-[#f6f9ff] mb-2">
                        验证独立口令启封《{baseMeta.cn}》
                      </div>
                      <p className="text-[13px] text-[#b8cef2]/82 leading-[1.78] mb-4">
                        本卷与日常交换日记物理分仓隔离，输入独立口令即可在本次阅读期间展开私密卷宗：
                      </p>
                      <div className="flex items-end gap-4">
                        <input
                          type="password"
                          value={pinInput}
                          onChange={(e) => { setPinInput(e.target.value); setPinErr(''); }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                              if (pinInput.trim() === diaryPassCode) setPinUnlocked(true);
                              else setPinErr('口令未匹配，请核对后再试');
                            }
                          }}
                          placeholder="输入独立私密口令…"
                          className="flex-1 bg-transparent py-1.5 text-[16px] text-[#f4f8ff] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (pinInput.trim() === diaryPassCode) { setPinUnlocked(true); setPinErr(''); }
                            else setPinErr('口令未匹配，请核对后再试');
                          }}
                          className="shrink-0 text-[13px] tracking-[0.12em] text-white pb-1.5"
                          style={{ background: 'transparent', border: 'none', borderBottom: '0.9px solid #4558d8', borderRadius: 0 }}
                        >
                          启封长卷 ›
                        </button>
                      </div>
                      {pinErr && <div className="text-[11.5px] text-[#f2a0bc] mt-2">{pinErr}</div>}
                    </div>
                  </OpticalBackdropBand>
                ) : (
                  <>
                    <OpticalBackdropBand backdropId={backdropId} opacityPct={opacityPct} blurPx={blurPx}>
                      <div className="flex items-center justify-between border-b border-[#9ab4e6]/16 pb-2 mb-3">
                        <div className="flex items-center gap-4">
                          {resolvedChapters.map((ch, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setChapIdx(idx)}
                              className={`text-[12px] tracking-[0.06em] pb-0.5 ${
                                idx === safeIdx ? 'text-white' : 'text-[#9bb4e2]/60'
                              }`}
                              style={{
                                background: 'transparent',
                                border: 'none',
                                borderBottom: idx === safeIdx ? '1.1px solid #4558d8' : '1.1px solid transparent',
                                borderRadius: 0,
                              }}
                            >
                              {ch.rom} · {ch.short}
                            </button>
                          ))}
                        </div>
                        {baseMeta.requiresPin && (
                          <button
                            type="button"
                            onClick={() => { setPinUnlocked(false); setPinInput(''); }}
                            className="text-[11px] text-[#b4caef]/80 pb-0.5"
                            style={{ background: 'transparent', border: 'none', borderBottom: '0.5px solid rgba(180,202,239,0.35)', borderRadius: 0 }}
                          >
                            重新落锁
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-[1fr_92px] gap-4 items-start">
                        <div>
                          <h2 className="text-[16px] text-[#f6f9ff] tracking-[0.04em] mb-2">{activeChap.title}</h2>
                          <div className="text-[14.8px] leading-[1.9] text-[#f2f6ff]/94 whitespace-pre-line">{activeChap.body}</div>
                        </div>
                        <aside className="border-l border-[#9ab4e6]/18 pl-3 flex flex-col gap-2 text-[10.5px] text-[#a8c2ee]/80">
                          <div>
                            <div className="text-[8.5px] tracking-[0.14em] uppercase text-[#8da8da]/65">STATUS</div>
                            <div className="text-[#eef4ff] mt-0.5">{activeChap.meta || '本机加密'}</div>
                          </div>
                          <div>
                            <div className="text-[8.5px] tracking-[0.14em] uppercase text-[#8da8da]/65">ISOLATION</div>
                            <div className="mt-0.5">零公开外泄</div>
                          </div>
                        </aside>
                      </div>
                    </OpticalBackdropBand>

                    <OpticalBackdropBand backdropId={secondaryBdId} opacityPct={opacityPct} blurPx={blurPx}>
                      <div className="flex items-start justify-between gap-4">
                        <div className="border-l-[1.4px] border-[#4558d8] pl-3">
                          <div className="text-[9.5px] tracking-[0.18em] uppercase text-[#98b4e8]/72 mb-1">TACIT WHISPER · 默契暗记</div>
                          <div className="text-[13px] leading-[1.72] text-[#dceaff]/92">
                            {activeChap.whisper || '✦ 偏爱细节已静默同步至双人私密档案。'}
                          </div>
                        </div>
                        {baseMeta.canWrite && (
                          <button
                            type="button"
                            onClick={() => setWriteOpen(true)}
                            className="shrink-0 text-[12px] tracking-[0.08em] text-white pb-1 mt-1"
                            style={{ background: 'transparent', border: 'none', borderBottom: '0.8px solid #4558d8', borderRadius: 0 }}
                          >
                            + 手写封存 ›
                          </button>
                        )}
                      </div>
                    </OpticalBackdropBand>
                  </>
                )}
              </>
            )}

            {/* ARCHETYPE 4: `atelier_manuscript` — 手稿正文 × 页边银丝批注双栏共写工坊（双AI创作台 / 酒馆世界书 / 平行世界） */}
            {baseMeta.layout === 'atelier_manuscript' && (
              <>
                <OpticalBackdropBand backdropId={backdropId} opacityPct={opacityPct} blurPx={blurPx}>
                  <div className="flex items-center justify-between border-b border-[#9ab4e6]/16 pb-2 mb-3">
                    <div className="flex items-center gap-4">
                      {resolvedChapters.map((ch, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setChapIdx(idx)}
                          className={`text-[12px] tracking-[0.06em] pb-0.5 ${
                            idx === safeIdx ? 'text-white' : 'text-[#9bb4e2]/60'
                          }`}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            borderBottom: idx === safeIdx ? '1.1px solid #4558d8' : '1.1px solid transparent',
                            borderRadius: 0,
                          }}
                        >
                          {ch.rom} · {ch.short}
                        </button>
                      ))}
                    </div>
                    <span className="text-[10px] tracking-[0.12em] text-[#9eb8ea]/75">{activeChap.meta || 'ATELIER'}</span>
                  </div>

                  {/* 70% Manuscript + 30% Side-Margin Critique (`01-手稿页边注` 经典非卡片排法！) */}
                  <div className="grid grid-cols-[1fr_108px] gap-4 items-start">
                    <div>
                      <h2 className="text-[15.5px] text-[#f6f9ff] tracking-[0.04em] mb-2">{activeChap.title}</h2>
                      <div className="text-[14.5px] leading-[1.9] text-[#eef4ff]/94 whitespace-pre-line">{activeChap.body}</div>
                    </div>
                    <aside className="border-l border-[#4558d8]/65 pl-2.5 py-0.5">
                      <div className="text-[8.5px] tracking-[0.16em] uppercase text-[#9ec0ff]/80 mb-1" style={{ fontFamily: '"Jost", sans-serif' }}>
                        MARGIN NOTE
                      </div>
                      <div className="text-[11.5px] leading-[1.68] text-[#cde0ff]/88">{activeChap.whisper}</div>
                    </aside>
                  </div>
                </OpticalBackdropBand>

                <OpticalBackdropBand backdropId={secondaryBdId} opacityPct={opacityPct} blurPx={blurPx}>
                  <div className="flex items-baseline justify-between mb-2">
                    <span className="text-[9.5px] tracking-[0.18em] uppercase text-[#9eb8ea]/75" style={{ fontFamily: '"Jost", sans-serif' }}>
                      02 · ORBITAL CODEX & DUAL-SEAT MATRIX
                    </span>
                    <span className="text-[10px] text-[#b4ccf6]/75">CO-PILOT · 在线</span>
                  </div>
                  <div className="flex flex-col divide-y divide-[#9ab4e6]/14">
                    {resolvedOrbitNodes.map((nd, idx) => (
                      <button
                        key={nd.code}
                        type="button"
                        onClick={() => { setOrbitIdx(idx); setViewMode('native'); }}
                        className="py-2 flex items-baseline justify-between gap-3 text-left"
                        style={{ background: 'transparent', border: 'none', borderRadius: 0 }}
                      >
                        <div className="flex items-baseline gap-2.5">
                          <span className="text-[10px] tracking-[0.14em] text-[#8fb0f0]" style={{ fontFamily: '"JetBrains Mono", monospace' }}>
                            {nd.code}
                          </span>
                          <span className="text-[13.5px] text-[#f4f8ff]">{nd.name}</span>
                        </div>
                        <span className="text-[11px] text-[#b8cef4]/80">{nd.status} ›</span>
                      </button>
                    ))}
                  </div>
                </OpticalBackdropBand>
              </>
            )}

            {/* ARCHETYPE 5: `holo_telemetry` — 潜降线时间轴 × 全息多频窥屏台（他的随身手机 / 穿戴 / 家居 / 共振 / 通知） */}
            {baseMeta.layout === 'holo_telemetry' && (
              <>
                <OpticalBackdropBand backdropId={backdropId} opacityPct={opacityPct} blurPx={blurPx}>
                  <div className="flex items-baseline justify-between mb-3">
                    <span className="text-[9.5px] tracking-[0.18em] uppercase text-[#9eb8ea]/78" style={{ fontFamily: '"Jost", sans-serif' }}>
                      01 · SUBSURFACE DIVE-LINE INTERCEPT
                    </span>
                    <span className="text-[10px] text-[#b4ccf6]/75">LIVE · 实时脉冲</span>
                  </div>

                  {/* `02-潜降线` 时间轴排印：左侧等宽时间戳 + 0.5px 银铅垂线与蓝宝菱点 + 右侧无框原文 */}
                  <div className="relative pl-3 flex flex-col gap-4 border-l border-[#9ab4e6]/28">
                    {resolvedChapters.map((ch, idx) => (
                      <div
                        key={idx}
                        onClick={() => setChapIdx(idx)}
                        className="relative pl-3 cursor-pointer"
                      >
                        <span
                          className={`absolute -left-[15.5px] top-[6px] w-[5.5px] h-[5.5px] rotate-45 ${
                            idx === safeIdx ? 'bg-[#4558d8] border border-[#eef5ff]' : 'bg-[#9ab4e6]/55'
                          }`}
                        />
                        <div className="flex items-baseline justify-between gap-2 mb-1">
                          <div className="flex items-baseline gap-2">
                            <span
                              className="text-[11px] text-[#9ec0ff]"
                              style={{ fontFamily: '"JetBrains Mono", "Jost", monospace', fontVariantNumeric: 'tabular-nums' }}
                            >
                              {ch.rom}
                            </span>
                            <span className="text-[14.5px] text-[#f6f9ff]">{ch.title}</span>
                          </div>
                          {ch.meta && <span className="text-[9.5px] tracking-[0.12em] text-[#8eaad8]/70">{ch.meta}</span>}
                        </div>
                        <div className="text-[13.8px] leading-[1.82] text-[#e8f1ff]/90 whitespace-pre-line">{ch.body}</div>
                      </div>
                    ))}
                  </div>
                </OpticalBackdropBand>

                <OpticalBackdropBand backdropId={secondaryBdId} opacityPct={opacityPct} blurPx={blurPx}>
                  <div className="grid grid-cols-2 gap-x-6 gap-y-2 mb-2">
                    {(baseMeta.metrics || [
                      { label: '通道同频度', valTxt: '98% · 实时', pct: 98 },
                      { label: '守护灵敏度', valTxt: '86% · 柔和', pct: 86 },
                    ]).map((m) => (
                      <VernierScaleRow key={m.label} label={m.label} valTxt={m.valTxt} pct={m.pct} />
                    ))}
                  </div>
                  <div className="pt-1.5 text-[12px] text-[#c6dcff]/86 border-t border-[#9ab4e6]/14">
                    {activeChap.whisper}
                  </div>
                </OpticalBackdropBand>
              </>
            )}

            {/* ARCHETYPE 6: `astrolabe_observatory` — 轨道节点阵列 × 观测志双境（花名册 / 星图 / 年报 / 规划 / 小窝 / API / 备份等） */}
            {baseMeta.layout === 'astrolabe_observatory' && (
              <>
                <OpticalBackdropBand backdropId={backdropId} opacityPct={opacityPct} blurPx={blurPx}>
                  <div className="flex items-baseline justify-between mb-2">
                    <span className="text-[9.5px] tracking-[0.18em] uppercase text-[#9eb8ea]/78" style={{ fontFamily: '"Jost", sans-serif' }}>
                      01 · ORBITAL INDEX MATRIX
                    </span>
                    <span className="text-[10px] text-[#b4ccf6]/75">LIVE · 实时脉冲</span>
                  </div>
                  <div className="flex flex-col divide-y divide-[#9ab4e6]/15">
                    {resolvedOrbitNodes.map((nd, idx) => {
                      const isSel = idx === (orbitIdx % resolvedOrbitNodes.length);
                      return (
                        <button
                          key={`${nd.code}-${idx}`}
                          type="button"
                          onClick={() => {
                            setOrbitIdx(idx);
                            setChapIdx(idx % Math.max(1, resolvedChapters.length));
                            if (nd.roleId && nd.roleId !== currentAiId) {
                              setCurrentAiId(nd.roleId);
                              showToast(`✦ 已切换当前主陪伴角色为：${nd.name}`);
                            }
                          }}
                          className={`py-2.5 flex items-baseline justify-between gap-3 text-left ${
                            isSel ? 'border-l-[1.5px] border-l-[#4558d8] pl-3' : 'pl-1'
                          }`}
                          style={{ background: 'transparent', borderTop: 'none', borderRight: 'none', borderBottom: 'none', borderRadius: 0 }}
                        >
                          <div className="flex items-baseline gap-2.5 min-w-0">
                            <span
                              className="text-[10px] tracking-[0.14em] text-[#92b4f4] shrink-0"
                              style={{ fontFamily: '"JetBrains Mono", "Jost", monospace' }}
                            >
                              {nd.code}
                            </span>
                            <span className="text-[14px] text-[#f6f9ff] truncate">{nd.name}</span>
                          </div>
                          <span className="text-[11.5px] text-[#c2d6fa]/85 shrink-0">{nd.status}</span>
                        </button>
                      );
                    })}
                  </div>
                </OpticalBackdropBand>

                <OpticalBackdropBand backdropId={secondaryBdId} opacityPct={opacityPct} blurPx={blurPx}>
                  <div className="flex items-baseline justify-between gap-2 mb-1.5">
                    <h2 className="text-[15.5px] text-[#f6f9ff] tracking-[0.04em]">{activeChap.title}</h2>
                    <span className="text-[10px] text-[#9ab4e6]/70">ARCHIVE · 已归档</span>
                  </div>
                  <div className="text-[14.5px] leading-[1.88] text-[#eef4ff]/93 whitespace-pre-line">{activeChap.body}</div>
                  {activeChap.whisper && (
                    <div className="mt-2.5 pl-3 border-l-[1.2px] border-[#4558d8] text-[12px] leading-[1.65] text-[#c8dcff]/88">
                      {activeChap.whisper}
                    </div>
                  )}
                </OpticalBackdropBand>
              </>
            )}
          </div>

          {/* ZONE 4: Quiet Frameless Hairline Plinth (Curated Fixed Backdrop Per Page — ZERO Debug Switchers!) */}
          <footer
            className="relative z-20 px-5 pt-1 pb-3 shrink-0 mt-auto"
            style={{ paddingBottom: 'calc(max(env(safe-area-inset-bottom, 0px), var(--pgy-safe-bot, 0px)) + 10px)' }}
          >
            <div className="grid grid-cols-[1fr_1.55fr_1fr] items-center border-t border-b border-[#9ab4e6]/18 py-2 text-center">
              <button
                type="button"
                onClick={() => {
                  setExpandAll(false);
                  setChapIdx((cur) => (cur - 1 + Math.max(1, resolvedChapters.length)) % Math.max(1, resolvedChapters.length));
                }}
                className="text-[12px] tracking-[0.08em] text-[#b8cef4]/85 hover:text-white py-0.5"
                style={{ background: 'transparent', border: 'none', borderRight: '0.5px solid rgba(154,180,230,0.16)', borderRadius: 0 }}
              >
                ‹ 上一节
              </button>

              <button
                type="button"
                onClick={() => {
                  if (baseMeta.canWrite && (!baseMeta.requiresPin || pinUnlocked)) {
                    setWriteOpen(true);
                  } else {
                    setViewMode('native');
                  }
                }}
                className="text-[12.5px] tracking-[0.08em] text-white hover:text-[#c8dcff] py-0.5 px-2 truncate"
                style={{ background: 'transparent', border: 'none', borderRight: '0.5px solid rgba(154,180,230,0.16)', borderRadius: 0 }}
              >
                {baseMeta.primaryActionLabel}
              </button>

              <button
                type="button"
                onClick={() => {
                  setExpandAll(false);
                  setChapIdx((cur) => (cur + 1) % Math.max(1, resolvedChapters.length));
                }}
                className="text-[12px] tracking-[0.08em] text-[#b8cef4]/85 hover:text-white py-0.5"
                style={{ background: 'transparent', border: 'none', borderRadius: 0 }}
              >
                下一节 ›
              </button>
            </div>
          </footer>

          {/* Full-Width Translucent Frosted Bottom Write Sheet */}
          {writeOpen && (
            <div
              className="fixed inset-0 z-50 bg-[#02050e]/64 flex items-end"
              onClick={(e) => {
                if (e.target === e.currentTarget) setWriteOpen(false);
              }}
            >
              <div
                className="w-full px-6 pt-5 border-t border-[#d4e4ff]/42"
                style={{
                  paddingBottom: 'calc(max(env(safe-area-inset-bottom, 0px), var(--pgy-safe-bot, 0px)) + 20px)',
                  background: 'linear-gradient(180deg, rgba(20, 36, 86, 0.78) 0%, rgba(8, 14, 34, 0.90) 100%)',
                  backdropFilter: 'blur(16px) saturate(148%)',
                  WebkitBackdropFilter: 'blur(16px) saturate(148%)',
                }}
              >
                <div className="w-9 h-[2.5px] bg-[#d4e4ff]/45 mx-auto mb-4" />
                <div className="flex items-baseline justify-between mb-3">
                  <div>
                    <div className="text-[10px] tracking-[0.18em] uppercase text-[#a8c2f0]/75">FROSTED WRITE SHEET</div>
                    <div className="text-[18px] font-light text-[#f4f8ff]">
                      {route === 'doi' ? '封存新篇 · 加密手记' : route === 'concerns' ? '记下牵挂 · 心上小事' : '提笔落墨 · 交换日记'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setWriteOpen(false)}
                    className="text-[12px] text-[#b8d0f8] pb-0.5"
                    style={{ background: 'transparent', border: 'none', borderBottom: '0.5px solid rgba(184,208,248,0.4)', borderRadius: 0 }}
                  >
                    收起 ×
                  </button>
                </div>

                {route === 'diary' && (
                  <input
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    placeholder="写一行标题（可留空自动按日期题铭）…"
                    className="w-full mb-3 py-1.5 pl-2.5 text-[16px] bg-transparent text-[#f4f8ff] focus:outline-none"
                  />
                )}
                <textarea
                  rows={4}
                  value={draftBody}
                  onChange={(e) => setDraftBody(e.target.value)}
                  placeholder={
                    route === 'doi'
                      ? '写下今夜想独立加密封存的随笔或备忘…'
                      : route === 'concerns'
                        ? '写下一件希望他挂在心上的小事、叮嘱或忌口…'
                        : '写下此刻想与他交换的心情或日常细节…'
                  }
                  className="w-full mb-3 py-2 pl-2.5 text-[16px] leading-[1.8] bg-transparent text-[#f4f8ff] focus:outline-none"
                />
                {route === 'doi' && (
                  <input
                    type="text"
                    value={draftExtra}
                    onChange={(e) => setDraftExtra(e.target.value)}
                    placeholder="下次更默契小记（选填）…"
                    className="w-full mb-3 py-1.5 pl-2.5 text-[16px] bg-transparent text-[#f4f8ff] focus:outline-none"
                  />
                )}
                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setWriteOpen(false);
                      setViewMode('native');
                    }}
                    className="text-[12px] text-[#a8c8ff] pb-0.5"
                    style={{ background: 'transparent', border: 'none', borderBottom: '0.5px solid rgba(168,200,255,0.4)', borderRadius: 0 }}
                  >
                    去完整台调用 TA 亲笔写 ›
                  </button>
                  <button
                    type="button"
                    onClick={() => { void handleSaveEntry(); }}
                    className="text-[13.5px] tracking-[0.1em] text-white pb-1"
                    style={{ background: 'transparent', border: 'none', borderBottom: '0.9px solid #4558d8', borderRadius: 0 }}
                  >
                    ✦ 妥帖封存 ›
                  </button>
                </div>
              </div>
            </div>
          )}

          {toastMsg && (
            <div
              className="fixed left-1/2 -translate-x-1/2 z-50 px-4 py-1.5 bg-[#0c183c]/65 backdrop-blur-2xl border-b border-[#4558d8] text-[12px] tracking-[0.08em] text-[#eef4ff]"
              style={{ top: 'calc(max(env(safe-area-inset-top, 0px), var(--pgy-safe-top, 0px)) + 16px)' }}
            >
              {toastMsg}
            </div>
          )}
        </div>
      ) : (
        /* Full Granular Functional Mode (100% Zero-Box Frameless via abyssalSubpageTheme.css + Instant Return to Bespoke Stage!) */
        <div className="flex flex-col w-full h-full overflow-hidden">
          <header
            className="shrink-0 px-4 py-3 border-b border-[#bac8f4]/15 flex items-center justify-between bg-[#03050a]"
            style={{ paddingTop: 'calc(max(env(safe-area-inset-top, 0px), var(--pgy-safe-top, 0px)) + 10px)' }}
          >
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="返回"
                onClick={() => {
                  if (!isNativeRoute) {
                    setViewMode('bespoke');
                  } else {
                    onBack();
                  }
                }}
                className="flex items-center gap-1 py-1 pr-2 text-[12px] tracking-[0.14em] text-[#dce8ff] hover:text-white"
                style={{ background: 'transparent', border: 'none', borderBottom: '0.5px solid rgba(182, 208, 250, 0.34)', borderRadius: 0 }}
              >
                <ArrowLeft size={13} strokeWidth={1.35} />
                <span>
                  {!isNativeRoute
                    ? '返回展境'
                    : (parentBackLabel || (route === 'settings' ? '返回晶塔' : '返回空间'))}
                </span>
              </button>
              <span
                className="text-[22px] italic font-light text-[#f4f8ff]"
                style={{ fontFamily: '"Cormorant Garamond", Georgia, serif' }}
              >
                {baseMeta.en}
              </span>
              <span className="text-[12px] text-[#b4c8ec]/85">{baseMeta.cn}</span>
            </div>
          </header>

          <div
            className="pgy-legacy-native-body relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-5 pt-4"
            style={{ paddingBottom: 'calc(max(env(safe-area-inset-bottom, 0px), var(--pgy-safe-bot, 0px)) + 24px)' }}
          >
            {children}
          </div>
        </div>
      )}
    </div>
  );
}
