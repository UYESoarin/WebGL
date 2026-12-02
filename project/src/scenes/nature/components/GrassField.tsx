import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { TERRAIN_SIZE, mulberry32, riverDistance, sampleHeight, sampleSlope } from '../terrain'

interface GrassFieldProps {
  active: boolean
  /** 植被密度倍率 0–1.5 */
  density: number
  /** 风动幅度 0–2 */
  windStrength: number
  /** 风速 0–3 */
  windSpeed: number
}

const BASE_COUNT = 15000
// 散布半径必须由地形边长推导：写死常量会在「裁到一半范围」后让草长到展台外
const SPREAD = (TERRAIN_SIZE / 2) * 0.99

/**
 * 一片「弯曲且收尖」的草叶，基部在 y=0（便于按高度做风动权重）。
 *
 * 为什么不用矩形面片：矩形草叶在近景里就是一块竖着的板，
 * 没有收尖、没有弯曲，读起来像纸片。这里用 3 段渐窄的条带，
 * 顶部向 +x 方向弯，形成草叶自然的弧线；两片交叉 90° 保证任何角度都有体积。
 */
function createBladeGeometry(): THREE.BufferGeometry {
  const rows = 4
  const heights = [0, 0.34, 0.68, 1.02]
  const widths = [0.105, 0.085, 0.052, 0.014]
  const bends = [0, 0.02, 0.085, 0.195]

  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  // 单面弯叶 + DoubleSide：随机朝向已经提供体积感，双面省一半三角形
  for (let plane = 0; plane < 1; plane += 1) {
    const base = positions.length / 3
    const alongX = plane === 0
    for (let r = 0; r < rows; r += 1) {
      const y = heights[r]
      const w = widths[r]
      const bend = bends[r]
      if (alongX) {
        positions.push(-w, y, bend, w, y, bend)
      } else {
        positions.push(bend, y, -w, bend, y, w)
      }
      uvs.push(0, r / (rows - 1), 1, r / (rows - 1))
    }
    for (let r = 0; r < rows - 1; r += 1) {
      const a = base + r * 2
      const b = a + 1
      const c = a + 2
      const d = c + 1
      indices.push(a, c, b, b, c, d)
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

/**
 * 草地（instruction/03 §3 风动 Shader 的最小实现）。
 * 顶点位移按「叶片高度」加权：根部几乎不动、叶尖摆幅最大；
 * 相位由实例位置与世界风向点积决定，因此每株草不同步。
 */
export default function GrassField({ active, density, windStrength, windSpeed }: GrassFieldProps) {
  const windUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uWindStrength: { value: windStrength },
      uWindSpeed: { value: windSpeed },
    }),
    [],
  )

  const mesh = useMemo(() => {
    const count = Math.max(0, Math.round(BASE_COUNT * density))
    const geometry = createBladeGeometry()
    const material = new THREE.MeshStandardMaterial({
      color: '#5d8a45',
      roughness: 0.88,
      metalness: 0,
      side: THREE.DoubleSide,
    })

    material.onBeforeCompile = (shader) => {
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
  float windW = smoothstep(0.0, 0.95, position.y);
  float phase = dot(instXZ, vec2(0.32, 0.24)) - uTime * uWindSpeed * 1.6;
  float sway = sin(phase) * 0.62 + sin(phase * 1.7 + 1.3) * 0.38;
  transformed.x += sway * windW * uWindStrength * 0.22;
  transformed.z += sway * windW * uWindStrength * 0.14;`,
        )
    }

    const instanced = new THREE.InstancedMesh(geometry, material, Math.max(count, 1))
    instanced.instanceMatrix.setUsage(THREE.StaticDrawUsage)
    instanced.frustumCulled = false

    const rand = mulberry32(1777)
    const dummy = new THREE.Object3D()
    let written = 0

    // 从「单叶均匀撒点」改为「成簇生长」：
    // 先选草丛中心（坡度/离水/斑块掩码决定哪里能长草），
    // 再在簇内 0.3–0.85 半径撒 4–9 片叶。这样从俯视看是草丛与空隙，
    // 而不是一层等距的针状栅栏。
    const maxClusters = Math.ceil(count / 4) + 8
    for (let c = 0; c < maxClusters && written < count; c += 1) {
      const cx = (rand() * 2 - 1) * SPREAD
      const cz = (rand() * 2 - 1) * SPREAD
      if (Math.hypot(cx, cz) > SPREAD) continue
      if (sampleSlope(cx, cz) > 0.5) continue
      // 水面与湿岸不长草
      if (riverDistance(cx, cz) < 1.4) continue
      if (sampleHeight(cx, cz) > 15) continue
      // 密度斑块：让草成片，留出裸地
      const patch = Math.sin(cx * 0.11 + 1.7) * Math.cos(cz * 0.09 - 0.6) + Math.sin((cx - cz) * 0.05)
      if (patch < -0.35) continue
      if (rand() > 0.86) continue

      const blades = 7 + Math.floor(rand() * 6)
      const radius = 0.34 + rand() * 0.62
      const baseScale = 0.85 + rand() * 0.45
      for (let b = 0; b < blades && written < count; b += 1) {
        const ang = rand() * Math.PI * 2
        const rr = Math.sqrt(rand()) * radius
        const x = cx + Math.cos(ang) * rr
        const z = cz + Math.sin(ang) * rr
        const y = sampleHeight(x, z)
        dummy.position.set(x, y - 0.03, z)
        dummy.rotation.set(0, rand() * Math.PI * 2, 0)
        const s = baseScale * (0.8 + rand() * 0.5)
        dummy.scale.set(s, s * (0.85 + rand() * 0.55), s)
        dummy.updateMatrix()
        instanced.setMatrixAt(written, dummy.matrix)
        written += 1
      }
    }
    instanced.count = written
    instanced.instanceMatrix.needsUpdate = true
    return instanced
  }, [density, windUniforms])

  useEffect(() => {
    windUniforms.uWindStrength.value = windStrength
  }, [windUniforms, windStrength])

  useEffect(() => {
    windUniforms.uWindSpeed.value = windSpeed
  }, [windUniforms, windSpeed])

  useEffect(
    () => () => {
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
      mesh.dispose()
    },
    [mesh],
  )

  useFrame((_, delta) => {
    if (!active) return
    windUniforms.uTime.value += Math.min(delta, 0.05)
  })

  return <primitive object={mesh} />
}
