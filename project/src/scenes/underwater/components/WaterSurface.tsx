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
uniform float uTime;
varying vec2 vUv;
varying vec3 vWorld;
varying float vWave;
void main() {
  vUv = uv;
  vec3 p = position;
  // 顶点动画：三组不同方向/频率的正弦叠加，形成缓慢起伏的水面。
  // 幅度按世界尺度给（0.1 左右），过大就会让整块水面像一块飘动的布。
  float w1 = sin(p.x * 0.30 + uTime * 1.05) * 0.14;
  float w2 = cos(p.z * 0.37 - uTime * 0.88) * 0.12;
  float w3 = sin((p.x + p.z) * 0.16 + uTime * 0.52) * 0.09;
  p.y += w1 + w2 + w3;
  vWave = w1 + w2 + w3;
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
uniform float uSurfaceY;
uniform vec3 uColor;
varying vec2 vUv;
varying vec3 vWorld;
varying float vWave;
${NOISE_GLSL}
void main() {
  // 注意：必须用 uv（0..1）而不是网格局部坐标——局部坐标是世界尺度的几十个单位，
  // 乘上噪声频率后会变成每像素跨好几格的高频采样，直接表现为满屏平行条纹/摩尔纹。
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);

  float ripple = view_noise(vec2(p.x * 3.4 + uTime * 0.05, p.y * 2.4 - uTime * 0.035));
  ripple = ripple * 0.62 + view_noise(vec2(p.x * 6.2 - uTime * 0.07, p.y * 4.4)) * 0.38;

  // 径向软边：让水面在接触展台边缘之前就淡出，避免出现「矩形硬边顶板」的几何轮廓
  // （方案 §4.1：水面窗口边缘必须用径向软边/雾化隐藏，默认镜头不能正对几何边界）
  float rimFade = smoothstep(1.0, 0.55, r);

  bool eyeBelow = cameraPosition.y < uSurfaceY;

  if (eyeBelow) {
    // —— 从水下往上看：全反射的暗顶 + 斯涅尔窗 + 临界角亮环
    float window = smoothstep(0.86, 0.24, r + (ripple - 0.5) * 0.05 + vWave * 0.6);
    float crit = exp(-pow((r - 0.62) / 0.05, 2.0));
    vec3 skyish = vec3(0.70, 0.92, 1.0);
    vec3 tir = vec3(0.05, 0.22, 0.32);
    vec3 col = mix(tir * (0.7 + 0.6 * ripple), skyish, window);
    col += uColor * crit * (0.55 + 0.45 * ripple) * 0.8;
    col *= mix(0.55, 1.0, rimFade);
    float alpha = clamp(mix(0.82, 0.95, window) + crit * 0.25, 0.0, 1.0) * uIntensity * rimFade;
    gl_FragColor = vec4(col, alpha);
  } else {
    // —— 从上方俯视：只看波纹高光与掠射增亮，不能遮住海床
    vec3 base = mix(vec3(0.03, 0.14, 0.20), vec3(0.16, 0.42, 0.52), ripple);
    // 波纹「亮脊」：用噪声导数近似，让水面有起伏的镜面感
    float crest = smoothstep(0.55, 0.85, ripple);
    vec3 col = base + vec3(0.55, 0.85, 1.0) * crest * 0.35;
    float alpha = (0.07 + 0.12 * ripple + 0.06 * crest + abs(vWave) * 0.18) * uIntensity
      * rimFade;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.24));
  }
}
`

export default function WaterSurface({ active, surfaceY, radius, intensity }: WaterSurfaceProps) {
  const meshRef = useRef<THREE.Mesh>(null)
  const { geometry, material } = useMemo(() => {
    // 半径放大到内容范围的 1.4 倍：配合 rimFade，硬边落在画面之外
    const geometry = new THREE.PlaneGeometry(radius * 2.8, radius * 2.8, 56, 56).rotateX(-Math.PI / 2)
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
