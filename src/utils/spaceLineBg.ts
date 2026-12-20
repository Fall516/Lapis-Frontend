// 一三一〇批：空间线（空间主页 + 近40个功能详情页）背景壁纸回落链。
// 病根：详情页的背景槽位是 page-bg-<page>，设置里没有入口、永远无图＝整条空间线只有死底色；
// 空间主页则在用户没单独设「空间壁纸」时也只剩 --v4-bg 渐变。
// 修法（一处实现全体生效）：详情页自己的槽位（留给未来/主题）→ 空间壁纸 → 主页壁纸，
// App.tsx 的常驻背景层与 SpacePage 根容器共用这一份口径，谁先有图用谁，slot 一起返回让模糊设置跟对源头。
// 一四七〇批·链尾再补漫游壁纸兜底（用户0812「40个功能点进去要背景图+磨砂卡，类似漫游」）：
// 用户往往只给漫游配了壁纸——空间/主页槽全空时链落空＝整条空间线仍是死底色，和漫游一对比就是「纯色」。
// 漫游壁纸垫底后空间线自动长出用户亲选的那张图；显式配置（详情槽/空间/主页）照旧逐级优先，
// slot 返回 page-bg-roaming 时模糊度也跟漫游的设置走，观感与漫游页逐字一致。
import { SPACE_FEATURES } from './spaceFeatureRegistry.ts';

export const SPACE_LINE_FALLBACK_SLOTS = ['page-bg-space', 'page-bg-home', 'page-bg-roaming'] as const;
export const DETAIL_PAGE_FALLBACK_SLOTS = ['page-bg-settings', 'page-bg-home', 'page-bg-space', 'page-bg-roaming'] as const;

// 空间线详情页集合：注册表全部功能（roaming 是底栏主标签、有自己的漫游壁纸槽，排除）
// + 四个不在注册表但同属空间视觉线的二级页（记忆星图/月度回忆/问答/全局搜索）。
// 新功能进注册表即自动进这条壁纸线，不用再逐页接。
export const SPACE_LINE_EXTRA_PAGES = ['memory-starmap', 'monthly-capsule', 'qa', 'search'] as const;
export const SPACE_LINE_SUBPAGES: ReadonlySet<string> = new Set<string>([
  ...SPACE_FEATURES.map((f) => f.id).filter((id) => id !== 'roaming'),
  ...SPACE_LINE_EXTRA_PAGES,
]);

/** 按回落链取第一张有效壁纸；全空时 image=''、slot=链首（背景层对空图渲染 null，行为与旧版一致）。 */
export function pickSpaceLineBg(
  getImg: (slot: string) => string,
  ownSlot?: string,
): { image: string; slot: string } {
  const chain: string[] = [];
  if (ownSlot && !(SPACE_LINE_FALLBACK_SLOTS as readonly string[]).includes(ownSlot)) chain.push(ownSlot);
  chain.push(...SPACE_LINE_FALLBACK_SLOTS);
  for (const slot of chain) {
    const image = getImg(slot);
    if (image) return { image, slot };
  }
  return { image: '', slot: chain[0] };
}

/**
 * 通用详情页壁纸：空间功能继续使用空间线口径；其余详情页优先自己的专属槽位，
 * 再依次借用设置、主页、空间、漫游壁纸。这样设置里点开的连接/角色/备份等页面，
 * 以及其它二级页，都能稳定得到同一张可调模糊的背景图，而不需要逐页接线。
 */
export function pickDetailPageBg(
  getImg: (slot: string) => string,
  page: string,
  ownSlot?: string,
): { image: string; slot: string } {
  if (SPACE_LINE_SUBPAGES.has(page)) return pickSpaceLineBg(getImg, ownSlot);

  const chain: string[] = [];
  if (ownSlot && !(DETAIL_PAGE_FALLBACK_SLOTS as readonly string[]).includes(ownSlot)) chain.push(ownSlot);
  chain.push(...DETAIL_PAGE_FALLBACK_SLOTS);
  for (const slot of chain) {
    const image = getImg(slot);
    if (image) return { image, slot };
  }
  return { image: '', slot: chain[0] };
}
