import { useEffect, useMemo } from 'react'
import { useFbxGeometry } from '../useFbxModel'
import * as THREE from 'three'
import { TERRAIN_SIZE, mulberry32, riverQuery, sampleHeight, sampleSlope } from '../terrain'
import { NATURE_STYLE, NATURE_STYLE_GLSL } from '../style'

interface RocksProps {
  /** 密度倍率（0 时只剩极少量河石） */
  density: number
  /** 0/1 是否输出颜色变化（低画质可关） */
  colored?: boolean
  /** 雾浓度：与 scene.fog 同值 */
  fogDensity: number
  /** 雾色 */
  fogColor: string
}

/**
 * 散落岩石（1 个 InstancedMesh = 1 draw call）。
 *
 * 与树的分布逻辑互补：树喜欢缓坡+高处，岩石偏陡坡、林线以上与河岸——
 * 这样「同一片地形」在不同高度上读起来才有层次。
 */
export default function Rocks({ density, colored = true, fogDensity, fogColor }: RocksProps) {
  const BASE_COUNT = 48
  const half = TERRAIN_SIZE / 2

  // 岩石改用外部低模资产（合并成单几何，仍走一次 InstancedMesh + 自管两色着色器）
  const fbxGeometry = useFbxGeometry('/models/nature/Rock_1.fbx', { axis: 'y', size: 2.6 }, '#6b6f6d')

  const mesh = useMemo(() => {
    const count = Math.max(1, Math.round(BASE_COUNT * density))
    const geometry = fbxGeometry ?? new THREE.IcosahedronGeometry(1, 0)
    // R3.3 统一风格：岩石走 style.ts 的两色 + 窄过渡（几乎不产生中间灰），
    // 再叠地衣/苔藓——PV 用这两样让石头读起来「在这里待了很久」。
    // flatShading 由几何的 Icosahedron(1,0) 天然给出（每个三角面一个平法线）。
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: new THREE.Vector3(0.42, 0.78, 0.34).normalize() },
        uSunColor: { value: new THREE.Color('#fff1cf') },
        uSkyColor: { value: new THREE.Color('#bfe0ff') },
        uFogColor: { value: new THREE.Color(fogColor) },
        uFogDensity: { value: fogDensity },
        uLichen: { value: new THREE.Color(NATURE_STYLE.lichen) },
        uMoss: { value: new THREE.Color(NATURE_STYLE.moss) },
      },
      vertexShader: /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormalW;
varying float vVariation;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vWorld = (m * vec4(position, 1.0)).xyz;
  vNormalW = normalize(mat3(m) * normal);
  vVariation = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`,
      fragmentShader: /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec3 uLichen;
uniform vec3 uMoss;
varying vec3 vWorld;
varying vec3 vNormalW;
varying float vVariation;
${NATURE_STYLE_GLSL}
void main() {
  vec3 N = normalize(vNormalW);
  vec3 sunDir = normalize(uSunDir);
  float ndl = dot(N, sunDir) * 0.5 + 0.5;

  // 两色 + 窄过渡：0.02–0.20 区间之外几乎就是纯色，避免大面积灰
  float tone = smoothstep(0.02, 0.20, ndl) * 0.75 + vVariation * 0.25;
  // 地衣只在「朝上的面」有缝隙处生长，苔藓更偏阴暗面
  float up = clamp(N.y, 0.0, 1.0);
  float lichenMask = smoothstep(0.55, 0.95, up) * (0.35 + 0.65 * vVariation);
  vec3 col = nsRock(0.15 + tone * 0.85, lichenMask);
  col = mix(col, uMoss, smoothstep(0.75, 0.0, up) * 0.22 * vVariation);

  vec3 light = uSkyColor * 0.85 + uSunColor * (0.30 + 0.45 * ndl);
  col *= light;

  float dist = distance(vWorld, cameraPosition);
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor, clamp(fog, 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);
}
`,
      side: THREE.FrontSide,
    })
    const instanced = new THREE.InstancedMesh(geometry, material, count)
    instanced.instanceMatrix.setUsage(THREE.StaticDrawUsage)
    instanced.frustumCulled = false
    instanced.castShadow = true
    instanced.receiveShadow = true

    const rand = mulberry32(913)
    const dummy = new THREE.Object3D()
    let written = 0

    for (let i = 0; i < count * 6 && written < count; i += 1) {
      const x = (rand() * 2 - 1) * (half - 6)
      const z = (rand() * 2 - 1) * (half - 6)
      const slope = sampleSlope(x, z)
      const q = riverQuery(x, z)
      const riverDist = Math.abs(q.shore)
      const y = sampleHeight(x, z)

      // 陡坡成堆的碎石 / 河岸卵石 / 山腰裸岩与山脊碎石；平地几乎不放
      const steep = slope > 0.42 ? 0.75 : 0
      const bank = riverDist < 7 ? 0.55 * (1 - riverDist / 7) : 0
      const high = y > 6.5 ? 0.35 : 0
      // 崖脚倒石锥：碎石最密的地方
      const talus = q.d > 0 && Math.abs(q.shore) < 3.6 ? 0.7 : 0
      // 山坡点缀：山的裙裾到岩壁之间，石头比平地明显多（读作坡积物）
      const onSlope = y > 3.5 ? Math.min(0.5, 0.16 + slope * 0.45) : 0
      const chance = steep + bank + high + onSlope + talus + 0.04
      if (rand() > chance) continue

      const s = 0.22 + Math.pow(rand(), 2.2) * (0.5 + slope * 1.6)
      dummy.position.set(x, y - s * 0.35, z)
      dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI)
      dummy.scale.set(s * (0.8 + rand() * 0.5), s * (0.5 + rand() * 0.4), s * (0.8 + rand() * 0.5))
      dummy.updateMatrix()
      instanced.setMatrixAt(written, dummy.matrix)

      written += 1
    }

    instanced.count = written
    instanced.instanceMatrix.needsUpdate = true
    return instanced
  }, [density, colored, half, fbxGeometry])

  useEffect(
    () => () => {
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
    },
    [mesh],
  )

  return <primitive object={mesh} />
}
