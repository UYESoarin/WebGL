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

  useFrame((_, delta) => {
    const sample = sampleFrame(delta, gl)
    if (sample && callback.current) callback.current(sample)
  })

  return null
}
