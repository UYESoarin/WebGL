import {
  Bloom,
  BrightnessContrast,
  EffectComposer,
  HueSaturation,
  Vignette,
} from '@react-three/postprocessing'
import type { ReactElement } from 'react'
import type { Quality, ScenePostFxConfig } from '../../types/scene'

interface ScenePostFxProps {
  config: ScenePostFxConfig
  quality: Quality
}

/**
 * 四个场景共用的后处理链（Phase 4）：
 *   Bloom（只让高光/自发光溢出）→ 亮度/对比 → 饱和度 → 暗角
 *
 * 顺序说明：Bloom 必须发生在色彩调整之前，否则「先调色再取亮部」会把
 * 整体亮度拉高、导致泛光面积失控。暗角放最后，因为它是对最终色调的压边。
 *
 * 低画质档直接关闭 Bloom（最贵的一步，需要多次降采样 + 模糊），
 * 但保留暗角与色彩调整（几乎零成本）。
 */
export default function ScenePostFx({ config, quality }: ScenePostFxProps) {
  const bloomConfig = config.bloom
  const bloomEnabled = Boolean(bloomConfig) && quality !== 'low'

  // 画质档对泛光的影响：medium 少一圈降采样、强度略收；high 维持作者设定。
  // 泛光是最贵的一步（多级降采样 + 模糊），也是「画面变糊」的主要来源，
  // 所以阈值默认压在 0.9 附近——只有真正的自发光/高光才会溢出。
  const bloomScale = quality === 'medium' ? 0.78 : 1

  const effects: ReactElement[] = []

  if (bloomEnabled && bloomConfig) {
    effects.push(
      <Bloom
        key="bloom"
        intensity={(bloomConfig.intensity ?? 0.5) * bloomScale}
        luminanceThreshold={bloomConfig.luminanceThreshold ?? 0.9}
        luminanceSmoothing={bloomConfig.luminanceSmoothing ?? 0.25}
        radius={bloomConfig.radius ?? 0.65}
        mipmapBlur
      />,
    )
  }

  const brightness = config.brightness ?? 0
  const contrast = config.contrast ?? 0
  if (brightness !== 0 || contrast !== 0) {
    effects.push(
      <BrightnessContrast
        key="brightness-contrast"
        brightness={brightness}
        contrast={contrast}
      />,
    )
  }

  const saturation = config.saturation ?? 0
  if (saturation !== 0) {
    effects.push(<HueSaturation key="hue-saturation" saturation={saturation} />)
  }

  const vignette = config.vignette ?? 0
  if (vignette > 0) {
    effects.push(
      <Vignette key="vignette" eskil={false} offset={0.28} darkness={vignette} />,
    )
  }

  if (effects.length === 0) return null

  return (
    <EffectComposer
      // 注意：multisampling 恒为 0。
      // 本机（Chromium + D3D11 后端）上「EffectComposer MSAA(4) + Bloom(half-float RT)」
      // 会得到整屏纯黑/纯白的垃圾帧缓冲——单独开任何一个都正常，组合即失效。
      // 抗锯齿改由 Canvas 的 gl.antialias（fx=off 时）与后处理管线默认的
      // 双线性放大共同承担；如需更高质量可后续换 SMAA/FXAA 效果。
      multisampling={0}
      enableNormalPass={false}
    >
      {effects}
    </EffectComposer>
  )
}
