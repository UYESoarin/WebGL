import { useMemo } from 'react'
import * as THREE from 'three'
import { CITY_BUILDINGS, PODIUM_HEIGHT } from '../roadPlan'
import type { CityBuildingSpec } from '../roadPlan'

/**
 * 沿街雨棚（C-A 城市生态）。
 *
 * 立面着色器只画了「底层店铺带」的玻璃、门洞、招牌和雨棚阴影；
 * 真正伸出墙面的雨棚是几何体——它给街道一层横向的暗部与投影，
 * 是「有人住/有生意」最直接的视觉线索。
 *
 * 全部合成一个 InstancedMesh：20~30 个雨棚只占 1 个 draw call。
 */

const SHOP_FLOOR: Record<string, number> = {
  tower: 4.3,
  office: 4.2,
  commercial: 4.1,
}
const AWNING_STEP = 3.2
const AWNING_WIDTH = 2.7
const AWNING_DEPTH = 1.15
const AWNING_THICK = 0.14

interface Placement {
  x: number
  y: number
  z: number
  rotY: number
  color: THREE.Color
}

function buildPlacements(): Placement[] {
  const out: Placement[] = []
  const warm = new THREE.Color('#ffb066')
  const cool = new THREE.Color('#7fd8ff')
  const pink = new THREE.Color('#ff6fae')
  const palette = [warm, cool, pink]

  const pushFace = (spec: CityBuildingSpec, axis: 'x' | 'z') => {
    const shopH = (SHOP_FLOOR[spec.id] ?? 4.2) * 1.35
    const y = PODIUM_HEIGHT + shopH * 0.86
    if (axis === 'x') {
      // 朝 +x 的墙面（x = xMax）：沿 z 排开
      const len = spec.zMax - spec.zMin
      const count = Math.max(1, Math.floor((len - 1.2) / AWNING_STEP))
      const start = spec.zMin + (len - (count - 1) * AWNING_STEP) / 2
      for (let i = 0; i < count; i += 1) {
        out.push({
          x: spec.xMax + AWNING_DEPTH * 0.5,
          y,
          z: start + i * AWNING_STEP,
          rotY: 0,
          color: palette[(i + spec.id.length) % palette.length],
        })
      }
    } else {
      // 朝 +z 的墙面（z = zMax）：沿 x 排开
      const len = spec.xMax - spec.xMin
      const count = Math.max(1, Math.floor((len - 1.2) / AWNING_STEP))
      const start = spec.xMin + (len - (count - 1) * AWNING_STEP) / 2
      for (let i = 0; i < count; i += 1) {
        out.push({
          x: start + i * AWNING_STEP,
          y,
          z: spec.zMax + AWNING_DEPTH * 0.5,
          rotY: Math.PI / 2,
          color: palette[(i + spec.id.length + 1) % palette.length],
        })
      }
    }
  }

  for (const spec of CITY_BUILDINGS) {
    pushFace(spec, 'x')
    pushFace(spec, 'z')
  }
  return out
}

export default function StreetAwnings() {
  const { geometry, placements } = useMemo(() => {
    const box = new THREE.BoxGeometry(AWNING_WIDTH, AWNING_THICK, AWNING_DEPTH)
    // 微斜：外沿比贴墙那侧低一点，像布篷
    box.rotateX(-0.16)
    return { geometry: box, placements: buildPlacements() }
  }, [])

  const material = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        roughness: 0.72,
        metalness: 0.06,
        side: THREE.DoubleSide,
      }),
    [],
  )

  return (
    <instancedMesh
      args={[geometry, material, placements.length]}
      castShadow
      receiveShadow
      onUpdate={(self) => {
        const m = new THREE.Matrix4()
        const q = new THREE.Quaternion()
        const s = new THREE.Vector3(1, 1, 1)
        const e = new THREE.Euler()
        placements.forEach((p, i) => {
          e.set(0, p.rotY, 0)
          q.setFromEuler(e)
          m.compose(new THREE.Vector3(p.x, p.y, p.z), q, s)
          self.setMatrixAt(i, m)
          self.setColorAt(i, p.color)
        })
        self.instanceMatrix.needsUpdate = true
        if (self.instanceColor) self.instanceColor.needsUpdate = true
      }}
    />
  )
}
