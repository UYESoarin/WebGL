import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import ContactShadows, { type ContactSpot } from '../../../engine/diorama/ContactShadows'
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

const BASE_COUNT = 78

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

    const trunkGeometry = new THREE.CylinderGeometry(0.13, 0.26, 2.6, 6)
    trunkGeometry.translate(0, 1.3, 0)
    const trunkMaterial = new THREE.MeshStandardMaterial({ color: '#4b3a2c', roughness: 0.95 })

    // 树冠：三层锥体堆叠（base 在 y=0，便于风动按高度加权）
    const canopyGeometry = new THREE.ConeGeometry(1.35, 3.4, 12, 4)
    canopyGeometry.translate(0, 1.7, 0)
    // R2-N2：把规则圆锥改造成「有剪影变化」的树冠——
    // 按环绕角与高度做两层正弦扰动，径向缩放 + 轻微纵向起伏，
    // 轮廓不再是一圈完美圆，远看能读出针叶树的锯齿感。
    {
      const pos = canopyGeometry.attributes.position as THREE.BufferAttribute
      for (let vi = 0; vi < pos.count; vi += 1) {
        const x = pos.getX(vi)
        const y = pos.getY(vi)
        const z = pos.getZ(vi)
        const ang = Math.atan2(z, x)
        // 越靠近树冠中部扰动越强，尖端与底部收敛
        const band = Math.max(0, 1 - Math.abs(y - 1.7) / 1.9)
        const n = Math.sin(ang * 3.1 + y * 1.7) * 0.5 + Math.sin(ang * 5.7 - y * 2.3) * 0.3
        const r = Math.hypot(x, z)
        if (r > 1e-3) {
          const k = 1 + n * 0.18 * band
          pos.setX(vi, x * k)
          pos.setZ(vi, z * k)
        }
        pos.setY(vi, y + Math.sin(ang * 4.3 + 1.7) * 0.14 * band)
      }
      pos.needsUpdate = true
      canopyGeometry.computeVertexNormals()
    }
    const canopyMaterial = new THREE.MeshStandardMaterial({
      color: '#3f6b35',
      roughness: 0.85,
      flatShading: true,
    })
    canopyMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = windUniforms.uTime
      shader.uniforms.uWindStrength = windUniforms.uWindStrength
      shader.uniforms.uWindSpeed = windUniforms.uWindSpeed
      shader.vertexShader =
        /* glsl */ `
uniform float uTime;
uniform float uWindStrength;
uniform float uWindSpeed;
` + shader.vertexShader.replace(
          '#include <begin_vertex>',
          /* glsl */ `#include <begin_vertex>
  #ifdef USE_INSTANCING
    vec2 instXZ = instanceMatrix[3].xz;
  #else
    vec2 instXZ = vec2(0.0);
  #endif
  float canopyW = smoothstep(0.0, 3.2, position.y);
  float phase = dot(instXZ, vec2(0.2, 0.16)) - uTime * uWindSpeed * 1.15;
  float sway = sin(phase) * 0.7 + sin(phase * 1.9 + 0.7) * 0.3;
  transformed.x += sway * canopyW * uWindStrength * 0.16;
  transformed.z += sway * canopyW * uWindStrength * 0.11;`,
        )
    }

    const trunkMesh = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, Math.max(count, 1))
    const canopyMesh = new THREE.InstancedMesh(canopyGeometry, canopyMaterial, Math.max(count, 1))
    trunkMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage)
    canopyMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage)
    trunkMesh.frustumCulled = false
    canopyMesh.frustumCulled = false
    trunkMesh.castShadow = true
    trunkMesh.receiveShadow = true
    canopyMesh.castShadow = true
    canopyMesh.receiveShadow = true

    const dummy = new THREE.Object3D()
    const color = new THREE.Color()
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
    const ZONE_ORDER: readonly Zone[] = ['foot', 'foot', 'foot', 'rim', 'rim', 'slope', 'slope', 'riparian']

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
          // 山脚裙裾：坡刚起势、坡度还不陡的位置
          if (mw < 0.03 || mw > 0.40) continue
          if (slope > 0.55) continue
          return { cx, cz }
        }
        if (zone === 'rim') {
          // 草场边缘：平原侧靠近切片边界的一圈（避免贴到切面，留 2 单位）
          if (rimDist > 6 || rimDist < 1.8) continue
          if (mw > 0.14) continue
          if (slope > 0.34) continue
          return { cx, cz }
        }
        if (zone === 'slope') {
          // 山坡点缀：中高坡、能站住树的缓台
          if (mw < 0.30 || mw > 0.86) continue
          if (slope > 0.62) continue
          if (y > 24) continue
          return { cx, cz }
        }
        // 河岸林
        if (qc.shore > 8.5) continue
        if (slope > 0.4) continue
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
        if (slope > (zone === 'slope' ? 0.7 : 0.42)) continue
        if (riverQuery(x, z).shore < 1.2) continue
        const y = sampleHeight(x, z)
        if (y < 0.2 || y > 25) continue

        // 山坡上的树更小（高海拔/风大），山脚与边缘的是正常尺寸
        const baseScale = zone === 'slope' ? 0.5 + rand() * 0.35 : 0.72 + rand() * 0.75
        const s = baseScale
        dummy.position.set(x, y - 0.1, z)
        dummy.rotation.set(0, rand() * Math.PI * 2, 0)
        dummy.scale.setScalar(s)
        dummy.updateMatrix()
        trunkMesh.setMatrixAt(written, dummy.matrix)

        dummy.position.y = y + 2.55 * s
        dummy.updateMatrix()
        canopyMesh.setMatrixAt(written, dummy.matrix)
        color.setHSL(0.27 + rand() * 0.05, 0.34 + rand() * 0.14, 0.24 + rand() * 0.09)
        canopyMesh.setColorAt(written, color)
        spots.push({ x, z, y: y + 0.04, radius: 1.05 * s, strength: 0.3 })
        written += 1
      }
    }

    trunkMesh.count = written
    canopyMesh.count = written
    trunkMesh.instanceMatrix.needsUpdate = true
    canopyMesh.instanceMatrix.needsUpdate = true
    if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true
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
