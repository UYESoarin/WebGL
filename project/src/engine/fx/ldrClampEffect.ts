import { Effect } from 'postprocessing'
import * as THREE from 'three'

/**
 * LDR 钳位（放在后处理链最前面）。
 *
 * 为什么需要它：本项目的「发光」大量靠自发光材质与加法混合的假泛光堆出来，
 * 这些像素的线性亮度经常 > 1（灯池 2.4、光带 3.7、白芯贴图 5+）。
 * 一旦让 Bloom 直接读到这些值，泛光会按面积把半屏推成白 —— 之前整屏发白就是
 * 这么来的。先无条件钳到 0–1，再让 Bloom 只拾取「已经接近纯白」的那一小部分，
 * 泛光就变成了可控的花边，而不是失控的膏药。
 */
export class LdrClampEffect extends Effect {
  constructor() {
    super(
      'LdrClampEffect',
      /* glsl */ `
      uniform float uMax;

      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        outputColor = vec4(clamp(inputColor.rgb, 0.0, uMax), inputColor.a);
      }
      `,
      {
        uniforms: new Map<string, THREE.Uniform>([['uMax', new THREE.Uniform(1.0)]]),
      },
    )
  }
}
