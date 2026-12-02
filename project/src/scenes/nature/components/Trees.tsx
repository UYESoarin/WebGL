import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import ContactShadows, { type ContactSpot } from '../../../engine/diorama/ContactShadows'
import {
  FARM_CELL,
  TERRAIN_SIZE,
  farmEdgeDistance,
  farmMaskAt,
  mulberry32,
  riverQuery,
  sampleHeight,
  sampleSlope,
} from '../terrain'

interface TreesProps {
  active: boolean
  density: number
  windStrength: number
  windSpeed: number
}

const BASE_COUNT = 60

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

    // 田埂树篱：农田的边界线是「一眼能读懂这是农田」的结构线索。
    // 沿 7.5 单位田块边界断续撒树，让平原出现几条深绿线，而不是一整片绿地。
    {
      // 树篱只占总量的一小部分，避免把「林斑」的预算吃光
      const hedgeBudget = Math.max(4, Math.floor(count * 0.32))
      const hedgeHalf = TERRAIN_SIZE / 2 - 5
      for (let gx = -hedgeHalf; gx <= hedgeHalf; gx += FARM_CELL) {
        for (let gz = -hedgeHalf; gz <= hedgeHalf; gz += 6.5) {
          if (written >= hedgeBudget) break
          if (rand() > 0.52) continue
          const x = gx + (rand() - 0.5) * 1.4
          const z = gz + (rand() - 0.5) * 5.0
          if (Math.abs(x) > hedgeHalf || Math.abs(z) > hedgeHalf) continue
          if (farmEdgeDistance(x, z) > 1.6) continue
          if (farmMaskAt(x, z) < 0.45) continue
          const qh = riverQuery(x, z)
          if (qh.shore < 4) continue
          if (sampleSlope(x, z) > 0.34) continue
          const yh = sampleHeight(x, z)
          if (yh > 7 || yh < -0.5) continue
          const hs = 0.7 + rand() * 0.4
          spots.push({ x, z, y: yh + 0.04, radius: 0.9 * hs, strength: 0.26 })
          dummy.position.set(x, yh, z)
          dummy.rotation.set(0, rand() * Math.PI * 2, 0)
          dummy.scale.set(hs, hs, hs)
          dummy.updateMatrix()
          const trunkMatrix = new THREE.Matrix4().copy(dummy.matrix)
          dummy.position.y = yh + 2.6 * hs
          dummy.updateMatrix()
          trunkMesh.setMatrixAt(written * 2, trunkMatrix)
          canopyMesh.setMatrixAt(written * 2, dummy.matrix)
          const tint = 0.82 + rand() * 0.22
          color.setRGB(0.16 * tint, 0.28 * tint, 0.15 * tint)
          canopyMesh.setColorAt(written * 2, color)
          written += 1
        }
      }
    }

    // 成组生长：每次先选一个「林斑」中心，再在其周围 1.6–3.4 半径内放 2–5 棵，
    // 组与组之间留出草甸空隙。比逐棵均匀撒点更像针叶林边缘。
    const clusterCount = Math.max(1, Math.ceil(count / 3.4))
    for (let c = 0; c < clusterCount * 2 && written < count; c += 1) {
      const cx = (rand() * 2 - 1) * (half - 8)
      const cz = (rand() * 2 - 1) * (half - 8)
      if (sampleSlope(cx, cz) > 0.36) continue
      const qc = riverQuery(cx, cz)
      if (qc.shore < 2.5) continue
      // 林斑只出现在两种地方：山地侧的中低坡（针叶林），或河岸带（河岸林）
      // d<0 = 远侧山地（针叶林），d>=-3 且离河近 = 河岸林
      const mountainForest = qc.d < -3
      const riparian = qc.shore > 2.5 && qc.shore < 9 && qc.d >= -3
      if (!mountainForest && !riparian) continue
      const cy = sampleHeight(cx, cz)
      if (cy < 0.5 || cy > 15) continue
      const patch = Math.sin(cx * 0.09) * Math.cos(cz * 0.08) + Math.sin((cx + cz) * 0.05)
      if (patch < 0.15) continue

      const groupSize = 2 + Math.floor(rand() * 4)
      for (let gi = 0; gi < groupSize && written < count; gi += 1) {
        const ang = rand() * Math.PI * 2
        const rr = 1.6 + Math.sqrt(rand()) * 1.8
        const x = cx + Math.cos(ang) * rr
        const z = cz + Math.sin(ang) * rr
        if (Math.abs(x) > half - 6 || Math.abs(z) > half - 6) continue
        if (sampleSlope(x, z) > 0.38) continue
        if (riverQuery(x, z).shore < 1.5) continue
        const y = sampleHeight(x, z)
        if (y < 0.5 || y > 15) continue

        const s = 0.72 + rand() * 0.75
      dummy.position.set(x, y - 0.1, z)
      dummy.rotation.set(0, rand() * Math.PI * 2, 0)
      dummy.scale.setScalar(s)
      dummy.updateMatrix()
        trunkMesh.setMatrixAt(written, dummy.matrix)

        dummy.position.y = y + 2.55 * s
        dummy.updateMatrix()
        canopyMesh.setMatrixAt(written, dummy.matrix)
        // 少量色差，避免「一片同色」
        color.setHSL(0.27 + rand() * 0.05, 0.34 + rand() * 0.14, 0.24 + rand() * 0.09)
        canopyMesh.setColorAt(written, color)
        // 树脚下的接触阴影（贴地形高度，半径随树体缩放）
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

  return (
    <group>
      <primitive object={trunks} />
      <primitive object={canopies} />
      <ContactShadows spots={spots} />
    </group>
  )
}
