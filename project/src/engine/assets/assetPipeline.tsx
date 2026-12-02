import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

/**
 * 资产管线（V3）：让「占位资产」与「用户后续导入的正式资产」走同一条代码路径。
 *
 * 设计原则（和 docs/ASSET_PIPELINE.md 一一对应）：
 *   1. **只用一份清单**：`public/assets/manifest.json` 是唯一事实来源；
 *      代码里不写死文件路径，用户换文件、加条目都不需要改 TS。
 *   2. **失败必须可降级**：加载失败只 warn 并回落（返回 null），
 *      绝不 throw —— 否则一个缺文件就让整个场景白屏。
 *   3. **材质统一在入口处做**：导入的 GLB 材质千差万别（有的 metalness=1、有的双面、
 *      有的贴图没设 sRGB），统一在 `unifyMaterials()` 里一次性归一，
 *      场景代码里不再逐个手调。
 *   4. **缓存 + 克隆**：同一个 id 只加载一次；渲染时 clone 出实例，
 *      避免多个场景对象共享同一份 Object3D 的矩阵。
 */

export interface AssetManifest {
  models: { id: string; url: string; placeholder?: boolean }[]
  textures: { id: string; url: string; placeholder?: boolean; colorSpace?: string }[]
}

export interface UnifiedMaterialProfile {
  /** 粗糙度下限：太光滑的 PBR 材质在低多边形风格里像塑料 */
  minRoughness?: number
  /** 粗糙度上限 */
  maxRoughness?: number
  /** 金属度上限：本项目全场景没有真实金属反射源，给太高会发黑 */
  maxMetalness?: number
  /** 是否禁用双面（双面会让阴影与法线变脏） */
  singleSided?: boolean
  /** 环境贴图强度 */
  envMapIntensity?: number
}

const DEFAULT_PROFILE: Required<UnifiedMaterialProfile> = {
  minRoughness: 0.45,
  maxRoughness: 0.95,
  maxMetalness: 0.2,
  singleSided: true,
  envMapIntensity: 0.55,
}

let manifestPromise: Promise<AssetManifest> | null = null

export function loadAssetManifest(): Promise<AssetManifest> {
  if (!manifestPromise) {
    manifestPromise = fetch('/assets/manifest.json')
      .then((res) => {
        if (!res.ok) throw new Error(`manifest ${res.status}`)
        return res.json() as Promise<AssetManifest>
      })
      .catch((err: unknown) => {
        console.warn('[VIEW] 资产清单加载失败，全部回落到程序化占位：', err)
        return { models: [], textures: [] }
      })
  }
  return manifestPromise
}

const gltfLoader = new GLTFLoader()
const modelCache = new Map<string, THREE.Object3D | null>()
const modelPending = new Map<string, Promise<THREE.Object3D | null>>()

/** 统一的材质归一化：GLB 导入后立刻调用 */
export function unifyMaterials(
  root: THREE.Object3D,
  profile: UnifiedMaterialProfile = {},
): number {
  const p = { ...DEFAULT_PROFILE, ...profile }
  let touched = 0

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = true
    mesh.receiveShadow = true

    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const mat of materials) {
      const m = mat as THREE.MeshStandardMaterial
      if (!m) continue
      touched += 1
      if (typeof m.roughness === 'number') {
        m.roughness = Math.min(p.maxRoughness, Math.max(p.minRoughness, m.roughness))
      }
      if (typeof m.metalness === 'number') {
        m.metalness = Math.min(p.maxMetalness, m.metalness)
      }
      m.envMapIntensity = p.envMapIntensity
      if (p.singleSided) m.side = THREE.FrontSide
      // 颜色贴图必须是 sRGB，数据贴图（法线/粗糙度）必须不是；
      // GLTFLoader 已经处理了标准 glTF，这里只兜底那些被手动替换过的贴图。
      if (m.map) m.map.colorSpace = THREE.SRGBColorSpace
      m.needsUpdate = true
    }
  })

  return touched
}

export function loadModel(id: string): Promise<THREE.Object3D | null> {
  const cached = modelCache.get(id)
  if (cached !== undefined) return Promise.resolve(cached)
  const pending = modelPending.get(id)
  if (pending) return pending

  const task = loadAssetManifest()
    .then((manifest) => {
      const entry = manifest.models.find((m) => m.id === id)
      if (!entry) {
        console.warn(`[VIEW] 清单里没有模型 ${id}，回落到程序化占位`)
        return null
      }
      return new Promise<THREE.Object3D | null>((resolve) => {
        gltfLoader.load(
          entry.url,
          (gltf) => {
            const scene = gltf.scene
            unifyMaterials(scene)
            // 归一化：原点放到包围盒底部中心，避免每件资产各自一个奇怪原点
            const box = new THREE.Box3().setFromObject(scene)
            const center = new THREE.Vector3()
            box.getCenter(center)
            scene.position.x -= center.x
            scene.position.z -= center.z
            scene.position.y -= box.min.y
            resolve(scene)
          },
          undefined,
          (err) => {
            console.warn(`[VIEW] 模型 ${id} 加载失败，回落到程序化占位：`, err)
            resolve(null)
          },
        )
      })
    })
    .then((model) => {
      modelCache.set(id, model)
      modelPending.delete(id)
      return model
    })
    .catch((err: unknown) => {
      console.warn(`[VIEW] 模型 ${id} 加载异常：`, err)
      modelCache.set(id, null)
      modelPending.delete(id)
      return null
    })

  modelPending.set(id, task)
  return task
}

export function loadAssetTexture(id: string, repeat = 1): Promise<THREE.Texture | null> {
  return loadAssetManifest().then((manifest) => {
    const entry = manifest.textures.find((t) => t.id === id)
    if (!entry) return null
    return new Promise<THREE.Texture | null>((resolve) => {
      new THREE.TextureLoader().load(
        entry.url,
        (tex) => {
          const srgb = (entry.colorSpace ?? 'srgb') === 'srgb'
          tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
          tex.wrapS = THREE.RepeatWrapping
          tex.wrapT = THREE.RepeatWrapping
          tex.repeat.set(repeat, repeat)
          tex.anisotropy = 4
          resolve(tex)
        },
        undefined,
        (err) => {
          console.warn(`[VIEW] 贴图 ${id} 加载失败：`, err)
          resolve(null)
        },
      )
    })
  })
}

/** 把模型渲染成场景对象；加载失败什么也不画（场景里的程序化版本继续生效） */
export interface AssetModelProps {
  id: string
  position?: [number, number, number]
  rotationY?: number
  scale?: number | [number, number, number]
  profile?: UnifiedMaterialProfile
}

export function AssetModel({
  id,
  position = [0, 0, 0],
  rotationY = 0,
  scale = 1,
  profile,
}: AssetModelProps) {
  const [model, setModel] = useState<THREE.Object3D | null>(null)
  const groupRef = useRef<THREE.Group>(null)

  useEffect(() => {
    let alive = true
    setModel(null)
    loadModel(id).then((obj) => {
      if (!alive) return
      if (obj) unifyMaterials(obj, profile)
      setModel(obj)
    })
    return () => {
      alive = false
    }
    // profile 只在开发期改动，不参与依赖更安全
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const content = useMemo(() => (model ? model.clone(true) : null), [model])

  if (!content) return null
  return (
    <group ref={groupRef} position={position} rotation={[0, rotationY, 0]}>
      <primitive object={content} scale={scale} />
    </group>
  )
}

/** 调试开关：?assets=on 时才渲染 GLB 占位（默认走程序化，避免多一次网络请求） */
export function assetsEnabledByQuery(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('assets') === 'on'
}
