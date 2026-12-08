import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { NATURE_STYLE } from '../style'
import { NOISE_GLSL } from '../../../engine/shaders/noise'
import {
  RIVER_LENGTH,
  TERRAIN_SIZE,
  WATER_LEVEL,
  riverPath,
  sampleHeight,
} from '../terrain'

interface WaterProps {
  /** 0 = 关闭，>0 = 水量（影响不透明度与宽度收缩） */
  amount: number
  /** 流速倍率（参数） */
  flowSpeed: number
  /** 透射比例：1 = 很清澈（能看见河床），0 = 接近不透明 */
  transmission: number
  /** 起伏高度（作者尺度，溪流应远小于海浪） */
  waveHeight: number
  /** off/basic/full：full 才叠扰动法线与碎光 */
  quality: 'off' | 'basic' | 'full'
  sunDir: readonly [number, number, number]
  sunColor: string
  skyTop: string
  skyHorizon: string
  /** 雾浓度：与 scene.fog 同值 */
  fogDensity: number
  /** 雾色 */
  fogColor: string
}

const WATER_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uWaveHeight;
  uniform float uFlowSpeed;
  uniform float uSurfaceY;

  attribute float aDepth;

  varying vec3 vWorld;
  varying vec3 vNormalW;
  varying vec2 vUvW;
  varying float vDepth;
  varying float vWave;

  void main() {
    vec3 p = position;
    // 两道低频起伏：溪流不是海面，起伏只用来让水面「活」起来，不制造大浪
    float w1 = sin(p.x * 0.55 + uTime * 1.35 * uFlowSpeed) * 0.5
             + sin(p.z * 0.72 - uTime * 1.05 * uFlowSpeed) * 0.5;
    float w2 = sin((p.x + p.z) * 1.6 + uTime * 2.4 * uFlowSpeed) * 0.18;
    float h = (w1 + w2) * uWaveHeight;
    p.y += h;

    // 解析法线（对上面两项求偏导）
    float dx = cos(p.x * 0.55 + uTime * 1.35 * uFlowSpeed) * 0.55 * 0.5
             + cos((p.x + p.z) * 1.6 + uTime * 2.4 * uFlowSpeed) * 1.6 * 0.18;
    float dz = cos(p.z * 0.72 - uTime * 1.05 * uFlowSpeed) * 0.72 * 0.5
             + cos((p.x + p.z) * 1.6 + uTime * 2.4 * uFlowSpeed) * 1.6 * 0.18;
    vec3 n = normalize(vec3(-dx * uWaveHeight, 1.0, -dz * uWaveHeight));

    vec4 world = modelMatrix * vec4(p, 1.0);
    vWorld = world.xyz;
    vNormalW = normalize(mat3(modelMatrix) * n);
    vUvW = uv;
    vDepth = aDepth;
    vWave = h;

    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

const WATER_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uFlowSpeed;
  uniform float uTransmission;
  uniform float uWaveHeight;
  uniform float uAmount;
  uniform vec3 uShallow;
  uniform vec3 uDeep;
  uniform vec3 uSkyTop;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uQuality;
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  varying vec3 vWorld;
  varying vec3 vNormalW;
  varying vec2 vUvW;
  varying float vDepth;
  varying float vWave;

  ${NOISE_GLSL}

  void main() {
    vec3 viewDir = normalize(cameraPosition - vWorld);
    vec3 n = normalize(vNormalW);

    // 细碎涟漪：两层沿流向滚动（uv.x 是沿程弧长，所以纹理是「顺着河走」的）
    float flow = uTime * 0.22 * uFlowSpeed;
    float r1 = view_noise(vec2(vUvW.x * 26.0 - flow, vUvW.y * 7.0 + flow * 0.35));
    float r2 = view_noise(vec2(vUvW.x * 64.0 - flow * 2.1, vUvW.y * 15.0 - flow * 0.6));
    float ripple = (r1 - 0.5) * 0.55 + (r2 - 0.5) * 0.28;
    n = normalize(n + vec3(ripple * 0.35, 0.0, ripple * 0.22) * uQuality);

    // 水体颜色：浅滩偏青绿、深槽偏蓝墨；沿程有轻微色差，避免一条死色带
    float depthT = clamp(vDepth / 1.6, 0.0, 1.0);
    vec3 body = mix(uShallow, uDeep, depthT * 0.85 + (r1 - 0.5) * 0.15);

    // 极弱的菲涅尔天光：溪流要「看见河床」，不能像镜面
    float ndv = clamp(dot(n, viewDir), 0.0, 1.0);
    float fres = 0.04 + 0.96 * pow(1.0 - ndv, 4.0);
    vec3 skyTint = mix(uSkyHorizon, uSkyTop, clamp(ndv, 0.0, 1.0));
    body = mix(body, skyTint, clamp(fres * 0.16, 0.0, 0.16));

    // 太阳碎光：溪流只有少量亮斑（大量会显得像油污）
    vec3 halfDir = normalize(uSunDir + viewDir);
    float spec = pow(clamp(dot(n, halfDir), 0.0, 1.0), 90.0) * 0.32;
    spec += pow(clamp(dot(n, halfDir), 0.0, 1.0), 18.0) * 0.05;
    body += uSunColor * spec * uQuality;

    // 波峰极淡的提亮（不是泡沫）
    float crest = smoothstep(0.55, 1.0, vWave / max(uWaveHeight, 0.001));
    body += vec3(0.06, 0.09, 0.10) * crest * 0.35;

    // N4 岸线泡沫：水陆交界处的白边 + 波峰碎裂的泡沫线。
    // vDepth 是顶点到岸的相对深度（0=水线），所以 shore 只要一条窄带即可；
    // 用两层噪声打断连续性，避免出现一条「画上去的白线」。
    float shore = 1.0 - smoothstep(0.0, 0.26, vDepth);
    float foamNoise = smoothstep(0.35, 0.78, r2 * 0.65 + r1 * 0.35);
    float foam = shore * (0.30 + 0.70 * foamNoise) + crest * 0.22 * foamNoise;
    foam *= uQuality;
    body = mix(body, vec3(0.918, 0.980, 0.965), clamp(foam * 0.72, 0.0, 0.80));

    // 透射：越浅越透（能看清河床砾石），越深越不透明
    float shallowAlpha = mix(0.92, 0.16, clamp(uTransmission, 0.0, 1.0));
    float alpha = mix(shallowAlpha, 0.94, depthT);
    // 岸边薄薄一圈更透（水线处不该有硬边）
    alpha *= smoothstep(0.0, 0.12, vDepth + 0.06);
    alpha = clamp(alpha, 0.0, 0.95) * uAmount;

    // 与 scene.fog 同公式：水色也要随雾浓度退向雾色，
    // 否则「地面/岩石被雾洗白、河却依旧饱和」，两层对不上
    float fogDist = length(cameraPosition - vWorld);
    float fogAmt = 1.0 - exp(-uFogDensity * uFogDensity * fogDist * fogDist);
    body = mix(body, uFogColor, clamp(fogAmt, 0.0, 0.85));

    gl_FragColor = vec4(body, alpha);
  }
`

/** 沿河心线生成条带几何（只保留展台内的河段） */
function buildRibbonGeometry(amount: number): THREE.BufferGeometry {
  const half = TERRAIN_SIZE / 2 - 1.2
  const nodes = riverPath().filter((n) => Math.abs(n.x) <= half && Math.abs(n.z) <= half)
  const list = nodes.length > 2 ? nodes : riverPath()

  const positions: number[] = []
  const uvs: number[] = []
  const depths: number[] = []
  const indices: number[] = []

  for (let i = 0; i < list.length; i += 1) {
    const n = list[i]
    const halfWidth = Math.max(1.1, (n.width * 0.5 - 0.08) * amount)
    // 两岸各一点；横向再插 2 个中间点，让水面有轻微横向曲率
    for (let s = 0; s < 4; s += 1) {
      const k = s / 3
      const off = (k * 2 - 1) * halfWidth
      // 顶点必须留在展台切片内：河在出口贴着右/下边缘时，
      // 条带外侧会伸到方块外面，看起来就是一块悬空的薄片 —— 这里把顶点夹回边界。
      const lim = TERRAIN_SIZE / 2 - 0.15
      const x = Math.max(-lim, Math.min(lim, n.x + n.nx * off))
      const z = Math.max(-lim, Math.min(lim, n.z + n.nz * off))
      const groundY = sampleHeight(x, z)
      const depth = Math.max(0.02, n.waterY - groundY)
      positions.push(x, n.waterY, z)
      uvs.push(n.t / RIVER_LENGTH, k)
      depths.push(depth)
    }
  }

  const stride = 4
  for (let i = 0; i < list.length - 1; i += 1) {
    for (let s = 0; s < stride - 1; s += 1) {
      const a = i * stride + s
      const b = a + 1
      const c = a + stride
      const d = c + 1
      indices.push(a, c, b, b, c, d)
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setAttribute('aDepth', new THREE.Float32BufferAttribute(depths, 1))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  return geometry
}

/**
 * 溪流水面（V1-N 第四批：去掉平面反射与镜面混合，改为「清透的溪流」）。
 *
 * 用户要求：颜色不要脏、去倒影反射、提高透射、有流速与起伏。
 * 因此这里只保留三件事：沿程流动的细涟漪、极弱的天光菲涅尔、太阳碎光；
 * 颜色由「浅滩青绿 → 深槽蓝墨」的水体色主导，透明度由透射参数与水深共同决定。
 */
export default function Water({
  amount,
  flowSpeed,
  transmission,
  waveHeight,
  quality,
  sunDir,
  sunColor,
  skyTop,
  skyHorizon,
  fogDensity,
  fogColor,
}: WaterProps) {
  const timeRef = useRef(0)

  const geometry = useMemo(() => buildRibbonGeometry(amount), [amount])
  useEffect(() => () => geometry.dispose(), [geometry])

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uFlowSpeed: { value: flowSpeed },
      uTransmission: { value: transmission },
      uAmount: { value: amount },
      uWaveHeight: { value: waveHeight },
      uSurfaceY: { value: WATER_LEVEL },
      // R3.3 统一风格：直接用色板的水色（比写实版本更青、更饱和）
      uShallow: { value: new THREE.Color(NATURE_STYLE.waterShallow) },
      uDeep: { value: new THREE.Color(NATURE_STYLE.waterDeep) },
      uSkyTop: { value: new THREE.Color(skyTop) },
      uSkyHorizon: { value: new THREE.Color(skyHorizon) },
      uSunDir: { value: new THREE.Vector3(...sunDir).normalize() },
      uSunColor: { value: new THREE.Color(sunColor) },
      uQuality: { value: quality === 'full' ? 1 : quality === 'basic' ? 0.55 : 0.25 },
      uFogColor: { value: new THREE.Color(fogColor) },
      uFogDensity: { value: fogDensity },
    }),
    // 颜色/方向是每帧常量，创建一次即可；标量参数通过下面同步
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  uniforms.uFlowSpeed.value = flowSpeed
  uniforms.uTransmission.value = transmission
  uniforms.uAmount.value = amount
  uniforms.uWaveHeight.value = waveHeight
  uniforms.uQuality.value = quality === 'full' ? 1 : quality === 'basic' ? 0.55 : 0.25
  uniforms.uSunDir.value.set(...sunDir).normalize()
  uniforms.uSunColor.value.set(sunColor)
  uniforms.uSkyTop.value.set(skyTop)
  uniforms.uSkyHorizon.value.set(skyHorizon)

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader: WATER_VERTEX,
        fragmentShader: WATER_FRAGMENT,
        transparent: true,
        depthWrite: false,
        // 溪流水浅，polygonOffset 防 z-fighting；不投影、不受雾影响以外的特殊处理
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        side: THREE.DoubleSide,
      }),
    [uniforms],
  )

  useFrame((_, delta) => {
    timeRef.current += Math.min(delta, 0.05)
    uniforms.uTime.value = timeRef.current
  })

  if (quality === 'off' || amount <= 0) return null

  return (
    <mesh
      geometry={geometry}
      material={material}
      renderOrder={3}
      receiveShadow={false}
      castShadow={false}
    />
  )
}
