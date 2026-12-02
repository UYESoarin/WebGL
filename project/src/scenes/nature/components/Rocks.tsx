import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { TERRAIN_SIZE, mulberry32, riverQuery, sampleHeight, sampleSlope } from '../terrain'

interface RocksProps {
  /** 密度倍率（0 时只剩极少量河石） */
  density: number
  /** 0/1 是否输出颜色变化（低画质可关） */
  colored?: boolean
}

/**
 * 散落岩石（1 个 InstancedMesh = 1 draw call）。
 *
 * 与树的分布逻辑互补：树喜欢缓坡+高处，岩石偏陡坡、林线以上与河岸——
 * 这样「同一片地形」在不同高度上读起来才有层次。
 */
export default function Rocks({ density, colored = true }: RocksProps) {
  const BASE_COUNT = 48
  const half = TERRAIN_SIZE / 2

  const mesh = useMemo(() => {
    const count = Math.max(1, Math.round(BASE_COUNT * density))
    const geometry = new THREE.IcosahedronGeometry(1, 0)
    const material = new THREE.MeshStandardMaterial({
      color: '#8d8a83',
      roughness: 0.94,
      metalness: 0.02,
      flatShading: true,
    })
    const instanced = new THREE.InstancedMesh(geometry, material, count)
    instanced.instanceMatrix.setUsage(THREE.StaticDrawUsage)
    instanced.frustumCulled = false
    instanced.castShadow = true
    instanced.receiveShadow = true

    const rand = mulberry32(913)
    const dummy = new THREE.Object3D()
    const color = new THREE.Color()
    let written = 0

    for (let i = 0; i < count * 6 && written < count; i += 1) {
      const x = (rand() * 2 - 1) * (half - 6)
      const z = (rand() * 2 - 1) * (half - 6)
      const slope = sampleSlope(x, z)
      const q = riverQuery(x, z)
      const riverDist = Math.abs(q.shore)
      const y = sampleHeight(x, z)

      // 陡坡成堆的碎石 / 河岸卵石 / 山腰裸岩与山脊碎石；平地几乎不放
      const steep = slope > 0.42 ? 0.75 : 0
      const bank = riverDist < 7 ? 0.55 * (1 - riverDist / 7) : 0
      const high = y > 11 ? 0.4 : 0
      // 山坡点缀：山的裙裾到岩壁之间，石头比平地明显多（读作坡积物）
      const onSlope = y > 3.5 ? Math.min(0.5, 0.16 + slope * 0.45) : 0
      const chance = steep + bank + high + onSlope + 0.04
      if (rand() > chance) continue

      const s = 0.22 + Math.pow(rand(), 2.2) * (0.5 + slope * 1.6)
      dummy.position.set(x, y - s * 0.35, z)
      dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI)
      dummy.scale.set(s * (0.8 + rand() * 0.5), s * (0.5 + rand() * 0.4), s * (0.8 + rand() * 0.5))
      dummy.updateMatrix()
      instanced.setMatrixAt(written, dummy.matrix)

      if (colored) {
        color.setHSL(0.09 + rand() * 0.03, 0.06 + rand() * 0.06, 0.34 + rand() * 0.16)
        instanced.setColorAt(written, color)
      }
      written += 1
    }

    instanced.count = written
    instanced.instanceMatrix.needsUpdate = true
    if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true
    return instanced
  }, [density, colored, half])

  useEffect(
    () => () => {
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
    },
    [mesh],
  )

  return <primitive object={mesh} />
}
