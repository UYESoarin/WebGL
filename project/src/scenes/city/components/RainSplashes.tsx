import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { CITY_HALF, ROAD_WIDTH } from '../roadPlan'
import { mulberry32 } from '../../nature/terrain'

interface RainSplashesProps {
  active: boolean
  amount: number
  quality: 'low' | 'medium' | 'high'
}

/**
 * 地面溅射环（R2-C5 基础版）。
 *
 * 雨落到地面会激起一圈很快扩散、迅速消失的小水环。
 * 这里用一批平躺的四边形实例 + 片元里的「扩散环」公式：
 *   r = fract(uTime * speed + seed)          // 0→1 的扩散进度
 *   ring = smoothstep(0.18, 0.0, |d - r|)    // 当前半径处的一圈亮线
 *   alpha *= (1 - r)                          // 越扩散越淡
 * 单 InstancedMesh，不写深度、加法混合。
 */
const VERTEX = /* glsl */ `
attribute float aSeed;
varying vec2 vUv;
varying float vSeed;
void main() {
  vUv = uv;
  vSeed = aSeed;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`

const FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uAmount;
varying vec2 vUv;
varying float vSeed;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float speed = 0.55 + vSeed * 0.6;
  float r = fract(uTime * speed + vSeed * 13.0);
  // 环宽随扩散略变窄，看起来像水花摊开
  float width = 0.16 - r * 0.08;
  float ring = smoothstep(width, 0.0, abs(d - r));
  float alpha = ring * (1.0 - r) * uAmount * 0.5;
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(vec3(0.62, 0.8, 1.0), alpha);
}
`

export default function RainSplashes({ active, amount, quality }: RainSplashesProps) {
  const count = quality === 'low' ? 60 : 140

  const { material, instanced } = useMemo(() => {
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uAmount: { value: 0 } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    })
    const geometry = new THREE.PlaneGeometry(1, 1)
    const inst = new THREE.InstancedMesh(geometry, material, count)
    inst.frustumCulled = false
    inst.renderOrder = 2
    const seeds = new Float32Array(count)
    const rand = mulberry32(77113)
    const dummy = new THREE.Object3D()
    for (let i = 0; i < count; i += 1) {
      let x = 0
      let z = 0
      // 只沿道路落点：道路贴边绕行，所以溅射沿「两条边」的窄带撒，
      // 而不是铺满整个展台（铺满会显得像整块地面都在下雨）
      const halfRoad = ROAD_WIDTH / 2 - 0.2
      if (rand() < 0.55) {
        x = (CITY_HALF - 3) * (rand() < 0.5 ? 1 : -1) + (rand() * 2 - 1) * halfRoad
        z = (rand() * 2 - 1) * (CITY_HALF - 3)
      } else {
        x = (rand() * 2 - 1) * (CITY_HALF - 3)
        z = (CITY_HALF - 3) * (rand() < 0.5 ? 1 : -1) + (rand() * 2 - 1) * halfRoad
      }
      const size = 0.7 + rand() * 1.1
      dummy.position.set(x, 0.02, z)
      dummy.rotation.set(-Math.PI / 2, 0, rand() * Math.PI)
      dummy.scale.set(size, size, 1)
      dummy.updateMatrix()
      inst.setMatrixAt(i, dummy.matrix)
      seeds[i] = rand()
    }
    geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1))
    inst.instanceMatrix.needsUpdate = true
    inst.count = count
    return { material, instanced: inst }
  }, [count])

  useFrame((state) => {
    material.uniforms.uTime.value = state.clock.elapsedTime
    material.uniforms.uAmount.value = active ? Math.max(0, Math.min(1, amount)) : 0
  })

  return <primitive object={instanced} />
}
