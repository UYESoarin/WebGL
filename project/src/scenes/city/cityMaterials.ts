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
`

const FACADE_VERTEX_MAIN = /* glsl */ `
vFacadePos = position;
vFacadeNormal = normal;
`

const FACADE_FRAGMENT_PATCH = /* glsl */ `
varying vec3 vFacadePos;
varying vec3 vFacadeNormal;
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
// 窗格世界尺度：列宽 3.0、层高 4.6（16 宽的塔 = 5 列、96 高 = 21 层）。
// 太小会在大屏上糊成噪点，太大又不像办公楼——3.0/4.6 是折中值。
vec2 facadeCell = vec2(facadePlane.x / 3.0, vFacadePos.y / 4.6);
vec2 facadeF = fract(facadeCell);
// 抗摩尔纹：格子在一个像素内被压缩得太快（斜视/远看）时把窗格淡出，
// 否则 step() 的硬边会采样成一片乱点——这就是用户看到的「窗格纹理像噪点」。
vec2 facadeW = fwidth(facadeCell);
float facadeDetail = 1.0 - smoothstep(0.30, 0.85, max(facadeW.x, facadeW.y));
// 窗洞占格子的 46%×52%，留出明显的竖向壁柱与楼层线
float facadeWin = step(0.27, facadeF.x) * step(facadeF.x, 0.73) * step(0.26, facadeF.y) * step(facadeF.y, 0.78);
facadeWin *= step(0.5, 1.0 - facadeN.y);
float facadeHashV = facadeHash(facadeCell + uSeed);
float facadeLit = step(1.0 - uLitRatio, facadeHashV);
float facadeFloor = floor(facadeCell.y);
float facadeBand = facadeHash(vec2(facadeFloor + uSeed, uSeed));
facadeLit *= mix(0.18, 1.0, step(0.45, facadeBand));
vec3 facadeWarm = vec3(1.00, 0.74, 0.44);
vec3 facadeCool = vec3(0.56, 0.82, 1.00);
vec3 facadeLight = mix(facadeCool, facadeWarm, step(0.52, fract(facadeHashV * 7.31)));
totalEmissiveRadiance += facadeWin * facadeLit * facadeLight * uWindowIntensity * facadeDetail;
diffuseColor.rgb *= mix(vec3(0.86), vec3(1.02), facadeWin * facadeDetail);
// 底层商业灯带：只有朝外的面、贴近台基的一段
float shopBand = (1.0 - smoothstep(0.6, 3.4, vFacadePos.y)) * step(0.5, 1.0 - facadeN.y);
totalEmissiveRadiance += shopBand * vec3(0.45, 0.85, 1.0) * uWindowIntensity * 0.22 * facadeDetail;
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
  material.customProgramCacheKey = () => 'view-city-facade-v10'
  return material
}

const ROAD_FRAGMENT_PATCH = /* glsl */ `
varying vec3 vRoadWorld;
uniform float uWetness;
uniform float uNeon;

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
`

const ROAD_FRAGMENT_MAIN = /* glsl */ `
// 湿地面：用两层噪声做积水遮罩，压低积水处粗糙度让环境贴图/灯光反射出来
float puddleA = roadNoise(vRoadWorld.xz * 0.09);
float puddleB = roadNoise(vRoadWorld.xz * 0.31 + 17.0);
float puddle = smoothstep(0.62, 0.86, puddleA * 0.65 + puddleB * 0.35 + (uWetness - 0.5) * 0.45);
roughnessFactor = mix(roughnessFactor, 0.08, puddle * 0.92);
// 霓虹在湿地上的一层染色（只做低频，避免变成贴花）
vec3 neonTint = mix(vec3(0.10, 0.55, 0.95), vec3(1.00, 0.42, 0.55), puddleB);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.4 + neonTint * 0.16, puddle * 0.5 * uNeon);
`

const ROAD_VERTEX_PATCH = /* glsl */ `
varying vec3 vRoadWorld;
`

const ROAD_VERTEX_MAIN = /* glsl */ `
vRoadWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
`

export function createWetRoadMaterial(options: {
  color: string
  wetness: number
  neon: number
}): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color: options.color,
    roughness: 0.82,
    metalness: 0.24,
  })
  const uniforms = {
    uWetness: { value: options.wetness },
    uNeon: { value: options.neon },
  }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = uniforms.uWetness
    shader.uniforms.uNeon = uniforms.uNeon
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${ROAD_VERTEX_PATCH}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${ROAD_VERTEX_MAIN}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${ROAD_FRAGMENT_PATCH}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${ROAD_FRAGMENT_MAIN}`)
  }
  material.customProgramCacheKey = () => 'view-city-wetroad-v1'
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
