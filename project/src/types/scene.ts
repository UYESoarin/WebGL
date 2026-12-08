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
  /** 透视相机视场角（度，可选，默认 42）：近景构图可适当放大 */
  fov?: number
}

/**
 * 展台配置（博物馆展台形态）：把场景当成「放在方形展台上的地形切片」。
 *
 * 结构自下而上：
 *   - 正方体底座（pedestal）：完整实心方块，纯粹的主角台，先做纯色；
 *   - 地基切片（ground）：很薄的一层，地表以上是内容，地表以下是「被底座切开」的剖面；
 *   - 内容按 halfSize / 作者尺度 整体缩放后坐落地基上。
 */
export interface SceneStageConfig {
  /** 正方形半边长（世界单位）：底座与地基范围一致 */
  halfSize: number
  /** 地表基准高度（局部起伏都相对它） */
  surfaceY: number
  /** 地基切片厚度：保持很薄，只有地形隆起处才会露出更多剖面 */
  groundThickness: number
  /** 正方体底座高度 */
  pedestalHeight: number
  /** 底座纯色（博物馆展台） */
  pedestalColor: string
  /** 地表纯色（后续再换材质/贴花） */
  groundColor: string
  /** 地基截面色：略深，读得出「地下被切开」 */
  cutColor: string
  /**
   * 地基侧壁沿边的分段数：应与地形网格沿边的分段数一致，
   * 否则侧壁上缘与地形边缘会错开、出现透光细缝。
   */
  edgeSegments?: number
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
  /** 电影调色：色散 / 胶片颗粒（MOTHLIGHT 的 Grade 简化版） */
  grade?: {
    dispersion?: number
    grain?: number
  }
  brightness?: number
  contrast?: number
  saturation?: number
  /** 画布清屏色（场景不铺满时可见，例如太空） */
  clearColor?: string
  /**
   * 景深（微缩景观的「移轴感」）：只有展台那种有纵深、有背景的场景才开。
   *
   * 焦平面自动对准 `targetY` 处的世界原点——相机绕展台转动、推拉时，
   * postprocessing 每帧用「相机到 target 的距离」更新 `focusDistance`，
   * 所以观者永远对得上焦。`focusRange` 是以世界单位计的清晰带宽度：
   * 太小会把展台本体也虚掉，太大则景深不明显。
   */
  dof?: {
    /** 清晰带宽度（世界单位），默认 26 */
    focusRange?: number
    /** 弥散圆强度，越大越虚，默认 1.6 */
    bokehScale?: number
    /** 焦平面世界坐标 Y，默认 0（=展台顶面上方一点） */
    targetY?: number
  }
  /**
   * 绘画感后期（N5）：按局部方差把「平坦面」抹成大片笔触、保留结构线。
   * 只给需要动画电影质感的场景开（目前是自然）。
   */
  painterly?: {
    /** 0 = 关闭，1 = 最强，默认 0.6 */
    strength?: number
    /** 笔刷半径（像素），默认 1.9 */
    brush?: number
  }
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
  /** 共享后处理强度；省略 = 该场景不接后处理链 */
  postfx?: ScenePostFxConfig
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
  /** 后处理强度：统一由 SceneViewport 应用；省略 = 该场景不接后处理链 */
  postfx?: ScenePostFxConfig
  /** 每场景 ≥2 项（plan §7 验收）；无参数时可留空数组 */
  params: SceneParamSchema[]
}
