#version 100
precision highp float;
uniform float uTime;
uniform mat4 uCameraMatrixWorld;
uniform mat4 uProjectionInverse;
uniform vec3 uCameraPosition;
uniform float uMaxSteps;
uniform float uDiskSpeed;
uniform float uDiskIntensity;
uniform float uStarDensity;
uniform float uNebula;
uniform float uExposure;
varying vec2 vNdc;

uniform float uTime;
uniform float uDiskSpeed;
uniform float uDiskIntensity;
uniform float uStarDensity;
uniform float uNebula;
uniform float uExposure;
uniform int uMaxSteps;
uniform vec3 uCameraPosition;
uniform mat4 uCameraMatrixWorld;
uniform mat4 uProjectionInverse;

varying vec2 vNdc;

// 单位化：史瓦西半径 rs = 1，盘内/外径与逃逸半径也按同一单位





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
  vec3 col = vec3(0.0012, 0.0018, 0.0038);

  for (int layer = 0; layer < 3; layer++) {
    float scale = 55.0 + float(layer) * 95.0;
    vec3 p = dir * scale;
    vec3 cell = floor(p);
    float h = hash13(cell + float(layer) * 23.7);

    float density = 0.0022;
    if (layer == 1) density = 0.006;
    if (layer == 2) density = 0.016;
    density *= clamp(uStarDensity, 0.15, 3.0);

    if (h < density) {
      vec3 f = fract(p) - 0.5;
      float d = length(f);
      float core = 1.0 - smoothstep(0.0, 0.20, d);
      float halo = (1.0 - smoothstep(0.0, 0.46, d)) * 0.22;

      float twinkle = 0.70 + 0.30 * sin(uTime * (0.7 + h * 2.4) + h * 43.0);
      float mag = (1.0 - float(layer) * 0.26) * (0.45 + 2.2 * pow(fract(h * 97.3), 3.0));
      vec3 tint = mix(vec3(0.70, 0.80, 1.00), vec3(1.00, 0.84, 0.64), fract(h * 31.7));

      col += tint * (core * 8.0 + halo * 2.4) * mag * twinkle;

      if (layer == 0) {
        vec2 sp = abs(f.xy);
        float sx = (1.0 - smoothstep(0.0, 0.50, sp.x)) * (1.0 - smoothstep(0.0, 0.030, sp.y));
        float sy = (1.0 - smoothstep(0.0, 0.50, sp.y)) * (1.0 - smoothstep(0.0, 0.030, sp.x));
        col += vec3(0.85, 0.92, 1.0) * (sx + sy) * 0.55 * mag * twinkle;
      }
    }
  }

  // 银河带：绕 Y 轴缓慢自转，叠加 fbm 云气与尘埃暗带
  float ang = uTime * 0.008;
  float ca = cos(ang);
  float sa = sin(ang);
  vec2 rxz = vec2(ca * dir.x - sa * dir.z, sa * dir.x + ca * dir.z);
  vec3 rd = vec3(rxz.x, dir.y, rxz.y);

  float band = exp(-pow(rd.y * 3.0, 2.0));
  float cloud = fbm3(rd * 2.6 + vec3(0.0, uTime * 0.004, 0.0), 4);
  float dust = smoothstep(0.42, 0.78, fbm3(rd * 5.4 + 7.3, 3));
  vec3 neb = vec3(0.26, 0.32, 0.58) * cloud * 0.20 + vec3(0.42, 0.24, 0.36) * pow(cloud, 3.0) * 0.09;
  col += neb * band * uNebula * (1.0 - dust * 0.78);

  col *= mix(0.55, 1.0, smoothstep(0.0, 0.5, band));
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

  float density = dustField * 0.85 + streaks * 0.3;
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

  for (int i = 0; i < 200; i++) {
    if (i >= uMaxSteps) break;

    float r2 = dot(pos, pos);
    float r = sqrt(r2);
    vec3 acc = -1.5 * RS * h2 * pos / (r2 * r2 * r + 1e-6);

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
