import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { CLOUDSEA_FRAGMENT, CLOUDSEA_VERTEX } from '../shaders/sky'

interface CloudSeaProps {
  /** 最底层云的高度（作者坐标，地面为 0） */
  baseHeight: number
  /** 层间距倍率：越大云层越「厚」，上下铺开的范围越大 */
  thickness: number
  /** 覆盖半径（作者坐标），建议等于地形半边长 */
  radius: number
  /** 0 = 无云，1 = 厚云海 */
  amount: number
  color: string
  shadowColor: string
  sunDir: readonly [number, number, number]
}

interface LayerSpec {
  heightOffset: number
  scale: number
  speed: number
  opacity: number
}

/**
 * 云海（instruction/03 §4 / B4）：**三层**水平面片叠出体积感。
 *
 * 单层片在斜视角下就是「一张纸」，所以这里三层各自：
 *   - 高度不同（按 thickness 拉开，山体从层间穿出）
 *   - 采样尺度不同（越上层越细，产生远近层次）
 *   - 流动速度不同（视差感）
 *   - 不透明度不同（下层实、上层薄）
 * 再配合同高度的 billboard 云团（`CloudPuffs`）与山体，才读得出「云在山腰」。
 */
const LAYERS: readonly LayerSpec[] = [
  { heightOffset: 0, scale: 1, speed: 1, opacity: 0.92 },
  { heightOffset: 2.3, scale: 1.55, speed: 0.72, opacity: 0.62 },
  { heightOffset: 4.4, scale: 2.3, speed: 0.5, opacity: 0.4 },
]

function CloudLayer({
  height,
  radius,
  amount,
  color,
  shadowColor,
  sunDir,
  spec,
}: CloudSeaProps & { height: number; spec: LayerSpec }) {
  const timeRef = useRef(0)
  const size = radius * 2.1

  const uniforms = useMemo(
    () => ({
      uColor: { value: new THREE.Color(color) },
      uShadowColor: { value: new THREE.Color(shadowColor) },
      uSunDir: { value: new THREE.Vector3(...sunDir).normalize() },
      uTime: { value: 0 },
      uAmount: { value: amount },
      uRadius: { value: radius },
      uScale: { value: spec.scale },
      uSpeed: { value: spec.speed },
      uOpacity: { value: spec.opacity },
    }),
    [color, shadowColor, sunDir, radius, spec],
  )

  uniforms.uAmount.value = amount

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader: CLOUDSEA_VERTEX,
        fragmentShader: CLOUDSEA_FRAGMENT,
        transparent: true,
        depthWrite: false,
        // 云海是一层「俯视才合理」的面：从下方看到的是背面，
        // 会变成一条横贯画面的灰带（相机被推到云层下方时尤其明显）。
        side: THREE.FrontSide,
        fog: false,
      }),
    [uniforms],
  )

  const meshRef = useRef<THREE.Mesh>(null)
  const camera = useThree((state) => state.camera)

  useFrame((_, delta) => {
    timeRef.current += Math.min(delta, 0.1)
    uniforms.uTime.value = timeRef.current
    // 相机沉到云层以下时直接隐藏这一层：云层是从上方俯视的景观，
    // 从背面看只会是一条没有意义的灰带。
    if (meshRef.current) meshRef.current.visible = camera.position.y > height + 0.6
  })

  const geometry = useMemo(() => new THREE.PlaneGeometry(size, size), [size])

  return (
    <mesh
      ref={meshRef}
      geometry={geometry}
      material={material}
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, height, 0]}
      renderOrder={4}
    />
  )
}

export default function CloudSea(props: CloudSeaProps) {
  const { baseHeight, thickness } = props
  return (
    <group>
      {LAYERS.map((spec, i) => (
        <CloudLayer
          key={i}
          {...props}
          height={baseHeight + spec.heightOffset * thickness}
          spec={spec}
        />
      ))}
    </group>
  )
}
