import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { CityBuilding } from '../layout'

interface BuildingsProps {
  buildings: CityBuilding[]
  neonIntensity: number
}

interface BoxSpec {
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
  seed: number
  warm: number
  /** 1 = 玻璃幕墙，0 = 混凝土（R2-C2） */
  glass: number
  /** 夜间亮灯比例（R2-C1） */
  lit: number
  /** 窗户色温细分（0 冷白 1 暖白） */
  tone: number
  floors: number
}

/**
 * 城市建筑群（instruction/04 §1 / Sprint C1）。
 *
 * 形态库 5 类（都由实例化几何拼出来，不建独立 Mesh）：
 *   - slab    板楼：单个长方体
 *   - tower   塔楼：主体 + 顶部发光冠带 + 天线
 *   - setback 退台：下段主体 + 更细的上段
 *   - slant   斜顶：主体 + 四棱锥屋顶
 *   - cylinder 圆柱塔
 *
 * 窗户仍由片元补丁生成（分格 + 双哈希点亮 + 冷暖），但行数改为由「楼层数」决定，
 * 否则高楼会被拉成细长窗；顶/底面按对象法线屏蔽（此前修过的屋顶霓虹问题）。
 * 整片楼群 5 个 draw call（主体盒 / 圆柱 / 棱锥 / 冠带 / 屋顶设备）。
 */
export default function Buildings({ buildings, neonIntensity }: BuildingsProps) {
  const timeRef = useRef(0)
  const neonUniform = useMemo(() => ({ value: neonIntensity }), [])

  const boxes = useMemo<BoxSpec[]>(() => {
    const list: BoxSpec[] = []
    for (const b of buildings) {
      const base = {
        x: b.x,
        z: b.z,
        seed: b.seed,
        warm: b.warm,
        glass: b.style === 'glass' ? 1 : 0,
        lit: b.litRatio,
        tone: b.tone,
      }
      if (b.kind === 'setback') {
        const lowerH = b.height * 0.66
        list.push({ ...base, y: lowerH / 2, w: b.width, h: lowerH, d: b.depth, floors: Math.max(3, Math.round(lowerH / 3.2)) })
        const upperH = b.height * 0.34
        list.push({
          ...base,
          y: lowerH + upperH / 2,
          w: b.width * 0.62,
          h: upperH,
          d: b.depth * 0.62,
          floors: Math.max(2, Math.round(upperH / 3.2)),
        })
      } else if (b.kind === 'slant') {
        const bodyH = b.height * 0.8
        list.push({ ...base, y: bodyH / 2, w: b.width, h: bodyH, d: b.depth, floors: Math.max(3, Math.round(bodyH / 3.2)) })
      } else {
        list.push({ ...base, y: b.height / 2, w: b.width, h: b.height, d: b.depth, floors: Math.max(3, Math.round(b.height / 3.2)) })
      }
    }
    return list
  }, [buildings])

  const cylinders = useMemo(
    () =>
      buildings
        .filter((b) => b.kind === 'cylinder')
        .map((b) => ({ ...b, floors: Math.max(4, Math.round(b.height / 3.2)) })),
    [buildings],
  )

  const pyramids = useMemo(
    () =>
      buildings
        .filter((b) => b.kind === 'slant')
        .map((b) => ({
          x: b.x,
          y: b.height * 0.8 + b.height * 0.1,
          z: b.z,
          w: b.width * 0.72,
          h: b.height * 0.2,
          d: b.depth * 0.72,
        })),
    [buildings],
  )

  // 顶部灯带：不再用「一大块发光盖板」（俯视会变成整块亮片，非常假），
  // 改为沿屋顶檐口四条边的细灯带（建筑泛光 cove lighting 的做法）——
  // 俯视只看到一圈细亮线，平视时是楼顶轮廓的高光，接近真实城市夜景。
  const crowns = useMemo(() => {
    const strips: { x: number; y: number; z: number; w: number; h: number; d: number; warm: number }[] = []
    for (const b of buildings) {
      if (b.kind !== 'tower' && b.kind !== 'setback' && b.kind !== 'cylinder') continue
      const w = b.kind === 'cylinder' ? b.width * 0.9 : b.width
      const d = b.kind === 'cylinder' ? b.depth * 0.9 : b.depth
      const y = b.height + 0.09
      const t = 0.16
      const edge = 0.12
      // 前后两条：沿 x 方向；左右两条：沿 z 方向；略微内缩，避免与楼体共面闪烁
      strips.push({ x: b.x, y, z: b.z + d * 0.5 - edge, w: w * 1.0, h: t, d: 0.1, warm: b.warm })
      strips.push({ x: b.x, y, z: b.z - d * 0.5 + edge, w: w * 1.0, h: t, d: 0.1, warm: b.warm })
      strips.push({ x: b.x + w * 0.5 - edge, y, z: b.z, w: 0.1, h: t, d: d * 1.0, warm: b.warm })
      strips.push({ x: b.x - w * 0.5 + edge, y, z: b.z, w: 0.1, h: t, d: d * 1.0, warm: b.warm })
    }
    return strips
  }, [buildings])

  const roofs = useMemo(
    () =>
      buildings
        .filter((b) => b.kind === 'tower' || b.kind === 'setback' || b.kind === 'slab')
        .map((b, i) => ({
          x: b.x + Math.sin(b.seed * 31.7) * b.width * 0.22,
          y: b.height + (b.kind === 'setback' ? 0 : 0) + 0.9,
          z: b.z + Math.cos(b.seed * 17.3) * b.depth * 0.22,
          s: 0.42 + (b.seed % 0.3) * 1.2,
          blink: i % 3,
        })),
    [buildings],
  )

  /** 主体：盒体 + 窗户补丁（柱体共用同一套 shader 代码） */
  const { boxMesh, cylinderMesh, pyramidMesh, crownMesh, roofMesh, roofMaterial } = useMemo(() => {
    const neon = neonUniform

    const facadePatch = (material: THREE.MeshStandardMaterial) => {
      material.onBeforeCompile = (shader) => {
        shader.uniforms.uNeonIntensity = neon
        shader.vertexShader =
          /* glsl */ `
attribute float aSeed;
attribute float aFloors;
attribute float aWarm;
attribute float aGlass;
attribute float aLit;
attribute float aTone;
varying float vSeed;
varying float vFloors;
varying float vWarm;
varying float vGlass;
varying float vLit;
varying float vTone;
varying vec2 vBuildingUv;
varying vec3 vFaceNormal;
` + shader.vertexShader.replace(
            '#include <begin_vertex>',
            /* glsl */ `#include <begin_vertex>
  vSeed = aSeed;
  vFloors = aFloors;
  vWarm = aWarm;
  vGlass = aGlass;
  vLit = aLit;
  vTone = aTone;
  vBuildingUv = uv;
  vFaceNormal = normal;`,
          )
        shader.fragmentShader =
          /* glsl */ `
uniform float uNeonIntensity;
varying float vSeed;
varying float vFloors;
varying float vWarm;
varying float vGlass;
varying float vLit;
varying float vTone;
varying vec2 vBuildingUv;
varying vec3 vFaceNormal;
` + shader.fragmentShader.replace(
            '#include <emissivemap_fragment>',
            /* glsl */ `#include <emissivemap_fragment>
  float glass = step(0.5, vGlass);
  // 玻璃幕墙窗格更细更密（整层玻璃带），混凝土窗洞更碎、留更多墙
  vec2 grid = mix(
    vec2(5.0 + floor(vSeed * 3.0), max(2.0, vFloors)),
    vec2(8.0 + floor(vSeed * 4.0), max(2.0, vFloors)),
    glass
  );
  vec2 uvScaled = vBuildingUv * grid;
  vec2 cell = fract(uvScaled);
  vec2 cellId = floor(uvScaled);
  float winX = mix(0.16, 0.06, glass);
  float winY = mix(0.20, 0.10, glass);
  float win = step(winX, cell.x) * step(cell.x, 1.0 - winX) * step(winY, cell.y) * step(cell.y, 1.0 - winY);
  win *= 1.0 - step(0.5, abs(vFaceNormal.y));
  // R2-C1：每栋楼自己的亮灯比例（0.25–0.55）。整栋全亮很假，真实夜景是零散亮着
  float ratio = clamp(vLit, 0.0, 0.9);
  float lit = step(1.0 - ratio, fract(sin(dot(cellId + vSeed * 61.7, vec2(12.9898, 78.233))) * 43758.5453));
  // R2-C1 节奏：不是每个亮窗都孤零零亮着——整层成组亮/暗更接近真实办公楼
  float floorIdx = floor(uvScaled.y);
  float floorBand = fract(sin((floorIdx + vSeed * 31.7) * 12.9898) * 43758.5453);
  lit *= mix(0.25, 1.0, step(0.42, floorBand));
  // R2-C1：色温冷白 → 中性 → 暖白连续插值
  vec3 cool = vec3(0.42, 0.86, 1.0);
  vec3 neutral = vec3(0.86, 0.92, 1.0);
  vec3 warm = vec3(1.0, 0.66, 0.32);
  vec3 winColor = vTone < 0.5
    ? mix(cool, neutral, vTone * 2.0)
    : mix(neutral, warm, (vTone - 0.5) * 2.0);
  // R2-C2：玻璃幕墙整面有一点冷色自发光，近似天光反射（无 envMap 的廉价替代）
  totalEmissiveRadiance += glass * (1.0 - step(0.5, abs(vFaceNormal.y))) * vec3(0.02, 0.045, 0.075) * uNeonIntensity;
  totalEmissiveRadiance += win * lit * winColor * uNeonIntensity * 1.05;
  // 底商灯带：临街 1–2 层整段微亮，形成「街道被灯照亮」的底噪
  float shop = (1.0 - step(0.10, vBuildingUv.y)) * (1.0 - step(0.5, abs(vFaceNormal.y)));
  totalEmissiveRadiance += shop * winColor * uNeonIntensity * 0.25;`,
          )
      }
      material.customProgramCacheKey = () => 'view-city-facade-v5'
      return material
    }

    const bodyMaterial = facadePatch(
      new THREE.MeshStandardMaterial({ color: '#161c28', roughness: 0.56, metalness: 0.42 }),
    )

    // ---- 盒体 ----
    const boxGeometry = new THREE.BoxGeometry(1, 1, 1)
    const boxInstanced = new THREE.InstancedMesh(boxGeometry, bodyMaterial, Math.max(1, boxes.length))
    boxInstanced.frustumCulled = false
    boxInstanced.castShadow = true
    boxInstanced.receiveShadow = true
    const seeds = new Float32Array(boxes.length)
    const floors = new Float32Array(boxes.length)
    const warms = new Float32Array(boxes.length)
    const glasses = new Float32Array(boxes.length)
    const lits = new Float32Array(boxes.length)
    const tones = new Float32Array(boxes.length)
    const dummy = new THREE.Object3D()
    const color = new THREE.Color()
    boxes.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.set(b.w, b.h, b.d)
      dummy.updateMatrix()
      boxInstanced.setMatrixAt(i, dummy.matrix)
      seeds[i] = b.seed
      floors[i] = b.floors
      warms[i] = b.warm
      glasses[i] = b.glass
      lits[i] = b.lit
      tones[i] = b.tone
      // 玻璃幕墙：冷色、更暗的底色；混凝土：偏暖灰
      if (b.glass > 0.5) {
        color.setHSL(0.58, 0.14, 0.07 + b.seed * 0.04)
      } else {
        color.setHSL(0.07, 0.06, 0.09 + b.seed * 0.05)
      }
      boxInstanced.setColorAt(i, color)
    })
    boxGeometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1))
    boxGeometry.setAttribute('aFloors', new THREE.InstancedBufferAttribute(floors, 1))
    boxGeometry.setAttribute('aWarm', new THREE.InstancedBufferAttribute(warms, 1))
    boxGeometry.setAttribute('aGlass', new THREE.InstancedBufferAttribute(glasses, 1))
    boxGeometry.setAttribute('aLit', new THREE.InstancedBufferAttribute(lits, 1))
    boxGeometry.setAttribute('aTone', new THREE.InstancedBufferAttribute(tones, 1))
    boxInstanced.instanceMatrix.needsUpdate = true
    if (boxInstanced.instanceColor) boxInstanced.instanceColor.needsUpdate = true
    boxInstanced.count = boxes.length

    // ---- 圆柱塔 ----
    const cylinderGeometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 18, 1)
    const cylinderMaterial = facadePatch(
      new THREE.MeshStandardMaterial({ color: '#141a26', roughness: 0.5, metalness: 0.5 }),
    )
    const cylinderInstanced = new THREE.InstancedMesh(
      cylinderGeometry,
      cylinderMaterial,
      Math.max(1, cylinders.length),
    )
    cylinderInstanced.frustumCulled = false
    cylinderInstanced.castShadow = true
    cylinderInstanced.receiveShadow = true
    const cSeeds = new Float32Array(cylinders.length)
    const cFloors = new Float32Array(cylinders.length)
    const cWarms = new Float32Array(cylinders.length)
    const cGlasses = new Float32Array(cylinders.length)
    const cLits = new Float32Array(cylinders.length)
    const cTones = new Float32Array(cylinders.length)
    cylinders.forEach((b, i) => {
      dummy.position.set(b.x, b.height / 2, b.z)
      dummy.rotation.set(0, b.seed * Math.PI, 0)
      dummy.scale.set(b.width, b.height, b.depth)
      dummy.updateMatrix()
      cylinderInstanced.setMatrixAt(i, dummy.matrix)
      cSeeds[i] = b.seed
      cFloors[i] = b.floors
      cWarms[i] = b.warm
      cGlasses[i] = b.style === 'glass' ? 1 : 0
      cLits[i] = b.litRatio
      cTones[i] = b.tone
    })
    cylinderGeometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(cSeeds, 1))
    cylinderGeometry.setAttribute('aFloors', new THREE.InstancedBufferAttribute(cFloors, 1))
    cylinderGeometry.setAttribute('aWarm', new THREE.InstancedBufferAttribute(cWarms, 1))
    cylinderGeometry.setAttribute('aGlass', new THREE.InstancedBufferAttribute(cGlasses, 1))
    cylinderGeometry.setAttribute('aLit', new THREE.InstancedBufferAttribute(cLits, 1))
    cylinderGeometry.setAttribute('aTone', new THREE.InstancedBufferAttribute(cTones, 1))
    cylinderInstanced.instanceMatrix.needsUpdate = true
    cylinderInstanced.count = cylinders.length

    // ---- 斜顶四棱锥（CylinderGeometry 上半径趋 0 = 锥体，4 段并旋转 45° 对齐方形）----
    const pyramidGeometry = new THREE.CylinderGeometry(0.02, 0.5, 1, 4, 1)
    pyramidGeometry.rotateY(Math.PI / 4)
    const pyramidMaterial = new THREE.MeshStandardMaterial({
      color: '#1b2230',
      roughness: 0.6,
      metalness: 0.35,
      flatShading: true,
    })
    const pyramidInstanced = new THREE.InstancedMesh(
      pyramidGeometry,
      pyramidMaterial,
      Math.max(1, pyramids.length),
    )
    pyramidInstanced.frustumCulled = false
    pyramidInstanced.castShadow = true
    pyramidInstanced.receiveShadow = true
    pyramids.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.set(p.w, p.h, p.d)
      dummy.updateMatrix()
      pyramidInstanced.setMatrixAt(i, dummy.matrix)
    })
    pyramidInstanced.instanceMatrix.needsUpdate = true
    pyramidInstanced.count = pyramids.length

    // ---- 顶部发光冠带 ----
    const crownGeometry = new THREE.BoxGeometry(1, 1, 1)
    const crownMaterial = new THREE.MeshBasicMaterial({
      color: '#cfefff',
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
    const crownInstanced = new THREE.InstancedMesh(
      crownGeometry,
      crownMaterial,
      Math.max(1, crowns.length),
    )
    crownInstanced.frustumCulled = false
    const crownColor = new THREE.Color()
    crowns.forEach((c, i) => {
      dummy.position.set(c.x, c.y, c.z)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.set(c.w, c.h, c.d)
      dummy.updateMatrix()
      crownInstanced.setMatrixAt(i, dummy.matrix)
      crownColor.setHSL(c.warm > 0.5 ? 0.07 : 0.52, 0.75, 0.58)
      crownInstanced.setColorAt(i, crownColor)
    })
    crownInstanced.instanceMatrix.needsUpdate = true
    if (crownInstanced.instanceColor) crownInstanced.instanceColor.needsUpdate = true
    crownInstanced.count = crowns.length

    // ---- 屋顶设备（小盒 + 红色闪灯）----
    const roofGeometry = new THREE.BoxGeometry(1, 1, 1)
    const roofMat = new THREE.MeshStandardMaterial({
      color: '#0f131b',
      roughness: 0.7,
      metalness: 0.3,
      emissive: new THREE.Color('#ff3a26'),
      emissiveIntensity: 0.5,
    })
    const roofInstanced = new THREE.InstancedMesh(roofGeometry, roofMat, Math.max(1, roofs.length))
    roofInstanced.frustumCulled = false
    roofInstanced.castShadow = true
    roofInstanced.receiveShadow = true
    roofs.forEach((r, i) => {
      dummy.position.set(r.x, r.y, r.z)
      dummy.rotation.set(0, r.blink * 0.6, 0)
      dummy.scale.set(r.s, r.s * 0.45, r.s)
      dummy.updateMatrix()
      roofInstanced.setMatrixAt(i, dummy.matrix)
    })
    roofInstanced.instanceMatrix.needsUpdate = true
    roofInstanced.count = roofs.length

    return {
      boxMesh: boxInstanced,
      cylinderMesh: cylinderInstanced,
      pyramidMesh: pyramidInstanced,
      crownMesh: crownInstanced,
      roofMesh: roofInstanced,
      roofMaterial: roofMat,
    }
  }, [boxes, cylinders, pyramids, crowns, roofs, neonUniform])

  useEffect(() => {
    neonUniform.value = neonIntensity
  }, [neonUniform, neonIntensity])

  useFrame((_, delta) => {
    timeRef.current += Math.min(delta, 0.1)
    // 屋顶航空障碍灯闪烁（材料级动画，不触发 React 重渲染）
    roofMaterial.emissiveIntensity = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(timeRef.current * 1.6))
    if (crownMesh.material instanceof THREE.MeshBasicMaterial) {
      crownMesh.material.opacity = 0.42 + 0.14 * (0.5 + 0.5 * Math.sin(timeRef.current * 0.9))
    }
  })

  useEffect(
    () => () => {
      for (const m of [boxMesh, cylinderMesh, pyramidMesh, crownMesh, roofMesh]) {
        m.geometry.dispose()
        ;(m.material as THREE.Material).dispose()
      }
    },
    [boxMesh, cylinderMesh, pyramidMesh, crownMesh, roofMesh],
  )

  return (
    <group>
      <primitive object={boxMesh} />
      {cylinders.length > 0 && <primitive object={cylinderMesh} />}
      {pyramids.length > 0 && <primitive object={pyramidMesh} />}
      {crowns.length > 0 && <primitive object={crownMesh} />}
      {roofs.length > 0 && <primitive object={roofMesh} />}
    </group>
  )
}
