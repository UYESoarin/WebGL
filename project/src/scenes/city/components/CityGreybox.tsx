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
  HOLO_HEIGHT,
  HOLO_WIDTH,
  HOLO_X,
  HOLO_Z_FROM,
  HOLO_Z_TO,
  LAMP_HEAD,
  LAMP_HEIGHT,
  PODIUM_HEIGHT,
  ROAD_INNER,
  TRAFFIC_LIGHT_HEIGHT,
  TRAFFIC_LIGHT_HEAD,
  type CityBuildingSpec,
  buildRoadShape,
  buildSidewalkShape,
  createLampPositions,
  flatShapeToGeometry,
  trafficLightPosition,
} from '../roadPlan'

/** 城市灰盒 v8：圆角转弯 + 三类道路加宽 + 贴边全息路 + 以路宽为基准的比例。 */
export default function CityGreybox() {
  const lamps = useMemo(() => createLampPositions(), [])
  const trafficLight = useMemo(() => trafficLightPosition(), [])

  const materials = useMemo(
    () => ({
      road: new THREE.MeshStandardMaterial({ color: '#3a4046', roughness: 0.94, metalness: 0.02 }),
      sidewalk: new THREE.MeshStandardMaterial({ color: '#4b5259', roughness: 0.88, metalness: 0.03 }),
      podium: new THREE.MeshStandardMaterial({ color: '#2b3138', roughness: 0.82, metalness: 0.06 }),
      stripe: new THREE.MeshStandardMaterial({ color: '#dfe5ec', roughness: 0.7, metalness: 0.02 }),
      holoSurface: new THREE.MeshBasicMaterial({
        color: '#6fd6ff',
        transparent: true,
        opacity: 0.2,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
      holoEdge: new THREE.MeshBasicMaterial({
        color: '#a8ecff',
        transparent: true,
        opacity: 0.7,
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

  const roadGeometry = useMemo(() => flatShapeToGeometry(buildRoadShape()), [])
  const sidewalkGeometry = useMemo(() => flatShapeToGeometry(buildSidewalkShape()), [])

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

  /** 建筑：Shape 的 y=0 边映射到 z=zMax，所以切角开在 (w,0) 角 = (+x,+z) 角 */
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

  const holoLen = HOLO_Z_TO - HOLO_Z_FROM

  return (
    <group>
      {/* ── 圆角 L 形车行道 ── */}
      <mesh geometry={roadGeometry} material={materials.road} position={[0, 0.02, 0]} receiveShadow />
      {/* ── 圆角 L 形人行道 ── */}
      <mesh geometry={sidewalkGeometry} material={materials.sidewalk} position={[0, 0.05, 0]} receiveShadow />

      {/* ── 街区台基（建筑地面层）── */}
      <mesh
        geometry={new THREE.BoxGeometry(BLOCK_EDGE + CITY_HALF, PODIUM_HEIGHT, BLOCK_EDGE + CITY_HALF)}
        material={materials.podium}
        position={[(-CITY_HALF + BLOCK_EDGE) / 2, PODIUM_HEIGHT / 2, (-CITY_HALF + BLOCK_EDGE) / 2]}
        castShadow
        receiveShadow
      />

      {/* ── 三栋楼（铺满街区）── */}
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
                  geometry={new THREE.ConeGeometry(2.6, b.height * 0.18, 4)}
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
                geometry={new THREE.CylinderGeometry(0.06, 0.1, b.height * 0.18, 5)}
                material={materials.pole}
                position={[cx, PODIUM_HEIGHT + b.height * 1.09, cz]}
              />
            )}
          </group>
        )
      })}

      {/* ── 斑马线：长轴平行车流（x），沿路宽（z）重复 ── */}
      {Array.from({ length: CROSSWALK_STRIPES }).map((_, i) => {
        const span = ROAD_INNER * 2 - 2 * 0.6 - CROSSWALK_DEPTH // 用「道路内侧到外缘」的可用宽度
        const usable = CITY_HALF - ROAD_INNER - 1.2
        const step = usable / CROSSWALK_STRIPES
        const z = ROAD_INNER + 0.6 + step * (i + 0.5)
        void span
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

      {/* ── 交通灯（按路宽放大的比例）── */}
      <group position={[trafficLight.x, 0, trafficLight.z]}>
        <mesh
          geometry={new THREE.CylinderGeometry(0.13, 0.16, TRAFFIC_LIGHT_HEIGHT, 8)}
          material={materials.pole}
          position={[0, TRAFFIC_LIGHT_HEIGHT / 2, 0]}
          castShadow
        />
        <mesh
          geometry={new THREE.BoxGeometry(0.62, TRAFFIC_LIGHT_HEAD * 2.1, 0.42)}
          material={materials.pole}
          position={[0, TRAFFIC_LIGHT_HEIGHT - 0.6, 0]}
        />
        <mesh
          geometry={new THREE.BoxGeometry(0.3, 0.3, 0.1)}
          material={materials.red}
          position={[0, TRAFFIC_LIGHT_HEIGHT + 0.15, 0.24]}
        />
        <mesh
          geometry={new THREE.BoxGeometry(0.3, 0.3, 0.1)}
          material={materials.greenLight}
          position={[0, TRAFFIC_LIGHT_HEIGHT - 0.55, 0.24]}
        />
      </group>

      {/* ── 全息空中道路：贴 +x 边缘、沿 z 横跨整个场景（无虚线、无桥墩）── */}
      <group position={[HOLO_X, HOLO_HEIGHT, (HOLO_Z_FROM + HOLO_Z_TO) / 2]}>
        <mesh
          geometry={new THREE.PlaneGeometry(HOLO_WIDTH, holoLen)}
          material={materials.holoSurface}
          rotation={[-Math.PI / 2, 0, 0]}
        />
        {[-1, 1].map((side) => (
          <mesh
            key={`holo-edge-${side}`}
            geometry={new THREE.PlaneGeometry(0.18, holoLen)}
            material={materials.holoEdge}
            rotation={[-Math.PI / 2, 0, 0]}
            position={[side * (HOLO_WIDTH / 2 - 0.15), 0.01, 0]}
          />
        ))}
      </group>

      {/* ── 路灯（高度 = 1.2 倍路宽，比例对齐）── */}
      {lamps.map((lamp, i) => (
        <group key={`lamp-${i}`} position={[lamp.x, 0, lamp.z]}>
          <mesh
            geometry={new THREE.CylinderGeometry(0.13, 0.17, LAMP_HEIGHT, 8)}
            material={materials.lamp}
            position={[0, LAMP_HEIGHT / 2, 0]}
            castShadow
          />
          <mesh
            geometry={new THREE.SphereGeometry(LAMP_HEAD, 12, 10)}
            material={materials.lampHead}
            position={[0, LAMP_HEIGHT + LAMP_HEAD * 0.6, 0]}
          />
        </group>
      ))}
    </group>
  )
}
