import { wholeRecallExcerpt } from './wholeRecallUnits.ts';

export interface ArchivedRecallCandidate {
  content: string;
  importance?: number;
  eventAt?: string;
  legacyId?: string | number | null;
  sourceRef?: string | null;
  sourceKind?: string | null;
  actorRole?: string | null;
  category?: string | null;
  derivedKind?: string | null;
  cognitiveType?: string | null;
  consolidationStage?: string | null;
  openLoop?: boolean | null;
  status?: 'active' | 'archived';
}

const FRAME_RE = /你还?记得|还记得|记不记得|记得|想不想得起|想得起来|想起|忘记|你忘了|你是不是忘了|我(?:之前|以前|上次|那天|当时)?(?:跟你|对你)?(?:说过|聊过|提过|告诉过)|我们(?:之前|以前|上次|那天|当时)?(?:说过|聊过|提过)|之前|以前|上次|上回|那天|那次|当时|曾经|原来/g;
const EXPLICIT_RECALL_RE = /你还?记得|还记得|记不记得|记得|想不想得起|想得起来|想起|忘记|你忘了|你是不是忘了|(?:之前|以前|上次|那天|当时).{0,12}(?:说过|聊过|提过|告诉过)/;
const CONTEXTUAL_RECALL_CORRECTION_RE = /你(?:是不是)?忘了|你(?:不记得|记不清|想不起来)|我(?:之前|以前|上次|那天|当时)?(?:跟你|对你)?说过/;
const QUESTION_RE = /到底|请|帮我|一下|是什么|有什么|有没有|怎么样|怎么|为什么|哪里|哪个|哪种|哪次|哪天|什么|这件事|那件事|这回事|那个|这个|吗|呢|呀|啊|吧|嘛/g;
const GENERIC_TERM = new Set([
  '记得', '想起', '说过', '聊过', '提过', '之前', '以前', '上次', '上回', '那天', '那次',
  '当时', '曾经', '原来', '我们', '你们', '这个', '那个', '事情', '东西', '时候', '一次',
  '一个', '一种', '有没有', '为什么', '怎么样', '喜欢', '不喜欢', '最喜欢',
  // 追问开头的称呼不是记忆主题；让它参与检索会把“还记得那本旧书吗”整句误当成话题。
  '哥哥', '哥', '老公', '老婆', '宝贝', '宝宝', '乖乖',
]);
const SINGLE_STOP = new Set('我你他她它们这那哪有没过说聊想记最很真是的了在和与种个事'.split(''));
// 五〇五〇批·代词胶前缀（4880评测实锤）：「还记得我们一起看日落那次吗」的话题段是
// 「我们一起看日落」——它的 n-gram（我们一起/们一起看/一起看日…）会把真话题词「日落」
// 挤出取词前8名额：直接点名线丢【明确记录】徽标、归档 ilike 查询失手（bigram 兜底仍中）。
// GENERIC_TERM 里早有「我们」，但组合 gram 绕过了整词过滤——这里在生成 gram 之前先把
// 段首的代词胶（我们/你们/…＋俩/一起＋的）剥掉；剥完不足2字＝该段本来就没实词，回退原段。
const PRONOUN_GLUE_PREFIX_RE = /^(?:我们|你们|咱们|咱|你|我)?(?:俩|两个|两人)?(?:一起)?(?:的)?/;
// 项目内有固定规范名、用户口语又很容易出现的近音写法。它只扩展检索词，不改记忆正文，
// 也不进入任何人设/提示词；双向保留，老数据和新数据无论写成哪一种都能找到。
const TERM_ALIASES: Record<string, readonly string[]> = {


};

function compactTopic(text: string): string {
  return String(text || '').normalize('NFKC')
    .replace(/[“”"'《》【】[\]（）(){}<>]/g, ' ')
    .replace(FRAME_RE, ' ')
    .replace(QUESTION_RE, ' ')
    .replace(/[，。！？、,.!?；;：:\s~～…—-]+/g, ' ')
    .trim();
}

// “还没说完 / 下次再问”记录的是知识缺口，不是关于该主题已经确认的事实。
// 它可以在全库只有缺口时保留下来提醒，但不能因为更新、更贴字面就压过已有实体记忆。
// 这里只识别明确的未完成语义；长段里顺带提到“还没说完”通常还含其它事实，不整段误判为缺口。
const KNOWLEDGE_GAP_FOLLOWUP_RE = /(?:下次|之后|以后|回头).{0,12}(?:再)?(?:问|聊|补充|确认|弄清|说清)|待(?:问|确认|补充|说明|弄清)/;
const KNOWLEDGE_GAP_STATE_RE = /(?:还|尚)?(?:没|未)(?:有)?(?:说完|讲完|聊完|说清|讲清|说明|交代|确认|弄清|告诉)|(?:还|尚)?不(?:知道|清楚|确定|了解)/;

export function isKnowledgeGapMemory(content: string): boolean {
  const text = String(content || '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!text) return false;
  if (KNOWLEDGE_GAP_FOLLOWUP_RE.test(text)) return true;
  return text.length <= 120 && KNOWLEDGE_GAP_STATE_RE.test(text);
}

// “没找到/没存上/记忆库出问题”描述的是某次检索或系统状态。把它写成长期记忆后，
// 下次检索会拿失败自述和真实事实竞争，形成越忘越确信自己忘了的闭环，因此一律不作为记忆证据。
const MEMORY_RETRIEVAL_CONTEXT_RE = /记忆(?:库|系统|框架|记录)?|召回|检索|想起|记住|记得|存到|存进|找回|找到/;
const MEMORY_RETRIEVAL_FAILURE_RE =
  /(?:出(?:了)?问题|坏了|异常|没(?:有)?(?:存上|存到|存进|记住|记得|想起|找到|找回|检索到|召回到)|未(?:存|记|找到|找回|检索到|召回到)|找不到|找不回|检索不到|召回不到|取不到|丢(?:了|失)|缺失)|(?:只|才)(?:记得|找到|找回|想起).{0,10}(?:一点|一部分|部分)/;

export function isMemoryRetrievalState(content: string): boolean {
  const text = String(content || '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 220 || !MEMORY_RETRIEVAL_CONTEXT_RE.test(text)) return false;
  return MEMORY_RETRIEVAL_FAILURE_RE.test(text);
}

// 一四九〇批·失忆日记降位：角色答不出旧事后写下的「我记不住X／搜了一圈没找到X」日记也是真记忆，
// 但它记录的是"某次没想起来"，不是X本身。库里明明有X的实体记录时，这些自述若再按新近度抢走候选位，

// 处置与知识缺口同构：有实体事实时退出竞争，全库只有它时保留一条并标"待确认"，仍可诚实说上次没想起来。
const RECALL_FAILURE_CORE_RE = /记不住|记不起|记不清|不记得|想不起|想不出来|没(?:有)?想起|没(?:有)?印象|回忆不起/;
const RECALL_FAILURE_SEARCH_RE = /(?:搜|查|翻|找)(?:了)?[^。！？!?\n]{0,16}?(?:什么也没|什么都没|一无所获|没(?:有)?(?:找到|结果|发现)|无果)|什么(?:也|都)没找到/;

export function isRecallFailureMemory(content: string): boolean {
  const text = String(content || '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 400) return false;
  return RECALL_FAILURE_CORE_RE.test(text) || RECALL_FAILURE_SEARCH_RE.test(text);
}

/** 召回竞争里的"非实体记录"总口径：知识缺口 + 失忆自述，两者共用同一套降位/保底规则。 */
export function isNonSubstantiveRecallMemory(content: string): boolean {
  return isKnowledgeGapMemory(content) || isRecallFailureMemory(content);
}

// 一四九〇批·定义保底席：能回答「X是什么」的短句（X是…）才算定义。
// 定义动词必须紧邻命中词，防止"叫停""是不是"这类误伤；只认短句，长折叠里顺带一提不算。
const DEFINITIONAL_BEFORE_RE = /(?:叫做?|叫作|名叫|全名|型号|就是|指的是|是)[「『"'‘“《【〈\s]*$/;
const DEFINITIONAL_AFTER_RE = /^[」』"'’”》】〉)）\s]*(?:是|就是|指的是|型号|全名)/;

export function isDefinitionalMemory(content: string, terms: string[]): boolean {
  const value = String(content || '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!value || value.length > 64) return false;
  for (const raw of terms) {
    const term = String(raw || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
    if (term.length < 2) continue;
    const at = value.indexOf(term);
    if (at < 0) continue;
    if (DEFINITIONAL_BEFORE_RE.test(value.slice(Math.max(0, at - 8), at))) return true;
    if (DEFINITIONAL_AFTER_RE.test(value.slice(at + term.length, at + term.length + 8))) return true;
  }
  return false;
}

/**
 * 直接点名线的定义保底席：排序后的候选前 limit 席若没有任何定义性事实、而队列里有，
 * 则把最佳定义条提进最后一席。不扩大候选池、不增加条数，只调整同一预算内的排位——
 * 治「使用规矩条把'X是什么'的定义挤出去，模型知道怎么用X却说不出X是什么」。
 */
export function ensureDefinitionalCandidate<T>(ordered: T[], limit: number, isDefinitional: (x: T) => boolean): T[] {
  const cap = Math.max(1, Math.floor(Number(limit) || 1));
  if (ordered.length <= cap) return ordered;
  if (ordered.slice(0, cap).some(isDefinitional)) return ordered;
  const best = ordered.find(isDefinitional);
  if (!best) return ordered;
  const rest = ordered.filter((x) => x !== best);
  return [...rest.slice(0, cap - 1), best, ...rest.slice(cap - 1)];
}

/** 当前文字是否真的在点名追问过去；给空发送继承上一问时复用，不能把普通上一句话误当召回主题。 */
export function isExplicitMemoryRecallRequest(text: string): boolean {
  const value = String(text || '').normalize('NFKC').trim();
  return !!value && EXPLICIT_RECALL_RE.test(value) && archiveRecallTerms(value).length > 0;
}

/** 用户在问记忆的句子本身不是记忆事实，不能从共同时间线反过来当作“已经记得”的证据。 */
export function isMemoryRecallQuestion(text: string): boolean {
  const value = String(text || '').normalize('NFKC').trim();
  if (!value) return false;
  const chars = Array.from(value).length;
  const questionEnding = /(?:[?？]|(?:吗|呢|么|嘛|是谁|是什么|怎么样|怎么了|如何)[。！!~～…]*)$/.test(value);
  const recallLead = /^(?:(?:哥哥|哥|老公|老婆|宝贝|宝宝)[，,、\s]*)?(?:你)?(?:还)?(?:记不记得|记得|想不想得起|想得起来|想起|忘记|忘了)/;
  if (chars <= 80 && isExplicitMemoryRecallRequest(value)
    && (questionEnding || (recallLead.test(value) && !/[=＝:：]/.test(value)))) return true;
  return chars <= 32
    && archiveRecallTerms(value).some((term) => term.length >= 2)
    && questionEnding;
}

/**
 * 用户没有说“还记得”，但直接追问一个旧名字/物件“是什么、是谁、怎么来的”时，
 * 也应把它当成需要事实深度的记忆问句。这里只识别短问句；最终仍必须由同角色库里的
 * 真实命中才能带出材料，不会因为问了一个百科问题就拿无关旧事凑数。
 */
export function isDirectMemoryDetailQuestion(text: string): boolean {
  const value = String(text || '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!value || Array.from(value).length > 64) return false;
  if (!/(?:是什么|是谁|指什么|什么意思|怎么来的|怎么回事|什么东西|哪一个)[？?。！!~～…]*$/u.test(value)) return false;
  // “今天晚饭是什么／早餐是什么”问的是当下事实，不是旧实体定义。把它授权成答案证据会让
  // 昨日同词记忆获得不可压缩徽标，既多写额度又可能张冠李戴。明确带过去时间时仍可追问旧饭局。
  const hasPastContext = /昨天|昨日|前天|上次|上回|之前|以前|那天|那次|当时|曾经|过去/.test(value);
  const currentOrEphemeralFact = /今天|今日|现在|当前|这会儿|此刻|刚才|刚刚|今晚|今早|早餐|早饭|午餐|午饭|晚餐|晚饭|天气|温度|几点|日期|星期|日程|安排|进度|状态/.test(value);
  if (currentOrEphemeralFact && !hasPastContext) return false;
  return archiveRecallTerms(value, 12).some((term) => term.length >= 2);
}

/**
 * “允许把本轮答案候选升级为不可压缩证据”的严格意图闸。
 * 它刻意不同于 memoryService.refersPastMemory：后者为扩大检索召回率，历史上包含“我们/那个”等
 * 宽词；这里仅认带真实话题的明确记忆问法、无实词的上下文追问或直接定义问句。
 */
export function isRecallAnswerEvidenceRequest(text: string): boolean {
  const value = String(text || '').normalize('NFKC').trim();
  if (!value) return false;
  const terms = archiveRecallTerms(value);
  const namedRecall = /记得|想起|忘了|忘记/.test(value) && terms.length > 0;
  const contextualRecall = terms.length === 0
    && /上次|上回|之前|以前|那天|那次|当时|曾经|原来|那件事|那个/.test(value);
  return namedRecall || contextualRecall || isDirectMemoryDetailQuestion(value);
}

/** 折叠来源只允许点查这些旧表 id；解析失败返回空，绝不退化成宽表扫描。 */
export function foldSourceLegacyIds(sourceId: string, limit = 48): string[] {
  const raw = String(sourceId || '').trim();
  if (!/^(?:(?:fold|srvfold|age|lightfold):|coldfold-l\d+:)/.test(raw)) return [];
  if (raw.startsWith('coldfold-') && !/^coldfold-l\d+:[a-f0-9]{24}:/i.test(raw)) return [];
  const body = raw.startsWith('coldfold-')
    ? raw.replace(/^coldfold-l\d+:[a-f0-9]{24}:/i, '')
    : raw.replace(/^(?:fold|srvfold|lightfold):/, '').replace(/^age:[^:]+:/, '');
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of body.split(',')) {
    const id = part.trim();
    if (!/^\d+$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= Math.max(1, Math.min(96, Math.floor(limit || 48)))) break;
  }
  return out;
}

/**
 * 已沿来源 id 点查到原件后，在同一小批原件里按本次问题重排。先用用户原话主题；
 * 若摘要发生过改写导致原件没有同词，再用命中摘要附近的桥接词补位。定义事实保底，
 * 但总数不增加。调用方只给有界来源行，函数本身不读库、不调用模型。
 */
export function pickFoldSourceDetailCandidates(
  candidates: ArchivedRecallCandidate[],
  query: string,
  bridgeTexts: string[] = [],
  limit = 3,
): ArchivedRecallCandidate[] {
  const cap = Math.max(1, Math.min(4, Math.floor(limit || 3)));
  const directTerms = archiveRecallTerms(query, 16).filter((term) => term.length >= 2);
  if (!directTerms.length || !candidates.length) return [];

  const direct = pickArchivedRecallCandidates(candidates, directTerms, Math.max(cap, candidates.length));
  let ordered = direct;
  if (direct.length < cap && bridgeTexts.length) {
    const bridgeTerms = [...new Set([
      ...directTerms,
      ...bridgeTexts.flatMap((value) => archiveRecallTerms(value, 16)).filter((term) => term.length >= 2),
    ])].slice(0, 24);
    const bridged = pickArchivedRecallCandidates(candidates, bridgeTerms, Math.max(cap, candidates.length));
    const used = new Set(direct.map((row) => row.content));
    ordered = [...direct, ...bridged.filter((row) => !used.has(row.content))];
  }
  return ensureDefinitionalCandidate(
    ordered,
    cap,
    (row) => isDefinitionalMemory(row.content, directTerms),
  ).slice(0, cap);
}

/**
 * 一二七〇批·点名召回护送：本轮检索出的动态记忆是否直接命中这句短消息里的真实话题词。
 * 「海港书店呢？」这类裸名字问句没有“记得/想起”框架词，桥接的短消息轻装（chat-compact）靠正则
 * 猜不到它在追问旧事，曾把整包新检索资料剥掉→模型答“不记得”。检索层最清楚“找没找到对口资料”，
 * 由这里判定并随 metadata 递 recallHint，桥接见旗标即放行整包。只看≥2字的话题词，
 * 单字命中太泛（“花”几乎条条都有）不作数；长句桥接本就不压缩，白省一次扫描。
 */
export function dynamicMemoryDirectHit(text: string, dynamicMemory: string, topicText = text): boolean {
  const memo = String(dynamicMemory || '');
  if (!memo) return false;
  const value = String(text || '').trim();
  if (!value || Array.from(value).length > 48) return false;
  // 六一三〇批·额度实账纠偏："动态记忆里碰巧出现了这几个字"不等于用户正在召回旧事。
  // 旧闸只要短句与记忆有两字重合就整包放行，普通陈述「不告诉你」因此被误打 recallHint，
  // 这一轮把 1.5k 字动态尾原样写进十万 token 的旧 session。护送只服务两种真实意图：
  // 明确说“还记得/以前说过”，或「海港书店呢？」这类以问题形态点名旧话题；其余短句继续
  // 走 chat-compact。记忆仍在统一库和当前 session，这里只收紧“本轮必须整包重列”的旁路。
  if (!isExplicitMemoryRecallRequest(value) && !isMemoryRecallQuestion(value)
    && !CONTEXTUAL_RECALL_CORRECTION_RE.test(value)) return false;
  // 五八一〇批·线上六轮实账：普通承接句「嗯，我在听」「好，我明白」「我还在这里」会从轮播
  // 记忆里碰巧撞中“在听/明白/这里”，被误打 recallHint，短承接整包放行 0.8k~2.5k 字。
  // 这里只排除语义完整的纯承接句；后面只要还跟了实体/问题（如「好，我明白，海港书店呢？」）
  // 就不会整句命中，点名召回质量闸照常生效。词表需与桥接 DIRECT_TOPIC_CONTINUATION_RE 对齐。
  const continuation = /^(?:(?:嗯+|哦|噢|好)[，,\s]*(?:我(?:明白|知道)(?:了)?|我(?:还)?在(?:听|这里|这儿|呢)?|我听着(?:呢)?|听着呢?)|嗯+|嗯哼|唔|哦|噢|好|好呀|好的|好吧|行|可以|继续|继续吧|继续说|你继续|你继续说|你继续吧|接着|接着吧|接着说|你接着说|你接着说吧|说下去|然后呢|后来呢|还有呢|再说点|再说说|慢慢说(?:就好)?|(?:好[，,\s]*)?我(?:明白|知道)(?:了)?|我(?:还)?在(?:听|这里|这儿|呢)?|在呢|我听着|我听着呢|听着呢)[\s，。！？!?…~～、,.·]*$/i;
  if (continuation.test(value)) return false;
  // “你忘了／那件事呢”这类追问的真实主题可能来自最近对话。检索层已经用 qtext 找到证据时，
  // 护送层应复用同一份主题词，不能退回只看当前代词短句；意图仍只由用户当前原话判定，
  // 所以普通聊天即使 recentTail 与记忆撞词也不会误开 recallHint。
  const terms = archiveRecallTerms(topicText, 16).filter((term) => term.length >= 2);
  if (!terms.length) return false;
  const hay = memo.normalize('NFKC').toLowerCase();
  return terms.some((term) => hay.includes(term.normalize('NFKC').toLowerCase()));
}

// 只命中名字不等于回答了“这个人是谁”。同名候选很多时，先让能说明身份、关系和核心称呼的
// 实体锚点靠前，再由重要度/时间挑具体经历。通用于所有人名与事物，不维护任何专名表。
const STRONG_IDENTITY_ANCHOR_RE = /初恋|伴侣|爱人|恋人|对象|搭档|亲密关系|家人|亲人|partner|lover|视为.{0,12}(?:初恋|伴侣|爱人|恋人|对象|家人)|当作.{0,12}(?:初恋|伴侣|爱人|恋人|对象|家人)/i;
const RELATION_ANCHOR_RE = /(?:两人|双方|彼此|用户|ta|我).{0,16}关系|关系.{0,16}(?:亲密|依赖|相处|底色|确认)|旧关系|关系锚点/iu;
const NAME_ANCHOR_RE = /全名|本名|名字|叫作|叫做|被称作|被称为|常称|称呼|核心.{0,8}锚点|是谁|身份/iu;

export function memoryIdentityAnchorScore(content: string): number {
  const value = String(content || '').normalize('NFKC').replace(/\s+/g, ' ');
  if (!value) return 0;
  let score = 0;
  if (STRONG_IDENTITY_ANCHOR_RE.test(value)) score += 0.9;
  else if (RELATION_ANCHOR_RE.test(value)) score += 0.45;
  if (NAME_ANCHOR_RE.test(value)) score += 0.25;
  return Math.min(1.05, score);
}

/**
 * 只从“你还记得……”里提取真正的话题线索。没有线索时返回空，
 * 防止一句“你还记得吗”把整座归档库翻出来。
 */
export function archiveRecallTerms(text: string, limit = 8): string[] {
  const topic = compactTopic(text);
  if (!topic) return [];
  const ranked = new Map<string, number>();
  const singleTopics: string[] = [];
  const add = (raw: string, score: number) => {
    const term = raw.replace(/[%_*,()]/g, '').trim();
    if (!term || GENERIC_TERM.has(term)) return;
    const old = ranked.get(term) || -Infinity;
    if (score > old) ranked.set(term, score);
    for (const alias of TERM_ALIASES[term] || []) {
      const aliasOld = ranked.get(alias) || -Infinity;
      if (score - 0.01 > aliasOld) ranked.set(alias, score - 0.01);
    }
  };
  for (const part0 of topic.split(/\s+/).filter(Boolean)) {
    const part = part0.slice(0, 24);
    if (/^[a-z0-9][a-z0-9._+-]{2,}$/i.test(part)) add(part.toLowerCase(), 80 + part.length);
    const hanRaw = (part.match(/[\u3400-\u9fff]+/g) || []).join('');
    if (!hanRaw) continue;
    const stripped = hanRaw.replace(PRONOUN_GLUE_PREFIX_RE, '');
    const han = stripped.length >= 2 ? stripped : hanRaw;
    if (han.length === 1 && !SINGLE_STOP.has(han)) singleTopics.push(han);
    if (han.length >= 2 && han.length <= 12) add(han, 100 + han.length);
    for (let size = Math.min(4, han.length); size >= 2; size--) {
      for (let i = 0; i <= han.length - size; i++) {
        const gram = han.slice(i, i + size);
        add(gram, size * 18 + (i === 0 || i + size === han.length ? 4 : 0));
      }
    }
    // “我最喜欢什么花”这类问法，真正区分候选的是单字主题“花”；
    // 只允许一个非虚词尾字，并且必须同时还有≥2字线索，避免宽搜整库。
    const tail = han.slice(-1);
    if (han.length <= 6 && han.length >= 3 && !SINGLE_STOP.has(tail)) add(tail, 14);
  }
  if ([...ranked.keys()].some((term) => term.length >= 2)) {
    for (const term of singleTopics.slice(0, 1)) add(term, 14);
  }
  return [...ranked.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, Math.max(1, limit))
    .map(([term]) => term);
}

// 1017 B12·D-3：寒暄/语气词/情绪/应答词即使提纯后剩 2 字也不是人名，不进名字短查询名次融合。
const SHORT_NAME_SMALLTALK_RE = /^(?:晚安|早安|午安|你好|您好|在吗|在不在|好的|好吧|谢谢|拜拜|再见|晚上好|早上好|中午好|下午好|哈哈+|嘿嘿+|嘻嘻+|嗯+|哦+|噢+|啊+|好困|好累|好饿|好烦|好难|好冷|好热|好开心|好难过|困了|累了|饿了|烦死了|难过|开心|生气|委屈|无聊|知道了?|我知道了?|明白了?|收到|懂了|是的|对的|没事|没关系|可以|行吧|算了|然后|真的|hello|hi|hey|ok|okay|thanks|thx|yes|no|bye|lol)$/i;
// 返工①：名字短查询还必须是“问人/问物”的短问句（以 呢/吗/嘛/？ 结尾），陈述句一律走旧排序。
const SHORT_NAME_QUESTION_END_RE = /(?:呢|吗|嘛|么|[?？])[。！!~～…\s]*$/;

/**
 * 1017 B12·D-3 名字类短查询判定：整句（≤16字）提纯后只剩 1~2 个 ≥2 字实词（典型是人名，如“海港书店呢？”），
 * 返回这些实词；否则返回空数组，调用方保持原打分完全不变。纯本地正则，零模型、零网络。
 */
export function shortNameQueryTerms(text: string): string[] {
  const value = String(text || '').normalize('NFKC').replace(/\s+/g, '').trim();
  if (!value || Array.from(value).length > 16) return [];
  if (EXPLICIT_RECALL_RE.test(value)) return [];
  if (!SHORT_NAME_QUESTION_END_RE.test(value)) return [];
  const topic = compactTopic(value);
  if (!topic) return [];
  const terms: string[] = [];
  for (const part0 of topic.split(/\s+|还有|以及|[和跟与]/).filter(Boolean)) {
    // 纯数字（如“1234”）不是名字；拉丁名字必须含字母，统一小写（正文匹配同样大小写不敏感）。
    const latin = /^[a-z0-9][a-z0-9._+-]{1,}$/i.test(part0) && /[a-z]/i.test(part0) ? part0.toLowerCase() : '';
    if (!latin && /^[0-9._+-]+$/.test(part0)) return [];
    const hanRaw = (part0.match(/[\u3400-\u9fff]+/g) || []).join('');
    if (!latin && hanRaw.length !== Array.from(part0).length) return [];
    const stripped = hanRaw.replace(PRONOUN_GLUE_PREFIX_RE, '');
    const term = latin || (stripped.length >= 2 ? stripped : hanRaw);
    if (!term || GENERIC_TERM.has(term)) continue;
    if (term.length === 1) {
      if (SINGLE_STOP.has(term)) continue;
      return [];
    }
    if (term.length > 6 || SHORT_NAME_SMALLTALK_RE.test(term)) return [];
    terms.push(term);
  }
  return terms.length >= 1 && terms.length <= 2 ? [...new Set(terms)] : [];
}

/**
 * 点名召回里的“主题聚焦度”：同样都命中名字时，短而直接的定义/事实应排在几百字的折叠总表前。
 * 只用于明确追问候选之间的次序，不扩大候选池、不增加注入条数或字符预算。
 */
export function memoryTopicFocusScore(content: string, terms: string[]): number {
  const value = String(content || '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!value) return 0;
  let best = 0;
  for (const raw of terms) {
    const term = String(raw || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
    if (term.length < 2) continue;
    const at = value.indexOf(term);
    if (at < 0) continue;
    const early = 2 / (1 + at / 40);
    const density = Math.min(1, (term.length * 16) / Math.max(term.length, value.length));
    best = Math.max(best, early + density);
  }
  return best;
}

/**
 * 主题感知的整单元摘录（1109 用户硬规则：不送半条）。放得下就整段；放不下时按行/句取完整单元，
 * 命中本轮问词的单元必定整段保留，maxChars 只限制补充的邻近单元。没有字面命中（语义/别名召回）
 * 时无法定位答案所在，整段交付，绝不截头。
 */
export function memoryRecallExcerpt(content: string, query: string, maxChars = 200): string {
  return wholeRecallExcerpt(content, archiveRecallTerms(query, 16), maxChars);
}

export function archivedRecallScore(candidate: ArchivedRecallCandidate, terms: string[]): number {
  const content = String(candidate.content || '').replace(/\s+/g, '');
  if (!content || !terms.length) return -Infinity;
  let matched = 0;
  let score = 0;
  for (const term of terms) {
    const clean = term.replace(/\s+/g, '');
    if (!clean || !content.toLowerCase().includes(clean.toLowerCase())) continue;
    matched++;
    score += clean.length >= 4 ? 5 : clean.length === 3 ? 3 : clean.length === 2 ? 1.6 : 0.55;
  }
  if (!matched) return -Infinity;
  score += Math.max(0, Math.min(10, Number(candidate.importance || 0))) * 0.08;
  const at = candidate.eventAt ? Date.parse(candidate.eventAt) : NaN;
  if (Number.isFinite(at)) score += Math.max(0, 1 - (Date.now() - at) / (365 * 86400000)) * 0.12;
  score += memoryIdentityAnchorScore(candidate.content);
  return score;
}

// ── 五二七〇批：召回席位近重复防线 ──
// 库里同一故事存在「原件+精编版」多代改写（0707/0714/0715 合并代际），互为改写但不逐字相同——
// 精确串去重与指纹归一化都拦不住，一个故事吃两席，更准的正主被挤出局（4880 真数据评测实锤：
// 「User这个称呼是怎么来的」两席全给了同一事件的两代版本，真正的【称呼确立】原件反被 slice 掉）。
// 判定：归一化（剥链接括号/日期串/空白标点）后字符 3-gram 容含率（交集/较短方 gram 数）。
// 阈值 0.6 偏保守=宁漏不误杀：只拦「大段承袭原文」的改写代际，互补型合并（各自新增内容多）放行。
const NEAR_DUP_GRAM = 3;
const NEAR_DUP_CONTAINMENT = 0.6;
const NEAR_DUP_MIN_CHARS = 24; // 归一化后低于此长度的短句：要求整段被包含才算重复，防误杀同名短事实
function nearDupNormalize(s: string): string {
  return String(s)
    .replace(/\[\[|\]\]|[【】#>*·]/gu, '')
    .replace(/\[[^\]]{0,40}\]/g, '')
    .replace(/\d{4}[.\-/年]\s?\d{1,2}(?:[.\-/月]\s?\d{1,2})?日?/g, '')
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .toLowerCase();
}
function charGrams(s: string, n: number): Set<string> {
  const grams = new Set<string>();
  for (let i = 0; i + n <= s.length; i++) grams.add(s.slice(i, i + n));
  return grams;
}
// 五四〇〇批（代完窗）补备忘：判定被席位循环按「候选 × 已坐席」两两调用，同一条正文一轮内会被
// 反复归一化+切 gram（席位 9 × 候选 200 的最坏情形实测 11.3ms，手机主线程要乘 4~5 倍，正卡在
// 发消息路上）。按正文串缓存归一化结果与 gram 集后同口径实测降到 1.6ms。纯内部备忘：判定输出
// 逐字不变（契约有「备忘不改判定」专项案钉住），有界 512 条满即整清（一轮候选池量级远小于此，
// 整清比 LRU 记账更省且无淘汰账可错）。
const NEAR_DUP_CACHE_MAX = 512;
const nearDupProfiles = new Map<string, { norm: string; grams: Set<string> }>();
function nearDupProfile(s: string): { norm: string; grams: Set<string> } {
  const cached = nearDupProfiles.get(s);
  if (cached) return cached;
  const norm = nearDupNormalize(s);
  const profile = { norm, grams: charGrams(norm, NEAR_DUP_GRAM) };
  if (nearDupProfiles.size >= NEAR_DUP_CACHE_MAX) nearDupProfiles.clear();
  nearDupProfiles.set(s, profile);
  return profile;
}
export function isNearDuplicateMemoryContent(a: string, b: string): boolean {
  const pa = nearDupProfile(a);
  const pb = nearDupProfile(b);
  if (!pa.norm || !pb.norm) return false;
  if (pa.norm === pb.norm) return true;
  const [short, long] = pa.norm.length <= pb.norm.length ? [pa, pb] : [pb, pa];
  if (short.norm.length < NEAR_DUP_MIN_CHARS) return long.norm.includes(short.norm);
  if (!short.grams.size) return false;
  let inter = 0;
  for (const g of short.grams) if (long.grams.has(g)) inter++;
  return inter / short.grams.size >= NEAR_DUP_CONTAINMENT;
}

export function pickArchivedRecallCandidates(
  candidates: ArchivedRecallCandidate[],
  terms: string[],
  limit = 3,
): ArchivedRecallCandidate[] {
  const seen = new Set<string>();
  const ranked = candidates
    .map((candidate) => ({
      candidate,
      score: archivedRecallScore(candidate, terms),
      // 一四九〇批：失忆自述与知识缺口同待遇——有实体事实时不占席，全库仅有时保留一条。
      knowledgeGap: isNonSubstantiveRecallMemory(candidate.content),
      retrievalState: isMemoryRetrievalState(candidate.content),
    }))
    .filter((row) => !row.retrievalState && Number.isFinite(row.score) && row.score >= 0.5)
    .sort((a, b) => Number(a.knowledgeGap) - Number(b.knowledgeGap) || b.score - a.score);
  // 同一主题只要找得到实体事实，“下次再问/还不知道”就退出本轮材料；若全库只有缺口，
  // 仍最多留一条，后续会明确标成待确认，而不是假装已经知道。
  const hasSubstantive = ranked.some((row) => !row.knowledgeGap);
  const kept: ArchivedRecallCandidate[] = [];
  const cap = hasSubstantive ? Math.max(1, limit) : 1;
  for (const row of ranked) {
    if (kept.length >= cap) break;
    if (hasSubstantive && row.knowledgeGap) continue;
    const fp = row.candidate.content.replace(/\s+/g, '').replace(/[，。！？、,.!?；;：:~～\-—…]+$/u, '');
    if (!fp || seen.has(fp)) continue;
    // 五二七〇：改写代际不给第二席——分高的版本留任，被拦下的席位让给下一名真正不同的记忆
    // （旧实现先 filter 再 slice，正主排第三时会被两个变体挤出截断线，正是真数据抽查抓到的病）。
    if (kept.some((prev) => isNearDuplicateMemoryContent(prev.content, row.candidate.content))) continue;
    seen.add(fp);
    kept.push(row.candidate);
  }
  return kept;
}
