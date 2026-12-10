import * as THREE from 'three'

/**
 * 黑洞场景（Sprint D）的屏幕空间着色器。
 *
 * 思路：不建黑洞几何体，而是对**屏幕每个像素**从相机出发做史瓦西时空的零测地线积分，
 * 光线弯曲、吸积盘的多重像、光子环、引力透镜都是「顺带」算出来的。
 *
 * 参考与推导（详见 docs/ARCHITECTURE.md）：
 *   - 史瓦西度规下光线轨道满足 h = r × v 守恒（h² 常数），
 *     把轨道方程改写成像牛顿引力 + 离心项的形式：
 *         a = -3/2 · rs · h² · r / |r|⁵
 *     这一项不是物理重力，而是「坐标系修正」，让积分出的轨迹等价于测地线；
 *   - 速度 Verlet 积分（比 Euler 稳定，能撑住强弯曲区）；
 *   - 自适应步长 dt ∝ r² / |h|：靠近黑洞步长变小，远处变大；
 *   - 每步检查 y 符号翻转 → 光线穿过盘面，插值出交点并采样盘发射；
 *     多圈绕行会自然多次穿盘 → 得到盘的「二次像」；
 *   - 逃逸后采样程序化星空 / 银河带；被视界捕获则保持黑色。
 *
 * 参数由 `BlackHole.tsx` 每帧写入（相机矩阵、时间、盘参数）。
 */
export interface BlackHoleUniforms {
  /** 允许直接整体交给 ShaderMaterial.uniforms */
  [key: string]: THREE.IUniform
  uTime: { value: number }
  uDiskSpeed: { value: number }
  uDiskIntensity: { value: number }
  uStarDensity: { value: number }
  uNebula: { value: number }
  /** 星点闪烁速度倍率（面板「闪烁速度」） */
  uTwinkleSpeed: { value: number }
  uExposure: { value: number }
  uLensing: { value: number }
  uDoppler: { value: number }
  uRing: { value: number }
  uRingWidth: { value: number }
  uRingScale: { value: number }
  uMaxSteps: { value: number }
  uCameraPosition: { value: THREE.Vector3 }
  uCameraMatrixWorld: { value: THREE.Matrix4 }
  uProjectionInverse: { value: THREE.Matrix4 }
}

export function createBlackHoleUniforms(): BlackHoleUniforms {
  return {
    uTime: { value: 0 },
    uDiskSpeed: { value: 1 },
    uDiskIntensity: { value: 1 },
    uStarDensity: { value: 1 },
    uNebula: { value: 0.8 },
    uTwinkleSpeed: { value: 5.0 },
    uExposure: { value: 1.1 },
    uLensing: { value: 1 },
    uDoppler: { value: 1 },
    uRing: { value: 1 },
    uRingWidth: { value: 0.075 },
    uRingScale: { value: 1.2 },
    uMaxSteps: { value: 180 },
    uCameraPosition: { value: new THREE.Vector3(0, 3, 14) },
    uCameraMatrixWorld: { value: new THREE.Matrix4() },
    uProjectionInverse: { value: new THREE.Matrix4() },
  }
}

export const BLACK_HOLE_VERTEX = /* glsl */ `
varying vec2 vNdc;

void main() {
  // 全屏三角形/四边形：直接把顶点位置当作裁剪空间坐标（z 推到远平面）
  vNdc = position.xy;
  gl_Position = vec4(position.xy, 0.9999, 1.0);
}
`

export const BLACK_HOLE_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uDiskSpeed;
uniform float uDiskIntensity;
uniform float uStarDensity;
uniform float uNebula;
uniform float uTwinkleSpeed;
uniform float uExposure;
uniform float uLensing;
uniform float uDoppler;
uniform float uRing;
uniform float uRingWidth;
uniform float uRingScale;
uniform int uMaxSteps;
uniform vec3 uCameraPosition;
uniform mat4 uCameraMatrixWorld;
uniform mat4 uProjectionInverse;

varying vec2 vNdc;

// 单位化：史瓦西半径 rs = 1，盘内/外径与逃逸半径也按同一单位
#define RS 1.0
#define DISK_IN 2.2
#define DISK_OUT 9.6
#define ESCAPE_R 40.0

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

float noise3(vec3 p) {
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
  return mix(
    mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
    mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y),
    u.z
  );
}

float fbm3(vec3 p, int octaves) {
  float sum = 0.0;
  float amp = 0.55;
  for (int i = 0; i < 5; i++) {
    if (i >= octaves) break;
    sum += amp * noise3(p);
    p *= 2.03;
    amp *= 0.5;
  }
  return sum;
}

// 程序化星空：稀疏星点（点亮 + 十字星芒 + 闪烁）+ 缓慢转动的银河带
//
// 说明：这里刻意避免了几类在部分 ANGLE/D3D 编译路径上容易出问题的写法——
//   * 不用 continue（改成 if 包裹）；
//   * 不用反向边界的 smoothstep（改为 1.0 - smoothstep(小, 大, x)）；
//   * 不用 mat2 构造旋转（解析展开）。
vec3 sampleSky(vec3 dir) {
  // 底色压到近乎纯黑：背景的「留白」是黑本身，不是浅灰（用户 m08963）
  vec3 col = vec3(0.0006, 0.0009, 0.0020);

  for (int layer = 0; layer < 3; layer++) {
    float scale = 55.0 + float(layer) * 95.0;
    vec3 p = dir * scale;
    vec3 cell = floor(p);
    float h = hash13(cell + float(layer) * 23.7);

    // 星点只做点缀：三层密度再降一档（用户 m08982：还是太多）
    float density = 0.00022;
    if (layer == 1) density = 0.0006;
    if (layer == 2) density = 0.0016;
    density *= clamp(uStarDensity, 0.15, 3.0);

    if (h < density) {
      vec3 f = fract(p) - 0.5;
      float d = length(f);
      float core = 1.0 - smoothstep(0.0, 0.20, d);
      float halo = (1.0 - smoothstep(0.0, 0.46, d)) * 0.22;

      // 闪烁：深度 0.45–1.0（峰值已在 tone map 线性段，明暗差异肉眼可见）。
      // 速率 (0.35–1.95) × uTwinkleSpeed → 面板「闪烁速度」直接乘在角速度上。
      float twinkle = 0.45 + 0.55 * sin(uTime * uTwinkleSpeed * (0.35 + h * 1.60) + h * 43.0);
      float mag = (1.0 - float(layer) * 0.26) * (0.45 + 2.2 * pow(fract(h * 97.3), 3.0));
      vec3 tint = mix(vec3(0.70, 0.80, 1.00), vec3(1.00, 0.84, 0.64), fract(h * 31.7));

      // 峰值从 8.0 降到 1.7：让星星落在 tone map 的线性段，闪烁才看得见
      col += tint * (core * 1.7 + halo * 0.70) * mag * twinkle;

      // S3：色差衍射——光晕外缘带一点互补色，避免每颗星都是同一种白点
      float chroma = fract(h * 17.3);
      vec3 fringe = mix(vec3(0.62, 0.78, 1.0), vec3(1.0, 0.72, 0.78), chroma);
      col += fringe * halo * 0.8 * mag * twinkle;

      if (layer == 0) {
        vec2 sp = abs(f.xy);
        float sx = (1.0 - smoothstep(0.0, 0.50, sp.x)) * (1.0 - smoothstep(0.0, 0.030, sp.y));
        float sy = (1.0 - smoothstep(0.0, 0.50, sp.y)) * (1.0 - smoothstep(0.0, 0.030, sp.x));
        col += vec3(0.85, 0.92, 1.0) * (sx + sy) * 0.25 * mag * twinkle;
      }
    }
  }

  // 银河带：绕 Y 轴缓慢自转，叠加 fbm 云气与尘埃暗带
  float ang = uTime * 0.008;
  float ca = cos(ang);
  float sa = sin(ang);
  vec2 rxz = vec2(ca * dir.x - sa * dir.z, sa * dir.x + ca * dir.z);
  vec3 rd = vec3(rxz.x, dir.y, rxz.y);

  // 银河带收窄：3.0 → 4.6，避免星云铺满整个天空（用户反馈「一大片还是显灰」）
  // 银河带更窄（4.6 → 6.5）：带外彻底黑，带内才有云气
  float band = exp(-pow(rd.y * 6.5, 2.0));
  // S4：三层星云——大尺度云气、中尺度色块、小尺度丝状细节，各层流速不同形成视差
  // 星云流动：先给视线方向加一个缓慢的「域扭曲」漂移，再让三层云以不同速度平移，
  // 于是云团会自己慢慢变形、错动，而不是一张静止的贴图（用户 m08999）
  vec3 flow = vec3(
    sin(uTime * 0.045) * 0.055,
    cos(uTime * 0.037) * 0.030,
    sin(uTime * 0.052 + 1.7) * 0.055
  );
  vec3 rdf = rd + flow;
  float cloud = fbm3(rdf * 2.6 + vec3(0.0, uTime * 0.022, 0.0), 4);
  float cloud2 = fbm3(rdf * 6.4 - vec3(2.7, uTime * 0.055, 1.3), 3);
  float cloud3 = fbm3(rdf * 12.5 + vec3(5.1, uTime * 0.095, -3.4), 2);
  float dust = smoothstep(0.42, 0.78, fbm3(rd * 5.4 + 7.3, 3));
  // 星云配色不固定：用一层低频噪声在「蓝紫 / 青绿 / 暗红」三色间过渡，
  // 避免整片背景是同一个色相（用户反馈「颜色过于单调」）。
  float hueMix = fbm3(rd * 1.3 + vec3(11.7, 0.0, -4.2), 2);
  vec3 paletteA = vec3(0.24, 0.30, 0.62);
  vec3 paletteB = vec3(0.10, 0.42, 0.46);
  vec3 paletteC = vec3(0.52, 0.26, 0.30);
  vec3 nebColor = mix(mix(paletteA, paletteB, smoothstep(0.35, 0.62, hueMix)), paletteC, smoothstep(0.62, 0.85, hueMix));
  // 亮度/饱和都往上推：Reinhard 会把中低亮度压灰，所以这里先用「饱和色 × 更高系数」
  // 把颜色顶起来，再交给 tone map，暗部才不会是同一片灰。
  vec3 saturated = mix(vec3(dot(nebColor, vec3(0.299, 0.587, 0.114))), nebColor, 2.1);
  // 星云不要连成一片：用两层掩码把云气切成一团团孤立的云团——
  // clump 决定「哪里有云团」（大尺度、稀疏），cloudMask 决定「云团里哪块是实的」。
  float clump = smoothstep(0.44, 0.74, fbm3(rd * 1.15 + vec3(3.7, 0.0, -2.1), 2));
  float cloudMask = smoothstep(0.42, 0.72, cloud);
  vec3 neb = saturated * cloud * 0.30
    + vec3(0.78, 0.30, 0.46) * pow(cloud, 3.2) * 0.16
    + mix(paletteB, paletteA, hueMix) * pow(cloud2, 2.4) * 0.12
    + mix(paletteC, paletteB, hueMix) * pow(cloud3, 2.4) * 0.06;
  neb *= clump * cloudMask * 1.7;
  // band^2.2：只让星云贴近银河带，带外保持干净的黑，不再整片发灰
  float bandCore = pow(band, 3.0);
  col += neb * bandCore * uNebula * (1.0 - dust * 0.85);

  return col;
}

// 盘面采样：开普勒旋转 + 径向温度 + 尘埃条带 + 多普勒增亮
vec4 sampleDisk(vec3 p, vec3 rayDir, float r) {
  float t = clamp((r - DISK_IN) / (DISK_OUT - DISK_IN), 0.0, 1.0);

  float angle = atan(p.z, p.x);
  float spin = uTime * uDiskSpeed * 1.4 * pow(r, -1.5);
  float a = angle - spin;

  // 环向纹理：用 cos/sin 做周期性输入，避免 ±PI 接缝
  vec2 circ = vec2(cos(a), sin(a));
  float dustField = fbm3(vec3(circ * 2.4, r * 1.25 - uTime * 0.04), 4);
  float streaks = pow(0.5 + 0.5 * sin(a * 3.0 + r * 1.7 - uTime * 0.5 + dustField * 3.5), 1.6);

  // S1：螺旋臂 + 丝状细结构。两层不同尺度的噪声相乘后取平滑阈值，
  // 得到「一缕一缕」而不是均匀糊状的气体；螺旋臂用 log(r) 相移，保证内圈转得更快。
  float arm = 0.5 + 0.5 * cos(a * 2.0 - log(max(r, 0.001)) * 5.0 + dustField * 3.0);
  float fine = fbm3(vec3(circ * 7.5, r * 5.0 - uTime * 0.12), 3);
  float filament = smoothstep(0.42, 0.92, fbm3(vec3(circ * 3.4, r * 11.0 + uTime * 0.05), 2));

  float density = dustField * 0.78 + streaks * 0.22 + arm * 0.16
    + pow(fine, 2.0) * 0.4 + filament * 0.3;
  density *= exp(-pow((t - 0.12) * 1.9, 2.0));
  density *= smoothstep(0.0, 0.07, t) * smoothstep(1.0, 0.72, t);

  // 温度：内侧炽白、外侧橙红
  float temp = pow(1.0 - t, 2.1);
  vec3 hot = vec3(1.0, 0.96, 0.88);
  vec3 warm = vec3(1.0, 0.62, 0.24);
  vec3 cool = vec3(0.75, 0.26, 0.09);
  vec3 emission = mix(cool, warm, smoothstep(0.0, 0.45, temp));
  emission = mix(emission, hot, smoothstep(0.55, 1.0, temp));

  // 多普勒：盘的切向速度 + 光线方向 → 迎向观察者的一侧更亮更蓝
  vec3 tangent = normalize(cross(vec3(0.0, 1.0, 0.0), p));
  float beta = min(sqrt(0.5 * RS / max(r - RS, 0.25)), 0.72);
  float gamma = 1.0 / sqrt(max(1.0 - beta * beta, 0.05));
  float cosTheta = clamp(dot(tangent, -rayDir), -1.0, 1.0);
  float doppler = 1.0 / max(gamma * (1.0 - beta * cosTheta), 1e-3);
  doppler = clamp(doppler * doppler * doppler, 0.3, 3.2);
  doppler = mix(1.0, doppler, clamp(uDoppler, 0.0, 2.0));

  float alpha = clamp(density * 1.1, 0.0, 1.0) * clamp(uDiskIntensity, 0.0, 3.0);
  vec3 rgb = emission * doppler * (1.35 + density * 0.9) * uDiskIntensity;
  return vec4(rgb, alpha);
}

void main() {
  // 屏幕像素 → 世界方向：投影逆矩阵还原视空间射线，再用相机矩阵转到世界空间
  vec4 clip = vec4(vNdc, -1.0, 1.0);
  vec4 viewPos = uProjectionInverse * clip;
  viewPos.xyz /= viewPos.w;
  vec3 rayDir = normalize((uCameraMatrixWorld * vec4(viewPos.xyz, 0.0)).xyz);

  vec3 pos = uCameraPosition;
  vec3 vel = rayDir;

  // h² 守恒：只依赖初始位置与方向
  vec3 hvec = cross(pos, vel);
  float h2 = dot(hvec, hvec);

  vec3 color = vec3(0.0);
  float transmittance = 1.0;
  bool captured = false;

  // S6：画面边缘的像素绕行圈数更少也看不出来，按到屏幕中心的距离降步，省约 15–20%
  int steps = int(max(70.0, float(uMaxSteps) - length(vNdc) * 55.0));

  for (int i = 0; i < 200; i++) {
    if (i >= steps) break;

    float r2 = dot(pos, pos);
    float r = sqrt(r2);
    vec3 acc = -1.5 * RS * h2 * pos / (r2 * r2 * r + 1e-6) * uLensing;

    float dt = clamp(0.06 * r2 / sqrt(h2 + 1e-4), 0.02, 0.8);

    vec3 nextPos = pos + vel * dt + 0.5 * acc * dt * dt;
    float nr2 = dot(nextPos, nextPos);
    float nr = sqrt(nr2);
    vec3 nextAcc = -1.5 * RS * h2 * nextPos / (nr2 * nr2 * nr + 1e-6);
    vec3 nextVel = normalize(vel + 0.5 * (acc + nextAcc) * dt);

    // 穿盘检测：y 符号翻转 → 插值求交点
    if (pos.y * nextPos.y < 0.0) {
      float f = pos.y / (pos.y - nextPos.y);
      vec3 hit = mix(pos, nextPos, f);
      float hr = length(hit.xz);
      if (hr > DISK_IN && hr < DISK_OUT) {
        vec4 disk = sampleDisk(hit, normalize(vel), hr);
        color += transmittance * disk.rgb * disk.a * 0.55;
        transmittance *= (1.0 - disk.a * 0.65);
      if (transmittance < 0.02) { captured = false; break; }
      }
    }

    pos = nextPos;
    vel = nextVel;

    if (nr < RS * 1.02) {
      captured = true;
      break;
    }
    if (nr > ESCAPE_R && dot(pos, vel) > 0.0) {
      break;
    }
  }

  // S2：光子环。b = |h| 是守恒的碰撞参数，临界值 b_c = 3√3/2 · RS ≈ 2.598·RS；
  // b 略大于 b_c 的光线会在视界外绕行多圈再逃逸，形成一圈极亮的细环。
  // 这里不额外积分，直接用解析高斯铺在 b ≈ b_c 的环带上，宽度随画质略变。
  float bImpact = sqrt(h2);
  // 光子环的半径/粗细可调：物理值在 b_c ≈ 2.598·RS，但视觉上常希望它更大更粗一些
  float ringWidth = clamp(uRingWidth, 0.01, 0.2) * RS;
  float ringRadius = 2.598 * RS * clamp(uRingScale, 0.5, 1.8);
  float photonRing = exp(-pow((bImpact - ringRadius) / ringWidth, 2.0));
  color += vec3(1.0, 0.94, 0.84) * photonRing * 0.5 * uRing * clamp(uDiskIntensity, 0.0, 3.0);

  if (!captured) {
    color += transmittance * sampleSky(normalize(vel));
  }

  // 色调映射：在**线性空间**做 Reinhard，然后直接输出。
  // 注意：不要再 pow(1/2.2)——renderer 的 outputColorSpace 与 EffectComposer 的
  // 最终 pass 已经做了一次 sRGB 编码，二次编码会把暗部整体抬成灰色（此前「灰蒙蒙」的原因）。
  color *= uExposure;
  color = color / (color + vec3(1.0));
  gl_FragColor = vec4(color, 1.0);
}
`
