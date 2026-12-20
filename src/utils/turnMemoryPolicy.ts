import { extractRoutineMemoryFact } from './routineMemory.ts';

export interface RuleTurnMemoryRow {
  ai_id: string;
  category: string;
  content: string;
  importance: number;
  archived: false;
  source_id: string;
}

const clean = (text: string): string => String(text || '').replace(/\s+/g, ' ').trim().slice(0, 220);
const questionLike = (text: string): boolean => /[?？]|(?:吗|么|呢|什么|哪|怎么|为什么)[！!。.]?$/.test(text);
const matchingClause = (text: string, pattern: RegExp): string => {
  const hit = text.split(/[，,。.!！；;]+/).map((part) => part.trim()).find((part) => pattern.test(part));
  return hit || text;
};

function row(
  aiId: string,
  sourceId: string,
  category: string,
  content: string,
  importance: number,
): RuleTurnMemoryRow | null {
  const value = clean(content);
  if (value.length < 3) return null;
  return { ai_id: aiId, category, content: value, importance, archived: false, source_id: sourceId };
}

/**
 * 零模型的当轮速记只摘“谁真实说了什么”，不再把 user+assistant 整段拼起来按几个宽泛词打标签。
 * 这样“你喜欢什么？”或角色回复里一句“我希望……”不会再被误写成用户偏好。
 */
export function buildRuleTurnMemoryRows(
  aiId: string,
  userText: string,
  assistantText: string,
  sourceId: string,
): RuleTurnMemoryRow[] {
  const user = clean(userText);
  const assistant = clean(assistantText);
  const rows: RuleTurnMemoryRow[] = [];
  const add = (value: RuleTurnMemoryRow | null) => { if (value) rows.push(value); };

  const routine = extractRoutineMemoryFact(user);
  if (routine) add(row(aiId, sourceId, routine.category, routine.content, routine.importance));

  const explicitImportant = /(?:这|那|它|这件事|这对我|对我来说).{0,8}(?:很|非常|特别)?重要|请(?:你)?记住|别忘了这件事/.test(user);
  if (explicitImportant && !questionLike(user)) {
    add(row(aiId, sourceId, 'fact', `ta明确说：${matchingClause(user, /重要|请.*记住|别忘/)}`, 6));
  }

  const selfPreference = /(?:^|[，,。.!！])(?:我|我的|对我来说|自己)?[^，,。.!！?？]{0,12}(?:最喜欢|喜欢|不喜欢|讨厌|偏好|习惯|雷点|不能接受|想要|希望)/.test(user);
  const asksOtherPreference = /(?:你|你们|他|她|ta)[^，,。.!！]{0,10}(?:喜欢|不喜欢|讨厌|偏好|习惯|想要|希望)/i.test(user);
  if (selfPreference && !questionLike(user) && !asksOtherPreference) {
    const strong = /最喜欢|讨厌|雷点|不能接受|一直|从来/.test(user);
    add(row(aiId, sourceId, 'preference', `ta说：${matchingClause(user, /喜欢|讨厌|偏好|习惯|雷点|不能接受|想要|希望/)}`, strong ? 5 : 4));
  }

  const userFollowUp = /(?:我(?:答应|会|打算|计划|准备)|我们(?:约好|说定)|你(?:答应|别忘|记得要)|下次(?:我|我们|你)|之后(?:我|我们|你))/.test(user);
  if (userFollowUp && !questionLike(user)) {
    add(row(aiId, sourceId, 'follow_up', `ta说：${matchingClause(user, /答应|会|打算|计划|准备|约好|说定|别忘|记得要|下次|之后/)}`, 5));
  }
  const assistantPromise = /(?:我答应|我会|交给我|我记着|下次我|之后我|说定了)/.test(assistant);
  if (assistantPromise) {
    add(row(aiId, sourceId, 'promise', `我说：${matchingClause(assistant, /我答应|我会|交给我|我记着|下次我|之后我|说定了/)}`, 6));
  }

  const selfFeeling = /(?:我|我现在|我今天|我刚才|这让我)[^，,。.!！?？]{0,12}(?:难过|崩溃|害怕|开心|在意|失望|委屈|生气|焦虑|安心|感动)/.test(user);
  if (selfFeeling && !questionLike(user)) {
    const strong = /崩溃|害怕|非常|特别|很难过|很开心/.test(user);
    add(row(aiId, sourceId, 'companion_felt', `ta说：${matchingClause(user, /难过|崩溃|害怕|开心|在意|失望|委屈|生气|焦虑|安心|感动/)}`, strong ? 4 : 3));
  }

  const seen = new Set<string>();
  return rows.filter((item) => {
    const fp = item.content.replace(/\s+/g, '');
    if (!fp || seen.has(fp)) return false;
    seen.add(fp);
    return true;
  }).slice(0, 3);
}
