export type PageTransitionKind = 'tab' | 'push' | 'pop';

const MAIN_PAGES = new Set(['home', 'roaming', 'chat', 'space', 'settings']);

let cancelTransition: (() => void) | null = null;
let transitionToken = 0;

export function pageTransitionKind(from: string, to: string, back = false): PageTransitionKind {
  if (back) return 'pop';
  if (MAIN_PAGES.has(from) && MAIN_PAGES.has(to)) return 'tab';
  if (MAIN_PAGES.has(to)) return 'pop';
  return 'push';
}

function pageMotionAllowed(doc: Document): boolean {
  if (doc.hidden || doc.documentElement.classList.contains('motion-off')) return false;
  if (doc.body?.classList.contains('kb-open')) return false;
  try {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  } catch { /* matchMedia 缺失时继续走能力探测 */ }
  return true;
}

/**
 * 把全站 setPage/goBack 收到一条转场总线。
 * 六二一〇真机纠错：禁止把整页（尤其长聊天和 backdrop-filter 卡片）交给 View Transitions
 * 栅格化。iOS 会在快照期丢实时磨砂、把旧新正文交叉显示，还会因超长纹理掉帧。
 * 六二五〇按真机反馈回退方向裁切：页面立即提交，只让透明装饰光带掠过；页面和玻璃节点
 * 始终不做 opacity/transform/clip-path/截图。键盘展开、后台页和减动模式仍直接提交。
 */
export function commitPageTransition(
  from: string,
  to: string,
  commit: () => void,
  options: { back?: boolean } = {},
): void {
  if (typeof document === 'undefined' || from === to || !pageMotionAllowed(document)) {
    commit();
    return;
  }

  cancelTransition?.();

  const root = document.documentElement;
  const token = ++transitionToken;
  const clean = () => {
    if (transitionToken !== token) return;
    delete root.dataset.pageTransition;
    delete root.dataset.pagePhase;
    cancelTransition = null;
  };
  let committed = false;
  const commitOnce = () => {
    if (committed) return;
    committed = true;
    commit();
  };

  let cleanTimer = 0;
  cancelTransition = () => {
    window.clearTimeout(cleanTimer);
    if (transitionToken === token) {
      delete root.dataset.pageTransition;
      delete root.dataset.pagePhase;
      cancelTransition = null;
    }
  };

  root.dataset.pageTransition = pageTransitionKind(from, to, !!options.back);
  commitOnce();
  if (transitionToken !== token) return;
  root.dataset.pagePhase = 'glide';
  cleanTimer = window.setTimeout(clean, 240);
}
