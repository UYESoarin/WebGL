import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { sampleSeabedHeight } from '../terrain'

/**
 * 海草丛（R2-U4）
 *
 * 几何：一条「三角条带」叶片 —— 4 段、宽度从根部 0.06 收到叶尖 0.008，
 *   顶点色由根到梢从深绿过渡到亮黄绿（代替贴图，成本为零）。
 * 实例：按簇分布（clump），每簇 14–22 片，簇内随机角度/高度/倾斜。
 * 风动：vertex shader 里按实例世界位置取相位做正弦摆动，权重沿叶高做 pow(k, 1.7)
 *   —— 根部不动、叶尖甩得最厉害，这样才有「软」的感觉而不是整片平移。
 *
 * 为什么用 onBeforeCompile 而不是自写 ShaderMaterial：
 *   - 需要接收方向光阴影、环境光、雾与环境贴图；自写要重复一大堆 chunk，
 *     而这里只是想在标准材质的顶点阶段加一点位移。
 */

const CLUMPS = 12
const BLADES_PER_CLUMP = 18
const BLADE_HEIGHT = 2.6
const BLADE_SEGMENTS = 4

interface ClumpBlade {
  matrix: THREE.Matrix4
  color: THREE.Color
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 叶片几何：沿 +Y 方向的三角条带，根部宽度 w0，梢部宽度 w1 */
function createBladeGeometry(): THREE.BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const colors: number[] = []
  const indices: number[] = []

  const rootColor = new THREE.Color('#22402c')
  const tipColor = new THREE.Color('#7fae5c')
  const color = new THREE.Color()

  for (let i = 0; i <= BLADE_SEGMENTS; i += 1) {
    const t = i / BLADE_SEGMENTS
    const y = t * BLADE_HEIGHT
    // 轻微「S」形弯曲，让叶片不是直板
    const bend = Math.sin(t * Math.PI * 0.9) * 0.09
    const halfWidth = THREE.MathUtils.lerp(0.13, 0.012, t)

    positions.push(-halfWidth + bend, y, 0, halfWidth + bend, y, 0)
    normals.push(0, 0, 1, 0, 0, 1)
    uvs.push(0, t, 1, t)

    color.copy(rootColor).lerp(tipColor, Math.pow(t, 0.75))
    colors.push(color.r, color.g, color.b, color.r, color.g, color.b)

    if (i < BLADE_SEGMENTS) {
      const a = i * 2
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  return geometry
}

function buildBlades(scale: number): ClumpBlade[] {
  const rand = mulberry32(9917)
  const blades: ClumpBlade[] = []
  const matrix = new THREE.Matrix4()
  const position = new THREE.Vector3()
  const quaternion = new THREE.Quaternion()
  const euler = new THREE.Euler()
  const scaleVec = new THREE.Vector3()
  const color = new THREE.Color()

  const clumpCount = Math.max(4, Math.round(CLUMPS * scale))

  for (let c = 0; c < clumpCount; c += 1) {
    const angle = rand() * Math.PI * 2
    const radius = 5 + rand() * 20
    const cx = Math.cos(angle) * radius
    const cz = Math.sin(angle) * radius
    const groundY = sampleSeabedHeight(cx, cz)

    const perClump = Math.round(BLADES_PER_CLUMP * (0.8 + rand() * 0.5))
    for (let b = 0; b < perClump; b += 1) {
      const localAngle = rand() * Math.PI * 2
      const localRadius = rand() * 0.75
      position.set(
        cx + Math.cos(localAngle) * localRadius,
        groundY - 0.03,
        cz + Math.sin(localAngle) * localRadius,
      )
      // 倾斜：让叶丛向外张开
      euler.set((rand() - 0.5) * 0.42, rand() * Math.PI * 2, (rand() - 0.5) * 0.42)
      quaternion.setFromEuler(euler)
      const height = 0.55 + rand() * 0.85
      scaleVec.set(0.85 + rand() * 0.5, height, 1)
      matrix.compose(position, quaternion, scaleVec)

      // 每片叶子再给一点色差，避免整丛一个颜色
      color.setHSL(0.27 + rand() * 0.05, 0.28 + rand() * 0.12, 0.42 + rand() * 0.12)
      blades.push({ matrix: matrix.clone(), color: color.clone() })
    }
  }

  return blades
}

export interface SeagrassProps {
  /** 密度比例：0 关闭，1 全量 */
  amount?: number
  active?: boolean
}

export default function Seagrass({ amount = 0.7, active = true }: SeagrassProps) {
  const meshRef = useRef<THREE.InstancedMesh>(null)
  const timeRef = useRef(0)

  const geometry = useMemo(() => createBladeGeometry(), [])

  const material = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.02,
      side: THREE.DoubleSide,
    })
    // 风动：在标准材质的顶点阶段插入位移，保留光照/阴影/雾等所有 chunk
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = { value: 0 }
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uWindTime;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           {
             // 相位来自实例在世界里的位置：同一丛的叶片同步摆，不同丛错开
             float phase = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.3;
             float sway = sin(uWindTime * 1.05 + phase) * 0.16
                        + sin(uWindTime * 2.31 + phase * 1.7) * 0.06;
             float weight = pow(clamp(transformed.y / ${BLADE_HEIGHT.toFixed(3)}, 0.0, 1.0), 1.7);
             transformed.x += sway * weight;
             transformed.z += sway * 0.45 * weight;
           }`,
        )
      // 保存引用，useFrame 里推进时间
      ;(mat.userData as { shader?: THREE.WebGLProgramParametersWithUniforms }).shader = shader
    }
    mat.customProgramCacheKey = () => 'view-seagrass-wind-v1'
    return mat
  }, [])

  const blades = useMemo(
    () => buildBlades(Math.min(Math.max(amount, 0), 1)),
    [amount],
  )

  useEffect(() => {
    const mesh = meshRef.current
    if (!mesh) return
    mesh.count = blades.length
    for (let i = 0; i < blades.length; i += 1) {
      mesh.setMatrixAt(i, blades[i].matrix)
      mesh.setColorAt(i, blades[i].color)
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }, [blades])

  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material],
  )

  useFrame((_, delta) => {
    timeRef.current += Math.min(delta, 0.05)
    const shader = (material.userData as { shader?: { uniforms: Record<string, { value: number }> } })
      .shader
    if (shader) shader.uniforms.uWindTime.value = timeRef.current
  })

  if (!active || blades.length === 0) return null

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, Math.max(blades.length, 1)]}
      frustumCulled={false}
      receiveShadow
    />
  )
}
