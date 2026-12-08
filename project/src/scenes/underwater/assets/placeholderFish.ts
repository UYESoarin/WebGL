import * as THREE from 'three'

/**
 * 占位鱼体（PH-FISH-01..03）。
 *
 * 用途：替换原先的 Octahedron「漂浮晶体」，让鱼在默认机位下可读为「鱼」。
 * 规格（作者尺度）：头朝 +Z、尾在 −Z、原点在身体中心；长度≈1，侧扁 0.62。
 *   身体 = 沿 Z 的 8 边形截面放样（t 从 0 头到 1 尾），截面高度/宽度随 t 变化；
 *   鳍 = 尾鳍（分叉）、背鳍、臀鳍、两侧胸鳍，全部是不共面的三角面片。
 * 风格：低多边形 + flat shading（与全项目风格一致），不开平滑法线。
 *
 * 替换点：`FishSchool.tsx` 的 `FISH_VARIANTS`。正式 GLB 到位后改为
 * `useGLTF()` + `SkeletonUtils.clone()`，保留同样的「头 +Z / 尾 −Z」朝向约定，
 * 装配与运动代码不需要改。
 */

export type FishVariantId = 'slim' | 'deep' | 'minnow'

interface FishProfile {
  id: FishVariantId
  /** 体长（作者尺度） */
  length: number
  /** 体高（最大值，作者尺度） */
  height: number
  /** 侧扁系数：x 方向宽度 = 高 × flatness */
  flatness: number
  /** 尾鳍长度 */
  tailLength: number
  /** 尾鳍高度 */
  tailHeight: number
  /** 背鳍高度 */
  dorsalHeight: number
  color: string
  /** 相对体型（装配层再乘统一 k 与随机缩放） */
  scale: number
}

export const FISH_PROFILES: Record<FishVariantId, FishProfile> = {
  // 沙丁型：细长、尾鳍深叉，适合成群
  slim: {
    id: 'slim',
    length: 1.18,
    height: 0.135,
    flatness: 0.5,
    tailLength: 0.32,
    tailHeight: 0.17,
    dorsalHeight: 0.075,
    color: '#a9dced',
    scale: 1,
  },
  // 神仙型：体高、背鳍长，作为焦点鱼
  deep: {
    id: 'deep',
    length: 0.98,
    height: 0.26,
    flatness: 0.42,
    tailLength: 0.27,
    tailHeight: 0.22,
    dorsalHeight: 0.15,
    color: '#ffd79a',
    scale: 1.15,
  },
  // 小型群游鱼：短、圆，数量最多
  minnow: {
    id: 'minnow',
    length: 0.82,
    height: 0.145,
    flatness: 0.48,
    tailLength: 0.22,
    tailHeight: 0.13,
    dorsalHeight: 0.06,
    color: '#cfeaf4',
    scale: 0.8,
  },
}

const RINGS = 9
const SIDES = 8

/** 体高随 t（0=头，1=尾柄）变化：中前段最粗，向两端收细 */
function bodyRadius(t: number, profile: FishProfile): { y: number; x: number } {
  const bulge = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.92)), 0.62)
  const y = profile.height * bulge
  return { y, x: y * profile.flatness }
}

/** 三角形写入器：非索引三角形汤，最后统一算平面法线 */
class TriSoup {
  readonly positions: number[] = []

  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): void {
    this.positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
  }

  /** 四边形（a-b-c-d 顺序）拆两个三角形 */
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3): void {
    this.tri(a, b, c)
    this.tri(a, c, d)
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
    return geometry
  }
}

/** 生成鱼体 + 鳍的低多边形几何 */
export function createFishGeometry(id: FishVariantId): THREE.BufferGeometry {
  const profile = FISH_PROFILES[id]
  const half = profile.length / 2
  const soup = new TriSoup()

  // —— 身体：沿 Z 放样 ——
  const rings: THREE.Vector3[][] = []
  for (let i = 0; i < RINGS; i += 1) {
    const t = i / (RINGS - 1)
    const z = half - t * profile.length
    const { x: rx, y: ry } = bodyRadius(t, profile)
    const ring: THREE.Vector3[] = []
    for (let s = 0; s < SIDES; s += 1) {
      const a = (s / SIDES) * Math.PI * 2
      ring.push(new THREE.Vector3(Math.cos(a) * rx, Math.sin(a) * ry, z))
    }
    rings.push(ring)
  }

  const nose = new THREE.Vector3(0, 0, half)
  const tailBase = new THREE.Vector3(0, 0, -half)

  // 头端：环 0 → 鼻尖
  for (let s = 0; s < SIDES; s += 1) {
    soup.tri(nose, rings[0][s], rings[0][(s + 1) % SIDES])
  }
  // 中段：相邻环之间
  for (let i = 0; i < RINGS - 1; i += 1) {
    const a = rings[i]
    const b = rings[i + 1]
    for (let s = 0; s < SIDES; s += 1) {
      const s2 = (s + 1) % SIDES
      soup.quad(a[s], b[s], b[s2], a[s2])
    }
  }
  // 尾端：最后一环 → 尾柄收口
  const last = rings[RINGS - 1]
  for (let s = 0; s < SIDES; s += 1) {
    soup.tri(last[s], tailBase, last[(s + 1) % SIDES])
  }

  // —— 尾鳍：分叉（上叶 + 下叶），带一点后掠 ——
  const tailTipZ = -half - profile.tailLength
  const tailTop = new THREE.Vector3(0, profile.tailHeight, tailTipZ)
  const tailBottom = new THREE.Vector3(0, -profile.tailHeight, tailTipZ)
  const tailNotch = new THREE.Vector3(0, 0, -half - profile.tailLength * 0.45)
  // 尾鳍使用轻微横向错开的两层，避免与身体共面（flat 材质下更立体）
  const eps = 0.004
  soup.tri(new THREE.Vector3(eps, 0, -half), tailTop, tailNotch)
  soup.tri(new THREE.Vector3(-eps, 0, -half), tailTop, tailNotch)
  soup.tri(new THREE.Vector3(eps, 0, -half), tailNotch, tailBottom)
  soup.tri(new THREE.Vector3(-eps, 0, -half), tailNotch, tailBottom)

  // —— 背鳍：沿脊背的两个三角面 ——
  const dorsBase = new THREE.Vector3(0, profile.height * 0.92, half * 0.28)
  const dorsBase2 = new THREE.Vector3(0, profile.height * 0.8, -half * 0.32)
  const dorsApex = new THREE.Vector3(0, profile.height * 0.92 + profile.dorsalHeight, -half * 0.02)
  soup.tri(dorsBase, dorsApex, dorsBase2)
  soup.tri(dorsBase2, dorsApex, new THREE.Vector3(0, profile.height * 0.78, -half * 0.36))

  // —— 臀鳍：腹侧靠后 ——
  const analBase = new THREE.Vector3(0, -profile.height * 0.74, -half * 0.28)
  const analBase2 = new THREE.Vector3(0, -profile.height * 0.6, -half * 0.8)
  const analApex = new THREE.Vector3(0, -profile.height * 0.74 - profile.dorsalHeight * 0.7, -half * 0.62)
  soup.tri(analBase, analApex, analBase2)

  // —— 胸鳍：两侧各一片，向外后掠 ——
  const pecRoot = new THREE.Vector3(0, -profile.height * 0.1, half * 0.2)
  for (const sign of [1, -1]) {
    const root = pecRoot.clone()
    root.x = sign * profile.height * profile.flatness * 0.85
    const tip = new THREE.Vector3(
      sign * (profile.height * profile.flatness + profile.height * 0.9),
      -profile.height * 0.5,
      -half * 0.05,
    )
    const back = new THREE.Vector3(root.x, -profile.height * 0.2, -half * 0.18)
    soup.tri(root, tip, back)
  }

  return soup.build()
}

/** 三种变体按比例分配数量（合计 = count） */
export function distributeFishCount(count: number): Record<FishVariantId, number> {
  const deep = Math.max(count > 12 ? 1 : 0, Math.round(count * 0.14))
  const slim = Math.round(count * 0.46)
  const minnow = Math.max(0, count - deep - slim)
  return { deep, slim, minnow }
}
