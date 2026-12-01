import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { NOISE_GLSL } from '../../../engine/shaders/noise'

interface WaterSurfaceProps {
  active: boolean
  /** 水面高度（作者尺度） */
  surfaceY: number
  /** 半径（作者尺度） */
  radius: number
  intensity: number
}

/**
 * 水体表面（R2-U5 修订版）。
 *
 * 之前只画了一个「斯涅尔窗」亮环，问题有三：
 *   1. 相机默认在水面上方俯视，那块加法混合的大平面盖住海床，整片发灰；
 *   2. 窗口是穿透式的亮圈，看起来不像「水面」，像一块贴纸；
 *   3. 完全没有水面本体。
 *
 * 现在改成一张真正的半透明水面片，按相机在水面之上/之下切换观感：
 *   - 从上方看（默认）：只叠很淡的波纹高光（alpha 0.08–0.24），海床清清楚楚，
 *     水面靠「高光带 + 边缘掠射增亮」被读出来；
 *   - 从下方看：水面变成全反射的亮顶 + 头顶的斯涅尔窗 + 临界角亮环。
 * 判定用内置 `cameraPosition.y` 与 uniform `uSurfaceY`（世界坐标）比较。
 */
const VERTEX = /* glsl */ `
varying vec2 vLocal;
varying vec3 vWorld;
void main() {
  vLocal = position.xy;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
uniform float uSurfaceY;
uniform vec3 uColor;
varying vec2 vLocal;
varying vec3 vWorld;
${NOISE_GLSL}
void main() {
  vec2 p = vLocal;
  float r = length(p) * 2.0;

  // 水面波纹：两层不同速度的噪声，纵向拉长，读起来像被搅动的水
  float ripple = view_noise(vec2(p.x * 9.0 + uTime * 0.06, p.y * 5.0 - uTime * 0.04));
  ripple = ripple * 0.62 + view_noise(vec2(p.x * 17.0 - uTime * 0.09, p.y * 11.0)) * 0.38;

  bool eyeBelow = cameraPosition.y < uSurfaceY;

  if (eyeBelow) {
    // —— 从水下往上看：全反射的暗顶 + 斯涅尔窗 + 临界角亮环
    float window = smoothstep(1.0, 0.40, r + (ripple - 0.5) * 0.05);
    float crit = exp(-pow((r - 0.72) / 0.055, 2.0));
    vec3 skyish = vec3(0.70, 0.92, 1.0);
    vec3 tir = vec3(0.05, 0.22, 0.32);
    vec3 col = mix(tir * (0.7 + 0.6 * ripple), skyish, window);
    col += uColor * crit * (0.55 + 0.45 * ripple) * 0.8;
    float alpha = clamp(mix(0.82, 0.95, window) + crit * 0.25, 0.0, 1.0) * uIntensity;
    gl_FragColor = vec4(col, alpha);
  } else {
    // —— 从上方俯视：只看波纹高光与掠射增亮，不能遮住海床
    vec3 base = mix(vec3(0.03, 0.14, 0.20), vec3(0.16, 0.42, 0.52), ripple);
    // 波纹「亮脊」：用噪声导数近似，让水面有起伏的镜面感
    float crest = smoothstep(0.55, 0.85, ripple);
    vec3 col = base + vec3(0.55, 0.85, 1.0) * crest * 0.35;
    float alpha = (0.10 + 0.16 * ripple + 0.08 * crest) * uIntensity;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.34));
  }
}
`

export default function WaterSurface({ active, surfaceY, radius, intensity }: WaterSurfaceProps) {
  const meshRef = useRef<THREE.Mesh>(null)
  const { geometry, material } = useMemo(() => {
    const geometry = new THREE.PlaneGeometry(radius * 2, radius * 2, 1, 1).rotateX(-Math.PI / 2)
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 1 },
        uSurfaceY: { value: 0 },
        uColor: { value: new THREE.Color('#d6f6ff') },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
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

  const tmp = useMemo(() => new THREE.Vector3(), [])
  useFrame((_, delta) => {
    if (!active) return
    material.uniforms.uTime.value += delta
    const mesh = meshRef.current
    if (mesh) material.uniforms.uSurfaceY.value = mesh.getWorldPosition(tmp).y + surfaceY * 0
  })

  return (
    <mesh ref={meshRef} geometry={geometry} material={material} position={[0, surfaceY, 0]} renderOrder={5} />
  )
}
