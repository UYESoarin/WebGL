/**
 * 城市灰盒的几何自检 + 俯视图输出（本环境无法开浏览器，用它替代肉眼看俯视）。
 *
 * 用法：node --experimental-strip-types scripts/check-city-plan.ts
 * 输出：docs/refs/city-plan-greybox-v6.png（俯视示意图）与控制台几何断言。
 */
import { writeFileSync } from 'node:fs'
import {
  BLOCK_EDGE,
  CITY_BUILDINGS,
  CITY_HALF,
  CROSSWALK_DEPTH,
  CROSSWALK_STRIPE_WIDTH,
  CROSSWALK_STRIPES,
  CROSSWALK_X,
  PODIUM_HEIGHT,
  ROAD_INNER,
  ROAD_WIDTH,
  ROAD_X,
  ROAD_Z,
  SIDEWALK_WIDTH,
  SKYWAY_WIDTH,
  SKYWAY_X,
  SKYWAY_Y,
  SKYWAY_Z_FROM,
  SKYWAY_Z_TO,
  createLampPositions,
  trafficLightPosition,
} from '../src/scenes/city/roadPlan.ts'

const problems: string[] = []
const assert = (ok: boolean, msg: string) => {
  if (!ok) problems.push(msg)
}

// ── 1. 建筑：不越界、互不重叠 ──
for (const b of CITY_BUILDINGS) {
  assert(b.xMin >= -CITY_HALF && b.xMax <= BLOCK_EDGE, `${b.id} 超出街区 x 范围`)
  assert(b.zMin >= -CITY_HALF && b.zMax <= BLOCK_EDGE, `${b.id} 超出街区 z 范围`)
  assert(b.xMax > b.xMin && b.zMax > b.zMin, `${b.id} 尺寸非法`)
}
for (let i = 0; i < CITY_BUILDINGS.length; i += 1) {
  for (let j = i + 1; j < CITY_BUILDINGS.length; j += 1) {
    const a = CITY_BUILDINGS[i]
    const c = CITY_BUILDINGS[j]
    const overlapX = Math.min(a.xMax, c.xMax) - Math.max(a.xMin, c.xMin)
    const overlapZ = Math.min(a.zMax, c.zMax) - Math.max(a.zMin, c.zMin)
    assert(overlapX <= 0 || overlapZ <= 0, `${a.id} 与 ${c.id} 平面重叠`)
  }
}
assert(CITY_BUILDINGS.length === 3, `建筑数量应为 3，当前 ${CITY_BUILDINGS.length}`)

// ── 2. 街区留白：近侧（+x/+z 一侧）不能被楼占满 ──
const blockArea = (BLOCK_EDGE + CITY_HALF) ** 2
const builtArea = CITY_BUILDINGS.reduce(
  (sum, b) => sum + (b.xMax - b.xMin) * (b.zMax - b.zMin),
  0,
)
assert(builtArea / blockArea > 0.9, `建筑占地比 ${(builtArea / blockArea).toFixed(2)} 过低（应铺满街区、建筑即边界墙）`)
// 至少一面贴到街区边界
for (const b of CITY_BUILDINGS) {
  const touches =
    Math.abs(b.xMin + CITY_HALF) < 0.05 ||
    Math.abs(b.xMax - BLOCK_EDGE) < 0.05 ||
    Math.abs(b.zMin + CITY_HALF) < 0.05 ||
    Math.abs(b.zMax - BLOCK_EDGE) < 0.05
  assert(touches, `${b.id} 没有贴到街区边界`)
}

// ── 3. 斑马线：长轴平行车流（x），沿路宽（z）重复，落在车道内 ──
const span = ROAD_WIDTH - 1.0
const step = span / CROSSWALK_STRIPES
for (let i = 0; i < CROSSWALK_STRIPES; i += 1) {
  const z = ROAD_INNER + 0.5 + step * (i + 0.5)
  assert(z - CROSSWALK_STRIPE_WIDTH / 2 >= ROAD_INNER, `条纹 ${i} 越过路内缘`)
  assert(z + CROSSWALK_STRIPE_WIDTH / 2 <= CITY_HALF, `条纹 ${i} 越过路外缘`)
}
assert(CROSSWALK_X + CROSSWALK_DEPTH / 2 < ROAD_INNER, '斑马线应落在车行道靠转角一段内')
assert(CROSSWALK_X + CROSSWALK_DEPTH / 2 > BLOCK_EDGE - 1, '斑马线应靠近转角')

// ── 4. 交通灯 / 路灯：都在人行道带内 ──
const tl = trafficLightPosition()
assert(tl.z <= ROAD_INNER - 0.05 && tl.z >= BLOCK_EDGE, '交通灯不在人行道带内')
const lamps = createLampPositions()
assert(lamps.length <= 3, `路灯数量应精简，当前 ${lamps.length} 盏`)
for (const l of lamps) {
  const onA = l.z <= ROAD_INNER && l.z >= BLOCK_EDGE && Math.abs(l.x) <= CITY_HALF
  const onB = l.x <= ROAD_INNER && l.x >= BLOCK_EDGE && Math.abs(l.z) <= CITY_HALF
  assert(onA || onB, `路灯 (${l.x}, ${l.z}) 不在人行道带内`)
}

// ── 5. 全息空中道路：沿 z、与 +x 边地面路同 x、落在车道上方、长度短于地面路 ──
const skyLen = SKYWAY_Z_TO - SKYWAY_Z_FROM
assert(Math.abs(SKYWAY_X - ROAD_X) < 1e-6, '全息道路应与 +x 边地面路同 x（同向平行）')
assert(
  SKYWAY_X - SKYWAY_WIDTH / 2 >= ROAD_INNER && SKYWAY_X + SKYWAY_WIDTH / 2 <= CITY_HALF,
  '全息道路应落在 +x 车行道上方',
)
assert(skyLen > 0 && skyLen < CITY_HALF * 2, '全息道路长度应短于地面道路一侧')
assert(SKYWAY_Y > 0, '全息道路应抬高悬空')
const tallest = Math.max(...CITY_BUILDINGS.map((b) => b.height))
assert(SKYWAY_Y < tallest, '全息道路应低于最高塔（从楼前穿过）')

// ── 6. 俯视图（1 作者单位 = 18px，-z 向上）──
const SCALE = 18
const PAD = 26
const W = Math.round(CITY_HALF * 2 * SCALE + PAD * 2)
const px = (x: number) => PAD + (x + CITY_HALF) * SCALE
const py = (z: number) => PAD + (z + CITY_HALF) * SCALE
const svg: string[] = []
svg.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${W}">`)
svg.push(`<rect width="100%" height="100%" fill="#0e1216"/>`)
svg.push(
  `<rect x="${px(-CITY_HALF)}" y="${py(-CITY_HALF)}" width="${CITY_HALF * 2 * SCALE}" height="${CITY_HALF * 2 * SCALE}" fill="none" stroke="#5a6b7a" stroke-width="1.5"/>`,
)
const rect = (x0: number, z0: number, x1: number, z1: number, fill: string, opacity = 1) => {
  svg.push(
    `<rect x="${px(x0).toFixed(1)}" y="${py(z0).toFixed(1)}" width="${((x1 - x0) * SCALE).toFixed(1)}" height="${((z1 - z0) * SCALE).toFixed(1)}" fill="${fill}" fill-opacity="${opacity}"/>`,
  )
}
rect(-CITY_HALF, ROAD_INNER, ROAD_INNER, CITY_HALF, '#3a4046')
rect(ROAD_INNER, -CITY_HALF, CITY_HALF, ROAD_INNER, '#3a4046')
rect(-CITY_HALF, BLOCK_EDGE, ROAD_INNER, ROAD_INNER, '#4b5259')
rect(BLOCK_EDGE, -CITY_HALF, ROAD_INNER, BLOCK_EDGE, '#4b5259')
rect(-CITY_HALF, -CITY_HALF, BLOCK_EDGE, BLOCK_EDGE, '#2b3138')
rect(-CITY_HALF + 0.3, -CITY_HALF + 0.3, BLOCK_EDGE - 0.3, BLOCK_EDGE - 0.3, '#343b43')
for (const b of CITY_BUILDINGS) {
  rect(b.xMin, b.zMin, b.xMax, b.zMax, b.color, 0.96)
  if (b.chamfer) {
    svg.push(
      `<polygon points="${px(b.xMax - b.chamfer)},${py(b.zMax)} ${px(b.xMax)},${py(b.zMax)} ${px(b.xMax)},${py(b.zMax - b.chamfer)}" fill="#343b43"/>`,
    )
  }
}
for (let i = 0; i < CROSSWALK_STRIPES; i += 1) {
  const z = ROAD_INNER + 0.5 + step * (i + 0.5)
  rect(
    CROSSWALK_X - CROSSWALK_DEPTH / 2,
    z - CROSSWALK_STRIPE_WIDTH / 2,
    CROSSWALK_X + CROSSWALK_DEPTH / 2,
    z + CROSSWALK_STRIPE_WIDTH / 2,
    '#dfe5ec',
  )
}
// 全息空中道路：沿 z
rect(SKYWAY_X - SKYWAY_WIDTH / 2, SKYWAY_Z_FROM, SKYWAY_X + SKYWAY_WIDTH / 2, SKYWAY_Z_TO, '#6fd6ff', 0.45)
svg.push(`<circle cx="${px(tl.x)}" cy="${py(tl.z)}" r="5" fill="#ff4d4d"/>`)
for (const l of lamps) {
  svg.push(`<circle cx="${px(l.x)}" cy="${py(l.z)}" r="3.2" fill="#ffe6b8"/>`)
}
svg.push('</svg>')
writeFileSync('docs/refs/city-plan-greybox-v7.svg', svg.join('\n'))
writeFileSync(
  'docs/refs/city-plan-greybox-v7.json',
  JSON.stringify({
    cityHalf: CITY_HALF,
    roadWidth: ROAD_WIDTH,
    roadInner: ROAD_INNER,
    roadX: ROAD_X,
    roadZ: ROAD_Z,
    blockEdge: BLOCK_EDGE,
    sidewalk: SIDEWALK_WIDTH,
    podiumHeight: PODIUM_HEIGHT,
    crosswalk: { x: CROSSWALK_X, depth: CROSSWALK_DEPTH, stripes: CROSSWALK_STRIPES, stripeW: CROSSWALK_STRIPE_WIDTH },
    skyway: { x: SKYWAY_X, y: SKYWAY_Y, width: SKYWAY_WIDTH, from: SKYWAY_Z_FROM, to: SKYWAY_Z_TO },
    buildings: CITY_BUILDINGS.map((b) => ({
      id: b.id,
      xMin: b.xMin,
      xMax: b.xMax,
      zMin: b.zMin,
      zMax: b.zMax,
      color: b.color,
      chamfer: b.chamfer ?? 0,
    })),
    lamps,
    trafficLight: tl,
  }),
)

console.log(problems.length === 0 ? '✓ 几何自检全部通过' : `✗ ${problems.length} 项问题:\n- ${problems.join('\n- ')}`)
console.log(
  `展台 ${CITY_HALF * 2}×${CITY_HALF * 2}；路宽 ${ROAD_WIDTH}；人行道 ${SIDEWALK_WIDTH}；街区 ${BLOCK_EDGE + CITY_HALF}`,
)
console.log(
  `建筑 ${CITY_BUILDINGS.length} 栋，占地比 ${((builtArea / blockArea) * 100).toFixed(0)}%；全息道路沿 z 长 ${skyLen}`,
)
