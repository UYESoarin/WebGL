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

const path = riverPath()
const rows: string[] = []
for (const i of [20, 90, 150, 210, 270]) {
  const n = path[i]
  // 沿法线找水面边界（n 指向崖侧）
  let lo = Infinity
  let hi = -Infinity
  for (let t = -25; t <= 25; t += 0.05) {
    const q = riverQuery(n.x + n.nx * t, n.z + n.nz * t)
    if (Math.abs(q.d) <= q.width * 0.5) {
      lo = Math.min(lo, t)
      hi = Math.max(hi, t)
    }
  }
  const cliffY = sampleHeight(n.x + n.nx * (hi + 10), n.z + n.nz * (hi + 10))
  const meadowY = sampleHeight(n.x - n.nx * (Math.abs(lo) + 12), n.z - n.nz * (Math.abs(lo) + 12))
  rows.push(`#${String(i).padStart(3)} 河点(${n.x.toFixed(1)},${n.z.toFixed(1)}) 水宽=${(hi - lo).toFixed(2)} 崖侧=${cliffY.toFixed(1)} 草坪侧=${meadowY.toFixed(1)}`)
}

let cliffTop = -Infinity
let meadowMax = -Infinity
for (const n of path) {
  cliffTop = Math.max(cliffTop, sampleHeight(n.x + n.nx * 11, n.z + n.nz * 11))
  meadowMax = Math.max(meadowMax, sampleHeight(n.x - n.nx * 13, n.z - n.nz * 13))
}
const mid = path[150]
let maxJump = 0
let prev = sampleHeight(mid.x + mid.nx * 24, mid.z + mid.nz * 24)
for (let t = 23; t >= -24; t -= 1) {
  const h = sampleHeight(mid.x + mid.nx * t, mid.z + mid.nz * t)
  maxJump = Math.max(maxJump, Math.abs(h - prev))
  prev = h
}
console.log(rows.join('\n'))
console.log('---- 汇总 ----')
console.log(`河宽=${RIVER_WIDTH} 边长=${TERRAIN_SIZE} 占比=${(RIVER_WIDTH / TERRAIN_SIZE).toFixed(3)}  路径长=${path[path.length - 1].t.toFixed(1)}`)
console.log(`崖顶=${cliffTop.toFixed(2)}（水面以上 ${(cliffTop - WATER_LEVEL).toFixed(2)}）`)
console.log(`草坪最高=${meadowMax.toFixed(2)}（水面以上 ${(meadowMax - WATER_LEVEL).toFixed(2)}）`)
console.log(`相邻 1 单位最大高差=${maxJump.toFixed(2)}  slope@mid-vs-cliff=${sampleSlope(mid.x + mid.nx * 8, mid.z + mid.nz * 8).toFixed(2)}`)
console.log(`mw 崖侧=${mountainWeight(mid.x + mid.nx * 10, mid.z + mid.nz * 10).toFixed(2)} 草坪侧=${mountainWeight(mid.x - mid.nx * 12, mid.z - mid.nz * 12).toFixed(2)}`)
