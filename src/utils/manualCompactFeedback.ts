const notices: Record<string, string> = {
  'paid-compact-opportunity-consumed': '上一轮压缩结果仍未确认，本次没有再次调用模型',
  'session-busy': '原会话正在处理请求，本次压缩让路',
  'user-waiting': '有前台聊天正在等待，本次压缩让路',
  'retry-cooldown': '上一轮压缩尚在失败冷却期，本次未重试',
  'cooldown': '当前仍在压缩冷却期，本次未压缩',
  'no-new-turns': '上次压缩后还没有新轮次，本次未重复压缩',
  'rotation-imminent': '原会话即将按已保存条件换窗，本次未压缩',
  'spontaneous-compact-pending': '模型已经报告压缩，等待原会话账确认',
  'original-window-unavailable': '当前角色的原会话尚未确认，本次未压缩',
  'invalid-original-window': '当前模型或原会话身份无效，本次未压缩',
  'original-window-retired': '该原会话已退役，本次未压缩',
  'original-window-awaiting-recovery': '原会话正在等待恢复，本次未压缩',
  'original-window-context-unavailable': '原会话上下文尚未取得，本次未压缩',
  'caller-role-identity-unconfirmed': '当前角色与原会话身份尚未核对通过，本次未压缩',
  'role-authority-not-unique': '原会话的角色归属尚未唯一确认，本次未压缩',
  'authority-unavailable': '原会话权威记录暂时不可用，本次未压缩',
  'compact-original-authority-unavailable': '原会话权威记录暂时不可用，本次未压缩',
  'authority-revision-changed': '已保存设置版本发生变化，本次未压缩',
  'compact-saved-authority-unconfirmed': '已保存压缩设置尚未核对通过，本次未压缩',
  'self-compact-disabled': '压缩服务当前未启用，本次未压缩',
  'bridge-unavailable': '暂时无法连接压缩服务；请求结果未确认，未自动重试',
  'bridge-aborted': '压缩请求已中断；是否受理尚未确认，未自动重试',
  'bridge-invalid-response': '压缩服务返回内容无法确认，未自动重试',
  'compact-status-unreadable': '压缩请求已受理，但进度回执无法读取，完成结果尚未确认；未自动重试',
  // 一〇〇六批根治：复用草稿因后续聊天失效，不再永久卡死。此处给出人话：
  // 明确告诉用户"没多扣钱、聊天记录和记忆都在"，并引导重新发起一次全新压缩。
  'completed-handoff-source-unconfirmed': '上次压缩的交接草稿因为之后又继续聊天已经失效，系统没有重复扣你的钱，聊天记录和记忆都保留着；重新点一次手动压缩即可重新整理',
};
const thresholdReasons = new Set(['idle-short', 'too-soon', 'below-threshold', 'bag-below-threshold',
  'too-few-rounds', 'savings-small', 'payback-slow']);

export function manualCompactFailureNotice(reason: unknown): string {
  const code = typeof reason === 'string' ? reason.trim() : '';
  if (thresholdReasons.has(code)) return '当前还没到同窗自压缩门槛';
  if (Object.hasOwn(notices, code)) return notices[code];
  if (/^(?:authority|compact|original|role|manual).*(?:persist|storage|snapshot)|(?:persist|storage|snapshot).*(?:failed|unavailable)/.test(code)) {
    return '原会话记录尚未安全落盘确认，本次压缩结果未知';
  }
  // Only bounded machine codes are shown; raw network text can contain URLs or private data.
  const detail = /^[a-z][a-z0-9-]{0,79}$/.test(code) ? `（${code}）` : '';
  return `压缩请求结果尚未确认${detail}，未自动重试`;
}
