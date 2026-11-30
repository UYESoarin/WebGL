import type { WebGLRenderer } from 'three'
import type { SceneMetrics } from '../types/scene'

/** 采样窗口（秒）：0.5s 约等于每秒 2 次刷新，肉眼看到的是稳定值而不是逐帧抖动 */
const WINDOW_SECONDS = 0.5

let frames = 0
let elapsed = 0

/** 最近一次采样结果（HUD 首帧即可显示 0 而不是 undefined） */
export const lastMetrics: SceneMetrics = {
  fps: 0,
  drawCalls: 0,
  triangles: 0,
}

export function resetMetrics(): void {
  frames = 0
  elapsed = 0
  lastMetrics.fps = 0
  lastMetrics.drawCalls = 0
  lastMetrics.triangles = 0
}

/**
 * 每帧调用一次。累计到窗口末尾才返回新采样，其余时候返回 null。
 * 用 `renderer.info.render` 读取本帧 draw call / 三角形数（three 每帧自动重置）。
 *
 * 注意：不要在 useFrame 里直接把结果 setState——这里刻意把「采样频率」
 * 降到 2Hz，就是为了让上层可以安全地写 store。
 */
export function sampleFrame(
  delta: number,
  renderer: WebGLRenderer,
): SceneMetrics | null {
  // 切场景/切标签页时 delta 可能非常大，钳制一下避免 fps 被算成 0
  const safeDelta = Math.min(delta, 0.25)
  frames += 1
  elapsed += safeDelta

  if (elapsed < WINDOW_SECONDS) return null

  const fps = Math.round(frames / elapsed)
  frames = 0
  elapsed = 0

  lastMetrics.fps = fps
  lastMetrics.drawCalls = renderer.info.render.calls
  lastMetrics.triangles = renderer.info.render.triangles

  return { ...lastMetrics }
}
