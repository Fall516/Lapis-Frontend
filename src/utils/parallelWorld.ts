// 平行时空 · 世界预设 + 随机 roll。
// 「平行时空」是一场你和选定角色**一起**进入的跨世界跑团：先挑一个世界主题(或随机 roll / 自定义)，
// 再选叙事模式，然后像文字冒险一样：你做选择/行动 → 角色们各自反应 → 世界演变 → 继续。
// 这个文件只放**纯数据与纯函数**(无 React、无副作用)，方便 store 与页面共用。

export interface World {
  id: string;
  name: string;        // 世界名(卡片大标题)
  tagline: string;     // 一句氛围短语
  blurb: string;       // 简介(卡片正文)
  vibe: string;        // 喂给旁白/角色的氛围设定种子(比 blurb 更具体的世界规则/风味)
  color: string;       // 主题色 token(tailwind 里已有：sky/mint/rose-warm/gold/lavender/maple/peach/accent)
  emoji: string;       // 卡片角标 emoji
  custom?: boolean;    // 是否用户自定义
}

// 预设世界：覆盖民国/赛博/武侠/末世/校园/宫廷/西幻/星海，风味各不相同。
export const WORLDS: World[] = [
  {
    id: 'republic', name: '民国旧梦', tagline: '十里洋场，暗流涌动',
    blurb: '一九三〇年代的上海滩，旗袍与长衫，霓虹与黄包车。有情有谍，有恩有怨。',
    vibe: '一九三〇年代旧上海。十里洋场，租界林立，舞厅、报馆、码头与洋行交织。表面纸醉金迷，暗地里谍影重重、帮派角力、旧情与家国。语言带一点旧时腔调。',
    color: 'maple', emoji: '🎐',
  },
  {
    id: 'cyber', name: '赛博霓虹', tagline: '雨落霓虹，义体不眠',
    blurb: '二〇九九年的巨型都市，永夜的雨、闪烁的全息广告、被企业买断的天空。',
    vibe: '近未来赛博朋克巨型都市。永远下着酸雨的夜、全息广告、义体改造、黑客与网络空间、财阀垄断一切，底层在霓虹阴影里挣扎求生。冷硬、潮湿、高科技低生活。',
    color: 'sky', emoji: '🌃',
  },
  {
    id: 'wuxia', name: '江湖武侠', tagline: '快意恩仇，一剑江湖',
    blurb: '刀光剑影的武侠世界，门派恩怨、侠客情长，一壶浊酒，半世漂泊。',
    vibe: '古典武侠江湖。名门正派与魔教邪道、客栈镖局、内力轻功、江湖恩怨情仇。侠义为骨，儿女情长为魂。行文有几分古意与豪气。',
    color: 'mint', emoji: '🗡️',
  },
  {
    id: 'wasteland', name: '末世废土', tagline: '灾变之后，向死而生',
    blurb: '大灾变抹平了旧世界，锈蚀的废墟、稀缺的物资、变异的危险与人心。',
    vibe: '后启示录末世废土。核冬/瘟疫/异变之后的废墟世界，资源极度稀缺，避难所、拾荒者、变异生物与掠夺者。生存艰难，信任珍贵，每个选择都可能致命。',
    color: 'peach', emoji: '☢️',
  },
  {
    id: 'campus', name: '校园青春', tagline: '教室后排，心动悄悄',
    blurb: '寻常的现代校园，晚自习、社团、操场与天台，藏着悄悄发生的心事。',
    vibe: '现代都市校园。高中或大学的日常，教室、社团、便利店、雨天的走廊与放学后的天台。平凡温柔的青春，小小的心动、误会与成长，没有超自然元素，重在细腻的人际与情绪。',
    color: 'rose-warm', emoji: '🌸',
  },
  {
    id: 'palace', name: '深宫谍影', tagline: '一入宫墙，步步惊心',
    blurb: '古代深宫的红墙金瓦，恩宠与算计，一句话一个眼神都可能翻云覆雨。',
    vibe: '古代宫廷。森严的红墙金殿、后宫前朝、恩宠权谋、暗流与算计。规矩繁重，人心难测，一步踏错满盘皆输。华丽、隐忍、步步为营。',
    color: 'gold', emoji: '🏮',
  },
  {
    id: 'fantasy', name: '西幻大陆', tagline: '剑与魔法，巨龙远歌',
    blurb: '剑与魔法的奇幻大陆，冒险者公会、古老遗迹、巨龙与沉睡的诸神。',
    vibe: '西方奇幻大陆。剑与魔法、精灵矮人、冒险者公会、地下城与巨龙、古老遗迹与失落的神明。壮阔的冒险与命运，魔法与信仰交织。',
    color: 'lavender', emoji: '🐉',
  },
  {
    id: 'space', name: '星海远航', tagline: '深空之中，无人回响',
    blurb: '一艘驶入未知星域的星舰，冰冷的舷窗外是永恒的黑暗与未名的文明。',
    vibe: '硬核太空歌剧。深空星舰、跃迁航行、未知星域与异星文明、幽闭的船舱与浩瀚的黑暗。孤独、未知、宏大，科技的理性与宇宙的神秘并存。',
    color: 'accent', emoji: '🚀',
  },
  // 一七〇一批扩容：再补七种彼此风味不重的世界，写作口吻与上面八个对齐。
  {
    id: 'xianxia', name: '仙途问道', tagline: '一念登天，一念入魔',
    blurb: '灵气充盈的修真界，宗门秘境、飞剑法宝，凡人亦可逆天改命。',
    vibe: '东方仙侠修真界。宗门与秘境、灵根丹药、飞剑法宝、天劫与飞升。修行漫长而残酷，机缘与因果并行，仙魔往往只在一念之间。行文清逸出尘，偶带道韵。',
    color: 'lavender', emoji: '⚔️',
  },
  {
    id: 'shanhai', name: '山海志异', tagline: '神兽出没，古国有灵',
    blurb: '上古山海间的奇域，异兽神木、巫祝古国，人与神怪共居一世。',
    vibe: '上古山海经世界。奇山异水、神兽精怪、巫祝祭祀与古国传说，人神杂居、万物有灵。瑰丽苍茫，带上古神话的庄重与奇诡。',
    color: 'gold', emoji: '🐲',
  },
  {
    id: 'detective', name: '雾都疑案', tagline: '雾锁街灯，真相未眠',
    blurb: '十九世纪末的雾都，煤气街灯下马车驶过，每桩案子都藏着人心。',
    vibe: '维多利亚时代雾都侦探世界。浓雾、煤气灯、石板街与马车，报童、当铺与苏格兰场，密室、遗嘱、绅士与骗徒。逻辑推理为骨，人性幽微为魂，气氛冷静克制。',
    color: 'maple', emoji: '🕯️',
  },
  {
    id: 'ocean', name: '沧海扬帆', tagline: '风起帆张，宝图在手',
    blurb: '大航海时代的碧海群岛，商船海盗、藏宝传说与未知的新大陆。',
    vibe: '大航海时代。风帆战舰、贸易与私掠、藏宝图与海怪传说、殖民港口与无人荒岛。咸腥海风里既有自由豪情，也有背叛与风暴。明快开阔，冒险味十足。',
    color: 'sky', emoji: '⛵',
  },
  {
    id: 'steam', name: '齿轮之城', tagline: '蒸汽轰鸣，黄铜生辉',
    blurb: '蒸汽与齿轮驱动的巨城，飞空艇往来穹顶，发明家改写时代。',
    vibe: '蒸汽朋克齿轮都市。黄铜机械、蒸汽管道、飞空艇与差分机，发明家、工会与旧贵族的角力。烟雾缭绕的浪漫工业时代，格调复古而昂扬。',
    color: 'peach', emoji: '⚙️',
  },
  {
    id: 'fairytale', name: '绮梦童话', tagline: '月亮打盹，糖霜落雪',
    blurb: '温柔又古怪的童话之境：会说话的猫、倒着走的钟、请你喝茶的月亮。',
    vibe: '温柔怪诞的童话绮境。会说话的动物、活过来的茶会、颠倒的森林与打盹的月亮，规则如梦似幻却自洽。柔软、奇想，带一点甜甜的怪。',
    color: 'rose-warm', emoji: '🫖',
  },
  {
    id: 'urban', name: '都市异闻', tagline: '霓虹背面，另有人间',
    blurb: '寻常都市的深夜，便利店、末班车与旧公寓都可能通向另一侧。',
    vibe: '现代都市怪谈。深夜便利店、末班地铁、都市传说与灵异事件，日常与非日常一墙之隔。悬疑中带温度，惊而不恐，重氛围与人情。',
    color: 'accent', emoji: '🌙',
  },
];

/** 随机 roll 一个预设世界(骰子)。可传入要排除的 id，避免连着 roll 到同一个。 */
export function rollWorld(excludeId?: string): World {
  const pool = excludeId ? WORLDS.filter((w) => w.id !== excludeId) : WORLDS;
  const list = pool.length ? pool : WORLDS;
  return list[Math.floor(Math.random() * list.length)];
}

/** 把用户自定义的一段设定，包装成一个 World。 */
export function makeCustomWorld(text: string): World {
  const t = text.trim();
  const firstLine = (t.split(/\n|。|，|,/)[0] || '自定义时空').trim().slice(0, 12);
  return {
    id: 'custom', name: firstLine || '自定义时空', tagline: '由你亲手写下的世界',
    blurb: t.slice(0, 60), vibe: t, color: 'accent', emoji: '✦', custom: true,
  };
}
