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
  SKYWAY_X,
  SKYWAY_Y,
  SKYWAY_Z_FROM,
  SKYWAY_Z_TO,
  type CityBuildingSpec,
  createLampPositions,
  trafficLightPosition,
} from '../roadPlan'

/**
 * 城市灰盒 v7：建筑铺满街区（即边界墙）+ 拉长商业楼切角对齐道路转角
 * + 漂浮全息空中道路（沿 z）。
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
      holoSurface: new THREE.MeshBasicMaterial({
        color: '#6fd6ff',
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
      holoEdge: new THREE.MeshBasicMaterial({
        color: '#a8ecff',
        transparent: true,
        opacity: 0.75,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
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
   * 建筑几何：Shape 在 XY 平面 → 挤出沿 +Z → rotateX(-90°) 后 (x,y,z)→(x,z,-y)。
   * 因此 shape 的 y=0 边映射到 z=zMax（+z 侧），切角也开在 shape 的 (w,0) 角，
   * 正好落在 (+x, +z) 角——也就是道路转角那一侧。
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
  const skywayLen = SKYWAY_Z_TO - SKYWAY_Z_FROM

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

      {/* ── 街区台基（建筑地面层）：建筑直接压在上面，即边界墙 ── */}
      <mesh
        geometry={new THREE.BoxGeometry(BLOCK_EDGE + CITY_HALF, PODIUM_HEIGHT, BLOCK_EDGE + CITY_HALF)}
        material={materials.podium}
        position={[(-CITY_HALF + BLOCK_EDGE) / 2, PODIUM_HEIGHT / 2, (-CITY_HALF + BLOCK_EDGE) / 2]}
        castShadow
        receiveShadow
      />

      {/* ── 三栋楼（铺满街区、彼此贴合） ── */}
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
                  geometry={new THREE.ConeGeometry(2.2, b.height * 0.18, 4)}
                  material={buildingMaterials[b.id]}
                  position={[cx, PODIUM_HEIGHT + b.height + b.height * 0.09, cz]}
                  rotation={[0, Math.PI / 4, 0]}
                  castShadow
                />
                <mesh
                  geometry={new THREE.CylinderGeometry(0.06, 0.06, b.height * 0.14, 4)}
                  material={materials.holoEdge}
                  position={[cx, PODIUM_HEIGHT + b.height * 1.25, cz]}
                />
              </>
            )}
            {b.crown === 'antenna' && (
              <mesh
                geometry={new THREE.CylinderGeometry(0.05, 0.08, b.height * 0.18, 5)}
                material={materials.pole}
                position={[cx, PODIUM_HEIGHT + b.height * 1.09, cz]}
              />
            )}
          </group>
        )
      })}

      {/* ── 斑马线：长轴平行车流（x），沿路宽（z）重复 ── */}
      {Array.from({ length: CROSSWALK_STRIPES }).map((_, i) => {
        const span = ROAD_WIDTH - 1.2
        const step = span / CROSSWALK_STRIPES
        const z = ROAD_INNER + 0.6 + step * (i + 0.5)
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

      {/* ── 全息空中道路：沿 z 漂浮，无桥墩 ── */}
      <group position={[SKYWAY_X, SKYWAY_Y, (SKYWAY_Z_FROM + SKYWAY_Z_TO) / 2]}>
        {/* 半透明全息面 */}
        <mesh
          geometry={new THREE.PlaneGeometry(SKYWAY_WIDTH, skywayLen)}
          material={materials.holoSurface}
          rotation={[-Math.PI / 2, 0, 0]}
        />
        {/* 两条边线 */}
        {[-1, 1].map((side) => (
          <mesh
            key={`edge-${side}`}
            geometry={new THREE.PlaneGeometry(0.14, skywayLen)}
            material={materials.holoEdge}
            rotation={[-Math.PI / 2, 0, 0]}
            position={[side * (SKYWAY_WIDTH / 2 - 0.12), 0.01, 0]}
          />
        ))}
        {/* 中线（虚线段） */}
        {Array.from({ length: 14 }).map((_, i) => (
          <mesh
            key={`dash-${i}`}
            geometry={new THREE.PlaneGeometry(0.1, 0.9)}
            material={materials.holoEdge}
            rotation={[-Math.PI / 2, 0, 0]}
            position={[0, 0.012, -skywayLen / 2 + 1 + i * (skywayLen / 14)]}
          />
        ))}
      </group>

      {/* ── 路灯：+z 直路两盏，转角之后 +x 直路一盏 ── */}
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
