import { useMemo } from 'react'
import * as THREE from 'three'
import { AVENUE_HALF, CITY_HALF } from '../layout'
import { mulberry32 } from '../../nature/terrain'

/**
 * 远景剪影层（R2-C6）。
 *
 * 为什么需要：
 *   展台只有 78×78 的城市，主街两侧的楼一画完，背后就是空的 → 俯视/平视都像「一座孤岛」。
 *   真实城市夜景的层次感来自「近景高楼 → 中景街区 → 远景朦胧天际线」三层。
 *
 * 做法（刻意廉价）：
 *   - 沿展台四边内缘撒一圈暗色盒子，高度向远处略升，形成起伏的天际线；
 *   - 单 InstancedMesh、1 个 draw call，不投影、不发光，只靠场景雾把它融进背景；
 *   - 留出主干道走廊，避免远景楼把街道堵死。
 */
const COUNT = 76

interface Tower {
  x: number
  z: number
  w: number
  d: number
  h: number
  rot: number
}

export default function Skyline() {
  const towers = useMemo<Tower[]>(() => {
    const rand = mulberry32(20261201)
    const list: Tower[] = []
    const inner = CITY_HALF * 0.9
    const outer = CITY_HALF - 2.2
    let guard = 0
    while (list.length < COUNT && guard < COUNT * 20) {
      guard += 1
      // 沿正方形四边均匀撒点（先选一条边，再在该边上随机）
      const side = Math.floor(rand() * 4)
      const t = rand() * 2 - 1
      const depth = inner + rand() * (outer - inner)
      let x = 0
      let z = 0
      if (side === 0) {
        x = t * outer
        z = -depth
      } else if (side === 1) {
        x = t * outer
        z = depth
      } else if (side === 2) {
        z = t * outer
        x = -depth
      } else {
        z = t * outer
        x = depth
      }
      // 主干道走廊留空：十字路口前后不要挡视线
      if (Math.abs(x) < AVENUE_HALF + 8 && Math.abs(z) < CITY_HALF * 0.92) continue
      if (Math.abs(z) < AVENUE_HALF + 8 && Math.abs(x) < CITY_HALF * 0.92) continue
      const w = 2.6 + rand() * 3.4
      const d = 2.6 + rand() * 3.4
      if (Math.abs(x) + w / 2 > CITY_HALF - 0.8) continue
      if (Math.abs(z) + d / 2 > CITY_HALF - 0.8) continue
      // 越靠边缘越高：让天际线在视觉上「长」到画面外
      const edge = Math.min(1, (Math.max(Math.abs(x), Math.abs(z)) - inner) / (outer - inner))
      const h = 7 + rand() * 9 + edge * edge * 18
      list.push({ x, z, w, d, h, rot: (rand() - 0.5) * 0.5 })
    }
    return list
  }, [])

  const mesh = useMemo(() => {
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshStandardMaterial({
      color: '#080b12',
      roughness: 0.94,
      metalness: 0.06,
      emissive: new THREE.Color('#06080e'),
      emissiveIntensity: 1,
    })
    const instanced = new THREE.InstancedMesh(geometry, material, Math.max(1, towers.length))
    instanced.frustumCulled = false
    const dummy = new THREE.Object3D()
    towers.forEach((t, i) => {
      dummy.position.set(t.x, t.h / 2, t.z)
      dummy.rotation.set(0, t.rot, 0)
      dummy.scale.set(t.w, t.h, t.d)
      dummy.updateMatrix()
      instanced.setMatrixAt(i, dummy.matrix)
    })
    instanced.instanceMatrix.needsUpdate = true
    instanced.count = towers.length
    return instanced
  }, [towers])

  return <primitive object={mesh} />
}
