import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { AVENUE_HALF, AVENUE_LENGTH, SIDEWALK_WIDTH, type CityPlaza } from '../layout'

interface SidewalksProps {
  plaza: CityPlaza
  /** 霓虹强度：路缘灯带与广场地砖的自发光跟着它走 */
  neonIntensity: number
}

/**
 * 街道层（R2-C4）：主车道两侧的路缘带 + 主塔前的广场。
 *
 * 之前城市只有「一块地面 + 一条主干道」，楼是直接插在地上的——
 * 缺少人行道/路缘/广场这层「城市尺度」的过渡，近看就像一圈盒子摆在地板上。
 * 这里补三样东西，都刻意做得很薄（0.2–0.35 高），只为了在斜视时
 * 让地面有「一层层退进去」的进深，而不是真的做建筑级的街道。
 *
 * 材质统一用粗糙的标准材质 + 极弱自发光：
 *   - 路缘带：混凝土灰，比地面亮一点，才能在雨夜里被霓虹照出来；
 *   - 广场：稍深的石材色，叠一张程序化地砖网格（CanvasTexture），
 *     网格线在近景可读、远景自然糊掉。
 */
export default function Sidewalks({ plaza, neonIntensity }: SidewalksProps) {
  const tileTexture = useMemo(() => {
    const size = 256
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.fillStyle = '#2b323c'
    ctx.fillRect(0, 0, size, size)
    // 2×2 块石材，砖缝压暗、块面轻微色差
    const cell = size / 2
    for (let i = 0; i < 2; i += 1) {
      for (let j = 0; j < 2; j += 1) {
        const shade = 0.94 + ((i * 7 + j * 13) % 5) * 0.02
        ctx.fillStyle = `rgb(${Math.round(43 * shade)}, ${Math.round(50 * shade)}, ${Math.round(60 * shade)})`
        ctx.fillRect(i * cell + 2, j * cell + 2, cell - 4, cell - 4)
      }
    }
    ctx.strokeStyle = 'rgba(18, 22, 28, 0.9)'
    ctx.lineWidth = 3
    ctx.strokeRect(1, 1, size - 2, size - 2)
    ctx.beginPath()
    ctx.moveTo(cell, 0)
    ctx.lineTo(cell, size)
    ctx.moveTo(0, cell)
    ctx.lineTo(size, cell)
    ctx.stroke()

    const tex = new THREE.CanvasTexture(canvas)
    tex.wrapS = THREE.RepeatWrapping
    tex.wrapT = THREE.RepeatWrapping
    tex.colorSpace = THREE.SRGBColorSpace
    tex.repeat.set(9, 6)
    tex.anisotropy = 4
    return tex
  }, [])

  const curbMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#3a4450',
        roughness: 0.82,
        metalness: 0.04,
        emissive: new THREE.Color('#1b2a3a'),
        emissiveIntensity: 0.25,
      }),
    [],
  )

  const plazaMaterial = useMemo(() => {
    const material = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: tileTexture ?? null,
      roughness: 0.74,
      metalness: 0.06,
      emissive: new THREE.Color('#16202c'),
      emissiveIntensity: 0.3,
    })
    return material
  }, [tileTexture])

  const curbGeometry = useMemo(
    () => new THREE.BoxGeometry(SIDEWALK_WIDTH, 0.28, AVENUE_LENGTH),
    [],
  )
  const plazaGeometry = useMemo(
    () => new THREE.BoxGeometry(plaza.halfX * 2, 0.2, plaza.halfZ * 2),
    [plaza.halfX, plaza.halfZ],
  )

  // 霓虹强度联动：夜里的路缘与广场被霓虹灯映亮一点，但保持克制
  useEffect(() => {
    curbMaterial.emissiveIntensity = 0.18 + neonIntensity * 0.18
    plazaMaterial.emissiveIntensity = 0.2 + neonIntensity * 0.16
  }, [neonIntensity, curbMaterial, plazaMaterial])

  useEffect(
    () => () => {
      curbGeometry.dispose()
      plazaGeometry.dispose()
      curbMaterial.dispose()
      plazaMaterial.dispose()
      tileTexture?.dispose()
    },
    [curbGeometry, plazaGeometry, curbMaterial, plazaMaterial, tileTexture],
  )

  const curbX = AVENUE_HALF + SIDEWALK_WIDTH / 2

  return (
    <group>
      <mesh geometry={curbGeometry} material={curbMaterial} position={[-curbX, 0.14, 0]} receiveShadow />
      <mesh geometry={curbGeometry} material={curbMaterial} position={[curbX, 0.14, 0]} receiveShadow />
      <mesh
        geometry={plazaGeometry}
        material={plazaMaterial}
        position={[plaza.x, 0.12, plaza.z]}
        receiveShadow
      />
    </group>
  )
}
