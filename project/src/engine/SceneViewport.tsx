import { useMemo } from 'react'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import type { ComponentType } from 'react'
import { sceneRegistry } from '../app/sceneRegistry'
import CameraController from './CameraController'
import MetricsProbe from './MetricsProbe'
import ScenePostFx from './fx/ScenePostFx'
import ViewportEnvironment from './ViewportEnvironment'
import type {
  Quality,
  SceneId,
  SceneMetrics,
  SceneParamValues,
  SceneRuntimeProps,
} from '../types/scene'

/** 视口公共渲染设置（稳定引用，避免每次 render 重建触发 R3F 重应用） */
const VIEWPORT_CAMERA = { fov: 42, near: 0.1, far: 600 }
const VIEWPORT_GL = {
  antialias: true,
  powerPreference: 'high-performance',
} as const

interface SceneViewportProps {
  sceneId: SceneId
  component: ComponentType<SceneRuntimeProps> | null
  quality: Quality
  debugEnabled: boolean
  params: SceneParamValues
  onReady: () => void
  onError: (error: Error) => void
  onMetrics?: (metrics: SceneMetrics) => void
}

/**
 * 唯一共享 Canvas（plan §5.3 / FR-05）：四个场景复用同一个渲染视口。
 *
 * Phase 4 起它是「展览箱」的取景器：
 *   - 相机位置不在 Canvas 的 camera prop 上（避免被当作响应式 props 反复重置），
 *     统一由 CameraController 依据当前场景 config 设置；
 *   - 展台由各场景自己渲染（需要地形高度做侧壁轮廓），这里只负责相机、
 *     性能探针与共享后处理链。
 */
export default function SceneViewport({
  sceneId,
  component: SceneComponent,
  quality,
  debugEnabled,
  params,
  onReady,
  onError,
  onMetrics,
}: SceneViewportProps) {
  const meta = sceneRegistry[sceneId]
  // 调试开关：?env=off 关掉程序化 IBL（环境反射会整体抬高材质亮度）
  const envDisabled = new URLSearchParams(window.location.search).get('env') === 'off'

  // dpr 分档：低画质渲染分辨率降低，换取帧率稳定
  const dpr = useMemo<[number, number]>(
    () => (quality === 'low' ? [0.75, 1] : [1, 2]),
    [quality],
  )

  // 排查开关（二分后处理链）：
  //   ?fx=off            完全跳过整条链
  //   ?fx=bloom          只关闭 Bloom
  //   ?fx=color          只关闭亮度/对比/饱和度
  //   ?fx=vignette       只关闭暗角
  //   ?fx=msaa           只关闭多重采样
  //   ?fx=smaa           只关闭 SMAA 抗锯齿
  //   ?fx=dof            只关闭景深
  // 可组合，如 ?fx=bloom,msaa。正式使用时可保留（无副作用）。
  const fxDisabled = useMemo(() => {
    const raw = new URLSearchParams(window.location.search).get('fx')
    if (!raw) return new Set<string>()
    const parts = raw.split(',').map((s) => s.trim()).filter(Boolean)
    if (parts.includes('off') || parts.includes('all')) {
      return new Set(['all', 'bloom', 'color', 'vignette', 'msaa', 'smaa', 'dof'])
    }
    return new Set(parts)
  }, [])

  const postFxEnabled = !fxDisabled.has('all')

  // 景深的两个参数做成场景参数（参数面板可调）：
  //   dofStrength → bokehScale（虚化半径，越大越虚）
  //   dofRange    → focusRange（清晰带宽度，世界单位）
  const dofBokeh = typeof params.dofStrength === 'number' ? params.dofStrength : undefined
  const dofRangeParam = typeof params.dofRange === 'number' ? params.dofRange : undefined

  // 二分时按需裁剪后处理配置（不破坏原 config 对象）
  const postFxConfig = useMemo(() => {
    const base = meta.postfx
    const tuned = base.dof
      ? {
          ...base.dof,
          bokehScale: dofBokeh ?? base.dof.bokehScale,
          focusRange: dofRangeParam ?? base.dof.focusRange,
        }
      : undefined
    if (fxDisabled.size === 0) {
      return tuned ? { ...base, dof: tuned } : base
    }
    return {
      ...base,
      bloom: fxDisabled.has('bloom') ? undefined : base.bloom,
      brightness: fxDisabled.has('color') ? 0 : base.brightness,
      contrast: fxDisabled.has('color') ? 0 : base.contrast,
      saturation: fxDisabled.has('color') ? 0 : base.saturation,
      vignette: fxDisabled.has('vignette') ? 0 : base.vignette,
      dof: fxDisabled.has('dof') ? undefined : tuned,
    }
  }, [meta.postfx, fxDisabled, dofBokeh, dofRangeParam])

  return (
    <Canvas
      className="scene-canvas"
      shadows
      dpr={dpr}
      gl={VIEWPORT_GL}
      camera={VIEWPORT_CAMERA}
      onCreated={({ gl }) => {
        // 画布清屏色：场景没铺满的地方（太空）看到的是这个颜色
        gl.setClearColor(new THREE.Color(meta.postfx.clearColor ?? '#05070c'), 1)
      }}
    >
      {/* ?env=off 可关闭程序化 IBL，用于判断「材质变亮/发灰」是否来自环境反射 */}
      {!envDisabled && <ViewportEnvironment quality={quality} />}
      <CameraController config={meta.camera} stageRadius={meta.stage?.halfSize ?? 20} />
      <MetricsProbe onMetrics={onMetrics} />
      {SceneComponent && (
        <SceneComponent
          active
          quality={quality}
          debugEnabled={debugEnabled}
          params={params}
          stage={meta.stage}
          onReady={onReady}
          onError={onError}
        />
      )}
      {postFxEnabled && (
        <ScenePostFx
          config={postFxConfig}
          quality={quality}
          smaa={!fxDisabled.has('smaa')}
          dof={!fxDisabled.has('dof')}
        />
      )}
    </Canvas>
  )
}
