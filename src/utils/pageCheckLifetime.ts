/** A short-lived diagnostic must not start follow-up work after its page leaves. */
export function beginPageCheck() {
  let active = true;
  let cancelWait: (() => void) | undefined;
  const leave = () => { active = false; cancelWait?.(); };
  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', leave);
    window.addEventListener('pagehide', leave);
  }
  return {
    active: () => active,
    wait: (milliseconds: number): Promise<boolean> => new Promise((resolve) => {
      if (!active) { resolve(false); return; }
      const finish = (elapsed: boolean) => {
        clearTimeout(timer);
        cancelWait = undefined;
        resolve(elapsed && active);
      };
      const timer = setTimeout(() => finish(true), milliseconds);
      cancelWait = () => finish(false);
    }),
    finish: () => {
      leave();
      if (typeof window !== 'undefined') {
        window.removeEventListener('beforeunload', leave);
        window.removeEventListener('pagehide', leave);
      }
    },
  };
}
