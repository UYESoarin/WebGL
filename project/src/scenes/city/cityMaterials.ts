import * as THREE from 'three'
import { CITY_HALF, ROAD_CENTER, ROAD_INNER, createLampPositions } from './roadPlan'

/** 路网常量与灯位：地面 shader 解析光照用（模块级算一次） */
const PLAN = {
  cityHalf: CITY_HALF,
  roadCenter: ROAD_CENTER,
  roadInner: ROAD_INNER,
  lamps: createLampPositions(),
}

/**
 * 城市材质层：把灰盒的纯色面升级成「玻璃幕墙 + 窗格灯光 + 湿地面」。
 *
 * 设计原则（对齐 docs/refs/r3-references.md 的 R3.1 城市条目）：
 *   - 窗格在**对象空间**按世界尺度切分（列宽 ≈1.9、层高 ≈3.3），所以楼变高变宽时窗格不会拉伸；
 *   - 亮灯比例 `litRatio` 控制在 8%–20%，并带「整层成组亮/暗」，避免满屏白点；
 *   - 顶面不生成窗格（用 `normal.y` 屏蔽），这是 v4 时代的旧 bug；
 *   - 湿地面不用平面反射 RT，改用「粗糙度被积水噪声压低 + 环境贴图反射」的近似，
 *     在程序化 IBL 下就有湿地高光，成本远低于每帧多渲染一遍场景。
 */

const FACADE_VERTEX_PATCH = /* glsl */ `
varying vec3 vFacadePos;
varying vec3 vFacadeNormal;
varying vec3 vFacadeNormalW;
varying vec3 vFacadeWorld;
`

const FACADE_VERTEX_MAIN = /* glsl */ `
vFacadePos = position;
vFacadeNormal = normal;
#ifdef USE_INSTANCING
  mat4 facadeModel = modelMatrix * instanceMatrix;
#else
  mat4 facadeModel = modelMatrix;
#endif
vFacadeWorld = (facadeModel * vec4(position, 1.0)).xyz;
vFacadeNormalW = normalize(mat3(facadeModel) * normal);
`

const FACADE_FRAGMENT_PATCH = /* glsl */ `
varying vec3 vFacadePos;
varying vec3 vFacadeNormal;
varying vec3 vFacadeNormalW;
varying vec3 vFacadeWorld;
uniform float uLitRatio;
uniform float uWindowIntensity;
uniform float uSeed;
uniform float uStyle;
uniform vec2 uSizeXZ;
uniform float uHeight;
uniform float uTierBase;

float facadeHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

/** 平滑值噪声（雨痕/污渍用；比哈希直接插值便宜，足够低频使用） */
float facadeNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = facadeHash(i);
  float b = facadeHash(i + vec2(1.0, 0.0));
  float c = facadeHash(i + vec2(0.0, 1.0));
  float d = facadeHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
`

const FACADE_FRAGMENT_MAIN = /* glsl */ `
vec3 facadeN = abs(vFacadeNormal);
vec2 facadePlane = facadeN.x > facadeN.z ? vFacadePos.zy : vFacadePos.xy;
if (facadeN.y > 0.5) {
  facadePlane = vec2(0.0);
}

// === 米制窗格 + 室内映射 + 远景均值 ===
// 配方移植自 MOTHLIGHT（docs/refs/mothlight.md 第 2 节）。
// 尺度基准：单行道宽 9 单位 = 16 m → 1 单位 ≈ 1.78 m（用户 m10472 指定以路宽为参考尺度）。
// uStyle 0 = 塔（窄窗 1.5 m × 层高 3.6 m = 0.84 × 2.02 单位）
//        1 = 办公（2.4 × 3.2 m = 1.35 × 1.80）、2 = 商业（4.2 × 2.9 m = 2.36 × 1.63）
vec2 facadeCell = uStyle < 0.5 ? vec2(3.20, 5.10) : uStyle < 1.5 ? vec2(4.40, 5.00) : vec2(6.60, 4.60);
float facadeWallW = facadeN.x > facadeN.z ? uSizeXZ.y : uSizeXZ.x;
float facadeCols = max(1.0, floor((facadeWallW - 0.56) / facadeCell.x));
float facadeMargin = (facadeWallW - facadeCols * facadeCell.x) * 0.5;
// 局部坐标是「以盒子中心为原点」，先平移成 0..W（MOTHLIGHT 的 vFace.x 也是这个约定）
float facadeU = facadePlane.x + facadeWallW * 0.5;
// 竖向必须用「距本段底边的高度」：盒子几何的原点在中心，直接拿 vFacadePos.y
// 会让整栋楼的下面一半全被当成「底层店面」而空掉（v12 楼房发空的真因）。
float facadeLocalY = vFacadePos.y - uTierBase;
vec2 facadeGrid = vec2((facadeU - facadeMargin) / facadeCell.x, facadeLocalY / facadeCell.y);
vec2 facadeId = floor(facadeGrid);
vec2 facadeF = fract(facadeGrid);
// 底层留给店铺：店面区高度 = 1.35 层（约一层半），其上是标准层；顶部 0.67 留女儿墙
float facadeShopH = facadeCell.y * 1.35;
float facadeInb = step(facadeShopH, facadeLocalY) * step(facadeLocalY, uHeight - 0.67)
  * step(facadeMargin, facadeU) * step(facadeU, facadeWallW - facadeMargin);
vec2 facadePad = uStyle < 1.5 ? vec2(0.14, 0.20) : vec2(0.04, 0.24);
vec2 facadeWf = (facadeF - facadePad) / (1.0 - 2.0 * facadePad);
vec2 facadeKey = facadeId + vec2(uSeed * 71.3, uSeed * 13.7);
// 亮灯：逐窗 + 6% 整层成组 + 10% 楼层全暗（MOTHLIGHT 的 lit 公式）
float facadeFloorR = facadeHash(vec2(facadeId.y * 1.7 + uSeed * 91.0, uSeed));
float facadeLit = max(step(1.0 - uLitRatio, facadeHash(facadeKey)), step(0.94, facadeFloorR)) * step(0.1, facadeFloorR);

// 室内映射：视线与窗后 0.9 单位（≈3.4 m）深的盒子求交，命中哪面画什么
vec3 facadeVd = normalize(vFacadeWorld - cameraPosition);
vec3 facadeNrmV = normalize(vFacadeNormalW);
vec3 facadeRay = vec3(abs(facadeNrmV.x) > 0.5 ? facadeVd.z : facadeVd.x, facadeVd.y, max(-dot(facadeVd, facadeNrmV), 0.03));
vec2 facadeRs = facadeCell * (1.0 - 2.0 * facadePad);
vec3 facadeO = vec3(facadeWf * facadeRs, 0.0);
vec3 facadeDir = vec3(abs(facadeRay.x) < 1e-4 ? 1e-4 : facadeRay.x, abs(facadeRay.y) < 1e-4 ? 1e-4 : facadeRay.y, facadeRay.z);
vec3 facadeT3 = (vec3(facadeDir.x > 0.0 ? facadeRs.x : 0.0, facadeDir.y > 0.0 ? facadeRs.y : 0.0, 1.9) - facadeO) / facadeDir;
float facadeT = min(facadeT3.x, min(facadeT3.y, facadeT3.z));
vec3 facadeHit = facadeO + facadeDir * facadeT;
float facadeFade = 1.0 - 0.5 * facadeHit.z / 1.9;
vec3 facadeRoom = vec3(0.72) * facadeFade;
// 室内家具/挂画只在「窗格还认得出」时画；远了就退回纯色房间，
// 否则小格子里的细节会变成一片噪点。
float facadeNear = 1.0 - smoothstep(0.10, 0.28, max(fwidth(facadeGrid.x), fwidth(facadeGrid.y)));
if (facadeNear > 0.001 && facadeT3.z <= facadeT + 1e-4) {
  vec2 facadeQ = facadeHit.xy / facadeRs;
  float furn = smoothstep(0.38, 0.34, facadeQ.y) * step(0.3, facadeHash(facadeKey + 5.0));
  float pic = step(abs(facadeQ.x - 0.3 - 0.4 * facadeHash(facadeKey + 6.0)), 0.13)
    * step(abs(facadeQ.y - 0.62), 0.14) * step(0.55, facadeHash(facadeKey + 8.0));
  vec3 roomDetail = vec3(0.62 - 0.42 * furn) * facadeFade + vec3(0.25, 0.55, 0.9) * pic * 0.5;
  facadeRoom = mix(facadeRoom, roomDetail, facadeNear);
} else if (facadeT3.y <= facadeT + 1e-4) {
  facadeRoom = (facadeDir.y > 0.0 ? vec3(0.95) : vec3(0.36)) * facadeFade;
}
// 窗色与亮度：55% 暖 / 30% 冷 / 15% 楼体色
float facadePick = facadeHash(facadeKey + 3.1);
vec3 facadeWc = facadePick < 0.55 ? vec3(1.0, 0.70, 0.40)
  : facadePick < 0.85 ? vec3(0.55, 0.80, 1.0) : mix(diffuseColor.rgb, vec3(1.0), 0.25);
float facadeBright = 0.30 + 0.85 * facadeHash(facadeKey + 7.7);
vec3 facadeWin = mix(vec3(0.010, 0.014, 0.024) * (0.5 + facadeRoom), facadeWc * facadeBright * facadeRoom * 0.82, facadeLit);
// 窗框 + 掠射玻璃反光（原先每扇窗里还有 16 道百叶细线，
// 远看就是一片密密麻麻的格子——用户 m11032 指的就是它，已删除）
float facadeEdge = min(min(facadeWf.x, 1.0 - facadeWf.x), min(facadeWf.y, 1.0 - facadeWf.y));
facadeWin *= 0.2 + 0.8 * smoothstep(0.0, 0.05, facadeEdge);
facadeWin += vec3(0.02, 0.03, 0.055) * pow(clamp(1.0 - facadeRay.z, 0.0, 1.0), 3.0);
float facadeInside = step(0.0, facadeWf.x) * step(facadeWf.x, 1.0) * step(0.0, facadeWf.y) * step(facadeWf.y, 1.0);
float facadeFace = step(0.5, 1.0 - facadeN.y);
// 楼层线：每扇窗底部一条更亮的窄带（窗台/楼板挑出）
float facadeLedge = 1.0 + 0.9 * smoothstep(0.08, 0.05, facadeF.y) * facadeInb;
// 远景平均：窗格小于 ~3 px 时混到「这栋楼的平均亮度」，避免闪烁
float facadeAa = max(fwidth(facadeGrid.x), fwidth(facadeGrid.y));
float facadeFar = smoothstep(0.35, 0.9, facadeAa);
vec3 facadeAvg = diffuseColor.rgb * uWindowIntensity * (0.05 + uLitRatio * 0.55);
vec3 facadeEmis = facadeWin * facadeInside * facadeInb * facadeFace * uWindowIntensity * facadeLedge;
facadeEmis = mix(facadeEmis, facadeAvg * facadeFace, facadeFar);
totalEmissiveRadiance += facadeEmis;
// 玻璃比墙暗；窗洞外仍是墙体
diffuseColor.rgb *= mix(1.0, mix(0.55, 0.9, facadeFar), facadeInside * facadeInb);
diffuseColor.rgb += vec3(0.018, 0.026, 0.040) * facadeFar * facadeFace;
// ── 底层店铺带（C-A）：橱窗 + 开合门（无雨棚、无招牌长条）──
// 用户 m10867：去掉雨棚与那条贯穿整栋的长条，卷帘门改成开合门。
float shopT = 1.0 - smoothstep(facadeShopH - 0.45, facadeShopH, facadeLocalY);
float shopIn = shopT * facadeFace * step(facadeMargin, facadeU) * step(facadeU, facadeWallW - facadeMargin);
if (shopIn > 0.001) {
  float ux = (facadeU - facadeMargin) / 3.2;
  float unitId = floor(ux);
  float uf = fract(ux);
  float unitRand = facadeHash(vec2(unitId * 1.31 + uSeed * 17.0, uSeed * 3.7));
  // 开合门：约 1/3 的店铺开门（中间 32% 宽），门洞是暗的、底部透一点室内暖光
  float door = step(0.66, unitRand) * step(abs(uf - 0.5), 0.16);
  // 门框：门洞两侧一条细亮边，读起来像"两扇开着的门"
  float doorFrame = step(abs(uf - 0.5), 0.175) * (1.0 - step(abs(uf - 0.5), 0.145));
  // 橱窗：暖光 + 两层货架线
  float shelfY = fract((facadeLocalY - 0.25) * 1.6);
  float shelf = 0.55 + 0.45 * smoothstep(0.06, 0.015, abs(shelfY - 0.42));
  vec3 shopLight = mix(vec3(1.0, 0.60, 0.30), vec3(0.92, 0.88, 1.0), step(0.5, unitRand));
  shopLight *= 0.55 + 0.45 * unitRand;
  // 门洞内部：底部 40% 更亮（室内灯从门里漏出来），上部近黑
  float doorInner = 0.12 + 0.5 * (1.0 - smoothstep(0.0, facadeShopH * 0.55, facadeLocalY));
  vec3 shopCol = mix(shopLight * shelf, shopLight * 0.35 + vec3(0.02), door);
  shopCol = shopCol * 0.85;
  totalEmissiveRadiance += shopCol * shopIn * uWindowIntensity * 0.18 * (1.0 - facadeFar);
  totalEmissiveRadiance += vec3(0.9, 0.75, 0.55) * doorFrame * shopIn * 0.12 * uWindowIntensity;
  totalEmissiveRadiance += vec3(1.0, 0.72, 0.45) * door * doorInner * shopIn * 0.12 * uWindowIntensity;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.048, 0.056), shopIn * 0.55);
}

// === C-A：竖向雨痕 + 街光洗墙 ===
// 雨痕：u 方向低频、y 方向几乎不变化 → 拉成一条条竖直污迹。
// 只压漫反射（不打自发光），否则窗户会被「雨痕」切碎。
float facadeStreak = smoothstep(0.52, 0.94, facadeNoise(vec2(facadeU * 1.9, facadeLocalY * 0.07 + uSeed * 3.1)));
diffuseColor.rgb *= 1.0 - facadeStreak * 0.30 * (1.0 - facadeFar) * (1.0 - shopIn);

// 街光洗墙：只让楼体最下面 ~2 个单位被暖光扫到（原 0.42 的衰减太慢、
// 0.16 的强度叠上 Bloom 会把整栋楼下部烧成白片——用户 m11250 的反馈）。
float streetWash = exp(-facadeLocalY * 1.2) * 0.055;
totalEmissiveRadiance += vec3(1.0, 0.66, 0.38) * streetWash * uWindowIntensity * (1.0 - facadeFar);

// 立面自发光总上限（全立面生效，不只是店铺分支）：
// Bloom 阈值是 1.25，立面一旦大片越过它，泛光会在屏幕上摊成一整片白幕
// ——用户 m11400「直视楼房下半就白屏」正是这个。钳到 1.0 之后，
// 只有霓虹灯箱与全息屏（独立材质）允许爆亮。
totalEmissiveRadiance = min(totalEmissiveRadiance, vec3(1.0));
`

export interface FacadeOptions {
  color: string
  litRatio: number
  windowIntensity: number
  seed: number
  roughness?: number
  metalness?: number
  /** 0 = 塔（窄窗 1.5 m）、1 = 办公（2.4 m）、2 = 商业（4.2 m） */
  style?: number
  /** 楼体 x/z 尺寸（单位） */
  size?: readonly [number, number]
  /** 楼体高度（单位） */
  height?: number
  /** 该段在对象空间里的底边 y（盒子是 -h/2，挤出体是 0） */
  baseY?: number
}


export function createFacadeMaterial(options: FacadeOptions): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color: options.color,
    roughness: options.roughness ?? 0.42,
    metalness: options.metalness ?? 0.55,
  })
  const uniforms = {
    uLitRatio: { value: options.litRatio },
    uStyle: { value: options.style ?? 1 },
    uSizeXZ: { value: new THREE.Vector2(options.size?.[0] ?? 16, options.size?.[1] ?? 16) },
    uHeight: { value: options.height ?? 60 },
    uWindowIntensity: { value: options.windowIntensity },
    uSeed: { value: options.seed },
  }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uLitRatio = uniforms.uLitRatio
    shader.uniforms.uStyle = uniforms.uStyle
    shader.uniforms.uSizeXZ = uniforms.uSizeXZ
    shader.uniforms.uHeight = uniforms.uHeight
    shader.uniforms.uWindowIntensity = uniforms.uWindowIntensity
    shader.uniforms.uSeed = uniforms.uSeed
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${FACADE_VERTEX_PATCH}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${FACADE_VERTEX_MAIN}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FACADE_FRAGMENT_PATCH}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FACADE_FRAGMENT_MAIN}`)
  }
  material.customProgramCacheKey = () => 'view-city-facade-v17'
  return material
}

const ROAD_FRAGMENT_PATCH = /* glsl */ `
varying vec3 vRoadWorld;
varying vec2 vRoadLocal;
uniform float uWetness;
uniform float uNeon;
uniform float uSurface;
uniform float uTime;
// C5：解析光照所需的路网常量与灯位（x=CITY_HALF, y=ROAD_CENTER, z=ROAD_INNER）
uniform vec4 uPlan;
uniform vec2 uLamp0;
uniform vec2 uLamp1;
uniform vec2 uLamp2;

float roadHash(vec2 p) {
  return fract(sin(dot(p, vec2(269.5, 183.3))) * 43758.5453);
}
float roadNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = roadHash(i);
  float b = roadHash(i + vec2(1.0, 0.0));
  float c = roadHash(i + vec2(0.0, 1.0));
  float d = roadHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

/**
 * 雨点涟漪：稀疏格子里一圈圈扩散环。
 * 返回 vec3(环带强度, 径向 x, 径向 y) —— 法线用它求扰动方向，
 * 高光用它挑亮波峰，两处共用同一个函数，环的位置才能对上。
 */
vec3 roadRipple(vec2 q) {
  vec2 rp = q * 0.30;
  vec2 cell = floor(rp);
  float hh = roadHash(cell);
  if (hh < 0.40) return vec3(0.0);
  vec2 ctr = cell + 0.5 + (vec2(roadHash(cell + 13.3), roadHash(cell + 7.7)) - 0.5) * 0.75;
  vec2 dv = rp - ctr;
  float dd = length(dv) + 1e-4;
  float phase = fract(uTime * (0.70 + 0.80 * hh) + hh);
  // 波速 24/单位、衰减 exp(-3.6d)：一格里能看清 2–3 圈往外推
  float ring = sin(dd * 24.0 - phase * 6.2831) * exp(-dd * 3.6);
  return vec3(ring, dv / dd * ring);
}

/** 积水遮罩：三层不同频率的噪声叠加，湿滑程度越高覆盖越广。0 = 干路面，1 = 积水。 */
float roadPuddle(vec2 q, float wet) {
  // 两级结构：低频决定「哪一片是湿的」，中频把这片切成几块碎水面。
  // 只用噪声采样、不做逐像素抖动，所以碎而不脏（之前的「麻点」是三层高频叠加）。
  vec2 p = q * 0.075 + vec2(3.1, 1.7);
  float base = roadNoise(p) * 0.62 + roadNoise(p * 2.35 + 11.0) * 0.38;
  // 中频掩码：在 base 高的地方再切几刀，一摊变成几小块
  float shard = smoothstep(0.28, 0.62, roadNoise(q * 0.17 + vec2(5.3, 9.1)));
  float n = base * mix(1.0, shard, 0.55);
  float spread = mix(1.0, 0.60, uSurface);
  // wet=0 → 0.60（几乎不出现）；wet=1 → 0.26（碎块铺满大半路面）
  float lo = 0.60 - wet * 0.34 * spread;
  return smoothstep(lo, lo + 0.085, n) * step(0.005, wet);
  }
`

const ROAD_FRAGMENT_MAIN = /* glsl */ `
// 干路面：哑光沥青；积水：粗糙度压到 0.05、金属度抬到 0.92，
// 于是场景环境贴图（SceneProbe 捕获的真实楼体霓虹）整块映出来。
float pudRough = roadPuddle(vRoadLocal, uWetness);
// 水洼内压到 0.10：不需要像玻璃一样锐，软一点反而更像湿沥青
roughnessFactor = mix(roughnessFactor, 0.06, pudRough);
`

const ROAD_FRAGMENT_METAL = /* glsl */ `
float pudMetal = roadPuddle(vRoadLocal, uWetness);
// 水洼把底色压暗成「映着夜空的深蓝灰」，倒影交给 WetReflection 那层真实反射，
// 这里只负责让水洼本身比干路面暗、且有一点冷色倾向。
metalnessFactor = mix(metalnessFactor, 0.14, pudMetal);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.030, 0.042, 0.062), pudMetal * 0.9);
// 极轻的霓虹染色（去掉逐像素花色，避免「脏」）
diffuseColor.rgb += vec3(0.05, 0.11, 0.16) * pudMetal * 0.35 * uNeon;
// 涟漪波峰挑亮：环带正相位处提一点冷白，让「一圈圈往外推」看得见
// （夜景环境光弱，只靠法线扰动高光太不明显）
float rippleCrest = max(roadRipple(vRoadLocal).x, 0.0);
diffuseColor.rgb += vec3(0.42, 0.58, 0.70) * rippleCrest * 0.22 * pudMetal * (0.5 + uNeon * 0.5);
`

const ROAD_FRAGMENT_NORMAL = /* glsl */ `
float pudNormal = roadPuddle(vRoadLocal, uWetness);
// 底噪（极低频）：让水面不是绝对平的镜子
vec2 rip = vec2(
  roadNoise(vRoadLocal * 0.85 + 1.3),
  roadNoise(vRoadLocal * 0.95 + 7.9)
) - 0.5;
// 雨点涟漪：法线偏转幅度 0.10 -> 0.45，肉眼能看出水面在动
vec3 ripple = roadRipple(vRoadLocal);
rip += ripple.yz * 2.4;
normal = normalize(normal + vec3(rip.x, rip.y, 0.0) * 0.45 * pudNormal);
`

const ROAD_FRAGMENT_LIGHT = /* glsl */ `
// ── C5：解析灯池 + LED 路缘 + 车道线 ──
// 全部在 shader 里按世界坐标算，零额外 draw call、零额外材质。
vec2 lp = vRoadLocal;
float pool = exp(-dot(lp - uLamp0, lp - uLamp0) * 0.083)
  + exp(-dot(lp - uLamp1, lp - uLamp1) * 0.083)
  + exp(-dot(lp - uLamp2, lp - uLamp2) * 0.083);
// 亮度预算：三盏灯的 exp 项在灯下各自等于 1，合起来峰值 3，
// 再乘 (0.6+uNeon*0.4) 能到 4 以上——远超 Bloom 阈值 1.7，
// 整块地面会泛光摊成白幕（用户 m11489「场景总是全白」）。
// 这里既压系数又上限，保证灯下最亮处也在阈值以内。
pool *= 0.16 * (0.6 + uNeon * 0.4);
totalEmissiveRadiance += vec3(1.0, 0.72, 0.42) * min(pool, 0.80);

// LED 路缘：贴着两条外缘的细亮线
float edgeX = smoothstep(0.26, 0.10, abs(lp.x - (uPlan.x - 0.5)));
float edgeZ = smoothstep(0.26, 0.10, abs(lp.y - (uPlan.x - 0.5)));
float curb = max(edgeX, edgeZ) * step(uPlan.x - 1.6, max(lp.x, lp.y));
totalEmissiveRadiance += vec3(0.30, 0.82, 1.0) * curb * min(0.55 + uNeon * 0.55, 0.9);

// 中心虚线已按用户要求去掉（m11227：把虚线去了）。
// 保留变量占位说明：路面现在只有灯池 + LED 路缘两条自发光。

// 路面是画面里面积最大的一块，任何一项越过 Bloom 阈值都会整屏泛白。
totalEmissiveRadiance = min(totalEmissiveRadiance, vec3(1.0));
`

const ROAD_VERTEX_PATCH = /* glsl */ `
varying vec3 vRoadWorld;
varying vec2 vRoadLocal;
`

const ROAD_VERTEX_MAIN = /* glsl */ `
vRoadWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
// 水洼形状必须用「编排坐标」：否则随展台缩放，整条路只剩一两滩
vRoadLocal = position.xz;
`

export function createWetRoadMaterial(options: {
  color: string
  wetness: number
  neon: number
  /** 'sidewalk' 会收紧积水、抬高基础粗糙度（铺装面不像沥青那么湿） */
  surface?: 'road' | 'sidewalk'
}): THREE.MeshStandardMaterial {
  const isWalk = options.surface === 'sidewalk'
  const material = new THREE.MeshStandardMaterial({
    color: options.color,
    roughness: isWalk ? 0.92 : 0.88,
    metalness: isWalk ? 0.02 : 0.06,
  })
  const uniforms = {
    uWetness: { value: options.wetness },
    uNeon: { value: options.neon },
    uSurface: { value: isWalk ? 1 : 0 },
    uTime: { value: 0 },
    uPlan: { value: new THREE.Vector4(PLAN.cityHalf, PLAN.roadCenter, PLAN.roadInner, 0) },
    uLamp0: { value: new THREE.Vector2(PLAN.lamps[0].x, PLAN.lamps[0].z) },
    uLamp1: { value: new THREE.Vector2(PLAN.lamps[1].x, PLAN.lamps[1].z) },
    uLamp2: { value: new THREE.Vector2(PLAN.lamps[2].x, PLAN.lamps[2].z) },
  }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = uniforms.uWetness
    shader.uniforms.uNeon = uniforms.uNeon
    shader.uniforms.uSurface = uniforms.uSurface
    shader.uniforms.uTime = uniforms.uTime
    shader.uniforms.uPlan = uniforms.uPlan
    shader.uniforms.uLamp0 = uniforms.uLamp0
    shader.uniforms.uLamp1 = uniforms.uLamp1
    shader.uniforms.uLamp2 = uniforms.uLamp2
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${ROAD_VERTEX_PATCH}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${ROAD_VERTEX_MAIN}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${ROAD_FRAGMENT_PATCH}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${ROAD_FRAGMENT_MAIN}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${ROAD_FRAGMENT_METAL}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${ROAD_FRAGMENT_NORMAL}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${ROAD_FRAGMENT_LIGHT}`)
  }
  // 改动下面的片元补丁时必须 bump 这个 key：three 会按 key 复用已编译的程序，
  // key 不变时页面不刷新就会继续跑旧着色器（积水删了但画面还有水洼就是这个原因）。
  // 把 uniform 暴露给外部（CityGreybox 每帧写 uTime、滑条写 uWetness）。
  // 少了这一行，外部读不到 uniforms.uTime，涟漪的相位永远停在 0 —— 就是「涟漪不会动」。
  material.userData.uniforms = uniforms
  material.customProgramCacheKey = () => 'view-city-wetroad-v10'
  return material
}

/** 全息广告牌纹理：雷达环 + 信息条 + 扫描线（程序化，零外部资源）。 */
export function createHoloScreenTexture(seed = 1): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(canvas)
  // 霓虹底：深紫黑 + 品红/青的辉光，替代原来偏工业风的青绿
  ctx.fillStyle = '#0a0418'
  ctx.fillRect(0, 0, size, size)
  const NEON = ['#00e5ff', '#ff2df5', '#8b5cf6']
  const hue = NEON[seed % NEON.length]
  const glow = ctx.createRadialGradient(size * 0.5, size * 0.45, 8, size * 0.5, size * 0.45, size * 0.62)
  glow.addColorStop(0, hue)
  glow.addColorStop(0.45, hue + '55')
  glow.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.globalAlpha = 0.35
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, size, size)
  ctx.globalAlpha = 1
  ctx.strokeStyle = hue
  ctx.strokeStyle = hue
  ctx.globalAlpha = 1
  ctx.lineWidth = 3
  // 外框
  ctx.strokeRect(10, 10, size - 20, size - 20)
  // 雷达环
  const cx = size * 0.5
  const cy = size * 0.44
  for (let i = 1; i <= 3; i += 1) {
    ctx.globalAlpha = 0.35 + i * 0.12
    ctx.beginPath()
    ctx.arc(cx, cy, 18 + i * 26, 0, Math.PI * 2)
    ctx.stroke()
  }
  // 扫描扇形
  ctx.globalAlpha = 0.5
  ctx.beginPath()
  ctx.moveTo(cx, cy)
  ctx.arc(cx, cy, 96, -0.5, 0.5)
  ctx.closePath()
  ctx.fillStyle = hue
  ctx.fill()
  // 信息条（霓虹粉 + 青交替）
  ctx.globalAlpha = 0.75
  for (let i = 0; i < 6; i += 1) {
    const y = size * 0.72 + i * 12
    const w = 40 + ((seed * 37 + i * 53) % 90)
    ctx.fillStyle = i % 2 === 0 ? '#ff2df5' : '#00e5ff'
    ctx.fillRect(24, y, w, 5)
  }
  // 白芯：屏幕中心有过曝高光，远看更像一块「亮着的屏」
  const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, 90)
  core.addColorStop(0, 'rgba(255,255,255,0.95)')
  core.addColorStop(0.35, 'rgba(255,255,255,0.35)')
  core.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.globalAlpha = 1
  ctx.fillStyle = core
  ctx.fillRect(0, 0, size, size)
  // 扫描线
  ctx.globalAlpha = 0.16
  ctx.fillStyle = '#ffffff'
  for (let y = 0; y < size; y += 4) ctx.fillRect(0, y, size, 1)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  // 斜视时的高频闪烁（用户看到的「噪点」）主要来自贴图采样，开各向异性 + mipmap
  texture.anisotropy = 8
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  return texture
}

/** 霓虹灯箱/招牌纹理：横向渐变条 + 断字。 */
export function createNeonSignTexture(seed = 0): THREE.CanvasTexture {
  const w = 256
  const h = 64
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(canvas)
  const palette = ['#ff2d95', '#00e5ff', '#ffb300', '#b14cff', '#7cf0c0']
  const color = palette[seed % palette.length]
  ctx.fillStyle = '#05070d'
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = color
  ctx.globalAlpha = 0.95
  ctx.fillRect(6, 8, w - 12, h - 16)
  ctx.fillStyle = '#05070d'
  ctx.globalAlpha = 1
  const bars = 3 + (seed % 4)
  for (let i = 0; i < bars; i += 1) {
    const bw = 12 + ((seed * 29 + i * 17) % 34)
    ctx.fillRect(20 + i * 58, 20, bw, h - 40)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  // 斜视时的高频闪烁（用户看到的「噪点」）主要来自贴图采样，开各向异性 + mipmap
  texture.anisotropy = 8
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  return texture
}

/**
 * 柔和圆形光斑贴图（径向衰减），用于路灯落地光斑与灯罩泛光。
 * 1024 太大，128 足够——它只做低频发光，不需要细节。
 */
export function createGlowTexture(): THREE.CanvasTexture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  gradient.addColorStop(0, 'rgba(255, 255, 255, 1)')
  gradient.addColorStop(0.35, 'rgba(255, 255, 255, 0.55)')
  gradient.addColorStop(0.7, 'rgba(255, 255, 255, 0.14)')
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, size, size)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}
