import { SPACE_FEATURES } from './spaceFeatureRegistry.ts';

const aliases: Record<string, string> = {
  renewals: '提醒续费 续费 订阅 到期', backup: '导入 导出 恢复 存档', read: '一起读书 阅读 读书笔记',
  assistant: '目标 督促 计划 步骤', todo: '番茄钟 专注 计时 待办', 'notif-center': '待处理 提醒 通知',
  diary: '写日记', 'smart-home': '米家 灯 家居', roaming: '出去逛 漫游',
  tarot: '占卜 抽牌 牌阵 塔罗牌 tarot',
};
export function findFeatures(query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return SPACE_FEATURES.filter((f) => `${f.label} ${aliases[f.id] || ''}`.toLowerCase().includes(q));
}

// 仅保存本次页面跳转的身份，不保存正文、解锁状态或模型上下文。
let diaryTarget: { aiId: string; entryId: number } | null = null;
export function setDiarySearchTarget(aiId: string, entryId: number) { diaryTarget = { aiId, entryId }; }
export function takeDiarySearchTarget() { const value = diaryTarget; diaryTarget = null; return value; }
export function getDiarySearchTarget() { return diaryTarget; }

export function diarySearchVisible(row: { is_locked?: boolean | null }) { return row.is_locked !== true; }

export async function readSearchGroup(request: PromiseLike<any>): Promise<{ data: any[]; error?: unknown }> {
  try {
    const result = await request;
    return { data: Array.isArray(result?.data) ? result.data : [], ...(result?.error ? { error: result.error } : {}) };
  } catch (error) { return { data: [], error }; }
}
