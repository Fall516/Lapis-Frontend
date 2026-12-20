// ── 五二四〇批A段·抽奖商店固定奖池（用户 0813 14:22/21:17 口述）──
// 要点：①约15种默认奖品各配像素图（内联像素矩阵，零资产管线）②按珍稀度定概率
// （考虑单抽价40与各游戏攒币速度）③概率/抽签由系统判定——crypto 随机数，零AI参与
// ④十连保底SR、60抽保底SSR（滚动计数，跨单抽/十连连续累计）⑤用户可自定义奖品入池
// （图片走IDB，键 gacha-img-<id>，随既有备份导出通道自动带走）。
// 旧「星雾即兴造奖」（系统AI现场创作）与「让TA自己决定」在 ShopModal 原样保留为另一模式。

export type GachaRarity = 'R' | 'SR' | 'SSR' | 'UR';

// 像素画：rows 为 12 行×12 列的十六进制位图，'0'=透明，'1'~'f' → palette[n-1]。
export interface PixelArtData { palette: string[]; rows: string[] }

export interface FixedPrize {
  id: string;
  name: string;
  desc: string;
  rarity: GachaRarity;
  art: PixelArtData;
}

// 用户自定义奖品（图片可选：存 IDB 的 dataURL，键=gacha-img-<id>）
export interface CustomPrizeDef {
  id: string;
  name: string;
  desc: string;
  rarity: GachaRarity;
  emoji: string;      // 没传图时的门面
  hasImg: boolean;    // true=IDB 里有 gacha-img-<id>
  at: number;
}

export const GACHA_COST = 40;              // 单抽价：沿旧抽奖屋锚点（钓鱼一网/农场一茬≈几十币量级）
export const GACHA_TEN_COST = 400;         // 十连不打折：保底本身就是优惠
export const PITY_SR_AT = 10;              // 连续10抽没出≥SR，第10抽强制升SR（十连保底的机械来源）
export const PITY_SSR_AT = 60;             // 连续60抽没出≥SSR，第60抽强制升SSR
export const GACHA_IMG_IDB_PREFIX = 'gacha-img-';

// 概率表（百分比，合计恒 100；改动会撞五二四〇契约）
export const RARITY_WEIGHTS: Record<GachaRarity, number> = { R: 62, SR: 28, SSR: 8.5, UR: 1.5 };
export const RARITY_ORDER: GachaRarity[] = ['R', 'SR', 'SSR', 'UR'];
const RANK: Record<GachaRarity, number> = { R: 0, SR: 1, SSR: 2, UR: 3 };

// 系统抽签器：crypto 均匀 [0,1)，与角色模型零关系（用户红线：不得用角色自己的模型判概率）
export function cryptoRoll(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] / 4294967296;
}

// [0,1) → 稀有度（按权重表的累积区间；顺序 R→SR→SSR→UR，尾差全部落 UR 防浮点漏缝）
export function rollRarity(roll: number): GachaRarity {
  const r = Math.min(Math.max(roll, 0), 0.999999999);
  let acc = 0;
  for (const tier of RARITY_ORDER) {
    acc += RARITY_WEIGHTS[tier] / 100;
    if (r < acc) return tier;
  }
  return 'UR';
}

export interface GachaPity { sinceSR: number; sinceSSR: number }
export const EMPTY_PITY: GachaPity = { sinceSR: 0, sinceSSR: 0 };

// 保底升格：本次是第 sinceX+1 抽——够到门槛且天然骰子没到位就强制升格。
// 60保底优先于10保底（更高的保证覆盖更低的）；UR 同时满足两种保底。
export function applyPity(rolled: GachaRarity, pity: GachaPity): GachaRarity {
  let out = rolled;
  if (pity.sinceSSR + 1 >= PITY_SSR_AT && RANK[out] < RANK.SSR) out = 'SSR';
  else if (pity.sinceSR + 1 >= PITY_SR_AT && RANK[out] < RANK.SR) out = 'SR';
  return out;
}

// 抽完记账：≥SR 清 SR 计数、≥SSR 清 SSR 计数，否则各自 +1
export function nextPity(pity: GachaPity, got: GachaRarity): GachaPity {
  return {
    sinceSR: RANK[got] >= RANK.SR ? 0 : pity.sinceSR + 1,
    sinceSSR: RANK[got] >= RANK.SSR ? 0 : pity.sinceSSR + 1,
  };
}

// 从该稀有度的池子里等概率取一件：默认奖品 + 用户自定义（同稀有度的自定义与默认平权同池）
export function pickPrize(rarity: GachaRarity, customs: CustomPrizeDef[], roll: number): { kind: 'fixed'; prize: FixedPrize } | { kind: 'custom'; prize: CustomPrizeDef } {
  const fixed = DEFAULT_PRIZES.filter((p) => p.rarity === rarity);
  const cust = (customs || []).filter((p) => p.rarity === rarity);
  const total = fixed.length + cust.length;
  const idx = Math.min(total - 1, Math.floor(Math.min(Math.max(roll, 0), 0.999999999) * total));
  if (idx < fixed.length) return { kind: 'fixed', prize: fixed[idx] };
  return { kind: 'custom', prize: cust[idx - fixed.length] };
}

// 一次完整抽签（纯函数：外部给两枚骰子与当前保底计数，返回结果与新计数——契约可全路径直测）
export function drawOnce(customs: CustomPrizeDef[], pity: GachaPity, rollA: number, rollB: number) {
  const rarity = applyPity(rollRarity(rollA), pity);
  return { rarity, picked: pickPrize(rarity, customs, rollB), pity: nextPity(pity, rarity) };
}

// ── 15 件默认奖品（像素图内联；R 8 / SR 4 / SSR 2 / UR 1）──
// 画幅统一 12×12；调色板短、块面大，40px 摆出来是干净的像素小物。
export const DEFAULT_PRIZES: FixedPrize[] = [
  {
    id: 'paper-crane', name: '纸鹤', rarity: 'R', desc: '折得端端正正，翅膀还有折痕',
    art: {
      palette: ['#eef5fb', '#bcd7ea', '#7ba7c7'],
      rows: ['000000000000', '000000030000', '000000330000', '000003320000', '000033220000', '002332222000', '023222222200', '222222222220', '002222222000', '000222220000', '000022000000', '000000000000'],
    },
  },
  {
    id: 'sea-shell', name: '小海螺', rarity: 'R', desc: '贴在耳边有一点点海风声',
    art: {
      palette: ['#f6dfc8', '#e8b98a', '#c98d5f'],
      rows: ['000000000000', '000002200000', '000022220000', '000222222000', '002212122200', '002121212200', '002212122200', '000221222000', '000032230000', '000003300000', '000000300000', '000000000000'],
    },
  },
  {
    id: 'orange-candy', name: '橘子糖', rarity: 'R', desc: '包装纸拧了两个小角',
    art: {
      palette: ['#ffb35c', '#f28c28', '#ffe1b8'],
      rows: ['000000000000', '000000000000', '030000000030', '033000000330', '003322223300', '000212212000', '002121121200', '002121121200', '000212212000', '003322223300', '033000000330', '030000000030'],
    },
  },
  {
    id: 'starlight-jar', name: 'Fall瓶', rarity: 'R', desc: '一小瓶絮，摇一摇会飘',
    art: {
      palette: ['#dfe9ee', '#f7f7f2', '#b9c9d4', '#e0c98f'],
      rows: ['000044440000', '000011110000', '000111111000', '001100001100', '001020020100', '001002000100', '001020200100', '001100020100', '001102001100', '001111111100', '000111111000', '000000000000'],
    },
  },
  {
    id: 'tiny-mushroom', name: '小蘑菇', rarity: 'R', desc: '捡到的时候还带着一点土',
    art: {
      palette: ['#d94f4f', '#f7f1e3', '#a83232', '#e9d8b6'],
      rows: ['000011110000', '000111111000', '001121121100', '011111111110', '011211112110', '033333333330', '000044440000', '000044440000', '000444444000', '000444444000', '000044440000', '000000000000'],
    },
  },
  {
    id: 'old-stamp', name: '旧邮票', rarity: 'R', desc: '不知道从哪年的信上揭下来的',
    art: {
      palette: ['#f3ead7', '#c86f5a', '#8fae9a', '#6f6858'],
      rows: ['010101010101', '101111111010', '011222223110', '101233332010', '011233233110', '101232332010', '011233332110', '101223322010', '011122211110', '101111111010', '010101010101', '000000000000'],
    },
  },
  {
    id: 'round-button', name: '圆纽扣', rarity: 'R', desc: '掉了一颗，正好配上',
    art: {
      palette: ['#c9a36b', '#a8814c', '#e8d3ae'],
      rows: ['000000000000', '000022220000', '000211112000', '002111111200', '002131131200', '021111111120', '021111111120', '002131131200', '002111111200', '000211112000', '000022220000', '000000000000'],
    },
  },
  {
    id: 'paper-boat', name: '纸船', rarity: 'R', desc: '下雨天在水洼里试过航',
    art: {
      palette: ['#f2f2ea', '#cdd8de', '#9db4c0'],
      rows: ['000000000000', '000000000000', '000001000000', '000011100000', '000111110000', '001111111000', '022222222220', '032222222230', '003222222300', '000332233000', '000003300000', '000000000000'],
    },
  },
  {
    id: 'star-lamp', name: '星星灯', rarity: 'SR', desc: '拧一下会亮很久很久',
    art: {
      palette: ['#ffd97a', '#f5a742', '#fff3d1'],
      rows: ['000000000000', '000003000000', '000033300000', '000313130000', '003111113000', '031112111300', '003121213000', '000311113000', '000031130000', '000003300000', '000000200000', '000002220000'],
    },
  },
  {
    id: 'kaleido', name: '万花筒', rarity: 'SR', desc: '转一格就是一整个新世界',
    art: {
      palette: ['#8fb7d9', '#d9a7c7', '#f2d091', '#5f7d9c'],
      rows: ['000000000000', '000444440000', '004123214000', '041231321400', '041312131400', '004213124000', '000444440000', '000044400000', '000044400000', '000444440000', '000444440000', '000000000000'],
    },
  },
  {
    id: 'music-box', name: '音乐盒', rarity: 'SR', desc: '上发条，是一支慢慢的圆舞曲',
    art: {
      palette: ['#b98a68', '#8a5f42', '#f2e2c8', '#d94f6e'],
      rows: ['000000000000', '000000400000', '000004000000', '000333333000', '003333333300', '023333333320', '021111111120', '021131311120', '021111111120', '022222222220', '002222222200', '000000000000'],
    },
  },
  {
    id: 'cat-bell', name: '猫铃铛', rarity: 'SR', desc: '轻轻一碰，叮的一声很清',
    art: {
      palette: ['#f2c94c', '#d9a441', '#8a6f3c', '#e05c5c'],
      rows: ['000000000000', '000044400000', '000400040000', '000044400000', '000122210000', '001111221000', '011111122100', '011111112100', '001111121000', '000331133000', '000033330000', '000000000000'],
    },
  },
  {
    id: 'aurora-jar', name: '极光瓶', rarity: 'SSR', desc: '瓶子里存着一小段北方夜空',
    art: {
      palette: ['#1c2b4a', '#37d3a6', '#7fb8ff', '#c9a3ff', '#0f1830'],
      rows: ['000055550000', '000511150000', '005111115000', '051213121500', '051132311500', '051323131500', '051213213500', '051132321500', '051321311500', '005111115000', '000511150000', '000055550000'],
    },
  },
  {
    id: 'pocket-watch', name: '机械怀表', rarity: 'SSR', desc: '指针走得很稳，像TA的心跳',
    art: {
      palette: ['#d9b96a', '#a8874a', '#f2e9d8', '#5f5340'],
      rows: ['000004400000', '000042240000', '000222222000', '002233332200', '022331133220', '022333313220', '022333331220', '022333333220', '002233332200', '000222222000', '000021120000', '000000000000'],
    },
  },
  {
    id: 'tiny-planet', name: '一颗小行星', rarity: 'UR', desc: '据说宇宙里真的有一颗按你的名字登记',
    art: {
      palette: ['#7fb8ff', '#4a7fd9', '#f2d091', '#c9a3ff', '#2b3a5c'],
      rows: ['000000000000', '000022220000', '000211112000', '002111511200', '332115115233', '023311113320', '003333333300', '023321123320', '332112112233', '002111111200', '000211112000', '000022220000'],
    },
  },
];

export const DEFAULT_PRIZE_BY_ID: Record<string, FixedPrize> = Object.fromEntries(DEFAULT_PRIZES.map((p) => [p.id, p]));
