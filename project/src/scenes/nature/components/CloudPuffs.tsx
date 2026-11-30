import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { NOISE_GLSL } from '../../../engine/shaders/noise'
import { mulberry32 } from '../terrain'

interface CloudPuffsProps {
  /** 云团数量倍率（0 关闭） */
  amount: number
  /** 云团基准高度（作者坐标） */
  baseHeight: number
  /** 高度散布倍率 */
  thickness: number
  color: string
  shadowColor: string
  sunDir: readonly [number, number, number]
}

const PUFF_VERTEX = /* glsl */ `
attribute float aScale;
attribute float aSeed;
varying vec2 vUv;
varying float vSeed;

void main() {
  vUv = uv;
  vSeed = aSeed;
  vec3 center = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  // 面片朝向相机：viewMatrix 的前两行就是相机右/上方向
  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 p = center + camRight * position.x * aScale + camUp * position.y * aScale;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`

const PUFF_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uShadowColor;
uniform float uOpacity;
varying vec2 vUv;
varying float vSeed;
${NOISE_GLSL}

void main() {
  vec2 c = vUv * 2.0 - 1.0;
  float r = length(c);
  if (r > 1.0) discard;

  // 用噪声削出「团块边缘」，避免看到规则的圆形贴片
  float n = view_fbm(vUv * 3.4 + vSeed * 11.0, 4);
  float mask = smoothstep(1.0, 0.18, r);
  float alpha = mask * (0.35 + 0.65 * n) * uOpacity;
  if (alpha < 0.01) discard;

  vec3 col = mix(uShadowColor, uColor, 0.35 + 0.65 * n);
  gl_FragColor = vec4(col, alpha);
}
`

/**
 * 山峰周围的 billboard 云团（B4 的「厚度」补充）。
 *
 * 单层/多层水平面片适合「云海」，但山峰周围需要能「绕」着山的团块，
 * 所以这里用 InstancedMesh + 顶点着色器做面向相机的 billboard：
 * 所有云团只占 1 个 draw call，位置/大小/种子写在实例属性里。
 */
export default function CloudPuffs({
  amount,
  baseHeight,
  thickness,
  color,
  shadowColor,
  sunDir,
}: CloudPuffsProps) {
  const timeRef = useRef(0)
  const COUNT = 34

  const { mesh, uniforms } = useMemo(() => {
    const count = Math.max(1, Math.round(COUNT * Math.min(1.4, amount)))
    const geometry = new THREE.PlaneGeometry(1, 1)
    const scales = new Float32Array(count)
    const seeds = new Float32Array(count)
    const instances = new THREE.InstancedMesh(
      geometry,
      null as unknown as THREE.Material,
      count,
    )

    const rand = mulberry32(5207)
    const dummy = new THREE.Object3D()
    for (let i = 0; i < count; i += 1) {
      // 主峰附近成环分布，越靠近峰顶越密
      const angle = rand() * Math.PI * 2
      const radius = 6 + Math.pow(rand(), 0.7) * 22
      const x = -25.5 + Math.cos(angle) * radius
      const z = -30.6 + Math.sin(angle) * radius * 0.9
      const y = baseHeight + rand() * thickness * 9 + (1 - radius / 28) * 6
      dummy.position.set(x, y, z)
      dummy.updateMatrix()
      instances.setMatrixAt(i, dummy.matrix)
      scales[i] = 6 + rand() * 12
      seeds[i] = rand() * 10
    }
    geometry.setAttribute('aScale', new THREE.InstancedBufferAttribute(scales, 1))
    geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1))
    instances.instanceMatrix.needsUpdate = true
    instances.frustumCulled = false

    const uniformSet = {
      uColor: { value: new THREE.Color(color) },
      uShadowColor: { value: new THREE.Color(shadowColor) },
      uSunDir: { value: new THREE.Vector3(...sunDir).normalize() },
      uOpacity: { value: 0.55 * Math.min(1, amount) },
    }

    const material = new THREE.ShaderMaterial({
      uniforms: uniformSet,
      vertexShader: PUFF_VERTEX,
      fragmentShader: PUFF_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    })
    instances.material = material

    return { mesh: instances, uniforms: uniformSet }
  }, [amount, baseHeight, thickness, color, shadowColor, sunDir])

  uniforms.uOpacity.value = 0.55 * Math.min(1, amount)

  useFrame((_, delta) => {
    timeRef.current += Math.min(delta, 0.1)
    // 云团极缓慢地上下浮动（幅度很小，只为避免「贴纸」感）
    mesh.rotation.y = Math.sin(timeRef.current * 0.012) * 0.02
  })

  useEffect(
    () => () => {
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
    },
    [mesh],
  )

  if (amount <= 0) return null
  return <primitive object={mesh} />
}
