import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame } from '@react-three/fiber'

interface HeroPlanetProps {
  accent: string
}

/** 32 位整型哈希 → [0,1) */
function hash2(x: number, y: number): number {
  let h = x * 374761393 + y * 668265263
  h = (h ^ (h >>> 13)) * 1274126177
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t)
}

/** 二维值噪声（双线性 + 平滑插值） */
function valueNoise(x: number, y: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = smooth(x - xi)
  const yf = smooth(y - yi)
  const v00 = hash2(xi, yi)
  const v10 = hash2(xi + 1, yi)
  const v01 = hash2(xi, yi + 1)
  const v11 = hash2(xi + 1, yi + 1)
  const a = v00 + (v10 - v00) * xf
  const b = v01 + (v11 - v01) * xf
  return a + (b - a) * yf
}

function fbm(x: number, y: number, octaves = 4): number {
  let sum = 0
  let amp = 0.5
  let freq = 1
  for (let i = 0; i < octaves; i += 1) {
    sum += valueNoise(x * freq, y * freq) * amp
    freq *= 2.03
    amp *= 0.5
  }
  return sum
}

/**
 * 冰巨星上的云斑：{u,v} 为等距圆柱坐标（0–1），半径按 uv 比例，颜色偏亮白 / 偏深蓝。
 * 经向半径比纬向大，形成气态行星常见的「沿纬向拉长的椭圆」。
 */
const SPOTS = [
  { u: 0.34, v: -0.12, ru: 0.055, rv: 0.030, color: [214, 240, 252], strength: 0.55 },
  { u: 0.71, v: 0.20, ru: 0.040, rv: 0.024, color: [24, 62, 92], strength: 0.5 },
  { u: 0.12, v: 0.34, ru: 0.030, rv: 0.020, color: [180, 226, 246], strength: 0.35 },
] as const

/**
 * 程序化「冰巨星」贴图（天王星/海王星风格）：整体近乎均匀的青蓝色，
 * 只有极低对比的纬向带和几缕被拉长的淡云，不做大陆/风暴/冰盖。
 */
function createIceGiantTexture(): THREE.CanvasTexture {
  const width = 768
  const height = 384
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(canvas)

  const image = ctx.createImageData(width, height)
  const data = image.data

  // 两极略深、赤道略亮的青蓝基色
  const pole = [30, 74, 104]
  const equator = [92, 168, 196]

  for (let y = 0; y < height; y += 1) {
    const v = (y / height) * 2 - 1
    const lat = Math.abs(v)
    for (let x = 0; x < width; x += 1) {
      const u = x / width
      const lon = u * Math.PI * 2
      // 球面采样，横向拉伸的噪声 → 细长纬向云缕
      const sx = Math.cos(lon) * 2.0 + 7.3
      const sy = v * 5.2 + 1.9

      // 极弱条带：幅度只有 ~8%，停在「看得出是气体球」的程度
      const band = Math.sin(v * Math.PI * 3.1 + (fbm(sx * 0.7, sy * 0.9, 3) - 0.5) * 0.9)
      const t = Math.pow(0.5 + 0.5 * band, 1.6) * 0.18

      // 被拉长的淡云缕：只有很轻的明暗变化
      const cloud = (fbm(sx * 1.6, sy * 0.5, 3) - 0.5) * 0.10

      const latT = 1 - lat * lat * 0.55
      let r = pole[0] + (equator[0] - pole[0]) * latT
      let g = pole[1] + (equator[1] - pole[1]) * latT
      let b = pole[2] + (equator[2] - pole[2]) * latT

      const mix = t + cloud
      r += (equator[0] - r) * mix
      g += (equator[1] - g) * mix
      b += (equator[2] - b) * mix

      // 两处长生命周期的椭圆云斑（经纬度都变化 → 自转时可见位移）
      //   纯纬向条带绕自转轴对称，转起来是看不出来的，必须靠非轴对称特征
      for (let k = 0; k < SPOTS.length; k += 1) {
        const spot = SPOTS[k]
        let du = u - spot.u
        if (du > 0.5) du -= 1
        if (du < -0.5) du += 1
        const dv = v - spot.v
        // 经向拉长（气态行星云斑沿纬向伸展）
        const e = (du * du) / (spot.ru * spot.ru) + (dv * dv) / (spot.rv * spot.rv)
        const spotMask = Math.exp(-e)
        r += (spot.color[0] - r) * spotMask * spot.strength
        g += (spot.color[1] - g) * spotMask * spot.strength
        b += (spot.color[2] - b) * spotMask * spot.strength
      }

      // 一道淡纬向带，但沿经度强弱变化（不是完整的同心环 → 转起来有变化）
      const bandMask = Math.exp(-Math.pow((v + 0.30) / 0.10, 2))
      const bandMod = 0.45 + 0.55 * fbm(sx * 0.55, sy * 0.8, 3)
      const darkBand = bandMask * bandMod
      r *= 1 - darkBand * 0.20
      g *= 1 - darkBand * 0.17
      b *= 1 - darkBand * 0.12

      // 极区再压暗一点，球体感更明确
      const shade = 1 - lat * lat * 0.12

      const idx = (y * width + x) * 4
      data[idx] = Math.max(0, Math.min(255, r * shade))
      data[idx + 1] = Math.max(0, Math.min(255, g * shade))
      data[idx + 2] = Math.max(0, Math.min(255, b * shade))
      data[idx + 3] = 255
    }
  }

  ctx.putImageData(image, 0, 0)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.anisotropy = 4
  return texture
}

/** 自转轴倾角：约 20°，让自转看起来是「斜着转」而不是绕屏幕竖轴 */
const AXIS_TILT_Z = -0.35
const AXIS_TILT_X = 0.12

function PlanetMesh({ accent, animate }: HeroPlanetProps & { animate: boolean }) {
  const spin = useRef<THREE.Group>(null)
  const map = useMemo(() => createIceGiantTexture(), [])

  useFrame((_, delta) => {
    if (!spin.current || !animate) return
    // 绕自身 Y 轴自转（外层 group 负责倾角）
    spin.current.rotation.y += Math.min(delta, 0.05) * 0.16
  })

  return (
    <group rotation={[AXIS_TILT_X, 0, AXIS_TILT_Z]}>
      <group ref={spin}>
        <mesh>
          <sphereGeometry args={[1, 72, 48]} />
          <meshStandardMaterial map={map} roughness={0.7} metalness={0.04} />
        </mesh>
      </group>
      {/* 大气边缘（不随自转，避免贴图错位观感） */}
      <mesh>
        <sphereGeometry args={[1.035, 48, 32]} />
        <meshBasicMaterial
          color={accent}
          transparent
          opacity={0.18}
          side={THREE.BackSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
    </group>
  )
}

/**
 * 首页轻量 3D 星球：冰巨星（天王星/海王星）风格、斜轴纯自转（无拖拽）。
 * 相机距离留余量：球半径 1、fov 30 → 半视角 15°，球张角 atan(1/4.3) ≈ 13.1°，完整入画。
 */
export default function HeroPlanet({ accent }: HeroPlanetProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  // 首屏不必立刻创建第二个 WebGL 上下文：等浏览器空闲再挂载 Canvas
  const [mounted, setMounted] = useState(false)
  // 星球滚出视口或标签页隐藏时停掉渲染循环（省 GPU）
  const [visible, setVisible] = useState(true)
  const [reducedMotion, setReducedMotion] = useState(false)

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    setReducedMotion(mq.matches)
    const onMq = () => setReducedMotion(mq.matches)
    mq.addEventListener('change', onMq)

    const idle = window.requestIdleCallback
      ? window.requestIdleCallback(() => setMounted(true), { timeout: 1200 })
      : window.setTimeout(() => setMounted(true), 300)

    return () => {
      mq.removeEventListener('change', onMq)
      if (window.cancelIdleCallback && typeof idle === 'number') window.cancelIdleCallback(idle)
    }
  }, [])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { threshold: 0.05 },
    )
    observer.observe(host)
    const onVisibility = () => setVisible(!document.hidden && observer.takeRecords().every((r) => r.isIntersecting))
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return (
    <div className="hero-planet" ref={hostRef}>
      {mounted ? (
        <Canvas
          dpr={[1, 1.6]}
          frameloop={visible ? 'always' : 'never'}
          camera={{ position: [0, 0, 4.3], fov: 30 }}
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        >
          <ambientLight intensity={0.5} />
          <directionalLight position={[-2.4, 1.6, 2.6]} intensity={2.2} />
          <directionalLight position={[2.6, -1.0, -2.0]} intensity={0.4} color="#7dd3fc" />
          <PlanetMesh accent={accent} animate={!reducedMotion} />
        </Canvas>
      ) : (
        <div className="hero-planet-fallback" aria-hidden="true" />
      )}
    </div>
  )
}
