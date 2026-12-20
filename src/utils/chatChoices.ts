/**
 * 声明式选项围栏：角色回复里的 ```choices 代码块，每行一个选项。
 * 这里只做纯文本解析、本机“已选”记录和发送分派（发送器由调用方注入，
 * 走的是聊天输入框同一条 queueSend / sendGroupMessage 入口，不另开通道、不绕过任何门禁）。
 * 不碰 iframe、不碰 roleBridge；按钮渲染与发送确认在 components/chat/ChatChoices.tsx。
 */

export const CHOICES_FENCE_LANGUAGE = 'choices';
export const CHOICES_MAX_COUNT = 8;
export const CHOICES_MAX_LENGTH = 60;

/**
 * 支持 "- 选项"、"* 选项"、"1. 选项"、"1) 选项"、"1、选项"、"(1) 选项"、"A. 选项" 与裸行。
 * 数字后的英文句点不能紧跟数字，避免把 "3.5 折" 当成序号吃掉 "3."。
 */
const CHOICE_LINE_MARKER = /^(?:[-*+\u2022\u00b7](?:\s+|$)|\d{1,2}(?:[.\uff0e](?!\d)|[)\u3001])\s*|[(\uff08]\d{1,2}[)\uff09]\s*|[A-Za-z][.)\u3001](?:\s+|$))/;
/** C0/C1 控制符、零宽字符、行/段分隔符、双向控制符与 BOM：发送文本里一律去掉。 */
const CHOICE_CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g;

export function isChoicesFenceLanguage(language: unknown): boolean {
  return String(language || '').trim().toLowerCase() === CHOICES_FENCE_LANGUAGE;
}

/** 发送文本只能是纯字符串：去控制符、折叠空白，不解释任何 HTML/Markdown。 */
export function normalizeChoiceText(raw: unknown): string {
  return String(raw || '').replace(CHOICE_CONTROL_CHARS, '').replace(/\s+/g, ' ').trim();
}

/** 按用户可见字符计长（emoji 等代理对算 1 个）。 */
export function choiceTextLength(text: string): number {
  return Array.from(text).length;
}

/**
 * 解析围栏正文；不合规（空、超过 8 个、单项超过 60 字）返回 null，
 * 调用方退回普通文件卡显示，绝不截断或静默改写模型给出的选项。
 */
export function parseChoicesFence(body: unknown): string[] | null {
  const lines = String(body || '').split(/\r?\n/);
  const out: string[] = [];
  for (const line of lines) {
    const stripped = line.trim();
    if (!stripped) continue;
    const text = normalizeChoiceText(stripped.replace(CHOICE_LINE_MARKER, ''));
    if (!text) continue;
    if (choiceTextLength(text) > CHOICES_MAX_LENGTH) return null;
    out.push(text);
    if (out.length > CHOICES_MAX_COUNT) return null;
  }
  return out.length ? out : null;
}

const CHOSEN_STORAGE_PREFIX = 'pgy-choice:v1:';

export function readChosenChoice(messageId: string): string | null {
  try {
    const value = globalThis.localStorage?.getItem(`${CHOSEN_STORAGE_PREFIX}${messageId}`);
    return typeof value === 'string' && value ? value : null;
  } catch { return null; }
}

export function writeChosenChoice(messageId: string, text: string): void {
  try { globalThis.localStorage?.setItem(`${CHOSEN_STORAGE_PREFIX}${messageId}`, text); } catch { /* 存储满时只影响“已选”标记的记忆 */ }
}

/** 与聊天输入框（ChatWindow.handleSend）同形的发送面；由组件传入 useChatStore.getState()。 */
export interface ChoiceSender {
  isConnected: boolean;
  queueSend: (text: string, images?: string[], forAiId?: string) => unknown;
  sendGroupMessage: (roomId: string, text: string, images?: string[]) => unknown;
  queueGroupSend: (roomId: string, text: string, images?: string[]) => unknown;
}

/**
 * 把选项当作一条普通用户消息发出，分支与 ChatWindow.handleSend 完全一致：
 * - 私聊：queueSend(text, undefined, roleId) —— 先落持久 outbox，再走 sendMessage 的全部额度/门禁检查；
 * - 群聊：在线且本群无排队时 sendGroupMessage，否则 queueGroupSend 保先来后到。
 */
export function dispatchChoiceAsUser(
  sender: ChoiceSender,
  hasQueuedRoomOutbox: (roomId: string) => boolean,
  target: { roleId?: string; roomId?: string },
  rawText: string,
): Promise<void> {
  const text = normalizeChoiceText(rawText);
  if (!text || choiceTextLength(text) > CHOICES_MAX_LENGTH) return Promise.reject(new Error('选项内容无效'));
  return Promise.resolve().then(() => {
    if (target.roomId) {
      if (sender.isConnected && !hasQueuedRoomOutbox(target.roomId)) return sender.sendGroupMessage(target.roomId, text);
      return sender.queueGroupSend(target.roomId, text);
    }
    if (!target.roleId) throw new Error('找不到这条回复所属的角色');
    return sender.queueSend(text, undefined, target.roleId);
  }).then(() => undefined);
}
