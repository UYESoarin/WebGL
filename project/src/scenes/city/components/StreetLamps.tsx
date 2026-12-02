import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { createLampPositions } from '../roadPlan'

interface StreetLampsProps {
  active: boolean
  neonIntensity: number
  quality: 'low' | 'medium' | 'high'
}

/**
 * 路灯：沿道路一侧等距布置（灯头朝道路内侧）。
 *
 * 之前整条街只有楼体自发光，路面缺「光源落点」，看起来像发光贴纸；
 * 路灯的灯头是本场景唯一的暖色点光，长度 6.5、间距按道路总长均分。
 */
export default function StreetLamps({ active, neonIntensity, quality }: StreetLampsProps) {
  const count = quality === 'low' ? 4 : 7
  const lamps = useMemo(() => createLampPositions(count), [count])

  const poleRef = useRef<THREE.InstancedMesh>(null)
  const headRef = useRef<THREE.InstancedMesh>(null)
  const dummy = useMemo(() => new THREE.Object3D(), [])

  const poleGeo = useMemo(() => new THREE.CylinderGeometry(0.07, 0.1, 6.4, 6), [])
  const headGeo = useMemo(() => new THREE.SphereGeometry(0.26, 10, 8), [])
  const poleMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#1b2430', roughness: 0.55, metalness: 0.5 }),
    [],
  )
  const headMat = useMemo(
    () => new THREE.MeshBasicMaterial({ color: '#ffd09a', toneMapped: false }),
    [],
  )

  useEffect(() => {
    const pole = poleRef.current
    const head = headRef.current
    if (!pole || !head) return
    lamps.forEach((lamp, i) => {
      dummy.position.set(lamp.x, 3.2, lamp.z)
      dummy.rotation.set(0, 0, 0)
      dummy.updateMatrix()
      pole.setMatrixAt(i, dummy.matrix)

      dummy.position.set(lamp.x, 6.35, lamp.z)
      dummy.updateMatrix()
      head.setMatrixAt(i, dummy.matrix)
    })
    pole.instanceMatrix.needsUpdate = true
    head.instanceMatrix.needsUpdate = true
    pole.count = lamps.length
    head.count = lamps.length
  }, [lamps, dummy])

  useFrame(() => {
    if (!active || !headMat) return
    headMat.color.setRGB(1, 0.78 + neonIntensity * 0.04, 0.55)
  })

  useEffect(
    () => () => {
      poleGeo.dispose()
      headGeo.dispose()
      poleMat.dispose()
      headMat.dispose()
    },
    [poleGeo, headGeo, poleMat, headMat],
  )

  return (
    <group>
      <instancedMesh ref={poleRef} args={[poleGeo, poleMat, lamps.length]} castShadow frustumCulled={false} />
      <instancedMesh ref={headRef} args={[headGeo, headMat, lamps.length]} frustumCulled={false} />
      {/* 每盏灯一个小小的暖色点光：数量多会拖性能，所以只有主路灯本体发光 + 两盏点光代光晕 */}
      <pointLight
        position={[lamps[0]?.x ?? 0, 6.0, lamps[0]?.z ?? 0]}
        intensity={9 + neonIntensity * 6}
        distance={18}
        decay={2}
        color="#ffc98a"
      />
      <pointLight
        position={[lamps[lamps.length - 1]?.x ?? 0, 6.0, lamps[lamps.length - 1]?.z ?? 0]}
        intensity={8 + neonIntensity * 5}
        distance={16}
        decay={2}
        color="#ffc98a"
      />
    </group>
  )
}
