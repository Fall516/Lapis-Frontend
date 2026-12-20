import type { Plugin } from 'vite'

// 开屏已拥有完整内联样式；应用 CSS 下载不应同时阻断开屏的绘制和内联引导。
// 只转换本次构建实际生成的 CSS，字体、外链和开发模式保持原语义。
export function launchFirstPaint(): Plugin {
  return {
    name: 'pgy-launch-first-paint',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        const files = Object.values(bundle || {})
          .filter(file => file.type === 'asset' && file.fileName.endsWith('.css'))
          .map(file => file.fileName)
        return html.replace(/<link\b[^>]*>/gi, tag => {
          if (!/\brel=["']stylesheet["']/i.test(tag)) return tag
          const href = /\bhref=["']([^"']+)["']/i.exec(tag)?.[1] || ''
          if (!files.some(file => href === file || href.endsWith('/' + file))) return tag
          return tag.replace(/\brel=["']stylesheet["']/i, 'rel="preload" as="style"').replace(/\s*\/?>$/, ' data-pgy-app-style fetchpriority="high" onload="if(this.rel===\'preload\'){this.rel=\'stylesheet\'}else{this.dataset.pgyStyleState=\'loaded\'}" onerror="this.dataset.pgyStyleState=\'failed\'">')
        })
      },
    },
  }
}
