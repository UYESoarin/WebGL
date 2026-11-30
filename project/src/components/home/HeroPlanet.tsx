import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame, useThree } from '@react-three/fiber'

const PLANET_VERTEX = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vPosW;

void main() {
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vPosW = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`

const PLANET_FRAGMENT = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vPosW;

uniform float uTime;
uniform vec3 uOcean;
uniform vec3 uLand;
uniform vec3 uSand;
uniform vec3 uAtmo;
uniform vec3 uLightDir;

float hash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);
  return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);
}

float fbm3(vec3 p) {
  float sum = 0.0;
  float amp = 0.52;
  for (int i = 0; i < 5; i++) {
    sum += amp * noise3(p);
    p *= 2.03;
    amp *= 0.5;
  }
  return sum;
}

void main() {
  vec3 n = normalize(vNormalW);
  vec3 viewDir = normalize(cameraPosition - vPosW);

  float rotate = uTime * 0.02;
  float ca = cos(rotate);
  float sa = sin(rotate);
  vec3 samplePos = normalize(vPosW);
  vec3 rotated = vec3(ca * samplePos.x - sa * samplePos.z, samplePos.y, sa * samplePos.x + ca * samplePos.z);

  float height = fbm3(rotated * 2.1);
  float landMask = smoothstep(0.50, 0.58, height);
  vec3 base = mix(uOcean, uLand, landMask);
  base = mix(base, uSand, smoothstep(0.60, 0.70, height) * 0.55);
  base = mix(base, vec3(0.90, 0.95, 1.00), smoothstep(0.74, 0.96, abs(n.y)));

  float cloudField = fbm3(rotated * 3.6 + vec3(0.0, uTime * 0.01, 0.0));
  float clouds = smoothstep(0.55, 0.78, cloudField) * 0.45;
  vec3 color = mix(base, vec3(0.97, 0.98, 1.00), clouds);

  float ndl = clamp(dot(n, normalize(uLightDir)), 0.0, 1.0);
  color *= 0.10 + 0.98 * pow(ndl, 0.85);

  float rim = pow(1.0 - clamp(dot(n, viewDir), 0.0, 1.0), 3.0);
  color += uAtmo * rim * 0.85;

  gl_FragColor = vec4(color, 1.0);
}
`

interface HeroPlanetProps {
  accent: string
}

/** 首页轻量 3D 星球：独立 Canvas，只画一颗球，拖拽旋转 + 自动自转。 */
function PlanetMesh({ accent }: HeroPlanetProps) {
  const group = useRef<THREE.Group>(null)
  const gl = useThree((s) => s.gl)
  const dragging = useRef(false)
  const last = useRef({ x: 0, y: 0 })
  const velocity = useRef({ x: 0, y: 0 })

  const material = useRef(
    new THREE.ShaderMaterial({
      vertexShader: PLANET_VERTEX,
      fragmentShader: PLANET_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uOcean: { value: new THREE.Color('#123a52') },
        uLand: { value: new THREE.Color('#2f6b3b') },
        uSand: { value: new THREE.Color('#c9a86a') },
        uAtmo: { value: new THREE.Color(accent) },
        uLightDir: { value: new THREE.Vector3(-0.55, 0.5, 0.75).normalize() },
      },
    }),
  )

  useEffect(() => {
    material.current.uniforms.uAtmo.value = new THREE.Color(accent)
  }, [accent])

  // 拖拽：直接监听 canvas DOM，避免依赖 R3F 的射线拾取
  useEffect(() => {
    const dom = gl.domElement
    const onDown = (e: PointerEvent) => {
      dragging.current = true
      last.current = { x: e.clientX, y: e.clientY }
      dom.setPointerCapture(e.pointerId)
    }
    const onMove = (e: PointerEvent) => {
      if (!dragging.current) return
      const dx = e.clientX - last.current.x
      const dy = e.clientY - last.current.y
      last.current = { x: e.clientX, y: e.clientY }
      velocity.current.y = dx * 0.005
      velocity.current.x = dy * 0.005
      if (group.current) {
        group.current.rotation.y += dx * 0.005
        group.current.rotation.x = THREE.MathUtils.clamp(
          group.current.rotation.x + dy * 0.005,
          -1.1,
          1.1,
        )
      }
    }
    const onUp = (e: PointerEvent) => {
      dragging.current = false
      if (dom.hasPointerCapture(e.pointerId)) dom.releasePointerCapture(e.pointerId)
    }
    dom.addEventListener('pointerdown', onDown)
    dom.addEventListener('pointermove', onMove)
    dom.addEventListener('pointerup', onUp)
    dom.addEventListener('pointercancel', onUp)
    return () => {
      dom.removeEventListener('pointerdown', onDown)
      dom.removeEventListener('pointermove', onMove)
      dom.removeEventListener('pointerup', onUp)
      dom.removeEventListener('pointercancel', onUp)
    }
  }, [gl])

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    const mat = material.current
    if (mat.uniforms.uTime) mat.uniforms.uTime.value += dt

    if (!group.current) return
    if (dragging.current) return
    // 惯性 + 自动自转
    velocity.current.y *= 0.94
    velocity.current.x *= 0.90
    group.current.rotation.y += velocity.current.y + dt * 0.18
    group.current.rotation.x = THREE.MathUtils.clamp(
      group.current.rotation.x + velocity.current.x,
      -1.1,
      1.1,
    )
  })

  return (
    <group ref={group}>
      <mesh material={material.current}>
        <sphereGeometry args={[1, 96, 64]} />
      </mesh>
      {/* 外层辉光壳：BackSide + 加色，模拟大气散射 */}
      <mesh>
        <sphereGeometry args={[1.045, 64, 48]} />
        <meshBasicMaterial
          color={accent}
          transparent
          opacity={0.10}
          side={THREE.BackSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
    </group>
  )
}

export default function HeroPlanet({ accent }: HeroPlanetProps) {
  return (
    <div className="hero-planet" aria-hidden>
      <Canvas
        dpr={[1, 1.6]}
        camera={{ position: [0, 0, 3.15], fov: 32 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      >
        <ambientLight intensity={0.35} />
        <PlanetMesh accent={accent} />
      </Canvas>
    </div>
  )
}
