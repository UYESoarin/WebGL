import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { NOISE_GLSL } from '../../../engine/shaders/noise'
import { usePlanarReflection, type PlanarReflectionUniforms } from '../../../engine/fx/usePlanarReflection'
import type { Quality } from '../../../types/scene'
import { ROAD_WIDTH, SIDEWALK_WIDTH, roadPath } from '../roadPlan'

interface CityRoadProps {
  active: boolean
  wetness: number
  neonIntensity: number
  quality: Quality
}

const ROAD_VERTEX = /* glsl */ `
  varying vec2 vUvRoad;
  varying vec3 vWorld;
  varying vec4 vReflCoord;

  uniform mat4 uReflMatrix;

  void main() {
    vUvRoad = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vReflCoord = uReflMatrix * world;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

const ROAD_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uWetness;
  uniform float uNeon;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform sampler2D uReflection;
  uniform float uReflStrength;

  varying vec2 vUvRoad;
  varying vec3 vWorld;
  varying vec4 vReflCoord;

  ${NOISE_GLSL}

  void main() {
    // 沥青底色：带一点低频色差，避免整条路一个死色
    float grain = view_noise(vWorld.xz * 2.6);
    float patchy = view_fbm(vWorld.xz * 0.09, 3);
    vec3 asphalt = mix(vec3(0.055, 0.062, 0.075), vec3(0.085, 0.093, 0.11), patchy);
    asphalt *= 0.9 + grain * 0.2;

    // 车道线：沿 uv.y 的虚线中心线 + 两条边线（转角处 uv 连续，所以线条自然跟着弯）
    float lane = 0.0;
    float centerLine = 1.0 - smoothstep(0.004, 0.009, abs(vUvRoad.x - 0.5));
    float dash = step(0.45, fract(vUvRoad.y * 74.0));
    lane += centerLine * dash;
    float edge = 1.0 - smoothstep(0.003, 0.007, min(abs(vUvRoad.x - 0.06), abs(vUvRoad.x - 0.94)));
    lane += edge * 0.85;
    vec3 laneColor = mix(vec3(0.35, 0.85, 1.0), vec3(1.0, 0.72, 0.4), step(0.5, patchy));

    // 积水：范围放大（阈值放宽）、涟漪稀疏（只有 8% 的格子有环）
    float puddleNoise = view_fbm(vWorld.xz * 0.055 + 3.7, 3);
    float puddle = smoothstep(0.34, 0.62, puddleNoise) * uWetness;
    vec2 cell = floor(vWorld.xz * 0.85);
    vec2 cellUv = fract(vWorld.xz * 0.85) - 0.5;
    float alive = step(0.92, fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453));
    float phase = fract(sin(dot(cell, vec2(39.346, 11.135))) * 43758.5453);
    float ringR = fract(uTime * 0.7 + phase);
    float ring = (1.0 - smoothstep(0.02, 0.09, abs(length(cellUv) - ringR * 0.42))) * alive;
    vec3 ripples = vec3(0.55, 0.72, 0.9) * ring * 0.12 * puddle;

    // 湿地反光：采样平面反射 RT，按菲涅尔与积水遮罩混合
    vec3 reflection = vec3(0.0);
    if (uReflStrength > 0.001) {
      vec2 reflUv = vReflCoord.xy / max(vReflCoord.w, 0.0001);
      reflUv += (grain - 0.5) * 0.006;
      reflection = texture2D(uReflection, reflUv).rgb * vec3(0.62, 0.74, 0.95);
    }
    vec3 viewDir = normalize(cameraPosition - vWorld);
    float fres = 0.08 + 0.92 * pow(1.0 - clamp(viewDir.y, 0.0, 1.0), 2.2);

    vec3 color = asphalt;
    color = mix(color, reflection, clamp(puddle * fres, 0.0, 1.0) * uReflStrength * 0.9);
    color += laneColor * lane * (0.6 + uNeon * 0.25);
    color += ripples;
    // 潮湿的路面整体压暗一点、蓝一点点，让霓虹更跳
    color = mix(color, color * vec3(0.9, 0.96, 1.08), puddle * 0.6);

    float dist = length(cameraPosition - vWorld);
    float fog = 1.0 - exp(-pow(dist * uFogDensity * 0.06, 2.0));
    color = mix(color, uFogColor, clamp(fog, 0.0, 0.8));

    gl_FragColor = vec4(color, 1.0);
  }
`

/** 沿道路中心线生成条带几何（用于路面与人行道） */
function buildRibbon(halfWidth: number, offset: number, y: number): THREE.BufferGeometry {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const nodes = roadPath()
  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i]
    const cx = n.x + n.nx * offset
    const cz = n.z + n.nz * offset
    positions.push(cx - n.nx * halfWidth, y, cz - n.nz * halfWidth)
    positions.push(cx + n.nx * halfWidth, y, cz + n.nz * halfWidth)
    uvs.push(0, n.t, 1, n.t)
    if (i > 0) {
      const b = (i - 1) * 2
      indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

/**
 * 地面道路（V2-C 重做）：一条贴边的曲线道路 + 两侧人行道 + 积水反射。
 *
 * 为什么改成「曲线 + 只占场景一条边」：之前的十字主干道把画面切成四块，
 * 楼只能沿四边排，反而没有留白；现在一条路贴着两条边绕一个转角，
 * 内部空出一整片广场，路本身成为画面的引导线。
 */
export default function CityRoad({ active, wetness, neonIntensity, quality }: CityRoadProps) {
  const groupRef = useRef<THREE.Group>(null)

  const roadGeometry = useMemo(() => buildRibbon(ROAD_WIDTH / 2, 0, 0.03), [])
  const sidewalkGeometries = useMemo(
    () => [
      buildRibbon(SIDEWALK_WIDTH / 2, ROAD_WIDTH / 2 + SIDEWALK_WIDTH / 2, 0.22),
      buildRibbon(SIDEWALK_WIDTH / 2, -(ROAD_WIDTH / 2 + SIDEWALK_WIDTH / 2), 0.22),
    ],
    [],
  )

  const uniforms = useMemo(
    () =>
      ({
        uTime: { value: 0 },
        uWetness: { value: wetness },
        uNeon: { value: neonIntensity },
        uFogColor: { value: new THREE.Color('#121a26') },
        uFogDensity: { value: 0.012 },
        uReflection: { value: null },
        uReflMatrix: { value: new THREE.Matrix4() },
        uReflStrength: { value: 0 },
      }) as unknown as PlanarReflectionUniforms &
        Record<string, THREE.IUniform> & {
          uTime: THREE.IUniform<number>
          uWetness: THREE.IUniform<number>
          uNeon: THREE.IUniform<number>
          uFogColor: THREE.IUniform<THREE.Color>
          uFogDensity: THREE.IUniform<number>
        },
    [],
  )

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader: ROAD_VERTEX,
        fragmentShader: ROAD_FRAGMENT,
        fog: false,
      }),
    [uniforms],
  )

  const sidewalkMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#2b333f',
        roughness: 0.78,
        metalness: 0.05,
        emissive: new THREE.Color('#101a26'),
        emissiveIntensity: 0.3,
      }),
    [],
  )

  usePlanarReflection({
    planeY: 0.03,
    quality,
    hide: [groupRef],
    uniforms,
    maxStrength: 0.85,
    resolutionScale: 0.5,
  })

  useFrame((_, delta) => {
    if (!active) return
    uniforms.uTime.value += Math.min(delta, 0.05)
    uniforms.uWetness.value = wetness
    uniforms.uNeon.value = neonIntensity
    sidewalkMaterial.emissiveIntensity = 0.18 + neonIntensity * 0.16
  })

  useEffect(
    () => () => {
      roadGeometry.dispose()
      sidewalkGeometries.forEach((g) => g.dispose())
      material.dispose()
      sidewalkMaterial.dispose()
    },
    [roadGeometry, sidewalkGeometries, material, sidewalkMaterial],
  )

  return (
    <group ref={groupRef}>
      <mesh geometry={roadGeometry} material={material} receiveShadow />
      {sidewalkGeometries.map((geometry, i) => (
        <mesh key={i} geometry={geometry} material={sidewalkMaterial} receiveShadow />
      ))}
    </group>
  )
}
