import { useState, useRef, useCallback, useEffect } from 'react';

/**
 * 保存成功反馈：点保存 → 成功后按钮变色 ~1.5s → 自动复位。
 * 用法：
 *   const { saved, flash, savedClass } = useSaveFlash();
 *   const onSave = async () => { ...await 存...; flash(); };
 *   <button className={`基础样式 ${saved ? savedClass : ''}`}>{saved ? '已保存 ✓' : '保存'}</button>
 *
 * 八九五批：保存失败也要看得见——二九六/三〇二批做到了"失败不假成功、不清空你写的"，
 * 但按钮只是无声复原，用户不知道这一下没存上。现在失败调 flashFail()：
 *   <button className={`基础样式 ${saved ? savedClass : failed ? failClass : ''}`}>
 *     {failed ? '没存上，再点一次' : saved ? '已保存 ✓' : '保存'}</button>
 * 失败态比成功态多留 1 秒（2.6s），看清楚再消失。
 *
 * 想改"成功色/失败色"全局只改这里的 SAVED_CLASS / SAVE_FAIL_CLASS 一处。
 */
export const SAVED_CLASS = '!bg-mint !text-white !border-mint transition-colors';
export const SAVE_FAIL_CLASS = '!bg-rose-warm !text-white !border-rose-warm transition-colors';

export function useSaveFlash(durationMs = 1500, failDurationMs = 2600) {
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = useCallback(() => {
    setFailed(false);
    setSaved(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaved(false), durationMs);
  }, [durationMs]);

  const flashFail = useCallback(() => {
    setSaved(false);
    setFailed(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setFailed(false), failDurationMs);
  }, [failDurationMs]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  return { saved, failed, flash, flashFail, savedClass: SAVED_CLASS, failClass: SAVE_FAIL_CLASS };
}
