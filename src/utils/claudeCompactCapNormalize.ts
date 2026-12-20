// 1106：模型容量不能代替用户修改保存的压缩阈值或 revision。
// 保留旧导出以兼容调用者；水合、重渲染、切换模型均不再制造设置写入。
import type { ClaudeRotationProfile, ClaudeRotationProfileName, ClaudeRotationProfileRole } from './claudeRotationProfiles.ts';

export function claudeCompactCapProfilesPatch(
  _role: ClaudeRotationProfileRole,
  _model: string | null | undefined,
  _revision = Date.now(),
): Partial<Record<ClaudeRotationProfileName, ClaudeRotationProfile>> | null {
  return null;
}

export function normalizeClaudeCompactCaps<R extends ClaudeRotationProfileRole & { id: string }>(
  _roles: R[],
  _modelFor: (role: R) => string | null | undefined,
  _isClaudeRole: (role: R) => boolean,
  _updateRole: (id: string, patch: { rotationProfiles: Partial<Record<ClaudeRotationProfileName, ClaudeRotationProfile>> }) => void,
  _revision = Date.now(),
): string[] {
  return [];
}
