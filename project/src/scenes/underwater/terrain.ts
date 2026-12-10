import * as THREE from 'three'

/**
 * 海底地形：一次性 CPU 生成（非逐帧）。
 *
 * 为什么在 CPU 生成：地形是静态资产，顶点位置只算一次；用 CPU 生成后
 * `computeVertexNormals()` 能得到正确法线，光照/焦散都能正常作用。
 * 若以后要「运行时改变地形」，再迁到顶点着色器位移（见 docs/ARCHITECTURE.md）。
 *
 * 形态：低频沙丘 + 细波纹 + 局部礁脊（只在一侧边缘加厚）+ 一条浅沟。
 * 刻意不做「四周抬升」，因为那会变成盆地式地基（中间薄、四周厚），
 * 既不利于观察也不美观；厚度只在有地形的地方局部增加。
 */

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123
  return s - Math.floor(s)
}

/** 2D 值噪声（与 shader 中 view_noise 同构，便于对照理解） */
function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)

  const a = hash2(ix, iy)
  const b = hash2(ix + 1, iy)
  const c = hash2(ix, iy + 1)
  const d = hash2(ix + 1, iy + 1)

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}

function fbm(x: number, y: number, octaves: number): number {
  let sum = 0
  let amplitude = 0.5
  let frequency = 1
  for (let i = 0; i < octaves; i += 1) {
    sum += valueNoise(x * frequency, y * frequency) * amplitude
    frequency *= 2.03
    amplitude *= 0.5
  }
  return sum
}

/** 只生成「以场景中心为基准的一半范围」：边长 55（原 110 的中心裁剪） */
export const SEABED_SIZE = 55

/** 高度场的归一化半尺度：礁脊/浅沟的位置定义在这套「作者坐标」里 */
const AUTHORED_HALF = 55

export interface SeabedOptions {
  /** 地形边长（世界单位） */
  size?: number
  /** 网格分段数：越大越平滑，顶点数 = (segments+1)² */
  segments?: number
  /** 基准高度（海床平均面） */
  baseHeight?: number
  /** 沙丘振幅 */
  amplitude?: number
}

/** 归一化高斯隆起：u,v ∈ [−1,1]，中心 (cu,cv)，半径 r（均为归一化单位） */
function gauss(u: number, v: number, cu: number, cv: number, r: number): number {
  const du = u - cu
  const dv = v - cv
  return Math.exp(-(du * du + dv * dv) / (r * r))
}

/**
 * 海床高度采样（CPU 侧唯一实现）。
 *
 * 形态原则（对应「博物馆展台」要求）：
 *   1. 整体平坦且薄：只有低频沙丘（±0.5 左右）+ 细波纹；
 *   2. 局部隆起：礁脊 / 礁石堆只放在边缘的两处，让「地基剖面」局部加厚，
 *      而不是四周整体升起（否则会变成中间薄、四周厚的盆地，不利于观察）；
 *   3. 一条浅沟：给画面一点纵深层次。
 *
 * 地形网格与展台侧壁轮廓（DioramaBase 的 silhouette）都调用它，保证
 * 「地形边缘」与「展台剖面上缘」严丝合缝。
 */
export function sampleSeabedHeight(
  x: number,
  z: number,
  { baseHeight = -3.4, amplitude = 1.9 }: Omit<SeabedOptions, 'size' | 'segments'> = {},
): number {
  const u = x / AUTHORED_HALF
  const v = z / AUTHORED_HALF

  // 1) 低频沙丘（薄起伏）+ 细沙波纹
  // 大沙丘 + 次级沙丘：两层不同频率的 fBm，避免只有一层平滑起伏（看起来像平板）
  const dunes = (fbm(x * 0.05, z * 0.05, 4) - 0.48) * amplitude * 2
  const dunesFine = (fbm(x * 0.13 + 3.1, z * 0.13 + 7.7, 3) - 0.5) * amplitude * 0.7
  const ripples = (valueNoise(x * 1.6, z * 1.6) - 0.5) * 0.05

  // 2) 局部礁脊：只在一侧边缘，形成局部加厚（被底座切开的礁岩剖面）
  const reef = gauss(u, v, -0.42, 0.36, 0.3) * 3.4
  const reefEast = gauss(u, v, 0.4, -0.34, 0.22) * 2.0

  // 3) 浅沟：略微下切，增加层次但不形成盆地
  const trench = -gauss(u, v, 0.18, 0.06, 0.34) * 0.5

  return baseHeight + dunes + dunesFine + ripples + reef + reefEast + trench
}

export function createSeabedGeometry({
  size = SEABED_SIZE,
  segments = 128,
  baseHeight = -3.4,
  amplitude = 0.55,
}: SeabedOptions = {}): THREE.PlaneGeometry {
  const geometry = new THREE.PlaneGeometry(size, size, segments, segments)
  geometry.rotateX(-Math.PI / 2)

  const position = geometry.attributes.position
  const options: SeabedOptions = { size, baseHeight, amplitude }
  const colors = new Float32Array(position.count * 3)

  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i)
    const z = position.getZ(i)
    const y = sampleSeabedHeight(x, z, options)
    position.setY(i, y)

    // 曲率 AO（与地形同一套思路）：礁脊亮、沟槽与低洼处暗。
    // 用灰度写进顶点色，材质本色仍由 MeshStandardMaterial.color 决定。
    const aoRadius = (size / segments) * 3
    let neighbor = 0
    for (let a = 0; a < 8; a += 1) {
      const ang = (a / 8) * Math.PI * 2
      neighbor += sampleSeabedHeight(x + Math.cos(ang) * aoRadius, z + Math.sin(ang) * aoRadius, options)
    }
    neighbor /= 8
    const ao = THREE.MathUtils.clamp(1 - (neighbor - y) * 0.5, 0.55, 1.06)
    const tint = 0.94 + valueNoise(x * 0.6, z * 0.6) * 0.12
    colors[i * 3] = ao * tint
    colors[i * 3 + 1] = ao * tint
    colors[i * 3 + 2] = ao * tint
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  position.needsUpdate = true
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  return geometry
}
