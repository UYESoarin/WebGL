import type { SceneConfig } from '../../types/scene'

/**
 * 太空场景参数（plan §7.4 / instruction/05 §6 + Sprint D）。
 * 尺度基准：着色器里史瓦西半径 rs = 1，吸积盘内径 2.2、外径 9.6；
 * 相机距离 6–80（默认约 24，能同时看到盘与透镜扭曲的背景星空）。
 */
export const spaceConfig: SceneConfig = {
  camera: {
    // 太空不设底座：相机以黑洞为中心（距离比原来更远，便于从整体观察）
    position: [15, 12, 15],
    target: [0, 0, 0],
    minDistance: 6,
    maxDistance: 80,
    minPolarAngle: 0.2,
    maxPolarAngle: 1.45,
  },
  postfx: {
    bloom: { intensity: 0.5, luminanceThreshold: 0.9, luminanceSmoothing: 0.26, radius: 0.7 },
    vignette: 0.3,
    clearColor: '#010104',
  },
  params: [
    {
      key: 'diskSpeed',
      label: '吸积盘速度',
      type: 'slider',
      default: 1,
      min: 0,
      max: 3,
      step: 0.05,
      description: '开普勒差速旋转的整体速度倍率（内圈快、外圈慢）',
      group: '吸积盘',
    },
    {
      key: 'diskIntensity',
      label: '吸积盘亮度',
      type: 'slider',
      default: 1.15,
      min: 0,
      max: 2.5,
      step: 0.05,
      description: '吸积盘发光倍率（同时影响盘的透明度累积）',
      group: '吸积盘',
    },
    {
      key: 'starDensity',
      label: '星空密度',
      type: 'slider',
      default: 1,
      min: 0,
      max: 2,
      step: 0.05,
      description: '三层星场的星点数量倍率；低画质档再减少',
      group: '星空',
    },
    {
      key: 'exposure',
      label: '曝光',
      type: 'slider',
      default: 1.1,
      min: 0.4,
      max: 2.2,
      step: 0.05,
      description: '色调映射前的曝光；调高会让盘与星光更亮',
      group: '画面',
    },
    {
      key: 'stepQuality',
      label: '测地线精度',
      type: 'slider',
      default: 1,
      min: 0.4,
      max: 1.5,
      step: 0.05,
      description: '光线积分步数倍率；越高光子环与二次像越完整，也越吃性能',
      group: '画面',
    },
    {
      key: 'nebulaIntensity',
      label: '星云强度',
      type: 'slider',
      default: 0.8,
      min: 0,
      max: 2,
      step: 0.05,
      description: '背景噪声云的透明度',
      group: '星空',
    },
  ],
}
