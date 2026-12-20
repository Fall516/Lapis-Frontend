// 一〇一七批·B1：漫游设置页三组（这趟可以做什么 / 出门时的附加能力 / 预留额度）共用的一套版式。
// 用户 10-17：活动多选下拉本身好，但下方明信片、随机醒来、查岗、锁机、预留额度堆在一起显得乱——
// 统一成「同款分组头 + 同款卡片 + 行式（标签左、控件右）」。只是类名，不含任何开关语义/默认值/保存逻辑；
// 全部是 Tailwind 局部类，不进全局 CSS，不影响键盘期聊天区。
/** 分组头：整行可点的折叠按钮；标题左、摘要+箭头右。 */
export const ROAM_GROUP_HEAD = 'w-full flex items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 bg-brown-light/[0.07] text-left active:scale-[0.99] transition';
/** 分组头标题：比行标题（12px 常规）略重一级。 */
export const ROAM_GROUP_TITLE = 'text-[12px] font-medium tracking-wide text-brown/80';
/** 分组头右侧摘要。 */
export const ROAM_GROUP_SUMMARY = 'inline-flex items-center gap-1 text-[9px] text-brown-light/45 shrink-0';
/** 分组卡片：同样的描边、圆角、底色与内边距；行与行之间一条细分隔线。 */
export const ROAM_GROUP_CARD = 'rounded-xl border border-brown-light/[0.12] dark:border-white/[0.07] bg-cream/25 dark:bg-white/[0.025] px-3 divide-y divide-brown-light/[0.1] dark:divide-white/[0.06]';
/** 卡片里的一行：统一上下留白。 */
export const ROAM_GROUP_ROW = 'py-2.5';
/** 一〇一七批·教程折叠行（查岗「误删了？」/锁屏「第一次用」）：用户要求弱化存在感——不做卡片（无描边无底色），
 *  小号低透明度文字行；展开后的正文照旧。用随主题翻转的 brown-light 字色（夜间 cream 是深色底色 token，不能当字色），hover/展开时稍微提亮。 */
export const ROAM_QUIET_DETAILS = 'group/quiet px-0.5';
export const ROAM_QUIET_SUMMARY = 'cursor-pointer select-none w-fit text-[9.5px] leading-relaxed text-brown-light/50 dark:text-brown-light/45 hover:text-brown-light/75 group-open/quiet:text-brown-light/70 transition-colors';
