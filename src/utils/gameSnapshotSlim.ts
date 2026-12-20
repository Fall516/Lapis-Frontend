// 八七〇批·游戏存档瘦身：平行时空/互动故事卡的 localStorage 存档曾把角色的 base64 上传头像
// 整张嵌进 castMeta 和每条角色日志（40/60 条日志×每条一张大图）——自定义头像的用户一次存档
// 就能超 5MB 配额，saveSnapshot 的 catch 静默吞掉 = 游戏进度永远存不上。
// 修法：存档时剥掉 avatar 字段（头像本体已由 appStore 落在 IndexedDB 的角色表里，不需要第二份）；
// 续局时按 aiId 从当前角色表回填。角色已删则回退名字首字彩底（RoleAvatar 自带兜底）。
// 纯函数、零依赖——契约测试直接从源码提取求值。

/** 存档 castMeta：只留能重建门面的小字段，剥掉 base64 头像。 */
export function slimCastMeta<T extends { aiId: string; name: string; color?: string; avatar?: string }>(
  cast: T[],
): { aiId: string; name: string; color?: string }[] {
  return cast.map((c) => ({ aiId: c.aiId, name: c.name, color: c.color }));
}

/** 存档日志：char 条目上嵌的头像同样剥掉，其余字段原样。 */
export function slimLogAvatars<T extends { avatar?: string }>(log: T[]): T[] {
  return log.map((e) => {
    if (e.avatar === undefined) return e;
    const { avatar: _dropped, ...rest } = e;
    return rest as T;
  });
}

/**
 * 续局回填：按 aiId 查当前角色的头像。
 * 查得到＝用当前头像（比旧档里的更新鲜，角色换头像也跟上）；
 * 查不到＝保留条目原样（老格式存档自带的头像继续显示；新档无头像则走首字兜底）。
 */
export function rehydrateAvatarById<T extends { aiId?: string; avatar?: string }>(
  items: T[],
  avatarOf: (aiId: string) => string | undefined,
): T[] {
  return items.map((it) => {
    if (!it.aiId) return it;
    const fresh = avatarOf(it.aiId);
    return fresh ? { ...it, avatar: fresh } : it;
  });
}
