import type { SceneConfig } from '../../types/scene'
import { CITY_HALF } from './scale'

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
    // 机位在 +x/+z 象限斜俯视：水平距离 38.9、高差 18.0、视距 42.9，俯角 24.8°。
    // 画面下半是展台与 L 形道路（能看清积水与倒影），上半是楼群立面（塔顶出画）。
    // 想更俯视就抬 position[1]（每 +1 约 +1.4°），想更平视就降。
    // 参考初始视角：从 +x/+z 斜前方、俯角约 28° 看展台；
    // 画框下缘压住近角与人行道，楼群沿右后方立起、塔顶出画。
    // 俯角与距离：抬 position.y、降 target.y 即「更俯视」，同时把机位整体后移。
    // 现：水平距离 40.0、高差 24.0、视距 45.4、俯角 34.5°（原 16.2° / 37.6）。
    // 「视图往下拖」＝压 target 看更低处：展台上移、去掉画框底部空黑。
    position: [23, 32, 26],
    target: [-3, 0, -4],
    fov: 46,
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
  // 夜景后处理（这一版重新接回，但不是原来那套「失控 Bloom」）：
  //   1. 链首先做 LDR 钳位（ldrClampEffect），保证 Bloom 读到的最亮只有 1.0；
  //   2. 阈值 0.86 只拾取「灯芯 / 白芯贴图 / 车灯」这类真正的纯白点；
  //   3. 强度 0.24、半径 0.55，泛光范围被限制在灯周围，不会摊成整屏；
  //   4. 之后是轻微提对比 + 低饱和、最后压一点暗角，做出「霓虹夜里」的对比度。
  postfx: {
    bloom: { intensity: 0.24, luminanceThreshold: 0.86, luminanceSmoothing: 0.35, radius: 0.55 },
    brightness: 0.015,
    contrast: 0.06,
    saturation: 0.03,
    vignette: 0.16,
  },
  params: [
    {
      key: 'neonIntensity',
      label: '霓虹强度',
      type: 'slider',
      default: 1.35,
      min: 0,
      max: 2.5,
      step: 0.05,
      description: '窗户自发光、招牌与车道线的整体倍率',
      group: '霓虹',
    },
    {
      key: 'reflection',
      label: '湿面反射',
      type: 'slider',
      default: 0.6,
      min: 0,
      max: 1,
      step: 0.02,
      description: '车行道水洼的平面反射强度；0 = 关闭（low 画质恒关）',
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
      default: 0.62,
      min: 0,
      max: 1,
      step: 0.05,
      description: '雨丝密度倍率；低画质档自动减半',
      group: '天气',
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
  title: '城市',
  subtitle: 'City',
  description: '雨夜近未来街区：贴边道路与全息车道、三栋幕墙高楼、霓虹招牌与湿地反光。',
  tags: ['曲线道路', '差异化车流', '全息屏', '积水反射'],
  accent: '#c084fc',
} as const

/** 交给场景组件使用的作者尺度常量（保持单点定义） */
export const CITY_AUTHORED_HALF = CITY_HALF
