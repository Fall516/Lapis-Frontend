import { useEffect, useRef, useState } from 'react';

export interface SettledWaterDropLoaderProps {
  /** 是否处于真实加载等待中；若在 graceMs 内已就绪，则一帧都不挂载、绝不强行播动画 */
  active: boolean;
  /** 可选外部真实进度 (0..1) */
  progress01?: number | null;
  /** 宽限毫秒数：在此时间内就绪则完全不显示加载层（默认 220ms） */
  graceMs?: number;
  /** 用户在加载完毕收尾过渡期双击加速揭幕回调 */
  onSkip?: () => void;
  /** 紧急逃生舱：长按水滴满 5 秒（兼容 5~6 秒按住）立即无损切回经典旧版前端 */
  onEmergencyFallback?: () => void;
  /** 长按触发毫秒数（默认 5000ms = 5 秒） */
  emergencyHoldMs?: number;
}

const W = 540;
const H = 960;
const TAU = Math.PI * 2;
const COL = ['#e6eeff', '#8aa6dc', '#5b74a8'] as const;
const MONO = '"Consolas","SF Mono","Menlo","DejaVu Sans Mono",monospace';
const SANS = '"Jost","Segoe UI","Helvetica Neue","PingFang SC",Arial,sans-serif';

const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const sm = (t: number) => t * t * (3 - 2 * t);
const sms = (t: number, a: number, b: number) => sm(seg(t, a, b));
const rnd = (i: number) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

function mk(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function glowSprite(stops: ReadonlyArray<readonly [number, number]>, col: string): HTMLCanvasElement {
  const c = mk(128, 128);
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [p, a] of stops) gr.addColorStop(p, 'rgba(255,255,255,' + a + ')');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = col;
  g.fillRect(0, 0, 128, 128);
  return c;
}

function starSprite(n: number, R: number, q: number, core: number): HTMLCanvasElement {
  const c = n / 2;
  const s = mk(n, n);
  const g = s.getContext('2d')!;
  let gr = g.createRadialGradient(c, c, 0, c, c, R);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(238,243,255,.9)');
  gr.addColorStop(1, 'rgba(214,226,255,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(c, c - R);
  g.quadraticCurveTo(c + q, c - q, c + R, c);
  g.quadraticCurveTo(c + q, c + q, c, c + R);
  g.quadraticCurveTo(c - q, c + q, c - R, c);
  g.quadraticCurveTo(c - q, c - q, c, c - R);
  g.fill();
  gr = g.createRadialGradient(c, c, 0, c, c, core);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.4, 'rgba(235,241,255,.5)');
  gr.addColorStop(1, 'rgba(220,230,255,0)');
  g.globalCompositeOperation = 'lighter';
  g.fillStyle = gr;
  g.fillRect(c - core, c - core, core * 2, core * 2);
  return s;
}

function crossSprite(n: number, ax: number, up: number, dn: number, w: number, core: number): HTMLCanvasElement {
  const c = n / 2;
  const s = mk(n, n);
  const g = s.getContext('2d')!;
  g.globalCompositeOperation = 'lighter';
  const arm = (x0: number, y0: number, x1: number, y1: number, px: number, py: number) => {
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    const m = Math.hypot(c - x0, c - y0) / Math.hypot(x1 - x0, y1 - y0);
    gr.addColorStop(0, 'rgba(214,226,255,0)');
    gr.addColorStop(m * 0.55, 'rgba(232,239,255,.42)');
    gr.addColorStop(m, 'rgba(255,255,255,1)');
    gr.addColorStop(m + (1 - m) * 0.45, 'rgba(232,239,255,.42)');
    gr.addColorStop(1, 'rgba(214,226,255,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(c + px, c + py);
    g.lineTo(x1, y1);
    g.lineTo(c - px, c - py);
    g.closePath();
    g.fill();
  };
  arm(c, c - up, c, c + dn, w, 0);
  arm(c - ax, c, c + ax, c, 0, w * 0.85);
  const gr = g.createRadialGradient(c, c, 0, c, c, core);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.4, 'rgba(235,241,255,.45)');
  gr.addColorStop(1, 'rgba(220,230,255,0)');
  g.fillStyle = gr;
  g.fillRect(c - core, c - core, core * 2, core * 2);
  return s;
}

const DM = 1.25;
const prof = (t: number): [number, number] => [Math.sin(t) * Math.pow(Math.sin(t / 2), DM), Math.cos(t)];
const PITCH = 0.3;
const CP = Math.cos(PITCH);
const SP = Math.sin(PITCH);
const CAM = 6.2;
const KD = 0.85; // 11-16 最早敲定原版：0.85 倍数字水滴比例，背景 0（银尘）

interface CloudPt {
  rho: number;
  ax: number;
  th: number;
  ring: number;
  f: number;
}

function mkCloud(d: number, inner: number): CloudPt[] {
  const pts: CloudPt[] = [];
  const K = 400;
  const sam: Array<[number, number]> = [];
  let prev = prof(0);
  let L = 0;
  for (let k = 1; k <= K; k++) {
    const t = (Math.PI * k) / K;
    const q = prof(t);
    L += Math.hypot(q[0] - prev[0], q[1] - prev[1]);
    sam.push([L, t]);
    prev = q;
  }
  const rings = Math.round(L / d);
  for (let r = 0; r <= rings; r++) {
    const l = (L * (r + 0.5)) / (rings + 1);
    let k = 0;
    while (k < K - 1 && sam[k][0] < l) k++;
    const q = prof(sam[k][1]);
    const n = Math.max(1, Math.round((TAU * q[0]) / d));
    for (let i = 0; i < n; i++) {
      pts.push({ rho: q[0], ax: q[1], th: ((i + rnd(r * 13.1)) / n) * TAU, ring: r, f: 1 });
    }
  }
  for (let i = 0; i < inner; i++) {
    const q = prof(Math.acos(1 - 2 * rnd(i * 3.3 + 5)));
    const f = 0.15 + 0.75 * Math.sqrt(rnd(i * 7.1 + 2));
    pts.push({ rho: q[0] * f, ax: q[1] * (0.3 + 0.7 * f), th: rnd(i * 1.7 + 9) * TAU, ring: i % 23, f });
  }
  return pts;
}

const PC = mkCloud(0.118, 260);
const NP = PC.length;

/**
 * 11-16 最早敲定的第一款「0.85x 数字蓄满水滴」条件加载组件（非后期拓展三款珠宝版）：
 * - 丝滑秒开时绝不强行播放（active 持续超过 graceMs 才挂载显影）；
 * - 显影期间支持双击 / 快速点两下（380ms 内）立即跳过进入页面；
 * - 单指轻触触发水波与果冻微颤，左右轻拨可转动三维数字水滴。
 */
export function SettledWaterDropLoader({
  active,
  progress01 = null,
  graceMs = 220,
  onSkip,
  onEmergencyFallback,
  emergencyHoldMs = 5000,
}: SettledWaterDropLoaderProps) {
  const [phase, setPhase] = useState<'hidden' | 'showing' | 'exiting'>('hidden');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const progressRef = useRef<number | null>(progress01);
  progressRef.current = progress01;
  const activeRef = useRef(active);
  activeRef.current = active;
  const onSkipRef = useRef(onSkip);
  onSkipRef.current = onSkip;
  const onEmergencyRef = useRef(onEmergencyFallback);
  onEmergencyRef.current = onEmergencyFallback;
  const holdTargetMs = Math.max(2000, Math.min(2400, emergencyHoldMs));
  const isHoldingRef = useRef(false);
  const [showEscapeBtn, setShowEscapeBtn] = useState(false);
  const isMounted = phase !== 'hidden';

  // 1) 严格条件触发：graceMs 内完成加载则完全不显示；依赖不含 phase，杜绝状态切换自取消定时器导致黑屏
  useEffect(() => {
    if (active) {
      const timer = window.setTimeout(() => {
        if (activeRef.current) setPhase((prev) => (prev === 'hidden' ? 'showing' : prev));
      }, Math.max(0, graceMs));
      const slowBtnTimer = window.setTimeout(() => {
        if (activeRef.current && onEmergencyRef.current) setShowEscapeBtn(true);
      }, 3600);
      return () => {
        window.clearTimeout(timer);
        window.clearTimeout(slowBtnTimer);
      };
    }
    setShowEscapeBtn(false);
    if (!isHoldingRef.current) {
      setPhase((prev) => (prev === 'showing' ? 'exiting' : prev));
    }
    return undefined;
  }, [active, graceMs]);

  // 2) 独立退场卸载定时器：进入 exiting 后稳定 220ms 彻底卸载遮罩层（手指按住期间暂停卸载）
  useEffect(() => {
    if (phase !== 'exiting') return undefined;
    const outTimer = window.setTimeout(() => {
      if (!isHoldingRef.current) setPhase('hidden');
    }, 220);
    return () => window.clearTimeout(outTimer);
  }, [phase]);

  // 3) 终极防黑屏双保险看门狗：active 已结束且未按住时，最多 420ms 必彻底卸载
  useEffect(() => {
    if (active || phase === 'hidden') return undefined;
    const guardTimer = window.setTimeout(() => {
      if (!activeRef.current && !isHoldingRef.current) setPhase('hidden');
    }, 420);
    return () => window.clearTimeout(guardTimer);
  }, [active, phase]);

  const handleInstantSkip = () => {
    // 尚未加载完成时双击绝不强拆遮罩（防止跳进未就绪白屏/空屏）；仅在加载完成的收尾阶段加速进入
    if (activeRef.current) return;
    isHoldingRef.current = false;
    setShowEscapeBtn(false);
    setPhase('hidden');
    onSkipRef.current?.();
  };

  const triggerEmergencyEscape = () => {
    if (!onEmergencyRef.current) return;
    isHoldingRef.current = false;
    setShowEscapeBtn(false);
    setPhase('hidden');
    onEmergencyRef.current();
  };

  useEffect(() => {
    if (!isMounted) return undefined;
    const cv = canvasRef.current;
    if (!cv) return undefined;
    const ctx = cv.getContext('2d');
    if (!ctx) return undefined;

    // 构建离线精灵图集（10 数字 × 3 层深海冷银蓝 + 柔焦弥散斑 + 四芒细十字微闪）
    const GLOWW = glowSprite([[0, 1], [0.1, 0.6], [0.25, 0.24], [0.5, 0.07], [1, 0]], COL[0]);
    const SOFTD = glowSprite([[0, 0.9], [0.45, 0.4], [1, 0]], COL[2]);
    const ATL = mk(400, 320);
    {
      const g = ATL.getContext('2d')!;
      g.font = '52px ' + MONO;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      COL.forEach((col, ci) => {
        g.fillStyle = col;
        for (let d = 0; d < 10; d++) g.fillText(String(d), d * 40 + 20, ci * 64 + 34);
        g.drawImage(glowSprite([[0, 0.5], [0.8, 0.56], [0.92, 0.7], [0.98, 0.28], [1, 0]], col), ci * 128, 192);
      });
    }
    const STARS = [starSprite(64, 30, 2.6, 9), crossSprite(64, 12, 24, 30, 2.4, 6), crossSprite(64, 30, 9, 12, 2.2, 6)];
    const STARS2 = [starSprite(24, 11, 1.5, 4.5), crossSprite(24, 4.5, 9, 11, 1.3, 3), crossSprite(24, 11, 3.5, 4.5, 1.2, 3)];
    const NOI = (() => {
      const c = mk(128, 128);
      const g = c.getContext('2d')!;
      const im = g.createImageData(128, 128);
      let s = 20261116;
      for (let i = 0; i < 16384; i++) {
        s = (s * 1664525 + 1013904223) >>> 0;
        const v = s >>> 24;
        im.data[4 * i] = v * 0.8;
        im.data[4 * i + 1] = v * 0.88;
        im.data[4 * i + 2] = v;
        im.data[4 * i + 3] = 255;
      }
      g.putImageData(im, 0, 0);
      return c;
    })();

    const PRHO = new Float32Array(NP);
    const PAX = new Float32Array(NP);
    const PTH = new Float32Array(NP);
    const PK = new Float32Array(NP);
    const PSZ = new Float32Array(NP);
    const PAL = new Float32Array(NP);
    const QD = new Float32Array(NP);
    const DKR = new Float32Array(NP);
    const DKP = new Float32Array(NP);
    const DKS = new Float32Array(NP);
    const DKK = new Uint8Array(NP);
    PC.forEach((q, i) => {
      PRHO[i] = q.rho;
      PAX[i] = q.ax;
      PTH[i] = q.th;
      PK[i] = 1 + 0.12 * Math.sin(q.ring * 1.7);
      PSZ[i] = q.f < 1 ? 8.5 : 10;
      PAL[i] = q.f < 1 ? 0.7 : 1;
      QD[i] = rnd(i) * 7;
      DKR[i] = rnd(i * 1.7 + 41);
      DKP[i] = rnd(i * 3.3 + 43) * TAU;
      DKS[i] = rnd(i * 2.3 + 42);
      const r = rnd(i * 4.7 + 44);
      DKK[i] = r < 0.36 ? 0 : r < 0.7 ? 1 : 2;
    });

    const DX = new Float32Array(NP);
    const DY = new Float32Array(NP);
    const DS = new Float32Array(NP);
    const DA = new Float32Array(NP);
    const DB = new Float32Array(NP);
    const DC = new Uint8Array(NP);

    const BG_NDU = 420;
    const bUX = new Float32Array(BG_NDU);
    const bUY = new Float32Array(BG_NDU);
    const bUZ = new Float32Array(BG_NDU);
    const bUP = new Float32Array(BG_NDU);
    const bUR = new Float32Array(BG_NDU);
    const bOX = new Float32Array(BG_NDU);
    const bOY = new Float32Array(BG_NDU);
    const bVX = new Float32Array(BG_NDU);
    const bVY = new Float32Array(BG_NDU);
    const bPX = new Float32Array(BG_NDU);
    const bPY = new Float32Array(BG_NDU);
    for (let i = 0; i < BG_NDU; i++) {
      bUX[i] = rnd(i * 2.9 + 61) * (W + 80) - 40;
      bUY[i] = rnd(i * 5.3 + 62);
      bUZ[i] = 0.3 + 0.7 * Math.pow(rnd(i * 7.7 + 63), 1.4);
      bUP[i] = rnd(i * 3.7 + 64) * TAU;
      bUR[i] = 0.3 + 0.9 * rnd(i * 4.9 + 65);
    }

    const C = { cx: 270, cy: 456, R: 122 };
    const OM0 = 0.22;
    let SC = 1;
    let OX = 0;
    let OY = 0;
    let EXT = 0;
    let EXB = 0;
    let DPG: CanvasGradient | null = null;
    let NPT: CanvasPattern | null = null;

    const fit = () => {
      const dpr = Math.min(1.65, window.devicePixelRatio || 1);
      const vw = Math.max(2, window.innerWidth);
      const vh = Math.max(2, window.innerHeight);
      cv.width = Math.round(vw * dpr);
      cv.height = Math.round(vh * dpr);
      const scaleContain = Math.min(cv.width / W, cv.height / H);
      SC = scaleContain;
      OX = (cv.width - W * SC) * 0.5;
      OY = (cv.height - H * SC) * 0.5;
      EXT = Math.ceil(OY / SC) + 20;
      EXB = Math.ceil((cv.height - OY - H * SC) / SC) + 20;
    };
    fit();

    let now = 0;
    let clk = 0;
    let p = 0.14;
    let exitClk = 0;
    let psi = 0.6;
    let om = OM0;
    let jel = 0;
    let jelv = 0;
    let down = false;
    let drag = false;
    let px = 0;
    let py = 0;
    let x0 = 0;
    let y0 = 0;
    let t0 = 0;
    let tm = 0;
    let moved = 0;
    let vx = 0;
    let bHL = 0;
    let bHX = C.cx;
    let bHY = 680;
    let bFX = 0;
    let bFY = 0;
    let bPar = 0;
    const rips: Array<{ t: number; x: number; y: number }> = [];
    let lastTapTs = 0;
    let lastTapX = 0;
    let lastTapY = 0;
    let holdStartMs = 0;
    let holdFired = false;
    let holdTimer: number | null = null;

    const clearEmergencyHold = () => {
      isHoldingRef.current = false;
      holdStartMs = 0;
      if (holdTimer !== null) {
        window.clearTimeout(holdTimer);
        holdTimer = null;
      }
      if (!activeRef.current) {
        setShowEscapeBtn(false);
        setPhase((prev) => (prev === 'showing' ? 'exiting' : prev));
      }
    };

    const fireEmergencyHold = () => {
      if (holdFired || !onEmergencyRef.current) return;
      holdFired = true;
      isHoldingRef.current = false;
      holdStartMs = 0;
      if (holdTimer !== null) {
        window.clearTimeout(holdTimer);
        holdTimer = null;
      }
      setShowEscapeBtn(false);
      setPhase('hidden');
      onEmergencyRef.current();
    };

    const toStage = (clientX: number, clientY: number): [number, number] => {
      const dpr = cv.width / Math.max(1, window.innerWidth);
      return [(clientX * dpr - OX) / SC, (clientY * dpr - OY) / SC];
    };

    const onPointerDown = (e: PointerEvent) => {
      const ts = performance.now();
      if (onEmergencyRef.current) {
        if (holdTimer !== null) {
          window.clearTimeout(holdTimer);
          holdTimer = null;
        }
        isHoldingRef.current = true;
        holdFired = false;
        holdStartMs = ts;
        holdTimer = window.setTimeout(fireEmergencyHold, holdTargetMs);
      }
      if (ts - lastTapTs < 380 && Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 56) {
        if (!activeRef.current) {
          clearEmergencyHold();
          handleInstantSkip();
          return;
        }
        const [rx, ry] = toStage(e.clientX, e.clientY);
        rips.push({ t: now, x: rx, y: ry });
        jelv += 1.6;
        lastTapTs = 0;
      } else {
        lastTapTs = ts;
        lastTapX = e.clientX;
        lastTapY = e.clientY;
      }
      const [sx, sy] = toStage(e.clientX, e.clientY);
      down = true;
      drag = false;
      px = x0 = sx;
      py = y0 = sy;
      t0 = tm = ts / 1000;
      moved = 0;
      vx = 0;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!down) return;
      const [sx, sy] = toStage(e.clientX, e.clientY);
      if (holdStartMs > 0 && Math.hypot(sx - x0, sy - y0) > 42) {
        clearEmergencyHold();
      }
      const ts = performance.now() / 1000;
      const dx = sx - px;
      const dy = sy - py;
      const dt = Math.max(0.004, ts - tm);
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 9) drag = true;
      if (drag) {
        psi -= dx / 92;
        vx = lerp(vx, dx / dt, 0.45);
        om = -vx / 92;
      }
      bFX += dx;
      bFY += dy;
      px = sx;
      py = sy;
      tm = ts;
    };

    const onPointerUp = () => {
      clearEmergencyHold();
      if (!down) return;
      down = false;
      const ts = performance.now() / 1000;
      if (!drag && ts - t0 < 0.4) {
        rips.push({ t: now, x: x0, y: y0 });
        if (Math.abs(x0 - C.cx) < C.R * KD * 0.95 && Math.abs(y0 - C.cy) < C.R * KD * 1.2) {
          jelv += 1.5;
        }
      } else if (drag) {
        om = clamp(-vx / 92, -16, 16);
      }
      drag = false;
    };

    cv.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', clearEmergencyHold);
    window.addEventListener('resize', fit);

    const gp = (x: number, y: number, s: number, a: number, d: number, ci: number, blur: number) => {
      if (a <= 0.004) return;
      const k = blur <= 1.4 ? 0 : blur >= 3.4 ? 1 : (blur - 1.4) * 0.5;
      if (k < 1) {
        const w = s * 0.625;
        ctx.globalAlpha = Math.min(1, (a * (1 - k)) / (1 + blur * 0.3));
        ctx.drawImage(ATL, d * 40, ci * 64, 40, 64, x - w * 0.5, y - s * 0.5, w, s);
      }
      if (k > 0) {
        const r = s * 0.34 + blur;
        const aa = a * k * Math.max(0.14, Math.min(1, (s * s * 0.5) / (r * r)));
        ctx.globalAlpha = Math.min(1, aa);
        ctx.drawImage(ATL, ci * 128, 192, 128, 128, x - r, y - r, 2 * r, 2 * r);
      }
    };

    const digit = (sd: number, off: number, rate: number) => {
      const r = rnd(sd + Math.floor(now * rate + off) * 1.37);
      return r < 0.36 ? 0 : r < 0.72 ? 1 : ((r * 97) | 0) % 10;
    };

    let rafId = 0;
    let lastTs = performance.now();

    const frame = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;
      now += dt;
      clk += dt;

      if (!activeRef.current && !isHoldingRef.current) {
        exitClk += dt;
        p = lerp(p, 1, 1 - Math.exp(-dt * 14));
      } else if (typeof progressRef.current === 'number') {
        p = Math.max(p, clamp(progressRef.current, 0.08, 0.99));
      } else {
        p = p < 0.86
          ? p + dt * (0.92 - p) * 0.42
          : Math.min(0.99, p + dt * (1 - p) * 0.18);
      }

      const omT = exitClk > 0 ? OM0 + 1.8 * sms(exitClk, 0, 0.25) : OM0;
      if (!(down && drag)) {
        psi += om * dt;
        om += (omT - om) * (1 - Math.exp(-dt / (exitClk > 0 ? 0.18 : 0.9)));
      }
      jelv += (-150 * jel - 8 * jelv) * dt;
      jel += jelv * dt;
      while (rips.length && now - rips[0].t > 2.4) rips.shift();

      // 银尘步进
      bHL += ((down ? 1 : 0) - bHL) * (1 - Math.exp(-dt / (down ? 0.12 : 1.0)));
      if (down) {
        const k = 1 - Math.exp(-dt / 0.05);
        bHX += (px - bHX) * k;
        bHY += (py - bHY) * k;
      }
      bPar += (clamp((om - OM0) * 9, -46, 46) - bPar) * (1 - Math.exp(-dt / 0.6));
      const fx = down ? bFX : 0;
      const fy = down ? bFY : 0;
      bFX = 0;
      bFY = 0;
      const top = -EXT - 20;
      const hh = H + EXT + EXB + 40;
      const kv = Math.exp(-dt / 0.8);
      const ko = Math.exp(-dt / 2.6);
      for (let i = 0; i < BG_NDU; i++) {
        const z = bUZ[i];
        const x = bUX[i] + 16 * z * Math.sin(now * 0.07 + bUP[i]) + bPar * z + bOX[i];
        const y = top + ((((bUY[i] * hh - now * (1.5 + 3.5 * z)) % hh) + hh) % hh) + bOY[i];
        bPX[i] = x;
        bPY[i] = y;
        if (bHL > 0.02 && (fx || fy)) {
          const dx = x - bHX;
          const dy = y - bHY;
          const d2 = dx * dx + dy * dy;
          if (d2 < 48000) {
            const w = Math.exp(-d2 / 9800) * z * 2.2;
            bVX[i] += fx * w;
            bVY[i] += fy * w;
          }
        }
        if (bVX[i] || bVY[i] || bOX[i] || bOY[i]) {
          bOX[i] = (bOX[i] + bVX[i] * dt) * ko;
          bOY[i] = (bOY[i] + bVY[i] * dt) * ko;
          bVX[i] *= kv;
          bVY[i] *= kv;
        }
      }

      const fadeAlpha = exitClk > 0 ? 1 - sms(exitClk, 0, 0.26) : sms(clk, 0, 0.18);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.setTransform(SC, 0, 0, SC, OX, OY);

      // 深海哑光黑底 + 防色带微噪
      if (!DPG) {
        DPG = ctx.createRadialGradient(C.cx, C.cy + 24, 30, C.cx, C.cy + 24, 640);
        DPG.addColorStop(0, 'rgb(6,10,24)');
        DPG.addColorStop(0.35, 'rgb(4,7,16)');
        DPG.addColorStop(0.68, 'rgb(2,4,10)');
        DPG.addColorStop(1, 'rgb(2,3,8)');
        NPT = ctx.createPattern(NOI, 'repeat');
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = fadeAlpha;
      ctx.fillStyle = DPG;
      ctx.fillRect(-400, -EXT, W + 800, H + EXT + EXB);
      if (NPT) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.02 * fadeAlpha;
        ctx.fillStyle = NPT;
        ctx.fillRect(-400, -EXT, W + 800, H + EXT + EXB);
      }

      // 背景银尘与触控微灯波纹
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = '#eef3ff';
      for (let i = 0; i < BG_NDU; i++) {
        const x = bPX[i];
        const y = bPY[i];
        const z = bUZ[i];
        const s = Math.sin(now * bUR[i] + bUP[i]);
        let b = s > 0.9 ? Math.pow((s - 0.9) / 0.1, 1.5) * 0.4 : 0;
        if (bHL > 0.02) {
          const dx = x - bHX;
          const dy = y - bHY;
          const d2 = dx * dx + dy * dy;
          if (d2 < 44000) b += bHL * Math.exp(-d2 / 11000) * 0.7;
        }
        b *= fadeAlpha * (0.35 + 0.65 * z);
        if (b < 0.02) continue;
        const q = 0.7 + 1.1 * z;
        ctx.globalAlpha = Math.min(1, b);
        ctx.fillRect(x - q * 0.5, y - q * 0.5, q, q);
      }
      if (bHL > 0.01) {
        ctx.globalAlpha = Math.min(1, 0.13 * bHL * fadeAlpha);
        ctx.drawImage(SOFTD, bHX - 150, bHY - 150, 300, 300);
      }
      ctx.strokeStyle = '#b9ccff';
      ctx.lineWidth = 0.75;
      for (let k = 0; k < rips.length; k++) {
        const r = rips[k];
        const rdt = now - r.t;
        const al = 0.34 * Math.exp(-rdt * 1.7) * fadeAlpha;
        if (al > 0.01) {
          ctx.globalAlpha = al;
          ctx.beginPath();
          ctx.arc(r.x, r.y, 260 * rdt + 2, 0, TAU);
          ctx.stroke();
        }
      }

      // 0.85x 三维回转数字水滴本体与浅景深聚焦片
      const br = Math.sin((TAU * clk) / 4 - 1.2);
      const sq = 0.1 * Math.min(1, Math.abs(om) / 9);
      const R = C.R * KD * (exitClk > 0 ? 1 + 0.16 * sms(exitClk, 0, 0.26) : 1);
      const sx = 1 + 0.045 * br + jel + sq;
      const sy = 1 - 0.02 * br - jel * 0.8 - sq * 0.5;
      const zf = Math.cos((TAU * clk) / 4) * 0.8;
      const zk = lerp(1.1, -1.1, p);

      ctx.globalAlpha = Math.min(1, 0.1 * fadeAlpha);
      ctx.drawImage(SOFTD, C.cx - R * 1.8, C.cy + 0.3 * R - R * 1.8, R * 3.6, R * 3.6);
      if (exitClk > 0) {
        const ew = sms(exitClk, 0, 0.26);
        const er = R * (1.3 + 2.2 * ew);
        ctx.globalAlpha = Math.min(1, 0.28 * Math.sin(Math.PI * ew));
        ctx.drawImage(GLOWW, C.cx - er, C.cy + 0.2 * R - er, er * 2, er * 2);
      }

      for (let i = 0; i < NP; i++) {
        const th = PTH[i] + psi * PK[i];
        const rr = PRHO[i] * sx;
        const X = rr * Math.cos(th);
        const Yv = PAX[i] * sy;
        const Zv = rr * Math.sin(th);
        const z = Yv * SP + Zv * CP;
        const scProj = CAM / (CAM - z);
        let x = C.cx + X * R * scProj;
        let y = C.cy - (Yv * CP - Zv * SP) * R * scProj;
        let rb = 0;
        for (let k = 0; k < rips.length; k++) {
          const rp = rips[k];
          const rdt = now - rp.t;
          const rdx = x - rp.x;
          const rdy = y - rp.y;
          const rd = Math.hypot(rdx, rdy) || 1;
          const rq = (rd - 260 * rdt) / 20;
          const rv = Math.exp(-rq * rq - rdt * 1.8);
          rb += rv;
          x += (rdx / rd) * rv * 5;
          y += (rdy / rd) * rv * 5;
        }
        const kept = sms(z, zk, zk + 0.2);
        const q = (z - zf) / 0.14;
        const sharp = Math.max(kept, Math.exp(-q * q));
        DX[i] = x;
        DY[i] = y;
        DS[i] = PSZ[i] * scProj * KD * (1 + 0.25 * rb);
        DA[i] = Math.min(1, PAL[i] * (0.36 + 0.64 * sharp) * (1 + rb * 1.2) * fadeAlpha);
        DB[i] = Math.abs(z - zf) * R * 0.13 * (1 - kept);
        DC[i] = sharp > 0.5 ? 0 : z > -0.2 ? 1 : 2;
        gp(DX[i], DY[i], DS[i], DA[i], digit(i, QD[i], 0.7), DC[i], DB[i]);
      }

      // 水滴本体克制细十字碎银闪
      for (let i = 0; i < NP; i++) {
        const big = i % 17 === 4;
        if (!big && i % 5) continue;
        const th = big ? 0.88 : 0.8;
        const s = Math.sin(now * (big ? 0.4 + 0.6 * DKR[i] : 0.7 + 1.1 * DKR[i]) + DKP[i]);
        if (s < th) continue;
        const b = Math.pow((s - th) / (1 - th), 1.4) * fadeAlpha * Math.min(1, 0.25 + DA[i] * 1.5);
        if (b < 0.03) continue;
        const kd = DKK[i];
        const f = (big ? (4 + 5 * DKS[i]) * (0.35 + 0.65 * b) : 2.2 + 2.6 * DKS[i]) * (kd ? 1.3 : 1);
        ctx.globalAlpha = Math.min(1, b * (big ? 1 : 0.95));
        ctx.drawImage((big ? STARS : STARS2)[kd], DX[i] - f, DY[i] - f, f * 2, f * 2);
      }

      // 0.7px 折角细引线百分比（器物即控件）
      const x0Pct = C.cx + R * 0.86;
      const y0Pct = C.cy - R * 0.1;
      const x1Pct = x0Pct + 34;
      const y1Pct = y0Pct - 22;
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = '#cfd8ea';
      ctx.lineWidth = 0.7;
      ctx.globalAlpha = 0.4 * fadeAlpha;
      ctx.beginPath();
      ctx.moveTo(x0Pct, y0Pct);
      ctx.lineTo(x1Pct, y1Pct);
      ctx.lineTo(x1Pct + 30, y1Pct);
      ctx.stroke();
      ctx.globalAlpha = 0.75 * fadeAlpha;
      ctx.fillStyle = '#dfe8fa';
      ctx.font = '300 10px ' + SANS;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(Math.round(p * 100)).padStart(2, '0') + '%', x1Pct + 2, y1Pct - 9);

      // 按住即暂停退场并启动快速回退细弧（0.32s 即显影，约 2.2s 自动切回旧版前端）
      if (holdStartMs > 0 && !holdFired && onEmergencyRef.current) {
        const heldMs = performance.now() - holdStartMs;
        if (heldMs >= holdTargetMs) {
          fireEmergencyHold();
          return;
        }
        if (heldMs > 320) {
          setShowEscapeBtn(true);
          const hp = clamp(heldMs / holdTargetMs, 0, 1);
          ctx.save();
          ctx.strokeStyle = '#6f89e8';
          ctx.lineWidth = 1.25;
          ctx.globalAlpha = 0.85;
          ctx.beginPath();
          ctx.arc(C.cx, C.cy + 6, R * 1.28, -Math.PI * 0.5, -Math.PI * 0.5 + TAU * hp);
          ctx.stroke();
          ctx.fillStyle = '#dfe8fa';
          ctx.globalAlpha = 0.78;
          ctx.font = '300 11px ' + SANS;
          ctx.textAlign = 'center';
          ctx.fillText('已暂停加载 · 继续按住切回旧版 · ' + Math.max(1, Math.ceil((holdTargetMs - heldMs) / 1000)) + 's', C.cx, C.cy + R * 1.62);
          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      isHoldingRef.current = false;
      if (holdTimer !== null) window.clearTimeout(holdTimer);
      cancelAnimationFrame(rafId);
      cv.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', clearEmergencyHold);
      window.removeEventListener('resize', fit);
      // Release offscreen 2D sprite backing stores immediately on unmount to prevent iOS WebKit GPU Jetsam
      for (const sp of [GLOWW, SOFTD, ATL, NOI, ...STARS, ...STARS2]) {
        sp.width = 0;
        sp.height = 0;
      }
      cv.width = 0;
      cv.height = 0;
    };
  }, [isMounted]);

  if (!isMounted) return null;

  const isExitingPassThrough = phase === 'exiting' && !showEscapeBtn;

  return (
    <div
      data-pgy-waterdrop-loader={phase}
      onDoubleClick={handleInstantSkip}
      onContextMenu={(e) => e.preventDefault()}
      style={{ WebkitTouchCallout: 'none' }}
      className={`fixed inset-0 z-[90] bg-[#02040a] select-none touch-none transition-opacity duration-200 ${isExitingPassThrough ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
      aria-label="加载中，长按可切回旧版前端"
    >
      <canvas ref={canvasRef} className="w-full h-full block cursor-pointer" />
      {showEscapeBtn && onEmergencyFallback && (
        <button
          type="button"
          data-pgy-waterdrop-escape="classic"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={triggerEmergencyEscape}
          className="fixed right-3 bottom-3 z-[95] px-2 py-2 text-[9px] tracking-[0.12em] text-[#8fa0c4]/25 bg-transparent active:opacity-60"
          style={{ marginBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          旧版
        </button>
      )}
    </div>
  );
}
