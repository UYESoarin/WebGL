import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { NOISE_GLSL } from '../../../engine/shaders/noise'

interface WaterSurfaceProps {
  active: boolean
  /** 水面高度（作者尺度） */
  surfaceY: number
  /** 半径（作者尺度） */
  radius: number
  intensity: number
  /** 浪高倍率：1 = 校准值（约 0.35 个作者单位） */
  waveHeight?: number
  /** 浪速倍率 */
  waveSpeed?: number
  /** 波纹密度倍率：1 = 校准值；越大波纹越细密，越小越舒缓 */
  rippleDensity?: number
  /** 涌浪密度：>1 波长变短、波峰更密（默认 1） */
  waveDensity?: number
}

/**
 * 水体表面（V1-U 第二轮：Gerstner 海浪 + 动态斯涅尔窗）
 *
 * 上一版的问题（用户截图指出）：顶部是一个**又大又静的白色光圈**，
 * 边缘是几何硬边，完全不像水面。方案要求「海面要有波动性、不做大而静的光环」，
 * 所以这一版把「水面」真正当成有形状的波动面来做：
 *
 *   1. 顶点：4 组 Gerstner 波（方向/波长/陡度/速度各不相同）叠加。
 *      Gerstner 与普通正弦的区别是波峰会变尖、波谷变宽——这正是「波涛」的手感；
 *      位移是水平 + 垂直同时发生，所以从侧面看是涌动的海面而不是一块波纹板。
 *   2. 法线：用各组波的解析偏导累加得到（不用差分、没有额外采样），
 *      供菲涅尔、窗内高光与焦散斑使用。
 *   3. 从水下往上看：斯涅尔窗的边界随波面法线**实时抖动**，
 *      临界角亮环变窄、强度随波峰起伏，窗内是天空色、窗外是全反射的深蓝。
 *   4. 从水上往下看：只保留很淡的水面高光与波峰碎光，不遮挡海床。
 *
 * 上一轮已修：uv 采样（避免每像素跨多格产生平行纹）、径向软边 rimFade（去掉矩形硬边）。
 */
const VERTEX = /* glsl */ `
uniform float uTime;
uniform float uWaveHeight;
uniform float uWaveSpeed;
uniform float uRippleDensity;
uniform float uWaveDensity;
uniform float uRadius;
varying vec2 vUv;
varying float vRadial;
varying vec3 vWorld;
varying vec3 vNormalW;
varying float vCrest;

${NOISE_GLSL}

// 单组 Gerstner：返回位移向量，并把 ∂y/∂x、∂y/∂z 累加进 slope
// 单组 Gerstner：返回位移向量，并把 ∂y/∂x、∂y/∂z 累加进 slope。
// phase 里已经包含了「组分固定相位」+「空间扰动相位」：
// 后者让波峰线弯曲，避免多组正弦叠加后仍然出现等间距平行条纹。
vec3 gerstner(vec2 p, vec2 dir, float steep, float wavelength, float speed, float phase, float t, inout vec2 slope) {
  // 网格最细约 1.1 单位/段：波长小于 ~3.6 会被采样不足，出现高频锯齿闪烁，
  // 因此在这里统一下限（高频细节交给噪声层，噪声是连续函数、不会混叠）。
  wavelength = max(wavelength, 3.6);
  float k = 6.2831853 / wavelength;
  float c = sqrt(9.81 / k) * speed;
  vec2 d = normalize(dir);
  float f = k * (dot(d, p) - c * t) + phase;
  float a = steep / k;
  slope += d * (steep * cos(f));
  return vec3(d.x * a * cos(f), a * sin(f), d.y * a * cos(f));
}

void main() {
  vUv = uv;
  // 径向距离（0 = 圆心，1 = 半径处）：方板几何 + 径向淡出 = 看上去是圆形海面，
  // 但保留了方板的网格细分（CircleGeometry 只有中心+边缘两圈顶点，波浪会变成放射状条纹）。
  vRadial = length(position.xz) / uRadius;

  // 局部坐标：几何已 rotateX(-90°)，所以 xz 是水平面
  vec2 p = position.xz;
  float t = uTime * uWaveSpeed;
  float h = clamp(uWaveHeight, 0.0, 2.5);
  // 涌浪密度：波长 ÷ wd → 越大波峰越密（深水色散下短波传播更快）
  float wd = clamp(uWaveDensity, 0.5, 2.5);

  vec2 slope = vec2(0.0);
  vec3 offset = vec3(0.0);

  // 低频噪声调制振幅与相位：同一套波长在不同区域强弱不同，
  // 才能既「波涛」又不出现等间距平行波带（上一版被指出的主要问题）。
  float ampMod = 0.45 + 1.05 * view_fbm(p * 0.075 + vec2(t * 0.018, -t * 0.013), 3);
  float swell  = 0.55 + 0.85 * view_noise(p * 0.048 + vec2(-t * 0.011, t * 0.016));

  // 相位扰动场：两层低频噪声分别做「弯曲波峰线」与「打散波列」，
  // 使多组正弦合成的结果不再像规律条纹（这是傅里叶合成多波形思路的实用近似：
  // 真实海面是连续谱，我们用 9 个离散组分 + 空间相位扰动去逼近那种「无规整方向」的观感）。
  float warpA = view_fbm(p * 0.032 + vec2(t * 0.012, -t * 0.009), 3) - 0.5;
  float warpB = view_noise(p * 0.11 + vec2(-t * 0.020, t * 0.014)) - 0.5;
  float warpPhase = warpA * 7.0 + warpB * 2.2;
  // 振幅斑块：让同一组波在不同区域时强时弱，波列因此「断断续续」
  float patchMask = 0.55 + 0.95 * (warpA + 0.5);

  offset += gerstner(p, vec2( 0.94,  0.34), 0.18 * h * ampMod, 21.0 / wd, 0.80, 0.0 + warpPhase, t, slope);
  offset += gerstner(p, vec2(-0.36,  0.93), 0.15 * h * ampMod, 15.5 / wd, 0.92, 1.7 + warpPhase * 1.1, t, slope);
  offset += gerstner(p, vec2( 0.72, -0.69), 0.12 * h * swell,   11.5 / wd, 1.05, 3.1 - warpPhase * 0.8, t, slope);
  offset += gerstner(p, vec2(-0.83, -0.56), 0.10 * h * ampMod,   8.4 / wd, 1.15, 4.6 + warpPhase * 1.4, t, slope);
  offset += gerstner(p, vec2( 0.20,  0.98), 0.08 * h * swell,    6.1 / wd, 1.30, 5.9 - warpPhase * 1.2, t, slope);
  offset += gerstner(p, vec2(-0.97,  0.24), 0.06 * h * ampMod,   4.4 / wd, 1.50, 0.9 + warpPhase * 1.6, t, slope);
  // 三组高频小波：提供波峰上的碎浪与闪烁，方向与上面几组错开
  offset += gerstner(p, vec2( 0.55,  0.83), 0.045 * h * patchMask, 3.1 / wd, 1.75, 2.4 - warpPhase * 1.8, t, slope);
  offset += gerstner(p, vec2(-0.15, -0.99), 0.035 * h * patchMask, 2.5 / wd, 1.95, 4.1 + warpPhase * 2.0, t, slope);
  offset += gerstner(p, vec2( 0.98, -0.20), 0.028 * h * patchMask, 2.1 / wd, 2.15, 5.4 - warpPhase * 2.2, t, slope);

  // 波纹 = 两层不同方向的流动噪声动画混合（用户要求）。
  // 第 1 层：西北向慢速大尺度（打散 Gerstner 的周期性波脊）；
  // 第 2 层：东南向快速中尺度（提供高频闪烁与细碎起伏）。
  // 两层的方向、速度、频率都不同，混合后没有单一传播方向可循。
  vec2 dirA = normalize(vec2( 0.82,  0.57));
  vec2 dirB = normalize(vec2(-0.64,  0.77));
  vec2 flowA = dirA * t * 0.075;
  vec2 flowB = dirB * t * 0.130;
  // 波纹密度直接缩放噪声采样频率：密度越大，同样面积上的波纹越多
  float density = clamp(uRippleDensity, 0.2, 3.0);
  float layerA = view_fbm(p * (0.18 * density) - flowA * density, 3);
  float layerB = view_fbm(p * (0.44 * density) - flowB * density + vec2(11.7, 5.3), 3);
  offset.y += (layerA - 0.5) * 0.50 * h + (layerB - 0.5) * 0.22 * h;

  // 两层的梯度分别用有限差分求出来并入法线；只位移不进法线的话，
  // 波形在动、光照不变，看起来像贴图在平移。
  float warpEps = 0.45 / density;   // 频率变高时差分步长同比缩小，梯度才准
  float laX = view_fbm((p + vec2(warpEps, 0.0)) * (0.18 * density) - flowA * density, 3);
  float laZ = view_fbm((p + vec2(0.0, warpEps)) * (0.18 * density) - flowA * density, 3);
  float lbX = view_fbm((p + vec2(warpEps, 0.0)) * (0.44 * density) - flowB * density + vec2(11.7, 5.3), 3);
  float lbZ = view_fbm((p + vec2(0.0, warpEps)) * (0.44 * density) - flowB * density + vec2(11.7, 5.3), 3);
  slope += vec2((laX - layerA) / warpEps, (laZ - layerA) / warpEps) * 0.26 * h;
  slope += vec2((lbX - layerB) / warpEps, (lbZ - layerB) / warpEps) * 0.12 * h;

  // 细碎涌浪：噪声差分补高频，让海面「起鸡皮」而不是一块镜面
  float eps = 0.4;
  float n0 = view_noise(p * 0.55 + vec2(t * 0.06, -t * 0.04));
  float nx = view_noise((p + vec2(eps, 0.0)) * 0.55 + vec2(t * 0.06, -t * 0.04));
  float nz = view_noise((p + vec2(0.0, eps)) * 0.55 + vec2(t * 0.06, -t * 0.04));
  offset.y += (n0 - 0.5) * 0.30 * h;
  slope += vec2((nx - n0) / eps, (nz - n0) / eps) * 0.12 * h;

  vec3 displaced = vec3(p.x, 0.0, p.y) + offset;

  // 法线由解析偏导得到：n = normalize(-∂y/∂x, 1, -∂y/∂z)
  vNormalW = normalize(vec3(-slope.x, 1.0, -slope.y));

  // 波峰强度（0..1）：给泡沫与高光用
  // 加了噪声位移后总起伏变大，归一化分母同步放大，否则整片海面都会判成「浪尖」而铺满白沫
  vCrest = smoothstep(0.30, 1.0, offset.y / max(0.34 * h, 0.02));

  vec4 world = modelMatrix * vec4(displaced, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
uniform float uSurfaceY;
uniform vec3 uSkyColor;
uniform vec3 uDeepColor;
uniform vec3 uSunDir;
uniform float uRippleDensity;
varying vec2 vUv;
varying float vRadial;
varying vec3 vWorld;
varying vec3 vNormalW;
varying float vCrest;

${NOISE_GLSL}

// 程序化天空颜色（按反射方向取样）：让水面「反射天空」随波面法线变化，
// 而不是整片均匀加一层白 —— 均匀白正是上一版看起来像奶白色的原因。
vec3 waterSkyColor(vec3 dir) {
  float h = clamp(dir.y, 0.0, 1.0);
  // 与 Backdrop 的天顶/地平线同色（#7db4e6 / #d7e9f5）：
  // 水面反射的天空必须就是背景那片天空，否则地平线处会出现色带断层。
  vec3 horizon = vec3(0.843, 0.914, 0.961);
  vec3 zenith = vec3(0.490, 0.706, 0.902);
  vec3 c = mix(horizon, zenith, pow(h, 0.75));
  float sd = max(dot(dir, normalize(uSunDir)), 0.0);
  c += vec3(1.0, 0.93, 0.80) * (pow(sd, 180.0) * 1.4 + pow(sd, 14.0) * 0.18);
  return c;
}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);

  // 波面自身的法线扰动：细碎涟漪叠在 Gerstner 法线上
  float ripple = view_noise(vec2(p.x * 4.2 + uTime * 0.06, p.y * 3.1 - uTime * 0.045));
  ripple = ripple * 0.62 + view_noise(vec2(p.x * 8.5 - uTime * 0.09, p.y * 5.6)) * 0.38;
  vec3 n = normalize(vNormalW + vec3((ripple - 0.5) * 0.35, 0.0, (ripple - 0.5) * 0.3));
  // 高频涟漪场：水上用于反射模糊与泡沫扰动，水下用于 TIR 抖动（必须在 if/else 之前声明）
  float ripple2 = view_noise(vec2(p.x * 9.0 * uRippleDensity - uTime * 0.12, p.y * 7.0 * uRippleDensity + uTime * 0.08));

  // 径向软边：水面在到达展台边缘之前淡出，避免出现矩形硬边
  // 圆盘边缘在 r=1；从 0.86 开始淡出，配合 alpha 归零，边界不可见
  float rimFade = smoothstep(1.0, 0.84, vRadial);

  bool eyeBelow = cameraPosition.y < uSurfaceY;

  if (eyeBelow) {
    // 水下仰视：以「水体青色 + 全反射暗顶」为主，只留一小片透光窗。
    // 之前窗口太宽、天空色太亮，蓝天被漫反射成一大片灰白云块。
    vec3 v = normalize(cameraPosition - vWorld);
    float ndv = clamp(dot(n, v), 0.0, 1.0);

    // 透光窗半径：只随波法线轻微抖动，保持一小片透光而不是大片亮斑
    float wobble = dot(n.xz, vec2(0.9, 0.55)) * 0.10 + (ripple - 0.5) * 0.03;
    float window = smoothstep(0.34, 0.05, r + wobble);

    // 临界角亮环：窄、随波峰增强，作为透光区边界的读数
    float crit = exp(-pow((r + wobble * 0.5 - 0.30) / 0.030, 2.0));
    crit *= 0.30 + 0.70 * vCrest;

    // 全反射区：深海色（不是黑），带波面起伏的明暗
    // 全反射区用「深蓝 + 一点天光」，避免整片死黑
    vec3 tir = uDeepColor * (1.05 + 0.55 * ripple) + uSkyColor * 0.05;
    // 透光区：天空色压暗去饱和并混入水色 —— 水下看到的天空是暗青白而非纯白
    vec3 skyUnder = mix(uSkyColor * 0.30, uDeepColor * 1.6, 0.45) * (0.75 + 0.25 * ndv);
    vec3 col = mix(tir, skyUnder, window);
    col += mix(uSkyColor * 0.55, vec3(1.0), 0.15) * crit * 0.6;
    // 波峰碎光：克制一点点，不铺白雾
    col += vec3(0.45, 0.78, 0.95) * smoothstep(0.70, 1.0, vCrest) * 0.07;

    col *= mix(0.55, 1.0, rimFade);
    float alpha = clamp(mix(0.84, 0.93, window) + crit * 0.12, 0.0, 0.96) * rimFade;
    gl_FragColor = vec4(col, alpha);
  } else {
    // —— 水上俯视：真实水面的读法 = 深水底色 + 菲涅尔天空反射 + 波面高光 + 浪尖白沫。
    // 关键是「反射方向 R 随波面法线摆动」→ 天空取样随波峰波谷变化，水面才有层次。
    vec3 v = normalize(cameraPosition - vWorld);
    float ndv = clamp(dot(n, v), 0.0, 1.0);
    // Schlick 菲涅尔：F0=0.02（水/空气界面），掠射角迅速趋近 1
    float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
    vec3 R = reflect(-v, n);
    // 反射模糊：用两层不同尺度的法线扰动采样天空，避免反射像镜面贴纸
    vec3 Rn = normalize(R + vec3((ripple2 - 0.5) * 0.14, 0.0, (ripple2 - 0.5) * 0.14));
    vec3 skyRefl = mix(waterSkyColor(R), waterSkyColor(Rn), 0.5);
    // 反射权重：只保留少量反光（0–0.42），让深蓝水色成为主色，掠射才带一点天光
    float reflAmount = clamp(fresnel * 0.75 + 0.04, 0.0, 0.42);

    // 水柱厚度：波谷更深、波峰更浅（透出一点海底环境色），并做「深水→浅水」双色
    float trough = 1.0 - smoothstep(0.15, 0.95, vCrest);
    vec3 deepTint = uDeepColor * 1.20;
    // 浅水色只做很轻微的提亮，保持整体是「深蓝」而不是发青发白
    vec3 shallowTint = mix(uDeepColor, vec3(0.05, 0.18, 0.42), 0.22);
    vec3 body = mix(deepTint, shallowTint, smoothstep(0.15, 0.95, vCrest) * 0.32 + 0.06 * ripple2);

    // 反射与折射显式插值：refracted = 水色（透射），reflected = 天空（反射），
    // 权重由菲涅尔给出 —— 掠射趋近反射、俯视趋近水色，中间连续无跳变。
    vec3 refracted = body;
    // 反射色与水体本身混合：真实反射里也带着水体的深蓝，
    // 纯天空色会让掠射区显得「白花花一片」。
    vec3 reflected = mix(skyRefl, uDeepColor * 2.2, 0.55);
    vec3 col = mix(refracted, reflected, reflAmount);
    // 少量泡沫：低频噪声（12 格）门控，只在噪声的峰值区出现 → 团块更大、数量更少，
    // 不再是「细碎麻点」；再乘最顶一撮波峰，保证泡沫只挂在浪尖。
    float foamNoise = view_noise(vec2(vUv.x * 12.0, vUv.y * 12.0) + vec2(uTime * 0.06, -uTime * 0.045));
    float foam = smoothstep(0.975, 1.0, vCrest)
               * smoothstep(0.62, 0.88, foamNoise)
               * (0.40 + 0.60 * ripple2);
    col = mix(col, vec3(0.70, 0.84, 0.94), foam * 0.18);
    // 太阳高光：锐利核心 + 宽泛光晕，构成「水面闪」而不是一片白
    float sunDot = clamp(dot(R, normalize(uSunDir)), 0.0, 1.0);
    // 高光不再是一堆针尖亮点：锐利核心降一档、叠一个宽得多的晕，
    // 再乘反射权重，让它在波面上是一片会流动的亮带而不是「点阵」。
    float specSharp = pow(sunDot, 220.0) * 0.85 + pow(sunDot, 30.0) * 0.10;
    col += mix(skyRefl, vec3(1.0), 0.25) * specSharp * reflAmount;
    // 水面本身要「有颜色」：即使俯视也以水色为主，只有掠射才让位给天空反射
    // 「减少透射」：水面基本不透明（0.86 起），只有极掠射角度才略微增亮
    // 「减小透明混合」：水面基本不透明（0.94 起），水色盖住海床，不再像一层薄膜。
    // alpha 只由水面本身决定，不再乘 uIntensity（那是光束强度的参数，
    // 之前误耦合导致降低光束强度时水面变透明、和背景/物体混合后发黑）。
    float alpha = clamp(0.88 + 0.03 * fresnel - 0.01 * trough + foam * 0.02, 0.0, 0.94) * rimFade;
    gl_FragColor = vec4(col, alpha);
  }
}
`

export default function WaterSurface({
  active,
  surfaceY,
  radius,
  intensity,
  waveHeight = 1.3,
  waveSpeed = 1,
  rippleDensity = 1,
  waveDensity = 1,
}: WaterSurfaceProps) {
  const meshRef = useRef<THREE.Mesh>(null)
  const { geometry, material } = useMemo(() => {
    // 半径放大到内容范围的 1.4 倍：配合 rimFade，硬边落在画面之外；
    // 128×128 细分：本轮加入最短 3.3 波长的细节波，96 段会把它抹平。
    // 用圆盘而不是方板：方板的四条直边在水下仰视时会露出来（用户反馈「面片显现」）。
    const geometry = new THREE.PlaneGeometry(radius * 2.0, radius * 2.0, 160, 160).rotateX(-Math.PI / 2)
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 1 },
        uSurfaceY: { value: 0 },
        uRadius: { value: radius },
        uWaveHeight: { value: 1.3 },
        uWaveSpeed: { value: 1 },
        uRippleDensity: { value: 1 },
        uWaveDensity: { value: 1 },
        uSkyColor: { value: new THREE.Color('#bfe4f2') },
        uDeepColor: { value: new THREE.Color('#071f3d') },
        uSunDir: { value: new THREE.Vector3(0.35, 0.8, 0.25).normalize() },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    })
    return { geometry, material }
  }, [radius])

  useEffect(() => {
    material.uniforms.uIntensity.value = intensity
  }, [material, intensity])

  useEffect(() => {
    material.uniforms.uRadius.value = radius
  }, [material, radius])

  useEffect(() => {
    material.uniforms.uWaveHeight.value = waveHeight
  }, [material, waveHeight])

  useEffect(() => {
    material.uniforms.uWaveSpeed.value = waveSpeed
  }, [material, waveSpeed])

  useEffect(() => {
    material.uniforms.uRippleDensity.value = rippleDensity
  }, [material, rippleDensity])

  useEffect(() => {
    material.uniforms.uWaveDensity.value = waveDensity
  }, [material, waveDensity])

  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material],
  )

  const tmp = useMemo(() => new THREE.Vector3(), [])
  useFrame((_, delta) => {
    if (!active) return
    material.uniforms.uTime.value += delta
    const mesh = meshRef.current
    if (mesh) material.uniforms.uSurfaceY.value = mesh.getWorldPosition(tmp).y + surfaceY * 0
  })

  return (
    <mesh ref={meshRef} geometry={geometry} material={material} position={[0, surfaceY, 0]} renderOrder={5} />
  )
}
