import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { NATURE_STYLE_GLSL } from '../style'
import { TERRAIN_SIZE, mountainWeight, mulberry32, riverDistance, sampleHeight, sampleSlope } from '../terrain'

interface GrassFieldProps {
  active: boolean
  /** 植被密度倍率 0–1.5 */
  density: number
  /** 风动幅度 0–2 */
  windStrength: number
  /** 风速 0–3 */
  windSpeed: number
  /** 雾浓度：与 scene.fog 同值 */
  fogDensity: number
  /** 雾色 */
  fogColor: string
}

const BASE_COUNT = 13000
// 散布半径必须由地形边长推导：写死常量会在「裁到一半范围」后让草长到展台外
const SPREAD = (TERRAIN_SIZE / 2) * 0.99

/**
 * 一片「弯曲且收尖」的草叶，基部在 y=0（便于按高度做风动权重）。
 *
 * 为什么不用矩形面片：矩形草叶在近景里就是一块竖着的板，
 * 没有收尖、没有弯曲，读起来像纸片。这里用 3 段渐窄的条带，
 * 顶部向 +x 方向弯，形成草叶自然的弧线；两片交叉 90° 保证任何角度都有体积。
 */
function createBladeGeometry(): THREE.BufferGeometry {
  const rows = 3
  // 叶形：宽度收到「一眼看不出是板子」的量级（0.09 → 0.006），
  // 高度 0.95 左右——上一版 0.20 宽 / 1.28 高在默认机位下太粗太大。
  // 草更稀疏、单株更大：数量减半，叶片宽度 ×1.45、高度 ×1.2
  // 叶片做成「竖直 + 轻微前倾」：静止时不再各自朝不同方向歪，
  // 摆动完全由统一风向决定（用户：草有的前摆有的后摆）
  const heights = [0, 0.66, 1.14]
  const widths = [0.128, 0.084, 0.012]
  const bends = [0, 0.02, 0.06]

  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  // 单面弯叶 + DoubleSide：随机朝向已经提供体积感，双面省一半三角形
  for (let plane = 0; plane < 1; plane += 1) {
    const base = positions.length / 3
    const alongX = plane === 0
    for (let r = 0; r < rows; r += 1) {
      const y = heights[r]
      const w = widths[r]
      const bend = bends[r]
      if (alongX) {
        positions.push(-w, y, bend, w, y, bend)
      } else {
        positions.push(bend, y, -w, bend, y, w)
      }
      uvs.push(0, r / (rows - 1), 1, r / (rows - 1))
    }
    for (let r = 0; r < rows - 1; r += 1) {
      const a = base + r * 2
      const b = a + 1
      const c = a + 2
      const d = c + 1
      indices.push(a, c, b, b, c, d)
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

/**
 * 草地（instruction/03 §3 风动 Shader 的最小实现）。
 * 顶点位移按「叶片高度」加权：根部几乎不动、叶尖摆幅最大；
 * 相位由实例位置与世界风向点积决定，因此每株草不同步。
 */
export default function GrassField({
  active,
  density,
  windStrength,
  windSpeed,
  fogDensity,
  fogColor,
}: GrassFieldProps) {
  const windUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uWindStrength: { value: windStrength },
      uWindSpeed: { value: windSpeed },
    }),
    [],
  )

  const mesh = useMemo(() => {
    const count = Math.max(0, Math.round(BASE_COUNT * density))
    const geometry = createBladeGeometry()
    // R3.3 统一风格：草叶自己走 nsGrass 四段色阶，颜色由「每株哈希 + 叶片高度 +
    // 朝向太阳」决定；叶尖偏黄绿、根部偏深青。不再用 StandardMaterial + 噪声补丁，
    // 因为那套的观感是「均匀噪点」，与树/石的手绘语言不一致。
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...windUniforms,
        uSunDir: { value: new THREE.Vector3(0.42, 0.78, 0.34).normalize() },
        uSunColor: { value: new THREE.Color('#fff1cf') },
        uSkyColor: { value: new THREE.Color('#bfe0ff') },
        uFogColor: { value: new THREE.Color(fogColor) },
        uFogDensity: { value: fogDensity },
      },
      vertexShader: /* glsl */ `
uniform float uTime;
uniform float uWindStrength;
uniform float uWindSpeed;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vNormalW;
varying float vHash;
varying float vHeight;

float hash12(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec4 world = m * vec4(position, 1.0);
  vec2 instXZ = instanceMatrix[3].xz;
  vHash = hash12(instXZ * 3.7);

  float hNorm = clamp(position.y / 1.14, 0.0, 1.0);
  // 弯曲权重：下半段几乎不动、越靠叶尖摆幅越大（用户：下半减小、顶端增大）
  float windW = pow(smoothstep(0.28, 1.0, hNorm), 1.45);
  // 风向统一：所有草朝同一方向（+x/+z 斜向）摆，相位只差在「谁先动」
  // —— 上一版 x、z 振幅不同且相位随机，读起来像原地乱抖。
  // 周期拉长：系数 1.6 -> 0.55，同样的 windSpeed 下摆动慢约 3 倍
  float phase = dot(instXZ, vec2(0.32, 0.24)) - uTime * uWindSpeed * 0.55;
  // 单向摆动：0 → 1 → 0（用 1-cos），永远不越过静止姿态——
  // 用户要求「只朝一个方向弯，回正时不超过原位」，sin 会让草反方向倒。
  float sway = 0.5 - 0.5 * cos(phase);
  // 风向朝相机（相机在 (−30,13,30)，水平朝向 = normalize(−1,1)）
  vec2 windDir = normalize(vec2(-0.71, 0.71));
  world.xz += windDir * sway * windW * uWindStrength * 0.46;

  vUv = uv;
  vHeight = hNorm;
  vWorld = world.xyz;
  vNormalW = normalize(mat3(m) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`,
      fragmentShader: /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vNormalW;
varying float vHash;
varying float vHeight;
${NATURE_STYLE_GLSL}
void main() {
  // 叶片朝向：双面渲染时翻转法线，让背光面也按「正对自己」计算
  vec3 N = normalize(vNormalW);
  if (!gl_FrontFacing) N = -N;
  vec3 sunDir = normalize(uSunDir);
  float ndl = dot(N, sunDir) * 0.5 + 0.5;

  // 色调：每株哈希决定基础深浅（整片地因此有斑块感），叶尖再提亮
  float base = 0.18 + vHash * 0.52;
  float tip = smoothstep(0.55, 1.0, vHeight) * mix(0.22, 0.42, vHash);
  float tone = clamp(base + tip * 0.9 + ndl * 0.22 - 0.10, 0.0, 1.0);

  vec3 col = nsGrass(tone);

  // 光照：天光给底、太阳给侧；逆光时叶尖透出黄绿（PV 的透射感）
  vec3 V = normalize(cameraPosition - vWorld);
  float through = pow(max(dot(-V, sunDir), 0.0), 2.0) * smoothstep(0.35, 1.0, vHeight);
  vec3 light = uSkyColor * 0.52 + uSunColor * (0.20 + 0.30 * ndl);
  col = col * light + vec3(0.50, 0.80, 0.18) * uSunColor * through * 0.22;

  // 远处融进地面色（避免「一层同样的草铺到天边」）
  float dist = distance(vWorld, cameraPosition);
  float far = smoothstep(24.0, 68.0, dist);
  col = mix(col, vec3(0.10, 0.29, 0.10) * light, far * 0.78);

  float fog = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor, clamp(fog, 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);
}
`,
      side: THREE.DoubleSide,
    })

    const instanced = new THREE.InstancedMesh(geometry, material, Math.max(count, 1))
    instanced.instanceMatrix.setUsage(THREE.StaticDrawUsage)
    instanced.frustumCulled = false

    const rand = mulberry32(1777)
    const dummy = new THREE.Object3D()
    let written = 0

    // 从「单叶均匀撒点」改为「成簇生长」：
    // 先选草丛中心（坡度/离水/斑块掩码决定哪里能长草），
    // 再在簇内 0.3–0.85 半径撒 4–9 片叶。这样从俯视看是草丛与空隙，
    // 而不是一层等距的针状栅栏。
    const maxClusters = Math.ceil(count / 4) + 8
    for (let c = 0; c < maxClusters && written < count; c += 1) {
      const cx = (rand() * 2 - 1) * SPREAD
      const cz = (rand() * 2 - 1) * SPREAD
      if (Math.hypot(cx, cz) > SPREAD) continue
      if (sampleSlope(cx, cz) > 0.42) continue
      // 崖侧不长草：那一片是倒石锥与针叶林下地被
      if (mountainWeight(cx, cz) > 0.18) continue
      // 水面与湿岸不长草
      if (riverDistance(cx, cz) < 1.4) continue
      if (sampleHeight(cx, cz) > 15) continue
      // 不设密度斑块：小尺度切片里要「铺满」，空隙交给草簇之间的自然缝隙

      const blades = 9 + Math.floor(rand() * 7)
      const radius = 0.38 + rand() * 0.72
      const baseScale = 0.9 + rand() * 0.6
      for (let b = 0; b < blades && written < count; b += 1) {
        const ang = rand() * Math.PI * 2
        const rr = Math.sqrt(rand()) * radius
        const x = cx + Math.cos(ang) * rr
        const z = cz + Math.sin(ang) * rr
        const y = sampleHeight(x, z)
        dummy.position.set(x, y - 0.03, z)
        dummy.rotation.set(0, rand() * Math.PI * 2, 0)
        // 单株尺寸差异要明显：高矮差 3 倍以上，才不像一片等高栅栏
        // 层次：主体矮（0.35–0.9），约两成是中高草，极少数是大丛（约 2 倍）
        const tall = rand() < 0.18 ? 1.5 + rand() * 1.1 : 1
        const s = baseScale * (0.35 + Math.pow(rand(), 1.1) * 0.55) * tall
        dummy.scale.set(s, s * (0.85 + rand() * 0.55), s)
        dummy.updateMatrix()
        instanced.setMatrixAt(written, dummy.matrix)
        written += 1
      }
    }
    instanced.count = written
    instanced.instanceMatrix.needsUpdate = true
    return instanced
  }, [density, windUniforms])

  useEffect(() => {
    windUniforms.uWindStrength.value = windStrength
  }, [windUniforms, windStrength])

  useEffect(() => {
    windUniforms.uWindSpeed.value = windSpeed
  }, [windUniforms, windSpeed])

  useEffect(
    () => () => {
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
      mesh.dispose()
    },
    [mesh],
  )

  useFrame((_, delta) => {
    if (!active) return
    windUniforms.uTime.value += Math.min(delta, 0.05)
  })

  return <primitive object={mesh} />
}
