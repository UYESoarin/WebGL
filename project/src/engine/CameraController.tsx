import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { MOUSE } from 'three'
import type { ElementRef } from 'react'
import type { SceneCameraConfig } from '../types/scene'
import { cameraHandle } from './camera'

type OrbitControlsImpl = ElementRef<typeof OrbitControls>

/** 回位/切机位过渡时长（秒） */
const TRANSITION_SECONDS = 0.9

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

interface CameraControllerProps {
  config: SceneCameraConfig
  /** 展台半边长：决定「能退多远」看整个展箱 */
  stageRadius: number
}

/**
 * 展箱相机（Phase 4）：
 *   - 左键旋转 / 中键、右键平移 / 滚轮缩放（Blender 习惯）
 *   - 把场景当成展品：极角放宽到可俯视、可平视，最远距离按展台尺寸放大，
 *     这样绕轨道后退就能看到正方形底座与展箱棱线
 *   - 切换场景 / 点「重置视角」时用 0.9s 缓动过渡，而不是瞬移
 */
export default function CameraController({
  config,
  stageRadius,
}: CameraControllerProps) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null)
  const camera = useThree((s) => s.camera)
  const mounted = useRef(false)

  const transition = useRef<{
    fromPosition: THREE.Vector3
    fromTarget: THREE.Vector3
    toPosition: THREE.Vector3
    toTarget: THREE.Vector3
    t: number
  } | null>(null)

  // 自由环绕：最远距离至少能看到整个展箱（2.9 倍半边长留出构图余量）
  const maxDistance = useMemo(
    () => Math.max(config.maxDistance, stageRadius * 2.9),
    [config.maxDistance, stageRadius],
  )

  const startTransition = useCallback(
    (position: readonly [number, number, number], target: readonly [number, number, number]) => {
      const controls = controlsRef.current
      transition.current = {
        fromPosition: camera.position.clone(),
        fromTarget: controls ? controls.target.clone() : new THREE.Vector3(),
        toPosition: new THREE.Vector3(...position),
        toTarget: new THREE.Vector3(...target),
        t: 0,
      }
    },
    [camera],
  )

  // 首次挂载直接落位（避免开场看到默认相机原点），之后切换场景走过渡
  useEffect(() => {
    const controls = controlsRef.current
    if (!mounted.current) {
      mounted.current = true
      camera.position.set(...config.position)
      if (controls) {
        controls.target.set(...config.target)
        controls.update()
      }
      return
    }
    startTransition(config.position, config.target)
  }, [camera, config, startTransition])

  // 把控制接口暴露给 DOM 层（HUD 按钮 / R 键）
  useEffect(() => {
    cameraHandle.current = {
      reset: () => startTransition(config.position, config.target),
      setView: (view) => startTransition(view.position, view.target),
    }
    return () => {
      cameraHandle.current = null
    }
  }, [config.position, config.target, startTransition])

  useFrame((_, delta) => {
    const controls = controlsRef.current
    if (!controls) return

    const activeTransition = transition.current
    if (activeTransition) {
      activeTransition.t += Math.min(delta, 0.1) / TRANSITION_SECONDS
      const eased = easeInOutCubic(Math.min(1, activeTransition.t))
      camera.position.lerpVectors(
        activeTransition.fromPosition,
        activeTransition.toPosition,
        eased,
      )
      controls.target.lerpVectors(
        activeTransition.fromTarget,
        activeTransition.toTarget,
        eased,
      )
      controls.enabled = false
      if (activeTransition.t >= 1) {
        transition.current = null
        controls.enabled = true
        controls.update()
      }
      return
    }

    // 阻尼需要逐帧 update；这里不重建 controls，只推进它
    controls.update()
  })

  return (
    <OrbitControls
      ref={controlsRef}
      enableDamping
      dampingFactor={0.08}
      mouseButtons={{
        LEFT: MOUSE.ROTATE,
        MIDDLE: MOUSE.PAN,
        RIGHT: MOUSE.PAN,
      }}
      minDistance={config.minDistance}
      maxDistance={maxDistance}
      // 展箱：允许接近俯视，但不钻到底座下方
      minPolarAngle={0.12}
      maxPolarAngle={Math.min(config.maxPolarAngle ?? 1.52, 1.52)}
    />
  )
}
