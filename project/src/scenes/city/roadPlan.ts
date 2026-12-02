/**
 * 城市场景规划层（greybox v5：按真实「城市街角」结构重排）。
 *
 * 现实城市街角的结构（本文件的所有数值都由此推导）：
 *
 *   ┌──────────── 建筑街区（block）────────────┐
 *   │  五栋楼坐落在统一的「地面层台基」上        │
 *   │  （podium = 建筑的地面层，人行道贴着它）   │
 *   ├── 人行道 ──┬─────────────────────────────┤
 *   │  路缘    │  车行道（单行）              │
 *   └───────────┴─────────────────────────────┘
 *
 * 约定（作者坐标，`CITY_HALF = 20`，x 向右、z 朝相机）：
 *   - 车行道贴 +z 边与 +x 边（各 7 宽），两条路在 (+x,+z) 角相遇 → L 形；
 *   - 人行道 3.5 宽，夹在车行道与街区台基之间，绕转角连续；
 *   - 街区台基（podium）高 0.42，覆盖整个街区内部；五栋楼立在台基上，
 *     台基边缘就是建筑的「地面层」，人行道紧贴台基外侧；
 *   - 斑马线横跨 +z 边车行道，**条纹长轴平行于车流（x）**、沿路宽（z）重复；
 *   - 交通灯只有一根，站在斑马线端头的路缘（人行道内缘）上；
 *   - 空中道路沿 z（与 +x 边车行道同向），长度明显短于地面道路。
 *
 * 修改位置/尺寸**只改本文件**，`CityGreybox` 只负责按这些数值拼几何体。
 */

export const CITY_HALF = 20

// ── 道路 ───────────────────────────────────────────────────────────────
/** 车行道宽度（单行道，两方向各一条路） */
export const ROAD_WIDTH = 7
/** 车行道内缘：13 */
export const ROAD_INNER = CITY_HALF - ROAD_WIDTH
/** +z 边车行道中心线 z */
export const ROAD_Z = CITY_HALF - ROAD_WIDTH / 2
/** +x 边车行道中心线 x */
export const ROAD_X = CITY_HALF - ROAD_WIDTH / 2

// ── 人行道 / 台基 ──────────────────────────────────────────────────────
/** 人行道宽度 */
export const SIDEWALK_WIDTH = 3.5
/** 人行道内缘 = 街区台基外缘：9.5 */
export const BLOCK_EDGE = ROAD_INNER - SIDEWALK_WIDTH
/** 街区台基高度（= 建筑地面层） */
export const PODIUM_HEIGHT = 0.42

// ── 斑马线 / 交通灯 ────────────────────────────────────────────────────
/**
 * 斑马线中心 x（横跨 +z 边车行道）。
 * 放在**靠近转角**的一侧：真实路口的斑马线都紧贴交叉口，而不是路中段。
 */
export const CROSSWALK_X = 9.4
/** 斑马线沿车流方向的长度（跨过整条路的人行横道进深） */
export const CROSSWALK_DEPTH = 2.8
/** 条纹：宽 0.42、间距 1.12，覆盖 7 宽车道 */
export const CROSSWALK_STRIPES = 6
export const CROSSWALK_STRIPE_WIDTH = 0.42

// ── 空中道路 ───────────────────────────────────────────────────────────
export const SKYWAY_WIDTH = 4.6
export const SKYWAY_HEIGHT = 9.6
/** 沿 z 的起止（长度 26，明显短于地面路 40） */
export const SKYWAY_Z_FROM = -6
export const SKYWAY_Z_TO = 20

// ── 建筑（全部为闭合体块，坐落在台基上） ────────────────────────────────
export interface CityBuildingSpec {
  id: 'tower' | 'commercial' | 'office' | 'right-a' | 'right-b'
  /** 平面矩形（作者坐标） */
  xMin: number
  xMax: number
  zMin: number
  zMax: number
  height: number
  /** 顶部额外造型 */
  crown?: 'spire' | 'chamfer' | 'antenna'
  chamfer?: number
  color: string
}

export const CITY_BUILDINGS: readonly CityBuildingSpec[] = [
  // 深蓝塔：街区最远角（视觉左上），最高、带塔尖
  { id: 'tower', xMin: -19.6, xMax: -9, zMin: -19.6, zMax: -9, height: 34, crown: 'spire', color: '#2f4f8f' },
  // 浅绿商业楼：塔的右后方，带朝向街角的切角
  { id: 'commercial', xMin: -8.4, xMax: -1.4, zMin: -18.6, zMax: -11.6, height: 22, crown: 'chamfer', chamfer: 2.4, color: '#9ccf45' },
  // 深绿办公楼：贴 -x 边，中层
  { id: 'office', xMin: -19.6, xMax: -11.6, zMin: -7.2, zMax: -0.4, height: 15, color: '#2f7d52' },
  // 右侧上栋：近街角，高层
  { id: 'right-a', xMin: 1.2, xMax: BLOCK_EDGE, zMin: -18.6, zMax: -11.6, height: 26, crown: 'antenna', color: '#3f6f52' },
  // 右侧下栋：靠 +z 车道，中层
  { id: 'right-b', xMin: 1.2, xMax: BLOCK_EDGE, zMin: -7.2, zMax: -0.4, height: 22, color: '#4a6f43' },
] as const

export interface CityLamp {
  x: number
  z: number
}

/** 路灯：沿两条人行道的内侧边（贴台基）均匀布置 */
export function createLampPositions(): CityLamp[] {
  const inset = 1.15
  return [
    { x: -15.5, z: ROAD_INNER - inset },
    { x: -3.5, z: ROAD_INNER - inset },
    { x: 7.5, z: ROAD_INNER - inset },
    { x: ROAD_INNER - inset, z: -13 },
    { x: ROAD_INNER - inset, z: 2.5 },
  ]
}

/** 交通灯：只有一根，站在斑马线端头的路缘（人行道内缘）上 */
export function trafficLightPosition(): { x: number; z: number } {
  return { x: CROSSWALK_X + CROSSWALK_DEPTH / 2 + 0.65, z: ROAD_INNER - 0.55 }
}

/** 地面车辆：沿 +z 边单行道，从 +x 向 -x 行驶 */
export function roadStart(): { x: number; z: number } {
  return { x: CITY_HALF + 2.5, z: ROAD_Z }
}
export function roadEnd(): { x: number; z: number } {
  return { x: -CITY_HALF - 2.5, z: ROAD_Z }
}

/** 空中车道：沿 z（与 +x 边地面路同向） */
export function skywayStart(): [number, number, number] {
  return [ROAD_X, SKYWAY_HEIGHT, SKYWAY_Z_FROM]
}
export function skywayEnd(): [number, number, number] {
  return [ROAD_X, SKYWAY_HEIGHT, SKYWAY_Z_TO]
}
