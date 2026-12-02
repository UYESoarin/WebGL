import * as THREE from 'three'

/**
 * 自然场景地形（V1-N 重构：河心线 SDF + 两侧独立地形 + 最后下切）。
 *
 * 为什么重做：旧版是「一个高度场里用 valley 项压出河道」，
 * 结果河岸两侧地貌没有本质区别——山脚和平原被同一个噪声函数拉平，
 * 河岸处要么像细缝、要么像悬空水片，读不出「一条河分开两种地貌」。
 *
 * 新做法（参考 init/refactor 的河谷方案，按 diorama 尺度缩化）：
 *   1) 河心线：Catmull-Rom 控制点 → 折线采样（含弧长 t、切线、法线、河宽、水面高度）；
 *   2) signed distance：查询点到河心线的「带符号最近距离」d（d>0 = 山地侧，d<0 = 平原侧）；
 *   3) 两侧独立生成：山地侧 = ridged 多重分形（离河越远振幅越大）；
 *      平原侧 = 低频 fBm + 冲积扇 + 农田台阶（格网量化）；
 *      中间用 smoothstep 权重混合，而不是让一个噪声函数插值；
 *   4) 河道最后下切：分槽底 / 岸坡 / 一级阶地三段平滑剖面，水面高度沿程缓降，
 *      保证「水面严格水平（几乎）」且水缘永远贴着真正的岸线。
 *
 * 尺度：作者尺度边长 54（展台 halfSize 11 / k≈0.407 → 世界约 22 m）。
 * 缩小边长而非放大展台：同样的元素数量落在更小的切片里，单体就显得更大、
 * 画面被填满（用户要求「缩小山地与平原规模，展现局部即可」）。
 * 所有高度单位为作者尺度。
 */

/** 只生成「以场景中心为基准的一半范围」：边长 85 */
export const TERRAIN_SIZE = 54

/** 水面基准高度（沿程会缓慢下降） */
export const WATER_LEVEL = -1.15
/** 河槽底部相对水面的深度 */
export const RIVER_BED = WATER_LEVEL - 1.45
/** 沿程水面坡度（米/单位）：视觉上几乎水平，但有缓慢下降 */
const WATER_SLOPE = 0.0016

/** 确定性伪随机（mulberry32），用于植被散布 */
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
// 基础数学（与之前的实现保持一致）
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

/** 普通 fBm（平原用：低频为主） */
function fbm(x: number, y: number, octaves = 3): number {
  let sum = 0
  let amp = 1
  let norm = 0
  let fx = x
  let fy = y
  for (let i = 0; i < octaves; i += 1) {
    sum += valueNoise(fx, fy) * amp
    norm += amp
    amp *= 0.45
    fx *= 2.0
    fy *= 2.0
  }
  return sum / norm
}

/** ridged 噪声：1−|2n−1|，用于山脊线 */
function ridged(x: number, y: number): number {
  const n = valueNoise(x, y)
  return 1 - Math.abs(2 * n - 1)
}

/**
 * 脊状多重分形（山地用）：每层把上一层的 ridged 结果再锐化一次，
 * 得到「主山脊 + 次级冲沟」的层次，而不是一片均匀的疙瘩。
 */
function ridgedMultifractal(x: number, y: number, octaves = 6): number {
  let sum = 0
  let amp = 1
  let norm = 0
  let fx = x
  let fy = y
  let prev = 1
  for (let i = 0; i < octaves; i += 1) {
    let r = ridged(fx, fy)
    r = r * r * prev
    sum += r * amp
    norm += amp
    prev = 0.55 + r * 0.75
    amp *= 0.5
    fx *= 2.03
    fy *= 2.03
  }
  return sum / norm
}

/** 河心线的控制点（作者坐标 [x, z]） */
type ControlPoint = readonly [number, number]

// ---------------------------------------------------------------------------
// 河心线：绕山脚的弧线（半径 ≈ 坡脚半径，山脚直接落在河岸上）
const ARC_R = TERRAIN_SIZE * 0.66
const ARC_C = { x: -TERRAIN_SIZE * 0.5, z: -TERRAIN_SIZE * 0.5 }
function arcPoint(deg: number): ControlPoint {
  const rad = (deg * Math.PI) / 180
  return [ARC_C.x + Math.cos(rad) * ARC_R, ARC_C.z + Math.sin(rad) * ARC_R]
}
const RIVER_CONTROL: readonly ControlPoint[] = [
  arcPoint(128),
  arcPoint(112),
  arcPoint(96),
  arcPoint(80),
  arcPoint(64),
  arcPoint(48),
  arcPoint(32),
  arcPoint(16),
  arcPoint(0),
  arcPoint(-16),
]

/** 采样出来的河心线节点 */
export interface RiverNode {
  x: number
  z: number
  /** 沿程弧长 */
  t: number
  /** 单位切线（指向下游） */
  tx: number
  tz: number
  /** 单位法线（指向 +z 一侧 = 山地侧） */
  nx: number
  nz: number
  /** 河面宽度（全宽） */
  width: number
  /** 该处水面高度 */
  waterY: number
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t
  const t3 = t2 * t
  return (
    0.5 *
    (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  )
}

/** 河宽：出山口窄、进平原宽，中间带缓变（3.6–8.2） */
function widthAtT(t: number, total: number): number {
  const s = clamp01(t / Math.max(1, total))
  return 4.6 + 1.5 * Math.sin(s * Math.PI * 1.15 + 0.35) + 0.8 * s
}

function buildRiverPath(): RiverNode[] {
  const nodes: RiverNode[] = []
  const SEGMENTS = 10
  const PER_SEGMENT = 10
  const raw: { x: number; z: number }[] = []

  for (let s = 0; s < RIVER_CONTROL.length - 1; s += 1) {
    const p0 = RIVER_CONTROL[Math.max(0, s - 1)]
    const p1 = RIVER_CONTROL[s]
    const p2 = RIVER_CONTROL[s + 1]
    const p3 = RIVER_CONTROL[Math.min(RIVER_CONTROL.length - 1, s + 2)]
    for (let i = 0; i < PER_SEGMENT; i += 1) {
      const u = i / PER_SEGMENT
      raw.push({
        x: catmullRom(p0[0], p1[0], p2[0], p3[0], u),
        z: catmullRom(p0[1], p1[1], p2[1], p3[1], u),
      })
    }
  }
  const last = RIVER_CONTROL[RIVER_CONTROL.length - 1]
  raw.push({ x: last[0], z: last[1] })

  // 累计弧长
  const totalApprox = raw.length * SEGMENTS
  let t = 0
  for (let i = 0; i < raw.length; i += 1) {
    const cur = raw[i]
    if (i > 0) {
      const prev = raw[i - 1]
      t += Math.hypot(cur.x - prev.x, cur.z - prev.z)
    }
    const ahead = raw[Math.min(raw.length - 1, i + 1)]
    const behind = raw[Math.max(0, i - 1)]
    let tx = ahead.x - behind.x
    let tz = ahead.z - behind.z
    const tl = Math.hypot(tx, tz) || 1
    tx /= tl
    tz /= tl
    nodes.push({
      x: cur.x,
      z: cur.z,
      t,
      tx,
      tz,
      // 法线：把切线顺时针旋转 90° → 指向 +z 侧（山地侧）
      nx: -tz,
      nz: tx,
      width: widthAtT(t, totalApprox),
      waterY: WATER_LEVEL - t * WATER_SLOPE,
    })
  }
  return nodes
}

const RIVER_PATH = buildRiverPath()
export const RIVER_LENGTH = RIVER_PATH[RIVER_PATH.length - 1]?.t ?? 1

/** 供 Water 等组件按河心线生成条带（只读） */
export function riverPath(): readonly RiverNode[] {
  return RIVER_PATH
}

/**
 * 查询点相对河心线的带符号距离场。
 * d > 0：山地侧；d < 0：平原侧；t：最近点的沿程弧长（用于查河宽/水面高度）。
 */
export interface RiverQuery {
  t: number
  d: number
  width: number
  waterY: number
  /** 到水缘的距离（<=0 表示在水面内） */
  shore: number
}

// --- SDF 网格（惰性构建，双线性采样）-----------------------------------------
// 为什么需要：height()/sampleSlope()/AO 会对同一个点反复查询河心线距离，
// 而逐次扫描 111 段折线在 3 万顶点上是平方级开销（实测 >1.5 s）。
// 这里按 192² 预计算一次「带符号距离 + 弧长 + 河宽 + 水面高度」，
// 之后所有查询都是 4 次数组读取 + 双线性插值（亚毫秒级）。
const SDF_MARGIN = 12
const SDF_MIN = -(TERRAIN_SIZE / 2 + SDF_MARGIN)
const SDF_MAX = TERRAIN_SIZE / 2 + SDF_MARGIN
const SDF_RES = 192
const SDF_STEP = (SDF_MAX - SDF_MIN) / (SDF_RES - 1)

interface SdfGrid {
  d: Float32Array
  t: Float32Array
  w: Float32Array
  y: Float32Array
}

let sdfGrid: SdfGrid | null = null

function buildSdf(): SdfGrid {
  const d = new Float32Array(SDF_RES * SDF_RES)
  const t = new Float32Array(SDF_RES * SDF_RES)
  const w = new Float32Array(SDF_RES * SDF_RES)
  const y = new Float32Array(SDF_RES * SDF_RES)

  for (let j = 0; j < SDF_RES; j += 1) {
    const pz = SDF_MIN + j * SDF_STEP
    for (let i = 0; i < SDF_RES; i += 1) {
      const px = SDF_MIN + i * SDF_STEP
      let best = Infinity
      let bi = 0
      let bu = 0
      for (let k = 0; k < RIVER_PATH.length - 1; k += 1) {
        const a = RIVER_PATH[k]
        const b = RIVER_PATH[k + 1]
        const abx = b.x - a.x
        const abz = b.z - a.z
        const apx = px - a.x
        const apz = pz - a.z
        const len2 = abx * abx + abz * abz || 1e-6
        let u = (apx * abx + apz * abz) / len2
        u = u < 0 ? 0 : u > 1 ? 1 : u
        const cx = a.x + abx * u
        const cz = a.z + abz * u
        const dist = Math.hypot(px - cx, pz - cz)
        if (dist < best) {
          best = dist
          bi = k
          bu = u
        }
      }
      const a = RIVER_PATH[bi]
      const b = RIVER_PATH[bi + 1] ?? a
      const cx = lerp(a.x, b.x, bu)
      const cz = lerp(a.z, b.z, bu)
      // 与法线 (nx,nz)=(-tz,tx) 保持同向：+z 一侧 d>0（山地侧）
      const sign = (pz - cz) * a.tx - (px - cx) * a.tz
      const idx = j * SDF_RES + i
      d[idx] = best * (sign >= 0 ? 1 : -1)
      t[idx] = lerp(a.t, b.t, bu)
      w[idx] = lerp(a.width, b.width, bu)
      y[idx] = lerp(a.waterY, b.waterY, bu)
    }
  }
  return { d, t, w, y }
}

function bilinear(arr: Float32Array, fx: number, fz: number): number {
  const x0 = Math.floor(fx)
  const z0 = Math.floor(fz)
  const x1 = Math.min(SDF_RES - 1, x0 + 1)
  const z1 = Math.min(SDF_RES - 1, z0 + 1)
  const tx = fx - x0
  const tz = fz - z0
  const i00 = z0 * SDF_RES + x0
  const i10 = z0 * SDF_RES + x1
  const i01 = z1 * SDF_RES + x0
  const i11 = z1 * SDF_RES + x1
  const a = arr[i00] + (arr[i10] - arr[i00]) * tx
  const b = arr[i01] + (arr[i11] - arr[i01]) * tx
  return a + (b - a) * tz
}

/**
 * 查询点相对河心线的带符号距离场（SDF 网格 + 双线性）。
 * d > 0：山地侧；d < 0：平原侧；t：最近点的沿程弧长；shore：到水缘的距离。
 */
export function riverQuery(x: number, z: number): RiverQuery {
  if (!sdfGrid) sdfGrid = buildSdf()
  const fx = (x - SDF_MIN) / SDF_STEP
  const fz = (z - SDF_MIN) / SDF_STEP
  const cx = fx < 0 ? 0 : fx > SDF_RES - 1 ? SDF_RES - 1 : fx
  const cz = fz < 0 ? 0 : fz > SDF_RES - 1 ? SDF_RES - 1 : fz
  const d = bilinear(sdfGrid.d, cx, cz)
  const t = bilinear(sdfGrid.t, cx, cz)
  const width = bilinear(sdfGrid.w, cx, cz)
  const waterY = bilinear(sdfGrid.y, cx, cz)
  return { t, d, width, waterY, shore: Math.abs(d) - width * 0.5 }
}

// ---------------------------------------------------------------------------
// 兼容旧 API（Trees/Grass/Rocks/Shrubs/Water 之前用的是这几个函数）
// ---------------------------------------------------------------------------

/** 给定 x，返回河心线的 z（取最近采样节点） */
export function riverCenter(x: number): number {
  let best = Infinity
  let z = 0
  for (let i = 0; i < RIVER_PATH.length; i += 1) {
    const n = RIVER_PATH[i]
    const dist = Math.abs(n.x - x)
    if (dist < best) {
      best = dist
      z = n.z
    }
  }
  return z
}

/** 给定 x，返回河面宽度（取最近采样节点） */
export function riverWidth(x: number): number {
  let best = Infinity
  let w = 4.4
  for (let i = 0; i < RIVER_PATH.length; i += 1) {
    const n = RIVER_PATH[i]
    const dist = Math.abs(n.x - x)
    if (dist < best) {
      best = dist
      w = n.width
    }
  }
  return w
}

/** 到水缘的距离（<=0 在水里） */
export function riverDistance(x: number, z: number): number {
  return riverQuery(x, z).shore
}

/** 是否在山地侧（用于植被/岩石的分布规则） */
export function isMountainSide(x: number, z: number): boolean {
  const q = riverQuery(x, z)
  return mountainWeight(x, z, q.d) > 0.5
}

// ---------------------------------------------------------------------------
// 高度场
// ---------------------------------------------------------------------------

/** 平原农田：格网量化的台阶高度（强化人工/农业感） */
/** @deprecated 农田已移除（小尺度切片里规则矩形太假）；保留常量仅为兼容旧 import。 */
export const FARM_CELL = 7.5

/**
 * 农田遮罩（0=草甸，1=田块）：与顶点色里用的是同一套公式，
 * 供植被/小道具分布复用，保证「花不长在田里、树篱长在田埂上」。
 */
export function farmMaskAt(_x: number, _z: number): number {
  // 农田已移除：恒返回 0，花草树木不再被「田块」排除。
  return 0
}

/** 到最近田块边界的距离（0 = 正在田埂上） */
export function farmEdgeDistance(_x: number, _z: number): number {
  // 农田已移除：恒返回极大值（调用方据此不再生成田埂树篱）。
  return 1e9
}

function plainHeight(x: number, z: number, t: number): number {
  // 冲积平原 → 起伏草甸：低频大起伏（看得到远坡）+ 中频小丘（草浪的载体）+ 冲积扇。
  // 农田格网已移除：小尺度切片里规则矩形是最刺眼的「假」。
  const rolling = (fbm(x * 0.0105 + 5.4, z * 0.0105 + 2.6, 3) - 0.5) * 3.2
  const mounds = (fbm(x * 0.042 + 1.7, z * 0.042 + 9.2, 3) - 0.5) * 1.15
  const fan = smoothstep(0.0, 0.45, t / RIVER_LENGTH) * 0.9
  return rolling + mounds + fan - 0.35
}

function mountainHeight(x: number, z: number, t: number, d: number): number {
  void d
  // 角部山体 = 以远角为心的扇坡：坡脚落在河岸（河弧半径 = R_FOOT），
  // 高度随「离山心的距离」单调上升，越往角落越陡，峰顶在角上。
  const dx = x - MOUNTAIN_CENTER.x
  const dz = z - MOUNTAIN_CENTER.z
  const r = Math.hypot(dx, dz)
  const u = 1 - Math.min(1, r / R_FOOT) // 0 = 山脚（河岸）, 1 = 山心
  if (u <= 0.001) return 0
  const mask = cornerRegionMask(x, z)
  if (mask <= 0.0001) return 0

  const along = 0.82 + 0.36 * valueNoise(t * 0.03 + 5.3, 1.7)
  const ridge = ridgedMultifractal(x * 0.021 + 3.7, z * 0.021 + 9.1, 5)
  const detail = ridgedMultifractal(x * 0.06 + 11.2, z * 0.06 + 2.4, 4)

  // u^1.35：坡脚附近极缓（不会被读成陡坎），靠近峰顶才明显加速
  const body = Math.pow(u, 1.35) * 25.0 * along * (0.85 + 0.28 * ridge)
  const grain = Math.pow(u, 0.8) * (detail - 0.45) * 2.2
  return mask * (body + grain)
}

/** 山心（远角顶点，作者坐标）与坡脚半径（= 河弧半径） */
const MOUNTAIN_CENTER = { x: -TERRAIN_SIZE * 0.5, z: -TERRAIN_SIZE * 0.5 }
const R_FOOT = TERRAIN_SIZE * 0.70

/** 河道剖面（对 |d|/halfWidth 的平滑分段）：0 = 水槽底，1 = 岸顶 */
function carveProfile(dn: number): number {
  // 断面四段：水槽（dn<0.55）→ 浅滩 → 草甸缓坡 → 坡地。
  // 岸线从 1.0 拉到 2.6 倍半宽，形成「宽河谷」而不是「一条沟 + 直壁」。
  const channel = 1 - smoothstep(0.50, 0.92, dn)
  const bank = smoothstep(1.00, 2.60, dn)
  return lerp(channel, 0, bank)
}

/**
 * 角部山地的影响范围：以「远角象限」为渐变域的平滑遮罩（0 = 平原，1 = 山体）。
 * 用象限乘积而不是「离某点的圆」——圆会在切片里留下一个突兀的圆形边界；
 * 象限遮罩天然沿两条切片边收敛，读起来像「山体从盒子外面延伸进来」。
 */
function cornerRegionMask(x: number, z: number): number {
  // 扇坡的角向遮罩：山心附近 1，到坡脚之外迅速衰减为 0。
  // 用它把「扇坡」限制在远角，避免整条边都变成斜墙。
  const dx = x - MOUNTAIN_CENTER.x
  const dz = z - MOUNTAIN_CENTER.z
  return smoothstep(R_FOOT * 1.02, R_FOOT * 0.32, Math.hypot(dx, dz))
}

/**
 * 山地权重：0 = 纯平原，1 = 山体。
 * 由「离山心的距离」与「是否在河的另一侧」共同决定——
 * 只用「河侧」会把整条边变成一堵墙（这是之前看起来不自然的原因）；
 * 加角部径向衰减后，山体只占一角，其余是平原，河流从山脚绕过去。
 */
export function mountainWeight(x: number, z: number, d: number): number {
  const corner = cornerRegionMask(x, z)
  // 河道内侧（d<0）压低，保证河流始终在山脚外沿
  const bankFade = smoothstep(-2.5, 6.0, -d)
  return clamp01(corner * (0.30 + 0.70 * bankFade))
}

/** 未经河道下切的「两侧混合地形」 */
function blendedHeight(x: number, z: number, q: RiverQuery): number {
  // d<0 = 山地侧（远侧，背景），d>0 = 平原侧（近侧，前景）
  const mountainW = mountainWeight(x, z, q.d)
  const plainW = 1 - mountainW

  const hMountain = mountainHeight(x, z, q.t, q.d)
  const hPlain = plainHeight(x, z, q.t)

  // 关键：先按权重混合两侧地形，再单独下切河道。
  // 两侧各自的「离河归零」不参与对方的混合，避免河岸处出现被拉平的假象。
  return hMountain * mountainW + hPlain * plainW
}

/** 完整高度：混合地形 + 河道下切（水面严格接近水平） */
function height(x: number, z: number): number {
  const q = riverQuery(x, z)
  const base = blendedHeight(x, z, q)

  const halfWidth = q.width * 0.5
  const dn = Math.abs(q.d) / Math.max(halfWidth, 0.6)
  const carve = carveProfile(dn)

  // 河槽底：水面 − 河槽深度；水面沿程只有极缓的下降
  const bedY = q.waterY - (WATER_LEVEL - RIVER_BED)
  // 只往下压，不往上抬（否则会把平原整体抬起来）
  const carved = Math.min(base, bedY)
  return lerp(base, carved, carve)
}

export function sampleHeight(x: number, z: number): number {
  return height(x, z)
}

/** 有限差分近似坡度（0 平地 → 1 陡崖） */
export function sampleSlope(x: number, z: number): number {
  const e = 0.9
  const dx = (height(x + e, z) - height(x - e, z)) / (2 * e)
  const dz = (height(x, z + e) - height(x, z - e)) / (2 * e)
  return Math.min(1, Math.hypot(dx, dz) / 2.2)
}

// ---------------------------------------------------------------------------
// 网格 + 顶点色
// ---------------------------------------------------------------------------

const C_GRASS: readonly [number, number, number] = [0.28, 0.52, 0.20]
const C_GRASS_DRY: readonly [number, number, number] = [0.42, 0.52, 0.22]
const C_ROCK: readonly [number, number, number] = [0.44, 0.4, 0.35]
const C_ROCK_DARK: readonly [number, number, number] = [0.3, 0.28, 0.26]
const C_SNOW: readonly [number, number, number] = [0.92, 0.94, 0.96]
const C_SAND: readonly [number, number, number] = [0.45, 0.42, 0.36]
const C_FOREST_FLOOR: readonly [number, number, number] = [0.14, 0.24, 0.15]
const C_SCREE: readonly [number, number, number] = [0.52, 0.49, 0.44]

interface TerrainOptions {
  /** 边长（作者尺度） */
  size?: number
  /** 每边分段数 */
  segments?: number
}

export function createNatureTerrain(options: TerrainOptions = {}): THREE.BufferGeometry {
  const size = options.size ?? TERRAIN_SIZE
  const segments = options.segments ?? 170
  const half = size / 2
  const step = size / segments

  const positions: number[] = []
  const colors: number[] = []

  // 先只算高度网格（每点一次 height()）。坡度和 AO 都从这张网格差分得到——
  // 之前每点额外调用 4 次 height() 算坡度、8 次算 AO，等于把最贵的部分做了 13 遍。
  const heights = new Float32Array((segments + 1) * (segments + 1))
  const slopes = new Float32Array((segments + 1) * (segments + 1))
  const queries: RiverQuery[] = []

  for (let j = 0; j <= segments; j += 1) {
    for (let i = 0; i <= segments; i += 1) {
      const idx = j * (segments + 1) + i
      const x = -half + i * step
      const z = -half + j * step
      heights[idx] = height(x, z)
      queries[idx] = riverQuery(x, z)
    }
  }

  // 坡度：中心差分（越界用夹紧）
  const at = (i: number, j: number): number =>
    heights[Math.min(segments, Math.max(0, j)) * (segments + 1) + Math.min(segments, Math.max(0, i))]
  for (let j = 0; j <= segments; j += 1) {
    for (let i = 0; i <= segments; i += 1) {
      const idx = j * (segments + 1) + i
      const dx = (at(i + 1, j) - at(i - 1, j)) / (2 * step)
      const dz = (at(i, j + 1) - at(i, j - 1)) / (2 * step)
      slopes[idx] = Math.min(1, Math.hypot(dx, dz) / 2.2)
    }
  }

  const colorRand = mulberry32(4711)
  void colorRand

  for (let j = 0; j <= segments; j += 1) {
    for (let i = 0; i <= segments; i += 1) {
      const idx = j * (segments + 1) + i
      const x = -half + i * step
      const z = -half + j * step
      const y = heights[idx]
      const slope = slopes[idx]
      const q = queries[idx]

      // 曲率 AO：从高度网格取 8 个邻点，比自身低处更暗（零成本的凹陷遮蔽）
      const aoR = 3
      let neighbor = 0
      for (let a = 0; a < 8; a += 1) {
        const ang = (a / 8) * Math.PI * 2
        neighbor += at(
          i + Math.round(Math.cos(ang) * aoR),
          j + Math.round(Math.sin(ang) * aoR),
        )
      }
      neighbor /= 8
      const ao = Math.min(1.12, Math.max(0.52, 1 - (neighbor - y) * 0.38))

      const mountainW = mountainWeight(x, z, q.d)
      let r: number
      let g: number
      let b: number

      if (mountainW > 0.45) {
        // 山地：针叶林下层 / 碎石 / 裸岩 / 雪线，按坡度与高度「成块」分布。
        // 这里刻意不用大范围平滑混合：真实山坡是「林子—碎石坡—裸岩—雪」四块硬边界，
        // 灰度被连续插值才是之前看起来像「渐变路」的原因。
        const hNorm = clamp01((y - 2) / 30)
        // 水平岩层：让裸岩有「分层」而不是一整块灰
        const strata = valueNoise(y * 0.55 + 3.1, x * 0.06 + z * 0.045)
        const base = smoothstep(0.42, 0.82, hNorm)
        const rock = lerp(1, 0.5, base) * (0.82 + strata * 0.36)
        // 林下层（暗墨绿）→ 裸岩（分层色）之间走窄带过渡
        const forestFloorW = (1 - smoothstep(0.30, 0.46, slope + hNorm * 0.35)) * (1 - base)
        r = lerp(lerp(C_ROCK_DARK[0], C_ROCK[0], rock), C_FOREST_FLOOR[0], forestFloorW)
        g = lerp(lerp(C_ROCK_DARK[1], C_ROCK[1], rock), C_FOREST_FLOOR[1], forestFloorW)
        b = lerp(lerp(C_ROCK_DARK[2], C_ROCK[2], rock), C_FOREST_FLOOR[2], forestFloorW)
        // 碎石坡：坡度 0.35–0.7 之间成片出现（带一点高频颗粒）
        const scree = smoothstep(0.35, 0.55, slope) * (1 - smoothstep(0.62, 0.8, slope)) * (0.6 + strata * 0.5)
        r = lerp(r, C_SCREE[0], clamp01(scree))
        g = lerp(g, C_SCREE[1], clamp01(scree))
        b = lerp(b, C_SCREE[2], clamp01(scree))
        // 高处积雪
        // 山顶积雪：雪线用噪声打碎（不是一条等高线），陡壁露岩不积雪
        const snowNoise = (valueNoise(x * 0.33 + 4.1, z * 0.33 + 6.7) - 0.5) * 2.6
        const snow = smoothstep(15.5, 23.5, y + snowNoise) * clamp01(0.92 - slope * 0.62)
        r = lerp(r, C_SNOW[0], snow)
        g = lerp(g, C_SNOW[1], snow)
        b = lerp(b, C_SNOW[2], snow)
      } else {
        // 平原：起伏草甸（没有田块）。
        // 三层色：干湿大斑块（~12 单位）→ 中频草簇斑块（~3 单位）→ 细颗粒。
        const wetPatch = valueNoise(x * 0.082 + 2.3, z * 0.082 + 8.1)
        const dryPatch = valueNoise(x * 0.061 + 13.7, z * 0.061 + 5.5)
        const meadowT = clamp01(wetPatch * 0.5 + (1 - dryPatch) * 0.22)
        const tuft = valueNoise(x * 0.34 + 4.7, z * 0.34 + 1.9)
        const grain = valueNoise(x * 1.15 + 8.3, z * 1.15 + 3.6)
        const meadow = lerp(C_GRASS[0], C_GRASS_DRY[0], meadowT)
        // 阳坡提亮、阴坡压暗：让平缓起伏在地表色上也读得出来
        const shade = 1 + clamp01((slope - 0.08) * 0.9) * 0.10 + (tuft - 0.5) * 0.14
        const tuftTint = (tuft - 0.5) * 0.18 + (grain - 0.5) * 0.08
        r = meadow * shade + tuftTint
        g = (C_GRASS[1] * (1 - meadowT * 0.35)) * shade + tuftTint * 0.85
        b = (C_GRASS[2] * (0.85 + meadowT * 0.3)) * shade + tuftTint * 0.6
        // 河岸：细沙带收窄（缓坡上沙容易铺太宽）
        const shore = 1 - smoothstep(0.02, 0.55, q.shore)
        r = lerp(r, C_SAND[0], shore)
        g = lerp(g, C_SAND[1], shore)
        b = lerp(b, C_SAND[2], shore)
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
