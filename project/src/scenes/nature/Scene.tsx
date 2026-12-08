import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import type { SceneRuntimeProps } from '../../types/scene'
import { useSceneEnvironment } from '../../engine/useSceneEnvironment'
import { createNatureTerrain, TERRAIN_SIZE, sampleHeight } from './terrain'
import DioramaBase from '../../engine/diorama/DioramaBase'
import StageLight from '../../engine/diorama/StageLight'
import { createDetailNormalTexture } from '../../engine/textures/detailNormal'
import SkyDome from './components/SkyDome'
import CloudVolumes from './components/CloudVolumes'
import Shrubs from './components/Shrubs'
import MeadowFlora from './components/MeadowFlora'
import Water from './components/Water'
import Rocks from './components/Rocks'
import GrassField from './components/GrassField'
import Trees from './components/Trees'
import { createTerrainMaterial } from './terrainMaterial'
import { createGroundPaintTexture } from './paintCanvas'

/**
 * 时间预设：天空色 / 太阳方向 / 光强 / 雾色 / 云色一起切换。
 * 新增 morning（低角度暖阳）用于展示「体积感」最强的时段。
 */
const PRESETS = {
  dawn: {
    top: '#2c3f6b',
    horizon: '#e9a578',
    sun: '#ffd6a8',
    sunDir: [-0.55, 0.3, -0.5] as const,
    sunIntensity: 1.5,
    ambient: 0.42,
    fog: '#c7b3a4',
    cloud: '#f2c9a6',
    cloudShadow: '#7d7a92',
  },
  morning: {
    top: '#2f7fc8',
    horizon: '#bfe6f5',
    sun: '#fff0d4',
    sunDir: [-0.42, 0.52, -0.34] as const,
    sunIntensity: 2.3,
    ambient: 0.52,
    fog: '#cfe8f2',
    cloud: '#f6f3ee',
    cloudShadow: '#9aa7b8',
  },
  noon: {
    top: '#2a74c4',
    horizon: '#a9dcf2',
    sun: '#fff8e6',
    sunDir: [0.45, 0.78, 0.32] as const,
    sunIntensity: 2.15,
    ambient: 0.5,
    fog: '#d4ecf6',
    cloud: '#ffffff',
    cloudShadow: '#8fb4d6',
  },
  dusk: {
    top: '#1d2440',
    horizon: '#e0754a',
    sun: '#ffb877',
    sunDir: [-0.6, 0.16, -0.55] as const,
    sunIntensity: 1.05,
    ambient: 0.34,
    fog: '#8b7a70',
    cloud: '#f0a878',
    cloudShadow: '#5b5470',
  },
} as const

export type TimePreset = keyof typeof PRESETS

/** 内容作者尺度（地形边长 = 2 × 30）：内容整体按 halfSize / AUTHORED_HALF 缩放 */
const AUTHORED_HALF = TERRAIN_SIZE / 2

/** 地形细节法线强度（模块级 Vector2，避免每帧/每次渲染新建对象） */

function num(value: unknown, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function str(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback
}

/**
 * 自然场景 —— Sprint B 深化版。
 *
 * 效果清单（每个都能在参数面板里调/关）：
 *   - 地形：CPU fBm + ridged 山脊 + 河谷下切，顶点色按高度/坡度混合（草/岩/雪/沙）
 *   - 天空：渐变 + 太阳盘 + Mie 晕 + 卷云（fBm），四种时间预设
 *   - 云海：单层 fBm 域扭曲面片，边缘淡出，铺在山腰形成水平分层
 *   - 水面：沿河道的条带几何 + 菲涅尔天空反射 + 噪声法线 + 波光 + 折射/反射平滑混合
 *   - 植被：树 / 草 InstancedMesh + 顶点风动；岩石按坡度/河岸/海拔散布
 */
export default function NatureScene({
  active,
  quality,
  params,
  stage,
  onReady,
}: SceneRuntimeProps) {
  const presetKey = str(params.timePreset, 'noon')
  const preset = (presetKey in PRESETS ? presetKey : 'noon') as TimePreset
  const look = PRESETS[preset]

  const windStrength = num(params.windStrength, 1)
  const windSpeed = num(params.windSpeed, 1)
  const vegetationDensity = num(params.vegetationDensity, 0.85)
  const fogDensity = num(params.fogDensity, 0.013)
  const cloudAmount = num(params.cloudAmount, 0.45)
  const cloudHeight = num(params.cloudHeight, 4.5)
  const waterTransmission = num(params.waterTransmission, 0.78)
  const flowSpeed = num(params.flowSpeed, 1)
  const waterWave = num(params.waterWave, 0.35)
  const cloudThickness = num(params.cloudThickness, 1)
  const waterQualityParam = str(params.waterQuality, 'full')
  const waterQuality: 'off' | 'basic' | 'full' =
    waterQualityParam === 'off' ? 'off' : waterQualityParam === 'basic' ? 'basic' : 'full'

  const environment = useMemo(
    () => ({ background: look.horizon, fogExp2: [look.fog, fogDensity] as const }),
    [look.horizon, look.fog, fogDensity],
  )
  useSceneEnvironment(environment)

  const stageHalf = stage?.halfSize ?? AUTHORED_HALF
  const k = stageHalf / AUTHORED_HALF
  const silhouette = useMemo(
    () => (x: number, z: number) => k * sampleHeight(x / k, z / k),
    [k],
  )

  const terrainGeometry = useMemo(() => createNatureTerrain({ size: TERRAIN_SIZE }), [])
  useEffect(() => () => terrainGeometry.dispose(), [terrainGeometry])

  // 地形细节法线：平铺在整块地形上，给草坡/砂砾加厘米级凹凸（只多一次采样）
  const terrainDetail = useMemo(() => {
    const tex = createDetailNormalTexture({ period: 8, strength: 2.2 })
    tex.repeat.set(TERRAIN_SIZE * 0.55, TERRAIN_SIZE * 0.55)
    return tex
  }, [])
  useEffect(() => () => terrainDetail.dispose(), [terrainDetail])

  // R2-N1/N3：在标准材质上打补丁（splat 细节染色 + 云影），不重写 PBR 管线
  // 手绘笔触地面（R3.3-N1）：一次性生成 512² 可平铺笔触图，运行时多尺度采样
  const groundPaint = useMemo(() => createGroundPaintTexture({ size: 512, seed: 20251203 }), [])
  const terrain = useMemo(
    () => createTerrainMaterial(terrainDetail, groundPaint),
    [terrainDetail, groundPaint],
  )
  useEffect(() => () => terrain.material.dispose(), [terrain])

  useFrame((state) => {
    terrain.uniforms.uCloudTime.value = state.clock.elapsedTime * 0.6
  })

  useEffect(() => {
    onReady?.()
  }, [onReady])

  const lowQuality = quality === 'low'
  const grassDensity = lowQuality ? vegetationDensity * 0.5 : vegetationDensity
  const rockDensity = lowQuality ? vegetationDensity * 0.6 : vegetationDensity

  return (
    <group>
      {stage && <DioramaBase {...stage} silhouette={silhouette} />}

      <ambientLight intensity={look.ambient} color="#dfeaf5" />
      <hemisphereLight args={['#cfe3f5', '#4a5a3a', look.ambient * 0.7]} />
      <StageLight
        half={stageHalf}
        direction={look.sunDir}
        intensity={look.sunIntensity}
        color={look.sun}
        quality={quality}
      />

      <SkyDome
        topColor={look.top}
        horizonColor={look.horizon}
        sunColor={look.sun}
        sunDir={look.sunDir}
        cloudAmount={cloudAmount}
      />

      <group scale={k}>
        <mesh geometry={terrainGeometry} material={terrain.material} castShadow receiveShadow />

        <Rocks
          fogDensity={fogDensity}
          fogColor={look.fog} density={rockDensity} colored={!lowQuality} />

        <Water
          fogDensity={fogDensity}
          fogColor={look.fog}
          amount={1}
          flowSpeed={flowSpeed}
          transmission={waterTransmission}
          waveHeight={waterWave}
          quality={waterQuality}
          sunDir={look.sunDir}
          sunColor={look.sun}
          skyTop={look.top}
          skyHorizon={look.horizon}
        />

        <CloudVolumes
          fogDensity={fogDensity}
          fogColor={look.fog}
          baseHeight={cloudHeight}
          thickness={cloudThickness}
          amount={cloudAmount}
          radius={AUTHORED_HALF}
          focus={[-AUTHORED_HALF * 0.45, -AUTHORED_HALF * 0.45]}
          color={look.cloud}
          shadowColor={look.cloudShadow}
          sunDir={look.sunDir}
          quality={quality}
        />

        <Shrubs density={vegetationDensity} />
        <MeadowFlora quality={quality} />

        <Trees
          fogDensity={fogDensity}
          fogColor={look.fog}
          active={active}
          density={vegetationDensity}
          windStrength={windStrength}
          windSpeed={windSpeed}
        />

        <GrassField
          fogDensity={fogDensity}
          fogColor={look.fog}
          key={`${grassDensity}-${windStrength}-${windSpeed}`}
          active={active}
          density={grassDensity}
          windStrength={windStrength}
          windSpeed={windSpeed}
        />
      </group>
    </group>
  )
}
