import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { sampleFrame } from './metrics'
import type { SceneMetrics } from '../types/scene'

interface MetricsProbeProps {
  onMetrics?: (metrics: SceneMetrics) => void
}

/**
 * 性能探针：挂在 Canvas 内，每帧采样、约 2Hz 向 DOM 层回调一次。
 * 放在 Canvas 里是因为只有这里能拿到 WebGLRenderer 实例；
 * 用 ref 保存回调，避免父组件重渲染导致 useFrame 里读到过期闭包。
 */
export default function MetricsProbe({ onMetrics }: MetricsProbeProps) {
  const gl = useThree((s) => s.gl)
  const callback = useRef(onMetrics)

  useEffect(() => {
    callback.current = onMetrics
  }, [onMetrics])

  // EffectComposer 每渲染一个 pass 都会重置 renderer.info，
  // 若沿用默认的 autoReset，采样到的就只剩最后一个全屏 pass（DRAW 1 / TRI 0k）。
  // 这里改为手动重置：整帧所有 pass 的 draw call 累加后再统计。
  useEffect(() => {
    const previous = gl.info.autoReset
    gl.info.autoReset = false
    return () => {
      gl.info.autoReset = previous
    }
  }, [gl])

  useFrame((_, delta) => {
    const sample = sampleFrame(delta, gl)
    if (sample && callback.current) callback.current(sample)
    gl.info.reset()
  })

  return null
}
