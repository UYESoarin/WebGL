import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

interface RainScreenProps {
  active: boolean
  /** 0–1 雨量 */
  amount: number
}

/**
 * 屏幕空间雨丝（R2-C5 基础版）。
 *
 * 3D 点雨的问题：粒子在世界空间里，镜头一动密度就变、近处稀远处密，
 * 而且「雨丝」被画成圆点。真实观感里雨是「贴在镜头前的一层斜线」。
 *
 * 做法：每帧把一张 quad 摆到相机前方 1.1 处、与相机同朝向，
 * 片元里用「列哈希 + 时间下移」生成短划线。它不参与深度，只做加法提亮，
 * 因此不管相机朝向哪里，雨幕密度都是恒定的。
 */
const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uAmount;
varying vec2 vUv;
float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}
void main() {
  // 120 列，每列有自己的相位与下落速度
  const float COLS = 130.0;
  float colIdx = floor(vUv.x * COLS);
  float h = hash11(colIdx * 7.13);
  float local = fract(vUv.y + uTime * (1.1 + h * 0.9) + h * 3.7);
  // 短划线：只在 local ∈ [0, 0.22] 有雨丝
  float streak = smoothstep(0.0, 0.04, local) * smoothstep(0.22, 0.1, local);
  // 每列一条细线，两侧渐隐
  float lane = abs(fract(vUv.x * COLS) - 0.5);
  float thin = smoothstep(0.16, 0.0, lane);
  // 少量列不出现，避免太整齐
  float gate = step(0.18, h);
  float alpha = streak * thin * gate * uAmount;
  if (alpha < 0.002) discard;
  gl_FragColor = vec4(vec3(0.62, 0.78, 1.0), alpha * 0.55);
}
`

export default function RainScreen({ active, amount }: RainScreenProps) {
  const meshRef = useRef<THREE.Mesh>(null)
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uAmount: { value: 0 },
        },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [],
  )

  const distance = 1.1

  useFrame((state) => {
    if (!active) {
      material.uniforms.uAmount.value = 0
      return
    }
    const cam = camera as THREE.PerspectiveCamera
    const height = 2 * Math.tan((cam.fov * Math.PI) / 360) * distance
    const width = height * (size.width / Math.max(1, size.height))
    const mesh = meshRef.current
    if (mesh) {
      mesh.scale.set(width, height, 1)
      mesh.position.copy(cam.position)
      mesh.quaternion.copy(cam.quaternion)
      mesh.translateZ(-distance)
      mesh.renderOrder = 900
    }
    material.uniforms.uTime.value = state.clock.elapsedTime
    material.uniforms.uAmount.value = Math.max(0, Math.min(1, amount))
  })

  return (
    <mesh ref={meshRef} material={material} frustumCulled={false}>
      <planeGeometry args={[1, 1]} />
    </mesh>
  )
}
