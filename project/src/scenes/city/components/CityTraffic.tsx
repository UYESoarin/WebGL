import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Quality } from '../../../types/scene'
import { CITY_HALF, ROAD_CENTER } from '../roadPlan'

/**
 * 城市地面车流：单车道，只跑一辆车。
 *
 * 路径完全按 `roadPlan.ts` 的真实道路几何推出来（用户要求「看清楚道路始末」）：
 *   ① 沿 +z 边车行道中心线 z = ROAD_CENTER，从 x = -CITY_HALF 进场，向 +x 行驶；
 *   ② 绕过内转角圆弧：圆心 (ROAD_CENTER-R, ROAD_CENTER-R) = (11.5, 11.5)、R = 4，
 *      两个切点正好是 (11.5, 15.5) 与 (15.5, 11.5) —— 即在两条中心线上，
 *      且不越出车行道内边界 ROAD_INNER = 11；
 *   ③ 沿 +x 边车行道中心线 x = ROAD_CENTER，驶到 z = -CITY_HALF 出场。
 *
 * 尺寸按用户要求「占道路宽三分之二」定标：单行道宽 9 → 车宽 6、车长 7.2、车高 1.6，
 * 车道两侧各留 1.5 余量；车身建模朝 -x，所以 heading=0 朝 -x、π 朝 +x、-π/2 朝 -z。
 *
 * 空中飞行器与其拖尾已移除，改由 `CitySkyTrack` 的螺旋轨道与列车承担空中动效。
 */

/** 靠内侧行驶的车道偏移：单行道宽 9，车占 6，再让出 1.9 的贴边余量 */
// 车宽 6、车道 9：偏移 1.2 时车身内缘正好压在 11.3，不会压到路缘石
const LANE_OFFSET = 0
const TURN_R = 4
const ARC_R = TURN_R - LANE_OFFSET
const ARC_CX = ROAD_CENTER - TURN_R
const ARC_CZ = ROAD_CENTER - TURN_R
const PATH_X_START = -CITY_HALF
const PATH_Z_END = -CITY_HALF
const LANE_Z = ROAD_CENTER - LANE_OFFSET
const LANE_X = ROAD_CENTER - LANE_OFFSET
const L1 = ARC_CX - PATH_X_START
const L2 = (Math.PI / 2) * ARC_R
const L3 = ARC_CZ - PATH_Z_END
const PATH_LEN = L1 + L2 + L3

/** 车宽 = 单行道宽 × 2/3；车长/车高按同一比例放大 */
const CAR_WIDTH = 6.2
const CAR_LENGTH = 12.4
const CAR_HEIGHT = 3.4
const CAR_BASE_Y = 0.62

/** 基准时速（展台单位/秒），实际速度 = BASE_SPEED × 面板倍率 */
const BASE_SPEED = 6.2
const MAX_CARS = 1

interface CarPathSample {
  x: number
  z: number
  heading: number
}

function sampleCarPath(s: number): CarPathSample {
  const d = ((s % PATH_LEN) + PATH_LEN) % PATH_LEN
  if (d < L1) {
    // 沿 +z 边行驶：靠内侧（街区一侧），右舵通行
    return { x: PATH_X_START + d, z: LANE_Z, heading: Math.PI }
  }
  if (d < L1 + L2) {
    // 内转角圆弧收窄到 ARC_R（与车道偏移同心），切线仍然落在两条车道线上
    const theta = Math.PI / 2 - (d - L1) / ARC_R
    const x = ARC_CX + ARC_R * Math.cos(theta)
    const z = ARC_CZ + ARC_R * Math.sin(theta)
    const dx = Math.sin(theta)
    const dz = -Math.cos(theta)
    return { x, z, heading: Math.atan2(dz, -dx) }
  }
  const t = d - L1 - L2
  return { x: LANE_X, z: ARC_CZ - t, heading: -Math.PI / 2 }
}

interface CarSlot {
  active: boolean
  distance: number
  speed: number
  cooldown: number
  /** 0..1：在弯道里减速时变亮，模拟踩刹车 */
  brake: number
}

/** 车灯材质放模块级：多辆车共享，逐帧只改 emissive/opacity */
const brakeGlowMat = new THREE.MeshBasicMaterial({
  color: '#ff3b30',
  transparent: true,
  opacity: 0.35,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  toneMapped: false,
})

/**
 * 车辆建模：参考 MOTHLIGHT 的「低矮车身 + 独立座舱 + 四个轮子 + 灯条」四件套。
 * 单一盒子读不出车，加了轮子之后侧影立刻成立（车长方向是 -x）。
 */
function buildCarGeometry(): {
  chassis: THREE.BufferGeometry
  skirt: THREE.BufferGeometry
  cabin: THREE.BufferGeometry
  wheel: THREE.BufferGeometry
} {
  // 下车身：比车顶略宽、前部压低（用两段盒子做出「鼻子低、尾部高」的楔形）
  const chassis = new THREE.BoxGeometry(CAR_LENGTH, CAR_HEIGHT * 0.62, CAR_WIDTH)
  chassis.translate(0, CAR_HEIGHT * 0.31, 0)
  // 侧裙 / 轮眉：贴着车身下沿的一条窄带，让车身不像一块砖
  const skirt = new THREE.BoxGeometry(CAR_LENGTH * 0.92, CAR_HEIGHT * 0.16, CAR_WIDTH * 1.04)
  skirt.translate(0, CAR_HEIGHT * 0.14, 0)
  // 座舱：靠后、比车身窄，前挡风是斜的（用缩放 + 平移近似楔形）
  const cabin = new THREE.BoxGeometry(CAR_LENGTH * 0.44, CAR_HEIGHT * 0.52, CAR_WIDTH * 0.76)
  cabin.translate(CAR_LENGTH * 0.06, CAR_HEIGHT * 0.86, 0)
  // 轮子：车长是 x、横向是 z —— 圆柱轴要沿 z，所以绕 x 转 90°
  const wheel = new THREE.CylinderGeometry(CAR_HEIGHT * 0.30, CAR_HEIGHT * 0.30, CAR_WIDTH * 0.16, 12)
  wheel.rotateX(Math.PI / 2)
  return { chassis, skirt, cabin, wheel }
}

export interface CityTrafficProps {
  speed?: number
  quality?: Quality
}

export default function CityTraffic({ speed = 1, quality = 'high' }: CityTrafficProps) {
  const carRefs = useRef<Array<THREE.Group | null>>([])

  const resources = useMemo(() => {
    const { chassis, skirt, cabin, wheel } = buildCarGeometry()
    return {
      chassis,
      skirt,
      cabin,
      wheel,
      carBodyMat: new THREE.MeshStandardMaterial({ color: '#46587a', roughness: 0.3, metalness: 0.68 }),
      carGlassMat: new THREE.MeshStandardMaterial({ color: '#0d1a28', roughness: 0.12, metalness: 0.9 }),
      carSkirtMat: new THREE.MeshStandardMaterial({ color: '#1a2230', roughness: 0.55, metalness: 0.4 }),
      carWheelMat: new THREE.MeshStandardMaterial({ color: '#0b0e14', roughness: 0.85, metalness: 0.1 }),
      headLightMat: new THREE.MeshBasicMaterial({ color: '#e4f4ff', toneMapped: false }),
      tailLightMat: new THREE.MeshBasicMaterial({ color: '#ff5a5a', toneMapped: false }),
      // 前照灯光锥：开口圆锥 + 加法混合，夜雨里能看出「车在照路」
      headConeMat: new THREE.MeshBasicMaterial({
        color: '#bfe6ff',
        transparent: true,
        opacity: 0.085,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
      headCone: new THREE.ConeGeometry(1.3, 6.2, 14, 1, true),
    }
  }, [])

  /** 速度倍率实时读取：滑条改动后立即作用到已在路上的车（原来只在生成时读一次） */
  const speedRef = useRef(speed)
  speedRef.current = speed

  const cars = useRef<CarSlot[]>(
    Array.from({ length: MAX_CARS }, (_, i) => ({
      active: false,
      distance: 0,
      speed: 0,
      cooldown: 0.4 + i * 1.6,
      brake: 0,
    })),
  )

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05)
    const q = quality === 'low' ? 0.6 : 1
    cars.current.forEach((car, i) => {
      if (!car.active) {
        car.cooldown -= delta
        if (car.cooldown <= 0) {
          car.active = true
          car.distance = 0
          car.speed = 0.95 + Math.random() * 0.1
        }
      } else {
        car.distance += BASE_SPEED * speedRef.current * car.speed * delta * q
        if (car.distance > PATH_LEN) {
          car.active = false
          car.distance = 0
          car.cooldown = 1.8 + Math.random() * 2.2
        }
      }
      const node = carRefs.current[i]
      if (!node) return
      if (!car.active) {
        node.visible = false
        return
      }
      const sample = sampleCarPath(car.distance)
      node.visible = true
      node.position.set(sample.x, CAR_BASE_Y, sample.z)
      node.rotation.y = sample.heading

      // 刹车：进入转角（L1..L1+L2）时尾灯变亮，出弯后回落
      const inTurn = car.distance > L1 - 2 && car.distance < L1 + L2 + 1
      const target = inTurn ? 1 : 0
      car.brake += (target - car.brake) * Math.min(1, delta * 6)
      brakeGlowMat.opacity = 0.25 + car.brake * 0.65
    })
  })

  const halfLength = CAR_LENGTH / 2
  const halfWidth = CAR_WIDTH / 2

  return (
    <group>
      {cars.current.map((_car, i) => (
        <group key={`car-${i}`} ref={(node) => { carRefs.current[i] = node }} visible={false}>
          <mesh geometry={resources.chassis} material={resources.carBodyMat} castShadow />
          <mesh geometry={resources.skirt} material={resources.carSkirtMat} />
          <mesh geometry={resources.cabin} material={resources.carGlassMat} />
          {/* 四个轮子：轮距比车身略宽一点，侧影才立得住 */}
          {[
            [-halfLength * 0.62, 0, -halfWidth * 0.94],
            [-halfLength * 0.62, 0, halfWidth * 0.94],
            [halfLength * 0.58, 0, -halfWidth * 0.94],
            [halfLength * 0.58, 0, halfWidth * 0.94],
          ].map((pos, wi) => (
            <mesh
              key={`wheel-${wi}`}
              geometry={resources.wheel}
              material={resources.carWheelMat}
              position={[pos[0], CAR_HEIGHT * 0.30, pos[2]]}
              rotation={[0, 0, 0]}
            />
          ))}
          {/* 前大灯 / 尾灯：横贯车头车尾的灯条 */}
          <mesh position={[-halfLength - 0.03, CAR_HEIGHT * 0.44, 0]} material={resources.headLightMat}>
            <boxGeometry args={[0.1, 0.3, halfWidth * 1.6]} />
          </mesh>
          <mesh position={[halfLength + 0.1, CAR_HEIGHT * 0.52, 0]} material={resources.tailLightMat}>
            <boxGeometry args={[0.34, 0.7, halfWidth * 1.5]} />
          </mesh>
          {/* 刹车辉光：进弯时透明度上抬（材质共享，逐帧改 opacity） */}
          <mesh position={[halfLength + 0.26, CAR_HEIGHT * 0.54, 0]} material={brakeGlowMat}>
            <boxGeometry args={[0.46, 0.9, halfWidth * 1.7]} />
          </mesh>
          {/* 前照灯锥：尖端朝车头，向 -x 铺开 */}
          <mesh
            geometry={resources.headCone}
            material={resources.headConeMat}
            position={[-halfLength - 3.1, CAR_HEIGHT * 0.28, 0]}
            rotation={[0, 0, -Math.PI / 2]}
          />
        </group>
      ))}
    </group>
  )
}
