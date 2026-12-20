// 《命运牌阵》——静态抽卡·故事种子生成器(借鉴 mingyun-paizhen)。
// 四个维度各抽一张 → 拼成一段穿越/故事设定 → 交给角色(AI)把它讲成一个开场。牌库可本地自定义。
// 算法只负责"抽"和"存牌库"，故事内容由角色生成——这是"给AI玩的文字/剧情游戏"。
export type DimKey = 'spacetime' | 'motif' | 'identity' | 'variable';
export interface CardPools { spacetime: string[]; motif: string[]; identity: string[]; variable: string[] }
export interface Draw { spacetime: string; motif: string; identity: string; variable: string }

export const DIM_META: { key: DimKey; label: string; emoji: string; hint: string; color: string }[] = [
  { key: 'spacetime', label: '时空坐标', emoji: '🕰️', hint: '故事在哪、什么年代', color: '#4f7fb0' },
  { key: 'motif', label: '母题', emoji: '🎭', hint: '贯穿的情感主题', color: '#b06fa0' },
  { key: 'identity', label: '身份', emoji: '🎴', hint: '你在故事里是谁', color: '#b58c50' },
  { key: 'variable', label: '变数', emoji: '🎲', hint: '打破平静的意外', color: '#5aa080' },
];

export const DEFAULT_POOLS: CardPools = {
  spacetime: [
    '民国十里洋场的上海滩', '盛唐长安的上元灯会', '赛博朋克2099的霓虹夜城', '末世废土的幸存者营地',
    '风雨飘摇的江湖客栈', '星际殖民地的穹顶都市', '雾气弥漫的维多利亚伦敦', '云海之巅的修仙宗门',
    '大航海时代的远洋孤船', '平行现代的雨夜便利店', '战国乱世的边关烽火', '深海之下的失落之城',
  ],
  motif: [
    '久别重逢', '命运的背叛', '以命换命的救赎', '逃不开的宿命', '蓄谋已久的复仇', '笨拙却勇敢的成长',
    '不该有的心动', '追寻被掩埋的真相', '沉默的牺牲', '一场输不起的豪赌', '记忆与遗忘', '守护一个约定',
  ],
  identity: [
    '落魄的旧贵族', '隐世的医者', '游走两方的双面间谍', '浪迹天涯的剑客', '末代王朝的遗孤',
    '唯利是图的赏金猎人', '失去记忆的旅人', '能听见亡者低语的通灵人', '假扮仆人的公主', '背负诅咒的守墓人',
    '改过自新的江洋大盗', '被预言选中的普通人',
  ],
  variable: [
    '一场吞没半城的大火', '一封迟到十年的信', '身份在最坏的时机被揭穿', '时间开始不断循环',
    '古老的预言正在成真', '以为已死的故人归来', '一枚来历不明的钥匙', '一夜之间瘟疫降临',
    '天空落下不该存在的星', '有人顶替了你的名字', '一场必须做出的抉择', '一个不能说的秘密走漏',
  ],
};

export function pickFrom<T>(arr: T[], rnd: number): T | undefined {
  if (!arr.length) return undefined;
  const i = Math.min(arr.length - 1, Math.max(0, Math.floor(rnd * arr.length)));
  return arr[i];
}

// 四维各抽一张。rndFn 默认 Math.random(应用内可用)。空池的维度返回 ''。
export function drawSpread(pools: CardPools, rndFn: () => number = Math.random): Draw {
  return {
    spacetime: pickFrom(pools.spacetime, rndFn()) || '',
    motif: pickFrom(pools.motif, rndFn()) || '',
    identity: pickFrom(pools.identity, rndFn()) || '',
    variable: pickFrom(pools.variable, rndFn()) || '',
  };
}

// 拼成一句可读的设定(展示/喂给角色都用它)。
export function spreadText(d: Draw): string {
  return `【时空】${d.spacetime}　【母题】${d.motif}　【身份】${d.identity}　【变数】${d.variable}`;
}

// 合并用户自定义池与默认池：保证四个键都在、都是数组；空的回退默认。
export function normalizePools(p: Partial<CardPools> | null | undefined): CardPools {
  const g = (k: DimKey) => (Array.isArray(p?.[k]) && (p as CardPools)[k].length ? (p as CardPools)[k] : DEFAULT_POOLS[k]);
  return { spacetime: g('spacetime'), motif: g('motif'), identity: g('identity'), variable: g('variable') };
}
