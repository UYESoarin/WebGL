import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { NOISE_GLSL } from '../../../engine/shaders/noise'

interface GroundFogProps {
  /** 雾量倍率（0–1，跟雨量联动） */
  amount: number
  /** 展台半宽（作者尺度） */
  halfSize: number
  quality: 'low' | 'medium' | 'high'
}

/**
 * 地面雾（R2-C4 基础版）。
 *
 * 真实体积雾需要在光线步进里积分密度，代价高。这里的近似：
 *   3 张抬升到不同高度的水平薄片，用低频 fBm 做成「流动的雾带」，
 *   加法混合叠在场景上。俯视时看起来像雾贴着地面铺开，平视时叠出层次。
 *   因为不写深度，楼体会从雾里「穿出来」——正是想要的效果。
 */
const LAYERS = [
  { y: 0.45, scale: 0.055, speed: 0.012, opacity: 0.16 },
  { y: 1.5, scale: 0.085, speed: -0.008, opacity: 0.1 },
  { y: 3.2, scale: 0.12, speed: 0.005, opacity: 0.06 },
]

const VERTEX = /* glsl */ `
varying vec2 vWorldXZ;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldXZ = world.xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uAmount;
uniform float uScale;
uniform float uOpacity;
uniform float uHalfSize;
uniform vec3 uColor;
varying vec2 vWorldXZ;
${NOISE_GLSL}
void main() {
  vec2 p = vWorldXZ * uScale + vec2(uTime * 0.012, uTime * 0.007);
  float n = view_fbm(p, 3);
  // 两层错位噪声相乘：制造「一缕一缕」的密度起伏，而不是均匀的灰片
  float wisps = smoothstep(0.35, 0.85, n) * smoothstep(0.25, 0.7, view_fbm(p * 2.7 - 7.1, 2));
  // 边缘收口，避免雾片边界露成一条直线
  float edge = 1.0 - smoothstep(uHalfSize * 0.85, uHalfSize * 1.02, length(vWorldXZ));
  float alpha = wisps * edge * uOpacity * uAmount;
  if (alpha < 0.002) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`

export default function GroundFog({ amount, halfSize, quality }: GroundFogProps) {
  const refs = useRef<(THREE.Mesh | null)[]>([])
  const layers = useMemo(
    () => (quality === 'low' ? LAYERS.slice(0, 2) : LAYERS),
    [quality],
  )

  const materials = useMemo(
    () =>
      layers.map(
        (layer) =>
          new THREE.ShaderMaterial({
            uniforms: {
              uTime: { value: 0 },
              uAmount: { value: 1 },
              uScale: { value: layer.scale },
              uOpacity: { value: layer.opacity },
              uHalfSize: { value: halfSize },
              uColor: { value: new THREE.Color('#2b3d52') },
            },
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
          }),
      ),
    [layers, halfSize],
  )

  useFrame((state) => {
    const t = state.clock.elapsedTime
    for (let i = 0; i < materials.length; i += 1) {
      materials[i].uniforms.uTime.value = t * (1 + i * 0.15)
      materials[i].uniforms.uAmount.value = Math.max(0, amount)
    }
  })

  return (
    <group>
      {layers.map((layer, i) => (
        <mesh
          key={layer.y}
          ref={(node) => {
            refs.current[i] = node
          }}
          material={materials[i]}
          position={[0, layer.y, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={2}
        >
          <planeGeometry args={[halfSize * 2.1, halfSize * 2.1]} />
        </mesh>
      ))}
    </group>
  )
}
