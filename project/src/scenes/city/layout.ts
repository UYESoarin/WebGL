import { mulberry32 } from '../nature/terrain'

export type BuildingKind = 'slab' | 'tower' | 'setback' | 'slant' | 'cylinder'

/**
 * 建筑族（V2-C1 建筑组件库）：同一族共享「底座—楼身—屋顶」的语言，
 * 保证同类建筑放在一起协调统一；不同族之间靠高度、立面、屋顶构件区分。
 */
export type BuildingFamily = 'landmark' | 'corporate' | 'residential' | 'industrial'

/** 屋顶构件：女儿墙 / 冠环 / 天线 / 设备箱 */
export type RoofKind = 'flat' | 'parapet' | 'crown' | 'antenna'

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
  /** 建筑族：决定底座/屋顶构件与立面参数（V2-C1） */
  family: BuildingFamily
  /** 底座（裙房/石质台基）高度，0.5–1.8 */
  baseHeight: number
  /** 屋顶构件 */
  roof: RoofKind
}

/** 人行道宽度（R2-C4 街道层）：主车道两侧各一条，抬高的路缘带 */
export const SIDEWALK_WIDTH = 2.6

/** 广场（R2-C4）：主塔前的一块开阔硬地，是「主干道 → 广场 → 主塔」的落点 */
export interface CityPlaza {
  x: number
  z: number
  halfX: number
  halfZ: number
}

export interface CityLayout {
  buildings: CityBuilding[]
  plaza: CityPlaza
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

function pickFamily(rand: () => number, height: number, frontage: boolean): BuildingFamily {
  // 地标要稀缺：一座城市 1–2 栋塔就够了，否则「主塔」这个视觉焦点就没了
  if (height >= 30) return rand() < 0.35 ? 'landmark' : 'corporate'
  if (!frontage) return rand() < 0.7 ? 'residential' : 'industrial'
  if (height >= 18) return rand() < 0.78 ? 'corporate' : 'residential'
  return rand() < 0.6 ? 'residential' : 'corporate'
}

function pickRoof(family: BuildingFamily): RoofKind {
  if (family === 'landmark') return 'crown'
  if (family === 'corporate') return 'parapet'
  if (family === 'residential') return 'parapet'
  return 'flat'
}

export function createCityLayout(seed = 51): CityLayout {
  const rand = mulberry32(seed)
  const buildings: CityBuilding[] = []

  // 缩略化：街区更少更大，让少数典型建筑成为视觉主体
  const blockDepths = [30, 26]
  let z = -AVENUE_LENGTH / 2

  while (z < AVENUE_LENGTH / 2) {
    const blockDepth = blockDepths[Math.floor(rand() * blockDepths.length)]
    for (const side of [-1, 1]) {
      let cursor = AVENUE_HALF + 1.5
      // 缩略化：每个街区只留 1–2 栋（前排典型）
      const count = 1 + (rand() < 0.55 ? 1 : 0)
      for (let i = 0; i < count; i += 1) {
        const width = 7.5 + rand() * 3.5
        const depth = 7.5 + rand() * 3.5
        const centerZ = z + blockDepth / 2 + (rand() - 0.5) * 2
        // 越靠近大道与中心，楼越高
        const central = 1 - Math.min(1, Math.abs(centerZ) / (AVENUE_LENGTH / 2))
        const height = 14 + rand() * 10 + central * central * 30 + (rand() > 0.9 ? 14 : 0)
        const bx = side * (cursor + width / 2)
        if (!fitsSlab(bx, centerZ, width, depth)) {
          cursor += width + 1.2
          continue
        }
        const warm = rand()
        // 高楼更可能是玻璃幕墙（整片反光立面），街区后排多为混凝土
        const glass = height > 14 ? rand() < 0.62 : rand() < 0.26
        const family = pickFamily(rand, height, true)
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
          litRatio: 0.1 + rand() * 0.16,
          tone: warm * 0.7 + rand() * 0.3,
          family,
          baseHeight: family === 'landmark' ? 1.8 : family === 'corporate' ? 1.2 : 0.8,
          roof: pickRoof(family),
        })
        cursor += width + 1.2
      }
      // 街区后排再做一排稍矮的
      const backCount = 1
      for (let i = 0; i < backCount; i += 1) {
        const width = 4 + rand() * 5
        const depth = 4 + rand() * 5
        const x = side * (cursor + 3 + i * 6 + rand() * 2)
        const backZ = z + blockDepth / 2 + (rand() - 0.5) * 4
        if (!fitsSlab(x, backZ, width, depth)) continue
        const h = 5 + rand() * 10
        const warmBack = rand()
        const backFamily = pickFamily(rand, h, false)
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
          litRatio: 0.08 + rand() * 0.14,
          tone: warmBack * 0.6 + rand() * 0.4,
          family: backFamily,
          baseHeight: 0.6,
          roof: backFamily === 'industrial' ? 'flat' : 'parapet',
        })
      }
    }
    z += blockDepth + 5 + rand() * 3
  }

  // 保证至少有一座地标主塔：它承担整座城市的视觉焦点，
  // 没有它，天际线就是一排高度相近的盒子。
  if (!buildings.some((b) => b.family === 'landmark') && buildings.length > 0) {
    let tallest = buildings[0]
    for (const b of buildings) if (b.height > tallest.height) tallest = b
    tallest.family = 'landmark'
    tallest.roof = 'crown'
    tallest.baseHeight = 1.8
    tallest.height = Math.max(tallest.height, 34)
    tallest.style = 'glass'
  }

  // 广场（R2-C4）：主塔前面的退让空地 —— 把主塔往后让、清掉它门前的临街楼，
  // 于是「主干道 → 人行道 → 广场 → 主塔」四层进深才读得出来。
  const landmarkB = buildings.reduce(
    (best, b) => (b.height > (best?.height ?? -1) ? b : best),
    buildings[0] as CityBuilding | undefined,
  )
  let plaza: CityPlaza = { x: 0, z: 0, halfX: 5, halfZ: 7 }
  let kept = buildings
  if (landmarkB) {
    const sx = Math.sign(landmarkB.x) || 1
    const plazaHalfX = 5
    const plazaX = sx * (AVENUE_HALF + SIDEWALK_WIDTH + 0.6 + plazaHalfX)
    plaza = { x: plazaX, z: landmarkB.z, halfX: plazaHalfX, halfZ: 7 }
    // 主塔后移，给门前的广场让出空间（仍必须整体落在展台内）
    landmarkB.x = sx * Math.min(
      CITY_HALF - landmarkB.width / 2 - 2,
      plaza.x + plazaHalfX + landmarkB.width / 2 + 1.2,
    )
    kept = buildings.filter(
      (b) =>
        b === landmarkB ||
        Math.abs(b.x - plaza.x) > plaza.halfX + b.width / 2 + 1.2 ||
        Math.abs(b.z - plaza.z) > plaza.halfZ + b.depth / 2 + 1.2,
    )
  }
  return { buildings: kept.length >= 4 ? kept : buildings, plaza, avenueHalf: AVENUE_HALF, avenueLength: AVENUE_LENGTH }
}
