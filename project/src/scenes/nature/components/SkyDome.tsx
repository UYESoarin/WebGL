import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { SKY_FRAGMENT, SKY_VERTEX } from '../shaders/sky'

interface SkyDomeProps {
  topColor: string
  horizonColor: string
  sunColor: string
  sunDir: readonly [number, number, number]
  /** 0 = 纯净渐变，1 = 明显卷云 */
  cloudAmount?: number
}

/**
 * 天空穹顶（shader 见 `../shaders/sky.ts`）。
 *
 * 用 BackSide 大球包住整个场景：既承担 `scene.background` 的作用，
 * 又提供相机转动时的空间参照。`depthWrite: false` + 大半径保证它永远在最远处。
 */
export default function SkyDome({
  topColor,
  horizonColor,
  sunColor,
  sunDir,
  cloudAmount = 0.45,
}: SkyDomeProps) {
  const timeRef = useRef(0)

  const uniforms = useMemo(
    () => ({
      uTop: { value: new THREE.Color(topColor) },
      uHorizon: { value: new THREE.Color(horizonColor) },
      uSunColor: { value: new THREE.Color(sunColor) },
      uSunDir: { value: new THREE.Vector3(...sunDir).normalize() },
      uTime: { value: 0 },
      uCloudAmount: { value: cloudAmount },
    }),
    // 颜色/方向变化时重建 uniform 更简单，也避免漏同步
    [topColor, horizonColor, sunColor, sunDir],
  )

  uniforms.uCloudAmount.value = cloudAmount

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms,
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
      }),
    [uniforms],
  )

  useFrame((_, delta) => {
    timeRef.current += Math.min(delta, 0.1)
    uniforms.uTime.value = timeRef.current
  })

  const geometry = useMemo(() => new THREE.SphereGeometry(240, 32, 20), [])

  return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={-1000} />
}
