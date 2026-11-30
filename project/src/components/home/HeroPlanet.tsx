import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame } from '@react-three/fiber'

interface HeroPlanetProps {
  accent: string
}

/** 32 位整型哈希 → [0,1)，用于程序化纹理（不引入任何外部贴图资源） */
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

function fbm(x: number, y: number, octaves = 5): number {
  let sum = 0
  let amp = 0.5
  let freq = 1
  for (let i = 0; i < octaves; i += 1) {
    sum += valueNoise(x * freq, y * freq) * amp
    freq *= 2.07
    amp *= 0.5
  }
  return sum
}

/**
 * 程序化行星贴图：等距圆柱（equirectangular）布局。
 * 海洋底色 + 大陆（fBm 阈值）+ 海岸浅滩 + 两极冰盖 + 纬向云带。
 */
function createPlanetTexture(): THREE.CanvasTexture {
  const width = 1024
  const height = 512
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(canvas)

  const image = ctx.createImageData(width, height)
  const data = image.data

  for (let y = 0; y < height; y += 1) {
    // 纬度归一化到 [-1,1]：0 赤道，±1 两极
    const v = (y / height) * 2 - 1
    const lat = Math.abs(v)
    for (let x = 0; x < width; x += 1) {
      const u = x / width
      // 在球面上采样，避免极点附近的横条纹压缩失真
      const lon = u * Math.PI * 2
      const sx = Math.cos(lon) * 3.1 + 1.7
      const sy = v * 3.1 + 2.4

      const h = fbm(sx * 1.35, sy * 1.35, 5)
      const detail = fbm(sx * 4.2, sy * 4.2, 3)
      const elevation = h * 0.78 + detail * 0.22

      let r: number
      let g: number
      let b: number

      const isPolar = lat > 0.86 + (fbm(sx * 2.2, sy * 2.2, 3) - 0.5) * 0.06
      if (isPolar) {
        // 冰盖：略偏冷的白
        r = 232
        g = 240
        b = 246
      } else if (elevation > 0.545) {
        // 陆地：低处偏绿，高处偏黄褐
        const t = Math.min(1, (elevation - 0.545) / 0.26)
        r = 66 + t * 118
        g = 104 + t * 60
        b = 62 + t * 34
        // 沙漠斑块
        if (detail > 0.58) {
          r += 26
          g += 18
        }
      } else if (elevation > 0.505) {
        // 海岸浅滩
        r = 58
        g = 122
        b = 138
      } else {
        // 海洋：越深越暗，带一点青绿
        const t = Math.min(1, (0.505 - elevation) / 0.25)
        r = 26 - t * 14
        g = 86 - t * 34
        b = 118 - t * 34
      }

      // 纬向云带：让球体转起来有可读的细节
      const cloud = fbm(sx * 3.4 + 11.3, sy * 6.2 + 4.1, 4)
      const band = Math.sin(v * 9.2 + cloud * 5.0) * 0.5 + 0.5
      const cloudAmount = Math.max(0, cloud * 0.9 - 0.34) * band * 150
      r = Math.min(255, r + cloudAmount)
      g = Math.min(255, g + cloudAmount)
      b = Math.min(255, b + cloudAmount * 0.98)

      // 极区整体压暗一点，增强球体感
      const shade = 1 - lat * lat * 0.18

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

function PlanetMesh({ accent }: HeroPlanetProps) {
  const group = useRef<THREE.Group>(null)
  const map = useMemo(() => createPlanetTexture(), [])

  useFrame((_, delta) => {
    if (!group.current) return
    group.current.rotation.y += Math.min(delta, 0.05) * 0.12
  })

  return (
    <group ref={group}>
      <mesh>
        <sphereGeometry args={[1, 72, 48]} />
        <meshStandardMaterial map={map} roughness={0.92} metalness={0.02} />
      </mesh>
      {/* 大气边缘：BackSide + 加色，给球一点体积感 */}
      <mesh>
        <sphereGeometry args={[1.035, 48, 32]} />
        <meshBasicMaterial
          color={accent}
          transparent
          opacity={0.14}
          side={THREE.BackSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
    </group>
  )
}

/**
 * 首页轻量 3D 星球（纯自转，无拖拽交互）。
 * 相机距离特意留出余量：球半径 1、fov 30 → 半视角 15°，而球张角 atan(1/4.3)≈13.1°，
 * 因此球完整落在画面内且四周有一圈留白（之前 fov 32 / 距离 3.2 时球张角 17.4° > 半视角 16°，
 * 会被画布裁成「八角形」）。
 */
export default function HeroPlanet({ accent }: HeroPlanetProps) {
  return (
    <div className="hero-planet">
      <Canvas
        dpr={[1, 1.6]}
        camera={{ position: [0, 0, 4.3], fov: 30 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      >
        <ambientLight intensity={0.55} />
        <directionalLight position={[-2.4, 1.5, 2.6]} intensity={2.3} />
        <directionalLight position={[2.6, -1.0, -2.0]} intensity={0.4} color="#7dd3fc" />
        <PlanetMesh accent={accent} />
      </Canvas>
    </div>
  )
}
