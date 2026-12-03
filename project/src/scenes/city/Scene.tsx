import { useEffect, useMemo } from 'react'
import type { SceneRuntimeProps } from '../../types/scene'
import { useSceneEnvironment } from '../../engine/useSceneEnvironment'
import DioramaBase from '../../engine/diorama/DioramaBase'
import StageLight from '../../engine/diorama/StageLight'
import Backdrop from '../../engine/Backdrop'
import CityGreybox from './components/CityGreybox'
import CityTraffic from './components/CityTraffic'
import RoofDetails from './components/RoofDetails'
import CityRain from './components/CityRain'
import CitySkyTrack from './components/CitySkyTrack'
import SceneProbe from './components/SceneProbe'
import WetReflection from './components/WetReflection'
import { CITY_HALF } from './roadPlan'

/** 内容作者尺度：与 roadPlan 的规划半径一致 */
const AUTHORED_HALF = CITY_HALF

const SKY_DARK = '#05070c'
/** 雾色：比天空亮一档的蓝灰，远景才会「糊」出层次（与夜空同色时雾等于没有） */
const FOG_COLOR = '#2c5876'

/**
 * 排查开关：`?hide=id1,id2` 关掉指定部件（也可满画面上只留一个：
 * 先 `?hide=all` 再用 `?only=id`）。
 *
 * 城市这套「一层压一层」的贴地面最容易出疑难杂症，
 * 有了这个开关就不用靠猜——直接一组截图就能定位到具体网格。
 * 可选 id：stage / backdrop / city（灰盒整体）/ ground（路面+人行道）/
 * track / traffic / roof / rain / probe。
 */
function readDebugFlags(): { hide: Set<string>; only: string | null } {
  if (typeof window === 'undefined') return { hide: new Set(), only: null }
  const query = new URLSearchParams(window.location.search)
  const hide = new Set(
    (query.get('hide') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  )
  return { hide, only: query.get('only') }
}

function num(value: unknown, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

/**
 * 未来科技城市 —— 灰盒布局 + 效果层。
 *
 * 布局唯一真源是 `roadPlan.ts`（道路/人行道/街区/全息路/路灯/交通灯/建筑），
 * `CityGreybox` 只负责渲染，`scripts/check-city-plan.ts` 对同一份数据做几何断言。
 * 效果层：幕墙窗格（`cityMaterials.ts` 的对象空间切窗）、全息屏与霓虹灯箱（程序化
 * CanvasTexture）、湿路面（积水遮罩压低 roughness + 程序化 IBL 反射）、雨丝与溅射、
 * 车流沿含圆弧的道路中心线行驶、飞行器带拖尾；后处理见 `config.ts` 的 `postfx`。
 */
export default function CityScene({
  active,
  quality,
  params,
  stage,
  onReady,
}: SceneRuntimeProps) {
  const fogDensity = num(params.fogDensity, 0.016)
  const neonIntensity = num(params.neonIntensity, 1.1)
  // C3：湿面平面反射强度（0 = 关闭；low 画质由组件内部直接返回 null）
  const reflection = num(params.reflection, 0.6)
  const rainAmount = num(params.rainAmount, 0.3)
  const trafficSpeed = num(params.trafficSpeed, 1)
  const { hide, only } = useMemo(readDebugFlags, [])
  const show = (id: string) => (only ? only === id : !hide.has(id))
  // 环境探针默认关闭（见下方渲染处的注释），?probe=1 才开
  // 装饰性加法层（全息屏/灯锥/光斑/斑马线）总开关：?deco=0 关闭，排查过曝用
  const decoEnabled = useMemo(() => {
    if (typeof window === 'undefined') return true
    return new URLSearchParams(window.location.search).get('deco') !== '0'
  }, [])
  const probeEnabled = useMemo(() => {
    if (typeof window === 'undefined') return false
    return new URLSearchParams(window.location.search).get('probe') === '1'
  }, [])
  void hide
  const stageHalf = stage?.halfSize ?? AUTHORED_HALF
  const k = stageHalf / AUTHORED_HALF

  const environment = useMemo(
    () => ({ background: SKY_DARK, fogExp2: [FOG_COLOR, fogDensity] as const }),
    [fogDensity],
  )
  useSceneEnvironment(environment)

  useEffect(() => {
    onReady?.()
  }, [onReady])

  void active

  return (
    <group>
      {show('backdrop') && (
        <Backdrop top="#070a12" horizon="#1d3350" bottom="#04060b" exponent={1.8} cloud={0.35} />
      )}
      {stage && show('stage') && <DioramaBase {...stage} />}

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
        {show('city') && (
          <CityGreybox
            deco={decoEnabled}
            neon={neonIntensity}
            quality={quality}
            wetness={reflection}
            hideGround={hide.has('ground')}
          />
        )}
        {show('track') && <CitySkyTrack speed={trafficSpeed} quality={quality} />}
        {show('traffic') && <CityTraffic speed={trafficSpeed} quality={quality} />}
        {show('roof') && <RoofDetails neon={neonIntensity} />}
        {/* 水洼的真实平面反射（Reflector：镜像相机渲一张 RT，按遮罩贴回路面） */}
        {/* C3 湿面平面反射：Reflector 渲一张镜像 RT，按水洼遮罩贴回路面。
            镜像 pass 里会隐藏地面自身与贴地加法层（reflectionExclusions）。 */}
        {reflection > 0.01 && <WetReflection wetness={reflection} quality={quality} />}
        {/* 涟漪层：只在水洼遮罩内出现（片元里按同一套噪声门控），
            负责「雨点打在水面上」的那一层细碎扩散环。
            它贴在 0.085 高度，比人行道面（0.05）高，不会再出现浮空直边。 */}
        {/* 加法水膜层已移除：它就是之前「彩色碎斑 / 满屏涟漪环」的来源。
            现在涟漪与倒影都在路面材质与 WetReflection 里完成，
            不再叠一层贴地的加法混合面。 */}
        {/* 一次性立方体捕获：给幕墙与湿路面提供真实环境反射 */}
        {/* SceneProbe 默认关闭：它只在第 3 帧捕获一次立方体贴图并写进
            scene.environment，一旦那一帧的画面异常（例如某个材质还没编译完），
            就会把整场 PBR 材质烘成白色——而 MeshBasicMaterial 的轨道/灯带不受影响，
            这与用户 m11348 的「模型全白、轨道正常」完全吻合。
            需要环境反射时用 ?probe=1 打开。 */}
        {show('probe') && probeEnabled && <SceneProbe enabled={quality !== 'low'} />}
      </group>
      {/* 雨在世界坐标里，不跟着展台缩放 */}
      {show('rain') && <CityRain amount={rainAmount} quality={quality} />}
    </group>
  )
}
