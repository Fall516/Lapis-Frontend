export type CurrentActivityMessage = { role: string; content: any; [key: string]: any };

function bridgePromptText(content: any): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const text = content
    .filter((part) => part && (typeof part === 'string' || part.type === 'text'))
    .map((part) => (typeof part === 'string' ? part : String(part.text || '')))
    .join('');
  const images = content.filter((part) => part && part.type === 'image_url').length;
  return images > 0 ? `${text}${text ? '\n' : ''}（附带 ${images} 张图片，请查看图片内容后回应。）` : text;
}

export function currentUserPromptImageSuffixLength(messages: CurrentActivityMessage[]): number {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role !== 'user') continue;
    if (!Array.isArray(message.content)) return 0;
    const images = message.content.filter((part: any) => part && part.type === 'image_url').length;
    if (images < 1) return 0;
    const hasText = message.content.some((part: any) => part && (typeof part === 'string' || (part.type === 'text' && String(part.text || ''))));
    return (hasText ? 1 : 0) + `（附带 ${images} 张图片，请查看图片内容后回应。）`.length;
  }
  return 0;
}

/** 与 bridge 的 lastUserPrompt/flattenContent 保持逐字同口径。 */
export function currentUserPromptTextLength(messages: CurrentActivityMessage[]): number {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === 'user') return bridgePromptText(messages[index].content).length;
  }
  return 0;
}

/**
 * 把本轮活动资料放到最后一条 user 原话之前。这样稳定 system 不随群聊/游戏状态变化，
 * 而 bridge 仍能用 rawUserChars 从绝对尾部切出用户原话，只对前面的机器活动块做成功送达去重。
 */
export function prependCurrentActivityContext(messages: CurrentActivityMessage[], value: string): number {
  const block = String(value || '').trim();
  if (!block) return 0;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!message || message.role !== 'user') continue;
    if (typeof message.content === 'string') {
      message.content = `${block}\n\n${message.content}`;
      return block.length + 2;
    }
    if (Array.isArray(message.content)) {
      message.content = [{ type: 'text', text: `${block}\n\n` }, ...message.content];
      return block.length + 2;
    }
    break;
  }
  messages.push({ role: 'user', content: block });
  return block.length;
}
