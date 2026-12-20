// B18-1017：漫游自主群聊“连接失败”的具体原因翻译。
// 服务端 409/503 带可区分的 code（ROOMS_NOT_SYNCED / ORIGINAL_WINDOW_NOT_READY / CHANNEL_NOT_SAVED /
// EXECUTOR_UNAVAILABLE / READ_FAILED / SAVE_FAILED / NOT_READY）；旧服务端没有 code 时按 reason 文案兜底。
// 只输出用户能懂的中文短句，不回显浏览器/模型的原始英文报错。

export interface RoamGroupIssue { short: string; full: string }
export interface RoamGroupIssueInput { code?: unknown; status?: unknown; reason?: unknown; name?: unknown; message?: unknown }

const issue = (short: string, full: string): RoamGroupIssue => ({ short, full });

export const ROAM_GROUP_ISSUES = {
  roomsNotSynced: issue('名单未同步·开一次群聊页', '云端还没同步群聊房间名单；打开一次群聊页、保持应用开着片刻即可自动同步'),
  backupConflict: issue('名单待确认·去云备份确认', '云端设置和本机不一致，群聊名单没有同步；请到设置的云备份里确认一次'),
  backupOff: issue('云备份已关·先手动备份', '群聊名单要靠云备份同步，云备份已关闭；请先在设置里手动备份一次'),
  originalWindow: issue('原窗口未就绪·先私聊一句', '角色原聊天窗口还没准备好（新角色、换窗或压缩中）；先和 TA 正常聊一句，稍后再开'),
  channel: issue('通道未保存·先选通道', '这个角色还没保存聊天通道，请先在角色设置里选好通道'),
  executor: issue('云端未就绪·稍后再试', '云端群聊服务还没启动好，稍后再试'),
  cloudBusy: issue('云端未响应·稍后再试', '云端暂时没有回应，稍后再试'),
  network: issue('网络未连上·联网自动再试', '网络没连上云端，联网后会自动再试'),
  unknown: issue('暂时未连上·稍后再试', '自主群聊暂时没连上云端，稍后再试'),
} as const;

const text = (value: unknown): string => typeof value === 'string' ? value : '';

export function roamGroupIssueText(input: RoamGroupIssueInput | null | undefined): RoamGroupIssue {
  const code = text(input?.code);
  const reason = `${text(input?.reason)} ${text(input?.message)}`;
  const name = text(input?.name);
  switch (code) {
    case 'ROOMS_NOT_SYNCED': return ROAM_GROUP_ISSUES.roomsNotSynced;
    case 'ORIGINAL_WINDOW_NOT_READY': return ROAM_GROUP_ISSUES.originalWindow;
    case 'CHANNEL_NOT_SAVED': return ROAM_GROUP_ISSUES.channel;
    case 'EXECUTOR_UNAVAILABLE': return ROAM_GROUP_ISSUES.executor;
    case 'READ_FAILED': case 'SAVE_FAILED': return ROAM_GROUP_ISSUES.cloudBusy;
    case 'NETWORK': return ROAM_GROUP_ISSUES.network;
    default: break;
  }
  // 旧服务端 / 前端同步链路的中文 reason 兜底（顺序：越具体越靠前）。
  if (/云端已有不同设置|版本|冲突/.test(reason)) return ROAM_GROUP_ISSUES.backupConflict;
  if (/云备份已关闭/.test(reason)) return ROAM_GROUP_ISSUES.backupOff;
  if (/原聊天窗口/.test(reason)) return ROAM_GROUP_ISSUES.originalWindow;
  if (/角色通道/.test(reason)) return ROAM_GROUP_ISSUES.channel;
  if (/执行器|调度器/.test(reason)) return ROAM_GROUP_ISSUES.executor;
  if (/完整云端群聊资料|完整资料|群聊名单|群聊设置未同步|群聊设置已变化/.test(reason)) return ROAM_GROUP_ISSUES.roomsNotSynced;
  if (name === 'TimeoutError' || name === 'AbortError' || name === 'TypeError'
    || /Load failed|Failed to fetch|NetworkError|network|timed? ?out/i.test(reason)) return ROAM_GROUP_ISSUES.network;
  const status = Number(input?.status);
  if (status === 503 || status === 502 || status === 504) return ROAM_GROUP_ISSUES.cloudBusy;
  return ROAM_GROUP_ISSUES.unknown;
}

/** 已开启后，服务端调度器的等待状态（只给原因码，不含原话或模型原始报错）。无需提示时返回 null。 */
export function roamGroupWaitingText(waiting: { reason?: unknown; parked?: unknown; roomName?: unknown } | null | undefined): RoamGroupIssue | null {
  if (!waiting) return null;
  const room = text(waiting.roomName).trim();
  const where = room ? `「${room.slice(0, 16)}」` : '群里';
  const reason = text(waiting.reason);
  if (waiting.parked === true || reason === 'retry-exhausted') {
    return issue('多次失败·等下次漫游再试', `${where}的发言多次没成功，已停在原位不丢；下一次漫游或群聊邀请时会自动接着来`);
  }
  if (reason === 'retrying') return issue('发言失败·自动重试中', `${where}的发言刚才没成功，正在逐步放慢自动重试（最长 2 分钟一次）`);
  if (reason === 'user-room-priority') return issue('你先聊·TA稍后接上', `你在${where}有一轮还没结束的群聊，TA 会等它结束再说话`);
  if (/原聊天窗口/.test(reason)) return issue('原窗口未就绪·稍后自动重试', '角色原聊天窗口还没准备好，稍后自动重试');
  if (/角色通道/.test(reason)) return ROAM_GROUP_ISSUES.channel;
  return null;
}

/** 把 fetch/HTTP 失败变成带 code/status 的 Error，供 roamGroupIssueText 区分。 */
export function roamGroupHttpError(message: string, data: any, status?: number): Error & { code?: string; status?: number } {
  const error: Error & { code?: string; status?: number } = new Error(message);
  if (typeof data?.code === 'string') error.code = data.code;
  if (Number.isFinite(status)) error.status = status;
  return error;
}
