// ── 隐藏续写"角色空闲"护栏（一一〇六批，塔罗引入）──
// 既有隐藏续写调用方（联网二趟 / 农场钓鱼回程 / 记忆查找）都在角色自己一轮结束后触发，角色此时必然空闲；
// 塔罗"请解读"是第一个由用户在任意时刻、从别的页面触发的隐藏续写。runHiddenContinuation 无条件建流槽 + 写待取标记，
// 失败时 bail 又会清槽清标记——若角色正在私聊里回复，就会覆盖/清掉在途回合的显示与恢复标记。
// 这些纯函数是 runHiddenContinuation(opts.requireIdle) 的判定：入口忙则不进；准备期间被别的回合占槽则不建槽、不 bail；
// 发送前失败时只清自己的槽/标记。它们不碰 store，便于在 Node 单测里固定竞态反例；chatStore 内的接线只是调用它们。
export interface HiddenGuardSlot { requestId?: string; aiId?: string; roomId?: string | null }
export interface HiddenGuardPending { aiId?: string; roomId?: string | null; requestId?: string }

/** 入口判定：该角色私聊有在途流槽，或持久"正在生成"标记里有它的私聊条目（刷新/重开后槽尚未恢复也算忙）。 */
export function hiddenContinuationRoleBusy(aiId: string, slot: HiddenGuardSlot | undefined, pendingAll: Record<string, HiddenGuardPending> | null | undefined): boolean {
  if (slot) return true;
  return privatePendingMarkerExists(aiId, pendingAll);
}
/** 持久"正在生成"标记里是否有该角色的私聊条目（群聊成员格 roomId 非空，不算）。 */
export function privatePendingMarkerExists(aiId: string, pendingAll: Record<string, HiddenGuardPending> | null | undefined): boolean {
  return Object.values(pendingAll || {}).some((p) => !!p && p.aiId === aiId && !p.roomId);
}

/** 建槽前判定：槽里出现了不是入口时那个请求的回合（准备期间用户发了消息 / 别的入口起了轮 / 恢复占位槽没有 requestId）→ 已被占，不能覆盖。 */
export function hiddenContinuationSlotTaken(slot: HiddenGuardSlot | undefined, initialRequestId: string | undefined): boolean {
  if (!slot) return false;
  if (!slot.requestId) return true; // 恢复占位槽（pending 回填）可能没有 requestId：它代表一条正在找回的回复，同样不能覆盖
  return slot.requestId !== initialRequestId;
}

/** 建槽前判定的完整口径（一一〇七批·独审 Low-2，与入口判定对称）：槽被占，或该角色私聊已有持久"正在生成"标记——
 *  自己的标记要到建槽之后才写，所以此刻任何同角色私聊标记都是别的回合的（或刷新前留下、正在找回的），不能让建槽把它覆盖成塔罗号。 */
export function hiddenContinuationPreSlotTaken(aiId: string, slot: HiddenGuardSlot | undefined, initialRequestId: string | undefined, pendingAll: Record<string, HiddenGuardPending> | null | undefined): boolean {
  return hiddenContinuationSlotTaken(slot, initialRequestId) || privatePendingMarkerExists(aiId, pendingAll);
}

/** 发送前失败时的清理范围：只清 requestId 等于自己的槽/标记；槽或标记已是别的回合的就一概不动。
 *  "后续回复没有发出。请直接点发送键继续"提示只在槽确实是自己的（且标记不是别人的）时才推（一一〇七批·独审 Low-3）：
 *  槽已空或已是别人的，说明这一轮要么被结算、要么被别的回合接管，聊天里再冒这条提示只会误导；requireIdle 调用方（塔罗）的页面另行报错。 */
export function hiddenContinuationBailScope(slot: HiddenGuardSlot | undefined, pending: HiddenGuardPending | undefined, ownRequestId: string): { clearSlot: boolean; clearPending: boolean; notify: boolean } {
  const clearSlot = !slot || slot.requestId === ownRequestId;
  const clearPending = !pending || pending.requestId === ownRequestId;
  const slotIsOwn = !!slot && slot.requestId === ownRequestId;
  return { clearSlot, clearPending, notify: slotIsOwn && clearPending };
}

/** 隐藏续写回滚口径（一一〇七批·独审 Low-1）：快照后只有自己 bump 过一次（当前轮号 == 快照轮号 + 1，或轮号没动）→ 整体 restore；
 *  别的回合也 bump 过（当前轮号 ≥ 快照轮号 + 2）→ 只撤自己轮号（快照轮号 + 1）的记账，别人的记账与轮号原样保留。 */
export function hiddenLedgerRollbackMode(checkpointTurn: number, currentTurn: number): 'restore' | 'revoke-own' {
  return currentTurn >= checkpointTurn + 2 ? 'revoke-own' : 'restore';
}

/** 独审 Low-1 的 P2（CONTROLLER-REVIEW-LOW123-DAC1）：tailOnce/tailKindGate/检索的 tailFilterLines 记的是**写入时刻**的轮号，而隐藏轮的记账在两个 await 之后。
 *  若别的回合在自己 bump 之后、记账之前也 bump 过，自己的记账会被打上别人的轮号——按"快照轮号+1"撤会撤到 0 条，幽灵账留下 → 下一轮把从未发出的人格证据/更正行当作已交付（漏送，失忆方向，不可接受）。
 *  因此：期间没人 bump → 整体 restore；有人 bump 且自己写过账但写账时轮号已不是快照+1（writeTurnClean=false）→ 回退整体 restore（多送方向，可接受）；
 *  有人 bump 且自己写账时轮号仍是快照+1（或根本没写过账）→ 只撤自己轮号的记账。 */
export function hiddenLedgerRollbackPlan(input: { checkpointTurn: number; currentTurn: number; wroteLedger: boolean; writeTurnClean: boolean }): 'restore' | 'revoke-own' {
  if (hiddenLedgerRollbackMode(input.checkpointTurn, input.currentTurn) === 'restore') return 'restore';
  if (input.wroteLedger && !input.writeTurnClean) return 'restore';
  return 'revoke-own';
}
