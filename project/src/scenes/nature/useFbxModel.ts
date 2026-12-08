import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { NATURE_STYLE } from './style'

/**
 * 加载 `public/models/nature/*.fbx` 里的低模植被（Kaýdara 风格的低多边形资产）。
 *
 * 为什么用 FBXLoader 而不是先转 GLB：
 *   - 整套资产 150 个文件只有 6 MB，直接读 FBX 省掉一次离线转换步骤；
 *   - 这些模型**没有外部贴图**，只有按材质分组的纯色（Wood / Green / DarkGreen …），
 *     所以加载后统一替换成我们的风格化材质即可，不受「贴图路径丢失」影响。
 *
 * 三个必备处理：
 *   1. 归一化：按 `fit.axis` 缩放到目标尺寸、水平居中、底面落到 y=0
 *      （原始资产是厘米级，高 250–360 单位）；
 *   2. 材质重映射：按材质名换成 `NATURE_STYLE` 的色板 + `flatShading`，
 *      这样新模型和原来的程序化树/石/草是同一套色彩语言；
 *   3. 过滤：`keep` 选项可以只保留某些材质名的网格——例如树只留木质枝干、
 *      把自带的叶片网格丢掉，交给我们的球法线树冠去盖住顶部。
 */

export interface FbxFit {
  /** 缩放到这个轴向尺寸（作者单位） */
  size: number
  axis: 'x' | 'y' | 'z'
  /** 只保留材质名命中这些关键字的网格；不传则全保留 */
  keep?: string[]
  /** 丢掉材质名命中这些关键字的网格（优先级高于 keep） */
  drop?: string[]
  /** 是否投影 */
  shadow?: boolean
}

export interface FbxModelState {
  root: THREE.Object3D | null
  /** 归一化后的尺寸（作者单位） */
  size: THREE.Vector3 | null
}

const cache = new Map<string, Promise<THREE.Object3D>>()

/** 材质名 → 我们的风格化色板（大小写不敏感的前缀匹配） */
function styledColor(name: string): string | null {
  const n = name.toLowerCase()
  if (n.includes('wood') && !n.includes('light')) return '#3b2a1d'
  if (n.includes('lightwood')) return '#5a4227'
  if (n.includes('white')) return '#d8ded2'
  if (n.includes('black')) return '#202522'
  if (n.includes('darkgreen')) return NATURE_STYLE.grassShadow
  if (n.includes('green')) return NATURE_STYLE.grassMid
  if (n.includes('rock')) return '#6b6f6d'
  if (n.includes('mushroom_top')) return '#7a3f34'
  if (n.includes('mushroom_bottom')) return '#c9b5a2'
  return null
}

function loadFbx(url: string): Promise<THREE.Object3D> {
  if (!cache.has(url)) {
    cache.set(
      url,
      new Promise((resolve, reject) => {
        new FBXLoader().load(
          url,
          (obj) => resolve(obj),
          undefined,
          (err) => reject(err),
        )
      }),
    )
  }
  return cache.get(url) as Promise<THREE.Object3D>
}

function restyle(root: THREE.Object3D, fit: FbxFit) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).filter(
      Boolean,
    ) as THREE.MeshStandardMaterial[]
    mesh.material = mats.map((src) => {
      const name = src.name ?? ''
      const color = styledColor(name)
      const next = new THREE.MeshStandardMaterial({
        color: color ?? '#4a5a48',
        roughness: 0.92,
        metalness: 0,
        // 低多边形资产的价值就在硬朗的面，这里强制平直着色
        flatShading: true,
      })
      next.name = name
      return next
    })
    if (mesh.material.length === 1) mesh.material = mesh.material[0]
    mesh.castShadow = Boolean(fit.shadow)
    mesh.receiveShadow = Boolean(fit.shadow)
    mesh.geometry.computeVertexNormals()
  })
}

function filterMeshes(root: THREE.Object3D, fit: FbxFit) {
  const keep = fit.keep?.map((k) => k.toLowerCase())
  const drop = fit.drop?.map((k) => k.toLowerCase())
  if (!keep && !drop) return
  const doomed: THREE.Object3D[] = []
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).filter(Boolean)
    const names = mats.map((m) => ((m as THREE.Material).name ?? '').toLowerCase())
    const hit = (list: string[] | undefined) => Boolean(list?.some((k) => names.some((n) => n.includes(k))))
    if (hit(drop) || (keep && !hit(keep))) doomed.push(mesh)
  })
  doomed.forEach((m) => m.removeFromParent())
}

function normalize(root: THREE.Object3D, fit: FbxFit): THREE.Vector3 {
  root.updateWorldMatrix(true, true)
  const first = new THREE.Box3().setFromObject(root)
  const firstSize = first.getSize(new THREE.Vector3())
  const measured = firstSize[fit.axis]
  if (measured > 1e-4) root.scale.multiplyScalar(fit.size / measured)

  root.updateWorldMatrix(true, true)
  const box = new THREE.Box3().setFromObject(root)
  const center = box.getCenter(new THREE.Vector3())
  root.position.x -= center.x
  root.position.z -= center.z
  root.position.y -= box.min.y

  root.updateWorldMatrix(true, true)
  return new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3())
}

/**
 * 返回可直接放进 <primitive> 的克隆体。
 * 注意：`clone(true)` 只浅拷贝几何引用（共享 GPU buffer，省内存），
 * 材质也是共享的，所以调用方不要再改这些材质。
 */
export default function useFbxModel(url: string, fit: FbxFit): FbxModelState {
  const [source, setSource] = useState<THREE.Object3D | null>(null)
  const [failed, setFailed] = useState(false)

  const key = `${url}|${fit.axis}|${fit.size}|${fit.keep?.join(',')}|${fit.drop?.join(',')}|${fit.shadow ? 1 : 0}`

  useEffect(() => {
    let alive = true
    setSource(null)
    setFailed(false)
    loadFbx(url)
      .then((src) => {
        if (!alive) return
        const copy = src.clone(true)
        filterMeshes(copy, fit)
        restyle(copy, fit)
        normalize(copy, fit)
        copy.updateWorldMatrix(true, true)
        setSource(copy)
      })
      .catch((err) => {
        console.warn(`[nature] FBX 加载失败 ${url}`, err)
        if (alive) setFailed(true)
      })
    return () => {
      alive = false
    }
    // fit 用基本类型展开成 key，避免调用方每次渲染新建对象导致重复加载
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const state = useMemo<FbxModelState>(() => {
    if (!source) return { root: null, size: null }
    return { root: source.clone(true), size: new THREE.Box3().setFromObject(source).getSize(new THREE.Vector3()) }
  }, [source])

  void failed
  return state
}

/**
 * 把 FBX 里所有网格合并成**一个** `BufferGeometry`（世界变换烘焙进去、
 * 顶点色取第一个网格材质颜色），用于需要 `InstancedMesh` 的对象——
 * 岩石、草丛这类几十上百个实例的东西，逐个数 primitive 会把 draw call 打爆。
 */
export function useFbxGeometry(
  url: string,
  fit: FbxFit,
  color: string,
): THREE.BufferGeometry | null {
  const [geometry, setGeometry] = useState<THREE.BufferGeometry | null>(null)
  const key = `geo|${url}|${fit.axis}|${fit.size}|${fit.keep?.join(',')}|${fit.drop?.join(',')}|${color}`

  useEffect(() => {
    let alive = true
    loadFbx(url)
      .then((src) => {
        if (!alive) return
        const copy = src.clone(true)
        filterMeshes(copy, fit)
        restyle(copy, fit)
        normalize(copy, fit)
        copy.updateWorldMatrix(true, true)

        const merged: THREE.BufferGeometry[] = []
        copy.traverse((obj) => {
          const mesh = obj as THREE.Mesh
          if (!mesh.isMesh) return
          const g = mesh.geometry.clone()
          g.applyMatrix4(mesh.matrixWorld)
          // 统一去掉 uv / 无关属性，只留 position + normal，便于合并
          const clean = new THREE.BufferGeometry()
          clean.setAttribute('position', g.getAttribute('position'))
          if (g.getAttribute('normal')) clean.setAttribute('normal', g.getAttribute('normal'))
          else clean.computeVertexNormals()
          if (g.index) clean.setIndex(g.index)
          merged.push(clean)
        })
        if (merged.length === 0) {
          setGeometry(null)
          return
        }
        // mergeGeometries 需要属性一致；这里逐个手动拼接最稳
        const positions = merged.map((g) => g.getAttribute('position') as THREE.BufferAttribute)
        let total = 0
        merged.forEach((g) => {
          total += g.index ? g.index.count : g.getAttribute('position').count
        })
        const pos = new Float32Array(total * 3)
        const nor = new Float32Array(total * 3)
        const tint = new THREE.Color(color)
        const col = new Float32Array(total * 3)
        let o = 0
        merged.forEach((g, gi) => {
          const p = positions[gi]
          const n = g.getAttribute('normal') as THREE.BufferAttribute
          const idx = g.index
          const count = idx ? idx.count : p.count
          for (let i = 0; i < count; i += 1) {
            const vi = idx ? idx.getX(i) : i
            pos[o * 3] = p.getX(vi)
            pos[o * 3 + 1] = p.getY(vi)
            pos[o * 3 + 2] = p.getZ(vi)
            nor[o * 3] = n.getX(vi)
            nor[o * 3 + 1] = n.getY(vi)
            nor[o * 3 + 2] = n.getZ(vi)
            col[o * 3] = tint.r
            col[o * 3 + 1] = tint.g
            col[o * 3 + 2] = tint.b
            o += 1
          }
        })
        const out = new THREE.BufferGeometry()
        out.setAttribute('position', new THREE.BufferAttribute(pos, 3))
        out.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
        out.setAttribute('color', new THREE.BufferAttribute(col, 3))
        out.computeBoundingSphere()
        setGeometry(out)
      })
      .catch((err) => {
        console.warn(`[nature] FBX 合并失败 ${url}`, err)
        if (alive) setGeometry(null)
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return geometry
}
