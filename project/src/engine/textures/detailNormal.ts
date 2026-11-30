import * as THREE from 'three'

/**
 * 程序化「细节法线贴图」生成器。
 *
 * 为什么需要：展台上的地形/海床目前是一整块 fBm 起伏（米级），
 * 但真实表面在厘米级还有砂砾、碎石、冲刷纹理——这些细节如果靠几何做，
 * 顶点数会爆炸；用一张平铺法线贴图，只增加一次采样，就能把「平涂感」压下去。
 *
 * 关键点：
 *   1. **周期性**：噪声在整数格点用 `period` 取模，保证贴图左右/上下无缝衔接，
 *      否则平铺后能明显看到接缝。
 *   2. **生成一次、全项目复用**：数据纹理（DataTexture）不进网络请求，
 *      也不依赖 canvas，Node 端也能构造（便于离线校验）。
 *   3. 高度场用中心差分求法线，`strength` 控制凹凸强度（越大越粗糙）。
 */
export function createDetailNormalTexture(options?: {
  /** 贴图边长（像素），默认 256 */
  size?: number
  /** 基础噪声周期（格点数），决定细节尺度，默认 8 */
  period?: number
  /** 凹凸强度，1–4 之间比较自然，默认 2.4 */
  strength?: number
}): THREE.DataTexture {
  const size = options?.size ?? 256
  const period = options?.period ?? 8
  const strength = options?.strength ?? 2.4

  const hash = (i: number, j: number): number => {
    const x = ((i % period) + period) % period
    const y = ((j % period) + period) % period
    const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123
    return n - Math.floor(n)
  }

  const smooth = (t: number): number => t * t * (3 - 2 * t)

  const valueNoise = (x: number, y: number): number => {
    const xi = Math.floor(x)
    const yi = Math.floor(y)
    const xf = smooth(x - xi)
    const yf = smooth(y - yi)
    const a = hash(xi, yi)
    const b = hash(xi + 1, yi)
    const c = hash(xi, yi + 1)
    const d = hash(xi + 1, yi + 1)
    return (a * (1 - xf) + b * xf) * (1 - yf) + (c * (1 - xf) + d * xf) * yf
  }

  // 三层八度：低频塑形 + 高频砂砾；每层周期翻倍，保持整体可平铺
  const fbm = (u: number, v: number): number => {
    let value = 0
    let amplitude = 0.6
    let frequency = period
    for (let octave = 0; octave < 3; octave += 1) {
      value += valueNoise(u * frequency, v * frequency) * amplitude
      amplitude *= 0.5
      frequency *= 2
    }
    return value
  }

  const heights = new Float32Array(size * size)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      heights[y * size + x] = fbm(x / size, y / size)
    }
  }

  const data = new Uint8Array(size * size * 4)
  const at = (x: number, y: number): number => {
    const wrapX = ((x % size) + size) % size
    const wrapY = ((y % size) + size) % size
    return heights[wrapY * size + wrapX]
  }

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      // 中心差分 → 切空间法线（OpenGL 约定：+Y 朝上，法线贴图 B 通道朝外）
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength * size * 0.02
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength * size * 0.02
      const length = Math.hypot(dx, dy, 1)
      const nx = -dx / length
      const ny = -dy / length
      const nz = 1 / length

      const index = (y * size + x) * 4
      data[index] = Math.round((nx * 0.5 + 0.5) * 255)
      data[index + 1] = Math.round((ny * 0.5 + 0.5) * 255)
      data[index + 2] = Math.round((nz * 0.5 + 0.5) * 255)
      data[index + 3] = 255
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}
