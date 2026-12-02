/**
 * 城市灰盒的几何自检 + 俯视图输出（本环境无法开浏览器，用它替代肉眼看俯视）。
 *
 * 用法：node --experimental-strip-types scripts/check-city-plan.ts
 * 输出：tmp-city-plan.png（俯视示意图）与控制台几何断言。
 */
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import {
  BLOCK_EDGE,
  CITY_BUILDINGS,
  CITY_HALF,
  CROSSWALK_DEPTH,
  CROSSWALK_STRIPE_WIDTH,
  CROSSWALK_STRIPES,
  CROSSWALK_X,
  ROAD_INNER,
  ROAD_WIDTH,
  ROAD_X,
  ROAD_Z,
  SIDEWALK_WIDTH,
  SKYWAY_WIDTH,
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

// ── 2. 斑马线：长轴平行车流（x），沿路宽（z）重复，落在车道内 ──
const span = ROAD_WIDTH - 1.0
const step = span / CROSSWALK_STRIPES
for (let i = 0; i < CROSSWALK_STRIPES; i += 1) {
  const z = ROAD_INNER + 0.5 + step * (i + 0.5)
  assert(z - CROSSWALK_STRIPE_WIDTH / 2 >= ROAD_INNER, `条纹 ${i} 越过路内缘`)
  assert(z + CROSSWALK_STRIPE_WIDTH / 2 <= CITY_HALF, `条纹 ${i} 越过路外缘`)
}
assert(CROSSWALK_DEPTH < ROAD_WIDTH * 0.55, '斑马线进深过大（应是一条横带的进深）')
assert(Math.abs(CROSSWALK_X) < ROAD_INNER, '斑马线 x 不在车道段内')

// ── 3. 交通灯：站在人行道带内（路缘），不在车道 ──
const tl = trafficLightPosition()
assert(tl.z <= ROAD_INNER - 0.05 && tl.z >= BLOCK_EDGE, '交通灯不在人行道带内')
assert(Math.abs(tl.x) <= ROAD_INNER, '交通灯 x 超出车道段')

// ── 4. 路灯：都在人行道带内 ──
for (const l of createLampPositions()) {
  const onA = l.z <= ROAD_INNER && l.z >= BLOCK_EDGE && Math.abs(l.x) <= CITY_HALF
  const onB = l.x <= ROAD_INNER && l.x >= BLOCK_EDGE && Math.abs(l.z) <= CITY_HALF
  assert(onA || onB, `路灯 (${l.x}, ${l.z}) 不在人行道带内`)
}

// ── 5. 空中道路：方向沿 z、长度短于地面路、x 与 +x 边地面路一致 ──
const skyLen = SKYWAY_Z_TO - SKYWAY_Z_FROM
assert(skyLen > 0 && skyLen < CITY_HALF * 2, '空中道路长度应短于地面道路')
assert(Math.abs(ROAD_X - (CITY_HALF - ROAD_WIDTH / 2)) < 1e-6, '空中道路应与 +x 边地面路同 x')
assert(
  ROAD_X - SKYWAY_WIDTH / 2 >= ROAD_INNER && ROAD_X + SKYWAY_WIDTH / 2 <= CITY_HALF,
  '空中道路应落在 +x 车行道上方',
)
assert(SKYWAY_Z_FROM >= -CITY_HALF && SKYWAY_Z_TO <= CITY_HALF, '空中道路超出展台')

// ── 6. 俯视图（1 作者单位 = 18px，-z 向上）──
const SCALE = 18
const PAD = 26
const W = Math.round(CITY_HALF * 2 * SCALE + PAD * 2)
const px = (x: number) => PAD + (x + CITY_HALF) * SCALE
const py = (z: number) => PAD + (z + CITY_HALF) * SCALE
const rect = (
  chunks: string[],
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  fill: string,
  opacity = 1,
) => {
  chunks.push(
    `<rect x="${px(x0).toFixed(1)}" y="${py(z0).toFixed(1)}" width="${((x1 - x0) * SCALE).toFixed(1)}" height="${((z1 - z0) * SCALE).toFixed(1)}" fill="${fill}" fill-opacity="${opacity}"/>`,
  )
}

const svg: string[] = []
svg.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${W}">`)
svg.push(`<rect width="100%" height="100%" fill="#0e1216"/>`)
// 展台边界
svg.push(
  `<rect x="${px(-CITY_HALF)}" y="${py(-CITY_HALF)}" width="${CITY_HALF * 2 * SCALE}" height="${CITY_HALF * 2 * SCALE}" fill="none" stroke="#5a6b7a" stroke-width="1.5"/>`,
)
// 车行道 L 形
rect(svg, -CITY_HALF, ROAD_INNER, ROAD_INNER, CITY_HALF, '#3a4046')
rect(svg, ROAD_INNER, -CITY_HALF, CITY_HALF, ROAD_INNER, '#3a4046')
// 人行道
rect(svg, -CITY_HALF, BLOCK_EDGE, ROAD_INNER, ROAD_INNER, '#4b5259')
rect(svg, BLOCK_EDGE, -CITY_HALF, ROAD_INNER, BLOCK_EDGE, '#4b5259')
// 街区台基
rect(svg, -CITY_HALF, -CITY_HALF, BLOCK_EDGE, BLOCK_EDGE, '#2b3138')
// 楼体
for (const b of CITY_BUILDINGS) {
  rect(svg, b.xMin, b.zMin, b.xMax, b.zMax, b.color, 0.95)
  if (b.chamfer) {
    // 切角：把 (+x,+z) 角盖回背景色三角
    svg.push(
      `<polygon points="${px(b.xMax - b.chamfer)},${py(b.zMax)} ${px(b.xMax)},${py(b.zMax)} ${px(b.xMax)},${py(b.zMax - b.chamfer)}" fill="#2b3138"/>`,
    )
  }
}
// 斑马线
for (let i = 0; i < CROSSWALK_STRIPES; i += 1) {
  const z = ROAD_INNER + 0.5 + step * (i + 0.5)
  rect(
    svg,
    CROSSWALK_X - CROSSWALK_DEPTH / 2,
    z - CROSSWALK_STRIPE_WIDTH / 2,
    CROSSWALK_X + CROSSWALK_DEPTH / 2,
    z + CROSSWALK_STRIPE_WIDTH / 2,
    '#dfe5ec',
  )
}
// 空中道路
rect(svg, ROAD_X - SKYWAY_WIDTH / 2, SKYWAY_Z_FROM, ROAD_X + SKYWAY_WIDTH / 2, SKYWAY_Z_TO, '#4f7fa3', 0.55)
// 交通灯 / 路灯
svg.push(`<circle cx="${px(tl.x)}" cy="${py(tl.z)}" r="5" fill="#ff4d4d"/>`)
for (const l of createLampPositions()) {
  svg.push(`<circle cx="${px(l.x)}" cy="${py(l.z)}" r="3.2" fill="#ffe6b8"/>`)
}
// 文字标注
const labels: Array<[string, number, number, string]> = [
  ['road +z', (ROAD_INNER - CITY_HALF) / 2, ROAD_Z, '#9fb3c4'],
  ['road +x', ROAD_X, (ROAD_INNER - CITY_HALF) / 2, '#9fb3c4'],
  ['sidewalk', ROAD_INNER - SIDEWALK_WIDTH / 2, ROAD_INNER + 2, '#c9d6e2'],
  ['skyway', ROAD_X, (SKYWAY_Z_FROM + SKYWAY_Z_TO) / 2, '#bfe4f2'],
]
for (const [text, x, z, color] of labels) {
  svg.push(
    `<text x="${px(x)}" y="${py(z)}" fill="${color}" font-size="12" font-family="monospace" text-anchor="middle">${text}</text>`,
  )
}
svg.push('</svg>')

writeFileSync('tmp-city-plan.svg', svg.join('\n'))
writeFileSync(
  'tmp-city-plan.json',
  JSON.stringify({
    cityHalf: CITY_HALF,
    roadWidth: ROAD_WIDTH,
    roadInner: ROAD_INNER,
    roadX: ROAD_X,
    roadZ: ROAD_Z,
    blockEdge: BLOCK_EDGE,
    sidewalk: SIDEWALK_WIDTH,
    crosswalk: { x: CROSSWALK_X, depth: CROSSWALK_DEPTH, stripes: CROSSWALK_STRIPES, stripeW: CROSSWALK_STRIPE_WIDTH },
    skyway: { x: ROAD_X, width: SKYWAY_WIDTH, from: SKYWAY_Z_FROM, to: SKYWAY_Z_TO },
    buildings: CITY_BUILDINGS.map((b) => ({ id: b.id, xMin: b.xMin, xMax: b.xMax, zMin: b.zMin, zMax: b.zMax, color: b.color, chamfer: b.chamfer ?? 0 })),
    lamps: createLampPositions(),
    trafficLight: trafficLightPosition(),
  }),
)
console.log(problems.length === 0 ? '✓ 几何自检全部通过' : `✗ ${problems.length} 项问题:\n- ${problems.join('\n- ')}`)
console.log(`展台 ${CITY_HALF * 2}×${CITY_HALF * 2}；路宽 ${ROAD_WIDTH}；人行道 ${SIDEWALK_WIDTH}；街区 ${BLOCK_EDGE + CITY_HALF}×${BLOCK_EDGE + CITY_HALF}`)
console.log(`空中道路长度 ${skyLen}（地面路 ${CITY_HALF * 2}）`)
