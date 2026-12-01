import * as THREE from 'three'

/**
 * 城市地面/道路专用材质。
 *
 * 为什么不用 MeshStandardMaterial + onBeforeCompile 打补丁：
 * 这一版需要「积水遮罩 + 涟漪闪烁 + 车道线」三件事同时改 roughness/emissive 两个 chunk，
 * 补丁之间互相覆盖（同一个 `#include` 只能替换一次），且标准材质在没有环境贴图时
 * 低 roughness + 高 metalness 会直接渲染成纯黑，看起来像「地面消失」。
 * 这里改成自管的 ShaderMaterial：光照是简化的 lambert + Blinn 高光，
 * 两盏点光与主方向光手动对齐 `Scene.tsx` 里的实际灯光，行为完全可控。
 */
export interface GroundUniforms {
  uTime: { value: number }
  uWetness: { value: number }
  uNeon: { value: number }
  /* R2-C3 平面反射：由 usePlanarReflection 每帧写入 */
  uReflection: { value: THREE.Texture | null }
  uReflMatrix: { value: THREE.Matrix4 }
  uReflStrength: { value: number }
  /* 菲涅尔指数：积水倒影随视角衰减的快慢 */
  uFresnelPow: { value: number }
}

const VERTEX = /* glsl */ `
uniform mat4 uReflMatrix;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec2 vUvG;
varying vec4 vReflCoord;
#include <fog_pars_vertex>

void main() {
  vUvG = uv;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldPos = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vReflCoord = uReflMatrix * world;
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

const FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uWetness;
uniform float uNeon;
uniform vec3 uBaseColor;
uniform vec3 uAmbient;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uPointA;
uniform vec3 uPointB;
uniform sampler2D uReflection;
uniform float uReflStrength;
uniform float uFresnelPow;
varying vec4 vReflCoord;

varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec2 vUvG;
#include <fog_pars_fragment>

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise21(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// 积水遮罩：两层噪声形成不规则水洼
float puddleMask(vec2 p) {
  float n = noise21(p * 0.5) * 0.6 + noise21(p * 1.6 + 11.3) * 0.4;
  return smoothstep(0.55, 0.8, n);
}

// 稀疏雨滴涟漪：每格随机中心/相位/速度，返回强度（0..1）
float ripples(vec2 p, float t) {
  float acc = 0.0;
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    vec2 q = p * (1.1 + fi * 0.8) + fi * 13.7;
    vec2 cell = floor(q);
    vec2 f = fract(q) - 0.5;
    vec2 center = vec2(hash21(cell + 3.1), hash21(cell + 8.7)) - 0.5;
    float h = hash21(cell + fi * 27.3);
    float dist = length(f - center * 0.55);
    float wave = sin(dist * 24.0 - t * (1.8 + h * 2.4) + h * 6.2831);
    float ring = smoothstep(0.25, 0.9, wave) * (1.0 - smoothstep(0.08, 0.36, dist));
    acc += ring * step(0.6, h);
  }
  return clamp(acc, 0.0, 1.0);
}

vec3 shade(vec3 albedo, vec3 normalW, vec3 viewDir, float gloss, float puddle) {
  vec3 light = uAmbient;
  // 主方向光
  float ndl = max(dot(normalW, normalize(uSunDir)), 0.0);
  light += uSunColor * ndl;
  vec3 h = normalize(normalize(uSunDir) + viewDir);
  light += uSunColor * pow(max(dot(normalW, h), 0.0), mix(24.0, 160.0, gloss)) * 0.5;
  // 两盏点光（与场景灯光参数对齐）
  for (int i = 0; i < 2; i++) {
    vec3 lp = i == 0 ? uPointA : uPointB;
    vec3 toL = lp - vWorldPos;
    float d2 = dot(toL, toL);
    vec3 l = toL * inversesqrt(max(d2, 1e-4));
    float atten = 1.0 / (1.0 + d2 * 0.06);
    float ndlP = max(dot(normalW, l), 0.0);
    vec3 hP = normalize(l + viewDir);
    float spec = pow(max(dot(normalW, hP), 0.0), mix(20.0, 220.0, gloss)) * gloss;
    light += (vec3(0.35, 0.83, 1.0) * ndlP * 0.55 + vec3(0.9, 0.95, 1.0) * spec * 0.9) * atten;
  }
  return albedo * light;
}

void main() {
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float puddle = puddleMask(vWorldPos.xz) * clamp(uWetness, 0.0, 1.0);
  vec2 rippleUv = vWorldPos.xz * 1.6;
  float ripple = ripples(rippleUv, uTime);

  // 涟漪法线扰动：对涟漪高度场做有限差分得到切向坡度，叠加到几何法线上。
  // 只靠自发光贴 ripple 会「亮但平」；法线动了，主光与两盏点光的高光才会跟着抖动。
  const float rippleEps = 0.06;
  float rippleDx = ripples(rippleUv + vec2(rippleEps, 0.0), uTime)
                 - ripples(rippleUv - vec2(rippleEps, 0.0), uTime);
  float rippleDz = ripples(rippleUv + vec2(0.0, rippleEps), uTime)
                 - ripples(rippleUv - vec2(0.0, rippleEps), uTime);
  vec3 normalW = normalize(vNormalW);
  normalW = normalize(normalW + vec3(-rippleDx, 0.0, -rippleDz) * puddle * 1.6);

  vec3 albedo = uBaseColor;
  // 湿处变深、干处略亮（积水会压暗漫反射）
  albedo *= mix(1.0, 0.55, puddle);
  // 沥青细微颗粒
  albedo *= 0.9 + 0.2 * noise21(vWorldPos.xz * 3.4);

  float gloss = mix(0.05, 0.85, puddle);
  vec3 color = shade(albedo, normalW, viewDir, gloss, puddle);

  // 积水表面的涟漪反光（不依赖环境贴图，用天空色近似）
  color += vec3(0.35, 0.6, 0.8) * ripple * puddle * 0.16;

  // 车道线（仅道路材质启用：uNeon > 0 时）
  float laneCenter = smoothstep(0.012, 0.0, abs(vUvG.x - 0.5));
  float laneDash = step(0.62, fract(vUvG.y * 46.0));
  float laneEdge = smoothstep(0.014, 0.0, abs(abs(vUvG.x - 0.5) - 0.455));
  vec3 laneGlow = vec3(0.35, 0.9, 1.0) * (laneCenter * laneDash * 1.5 + laneEdge * 1.1);
  laneGlow *= 0.62 + 0.38 * sin(vUvG.y * 26.0 - uTime * 2.2);
  color += laneGlow * uNeon * step(0.001, uNeon);

  // 车灯在湿路面上的反光碎闪
  color += vec3(0.55, 0.85, 1.0) * ripple * puddle * 0.12 * uNeon;

  // R2-C3：平面反射（只在积水里出现，按法线扰动做一点水面扭曲）
  if (uReflStrength > 0.001) {
    vec2 reflUv = vReflCoord.xy / max(vReflCoord.w, 1e-4);
    reflUv += normalW.xz * 0.05;
    reflUv = clamp(reflUv, vec2(0.002), vec2(0.998));
    vec3 reflCol = texture2D(uReflection, reflUv).rgb;
    // 倒影比实物暗一点，并轻度染成水色，避免像「镜面贴图」
    reflCol *= vec3(0.82, 0.90, 1.0);
    // 菲涅尔：视线越平（掠射）反射越强，正对地面时几乎只剩水体色。
    // 原来只按 puddle 混合，默认俯视机位下会显得「倒影一直很淡」。
    vec3 viewDirW = normalize(cameraPosition - vWorldPos);
    float ndv = clamp(dot(normalW, viewDirW), 0.0, 1.0);
    float fres = 0.10 + 0.90 * pow(1.0 - ndv, max(uFresnelPow, 0.05));
    color = mix(color, reflCol, clamp(puddle * fres, 0.0, 1.0) * uReflStrength * 0.85);
  }

  gl_FragColor = vec4(color, 1.0);
  #include <fog_fragment>
}
`

export interface CreateGroundMaterialOptions {
  baseColor: string
  laneLines?: boolean
  wetness: number
  neonIntensity: number
  fresnelPow: number
  uniforms: GroundUniforms
}

/** 创建一个地面材质；同一场景的地面与道路共享 uniforms，保证动画同步 */
export function createGroundMaterial({
  baseColor,
  wetness,
  neonIntensity,
  fresnelPow,
  uniforms,
}: CreateGroundMaterialOptions): THREE.ShaderMaterial {
  uniforms.uWetness.value = wetness
  uniforms.uNeon.value = neonIntensity
  uniforms.uFresnelPow.value = fresnelPow

  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    // 大气透视：地面是画面里最远延伸的面，必须和楼体一起被 FogExp2 衰减。
    fog: true,
    uniforms: {
      uTime: uniforms.uTime,
      uWetness: uniforms.uWetness,
      uNeon: uniforms.uNeon,
      uBaseColor: { value: new THREE.Color(baseColor) },
      uAmbient: { value: new THREE.Color('#2a3a52') },
      uSunDir: { value: new THREE.Vector3(26, 48, -18).normalize() },
      uSunColor: { value: new THREE.Color('#7f97bf') },
      uPointA: { value: new THREE.Vector3(0, 6, 0) },
      uPointB: { value: new THREE.Vector3(0, 4, -14) },
      uReflection: uniforms.uReflection,
      uReflMatrix: uniforms.uReflMatrix,
      uReflStrength: uniforms.uReflStrength,
      uFresnelPow: uniforms.uFresnelPow,
      // fog: true 时 three 会调用 refreshFogUniforms 写入这四个 uniform，
      // 自定义 ShaderMaterial 必须自己提供（内置材质由 UniformsLib.fog 提供）。
      fogColor: { value: new THREE.Color('#c9dce8') },
      fogDensity: { value: 0.0 },
      fogNear: { value: 1 },
      fogFar: { value: 2000 },
    },
  })

  return material
}
