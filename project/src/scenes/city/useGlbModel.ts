import { useEffect, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

/**
 * 加载一个 GLB 模型并按「作者尺度」归一化。
 *
 * 为什么要归一化：外部模型的单位几乎不可能和本项目的作者单位一致（本项目
 * 1 单位 ≈ 1.78 m，而 street-lamp.glb 高 8.21、cyberpunk-car.glb 长 1.90）。
 * 直接塞进来不是巨大就是蚂蚁，所以这里统一做三件事：
 *   ① 按 `fit` 指定的某个轴缩放到目标尺寸；
 *   ② 水平居中（把包围盒中心挪到 x/z 原点）；
 *   ③ 把包围盒底面挪到 y = 0（模型自带的地面接触点保留，不会陷进路面或悬空）。
 *
 * 这里刻意不用 drei 的 `useGLTF`：它通过 Suspense 抛 Promise，
 * 需要在 Canvas 外层包 Suspense 边界；而场景里已经有各自的分支逻辑，
 * 用「useEffect + state」更可控，也不会因为一个模型没下载完就整棵场景树挂起。
 */
export interface GlbFit {
  /** 缩放到这个轴向尺寸（作者单位） */
  size: number
  axis: 'x' | 'y' | 'z'
  /**
   * 是否让模型参与阴影。注意 R3F 的 `<primitive castShadow>` 只设根节点开关，
   * 子网格不会继承——必须自己 traverse 才会真的投出影子。
   */
  shadow?: boolean
}

export interface GlbModelState {
  /** 已归一化的模型根节点（每次 use 都返回独立 clone，可以安全的多处摆放） */
  root: THREE.Object3D | null
  /** 归一化后的包围盒尺寸（作者单位），便于调用方摆放灯头、车灯等子物体 */
  size: THREE.Vector3 | null
}

const cache = new Map<string, Promise<THREE.Object3D>>()

function load(url: string): Promise<THREE.Object3D> {
  const hit = cache.get(url)
  if (hit) return hit
  const p = new Promise<THREE.Object3D>((resolve, reject) => {
    new GLTFLoader().load(
      url,
      (gltf) => resolve(gltf.scene),
      undefined,
      (err) => reject(err),
    )
  })
  cache.set(url, p)
  return p
}

function normalize(source: THREE.Object3D, fit: GlbFit): { root: THREE.Object3D; size: THREE.Vector3 } {
  const root = source.clone(true)
  root.updateWorldMatrix(true, true)
  const box = new THREE.Box3().setFromObject(root)
  const size = box.getSize(new THREE.Vector3())
  const raw = size[fit.axis] || 1
  const scale = fit.size / raw
  root.scale.setScalar(scale)
  if (fit.shadow) {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh
      if (!(mesh as unknown as { isMesh?: boolean }).isMesh) return
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.frustumCulled = false
    })
  }
  root.updateWorldMatrix(true, true)

  const box2 = new THREE.Box3().setFromObject(root)
  const center = box2.getCenter(new THREE.Vector3())
  root.position.x -= center.x
  root.position.z -= center.z
  root.position.y -= box2.min.y
  root.updateWorldMatrix(true, true)

  const finalSize = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3())
  return { root, size: finalSize }
}

export function useGlbModel(url: string, fit: GlbFit): GlbModelState {
  const [state, setState] = useState<GlbModelState>({ root: null, size: null })
  const key = `${fit.axis}:${fit.size}:${fit.shadow ? 1 : 0}`
  useEffect(() => {
    let alive = true
    load(url)
      .then((scene) => {
        if (!alive) return
        setState(normalize(scene, fit))
      })
      .catch((err) => {
        console.warn('[city] GLB 加载失败：', url, err)
      })
    return () => {
      alive = false
    }
    // fit 变了要重新归一化
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, key])
  return state
}
