import { mulberry32 } from '../nature/terrain'

/**
 * 城市几何规划（V2-C 重做）。
 *
 * 设计意图（用户要求 + GPT 指导）：
 *   - 小巧、留白：整座城市只保留「一条道路 + 两到三栋楼 + 一块广场空地」；
 *   - 道路贴着场景的一条边，从对角一端绕一个转角走向另一端，宽度不超过场景一半；
 *   - 空中道路平行于其中一段地面道路，稍窄、抬高，飞车在上面跑；
 *   - 建筑只做「朝向场景内侧的几面墙」，不需要完整的盒子。
 *
 * 所有坐标都是**作者尺度**：内容会被 `<group scale={k}>` 缩放到展台。
 */
export const CITY_HALF = 26

/** 地面道路宽度（场景宽 2×26=52，道路 14 ≈ 27%，明显小于一半） */
export const ROAD_WIDTH = 14

/** 人行道宽度 */
export const SIDEWALK_WIDTH = 3.2

/** 空中道路宽度（比地面窄） */
export const SKYWAY_WIDTH = 5.2

/** 空中道路高度 */
export const SKYWAY_HEIGHT = 7.2

/** 空中道路在世界中的横向偏移（位于地面道路内侧，与之一段平行） */
export const SKYWAY_OFFSET = 8

/** 道路采样点（XZ 平面）。从 +x/−z 角出发，沿 +x 边北上，在 +x/+z 角转弯，再沿 +z 边向西。 */
const ROAD_CONTROL: readonly (readonly [number, number])[] = [
  [CITY_HALF - 3, -CITY_HALF + 3],
  [CITY_HALF - 2, -CITY_HALF + 14],
  [CITY_HALF - 2, -2],
  [CITY_HALF - 3, CITY_HALF - 9],
  [CITY_HALF - 9, CITY_HALF - 2.5],
  [-2, CITY_HALF - 2],
  [-CITY_HALF + 10, CITY_HALF - 2],
  [-CITY_HALF + 3, CITY_HALF - 3],
]

export interface RoadNode {
  x: number
  z: number
  /** 沿程归一化参数 0..1 */
  t: number
  /** 切线（单位向量） */
  tx: number
  tz: number
  /** 法线（切线顺时针转 90°，指向道路右侧） */
  nx: number
  nz: number
}

const SAMPLES_PER_SEGMENT = 24

function buildRoadPath(): RoadNode[] {
  const raw: { x: number; z: number }[] = []
  for (let s = 0; s < ROAD_CONTROL.length - 1; s += 1) {
    const p0 = ROAD_CONTROL[Math.max(0, s - 1)]
    const p1 = ROAD_CONTROL[s]
    const p2 = ROAD_CONTROL[s + 1]
    const p3 = ROAD_CONTROL[Math.min(ROAD_CONTROL.length - 1, s + 2)]
    for (let i = 0; i < SAMPLES_PER_SEGMENT; i += 1) {
      const u = i / SAMPLES_PER_SEGMENT
      const u2 = u * u
      const u3 = u2 * u
      raw.push({
        x:
          0.5 *
          (2 * p1[0] + (-p0[0] + p2[0]) * u + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * u2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * u3),
        z:
          0.5 *
          (2 * p1[1] + (-p0[1] + p2[1]) * u + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3),
      })
    }
  }
  const last = ROAD_CONTROL[ROAD_CONTROL.length - 1]
  raw.push({ x: last[0], z: last[1] })

  // 累计弧长（用于均匀参数化）
  const lengths: number[] = [0]
  for (let i = 1; i < raw.length; i += 1) {
    lengths.push(lengths[i - 1] + Math.hypot(raw[i].x - raw[i - 1].x, raw[i].z - raw[i - 1].z))
  }
  const total = lengths[lengths.length - 1]

  return raw.map((cur, i) => {
    const ahead = raw[Math.min(raw.length - 1, i + 1)]
    const behind = raw[Math.max(0, i - 1)]
    let tx = ahead.x - behind.x
    let tz = ahead.z - behind.z
    const tl = Math.hypot(tx, tz) || 1
    tx /= tl
    tz /= tl
    return {
      x: cur.x,
      z: cur.z,
      t: lengths[i] / total,
      tx,
      tz,
      nx: -tz,
      nz: tx,
    }
  })
}

const ROAD_PATH = buildRoadPath()

export function roadPath(): readonly RoadNode[] {
  return ROAD_PATH
}

/** 空间索引：按弧长参数取最近节点（车辆用） */
export function sampleRoad(t: number, out: { x: number; z: number; tx: number; tz: number }): void {
  const clamped = Math.min(1, Math.max(0, t))
  const idx = clamped * (ROAD_PATH.length - 1)
  const i0 = Math.floor(idx)
  const i1 = Math.min(ROAD_PATH.length - 1, i0 + 1)
  const f = idx - i0
  const a = ROAD_PATH[i0]
  const b = ROAD_PATH[i1]
  out.x = a.x + (b.x - a.x) * f
  out.z = a.z + (b.z - a.z) * f
  out.tx = a.tx + (b.tx - a.tx) * f
  out.tz = a.tz + (b.tz - a.tz) * f
  const l = Math.hypot(out.tx, out.tz) || 1
  out.tx /= l
  out.tz /= l
}

/** 空中道路：与地面道路「沿 +x 边北上的那一段」平行的直线段 */
export interface SkywaySpec {
  /** 起点 xz */
  from: readonly [number, number]
  /** 终点 xz */
  to: readonly [number, number]
  y: number
  width: number
}

export const SKYWAY: SkywaySpec = {
  from: [CITY_HALF - 2 - SKYWAY_OFFSET, -CITY_HALF + 6],
  to: [CITY_HALF - 2 - SKYWAY_OFFSET, CITY_HALF - 12],
  y: SKYWAY_HEIGHT,
  width: SKYWAY_WIDTH,
}

/** 一栋楼：只做朝向场景内侧的墙面 */
export interface CityWallBuilding {
  /** 楼体中心 xz */
  x: number
  z: number
  /** 平面尺寸 */
  width: number
  depth: number
  height: number
  /** 朝向：+x / -x / +z / -z，即「可见墙面朝向场景」的方向 */
  face: '+x' | '-x' | '+z' | '-z'
  seed: number
  /** 亮灯比例（R2-C1：多数暗、少数亮） */
  litRatio: number
}

/**
 * 三栋楼贴着「没有道路的两条边」排布：
 *   - 两栋沿 -z 边（画面左边与后方），墙面朝 +z；
 *   - 一栋沿 -x 边，墙面朝 +x。
 * 其余几面墙朝向场景外，永远看不到，所以不建。
 */
export function createCityBuildings(): CityWallBuilding[] {
  const rand = mulberry32(20240706)
  return [
    {
      x: -6,
      z: -CITY_HALF + 10,
      width: 22,
      depth: 20,
      height: 34,
      face: '+z',
      seed: rand(),
      litRatio: 0.14 + rand() * 0.1,
    },
    {
      x: -CITY_HALF + 9,
      z: -CITY_HALF + 6,
      width: 18,
      depth: 18,
      height: 26,
      face: '+x',
      seed: rand(),
      litRatio: 0.1 + rand() * 0.1,
    },
    {
      x: -CITY_HALF + 10,
      z: -2,
      width: 18,
      depth: 20,
      height: 21,
      face: '+x',
      seed: rand(),
      litRatio: 0.1 + rand() * 0.08,
    },
  ]
}

/** 路灯位置：沿道路一侧等距取点，向外偏移到人行道外缘 */
export function createLampPositions(count = 7): { x: number; z: number; faceX: number; faceZ: number }[] {
  const lamps: { x: number; z: number; faceX: number; faceZ: number }[] = []
  for (let i = 0; i < count; i += 1) {
    const t = 0.06 + (i / Math.max(1, count - 1)) * 0.86
    const idx = Math.min(ROAD_PATH.length - 1, Math.round(t * (ROAD_PATH.length - 1)))
    const n = ROAD_PATH[idx]
    // 灯装在道路内侧（远离场景边界的一侧），避免伸出台面
    const inward = n.nx * n.x + n.nz * n.z > 0 ? -1 : 1
    const off = ROAD_WIDTH / 2 + SIDEWALK_WIDTH * 0.75
    lamps.push({
      x: n.x + n.nx * off * inward,
      z: n.z + n.nz * off * inward,
      faceX: n.nx * inward,
      faceZ: n.nz * inward,
    })
  }
  return lamps
}

/** 全息屏挂点：楼体墙面上的 u/v 位置（uv 为该墙面的 0..1 参数） */
export interface HoloAnchor {
  building: number
  u: number
  v: number
  width: number
  height: number
  seed: number
}

export function createHoloAnchors(): HoloAnchor[] {
  return [
    { building: 0, u: 0.3, v: 0.55, width: 12, height: 7.4, seed: 0.17 },
    { building: 0, u: 0.72, v: 0.28, width: 8.5, height: 5.2, seed: 0.63 },
    { building: 2, u: 0.55, v: 0.62, width: 9.5, height: 5.8, seed: 0.41 },
  ]
}
