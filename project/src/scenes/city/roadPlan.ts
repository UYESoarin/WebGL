/**
 * 城市场景规划层（V2-C greybox 版，单一数据源）。
 *
 * 这一版只解决「位置与尺寸」，所有精致效果先关掉：
 *   - 场景半径缩到 CITY_HALF = 20（原 26），让主体在展台里更满、更「精致」；
 *   - 地面道路只保留**一条单行道**，贴着靠近相机的 +z 边，宽 7（占场景 17.5%）；
 *   - 空中道路是**横跨场景的一条直线**，从 -x-z 角上空斜跨到 +x+z 角上空；
 *   - 三栋楼全部是**闭合盒体**（背面也要有墙），贴远侧两条边，楼高 30–48。
 */

export const CITY_HALF = 20

/** 单行道：贴 +z 边、沿 -x 方向行驶 */
export const ROAD_WIDTH = 7
export const ROAD_Z = CITY_HALF - 4.2
export const SIDEWALK_WIDTH = 2.4
export const ROAD_SPEED_SCALE = 1

/** 空中道路：横跨场景的一条直线（从 -x,-z 角斜跨到 +x,+z 角） */
export const SKYWAY_WIDTH = 4.4
export const SKYWAY_HEIGHT = 9.2
export const SKYWAY_FROM: readonly [number, number] = [-CITY_HALF * 1.02, -CITY_HALF * 1.02]
export const SKYWAY_TO: readonly [number, number] = [CITY_HALF * 1.02, CITY_HALF * 1.02]

export interface CitySlabBuilding {
  x: number
  z: number
  width: number
  depth: number
  height: number
  seed: number
}

/**
 * 三栋楼：两栋贴远侧 -z 边、一栋贴远侧 -x 边。
 * 全部是闭合盒体，背面同样有墙（用户明确要求「楼房背面要闭合」）。
 */
export function createCityBuildings(): CitySlabBuilding[] {
  return [
    { x: -6.5, z: -CITY_HALF + 7.5, width: 11, depth: 10, height: 48, seed: 0.17 },
    { x: 6.8, z: -CITY_HALF + 6.6, width: 9.6, depth: 9, height: 37, seed: 0.53 },
    { x: -CITY_HALF + 6.2, z: 2.5, width: 9, depth: 11, height: 30, seed: 0.81 },
  ]
}

/** 地面车辆进场 / 出场点（沿单行道两端，简化成一条直线插值） */
export function roadStart(): { x: number; z: number } {
  return { x: CITY_HALF - 1, z: ROAD_Z }
}
export function roadEnd(): { x: number; z: number } {
  return { x: -CITY_HALF + 1, z: ROAD_Z }
}

/** 空中车道两端（世界坐标，y 由 SKYWAY_HEIGHT 决定） */
export function skywayStart(): [number, number, number] {
  return [SKYWAY_FROM[0], SKYWAY_HEIGHT, SKYWAY_FROM[1]]
}
export function skywayEnd(): [number, number, number] {
  return [SKYWAY_TO[0], SKYWAY_HEIGHT, SKYWAY_TO[1]]
}
