import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Boxes, Gamepad2, Sprout } from 'lucide-react';
import type { Role } from '../../stores/appStore';
import { OverlayCloseButton } from '../OverlayCloseButton';
import { MinecraftCompanionDialog } from './MinecraftCompanionDialog';
import { StardewCompanionDialog } from './StardewCompanionDialog';

export type CompanionGame = 'minecraft' | 'stardew';

export function GameCompanionDialog({ role, onClose, initialGame = 'minecraft' }: {
  role: Role;
  onClose: () => void;
  initialGame?: CompanionGame;
}) {
  const [game, setGame] = useState<CompanionGame>(initialGame);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="fixed inset-0 z-[72] flex items-center justify-center p-3 pgy-overlay" onClick={onClose}>
      <div
        className="relative max-h-[90vh] w-[min(94vw,390px)] overflow-y-auto rounded-2xl border modal-line modal-sheet p-4 pt-12 shadow-xl"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`${role.name}的游戏陪伴设置`}
      >
        <OverlayCloseButton onClose={onClose} className="right-3 top-2" label="关闭游戏陪伴设置" />
        <div className="flex items-start gap-2.5">
          <Boxes size={17} className="mt-0.5 shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-medium text-brown">游戏陪伴设置</div>
            <div className="mt-0.5 text-[10px] leading-relaxed text-brown-light/50">
              先选择「{role.name}」要进入的游戏，再调整该游戏自己的陪伴设置；两个游戏继续共用同一角色和同一份记忆。
            </div>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-cream-dark/15 p-1.5 dark:bg-white/[0.035]" aria-label="选择陪伴游戏">
          {([
            { id: 'minecraft' as const, label: '我的世界', icon: Gamepad2 },
            { id: 'stardew' as const, label: '星露谷物语', icon: Sprout },
          ]).map(({ id, label, icon: Icon }) => {
            const active = game === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => setGame(id)}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] transition-colors ${active ? 'bg-white/80 text-brown shadow-sm dark:bg-white/10' : 'text-brown-light/50'}`}
              >
                <Icon size={13} className={id === 'stardew' ? 'text-emerald-600' : 'text-accent'} />
                {label}
              </button>
            );
          })}
        </div>

        <div className="mt-4 border-t border-cream-dark/12 pt-4 dark:border-white/5">
          {game === 'minecraft'
            ? <MinecraftCompanionDialog role={role} onClose={onClose} embedded />
            : <StardewCompanionDialog role={role} onClose={onClose} embedded />}
        </div>
      </div>
    </div>,
    document.body,
  );
}
