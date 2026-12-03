import * as THREE from 'three'

/**
 * 城市材质层：把灰盒的纯色面升级成「玻璃幕墙 + 窗格灯光 + 湿地面」。
 *
 * 设计原则（对齐 docs/REBUILD_PLAN.md 的 V2-C）：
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

float facadeHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
`

const FACADE_FRAGMENT_MAIN = /* glsl */ `
vec3 facadeN = abs(vFacadeNormal);
vec2 facadePlane = facadeN.x > facadeN.z ? vFacadePos.zy : vFacadePos.xy;
if (facadeN.y > 0.5) {
  facadePlane = vec2(0.0);
}

// 夜景立面改用**楼层亮带**而不是逐窗格子：
// 逐窗格子在本项目的视距下每扇窗只有几个像素，加上 Bloom 就糊成一片噪点（用户反复提的问题）。
// 亮带是连续的，远看是「楼里有灯」，近看仍有楼层分隔与水平分段差异。
float floorH = 4.2;
float floorIdx = floor(vFacadePos.y / floorH);
float fy = fract(vFacadePos.y / floorH);
float bandWin = smoothstep(0.24, 0.32, fy) * (1.0 - smoothstep(0.66, 0.74, fy));
float segIdx = floor(facadePlane.x / 6.0);
float segRand = facadeHash(vec2(segIdx + uSeed, floorIdx * 1.7 + uSeed));
float floorRand = facadeHash(vec2(floorIdx + uSeed * 2.3, uSeed));
float floorLit = step(1.0 - uLitRatio * 2.2, floorRand);
float bandLevel = floorLit * mix(0.22, 1.0, segRand);
// 抗摩尔纹：楼层带在屏幕上一像素跨太多时淡出，避免斜视时的细密条纹
vec2 facadeW = fwidth(vec2(facadePlane.x / 6.0, vFacadePos.y / floorH));
float facadeDetail = 1.0 - smoothstep(0.30, 0.85, max(facadeW.x, facadeW.y));
float facadeFace = step(0.5, 1.0 - facadeN.y);
vec3 facadeWarm = vec3(1.00, 0.74, 0.44);
vec3 facadeCool = vec3(0.56, 0.82, 1.00);
vec3 facadeLight = mix(facadeCool, facadeWarm, segRand);

// C1 interior mapping（内景视差）：
// 亮带不是一块平贴的荧光片，而是「窗洞后面的房间」。做法是用视线方向的切向分量
// 去平移房间内的采样坐标——绕着楼走动时，亮带里的明暗分块会跟着滑，读作纵深；
// 再用楼层内的竖直渐变（天花暗、桌面亮）和百叶条纹把房间「填」起来。
vec3 facadeNrmW = normalize(vFacadeNormalW);
vec3 facadeView = normalize(cameraPosition - vFacadeWorld);
vec3 facadeUp = abs(facadeNrmW.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
vec3 facadeTang = normalize(cross(facadeUp, facadeNrmW));
vec3 facadeBit = cross(facadeNrmW, facadeTang);
float facadeFacing = max(0.28, dot(facadeView, -facadeNrmW));
vec2 facadePar = vec2(dot(facadeView, facadeTang), dot(facadeView, facadeBit)) / facadeFacing;
float roomShift = facadePar.x * 2.4 + facadePar.y * 0.9;

// 房间内的横向分块（窗列宽 5.4，比 6.0 的幕墙分段略窄，形成「窗洞」而不是整片墙）
float roomStrip = fract((facadePlane.x + roomShift) / 5.4);
float roomMask = smoothstep(0.05, 0.26, roomStrip) * (1.0 - smoothstep(0.66, 0.90, roomStrip));
// 竖直：靠天花更暗、中间（桌面高度）最亮
float roomVertical = mix(0.55, 1.05, smoothstep(0.24, 0.62, fy));
// 百叶：细横条纹，随房间随机相位
float roomBlinds = 1.0 - 0.28 * step(0.55, fract(fy * 8.0 + segRand * 3.1));
float roomInterior = roomVertical * mix(0.72, 1.0, roomMask) * roomBlinds;

totalEmissiveRadiance += bandWin * bandLevel * facadeLight * uWindowIntensity * facadeDetail * facadeFace * roomInterior;
// 内景外溢的一点点冷光（玻璃后面不是纯黑）
diffuseColor.rgb += vec3(0.020, 0.028, 0.042) * bandWin * facadeDetail * facadeFace * uWindowIntensity;
diffuseColor.rgb *= mix(vec3(0.82), vec3(1.0), bandWin * facadeDetail * facadeFace * 0.55);
// 底层商业灯带：只有朝外的面、贴近台基的一段
float shopBand = (1.0 - smoothstep(0.6, 3.4, vFacadePos.y)) * facadeFace;
totalEmissiveRadiance += shopBand * vec3(0.45, 0.85, 1.0) * uWindowIntensity * 0.2 * facadeDetail;
`

export interface FacadeOptions {
  color: string
  litRatio: number
  windowIntensity: number
  seed: number
  roughness?: number
  metalness?: number
}

export function createFacadeMaterial(options: FacadeOptions): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color: options.color,
    roughness: options.roughness ?? 0.42,
    metalness: options.metalness ?? 0.55,
  })
  const uniforms = {
    uLitRatio: { value: options.litRatio },
    uWindowIntensity: { value: options.windowIntensity },
    uSeed: { value: options.seed },
  }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uLitRatio = uniforms.uLitRatio
    shader.uniforms.uWindowIntensity = uniforms.uWindowIntensity
    shader.uniforms.uSeed = uniforms.uSeed
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${FACADE_VERTEX_PATCH}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${FACADE_VERTEX_MAIN}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FACADE_FRAGMENT_PATCH}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FACADE_FRAGMENT_MAIN}`)
  }
  material.customProgramCacheKey = () => 'view-city-facade-v11'
  return material
}

const ROAD_FRAGMENT_PATCH = /* glsl */ `
varying vec3 vRoadWorld;
varying vec2 vRoadLocal;
uniform float uWetness;
uniform float uNeon;
uniform float uSurface;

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

/** 积水遮罩：三层不同频率的噪声叠加，湿滑程度越高覆盖越广。0 = 干路面，1 = 积水。 */
float roadPuddle(vec2 q, float wet) {
  // 只要一层超低频噪声：不做多层叠加，水洼就是几块干净的大斑，
  // 也就不存在碎纹理（用户 m08654：先不要噪声，要看到明显的水坑）。
  float v = roadNoise(q * 0.09 + 3.1);
  float spread = mix(1.0, 0.60, uSurface);
  // 阈值随 wetness 移动（与水膜层 / 反射层同参）：wet=0 时几乎没有水洼。
  float lo = 0.66 - wet * 0.24 * spread;
  // 湿滑度为 0 时**彻底没有水洼**：噪声分布尾部仍有几个百分点会越过阈值，
  // 所以不再靠阈值兜底，直接门控掉（用户 m08863：要的是这片积水删掉）。
  return smoothstep(lo, lo + 0.18, v) * step(0.005, wet);
  }
`

const ROAD_FRAGMENT_MAIN = /* glsl */ `
// 干路面：哑光沥青；积水：粗糙度压到 0.05、金属度抬到 0.92，
// 于是场景环境贴图（SceneProbe 捕获的真实楼体霓虹）整块映出来。
float pudRough = roadPuddle(vRoadLocal, uWetness);
// 水洼内压到 0.10：不需要像玻璃一样锐，软一点反而更像湿沥青
roughnessFactor = mix(roughnessFactor, 0.075, pudRough);
`

const ROAD_FRAGMENT_METAL = /* glsl */ `
float pudMetal = roadPuddle(vRoadLocal, uWetness);
// 水洼把底色压暗成「映着夜空的深蓝灰」，倒影交给 WetReflection 那层真实反射，
// 这里只负责让水洼本身比干路面暗、且有一点冷色倾向。
metalnessFactor = mix(metalnessFactor, 0.20, pudMetal);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.065, 0.095), pudMetal * 0.85);
// 极轻的霓虹染色（去掉逐像素花色，避免「脏」）
diffuseColor.rgb += vec3(0.05, 0.11, 0.16) * pudMetal * 0.35 * uNeon;
`

const ROAD_FRAGMENT_NORMAL = /* glsl */ `
float pudNormal = roadPuddle(vRoadLocal, uWetness);
// 水洼法线只做极低频(约 1 米)微扰：高频扰动会把 IBL 高光打碎成一圈圈碎纹
// （用户 m08733「框中这块还是有奇怪纹路」的真因，振幅与频率都必须很小）
vec2 rip = vec2(
  roadNoise(vRoadLocal * 0.85 + 1.3),
  roadNoise(vRoadLocal * 0.95 + 7.9)
) - 0.5;
normal = normalize(normal + vec3(rip.x, rip.y, 0.0) * 0.10 * pudNormal);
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
  }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = uniforms.uWetness
    shader.uniforms.uNeon = uniforms.uNeon
    shader.uniforms.uSurface = uniforms.uSurface
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${ROAD_VERTEX_PATCH}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${ROAD_VERTEX_MAIN}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${ROAD_FRAGMENT_PATCH}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${ROAD_FRAGMENT_MAIN}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${ROAD_FRAGMENT_METAL}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${ROAD_FRAGMENT_NORMAL}`)
  }
  // 改动下面的片元补丁时必须 bump 这个 key：three 会按 key 复用已编译的程序，
  // key 不变时页面不刷新就会继续跑旧着色器（积水删了但画面还有水洼就是这个原因）。
  material.customProgramCacheKey = () => 'view-city-wetroad-v3'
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
  ctx.fillStyle = '#03080f'
  ctx.fillRect(0, 0, size, size)
  const hue = seed % 2 === 0 ? '#59d4ff' : '#7cf0c0'
  ctx.strokeStyle = hue
  ctx.globalAlpha = 0.9
  ctx.lineWidth = 2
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
  // 信息条
  ctx.globalAlpha = 0.75
  for (let i = 0; i < 6; i += 1) {
    const y = size * 0.72 + i * 12
    const w = 40 + ((seed * 37 + i * 53) % 90)
    ctx.fillRect(24, y, w, 5)
  }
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
  const palette = ['#ff5f7e', '#59d4ff', '#ffd166', '#8b5cf6', '#7cf0c0']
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
