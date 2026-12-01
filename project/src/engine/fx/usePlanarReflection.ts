import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { Quality } from '../../types/scene'

/**
 * 平面反射（planar reflection）——ROADMAP R2-C3 / R2-N4。
 *
 * 做法：每帧把相机沿水平面镜像，隐藏「接收反射的那个面」后，把整个场景
 * 再渲一次到半分辨率的 RT 里；接收面在着色器里用投影坐标采样这张 RT。
 * 这是游戏里最常见的「水面/湿地倒影」实现（多一次场景渲染，代价明确）。
 *
 * 为什么不用 SSR：SSR 需要深度+法线通道，而本项目的 composer `multisampling`
 * 必须为 0（见 ARCHITECTURE §7），再加一个 fullscreen pass 的收益不如直接
 * 多渲一次场景——而且平面反射是解析正确的，不会有屏幕边缘丢失的问题。
 *
 * 安全阀：
 *   - `quality === 'low'` 直接关闭（强度置 0）；
 *   - URL 带 `?refl=off` 强制关闭；
 *   - 相机低于反射平面时关闭（水下仰视时镜像相机没有意义）；
 *   - RT 创建失败时静默降级为「无反射」，不影响主渲染。
 */
export interface PlanarReflectionUniforms {
  uReflection: { value: THREE.Texture | null }
  uReflMatrix: { value: THREE.Matrix4 }
  uReflStrength: { value: number }
}

interface PlanarReflectionOptions {
  /** 反射平面的世界 Y 坐标 */
  planeY: number
  quality: Quality
  /** 需要在本帧隐藏的对象（接收面自身） */
  hide: readonly React.RefObject<THREE.Object3D | null>[]
  /** 着色器 uniform（按引用写入） */
  uniforms: PlanarReflectionUniforms
  /** 最大反射强度 0–1 */
  maxStrength?: number
  /** RT 分辨率相对主画布的比例 */
  resolutionScale?: number
}

/** 1×1 黑纹理：uniform 未就绪时避免采样 null 纹理 */
const EMPTY_TEXTURE = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
EMPTY_TEXTURE.needsUpdate = true

const BIAS = new THREE.Matrix4().set(
  0.5, 0.0, 0.0, 0.5,
  0.0, 0.5, 0.0, 0.5,
  0.0, 0.0, 0.5, 0.5,
  0.0, 0.0, 0.0, 1.0,
)

export function usePlanarReflection({
  planeY,
  quality,
  hide,
  uniforms,
  maxStrength = 0.85,
  resolutionScale = 0.5,
}: PlanarReflectionOptions) {
  const gl = useThree((state) => state.gl)
  const scene = useThree((state) => state.scene)
  const camera = useThree((state) => state.camera)

  const reflectionCameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const targetRef = useRef<THREE.WebGLRenderTarget | null>(null)
  const scratch = useRef({
    mirror: new THREE.Matrix4(),
    biasProj: new THREE.Matrix4(),
    clearColor: new THREE.Color(),
  })

  const urlDisabled = useRef(false)
  const frameSkipRef = useRef(0)
  useEffect(() => {
    urlDisabled.current =
      new URLSearchParams(window.location.search).get('refl') === 'off'
    uniforms.uReflection.value = uniforms.uReflection.value ?? EMPTY_TEXTURE
  }, [uniforms])

  useEffect(() => {
    return () => {
      targetRef.current?.dispose()
      targetRef.current = null
    }
  }, [])

  useFrame(() => {
    const valid = quality !== 'low' && !urlDisabled.current && camera.position.y > planeY + 0.02
    if (!valid) {
      uniforms.uReflStrength.value = 0
      return
    }

    // 懒创建 RT：按主画布的 1/resolutionScale 分辨率
    const size = gl.getDrawingBufferSize(new THREE.Vector2())
    const width = Math.max(2, Math.floor(size.x * resolutionScale))
    const height = Math.max(2, Math.floor(size.y * resolutionScale))

    let target = targetRef.current
    if (!target) {
      target = new THREE.WebGLRenderTarget(width, height, {
        type: THREE.HalfFloatType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
      })
      target.texture.generateMipmaps = false
      targetRef.current = target
    } else if (target.width !== width || target.height !== height) {
      target.setSize(width, height)
    }

    const reflectionCamera = (reflectionCameraRef.current ??= new THREE.PerspectiveCamera())
    reflectionCamera.projectionMatrix.copy(camera.projectionMatrix)
    reflectionCamera.projectionMatrixInverse.copy(camera.projectionMatrixInverse)
    reflectionCamera.near = (camera as THREE.PerspectiveCamera).near
    reflectionCamera.far = (camera as THREE.PerspectiveCamera).far

    // 关于 y = planeY 的镜像矩阵：y' = 2*planeY - y
    const mirror = scratch.current.mirror.set(
      1, 0, 0, 0,
      0, -1, 0, 2 * planeY,
      0, 0, 1, 0,
      0, 0, 0, 1,
    )
    reflectionCamera.matrixWorld.multiplyMatrices(mirror, camera.matrixWorld)
    reflectionCamera.matrixWorldInverse.copy(reflectionCamera.matrixWorld).invert()
    reflectionCamera.matrixWorldAutoUpdate = false

    // medium 档隔帧更新倒影：静止画面几乎看不出差别，却能省掉一半额外渲染。
    // 注意必须先判断再隐藏——否则跳过帧会把接收面永久隐藏（历史上真出过这个 bug）。
    if (quality === 'medium') {
      frameSkipRef.current = (frameSkipRef.current + 1) % 2
      if (frameSkipRef.current !== 0) {
        uniforms.uReflStrength.value = maxStrength
        return
      }
    }

    // 隐藏接收面，避免它出现在自己的倒影里
    const hidden: THREE.Object3D[] = []
    for (const ref of hide) {
      const obj = ref.current
      if (obj && obj.visible) {
        obj.visible = false
        hidden.push(obj)
      }
    }

    const previousTarget = gl.getRenderTarget()
    const previousClearAlpha = gl.getClearAlpha()
    // 清屏色也要一起还原：只还原 alpha 会把主渲染的 clearColor 变成黑色，
    // 让没有背景几何的边角变成纯黑（视觉上像是「底座消失」）。
    const previousClearColor = gl.getClearColor(scratch.current.clearColor).clone()
    // 倒影渲染复用上一帧的 shadow map：否则每帧会多跑一次阴影 pass
    const previousShadowAutoUpdate = gl.shadowMap.autoUpdate
    try {
      gl.shadowMap.autoUpdate = false
      gl.setRenderTarget(target)
      gl.setClearColor(0x000000, 0)
      gl.clear(true, true, true)
      gl.render(scene, reflectionCamera)
    } catch {
      uniforms.uReflStrength.value = 0
    } finally {
      gl.shadowMap.autoUpdate = previousShadowAutoUpdate
      gl.setRenderTarget(previousTarget)
      gl.setClearColor(previousClearColor, previousClearAlpha)
      for (const obj of hidden) obj.visible = true
    }

    // 投影纹理矩阵：把世界坐标投到反射相机的 NDC，再映射到 0–1
    scratch.current.biasProj.multiplyMatrices(
      BIAS,
      reflectionCamera.projectionMatrix,
    )
    uniforms.uReflMatrix.value.multiplyMatrices(
      scratch.current.biasProj,
      reflectionCamera.matrixWorldInverse,
    )
    uniforms.uReflection.value = target.texture
    uniforms.uReflStrength.value = maxStrength
  })
}
