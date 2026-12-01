import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { NOISE_GLSL } from '../../../engine/shaders/noise'

interface SurfaceWindowProps {
  active: boolean
  /** 水面高度（作者尺度） */
  surfaceY: number
  /** 半径（作者尺度） */
  radius: number
  intensity: number
}

/**
 * 水面「斯涅尔窗」（R2-U5 基础版）。
 *
 * 物理背景：水下往上看，只有临界角（约 48.6°，水→空气）以内的锥形区域能透出天空，
 * 锥外全是全反射——于是头顶会出现一个明亮圆形「窗口」，
 * 窗口边缘有一圈亮环（临界角附近折射角接近 90°，光被压缩）。
 *
 * 近似做法：一个朝下的平面 + 径向亮度函数：
 *   window = smoothstep(1.0, 0.42, r)            锥内亮、锥外暗
 *   crit   = exp(-((r - 0.72)/0.06)^2)           临界角处的窄亮环
 * 再叠一层流动噪声当水面波纹，让窗口边界不是死圆。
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
uniform float uIntensity;
uniform vec3 uColor;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec2 p = vUv - 0.5;
  float r = length(p) * 2.0;
  // 波纹：两层不同速度的噪声，纵向拉长一点，看起来像水面被搅动
  float ripple = view_noise(vec2(vUv.x * 9.0 + uTime * 0.06, vUv.y * 5.0 - uTime * 0.04));
  ripple = ripple * 0.6 + view_noise(vec2(vUv.x * 17.0 - uTime * 0.09, vUv.y * 11.0)) * 0.4;
  float window = smoothstep(1.0, 0.42, r + (ripple - 0.5) * 0.05);
  float crit = exp(-pow((r - 0.72) / 0.055, 2.0));
  // 锥内亮度带一点波纹明暗，避免一片死白
  float brightness = window * (0.5 + 0.5 * ripple) + crit * (0.55 + 0.45 * ripple);
  float alpha = clamp(brightness * 0.32 * uIntensity, 0.0, 0.85);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(uColor * (0.8 + 0.4 * ripple), alpha);
}
`

export default function SurfaceWindow({ active, surfaceY, radius, intensity }: SurfaceWindowProps) {
  const { geometry, material } = useMemo(() => {
    const geometry = new THREE.PlaneGeometry(radius * 2, radius * 2, 1, 1)
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 1 },
        uColor: { value: new THREE.Color('#d6f6ff') },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    })
    return { geometry, material }
  }, [radius])

  useEffect(() => {
    material.uniforms.uIntensity.value = intensity
  }, [material, intensity])

  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material],
  )

  useFrame((_, delta) => {
    if (!active) return
    material.uniforms.uTime.value += delta
  })

  return (
    <mesh
      geometry={geometry}
      material={material}
      position={[0, surfaceY, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      renderOrder={7}
    />
  )
}
