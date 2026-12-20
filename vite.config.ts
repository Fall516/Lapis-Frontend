import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { launchFirstPaint } from './build/launchFirstPaint.ts'

export default defineConfig({
  plugins: [react(), tailwindcss(), launchFirstPaint()],
  // 构建时间戳注入，显示在设置页底部——方便判断手机加载的是不是最新版(治"改了没变"其实是旧缓存)。
  // 用北京时间(UTC+8)，和用户手机时钟对得上，别再用 UTC 绕晕。
  define: {
    __BUILD_ID__: JSON.stringify(new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(5, 16).replace('T', ' ')),
  },
  // 六〇四批·主包拆vendor：react/supabase/图标库单独成块——这些依赖几个月才升一次级，
  // 内容不变哈希不变，日常发版iPhone只需重新下载业务代码块（省流量+快开屏）。
  // 分块清单由 release-manifest 全量校验，旧哈希资产部署时自动保留，翻页404自愈护栏已有。
  // 一〇八九批：rolldown 弃用 advancedChunks 改名 codeSplitting（groups 语义不变），
  // 迁移时逐字节对比过全部分块产物一致；勿改回旧名，旧名未来版本会被移除断 CI。
  build: {
    // 三五一〇批·CSS触达钉桩：压缩器曾把源码的老式媒体查询（min-height/max-height）
    // "现代化"成区间语法 (height>=721px)——该语法 Safari 16.4 才认识，更老的 WebKit 会把
    // 整条 @media 静默丢弃＝主页高度分档（721~840/≤720/≤620）在老设备上集体隐形。
    // 钉 cssTarget=safari15 后压缩器保持老式输出，新老设备语义完全一致；勿删勿升，
    // 升到 safari16+ 会让区间语法回潮、老机丢档重演。JS 目标不受此项影响。
    cssTarget: 'safari15',
    rollupOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /node_modules[\\/](?:react|react-dom|scheduler)[\\/]/ },
            { name: 'vendor-supabase', test: /node_modules[\\/]@supabase[\\/]/ },
            { name: 'vendor-icons', test: /node_modules[\\/]lucide-react[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    proxy: {
      '/sticker-image': { target: 'http://localhost:3001' },
      '/ws': {
        target: 'ws://localhost:3001',
        ws: true,
      },
      '/api': {
        target: 'http://localhost:3001',
      },
    },
  },
})
