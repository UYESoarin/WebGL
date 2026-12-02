import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Quality } from '../../../types/scene'
import { BLOCK_EDGE, CITY_HALF, HOLO_HEIGHT, HOLO_WIDTH, HOLO_X, X0 } from '../roadPlan'

/**
 * 空中螺旋轨道（全息制式）。
 *
 * 用户 m08066：「删除旧轨道，螺旋轨道面应该平行于地面，且全息材质」
 *   · 旧轨道 = 原先贴 +x 边缘、沿 z 通长的那块平面全息板（已从 CityGreybox 删除）；
 *   · 平行于地面 = 桥面不再做侧倾/仰俯，截面永远水平（只沿路径爬升），
 *     所以每个采样点的「横向」用世界水平向量算，法线恒为 +y；
 *   · 全息材质 = 加法混合的半透明光带 + 沿轨道流动的扫描条纹 + 边缘亮线，
 *     不做 PBR、不投影、不写深度。
 *
 * 路径：贴 +x 车道中段的**相切点**（z = 街区中心 z）离开车道后，
 * 以街区中心为圆心盘旋 1.5 圈，半径 23.05 → 22.6、高度 14.2 → 100（smoothstep）。
 * 相切保证桥面离开车道时没有折点（曲率从 0 连续增长）。
 */

const SPIRAL_CX = (X0 + BLOCK_EDGE) / 2
const SPIRAL_CZ = (X0 + BLOCK_EDGE) / 2
const RUNWAY_Y = HOLO_HEIGHT + 0.2
const DEPART_Z = SPIRAL_CZ
const SPIRAL_R_FROM = HOLO_X - SPIRAL_CX
/** 第一段（塔脚到塔顶）的收拢终点半径：内缘 4 半宽后仍>街区远角 17.68 */
const SPIRAL_R_LOWER = 22.8
/** 收拢段的终点半径：绕街区盘成一个小圈 */
const SPIRAL_R_TOP = 7
/** 收拢段起点高度 / 顶点高度（整体压低，只比商业楼高一点） */
const SPIRAL_Y_MID = 90
const SPIRAL_Y_TO = 98
const SPIRAL_TURNS = 2
/** 收拢段起始角：630° = 270°，正好落在 +x/−z 的低层商业楼一侧 */
const TAPER_DEG = 630

const DECK_HALF_WIDTH = HOLO_WIDTH / 2
const SAMPLES = 560

const HOLO_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const HOLO_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vUv;

  // 细横向分隔：每 4 个单位一条
  float lanes(float v, float period) {
    float f = abs(fract(v / period) - 0.5) * 2.0;
    return 1.0 - smoothstep(0.94, 1.0, f);
  }

  void main() {
    float across = vUv.x;
    float along = vUv.y;

    // 中心亮带 + 两侧虚化
    float core = 1.0 - smoothstep(0.0, 0.62, abs(across - 0.5) * 2.0);
    // 边缘线
    float edge = smoothstep(0.44, 0.5, abs(across - 0.5) * 2.0);

    // 沿轨道流动的扫描条
    float scan = smoothstep(0.86, 1.0, fract(along * 0.06 - uTime * 0.22));
    // 网格：纵向分格 + 横向中线
    float grid = lanes(along, 3.6) * 0.35 + lanes(across, 1.0) * 0.5;

    // 全息闪烁（低频，避免噪点）
    float flicker = 0.92 + 0.08 * sin(uTime * 6.0 + along * 0.7);

    float glow = (0.10 + core * 0.24 + grid * 0.16 + scan * 0.55) * flicker;
    vec3 col = uColor * (0.55 + edge * 1.5 + scan * 1.2);
    float alpha = clamp(glow * 0.85 + edge * 0.35, 0.0, 0.9) * uOpacity;

    gl_FragColor = vec4(col, alpha);
  }
`

interface TrackBuild {
  curve: THREE.CatmullRomCurve3
  ribbon: THREE.BufferGeometry
  edgeLeft: THREE.BufferGeometry
  edgeRight: THREE.BufferGeometry
}

function buildPath(): { curve: THREE.CatmullRomCurve3; centers: THREE.Vector3[] } {
  const cores: THREE.Vector3[] = []

  // ① 起跑段：与新轨道同高的直线段（旧的全息板已删，这里就是轨道本体）
  const runwayFrom = -CITY_HALF
  for (let i = 0; i <= 40; i += 1) {
    const t = i / 40
    cores.push(new THREE.Vector3(HOLO_X, RUNWAY_Y, runwayFrom + (DEPART_Z - runwayFrom) * t))
  }

  // ② 螺旋段：平行于地面，只沿着路径爬升
  //    前段（θ 0→630°）：半径 23.05→22.8，高度 14.2→62，8 宽桥面不压街区远角；
  //    收拢段（θ 630→810°）：半径 22.8→7、高度 62→68，这一段只经过低层商业楼
  //    一侧与办公楼上方（26/52 高），所以能把整个上半部分压低而不会穿楼。
  const sweep = Math.PI * 2 * SPIRAL_TURNS
  const taperTheta = (TAPER_DEG * Math.PI) / 180
  for (let i = 1; i <= 2000; i += 1) {
    const theta = sweep * (i / 2000)
    let r: number
    let y: number
    if (theta <= taperTheta) {
      const k = theta / taperTheta
      const eased = k * k * (3 - 2 * k)
      r = SPIRAL_R_FROM + (SPIRAL_R_LOWER - SPIRAL_R_FROM) * eased
      y = RUNWAY_Y + (SPIRAL_Y_MID - RUNWAY_Y) * eased
    } else {
      const k = Math.min(1, (theta - taperTheta) / (sweep - taperTheta))
      const eased = k * k * (3 - 2 * k)
      r = SPIRAL_R_LOWER + (SPIRAL_R_TOP - SPIRAL_R_LOWER) * eased
      y = SPIRAL_Y_MID + (SPIRAL_Y_TO - SPIRAL_Y_MID) * eased
    }
    cores.push(new THREE.Vector3(SPIRAL_CX + Math.cos(theta) * r, y, SPIRAL_CZ + Math.sin(theta) * r))
  }

  // 去掉重合点，避免 CatmullRom 在零长度段上求切线
  const dedup: THREE.Vector3[] = [cores[0]]
  for (const p of cores.slice(1)) {
    if (p.distanceTo(dedup[dedup.length - 1]) > 1e-4) dedup.push(p)
  }

  const curve = new THREE.CatmullRomCurve3(dedup, false, 'centripetal', 0.5)
  const centers: THREE.Vector3[] = []
  for (let i = 0; i < SAMPLES; i += 1) {
    centers.push(curve.getPointAt(i / (SAMPLES - 1)))
  }
  return { curve, centers }
}

/**
 * 水平截面光带：横向永远是世界水平的，法线恒为 +y，
 * 所以桥面「平行于地面」；沿路只改变位置与高度，不产生侧倾/仰俯。
 */
function buildRibbon(curve: THREE.CatmullRomCurve3, centers: THREE.Vector3[]): TrackBuild {
  const up = new THREE.Vector3(0, 1, 0)
  const tangent = new THREE.Vector3()
  const side = new THREE.Vector3()

  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const leftEdge: THREE.Vector3[] = []
  const rightEdge: THREE.Vector3[] = []

  let travelled = 0
  for (let i = 0; i < centers.length; i += 1) {
    const p = centers[i]
    if (i > 0) travelled += p.distanceTo(centers[i - 1])
    const a = centers[Math.max(0, i - 1)]
    const b = centers[Math.min(centers.length - 1, i + 1)]
    tangent.subVectors(b, a)
    if (tangent.lengthSq() < 1e-12) tangent.set(0, 0, 1)
    tangent.normalize()
    side.crossVectors(tangent, up)
    if (side.lengthSq() < 1e-8) side.set(1, 0, 0)
    side.normalize().multiplyScalar(DECK_HALF_WIDTH)

    const l = new THREE.Vector3(p.x - side.x, p.y, p.z - side.z)
    const r = new THREE.Vector3(p.x + side.x, p.y, p.z + side.z)
    leftEdge.push(l)
    rightEdge.push(r)

    positions.push(l.x, l.y, l.z, r.x, r.y, r.z)
    const v = travelled * 0.25
    uvs.push(0, v, 1, v)
  }

  for (let i = 0; i < centers.length - 1; i += 1) {
    const a = i * 2
    const b = (i + 1) * 2
    indices.push(a, a + 1, b + 1, a, b + 1, b)
  }

  const ribbon = new THREE.BufferGeometry()
  ribbon.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  ribbon.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  ribbon.setIndex(indices)

  return {
    curve,
    ribbon,
    edgeLeft: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(leftEdge), 340, 0.06, 5, false),
    edgeRight: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rightEdge), 340, 0.06, 5, false),
  }
}

export interface CitySkyTrackProps {
  speed?: number
  quality?: Quality
}

export default function CitySkyTrack({ speed = 1, quality = 'high' }: CitySkyTrackProps) {
  const trainRef = useRef<THREE.Group>(null)
  const progress = useRef(0.06)

  const { track, resources } = useMemo(() => {
    const { curve, centers } = buildPath()
    const built = buildRibbon(curve, centers)
    return {
      track: built,
      resources: {
        holoMat: new THREE.ShaderMaterial({
          uniforms: {
            uTime: { value: 0 },
            uOpacity: { value: 0.42 },
            uColor: { value: new THREE.Color('#5fc8e6') },
          },
          vertexShader: HOLO_VERTEX,
          fragmentShader: HOLO_FRAGMENT,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          toneMapped: false,
        }),
        edgeMat: new THREE.MeshBasicMaterial({
          color: '#8fe6f6',
          toneMapped: false,
          transparent: true,
          opacity: 0.55,
        }),
        trainBodyMat: new THREE.MeshStandardMaterial({
          color: '#dbeaf6',
          roughness: 0.24,
          metalness: 0.7,
          emissive: new THREE.Color('#2a5a7a'),
          emissiveIntensity: 0.5,
        }),
        trainWindowMat: new THREE.MeshBasicMaterial({ color: '#c8f4ff', toneMapped: false }),
        trainHeadMat: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
      },
    }
  }, [])

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05)
    resources.holoMat.uniforms.uTime.value = state.clock.elapsedTime

    progress.current = (progress.current + delta * 0.028 * Math.max(speed, 0.0001) * (quality === 'low' ? 0.7 : 1)) % 1
    const node = trainRef.current
    if (!node) return
    const u = progress.current
    const p = track.curve.getPointAt(u)
    const tangent = track.curve.getTangentAt(u)
    // 飞行器贴着轨道：纵向随坡度俯仰（不做侧倾），底面压在桥面上
    const forward = tangent.clone().normalize()
    const up = new THREE.Vector3(0, 1, 0)
    up.addScaledVector(forward, -up.dot(forward))
    if (up.lengthSq() < 1e-6) up.set(0, 1, 0)
    up.normalize()
    const right = new THREE.Vector3().crossVectors(up, forward).normalize()
    node.position.set(p.x, p.y + 0.72, p.z)
    node.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, forward))
  })

  return (
    <group>
      <mesh geometry={track.ribbon} material={resources.holoMat} />
      <mesh geometry={track.edgeLeft} material={resources.edgeMat} />
      <mesh geometry={track.edgeRight} material={resources.edgeMat} />

      {/* 磁浮列车：几何朝 +z，车体水平 */}
      <group ref={trainRef}>
        <mesh material={resources.trainBodyMat} castShadow>
          <boxGeometry args={[4.2, 1.4, 8.6]} />
        </mesh>
        <mesh material={resources.trainBodyMat} position={[0, 0.9, 0]}>
          <boxGeometry args={[3.4, 0.55, 7.4]} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={`win-${side}`} material={resources.trainWindowMat} position={[side * 2.11, 0.02, 0]}>
            <boxGeometry args={[0.08, 0.34, 6.9]} />
          </mesh>
        ))}
        <mesh material={resources.trainHeadMat} position={[0, 0.02, -4.34]}>
          <boxGeometry args={[3, 0.26, 0.1]} />
        </mesh>
        <mesh material={resources.trainHeadMat} position={[0, 0.02, 4.34]}>
          <boxGeometry args={[3, 0.18, 0.1]} />
        </mesh>
      </group>
    </group>
  )
}
