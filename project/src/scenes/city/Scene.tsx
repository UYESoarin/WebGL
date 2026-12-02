import { useEffect, useMemo } from 'react'
import type { SceneRuntimeProps } from '../../types/scene'
import { useSceneEnvironment } from '../../engine/useSceneEnvironment'
import { createCityLayout } from './layout'
import Sidewalks from './components/Sidewalks'
import Buildings from './components/Buildings'
import BuildingKit from './components/BuildingKit'
import Roads from './components/Roads'
import { CITY_HALF } from './layout'
import Traffic from './components/Traffic'
import RainLines from './components/RainLines'
import RainSplashes from './components/RainSplashes'
import GroundFog from './components/GroundFog'
import LightCones from './components/LightCones'
import NeonSigns from './components/NeonSigns'
import Skyway from './components/Skyway'
import WetReflections from './components/WetReflections'
import DioramaBase from '../../engine/diorama/DioramaBase'
import StageLight from '../../engine/diorama/StageLight'
import ContactShadows, { type ContactSpot } from '../../engine/diorama/ContactShadows'
import Backdrop from '../../engine/Backdrop'

/** 内容作者尺度：街区只保留中心一半（半径 CITY_HALF），内容按 halfSize / CITY_HALF 缩放 */
const AUTHORED_HALF = CITY_HALF

const SKY_DARK = '#04060d'
const FOG_COLOR = '#121c2c'

function num(value: unknown, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

/**
 * 未来城市 —— Phase 2 地基版。
 *
 * 效果清单：
 *   - 布局：程序化街区（主干道两侧成排、中心更高）固定种子
 *   - 建筑：单个 InstancedMesh，窗户由片元补丁生成（分格 + 随机点亮 + 冷暖）
 *   - 地面：低 roughness / 高 metalness 近似湿地面；车道线自发光 + 流动脉冲
 *   - 交通：CatmullRom 曲线 + 实例化车身与灯条，方向由切线求得
 *   - 天气：Points 夜雨 + FogExp2
 *
 * 尚未实现（深化见 docs/STATUS.md）：Bloom 后处理、雨天屏幕水滴、
 * 真实反射探针、建筑模块 LOD。
 */
export default function CityScene({
  active,
  quality,
  params,
  stage,
  onReady,
}: SceneRuntimeProps) {
  const neonIntensity = num(params.neonIntensity, 1.2)
  const trafficSpeed = num(params.trafficSpeed, 1)
  const rainAmount = num(params.rainAmount, 0.3)
  const fogDensity = num(params.fogDensity, 0.011)
  const wetness = num(params.wetness, 1)
  const skywaySpeed = num(params.skywaySpeed, 1)
  const reflectionFresnel = num(params.reflectionFresnel, 1)

  const stageHalf = stage?.halfSize ?? AUTHORED_HALF
  const k = stageHalf / AUTHORED_HALF
  const layout = useMemo(() => createCityLayout(), [])

  // 楼体脚下的接触阴影：真实阴影只在直射光被挡时出现，楼与地面的窄缝要靠 AO 补。
  const contactSpots = useMemo<ContactSpot[]>(
    () =>
      layout.buildings.map((b) => ({
        x: b.x,
        z: b.z,
        radius: Math.max(b.width, b.depth) * 0.62 + 0.5,
        strength: 0.34,
      })),
    [layout],
  )

  // 排查开关（仅调试用）：?hide=... 隐藏若干部件；?solo=... 只显示单个部件。
  // 逐部件二分画面异常来源；正常访问不传这些参数即可。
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

  const trafficCount = quality === 'low' ? 14 : 26
  const rainAmountScaled = quality === 'low' ? rainAmount * 0.5 : rainAmount

  return (
    <group>
      {/* 夜空渐变背景（纯色会让霓虹失去对比；后续换 HDR / 城市环境光） */}
      {show('backdrop') && (
        <Backdrop top="#04060d" horizon="#1a2b44" bottom="#03040a" exponent={1.8} />
      )}

      {stage && show('stage') && <DioramaBase {...stage} />}

      <ambientLight intensity={0.34} color="#5b78a8" />
      <hemisphereLight args={['#2c3f63', '#05070c', 0.5]} />
      <StageLight
        half={stageHalf}
        direction={[26, 48, -18]}
        intensity={0.55}
        color="#9fc0ff"
        quality={quality}
      />
      {/* 市中心霓虹补光：两盏低强度点光把楼体下缘与地面提亮，避免只靠自发光显得平板 */}
      <pointLight position={[0, 6, 0]} intensity={22} distance={34} decay={2} color="#59d4ff" />
      <pointLight position={[0, 4, -14]} intensity={16} distance={28} decay={2} color="#ff8a5c" />

      <group scale={k}>
        <ContactShadows spots={contactSpots} height={0.03} />
        {show('roads') && <Sidewalks plaza={layout.plaza} neonIntensity={neonIntensity} />}
        {show('roads') && (
          <Roads
            active={active}
            neonIntensity={neonIntensity}
            wetness={wetness}
            size={AUTHORED_HALF * 2}
            quality={quality}
            fresnelPow={reflectionFresnel}
          />
        )}
        {show('buildings') && (
          <>
            <Buildings buildings={layout.buildings} neonIntensity={neonIntensity} />
            <BuildingKit buildings={layout.buildings} neonIntensity={neonIntensity} />
          </>
        )}
        {show('neon') && <NeonSigns buildings={layout.buildings} intensity={neonIntensity} />}
        {show('wet') && (
          <WetReflections
            buildings={layout.buildings}
            wetness={wetness}
            intensity={neonIntensity}
          />
        )}
        {show('traffic') && <Traffic active={active} speed={trafficSpeed} count={trafficCount} />}
        {show('skyway') && (
          <Skyway
            active={active}
            speed={skywaySpeed}
            intensity={neonIntensity}
            quality={quality}
          />
        )}
        {show('rain') && (
          /* 点状雨已移除：用户要求只保留世界空间雨丝（RainLines） */ null
        )}
        {show('splash') && (
          <RainSplashes active={active} amount={rainAmountScaled} quality={quality} />
        )}
        {show('fog') && (
          <GroundFog amount={rainAmountScaled * 1.6} halfSize={AUTHORED_HALF} quality={quality} />
        )}
        {show('cones') && <LightCones intensity={neonIntensity * 0.9} quality={quality} />}
      </group>

      {/* R2-C5：世界空间雨丝（线段），配合地面溅射 */}
      {show('rainscreen') && <RainLines active={active} amount={rainAmountScaled} />}
    </group>
  )
}
