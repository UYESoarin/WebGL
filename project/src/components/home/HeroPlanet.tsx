import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame } from '@react-three/fiber'

interface HeroPlanetProps {
  accent: string
}

/**
 * 首页轻量 3D 星球（Sprint E3，先用纯球体占位）。
 *
 * 交互：在最上层放一个透明的拖拽层接管指针事件——不依赖 R3F 的射线拾取，
 *   也不会被 Canvas 的 rounded-corner / 合成层裁剪影响。
 * 行为：按住拖动旋转；松手后保留惯性，并叠加缓慢自动自转。
 */
function PlanetMesh({ accent }: HeroPlanetProps) {
  const group = useRef<THREE.Group>(null)

  useFrame((_, delta) => {
    if (!group.current) return
    const dt = Math.min(delta, 0.05)
    group.current.rotation.y += dt * 0.18
  })

  return (
    <group ref={group}>
      <mesh>
        <sphereGeometry args={[1, 64, 48]} />
        <meshStandardMaterial color="#2f6b86" roughness={0.82} metalness={0.08} />
      </mesh>
      {/* 大气边缘：BackSide + 加色，给球一点体积感 */}
      <mesh>
        <sphereGeometry args={[1.03, 48, 32]} />
        <meshBasicMaterial
          color={accent}
          transparent
          opacity={0.16}
          side={THREE.BackSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
    </group>
  )
}

export default function HeroPlanet({ accent }: HeroPlanetProps) {
  const dragRef = useRef<HTMLDivElement>(null)
  const drag = useRef({ active: false, x: 0, y: 0, vx: 0, vy: 0 })
  const spin = useRef({ x: 0, y: 0 })

  useEffect(() => {
    const el = dragRef.current
    if (!el) return

    const onPointerDown = (e: PointerEvent) => {
      drag.current.active = true
      drag.current.x = e.clientX
      drag.current.y = e.clientY
      drag.current.vx = 0
      drag.current.vy = 0
      el.setPointerCapture(e.pointerId)
    }
    const onPointerMove = (e: PointerEvent) => {
      if (!drag.current.active) return
      const dx = e.clientX - drag.current.x
      const dy = e.clientY - drag.current.y
      drag.current.x = e.clientX
      drag.current.y = e.clientY
      drag.current.vx = dx * 0.006
      drag.current.vy = dy * 0.004
      spin.current.y += drag.current.vx
      spin.current.x = Math.max(-1.0, Math.min(1.0, spin.current.x + drag.current.vy))
    }
    const onPointerUp = (e: PointerEvent) => {
      drag.current.active = false
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
    }

    el.addEventListener('pointerdown', onPointerDown)
    el.addEventListener('pointermove', onPointerMove)
    el.addEventListener('pointerup', onPointerUp)
    el.addEventListener('pointercancel', onPointerUp)
    return () => {
      el.removeEventListener('pointerdown', onPointerDown)
      el.removeEventListener('pointermove', onPointerMove)
      el.removeEventListener('pointerup', onPointerUp)
      el.removeEventListener('pointercancel', onPointerUp)
    }
  }, [])

  return (
    <div className="hero-planet">
      <Canvas
        dpr={[1, 1.6]}
        camera={{ position: [0, 0, 3.2], fov: 32 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      >
        <ambientLight intensity={0.45} />
        <directionalLight position={[-2.2, 1.6, 2.4]} intensity={2.2} />
        <directionalLight position={[2.4, -1.2, -1.8]} intensity={0.35} color="#7dd3fc" />
        <PlanetMesh accent={accent} />
      </Canvas>
      <div
        ref={dragRef}
        className="hero-planet-drag"
        aria-hidden
      />
    </div>
  )
}
