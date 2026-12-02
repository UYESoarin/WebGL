import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Quality } from '../../../types/scene'
import { BLOCK_EDGE, HOLO_HEIGHT, HOLO_WIDTH, HOLO_X, HOLO_Z_FROM, X0 } from '../roadPlan'

/**
 * 空中轨道：贴全息车道面 → 前转角离地 → 大半径过渡 → 绕街区盘旋上升。
 *
 * 反馈演进：
 *   m07902 要和车道连上、是空中螺旋上升、太密 → 一条连续样条
 *   m07916 要绕着画的轨迹 → 轴心改街区中心
 *   m07932 攀升点偏了、没接着、太窄 → 宽度 8 对齐车道
 *   m07942 从转角处开始攀升 → 起跑段铺到 z=+18 前缘转角
 *   m07962 转弯要过渡衔接 → **本版把「一张纸」换成「会侧倾的桥面」**：
 *
 * 为什么之前看起来像折纸：轨道是 8 宽的平面片，在半径几米的转弯处
 * 内侧边缘会自交，视觉上就是一道折痕。真实过山车/磁浮的做法是**侧倾（banking）**：
 * 弯道把桥面绕切线转过去，内侧抬高，宽度沿法向铺开，就不会自交。
 * 所以这里不再用「世界向上」当基准，而是沿曲线做平行传输得到法向，
 * 再按曲率大小施加 0–78° 的倾角。
 */

const SPIRAL_CX = (X0 + BLOCK_EDGE) / 2
const SPIRAL_CZ = (X0 + BLOCK_EDGE) / 2
const RUNWAY_Y = HOLO_HEIGHT + 0.2

/**
 * 切出点：车道上 z = SPIRAL_CZ 的位置。
 * 这里「到街区中心的距离」正好等于「到车道的垂距」，所以以街区中心为圆心、
 * 以该距离为半径的圆与车道**相切** —— 桥面可以沿切线离开车道，
 * 曲率从 0 平滑长到 1/23，没有折痕。这也是唯一能既贴着车道、又绕街区盘旋的接法：
 * 车道在转角处的切线是 +z，任何圆心在街区中心的圆在那里都是横切，必然折。
 */
const DEPART_Z = SPIRAL_CZ
const SPIRAL_R_FROM = HOLO_X - SPIRAL_CX
const SPIRAL_R_TO = 22.6
const SPIRAL_Y_TO = 100
const SPIRAL_TURNS = 1.5

const DECK_HALF_WIDTH = HOLO_WIDTH / 2
const DECK_THICKNESS = 0.9
const SAMPLES = 520
/** 最大侧倾角（弧度）；现在是缓螺旋，只需要轻微侧倾 */
const MAX_BANK = 0.42

interface DeckBuild {
  deck: THREE.BufferGeometry
  edgeLeft: THREE.BufferGeometry
  edgeRight: THREE.BufferGeometry
  curve: THREE.CatmullRomCurve3
}

function buildPath(): { curve: THREE.CatmullRomCurve3; centers: THREE.Vector3[] } {
  const cores: THREE.Vector3[] = []

  // ① 起跑段：与全息车道面完全重合（x = HOLO_X、y = HOLO_HEIGHT + 0.2）
  for (let i = 0; i <= 40; i += 1) {
    const t = i / 40
    cores.push(new THREE.Vector3(HOLO_X, RUNWAY_Y, HOLO_Z_FROM + (DEPART_Z - HOLO_Z_FROM) * t))
  }

  // ② 螺旋段：绕街区中心 (SPIRAL_CX, SPIRAL_CZ) 盘旋 1.5 圈，
  //    半径由「到车道的距离」缓慢收到 22.6（保持和街区四角的安全余量），
  //    高度用 smoothstep 爬升 —— 起止斜率都是 0，所以与直线段接得上、不折。
  const sweep = Math.PI * 2 * SPIRAL_TURNS
  for (let i = 1; i <= 1400; i += 1) {
    const t = i / 1400
    const theta = sweep * t
    const r = SPIRAL_R_FROM + (SPIRAL_R_TO - SPIRAL_R_FROM) * t
    const eased = t * t * (3 - 2 * t)
    const y = RUNWAY_Y + (SPIRAL_Y_TO - RUNWAY_Y) * eased
    cores.push(new THREE.Vector3(SPIRAL_CX + Math.cos(theta) * r, y, SPIRAL_CZ + Math.sin(theta) * r))
  }

  // 去掉重合点，避免 CatmullRom 在零长度段上求切线
  const dedup: THREE.Vector3[] = [cores[0]]
  for (const p of cores.slice(1)) {
    if (p.distanceTo(dedup[dedup.length - 1]) > 1e-4) dedup.push(p)
  }

  const curve = new THREE.CatmullRomCurve3(dedup, false, 'centripetal', 0.5)

  // 按弧长均匀取点（桥面网格用）
  const centers: THREE.Vector3[] = []
  for (let i = 0; i < SAMPLES; i += 1) {
    centers.push(curve.getPointAt(i / (SAMPLES - 1)))
  }
  return { curve, centers }
}

/**
 * 生成带侧倾的桥面：每个采样点用「平行传输法向 + 曲率侧倾」构造截面。
 */
function buildDeck(curve: THREE.CatmullRomCurve3, centers: THREE.Vector3[]): DeckBuild {
  const n = centers.length
  const tangents: THREE.Vector3[] = []
  for (let i = 0; i < n; i += 1) {
    const a = centers[Math.max(0, i - 1)]
    const b = centers[Math.min(n - 1, i + 1)]
    const t = new THREE.Vector3().subVectors(b, a)
    if (t.lengthSq() < 1e-12) t.set(0, 0, 1)
    tangents.push(t.normalize())
  }

  // 1) 平行传输：把上一帧的法向投影到当前切平面，天然去除扭转抖动
  const ups: THREE.Vector3[] = []
  let up = new THREE.Vector3(0, 1, 0)
  for (let i = 0; i < n; i += 1) {
    const t = tangents[i]
    const projected = up.clone().addScaledVector(t, -up.dot(t))
    if (projected.lengthSq() < 1e-8) {
      projected.set(1, 0, 0).addScaledVector(t, -t.x)
      if (projected.lengthSq() < 1e-8) projected.set(0, 0, 1).addScaledVector(t, -t.z)
    }
    up = projected.normalize()
    ups.push(up.clone())
  }

  // 2) 由转向速率求侧倾角：转得越急倾得越多
  const banks: number[] = new Array(n).fill(0)
  for (let i = 0; i < n; i += 1) {
    const i0 = Math.max(0, i - 2)
    const i1 = Math.min(n - 1, i + 2)
    const seg = new THREE.Vector3().subVectors(centers[i1], centers[i0]).length() || 1e-6
    const t0 = tangents[i0]
    const t1 = tangents[i1]
    const turn = Math.acos(THREE.MathUtils.clamp(t0.dot(t1), -1, 1))
    const rate = turn / seg
    banks[i] = THREE.MathUtils.clamp(rate * 26, 0, MAX_BANK)
  }
  // 平滑侧倾角，避免突变
  const smooth = banks.slice()
  for (let pass = 0; pass < 6; pass += 1) {
    for (let i = 1; i < n - 1; i += 1) {
      smooth[i] = (smooth[i - 1] + smooth[i] * 2 + smooth[i + 1]) / 4
    }
  }

  const positions: number[] = []
  const indices: number[] = []
  const leftEdge: THREE.Vector3[] = []
  const rightEdge: THREE.Vector3[] = []

  const side = new THREE.Vector3()
  const realUp = new THREE.Vector3()
  const spin = new THREE.Quaternion()

  for (let i = 0; i < n; i += 1) {
    const p = centers[i]
    const t = tangents[i]
    const baseUp = ups[i]
    side.crossVectors(t, baseUp).normalize()
    realUp.crossVectors(side, t).normalize()

    // 绕切线旋转 bank：内侧抬起来
    const dir = i === 0 ? 1 : Math.sign(new THREE.Vector3().crossVectors(tangents[i - 1], t).dot(realUp)) || 1
    spin.setFromAxisAngle(t, -smooth[i] * dir)
    const tiltedUp = realUp.clone().applyQuaternion(spin).normalize()
    const tiltedSide = new THREE.Vector3().crossVectors(t, tiltedUp).normalize()

    const tl = p.clone().addScaledVector(tiltedSide, DECK_HALF_WIDTH)
    const tr = p.clone().addScaledVector(tiltedSide, -DECK_HALF_WIDTH)
    const bl = tl.clone().addScaledVector(tiltedUp, -DECK_THICKNESS)
    const br = tr.clone().addScaledVector(tiltedUp, -DECK_THICKNESS)
    leftEdge.push(tl)
    rightEdge.push(tr)
    positions.push(tl.x, tl.y, tl.z, tr.x, tr.y, tr.z, bl.x, bl.y, bl.z, br.x, br.y, br.z)
  }

  for (let i = 0; i < n - 1; i += 1) {
    const a = i * 4
    const b = (i + 1) * 4
    indices.push(a, a + 1, b + 1, a, b + 1, b) // 上表面
    indices.push(a + 2, b + 2, b + 3, a + 2, b + 3, a + 3) // 下表面
    indices.push(a, b, b + 2, a, b + 2, a + 2) // 左侧
    indices.push(a + 1, a + 3, b + 3, a + 1, b + 3, b + 1) // 右侧
  }

  const deck = new THREE.BufferGeometry()
  deck.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  deck.setIndex(indices)
  deck.computeVertexNormals()

  return {
    deck,
    edgeLeft: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(leftEdge), 320, 0.1, 5, false),
    edgeRight: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rightEdge), 320, 0.1, 5, false),
    curve,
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
    const { curve, centers } = buildPath()
    const built = buildDeck(curve, centers)
    return {
      track: built,
      resources: {
        deckMat: new THREE.MeshStandardMaterial({
          color: '#16283a',
          roughness: 0.34,
          metalness: 0.78,
          emissive: new THREE.Color('#12364a'),
          emissiveIntensity: 0.35,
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
    const right = new THREE.Vector3().crossVectors(up, tangent)
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0)
    right.normalize()
    const trueUp = new THREE.Vector3().crossVectors(tangent, right).normalize()
    node.position.copy(p).setY(p.y + DECK_THICKNESS + 0.8)
    node.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, trueUp, tangent))
  })

  return (
    <group>
      <mesh geometry={track.deck} material={resources.deckMat} castShadow receiveShadow />
      <mesh geometry={track.edgeLeft} material={resources.edgeMat} />
      <mesh geometry={track.edgeRight} material={resources.edgeMat} />

      {/* 磁浮列车：几何朝 +z */}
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
