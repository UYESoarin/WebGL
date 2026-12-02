import { useEffect } from 'react'
import type { SceneRuntimeProps } from '../../types/scene'
import BlackHole from './components/BlackHole'

function num(value: unknown, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

/**
 * 太空：史瓦西黑洞（Sprint D）。
 *
 * 旧的「几何体吸积盘 + 暗球 + 光子环 + 点精灵星空」已被单个全屏测地线追踪着色器取代：
 *   - 光线沿着史瓦西时空的零测地线积分（h² 守恒 + 速度 Verlet + 自适应步长）；
 *   - 每次穿过盘面（y 符号翻转）采样一次盘发射 → 自然得到盘的正面像与「二次像」；
 *   - 光子环、引力透镜放大、背景星空扭曲都是积分的副产物；
 *   - 盘色按半径温度渐变，叠加开普勒旋转、尘埃条带与多普勒增亮；
 *   - 逃逸光线采样程序化星空 + 银河带 + 星云。
 * 太空场景不设展台（`stage` 为空），相机围绕黑洞自由环绕。
 */
export default function SpaceScene({ active, quality, params, onReady }: SceneRuntimeProps) {
  const diskSpeed = num(params.diskSpeed, 1)
  const diskIntensity = num(params.diskIntensity, 1.15)
  const starDensity = num(params.starDensity, 1)
  const nebulaIntensity = num(params.nebulaIntensity, 0.8)
  const twinkleSpeed = num(params.twinkleSpeed, 2)
  const exposure = num(params.exposure, 1.1)
  const stepQuality = num(params.stepQuality, 1)
  const lensing = num(params.lensing, 1)
  const doppler = num(params.doppler, 1)
  const ring = num(params.ring, 1)
  const ringWidth = num(params.ringWidth, 0.075)
  const ringScale = num(params.ringScale, 1.2)

  useEffect(() => {
    onReady?.()
  }, [onReady])

  return (
    <group>
      <BlackHole
        active={active}
        quality={quality}
        diskSpeed={diskSpeed}
        diskIntensity={diskIntensity}
        starDensity={quality === 'low' ? starDensity * 0.6 : starDensity}
        nebulaIntensity={nebulaIntensity}
        twinkleSpeed={twinkleSpeed}
        exposure={exposure}
        lensing={lensing}
        doppler={doppler}
        ring={ring}
        ringWidth={ringWidth}
        ringScale={ringScale}
        stepQuality={stepQuality}
      />
    </group>
  )
}
