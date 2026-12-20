export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** 页面级系统提示，保留在消息账里但绝不伪装成角色说话。 */
  isSystem?: boolean;
  thinking?: string;
  /** 角色主动写给用户看的心声；不是提供方thinking或隐藏推理链。 */
  innerVoice?: string;
  images?: string[];
  timestamp: number;
  isStreaming?: boolean;
  tokens?: number; // 这条角色回复消耗的输出 token 数(result.usage.output_tokens)；没有 usage 的消息(恢复/导入/旧消息)为空=不显示。
  inputTokens?: number; // 一〇一七·B10：这条回复喂给模型的输入上下文总量(未缓存输入+缓存读+缓存新写)，只在气泡小字悬停说明里出现；缺省=不显示输入。
  freshInputTokens?: number; // 一〇二五：本轮未命中缓存的输入 token（上游拆分了才有）。
  cacheReadTokens?: number; // 一〇二五：本轮缓存读 token。
  cacheWriteTokens?: number; // 一〇二五：本轮缓存新写 token。
  aiId?: string; // 这条消息属于哪个 AI/角色（name=companion / 角色 id）。缺省视为 companion。
  roomId?: string; // 若是群聊消息，属于哪个群聊房间。
  silentDetails?: string[]; // 一四六批：这轮无声动作的完整内容（记了什么/念了什么原文），点小注可展开看。
  receipts?: string[]; // 一六二批：本条消息里的系统动作回执原文（去括号）。显示端优先认它渲染成手账小注，
                       // 不再完全依赖 ACTION_CAPTION_RE 白名单——新增回执句式忘了登记也不会渲染成难看的普通气泡。
  capabilityTraces?: string[]; // 一三四〇批：本轮已真实执行的**记录类**动作的规范协议行（如 [记住:…]/[日记:…]）。
                               // 只由 modelHistoryContent 喂模型的历史副本时拼回消息末尾=TA看得见"我用过能力"的少样本示例；
                               // 显示正文、判重比较、记忆门控、蒸馏全都不经过它。玩具/画图/出门等有副作用的动作绝不进这里。
  truncated?: boolean; // 二五二批：这条是"没等到result就落地"的内容(看门狗/群聊收尾清扫落的，可能是半截)。
                       // 完整版之后经迟到result/重连认领回来时，认这个标记原地升级(截断→补全)，升级时清掉标记。
  replyRequestId?: string; // 同一服务器完成回复的持久传输身份；HTTP/WS/实时三路据此只落一个气泡。
  recoveryRequestId?: string; // 未完成小注/半截的原请求身份，不能当作已完成正文。
  recoverySince?: number;
  recoveryChatSurface?: string;
  replyCid?: string;       // 老完成包没有requestId时的第二幂等身份。
  source?: 'wearable';     // 从手表快捷回复进入；正文仍走原聊天请求、统一记忆与三通道。
  holdTerminal?: import('../utils/holdTerminal').HoldTerminalNotice; // 1112：拦截到期的终态卡，只供显示与点选，不是找回凭据。
}

export interface ChatSession {
  id: string;
  messages: Message[];
  createdAt: number;
  updatedAt: number;
}

export interface AvatarConfig {
  user: string;
  assistant: string;
}

export interface MoodEntry {
  date: string;
  mood: MoodTag;
  note: string;
  color: string;
}

export type MoodTag =
  | 'happy' | 'calm' | 'excited' | 'loved'
  | 'sad' | 'anxious' | 'angry' | 'tired'
  | 'lonely' | 'hopeful' | 'grateful' | 'nostalgic';

export const MOOD_CONFIG: Record<MoodTag, { label: string; emoji: string; color: string }> = {
  happy: { label: '开心', emoji: '😊', color: '#FFD93D' },
  calm: { label: '平静', emoji: '🌿', color: '#A8D8C8' },
  excited: { label: '兴奋', emoji: '✨', color: '#FF6B6B' },
  loved: { label: '被爱', emoji: '💗', color: '#F5A5B8' },
  sad: { label: '难过', emoji: '🌧', color: '#7BA7CC' },
  anxious: { label: '焦虑', emoji: '🌀', color: '#C4A5E0' },
  angry: { label: '生气', emoji: '🔥', color: '#E85D45' },
  tired: { label: '疲惫', emoji: '🌙', color: '#9B8EC4' },
  lonely: { label: '孤独', emoji: '🍂', color: '#BFA98E' },
  hopeful: { label: '期待', emoji: '🌅', color: '#FFB347' },
  grateful: { label: '感恩', emoji: '🍀', color: '#7BC67E' },
  nostalgic: { label: '怀旧', emoji: '📷', color: '#D4A574' },
};

export interface DiaryEntry {
  id: string;
  date: string;
  title: string;
  content: string;
  isLocked: boolean;
  author: 'companion' | 'user';
}

export interface CountdownItem {
  id: string;
  title: string;
  targetDate: string;
  emoji: string;
  isPast: boolean;
}

export interface PetState {
  name: string;
  type: string;
  level: number;
  exp: number;
  mood: number;
  hunger: number;
  lastFed: number;
  lastPet: number;
}

export interface TodoItem {
  id: string;
  text: string;
  done: boolean;
  assignedBy: 'companion' | 'user';
  createdAt: number;
  dueAt?: number;
}

export interface PomodoroState {
  isRunning: boolean;
  type: 'work' | 'break';
  remaining: number;
  total: number;
}

export interface PersonaState {
  mood_label: string;
  inner_thought: string;
  residue: string;
  tenderness: number;
  possessiveness: number;
  longing: number;
  security: number;
  affinity: number;
  trust: number;
  defensiveness: number;
}

export interface OmbreMemory {
  id: string;
  type: 'grow' | 'hold';
  content: string;
  createdAt: string;
  importance?: number;
}

export interface DreamEntry {
  id: string;
  content: string;
  createdAt: string;
  imagery?: string;
}

export type NavItem = {
  id: string;
  label: string;
  icon: string;
  path: string;
  category: 'core' | 'daily' | 'fun' | 'tool' | 'private';
};
