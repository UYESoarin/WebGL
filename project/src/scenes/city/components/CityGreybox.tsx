import { useMemo } from 'react'
import * as THREE from 'three'
import type { Quality } from '../../../types/scene'
import {
  CITY_HALF,
  COMMERCIAL,
  CROSSWALK_STRIPES,
  CROSSWALK_WIDTH,
  CROSSWALK_X,
  OFFICE,
  ROAD_INNER,
  ROAD_WIDTH,
  ROAD_X,
  ROAD_Z,
  SIDEWALK_INNER,
  SIDEWALK_WIDTH,
  SKYWAY_HEIGHT,
  SKYWAY_WIDTH,
  TOWER,
  createLampPositions,
  trafficLightPosition,
} from '../roadPlan'

interface CityGreyboxProps {
  halfSize: number
  quality: Quality
}

/**
 * 城市灰盒 v4：按俯视图 + 红框批注修正后的「位置与尺寸」。
 *
 *   - 地面：L 形**单行道**（一条车行道，颜色统一、无叠层）
 *   - 人行道：从路内缘向里 7 的宽铺装带，转角为 1/4 圆
 *   - 斑马线：5 条横跨车行道；交通灯**一根**，站在路缘上
 *   - 空中道路：与右侧地面路同一 x、抬高 9.6
 *   - 建筑：深蓝塔只做 L 形墙面（留白）、浅绿商业楼带切角、深绿办公楼
 */
export default function CityGreybox({ halfSize, quality }: CityGreyboxProps) {
  const lamps = useMemo(() => createLampPositions(), [])
  const trafficLight = useMemo(() => trafficLightPosition(), [])

  const materials = useMemo(
    () => ({
      road: new THREE.MeshStandardMaterial({ color: '#3c4249', roughness: 0.92, metalness: 0.02 }),
      sidewalk: new THREE.MeshStandardMaterial({ color: '#1c1f24', roughness: 0.84, metalness: 0.04 }),
      crosswalk: new THREE.MeshStandardMaterial({ color: '#dbe1e8', roughness: 0.72, metalness: 0.02 }),
      skyway: new THREE.MeshStandardMaterial({ color: '#4f7fa3', roughness: 0.55, metalness: 0.25 }),
      skywayGlow: new THREE.MeshBasicMaterial({ color: '#9fd8ff' }),
      tower: new THREE.MeshStandardMaterial({ color: '#2f4f8f', roughness: 0.7, metalness: 0.14 }),
      commercial: new THREE.MeshStandardMaterial({ color: '#9ccf45', roughness: 0.68, metalness: 0.1 }),
      office: new THREE.MeshStandardMaterial({ color: '#2f7d52', roughness: 0.76, metalness: 0.06 }),
      lamp: new THREE.MeshStandardMaterial({ color: '#3a3f46', roughness: 0.6, metalness: 0.35 }),
      lampHead: new THREE.MeshBasicMaterial({ color: '#ffe6b8' }),
      trafficBody: new THREE.MeshStandardMaterial({ color: '#2a2f36', roughness: 0.62, metalness: 0.4 }),
      red: new THREE.MeshBasicMaterial({ color: '#ff4d4d' }),
      green: new THREE.MeshBasicMaterial({ color: '#57e08a' }),
      car: new THREE.MeshStandardMaterial({ color: '#93a7bb', roughness: 0.6, metalness: 0.2 }),
      craft: new THREE.MeshStandardMaterial({ color: '#9dbad2', roughness: 0.55, metalness: 0.25 }),
    }),
    [],
  )

  // 商业楼：矩形挖掉一个切角 → Shape + Extrude，立起来
  const commercialGeometry = useMemo(() => {
    const { xMin, xMax, zMin, zMax, chamfer, height } = COMMERCIAL
    const shape = new THREE.Shape()
    shape.moveTo(xMin, zMin)
    shape.lineTo(xMax - chamfer, zMin)
    shape.lineTo(xMax, zMin + chamfer)
    shape.lineTo(xMax, zMax)
    shape.lineTo(xMin, zMax)
    shape.closePath()
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false })
    // Shape 在 XY 平面 → 旋转到 XZ 平面并把挤出方向变成 +Y
    geometry.rotateX(-Math.PI / 2)
    geometry.translate(0, height, 0)
    return geometry
  }, [])

  const towerWalls = useMemo(() => {
    const { wallAX, wallBZ, thickness, height } = TOWER
    const half = thickness / 2
    // 朝 +x 的墙：沿 z 从 -CITY_HALF 到 wallBZ
    const wallA = new THREE.BoxGeometry(thickness, height, wallBZ + CITY_HALF)
    wallA.translate(wallAX + half, height / 2, (-CITY_HALF + wallBZ) / 2)
    // 朝 +z 的墙：沿 x 从 -CITY_HALF 到 wallAX
    const wallB = new THREE.BoxGeometry(wallAX + CITY_HALF, height, thickness)
    wallB.translate((-CITY_HALF + wallAX) / 2, height / 2, wallBZ - half)
    return [wallA, wallB]
  }, [])

  const officeGeometry = useMemo(() => {
    const { xMin, xMax, zMin, zMax, height } = OFFICE
    const geometry = new THREE.BoxGeometry(xMax - xMin, height, zMax - zMin)
    geometry.translate((xMin + xMax) / 2, height / 2, (zMin + zMax) / 2)
    return geometry
  }, [])

  void halfSize
  void quality

  return (
    <group>
      {/* ── 地面道路（灰）：L 形单行道，三段不重叠 ── */}
      {/* 近侧：x 从 -CITY_HALF 到 ROAD_INNER，z 占满整条路宽 */}
      <mesh
        geometry={new THREE.PlaneGeometry(ROAD_INNER + CITY_HALF, ROAD_WIDTH)}
        material={materials.road}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[(ROAD_INNER - CITY_HALF) / 2, 0.02, ROAD_Z]}
        receiveShadow
      />
      {/* 右侧：z 从 -CITY_HALF 到 ROAD_INNER */}
      <mesh
        geometry={new THREE.PlaneGeometry(ROAD_WIDTH, ROAD_INNER + CITY_HALF)}
        material={materials.road}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[ROAD_X, 0.02, (ROAD_INNER - CITY_HALF) / 2]}
        receiveShadow
      />
      {/* 转角方块：补齐 L 的内角 */}
      <mesh
        geometry={new THREE.PlaneGeometry(ROAD_WIDTH, ROAD_WIDTH)}
        material={materials.road}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[ROAD_X, 0.02, ROAD_Z]}
        receiveShadow
      />

      {/* ── 人行道（黑）：两条矩形带 + 转角 1/4 圆，互不重叠 ── */}
      <mesh
        geometry={new THREE.PlaneGeometry(SIDEWALK_INNER + CITY_HALF, SIDEWALK_WIDTH)}
        material={materials.sidewalk}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[
          (SIDEWALK_INNER - CITY_HALF) / 2,
          0.05,
          ROAD_INNER - SIDEWALK_WIDTH / 2,
        ]}
        receiveShadow
      />
      <mesh
        geometry={new THREE.PlaneGeometry(SIDEWALK_WIDTH, SIDEWALK_INNER + CITY_HALF)}
        material={materials.sidewalk}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[ROAD_INNER - SIDEWALK_WIDTH / 2, 0.05, (SIDEWALK_INNER - CITY_HALF) / 2]}
        receiveShadow
      />
      <mesh
        geometry={new THREE.CircleGeometry(SIDEWALK_WIDTH, 24, 0, Math.PI / 2)}
        material={materials.sidewalk}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[SIDEWALK_INNER, 0.05, SIDEWALK_INNER]}
        receiveShadow
      />

      {/* ── 斑马线（白）：5 条竖条，横跨近侧车行道 ── */}
      {Array.from({ length: CROSSWALK_STRIPES }).map((_, i) => (
        <mesh
          key={`cw-${i}`}
          geometry={new THREE.PlaneGeometry(
            CROSSWALK_WIDTH / (CROSSWALK_STRIPES * 1.9),
            ROAD_WIDTH - 0.5,
          )}
          material={materials.crosswalk}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[
            CROSSWALK_X + (i - (CROSSWALK_STRIPES - 1) / 2) * (CROSSWALK_WIDTH / CROSSWALK_STRIPES) * 1.9,
            0.04,
            ROAD_Z,
          ]}
        />
      ))}

      {/* ── 交通灯（只有一根，站在路缘上） ── */}
      <group position={[trafficLight.x, 0, trafficLight.z]}>
        <mesh
          geometry={new THREE.CylinderGeometry(0.1, 0.12, 3.6, 6)}
          material={materials.trafficBody}
          position={[0, 1.8, 0]}
          castShadow
        />
        <mesh
          geometry={new THREE.BoxGeometry(0.46, 0.98, 0.3)}
          material={materials.trafficBody}
          position={[0, 3.7, 0]}
        />
        <mesh
          geometry={new THREE.BoxGeometry(0.22, 0.22, 0.06)}
          material={materials.red}
          position={[0, 3.96, 0.18]}
        />
        <mesh
          geometry={new THREE.BoxGeometry(0.22, 0.22, 0.06)}
          material={materials.green}
          position={[0, 3.46, 0.18]}
        />
      </group>

      {/* ── 空中道路（浅蓝）：与右侧道路同一 x、抬高横跨 ── */}
      <mesh
        geometry={new THREE.BoxGeometry(SKYWAY_WIDTH, 0.32, CITY_HALF * 2 + 4)}
        material={materials.skyway}
        position={[ROAD_X, SKYWAY_HEIGHT, 0]}
        castShadow
        receiveShadow
      />
      <mesh
        geometry={new THREE.BoxGeometry(0.24, 0.12, CITY_HALF * 2 + 4)}
        material={materials.skywayGlow}
        position={[ROAD_X - SKYWAY_WIDTH / 2 + 0.3, SKYWAY_HEIGHT + 0.22, 0]}
      />
      <mesh
        geometry={new THREE.BoxGeometry(0.24, 0.12, CITY_HALF * 2 + 4)}
        material={materials.skywayGlow}
        position={[ROAD_X + SKYWAY_WIDTH / 2 - 0.3, SKYWAY_HEIGHT + 0.22, 0]}
      />

      {/* ── 最高塔：只保留 L 形墙面（留白），墙角对着街角 ── */}
      {towerWalls.map((geometry, i) => (
        <mesh key={`tower-${i}`} geometry={geometry} material={materials.tower} castShadow receiveShadow />
      ))}
      {/* 塔尖：立在墙角顶端 */}
      <mesh
        geometry={new THREE.ConeGeometry(2.6, TOWER.height * 0.2, 4)}
        material={materials.tower}
        position={[TOWER.wallAX, TOWER.height + TOWER.height * 0.1, TOWER.wallBZ]}
        rotation={[0, Math.PI / 4, 0]}
        castShadow
      />
      <mesh
        geometry={new THREE.CylinderGeometry(0.07, 0.07, TOWER.height * 0.12, 4)}
        material={materials.skywayGlow}
        position={[TOWER.wallAX, TOWER.height + TOWER.height * 0.25, TOWER.wallBZ]}
      />

      {/* ── 商业楼（浅绿，带切角） ── */}
      <mesh geometry={commercialGeometry} material={materials.commercial} castShadow receiveShadow />

      {/* ── 办公楼（深绿，贴 -x 边） ── */}
      <mesh geometry={officeGeometry} material={materials.office} castShadow receiveShadow />

      {/* ── 路灯（深灰柱 + 暖色灯头） ── */}
      {lamps.map((lamp, i) => (
        <group key={`lamp-${i}`} position={[lamp.x, 0, lamp.z]}>
          <mesh
            geometry={new THREE.CylinderGeometry(0.1, 0.14, 6, 6)}
            material={materials.lamp}
            position={[0, 3, 0]}
            castShadow
          />
          <mesh
            geometry={new THREE.SphereGeometry(0.26, 10, 8)}
            material={materials.lampHead}
            position={[0, 6.1, 0]}
          />
        </group>
      ))}

      {/* ── 占位车 / 飞行器（只看尺度） ── */}
      <mesh
        geometry={new THREE.BoxGeometry(1.1, 0.7, 2.6)}
        material={materials.car}
        position={[6.5, 0.4, ROAD_Z - 1.4]}
        rotation={[0, Math.PI / 2, 0]}
        castShadow
      />
      <group position={[ROAD_X, SKYWAY_HEIGHT + 0.9, 3.5]}>
        <mesh geometry={new THREE.BoxGeometry(1.4, 0.5, 3.2)} material={materials.craft} castShadow />
        <mesh geometry={new THREE.BoxGeometry(4.6, 0.14, 0.9)} material={materials.craft} />
      </group>
    </group>
  )
}
