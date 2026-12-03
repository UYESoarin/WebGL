import * as THREE from 'three'
import { NOISE_GLSL } from '../../engine/shaders/noise'
import { NATURE_STYLE_GLSL } from './style'

export interface TerrainMaterialHandle {
  material: THREE.MeshStandardMaterial
  uniforms: {
    uCloudTime: { value: number }
    uGroundPaint: { value: THREE.Texture | null }
    uPaintOn: { value: number }
  }
}

/**
 * 自然场景地表材质（R2-N1 地表 splat + R2-N3 云影）。
 *
 * 现状问题：地形只有顶点色（草/岩/雪按高度与坡度混合），近看是一整片「平涂」，
 * 而且没有云影——真实的草甸会被云层挡住太阳，出现一片片缓慢移动的暗斑。
 *
 * 这里用 onBeforeCompile 在标准材质上打两个补丁：
 *   1. splat：用世界坐标高频噪声打破顶点色的整块感，草/土/岩/雪按「高度 + 坡度」权重再混一层，
 *      并在岩雪交界加噪声明暗；
 *   2. 云影：低频 fBm 随时间漂移，乘到 diffuse 上，形成云层投影的走影。
 *
 * 之所以挂在标准材质上而不是自写 ShaderMaterial：要保留 PBR 光照、阴影、雾与细节法线，
 * 重写会丢这些。
 */
export function createTerrainMaterial(detail: THREE.Texture, groundPaint?: THREE.Texture): TerrainMaterialHandle {
  const uniforms = {
    uCloudTime: { value: 0 },
    uGroundPaint: { value: groundPaint ?? null },
    uPaintOn: { value: groundPaint ? 1 : 0 },
  }

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0,
    normalMap: detail,
    normalScale: new THREE.Vector2(0.55, 0.55),
  })

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCloudTime = uniforms.uCloudTime
    shader.uniforms.uGroundPaint = uniforms.uGroundPaint
    shader.uniforms.uPaintOn = uniforms.uPaintOn

    shader.vertexShader =
      /* glsl */ `
varying vec3 vTerrainWorld;
varying vec3 vTerrainNormal;
` + shader.vertexShader.replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
  vTerrainWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vTerrainNormal = normalize(mat3(modelMatrix) * normal);`,
      )

    shader.fragmentShader =
      /* glsl */ `
uniform float uCloudTime;
uniform sampler2D uGroundPaint;
uniform float uPaintOn;
varying vec3 vTerrainWorld;
varying vec3 vTerrainNormal;
${NOISE_GLSL}
${NATURE_STYLE_GLSL}
` + shader.fragmentShader.replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
  {
    vec2 wp = vTerrainWorld.xz;
    // 坡度：1 = 平地，0 = 陡壁
    float flatness = clamp(vTerrainNormal.y, 0.0, 1.0);
    float steep = 1.0 - smoothstep(0.55, 0.92, flatness);
    // 统一风格用的「受光程度」：固定光向（与场景主光同侧），岩壁亮暗因此只有两端
    float ndlTerrain = clamp(dot(vTerrainNormal, normalize(vec3(0.45, 0.72, 0.33))), 0.0, 1.0);

    // 三层不同频率的噪声：低频决定「地块」，高频打碎边界
    float nLow = view_noise(wp * 0.045);
    float nMid = view_noise(wp * 0.17 + 13.7);
    float nHigh = view_noise(wp * 0.7 + 41.3);
    float patchy = nLow * 0.5 + nMid * 0.32 + nHigh * 0.18;

    // 高度权重：草甸 → 高山碎石 → 雪线（雪只在较平的地方积）
    float h = vTerrainWorld.y;
    float grassW = 1.0 - smoothstep(6.0, 14.0, h);
    float screeW = smoothstep(6.0, 16.0, h) * (1.0 - smoothstep(21.0, 26.0, h));
    float snowW = smoothstep(21.0, 23.6, h) * (1.0 - steep * 1.15);
    // 陡壁一律露岩
    float rockW = clamp(steep * 1.1 + (1.0 - grassW - screeW - snowW) * 0.35, 0.0, 1.0);

    // R3.3 统一风格：所有地面元素都从 style.ts 的色板取色
    // 草地按「地块噪声 + 高度」走四段 ramp（低处深青、坡顶黄绿）
    float grassTone = clamp(patchy * 0.72 + smoothstep(1.0, 7.0, h) * 0.34 + nHigh * 0.10, 0.0, 1.0);
    vec3 grass = nsGrass(grassTone);
    // 碎石坡：草与岩的中间态，但**不留中间灰**——只保留「受光暖褐 / 背光冷青」两端
    float screeLit = smoothstep(0.25, 0.75, ndlTerrain * 0.7 + nMid * 0.3);
    vec3 scree = mix(vec3(0.24, 0.29, 0.31), vec3(0.55, 0.47, 0.32), screeLit);
    // 山体：两色 + 窄过渡（雪线也收窄，避免大面积灰白）
    float rockLit = smoothstep(0.30, 0.62, ndlTerrain * 0.75 + nHigh * 0.25);
    vec3 rock = mix(vec3(0.20, 0.26, 0.30), vec3(0.66, 0.70, 0.66), rockLit);
    rock = mix(rock, vec3(0.20, 0.34, 0.22), clamp(0.55 - h * 0.02, 0.0, 0.55)); // 低处混一点草青
    vec3 snow = nsSnow(0.30 + ndlTerrain * 0.55 + nHigh * 0.15);

    float totalW = grassW + screeW + snowW + rockW + 1e-4;
    vec3 splat = (grass * grassW + scree * screeW + snow * snowW + rock * rockW) / totalW;
    // 顶点色里已经有「山地岩/雪 + 平原农田格网 + 河岸沙」的基色。
    // 所以这里只在「山地或陡坡」上做细节染色：平原农田要保持自己的色块与格网，
    // 否则整片平原会被草绿冲掉，农田的辨识度就没了。
    float detailW = clamp(smoothstep(3.0, 9.0, h) * 0.5 + steep * 0.55, 0.0, 0.55);
    diffuseColor.rgb *= mix(vec3(1.0), splat * 1.45, detailW * 0.75);

    // R3.3-N1：手绘笔触调子。三尺度采样同一张可平铺笔触图——
    // 粗尺度给「这片比那片深浅」，中尺度给笔触长度，细尺度给土粒/碎草。
    // 图里 0.5 是中性值，所以 (tone * 2.0) 才是 1.0 的乘子。
    if (uPaintOn > 0.5) {
      float toneBroad = texture2D(uGroundPaint, wp * 0.055).r;
      float toneMid = texture2D(uGroundPaint, wp * 0.21 + vec2(0.37, 0.19)).r;
      float toneFine = texture2D(uGroundPaint, wp * 0.85 + vec2(0.71, 0.44)).r;
      float tone = toneBroad * 0.52 + toneMid * 0.31 + toneFine * 0.17;
      float paintMul = clamp(tone * 2.0, 0.55, 1.55);
      // 平原上轻一点（保住农田色块），山地/陡坡上重一点（打碎雪线与岩坡）
      float paintW = mix(0.62, 1.0, clamp(smoothstep(3.0, 10.0, h) * 0.55 + steep * 0.6, 0.0, 1.0));
      diffuseColor.rgb *= mix(1.0, paintMul, paintW);
    }

    // R2-N3：云影。低频噪声缓慢漂移，乘到反照率上（不影响自发光/法线）
    float cloud = smoothstep(0.52, 0.86, view_fbm(wp * 0.016 + vec2(uCloudTime * 0.004, uCloudTime * 0.0025), 3));
    diffuseColor.rgb *= 1.0 - cloud * 0.42 * smoothstep(0.0, 4.0, h) * 0.6 - cloud * 0.42 * 0.4;

    // R3.3 统一风格：整个地面一起推饱和度与对比，避免「树很艳、地面很灰」。
    // 注意这不改变明暗结构，只改色相与彩度，所以农田格网、雪线层次都还在。
    vec3 c = diffuseColor.rgb;
    float luma = dot(c, vec3(0.299, 0.587, 0.114));
    c = mix(vec3(luma), c, 1.34);                     // 饱和度 +34%
    c = clamp((c - 0.5) * 1.10 + 0.5, 0.0, 1.0);      // 对比 +10%（PV 的宽色阶）
    c *= mix(vec3(0.93, 1.0, 1.05), vec3(1.05, 1.0, 0.88), smoothstep(0.12, 0.55, luma)); // 暗部偏青、亮部偏黄
    diffuseColor.rgb = c;
  }`,
      )

    // 改过补丁内容就要 bump，否则页面会继续跑旧着色器
    material.customProgramCacheKey = () => 'view-terrain-splat-v2'
  }

  return { material, uniforms }
}
