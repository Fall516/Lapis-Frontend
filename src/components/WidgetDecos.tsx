import { useState, useEffect, useRef, useCallback } from 'react';
import { ImagePlus, Plus, Minus, X, RotateCw, FlipHorizontal, FlipVertical } from 'lucide-react';
import { readImageScaled } from '../utils/image';
import { reportStorageFailure } from '../utils/storageFailure';
import { idbGet, idbSet } from '../utils/idbStore';

// ══ 装饰贴纸系统（从 HomePage 抽出共用，首页/空间页同一套）：
//    17 种原有造型 + 新增 5 种异形（信封/拍立得相机/月亮/咖啡杯/票根）。
//    每种都支持传图（clipPath 裁进造型里）、拖拽、缩放、旋转、镜像。
//    useDecoLayer(storageKey) 各页独立存储：首页 companion-home-widgets、空间页 space-widgets。

export type DecoType =
  | 'plain'
  | 'polaroid' | 'stamp' | 'tape' | 'postcard' | 'filmstrip' | 'circle' | 'square' | 'diamond'
  | 'fourstar' | 'octagram' | 'hexagram' | 'pocketwatch' | 'memo' | 'vinyl' | 'musicbox'
  | 'heart' | 'butterfly'
  | 'envelope' | 'camera' | 'moon' | 'coffee' | 'ticket';

export interface WidgetDeco {
  id: string;
  type: DecoType;
  image?: string;
  rotation: number;
  x: number;
  y: number;
  scale?: number;
  flipX?: boolean;
  flipY?: boolean;
}

export const DECO_TYPE_LABELS: Record<DecoType, string> = {
  plain: '自由贴图', polaroid: '拍立得', stamp: '邮票', tape: '胶带', postcard: '明信片',
  filmstrip: '胶片', circle: '圆形', square: '方块', diamond: '菱形',
  fourstar: '四角星', octagram: '八芒星', hexagram: '六芒星',
  pocketwatch: '怀表', memo: '便签', vinyl: '黑胶唱片', musicbox: '音乐盒',
  heart: '爱心', butterfly: '蝴蝶',
  envelope: '信封', camera: '相机', moon: '月亮', coffee: '咖啡杯', ticket: '票根',
};

export function WidgetDecoration({ deco, onUpload, onRemove, onAdjust, editing, onDragStart }: {
  deco: WidgetDeco;
  onUpload: (id: string, file: File) => void;
  onRemove: (id: string) => void;
  onAdjust: (id: string, field: 'scale' | 'rotation' | 'flipX' | 'flipY', delta: number) => void;
  editing: boolean;
  onDragStart: (id: string, e: React.TouchEvent | React.MouseEvent) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const scale = deco.scale || 1;

  const handleClick = () => {
    if (editing) return;
    if (!deco.image) inputRef.current?.click();
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onUpload(deco.id, file);
  };

  const handleInteraction = (e: React.TouchEvent | React.MouseEvent) => {
    if (editing) {
      e.preventDefault();
      e.stopPropagation();
      onDragStart(deco.id, e);
    }
  };

  const base = `widget-deco ${editing ? 'widget-editing' : ''}`;

  const posStyle = {
    left: `${deco.x}%`,
    top: `${deco.y}%`,
    transform: `rotate(${deco.rotation}deg) scale(${deco.flipX ? -scale : scale}, ${deco.flipY ? -scale : scale})`,
    zIndex: editing ? 20 : 10,
  };

  const editControls = editing && (
    <div className="absolute -bottom-7 left-1/2 -translate-x-1/2 flex items-center gap-0.5 bg-white/90 dark:bg-[#2a2825]/90 rounded-lg shadow-sm px-1 py-0.5 z-30" onClick={(e) => e.stopPropagation()}>
      <button onClick={() => onAdjust(deco.id, 'scale', -0.1)} className="p-0.5 text-brown-light/40 hover:text-accent"><Minus size={8}/></button>
      <button onClick={() => onAdjust(deco.id, 'scale', 0.1)} className="p-0.5 text-brown-light/40 hover:text-accent"><Plus size={8}/></button>
      <button onClick={() => onAdjust(deco.id, 'rotation', 15)} className="p-0.5 text-brown-light/40 hover:text-accent"><RotateCw size={8}/></button>
      <button onClick={() => onAdjust(deco.id, 'flipX', 0)} className="p-0.5 text-brown-light/40 hover:text-accent"><FlipHorizontal size={8}/></button>
      <button onClick={() => onAdjust(deco.id, 'flipY', 0)} className="p-0.5 text-brown-light/40 hover:text-accent"><FlipVertical size={8}/></button>
      <button onClick={() => onRemove(deco.id)} className="p-0.5 text-maple/60 hover:text-maple"><X size={8}/></button>
    </div>
  );

  const imageSlot = (w: number, h: number, rounded = 'rounded-[1px]') => (
    <div className={`${rounded} overflow-hidden bg-gradient-to-br from-accent/30 to-accent-dim/20 flex items-center justify-center`} style={{ width: w, height: h }}>
      {deco.image ? <img decoding="async" src={deco.image} className="w-full h-full object-cover" alt="" /> : <ImagePlus size={10} className="text-accent-dim/40" />}
    </div>
  );

  const fileInput = <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={handleFile} />;

  if (deco.type === 'plain') {
    // 自由贴图：透明底 PNG 原样展示——不裁造型、无边框无底色(object-contain)；没传图时是虚线占位框
    return (
      <div className={base} style={posStyle} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        {deco.image ? (
          <img decoding="async" src={deco.image} className="max-w-none pointer-events-none" style={{ width: 84, height: 'auto' }} alt="" />
        ) : (
          <div className="w-[64px] h-[64px] rounded-lg border-2 border-dashed border-accent/25 dark:border-accent/20 flex flex-col items-center justify-center gap-1 bg-cream/30 dark:bg-white/[0.04]">
            <ImagePlus size={12} className="text-accent-dim/40" />
            <span className="text-[7px] text-accent-dim/40">透明PNG</span>
          </div>
        )}
        {editControls}
        {fileInput}
      </div>
    );
  }

  if (deco.type === 'polaroid') {
    return (
      <div className={base} style={posStyle} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <div className="bg-[#e8e0d6] dark:bg-[#3a3228] p-1 pb-3 rounded-[2px]" style={{ width: 52 }}>
          {imageSlot(44, 36)}
        </div>
        {editControls}
        {fileInput}
      </div>
    );
  }

  if (deco.type === 'stamp') {
    return (
      <div className={base} style={{ ...posStyle, width: 38, height: 44 }} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <div className="w-full h-full border-2 border-dashed border-accent/20 dark:border-accent/15 rounded-[2px] p-0.5 flex items-center justify-center overflow-hidden bg-cream/50 dark:bg-[#2a2420]/50">
          {deco.image ? <img decoding="async" src={deco.image} className="w-full h-full object-cover rounded-[1px]" alt="" /> : <div className="text-[6px] text-accent-dim/30 text-center font-mono tracking-wider">STAMP</div>}
        </div>
        {editControls}
        {fileInput}
      </div>
    );
  }

  if (deco.type === 'filmstrip') {
    return (
      <div className={base} style={{ ...posStyle, width: 36 }} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <div className="bg-[#1a1714] dark:bg-[#0a0908] rounded-[1px] p-[2px]">
          <div className="flex gap-[1px] mb-[2px]">{[...Array(5)].map((_, i) => <div key={i} className="w-[5px] h-[3px] bg-[#2a2420] rounded-[0.5px]" />)}</div>
          <div className="w-full h-[28px] rounded-[0.5px] overflow-hidden bg-accent-dim/20 flex items-center justify-center">
            {deco.image ? <img decoding="async" src={deco.image} className="w-full h-full object-cover" alt="" /> : <ImagePlus size={10} className="text-accent-dim/30" />}
          </div>
          <div className="flex gap-[1px] mt-[2px]">{[...Array(5)].map((_, i) => <div key={i} className="w-[5px] h-[3px] bg-[#2a2420] rounded-[0.5px]" />)}</div>
        </div>
        {editControls}
        {fileInput}
      </div>
    );
  }

  if (deco.type === 'postcard') {
    return (
      <div className={base} style={{ ...posStyle, width: 56, height: 36 }} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <div className="w-full h-full bg-[#f0e8dc] dark:bg-[#3a3228] rounded-[2px] border border-accent/10 p-[2px] flex overflow-hidden">
          <div className="flex-1 overflow-hidden">
            {deco.image ? <img decoding="async" src={deco.image} className="w-full h-full object-cover rounded-[1px]" alt="" /> : <div className="w-full h-full bg-accent/5 flex items-center justify-center"><ImagePlus size={10} className="text-accent-dim/30" /></div>}
          </div>
          <div className="w-[18px] flex flex-col items-center justify-start pt-1 border-l border-dashed border-accent/10">
            <div className="w-[10px] h-[10px] border border-accent/15 rounded-[1px]" />
          </div>
        </div>
        {editControls}
        {fileInput}
      </div>
    );
  }

  if (deco.type === 'circle') {
    return (
      <div className={base} style={posStyle} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <div className="w-11 h-11 rounded-full border border-accent/15 bg-lavender-light/20 dark:bg-lavender/10 overflow-hidden flex items-center justify-center">
          {deco.image ? <img decoding="async" src={deco.image} className="w-full h-full object-cover" alt="" /> : <div className="w-2 h-2 rounded-full bg-accent/15" />}
        </div>
        {editControls}
        {fileInput}
      </div>
    );
  }

  if (deco.type === 'square') {
    return (
      <div className={base} style={posStyle} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <div className="w-10 h-10 rounded-[3px] border border-peach/25 bg-peach/10 dark:bg-peach/6 overflow-hidden flex items-center justify-center">
          {deco.image ? <img decoding="async" src={deco.image} className="w-full h-full object-cover" alt="" /> : <div className="w-2 h-2 rounded-[1px] bg-peach/20" />}
        </div>
        {editControls}
        {fileInput}
      </div>
    );
  }

  if (deco.type === 'diamond') {
    return (
      <div className={base} style={posStyle} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <svg width="40" height="40" viewBox="0 0 40 40" className="drop-shadow-sm">
          <defs><clipPath id={`dia-${deco.id}`}><polygon points="20,2 38,20 20,38 2,20" /></clipPath></defs>
          <polygon points="20,2 38,20 20,38 2,20" fill="rgba(191,160,92,0.12)" stroke="rgba(191,160,92,0.25)" strokeWidth="0.5"/>
          {deco.image && <image href={deco.image} x="2" y="2" width="36" height="36" clipPath={`url(#dia-${deco.id})`} preserveAspectRatio="xMidYMid slice"/>}
        </svg>
        {editControls}
        {fileInput}
      </div>
    );
  }

  if (deco.type === 'fourstar') {
    return (
      <div className={base} style={posStyle} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <svg width="36" height="36" viewBox="0 0 36 36">
          <defs><clipPath id={`fs-${deco.id}`}><path d="M18 2 C18.5 13 13 18.5 2 18 C13 18.5 18.5 23 18 34 C18 23 23 18.5 34 18 C23 18 18 13 18 2Z"/></clipPath></defs>
          <path d="M18 2 C18.5 13 13 18.5 2 18 C13 18.5 18.5 23 18 34 C18 23 23 18.5 34 18 C23 18 18 13 18 2Z" fill="rgba(196,168,130,0.15)" stroke="rgba(196,168,130,0.3)" strokeWidth="0.5"/>
          {deco.image && <image href={deco.image} x="2" y="2" width="32" height="32" clipPath={`url(#fs-${deco.id})`} preserveAspectRatio="xMidYMid slice"/>}
          {!deco.image && <foreignObject x="10" y="10" width="16" height="16"><ImagePlus size={10} className="text-accent-dim/30 mt-1 ml-1" /></foreignObject>}
        </svg>
        {editControls}
        {fileInput}
      </div>
    );
  }

  if (deco.type === 'octagram') {
    return (
      <div className={base} style={posStyle} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <svg width="38" height="38" viewBox="0 0 38 38">
          <defs><clipPath id={`oct-${deco.id}`}><polygon points="19,1 23,13 35,8 27,19 35,30 23,25 19,37 15,25 3,30 11,19 3,8 15,13"/></clipPath></defs>
          <polygon points="19,1 23,13 35,8 27,19 35,30 23,25 19,37 15,25 3,30 11,19 3,8 15,13" fill="rgba(165,153,184,0.12)" stroke="rgba(165,153,184,0.3)" strokeWidth="0.5"/>
          {deco.image && <image href={deco.image} x="3" y="1" width="32" height="36" clipPath={`url(#oct-${deco.id})`} preserveAspectRatio="xMidYMid slice"/>}
          {!deco.image && <circle cx="19" cy="19" r="7" fill="rgba(165,153,184,0.06)" stroke="rgba(165,153,184,0.15)" strokeWidth="0.3"/>}
        </svg>
        {editControls}
        {fileInput}
      </div>
    );
  }

  if (deco.type === 'hexagram') {
    return (
      <div className={base} style={posStyle} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <svg width="36" height="36" viewBox="0 0 36 36">
          <defs><clipPath id={`hex-${deco.id}`}><polygon points="18,2 24,12 34,12 27,20 30,32 18,26 6,32 9,20 2,12 12,12"/></clipPath></defs>
          <polygon points="18,2 24,12 34,12 27,20 30,32 18,26 6,32 9,20 2,12 12,12" fill="rgba(191,133,104,0.1)" stroke="rgba(191,133,104,0.25)" strokeWidth="0.5"/>
          {deco.image && <image href={deco.image} x="2" y="2" width="32" height="32" clipPath={`url(#hex-${deco.id})`} preserveAspectRatio="xMidYMid slice"/>}
          {!deco.image && <foreignObject x="10" y="10" width="16" height="16"><ImagePlus size={10} className="text-accent-dim/30 mt-1 ml-1" /></foreignObject>}
        </svg>
        {editControls}
        {fileInput}
      </div>
    );
  }

  if (deco.type === 'pocketwatch') {
    return (
      <div className={base} style={posStyle} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <svg width="32" height="40" viewBox="0 0 32 40">
          <defs><clipPath id={`pw-${deco.id}`}><circle cx="16" cy="23" r="13"/></clipPath></defs>
          <line x1="16" y1="0" x2="16" y2="7" stroke="rgba(176,112,64,0.4)" strokeWidth="0.6"/>
          <circle cx="16" cy="5" r="2" fill="none" stroke="rgba(176,112,64,0.3)" strokeWidth="0.4"/>
          <circle cx="16" cy="23" r="13" fill="rgba(176,112,64,0.08)" stroke="rgba(176,112,64,0.25)" strokeWidth="0.5"/>
          {deco.image && <image href={deco.image} x="3" y="10" width="26" height="26" clipPath={`url(#pw-${deco.id})`} preserveAspectRatio="xMidYMid slice"/>}
          {!deco.image && <>
            <circle cx="16" cy="23" r="10" fill="none" stroke="rgba(176,112,64,0.15)" strokeWidth="0.3"/>
            <line x1="16" y1="23" x2="16" y2="16" stroke="rgba(176,112,64,0.3)" strokeWidth="0.4"/>
            <line x1="16" y1="23" x2="22" y2="23" stroke="rgba(176,112,64,0.25)" strokeWidth="0.3"/>
            <circle cx="16" cy="23" r="0.8" fill="rgba(176,112,64,0.3)"/>
          </>}
        </svg>
        {editControls}
        {fileInput}
      </div>
    );
  }

  if (deco.type === 'memo') {
    return (
      <div className={base} style={posStyle} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <div className="w-11 h-12 bg-[#faf3e0] dark:bg-[#3a3428] rounded-[2px] border border-[#e8dcc8]/40 dark:border-accent/10 p-1.5 shadow-sm overflow-hidden relative">
          {deco.image ? (
            <img decoding="async" src={deco.image} className="absolute inset-0 w-full h-full object-cover" alt="" />
          ) : (
            <>
              <div className="w-full h-[2px] bg-accent/8 mb-1.5" />
              <div className="w-3/4 h-[2px] bg-accent/6 mb-1.5" />
              <div className="w-full h-[2px] bg-accent/8 mb-1.5" />
              <div className="w-1/2 h-[2px] bg-accent/6" />
            </>
          )}
        </div>
        {editControls}
        {fileInput}
      </div>
    );
  }

  if (deco.type === 'vinyl') {
    return (
      <div className={base} style={posStyle} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <svg width="40" height="40" viewBox="0 0 40 40">
          <defs><clipPath id={`vin-${deco.id}`}><circle cx="20" cy="20" r="18"/></clipPath></defs>
          <circle cx="20" cy="20" r="18" fill="rgba(26,23,20,0.85)" stroke="rgba(100,90,80,0.3)" strokeWidth="0.5"/>
          <circle cx="20" cy="20" r="14" fill="none" stroke="rgba(80,70,60,0.2)" strokeWidth="0.3"/>
          <circle cx="20" cy="20" r="10" fill="none" stroke="rgba(80,70,60,0.15)" strokeWidth="0.3"/>
          <circle cx="20" cy="20" r="6" fill="rgba(196,168,130,0.15)" stroke="rgba(196,168,130,0.3)" strokeWidth="0.4"/>
          <circle cx="20" cy="20" r="2" fill="rgba(196,168,130,0.3)"/>
          {deco.image && <image href={deco.image} x="2" y="2" width="36" height="36" clipPath={`url(#vin-${deco.id})`} preserveAspectRatio="xMidYMid slice" opacity="0.7"/>}
        </svg>
        {editControls}
        {fileInput}
      </div>
    );
  }

  if (deco.type === 'musicbox') {
    return (
      <div className={base} style={posStyle} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <div className="w-[48px] h-[32px] bg-[#e8dcc8] dark:bg-[#3a3228] rounded-[3px] border border-accent/15 relative overflow-hidden">
          {deco.image ? (
            <img decoding="async" src={deco.image} className="w-full h-full object-cover" alt="" />
          ) : (
            <>
              <div className="absolute top-1 left-1.5 flex gap-[2px]">
                {[...Array(4)].map((_, i) => <div key={i} className="w-[2px] h-3 bg-accent/15 rounded-full" style={{ height: `${8 + Math.sin(i * 1.2) * 4}px` }} />)}
              </div>
              <div className="absolute bottom-1 right-1.5">
                <svg width="12" height="12" viewBox="0 0 12 12"><path d="M2 10V3l8-2v7" fill="none" stroke="rgba(196,168,130,0.3)" strokeWidth="0.5"/><circle cx="2" cy="10" r="1.5" fill="rgba(196,168,130,0.15)"/><circle cx="10" cy="8" r="1.5" fill="rgba(196,168,130,0.15)"/></svg>
              </div>
            </>
          )}
        </div>
        {editControls}
        {fileInput}
      </div>
    );
  }

  if (deco.type === 'heart') {
    return (
      <div className={base} style={posStyle} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <svg width="36" height="34" viewBox="0 0 36 34">
          <defs><clipPath id={`ht-${deco.id}`}><path d="M18 30 C8 22 1 16 1 9 A7 7 0 0 1 18 7 A7 7 0 0 1 35 9 C35 16 28 22 18 30Z"/></clipPath></defs>
          <path d="M18 30 C8 22 1 16 1 9 A7 7 0 0 1 18 7 A7 7 0 0 1 35 9 C35 16 28 22 18 30Z" fill="rgba(191,133,104,0.12)" stroke="rgba(191,133,104,0.3)" strokeWidth="0.5"/>
          {deco.image && <image href={deco.image} x="1" y="1" width="34" height="32" clipPath={`url(#ht-${deco.id})`} preserveAspectRatio="xMidYMid slice"/>}
          {!deco.image && <foreignObject x="10" y="8" width="16" height="16"><ImagePlus size={10} className="text-rose-warm/30 mt-1 ml-1" /></foreignObject>}
        </svg>
        {editControls}
        {fileInput}
      </div>
    );
  }

  if (deco.type === 'butterfly') {
    return (
      <div className={base} style={posStyle} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <svg width="40" height="32" viewBox="0 0 40 32">
          <defs><clipPath id={`bf-${deco.id}`}><path d="M20 16 C14 6 2 0 2 10 C2 18 14 20 20 16 M20 16 C26 6 38 0 38 10 C38 18 26 20 20 16 M20 16 C16 22 12 30 16 30 C20 30 20 20 20 16 M20 16 C24 22 28 30 24 30 C20 30 20 20 20 16"/></clipPath></defs>
          <path d="M20 16 C14 6 2 0 2 10 C2 18 14 20 20 16" fill="rgba(165,153,184,0.15)" stroke="rgba(165,153,184,0.3)" strokeWidth="0.5"/>
          <path d="M20 16 C26 6 38 0 38 10 C38 18 26 20 20 16" fill="rgba(165,153,184,0.15)" stroke="rgba(165,153,184,0.3)" strokeWidth="0.5"/>
          <path d="M20 16 C16 22 12 30 16 30 C20 30 20 20 20 16" fill="rgba(165,153,184,0.1)" stroke="rgba(165,153,184,0.25)" strokeWidth="0.4"/>
          <path d="M20 16 C24 22 28 30 24 30 C20 30 20 20 20 16" fill="rgba(165,153,184,0.1)" stroke="rgba(165,153,184,0.25)" strokeWidth="0.4"/>
          <line x1="19" y1="8" x2="17" y2="2" stroke="rgba(165,153,184,0.3)" strokeWidth="0.3"/>
          <line x1="21" y1="8" x2="23" y2="2" stroke="rgba(165,153,184,0.3)" strokeWidth="0.3"/>
          {deco.image && <image href={deco.image} x="2" y="0" width="36" height="32" clipPath={`url(#bf-${deco.id})`} preserveAspectRatio="xMidYMid slice"/>}
        </svg>
        {editControls}
        {fileInput}
      </div>
    );
  }

  // ── 新增 ⑱ 信封：米色封身 + 翻盖折线 + 小蜡封点，图裁进封身 ──
  if (deco.type === 'envelope') {
    return (
      <div className={base} style={posStyle} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <svg width="52" height="36" viewBox="0 0 52 36">
          <defs><clipPath id={`env-${deco.id}`}><rect x="1" y="1" width="50" height="34" rx="3"/></clipPath></defs>
          <rect x="1" y="1" width="50" height="34" rx="3" fill="rgba(240,232,220,0.92)" stroke="rgba(196,168,130,0.35)" strokeWidth="0.6"/>
          {deco.image && <image href={deco.image} x="1" y="1" width="50" height="34" clipPath={`url(#env-${deco.id})`} preserveAspectRatio="xMidYMid slice" opacity="0.9"/>}
          {/* 翻盖折线（压在图上，保持信封感） */}
          <path d="M1 3 L26 20 L51 3" fill="none" stroke="rgba(176,140,96,0.45)" strokeWidth="0.7" clipPath={`url(#env-${deco.id})`}/>
          <path d="M1 34 L19 19 M51 34 L33 19" fill="none" stroke="rgba(176,140,96,0.28)" strokeWidth="0.5" clipPath={`url(#env-${deco.id})`}/>
          <circle cx="26" cy="20" r="3" fill="rgba(191,133,104,0.55)" stroke="rgba(150,95,70,0.4)" strokeWidth="0.5"/>
        </svg>
        {editControls}
        {fileInput}
      </div>
    );
  }

  // ── 新增 ⑲ 拍立得相机：方机身 + 彩虹小条 + 大镜头（图裁进镜头）+ 出片口 ──
  if (deco.type === 'camera') {
    return (
      <div className={base} style={posStyle} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <svg width="48" height="42" viewBox="0 0 48 42">
          <defs><clipPath id={`cam-${deco.id}`}><circle cx="24" cy="19" r="9.5"/></clipPath></defs>
          <rect x="2" y="4" width="44" height="30" rx="5" fill="rgba(238,230,218,0.95)" stroke="rgba(160,140,115,0.4)" strokeWidth="0.6"/>
          <rect x="2" y="12" width="44" height="2.2" fill="rgba(200,164,112,0.4)"/>
          <rect x="2" y="14.2" width="44" height="1.4" fill="rgba(140,200,176,0.35)"/>
          <rect x="2" y="15.6" width="44" height="1.4" fill="rgba(144,184,216,0.35)"/>
          <circle cx="24" cy="19" r="11" fill="rgba(60,52,44,0.9)" stroke="rgba(255,255,255,0.4)" strokeWidth="0.8"/>
          {deco.image
            ? <image href={deco.image} x="14.5" y="9.5" width="19" height="19" clipPath={`url(#cam-${deco.id})`} preserveAspectRatio="xMidYMid slice"/>
            : <>
                <circle cx="24" cy="19" r="6.5" fill="rgba(30,26,22,0.9)"/>
                <circle cx="21.5" cy="16.5" r="1.8" fill="rgba(255,255,255,0.35)"/>
              </>}
          <rect x="37" y="7" width="6" height="4" rx="1" fill="rgba(255,250,240,0.8)" stroke="rgba(160,140,115,0.35)" strokeWidth="0.4"/>
          <circle cx="8.5" cy="9" r="2" fill="rgba(191,133,104,0.5)"/>
          {/* 出片口 + 探出的小相纸 */}
          <rect x="10" y="33" width="28" height="2.4" rx="1.2" fill="rgba(90,76,62,0.5)"/>
          <rect x="14" y="35" width="20" height="6" rx="1" fill="#fdfaf4" stroke="rgba(160,140,115,0.35)" strokeWidth="0.4"/>
        </svg>
        {editControls}
        {fileInput}
      </div>
    );
  }

  // ── 新增 ⑳ 月亮：弯月牙 + 小星星，图裁进月牙 ──
  if (deco.type === 'moon') {
    return (
      <div className={base} style={posStyle} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <svg width="38" height="38" viewBox="0 0 38 38">
          <defs><clipPath id={`mo-${deco.id}`}><path d="M27 3 A16 16 0 1 0 35 21 A12.5 12.5 0 0 1 27 3Z"/></clipPath></defs>
          <path d="M27 3 A16 16 0 1 0 35 21 A12.5 12.5 0 0 1 27 3Z" fill="rgba(212,184,150,0.28)" stroke="rgba(197,162,78,0.45)" strokeWidth="0.6"/>
          {deco.image && <image href={deco.image} x="0" y="0" width="38" height="38" clipPath={`url(#mo-${deco.id})`} preserveAspectRatio="xMidYMid slice"/>}
          {!deco.image && <>
            <circle cx="13" cy="14" r="1.6" fill="rgba(197,162,78,0.2)"/>
            <circle cx="17" cy="24" r="2.2" fill="rgba(197,162,78,0.15)"/>
          </>}
          <path d="M32 28 L32.8 30.2 L35 31 L32.8 31.8 L32 34 L31.2 31.8 L29 31 L31.2 30.2Z" fill="rgba(197,162,78,0.5)"/>
        </svg>
        {editControls}
        {fileInput}
      </div>
    );
  }

  // ── 新增 ㉑ 咖啡杯：杯身（图裁进杯身）+ 把手 + 碟子 + 袅袅热气 ──
  if (deco.type === 'coffee') {
    return (
      <div className={base} style={posStyle} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <svg width="44" height="44" viewBox="0 0 44 44">
          <defs><clipPath id={`cof-${deco.id}`}><path d="M8 16 H30 V26 A8 8 0 0 1 22 34 H16 A8 8 0 0 1 8 26Z"/></clipPath></defs>
          {/* 热气 */}
          <path d="M15 4 C13.5 6.5 16.5 8 15 11 M23 3 C21.5 5.5 24.5 7 23 10" fill="none" stroke="rgba(160,140,115,0.4)" strokeWidth="0.8" strokeLinecap="round"/>
          {/* 杯身 */}
          <path d="M8 16 H30 V26 A8 8 0 0 1 22 34 H16 A8 8 0 0 1 8 26Z" fill="rgba(250,243,228,0.95)" stroke="rgba(160,140,115,0.45)" strokeWidth="0.7"/>
          {deco.image
            ? <image href={deco.image} x="8" y="16" width="22" height="18" clipPath={`url(#cof-${deco.id})`} preserveAspectRatio="xMidYMid slice"/>
            : <ellipse cx="19" cy="19" rx="9" ry="2.2" fill="rgba(120,84,58,0.55)"/>}
          {/* 把手 */}
          <path d="M30 19 C36 19 36 27 30 27" fill="none" stroke="rgba(160,140,115,0.5)" strokeWidth="1.6"/>
          {/* 碟子 */}
          <ellipse cx="19" cy="36.5" rx="15" ry="3" fill="rgba(238,228,212,0.8)" stroke="rgba(160,140,115,0.35)" strokeWidth="0.5"/>
        </svg>
        {editControls}
        {fileInput}
      </div>
    );
  }

  // ── 新增 ㉒ 票根：两侧半圆缺口 + 打孔虚线分票，左联裁图、右联 ADMIT ONE ──
  if (deco.type === 'ticket') {
    return (
      <div className={base} style={posStyle} onClick={handleClick} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
        <svg width="58" height="30" viewBox="0 0 58 30">
          <defs>
            <clipPath id={`tk-${deco.id}`}><rect x="2" y="2" width="36" height="26" rx="2"/></clipPath>
          </defs>
          <path d="M3 1 H55 A2 2 0 0 1 57 3 V11 A4 4 0 0 0 57 19 V27 A2 2 0 0 1 55 29 H3 A2 2 0 0 1 1 27 V19 A4 4 0 0 0 1 11 V3 A2 2 0 0 1 3 1Z"
            fill="rgba(245,236,220,0.95)" stroke="rgba(191,133,104,0.4)" strokeWidth="0.6"/>
          {deco.image
            ? <image href={deco.image} x="2" y="2" width="36" height="26" clipPath={`url(#tk-${deco.id})`} preserveAspectRatio="xMidYMid slice" opacity="0.92"/>
            : <>
                <circle cx="20" cy="15" r="6" fill="none" stroke="rgba(191,133,104,0.3)" strokeWidth="0.5"/>
                <path d="M20 11 L21 14 L24 14 L21.6 16 L22.5 19 L20 17.2 L17.5 19 L18.4 16 L16 14 L19 14Z" fill="rgba(191,133,104,0.35)"/>
              </>}
          <line x1="41" y1="3" x2="41" y2="27" stroke="rgba(191,133,104,0.45)" strokeWidth="0.7" strokeDasharray="2 2"/>
          <text x="49" y="16" fontSize="4.2" fill="rgba(150,110,80,0.7)" fontFamily="monospace" textAnchor="middle" transform="rotate(90 49 15)" letterSpacing="0.6">ADMIT·1</text>
        </svg>
        {editControls}
        {fileInput}
      </div>
    );
  }

  // tape (default)
  return (
    <div className={`absolute ${editing ? 'widget-editing' : ''}`} style={posStyle} onTouchStart={handleInteraction} onMouseDown={handleInteraction}>
      <div className="w-10 h-3 bg-accent/8 dark:bg-accent/5 rounded-[1px]" />
      {editControls}
    </div>
  );
}

// ══ 贴纸层状态钩子：一页一个 storageKey，各自独立（拖/缩放/旋转/镜像/传图/增删全在这）══
const stripImages = (list: WidgetDeco[]) => list.map(({ image: _image, ...rest }) => rest);

export function useDecoLayer(storageKey: string, defaults: WidgetDeco[] = []) {
  const [decos, setDecos] = useState<WidgetDeco[]>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) return JSON.parse(saved);
    } catch {}
    return defaults;
  });
  const [editing, setEditing] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  // 二五九批·空间页探子：①setItem裸奔——贴纸原图base64能把localStorage撑爆，抛异常直接炸事件处理器，
  // 还会连坐排版persistTiles写失败；包try/catch+广播存储满横幅。②闭包旧decos跨异步FileReader会盖掉
  // 期间的其他改动；ref镜像永远拿最新。③传图先缩到512px——以前存原图dataURL(几MB一张)是配额头号杀手。
  // 七五〇批：含图完整列表的真相源搬进 IndexedDB（配额GB级、随 __starlightIdbAll__ 进全量备份）；
  // localStorage 只留剥掉 image 的排版镜像——首帧位置形状照旧同步渲染、图片水合后补上，配额压力归零。
  const decosRef = useRef(decos);
  useEffect(() => { decosRef.current = decos; });
  const editedRef = useRef(false);
  const persistList = useCallback((list: WidgetDeco[]) => {
    try { localStorage.setItem(storageKey, JSON.stringify(stripImages(list))); }
    catch (error) { reportStorageFailure(error, '贴纸排版', { backend: 'localStorage' }); }
    void idbSet(storageKey, list).catch((error) => reportStorageFailure(error, '贴纸图片', { backend: 'indexedDB' }));
  }, [storageKey]);
  const save = (updated: WidgetDeco[]) => {
    editedRef.current = true;
    decosRef.current = updated;
    setDecos(updated);
    persistList(updated);
  };

  // 开页水合：IDB 有完整列表就接管；水合前用户已动手时只按 id 补图不覆盖改动。
  // IDB 还没有该键（老版本升级第一次）→ 把 localStorage 里的旧全量列表迁入 IDB 并改写成镜像。
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const stored = await idbGet<WidgetDeco[]>(storageKey);
        if (!alive) return;
        if (Array.isArray(stored)) {
          if (!editedRef.current) {
            decosRef.current = stored;
            setDecos(stored);
          } else {
            const imgById = new Map<string, string>();
            for (const d of stored) if (d?.id && d.image) imgById.set(d.id, d.image);
            const merged = decosRef.current.map((d) => (d.image || !imgById.has(d.id) ? d : { ...d, image: imgById.get(d.id) }));
            decosRef.current = merged;
            setDecos(merged);
            persistList(merged);
          }
        } else if (localStorage.getItem(storageKey)) {
          await idbSet(storageKey, decosRef.current);
          try { localStorage.setItem(storageKey, JSON.stringify(stripImages(decosRef.current))); }
          catch { /* 镜像写不进就等下次保存重写 */ }
        }
      } catch { /* IDB 不可用：维持 localStorage 兜底行为，不打断页面 */ }
    })();
    return () => { alive = false; };
  }, [storageKey, persistList]);

  const upload = async (id: string, file: File) => {
    try {
      const small = await readImageScaled(file, 512);
      save(decosRef.current.map((d) => (d.id === id ? { ...d, image: small } : d)));
    } catch { /* 读图失败这张就算了 */ }
  };

  const remove = (id: string) => save(decosRef.current.filter((d) => d.id !== id));

  const add = (type: DecoType) => {
    save([...decosRef.current, {
      id: Date.now().toString(),
      type,
      rotation: Math.floor(Math.random() * 16) - 8,
      x: Math.floor(Math.random() * 50) + 20,
      y: Math.floor(Math.random() * 30) + 30,
      scale: 1,
    }]);
  };

  const adjust = (id: string, field: 'scale' | 'rotation' | 'flipX' | 'flipY', delta: number) => {
    save(decosRef.current.map((d) => {
      if (d.id !== id) return d;
      if (field === 'scale') return { ...d, scale: Math.max(0.4, Math.min(2.5, (d.scale || 1) + delta)) };
      if (field === 'flipX') return { ...d, flipX: !d.flipX };
      if (field === 'flipY') return { ...d, flipY: !d.flipY };
      return { ...d, rotation: d.rotation + delta };
    }));
  };

  const startDrag = useCallback((id: string, e: React.TouchEvent | React.MouseEvent) => {
    if (!editing) return;
    editedRef.current = true; // 拖拽不走 save()，也要挡住水合覆盖进行中的排版
    setDraggingId(id);
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    const deco = decos.find((d) => d.id === id);
    if (deco) dragStartRef.current = { startX: clientX, startY: clientY, origX: deco.x, origY: deco.y };
  }, [editing, decos]);

  useEffect(() => {
    if (!draggingId || !editing) return;

    const handleMove = (e: TouchEvent | MouseEvent) => {
      e.preventDefault();
      const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
      const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
      if (!dragStartRef.current || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const dx = ((clientX - dragStartRef.current.startX) / rect.width) * 100;
      const dy = ((clientY - dragStartRef.current.startY) / rect.height) * 100;
      const newX = Math.max(0, Math.min(95, dragStartRef.current.origX + dx));
      const newY = Math.max(0, Math.min(95, dragStartRef.current.origY + dy));
      setDecos((prev) => prev.map((d) => (d.id === draggingId ? { ...d, x: newX, y: newY } : d)));
    };

    const handleEnd = () => {
      setDraggingId(null);
      dragStartRef.current = null;
      setDecos((prev) => { decosRef.current = prev; persistList(prev); return prev; });
    };

    window.addEventListener('touchmove', handleMove, { passive: false });
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('touchend', handleEnd);
    window.addEventListener('mouseup', handleEnd);
    return () => {
      window.removeEventListener('touchmove', handleMove);
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('touchend', handleEnd);
      window.removeEventListener('mouseup', handleEnd);
    };
  }, [draggingId, editing, persistList]);

  const persist = () => persistList(decosRef.current);

  return { decos, editing, setEditing, draggingId, containerRef, upload, remove, add, adjust, startDrag, persist };
}

// ══ 贴纸渲染层：塞进页面滚动容器（容器需 relative 且把 layer.containerRef 绑上）══
export function DecoLayer({ layer }: { layer: ReturnType<typeof useDecoLayer> }) {
  return (
    <>
      {layer.decos.map((deco) => (
        <WidgetDecoration
          key={deco.id}
          deco={deco}
          onUpload={layer.upload}
          onRemove={layer.remove}
          onAdjust={layer.adjust}
          editing={layer.editing}
          onDragStart={layer.startDrag}
        />
      ))}
    </>
  );
}
