import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * 构建配置：不做手动分包。
 *
 * 实测（这是本轮最重要的一条）：
 *   - 手动 manualChunks 把 three/drei 拆成独立 chunk 时，Rolldown 会把这些
 *     chunk 里的共享模块「反向」挂到入口上，首屏静态闭包反而高达 1.17 MB；
 *   - 交给 rolldown 自动分包（配合 SceneView / HeroPlanet 的路由懒加载），
 *     首屏只剩一个 200 KB 的入口 chunk，three / R3F / 各场景全部变成动态 chunk。
 *
 * 所以这里的正确做法是「什么都不做」——真正起作用的是懒加载边界，不是分包表。
 */
export default defineConfig({
  plugins: [react()],
})
