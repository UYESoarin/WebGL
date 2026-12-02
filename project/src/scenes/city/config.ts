import type { SceneConfig } from '../../types/scene'
import { CITY_HALF } from './roadPlan'

/**
 * 城市场景参数（V2-C 重做）。
 *
 * 尺度基准（作者尺度，会被 k = halfSize / CITY_HALF 缩放到展台）：
 *   - 展台/场景半径 CITY_HALF = 20，展台 halfSize = 11；
 *   - 地面单行道宽 9、贴着 +z/+x 两条边绕一个内圆角（内 7.5 / 外 6），人行道 5.5；
 *   - 全息车道宽 8、抬高 14、沿 z 通长；
 *   - 三栋楼铺满街区并四边贴边（塔 96 高 > 办公 52 > 商业 26），占地比 41%。
 */
export const cityConfig: SceneConfig = {
  camera: {
    // 机位放在道路进场的对角一端，沿道路看过去：先看到车、再看到转角与楼群
    // 默认机位贴合验收截图：从道路进场一端（+x/+z 象限）斜俯视，距离约 42、
    // 仰角约 28°，画面下半是展台与 L 形道路、上半被三栋楼占满（塔顶出画）。
    position: [24, 20, 28],
    target: [-2, 13, -2],
    minDistance: 8,
    maxDistance: 180,
    minPolarAngle: 0.15,
    maxPolarAngle: 1.5,
  },
  stage: {
    halfSize: 11,
    surfaceY: 0,
    groundThickness: 2,
    pedestalHeight: 3.4,
    pedestalColor: '#10141c',
    groundColor: '#0b1017',
    cutColor: '#1a2230',
    edgeSegments: 96,
  },
  // 效果层：雨夜霓虹需要 Bloom，但阈值抬高、强度压低，避免窗格过曝成白团
  postfx: {
    bloom: { intensity: 0.42, luminanceThreshold: 1.25, luminanceSmoothing: 0.32, radius: 0.7 },
    vignette: 0.26,
    saturation: 0.08,
    clearColor: '#04060b',
    dof: { focusRange: 26, bokehScale: 2.4, targetY: 18 },
  },
  params: [
    {
      key: 'neonIntensity',
      label: '霓虹强度',
      type: 'slider',
      default: 1.1,
      min: 0,
      max: 2.5,
      step: 0.05,
      description: '窗户自发光、招牌与车道线的整体倍率',
      group: '霓虹',
    },
    {
      key: 'trafficSpeed',
      label: '交通速度',
      type: 'slider',
      default: 1,
      min: 0,
      max: 3,
      step: 0.05,
      description: '车辆与飞行器沿道路推进的速度倍率（0 = 停住）',
      group: '交通',
    },
    {
      key: 'rainAmount',
      label: '雨量',
      type: 'slider',
      default: 0.3,
      min: 0,
      max: 1,
      step: 0.05,
      description: '雨丝密度倍率；低画质档自动减半',
      group: '天气',
    },
    {
      key: 'wetness',
      label: '积水范围',
      type: 'slider',
      default: 0.85,
      min: 0,
      max: 1,
      step: 0.05,
      description: '路面积水遮罩的覆盖范围与反光强度（0 = 干燥路面）',
      group: '霓虹',
    },
    {
      key: 'fogDensity',
      label: '雾浓度',
      type: 'slider',
      default: 0.016,
      min: 0.002,
      max: 0.05,
      step: 0.002,
      description: 'FogExp2 密度；夜城需要一定雾才有层次（雾色偏蓝灰，越大远景越「糊」）',
      group: '天气',
    },
    {
      key: 'dofStrength',
      label: '景深强度',
      type: 'slider',
      default: 2.6,
      min: 0,
      max: 4,
      step: 0.1,
      description: '虚化半径：0 等于关闭，越大远景越糊',
      group: '画面',
    },
    {
      key: 'dofRange',
      label: '清晰范围',
      type: 'slider',
      default: 20,
      min: 6,
      max: 48,
      step: 1,
      description: '以视线落点为中心保持清晰的世界距离',
      group: '画面',
    },
  ],
}

export const cityMeta = {
  title: '未来科技城市',
  subtitle: 'City',
  description: '雨夜近未来街区：贴边道路与全息车道、三栋幕墙高楼、霓虹招牌与湿地反光。',
  tags: ['曲线道路', '差异化车流', '全息屏', '积水反射'],
  accent: '#c084fc',
} as const

/** 交给场景组件使用的作者尺度常量（保持单点定义） */
export const CITY_AUTHORED_HALF = CITY_HALF
