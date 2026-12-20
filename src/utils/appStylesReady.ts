// CSS 非阻塞只提前开屏首绘，不允许 React 抢在应用样式之前挂载。
// 开发页没有构建标记，直接就绪；慢响应保留晚到成功能力，失败沿用原恢复入口。
export function waitForAppStyles(): Promise<void> {
  const links = [...document.querySelectorAll<HTMLLinkElement>('link[data-pgy-app-style]')]
  return Promise.all(links.map(link => new Promise<void>((resolve, reject) => {
    let settled = false
    const showRecovery = () => {
      ;(window as any).__pgyShowBootRecoveryTip?.()
    }
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      link.removeEventListener('load', loaded)
      link.removeEventListener('error', failed)
      if (ok) {
        link.media = 'all'
        resolve()
      } else {
        showRecovery()
        reject(new Error('Application stylesheet unavailable'))
      }
    }
    const loaded = () => { if (link.dataset.pgyStyleState === 'loaded' && link.sheet) finish(true) }
    const failed = () => finish(false)
    // 超时只给手动入口，不取消仍在下载的样式，也不额外触发自动导航。
    const timer = window.setTimeout(showRecovery, 8000)
    link.addEventListener('load', loaded)
    link.addEventListener('error', failed)
    // 接住模块执行前发生的 load/error；sheet 对象单独存在不代表 @import 已到齐。
    if (link.dataset.pgyStyleState === 'failed') failed()
    else if (link.dataset.pgyStyleState === 'loaded') loaded()
  }))).then(() => {
    if ((window as any).__pgyBootTimes) (window as any).__pgyBootTimes.styles = Math.round(performance.now())
  })
}
