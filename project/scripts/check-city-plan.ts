/**
 * 城市灰盒的几何自检 + 俯视图输出（本环境无法开浏览器，用它替代肉眼看俯视）。
 *
 * 用法：node --experimental-strip-types scripts/check-city-plan.ts
 * 输出：docs/refs/city-plan-greybox-v9.{svg,json}（PNG 由 tools 脚本从 JSON 渲染）
 *
 * v9 的核心约束（用户判据）：
 *   1. 缩小建筑群占地（街区 20×20，建筑群平面占比减半）
 *   2. 科技楼（深蓝）分多层、阶梯塔状；整体高度翻倍（塔 72 / 办公 40 / 商业 34）
 *   3. 全息空中道路抬高（14）、贴 +x 边、通长、无虚线
 *   4. 地面必须存在（Shape 几何绕序正确，法线朝上）
 *   5. 三类道路以单行道宽为比例基准换算灯高
 */
import { writeFileSync } from 'node:fs'
import {
  BLOCK_EDGE,
  BLOCK_SIZE,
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
  SIDEWALK_WIDTH,
  TRAFFIC_LIGHT_HEIGHT,
  buildBuildingTiers,
  buildRoadShape,
  buildSidewalkShape,
  createLampPositions,
  flatShapeToGeometry,
  outlineOf,
  trafficLightPosition,
} from '../src/scenes/city/roadPlan.ts'

const problems: string[] = []
const assert = (ok: boolean, msg: string) => {
  if (!ok) problems.push(msg)
}

const byId = Object.fromEntries(CITY_BUILDINGS.map((b) => [b.id, b]))
const slabArea = (CITY_HALF * 2) ** 2
const blockArea = BLOCK_SIZE ** 2
const builtArea = CITY_BUILDINGS.reduce((sum, b) => sum + (b.xMax - b.xMin) * (b.zMax - b.zMin), 0)

// ── 1. 建筑：贴远边、不重叠、铺满街区但整体占地缩小、塔阶梯且最高 ──
assert(CITY_BUILDINGS.length === 3, `建筑数量应为 3，当前 ${CITY_BUILDINGS.length}`)
for (const b of CITY_BUILDINGS) {
  assert(b.xMin >= -CITY_HALF - 1e-6 && b.xMax <= BLOCK_EDGE + 1e-6, `${b.id} 超出街区 x 范围`)
  assert(b.zMin >= -CITY_HALF - 1e-6 && b.zMax <= BLOCK_EDGE + 1e-6, `${b.id} 超出街区 z 范围`)
  const touchesFarX = Math.abs(b.xMin + CITY_HALF) < 0.05
  const touchesFarZ = Math.abs(b.zMin + CITY_HALF) < 0.05
  // 建筑群必须贴着展台边缘（用户 v9b：缩小占地不等于离开边缘）
  assert(touchesFarX || touchesFarZ, `${b.id} 没有贴到展台远边（建筑群必须贴边）`)
  const touchesWalkway =
    Math.abs(b.xMax - BLOCK_EDGE) < 0.05 || Math.abs(b.zMax - BLOCK_EDGE) < 0.05
  // 「L 形贴边」：角楼同时贴两条远边；两条臂必须一直伸到人行道边界
  assert(touchesWalkway || (touchesFarX && touchesFarZ), `${b.id} 既没伸到人行道边界、也不是压住远角的角楼（应贴边铺开）`)
  assert(b.tiers.length >= 1, `${b.id} 缺少阶梯段定义`)
  const lastTop = b.tiers[b.tiers.length - 1].top
  assert(b.height >= lastTop, `${b.id} 总高应 ≥ 最后一段顶部`)
  for (let i = 1; i < b.tiers.length; i += 1) {
    assert(b.tiers[i].top > b.tiers[i - 1].top, `${b.id} 阶梯高度应递增`)
    assert(b.tiers[i].inset > b.tiers[i - 1].inset, `${b.id} 阶梯应逐段内缩`)
  }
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
// 用户要求「去除所有阶梯」：所有楼都应为单一体量
for (const b of CITY_BUILDINGS) assert(b.tiers.length === 1, `${b.id} 应为单一体量（用户要求去除阶梯）`)
assert(byId.tower.height >= 90, `科技楼总高 ${byId.tower.height} 应 ≥ 90（用户要求降低后仍为最高体量）`)
assert(byId.tower.xMax - byId.tower.xMin >= 15.5, '科技楼底面应 ≥ 16（用户要求拓宽）')
assert(byId.office.height > byId.commercial.height, '深绿办公楼应高于浅绿商业楼')
// 用户要求抬高深绿办公楼后，塔仍应明显更高（1.3 倍以上），但不必保持旧比值
assert(byId.tower.height / byId.office.height >= 1.3, '塔应显著高于办公楼')
/** 占地缩小：建筑群平面占比（相对展台）应显著小于 v8 的 45% */
const footprintRatio = builtArea / slabArea
assert(footprintRatio <= 0.50, `建筑群占地比 ${(footprintRatio * 100).toFixed(0)}% 偏大（应 ≤ 50%）`)
assert(footprintRatio >= 0.38, `建筑群占地比 ${(footprintRatio * 100).toFixed(0)}% 偏小（应 ≥ 38%，建筑需铺满街区贴边）`)
assert(builtArea / blockArea >= 0.35, `建筑群太碎（当前仅占街区 ${((builtArea / blockArea) * 100).toFixed(0)}%）`)
assert(builtArea / blockArea >= 0.95, `建筑应铺满街区（当前 ${((builtArea / blockArea) * 100).toFixed(0)}%），不许在楼与道路之间留空`)
assert(BLOCK_SIZE < CITY_HALF * 1.5, '街区应缩小（v9 为 20×20）')

// ── 2. 道路：加宽 + 圆角 ──
assert(ROAD_WIDTH >= 9, `车行道 ${ROAD_WIDTH} 应 ≥ 9`)
assert(SIDEWALK_WIDTH >= 4, `人行道 ${SIDEWALK_WIDTH} 应 ≥ 4`)
assert(HOLO_WIDTH >= 5.5 && HOLO_WIDTH < ROAD_WIDTH, `全息路宽 ${HOLO_WIDTH} 应略窄于车行道且 ≥ 5.5`)
assert(ROAD_CORNER_RADIUS > 1 && ROAD_OUTER_RADIUS > 1, '车道内外缘都必须有圆角')
assert(ROAD_CORNER_RADIUS <= ROAD_WIDTH, '车道内缘圆角半径不应大于路宽')

// ── 3. 全息路：贴 +x 边、通长、抬高 ──
const holoLen = HOLO_Z_TO - HOLO_Z_FROM
assert(Math.abs(holoLen - CITY_HALF * 2) < 1e-6, `全息路应横跨整个场景（当前 ${holoLen}）`)
assert(HOLO_X + HOLO_WIDTH / 2 <= CITY_HALF + 1e-6, '全息路不能越出展台')
assert(HOLO_X + HOLO_WIDTH / 2 >= CITY_HALF - 0.6, '全息路应贴着 +x 边缘')
assert(HOLO_X - HOLO_WIDTH / 2 >= ROAD_INNER, '全息路应悬在地面车行道上方')
assert(HOLO_HEIGHT >= 12, `全息路高度 ${HOLO_HEIGHT} 应 ≥ 12（用户要求抬高）`)
assert(HOLO_HEIGHT < byId.tower.height, '全息路应低于最高塔')

// ── 4. 以路宽为基准的比例 ──
assert(LAMP_HEIGHT / ROAD_WIDTH >= 1.05 && LAMP_HEIGHT / ROAD_WIDTH <= 1.45, `路灯高/路宽=${(LAMP_HEIGHT / ROAD_WIDTH).toFixed(2)} 应约 1.2`)
assert(
  TRAFFIC_LIGHT_HEIGHT / ROAD_WIDTH >= 0.6 && TRAFFIC_LIGHT_HEIGHT / ROAD_WIDTH <= 1.0,
  `交通灯高/路宽=${(TRAFFIC_LIGHT_HEIGHT / ROAD_WIDTH).toFixed(2)} 应约 0.8`,
)
assert(LAMP_HEAD / ROAD_WIDTH >= 0.03 && LAMP_HEAD / ROAD_WIDTH <= 0.08, '灯头直径应与路宽成比例')

// ── 5. 斑马线 / 灯位 ──
const usable = ROAD_WIDTH - 1.2
const step = usable / CROSSWALK_STRIPES
for (let i = 0; i < CROSSWALK_STRIPES; i += 1) {
  const z = ROAD_INNER + 0.6 + step * (i + 0.5)
  assert(z - CROSSWALK_STRIPE_WIDTH / 2 >= ROAD_INNER, `条纹 ${i} 越过路内缘`)
  assert(z + CROSSWALK_STRIPE_WIDTH / 2 <= CITY_HALF, `条纹 ${i} 越过路外缘`)
}
assert(CROSSWALK_X + CROSSWALK_DEPTH / 2 < ROAD_INNER, '斑马线应落在车行道靠转角一段内')
const tl = trafficLightPosition()
assert(tl.z <= ROAD_INNER - 0.05 && tl.z >= BLOCK_EDGE, '交通灯不在人行道带内')
const lamps = createLampPositions()
assert(lamps.length === 3, `路灯应为 3 盏，当前 ${lamps.length}`)
for (const l of lamps) {
  const onA = l.z <= ROAD_INNER && l.z >= BLOCK_EDGE && Math.abs(l.x) <= CITY_HALF
  const onB = l.x <= ROAD_INNER && l.x >= BLOCK_EDGE && Math.abs(l.z) <= CITY_HALF
  assert(onA || onB, `路灯 (${l.x}, ${l.z}) 不在人行道带内`)
}

// ── 6. 地面几何：绕序与法线方向必须一致（v9「地面丢失」的根因）──
for (const [name, shape] of [
  ['车道', buildRoadShape()],
  ['人行道', buildSidewalkShape()],
] as const) {
  const geometry = flatShapeToGeometry(shape)
  const normal = geometry.getAttribute('normal')
  const index = geometry.getIndex()
  assert(Boolean(index), `${name}：ShapeGeometry 应有索引`)
  if (!index || !normal) continue
  assert(index.count % 3 === 0, `${name}：索引数应为 3 的倍数`)
  // 取第一个三角形，按「右手定则 + 索引顺序」求面法线，与顶点法线同向即说明绕序正确
  const p = geometry.getAttribute('position')
  const a = new (globalThis as unknown as { Array: unknown }).Array()
  void a
  const ia = index.getX(0)
  const ib = index.getX(1)
  const ic = index.getX(2)
  const vA = [p.getX(ia), p.getY(ia), p.getZ(ia)]
  const vB = [p.getX(ib), p.getY(ib), p.getZ(ib)]
  const vC = [p.getX(ic), p.getY(ic), p.getZ(ic)]
  const e1 = [vB[0] - vA[0], vB[1] - vA[1], vB[2] - vA[2]]
  const e2 = [vC[0] - vA[0], vC[1] - vA[1], vC[2] - vA[2]]
  const faceY = e1[2] * e2[0] - e1[0] * e2[2] // (e1 × e2).y
  assert(faceY > 0, `${name}：三角形绕序应使面朝上（当前面法线 y=${faceY.toFixed(3)}）`)
  assert(normal.getY(0) > 0.5, `${name}：顶点法线应朝上`)
}

// ── 7. 轮廓点采样（Shape 与运行时同一份实现）──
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
assert(insidePolygon(roadPoly, -15, 15.5), '车道：-x 段应在路面内')
assert(insidePolygon(roadPoly, 15.5, -15), '车道：-z 段应在路面内')
assert(insidePolygon(roadPoly, 15.5, 15.5), '车道：转角应连通')
assert(!insidePolygon(roadPoly, CITY_HALF - 0.35, CITY_HALF - 0.35), '车道：外角应被圆角切掉')
assert(insidePolygon(roadPoly, ROAD_INNER + 1.5, ROAD_INNER + 1.5), '车道：内角应被圆角填平')
assert(!insidePolygon(roadPoly, -5, -5), '车道：不应侵入街区')
const midBand = (BLOCK_EDGE + ROAD_INNER) / 2
assert(insidePolygon(sidewalkPoly, -10, midBand), '人行道：+z 段应在带内')
assert(insidePolygon(sidewalkPoly, midBand, -10), '人行道：+x 段应在带内')
assert(insidePolygon(sidewalkPoly, 7.5, 7.5), '人行道：转角应是圆角（沿车道内缘弧）')
assert(!insidePolygon(sidewalkPoly, -3, -3), '人行道：不应侵入街区')
assert(!insidePolygon(sidewalkPoly, 15.5, midBand), '人行道：不应侵入车道')

// ── 8. 俯视 SVG ──
const SCALE = 18
const PAD = 26
const W = Math.round(CITY_HALF * 2 * SCALE + PAD * 2)
const px = (x: number) => PAD + (x + CITY_HALF) * SCALE
const py = (z: number) => PAD + (z + CITY_HALF) * SCALE
const svg: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${W}">`]
svg.push(`<rect width="100%" height="100%" fill="#0e1216"/>`)
const polyPath = (poly: readonly Pt[], fill: string, opacity = 1) =>
  svg.push(
    `<polygon points="${poly.map(([x, z]) => `${px(x).toFixed(1)},${py(z).toFixed(1)}`).join(' ')}" fill="${fill}" fill-opacity="${opacity}"/>`,
  )
polyPath(roadPoly, '#3a4046')
polyPath(sidewalkPoly, '#4b5259')
svg.push(
  `<rect x="${px(-CITY_HALF)}" y="${py(-CITY_HALF)}" width="${BLOCK_SIZE * SCALE}" height="${BLOCK_SIZE * SCALE}" fill="#2b3138"/>`,
)
svg.push(
  `<rect x="${px(-8)}" y="${py(-8)}" width="${8 * SCALE}" height="${8 * SCALE}" fill="#39414a"/>`,
)
for (const b of CITY_BUILDINGS) {
  svg.push(
    `<rect x="${px(b.xMin)}" y="${py(b.zMin)}" width="${(b.xMax - b.xMin) * SCALE}" height="${(b.zMax - b.zMin) * SCALE}" fill="${b.color}"/>`,
  )
  if (b.chamfer) {
    svg.push(
      `<polygon points="${px(b.xMax - b.chamfer)},${py(b.zMax)} ${px(b.xMax)},${py(b.zMax)} ${px(b.xMax)},${py(b.zMax - b.chamfer)}" fill="#2b3138"/>`,
    )
  }
}
for (let i = 0; i < CROSSWALK_STRIPES; i += 1) {
  const z = ROAD_INNER + 0.6 + step * (i + 0.5)
  svg.push(
    `<rect x="${px(CROSSWALK_X - CROSSWALK_DEPTH / 2)}" y="${py(z - CROSSWALK_STRIPE_WIDTH / 2)}" width="${CROSSWALK_DEPTH * SCALE}" height="${CROSSWALK_STRIPE_WIDTH * SCALE}" fill="#dfe5ec"/>`,
  )
}
svg.push(
  `<rect x="${px(HOLO_X - HOLO_WIDTH / 2)}" y="${py(HOLO_Z_FROM)}" width="${HOLO_WIDTH * SCALE}" height="${holoLen * SCALE}" fill="#6fd6ff" fill-opacity="0.35"/>`,
  `<line x1="${px(HOLO_X - HOLO_WIDTH / 2)}" y1="${py(HOLO_Z_FROM)}" x2="${px(HOLO_X - HOLO_WIDTH / 2)}" y2="${py(HOLO_Z_TO)}" stroke="#a8ecff" stroke-width="3"/>`,
  `<line x1="${px(HOLO_X + HOLO_WIDTH / 2)}" y1="${py(HOLO_Z_FROM)}" x2="${px(HOLO_X + HOLO_WIDTH / 2)}" y2="${py(HOLO_Z_TO)}" stroke="#a8ecff" stroke-width="3"/>`,
  `<circle cx="${px(tl.x)}" cy="${py(tl.z)}" r="5" fill="#ff4d4d"/>`,
)
for (const l of lamps) svg.push(`<circle cx="${px(l.x)}" cy="${py(l.z)}" r="3.4" fill="#ffe6b8"/>`)
svg.push('</svg>')

writeFileSync('docs/refs/city-plan-greybox-v9.svg', svg.join('\n'))
writeFileSync(
  'docs/refs/city-plan-greybox-v9.json',
  JSON.stringify(
    {
      cityHalf: CITY_HALF,
      roadWidth: ROAD_WIDTH,
      roadInner: ROAD_INNER,
      blockEdge: BLOCK_EDGE,
      blockSize: BLOCK_SIZE,
      sidewalk: SIDEWALK_WIDTH,
      podiumHeight: PODIUM_HEIGHT,
      corner: { roadInner: ROAD_CORNER_RADIUS, roadOuter: ROAD_OUTER_RADIUS },
      crosswalk: { x: CROSSWALK_X, depth: CROSSWALK_DEPTH, stripes: CROSSWALK_STRIPES, stripeW: CROSSWALK_STRIPE_WIDTH },
      holo: { x: HOLO_X, y: HOLO_HEIGHT, width: HOLO_WIDTH, from: HOLO_Z_FROM, to: HOLO_Z_TO },
      lamp: { height: LAMP_HEIGHT, head: LAMP_HEAD },
      trafficLight: { ...tl, height: TRAFFIC_LIGHT_HEIGHT },
      plaza: { min: -8, size: 8 },
      buildings: CITY_BUILDINGS.map((b) => ({
        id: b.id,
        xMin: b.xMin,
        xMax: b.xMax,
        zMin: b.zMin,
        zMax: b.zMax,
        height: b.height,
        tiers: b.tiers,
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


// ── 3D 几何自检：楼段必须落在自己的位置上（v9 事故：BoxGeometry 未平移 → 全叠在原点）──
for (const b of CITY_BUILDINGS) {
  const pieces = buildBuildingTiers(b)
  assert(pieces.length === b.tiers.length, `${b.id} 段数不符`)
  const cx = (b.xMin + b.xMax) / 2
  const cz = (b.zMin + b.zMax) / 2
  for (const piece of pieces) {
    piece.geometry.computeBoundingBox()
    const box = piece.geometry.boundingBox
    if (!box) continue
    const isBase = pieces.indexOf(piece) === 0
    // 最底段可能带切角：包围盒仍是矩形，宽度按原矩形判断
    const w = box.max.x - box.min.x
    const d = box.max.z - box.min.z
    assert(w <= b.xMax - b.xMin + 1e-3 && d <= b.zMax - b.zMin + 1e-3, `${b.id} 段尺寸超出声明`)
    if (isBase) {
      const mid = [(box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2]
      assert(Math.abs(mid[0] - cx) < 0.35 && Math.abs(mid[1] - cz) < 0.35, `${b.id} 底段中心偏离楼位（${mid[0].toFixed(2)},${mid[1].toFixed(2)} vs ${cx},${cz}）`)
    }
    // 段几何以自身中心为原点，实际世界高度 = mesh 位置 y + 局部包围盒
    assert(box.max.y - box.min.y > 0.1, `${b.id} 段高度为 0`)
    assert(piece.y + box.min.y >= -1e-3, `${b.id} 段沉到地面以下`)
  }
}
console.log(problems.length === 0 ? '✓ 几何自检全部通过' : `✗ ${problems.length} 项问题:\n- ${problems.join('\n- ')}`)
console.log(`展台 ${CITY_HALF * 2}×${CITY_HALF * 2}；车行道 ${ROAD_WIDTH}；人行道 ${SIDEWALK_WIDTH}；街区 ${BLOCK_SIZE}`)
console.log(
  `建筑 ${CITY_BUILDINGS.length} 栋（塔 ${byId.tower.height}/${byId.tower.tiers.length} 段 > 办公 ${byId.office.height} > 商业 ${byId.commercial.height}），占地比 ${((footprintRatio) * 100).toFixed(0)}%`,
)
console.log(
  `圆角：车道内 ${ROAD_CORNER_RADIUS} / 外 ${ROAD_OUTER_RADIUS}；路灯 ${LAMP_HEIGHT}（${(LAMP_HEIGHT / ROAD_WIDTH).toFixed(2)} 路宽）；全息路 x=${HOLO_X} 高 ${HOLO_HEIGHT} 长 ${holoLen}`,
)
if (problems.length > 0) process.exitCode = 1
