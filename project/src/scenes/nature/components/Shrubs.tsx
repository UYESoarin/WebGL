import { useEffect, useMemo } from 'react'
import { useFbxGeometry } from '../useFbxModel'
import * as THREE from 'three'
import { TERRAIN_SIZE, mountainWeight, mulberry32, riverQuery, sampleHeight, sampleSlope } from '../terrain'

interface ShrubsProps {
  density: number
}

/**
 * 灌木丛（B2 的「中层植被」，1 draw call）。
 *
 * 层次分工：草（贴地）→ 灌木（0.5–1.2m）→ 树（3–5m）→ 岩（陡坡/高处）。
 * 只放在缓坡草甸、离河道有距离的位置，形成林缘的低矮植被带。
 */
export default function Shrubs({ density }: ShrubsProps) {
  const BASE_COUNT = 80
  const half = TERRAIN_SIZE / 2

  // 灌木改用外部低模「Plant」资产（合并成单几何 → 仍是一次 InstancedMesh）
  const fbxGeometry = useFbxGeometry('/models/nature/Plant_1.fbx', { axis: 'y', size: 2.0 }, '#4c6b3a')

  const mesh = useMemo(() => {
    const count = Math.max(1, Math.round(BASE_COUNT * density))
    const geometry = fbxGeometry ?? new THREE.IcosahedronGeometry(1, 1)
    if (!fbxGeometry) geometry.scale(1, 0.62, 1)
    const material = new THREE.MeshStandardMaterial({
      color: '#4c6b3a',
      roughness: 0.92,
      metalness: 0,
      flatShading: true,
    })
    const instanced = new THREE.InstancedMesh(geometry, material, count)
    instanced.instanceMatrix.setUsage(THREE.StaticDrawUsage)
    instanced.frustumCulled = false
    instanced.castShadow = true
    instanced.receiveShadow = true

    const rand = mulberry32(3301)
    const dummy = new THREE.Object3D()
    const color = new THREE.Color()
    let written = 0

    for (let i = 0; i < count * 5 && written < count; i += 1) {
      const x = (rand() * 2 - 1) * (half - 4)
      const z = (rand() * 2 - 1) * (half - 4)
      const y = sampleHeight(x, z)
      const slope = sampleSlope(x, z)
      const onMountain = mountainWeight(x, z, riverQuery(x, z).d) > 0.25
      // 山坡灌丛：坡度可放宽到 0.5、海拔到 18，但更稀更小（读作高山灌丛）
      if (slope > (onMountain ? 0.5 : 0.34)) continue
      const qs = riverQuery(x, z)
      if (qs.d > -1.2 || qs.shore < 2.0) continue
      if (y < -0.4 || y > (onMountain ? 21 : 4)) continue
      // 成片分布：与树的密度掩码错开相位，形成林缘灌木带
      const patch = Math.sin(x * 0.13 + 1.1) * Math.cos(z * 0.11 - 0.6)
      if (patch < -0.15) continue
      if (rand() > (onMountain ? 0.34 : 0.66)) continue

      // 用户要求：其他植被尺寸一并放大（约 2 倍）
      const s = 0.7 + rand() * 1.0
      dummy.position.set(x, y + s * 0.28, z)
      dummy.rotation.set(0, rand() * Math.PI * 2, 0)
      dummy.scale.set(s * (0.85 + rand() * 0.4), s * (0.6 + rand() * 0.3), s * (0.85 + rand() * 0.4))
      dummy.updateMatrix()
      instanced.setMatrixAt(written, dummy.matrix)
      // 统一风格：灌木也走高饱和（深绿→青绿之间），与草/树的色阶同源
      color.setHSL(0.21 + rand() * 0.07, 0.52 + rand() * 0.26, 0.17 + rand() * 0.11)
      instanced.setColorAt(written, color)
      written += 1
    }

    instanced.count = written
    instanced.instanceMatrix.needsUpdate = true
    if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true
    return instanced
  }, [density, half, fbxGeometry])

  useEffect(
    () => () => {
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
    },
    [mesh],
  )

  return <primitive object={mesh} />
}
