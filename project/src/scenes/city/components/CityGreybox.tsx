import { useMemo } from 'react'
import * as THREE from 'three'
import {
  BLOCK_SIZE,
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
  buildRoadShape,
  buildSidewalkShape,
  createLampPositions,
  flatShapeToGeometry,
  trafficLightPosition,
  type CityBuildingSpec,
} from '../roadPlan'

interface TierMesh {
  geometry: THREE.BufferGeometry
  y: number
}

/** 每栋楼按 tiers 生成若干段盒体；最底段若声明了 chamfer 则用挤出几何切角 */
function buildTiers(spec: CityBuildingSpec): TierMesh[] {
  const out: TierMesh[] = []
  let xMin = spec.xMin
  let xMax = spec.xMax
  let zMin = spec.zMin
  let zMax = spec.zMax
  let previousTop = 0
  spec.tiers.forEach((tier, i) => {
    const width = xMax - xMin
    const depth = zMax - zMin
    const height = tier.top - previousTop
    if (i === 0 && spec.chamfer) {
      const shape = new THREE.Shape()
      shape.moveTo(0, 0)
      shape.lineTo(width - spec.chamfer, 0)
      shape.lineTo(width, spec.chamfer)
      shape.lineTo(width, depth)
      shape.lineTo(0, depth)
      shape.closePath()
      const geometry: THREE.BufferGeometry = new THREE.ExtrudeGeometry(shape, {
        depth: height,
        bevelEnabled: false,
      })
      geometry.rotateX(-Math.PI / 2)
      geometry.translate(xMin, previousTop, zMax)
      out.push({ geometry, y: 0 })
    } else {
      const geometry = new THREE.BoxGeometry(width, height, depth)
      out.push({ geometry, y: previousTop + height / 2 })
    }
    previousTop = tier.top
    const nextInset = spec.tiers[i + 1]?.inset ?? 0
    const grow = nextInset - tier.inset
    if (grow > 0) {
      xMin += grow
      xMax -= grow
      zMin += grow
      zMax -= grow
    }
  })
  return out
}

/** 城市灰盒 v9：地面修复（绕序）、阶梯科技楼、建筑群占地减半、全息路抬高。 */
export default function CityGreybox() {
  const lamps = useMemo(() => createLampPositions(), [])
  const trafficLight = useMemo(() => trafficLightPosition(), [])

  const materials = useMemo(
    () => ({
      road: new THREE.MeshStandardMaterial({ color: '#3a4046', roughness: 0.94, metalness: 0.02 }),
      sidewalk: new THREE.MeshStandardMaterial({ color: '#4b5259', roughness: 0.88, metalness: 0.03 }),
      podium: new THREE.MeshStandardMaterial({ color: '#2b3138', roughness: 0.82, metalness: 0.06 }),
      plaza: new THREE.MeshStandardMaterial({ color: '#39414a', roughness: 0.86, metalness: 0.05 }),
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

  const tiersByBuilding = useMemo(() => {
    const out = {} as Record<CityBuildingSpec['id'], TierMesh[]>
    for (const b of CITY_BUILDINGS) out[b.id] = buildTiers(b)
    return out
  }, [])

  const holoLen = HOLO_Z_TO - HOLO_Z_FROM
  /** 广场：街区里没被楼占掉的内角（技术楼/办公/商业围出的 8×8 空地） */
  const plazaMin = -8
  const plazaSize = -plazaMin

  return (
    <group>
      {/* ── 圆角 L 形车行道 ── */}
      <mesh geometry={roadGeometry} material={materials.road} position={[0, 0.02, 0]} receiveShadow />
      {/* ── 圆角 L 形人行道 ── */}
      <mesh geometry={sidewalkGeometry} material={materials.sidewalk} position={[0, 0.05, 0]} receiveShadow />

      {/* ── 街区台基（建筑地面层，v9 收到 20×20）── */}
      <mesh
        geometry={new THREE.BoxGeometry(BLOCK_SIZE, PODIUM_HEIGHT, BLOCK_SIZE)}
        material={materials.podium}
        position={[-CITY_HALF + BLOCK_SIZE / 2, PODIUM_HEIGHT / 2, -CITY_HALF + BLOCK_SIZE / 2]}
        castShadow
        receiveShadow
      />
      {/* ── 广场：内角空地铺一层略亮的铺装 ── */}
      <mesh
        geometry={new THREE.PlaneGeometry(plazaSize, plazaSize)}
        material={materials.plaza}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[-plazaSize / 2, PODIUM_HEIGHT + 0.015, -plazaSize / 2]}
        receiveShadow
      />

      {/* ── 三栋楼（阶梯段）── */}
      {CITY_BUILDINGS.map((b) => {
        const cx = (b.xMin + b.xMax) / 2
        const cz = (b.zMin + b.zMax) / 2
        const topY = PODIUM_HEIGHT + b.tiers[b.tiers.length - 1].top
        return (
          <group key={b.id}>
            {tiersByBuilding[b.id].map((tier, i) => (
              <mesh
                key={`${b.id}-tier-${i}`}
                geometry={tier.geometry}
                material={buildingMaterials[b.id]}
                position={[0, PODIUM_HEIGHT + tier.y, 0]}
                castShadow
                receiveShadow
              />
            ))}
            {b.crown === 'spire' && (
              <>
                <mesh
                  geometry={new THREE.ConeGeometry(2.4, b.height * 0.14, 4)}
                  material={buildingMaterials[b.id]}
                  position={[cx, topY + b.height * 0.07, cz]}
                  rotation={[0, Math.PI / 4, 0]}
                  castShadow
                />
                <mesh
                  geometry={new THREE.CylinderGeometry(0.06, 0.06, b.height * 0.09, 4)}
                  material={materials.holoEdge}
                  position={[cx, topY + b.height * 0.185, cz]}
                />
              </>
            )}
            {b.crown === 'antenna' && (
              <mesh
                geometry={new THREE.CylinderGeometry(0.06, 0.1, b.height * 0.14, 5)}
                material={materials.pole}
                position={[cx, topY + b.height * 0.07, cz]}
              />
            )}
          </group>
        )
      })}

      {/* ── 斑马线：长轴平行车流（x），沿路宽（z）重复 ── */}
      {Array.from({ length: CROSSWALK_STRIPES }).map((_, i) => {
        const usable = CITY_HALF - ROAD_INNER - 1.2
        const step = usable / CROSSWALK_STRIPES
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

      {/* ── 交通灯 ── */}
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

      {/* ── 全息空中道路：贴 +x 边缘、沿 z 通长、抬高 14、无虚线无桥墩 ── */}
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

      {/* ── 路灯 ── */}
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
