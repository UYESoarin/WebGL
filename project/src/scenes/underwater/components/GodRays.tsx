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

  // 由「窗口深度」还原到相机距离（正值）：viewZ = near*far / ((far-near)*d - far)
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

    for (int i = 0; i < MARCH_STEPS; i++) {
      float t = (float(i) + 0.5) / float(MARCH_STEPS);
      // 朝光源方向采样（只走 88%，避免光源点本身的深度噪音）
      vec2 p = mix(uv, uSunUv, t * 0.88);
      float dp = viewDistance(p);
      // dp 明显大于 d0 说明该采样点更远（没被前景挡住）
      float visible = smoothstep(0.0, 2.5, dp - d0);
      accum += visible * weight;
      totalWeight += weight;
      weight *= 0.945;
    }

    accum /= max(totalWeight, 0.0001);

    // 屏幕空间条带状抖动：避免整片均匀雾，让光束像「有缝隙的光柱」
    float streak = 0.55 + 0.45 * smoothstep(0.2, 0.8, 0.5 + 0.5 * sin((uv.x * 26.0 + uv.y * 9.0) + uTime * 0.35));
    // 距光源越远越弱。注意不能让它归零：水下视角常常「太阳在画面之外」，
    // 那样整屏都是 0，看起来就像特效没开（high/low 没区别的真因之一）。
    // 所以保留 0.30 的下限，再由平方项给出方向感。
    float radial = 1.0 - clamp(length(uv - uSunUv) / 1.15, 0.0, 1.0);
    radial = mix(0.30, 1.0, radial * radial);

    float intensity = accum * streak * radial * uIntensity;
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
  /** 颜色 */
  color?: string
}

export default function GodRays({
  enabled = false,
  direction = [9, 20, 7],
  intensity = 0.55,
  steps = 24,
  color = '#bfe9ff',
}: GodRaysProps) {
  const { gl, scene, camera, size } = useThree()
  const meshRef = useRef<THREE.Mesh>(null)

  // 半分辨率深度缓冲：光束是低频信号，不需要全分辨率
  const target = useMemo(() => {
    const rt = new THREE.WebGLRenderTarget(1, 1)
    rt.depthTexture = new THREE.DepthTexture(1, 1)
    rt.depthTexture.type = THREE.UnsignedIntType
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
    ;(material.uniforms.uColor.value as THREE.Color).set(color)
  }, [gl, size.width, size.height, camera, target, material, intensity, color])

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

    material.uniforms.uTime.value += Math.min(delta, 0.05)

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
