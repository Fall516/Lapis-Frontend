// 关系天气：把记忆里的情绪坐标(愉悦度 valence 0-1、唤醒度 arousal 0-1)映射成一个"天气"。
// 语义与检索层一致：valence 0.5=中性、>0.5 偏正、<0.5 偏负；arousal 0=平静、1=激动。
// valence 决定阴晴，arousal 决定"有没有起伏/热度"。纯函数、可单测。
export interface Weather { emoji: string; label: string; note: string }

export function weatherFromCoords(v: number, a: number): Weather {
  const hi = a >= 0.55, lo = a <= 0.35; // 唤醒度高/低
  if (v >= 0.60) {
    if (hi) return { emoji: '☀️', label: '晴·热烈', note: '这阵子心里是亮的，情绪也有劲儿——像被太阳晒得暖暖的日子。' };
    if (lo) return { emoji: '🌤️', label: '晴·温柔', note: '心情是好的，稳稳的、软软的，像个安静的好天。' };
    return { emoji: '🌤️', label: '晴', note: '这阵子整体是晴朗的，心里挺舒展。' };
  }
  if (v >= 0.48) {
    if (hi) return { emoji: '⛅', label: '时晴时阴', note: '心情有起有落，晴一阵阴一阵，但底色还行。' };
    if (lo) return { emoji: '⛅', label: '温和多云', note: '平平和和的多云天，没什么大波澜。' };
    return { emoji: '⛅', label: '多云', note: '这阵子多云，谈不上坏，也还没完全放晴。' };
  }
  if (v >= 0.36) {
    if (hi) return { emoji: '☁️', label: '阴·有波澜', note: '心里有点沉，情绪还起着伏——像要变天的阴天。' };
    if (lo) return { emoji: '☁️', label: '安静的阴天', note: '有点低落但很安静，像没什么风的阴天。' };
    return { emoji: '☁️', label: '阴', note: '这阵子偏阴，心情不太亮堂。' };
  }
  if (hi) return { emoji: '⛈️', label: '雷雨·起伏大', note: '这阵子心里下着雨、还打着雷，情绪起伏挺大——多抱抱彼此。' };
  if (lo) return { emoji: '🌧️', label: '细雨·低落', note: '心情低低的、湿湿的，像下着一场安静的小雨。' };
  return { emoji: '🌧️', label: '有雨', note: '这阵子心里在下雨，别一个人扛，多说说话。' };
}

// 愉悦度 → 一个颜色(暖=开心，冷=低落)，给每日心情底色小色点用。
export function valenceColor(v: number): string {
  if (v >= 0.60) return '#e8a33d'; // 暖金
  if (v >= 0.48) return '#d98b7a'; // 暖玫
  if (v >= 0.36) return '#9a94b8'; // 灰紫
  return '#7f93a6';                // 冷蓝
}

export interface Coord { valence: number; arousal: number; created_at?: string }

// 汇总最近一批带情绪坐标的记忆：平均愉悦/唤醒 + 每日平均愉悦(给小趋势)。
export function summarizeCoords(rows: Coord[]): { avgV: number; avgA: number; count: number; days: { date: string; v: number }[] } {
  const valid = rows.filter((r) => typeof r.valence === 'number' && typeof r.arousal === 'number');
  const count = valid.length;
  if (!count) return { avgV: 0.5, avgA: 0.4, count: 0, days: [] };
  const avgV = valid.reduce((s, r) => s + r.valence, 0) / count;
  const avgA = valid.reduce((s, r) => s + r.arousal, 0) / count;
  // 按日聚合愉悦度均值
  const byDay = new Map<string, { sum: number; n: number }>();
  for (const r of valid) {
    if (!r.created_at) continue;
    const d = r.created_at.slice(0, 10);
    const cur = byDay.get(d) || { sum: 0, n: 0 };
    cur.sum += r.valence; cur.n += 1; byDay.set(d, cur);
  }
  const days = [...byDay.entries()].map(([date, x]) => ({ date, v: x.sum / x.n })).sort((a, b) => a.date.localeCompare(b.date));
  return { avgV, avgA, count, days };
}
