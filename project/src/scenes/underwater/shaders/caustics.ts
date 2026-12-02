import * as THREE from 'three'
import { NOISE_GLSL } from '../../../engine/shaders/noise'

/**
 * 焦散（Caustics）近似 —— 材质补丁方案。
 *
 * 原理：水面波峰像无数块「动态透镜」，把平行光汇聚成网格状亮线投在海底。
 * 全物理的做法是求水面高度场的二阶导（光强 ∝ 1/|det(Hessian)|），代价高。
 * 这里用课程级近似（instruction/02 §4）：
 *   1. 取两层不同缩放/方向/速度的值噪声，按权重叠加成连续场 n(x,z,t)；
 *   2. 用 ridged 变换 pow(1−|2n−1|, k) 提取「等值线」——噪声穿过 0.5 的位置最亮，
 *      视觉上就是交错的亮线网络（k 越大亮线越细）；
 *   3. 叠加到材质的 diffuseColor 上，让后续光照/阴影自然作用于亮斑。
 *
 * 注入点：MeshStandardMaterial 的 onBeforeCompile（不重写整套 shader，保留 PBR 光照、
 * 雾、阴影）。这是「给内置材质加自定义效果」的标准做法。
 */

export interface CausticsUniforms {
  uTime: { value: number }
  /** 世界空间 UV 缩放：值越大亮斑越密 */
  uScale: { value: number }
  /** 亮度倍率 */
  uIntensity: { value: number }
  /** 亮线颜色（水越深越偏青蓝） */
  uColor: { value: THREE.Color }
}

export const CAUSTICS_GLSL = /* glsl */ `
/** 单层焦散：ridged 噪声提取等值线 */
float view_causticLayer(vec2 p, float t, float scale) {
  vec2 q = p * scale;
  float n1 = view_noise(q + vec2(t * 0.21, t * 0.13));
  float n2 = view_noise(q * 2.17 + vec2(-t * 0.16, t * 0.19));
  float n = n1 * 0.65 + n2 * 0.35;
  return pow(clamp(1.0 - abs(n * 2.0 - 1.0), 0.0, 1.0), 7.0);
}

/** 各向异性层：沿一个方向拉伸的噪声，产生细长「水纹」而不是圆斑 */
float view_causticStreak(vec2 p, float t, float scale) {
  vec2 q = p * scale;
  // x 方向压缩、y 方向拉伸 → 亮线被拉成细长的条纹
  vec2 stretched = vec2(q.x * 2.6 + t * 0.05, q.y * 0.55 - t * 0.22);
  float n = view_noise(stretched) * 0.6 + view_noise(stretched * 2.3 + 7.7) * 0.4;
  return pow(clamp(1.0 - abs(n * 2.0 - 1.0), 0.0, 1.0), 9.0);
}

float view_caustics(vec2 worldXZ, float t, float scale) {
  // 第二层旋转约 37°，避免两层同向造成的「条纹感」
  vec2 rot = vec2(worldXZ.x * 0.8 - worldXZ.y * 0.6, worldXZ.x * 0.6 + worldXZ.y * 0.8);
  float a = view_causticLayer(worldXZ, t, scale);
  float b = view_causticLayer(rot + 31.7, t * 0.73 + 13.1, scale * 1.37);
  // R2-U1：叠一层各向异性细纹，让光斑从「噪点网格」变成「有走向的水纹」
  float streak = view_causticStreak(worldXZ, t * 1.31 + 5.3, scale * 2.1);
  float base = clamp(a * 0.66 + b * 0.5, 0.0, 1.8);
  // 细纹只在高亮处补「丝」：避免整片地面糊上一层均匀纹理
  return clamp(base + streak * smoothstep(0.25, 0.85, base) * 0.75, 0.0, 2.2);
}
`

/**
 * 给 MeshStandardMaterial 打焦散补丁（幂等：同一材质只应调用一次）。
 * 材质需要在 JSX 里以 `material={material}` 方式挂载，保证在首次渲染前完成注入。
 */
export function applyCaustics(
  material: THREE.MeshStandardMaterial,
  uniforms: CausticsUniforms,
): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCausticTime = uniforms.uTime
    shader.uniforms.uCausticScale = uniforms.uScale
    shader.uniforms.uCausticIntensity = uniforms.uIntensity
    shader.uniforms.uCausticColor = uniforms.uColor

    shader.vertexShader =
      /* glsl */ `
varying vec3 vCausticWorldPos;
varying vec3 vCausticWorldNormal;
` + shader.vertexShader.replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
  vCausticWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vCausticWorldNormal = normalize(mat3(modelMatrix) * normal);`,
      )

    shader.fragmentShader =
      /* glsl */ `
uniform float uCausticTime;
uniform float uCausticScale;
uniform float uCausticIntensity;
uniform vec3 uCausticColor;
varying vec3 vCausticWorldPos;
varying vec3 vCausticWorldNormal;

${NOISE_GLSL}
${CAUSTICS_GLSL}
` + shader.fragmentShader.replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
  {
    float caustic = view_caustics(vCausticWorldPos.xz, uCausticTime, uCausticScale);
    // 只有朝上的面才该被水面透镜聚焦；用世界法线向上分量收紧遮罩（侧壁/礁石侧面不打光斑）
    float upMask = clamp(vCausticWorldNormal.y, 0.0, 1.0);
    upMask = upMask * upMask * upMask;
    // 距离衰减：越远焦散越模糊（真实水下散射会吃掉高频细节），这里直接降低对比度
    float dist = length(cameraPosition - vCausticWorldPos);
    float falloff = 1.0 - smoothstep(14.0, 46.0, dist) * 0.65;
    // 抗过曝：反照率越亮，能加的亮线越少。直接相加会让近处沙地把高光推到 >1，
    // 经色调映射后偏橙红（用户说的「贴近相机部分焦散发红」）。
    float headroom = 1.0 - clamp(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)), 0.0, 0.92);
    diffuseColor.rgb += uCausticColor * caustic * upMask * falloff * uCausticIntensity * mix(0.35, 1.0, headroom);
  }`,
      )
  }

  // 程序缓存键：确保 three 不会把「未打补丁的同材质」与「已打补丁」混用同一 program
  material.customProgramCacheKey = () => 'view-caustics-v3'
  material.needsUpdate = true
}
