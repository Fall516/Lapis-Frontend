import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { SPACE_FEATURES } from '../utils/spaceFeatureRegistry';

export interface AbyssalCnavFeature {
  id: string;
  label: string;
  group: string;
}

export interface AbyssalCnavSyncState {
  pos: { x: number; y: number };
  norm?: { x: number; y: number } | null;
  W: number;
  H: number;
  scale: number;
  phoneRect: { left: number; top: number; width: number; height: number };
  safeTop: number;
  safeBot: number;
  dockedR: boolean;
  dockedL: boolean;
  styleIdx: number;
  shortcuts: string[];
  roamActive: boolean;
  phonePlayActive: boolean;
  features?: AbyssalCnavFeature[];
}

export type AbyssalHostOrbTab = 'home' | 'roaming' | 'chat' | 'space' | 'settings';

export interface AbyssalHostOrbProps {
  sync: AbyssalCnavSyncState;
  activeTab: AbyssalHostOrbTab;
  open: boolean;
  closing?: boolean;
  nativeListLabel?: string;
  onOpenNativeList?: () => void;
  onOpenChange: (open: boolean) => void;
  onSelectTab: (tab: AbyssalHostOrbTab) => void;
  onPosChange: (pos: { x: number; y: number }, commit: boolean) => void;
  onStyleChange: (styleIdx: number) => void;
  onShortcutsChange: (shortcuts: string[]) => void;
  onOpenShortcut: (featureId: string) => void;
  onOpenMixStudio: () => void;
  onTogglePhonePlay: () => void;
  onStopRoam: () => void;
}

const CNAV_BTN = 54;
const CNAV_PETAL = 58;
const CNAV_AUX = 42;
const CNAV_AUX_STEP_DEG = 46;
const CNAV_AUX_RADIUS = 64;

export const CNAV_STYLES = [
  { idx: 0, code: 'D-01', name: '银脊蓝心八芒星', sub: '立体拉丝银外棱 + 内凹皇家蓝宝核' },
  { idx: 1, code: 'D-02', name: '28切面深蓝悬滴', sub: '二十八微切面午夜蓝宝 + 顶芒星闪' },
  { idx: 2, code: 'D-03', name: '立体子午双星', sub: '立体银八芒主星 + 切面蓝宝副星' },
  { idx: 3, code: 'D-04', name: '双坡新月抱蓝星', sub: '235°双坡面银弯月 + 五角蓝宝星' },
  { idx: 4, code: 'D-05', name: '斜置幽靛八面梭', sub: '18°斜置午夜蓝宝双金字塔晶梭' },
  { idx: 5, code: 'D-06', name: '子午星轨十字针', sub: '纤细天文银针 + 皇家蓝宝菱核' },
] as const;

const CNAV_TABS: Array<{
  id: 'home' | 'roam' | 'chat' | 'space' | 'set';
  route: AbyssalHostOrbTab;
  label: string;
}> = [
  { id: 'home', route: 'home', label: '主页' },
  { id: 'roam', route: 'roaming', label: '漫游' },
  { id: 'chat', route: 'chat', label: '聊天' },
  { id: 'space', route: 'space', label: '空间' },
  { id: 'set', route: 'settings', label: '设置' },
];

const GROUP_CN_TO_KEY: Record<string, string> = {
  日常: 'daily',
  记忆: 'memory',
  共同: 'together',
  玩耍: 'play',
  工具: 'tools',
};

const FALLBACK_FEATURES: AbyssalCnavFeature[] = SPACE_FEATURES.map((f) => ({
  id: f.id,
  label: f.label,
  group: GROUP_CN_TO_KEY[f.group] || 'tools',
}));

const SC_GROUPS = [
  { key: 'daily', label: '日常 · 11项' },
  { key: 'memory', label: '记忆 · 10项' },
  { key: 'together', label: '共同 · 6项' },
  { key: 'play', label: '玩耍 · 7项' },
  { key: 'tools', label: '工具 · 10项' },
] as const;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function paintFourNeedleSpark(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rLong: number,
  rShort: number,
  waist: number,
  col: string,
  al: number,
) {
  g.save();
  g.globalAlpha = al;
  g.fillStyle = col;
  g.beginPath();
  g.moveTo(cx, cy - rLong);
  g.quadraticCurveTo(cx + waist, cy - waist, cx + rShort, cy);
  g.quadraticCurveTo(cx + waist, cy + waist, cx, cy + rLong);
  g.quadraticCurveTo(cx - waist, cy + waist, cx - rShort, cy);
  g.quadraticCurveTo(cx - waist, cy - waist, cx, cy - rLong);
  g.closePath();
  g.fill();
  g.restore();
}

function paintBeveledRayStar(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rays: Array<[number, number, number]>,
  pal: { lit: string; mid: string; dark: string; ridge: string },
) {
  const n = rays.length;
  const stepHalf = Math.PI / n;
  for (let i = 0; i < n; i++) {
    const [a, len, valR] = rays[i];
    const vL = a - stepHalf;
    const vR = a + stepHalf;
    const tx = cx + Math.cos(a) * len;
    const ty = cy + Math.sin(a) * len;
    const lx = cx + Math.cos(vL) * valR;
    const ly = cy + Math.sin(vL) * valR;
    const rx = cx + Math.cos(vR) * valR;
    const ry = cy + Math.sin(vR) * valR;
    const lightFactor = 0.5 + 0.5 * Math.cos(a + 2.25);

    g.fillStyle = lightFactor > 0.45 ? pal.lit : pal.mid;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(lx, ly);
    g.lineTo(tx, ty);
    g.closePath();
    g.fill();

    g.fillStyle = lightFactor > 0.55 ? pal.mid : pal.dark;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(tx, ty);
    g.lineTo(rx, ry);
    g.closePath();
    g.fill();

    g.strokeStyle = pal.ridge;
    g.lineWidth = 0.48;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(tx, ty);
    g.stroke();
  }
}

// 1:1 verbatim port of v18_bundle.js paintOrbByStyle (ALL 6 Non-Spherical Emblems D-01..D-06!)
function paintOrbByStyle(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  t: number,
  flareK: number,
  stIdx: number,
  isRoaming: boolean,
) {
  const idx = ((stIdx | 0) % 6 + 6) % 6;
  const breath = 0.5 + 0.5 * Math.sin(t * 1.55);

  // Subtle ambient starlight whisper behind bare emblem (never a circular plate!)
  const ag = g.createRadialGradient(cx, cy, 0.5, cx, cy, 20);
  ag.addColorStop(0, `rgba(76, 134, 242, ${(0.11 + 0.08 * flareK).toFixed(3)})`);
  ag.addColorStop(1, 'rgba(4, 10, 26, 0)');
  g.fillStyle = ag;
  g.beginPath();
  g.arc(cx, cy, 20, 0, Math.PI * 2);
  g.fill();

  if (idx === 0) {
    // D-01: Beveled Brushed-Silver 8-Cusp Compass Star + Recessed Royal-Sapphire Concave Core + Companion Spark
    g.save();
    g.translate(cx, cy);
    g.rotate(flareK * Math.PI * 0.25 + Math.sin(t * 0.55) * 0.022);
    const rVert = 19.2 + breath * 0.8 + flareK * 1.4;
    const rHorz = 14.2 + breath * 0.5 + flareK * 1.0;
    const rDiag = 5.4 + breath * 0.25;
    const valOuter = 2.65;

    paintBeveledRayStar(
      g,
      0,
      0,
      [
        [-Math.PI * 0.5, rVert, valOuter],
        [-Math.PI * 0.25, rDiag, valOuter],
        [0, rHorz, valOuter],
        [Math.PI * 0.25, rDiag, valOuter],
        [Math.PI * 0.5, rVert, valOuter],
        [Math.PI * 0.75, rDiag, valOuter],
        [Math.PI, rHorz, valOuter],
        [-Math.PI * 0.75, rDiag, valOuter],
      ],
      {
        lit: 'rgba(244, 249, 255, 0.98)',
        mid: 'rgba(168, 194, 232, 0.94)',
        dark: 'rgba(84, 114, 168, 0.94)',
        ridge: 'rgba(255, 255, 255, 0.82)',
      },
    );

    const inV = rVert * 0.5;
    const inH = rHorz * 0.5;
    const inW = 1.42;
    const coreGrad = g.createRadialGradient(-0.8, -1.2, 0.4, 0, 0, inV * 0.9);
    coreGrad.addColorStop(0.0, 'rgba(64, 126, 238, 0.96)');
    coreGrad.addColorStop(0.45, 'rgba(20, 52, 134, 0.97)');
    coreGrad.addColorStop(1.0, 'rgba(8, 22, 66, 0.98)');
    g.fillStyle = coreGrad;
    g.beginPath();
    g.moveTo(0, -inV);
    g.quadraticCurveTo(inW, -inW, inH, 0);
    g.quadraticCurveTo(inW, inW, 0, inV);
    g.quadraticCurveTo(-inW, inW, -inH, 0);
    g.quadraticCurveTo(-inW, -inW, 0, -inV);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(182, 214, 255, 0.68)';
    g.lineWidth = 0.48;
    g.stroke();

    g.strokeStyle = 'rgba(156, 198, 255, 0.46)';
    g.lineWidth = 0.42;
    g.beginPath();
    g.moveTo(0, -inV * 0.86);
    g.lineTo(0, inV * 0.86);
    g.moveTo(-inH * 0.86, 0);
    g.lineTo(inH * 0.86, 0);
    g.stroke();

    const subAl = isRoaming ? 0.62 + 0.36 * Math.sin(t * 2.8) : 0.58 + 0.24 * breath;
    paintFourNeedleSpark(g, 8.2, -10.2, 2.7, 2.0, 0.36, isRoaming ? '#9ecaff' : '#eef5ff', subAl);
    g.fillStyle = 'rgba(226, 238, 255, 0.68)';
    g.beginPath();
    g.arc(-8.6, 8.8, 0.72, 0, Math.PI * 2);
    g.fill();
    g.restore();
  } else if (idx === 1) {
    // D-02: 28-Facet Deep Midnight-Sapphire Pear Briolette Gem + 8-Ray Apex Diamond Spark
    g.save();
    g.translate(cx, cy + Math.sin(t * 1.3) * 0.45);
    g.rotate(flareK * 0.34);
    const tip: [number, number] = [0, -15.6];
    const r1: Array<[number, number]> = [[-3.1, -8.2], [0.0, -7.6], [3.1, -8.2]];
    const r2: Array<[number, number]> = [[-6.2, -1.8], [-2.8, -1.2], [0.4, -1.5], [3.4, -1.2], [6.2, -1.8]];
    const r3: Array<[number, number]> = [[-8.4, 5.2], [-4.4, 5.8], [0.0, 5.4], [4.4, 5.8], [8.4, 5.2]];
    const r4: Array<[number, number]> = [[-6.2, 10.6], [-2.1, 11.4], [2.1, 11.4], [6.2, 10.6]];
    const culet: [number, number] = [0, 14.2];

    const triF = (p0: [number, number], p1: [number, number], p2: [number, number], col: string) => {
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(p0[0], p0[1]);
      g.lineTo(p1[0], p1[1]);
      g.lineTo(p2[0], p2[1]);
      g.closePath();
      g.fill();
      g.strokeStyle = 'rgba(164, 198, 248, 0.24)';
      g.lineWidth = 0.36;
      g.stroke();
    };
    triF(tip, r1[0], r1[1], '#7aa6e8');
    triF(tip, r1[1], r1[2], '#2c549c');
    triF(r1[0], r2[0], r2[1], '#5886d0');
    triF(r1[0], r2[1], r1[1], '#bfd8ff');
    triF(r1[1], r2[1], r2[2], '#24488c');
    triF(r1[1], r2[2], r2[3], '#142c62');
    triF(r1[1], r2[3], r1[2], '#3b67b2');
    triF(r1[2], r2[3], r2[4], '#10224e');
    triF(r2[0], r3[0], r3[1], '#264a8e');
    triF(r2[0], r3[1], r2[1], '#4874be');
    triF(r2[1], r3[1], r3[2], '#8ab4f2');
    triF(r2[1], r3[2], r2[2], '#1c3b7a');
    triF(r2[2], r3[2], r3[3], '#0d204c');
    triF(r2[2], r3[3], r2[3], '#2f59a4');
    triF(r2[3], r3[3], r3[4], '#16316c');
    triF(r2[3], r3[4], r2[4], '#0a183b');
    triF(r3[0], r4[0], r3[1], '#183470');
    triF(r3[1], r4[0], r4[1], '#345ea8');
    triF(r3[1], r4[1], r3[2], '#12295c');
    triF(r3[2], r4[1], r4[2], '#527ec8');
    triF(r3[2], r4[2], r3[3], '#224486');
    triF(r3[3], r4[2], r4[3], '#0d1f49');
    triF(r3[3], r4[3], r3[4], '#295096');
    triF(r4[0], culet, r4[1], '#1e3e7e');
    triF(r4[1], culet, r4[2], '#4b78c4');
    triF(r4[2], culet, r4[3], '#0e2250');

    g.strokeStyle = 'rgba(206, 228, 255, 0.56)';
    g.lineWidth = 0.52;
    g.beginPath();
    g.moveTo(tip[0], tip[1]);
    g.lineTo(r1[0][0], r1[0][1]);
    g.lineTo(r2[0][0], r2[0][1]);
    g.lineTo(r3[0][0], r3[0][1]);
    g.lineTo(r4[0][0], r4[0][1]);
    g.lineTo(culet[0], culet[1]);
    g.lineTo(r4[3][0], r4[3][1]);
    g.lineTo(r3[4][0], r3[4][1]);
    g.lineTo(r2[4][0], r2[4][1]);
    g.lineTo(r1[2][0], r1[2][1]);
    g.closePath();
    g.stroke();

    const spkA = 0.86 + 0.14 * breath;
    paintFourNeedleSpark(g, tip[0], tip[1], 4.4 + flareK * 0.9, 4.0 + flareK * 0.8, 0.48, '#ffffff', spkA);
    g.save();
    g.translate(tip[0], tip[1]);
    g.rotate(Math.PI * 0.25);
    paintFourNeedleSpark(g, 0, 0, 2.7, 2.7, 0.32, '#dceaff', spkA * 0.88);
    g.restore();
    g.restore();
  } else if (idx === 2) {
    // D-03: 3D-Beveled Platinum 8-Ray Primary Star + 3D-Beveled Royal-Sapphire 4-Ray Companion Star
    g.save();
    g.translate(cx, cy);
    const sc3 = 1.0 + flareK * 0.06;
    g.scale(sc3, sc3);

    if (flareK > 0.01) {
      g.save();
      g.rotate(-0.22 + flareK * 0.34);
      g.strokeStyle = `rgba(206, 228, 255, ${(flareK * 0.52).toFixed(3)})`;
      g.lineWidth = 0.55;
      g.beginPath();
      g.arc(-1.8, -0.8, 15.6, -2.52, -0.62);
      g.stroke();
      g.beginPath();
      g.arc(-1.8, -0.8, 15.6, 0.58, 2.48);
      g.stroke();
      const ticks3 = [-2.1, -1.04, 1.02, 2.06];
      g.strokeStyle = `rgba(236, 246, 255, ${(flareK * 0.72).toFixed(3)})`;
      g.lineWidth = 0.5;
      for (let ti3 = 0; ti3 < 4; ti3++) {
        const ta3 = ticks3[ti3];
        g.beginPath();
        g.moveTo(-1.8 + Math.cos(ta3) * 14.3, -0.8 + Math.sin(ta3) * 14.3);
        g.lineTo(-1.8 + Math.cos(ta3) * 16.7, -0.8 + Math.sin(ta3) * 16.7);
        g.stroke();
      }
      g.restore();
    }

    const dy = Math.sin(t * 1.35) * 0.62 * (1.0 - flareK * 0.5);
    const mCx = -3.4 + flareK * 1.2;
    const mCy = -2.0 + flareK * 0.8 + dy;

    if (flareK > 0.02) {
      g.strokeStyle = `rgba(148, 188, 255, ${(flareK * 0.44).toFixed(3)})`;
      g.lineWidth = 0.52;
      g.beginPath();
      g.arc(mCx, mCy, 12.2, -0.58, 0.82);
      g.stroke();
    }

    g.save();
    g.translate(mCx, mCy);
    g.rotate(flareK * 0.26);
    const rM = 13.8 + flareK * 1.0;
    const rD = 5.4 + flareK * 0.4;
    const vM = 1.92;
    paintBeveledRayStar(
      g,
      0,
      0,
      [
        [-Math.PI * 0.5, rM, vM],
        [-Math.PI * 0.25, rD, vM],
        [0, rM * 0.86, vM],
        [Math.PI * 0.25, rD, vM],
        [Math.PI * 0.5, rM, vM],
        [Math.PI * 0.75, rD, vM],
        [Math.PI, rM * 0.86, vM],
        [-Math.PI * 0.75, rD, vM],
      ],
      { lit: '#f6faff', mid: '#b8cde8', dark: '#5d78a3', ridge: 'rgba(255,255,255,0.90)' },
    );
    paintFourNeedleSpark(g, 0, 0, 3.6 + flareK * 0.8, 3.6 + flareK * 0.8, 0.42, '#ffffff', 0.85 + 0.15 * flareK);
    g.restore();

    const compAng = 0.72 - flareK * 1.16;
    const compDist = 10.4 + flareK * 2.1;
    const sx2 = mCx + Math.cos(compAng) * compDist;
    const sy2 = mCy + Math.sin(compAng) * compDist - dy * 0.6;
    g.save();
    g.translate(sx2, sy2);
    g.rotate(-flareK * 0.18);
    const rS = 7.6 + flareK * 0.7;
    const vS = 1.32;
    paintBeveledRayStar(
      g,
      0,
      0,
      [
        [-Math.PI * 0.5, rS, vS],
        [0, rS * 0.9, vS],
        [Math.PI * 0.5, rS, vS],
        [Math.PI, rS * 0.9, vS],
      ],
      { lit: '#4558d8', mid: '#242e7d', dark: '#121968', ridge: 'rgba(198,222,255,0.88)' },
    );
    paintFourNeedleSpark(g, 0, 0, 2.4 + flareK * 0.6, 2.4 + flareK * 0.6, 0.3, '#dceaff', 0.78 + 0.2 * flareK);
    g.restore();
    g.restore();
  } else if (idx === 3) {
    // D-04: Dual-Bevel 235° Metallic Silver Crescent Blade Cradling a 3D Faceted 5-Point Sapphire Star
    g.save();
    g.translate(cx, cy);
    g.rotate(flareK * 0.22 + Math.sin(t * 0.85) * 0.03);

    const cgOut = g.createLinearGradient(-14, -12, 12, 14);
    cgOut.addColorStop(0.0, '#f4f8ff');
    cgOut.addColorStop(0.55, '#b6cae6');
    cgOut.addColorStop(1.0, '#6e88b4');
    g.fillStyle = cgOut;
    g.beginPath();
    g.arc(-0.8, 0.4, 14.8, 0.26, Math.PI * 1.66, false);
    g.arc(2.6, -1.5, 12.6, Math.PI * 1.59, 0.34, true);
    g.closePath();
    g.fill();

    const cgIn = g.createLinearGradient(-12, -10, 10, 12);
    cgIn.addColorStop(0.0, '#8ca6cc');
    cgIn.addColorStop(1.0, '#3a527e');
    g.fillStyle = cgIn;
    g.beginPath();
    g.arc(0.9, -0.5, 13.5, 0.31, Math.PI * 1.62, false);
    g.arc(2.6, -1.5, 12.6, Math.PI * 1.59, 0.34, true);
    g.closePath();
    g.fill();

    g.strokeStyle = 'rgba(248, 252, 255, 0.82)';
    g.lineWidth = 0.55;
    g.beginPath();
    g.arc(-0.8, 0.4, 14.8, 0.3, Math.PI * 1.62, false);
    g.stroke();

    const fiveRays: Array<[number, number, number]> = [];
    for (let fi = 0; fi < 5; fi++) {
      fiveRays.push([-Math.PI * 0.5 + fi * ((Math.PI * 2) / 5), 4.6 + breath * 0.25, 1.95]);
    }
    paintBeveledRayStar(g, 1.8, -0.8, fiveRays, {
      lit: '#6aa2ff',
      mid: '#2858be',
      dark: '#0e2460',
      ridge: 'rgba(196, 224, 255, 0.78)',
    });
    g.restore();
  } else if (idx === 4) {
    // D-05: Tilted 18° Faceted Midnight-Sapphire Octahedron Spindle
    g.save();
    g.translate(cx, cy);
    g.rotate(0.3 + flareK * 0.22);
    const hS = 15.2;
    const wS = 6.6;
    g.fillStyle = 'rgba(220, 238, 255, 0.94)';
    g.beginPath();
    g.moveTo(0, -hS);
    g.lineTo(-wS, 0);
    g.lineTo(0, -1.2);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(64, 126, 238, 0.90)';
    g.beginPath();
    g.moveTo(0, -hS);
    g.lineTo(0, -1.2);
    g.lineTo(wS, 0);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(36, 82, 184, 0.92)';
    g.beginPath();
    g.moveTo(-wS, 0);
    g.lineTo(0, hS);
    g.lineTo(0, -1.2);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(12, 30, 82, 0.95)';
    g.beginPath();
    g.moveTo(0, -1.2);
    g.lineTo(0, hS);
    g.lineTo(wS, 0);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(236, 246, 255, 0.72)';
    g.lineWidth = 0.52;
    g.beginPath();
    g.moveTo(0, -hS);
    g.lineTo(-wS, 0);
    g.lineTo(0, hS);
    g.lineTo(wS, 0);
    g.closePath();
    g.stroke();
    g.restore();
  } else {
    // D-06: Hairline Astrolabe Cross-Needle + Beveled Sapphire Core
    g.save();
    g.translate(cx, cy);
    g.rotate(-0.2 + flareK * 0.35);
    g.strokeStyle = 'rgba(232, 244, 255, 0.86)';
    g.lineWidth = 0.78;
    g.beginPath();
    g.moveTo(0, -16.2);
    g.lineTo(0, 16.2);
    g.moveTo(-13.2, 0);
    g.lineTo(13.2, 0);
    g.stroke();
    paintBeveledRayStar(
      g,
      0,
      0,
      [
        [-Math.PI * 0.5, 5.2, 2.2],
        [0, 4.2, 2.2],
        [Math.PI * 0.5, 5.2, 2.2],
        [Math.PI, 4.2, 2.2],
      ],
      { lit: '#72a8ff', mid: '#2656be', dark: '#0d225c', ridge: '#ffffff' },
    );
    paintFourNeedleSpark(g, 7.8, -7.8, 2.7, 1.9, 0.35, '#eef6ff', 0.68 + 0.25 * breath);
    g.restore();
  }
}

function cnavArcLayout(
  btn: { x: number; y: number },
  W: number,
  H: number,
  count: number,
  auxCount: number,
  safeTop: number,
  safeBot: number,
) {
  const cx = btn.x + CNAV_BTN / 2;
  const cy = btn.y + CNAV_BTN / 2;
  const horiz = cx < W * 0.34 ? 1 : cx > W * 0.66 ? -1 : 0;
  const vert = cy < H * 0.2 ? 1 : cy > H * 0.8 ? -1 : 0;
  let inX = horiz;
  let inY = vert;
  if (inX === 0 && inY === 0) {
    const hRoom = Math.max(cx, W - cx);
    const vRoom = Math.max(cy, H - cy);
    if (vRoom >= hRoom) inY = cy > H / 2 ? -1 : 1;
    else inX = cx > W / 2 ? -1 : 1;
  }
  const corner = inX !== 0 && inY !== 0;
  const centerDeg = (Math.atan2(inY, inX) * 180) / Math.PI;
  const spreadDeg = corner ? 100 : 174;
  const radius = corner ? 132 : 122;
  const half = CNAV_PETAL / 2;
  const steps = Math.max(1, count - 1);
  const minX = 8;
  const maxX = Math.max(minX, W - CNAV_PETAL - 8);
  const minY = safeTop + 8;
  const maxY = Math.max(minY, H - safeBot - CNAV_PETAL - 8);
  const items: Array<{ x: number; y: number; deg: number }> = [];
  for (let i = 0; i < count; i++) {
    const deg = centerDeg - spreadDeg / 2 + (spreadDeg * i) / steps;
    const rad = (deg * Math.PI) / 180;
    items.push({
      x: clamp(cx + Math.cos(rad) * radius - half, minX, maxX),
      y: clamp(cy + Math.sin(rad) * radius - half, minY, maxY),
      deg,
    });
  }
  const nAux = Math.max(1, auxCount || 2);
  const cRad = (centerDeg * Math.PI) / 180;
  const stepRad = (CNAV_AUX_STEP_DEG * Math.PI) / 180;
  const mid = (nAux - 1) / 2;
  const rawAux: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < nAux; i++) {
    const aAux = cRad + (mid - i) * stepRad;
    rawAux.push({
      x: cx + Math.cos(aAux) * CNAV_AUX_RADIUS,
      y: cy + Math.sin(aAux) * CNAV_AUX_RADIUS,
    });
  }
  const aHalf = CNAV_AUX / 2;
  const minCX = 8 + aHalf;
  const maxCX = Math.max(minCX, W - 8 - aHalf);
  const minCY = 8 + aHalf + safeTop;
  const maxCY = Math.max(minCY, H - safeBot - 8 - aHalf);
  const rMinX = Math.min(...rawAux.map((p) => p.x));
  const rMaxX = Math.max(...rawAux.map((p) => p.x));
  const rMinY = Math.min(...rawAux.map((p) => p.y));
  const rMaxY = Math.max(...rawAux.map((p) => p.y));
  const shX = rMinX < minCX ? minCX - rMinX : rMaxX > maxCX ? maxCX - rMaxX : 0;
  const shY = rMinY < minCY ? minCY - rMinY : rMaxY > maxCY ? maxCY - rMaxY : 0;
  const aux = rawAux.map((p) => ({ x: p.x + shX, y: p.y + shY }));
  return {
    centerDeg,
    spreadDeg,
    radius,
    auxRadius: CNAV_AUX_RADIUS,
    rev: centerDeg > 0 && centerDeg <= 180,
    items,
    aux,
  };
}

function renderTabIcon(id: 'home' | 'roam' | 'chat' | 'space' | 'set') {
  if (id === 'home') {
    return (
      <>
        <path d="M4.5 11.2 12 4.6l7.5 6.6" />
        <path d="M7.2 10.2v8.3h9.6v-8.3" />
      </>
    );
  }
  if (id === 'roam') {
    return (
      <>
        <circle cx="12" cy="12" r="7.8" />
        <path d="m14.8 9.2-1.8 4.6-4.6 1.8 1.8-4.6z" />
      </>
    );
  }
  if (id === 'chat') {
    return (
      <path
        d="M12 2.8 C12.45 8.1 8.1 12 2.8 12 C8.1 12.45 12.45 15.9 12 21.2 C12 15.9 15.9 12.45 21.2 12 C15.9 12 12 8.1 12 2.8Z"
        fill="currentColor"
        stroke="none"
      />
    );
  }
  if (id === 'space') {
    return (
      <>
        <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-24 12 12)" />
        <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(36 12 12)" />
        <circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none" />
      </>
    );
  }
  return (
    <>
      <path d="M12 3.4 19 7.2v9.6L12 20.6 5 16.8V7.2Z" />
      <path d="M5 7.2 12 11l7-3.8M12 11v9.6" />
    </>
  );
}

function OrbCanvas({
  open,
  styleIdx,
  roamActive,
  dockedR,
  dockedL,
}: {
  open: boolean;
  styleIdx: number;
  roamActive: boolean;
  dockedR: boolean;
  dockedL: boolean;
}) {
  const cvRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ open, styleIdx, roamActive });
  stateRef.current = { open, styleIdx, roamActive };

  useEffect(() => {
    const cv = cvRef.current;
    if (!cv) return undefined;
    const ctx = cv.getContext('2d');
    if (!ctx) return undefined;
    let raf = 0;
    let flareK = stateRef.current.open ? 1 : 0;
    const t0 = performance.now();
    let lastDraw = 0;
    const isCoarse = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
    const dpr = Math.min(isCoarse ? 2 : 3, Math.max(1.5, window.devicePixelRatio || 2));

    const draw = (now: number) => {
      if (document.hidden) {
        raf = requestAnimationFrame(draw);
        return;
      }
      const { open: isOpen, styleIdx: stIdx, roamActive: isRoam } = stateRef.current;
      const target = isOpen ? 1 : 0;
      const animating = isOpen || Math.abs(target - flareK) > 0.015;
      if (!animating && lastDraw > 0 && now - lastDraw < 42) {
        raf = requestAnimationFrame(draw);
        return;
      }
      lastDraw = now;
      const W = 84;
      const H = 84;
      const rw = Math.round(W * dpr);
      if (cv.width !== rw || cv.height !== rw) {
        cv.width = rw;
        cv.height = rw;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      flareK += (target - flareK) * 0.16;
      const t = (now - t0) * 0.001;
      paintOrbByStyle(ctx, W * 0.5, H * 0.5, t, flareK, stIdx, isRoam);
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  const shiftX = dockedR ? 4 : dockedL ? -4 : 0;
  return (
    <canvas
      ref={cvRef}
      className="ah-cnav-cv"
      style={{ transform: shiftX !== 0 ? `translateX(${shiftX}px)` : undefined }}
      aria-hidden="true"
    />
  );
}

const HOST_ORB_CSS = `
@keyframes ahCnavPetalIn {
  from { opacity: 0; transform: translate(var(--fx, 0px), var(--fy, 0px)) scale(.52); }
  to { opacity: 1; transform: none; }
}
@keyframes ahRoamSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
@keyframes ahPhonePulse { 0%, 100% { opacity: .45; transform: scale(.86); } 50% { opacity: 1; transform: scale(1.18); } }
.ah-cnav-layer {
  position: fixed; z-index: 96; transform-origin: 0 0; pointer-events: none;
  font-family: "Chill JinshuSong Compact", "Noto Serif SC", "Songti SC", "PingFang SC", serif;
}
.ah-cnav-scrim {
  position: fixed; inset: 0; z-index: 94;
  background: radial-gradient(90% 60% at 50% 45%, rgba(3,8,26,.62), rgba(1,3,10,.82));
  transition: opacity .18s cubic-bezier(.23, 1, .32, 1);
}
.ah-cnav-nav { position: absolute; width: 54px; height: 54px; pointer-events: auto; z-index: 97; transition: opacity .22s cubic-bezier(.23, 1, .32, 1), transform .24s cubic-bezier(.23, 1, .32, 1); }
.ah-cnav-nav.sc-blur { pointer-events: none; opacity: 0.28; transform: scale(0.92); }
.ah-cnav-petals { position: absolute; left: 0; top: 0; width: 0; height: 0; }
.ah-cnav-arc-svg { position: absolute; pointer-events: none; overflow: visible; }
.ah-cnav-trig {
  position: relative; width: 54px; height: 54px; display: flex; align-items: center; justify-content: center;
  touch-action: none; cursor: grab; background: transparent; border: 0; border-radius: 0;
  transition: transform .18s cubic-bezier(.23, 1, .32, 1);
}
.ah-cnav-trig:active { cursor: grabbing; transform: scale(.91); }
.ah-cnav-cv {
  position: absolute; left: 50%; top: 50%; width: 84px; height: 84px; margin: -42px 0 0 -42px;
  display: block; pointer-events: none; transition: transform .26s cubic-bezier(.23, 1, .32, 1);
}
.ah-cnav-phone-dot {
  position: absolute; right: 9px; bottom: 9px; width: 4.5px; height: 4.5px; border-radius: 50%;
  background: #a8ceff; box-shadow: 0 0 8px rgba(146, 196, 255, 0.95);
  pointer-events: none; animation: ahPhonePulse 2.1s ease-in-out infinite;
}
.ah-cnav-petal, .ah-cnav-aux {
  position: absolute; display: flex; flex-direction: column; align-items: center; justify-content: center;
  color: rgba(224, 236, 255, 0.88); background: none; border: 0; box-shadow: none; padding: 0; margin: 0;
  animation: ahCnavPetalIn .26s cubic-bezier(.2,.88,.24,1.06) var(--dl, 0ms) backwards;
  transition: transform .18s cubic-bezier(.23, 1, .32, 1), color .22s;
  cursor: pointer;
}
.ah-cnav-petal:active, .ah-cnav-aux:active { transform: scale(.90); }
.ah-cnav-petal { width: 58px; height: 58px; gap: 4px; }
.ah-cnav-petal::before {
  content: ''; position: absolute; inset: -6px; border-radius: 50%; pointer-events: none;
  background: radial-gradient(circle, rgba(96, 144, 255, 0.28) 0%, rgba(42, 82, 212, 0.09) 44%, transparent 72%);
}
.ah-cnav-pt-dot {
  width: 4px; height: 4px; border-radius: 50%;
  background: #eef4ff; box-shadow: 0 0 8px 1.5px rgba(138, 176, 255, 0.88);
}
.ah-cnav-petal svg {
  width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.32;
  stroke-linecap: round; stroke-linejoin: round; position: relative; z-index: 1;
  filter: drop-shadow(0 1px 6px rgba(2, 4, 14, 0.92));
}
.ah-cnav-petal span {
  position: relative; z-index: 1; font-weight: 300; font-size: 10.5px; line-height: 1.1; letter-spacing: .12em;
  color: rgba(236, 242, 255, 0.94); text-shadow: 0 1px 9px rgba(2, 4, 14, 0.98);
}
.ah-cnav-petal.on { color: #ffffff; }
.ah-cnav-petal.on::before {
  background: radial-gradient(circle, rgba(154, 196, 255, 0.52) 0%, rgba(76, 124, 255, 0.22) 46%, transparent 74%);
  transform: scale(1.18);
}
.ah-cnav-petal.on .ah-cnav-pt-dot {
  background: #ffffff; transform: scale(1.45);
  box-shadow: 0 0 12px 3px rgba(186, 214, 255, 0.98);
}
.ah-cnav-aux { width: 42px; height: 42px; gap: 3px; color: rgba(214, 228, 255, 0.78); }
.ah-cnav-aux::before {
  content: ''; position: absolute; inset: -3px; border-radius: 50%; pointer-events: none;
  background: radial-gradient(circle, rgba(108, 156, 255, 0.20) 0%, transparent 70%);
}
.ah-cnav-aux svg {
  width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.35;
  stroke-linecap: round; stroke-linejoin: round; position: relative; z-index: 1;
  filter: drop-shadow(0 1px 6px rgba(2, 4, 14, 0.95));
}
.ah-cnav-aux em {
  position: relative; z-index: 1; font-style: normal; font-weight: 300; font-size: 8.5px; line-height: 1;
  letter-spacing: .10em; color: rgba(218, 230, 255, 0.80); text-shadow: 0 1px 8px rgba(2, 4, 14, 0.98); white-space: nowrap;
}
.ah-cnav-aux.phone-on { color: #ffffff; }
.ah-cnav-aux.phone-on::before {
  background: radial-gradient(circle, rgba(146, 196, 255, 0.42) 0%, transparent 72%);
}
.ah-cnav-aux.roam-stop { color: #f4b6c8; }
.ah-cnav-aux.roam-stop em { color: rgba(248, 194, 210, 0.88); }
.ah-cnav-aux.roam-stop::before {
  background: radial-gradient(circle, rgba(238, 152, 182, 0.26) 0%, transparent 72%);
}
.ah-cnav-roam-star {
  position: absolute; inset: 0; border-radius: 50%; animation: ahRoamSpin 5.6s linear infinite; pointer-events: none;
}
.ah-cnav-roam-star::after {
  content: ''; position: absolute; left: 50%; top: 0; width: 4px; height: 4px; margin-left: -2px;
  border-radius: 50%; background: #ffffff; box-shadow: 0 0 8px 2px rgba(154, 188, 255, 0.95);
}
.ah-cnav-sc-modal {
  position: absolute; inset: 0; z-index: 98;
  display: flex; align-items: center; justify-content: center;
  background: rgba(3, 8, 22, 0.52);
  pointer-events: auto;
}
.ah-cnav-sc-panel {
  width: 100%; max-width: 356px; max-height: 76%;
  display: flex; flex-direction: column; overflow: hidden;
  border-radius: 22px;
  background: linear-gradient(165deg, rgba(9, 16, 36, 0.72) 0%, rgba(4, 8, 18, 0.84) 100%);
  -webkit-backdrop-filter: blur(16px) saturate(140%); backdrop-filter: blur(16px) saturate(140%);
  border: 0.85px solid rgba(214, 232, 255, 0.28);
  box-shadow: 0 28px 68px rgba(0, 2, 12, 0.64), inset 0 1px 0 rgba(244, 249, 255, 0.18);
}
.ah-cnav-sc-hd {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 12px 15px 10px;
  border-bottom: 0.5px solid rgba(196, 220, 255, 0.14);
}
.ah-cnav-sc-hd h3 { font-weight: 400; font-size: 13.5px; line-height: 1.2; color: #f2f7ff; letter-spacing: .06em; margin: 0; }
.ah-cnav-sc-hd p { margin: 3px 0 0; font-weight: 300; font-size: 9.8px; line-height: 1.2; color: rgba(178, 204, 246, 0.62); }
.ah-cnav-sc-hbtns { display: flex; align-items: center; gap: 6px; }
.ah-cnav-sc-ibtn {
  height: 30px; padding: 0 10px; border-radius: 99px;
  display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  font-weight: 300; font-size: 10.5px; line-height: 1; color: rgba(216, 232, 255, 0.84);
  background: rgba(164, 198, 255, 0.08); border: 0;
  border-bottom: 0.5px solid rgba(196, 222, 255, 0.24); cursor: pointer;
}
.ah-cnav-sc-ibtn.on { color: #ffffff; background: rgba(45, 107, 255, 0.34); border-bottom-color: #9ec6ff; }
.ah-cnav-sc-body { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; padding: 10px 14px 14px; }
.ah-cnav-sc-body::-webkit-scrollbar { display: none; }
.ah-cnav-sc-sec {
  margin-top: 10px; margin-bottom: 6px;
  font-weight: 400; font-size: 9.5px; line-height: 1.2; letter-spacing: .16em;
  color: rgba(164, 196, 248, 0.68);
}
.ah-cnav-sc-sec:first-child { margin-top: 0; }
.ah-cnav-sc-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 7px; }
.ah-cnav-sc-item {
  position: relative; min-height: 50px; padding: 7px 6px; border-radius: 12px;
  background: rgba(168, 202, 255, 0.05); border: 0;
  border-bottom: 0.6px solid rgba(196, 220, 255, 0.16);
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px;
  text-align: center; font-weight: 300; font-size: 10.5px; line-height: 1.2; color: rgba(224, 236, 255, 0.86);
  transition: background .16s, transform .14s; cursor: pointer;
}
.ah-cnav-sc-item:active { transform: scale(.96); }
.ah-cnav-sc-item.added {
  background: rgba(45, 107, 255, 0.22); border-bottom-color: rgba(154, 198, 255, 0.68); color: #ffffff;
}
.ah-cnav-sc-item em { font-style: normal; font-weight: 300; font-size: 8.5px; line-height: 1; color: rgba(168, 198, 246, 0.56); }
.ah-cnav-sc-badge { position: absolute; right: 5px; top: 4px; font-style: normal; font-size: 10px; line-height: 1; color: rgba(196, 222, 255, 0.82); }
.ah-cnav-style-strip { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; margin-bottom: 10px; }
.ah-cnav-style-chip {
  padding: 6px 8px; border-radius: 10px; background: rgba(154, 190, 252, 0.05); border: 0;
  border-bottom: 0.6px solid rgba(186, 212, 255, 0.16);
  font-weight: 300; font-size: 9.8px; line-height: 1.25; color: rgba(206, 224, 252, 0.78);
  text-align: left; cursor: pointer;
}
.ah-cnav-style-chip.on { background: rgba(45, 107, 255, 0.28); border-bottom-color: #b8d8ff; color: #ffffff; }
`;

const HostOrbStyles = memo(function HostOrbStyles() {
  return <style>{HOST_ORB_CSS}</style>;
});

export function AbyssalHostOrb({
  sync,
  activeTab,
  open,
  closing = false,
  nativeListLabel,
  onOpenNativeList,
  onOpenChange,
  onSelectTab,
  onPosChange,
  onStyleChange,
  onShortcutsChange,
  onOpenShortcut,
  onOpenMixStudio,
  onTogglePhonePlay,
  onStopRoam,
}: AbyssalHostOrbProps) {
  const [scOpen, setScOpen] = useState(false);
  const [scEdit, setScEdit] = useState(false);
  const [scDraft, setScDraft] = useState<string[]>(sync.shortcuts);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{
    id: number;
    x0: number;
    y0: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(0);

  // Sync modal close whenever parent closes orb cleanly during exit
  useEffect(() => {
    if (closing) {
      setScOpen(false);
      setScEdit(false);
    }
  }, [closing]);

  const W = sync.W > 100 ? sync.W : window.innerWidth;
  const H = sync.H > 100 ? sync.H : window.innerHeight;
  const scale = sync.scale > 0.1 ? sync.scale : 1;
  const safeTop = sync.safeTop || 0;
  const safeBot = sync.safeBot || 0;
  const minX = 4;
  const maxX = Math.max(minX, W - CNAV_BTN - 6);
  const minY = safeTop + 56;
  const maxY = Math.max(minY + 40, H - safeBot - (CNAV_BTN + 14));

  const pos = dragPos || sync.pos;
  const clampedPos = {
    x: clamp(pos.x, minX, maxX),
    y: clamp(pos.y, minY, maxY),
  };
  const dockedR = clampedPos.x >= W - CNAV_BTN - 8;
  const dockedL = clampedPos.x <= 8;

  const allFeats = useMemo(
    () => (sync.features && sync.features.length > 0 ? sync.features : FALLBACK_FEATURES),
    [sync.features],
  );

  const auxList = useMemo(() => {
    const list: Array<{
      id: 'other' | 'phone' | 'stop-roam' | 'native-list';
      short: string;
      label: string;
      cls: string;
    }> = [
      { id: 'other', short: '其它', label: '其他快捷功能', cls: '' },
      {
        id: 'phone',
        short: sync.phonePlayActive ? '停玩' : '手机',
        label: sync.phonePlayActive ? '停止玩手机（进行中）' : 'TA玩手机控制台',
        cls: sync.phonePlayActive ? ' phone-on' : '',
      },
    ];
    if (onOpenNativeList) {
      list.push({ id: 'native-list', short: nativeListLabel || '列表', label: '切换至完整列表台', cls: '' });
    }
    if (sync.roamActive) {
      list.push({ id: 'stop-roam', short: '结束', label: '立即结束漫游', cls: ' roam-stop' });
    }
    return list;
  }, [sync.phonePlayActive, sync.roamActive, onOpenNativeList, nativeListLabel]);

  const layout = useMemo(
    () => (open ? cnavArcLayout(clampedPos, W, H, CNAV_TABS.length, auxList.length, safeTop, safeBot) : null),
    [open, clampedPos.x, clampedPos.y, W, H, auxList.length, safeTop, safeBot],
  );

  const activeIds = scEdit ? scDraft : sync.shortcuts;
  const selectedFeats = useMemo(
    () => allFeats.filter((f) => activeIds.includes(f.id)),
    [allFeats, activeIds],
  );

  const arcPath = (cx: number, cy: number, r: number, u0: number, u1: number) => {
    const x0 = cx + Math.cos(u0) * r;
    const y0 = cy + Math.sin(u0) * r;
    const x1 = cx + Math.cos(u1) * r;
    const y1 = cy + Math.sin(u1) * r;
    const lg = u1 - u0 > Math.PI ? 1 : 0;
    return `M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 ${lg} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  };

  const cx = clampedPos.x + CNAV_BTN / 2;
  const cy = clampedPos.y + CNAV_BTN / 2;

  return (
    <>
      <HostOrbStyles />
      {open && !closing && (
        <div
          role="presentation"
          className="ah-cnav-scrim"
          onClick={() => onOpenChange(false)}
        />
      )}
      <div
        data-pgy-persistent-twinstar="1"
        data-orb-style={String(sync.styleIdx || 0)}
        className={`ah-cnav-layer transition-opacity duration-300 ${closing ? 'opacity-0' : 'opacity-100'}`}
        style={{
          left: `${sync.phoneRect.left}px`,
          top: `${sync.phoneRect.top}px`,
          width: `${W}px`,
          height: `${H.toFixed(2)}px`,
          transform: scale === 1 ? 'none' : `scale(${scale.toFixed(5)})`,
        }}
      >
        <nav
          aria-label="收纳式底部导航"
          className={`ah-cnav-nav${dockedR ? ' dock-r' : ''}${dockedL ? ' dock-l' : ''}${scOpen ? ' sc-blur' : ''}`}
          style={{
            left: `${clampedPos.x.toFixed(1)}px`,
            top: `${clampedPos.y.toFixed(1)}px`,
          }}
        >
          {open && layout && (
            <div className="ah-cnav-petals">
              {(() => {
                const aStart = ((layout.centerDeg - layout.spreadDeg * 0.56) * Math.PI) / 180;
                const aEnd = ((layout.centerDeg + layout.spreadDeg * 0.56) * Math.PI) / 180;
                const inSpan = ((auxList.length >= 3 ? 54 : 34) * Math.PI) / 180;
                const cRad = (layout.centerDeg * Math.PI) / 180;
                const activeIdx = CNAV_TABS.findIndex((t) => t.route === activeTab);
                const activePt =
                  activeIdx >= 0
                    ? layout.items[layout.rev ? CNAV_TABS.length - 1 - activeIdx : activeIdx]
                    : null;

                return (
                  <svg
                    className="ah-cnav-arc-svg"
                    viewBox={`0 0 ${W} ${Math.round(H)}`}
                    style={{
                      left: `${(-clampedPos.x).toFixed(1)}px`,
                      top: `${(-clampedPos.y).toFixed(1)}px`,
                      width: `${W}px`,
                      height: `${H.toFixed(1)}px`,
                    }}
                  >
                    <path
                      d={arcPath(cx, cy, layout.radius, aStart, aEnd)}
                      fill="none"
                      stroke="rgba(188,212,255,0.34)"
                      strokeWidth="0.85"
                    />
                    <path
                      d={arcPath(cx, cy, layout.radius + 14, aStart, aEnd)}
                      fill="none"
                      stroke="rgba(186,208,255,0.22)"
                      strokeWidth="0.9"
                      strokeDasharray="1.2 4.8"
                    />
                    <path
                      d={arcPath(cx, cy, layout.auxRadius, cRad - inSpan, cRad + inSpan)}
                      fill="none"
                      stroke="rgba(182,206,252,0.22)"
                      strokeWidth="0.65"
                      strokeDasharray="1.6 3.6"
                    />
                    {activePt && (
                      <line
                        x1={cx.toFixed(1)}
                        y1={cy.toFixed(1)}
                        x2={(activePt.x + CNAV_PETAL / 2).toFixed(1)}
                        y2={(activePt.y + CNAV_PETAL / 2).toFixed(1)}
                        stroke="rgba(196,218,255,0.36)"
                        strokeWidth="0.8"
                        strokeDasharray="2 3"
                      />
                    )}
                  </svg>
                );
              })()}

              {CNAV_TABS.map((tab, idx) => {
                const pt = layout.items[layout.rev ? CNAV_TABS.length - 1 - idx : idx];
                const rx = pt.x - clampedPos.x;
                const ry = pt.y - clampedPos.y;
                const isActive = tab.route === activeTab;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-tab={tab.id}
                    data-orb-tab={tab.route}
                    data-orb-active={isActive ? '1' : '0'}
                    aria-label={tab.label}
                    className={`ah-cnav-petal${isActive ? ' on' : ''}`}
                    style={
                      {
                        left: `${rx.toFixed(1)}px`,
                        top: `${ry.toFixed(1)}px`,
                        '--fx': `${(-rx).toFixed(1)}px`,
                        '--fy': `${(-ry).toFixed(1)}px`,
                        '--dl': `${idx * 16}ms`,
                      } as React.CSSProperties
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenChange(false);
                      onSelectTab(tab.route);
                    }}
                  >
                    <i className="ah-cnav-pt-dot" />
                    <svg viewBox="0 0 24 24">{renderTabIcon(tab.id)}</svg>
                    <span>{tab.label}</span>
                    {tab.id === 'roam' && sync.roamActive && <i className="ah-cnav-roam-star" />}
                  </button>
                );
              })}

              {auxList.map((ad, idx) => {
                const pt = layout.aux[idx];
                const rx = pt.x - clampedPos.x - CNAV_AUX / 2;
                const ry = pt.y - clampedPos.y - CNAV_AUX / 2;
                return (
                  <button
                    key={ad.id}
                    type="button"
                    data-aux={ad.id}
                    aria-label={ad.label}
                    title={ad.label}
                    className={`ah-cnav-aux${ad.cls}`}
                    style={
                      {
                        left: `${rx.toFixed(1)}px`,
                        top: `${ry.toFixed(1)}px`,
                        '--fx': `${(cx - pt.x).toFixed(1)}px`,
                        '--fy': `${(cy - pt.y).toFixed(1)}px`,
                        '--dl': `${64 + idx * 14}ms`,
                      } as React.CSSProperties
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      if (ad.id === 'other') {
                        onOpenChange(false);
                        setScDraft(sync.shortcuts.slice());
                        setScEdit(false);
                        setScOpen(true);
                      } else if (ad.id === 'phone') {
                        onOpenChange(false);
                        onTogglePhonePlay();
                      } else if (ad.id === 'native-list') {
                        onOpenChange(false);
                        onOpenNativeList?.();
                      } else if (ad.id === 'stop-roam') {
                        onOpenChange(false);
                        onStopRoam();
                      }
                    }}
                  >
                    <svg viewBox="0 0 24 24">
                      {ad.id === 'other' && <path d="M12 5.5v13M5.5 12h13" />}
                      {ad.id === 'phone' && (
                        <>
                          <rect x="7" y="3.5" width="10" height="17" rx="2.2" />
                          <path d="M10.5 17.5h3" />
                        </>
                      )}
                      {ad.id === 'native-list' && (
                        <>
                          <path d="M6 7.5h12M6 12h12M6 16.5h8" />
                        </>
                      )}
                      {ad.id === 'stop-roam' && <rect x="7" y="7" width="10" height="10" rx="1.8" />}
                    </svg>
                    <em>{ad.short}</em>
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            className="ah-cnav-trig"
            aria-label="轻点展开双圈悬浮球，按住拖动"
            title="轻点展开，按住拖动"
            onPointerDown={(e) => {
              if (e.pointerType === 'mouse' && e.button !== 0) return;
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                /* ignore */
              }
              dragRef.current = {
                id: e.pointerId,
                x0: e.clientX,
                y0: e.clientY,
                origX: clampedPos.x,
                origY: clampedPos.y,
                moved: false,
              };
            }}
            onPointerMove={(e) => {
              const d = dragRef.current;
              if (!d || d.id !== e.pointerId) return;
              const dx = (e.clientX - d.x0) / scale;
              const dy = (e.clientY - d.y0) / scale;
              if (!d.moved && dx * dx + dy * dy < 36) return;
              d.moved = true;
              if (open) onOpenChange(false);
              const next = {
                x: clamp(d.origX + dx, minX, maxX),
                y: clamp(d.origY + dy, minY, maxY),
              };
              setDragPos(next);
            }}
            onPointerUp={(e) => {
              try {
                e.currentTarget.releasePointerCapture(e.pointerId);
              } catch {
                /* ignore */
              }
              const d = dragRef.current;
              if (!d || d.id !== e.pointerId) return;
              dragRef.current = null;
              if (d.moved) {
                const dx = (e.clientX - d.x0) / scale;
                const dy = (e.clientY - d.y0) / scale;
                let nx = clamp(d.origX + dx, minX, maxX);
                const ny = clamp(d.origY + dy, minY, maxY);
                if (nx < W * 0.24) nx = minX;
                else if (nx > W * 0.76 - CNAV_BTN) nx = maxX;
                const snapped = { x: nx, y: ny };
                setDragPos(null);
                onPosChange(snapped, true);
                suppressClickRef.current = Date.now();
              } else {
                setDragPos(null);
              }
            }}
            onPointerCancel={() => {
              dragRef.current = null;
              setDragPos(null);
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (Date.now() - suppressClickRef.current < 240) return;
              onOpenChange(!open);
            }}
          >
            <OrbCanvas
              open={open}
              styleIdx={sync.styleIdx}
              roamActive={sync.roamActive}
              dockedR={dockedR}
              dockedL={dockedL}
            />
            {sync.phonePlayActive && !open && <span className="ah-cnav-phone-dot" aria-hidden="true" />}
          </button>
        </nav>

        {scOpen && !closing && (
          <div
            className="ah-cnav-sc-modal"
            style={{ padding: `${safeTop + 12}px 18px ${safeBot + 16}px` }}
            onClick={() => {
              setScOpen(false);
              setScEdit(false);
            }}
          >
            <section
              className="ah-cnav-sc-panel"
              role="dialog"
              aria-modal="true"
              aria-label="其他快捷功能"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="ah-cnav-sc-hd">
                <div>
                  <h3>其他 · 空间快捷与悬浮球切换</h3>
                  <p>
                    已选 {activeIds.length} / {allFeats.length || 44} 个空间功能
                  </p>
                </div>
                <div className="ah-cnav-sc-hbtns">
                  <button
                    type="button"
                    className={`ah-cnav-sc-ibtn${scEdit ? ' on' : ''}`}
                    onClick={() => {
                      if (scEdit) {
                        onShortcutsChange(scDraft.slice());
                        setScEdit(false);
                      } else {
                        setScDraft(sync.shortcuts.slice());
                        setScEdit(true);
                      }
                    }}
                  >
                    {scEdit ? '确认保存 ✓' : '✎ 编辑快捷'}
                  </button>
                  <button
                    type="button"
                    className="ah-cnav-sc-ibtn"
                    onClick={() => {
                      setScOpen(false);
                      setScEdit(false);
                    }}
                  >
                    ✕
                  </button>
                </div>
              </div>

              <div className="ah-cnav-sc-body">
                {onOpenNativeList && (
                  <div style={{ marginBottom: '10px' }}>
                    <button
                      type="button"
                      data-orb-native-list="1"
                      className="ah-cnav-sc-item"
                      style={{ width: '100%', flexDirection: 'row', justifyContent: 'space-between', padding: '10px 12px', minHeight: '42px' }}
                      onClick={() => {
                        setScOpen(false);
                        setScEdit(false);
                        onOpenNativeList();
                      }}
                    >
                      <span>⇄ 切换至当前模块完整列表台</span>
                      <em>展开列表 ›</em>
                    </button>
                  </div>
                )}
                <div className="ah-cnav-sc-sec">聊天与全局自由混搭选款台（自动持久保存·支持存多套方案）</div>
                <div style={{ marginBottom: '10px' }}>
                  <button
                    type="button"
                    className="ah-cnav-sc-item"
                    style={{ width: '100%', flexDirection: 'row', justifyContent: 'space-between', padding: '10px 12px', minHeight: '42px' }}
                    onClick={() => {
                      setScOpen(false);
                      setScEdit(false);
                      onOpenMixStudio();
                    }}
                  >
                    <span>✦ 打开自由混搭选款台</span>
                    <em>管理方案 ›</em>
                  </button>
                </div>

                <div className="ah-cnav-sc-sec">非球形悬浮微标切换（D-01..D-04 四款精雕 + 扩展款）</div>
                <div className="ah-cnav-style-strip">
                  {CNAV_STYLES.map((st) => (
                    <button
                      key={st.idx}
                      type="button"
                      data-orb-st={st.idx}
                      className={`ah-cnav-style-chip${sync.styleIdx === st.idx ? ' on' : ''}`}
                      onClick={() => onStyleChange(st.idx)}
                    >
                      <b>
                        {st.code} · {st.name}
                      </b>
                    </button>
                  ))}
                </div>

                {!scEdit ? (
                  <>
                    <div className="ah-cnav-sc-sec">
                      快捷直达 · 已固定 {selectedFeats.length} / {allFeats.length} 项空间功能
                    </div>
                    {selectedFeats.length > 0 ? (
                      <div className="ah-cnav-sc-grid">
                        {selectedFeats.map((ft) => (
                          <button
                            key={ft.id}
                            type="button"
                            data-sc-open={ft.id}
                            className="ah-cnav-sc-item"
                            onClick={() => {
                              setScOpen(false);
                              setScEdit(false);
                              onOpenShortcut(ft.id);
                            }}
                          >
                            <span>{ft.label}</span>
                            <em>直达 ›</em>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div style={{ padding: '18px 8px', textAlign: 'center', fontSize: '11px', color: 'rgba(182,206,246,.56)' }}>
                        点右上角「编辑」，从全部 44 个空间功能里挑选快捷入口
                      </div>
                    )}
                  </>
                ) : (
                  SC_GROUPS.map((grp) => {
                    const gItems = allFeats.filter((f) => f.group === grp.key);
                    return (
                      <div key={grp.key}>
                        <div className="ah-cnav-sc-sec">{grp.label}</div>
                        <div className="ah-cnav-sc-grid">
                          {gItems.map((ft) => {
                            const added = scDraft.includes(ft.id);
                            return (
                              <button
                                key={ft.id}
                                type="button"
                                data-sc-tog={ft.id}
                                className={`ah-cnav-sc-item${added ? ' added' : ''}`}
                                onClick={() => {
                                  setScDraft((prev) =>
                                    prev.includes(ft.id)
                                      ? prev.filter((id) => id !== ft.id)
                                      : [...prev, ft.id],
                                  );
                                }}
                              >
                                <i className="ah-cnav-sc-badge">{added ? '−' : '+'}</i>
                                <span>{ft.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        )}
      </div>
    </>
  );
}
