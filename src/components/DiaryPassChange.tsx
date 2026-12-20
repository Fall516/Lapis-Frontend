// 九三二批·带锁板块改密码（人格空间带锁日记 + doi加密手记共用 appStore.diaryPassCode 同一把锁）：
// 以前两页各自把同一串明文密码硬编码在源码里——打包后翻 bundle 就能看到，而且用户想改都没处改。
// 现在收进 persist（默认沿用旧值，老用户零操作不被锁死），解锁态里给一个低调入口改密码：
// 先验当前密码→设新密码→再输一遍，全程本机不出网。与 PinLockCard 同一交互纪律（禁原生 prompt）。
import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { useAppStore } from '../stores/appStore';

export function DiaryPassChange() {
  const diaryPassCode = useAppStore((s) => s.diaryPassCode) || '0000';
  const setDiaryPassCode = useAppStore((s) => s.setDiaryPassCode);
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [note, setNote] = useState('');
  const close = () => { setOpen(false); setCur(''); setNext(''); setAgain(''); setNote(''); };
  const submit = () => {
    if (cur !== diaryPassCode) { setNote('当前密码不对'); return; }
    const n = next.trim();
    if (n.length < 4) { setNote('新密码至少4位'); return; }
    if (n !== again.trim()) { setNote('两次输入的新密码不一样'); return; }
    setDiaryPassCode(n);
    close();
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="w-full text-center text-[10px] text-brown-light/30 hover:text-brown-light/60 transition-colors py-1"
      >
        <KeyRound size={10} className="inline mr-1 -mt-0.5" />
        改带锁板块密码（带锁日记与 doi 共用一把）
      </button>
    );
  }

  const box = 'w-full bg-white/65 dark:bg-white/10 backdrop-blur-md rounded-xl px-3 py-2 text-[13px] text-brown border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40';
  return (
    <div className="page-card space-y-2.5">
      <div className="text-[11px] text-brown-light/50">改带锁板块密码（带锁日记与 doi 共用，只存在这台设备上）</div>
      <input type="password" value={cur} onChange={(e) => setCur(e.target.value)} placeholder="当前密码" className={box} />
      <input type="password" value={next} onChange={(e) => setNext(e.target.value)} placeholder="新密码（至少4位）" className={box} />
      <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} placeholder="再输一遍新密码" className={box} />
      {note && <div className="text-[11px] text-rose-warm/85">{note}</div>}
      <div className="flex items-center justify-end gap-2">
        <button onClick={close} className="px-3 py-1.5 rounded-xl bg-cream-dark/40 dark:bg-white/[0.07] text-brown text-xs">先不改</button>
        <button onClick={submit} className="px-3 py-1.5 rounded-xl bg-accent text-white text-xs font-medium">改好了</button>
      </div>
    </div>
  );
}
