import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Reflector } from 'three/examples/jsm/objects/Reflector.js'
import { buildWetSurfaceGeometry } from '../roadPlan'
import { setReflectionExcludedVisible } from '../reflectionExclusions'
import type { Quality } from '../../../types/scene'

/**
 * 车行道的**真实平面反射**。
 *
 * 前面几版都用环境贴图近似（PMREM 立方体捕获），问题很明确：
 * 那只是「站在路口看到的一张模糊全景」，贴到地面上就是灰蒙蒙一片，
 * 而且位置固定、不随相机变化 —— 根本不像倒影。
 *
 * 这里改用 three 的 `Reflector`：每帧把场景从「以路面为镜面的镜像相机」
 * 渲进一张 RT，再按同一套积水遮罩贴回路面。水洼里映出的是**真实几何**
 * （楼体、霓虹、空中轨道、车灯），相机一动倒影也跟着动。
 *
 * 三个关键处理：
 *   1. 遮罩与路面材质共用同一套噪声参数（本地编排坐标），只在水洼里出倒影；
 *   2. 采样 UV 用噪声轻微扰动 → 倒影晃动，而不是一面死镜子；
 *   3. 低画质档不启用（RT 尺寸按档位调），避免老机器掉帧。
 *
 * 注意：必须**在原材质上改**着色器，不能换材质——
 * `Reflector` 的 `onBeforeRender` 闭包里持有原材质引用，它每帧只会把
 * `textureMatrix` 写进那份材质；一旦替换材质，倒影的投影矩阵就不会更新。
 */

const FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform float uTime;
  uniform float uWetness;
  uniform float uStrength;
  varying vec4 vUv;
  varying vec2 vLocal;
  varying float vSurface;
  varying vec3 vWorldPos;

  float h21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = h21(i);
    float b = h21(i + vec2(1.0, 0.0));
    float c = h21(i + vec2(0.0, 1.0));
    float d = h21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  // 与路面材质 roadPuddle() 完全同参：保证倒影正好落在水洼里
  float puddleMask(vec2 q, float wet) {
    // 与路面材质 roadPuddle() 完全同参：两级噪声 + 中频切碎
    vec2 p = q * 0.075 + vec2(3.1, 1.7);
    float base = vnoise(p) * 0.62 + vnoise(p * 2.35 + 11.0) * 0.38;
    float shard = smoothstep(0.28, 0.62, vnoise(q * 0.17 + vec2(5.3, 9.1)));
    float n = base * mix(1.0, shard, 0.55);
    float spread = mix(1.0, 0.60, vSurface);
    float lo = 0.60 - wet * 0.34 * spread;
    return smoothstep(lo, lo + 0.085, n);
    }

  void main() {
    float wet = clamp(uWetness, 0.0, 1.0);
    float water = puddleMask(vLocal, wet);
    if (water <= 0.002) discard;

    // 涟漪扰动：**低频**噪声缓慢推动投影坐标（约 1.5 米一格）。
    // 高频噪声会让每次采样落到不同 texel，倒影被打散成碎纹（m08733 的根因）。
    vec2 wobble = vec2(
      vnoise(vLocal * 0.65 + uTime * 0.09),
      vnoise(vLocal * 0.55 - uTime * 0.07)
    ) - 0.5;

    // 雨点涟漪：稀疏格子里一圈圈扩散环，**只扰动投影坐标几个 texel**，
    // 不叠颜色层——之前那种「彩色碎斑」是加法水膜层造成的，已移除。
    vec2 rp = vLocal * 0.30;
    vec2 cell = floor(rp);
    float h = h21(cell);
    vec2 ctr = cell + 0.5 + (vec2(h21(cell + 13.3), h21(cell + 7.7)) - 0.5) * 0.7;
    float d = length(rp - ctr);
    float phase = fract(uTime * (0.6 + 0.5 * h) + h);
    float ring = sin(d * 26.0 - phase * 6.2831) * exp(-d * 5.0) * step(0.55, h);
    wobble += vec2(ring, ring) * 0.35;

    vec4 projected = vUv;
    projected.xy += wobble * 0.010 * projected.w;

    // ── C-B：反射模糊分级 ──
    // 水面越"深"（水洼中心）越像镜面 → 采样偏移小、清晰；水洼边缘/湿沥青
    // 越像被水膜糊住 → 偏移大、倒影拉长。同时按屏幕纵向拉长（湿路面倒影
    // 都是竖着拖开的），这是「湿地面」和「镜子」的关键区别。
    float blur = mix(0.0042, 0.0011, water);
    // 雨越大，水面被雨点打得越碎 → 基础模糊随 uWetness 略增
    blur *= 1.0 + 0.35 * wet;
    vec2 stretch = vec2(blur * 0.45, blur * 1.6);

    vec3 refl = texture2DProj(tDiffuse, projected).rgb * 0.36;
    refl += texture2DProj(tDiffuse, projected + vec4(stretch, 0.0, 0.0)).rgb * 0.16;
    refl += texture2DProj(tDiffuse, projected - vec4(stretch, 0.0, 0.0)).rgb * 0.16;
    refl += texture2DProj(tDiffuse, projected + vec4(0.0, stretch.y, 0.0, 0.0)).rgb * 0.16;
    refl += texture2DProj(tDiffuse, projected - vec4(0.0, stretch.y, 0.0, 0.0)).rgb * 0.16;

    // 菲涅尔：掠射角（视线几乎平行地面）反射最强，俯视时最弱——
    // 这是「湿沥青」与「一面镜子」的区别所在。
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float ndv = clamp(abs(viewDir.y), 0.0, 1.0);
    float fresnel = mix(1.0, 0.28, pow(ndv, 0.65));

    // 人行道反射弱一档（铺装面粗糙）
    float strength = uStrength * water * mix(1.0, 0.5, vSurface) * fresnel;
    // 夜景整体偏暗，反射层再提亮一档，否则「有反射但看不见」
    gl_FragColor = vec4(refl * strength * 1.35, strength);
  }
`

const VERTEX = /* glsl */ `
  uniform mat4 textureMatrix;
  attribute float aSurface;
  varying vec4 vUv;
  varying vec2 vLocal;
  varying float vSurface;
  varying vec3 vWorldPos;

  void main() {
    vUv = textureMatrix * vec4(position, 1.0);
    vLocal = position.xz;
    vSurface = aSurface;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorldPos = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

export interface WetReflectionProps {
  wetness?: number
  quality?: Quality
}

export default function WetReflection({ wetness = 0.85, quality = 'high' }: WetReflectionProps) {
  const textureSize = quality === 'low' ? 0 : quality === 'medium' ? 512 : 1024
  const time = useRef(0)

  // 车行道 ∪ 人行道（含 aSurface 标记）
  const geometry = useMemo(() => buildWetSurfaceGeometry(), [])

  const reflector = useMemo(() => {
    if (textureSize === 0) return null
    const instance = new Reflector(geometry, {
      clipBias: 0.003,
      textureWidth: textureSize,
      textureHeight: textureSize,
      color: 0xffffff,
    })

    const mat = instance.material as THREE.ShaderMaterial
    mat.vertexShader = VERTEX
    mat.fragmentShader = FRAGMENT
    mat.uniforms.uTime = { value: 0 }
    mat.uniforms.uWetness = { value: wetness }
    mat.uniforms.uStrength = { value: 0.9 }
    mat.transparent = true
    mat.depthWrite = false
    mat.blending = THREE.AdditiveBlending
    mat.polygonOffset = true
    mat.polygonOffsetFactor = -3
    mat.polygonOffsetUnits = -3
    mat.needsUpdate = true

    // 镜像渲染前先藏掉「贴地面的加法图层」（水膜涟漪、雨丝），
    // 否则它们会被反射进倒影里，变成一片彩色碎点。
    const mirrorPass = instance.onBeforeRender as unknown as (...args: unknown[]) => void
    const wrapped = ((...args: unknown[]) => {
      setReflectionExcludedVisible(false)
      try {
        mirrorPass.apply(instance, args)
      } finally {
        setReflectionExcludedVisible(true)
      }
    }) as unknown as typeof instance.onBeforeRender
    instance.onBeforeRender = wrapped

    instance.renderOrder = 1
    return instance
  }, [geometry, textureSize])

  const material = reflector?.material as THREE.ShaderMaterial | undefined
  if (material) material.uniforms.uWetness.value = wetness

  useFrame((_, delta) => {
    if (!material) return
    time.current += Math.min(delta, 0.1)
    material.uniforms.uTime.value = time.current
  })

  if (!reflector) return null
  // 高度要**高于人行道面**（人行道在 0.05，比车行道高 3cm 做路缘）：
  // 之前放在 0.03，结果人行道那半块几何被压在人行道网格下面，完全看不见。
  return <primitive object={reflector} position={[0, 0.075, 0]} />
}
