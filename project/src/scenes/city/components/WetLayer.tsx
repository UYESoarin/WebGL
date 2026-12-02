import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { buildRoadShape, flatShapeToGeometry } from '../roadPlan'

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

  // 与城市路面材质里的 roadPuddle 完全一致，保证两层落在同一块水里
  float puddleMask(vec2 q, float wet) {
    float a = vnoise(q * 0.085 + 3.1);
    float b = vnoise(q * 0.27 + 11.7);
    float c = vnoise(q * 0.62 - 5.3);
    float v = a * 0.55 + b * 0.30 + c * 0.15;
    return smoothstep(0.58 - wet * 0.30, 0.72 - wet * 0.24, v);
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
      float activeCell = step(0.55, h);
      float ring = smoothstep(0.15, 0.85, wave) * (1.0 - smoothstep(0.08, 0.34, dist)) * activeCell;
      grad += normalize(d + 1e-4) * ring;
    }
    return clamp(dot(grad, grad) * 1.6, 0.0, 1.0);
  }

  void main() {
    vec2 world = vWorld.xz;
    float wet = clamp(uWetness, 0.0, 1.0);

    float water = puddleMask(world, wet);

    // 两层涟漪：一层大而慢、一层小而快，叠出水面的细碎闪光
    float r1 = ripple(world * 0.42, uTime);
    float r2 = ripple(world * 0.95 + 7.3, uTime * 1.35);
    float shimmer = 0.30 + 0.85 * r1 + 0.45 * r2;

    // 沿街方向的断续感
    float breakup = mix(0.55, 1.0, vnoise(world * vec2(1.9, 3.4)));

    // 冷暖分色：+x 一侧偏路灯暖橙，另一侧偏楼体冷蓝
    vec3 cool = vec3(0.42, 0.72, 0.95);
    vec3 warm = vec3(1.00, 0.72, 0.42);
    vec3 tint = mix(cool, warm, smoothstep(-8.0, 14.0, world.x));
    // 涟漪中心再偏白一点，制造高光感
    tint = mix(tint, vec3(1.0), clamp(r1 * 0.45, 0.0, 0.45));

    float alpha = water * shimmer * breakup * 0.30 * uIntensity;
    gl_FragColor = vec4(tint * alpha, alpha);
  }
`

const VERTEX = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

export interface WetLayerProps {
  wetness?: number
  intensity?: number
}

export default function WetLayer({ wetness = 0.85, intensity = 1 }: WetLayerProps) {
  const geometry = useMemo(() => flatShapeToGeometry(buildRoadShape()), [])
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

  return <mesh geometry={geometry} material={material} position={[0, 0.035, 0]} renderOrder={2} />
}
