/**
 * 给聊天前的辅助读取加硬截止时间。
 *
 * 记忆、偏好、账本等都是“有则更好”的动态背景；任何一路网络抖动都不能让用户消息
 * 永远停在“正在回忆”。超时只放弃本轮辅助结果，不取消或改写原数据。
 */
export async function withDeadline<T>(
  promise: Promise<T>,
  timeoutMs: number,
  fallback: T,
): Promise<T> {
  const ms = Math.max(1, Math.round(timeoutMs));
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } catch {
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
