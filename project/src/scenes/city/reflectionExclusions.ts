import type * as THREE from 'three'

/**
 * 「不参与平面反射」的对象登记表。
 *
 * 平面反射的原理是把整个场景从镜像相机再渲一遍。如果被反射的对象里
 * 包含了「贴在地面上、本身就在加法混合的图层」（水膜涟漪、雨丝），
 * 它们会出现在倒影里，形成一片彩色碎点 —— 看起来就像水面上撒了噪点。
 *
 * 这里用一个最简单的登记表：组件把自己挂进来，
 * `WetReflection` 在镜像渲染前后统一 `visible=false/true`。
 */
const excluded = new Set<THREE.Object3D>()

export function registerReflectionExcluded(object: THREE.Object3D): () => void {
  excluded.add(object)
  return () => {
    excluded.delete(object)
  }
}

export function setReflectionExcludedVisible(visible: boolean): void {
  excluded.forEach((object) => {
    object.visible = visible
  })
}
