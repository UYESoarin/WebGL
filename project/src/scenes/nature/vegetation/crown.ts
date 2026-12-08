import * as THREE from 'three'

/**
 * 树冠（Painted Valley 做法，见 `docs/refs/painted-valley.md` 3.1）。
 *
 * 一句话：树冠不是「一个锥体」，而是「若干团簇，每个团簇由很多张叶卡片组成，
 * 整团按一个球被太阳照亮来上色」。这样不需要真实法线，也不会出现卡片互相
 * 穿插产生的脏边——这正是它能画成手绘风格的原因。
 */

/** 叶卡片贴图：黑底白叶，G=覆盖率、R=每片叶自己的明暗（PV 的编码方式）。 */
export function createLeafTexture(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const g = canvas.getContext('2d')
  if (!g) return new THREE.CanvasTexture(canvas)
  g.fillStyle = '#000'
  g.fillRect(0, 0, size, size)

  let seed = 77
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
  const leaf = (x: number, y: number, angle: number, len: number) => {
    const wid = len * (0.34 + rand() * 0.16)
    // R 通道编码「这片叶子比平均亮多少」，G 通道恒 255 = 这里有叶子
    g.fillStyle = `rgb(${130 + Math.floor(rand() * 125)},255,0)`
    g.save()
    g.translate(x, y)
    g.rotate(angle)
    g.beginPath()
    g.moveTo(-len / 2, 0)
    g.quadraticCurveTo(-len * 0.05, -wid, len / 2, 0)
    g.quadraticCurveTo(-len * 0.05, wid, -len / 2, 0)
    g.fill()
    g.restore()
  }
  for (let i = 0; i < 30; i += 1) {
    const a = (i / 30) * Math.PI * 4 + rand() * 0.6
    const d = 22 + rand() * 78
    leaf(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, a + (rand() - 0.5) * 1.5, 26 + rand() * 22)
  }
  for (let i = 0; i < 8; i += 1) {
    leaf(128 + (rand() - 0.5) * 60, 128 + (rand() - 0.5) * 60, rand() * Math.PI * 2, 28 + rand() * 18)
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.anisotropy = 4
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  return texture
}

export interface CrownOptions {
  /** 树冠半径（世界单位） */
  crown: number
  /** 树冠高度 */
  rise: number
  /** 团簇个数 */
  clumps: number
  /** 每个团簇的叶卡片数 */
  cards: number
  /** 单张卡片尺寸 */
  spray: number
  seed: number
}

/**
 * 生成一个「站在原点、底面在 y=0」的树冠几何体。
 * 每张卡片带两个实例属性：
 *   aBall — 所属团簇的球法线（决定受光）
 *   aRand — (色调抖动, 团簇相位, 树冠高度比) 供着色与风动使用
 */
export function buildCrownGeometry(options: CrownOptions): THREE.BufferGeometry {
  const { crown, rise, clumps, cards, spray, seed } = options
  let s = seed >>> 0
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }

  const positions: number[] = []
  const uvs: number[] = []
  const balls: number[] = []
  const rands: number[] = []
  const centerY = rise * 0.55
  const clumpCenters: THREE.Vector3[] = []
  const clumpRadii: number[] = []

  for (let c = 0; c < clumps; c += 1) {
    // 团簇排布：上半球壳 + 少量填充，避免所有团簇挤在一条线上
    const a = rand() * Math.PI * 2
    const up = 0.15 + rand() * 0.85
    const r = crown * (0.35 + 0.65 * Math.sqrt(rand())) * (1 - up * 0.45)
    clumpCenters.push(
      new THREE.Vector3(Math.cos(a) * r, centerY + (up - 0.4) * rise * 0.62, Math.sin(a) * r),
    )
    clumpRadii.push(crown * (0.28 + rand() * 0.22))
  }

  const cardCenter = new THREE.Vector3()
  const normal = new THREE.Vector3()
  const right = new THREE.Vector3()
  const upVec = new THREE.Vector3()
  const corner = new THREE.Vector3()
  const tmp = new THREE.Vector3()

  for (let c = 0; c < clumps; c += 1) {
    const center = clumpCenters[c]
    const clumpR = clumpRadii[c]
    // 球法线：从树冠中心指向团簇中心
    normal.copy(center).sub(new THREE.Vector3(0, centerY, 0))
    if (normal.lengthSq() < 1e-6) normal.set(0, 1, 0)
    normal.normalize()

    const phase = rand()
    for (let i = 0; i < cards; i += 1) {
      // 卡片在团簇球内随机分布
      const theta = rand() * Math.PI * 2
      const phi = Math.acos(2 * rand() - 1)
      const rad = clumpR * Math.cbrt(rand())
      cardCenter.set(
        center.x + Math.sin(phi) * Math.cos(theta) * rad,
        center.y + Math.cos(phi) * rad * 0.8,
        center.z + Math.sin(phi) * Math.sin(theta) * rad,
      )

      // 卡片朝向随机（不做 billboard：静态随机更像画出来的团块）
      const rot = new THREE.Euler(rand() * Math.PI, rand() * Math.PI * 2, rand() * Math.PI)
      right.set(1, 0, 0).applyEuler(rot).multiplyScalar(spray * 0.5)
      upVec.set(0, 1, 0).applyEuler(rot).multiplyScalar(spray * 0.5)

      const tone = 0.35 + rand() * 0.65
      const openness = Math.min(1, Math.max(0, (cardCenter.y / (rise + 0.001)) * 0.9 + rand() * 0.2))
      const heightRatio = Math.min(1, Math.max(0, cardCenter.y / rise))

      for (let v = 0; v < 4; v += 1) {
        const sx = v === 0 || v === 3 ? -1 : 1
        const sy = v < 2 ? 1 : -1
        corner.copy(cardCenter).addScaledVector(right, sx).addScaledVector(tmpref(upVec, tmp), sy)
        positions.push(corner.x, corner.y, corner.z)
        uvs.push(v === 0 || v === 3 ? 0 : 1, v < 2 ? 1 : 0)
        balls.push(normal.x, normal.y, normal.z)
        rands.push(tone, phase, heightRatio > 0 ? heightRatio : openness)
      }
    }
  }

  // 四边形 → 三角形（每张卡片 4 顶点，索引 0,1,2 / 0,2,3）
  const indices: number[] = []
  for (let i = 0; i < positions.length / 3 / 4; i += 1) {
    const b = i * 4
    indices.push(b, b + 1, b + 2, b, b + 2, b + 3)
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setAttribute('aBall', new THREE.Float32BufferAttribute(balls, 3))
  geometry.setAttribute('aRand', new THREE.Float32BufferAttribute(rands, 3))
  geometry.setIndex(indices)
  geometry.computeBoundingSphere()
  return geometry
}

function tmpref(v: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(v)
}

const CROWN_VERTEX = /* glsl */ `
attribute vec3 aBall;
attribute vec3 aRand;
uniform float uTime;
uniform vec3 uWind;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vBall;
varying vec3 vRand;

void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec4 world = m * vec4(position, 1.0);
  vBall = normalize(mat3(m) * aBall);

  // 风：整团随风摆动（相位各不同），卡片自身再抖一点
  float high = smoothstep(0.15, 1.0, aRand.z);
  // 单向摆动：0 -> 1 -> 0，不回摆到负方向
  float sway = 0.5 - 0.5 * cos(uTime * (0.30 + 0.20 * aRand.y) + aRand.y * 37.0);
  world.xz += uWind.xy * (0.02 + 0.16 * sway) * high * uWind.z;
  world.xyz += vBall * sin(uTime * (2.4 + 1.8 * aRand.x) + aRand.x * 61.0) * 0.02 * uWind.z;

  vWorld = world.xyz;
  vUv = uv;
  vRand = aRand;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const CROWN_FRAGMENT = /* glsl */ `
uniform sampler2D tLeaf;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vBall;
varying vec3 vRand;

void main() {
  vec4 leaf = texture2D(tLeaf, vUv);
  float a = leaf.g;
  float dist = distance(vWorld, cameraPosition);

  // 远处叶片变稀：让树冠远看是「团块」而不是「更小的叶子」
  float cut = mix(0.5, 0.18, smoothstep(20.0, 90.0, dist));
  a = clamp((a - cut) / max(fwidth(a), 1e-4) + 0.5, 0.0, 1.0);
  if (a < 0.04) discard;

  // 整团按一个球被太阳照亮
  vec3 N = normalize(vBall);
  float tone = dot(N, normalize(uSunDir)) * 0.5 + 0.5;
  float fine = mix(1.0, 0.3, smoothstep(12.0, 80.0, dist));
  tone = tone + ((vRand.x - 0.5) * 0.36 + (leaf.r / max(leaf.g, 0.05) - 0.75) * 0.5) * fine;

  // 高饱和四段色阶（PV 的深青→暗绿→中绿→黄绿，饱和度再提一档）
  vec3 col = mix(vec3(0.02, 0.13, 0.12), vec3(0.05, 0.30, 0.14), smoothstep(0.28, 0.42, tone));
  col = mix(col, vec3(0.16, 0.55, 0.16), smoothstep(0.55, 0.68, tone));
  col = mix(col, vec3(0.52, 0.86, 0.20), smoothstep(0.82, 0.92, tone));

  vec3 light = uSkyColor * 0.95 + uSunColor * (0.25 + 0.30 * smoothstep(0.5, 0.95, tone));

  // 逆光透射：太阳在树后时叶缘发光
  vec3 V = normalize(cameraPosition - vWorld);
  float through = pow(max(dot(-V, normalize(uSunDir)), 0.0), 2.0);
  col = col * light + vec3(0.34, 0.60, 0.06) * uSunColor * through * (0.08 + 0.30 * vRand.x * vRand.x);

  // 雾（与场景 FogExp2 同公式，保证远近层次一致）
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor, clamp(fog, 0.0, 1.0));

  gl_FragColor = vec4(col, a);
}
`

export interface CrownMaterialOptions {
  sunDir?: readonly [number, number, number]
  sunColor?: string
  skyColor?: string
  fogColor?: string
  fogDensity?: number
}

export function createCrownMaterial(options: CrownMaterialOptions = {}): THREE.ShaderMaterial {
  const {
    sunDir = [0.42, 0.78, 0.34],
    sunColor = '#fff1cf',
    skyColor = '#bfe0ff',
    fogColor = '#cfe3f2',
    fogDensity = 0.0075,
  } = options

  return new THREE.ShaderMaterial({
    uniforms: {
      tLeaf: { value: createLeafTexture() },
      uTime: { value: 0 },
      uWind: { value: new THREE.Vector3(-0.62, 0.16, 1.1) },
      uSunDir: { value: new THREE.Vector3(...sunDir).normalize() },
      uSunColor: { value: new THREE.Color(sunColor) },
      uSkyColor: { value: new THREE.Color(skyColor) },
      uFogColor: { value: new THREE.Color(fogColor) },
      uFogDensity: { value: fogDensity },
    },
    vertexShader: CROWN_VERTEX,
    fragmentShader: CROWN_FRAGMENT,
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
  })
}
