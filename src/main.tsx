import './utils/abortTimeoutPolyfill' // 二三四二批：老浏览器缺 AbortSignal.timeout 的保命垫——零依赖零请求，放在最顶不动 appKey 的"早于一切发请求模块"约定
import './utils/appKey' // 设备访问钥匙包装层：必须第一个 import（早于任何会发请求的模块）
import './utils/replyRecovery' // 必须早于 React/App：回前台先抢回已完成回复，不等页面和 store 初始化
import { registerClientErrorPageGetter, reportCaughtRenderError, reportPreloadNotice } from './utils/clientErrorReport' // 七八〇批：设备端错误回传，模块体自装载（尽早挂 window 错误监听）
import './utils/renderStability' // 移动端磨砂/动效渲染预算：只挂瞬时根类与被动事件监听，零业务数据
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './themeMintPolish.css'
import './motion.css' // 一三三〇批：动效词汇库（旋转/摆动/弹性）与交互动效；靠后加载可覆写同特异度旧规则
import './searchField.css' // 一一一〇批：全站共用搜索框外观（SearchField）
import App from './App.tsx'
import { reloadWhenServerReady } from './utils/reloadRecovery'
import { registerPreloadFailure, setPreloadNoticeObserver } from './utils/preloadNoticeIdentity'
import { installPreloadAutoRecovery } from './utils/preloadAutoRecovery'
import { imageAssetsReady, useAppStore } from './stores/appStore'
import { getAutomaticDarkMode } from './components/layout/Layout'
import { waitForAppStyles } from './utils/appStylesReady'
import { waitForStartupSettingsRescue } from './utils/settingsArchiveGuard'
import { installPwaLifecycleEvidence } from './utils/pwaLifecycleEvidence'
import { registerResumeAutoModeGetter, registerResumeModeGetter } from './utils/resumePaintEvidence'

registerResumeModeGetter(() => useAppStore.getState().darkMode)
registerResumeAutoModeGetter(() => useAppStore.getState().autoNightMode)
;(window as any).__pgyReadCurrentMode = () => {
  // During the first paint a persisted store may still be hydrating. Returning
  // no value keeps index.html's already-correct early paint instead of letting
  // Zustand's light default flash over a manually selected night theme.
  if (useAppStore.persist?.hasHydrated?.() === false) return undefined
  const liveSettings = useAppStore.getState()
  return getAutomaticDarkMode(liveSettings.autoNightMode, liveSettings.darkModeManualDay, liveSettings.autoNightStartMinute, liveSettings.autoNightEndMinute) || liveSettings.darkMode
}
installPwaLifecycleEvidence() // 7010: diagnostics only; original launch classification remains authoritative

if ((window as any).__pgyBootTimes) (window as any).__pgyBootTimes.module = Math.round(performance.now())

// ── 连续闪退保护（一六五批·用户0715一小时内三报白屏）──
// 白屏=浏览器把页面整个杀掉(GPU/内存被磨砂等特效吃穿)，杀掉后用户只能重开——所以"短时间内反复冷启动"
// 就是闪退的指纹。10分钟内第3次冷启动 → 本次会话挂 no-frost 根类把全站 backdrop-filter 一刀关掉保命，
// 并让 App 顶部弹一条说明。正常使用(几小时开一次)永远不会误触发；触发后计数清零，下次启动重新观察。
try {
  const KEY = 'pgy-boots'
  const CLEAN = 'pgy-clean-exit'
  const now = Date.now()
  // 二二五批·区分"手动杀App"和"真闪退"（用户0718实锤：手动清后台重进几次就被当连续闪退关了磨砂）：
  // 页面退到后台时打"干净退出"标记、回到前台清掉——真闪退死在前台，标记必然不在；
  // 手动杀App必先经过后台(应用切换器)，标记必然在。带标记的冷启动不进闪退指纹。
  const wasClean = localStorage.getItem(CLEAN) === '1'
  localStorage.removeItem(CLEAN)
  // 前后台记录只服务闪退保护，不修改用户选择的日夜模式。
  document.addEventListener('visibilitychange', () => {
    try {
      if (document.visibilityState === 'hidden') {
        localStorage.setItem(CLEAN, '1')
      } else {
        localStorage.removeItem(CLEAN)
      }
    } catch { /* 忽略 */ }
  })
  window.addEventListener('pagehide', () => {
    try {
      localStorage.setItem(CLEAN, '1')
    } catch { /* 忽略 */ }
  })
  const boots = (JSON.parse(localStorage.getItem(KEY) || '[]') as number[]).filter((t) => now - t < 10 * 60000)
  if (!wasClean) boots.push(now)
  if (boots.length >= 3) {
    document.documentElement.classList.add('no-frost')
    ;(window as any).__pgyNoFrost = true
    localStorage.setItem(KEY, '[]')
  } else {
    localStorage.setItem(KEY, JSON.stringify(boots))
  }
} catch { /* localStorage 不可用就算了，保护是锦上添花 */ }

// ── 翻页取不到文件→保留当前页并提示手动刷新（一七二批最终红线）──
// 页面按需拆块加载，部署会换掉整套带哈希的文件名：开着旧版的人翻到没加载过的页面，
// 按旧清单去拿文件→404时阻止 Vite 默认报错，并先给可撤销的手动重试提示。
// 撤回只按失败资源自己的身份：lazySafe 按在途窗口确证归属、重取成功才撤；CSS 由
// preloadAutoRecovery 等网络就绪后原地重挂成功才撤。无法归属、404 或有限次仍失败保留提示，
// 不能让别的成功误撤用户的最后一个手动入口。
// 用户亲手点顶部“手动重试”才会探活并导航，彻底杜绝应用自己跳进 Safari 原生错误页。
window.addEventListener('vite:preloadError', (e) => {
  e.preventDefault()
  const provisionalId = registerPreloadFailure((e as Event & { payload?: unknown }).payload)
  window.dispatchEvent(new CustomEvent('pgy:reload-waiting', { detail: { provisionalId } }))
})
window.addEventListener('unhandledrejection', (e) => {
  const msg = String((e.reason as any)?.message || e.reason || '')
  if (/dynamically imported module|Importing a module script failed|error loading dynamically imported|ChunkLoadError|Loading chunk/i.test(msg)) {
    e.preventDefault()
    void reloadWhenServerReady({ guardKey: 'pgy-chunk-reload-at' })
  }
})
// 一一一一批：回前台瞬断造成的样式表失败，等网络真正可用后原地重挂（不刷新、不导航）。
setPreloadNoticeObserver(reportPreloadNotice)
installPreloadAutoRecovery()

let appMounted = false
let pendingModeRescueWaited = false
const mountApp = () => {
  try { mountAppBody() }
  catch {
    // 只把已发生的首挂载异常接回原健康/入口核验与防环闸；慢资源等待不是挂载失败。
    ;(window as any).__pgyInitialMountFailed = true
    ;(window as any).__pgyReportBootFailure?.('mount-error')
    ;(window as any).__pgyShowBootRecoveryTip?.()
    ;(window as any).__pgyScheduleBlankRecovery?.()
  }
}
const mountAppBody = () => {
  if (appMounted) return
  // Wait only for this validated returning tab; a stuck IDB gets at most 900ms.
  if ((window as any).__pgyPendingResumeMode && !pendingModeRescueWaited) {
    pendingModeRescueWaited = true
    void waitForStartupSettingsRescue().then(mountApp)
    return
  }
  const settings = useAppStore.getState()
  const automaticMode = getAutomaticDarkMode(settings.autoNightMode, settings.darkModeManualDay, settings.autoNightStartMinute, settings.autoNightEndMinute)
  if (automaticMode && settings.darkMode !== automaticMode) settings.setDarkMode(automaticMode)
  appMounted = true
  createRoot(document.getElementById('root')!, {
    // 七八二批：React 生产环境下被错误边界接住的渲染崩溃不冒泡 window.onerror——用户看到
    // "页面刚才崩了一下"兜底卡的那类故障恰好漏账。React 19 的官方钩子把它们送进七八〇管道。
    // 提供自定义钩子会顶掉 React 默认的 console.error，这里补回，开发期可见性不变。
    onCaughtError(error, errorInfo) {
      console.error('[boundary-caught]', error)
      reportCaughtRenderError(error, errorInfo?.componentStack)
    },
  }).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
  // 执行到 render 并不等于页面已经显示；空根不能清戳，否则跨文档反复自刷。
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (document.getElementById('root')?.childElementCount && (window as any).__pgyBootTimes) {
      (window as any).__pgyBootTimes.commit = Math.round(performance.now())
    }
    confirmPwaRecoveryRendered()
    if ((window as any).__pgyPageReturn) (window as any).__pgyReleaseLaunchCover?.()
    if ((window as any).__pgyUnknownLaunchSkip) (window as any).__pgyReleaseLaunchCover?.()
    ;(window as any).__pgyRememberLaunchSuccess?.()
  }))

  // 七八〇批：appStore 已在本文件静态引入，这个动态 import 拿到的是同一实例——零额外加载、
  // 不改启动顺序；错误报文里的页面名从此是真实 currentPage 而不只是 URL。
  void import('./stores/appStore').then((m: any) => {
    const store = m?.useAppStore
    if (store?.getState) registerClientErrorPageGetter(() => String(store.getState()?.currentPage || ''))
  }).catch(() => { /* 拿不到就退回 URL，页面名是锦上添花 */ })

  // 页面大图单独存在 IndexedDB；等当前主题主页面底图恢复并预解码后再撤开屏。
  // 这不是人为延时：没有自定义图时 Promise 立即完成；有图时用这段不可避免的读取时间换掉切页后的白底闪烁。
  void imageAssetsReady.finally(() => requestAnimationFrame(() => requestAnimationFrame(() => {
    ;(window as any).__pgyThemeAssetsReady = true
    const releaseLaunchCover = (window as any).__pgyReleaseLaunchCover
    if (typeof releaseLaunchCover === 'function') {
      releaseLaunchCover()
      return
    }
    const cover = document.getElementById('launch-cover')
    const root = document.getElementById('root')
    // React 的 render() 只是提交请求，首个子树可能还没 commit。没有已提交的
    // 内容时绝不能摘掉唯一可见的开屏层，否则 #root 的空盒会直接露成白屏；
    // index.html 的启动看门狗会在真正挂载后再次尝试。
    if (!cover || !root || root.childElementCount === 0 || document.visibilityState !== 'visible') return
    cover.classList.add('launch-leave')
    // 一五〇〇批：走不到 __pgyReleaseLaunchCover 的兜底路径也要摘启动软聚焦标记
    document.documentElement.classList.remove('pgy-launching')
    window.setTimeout(() => cover.remove(), 220)
  })))

  // 五四三批：IndexedDB里的自定义大图若解码卡住，最多只遮住App 4.5秒；图片仍可在后台继续恢复。
  // 这里不刷新、不清缓存，也不改变imageAssetsReady本身，其他主题/记忆消费者仍沿用原语义。
  window.setTimeout(() => {
    const root = document.getElementById('root')
    // 仅有 #root 元素不等于 React 已经提交内容。入口模块慢、首个 commit
    // 延迟或渲染错误时，保留开屏并交给 index.html 的探测闸，避免空根白屏。
    if (!root || root.childElementCount === 0 || document.visibilityState !== 'visible') return
    const releaseLaunchCover = (window as any).__pgyReleaseLaunchCover
    if (typeof releaseLaunchCover === 'function') releaseLaunchCover()
  }, 4500)
}

// PWA 从后台恢复时，iOS 可能恢复了 document 但丢掉 React 根节点；此时页面没有异常边界
// 可以接住，用户看到的就是白屏。只在应用已经挂载过、且不是验钥停留页时请求 index.html
// 已有的健康探测闸；由它确认入口资源后再 replace，不在 React 入口里另起一条裸 reload。
const canRecoverBlankPwa = () => {
  if ((!appMounted && (window as any).__pgyInitialMountFailed !== true) || document.visibilityState !== 'visible') return false
  // 让行与调度器共用同一个上限；残留键盘标记不能永久挡住空根恢复。
  if (blankReflowYields < 8 && resumeLayoutInFlight()) return false
  const cover = document.getElementById('launch-cover')
  if (document.documentElement.classList.contains('pgy-access-candidate') || cover?.classList.contains('launch-access-required')) return false
  const root = document.getElementById('root')
  if (!root || root.childElementCount === 0) return true
  return !hasVisiblePwaSurface()
}

// Rendering and permission to reload are different facts: keyboard reflow or
// the access gate may temporarily forbid recovery while the page is still blank.
const hasVisiblePwaSurface = () => {
  const root = document.getElementById('root')
  if (!root || root.childElementCount === 0) return false
  // 可见的异常提示卡也属于已呈现的页面，仍由用户点按钮恢复。
  const surfaces = root.querySelectorAll<HTMLElement>('.app-shell, [data-pgy-shell="abyssal_v2"], [data-pgy-recovery-surface="error"]')
  return Array.from(surfaces).some((surface) => {
    const rect = surface.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return false
    const viewport = window.visualViewport
    const left = viewport?.offsetLeft || 0, top = viewport?.offsetTop || 0
    const width = viewport?.width || window.innerWidth, height = viewport?.height || window.innerHeight
    // 有尺寸的壳仍可能被恢复期的旧位移推到屏外；部分可见时保留现有页面。
    if (width > 0 && height > 0 && (rect.right <= left || rect.left >= left + width || rect.bottom <= top || rect.top >= top + height)) return false
    for (let node: HTMLElement | null = surface; node; node = node.parentElement) {
      const style = getComputedStyle(node)
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || style.opacity === '0') return false
    }
    return true
  })
}
;(window as any).__pgyCanRecoverBlankPwa = canRecoverBlankPwa
;(window as any).__pgyHasRenderedPwa = () => appMounted && document.visibilityState === 'visible' && hasVisiblePwaSurface()
// A failed startup asset may block mount altogether; this is distinct from a
// previously mounted page that must yield to keyboard/layout recovery.
;(window as any).__pgyHasStartedAppMount = () => appMounted

// 六一六〇批·切回重排让行（用户0910「切回聊天界面先空一下再回来」）：
// 回前台那一拍 iOS 会先把键盘/可视视口摆到中间态，壳的几何可能短暂被推出屏外、被压成零高，
// 或整层重排成不可见。这不是「页面丢了」，而是「还在重排」。旧判据只看几何，于是把
// 一次重绘升级成整页重启（开屏罩＋验钥＋健康探测），用户看到的就是「先空一下＋卡半天」。
// 只增让行条件，既有判据、冷却与验钥让行一字不动；让行期不放弃，改由下一拍重排后复查。
let lastViewportShiftAt = 0
const markViewportShift = () => { lastViewportShiftAt = Date.now() }
window.visualViewport?.addEventListener('resize', markViewportShift, { passive: true })
window.visualViewport?.addEventListener('scroll', markViewportShift, { passive: true })
window.addEventListener('resize', markViewportShift, { passive: true })
const resumeLayoutInFlight = () => {
  const rootEl = document.documentElement
  // 键盘世界（含收缩世界门）：壳高正被键盘重排，这一拍的几何不代表页面状态。
  if (rootEl.classList.contains('kb-open') || rootEl.classList.contains('kb-shrunk-world')) return true
  // 可视视口刚刚变过：键盘多段收起/恢复、转屏、地址栏收展都落在这条窗外。
  return lastViewportShiftAt > 0 && Date.now() - lastViewportShiftAt < 700
}

const confirmPwaRecoveryRendered = () => {
  // 重排让行只表示暂不判定，不能当作页面已成功显示而清除防环戳。
  if (resumeLayoutInFlight()) return
  if (!appMounted || document.visibilityState !== 'visible' || canRecoverBlankPwa()) return
  const cover = document.getElementById('launch-cover')
  if (document.documentElement.classList.contains('pgy-access-candidate') || cover?.classList.contains('launch-access-required')) return
  // 十分钟防环戳保留到自然过期。短暂恢复再空白不能重置自动导航额度。
  // 页面会话标记由最早内联脚本维护，不使用离开时长判断首启。
  // 页面其实已经正常呈现：撤下 index.html 的“页面资源没连上”恢复提示（boot-fail-tip）。
  // 该提示有两条来源——探活失败、或“十分钟内已自动恢复过一次”的兜底；后者不置 recoveryPending，
  // 光靠 index.html 的 online/visibilitychange 撤不掉，只会一直挡在屏上。这里随“已呈现”一并清除，
  // 保证页面正常后提示必消失，不用等用户手点。
  document.getElementById('boot-fail-tip')?.remove()
  document.getElementById('pgy-return-status')?.remove()
}

let blankRecoveryTimer: number | undefined
// 重排让行只延后、不放弃：最多让 8 拍（≈3.2s），之后照原判据执行，绝不无限推迟自愈。
let blankReflowYields = 0
const cancelBlankRecovery = () => {
  if (blankRecoveryTimer !== undefined) window.clearTimeout(blankRecoveryTimer)
  blankRecoveryTimer = undefined
}
const yieldToResumeReflow = () => {
  if (blankReflowYields >= 8 || !resumeLayoutInFlight()) return false
  blankReflowYields++
  return true
}
const recoverBlankPwa = () => {
  blankRecoveryTimer = undefined
  // 重排未落地就不作数：让行不是放弃，排到下一拍重排结束后再复查一次。
  if (yieldToResumeReflow()) { scheduleBlankRecovery(400); return }
  if (!canRecoverBlankPwa()) { confirmPwaRecoveryRendered(); return }
  try {
    const key = 'pgy-blank-reload-at'
    const last = Number(sessionStorage.getItem(key) || 0)
    const remaining = 15_000 - (Date.now() - last)
    if (remaining > 0) {
      // 冷却限制频率，不应让持续空白永远失去下一次恢复机会。
      blankRecoveryTimer = window.setTimeout(recoverBlankPwa, remaining)
      return
    }
    sessionStorage.setItem(key, String(Date.now()))
  } catch { /* 非关键存储不可用时仍允许浏览器自身恢复 */ }
  const probe = (window as any).__pgyBootProbeAndReload
  if (typeof probe === 'function') {
    void probe(false)
  } else {
    // 内联恢复脚本理论上先于 module 执行；保留事件回退，避免测试壳/旧缓存
    // 因找不到函数而静默失去自愈，同时仍不绕过健康检查。
    window.dispatchEvent(new CustomEvent('pgy:boot-asset-missing'))
  }
}

const scheduleBlankRecovery = (delay: number) => {
  cancelBlankRecovery()
  blankRecoveryTimer = window.setTimeout(() => {
    blankRecoveryTimer = undefined
    if (yieldToResumeReflow()) { scheduleBlankRecovery(400); return }
    if (!canRecoverBlankPwa()) { confirmPwaRecoveryRendered(); return }
    // 等一次恢复提交后再判断。250ms处的一次隐藏不能把正在恢复的页面重载。
    blankRecoveryTimer = window.setTimeout(recoverBlankPwa, 350)
  }, delay)
}
;(window as any).__pgyScheduleBlankRecovery = () => { blankReflowYields = 0; scheduleBlankRecovery(250) }
window.addEventListener('pageshow', (event) => {
  // iOS PWA 从其它 App 返回时不一定标记 persisted；统一做一次轻量根节点检查。
  blankReflowYields = 0
  scheduleBlankRecovery(event.persisted ? 120 : 500)
})
window.addEventListener('pagehide', cancelBlankRecovery)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { blankReflowYields = 0; scheduleBlankRecovery(250) }
  else cancelBlankRecovery()
})

// 五八五〇批·新设备硬门禁：index.html 在最早的内联脚本里验同一把 PEEK_KEY。
// Promise 未解决时不挂 React，因此页面内容、漫游/手腕及 App 内所有启动副作用都留在开屏之后。
// 首开动画先绘制；应用页面仍须同时等验钥成功与应用 CSS 到齐。
const accessReady = Promise.all([(window as any).__pgyAccessReady, waitForAppStyles()])
void accessReady.then(mountApp).catch(() => { /* 验钥/样式失败沿用原恢复界面，不绕门或挂载无样式页面 */ })
