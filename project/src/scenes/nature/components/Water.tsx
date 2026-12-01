import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { NOISE_GLSL } from '../../../engine/shaders/noise'
import { usePlanarReflection } from '../../../engine/fx/usePlanarReflection'
import type { PlanarReflectionUniforms } from '../../../engine/fx/usePlanarReflection'
import type { Quality } from '../../../types/scene'
import { TERRAIN_SIZE, WATER_LEVEL, riverCenter, sampleHeight } from '../terrain'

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
  /** 反射平面的世界 Y（= WATER_LEVEL × 展台缩放 k），用于平面反射 */
  reflectionPlaneY: number
  /** 渲染画质档：low 关闭平面反射 */
  renderQuality: Quality
}

const WATER_VERTEX = /* glsl */ `
attribute float aDepth;
uniform mat4 uReflMatrix;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vNormalW;
varying float vDepth;
varying vec4 vReflCoord;
#include <fog_pars_vertex>

void main() {
  vUv = uv;
  vDepth = aDepth;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vReflCoord = uReflMatrix * world;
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
uniform sampler2D uReflection;
uniform float uReflStrength;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vNormalW;
varying float vDepth;
varying vec4 vReflCoord;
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

  // 水深：几何里把水面拉到恒定高程，岸线处深度趋近 0，
  // 于是颜色/透明度可以按「水有多深」连续过渡，而不是一层塑料膜。
  float depth = clamp(vDepth, 0.0, 3.0);
  float depthT = smoothstep(0.03, 1.15, depth);

  // 菲涅尔：视线越平，反射天空越多，水体越「亮」
  float fres = pow(1.0 - ndv, 5.0);
  float refl = clamp(fres * 0.92 + 0.06, 0.0, 0.95);
  vec3 skyCol = mix(uSkyHorizon, uSkyTop, clamp(reflect(-V, N).y, 0.0, 1.0));
  vec3 body = mix(uShallow, uDeep, depthT * 0.85 + h1 * 0.15);
  vec3 water = mix(body, skyCol, refl * 0.85);

  // R2-N4：平面反射——把真实倒影（天空+云+山）按菲涅尔混进来。
  // 反射纹理是半分辨率 RT，用几何法线的水平分量做一点水面扭曲。
  if (uReflStrength > 0.001) {
    vec2 reflUv = vReflCoord.xy / max(vReflCoord.w, 1e-4);
    reflUv += N.xz * (0.012 + 0.02 * h2);
    reflUv = clamp(reflUv, vec2(0.002), vec2(0.998));
    vec3 reflCol = texture2D(uReflection, reflUv).rgb;
    // 水体本身会吸收一部分反射能量，深水反射更暗
    reflCol *= mix(vec3(0.72, 0.84, 0.92), vec3(0.55, 0.72, 0.80), depthT);
    water = mix(water, reflCol, clamp(refl * 0.9 + depthT * 0.06, 0.0, 0.95) * uReflStrength);
  }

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

  // 浅水透明、深水不透明：岸边自然淡出，地形不会「穿过」水面裸露
  float alpha = clamp(mix(0.18, 0.92, depthT) * uAmount + foam * 0.35 + refl * 0.1, 0.0, 1.0);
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
  reflectionPlaneY,
  renderQuality,
}: WaterProps) {
  const timeRef = useRef(0)
  const half = TERRAIN_SIZE / 2 - 1.2

  const geometry = useMemo(() => {
    const SEGMENTS = 160
    const positions: number[] = []
    const normals: number[] = []
    const uvs: number[] = []
    const depths: number[] = []
    const indices: number[] = []

    for (let i = 0; i <= SEGMENTS; i += 1) {
      const t = i / SEGMENTS
      const x = -half + t * half * 2
      const zc = riverCenter(x)
      // 河宽随位置变化，避免「水管」感
      const width = 6.0 + 2.8 * (0.5 + 0.5 * Math.sin(x * 0.12 + 1.7)) + 1.4 * Math.sin(x * 0.05)
      // 横向 4 个采样点：边缘 → 中心 → 边缘，深度才能连续变化
      const ACROSS = 4
      for (let s = 0; s <= ACROSS; s += 1) {
        const sT = s / ACROSS
        const z = zc + (sT * 2 - 1) * width * 0.5
        const bed = sampleHeight(x, z)
        const depth = Math.max(WATER_LEVEL - bed, 0)
        positions.push(x, WATER_LEVEL, z)
        // 水面本身是水平的，细碎法线扰动交给片元噪声
        normals.push(0, 1, 0)
        uvs.push(t, sT)
        depths.push(depth)
      }
    }

    const ACROSS = 4
    for (let i = 0; i < SEGMENTS; i += 1) {
      for (let s = 0; s < ACROSS; s += 1) {
        const a = i * (ACROSS + 1) + s
        const b = (i + 1) * (ACROSS + 1) + s
        indices.push(a, a + 1, b, a + 1, b + 1, b)
      }
    }

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depths, 1))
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
      // R2-N4 平面反射（由 usePlanarReflection 每帧写入）
      uReflection: { value: null },
      uReflMatrix: { value: new THREE.Matrix4() },
      uReflStrength: { value: 0 },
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

  const waterGroupRef = useRef<THREE.Group>(null)

  usePlanarReflection({
    planeY: reflectionPlaneY,
    quality: renderQuality,
    hide: [waterGroupRef],
    uniforms: uniforms as unknown as PlanarReflectionUniforms,
    maxStrength: 0.9,
  })

  useFrame((_, delta) => {
    timeRef.current += Math.min(delta, 0.1)
    uniforms.uTime.value = timeRef.current
  })

  if (quality === 'off' || amount <= 0) return null

  return <mesh geometry={geometry} material={material} renderOrder={3} />
}
