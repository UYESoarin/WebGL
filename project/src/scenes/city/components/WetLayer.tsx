import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { buildWetSurfaceGeometry } from '../roadPlan'
import { registerReflectionExcluded } from '../reflectionExclusions'

/**
 * 湿地面「水膜层」：铺在车行道上方的一层加色面。
 *
 * 为什么不只靠材质：路面材质里能做的是「粗糙度/金属度/底色」，
 * 它决定的是反射强度，但**看不出这是一滩水**。重构之前效果好，
 * 是因为当时有一层专门的涟漪反光（`WetReflections` 的 ripple 函数）。
 * 这里把那套涟漪语法重新做成整条路的覆盖层：
 *
 *   · 积水遮罩：三层噪声（与路面材质里的 `roadPuddle` 同参数），
 *     保证「亮的地方正好是材质里变镜面的地方」，不会面亮水暗；
 *   · 雨滴涟漪：两层不同频率的稀疏随机圆环，随时间向外扩散；
 *   · 噪声破碎：让亮斑断续，避免整条路糊成一片光；
 *   · 冷暖分色：按世界 x 分冷（楼体霓虹蓝）暖（路灯橙）两段，模拟楼面映色。
 *
 * 全部在一个 draw call 里，加法混合 + 不写深度 + polygonOffset 防与路面 z-fighting。
 */

const FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uWetness;
  uniform float uIntensity;
  varying vec3 vWorld;
  varying vec2 vLocal;
  varying float vSurface;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  // 必须与城市路面材质里的 roadPuddle **同参数**，否则水洼与反光对不上。
  // 只用两层低频噪声：三层叠加会碎成 1–2 像素的明暗斑，远看就是脏。
  float puddleMask(vec2 q, float wet) {
    // 只要一层超低频噪声：不做多层叠加，水洼就是几块干净的大斑，
    // 也就不存在碎纹理（用户 m08654：先不要噪声，要看到明显的水坑）。
    float v = vnoise(q * 0.09 + 3.1);
    float spread = mix(1.0, 0.60, vSurface);
    // 阈值随 wetness 移动：wet=0 时几乎不出现水洼（低于 0.66 的噪声极少），
    // wet=1 时水洼铺满大半路面。三处（路面材质 / 水膜层 / 反射层）必须同参。
    float lo = 0.66 - wet * 0.24 * spread;
    return smoothstep(lo, lo + 0.18, v);
    }

  // 雨滴落水：每格随机中心/相位/速度的扩散环（沿用重构前的写法）
  float ripple(vec2 p, float t) {
    vec2 grad = vec2(0.0);
    for (int i = 0; i < 2; i++) {
      float fi = float(i);
      vec2 q = p * (1.15 + fi * 0.8) + fi * 11.7;
      vec2 cell = floor(q);
      vec2 f = fract(q) - 0.5;
      vec2 center = vec2(hash21(cell + 2.3), hash21(cell + 7.1)) - 0.5;
      vec2 d = f - center * 0.55;
      float h = hash21(cell + fi * 19.7);
      float phase = h * 6.2831;
      float speed = 1.7 + h * 2.4;
      float dist = length(d);
      float wave = sin(dist * 22.0 - t * speed + phase);
      float activeCell = step(0.86, h);
      float ring = smoothstep(0.25, 0.9, wave) * (1.0 - smoothstep(0.06, 0.30, dist)) * activeCell;
      grad += normalize(d + 1e-4) * ring;
    }
    return clamp(dot(grad, grad) * 1.6, 0.0, 1.0);
  }

  void main() {
    vec2 local = vLocal;
    float wet = clamp(uWetness, 0.0, 1.0);

    float water = puddleMask(local, wet);

    // 人行道衰减：铺装面比沥青干，反光也弱一档
    float surfaceMul = mix(1.0, 0.45, vSurface);

    // 两层涟漪：低密度、细环，只做「水面在动」的暗示
    float r1 = ripple(local * 0.5, uTime);
    float r2 = ripple(local * 1.05 + 7.3, uTime * 1.2);

    // 水面整体的极淡提亮（不再叠逐像素噪声，避免脏）
    float sheen = water * 0.020;

    // 涟漪只提亮环本身，不做大面积染色
    float rings = clamp(r1 * 0.85 + r2 * 0.4, 0.0, 1.0);
    // 硬门控：只有真正积水的地方才允许出涟漪，干路面上一律为 0
    float wetGate = smoothstep(0.12, 0.45, water);
    float ringAlpha = wetGate * rings * 0.12;

    vec3 sheenColor = vec3(0.46, 0.66, 0.86);
    vec3 ringColor = vec3(0.72, 0.88, 1.0);

    vec3 color = sheenColor * sheen + ringColor * ringAlpha;
    float alpha = (sheen + ringAlpha) * surfaceMul;

    gl_FragColor = vec4(color * uIntensity * surfaceMul, alpha * uIntensity);
  }
`

const VERTEX = /* glsl */ `
  attribute float aSurface;
  varying vec3 vWorld;
  varying float vSurface;
  varying vec2 vLocal;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vLocal = position.xz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

export interface WetLayerProps {
  wetness?: number
  intensity?: number
}

export default function WetLayer({ wetness = 0.85, intensity = 1 }: WetLayerProps) {
  // 车行道 ∪ 人行道：人行道同样会积水（用户 m08545）
  const geometry = useMemo(() => buildWetSurfaceGeometry(), [])
  const time = useRef(0)

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uWetness: { value: wetness },
          uIntensity: { value: intensity },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    // 只创建一次，参数通过 uniform 更新
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  material.uniforms.uWetness.value = wetness
  material.uniforms.uIntensity.value = intensity

  useFrame((_, delta) => {
    time.current += Math.min(delta, 0.1)
    material.uniforms.uTime.value = time.current
  })

  const meshRef = useRef<THREE.Mesh>(null)

  // 自身不进倒影：这层是贴在路面上的加法图层，被反射会变成彩色碎点
  useEffect(() => {
    const mesh = meshRef.current
    if (!mesh) return
    return registerReflectionExcluded(mesh)
  }, [])

  return (
    <mesh
      ref={meshRef}
      geometry={geometry}
      material={material}
      position={[0, 0.085, 0]}
      renderOrder={2}
    />
  )
}
