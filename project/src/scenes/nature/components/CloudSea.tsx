import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { CLOUDSEA_FRAGMENT, CLOUDSEA_VERTEX } from '../shaders/sky'

interface CloudSeaProps {
  /** 云海所在高度（作者坐标，地面为 0） */
  height: number
  /** 覆盖半径（作者坐标），建议略大于地形半边长 */
  radius: number
  /** 0 = 无云，1 = 厚云海 */
  amount: number
  color: string
  shadowColor: string
  sunDir: readonly [number, number, number]
}

/**
 * 云海（instruction/03 §4）：单层水平面片，fBm 域扭曲 + 边缘淡出。
 *
 * 为什么是一层而不是体积云：展台是「切片」语义，云海只负责给山腰一刀
 * 水平的分层感；单层片在俯视角下即可读作「云铺在山谷里」，成本只有 1 draw call。
 * 后续若要体积感，见 docs/effects/nature.md 的深化方案（多层 billboard / 深度采样）。
 */
export default function CloudSea({
  height,
  radius,
  amount,
  color,
  shadowColor,
  sunDir,
}: CloudSeaProps) {
  const timeRef = useRef(0)
  const size = radius * 2.1

  const uniforms = useMemo(
    () => ({
      uColor: { value: new THREE.Color(color) },
      uShadowColor: { value: new THREE.Color(shadowColor) },
      uSunDir: { value: new THREE.Vector3(...sunDir).normalize() },
      uTime: { value: 0 },
      uAmount: { value: amount },
      uRadius: { value: radius },
    }),
    [color, shadowColor, sunDir, radius],
  )

  uniforms.uAmount.value = amount

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader: CLOUDSEA_VERTEX,
        fragmentShader: CLOUDSEA_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      }),
    [uniforms],
  )

  useFrame((_, delta) => {
    timeRef.current += Math.min(delta, 0.1)
    uniforms.uTime.value = timeRef.current
  })

  const geometry = useMemo(() => new THREE.PlaneGeometry(size, size), [size])

  return (
    <mesh
      geometry={geometry}
      material={material}
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, height, 0]}
      renderOrder={4}
    />
  )
}
