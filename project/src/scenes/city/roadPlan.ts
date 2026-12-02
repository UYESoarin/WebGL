/**
 * 城市场景规划层（greybox v3，按用户俯视图排布）。
 *
 * 俯视布局（作者坐标，x 向右、z 向相机）：
 *
 *        ┌──────────── 远侧 (-z) ────────────┐
 *        │  ██ 最高塔(带塔尖)   ▓▓ 商业楼      │
 *        │  ▓▓ 办公楼                          │
 *        │                                    │
 *        │      （黑色：宽人行道 / 广场）      │
 *        │                                    │
 *        └──────────── 近侧 (+z) ────────────┘
 *                     灰色：地面道路（L 形，贴 +z 与 +x 两条边）
 *                     浅蓝：空中道路（与 +x 边那段地面路重叠、抬高）
 *                     白色：斑马线（带交通灯）
 *                     深灰：路灯
 *
 * 画面上：相机站在街角外侧，先看到 L 形道路与斑马线，再看到宽人行道，
 * 最后是贴远侧边缘的高塔与商业楼/办公楼。
 */

export const CITY_HALF = 20

/** 地面道路：L 形，贴 +z 与 +x 两条边 */
export const ROAD_WIDTH = 7
/** 路中心到展台边缘的距离 */
export const ROAD_INSET = 3.1
export const ROAD_Z = CITY_HALF - ROAD_INSET
export const ROAD_X = CITY_HALF - ROAD_INSET

/** 人行道（黑色区域）：从路内缘向里延伸的宽带，转角处圆弧过渡 */
export const SIDEWALK_WIDTH = 7
export const SIDEWALK_INNER_Z = ROAD_Z - ROAD_WIDTH / 2 - SIDEWALK_WIDTH
export const SIDEWALK_INNER_X = ROAD_X - ROAD_WIDTH / 2 - SIDEWALK_WIDTH

/** 斑马线：横跨近侧（+z）那段路 */
export const CROSSWALK_X = 2.2
export const CROSSWALK_STRIPES = 7

/** 空中道路：与 +x 边那段地面路重叠（俯视重合），抬高横跨 */
export const SKYWAY_WIDTH = 4.6
export const SKYWAY_HEIGHT = 9.6

export type BuildingRole = 'tower' | 'commercial' | 'office' | 'low'

export interface CitySlabBuilding {
  x: number
  z: number
  width: number
  depth: number
  height: number
  role: BuildingRole
  /** 是否有塔尖（只有最高塔） */
  spire?: boolean
}

/**
 * 建筑：最高塔（深蓝，带塔尖）+ 商业楼（浅绿）+ 办公楼（深绿）+ 少量低层。
 * 全部贴远侧（-z / -x）排布，背面压在展台边界上。
 */
export function createCityBuildings(): CitySlabBuilding[] {
  return [
    // 最高塔：远左角，背面压 -z、-x 两条边界
    { x: -13.2, z: -14.6, width: 11, depth: 10, height: 47, role: 'tower', spire: true },
    // 商业楼：远侧中段，细高，沿 z 拉长
    { x: -1.6, z: -16.2, width: 6.5, depth: 7.4, height: 26, role: 'commercial' },
    // 办公楼：远侧偏左，比商业楼矮
    { x: -13.6, z: -3.2, width: 8.4, depth: 6.6, height: 19, role: 'office' },
    // 低层填充：远侧偏右
    { x: 8.5, z: -16.4, width: 7, depth: 7, height: 13, role: 'low' },
    { x: 15.6, z: -10.5, width: 6, depth: 9, height: 10, role: 'low' },
  ]
}

/** 路灯（深灰）：沿人行道内侧摆两盏，靠近斑马线 */
export function createLampPositions(): Array<[number, number]> {
  return [
    [CROSSWALK_X + 4.6, ROAD_Z - ROAD_WIDTH / 2 - 2.2],
    [ROAD_X - ROAD_WIDTH / 2 - 2.4, ROAD_Z - ROAD_WIDTH / 2 - 4.6],
    [-6.5, ROAD_Z - ROAD_WIDTH / 2 - 3.2],
  ]
}

/** 交通灯位置（斑马线两端） */
export function createTrafficLights(): Array<[number, number, boolean]> {
  return [
    [CROSSWALK_X - 3.4, ROAD_Z - ROAD_WIDTH / 2 - 0.9, true],
    [CROSSWALK_X - 3.4, ROAD_Z + ROAD_WIDTH / 2 + 0.9, false],
  ]
}

/** 地面车辆：沿近侧道路从 +x 端向西开（单行道） */
export function roadStart(): { x: number; z: number } {
  return { x: CITY_HALF + 2, z: ROAD_Z }
}
export function roadEnd(): { x: number; z: number } {
  return { x: -CITY_HALF - 2, z: ROAD_Z }
}

/** 空中车道两端：沿 z 轴，与 +x 边那段地面路在俯视上重叠 */
export function skywayStart(): [number, number, number] {
  return [ROAD_X, SKYWAY_HEIGHT, -CITY_HALF - 2]
}
export function skywayEnd(): [number, number, number] {
  return [ROAD_X, SKYWAY_HEIGHT, CITY_HALF + 2]
}
