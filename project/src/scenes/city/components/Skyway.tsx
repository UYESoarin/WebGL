import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { CITY_HALF } from '../layout'

interface SkywayProps {
  active: boolean
  speed: number
  intensity: number
  quality: 'low' | 'medium' | 'high'
}

const RIBBON_WIDTH = 2.2
const SAMPLES = 220
const VEHICLES = 4

/** 空中环线：在展台上方绕主城区一圈（作者尺度坐标，外层 group 负责缩放）。 */
function createSkywayCurve(): THREE.CatmullRomCurve3 {
  const radius = CITY_HALF * 0.62
  const points: THREE.Vector3[] = []
  const segments = 10
  for (let i = 0; i < segments; i += 1) {
    const angle = (i / segments) * Math.PI * 2
    const wobble = 1 + 0.12 * Math.sin(angle * 3.0)
    points.push(
      new THREE.Vector3(
        Math.cos(angle) * radius * wobble,
        15.5 + Math.sin(angle * 2.0) * 1.6,
        Math.sin(angle) * radius * wobble,
      ),
    )
  }
  const curve = new THREE.CatmullRomCurve3(points, true, 'catmullrom', 0.5)
  return curve
}

/** 沿曲线生成一条带宽度的扁平光带几何（自建 buffer，避免依赖 TubeGeometry 的截面）。 */
function createRibbonGeometry(curve: THREE.CatmullRomCurve3): THREE.BufferGeometry {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const up = new THREE.Vector3(0, 1, 0)
  const tangent = new THREE.Vector3()
  const side = new THREE.Vector3()
  const point = new THREE.Vector3()

  for (let i = 0; i <= SAMPLES; i += 1) {
    const t = i / SAMPLES
    curve.getPointAt(t, point)
    curve.getTangentAt(t, tangent)
    side.crossVectors(tangent, up).normalize()
    const half = RIBBON_WIDTH * 0.5
    positions.push(point.x - side.x * half, point.y, point.z - side.z * half)
    positions.push(point.x + side.x * half, point.y, point.z + side.z * half)
    uvs.push(0, t * 18, 1, t * 18)
    if (i < SAMPLES) {
      const a = i * 2
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

const SKYWAY_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const SKYWAY_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  varying vec2 vUv;

  void main() {
    // 路带两侧淡出，中心亮
    float edge = smoothstep(0.0, 0.28, vUv.x) * smoothstep(1.0, 0.72, vUv.x);
    // 沿弧长流动的短划线（每段一个脉冲，形成车流方向感）
    float dash = fract(vUv.y * 0.35 - uTime * 0.9);
    float pulse = smoothstep(0.0, 0.10, dash) * smoothstep(0.42, 0.18, dash);
    // 中线 + 外侧边线
    float centerLine = smoothstep(0.035, 0.0, abs(vUv.x - 0.5));
    float rail = smoothstep(0.02, 0.0, abs(vUv.x - 0.06)) + smoothstep(0.02, 0.0, abs(vUv.x - 0.94));
    vec3 color = mix(vec3(0.18, 0.55, 1.0), vec3(0.55, 0.92, 1.0), vUv.x);
    float alpha = edge * (0.16 + 0.55 * pulse + 0.45 * centerLine + 0.35 * rail) * uIntensity;
    gl_FragColor = vec4(color * alpha, alpha);
  }
`

/**
 * 空中全息道路（Sprint C5）。
 *
 * - 环线：闭合 CatmullRom，绕主城区一圈，高度 14–17（作者尺度）
 * - 光带：自建 ribbon 几何 + 加色 ShaderMaterial，沿弧长流动的虚线与边线
 * - 飞车：单个 InstancedMesh，沿曲线等参数推进，方向由切线求得
 */
export default function Skyway({ active, speed, intensity, quality }: SkywayProps) {
  const curve = useMemo(() => createSkywayCurve(), [])
  const ribbon = useMemo(() => {
    const geometry = createRibbonGeometry(curve)
    const material = new THREE.ShaderMaterial({
      vertexShader: SKYWAY_VERTEX,
      fragmentShader: SKYWAY_FRAGMENT,
      uniforms: { uTime: { value: 0 }, uIntensity: { value: intensity } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
    return { geometry, material }
  }, [curve])

  const vehicleCount = quality === 'low' ? 3 : VEHICLES

  const vehicles = useMemo(() => {
    const geometry = new THREE.BoxGeometry(0.34, 0.12, 0.85)
    const material = new THREE.MeshBasicMaterial({
      color: '#9fe8ff',
      toneMapped: false,
    })
    const mesh = new THREE.InstancedMesh(geometry, material, vehicleCount)
    mesh.frustumCulled = false
    const dummy = new THREE.Object3D()
    for (let i = 0; i < vehicleCount; i += 1) {
      dummy.position.set(0, -50, 0)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    }
    mesh.instanceMatrix.needsUpdate = true
    return { mesh, material, geometry }
  }, [vehicleCount])

  const timeRef = useRef(0)
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1)
    timeRef.current += dt
    ribbon.material.uniforms.uTime.value = timeRef.current
    if (!active) return

    const dummy = new THREE.Object3D()
    const forward = new THREE.Vector3(0, 0, 1)
    const direction = new THREE.Vector3()
    const tilt = new THREE.Quaternion()
    for (let i = 0; i < vehicleCount; i += 1) {
      const t = (i / vehicleCount + timeRef.current * 0.012 * speed) % 1
      const point = curve.getPointAt(t)
      curve.getTangentAt(t, direction)
      tilt.setFromUnitVectors(forward, direction)
      dummy.position.set(point.x, point.y + 0.22, point.z)
      dummy.quaternion.copy(tilt)
      dummy.scale.setScalar(quality === 'low' ? 0.8 : 1)
      dummy.updateMatrix()
      vehicles.mesh.setMatrixAt(i, dummy.matrix)
    }
    vehicles.mesh.instanceMatrix.needsUpdate = true
  })

  useEffect(
    () => () => {
      ribbon.geometry.dispose()
      ribbon.material.dispose()
      vehicles.geometry.dispose()
      vehicles.material.dispose()
    },
    [ribbon, vehicles],
  )

  return (
    <group>
      <mesh geometry={ribbon.geometry} material={ribbon.material} renderOrder={4} />
      <primitive object={vehicles.mesh} />
    </group>
  )
}
