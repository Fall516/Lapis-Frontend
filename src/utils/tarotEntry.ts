// ── 塔罗入口上下文（一一〇六批）──
// 私聊右栏 / 群聊抽屉 / 空间板块三个入口都打开同一个 TarotPage；这里只带"从哪来、给谁解读"的最小上下文，
// 不带任何原件内容——原件一律以服务器 tarot-readings 为准。
import { useAppStore } from '../stores/appStore';

export interface TarotEntryContext { aiId?: string; roomId?: string; source: 'space' | 'private' | 'group' }
let pending: TarotEntryContext | null = null;

/** 从私聊/群聊/空间打开塔罗页。 */
export function openTarot(ctx: Partial<TarotEntryContext> = {}): void {
  pending = { source: ctx.roomId ? 'group' : (ctx.aiId ? 'private' : 'space'), ...(ctx.aiId ? { aiId: ctx.aiId } : {}), ...(ctx.roomId ? { roomId: ctx.roomId } : {}) };
  useAppStore.getState().setPage('tarot');
}
/** 页面挂载时取一次；没有入口上下文（直接从空间进）时返回 null。 */
export function consumeTarotEntry(): TarotEntryContext | null {
  const ctx = pending;
  pending = null;
  return ctx;
}
export function peekTarotEntry(): TarotEntryContext | null { return pending; }
