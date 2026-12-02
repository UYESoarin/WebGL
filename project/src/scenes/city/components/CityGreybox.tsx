import { useMemo } from 'react'
import * as THREE from 'three'
import {
  BLOCK_EDGE,
  CITY_BUILDINGS,
  CITY_HALF,
  CROSSWALK_DEPTH,
  CROSSWALK_STRIPE_WIDTH,
  CROSSWALK_STRIPES,
  CROSSWALK_X,
  PODIUM_HEIGHT,
  ROAD_INNER,
  ROAD_WIDTH,
  ROAD_X,
  ROAD_Z,
  SIDEWALK_WIDTH,
  SKYWAY_HEIGHT,
  SKYWAY_WIDTH,
  SKYWAY_Z_FROM,
  SKYWAY_Z_TO,
  type CityBuildingSpec,
  createLampPositions,
  trafficLightPosition,
} from '../roadPlan'

/**
 * 城市灰盒 v5：真实街角结构。
 *
 * 自下而上：车行道（L 形，贴两条边）→ 人行道（3.5，绕转角）→ 街区台基（建筑地面层）
 * → 五栋闭合楼体。斑马线横跨车道、条纹长轴平行车流；交通灯一根站在路缘。
 */
export default function CityGreybox() {
  const lamps = useMemo(() => createLampPositions(), [])
  const trafficLight = useMemo(() => trafficLightPosition(), [])

  const materials = useMemo(
    () => ({
      road: new THREE.MeshStandardMaterial({ color: '#3a4046', roughness: 0.94, metalness: 0.02 }),
      curb: new THREE.MeshStandardMaterial({ color: '#242a30', roughness: 0.86, metalness: 0.04 }),
      sidewalk: new THREE.MeshStandardMaterial({ color: '#4b5259', roughness: 0.88, metalness: 0.03 }),
      podium: new THREE.MeshStandardMaterial({ color: '#2b3138', roughness: 0.82, metalness: 0.06 }),
      stripe: new THREE.MeshStandardMaterial({ color: '#dfe5ec', roughness: 0.7, metalness: 0.02 }),
      skyway: new THREE.MeshStandardMaterial({ color: '#4f7fa3', roughness: 0.55, metalness: 0.25 }),
      glow: new THREE.MeshBasicMaterial({ color: '#9fd8ff' }),
      lamp: new THREE.MeshStandardMaterial({ color: '#3a3f46', roughness: 0.6, metalness: 0.35 }),
      lampHead: new THREE.MeshBasicMaterial({ color: '#ffe6b8' }),
      pole: new THREE.MeshStandardMaterial({ color: '#2a2f36', roughness: 0.62, metalness: 0.4 }),
      red: new THREE.MeshBasicMaterial({ color: '#ff4d4d' }),
      greenLight: new THREE.MeshBasicMaterial({ color: '#57e08a' }),
    }),
    [],
  )

  const buildingMaterials = useMemo(
    () =>
      Object.fromEntries(
        CITY_BUILDINGS.map((b) => [
          b.id,
          new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.72, metalness: 0.12 }),
        ]),
      ) as Record<CityBuildingSpec['id'], THREE.MeshStandardMaterial>,
    [],
  )

  const buildingGeometries = useMemo(() => {
    const out = {} as Record<CityBuildingSpec['id'], THREE.BufferGeometry>
    for (const b of CITY_BUILDINGS) {
      const w = b.xMax - b.xMin
      const d = b.zMax - b.zMin
      const cx = (b.xMin + b.xMax) / 2
      const cz = (b.zMin + b.zMax) / 2
      let geometry: THREE.BufferGeometry
      if (b.chamfer) {
        const s = new THREE.Shape()
        // 平面矩形（XY），在 (+x,+z) 角切角；之后旋转到 XZ
        s.moveTo(0, 0)
        s.lineTo(w - b.chamfer, 0)
        s.lineTo(w, b.chamfer)
        s.lineTo(w, d)
        s.lineTo(0, d)
        s.closePath()
        geometry = new THREE.ExtrudeGeometry(s, { depth: b.height, bevelEnabled: false })
        geometry.rotateX(-Math.PI / 2)
        geometry.translate(b.xMin, b.height, b.zMin)
        // 旋转后 z 取反 → 重新对齐到 b.zMin..b.zMax
        geometry.translate(0, 0, -d)
      } else {
        geometry = new THREE.BoxGeometry(w, b.height, d)
        geometry.translate(cx, b.height / 2, cz)
      }
      out[b.id] = geometry
    }
    return out
  }, [])

  const roadLength = CITY_HALF * 2

  return (
    <group>
      {/* ── 车行道：L 形，三段互不重叠 ── */}
      {/* +z 边：x 从 -20 到 13 */}
      <mesh
        geometry={new THREE.PlaneGeometry(ROAD_INNER + CITY_HALF, ROAD_WIDTH)}
        material={materials.road}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[(ROAD_INNER - CITY_HALF) / 2, 0.02, ROAD_Z]}
        receiveShadow
      />
      {/* +x 边：z 从 -20 到 13 */}
      <mesh
        geometry={new THREE.PlaneGeometry(ROAD_WIDTH, ROAD_INNER + CITY_HALF)}
        material={materials.road}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[ROAD_X, 0.02, (ROAD_INNER - CITY_HALF) / 2]}
        receiveShadow
      />
      {/* 转角块：x,z 都在 13..20 */}
      <mesh
        geometry={new THREE.PlaneGeometry(ROAD_WIDTH, ROAD_WIDTH)}
        material={materials.road}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[ROAD_X, 0.021, ROAD_Z]}
        receiveShadow
      />

      {/* ── 人行道：两条带 + 转角，铺在车行道内侧 ── */}
      <mesh
        geometry={new THREE.PlaneGeometry(ROAD_INNER + CITY_HALF, SIDEWALK_WIDTH)}
        material={materials.sidewalk}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[(ROAD_INNER - CITY_HALF) / 2, 0.05, ROAD_INNER - SIDEWALK_WIDTH / 2]}
        receiveShadow
      />
      <mesh
        geometry={new THREE.PlaneGeometry(SIDEWALK_WIDTH, ROAD_INNER + CITY_HALF)}
        material={materials.sidewalk}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[ROAD_INNER - SIDEWALK_WIDTH / 2, 0.05, (ROAD_INNER - CITY_HALF) / 2]}
        receiveShadow
      />
      <mesh
        geometry={new THREE.PlaneGeometry(SIDEWALK_WIDTH, SIDEWALK_WIDTH)}
        material={materials.sidewalk}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[ROAD_INNER - SIDEWALK_WIDTH / 2, 0.051, ROAD_INNER - SIDEWALK_WIDTH / 2]}
        receiveShadow
      />

      {/* ── 路缘：人行道靠车行道一侧的薄立板 ── */}
      <mesh
        geometry={new THREE.BoxGeometry(roadLength, 0.16, 0.14)}
        material={materials.curb}
        position={[0, 0.08, ROAD_INNER + 0.02]}
        receiveShadow
      />
      <mesh
        geometry={new THREE.BoxGeometry(0.14, 0.16, roadLength)}
        material={materials.curb}
        position={[ROAD_INNER + 0.02, 0.08, 0]}
        receiveShadow
      />

      {/* ── 街区台基（建筑地面层）：人行道贴着它 ── */}
      <mesh
        geometry={new THREE.BoxGeometry(BLOCK_EDGE + CITY_HALF, PODIUM_HEIGHT, BLOCK_EDGE + CITY_HALF)}
        material={materials.podium}
        position={[(-CITY_HALF + BLOCK_EDGE) / 2, PODIUM_HEIGHT / 2, (-CITY_HALF + BLOCK_EDGE) / 2]}
        castShadow
        receiveShadow
      />

      {/* ── 五栋闭合楼体（立在台基上） ── */}
      {CITY_BUILDINGS.map((b) => {
        const cx = (b.xMin + b.xMax) / 2
        const cz = (b.zMin + b.zMax) / 2
        return (
          <group key={b.id}>
            <mesh
              geometry={buildingGeometries[b.id]}
              material={buildingMaterials[b.id]}
              position={[0, PODIUM_HEIGHT, 0]}
              castShadow
              receiveShadow
            />
            {b.crown === 'spire' && (
              <>
                <mesh
                  geometry={new THREE.ConeGeometry(Math.min((b.xMax - b.xMin) * 0.22, 3.2), b.height * 0.16, 4)}
                  material={buildingMaterials[b.id]}
                  position={[cx, PODIUM_HEIGHT + b.height + b.height * 0.08, cz]}
                  rotation={[0, Math.PI / 4, 0]}
                  castShadow
                />
                <mesh
                  geometry={new THREE.CylinderGeometry(0.06, 0.06, b.height * 0.1, 4)}
                  material={materials.glow}
                  position={[cx, PODIUM_HEIGHT + b.height * 1.2, cz]}
                />
              </>
            )}
            {b.crown === 'antenna' && (
              <mesh
                geometry={new THREE.CylinderGeometry(0.05, 0.08, b.height * 0.14, 5)}
                material={materials.pole}
                position={[cx, PODIUM_HEIGHT + b.height * 1.07, cz]}
              />
            )}
          </group>
        )
      })}

      {/* ── 斑马线：条纹长轴平行车流（x），沿路宽（z）重复 ── */}
      {Array.from({ length: CROSSWALK_STRIPES }).map((_, i) => {
        const span = ROAD_WIDTH - 1.0
        const step = span / CROSSWALK_STRIPES
        const z = ROAD_INNER + 0.5 + step * (i + 0.5)
        return (
          <mesh
            key={`stripe-${i}`}
            geometry={new THREE.PlaneGeometry(CROSSWALK_DEPTH, CROSSWALK_STRIPE_WIDTH)}
            material={materials.stripe}
            rotation={[-Math.PI / 2, 0, 0]}
            position={[CROSSWALK_X, 0.035, z]}
          />
        )
      })}

      {/* ── 交通灯：一根，站在斑马线端头的路缘上 ── */}
      <group position={[trafficLight.x, 0, trafficLight.z]}>
        <mesh
          geometry={new THREE.CylinderGeometry(0.09, 0.11, 3.4, 6)}
          material={materials.pole}
          position={[0, 1.7, 0]}
          castShadow
        />
        <mesh
          geometry={new THREE.BoxGeometry(0.42, 0.92, 0.28)}
          material={materials.pole}
          position={[0, 3.5, 0]}
        />
        <mesh
          geometry={new THREE.BoxGeometry(0.2, 0.2, 0.06)}
          material={materials.red}
          position={[0, 3.74, 0.17]}
        />
        <mesh
          geometry={new THREE.BoxGeometry(0.2, 0.2, 0.06)}
          material={materials.greenLight}
          position={[0, 3.28, 0.17]}
        />
      </group>

      {/* ── 空中道路：沿 z，长度 26（地面路 40）── */}
      <mesh
        geometry={new THREE.BoxGeometry(SKYWAY_WIDTH, 0.3, SKYWAY_Z_TO - SKYWAY_Z_FROM)}
        material={materials.skyway}
        position={[ROAD_X, SKYWAY_HEIGHT, (SKYWAY_Z_FROM + SKYWAY_Z_TO) / 2]}
        castShadow
        receiveShadow
      />
      <mesh
        geometry={new THREE.BoxGeometry(0.22, 0.1, SKYWAY_Z_TO - SKYWAY_Z_FROM)}
        material={materials.glow}
        position={[ROAD_X - SKYWAY_WIDTH / 2 + 0.28, SKYWAY_HEIGHT + 0.2, (SKYWAY_Z_FROM + SKYWAY_Z_TO) / 2]}
      />
      <mesh
        geometry={new THREE.BoxGeometry(0.22, 0.1, SKYWAY_Z_TO - SKYWAY_Z_FROM)}
        material={materials.glow}
        position={[ROAD_X + SKYWAY_WIDTH / 2 - 0.28, SKYWAY_HEIGHT + 0.2, (SKYWAY_Z_FROM + SKYWAY_Z_TO) / 2]}
      />
      {/* 桥墩两座 */}
      {[SKYWAY_Z_FROM + 6, SKYWAY_Z_TO - 6].map((z, i) => (
        <mesh
          key={`pier-${i}`}
          geometry={new THREE.CylinderGeometry(0.42, 0.5, SKYWAY_HEIGHT, 8)}
          material={materials.podium}
          position={[ROAD_X, SKYWAY_HEIGHT / 2, z]}
          castShadow
        />
      ))}

      {/* ── 路灯 ── */}
      {lamps.map((lamp, i) => (
        <group key={`lamp-${i}`} position={[lamp.x, 0, lamp.z]}>
          <mesh
            geometry={new THREE.CylinderGeometry(0.09, 0.12, 5.4, 6)}
            material={materials.lamp}
            position={[0, 2.7, 0]}
            castShadow
          />
          <mesh
            geometry={new THREE.SphereGeometry(0.24, 10, 8)}
            material={materials.lampHead}
            position={[0, 5.5, 0]}
          />
        </group>
      ))}
    </group>
  )
}
