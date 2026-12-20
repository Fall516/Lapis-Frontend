import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Maximize2, Pause, Play, Rotate3D, X, ZoomIn } from 'lucide-react';
import * as THREE from 'three';
import {
  createDatumPappus,
  createFlyingSeeds,
  createMemoryOrbitPlanet,
  createMemoryPlanetTexture,
  disposeObject3D,
  type FlyingGlobeSeed,
  type GlobePalette,
} from './starlightGlobeModel';
import { nextWebglRetryAttempt } from './starlightWebglRetry';
import { captureDepartingSeed, seedDepartureFrame, seedDeparturePosition } from './starlightSeedDeparture';
import { seedLanePoint, seedRestAngle, seedHover } from './starlightSeedLane';
import { buildSeedClusters } from './starlightSeedClusters';
import { readingComposition } from './starlightReadingLayout';
import { createFallFrameClock } from './starlightFrameClock';
import { createSeedReleaseGate, seedEntryProgress } from './starlightSeedBatch';
import { captureFallFrame, handoffFallScene, waitForFallPrograms, type FallSceneContinuity, type FallSceneFrame } from './starlightSceneHandoff';
import { createCosmicFlow } from './starlightCosmicFlow';
import { createHeroRingMotion, planetFocusScale } from './starlightSceneComposition';

export interface FallSphereDatum {
  id?: string | number;
  label: string;
  value: number;
  color?: string;
  detail?: string;
  details?: string[];
  children?: FallSphereDatum[];
  aggregateOnly?: boolean;
}

interface Props {
  items: FallSphereDatum[];
  center?: string | number;
  centerSub?: string;
  accent?: string;
  className?: string;
  compact?: boolean;
  ariaLabel?: string;
  loading?: boolean;
  caption?: string;
  contextText?: string;
  contextDetails?: string[];
  onSelect?: (item: FallSphereDatum) => void;
}

type Point3 = { x: number; y: number; z: number };
export type FallViewLevel = 'universe' | 'planet' | 'cluster' | 'memory';
type DepthLayer = 'near' | 'mid' | 'far';
export type UniverseLayout = {
  cluster: 0 | 1 | 2;
  depthLayer: DepthLayer;
  center: Point3;
  radiusX: number;
  radiusY: number;
  inclination: number;
  yaw: number;
  phase: number;
  orbitSpeed: number;
  spinSpeed: number;
  labelTilt: number;
};
type PositionedDatum = {
  id: string;
  item: FallSphereDatum;
  point: Point3;
  share: number;
  scale: number;
  orbit: number;
  code: string;
  layout: UniverseLayout;
};
type MemoryIndexEntry = {
  id: string;
  code: string;
  label: string;
  detail: string;
  sourceKind: 'record' | 'summary';
  item?: FallSphereDatum;
};
type PickTarget = { id: string; memoryIndex?: number };
type DOMRectLike = { left: number; right: number; top: number; bottom: number };

const TAU = Math.PI * 2;
const MEMORY_SATELLITE_LIMIT = 5;
const MEMORY_SATELLITE_POOL = 20;
const DEPTH_SCALE: Record<DepthLayer, number> = { near: 1.18, mid: .67, far: .28 };
const COMPOSITION_ANCHORS = [
  { x: -4.55, y: -1.35, z: .78, scale: .62, driftX: .28, driftY: .13, phase: .2, speed: .17 },
  { x: 3.38, y: 1.42, z: .12, scale: .38, driftX: .2, driftY: .16, phase: 1.4, speed: .12 },
  { x: 5.72, y: -.38, z: -1.78, scale: .16, driftX: .34, driftY: .12, phase: 2.1, speed: .09 },
  { x: -2.76, y: 1.82, z: -.58, scale: .29, driftX: .2, driftY: .14, phase: 3.2, speed: .14 },
  { x: 4.16, y: -1.58, z: .46, scale: .47, driftX: .26, driftY: .12, phase: 4.4, speed: .11 },
  { x: .86, y: 2.66, z: -2.28, scale: .21, driftX: .18, driftY: .12, phase: 5.2, speed: .08 },
  { x: -5.72, y: .22, z: .52, scale: .34, driftX: .22, driftY: .17, phase: 2.7, speed: .1 },
  { x: 1.34, y: -2.55, z: -1.24, scale: .13, driftX: .2, driftY: .11, phase: 5.8, speed: .07 },
] as const;

function hash01(value: string, salt = 0): number {
  let hash = 2166136261 ^ salt;
  for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  // FNV 后再做雪崩混合，避免 category-1/category-2 这类相邻 ID 得到近乎相同的相位。
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 4294967295;
}

function hashToken(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(36);
}

function stableKey(item: FallSphereDatum): string {
  return String(item.id ?? item.label).normalize('NFKC');
}

function stableContentKey(item: FallSphereDatum): string {
  const childKeys = item.children?.map(stableKey).join('|') || '';
  return [stableKey(item), item.detail || '', item.details?.[0] || '', childKeys].join('::').normalize('NFKC');
}

function datumSceneToken(item: FallSphereDatum): unknown[] {
  return [
    item.id ?? null,
    item.label,
    item.value,
    item.color ?? null,
    item.detail ?? null,
    item.details ?? null,
    item.aggregateOnly === true,
    item.children?.map(datumSceneToken) ?? null,
  ];
}

export function buildFallSceneSignature(items: FallSphereDatum[]): string {
  return JSON.stringify(items.map(datumSceneToken));
}

function useStableValueBySignature<T>(value: T, signature: string): T {
  const stable = useRef<{ signature: string; value: T }>({ signature, value });
  if (stable.current.signature !== signature) stable.current = { signature, value };
  return stable.current.value;
}

/** 三个偏心、异轴、可出框的轨道簇；同一个稳定 ID 永远落回同一个宇宙位置。 */
export function buildUniverseLayout(key: string): UniverseLayout {
  // 字段后缀用于打散同一短前缀 ID 的相关性；例如 category-1..8 不能全部坍缩到同一簇。
  const cluster = Math.min(2, Math.floor(hash01(key + '|cluster', 19) * 3)) as 0 | 1 | 2;
  const depthIndex = Math.min(2, Math.floor(hash01(key + '|depth', 23) * 3));
  const depthLayer = (['near', 'mid', 'far'] as const)[depthIndex];
  const phase = hash01(key + '|phase', 31) * TAU;
  const radiusX = [3.45, 5.25, 7.15][cluster] * (.9 + hash01(key + '|radius-x', 37) * .18);
  const radiusY = [1.18, 2.24, 3.28][cluster] * (.88 + hash01(key + '|radius-y', 41) * .2);
  return {
    cluster,
    depthLayer,
    center: [
      { x: -1.15, y: .22, z: .12 },
      { x: .55, y: -.46, z: -.28 },
      { x: 1.34, y: .66, z: -.72 },
    ][cluster],
    radiusX,
    radiusY,
    inclination: [-32, 18, 56][cluster] * Math.PI / 180,
    yaw: ([-10, 24, -18][cluster] + (hash01(key + '|yaw', 43) - .5) * 8) * Math.PI / 180,
    phase,
    orbitSpeed: .018 + hash01(key + '|orbit-speed', 47) * .026 + cluster * .006,
    spinSpeed: .16 + hash01(key + '|spin-speed', 53) * .28,
    labelTilt: [-12, 8, 17][cluster],
  };
}

function orbitPoint(layout: UniverseLayout, angle = layout.phase): Point3 {
  const vector = new THREE.Vector3(
    Math.cos(angle) * layout.radiusX,
    Math.sin(angle) * layout.radiusY,
    Math.sin(angle * 1.73 + layout.cluster) * (.34 + layout.cluster * .22),
  );
  vector.applyEuler(new THREE.Euler(layout.inclination, layout.yaw, layout.inclination * -.42, 'XYZ'));
  vector.add(new THREE.Vector3(layout.center.x, layout.center.y, layout.center.z));
  return { x: vector.x, y: vector.y, z: vector.z };
}

function colorOf(value: string | undefined, fallback: string): THREE.Color {
  try { return new THREE.Color(value || fallback); } catch { return new THREE.Color(fallback); }
}

function glowTexture(isDark: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const context = canvas.getContext('2d');
  if (context) {
    const gradient = context.createRadialGradient(48, 48, 0, 48, 48, 48);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(.12, isDark ? 'rgba(232,238,255,.88)' : 'rgba(255,255,255,.9)');
    gradient.addColorStop(.42, isDark ? 'rgba(106,124,202,.18)' : 'rgba(154,178,213,.12)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 96, 96);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A crisp, four-point micro-star for the near field. The large radial glow
 * texture is reserved for distant light; using it on foreground dust produced
 * the soft white blobs that looked like mildew on dark screens. */
function crispMicroStarTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const context = canvas.getContext('2d');
  if (context) {
    context.translate(16, 16);
    context.fillStyle = 'rgba(255,255,255,.96)';
    context.beginPath();
    context.moveTo(0, -8);
    context.lineTo(1.25, -1.25);
    context.lineTo(8, 0);
    context.lineTo(1.25, 1.25);
    context.lineTo(0, 8);
    context.lineTo(-1.25, 1.25);
    context.lineTo(-8, 0);
    context.lineTo(-1.25, -1.25);
    context.closePath();
    context.fill();
    context.fillStyle = 'rgba(255,255,255,.72)';
    context.beginPath();
    context.arc(0, 0, 1.45, 0, TAU);
    context.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

function pappusGlyphTexture(isDark: boolean, variant = 0): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const context = canvas.getContext('2d');
  if (context) {
    context.translate(48, 48);
    context.lineCap = 'round';
    context.strokeStyle = 'rgba(255,255,255,.3)';
    context.fillStyle = 'rgba(255,255,255,.94)';
    context.shadowColor = isDark ? 'rgba(213,226,255,.72)' : 'rgba(255,251,235,.68)';
    context.shadowBlur = 3;
    context.lineWidth = .42 + variant * .04;
    const hairCount = 18 + variant * 2;
    const gapCenter = .55 + variant * 1.17;
    const gapWidth = .36 + variant * .08;
    for (let index = 0; index < hairCount; index += 1) {
      const baseAngle = index / hairCount * TAU;
      const angle = baseAngle + (hash01(`hero-pappus-angle-${variant}-${index}`, 219) - .5) * .34;
      const gapDelta = Math.abs(Math.atan2(Math.sin(angle - gapCenter), Math.cos(angle - gapCenter)));
      if (gapDelta < gapWidth * .5 || hash01(`hero-pappus-drop-${variant}-${index}`, 221) < .06) continue;
      const length = 25 + hash01(`hero-pappus-length-${variant}-${index}`, 223) * 14;
      const bend = (hash01(`hero-pappus-bend-${variant}-${index}`, 227) - .5) * .42;
      context.beginPath();
      context.moveTo(Math.cos(angle) * .9, Math.sin(angle) * .9);
      context.quadraticCurveTo(
        Math.cos(angle + bend) * length * .55,
        Math.sin(angle + bend) * length * .55,
        Math.cos(angle) * length,
        Math.sin(angle) * length,
      );
      context.stroke();
      for (let dot = 0; dot < 3; dot += 1) {
        const progress = .5 + dot * .24;
        const pointAngle = angle + bend * Math.sin(progress * Math.PI) * .45;
        const radius = .62 + dot * .18 + hash01(`hero-pappus-dot-${variant}-${index}-${dot}`, 229) * .32;
        context.beginPath();
        context.arc(Math.cos(pointAngle) * length * progress, Math.sin(pointAngle) * length * progress, radius, 0, TAU);
        context.fill();
      }
    }
    context.beginPath();
    context.arc(0, 0, 1.1 + variant * .1, 0, TAU);
    context.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

function galacticMistTexture(seed: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 320;
  const context = canvas.getContext('2d');
  if (context) {
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.lineCap = 'round';
    context.globalCompositeOperation = 'lighter';
    // Keep the galaxy as a set of fine, directional traces. A blurred brush
    // turned each sprite into a pale circular blotch on a phone-sized view.
    for (let band = 0; band < 14; band += 1) {
      const y = 154 + (hash01(`mist-band-y-${seed}-${band}`, 163) - .5) * 92;
      const lift = (hash01(`mist-band-lift-${seed}-${band}`, 167) - .5) * 100;
      context.beginPath();
      context.moveTo(-42, y + 38);
      context.bezierCurveTo(
        118, y - lift * .42,
        386, y + lift,
        684, y - 34,
      );
      context.strokeStyle = `rgba(255,255,255,${(.018 + hash01(`mist-band-alpha-${seed}-${band}`, 173) * .038).toFixed(3)})`;
      context.lineWidth = .7 + hash01(`mist-band-width-${seed}-${band}`, 179) * 2.8;
      context.stroke();
    }
    // Sparse micro-points retain depth without the wet, mould-like circles.
    for (let index = 0; index < 760; index += 1) {
      const x = hash01(`mist-speck-x-${seed}-${index}`, 181) * canvas.width;
      const axis = 158 + Math.sin(x / canvas.width * TAU * 1.34 + seed * .7) * 42;
      const spread = (hash01(`mist-speck-spread-${seed}-${index}`, 191) - .5)
        * (24 + Math.pow(hash01(`mist-speck-cloud-${seed}-${index}`, 193), 2) * 96);
      const y = axis + spread;
      const alpha = .018 + hash01(`mist-speck-alpha-${seed}-${index}`, 197) * .085;
      const radius = .16 + Math.pow(hash01(`mist-speck-size-${seed}-${index}`, 199), 2) * .72;
      context.fillStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
      context.beginPath();
      context.arc(x, y, radius, 0, TAU);
      context.fill();
      if (index % 9 === 0) {
        context.strokeStyle = `rgba(255,255,255,${(alpha * .72).toFixed(3)})`;
        context.lineWidth = .42;
        context.beginPath();
        context.moveTo(x - 2.2, y);
        context.lineTo(x + 2.2, y);
        context.stroke();
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

function softPappusTuftTexture(isDark: boolean, compact: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const context = canvas.getContext('2d');
  if (context) {
    context.translate(48, 48);
    context.lineCap = 'round';
    const mist = context.createRadialGradient(0, 0, 1, 0, 0, 40);
    mist.addColorStop(0, isDark ? 'rgba(255,255,250,.2)' : 'rgba(255,253,246,.34)');
    mist.addColorStop(.34, isDark ? 'rgba(243,246,255,.105)' : 'rgba(255,252,242,.2)');
    mist.addColorStop(.72, isDark ? 'rgba(225,234,255,.035)' : 'rgba(247,247,236,.055)');
    mist.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = mist;
    context.fillRect(-48, -48, 96, 96);
    context.shadowColor = isDark ? 'rgba(235,241,255,.44)' : 'rgba(255,252,240,.72)';
    context.shadowBlur = compact ? 5.4 : 4.6;
    for (let hair = 0; hair < 7; hair += 1) {
      if (hair === 4) continue;
      const angle = -.58 + hair / 7 * TAU + (hash01(`soft-tuft-angle-${hair}`, 223) - .5) * .18;
      const length = 16 + hash01(`soft-tuft-${hair}`, 227) * 13;
      const bend = (hash01(`soft-tuft-bend-${hair}`, 233) - .5) * .34;
      context.strokeStyle = isDark ? 'rgba(255,255,252,.42)' : 'rgba(255,255,248,.42)';
      context.lineWidth = isDark ? .88 : .68;
      context.beginPath();
      context.moveTo(0, 0);
      context.quadraticCurveTo(Math.cos(angle + bend) * length * .52, Math.sin(angle + bend) * length * .52, Math.cos(angle) * length, Math.sin(angle) * length);
      context.stroke();
    }
    context.beginPath();
    context.arc(0, 0, .9, 0, TAU);
    context.fillStyle = isDark ? 'rgba(255,255,250,.48)' : 'rgba(255,253,246,.4)';
    context.fill();
    context.shadowBlur = compact ? 5.8 : 5;
    context.fillStyle = isDark ? 'rgba(255,255,252,.34)' : 'rgba(255,253,246,.3)';
    for (let index = 0; index < 2; index += 1) {
      const angle = hash01('soft-tuft-dot-angle-' + index, 239) * TAU;
      const distance = 10 + hash01('soft-tuft-dot-radius-' + index, 241) * 12;
      const radius = .65 + hash01('soft-tuft-dot-size-' + index, 251) * .45;
      context.beginPath();
      context.arc(Math.cos(angle) * distance, Math.sin(angle) * distance, radius, 0, TAU);
      context.fill();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function fmtValue(value: number): string {
  if (!Number.isFinite(value)) return '—';
  if (Math.abs(value) >= 10000) return (value / 10000).toFixed(1) + '万';
  if (Math.abs(value) >= 1000) return (value / 1000).toFixed(1) + 'k';
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export type FallSurfaceMode = 'day' | 'night';

function readPreviewSurfaceMode(): FallSurfaceMode | null {
  if (typeof document === 'undefined') return null;
  const fromDocument = document.documentElement.dataset.starlightPreviewTheme;
  const fromQuery = typeof window === 'undefined'
    ? null
    : new URLSearchParams(window.location.search).get('starlightTheme');
  const value = fromDocument || fromQuery;
  return value === 'day' || value === 'night' ? value : null;
}

function readFallSurfaceMode(): FallSurfaceMode {
  if (typeof document === 'undefined') return 'day';
  return readPreviewSurfaceMode() || (document.documentElement.classList.contains('dark') ? 'night' : 'day');
}

function motionIsReduced(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
    || document.documentElement.classList.contains('motion-off');
}

function useFallSurfaceMode(): FallSurfaceMode {
  const [mode, setMode] = useState<FallSurfaceMode>(readFallSurfaceMode);
  useEffect(() => {
    const update = () => setMode(readFallSurfaceMode());
    const observer = new MutationObserver(update);
    // Layout 的 autoNightMode、当天手动覆盖和主题按钮都只改 html.dark；
    // 星图监听同一个真源，页面跨过既有 20:00/07:00 边界时不会与外层主题打架。
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-starlight-preview-theme'] });
    document.addEventListener('visibilitychange', update);
    window.addEventListener('focus', update);
    update();
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('focus', update);
    };
  }, []);
  return mode;
}

type UniverseThemePalette = {
  page: string;
  pageDeep: string;
  accent: string;
  ambientA: string;
  ambientB: string;
  ambientC: string;
  signature: string;
};

function cleanThemeTone(value: string, fallback: string, lightness: number, saturationFloor: number, hueShift = 0): string {
  const color = colorOf(value, fallback);
  const hsl = { h: 0, s: 0, l: 0 };
  color.getHSL(hsl);
  color.setHSL((hsl.h + hueShift + 1) % 1, THREE.MathUtils.clamp(hsl.s, saturationFloor, .58), lightness);
  return '#' + color.getHexString();
}

function harmonizeThemeTone(value: string, anchorValue: string, fallback: string, lightness: number, maxHueDistance: number): string {
  const color = colorOf(value, fallback);
  const anchor = colorOf(anchorValue, fallback);
  const sourceHsl = { h: 0, s: 0, l: 0 };
  const anchorHsl = { h: 0, s: 0, l: 0 };
  color.getHSL(sourceHsl);
  anchor.getHSL(anchorHsl);
  let hueDelta = sourceHsl.h - anchorHsl.h;
  if (hueDelta > .5) hueDelta -= 1;
  if (hueDelta < -.5) hueDelta += 1;
  const hue = (anchorHsl.h + THREE.MathUtils.clamp(hueDelta, -maxHueDistance, maxHueDistance) + 1) % 1;
  color.setHSL(hue, THREE.MathUtils.clamp(sourceHsl.s * .62 + anchorHsl.s * .38, .14, .44), lightness);
  return '#' + color.getHexString();
}

function readUniverseThemePalette(fallbackAccent: string): UniverseThemePalette {
  if (typeof document === 'undefined') {
    return { page: '#d8edf0', pageDeep: '#b7d6dd', accent: fallbackAccent, ambientA: '#8cc8c6', ambientB: '#9fbde0', ambientC: '#c3a8dd', signature: fallbackAccent };
  }
  const style = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  const readOptional = (name: string) => style.getPropertyValue(name).trim();
  const page = read('--color-cream', '#d8edf0');
  const pageDeep = read('--color-cream-dark', '#b7d6dd');
  const accent = read('--color-accent', fallbackAccent);
  const rawAmbientA = readOptional('--color-ambient-a') || accent;
  const rawAmbientB = readOptional('--color-ambient-b') || accent;
  const rawAmbientC = readOptional('--color-ambient-c') || pageDeep;
  const palette = {
    page,
    pageDeep,
    accent,
    // 自定义主题通常只提供页面底色与强调色；缺少 ambient 时也必须从当前主题派生，
    // 不能悄悄退回一套固定蓝紫色。
    // The cosmos remains recognisably inside the selected scheme. Auxiliary
    // colours may enrich it, but a blue scheme must never jump to vivid green.
    ambientA: harmonizeThemeTone(rawAmbientA, accent, fallbackAccent, .68, .035),
    ambientB: harmonizeThemeTone(rawAmbientB, accent, fallbackAccent, .72, .045),
    ambientC: harmonizeThemeTone(rawAmbientC, accent, fallbackAccent, .66, .055),
  };
  return { ...palette, signature: Object.values(palette).join('|') };
}

function useUniverseThemePalette(fallbackAccent: string): UniverseThemePalette {
  const [palette, setPalette] = useState(() => readUniverseThemePalette(fallbackAccent));
  useEffect(() => {
    const update = () => setPalette(readUniverseThemePalette(fallbackAccent));
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
    window.addEventListener('focus', update);
    update();
    return () => { observer.disconnect(); window.removeEventListener('focus', update); };
  }, [fallbackAccent]);
  return palette;
}

function mixThemeColor(from: string, to: string, amount: number, fallback: string): string {
  return '#' + colorOf(from, fallback).lerp(colorOf(to, fallback), amount).getHexString();
}

function paletteFor(isDark: boolean, accent: string): GlobePalette {
  const accentColor = colorOf(accent, '#8098d8');
  const silver = new THREE.Color(isDark ? 0xbcc7e2 : 0xe4e8ea);
  const ivory = new THREE.Color(isDark ? 0xe7e8ef : 0xf7f4ea);
  return isDark ? {
    core: silver.clone().lerp(accentColor, .28).getHex(),
    shaft: accentColor.clone().lerp(new THREE.Color(0xa7b1c5), .48).getHex(),
    fiber: silver.clone().lerp(accentColor, .38).getHex(),
    barb: new THREE.Color(0xb1bbce).lerp(accentColor, .32).getHex(),
    fluff: ivory.clone().lerp(accentColor, .2).getHex(),
    halo: silver.clone().lerp(accentColor, .42).getHex(),
    achene: accentColor.clone().lerp(new THREE.Color(0x73798c), .48).getHex(),
    beak: 0xaab2c5,
  } : {
    core: new THREE.Color(0xf3ead8).lerp(accentColor, .025).getHex(),
    shaft: 0xf5efe3,
    fiber: new THREE.Color(0xfffdf7).lerp(accentColor, .02).getHex(),
    barb: 0xf1f3ec,
    fluff: new THREE.Color(0xfffbf1).lerp(accentColor, .018).getHex(),
    halo: new THREE.Color(0xfff7e8).lerp(accentColor, .035).getHex(),
    achene: accentColor.clone().lerp(new THREE.Color(0xc8b691), .72).getHex(),
    beak: 0xf1ede4,
  };
}

function memoryIndexFor(item: FallSphereDatum): MemoryIndexEntry[] {
  if (item.children?.length) {
    const seen = new Map<string, number>();
    return [...item.children]
      .sort((a, b) => Math.abs(b.value) - Math.abs(a.value) || stableContentKey(a).localeCompare(stableContentKey(b), 'zh-CN'))
      .map((child, index) => {
        const base = stableContentKey(child);
        const occurrence = (seen.get(base) || 0) + 1;
        seen.set(base, occurrence);
        return {
          id: stableKey(child) + '::' + hashToken(base) + '#' + occurrence,
          code: 'M' + String(index + 1).padStart(2, '0'),
          label: child.label || '记忆 ' + String(index + 1).padStart(2, '0'),
          detail: child.detail || child.details?.[0] || child.label + ' · ' + fmtValue(child.value),
          sourceKind: 'record' as const,
          item: child,
        };
      });
  }
  if (item.aggregateOnly) return [];
  if (item.details?.length) {
    return item.details.filter(Boolean).map((detail, index) => ({
      id: stableKey(item) + '-summary-' + index,
      code: 'M' + String(index + 1).padStart(2, '0'),
      label: '摘要 ' + String(index + 1).padStart(2, '0'),
      detail,
      sourceKind: 'summary' as const,
    }));
  }
  if (item.detail) {
    return [{
      id: stableKey(item) + '-summary',
      code: 'M01',
      label: '摘要 01',
      detail: item.detail,
      sourceKind: 'summary',
    }];
  }
  return [];
}

function StaticPlanet({ x, y, radius, color, fiber, seed }: { x: number; y: number; radius: number; color: string; fiber: string; seed: number }) {
  const tuftCount = radius >= 60 ? 116 : radius >= 18 ? 78 : 46;
  const tufts = Array.from({ length: tuftCount }, (_, index) => {
    const phase = index * 2.399963 + seed * .19;
    const irregularity = hash01(`static-tuft-${seed}-${index}`, 359);
    if (hash01(`static-tuft-gap-${seed}-${index}`, 367) > .88) return null;
    const shellTuft = index % 10 < 7;
    const rootRadius = shellTuft
      ? radius * (.55 + irregularity * .29)
      : radius * (.18 + irregularity * .34);
    const rootX = x + Math.cos(phase) * rootRadius;
    const rootY = y + Math.sin(phase) * rootRadius * .91;
    const stemAngle = phase + (irregularity - .5) * .2;
    const stemLength = Math.max(1.6, radius * (shellTuft ? (.055 + irregularity * .055) : (.04 + irregularity * .04)));
    const tipX = rootX + Math.cos(stemAngle) * stemLength;
    const tipY = rootY + Math.sin(stemAngle) * stemLength * .82;
    const bend = (index % 2 ? 1 : -1) * stemLength * (.12 + irregularity * .16);
    const midX = (rootX + tipX) / 2 - Math.sin(stemAngle) * bend;
    const midY = (rootY + tipY) / 2 + Math.cos(stemAngle) * bend;
    const hairCount = radius >= 18 ? 9 : 5;
    const plume = Math.max(1.55, radius * (shellTuft ? (.045 + irregularity * .032) : (.034 + irregularity * .024)));
    const baseRadius = radius * (.07 + (index % 5) * .012);
    const baseX = x + Math.cos(phase + .035) * baseRadius;
    const baseY = y + Math.sin(phase + .035) * baseRadius * .82;
    const baseBend = (index % 2 ? 1 : -1) * radius * (.025 + irregularity * .018);
    const baseMidX = (baseX + rootX) / 2 - Math.sin(phase) * baseBend;
    const baseMidY = (baseY + rootY) / 2 + Math.cos(phase) * baseBend;
    const hairs = Array.from({ length: hairCount }, (_, hair) => {
      const hairPhase = phase + hair / hairCount * TAU + (irregularity - .5) * .18;
      return <line key={hair} x1={tipX} y1={tipY} x2={tipX + Math.cos(hairPhase) * plume} y2={tipY + Math.sin(hairPhase) * plume * .72} stroke={fiber} strokeWidth={Math.min(.48, Math.max(.26, radius * .0038))} strokeLinecap="round" opacity={.64 + hair % 3 * .1} />;
    });
    return <g key={index} opacity={(shellTuft ? .58 : .4) + irregularity * (shellTuft ? .32 : .25)}>
      <path d={`M${baseX.toFixed(2)} ${baseY.toFixed(2)} Q${baseMidX.toFixed(2)} ${baseMidY.toFixed(2)} ${rootX.toFixed(2)} ${rootY.toFixed(2)}`} fill="none" stroke={fiber} strokeWidth={Math.min(.54, Math.max(.3, radius * .0042))} strokeLinecap="round" opacity={shellTuft ? .24 : .15} />
      <path d={`M${rootX.toFixed(2)} ${rootY.toFixed(2)} Q${midX.toFixed(2)} ${midY.toFixed(2)} ${tipX.toFixed(2)} ${tipY.toFixed(2)}`} fill="none" stroke={fiber} strokeWidth={Math.min(.68, Math.max(.34, radius * .005))} strokeLinecap="round" opacity=".68" />
      {hairs}
      <circle cx={tipX} cy={tipY} r={Math.max(.28, radius * .0048)} fill={fiber} opacity=".78" />
    </g>;
  });
  const dust = Array.from({ length: radius >= 60 ? 58 : 38 }, (_, index) => {
    const phase = index * 2.399963 + seed * .07;
    const spread = Math.sqrt((index + .5) / (radius >= 60 ? 58 : 38)) * radius * .78;
    const jitter = ((index * 17 + seed * 13) % 19) / 19;
    return <circle key={index} cx={x + Math.cos(phase) * spread} cy={y + Math.sin(phase) * spread * .9} r={Math.max(.24, radius * (.005 + jitter * .008))} fill={index % 5 ? fiber : color} opacity={.12 + jitter * .3} />;
  });
  return <g data-static-planet="layered-short-pappus-crown">
    <g>{dust}</g>
    <g>{tufts}</g>
    <circle cx={x} cy={y} r={Math.max(1, radius * .055)} fill={color} opacity=".18" />
    <circle cx={x - radius * .012} cy={y - radius * .012} r={Math.max(.42, radius * .018)} fill={fiber} opacity=".48" />
  </g>;
}

function StaticFlyingSeed({ x, y, size, color, active = false }: { x: number; y: number; size: number; color: string; active?: boolean }) {
  const hairCount = active ? 28 : 16;
  const hubY = y - size * .17;
  const hairs = Array.from({ length: hairCount }, (_, index) => {
    const angle = index / hairCount * TAU - Math.PI * .88;
    const length = size * (.18 + (index % 5) * .012);
    const tipX = x + Math.cos(angle) * length;
    const tipY = hubY + Math.sin(angle) * length * .62;
    const bend = (index % 2 ? 1 : -1) * size * .012;
    return <path key={index} d={`M${x} ${hubY} Q${(x + tipX) / 2 + bend} ${(hubY + tipY) / 2} ${tipX} ${tipY}`} fill="none" stroke={color} strokeWidth={active ? .58 : .42} strokeLinecap="round" opacity={.34 + index % 4 * .1} />;
  });
  return <g data-static-starlight-seed="fine-achene-beak-pappus">
    {hairs}
    <circle cx={x} cy={hubY} r={active ? 1.2 : .8} fill={color} opacity=".78" />
    <path d={`M${x} ${hubY + size * .012} Q${x + size * .018} ${y - size * .015} ${x + size * .012} ${y + size * .17}`} fill="none" stroke={color} strokeWidth={active ? .72 : .5} strokeLinecap="round" opacity=".68" />
    <ellipse cx={x + size * .014} cy={y + size * .215} rx={size * .034} ry={size * .075} fill={color} opacity=".82" transform={`rotate(-8 ${x} ${y})`} />
  </g>;
}

function StaticFallGalaxy({
  positions, compact, detail, isDark, accent, ariaLabel, viewLevel, selected, selectedMemoryIndex, memories,
  onOpen, onChoose, onMemoryChoose,
}: {
  positions: PositionedDatum[];
  compact: boolean;
  detail: boolean;
  isDark: boolean;
  accent: string;
  ariaLabel: string;
  viewLevel: FallViewLevel;
  selected?: PositionedDatum;
  selectedMemoryIndex: number | null;
  memories: MemoryIndexEntry[];
  onOpen: () => void;
  onChoose: (id: string) => void;
  onMemoryChoose: (index: number) => void;
}) {
  const [fallbackViewportWidth, setFallbackViewportWidth] = useState(() => typeof window === 'undefined' ? 390 : window.innerWidth);
  useEffect(() => {
    const update = () => setFallbackViewportWidth(window.innerWidth);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  const wideDetail = detail && fallbackViewportWidth >= 720;
  const wideCompact = compact && !detail && fallbackViewportWidth >= 720;
  const svgWidth = wideDetail || wideCompact ? 1180 : 390;
  const height = detail ? 720 : (compact ? 168 : 300);
  const primaryX = wideDetail ? 470 : detail ? 126 : (wideCompact ? 360 : compact ? 104 : 120);
  const primaryY = wideDetail ? 372 : detail ? 376 : (wideCompact ? 94 : compact ? 92 : 180);
  const primaryRadius = wideDetail ? 146 : detail ? 108 : (wideCompact ? 56 : compact ? 34 : 68);
  const compactPreview = compact && !detail;
  const visible = compactPreview
    ? [...positions].sort((a, b) => b.share - a.share || a.code.localeCompare(b.code)).slice(0, 4)
    : positions.slice(0, 12);
  const baseSlots = compactPreview
    ? (wideCompact
      ? [{ x: 646, y: 49, r: 27 }, { x: 906, y: 119, r: 18 }, { x: 804, y: 30, r: 12 }, { x: 1092, y: 74, r: 9 }]
      : [{ x: 205, y: 43, r: 19 }, { x: 286, y: 119, r: 12 }, { x: 254, y: 27, r: 8 }, { x: 354, y: 72, r: 6 }])
    : detail
      ? (wideDetail
        ? [{ x: 820, y: 168, r: 52 }, { x: 1024, y: 418, r: 28 }, { x: 686, y: 80, r: 34 }, { x: 832, y: 592, r: 44 }, { x: 258, y: 126, r: 24 }, { x: -6, y: 304, r: 40 }, { x: 548, y: 674, r: 18 }, { x: 1188, y: 276, r: 31 }]
        : [{ x: 288, y: 176, r: 38 }, { x: 338, y: 410, r: 18 }, { x: 226, y: 92, r: 25 }, { x: 286, y: 574, r: 31 }, { x: 102, y: 126, r: 16 }, { x: 24, y: 294, r: 29 }, { x: 184, y: 668, r: 12 }, { x: 386, y: 278, r: 22 }]).slice(0, visible.length)
      : [{ x: 272, y: 63, r: 27 }, { x: 340, y: 190, r: 13 }, { x: 208, y: 39, r: 18 }, { x: 279, y: 258, r: 22 }, { x: 62, y: 58, r: 12 }, { x: 382, y: 108, r: 19 }, { x: 196, y: 286, r: 8 }, { x: 354, y: 36, r: 10 }].slice(0, visible.length);
  const focused = detail && viewLevel !== 'universe' && selected;
  const keepMemoryContext = detail && viewLevel === 'memory' && Boolean(selected);
  const slots = visible.map((_, index) => baseSlots[index] ?? {
    x: svgWidth * (.18 + ((index - 8) % 4) * .21),
    y: height * (index % 2 ? .84 : .18),
    r: wideDetail ? 22 : 15,
  });
  const focusX = wideDetail ? 590 : 195;
  const focusY = detail ? 350 : 150;
  const memorySlots = memories.map((_, index) => {
    const phase = -.82 + index * (TAU / Math.max(3, memories.length));
    return { x: focusX + Math.cos(phase) * (wideDetail ? 198 + index % 2 * 22 : detail ? 124 + index % 2 * 16 : 82 + index % 2 * 14), y: focusY + Math.sin(phase) * (wideDetail ? 126 + index % 2 * 14 : detail ? 94 + index % 2 * 12 : 55 + index % 2 * 8) };
  });
  const fiber = isDark ? '#dce6ff' : '#263d57';
  const core = isDark ? '#f3f5ff' : '#a8b5c7';
  const orbit = isDark ? '#9aa7e8' : '#4d647d';
  const textColor = isDark ? '#f2f5ff' : '#27313f';
  const stars = Array.from({ length: detail ? 76 : (compact ? 34 : 52) }, (_, index) => ({
    x: 8 + (index * 83 + index * index * 7) % (svgWidth - 16),
    y: 8 + (index * 47 + index * index * 3) % (height - 16),
    r: index % 9 === 0 ? 1.05 : .48 + index % 3 * .16,
  }));
  return (
    <div className="absolute inset-0 z-10 h-full w-full overflow-hidden text-left" data-starlight-fallback="semantic-seed-head-galaxy" data-static-detail-level={detail ? viewLevel : undefined} data-static-fallback-interaction={detail ? 'tap-focus' : undefined} style={{ touchAction: detail ? 'manipulation' : undefined }}>
      <svg viewBox={`0 0 ${svgWidth} ${height}`} preserveAspectRatio="xMidYMid meet" className="h-full w-full" aria-hidden={detail ? undefined : true}>
        {stars.map((star, index) => <circle key={index} cx={star.x} cy={star.y} r={star.r} fill={fiber} opacity={.12 + index % 5 * .055} />)}
        <g>
        <g fill="none" stroke={orbit} strokeLinecap="round">
          <path d={wideDetail ? 'M-120 610 C208 126 720 128 1308 570' : detail ? 'M-96 558 C36 206 252 185 492 526' : wideCompact ? 'M-82 151 C238 20 692 26 1262 142' : compact ? 'M-18 137 C72 58 225 44 412 121' : 'M-30 245 C74 88 252 76 422 214'} strokeWidth=".7" opacity=".2" strokeDasharray="48 11 22 9" />
          <path d={wideDetail ? 'M-86 642 C238 164 756 157 1328 596' : detail ? 'M-78 586 C58 224 270 204 506 548' : wideCompact ? 'M-54 160 C254 34 716 40 1290 151' : compact ? 'M-10 145 C84 68 235 54 418 129' : 'M-18 258 C90 106 266 94 430 226'} strokeWidth=".38" opacity=".11" />
          <path d={wideDetail ? 'M-154 238 C258 668 842 666 1338 154' : detail ? 'M-112 232 C42 586 282 584 502 165' : wideCompact ? 'M-64 48 C322 176 764 172 1268 24' : compact ? 'M-20 72 C91 157 242 150 414 39' : 'M-30 116 C94 282 270 257 428 62'} strokeWidth=".55" opacity=".14" strokeDasharray="76 14 29 12" />
          <path d={wideDetail ? 'M-122 198 C292 636 882 628 1306 120' : detail ? 'M-92 198 C68 570 304 558 494 132' : wideCompact ? 'M-26 36 C348 162 790 156 1304 12' : compact ? 'M-8 64 C103 145 252 137 421 30' : 'M-16 102 C110 267 282 242 434 48'} strokeWidth=".32" opacity=".09" />
          <path d={wideDetail ? 'M156 18 C420 176 776 226 1256 164' : detail ? 'M42 52 C132 164 282 206 462 188' : wideCompact ? 'M212 -18 C468 52 776 82 1212 76' : compact ? 'M92 -12 C166 23 258 47 402 48' : 'M68 -20 C168 39 286 79 424 80'} strokeWidth=".45" opacity=".11" strokeDasharray="38 12" />
          <path d={wideDetail ? 'M112 42 C392 206 792 252 1302 186' : detail ? 'M18 72 C118 188 286 228 478 202' : wideCompact ? 'M170 -6 C454 66 792 94 1260 88' : compact ? 'M76 -4 C158 34 264 57 414 58' : 'M50 -8 C158 54 296 92 436 92'} strokeWidth=".28" opacity=".075" />
        </g>
        {(!focused || keepMemoryContext) && <g className="motion-safe:animate-[spin_42s_linear_infinite]" style={{ transformOrigin: `${primaryX}px ${primaryY}px` }} opacity={keepMemoryContext ? .42 : 1} data-static-starlight-core="layered-short-pappus-crown">
          <StaticPlanet x={primaryX} y={primaryY} radius={primaryRadius} color={accent || core} fiber={fiber} seed={17} />
        </g>}
        {(!focused || keepMemoryContext) && visible.map((position, index) => {
          const slot = slots[index];
          const color = position.item.color || accent || core;
          const placeLabelLeft = slot.x + slot.r + (compact ? 62 : 74) > svgWidth;
          const labelX = placeLabelLeft ? slot.x - slot.r * .72 - 10 : slot.x + slot.r * .72 + 11 + index * 2;
          return (
            <g key={position.id} opacity={keepMemoryContext ? .48 : 1} data-static-memory-planet={position.id}>
              <StaticPlanet x={slot.x} y={slot.y} radius={slot.r} color={color} fiber={fiber} seed={index * 17 + 3} />
              {index < 3 && <>
                <path d={placeLabelLeft
                  ? `M${slot.x - slot.r * .72} ${slot.y} l${-(8 + index * 2)} ${index % 2 ? 5 : -4}`
                  : `M${slot.x + slot.r * .72} ${slot.y} l${8 + index * 2} ${index % 2 ? 5 : -4}`}
                  fill="none" stroke={color} strokeWidth=".6" opacity=".52" />
                <text x={labelX} y={slot.y + (index % 2 ? 8 : -5)} textAnchor={placeLabelLeft ? 'end' : 'start'} fill={textColor} fontSize={compact ? 8.5 : 10} opacity=".8">{position.item.label.slice(0, compact ? 5 : 7)}</text>
              </>}
              {detail && <circle cx={slot.x} cy={slot.y} r={Math.max(22, slot.r)} fill="transparent" pointerEvents="all" role="button" tabIndex={0} aria-label={`进入 ${position.item.label}`} data-static-memory-planet-button={position.id} style={{ cursor: 'pointer' }} onClick={() => onChoose(position.id)} onKeyDown={(event) => { if (!event.nativeEvent.isComposing && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onChoose(position.id); } }} />}
            </g>
          );
        })}
        {focused && <>
          <ellipse cx={focusX} cy={focusY} rx={wideDetail ? 238 : detail ? 154 : 112} ry={wideDetail ? 148 : detail ? 108 : 70} fill="none" stroke={orbit} strokeWidth=".65" strokeDasharray="46 13 21 11" opacity=".2" />
          {viewLevel === 'planet'
            ? <StaticPlanet x={focusX} y={focusY} radius={wideDetail ? 92 : detail ? 68 : 48} color={selected.item.color || accent || core} fiber={fiber} seed={41} />
            : <StaticFlyingSeed x={focusX} y={focusY} size={wideDetail ? 138 : detail ? 112 : 76} color={selected.item.color || accent || fiber} active />}
          {memorySlots.map((slot, index) => {
            const memory = memories[index];
            const active = viewLevel === 'memory' && selectedMemoryIndex === index;
            return <g key={memory.id} data-static-memory-satellite={memory.id}>
              <StaticFlyingSeed x={slot.x} y={slot.y} size={active ? 25 : 18} color={selected.item.color || accent || fiber} active={active} />
              <circle cx={slot.x} cy={slot.y} r="22" fill="transparent" pointerEvents="all" role="button" tabIndex={0} aria-label={`进入记忆 ${memory.label}`} data-static-memory-satellite-button={memory.id} style={{ cursor: 'pointer' }} onClick={() => onMemoryChoose(index)} onKeyDown={(event) => { if (!event.nativeEvent.isComposing && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onMemoryChoose(index); } }} />
            </g>;
          })}
        </>}
        </g>
        <g fill={fiber} opacity=".46">
          <circle cx={compact ? 145 : 165} cy={compact ? 46 : 75} r="1.4" /><circle cx={compact ? 153 : 176} cy={compact ? 42 : 67} r=".8" /><circle cx={compact ? 159 : 185} cy={compact ? 38 : 59} r=".55" />
        </g>
      </svg>
      {!detail && <button type="button" className="absolute inset-0 h-full w-full cursor-zoom-in focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-white/70" aria-label={ariaLabel + '，当前设备显示轻量Fall宇宙，点按展开'} onClick={onOpen} />}
    </div>
  );
}

function CompletedSceneFrame({ frame }: { frame: FallSceneFrame }) {
  const ref = useCallback((canvas: HTMLCanvasElement | null) => {
    if (!canvas) return;
    canvas.width = frame.canvas.width;
    canvas.height = frame.canvas.height;
    canvas.getContext('2d')?.drawImage(frame.canvas, 0, 0);
  }, [frame]);
  return <canvas ref={ref} className="h-full w-full object-cover" aria-hidden="true" data-starlight-completed-frame="true" />;
}

interface SceneProps {
  continuity: { current: FallSceneContinuity };
  positions: PositionedDatum[];
  centerValue: string | number;
  centerSub?: string;
  accent: string;
  compact: boolean;
  ariaLabel: string;
  caption?: string;
  loading: boolean;
  detail: boolean;
  autoRotate: boolean;
  viewLevel: FallViewLevel;
  selectedId: string | null;
  selectedMemoryIndex: number | null;
  memoryBatch: number;
  selectedClusterIndex: number | null;
  setAutoRotate: (value: boolean) => void;
  onChoose: (id: string | null) => void;
  onMemoryChoose: (index: number | null) => void;
  onClusterChoose?: (index: number) => void;
  onBack?: () => void;
  onExpand?: () => void;
  onClose?: () => void;
  onSelect?: (item: FallSphereDatum) => void;
}

function FallGalaxyScene(props: SceneProps) {
  const {
    positions, centerValue, centerSub, accent, compact, ariaLabel, caption, continuity,
    loading, detail, autoRotate, viewLevel: navigationLevel, selectedId, selectedMemoryIndex, memoryBatch, setAutoRotate,
    onChoose, onMemoryChoose, onBack, onExpand, onClose, onSelect,
  } = props;
  const viewLevel = navigationLevel === 'cluster' ? 'planet' : navigationLevel;
  const navigationLevelRef = useRef(navigationLevel);
  const clusterIndicesRef = useRef<number[] | null>(null);
  navigationLevelRef.current = navigationLevel;
  const clusterSource = selectedId ? positions.find((position) => position.id === selectedId) : undefined;
  const clusters = buildSeedClusters(clusterSource ? memoryIndexFor(clusterSource.item).slice(0, MEMORY_SATELLITE_POOL) : []);
  const clustersRef = useRef(clusters);
  clustersRef.current = clusters;
  clusterIndicesRef.current = props.selectedClusterIndex == null ? null : clusters[props.selectedClusterIndex] || null;
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const satelliteLabelRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const clusterLabelRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const memoryBandRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef(selectedId);
  const selectedMemoryRef = useRef(selectedMemoryIndex);
  const memoryBatchRef = useRef(memoryBatch);
  const viewLevelRef = useRef(viewLevel);
  const heroFocusedRef = useRef(false);
  const autoRotateRef = useRef(autoRotate);
  const wakeRenderRef = useRef<() => void>(() => {});
  const callbacksRef = useRef({ onChoose, onMemoryChoose, onExpand });
  const [webglFailed, setWebglFailed] = useState(false);
  const [webglRevision, setWebglRevision] = useState(0);
  const webglRetryCount = useRef(0);
  const [hasRenderedFrame, setHasRenderedFrame] = useState(false);
  const [sceneVisible, setSceneVisible] = useState(detail);
  const surfaceMode = useFallSurfaceMode();
  const isDark = surfaceMode === 'night';
  const themePalette = useUniverseThemePalette(accent);
  const featured = useMemo(() => positions.reduce<PositionedDatum | undefined>((best, position) => {
    if (!best || Math.abs(position.item.value) > Math.abs(best.item.value)) return position;
    return best;
  }, undefined), [positions]);
  const featuredId = featured?.id || null;

  useEffect(() => {
    selectedRef.current = selectedId;
    selectedMemoryRef.current = selectedMemoryIndex;
    memoryBatchRef.current = memoryBatch;
    viewLevelRef.current = viewLevel;
    if (viewLevel !== 'universe' || selectedId) {
      heroFocusedRef.current = false;
      rootRef.current?.setAttribute('data-hero-focused', 'false');
    }
    wakeRenderRef.current();
  }, [memoryBatch, selectedId, selectedMemoryIndex, viewLevel, navigationLevel, props.selectedClusterIndex]);
  useEffect(() => { autoRotateRef.current = autoRotate; wakeRenderRef.current(); }, [autoRotate]);
  useEffect(() => {
    const band = memoryBandRef.current;
    if (!band) return;
    let active = true;
    const wake = () => { if (active) wakeRenderRef.current(); };
    const observer = new ResizeObserver(wake);
    observer.observe(band);
    // Observe unconstrained content too: a capped scrolling viewport may retain
    // its height while the actual passage or a newly loaded font changes.
    if (band.firstElementChild) observer.observe(band.firstElementChild);
    void document.fonts.ready.then(wake);
    wake();
    return () => { active = false; observer.disconnect(); };
  }, [navigationLevel, selectedMemoryIndex, selectedId]);
  useEffect(() => { callbacksRef.current = { onChoose, onMemoryChoose, onExpand }; }, [onChoose, onMemoryChoose, onExpand]);

  useEffect(() => {
    if (webglFailed) return undefined;
    const host = hostRef.current;
    if (!host) return undefined;
    let intersects = detail;
    const updateDocumentState = () => setSceneVisible(!document.hidden && (detail || (intersects && host.getBoundingClientRect().width > 0)));
    const observer = new IntersectionObserver(([entry]) => {
      intersects = entry.isIntersecting;
      updateDocumentState();
    }, { rootMargin: '120px' });
    observer.observe(host);
    document.addEventListener('visibilitychange', updateDocumentState);
    updateDocumentState();
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', updateDocumentState);
    };
  }, [detail]);

  useEffect(() => {
    if (!webglFailed) return undefined;
    const nextRetry = nextWebglRetryAttempt(webglRetryCount.current);
    if (nextRetry == null) return undefined;
    const retry = window.setTimeout(() => {
      webglRetryCount.current = nextRetry;
      setHasRenderedFrame(false);
      setWebglFailed(false);
      setWebglRevision((revision) => revision + 1);
    }, 1400);
    return () => window.clearTimeout(retry);
  }, [webglFailed]);

  useEffect(() => {
    const initializeScene = () => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!sceneVisible || !host || !canvas) return undefined;
    // Scene rebuilds reuse the same canvas. Hide it synchronously before the
    // renderer starts so React state cannot expose a black/half-compiled frame.
    canvas.style.opacity = '0';
    // 内嵌概览是独立的轻量观察窗，不复用全屏近景裁切机位。
    // 否则 168px 高的小卡会把绒冠放大成贯穿半幅的放射线扇盘。
    const compactPreview = compact && !detail;
    const sceneCompact = compact || Math.min(host.clientWidth || window.innerWidth, window.innerWidth) < 520;
    const standalonePwa = window.matchMedia('(display-mode: standalone)').matches
      || Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    const reducedMotion = motionIsReduced();
    const rendererAttempt = webglRetryCount.current;
    const conservativeRenderer = rendererAttempt > 0;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: !conservativeRenderer,
        powerPreference: conservativeRenderer ? 'low-power' : (sceneCompact ? 'default' : 'high-performance'),
        stencil: false,
      });
      setWebglFailed(false);
    } catch {
      setWebglFailed(true);
      return undefined;
    }
    setHasRenderedFrame(false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const devicePixelRatio = Math.max(1, window.devicePixelRatio || 1);
    const renderPixelRatio = conservativeRenderer
      ? 1
      : compactPreview
        ? Math.min(devicePixelRatio, 1.28)
        : sceneCompact
          ? Math.min(devicePixelRatio, standalonePwa ? 1.32 : 1.45)
          : Math.min(devicePixelRatio, detail ? 1.7 : 1.55);
    renderer.setPixelRatio(renderPixelRatio);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = isDark ? .96 : 1.04;
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const sceneAccent = colorOf(themePalette.accent, accent);
    const scenePage = colorOf(themePalette.page, '#d8edf0');
    const sceneDeep = colorOf(themePalette.pageDeep, '#b7d6dd');
    scene.fog = new THREE.FogExp2(
      isDark ? scenePage.clone().lerp(new THREE.Color(0x010208), .9).getHex() : scenePage.clone().lerp(sceneDeep, .28).getHex(),
      isDark ? .022 : .0022,
    );
    const camera = new THREE.PerspectiveCamera(detail ? 40 : (compactPreview ? 40 : 38), 1, .08, 90);
    const overviewDistance = detail ? (sceneCompact ? 12.4 : 11.2) : (compactPreview ? 7.9 : 10.6);
    const cameraTarget = new THREE.Vector3();
    let cameraDistance = overviewDistance;
    let userZoom = 1;
    let zoomContext = '';
    camera.position.set(0, 0, overviewDistance);

    const systemRoot = new THREE.Group();
    systemRoot.name = 'starlight-universe-system-root';
    scene.add(systemRoot);
    scene.add(new THREE.HemisphereLight(
      isDark ? sceneAccent.clone().lerp(new THREE.Color(0xe8efff), .72).getHex() : scenePage.clone().lerp(new THREE.Color(0xffffff), .75).getHex(),
      isDark ? sceneDeep.clone().lerp(new THREE.Color(0x02040c), .84).getHex() : sceneDeep.clone().lerp(sceneAccent, .28).getHex(),
      isDark ? .84 : 1.08,
    ));
    const keyLight = new THREE.DirectionalLight(isDark ? sceneAccent.clone().lerp(new THREE.Color(0xffffff), .8).getHex() : 0xfffdf6, isDark ? .8 : 1.04);
    keyLight.position.set(5, 7, 8);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(colorOf(themePalette.ambientB, themePalette.accent).getHex(), isDark ? .42 : .38);
    rimLight.position.set(-7, -2, 4);
    scene.add(rimLight);

    const glow = glowTexture(isDark);
    const microStar = crispMicroStarTexture();
    const galacticMistA = galacticMistTexture(3);
    const galacticMistB = galacticMistTexture(8);
    const heroPappusGlyphs = Array.from({ length: 4 }, (_, variant) => pappusGlyphTexture(isDark, variant));
    const pappusGlyph = heroPappusGlyphs[0];
    const softTuft = softPappusTuftTexture(isDark, sceneCompact);
    const ownedTextures = new Set<THREE.Texture>([glow, microStar, galacticMistA, galacticMistB, ...heroPappusGlyphs, softTuft]);
    const neutralAccent = isDark
      ? mixThemeColor(themePalette.accent, '#dfe8ff', .6, accent)
      : mixThemeColor(themePalette.pageDeep, '#fffdf7', .64, accent);
    const crownPalette = (value: string) => {
      const palette = paletteFor(isDark, value);
      return compactPreview && !isDark ? {
        ...palette,
        core: 0xf3ead8,
        shaft: 0xf6f1e7,
        fiber: 0xfffdf7,
        barb: 0xeef2ed,
        fluff: 0xfffbf1,
        halo: 0xfff5e4,
        beak: 0xf1ede4,
      } : palette;
    };
    // A satellite belongs to its parent category.  Keep a clear, luminous
    // version of that hue through every pappus layer so a pink/orange/green
    // planet does not release a batch that suddenly turns grey-white.
    const seedPaletteFor = (value: string, forceWhite = false): GlobePalette => {
      const base = crownPalette(value);
      if (forceWhite) return base;
      const tint = colorOf(value, accent);
      const lift = new THREE.Color(isDark ? 0xe7edff : 0xfff8f4);
      const pale = (amount: number) => tint.clone().lerp(lift, amount).getHex();
      const acheneTone = tint.clone().lerp(new THREE.Color(isDark ? 0x9ea8c0 : 0xc9a985), .28).getHex();
      return {
        ...base,
        core: pale(.18),
        shaft: pale(.28),
        fiber: pale(.38),
        barb: pale(.32),
        fluff: pale(.26),
        halo: pale(.22),
        achene: acheneTone,
        beak: pale(.2),
      };
    };
    const featuredAccent = featured?.item.color || themePalette.accent || accent;
    const heroPalette = isDark ? crownPalette(featuredAccent) : {
      ...crownPalette(featuredAccent),
      core: 0xfffdf4,
      shaft: 0xfffbef,
      fiber: 0xfffdf6,
      barb: 0xf8fbff,
      fluff: 0xfffffb,
      beak: 0xf7f2e8,
      // Keep just a restrained theme tint in the ring/aura; the seed head itself stays white.
      halo: colorOf(themePalette.accent, featuredAccent).lerp(new THREE.Color(0xeaf5ff), .45).getHex(),
    };
    const coreSurface = createMemoryPlanetTexture(colorOf(featuredAccent, neutralAccent).lerp(colorOf(neutralAccent, neutralAccent), .66), isDark, 907);
    ownedTextures.add(coreSurface);
    const coreBaseScale = compactPreview ? .74 : (sceneCompact ? .86 : .96);
    const core = createMemoryOrbitPlanet(
      compactPreview,
      glow,
      heroPalette,
      coreSurface,
      colorOf(featuredAccent, neutralAccent).lerp(new THREE.Color(isDark ? 0xd5dbea : 0xfffbef), .76).getHex(),
      compactPreview ? 1.02 : 1.18,
      907,
      pappusGlyph,
      softTuft,
      coreBaseScale,
      { role: 'hero', variant: 0, isDark, detail, pappusTextures: heroPappusGlyphs },
    );
    core.name = 'aggregate-starlight-core-planet';
    core.scale.setScalar(coreBaseScale);
    core.position.set(compactPreview ? -.25 : (sceneCompact ? 0 : -.5), compactPreview ? .05 : (sceneCompact ? -.12 : -.05), compactPreview ? .32 : (sceneCompact ? .9 : .55));
    core.rotation.set(-.18, .38, -.16);
    const heroRing = core.getObjectByName('memory-planet-hero-orbital-ring')!;
    const moveHeroRing = createHeroRingMotion(core, heroRing);
    let heroRingDragX = 0;
    let heroRingDragY = 0;
    moveHeroRing(0);
    systemRoot.add(core);

    const compactUniversePoint = (point: Point3): Point3 => compactPreview
      ? { x: point.x * .78 + .45, y: point.y * .62 + .05, z: point.z * .62 }
      : point;
    const mainCrownAnchor = compactPreview
      ? { x: -.25, y: .05 }
      : (sceneCompact ? { x: 0, y: -.12 } : { x: -.5, y: -.05 });
    const keepOutsideMainCrown = (point: Point3): Point3 => {
      const dx = point.x - mainCrownAnchor.x;
      const dy = point.y - mainCrownAnchor.y;
      const distance = Math.hypot(dx, dy);
      const minimumDistance = compactPreview ? 1.22 : (sceneCompact ? 1.64 : 1.7);
      if (distance >= minimumDistance) return point;
      if (distance < .001) return { ...point, x: mainCrownAnchor.x + minimumDistance };
      const push = minimumDistance / distance;
      return { x: mainCrownAnchor.x + dx * push, y: mainCrownAnchor.y + dy * push, z: point.z };
    };

    const trackLayouts: UniverseLayout[] = [0, 1, 2].map((cluster) => ({
      cluster: cluster as 0 | 1 | 2,
      depthLayer: cluster === 0 ? 'near' : cluster === 1 ? 'mid' : 'far',
      center: [{ x: -2.7, y: -1.05, z: .12 }, { x: 2.9, y: 1.35, z: -.4 }, { x: -.6, y: 3.8, z: -1.15 }][cluster],
      radiusX: [7.8, 9.6, 12.8][cluster],
      radiusY: [2.05, 3.55, 5.4][cluster],
      inclination: [-18, 32, -46][cluster] * Math.PI / 180,
      yaw: [-8, 19, -24][cluster] * Math.PI / 180,
      phase: 0,
      orbitSpeed: 0,
      spinSpeed: 0,
      labelTilt: [-12, 8, 17][cluster],
    }));
    trackLayouts.forEach((layout, cluster) => {
      const laneOffsets = [0];
      laneOffsets.forEach((laneOffset, laneIndex) => {
        const laneLayout = {
          ...layout,
          radiusX: layout.radiusX * (1 + laneOffset),
          radiusY: layout.radiusY * (1 + laneOffset * .72),
        };
        const points: THREE.Vector3[] = [];
        const count = compactPreview ? 92 : (sceneCompact ? 190 : 280);
        for (let index = 0; index < count; index += 1) {
          const angle = index / count * TAU;
          const next = (index + 1) / count * TAU;
          const gapStride = laneIndex ? 59 : 47;
          const gapWidth = laneIndex ? 5 : 8;
          if ((index + cluster * 17 + laneIndex * 23) % gapStride < gapWidth) continue;
          const pointA = compactUniversePoint(orbitPoint(laneLayout, angle));
          const pointB = compactUniversePoint(orbitPoint(laneLayout, next));
          points.push(new THREE.Vector3(pointA.x, pointA.y, pointA.z), new THREE.Vector3(pointB.x, pointB.y, pointB.z));
        }
        const geometry = new THREE.BufferGeometry().setFromPoints(points);
        const material = new THREE.LineBasicMaterial({
          color: isDark ? [0x8596c8, 0xa192bf, 0x6e9bb4][cluster] : [0x708ba6, 0x8f84aa, 0x6d929f][cluster],
          transparent: true,
          opacity: compactPreview
            ? (isDark ? [.032, .021, .012][cluster] : [.042, .028, .016][cluster])
            : (isDark ? [.046, .03, .018][cluster] : [.058, .038, .022][cluster]),
          depthWrite: false,
          blending: THREE.NormalBlending,
        });
        const orbit = new THREE.LineSegments(geometry, material);
        orbit.name = 'memory-orbit-cluster-' + (cluster + 1) + '-lane-' + (laneIndex + 1);
        orbit.userData.cluster = cluster;
        orbit.userData.lane = laneIndex;
        systemRoot.add(orbit);
      });
    });

    const nebulaField = new THREE.Group();
    nebulaField.name = 'starlight-cosmic-nebula-field';
    const sceneAmbientA = colorOf(themePalette.ambientA, themePalette.accent);
    const sceneAmbientB = colorOf(themePalette.ambientB, themePalette.accent);
    const sceneAmbientC = colorOf(themePalette.ambientC, themePalette.accent);
    const sceneWhite = new THREE.Color(0xffffff);
    const cosmicFlow = createCosmicFlow([sceneAccent, sceneAmbientB, sceneAmbientC], isDark, sceneCompact);
    scene.add(cosmicFlow.group);
    const nebulaColors = [sceneAccent, sceneAmbientA, sceneAmbientB, sceneAmbientC, sceneAccent.clone().lerp(sceneAmbientC, .5)]
      .map((color) => color.clone().lerp(sceneWhite, isDark ? .22 : .1).getHex());
    [
      { texture: galacticMistA, color: nebulaColors[0], opacity: isDark ? .5 : .19, x: -.9, y: .12, z: -4.8, width: 18.5, height: 7.1, rotation: -.18 },
      { texture: galacticMistB, color: nebulaColors[2], opacity: isDark ? .4 : .16, x: .8, y: -.7, z: -7.8, width: 21.2, height: 7.8, rotation: .24 },
      { texture: galacticMistA, color: nebulaColors[1], opacity: isDark ? .24 : .12, x: -1.4, y: .84, z: -11.4, width: 27.5, height: 5.8, rotation: -.56 },
    ].forEach((layer, index) => {
      const mist = new THREE.Sprite(new THREE.SpriteMaterial({
        map: layer.texture,
        color: layer.color,
        transparent: true,
        opacity: layer.opacity,
        blending: isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: false,
        rotation: layer.rotation,
      }));
      mist.position.set(layer.x, layer.y, layer.z);
      mist.scale.set(layer.width, layer.height, 1);
      mist.name = 'starlight-volumetric-galactic-mist-' + (index + 1);
      nebulaField.add(mist);
    });
    for (let index = 0; index < (compactPreview ? 4 : (sceneCompact ? 6 : 9)); index += 1) {
      const nebula = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glow,
        color: nebulaColors[index % nebulaColors.length],
        transparent: true,
        opacity: isDark ? (index < 3 ? .135 : .09) : (index < 3 ? .08 : .045),
        blending: isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: false,
      }));
      nebula.position.set((hash01('nebula-x-' + index, 7) - .5) * 17, (hash01('nebula-y-' + index, 11) - .5) * 9, -4.2 - index * .72);
      nebula.scale.set(5.8 + index * .88, 2.4 + index * .42, 1);
      nebula.material.rotation = (hash01('nebula-rotation-' + index, 17) - .5) * 1.2;
      nebulaField.add(nebula);
    }
    for (let band = 0; band < (compactPreview ? 2 : 4); band += 1) {
      const segments: THREE.Vector3[] = [];
      const sampleCount = compactPreview ? 80 : 132;
      for (let sample = 0; sample < sampleCount; sample += 1) {
        const t0 = sample / sampleCount * TAU;
        const t1 = (sample + 1) / sampleCount * TAU;
        const point = (t: number) => {
          const wave = Math.sin(t * 3 + band * 1.7) * (.12 + band * .025);
          const radiusX = 6.6 + band * 1.9;
          const radiusY = 1.45 + band * .58;
          return new THREE.Vector3(
            Math.cos(t + band * .52) * radiusX + Math.sin(t * 2.1) * .35,
            Math.sin(t + band * .52) * radiusY + wave,
            -4.8 - band * 1.1 + Math.sin(t * 1.6 + band) * .5,
          );
        };
        if ((sample + band * 11) % 31 < 4) continue;
        segments.push(point(t0), point(t1));
      }
      const ribbon = new THREE.Points(
        new THREE.BufferGeometry().setFromPoints(segments),
        new THREE.PointsMaterial({
          color: nebulaColors[(band + 1) % nebulaColors.length],
          map: glow,
          alphaMap: glow,
          size: compactPreview ? .026 : .034,
          sizeAttenuation: true,
          transparent: true,
          opacity: .065 - band * .007,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      ribbon.rotation.set(.08 + band * .1, -.12 + band * .08, -.18 + band * .12);
      ribbon.name = 'starlight-galactic-wind-ribbon-' + (band + 1);
      nebulaField.add(ribbon);
    }

    // 一条真正由尘埃组成的三维旋臂：不是规则网格，也不是铺底图片。
    // 近处是稀疏星芒，远处是成束的细粒与短笔触，转动时会产生轻微视差。
    const galaxyCenterX = 0;
    const galaxyDustPositions: number[] = [];
    const galaxyDustColors: number[] = [];
    const galaxyDustStrokes: number[] = [];
    const galaxyDustCount = isDark ? (compactPreview ? 120 : sceneCompact ? 240 : 360) : (compactPreview ? 1080 : sceneCompact ? 2200 : 3400);
    const galaxyColorSet = isDark
      ? [sceneWhite, sceneAmbientA, sceneAmbientB, sceneAmbientC, sceneAccent]
        .map((tone, index) => tone.clone().lerp(index ? sceneDeep : sceneWhite, index ? .1 : .03))
      : [sceneAmbientA, sceneAmbientB, sceneAmbientC, sceneAccent, sceneDeep]
        .map((tone, index) => tone.clone().lerp(sceneWhite, .16 + (index % 2) * .12));
    for (let index = 0; index < galaxyDustCount; index += 1) {
      const arm = index % 3;
      const progress = Math.pow(hash01('galaxy-progress-' + index, 71), .74);
      const theta = progress * TAU * 1.42 + arm * TAU / 3 + .34;
      const radius = .68 + progress * 7.8;
      const breadth = (.1 + progress * .5) * (hash01('galaxy-width-' + index, 73) - .5);
      const scattered = hash01('galaxy-scatter-' + index, 79) < .18;
      const spread = scattered ? breadth * 3.4 : breadth;
      const x = galaxyCenterX + Math.cos(theta) * (radius + spread) + (hash01('galaxy-x-' + index, 83) - .5) * .15;
      const y = -.08 + Math.sin(theta) * (radius * .29 + spread * .46) + (hash01('galaxy-y-' + index, 89) - .5) * .14;
      const z = -3.45 - progress * .72 + (hash01('galaxy-z-' + index, 97) - .5) * (.34 + progress * .42);
      galaxyDustPositions.push(x, y, z);
      const color = galaxyColorSet[(arm + (index % 17 === 0 ? 3 : 0)) % galaxyColorSet.length];
      const brightness = .68 + hash01('galaxy-bright-' + index, 101) * .32;
      galaxyDustColors.push(color.r * brightness, color.g * brightness, color.b * brightness);
      if (!isDark && index % (compactPreview ? 9 : 7) === 0) {
        const tangent = theta + Math.PI / 2;
        const length = .035 + hash01('galaxy-stroke-' + index, 103) * .13;
        galaxyDustStrokes.push(
          x - Math.cos(tangent) * length, y - Math.sin(tangent) * length * .3, z,
          x + Math.cos(tangent) * length, y + Math.sin(tangent) * length * .3, z,
        );
      }
    }
    const galaxyDustGeometry = new THREE.BufferGeometry();
    galaxyDustGeometry.setAttribute('position', new THREE.Float32BufferAttribute(galaxyDustPositions, 3));
    galaxyDustGeometry.setAttribute('color', new THREE.Float32BufferAttribute(galaxyDustColors, 3));
    const galaxyDust = new THREE.Points(galaxyDustGeometry, new THREE.PointsMaterial({
      size: compactPreview ? .054 : (sceneCompact ? .071 : .086),
      map: glow,
      alphaMap: glow,
      vertexColors: true,
      transparent: true,
      opacity: isDark ? .045 : .035,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    }));
    galaxyDust.rotation.set(.08, -.12, -.16);
    galaxyDust.name = 'starlight-three-dimensional-galaxy-dust-arms';
    nebulaField.add(galaxyDust);
    const galaxyClouds = new THREE.Group();
    galaxyClouds.name = 'starlight-layered-milky-way-clouds';
    const cloudCount = compactPreview ? 18 : (sceneCompact ? 30 : 42);
    for (let index = 0; index < cloudCount; index += 1) {
      const arm = index % 3;
      const progress = .08 + (Math.floor(index / 3) + .35) / Math.ceil(cloudCount / 3) * .9;
      const theta = progress * TAU * 1.42 + arm * TAU / 3 + .34;
      const radius = .68 + progress * 7.8;
      const cloud = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glow,
        color: nebulaColors[(arm + index) % nebulaColors.length],
        transparent: true,
        opacity: isDark ? (.014 + (1 - progress) * .012) : (.018 + (1 - progress) * .012),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        rotation: theta + Math.PI / 2,
      }));
      cloud.position.set(
        galaxyCenterX + Math.cos(theta) * radius,
        -.08 + Math.sin(theta) * radius * .29,
        -3.7 - progress * .86 - arm * .08,
      );
      cloud.scale.set(1.7 + progress * 2.1, .34 + progress * .3, 1);
      galaxyClouds.add(cloud);
    }
    galaxyClouds.rotation.copy(galaxyDust.rotation);
    nebulaField.add(galaxyClouds);
    const galaxyBrushwork = new THREE.Points(
      new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(galaxyDustStrokes, 3)),
      new THREE.PointsMaterial({
        color: isDark ? sceneAmbientB : sceneAccent.clone().lerp(sceneDeep, .18),
        map: glow,
        alphaMap: glow,
        size: compactPreview ? .025 : .034,
        sizeAttenuation: true,
        transparent: true,
        opacity: .045,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    galaxyBrushwork.rotation.copy(galaxyDust.rotation);
    galaxyBrushwork.name = 'starlight-galaxy-dust-brush-texture';
    nebulaField.add(galaxyBrushwork);
    const galaxyHeart = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glow,
      color: isDark ? sceneAmbientC : sceneAmbientA.clone().lerp(sceneWhite, .42),
      transparent: true,
      opacity: isDark ? .18 : .08,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    galaxyHeart.position.set(galaxyCenterX, -.08, -3.9);
    galaxyHeart.scale.set(3.4, 1.25, 1);
    galaxyHeart.name = 'starlight-galactic-dust-heart';
    nebulaField.add(galaxyHeart);

    // 近中景只留下柔软的光点与掠过的星芒。每一个装饰都有独立漂移、呼吸和深度，
    // 不再用静止十字、圆圈或直线把画面切碎。
    const celestialOrnaments = new THREE.Group();
    celestialOrnaments.name = 'starlight-celestial-ornaments';
    const ornamentColors = [sceneAccent, sceneAmbientA, sceneAmbientB, sceneAmbientC, sceneWhite]
      .map((tone, index) => tone.clone().lerp(sceneWhite, isDark ? .2 + index * .04 : .16 + index * .055));
    const ornamentCount = isDark ? (compactPreview ? 4 : 7) : (compactPreview ? 10 : sceneCompact ? 20 : 28);
    for (let index = 0; index < ornamentCount; index += 1) {
      const glint = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glow,
        alphaMap: glow,
        color: ornamentColors[index % ornamentColors.length],
        transparent: true,
        opacity: isDark ? .46 : .42,
        blending: isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: false,
        toneMapped: false,
      }));
      const baseX = (hash01('living-glint-x-' + index, 347) - .5) * 12;
      const baseY = (hash01('living-glint-y-' + index, 349) - .5) * 6;
      const depth = -2.2 - hash01('living-glint-z-' + index, 353) * 6.5;
      const size = (compactPreview ? .12 : .15) + hash01('living-glint-size-' + index, 359) * .2;
      glint.position.set(baseX, baseY, depth);
      glint.scale.set(size * (1.4 + index % 3 * .35), size, 1);
      glint.userData.baseX = baseX;
      glint.userData.baseY = baseY;
      glint.userData.phase = index * 1.73;
      glint.userData.baseOpacity = isDark ? .46 : .42;
      glint.name = 'starlight-living-cosmic-glint-' + (index + 1);
      celestialOrnaments.add(glint);
    }
    nebulaField.add(celestialOrnaments);
    scene.add(nebulaField);

    type SatelliteRuntime = {
      entry: MemoryIndexEntry;
      index: number;
      group: THREE.Group;
      baseScale: number;
      phase: number;
      speed: number;
      angle: number;
      worldWide: number;
      worldHigh: number;
      worldScale: number;
      spin: number;
      materials: Array<{ material: FadingMaterial; opacity: number }>;
    };
    type BreathingLayer = { object: THREE.Object3D; baseScale: THREE.Vector3 };
    type PlanetRuntime = {
      datum: PositionedDatum;
      group: THREE.Group;
      baseScale: number;
      satellites: SatelliteRuntime[];
      angle: number;
      compositionIndex: number;
      breathPhase: number;
      breathSpeed: number;
      breathAmount: number;
      breathingLayers: BreathingLayer[];
      pointMaterials: Array<{ material: THREE.PointsMaterial; size: number }>;
    };
    type FadingMaterial = THREE.Material & { opacity: number; transparent: boolean };
    type BurstSeedRuntime = {
      seed: FlyingGlobeSeed;
      materials: Array<{ material: FadingMaterial; opacity: number }>;
      delay: number;
      duration: number;
      age: number;
      active: boolean;
      origin: THREE.Vector3;
      drift: THREE.Vector3;
      side: THREE.Vector3;
      baseScale: number;
    };
    const hitTargets: THREE.Object3D[] = [];
    const heroHit = new THREE.Mesh(
      new THREE.SphereGeometry(1.28, 18, 12),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    );
    heroHit.name = 'aggregate-starlight-core-hit-target';
    heroHit.userData.id = featuredId || '__hero__';
    core.add(heroHit);
    hitTargets.push(heroHit);
    const planetRuntimes: PlanetRuntime[] = [];
    const planetById = new Map<string, PlanetRuntime>();
    const breathingLayersFor = (group: THREE.Group): BreathingLayer[] => [
      'memory-planet-middle-local-pappus-hairs',
      'memory-planet-outer-local-pappus-hairs',
      'memory-planet-middle-soft-tufts',
      'memory-planet-readable-pappus-crown',
      'memory-planet-sparse-complete-pappus',
      'memory-planet-dense-3d-fuzz',
      'memory-planet-dense-fuzz-lights',
      'memory-planet-hero-pappus-shell',
      'memory-planet-proven-fluffy-crown',
      'memory-planet-category-luminous-pappus-volume',
      'memory-planet-category-luminous-heart',
      'memory-planet-hero-velvet-volume',
      'memory-planet-hero-wispy-fibers',
      'memory-planet-velvet-dust',
      'memory-planet-thin-edge-halo',
      'memory-planet-category-nebula-aura',
    ].map((name) => group.getObjectByName(name)).filter((object): object is THREE.Object3D => Boolean(object)).map((object) => ({ object, baseScale: object.scale.clone() }));
    const coreBreathingLayers = breathingLayersFor(core);

    // 节点采用策划过的三簇前/中/远景位置；大弧轨道是独立空间骨架，节点只做小幅漂移，
    // 不再沿同一个圆均匀排成“培养皿”。
    const compositionPoint = (compositionIndex: number, clock: number): Point3 => {
      const anchor = COMPOSITION_ANCHORS[compositionIndex % COMPOSITION_ANCHORS.length];
      const angle = anchor.phase + clock * anchor.speed;
      let point: Point3 = {
        x: anchor.x + Math.cos(angle) * anchor.driftX,
        y: anchor.y + Math.sin(angle * 1.17) * anchor.driftY,
        z: anchor.z + Math.sin(angle * .73) * .08,
      };
      if (compactPreview) point = { x: point.x * .78 + .35, y: point.y * .64 + .02, z: point.z * .7 };
      else if (sceneCompact) {
        // Mobile uses an intentionally balanced constellation. The featured item is
        // represented by the central crown, so the remaining categories must not
        // inherit the desktop anchor set's right-heavy bias.
        const mobileAnchors: Point3[] = [
          { x: 0, y: -.12, z: .9 },
          { x: 2.08, y: 1.02, z: .1 },
          { x: -2.22, y: -.36, z: -.74 },
          { x: 2.34, y: -.22, z: -.28 },
          { x: -2.12, y: -1.42, z: .28 },
          { x: -.28, y: 1.78, z: -1.1 },
          { x: -2.48, y: -1.02, z: .3 },
          { x: -.18, y: -1.92, z: -.72 },
        ];
        const mobile = mobileAnchors[compositionIndex % mobileAnchors.length];
        point = {
          x: mobile.x + Math.cos(angle) * anchor.driftX * .28,
          y: mobile.y + Math.sin(angle * 1.17) * anchor.driftY * .34,
          z: mobile.z + Math.sin(angle * .73) * .04,
        };
      }
      return keepOutsideMainCrown(point);
    };

    // 极端纵横比下再做一次很轻的确定性排斥，确保漂移后也不会叠成一串。
    const spreadCategoryPoints = (rawPoints: Point3[]): Point3[] => {
      const points = rawPoints.map((point) => ({ ...point }));
      const minimumDistance = compactPreview ? .92 : (sceneCompact ? 1.12 : 1.28);
      for (let pass = 0; pass < 4; pass += 1) {
        for (let leftIndex = 0; leftIndex < points.length; leftIndex += 1) {
          for (let rightIndex = leftIndex + 1; rightIndex < points.length; rightIndex += 1) {
            const left = points[leftIndex];
            const right = points[rightIndex];
            let dx = right.x - left.x;
            let dy = right.y - left.y;
            let distance = Math.hypot(dx, dy);
            if (distance >= minimumDistance) continue;
            if (distance < .001) {
              const angle = hash01('planet-spacing-' + leftIndex + '-' + rightIndex, 197) * TAU;
              dx = Math.cos(angle);
              dy = Math.sin(angle);
              distance = 1;
            }
            const correction = (minimumDistance - distance) * .52;
            const unitX = dx / distance;
            const unitY = dy / distance;
            points[leftIndex] = keepOutsideMainCrown({ ...left, x: left.x - unitX * correction, y: left.y - unitY * correction });
            points[rightIndex] = keepOutsideMainCrown({ ...right, x: right.x + unitX * correction, y: right.y + unitY * correction });
          }
        }
      }
      return points;
    };

    const maxShare = Math.max(.001, ...positions.map((position) => Math.max(0, position.share)));
    positions.forEach((position, compositionIndex) => {
      const { id, item } = position;
      const anchor = COMPOSITION_ANCHORS[compositionIndex % COMPOSITION_ANCHORS.length];
      const itemColor = colorOf(item.color, accent);
      const seedSalt = Math.floor(hash01(id, 71) * 100000);
      const depthScale = compactPreview ? .82 : (sceneCompact ? .92 : 1);
      const shareAccent = .76 + Math.sqrt(Math.max(0, position.share) / maxShare) * .46;
      const runtimeScale = Math.max(.1, anchor.scale * depthScale * shareAccent);
      // The central crown already represents this category; only its transform
      // and hit target are needed here, not a second invisible crown.
      const planet = id === featuredId ? new THREE.Group() : (() => {
        const surface = createMemoryPlanetTexture(itemColor.clone().lerp(new THREE.Color(neutralAccent), .24), isDark, seedSalt);
        ownedTextures.add(surface);
        return createMemoryOrbitPlanet(
        sceneCompact,
        glow,
          crownPalette(item.color || accent),
          surface,
        itemColor.clone().lerp(new THREE.Color(isDark ? 0xb8c0d1 : 0xe8e5de), .16).getHex(),
        compactPreview ? .82 + hash01(id, 61) * .18 : .92 + hash01(id, 61) * .24,
        seedSalt,
        pappusGlyph,
        softTuft,
        1,
        { role: 'planet', variant: [0, 1, 2, 3, 0, 4, 2, 3][compositionIndex % 8], isDark, detail },
        );
      })();
      planet.name = 'indexed-starlight-planet-' + id;
      const previewPoint = compositionPoint(compositionIndex, 0);
      planet.position.set(previewPoint.x, previewPoint.y, previewPoint.z);
      planet.scale.setScalar(runtimeScale);
      planet.rotation.set((hash01(id, 89) - .5) * .5, hash01(id, 97) * TAU, (hash01(id, 101) - .5) * .36);
      const planetHit = new THREE.Mesh(new THREE.SphereGeometry(1.18, 14, 10), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      planetHit.userData.id = id;
      planet.add(planetHit);
      hitTargets.push(planetHit);

      // Card clicks open the immersive scene; seeds never appear in the card.
      const memories = detail ? memoryIndexFor(item).slice(0, MEMORY_SATELLITE_POOL) : [];
      const satellites: SatelliteRuntime[] = [];
      memories.forEach((entry, satelliteIndex) => {
        // A memory seed inherits its parent planet. The white hero releases
        // white seeds; coloured categories release softly brightened versions
        // of their own colour instead of unrelated purple/grey seeds.
        const satelliteColor = id === featuredId
          ? new THREE.Color(isDark ? 0xf4f7ff : 0xfffdf5)
          : itemColor.clone().lerp(new THREE.Color(isDark ? 0xe7edff : 0xfff8f4), isDark ? .16 : .045);
        const created = createDatumPappus(Math.floor(hash01(entry.id, 107) * 100000), sceneCompact, glow, satelliteColor);
        const group = created.group;
        const satelliteMaterials: Array<{ material: FadingMaterial; opacity: number }> = [];
        group.traverse((object) => {
          const renderable = object as THREE.Mesh | THREE.Line | THREE.Points;
          const entries = Array.isArray(renderable.material) ? renderable.material : renderable.material ? [renderable.material] : [];
          entries.forEach((entry) => {
            if (!('opacity' in entry)) return;
            const material = entry as FadingMaterial;
            material.transparent = true;
            satelliteMaterials.push({ material, opacity: material.opacity });
          });
        });
        const batchSlot = satelliteIndex % MEMORY_SATELLITE_LIMIT;
        // The highest-ranked memory in each batch occupies the calm upper
        // centre and grows slightly larger; later memories orbit around it.
        const phase = batchSlot === 0
          ? Math.PI / 2
          : batchSlot / Math.min(MEMORY_SATELLITE_LIMIT, Math.max(1, memories.length)) * TAU + .38;
        const importance = Math.max(0, Math.abs(entry.item?.value || 0));
        const baseScale = .16 + hash01(entry.id, 109) * .04
          + (batchSlot === 0 ? .06 : 0)
          + Math.min(.04, Math.log2(importance + 1) * .009);
        group.scale.setScalar(baseScale);
        group.name = 'memory-satellite-' + id + '-' + (satelliteIndex + 1);
        group.visible = false;
        created.hit.userData.id = id;
        created.hit.userData.memoryIndex = satelliteIndex;
        hitTargets.push(created.hit);
        planet.add(group);
        satellites.push({
          entry,
          index: satelliteIndex,
          group,
          baseScale,
          phase,
          speed: .052 + hash01(entry.id, 113) * .032,
          angle: phase,
          worldWide: 0,
          worldHigh: 0,
          worldScale: baseScale,
          spin: hash01(entry.id, 127) * TAU,
          materials: satelliteMaterials,
        });
      });
      systemRoot.add(planet);
      const pointMaterials: PlanetRuntime['pointMaterials'] = [];
      planet.traverse((object) => {
        if (!(object instanceof THREE.Points) || !(object.material instanceof THREE.PointsMaterial)) return;
        pointMaterials.push({ material: object.material, size: object.material.size });
        object.material.size *= runtimeScale;
      });
      const runtime = {
        datum: position,
        group: planet,
        baseScale: runtimeScale,
        satellites,
        angle: 0,
        compositionIndex,
        breathPhase: hash01(id, 137) * TAU,
        breathSpeed: TAU / (4.5 + hash01(id, 139) * 3),
        breathAmount: .015 + hash01(id, 149) * .02,
        breathingLayers: breathingLayersFor(planet),
        pointMaterials,
      };
      planetRuntimes.push(runtime);
      planetById.set(id, runtime);
    });

    // 复用一组完整三维飞絮：选中任意星球时从它的表面错峰脱离，随后随风弯曲并淡出。
    const burstSeeds: BurstSeedRuntime[] = createFlyingSeeds(3, sceneCompact, glow, heroPalette, 43001).map((seed, index) => {
      const materials: Array<{ material: FadingMaterial; opacity: number }> = [];
      seed.group.traverse((object) => {
        const renderable = object as THREE.Mesh | THREE.Line | THREE.Points;
        const entries = Array.isArray(renderable.material) ? renderable.material : renderable.material ? [renderable.material] : [];
        entries.forEach((entry) => {
          if (!('opacity' in entry)) return;
          const material = entry as FadingMaterial;
          material.transparent = true;
          materials.push({ material, opacity: material.opacity });
        });
      });
      const baseScale = seed.group.scale.x * (sceneCompact ? .5 : .58);
      seed.group.scale.setScalar(baseScale);
      seed.group.visible = false;
      seed.group.name = 'selected-planet-release-seed-' + (index + 1);
      systemRoot.add(seed.group);
      return {
        seed,
        materials,
        delay: index * .46,
        duration: 9.5 + index * .28,
        age: 0,
        active: false,
        origin: new THREE.Vector3(),
        drift: new THREE.Vector3(),
        side: new THREE.Vector3(),
        baseScale,
      };
    });
    let burstSelection: string | null = null;
    const departingSeeds: Array<ReturnType<typeof captureDepartingSeed> & {
      age: number; center: THREE.Vector3; label: HTMLElement | null; laneAngle: number; laneWidth: number; laneHeight: number;
    }> = [];
    let focusTransitionKey = 'universe||';
    let focusTransitionStartedAt = performance.now();
    let lastBatchOwner: string | null = null;
    let lastRenderedBatch = 0;
    let departingBatch: number | null = null;
    let batchSwitchStartedAt = 0;

    const flying: Array<FlyingGlobeSeed & { id: string }> = [];
    const rankedPositions = [...positions].sort((a, b) => b.share - a.share || a.code.localeCompare(b.code));
    // Keep a small atmospheric set around L0.  These seeds are decorative,
    // so they should read as distant slow movers rather than competing with
    // the selected planet's content batch.
    const flyingCount = compactPreview
      ? Math.min(4, rankedPositions.length)
      : Math.min(sceneCompact ? 6 : 8, Math.max(4, rankedPositions.length));
    Array.from({ length: rankedPositions.length ? flyingCount : 0 }, (_, index) => {
      const position = rankedPositions[index % rankedPositions.length];
      const seedPalette = seedPaletteFor(position.item.color || accent, position.id === featuredId);
      const seed = createFlyingSeeds(1, sceneCompact, glow, seedPalette, Math.floor(hash01(position.id + '|' + index, 127) * 100000))[0];
      const heroSeedOffsets = [
        [1.7, 1.12, -.18],
        [2.15, .58, -.72],
        [-1.72, 1.05, -.46],
      ] as const;
      const flightAngle = -.48 + index / Math.max(1, flyingCount - 1) * 1.52;
      const flightRadius = compactPreview ? 3.2 : (sceneCompact ? 4.45 : 6.25);
      if (!compactPreview && index < heroSeedOffsets.length) {
        seed.base.set(heroSeedOffsets[index][0], heroSeedOffsets[index][1], heroSeedOffsets[index][2]);
      } else {
        seed.base.set(
          Math.cos(flightAngle) * flightRadius * (1 + (index % 3) * .08),
          Math.sin(flightAngle) * flightRadius * (.42 + (index % 2) * .045),
          -.45 - (index % 4) * .42,
        );
      }
      seed.group.scale.multiplyScalar(
        (!compactPreview && index < heroSeedOffsets.length ? .32 : .18)
        + (index % 4) * .026
        + Math.min(.07, Math.sqrt(Math.max(0, position.share)) * .12),
      );
      seed.group.position.copy(seed.base);
      seed.group.name = 'indexed-memory-flying-seed-' + position.id + '-' + index;
      systemRoot.add(seed.group);
      flying.push({ ...seed, id: position.id });
    });

    const starGeometry = new THREE.BufferGeometry();
    const starPositions: number[] = [];
    const starColors: number[] = [];
    const starCount = isDark ? (compactPreview ? 48 : sceneCompact ? 120 : 180) : (compactPreview ? 168 : sceneCompact ? (detail ? 520 : 310) : (detail ? 1100 : 660));
    for (let index = 0; index < starCount; index += 1) {
      starPositions.push((hash01('star-x-' + index, 11) - .5) * 19, (hash01('star-y-' + index, 12) - .5) * 11, -2.4 - hash01('star-z-' + index, 13) * 14);
      const shade = isDark
        ? new THREE.Color(index % 11 === 0 ? 0x8ba0e0 : 0xdfe5f5)
        : (index % 11 === 0 ? sceneAmbientC : sceneAccent).clone().lerp(new THREE.Color(0xffffff), .54);
      starColors.push(shade.r, shade.g, shade.b);
    }
    starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
    starGeometry.setAttribute('color', new THREE.Float32BufferAttribute(starColors, 3));
    const stars = new THREE.Points(starGeometry, new THREE.PointsMaterial({
      size: sceneCompact ? .037 : .047, map: glow, alphaMap: glow, vertexColors: true,
      transparent: true, opacity: isDark ? .76 : .2,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    scene.add(stars);
    const deepStarPositions: number[] = [];
    const deepStarColors: number[] = [];
    const deepStarCount = isDark ? (compactPreview ? 120 : sceneCompact ? 280 : 420) : (compactPreview ? 840 : sceneCompact ? 1900 : 3200);
    for (let index = 0; index < deepStarCount; index += 1) {
      const depth = hash01('deep-star-depth-' + index, 109);
      deepStarPositions.push(
        (hash01('deep-star-x-' + index, 113) - .5) * (22 + depth * 12),
        (hash01('deep-star-y-' + index, 127) - .5) * (12 + depth * 8),
        -8 - depth * 28,
      );
      const tone = isDark
        ? new THREE.Color(index % 23 === 0 ? 0xe9d7bd : 0xaebfe8)
        : (index % 23 === 0 ? sceneAmbientA : sceneAmbientB).clone().lerp(sceneDeep, .32);
      const light = .48 + hash01('deep-star-light-' + index, 131) * .52;
      deepStarColors.push(tone.r * light, tone.g * light, tone.b * light);
    }
    const deepStarGeometry = new THREE.BufferGeometry();
    deepStarGeometry.setAttribute('position', new THREE.Float32BufferAttribute(deepStarPositions, 3));
    deepStarGeometry.setAttribute('color', new THREE.Float32BufferAttribute(deepStarColors, 3));
    const deepStars = new THREE.Points(deepStarGeometry, new THREE.PointsMaterial({
      size: compactPreview ? .021 : (sceneCompact ? .025 : .03),
      map: glow,
      alphaMap: glow,
      vertexColors: true,
      transparent: true,
      opacity: isDark ? .76 : .13,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    }));
    deepStars.name = 'starlight-deep-space-microstars';
    scene.add(deepStars);

    const foregroundDustPositions: number[] = [];
    const foregroundDustColors: number[] = [];
    const foregroundDustCount = isDark ? (compactPreview ? 8 : 16) : (compactPreview ? 18 : sceneCompact ? 34 : 54);
    for (let index = 0; index < foregroundDustCount; index += 1) {
      foregroundDustPositions.push(
        (hash01('near-dust-x-' + index, 137) - .5) * 14,
        (hash01('near-dust-y-' + index, 139) - .5) * 8,
        1.2 + hash01('near-dust-z-' + index, 149) * 5.2,
      );
      const tone = isDark
        ? new THREE.Color(index % 4 === 0 ? 0x9b8bc6 : 0xc8d7f4)
        : (index % 4 === 0 ? sceneAmbientC : sceneAccent).clone().lerp(new THREE.Color(0xffffff), .45);
      const light = .6 + hash01('near-dust-light-' + index, 151) * .4;
      foregroundDustColors.push(tone.r * light, tone.g * light, tone.b * light);
    }
    const foregroundDustGeometry = new THREE.BufferGeometry();
    foregroundDustGeometry.setAttribute('position', new THREE.Float32BufferAttribute(foregroundDustPositions, 3));
    foregroundDustGeometry.setAttribute('color', new THREE.Float32BufferAttribute(foregroundDustColors, 3));
    const foregroundDust = new THREE.Points(foregroundDustGeometry, new THREE.PointsMaterial({
      size: compactPreview ? .034 : (sceneCompact ? .046 : .062),
      map: microStar,
      alphaMap: microStar,
      vertexColors: true,
      transparent: true,
      opacity: isDark ? .16 : .18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    }));
    foregroundDust.name = 'starlight-near-lens-dust';
    scene.add(foregroundDust);
    const flarePositions = Array.from({ length: compactPreview ? 18 : (sceneCompact ? 42 : 64) }, (_, index) => new THREE.Vector3(
      (hash01('flare-x-' + index, 41) - .5) * 18,
      (hash01('flare-y-' + index, 43) - .5) * 10,
      -3.2 - hash01('flare-z-' + index, 47) * 11,
    ));
    const starFlares = new THREE.Points(
      new THREE.BufferGeometry().setFromPoints(flarePositions),
      new THREE.PointsMaterial({
        color: isDark ? 0xdbe5ff : 0xfbf8ea,
        size: sceneCompact ? .2 : .24,
        map: glow,
        alphaMap: glow,
        transparent: true,
      opacity: isDark ? .52 : .36,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    starFlares.name = 'starlight-universe-star-flares';
    scene.add(starFlares);
    const flareBasePositions = Float32Array.from(starFlares.geometry.getAttribute('position').array);
    const flareLightColors = new Float32Array(flareBasePositions.length);
    starFlares.geometry.setAttribute('color', new THREE.BufferAttribute(flareLightColors, 3));
    starFlares.material.vertexColors = true;

    // Several slow, looping light trails cross different depth planes. Their
    // colours come from the live theme palette and their movement is real,
    // so the background never reads as a frozen wallpaper.
    const cosmicComets = new THREE.Group();
    cosmicComets.name = 'starlight-theme-cosmic-flowing-comets';
    const cometTones = [sceneAmbientA, sceneAccent, sceneAmbientC];
    for (let index = 0; index < 3; index += 1) {
      const length = .82 + (index % 3) * .34;
      const trailPoints = Array.from({ length: 64 }, (_, particleIndex) => {
        const t = particleIndex / 63;
        const taper = Math.pow(t, 1.45);
        return new THREE.Vector3(-length * (1 - t), Math.sin(t * Math.PI) * (.025 + index * .008), (hash01('comet-trail-' + index + '-' + particleIndex, 367) - .5) * .025 * taper);
      });
      const trail = new THREE.Points(
        new THREE.BufferGeometry().setFromPoints(trailPoints),
        new THREE.PointsMaterial({
          color: cometTones[index % cometTones.length].clone().lerp(new THREE.Color(0xffffff), .34),
          map: glow,
          alphaMap: glow,
          size: compactPreview ? .026 : .034,
          sizeAttenuation: true,
          transparent: true,
        opacity: isDark ? .54 : .31,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      const trailColors = new Float32Array(64 * 3);
      for (let point = 0; point < 64; point += 1) {
        const light = Math.pow(point / 63, 2.2);
        trailColors.set([light, light, light], point * 3);
      }
      trail.geometry.setAttribute('color', new THREE.BufferAttribute(trailColors, 3));
      trail.material.vertexColors = true;
      trail.name = 'starlight-comet-particle-trail-' + (index + 1);
      const carrier = new THREE.Group();
      carrier.userData.baseY = [2.8, -1.8, 4.1][index];
      carrier.userData.depth = [-5.5, -8, -11][index];
      carrier.userData.phase = index * 7.6 + 2;
      carrier.add(trail);
      const head = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glow,
        alphaMap: glow,
        color: cometTones[index % cometTones.length].clone().lerp(sceneWhite, .56),
        transparent: true,
        opacity: isDark ? .92 : .72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }));
      head.position.set(0, 0, 0);
      head.scale.setScalar(sceneCompact ? .17 : .22);
      carrier.add(head);
      cosmicComets.add(carrier);
    }
    scene.add(cosmicComets);

    let raf = 0;
    let stopped = false;
    let shadersReady = false;
    let firstFrameReported = false;
    const sceneBackground = getComputedStyle(rootRef.current || host).background;
    const rememberCompletedFrame = () => {
      try {
        const frame = captureFallFrame(canvas, sceneBackground);
        if (frame) continuity.current.frame = frame;
      } catch {
        // An unavailable snapshot must not replace an existing complete frame.
      }
    };
    let stableTimer = 0;
    const frameClock = createFallFrameClock(sceneCompact ? 1000 / (standalonePwa ? 25 : 30) : 0);
    frameClock.reset(performance.now());
    let orbitClock = 0;
    let clusterProgress = 0;
    const seedReleaseGate = createSeedReleaseGate();
    let draggedObject: THREE.Object3D | null = null;
    let pointerDownTarget: PickTarget | null = null;
    let backgroundParallaxX = 0;
    let backgroundParallaxY = 0;
    let interactionUntil = 0;
    let fittedDistance = overviewDistance;
    let fittedInitialized = false;
    const activePointers = new Map<number, { x: number; y: number }>();
    const compactLabelIds = new Set([...positions]
      .sort((a, b) => b.share - a.share || a.code.localeCompare(b.code))
      .slice(0, 3)
      .map((position) => position.id));
    const mobileDetailLabelIds = new Set([...positions]
      .sort((a, b) => b.share - a.share || a.code.localeCompare(b.code))
      .slice(0, 5)
      .map((position) => position.id));
    let dragDistance = 0;
    let pinchDistance = 0;
    let lastX = 0;
    let lastY = 0;
    let renderWidth = 0;
    let renderHeight = 0;
    const orbitalOffset = new THREE.Vector3();
    const clusterOffset = new THREE.Vector3();
    const readingCameraTarget = new THREE.Vector3();
    let readingCameraDistance = 4.28;
    let previousViewLevel: FallViewLevel = 'universe';
    const inverseParentQuaternion = new THREE.Quaternion();
    const desiredSeedQuaternion = new THREE.Quaternion();
    const desiredSeedEuler = new THREE.Euler();
    const readingBounds = new THREE.Box3();
    const readingCenter = new THREE.Vector3();
    const readingCorner = new THREE.Vector3();
    let readingGap = 18;
    const scheduleRender = () => { if (!stopped && shadersReady && !raf) raf = requestAnimationFrame(render); };
    wakeRenderRef.current = scheduleRender;

    const resize = () => {
      const width = Math.max(1, Math.round(host.clientWidth));
      const height = Math.max(1, Math.round(host.clientHeight));
      if (renderWidth && Math.abs(renderWidth - width) <= 1 && Math.abs(renderHeight - height) <= 1) return;
      renderWidth = width;
      renderHeight = height;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      fittedDistance = overviewDistance * (detail && camera.aspect < .72 ? .94 / Math.max(.54, camera.aspect) : 1);
      if (!fittedInitialized) {
        cameraDistance = fittedDistance;
        fittedInitialized = true;
      }
      camera.updateProjectionMatrix();
      scheduleRender();
    };
    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const pick = (event: PointerEvent): PickTarget | null => {
      const rect = host.getBoundingClientRect();
      pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const intersection = raycaster.intersectObjects(hitTargets, false).find((entry) => entry.object.visible && entry.object.parent?.visible !== false);
      if (!intersection) return null;
      const id = String(intersection.object.userData.id || '');
      return id ? { id, memoryIndex: Number.isInteger(intersection.object.userData.memoryIndex) ? intersection.object.userData.memoryIndex : undefined } : null;
    };
    const objectForPick = (target: PickTarget | null): THREE.Object3D | null => {
      if (!target) return null;
      if (target.id === '__hero__' || (target.id === featuredId && viewLevelRef.current === 'universe')) return core;
      const runtime = planetById.get(target.id);
      if (!runtime) return null;
      return target.memoryIndex == null ? runtime.group : (runtime.satellites[target.memoryIndex]?.group || runtime.group);
    };
    const objectForDrag = (target: PickTarget | null): THREE.Object3D | null => {
      const level = viewLevelRef.current;
      const focused = selectedRef.current ? planetById.get(selectedRef.current) : undefined;
      // L1 belongs to the planet: even when the pointer starts over one of its
      // released seeds, the gesture turns the focused planet and its ring.
      if (level === 'planet' && focused) return selectedRef.current === featuredId ? core : focused.group;
      // L2 belongs to the chosen seed. Only after entering that seed does the
      // same gesture rotate the seed itself.
      if (level === 'memory' && focused) {
        return focused.satellites[selectedMemoryRef.current ?? -1]?.group || null;
      }
      if (!target) return null;
      return objectForPick(target);
    };
    const setHeroFocus = (value: boolean) => {
      heroFocusedRef.current = value;
      if (value) {
        selectedRef.current = null;
        selectedMemoryRef.current = null;
      }
      rootRef.current?.setAttribute('data-hero-focused', value ? 'true' : 'false');
    };

    const markInteraction = () => { interactionUntil = performance.now() + 1800; };
    const down = (event: PointerEvent) => {
      event.stopPropagation();
      activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const target = pick(event);
      if (activePointers.size === 1) {
        pointerDownTarget = target;
        draggedObject = objectForDrag(target);
      } else {
        pointerDownTarget = null;
        draggedObject = null;
      }
      lastX = event.clientX;
      lastY = event.clientY;
      dragDistance = 0;
      markInteraction();
      host.setPointerCapture?.(event.pointerId);
      scheduleRender();
    };
    const move = (event: PointerEvent) => {
      if (!activePointers.has(event.pointerId)) return;
      event.stopPropagation();
      const previousX = lastX;
      const previousY = lastY;
      activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const points = [...activePointers.values()];
      if (points.length >= 2) {
        draggedObject = null;
        const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
        if (pinchDistance) {
          userZoom = THREE.MathUtils.clamp(userZoom - (distance - pinchDistance) * .0035, .66, 1.48);
          dragDistance += Math.abs(distance - pinchDistance);
        }
        pinchDistance = distance;
      } else {
        const dx = event.clientX - previousX;
        const dy = event.clientY - previousY;
        dragDistance += Math.abs(dx) + Math.abs(dy);
        if (dragDistance > 3 && draggedObject) {
          if (viewLevelRef.current === 'memory') {
            draggedObject.userData.dragRotationY = (Number(draggedObject.userData.dragRotationY) || 0) + dx * .0072;
            draggedObject.userData.dragRotationX = THREE.MathUtils.clamp((Number(draggedObject.userData.dragRotationX) || 0) + dy * .0054, -.72, .72);
          } else {
            draggedObject.rotation.y += dx * .0072;
            draggedObject.rotation.x = THREE.MathUtils.clamp(draggedObject.rotation.x + dy * .0054, -.92, .92);
            if (draggedObject === core) {
              heroRingDragY += dx * .0072;
              heroRingDragX = THREE.MathUtils.clamp(heroRingDragX + dy * .0054, -.72, .72);
            }
          }
        } else if (dragDistance > 3 && !draggedObject && activePointers.size === 1) {
          backgroundParallaxX = THREE.MathUtils.clamp(backgroundParallaxX + dx * .0022, -.42, .42);
          backgroundParallaxY = THREE.MathUtils.clamp(backgroundParallaxY - dy * .0018, -.32, .32);
        }
      }
      lastX = event.clientX;
      lastY = event.clientY;
      markInteraction();
      scheduleRender();
    };
    const up = (event: PointerEvent) => {
      event.stopPropagation();
      const wasTap = dragDistance < 7 && activePointers.size === 1;
      activePointers.delete(event.pointerId);
      pinchDistance = 0;
      const remaining = [...activePointers.values()][0];
      if (remaining) { lastX = remaining.x; lastY = remaining.y; }
      else draggedObject = null;
      if (host.hasPointerCapture?.(event.pointerId)) host.releasePointerCapture?.(event.pointerId);
      if (wasTap) {
        const target = pick(event);
        const sameTarget = Boolean(target && pointerDownTarget
          && target.id === pointerDownTarget.id
          && target.memoryIndex === pointerDownTarget.memoryIndex);
        if (!detail) callbacksRef.current.onExpand?.();
        else if (sameTarget && target?.id === '__hero__' && featuredId) {
          // The visual hero is the largest real category, not a decorative
          // duplicate. Enter its L1 record layer immediately; from there drag
          // rotates the hero itself and tapping a released seed enters L2.
          setHeroFocus(false);
          callbacksRef.current.onChoose(featuredId);
        }
        else if (sameTarget && target?.memoryIndex != null && target.id === selectedRef.current) callbacksRef.current.onMemoryChoose(target.memoryIndex);
        else if (sameTarget && target) {
          setHeroFocus(false);
          callbacksRef.current.onChoose(target.id);
        }
      }
      pointerDownTarget = null;
      markInteraction();
      scheduleRender();
    };
    const cancelPointer = (event: PointerEvent) => {
      event.stopPropagation();
      activePointers.delete(event.pointerId);
      pinchDistance = 0;
      draggedObject = null;
      pointerDownTarget = null;
      if (host.hasPointerCapture?.(event.pointerId)) host.releasePointerCapture?.(event.pointerId);
      scheduleRender();
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      userZoom = THREE.MathUtils.clamp(userZoom + event.deltaY * .00085, .66, 1.48);
      markInteraction();
      scheduleRender();
    };
    const contextmenu = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
    };
    host.addEventListener('pointerdown', down);
    host.addEventListener('pointermove', move);
    host.addEventListener('pointerup', up);
    host.addEventListener('pointercancel', cancelPointer);
    host.addEventListener('lostpointercapture', cancelPointer);
    host.addEventListener('wheel', wheel, { passive: false });
    host.addEventListener('contextmenu', contextmenu);

    const boxesOverlap = (a: DOMRectLike, b: DOMRectLike) => !(a.right + 8 < b.left || a.left > b.right + 8 || a.bottom + 6 < b.top || a.top > b.bottom + 6);
    const projectWorldToScreen = (world: THREE.Vector3) => {
      const projected = world.clone().project(camera);
      return { world, x: (projected.x * .5 + .5) * host.clientWidth, y: (-projected.y * .5 + .5) * host.clientHeight, projected };
    };
    const projectToScreen = (object: THREE.Object3D) => {
      const world = new THREE.Vector3();
      object.getWorldPosition(world);
      return projectWorldToScreen(world);
    };

    function render(now: number) {
      raf = 0;
      if (stopped) return;
      const deltaMs = frameClock.advance(now);
      if (deltaMs == null) {
        scheduleRender();
        return;
      }
      const delta = deltaMs / 1000;
      const level = viewLevelRef.current;
      const memoryReading = level === 'memory';
      const planetPresentation = level === 'planet' || memoryReading;
      if (memoryReading && previousViewLevel !== 'memory') {
        readingCameraTarget.copy(cameraTarget);
        readingCameraDistance = cameraDistance;
      }
      previousViewLevel = level;
      const clusterTarget = navigationLevelRef.current === 'cluster' ? 1 : 0;
      clusterProgress = reducedMotion ? clusterTarget : clusterProgress + (clusterTarget - clusterProgress) * (1 - Math.exp(-deltaMs * .006));
      const selected = selectedRef.current ? planetById.get(selectedRef.current) : undefined;
      const selectedMemory = selected?.satellites[selectedMemoryRef.current ?? -1];
      const focusHalfHeight = (sceneCompact ? 4.28 : 3.72) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const focusHalfWidth = focusHalfHeight * camera.aspect;
      const focusHalfShortEdge = Math.min(focusHalfWidth, focusHalfHeight);
      const laneWidth = focusHalfWidth * .88;
      const laneHeight = Math.min(focusHalfHeight * .83, Math.max(focusHalfHeight * .66, focusHalfShortEdge * .84 + .22));
      const nextZoomContext = `${navigationLevelRef.current}|${selectedRef.current || ''}|${selectedMemoryRef.current ?? ''}`;
      if (nextZoomContext !== zoomContext) {
        zoomContext = nextZoomContext;
        userZoom = 1;
      }
      const selectedActiveBatch = selected ? memoryBatchRef.current % Math.max(1, Math.ceil(selected.satellites.length / MEMORY_SATELLITE_LIMIT)) : 0;
      const activeClusters = clustersRef.current.map((indices, index) => ({ index, indices: indices.filter(seedIndex => Math.floor(seedIndex / MEMORY_SATELLITE_LIMIT) === selectedActiveBatch) })).filter(cluster => cluster.indices.length > 1);
      const nextBatchOwner = selectedRef.current;
      if (nextBatchOwner !== lastBatchOwner || level !== 'planet') {
        lastBatchOwner = nextBatchOwner;
        lastRenderedBatch = memoryBatchRef.current;
        departingBatch = null;
      } else if (memoryBatchRef.current !== lastRenderedBatch) {
        const batchCount = selected ? Math.max(1, Math.ceil(selected.satellites.length / MEMORY_SATELLITE_LIMIT)) : 1;
        const previousVisualBatch = lastRenderedBatch % batchCount;
        // Snapshot every outgoing record with its exact world transform and text.
        // This also works when a one-page category reuses the same record objects.
        if (selected) {
          const previousSatellites = selected.satellites.filter((satellite) => Math.floor(satellite.index / MEMORY_SATELLITE_LIMIT) === previousVisualBatch)
            .sort((a, b) => a.angle - b.angle);
          previousSatellites.forEach((previous, index) => {
            // Snapshot the whole outgoing batch, including seeds that were
            // still waiting in the entry queue. Skipping hidden entries made
            // part of a batch appear frozen or vanish on the next click.
            if (departingSeeds.length >= 40) return;
            const captured = captureDepartingSeed(previous.group, systemRoot);
            const recordLabel = satelliteLabelRefs.current[selected.datum.id + '::' + previous.index];
            const familyIndex = clustersRef.current.findIndex(indices => indices.filter(index => Math.floor(index / MEMORY_SATELLITE_LIMIT) === previousVisualBatch)[0] === previous.index);
            const sourceLabel = recordLabel?.getAttribute('aria-hidden') === 'false' ? recordLabel : clusterLabelRefs.current[familyIndex];
            const label = sourceLabel?.getAttribute('aria-hidden') === 'false' ? sourceLabel.cloneNode(true) as HTMLElement : null;
            if (label) {
              label.removeAttribute('data-memory-satellite');
              label.setAttribute('data-departing-seed-label', 'true');
              label.setAttribute('aria-hidden', 'true');
              label.tabIndex = -1;
              label.style.pointerEvents = 'none';
              label.style.transition = 'none';
              rootRef.current?.appendChild(label);
            }
            captured.group.name = 'departing-record-seed';
            departingSeeds.push({ ...captured, label, age: -index * .18, center: selected.group.position.clone(),
              laneAngle: previous.angle, laneWidth, laneHeight });
          });
          rootRef.current?.setAttribute('data-last-seed-release', `${selected.datum.id}|${memoryBatchRef.current}`);
        }
        departingBatch = null;
        lastRenderedBatch = memoryBatchRef.current;
        batchSwitchStartedAt = now;
      }
      const departingProgress = departingBatch == null ? 1 : THREE.MathUtils.clamp((now - batchSwitchStartedAt) / 2100, 0, 1);
      if (departingProgress >= 1) departingBatch = null;
      const nextFocusTransitionKey = `${navigationLevelRef.current}|${selectedRef.current || ''}|${selectedMemoryRef.current ?? ''}|${memoryBatchRef.current}`;
      if (nextFocusTransitionKey !== focusTransitionKey) {
        focusTransitionKey = nextFocusTransitionKey;
        focusTransitionStartedAt = now;
      }
      const focusTransitionProgress = THREE.MathUtils.clamp((now - focusTransitionStartedAt - (memoryBatchRef.current > 0 ? 420 : 180)) / 2400, 0, 1);
      const seedReleaseProgress = level === 'planet' ? seedReleaseGate.progress(now, departingSeeds.length, nextFocusTransitionKey, reducedMotion) : 1;
      rootRef.current?.setAttribute('data-seed-batch-phase', departingSeeds.length && seedReleaseProgress < 1 ? 'crossing' : departingSeeds.length ? 'departing' : seedReleaseProgress < 1 ? 'releasing' : 'settled');
      const moving = autoRotateRef.current && !reducedMotion;
      if (moving) orbitClock += delta;
      if (level !== 'universe' && heroFocusedRef.current) setHeroFocus(false);
      const heroFocused = level === 'universe' && heroFocusedRef.current;
      if (now > interactionUntil) {
        const recovery = 1 - Math.exp(-deltaMs * .0024);
        backgroundParallaxX += (0 - backgroundParallaxX) * recovery * .22;
        backgroundParallaxY += (0 - backgroundParallaxY) * recovery * .22;
      }
      systemRoot.rotation.y = 0;
      systemRoot.rotation.x = 0;
      systemRoot.rotation.z = compactPreview ? -.018 : (sceneCompact ? -.035 : 0);

      const featuredPlanetFocused = planetPresentation && selected?.datum.id === featuredId;
      const coreTarget = level === 'universe'
        ? coreBaseScale * (heroFocused ? 1.14 : 1)
        : featuredPlanetFocused
          ? (memoryReading
            ? core.scale.x
            : planetFocusScale(core.userData.crownRadius, focusHalfShortEdge, coreBaseScale, fittedDistance - core.position.z, sceneCompact ? 4.28 : 3.72) * (1 - clusterProgress * .92))
          : memoryReading ? core.scale.x : coreBaseScale * .2;
      const coreScale = reducedMotion ? coreTarget : core.scale.x + (coreTarget - core.scale.x) * (1 - Math.exp(-deltaMs * .005));
      core.scale.setScalar(coreScale);
      const readingUsesCoreContext = memoryReading && selected?.datum.id !== featuredId && core.visible;
      core.visible = level === 'universe'
        || (!memoryReading && (featuredPlanetFocused && clusterProgress < .995))
        || readingUsesCoreContext;
      if (moving) {
        core.rotation.y += delta * .035;
        core.rotation.z = -.16 + Math.sin(orbitClock * .08) * .035;
      }
      moveHeroRing(orbitClock, heroRingDragX, heroRingDragY);
      // The luminous center stays optically stable while the fibers and ring
      // rotate; breathing the glow made it appear to flare at certain angles.
      coreBreathingLayers.forEach(({ object, baseScale }) => object.scale.copy(baseScale));

      const categoryPoints = spreadCategoryPoints(planetRuntimes.map((runtime) => {
        // Freeze the surrounding constellation while a record is being read;
        // the selected seed can breathe without the rest of the scene drifting
        // out from underneath it.
        if (!memoryReading) runtime.angle = orbitClock;
        return compositionPoint(runtime.compositionIndex, runtime.angle);
      }));
      planetRuntimes.forEach((runtime, runtimeIndex) => {
        const { datum, group, baseScale } = runtime;
        const point = categoryPoints[runtimeIndex];
        const isSelected = runtime === selected;
        const featuredSelected = isSelected && datum.id === featuredId && level !== 'universe';
        // 主星代表数量最多的分类；点它时沿镜头轴飞近，不能先跳回旁边那颗重复分类球。
        if (!memoryReading) {
          if (featuredSelected) group.position.copy(core.position);
          else group.position.set(point.x, point.y, point.z);
        }
        if (moving && !(isSelected && level !== 'universe')) {
          group.rotation.y += delta * datum.layout.spinSpeed;
          group.rotation.z += delta * datum.layout.spinSpeed * .13;
        }
        if (isSelected && level !== 'universe' && focusTransitionProgress < .995) {
          const settle = 1 - Math.exp(-deltaMs * .0065);
          group.rotation.x += (0 - group.rotation.x) * settle;
          group.rotation.y += (0 - group.rotation.y) * settle;
          group.rotation.z += (0 - group.rotation.z) * settle;
        }
        // 聚焦层使用稳定的世界尺寸，避免大分类把卫星轨道一起放大到手机屏幕之外。
        const focusScale = planetPresentation
          ? planetFocusScale(Number(group.userData.crownRadius) || 1.4, focusHalfShortEdge, baseScale, fittedDistance - point.z, sceneCompact ? 4.28 : 3.72) * (1 - clusterProgress * .92)
          : (sceneCompact ? .14 : .24);
        const targetScale = memoryReading ? group.scale.x : level === 'universe'
          ? baseScale
          : isSelected
            ? focusScale
            : baseScale * (planetPresentation ? .64 : .1);
        const nextScale = reducedMotion ? targetScale : group.scale.x + (targetScale - group.scale.x) * (1 - Math.exp(-deltaMs * .006));
        group.scale.setScalar(nextScale);
        runtime.pointMaterials.forEach(({ material, size }) => { material.size = size * nextScale; });
        // Reading a seed changes the selected seed's scale, not the surrounding
        // constellation. Keep context planets intact; only the duplicate crown
        // inside the selected category may retreat when the hero is focused.
        group.children.forEach((child) => {
          if (memoryReading && isSelected && selectedMemory) {
            // The selected category morphs into its chosen seed. Its crown is
            // removed locally so it cannot cover the enlarged seed; all other
            // category planets remain in the surrounding constellation.
            child.visible = child.name.startsWith('memory-satellite-');
          } else {
            child.visible = !featuredSelected && clusterProgress < .995;
          }
        });
        const breath = moving ? 1 + Math.sin(orbitClock * runtime.breathSpeed + runtime.breathPhase) * runtime.breathAmount : 1;
        runtime.breathingLayers.forEach(({ object, baseScale: layerScale }) => object.scale.copy(layerScale).multiplyScalar(breath));
        group.visible = level === 'universe'
          ? datum.id !== featuredId
          : planetPresentation
            ? true
            : isSelected;
        const parentScale = Math.max(.001, nextScale);
        runtime.satellites.forEach((satellite) => {
          const isMemory = satellite === selectedMemory;
          const batchCount = Math.max(1, Math.ceil(runtime.satellites.length / MEMORY_SATELLITE_LIMIT));
          const activeBatch = memoryBatchRef.current % batchCount;
          const isInActiveBatch = navigationLevelRef.current === 'cluster'
            ? clusterIndicesRef.current?.includes(satellite.index) === true
            : Math.floor(satellite.index / MEMORY_SATELLITE_LIMIT) === activeBatch;
          const isDepartingBatch = isSelected && level === 'planet' && departingBatch != null
            && Math.floor(satellite.index / MEMORY_SATELLITE_LIMIT) === departingBatch % batchCount
            && !isInActiveBatch && departingProgress < 1;
          const batchSlot = satellite.index % MEMORY_SATELLITE_LIMIT;
          const batchEntryProgress = level === 'planet'
            ? seedEntryProgress(seedReleaseProgress, batchSlot, reducedMotion)
            : 1;
          const showSatellite = isSelected && ((level === 'planet' && ((isInActiveBatch && batchEntryProgress > .015) || isDepartingBatch))
            || (memoryReading && (isMemory || isInActiveBatch)));
          satellite.group.visible = showSatellite;
          const departureOpacity = isDepartingBatch ? Math.pow(1 - departingProgress, 1.35) : 1;
          const readingBrightness = memoryReading && isMemory ? (isDark ? 1.16 : 1.42) : 1;
          satellite.materials.forEach(({ material, opacity }) => { material.opacity = Math.min(1, opacity * departureOpacity * readingBrightness); });
          const visibleCount = Math.min(MEMORY_SATELLITE_LIMIT, runtime.satellites.length - activeBatch * MEMORY_SATELLITE_LIMIT);
          const familyIndex = activeClusters.findIndex(family => family.indices.includes(satellite.index));
          const family = activeClusters[familyIndex];
          const restAngle = family
            ? (familyIndex % 2 === 0 ? Math.PI / 2 : Math.PI * 1.5)
              + (family.indices.indexOf(satellite.index) - (family.indices.length - 1) / 2) * .42
            : seedRestAngle(batchSlot, Math.max(1, visibleCount));
          // Incoming and outgoing seeds use the exact same ellipse. Only phase
          // changes; there is no second radial path or late cluster-position snap.
          const satelliteAngle = memoryReading ? satellite.angle : restAngle - (1 - batchEntryProgress) * Math.PI * .9;
          satellite.angle = satelliteAngle;
          satellite.worldWide = laneWidth;
          satellite.worldHigh = laneHeight;
          seedLanePoint(satelliteAngle, laneWidth, laneHeight, orbitalOffset);
          const driftWeight = THREE.MathUtils.smoothstep(batchEntryProgress, .65, 1);
          if (!memoryReading) {
            orbitalOffset.y += seedHover(orbitClock, satellite.phase, focusHalfHeight * .09) * driftWeight;
            orbitalOffset.x += Math.sin(orbitClock * .37 + satellite.phase) * .035 * driftWeight;
          }
          // A cluster becomes a detached constellation of full seeds: the
          // parent crown retreats while the seeds spread into their own shape.
          const clusterSlot = clusterIndicesRef.current?.indexOf(satellite.index) ?? -1;
          if (level === 'planet' && clusterProgress > .001 && clusterSlot >= 0) {
            const count = clusterIndicesRef.current?.length ?? 1;
            const centeredSlot = clusterSlot - (count - 1) / 2;
            clusterOffset.set(
              centeredSlot * Math.min(sceneCompact ? .68 : .88, focusHalfWidth * 1.15 / Math.max(1, count - 1)) + Math.sin(orbitClock * .24 + satellite.phase) * .06,
              .22 + Math.cos(centeredSlot * 1.3) * .32 + Math.sin(orbitClock * .32 + satellite.phase) * .07,
              Math.sin(clusterSlot * 2.4) * .32,
            );
            orbitalOffset.lerp(clusterOffset, clusterProgress);
          }
          if (isDepartingBatch) {
            const gust = departingProgress * departingProgress;
            orbitalOffset.x += (sceneCompact ? 2.45 : 3.5) * gust;
            orbitalOffset.y += (sceneCompact ? .92 : 1.36) * gust + Math.sin(departingProgress * Math.PI) * .28;
            orbitalOffset.z += Math.sin(satellite.phase) * (sceneCompact ? .42 : .7) * gust;
          }
          // The focused planet owns the L1 drag. Counter-rotate its children so
          // the released seeds keep their independent world-space orbits instead
          // of looking like the objects being dragged.
          inverseParentQuaternion.copy(group.quaternion).invert();
          if (!memoryReading) satellite.group.position.copy(orbitalOffset.applyQuaternion(inverseParentQuaternion)).divideScalar(parentScale);
          const windLean = moving ? Math.sin(orbitClock * (level === 'memory' && isMemory ? .84 : .6) + satellite.phase) * (level === 'memory' && isMemory ? .18 : .1) : 0;
          if (level === 'memory' && isMemory) {
            // Reading view: tip the pappus disc toward the camera while the
            // beak trails sideways. This reads as a living, ring-like flying
            // seed instead of a vertical pin, yet keeps a slight wind sway.
            desiredSeedEuler.set(
              1.05 + windLean * .2 + (Number(satellite.group.userData.dragRotationX) || 0),
              .16 + Math.cos(orbitClock * .62 + satellite.phase) * (moving ? .12 : 0) + (Number(satellite.group.userData.dragRotationY) || 0),
              .46 + windLean * .48,
            );
          } else {
            if (moving) satellite.spin += delta * (.2 + satellite.index * .024);
            // In the orbital view every seed follows the tangent of the ellipse,
            // instead of every achene standing vertically like a row of pins.
            desiredSeedEuler.set(0, satellite.spin, satelliteAngle + windLean);
          }
          desiredSeedQuaternion.setFromEuler(desiredSeedEuler);
          satellite.group.quaternion.copy(inverseParentQuaternion).multiply(desiredSeedQuaternion);
          const satelliteWorldScale = memoryReading
            ? (isMemory ? (sceneCompact ? .78 : .88) : satellite.worldScale)
            : satellite.baseScale * (navigationLevelRef.current === 'cluster' ? 1.08 : .86);
          satellite.worldScale = reducedMotion
            ? satelliteWorldScale
            : satellite.worldScale + (satelliteWorldScale - satellite.worldScale) * (1 - Math.exp(-deltaMs * .008));
          const releaseScale = level === 'planet' ? .38 + batchEntryProgress * .62 : 1;
          satellite.group.scale.setScalar(satellite.worldScale * releaseScale / parentScale);
        });
      });

      const currentBurstSelection = selectedRef.current;
      if (currentBurstSelection !== burstSelection) {
        burstSelection = currentBurstSelection;
        burstSeeds.forEach((burst) => {
          burst.active = false;
          burst.seed.group.visible = false;
        });
        const sourceId = selectedRef.current;
        const source = sourceId ? planetById.get(sourceId) : undefined;
        if (source && !reducedMotion) {
          const releaseColor = sourceId === featuredId
            ? new THREE.Color(isDark ? 0xf4f7ff : 0xfffdf5)
            : colorOf(source.datum.item.color, accent).lerp(new THREE.Color(isDark ? 0xf2f5ff : 0xfffffb), isDark ? .34 : .18);
          burstSeeds.forEach((burst, index) => {
            const angle = -.72 + index * .285;
            // Start the decorative release just outside the crown.  The old
            // .72 multiplier put the first frame inside the pappus silhouette,
            // so the seed looked glued to the selected planet before it joined
            // the outward spiral.
            const sourceRadius = Math.max(.55, source.group.scale.x * (sceneCompact ? 1.18 : 1.3));
            const surfaceOffset = new THREE.Vector3(
              Math.cos(angle) * sourceRadius,
              Math.sin(angle) * sourceRadius * .76,
              ((index % 3) - 1) * sourceRadius * .24,
            ).applyEuler(source.group.rotation);
            burst.origin.copy(source.group.position).add(surfaceOffset);
            burst.drift.set(.62 + index * .075, .34 + (index % 3) * .095, -.12 + (index % 2) * .24);
            burst.side.set(index % 2 ? -.16 : .13, .07 + index * .012, index % 3 === 0 ? .16 : -.08);
            burst.age = 0;
            burst.active = true;
            burst.seed.group.position.copy(burst.origin);
            burst.seed.group.scale.setScalar(burst.baseScale);
            burst.materials.forEach(({ material, opacity }) => {
              material.opacity = opacity;
              const tinted = material as FadingMaterial & { color?: THREE.Color };
              tinted.color?.copy(releaseColor);
            });
          });
          rootRef.current?.setAttribute('data-last-seed-release', currentBurstSelection!);
        }
      }

      let burstActive = false;
      burstSeeds.forEach((burst, index) => {
        if (!burst.active) return;
        burstActive = true;
        burst.age += delta;
        const elapsed = burst.age - burst.delay;
        if (elapsed < 0) {
          burst.seed.group.visible = false;
          return;
        }
        if (elapsed >= burst.duration) {
          burst.active = false;
          burst.seed.group.visible = false;
          return;
        }
        const progress = elapsed / burst.duration;
        burst.seed.group.visible = true;
        const source = selectedRef.current ? planetById.get(selectedRef.current) : undefined;
        const center = source?.group.position || burst.origin;
        burst.seed.group.position.copy(seedDeparturePosition(burst.origin, center, progress, sceneCompact ? 1.35 : 1.95));
        burst.seed.group.rotation.y += delta * (.12 + index * .012);
        burst.seed.group.rotation.z = Math.sin(progress * Math.PI * 1.35 + index * .42) * .18;
        burst.seed.group.scale.setScalar(burst.baseScale * (.82 + progress * .24));
        const fade = progress < .66 ? 1 : Math.max(0, (1 - progress) / .34);
        burst.materials.forEach(({ material, opacity }) => { material.opacity = opacity * fade; });
      });

      flying.forEach((seed, index) => {
        // A few non-interactive seeds form the near atmosphere of L0. Real
        // memory seeds are still released separately only after opening a planet.
        // A few small atmospheric seeds stay in the frame while drilling into
        // a planet. They are decorative (no hit target) and move slowly, so
        // the L1/L2 context does not collapse into an empty backdrop.
        seed.group.visible = level !== 'memory' || index < 2;
        if (!moving) return;
        const time = orbitClock * seed.speed + seed.phase;
        seed.group.position.set(seed.base.x + Math.sin(time * .72 + index) * .22, seed.base.y + Math.sin(time * .93) * .18, seed.base.z + Math.cos(time * .58 + index) * .14);
        seed.group.rotation.y += delta * .18;
        seed.group.rotation.z = Math.sin(time * .7) * .12;
      });
      if (moving) {
        // Separate drifting lights pulse out of phase across near/middle space.
        // The distant star field stays quiet, keeping clear depth and empty areas.
        const flarePosition = starFlares.geometry.getAttribute('position') as THREE.BufferAttribute;
        const flareColor = starFlares.geometry.getAttribute('color') as THREE.BufferAttribute;
        for (let index = 0; index < flarePosition.count; index += 1) {
          const phase = index * 2.39996;
          const time = orbitClock * (.22 + index % 5 * .027) + phase;
          flarePosition.setXYZ(index,
            flareBasePositions[index * 3] + Math.sin(time) * .38,
            flareBasePositions[index * 3 + 1] + Math.cos(time * .78) * .22,
            flareBasePositions[index * 3 + 2] + Math.sin(time * .45) * .26);
          const light = .22 + Math.pow(.5 + .5 * Math.sin(orbitClock * (.65 + index % 4 * .13) + phase), 3) * .78;
          flareColor.setXYZ(index, light, light, light);
        }
        flarePosition.needsUpdate = true;
        flareColor.needsUpdate = true;
        stars.rotation.y += delta * .004;
        starFlares.rotation.y += delta * .0025;
        deepStars.rotation.y -= delta * .0014;
        foregroundDust.rotation.y += delta * .008;
        foregroundDust.rotation.z -= delta * .0022;
        galaxyDust.rotation.z = -.16 + Math.sin(orbitClock * .035) * .045;
        galaxyBrushwork.rotation.z = galaxyDust.rotation.z + Math.sin(orbitClock * .11) * .018;
        galaxyClouds.rotation.z = galaxyDust.rotation.z + Math.sin(orbitClock * .075) * .035;
        celestialOrnaments.rotation.z = Math.sin(orbitClock * .055) * .018;
        celestialOrnaments.children.forEach((child, index) => {
          const phase = Number(child.userData.phase) || 0;
          const baseX = Number(child.userData.baseX) || 0;
          const baseY = Number(child.userData.baseY) || 0;
          child.position.x = baseX + Math.sin(orbitClock * (.18 + index * .004) + phase) * (.26 + index % 3 * .035);
          child.position.y = baseY + Math.cos(orbitClock * (.15 + index * .003) + phase) * (.18 + index % 2 * .035);
          const material = (child as THREE.Sprite).material as THREE.SpriteMaterial;
          if (material?.isSpriteMaterial) material.opacity = (Number(child.userData.baseOpacity) || .2) * (.58 + Math.sin(orbitClock * (.72 + index * .026) + phase) * .32);
        });
        nebulaField.children.forEach((child, index) => {
          if (!child.name.startsWith('starlight-galactic-wind-ribbon-')) return;
          child.rotation.z += delta * (.0025 + index * .0007);
          child.position.x = Math.sin(orbitClock * .04 + index) * .16;
          child.position.y = Math.cos(orbitClock * .035 + index * .8) * .09;
        });
        const flareMaterial = starFlares.material as THREE.PointsMaterial;
        flareMaterial.opacity = (isDark ? .52 : .36) + Math.sin(orbitClock * 1.35) * (isDark ? .1 : .09);
        const nearLightMaterial = foregroundDust.material as THREE.PointsMaterial;
        const nearBase = memoryReading ? (isDark ? .1 : .12) : (isDark ? .16 : .18);
        nearLightMaterial.opacity = nearBase + Math.sin(orbitClock * .82 + 1.4) * (isDark ? .02 : .024);
      }
      nebulaField.children.forEach((child, index) => {
        if (!child.name.startsWith('starlight-volumetric-galactic-mist-')) return;
        const material = (child as THREE.Sprite).material as THREE.SpriteMaterial;
        material.rotation += Math.sin(orbitClock * (.045 + index * .008) + index) * .00038;
        child.position.x += Math.sin(orbitClock * (.052 + index * .009) + index * 1.7) * .0009;
        child.position.y += Math.cos(orbitClock * (.041 + index * .007) + index * 1.2) * .00055;
      });
      cosmicComets.children.forEach((comet) => {
        const phase = Number(comet.userData.phase) || 0;
        const elapsed = (orbitClock + phase) % 25;
        const progress = Math.min(1, elapsed / 6.5);
        comet.visible = elapsed < 6.5;
        comet.position.set(-8 + progress * 17, Number(comet.userData.baseY) - progress * 2.8 + Math.sin(progress * Math.PI) * .35, Number(comet.userData.depth));
        comet.rotation.z = Math.atan2(-2.8 + Math.cos(progress * Math.PI) * Math.PI * .35, 17);
        const fade = Math.sin(progress * Math.PI) ** 1.3 * (level === 'memory' ? .3 : 1);
        ((comet.children[0] as THREE.Points).material as THREE.PointsMaterial).opacity = (isDark ? .68 : .48) * fade;
        ((comet.children[1] as THREE.Sprite).material as THREE.SpriteMaterial).opacity = (isDark ? .85 : .65) * fade;
      });
      cosmicFlow.update(orbitClock, level === 'memory', renderer.getPixelRatio(), cameraDistance, camera.aspect, camera.fov);

      scene.updateMatrixWorld(true);
      const desiredTarget = new THREE.Vector3();
      if (level === 'universe' && heroFocused) core.getWorldPosition(desiredTarget);
      else if (level === 'planet' && selected) {
        selected.group.getWorldPosition(desiredTarget);
        if (navigationLevelRef.current === 'cluster' && clusterIndicesRef.current?.length) {
          const groupCenter = new THREE.Vector3();
          clusterIndicesRef.current.forEach((index) => {
            const satellite = selected.satellites[index];
            if (satellite) groupCenter.add(satellite.group.getWorldPosition(new THREE.Vector3()));
          });
          groupCenter.divideScalar(clusterIndicesRef.current.length);
          desiredTarget.lerp(groupCenter, .7);
        }
      }
      else if (level === 'memory' && selectedMemory) {
        selectedMemory.group.getWorldPosition(desiredTarget);
        // Exclude invisible picking volumes. Measure the complete visible seed
        // and the actual wrapped text so short and long passages share a center.
        readingBounds.makeEmpty();
        for (const name of ['memory-seed-fine-pappus-hairs', 'memory-seed-beak', 'memory-seed-achene']) {
          const part = selectedMemory.group.getObjectByName(name);
          if (part) readingBounds.expandByObject(part, true);
        }
        if (!readingBounds.isEmpty()) {
          const readDistance = readingCameraDistance * userZoom;
          const readingHeight = host!.clientHeight;
          const readingPixelsPerWorld = readingHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * readDistance);
          const seedHeight = (readingBounds.max.y - readingBounds.min.y) * readingPixelsPerWorld;
          const measuredText = memoryBandRef.current?.scrollHeight || 44;
          const layout = readingComposition(readingHeight, seedHeight, measuredText, detail ? 76 : 44);
          readingBounds.getCenter(readingCenter);
          // Keep the L1 camera and every neighbouring object in place. Only
          // the chosen seed moves into the reading position and grows.
          const correction = new THREE.Vector3(
            readingCameraTarget.x - readingCenter.x,
            readingCameraTarget.y + (readingHeight / 2 - layout.seedCenter) / readingPixelsPerWorld - readingCenter.y,
            readingCameraTarget.z - desiredTarget.z,
          ).multiplyScalar(reducedMotion ? 1 : 1 - Math.exp(-deltaMs * .008));
          selectedMemory.group.getWorldPosition(readingCenter).add(correction);
          selectedMemory.group.position.copy(selectedMemory.group.parent!.worldToLocal(readingCenter));
          scene.updateMatrixWorld(true);
          readingGap = layout.gap;
          if (memoryBandRef.current) memoryBandRef.current.style.maxHeight = layout.textMaxHeight + 'px';
        }
      }
      if (memoryReading) desiredTarget.copy(readingCameraTarget);
      const desiredDistance = (level === 'universe'
        ? (heroFocused ? (sceneCompact ? 5.4 : 4.65) : fittedDistance)
        : level === 'planet'
          ? (sceneCompact ? 4.28 : 3.72)
          : readingCameraDistance) * userZoom;
      const cameraEase = reducedMotion ? 1 : 1 - Math.exp(-deltaMs * .0048);
      cameraTarget.lerp(desiredTarget, cameraEase);
      cameraDistance += (desiredDistance - cameraDistance) * cameraEase;
      const parallaxEase = reducedMotion ? 1 : 1 - Math.exp(-deltaMs * .0036);
      nebulaField.position.x += (cameraTarget.x * .075 + backgroundParallaxX * .7 - nebulaField.position.x) * parallaxEase;
      nebulaField.position.y += (cameraTarget.y * .05 + backgroundParallaxY * .7 - nebulaField.position.y) * parallaxEase;
      nebulaField.rotation.z = Math.sin(orbitClock * .04) * .006 + cameraTarget.x * .0015;
      stars.position.x += (cameraTarget.x * .026 + backgroundParallaxX * .34 - stars.position.x) * parallaxEase;
      stars.position.y += (cameraTarget.y * .018 + backgroundParallaxY * .34 - stars.position.y) * parallaxEase;
      deepStars.position.x += (cameraTarget.x * .012 + backgroundParallaxX * .16 - deepStars.position.x) * parallaxEase;
      deepStars.position.y += (cameraTarget.y * .008 + backgroundParallaxY * .16 - deepStars.position.y) * parallaxEase;
      foregroundDust.position.x += (cameraTarget.x * .11 + backgroundParallaxX * .96 - foregroundDust.position.x) * parallaxEase;
      foregroundDust.position.y += (cameraTarget.y * .075 + backgroundParallaxY * .96 - foregroundDust.position.y) * parallaxEase;
      camera.position.set(cameraTarget.x, cameraTarget.y, cameraTarget.z + cameraDistance);
      camera.lookAt(cameraTarget);
      camera.updateMatrixWorld(true);
      for (let index = departingSeeds.length - 1; index >= 0; index -= 1) {
        const seed = departingSeeds[index];
        seed.age += delta;
        const frame = seedDepartureFrame(seed.age, reducedMotion ? .5 : 4.8);
        if (frame.done || level !== 'planet') {
          seed.label?.remove();
          seed.dispose();
          departingSeeds.splice(index, 1);
          continue;
        }
        seedLanePoint(seed.laneAngle + frame.progress * Math.PI * 2.06, seed.laneWidth, seed.laneHeight, orbitalOffset).add(seed.center);
        const joining = THREE.MathUtils.smoothstep(frame.progress, 0, .12);
        // Preserve the captured hover offset on the first frame, easing it out
        // while joining the same lane behind which the next batch is arriving.
        seedLanePoint(seed.laneAngle, seed.laneWidth, seed.laneHeight, clusterOffset).add(seed.center);
        orbitalOffset.addScaledVector(readingCenter.copy(seed.origin).sub(clusterOffset), 1 - joining);
        seed.group.position.copy(orbitalOffset);
        seed.group.quaternion.copy(seed.rotation).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(
          Math.sin(frame.progress * Math.PI) * .16, frame.travel * .45, -frame.travel * .3,
        )));
        seed.group.scale.copy(seed.scale).multiplyScalar(1 - frame.progress * .14);
        seed.materials.forEach(({ material, opacity }) => { material.opacity = opacity * frame.opacity; });
        if (seed.label) {
          const screen = projectToScreen(seed.group);
          seed.label.style.left = screen.x + 'px';
          seed.label.style.top = screen.y + (sceneCompact ? 18 : 22) + 'px';
          seed.label.style.opacity = String(frame.opacity);
          seed.label.style.transform = `translateX(-50%) rotate(${-frame.travel * 8}deg)`;
        }
      }
      rootRef.current?.setAttribute('data-departing-seed-count', String(departingSeeds.length));
      renderer.render(scene, camera);
      if (!firstFrameReported) {
        firstFrameReported = true;
        rememberCompletedFrame();
        canvas!.style.opacity = '1';
        setHasRenderedFrame(true);
        stableTimer = window.setTimeout(() => {
          webglRetryCount.current = 0;
          rootRef.current?.setAttribute('data-webgl-stability', 'stable');
        }, 8000);
      }

      const width = host!.clientWidth;
      const height = host!.clientHeight;
      const pixelsPerWorld = height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * Math.max(.1, cameraDistance));
      const occupied: DOMRectLike[] = [];
      if (level === 'universe') {
        const coreScreen = projectToScreen(core);
        const coreLabelExclusion = pixelsPerWorld * core.scale.x * .94 + (compactPreview ? 8 : 14);
        occupied.push({ left: coreScreen.x - coreLabelExclusion, right: coreScreen.x + coreLabelExclusion, top: coreScreen.y - coreLabelExclusion, bottom: coreScreen.y + coreLabelExclusion });
      }
      const topGuard = detail ? 96 : (compactPreview ? 34 : 45);
      const bottomGuard = detail ? Math.max(96, height * .13) : (compactPreview ? 26 : 44);
      const controlRect: DOMRectLike | null = detail ? {
        left: width - (sceneCompact ? 126 : 154),
        right: width,
        top: 0,
        bottom: topGuard + 76,
      } : null;
      const readableTangent = (dx: number, dy: number) => {
        const length = Math.max(.001, Math.hypot(dx, dy));
        let degrees = Math.atan2(dy, dx) * 180 / Math.PI;
        if (degrees > 90) degrees -= 180;
        if (degrees < -90) degrees += 180;
        return {
          x: dx / length,
          y: dy / length,
          degrees: THREE.MathUtils.clamp(degrees, -32, 32),
        };
      };
      const placeWithoutHiding = (
        baseX: number,
        baseY: number,
        rawWidth: number,
        rawHeight: number,
        tangentX: number,
        tangentY: number,
        degrees: number,
      ) => {
        const radians = Math.abs(degrees) * Math.PI / 180;
        const labelWidth = Math.abs(Math.cos(radians)) * rawWidth + Math.abs(Math.sin(radians)) * rawHeight;
        const labelHeight = Math.abs(Math.sin(radians)) * rawWidth + Math.abs(Math.cos(radians)) * rawHeight;
        const normalX = -tangentY;
        const normalY = tangentX;
        const shifts = [
          [0, 0],
          [tangentX * 28, tangentY * 28], [-tangentX * 28, -tangentY * 28],
          [tangentX * 56, tangentY * 56], [-tangentX * 56, -tangentY * 56],
          [normalX * 34, normalY * 34], [-normalX * 34, -normalY * 34],
          [0, 42], [0, -42], [0, 76], [0, -76],
        ];
        let best: { x: number; y: number; box: DOMRectLike; score: number } | undefined;
        shifts.forEach(([shiftX, shiftY], index) => {
          const x = THREE.MathUtils.clamp(baseX + shiftX, labelWidth / 2 + 8, width - labelWidth / 2 - 8);
          const y = THREE.MathUtils.clamp(baseY + shiftY, topGuard + labelHeight / 2, height - bottomGuard - labelHeight / 2);
          const box = { left: x - labelWidth / 2, right: x + labelWidth / 2, top: y - labelHeight / 2, bottom: y + labelHeight / 2 };
          const overlapCount = occupied.reduce((count, entry) => count + (boxesOverlap(entry, box) ? 1 : 0), 0);
          const controlPenalty = controlRect && boxesOverlap(controlRect, box) ? 20 : 0;
          const score = overlapCount * 10 + controlPenalty + index * .01;
          if (!best || score < best.score) best = { x, y, box, score };
        });
        return best!;
      };
      planetRuntimes.map((runtime) => ({ runtime, screen: projectToScreen(runtime.group) }))
        .sort((a, b) => b.screen.world.z - a.screen.world.z || a.runtime.datum.code.localeCompare(b.runtime.datum.code))
        .forEach(({ runtime, screen }) => {
          const label = labelRefs.current[runtime.datum.id];
          if (!label) return;
          // 行星和轨道可以出框，但 01–08 仍作为边缘轨道刻度留在安全视区，不能随机消失。
          const show = level === 'universe' && screen.projected.z > -1 && screen.projected.z < 1
            && (!compactPreview || compactLabelIds.has(runtime.datum.id))
            && (!detail || !sceneCompact || mobileDetailLabelIds.has(runtime.datum.id));
          const button = label.querySelector('button');
          if (!show) {
            label.style.opacity = '0';
            label.style.pointerEvents = 'none';
            label.setAttribute('aria-hidden', 'true');
            if (button) button.tabIndex = -1;
            return;
          }
          const before = compositionPoint(runtime.compositionIndex, runtime.angle - .12);
          const after = compositionPoint(runtime.compositionIndex, runtime.angle + .12);
          const beforeScreen = projectWorldToScreen(systemRoot.localToWorld(new THREE.Vector3(before.x, before.y, before.z)));
          const afterScreen = projectWorldToScreen(systemRoot.localToWorld(new THREE.Vector3(after.x, after.y, after.z)));
          const tangent = readableTangent(afterScreen.x - beforeScreen.x, afterScreen.y - beforeScreen.y);
          const outwardX = screen.x - width * .5;
          const outwardY = screen.y - height * .5;
          const outwardLength = Math.max(1, Math.hypot(outwardX, outwardY));
          const crownClearance = pixelsPerWorld * runtime.group.scale.x * (compactPreview ? .78 : .92) + (compactPreview ? 8 : 14);
          const placement = placeWithoutHiding(
            screen.x + outwardX / outwardLength * crownClearance,
            screen.y + outwardY / outwardLength * crownClearance,
            label.offsetWidth || (compactPreview ? 82 : 174),
            label.offsetHeight || (compactPreview ? 24 : 44),
            tangent.x,
            tangent.y,
            tangent.degrees,
          );
          label.style.left = placement.x + 'px';
          label.style.top = placement.y + 'px';
          label.style.opacity = '1';
          label.style.pointerEvents = 'auto';
          label.setAttribute('aria-hidden', 'false');
          label.style.transform = 'translate(-50%, -50%)';
          if (button) button.tabIndex = 0;
          occupied.push({ left: placement.box.left - 8, right: placement.box.right + 8, top: placement.box.top - 8, bottom: placement.box.bottom + 8 });
        });

      const activeSatelliteKeys = new Set<string>();
      if (level === 'planet' && selected) {
        selected.satellites.forEach((satellite) => {
          const key = selected.datum.id + '::' + satellite.index;
          const batchCount = Math.max(1, Math.ceil(selected.satellites.length / MEMORY_SATELLITE_LIMIT));
          const activeBatch = memoryBatchRef.current % batchCount;
          if (navigationLevelRef.current === 'cluster'
            ? !clusterIndicesRef.current?.includes(satellite.index)
            : Math.floor(satellite.index / MEMORY_SATELLITE_LIMIT) !== activeBatch) return;
          activeSatelliteKeys.add(key);
          const label = satelliteLabelRefs.current[key];
          if (!label) return;
          const screen = projectToScreen(satellite.group.getObjectByName('memory-seed-achene') || satellite.group);
          const visible = screen.projected.z > -1 && screen.projected.z < 1
            && screen.projected.x > -.98 && screen.projected.x < .98
            && screen.projected.y > -.94 && screen.projected.y < .94;
          if (!visible) {
            label.style.opacity = '0';
            label.style.pointerEvents = 'none';
            label.setAttribute('aria-hidden', 'true');
            label.tabIndex = -1;
            return;
          }
          // 文字直接从飞种下方生长成一条风摆尾迹，不再独立漂成横向标签。
          label.style.left = THREE.MathUtils.clamp(screen.x, 24, width - 24) + 'px';
          label.style.top = THREE.MathUtils.clamp(screen.y + (sceneCompact ? 18 : 22), topGuard, height - bottomGuard - 58) + 'px';
          const belongsToCluster = navigationLevelRef.current === 'planet' && activeClusters.some(cluster => cluster.indices.includes(satellite.index));
          const labelEntryProgress = seedEntryProgress(seedReleaseProgress, satellite.index % MEMORY_SATELLITE_LIMIT, reducedMotion);
          const labelReady = labelEntryProgress > .5 && satellite.group.visible && !belongsToCluster;
          label.style.opacity = labelReady ? '1' : '0';
          label.style.pointerEvents = labelReady ? 'auto' : 'none';
          label.style.transform = 'translateX(-50%)';
          label.setAttribute('aria-hidden', labelReady ? 'false' : 'true');
          label.tabIndex = labelReady ? 0 : -1;
        });
      }
      Object.entries(satelliteLabelRefs.current).forEach(([key, label]) => {
        if (!label || activeSatelliteKeys.has(key)) return;
        label.style.opacity = '0';
        label.style.pointerEvents = 'none';
        label.setAttribute('aria-hidden', 'true');
        label.tabIndex = -1;
      });
      Object.entries(clusterLabelRefs.current).forEach(([key, label]) => {
        if (!label) return;
        const family = activeClusters.find(cluster => cluster.index === Number(key));
        let visible = navigationLevelRef.current === 'planet' && selected != null && family != null && seedReleaseProgress > .65;
        if (visible && selected && family) {
          clusterOffset.set(0, 0, 0);
          for (const index of family.indices) {
            const seed = selected.satellites[index];
            clusterOffset.add((seed.group.getObjectByName('memory-seed-achene') || seed.group).getWorldPosition(readingCorner));
          }
          clusterOffset.divideScalar(family.indices.length);
          const anchor = projectWorldToScreen(clusterOffset);
          visible = anchor.x > 60 && anchor.x < width - 60 && anchor.y > 16 && anchor.y < height - 24;
          label.style.left = anchor.x + 'px';
          label.style.top = THREE.MathUtils.clamp(anchor.y + 10, topGuard, height - bottomGuard - 30) + 'px';
          label.style.transform = `translate(-50%, 0) rotate(${Math.sin(orbitClock * .12 + Number(key)) * 5}deg)`;
        }
        label.style.opacity = visible ? '.85' : '0';
        label.style.pointerEvents = visible ? 'auto' : 'none';
        label.setAttribute('aria-hidden', visible ? 'false' : 'true');
        label.tabIndex = visible ? 0 : -1;
      });
      const memoryBand = memoryBandRef.current;
      if (memoryBand && level === 'memory' && selectedMemory) {
        const seedScreen = projectToScreen(selectedMemory.group);
        let seedBottom = seedScreen.y;
        let seedLeft = width;
        let seedRight = 0;
        // Project actual silhouette vertices, not a rotated bounding cube whose
        // empty corners would introduce a large gap below a tilted seed.
        for (const name of ['memory-seed-fine-pappus-hairs', 'memory-seed-beak', 'memory-seed-achene']) {
          const part = selectedMemory.group.getObjectByName(name) as THREE.Mesh | undefined;
          const positions = part?.geometry?.getAttribute('position');
          if (!part || !positions) continue;
          for (let vertex = 0; vertex < positions.count; vertex += 1) {
            readingCorner.fromBufferAttribute(positions, vertex).applyMatrix4(part.matrixWorld).project(camera);
            seedBottom = Math.max(seedBottom, (1 - readingCorner.y) * height / 2);
            seedLeft = Math.min(seedLeft, (readingCorner.x + 1) * width / 2);
            seedRight = Math.max(seedRight, (readingCorner.x + 1) * width / 2);
          }
        }
        memoryBand.style.left = THREE.MathUtils.clamp((seedLeft + seedRight) / 2, width * .46, width * .54) + 'px';
        const textTop = Math.max(topGuard, Math.min(seedBottom + readingGap, height - 60));
        memoryBand.style.top = textTop + 'px';
        memoryBand.style.maxHeight = Math.max(0, Math.min(parseFloat(memoryBand.style.maxHeight) || height * .38, height - 24 - textTop)) + 'px';
        memoryBand.style.opacity = '1';
      }
      rootRef.current?.setAttribute('data-motion-frame', String(Math.floor(orbitClock * 24) % 10000));
      const cameraSettled = cameraTarget.distanceTo(desiredTarget) < .004 && Math.abs(cameraDistance - desiredDistance) < .004;
      const recovering = now < interactionUntil + 3800
        || Math.abs(backgroundParallaxX) + Math.abs(backgroundParallaxY) > .002;
      if ((!reducedMotion && (moving || recovering || burstActive)) || departingSeeds.length > 0 || (level === 'planet' && seedReleaseProgress < 1) || !cameraSettled) scheduleRender();
    }
    const onContextLost = (event: Event) => {
      event.preventDefault();
      canvas.style.opacity = '0';
      setHasRenderedFrame(false);
      setWebglFailed(true);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    // Compile every material, including the still-hidden memory seeds, before
    // revealing a frame. Zooming changes transforms only, never model assembly.
    ownedTextures.forEach((texture) => renderer.initTexture(texture));
    const compileController = new AbortController();
    renderer.compile(scene, camera);
    const compileContext = renderer.getContext();
    const parallelCompile = compileContext.getExtension('KHR_parallel_shader_compile');
    const compilation = waitForFallPrograms(compileContext, (renderer.info.programs || []).map(program => program.program as WebGLProgram), parallelCompile?.COMPLETION_STATUS_KHR, compileController.signal);
    void compilation.then(() => {
      if (stopped || renderer.getContext().isContextLost()) return;
      // Compilation alone does not upload hidden geometry. Warm the complete
      // scene offscreen once, so first focus never uploads a seed mid-transition.
      const warmTarget = new THREE.WebGLRenderTarget(16, 16, { depthBuffer: true });
      const visibility: Array<{ object: THREE.Object3D; visible: boolean; culled: boolean }> = [];
      const previousTarget = renderer.getRenderTarget();
      try {
        scene.traverse((object) => {
          visibility.push({ object, visible: object.visible, culled: object.frustumCulled });
          object.visible = true;
          object.frustumCulled = false;
        });
        renderer.setRenderTarget(warmTarget);
        renderer.render(scene, camera);
      } finally {
        visibility.forEach(({ object, visible, culled }) => { object.visible = visible; object.frustumCulled = culled; });
        renderer.setRenderTarget(previousTarget);
        warmTarget.dispose();
      }
      shadersReady = true;
      frameClock.reset(performance.now());
      rootRef.current?.setAttribute('data-shader-readiness', 'complete');
      scheduleRender();
    }).catch(() => {
      if (stopped) return;
      canvas.style.opacity = '0';
      setWebglFailed(true);
    });
    return () => {
      // Copy while the drawing buffer is valid, before disposing this renderer.
      // This runs once per rebuild/unmount, never in the steady animation loop.
      // A completed frame is already cached from the live renderer. Avoid one
      // more synchronous full draw on the close-button event path.
      stopped = true;
      compileController.abort();
      wakeRenderRef.current = () => {};
      if (raf) cancelAnimationFrame(raf);
      if (stableTimer) window.clearTimeout(stableTimer);
      resizeObserver.disconnect();
      host.removeEventListener('pointerdown', down);
      host.removeEventListener('pointermove', move);
      host.removeEventListener('pointerup', up);
      host.removeEventListener('pointercancel', cancelPointer);
      host.removeEventListener('lostpointercapture', cancelPointer);
      host.removeEventListener('wheel', wheel);
      host.removeEventListener('contextmenu', contextmenu);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      departingSeeds.forEach((seed) => seed.label?.remove());
      // React StrictMode may close a scene while KHR compilation is still
      // polling. Keep its materials alive until that poll finishes; disposing
      // now invalidates currentProgram and can flash/fail during the next view.
      const releaseResources = () => {
        const releaseSteps = [
          ...departingSeeds.map(seed => () => seed.dispose()),
          () => disposeObject3D(scene),
          ...[...ownedTextures].map(texture => () => texture.dispose()),
          () => renderer.renderLists.dispose(),
          () => renderer.dispose(),
          () => { if (!canvas.isConnected) renderer.forceContextLoss(); },
        ];
        for (const release of releaseSteps) {
          try { release(); } catch (error) { console.warn('Lapis resource cleanup failed', error); }
        }
      };
      // Disposal of a dense Three.js scene can take long enough to block the
      // close-button event's next paint.  Give React/browser one or two frames
      // to commit the collapsed view first, with a timer fallback for hidden
      // tabs where requestAnimationFrame is throttled.
      const releaseResourcesAfterPaint = () => new Promise<void>((resolve) => {
        let settled = false;
        let firstFrame = 0;
        let secondFrame = 0;
        let fallback = 0;
        const run = () => {
          if (settled) return;
          settled = true;
          if (fallback) window.clearTimeout(fallback);
          if (firstFrame) window.cancelAnimationFrame(firstFrame);
          if (secondFrame) window.cancelAnimationFrame(secondFrame);
          releaseResources();
          resolve();
        };
        fallback = window.setTimeout(run, 96);
        if (typeof window.requestAnimationFrame === 'function') {
          firstFrame = window.requestAnimationFrame(() => {
            secondFrame = window.requestAnimationFrame(run);
          });
        }
      });
      rootRef.current?.setAttribute('data-webgl-cleanup', 'raf-stopped listeners-removed release-after-paint renderer-disposed context-release-if-detached');
      return compilation.then(releaseResourcesAfterPaint, releaseResourcesAfterPaint);
    };
    };
    const handoff = handoffFallScene(continuity.current, initializeScene);
    void handoff.ready.catch(() => { if (!handoff.cancelled) setWebglFailed(true); });
    return () => handoff.cancel();
  }, [accent, compact, continuity, detail, featured, featuredId, isDark, positions, sceneVisible, themePalette.signature, webglFailed, webglRevision]);

  const selected = selectedId ? positions.find((position) => position.id === selectedId) : undefined;
  const selectedMemoryPool = selected ? memoryIndexFor(selected.item).slice(0, MEMORY_SATELLITE_POOL) : [];
  const selectedBatchCount = Math.max(1, Math.ceil(selectedMemoryPool.length / MEMORY_SATELLITE_LIMIT));
  const selectedBatch = memoryBatch % selectedBatchCount;
  const selectedMemoryEntries = selectedMemoryPool
    .map((memory, index) => ({ memory, index }))
    .filter(({ index }) => navigationLevel === 'memory'
      ? index === selectedMemoryIndex
      : navigationLevel === 'cluster'
        ? clusterIndicesRef.current?.includes(index)
        : Math.floor(index / MEMORY_SATELLITE_LIMIT) === selectedBatch);
  const selectedMemories = selectedMemoryEntries.map(({ memory }) => memory);
  const selectedMemory = selectedMemoryIndex != null ? selectedMemoryPool[selectedMemoryIndex] : undefined;
  const webglFallbackExhausted = webglFailed && nextWebglRetryAttempt(webglRetryCount.current) == null;
  const webglRecovering = !webglFallbackExhausted && (webglFailed || !hasRenderedFrame);
  const themeAccent = colorOf(themePalette.accent, accent);
  const accentRgb = `${Math.round(themeAccent.r * 255)},${Math.round(themeAccent.g * 255)},${Math.round(themeAccent.b * 255)}`;
  const ambientA = colorOf(themePalette.ambientA, themePalette.accent);
  const ambientB = colorOf(themePalette.ambientB, themePalette.accent);
  const ambientC = colorOf(themePalette.ambientC, themePalette.accent);
  const ambientRgb = (color: THREE.Color) => `${Math.round(color.r * 255)},${Math.round(color.g * 255)},${Math.round(color.b * 255)}`;
  // 白天只借当前主题的色相，不继承灰黄浑浊的明度：保持清澈、发光、仍能一眼认出所选方案。
  const dayStart = cleanThemeTone(themePalette.page, '#d8edf0', .91, .2);
  const dayMid = cleanThemeTone(themePalette.accent, '#aacfdc', .77, .3);
  const dayEnd = cleanThemeTone(themePalette.ambientC, '#bccce5', .68, .32);
  const nightStart = mixThemeColor(themePalette.page, '#010208', .91, '#02040c');
  const nightMid = mixThemeColor(themePalette.pageDeep, '#030617', .86, '#040817');
  const nightEnd = mixThemeColor(themePalette.ambientC, '#04030d', .88, '#090716');
  const surface = isDark
    ? `radial-gradient(ellipse at 50% 34%, rgba(${accentRgb},.34), transparent 31%), radial-gradient(ellipse at 14% 72%, rgba(${ambientRgb(ambientB)},.25), transparent 38%), radial-gradient(ellipse at 86% 78%, rgba(${ambientRgb(ambientC)},.22), transparent 34%), radial-gradient(ellipse at 42% 96%, rgba(${ambientRgb(ambientA)},.13), transparent 30%), linear-gradient(148deg, ${nightStart} 0%, ${nightMid} 52%, ${nightEnd} 100%)`
    : `radial-gradient(ellipse at 48% 20%, rgba(255,255,255,.58), transparent 23%), radial-gradient(ellipse at 48% 45%, rgba(255,255,255,.2), transparent 31%), radial-gradient(ellipse at 6% 62%, rgba(${ambientRgb(ambientA)},.28), transparent 45%), radial-gradient(ellipse at 94% 78%, rgba(${ambientRgb(ambientC)},.34), transparent 43%), radial-gradient(ellipse at 58% 92%, rgba(${ambientRgb(ambientB)},.24), transparent 36%), linear-gradient(148deg, ${dayStart} 0%, ${dayMid} 53%, ${dayEnd} 100%)`;
  const grain = isDark
    ? 'radial-gradient(circle, rgba(235,240,255,.52) 0 .45px, transparent .72px), radial-gradient(circle, rgba(133,153,221,.32) 0 .5px, transparent .82px)'
    : 'radial-gradient(circle, rgba(57,88,126,.18) 0 .36px, transparent .68px), radial-gradient(circle, rgba(113,92,151,.11) 0 .42px, transparent .78px)';
  const topInset = detail ? 'calc(env(safe-area-inset-top, 0px) + 2px)' : '4px';
  const rightInset = detail ? 'calc(env(safe-area-inset-right, 0px) + 14px)' : '12px';
  const leftInset = detail ? 'calc(env(safe-area-inset-left, 0px) + 7px)' : '7px';
  const bottomInset = detail ? 'calc(env(safe-area-inset-bottom, 0px) + 18px)' : '12px';

  return (
    <div
      ref={rootRef}
      className={'relative isolate overflow-hidden ' + (detail ? 'h-full w-full' : (compact ? 'h-[168px]' : 'h-[350px] sm:h-[410px]') + ' rounded-[24px]')}
      data-memory-overview="starlight-constellation"
      data-starlight-visualization="asymmetric-three-level-memory-universe"
      data-starlight-theme={isDark ? 'night' : 'day'}
      data-starlight-theme-palette={themePalette.signature}
      data-starlight-theme-source={readPreviewSurfaceMode() ? 'preview-override' : 'global-theme'}
      data-cosmic-depth-layers="deep-microstars-nebula-orbits-crowns-celestial-ornaments-near-dust-flying-seeds"
      data-starlight-geometry="true-3d-volume-front-back-parallax"
      data-click-seed-release="three-complete-seeds-staggered-wind-curve"
      data-starlight-detail={detail ? 'immersive' : 'overview'}
      data-compact-preview={compact && !detail ? 'true' : undefined}
      data-compact-preview-height={compact && !detail ? '168' : undefined}
      data-starlight-level={navigationLevel}
      data-memory-seed-batch={`${selectedBatch + 1}/${selectedBatchCount}`}
      data-focus-planet={selectedId || undefined}
      data-focus-memory={selectedMemory?.id}
      data-motion={motionIsReduced() ? 'reduced' : 'full'}
      data-render-surface={webglFallbackExhausted ? 'seed-head-fallback' : webglRecovering ? 'webgl-recovering' : 'webgl'}
      data-pwa-render-policy="single-context-bounded-retry-no-wireframe-flash"
      style={{ background: surface, boxShadow: isDark ? 'inset 0 0 140px rgba(0,0,0,.7)' : `inset 0 0 170px rgba(${ambientRgb(ambientC)},.3), inset 0 0 74px rgba(${ambientRgb(ambientB)},.16)` }}
    >
      <style>{`@keyframes starlightGlyphWind{0%,100%{transform:translateX(0) rotate(0deg)}35%{transform:translateX(4px) rotate(2.2deg)}70%{transform:translateX(-2.5px) rotate(-1.5deg)}}@keyframes starlightMemoryWind{0%,100%{transform:translateY(0) rotate(0deg)}45%{transform:translateY(-1.5px) rotate(.65deg)}75%{transform:translateY(1px) rotate(-.45deg)}}@keyframes starlightOrbitLabelWind{0%,100%{transform:translate(0,0) rotate(0deg)}40%{transform:translate(4px,-2px) rotate(1.8deg)}72%{transform:translate(-2px,1px) rotate(-1.1deg)}}`}</style>
      <div className="pointer-events-none absolute inset-0" data-starlight-grain="two-scale" style={{ backgroundImage: grain, backgroundPosition: '0 0, 13px 19px', backgroundSize: '11px 17px, 29px 43px', mixBlendMode: 'screen', opacity: isDark ? .1 : 0 }} />
      <div className="pointer-events-none absolute inset-0" data-starlight-vignette="quiet-space" style={{ background: isDark ? 'radial-gradient(ellipse at 52% 46%, transparent 27%, rgba(0,0,0,.58) 100%)' : `radial-gradient(ellipse at 48% 34%, rgba(255,255,255,.35), transparent 27%), radial-gradient(ellipse at 48% 45%, transparent 39%, rgba(${ambientRgb(ambientA)},.08) 62%, rgba(${ambientRgb(ambientC)},.28) 100%)` }} />
      <div ref={hostRef} className="absolute inset-0" role="group" aria-label={ariaLabel} aria-busy={webglRecovering} data-starlight-3d="true" style={{ touchAction: detail ? 'none' : 'pan-y' }}>
        {!webglFailed && sceneVisible && <canvas ref={canvasRef} className="absolute inset-0 h-full w-full cursor-grab transition-opacity duration-300 active:cursor-grabbing" style={{ opacity: hasRenderedFrame ? 1 : 0 }} aria-label={ariaLabel + '，拖动只旋转点中的星球，双指或滚轮缩放，并逐级进入行星和记忆卫星'} />}
        {webglRecovering && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center" style={{ background: continuity.current.frame?.background || surface }} data-starlight-webgl-recovery="soft-crown-no-wireframe">
            {continuity.current.frame
              ? <CompletedSceneFrame frame={continuity.current.frame} />
              : <div className="flex h-full w-full items-end justify-center pb-12 text-[10px] tracking-[.16em]" role="status" style={{ color: isDark ? '#c5d5ec' : '#526c85', background: 'radial-gradient(ellipse at 50% 46%, rgba(215,231,255,.12), transparent 54%)' }}>星空正在汇聚</div>}
          </div>
        )}
        {webglFallbackExhausted && <StaticFallGalaxy positions={positions} compact={compact} detail={detail} isDark={isDark} accent={accent} ariaLabel={ariaLabel} viewLevel={viewLevel} selected={selected} selectedMemoryIndex={selectedMemoryIndex == null ? null : selectedMemoryEntries.findIndex(({ index }) => index === selectedMemoryIndex)} memories={selectedMemories} onOpen={() => onChoose(null)} onChoose={(id) => onChoose(id)} onMemoryChoose={(index) => { const entry = selectedMemoryEntries[index]; if (entry) onMemoryChoose(entry.index); }} />}
        {detail && !webglFallbackExhausted && viewLevel === 'universe' && (
          <button
            type="button"
            className="pointer-events-none absolute left-1/2 top-[48%] z-10 size-[min(42vw,220px)] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-0"
            tabIndex={-1}
            aria-hidden="true"
            aria-label="放大并聚焦中央Fall星球；拖动可单独旋转"
            data-starlight-hero-hit="true"
            onClick={(event) => {
              event.stopPropagation();
              if (featuredId) onChoose(featuredId);
            }}
          />
        )}
      </div>

      {!webglFailed && sceneVisible && hasRenderedFrame && (
        <div className="pointer-events-none absolute inset-0" aria-live="polite">
          {positions.filter((position) => position.id !== featuredId).map((position) => (
            <div key={position.id} ref={(node) => { labelRefs.current[position.id] = node; }} className="pointer-events-auto absolute z-20 opacity-0 transition-opacity duration-300" aria-hidden="true" data-memory-planet={position.id} data-memory-planet-label="orbit-tick" data-orbit-cluster={position.layout.cluster + 1} data-depth-layer={position.layout.depthLayer} data-orbit-index={position.code} data-orbit-label="true">
              <button type="button" tabIndex={-1} className={'group flex min-h-10 min-w-10 items-center justify-center px-1.5 text-left text-[9.5px] font-medium tracking-[.055em] ' + (isDark ? 'text-white/82 drop-shadow-[0_1px_7px_rgba(4,7,20,.98)] ' : 'text-slate-700/86 drop-shadow-[0_1px_5px_rgba(255,255,255,.95)] ')} aria-label={position.code + ' ' + position.item.label + '：' + fmtValue(position.item.value) + '，占比' + Math.round(position.share * 100) + '%'} onClick={() => onChoose(position.id)}>
                <span className="flex items-end whitespace-nowrap" aria-hidden="true">
                  {Array.from(position.item.label).map((glyph, glyphIndex) => <span key={glyphIndex} className="inline-block" style={{ animation: motionIsReduced() ? undefined : `starlightGlyphWind ${4.2 + glyphIndex * .26}s ease-in-out ${-glyphIndex * .18 - Number(position.code) * .12}s infinite`, transformOrigin: '50% 100%' }}>{glyph}</span>)}
                </span>
              </button>
            </div>
          ))}
          {selected && selectedMemoryPool.map((memory, index) => {
            const key = selected.id + '::' + index;
            const windText = Array.from(memory.label.slice(0, 14));
            return (
              <button key={memory.id} ref={(node) => { satelliteLabelRefs.current[key] = node; }} type="button" tabIndex={-1} className={'pointer-events-auto absolute z-30 flex min-h-11 w-[112px] items-start justify-center px-1 py-1 text-center opacity-0 transition-opacity duration-300 ' + (isDark ? 'text-white/92 drop-shadow-[0_2px_7px_rgba(0,0,0,.8)]' : 'text-slate-700 drop-shadow-[0_1px_4px_rgba(255,255,255,.95)]')} aria-label={memory.code + ' ' + memory.label + '：' + memory.detail} aria-hidden="true" data-memory-satellite={memory.id} data-memory-wind-script="seed-tows-glyphs" data-record-id={memory.item?.id} data-source-kind={memory.sourceKind} onClick={() => onMemoryChoose(index)}>
                <span className="flex flex-wrap items-end justify-center text-[11px] font-medium leading-[1.5] tracking-[.035em]" aria-hidden="true">
                  {windText.map((glyph, glyphIndex) => <span key={glyphIndex} className="inline-block" style={{ opacity: Math.max(.58, .98 - glyphIndex * .025), animation: motionIsReduced() ? undefined : `starlightGlyphWind ${3.4 + glyphIndex % 4 * .24}s ease-in-out ${-glyphIndex * .12}s infinite`, transformOrigin: '50% 100%' }}>{glyph === ' ' ? '\u00a0' : glyph}</span>)}
                </span>
              </button>
            );
          })}
          {detail && selected && props.onClusterChoose && clusters.map((indices, index) => indices.length > 1 && (
            <button key={'cluster-' + index} ref={node => { clusterLabelRefs.current[index] = node; }} type="button" tabIndex={-1} aria-hidden="true" aria-label={'靠近这簇飞种：' + selectedMemoryPool[indices[0]].label} onClick={() => props.onClusterChoose?.(index)} data-spatial-seed-cluster={index} className={'pointer-events-none absolute z-30 min-h-9 max-w-[170px] px-2 text-[11px] font-light tracking-[.06em] opacity-0 transition-opacity duration-300 ' + (isDark ? 'text-white/90 drop-shadow-[0_1px_6px_rgba(0,0,0,.65)]' : 'text-slate-700/90')}>
              {Array.from(selectedMemoryPool[indices[0]].label.slice(0, 14)).map((glyph, glyphIndex) => <span key={glyphIndex} className="inline-block" style={{ transform: `translateY(${Math.sin(glyphIndex * .3) * 3}px)`, opacity: 1 - glyphIndex * .018 }}>{glyph}</span>)}
            </button>
          ))}
        </div>
      )}

      {viewLevel === 'universe' && (!compact || detail) && (
        <div className={'pointer-events-none absolute z-20 border-l pl-3 ' + (isDark ? 'border-white/24 text-white/84' : 'border-slate-500/28 text-slate-700')} style={{ left: leftInset, bottom: detail ? bottomInset : '42px' }}>
          <div className={(detail ? 'text-[clamp(28px,5vw,48px)]' : 'text-[26px]') + ' font-light tabular-nums tracking-[-.04em]'}>{centerValue}</div>
          <div className="mt-1 max-w-[230px] text-[8px] uppercase tracking-[.24em] opacity-58">{loading ? 'FORMING THE CONSTELLATION' : (centerSub || 'MEMORIES IN ORBIT')}</div>
          {detail && <div className="mt-2 text-[8px] tracking-[.14em] opacity-42">L0 · 宏观星系 / 点按行星飞近</div>}
        </div>
      )}

      {detail && navigationLevel === 'memory' && selected && selectedMemory && (
        <div
          ref={memoryBandRef}
          className={'pointer-events-auto absolute left-1/2 z-40 w-[min(620px,calc(100vw-36px))] -translate-x-1/2 overflow-y-auto overscroll-contain text-center [mask-image:linear-gradient(to_bottom,transparent_0,black_10%,black_88%,transparent_100%)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ' + (isDark ? 'text-white/92' : 'text-slate-700')}
          data-reading-composition="memory"
          data-memory-planet-detail="true"
          data-memory-information-band="seed-towed-living-scroll-text"
          onScroll={(event) => {
            const scroll = event.currentTarget.scrollTop;
            event.currentTarget.querySelectorAll<HTMLElement>('[data-memory-scroll-glyph]').forEach((glyph, glyphIndex) => {
              const drift = THREE.MathUtils.clamp((scroll - glyph.offsetTop) / Math.max(20, glyph.offsetHeight), 0, 1);
              const side = glyphIndex % 2 ? 1 : -1;
              glyph.style.opacity = String(1 - drift * .92);
              glyph.style.translate = `${side * drift * (8 + glyphIndex % 7 * 2)}px ${-drift * (12 + glyphIndex % 5 * 3)}px`;
              glyph.style.rotate = `${side * drift * (4 + glyphIndex % 4 * 2)}deg`;
            });
          }}
          style={{ touchAction: 'pan-y', opacity: webglFallbackExhausted ? 1 : 0, ...(webglFallbackExhausted ? { top: '54%', maxHeight: 'calc(46% - 48px)' } : {}) }}
        >
          {onSelect && selectedMemory.item?.id != null ? (
            <button type="button" className="pointer-events-auto mx-auto flex max-w-full flex-wrap justify-center gap-x-[.08em] gap-y-1 px-2 py-2 text-[clamp(14px,2.5vw,19px)] font-medium leading-[1.9] tracking-[.075em]" aria-label={'进入原记忆：' + selectedMemory.label} onClick={() => onSelect(selectedMemory.item as FallSphereDatum)}>
              {Array.from(selectedMemory.label + '。' + selectedMemory.detail).map((glyph, glyphIndex) => <span key={glyphIndex} data-memory-scroll-glyph="true" className="inline-block transition-[opacity,translate,rotate] duration-300" style={{ animation: motionIsReduced() ? undefined : `starlightMemoryWind ${3.5 + glyphIndex % 5 * .22}s ease-in-out ${-glyphIndex * .1}s infinite`, transformOrigin: '50% 100%' }}>{glyph === ' ' ? '\u00a0' : glyph}</span>)}
            </button>
          ) : (
            <p className="mx-auto flex max-w-full flex-wrap justify-center gap-x-[.08em] gap-y-1 px-2 py-2 text-[clamp(14px,2.5vw,19px)] font-medium leading-[1.9] tracking-[.075em]">
              {Array.from(selectedMemory.label + '。' + selectedMemory.detail).map((glyph, glyphIndex) => <span key={glyphIndex} data-memory-scroll-glyph="true" className="inline-block transition-[opacity,translate,rotate] duration-300" style={{ animation: motionIsReduced() ? undefined : `starlightMemoryWind ${3.5 + glyphIndex % 5 * .22}s ease-in-out ${-glyphIndex * .1}s infinite`, transformOrigin: '50% 100%' }}>{glyph === ' ' ? '\u00a0' : glyph}</span>)}
            </p>
          )}
        </div>
      )}


      <div className="pointer-events-none absolute z-50 flex items-start justify-between gap-3" style={{ top: topInset, left: leftInset, right: rightInset }}>
        <nav className={'pointer-events-auto flex min-h-6 min-w-0 items-center gap-1 border-b pr-2 ' + (isDark ? 'border-white/18 text-white/76' : 'border-slate-500/22 text-slate-700')} aria-label="记忆宇宙层级" data-starlight-breadcrumb="true">
          {detail && viewLevel !== 'universe' && <button type="button" className="grid size-9 min-h-9 min-w-9 place-items-center" aria-label="返回上一级" data-starlight-back="true" onClick={onBack}><ChevronLeft size={14} /></button>}
          <button type="button" className="min-h-6 shrink-0 px-0.5 pb-0.5 text-[7px] tracking-[.13em]" aria-current={viewLevel === 'universe' ? 'page' : undefined} onClick={() => onChoose(null)}>FALL COSMOS</button>
          {selected && <><ChevronRight size={9} className="shrink-0 opacity-42" /><button type="button" className="min-h-9 truncate px-1 text-[8px]" aria-current={viewLevel === 'planet' ? 'page' : undefined} onClick={() => onMemoryChoose(null)}>{selected.code} {selected.item.label}</button></>}
          {navigationLevel === 'cluster' && <span className="truncate text-[8px] opacity-70">› 种群</span>}
          {selectedMemory && navigationLevel !== 'cluster' && <><ChevronRight size={9} className="shrink-0 opacity-42" /><span className="truncate text-[8px]" aria-current="page">{selectedMemory.code}{navigationLevel === 'memory' ? ' · 展开' : ''}</span></>}
        </nav>
        <div className="pointer-events-auto flex shrink-0 items-center gap-1.5" data-starlight-control-zone="safe-top-right">
          {(!compact || detail) && <button type="button" className={'grid size-11 min-h-11 min-w-11 place-items-center rounded-full border shadow-[0_8px_24px_rgba(38,49,82,.12)] backdrop-blur-xl ' + (isDark ? 'border-white/12 bg-[#101529]/62 text-white/78' : 'border-slate-500/20 bg-white/28 text-slate-700')} aria-label={autoRotate ? '暂停星系运动' : '继续星系运动'} aria-pressed={!autoRotate} onClick={() => setAutoRotate(!autoRotate)}>{autoRotate ? <Pause size={15} /> : <Play size={15} />}</button>}
          {!detail && <button type="button" className={'grid size-11 min-h-11 min-w-11 place-items-center rounded-full border shadow-[0_8px_24px_rgba(38,49,82,.12)] backdrop-blur-xl ' + (isDark ? 'border-white/12 bg-[#101529]/62 text-white/78' : 'border-slate-500/20 bg-white/28 text-slate-700')} aria-label="放大进入完整3D记忆宇宙" onClick={onExpand}><Maximize2 size={16} /></button>}
          {detail && <button type="button" autoFocus data-starlight-close="true" className={'grid size-12 min-h-12 min-w-12 place-items-center rounded-full border shadow-[0_10px_28px_rgba(26,35,66,.2)] backdrop-blur-xl ' + (isDark ? 'border-white/18 bg-[#171d34]/88 text-white' : 'border-slate-500/24 bg-white/62 text-slate-700')} aria-label="关闭完整3D记忆宇宙" onClick={onClose}><X size={20} /></button>}
        </div>
      </div>

      {!detail && !compact && <div className={'pointer-events-none absolute bottom-3 left-3 right-3 z-20 flex items-end justify-between gap-3 text-[9px] ' + (isDark ? 'text-white/48' : 'text-slate-600/58')}><span className="max-w-[64%] leading-relaxed">{caption || '点按进入宏观宇宙，再逐级飞近真实记忆'}</span><span className="flex items-center gap-1.5 whitespace-nowrap border-b border-current/20 px-1 py-1"><Rotate3D size={11} />视角 <ZoomIn size={11} />深入</span></div>}
    </div>
  );
}

export function StarlightSphere3D({
  items, center, centerSub, accent = '#8498d0', className = '', compact = false,
  ariaLabel = 'Fall记忆宇宙概览', loading = false, caption, onSelect,
}: Props) {
  // 父页面可以每秒更新计时文字；只有真实星系数据内容变化时才允许重建 Three 场景。
  const itemsSignature = buildFallSceneSignature(items);
  const stableItems = useStableValueBySignature(items, itemsSignature);
  const finite = useMemo(() => (loading ? [] : stableItems.filter((item) => Number.isFinite(item.value))), [stableItems, loading]);
  const indexed = useMemo(() => {
    const seen = new Map<string, number>();
    return finite.map((item, inputIndex) => ({ item, inputIndex, key: stableKey(item), contentKey: stableContentKey(item) }))
      .sort((a, b) => a.key.localeCompare(b.key, 'zh-CN') || a.contentKey.localeCompare(b.contentKey, 'zh-CN') || a.inputIndex - b.inputIndex)
      .map((entry) => {
        // 有真实 ID 时，摘要或 children 更新不能让同一颗行星换轨；内容 hash 只补无 ID 数据的身份。
        const identity = entry.item.id != null ? entry.key : entry.key + '::' + hashToken(entry.contentKey);
        const occurrence = (seen.get(identity) || 0) + 1;
        seen.set(identity, occurrence);
        return { item: entry.item, id: occurrence === 1 ? identity : identity + '::' + occurrence };
      });
  }, [finite]);
  const total = useMemo(() => indexed.reduce((sum, entry) => sum + Math.abs(entry.item.value), 0), [indexed]);
  const positions = useMemo(() => indexed.map(({ item, id }, index) => {
    const share = total ? Math.abs(item.value) / total : 0;
    let layout = buildUniverseLayout(id);
    let point = orbitPoint(layout);
    const clearanceDirection = hash01(id + '|main-crown-clearance', 241) > .5 ? 1 : -1;
    for (let attempt = 0; attempt < 4 && Math.hypot(point.x + .5, point.y + .05) < 2.35; attempt += 1) {
      layout = { ...layout, phase: layout.phase + clearanceDirection * (.58 + attempt * .16) };
      point = orbitPoint(layout);
    }
    const shareFactor = .78 + Math.pow(Math.max(0, share), .36) * 1.22;
    const scale = THREE.MathUtils.clamp(DEPTH_SCALE[layout.depthLayer] * shareFactor * (.9 + hash01(id, 131) * .2), .32, 1.34);
    return { id, item, point, orbit: layout.cluster, share, scale, code: String(index + 1).padStart(2, '0'), layout };
  }), [indexed, total]);
  const [expanded, setExpanded] = useState(false);
  const [viewLevel, setViewLevel] = useState<FallViewLevel>('universe');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedMemoryIndex, setSelectedMemoryIndex] = useState<number | null>(null);
  const [memoryBatch, setMemoryBatch] = useState(0);
  const [selectedClusterIndex, setSelectedClusterIndex] = useState<number | null>(null);
  const [autoRotate, setAutoRotateState] = useState(() => !motionIsReduced());
  const [portalReady, setPortalReady] = useState(false);
  // Closing the fullscreen scene should paint immediately.  The compact
  // overview is remounted on the next two frames, after the old WebGL context
  // has yielded, so the close button never waits on a second shader compile.
  const [overviewReady, setOverviewReady] = useState(true);
  const focusBeforeOpen = useRef<HTMLElement | null>(null);
  const continuity = useRef<FallSceneContinuity>({ frame: null, released: Promise.resolve() });

  const setAutoRotate = useCallback((value: boolean) => setAutoRotateState(value), []);
  const open = useCallback(() => {
    setSelectedClusterIndex(null);
    focusBeforeOpen.current = document.activeElement as HTMLElement | null;
    setSelectedId(null);
    setSelectedMemoryIndex(null);
    setMemoryBatch(0);
    setViewLevel('universe');
    setOverviewReady(true);
    setExpanded(true);
  }, []);
  const close = useCallback(() => {
    setSelectedClusterIndex(null);
    setOverviewReady(false);
    setExpanded(false);
    setSelectedId(null);
    setSelectedMemoryIndex(null);
    setMemoryBatch(0);
    setViewLevel('universe');
    const focus = () => focusBeforeOpen.current?.focus?.();
    if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(focus);
    else window.setTimeout(focus, 0);
  }, []);
  const openExistingDetail = useCallback((item: FallSphereDatum) => {
    onSelect?.(item);
    close();
  }, [close, onSelect]);
  const choosePreview = useCallback((_id: string | null) => { open(); }, [open]);
  const chooseDetail = useCallback((id: string | null) => {
    setSelectedClusterIndex(null);
    if (!id) {
      setSelectedId(null);
      setSelectedMemoryIndex(null);
      setMemoryBatch(0);
      setViewLevel('universe');
      return;
    }
    if ((viewLevel === 'planet' || viewLevel === 'cluster') && selectedId === id) {
      setSelectedClusterIndex(null);
      setSelectedMemoryIndex(null);
      setMemoryBatch((batch) => batch + 1);
      setViewLevel('planet');
      return;
    }
    setSelectedId(id);
    setSelectedClusterIndex(null);
    setSelectedMemoryIndex(null);
    setMemoryBatch(0);
    setViewLevel('planet');
  }, [selectedId, viewLevel]);
  const chooseMemory = useCallback((index: number | null) => {
    if (index == null) {
      setSelectedClusterIndex(null);
      setSelectedMemoryIndex(null);
      setViewLevel(selectedId ? 'planet' : 'universe');
      return;
    }
    setSelectedMemoryIndex(index);
    // A content seed opens its text immediately. A cluster is an optional
    // spatial view, never an extra click gate on the way to reading.
    setViewLevel('memory');
  }, [selectedId]);
  const chooseCluster = useCallback((index: number) => {
    setSelectedClusterIndex(index);
    setSelectedMemoryIndex(null);
    setViewLevel('cluster');
  }, []);
  const back = useCallback(() => {
    if (viewLevel === 'memory') {
      setViewLevel(selectedClusterIndex == null ? 'planet' : 'cluster');
    } else if (viewLevel === 'cluster') {
      setSelectedClusterIndex(null);
      setSelectedMemoryIndex(null);
      setViewLevel('planet');
    } else if (viewLevel === 'planet') {
      setSelectedId(null);
      setSelectedMemoryIndex(null);
      setMemoryBatch(0);
      setViewLevel('universe');
    }
  }, [viewLevel, selectedClusterIndex]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => { if (media.matches || document.documentElement.classList.contains('motion-off')) setAutoRotateState(false); };
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    media.addEventListener?.('change', update);
    return () => { observer.disconnect(); media.removeEventListener?.('change', update); };
  }, []);

  useEffect(() => {
    if (!expanded) { setPortalReady(false); return undefined; }
    // 先让 168px 观察窗完成卸载和 GPU 上下文释放，再在下一帧创建全屏场景。
    // iOS 对同一帧内“销毁一个上下文、再申请一个上下文”尤其敏感。
    const frame = window.requestAnimationFrame(() => setPortalReady(true));
    return () => window.cancelAnimationFrame(frame);
  }, [expanded]);

  useEffect(() => {
    if (expanded || overviewReady) return undefined;
    let firstFrame = 0;
    let secondFrame = 0;
    let fallback = 0;
    const reveal = () => setOverviewReady(true);
    fallback = window.setTimeout(reveal, 180);
    if (typeof window.requestAnimationFrame === 'function') {
      firstFrame = window.requestAnimationFrame(() => {
        secondFrame = window.requestAnimationFrame(reveal);
      });
    }
    return () => {
      window.clearTimeout(fallback);
      if (firstFrame) window.cancelAnimationFrame(firstFrame);
      if (secondFrame) window.cancelAnimationFrame(secondFrame);
    };
  }, [expanded, overviewReady]);

  useEffect(() => {
    if (!expanded) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const keydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (viewLevel !== 'universe') back();
      else close();
    };
    window.addEventListener('keydown', keydown);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener('keydown', keydown); };
  }, [close, expanded, viewLevel, back]);

  const sceneProps = {
    positions, centerValue: loading ? '…' : (center ?? total), centerSub, accent, compact, ariaLabel, continuity,
    caption, loading, autoRotate, viewLevel, selectedId, selectedMemoryIndex, memoryBatch, selectedClusterIndex,
    setAutoRotate, onSelect: onSelect ? openExistingDetail : undefined,
  };
  return (
    <div className={'relative ' + className}>
      {!expanded && overviewReady && <FallGalaxyScene {...sceneProps} detail={false} viewLevel="universe" selectedId={null} selectedMemoryIndex={null} onChoose={choosePreview} onMemoryChoose={() => {}} onExpand={open} />}
      {!expanded && !overviewReady && (
        <div
          className={'relative overflow-hidden ' + (compact ? 'h-[168px]' : 'h-[350px] sm:h-[410px]') + ' rounded-[24px]'}
          data-starlight-close-recovery="true"
          aria-hidden="true"
          style={{ background: continuity.current.frame?.background || 'radial-gradient(ellipse at 50% 44%, rgba(129,159,214,.22), transparent 54%), #081023' }}
        >
          {continuity.current.frame
            ? <CompletedSceneFrame frame={continuity.current.frame} />
            : <div className="h-full w-full" style={{ background: 'radial-gradient(ellipse at 50% 44%, rgba(211,226,255,.18), transparent 48%)' }} />}
        </div>
      )}
      {expanded && <div className={compact ? 'h-[168px]' : 'h-[350px] sm:h-[410px]'} aria-hidden="true" />}
      {expanded && portalReady && createPortal(
        <div className="fixed inset-0 bg-transparent" style={{ zIndex: 2147483200 }} role="dialog" aria-modal="true" aria-label={ariaLabel + '完整3D信息图'} data-starlight-fullscreen="true">
          <FallGalaxyScene {...sceneProps} compact={false} detail onChoose={chooseDetail} onMemoryChoose={chooseMemory} onClusterChoose={chooseCluster} onBack={back} onClose={close} />
        </div>,
        document.body,
      )}
    </div>
  );
}
