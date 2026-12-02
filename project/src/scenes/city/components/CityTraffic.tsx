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
 * 尺寸按 9 宽单行道定标：车长 4.6、车宽 2.4（约占车道 1/4），车身建模朝 -x，
 * 所以 heading=0 朝 -x、π 朝 +x、-π/2 朝 -z。
 *
 * 空中飞行器与其拖尾在 2026-12-02 按用户要求先移除（场景外会飘出蓝色片），
 * 需要时再按全息车道的真实几何重新接回。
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

function buildCarGeometry(): THREE.BufferGeometry[] {
  const body = new THREE.BoxGeometry(4.6, 0.62, 2.4)
  const cabin = new THREE.BoxGeometry(2.2, 0.46, 2.0)
  cabin.translate(-0.15, 0.52, 0)
  return [body, cabin]
}

export interface CityTrafficProps {
  speed?: number
  quality?: Quality
}

export default function CityTraffic({ speed = 1, quality = 'high' }: CityTrafficProps) {
  const carRefs = useRef<Array<THREE.Group | null>>([])

  const resources = useMemo(() => {
    const [body, cabin] = buildCarGeometry()
    return {
      body,
      cabin,
      carBodyMat: new THREE.MeshStandardMaterial({ color: '#3a4a63', roughness: 0.32, metalness: 0.62 }),
      carGlassMat: new THREE.MeshStandardMaterial({ color: '#0d1a28', roughness: 0.12, metalness: 0.9 }),
      headLightMat: new THREE.MeshBasicMaterial({ color: '#dff1ff', toneMapped: false }),
      tailLightMat: new THREE.MeshBasicMaterial({ color: '#ff5a5a', toneMapped: false }),
    }
  }, [])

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
          car.speed = 4.8 * speed * (0.95 + Math.random() * 0.1)
        }
      } else {
        car.distance += car.speed * delta * q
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
      node.position.set(sample.x, 0.46, sample.z)
      node.rotation.y = sample.heading
    })
  })

  return (
    <group>
      {cars.current.map((_car, i) => (
        <group key={`car-${i}`} ref={(node) => { carRefs.current[i] = node }} visible={false}>
          <mesh geometry={resources.body} material={resources.carBodyMat} castShadow />
          <mesh geometry={resources.cabin} material={resources.carGlassMat} position={[0, 0, 0]} />
          <mesh position={[-2.32, -0.04, 0]} material={resources.headLightMat}>
            <boxGeometry args={[0.12, 0.18, 1.9]} />
          </mesh>
          <mesh position={[2.32, -0.04, 0]} material={resources.tailLightMat}>
            <boxGeometry args={[0.1, 0.14, 1.7]} />
          </mesh>
        </group>
      ))}
    </group>
  )
}
