import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { CITY_BUILDINGS, TOWER_SIZE, X0, Z0 } from '../roadPlan'

/**
 * 楼顶细节（补完「剩余效果」里最显眼的一项）：
 *   · 科技楼顶的桅杆天线 + 一根短鞭状天线，直升机停机坪式的边角灯；
 *   · 航空障碍灯：红色，白天不亮、夜里按 1.1s 周期呼吸，四角相位错开，
 *     和真实高楼一样「轮流眨眼」，是夜景远景里最容易被一眼认出的信号；
 *   · 办公/商业楼顶各放两组设备箱，让天际线不只是三个方盒子。
 *
 * 全部是低多边形 + MeshBasicMaterial（灯）与 StandardMaterial（杆件/箱体），
 * 一共 20 来个 draw call 都以几何体实例复用，开销可以忽略。
 */

const ROOF_Y = CITY_BUILDINGS.find((b) => b.id === 'tower')?.height ?? 90
const TOWER_CX = X0 + TOWER_SIZE / 2
const TOWER_CZ = Z0 + TOWER_SIZE / 2

interface Blinker {
  material: THREE.MeshBasicMaterial
  phase: number
  speed: number
}

export interface RoofDetailsProps {
  neon?: number
}

export default function RoofDetails({ neon = 1 }: RoofDetailsProps) {
  const blinkers = useRef<Blinker[]>([])

  const resources = useMemo(() => {
    const mastMat = new THREE.MeshStandardMaterial({
      color: '#20262f',
      roughness: 0.55,
      metalness: 0.75,
    })
    const boxMat = new THREE.MeshStandardMaterial({
      color: '#1b222c',
      roughness: 0.7,
      metalness: 0.4,
    })
    const lights: Blinker[] = []
    const makeLight = (phase: number, speed = 1) => {
      const material = new THREE.MeshBasicMaterial({
        color: '#ff3b30',
        toneMapped: false,
        transparent: true,
        opacity: 1,
      })
      lights.push({ material, phase, speed })
      return material
    }

    const cornerLights = [
      { x: X0 + 0.7, z: Z0 + 0.7, phase: 0 },
      { x: X0 + TOWER_SIZE - 0.7, z: Z0 + 0.7, phase: 0.25 },
      { x: X0 + 0.7, z: Z0 + TOWER_SIZE - 0.7, phase: 0.5 },
      { x: X0 + TOWER_SIZE - 0.7, z: Z0 + TOWER_SIZE - 0.7, phase: 0.75 },
    ]
    blinkers.current = lights

    return {
      mastMat,
      boxMat,
      cornerLights,
      cornerMats: cornerLights.map((c) => makeLight(c.phase)),
      tipMat: makeLight(0.12, 1.35),
      midMat: makeLight(0.62, 1.35),
    }
  }, [])

  useFrame((state) => {
    const t = state.clock.elapsedTime
    for (const b of blinkers.current) {
      // 呼吸 + 短促闪一下：0.15 的占空比里最亮
      const cycle = (t * b.speed * 0.85 + b.phase) % 1
      const flash = Math.pow(Math.max(0, Math.sin(cycle * Math.PI * 2)), 6)
      b.material.opacity = 0.18 + flash * 0.82
      b.material.color.setRGB(1, 0.18 + flash * 0.3, 0.14 + flash * 0.2)
    }
  })

  return (
    <group position={[0, 0, 0]}>
      {/* ── 科技楼顶：桅杆 + 鞭状天线 + 四角航空障碍灯 ── */}
      <group position={[TOWER_CX, ROOF_Y, TOWER_CZ]}>
        <mesh material={resources.mastMat} castShadow>
          <cylinderGeometry args={[0.08, 0.16, 8.4, 8]} />
        </mesh>
        <mesh material={resources.mastMat} position={[0, 7.6, 0]}>
          <cylinderGeometry args={[0.03, 0.05, 1.35, 6]} />
        </mesh>
        <mesh material={resources.mastMat} position={[2.6, 1.6, 0.4]} rotation={[0, 0, 0.14]}>
          <cylinderGeometry args={[0.03, 0.045, 2.9, 6]} />
        </mesh>
        <mesh material={resources.mastMat} position={[2.6, 4.2, 0.4]}>
          <boxGeometry args={[0.1, 0.24, 0.1]} />
        </mesh>
        <mesh material={resources.tipMat} position={[0, 15.4, 0]}>
          <sphereGeometry args={[0.2, 10, 8]} />
        </mesh>
        <mesh material={resources.midMat} position={[2.72, 6.9, 0.4]}>
          <sphereGeometry args={[0.14, 8, 6]} />
        </mesh>
      </group>

      {resources.cornerLights.map((c, i) => (
        <mesh key={`corner-${i}`} material={resources.cornerMats[i]} position={[c.x, ROOF_Y + 0.35, c.z]}>
          <sphereGeometry args={[0.19, 10, 8]} />
        </mesh>
      ))}

      {/* ── 楼顶设备箱：让天际线有层次 ── */}
      <mesh material={resources.boxMat} position={[X0 + 4.2, ROOF_Y + 1.1, Z0 + 12.4]} castShadow>
        <boxGeometry args={[1.7, 1.05, 1.14]} />
      </mesh>
      <mesh material={resources.boxMat} position={[X0 + 13.2, ROOF_Y + 0.8, Z0 + 3.2]} castShadow>
        <boxGeometry args={[1.05, 0.76, 1.05]} />
      </mesh>
      {CITY_BUILDINGS.filter((b) => b.id !== 'tower').map((b) => {
        const cx = (b.xMin + b.xMax) / 2
        const cz = (b.zMin + b.zMax) / 2
        return (
          <group key={`roof-${b.id}`} position={[cx, b.height, cz]}>
            <mesh material={resources.boxMat} position={[-1.6, 0.7, 0.6]} castShadow>
              <boxGeometry args={[1.14, 0.67, 0.86]} />
            </mesh>
            <mesh material={resources.boxMat} position={[1.8, 0.55, -1.1]} castShadow>
              <boxGeometry args={[0.86, 0.52, 0.67]} />
            </mesh>
            <mesh material={resources.mastMat} position={[2.6, 2.4, 1.4]}>
              <cylinderGeometry args={[0.03, 0.04, 2.2, 6]} />
            </mesh>
          </group>
        )
      })}

      {/* 楼顶被霓虹照到的一点冷光（廉价补光，仅一盏） */}
      <pointLight
        position={[TOWER_CX, ROOF_Y + 3.2, TOWER_CZ]}
        intensity={6 * neon}
        distance={26}
        decay={2}
        color="#9fd6ff"
      />
    </group>
  )
}
