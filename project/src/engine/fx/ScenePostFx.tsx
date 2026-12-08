import {
  Bloom,
  BrightnessContrast,
  DepthOfField,
  EffectComposer,
  HueSaturation,
  SMAA,
  Vignette,
} from '@react-three/postprocessing'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import type { ReactElement } from 'react'
import * as THREE from 'three'
import { cameraHandle } from '../camera'
import type { DepthOfFieldEffect } from 'postprocessing'
import { GradeEffect } from './gradeEffect'
import { LdrClampEffect } from './ldrClampEffect'
import { PainterlyEffect } from './painterlyEffect'
import type { Quality, ScenePostFxConfig } from '../../types/scene'

interface ScenePostFxProps {
  config: ScenePostFxConfig
  quality: Quality
  /** 关掉 SMAA（排查用：?fx=smaa） */
  smaa?: boolean
  /** 关掉景深（排查用：?fx=dof） */
  dof?: boolean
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
export default function ScenePostFx({
  config,
  quality,
  smaa = true,
  dof = true,
}: ScenePostFxProps) {
  const camera = useThree((state) => state.camera)
  const bloomConfig = config.bloom
  const dofConfig = config.dof
  const dofEnabled = Boolean(dofConfig) && dof && quality !== 'low'

  // 自动对焦目标：引用必须稳定（每帧原地写入），否则 effect.target 会被换成新对象。
  // 平时的对焦参考是「相机此刻的视线落点」（OrbitControls.target）：
  // 平移时观者看哪就焦在哪；控制器尚未挂载时退回「世界原点 + targetY」。
  const dofTargetY = dofConfig?.targetY ?? 0
  const dofTarget = useMemo(() => new THREE.Vector3(0, dofTargetY, 0), [dofTargetY])

  // 景深随「相机到焦平面距离」收敛：拉近时虚化更明显、拉远时变浅。
  // 固定 focusRange 的问题是同一个值在近景过糊、在远景看不见。
  const dofRef = useRef<DepthOfFieldEffect | null>(null)
  const baseFocus = dofConfig?.focusRange ?? 26
  const baseBokeh = dofConfig?.bokehScale ?? 1.6

  useFrame(() => {
    if (!dofEnabled) return
    const handle = cameraHandle.current
    if (!handle?.getTarget(dofTarget)) dofTarget.set(0, dofTargetY, 0)

    const effect = dofRef.current
    if (!effect) return
    const dist = dofTarget.distanceTo(camera.position)
    // 近景：清晰带更窄、虚化更强；远景：清晰带变宽、虚化收敛
    const near = THREE.MathUtils.clamp(1.55 - dist / 42, 0.42, 1.55)
    effect.cocMaterial.focusRange = THREE.MathUtils.clamp(baseFocus * (0.55 + near * 0.45), 2.5, 90)
    effect.bokehScale = baseBokeh * near
  })
  const bloomEnabled = Boolean(bloomConfig) && quality !== 'low'

  // 画质档对泛光的影响：medium 少一圈降采样、强度略收；high 维持作者设定。
  // 泛光是最贵的一步（多级降采样 + 模糊），也是「画面变糊」的主要来源，
  // 所以阈值默认压在 0.9 附近——只有真正的自发光/高光才会溢出。
  const bloomScale = quality === 'medium' ? 0.78 : 1

  const effects: ReactElement[] = []

  // 先钳位到 0–1（见 ldrClampEffect 的说明）：只有钳过之后，Bloom 的阈值
  // 才真正等于「画面里接近纯白的部分」，而不是「所有超过 1 的自发光」。
  const ldrClamp = useMemo(() => new LdrClampEffect(), [])
  effects.push(<primitive key="ldr-clamp" object={ldrClamp} />)

  // 景深放最前：先把画面按深度虚化，再让 Bloom 去拾取「糊开的亮部」。
  // 反过来会先用泛光抹亮、再虚化，高光会显得像一块糊掉的塑料。
  if (dofEnabled && dofConfig) {
    effects.push(
      <DepthOfField
        key="dof"
        ref={dofRef}
        // 自动对焦：postprocessing 每帧用「相机 → target」的距离更新 focusDistance
        target={dofTarget}
        focusRange={dofConfig.focusRange ?? 26}
        bokehScale={dofConfig.bokehScale ?? 1.6}
        resolutionScale={0.5}
      />,
    )
  }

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

  // 绘画感（N5）：放在调色之后、暗角之前——先让颜色定型，再抹笔触，
  // 否则暗角会被一起平均掉。低画质与中画质自动减半（它要 9 次采样）。
  const painterlyConfig = config.painterly
  const painterlyEnabled = Boolean(painterlyConfig) && quality !== 'low'
  const painterlyStrength = (painterlyConfig?.strength ?? 0.6) * (quality === 'medium' ? 0.6 : 1)
  const painterlyBrush = painterlyConfig?.brush ?? 1.9
  const painterlyRef = useRef<PainterlyEffect | null>(null)
  useEffect(() => {
    const effect = painterlyRef.current
    if (!effect) return
    effect.strength = painterlyStrength
    effect.brush = painterlyBrush
  })
  if (painterlyEnabled) {
    effects.push(
      <primitive
        key="painterly"
        object={painterlyRef.current ?? (painterlyRef.current = new PainterlyEffect({
          strength: painterlyStrength,
          brush: painterlyBrush,
        }))}
        dispose={null}
      />,
    )
  }

  // 电影调色（C8）：色散 + 颗粒 + NaN 清洗，放在 Bloom 之后、色彩调整之前。
  // 放在 Bloom 之后是因为 Bloom 需要干净 HDR 输入；放在调色之前是为了让
  // 颗粒不被饱和度放大成彩色噪点。
  const gradeConfig = config.grade
  const gradeRef = useRef<GradeEffect | null>(null)
  const gradeTime = useRef(0)
  const gradeEnabled = Boolean(gradeConfig)
  useFrame((_, delta) => {
    const effect = gradeRef.current
    if (!effect) return
    gradeTime.current += delta
    effect.time = gradeTime.current
  })
  if (gradeEnabled) {
    effects.push(
      <primitive
        key="grade"
        object={gradeRef.current ?? (gradeRef.current = new GradeEffect({
          dispersion: gradeConfig?.dispersion ?? 0.008,
          grain: gradeConfig?.grain ?? 0.012,
        }))}
        dispose={null}
      />,
    )
  }

  const vignette = config.vignette ?? 0
  if (vignette > 0) {
    effects.push(
      <Vignette key="vignette" eskil={false} offset={0.28} darkness={vignette} />,
    )
  }

  // SMAA 放最后：它是对「最终颜色」做形态学抗锯齿，必须在调色之后。
  // 因为 composer 的 MSAA 通道不可用（见下方注释），几何边缘全靠这一步。
  // 低画质关闭（省一次额外的边缘检测 + 混合），medium/high 打开。
  if (smaa && quality !== 'low') {
    effects.push(<SMAA key="smaa" />)
  }

  if (effects.length === 0) return null

  return (
    <EffectComposer
      // 注意：multisampling 恒为 0。
      // 本机（Chromium + D3D11 后端）上「EffectComposer MSAA(4) + Bloom(half-float RT)」
      // 会得到整屏纯黑/纯白的垃圾帧缓冲——单独开任何一个都正常，组合即失效。
      // 抗锯齿改由链尾的 SMAA（medium/high）承担；低画质与 ?fx=off 时
      // 退化为浏览器/Canvas 的默认采样。
      multisampling={0}
      enableNormalPass={false}
    >
      {effects}
    </EffectComposer>
  )
}
