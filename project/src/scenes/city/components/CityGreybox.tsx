import { useMemo } from 'react'
import * as THREE from 'three'
import type { Quality } from '../../../types/scene'
import {
  CITY_HALF,
  ROAD_MAIN_FROM,
  ROAD_MAIN_TO,
  ROAD_MAIN_Z,
  ROAD_SIDE_FROM,
  ROAD_SIDE_TO,
  ROAD_SIDE_X,
  ROAD_WIDTH,
  SIDEWALK_WIDTH,
  SKYWAY_FROM_X,
  SKYWAY_HEIGHT,
  SKYWAY_TO_X,
  SKYWAY_WIDTH,
  SKYWAY_Z,
  createCityBuildings,
  roadCorner,
} from '../roadPlan'

interface CityGreyboxProps {
  halfSize: number
  quality: Quality
}

/**
 * 城市灰盒 v2：只定「位置与尺寸」。
 *
 * 构图目标：未来城市的一个街角。
 *   - L 形单行道沿 -z 边、在 -x 角转弯后沿 -x 边向北（单行道不画中线，只画边线）；
 *   - 空中车道与地面 -z 边那段**同向**（都沿 x），平移到街角上空横跨；
 *   - 两栋高塔背面压在展台边界上（等于用楼体做画框），其余低层建筑把边缘填满。
 */
export default function CityGreybox({ halfSize, quality }: CityGreyboxProps) {
  const buildings = useMemo(() => createCityBuildings(), [])
  const corner = useMemo(() => roadCorner(), [])

  const materials = useMemo(
    () => ({
      road: new THREE.MeshStandardMaterial({ color: '#31373f', roughness: 0.88, metalness: 0.04 }),
      sidewalk: new THREE.MeshStandardMaterial({ color: '#454b54', roughness: 0.9, metalness: 0.03 }),
      line: new THREE.MeshBasicMaterial({ color: '#b9c8d6' }),
      skyway: new THREE.MeshStandardMaterial({ color: '#2b343f', roughness: 0.65, metalness: 0.25 }),
      tower: new THREE.MeshStandardMaterial({ color: '#767c85', roughness: 0.8, metalness: 0.06 }),
      low: new THREE.MeshStandardMaterial({ color: '#5d646d', roughness: 0.84, metalness: 0.05 }),
      car: new THREE.MeshStandardMaterial({ color: '#93a7bb', roughness: 0.6, metalness: 0.2 }),
      craft: new THREE.MeshStandardMaterial({ color: '#9dbad2', roughness: 0.55, metalness: 0.25 }),
    }),
    [],
  )

  const mainLength = ROAD_MAIN_TO - ROAD_MAIN_FROM
  const sideLength = ROAD_SIDE_TO - ROAD_SIDE_FROM
  const mainCenterX = (ROAD_MAIN_FROM + ROAD_MAIN_TO) / 2
  const sideCenterZ = (ROAD_SIDE_FROM + ROAD_SIDE_TO) / 2
  const skyLength = SKYWAY_TO_X - SKYWAY_FROM_X
  void quality
  void halfSize

  return (
    <group>
      {/* ---- L 形单行道：沿 -z 边一段 + 沿 -x 边一段 + 转角方形补块 ---- */}
      <mesh
        geometry={new THREE.PlaneGeometry(mainLength, ROAD_WIDTH)}
        material={materials.road}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[mainCenterX, 0.02, ROAD_MAIN_Z]}
        receiveShadow
      />
      <mesh
        geometry={new THREE.PlaneGeometry(ROAD_WIDTH, sideLength)}
        material={materials.road}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[ROAD_SIDE_X, 0.02, sideCenterZ]}
        receiveShadow
      />
      <mesh
        geometry={new THREE.PlaneGeometry(ROAD_WIDTH, ROAD_WIDTH)}
        material={materials.road}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[corner.x, 0.02, corner.z]}
        receiveShadow
      />

      {/* 单行道边线（只画外侧一条实线，不画中线） */}
      <mesh
        geometry={new THREE.PlaneGeometry(mainLength, 0.16)}
        material={materials.line}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[mainCenterX, 0.045, ROAD_MAIN_Z + ROAD_WIDTH / 2 - 0.3]}
      />
      <mesh
        geometry={new THREE.PlaneGeometry(0.16, sideLength)}
        material={materials.line}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[ROAD_SIDE_X + ROAD_WIDTH / 2 - 0.3, 0.045, sideCenterZ]}
      />

      {/* 内侧人行道（转角处的两条） */}
      <mesh
        geometry={new THREE.PlaneGeometry(mainLength, SIDEWALK_WIDTH)}
        material={materials.sidewalk}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[mainCenterX, 0.03, ROAD_MAIN_Z - ROAD_WIDTH / 2 - SIDEWALK_WIDTH / 2]}
        receiveShadow
      />
      <mesh
        geometry={new THREE.PlaneGeometry(SIDEWALK_WIDTH, sideLength)}
        material={materials.sidewalk}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[ROAD_SIDE_X - ROAD_WIDTH / 2 - SIDEWALK_WIDTH / 2, 0.03, sideCenterZ]}
        receiveShadow
      />

      {/* ---- 空中车道：与地面 -z 段同向（沿 x），横跨街角上空 ---- */}
      <mesh
        geometry={new THREE.BoxGeometry(skyLength, 0.3, SKYWAY_WIDTH)}
        material={materials.skyway}
        position={[(SKYWAY_FROM_X + SKYWAY_TO_X) / 2, SKYWAY_HEIGHT, SKYWAY_Z]}
        castShadow
        receiveShadow
      />
      <mesh
        geometry={new THREE.BoxGeometry(skyLength, 0.1, 0.18)}
        material={materials.line}
        position={[(SKYWAY_FROM_X + SKYWAY_TO_X) / 2, SKYWAY_HEIGHT + 0.22, SKYWAY_Z]}
      />

      {/* ---- 建筑：贴边高塔 + 低层 ---- */}
      {buildings.map((b, i) => (
        <mesh
          key={`b-${i}`}
          geometry={new THREE.BoxGeometry(b.width, b.height, b.depth)}
          material={b.tall ? materials.tower : materials.low}
          position={[b.x, b.height / 2, b.z]}
          castShadow
          receiveShadow
        />
      ))}

      {/* ---- 占位车与飞行器（只看尺度） ---- */}
      <mesh
        geometry={new THREE.BoxGeometry(1.1, 0.7, 2.6)}
        material={materials.car}
        position={[CITY_HALF * 0.45, 0.35, ROAD_MAIN_Z]}
        castShadow
      />
      <group position={[0, SKYWAY_HEIGHT + 0.85, SKYWAY_Z]}>
        <mesh geometry={new THREE.BoxGeometry(1.4, 0.5, 3.2)} material={materials.craft} castShadow />
        <mesh geometry={new THREE.BoxGeometry(4.6, 0.14, 0.9)} material={materials.craft} />
      </group>
    </group>
  )
}
