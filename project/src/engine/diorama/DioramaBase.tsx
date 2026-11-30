import { useMemo } from 'react'
import * as THREE from 'three'

/** 每条边细分段数：20 段足够贴合地形轮廓，同时保持顶点数很低 */
const EDGE_SEGMENTS = 20

interface DioramaBaseProps {
  /** 正方形半边长：底座与地基范围一致 */
  halfSize: number
  /** 地表基准高度（局部起伏都相对它） */
  surfaceY: number
  /** 地基切片厚度：保持很薄 */
  groundThickness: number
  /** 正方体底座高度 */
  pedestalHeight: number
  /** 底座纯色 */
  pedestalColor: string
  /** 地表纯色 */
  groundColor: string
  /** 地基截面色（略深） */
  cutColor: string
  /**
   * 边界高度采样：给定时地基切片的上缘跟随地形轮廓，
   * 地形隆起处会多露出一段剖面；不给则平顶。
   */
  silhouette?: (x: number, z: number) => number
}

/**
 * 地基切片侧壁：四条边各切 EDGE_SEGMENTS 段，
 * 上顶点 y = max(地形高度, surfaceY)，下顶点 y = 底座顶面。
 *
 * 这样「地表以下」的部分就是被底座切开的截面：平坦处只剩一层薄边，
 * 山体隆起处会自然露出一段剖面，而不是四周整体加厚（避免盆地感）。
 */
function buildGroundSide(
  halfSize: number,
  surfaceY: number,
  groundBottom: number,
  silhouette: (x: number, z: number) => number,
): THREE.BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  const indices: number[] = []
  const n = EDGE_SEGMENTS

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
 *   - 正方体底座：完整实心方块，纯色哑光，像博物馆的展台；
 *   - 地基切片：很薄的一层，上缘跟随地形轮廓，侧壁 = 被底座切开的剖面；
 *   - 地表顶面用纯色兜底（地形网格本身覆盖其上）。
 *
 * 这一版刻意只做「纯色形体」：先把空间关系、比例与相机构图定下来，
 * 材质与地表细节（凹凸/贴图/环境光）留到后续迭代。
 */
export default function DioramaBase({
  halfSize,
  surfaceY,
  groundThickness,
  pedestalHeight,
  pedestalColor,
  groundColor,
  cutColor,
  silhouette,
}: DioramaBaseProps) {
  const groundBottom = surfaceY - groundThickness
  const groundTop = surfaceY

  const groundSideGeometry = useMemo(
    () =>
      buildGroundSide(halfSize, groundTop, groundBottom, silhouette ?? (() => surfaceY)),
    [halfSize, groundTop, groundBottom, silhouette],
  )

  return (
    <group>
      {/* 正方体底座 */}
      <mesh position={[0, groundBottom - pedestalHeight / 2, 0]}>
        <boxGeometry args={[halfSize * 2, pedestalHeight, halfSize * 2]} />
        <meshStandardMaterial color={pedestalColor} roughness={0.82} metalness={0.06} />
      </mesh>

      {/* 地基切片：侧壁（剖面）+ 顶面兜底 + 底面兜底 */}
      <mesh geometry={groundSideGeometry}>
        <meshStandardMaterial color={cutColor} roughness={0.9} metalness={0.02} />
      </mesh>

      <mesh position={[0, groundTop - 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[halfSize * 2, halfSize * 2]} />
        <meshStandardMaterial color={groundColor} roughness={0.95} metalness={0} />
      </mesh>

      <mesh position={[0, groundBottom - 0.01, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[halfSize * 2, halfSize * 2]} />
        <meshBasicMaterial color={cutColor} />
      </mesh>
    </group>
  )
}
