import * as THREE from 'three'

/**
 * 程序化「手绘贴图」工具（N1 绘画感地面）
 *
 * 思路来自 Painted Valley 的 `src/valley/strokes.js`：
 * 在一张 canvas 上用 2D API 画一堆笔触，再当成普通贴图给 GPU 采样。
 * 关键是**三层尺度的笔触叠加**——远处只看见宽斑、中距看见短笔、近处看见小点，
 * 于是任何距离下都不是一片死平的颜色，而是「一笔一笔画上去」的质感。
 *
 * 与 Painted Valley 的差别：
 *   - 它的图用通道存语义（R = 明暗调子，B = 石头位置），再由地面着色器解码；
 *     我们只需要「明暗扰动」，所以直接存 RGB 亮度乘子（NoColorSpace，线性数值）。
 *   - 它把 9 个偏移量都画一遍来保证无缝；这里同样做（`offsets`），否则平铺会看到接缝。
 *   - 它不柔化；我们用 3 次滑动窗口 box blur 柔化，避免小尺寸 tile 上出现硬边锯齿
 *     （O(1)/像素，比高斯快，视觉上对「笔触」足够）。
 */

export interface PaintCanvasOptions {
  /** 画布边长（像素），必须是 2 的幂才有完整 mipmap 链 */
  size?: number
  /** 在 canvas 上画内容 */
  paint: (ctx: CanvasRenderingContext2D, size: number) => void
  /** 柔化次数；0 表示保留硬边 */
  blurPasses?: number
  /** 各向异性过滤强度（斜视地面需要） */
  anisotropy?: number
}

/** 可复现的 32 位随机数（mulberry32），避免每次刷新贴图都不一样 */
export function createRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 对 ImageData 做 count 次 box blur（半径固定 2，滑动窗口，每像素 O(1)） */
function boxBlur(image: ImageData, passes: number): ImageData {
  const { width, height } = image
  const radius = 2
  const window = radius * 2 + 1
  let src = image.data
  let dst = new Uint8ClampedArray(src.length)

  for (let pass = 0; pass < passes; pass += 1) {
    // 横向
    for (let y = 0; y < height; y += 1) {
      const row = y * width
      let r = 0
      let g = 0
      let b = 0
      for (let i = -radius; i <= radius; i += 1) {
        const x = (i + width) % width
        const o = (row + x) * 4
        r += src[o]
        g += src[o + 1]
        b += src[o + 2]
      }
      for (let x = 0; x < width; x += 1) {
        const o = (row + x) * 4
        dst[o] = r / window
        dst[o + 1] = g / window
        dst[o + 2] = b / window
        dst[o + 3] = 255
        const addX = (x + radius + 1) % width
        const subX = (x - radius + width) % width
        const aO = (row + addX) * 4
        const sO = (row + subX) * 4
        r += src[aO] - src[sO]
        g += src[aO + 1] - src[sO + 1]
        b += src[aO + 2] - src[sO + 2]
      }
    }
    ;[src, dst] = [dst, src]

    // 纵向
    for (let x = 0; x < width; x += 1) {
      let r = 0
      let g = 0
      let b = 0
      for (let i = -radius; i <= radius; i += 1) {
        const y = (i + height) % height
        const o = (y * width + x) * 4
        r += src[o]
        g += src[o + 1]
        b += src[o + 2]
      }
      for (let y = 0; y < height; y += 1) {
        const o = (y * width + x) * 4
        dst[o] = r / window
        dst[o + 1] = g / window
        dst[o + 2] = b / window
        dst[o + 3] = 255
        const addY = (y + radius + 1) % height
        const subY = (y - radius + height) % height
        const aO = (addY * width + x) * 4
        const sO = (subY * width + x) * 4
        r += src[aO] - src[sO]
        g += src[aO + 1] - src[sO + 1]
        b += src[aO + 2] - src[sO + 2]
      }
    }
    ;[src, dst] = [dst, src]
  }

  image.data.set(src)
  return image
}

/**
 * 画一张可平铺的 canvas 贴图。
 *
 * 返回的 texture 用 `NoColorSpace`：它存的是「乘子」而不是颜色，
 * 由着色器乘到基础色上，因此不能被 sRGB 解码二次改变数值。
 */
export function createPaintTexture({
  size = 512,
  paint,
  blurPasses = 3,
  anisotropy = 8,
}: PaintCanvasOptions): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('createPaintTexture: 2D context unavailable')

  paint(ctx, size)

  if (blurPasses > 0) {
    const image = ctx.getImageData(0, 0, size, size)
    ctx.putImageData(boxBlur(image, blurPasses), 0, 0)
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.NoColorSpace
  texture.anisotropy = anisotropy
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

/**
 * 草地/土壤的「笔触图」。
 *
 * 内容（三层密度，参照 Painted Valley 的 70 / 420 / 900）：
 *   1. 宽软斑：决定「这一片比那一片深」，是最低频的色调起伏；
 *   2. 短笔触：带方向的细长条，模拟草叶/收割痕迹，是最能读出「手绘」的一层；
 *   3. 小点：土粒、碎石、花的暗示，近景才看得见。
 *
 * 数值全部是「亮度乘子」：0.78 ≈ 压暗 22%，1.06 ≈ 提亮 6%。
 * 平均值约 0.93，着色器里整体除以 0.93 补偿，避免整片地面变暗。
 */
export function createGrassPaint(): THREE.CanvasTexture {
  return createPaintTexture({
    size: 512,
    blurPasses: 3,
    paint: (ctx, size) => {
      const rng = createRandom(2024)
      const offsets = [-size, 0, size]

      // 基底：略低于 1，让笔触有「提亮」的空间
      ctx.fillStyle = 'rgb(236, 236, 236)'
      ctx.fillRect(0, 0, size, size)

      /** 在 9 个偏移处重复绘制，保证平铺无缝 */
      const tile = (draw: (x: number, y: number) => void, x: number, y: number) => {
        for (const dx of offsets) {
          for (const dy of offsets) draw(x + dx, y + dy)
        }
      }

      // 1) 70 个宽软斑：亮度 0.86–1.02，半径 26–70
      for (let i = 0; i < 70; i += 1) {
        const x = rng() * size
        const y = rng() * size
        const rx = 26 + rng() * 44
        const ry = rx * (0.45 + rng() * 0.5)
        const v = 0.86 + rng() * 0.16
        const tone = Math.round(v * 255)
        ctx.fillStyle = `rgba(${tone}, ${tone}, ${tone}, 0.5)`
        tile(
          (px, py) => {
            ctx.beginPath()
            ctx.ellipse(px, py, rx, ry, rng() * Math.PI, 0, Math.PI * 2)
            ctx.fill()
          },
          x,
          y,
        )
      }

      // 2) 420 条短笔触：长度 6–22、宽 1–3，方向以竖直为主（草的感觉）
      for (let i = 0; i < 420; i += 1) {
        const x = rng() * size
        const y = rng() * size
        const len = 6 + rng() * 16
        const wide = 1 + rng() * 2
        const angle = -Math.PI / 2 + (rng() - 0.5) * 0.9
        const dark = rng() < 0.62
        const tone = Math.round((dark ? 0.80 + rng() * 0.12 : 1.0 + rng() * 0.06) * 255)
        ctx.strokeStyle = `rgba(${tone}, ${tone}, ${tone}, 0.55)`
        ctx.lineWidth = wide
        ctx.lineCap = 'round'
        tile(
          (px, py) => {
            ctx.beginPath()
            ctx.moveTo(px, py)
            ctx.lineTo(px + Math.cos(angle) * len, py + Math.sin(angle) * len)
            ctx.stroke()
          },
          x,
          y,
        )
      }

      // 3) 900 个小点：土粒 / 碎石
      for (let i = 0; i < 900; i += 1) {
        const x = rng() * size
        const y = rng() * size
        const r = 0.6 + rng() * 1.6
        const tone = Math.round((0.74 + rng() * 0.3) * 255)
        ctx.fillStyle = `rgba(${tone}, ${tone}, ${tone}, 0.7)`
        tile(
          (px, py) => {
            ctx.beginPath()
            ctx.arc(px, py, r, 0, Math.PI * 2)
            ctx.fill()
          },
          x,
          y,
        )
      }
    },
  })
}
