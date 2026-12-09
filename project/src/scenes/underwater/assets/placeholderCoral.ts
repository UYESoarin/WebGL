import * as THREE from 'three'

/**
 * 占位珊瑚（PH-CORAL-01/02）。
 *
 * 两种形态，对应方案 §4.1「把珊瑚分成块状礁盘与枝状珊瑚，并让它们扎根在礁石上」：
 *
 * 1. `buildBranchSegments` —— 枝状珊瑚：4 级分叉，主干更粗、张角 25–40°，
 *    每一级由 2 段组成并带回弯（不再是一根直锥，避免「枯树枝」观感）。
 *    输出「枝段列表」，装配层把每段写成一个实例（单 InstancedMesh / 1 draw call）。
 * 2. `createMassiveCoralGeometry` —— 块状礁盘：上半球 + 放射状沟脊 + 轻微噪声起伏，
 *    底部压平贴地；作为礁区主体的一部分，提供体积感与高低差。
 *
 * 原点约定：枝状 = 根部原点；块状 = 接地点（y=0）。+Y 向上。
 * 替换点：`Coral.tsx`。正式模型到位后可整块替换，装配代码（分区、实例化）不变。
 */

export interface CoralSegment {
  position: THREE.Vector3
  quaternion: THREE.Quaternion
  thickness: number
  length: number
}

const UP = new THREE.Vector3(0, 1, 0)

/** 生长一段，返回端点。dir 会被归一化。 */
function grow(
  base: THREE.Vector3,
  dir: THREE.Vector3,
  length: number,
  thickness: number,
  out: CoralSegment[],
): THREE.Vector3 {
  const d = dir.clone().normalize()
  // 往父段内部插 6%：接缝被父段包住，整株看起来是一根连续的管
  out.push({
    position: base.clone().addScaledVector(d, -length * 0.06),
    quaternion: new THREE.Quaternion().setFromUnitVectors(UP, d),
    thickness,
    length: length * 1.06,
  })
  return base.clone().addScaledVector(d, length)
}

/** 绕任意水平轴偏转 dir，返回新方向 */
function bend(dir: THREE.Vector3, tilt: number, spin: number): THREE.Vector3 {
  const axis = new THREE.Vector3(Math.cos(spin), 0, Math.sin(spin)).normalize()
  return dir.clone().applyAxisAngle(axis, tilt).normalize()
}

/**
 * 递归分叉生成枝状珊瑚的枝段。
 * @param rand 随机源
 * @param size 整体尺寸（作者尺度，约 0.6–2.4）
 */
export function buildBranchSegments(
  rand: () => number,
  size: number,
  out: CoralSegment[],
): void {
  // 主干：粗、略斜，长度随尺寸
  const trunkLen = size * (0.55 + rand() * 0.25)
  const trunkThick = size * 0.23
  const rootDir = new THREE.Vector3((rand() - 0.5) * 0.22, 1, (rand() - 0.5) * 0.22)
  let tip = grow(new THREE.Vector3(0, 0, 0), rootDir, trunkLen, trunkThick, out)

  const recurse = (
    base: THREE.Vector3,
    dir: THREE.Vector3,
    len: number,
    thick: number,
    depth: number,
  ): void => {
    if (depth >= 4) return
    // 2–3 级再多分一次叉：参考图的分枝比现在密，梢部必须成簇才有珊瑚感
    const branches = depth === 0 ? 3 : depth <= 2 ? (rand() > 0.45 ? 3 : 2) : rand() > 0.72 ? 2 : 1
    for (let i = 0; i < branches; i += 1) {
      // 张角收敛到 25°–40°（原先 30°–55° 太散，看起来像枯枝）
      const tilt = (0.44 + rand() * 0.26) * (i % 2 === 0 ? 1 : -1)
      const spin = (i / branches) * Math.PI * 2 + rand() * 0.9
      const childDir = bend(dir, tilt, spin)

      // 每级两段：第二段再回弯 10°–22°，形成「珊瑚枝」的弧线
      const segLen = len * (0.55 + rand() * 0.12)
      const midDir = bend(childDir, 0.18 + rand() * 0.2, spin + 1.3)
      const childThick = thick * 0.68
      const mid = grow(base, childDir, segLen * 0.55, childThick, out)
      const end = grow(mid, midDir, segLen * 0.45, childThick * 0.82, out)

      recurse(end, midDir, segLen * 0.55, childThick * 0.88, depth + 1)
    }
  }

  recurse(tip, rootDir.normalize(), trunkLen, trunkThick, 0)
}

/** 块状礁盘：上半球 + 放射沟脊，底部压平 */
export function createMassiveCoralGeometry(radialSegments = 26, rings = 12): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(1, radialSegments, rings, 0, Math.PI * 2, 0, Math.PI / 2)
  const position = geometry.getAttribute('position') as THREE.BufferAttribute
  const v = new THREE.Vector3()

  for (let i = 0; i < position.count; i += 1) {
    v.fromBufferAttribute(position, i)
    const angle = Math.atan2(v.z, v.x)
    const phi = Math.acos(THREE.MathUtils.clamp(v.y, -1, 1))
    // 放射状沟脊：角度方向 9 条脊，φ 方向加低频起伏
    const ridges = 0.5 + 0.5 * Math.sin(angle * 9)
    const lumps = 0.5 + 0.5 * Math.sin(phi * 7 + angle * 2)
    const radial = 1 + (ridges - 0.5) * 0.11 + (lumps - 0.5) * 0.06
    v.multiplyScalar(radial)
    // 压扁成矮墩，并保证底部不穿地
    v.y = Math.max(v.y * 0.62, 0)
    position.setXYZ(i, v.x, v.y, v.z)
  }

  position.needsUpdate = true
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  return geometry
}
