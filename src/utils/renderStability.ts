/**
 * 移动端渲染稳定器：只管理浏览器显示预算，不读写业务数据。
 *
 * - 触屏设备与低资源设备启用 render-budget，交给 CSS 收束实时磨砂层；
 * - 任意滚动容器滚动、窗口或 visualViewport 改变时，只暂停纯装饰动画；
 * - 页面前后台切换时不触碰 #root 的透明度、will-change、背景或合成层；
 * - 常驻静态底板只负责兜住 WebView 默认白底，不覆盖也不重采样现有内容。
 *
 * 不使用逐帧采样、PerformanceObserver 或轮询，避免“性能监控本身制造卡顿”。
 */

type NavigatorWithMemory = Navigator & { deviceMemory?: number };

const root = document.documentElement;
const nav = navigator as NavigatorWithMemory;
const normalizedResumeColors = new Map<string, string>();
const normalizeResumeColor = (color: string) => {
  let normalized = normalizedResumeColors.get(color);
  if (normalized === undefined) {
    const style = document.createElement('span').style;
    style.backgroundColor = color;
    normalized = style.backgroundColor;
    normalizedResumeColors.set(color, normalized);
  }
  return normalized;
};

const appleTouch = /iPad|iPhone|iPod/i.test(nav.userAgent)
  || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
const coarsePointer = (() => {
  try { return window.matchMedia('(pointer: coarse)').matches; }
  catch { return nav.maxTouchPoints > 0; }
})();
const lowMemory = typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 4;
const lowCoreCount = typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 4;

root.classList.toggle('render-budget', appleTouch || coarsePointer || lowMemory || lowCoreCount);

let settleTimer: number | undefined;

const finishSettling = () => {
  if (settleTimer !== undefined) window.clearTimeout(settleTimer);
  settleTimer = undefined;
  if (root.classList.contains('ui-settling')) root.classList.remove('ui-settling');
};

const markSettling = () => {
  if (document.visibilityState !== 'visible') return;
  root.classList.add('ui-settling');
  if (settleTimer !== undefined) window.clearTimeout(settleTimer);
  settleTimer = window.setTimeout(finishSettling, 180);
};

const prepareResumePaint = () => {
  // 底板常驻在 React 根节点下面。离开前台前写一次颜色快照；回到前台时再对账一次——
  // 隐藏期间主题/时间氛围可能已经换色，而回前台第一拍 WebKit 若丢弃已经合成好的
  // backdrop-filter/壁纸表面，露出来的只有这张底板，旧快照就会变成用户看到的白屏。
  // 只在颜色真的改变时写入；绝不再给 html/body/#root 加类或强制布局，否则 WebKit
  // 会丢弃已经合成好的 backdrop-filter 表面，回来时就会先露壁纸、再重画气泡和磨砂。
  const inlineBackground = root.style.getPropertyValue('background-color').trim().toLowerCase();
  const transparentShell = root.classList.contains('pgy-game-overlay') || inlineBackground === 'transparent';
  if (transparentShell) return;

  // 只消费开屏或 Layout 已选好的日夜底色，不在生命周期事件中重新判色、盖住内容或定时还色。
  const resumeColor = root.style.getPropertyValue('--pgy-resume-paint-color').trim()
    || (root.classList.contains('dark') ? '#101011' : '#ffffff');
  if (root.style.getPropertyValue('--pgy-resume-paint-color').trim() !== resumeColor) {
    root.style.setProperty('--pgy-resume-paint-color', resumeColor);
  }
  let underlay = document.getElementById('pgy-resume-underlay');
  if (!(underlay instanceof HTMLElement)) {
    // 静态 HTML 保证常驻；任何路径误删或旧缓存丢元素时，回到 React 根节点下方原位重建。
    const rootNode = document.getElementById('root');
    if (rootNode instanceof HTMLElement && rootNode.parentNode) {
      underlay = document.createElement('div');
      underlay.id = 'pgy-resume-underlay';
      underlay.setAttribute('aria-hidden', 'true');
      rootNode.parentNode.insertBefore(underlay, rootNode);
    }
  }
  if (underlay instanceof HTMLElement && underlay.style.backgroundColor !== normalizeResumeColor(resumeColor)) {
    underlay.style.backgroundColor = resumeColor;
  }
};

// 审计 P2：Layout 的 useLayoutEffect 在下一拍才把主题色写回同一枚变量，visibilitychange
// 可能先到，同步对账只能读到后台期间的旧色。观察根元素行内 style 属性，两枚关键变量一旦
// 真的变值（含 Layout 的异步写入）就立刻补一次底板对账——事件驱动，零轮询、不读布局。
let lastResumePaintColor = root.style.getPropertyValue('--pgy-resume-paint-color').trim();
let lastRootBackground = root.style.getPropertyValue('background-color').trim().toLowerCase();

const reconcileStyleChange = () => {
  const resumeColor = root.style.getPropertyValue('--pgy-resume-paint-color').trim();
  const rootBackground = root.style.getPropertyValue('background-color').trim().toLowerCase();
  if (resumeColor === lastResumePaintColor && rootBackground === lastRootBackground) return;
  lastResumePaintColor = resumeColor;
  lastRootBackground = rootBackground;
  prepareResumePaint();
};

// attributeFilter 只收 style：类名与子树变更不唤醒观察器，记录里也只看属性级变更。
const resumeStyleObserver = typeof MutationObserver !== 'undefined'
  ? new MutationObserver((records) => {
      for (const mutation of records) {
        if (mutation.type === 'attributes' && mutation.attributeName === 'style') {
          reconcileStyleChange();
          break;
        }
      }
    })
  : null;
resumeStyleObserver?.observe(root, { attributes: true, attributeFilter: ['style'] });

// 首屏模式已由内联启动脚本选定，趁页面装载时初始化底板，避免第一次离开应用时才改整屏样式。
if (root.style.getPropertyValue('--pgy-resume-paint-color').trim()) prepareResumePaint();

const applyVisibility = () => {
  if (document.visibilityState !== 'visible') {
    prepareResumePaint();
    finishSettling();
    return;
  }
  // 回前台第一拍就把底板重新对账到当前主题色；只写底板，不碰 #root 的透明度和背景。
  // 主题变量若由 React 在下一拍才写，同帧补一次 rAF 对账（只一次、不循环）；更晚的
  // 异步写入由上面的 style 观察器接住。
  prepareResumePaint();
  if (typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(() => prepareResumePaint());
  }
};

// capture=true 才能接住 Space/Chat 等内部滚动容器；监听器全为 passive，不阻塞手势。
document.addEventListener('scroll', markSettling, { passive: true, capture: true });
window.addEventListener('resize', markSettling, { passive: true });
window.visualViewport?.addEventListener('resize', markSettling, { passive: true });
window.visualViewport?.addEventListener('scroll', markSettling, { passive: true });
document.addEventListener('visibilitychange', applyVisibility);
window.addEventListener('pagehide', () => {
  prepareResumePaint();
  finishSettling();
}, { passive: true });

// 冷启动直接落在后台（例如后台标签打开）才补一次离开动作；前台首拍不写底板，
// 交给 CSS 回退链用开屏色负责，避免把尚未解析的主题变量写死成行内色。
if (document.visibilityState !== 'visible') applyVisibility();
