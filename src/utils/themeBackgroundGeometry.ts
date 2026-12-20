export interface WallpaperCanvasInput {
  imageWidth: number;
  imageHeight: number;
  canvasWidth: number;
  canvasHeight: number;
  stripTop?: number;
}

export interface WallpaperCanvasGeometry {
  renderWidth: number;
  renderHeight: number;
  renderTop: number;
  backgroundSize: string;
  canvasBackgroundPosition: string;
  stripBackgroundPosition: string;
}

const cssNumber = (value: number) => String(Math.round(value * 100) / 100);

/**
 * 让同一张短图或纵向长图先按完整页面 cover 一次，再让 iOS 键盘过渡带
 * 读取同一画布的下半段。过渡带不能自己重新 cover，否则会换裁切、露纯色底。
 */
export function resolveWallpaperCanvasGeometry(input: WallpaperCanvasInput): WallpaperCanvasGeometry | null {
  const { imageWidth, imageHeight, canvasWidth, canvasHeight } = input;
  if (![imageWidth, imageHeight, canvasWidth, canvasHeight].every((value) => Number.isFinite(value) && value > 0)) return null;

  const scale = Math.max(canvasWidth / imageWidth, canvasHeight / imageHeight);
  const renderWidth = imageWidth * scale;
  const renderHeight = imageHeight * scale;
  const renderTop = (canvasHeight - renderHeight) / 2;
  const stripTop = Math.max(0, Number(input.stripTop) || 0);

  return {
    renderWidth,
    renderHeight,
    renderTop,
    backgroundSize: `${cssNumber(renderWidth)}px ${cssNumber(renderHeight)}px`,
    canvasBackgroundPosition: `center ${cssNumber(renderTop)}px`,
    stripBackgroundPosition: `center ${cssNumber(renderTop - stripTop)}px`,
  };
}
