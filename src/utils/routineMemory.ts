export interface RoutineMemoryFact {
  category: 'fact';
  content: string;
  importance: number;
}

const SELF_RE = /(?:我|俺|本人|咱)(?:的)?/;
// 排除“一起/想起来/收起来/对不起”等常见非作息“起”字，以及“睡不着”等当场状态词。
const ROUTINE_ACTION_RE = /(?:起床|早起|晚起|(?:[0-9零一二两三四五六七八九十][点时](?:半|[0-5]?[0-9]分?)?)\s*起(?![来一源因步哄])|(?<![想记收拿捡站爬坐抬抱提说谈对看买经受担负算掀建立])醒来|睡觉|睡下|入睡|上床|熬夜|午睡|(?:[0-9零一二两三四五六七八九十][点时](?:半|[0-5]?[0-9]分?)?|每天|每日|平时|通常|一般|经常|习惯|固定)[^，。！？!?；;\n]{0,6}睡(?![不着意衣袋袍眠曲])|上班|下班|上学|放学|吃?(?:早餐|早饭|午饭|晚饭)|固定吃饭|规律吃饭|(?:每天|每日|平时|通常|一般|经常|早上|中午|晚上|[0-9一二两三四五六七八九十][点时])[^，。！？!?；;\n]{0,4}(?:洗澡|锻炼|运动))/;
// 中文“一点/一时”无时段前缀或“半/钟/分”后缀时多为数量/副词（如“多写一点”“慢一点”“一时半会”），不作时刻。
const CLOCK_RE = /(?:(?:凌晨|清晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|半夜)?\s*(?:[01]?\d|2[0-3])(?:[:：][0-5]\d|[点时](?:半|[0-5]?\d分?)?(?![赞评头心意]))|(?:凌晨|清晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|半夜)\s*一[点时](?:半|钟|[一二两三四五六七八九十]{1,3}分?)?|一[点时](?:半|钟|[一二两三四五六七八九十]{1,3}分)|(?:十[一二]?|[二两三四五六七八九])[点时](?:半|钟|[一二两三四五六七八九十]{1,3}分?)?(?![赞评头]))/;
const RECURRING_RE = /每天|每日|平时|通常|一般|经常|大多|基本上|工作日|周末|固定|作息|习惯/;
const HYPOTHETICAL_RE = /如果|假如|要是|也许|可能会|说不定|想象|比如|举例|几点[睡起]|什么时候[睡起]|你觉得/;

function sentenceHasRoutineFact(sentence: string): boolean {
  if (sentence.length < 4 || !SELF_RE.test(sentence) || !ROUTINE_ACTION_RE.test(sentence)) return false;
  if (HYPOTHETICAL_RE.test(sentence) || /[?？]\s*$/.test(sentence)) return false;
  return CLOCK_RE.test(sentence) || RECURRING_RE.test(sentence);
}

/**
 * 零模型抓取用户明确说出的稳定作息。
 *
 * Claude 订阅角色不会为了每一轮记忆判断额外烧一次额度，所以“我凌晨两点睡”
 * 这类没写“习惯/偏好”的事实过去要等攒批蒸馏。这里仅在“同一句内第一人称 + 真实作息动作 +
 * 明确时刻/频率”同时出现时记一条原话事实，疑问、假设和“一起/多写一点”类日常口语不收。
 */
export function extractRoutineMemoryFact(userText: string): RoutineMemoryFact | null {
  const clean = String(userText || '').replace(/\s+/g, ' ').trim().slice(0, 220);
  if (clean.length < 4 || HYPOTHETICAL_RE.test(clean) || /[?？]\s*$/.test(clean)) return null;
  const sentences = clean.split(/[。！？!?；;\n]+/).map((s) => s.trim()).filter(Boolean);
  if (!sentences.some(sentenceHasRoutineFact)) return null;
  return {
    category: 'fact',
    content: `ta明确说过自己的作息：${clean}`,
    importance: 7,
  };
}
