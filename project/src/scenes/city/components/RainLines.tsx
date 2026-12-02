import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { CITY_HALF } from '../roadPlan'

interface RainLinesProps {
  active: boolean
  /** 0–1 雨量 */
  amount: number
}

/**
 * 世界空间雨丝（R2-C5 第二版）。
 *
 * 第一版是「贴在相机前的屏幕空间 quad」：雨丝永远垂直于屏幕，相机一转就像一层静止的竖线贴纸，
 * 既没有近大远小，也没有透视倾斜。现在改成真正的世界空间线段：
 *   - 每滴雨是一段竖直短线段（LineSegments，两个端点），随雨量增减随机隐藏；
 *   - 端点随重力下落、带一点风偏移，落到底部回到顶部；
 *   - 线宽固定 1px（线宽属性在 WebGL 里不可靠），靠加法混合 + 低不透明度读成「雨幕」。
 * 线段在世界里，所以俯视/平视、近处远处都会正确透视。
 */
const CAPACITY = 1600
const TOP = 30
const GROUND = 0.3

interface DropState {
  x: Float32Array
  y: Float32Array
  z: Float32Array
  speed: Float32Array
  length: Float32Array
  wind: Float32Array
}

export default function RainLines({ active, amount }: RainLinesProps) {
  const { geometry, material, state, live } = useMemo(() => {
    const positions = new Float32Array(CAPACITY * 2 * 3)
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))

    const state: DropState = {
      x: new Float32Array(CAPACITY),
      y: new Float32Array(CAPACITY),
      z: new Float32Array(CAPACITY),
      speed: new Float32Array(CAPACITY),
      length: new Float32Array(CAPACITY),
      wind: new Float32Array(CAPACITY),
    }
    for (let i = 0; i < CAPACITY; i += 1) {
      state.x[i] = (Math.random() * 2 - 1) * CITY_HALF
      state.y[i] = GROUND + Math.random() * (TOP - GROUND)
      state.z[i] = (Math.random() * 2 - 1) * CITY_HALF
      state.speed[i] = 22 + Math.random() * 16
      state.length[i] = 0.9 + Math.random() * 1.1
      state.wind[i] = 0.6 + Math.random() * 0.8
    }

    const material = new THREE.LineBasicMaterial({
      color: '#a8c8ff',
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    })
    return { geometry, material, state, live: { count: 0 } }
  }, [])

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
    const count = Math.round(CAPACITY * Math.min(Math.max(amount, 0), 1))
    live.count = count
    const attr = geometry.getAttribute('position') as THREE.BufferAttribute
    const arr = attr.array as Float32Array

    for (let i = 0; i < count; i += 1) {
      let y = state.y[i] - state.speed[i] * dt
      if (y < GROUND) {
        y = TOP
        state.x[i] = (Math.random() * 2 - 1) * CITY_HALF
        state.z[i] = (Math.random() * 2 - 1) * CITY_HALF
      }
      state.y[i] = y
      const x = state.x[i] - state.wind[i] * 0.35
      const z = state.z[i]
      const len = state.length[i]
      const i6 = i * 6
      arr[i6] = x + state.wind[i] * 0.12
      arr[i6 + 1] = y
      arr[i6 + 2] = z
      arr[i6 + 3] = x
      arr[i6 + 4] = y + len
      arr[i6 + 5] = z
    }
    // 超出当前雨量的线段挪到远处（而不是画 0 长线），避免出现点状残影
    for (let i = count; i < CAPACITY; i += 1) {
      const i6 = i * 6
      arr[i6] = 0
      arr[i6 + 1] = -999
      arr[i6 + 2] = 0
      arr[i6 + 3] = 0
      arr[i6 + 4] = -999
      arr[i6 + 5] = 0
    }
    attr.needsUpdate = true
  })

  return <lineSegments geometry={geometry} material={material} frustumCulled={false} />
}
