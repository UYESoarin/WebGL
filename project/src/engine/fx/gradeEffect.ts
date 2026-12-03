import { BlendFunction, Effect } from 'postprocessing'
import * as THREE from 'three'

/**
 * 轻量电影调色 pass（MOTHLIGHT 的 Sanitize + Grade 合并版）。
 *
 * 三件事，按代价从低到高：
 *   1. NaN / Inf 清洗：任何着色器一旦出现 0/0（比如反射矩阵退化、法线归零），
 *      NaN 会在 Bloom 的降采样里扩散成整块黑或整块白。这里直接 `isnan` 归零，
 *      再把颜色钳到 [0, uClampMax] —— 高帧率下偶发的「闪黑块」大多是这个原因。
 *   2. 色散（chromatic aberration）：R/B 通道按屏幕半径做反向位移，
 *      位移量 ∝ r²，所以只有边缘有色边、中心保持锐利。夜景霓虹边缘用这个
 *      能立刻有「镜头感」，但强度必须很小（默认 0.008），否则像贴纸。
 *   3. 胶片颗粒：每帧随机的白噪声，乘在亮度上。夜景暗部容易「死黑」或出现
 *      色带，颗粒能把这些都揉开，代价是一次 hash。
 *
 * 为什么放在 Bloom 之后：Bloom 需要干净的 HDR 输入（NaN 会污染它），
 * 而色散/颗粒应该作用在「已经泛光」的画面上，否则亮部会被色散拆成杂色。
 */
const FRAGMENT = /* glsl */ `
  uniform float uDispersion;
  uniform float uGrain;
  uniform float uClampMax;
  uniform float uTime;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    vec2 d = uv - 0.5;
    float r2 = dot(d, d);

    // 1) 色散：R 向外、B 向内（径向），位移随 r² 增长
    vec2 shift = d * uDispersion * r2;
    vec3 col;
    col.r = texture2D(inputBuffer, uv + shift).r;
    col.g = texture2D(inputBuffer, uv).g;
    col.b = texture2D(inputBuffer, uv - shift).b;

    // 2) 清洗：NaN / Inf / 过曝值
    // NaN 不直接压成 0（那会在画面上留纯黑点），改用左右邻居插值补上。
    // 真正的源头通常是某个着色器里的 0/0（反射矩阵退化、法线长度为零），
    // 这里只负责不让它变成可见噪声。
    if (any(isnan(col)) || any(isinf(col))) {
      vec3 n1 = texture2D(inputBuffer, uv + vec2(1.5, 0.0) / resolution).rgb;
      vec3 n2 = texture2D(inputBuffer, uv - vec2(1.5, 0.0) / resolution).rgb;
      vec3 ns = (n1 + n2) * 0.5;
      col = (any(isnan(ns)) || any(isinf(ns))) ? vec3(0.015) : ns;
    }
    col = clamp(col, 0.0, uClampMax);

    // 3) 颗粒：按屏幕坐标 + 时间抖动（不用 sin，避免条带）
    float n = hash12(uv * resolution + fract(uTime) * 137.0) - 0.5;
    col += n * uGrain * (0.35 + 0.65 * (1.0 - dot(col, vec3(0.333))));

    outputColor = vec4(col, inputColor.a);
  }
`

export interface GradeEffectOptions {
  /** 色散强度（0 关闭，建议 0.004–0.012） */
  dispersion?: number
  /** 颗粒强度（0 关闭，建议 0.006–0.02） */
  grain?: number
  /** 颜色上限，防止单帧爆亮（默认 8） */
  clampMax?: number
}

export class GradeEffect extends Effect {
  constructor({ dispersion = 0.008, grain = 0.012, clampMax = 8 }: GradeEffectOptions = {}) {
    super('GradeEffect', FRAGMENT, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, THREE.Uniform>([
        ['uDispersion', new THREE.Uniform(dispersion)],
        ['uGrain', new THREE.Uniform(grain)],
        ['uClampMax', new THREE.Uniform(clampMax)],
        ['uTime', new THREE.Uniform(0)],
      ]),
    })
  }

  /** 由外部逐帧推进（颗粒需要动起来） */
  set time(value: number) {
    const u = this.uniforms.get('uTime')
    if (u) u.value = value
  }

  set dispersion(value: number) {
    const u = this.uniforms.get('uDispersion')
    if (u) u.value = value
  }

  set grain(value: number) {
    const u = this.uniforms.get('uGrain')
    if (u) u.value = value
  }
}
