import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import ContactShadows, { type ContactSpot } from '../../../engine/diorama/ContactShadows'
import { buildCrownGeometry, createCrownMaterial } from '../vegetation/crown'
import {
  TERRAIN_SIZE,
  mulberry32,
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

const BASE_COUNT = 104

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
    const count = Math.max(0, Math.round(BASE_COUNT * density))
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

    // 成组生长：先选一个「林斑」中心，再在其周围 1.6–3.4 半径内放 2–5 棵。
    // 分四类生境（按用户要求补足「草场边缘 / 山脚」并给山坡加点缀）：
    //   1. foot   山脚林带：山坡刚起势的裙裾（mountainWeight 0.05–0.30）
    //   2. rim    草场边缘：平原靠近切片边缘的一圈（形成林缘收口）
    //   3. slope  山坡点缀：中高坡的稀疏针叶（小尺寸、低密度）
    //   4. riparian 河岸林：贴河的两岸
    type Zone = 'foot' | 'rim' | 'slope' | 'riparian'
    // 崖顶台地是这幅地形的主体林带（占三成三），河岸阔叶次之，
    // 草坪边缘一圈收口，崖脚倒石锥上只留零星小树。
    const ZONE_ORDER: readonly Zone[] = [
      'slope', 'slope', 'slope', 'riparian', 'riparian', 'rim', 'rim', 'foot', 'foot',
    ]

    const pickCenter = (zone: Zone): { cx: number; cz: number } | null => {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const cx = (rand() * 2 - 1) * (half - 4)
        const cz = (rand() * 2 - 1) * (half - 4)
        const qc = riverQuery(cx, cz)
        if (qc.shore < 1.6) continue
        const slope = sampleSlope(cx, cz)
        const y = sampleHeight(cx, cz)
        if (y < 0.2) continue
        const mw = mountainWeight(cx, cz, qc.d)
        const edge = Math.max(Math.abs(cx), Math.abs(cz))
        const rimDist = half - edge

        if (zone === 'foot') {
          // 崖脚倒石锥：碎石坡上偶尔能站住的小树（光照差、土层薄）
          if (mw < 0.05 || mw > 0.55) continue
          if (slope > 0.8) continue
          if (qc.shore > 6) continue
          if (y > 4.5) continue
          return { cx, cz }
        }
        if (zone === 'rim') {
          // 草场边缘：平原侧靠近切片边界的一圈（避免贴到切面，留 2 单位）
          // 平原边缘：从切片边界内 1.2 到 9 单位的一整圈都算（原来只 1.8–6，
          // 于是最外沿留出一条光秃秃的带状区域）
          if (rimDist > 9 || rimDist < 1.2) continue
          if (mw > 0.14) continue
          if (slope > 0.34) continue
          return { cx, cz }
        }
        if (zone === 'slope') {
          // 崖顶台地：排水好、风大，针叶林连片（崖面本身太陡，长不住）
          if (mw < 0.55) continue
          if (slope > 0.45) continue
          if (y < 2.5 || y > 13) continue
          return { cx, cz }
        }
        // 河岸阔叶林：只长在草坪侧的河漫滩上
        if (qc.shore > 8.5) continue
        if (slope > 0.4) continue
        if (y > 3) continue
        return { cx, cz }
      }
      return null
    }

    const clusterCount = Math.max(1, Math.ceil(count / 3.4))
    for (let c = 0; c < clusterCount * 3 && written < count; c += 1) {
      const zone = ZONE_ORDER[c % ZONE_ORDER.length]
      const center = pickCenter(zone)
      if (!center) continue
      const { cx, cz } = center
      const groupSize = zone === 'slope' ? 1 + Math.floor(rand() * 3) : 2 + Math.floor(rand() * 4)
      for (let gi = 0; gi < groupSize && written < count; gi += 1) {
        const ang = rand() * Math.PI * 2
        const rr = zone === 'slope' ? 0.8 + Math.sqrt(rand()) * 1.4 : 1.4 + Math.sqrt(rand()) * 2.0
        const x = cx + Math.cos(ang) * rr
        const z = cz + Math.sin(ang) * rr
        if (Math.abs(x) > half - 2.5 || Math.abs(z) > half - 2.5) continue
        // 草场中心留空：平原侧靠近场景中心的位置不放树，保住「敞亮的草甸」
        const mwHere = mountainWeight(x, z, riverQuery(x, z).d)
        if (mwHere < 0.12 && Math.hypot(x, z) < half * 0.52) continue
        const slope = sampleSlope(x, z)
        if (slope > (zone === 'slope' ? 0.5 : zone === 'foot' ? 0.85 : 0.42)) continue
        if (riverQuery(x, z).shore < 1.2) continue
        const y = sampleHeight(x, z)
        if (y < 0.2 || y > 14) continue

        // 用户要求：平原上的树挪到场景边缘——平原内部（离切线 > 9）一律不长树，
        // 只有「边缘一圈 + 山脚 + 河岸 + 山坡」有树。这样平原中央保持开阔的草场，
        // 林的边界由切片边缘收口。
        const rimDist = half - Math.max(Math.abs(x), Math.abs(z))
        if (zone !== 'slope' && zone !== 'foot' && rimDist > 9) continue

        // 山坡上的树更小（高海拔/风大）；平原与边缘的整体放大一档
        // （用户反馈：平原树木偏小）
        let baseScale = 1.0 + rand() * 0.7
        if (zone === 'slope') baseScale = 1.0 + rand() * 0.55
        else if (zone === 'foot') baseScale = 0.7 + rand() * 0.45
        else if (zone === 'rim') baseScale = 1.1 + rand() * 0.7
        const s = baseScale
        dummy.position.set(x, y - 0.1, z)
        dummy.rotation.set(0, rand() * Math.PI * 2, 0)
        dummy.scale.setScalar(s)
        dummy.updateMatrix()
        trunkMesh.setMatrixAt(written, dummy.matrix)

        dummy.position.y = y + 2.5 * s
        dummy.updateMatrix()
        canopyMesh.setMatrixAt(written, dummy.matrix)
        spots.push({ x, z, y: y + 0.04, radius: 1.05 * s, strength: 0.3 })
        written += 1
      }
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
