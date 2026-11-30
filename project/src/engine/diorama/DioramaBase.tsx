import { useMemo } from 'react'
import * as THREE from 'three'
import { NOISE_GLSL } from '../shaders/noise'

/** 每条边细分段数：20 段足够贴合地形轮廓，同时保持顶点数很低 */
const EDGE_SEGMENTS = 20

interface DioramaBaseProps {
  /** 正方形半边长 */
  halfSize: number
  /** 底座顶面 y（内容以此为准放置） */
  top: number
  /** 底座底面 y */
  bottom: number
  /** 侧壁地层三色（上 → 下） */
  layers: [string, string, string]
  /**
   * 边界高度采样：给定时侧壁顶边跟随地形轮廓（山体被「切」开展示的剖面感），
   * 不给则平顶（城市/太空这类平面展台）。
   */
  silhouette?: (x: number, z: number) => number
  /** 底部光晕强度，0 关闭 */
  glow?: number
  /** 底部光晕颜色（默认取顶层地层色） */
  glowColor?: string
  /** 是否画出极淡的展箱棱线 */
  caseEdges?: boolean
  /** 展箱棱线高度（相对 top 向上） */
  caseHeight?: number
}

const STRATA_VERTEX = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
uniform float uTopMax;
uniform float uBottom;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldPos = world.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const STRATA_FRAGMENT = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

uniform float uTopMax;
uniform float uBottom;
uniform vec3 uLayer0;
uniform vec3 uLayer1;
uniform vec3 uLayer2;
uniform vec3 uLightDir;
uniform float uSeed;

${NOISE_GLSL}

void main() {
  float span = max(uTopMax - uBottom, 0.001);
  float t = clamp((vWorldPos.y - uBottom) / span, 0.0, 1.0);

  // 地层边界用 fBm 扰动，避免出现完美水平线
  float n = view_fbm(vec2(vWorldPos.x + vWorldPos.z, vWorldPos.y) * 0.16 + uSeed, 3);
  float tt = clamp(t + (n - 0.5) * 0.16, 0.0, 1.0);

  vec3 col = mix(uLayer0, uLayer1, smoothstep(0.28, 0.34, tt));
  col = mix(col, uLayer2, smoothstep(0.60, 0.66, tt));

  // 层界压暗：两条细暗线，读起来像沉积层
  float seam = smoothstep(0.018, 0.0, abs(tt - 0.31)) + smoothstep(0.018, 0.0, abs(tt - 0.63));
  col *= 1.0 - seam * 0.38;

  // 颗粒感 + 竖向冲刷纹
  float grain = view_noise(vec2(vWorldPos.x * 3.1 + vWorldPos.z * 1.7, vWorldPos.y * 1.4));
  float streak = view_noise(vec2((vWorldPos.x + vWorldPos.z) * 0.9, vWorldPos.y * 0.12));
  col *= 0.86 + grain * 0.16 + streak * 0.12;

  // 越靠下越暗（模拟展柜内部环境遮蔽）
  float ao = mix(0.24, 1.0, pow(t, 1.35));
  col *= ao;

  // 顶缘一道极淡的亮边，把「内容」与「展台」分开
  col += vec3(0.06, 0.075, 0.09) * smoothstep(0.94, 1.0, t);

  // 固定主光方向的一点方向性明暗（展台不参与场景灯光，保证四个场景观感一致）
  vec3 lightDir = normalize(uLightDir);
  float ndl = clamp(dot(normalize(vWorldNormal), lightDir), 0.0, 1.0);
  col *= 0.72 + ndl * 0.38;

  gl_FragColor = vec4(col, 1.0);
}
`

const GLOW_VERTEX = /* glsl */ `
varying vec2 vUvGlow;
void main() {
  vUvGlow = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const GLOW_FRAGMENT = /* glsl */ `
varying vec2 vUvGlow;
uniform vec3 uColor;
uniform float uIntensity;

void main() {
  vec2 c = vUvGlow - 0.5;
  float r = length(c) * 2.0;
  float falloff = pow(clamp(1.0 - r, 0.0, 1.0), 2.4);
  gl_FragColor = vec4(uColor * falloff * uIntensity, falloff * uIntensity * 0.85);
}
`

/**
 * 侧壁几何：四条边各切成 EDGE_SEGMENTS 段，每个采样点上下各一个顶点，
 * 顶边 y 由 silhouette 决定（平顶时等于 top）。
 */
function buildSkirtGeometry(
  halfSize: number,
  top: number,
  bottom: number,
  silhouette: (x: number, z: number) => number,
): THREE.BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  const indices: number[] = []
  const n = EDGE_SEGMENTS

  // 四条边：+Z、+X、−Z、−X，逆时针（从上看），保证法线朝外
  const edges: { from: [number, number]; to: [number, number]; normal: [number, number] }[] = [
    { from: [-halfSize, halfSize], to: [halfSize, halfSize], normal: [0, 1] },
    { from: [halfSize, halfSize], to: [halfSize, -halfSize], normal: [1, 0] },
    { from: [halfSize, -halfSize], to: [-halfSize, -halfSize], normal: [0, -1] },
    { from: [-halfSize, -halfSize], to: [-halfSize, halfSize], normal: [-1, 0] },
  ]

  let vertexOffset = 0
  for (const edge of edges) {
    const base = vertexOffset
    for (let i = 0; i <= n; i += 1) {
      const t = i / n
      const x = edge.from[0] + (edge.to[0] - edge.from[0]) * t
      const z = edge.from[1] + (edge.to[1] - edge.from[1]) * t
      const edgeY = Math.max(silhouette(x, z), top)
      // 上顶点
      positions.push(x, edgeY, z)
      normals.push(edge.normal[0], 0, edge.normal[1])
      // 下顶点
      positions.push(x, bottom, z)
      normals.push(edge.normal[0], 0, edge.normal[1])
    }
    // 侧面三角化：每个采样点两个顶点，拼成一条竖带
    for (let i = 0; i < n; i += 1) {
      const a = base + i * 2
      const b = a + 1
      const c = a + 2
      const d = a + 3
      // 绕序必须让法线朝外：三角形 (a,b,c) 的 (b-a)×(c-a) 指向边的外法线方向
      indices.push(a, b, c, b, d, c)
    }
    vertexOffset += (n + 1) * 2
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setIndex(indices)
  return geometry
}

/**
 * 展览箱展台（Phase 4 展示形态）：
 *   - 正方形底座，侧壁显示地层剖面（三层 + 沉积暗线 + 颗粒 + 竖向冲刷纹）
 *   - 底部一圈加法光晕，把展台从背景里「托」出来
 *   - 可选极淡的展箱棱线（12 条边），提示「这是一件被罩起来的展品」
 *
 * 展台不使用场景灯光（固定主光近似），保证四个场景的底座观感统一；
 * 内容仍按各自灯光渲染。
 */
export default function DioramaBase({
  halfSize,
  top,
  bottom,
  layers,
  silhouette,
  glow = 0.28,
  glowColor,
  caseEdges = true,
  caseHeight,
}: DioramaBaseProps) {
  const skirtGeometry = useMemo(
    () => buildSkirtGeometry(halfSize, top, bottom, silhouette ?? (() => top)),
    [halfSize, top, bottom, silhouette],
  )

  const topMax = Math.max(
    top,
    silhouette
      ? Math.max(
          silhouette(-halfSize, halfSize),
          silhouette(halfSize, halfSize),
          silhouette(halfSize, -halfSize),
          silhouette(-halfSize, -halfSize),
        )
      : top,
  )

  const strataMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: STRATA_VERTEX,
      fragmentShader: STRATA_FRAGMENT,
      uniforms: {
        uTopMax: { value: topMax },
        uBottom: { value: bottom },
        uLayer0: { value: new THREE.Color(layers[0]) },
        uLayer1: { value: new THREE.Color(layers[1]) },
        uLayer2: { value: new THREE.Color(layers[2]) },
        uLightDir: { value: new THREE.Vector3(-0.45, 0.82, 0.36).normalize() },
        uSeed: { value: 0.37 },
      },
    })
    // 只在尺寸/配色变化时重建材质（uniform 里的 topMax 也跟着 geometry 更新）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers[0], layers[1], layers[2], bottom, topMax])

  const glowMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: GLOW_VERTEX,
        fragmentShader: GLOW_FRAGMENT,
        uniforms: {
          uColor: { value: new THREE.Color(glowColor ?? layers[0]) },
          uIntensity: { value: glow },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [glowColor, layers, glow],
  )

  const caseLines = useMemo(() => {
    if (!caseEdges) return null
    const h = caseHeight ?? Math.max(halfSize * 0.42, (top - bottom) * 0.9)
    const y0 = top
    const y1 = top + h
    const s = halfSize
    const pts: number[] = []
    // 底部方框 + 顶部方框
    const corners: [number, number][] = [
      [-s, -s],
      [s, -s],
      [s, s],
      [-s, s],
    ]
    for (let i = 0; i < 4; i += 1) {
      const a = corners[i]
      const b = corners[(i + 1) % 4]
      pts.push(a[0], y0, a[1], b[0], y0, b[1])
      pts.push(a[0], y1, a[1], b[0], y1, b[1])
      pts.push(a[0], y0, a[1], a[0], y1, a[1])
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    return geometry
  }, [halfSize, top, bottom, caseEdges, caseHeight])

  return (
    <group>
      <mesh geometry={skirtGeometry} material={strataMaterial} />

      {/* 顶面：给内容当台面；比 top 略低一点，避免与场景地面共面闪烁 */}
      <mesh position={[0, top - 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[halfSize * 2, halfSize * 2]} />
        <meshStandardMaterial color="#0d1117" roughness={0.92} metalness={0.05} />
      </mesh>

      {/* 底面：从外侧看不到，补上避免从下方穿帮 */}
      <mesh position={[0, bottom - 0.02, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[halfSize * 2, halfSize * 2]} />
        <meshBasicMaterial color="#05070a" />
      </mesh>

      {glow > 0 && (
        <mesh position={[0, bottom - 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]} material={glowMaterial}>
          <planeGeometry args={[halfSize * 3.4, halfSize * 3.4]} />
        </mesh>
      )}

      {caseLines && (
        <lineSegments geometry={caseLines}>
          <lineBasicMaterial
            color={layers[0]}
            transparent
            opacity={0.16}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </lineSegments>
      )}
    </group>
  )
}
