import * as THREE from 'three'

/**
 * 自然场景地形（instruction/03 §1）。
 *
 * 高度场 h(x,z) = 草甸缓起伏 + 单侧局部山体（ridged 山脊）+ 次山脊 + 河谷浅下切。
 * 颜色用「顶点色 + 高度/坡度混合」代替贴图（instruction/03 §1.2 的 MVP）：
 *   - 低处草绿，高处偏黄绿；
 *   - 坡度大 → 岩石灰；
 *   - 高处 → 雪白；
 *   - 河谷底 → 沙色。
 */

/** 只生成「以场景中心为基准的一半范围」：边长 85（原 170 的中心裁剪） */
export const TERRAIN_SIZE = 85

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

function hash2(x: number, y: number): number {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123
  return v - Math.floor(v)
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
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
}

function fbm(x: number, y: number, octaves: number): number {
  let sum = 0
  let amp = 0.5
  let freq = 1
  for (let i = 0; i < octaves; i += 1) {
    sum += valueNoise(x * freq, y * freq) * amp
    freq *= 2.03
    amp *= 0.5
  }
  return sum
}

/** ridged 噪声：1−|2n−1|，用于山脊线 */
function ridged(x: number, y: number): number {
  const n = fbm(x, y, 4)
  return 1 - Math.abs(n * 2 - 1)
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/** 河谷中心线：x 方向的缓慢蛇形 */
/** 河床高度：水面放在它上面固定距离，水深由此产生 */
export const RIVER_BED = -2.6

/** 水面高度（世界 y） */
export const WATER_LEVEL = -1.15

export function riverCenter(x: number): number {
  return Math.sin(x * 0.032) * 8 + Math.sin(x * 0.011) * 5
}

/** 归一化高斯隆起：u,v ∈ [−1,1]（相对地形半边长） */
function gauss(u: number, v: number, cu: number, cv: number, r: number): number {
  const du = u - cu
  const dv = v - cv
  return Math.exp(-(du * du + dv * dv) / (r * r))
}

/**
 * 高度场（对应「博物馆展台」要求：整体平坦且薄，只在需要处局部隆起）。
 *
 *   1. 草甸：低频 fBm 缓起伏（±0.8），保证地基整体很薄；
 *   2. 主山体：放在一侧边缘（-X/−Z 象限）的局部高斯山块，只在那一带加厚，
 *      山体内部用 ridged 噪声长山脊，读起来像真山，而不是一堵环墙；
 *   3. 次山脊：另一处较小的局部隆起，给画面第二个层次；
 *   4. 河谷：沿蛇形中心线浅下切 1.2 左右，只在草甸区域明显。
 *
 * 刻意不做「四周环山」：那会形成盆地式地基（中间薄、四周厚）。
 */
function height(x: number, z: number): number {
  // 特征（主山体/次峰）的位置定义在「作者坐标」±85 里，裁剪只改变采样范围，
  // 不改变山体自身的尺寸与位置，这样缩小的只是展台范围，内容仍保持原有细节尺度。
  const half = 85
  const u = x / half
  const v = z / half

  // 1) 草甸缓起伏
  const meadow = (fbm(x * 0.012 + 1.3, z * 0.012 + 5.7, 4) - 0.47) * 1.9

  // 2) 主山体：大尺度高斯包络 × ridged 山脊，最高约 34（作者尺度）
  const massifMask = gauss(u, v, -0.30, -0.36, 0.40)
  const ridge = ridged(x * 0.019 + 3.7, z * 0.019 + 9.1)
  const massif = massifMask * (10 + ridge * 14)

  // 3) 主峰：不再用窄高斯锥（会形成尖塔状的「尖峰」），
  //    改为更宽的圆顶 + 一圈山肩，读起来像被侵蚀过的山体而不是锥子。
  const peakDist2 = (u + 0.30) * (u + 0.30) + (v + 0.36) * (v + 0.36)
  const summit = Math.exp(-peakDist2 / 0.026) * 7.5
  const shoulderMask = gauss(u, v, -0.34, -0.40, 0.62)
  const shoulder = shoulderMask * (1.8 + ridged(x * 0.026 + 5.1, z * 0.026 + 1.7) * 1.3)

  // 4) 次山脊（画面另一侧，形成夹峙）
  const spurMask = gauss(u, v, 0.46, 0.30, 0.22)
  const spur = spurMask * (5 + ridged(x * 0.03 + 7.3, z * 0.03 + 2.9) * 10)

  // 5) 第三座小尖峰（靠近边界，拉开远景层次）
  const farMask = gauss(u, v, 0.02, 0.58, 0.16)
  const farPeak = farMask * (7 + ridged(x * 0.045 + 1.9, z * 0.045 + 4.4) * 9)

  // 6) 河谷横剖面（本次重做的重点）：
  //    水面（|d| < waterHalf）→ 河床从 RIVER_BED 抬到水面高度 WATER_LEVEL（浅滩/沙岸）
  //    → 岸上（d > waterHalf）→ 从 WATER_LEVEL 平滑抬到岸顶地形（草甸/坡地）
  //    两侧用「外岸陡、内岸缓」的 bankWidth 控制坡度；山脚处 bankWidth 放大，避免峡谷夹壁。
  //    这样水面边缘永远贴着「高程 = 水面」的岸线，水深连续到 0，不会出现悬空水片或深槽；
  //    也顺带解决了「水面被地形盖过」的问题（bedFlat 只需要压平河床，不需要外插到岸上）。
  const centerZ = riverCenter(x)
  const dz = z - centerZ
  const d = Math.abs(dz)
  const waterHalf = riverWidth(x) * 0.5
  const curvature = riverCurvature(x)
  const onOuterSide = Math.sign(dz || 1) === Math.sign(curvature || 1)
  const bankSteep = onOuterSide ? 1 + Math.abs(curvature) * 1.2 : 1 - Math.abs(curvature) * 0.55
  const bankWidth = (3.2 + 3.0 * bankSteep) * (1 + 1.6 * massifMask)

  // 山体在河道附近被削开，形成山口而不是夹壁
  const riverCarve = 1 - smoothstep(waterHalf + 2, waterHalf + 22, d)
  const massifCut = massif * (1 - 0.5 * riverCarve)
  const terrainBase = meadow + massifCut + summit + shoulder + spur + farPeak

  let y: number
  if (d <= waterHalf) {
    // 水下：中心最深，靠近水缘抬到水面高度（水深连续 → 无悬空水片）
    const t = smoothstep(waterHalf * 0.35, waterHalf, d)
    y = RIVER_BED + (WATER_LEVEL - RIVER_BED) * t
  } else {
    // 岸上：从水面高度平滑抬到地形高度
    const t = smoothstep(0, 1, Math.min(1, (d - waterHalf) / bankWidth))
    y = WATER_LEVEL + (terrainBase - WATER_LEVEL) * t
  }

  // 7) 山体为连续曲面：按用户反馈去掉「崖壁台阶化」（量化高度会让山看起来像千层饼），
  //    改为仅用 ridged 噪声本身的山脊起伏表现岩壁，不再做高度量化。

  return y
}

/** 河面宽度（作者尺度，含深浅变化）：3.6–7.4 */
export function riverWidth(x: number): number {
  return 4.6 + Math.sin(x * 0.071 + 1.9) * 1.0 + Math.sin(x * 0.023 + 0.4) * 1.6
}

/** 河道的弯曲程度（归一化到 −1..1）：用于「外岸陡、内岸缓」的不对称河岸 */
export function riverCurvature(x: number): number {
  const e = 2.5
  const second = (riverCenter(x + e) - 2 * riverCenter(x) + riverCenter(x - e)) / (e * e)
  return Math.max(-1, Math.min(1, second * 60))
}

/** 到水缘的距离：<=0 表示在水面内，>0 是岸上的距离 */
export function riverDistance(x: number, z: number): number {
  return Math.abs(z - riverCenter(x)) - riverWidth(x) * 0.5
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

const C_GRASS_LOW = new THREE.Color('#3f6b33')
const C_GRASS_HIGH = new THREE.Color('#7fa356')
const C_ROCK = new THREE.Color('#6d6558')
const C_SNOW = new THREE.Color('#dde8ee')
const C_SAND = new THREE.Color('#8c7f62')
const C_SCREE = new THREE.Color('#5a544b')

export function createNatureTerrain(options?: {
  size?: number
  segments?: number
}): THREE.BufferGeometry {
  const size = options?.size ?? TERRAIN_SIZE
  const segments = options?.segments ?? 170
  const geometry = new THREE.PlaneGeometry(size, size, segments, segments)
  geometry.rotateX(-Math.PI / 2)

  const position = geometry.attributes.position as THREE.BufferAttribute
  const colors = new Float32Array(position.count * 3)
  const color = new THREE.Color()

  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i)
    const z = position.getZ(i)
    const y = height(x, z)
    position.setY(i, y)

    const slope = sampleSlope(x, z)
    const hNorm = THREE.MathUtils.clamp((y + 2) / 36, 0, 1)
    const riverDist = Math.abs(z - riverCenter(x))

    // 草 → 岩（坡度）→ 雪（高度）；河谷底沙色
    color.copy(C_GRASS_LOW).lerp(C_GRASS_HIGH, Math.min(1, hNorm * 2.4))
    color.lerp(C_ROCK, smoothstep(0.32, 0.62, slope))
    color.lerp(C_SNOW, smoothstep(0.58, 0.82, hNorm) * (1 - smoothstep(0.52, 0.78, slope)))
    color.lerp(C_SCREE, smoothstep(16, 26, y) * 0.35)
    color.lerp(C_SAND, (1 - smoothstep(4, 9, riverDist)) * 0.85)

    // 曲率 AO：邻居平均高度高于自身 → 凹地/谷底压暗；低于自身 → 山脊略提亮。
    // 这是「零成本」的 AO——只烘焙一次顶点色，运行时不增加任何 draw call 或采样。
    const aoRadius = (size / segments) * 3
    let neighbor = 0
    for (let a = 0; a < 8; a += 1) {
      const ang = (a / 8) * Math.PI * 2
      neighbor += height(x + Math.cos(ang) * aoRadius, z + Math.sin(ang) * aoRadius)
    }
    neighbor /= 8
    const ao = THREE.MathUtils.clamp(1 - (neighbor - y) * 0.42, 0.6, 1.08)

    // 轻微明暗扰动，避免大片纯色
    const tint = (0.92 + valueNoise(x * 0.35, z * 0.35) * 0.16) * ao
    colors[i * 3] = color.r * tint
    colors[i * 3 + 1] = color.g * tint
    colors[i * 3 + 2] = color.b * tint
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  return geometry
}
