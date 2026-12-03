import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { CITY_HALF, CROSSWALK_DEPTH, CROSSWALK_STRIPES, CROSSWALK_X, ROAD_INNER } from '../roadPlan'

/**
 * 全息斑马线（用户 m08248：「放大斑马线，换为全息版本」）。
 *
 * 不再用一排实体白条，而是一整块发光面 + 片元里画条纹：
 *   · 条纹数量 `CROSSWALK_STRIPES`、单条宽度由 `uv.y` 的频率决定，
 *     因为整块面比原来「7 条 0.5 宽的白条」宽 1.6 倍，所以观感上明显更大；
 *   · 加法混合 + 不写深度：湿路面上像一块投上去的光；
 *   · 一道扫描光沿斑马线横向流过（uTime），再叠低频呼吸，避免死板。
 */

const CROSSWALK_SPAN = CITY_HALF - ROAD_INNER - 0.2
const CROSSWALK_CENTER_Z = (ROAD_INNER + CITY_HALF) / 2

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uStripeCount;
  uniform float uIntensity;
  varying vec2 vUv;

  void main() {
    // uv.x = 斑马线进深方向（0..1），uv.y = 沿路宽方向（0..1）
    float s = fract(vUv.y * uStripeCount);
    float stripe = smoothstep(0.0, 0.05, s) * (1.0 - smoothstep(0.34, 0.42, s));

    // 进深方向两端淡出，避免出现硬边方框
    float edge = smoothstep(0.0, 0.10, vUv.x) * (1.0 - smoothstep(0.90, 1.0, vUv.x));
    // 沿路宽方向的端头也淡出
    edge *= smoothstep(0.0, 0.04, vUv.y) * (1.0 - smoothstep(0.96, 1.0, vUv.y));

    // 扫描光：一条亮带自内向外流过
    float scan = smoothstep(0.72, 1.0, fract(vUv.x * 0.9 - uTime * 0.32));
    float breathe = 0.86 + 0.14 * sin(uTime * 2.2);

    float alpha = (stripe * 0.78 + scan * 0.45) * edge * breathe;
    // 大面积加法面同样要算总亮度：1.0 + 1.8*scan 峰值 2.8 会直接越过
    // Bloom 阈值（1.7）把整条斑马线泛成白。压到 1.25 以内。
    float gain = min((1.0 + scan * 1.8) * (0.75 + stripe * 0.45), 1.25);
    vec3 col = uColor * gain * uIntensity;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
  }
`

export interface HoloCrosswalkProps {
  intensity?: number
}

export default function HoloCrosswalk({ intensity = 1 }: HoloCrosswalkProps) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color('#7fd8ec') },
          uStripeCount: { value: CROSSWALK_STRIPES },
          uIntensity: { value: 0.9 },
        },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    [],
  )

  useFrame((state) => {
    material.uniforms.uTime.value = state.clock.elapsedTime
    material.uniforms.uIntensity.value = 0.85 + intensity * 0.4
  })

  return (
    <mesh
      material={material}
      rotation={[-Math.PI / 2, 0, 0]}
      position={[CROSSWALK_X, 0.05, CROSSWALK_CENTER_Z]}
    >
      <planeGeometry args={[CROSSWALK_DEPTH, CROSSWALK_SPAN]} />
    </mesh>
  )
}
