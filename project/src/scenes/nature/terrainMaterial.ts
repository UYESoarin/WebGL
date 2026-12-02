import * as THREE from 'three'
import { NOISE_GLSL } from '../../engine/shaders/noise'

export interface TerrainMaterialHandle {
  material: THREE.MeshStandardMaterial
  uniforms: { uCloudTime: { value: number } }
}

/** 笔触图的平均亮度（见 paintCanvas.createGrassPaint），用于把它归一化成「1 = 不改变」 */
const PAINT_MEAN = 0.93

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
export function createTerrainMaterial(
  detail: THREE.Texture,
  paint?: THREE.Texture,
): TerrainMaterialHandle {
  const uniforms = { uCloudTime: { value: 0 } }

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0,
    normalMap: detail,
    normalScale: new THREE.Vector2(0.55, 0.55),
  })

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCloudTime = uniforms.uCloudTime
    if (paint) shader.uniforms.uGroundPaint = { value: paint }

    // N1：笔触图是可选输入。用字符串拼一起，没给贴图时着色器里连采样都不存在，
    // 避免「多一个没绑定的 sampler」导致的平台差异。
    // 采样函数也只在有贴图时注入，否则会引用未声明的 sampler
    const paintHelper = paint
      ? /* glsl */ `
/**
 * 三个尺度采样笔触图（N1）：宏观色块 / 草叶笔触 / 土粒。
 * 采样坐标是**世界坐标**而不是 uv —— 地形 uv 只覆盖 [0,1]，按 uv 采样会让
 * 整个展台只铺一张图，笔触比山坡还大；世界坐标才能让笔触密度与画面尺度绑定。
 * 每个尺度加不同偏移，避免三层对齐出现同相位条纹。
 */
float paintTone(vec2 wp) {
  // 频率按「跨整块地形铺几次」定：地形边长 ~54 单位
  //   0.05 → 约 3 张图宽（宏观色块）  0.18 → 约 10 张（草叶笔触）
  //   0.75 → 约 40 张（土粒，只在近景可辨）
  float broad = texture2D(uGroundPaint, wp * 0.05).r;
  float mid = texture2D(uGroundPaint, wp * 0.18 + vec2(0.37, 0.21)).r;
  float fine = texture2D(uGroundPaint, wp * 0.75 + vec2(0.71, 0.13)).r;
  return broad * 0.55 + mid * 0.30 + fine * 0.15;
}`
      : ''

    const paintBlock = paint
      ? /* glsl */ `
    {
      float tone = paintTone(wp) / ${PAINT_MEAN.toFixed(3)};
      tone = clamp(tone, 0.72, 1.28);
      float paintW = mix(0.55, 1.0, clamp(steep * 1.2 + smoothstep(2.0, 10.0, h) * 0.5, 0.0, 1.0));
      diffuseColor.rgb *= mix(1.0, tone, paintW);
    }`
      : ''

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
${paint ? 'uniform sampler2D uGroundPaint;' : ''}
varying vec3 vTerrainWorld;
varying vec3 vTerrainNormal;
${NOISE_GLSL}

${paintHelper}
` + shader.fragmentShader.replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
  {
    vec2 wp = vTerrainWorld.xz;
    // 坡度：1 = 平地，0 = 陡壁
    float flatness = clamp(vTerrainNormal.y, 0.0, 1.0);
    float steep = 1.0 - smoothstep(0.55, 0.92, flatness);

    // 三层不同频率的噪声：低频决定「地块」，高频打碎边界
    float nLow = view_noise(wp * 0.045);
    float nMid = view_noise(wp * 0.17 + 13.7);
    float nHigh = view_noise(wp * 0.7 + 41.3);
    float patchy = nLow * 0.5 + nMid * 0.32 + nHigh * 0.18;

    // 高度权重：草甸 → 高山碎石 → 雪线（雪只在较平的地方积）
    float h = vTerrainWorld.y;
    float grassW = 1.0 - smoothstep(6.0, 14.0, h);
    float screeW = smoothstep(6.0, 16.0, h) * (1.0 - smoothstep(21.0, 26.0, h));
    float snowW = smoothstep(20.0, 26.0, h) * (1.0 - steep * 0.85);
    // 陡壁一律露岩
    float rockW = clamp(steep * 1.1 + (1.0 - grassW - screeW - snowW) * 0.35, 0.0, 1.0);

    vec3 grass = mix(vec3(0.22, 0.33, 0.14), vec3(0.38, 0.47, 0.2), patchy);
    vec3 scree = mix(vec3(0.34, 0.31, 0.26), vec3(0.46, 0.42, 0.36), nMid);
    vec3 rock = mix(vec3(0.27, 0.25, 0.23), vec3(0.4, 0.37, 0.34), nHigh);
    vec3 snow = mix(vec3(0.86, 0.9, 0.95), vec3(0.96, 0.97, 1.0), nHigh);

    float totalW = grassW + screeW + snowW + rockW + 1e-4;
    vec3 splat = (grass * grassW + scree * screeW + snow * snowW + rock * rockW) / totalW;
    // 顶点色里已经有「山地岩/雪 + 平原农田格网 + 河岸沙」的基色。
    // 所以这里只在「山地或陡坡」上做细节染色：平原农田要保持自己的色块与格网，
    // 否则整片平原会被草绿冲掉，农田的辨识度就没了。
    float detailW = clamp(smoothstep(3.0, 9.0, h) * 0.5 + steep * 0.55, 0.0, 0.55);
    diffuseColor.rgb *= mix(vec3(1.0), splat * 1.45, detailW * 0.75);

${paintBlock}
    // R2-N3：云影。低频噪声缓慢漂移，乘到反照率上（不影响自发光/法线）
    float cloud = smoothstep(0.52, 0.86, view_fbm(wp * 0.016 + vec2(uCloudTime * 0.004, uCloudTime * 0.0025), 3));
    diffuseColor.rgb *= 1.0 - cloud * 0.42 * smoothstep(0.0, 4.0, h) * 0.6 - cloud * 0.42 * 0.4;
  }`,
      )

    material.customProgramCacheKey = () => 'view-terrain-splat-v2'
  }

  return { material, uniforms }
}
