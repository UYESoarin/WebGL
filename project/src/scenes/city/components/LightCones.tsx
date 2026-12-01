import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { NOISE_GLSL } from '../../../engine/shaders/noise'

interface LightConesProps {
  intensity: number
  quality: 'low' | 'medium' | 'high'
}

/**
 * 落地灯锥体积光（R2-C4 基础版）。
 *
 * 做法：每盏灯一个「开口向下的圆锥壳」+ 一条顶点着色器里的软边公式。
 *   1. 圆锥壳用 DoubleSide + 加法混合，不写深度，所以只会把画面提亮；
 *   2. alpha 取 `pow(1 - |dot(N, V)|, 2)`——锥面正对镜头（轮廓中心）最亮，
 *      掠射边缘变暗，视觉上近似「穿过一柱有厚度的光」；
 *   3. 竖向按高度衰减 + 噪声轻微抖动，避免像硬塑料片。
 */
const HEIGHT = 7.6
const RADIUS = 2.4

const LAMPS: { x: number; z: number }[] = [
  { x: -5.4, z: -22 },
  { x: 5.4, z: -2 },
  { x: -5.4, z: 14 },
  { x: 5.4, z: 26 },
]

const VERTEX = /* glsl */ `
varying vec3 vNormalView;
varying vec3 vViewDir;
varying float vLocalY;
varying vec3 vWorldPos;
void main() {
  vLocalY = position.y;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldPos = world.xyz;
  vec4 viewPos = viewMatrix * world;
  vViewDir = normalize(-viewPos.xyz);
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * viewPos;
}
`

const FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
uniform vec3 uColor;
uniform float uHeight;
varying vec3 vNormalView;
varying vec3 vViewDir;
varying float vLocalY;
varying vec3 vWorldPos;
${NOISE_GLSL}
void main() {
  // 锥壳边缘暗、正对镜头处亮：近似「视线穿过的光柱厚度」
  float facing = abs(dot(normalize(vNormalView), normalize(vViewDir)));
  float thickness = pow(clamp(1.0 - facing, 0.0, 1.0), 1.6);
  // 竖向：灯头处窄而亮，向下扩散变淡
  float t = clamp(-vLocalY / uHeight, 0.0, 1.0);
  float vertical = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.45, 1.0, t));
  // 轻微空气流动：让光柱边界不是死的
  float flicker = 0.88 + 0.12 * view_noise(vec2(vWorldPos.x * 0.6 + uTime * 0.7, vWorldPos.y * 0.5 - uTime * 0.4));
  float alpha = thickness * vertical * flicker * 0.16 * uIntensity;
  if (alpha < 0.002) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`

export default function LightCones({ intensity, quality }: LightConesProps) {
  const lamps = useMemo(() => (quality === 'low' ? LAMPS.slice(0, 2) : LAMPS), [quality])

  const { geometry, material } = useMemo(() => {
    const geometry = new THREE.ConeGeometry(RADIUS, HEIGHT, 20, 1, true)
    // 顶点移到原点：圆锥默认以中心为原点，平移到「灯头在 0、向下延伸」
    geometry.translate(0, -HEIGHT / 2, 0)
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 1 },
        uColor: { value: new THREE.Color('#9fd8ff') },
        uHeight: { value: HEIGHT },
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
  }, [])

  const instanced = useMemo(() => {
    const inst = new THREE.InstancedMesh(geometry, material, Math.max(1, lamps.length))
    inst.frustumCulled = false
    inst.renderOrder = 3
    const dummy = new THREE.Object3D()
    lamps.forEach((lamp, i) => {
      dummy.position.set(lamp.x, 5.6, lamp.z)
      dummy.rotation.set(0, i * 1.7, 0)
      dummy.scale.set(1, 1, 1)
      dummy.updateMatrix()
      inst.setMatrixAt(i, dummy.matrix)
    })
    inst.instanceMatrix.needsUpdate = true
    inst.count = lamps.length
    return inst
  }, [geometry, material, lamps])

  useFrame((state) => {
    const t = state.clock.elapsedTime
    material.uniforms.uTime.value = t
    // 灯头呼吸：整体 0.9–1.06 的缓慢起伏
    const flicker = 0.9 + 0.16 * (0.5 + 0.5 * Math.sin(t * 0.8))
    material.uniforms.uIntensity.value = intensity * flicker
  })

  return (
    <group>
      <primitive object={instanced} />
      {lamps.map((lamp, i) => (
        <mesh key={`${lamp.x}-${lamp.z}`} position={[lamp.x, 5.6, lamp.z]}>
          <sphereGeometry args={[0.16, 8, 6]} />
          <meshBasicMaterial
            color="#d8f2ff"
            toneMapped={false}
            transparent
            opacity={0.9 - i * 0.05}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  )
}
