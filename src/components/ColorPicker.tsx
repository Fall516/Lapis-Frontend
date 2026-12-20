import { useState, useRef, useCallback, useEffect } from 'react';
import { X } from 'lucide-react';

function hslToHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

function hexToHsl(hex: string): [number, number, number] {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  return [h, s, l];
}

interface ColorPickerProps {
  color: string;
  onChange: (color: string) => void;
  onClose: () => void;
  label?: string;
}

export function ColorPicker({ color, onChange, onClose, label }: ColorPickerProps) {
  const [hsl, setHsl] = useState<[number, number, number]>(() => {
    if (color && color.startsWith('#') && color.length === 7) return hexToHsl(color);
    return [30, 0.5, 0.5];
  });
  const [hexInput, setHexInput] = useState(color || '#808080');
  const hueRef = useRef<HTMLCanvasElement>(null);
  const slRef = useRef<HTMLCanvasElement>(null);
  const draggingHue = useRef(false);
  const draggingSl = useRef(false);

  const [h, s, l] = hsl;

  const drawHueRing = useCallback(() => {
    const canvas = hueRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const w = canvas.width, hh = canvas.height;
    ctx.clearRect(0, 0, w, hh);
    for (let i = 0; i < w; i++) {
      ctx.fillStyle = `hsl(${(i / w) * 360}, 100%, 50%)`;
      ctx.fillRect(i, 0, 1, hh);
    }
  }, []);

  const drawSLPanel = useCallback(() => {
    const canvas = slRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const w = canvas.width, hh = canvas.height;
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < hh; y++) {
        const sat = x / w;
        const lit = 1 - y / hh;
        ctx.fillStyle = hslToHex(h, sat, lit);
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }, [h]);

  useEffect(() => { drawHueRing(); }, [drawHueRing]);
  useEffect(() => { drawSLPanel(); }, [drawSLPanel]);

  const updateFromHsl = useCallback((newH: number, newS: number, newL: number) => {
    const hex = hslToHex(newH, newS, newL);
    setHsl([newH, newS, newL]);
    setHexInput(hex);
    onChange(hex);
  }, [onChange]);

  const handleHueInteract = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    const canvas = hueRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    updateFromHsl(x * 360, s, l);
  }, [s, l, updateFromHsl]);

  const handleSlInteract = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    const canvas = slRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    updateFromHsl(h, x, 1 - y);
  }, [h, updateFromHsl]);

  useEffect(() => {
    const handleMove = (e: MouseEvent | TouchEvent) => {
      if (draggingHue.current) {
        const canvas = hueRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const clientX = 'touches' in e ? (e as TouchEvent).touches[0].clientX : (e as MouseEvent).clientX;
        const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        updateFromHsl(x * 360, s, l);
      }
      if (draggingSl.current) {
        const canvas = slRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const clientX = 'touches' in e ? (e as TouchEvent).touches[0].clientX : (e as MouseEvent).clientX;
        const clientY = 'touches' in e ? (e as TouchEvent).touches[0].clientY : (e as MouseEvent).clientY;
        const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
        updateFromHsl(h, x, 1 - y);
      }
    };
    const handleUp = () => {
      draggingHue.current = false;
      draggingSl.current = false;
    };
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    window.addEventListener('touchmove', handleMove);
    window.addEventListener('touchend', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
      window.removeEventListener('touchmove', handleMove);
      window.removeEventListener('touchend', handleUp);
    };
  }, [h, s, l, updateFromHsl]);

  const handleHexChange = (val: string) => {
    setHexInput(val);
    if (/^#[0-9a-fA-F]{6}$/.test(val)) {
      const [nh, ns, nl] = hexToHsl(val);
      setHsl([nh, ns, nl]);
      onChange(val);
    }
  };

  return (
    <div className="fixed inset-0 flex items-center justify-center z-[999] p-4 pgy-overlay">
      <div className="relative w-full max-w-xs modal-sheet backdrop-blur-xl rounded-2xl border modal-line p-5 space-y-4">
        <div className="flex items-center justify-between">
          <span className="text-[13px] text-brown font-medium">{label || '选择颜色'}</span>
          <button onClick={onClose} className="-my-2 -mr-2 min-w-9 min-h-9 inline-flex items-center justify-center rounded-lg hover:bg-cream-dark/30 transition-colors" aria-label="关闭颜色选择">
            <X size={18} className="text-brown-light/70" />
          </button>
        </div>

        {/* SL panel */}
        <div className="relative">
          <canvas
            ref={slRef}
            width={240}
            height={160}
            className="w-full h-40 rounded-xl cursor-crosshair border border-cream-dark/30"
            onMouseDown={(e) => { draggingSl.current = true; handleSlInteract(e); }}
            onTouchStart={(e) => { draggingSl.current = true; handleSlInteract(e); }}
          />
          <div
            className="absolute w-4 h-4 rounded-full border-2 border-white shadow-md pointer-events-none -translate-x-1/2 -translate-y-1/2"
            style={{
              left: `${s * 100}%`,
              top: `${(1 - l) * 100}%`,
              backgroundColor: hexInput,
            }}
          />
        </div>

        {/* Hue bar */}
        <div className="relative">
          <canvas
            ref={hueRef}
            width={240}
            height={20}
            className="w-full h-5 rounded-lg cursor-pointer"
            onMouseDown={(e) => { draggingHue.current = true; handleHueInteract(e); }}
            onTouchStart={(e) => { draggingHue.current = true; handleHueInteract(e); }}
          />
          <div
            className="absolute top-0 w-3 h-5 rounded-sm border-2 border-white shadow-md pointer-events-none -translate-x-1/2"
            style={{ left: `${(h / 360) * 100}%` }}
          />
        </div>

        {/* Preview + hex input */}
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-xl border border-cream-dark/30 shadow-inner"
            style={{ backgroundColor: hexInput }}
          />
          <input
            value={hexInput}
            onChange={(e) => handleHexChange(e.target.value)}
            className="flex-1 text-center rounded-xl px-3 py-2 text-sm border border-cream-dark/20 dark:border-accent/10 dark:bg-transparent focus:outline-none focus:border-accent/40 transition-colors font-mono"
            maxLength={7}
          />
        </div>
      </div>
    </div>
  );
}
