import * as THREE from 'three'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { readFileSync } from 'node:fs'

const file = process.argv[2]
const buf = readFileSync(file)
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
const root = new FBXLoader().parse(ab, '')

const before = []
root.traverse((o) => { if (o.isMesh) before.push(o) })
console.log('原始网格:', before.length)
for (const m of before) {
  const mats = Array.isArray(m.material) ? m.material : [m.material]
  console.log('  ', m.name, 'groups', m.geometry.groups.length, 'mats', mats.map((x) => x.name).join(' | '))
}

for (const mesh of before) {
  if (!Array.isArray(mesh.material) || !mesh.geometry.groups.length) continue
  const parent = mesh.parent
  const geo = mesh.geometry
  const mats = mesh.material
  const index = geo.index
  geo.groups.forEach((g, gi) => {
    const sub = new THREE.BufferGeometry()
    if (index) {
      for (const name of Object.keys(geo.attributes)) sub.setAttribute(name, geo.attributes[name].clone())
      const sliced = new Uint32Array(g.count)
      for (let i = 0; i < g.count; i += 1) sliced[i] = index.array[g.start + i]
      sub.setIndex(new THREE.BufferAttribute(sliced, 1))
    } else {
      for (const name of Object.keys(geo.attributes)) {
        const attr = geo.attributes[name]
        const itemSize = attr.itemSize
        const out = new Float32Array(g.count * itemSize)
        for (let i = 0; i < g.count; i += 1) for (let c = 0; c < itemSize; c += 1) out[i * itemSize + c] = attr.getComponent(g.start + i, c)
        sub.setAttribute(name, new THREE.BufferAttribute(out, itemSize))
      }
    }
    const piece = new THREE.Mesh(sub, mats[g.materialIndex ?? gi] ?? mats[0])
    piece.name = `${mesh.name || 'part'}-${gi}`
    parent.add(piece)
  })
  mesh.removeFromParent()
}

const parts = []
root.traverse((o) => { if (o.isMesh) parts.push(o) })
root.updateWorldMatrix(true, true)
console.log('拆组后网格:', parts.length)
for (const p of parts) {
  const mats = Array.isArray(p.material) ? p.material : [p.material]
  const box = new THREE.Box3().setFromObject(p)
  const s = box.getSize(new THREE.Vector3())
  const tris = (p.geometry.index ? p.geometry.index.count : p.geometry.attributes.position.count) / 3
  console.log('  ', p.name, '|', mats.map((m) => m.name).join('|'), '| tris', tris, '| size', s.toArray().map((v) => +v.toFixed(1)).join(' x '))
}
