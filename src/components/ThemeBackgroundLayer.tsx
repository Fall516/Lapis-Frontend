import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useImageBlur } from '../stores/appStore';
import { preloadThemeImage } from '../utils/themeImagePreload';
import { resolveThemeRipple } from '../utils/themeMotion';
import { isKoreanDotWallpaper } from '../utils/themeAssets';

interface ThemeBackgroundLayerProps {
  image?: string;
  slot: string;
  opacity?: number;
  className?: string;
  viewport?: boolean;
  active?: boolean;
  stackClass?: string;
  /** 三四七〇批（05:42追补定稿为叠加）：加糊值（px），叠加在该槽位用户自设模糊之上——
   *  空间线"信息越密背景越糊"的密度默认由调用方按页面传入。叠加而非取大值：这样「页面底图」
   *  区五根每图模糊杆在空间线上也全程线性可调（取大值会造出死区）；不传/0 = 完全跟随槽位设置。 */
  blurBoostPx?: number;
}

type CoverBox = { width: number; height: number };

function isKeyboardTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLTextAreaElement) return !target.disabled && !target.readOnly;
  if (target.isContentEditable) return true;
  if (!(target instanceof HTMLInputElement) || target.disabled || target.readOnly) return false;
  return !['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'].includes(target.type);
}

/**
 * 只处理主题底图本身。模糊发生在独立绝对图层上，页面文字、卡片和按钮不会一起变糊；
 * 额外向四边放大 blur + 2px，避免 Safari 在滤镜边缘露出底色白缝。
 */
export function ThemeBackgroundLayer({ image, slot, opacity = 1, className = '', viewport = false, active = true, stackClass = '-z-[1]', blurBoostPx = 0 }: ThemeBackgroundLayerProps) {
  const slotBlurPx = useImageBlur(slot);
  const blurPx = slotBlurPx + Math.max(0, blurBoostPx);
  // 普通页面主底图由这里冻结 cover；聊天底图必须排除。聊天页已有完整的键盘画布、基线和
  // 收起预锁逻辑，若这里再监听 focusout 并释放 stableBox，就会在点背景/发送收键盘时形成
  // 第二套几何源，造成底图先后按两个画布重算而抽动。栏位小图不是 z-0，也不参与冻结。
  const freezeCoverOnKeyboard = stackClass === 'z-0' && slot !== 'chat-bg';
  const [displayedImage, setDisplayedImage] = useState(image || '');
  const hostRef = useRef<HTMLDivElement>(null);
  const stableBoxRef = useRef<CoverBox | null>(null);
  const focusBaselineRef = useRef<CoverBox | null>(null);
  const textFocusRef = useRef(false);
  const releasePendingRef = useRef(false);
  const [stableBox, setStableBox] = useState<CoverBox | null>(null);
  const hasDisplayedImage = Boolean(displayedImage);
  const koreanDot = isKoreanDotWallpaper(displayedImage);
  const ripple = resolveThemeRipple(displayedImage);
  const [readyRipple, setReadyRipple] = useState('');
  useEffect(() => {
    if (!image) { setDisplayedImage(''); return; }
    let alive = true;
    // 首张图立即交给 CSS 加载，不能先露半秒纯色；换图时则保留上一张，直到新图确实可用。
    setDisplayedImage((current) => current || image);
    const prepare = async () => {
      for (const delay of [0, 500, 1400]) {
        if (delay) await new Promise((resolve) => globalThis.setTimeout(resolve, delay));
        if (!alive) return;
        if (await preloadThemeImage(image, 2600)) {
          if (alive) setDisplayedImage(image);
          return;
        }
      }
      // 三次都没等到就继续保留旧图；下次网络/主题变化仍会重新尝试，不会缓存永久失败。
    };
    void prepare();
    return () => { alive = false; };
  }, [image]);
  useEffect(() => {
    const nextRipple = ripple?.image || '';
    setReadyRipple('');
    if (!nextRipple) return;
    let alive = true;
    // 先让主底图到位，再在浏览器缓存里准备仅约 26~32KB 的水光层；失败时保留静态底图，不影响可用性。
    void preloadThemeImage(nextRipple, 4000).then((ready) => {
      if (alive && ready) setReadyRipple(nextRipple);
    });
    return () => { alive = false; };
  }, [ripple?.image]);

  useLayoutEffect(() => {
    if (!freezeCoverOnKeyboard) {
      stableBoxRef.current = null;
      focusBaselineRef.current = null;
      textFocusRef.current = false;
      releasePendingRef.current = false;
      setStableBox(null);
      return;
    }
    const host = hostRef.current;
    if (!host) return;
    const timers = new Set<number>();
    const readBox = (): CoverBox | null => {
      const width = Math.round(host.clientWidth);
      const height = Math.round(host.clientHeight);
      return width > 0 && height > 0 ? { width, height } : null;
    };
    const publish = (box: CoverBox, force = false) => {
      const current = stableBoxRef.current;
      const widthChanged = !current || Math.abs(box.width - current.width) >= 48;
      // 六一五〇批·键盘过渡帧守卫（用户0910「点开输入框之后背景图又缩放」的通用病根）：
      // iOS 的 resize/focus 派发顺序不固定，键盘会先把容器压矮、focus 事件后到。只要
      // 「输入框世界」已成立（React 聚焦态，或原生 activeElement 已经是输入框），同宽却
      // 明显变矮的这一帧就绝不写进 cover 基准——否则底图立刻按矮盒重裁，用户看到的就是
      // 「点开输入框背景放大」。宽度真变（转屏）不受限；收起时仍由 focusout 释放链恢复。
      if (current && !widthChanged && !releasePendingRef.current
        && box.height < current.height - 24
        && (textFocusRef.current || isKeyboardTextField(document.activeElement))) return;
      if (!force && textFocusRef.current && !widthChanged) return;
      if (!force && releasePendingRef.current && !widthChanged) {
        const baseline = focusBaselineRef.current || current;
        // focusout 比键盘收起动画早：缩水画布不能成为新的 cover 基准。
        if (baseline && box.height < baseline.height - 24) return;
        releasePendingRef.current = false;
      }
      if (!force && current && current.width === box.width && current.height === box.height) return;
      stableBoxRef.current = box;
      setStableBox(box);
    };
    const measure = (force = false) => {
      const box = readBox();
      if (box) publish(box, force);
    };
    const later = (delay: number, fn: () => void) => {
      const id = window.setTimeout(() => { timers.delete(id); fn(); }, delay);
      timers.add(id);
    };
    const onFocusIn = (event: FocusEvent) => {
      if (!isKeyboardTextField(event.target)) return;
      const box = readBox();
      if (box) {
        const current = stableBoxRef.current;
        // 聚焦事件若比键盘压矮晚到，这一帧的矮盒不是无键盘基准，必须留给上一版。
        const lateShrink = !!current
          && Math.abs(box.width - current.width) < 48
          && box.height < current.height - 24;
        publish(box, true);
        if (!lateShrink) focusBaselineRef.current = box;
      }
      textFocusRef.current = true;
      releasePendingRef.current = false;
    };
    const onFocusOut = () => {
      later(0, () => {
        if (isKeyboardTextField(document.activeElement)) return;
        textFocusRef.current = false;
        releasePendingRef.current = true;
        // 覆盖 iOS 键盘的多段收起动画；每次只在恢复到原高度后才会发布。
        for (const delay of [80, 320, 760, 1400]) later(delay, () => measure());
      });
    };
    const onResize = () => measure();
    const onOrientation = () => later(120, () => measure(true));
    measure(true);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    observer?.observe(host);
    window.addEventListener('resize', onResize, { passive: true });
    window.visualViewport?.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('orientationchange', onOrientation, { passive: true });
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    return () => {
      observer?.disconnect();
      timers.forEach((id) => window.clearTimeout(id));
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onOrientation);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
    };
  }, [freezeCoverOnKeyboard, hasDisplayedImage]);
  if (!displayedImage) return null;

  const bleed = blurPx > 0 ? blurPx + 2 : 0;
  const style: CSSProperties & { '--theme-bg-bleed'?: string } = {
    ...(stableBox
      ? { top: -bleed, left: -bleed, width: stableBox.width + bleed * 2, height: stableBox.height + bleed * 2 }
      : { inset: -bleed }),
    '--theme-bg-bleed': `${bleed}px`,
    backgroundImage: `url(${displayedImage})`,
    backgroundSize: koreanDot ? '62px 62px' : 'cover',
    backgroundPosition: koreanDot ? 'center top' : 'center',
    backgroundRepeat: koreanDot ? 'repeat' : 'no-repeat',
    filter: blurPx > 0 ? `blur(${blurPx}px)` : undefined,
    transform: blurPx > 0 ? 'translateZ(0)' : undefined,
  };

  // 透明度落在整个底图容器，主题自带的水波也会同步淡出；否则滑到 0 时主图消失，
  // 水波仍悬在正文后面，看起来就不像“背景图片完全透明”。
  return (
    <div
      ref={hostRef}
      className={`${viewport ? 'fixed' : 'absolute'} inset-0 ${stackClass} overflow-hidden pointer-events-none ${className}`}
      style={{ opacity: active ? opacity : 0 }}
      aria-hidden="true"
      data-theme-bg-layer={slot}
    >
      <div className="absolute" style={style} data-theme-bg-slot={slot} data-theme-bg-blur={blurPx}
        data-theme-wallpaper-pattern={koreanDot ? 'korean-dot' : undefined} />
      {ripple && readyRipple === ripple.image && (
        <div
          className="theme-water-ripple"
          style={{ backgroundImage: `url(${ripple.image})` }}
          data-theme-water-ripple={ripple.mode}
          data-theme-water-ripple-asset={ripple.image}
        />
      )}
    </div>
  );
}
