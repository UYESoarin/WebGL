/**
 * 城市场景规划层（greybox v8：圆角转弯、三类道路一起加宽、全息路贴边横跨、以路宽为比例基准）。
 *
 * 比例基准（**以单行道宽为 1 个「基准单位」**，其它尺寸都按它换算）：
 *   - 车行道 ROAD_WIDTH = 9（两车道 + 余量）
 *   - 人行道 SIDEWALK_WIDTH = 4（≈ 0.44 路宽，现实约 3.5m）
 *   - 全息空中道路 HOLO_WIDTH = 5.6（≈ 0.62 路宽）
 *   - 路灯 LAMP_HEIGHT = 11（≈ 1.2 路宽；现实灯杆 8–12m）
 *   - 交通灯 TRAFFIC_LIGHT_HEIGHT = 7.4（≈ 0.82 路宽；现实 5–7m）
 *
 * 结构（作者坐标，`CITY_HALF = 20`，x 向右、z 朝相机）：
 *
 *   ┌──────── 街区（建筑铺满 = 边界墙）────────┐
 *   │ 塔（大，最高）  │ 办公楼（高于商业楼）      │
 *   │                 │ 商业楼（拉长，切角对转角） │
 *   ├── 圆角人行道 4 ──────────────────────────┤
 *   │  圆角车行道 9（L 形，转角为圆弧）          │
 *   └──────────────────────────────────────────┘
 */

import * as THREE from 'three'

export const CITY_HALF = 20

// ── 道路 ───────────────────────────────────────────────────────────────
export const ROAD_WIDTH = 9
export const ROAD_INNER = CITY_HALF - ROAD_WIDTH // 11
export const ROAD_CENTER = CITY_HALF - ROAD_WIDTH / 2 // 15.5

// ── 人行道 / 台基 ──────────────────────────────────────────────────────
export const SIDEWALK_WIDTH = 4
export const BLOCK_EDGE = ROAD_INNER - SIDEWALK_WIDTH // 7
export const PODIUM_HEIGHT = 0.42

// ── 圆角（转弯半径）─────────────────────────────────────────────────────
/** 车道内缘圆角半径（圆心在 BLOCK_EDGE 外侧一格） */
export const ROAD_CORNER_RADIUS = 6
/** 车道外缘圆角半径 */
export const ROAD_OUTER_RADIUS = 6
/** 人行道内缘圆角半径 = 车道内缘半径 − 人行道宽 */
export const SIDEWALK_CORNER_RADIUS = ROAD_CORNER_RADIUS - SIDEWALK_WIDTH

// ── 斑马线 / 交通灯 ────────────────────────────────────────────────────
export const CROSSWALK_X = 7.6
export const CROSSWALK_DEPTH = 2.8
export const CROSSWALK_STRIPES = 7
export const CROSSWALK_STRIPE_WIDTH = 0.5

// ── 全息空中道路：贴着展台边缘、沿 z 横跨整个场景 ───────────────────────
export const HOLO_WIDTH = 5.6
export const HOLO_HEIGHT = 9.2
export const HOLO_X = CITY_HALF - HOLO_WIDTH / 2 - 0.2 // 17.0：贴 +x 边缘
export const HOLO_Z_FROM = -CITY_HALF
export const HOLO_Z_TO = CITY_HALF

// ── 以路宽为基准的竖向尺寸 ──────────────────────────────────────────────
export const LAMP_HEIGHT = 11
export const LAMP_HEAD = 0.42
export const TRAFFIC_LIGHT_HEIGHT = 7.4
export const TRAFFIC_LIGHT_HEAD = 1.15

// ── 建筑（三栋，铺满街区、无缝隙、贴边；塔最大最高） ────────────────────
export interface CityBuildingSpec {
  id: 'tower' | 'commercial' | 'office'
  xMin: number
  xMax: number
  zMin: number
  zMax: number
  height: number
  crown?: 'spire' | 'chamfer' | 'antenna'
  chamfer?: number
  color: string
}

const X0 = -CITY_HALF
const Z0 = -CITY_HALF
const TOWER_EDGE = -4

export const CITY_BUILDINGS: readonly CityBuildingSpec[] = [
  // 塔：扩大到 16×16（街区最大占地），最高
  {
    id: 'tower',
    xMin: X0,
    xMax: TOWER_EDGE,
    zMin: Z0,
    zMax: TOWER_EDGE,
    height: 36,
    crown: 'spire',
    color: '#2f4f8f',
  },
  // 办公楼：深绿，20 高（高于商业楼）
  {
    id: 'office',
    xMin: X0,
    xMax: TOWER_EDGE,
    zMin: TOWER_EDGE,
    zMax: BLOCK_EDGE,
    height: 20,
    crown: 'antenna',
    color: '#2f7d52',
  },
  // 商业楼：拉长的沿街长条，切角对道路转角
  {
    id: 'commercial',
    xMin: TOWER_EDGE,
    xMax: BLOCK_EDGE,
    zMin: Z0,
    zMax: BLOCK_EDGE,
    height: 17,
    crown: 'chamfer',
    chamfer: 3.6,
    color: '#9ccf45',
  },
] as const

export interface CityLamp {
  x: number
  z: number
}

/** 路灯：+z 直路两盏，转角之后 +x 直路一盏 */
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

/** 全息车道两端：沿 z、贴 +x 边缘横跨整个场景 */
export function holoStart(): [number, number, number] {
  return [HOLO_X, HOLO_HEIGHT, HOLO_Z_FROM]
}
export function holoEnd(): [number, number, number] {
  return [HOLO_X, HOLO_HEIGHT, HOLO_Z_TO]
}

// ── 由规划参数生成的 2D 轮廓（Shape 与俯视自检共用同一份实现） ──────────────
/**
 * 圆角 L 形车行道轮廓。
 * 内缘：沿 z=ROAD_INNER 到圆角起点 → 半径 ROAD_CORNER_RADIUS 的 90° 圆弧 → 沿 x=ROAD_INNER 向下。
 * 外缘：沿 x=CITY_HALF 向上到圆角起点 → 半径 ROAD_OUTER_RADIUS 的 90° 圆弧 → 沿 z=CITY_HALF 向左。
 */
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

/** 圆角 L 形人行道轮廓（与车道内缘同一个圆心，宽度 SIDEWALK_WIDTH） */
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

/** Shape → 水平地面几何（法线朝 +Y） */
export function flatShapeToGeometry(shape: THREE.Shape): THREE.BufferGeometry {
  const geometry = new THREE.ShapeGeometry(shape, 48)
  geometry.rotateX(Math.PI / 2)
  geometry.scale(1, -1, 1)
  return geometry
}

/** 采样为 (x,z) 多边形，供自检与俯视图使用 */
export function outlineOf(shape: THREE.Shape, divisions = 24): Array<[number, number]> {
  return shape.getPoints(divisions).map((v) => [v.x, v.y] as [number, number])
}
