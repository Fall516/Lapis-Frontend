// 一〇一七批·B3 弹窗规格（用户 10-16 直令：只许两种）。
// ① 全局弹窗：居中 + 整屏磨砂模糊（.pgy-overlay，不变暗）+ 弹窗本体半透明磨砂（.modal-sheet）。
// ② 聊天页顶部悬挂：半透明磨砂卡，不模糊背景（TOP_NOTICE_CARD），整宽贴顶横条走 .pgy-top-float 家族。
// 禁止 bg-black/NN 一类「背景变暗」第三种样式。新弹窗直接拼这些常量；z-index 由调用点追加。

/** ① 全局弹窗底层（居中）。 */
export const MODAL_ROOT = 'fixed inset-0 flex items-center justify-center p-4 pgy-overlay';
/** ① 全局弹窗本体：半透明磨砂纸面。 */
export const MODAL_SHEET = 'relative w-full modal-sheet backdrop-blur-xl rounded-2xl border modal-line';
/** ① 三档尺寸：确认 320px / 信息表单 384px / 编辑器 448px。 */
export const MODAL_SIZE = {
  confirm: 'max-w-xs p-5 pt-14 space-y-4',
  panel: 'max-w-sm p-5 space-y-4 max-h-[85dvh] overflow-y-auto',
  editor: 'max-w-md max-h-[85dvh] flex flex-col overflow-hidden',
} as const;

/** ② 聊天页顶部悬挂卡（维护/换窗/压缩/实时流程四类提示共用的几何、玻璃与排版）。 */
export const TOP_NOTICE_CARD = 'pointer-events-auto fixed left-3 right-3 mx-auto max-w-sm h-[96px] overflow-y-auto rounded-2xl border border-white/45 dark:border-accent/25 bg-white/70 dark:bg-[#171512]/70 backdrop-blur-xl supports-[backdrop-filter]:bg-white/55 supports-[backdrop-filter]:dark:bg-[#171512]/55 shadow-[0_14px_45px_rgba(61,48,37,0.24)] p-3.5 animate-fade-in';
/** ② 顶部悬挂卡的统一基线：安全区下 3.4rem。 */
export const TOP_NOTICE_TOP = 'calc(env(safe-area-inset-top,0px) + 3.4rem)';
