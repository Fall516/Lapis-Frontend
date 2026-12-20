// ── 锁屏密码设置卡（二五七批；二六一批：弹窗portal到body防被父级裁切，关锁不再验密码——人已解锁在App里）──
// 改密码仍要先输当前密码（弹窗=统一边框半透明模糊卡，禁用原生prompt——UI规矩）。
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Lock } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { PinPad, PinDots } from './LockScreen';
import { OverlayCloseButton } from './OverlayCloseButton';

type Step = null | 'verify-change' | 'new' | 'confirm';

export function PinLockCard() {
  const pinLockEnabled = useAppStore((s) => s.pinLockEnabled);
  const pinLockCode = useAppStore((s) => s.pinLockCode) || '000000';
  const setPinLockEnabled = useAppStore((s) => s.setPinLockEnabled);
  const setPinLockCode = useAppStore((s) => s.setPinLockCode);
  const [step, setStep] = useState<Step>(null);
  const [entered, setEntered] = useState('');
  const [draft, setDraft] = useState(''); // 改密码流程里"新密码"的暂存
  const [shake, setShake] = useState(false);
  const [note, setNote] = useState('');

  const close = () => { setStep(null); setEntered(''); setDraft(''); setNote(''); };
  const wrong = () => { setShake(true); setTimeout(() => setShake(false), 500); setEntered(''); };

  const onKey = (d: string) => {
    const max = step === 'new' || step === 'confirm' ? 8 : pinLockCode.length;
    const next = (entered + d).slice(0, max);
    setEntered(next);
    // 验当前密码：输满自动校验
    if (step === 'verify-change' && next.length === pinLockCode.length) {
      if (next === pinLockCode) { setEntered(''); setNote(''); setStep('new'); }
      else wrong();
      return;
    }
    // 确认新密码：输到和新密码等长自动比对
    if (step === 'confirm' && next.length === draft.length) {
      if (next === draft) { setPinLockCode(draft); close(); }
      else { wrong(); setNote('两次输入不一样，再输一遍新密码'); setDraft(''); setStep('new'); }
    }
  };

  const stepTitle = step === 'verify-change' ? '先输入当前密码'
    : step === 'new' ? '设置新密码（4-8位）'
    : step === 'confirm' ? '再输一遍新密码' : '';
  const dotsTotal = step === 'new' ? Math.max(4, Math.min(8, entered.length + 1))
    : step === 'confirm' ? draft.length : pinLockCode.length;

  return (
    <div className="space-y-2 px-1 pt-1">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <Lock size={14} className="text-accent/50 shrink-0" />
          <div className="min-w-0">
            <span className="text-[12px] text-brown">进App要密码</span>
            <div className="text-[9px] text-brown-light/30 leading-tight">开着时冷启动必锁；切后台超过1分钟回来再锁</div>
          </div>
        </div>
        <button
          aria-label={pinLockEnabled ? '关闭锁屏' : '开启锁屏'}
          onClick={() => setPinLockEnabled(!pinLockEnabled)}
          className={`w-10 h-6 rounded-full relative transition-colors shrink-0 ${pinLockEnabled ? 'bg-accent' : 'bg-cream-dark'}`}
        >
          <div className={`w-4 h-4 rounded-full toggle-thumb shadow-sm absolute top-1 transition-transform ${pinLockEnabled ? 'translate-x-5' : 'translate-x-1'}`} />
        </button>
      </div>
      <button
        onClick={() => { setStep('verify-change'); setEntered(''); }}
        className="w-full py-2 rounded-xl border border-accent/15 text-[11px] text-brown-light/60 active:scale-[0.98] transition"
      >
        修改密码
      </button>
      {pinLockCode === '000000' && (
        <div className="text-[9px] text-brown-light/35">还在用初始密码（000000）——建议改成只有你知道的。</div>
      )}

      {step && createPortal(
        <div className="fixed inset-0 z-[9980] flex items-center justify-center pgy-overlay" onClick={close}>
          <div
            className="relative mx-8 p-6 pt-14 max-w-xs w-full modal-sheet backdrop-blur-xl rounded-2xl border modal-line flex flex-col items-center gap-6 animate-fade-in"
            onClick={(e) => e.stopPropagation()}
          >
            <OverlayCloseButton onClose={close} label="关闭密码弹窗" />
            <div className="font-serif font-light text-[15px] tracking-wide text-brown dark:text-[#e8e2d8]">{stepTitle}</div>
            {note && <div className="text-[10px] text-rose-warm/85 -mt-3">{note}</div>}
            <PinDots total={dotsTotal} filled={entered.length} shake={shake} />
            <PinPad onKey={onKey} onDelete={() => setEntered((c) => c.slice(0, -1))} />
            <div className="flex items-center gap-3 w-full">
              <button onClick={close} className="flex-1 py-2 rounded-xl bg-cream-dark/40 dark:bg-white/[0.07] text-brown dark:text-[#e8e2d8] text-[12px]">取消</button>
              {step === 'new' && (
                <button
                  disabled={entered.length < 4}
                  onClick={() => { setDraft(entered); setEntered(''); setNote(''); setStep('confirm'); }}
                  className="flex-1 py-2 rounded-xl bg-accent text-white text-[12px] disabled:opacity-40"
                >
                  下一步
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
