// 一〇一七批：漫游页「TA 的动态 / 最近探索」列表默认只渲染最近 10 条（用户反馈：显示太多、有点卡）。
// 列表本身按 created_at 倒序，切片即“最近 N 条”；分类筛选后也是该分类的最近 N 条。
// 底部低调按钮每次多放 10 条，不一次把全部 DOM 渲染出来；分类计数仍按全部已载入记录统计。
export const ROAM_LIST_PAGE = 10;

export function roamListWindow<T>(items: readonly T[], shown: number): { visible: T[]; hidden: number; nextStep: number } {
  const limit = Math.max(ROAM_LIST_PAGE, Math.floor(Number.isFinite(shown) ? shown : ROAM_LIST_PAGE));
  const visible = items.slice(0, limit);
  const hidden = Math.max(0, items.length - visible.length);
  return { visible, hidden, nextStep: Math.min(ROAM_LIST_PAGE, hidden) };
}
