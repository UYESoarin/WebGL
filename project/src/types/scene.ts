import type { ComponentType } from 'react'

/** 场景唯一标识（plan §5.5） */
export type SceneId = 'underwater' | 'nature' | 'city' | 'space'

/** 画质档位（plan §10.2） */
export type Quality = 'low' | 'medium' | 'high'

/** 场景状态机（plan §5.6） */
export type SceneStatus =
  | 'idle'
  | 'loading'
  | 'entering'
  | 'active'
  | 'disposing'
  | 'error'

/** 场景默认相机配置（plan §5.5 + instruction/01 §3） */
export interface SceneCameraConfig {
  /** 初始相机位置 */
  position: [number, number, number]
  /** OrbitControls 观察目标 */
  target: [number, number, number]
  /** 最近缩放距离 */
  minDistance: number
  /** 最远缩放距离 */
  maxDistance: number
  /** 极角下限（弧度，可选，默认 0） */
  minPolarAngle?: number
  /** 极角上限（弧度，可选，默认 Math.PI） */
  maxPolarAngle?: number
}

/**
 * 展台配置（Phase 4 展示形态）：把手办模型式的两层结构写进类型——
 *   - 下层「展示平台」：薄而略宽的方板（手办底座），不跟随地形；
 *   - 上层「场景底座」：从 top 切到 bottom 的薄片，侧壁显示地层剖面，
 *     顶边可由地形高度采样跟随轮廓（山体被切开展示的截面）。
 */
export interface SceneStageConfig {
  /** 场景底座正方形半边长（世界单位）：内容按此尺寸缩放后刚好落上去 */
  halfSize: number
  /** 场景底座顶面 y（地形最低点附近） */
  top: number
  /** 场景底座底面 y；与 top 的差就是「切片厚度」，应保持很薄 */
  bottom: number
  /** 展示平台比场景底座宽出的边距 */
  platformMargin: number
  /** 展示平台厚度 */
  platformHeight: number
  /** 场景底座侧壁地层三色（上 → 下） */
  layers: [string, string, string]
  /** 平台底部光晕颜色 */
  glowColor?: string
  /** 平台底部光晕强度（0 关闭） */
  glow?: number
}

/** 共享后处理配置（Bloom → 色彩 → 暗角），按场景覆写强度 */
export interface ScenePostFxConfig {
  bloom?: {
    intensity?: number
    luminanceThreshold?: number
    luminanceSmoothing?: number
    radius?: number
  }
  /** 暗角强度 0–1 */
  vignette?: number
  brightness?: number
  contrast?: number
  saturation?: number
  /** 画布清屏色（场景不铺满时可见，例如太空） */
  clearColor?: string
}

/** 运行时性能采样（HUD 显示 + 后续画质自适应） */
export interface SceneMetrics {
  fps: number
  drawCalls: number
  triangles: number
}

export interface SceneRuntimeProps {
  active: boolean
  quality: Quality
  debugEnabled: boolean
  /** 场景参数当前值（由 HUD 参数面板写入，默认值来自各场景 config.params） */
  params: SceneParamValues
  /** 展台规格：太空这类无底座的场景为 undefined */
  stage?: SceneStageConfig
  /** 场景内容就绪后回调，驱动 entering→active */
  onReady?: () => void
  /** 场景内部错误上报 */
  onError?: (error: Error) => void
  /** 性能采样回调（约 2Hz，SceneViewport 内的 MetricsProbe 提供） */
  onMetrics?: (metrics: SceneMetrics) => void
}

/** 场景元数据 + 动态加载函数（plan §5.5，避免 UI 写死四个场景） */
export interface SceneMeta {
  id: SceneId
  /** 卡片/航线顺序 */
  order: number
  title: string
  subtitle: string
  description: string
  /** 技术标签（首页/切换器展示演示的技术点） */
  tags: readonly string[]
  /** 占位缩略图路径 */
  thumbnail: string
  /** 主题色 */
  accent: string
  camera: SceneCameraConfig
  /** 展台规格；无底座场景（太空）可省略 */
  stage?: SceneStageConfig
  /** 共享后处理强度 */
  postfx: ScenePostFxConfig
  /** 场景参数 schema（HUD 参数面板据此渲染控件） */
  params: SceneParamSchema[]
  /** 动态 import 场景模块；返回 default 为场景组件 */
  load: () => Promise<{ default: ComponentType<SceneRuntimeProps> }>
}

/** 单个参数值（plan §20） */
export type SceneParamValue = number | boolean | string

/** 场景参数集合：key 对应 SceneParamSchema.key */
export type SceneParamValues = Readonly<Record<string, SceneParamValue>>

/** 参数控件类型（plan §20） */
export type SceneParamType = 'slider' | 'toggle' | 'select' | 'preset'

/** 参数 schema（plan §20；HUD 参数面板按此渲染 slider/toggle/select） */
export interface SceneParamSchema {
  key: string
  label: string
  type: SceneParamType
  default: SceneParamValue
  min?: number
  max?: number
  step?: number
  unit?: string
  /** type === 'select' 时的选项 */
  options?: readonly { value: string; label: string }[]
  description?: string
  group?: string
}

/** 每个场景 config 的导出契约（instruction/07 §17.3） */
export interface SceneConfig {
  camera: SceneCameraConfig
  /** 展台规格：无底座场景（太空）可省略 */
  stage?: SceneStageConfig
  /** 后处理强度：统一由 SceneViewport 应用 */
  postfx: ScenePostFxConfig
  /** 每场景 ≥2 项（plan §7 验收）；无参数时可留空数组 */
  params: SceneParamSchema[]
}
