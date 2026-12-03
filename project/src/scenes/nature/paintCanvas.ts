import * as THREE from 'three'

/**
 * 绘画感地面贴图（R3.3-N1，技法参考 Painted Valley 的 `valley/strokes.js`）
 *
 * 思路：不是去「画草地」，而是画一张**可平铺的亮度笔触图**，运行时按世界坐标
 * 在多尺度上采样它，乘到地形反照率上。这样：
 *   - 近处能看到一笔一笔的宽软斑与短笔触（不再是整片平涂的绿色）；
 *   - 远处（世界坐标缩放变小）自然变成一层层「色块」，接近手绘远景；
 *   - 因为它只是**亮度乘子**（0.5 = 不变），所以能乘到任何调色板（草/农田/岩/雪）上，
 *     而不会把地面染成一种颜色。
 *
 * 三个关键实现点（都是从 Painted Valley 学来的）：
 *   1. 中性灰打底（0.5），正负笔触都往这层灰上叠 → 乘子以 1.0 为中心；
 *   2. 每个笔触在 9 个 ±size 偏移处各画一次 → 平铺时无缝；
 *   3. 画完做两遍 box blur（滑动窗口，O(1)/像素）→ 笔触边变「颜料晕开」，
 *      避免采样时出现硬边噪点。
 */

export interface GroundPaintOptions {
  /** 贴图边长（像素）。512 在 4 米见方的重复尺度上已经够细腻 */
  size?: number
  seed?: number
}

const NEUTRAL = 128

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v
}

/** 在 9 个偏移处重复绘制，保证平铺无缝 */
function tiled(size: number, draw: (ox: number, oy: number) => void): void {
  for (let i = -1; i <= 1; i += 1) {
    for (let j = -1; j <= 1; j += 1) {
      draw(i * size, j * size)
    }
  }
}

/**
 * 两遍 box blur（水平 + 垂直），半径 r。用滑动窗口累加，O(1)/像素，
 * 512² 上两遍约 2–3 ms，只在场景初始化时跑一次。
 */
function blur(data: Uint8ClampedArray, size: number, radius: number): void {
  const tmp = new Uint8ClampedArray(data.length)
  const span = radius * 2 + 1

  // 水平
  for (let y = 0; y < size; y += 1) {
    const row = y * size
    for (let x = 0; x < size; x += 1) {
      let sum = 0
      for (let k = -radius; k <= radius; k += 1) {
        const sx = (x + k + size) % size
        sum += data[(row + sx) * 4]
      }
      tmp[(row + x) * 4] = sum / span
    }
  }
  // 垂直
  for (let x = 0; x < size; x += 1) {
    for (let y = 0; y < size; y += 1) {
      let sum = 0
      for (let k = -radius; k <= radius; k += 1) {
        const sy = (y + k + size) % size
        sum += tmp[(sy * size + x) * 4]
      }
      data[((y * size + x) * 4)] = sum / span
    }
  }
  // 其余通道补成不透明（只用 R 通道存调子，但保持 RGBA 完整）
  for (let i = 0; i < size * size; i += 1) {
    data[i * 4 + 1] = data[i * 4]
    data[i * 4 + 2] = data[i * 4]
    data[i * 4 + 3] = 255
  }
}

export function createGroundPaintTexture(options: GroundPaintOptions = {}): THREE.CanvasTexture {
  const size = options.size ?? 512
  const rand = mulberry32(options.seed ?? 20251203)

  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('createGroundPaintTexture: 2D context 不可用')

  ctx.fillStyle = `rgb(${NEUTRAL},${NEUTRAL},${NEUTRAL})`
  ctx.fillRect(0, 0, size, size)

  /** 用 rgba 叠一层「调子」：alpha 控制这笔的浓度 */
  const ink = (tone: number, alpha: number): string => {
    const v = clamp255(NEUTRAL + tone)
    const a = Math.max(0, Math.min(1, alpha)) * 0.28
    return `rgba(${v},${v},${v},${a.toFixed(3)})`
  }

  // ── 第一层：宽软斑（决定「这片比那片深/浅」的大调子） ────────────────
  for (let i = 0; i < 70; i += 1) {
    const x = rand() * size
    const y = rand() * size
    const rx = 26 + rand() * 44
    const ry = 12 + rand() * 20
    const rot = rand() * Math.PI
    const tone = (rand() < 0.5 ? -1 : 1) * (10 + rand() * 26)
    ctx.fillStyle = ink(tone, 1)
    tiled(size, (ox, oy) => {
      ctx.save()
      ctx.translate(x + ox, y + oy)
      ctx.rotate(rot)
      ctx.beginPath()
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    })
  }

  // ── 第二层：短笔触（带方向的「划痕」，提供手绘质感的主体） ─────────────
  // 方向场：低频正弦让笔触分成几股，避免完全随机的一团乱麻
  for (let i = 0; i < 420; i += 1) {
    const x = rand() * size
    const y = rand() * size
    const len = 7 + rand() * 16
    const width = 2 + rand() * 4
    const fieldAngle = Math.sin((x / size) * 6.283 * 1.5) * 0.9 + Math.sin((y / size) * 6.283) * 0.4
    const rot = fieldAngle + (rand() - 0.5) * 0.9
    const tone = (rand() < 0.45 ? -1 : 1) * (14 + rand() * 34)
    ctx.fillStyle = ink(tone, 1)
    tiled(size, (ox, oy) => {
      ctx.save()
      ctx.translate(x + ox, y + oy)
      ctx.rotate(rot)
      ctx.beginPath()
      ctx.ellipse(0, 0, len, width, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    })
  }

  // ── 第三层：小点（土粒 / 碎草，打散大面积过渡） ───────────────────────
  for (let i = 0; i < 900; i += 1) {
    const x = rand() * size
    const y = rand() * size
    const r = 1.4 + rand() * 3.4
    const tone = (rand() < 0.5 ? -1 : 1) * (8 + rand() * 22)
    ctx.fillStyle = ink(tone, 1)
    tiled(size, (ox, oy) => {
      ctx.beginPath()
      ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2)
      ctx.fill()
    })
  }

  const image = ctx.getImageData(0, 0, size, size)
  blur(image.data, size, 2)
  blur(image.data, size, 1)
  ctx.putImageData(image, 0, 0)

  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  // 只是亮度乘子，不做 sRGB→线性转换，否则中间调会偏
  texture.colorSpace = THREE.NoColorSpace
  texture.anisotropy = 8
  texture.needsUpdate = true
  return texture
}
