import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Quality } from '../../../types/scene'
import { X0, TOWER_SIZE } from '../roadPlan'

/**
 * 空中全息轨道：绕科技楼盘旋上升的螺旋线，末端（高处）圈距更密。
 *
 * 螺旋参数化成 t ∈ [0,1]：
 *   - 角度 θ(t) = 2π · TURNS · t^1.35 —— 角速度随 t 增大 → 上段一圈比一圈紧（先疏后密）；
 *   - 半径 R(t) = R0 → R1 线性收拢（17 → 12.5），**始终大于 16×16 科技楼的半对角 11.3**，
 *     因此任何一圈都不会切进楼体；
 *   - 高度 Y(t) = 58 → 90：绕在科技楼上段（总高 96），既高于办公楼的 52、商业楼的 26，
 *     也不会遮住塔顶轮廓。
 *
 * 轨道本体用「横向 ribbon + 两条发光边条」构成（比每帧更新 Tube 便宜，且俯视可见宽度）；
 * 车体是一列沿同一条曲线推进的磁浮列车，姿态由切线 + 世界上方向构造正交基，
 * 因此爬升段不会侧翻。
 */

const CENTER_X = X0 + TOWER_SIZE / 2 // -12
const CENTER_Z = X0 + TOWER_SIZE / 2
const RADIUS_FROM = 17
const RADIUS_TO = 12.5
const HEIGHT_FROM = 58
const HEIGHT_TO = 90
const TURNS = 2.3
const SAMPLES = 260
const RIBBON_HALF_WIDTH = 1.15

function spiralPoint(t: number, target: THREE.Vector3): THREE.Vector3 {
  const theta = Math.PI * 2 * TURNS * Math.pow(t, 1.35)
  const r = RADIUS_FROM + (RADIUS_TO - RADIUS_FROM) * t
  const y = HEIGHT_FROM + (HEIGHT_TO - HEIGHT_FROM) * t
  return target.set(CENTER_X + Math.cos(theta) * r, y, CENTER_Z + Math.sin(theta) * r)
}

function buildTrackGeometry() {
  const points: THREE.Vector3[] = []
  const cur = new THREE.Vector3()
  for (let i = 0; i < SAMPLES; i += 1) {
    points.push(spiralPoint(i / (SAMPLES - 1), cur).clone())
  }

  // 横向 ribbon：每个采样点沿「水平垂直切线」方向撑开半宽
  const positions = new Float32Array(SAMPLES * 2 * 3)
  const indices: number[] = []
  const tangent = new THREE.Vector3()
  const side = new THREE.Vector3()
  const up = new THREE.Vector3(0, 1, 0)
  for (let i = 0; i < SAMPLES; i += 1) {
    const prev = points[Math.max(0, i - 1)]
    const next = points[Math.min(SAMPLES - 1, i + 1)]
    tangent.subVectors(next, prev).normalize()
    side.crossVectors(tangent, up).normalize().multiplyScalar(RIBBON_HALF_WIDTH)
    const p = points[i]
    positions[i * 6 + 0] = p.x - side.x
    positions[i * 6 + 1] = p.y
    positions[i * 6 + 2] = p.z - side.z
    positions[i * 6 + 3] = p.x + side.x
    positions[i * 6 + 4] = p.y
    positions[i * 6 + 5] = p.z + side.z
    if (i < SAMPLES - 1) {
      const a = i * 2
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
  }
  const ribbon = new THREE.BufferGeometry()
  ribbon.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  ribbon.setIndex(indices)
  ribbon.computeVertexNormals()

  const curve = new THREE.CatmullRomCurve3(points)
  const edgeLeft = new THREE.CatmullRomCurve3(
    points.map((p, i) => {
      const prev = points[Math.max(0, i - 1)]
      const next = points[Math.min(SAMPLES - 1, i + 1)]
      tangent.subVectors(next, prev).normalize()
      side.crossVectors(tangent, up).normalize().multiplyScalar(RIBBON_HALF_WIDTH - 0.06)
      return new THREE.Vector3(p.x - side.x, p.y + 0.02, p.z - side.z)
    }),
  )
  const edgeRight = new THREE.CatmullRomCurve3(
    points.map((p, i) => {
      const prev = points[Math.max(0, i - 1)]
      const next = points[Math.min(SAMPLES - 1, i + 1)]
      tangent.subVectors(next, prev).normalize()
      side.crossVectors(tangent, up).normalize().multiplyScalar(RIBBON_HALF_WIDTH - 0.06)
      return new THREE.Vector3(p.x + side.x, p.y + 0.02, p.z + side.z)
    }),
  )

  return { ribbon, curve, edgeLeft, edgeRight }
}

export interface CitySkyTrackProps {
  speed?: number
  quality?: Quality
}

export default function CitySkyTrack({ speed = 1, quality = 'high' }: CitySkyTrackProps) {
  const trainRef = useRef<THREE.Group>(null)
  const progress = useRef(0)

  const { track, resources } = useMemo(() => {
    const built = buildTrackGeometry()
    return {
      track: built,
      resources: {
        ribbonMat: new THREE.MeshStandardMaterial({
          color: '#0d2033',
          roughness: 0.28,
          metalness: 0.82,
          emissive: new THREE.Color('#1d5c78'),
          emissiveIntensity: 0.55,
          side: THREE.DoubleSide,
        }),
        edgeMat: new THREE.MeshBasicMaterial({ color: '#8ef0ff', toneMapped: false }),
        trainBodyMat: new THREE.MeshStandardMaterial({
          color: '#c8d6e6',
          roughness: 0.24,
          metalness: 0.7,
          emissive: new THREE.Color('#2a4a66'),
          emissiveIntensity: 0.4,
        }),
        trainWindowMat: new THREE.MeshBasicMaterial({ color: '#bff0ff', toneMapped: false }),
        trainHeadMat: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
      },
    }
  }, [])

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05)
    progress.current = (progress.current + delta * 0.035 * Math.max(speed, 0.0001) * (quality === 'low' ? 0.7 : 1)) % 1
    const node = trainRef.current
    if (!node) return
    const u = progress.current
    const p = track.curve.getPointAt(u)
    const tangent = track.curve.getTangentAt(u)
    const up = new THREE.Vector3(0, 1, 0)
    const right = new THREE.Vector3().crossVectors(up, tangent).normalize()
    const trueUp = new THREE.Vector3().crossVectors(tangent, right).normalize()
    const basis = new THREE.Matrix4().makeBasis(right, trueUp, tangent)
    node.position.copy(p)
    node.quaternion.setFromRotationMatrix(basis)
  })

  return (
    <group>
      <mesh geometry={track.ribbon} material={resources.ribbonMat} />
      <mesh geometry={new THREE.TubeGeometry(track.edgeLeft, 180, 0.11, 5, false)} material={resources.edgeMat} />
      <mesh geometry={new THREE.TubeGeometry(track.edgeRight, 180, 0.11, 5, false)} material={resources.edgeMat} />

      {/* 磁浮列车：沿曲线推进，几何朝 +z */}
      <group ref={trainRef}>
        <mesh material={resources.trainBodyMat} castShadow>
          <boxGeometry args={[2.1, 0.86, 6.2]} />
        </mesh>
        <mesh material={resources.trainBodyMat} position={[0, 0.52, 0]}>
          <boxGeometry args={[1.7, 0.34, 5.4]} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={`win-${side}`} material={resources.trainWindowMat} position={[side * 1.06, 0.02, 0]}>
            <boxGeometry args={[0.06, 0.22, 4.6]} />
          </mesh>
        ))}
        <mesh material={resources.trainHeadMat} position={[0, 0.02, -3.14]}>
          <boxGeometry args={[1.5, 0.2, 0.08]} />
        </mesh>
        <mesh material={resources.trainHeadMat} position={[0, 0.02, 3.14]}>
          <boxGeometry args={[1.5, 0.14, 0.08]} />
        </mesh>
      </group>
    </group>
  )
}
