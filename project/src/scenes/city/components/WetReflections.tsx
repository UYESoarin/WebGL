import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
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
 * 这里用「从楼面朝路面延伸的加色渐变条」近似，并叠加两层动画让它不至于像一条硬光带：
 *   - 涟漪环：按世界坐标 XZ 分格做规则环，随时间向外扩散（雨滴落水的观感）；
 *   - 噪声破碎：沿路方向的亮度/横向宽度用低频噪声打碎，避免笔直的斜条；
 *   - 顶点色带暖/冷（随建筑 warm 属性），加色混合；全部合并进一个 BufferGeometry → 1 draw call。
 * 局限（见 docs/ROADMAP.md 的 R2-C3）：没有真实倒影方向变化，只适合远景俯视。
 */
export default function WetReflections({ buildings, wetness, intensity }: WetReflectionsProps) {
  const materialRef = useRef<THREE.ShaderMaterial | null>(null)
  const timeRef = useRef(0)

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
      // 从楼面向道路中心延伸的长度：越靠路边越长（略收紧，避免远处变成大光带）
      const reach = Math.min(6.2, Math.max(2.2, Math.abs(b.x) - b.width * 0.5))
      const startX = facingRight ? b.x - b.width * 0.5 : b.x + b.width * 0.5
      const endX = facingRight ? startX - reach : startX + reach
      const halfDepth = Math.max(1.1, b.depth * 0.3)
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
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vColor = color;
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorldPos = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uWetness;
        uniform float uIntensity;
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vColor;
        varying vec3 vWorldPos;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        // 雨滴落水涟漪：稀疏随机雨点（每格随机中心/相位/速度），避免规则网格感
        float ripple(vec2 p, float t) {
          vec2 grad = vec2(0.0);
          for (int i = 0; i < 2; i++) {
            float fi = float(i);
            vec2 q = p * (1.15 + fi * 0.8) + fi * 11.7;
            vec2 cell = floor(q);
            vec2 f = fract(q) - 0.5;
            vec2 center = vec2(hash21(cell + 2.3), hash21(cell + 7.1)) - 0.5;
            vec2 d = f - center * 0.55;
            float h = hash21(cell + fi * 19.7);
            float phase = h * 6.2831;
            float speed = 1.7 + h * 2.4;
            float dist = length(d);
            float wave = sin(dist * 22.0 - t * speed + phase);
            float activeCell = step(0.55, h);
            float ring = smoothstep(0.15, 0.85, wave) * (1.0 - smoothstep(0.08, 0.34, dist)) * activeCell;
            grad += normalize(d + 1e-4) * ring;
          }
          return clamp(dot(grad, grad) * 1.4, 0.0, 1.0);
        }

        void main() {
          // 靠楼面最亮，向路面远端按 wetness 延伸后淡出（指数比之前略陡，避免长条光带）
          float falloff = pow(1.0 - vUv.x, mix(5.0, 1.9, clamp(uWetness, 0.0, 1.0)));
          float lateral = smoothstep(0.0, 0.26, vUv.y) * smoothstep(1.0, 0.74, vUv.y);

          // 噪声打碎：横向宽度与亮度沿路方向起伏，让反光断断续续
          float n = sin(vWorldPos.z * 2.7 + vWorldPos.x * 1.3) * 0.5 + 0.5;
          float n2 = sin(vWorldPos.z * 6.1 - vWorldPos.x * 2.3 + 1.7) * 0.5 + 0.5;
          float breakup = mix(0.45, 1.0, n2 * 0.6 + n * 0.4);

          // 两层涟漪（一大一小），叠加出水面的细碎闪光
          float r1 = ripple(vWorldPos.xz * 0.42, uTime);
          float r2 = ripple(vWorldPos.xz * 0.95 + 7.3, uTime * 1.35);
          float shimmer = 0.5 + 0.45 * r1 + 0.22 * r2;

          float alpha = falloff * lateral * breakup * shimmer * 0.22 * uIntensity;
          // 越靠近涟漪中心越偏冷白，制造水面高光感
          vec3 tinted = mix(vColor, vec3(1.0), clamp(r1 * 0.5, 0.0, 0.5));
          gl_FragColor = vec4(tinted * alpha, alpha);
        }
      `,
      uniforms: {
        uWetness: { value: wetness },
        uIntensity: { value: intensity },
        uTime: { value: 0 },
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

  materialRef.current = material

  // 参数变化时无需重建几何，只更新 uniform
  useMemo(() => {
    material.uniforms.uWetness.value = wetness
    material.uniforms.uIntensity.value = intensity
  }, [material, wetness, intensity])

  useFrame((_, delta) => {
    timeRef.current += Math.min(delta, 0.1)
    material.uniforms.uTime.value = timeRef.current
  })

  return <mesh geometry={geometry} material={material} renderOrder={2} />
}
