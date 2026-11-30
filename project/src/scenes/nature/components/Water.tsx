import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { NOISE_GLSL } from '../../../engine/shaders/noise'
import { TERRAIN_SIZE, riverCenter, sampleHeight } from '../terrain'

interface WaterProps {
  /** 0 = 关闭（不渲染），>0 为水量系数（影响透明度与泡沫） */
  amount: number
  /** 0..3 波动速度倍率 */
  speed: number
  /** 0/1：basic 只做菲涅尔；full 再叠加泡沫与波光 */
  quality: 'off' | 'basic' | 'full'
  sunDir: readonly [number, number, number]
  sunColor: string
  skyTop: string
  skyHorizon: string
}

const WATER_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vNormalW;
#include <fog_pars_vertex>

void main() {
  vUv = uv;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

const WATER_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uSpeed;
uniform float uAmount;
uniform float uFoam;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uDeep;
uniform vec3 uShallow;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vNormalW;
#include <fog_pars_fragment>
${NOISE_GLSL}

void main() {
  // 两层不同速度/尺度的噪声当作水面法线扰动
  vec2 flow = vec2(uTime * uSpeed * 0.052, uTime * uSpeed * 0.021);
  float h1 = view_fbm(vUv * vec2(26.0, 7.0) + flow, 3);
  float h2 = view_fbm(vUv * vec2(48.0, 13.0) - flow * 1.7, 3);

  vec2 dx = vec2(0.0);
  dx.x += view_noise(vUv * vec2(26.0, 7.0) + flow + vec2(0.06, 0.0)) - h1;
  dx.y += view_noise(vUv * vec2(48.0, 13.0) - flow * 1.7 + vec2(0.06, 0.0)) - h2;

  vec3 N = normalize(vNormalW);
  N.xz += dx * 2.2;
  N = normalize(N);

  vec3 V = normalize(cameraPosition - vWorld);
  float ndv = clamp(dot(N, V), 0.0, 1.0);

  // 菲涅尔：视线越平，反射天空越多，水体越「亮」
  float fres = pow(1.0 - ndv, 5.0);
  float refl = clamp(fres * 0.92 + 0.06, 0.0, 0.95);
  vec3 skyCol = mix(uSkyHorizon, uSkyTop, clamp(reflect(-V, N).y, 0.0, 1.0));
  vec3 water = mix(mix(uDeep, uShallow, 0.25 + 0.45 * h1), skyCol, refl);

  // 太阳镜面高光（Blinn-Phong 近似）
  vec3 H = normalize(normalize(uSunDir) + V);
  float spec = pow(max(dot(N, H), 0.0), 120.0);
  water += uSunColor * spec * 1.6;

  // 岸线泡沫：uv.y 接近 0/1 处 + 噪声阈值
  float edge = smoothstep(0.34, 0.5, abs(vUv.y - 0.5) * 2.0);
  float foamNoise = view_fbm(vUv * vec2(30.0, 9.0) + flow * 1.9, 3);
  float foam = edge * smoothstep(0.42, 0.62, foamNoise) * uFoam * smoothstep(0.2, 0.6, abs(h1 - 0.5) * 2.0);

  // 波峰碎沫
  float crest = smoothstep(0.62, 0.86, h2) * uFoam * 0.5;

  water = mix(water, vec3(0.92, 0.96, 0.98), clamp(foam + crest, 0.0, 0.85));

  float alpha = clamp(mix(0.82, 0.97, refl) * uAmount + foam * 0.35, 0.0, 1.0);
  gl_FragColor = vec4(water, alpha);
  #include <fog_fragment>
}
`

/**
 * 河谷水面（instruction/03 §3）。
 *
 * 几何：沿 `riverCenter(x)` 采样 160 段生成条带，左右各半宽（随 x 有粗细变化），
 *       顶点高度贴合地形（`sampleHeight`）+ 2cm，法线用地形有限差分，整条河 1 draw call。
 * 着色：菲涅尔混合「深水色 ↔ 天空反射色」+ 太阳镜面 + 噪声法线扰动
 *       + 岸线泡沫（uv 边缘 × 噪声阈值），不依赖反射 RT，低画质也能保底。
 *
 * 深化（反射 RT / 折射屏采 / Gerstner 波）见 docs/ROADMAP.md 的 R2-N4。
 */
export default function Water({
  amount,
  speed,
  quality,
  sunDir,
  sunColor,
  skyTop,
  skyHorizon,
}: WaterProps) {
  const timeRef = useRef(0)
  const half = TERRAIN_SIZE / 2 - 1.2

  const geometry = useMemo(() => {
    const SEGMENTS = 160
    const positions: number[] = []
    const normals: number[] = []
    const uvs: number[] = []
    const indices: number[] = []

    for (let i = 0; i <= SEGMENTS; i += 1) {
      const t = i / SEGMENTS
      const x = -half + t * half * 2
      const zc = riverCenter(x)
      // 河宽随位置变化，避免「水管」感
      const width = 4.6 + 2.4 * (0.5 + 0.5 * Math.sin(x * 0.12 + 1.7)) + 1.2 * Math.sin(x * 0.05)
      for (let s = 0; s < 2; s += 1) {
        const z = zc + (s === 0 ? -1 : 1) * width * 0.5
        const y = sampleHeight(x, z) + 0.04
        positions.push(x, y, z)
        // 用地形有限差分求该点法线，水面才会「顺着谷底」倾斜
        const eps = 0.6
        const nx = sampleHeight(x + eps, z) - sampleHeight(x - eps, z)
        const nz = sampleHeight(x, z + eps) - sampleHeight(x, z - eps)
        normals.push(-nx, 2 * eps, -nz)
        uvs.push(t, s)
      }
    }

    for (let i = 0; i < SEGMENTS; i += 1) {
      const a = i * 2
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geo.setIndex(indices)
    geo.normalizeNormals()
    return geo
  }, [half])

  useEffect(() => () => geometry.dispose(), [geometry])

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uSpeed: { value: speed },
      uAmount: { value: amount },
      uFoam: { value: quality === 'full' ? 1 : 0 },
      uSunDir: { value: new THREE.Vector3(...sunDir).normalize() },
      uSunColor: { value: new THREE.Color(sunColor) },
      uSkyTop: { value: new THREE.Color(skyTop) },
      uSkyHorizon: { value: new THREE.Color(skyHorizon) },
      uDeep: { value: new THREE.Color('#123c46') },
      uShallow: { value: new THREE.Color('#2f7b73') },
      // fog: true 时 three 会调用 refreshFogUniforms 写入这四个 uniform，
      // 自定义 ShaderMaterial 必须自己提供（内置材质由 UniformsLib.fog 提供）。
      fogColor: { value: new THREE.Color('#c9dce8') },
      fogDensity: { value: 0.0 },
      fogNear: { value: 1 },
      fogFar: { value: 2000 },
    }),
    // 时间/速度之外的颜色在预设切换时重建
    [sunDir, sunColor, skyTop, skyHorizon],
  )

  uniforms.uSpeed.value = speed
  uniforms.uAmount.value = amount
  uniforms.uFoam.value = quality === 'full' ? 1 : 0

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader: WATER_VERTEX,
        fragmentShader: WATER_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        // 大气透视：水面是自然场景里最长的一条面，必须与地形一起被雾衰减，
        // 否则远处河面会比两岸更「清晰」，一眼看出是叠上去的。
        fog: true,
      }),
    [uniforms],
  )

  useFrame((_, delta) => {
    timeRef.current += Math.min(delta, 0.1)
    uniforms.uTime.value = timeRef.current
  })

  if (quality === 'off' || amount <= 0) return null

  return <mesh geometry={geometry} material={material} renderOrder={3} />
}
