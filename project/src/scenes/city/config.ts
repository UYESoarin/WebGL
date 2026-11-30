import type { SceneConfig } from '../../types/scene'

/**
 * 城市场景参数（plan §7.3 / instruction/04 §6）。
 * 尺度基准：主干道宽 14、长 150，楼高 5–45。
 */
export const cityConfig: SceneConfig = {
  camera: {
    position: [36, 32, 36],
    target: [0, -1, 0],
    minDistance: 10,
    maxDistance: 110,
    minPolarAngle: 0.15,
    maxPolarAngle: 1.5,
  },
  stage: {
    halfSize: 26,
    surfaceY: 0,
    groundThickness: 2.2,
    pedestalHeight: 4.5,
    pedestalColor: '#10141c',
    groundColor: '#0b1017',
    cutColor: '#1a2230',
  },
  postfx: {
    bloom: { intensity: 0.85, luminanceThreshold: 0.55, luminanceSmoothing: 0.35, radius: 0.8 },
    vignette: 0.26,
    saturation: 0.1,
    clearColor: '#04060d',
  },
  params: [
    {
      key: 'neonIntensity',
      label: '霓虹强度',
      type: 'slider',
      default: 1.2,
      min: 0,
      max: 2.5,
      step: 0.05,
      description: '窗户自发光与车道线的倍率（Bloom 尚未接入，见深化方案）',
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
      description: '车辆沿曲线前进的速度倍率',
      group: '交通',
    },
    {
      key: 'rainAmount',
      label: '雨量',
      type: 'slider',
      default: 0.45,
      min: 0,
      max: 1,
      step: 0.05,
      description: '雨滴粒子数量倍率；低画质档再减半',
      group: '天气',
    },
    {
      key: 'fogDensity',
      label: '雾浓度',
      type: 'slider',
      default: 0.005,
      min: 0.0005,
      max: 0.015,
      step: 0.0005,
      description: 'FogExp2 密度；夜城需要一定雾才有层次',
      group: '天气',
    },
  ],
}
