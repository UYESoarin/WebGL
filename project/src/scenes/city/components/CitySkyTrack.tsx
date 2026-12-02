import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Quality } from '../../../types/scene'
import { HOLO_HEIGHT, HOLO_WIDTH, HOLO_X, HOLO_Z_FROM, TOWER_SIZE, X0 } from '../roadPlan'

/**
 * 空中轨道：从全息车道起飞、绕整片街区盘旋上升的螺旋线（严格贴用户手绘轨迹）。
 *
 * 用户 m07916：「不对啊你得绕着我画的轨迹来」。红线走向是：
 * 从全息车道靠展台 -z 边缘处起步 → 沿街区外缘绕过 +z 立面这一侧 → 绕过 -x 侧与 -z 侧
 * → 越绕越高 → 越过楼顶继续上升离开展台。也就是**绕整片街区**，而不是只绕塔。
 *
 * 几何：
 *   ① 起跑段：贴 +x 侧全息车道面（x = HOLO_X、y = HOLO_HEIGHT + 0.2），z 从 -20 到 -6；
 *   ② 螺旋段：以街区中心 (-7.5, -7.5) 为轴、半径 23.35 → 20 缓慢收拢，
 *      角度从 3.7° 起绕 1.5 圈，高度 14.2 → 100。
 *      半径 20 与塔心 (-12,-12) 的最近距离为 13.6，仍大于塔身半对角 11.3 → 整圈绕在楼外；
 *      1.5 圈爬升 86 高度 = 每圈约 57 单位螺距（上一版 2.3 圈，明显变疏）。
 *
 * 接缝自然：起点几乎正对轴心 +x 方向，圆弧切向正好沿 +z，与起跑段方向一致，无折角。
 */

const SPIRAL_CX = X0 + TOWER_SIZE / 2 - 4.5 // 街区中心 ≈ (-7.5, -7.5)
const SPIRAL_CZ = X0 + TOWER_SIZE / 2 - 4.5
const RUNWAY_Y = HOLO_HEIGHT + 0.2
const RUNWAY_Z_TO = -6

const SPIRAL_R_FROM = 23.35
const SPIRAL_R_TO = 20
const SPIRAL_Y_FROM = RUNWAY_Y
const SPIRAL_Y_TO = 100
const SPIRAL_TURNS = 1.5
const SPIRAL_START_ANGLE = Math.atan2(RUNWAY_Z_TO - SPIRAL_CZ, HOLO_X - SPIRAL_CX)

/** 前 28% 的弧长先贴着车道面平飞，之后才明显爬升（红线是绕过前面、在左侧才拉起来） */
const CLIMB_DELAY = 0.28

/** 轨道宽度与全息车道一致（HOLO_WIDTH = 8），起跑段完全盖住车道面 → 看不出接缝 */
const RIBBON_HALF_WIDTH = HOLO_WIDTH / 2
const SAMPLES = 420

interface TrackBuild {
  curve: THREE.CatmullRomCurve3
  ribbon: THREE.BufferGeometry
  edgeLeft: THREE.TubeGeometry
  edgeRight: THREE.TubeGeometry
}

function buildTrack(): TrackBuild {
  const points: THREE.Vector3[] = []

  // ① 起跑段：沿全息车道面平飞
  const RUN_STEPS = 18
  for (let i = 0; i <= RUN_STEPS; i += 1) {
    const t = i / RUN_STEPS
    points.push(new THREE.Vector3(HOLO_X, RUNWAY_Y, HOLO_Z_FROM + (RUNWAY_Z_TO - HOLO_Z_FROM) * t))
  }

  // ② 螺旋段：绕街区中心盘旋上升
  const SPIRAL_STEPS = 220
  const sweep = Math.PI * 2 * SPIRAL_TURNS
  for (let i = 1; i <= SPIRAL_STEPS; i += 1) {
    const t = i / SPIRAL_STEPS
    const theta = SPIRAL_START_ANGLE + sweep * t
    const r = SPIRAL_R_FROM + (SPIRAL_R_TO - SPIRAL_R_FROM) * t
    const climbT = Math.min(1, Math.max(0, (t - CLIMB_DELAY) / (1 - CLIMB_DELAY)))
    const y = SPIRAL_Y_FROM + (SPIRAL_Y_TO - SPIRAL_Y_FROM) * Math.pow(climbT, 1.15)
    points.push(new THREE.Vector3(SPIRAL_CX + Math.cos(theta) * r, y, SPIRAL_CZ + Math.sin(theta) * r))
  }

  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.5)

  // 按弧长均匀重采样，保证 ribbon 宽度一致、列车匀速
  const samples: THREE.Vector3[] = []
  for (let i = 0; i < SAMPLES; i += 1) {
    samples.push(curve.getPointAt(i / (SAMPLES - 1)))
  }

  const up = new THREE.Vector3(0, 1, 0)
  const tangent = new THREE.Vector3()
  const side = new THREE.Vector3()

  const positions = new Float32Array(SAMPLES * 2 * 3)
  const indices: number[] = []
  const leftPoints: THREE.Vector3[] = []
  const rightPoints: THREE.Vector3[] = []
  for (let i = 0; i < SAMPLES; i += 1) {
    const p = samples[i]
    const prev = samples[Math.max(0, i - 1)]
    const next = samples[Math.min(SAMPLES - 1, i + 1)]
    tangent.subVectors(next, prev).normalize()
    side.crossVectors(tangent, up).normalize().multiplyScalar(RIBBON_HALF_WIDTH)

    positions[i * 6 + 0] = p.x - side.x
    positions[i * 6 + 1] = p.y
    positions[i * 6 + 2] = p.z - side.z
    positions[i * 6 + 3] = p.x + side.x
    positions[i * 6 + 4] = p.y
    positions[i * 6 + 5] = p.z + side.z
    leftPoints.push(new THREE.Vector3(p.x - side.x, p.y + 0.02, p.z - side.z))
    rightPoints.push(new THREE.Vector3(p.x + side.x, p.y + 0.02, p.z + side.z))
    if (i < SAMPLES - 1) {
      const a = i * 2
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
  }

  const ribbon = new THREE.BufferGeometry()
  ribbon.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  ribbon.setIndex(indices)
  ribbon.computeVertexNormals()

  return {
    curve,
    ribbon,
    edgeLeft: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(leftPoints), 240, 0.1, 5, false),
    edgeRight: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rightPoints), 240, 0.1, 5, false),
  }
}

export interface CitySkyTrackProps {
  speed?: number
  quality?: Quality
}

export default function CitySkyTrack({ speed = 1, quality = 'high' }: CitySkyTrackProps) {
  const trainRef = useRef<THREE.Group>(null)
  const progress = useRef(0.08)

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
    progress.current = (progress.current + delta * 0.02 * Math.max(speed, 0.0001) * (quality === 'low' ? 0.7 : 1)) % 1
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
          <boxGeometry args={[4.2, 1.5, 9]} />
        </mesh>
        <mesh material={resources.trainBodyMat} position={[0, 0.95, 0]}>
          <boxGeometry args={[3.4, 0.6, 7.8]} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={`win-${side}`} material={resources.trainWindowMat} position={[side * 2.11, 0.05, 0]}>
            <boxGeometry args={[0.08, 0.36, 7.2]} />
          </mesh>
        ))}
        <mesh material={resources.trainHeadMat} position={[0, 0.05, -4.54]}>
          <boxGeometry args={[3, 0.28, 0.1]} />
        </mesh>
        <mesh material={resources.trainHeadMat} position={[0, 0.05, 4.54]}>
          <boxGeometry args={[3, 0.2, 0.1]} />
        </mesh>
      </group>
    </group>
  )
}
