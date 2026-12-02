/**
 * 城市场景规划层（greybox v4，按用户俯视图 + 红框批注修正）。
 *
 * 俯视布局（作者坐标，x 向右、z 向相机，`CITY_HALF = 20`）：
 *
 *   ┌───────────────────────────────┐
 *   │ 深蓝塔（只保留朝向街角的 L 形墙面）│
 *   │        ▓ 商业楼（带切角）        │
 *   │  ▓ 办公楼                       │
 *   │                                 │
 *   │          ██ 宽人行道 ██          │
 *   └─────────── 灰色地面路 ──────────┘
 *        ↑ 白：斑马线（只一端有交通灯，灯在路缘上）
 *        ↑ 浅蓝：空中道路（与右侧地面路俯视重叠）
 *
 * 关键修正：
 *   - 地面路只保留**单行道**（一条车行道），颜色统一、没有叠层；
 *   - 斑马线 5 条竖条横跨车行道，交通灯只有**一根**、站在路缘（不是路中间）；
 *   - 建筑只保留俯视图里的三类：深蓝塔（L 形墙面，留白）、浅绿商业楼（带切角）、深绿办公楼；
 *   - 所有建筑背面都压在展台边界上（贴着），不再有「无中生有的灰盒」。
 */

export const CITY_HALF = 20

/** 地面道路：L 形，贴着 +z 与 +x 两条边；外缘正好落在展台边界上 */
export const ROAD_WIDTH = 7
export const ROAD_INNER = CITY_HALF - ROAD_WIDTH // 13：道路内缘
export const ROAD_Z = CITY_HALF - ROAD_WIDTH / 2 // 16.5：近侧道路中心
export const ROAD_X = CITY_HALF - ROAD_WIDTH / 2 // 16.5：右侧道路中心

/** 人行道（黑色区）：从路内缘向里 7 的宽铺装带 */
export const SIDEWALK_WIDTH = 7
export const SIDEWALK_INNER = ROAD_INNER - SIDEWALK_WIDTH // 6

/** 斑马线 */
export const CROSSWALK_X = 2.2
export const CROSSWALK_WIDTH = 3.4
export const CROSSWALK_STRIPES = 5

/** 空中道路：与右侧地面路俯视重叠（同一 x），抬高横跨 */
export const SKYWAY_WIDTH = 4.6
export const SKYWAY_HEIGHT = 9.6

// ── 建筑 ───────────────────────────────────────────────────────────────

/** 最高塔：只保留朝向街角的 L 形墙面（不建整栋盒子，留白） */
export const TOWER = {
  /** 朝 +x 的墙：x 固定，z 从 -CITY_HALF 到 inner */
  wallAX: -8.6,
  /** 朝 +z 的墙：z 固定，x 从 -CITY_HALF 到 inner */
  wallBZ: -8.6,
  thickness: 0.8,
  height: 47,
} as const

/** 商业楼：浅绿，带一个切角（切角朝向街角） */
export const COMMERCIAL = {
  xMin: -3.4,
  xMax: 3.2,
  zMin: -19.9,
  zMax: -12.0,
  chamfer: 2.6,
  height: 26,
} as const

/** 办公楼：深绿，贴 -x 边 */
export const OFFICE = {
  xMin: -19.9,
  xMax: -13.3,
  zMin: -6.8,
  zMax: -0.4,
  height: 19,
} as const

export interface CityLamp {
  x: number
  z: number
}

/** 路灯（深灰）：沿人行道内侧摆两盏 */
export function createLampPositions(): CityLamp[] {
  return [
    { x: CROSSWALK_X + 4.4, z: SIDEWALK_INNER + SIDEWALK_WIDTH * 0.5 },
    { x: -9.5, z: SIDEWALK_INNER + SIDEWALK_WIDTH * 0.35 },
  ]
}

/** 交通灯：只有一根，站在斑马线旁的路缘上（不占路面） */
export function trafficLightPosition(): { x: number; z: number } {
  return { x: CROSSWALK_X + CROSSWALK_WIDTH / 2 + 0.9, z: ROAD_INNER - 0.35 }
}

/** 地面车辆：单行道，沿近侧道路从 +x 向西开（只有一条车道） */
export function roadStart(): { x: number; z: number } {
  return { x: CITY_HALF + 2, z: ROAD_Z }
}
export function roadEnd(): { x: number; z: number } {
  return { x: -CITY_HALF - 2, z: ROAD_Z }
}

/** 空中车道两端：沿 z，与右侧地面路俯视重叠 */
export function skywayStart(): [number, number, number] {
  return [ROAD_X, SKYWAY_HEIGHT, -CITY_HALF - 2]
}
export function skywayEnd(): [number, number, number] {
  return [ROAD_X, SKYWAY_HEIGHT, CITY_HALF + 2]
}
