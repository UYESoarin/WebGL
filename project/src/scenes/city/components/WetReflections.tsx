import { useMemo } from 'react'
import * as THREE from 'three'
import type { CityBuilding } from '../layout'

interface WetReflectionsProps {
  buildings: CityBuilding[]
  wetness: number
  intensity: number
}

/**
 * 湿地面霓虹反光（Sprint C4 的低成本近似）。
 *
 * 真实反射需要平面反射 RT（每帧多一次场景重绘，low 档必须关闭）。
 * 这里用「地面上贴一条从楼面朝路面延伸的加色渐变条」近似：
 *   - 每条反光条 1 个 quad，全部合并进同一个 BufferGeometry → 1 draw call
 *   - 顶点色带暖/冷（随建筑 warm 属性），加色混合
 *   - 强度由 wetness 控制：湿度越高，反光越长越亮（不改变几何，仅改 uniform）
 * 局限（写入 docs/effects/city.md）：没有真实倒影方向变化，只适合远景俯视。
 */
export default function WetReflections({ buildings, wetness, intensity }: WetReflectionsProps) {
  const { geometry, material } = useMemo(() => {
    const positions: number[] = []
    const colors: number[] = []
    const uvs: number[] = []
    const indices: number[] = []
    let vertex = 0

    const warm = new THREE.Color('#ffb066')
    const cool = new THREE.Color('#6fd8ff')

    for (const b of buildings) {
      const nearAvenue = Math.abs(b.x) < 22 && Math.abs(b.z) < 26
      if (!nearAvenue || b.height < 5) continue
      const facingRight = b.x > 0
      // 从楼面向道路中心延伸的长度：越靠路边越长
      const reach = Math.min(7.5, Math.max(2.4, Math.abs(b.x) - b.width * 0.5))
      const startX = facingRight ? b.x - b.width * 0.5 : b.x + b.width * 0.5
      const endX = facingRight ? startX - reach : startX + reach
      const halfDepth = Math.max(1.2, b.depth * 0.34)
      const y = 0.015
      const color = b.warm > 0.5 ? warm : cool
      const tint = 0.55 + 0.45 * Math.abs(Math.sin(b.seed * 12.9))

      const quad = [
        [startX, y, b.z - halfDepth],
        [endX, y, b.z - halfDepth],
        [endX, y, b.z + halfDepth],
        [startX, y, b.z + halfDepth],
      ]
      for (let i = 0; i < 4; i += 1) {
        positions.push(quad[i][0], quad[i][1], quad[i][2])
        // u: 0 在楼面（亮），1 在远端（灭）；v: 横向 0..1
        uvs.push(i < 2 ? 0 : 1, i % 2 === 0 ? 0 : 1)
        colors.push(color.r * tint, color.g * tint, color.b * tint)
      }
      indices.push(vertex, vertex + 2, vertex + 1, vertex, vertex + 3, vertex + 2)
      vertex += 4
    }

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geo.setIndex(indices)

    const mat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vColor;
        void main() {
          vUv = uv;
          vColor = color;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uWetness;
        uniform float uIntensity;
        varying vec2 vUv;
        varying vec3 vColor;
        void main() {
          // 靠近楼面最亮，向路面远端按 wetness 延伸后淡出
          float falloff = pow(1.0 - vUv.x, mix(4.5, 1.6, clamp(uWetness, 0.0, 1.0)));
          float lateral = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
          float alpha = falloff * lateral * 0.32 * uIntensity;
          gl_FragColor = vec4(vColor * alpha, alpha);
        }
      `,
      uniforms: {
        uWetness: { value: wetness },
        uIntensity: { value: intensity },
      },
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })

    return { geometry: geo, material: mat }
  }, [buildings, wetness, intensity])

  // 参数变化时无需重建几何，只更新 uniform
  useMemo(() => {
    material.uniforms.uWetness.value = wetness
    material.uniforms.uIntensity.value = intensity
  }, [material, wetness, intensity])

  return <mesh geometry={geometry} material={material} renderOrder={2} />
}
