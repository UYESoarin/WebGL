import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { TERRAIN_SIZE } from '../terrain'
import { CLOUD_FRAGMENT, CLOUD_VERTEX, createCloudUniforms } from '../clouds/volumetricClouds'

interface VolumetricCloudsProps {
  /** 云底离地高度（作者尺度） */
  baseHeight: number
  /** 云层厚度（作者尺度） */
  thickness: number
  /** 密度倍率 0–1 */
  amount: number
  sunDir: readonly [number, number, number]
  sunColor: string
  skyColor: string
  shadowColor: string
  quality: 'low' | 'medium' | 'high'
}

/**
 * 有限包围盒的体积云。
 *
 * 与 billboard 版（CloudVolumes）的区别：这里是**真的按体积累积**——
 * 每条视线在云层 slab 内步进，逐点采样 3D 噪声密度、朝太阳再 march 一次求自阴影，
 * 所以有「厚云暗芯、薄处透光、云顶受光发亮」的关系，也不会随相机旋转而穿帮。
 *
 * 场景里只放一个 Box（back side）+ 解析求交，箱子之外 discard，
 * 因此云永远不会超出展台，也不需要任何 3D 纹理。
 */
export default function VolumetricClouds({
  baseHeight,
  thickness,
  amount,
  sunDir,
  sunColor,
  skyColor,
  shadowColor,
  quality,
}: VolumetricCloudsProps) {
  const { camera } = useThree()
  const meshRef = useRef<THREE.Mesh>(null)
  const invMatrix = useMemo(() => new THREE.Matrix4(), [])
  const uniforms = useMemo(() => createCloudUniforms(), [])

  // 云层 slab：横向限定在切片内（留 6% 边），竖向从 baseHeight 起、厚 thickness
  const { boxMin, boxMax, geometry } = useMemo(() => {
    const halfSpan = (TERRAIN_SIZE / 2) * 0.94
    const min = new THREE.Vector3(-halfSpan, baseHeight, -halfSpan)
    const max = new THREE.Vector3(halfSpan, baseHeight + Math.max(6, thickness * 60), halfSpan)
    const size = new THREE.Vector3().subVectors(max, min)
    const center = new THREE.Vector3().addVectors(min, max).multiplyScalar(0.5)
    const geo = new THREE.BoxGeometry(size.x, size.y, size.z)
    geo.translate(center.x, center.y, center.z)
    return { boxMin: min, boxMax: max, geometry: geo }
  }, [baseHeight, thickness])

  const material = useMemo(() => {
    const mat = new THREE.ShaderMaterial({
      vertexShader: CLOUD_VERTEX,
      fragmentShader: CLOUD_FRAGMENT,
      uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      fog: false,
      toneMapped: true,
    })
    mat.customProgramCacheKey = () => 'view-nature-clouds-v1'
    return mat
  }, [uniforms])

  useEffect(() => {
    uniforms.uBoxMin.value.copy(boxMin)
    uniforms.uBoxMax.value.copy(boxMax)
    uniforms.uDensity.value = 1.1 + amount * 1.6
    uniforms.uSunDir.value.set(sunDir[0], sunDir[1], sunDir[2]).normalize()
    uniforms.uSunColor.value.set(sunColor)
    uniforms.uSkyColor.value.set(skyColor)
    uniforms.uShadowColor.value.set(shadowColor)
    uniforms.uSteps.value = quality === 'low' ? 28 : quality === 'medium' ? 44 : 64
  }, [uniforms, boxMin, boxMax, amount, sunDir, sunColor, skyColor, shadowColor, quality])

  const elapsed = useRef(0)
  useFrame((_, delta) => {
    elapsed.current += Math.min(delta, 1 / 20)
    uniforms.uTime.value = elapsed.current
    // 相机位置换算到网格本地坐标（场景 group 有 0.407 的缩放）
    if (meshRef.current) {
      invMatrix.copy(meshRef.current.matrixWorld).invert()
      uniforms.uCameraPos.value.copy(camera.position).applyMatrix4(invMatrix)
    }
  })

  return (
    <mesh ref={meshRef} geometry={geometry} material={material} renderOrder={2} frustumCulled={false} />
  )
}
