import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { createCityBuildings, createHoloAnchors, type CityWallBuilding } from '../roadPlan'

interface CityWallsProps {
  neonIntensity: number
  quality: 'low' | 'medium' | 'high'
}

const WALL_VERTEX = /* glsl */ `
  varying vec2 vUvWall;
  varying vec3 vNormalWall;
  varying vec3 vWorld;

  void main() {
    vUvWall = uv;
    vNormalWall = normalize(mat3(modelMatrix) * normal);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

const WALL_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uNeon;
  uniform float uSeed;
  uniform float uLitRatio;
  uniform float uWarmth;
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  varying vec2 vUvWall;
  varying vec3 vNormalWall;
  varying vec3 vWorld;

  float hash21(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  }

  void main() {
    // 竖向楼身 + 横向楼板：混凝土/金属中性色，靠窗光提供信息
    float concrete = 0.055 + hash21(floor(vUvWall * vec2(9.0, 40.0))) * 0.02;
    vec3 body = vec3(concrete * 0.92, concrete, concrete * 1.12);

    // 窗格：横向 8 列、竖向按高度分楼层（每层约 3.1 单位）
    float floors = max(4.0, floor(54.0 / 3.1));
    vec2 grid = vec2(8.0, floors);
    vec2 uvScaled = vUvWall * grid;
    vec2 cell = fract(uvScaled);
    vec2 cellId = floor(uvScaled);
    float win = step(0.18, cell.x) * step(cell.x, 0.82) * step(0.26, cell.y) * step(cell.y, 0.84);

    // 亮灯：整栋比例低 + 整层成组亮/暗（真实办公楼是「几层亮着」而不是满屏星点）
    float floorBand = hash21(vec2(floor(uvScaled.y), uSeed * 37.0));
    float lit = step(1.0 - uLitRatio, hash21(cellId + uSeed * 61.7));
    lit *= mix(0.15, 1.0, step(0.45, floorBand));

    vec3 warm = vec3(1.0, 0.68, 0.36);
    vec3 cool = vec3(0.46, 0.86, 1.0);
    vec3 winColor = mix(cool, warm, uWarmth);
    vec3 color = body + win * lit * winColor * (0.9 + uNeon * 0.5);

    // 楼脚地面反光：靠近地面的一段被街灯与霓虹映亮，避免「盒子插在地上」
    float foot = 1.0 - smoothstep(0.0, 0.14, vUvWall.y);
    color += foot * vec3(0.1, 0.16, 0.22) * (0.5 + uNeon * 0.5);

    float dist = length(cameraPosition - vWorld);
    float fog = 1.0 - exp(-pow(dist * uFogDensity * 0.06, 2.0));
    color = mix(color, uFogColor, clamp(fog, 0.0, 0.85));

    gl_FragColor = vec4(color, 1.0);
  }
`

/** 创建一面「楼墙」的材质（每栋楼一份，亮灯比例与色温不同） */
function createWallMaterial(building: CityWallBuilding, neonIntensity: number) {
  const rand = building.seed
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uNeon: { value: neonIntensity },
      uSeed: { value: rand * 97.3 },
      uLitRatio: { value: building.litRatio },
      uWarmth: { value: rand },
      uFogColor: { value: new THREE.Color('#101826') },
      uFogDensity: { value: 0.012 },
    },
    vertexShader: WALL_VERTEX,
    fragmentShader: WALL_FRAGMENT,
    side: THREE.DoubleSide,
  })
}

/** 全息屏纹理：扫描线 + 同心环 + 竖条，程序化生成（不依赖字体与外部贴图） */
function createHoloTexture(seed: number): THREE.CanvasTexture {
  const w = 256
  const h = 160
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(canvas)

  ctx.fillStyle = 'rgba(6, 16, 28, 0.92)'
  ctx.fillRect(0, 0, w, h)
  // 边框
  ctx.strokeStyle = 'rgba(120, 220, 255, 0.85)'
  ctx.lineWidth = 2
  ctx.strokeRect(6, 6, w - 12, h - 12)
  // 同心环（雷达感）
  const cx = w * (0.28 + seed * 0.2)
  const cy = h * 0.52
  for (let i = 1; i <= 4; i += 1) {
    ctx.beginPath()
    ctx.arc(cx, cy, 8 + i * 11, 0, Math.PI * 2)
    ctx.strokeStyle = `rgba(90, 210, 255, ${0.65 - i * 0.11})`
    ctx.lineWidth = 1.5
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.moveTo(cx, cy - 46)
  ctx.lineTo(cx, cy + 46)
  ctx.moveTo(cx - 46, cy)
  ctx.lineTo(cx + 46, cy)
  ctx.strokeStyle = 'rgba(120, 230, 255, 0.28)'
  ctx.stroke()
  // 右侧信息条
  for (let i = 0; i < 7; i += 1) {
    const bw = 26 + ((i * 37 + seed * 100) % 60)
    ctx.fillStyle = `rgba(110, 220, 255, ${0.55 - i * 0.05})`
    ctx.fillRect(w * 0.58, 26 + i * 16, bw, 6)
  }
  // 扫描线
  for (let y = 0; y < h; y += 4) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.16)'
    ctx.fillRect(0, y, w, 1.5)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/**
 * 沿场景边缘的三栋楼（V2-C 重做）。
 *
 * 只建「朝向场景内侧的那几面墙」：另外几面永远在视野外，
 * 建出来既浪费面数又会在俯视时穿帮（看到楼的背面是空的）。
 * 每栋楼给三样信息：墙面（窗格 + 楼脚反光）、女儿墙、楼顶冠灯；
 * 再加三块全息屏挂在墙面上。
 */
export default function CityWalls({ neonIntensity, quality }: CityWallsProps) {
  void quality
  const buildings = useMemo(() => createCityBuildings(), [])
  const anchors = useMemo(() => createHoloAnchors(), [])

  const parts = useMemo(
    () =>
      buildings.map((b) => {
        const material = createWallMaterial(b, neonIntensity)
        const wallHeight = b.height
        const faces: { geometry: THREE.PlaneGeometry; position: [number, number, number]; rotationY: number }[] = []

        if (b.face === '+z' || b.face === '-z') {
          const dir = b.face === '+z' ? 1 : -1
          faces.push({
            geometry: new THREE.PlaneGeometry(b.width, wallHeight),
            position: [b.x, wallHeight / 2, b.z + (dir * b.depth) / 2],
            rotationY: dir > 0 ? 0 : Math.PI,
          })
          // 侧墙：朝场景中心的一侧也建一面试探性墙面（读得出厚度）
          const sideDir = b.x > 0 ? -1 : 1
          faces.push({
            geometry: new THREE.PlaneGeometry(b.depth, wallHeight),
            position: [b.x + (sideDir * b.width) / 2, wallHeight / 2, b.z],
            rotationY: sideDir > 0 ? Math.PI / 2 : -Math.PI / 2,
          })
        } else {
          const dir = b.face === '+x' ? 1 : -1
          faces.push({
            geometry: new THREE.PlaneGeometry(b.depth, wallHeight),
            position: [b.x + (dir * b.width) / 2, wallHeight / 2, b.z],
            rotationY: dir > 0 ? Math.PI / 2 : -Math.PI / 2,
          })
          const sideDir = b.z > 0 ? -1 : 1
          faces.push({
            geometry: new THREE.PlaneGeometry(b.width, wallHeight),
            position: [b.x, wallHeight / 2, b.z + (sideDir * b.depth) / 2],
            rotationY: sideDir > 0 ? 0 : Math.PI,
          })
        }

        return { building: b, material, faces }
      }),
    [buildings, neonIntensity],
  )

  const parapetMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#1b2330',
        roughness: 0.6,
        metalness: 0.35,
        emissive: new THREE.Color('#0d1826'),
        emissiveIntensity: 0.4,
      }),
    [],
  )

  const holoTextures = useMemo(() => anchors.map((a) => createHoloTexture(a.seed)), [anchors])

  useEffect(
    () => () => {
      parts.forEach((p) => {
        p.material.dispose()
        p.faces.forEach((f) => f.geometry.dispose())
      })
      parapetMaterial.dispose()
      holoTextures.forEach((t) => t.dispose())
    },
    [parts, parapetMaterial, holoTextures],
  )

  return (
    <group>
      {parts.map(({ building, material, faces }, bi) => (
        <group key={bi}>
          {faces.map((f, i) => (
            <mesh
              key={i}
              geometry={f.geometry}
              material={material}
              position={f.position}
              rotation={[0, f.rotationY, 0]}
              castShadow
            />
          ))}
          {/* 女儿墙：楼顶一圈薄板，给轮廓一个收口 */}
          <mesh
            position={[building.x, building.height + 0.28, building.z]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[building.width + 0.6, 0.56, building.depth + 0.6]} />
            <primitive object={parapetMaterial} attach="material" />
          </mesh>
        </group>
      ))}

      {/* 全息屏：挂在墙面上的自发光平面，加法混合 + 轻微闪烁 */}
      {anchors.map((a, i) => {
        const b = buildings[a.building]
        if (!b) return null
        const dir = b.face === '+z' || b.face === '-z' ? (b.face === '+z' ? 1 : -1) : 0
        const x = dir === 0 ? b.x + ((b.face === '+x' ? 1 : -1) * b.width) / 2 : b.x - b.width / 2 + a.u * b.width
        const z = dir === 0 ? b.z - b.depth / 2 + a.u * b.depth : b.z + (dir * b.depth) / 2
        const ry = dir === 0 ? (b.face === '+x' ? Math.PI / 2 : -Math.PI / 2) : dir > 0 ? 0 : Math.PI
        const y = 3 + a.v * b.height * 0.7
        return (
          <mesh key={`holo-${i}`} position={[x, y, z]} rotation={[0, ry, 0]}>
            <planeGeometry args={[a.width, a.height]} />
            <meshBasicMaterial
              map={holoTextures[i]}
              transparent
              opacity={0.75}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        )
      })}
    </group>
  )
}
