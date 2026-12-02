import { useEffect, useMemo } from 'react'
import type { SceneRuntimeProps } from '../../types/scene'
import { useSceneEnvironment } from '../../engine/useSceneEnvironment'
import DioramaBase from '../../engine/diorama/DioramaBase'
import StageLight from '../../engine/diorama/StageLight'
import Backdrop from '../../engine/Backdrop'
import CityGreybox from './components/CityGreybox'
import CityTraffic from './components/CityTraffic'
import CityRain from './components/CityRain'
import { CITY_HALF } from './roadPlan'

/** 内容作者尺度：与 roadPlan 的规划半径一致 */
const AUTHORED_HALF = CITY_HALF

const SKY_DARK = '#05070c'

function num(value: unknown, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

/**
 * 未来科技城市 —— greybox 阶段。
 *
 * 当前只交付「位置与尺寸」：一条贴 +z 边的单行道、一条横跨场景的空中车道、
 * 三栋闭合盒体楼，以及占位车/飞行器。精致效果（窗灯、全息屏、积水反射、
 * 雨雾、车流动画）暂缓，等这套布局被确认后再逐个接回——之前的实现都在
 * git 历史里（提交 `acdc020`），接回时按新布局改坐标即可。
 */
export default function CityScene({
  active,
  quality,
  params,
  stage,
  onReady,
}: SceneRuntimeProps) {
  const fogDensity = num(params.fogDensity, 0.011)
  const neonIntensity = num(params.neonIntensity, 1.1)
  const wetness = num(params.wetness, 0.85)
  const rainAmount = num(params.rainAmount, 0.3)
  const trafficSpeed = num(params.trafficSpeed, 1)
  const stageHalf = stage?.halfSize ?? AUTHORED_HALF
  const k = stageHalf / AUTHORED_HALF

  const environment = useMemo(
    () => ({ background: SKY_DARK, fogExp2: ['#121c2c', fogDensity] as const }),
    [fogDensity],
  )
  useSceneEnvironment(environment)

  useEffect(() => {
    onReady?.()
  }, [onReady])

  void active

  return (
    <group>
      <Backdrop top="#070a12" horizon="#1d3350" bottom="#04060b" exponent={1.8} />
      {stage && <DioramaBase {...stage} />}

      <ambientLight intensity={0.42} color="#7f92ad" />
      <hemisphereLight args={['#2b4362', '#05070b', 0.5]} />
      <StageLight
        half={stageHalf}
        direction={[24, 46, -16]}
        intensity={0.85}
        color="#cfe0ff"
        quality={quality}
      />

      <group scale={k}>
        <CityGreybox wetness={wetness} neon={neonIntensity} quality={quality} />
        <CityTraffic speed={trafficSpeed} quality={quality} />
      </group>
      {/* 雨在世界坐标里，不跟着展台缩放 */}
      <CityRain amount={rainAmount} quality={quality} />
    </group>
  )
}
