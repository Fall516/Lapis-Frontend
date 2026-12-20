// 一一一三 C3b：初始底座的送达状态与补充正文。
// 是否送达由 Claude 桥接按窗口证明（base_delivery），这里只按角色记它最近一次的回报。
// 没有记录（刚启动、漏收、旧桥接）一律按待送达：多算一次补充不会多发，拼不拼由桥接的证明决定。

export type InitialBaseDelivery = 'proved' | 'pending';

const latestDelivery = new Map<string, InitialBaseDelivery>();

export function initialBasePending(roleId: string): boolean {
  return latestDelivery.get(roleId) !== 'proved';
}

export function noteInitialBaseDelivery(roleId: string, value: unknown): void {
  if (!roleId || (value !== 'proved' && value !== 'pending')) return;
  latestDelivery.set(roleId, value);
}

export function markInitialBasePending(roleId: string): void {
  if (roleId) latestDelivery.set(roleId, 'pending');
}

/**
 * 待送达轮交给桥接的补充正文。记忆或人格任一没算完（undefined / null）就是 null：桥接照旧记「欠补充」，
 * 下一轮再补；都算完但没有可补的是 ''，桥接据此把这笔欠账结清。
 */
export function composeBaseSupplement(memoryLines: readonly string[] | undefined, personalityText: string | null): string | null {
  if (!memoryLines || personalityText === null) return null;
  const body = [...memoryLines.map(line => line.trim()), personalityText.trim()].filter(Boolean).join('\n');
  return body ? `（初始底座补充：\n${body}）\n\n` : '';
}
