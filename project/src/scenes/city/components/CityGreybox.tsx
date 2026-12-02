import { useMemo } from 'react'
import * as THREE from 'three'
import type { Quality } from '../../../types/scene'
import {
  CITY_HALF,
  ROAD_WIDTH,
  ROAD_Z,
  SIDEWALK_WIDTH,
  SKYWAY_HEIGHT,
  SKYWAY_WIDTH,
  createCityBuildings,
  skywayStart,
  skywayEnd,
} from '../roadPlan'

interface CityGreyboxProps {
  halfSize: number
  quality: Quality
}

/**
 * 城市灰盒（greybox）：先把「位置与尺寸」定下来，细节效果后置。
 *
 * 用户明确要求「先保留灰盒，把场景位置和尺寸组织好再处理」，所以这一版
 * 所有材质都是无贴图、无自发光、无后处理依赖的纯色 standard 材质：
 *   - 一条单行道（贴 +z 边）+ 内侧人行道；
 *   - 一条横跨场景的空中道路（-x,-z 角 → +x,+z 角）；
 *   - 三栋闭合盒体楼（背面同样有面）；
 *   - 一个占位车与一个占位飞行器，用来判断尺度关系。
 */
export default function CityGreybox({ halfSize, quality }: CityGreyboxProps) {
  const buildings = useMemo(() => createCityBuildings(), [])

  const materials = useMemo(
    () => ({
      road: new THREE.MeshStandardMaterial({ color: '#3a4048', roughness: 0.85, metalness: 0.05 }),
      sidewalk: new THREE.MeshStandardMaterial({ color: '#4a5058', roughness: 0.9, metalness: 0.03 }),
      lane: new THREE.MeshBasicMaterial({ color: '#c9d8e6' }),
      skyway: new THREE.MeshStandardMaterial({ color: '#2f3a46', roughness: 0.7, metalness: 0.2 }),
      building: new THREE.MeshStandardMaterial({ color: '#6b7078', roughness: 0.82, metalness: 0.05 }),
      car: new THREE.MeshStandardMaterial({ color: '#8fa3b8', roughness: 0.6, metalness: 0.2 }),
      craft: new THREE.MeshStandardMaterial({ color: '#93b0c9', roughness: 0.55, metalness: 0.25 }),
    }),
    [],
  )

  const skywayStartVec = useMemo(() => new THREE.Vector3(...skywayStart()), [])
  const skywayEndVec = useMemo(() => new THREE.Vector3(...skywayEnd()), [])

  const skywayGeometry = useMemo(() => {
    const dir = new THREE.Vector3().subVectors(skywayEndVec, skywayStartVec)
    const length = dir.length()
    const mid = new THREE.Vector3().addVectors(skywayStartVec, skywayEndVec).multiplyScalar(0.5)
    const angle = Math.atan2(dir.x, dir.z)
    const geometry = new THREE.BoxGeometry(SKYWAY_WIDTH, 0.35, length)
    geometry.rotateY(angle)
    geometry.translate(mid.x, mid.y, mid.z)
    return geometry
  }, [skywayStartVec, skywayEndVec])

  const carPosition = useMemo((): [number, number, number] => {
    // 灰盒里放一辆静态车，用于核对「车 vs 路 vs 楼」的尺度
    return [CITY_HALF * 0.35, 0.55, ROAD_Z]
  }, [])

  const craftPosition = useMemo((): [number, number, number] => {
    const t = 0.35
    return [
      skywayStartVec.x + (skywayEndVec.x - skywayStartVec.x) * t,
      SKYWAY_HEIGHT + 0.9,
      skywayStartVec.z + (skywayEndVec.z - skywayStartVec.z) * t,
    ]
  }, [skywayStartVec, skywayEndVec])

  const craftAngle = useMemo(() => {
    const dir = new THREE.Vector3().subVectors(skywayEndVec, skywayStartVec)
    return Math.atan2(dir.x, dir.z)
  }, [skywayStartVec, skywayEndVec])

  const laneLength = CITY_HALF * 2 - 2
  void quality
  void halfSize

  return (
    <group>
      {/* 单行道（贴 +z 边）：一条车行道 + 内侧人行道 + 中线虚线 */}
      <mesh
        geometry={new THREE.PlaneGeometry(laneLength, ROAD_WIDTH)}
        material={materials.road}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.02, ROAD_Z]}
        receiveShadow
      />
      <mesh
        geometry={new THREE.PlaneGeometry(laneLength, SIDEWALK_WIDTH)}
        material={materials.sidewalk}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.03, ROAD_Z - ROAD_WIDTH / 2 - SIDEWALK_WIDTH / 2]}
        receiveShadow
      />
      {Array.from({ length: 17 }).map((_, i) => (
        <mesh
          key={`dash-${i}`}
          geometry={new THREE.PlaneGeometry(0.9, 0.18)}
          material={materials.lane}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[-laneLength / 2 + 1.2 + i * (laneLength / 17), 0.045, ROAD_Z]}
        />
      ))}

      {/* 空中道路：横跨场景的一条直线（斜跨两个对角） */}
      <mesh geometry={skywayGeometry} material={materials.skyway} castShadow receiveShadow />
      <mesh
        geometry={new THREE.BoxGeometry(0.22, 0.5, skywayGeometry.parameters.depth)}
        material={materials.lane}
        position={[
          (skywayStartVec.x + skywayEndVec.x) / 2,
          SKYWAY_HEIGHT + 0.42,
          (skywayStartVec.z + skywayEndVec.z) / 2,
        ]}
        rotation={[0, craftAngle, 0]}
      />

      {/* 三栋闭合盒体楼（背面同样有面） */}
      {buildings.map((b) => (
        <mesh
          key={`b-${b.seed}`}
          geometry={new THREE.BoxGeometry(b.width, b.height, b.depth)}
          material={materials.building}
          position={[b.x, b.height / 2, b.z]}
          castShadow
          receiveShadow
        />
      ))}

      {/* 占位车与占位飞行器：只用于判断尺度，不参与动画 */}
      <mesh
        geometry={new THREE.BoxGeometry(1.1, 0.7, 2.6)}
        material={materials.car}
        position={carPosition}
        castShadow
      />
      <group position={craftPosition} rotation={[0, craftAngle, 0]}>
        <mesh geometry={new THREE.BoxGeometry(1.4, 0.5, 3.2)} material={materials.craft} castShadow />
        <mesh geometry={new THREE.BoxGeometry(4.6, 0.14, 0.9)} material={materials.craft} />
      </group>
    </group>
  )
}
