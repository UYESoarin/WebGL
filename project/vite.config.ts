import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * 构建配置：把体积最大的三方库拆成独立的长期缓存分包。
 *
 * 背景：单文件 1.45 MB 的主 chunk 里 70% 是 three/R3F，而首页只需要 React。
 * 拆分后：
 *   - vendor-react  ~ 60 KB（首页必需）
 *   - vendor-three  ~ 700 KB（只有进入场景 / 首页星球挂载后才需要）
 *   - vendor-post   ~ 90 KB（后处理，只有场景需要）
 * 三方库升级频率远低于业务代码，浏览器可以长期缓存这几个 chunk。
 */
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined
          if (id.includes('three')) return 'vendor-three'
          if (id.includes('postprocessing')) return 'vendor-post'
          if (id.includes('react') || id.includes('scheduler') || id.includes('zustand')) {
            return 'vendor-react'
          }
          return 'vendor'
        },
      },
    },
  },
})
