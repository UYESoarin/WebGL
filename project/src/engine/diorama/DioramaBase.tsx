import { useMemo } from 'react'
import * as THREE from 'three'
import type { SceneStageConfig } from '../../types/scene'

interface DioramaBaseProps extends SceneStageConfig {
  /**
   * 边界高度采样：给定时地基切片的上缘跟随地形轮廓，
   * 地形隆起处会多露出一段剖面；不给则平顶。
   */
  silhouette?: (x: number, z: number) => number
}

/**
 * 地基切片侧壁：四条边各切 `n` 段（n 应与地形网格沿边的分段数一致），
 * 上顶点 y = max(地形高度, surfaceY)，下顶点 y = 底座顶面。
 *
 * 为什么要与地形网格分段数一致：地形网格的边界顶点与这里采样点重合，
 * 两者之间的连线就完全重合，接缝处不会出现一条透光的细缝。
 */
function buildGroundSide(
  halfSize: number,
  surfaceY: number,
  groundBottom: number,
  silhouette: (x: number, z: number) => number,
  n: number,
): THREE.BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  const indices: number[] = []

  const edges: { from: [number, number]; to: [number, number]; normal: [number, number] }[] = [
    { from: [-halfSize, halfSize], to: [halfSize, halfSize], normal: [0, 1] },
    { from: [halfSize, halfSize], to: [halfSize, -halfSize], normal: [1, 0] },
    { from: [halfSize, -halfSize], to: [-halfSize, -halfSize], normal: [0, -1] },
    { from: [-halfSize, -halfSize], to: [-halfSize, halfSize], normal: [-1, 0] },
  ]

  let vertexOffset = 0
  for (const edge of edges) {
    const base = vertexOffset
    for (let i = 0; i <= n; i += 1) {
      const t = i / n
      const x = edge.from[0] + (edge.to[0] - edge.from[0]) * t
      const z = edge.from[1] + (edge.to[1] - edge.from[1]) * t
      const topY = Math.max(silhouette(x, z), surfaceY)
      positions.push(x, topY, z)
      normals.push(edge.normal[0], 0, edge.normal[1])
      positions.push(x, groundBottom, z)
      normals.push(edge.normal[0], 0, edge.normal[1])
    }
    for (let i = 0; i < n; i += 1) {
      const a = base + i * 2
      const b = a + 1
      const c = a + 2
      const d = a + 3
      // 绕序让法线朝外：(b−a)×(c−a) 指向边的外法线方向
      indices.push(a, b, c, b, d, c)
    }
    vertexOffset += (n + 1) * 2
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setIndex(indices)
  return geometry
}

/**
 * 博物馆式展台（Phase 4 展示形态）：
 *
 *   实心正方体底座（pedestal） → 很薄的地基切片（ground slice） → 场景内容
 *
 * 地基切片的侧壁就是「被底座切开的剖面」：平地处只有一条薄边，
 * 山体 / 礁脊隆起处才多露出一段。**不做平顶兜底面**——地形网格自己覆盖
 * 整个正方形范围，多盖一层平板会把低洼处（河谷、沙丘凹陷）盖成一块
 * 「颜色空洞」，所以这里只保留底座与侧壁。
 */
export default function DioramaBase({
  halfSize,
  surfaceY,
  groundThickness,
  pedestalHeight,
  pedestalColor,
  groundColor,
  cutColor,
  edgeSegments = 96,
  silhouette,
}: DioramaBaseProps) {
  const groundBottom = surfaceY - groundThickness

  const groundSideGeometry = useMemo(
    () => buildGroundSide(halfSize, surfaceY, groundBottom, silhouette ?? (() => surfaceY), edgeSegments),
    [halfSize, surfaceY, groundBottom, silhouette, edgeSegments],
  )

  return (
    <group>
      {/* 实心正方体底座：顶面 = 地基底面，所以地表以下永远只是一条薄剖面 */}
      <mesh position={[0, groundBottom - pedestalHeight / 2, 0]} receiveShadow>
        <boxGeometry args={[halfSize * 2, pedestalHeight, halfSize * 2]} />
        {/* 自发光极弱（≈0.35）：展台的四侧永远背光，只靠环境光会黑到和背景糊在一起，
            看起来像「底座消失」；给一点同色自发光让轮廓始终读得出来 */}
        <meshStandardMaterial
          color={pedestalColor}
          roughness={0.82}
          metalness={0.06}
          emissive={pedestalColor}
          emissiveIntensity={0.35}
        />
      </mesh>

      {/* 地基切片侧壁：剖面（纯色，后续换岩层材质） */}
      <mesh geometry={groundSideGeometry}>
        <meshStandardMaterial
          color={cutColor}
          roughness={0.9}
          metalness={0.02}
          emissive={cutColor}
          emissiveIntensity={0.22}
        />
      </mesh>

      {/* 地表底色：放在地基底面高度，只用来堵住地形网格与侧壁之间可能出现的
          极小缝隙，正常视角完全被地形网格遮住（不会形成「颜色空洞」） */}
      <mesh position={[0, groundBottom + 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[halfSize * 2, halfSize * 2]} />
        <meshStandardMaterial color={groundColor} roughness={0.95} metalness={0} />
      </mesh>
    </group>
  )
}
