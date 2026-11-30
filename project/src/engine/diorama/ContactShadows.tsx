import { useEffect, useMemo } from 'react'
import * as THREE from 'three'

export interface ContactSpot {
  /** 展台坐标（作者尺度）中的中心位置 */
  x: number
  z: number
  /** 半径（作者尺度），决定软阴影铺开的范围 */
  radius: number
  /** 0–1，压暗强度；与真实阴影叠加时不要太大 */
  strength?: number
  /** 该圆片所在高度（默认取组件级 height）；地形起伏时按物体脚下高度单独给 */
  y?: number
}

interface ContactShadowsProps {
  spots: readonly ContactSpot[]
  /** 离地高度（避免与地面共面 z-fighting） */
  height?: number
}

const VERTEX = /* glsl */ `
  attribute float aStrength;
  varying vec2 vQuad;
  varying float vStrength;

  void main() {
    vQuad = position.xy;
    vStrength = aStrength;
    vec4 world = instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * modelViewMatrix * world;
  }
`

const FRAGMENT = /* glsl */ `
  varying vec2 vQuad;
  varying float vStrength;

  void main() {
    // 径向软衰减：中心最暗，边缘平滑到 0；指数越高边缘越「实」
    float r = length(vQuad) * 2.0;
    float falloff = pow(clamp(1.0 - r, 0.0, 1.0), 2.2);
    float alpha = falloff * vStrength;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(0.0, 0.0, 0.0, alpha);
  }
`

/**
 * 接触阴影（contact shadow）圆片。
 *
 * 为什么需要它：方向光阴影只在「直射光被挡住」的地方出现，
 * 而物体与地面真正贴合的窄缝属于环境光遮蔽（AO）范畴——真实阴影贴图
 * 因为分辨率和 bias 的限制往往做不出来，于是物体看起来像「浮」在地面上。
 * 这里用一张贴在物体脚下的软黑圆片把「贴合感」补回来，成本是 1 个 draw call。
 *
 * 实现要点：
 *   - 单个 InstancedMesh：所有圆片共用 1×1 平面几何，靠实例矩阵做缩放与平移；
 *   - 每个实例一条 `aStrength` 实例属性，避免为不同强度拆多个材质；
 *   - 材质是「输出黑色 + alpha 衰减」的透明面，`depthWrite: false` 防止写入深度；
 *   - `polygonOffset` 把面稍微压向相机，避免与地面共面闪烁。
 */
export default function ContactShadows({ spots, height = 0.02 }: ContactShadowsProps) {
  const mesh = useMemo(() => {
    const geometry = new THREE.PlaneGeometry(1, 1)
    geometry.rotateX(-Math.PI / 2)

    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      toneMapped: false,
    })

    const instanced = new THREE.InstancedMesh(geometry, material, Math.max(spots.length, 1))
    instanced.count = spots.length
    instanced.frustumCulled = false
    instanced.renderOrder = 1

    const strength = new Float32Array(Math.max(spots.length, 1))
    const dummy = new THREE.Object3D()

    spots.forEach((spot, i) => {
      dummy.position.set(spot.x, spot.y ?? height, spot.z)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.setScalar(spot.radius * 2)
      dummy.updateMatrix()
      instanced.setMatrixAt(i, dummy.matrix)
      strength[i] = spot.strength ?? 0.4
    })

    instanced.instanceMatrix.needsUpdate = true
    geometry.setAttribute('aStrength', new THREE.InstancedBufferAttribute(strength, 1))
    return instanced
  }, [spots, height])

  // 卸载时释放几何与材质（InstancedMesh 不会被 R3F 自动回收）
  useEffect(
    () => () => {
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
    },
    [mesh],
  )

  if (spots.length === 0) return null
  return <primitive object={mesh} />
}
