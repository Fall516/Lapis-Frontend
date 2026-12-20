import { isKnowledgeGapMemory, isMemoryRetrievalState } from './memoryArchiveRecall.ts';

export interface GeneratedMemoryLine {
  content: string;
  category: string;
  importance: number;
}

export interface GeneratedMemoryLineOptions {
  defaultCategory?: string;
  baseImportance?: number;
  maxLength?: number;
}

const MEMORY_TAG_RE = /^\[(重要|事|事实|身份|情|情绪|续|待续|跟进|偏好|边界|关系|承诺|情节)\]\s*/;
// 一〇一六批·情节记忆：整篇叙述允许 480 字，其余类别沿用 320。
const EPISODE_MAX_LENGTH = 480;

/**
 * 后台模型产出的记忆统一从这里解析。
 * 重点不是规定表达，而是让事实、偏好/边界、关系、承诺在写入时就进入正确赛道，
 * 避免后面只能靠“对话”大杂烩重新猜类型。
 */
export function parseGeneratedMemoryLine(
  line: string,
  options: GeneratedMemoryLineOptions = {},
): GeneratedMemoryLine | null {
  let content = String(line || '').replace(/^-+\s*/, '').trim();
  if (!content || content === '无') return null;
  let category = options.defaultCategory || '对话';
  let importance = Number.isFinite(options.baseImportance) ? Number(options.baseImportance) : 4;
  let episode = false;
  let guard = 0;
  while (guard++ < 8) {
    const match = content.match(MEMORY_TAG_RE);
    if (!match) break;
    const tag = match[1];
    if (tag === '重要') importance = Math.max(importance, 7);
    else if (tag === '事实' || tag === '身份') {
      category = 'fact';
      importance = Math.max(importance, 5);
    } else if (tag === '情' || tag === '情绪') {
      category = 'companion_felt';
    } else if (tag === '续' || tag === '待续' || tag === '跟进') {
      category = 'follow_up';
      importance = Math.max(importance, 5);
    } else if (tag === '偏好') {
      category = 'preference';
      importance = Math.max(importance, 5);
    } else if (tag === '边界') {
      category = 'preference';
      importance = Math.max(importance, 6);
    } else if (tag === '关系') {
      category = 'relationship';
      importance = Math.max(importance, 6);
    } else if (tag === '承诺') {
      category = 'promise';
      importance = Math.max(importance, 6);
    } else if (tag === '情节') {
      category = 'episode';
      importance = Math.max(importance, 6);
      episode = true;
    }
    content = content.slice(match[0].length).trim();
  }
  if (!content || content.length < 3) return null;
  // “我没想起来/记忆库没存上”是一次检索状态，不是关于人或事情的长期事实。
  if (isKnowledgeGapMemory(content) || isMemoryRetrievalState(content)) return null;
  return {
    content: content.slice(0, episode ? Math.max(EPISODE_MAX_LENGTH, options.maxLength || 0) : Math.max(80, options.maxLength || 320)),
    category,
    importance: Math.max(0, Math.min(10, importance)),
  };
}
