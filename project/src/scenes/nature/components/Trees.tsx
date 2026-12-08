import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import ContactShadows, { type ContactSpot } from '../../../engine/diorama/ContactShadows'
import { buildCrownGeometry, createCrownMaterial } from '../vegetation/crown'
import {
  TERRAIN_SIZE,
  mulberry32,
  riverCenter,
  riverQuery,
  mountainWeight,
  sampleHeight,
  sampleSlope,
} from '../terrain'

interface TreesProps {
  active: boolean
  density: number
  windStrength: number
  windSpeed: number
}


/**
 * 树（instruction/03 §2 的分布规则 + §3 风动）。
 * 分布不是均匀撒点：坡度、海拔、河谷留白、密度噪声共同决定。
 * 树干与树冠分两个 InstancedMesh（材质不同），树冠用高度加权风动。
 */
export default function Trees({ active, density, windStrength, windSpeed }: TreesProps) {
  const windUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uWindStrength: { value: windStrength },
      uWindSpeed: { value: windSpeed },
    }),
    [],
  )

  const { trunks, canopies, spots } = useMemo(() => {
    // 用户要求：草地上只要 3–5 棵树，作为尺度参照与视觉锚点，不做林带
    const count = Math.min(5, Math.max(3, Math.round(4 * Math.max(density, 0.6))))
    const rand = mulberry32(20240521)

    // 树干：冠加大后原来的 0.13/0.26 半径显得「蘑菇柄」，加粗加高一档
    const trunkGeometry = new THREE.CylinderGeometry(0.20, 0.36, 3.1, 7)
    trunkGeometry.translate(0, 1.55, 0)
    const trunkMaterial = new THREE.MeshStandardMaterial({ color: '#4b3a2c', roughness: 0.95 })

    // 树冠（P1）：不再是「一个锥体」，而是叶卡团簇——每张卡片带一个团簇球法线
    // （aBall），整团按一个球被太阳照亮；见 docs/refs/painted-valley.md 3.1。
    const canopyGeometry = buildCrownGeometry({
      crown: 2.05,
      rise: 3.5,
      clumps: 7,
      cards: 40,
      spray: 0.92,
      seed: 20240521,
    })
    // 高饱和四段色阶 + 逆光透射 + 风，全部在材质里完成（不再走 StandardMaterial）
    const canopyMaterial = createCrownMaterial()
    canopyMaterial.uniforms.uWind.value.set(0.7, 0.25, 1)

    const trunkMesh = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, Math.max(count, 1))
    const canopyMesh = new THREE.InstancedMesh(canopyGeometry, canopyMaterial, Math.max(count, 1))
    trunkMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage)
    canopyMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage)
    trunkMesh.frustumCulled = false
    canopyMesh.frustumCulled = false
    trunkMesh.castShadow = true
    trunkMesh.receiveShadow = true
    canopyMesh.castShadow = false
    canopyMesh.receiveShadow = false

    const dummy = new THREE.Object3D()
    const spots: ContactSpot[] = []
    let written = 0
    const half = TERRAIN_SIZE / 2

    // 按俯视图的四个树簇：草甸侧（+z）三个在左部、一个在右下角
    const anchors: ReadonlyArray<{ x: number; dz: number }> = [
      { x: -20, dz: 6.0 },
      { x: -13, dz: 12.0 },
      { x: -22, dz: 15.0 },
      { x: 19, dz: 17.0 },
      { x: -4, dz: 20.0 },
    ]
    for (let i = 0; i < count; i += 1) {
      const anchor = anchors[i % anchors.length]
      const zc = riverCenter(anchor.x).z
      let x = anchor.x + (rand() * 2 - 1) * 1.5
      let z = zc + anchor.dz + (rand() * 2 - 1) * 1.5
      if (Math.abs(x) > half - 3) x = Math.sign(x) * (half - 4)
      if (Math.abs(z) > half - 3) z = Math.sign(z) * (half - 4)
      const y = sampleHeight(x, z)
      const slope = sampleSlope(x, z)
      if (slope > 0.5) continue
      if (riverQuery(x, z).shore < 2) continue

      const baseScale = 2.2 + rand() * 1.0
      dummy.position.set(x, y - 0.1, z)
      dummy.rotation.set(0, rand() * Math.PI * 2, 0)
      dummy.scale.setScalar(baseScale)
      dummy.updateMatrix()
      trunkMesh.setMatrixAt(written, dummy.matrix)

      dummy.position.y = y + 2.5 * baseScale
      dummy.updateMatrix()
      canopyMesh.setMatrixAt(written, dummy.matrix)
      spots.push({ x, z, y: y + 0.04, radius: 1.05 * baseScale, strength: 0.3 })
      written += 1
    }

    trunkMesh.count = written
    canopyMesh.count = written
    trunkMesh.instanceMatrix.needsUpdate = true
    canopyMesh.instanceMatrix.needsUpdate = true
    return { trunks: trunkMesh, canopies: canopyMesh, spots }
  }, [density, windUniforms])

  useEffect(() => {
    windUniforms.uWindStrength.value = windStrength
  }, [windUniforms, windStrength])

  useEffect(() => {
    windUniforms.uWindSpeed.value = windSpeed
  }, [windUniforms, windSpeed])

  useEffect(
    () => () => {
      for (const mesh of [trunks, canopies]) {
        mesh.geometry.dispose()
        ;(mesh.material as THREE.Material).dispose()
        mesh.dispose()
      }
    },
    [trunks, canopies],
  )

  useFrame((_, delta) => {
    const crownMaterial = canopies.material as THREE.ShaderMaterial
    const crownTime = crownMaterial.uniforms.uTime
    if (crownTime) crownTime.value += Math.min(delta, 0.05)
    const crownWind = crownMaterial.uniforms.uWind
    if (crownWind) crownWind.value.set(windStrength * 0.9, windStrength * 0.35, windSpeed)
    if (!active) return
    windUniforms.uTime.value += Math.min(delta, 0.05)
  })

  /**
   * N6 林带（treeline）：山脚的一条**连续深色带**。
   *
   * 单棵散布的树做不出参照图里那种「山脚一片黑压压的林子」——那需要
   * 数量级更高的树。这里的做法是另一套更便宜的资产：单锥体（无树干、
   * 无阴影、无风动），用抖动网格铺在山脚带（mountainWeight 0.10–0.38），
   * 所有树合成 1 个 InstancedMesh、1 次 draw call。
   * 远看是林带剪影，近看仍是一棵棵锥形树，和主树林不打架。
   */
  const treeline = useMemo(() => {
    const half = TERRAIN_SIZE / 2
    const geometry = new THREE.ConeGeometry(0.62, 2.4, 6, 1)
    geometry.translate(0, 1.2, 0)
    const material = new THREE.MeshStandardMaterial({
      color: '#2f5230',
      roughness: 0.92,
      flatShading: true,
    })

    const items: { x: number; y: number; z: number; s: number; r: number }[] = []
    const rand = mulberry32(20251204)
    const step = 1.0
    for (let gx = -half + 2; gx <= half - 2; gx += step) {
      for (let gz = -half + 2; gz <= half - 2; gz += step) {
        const x = gx + (rand() - 0.5) * step * 0.9
        const z = gz + (rand() - 0.5) * step * 0.9
        if (Math.abs(x) > half - 1.6 || Math.abs(z) > half - 1.6) continue
        const q = riverQuery(x, z)
        if (q.shore < 2.4) continue
        // 山脚林带：mountainWeight 0.10–0.55 覆盖「坡刚起势 → 山腰」这一段
        // （实测垂直分布：这一段的地面高度从 0.4 一路到 18，太窄的窗口几乎选不到点）
        const mw = mountainWeight(x, z, q.d)
        if (mw < 0.10 || mw > 0.55) continue
        const slope = sampleSlope(x, z)
        if (slope > 0.72) continue
        const y = sampleHeight(x, z)
        if (y < 0.4 || y > 18) continue
        // 随机疏密：留出几处缺口，避免变成一圈整齐的绿墙
        if (rand() < 0.18) continue
        items.push({ x, y, z, s: 0.55 + rand() * 0.45, r: rand() * Math.PI * 2 })
      }
    }

    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, items.length))
    mesh.count = items.length
    const dummy = new THREE.Object3D()
    items.forEach((it, i) => {
      dummy.position.set(it.x, it.y - 0.15, it.z)
      dummy.rotation.set(0, it.r, 0)
      dummy.scale.setScalar(it.s)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.castShadow = false
    mesh.receiveShadow = true
    return { mesh, count: items.length }
  }, [density])

  return (
    <group>
      <primitive object={trunks} />
      <primitive object={canopies} />
      <primitive object={treeline.mesh} />
      <ContactShadows spots={spots} />
    </group>
  )
}
