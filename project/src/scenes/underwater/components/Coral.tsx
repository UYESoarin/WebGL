import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { sampleSeabedHeight } from '../terrain'
import {
  buildBranchSegments,
  createMassiveCoralGeometry,
  type CoralSegment,
} from '../assets/placeholderCoral'

/**
 * 珊瑚 / 礁盘（V1-U 重做）
 *
 * 方案要求：珊瑚要「扎根在礁石上」，并把块状珊瑚与枝状珊瑚区分开，
 * 让礁区形成「块状礁盘垫底 + 枝状珊瑚点缀」的高低层次，而不是散落的枯枝。
 *
 * 两种形态各一个 InstancedMesh（共 2 draw call）：
 *   - branch：递归分叉枝段，每段一个实例（旋转/缩放表达枝干）
 *   - massive：矮墩状礁盘，每丛一个实例，提供体积与落影
 *
 * 分布规则（可解释，不是均匀撒点）：
 *   - 只在「礁区」出现：海床高度高于基准线（−3.4）的隆起步，且坡度不过陡；
 *   - 块状礁盘偏平坦、偏高处；枝状珊瑚偏礁缘（坡度中等、高度中等）；
 *   - 每丛之间用拒绝采样保证最小间距，形成「群落 + 空隙」。
 */

/** 生态件整体放大：与鱼群同比例（个体 ≈ 1/8 场景），否则珊瑚只是地面碎屑 */
const ECO_SCALE = 2.0
const BASE_BRANCH_CLUSTERS = 12
const BASE_MASSIVE_CLUSTERS = 9
/** 海床基准高度（terrain.ts baseHeight） */
const SEABED_BASE = -3.4
/** 礁区下界：低于此高度视为沙地，不长珊瑚 */
const REEF_MIN_HEIGHT = SEABED_BASE + 0.35

interface InstanceData {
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

function slopeAt(x: number, z: number): number {
  const h = sampleSeabedHeight(x, z)
  const dx = sampleSeabedHeight(x + 1, z) - h
  const dz = sampleSeabedHeight(x, z + 1) - h
  return Math.hypot(dx, dz)
}

const BRANCH_PALETTE = ['#d98a6a', '#c76e94', '#e0a878', '#a9709a'] as const
const MASSIVE_PALETTE = ['#b98a72', '#9c7f74', '#a89a76', '#8f7f86'] as const

interface ClusterSpec {
  x: number
  z: number
  height: number
  scale: number
  yaw: number
}

/** 在礁区里按「最小间距 + 坡度/高度约束」找位置 */
function placeClusters(
  rand: () => number,
  count: number,
  minDistance: number,
  accept: (slope: number, height: number) => boolean,
): ClusterSpec[] {
  const placed: ClusterSpec[] = []
  let guard = 0
  while (placed.length < count && guard < count * 90) {
    guard += 1
    const angle = rand() * Math.PI * 2
    const radius = 4.5 + rand() * 17
    const x = Math.cos(angle) * radius
    const z = Math.sin(angle) * radius
    const height = sampleSeabedHeight(x, z)
    if (height < REEF_MIN_HEIGHT) continue
    const slope = slopeAt(x, z)
    if (!accept(slope, height)) continue

    let tooClose = false
    for (const other of placed) {
      if (Math.hypot(other.x - x, other.z - z) < minDistance) {
        tooClose = true
        break
      }
    }
    if (tooClose) continue

    placed.push({
      x,
      z,
      height,
      scale: 0.75 + rand() * 0.9,
      yaw: rand() * Math.PI * 2,
    })
  }
  return placed
}

function buildBranchInstances(clusters: ClusterSpec[]): InstanceData[] {
  const rand = mulberry32(20240611)
  const instances: InstanceData[] = []
  const matrix = new THREE.Matrix4()
  const color = new THREE.Color()
  const scaleVec = new THREE.Vector3()
  const segments: CoralSegment[] = []

  const pale = new THREE.Color()

  for (const cluster of clusters) {
    // 一个珊瑚集群里放 2–3 丛，互相错开位置与朝向：
    // 单丛看起来永远像一株标本，成簇之后才像「礁盘上长了一片」。
    const colonies = 2 + (rand() > 0.62 ? 1 : 0)
    const clusterColor = new THREE.Color(
      BRANCH_PALETTE[Math.floor(rand() * BRANCH_PALETTE.length)],
    )
    const clusterQuat = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      cluster.yaw,
    )

    for (let c = 0; c < colonies; c += 1) {
      segments.length = 0
      const colonySize = (0.5 + rand() * 0.7) * ECO_SCALE * (c === 0 ? 1 : 0.72)
      buildBranchSegments(rand, colonySize, segments)
      if (segments.length === 0) continue

      // 每丛略偏一点色相，避免整片同色
      const baseColor = clusterColor.clone().offsetHSL((rand() - 0.5) * 0.03, 0, (rand() - 0.5) * 0.06)
      const offAng = (c / colonies) * Math.PI * 2 + rand() * 0.6
      const offR = c === 0 ? 0 : (0.35 + rand() * 0.55) * ECO_SCALE
      const origin = new THREE.Vector3(
        cluster.x + Math.cos(offAng) * offR,
        cluster.height - 0.08,
        cluster.z + Math.sin(offAng) * offR,
      )

      // 枝段最粗值用来做「从根到梢」的归一化：梢部更亮更浅
      let thickMax = 0
      for (const seg of segments) thickMax = Math.max(thickMax, seg.thickness)
      const invThick = 1 / Math.max(thickMax, 1e-4)

      for (const segment of segments) {
        scaleVec.set(segment.thickness, segment.length, segment.thickness)
        const pos = origin.clone().add(segment.position.clone().applyQuaternion(clusterQuat))
        matrix.compose(
          pos,
          segment.quaternion.clone().premultiply(clusterQuat),
          scaleVec,
        )
        // 根深梢浅：real 珊瑚的尖端常年受光、组织更薄，颜色比根部浅一档
        const tipness = THREE.MathUtils.clamp(1 - segment.thickness * invThick, 0, 1)
        pale.copy(baseColor).lerp(new THREE.Color('#f0d6c8'), tipness * 0.42)
        pale.multiplyScalar(0.86 + tipness * 0.3)
        color.copy(pale)
        instances.push({ matrix: matrix.clone(), color: color.clone() })
      }
    }
  }
  return instances
}

function buildMassiveInstances(clusters: ClusterSpec[]): InstanceData[] {
  const rand = mulberry32(77123)
  const instances: InstanceData[] = []
  const matrix = new THREE.Matrix4()
  const quat = new THREE.Quaternion()
  const scale = new THREE.Vector3()
  const color = new THREE.Color()

  for (const cluster of clusters) {
    const radius = (0.55 + cluster.scale * 0.6) * 1.9
    // 矮墩：横向放大、纵向压扁，贴地
    scale.set(radius, radius * (0.55 + rand() * 0.25), radius * (0.85 + rand() * 0.3))
    quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), cluster.yaw)
    matrix.compose(
      new THREE.Vector3(cluster.x, cluster.height - 0.06, cluster.z),
      quat,
      scale,
    )
    color.set(MASSIVE_PALETTE[Math.floor(rand() * MASSIVE_PALETTE.length)])
    color.offsetHSL((rand() - 0.5) * 0.03, 0, (rand() - 0.5) * 0.05)
    instances.push({ matrix: matrix.clone(), color: color.clone() })
  }
  return instances
}

export interface CoralProps {
  /** 数量比例：0 关闭，1 全量 */
  amount?: number
  active?: boolean
}

export default function Coral({ amount = 0.6, active = true }: CoralProps) {
  const branchMeshRef = useRef<THREE.InstancedMesh>(null)
  const massiveMeshRef = useRef<THREE.InstancedMesh>(null)

  // 枝状珊瑚的枝段几何：底面在原点、沿 +Y 生长（实例矩阵负责摆位）
  const branchGeometry = useMemo(() => {
    const geo = new THREE.ConeGeometry(0.5, 1, 6, 1, true)
    geo.translate(0, 0.5, 0)
    return geo
  }, [])

  const branchMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.78,
        metalness: 0.02,
        flatShading: true,
        side: THREE.DoubleSide,
      }),
    [],
  )

  const massiveGeometry = useMemo(() => createMassiveCoralGeometry(), [])

  const massiveMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.86,
        metalness: 0.02,
        flatShading: true,
      }),
    [],
  )

  const { branchInstances, massiveInstances } = useMemo(() => {
    const ratio = Math.min(Math.max(amount, 0), 1)
    const branchCount = Math.round(BASE_BRANCH_CLUSTERS * ratio)
    const massiveCount = Math.round(BASE_MASSIVE_CLUSTERS * ratio)
    if (branchCount === 0 && massiveCount === 0) {
      return { branchInstances: [], massiveInstances: [] }
    }
    const rand = mulberry32(99137)

    // 块状礁盘：偏平坦、偏高处（礁盘主体）
    const massiveClusters = placeClusters(
      rand,
      massiveCount,
      2.6,
      (slope, height) => slope < 0.45 && height > REEF_MIN_HEIGHT + 0.15,
    )
    // 枝状珊瑚：礁缘，坡度中等
    const branchClusters = placeClusters(
      rand,
      branchCount,
      2.0,
      (slope) => slope > 0.12 && slope < 0.8,
    )

    return {
      branchInstances: buildBranchInstances(branchClusters),
      massiveInstances: buildMassiveInstances(massiveClusters),
    }
  }, [amount])

  useEffect(() => {
    const mesh = branchMeshRef.current
    if (!mesh) return
    mesh.count = branchInstances.length
    for (let i = 0; i < branchInstances.length; i += 1) {
      mesh.setMatrixAt(i, branchInstances[i].matrix)
      mesh.setColorAt(i, branchInstances[i].color)
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }, [branchInstances])

  useEffect(() => {
    const mesh = massiveMeshRef.current
    if (!mesh) return
    mesh.count = massiveInstances.length
    for (let i = 0; i < massiveInstances.length; i += 1) {
      mesh.setMatrixAt(i, massiveInstances[i].matrix)
      mesh.setColorAt(i, massiveInstances[i].color)
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }, [massiveInstances])

  useEffect(
    () => () => {
      branchGeometry.dispose()
      branchMaterial.dispose()
      massiveGeometry.dispose()
      massiveMaterial.dispose()
    },
    [branchGeometry, branchMaterial, massiveGeometry, massiveMaterial],
  )

  if (!active) return null

  const branchCapacity = Math.max(branchInstances.length, 1)
  const massiveCapacity = Math.max(massiveInstances.length, 1)

  return (
    <group>
      <instancedMesh
        ref={branchMeshRef}
        args={[branchGeometry, branchMaterial, branchCapacity]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={massiveMeshRef}
        args={[massiveGeometry, massiveMaterial, massiveCapacity]}
        frustumCulled={false}
      />
    </group>
  )
}
