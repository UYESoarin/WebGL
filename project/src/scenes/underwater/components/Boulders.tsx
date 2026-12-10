import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { createDetailNormalTexture } from '../../../engine/textures/detailNormal'
import { sampleSeabedHeight } from '../terrain'

/**
 * 礁岩（R2-U4）
 *
 * 相比原来的 `icosahedronGeometry(1,1)` 平涂石块，这里的改进有三点：
 *   1. 几何细分提到 3 级，再用确定性噪声沿法线做径向置换 —— 轮廓不再是完美多面体；
 *   2. 叠加程序化细节法线贴图（厘米级砂砾/冲刷），近看有表面质感；
 *   3. 石块底部按海床高度自动落地（而不是手调 y），避免悬空或埋进去。
 *
 * 仍是程序化占位：真正的礁岩需要雕刻模型 + 位移贴图，见 docs/ARCHITECTURE.md 第 8 节。
 */

interface BoulderSpec {
  x: number
  z: number
  radius: number
  flatten: number
  seed: number
}

const BOULDERS: readonly BoulderSpec[] = [
  { x: -6.5, z: -4, radius: 1.6, flatten: 0.7, seed: 11 },
  { x: 7.2, z: -7, radius: 2.2, flatten: 0.6, seed: 23 },
  { x: 1.5, z: -14, radius: 2.8, flatten: 0.55, seed: 37 },
  { x: -10.5, z: 3, radius: 1.9, flatten: 0.65, seed: 41 },
  { x: 12.5, z: 6.5, radius: 1.5, flatten: 0.62, seed: 53 },
]

/** 沿法线做径向置换：多个不同频率的正弦叠加，得到非重复的凹凸轮廓 */
function jitterGeometry(base: THREE.BufferGeometry, seed: number): THREE.BufferGeometry {
  const geometry = base.clone()
  const position = geometry.getAttribute('position') as THREE.BufferAttribute
  const v = new THREE.Vector3()
  const phase = seed * 0.37

  for (let i = 0; i < position.count; i += 1) {
    v.fromBufferAttribute(position, i)
    const dir = v.clone().normalize()
    const bumps =
      Math.sin(dir.x * 4.3 + phase) * Math.cos(dir.y * 3.7 - phase) * 0.10 +
      Math.sin(dir.z * 7.1 + dir.x * 2.9 + phase * 1.7) * 0.05 +
      Math.cos(dir.y * 11.3 - dir.z * 4.1) * 0.022
    v.copy(dir).multiplyScalar(1 + bumps)
    position.setXYZ(i, v.x, v.y, v.z)
  }

  position.needsUpdate = true
  geometry.computeVertexNormals()
  return geometry
}

export interface BouldersProps {
  active?: boolean
  quality?: 'low' | 'medium' | 'high'
}

export default function Boulders({ active = true, quality = 'high' }: BouldersProps) {
  const geometries = useMemo(
    () =>
      BOULDERS.map((spec) => {
        const base = new THREE.IcosahedronGeometry(1, quality === 'low' ? 1 : 3)
        return jitterGeometry(base, spec.seed)
      }),
    [quality],
  )

  const { material, dispose } = useMemo(() => {
    const normalMap = createDetailNormalTexture({ period: 6, strength: 3.2 })
    normalMap.repeat.set(3, 3)
    const mat = new THREE.MeshStandardMaterial({
      color: '#245563',
      roughness: 0.82,
      metalness: 0.06,
      normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
    })
    return {
      material: mat,
      dispose: () => {
        normalMap.dispose()
        mat.dispose()
      },
    }
  }, [])

  useEffect(
    () => () => {
      dispose()
      geometries.forEach((geometry) => geometry.dispose())
    },
    [dispose, geometries],
  )

  if (!active) return null

  return (
    <group>
      {BOULDERS.map((spec, index) => {
        const groundY = sampleSeabedHeight(spec.x, spec.z)
        // 让石块「坐」进海床一点，避免底部出现悬空缝隙
        const y = groundY - spec.radius * spec.flatten * 0.22
        return (
          <mesh
            key={spec.seed}
            geometry={geometries[index]}
            material={material}
            position={[spec.x, y, spec.z]}
            scale={[spec.radius, spec.radius * spec.flatten, spec.radius]}
            castShadow
            receiveShadow
          />
        )
      })}
    </group>
  )
}
