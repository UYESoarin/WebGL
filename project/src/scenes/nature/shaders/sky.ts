import { NOISE_GLSL } from '../../../engine/shaders/noise'

/**
 * 天空穹顶着色器（instruction/03 §4 深化版）。
 *
 * 组成：
 *   1. 天顶 → 地平线渐变（按方向 y 的幂次插值，比线性更接近真实大气透视）
 *   2. 太阳盘 + 两级 Mie 晕（小半径硬核 + 大半径软光）
 *   3. 卷云：把视线方向投影到一层水平面后再采样 fBm，避免极区拉伸出条纹
 *   4. 云层按太阳方向着色（向阳面亮、背阴面接近地平线色）
 *
 * 参数 uCloudAmount 由场景参数面板控制，0 时退化为纯净渐变天空。
 */
export const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;

void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

export const SKY_FRAGMENT = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uCloudAmount;
varying vec3 vDir;
${NOISE_GLSL}

void main() {
  vec3 dir = normalize(vDir);
  float up = clamp(dir.y, 0.0, 1.0);

  // 1) 垂直渐变：地平线亮、天顶深，pow 控制过渡集中在低空
  vec3 sky = mix(uHorizon, uTop, pow(up, 0.55));
  sky += uHorizon * 0.10 * pow(1.0 - up, 6.0);

  // 2) 太阳盘 + 光晕
  float sd = max(dot(dir, uSunDir), 0.0);
  sky += uSunColor * (pow(sd, 240.0) * 1.8 + pow(sd, 9.0) * 0.22 + pow(sd, 2.0) * 0.05);

  // 3) 卷云：方向投影到平面再采样，随 uTime 缓慢漂移
  vec2 cuv = dir.xz / (max(dir.y, 0.04) + 0.20) * 0.55;
  float base = view_fbm(cuv * 1.6 + vec2(uTime * 0.006, uTime * 0.0035), 4);
  float detail = view_fbm(cuv * 3.4 - vec2(uTime * 0.0045, uTime * 0.001), 3);
  float cloud = smoothstep(0.50, 0.84, base * 0.74 + detail * 0.38);
  cloud *= uCloudAmount;
  cloud *= smoothstep(0.0, 0.14, dir.y) * (1.0 - smoothstep(0.66, 0.96, dir.y) * 0.30);

  // 4) 云色：向阳暖白、背阴接近地平线色
  vec3 cloudCol = mix(uHorizon * 0.70, mix(uSunColor, vec3(1.0), 0.35) * 1.15, pow(sd, 1.4));
  sky = mix(sky, cloudCol, cloud * 0.75);

  gl_FragColor = vec4(sky, 1.0);
}
`

/**
 * 云海：水平面片 + fBm 域扭曲，边缘按到中心的归一化距离淡出，
 * 让云海看起来「停在展台上方」而不是一块无限延伸的白板。
 */
export const CLOUDSEA_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;

void main() {
  vUv = uv;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

export const CLOUDSEA_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uShadowColor;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uAmount;
uniform float uRadius;
uniform float uScale;
uniform float uSpeed;
uniform float uOpacity;
varying vec2 vUv;
varying vec3 vWorld;
${NOISE_GLSL}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);

  // 域扭曲：先用低频噪声偏移采样坐标，得到「翻滚」的云团而不是均匀噪点
  vec2 flow = vec2(uTime * 0.014 * uSpeed, uTime * 0.006 * uSpeed);
  vec2 uv = vUv * uScale;
  vec2 warp = vec2(
    view_fbm(uv * 2.6 + flow, 3),
    view_fbm(uv * 2.6 + vec2(5.2, 1.7) - flow * 0.8, 3)
  );
  float n = view_fbm(uv * 4.2 + warp * 1.35 + flow, 5);

  float body = smoothstep(0.34, 0.78, n);
  float edge = 1.0 - smoothstep(0.72, 1.0, r);
  float alpha = body * edge * uAmount * uOpacity;
  if (alpha < 0.004) discard;

  // 假光照：云团朝太阳的一侧更亮，低频噪声当作厚度
  float thick = smoothstep(0.3, 0.9, n);
  vec3 lit = mix(uShadowColor, uColor, mix(0.45, 1.0, thick));
  float ndl = dot(normalize(vec3(uSunDir.x, 0.9, uSunDir.z)), vec3(0.0, 1.0, 0.0));
  lit *= 0.78 + 0.30 * ndl;

  // 从下方看到的云层底面：更暗、更冷、略透，读作「云的阴影面」而不是一块灰板
  if (!gl_FrontFacing) {
    vec3 underside = mix(uShadowColor * 0.72, uColor * 0.55, thick * 0.7);
    lit = mix(underside, lit * 0.6, 0.25);
    alpha *= 0.85;
  }

  gl_FragColor = vec4(lit, alpha);
}
`
