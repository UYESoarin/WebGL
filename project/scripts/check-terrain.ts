import {
  TERRAIN_SIZE,
  WATER_LEVEL,
  RIVER_WIDTH,
  riverQuery,
  sampleHeight,
  sampleSlope,
  mountainWeight,
  RIVER_LENGTH,
} from '../src/scenes/nature/terrain.ts'

const rows: string[] = []
for (const x of [-12, 0, 12]) {
  let bankLeft = NaN
  let bankRight = NaN
  for (let z = -27; z <= 27; z += 0.1) {
    const q = riverQuery(x, z)
    const h = sampleHeight(x, z)
    if (Math.abs(q.d) <= q.width * 0.5) {
      if (Number.isNaN(bankLeft)) bankLeft = z
      bankRight = z
    }
    void h
  }
  const qMid = riverQuery(x, 0)
  rows.push(
    `x=${String(x).padStart(3)} 中心线z=${(qMid.d * -1).toFixed(2)} 水面宽度=${(bankRight - bankLeft).toFixed(2)} 目标=${RIVER_WIDTH.toFixed(2)}`,
  )
}

// 横断面：x=0 上每隔 1 单位打点，检查是否存在台阶/尖刺
const prof: string[] = []
let prev = sampleHeight(0, -26)
let maxJump = 0
for (let z = -25; z <= 26; z += 1) {
  const h = sampleHeight(0, z)
  maxJump = Math.max(maxJump, Math.abs(h - prev))
  prev = h
  if (z % 2 === 0) prof.push(`z=${String(z).padStart(3)} h=${h.toFixed(2)} slope=${sampleSlope(0, z).toFixed(2)}`)
}

// 关键点
const bed = Math.min(...Array.from({ length: 61 }, (_, i) => sampleHeight(0, -3 + i * 0.1)))
let cliffTop = -Infinity
for (let z = -26; z <= 26; z += 0.5) cliffTop = Math.max(cliffTop, sampleHeight(0, z))
let meadowMax = -Infinity
for (let z = 0; z <= 26; z += 0.25) {
  const q = riverQuery(0, z)
  if (q.d < 0) meadowMax = Math.max(meadowMax, sampleHeight(0, z))
}

console.log(rows.join('\n'))
console.log('---- 断面 x=0 ----')
console.log(prof.join('\n'))
console.log('---- 汇总 ----')
console.log(`河心最深处 h=${bed.toFixed(2)}（水位 ${WATER_LEVEL}，水深 ${(WATER_LEVEL - bed).toFixed(2)}）`)
console.log(`崖顶最高 h=${cliffTop.toFixed(2)}（水面以上 ${(cliffTop - WATER_LEVEL).toFixed(2)}）`)
console.log(`草坪侧最高 h=${meadowMax.toFixed(2)}（水面以上 ${(meadowMax - WATER_LEVEL).toFixed(2)}）`)
console.log(`相邻 1 单位最大高差=${maxJump.toFixed(2)}`)
console.log(`路径长=${RIVER_LENGTH.toFixed(1)} 边长=${TERRAIN_SIZE} 河宽比例=${(RIVER_WIDTH / TERRAIN_SIZE).toFixed(3)}`)
console.log(`mountainWeight 在崖顶=${mountainWeight(0, -20).toFixed(2)} 在草坪=${mountainWeight(0, 15).toFixed(2)}`)
