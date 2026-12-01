import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import {
  FISH_PROFILES,
  createFishGeometry,
  distributeFishCount,
  type FishVariantId,
} from '../assets/placeholderFish'

export type FishMode = 'boids' | 'orbit' | 'wave'

interface FishSchoolProps {
  active: boolean
  /** 鱼数量（三个变体的实例总数） */
  count: number
  /** 游动速度倍率 */
  speed: number
  /** 运动模式 */
  mode: FishMode
}

interface FishSeed {
  phase: number
  radius: number
  height: number
  scale: number
  jitter: number
}

/** 确定性伪随机（按序号哈希），保证同一 count 下鱼群分布稳定 */
function seedFor(index: number): FishSeed {
  const h = Math.sin(index * 12.9898 + 78.233) * 43758.5453
  const r = (n: number) => {
    const v = Math.sin(h * (n + 1)) * 10000
    return v - Math.floor(v)
  }
  return {
    phase: r(1) * Math.PI * 2,
    radius: 5.5 + r(2) * 9.0,
    height: (r(3) - 0.5) * 5.0,
    scale: 0.85 + r(4) * 0.35,
    jitter: r(5),
  }
}

const FORWARD = new THREE.Vector3(0, 0, 1)
/**
 * 体型放大系数（作者尺度）：展台边长 55，单条鱼 1 单位只有 1.8% 宽度，远看是碎屑。
 * 目标比例：个体长度 ≈ 场景宽度的 1/8（用户反馈「场景尺寸与个体比例 1:8」），即 55/8 ≈ 6.9，取 6.2。
 */
const FISH_SIZE = 6.2
/** 波浪模式沿 X 推进的总跨度（缩小到 26，让鱼群集中在中心区域） */
const WAVE_SPAN = 40
const VARIANT_ORDER: FishVariantId[] = ['slim', 'minnow', 'deep']

/** 时刻 t 时第 i 条鱼的位置（纯函数，便于求导得到朝向） */
function positionAt(
  seed: FishSeed,
  t: number,
  speed: number,
  mode: FishMode,
  out: THREE.Vector3,
): THREE.Vector3 {
  if (mode === 'orbit') {
    // 沿礁体环绕：半径/高度带一点个体差异，形成松散队形而不是一条线
    const angular = 0.19 * speed * (0.8 + seed.jitter * 0.5)
    const theta = seed.phase + t * angular
    out.set(
      Math.cos(theta) * seed.radius,
      -0.6 + seed.height * 0.7 + Math.sin(t * 0.8 + seed.phase * 2) * 1.1,
      Math.sin(theta) * seed.radius,
    )
    return out
  }

  // wave：沿 +X 推进，y 起伏 + z 侧向摆动
  const travel = seed.phase * WAVE_SPAN + t * speed * 3.4
  const x = ((travel % WAVE_SPAN) + WAVE_SPAN) % WAVE_SPAN - WAVE_SPAN / 2
  out.set(
    x,
    -0.8 + Math.sin(x * 0.35 + t * 1.15 + seed.phase) * 0.9 + seed.height * 0.5,
    -4 + Math.sin(seed.phase * 5.1) * 9 + Math.cos(t * 0.5 + seed.phase) * 1.6,
  )
  return out
}

/**
 * 鱼群（InstancedMesh + CPU 运动）。
 *
 * V1-U 改动：把原先「单个 Octahedron 压扁」换成 3 种占位鱼体
 * （细长 / 小型 / 宽体焦点鱼），各自一个 InstancedMesh，共 3 draw call。
 * 几何见 `assets/placeholderFish.ts`（头 +Z、尾 −Z，尾摆依赖 −z）。
 * 运动仍为确定性 orbit/wave；Boids 分桶算法保持不变（见 Scene 里的模式开关）。
 */
export default function FishSchool({ active, count, speed, mode }: FishSchoolProps) {
  const seeds = useMemo(
    () => Array.from({ length: Math.max(count, 1) }, (_, i) => seedFor(i)),
    [count],
  )
  const fishTimeRef = useRef<{ value: number } | null>(null)

  const distribution = useMemo(() => distributeFishCount(count), [count])

  const material = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.42,
      metalness: 0.12,
      side: THREE.DoubleSide,
      flatShading: true,
    })
    // 尾摆：GLSL ES 1.0 拿不到 gl_InstanceID，用实例矩阵平移量推「每鱼不同」的相位。
    // 摆幅随 −z（尾柄→尾鳍）增大，头部保持稳定。
    const timeUniform = { value: 0 }
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uFishTime = timeUniform
      shader.vertexShader =
        /* glsl */ `uniform float uFishTime;
` + shader.vertexShader.replace(
          '#include <begin_vertex>',
          /* glsl */ `#include <begin_vertex>
  float fishPhase = (instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 0.9) + uFishTime * 6.0;
  float fishTail = pow(clamp(-position.z / 0.5, 0.0, 1.0), 1.3);
  transformed.x += sin(fishPhase) * fishTail * 0.05;
  transformed.y += cos(fishPhase * 0.7) * fishTail * 0.012;`,
        )
    }
    mat.customProgramCacheKey = () => 'view-fish-sway-2'
    fishTimeRef.current = timeUniform
    return mat
  }, [])

  const geometries = useMemo(
    () =>
      ({
        slim: createFishGeometry('slim'),
        deep: createFishGeometry('deep'),
        minnow: createFishGeometry('minnow'),
      }) as Record<FishVariantId, THREE.BufferGeometry>,
    [],
  )

  const meshes = useMemo(() => {
    const map = {} as Record<FishVariantId, THREE.InstancedMesh>
    for (const variant of VARIANT_ORDER) {
      const capacity = Math.max(distribution[variant], 1)
      const instanced = new THREE.InstancedMesh(geometries[variant], material, capacity)
      instanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      instanced.frustumCulled = false
      instanced.count = 0
      map[variant] = instanced
    }
    return map
  }, [distribution, geometries, material])

  useEffect(
    () => () => {
      for (const variant of VARIANT_ORDER) {
        meshes[variant].dispose()
        geometries[variant].dispose()
      }
      material.dispose()
    },
    [meshes, geometries, material],
  )

  // 每个实例的「变体 + 颜色 + 缩放」只在 count 变化时算一次
  const instanceData = useMemo(() => {
    const list: { variant: FishVariantId; color: THREE.Color; scale: number }[] = []
    const color = new THREE.Color()
    for (let i = 0; i < Math.max(count, 1); i += 1) {
      // 用稳定哈希决定变体，保证同一序号始终同一种鱼
      const h = Math.abs(Math.sin(i * 91.7 + 3.1) * 10000) % 1
      let variant: FishVariantId = 'slim'
      const cumSlim = distribution.slim / Math.max(count, 1)
      const cumMinnow = (distribution.slim + distribution.minnow) / Math.max(count, 1)
      if (h > cumMinnow) variant = 'deep'
      else if (h > cumSlim) variant = 'minnow'

      const profile = FISH_PROFILES[variant]
      color.set(profile.color)
      // 同类鱼也有轻微色差与大小差，避免「复制粘贴」感
      color.offsetHSL((h - 0.5) * 0.03, (h - 0.5) * 0.06, (h - 0.5) * 0.05)
      const focus = i === 0 && variant === 'deep' ? 1.45 : 1
      list.push({ variant, color: color.clone(), scale: profile.scale * focus })
    }
    return list
  }, [count, distribution])

  // 按变体分桶并写静态属性（颜色/缩放基准）
  useEffect(() => {
    const counters = { slim: 0, minnow: 0, deep: 0 } as Record<FishVariantId, number>
    for (let i = 0; i < instanceData.length; i += 1) {
      const { variant, color } = instanceData[i]
      const mesh = meshes[variant]
      const index = counters[variant]
      mesh.setColorAt(index, color)
      counters[variant] += 1
    }
    for (const variant of VARIANT_ORDER) {
      const mesh = meshes[variant]
      mesh.count = counters[variant]
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
  }, [instanceData, meshes])

  const tmp = useMemo(
    () => ({
      dummy: new THREE.Object3D(),
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      c: new THREE.Vector3(),
      dir: new THREE.Vector3(),
      dir2: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      roll: new THREE.Quaternion(),
      up: new THREE.Vector3(0, 1, 0),
    }),
    [],
  )

  useFrame((state) => {
    if (!active || count === 0) return
    const t = state.clock.elapsedTime
    if (fishTimeRef.current) fishTimeRef.current.value = t

    const counters = { slim: 0, minnow: 0, deep: 0 } as Record<FishVariantId, number>

    for (let i = 0; i < count; i += 1) {
      const data = instanceData[i]
      const seed = seeds[i]
      positionAt(seed, t, speed, mode, tmp.a)
      positionAt(seed, t + 0.08, speed, mode, tmp.b)
      tmp.dir.copy(tmp.b).sub(tmp.a).normalize()
      tmp.quat.setFromUnitVectors(FORWARD, tmp.dir)

      // 转弯侧倾：比较两个时刻的方向，绕前向轴滚一点，转弯时更像鱼而不是贴片
      positionAt(seed, t + 0.35, speed, mode, tmp.c)
      tmp.dir2.copy(tmp.c).sub(tmp.b).normalize()
      const turn = Math.atan2(
        tmp.dir.x * tmp.dir2.z - tmp.dir.z * tmp.dir2.x,
        tmp.dir.x * tmp.dir2.x + tmp.dir.z * tmp.dir2.z,
      )
      const rollAngle = THREE.MathUtils.clamp(-turn * 2.2, -0.5, 0.5)
      tmp.roll.setFromAxisAngle(FORWARD, rollAngle)
      tmp.quat.multiply(tmp.roll)

      const mesh = meshes[data.variant]
      const index = counters[data.variant]
      tmp.dummy.position.copy(tmp.a)
      tmp.dummy.quaternion.copy(tmp.quat)
      tmp.dummy.scale.setScalar(data.scale * seed.scale * FISH_SIZE)
      tmp.dummy.updateMatrix()
      mesh.setMatrixAt(index, tmp.dummy.matrix)
      counters[data.variant] += 1
    }

    for (const variant of VARIANT_ORDER) {
      const mesh = meshes[variant]
      mesh.instanceMatrix.needsUpdate = true
    }
  })

  if (count === 0) return null
  return (
    <group>
      {VARIANT_ORDER.map((variant) => (
        <primitive key={variant} object={meshes[variant]} />
      ))}
    </group>
  )
}
