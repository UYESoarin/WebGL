import { useEffect, useMemo } from 'react'
import type { SceneRuntimeProps } from '../../types/scene'
import { useSceneEnvironment } from '../../engine/useSceneEnvironment'
import DioramaBase from '../../engine/diorama/DioramaBase'
import StageLight from '../../engine/diorama/StageLight'
import Backdrop from '../../engine/Backdrop'
import { SEABED_SIZE, sampleSeabedHeight } from './terrain'
import Seabed from './components/Seabed'
import LightShafts from './components/LightShafts'
import MarineSnow from './components/MarineSnow'
import FishSchool, { type FishMode } from './components/FishSchool'
import WaterSurface from './components/WaterSurface'
import Bubbles from './components/Bubbles'
import Coral from './components/Coral'
import Seagrass from './components/Seagrass'
import Boulders from './components/Boulders'
import { AssetModel, assetsEnabledByQuery } from '../../engine/assets/assetPipeline'
import GodRays from './components/GodRays'

/** 水面高度（作者尺度）：光束从上方打下来，水面在光束上三分之一处 */
const SURFACE_Y = 14

/** 水体颜色：背景取更深的一档，雾色明显更亮，形成「越远越亮、红先消失」的水下错觉。
 *  参照 docs/refs/r3/ocean-goal-*.jpg：远处是被光散射成的高亮青绿，不是越远越黑。 */
const WATER_DEEP = '#0e4a55'   // 水体背景：偏青的深海（提亮到参照图的通透感）
const WATER_FOG = '#1d6b7a'    // 体积吸收色（亮青绿）：远处物体收敛到这个颜色

function num(value: unknown, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

/**
 * 水下场景 —— Phase 2 地基版。
 *
 * 组成（每项都可单独关闭/调参，见 HUD「参数」面板）：
 *   - 水体：FogExp2 指数雾 + 深蓝背景（Beer–Lambert 的可调近似）
 *   - 海床：一次性 CPU 生成的 fBm 沙丘 + 边缘抬升 + 焦散材质补丁
 *   - 光束：倾斜半透明平面 + 软边/噪声扰动（丁达尔近似）
 *   - 颗粒：marine snow 点精灵，缓慢下沉 + 漂移
 *   - 鱼群：InstancedMesh + CPU 运动（orbit/wave 两种确定性模式）
 *
 * 尚未实现（深化路线见 docs/STATUS.md）：Boids 三规则、体积光后处理、
 * 水面 Snell's window、真实焦散纹理、鱼体骨骼动画。
 */
/** 内容作者尺度：海床只取中心一半（边长 SEABED_SIZE），内容按 halfSize / (SEABED_SIZE / 2) 缩放 */
const AUTHORED_HALF = SEABED_SIZE / 2

export default function UnderwaterScene({
  active,
  quality,
  params,
  stage,
  onReady,
}: SceneRuntimeProps) {
  // 内容整体缩放：作者尺度 → 展台尺度（底座尺寸由 stage 决定，内容跟着贴合）
  const stageHalf = stage?.halfSize ?? AUTHORED_HALF
  const k = stageHalf / AUTHORED_HALF
  const seabedSize = SEABED_SIZE

  // 展台侧壁顶边沿海床轮廓（「把一段海床切下来放进展箱」的效果）
  const silhouette = useMemo(
    () =>
      (x: number, z: number) =>
        k * sampleSeabedHeight(x / k, z / k),
    [k, seabedSize],
  )
  const values = useMemo(
    () => ({
      fogDensity: num(params.fogDensity, 0.06),
      causticsSpeed: num(params.causticsSpeed, 0.55),
      causticsScale: num(params.causticsScale, 0.22),
      causticsIntensity: num(params.causticsIntensity, 0.34),
      beamIntensity: num(params.beamIntensity, 0.9),
      waveHeight: num(params.waveHeight, 1.3),
      waveSpeed: num(params.waveSpeed, 1),
      rippleDensity: num(params.rippleDensity, 1),
      waveDensity: num(params.waveDensity, 1),
      particleCount: num(params.particleCount, 160),
      fishCount: num(params.fishCount, 44),
      fishSpeed: num(params.fishSpeed, 0.8),
      fishMode: (params.fishMode === 'wave'
        ? 'wave'
        : params.fishMode === 'orbit'
          ? 'orbit'
          : 'school') as FishMode,
      coralAmount: num(params.coralAmount, 0.6),
      seagrassAmount: num(params.seagrassAmount, 0.7),
    }),
    [params],
  )

  const environment = useMemo(
    () => ({
      background: WATER_DEEP,
      fogExp2: [WATER_FOG, values.fogDensity] as const,
    }),
    [values.fogDensity],
  )
  useSceneEnvironment(environment)

  useEffect(() => {
    onReady?.()
  }, [onReady])

  // 画质降级：低画质只减少最贵的粒子量（鱼群数量由用户参数控制）
  const particleCount =
    quality === 'low' ? Math.round(values.particleCount * 0.5) : values.particleCount

  // R2-U2：屏幕空间体积光束要多渲一遍场景深度。
  // 策略：high 档默认开启（用户明确要求），medium/low 关掉；`?god=0` 可强制关闭、
  // `?god=1` 可在中低画质上预览。
  const godRaysEnabled = (() => {
    if (quality === 'low') return false
    if (typeof window === 'undefined') return quality === 'high'
    const query = new URLSearchParams(window.location.search)
    if (query.get('god') === '0') return false
    if (query.get('god') === '1') return true
    return quality === 'high'
  })()

  return (
    <group>
      {/* 深水渐变背景（纯色会压扁轮廓；后续换 HDR 环境光时替换这里） */}
      {/* 天空盒：高处趋天光（透过水面看到的天色），低处趋深海；远近层次靠 FogExp2 */}
      {/* 白天天空：天顶偏蓝、地平线浅、下方深水；太阳盘方向与主光一致 */}
      <Backdrop
        top="#7db4e6"
        horizon="#d7e9f5"
        bottom="#0b2233"
        exponent={2.4}   // 抬高过渡边界：地平线浅色带向上延伸，天顶蓝只占高空
        // 深蓝色带向上吃掉一部分渐变（用户：抬高天空盒深蓝色部分）：
        // 原来深色只在地平线以下 ~8 单位，现在到地平线之上 0.26 归一化高度
        // （≈110 世界单位）才过渡完，于是画面中上部也压着一层深水。
        deepFade={[0.0, 0.26]}
        sunDir={[0.39, 0.87, 0.3]}
        sunColor="#fff6e0"
        sunIntensity={1.15}
        horizonY={SURFACE_Y * k}
      />

      {stage && <DioramaBase {...stage} silhouette={silhouette} />}

      {/* 光照：水下以散射为主，环境光给底，平行光模拟穿透水面的主光 */}
      <ambientLight intensity={0.5} color="#8ccbe8" />
      <hemisphereLight args={['#c3e6f7', '#0d4553', 0.48]} />
      <StageLight
        half={stageHalf}
        direction={[9, 20, 7]}
        intensity={2.1}
        color="#e2f7ff"
        quality={quality}
      />

      <group scale={k}>
        <Seabed
          active={active}
          speed={values.causticsSpeed}
          scale={values.causticsScale / k}
          intensity={values.causticsIntensity}
          size={seabedSize}
        />

      {/* R2-U4：礁岩（置换几何 + 细节法线）、珊瑚丛（分形分支实例化）、海草（风动条带） */}
      <Boulders active={active} quality={quality} />
      {/* 资产管线自测：?assets=on 时用 GLB 占位替换一块礁石的观感检查点 */}
      {assetsEnabledByQuery() && (
        <AssetModel id="ph-boulder-a" position={[2.5, -3.4, -2.2]} rotationY={0.6} scale={1.6} />
      )}
      <Coral amount={values.coralAmount} active={active} />
      <Seagrass
        amount={quality === 'low' ? values.seagrassAmount * 0.55 : values.seagrassAmount}
        active={active}
      />

        {/* LightShafts 在缩放 group 内，但着色器里比较的是世界坐标 y，
            所以这里必须传「世界空间」的水面高度 = SURFACE_Y * k */}
        <LightShafts active={active} intensity={values.beamIntensity} surfaceY={SURFACE_Y * k} />

        <FishSchool
        key={`${values.fishCount}-${values.fishMode}`}
        active={active}
        count={values.fishCount}
        speed={values.fishSpeed}
        mode={values.fishMode}
      />

        <MarineSnow key={particleCount} active={active} count={particleCount} />

        {/* R2-U5：头顶的斯涅尔窗 + 上升气泡 */}
        <WaterSurface
          active={active}
          surfaceY={SURFACE_Y}
          // 海面范围：展台半宽（作者尺度 AUTHORED_HALF ≈ 世界 8.5）再外扩 35%，
          // 让水面略微伸出展台、边缘淡出落在背景里；再大就会盖住整个背景。
          radius={AUTHORED_HALF * 1.35}
          intensity={values.beamIntensity}
          waveHeight={values.waveHeight}
          waveSpeed={values.waveSpeed}
          rippleDensity={values.rippleDensity}
          waveDensity={values.waveDensity}
        />
        <Bubbles
          active={active}
          count={quality === 'low' ? 16 : 30}
          surfaceY={SURFACE_Y}
          radius={AUTHORED_HALF * 0.72}
        />

        {/* R2-U2：屏幕空间体积光束（?god=1 开启）；与实体 LightShafts 叠加，近景仍由实体平面提供 */}
        <GodRays
          // 只有相机在水下才启用：从水面上方看，屏幕空间光柱没有物理意义
          enabled={active && godRaysEnabled}
          direction={[9, 20, 7]}
          // high 档 28 步、medium 16 步：步数越多光柱边缘越干净，也是两档的可见差异
          steps={quality === 'high' ? 28 : 16}
          // 水面世界高度：光束 pass 用深度重建世界坐标，水面之上直接淡出
          surfaceY={SURFACE_Y * k}
          intensity={1.15 * values.beamIntensity}
        />
      </group>
    </group>
  )
}
