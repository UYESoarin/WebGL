import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { registerReflectionExcluded } from '../reflectionExclusions'
import type { Quality } from '../../../types/scene'
import { CITY_HALF, ROAD_INNER } from '../roadPlan'

/**
 * 雨：世界空间雨丝（不在屏幕空间，避免「雨永远平行屏幕」的假感）+ 路面溅射环。
 *
 * - 雨丝用 LineSegments：每滴两个端点，顶点着色器里按重力 + 风向平移；
 *   容器在展台上方一个盒子里，落到地面高度即回绕；
 * - 溅射环用地面上的一批小四边形，片元画扩散的圆环，只出现在车行道与人行道带上；
 * - 全静态几何 + 每帧只更新 uniform，draw call 2。
 */

const DROP_COUNT_HIGH = 3000
const DROP_COUNT_LOW = 700
const SPLASH_COUNT_HIGH = 56
const SPLASH_COUNT_LOW = 22

const RAIN_VERTEX = /* glsl */ `
attribute vec3 aOrigin;
attribute float aSeed;
attribute float aTail;
uniform float uTime;
uniform float uAmount;
uniform vec3 uCameraPos;
uniform vec3 uBox;
uniform vec3 uViewDir;
varying float vFade;

void main() {
  float fallSpeed = 14.0 + aSeed * 10.0;
  float wind = 0.16 + aSeed * 0.22;
  // 雨滴在「自己的盒子」里循环下落；盒子每帧被搬到相机周围（MOTHLIGHT 的做法），
  // 所以相机怎么移动，雨都始终铺满视野，不会出现「只有展台上空在下雨」。
  vec3 p = aOrigin * uBox + vec3(0.0, -uTime * fallSpeed, uTime * wind * 6.0);
  // 盒子中心放在「相机前方偏下」：本项目机位是俯视，若把盒子套在相机上，
  // 一半雨滴落在相机头后方、只有很小一部分进画（实测进画率 ~1.7%，
  // 表现为「雨几乎看不见」）。沿视线前推 + 向下偏移后，雨才铺满画面。
  vec3 center = uCameraPos + uViewDir * (uBox.z * 0.26) - vec3(0.0, uBox.y * 0.30, 0.0);
  p = mod(p - center, uBox) - uBox * 0.5 + center;
  // 每滴是一条短竖线：两个端点靠 aTail(0/1) 拉开
  p.y += aTail * 0.55;
  p.x += aTail * wind * 0.22;

  // 远处淡出，避免盒子边界被看出是一堵雨墙（用三维距离，近处不淡）
  vec3 rel = (p - center) / (uBox * 0.5);
  vFade = (0.45 + aSeed * 0.55) * uAmount * (1.0 - smoothstep(0.72, 1.05, length(rel)));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`

const RAIN_FRAGMENT = /* glsl */ `
uniform float uColor;
varying float vFade;

void main() {
  gl_FragColor = vec4(vec3(0.70, 0.84, 0.99), vFade * 0.85);
}
`

const SPLASH_VERTEX = /* glsl */ `
attribute vec3 aSpot;
attribute float aSeed;
varying vec2 vQuad;
varying float vSeed;

void main() {
  vQuad = position.xy;
  vSeed = aSeed;
  vec3 world = aSpot + vec3(position.x * 0.30, 0.0, position.y * 0.30);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 1.0);
}
`

const SPLASH_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uAmount;
varying vec2 vQuad;
varying float vSeed;

void main() {
  float r = length(vQuad) * 2.0;
  float phase = fract(uTime * (0.7 + vSeed * 0.5) + vSeed * 3.7);
  float radius = 0.18 + phase * 0.82;
  float ring = smoothstep(0.10, 0.0, abs(r - radius));
  float alpha = ring * (1.0 - phase) * uAmount * 0.30;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(vec3(0.72, 0.86, 1.0), alpha);
}
`

export interface CityRainProps {
  amount?: number
  quality?: Quality
}

export default function CityRain({ amount = 0.3, quality = 'high' }: CityRainProps) {
  const rainRef = useRef<THREE.LineSegments>(null)
  const splashRef = useRef<THREE.Mesh>(null)
  const dropCount = quality === 'low' ? DROP_COUNT_LOW : DROP_COUNT_HIGH
  const splashCount = quality === 'low' ? SPLASH_COUNT_LOW : SPLASH_COUNT_HIGH

  const rain = useMemo(() => {
    const rng = (() => {
      let s = 20241207
      return () => {
        s = (s * 1664525 + 1013904223) % 4294967296
        return s / 4294967296
      }
    })()
    const origins = new Float32Array(dropCount * 2 * 3)
    // aOrigin 现在是「盒内 0..1 坐标」，实际位置由 uBox 缩放 + 相机回卷决定
    const seeds = new Float32Array(dropCount * 2)
    const tails = new Float32Array(dropCount * 2)
    const positions = new Float32Array(dropCount * 2 * 3)
    for (let i = 0; i < dropCount; i += 1) {
      const x = rng()
      const z = rng()
      const y = rng()
      const seed = rng()
      // aOrigin / aSeed / aTail 是**逐顶点**属性：一条线两个端点写同一份数据，
      // 只有第二端点抬高 0.36 形成雨丝长度。（此前只写了 dropCount 份，
      // 第二端点读到越界数据 → 满屏随机长线，这就是「杂乱细丝」的根因。）
      for (let v = 0; v < 2; v += 1) {
        const vi = i * 2 + v
        origins[vi * 3] = x
        origins[vi * 3 + 1] = y
        origins[vi * 3 + 2] = z
        seeds[vi] = seed
        tails[vi] = v
        positions[vi * 3] = x
        positions[vi * 3 + 1] = y + v * 0.36
        positions[vi * 3 + 2] = z
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('aOrigin', new THREE.BufferAttribute(origins, 3))
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1))
    geometry.setAttribute('aTail', new THREE.BufferAttribute(tails, 1))
    const uniforms = {
      uTime: { value: 0 },
      uCameraPos: { value: new THREE.Vector3() },
      // 盒子尺寸：横向覆盖整条街 + 一圈余量，竖向略高于塔
      uBox: { value: new THREE.Vector3(46, 40, 46) },
      // 视线方向：盒子沿它前推，让雨铺在「相机前方偏下」而不是套在相机上
      uViewDir: { value: new THREE.Vector3(0, -0.4, -1) },
      uAmount: { value: amount },
      uColor: { value: 0 },
    }
    const material = new THREE.ShaderMaterial({
      vertexShader: RAIN_VERTEX,
      fragmentShader: RAIN_FRAGMENT,
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    return { geometry, material, uniforms }
  }, [dropCount])

  const splash = useMemo(() => {
    const rng = (() => {
      let s = 77113
      return () => {
        s = (s * 1103515245 + 12345) % 2147483648
        return s / 2147483648
      }
    })()
    const spots = new Float32Array(splashCount * 12)
    const seeds = new Float32Array(splashCount * 4)
    const positions = new Float32Array(splashCount * 12)
    const indices: number[] = []
    for (let i = 0; i < splashCount; i += 1) {
      // 只落在车行道 / 人行道带（±z 与 ±x 两条带）
      const onZ = rng() > 0.5
      const lateral = (rng() * 2 - 1) * (CITY_HALF + 1)
      const band = ROAD_INNER - 1.5 + rng() * (CITY_HALF - ROAD_INNER + 2.5)
      const sx = onZ ? lateral : band
      const sz = onZ ? band : lateral
      const seed = rng()
      const quad = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const
      for (let v = 0; v < 4; v += 1) {
        const o = (i * 4 + v) * 3
        spots[o] = sx
        spots[o + 1] = 0.04
        spots[o + 2] = sz
        seeds[i * 4 + v] = seed
        positions[o] = quad[v][0]
        positions[o + 1] = quad[v][1]
        positions[o + 2] = 0
      }
      indices.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('aSpot', new THREE.BufferAttribute(spots, 3))
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1))
    geometry.setIndex(indices)
    const uniforms = {
      uTime: { value: 0 },
      uAmount: { value: amount },
    }
    const material = new THREE.ShaderMaterial({
      vertexShader: SPLASH_VERTEX,
      fragmentShader: SPLASH_FRAGMENT,
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    return { geometry, material, uniforms }
  }, [splashCount])

  useFrame((state) => {
    const t = state.clock.elapsedTime
    rain.uniforms.uTime.value = t
    rain.uniforms.uAmount.value = amount
    state.camera.getWorldDirection(rain.uniforms.uViewDir.value as THREE.Vector3)
    splash.uniforms.uTime.value = t
    splash.uniforms.uAmount.value = amount
    if (rainRef.current) rainRef.current.visible = amount > 0.02
    if (splashRef.current) splashRef.current.visible = amount > 0.02
  })

  useEffect(() => {
    const objects = [rainRef.current, splashRef.current].filter(Boolean) as THREE.Object3D[]
    const unregister = objects.map((o) => registerReflectionExcluded(o))
    return () => unregister.forEach((fn) => fn())
    // 雨与溅射都不进平面反射：它们是贴地的亮点，反射后就是一片噪点
  }, [])

  return (
    <group>
      <lineSegments ref={rainRef} geometry={rain.geometry} material={rain.material} frustumCulled={false} />
      <mesh ref={splashRef} geometry={splash.geometry} material={splash.material} frustumCulled={false} />
    </group>
  )
}
