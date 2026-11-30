import { useMemo } from 'react'
import * as THREE from 'three'
import { NOISE_GLSL } from '../shaders/noise'

/** 每条边细分段数：20 段足够贴合地形轮廓，同时保持顶点数很低 */
const EDGE_SEGMENTS = 20

interface DioramaBaseProps {
  /** 场景底座正方形半边长（内容按它缩放） */
  halfSize: number
  /** 场景底座顶面 y（地形最低点附近） */
  top: number
  /** 场景底座底面 y；与 top 的差就是「切片厚度」，保持很薄 */
  bottom: number
  /** 展示平台比场景底座宽出的边距 */
  platformMargin: number
  /** 展示平台厚度 */
  platformHeight: number
  /** 场景底座侧壁地层三色（上 → 下） */
  layers: [string, string, string]
  /**
   * 边界高度采样：给定时侧壁顶边跟随地形轮廓（山体被「切」开展示的剖面感），
   * 不给则平顶（城市 / 太空这类平面展台）。
   */
  silhouette?: (x: number, z: number) => number
  /** 底部光晕强度，0 关闭 */
  glow?: number
  /** 平台光晕 / 棱线颜色（默认取顶层地层色） */
  glowColor?: string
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

  // 越靠下越暗（模拟展示台内部环境遮蔽）
  float ao = mix(0.30, 1.0, pow(t, 1.35));
  col *= ao;

  // 顶缘一道极淡的亮边，把「内容」与「展台」分开
  col += vec3(0.06, 0.075, 0.09) * smoothstep(0.94, 1.0, t);

  // 固定主光方向的一点方向性明暗（展台不参与场景灯光，保证四个场景观感一致）
  vec3 lightDir = normalize(uLightDir);
  float ndl = clamp(dot(normalize(vWorldNormal), lightDir), 0.0, 1.0);
  col *= 0.74 + ndl * 0.34;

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

/** 展示平台顶面 / 底面方框线，用于勾出平台的硬边（很淡的一条亮线） */
function buildPlatformRim(halfWidth: number, y: number, inset = 0): THREE.BufferGeometry {
  const s = halfWidth - inset
  const corners: [number, number][] = [
    [-s, -s],
    [s, -s],
    [s, s],
    [-s, s],
  ]
  const pts: number[] = []
  for (let i = 0; i < 4; i += 1) {
    const a = corners[i]
    const b = corners[(i + 1) % 4]
    pts.push(a[0], y, a[1], b[0], y, b[1])
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
  return geometry
}

/**
 * 手办式双层展台（Phase 4 展示形态）：
 *   - 下层「展示平台」：薄而略宽的方板（微收底 + 平直硬边 + 一圈很淡的棱线），
 *     像手办底座的亚克力台面，不参与地形；
 *   - 上层「场景底座」：很薄的切片，侧壁是地层剖面，顶边跟随地形轮廓（山体被切开）；
 *   - 平台底部一圈加法光晕，把整件展品从背景里「托」起来。
 *
 * 展台不使用场景灯光（固定主光近似），保证四个场景的底座观感统一；
 * 内容仍按各自灯光渲染。
 */
export default function DioramaBase({
  halfSize,
  top,
  bottom,
  platformMargin,
  platformHeight,
  layers,
  silhouette,
  glow = 0.28,
  glowColor,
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
    // 只在尺寸 / 配色变化时重建材质（uniform 里的 topMax 也跟着 geometry 更新）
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

  const platformTop = halfSize + platformMargin
  const platformBottom = platformTop * 0.94
  const platformTopY = bottom
  const platformBottomY = bottom - platformHeight
  // 4 边的圆柱 = 正方形棱柱；半径 = 半对角线
  const rimGeometry = useMemo(
    () => buildPlatformRim(platformTop, platformTopY + 0.004, 0.001),
    [platformTop, platformTopY],
  )

  return (
    <group>
      {/* 场景底座：薄切片 + 地层剖面侧壁 */}
      <mesh geometry={skirtGeometry} material={strataMaterial} />

      {/* 切片顶面：给内容当台面；比 top 略低，避免与地形共面闪烁 */}
      <mesh position={[0, top - 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[halfSize * 2, halfSize * 2]} />
        <meshStandardMaterial color="#0d1117" roughness={0.92} metalness={0.05} />
      </mesh>

      {/* 切片底面：从外侧看不到，补上避免从下方穿帮 */}
      <mesh position={[0, bottom - 0.02, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[halfSize * 2, halfSize * 2]} />
        <meshBasicMaterial color="#05070a" />
      </mesh>

      {/* 展示平台：薄方板，微收底，深色哑光 + 一点金属高光 */}
      <mesh position={[0, (platformTopY + platformBottomY) / 2, 0]} rotation={[0, Math.PI / 4, 0]}>
        <cylinderGeometry
          args={[platformTop * Math.SQRT2, platformBottom * Math.SQRT2, platformHeight, 4, 1]}
        />
        <meshStandardMaterial color="#0a0d12" roughness={0.46} metalness={0.3} flatShading />
      </mesh>

      {/* 平台顶面一圈极淡的棱线，勾出硬边 */}
      <lineSegments geometry={rimGeometry}>
        <lineBasicMaterial
          color={glowColor ?? layers[0]}
          transparent
          opacity={0.22}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </lineSegments>

      {glow > 0 && (
        <mesh
          position={[0, platformBottomY - 0.06, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          material={glowMaterial}
        >
          <planeGeometry args={[platformTop * 4.6, platformTop * 4.6]} />
        </mesh>
      )}
    </group>
  )
}
