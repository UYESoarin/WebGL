import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { CityBuilding, RoofKind } from '../layout'

/**
 * 建筑组件库（V2-C1）：把「底座 / 楼身 / 屋顶」三件套拆开做。
 *
 * 楼身与窗户在 `Buildings.tsx`（5 类形态 + 立面补丁），本文件只补另外两件，
 * 因为「一栋楼看起来是不是建筑」主要靠这两件事：
 *   1. **底座**：贴地那一段向外出挑、材质更重的石质台基 —— 没有它，楼像插在地上的方块；
 *   2. **屋顶构件**：女儿墙 / 冠环 / 天线 / 设备箱 —— 没有它，楼顶一刀切，天际线是平的。
 *
 * 同一族（landmark / corporate / residential / industrial）共享同一套构件比例，
 * 所以并排放在一起时风格是协调的；不同族靠高度与构件区分。
 *
 * 全部实例化：底座 / 女儿墙 / 冠环 / 天线 / 设备箱 各 1 个 InstancedMesh，
 * 整批建筑只多 5 个 draw call。
 */

interface BuildingKitProps {
  buildings: CityBuilding[]
  neonIntensity: number
}

interface KitItem {
  x: number
  z: number
  w: number
  d: number
  h: number
  baseH: number
  roof: RoofKind
  warm: number
  family: CityBuilding['family']
}

const CROWN_COOL = new THREE.Color('#5fd8ff')
const CROWN_WARM = new THREE.Color('#ffb066')

export default function BuildingKit({ buildings, neonIntensity }: BuildingKitProps) {
  const plinthRef = useRef<THREE.InstancedMesh>(null)
  const parapetRef = useRef<THREE.InstancedMesh>(null)
  const crownRef = useRef<THREE.InstancedMesh>(null)
  const antennaRef = useRef<THREE.InstancedMesh>(null)
  const unitRef = useRef<THREE.InstancedMesh>(null)

  const items = useMemo<KitItem[]>(
    () =>
      buildings.map((b) => ({
        x: b.x,
        z: b.z,
        w: b.width,
        d: b.depth,
        h: b.height,
        baseH: b.baseHeight,
        roof: b.roof,
        warm: b.warm,
        family: b.family,
      })),
    [buildings],
  )

  const crowns = useMemo(() => items.filter((b) => b.roof === 'crown'), [items])
  const antennas = useMemo(
    () => items.filter((b) => b.roof === 'crown' || b.family === 'corporate' && b.h > 26),
    [items],
  )
  const units = useMemo(
    () => items.filter((b) => b.roof === 'flat' || b.family === 'residential'),
    [items],
  )

  useEffect(() => {
    const dummy = new THREE.Object3D()

    const plinth = plinthRef.current
    if (plinth) {
      items.forEach((b, i) => {
        // 底座略向外出挑，高度 0.8–1.8，顶面比楼身低一点（读作台基而不是腰线）
        dummy.position.set(b.x, b.baseH * 0.5 - 0.05, b.z)
        dummy.rotation.set(0, 0, 0)
        dummy.scale.set(b.w + 1.1, b.baseH, b.d + 1.1)
        dummy.updateMatrix()
        plinth.setMatrixAt(i, dummy.matrix)
      })
      plinth.count = items.length
      plinth.instanceMatrix.needsUpdate = true
    }

    const parapet = parapetRef.current
    if (parapet) {
      items.forEach((b, i) => {
        // 女儿墙：楼顶一圈薄墙，高 0.5，比楼身宽 0.35
        dummy.position.set(b.x, b.h - 0.28, b.z)
        dummy.scale.set(b.w + 0.35, 0.5, b.d + 0.35)
        dummy.updateMatrix()
        parapet.setMatrixAt(i, dummy.matrix)
      })
      parapet.count = items.length
      parapet.instanceMatrix.needsUpdate = true
    }

    const crown = crownRef.current
    if (crown) {
      crowns.forEach((b, i) => {
        dummy.position.set(b.x, b.h + 0.12, b.z)
        dummy.scale.set(b.w + 0.5, 0.22, b.d + 0.5)
        dummy.updateMatrix()
        crown.setMatrixAt(i, dummy.matrix)
        crown.setColorAt(i, b.warm > 0.5 ? CROWN_WARM : CROWN_COOL)
      })
      crown.count = crowns.length
      crown.instanceMatrix.needsUpdate = true
      if (crown.instanceColor) crown.instanceColor.needsUpdate = true
    }

    const antenna = antennaRef.current
    if (antenna) {
      antennas.forEach((b, i) => {
        const hh = 2.4 + b.h * 0.06
        dummy.position.set(b.x, b.h + hh * 0.5, b.z)
        dummy.scale.set(1, hh, 1)
        dummy.updateMatrix()
        antenna.setMatrixAt(i, dummy.matrix)
      })
      antenna.count = antennas.length
      antenna.instanceMatrix.needsUpdate = true
    }

    const unit = unitRef.current
    if (unit) {
      units.forEach((b, i) => {
        // 屋顶设备箱：两台，靠一角，高度 1.1–1.8
        const uh = 1.1 + (b.w % 0.7)
        dummy.position.set(b.x + b.w * 0.22, b.h + uh * 0.5 - 0.1, b.z - b.d * 0.2)
        dummy.scale.set(Math.max(1.2, b.w * 0.26), uh, Math.max(1.2, b.d * 0.24))
        dummy.updateMatrix()
        unit.setMatrixAt(i, dummy.matrix)
      })
      unit.count = units.length
      unit.instanceMatrix.needsUpdate = true
    }
  }, [items, crowns, antennas, units])

  return (
    <group>
      {/* 底座：石质台基，粗糙、偏冷灰 */}
      <instancedMesh
        ref={plinthRef}
        args={[undefined, undefined, Math.max(1, items.length)]}
        frustumCulled={false}
        receiveShadow
        castShadow
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#2a3038" roughness={0.86} metalness={0.08} />
      </instancedMesh>

      {/* 女儿墙：与楼身同色系但更亮一点，形成顶部的「收边」 */}
      <instancedMesh
        ref={parapetRef}
        args={[undefined, undefined, Math.max(1, items.length)]}
        frustumCulled={false}
        castShadow
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#39424e" roughness={0.8} metalness={0.12} />
      </instancedMesh>

      {/* 冠环：加色薄板，靠 Bloom 变成地标的识别特征 */}
      <instancedMesh
        ref={crownRef}
        args={[undefined, undefined, Math.max(1, crowns.length)]}
        frustumCulled={false}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial
          toneMapped={false}
          transparent
          // 冠环亮度跟着霓虹强度走：夜景参数调低时，冠环不该还是刺眼的一条白
          opacity={Math.min(0.95, 0.45 + neonIntensity * 0.35)}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </instancedMesh>

      {/* 天线：极细的圆柱，负责把天际线往上「拉」一点 */}
      <instancedMesh
        ref={antennaRef}
        args={[undefined, undefined, Math.max(1, antennas.length)]}
        frustumCulled={false}
      >
        <cylinderGeometry args={[0.06, 0.09, 1, 5, 1]} />
        <meshStandardMaterial color="#6b7480" roughness={0.5} metalness={0.5} />
      </instancedMesh>

      {/* 屋顶设备箱 */}
      <instancedMesh
        ref={unitRef}
        args={[undefined, undefined, Math.max(1, units.length)]}
        frustumCulled={false}
        castShadow
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#2f363f" roughness={0.9} metalness={0.1} />
      </instancedMesh>
    </group>
  )
}
