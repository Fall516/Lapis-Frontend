// 第三一〇批·无新语义跟话：只认非常窄的白名单，避免按“字数短”误伤胃疼/下雨等真实新信息。
// 返回 true 仅表示：续用型Claude session已经有上一话题的记忆，本轮不必再换一批动态召回；
// 用户原话仍逐字发送，角色看到的对话与回复自由度不变。
import { archiveRecallTerms, isExplicitMemoryRecallRequest } from './memoryArchiveRecall.ts';
import { spokenTextOfUserVoiceLine } from '../../shared/userVoiceLine.mjs';

const CONTINUATION_WORDS = new Set([
  '嗯', '嗯嗯', '嗯哼', '唔', '哦', '噢', '好', '好呀', '好的', '好吧', '行', '可以',
  '继续', '继续说', '你继续', '接着', '接着说', '说下去', '然后呢', '后来呢', '还有呢',
  '再说点', '再说说', '没说完', '说完了吗', '发完了吗',
  // 四八九批：自然跟话不能只认词典里的最短写法。下面仍是完整匹配，不按“短句”泛化，
  // 所以“我在北京”“我听着外面下雨”“继续修额度”这类带新事实/新任务的消息照常检索。
  '我在', '我在呢', '在呢', '嗯我在', '嗯嗯我在',
  '我听着', '我听着呢', '我在听', '我在听呢', '听着呢',
  '你继续说', '你继续吧', '你接着说', '你接着说吧', '继续说吧', '接着说吧', '请继续',
  '嗯你继续', '嗯你继续说', '嗯继续', '嗯继续说',
  // 常见的自然组合承接：仍要求整句匹配，避免把带新事实的短句误判成跟话。
  '好你继续说', '好你继续吧', '我在听你接着说', '我在听你接着说吧',
]);

const VAGUE_MEMORY_REFERENCE_RE = /^(?:他|她|它|ta|这个|那个|这件事|那件事|这个人|那个人)(?:呢|是谁|怎么(?:样|了)?|怎样(?:了)?|如何(?:了)?|后来呢|现在呢|还好吗)?[\s，。！？!?…~～、,.·]*$/i;

export function isMemoryContinuation(text: string): boolean {
  // 1110：用户语音条「[我的语音 N秒｜…]」头只给角色听语气，承接判断只看转写（与桥接同一 shared 函数）。
  const raw = spokenTextOfUserVoiceLine(String(text || '')).trim();
  if (!raw) return true;
  // 空发送按钮生成的隐藏系统续写，不是用户提供了新话题。
  if (raw.startsWith('（这不是ta发来的新消息')) return true;
  const compact = raw.toLowerCase().replace(/[\s，。！？!?…~～、,.·]+/g, '');
  if (!compact) return true;
  return CONTINUATION_WORDS.has(compact);
}

/**
 * 短句自己是否已经带了足够明确的记忆话题。
 *
 * “海港书店呢？”没有“记得/想起”等框架词，但显然已经给出完整专名；这时再把最近两句
 * 拼进检索词，会让上一话题的长词抢掉专名。真正的“继续/然后呢/我听着”仍由
 * isMemoryContinuation 判为无新话题，继续借最近语境。
 */
export function memoryQueryHasOwnTopic(text: string): boolean {
  const value = String(text || '').trim();
  if (!value || isMemoryContinuation(value) || VAGUE_MEMORY_REFERENCE_RE.test(value)) return false;
  return archiveRecallTerms(value).some((term) => Array.from(term).length >= 2);
}

/** 只组装检索查询，不改用户原话。明确专名/事情独立检索，代词与自然跟话才借最近语境。 */
export function composeMemoryRecallQuery(text: string, recentTail?: string): string {
  const value = String(text || '').trim();
  if (!value) return value;
  const needsContext = !memoryQueryHasOwnTopic(value)
    && (Array.from(value).length < 24 || /(那|这)(件|个|事|样|地方)|上次|刚才|之前说|后来呢|继续/.test(value));
  return needsContext && String(recentTail || '').trim()
    ? `${recentTail}\n${value}`.slice(0, 600)
    : value;
}

/**
 * 空发送的可见正文仍保持为空，但如果上一条用户消息是在点名追问旧事，记忆检索必须继承那一问。
 * 普通“继续/嗯/好”和普通上一句话仍返回当前空串，继续复用官方会话缓存，不额外换一批记忆。
 */
export function resolveContinuationRecallText(currentText: string, previousUserText: string): string {
  // 1110：当前句与上一句若是用户语音条，召回只看转写；纯文字原样返回（spokenTextOfUserVoiceLine 对其恒等）。
  const spoken = spokenTextOfUserVoiceLine(currentText);
  const current = spoken.trim();
  if (current) return spoken;
  const previous = spokenTextOfUserVoiceLine(String(previousUserText || '')).trim();
  return isExplicitMemoryRecallRequest(previous) ? previous : spoken;
}
