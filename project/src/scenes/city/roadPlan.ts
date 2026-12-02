/**
 * 城市场景规划层（greybox v7：建筑铺满街区、贴边、无缝隙；全息空中道路回到沿 z 方向）。
 *
 * 结构（作者坐标，`CITY_HALF = 20`，x 向右、z 朝相机）：
 *
 *   ┌──────────── 街区（建筑即边界墙）───────────┐
 *   │  塔（远角）  │                             │
 *   │  办公楼（贴 -x 边一整列）  │  商业楼（拉长，   │
 *   │                            │  切角对道路转角）│
 *   ├── 人行道 3.0 ─────────────────────────────┤
 *   │  车行道 8（贴 +z / +x 两条边，L 形）        │
 *   └───────────────────────────────────────────┘
 *
 * 三条设计约束（也由 `scripts/check-city-plan.ts` 断言）：
 *   1. 建筑**铺满街区**、彼此无缝隙，且至少一面贴到街区边界（建筑即边界墙）；
 *   2. 商业楼被拉长，其**切角**正好对着道路转角（人行道拐弯处）；
 *   3. 空中道路是**漂浮全息面**，回到「沿 z、与 +x 边地面路同向」。
 */

export const CITY_HALF = 20

// ── 道路 ───────────────────────────────────────────────────────────────
export const ROAD_WIDTH = 8
export const ROAD_INNER = CITY_HALF - ROAD_WIDTH // 12
export const ROAD_Z = CITY_HALF - ROAD_WIDTH / 2 // 16
export const ROAD_X = CITY_HALF - ROAD_WIDTH / 2 // 16

// ── 人行道 / 台基 ──────────────────────────────────────────────────────
export const SIDEWALK_WIDTH = 3
export const BLOCK_EDGE = ROAD_INNER - SIDEWALK_WIDTH // 9
export const PODIUM_HEIGHT = 0.42

// ── 斑马线 / 交通灯 ────────────────────────────────────────────────────
export const CROSSWALK_X = 8.2
export const CROSSWALK_DEPTH = 2.6
export const CROSSWALK_STRIPES = 6
export const CROSSWALK_STRIPE_WIDTH = 0.44

// ── 全息空中道路：沿 z（与 +x 边地面路同向），漂浮、无桥墩 ──────────────
export const SKYWAY_X = ROAD_X
export const SKYWAY_Y = 8.6
export const SKYWAY_WIDTH = 4.4
export const SKYWAY_Z_FROM = -14
export const SKYWAY_Z_TO = 14

// ── 建筑（三栋，铺满街区、无缝隙、贴边） ────────────────────────────────
export interface CityBuildingSpec {
  id: 'tower' | 'commercial' | 'office'
  xMin: number
  xMax: number
  zMin: number
  zMax: number
  height: number
  crown?: 'spire' | 'chamfer' | 'antenna'
  /** 切角尺寸；切角永远在 (+x, +z) 角，用来对齐道路转角 */
  chamfer?: number
  color: string
}

/** 街区内部：x/z 都是 [-CITY_HALF, BLOCK_EDGE] */
const X0 = -CITY_HALF // -20
const Z0 = -CITY_HALF // -20
/** 左列宽度（塔 + 办公楼），右边界正好与商业楼相接 */
const LEFT_COL = -10.4

export const CITY_BUILDINGS: readonly CityBuildingSpec[] = [
  // 塔：街区远角，贴 -x / -z 两边
  {
    id: 'tower',
    xMin: X0,
    xMax: LEFT_COL,
    zMin: Z0,
    zMax: LEFT_COL,
    height: 30,
    crown: 'spire',
    color: '#2f4f8f',
  },
  // 办公楼：左列下半段，贴 -x 边并接到街区 +z 边
  {
    id: 'office',
    xMin: X0,
    xMax: LEFT_COL,
    zMin: LEFT_COL,
    zMax: BLOCK_EDGE,
    height: 12,
    crown: 'antenna',
    color: '#2f7d52',
  },
  // 商业楼：拉长的沿街长条，铺满右侧与下侧；(+x,+z) 角切角对着道路转角
  {
    id: 'commercial',
    xMin: LEFT_COL,
    xMax: BLOCK_EDGE,
    zMin: Z0,
    zMax: BLOCK_EDGE,
    height: 16,
    crown: 'chamfer',
    chamfer: 3.4,
    color: '#9ccf45',
  },
] as const

export interface CityLamp {
  x: number
  z: number
}

/**
 * 路灯：三盏——+z 边直路两盏、转角之后（+x 边直路）一盏，
 * 保证「转弯之后的那段路也有灯」。
 */
export function createLampPositions(): CityLamp[] {
  const inset = 1.1
  return [
    { x: -12.5, z: ROAD_INNER - inset },
    { x: 1.5, z: ROAD_INNER - inset },
    { x: ROAD_INNER - inset, z: -9.5 },
  ]
}

/** 交通灯：一根，站在斑马线端头的路缘（人行道内缘）上 */
export function trafficLightPosition(): { x: number; z: number } {
  return { x: CROSSWALK_X + CROSSWALK_DEPTH / 2 + 0.7, z: ROAD_INNER - 0.5 }
}

/** 地面车辆：沿 +z 边单行道，从 +x 向 -x 行驶 */
export function roadStart(): { x: number; z: number } {
  return { x: CITY_HALF + 2.5, z: ROAD_Z }
}
export function roadEnd(): { x: number; z: number } {
  return { x: -CITY_HALF - 2.5, z: ROAD_Z }
}

/** 全息车道两端：沿 z（与 +x 边地面路同向） */
export function skywayStart(): [number, number, number] {
  return [SKYWAY_X, SKYWAY_Y, SKYWAY_Z_FROM]
}
export function skywayEnd(): [number, number, number] {
  return [SKYWAY_X, SKYWAY_Y, SKYWAY_Z_TO]
}
