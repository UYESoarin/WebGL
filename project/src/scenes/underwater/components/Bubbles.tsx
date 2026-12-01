import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

interface BubblesProps {
  active: boolean
  count: number
  /** 水面高度（作者尺度） */
  surfaceY: number
  /** 水平范围 */
  radius: number
}

/**
 * 上升气泡（R2-U5 基础版）。
 *
 * 与 marine snow 相反：气泡从海床/礁石附近出发向上漂，越接近水面越快、越亮。
 * 用 Points 而不是实例化面片——气泡在屏幕上只有几像素，点精灵足够且便宜。
 * 每个气泡的横向摆动由 sin 相位控制，避免垂直一条线上升（那样像雨不是气泡）。
 */
const BOUNDS_Y_MIN = -6

export default function Bubbles({ active, count, surfaceY, radius }: BubblesProps) {
  const { geometry, material, state } = useMemo(() => {
    const positions = new Float32Array(count * 3)
    const speeds = new Float32Array(count)
    const phases = new Float32Array(count)
    for (let i = 0; i < count; i += 1) {
      const r = Math.sqrt(Math.random()) * radius
      const a = Math.random() * Math.PI * 2
      positions[i * 3] = Math.cos(a) * r
      positions[i * 3 + 1] = BOUNDS_Y_MIN + Math.random() * (surfaceY - BOUNDS_Y_MIN)
      positions[i * 3 + 2] = Math.sin(a) * r
      speeds[i] = 0.5 + Math.random() * 0.9
      phases[i] = Math.random() * Math.PI * 2
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))

    const material = new THREE.PointsMaterial({
      color: '#cfefff',
      size: 0.06,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    return { geometry, material, state: { positions, speeds, phases } }
  }, [count, radius, surfaceY])

  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material],
  )

  useFrame((_, delta) => {
    if (!active) return
    const dt = Math.min(delta, 0.05)
    const { positions, speeds, phases } = state
    const attr = geometry.getAttribute('position') as THREE.BufferAttribute
    const array = attr.array as Float32Array
    for (let i = 0; i < count; i += 1) {
      const i3 = i * 3
      array[i3 + 1] += speeds[i] * dt
      // 横向摆动：越接近水面摆幅越大（水压变小，气泡更容易被扰动）
      const t = array[i3 + 1]
      const sway = Math.sin(t * 1.4 + phases[i]) * 0.06 * (1 + (t - BOUNDS_Y_MIN) * 0.03)
      array[i3] = positions[i3] + sway
      array[i3 + 2] = positions[i3 + 2] + Math.cos(t * 1.1 + phases[i]) * 0.06
      if (array[i3 + 1] > surfaceY) {
        // 到水面破掉，从底部重新冒出来
        array[i3 + 1] = BOUNDS_Y_MIN + Math.random() * 1.2
        const r = Math.sqrt(Math.random()) * radius
        const a = Math.random() * Math.PI * 2
        positions[i3] = Math.cos(a) * r
        positions[i3 + 2] = Math.sin(a) * r
        array[i3] = positions[i3]
        array[i3 + 2] = positions[i3 + 2]
      }
    }
    attr.needsUpdate = true
  })

  return <points geometry={geometry} material={material} frustumCulled={false} />
}
