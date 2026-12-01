import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { AVENUE_HALF, AVENUE_LENGTH } from '../layout'
import { createGroundMaterial, type GroundUniforms } from '../shaders/groundMaterial'
import { usePlanarReflection } from '../../../engine/fx/usePlanarReflection'
import type { Quality } from '../../../types/scene'

interface RoadsProps {
  active: boolean
  neonIntensity: number
  /** 湿度：控制积水面积与反光强度（0 = 干燥，1 = 大雨积水） */
  wetness?: number
  /** 地面边长（与展台对齐，避免地面伸出展台之外） */
  size?: number
  /** 画质档：low 关闭平面反射 */
  quality?: Quality
  /** 菲涅尔指数：积水倒影随视角衰减的快慢（默认 1） */
  fresnelPow?: number
}

/**
 * 地面与主干道（instruction/04 §1 / §4）。
 *
 * 使用自管 ShaderMaterial（见 shaders/groundMaterial.ts）：
 *   - 简化光照（环境 + 主方向光 + 两盏点光，参数与 Scene 对齐）；
 *   - 程序化积水遮罩 + 稀疏雨滴涟漪（发光项，不扰动法线）；
 *   - 车道线自发光，随霓虹强度缩放。
 * 不用标准材质是为了避免「无环境贴图 + 低 roughness 高 metalness → 全黑」，
 * 以及多个 onBeforeCompile 补丁争抢同一个 `#include` 的问题。
 */
export default function Roads({
  active,
  neonIntensity,
  wetness = 1,
  size = 260,
  quality = 'high',
  fresnelPow = 1,
}: RoadsProps) {
  const groupRef = useRef<THREE.Group>(null)
  const uniforms = useMemo<GroundUniforms>(
    () => ({
      uTime: { value: 0 },
      uWetness: { value: wetness },
      uNeon: { value: neonIntensity },
      // R2-C3：平面反射（世界 Y = 0 的地面）
      uReflection: { value: null },
      uReflMatrix: { value: new THREE.Matrix4() },
      uReflStrength: { value: 0 },
      uFresnelPow: { value: fresnelPow },
    }),
    // uniforms 对象本身只创建一次；数值通过下面的 effect / useFrame 更新
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  const groundGeometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(size, size)
    g.rotateX(-Math.PI / 2)
    return g
  }, [size])

  const groundMaterial = useMemo(
    () =>
      createGroundMaterial({
        baseColor: '#20262f',
        wetness,
        neonIntensity,
        fresnelPow,
        uniforms,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  // R2-C3：把地面与道路自身隐藏后渲染倒影，再按积水遮罩混回
  usePlanarReflection({
    planeY: 0,
    quality,
    hide: [groupRef],
    uniforms,
    maxStrength: 0.9,
  })

  const avenue = useMemo(() => {
    const geometry = new THREE.PlaneGeometry(AVENUE_HALF * 2, AVENUE_LENGTH)
    geometry.rotateX(-Math.PI / 2)

    const material = createGroundMaterial({
      baseColor: '#232a35',
      laneLines: true,
      wetness,
      neonIntensity,
      fresnelPow,
      uniforms,
    })

    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.y = 0.02
    return mesh
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    uniforms.uWetness.value = wetness
    uniforms.uNeon.value = neonIntensity
  }, [uniforms, wetness, neonIntensity])

  useEffect(
    () => () => {
      groundGeometry.dispose()
      groundMaterial.dispose()
      avenue.geometry.dispose()
      ;(avenue.material as THREE.Material).dispose()
    },
    [groundGeometry, groundMaterial, avenue],
  )

  useFrame((_, delta) => {
    if (!active) return
    uniforms.uTime.value += Math.min(delta, 0.05)
  })

  return (
    <group ref={groupRef}>
      <mesh
        geometry={groundGeometry}
        material={groundMaterial}
        position={[0, -0.02, 0]}
      />
      <primitive object={avenue} />
    </group>
  )
}
