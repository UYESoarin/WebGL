import { useMemo } from 'react'
import * as THREE from 'three'

const VERTEX = /* glsl */ `
varying vec3 vDir;
varying float vWorldY;

void main() {
  vDir = normalize(position);
  // 世界空间高度：用来把天空的「地平线」对齐到真实水面/地面高度
  vWorldY = (modelMatrix * vec4(position, 1.0)).y;
  // 大球包住相机：直接输出裁剪空间坐标，永远铺满背景
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const FRAGMENT = /* glsl */ `
varying vec3 vDir;
varying float vWorldY;

uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uBottom;
uniform float uExponent;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform float uHorizonY;
uniform float uRadius;
uniform vec2 uDeepFade;

void main() {
  vec3 dir = normalize(vDir);
  // 用「相对地平线高度的归一化世界 Y」代替方向 y：
  // 这样渐变过渡面正好落在水面高度上，水面倒影与背景天空能对上。
  float h = clamp((vWorldY - uHorizonY) / max(uRadius, 1.0), -1.0, 1.0);
  vec3 col = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), uExponent));
  // 深色带（地面/深水）：默认只出现在地平线以下；uDeepFade.y 抬高后
  // 深色会向上吃掉一部分渐变，用来表达「水很深」或「地面沉下去」。
  col = mix(uBottom, col, smoothstep(uDeepFade.x, uDeepFade.y, h));

  // 太阳盘 + 两级光晕：给画面一个「日光从哪来」的明确线索（也解释了阴影方向）
  float sd = max(dot(dir, normalize(uSunDir)), 0.0);
  col += uSunColor * (pow(sd, 900.0) * 6.0 + pow(sd, 40.0) * 0.35 + pow(sd, 6.0) * 0.10) * uSunIntensity;
  gl_FragColor = vec4(col, 1.0);
}
`

interface BackdropProps {
  /** 天顶颜色 */
  top: string
  /** 地平线颜色 */
  horizon: string
  /** 地平线以下颜色 */
  bottom: string
  /** 渐变指数：越大，亮部越集中在地平线附近 */
  exponent?: number
  /** 半径（远小于相机远裁剪面即可） */
  radius?: number
  /** 主光方向（用于天空里的太阳盘与光晕，与 StageLight 保持一致最自然） */
  sunDir?: readonly [number, number, number]
  /** 太阳颜色 */
  sunColor?: string
  /** 太阳强度（0 关闭） */
  sunIntensity?: number
  /**
   * 深色带（`bottom` 色）向地平线以上延伸的范围，归一化高度 [-1, 1]。
   * 默认 `[-0.18, 0.02]`＝深色只在地平线以下；把 `.y` 抬高会让深色
   * 向上吃掉一部分渐变（例如水下场景想要「上方也是深水」时传 `[0, 0.26]`）。
   */
  deepFade?: readonly [number, number]
  /**
   * 地平线所在的世界 Y（默认 0）。
   * 有水面/地面的场景应传真实高度，让天空渐变的过渡带与水面对齐。
   */
  horizonY?: number
}

/**
 * 程序化背景穹顶（占位，替代纯色背景）。
 *
 * 为什么先做渐变而不是 HDR：本阶段目标是「形体与构图」，纯色背景会让
 * 展台边缘与背景糊在一起；一个廉价的三段渐变穹顶就能把轮廓衬出来。
 * 后续换 HDR 环境贴图 + IBL 时，只需要把这里替换成 `<Environment>`。
 */
export default function Backdrop({
  top,
  horizon,
  bottom,
  exponent = 1.6,
  radius = 420,
  sunDir = [0.45, 0.62, 0.35],
  sunColor = '#fff4dc',
  sunIntensity = 1,
  horizonY = 0,
  deepFade = [-0.18, 0.02],
}: BackdropProps) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: {
          uTop: { value: new THREE.Color(top) },
          uHorizon: { value: new THREE.Color(horizon) },
          uBottom: { value: new THREE.Color(bottom) },
          uExponent: { value: exponent },
          uSunDir: { value: new THREE.Vector3(...sunDir).normalize() },
          uSunColor: { value: new THREE.Color(sunColor) },
          uSunIntensity: { value: sunIntensity },
          uHorizonY: { value: horizonY },
          uRadius: { value: radius },
          uDeepFade: { value: new THREE.Vector2(deepFade[0], deepFade[1]) },
        },
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
        fog: false,
      }),
    [top, horizon, bottom, exponent, sunDir, sunColor, sunIntensity, horizonY, radius, deepFade],
  )

  return (
    <mesh material={material} renderOrder={-1000} frustumCulled={false}>
      <sphereGeometry args={[radius, 32, 16]} />
    </mesh>
  )
}
