import {
  TERRAIN_SIZE,
  WATER_LEVEL,
  RIVER_WIDTH,
  riverQuery,
  riverPath,
  sampleHeight,
  sampleSlope,
  mountainWeight,
} from '../src/scenes/nature/terrain.ts'

// 1) 河道几何：沿路径取 5 个点，测水宽与左右岸高度
const path = riverPath()
const sampleIdx = [10, 65, 130, 195, 250]
const rows: string[] = []
for (const i of sampleIdx) {
  const n = path[i]
  let lo = Infinity
  let hi = -Infinity
  for (let t = -30; t <= 30; t += 0.05) {
    const x = n.x + n.nx * t
    const z = n.z + n.nz * t
    const q = riverQuery(x, z)
    if (Math.abs(q.d) <= q.width * 0.5) {
      lo = Math.min(lo, t)
      hi = Math.max(hi, t)
    }
  }
  const cliffY = sampleHeight(n.x + n.nx * (hi + 9), n.z + n.nz * (hi + 9))
  const meadowY = sampleHeight(n.x - n.nx * (Math.abs(lo) + 12), n.z - n.nz * (Math.abs(lo) + 12))
  rows.push(
    `#${String(i).padStart(3)} 圆弧点(${n.x.toFixed(1)},${n.z.toFixed(1)}) 水宽=${(hi - lo).toFixed(2)} 崖侧高度=${cliffY.toFixed(1)} 草坪侧高度=${meadowY.toFixed(1)}`,
  )
}

// 2) 断面：取路径中点，沿法线从崖内到草坪打点
const mid = path[130]
const prof: string[] = []
let prev = sampleHeight(mid.x + mid.nx * 26, mid.z + mid.nz * 26)
let maxJump = 0
for (let t = 26; t >= -26; t -= 1) {
  const x = mid.x + mid.nx * t
  const z = mid.z + mid.nz * t
  const h = sampleHeight(x, z)
  maxJump = Math.max(maxJump, Math.abs(h - prev))
  prev = h
  if (Math.round(t) % 2 === 0)
    prof.push(`t=${String(Math.round(t)).padStart(3)} h=${h.toFixed(2)} slope=${sampleSlope(x, z).toFixed(2)}`)
}

// 3) 关键量
let cliffTop = -Infinity
let meadowTop = -Infinity
for (let i = 0; i < path.length; i += 1) {
  const n = path[i]
  cliffTop = Math.max(cliffTop, sampleHeight(n.x + n.nx * 12, n.z + n.nz * 12))
  meadowTop = Math.max(meadowTop, sampleHeight(n.x - n.nx * 14, n.z - n.nz * 14))
}

console.log(rows.join('\n'))
console.log('---- 中段断面（t>0 崖侧） ----')
console.log(prof.join('\n'))
console.log('---- 汇总 ----')
console.log(`河宽=${RIVER_WIDTH} 边长=${TERRAIN_SIZE} 占比=${(RIVER_WIDTH / TERRAIN_SIZE).toFixed(3)}`)
console.log(`崖顶=${cliffTop.toFixed(2)}（水面以上 ${(cliffTop - WATER_LEVEL).toFixed(2)}）`)
console.log(`草坪最高=${meadowTop.toFixed(2)}（水面以上 ${(meadowTop - WATER_LEVEL).toFixed(2)}）`)
console.log(`相邻 1 单位最大高差=${maxJump.toFixed(2)}`)
console.log(`路径长=${path[path.length - 1].t.toFixed(1)}`)
console.log(`mw 崖侧=${mountainWeight(mid.x + mid.nx * 10, mid.z + mid.nz * 10).toFixed(2)} mw 草坪侧=${mountainWeight(mid.x - mid.nx * 12, mid.z - mid.nz * 12).toFixed(2)}`)
