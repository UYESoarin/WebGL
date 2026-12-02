/**
 * 城市场景规划层（greybox v6：削减为三栋楼、修正尺寸、空中轨道横跨场景）。
 *
 * 结构（作者坐标，`CITY_HALF = 20`，x 向右、z 朝相机）：
 *
 *   ┌──────────── 建筑街区（block）────────────┐
 *   │  塔（街角）   商业楼                       │
 *   │  办公楼                                    │
 *   │              ← 留白（广场）→               │
 *   ├── 人行道 3.5 ─────────────────────────────┤
 *   │  车行道 7（贴 +z / +x 两条边，L 形）        │
 *   └───────────────────────────────────────────┘
 *
 * 三栋楼全部**贴街区远角**排布，把近侧（+x/+z 一侧）留成空广场——这是本场景
 * 刻意留的「留白」，也是相机看过来的前景。
 *
 * 修改位置/尺寸**只改本文件**；`CityGreybox` 只按这些数值拼几何体，
 * `scripts/check-city-plan.ts` 会对越界/重叠/带内位置做断言。
 */

export const CITY_HALF = 20

// ── 道路 ───────────────────────────────────────────────────────────────
export const ROAD_WIDTH = 7
export const ROAD_INNER = CITY_HALF - ROAD_WIDTH // 13
export const ROAD_Z = CITY_HALF - ROAD_WIDTH / 2 // 16.5
export const ROAD_X = CITY_HALF - ROAD_WIDTH / 2 // 16.5

// ── 人行道 / 台基 ──────────────────────────────────────────────────────
export const SIDEWALK_WIDTH = 3.5
export const BLOCK_EDGE = ROAD_INNER - SIDEWALK_WIDTH // 9.5
export const PODIUM_HEIGHT = 0.42

// ── 斑马线 / 交通灯 ────────────────────────────────────────────────────
/** 靠近转角一侧（真实路口的斑马线紧贴交叉口） */
export const CROSSWALK_X = 9.4
export const CROSSWALK_DEPTH = 2.8
export const CROSSWALK_STRIPES = 6
export const CROSSWALK_STRIPE_WIDTH = 0.42

// ── 空中轨道：横跨整个场景（沿 x），从展台一侧穿到另一侧 ────────────────
export const SKYWAY_Z = 11.4 // 落在「人行道/车道分界」上空，避开街区建筑
export const SKYWAY_Y = 9.6
export const SKYWAY_WIDTH = 4.2

// ── 建筑（三栋，闭合体块，坐落在台基上） ────────────────────────────────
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

export const CITY_BUILDINGS: readonly CityBuildingSpec[] = [
  // 塔：街区最远角（视觉左上），带塔尖
  {
    id: 'tower',
    xMin: -18.6,
    xMax: -10.4,
    zMin: -18.6,
    zMax: -10.4,
    height: 30,
    crown: 'spire',
    color: '#2f4f8f',
  },
  // 商业楼：塔右侧，切角朝广场
  {
    id: 'commercial',
    xMin: -8.6,
    xMax: -2.0,
    zMin: -18.0,
    zMax: -12.2,
    height: 17,
    crown: 'chamfer',
    chamfer: 2.2,
    color: '#9ccf45',
  },
  // 办公楼：塔正下方，贴 -x 边
  {
    id: 'office',
    xMin: -18.6,
    xMax: -12.0,
    zMin: -8.4,
    zMax: -2.6,
    height: 12,
    crown: 'antenna',
    color: '#2f7d52',
  },
] as const

export interface CityLamp {
  x: number
  z: number
}

/** 路灯：只两盏，沿 +z 边人行道内侧（不铺满、不重复） */
export function createLampPositions(): CityLamp[] {
  const z = ROAD_INNER - 1.2
  return [
    { x: -12.5, z },
    { x: 2.5, z },
  ]
}

/** 交通灯：一根，站在斑马线端头的路缘（人行道内缘）上 */
export function trafficLightPosition(): { x: number; z: number } {
  return { x: CROSSWALK_X + CROSSWALK_DEPTH / 2 + 0.7, z: ROAD_INNER - 0.55 }
}

/** 地面车辆：沿 +z 边单行道，从 +x 向 -x 行驶 */
export function roadStart(): { x: number; z: number } {
  return { x: CITY_HALF + 2.5, z: ROAD_Z }
}
export function roadEnd(): { x: number; z: number } {
  return { x: -CITY_HALF - 2.5, z: ROAD_Z }
}

/** 空中轨道：沿 x 横跨整个场景 */
export function skywayStart(): [number, number, number] {
  return [-CITY_HALF - 1.5, SKYWAY_Y, SKYWAY_Z]
}
export function skywayEnd(): [number, number, number] {
  return [CITY_HALF + 1.5, SKYWAY_Y, SKYWAY_Z]
}
