import { BlendFunction, Effect } from 'postprocessing'
import * as THREE from 'three'

/**
 * N5 绘画感后期（painterly pass）。
 *
 * 灵感来自 Painted Valley 的 `painted()`：它用「多窗口方差」判断哪里是
 * 一大片笔刷面（方差小 → 可以抹平）、哪里是结构线（方差大 → 必须保留），
 * 从而在去噪的同时不糊掉轮廓。
 *
 * 这里的做法：
 *   1. 在 8 个「黄金角螺旋」采样点上取色（面积均匀，不会有方向性拖尾）；
 *   2. 用 9 个样本的亮度均值/方差算「局部起伏程度」；
 *   3. 起伏小的地方按 uStrength 混合到平均值（读作一大笔颜色），
 *      起伏大的地方几乎不动（山的棱、树冠边缘、水线都保住）；
 *   4. 最后乘一条很轻的 S 形曲线，让色块更干净——这是参照图里
 *      「色阶很少但过渡很柔」的关键。
 *
 * 注意：这一步工作在合成器的线性 HDR 空间，方差阈值用「相对亮度」
 * 归一化，否则高光区域（亮度 > 1）会被误判成到处都有结构。
 */
const FRAGMENT = /* glsl */ `
  uniform float uStrength;
  uniform float uBrush;

  float luma(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
  }

  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    vec2 texel = uBrush / resolution;
    vec3 center = inputColor.rgb;

    float l0 = luma(center);
    vec3 sum = center;
    float lumSum = l0;
    float lumSq = l0 * l0;

    for (int i = 0; i < 8; i += 1) {
      float fi = float(i);
      float ang = fi * 2.39996323 + 0.7;        // 黄金角，样本方向不重复
      float rad = sqrt((fi + 0.5) / 8.0);       // 面积均匀的螺旋半径
      vec2 off = vec2(cos(ang), sin(ang)) * rad * texel;
      vec3 s = texture2D(inputBuffer, uv + off).rgb;
      float l = luma(s);
      sum += s;
      lumSum += l;
      lumSq += l * l;
    }

    float n = 9.0;
    vec3 avg = sum / n;
    float flux = lumSum / n;
    float variance = max(0.0, lumSq / n - flux * flux);
    // 相对方差：亮的地方允许更大的绝对波动
    float rel = variance / (flux * flux + 0.02);

    // 注意：GLSL ES 3.0 里 flat 是保留的插值限定符，不能当变量名（编译直接失败）
    float flatness = 1.0 - smoothstep(0.004, 0.060, rel);
    float w = clamp(flatness * uStrength, 0.0, 1.0);
    vec3 col = mix(center, avg, w);

    // 轻 S 曲线：压一点暗部、抬一点亮部（只在 w 高的区域生效）
    float l = luma(col);
    col *= mix(1.0, 0.93 + 0.14 * l, 0.5 * w);

    outputColor = vec4(col, inputColor.a);
  }
`

export interface PainterlyOptions {
  /** 0 = 关闭，1 = 最强（默认 0.6） */
  strength?: number
  /** 笔刷半径（像素，默认 1.9） */
  brush?: number
}

export class PainterlyEffect extends Effect {
  constructor({ strength = 0.6, brush = 1.9 }: PainterlyOptions = {}) {
    super('PainterlyEffect', FRAGMENT, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, THREE.Uniform>([
        ['uStrength', new THREE.Uniform(strength)],
        ['uBrush', new THREE.Uniform(brush)],
      ]),
    })
  }

  set strength(value: number) {
    const uniform = this.uniforms.get('uStrength')
    if (uniform) uniform.value = value
  }

  set brush(value: number) {
    const uniform = this.uniforms.get('uBrush')
    if (uniform) uniform.value = value
  }
}
