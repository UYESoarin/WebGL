/**
 * 城市场景规划层（greybox v9）。
 *
 * 用户判据（v9）：缩小建筑群占地；修地面丢失；空中道路抬高；科技楼（深蓝）分层成阶梯塔；整体高度翻倍。
 *
 * 比例基准（**以单行道宽为 1 个基准单位**）：
 *   - 车行道 ROAD_WIDTH = 9，人行道 SIDEWALK_WIDTH = 5.5，全息路 HOLO_WIDTH = 8
 *   - 路灯 LAMP_HEIGHT = 11（1.22 路宽），交通灯 TRAFFIC_LIGHT_HEIGHT = 7.4（0.82 路宽）
 *
 * 平面结构（作者坐标，x 右、z 朝相机，CITY_HALF = 20）：
 *
 *   ┌ 建筑群（L 形贴两侧远边）──┬─ 广场（留白） ┐
 *   │ 塔 12×12（3 段阶梯）      │              │
 *   │ 办公 12×8（深绿）         │ 8×8 空地      │
 *   ├───────── 商业楼 8×12（浅绿，切角）────────┤
 *   │ 人行道 4（圆角）                          │
 *   │ 车行道 9（圆角 L 形）                     │
 *   └───────────────────────────────────────────┘
 *   全息空中道路贴 +x 边、沿 z 通长
 */
import * as THREE from 'three'
import { CITY_HALF } from './scale.ts'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export { CITY_HALF } from './scale.ts'

// ── 道路 ───────────────────────────────────────────────────────────────
export const ROAD_WIDTH = 9
export const ROAD_INNER = CITY_HALF - ROAD_WIDTH // 11
/** 人行道相对车行道的高差，也作为路缘侧壁的高度 */
export const CURB_HEIGHT = 0.03
export const ROAD_CENTER = CITY_HALF - ROAD_WIDTH / 2 // 15.5

// ── 人行道 / 台基 ──────────────────────────────────────────────────────
export const SIDEWALK_WIDTH = 5.5
/** 街区边界（人行道内缘）：x, z ∈ [-CITY_HALF, BLOCK_EDGE] */
export const BLOCK_EDGE = ROAD_INNER - SIDEWALK_WIDTH // 7
export const BLOCK_SIZE = BLOCK_EDGE + CITY_HALF // 20
export const PODIUM_HEIGHT = 0.42

// ── 圆角 ───────────────────────────────────────────────────────────────
export const ROAD_CORNER_RADIUS = 7.5
export const ROAD_OUTER_RADIUS = 6
/** 人行道内缘与车道内缘同心：半径 = 车道内缘半径 − 人行道宽 */
export const SIDEWALK_CORNER_RADIUS = ROAD_CORNER_RADIUS - SIDEWALK_WIDTH

// ── 斑马线 / 交通灯 ────────────────────────────────────────────────────
export const CROSSWALK_X = 7.6
export const CROSSWALK_DEPTH = 4.2
export const CROSSWALK_STRIPES = 4
export const CROSSWALK_STRIPE_WIDTH = 0.5

// ── 全息空中道路（贴 +x 边、通长；v9 抬高） ─────────────────────────────
export const HOLO_WIDTH = 8
export const HOLO_HEIGHT = 14
export const HOLO_X = CITY_HALF - HOLO_WIDTH / 2 - 0.2
export const HOLO_Z_FROM = -CITY_HALF
export const HOLO_Z_TO = CITY_HALF

// ── 以路宽为基准的竖向尺寸 ──────────────────────────────────────────────
export const LAMP_HEIGHT = 11.0
export const LAMP_HEAD = 0.52
export const TRAFFIC_LIGHT_HEIGHT = 8.0
export const TRAFFIC_LIGHT_HEAD = 0.95

// ── 建筑 ───────────────────────────────────────────────────────────────
export interface CityTier {
  /** 相对上一段每边内缩多少 */
  inset: number
  /** 本段顶部高度（绝对高度） */
  top: number
}

export interface CityBuildingSpec {
  id: 'tower' | 'commercial' | 'office'
  xMin: number
  xMax: number
  zMin: number
  zMax: number
  /** 最高点（含塔尖） */
  height: number
  /** 阶梯段（从底到顶）；缺省视为单段 */
  tiers: readonly CityTier[]
  crown?: 'spire' | 'antenna' | 'chamfer'
  chamfer?: number
  color: string
}

export const X0 = -CITY_HALF
export const Z0 = -CITY_HALF
/** 科技楼平面边长（用户要求「拓宽深蓝」）：从 12 加到 16 */
export const TOWER_SIZE = 16

export const CITY_BUILDINGS: readonly CityBuildingSpec[] = [
  // 科技楼（深蓝）：16×16 压住展台远角，单一体量，总高 90（用户 m08210：上半部分与顶部稍微抬回）
  {
    id: 'tower',
    xMin: X0,
    xMax: X0 + TOWER_SIZE,
    zMin: Z0,
    zMax: Z0 + TOWER_SIZE,
    height: 90,
    tiers: [{ inset: 0, top: 90 }],
    color: '#1b2a44',   // 未来风：冷蓝钢（原 #2a3a63 偏亮宝蓝）
  },
  // 办公楼（深绿）：12×13.5，贴 -x 边铺到人行道边界，单一体量，总高 52（用户要求抬高）
  {
    id: 'office',
    xMin: X0,
    xMax: X0 + TOWER_SIZE,
    zMin: Z0 + TOWER_SIZE,
    zMax: BLOCK_EDGE,
    height: 52,
    tiers: [{ inset: 0, top: 52 }],
    color: '#1a2f38',   // 未来风：青灰（原 #22403a 偏墨绿）
  },
  // 商业楼（浅绿）：13.5×25.5 把余下街区铺满（贴 -z 边与人行道边界），切角正对道路转角，总高 26（用户要求降低）
  {
    id: 'commercial',
    xMin: X0 + TOWER_SIZE,
    xMax: BLOCK_EDGE,
    zMin: Z0,
    zMax: BLOCK_EDGE,
    height: 26,
    tiers: [{ inset: 0, top: 26 }],
    crown: 'chamfer',
    chamfer: 3.6,
    color: '#2b3a45',   // 未来风：冷灰蓝（原 #5b6b33 偏橄榄绿）
  },
] as const

export interface CityLamp {
  x: number
  z: number
}

/** 路灯：+z 直路两盏，转角之后 +x 直路一盏（都在人行道带内） */
export function createLampPositions(): CityLamp[] {
  const inset = 1.3
  return [
    { x: -13, z: ROAD_INNER - inset },
    { x: 1.5, z: ROAD_INNER - inset },
    { x: ROAD_INNER - inset, z: -10.5 },
  ]
}

/** 交通灯：一根，站在斑马线端头的路缘上 */
export function trafficLightPosition(): { x: number; z: number } {
  return { x: CROSSWALK_X + CROSSWALK_DEPTH / 2 + 0.8, z: ROAD_INNER - 0.6 }
}

/** 地面车辆：沿 +z 边单行道，从 +x 向 -x 行驶 */
export function roadStart(): { x: number; z: number } {
  return { x: CITY_HALF + 3, z: ROAD_CENTER }
}
export function roadEnd(): { x: number; z: number } {
  return { x: -CITY_HALF - 3, z: ROAD_CENTER }
}

/** 全息车道两端 */
export function holoStart(): [number, number, number] {
  return [HOLO_X, HOLO_HEIGHT, HOLO_Z_FROM]
}
export function holoEnd(): [number, number, number] {
  return [HOLO_X, HOLO_HEIGHT, HOLO_Z_TO]
}

// ── 由规划参数生成的 2D 轮廓（Shape 与俯视自检共用同一份实现） ──────────────
export function buildRoadShape(): THREE.Shape {
  const inner = ROAD_INNER
  const outer = CITY_HALF
  const cxIn = inner - ROAD_CORNER_RADIUS
  const cxOut = outer - ROAD_OUTER_RADIUS
  const s = new THREE.Shape()
  s.moveTo(-CITY_HALF, inner)
  s.lineTo(cxIn, inner)
  s.absarc(cxIn, cxIn, ROAD_CORNER_RADIUS, Math.PI / 2, 0, true)
  s.lineTo(inner, -CITY_HALF)
  s.lineTo(outer, -CITY_HALF)
  s.lineTo(outer, cxOut)
  s.absarc(cxOut, cxOut, ROAD_OUTER_RADIUS, 0, Math.PI / 2, false)
  s.lineTo(-CITY_HALF, outer)
  s.closePath()
  return s
}

/**
 * 圆角人行道：夹在「街区边界」与「车道内缘」之间，宽度恰好 SIDEWALK_WIDTH。
 * 内缘圆弧与车道内缘**同心**（半径 R − SIDEWALK_WIDTH），所以转角是平滑的圆环带。
 */
export function buildSidewalkShape(): THREE.Shape {
  const inner = ROAD_INNER
  const sw = BLOCK_EDGE
  const cx = inner - ROAD_CORNER_RADIUS
  const s = new THREE.Shape()
  s.moveTo(-CITY_HALF, sw)
  s.lineTo(cx, sw)
  s.absarc(cx, cx, SIDEWALK_CORNER_RADIUS, Math.PI / 2, 0, true)
  s.lineTo(sw, -CITY_HALF)
  s.lineTo(inner, -CITY_HALF)
  s.lineTo(inner, cx)
  s.absarc(cx, cx, ROAD_CORNER_RADIUS, 0, Math.PI / 2, false)
  s.lineTo(-CITY_HALF, inner)
  s.closePath()
  return s
}

/**
 * Shape → 水平地面几何。
 *
 * 关键（v9 修复「地面丢失」）：`rotateX(π/2)` 让法线朝 -Y，`scale(1,-1,1)` 把法线翻回 +Y
 * 但**不翻转三角形绕序**，正面会被背面剔除掉。这里显式反转索引绕序，法线与绕序才一致。
 */
/**
 * 把二维轮廓挤出成「有厚度的板」：平面仍在 XZ 上，厚度沿 -Y 方向长出去。
 *
 * 用途：人行道比车行道高 3 厘米。若只铺一张平面（`flatShapeToGeometry`），
 * 这 3 厘米就是**没有侧壁的悬空台阶**——路面被水洼压暗之后，
 * 人行道看起来就像一块浮在路上的板（用户 m08800 的「明显分层」）。
 * 挤出之后多出一圈真实的侧壁，台阶读作「路缘石」。
 */
export function slabShapeToGeometry(shape: THREE.Shape, thickness: number): THREE.BufferGeometry {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: 48,
  })
  geometry.rotateX(Math.PI / 2)
  geometry.scale(1, -1, 1)
  geometry.computeVertexNormals()
  return geometry
}

export function flatShapeToGeometry(shape: THREE.Shape): THREE.BufferGeometry {
  const geometry = new THREE.ShapeGeometry(shape, 48)
  geometry.rotateX(Math.PI / 2)
  geometry.scale(1, -1, 1)
  const index = geometry.getIndex()
  if (index) {
    const array = index.array as unknown as number[]
    for (let i = 0; i < array.length; i += 3) {
      const tmp = array[i]
      array[i] = array[i + 2]
      array[i + 2] = tmp
    }
    index.needsUpdate = true
  }
  geometry.computeVertexNormals()
  return geometry
}

/**
 * 湿面几何：**车行道 ∪ 人行道**。
 *
 * 之前雨水层只铺在车行道上，所以人行道永远是干的（用户 m08545 指出）。
 * 这里把两块轮廓合并成一份几何，并用顶点属性 `aSurface` 标记来源
 * （0 = 车行道、1 = 人行道），着色器据此降低人行道的积水强度与反射强度——
 * 人行道是铺装面，本来就不该和沥青一样镜面。
 */
export function buildWetSurfaceGeometry(): THREE.BufferGeometry {
  const road = flatShapeToGeometry(buildRoadShape())
  const walk = flatShapeToGeometry(buildSidewalkShape())

  const tag = (geometry: THREE.BufferGeometry, value: number) => {
    const count = geometry.getAttribute('position').count
    geometry.setAttribute('aSurface', new THREE.BufferAttribute(new Float32Array(count).fill(value), 1))
    return geometry
  }

  const merged = mergeGeometries([tag(road, 0), tag(walk, 1)], false)
  merged.computeBoundingSphere()
  return merged
}

/** 采样为 (x,z) 多边形，供自检与俯视图使用 */
export function outlineOf(shape: THREE.Shape, divisions = 24): Array<[number, number]> {
  return shape.getPoints(divisions).map((v) => [v.x, v.y] as [number, number])
}

// ── 建筑几何（3D 自检与场景共用同一份实现） ────────────────────────────
export interface TierMesh {
  geometry: THREE.BufferGeometry
  y: number
  /** 该段的平面尺寸（单位）——立面着色器要用它算「米制窗格」 */
  width: number
  depth: number
  /** 该段的高度（单位） */
  height: number
  /** 该段在对象空间里的底边 y（盒子是 -h/2，挤出体是 0） */
  baseY: number
  /** 该段几何已经归心，网格需要平移回它的平面中心（盒子段是 0,0） */
  centerX: number
  centerZ: number
}

/** 每栋楼按 tiers 生成若干段盒体；最底段若声明了 chamfer 则用挤出几何切角 */
export function buildBuildingTiers(spec: CityBuildingSpec): TierMesh[] {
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
      // 关键：挤出段的顶点在「绝对坐标」里（xMin..xMax / zMin..zMax），
      // 而盒子段的顶点在「以自身中心为原点」。立面着色器按中心约定算窗格
      // （facadeU = pos + W/2），不归心的话这一面会整体偏出窗口范围——
      // 商业楼整面发空就是这个原因（探针：bbox x[-4,5.5] z[-20,5.5]）。
      geometry.translate(-(xMin + xMax) / 2, 0, -(zMin + zMax) / 2)
      out.push({ geometry, y: 0, width, depth, height, baseY: 0, centerX: (xMin + xMax) / 2, centerZ: (zMin + zMax) / 2 })
    } else {
      // 关键：BoxGeometry 以原点为中心，必须平移到该段的平面中心，
      // 否则所有楼段都会叠在场景中心（v9 渲染成「一摞盒子」的真因）。
      // 盒子顶点本身以原点为中心；这里**不再**把顶点平移到楼位，
      // 而是让网格 position 承担平面位置（centerX/centerZ）。
      // 立面着色器按「以自身中心为原点」算 facadeU = pos.x + W/2，
      // 顶点一旦带上绝对坐标，整面墙就会判在窗格外 -> 一面窗都不画（塔/办公发空）。
      const geometry = new THREE.BoxGeometry(width, height, depth)
      out.push({
        geometry,
        y: previousTop + height / 2,
        width,
        depth,
        height,
        baseY: -height / 2,
        centerX: (xMin + xMax) / 2,
        centerZ: (zMin + zMax) / 2,
      })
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
