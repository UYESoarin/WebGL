/**
 * 生成「可替换占位资产」（V2-V3 资产流程的第一步）。
 *
 * 目的：让渲染管线**今天**就能按「真实资产」的方式工作——
 *   - GLB 模型走 GLTFLoader（有材质、有节点、有正常比例与原点）；
 *   - PNG 贴图走 TextureLoader（会被设成 sRGB / repeat / anisotropy）。
 * 等用户把正式资产丢进 `public/assets/`，只要文件名对得上，代码不需要改。
 *
 * 生成内容（都是最小可用、故意朴素，避免与正式资产混淆）：
 *   public/assets/models/ph-boulder-a.glb   1.2m 立方体（棱角明显，便于看尺度）
 *   public/assets/models/ph-coral-a.glb     0.8m 柱体
 *   public/assets/models/ph-tree-a.glb      松树剪影（锥体 + 树干）
 *   public/assets/textures/ph-rock-albedo.png
 *   public/assets/textures/ph-ground-albedo.png
 *   public/assets/manifest.json             资产清单（运行时只读这个）
 *
 * 用法：node scripts/make-placeholders.mjs
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { inflateSync, deflateSync } from 'node:zlib'

const ROOT = join(import.meta.dirname, '..')
const MODEL_DIR = join(ROOT, 'public/assets/models')
const TEX_DIR = join(ROOT, 'public/assets/textures')

mkdirSync(MODEL_DIR, { recursive: true })
mkdirSync(TEX_DIR, { recursive: true })

/* ------------------------------------------------------------------ */
/* 1. 极简 GLB 写入（单材质、单网格、轴对齐，原点在接地点）            */
/* ------------------------------------------------------------------ */

/**
 * box: 以 (0,0,0) 为底面中心的盒子；cylinder/cone: 以 (0,0,0) 为底面中心
 */
function makeGeometry(kind, args) {
  const pos = []
  const nor = []
  const idx = []

  const pushTri = (a, b, c, n) => {
    const base = pos.length / 3
    for (const p of [a, b, c]) pos.push(p[0], p[1], p[2])
    for (let i = 0; i < 3; i += 1) nor.push(n[0], n[1], n[2])
    idx.push(base, base + 1, base + 2)
  }

  if (kind === 'box') {
    const [w, h, d] = args
    const x0 = -w / 2
    const x1 = w / 2
    const z0 = -d / 2
    const z1 = d / 2
    const y0 = 0
    const y1 = h
    // 六个面（法线朝外）
    pushTri([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [0, 0, 1])
    pushTri([x0, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1])
    pushTri([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [0, 0, -1])
    pushTri([x1, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1])
    pushTri([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [-1, 0, 0])
    pushTri([x0, y0, z0], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0])
    pushTri([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [1, 0, 0])
    pushTri([x1, y0, z1], [x1, y1, z0], [x1, y1, z1], [1, 0, 0])
    pushTri([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0])
    pushTri([x0, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0])
    pushTri([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [0, -1, 0])
    pushTri([x0, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0])
  } else {
    // cone / cylinder：绕 Y 轴一圈
    const [radiusTop, radiusBottom, height, segments, capTop] = args
    const y0 = 0
    const y1 = height
    for (let i = 0; i < segments; i += 1) {
      const a0 = (i / segments) * Math.PI * 2
      const a1 = ((i + 1) / segments) * Math.PI * 2
      const x0 = Math.cos(a0) * radiusBottom
      const z0 = Math.sin(a0) * radiusBottom
      const x1 = Math.cos(a1) * radiusBottom
      const z1 = Math.sin(a1) * radiusBottom
      const X0 = Math.cos(a0) * radiusTop
      const Z0 = Math.sin(a0) * radiusTop
      const X1 = Math.cos(a1) * radiusTop
      const Z1 = Math.sin(a1) * radiusTop
      const nx = Math.cos((a0 + a1) / 2)
      const nz = Math.sin((a0 + a1) / 2)
      const nl = Math.hypot(nx, (radiusBottom - radiusTop) / height, nz)
      pushTri([x0, y0, z0], [x1, y0, z1], [X1, y1, Z1], [nx / nl, Math.abs((radiusBottom - radiusTop) / height) / nl, nz / nl])
      pushTri([x0, y0, z0], [X1, y1, Z1], [X0, y1, Z0], [nx / nl, Math.abs((radiusBottom - radiusTop) / height) / nl, nz / nl])
      if (capTop && radiusTop > 1e-3) {
        pushTri([0, y1, 0], [X0, y1, Z0], [X1, y1, Z1], [0, 1, 0])
      }
    }
  }

  return { pos: new Float32Array(pos), nor: new Float32Array(nor), idx: new Uint16Array(idx) }
}

function writeGlb(path, kind, args, color) {
  const { pos, nor, idx } = makeGeometry(kind, args)
  const posBytes = Buffer.from(pos.buffer, pos.byteOffset, pos.byteLength)
  const norBytes = Buffer.from(nor.buffer, nor.byteOffset, nor.byteLength)
  const idxBytes = Buffer.from(idx.buffer, idx.byteOffset, idx.byteLength)
  const pad4 = (n) => (n + 3) & ~3
  const posPad = pad4(posBytes.length) - posBytes.length
  const norPad = pad4(norBytes.length) - norBytes.length
  const idxPad = pad4(idxBytes.length) - idxBytes.length
  const bin = Buffer.concat([
    posBytes,
    Buffer.alloc(posPad),
    norBytes,
    Buffer.alloc(norPad),
    idxBytes,
    Buffer.alloc(idxPad),
  ])

  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < pos.length; i += 3) {
    for (let k = 0; k < 3; k += 1) {
      min[k] = Math.min(min[k], pos[i + k])
      max[k] = Math.max(max[k], pos[i + k])
    }
  }

  const gltf = {
    asset: { version: '2.0', generator: 'VIEW placeholder generator' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'placeholder' }],
    meshes: [
      {
        name: 'placeholder',
        primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }],
      },
    ],
    materials: [
      {
        name: 'placeholder',
        pbrMetallicRoughness: {
          baseColorFactor: [color[0], color[1], color[2], 1],
          metallicFactor: 0.05,
          roughnessFactor: 0.78,
        },
        doubleSided: false,
      },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5126, count: nor.length / 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: idx.length, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBytes.length, target: 34962 },
      { buffer: 0, byteOffset: posBytes.length + posPad, byteLength: norBytes.length, target: 34962 },
      {
        buffer: 0,
        byteOffset: posBytes.length + posPad + norBytes.length + norPad,
        byteLength: idxBytes.length,
        target: 34963,
      },
    ],
    buffers: [{ byteLength: bin.length }],
  }

  const json = Buffer.from(JSON.stringify(gltf), 'utf8')
  const jsonPad = (4 - (json.length % 4)) % 4
  const jsonChunk = Buffer.concat([json, Buffer.alloc(jsonPad, 0x20)])
  const binPad = (4 - (bin.length % 4)) % 4
  const binChunk = Buffer.concat([bin, Buffer.alloc(binPad)])

  const total = 12 + 8 + jsonChunk.length + 8 + binChunk.length
  const header = Buffer.alloc(12)
  header.writeUInt32LE(0x46546c67, 0) // glTF
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(total, 8)

  const jh = Buffer.alloc(8)
  jh.writeUInt32LE(jsonChunk.length, 0)
  jh.writeUInt32LE(0x4e4f534a, 4) // JSON
  const bh = Buffer.alloc(8)
  bh.writeUInt32LE(binChunk.length, 0)
  bh.writeUInt32LE(0x004e4942, 4) // BIN

  writeFileSync(path, Buffer.concat([header, jh, jsonChunk, bh, binChunk]))
  return total
}

/* ------------------------------------------------------------------ */
/* 2. 极简 PNG 写入（不依赖三方库，仅 zlib）                            */
/* ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const t = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0)
  return Buffer.concat([len, t, data, crc])
}

function writePng(path, size, pixelFn) {
  const raw = Buffer.alloc((size * 3 + 1) * size)
  let o = 0
  for (let y = 0; y < size; y += 1) {
    raw[o] = 0 // filter: none
    o += 1
    for (let x = 0; x < size; x += 1) {
      const [r, g, b] = pixelFn(x / size, y / size)
      raw[o] = r
      raw[o + 1] = g
      raw[o + 2] = b
      o += 3
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // color type: truecolor
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
  writeFileSync(path, png)
  return png.length
}

/* ------------------------------------------------------------------ */
/* 3. 生成                                                             */
/* ------------------------------------------------------------------ */

const models = [
  { id: 'ph-boulder-a', kind: 'box', args: [1.2, 0.9, 1.1], color: [0.33, 0.31, 0.28] },
  { id: 'ph-coral-a', kind: 'cone', args: [0.16, 0.3, 0.85, 10, true], color: [0.72, 0.42, 0.34] },
  { id: 'ph-tree-a', kind: 'cone', args: [0.02, 0.75, 2.6, 9, false], color: [0.16, 0.28, 0.15] },
]

const textures = [
  {
    id: 'ph-rock-albedo',
    fn: (u, v) => {
      const n = Math.sin(u * 34) * Math.cos(v * 29) * 0.5 + Math.sin((u + v) * 11) * 0.5
      const base = 118 + n * 26
      return [clamp8(base), clamp8(base * 0.95), clamp8(base * 0.86)]
    },
  },
  {
    id: 'ph-ground-albedo',
    fn: (u, v) => {
      const checker = (Math.floor(u * 8) + Math.floor(v * 8)) % 2 === 0 ? 1 : 0.86
      const g = 96 + Math.sin(u * 21) * 10
      return [clamp8((g + 14) * checker), clamp8((g + 26) * checker), clamp8((g - 22) * checker)]
    },
  },
]

function clamp8(v) {
  return Math.max(0, Math.min(255, Math.round(v)))
}

let bytes = 0
for (const m of models) bytes += writeGlb(join(MODEL_DIR, `${m.id}.glb`), m.kind, m.args, m.color)
for (const t of textures) bytes += writePng(join(TEX_DIR, `${t.id}.png`), 256, t.fn)

const manifest = {
  generatedAt: new Date().toISOString(),
  note: '这是占位资产清单。正式资产请用同名文件覆盖，或按 id 追加条目；代码只读本文件。',
  models: models.map((m) => ({
    id: m.id,
    url: `/assets/models/${m.id}.glb`,
    placeholder: true,
    replaceWith: `${m.id}.glb（真实资产，建议 < 8k tri、单一材质、原点在接地点）`,
  })),
  textures: textures.map((t) => ({
    id: t.id,
    url: `/assets/textures/${t.id}.png`,
    placeholder: true,
    colorSpace: 'srgb',
    replaceWith: `${t.id}.png（1k–2k、可平铺、sRGB）`,
  })),
}
writeFileSync(join(ROOT, 'public/assets/manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)

console.log(`placeholder assets written: ${models.length} glb + ${textures.length} png, ${(bytes / 1024).toFixed(1)} KB`)
