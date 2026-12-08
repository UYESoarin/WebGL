import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { NOISE_GLSL } from '../../../engine/shaders/noise'
import { mulberry32, sampleHeight } from '../terrain'

interface CloudVolumesProps {
  /** 云底高度（作者坐标） */
  baseHeight: number
  /** 云层厚度倍率 */
  thickness: number
  /** 覆盖半径（作者坐标） */
  radius: number
  /** 0 = 无云，1 = 厚云 */
  amount: number
  /** 云团聚集中心（作者坐标，通常是主峰位置） */
  focus: readonly [number, number]
  color: string
  shadowColor: string
  sunDir: readonly [number, number, number]
  quality: 'low' | 'medium' | 'high'
}

const CLOUD_VERTEX = /* glsl */ `
  attribute vec3 aCenter;
  attribute vec2 aSize;   // x = 半径, y = 明暗偏移
  attribute vec2 aAspect; // x = 横向拉伸, y = 纵向压缩（椭圆团块）
  attribute float aSeed;
  attribute float aLayer;  // -1 / 0 / +1：同团块的三层

  uniform float uLayerStep;

  varying vec2 vQuad;
  varying float vSeed;
  varying float vTone;
  varying vec3 vWorld;

  void main() {
    // billboard：用 viewMatrix 的右/上两列构造面向相机的坐标系
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vQuad = position.xy * 2.0;
    // 椭圆：横向拉宽、纵向压扁，读作「横卧的云团」而不是圆片
    vec3 world = aCenter + (right * position.x * aAspect.x + up * position.y * aAspect.y) * aSize.x;
    // 三层沿「相机到团块」的方向前后错开：转动相机时层与层之间产生视差，
    // 叠加时也会互相遮挡，读起来才有厚度（B 方案的 raymarch 已撤回）
    world += normalize(cameraPosition - world) * aLayer * uLayerStep;
    vWorld = world;
    vSeed = aSeed;
    vTone = aSize.y;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`

const CLOUD_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uAmount;
  uniform vec3 uColor;
  uniform vec3 uShadowColor;
  uniform vec3 uSunDir;
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  varying vec2 vQuad;
  varying float vSeed;
  varying float vTone;
  varying vec3 vWorld;

  ${NOISE_GLSL}

  void main() {
    float r = length(vQuad);
    if (r > 1.0) discard;

    // 团块轮廓：径向衰减 + 两层域扭曲侵蚀边缘（避免一眼就是圆形 sprite）
    // 过渡带 0.28→1.02 比旧版更宽，边缘才有「气体慢慢散开」的柔度
    vec2 p = vQuad * 1.30 + vSeed * 7.3;
    float warp = view_fbm(p * 0.75 + vec2(uTime * 0.010, -uTime * 0.006), 3);
    float warp2 = view_fbm(p * 2.10 - vec2(uTime * 0.016, 0.0), 3);
    float eroded = r + (warp - 0.5) * 0.62 + (warp2 - 0.5) * 0.22;
    float edge = 1.0 - smoothstep(0.28, 1.02, eroded);

    // 平坦云底：积云底部是被「水面/逆温层」切平的，不做这一步就是一团棉花
    float baseCut = smoothstep(-0.98, -0.52, vQuad.y);
    edge *= baseCut;
    if (edge <= 0.001) discard;

    // 密度：中心厚、边缘薄；再叠一层大尺度噪声让云有「团」的结构
    float density = edge * (0.65 + 0.55 * view_fbm(p * 1.8 + vec2(0.0, -uTime * 0.014), 4));

    // 光照：球面法线 + 噪声扰动。积云的读法靠对比——顶面接近纯白，底面偏冷蓝灰
    vec3 nrm = normalize(vec3(vQuad.x * 0.85, sqrt(max(0.0, 1.0 - r * r)), vQuad.y));
    float ndl = clamp(dot(nrm, normalize(uSunDir)) * 0.5 + 0.5, 0.0, 1.0);
    vec3 lit = mix(uShadowColor, uColor, pow(ndl, 1.05));
    // 受光顶：额外加一层白，让「银色亮边」出来
    lit += uColor * 0.42 * smoothstep(0.58, 1.0, ndl);
    lit *= 0.94 + vTone * 0.18;

    // 距离雾：远处云融进天空，避免漂在天上的一块白斑
    float dist = length(cameraPosition - vWorld);
    float fog = 1.0 - exp(-pow(dist * uFogDensity * 0.55, 2.0));
    lit = mix(lit, uFogColor, clamp(fog, 0.0, 0.75));

    // 三层叠加，单层 alpha 摊薄到 0.62，避免叠起来过实
    float alpha = clamp(density, 0.0, 1.0) * uAmount * (0.55 + vTone * 0.35) * 0.62;
    gl_FragColor = vec4(lit, alpha);
  }
`

interface Puff {
  center: [number, number, number]
  radius: number
  tone: number
  seed: number
  /** 层偏移（A 方案：每个 puff 沿视线方向叠 3 层，制造视差与自遮挡） */
  layer: number
  /** 圆度：1 = 正圆 */
  aspect: [number, number]
}

/**
 *  volumetric 感云团（V1-N 第四批）。
 *
 * 为什么不再用水平薄片：三层平面片在斜视/仰视时就是「几张纸」，
 * 用户明确指出「不要用薄片」。这里改成一组**面向相机的团块**，
 * 由 fbm 侵蚀边缘 + 噪声密度 + 球面法线光照，读作体积云；
 * 数量与面积受参数控制，不追求真实 volumetrics 的代价。
 */
export default function CloudVolumes({
  baseHeight,
  thickness,
  radius,
  amount,
  focus,
  color,
  shadowColor,
  sunDir,
  quality,
}: CloudVolumesProps) {
  const timeRef = useRef(0)

  const puffs = useMemo<Puff[]>(() => {
    const rand = mulberry32(20240620)
    const list: Puff[] = []
    const budget = quality === 'low' ? 0.45 : quality === 'medium' ? 0.75 : 1
    const clusterCount = Math.round(16 * budget)
    // 云从**山顶**向**场景中心**扩散：沿「山心 → 原点」这条轴排布，
    // t=0 在山顶最密、t=1 接近中心最稀；横向按扇形张开，读作云从山顶淌下来。
    const axisX = 0 - focus[0]
    const axisZ = 0 - focus[1]
    const axisLen = Math.hypot(axisX, axisZ) || 1
    const dirX = axisX / axisLen
    const dirZ = axisZ / axisLen
    const perpX = -dirZ
    const perpZ = dirX
    for (let c = 0; c < clusterCount; c += 1) {
      // 偏山顶：pow(t, 0.8) 让簇更集中在上半段（山顶 → 山腰）
      const t = Math.pow(rand(), 0.85) * 0.9
      // 横向扇形：越靠近中心张得越开
      const fan = (radius * 0.06 + radius * 0.30 * t) * (rand() * 2 - 1)
      const along = radius * (0.05 + 0.62 * t) * (0.75 + rand() * 0.5)
      const cx = focus[0] + dirX * along + perpX * fan
      const cz = focus[1] + dirZ * along + perpZ * fan
      // 云「趴」在地形上方：贴地取高度，而不是悬在某个固定平面
      // （悬空云在俯视时会因透视视差跑到展台外面，读起来就是「偏移」）
      const groundY = Math.max(0, sampleHeight(cx, cz))
      const cy = groundY + baseHeight * (1 - t * 0.45) + rand() * thickness * 1.0
      const perCluster = 7 + Math.floor(rand() * 6)
      for (let i = 0; i < perCluster; i += 1) {
        const a = rand() * Math.PI * 2
        const clusterR = Math.pow(rand(), 0.65) * (2.2 + 2.6 * t) * thickness
        // A 方案：云团用**圆形**（用户要求），圆度 0.92–1.08，不再横向拉伸成椭圆
        const aspectX = 0.92 + rand() * 0.16
        const aspectY = aspectX
        // 团块半径要跟展台大小挂钩：横向半宽最多占展台半径的 55%，
        // 否则 limit 会被压到 0，所有大团块挤到原点变成一朵白蘑菇。
        // 单个团块半径上限 = 场地半径的一半（保证「中心 + 半径」还能落在场内），
        // 同时把基础尺寸调小一档：之前 4.2–8.8 会让云团在近景把整个画框撑满。
        const maxPuffR = (radius * 0.50) / aspectX
        const puffR = Math.min(maxPuffR, (3.0 + rand() * 3.2) * (1.15 - 0.28 * t))
        // 正方形边界：按「团块横向半宽」留边，避免云伸出展台上空
        const halfW = puffR * aspectX
        // 0.66 -> 0.90：同样在场地内，但云团能铺到接近边缘（原来只到 2/3 处）
        // 0.86：中心最远到场地半径的 86%，加上团块半径仍留在切块内
        const limit = Math.max(radius * 0.10, radius * 0.86 - halfW)
        const px = Math.max(-limit, Math.min(limit, cx + Math.cos(a) * clusterR))
        const pz = Math.max(-limit, Math.min(limit, cz + Math.sin(a) * clusterR))
        // 贴地：云底至少离地形 groundY + 0.6，避免插进山体
        const localGround = Math.max(0, sampleHeight(px, pz))
        // 每个团块沿视线方向叠 3 层（layer = -1/0/+1），让云有前后层次而不是一张片
        for (let k = 0; k < 3; k += 1) {
          const layer = k - 1
          list.push({
            center: [
              px + (rand() - 0.5) * 0.6 * thickness,
              Math.max(localGround + 0.6, cy + rand() * 0.9 * thickness) + layer * 0.35 * thickness,
              pz + (rand() - 0.5) * 0.6 * thickness,
            ],
            radius: puffR * (0.92 + rand() * 0.14),
            tone: rand(),
            seed: rand() * 13.7 + k * 3.7,
            layer,
            aspect: [aspectX, aspectY],
          })
        }
      }
    }
    return list
  }, [baseHeight, thickness, radius, amount, focus, quality])

  const geometry = useMemo(() => {
    const quad = new THREE.PlaneGeometry(1, 1)
    const inst = new THREE.InstancedBufferGeometry()
    inst.index = quad.index
    inst.setAttribute('position', quad.getAttribute('position'))

    const centers = new Float32Array(puffs.length * 3)
    const sizes = new Float32Array(puffs.length * 2)
    const seeds = new Float32Array(puffs.length)
    const aspects = new Float32Array(puffs.length * 2)
    const layers = new Float32Array(puffs.length)
    puffs.forEach((p, i) => {
      centers.set(p.center, i * 3)
      sizes[i * 2] = p.radius
      sizes[i * 2 + 1] = p.tone
      seeds[i] = p.seed
      aspects[i * 2] = p.aspect[0]
      aspects[i * 2 + 1] = p.aspect[1]
      layers[i] = p.layer
    })
    inst.setAttribute('aCenter', new THREE.InstancedBufferAttribute(centers, 3))
    inst.setAttribute('aSize', new THREE.InstancedBufferAttribute(sizes, 2))
    inst.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1))
    inst.setAttribute('aAspect', new THREE.InstancedBufferAttribute(aspects, 2))
    inst.setAttribute('aLayer', new THREE.InstancedBufferAttribute(layers, 1))
    inst.instanceCount = puffs.length
    quad.dispose()
    return inst
  }, [puffs])

  useEffect(() => () => geometry.dispose(), [geometry])

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uAmount: { value: amount },
      uColor: { value: new THREE.Color(color) },
      uShadowColor: { value: new THREE.Color(shadowColor) },
      uSunDir: { value: new THREE.Vector3(...sunDir).normalize() },
      uFogColor: { value: new THREE.Color('#cfdcea') },
      uFogDensity: { value: 0.012 },
      uLayerStep: { value: 0.9 },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  uniforms.uAmount.value = amount
  uniforms.uSunDir.value.set(...sunDir).normalize()
  uniforms.uColor.value.set(color)
  uniforms.uShadowColor.value.set(shadowColor)

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader: CLOUD_VERTEX,
        fragmentShader: CLOUD_FRAGMENT,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    [uniforms],
  )

  useFrame((_, delta) => {
    timeRef.current += Math.min(delta, 0.06)
    uniforms.uTime.value = timeRef.current
  })

  if (amount <= 0.001) return null

  return (
    <mesh
      geometry={geometry}
      material={material}
      frustumCulled={false}
      renderOrder={4}
    />
  )
}
