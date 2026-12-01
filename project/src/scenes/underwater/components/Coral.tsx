import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { sampleSeabedHeight } from '../terrain'

/**
 * 珊瑚丛（R2-U4）
 *
 * 几何：一次递归生成「分形分支」——每根枝干是一条 unit cone（底面在原点、朝 +Y），
 * 子枝从父枝顶部按固定张角分叉、长度衰减。所有枝干汇总成一个 InstancedMesh，
 * 因此 40 丛珊瑚仍然只有 1 个 draw call。
 *
 * 为什么不用合并几何（BufferGeometryUtils.mergeGeometries）：
 *   - 合并后无法再用实例化做「每丛不同随机种子」，内存也会随珊瑚数量线性增长；
 *   - 实例化 + 每实例矩阵（旋转/缩放）天然表达枝干，且 CPU 只在挂载时算一次。
 *
 * 局限：枝干是锥体，近看仍是「棍子」；真正的珊瑚需要置换贴图或细分曲面，
 * 见 docs/ROADMAP.md R2-U4 的后续项。
 */

const CORAL_COUNT = 42

interface Segment {
  position: THREE.Vector3
  quaternion: THREE.Quaternion
  thickness: number
  length: number
}

interface CoralInstance {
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

const UP = new THREE.Vector3(0, 1, 0)

/** 在给定位置上，沿「向上偏一点随机」的方向生长一段，返回端点 */
function growSegment(
  base: THREE.Vector3,
  direction: THREE.Vector3,
  length: number,
  thickness: number,
  out: Segment[],
): THREE.Vector3 {
  const dir = direction.clone().normalize()
  const quaternion = new THREE.Quaternion().setFromUnitVectors(UP, dir)
  out.push({ position: base.clone(), quaternion, thickness, length })
  return base.clone().addScaledVector(dir, length)
}

/**
 * 递归分叉：depth 0 是主干，最多到 depth 3。
 * 每个节点派 2 个（少数 3 个）子枝，张角 30°–55°，长度 ×0.62、粗细 ×0.55。
 */
function buildCoral(rand: () => number, size: number, out: Segment[]): void {
  const trunkLength = size * (0.9 + rand() * 0.5)
  const trunkThickness = size * 0.13
  const start = new THREE.Vector3(0, 0, 0)

  const rootDir = new THREE.Vector3(
    (rand() - 0.5) * 0.18,
    1,
    (rand() - 0.5) * 0.18,
  )
  const tip = growSegment(start, rootDir, trunkLength, trunkThickness, out)

  const recurse = (
    base: THREE.Vector3,
    direction: THREE.Vector3,
    length: number,
    thickness: number,
    depth: number,
  ): void => {
    if (depth >= 3) return
    const branches = rand() > 0.75 ? 3 : 2
    for (let i = 0; i < branches; i += 1) {
      // 在父方向上绕任意轴偏转 30°–55°，再随机转一圈方位角
      const tilt = (0.52 + rand() * 0.44) * (i === 0 ? 1 : -1)
      const spin = rand() * Math.PI * 2
      const childDir = direction
        .clone()
        .applyAxisAngle(new THREE.Vector3(Math.cos(spin), 0, Math.sin(spin)), tilt)
        .normalize()
      const childLength = length * (0.52 + rand() * 0.22)
      const childThickness = thickness * 0.58
      const childTip = growSegment(base, childDir, childLength, childThickness, out)
      recurse(childTip, childDir, childLength, childThickness, depth + 1)
    }
  }

  recurse(tip, rootDir.normalize(), trunkLength, trunkThickness, 0)
}

const CORAL_PALETTE = ['#c9745f', '#b45f86', '#d9a066', '#9c6b8e'] as const

function buildInstances(count: number): CoralInstance[] {
  const rand = mulberry32(20240611)
  const instances: CoralInstance[] = []
  const matrix = new THREE.Matrix4()
  const color = new THREE.Color()
  const scaleVec = new THREE.Vector3()
  const segments: Segment[] = []

  let placed = 0
  let guard = 0
  while (placed < count && guard < count * 40) {
    guard += 1
    // 分布在中心到外圈的环带里，避开最外缘（那里是展台侧壁）
    const angle = rand() * Math.PI * 2
    const radius = 6 + rand() * 19
    const x = Math.cos(angle) * radius
    const z = Math.sin(angle) * radius

    // 坡度过滤：珊瑚长在相对平缓的礁面上
    const h = sampleSeabedHeight(x, z)
    const dx = sampleSeabedHeight(x + 1, z) - h
    const dz = sampleSeabedHeight(x, z + 1) - h
    const slope = Math.hypot(dx, dz)
    if (slope > 0.85) continue

    segments.length = 0
    const size = 0.7 + rand() * 1.5
    buildCoral(rand, size, segments)
    if (segments.length === 0) continue

    const baseColor = new THREE.Color(CORAL_PALETTE[Math.floor(rand() * CORAL_PALETTE.length)])
    const origin = new THREE.Vector3(x, h - 0.06, z)

    for (const segment of segments) {
      scaleVec.set(segment.thickness, segment.length, segment.thickness)
      matrix.compose(
        origin.clone().add(segment.position),
        segment.quaternion,
        scaleVec,
      )
      // 越靠枝梢越亮一点，模拟珊瑚尖端受光
      const tipness = 1 - segment.length / (size * 1.4)
      color.copy(baseColor).multiplyScalar(0.85 + tipness * 0.4)
      instances.push({ matrix: matrix.clone(), color: color.clone() })
    }
    placed += 1
  }

  return instances
}

export interface CoralProps {
  /** 数量比例：0 关闭，1 全量 */
  amount?: number
  active?: boolean
}

export default function Coral({ amount = 0.6, active = true }: CoralProps) {
  const meshRef = useRef<THREE.InstancedMesh>(null)

  // 几何：unit cone，底面在原点，沿 +Y 生长；实例矩阵负责摆位/朝向/粗细长度
  const geometry = useMemo(() => {
    const geo = new THREE.ConeGeometry(0.5, 1, 6, 1, true)
    geo.translate(0, 0.5, 0)
    return geo
  }, [])

  const material = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.72,
        metalness: 0.04,
        flatShading: true,
        side: THREE.DoubleSide,
      }),
    [],
  )

  const instances = useMemo(() => {
    const count = Math.round(CORAL_COUNT * Math.min(Math.max(amount, 0), 1))
    return count > 0 ? buildInstances(Math.min(count, CORAL_COUNT)) : []
  }, [amount])

  // 写实例矩阵 + 颜色（只在 amount 变化时执行一次）
  useEffect(() => {
    const mesh = meshRef.current
    if (!mesh) return
    mesh.count = instances.length
    for (let i = 0; i < instances.length; i += 1) {
      mesh.setMatrixAt(i, instances[i].matrix)
      mesh.setColorAt(i, instances[i].color)
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }, [instances])

  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material],
  )

  if (!active || instances.length === 0) return null

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, Math.max(instances.length, 1)]}
      frustumCulled={false}
      castShadow
      receiveShadow
    />
  )
}
