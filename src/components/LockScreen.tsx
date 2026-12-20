import { LinenButton } from '../utils/linenIcons';
// ── 锁屏模式（二五七批·用户0719晚点名）──
// 进App的数字密码锁：苹果风十宫格键盘、日夜跟随主题。纯本机UI锁（与体检页的服务端"设备访问锁"无关）。
// 规则：开着时冷启动必锁；切后台超过60秒回来再锁（快速切走切回不烦人）。
// 密码存在 appStore（pinLockCode，初始000000），设置→数据与隐私→锁屏密码 里开关/修改。
import { useEffect, useRef, useState, useCallback } from 'react';
import { Lock, Delete } from 'lucide-react';
import { useAppStore } from '../stores/appStore';

// 可复用十宫格键盘（锁屏与设置改密码共用同一块，观感一致）
export function PinPad({ onKey, onDelete, disabled }: { onKey: (d: string) => void; onDelete: () => void; disabled?: boolean }) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];
  return (
    <div className="grid grid-cols-3 gap-4 place-items-center select-none">
      {keys.map((k, i) => k === '' ? <div key={i} className="w-[68px] h-[68px]" /> : (
        <button
          key={i}
          disabled={disabled}
          onClick={() => (k === 'del' ? onDelete() : onKey(k))}
          className={`lock-key w-[68px] h-[68px] rounded-full flex items-center justify-center transition
            ${k === 'del'
              ? 'text-brown-light/60 dark:text-[#b8afa2]/70 active:scale-90'
              : 'bg-white/55 dark:bg-white/[0.07] backdrop-blur-md border border-white/60 dark:border-white/10 shadow-sm text-[26px] font-extralight text-brown dark:text-[#e8e2d8] active:bg-white/80 dark:active:bg-white/[0.14]'}
            ${disabled ? 'opacity-40' : ''}`}
        >
          {k === 'del' ? <Delete size={22} /> : k}
        </button>
      ))}
    </div>
  );
}

// 密码点阵：●已输入 ○未输入；错误时整排抖动
export function PinDots({ total, filled, shake }: { total: number; filled: number; shake: boolean }) {
  return (
    <div className={`flex items-center justify-center gap-3 ${shake ? 'pin-shake' : ''}`}>
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={`w-3 h-3 rounded-full border transition-all duration-150 ${i < filled
            ? 'bg-brown dark:bg-[#e8e2d8] border-brown dark:border-[#e8e2d8]'
            : 'bg-transparent border-brown-light/40 dark:border-[#b8afa2]/40'}`}
        />
      ))}
    </div>
  );
}

// 切后台重锁阈值：60秒内快速切走切回不重锁
const RELOCK_AFTER_MS = 60 * 1000;
// 防乱试：连错5次冷却30秒
const MAX_TRIES = 5;
const COOLDOWN_MS = 30 * 1000;

export function LockScreen() {
  const pinLockEnabled = useAppStore((s) => s.pinLockEnabled);
  const pinLockCode = useAppStore((s) => s.pinLockCode) || '000000';
  const launchWater = useAppStore((s) => (s as any).launchWater);
  const motionEffects = useAppStore((s) => s.motionEffects);
  const [locked, setLocked] = useState(() => !!useAppStore.getState().pinLockEnabled);
  const [entered, setEntered] = useState('');
  const enteredRef = useRef(''); // 二五八批·自审P4：判定逻辑走ref，不塞进setState的updater(StrictMode双调会把副作用跑两遍)
  const failsRef = useRef(0);
  const [shake, setShake] = useState(false);
  const [coolUntil, setCoolUntil] = useState(0);
  const [, forceTick] = useState(0); // 冷却倒计时每秒刷新
  const hiddenAtRef = useRef(0);
  const coverRef = useRef(false); // 二五八批·自审P6：这次上锁只是"遮后台快照"——60秒内回来免密自动放行

  const setEnteredBoth = (v: string) => { enteredRef.current = v; setEntered(v); };

  // 开关状态变化：关了锁屏立即放行；开了不立刻锁当前会话（下次启动/切后台超时才锁）
  useEffect(() => { if (!pinLockEnabled) { coverRef.current = false; setLocked(false); } }, [pinLockEnabled]);

  // 二五八批·自审P6：切后台**立即**盖上锁屏——任务切换器截图截到的是锁屏不是聊天内容(隐私)。
  // 60秒内回来且是"遮挡锁"就自动放行(快速切走切回不烦)；超时或冷启动锁必须输密码。
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
        if (useAppStore.getState().pinLockEnabled) {
          setEnteredBoth('');
          setLocked((cur) => { if (!cur) coverRef.current = true; return true; });
        }
        return;
      }
      const quick = hiddenAtRef.current && Date.now() - hiddenAtRef.current <= RELOCK_AFTER_MS;
      if (coverRef.current && quick) setLocked(false); // 只是遮了下快照，人马上回来了
      coverRef.current = false;
      hiddenAtRef.current = 0;
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const cooling = coolUntil > Date.now();
  useEffect(() => {
    if (!cooling) return;
    const t = setInterval(() => forceTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [cooling]);

  const tryKey = useCallback((d: string) => {
    if (coolUntil > Date.now()) return;
    const next = (enteredRef.current + d).slice(0, pinLockCode.length);
    if (next.length < pinLockCode.length) { setEnteredBoth(next); return; }
    if (next === pinLockCode) {
      failsRef.current = 0; coverRef.current = false;
      setEnteredBoth(''); setLocked(false);
      return;
    }
    // 错了：抖一下清空；连错5次冷却30秒
    setEnteredBoth('');
    setShake(true); setTimeout(() => setShake(false), 500);
    failsRef.current += 1;
    if (failsRef.current >= MAX_TRIES) { failsRef.current = 0; setCoolUntil(Date.now() + COOLDOWN_MS); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinLockCode, coolUntil]);

  // 实体键盘也能输（桌面端）
  useEffect(() => {
    if (!locked) return;
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) tryKey(e.key);
      else if (e.key === 'Backspace') setEnteredBoth(enteredRef.current.slice(0, -1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked, tryKey]);

  if (!locked || !pinLockEnabled) return null;
  const coolLeft = Math.max(0, Math.ceil((coolUntil - Date.now()) / 1000));
  const lockTheme = ['mint', 'botanical', 'celestial', 'polar', 'farm', 'linen', 'paper'].includes(launchWater)
    ? launchWater
    : 'paper';

  return (
    <div className={`lock-screen lock-screen--${lockTheme} ${motionEffects ? 'lock-screen--motion' : 'lock-screen--still'} fixed inset-0 z-[9990] flex flex-col items-center justify-center overflow-hidden select-none`}>
      <div className="lock-scene" aria-hidden="true" />
      <div className="lock-aurora lock-aurora-a" aria-hidden="true" />
      <div className="lock-aurora lock-aurora-b" aria-hidden="true" />
      <div className="lock-particles" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /><i /></div>
      <div className="lock-content flex flex-col items-center gap-8 -mt-10 animate-fade-in">
        <div className="flex flex-col items-center gap-4">
          <div className="lock-emblem w-16 h-16 flex items-center justify-center">
            {lockTheme === 'linen' ? <LinenButton className="lock-linen-button" size={54} aria-hidden="true" /> : <svg className="lock-starlight" viewBox="0 0 64 64" fill="none" aria-hidden="true">
              <path d="M31.5 31.5C31.5 42 28.5 50.5 29.5 60" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" />
              <circle cx="32" cy="29" r="3.2" fill="currentColor" />
              <g stroke="currentColor" strokeWidth="1.15" strokeLinecap="round"><path d="m32 29 14-5M32 29l11 9M32 29l3 15M32 29l-10 12M32 29l-14 4M32 29l-9-12M32 29l3-15M32 29l12-9" /><circle cx="46" cy="24" r="1.5" fill="currentColor" /><circle cx="43" cy="38" r="1.5" fill="currentColor" /><circle cx="35" cy="44" r="1.5" fill="currentColor" /><circle cx="22" cy="41" r="1.5" fill="currentColor" /><circle cx="18" cy="33" r="1.5" fill="currentColor" /><circle cx="23" cy="17" r="1.5" fill="currentColor" /><circle cx="35" cy="14" r="1.5" fill="currentColor" /><circle cx="44" cy="20" r="1.5" fill="currentColor" /></g>
            </svg>}
            <span className="lock-emblem-core"><Lock size={18} strokeWidth={1.55} /></span>
          </div>
          <div className="lock-copy font-serif font-light text-[17px] tracking-[0.12em]">
            {cooling ? `试太多次了 · ${coolLeft}秒后再试` : '输入密码'}
          </div>
        </div>
        <PinDots total={pinLockCode.length} filled={entered.length} shake={shake} />
        <PinPad onKey={tryKey} onDelete={() => setEnteredBoth(enteredRef.current.slice(0, -1))} disabled={cooling} />
      </div>
    </div>
  );
}
