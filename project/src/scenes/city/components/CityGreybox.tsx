import { useMemo } from 'react'
import * as THREE from 'three'
import type { Quality } from '../../../types/scene'
import {
  CITY_HALF,
  CROSSWALK_STRIPES,
  CROSSWALK_X,
  ROAD_INSET,
  ROAD_WIDTH,
  ROAD_X,
  ROAD_Z,
  SIDEWALK_WIDTH,
  SKYWAY_HEIGHT,
  SKYWAY_WIDTH,
  createCityBuildings,
  createLampPositions,
  createTrafficLights,
} from '../roadPlan'

interface CityGreyboxProps {
  halfSize: number
  quality: Quality
}

/**
 * 城市灰盒 v3：严格按用户俯视图排布，只定位置与尺寸。
 *
 * 颜色对应（灰盒里用材质区分，便于对照俯视图）：
 *   灰 = 地面道路（L 形，贴 +z 与 +x 边）
 *   黑 = 宽人行道（从路内缘向里 7 单位，转角圆弧过渡）
 *   白 = 斑马线（横跨近侧道路，两端交通灯）
 *   浅蓝 = 空中道路（与 +x 边那段地面路俯视重叠，抬高 9.6）
 *   深蓝 = 最高塔（带塔尖）；浅绿 = 商业楼；深绿 = 办公楼
 *   深灰 = 路灯
 */
export default function CityGreybox({ halfSize, quality }: CityGreyboxProps) {
  const buildings = useMemo(() => createCityBuildings(), [])
  const lamps = useMemo(() => createLampPositions(), [])
  const trafficLights = useMemo(() => createTrafficLights(), [])

  const materials = useMemo(
    () => ({
      road: new THREE.MeshStandardMaterial({ color: '#3b4148', roughness: 0.9, metalness: 0.03 }),
      // 人行道：铺地砖感（略暖一点，跟冷灰路面区分开）
      sidewalk: new THREE.MeshStandardMaterial({ color: '#1b1e23', roughness: 0.82, metalness: 0.05 }),
      crosswalk: new THREE.MeshStandardMaterial({ color: '#d8dee6', roughness: 0.7, metalness: 0.02 }),
      skyway: new THREE.MeshStandardMaterial({ color: '#4f7fa3', roughness: 0.55, metalness: 0.25 }),
      skywayGlow: new THREE.MeshBasicMaterial({ color: '#9fd8ff' }),
      tower: new THREE.MeshStandardMaterial({ color: '#2f4f8f', roughness: 0.72, metalness: 0.12 }),
      commercial: new THREE.MeshStandardMaterial({ color: '#9ccf45', roughness: 0.7, metalness: 0.08 }),
      office: new THREE.MeshStandardMaterial({ color: '#2f7d52', roughness: 0.76, metalness: 0.06 }),
      low: new THREE.MeshStandardMaterial({ color: '#55606c', roughness: 0.84, metalness: 0.05 }),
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

  const nearRoadLength = CITY_HALF * 2
  const rightRoadLength = CITY_HALF * 2

  void quality
  void halfSize

  return (
    <group>
      {/* ── 地面道路（灰色）：近侧 + 右侧，L 形；转角用一块方形补上 ── */}
      <mesh
        geometry={new THREE.PlaneGeometry(nearRoadLength, ROAD_WIDTH)}
        material={materials.road}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.02, ROAD_Z]}
        receiveShadow
      />
      <mesh
        geometry={new THREE.PlaneGeometry(ROAD_WIDTH, rightRoadLength)}
        material={materials.road}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[ROAD_X, 0.02, 0]}
        receiveShadow
      />
      <mesh
        geometry={new THREE.PlaneGeometry(ROAD_WIDTH, ROAD_WIDTH)}
        material={materials.road}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[ROAD_X, 0.02, ROAD_Z]}
        receiveShadow
      />

      {/* ── 人行道（黑色）：从路内缘向里的宽铺装带 + 转角圆弧 ── */}
      <mesh
        geometry={new THREE.PlaneGeometry(nearRoadLength, SIDEWALK_WIDTH)}
        material={materials.sidewalk}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.05, ROAD_Z - ROAD_WIDTH / 2 - SIDEWALK_WIDTH / 2]}
        receiveShadow
      />
      <mesh
        geometry={new THREE.PlaneGeometry(SIDEWALK_WIDTH, rightRoadLength)}
        material={materials.sidewalk}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[ROAD_X - ROAD_WIDTH / 2 - SIDEWALK_WIDTH / 2, 0.05, 0]}
        receiveShadow
      />
      {/* 转角圆弧：用 RingGeometry 的 1/4 段，外径 = 宽人行道对角线一圈 */}
      <mesh
        geometry={new THREE.RingGeometry(
          SIDEWALK_WIDTH - 0.01,
          SIDEWALK_WIDTH * 1.42,
          Math.PI / 2,
          1,
          0,
          Math.PI / 2,
        )}
        material={materials.sidewalk}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[
          ROAD_X - ROAD_WIDTH / 2 - SIDEWALK_WIDTH,
          0.05,
          ROAD_Z - ROAD_WIDTH / 2 - SIDEWALK_WIDTH,
        ]}
        receiveShadow
      />

      {/* ── 斑马线（白色）：横跨近侧道路 ── */}
      {Array.from({ length: CROSSWALK_STRIPES }).map((_, i) => (
        <mesh
          key={`cw-${i}`}
          geometry={new THREE.PlaneGeometry(0.85, ROAD_WIDTH - 0.6)}
          material={materials.crosswalk}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[
            CROSSWALK_X + (i - (CROSSWALK_STRIPES - 1) / 2) * 1.35,
            0.04,
            ROAD_Z,
          ]}
        />
      ))}

      {/* ── 交通灯（斑马线两端，行人灯 + 车灯） ── */}
      {trafficLights.map(([x, z, facingCamera], i) => (
        <group key={`tl-${i}`} position={[x, 0, z]}>
          <mesh
            geometry={new THREE.CylinderGeometry(0.09, 0.11, 3.4, 6)}
            material={materials.trafficBody}
            position={[0, 1.7, 0]}
            castShadow
          />
          <mesh
            geometry={new THREE.BoxGeometry(0.42, 0.9, 0.3)}
            material={materials.trafficBody}
            position={[0, 3.5, facingCamera ? 0.16 : -0.16]}
          />
          <mesh
            geometry={new THREE.BoxGeometry(0.2, 0.2, 0.06)}
            material={materials.red}
            position={[0, 3.74, facingCamera ? 0.33 : -0.33]}
          />
          <mesh
            geometry={new THREE.BoxGeometry(0.2, 0.2, 0.06)}
            material={materials.green}
            position={[0, 3.28, facingCamera ? 0.33 : -0.33]}
          />
        </group>
      ))}

      {/* ── 空中道路（浅蓝）：与右侧道路俯视重叠，抬高横跨 ── */}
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

      {/* ── 建筑：最高塔（带塔尖）+ 商业楼 + 办公楼 + 低层 ── */}
      {buildings.map((b, i) => (
        <group key={`b-${i}`}>
          <mesh
            geometry={new THREE.BoxGeometry(b.width, b.height, b.depth)}
            material={
              b.role === 'tower'
                ? materials.tower
                : b.role === 'commercial'
                  ? materials.commercial
                  : b.role === 'office'
                    ? materials.office
                    : materials.low
            }
            position={[b.x, b.height / 2, b.z]}
            castShadow
            receiveShadow
          />
          {b.spire && (
            <>
              {/* 塔尖：收分的方锥 + 顶端发光线 */}
              <mesh
                geometry={new THREE.ConeGeometry(b.width * 0.34, b.height * 0.22, 4)}
                material={materials.tower}
                position={[b.x, b.height + b.height * 0.11, b.z]}
                rotation={[0, Math.PI / 4, 0]}
                castShadow
              />
              <mesh
                geometry={new THREE.CylinderGeometry(0.06, 0.06, b.height * 0.1, 4)}
                material={materials.skywayGlow}
                position={[b.x, b.height + b.height * 0.26, b.z]}
              />
            </>
          )}
        </group>
      ))}

      {/* ── 路灯（深灰柱 + 暖色灯头） ── */}
      {lamps.map(([x, z], i) => (
        <group key={`lamp-${i}`} position={[x, 0, z]}>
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
        position={[6.5, 0.4, ROAD_Z - 1.6]}
        rotation={[0, Math.PI / 2, 0]}
        castShadow
      />
      <group position={[ROAD_X, SKYWAY_HEIGHT + 0.9, 3.5]}>
        <mesh geometry={new THREE.BoxGeometry(1.4, 0.5, 3.2)} material={materials.craft} castShadow />
        <mesh geometry={new THREE.BoxGeometry(4.6, 0.14, 0.9)} material={materials.craft} />
      </group>

      {/* 转角与道路标高的占位参考线（灰色细条，确认边线位置） */}
      <mesh
        geometry={new THREE.BoxGeometry(CITY_HALF * 2, 0.06, 0.12)}
        material={materials.lamp}
        position={[0, 0.08, ROAD_Z + ROAD_WIDTH / 2 + ROAD_INSET / 2]}
      />
      <mesh
        geometry={new THREE.BoxGeometry(0.12, 0.06, CITY_HALF * 2)}
        material={materials.lamp}
        position={[ROAD_X + ROAD_WIDTH / 2 + ROAD_INSET / 2, 0.08, 0]}
      />
    </group>
  )
}
