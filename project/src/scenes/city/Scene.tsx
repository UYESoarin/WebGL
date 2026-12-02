import { useEffect, useMemo } from 'react'
import type { SceneRuntimeProps } from '../../types/scene'
import { useSceneEnvironment } from '../../engine/useSceneEnvironment'
import DioramaBase from '../../engine/diorama/DioramaBase'
import StageLight from '../../engine/diorama/StageLight'
import ContactShadows, { type ContactSpot } from '../../engine/diorama/ContactShadows'
import Backdrop from '../../engine/Backdrop'
import CityRoad from './components/CityRoad'
import CityWalls from './components/CityWalls'
import CityTraffic from './components/CityTraffic'
import StreetLamps from './components/StreetLamps'
import RainLines from './components/RainLines'
import RainSplashes from './components/RainSplashes'
import GroundFog from './components/GroundFog'
import { CITY_HALF, createCityBuildings } from './roadPlan'

/** 内容作者尺度：从道路/建筑规划模块统一导出，场景内所有几何都用这套坐标 */
const AUTHORED_HALF = CITY_HALF

const SKY_DARK = '#04060d'
const FOG_COLOR = '#121c2c'

function num(value: unknown, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

/**
 * 未来科技城市 —— V2-C 重做版。
 *
 * 与旧版的区别（用户要求「小巧、留白、核心概念」）：
 *   - 只保留一条**贴边的曲线道路**（从场景一个对角伸出、绕一个转角走向另一端），
 *     宽度 14 作者单位（≈场景的 27%，符合「不超过一半」）；
 *   - 空中道路是一段**与地面道路平行的直线**，稍窄、抬高，飞车带拖尾；
 *   - 地面车辆差异化（三种体量），场上最多 3 辆，越出台面立刻不渲染；
 *   - 建筑只做**朝向场景内侧的墙面**（贴边两栋 + 一栋），不做完整盒子；
 *   - 全息屏、路灯、转角、积水与稀疏涟漪；
 *   - 其余区域就是广场空地与雨雾——留白本身就是构图的一部分。
 */
export default function CityScene({
  active,
  quality,
  params,
  stage,
  onReady,
}: SceneRuntimeProps) {
  const trafficSpeed = num(params.trafficSpeed, 1)
  const rainAmount = num(params.rainAmount, 0.3)
  const fogDensity = num(params.fogDensity, 0.011)
  const wetness = num(params.wetness, 0.85)
  const neonIntensity = num(params.neonIntensity, 1.1)
  const dofRange = num(params.dofRange, 20)
  const dofStrength = num(params.dofStrength, 2.6)

  const stageHalf = stage?.halfSize ?? AUTHORED_HALF
  const k = stageHalf / AUTHORED_HALF
  const buildings = useMemo(() => createCityBuildings(), [])

  // 楼体脚下的接触阴影：方向光阴影照不到楼与地面的窄缝，靠 AO 补
  const contactSpots = useMemo<ContactSpot[]>(
    () =>
      buildings.map((b) => ({
        x: b.x,
        z: b.z,
        radius: Math.max(b.width, b.depth) * 0.42 + 1.2,
        strength: 0.32,
      })),
    [buildings],
  )

  // 排查开关（仅调试）：?hide=... 隐藏部件；?solo=... 只显示单个部件
  const query = useMemo(() => new URLSearchParams(window.location.search), [])
  const hidden = useMemo(() => {
    const raw = query.get('hide') ?? ''
    return new Set(
      raw
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean),
    )
  }, [query])
  const solo = query.get('solo')
  const show = (key: string) => (solo ? solo === key : !hidden.has(key))

  const environment = useMemo(
    () => ({ background: SKY_DARK, fogExp2: [FOG_COLOR, fogDensity] as const }),
    [fogDensity],
  )
  useSceneEnvironment(environment)

  useEffect(() => {
    onReady?.()
  }, [onReady])

  const rainScaled = quality === 'low' ? rainAmount * 0.5 : rainAmount
  void dofRange
  void dofStrength

  return (
    <group>
      {/* 夜空渐变：低处偏城市光污染、高处接近纯黑，给霓虹一个对比底色 */}
      {show('backdrop') && (
        <Backdrop top="#05070e" horizon="#1b2f4a" bottom="#03050a" exponent={1.7} />
      )}

      {stage && show('stage') && <DioramaBase {...stage} />}

      <ambientLight intensity={0.3} color="#5b78a8" />
      <hemisphereLight args={['#243a5c', '#04060a', 0.45]} />
      <StageLight
        half={stageHalf}
        direction={[26, 48, -18]}
        intensity={0.5}
        color="#9fc0ff"
        quality={quality}
      />

      <group scale={k}>
        <ContactShadows spots={contactSpots} height={0.03} />

        {show('roads') && (
          <CityRoad active={active} wetness={wetness} neonIntensity={neonIntensity} quality={quality} />
        )}

        {show('buildings') && (
          <CityWalls neonIntensity={neonIntensity} quality={quality} />
        )}

        {show('lamps') && (
          <StreetLamps active={active} neonIntensity={neonIntensity} quality={quality} />
        )}

        {show('traffic') && (
          <CityTraffic
            active={active}
            speed={trafficSpeed}
            neonIntensity={neonIntensity}
            quality={quality}
          />
        )}

        {show('splash') && (
          <RainSplashes active={active} amount={rainScaled} quality={quality} />
        )}

        {show('fog') && (
          <GroundFog amount={rainScaled * 1.4} halfSize={AUTHORED_HALF} quality={quality} />
        )}
      </group>

      {/* 世界空间雨丝放在缩放组外：雨丝尺寸是屏幕观感量，不该被展台 k 缩放 */}
      {show('rainscreen') && <RainLines active={active} amount={rainScaled} />}
    </group>
  )
}
