import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Quality } from '../../../types/scene'
import { CITY_HALF, HOLO_HEIGHT, HOLO_X, HOLO_Z_FROM, HOLO_Z_TO, ROAD_CENTER, ROAD_WIDTH } from '../roadPlan'

/**
 * 城市交通：地面单行道车流 + 全息车道飞行器。
 *
 * 关键约束（用户 m07644 明确要求）：
 *   - 车辆尺寸按**单行道宽**定标：车道宽 9，车宽 2.4、车长 4.6，占据约 1/4 车道；
 *   - 车辆在**道路一端生成**，沿道路真实路径行驶到另一端再隐藏（含转角圆弧），
 *     不再走一条与道路无关的直线；
 *   - 飞行器沿全息车道（直线）推进，带加法拖尾；
 *   - 全部槽位制 + 每帧写矩阵，不产生 React 重渲染。
 */

/**
 * 转角圆弧半径：圆心在 (ROAD_CENTER-R, ROAD_CENTER-R) = (11.5, 11.5)，
 * 两个切点分别是 (11.5, 15.5) 与 (15.5, 11.5)，正好落在 +z 车行道与 +x 车行道的
 * 中心线上、且不越出车行道内边界 ROAD_INNER = 11。
 */
const TURN_R = 4
const ARC_CX = ROAD_CENTER - TURN_R
const ARC_CZ = ROAD_CENTER - TURN_R
/** 入场 = +z 车行道的 -x 端；出场 = +x 车行道的 -z 端；都在展台边沿内 */
const PATH_X_START = -CITY_HALF
const PATH_Z_END = -CITY_HALF
const L1 = ARC_CX - PATH_X_START
const L2 = (Math.PI / 2) * TURN_R
const L3 = ARC_CZ - PATH_Z_END
const PATH_LEN = L1 + L2 + L3

interface CarPathSample {
  x: number
  z: number
  heading: number
}

/**
 * 单行道中心线（按 roadPlan 的真实道路几何）：
 *   ① 沿 +z 边车行道中心线 z = ROAD_CENTER，从 x = -CITY_HALF 驶向转角；
 *   ② 绕内转角圆弧（圆心 (11.5,11.5)、R=4）转到 +x 边车行道；
 *   ③ 沿 x = ROAD_CENTER 从转角驶向 z = -CITY_HALF。
 * heading 是绕 Y 的旋转角；车身建模朝向 -x，故 heading=0 朝 -x、π 朝 +x、-π/2 朝 -z。
 */
function sampleCarPath(s: number): CarPathSample {
  const d = ((s % PATH_LEN) + PATH_LEN) % PATH_LEN
  // ① 沿 +z 边车行道中心线，从 -x 端向 +x 行驶
  if (d < L1) {
    return { x: PATH_X_START + d, z: ROAD_CENTER, heading: Math.PI }
  }
  // ② 绕过内转角圆弧：θ 从 90° 转到 0°，切点 (ARC_CX, ROAD_CENTER) → (ROAD_CENTER, ARC_CZ)
  if (d < L1 + L2) {
    const theta = Math.PI / 2 - (d - L1) / TURN_R
    const x = ARC_CX + TURN_R * Math.cos(theta)
    const z = ARC_CZ + TURN_R * Math.sin(theta)
    const dx = Math.sin(theta)
    const dz = -Math.cos(theta)
    return { x, z, heading: Math.atan2(dz, -dx) }
  }
  // ③ 沿 +x 边车行道中心线，从转角驶向 -z 端
  const t = d - L1 - L2
  return { x: ROAD_CENTER, z: ARC_CZ - t, heading: -Math.PI / 2 }
}

const MAX_CARS = 1
const MAX_CRAFTS = 1

interface CarSlot {
  active: boolean
  distance: number
  speed: number
  variant: number
  cooldown: number
}

interface CraftSlot {
  active: boolean
  z: number
  speed: number
  lane: number
  cooldown: number
}

/** 车身：车长 4.6（沿 x）、车宽 2.4（沿 z），车头朝 -x，与 9 宽单行道成比例。 */
function buildCarGeometry(variant: number): THREE.BufferGeometry[] {
  const lengthScale = variant === 0 ? 1 : variant === 1 ? 1.16 : 0.9
  const body = new THREE.BoxGeometry(4.6 * lengthScale, 0.62, 2.4)
  const cabin = new THREE.BoxGeometry(2.2 * lengthScale, 0.46, 2.0)
  cabin.translate(-0.15 * lengthScale, 0.52, 0)
  return [body, cabin]
}

/** 飞行器：横向 2.2、纵向 4.4，与 8 宽全息车道成比例。 */
function buildCraftGeometry(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(2.2, 0.4, 4.4)
}

export interface CityTrafficProps {
  speed?: number
  quality?: Quality
}

export default function CityTraffic({ speed = 1, quality = 'high' }: CityTrafficProps) {
  const carRefs = useRef<Array<THREE.Group | null>>([])
  const craftRefs = useRef<Array<THREE.Group | null>>([])
  const trailRefs = useRef<Array<THREE.Mesh | null>>([])

  const resources = useMemo(() => {
    const carGeoms = [0, 1, 2].map((v) => buildCarGeometry(v))
    const carBodyMat = new THREE.MeshStandardMaterial({ color: '#3a4a63', roughness: 0.32, metalness: 0.62 })
    const carGlassMat = new THREE.MeshStandardMaterial({ color: '#0d1a28', roughness: 0.12, metalness: 0.9 })
    const headLightMat = new THREE.MeshBasicMaterial({ color: '#dff1ff', toneMapped: false })
    const tailLightMat = new THREE.MeshBasicMaterial({ color: '#ff5a5a', toneMapped: false })
    const craftGeom = buildCraftGeometry()
    const craftMat = new THREE.MeshStandardMaterial({ color: '#202b3a', roughness: 0.3, metalness: 0.8 })
    const craftGlowMat = new THREE.MeshBasicMaterial({ color: '#6fe8ff', toneMapped: false })
    const trailMat = new THREE.MeshBasicMaterial({
      color: '#59d4ff',
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
    const trailGeom = new THREE.PlaneGeometry(1.1, 1)
    trailGeom.rotateX(-Math.PI / 2)
    return {
      carGeoms,
      carBodyMat,
      carGlassMat,
      headLightMat,
      tailLightMat,
      craftGeom,
      craftMat,
      craftGlowMat,
      trailMat,
      trailGeom,
    }
  }, [])

  const cars = useRef<CarSlot[]>(
    Array.from({ length: MAX_CARS }, (_, i) => ({
      active: false,
      distance: 0,
      speed: 0,
      variant: i,
      cooldown: i * 1.8 + 0.4,
    })),
  )
  const crafts = useRef<CraftSlot[]>(
    Array.from({ length: MAX_CRAFTS }, (_, i) => ({
      active: false,
      z: HOLO_Z_FROM,
      speed: 0,
      lane: i === 0 ? 0.28 : 0.72,
      cooldown: i * 2.4,
    })),
  )

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05)
    const q = quality === 'low' ? 0.6 : 1

    // ── 地面车流：从道路 +x 端进场，沿中心线（含转角圆弧）行驶到 -z 端出场 ──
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
          car.cooldown = 1.6 + Math.random() * 2.4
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

    // ── 全息车道飞行器：沿 z 直线推进，带拖尾 ──
    crafts.current.forEach((craft, i) => {
      if (!craft.active) {
        craft.cooldown -= delta
        if (craft.cooldown <= 0) {
          craft.active = true
          craft.z = HOLO_Z_FROM - 2
          craft.speed = (8.5 + Math.random() * 3) * speed
        }
      } else {
        craft.z += craft.speed * delta * q
        if (craft.z > HOLO_Z_TO + 2) {
          craft.active = false
          craft.cooldown = 2.2 + Math.random() * 3.2
        }
      }
      const node = craftRefs.current[i]
      if (!node) return
      const inside = craft.active && craft.z > HOLO_Z_FROM + 0.4 && craft.z < HOLO_Z_TO - 0.4
      node.visible = inside
      const trail = trailRefs.current[i]
      if (!inside) {
        if (trail) trail.visible = false
        return
      }
      const offset = (craft.lane - 0.5) * (ROAD_WIDTH * 0.62)
      node.position.set(HOLO_X + offset, HOLO_HEIGHT + 0.6, craft.z)
      if (trail) {
        // 拖尾只在完全进入展台内部时出现，避免在场景外飘出一块蓝片
        const insideForTrail = craft.z > HOLO_Z_FROM + 5 && craft.z < HOLO_Z_TO - 5
        trail.visible = insideForTrail
        if (insideForTrail) {
          trail.position.set(HOLO_X + offset, HOLO_HEIGHT + 0.52, craft.z - 3.6)
          trail.scale.set(1, 1, 3.6)
        }
      }
    })
  })

  return (
    <group>
      {cars.current.map((car, i) => (
        <group key={`car-${i}`} ref={(node) => { carRefs.current[i] = node }} visible={false}>
          <mesh geometry={resources.carGeoms[car.variant][0]} material={resources.carBodyMat} castShadow>
            <mesh geometry={resources.carGeoms[car.variant][1]} material={resources.carGlassMat} />
          </mesh>
          <mesh position={[-2.32, -0.04, 0]} material={resources.headLightMat}>
            <boxGeometry args={[0.12, 0.18, 1.9]} />
          </mesh>
          <mesh position={[2.32, -0.04, 0]} material={resources.tailLightMat}>
            <boxGeometry args={[0.1, 0.14, 1.7]} />
          </mesh>
        </group>
      ))}

      {crafts.current.map((_craft, i) => (
        <group key={`craft-${i}`} ref={(node) => { craftRefs.current[i] = node }} visible={false}>
          <mesh geometry={resources.craftGeom} material={resources.craftMat} />
          <mesh position={[0, -0.28, 0]} material={resources.craftGlowMat}>
            <boxGeometry args={[1.3, 0.14, 1.6]} />
          </mesh>
          <mesh
            ref={(node) => { trailRefs.current[i] = node }}
            geometry={resources.trailGeom}
            material={resources.trailMat}
            visible={false}
          />
        </group>
      ))}
    </group>
  )
}
