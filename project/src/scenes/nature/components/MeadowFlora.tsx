import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import type { Quality } from '../../../types/scene'
import {
  TERRAIN_SIZE,
  mulberry32,
  farmEdgeDistance,
  farmMaskAt,
  riverQuery,
  sampleHeight,
  sampleSlope,
} from '../terrain'

/**
 * 草甸小花与小灌木（V2-N6 的极简版）。
 *
 * 为什么需要它：草甸如果只有「一层绿色地面 + 一片草叶」，远看就是一块渐变绿；
 * 加上成簇的彩色花点之后，画面就有了「尺度感」和「生物群落感」——
 * 这是方案里「先读懂这里是什么地方，再看 shader」的最小代价做法。
 *
 * 分布规则（三条，都是为了「成簇」而不是均匀撒点）：
 *  1. 只在平原侧、离水 3 单位以外、坡度 < 0.32 的地方；
 *  2. 田块内部不长花（farmMask 高的地方跳过），花只长在草甸与田埂边；
 *  3. 用低频斑块噪声 × 簇内散布，形成 6–12 单位大小的花团。
 */

const FLOWER_TARGET = 3200
const BUSH_TARGET = 220

/** 四花瓣十字 + 花茎：约 26 个三角形，远处糊成一个小色点即可 */
function createFlowerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []

  const stem = new THREE.CylinderGeometry(0.011, 0.015, 0.33, 3, 1)
  stem.translate(0, 0.165, 0)
  parts.push(stem)

  // 五片「向上翘」的三角花瓣：比平铺矩形更像真实花冠，
  // 侧看有厚度、俯看有星形轮廓（矩形花瓣在任何角度都像纸片）。
  for (let i = 0; i < 5; i += 1) {
    const ang = (i / 5) * Math.PI * 2
    const inner = 0.02
    const outer = 0.088
    const tipLift = 0.052
    const halfSpread = 0.038
    const px = Math.cos(ang)
    const pz = Math.sin(ang)
    const tx = -pz
    const tz = px
    const g = new THREE.BufferGeometry()
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [
          px * inner - tx * halfSpread * 0.45, 0.335, pz * inner - tz * halfSpread * 0.45,
          px * inner + tx * halfSpread * 0.45, 0.335, pz * inner + tz * halfSpread * 0.45,
          px * outer, 0.335 + tipLift, pz * outer,
        ],
        3,
      ),
    )
    g.computeVertexNormals()
    parts.push(g)
  }

  // 花心
  const core = new THREE.SphereGeometry(0.028, 5, 4)
  core.translate(0, 0.34, 0)
  parts.push(core)

  const merged = mergeGeometries(parts)
  parts.forEach((p) => p.dispose())
  return merged
}

/** 小灌木：压扁的二十面体 + 三片叶子，用来在不增加草量的前提下补「中景层次」 */
function createBushGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const body = new THREE.IcosahedronGeometry(0.26, 0)
  body.scale(1.15, 0.72, 1.05)
  body.translate(0, 0.17, 0)
  parts.push(body)

  const leaf = new THREE.PlaneGeometry(0.22, 0.12)
  for (let i = 0; i < 3; i += 1) {
    const l = leaf.clone()
    l.rotateX(-Math.PI / 2.4)
    l.rotateY((i / 3) * Math.PI * 2)
    l.translate(0, 0.3, 0)
    parts.push(l)
  }
  leaf.dispose()

  const merged = mergeGeometries(parts)
  parts.forEach((p) => p.dispose())
  return merged
}

/**
 * 极简几何合并：把若干非索引/索引几何的位置与法线拼成一份。
 * 只处理本文件这几种确定形态，不做通用化。
 */
function mergeGeometries(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  for (const g of geoms) {
    const src = g.index ? g.toNonIndexed() : g
    const pos = src.getAttribute('position') as THREE.BufferAttribute
    const nor = src.getAttribute('normal') as THREE.BufferAttribute | undefined
    for (let i = 0; i < pos.count; i += 1) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i))
      if (nor) normals.push(nor.getX(i), nor.getY(i), nor.getZ(i))
      else normals.push(0, 1, 0)
    }
    if (src !== g) src.dispose()
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  out.computeBoundingSphere()
  return out
}

const FLOWER_COLORS = ['#f4e9c8', '#f0d264', '#c9a6e0', '#efb6a2', '#eef2e5'] as const

interface Spot {
  x: number
  y: number
  z: number
  scale: number
  rot: number
  color: number
}

function collectFlowers(rand: () => number, target: number): Spot[] {
  const spots: Spot[] = []
  const half = TERRAIN_SIZE / 2 - 2
  let guard = 0
  while (spots.length < target && guard < target * 60) {
    guard += 1
    // 簇中心：低频斑块噪声决定「哪里成片开花」
    const cx = (rand() * 2 - 1) * half
    const cz = (rand() * 2 - 1) * half
    const patch = Math.sin(cx * 0.13 + 1.1) * Math.cos(cz * 0.11 - 0.6)
    if (patch < 0.05 + rand() * 0.45) continue
    if (farmMaskAt(cx, cz) > 0.42) continue
    const q = riverQuery(cx, cz)
    if (q.d < 5 || q.shore < 3) continue
    if (sampleSlope(cx, cz) > 0.32) continue
    const cy = sampleHeight(cx, cz)
    if (cy > 8 || cy < -0.6) continue

    const count = 2 + Math.floor(rand() * 5)
    for (let k = 0; k < count && spots.length < target; k += 1) {
      const ang = rand() * Math.PI * 2
      const r = 0.6 + rand() * 3.4
      const x = cx + Math.cos(ang) * r
      const z = cz + Math.sin(ang) * r
      if (Math.abs(x) > half || Math.abs(z) > half) continue
      if (sampleSlope(x, z) > 0.36) continue
      const y = sampleHeight(x, z)
      if (y > 8.5) continue
      spots.push({
        x,
        y,
        z,
        scale: 0.7 + rand() * 0.8,
        rot: rand() * Math.PI * 2,
        color: Math.floor(rand() * FLOWER_COLORS.length),
      })
    }
  }
  return spots
}

function collectBushes(rand: () => number, target: number): Spot[] {
  const spots: Spot[] = []
  const half = TERRAIN_SIZE / 2 - 3
  let guard = 0
  while (spots.length < target && guard < target * 80) {
    guard += 1
    const x = (rand() * 2 - 1) * half
    const z = (rand() * 2 - 1) * half
    const q = riverQuery(x, z)
    if (q.d < 7 || q.shore < 3.5) continue
    if (farmMaskAt(x, z) > 0.55) continue
    if (sampleSlope(x, z) > 0.4) continue
    const y = sampleHeight(x, z)
    if (y > 10) continue
    // 灌木偏好田埂与林缘
    const hedge = farmEdgeDistance(x, z) < 1.2 ? 0.7 : 0.25
    if (rand() > hedge) continue
    spots.push({
      x,
      y,
      z,
      scale: 0.8 + rand() * 0.9,
      rot: rand() * Math.PI * 2,
      color: Math.floor(rand() * 3),
    })
  }
  return spots
}

interface MeadowFloraProps {
  quality?: Quality
}

export default function MeadowFlora({ quality = 'high' }: MeadowFloraProps) {
  const flowerRef = useRef<THREE.InstancedMesh>(null)
  const bushRef = useRef<THREE.InstancedMesh>(null)
  const timeRef = useRef(0)

  const factor = quality === 'low' ? 0.45 : quality === 'medium' ? 0.75 : 1

  const { flowerGeometry, bushGeometry, flowers, bushes } = useMemo(() => {
    const rand = mulberry32(20261202)
    const fGeo = createFlowerGeometry()
    const bGeo = createBushGeometry()
    return {
      flowerGeometry: fGeo,
      bushGeometry: bGeo,
      flowers: collectFlowers(rand, Math.round(FLOWER_TARGET * factor)),
      bushes: collectBushes(rand, Math.round(BUSH_TARGET * factor)),
    }
    // factor 由画质决定，画质变化时重建一次即可
  }, [factor])

  useEffect(() => {
    const dummy = new THREE.Object3D()
    const color = new THREE.Color()

    const flowerMesh = flowerRef.current
    if (flowerMesh) {
      flowers.forEach((s, i) => {
        dummy.position.set(s.x, s.y, s.z)
        dummy.rotation.set(0, s.rot, 0)
        dummy.scale.setScalar(s.scale)
        dummy.updateMatrix()
        flowerMesh.setMatrixAt(i, dummy.matrix)
        flowerMesh.setColorAt(i, color.set(FLOWER_COLORS[s.color]))
      })
      flowerMesh.count = flowers.length
      flowerMesh.instanceMatrix.needsUpdate = true
      if (flowerMesh.instanceColor) flowerMesh.instanceColor.needsUpdate = true
    }

    const bushMesh = bushRef.current
    if (bushMesh) {
      bushes.forEach((s, i) => {
        dummy.position.set(s.x, s.y, s.z)
        dummy.rotation.set(0, s.rot, 0)
        dummy.scale.setScalar(s.scale)
        dummy.updateMatrix()
        bushMesh.setMatrixAt(i, dummy.matrix)
        const green = 0.82 + s.color * 0.06
        bushMesh.setColorAt(i, color.setRGB(0.18 * green, 0.3 * green, 0.14 * green))
      })
      bushMesh.count = bushes.length
      bushMesh.instanceMatrix.needsUpdate = true
      if (bushMesh.instanceColor) bushMesh.instanceColor.needsUpdate = true
    }
  }, [flowers, bushes])

  // 极轻的风动：只做整体朝向微摆，避免给 1500 个实例加顶点 shader 的成本
  useFrame((_, delta) => {
    timeRef.current += Math.min(delta, 0.05)
    const flowerMesh = flowerRef.current
    if (flowerMesh) {
      flowerMesh.rotation.z = Math.sin(timeRef.current * 0.9) * 0.004
    }
  })

  useEffect(
    () => () => {
      flowerGeometry.dispose()
      bushGeometry.dispose()
    },
    [flowerGeometry, bushGeometry],
  )

  return (
    <group>
      <instancedMesh
        ref={flowerRef}
        args={[flowerGeometry, undefined, Math.max(1, flowers.length)]}
        frustumCulled={false}
      >
        <meshStandardMaterial
          vertexColors={false}
          roughness={0.85}
          metalness={0}
          side={THREE.DoubleSide}
        />
      </instancedMesh>
      <instancedMesh
        ref={bushRef}
        args={[bushGeometry, undefined, Math.max(1, bushes.length)]}
        frustumCulled={false}
      >
        <meshStandardMaterial roughness={0.9} metalness={0} flatShading side={THREE.DoubleSide} />
      </instancedMesh>
    </group>
  )
}
