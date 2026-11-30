import { useMemo, useRef } from 'react'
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
 * 程序化「气态巨行星」贴图：纬向条带 + 湍流扰动 + 一枚风暴斑 + 黯淡纹线。
 * 刻意不做大陆/海岸/冰盖，避免像地球；条带对比度高，自转时动效清晰。
 */
function createGasGiantTexture(): THREE.CanvasTexture {
  const width = 1024
  const height = 512
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(canvas)

  const image = ctx.createImageData(width, height)
  const data = image.data

  // 条带调的两种基色：深靛蓝 ↔ 淡紫青
  const deep = [38, 30, 74]
  const light = [158, 146, 216]

  for (let y = 0; y < height; y += 1) {
    const v = (y / height) * 2 - 1
    const lat = Math.abs(v)
    for (let x = 0; x < width; x += 1) {
      const u = x / width
      // 球面采样：让条带在球上不出现极点挤压纹
      const lon = u * Math.PI * 2
      const sx = Math.cos(lon) * 2.6 + 5.1
      const sy = v * 2.6 + 3.4

      // 纬向条带 + 湍流让它不是死板的等高线
      const turb = fbm(sx * 1.1, sy * 3.4, 4) - 0.5
      const band = Math.sin(v * Math.PI * 6.4 + turb * 4.2)
      const t = smooth(0.5 + 0.5 * band)

      let r = deep[0] + (light[0] - deep[0]) * t
      let g = deep[1] + (light[1] - deep[1]) * t
      let b = deep[2] + (light[2] - deep[2]) * t

      // 细亮纹（条带交界处的高光）
      const hair = Math.max(0, band - 0.88) / 0.12
      r += hair * 52
      g += hair * 46
      b += hair * 44

      // 一条更暗的纬向暗带，增加层次
      const darkBand = Math.exp(-Math.pow((v + 0.34) / 0.06, 2))
      r *= 1 - darkBand * 0.42
      g *= 1 - darkBand * 0.42
      b *= 1 - darkBand * 0.42

      // 风暴斑：暖色椭圆，稍微被条带拉扯成长条
      const du = ((u - 0.63 + 1) % 1) - 0.5
      const dv = v + 0.18
      const storm = Math.exp(-((du * du) / 0.0022 + (dv * dv) / 0.0068))
      r = r + (246 - r) * storm * 0.85
      g = g + (166 - g) * storm * 0.75
      b = b + (138 - b) * storm * 0.7

      // 两极略暗，增强球体体积感
      const shade = 1 - lat * lat * 0.22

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

function PlanetMesh({ accent }: HeroPlanetProps) {
  const spin = useRef<THREE.Group>(null)
  const map = useMemo(() => createGasGiantTexture(), [])

  useFrame((_, delta) => {
    if (!spin.current) return
    // 绕自身 Y 轴自转（外层 group 负责倾角）
    spin.current.rotation.y += Math.min(delta, 0.05) * 0.16
  })

  return (
    <group rotation={[AXIS_TILT_X, 0, AXIS_TILT_Z]}>
      <group ref={spin}>
        <mesh>
          <sphereGeometry args={[1, 72, 48]} />
          <meshStandardMaterial map={map} roughness={0.86} metalness={0.04} />
        </mesh>
      </group>
      {/* 大气边缘（不随自转，避免贴图错位观感） */}
      <mesh>
        <sphereGeometry args={[1.035, 48, 32]} />
        <meshBasicMaterial
          color={accent}
          transparent
          opacity={0.13}
          side={THREE.BackSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
    </group>
  )
}

/**
 * 首页轻量 3D 星球：气态巨行星风格、斜轴纯自转（无拖拽）。
 * 相机距离留余量：球半径 1、fov 30 → 半视角 15°，球张角 atan(1/4.3) ≈ 13.1°，完整入画。
 */
export default function HeroPlanet({ accent }: HeroPlanetProps) {
  return (
    <div className="hero-planet">
      <Canvas
        dpr={[1, 1.6]}
        camera={{ position: [0, 0, 4.3], fov: 30 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      >
        <ambientLight intensity={0.5} />
        <directionalLight position={[-2.4, 1.6, 2.6]} intensity={2.2} />
        <directionalLight position={[2.6, -1.0, -2.0]} intensity={0.4} color="#7dd3fc" />
        <PlanetMesh accent={accent} />
      </Canvas>
    </div>
  )
}
