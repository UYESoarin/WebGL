import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import {
  FISH_PROFILES,
  createFishGeometry,
  distributeFishCount,
  type FishVariantId,
} from '../assets/placeholderFish'
import { FishFlock } from '../fishSchooling'

export type FishMode = 'school' | 'orbit' | 'wave'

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
function seedFor(index: number, count: number): FishSeed {
  const h = Math.sin(index * 12.9898 + 78.233) * 43758.5453
  const r = (n: number) => {
    const v = Math.sin(h * (n + 1)) * 10000
    return v - Math.floor(v)
  }
  // 分层分布（stratified）而不是纯随机：极角用黄金角保证不扎堆，
  // 半径按序号分层，避免「全挤在中心」或「互相重叠」。
  const goldenAngle = Math.PI * (3 - Math.sqrt(5))
  const t = (index + 0.5) / Math.max(count, 1)
  return {
    phase: (index * goldenAngle) % (Math.PI * 2) + r(1) * 0.35,
    radius: 4.2 + Math.sqrt(t) * 8.6 + (r(2) - 0.5) * 1.2,
    height: (r(3) - 0.5) * 3.0,
    scale: 0.9 + r(4) * 0.2,
    jitter: r(5),
  }
}

const FORWARD = new THREE.Vector3(0, 0, 1)
/**
 * 体型放大系数（作者尺度）：展台边长 55。
 * 用户反馈「鱼的模型有些偏大」→ 从 2.8 降到 1.5：细长鱼体长约 1.5 单位（2.7% 场景宽），
 * 靠 44 条的数量形成群体，而不是靠单条的体量。
 */
const FISH_SIZE = 1.5
/**
 * 波浪模式的推进跨度（作者尺度）。海床边长 SEABED_SIZE=55，半宽 27.5。
 * 用户 m09517「wave 状态下鱼群没有横跨场景」→ 从 34（±17，只占中间 62%）
 * 提到 52（±26）：鱼汛从展台一侧扫到另一侧，回绕点仍落在海床边界内 1.5 单位，
 * 所以是「到边上就掉头」，不会凭空出现。
 */
const WAVE_SPAN = 52
/** 波浪模式侧向车道半宽：太窄会变成一条线，6.5 才是「一队有宽度的鱼汛」 */
const WAVE_LANE_HALF = 6.5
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
    // 沿礁体环绕：整体抬高到中上层水体（用户反馈「鱼群调高高度」），
    // 个体高度差保留一点，避免排成一条线。
    const angular = 0.19 * speed * (0.8 + seed.jitter * 0.5)
    const theta = seed.phase + t * angular
    out.set(
      Math.cos(theta) * seed.radius,
      2.2 + seed.height * 1.1 + Math.sin(t * 0.8 + seed.phase * 2) * 1.3,
      Math.sin(theta) * seed.radius,
    )
    return out
  }

  // wave：沿 +X 推进的「鱼汛队列」——横跨整幅场景、侧向有一定宽度。
  // 回绕点落在 ±WAVE_SPAN/2 = ±26（< 海床半宽 27.5），到边即掉头。
  const travel = seed.phase * WAVE_SPAN + t * speed * 4.0
  const x = ((travel % WAVE_SPAN) + WAVE_SPAN) % WAVE_SPAN - WAVE_SPAN / 2
  out.set(
    x,
    2.6 + Math.sin(x * 0.30 + t * 1.15 + seed.phase) * 1.15 + seed.height * 0.55,
    Math.sin(seed.phase * 5.1) * WAVE_LANE_HALF + Math.cos(t * 0.5 + seed.phase) * 0.8,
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
    () => Array.from({ length: Math.max(count, 1) }, (_, i) => seedFor(i, count)),
    [count],
  )
  const fishTimeRef = useRef<{ value: number } | null>(null)

  // Boids 模式的状态：位置/速度在 FishFlock 里，上一帧朝向放在这里
  // （FishFlock 内部会在 step 里覆盖方向缓存，所以转弯检测用独立的数组）。
  const flockRef = useRef<FishFlock | null>(null)
  const lastDirectionRef = useRef(new Float32Array(Math.max(count, 1) * 3))

  useEffect(() => {
    let seedState = 0x9e3779b9
    const random = () => {
      // 简单 LCG：只要可重复即可（同一 count 下每次进入是同一群鱼）
      seedState = (seedState * 1664525 + 1013904223) >>> 0
      return seedState / 4294967296
    }
    flockRef.current = new FishFlock(Math.max(count, 1), random)
    lastDirectionRef.current = new Float32Array(Math.max(count, 1) * 3)
  }, [count])

  const distribution = useMemo(() => distributeFishCount(count), [count])

  const material = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      // 参照图里的鱼是「银白、发亮」的：高金属度只有一点点，主要靠低粗糙度
      // 让水面上方的天光在背脊上拉出高光；再加一点自发光避免背光面糊成深灰。
      color: '#eef6fb',
      roughness: 0.3,
      metalness: 0.28,
      emissive: new THREE.Color('#8fc6dd'),
      emissiveIntensity: 0.18,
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

  // 每个实例的「变体 + 颜色 + 缩放」只在 count 变化时算一次。
  // 变体名额**按分配表精确发放**（原来用哈希独立判定，会出现某个变体超出
  // 预分配容量 → setColorAt 越界被丢弃，导致「面板 12 条、画面只有 6 条」）。
  const instanceData = useMemo(() => {
    const list: { variant: FishVariantId; color: THREE.Color; scale: number }[] = []
    const color = new THREE.Color()
    const order: FishVariantId[] = []
    for (const variant of VARIANT_ORDER) {
      for (let i = 0; i < distribution[variant]; i += 1) order.push(variant)
    }
    // 确定性洗牌：同一 count 下每次进入都一致，但相邻序号不全是同一种鱼
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.abs(Math.sin(i * 91.7 + 3.1) * 10000) % (i + 1))
      const tmp = order[i]
      order[i] = order[j]
      order[j] = tmp
    }
    for (let i = 0; i < order.length; i += 1) {
      const variant = order[i]
      const profile = FISH_PROFILES[variant]
      const h = Math.abs(Math.sin(i * 37.3 + 11.7) * 10000) % 1
      color.set(profile.color)
      // 同类鱼也有轻微色差与大小差，避免「复制粘贴」感
      color.offsetHSL((h - 0.5) * 0.03, (h - 0.5) * 0.06, (h - 0.5) * 0.05)
      const focus = i === 0 && variant === 'deep' ? 1.35 : 1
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

  useFrame((state, delta) => {
    if (!active || count === 0) return
    const t = state.clock.elapsedTime
    if (fishTimeRef.current) fishTimeRef.current.value = t

    const counters = { slim: 0, minnow: 0, deep: 0 } as Record<FishVariantId, number>

    // Boids 模式：先推进模拟，再按速度取向
    const flock = flockRef.current
    if (mode === 'school' && flock) {
      // 巡游点：一个缓慢移动的椭圆，鱼群跟着它在展台里绕
      const cruise = t * 0.11 * Math.max(speed, 0.2)
      const target = {
        x: Math.cos(cruise) * 7.6,
        y: 4.6 + Math.sin(t * 0.23) * 1.15,
        z: Math.sin(cruise) * 6.2,
      }
      flock.step(Math.min(delta, 0.05), target, t, speed, {
        radius: 17.5,
        floor: 1.9,
        ceiling: 9.2,
      })
    }

    for (let i = 0; i < count; i += 1) {
      const data = instanceData[i]
      const seed = seeds[i]
      let turn: number

      if (mode === 'school' && flock) {
        const i3 = i * 3
        tmp.a.set(flock.positions[i3], flock.positions[i3 + 1], flock.positions[i3 + 2])
        tmp.dir.set(flock.velocities[i3], flock.velocities[i3 + 1], flock.velocities[i3 + 2]).normalize()
        // 与上一帧朝向的夹角 → 侧倾角（不用模拟内部的 previousDirections，避免被覆盖）
        const last = lastDirectionRef.current
        turn = Math.atan2(
          last[i3] * tmp.dir.z - last[i3 + 2] * tmp.dir.x,
          last[i3] * tmp.dir.x + last[i3 + 2] * tmp.dir.z,
        )
        last[i3] = tmp.dir.x
        last[i3 + 1] = tmp.dir.y
        last[i3 + 2] = tmp.dir.z
      } else {
        positionAt(seed, t, speed, mode, tmp.a)
        positionAt(seed, t + 0.08, speed, mode, tmp.b)
        tmp.dir.copy(tmp.b).sub(tmp.a).normalize()

        // 转弯侧倾：比较两个时刻的方向，绕前向轴滚一点，转弯时更像鱼而不是贴片
        positionAt(seed, t + 0.35, speed, mode, tmp.c)
        tmp.dir2.copy(tmp.c).sub(tmp.b).normalize()
        turn = Math.atan2(
          tmp.dir.x * tmp.dir2.z - tmp.dir.z * tmp.dir2.x,
          tmp.dir.x * tmp.dir2.x + tmp.dir.z * tmp.dir2.z,
        )
      }

      // 鱼体朝速度方向；再绕前向轴滚一个侧倾角
      tmp.quat.setFromUnitVectors(FORWARD, tmp.dir)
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
