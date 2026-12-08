import * as THREE from 'three'

/**
 * 自然场景地形（R4.1：崖角 + 弧形河 + 轻曲折，尺度按「树冠」标定）。
 *
 * 为什么再重构一次：上一版把「山脚弧线」当河心线，山地与平原的**占比**由
 * 弧半径决定，于是河成了一条细缝（宽 4.6–8.2 / 边长 54），而山体铺满半张
 * 展台，导致「场景比例范围偏大」——看上去像把一整条河谷缩进底座，而不是
 * 一段可以观赏的河岸。
 *
 * 这一版再换尺子：以**树冠**为参照（用户：一条小河不该有好几棵树宽）。
 * 河宽 13.5 → **9**（约为树冠 1.5 倍，读作「小河」），此后所有横向尺度都缩小、
 * 纵向（崖高）放大，得到「崖旁一条小河」的陡峻感。地形布局从直线河道改为
 * **以展台一角为圆心的弧形河**：山崖占住那个角，河沿崖脚绕行，草甸在外侧。
 *   - 曲流：河流在粉砂/黏土质平原上天然走蛇形，弯道波长约为河宽的 8–12 倍，
 *     幅度约为河宽的 1/4；diorama 尺度上取「两个弯、幅度 3.4」（轻微 S）。
 *   - 凹岸 / 凸岸：弯道外侧流速快→侵蚀成陡岸（这里做成崖），内侧流速慢→
 *     泥沙淤积成边滩（point bar，砂洲）——这正是「悬崖下是河水、河对岸是
 *     草坪」的地貌由来。
 *   - 崖：崖脚有重力崩塌形成的倒石锥（talus），崖面有竖向冲沟与水平岩层，
 *     崖顶是略有起伏的台地，长针叶林（排水好、风大，阔叶树站不住）。
 *   - 草坪侧：出水面先是砾砂边滩，再抬升为河漫滩草甸，远处缓坡抬升。
 *
 * 坐标约定（作者尺度，x/z ∈ [-27, 27]，相机在看 +x/+z 象限）：
 *   - 河沿 x 方向流；河心线 z = centerZ(x)；
 *   - perp > 0 = **崖侧**（-z，画面远侧）；perp < 0 = **草坪侧**（+z，近侧）。
 */

/** 地形边长（作者尺度）。展台 halfSize 11 / k≈0.407 → 世界约 22 m */
export const TERRAIN_SIZE = 54
/** 河宽：以树冠（直径约 6 作者单位）为参照，取 9 ≈ 1.5 倍树冠 */
export const RIVER_WIDTH = 9
/** 水面基准高度 */
export const WATER_LEVEL = -2.3
/** 河槽最深处的底高 */
export const RIVER_BED = WATER_LEVEL - 1.95
/** 崖顶绝对高度（水面 -2.3 以上约 20 单位；尺度缩小后崖要明显抬高） */
const CLIFF_TOP = 26.0
/** 沿程水面坡度（视觉上几乎水平） */
const WATER_SLOPE = 0.001

/** 确定性伪随机（mulberry32），植被散布共用 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---------------------------------------------------------------------------
// 基础数学
// ---------------------------------------------------------------------------

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0 || 1e-6))
  return t * t * (3 - 2 * t)
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123
  return s - Math.floor(s)
}

function valueNoise(x: number, y: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = x - xi
  const yf = y - yi
  const u = xf * xf * (3 - 2 * xf)
  const v = yf * yf * (3 - 2 * yf)
  const a = hash2(xi, yi)
  const b = hash2(xi + 1, yi)
  const c = hash2(xi, yi + 1)
  const d = hash2(xi + 1, yi + 1)
  return lerp(lerp(a, b, u), lerp(c, d, u), v)
}

function fbm(x: number, y: number, octaves = 3): number {
  let sum = 0
  let amp = 0.5
  let freq = 1
  let norm = 0
  for (let i = 0; i < octaves; i += 1) {
    sum += valueNoise(x * freq, y * freq) * amp
    norm += amp
    amp *= 0.5
    freq *= 2.03
  }
  return sum / (norm || 1)
}

/** 山脊噪声：崖面/台地的硬质起伏用它，比 fbm 更容易出「棱」 */
function ridged(x: number, y: number, octaves = 4): number {
  let sum = 0
  let amp = 0.5
  let freq = 1
  let norm = 0
  for (let i = 0; i < octaves; i += 1) {
    const n = 1 - Math.abs(valueNoise(x * freq, y * freq) * 2 - 1)
    sum += n * n * amp
    norm += amp
    amp *= 0.5
    freq *= 2.11
  }
  return sum / (norm || 1)
}

// ---------------------------------------------------------------------------
// 河心线（解析式：轻微 S 形曲流）
// ---------------------------------------------------------------------------

/**
 * 河道布局（按用户红线第三次重画）：**横穿画面中部的 S 形河**。
 * 上一版用「圆弧 + 圆心在远侧」得到的是贴着崖脚绕行的一条弧，
 * 在默认机位下会被崖体遮住、看不出走向；这里回到「z = zc(x)」的解析形式，
 * 河在第 x 方向横穿、在两个波长内摆两次，草甸在近侧（+z）、崖在远侧（−z）。
 *
 * 现实依据：蛇形河在冲积平原上弯曲，弯道波长约为河宽 8–12 倍、幅度约 1/4 宽；
 * 这里取「两个弯 + 幅度 3.4」——窄河（9）配这个幅度，弯就看出来了。
 */
/**
 * 河道走向（第七次，按用户给的俯视图重排）。
 *
 * 俯视图约定（用户画的那张）：x 向右、z 向下（屏幕向下 = +z）。
 *   · 草甸 = 绿色，占左侧与下部；
 *   · 山崖 = 米白，占右上角；
 *   · 河   = 蓝色，从左上角斜向右中，S 形穿过。
 * 于是河心线写成 z = zc(x)（沿 +x 流、整体往 −z 折），
 * 崖在 z < zc（俯视图的上侧），草甸在 z > zc（下侧）。
 * 相机放在俯视图的左下角 ≈ (−x, +z)，看向右上。
 */
const HALF = TERRAIN_SIZE * 0.5

/** 河心线 z(x)：线性从左上折到右中 + 一个正弦做 S 形 */
function centerZ(x: number): number {
  const u = (x + HALF) / TERRAIN_SIZE
  return -13 + 14 * u + 2.8 * Math.sin(u * Math.PI * 2.2 - 0.25)
}

function centerSlope(x: number): number {
  const u = (x + HALF) / TERRAIN_SIZE
  const k = (Math.PI * 2.2) / TERRAIN_SIZE
  return 14 / TERRAIN_SIZE + 2.8 * Math.cos(u * Math.PI * 2.2 - 0.25) * k
}

/** 河宽沿程微变：弯道外侧略宽（凹岸侵蚀），幅度 ±6% */
function widthAt(x: number): number {
  const u = (x + HALF) / TERRAIN_SIZE
  return RIVER_WIDTH * (1 + 0.06 * Math.sin(u * Math.PI * 3 + 0.9))
}

/** 水位：沿程极缓慢下降 */
function waterYAt(x: number): number {
  return WATER_LEVEL - (x + HALF) * WATER_SLOPE
}

export interface RiverNode {
  x: number
  z: number
  t: number
  tx: number
  tz: number
  /** 单位法线（指向崖侧，即 −z） */
  nx: number
  nz: number
  width: number
  waterY: number
}

const PATH_STEPS = 260

function buildRiverPath(): RiverNode[] {
  const nodes: RiverNode[] = []
  let travelled = 0
  let prevX = -HALF
  let prevZ = centerZ(-HALF)
  for (let i = 0; i <= PATH_STEPS; i += 1) {
    const x = -HALF + (i / PATH_STEPS) * TERRAIN_SIZE
    const z = centerZ(x)
    const sl = centerSlope(x)
    const len = Math.hypot(1, sl) || 1
    const tx = 1 / len
    const tz = sl / len
    if (i > 0) travelled += Math.hypot(x - prevX, z - prevZ)
    prevX = x
    prevZ = z
    nodes.push({
      x,
      z,
      t: travelled,
      tx,
      tz,
      // 法线指向崖侧（−z）：切向 (tx,tz) 顺时针转 90° = (tz, −tx)
      nx: tz,
      nz: -tx,
      width: widthAt(x),
      waterY: waterYAt(x),
    })
  }
  return nodes
}

const RIVER_PATH = buildRiverPath()
export const RIVER_LENGTH = RIVER_PATH[RIVER_PATH.length - 1]?.t ?? 1

export function riverPath(): readonly RiverNode[] {
  return RIVER_PATH
}

export interface RiverQuery {
  t: number
  /** 到河心线的带符号距离（>0 = 崖侧 −z，<0 = 草坪侧 +z） */
  d: number
  width: number
  waterY: number
  shore: number
}

export function riverQuery(x: number, z: number): RiverQuery {
  const zc = centerZ(x)
  const sl = centerSlope(x)
  const d = (zc - z) / Math.sqrt(1 + sl * sl)
  const width = widthAt(x)
  return {
    t: (x + HALF) / TERRAIN_SIZE,
    d,
    width,
    waterY: waterYAt(x),
    shore: Math.abs(d) - width * 0.5,
  }
}

// --- 兼容旧 API -------------------------------------------------------------

/** 给定 x，返回河心线的世界坐标（供锚点定位用） */
export function riverCenter(x: number): { x: number; z: number } {
  return { x, z: centerZ(x) }
}

/** 给定 x，返回河面宽度 */
export function riverWidth(x: number): number {
  return widthAt(x)
}

/** 到水缘的距离（<=0 在水里） */
export function riverDistance(x: number, z: number): number {
  return riverQuery(x, z).shore
}

/** 崖侧权重：崖面与台地为 1，草坪侧为 0（植被分带用） */
export function mountainWeight(x: number, z: number, d = riverQuery(x, z).d): number {
  const hw = riverQuery(x, z).width * 0.5
  return smoothstep(1.2, 4.2, d - hw)
}

export function isMountainSide(x: number, z: number): boolean {
  return mountainWeight(x, z) > 0.5
}

// 旧版农田接口：本版地形没有农田，保持「无农田」语义
export const FARM_CELL = 7.5
export function farmMaskAt(_x: number, _z: number): number {
  return 0
}
export function farmEdgeDistance(_x: number, _z: number): number {
  return 999
}

// ---------------------------------------------------------------------------
// 高度场
// ---------------------------------------------------------------------------

/** 河道剖面：U 形槽，水缘浅、槽心深 */
function channelHeight(perp: number, hw: number, bedNoise: number): number {
  const u = Math.min(1, Math.abs(perp) / hw)
  const depth = 1.95 * Math.pow(1 - u * u, 0.75) + 0.1
  return WATER_LEVEL - depth + bedNoise * 0.1
}

/** 凹岸（崖）：倒石锥 → 崖面 → 台地 */
function cliffHeight(x: number, z: number, d: number, hw: number): number {
  const ds = d - hw
  // 倒石锥：崩塌物堆在崖脚，坡角约 32°
  const talus = smoothstep(0, 1.8, ds) * 1.2
  // 崖面：4.8 单位水平距离内抬升约 12 单位（≈70°），上段略缓
  const faceT = clamp01((ds - 1.5) / 4.2)
  const face = Math.pow(faceT, 0.85) * (CLIFF_TOP - 1.4 - WATER_LEVEL)
  // 崖面竖向冲沟：只随 x 变化，形成一条条竖沟而不破坏岩层水平层序
  const groove =
    (fbm(x * 0.42 + 3.7, 11.3, 3) - 0.5) *
    1.1 *
    smoothstep(0.05, 0.5, faceT) *
    (1 - smoothstep(0.75, 1.0, faceT))
  // 崖顶台地：略有起伏，越靠外越高
  const plateau = smoothstep(3.8, 8.4, ds)
  const plateauH =
    plateau * (1.2 * smoothstep(4.0, 8.6, ds) + 1.0 * clamp01(ds / 14)) +
    (ridged(x * 0.12 + 1.3, z * 0.11 + 4.1, 3) - 0.45) * 1.1 * plateau
  return WATER_LEVEL + 0.12 + talus + face + groove + plateauH
}

/** 凸岸（草坪）：砾砂边滩 → 河漫滩草甸 → 远处缓坡 */
function meadowHeight(x: number, z: number, d: number, hw: number): number {
  const ds = -d - hw
  // 边滩：出水面 0.32，3.6 单位内基本平（砂洲是平的）
  const bar = smoothstep(0, 2.8, ds) * 0.30
  // 河漫滩：缓慢抬升，低洼处略微下沉（为积水/湿草留位置）
  const floodplain = smoothstep(2.0, 16, ds) * 1.6
  const undulation = (fbm(x * 0.085 + 5.2, z * 0.085 + 2.7, 4) - 0.5) * 0.85
  // 靠近展台边缘再抬一点，避免边缘一刀切
  const rimRise = smoothstep(16, 24, ds) * 0.8
  return WATER_LEVEL + 0.16 + bar + floodplain + undulation + rimRise
}

function height(x: number, z: number): number {
  const q = riverQuery(x, z)
  const hw = q.width * 0.5
  const bedNoise = fbm(x * 0.5 + 9.1, q.d * 0.5 + 2.3, 3)

  if (Math.abs(q.d) <= hw) return channelHeight(q.d, hw, bedNoise)
  if (q.d > 0) return cliffHeight(x, z, q.d, hw)
  return meadowHeight(x, z, q.d, hw)
}

// 高度缓存：生成网格时每点会多次调用 height（差分求坡、AO），缓存后只算一次
const heightCache = new Map<number, number>()
const CACHE_STEP = 0.25
function keyOf(x: number, z: number): number {
  return (Math.round(x / CACHE_STEP) + 4096) * 16384 + (Math.round(z / CACHE_STEP) + 4096)
}
function heightCached(x: number, z: number): number {
  const k = keyOf(x, z)
  const hit = heightCache.get(k)
  if (hit !== undefined) return hit
  const v = height(x, z)
  heightCache.set(k, v)
  return v
}

export function sampleHeight(x: number, z: number): number {
  return heightCached(x, z)
}

export function sampleSlope(x: number, z: number): number {
  const e = 0.6
  const dx = (sampleHeight(x + e, z) - sampleHeight(x - e, z)) / (2 * e)
  const dz = (sampleHeight(x, z + e) - sampleHeight(x, z - e)) / (2 * e)
  return Math.min(1, Math.hypot(dx, dz) / 2.4)
}

// ---------------------------------------------------------------------------
// 网格 + 顶点色
// ---------------------------------------------------------------------------

const C_GRASS: readonly [number, number, number] = [0.24, 0.48, 0.18]
const C_GRASS_DRY: readonly [number, number, number] = [0.42, 0.5, 0.2]
const C_ROCK: readonly [number, number, number] = [0.46, 0.42, 0.37]
const C_ROCK_DARK: readonly [number, number, number] = [0.28, 0.26, 0.24]
const C_SAND: readonly [number, number, number] = [0.56, 0.53, 0.45]
const C_GRAVEL: readonly [number, number, number] = [0.47, 0.45, 0.42]
const C_FOREST_FLOOR: readonly [number, number, number] = [0.14, 0.24, 0.15]
const C_LICHEN: readonly [number, number, number] = [0.44, 0.48, 0.3]

interface TerrainOptions {
  size?: number
  segments?: number
}

export function createNatureTerrain(options: TerrainOptions = {}): THREE.BufferGeometry {
  const size = options.size ?? TERRAIN_SIZE
  const segments = options.segments ?? 200
  const half = size / 2
  const step = size / segments

  const positions: number[] = []
  const colors: number[] = []

  const heights = new Float32Array((segments + 1) * (segments + 1))
  const slopes = new Float32Array((segments + 1) * (segments + 1))
  const queries: RiverQuery[] = []

  for (let j = 0; j <= segments; j += 1) {
    for (let i = 0; i <= segments; i += 1) {
      const idx = j * (segments + 1) + i
      const x = -half + i * step
      const z = -half + j * step
      heights[idx] = sampleHeight(x, z)
      queries[idx] = riverQuery(x, z)
    }
  }

  const at = (i: number, j: number): number =>
    heights[
      Math.min(segments, Math.max(0, j)) * (segments + 1) + Math.min(segments, Math.max(0, i))
    ]

  for (let j = 0; j <= segments; j += 1) {
    for (let i = 0; i <= segments; i += 1) {
      const idx = j * (segments + 1) + i
      const dx = (at(i + 1, j) - at(i - 1, j)) / (2 * step)
      const dz = (at(i, j + 1) - at(i, j - 1)) / (2 * step)
      slopes[idx] = Math.min(1, Math.hypot(dx, dz) / 2.4)
    }
  }

  for (let j = 0; j <= segments; j += 1) {
    for (let i = 0; i <= segments; i += 1) {
      const idx = j * (segments + 1) + i
      const x = -half + i * step
      const z = -half + j * step
      const y = heights[idx]
      const slope = slopes[idx]
      const q = queries[idx]
      const hw = q.width * 0.5
      const ds = q.d - hw // 崖侧离水缘的距离
      const dsMeadow = -q.d - hw // 草坪侧离水缘的距离

      // 曲率 AO：邻点更高 → 更暗（崖脚自然压深）
      const aoR = 3
      let neighbor = 0
      for (let a = 0; a < 8; a += 1) {
        const ang = (a / 8) * Math.PI * 2
        neighbor += at(i + Math.round(Math.cos(ang) * aoR), j + Math.round(Math.sin(ang) * aoR))
      }
      neighbor /= 8
      const ao = Math.min(1.1, Math.max(0.5, 1 - (neighbor - y) * 0.33))

      let r: number
      let g: number
      let b: number

      if (Math.abs(q.d) <= hw) {
        // 河床：砾石 + 细沙（透过清水可见）
        const grain = valueNoise(x * 1.6 + 2.2, z * 1.6 + 7.4)
        const t = clamp01(Math.abs(q.d) / hw)
        const sand = smoothstep(0.45, 0.95, t)
        const k = 0.85 + grain * 0.3
        r = lerp(C_GRAVEL[0], C_SAND[0], sand) * k
        g = lerp(C_GRAVEL[1], C_SAND[1], sand) * k
        b = lerp(C_GRAVEL[2], C_SAND[2], sand) * k
      } else if (q.d > hw) {
        // 崖：倒石锥（砾）→ 崖面（分层岩 + 地衣）→ 台地（林下层 / 裸岩 / 雪）
        const strata = valueNoise(y * 0.7 + 3.1, x * 0.07 + z * 0.05)
        const plateauT = smoothstep(6.2, 11.0, ds)

        // 水平岩层：交替深浅的条带
        const band = 0.5 + 0.5 * Math.sin(y * 1.15 + strata * 2.2)
        const rockMix = lerp(0.35, 1.0, band)
        r = lerp(C_ROCK_DARK[0], C_ROCK[0], rockMix)
        g = lerp(C_ROCK_DARK[1], C_ROCK[1], rockMix)
        b = lerp(C_ROCK_DARK[2], C_ROCK[2], rockMix)

        // 地衣：缓坡与凸岩棱上
        const lichen =
          clamp01((0.5 - Math.abs(band - 0.5)) * 1.6) *
          smoothstep(0.25, 0.6, strata) *
          (1 - smoothstep(0.55, 0.85, slope))
        r = lerp(r, C_LICHEN[0], lichen * 0.55)
        g = lerp(g, C_LICHEN[1], lichen * 0.55)
        b = lerp(b, C_LICHEN[2], lichen * 0.55)

        // 崖脚倒石锥：碎砾，比岩面浅、偏暖
        const talusW = (1 - smoothstep(0.6, 2.4, ds)) * 0.85
        r = lerp(r, C_GRAVEL[0] * 1.02, talusW)
        g = lerp(g, C_GRAVEL[1], talusW)
        b = lerp(b, C_GRAVEL[2] * 0.98, talusW)

        // 台地：林下层暗绿 + 裸岩
        const forestFloor = plateauT * (1 - smoothstep(0.5, 0.8, slope)) * 0.8
        r = lerp(r, C_FOREST_FLOOR[0], forestFloor)
        g = lerp(g, C_FOREST_FLOOR[1], forestFloor)
        b = lerp(b, C_FOREST_FLOOR[2], forestFloor)

        // 陡壁露白：突出岩棱上的浅色新断面（峡谷海拔低，不设雪线）
        const scarp = smoothstep(0.62, 0.92, slope) * 0.45
        r = lerp(r, C_ROCK[0] * 1.22, scarp)
        g = lerp(g, C_ROCK[1] * 1.18, scarp)
        b = lerp(b, C_ROCK[2] * 1.14, scarp)

        // 近水湿岩：压暗，让水线出现「湿」的层次
        const wetRock = (1 - smoothstep(0.0, 2.2, y - WATER_LEVEL)) * 0.35
        r *= 1 - wetRock
        g *= 1 - wetRock
        b *= 1 - wetRock
      } else {
        // 草坪侧：边滩砂洲 → 河漫滩草甸
        const wetPatch = valueNoise(x * 0.07 + 2.3, z * 0.07 + 8.1)
        const dryPatch = valueNoise(x * 0.055 + 13.7, z * 0.055 + 5.5)
        const tuft = valueNoise(x * 0.32 + 4.7, z * 0.32 + 1.9)
        const meadowT = clamp01(wetPatch * 0.5 + (1 - dryPatch) * 0.22)
        const shade = 1 + clamp01((slope - 0.08) * 0.9) * 0.1 + (tuft - 0.5) * 0.14
        const tuftTint = (tuft - 0.5) * 0.16
        r = lerp(C_GRASS[0], C_GRASS_DRY[0], meadowT) * shade + tuftTint
        g = lerp(C_GRASS[1], C_GRASS_DRY[1], meadowT) * shade + tuftTint * 0.9
        b = lerp(C_GRASS[2], C_GRASS_DRY[2], meadowT) * shade + tuftTint * 0.6

        // 边滩：水线以上 0–3.4 单位是砂/砾，越靠水越干净
        const barSand = 1 - smoothstep(0.2, 3.4, dsMeadow)
        const grain = valueNoise(x * 1.3 + 7.7, z * 1.3 + 3.1)
        r = lerp(r, lerp(C_SAND[0], C_GRAVEL[0], grain), barSand)
        g = lerp(g, lerp(C_SAND[1], C_GRAVEL[1], grain), barSand)
        b = lerp(b, lerp(C_SAND[2], C_GRAVEL[2], grain), barSand)

        // 水线一圈湿沙：压暗、去饱和
        const wet = 1 - smoothstep(0.0, 0.9, dsMeadow)
        r *= 1 - wet * 0.22
        g *= 1 - wet * 0.2
        b *= 1 - wet * 0.16
      }

      positions.push(x, y, z)
      colors.push(r * ao, g * ao, b * ao)
    }
  }

  const indices: number[] = []
  for (let j = 0; j < segments; j += 1) {
    for (let i = 0; i < segments; i += 1) {
      const a = j * (segments + 1) + i
      const b = a + 1
      const c = a + segments + 1
      const d = c + 1
      indices.push(a, c, b, b, c, d)
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  return geometry
}
