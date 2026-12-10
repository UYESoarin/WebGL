import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { NOISE_GLSL } from '../../../engine/shaders/noise'

interface LightShaftsProps {
  active: boolean
  /** 光束整体强度 0–2 */
  intensity: number
  /** 水面高度（**世界坐标**，已乘过展台缩放 k）：光束到水面就截止 */
  surfaceY: number
}

/** 光束摆位：[x, z, 绕 Y 旋转, 绕 Z 倾斜, 宽度缩放] */
// V1-U：方案 §4.1 要求「从 7 片缩减到 2–3 根可读的主光柱」——
// 多束小光柱会和焦散一起抢焦点，少数几根粗光柱才有「一束光打进水里」的方向感。
const SHAFTS: readonly [number, number, number, number, number][] = [
  [-6, -8, 0.22, 0.3, 1.15],
  [1.5, -2, -0.1, 0.26, 0.9],
  [8, -12, -0.34, 0.3, 0.75],
]

const VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
varying float vWorldY;
varying vec3 vWorld;
void main() {
  vUv = uv;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vWorldY = world.y;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
uniform vec3 uColor;
uniform float uSurfaceY;
uniform vec3 uCameraPosition;
varying vec2 vUv;
varying float vWorldY;
varying vec3 vWorld;

${NOISE_GLSL}

void main() {
  // 横向软边：中心最亮，向两侧 smoothstep 衰减
  float edge = 1.0 - abs(vUv.x - 0.5) * 2.0;
  float soft = pow(clamp(edge, 0.0, 1.0), 2.4);

  // 纵向衰减：靠近水面(uv.y 大)更亮，越深越淡；
  // 再叠一条「到底部散开」的衰减，避免光柱在沙面上留下一道硬边。
  float vfade = smoothstep(0.0, 0.92, vUv.y);
  vfade *= smoothstep(-0.02, 0.16, vUv.y);

  // 柱体内部不是一块均匀的玻璃：用世界坐标采样噪声得到「一缕缕」的亮丝，
  // 这是把平面片看成体积光的关键——光柱里该有明暗相间的流。
  float rib = view_noise(vec2(vWorld.x * 0.55 + vWorld.z * 0.35, vWorld.y * 0.16 - uTime * 0.055));
  float rib2 = view_noise(vec2(vWorld.z * 0.9 - vWorld.x * 0.4, vWorld.y * 0.3 - uTime * 0.09));
  float filaments = smoothstep(0.38, 0.86, rib * 0.65 + rib2 * 0.35);

  // 缓慢的明暗呼吸：模拟水面波动造成的光束抖动
  float shimmer = 0.55 + 0.45 * view_noise(vec2(vUv.x * 5.0, vUv.y * 1.4 - uTime * 0.08));

  // 视线越接近「顺着光柱看」，亮度越集中（体积散射在视线方向上的累积更长）
  vec3 viewDir = normalize(vWorld - uCameraPosition);
  float along = 1.0 - abs(dot(viewDir, normalize(vec3(0.0, 1.0, 0.0))));
  float volume = mix(0.55, 1.25, smoothstep(0.2, 0.95, along));

  // 水面以上不出现光束：截止带收窄到 1 个单位，避免「光柱穿出水面」
  float aboveWater = smoothstep(uSurfaceY + 0.4, uSurfaceY - 1.0, vWorldY);
  // 相机在水面之上时也完全隐藏：这些是「竖直立在水里的半透明片」，
  // 俯视时会看成一圈放射状条纹（用户截图里的扇形）。水下体积光本就不该从水面上看到。
  float cameraUnderwater = smoothstep(uSurfaceY + 0.6, uSurfaceY - 0.6, cameraPosition.y);

  float alpha = soft * vfade * shimmer * volume * aboveWater
    * (0.10 + filaments * 0.34) * uIntensity;
  gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.45) * cameraUnderwater);
}
`

/**
 * 丁达尔光束（体积光近似，instruction/02 §3）：用倾斜的半透明平面代替体积积分。
 * 相机的环绕视角下会看到平面「薄片感」——这是该近似的已知代价，
 * 深化方案见 docs/ARCHITECTURE.md 第 8 节的屏幕空间体积光。
 */
export default function LightShafts({ active, intensity, surfaceY }: LightShaftsProps) {
  const geometry = useMemo(() => new THREE.PlaneGeometry(6, 30), [])

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: intensity },
          uColor: { value: new THREE.Color('#c9f0ff') },
          // 必须显式给 uSurfaceY：GLSL uniform 未赋值时是 0，
          // 会让上面的 aboveWater 恒为 0，整束光直接消失（曾真实发生过）
          uSurfaceY: { value: surfaceY },
          uCameraPosition: { value: new THREE.Vector3() },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    // 初始值取自 props；变化由 effect 写入
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  useEffect(() => {
    material.uniforms.uIntensity.value = intensity
  }, [material, intensity])

  useEffect(() => {
    material.uniforms.uSurfaceY.value = surfaceY
  }, [material, surfaceY])

  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material],
  )

  useFrame(({ camera }, delta) => {
    if (!active) return
    material.uniforms.uTime.value += delta
    // 体积项的视角依赖：相机位置随环绕视角变化，需每帧写入
    ;(material.uniforms.uCameraPosition.value as THREE.Vector3).copy(camera.position)
  })

  return (
    <group>
      {SHAFTS.map(([x, z, rotY, rotZ, width], i) => (
        <mesh
          key={i}
          geometry={geometry}
          material={material}
          position={[x, 11, z]}
          rotation={[0, rotY, rotZ]}
          scale={[width, 1, 1]}
          renderOrder={6}
        />
      ))}
    </group>
  )
}
