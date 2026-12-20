import { memo } from 'react';
import type { CSSProperties } from 'react';

// 八〇〇批·环境动效层：Fall种子飘散 + 柔光光斑（「不交互也存在」的动态美学）。
// 一三三〇批增补：一枚极淡软四芒星「转子」缓慢自转——给环境层补上「旋转」这族动效词汇。
// 软策略纯装饰：pointer-events-none、aria-hidden、全部 transform/opacity 合成器动画不触发布局，
// 元素数封顶（种子5颗+光斑2颗+转子1枚）；聊天页不挂载；「动态效果」关闭时整层不挂载（真省性能），
// 系统「减少动态效果」时由 index.css / motion.css 的 motion-off 总闸与 @media 兜底隐藏。

/** Fall种子线稿（伞毛+细茎），供环境层与漫游卡微景共用一份形状。 */
export function SeedGlyph({ className = '', style, size }: { className?: string; style?: CSSProperties; size: number }) {
  return (
    <svg
      className={className}
      style={{ width: size, height: size, ...style }}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="0.9"
      strokeLinecap="round"
    >
      {/* 伞毛：从种柄顶端向外放射 */}
      <path d="M12 10 L12 2.6 M12 10 L6.4 4.4 M12 10 L17.6 4.4 M12 10 L3.8 8.2 M12 10 L20.2 8.2 M12 10 L8.2 2.9 M12 10 L15.8 2.9" opacity="0.8" />
      {/* 细茎与末端小籽 */}
      <path d="M12 10 L12 19" />
      <path d="M12 19 L10.9 21.4 M12 19 L13.1 21.4" opacity="0.9" />
    </svg>
  );
}

/** 单颗环境种子：随 float-seed 关键帧缓慢飘升消散。 */
function Seed({ size, left, top, dur, delay }: { size: number; left: string; top: string; dur: number; delay: number }) {
  return (
    <SeedGlyph
      className="starlight-seed"
      style={{ left, top, animationDuration: `${dur}s`, animationDelay: `${delay}s` }}
      size={size}
    />
  );
}

export const AmbientMotionLayer = memo(function AmbientMotionLayer() {
  return (
    <div className="ambient-motion-layer fixed inset-0 overflow-hidden pointer-events-none z-0" aria-hidden="true">
      {/* 柔光光斑 ×2：大而虚、极慢漂移；昼夜各自的漂移关键帧由 CSS(.dark .glow-orb)自动切换 */}
      <div className="glow-orb" style={{ left: '4%', top: '10%' }} />
      <div className="glow-orb glow-orb-lav" style={{ right: '6%', bottom: '20%', width: 118, height: 118, animationDelay: '-8s' }} />
      {/* 一三三〇批·环境转子 ×1：软四芒星 45 秒一圈缓慢自转（rotor-spin，见 motion.css） */}
      <svg className="ambient-rotor" style={{ right: '9%', top: '15%' }} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 2 C12.9 8.1, 15.9 11.1, 22 12 C15.9 12.9, 12.9 15.9, 12 22 C11.1 15.9, 8.1 12.9, 2 12 C8.1 11.1, 11.1 8.1, 12 2 Z" />
      </svg>
      {/* Fall种子 ×5：负延迟错开相位，起止透明度都是0，任何时刻只有零星几颗淡淡飘着 */}
      <Seed size={15} left="12%" top="72%" dur={13} delay={0} />
      <Seed size={11} left="30%" top="86%" dur={17} delay={-6} />
      <Seed size={13} left="55%" top="78%" dur={15} delay={-11} />
      <Seed size={10} left="72%" top="88%" dur={19} delay={-3} />
      <Seed size={14} left="86%" top="70%" dur={16} delay={-14} />
    </div>
  );
});
