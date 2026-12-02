import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Quality } from '../../../types/scene'
import { CITY_HALF, HOLO_HEIGHT, HOLO_X, HOLO_Z_FROM, HOLO_Z_TO, ROAD_CENTER } from '../roadPlan'

/**
 * 城市交通：地面单行道车流 + 全息车道飞行器。
 *
 * 设计要点（对齐概念图与用户要求）：
 *   - 同时最多 3 辆车 / 2 架飞行器，车型/速度有差异；
 *   - 车辆有「进场—行驶—出场」的生命周期，**出展台即隐藏并进入冷却**，
 *     不在场景外的部分不渲染（这是用户明确要的「进入/离开区域分别渲染与销毁」）；
 *   - 飞行器带拖尾：用一段拉长的加法平面，宽度沿长度衰减，成本 2 draw call；
 *   - 全部用槽位制数组 + 每帧写矩阵/位置，不产生 React 重渲染。
 */

const MAX_CARS = 3
const MAX_CRAFTS = 2

interface CarSlot {
  active: boolean
  x: number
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

/** 车身：盒体 + 座舱 + 灯条，三种体量；车头朝 -x（沿单行道行驶方向）。 */
function buildCarGeometry(variant: number): THREE.BufferGeometry[] {
  const scale = variant === 0 ? [1.0, 1.0] : variant === 1 ? [1.22, 1.18] : [1.1, 0.82]
  const [mx, my] = scale
  const body = new THREE.BoxGeometry(2.6 * mx, 0.52 * my, 1.15 * mx)
  const cabin = new THREE.BoxGeometry(1.15 * mx, 0.34 * my, 0.98 * mx)
  cabin.translate(-0.12 * mx, 0.42 * my, 0)
  return [body, cabin]
}

function buildCraftGeometry(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(1.5, 0.34, 3.6)
}

export interface CityTrafficProps {
  speed?: number
  quality?: Quality
}

export default function CityTraffic({ speed = 1, quality = 'high' }: CityTrafficProps) {
  const groupRef = useRef<THREE.Group>(null)
  const carRefs = useRef<Array<THREE.Group | null>>([])
  const craftRefs = useRef<Array<THREE.Group | null>>([])
  const trailRefs = useRef<Array<THREE.Mesh | null>>([])

  const resources = useMemo(() => {
    const carGeoms = [0, 1, 2].map((v) => buildCarGeometry(v))
    const carBodyMat = new THREE.MeshStandardMaterial({ color: '#1b2430', roughness: 0.35, metalness: 0.7 })
    const carGlassMat = new THREE.MeshStandardMaterial({ color: '#0a1420', roughness: 0.12, metalness: 0.9 })
    const headLightMat = new THREE.MeshBasicMaterial({ color: '#dff1ff', toneMapped: false })
    const tailLightMat = new THREE.MeshBasicMaterial({ color: '#ff5a5a', toneMapped: false })
    const craftGeom = buildCraftGeometry()
    const craftMat = new THREE.MeshStandardMaterial({ color: '#202b3a', roughness: 0.3, metalness: 0.8 })
    const craftGlowMat = new THREE.MeshBasicMaterial({ color: '#6fe8ff', toneMapped: false })
    const trailMat = new THREE.MeshBasicMaterial({
      color: '#59d4ff',
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
    const trailGeom = new THREE.PlaneGeometry(1.2, 1)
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
      x: 0,
      speed: 0,
      variant: i,
      cooldown: i * 1.6,
    })),
  )
  const crafts = useRef<CraftSlot[]>(
    Array.from({ length: MAX_CRAFTS }, (_, i) => ({
      active: false,
      z: 0,
      speed: 0,
      lane: i === 0 ? 0.32 : 0.68,
      cooldown: i * 2.4,
    })),
  )

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05)
    const q = quality === 'low' ? 0.6 : 1
    // ── 地面车流：沿 +z 边单行道，从 +x 驶向 -x ──
    cars.current.forEach((car, i) => {
      if (!car.active) {
        car.cooldown -= delta
        if (car.cooldown <= 0) {
          car.active = true
          car.x = CITY_HALF + 3
          car.speed = (5.2 + (i === 0 ? 0 : i === 1 ? 1.8 : 3.1)) * speed * (0.9 + Math.random() * 0.2)
        }
      } else {
        car.x -= car.speed * delta * q
        if (car.x < -CITY_HALF - 3) {
          car.active = false
          car.cooldown = 1.4 + Math.random() * 2.6
        }
      }
      const node = carRefs.current[i]
      if (!node) return
      node.visible = car.active
      if (!car.active) return
      node.position.set(car.x, 0.42, ROAD_CENTER)
      const inside = Math.abs(car.x) < CITY_HALF - 0.2
      node.visible = inside
    })

    // ── 全息车道飞行器：沿 z 推进，带拖尾 ──
    crafts.current.forEach((craft, i) => {
      if (!craft.active) {
        craft.cooldown -= delta
        if (craft.cooldown <= 0) {
          craft.active = true
          craft.z = HOLO_Z_FROM - 2
          craft.speed = (7.5 + Math.random() * 3) * speed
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
      const inside = craft.active && Math.abs(craft.z) < CITY_HALF - 0.6
      node.visible = inside
      if (!inside) {
        const trail = trailRefs.current[i]
        if (trail) trail.visible = false
        return
      }
      const offset = (craft.lane - 0.5) * 4.2
      node.position.set(HOLO_X + offset, HOLO_HEIGHT + 0.55, craft.z)
      const trail = trailRefs.current[i]
      if (trail) {
        trail.visible = true
        trail.position.set(HOLO_X + offset, HOLO_HEIGHT + 0.5, craft.z - 0.9 - 2.6)
        trail.scale.set(1, 1, 5.2)
        trail.rotation.y = 0
      }
    })
  })

  return (
    <group ref={groupRef}>
      {cars.current.map((car, i) => (
        <group key={`car-${i}`} ref={(node) => { carRefs.current[i] = node }} visible={false}>
          <mesh geometry={resources.carGeoms[car.variant][0]} material={resources.carBodyMat} castShadow />
          <mesh geometry={resources.carGeoms[car.variant][1]} material={resources.carGlassMat} />
          <mesh position={[-1.28, -0.02, 0]} material={resources.headLightMat}>
            <boxGeometry args={[0.1, 0.16, 0.9]} />
          </mesh>
          <mesh position={[1.28, -0.02, 0]} material={resources.tailLightMat}>
            <boxGeometry args={[0.08, 0.12, 0.8]} />
          </mesh>
        </group>
      ))}

      {crafts.current.map((_craft, i) => (
        <group key={`craft-${i}`} ref={(node) => { craftRefs.current[i] = node }} visible={false}>
          <mesh geometry={resources.craftGeom} material={resources.craftMat} />
          <mesh position={[0, -0.24, 0]} material={resources.craftGlowMat}>
            <boxGeometry args={[0.9, 0.12, 1.4]} />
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
