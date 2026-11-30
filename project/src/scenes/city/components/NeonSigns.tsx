import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { CityBuilding } from '../layout'

interface NeonSignsProps {
  buildings: CityBuilding[]
  intensity: number
}

interface SignSpec {
  position: [number, number, number]
  rotationY: number
  width: number
  height: number
  texture: number
  speed: number
  phase: number
}

/** 程序化生成 4 种霓虹招牌贴图（无外部资源，CanvasTexture）。 */
function createSignTextures(): THREE.CanvasTexture[] {
  const make = (draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) => {
    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 512
    const ctx = canvas.getContext('2d')
    if (!ctx) return new THREE.CanvasTexture(canvas)
    draw(ctx, canvas.width, canvas.height)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 2
    return texture
  }

  // ① 竖排条形灯（左右两列红/青条，中间暗底）
  const bars = make((ctx, w, h) => {
    ctx.fillStyle = '#05070d'
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 14; i += 1) {
      ctx.fillStyle = i % 3 === 0 ? '#ff3d6e' : i % 3 === 1 ? '#39e6ff' : '#ffd166'
      ctx.fillRect(22, 18 + i * 34, w - 44, 10)
    }
    ctx.strokeStyle = '#59f2ff'
    ctx.lineWidth = 6
    ctx.strokeRect(8, 8, w - 16, h - 16)
  })

  // ② 汉字/符号式招牌（几何笔画构成，避免依赖字体）
  const glyph = make((ctx, w, h) => {
    ctx.fillStyle = '#0b0614'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#ff5ad9'
    ctx.lineWidth = 16
    ctx.lineCap = 'square'
    for (let i = 0; i < 4; i += 1) {
      const y = 60 + i * 110
      ctx.beginPath()
      ctx.moveTo(50, y)
      ctx.lineTo(200, y)
      if (i % 2 === 0) {
        ctx.moveTo(70, y - 26)
        ctx.lineTo(70, y + 40)
        ctx.moveTo(180, y - 26)
        ctx.lineTo(180, y + 40)
      }
      ctx.stroke()
    }
    ctx.strokeStyle = 'rgba(120,240,255,0.5)'
    ctx.lineWidth = 4
    ctx.strokeRect(20, 20, w - 40, h - 40)
  })

  // ③ 全息网格广告（渐变底 + 横向扫描线）
  const holo = make((ctx, w, h) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, h)
    gradient.addColorStop(0, '#0a2f52')
    gradient.addColorStop(0.5, '#0d6a8a')
    gradient.addColorStop(1, '#08324a')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, w, h)
    for (let y = 0; y < h; y += 6) {
      ctx.fillStyle = 'rgba(180,255,255,0.10)'
      ctx.fillRect(0, y, w, 2)
    }
    ctx.fillStyle = 'rgba(190,255,255,0.85)'
    ctx.beginPath()
    ctx.arc(w / 2, 150, 54, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#04202e'
    ctx.beginPath()
    ctx.arc(w / 2, 150, 30, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#b8f7ff'
    ctx.fillRect(40, 300, w - 80, 18)
    ctx.fillRect(64, 350, w - 128, 12)
    ctx.fillRect(90, 392, w - 180, 8)
  })

  // ④ 暖色餐厅/商店灯箱
  const warm = make((ctx, w, h) => {
    ctx.fillStyle = '#170a04'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#ffb24d'
    ctx.lineWidth = 8
    ctx.strokeRect(14, 14, w - 28, h - 28)
    ctx.fillStyle = '#ffd9a0'
    for (let i = 0; i < 3; i += 1) {
      ctx.fillRect(40, 90 + i * 120, w - 80, 20)
    }
    ctx.fillStyle = 'rgba(255,130,60,0.75)'
    ctx.beginPath()
    ctx.arc(w / 2, h - 90, 46, 0, Math.PI * 2)
    ctx.fill()
  })

  return [bars, glyph, holo, warm]
}

/**
 * 霓虹招牌（Sprint C3）：沿主干道两侧楼房立面挂程序化贴图平面，
 * 4 张 CanvasTexture 共享，靠 instance 化平面 + 每实例动画参数控制闪烁。
 * 贴图自带暗底 + 发光图案，用加色混合，不额外开光照。
 */
export default function NeonSigns({ buildings, intensity }: NeonSignsProps) {
  const textures = useMemo(() => createSignTextures(), [])

  const signs = useMemo<SignSpec[]>(() => {
    const list: SignSpec[] = []
    buildings.forEach((b, index) => {
      const nearAvenue = Math.abs(b.x) < 22 && Math.abs(b.z) < 26
      if (!nearAvenue || b.height < 6) return
      // 面向主干道（x=0）的立面
      const facingRight = b.x > 0
      const faceX = b.x - (facingRight ? b.width / 2 + 0.12 : -b.width / 2 - 0.12)
      const signWidth = Math.min(4.6, b.width * 0.5)
      const signHeight = signWidth * 1.9
      const count = b.height > 18 ? 2 : 1
      for (let i = 0; i < count; i += 1) {
        list.push({
          position: [faceX, 3.2 + i * signHeight * 1.15, b.z],
          rotationY: facingRight ? -Math.PI / 2 : Math.PI / 2,
          width: signWidth,
          height: signHeight,
          texture: index % 4,
          speed: 0.6 + ((index * 37) % 11) * 0.12,
          phase: (index * 13) % 100,
        })
      }
    })
    return list
  }, [buildings])

  const meshes = useMemo(() => {
    return textures.map((texture) => {
      const material = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      })
      const items = signs.filter((s) => s.texture === textures.indexOf(texture))
      const geometry = new THREE.PlaneGeometry(1, 1)
      const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, items.length))
      mesh.frustumCulled = false
      const dummy = new THREE.Object3D()
      items.forEach((s, i) => {
        dummy.position.set(...s.position)
        dummy.rotation.set(0, s.rotationY, 0)
        dummy.scale.set(s.width, s.height, 1)
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
      })
      mesh.instanceMatrix.needsUpdate = true
      mesh.count = items.length
      return { mesh, material, items }
    })
  }, [signs, textures])

  const timeRef = useRef(0)
  useFrame((_, delta) => {
    timeRef.current += Math.min(delta, 0.1)
    const t = timeRef.current
    for (const { material, items } of meshes) {
      if (items.length === 0) continue
      // 整体呼吸 + 偶发断闪（用相位错开，避免所有招牌同步闪）
      const phase = (t * 1.1 + items[0].phase * 0.03) % 6.28
      const flicker = Math.sin(phase) > -0.92 ? 1 : 0.25
      material.opacity = (0.72 + 0.2 * Math.sin(t * 2.1 + items[0].speed)) * flicker * Math.min(1, intensity)
    }
  })

  useEffect(
    () => () => {
      for (const { mesh, material } of meshes) {
        mesh.geometry.dispose()
        material.dispose()
      }
      textures.forEach((t) => t.dispose())
    },
    [meshes, textures],
  )

  return (
    <group>
      {meshes.map(({ mesh }, i) => (mesh.count > 0 ? <primitive key={i} object={mesh} /> : null))}
    </group>
  )
}
