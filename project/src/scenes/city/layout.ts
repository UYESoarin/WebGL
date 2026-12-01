import { mulberry32 } from '../nature/terrain'

export type BuildingKind = 'slab' | 'tower' | 'setback' | 'slant' | 'cylinder'

export interface CityBuilding {
  /** 形态库（Sprint C1）：板楼/塔楼/退台/斜顶/圆柱 */
  kind: BuildingKind
  x: number
  z: number
  width: number
  depth: number
  height: number
  seed: number
  /** 0 冷色霓虹 1 暖色霓虹 */
  warm: number
  /** 立面风格（R2-C2）：玻璃幕墙整体偏冷、窗格更细长；混凝土偏暖灰、窗洞更碎 */
  style: 'glass' | 'concrete'
  /** 夜间亮灯比例（R2-C1）：整栋楼不是全亮，写字楼常见 25%–55% */
  litRatio: number
  /** 窗户色温细分（0 冷白 1 暖白），在 warm 的基础上再抖一点，避免整栋同一色 */
  tone: number
}

export interface CityLayout {
  buildings: CityBuilding[]
  /** 主干道沿 Z 轴，x ∈ [-AVENUE_HALF, AVENUE_HALF] */
  avenueHalf: number
  avenueLength: number
}

/** 只保留以场景中心为基准的一半范围：街区半径 39 */
export const CITY_HALF = 39

export const AVENUE_HALF = 7
export const AVENUE_LENGTH = 76

/** 建筑必须整体落在展台内（含屋顶设备与冠带的少量外挑） */
function fitsSlab(x: number, z: number, width: number, depth: number): boolean {
  const margin = 1.6
  return (
    Math.abs(x) + width / 2 <= CITY_HALF - margin &&
    Math.abs(z) + depth / 2 <= CITY_HALF - margin
  )
}

/**
 * 程序化城市布局（instruction/04 §1：先道路与地标，再建筑）。
 * 规则：
 *   - 沿 Z 轴一条主干道，两侧成排街区；
 *   - 街区之间留横向街道，形成透视节奏；
 *   - 中心区更高（地标），向外逐渐降低；
 *   - 全部由固定种子生成，保证每次进入一致。
 */
function pickKind(rand: () => number, height: number): BuildingKind {
  const r = rand()
  if (height > 30) return r < 0.55 ? 'tower' : r < 0.8 ? 'setback' : 'cylinder'
  if (r < 0.12) return 'cylinder'
  if (r < 0.3) return 'setback'
  if (r < 0.44) return 'slant'
  if (r < 0.56) return 'tower'
  return 'slab'
}

export function createCityLayout(seed = 51): CityLayout {
  const rand = mulberry32(seed)
  const buildings: CityBuilding[] = []

  const blockDepths = [10, 14, 11, 16, 12]
  let z = -AVENUE_LENGTH / 2

  while (z < AVENUE_LENGTH / 2) {
    const blockDepth = blockDepths[Math.floor(rand() * blockDepths.length)]
    for (const side of [-1, 1]) {
      let cursor = AVENUE_HALF + 1.5
      // 每个街区沿深度方向排 2–3 栋
      const count = 2 + Math.floor(rand() * 2)
      for (let i = 0; i < count; i += 1) {
        const width = 4 + rand() * 4.5
        const depth = 4 + rand() * 4.5
        const centerZ = z + blockDepth / 2 + (rand() - 0.5) * 2
        // 越靠近大道与中心，楼越高
        const central = 1 - Math.min(1, Math.abs(centerZ) / (AVENUE_LENGTH / 2))
        const height = 7 + rand() * 14 + central * central * 24 + (rand() > 0.9 ? 14 : 0)
        const bx = side * (cursor + width / 2)
        if (!fitsSlab(bx, centerZ, width, depth)) {
          cursor += width + 1.2
          continue
        }
        const warm = rand()
        // 高楼更可能是玻璃幕墙（整片反光立面），街区后排多为混凝土
        const glass = height > 14 ? rand() < 0.62 : rand() < 0.26
        buildings.push({
          kind: pickKind(rand, height),
          x: bx,
          z: centerZ,
          width,
          depth,
          height,
          seed: rand(),
          warm,
          style: glass ? 'glass' : 'concrete',
          litRatio: 0.25 + rand() * 0.3,
          tone: warm * 0.7 + rand() * 0.3,
        })
        cursor += width + 1.2
      }
      // 街区后排再做一排稍矮的
      const backCount = 2
      for (let i = 0; i < backCount; i += 1) {
        const width = 4 + rand() * 5
        const depth = 4 + rand() * 5
        const x = side * (cursor + 3 + i * 6 + rand() * 2)
        const backZ = z + blockDepth / 2 + (rand() - 0.5) * 4
        if (!fitsSlab(x, backZ, width, depth)) continue
        const h = 5 + rand() * 10
        const warmBack = rand()
        buildings.push({
          kind: 'slab',
          x,
          z: backZ,
          width,
          depth,
          height: h,
          seed: rand(),
          warm: warmBack,
          style: rand() < 0.18 ? 'glass' : 'concrete',
          litRatio: 0.22 + rand() * 0.3,
          tone: warmBack * 0.6 + rand() * 0.4,
        })
      }
    }
    z += blockDepth + 5 + rand() * 3
  }

  return { buildings, avenueHalf: AVENUE_HALF, avenueLength: AVENUE_LENGTH }
}
