import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { MOUSE } from 'three'
import type { ElementRef } from 'react'
import type { SceneCameraConfig } from '../types/scene'
import { cameraHandle } from './camera'

type OrbitControlsImpl = ElementRef<typeof OrbitControls>

interface CameraControllerProps {
  config: SceneCameraConfig
  /** 展台半边长：决定「能退多远」看整个展品 */
  stageRadius: number
}

/**
 * 展台相机（Phase 4）：
 *   - 左键旋转 / 中键、右键平移 / 滚轮缩放（Blender 习惯）
 *   - 不限制俯仰角：可以从正上方俯视，也可以转到地平线以下看展台侧面
 *   - 复位 = 直接跳回初始机位（初版先不做缓动）
 */
export default function CameraController({
  config,
  stageRadius,
}: CameraControllerProps) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null)
  const camera = useThree((s) => s.camera)

  // 每个场景可覆写视场角：近景构图用更大 fov，退远看全貌用默认 42
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera
    const fov = config.fov ?? 42
    if (Math.abs(cam.fov - fov) < 0.01) return
    cam.fov = fov
    cam.updateProjectionMatrix()
  }, [camera, config.fov])

  // 「能退多远」：至少能退到看清整个展台
  const maxDistance = useMemo(
    () => Math.max(config.maxDistance, stageRadius * 2.6),
    [config.maxDistance, stageRadius],
  )

  // 直接落位：复位 / 切场景 / 首次挂载都用它
  const applyView = useCallback(
    (position: readonly [number, number, number], target: readonly [number, number, number]) => {
      const controls = controlsRef.current
      camera.position.set(...position)
      if (!controls) return
      controls.target.set(...target)
      controls.enabled = true
      controls.update()
    },
    [camera],
  )

  useEffect(() => {
    applyView(config.position, config.target)
  }, [applyView, config.position, config.target])

  // 把控制接口暴露给 DOM 层（HUD 按钮 / R 键）
  useEffect(() => {
    cameraHandle.current = {
      reset: () => applyView(config.position, config.target),
      setView: (view) => applyView(view.position, view.target),
      getTarget: (out) => {
        const controls = controlsRef.current
        if (!controls) return false
        out.copy(controls.target)
        return true
      },
    }
    return () => {
      cameraHandle.current = null
    }
  }, [applyView, config.position, config.target])

  useFrame(() => {
    // 阻尼需要逐帧 update
    controlsRef.current?.update()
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
      minPolarAngle={0.001}
      maxPolarAngle={Math.PI - 0.001}
    />
  )
}
