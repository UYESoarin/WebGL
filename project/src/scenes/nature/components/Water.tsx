import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { NOISE_GLSL } from '../../../engine/shaders/noise'
import { usePlanarReflection } from '../../../engine/fx/usePlanarReflection'
import type { PlanarReflectionUniforms } from '../../../engine/fx/usePlanarReflection'
import type { Quality } from '../../../types/scene'
import { RIVER_LENGTH, TERRAIN_SIZE, riverPath, sampleHeight } from '../terrain'

interface WaterProps {
  /** 0 = 关闭（不渲染），>0 为水量系数（影响透明度与反射强度） */
  amount: number
  /** 0..3 波动速度倍率 */
  speed: number
  /** off/basic/full：basic 只有菲涅尔+折射，full 再叠平面反射与波光 */
  quality: 'off' | 'basic' | 'full'
  sunDir: readonly [number, number, number]
  sunColor: string
  skyTop: string
  skyHorizon: string
  /** 反射平面的世界 Y（= WATER_LEVEL × 展台缩放 k），用于平面反射 */
  reflectionPlaneY: number
  /** 菲涅尔指数：越大越「只有掠射角才反射」，1 时整条河都带倒影 */
  fresnelPow: number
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
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform float uFresnelPow;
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
  N.xz += dx * 2.8;
  // 第三层更细的碎波：让掠射角下的高光带碎成不规则的亮点
  float h3 = view_noise(vUv * vec2(96.0, 26.0) - flow * 2.6);
  N.xz += (vec2(h3, h3) - 0.5) * 0.10;
  N = normalize(N);

  vec3 V = normalize(cameraPosition - vWorld);
  float ndv = clamp(dot(N, V), 0.0, 1.0);

  // 水深：几何里把水面拉到恒定高程，岸线处深度趋近 0，
  // 于是颜色/透明度可以按「水有多深」连续过渡，而不是一层塑料膜。
  float depth = clamp(vDepth, 0.0, 3.0);
  float depthT = smoothstep(0.03, 1.15, depth);

  // 菲涅尔：视线越平，反射天空越多，水体越「亮」
  // 菲涅尔用 Schlick 近似，指数取 3（水的物理值约 5，但 5 次方在中低角度几乎是 0，
  // 观感上会变成「只有贴着水面才反射」）。F0 取 0.10：真实水是 0.02，
  // 但这里没有环境探针，抬一点让正视时也能读到水面而不是一块贴纸。
  float F0 = 0.10;
  float fres = F0 + (1.0 - F0) * pow(1.0 - ndv, max(uFresnelPow, 0.05));
  vec3 skyCol = mix(uSkyHorizon, uSkyTop, clamp(reflect(-V, N).y, 0.0, 1.0));
  vec3 body = mix(uShallow, uDeep, depthT * 0.85 + h1 * 0.15);

  // 折射项：水下的地形会透过透明面显示（alpha 混合），这里补的是「穿过水体后
  // 被吸收掉的天空色」——按水深做 Beer–Lambert 式的指数吸收，浅水偏亮、深水偏暗。
  float absorb = exp(-depthT * 2.2);
  vec3 refractCol = mix(body, skyCol * mix(vec3(0.55, 0.72, 0.72), vec3(1.0), absorb), absorb * 0.55 + 0.10);
  // 折射法线扰动：让「透过水面看到的景象」也随波轻微扭动，而不是完全静止
  refractCol *= 1.0 + (h2 - 0.5) * 0.12;

  // 反射/折射之间用平滑权重过渡：掠射角→镜面反射，正视→折射。
  // 用 smoothstep 形状而不是线性，避免在某个角度附近出现「突然变亮/变暗」的突变。
  float reflW = clamp(fres, 0.0, 0.95);
  float reflBlend = smoothstep(0.05, 0.95, reflW);
  vec3 water = mix(refractCol, skyCol, reflBlend * 0.55);

  // R2-N4：平面反射——真实倒影（天空+云+山）按同一套权重混进来。
  // 反射纹理是半分辨率 RT，用几何法线的水平分量做一点水面扭曲。
  if (uReflStrength > 0.001) {
    vec2 reflUv = vReflCoord.xy / max(vReflCoord.w, 1e-4);
    reflUv += N.xz * (0.012 + 0.02 * h2);
    reflUv = clamp(reflUv, vec2(0.002), vec2(0.998));
    vec3 reflCol = texture2D(uReflection, reflUv).rgb;
    // 水体本身会吸收一部分反射能量，深水反射更暗
    reflCol *= mix(vec3(0.72, 0.84, 0.92), vec3(0.55, 0.72, 0.80), depthT);
    water = mix(water, reflCol, reflBlend * uReflStrength);
  }

  // 太阳镜面高光（Blinn-Phong 近似）
  vec3 H = normalize(normalize(uSunDir) + V);
  float spec = pow(max(dot(N, H), 0.0), 120.0);
  water += uSunColor * spec * 1.6;

  // 浅水透明、深水不透明：岸边自然淡出，地形不会「穿过」水面裸露。
  // 泡沫已按反馈移除——它在本尺度下更像「一层白边」，反而破坏水体质感。
  float alpha = clamp(mix(0.20, 0.94, depthT) * uAmount + reflBlend * 0.10, 0.0, 1.0);
  gl_FragColor = vec4(water, alpha);
  #include <fog_fragment>
}
`

/**
 * 河谷水面（instruction/03 §3）。
 *
 * 几何：沿「河心线」节点向两侧扩半个河宽生成条带（跟随弯曲河道），
 *       水面高度取节点的 `waterY`（沿程极缓下降）。整条河 1 draw call。
 * 着色：菲涅尔混合「深水色 ↔ 天空反射色」+ 太阳镜面 + 噪声法线扰动
 *       + 折射项（水深指数吸收）与平滑的反射/折射权重，不依赖反射 RT 也有保底观感。
 *
 * 深化（反射 RT / 折射屏采 / Gerstner 波）见 docs/STATUS.md 的 R2-N4。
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
  fresnelPow,
}: WaterProps) {
  const timeRef = useRef(0)

  const geometry = useMemo(() => {
    // 几何沿「河心线」生成条带：每取一个河心线节点，沿其法线向两侧各扩半个河宽。
    // 这样水面天然跟随弯曲河道（旧版按 x 采样、z=riverCenter(x)，弯道处会被拉直）。
    // 只保留落在展台范围内的河段：河心线两端会伸出地基，水面不能悬到展台外
    const halfExtent = TERRAIN_SIZE / 2 - 1.2
    const path = riverPath().filter(
      (n) => Math.abs(n.x) <= halfExtent && Math.abs(n.z) <= halfExtent,
    )
    const SEGMENTS = Math.max(2, path.length - 1)
    const ACROSS = 4
    const positions: number[] = []
    const normals: number[] = []
    const uvs: number[] = []
    const depths: number[] = []
    const indices: number[] = []

    for (let i = 0; i <= SEGMENTS; i += 1) {
      const idx = Math.round((i / SEGMENTS) * (path.length - 1))
      const node = path[idx]
      // 轻微内缩，避免与河岸面 z-fighting
      const halfWidth = Math.max(1.1, node.width * 0.5 - 0.08)
      for (let sIdx = 0; sIdx <= ACROSS; sIdx += 1) {
        const sT = sIdx / ACROSS
        const offset = (sT * 2 - 1) * halfWidth
        const x = node.x + node.nx * offset
        const z = node.z + node.nz * offset
        const bed = sampleHeight(x, z)
        const depth = Math.max(node.waterY - bed, 0)
        positions.push(x, node.waterY, z)
        // 水面本身是平的，细碎法线扰动交给片元噪声
        normals.push(0, 1, 0)
        uvs.push(node.t / RIVER_LENGTH, sT)
        depths.push(depth)
      }
    }

    for (let i = 0; i < SEGMENTS; i += 1) {
      for (let sIdx = 0; sIdx < ACROSS; sIdx += 1) {
        const a = i * (ACROSS + 1) + sIdx
        const b = (i + 1) * (ACROSS + 1) + sIdx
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
  }, [])

  useEffect(() => () => geometry.dispose(), [geometry])

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uSpeed: { value: speed },
      uAmount: { value: amount },
      uSunDir: { value: new THREE.Vector3(...sunDir).normalize() },
      uSunColor: { value: new THREE.Color(sunColor) },
      uSkyTop: { value: new THREE.Color(skyTop) },
      uSkyHorizon: { value: new THREE.Color(skyHorizon) },
      uDeep: { value: new THREE.Color('#123c46') },
      uShallow: { value: new THREE.Color('#2f7b73') },
      uFresnelPow: { value: fresnelPow },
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
  uniforms.uFresnelPow.value = fresnelPow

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

  const waterRef = useRef<THREE.Mesh>(null)

  usePlanarReflection({
    planeY: reflectionPlaneY,
    quality: renderQuality,
    // 必须真的把 ref 挂到水面网格上：否则反射 pass 时水面仍在渲染，
    // 它一边采样反射 RT 一边被渲染进该 RT —— 形成反馈环（GL_INVALID_OPERATION）。
    hide: [waterRef as unknown as React.RefObject<THREE.Object3D | null>],
    uniforms: uniforms as unknown as PlanarReflectionUniforms,
    maxStrength: 0.9,
  })

  useFrame((_, delta) => {
    timeRef.current += Math.min(delta, 0.1)
    uniforms.uTime.value = timeRef.current
  })

  if (quality === 'off' || amount <= 0) return null

  return <mesh ref={waterRef} geometry={geometry} material={material} renderOrder={3} />
}
