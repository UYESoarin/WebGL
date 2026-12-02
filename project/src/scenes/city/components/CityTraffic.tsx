import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { mulberry32 } from '../../nature/terrain'
import { CITY_HALF, SKYWAY, sampleRoad } from '../roadPlan'

interface CityTrafficProps {
  active: boolean
  speed: number
  neonIntensity: number
  quality: 'low' | 'medium' | 'high'
}

/** 车辆槽位状态：按「进入 → 行驶 → 离开 → 冷却」循环，场上最多 3 辆 */
interface VehicleSlot {
  alive: boolean
  t: number
  speed: number
  variant: number
  cooldown: number
}

/** 飞行器槽位：场上最多 2 架 */
interface CraftSlot {
  alive: boolean
  progress: number
  speed: number
  variant: number
  cooldown: number
  lane: number
}

const MAX_CARS = 3
const MAX_CRAFT = 2

const CAR_SPAWN_MIN = 2.2
const CAR_SPAWN_MAX = 4.4
const CRAFT_SPAWN_MIN = 3.4
const CRAFT_SPAWN_MAX = 6.0

/** 未来风格地面车：三种体量差异明显，避免三辆车长得一样 */
function buildCar(variant: number): THREE.Group {
  const group = new THREE.Group()
  const isVan = variant === 1
  const isSport = variant === 2

  const bodyLen = isVan ? 3.4 : isSport ? 2.9 : 2.6
  const bodyH = isVan ? 0.95 : isSport ? 0.34 : 0.45
  const bodyW = isSport ? 1.25 : 1.1

  const bodyMat = new THREE.MeshStandardMaterial({
    color: isVan ? '#2c3a4a' : isSport ? '#3a1f28' : '#1d2a38',
    roughness: 0.32,
    metalness: 0.55,
  })
  const body = new THREE.Mesh(new THREE.BoxGeometry(bodyW, bodyH, bodyLen), bodyMat)
  body.position.y = 0.34 + bodyH / 2
  body.castShadow = true
  group.add(body)

  if (!isVan) {
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(bodyW * 0.82, isSport ? 0.3 : 0.42, isSport ? 1.3 : 1.25),
      new THREE.MeshStandardMaterial({ color: '#0f1826', roughness: 0.16, metalness: 0.7 }),
    )
    cabin.position.set(0, 0.34 + bodyH + (isSport ? 0.15 : 0.21), -0.15)
    group.add(cabin)
  } else {
    const cargo = new THREE.Mesh(
      new THREE.BoxGeometry(bodyW * 0.94, 0.95, 1.7),
      new THREE.MeshStandardMaterial({ color: '#22303f', roughness: 0.5, metalness: 0.3 }),
    )
    cargo.position.set(0, 0.34 + 0.48 + 0.72, -0.7)
    group.add(cargo)
  }

  // 车轮：圆柱转到 Z 轴方向
  const wheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.16, 10)
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#0a0d12', roughness: 0.9 })
  const wx = bodyW / 2 - 0.02
  const wz = bodyLen / 2 - 0.55
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const wheel = new THREE.Mesh(wheelGeo, wheelMat)
      wheel.rotation.z = Math.PI / 2
      wheel.position.set(sx * wx, 0.24, sz * wz)
      group.add(wheel)
    }
  }

  // 灯：前白后红（发光条，配合 Bloom 才有「车灯」的感觉）
  const front = new THREE.Mesh(
    new THREE.BoxGeometry(bodyW * 0.8, 0.08, 0.06),
    new THREE.MeshBasicMaterial({ color: '#d8f2ff', toneMapped: false }),
  )
  front.position.set(0, 0.34 + bodyH * 0.55, bodyLen / 2 + 0.01)
  group.add(front)

  const tail = new THREE.Mesh(
    new THREE.BoxGeometry(bodyW * 0.86, 0.07, 0.05),
    new THREE.MeshBasicMaterial({ color: '#ff3a2a', toneMapped: false }),
  )
  tail.position.set(0, 0.34 + bodyH * 0.55, -bodyLen / 2 - 0.01)
  group.add(tail)

  return group
}

/** 未来飞行器：扁平机身 + 两侧短翼 + 底部推进环 */
function buildCraft(variant: number): THREE.Group {
  const group = new THREE.Group()
  const long = variant === 0 ? 1.9 : 2.6

  const hull = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.22, long),
    new THREE.MeshStandardMaterial({ color: '#16222f', roughness: 0.28, metalness: 0.65 }),
  )
  hull.castShadow = true
  group.add(hull)

  const canopy = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.16, long * 0.45),
    new THREE.MeshStandardMaterial({ color: '#0aa0c8', roughness: 0.1, metalness: 0.9 }),
  )
  canopy.position.set(0, 0.16, -0.15)
  group.add(canopy)

  const wingMat = new THREE.MeshStandardMaterial({ color: '#1c2c3c', roughness: 0.4, metalness: 0.5 })
  for (const sx of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.07, 0.5), wingMat)
    wing.position.set(sx * 0.62, 0, 0.1)
    group.add(wing)
  }

  const glow = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.05, long * 0.7),
    new THREE.MeshBasicMaterial({ color: '#5fe4ff', toneMapped: false }),
  )
  glow.position.y = -0.13
  group.add(glow)

  return group
}

/** 拖尾：一条加法混合的渐隐长条（贴在飞行器尾部，按速度方向拉长） */
function createTrailMaterial(): THREE.MeshBasicMaterial {
  const canvas = document.createElement('canvas')
  canvas.width = 8
  canvas.height = 64
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 64)
    grad.addColorStop(0, 'rgba(120, 230, 255, 0.85)')
    grad.addColorStop(0.55, 'rgba(80, 190, 255, 0.28)')
    grad.addColorStop(1, 'rgba(60, 140, 255, 0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 8, 64)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  })
}

/**
 * 城市交通（V2-C 重做）。
 *
 * 三条要求落实在这里：
 *   1. 地面车「差异化」：三种体量完全不同的车，间隔随机时间生成、速度各不相同；
 *   2. 空中飞行器自带拖尾，同样按槽位循环；
 *   3. **离开场景区域就不再渲染**：位置一旦越出台面（|x|/|z| > CITY_HALF），
 *      立刻 `visible=false` 并进入冷却，而不是让它继续飞在展台外的空气里。
 */
export default function CityTraffic({ active, speed, neonIntensity, quality }: CityTrafficProps) {
  const rand = useMemo(() => mulberry32(9917), [])
  const cars = useMemo(() => [buildCar(0), buildCar(1), buildCar(2)], [])
  const crafts = useMemo(() => [buildCraft(0), buildCraft(1)], [])
  const trailMaterial = useMemo(() => createTrailMaterial(), [])

  const carRefs = useRef<(THREE.Group | null)[]>([null, null, null])
  const craftRefs = useRef<(THREE.Group | null)[]>([null, null])
  const trailRefs = useRef<(THREE.Mesh | null)[]>([null, null])

  const carSlots = useRef<VehicleSlot[]>(
    Array.from({ length: MAX_CARS }, (_, i) => ({
      alive: false,
      t: 0,
      speed: 0.055 + i * 0.012,
      variant: i,
      cooldown: i * 1.4,
    })),
  )
  const craftSlots = useRef<CraftSlot[]>(
    Array.from({ length: MAX_CRAFT }, (_, i) => ({
      alive: false,
      progress: 0,
      speed: 0.07 + i * 0.02,
      variant: i,
      cooldown: 1.0 + i * 2.2,
      lane: i === 0 ? 0.32 : 0.68,
    })),
  )

  const tmp = useMemo(() => ({ x: 0, z: 0, tx: 0, tz: 0 }), [])

  useFrame((_, delta) => {
    if (!active) return
    const dt = Math.min(delta, 0.05)
    const speedScale = 0.4 + speed * 0.9

    // ── 地面车 ──
    carSlots.current.forEach((slot, i) => {
      const ref = carRefs.current[i]
      if (!ref) return
      if (!slot.alive) {
        slot.cooldown -= dt
        ref.visible = false
        if (slot.cooldown <= 0) {
          slot.alive = true
          slot.t = 0
          slot.variant = Math.floor(rand() * 3)
          slot.speed = 0.05 + rand() * 0.045
          slot.cooldown = CAR_SPAWN_MIN + rand() * (CAR_SPAWN_MAX - CAR_SPAWN_MIN)
        }
        return
      }
      slot.t += slot.speed * speedScale * dt
      sampleRoad(slot.t, tmp)
      const inside = Math.abs(tmp.x) < CITY_HALF && Math.abs(tmp.z) < CITY_HALF
      // 车道偏移：靠右侧行驶（沿法线偏移 2.4，约等于半条车道）
      const lateral = 2.4
      const nx = -tmp.tz
      const nz = tmp.tx
      ref.position.set(tmp.x + nx * lateral, 0.02, tmp.z + nz * lateral)
      ref.rotation.set(0, Math.atan2(tmp.tx, tmp.tz), 0)
      ref.visible = inside && slot.t <= 1
      if (!ref.visible || slot.t >= 1) {
        slot.alive = false
        ref.visible = false
        slot.cooldown = CAR_SPAWN_MIN + rand() * (CAR_SPAWN_MAX - CAR_SPAWN_MIN)
      }
    })

    // ── 空中飞行器 ──
    craftSlots.current.forEach((slot, i) => {
      const ref = craftRefs.current[i]
      const trail = trailRefs.current[i]
      if (!ref) return
      if (!slot.alive) {
        slot.cooldown -= dt
        ref.visible = false
        if (trail) trail.visible = false
        if (slot.cooldown <= 0) {
          slot.alive = true
          slot.progress = 0
          slot.speed = 0.06 + rand() * 0.05
          slot.cooldown = CRAFT_SPAWN_MIN + rand() * (CRAFT_SPAWN_MAX - CRAFT_SPAWN_MIN)
        }
        return
      }
      slot.progress += slot.speed * speedScale * dt
      const from = SKYWAY.from
      const to = SKYWAY.to
      const x = from[0] + (to[0] - from[0]) * slot.progress
      const z = from[1] + (to[1] - from[1]) * slot.progress
      const lateral = (slot.lane - 0.5) * SKYWAY.width * 0.55
      ref.position.set(x, SKYWAY.y + 0.55, z + lateral)
      ref.rotation.set(0, 0, 0)
      const inside = Math.abs(x) < CITY_HALF && Math.abs(z) < CITY_HALF
      ref.visible = inside && slot.progress <= 1
      if (trail) {
        trail.visible = ref.visible
        trail.position.set(x, SKYWAY.y + 0.5, z + lateral - 2.4)
        const mat = trail.material as THREE.MeshBasicMaterial
        mat.opacity = 0.5 + neonIntensity * 0.15
      }
      if (!ref.visible || slot.progress >= 1) {
        slot.alive = false
        ref.visible = false
        if (trail) trail.visible = false
        slot.cooldown = CRAFT_SPAWN_MIN + rand() * (CRAFT_SPAWN_MAX - CRAFT_SPAWN_MIN)
      }
    })
  })

  useEffect(
    () => () => {
      cars.forEach((g) => g.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose()
          const m = o.material
          if (Array.isArray(m)) m.forEach((mm) => mm.dispose())
          else m.dispose()
        }
      }))
      crafts.forEach((g) => g.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose()
          const m = o.material
          if (Array.isArray(m)) m.forEach((mm) => mm.dispose())
          else m.dispose()
        }
      }))
      trailMaterial.dispose()
    },
    [cars, crafts, trailMaterial],
  )

  return (
    <group>
      {cars.map((car, i) => (
        <group
          key={`car-${i}`}
          ref={(node) => {
            carRefs.current[i] = node
          }}
        >
          <primitive object={car} />
        </group>
      ))}
      {/* 空中道路：一条发光的窄桥面（比地面道路窄、抬高） */}
      <mesh position={[(SKYWAY.from[0] + SKYWAY.to[0]) / 2, SKYWAY.y, (SKYWAY.from[1] + SKYWAY.to[1]) / 2]}>
        <boxGeometry args={[SKYWAY.width, 0.18, Math.abs(SKYWAY.to[1] - SKYWAY.from[1])]} />
        <meshStandardMaterial
          color="#0d1622"
          roughness={0.35}
          metalness={0.6}
          emissive="#0a4a5c"
          emissiveIntensity={0.5}
        />
      </mesh>
      <mesh
        position={[
          (SKYWAY.from[0] + SKYWAY.to[0]) / 2,
          SKYWAY.y + 0.11,
          (SKYWAY.from[1] + SKYWAY.to[1]) / 2,
        ]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[0.18, Math.abs(SKYWAY.to[1] - SKYWAY.from[1])]} />
        <meshBasicMaterial color="#5fe4ff" toneMapped={false} transparent opacity={0.8} />
      </mesh>

      {crafts.map((craft, i) => (
        <group key={`craft-${i}`}>
          <group
            ref={(node) => {
              craftRefs.current[i] = node
            }}
          >
            <primitive object={craft} />
          </group>
          <mesh
            ref={(node) => {
              trailRefs.current[i] = node
            }}
            rotation={[0, 0, 0]}
          >
            <planeGeometry args={[0.55, 5.2]} />
            <primitive object={trailMaterial} attach="material" />
          </mesh>
        </group>
      ))}

      {/* 楼体投影灯与积水反光都靠霓虹强度联动，这里放两盏低强度点光做地面补光 */}
      <pointLight
        position={[CITY_HALF - 8, 5.5, CITY_HALF - 10]}
        intensity={10 + neonIntensity * 8}
        distance={30}
        decay={2}
        color="#59d4ff"
      />
      <pointLight
        position={[-CITY_HALF + 8, 6.5, -CITY_HALF + 10]}
        intensity={8 + neonIntensity * 6}
        distance={28}
        decay={2}
        color="#ff8a5c"
      />
      {/* quality 只影响灯的数量，不改变行为（低画质少一盏补光） */}
      {quality !== 'low' && (
        <pointLight position={[0, 9, 0]} intensity={6 + neonIntensity * 4} distance={26} decay={2} color="#7fe4ff" />
      )}
    </group>
  )
}
