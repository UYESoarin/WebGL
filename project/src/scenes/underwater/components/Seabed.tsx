import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { createDetailNormalTexture } from '../../../engine/textures/detailNormal'

const SEABED_NORMAL_SCALE = new THREE.Vector2(0.7, 0.7)
import { applyCaustics, type CausticsUniforms } from '../shaders/caustics'
import { createSeabedGeometry } from '../terrain'

interface SeabedProps {
  active: boolean
  /** 焦散滚动速度倍率 */
  speed: number
  /** 焦散密度（UV 缩放） */
  scale: number
  /** 焦散亮度 */
  intensity: number
  /** 地形边长（与展台半边长对齐，默认 110） */
  size?: number
}

/**
 * 海底地形 + 焦散。
 * 地形几何一次性生成；焦散通过材质补丁注入，随时间前进（时间累加而非
 * `elapsedTime * speed`，这样改参数时图案不会跳变）。
 */
export default function Seabed({ active, speed, scale, intensity, size }: SeabedProps) {
  const geometry = useMemo(() => createSeabedGeometry({ size }), [size])

  const uniforms = useMemo<CausticsUniforms>(
    () => ({
      uTime: { value: 0 },
      uScale: { value: scale },
      uIntensity: { value: intensity },
      uColor: { value: new THREE.Color('#d8f4ff') },
    }),
    // 初始值取自 props；后续变化由下面的 effect 写入
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  const material = useMemo(() => {
    const detail = createDetailNormalTexture({ period: 10, strength: 2.6 })
    detail.repeat.set(26, 26)
    const mat = new THREE.MeshStandardMaterial({
      // 沙地本色：参照图里海床是被光打亮的浅色细沙，不是深青石块。
      // 偏暖一点的灰绿，这样焦散的冷白亮线叠上去会有「沙 + 光」的层次。
      color: '#8fae9f',
      roughness: 0.9,
      metalness: 0.02,
      vertexColors: true,
      normalMap: detail,
      normalScale: SEABED_NORMAL_SCALE,
    })
    applyCaustics(mat, uniforms)
    return mat
  }, [uniforms])

  useEffect(() => {
    uniforms.uScale.value = scale
  }, [uniforms, scale])

  useEffect(() => {
    uniforms.uIntensity.value = intensity
  }, [uniforms, intensity])

  useEffect(
    () => () => {
      geometry.dispose()
      // 法线贴图是材质内部创建的，material.dispose() 不会释放它
      material.normalMap?.dispose()
      material.dispose()
    },
    [geometry, material],
  )

  useFrame((_, delta) => {
    if (!active) return
    uniforms.uTime.value += delta * speed
  })

  return <mesh geometry={geometry} material={material} receiveShadow />
}
