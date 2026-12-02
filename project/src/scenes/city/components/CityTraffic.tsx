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

const TURN_R = 4
const ARC_CX = ROAD_CENTER - TURN_R
const ARC_CZ = ROAD_CENTER - TURN_R
const PATH_X_START = -CITY_HALF
const PATH_Z_END = -CITY_HALF
const L1 = ARC_CX - PATH_X_START
const L2 = (Math.PI / 2) * TURN_R
const L3 = ARC_CZ - PATH_Z_END
const PATH_LEN = L1 + L2 + L3

/** 车宽 = 单行道宽 × 2/3；车长/车高按同一比例放大 */
const CAR_WIDTH = 6
const CAR_LENGTH = 7.2
const CAR_HEIGHT = 1.05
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
    return { x: PATH_X_START + d, z: ROAD_CENTER, heading: Math.PI }
  }
  if (d < L1 + L2) {
    const theta = Math.PI / 2 - (d - L1) / TURN_R
    const x = ARC_CX + TURN_R * Math.cos(theta)
    const z = ARC_CZ + TURN_R * Math.sin(theta)
    const dx = Math.sin(theta)
    const dz = -Math.cos(theta)
    return { x, z, heading: Math.atan2(dz, -dx) }
  }
  const t = d - L1 - L2
  return { x: ROAD_CENTER, z: ARC_CZ - t, heading: -Math.PI / 2 }
}

interface CarSlot {
  active: boolean
  distance: number
  speed: number
  cooldown: number
}

function buildCarGeometry(): { body: THREE.BufferGeometry; cabin: THREE.BufferGeometry } {
  const body = new THREE.BoxGeometry(CAR_LENGTH, CAR_HEIGHT, CAR_WIDTH)
  const cabin = new THREE.BoxGeometry(CAR_LENGTH * 0.46, CAR_HEIGHT * 0.62, CAR_WIDTH * 0.78)
  cabin.translate(-CAR_LENGTH * 0.04, CAR_HEIGHT * 0.78, 0)
  return { body, cabin }
}

export interface CityTrafficProps {
  speed?: number
  quality?: Quality
}

export default function CityTraffic({ speed = 1, quality = 'high' }: CityTrafficProps) {
  const carRefs = useRef<Array<THREE.Group | null>>([])

  const resources = useMemo(() => {
    const { body, cabin } = buildCarGeometry()
    return {
      body,
      cabin,
      carBodyMat: new THREE.MeshStandardMaterial({ color: '#46587a', roughness: 0.3, metalness: 0.68 }),
      carGlassMat: new THREE.MeshStandardMaterial({ color: '#0d1a28', roughness: 0.12, metalness: 0.9 }),
      headLightMat: new THREE.MeshBasicMaterial({ color: '#e4f4ff', toneMapped: false }),
      tailLightMat: new THREE.MeshBasicMaterial({ color: '#ff5a5a', toneMapped: false }),
    }
  }, [])

  /** 速度倍率实时读取：滑条改动后立即作用到已在路上的车（原来只在生成时读一次） */
  const speedRef = useRef(speed)
  speedRef.current = speed

  const cars = useRef<CarSlot[]>(
    Array.from({ length: MAX_CARS }, (_, i) => ({ active: false, distance: 0, speed: 0, cooldown: 0.4 + i * 1.6 })),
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
    })
  })

  const halfLength = CAR_LENGTH / 2
  const halfWidth = CAR_WIDTH / 2

  return (
    <group>
      {cars.current.map((_car, i) => (
        <group key={`car-${i}`} ref={(node) => { carRefs.current[i] = node }} visible={false}>
          <mesh geometry={resources.body} material={resources.carBodyMat} castShadow />
          <mesh geometry={resources.cabin} material={resources.carGlassMat} />
          {/* 前大灯 / 尾灯：横贯车头车尾的灯条 */}
          <mesh position={[-halfLength - 0.03, -0.12, 0]} material={resources.headLightMat}>
            <boxGeometry args={[0.1, 0.3, halfWidth * 1.6]} />
          </mesh>
          <mesh position={[halfLength + 0.03, -0.12, 0]} material={resources.tailLightMat}>
            <boxGeometry args={[0.1, 0.26, halfWidth * 1.5]} />
          </mesh>
        </group>
      ))}
    </group>
  )
}
