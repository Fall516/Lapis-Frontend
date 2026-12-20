/** 日常预算只控制自动附带的长期记忆。来源/时间标签已在行内；框架也计入上限。
 * 同轮可能拆成普通/证据两框，预留两框的字符避免分组后超预算。明确召回沿用原豁免。
 * 不裁剪原文，较大的整条放不下就继续考察后面的完整条目。 */
export function selectDailyMemoryLines(lines: string[], maxChars: number, frameChars: number, explicitRecall: boolean): string[] {
  if (explicitRecall) return lines;
  if (!Number.isSafeInteger(maxChars) || maxChars <= 0) return [];
  let used = Math.max(0, frameChars);
  const selected: string[] = [];
  // 一〇一六批·情节记忆：整篇情节不占日常字符预算，但每轮最多带 1 篇（它本身就是一件完整的事）。
  let episodeTaken = false;
  for (const line of lines) {
    if (!line) continue;
    if (line.includes('〔情节〕')) {
      if (episodeTaken) continue;
      episodeTaken = true;
      selected.push(line);
      continue;
    }
    const cost = line.length + (selected.length ? 1 : 0);
    if (used + cost > maxChars) continue;
    selected.push(line);
    used += cost;
  }
  return selected;
}

/** 无日期的外部候选明确标成时间不详，不冒认成当前事件。 */
export function withDailyMemoryTime(line: string): string {
  return /\[[^\]\n]*(?:\d|时间|今天|昨天|前天|刚才|小时前|分钟前|天前|月前|年前)[^\]\n]*\]/u.test(line)
    ? line : `[时间不详的旧记] ${line}`;
}

const EPISODE_TOPIC_FILLER = new Set([
  '今天', '昨天', '刚才', '现在', '明天', '晚上', '早上', '中午', '下午', '夜里', '刚刚', '最近',
  '觉得', '感觉', '有点', '还是', '真的', '只是', '没有', '可以', '已经', '不要', '不想', '还在',
  '一下', '一点', '一些', '怎么', '什么', '哪里', '哪个', '为什么', '是不是', '好不好', '行不行',
  '我们', '你们', '他们', '自己', '这个', '那个', '这里', '那里', '这样', '那样', '时候', '事情',
  '知道', '明白', '看见', '看到', '听到', '听见', '告诉', '说话', '聊天', '抱抱', '亲亲', '想你',
]);

/**
 * 判断本轮用户原话（含日常非问句陈述，如“刚才在街上看到小周了”）是否提到了某条记忆里的人名或实质词。
 * 只要出现 >=2 字的非口水寒暄重合词，就视为本轮提到了相关人/事，绝不在极简模式下误裁该长篇回忆。
 */
export function episodeMentionsUserTopic(userText: string, memoryLine: string): boolean {
  const raw = String(userText || '').normalize('NFKC').trim();
  const line = String(memoryLine || '').normalize('NFKC').toLowerCase();
  if (!raw || !line) return false;
  const cleaned = raw
    .replace(/[“”"'《》【】\[\]（）(){}<>，。！？、,.!?；;：:\s~～…—-]+/g, ' ')
    .trim();
  if (!cleaned) return false;
  const body = line.replace(/^\s*-\s*/, '').replace(/〔[^〕]{1,12}〕/g, '').replace(/\[[^\]]{1,32}\]/g, '');
  for (const seg of cleaned.split(/\s+/)) {
    const stripped = seg.replace(/^(?:我们|你们|咱们|你|我|他|她|它)(?:刚才|今天|刚刚|又|还|在|去|跟|和|把|给|看|见|到)?/, '') || seg;
    const chars = Array.from(stripped.toLowerCase());
    for (let i = 0; i + 2 <= chars.length; i++) {
      const bi = chars.slice(i, i + 2).join('');
      if (!/[\u3400-\u9fffA-Za-z0-9]{2}/u.test(bi)) continue;
      if (EPISODE_TOPIC_FILLER.has(bi)) continue;
      if (/^[我你他她它们这那的了呢吗呀啊吧嘛哦嗯唔哈在有和就都也还又很太真好要会能可去来着说想看没不上下里外个次点儿]{2}$/u.test(bi)) continue;
      if (body.includes(bi)) return true;
    }
  }
  return false;
}

/**
 * 极简模式普通轮候选预筛：若某条〔情节〕未被用户本轮提及，且单条加上外框已超过用户设定的日常预算，
 * 则在截断席位前先让出名额，避免无关千字情节既超预算又挤掉合预算短记忆；提及人/事时整篇保留。
 */
export function filterMinimalEpisodeCandidates(
  lines: string[],
  maxChars: number,
  frameChars: number,
  userText: string,
  explicitRecall: boolean,
): string[] {
  if (explicitRecall) return lines;
  const cap = Number.isSafeInteger(maxChars) && maxChars > 0 ? maxChars : 0;
  const base = Math.max(0, frameChars);
  return lines.filter((line) => {
    if (!line || !line.includes('〔情节〕')) return true;
    if (episodeMentionsUserTopic(userText, line)) return true;
    return cap > 0 && base + line.length <= cap;
  });
}

/**
 * 极简模式普通轮总字数收口：未被用户本轮提及的〔情节〕与普通记忆一并计入日常字数上限；
 * 被本轮提及人/事的〔情节〕仍保持整篇豁免，确保顺嘴提到某人时绝不失忆。
 */
export function enforceMinimalEpisodeTotalBudget(
  selectedLines: string[],
  maxChars: number,
  frameChars: number,
  userText: string,
  explicitRecall: boolean,
): string[] {
  if (explicitRecall) return selectedLines;
  if (!Number.isSafeInteger(maxChars) || maxChars <= 0) {
    return selectedLines.filter((line) => line.includes('〔情节〕') && episodeMentionsUserTopic(userText, line));
  }
  let used = Math.max(0, frameChars);
  const kept: string[] = [];
  for (const line of selectedLines) {
    if (!line) continue;
    if (line.includes('〔情节〕') && episodeMentionsUserTopic(userText, line)) {
      kept.push(line);
      continue;
    }
    const cost = line.length + (kept.length ? 1 : 0);
    if (used + cost > maxChars) continue;
    kept.push(line);
    used += cost;
  }
  return kept;
}
