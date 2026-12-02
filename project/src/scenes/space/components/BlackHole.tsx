import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import type { Quality } from '../../../types/scene'
import {
  BLACK_HOLE_FRAGMENT,
  BLACK_HOLE_VERTEX,
  createBlackHoleUniforms,
} from '../shaders/blackHole'

interface BlackHoleProps {
  active: boolean
  /** 吸积盘旋转速度倍率 */
  diskSpeed: number
  /** 吸积盘亮度倍率 */
  diskIntensity: number
  /** 星空密度倍率 */
  starDensity: number
  /** 星云/银河带强度 */
  nebulaIntensity: number
  /** 星点闪烁速度倍率 */
  twinkleSpeed: number
  /** 曝光 */
  exposure: number
  /** 引力透镜强度倍率（1 = 物理值） */
  lensing: number
  /** 多普勒增亮强度倍率（1 = 物理值，0 = 关闭） */
  doppler: number
  /** 光子环亮度倍率 */
  ring: number
  /** 光子环粗细（相对 RS） */
  ringWidth: number
  /** 光子环半径倍率（1 = 物理临界值） */
  ringScale: number
  /** 步数质量（1 = 默认） */
  stepQuality: number
  quality: Quality
}

/** 各画质档的测地线最大步数（步数越多，绕行圈数/光子环越完整，也越贵） */
const STEP_LIMIT: Record<Quality, number> = {
  low: 80,
  medium: 130,
  high: 180,
}

/**
 * 黑洞：全屏测地线追踪（见 shaders/blackHole.ts 的推导说明）。
 *
 * 用一个覆盖整个屏幕的四边形承载 ShaderMaterial：
 *   - `frustumCulled = false` + `depthTest/depthWrite = false`，
 *     `renderOrder = -1000` 让它先画、且不参与深度；
 *   - 每帧把相机世界矩阵、投影逆矩阵、相机位置写进 uniform，
 *     所以 OrbitControls 拖动/缩放时透镜效果会实时变化。
 */
const GEOMETRY = new THREE.PlaneGeometry(2, 2)
GEOMETRY.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6)

export default function BlackHole({
  active,
  diskSpeed,
  diskIntensity,
  starDensity,
  nebulaIntensity,
  twinkleSpeed,
  exposure,
  lensing,
  doppler,
  ring,
  ringWidth,
  ringScale,
  stepQuality,
  quality,
}: BlackHoleProps) {
  const camera = useThree((s) => s.camera)
  const uniforms = useMemo(createBlackHoleUniforms, [])

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: BLACK_HOLE_VERTEX,
        fragmentShader: BLACK_HOLE_FRAGMENT,
        uniforms,
        depthTest: false,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }),
    [uniforms],
  )

  useEffect(() => {
    const maxSteps = Math.round(STEP_LIMIT[quality] * Math.max(0.35, stepQuality))
    uniforms.uMaxSteps.value = maxSteps
  }, [uniforms, quality, stepQuality])

  useEffect(() => {
    uniforms.uDiskSpeed.value = diskSpeed
    uniforms.uDiskIntensity.value = diskIntensity
    uniforms.uStarDensity.value = starDensity
    uniforms.uNebula.value = nebulaIntensity
    uniforms.uTwinkleSpeed.value = twinkleSpeed
    uniforms.uExposure.value = exposure
    uniforms.uLensing.value = lensing
    uniforms.uDoppler.value = doppler
    uniforms.uRing.value = ring
    uniforms.uRingWidth.value = ringWidth
    uniforms.uRingScale.value = ringScale
  }, [uniforms, diskSpeed, diskIntensity, starDensity, nebulaIntensity, twinkleSpeed, exposure, lensing, doppler, ring, ringWidth, ringScale])

  useFrame((_, delta) => {
    if (!active) return
    uniforms.uTime.value += Math.min(delta, 0.05)
    // 相机矩阵每帧同步：OrbitControls 的阻尼会让相机持续微动
    uniforms.uCameraPosition.value.copy(camera.position)
    uniforms.uCameraMatrixWorld.value.copy(camera.matrixWorld)
    uniforms.uProjectionInverse.value.copy(camera.projectionMatrixInverse)
  })

  return <mesh geometry={GEOMETRY} material={material} frustumCulled={false} renderOrder={-1000} />
}
