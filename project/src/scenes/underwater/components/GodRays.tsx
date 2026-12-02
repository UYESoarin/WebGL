import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'

/**
 * 屏幕空间体积光束（R2-U2 基础版）
 *
 * 与 LightShafts（实体软平面）的区别：
 *   - 实体平面只能「摆在哪亮在哪」，无法被海床/礁岩正确遮挡，也没有近浓远淡的体积感；
 *   - 这里先渲一遍**场景深度**（半分辨率），再用全屏加法 pass 做「朝光源方向的径向累积」：
 *     沿屏幕空间射线采样深度，如果采样点比当前像素离相机更近，就认为被前景挡住，
 *     被挡住的比例越高，这一像素收到的「散射光」越少 —— 也就是光束被地形剪影切开。
 *
 * 为什么默认关闭（需要 `?god=1` 打开）：
 *   多渲染一遍场景 + 24 次深度采样，属于「为观感额外付费」的效果；
 *   在有真实 GPU 的机器上先确认收益再设为默认，避免无谓的帧率损失。
 */

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    // 全屏三角形：直接输出裁剪空间坐标，忽略模型矩阵
    gl_Position = vec4(position.xy, 0.9999, 1.0);
  }
`

const FRAGMENT = /* glsl */ `
  varying vec2 vUv;

  uniform sampler2D uDepth;
  uniform vec2 uSunUv;
  uniform float uIntensity;
  uniform float uNear;
  uniform float uFar;
  uniform vec3 uColor;
  uniform float uTime;
  // 水面裁剪：把深度还原成世界坐标，水面之上（world.y > uSurfaceY）不出光束
  uniform mat4 uInvProjection;
  uniform mat4 uCameraMatrixWorld;
  uniform float uSurfaceY;

  // 由窗口深度还原世界坐标（用于「水面以上不出光束」的裁剪）
  vec3 worldFromDepth(vec2 uv, float d) {
    vec4 ndc = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    vec4 view = uInvProjection * ndc;
    view /= max(view.w, 1e-5);
    return (uCameraMatrixWorld * view).xyz;
  }

  // 由「窗口深度」还原到相机距离（正值）：viewZ = near*far / ((near-far)*d - far)
  float viewDistance(vec2 uv) {
    float d = texture2D(uDepth, uv).x;
    float viewZ = (uNear * uFar) / ((uFar - uNear) * d - uFar);
    return -viewZ;
  }

  void main() {
    vec2 uv = vUv;

    // 当前像素到相机的距离（背景/水面处极大）
    float d0 = viewDistance(uv);

    float accum = 0.0;
    float weight = 1.0;
    float totalWeight = 0.0;

    // 每像素抖动采样起点：24/40 步的径向累积在后处理里很容易出「等高线」，
    // 加一点抖动把条带打散（配合 bloom 就是柔和的散射）。
    float jitter = fract(sin(dot(uv, vec2(12.9898, 78.233))) * 43758.5453);

    for (int i = 0; i < MARCH_STEPS; i++) {
      float t = (float(i) + jitter) / float(MARCH_STEPS);
      // 采样方向固定为「竖直向上」：光束从水面向下打，屏幕上是竖条。
      // 之前朝一个投影点累积，太阳一旦在画面外、收敛点被钳到边缘，
      // 整屏就会变成一把扇子（用户截图指出的问题）。
      vec2 p = vec2(uv.x + uSunUv.x * t * 0.10, mix(uv.y, 1.25, t * 0.88));
      float dp = viewDistance(p);
      // dp 明显大于 d0 说明该采样点更远（没被前景挡住）
      float visible = smoothstep(0.0, 2.5, dp - d0);
      accum += visible * weight;
      totalWeight += weight;
      weight *= 0.945;
    }

    accum /= max(totalWeight, 0.0001);

    // 光束的「缝隙」用两组低频正弦叠加，避免单一频率形成的规则条纹（会显脏）
    float band = 0.5 + 0.5 * sin(uv.x * 11.0 + uv.y * 4.5 + uTime * 0.22);
    float band2 = 0.5 + 0.5 * sin(uv.x * 23.0 - uv.y * 7.0 + uTime * 0.35);
    float streak = 0.62 + 0.38 * smoothstep(0.15, 0.85, band * 0.65 + band2 * 0.35);
    // 距光源越远越弱。注意不能让它归零：水下视角常常「太阳在画面之外」，
    // 那样整屏都是 0，看起来就像特效没开（high/low 没区别的真因之一）。
    // 所以保留 0.30 的下限，再由平方项给出方向感。
    float radial = 1.0 - clamp(length(uv - uSunUv) / 1.15, 0.0, 1.0);
    radial = mix(0.40, 1.0, radial * radial);

    // 水面裁剪：用到该像素的深度重建世界坐标，水面之上直接淡出。
    // 之前没有这一步，光束会「穿出水面」继续画到天空里（用户截图指出的问题）。
    float dSelf = texture2D(uDepth, uv).x;
    vec3 worldSelf = worldFromDepth(uv, dSelf);
    // 裁剪带放宽到 3 个单位：太窄会在水面上留下一条硬边（用户反馈「生硬」）
    float belowSurface = smoothstep(uSurfaceY + 0.6, uSurfaceY - 3.0, worldSelf.y);

    float intensity = accum * streak * radial * belowSurface * uIntensity;
    if (intensity <= 0.0005) discard;

    gl_FragColor = vec4(uColor * intensity, 1.0);
  }
`

export interface GodRaysProps {
  /** 是否启用（默认关闭，用 ?god=1 打开） */
  enabled?: boolean
  /** 光源方向（世界空间，从场景指向光源） */
  direction?: readonly [number, number, number]
  /** 强度 */
  intensity?: number
  /** 每个像素的采样步数（high 档更多步，光束边缘更干净） */
  steps?: number
  /** 水面世界高度：水面之上不画光束 */
  surfaceY?: number
  /** 颜色 */
  color?: string
}

export default function GodRays({
  enabled = false,
  direction = [9, 20, 7],
  intensity = 0.55,
  steps = 24,
  surfaceY = 8,
  color = '#bfe9ff',
}: GodRaysProps) {
  const { gl, scene, camera, size } = useThree()
  const meshRef = useRef<THREE.Mesh>(null)

  // 半分辨率深度缓冲：光束是低频信号，不需要全分辨率
  const target = useMemo(() => {
    const rt = new THREE.WebGLRenderTarget(1, 1)
    rt.depthTexture = new THREE.DepthTexture(1, 1)
    rt.depthTexture.type = THREE.UnsignedIntType
    // 线性过滤：半分辨率深度用最近邻采样时，遮挡边界会出现硬锯齿（high 档明显）
    rt.depthTexture.minFilter = THREE.LinearFilter
    rt.depthTexture.magFilter = THREE.LinearFilter
    return rt
  }, [])

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: {
          uDepth: { value: target.depthTexture },
          uSunUv: { value: new THREE.Vector2(0.5, 1.0) },
          uIntensity: { value: intensity },
          uNear: { value: 0.1 },
          uFar: { value: 600 },
          uColor: { value: new THREE.Color(color) },
          uTime: { value: 0 },
          uSurfaceY: { value: surfaceY },
          uInvProjection: { value: new THREE.Matrix4() },
          uCameraMatrixWorld: { value: new THREE.Matrix4() },
        },
        // MARCH_STEPS 是片元里的循环上界：必须用 defines 注入。
        // 之前漏了它，shader 编译失败、整个光束 pass 静默不渲染，
        // 表现就是「high 档的丁达尔和 low 一模一样」。
        defines: { MARCH_STEPS: steps },
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  // 深度 pass 用的替代材质：只写深度，不写颜色
  const depthMaterial = useMemo(
    () => new THREE.MeshBasicMaterial({ colorWrite: false }),
    [],
  )

  // 全屏三角形几何
  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
    )
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2))
    return geo
  }, [])

  useEffect(() => {
    const dpr = Math.min(gl.getPixelRatio(), 2)
    const w = Math.max(1, Math.round(size.width * dpr * 0.5))
    const h = Math.max(1, Math.round(size.height * dpr * 0.5))
    target.setSize(w, h)
    material.uniforms.uNear.value = (camera as THREE.PerspectiveCamera).near
    material.uniforms.uFar.value = (camera as THREE.PerspectiveCamera).far
    material.uniforms.uIntensity.value = intensity
    material.uniforms.uSurfaceY.value = surfaceY
    ;(material.uniforms.uColor.value as THREE.Color).set(color)
  }, [gl, size.width, size.height, camera, target, material, intensity, color, surfaceY])

  useEffect(
    () => () => {
      target.dispose()
      target.depthTexture?.dispose()
      material.dispose()
      depthMaterial.dispose()
      geometry.dispose()
    },
    [target, material, depthMaterial, geometry],
  )

  const lightDir = useMemo(
    () => new THREE.Vector3(direction[0], direction[1], direction[2]).normalize(),
    [direction],
  )

  useFrame((_, delta) => {
    if (!enabled) return
    const mesh = meshRef.current
    if (!mesh) return

    // 相机在水面之上时整条效果不参与渲染：屏幕空间光柱是「水下」的现象，
    // 从水面上方往下看会变成围绕水面的一片放射条纹。
    const belowSurface = camera.position.y < material.uniforms.uSurfaceY.value - 0.4
    mesh.visible = belowSurface
    if (!belowSurface) return

    material.uniforms.uTime.value += Math.min(delta, 0.05)
    ;(material.uniforms.uInvProjection.value as THREE.Matrix4)
      .copy((camera as THREE.PerspectiveCamera).projectionMatrixInverse)
    ;(material.uniforms.uCameraMatrixWorld.value as THREE.Matrix4).copy(camera.matrixWorld)

    // 光源方向 → 屏幕坐标（取很远的一点，保证落在视锥内或按方向裁剪）
    const sunWorld = lightDir.clone().multiplyScalar(1000).add(camera.position)
    const sunNdc = sunWorld.project(camera)
    const clampUv = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
    material.uniforms.uSunUv.value.set(
      clampUv(sunNdc.x * 0.5 + 0.5, -0.15, 1.15),
      clampUv(sunNdc.y * 0.5 + 0.5, -0.15, 1.15),
    )

    // 深度 pass：隐藏自身，临时替换材质，渲染到半分辨率 RT，再还原状态
    mesh.visible = false
    const previousTarget = gl.getRenderTarget()
    const previousOverride = scene.overrideMaterial
    const previousBackground = scene.background

    scene.overrideMaterial = depthMaterial
    scene.background = null
    gl.setRenderTarget(target)
    gl.clear()
    gl.render(scene, camera)
    gl.setRenderTarget(previousTarget)

    scene.overrideMaterial = previousOverride
    scene.background = previousBackground
    mesh.visible = true
  })

  if (!enabled) return null

  return (
    <mesh
      ref={meshRef}
      geometry={geometry}
      material={material}
      frustumCulled={false}
      renderOrder={20}
    />
  )
}
