export interface ConversationSessionScopes {
  /** 角色唯一物理窗口的换窗代数：私聊、群聊、漫游/蒸馏等后台功能共用同一个窗口，只有用户换血门槛或手动开新窗才换代。 */
  epochScope: string;
  /** 官方订阅桥接的暖会话只按角色唯一隔离；房间/成员的差异只影响 UI 流槽和本地消息路由，不另开物理窗。 */
  resumeScope: string;
}

/** 角色的唯一物理窗口作用域：所有表面共用这一把会话键。 */
export function roleSessionScope(roleId: string): string {
  return `role:${roleId}`;
}

export function conversationSessionScopes(roleId: string, _roomId?: string | null): ConversationSessionScopes {
  const scope = roleSessionScope(roleId);
  return { epochScope: scope, resumeScope: scope };
}
