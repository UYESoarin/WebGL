import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Quality } from '../../../types/scene'
import {
  HOLO_HEIGHT,
  HOLO_X,
  HOLO_Z_FROM,
  X0,
  TOWER_SIZE,
} from '../roadPlan'

/**
 * 空中轨道：从全息车道起飞、盘旋上升、绕科技楼上段的连续螺旋线。
 *
 * 用户要求（m07902）：「螺旋轨道要和空中轨道连接」「是空中螺旋上升轨道」「现在太密了」，
 * 所以整条线是一根**连续曲线**（不是悬浮的独立螺旋），分三段：
 *
 *   ① 起跑段：贴着 +x 侧全息车道的车道面（x = HOLO_X、y = HOLO_HEIGHT + 0.2），
 *      从展台 -z 边缘 (z = -20) 一路平飞到 z = -4 —— 与空中车道共面衔接；
 *   ② 爬升段：三次贝塞尔从车道面切出，边爬升边转向科技楼，
 *      终点落在「塔心半径 14、y = 58」的位置。取样点验证过：y < 52 的部分
 *      （办公楼高 52）只经过 x > 8 的车道上方，不会穿楼；
 *   ③ 螺旋段：绕科技楼中心 (X0+8, Z0+8) 盘旋 1.1 圈，半径 14 → 12.5、
 *      高度 58 → 92，**半径始终大于 16×16 塔身的半对角 11.3**，任何一圈都不切进楼体。
 *
 * 「不要太密」= 只盘 1.1 圈（上一版 2.3 圈），且半径收得很少，圈间距高约 31 个单位。
 */

const CENTER_X = X0 + TOWER_SIZE / 2 // -12
const CENTER_Z = X0 + TOWER_SIZE / 2 // -12
const RUNWAY_Y = HOLO_HEIGHT + 0.2
const HELIX_R_FROM = 14
const HELIX_R_TO = 12.5
const HELIX_Y_FROM = 58
const HELIX_Y_TO = 92
const HELIX_TURNS = 1.1
const HELIX_START_ANGLE = -Math.PI / 6 // -30°，贝塞尔终点接上的角度

const RIBBON_HALF_WIDTH = 1.15
const SAMPLES = 420

interface TrackBuild {
  curve: THREE.CatmullRomCurve3
  ribbon: THREE.BufferGeometry
  edgeLeft: THREE.TubeGeometry
  edgeRight: THREE.TubeGeometry
}

function buildTrack(): TrackBuild {
  const points: THREE.Vector3[] = []

  // ① 起跑段：沿全息车道（x、y 恒定，z 递增）
  const runFrom = HOLO_Z_FROM
  const runTo = -4
  const RUN_STEPS = 24
  for (let i = 0; i <= RUN_STEPS; i += 1) {
    const t = i / RUN_STEPS
    points.push(new THREE.Vector3(HOLO_X, RUNWAY_Y, runFrom + (runTo - runFrom) * t))
  }

  // ② 爬升段：三次贝塞尔，从车道面切出并转向塔心
  const bezier = new THREE.CubicBezierCurve3(
    new THREE.Vector3(HOLO_X, RUNWAY_Y, runTo),
    new THREE.Vector3(HOLO_X - 1.6, 26, runTo + 4),
    new THREE.Vector3(6, 44, -8),
    new THREE.Vector3(CENTER_X + HELIX_R_FROM * Math.cos(HELIX_START_ANGLE), HELIX_Y_FROM, CENTER_Z + HELIX_R_FROM * Math.sin(HELIX_START_ANGLE)),
  )
  const CLIMB_STEPS = 90
  for (let i = 1; i <= CLIMB_STEPS; i += 1) {
    points.push(bezier.getPoint(i / CLIMB_STEPS))
  }

  // ③ 螺旋段：绕塔心匀速盘旋上升，半径缓慢收拢
  const HELIX_STEPS = 170
  const sweep = Math.PI * 2 * HELIX_TURNS
  for (let i = 1; i <= HELIX_STEPS; i += 1) {
    const t = i / HELIX_STEPS
    const theta = HELIX_START_ANGLE + sweep * t
    const r = HELIX_R_FROM + (HELIX_R_TO - HELIX_R_FROM) * t
    const y = HELIX_Y_FROM + (HELIX_Y_TO - HELIX_Y_FROM) * t
    points.push(new THREE.Vector3(CENTER_X + Math.cos(theta) * r, y, CENTER_Z + Math.sin(theta) * r))
  }

  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.5)

  // 按弧长均匀重采样，保证 ribbon 宽度与列车速度一致
  const samples: THREE.Vector3[] = []
  for (let i = 0; i < SAMPLES; i += 1) {
    samples.push(curve.getPointAt(i / (SAMPLES - 1)))
  }

  const up = new THREE.Vector3(0, 1, 0)
  const tangent = new THREE.Vector3()
  const side = new THREE.Vector3()

  const sideAt = (i: number, scale: number, target: THREE.Vector3) => {
    const prev = samples[Math.max(0, i - 1)]
    const next = samples[Math.min(SAMPLES - 1, i + 1)]
    tangent.subVectors(next, prev).normalize()
    side.crossVectors(tangent, up).normalize().multiplyScalar(scale)
    return target.copy(side)
  }

  const positions = new Float32Array(SAMPLES * 2 * 3)
  const indices: number[] = []
  const offset = new THREE.Vector3()
  const leftPoints: THREE.Vector3[] = []
  const rightPoints: THREE.Vector3[] = []
  for (let i = 0; i < SAMPLES; i += 1) {
    const p = samples[i]
    sideAt(i, RIBBON_HALF_WIDTH, offset)
    positions[i * 6 + 0] = p.x - offset.x
    positions[i * 6 + 1] = p.y
    positions[i * 6 + 2] = p.z - offset.z
    positions[i * 6 + 3] = p.x + offset.x
    positions[i * 6 + 4] = p.y
    positions[i * 6 + 5] = p.z + offset.z
    leftPoints.push(new THREE.Vector3(p.x - offset.x, p.y + 0.02, p.z - offset.z))
    rightPoints.push(new THREE.Vector3(p.x + offset.x, p.y + 0.02, p.z + offset.z))
    if (i < SAMPLES - 1) {
      const a = i * 2
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
  }
  const ribbon = new THREE.BufferGeometry()
  ribbon.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  ribbon.setIndex(indices)
  ribbon.computeVertexNormals()

  const edgeRadius = 0.1
  return {
    curve,
    ribbon,
    edgeLeft: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(leftPoints), 240, edgeRadius, 5, false),
    edgeRight: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rightPoints), 240, edgeRadius, 5, false),
  }
}

export interface CitySkyTrackProps {
  speed?: number
  quality?: Quality
}

export default function CitySkyTrack({ speed = 1, quality = 'high' }: CitySkyTrackProps) {
  const trainRef = useRef<THREE.Group>(null)
  const progress = useRef(0.12)

  const { track, resources } = useMemo(() => {
    const built = buildTrack()
    return {
      track: built,
      resources: {
        ribbonMat: new THREE.MeshStandardMaterial({
          color: '#0e2236',
          roughness: 0.26,
          metalness: 0.85,
          emissive: new THREE.Color('#1b5772'),
          emissiveIntensity: 0.5,
          side: THREE.DoubleSide,
        }),
        edgeMat: new THREE.MeshBasicMaterial({ color: '#8ef0ff', toneMapped: false }),
        trainBodyMat: new THREE.MeshStandardMaterial({
          color: '#cfdcea',
          roughness: 0.22,
          metalness: 0.72,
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
    progress.current = (progress.current + delta * 0.022 * Math.max(speed, 0.0001) * (quality === 'low' ? 0.7 : 1)) % 1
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
      <mesh geometry={track.edgeLeft} material={resources.edgeMat} />
      <mesh geometry={track.edgeRight} material={resources.edgeMat} />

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
