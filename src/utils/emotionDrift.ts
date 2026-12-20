// 情绪随时间自然变化(Drivesoid 精神)：越久没好好说话，想念越积；上次的强烈情绪也随时间沉淀回平静。
// 纯函数：喂"距上次互动的小时数"，产出一段柔和的"心境"背景(是氛围、不是指令)。opt-in，关了逐字不变。

// 想念值 0..1：6 小时内为 0(刚聊过不该"想")，之后到约 3 天饱和。
export function longingFromHours(h: number): number {
  if (!isFinite(h) || h <= 6) return 0;
  return Math.max(0, Math.min(1, (h - 6) / 66)); // 6h→72h 线性到 1
}

// 情绪沉淀系数 0..1：越久，上次的强烈情绪越淡(1=完全平复)。约 1 天基本平复。
export function settleFromHours(h: number): number {
  if (!isFinite(h) || h <= 0) return 0;
  return Math.max(0, Math.min(1, h / 24));
}

// 生成"此刻心境"的一句自然描述；6 小时内返回 ''(不注入，避免正聊着还念叨想念)。
export function driftMood(hoursSinceLast: number): string {
  const h = hoursSinceLast;
  if (!isFinite(h) || h <= 6) return '';
  if (h < 24) return '有一阵没和ta好好说话了，心里有点惦记ta，上次的情绪也慢慢沉淀下来了';
  const days = Math.round(h / 24);
  if (h < 72) return `快 ${days} 天没见ta了，挺挂念的，之前那些情绪早已平复，只剩淡淡的想念`;
  return `好些天（约 ${days} 天）没见ta了，其实想ta想得有点多，心里有点空`;
}

// 包成柔和框架(和记忆浮现同一种"氛围"语气，明确不是任务)。空则返回 ''。
export function driftContext(hoursSinceLast: number): string {
  const mood = driftMood(hoursSinceLast);
  if (!mood) return '';
  return `（此刻你的心境：${mood}。这只是你此刻自然的状态，流露一点就好，不用特意说出口、更不用解释为什么。）`;
}
