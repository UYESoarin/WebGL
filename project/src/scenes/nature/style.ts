import * as THREE from 'three'

/**
 * 自然场景的统一风格色板（Painted Valley 路线：高饱和、宽色阶、少灰度）。
 *
 * 所有自然场景的材质都从这一份常量取色，避免「树是饱和绿、地面是灰绿、
 * 石头是灰石头」这种各画各的情况。改风格只改这里。
 */
export const NATURE_STYLE = {
  // 草地：深青绿 → 暗绿 → 中绿 → 黄绿（四段，PV 的 tone ramp）
  grassDeep: '#0a3322',
  grassShadow: '#12502a',
  grassMid: '#2f8f2a',
  grassLight: '#6fce34',
  grassHot: '#c2ec5c',

  // 土与沙
  soil: '#4a382a',
  sand: '#cdb785',

  // 岩石：冷灰暗面 → 暖灰亮面（两色 + 窄过渡）
  rockDark: '#414a4c',
  rockLight: '#b9c2b8',
  // 地衣 / 苔藓（PV 用它们说明「这块石头在这里待了很久」）
  lichen: '#9fae74',
  moss: '#3d6b34',

  // 雪：受光面偏白、背光面偏蓝
  snowLit: '#f7fbff',
  snowShadow: '#8fb6d8',

  // 水：深水 / 浅水 / 岸线泡沫
  waterDeep: '#14586f',
  waterShallow: '#4fc3c6',
  foam: '#eafaf6',

  // 天空三段 + 云
  skyTop: '#2f7fc8',
  skyHorizon: '#a9dcf2',
  skyLow: '#e6f6fa',
  cloudLit: '#ffffff',
  cloudShadow: '#8fb4d6',

  // 远山（空气透视后的蓝绿）
  hillFar: '#7fa3b8',
  hillNear: '#4f7a63',
} as const

export type NatureStyleKey = keyof typeof NATURE_STYLE

/** 取色板颜色为 THREE.Color（sRGB → 线性由 three 处理）。 */
export function styleColor(key: NatureStyleKey, intensity = 1): THREE.Color {
  return new THREE.Color(NATURE_STYLE[key]).multiplyScalar(intensity)
}

/**
 * 供各材质 include 的 GLSL 色板 + 色阶函数。
 * 约定：材质在主色里调用这些函数，不要在别处再手写 rgb 常量。
 */
export const NATURE_STYLE_GLSL = /* glsl */ `
// 草地四段 ramp：t=0 深青绿（背光/低处），t=1 黄绿（受光/高处）
vec3 nsGrass(float t) {
  vec3 c = mix(vec3(0.039, 0.200, 0.133), vec3(0.071, 0.314, 0.165), smoothstep(0.00, 0.30, t));
  c = mix(c, vec3(0.184, 0.561, 0.165), smoothstep(0.30, 0.62, t));
  c = mix(c, vec3(0.435, 0.808, 0.204), smoothstep(0.62, 0.86, t));
  return mix(c, vec3(0.761, 0.925, 0.361), smoothstep(0.86, 1.00, t));
}

// 岩石两色 + 窄过渡（PV 的 0.02–0.20 做法：几乎不产生中间灰）
vec3 nsRock(float t, float lichenMask) {
  vec3 c = mix(vec3(0.255, 0.290, 0.298), vec3(0.725, 0.761, 0.722), smoothstep(0.20, 0.55, t));
  // 地衣/苔藓：只在背光缝隙与顶部堆积处出现
  c = mix(c, vec3(0.624, 0.682, 0.455), lichenMask * 0.55);
  c = mix(c, vec3(0.239, 0.420, 0.204), lichenMask * lichenMask * 0.35);
  return c;
}

vec3 nsSnow(float t) {
  return mix(vec3(0.561, 0.714, 0.847), vec3(0.969, 0.984, 1.0), smoothstep(0.10, 0.90, t));
}
`
