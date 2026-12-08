import * as THREE from 'three'
import { NOISE_GLSL } from '../../../engine/shaders/noise'

/**
 * 有限包围盒的体积云（B 方案）
 *
 * 现实依据：云是「水滴团簇」对阳光的多次散射与吸收；完整解算 = 辐射传输方程。
 * 一般近似：体积密度场 + 单次散射累积（Beer–Lambert 吸收 + 相函数），
 * 再用 4 步「向太阳方向再 march 一次」估计自阴影。
 *
 * 本项目：只在一个扁长方体（slab）里做 raymarch —— 云只出现在崖顶上方那一层，
 * 箱子之外一律 discard，所以既不会飞出展台，也不需要 3D 纹理资源。
 */
export interface CloudUniforms {
  uTime: { value: number }
  uCameraPos: { value: THREE.Vector3 }
  uBoxMin: { value: THREE.Vector3 }
  uBoxMax: { value: THREE.Vector3 }
  uDensity: { value: number }
  uSunDir: { value: THREE.Vector3 }
  uSunColor: { value: THREE.Color }
  uSkyColor: { value: THREE.Color }
  uShadowColor: { value: THREE.Color }
  uSteps: { value: number }
  [key: string]: THREE.IUniform
}

export const CLOUD_VERTEX = /* glsl */ `
varying vec3 vCloudLocal;

void main() {
  // 用**本地坐标**：整个自然场景套了一层 scale=0.407 的 group，
  // 世界坐标与作者坐标差一个缩放，raymarch 的盒子是按作者坐标给的。
  vCloudLocal = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

export const CLOUD_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform vec3 uCameraPos; // 相机位置（已换算到本网格的本地坐标）
uniform vec3 uBoxMin;
uniform vec3 uBoxMax;
uniform float uDensity;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uShadowColor;
uniform float uSteps;

varying vec3 vCloudLocal;

${NOISE_GLSL}

// ---- 3D 值噪声（体积密度场） -------------------------------------------
float hash13(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float vnoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n000 = hash13(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash13(i + vec3(1.0, 1.0, 1.0));
  float nx00 = mix(n000, n100, u.x);
  float nx10 = mix(n010, n110, u.x);
  float nx01 = mix(n001, n101, u.x);
  float nx11 = mix(n011, n111, u.x);
  float nxy0 = mix(nx00, nx10, u.y);
  float nxy1 = mix(nx01, nx11, u.y);
  return mix(nxy0, nxy1, u.z);
}

float fbm4(vec3 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += amp * vnoise3(p);
    p *= 2.03;
    amp *= 0.5;
  }
  return sum;
}

/** 归一化高度 0（云底）→ 1（云顶） */
float heightNorm(vec3 p) {
  return (p.y - uBoxMin.y) / max(0.001, uBoxMax.y - uBoxMin.y);
}

/** 体积密度：底部平（逆温层）、顶部碎、整体向 +x 缓慢漂移 */
float cloudDensity(vec3 p) {
  float h = heightNorm(p);
  if (h <= 0.0 || h >= 1.0) return 0.0;

  vec3 q = p * 0.055;
  q.x += uTime * 0.012;
  q.z -= uTime * 0.006;
  float n = fbm4(q);

  // 竖向剖面：0.08 以下被切平、0.75 以上逐渐稀薄
  float profile = smoothstep(0.04, 0.26, h) * (1.0 - smoothstep(0.62, 1.0, h) * 0.85);
  // 阈值化：只保留噪声高处，形成一团团
  float d = n * profile - 0.30;
  return max(0.0, d) * uDensity;
}

/** 朝太阳方向再 march 4 步，近似自阴影 */
float sunShadow(vec3 p) {
  float optical = 0.0;
  for (int i = 0; i < 4; i++) {
    float t = 2.5 + 3.0 * float(i);
    optical += cloudDensity(p + uSunDir * t);
  }
  return exp(-optical * 1.9);
}

void main() {
  vec3 ro = uCameraPos;
  vec3 rd = normalize(vCloudLocal - uCameraPos);

  // 光线与轴对齐包围盒求交
  vec3 invDir = 1.0 / max(abs(rd), vec3(1e-5)) * sign(rd);
  vec3 t0 = (uBoxMin - ro) * invDir;
  vec3 t1 = (uBoxMax - ro) * invDir;
  vec3 tmin = min(t0, t1);
  vec3 tmax = max(t0, t1);
  float tNear = max(max(tmin.x, tmin.y), tmin.z);
  float tFar = min(min(tmax.x, tmax.y), tmax.z);
  if (tFar <= max(tNear, 0.0)) discard;

  float start = max(tNear, 0.0);
  float span = tFar - start;
  int steps = int(uSteps);
  float dt = span / float(steps);

  // 逐像素抖动，打散步进条带
  float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);

  vec3 scatter = vec3(0.0);
  float transmittance = 1.0;

  float cosTheta = dot(rd, uSunDir);
  float g = 0.62;
  float hg = (1.0 - g * g) / (12.566 * pow(1.0 + g * g - 2.0 * g * cosTheta, 1.5));

  for (int i = 0; i < 96; i++) {
    if (i >= steps) break;
    float t = start + (float(i) + jitter) * dt;
    vec3 p = ro + rd * t;
    float density = cloudDensity(p);
    if (density > 0.0008) {
      float shadow = sunShadow(p);
      // 多次散射近似：被挡住的区域补一点天空色，避免阴面死黑
      vec3 lit = mix(uShadowColor, uSunColor, shadow);
      lit += uSkyColor * 0.35 * (1.0 - shadow);
      float powder = 1.0 - exp(-density * 26.0);
      float sampleAlpha = 1.0 - exp(-density * dt * 0.55);
      scatter += transmittance * lit * sampleAlpha * (0.55 * powder + 0.45) * (0.5 + 0.9 * hg);
      transmittance *= 1.0 - sampleAlpha;
      if (transmittance < 0.02) break;
    }
  }

  float alpha = 1.0 - transmittance;
  if (alpha < 0.004) discard;
  // 预乘后反除，避免 alpha 混合把颜色压暗
  vec3 color = scatter / max(alpha, 0.0001);
  gl_FragColor = vec4(color, alpha);
}
`

export function createCloudUniforms(): CloudUniforms {
  return {
    uTime: { value: 0 },
    uCameraPos: { value: new THREE.Vector3() },
    uBoxMin: { value: new THREE.Vector3(-27, 20, -27) },
    uBoxMax: { value: new THREE.Vector3(27, 48, 27) },
    uDensity: { value: 1.6 },
    uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.3).normalize() },
    uSunColor: { value: new THREE.Color('#fff3d6') },
    uSkyColor: { value: new THREE.Color('#9fd4ef') },
    uShadowColor: { value: new THREE.Color('#6f87a8') },
    uSteps: { value: 56 },
  }
}
