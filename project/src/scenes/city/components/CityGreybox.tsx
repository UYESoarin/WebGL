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
  SKYWAY_WIDTH,
  SKYWAY_Y,
  SKYWAY_Z,
  type CityBuildingSpec,
  createLampPositions,
  trafficLightPosition,
} from '../roadPlan'

/** 城市灰盒 v6：三栋楼 + 广场留白 + 横跨场景的空中轨道。 */
export default function CityGreybox() {
  const lamps = useMemo(() => createLampPositions(), [])
  const trafficLight = useMemo(() => trafficLightPosition(), [])

  const materials = useMemo(
    () => ({
      road: new THREE.MeshStandardMaterial({ color: '#3a4046', roughness: 0.94, metalness: 0.02 }),
      curb: new THREE.MeshStandardMaterial({ color: '#242a30', roughness: 0.86, metalness: 0.04 }),
      sidewalk: new THREE.MeshStandardMaterial({ color: '#4b5259', roughness: 0.88, metalness: 0.03 }),
      plaza: new THREE.MeshStandardMaterial({ color: '#343b43', roughness: 0.86, metalness: 0.04 }),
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

  /**
   * 建筑几何：Shape 在 XY 平面 → 挤出沿 +Z → 旋转到 XZ。
   * 旋转 -90° 后：(x, y, z) → (x, z, -y)，所以挤出的 [0, depth] 变成 y、shape 的
   * y∈[0, d] 变成 z∈[-d, 0]；最后统一平移把底面放到 y=0、z 区间对回 [zMin, zMax]。
   */
  const buildingGeometries = useMemo(() => {
    const out = {} as Record<CityBuildingSpec['id'], THREE.BufferGeometry>
    for (const b of CITY_BUILDINGS) {
      const w = b.xMax - b.xMin
      const d = b.zMax - b.zMin
      const shape = new THREE.Shape()
      shape.moveTo(0, 0)
      if (b.chamfer) {
        shape.lineTo(w - b.chamfer, 0)
        shape.lineTo(w, b.chamfer)
        shape.lineTo(w, d)
        shape.lineTo(0, d)
      } else {
        shape.lineTo(w, 0)
        shape.lineTo(w, d)
        shape.lineTo(0, d)
      }
      shape.closePath()
      const geometry: THREE.BufferGeometry = new THREE.ExtrudeGeometry(shape, {
        depth: b.height,
        bevelEnabled: false,
      })
      geometry.rotateX(-Math.PI / 2)
      geometry.translate(b.xMin, 0, b.zMin + d)
      out[b.id] = geometry
    }
    return out
  }, [])

  const roadLong = ROAD_INNER + CITY_HALF

  return (
    <group>
      {/* ── 车行道：L 形，三段互不重叠 ── */}
      <mesh
        geometry={new THREE.PlaneGeometry(roadLong, ROAD_WIDTH)}
        material={materials.road}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[(ROAD_INNER - CITY_HALF) / 2, 0.02, ROAD_Z]}
        receiveShadow
      />
      <mesh
        geometry={new THREE.PlaneGeometry(ROAD_WIDTH, roadLong)}
        material={materials.road}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[ROAD_X, 0.021, (ROAD_INNER - CITY_HALF) / 2]}
        receiveShadow
      />
      <mesh
        geometry={new THREE.PlaneGeometry(ROAD_WIDTH, ROAD_WIDTH)}
        material={materials.road}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[ROAD_X, 0.022, ROAD_Z]}
        receiveShadow
      />

      {/* ── 人行道：两条带 + 转角 ── */}
      <mesh
        geometry={new THREE.PlaneGeometry(roadLong, SIDEWALK_WIDTH)}
        material={materials.sidewalk}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[(ROAD_INNER - CITY_HALF) / 2, 0.05, ROAD_INNER - SIDEWALK_WIDTH / 2]}
        receiveShadow
      />
      <mesh
        geometry={new THREE.PlaneGeometry(SIDEWALK_WIDTH, roadLong)}
        material={materials.sidewalk}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[ROAD_INNER - SIDEWALK_WIDTH / 2, 0.051, (ROAD_INNER - CITY_HALF) / 2]}
        receiveShadow
      />
      <mesh
        geometry={new THREE.PlaneGeometry(SIDEWALK_WIDTH, SIDEWALK_WIDTH)}
        material={materials.sidewalk}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[ROAD_INNER - SIDEWALK_WIDTH / 2, 0.052, ROAD_INNER - SIDEWALK_WIDTH / 2]}
        receiveShadow
      />

      {/* ── 路缘立板 ── */}
      <mesh
        geometry={new THREE.BoxGeometry(roadLong, 0.16, 0.14)}
        material={materials.curb}
        position={[0, 0.08, ROAD_INNER + 0.02]}
        receiveShadow
      />
      <mesh
        geometry={new THREE.BoxGeometry(0.14, 0.16, roadLong)}
        material={materials.curb}
        position={[ROAD_INNER + 0.02, 0.08, 0]}
        receiveShadow
      />

      {/* ── 街区台基（建筑地面层）+ 广场铺装 ── */}
      <mesh
        geometry={new THREE.BoxGeometry(BLOCK_EDGE + CITY_HALF, PODIUM_HEIGHT, BLOCK_EDGE + CITY_HALF)}
        material={materials.podium}
        position={[(-CITY_HALF + BLOCK_EDGE) / 2, PODIUM_HEIGHT / 2, (-CITY_HALF + BLOCK_EDGE) / 2]}
        castShadow
        receiveShadow
      />
      <mesh
        geometry={new THREE.PlaneGeometry(BLOCK_EDGE + CITY_HALF - 0.6, BLOCK_EDGE + CITY_HALF - 0.6)}
        material={materials.plaza}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[(-CITY_HALF + BLOCK_EDGE) / 2, PODIUM_HEIGHT + 0.01, (-CITY_HALF + BLOCK_EDGE) / 2]}
        receiveShadow
      />

      {/* ── 三栋闭合楼体 ── */}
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
                  geometry={new THREE.ConeGeometry(2.4, b.height * 0.18, 4)}
                  material={buildingMaterials[b.id]}
                  position={[cx, PODIUM_HEIGHT + b.height + b.height * 0.09, cz]}
                  rotation={[0, Math.PI / 4, 0]}
                  castShadow
                />
                <mesh
                  geometry={new THREE.CylinderGeometry(0.06, 0.06, b.height * 0.12, 4)}
                  material={materials.glow}
                  position={[cx, PODIUM_HEIGHT + b.height * 1.24, cz]}
                />
              </>
            )}
            {b.crown === 'antenna' && (
              <mesh
                geometry={new THREE.CylinderGeometry(0.05, 0.08, b.height * 0.16, 5)}
                material={materials.pole}
                position={[cx, PODIUM_HEIGHT + b.height * 1.08, cz]}
              />
            )}
          </group>
        )
      })}

      {/* ── 斑马线：长轴平行车流（x），沿路宽（z）重复 ── */}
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

      {/* ── 交通灯：一根，站在路缘 ── */}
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

      {/* ── 空中轨道：沿 x 横跨整个场景 ── */}
      <mesh
        geometry={new THREE.BoxGeometry(CITY_HALF * 2 + 3, 0.3, SKYWAY_WIDTH)}
        material={materials.skyway}
        position={[0, SKYWAY_Y, SKYWAY_Z]}
        castShadow
        receiveShadow
      />
      <mesh
        geometry={new THREE.BoxGeometry(CITY_HALF * 2 + 3, 0.1, 0.2)}
        material={materials.glow}
        position={[0, SKYWAY_Y + 0.2, SKYWAY_Z - SKYWAY_WIDTH / 2 + 0.26]}
      />
      <mesh
        geometry={new THREE.BoxGeometry(CITY_HALF * 2 + 3, 0.1, 0.2)}
        material={materials.glow}
        position={[0, SKYWAY_Y + 0.2, SKYWAY_Z + SKYWAY_WIDTH / 2 - 0.26]}
      />
      {/* 桥墩：两座，落在人行道带内 */}
      {[-11, 8].map((x, i) => (
        <mesh
          key={`pier-${i}`}
          geometry={new THREE.CylinderGeometry(0.4, 0.48, SKYWAY_Y, 8)}
          material={materials.podium}
          position={[x, SKYWAY_Y / 2, SKYWAY_Z]}
          castShadow
        />
      ))}

      {/* ── 路灯：两盏 ── */}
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
