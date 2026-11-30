import { useMemo } from 'react'
import * as THREE from 'three'

const VERTEX = /* glsl */ `
varying vec3 vDir;

void main() {
  vDir = normalize(position);
  // 大球包住相机：直接输出裁剪空间坐标，永远铺满背景
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const FRAGMENT = /* glsl */ `
varying vec3 vDir;

uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uBottom;
uniform float uExponent;

void main() {
  float h = normalize(vDir).y;
  vec3 col = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), uExponent));
  // 地平线以下略暗：给「大地/深水在下方」一点体积感，避免纯色背景
  col = mix(uBottom, col, smoothstep(-0.18, 0.02, h));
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
        },
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
        fog: false,
      }),
    [top, horizon, bottom, exponent],
  )

  return (
    <mesh material={material} renderOrder={-1000} frustumCulled={false}>
      <sphereGeometry args={[radius, 32, 16]} />
    </mesh>
  )
}
