/**
 * 城市灰盒的几何自检 + 俯视图输出（本环境无法开浏览器，用它替代肉眼看俯视）。
 *
 * 用法：node --experimental-strip-types scripts/check-city-plan.ts
 * 输出：docs/refs/city-plan-greybox-v8.svg / .json（PNG 由 tools 脚本从 JSON 渲染）
 *
 * v8 的核心约束（用户判据）：
 *   1. 三类道路一起加宽，且**以单行道宽为比例基准**换算出灯高、楼高
 *   2. 道路转角是圆弧（不是直角）
 *   3. 全息空中道路贴着展台边缘、横跨整个场景、没有虚线
 *   4. 建筑铺满街区（建筑即边界墙），塔最大最高，深绿高于浅绿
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
  HOLO_HEIGHT,
  HOLO_WIDTH,
  HOLO_X,
  HOLO_Z_FROM,
  HOLO_Z_TO,
  LAMP_HEAD,
  LAMP_HEIGHT,
  PODIUM_HEIGHT,
  ROAD_CORNER_RADIUS,
  ROAD_INNER,
  ROAD_OUTER_RADIUS,
  ROAD_WIDTH,
  SIDEWALK_CORNER_RADIUS,
  SIDEWALK_WIDTH,
  TRAFFIC_LIGHT_HEIGHT,
  buildRoadShape,
  buildSidewalkShape,
  createLampPositions,
  outlineOf,
  trafficLightPosition,
} from '../src/scenes/city/roadPlan.ts'

const problems: string[] = []
const assert = (ok: boolean, msg: string) => {
  if (!ok) problems.push(msg)
}

const blockEdgeX = BLOCK_EDGE
const blockSize = blockEdgeX + CITY_HALF

// ── 1. 建筑：铺满街区、贴边、不重叠、塔最高、深绿高于浅绿 ──
const byId = Object.fromEntries(CITY_BUILDINGS.map((b) => [b.id, b]))
assert(CITY_BUILDINGS.length === 3, `建筑数量应为 3，当前 ${CITY_BUILDINGS.length}`)
for (const b of CITY_BUILDINGS) {
  assert(b.xMin >= -CITY_HALF - 1e-6 && b.xMax <= blockEdgeX + 1e-6, `${b.id} 超出街区 x 范围`)
  assert(b.zMin >= -CITY_HALF - 1e-6 && b.zMax <= blockEdgeX + 1e-6, `${b.id} 超出街区 z 范围`)
  const touches =
    Math.abs(b.xMin + CITY_HALF) < 0.05 ||
    Math.abs(b.xMax - blockEdgeX) < 0.05 ||
    Math.abs(b.zMin + CITY_HALF) < 0.05 ||
    Math.abs(b.zMax - blockEdgeX) < 0.05
  assert(touches, `${b.id} 没有贴到街区边界（建筑应作为边界墙）`)
}
for (let i = 0; i < CITY_BUILDINGS.length; i += 1) {
  for (let j = i + 1; j < CITY_BUILDINGS.length; j += 1) {
    const a = CITY_BUILDINGS[i]
    const c = CITY_BUILDINGS[j]
    const overlapX = Math.min(a.xMax, c.xMax) - Math.max(a.xMin, c.xMin)
    const overlapZ = Math.min(a.zMax, c.zMax) - Math.max(a.zMin, c.zMin)
    assert(overlapX <= 0.02 || overlapZ <= 0.02, `${a.id} 与 ${c.id} 平面重叠`)
  }
}
const blockArea = blockSize ** 2
const builtArea = CITY_BUILDINGS.reduce((sum, b) => sum + (b.xMax - b.xMin) * (b.zMax - b.zMin), 0)
assert(builtArea / blockArea > 0.95, `建筑占地比 ${(builtArea / blockArea).toFixed(3)} 过低（应铺满街区）`)
assert(byId.tower.height > byId.office.height, '塔应最高')
assert(byId.office.height > byId.commercial.height, '深绿办公楼应高于浅绿商业楼')
assert(
  (byId.tower.xMax - byId.tower.xMin) * (byId.tower.zMax - byId.tower.zMin) >
    (byId.office.xMax - byId.office.xMin) * (byId.office.zMax - byId.office.zMin),
  '塔的占地应大于办公楼',
)

// ── 2. 三类道路加宽 + 圆角 ──
assert(ROAD_WIDTH >= 9, `车行道 ${ROAD_WIDTH} 应 ≥ 9（用户要求加宽）`)
assert(SIDEWALK_WIDTH >= 4, `人行道 ${SIDEWALK_WIDTH} 应 ≥ 4（用户要求加宽）`)
assert(HOLO_WIDTH >= 5.5 && HOLO_WIDTH < ROAD_WIDTH, `全息路宽 ${HOLO_WIDTH} 应略窄于车行道且 ≥ 5.5`)
assert(ROAD_CORNER_RADIUS > 1, '车道内缘必须有圆角')
assert(ROAD_OUTER_RADIUS > 1, '车道外缘必须有圆角')
assert(
  Math.abs(SIDEWALK_CORNER_RADIUS - (ROAD_CORNER_RADIUS - SIDEWALK_WIDTH)) < 1e-6,
  '人行道圆角半径应与车道内缘同心',
)
/** 圆角必须落在道路带宽内，否则会切穿人行道 */
assert(
  ROAD_CORNER_RADIUS - SIDEWALK_WIDTH >= 0.5,
  `人行道内缘圆角半径 ${SIDEWALK_CORNER_RADIUS} 过小（应 ≥ 0.5，否则转角被切穿）`,
)
assert(ROAD_CORNER_RADIUS <= ROAD_WIDTH, '车道内缘圆角半径不应大于路宽，否则圆弧出车道带')

// ── 3. 全息路：贴 +x 边缘、沿 z 横跨整个场景、无虚线 ──
const holoLen = HOLO_Z_TO - HOLO_Z_FROM
assert(Math.abs(holoLen - CITY_HALF * 2) < 1e-6, `全息路应横跨整个场景（当前 ${holoLen}）`)
assert(
  HOLO_X + HOLO_WIDTH / 2 <= CITY_HALF + 1e-6,
  '全息路必须完全落在展台内（不能越界）',
)
assert(
  HOLO_X + HOLO_WIDTH / 2 >= CITY_HALF - 0.6,
  `全息路应贴着 +x 边缘（外沿距边界 ${(CITY_HALF - HOLO_X - HOLO_WIDTH / 2).toFixed(2)}，应 ≤ 0.6）`,
)
assert(HOLO_X - HOLO_WIDTH / 2 >= ROAD_INNER, '全息路应悬在地面车行道上方')
assert(HOLO_HEIGHT > 0 && HOLO_HEIGHT < byId.tower.height, '全息路应抬高悬空且低于最高塔')

// ── 4. 以路宽为基准的比例：灯高 ≈ 1.2 路宽、交通灯 ≈ 0.8 路宽 ──
assert(LAMP_HEIGHT / ROAD_WIDTH >= 1.05 && LAMP_HEIGHT / ROAD_WIDTH <= 1.45, `路灯高/路宽=${(LAMP_HEIGHT / ROAD_WIDTH).toFixed(2)} 应约 1.2`)
assert(
  TRAFFIC_LIGHT_HEIGHT / ROAD_WIDTH >= 0.6 && TRAFFIC_LIGHT_HEIGHT / ROAD_WIDTH <= 1.0,
  `交通灯高/路宽=${(TRAFFIC_LIGHT_HEIGHT / ROAD_WIDTH).toFixed(2)} 应约 0.8`,
)
assert(LAMP_HEAD / ROAD_WIDTH >= 0.03 && LAMP_HEAD / ROAD_WIDTH <= 0.08, '灯头直径应与路宽成比例')

// ── 5. 斑马线：长轴平行车流，落在车道带内 ──
const usable = ROAD_WIDTH - 1.2
const step = usable / CROSSWALK_STRIPES
for (let i = 0; i < CROSSWALK_STRIPES; i += 1) {
  const z = ROAD_INNER + 0.6 + step * (i + 0.5)
  assert(z - CROSSWALK_STRIPE_WIDTH / 2 >= ROAD_INNER, `条纹 ${i} 越过路内缘`)
  assert(z + CROSSWALK_STRIPE_WIDTH / 2 <= CITY_HALF, `条纹 ${i} 越过路外缘`)
}
assert(CROSSWALK_X + CROSSWALK_DEPTH / 2 < ROAD_INNER, '斑马线应落在车行道靠转角一段内')

// ── 6. 交通灯 / 路灯：都在人行道带内 ──
const tl = trafficLightPosition()
assert(tl.z <= ROAD_INNER - 0.05 && tl.z >= BLOCK_EDGE, '交通灯不在人行道带内')
const lamps = createLampPositions()
assert(lamps.length === 3, `路灯应为 3 盏，当前 ${lamps.length}`)
for (const l of lamps) {
  const onA = l.z <= ROAD_INNER && l.z >= BLOCK_EDGE && Math.abs(l.x) <= CITY_HALF
  const onB = l.x <= ROAD_INNER && l.x >= BLOCK_EDGE && Math.abs(l.z) <= CITY_HALF
  assert(onA || onB, `路灯 (${l.x}, ${l.z}) 不在人行道带内`)
}


// ── 8. 轮廓点采样验证（Shape 与运行时用的是同一份实现）──
type Pt = [number, number]
function insidePolygon(poly: readonly Pt[], x: number, z: number): boolean {
  let hit = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [xi, zi] = poly[i]
    const [xj, zj] = poly[j]
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit
  }
  return hit
}
const roadPoly = outlineOf(buildRoadShape())
const sidewalkPoly = outlineOf(buildSidewalkShape())
for (const [x, z] of [...roadPoly, ...sidewalkPoly]) {
  assert(Math.abs(x) <= CITY_HALF + 1e-6 && Math.abs(z) <= CITY_HALF + 1e-6, `轮廓点 (${x.toFixed(2)}, ${z.toFixed(2)}) 越出展台`)
}
assert(roadPoly.length > 8 && sidewalkPoly.length > 8, '轮廓点太少（圆弧可能没生成）')
// 车道：三段直路都在路面内；外角被圆角切掉；内角被圆角填进来
assert(insidePolygon(roadPoly, -15, 15.5), '车道：-x 段应在路面内')
assert(insidePolygon(roadPoly, 15.5, -15), '车道：-z 段应在路面内')
assert(insidePolygon(roadPoly, 15.5, 15.5), '车道：转角应连通')
assert(!insidePolygon(roadPoly, CITY_HALF - 0.35, CITY_HALF - 0.35), '车道：外角应被圆角切掉（不应是直角）')
assert(insidePolygon(roadPoly, ROAD_INNER + 1.5, ROAD_INNER + 1.5), '车道：内角应被圆角填平（不应是直角缺口）')
assert(!insidePolygon(roadPoly, 5, 5), '车道：不应侵入街区')
// 人行道：夹在车道与街区之间；内角同心圆角
const midBand = (BLOCK_EDGE + ROAD_INNER) / 2
assert(insidePolygon(sidewalkPoly, -10, midBand), '人行道：+z 段应在带内')
assert(insidePolygon(sidewalkPoly, midBand, -10), '人行道：+x 段应在带内')
assert(insidePolygon(sidewalkPoly, 7.5, 7.5), '人行道：转角应有同心圆弧（块角被圆角切出）')
assert(!insidePolygon(sidewalkPoly, 3, 3), '人行道：不应侵入街区')
assert(!insidePolygon(sidewalkPoly, 15.5, midBand), '人行道：不应侵入车道')
assert(!insidePolygon(sidewalkPoly, 5, 5), '人行道：不应覆盖街区中心')

// ── 7. 输出 SVG（俯视示意；圆角用 path 画）──
const SCALE = 18
const PAD = 26
const W = Math.round(CITY_HALF * 2 * SCALE + PAD * 2)
const px = (x: number) => PAD + (x + CITY_HALF) * SCALE
const py = (z: number) => PAD + (z + CITY_HALF) * SCALE
const svg: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${W}">`]
svg.push(`<rect width="100%" height="100%" fill="#0e1216"/>`)
const rect = (x0: number, z0: number, x1: number, z1: number, fill: string, opacity = 1) =>
  svg.push(
    `<rect x="${px(x0).toFixed(1)}" y="${py(z0).toFixed(1)}" width="${((x1 - x0) * SCALE).toFixed(1)}" height="${((z1 - z0) * SCALE).toFixed(1)}" fill="${fill}" fill-opacity="${opacity}"/>`,
  )
// 圆角 L 形路面
const ci = ROAD_INNER - ROAD_CORNER_RADIUS
const co = CITY_HALF - ROAD_OUTER_RADIUS
svg.push(
  `<path d="M ${px(-CITY_HALF)} ${py(ROAD_INNER)} L ${px(ci)} ${py(ROAD_INNER)} A ${ROAD_CORNER_RADIUS * SCALE} ${ROAD_CORNER_RADIUS * SCALE} 0 0 0 ${px(ROAD_INNER)} ${py(ci)} L ${px(ROAD_INNER)} ${py(-CITY_HALF)} L ${px(CITY_HALF)} ${py(-CITY_HALF)} L ${px(CITY_HALF)} ${py(co)} A ${ROAD_OUTER_RADIUS * SCALE} ${ROAD_OUTER_RADIUS * SCALE} 0 0 1 ${px(co)} ${py(CITY_HALF)} L ${px(-CITY_HALF)} ${py(CITY_HALF)} Z" fill="#3a4046"/>`,
)
// 圆角人行道
const sw = ROAD_INNER - ROAD_CORNER_RADIUS // 与车道同心
svg.push(
  `<path d="M ${px(-CITY_HALF)} ${py(BLOCK_EDGE)} L ${px(sw)} ${py(BLOCK_EDGE)} A ${SIDEWALK_CORNER_RADIUS * SCALE} ${SIDEWALK_CORNER_RADIUS * SCALE} 0 0 0 ${px(BLOCK_EDGE)} ${py(sw)} L ${px(BLOCK_EDGE)} ${py(-CITY_HALF)} L ${px(ROAD_INNER)} ${py(-CITY_HALF)} L ${px(ROAD_INNER)} ${py(sw)} A ${ROAD_CORNER_RADIUS * SCALE} ${ROAD_CORNER_RADIUS * SCALE} 0 0 1 ${px(sw)} ${py(ROAD_INNER)} L ${px(-CITY_HALF)} ${py(ROAD_INNER)} Z" fill="#4b5259"/>`,
)
rect(-CITY_HALF, -CITY_HALF, BLOCK_EDGE, BLOCK_EDGE, '#2b3138')
for (const b of CITY_BUILDINGS) {
  rect(b.xMin, b.zMin, b.xMax, b.zMax, b.color, 0.96)
  if (b.chamfer) {
    svg.push(
      `<polygon points="${px(b.xMax - b.chamfer)},${py(b.zMax)} ${px(b.xMax)},${py(b.zMax)} ${px(b.xMax)},${py(b.zMax - b.chamfer)}" fill="#2b3138"/>`,
    )
  }
}
for (let i = 0; i < CROSSWALK_STRIPES; i += 1) {
  const z = ROAD_INNER + 0.6 + step * (i + 0.5)
  rect(CROSSWALK_X - CROSSWALK_DEPTH / 2, z - CROSSWALK_STRIPE_WIDTH / 2, CROSSWALK_X + CROSSWALK_DEPTH / 2, z + CROSSWALK_STRIPE_WIDTH / 2, '#dfe5ec')
}
// 全息路：贴边、通长、只有两条实边线（没有虚线）
rect(HOLO_X - HOLO_WIDTH / 2, HOLO_Z_FROM, HOLO_X + HOLO_WIDTH / 2, HOLO_Z_TO, '#6fd6ff', 0.35)
svg.push(
  `<line x1="${px(HOLO_X - HOLO_WIDTH / 2)}" y1="${py(HOLO_Z_FROM)}" x2="${px(HOLO_X - HOLO_WIDTH / 2)}" y2="${py(HOLO_Z_TO)}" stroke="#a8ecff" stroke-width="3"/>`,
  `<line x1="${px(HOLO_X + HOLO_WIDTH / 2)}" y1="${py(HOLO_Z_FROM)}" x2="${px(HOLO_X + HOLO_WIDTH / 2)}" y2="${py(HOLO_Z_TO)}" stroke="#a8ecff" stroke-width="3"/>`,
)
svg.push(`<circle cx="${px(tl.x)}" cy="${py(tl.z)}" r="5" fill="#ff4d4d"/>`)
for (const l of lamps) svg.push(`<circle cx="${px(l.x)}" cy="${py(l.z)}" r="3.4" fill="#ffe6b8"/>`)
svg.push('</svg>')

writeFileSync('docs/refs/city-plan-greybox-v8.svg', svg.join('\n'))
writeFileSync(
  'docs/refs/city-plan-greybox-v8.json',
  JSON.stringify(
    {
      cityHalf: CITY_HALF,
      roadWidth: ROAD_WIDTH,
      roadInner: ROAD_INNER,
      blockEdge: BLOCK_EDGE,
      sidewalk: SIDEWALK_WIDTH,
      podiumHeight: PODIUM_HEIGHT,
      corner: {
        roadInner: ROAD_CORNER_RADIUS,
        roadOuter: ROAD_OUTER_RADIUS,
        sidewalk: SIDEWALK_CORNER_RADIUS,
      },
      crosswalk: { x: CROSSWALK_X, depth: CROSSWALK_DEPTH, stripes: CROSSWALK_STRIPES, stripeW: CROSSWALK_STRIPE_WIDTH },
      holo: { x: HOLO_X, y: HOLO_HEIGHT, width: HOLO_WIDTH, from: HOLO_Z_FROM, to: HOLO_Z_TO },
      lamp: { height: LAMP_HEIGHT, head: LAMP_HEAD },
      trafficLight: { ...tl, height: TRAFFIC_LIGHT_HEIGHT },
      buildings: CITY_BUILDINGS.map((b) => ({
        id: b.id,
        xMin: b.xMin,
        xMax: b.xMax,
        zMin: b.zMin,
        zMax: b.zMax,
        height: b.height,
        color: b.color,
        chamfer: b.chamfer ?? 0,
      })),
      lamps,
      outlines: { road: roadPoly, sidewalk: sidewalkPoly },
    },
    null,
    2,
  ),
)

console.log(problems.length === 0 ? '✓ 几何自检全部通过' : `✗ ${problems.length} 项问题:\n- ${problems.join('\n- ')}`)
console.log(
  `展台 ${CITY_HALF * 2}×${CITY_HALF * 2}；车行道 ${ROAD_WIDTH}；人行道 ${SIDEWALK_WIDTH}；街区 ${blockSize}`,
)
console.log(
  `建筑 ${CITY_BUILDINGS.length} 栋（塔 ${byId.tower.height} > 办公 ${byId.office.height} > 商业 ${byId.commercial.height}），占地比 ${((builtArea / blockArea) * 100).toFixed(0)}%`,
)
console.log(
  `圆角：车道内 ${ROAD_CORNER_RADIUS} / 外 ${ROAD_OUTER_RADIUS} / 人行道 ${SIDEWALK_CORNER_RADIUS}；路灯 ${LAMP_HEIGHT}（${(LAMP_HEIGHT / ROAD_WIDTH).toFixed(2)} 路宽）；全息路 x=${HOLO_X} 长 ${holoLen} 贴边距 ${(CITY_HALF - HOLO_X - HOLO_WIDTH / 2).toFixed(2)}`,
)
if (problems.length > 0) process.exitCode = 1
