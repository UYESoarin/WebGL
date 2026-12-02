/**
 * 城市场景规划层（greybox v2，单一数据源）。
 *
 * 目标画面：**未来城市的一个街角**。
 *   - 地面是 L 形单行道——沿 -z 边向西、在 -x 角转弯后沿 -x 边向北；
 *     只有边线，没有中线虚线（单行道不需要分隔线）；
 *   - 空中车道**与地面道路同向**（沿 x 轴），平行于 -z 边那一段，横跨街角上空；
 *   - 两栋高层**贴着展台边缘**（背面正好落在展台边界上），墙角直接成为画面边界；
 *   - 其余边缘放更低的建筑，形成「高塔 + 低层街区」的层次。
 */

export const CITY_HALF = 20

/** 单行道宽度与离边的距离（路外缘与展台边缘留出人行道） */
export const ROAD_WIDTH = 7
export const ROAD_INSET = 3.4
export const SIDEWALK_WIDTH = 2.2

/** L 形道路的两段（作者坐标） */
export const ROAD_MAIN_Z = -CITY_HALF + ROAD_INSET
export const ROAD_SIDE_X = -CITY_HALF + ROAD_INSET
export const ROAD_MAIN_FROM = -CITY_HALF
export const ROAD_MAIN_TO = CITY_HALF
export const ROAD_SIDE_FROM = -CITY_HALF + ROAD_INSET
export const ROAD_SIDE_TO = CITY_HALF

/** 空中车道：与地面 -z 边那段同向（沿 x），抬高后横跨街角上空 */
export const SKYWAY_WIDTH = 4.2
export const SKYWAY_HEIGHT = 9.4
export const SKYWAY_Z = -CITY_HALF + ROAD_INSET + ROAD_WIDTH / 2 + 3.2
export const SKYWAY_FROM_X = -CITY_HALF - 1.5
export const SKYWAY_TO_X = CITY_HALF + 1.5

export interface CitySlabBuilding {
  x: number
  z: number
  width: number
  depth: number
  height: number
  /** 是否是「贴边高塔」（背面落在展台边界上） */
  tall: boolean
}

/**
 * 建筑群：两栋贴边高塔 + 四栋低层。
 * 高塔的背面（-z / -x 方向）正好压在展台边界上，等于用楼体做了画面的边框。
 */
export function createCityBuildings(): CitySlabBuilding[] {
  return [
    // 贴 -z 边的高塔：深度让背面落在 z = -CITY_HALF
    { x: -7.5, z: -CITY_HALF + 5 / 2, width: 9.5, depth: 5, height: 46, tall: true },
    // 贴 -x 边的高塔
    { x: -CITY_HALF + 4 / 2, z: -5.5, width: 4, depth: 11, height: 39, tall: true },
    // 低层：沿 -z 边往东铺
    { x: 4.5, z: -CITY_HALF + 3, width: 7.5, depth: 6, height: 15, tall: false },
    { x: 13.5, z: -CITY_HALF + 3.4, width: 6.5, depth: 6.8, height: 11, tall: false },
    // 低层：沿 -x 边往北铺
    { x: -CITY_HALF + 3.2, z: 6.5, width: 6.4, depth: 8.5, height: 13, tall: false },
    { x: -CITY_HALF + 3.6, z: 16, width: 7.2, depth: 6, height: 9, tall: false },
  ]
}

export interface RoadCorner {
  /** 转角圆心（内角） */
  x: number
  z: number
  radius: number
}

export function roadCorner(): RoadCorner {
  return { x: ROAD_SIDE_X + ROAD_WIDTH / 2, z: ROAD_MAIN_Z + ROAD_WIDTH / 2, radius: ROAD_WIDTH / 2 }
}

/** 地面车辆进场 / 出场（沿 L 形道路：从 +x 端进，转角后从 +z 端出） */
export function roadStart(): { x: number; z: number } {
  return { x: CITY_HALF - 1, z: ROAD_MAIN_Z }
}
export function roadEnd(): { x: number; z: number } {
  return { x: ROAD_SIDE_X, z: CITY_HALF - 1 }
}

/** 空中车道两端 */
export function skywayStart(): [number, number, number] {
  return [SKYWAY_FROM_X, SKYWAY_HEIGHT, SKYWAY_Z]
}
export function skywayEnd(): [number, number, number] {
  return [SKYWAY_TO_X, SKYWAY_HEIGHT, SKYWAY_Z]
}
