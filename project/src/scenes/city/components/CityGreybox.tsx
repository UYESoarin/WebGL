import { registerReflectionExcluded } from '../reflectionExclusions'
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import HoloCrosswalk from './HoloCrosswalk'
import * as THREE from 'three'
import type { Quality } from '../../../types/scene'
import {
  createFacadeMaterial,
  createGlowTexture,
  createHoloScreenTexture,
  createNeonSignTexture,
  createWetRoadMaterial,
} from '../cityMaterials'
import type { TierMesh } from '../roadPlan'
import {
  BLOCK_EDGE,
  CURB_HEIGHT,
  BLOCK_SIZE,
  buildBuildingTiers,
  CITY_BUILDINGS,
  CITY_HALF,
  HOLO_HEIGHT,
  HOLO_X,
  LAMP_HEAD,
  LAMP_HEIGHT,
  PODIUM_HEIGHT,
  TOWER_SIZE,
  X0,
  Z0,
  ROAD_INNER,
  TRAFFIC_LIGHT_HEIGHT,
  TRAFFIC_LIGHT_HEAD,
  buildRoadShape,
  buildSidewalkShape,
  createLampPositions,
  flatShapeToGeometry,
  slabShapeToGeometry,
  trafficLightPosition,
  type CityBuildingSpec,
} from '../roadPlan'

/** 城市灰盒 v9：地面修复（绕序）、阶梯科技楼、建筑群占地减半、全息路抬高。 */
export interface CityGreyboxProps {
  /** 装饰性加法层总开关（全息屏/灯箱/灯锥/光斑）；排查过曝时默认关闭 */
  deco?: boolean
  neon?: number
  quality?: Quality
  /** 湿面强度 0–1（与反射层同参）：0 = 纯哑光沥青；越大水洼越黑越亮 */
  wetness?: number
  /** 排查开关：`?hide=ground` 时只留建筑、不画路面与人行道 */
  hideGround?: boolean
}

/**
 * 路灯体积光锥材质。
 * 片元：body = |dot(n, V)|^1.6 —— 圆锥侧面法线垂直于视线时最亮，
 * 正对着看则变薄，于是轮廓是「软」的而不是一条硬边；
 * 高度按 vH^1.7 衰减，靠近灯头亮、落地暗。
 * 加法混合，不写深度；输出乘雾因子，远处不会被雾吃掉突兀的一块。
 */
function createLightConeMaterial(color: string, intensity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uIntensity: { value: intensity },
    },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vW;
      varying float vH;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vH = uv.y;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec3 vN;
      varying vec3 vW;
      varying float vH;
      void main() {
        vec3 V = normalize(cameraPosition - vW);
        float body = pow(abs(dot(normalize(vN), V)), 1.6);
        float a = body * pow(vH, 1.7) * 0.16 * uIntensity;
        if (a < 0.002) discard;
        gl_FragColor = vec4(uColor * a, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  })
}

export default function CityGreybox({
  deco = true,
  neon = 1.1,
  quality = 'high',
  wetness = 0.6,
  hideGround = false,
}: CityGreyboxProps) {
  const lamps = useMemo(() => createLampPositions(), [])
  const trafficLight = useMemo(() => trafficLightPosition(), [])
  const glowTexture = useMemo(() => createGlowTexture(), [])

  // B 阶段「局部假泛光」：不用全屏 Bloom（它在这套自发光材质上会整屏发白），
  // 改成在光源位置放加法混合的光晕 sprite。袋子只有两层（暖灯 / 冷屏），
  // opacity 分别封在 0.34 / 0.24，所以再多也不会把画面推爆。
  const halos = useMemo(
    () => ({
      warm: new THREE.SpriteMaterial({
        map: glowTexture,
        color: '#ffe2b0',
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        opacity: 0.46,
      }),
      blue: new THREE.SpriteMaterial({
        map: glowTexture,
        color: '#5b9bff',
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        opacity: 0.30,
      }),
      red: new THREE.SpriteMaterial({
        map: glowTexture,
        color: '#ff5570',
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        opacity: 0.26,
      }),
      cool: new THREE.SpriteMaterial({
        map: glowTexture,
        color: '#9fe8ff',
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        opacity: 0.34,
      }),
    }),
    [glowTexture],
  )

  const materials = useMemo(
    () => ({
      // 湿面与反射层共用同一个 wetness（C3 复活时恢复）：
      // 水洼在材质里会被压暗 + 降粗糙度，反射层再把霓虹贴上去，两者缺一不可。
      road: createWetRoadMaterial({ color: '#3a4046', wetness, neon }),
      // 人行道同样会淋雨：用同一套积水着色器，但铺装面更干、更哑光
      sidewalk: createWetRoadMaterial({
        color: '#565f68',
        wetness,
        neon,
        surface: 'sidewalk',
      }),
      podium: new THREE.MeshStandardMaterial({ color: '#2b3138', roughness: 0.82, metalness: 0.06 }),
      plaza: new THREE.MeshStandardMaterial({ color: '#39414a', roughness: 0.86, metalness: 0.05 }),
      lamp: new THREE.MeshStandardMaterial({ color: '#3a3f46', roughness: 0.6, metalness: 0.35 }),
      lampHead: new THREE.MeshBasicMaterial({ color: '#ffe6b8' }),
      // 路灯体积光锥：开口圆锥 + 加法混合，越往下越淡（片元里按 uv.y 衰减太重，这里靠两层叠）
      // 体积光锥：按视线的正切削薄轮廓（MOTHLIGHT 的 |dot(n,V)|^1.6），
      // 平面法线的 MeshBasicMaterial 从侧面看会出现一条硬边。
      lampCone: createLightConeMaterial('#ffd9a0', 0.95),
      // 落地光斑 / 招牌溢光：共用一张径向渐变贴图
      groundGlow: new THREE.MeshBasicMaterial({
        map: glowTexture,
        color: '#ffd9a0',
        transparent: true,
        opacity: 0.42 * Math.min(1.5, 0.6 + neon * 0.5),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
      pole: new THREE.MeshStandardMaterial({ color: '#2a2f36', roughness: 0.62, metalness: 0.4 }),
      // 未来风霓虹边条：蓝 / 红两色，细长条 + toneMapped:false
      neonBlue: new THREE.MeshBasicMaterial({ color: '#3b82f6', toneMapped: false }),
      neonRed: new THREE.MeshBasicMaterial({ color: '#ff3b5c', toneMapped: false }),
      red: new THREE.MeshBasicMaterial({ color: '#ff4d4d' }),
      greenLight: new THREE.MeshBasicMaterial({ color: '#57e08a' }),
    }),
    [neon, glowTexture],
  )

  // 滑条改湿度/霓虹时只更新 uniform，不重建材质（重建会丢着色器缓存）
  useEffect(() => {
    const sync = (material: THREE.MeshStandardMaterial, key: 'uWetness' | 'uNeon', value: number) => {
      const uniforms = material.userData.uniforms as Record<string, THREE.IUniform> | undefined
      if (uniforms?.[key]) uniforms[key].value = value
    }
    sync(materials.road, 'uNeon', neon)
    sync(materials.sidewalk, 'uNeon', neon)
    sync(materials.road, 'uWetness', wetness)
    sync(materials.sidewalk, 'uWetness', wetness)
  }, [materials, neon, wetness])

  // 路面 uTime：驱动水洼里的雨点涟漪（法线扰动）。放在 useFrame 里累加，
  // 不用 React state —— 每帧 setState 会拖垮 R3F 的渲染循环。
  useFrame((state) => {
    const t = state.clock.elapsedTime
    for (const mat of [materials.road, materials.sidewalk]) {
      const uniforms = mat.userData.uniforms as Record<string, THREE.IUniform> | undefined
      const u = uniforms?.uTime
      if (u) u.value = t
    }
  })

  // 平面反射的镜像 pass 里要藏掉地面自身（否则路面映自己会出条纹/自遮挡噪点）
  const roadRef = useRef<THREE.Mesh>(null)
  const sidewalkRef = useRef<THREE.Mesh>(null)
  useEffect(() => {
    const offs: (() => void)[] = []
    if (roadRef.current) offs.push(registerReflectionExcluded(roadRef.current))
    if (sidewalkRef.current) offs.push(registerReflectionExcluded(sidewalkRef.current))
    return () => offs.forEach((off) => off())
  }, [])

  const roadGeometry = useMemo(() => flatShapeToGeometry(buildRoadShape()), [])
  // 人行道用「有厚度的板」：多出 3 厘米路缘侧壁，不再是浮空平面
  const sidewalkGeometry = useMemo(() => slabShapeToGeometry(buildSidewalkShape(), CURB_HEIGHT), [])

  // 窗格材质：亮灯比例按楼型区分（商业最亮、办公最暗），强度随霓虹参数联动
  const buildingMaterials = useMemo(
    () =>
      Object.fromEntries(
        CITY_BUILDINGS.map((b, index) => [
          b.id,
          // 每段一个材质：段宽/段高/底边偏移都不同，共用一份材质会让
        // 「距底高度」算错（下面一半被当成店面 → 楼体发空）。
        buildBuildingTiers(b).map((tier, i) =>
          createFacadeMaterial({
            color: b.color,
            litRatio: b.id === 'commercial' ? 0.42 : b.id === 'office' ? 0.36 : 0.32,
            windowIntensity: 1.05 + neon * 0.45,
            seed: 11.3 + index * 7.7 + i * 3.1,
            // 0 = 塔（窄窗 + 高层高）、1 = 办公、2 = 商业（宽窗 + 货架店面）
            style: b.id === 'tower' ? 0 : b.id === 'office' ? 1 : 2,
            size: [tier.width, tier.depth],
            height: tier.height,
            baseY: tier.baseY,
          }),
        ),
        ]),
      ) as Record<CityBuildingSpec['id'], THREE.MeshStandardMaterial[]>,
    [neon],
  )

  // 全息广告屏与霓虹灯箱（程序化 CanvasTexture，加法混合）
  const screens = useMemo(() => {
    const holo = [0, 1].map((i) => createHoloScreenTexture(i + 1))
    const neonSigns = [0, 1, 2].map((i) => createNeonSignTexture(i))
    return { holo, neonSigns }
  }, [])

  const tiersByBuilding = useMemo(() => {
    const out = {} as Record<CityBuildingSpec['id'], TierMesh[]>
    for (const b of CITY_BUILDINGS) out[b.id] = buildBuildingTiers(b)
    return out
  }, [])

  /** 广场：街区里没被楼占掉的内角（技术楼/办公/商业围出的 8×8 空地） */
  const plazaMin = -8
  const plazaSize = -plazaMin

  return (
    <group>
      {/* ── 圆角 L 形车行道 ── */}
      {!hideGround && (
        <mesh ref={roadRef} geometry={roadGeometry} material={materials.road} position={[0, 0.02, 0]} receiveShadow />
      )}
      {/* ── 圆角 L 形人行道 ── */}
      {!hideGround && (
        <mesh ref={sidewalkRef} geometry={sidewalkGeometry} material={materials.sidewalk} position={[0, 0.05 - CURB_HEIGHT, 0]} receiveShadow />
      )}

      {/* ── 街区台基（建筑地面层，v9 收到 20×20）── */}
      <mesh
        geometry={new THREE.BoxGeometry(BLOCK_SIZE, PODIUM_HEIGHT, BLOCK_SIZE)}
        material={materials.podium}
        position={[-CITY_HALF + BLOCK_SIZE / 2, PODIUM_HEIGHT / 2, -CITY_HALF + BLOCK_SIZE / 2]}
        castShadow
        receiveShadow
      />
      {/* ── 广场：内角空地铺一层略亮的铺装 ── */}
      <mesh
        geometry={new THREE.PlaneGeometry(plazaSize, plazaSize)}
        material={materials.plaza}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[-plazaSize / 2, PODIUM_HEIGHT + 0.015, -plazaSize / 2]}
        receiveShadow
      />

      {/* ── 楼体棱边霓虹（未来风）：蓝在左棱、红在右棱，半高处一段横向灯带 ── */}
      {CITY_BUILDINGS.map((b, bi) => {
        const tiers = tiersByBuilding[b.id]
        const top = tiers[tiers.length - 1]
        const h = top.y + top.height
        const cx = (b.xMin + b.xMax) / 2
        const cz = (b.zMin + b.zMax) / 2
        const w = b.xMax - b.xMin
        const d = b.zMax - b.zMin
        const stripW = 0.14
        const stripH = Math.min(h, 26)
        const neonA = bi % 2 === 0 ? materials.neonBlue : materials.neonRed
        const neonB = bi % 2 === 0 ? materials.neonRed : materials.neonBlue
        const haloA = bi % 2 === 0 ? halos.blue : halos.red
        const haloB = bi % 2 === 0 ? halos.red : halos.blue
        return (
          <group key={`neon-${b.id}`}>
            {/* 朝 +x 一侧的两条竖棱 */}
            <mesh material={neonA} geometry={new THREE.BoxGeometry(stripW, stripH, stripW)} position={[b.xMax + 0.05, PODIUM_HEIGHT + stripH / 2, cz + d / 2]} />
            <mesh material={neonB} geometry={new THREE.BoxGeometry(stripW, stripH, stripW)} position={[b.xMax + 0.05, PODIUM_HEIGHT + stripH / 2, cz - d / 2]} />
            {/* 朝 +z 一侧的两条竖棱 */}
            <mesh material={neonB} geometry={new THREE.BoxGeometry(stripW, stripH, stripW)} position={[cx + w / 2, PODIUM_HEIGHT + stripH / 2, b.zMax + 0.05]} />
            <mesh material={neonA} geometry={new THREE.BoxGeometry(stripW, stripH, stripW)} position={[cx - w / 2, PODIUM_HEIGHT + stripH / 2, b.zMax + 0.05]} />
            {/* 半高处横向灯带（贴 +x / +z 面） */}
            <mesh material={neonA} geometry={new THREE.BoxGeometry(0.06, 0.1, d)} position={[b.xMax + 0.04, PODIUM_HEIGHT + stripH * 0.52, cz]} />
            <mesh material={neonB} geometry={new THREE.BoxGeometry(w, 0.1, 0.06)} position={[cx, PODIUM_HEIGHT + stripH * 0.52, b.zMax + 0.04]} />
            {/* 棱顶光晕 */}
            <sprite material={haloA} position={[b.xMax + 0.05, PODIUM_HEIGHT + stripH, cz + d / 2]} scale={[2.2, 2.2, 1]} />
            <sprite material={haloB} position={[cx - w / 2, PODIUM_HEIGHT + stripH, b.zMax + 0.05]} scale={[2.2, 2.2, 1]} />
          </group>
        )
      })}

      {/* ── 三栋楼（阶梯段）── */}
      {CITY_BUILDINGS.map((b) => {
        return (
          <group key={b.id}>
            {tiersByBuilding[b.id].map((tier, i) => (
              <mesh
                key={`${b.id}-tier-${i}`}
                geometry={tier.geometry}
                material={buildingMaterials[b.id][i]}
                position={[tier.centerX, PODIUM_HEIGHT + tier.y, tier.centerZ]}
                castShadow
                receiveShadow
              />
            ))}
          </group>
        )
      })}

      {/* ── 全息斑马线（放大版，见 HoloCrosswalk）── */}
      {deco && <HoloCrosswalk intensity={neon} />}

      {/* ── 交通灯 ── */}
      <group position={[trafficLight.x, 0, trafficLight.z]}>
        <mesh
          geometry={new THREE.CylinderGeometry(0.11, 0.13, TRAFFIC_LIGHT_HEIGHT, 8)}
          material={materials.pole}
          position={[0, TRAFFIC_LIGHT_HEIGHT / 2, 0]}
          castShadow
        />
        <mesh
          geometry={new THREE.BoxGeometry(0.36, TRAFFIC_LIGHT_HEAD * 2.1, 0.24)}
          material={materials.pole}
          position={[0, TRAFFIC_LIGHT_HEIGHT - 0.55, 0]}
        />
        <sprite material={halos.warm} position={[0, TRAFFIC_LIGHT_HEIGHT - 0.1, 0.22]} scale={[1.1, 1.1, 1]} />
        <mesh
          geometry={new THREE.BoxGeometry(0.18, 0.18, 0.06)}
          material={materials.red}
          position={[0, TRAFFIC_LIGHT_HEIGHT - 0.1, 0.15]}
        />
        <mesh
          geometry={new THREE.BoxGeometry(0.11, 0.11, 0.04)}
          material={materials.greenLight}
          position={[0, TRAFFIC_LIGHT_HEIGHT - 0.85, 0.15]}
        />
      </group>

      {/* 旧的全息平板轨道已删除：空中轨道改由 CitySkyTrack（螺旋、水平截面、全息材质）承担 */}

      {/* ── 全息广告屏（贴在朝向道路的墙面上，加法混合；deco 关闭时不渲染）── */}
      <group visible={deco}>
      <mesh
        position={[X0 + TOWER_SIZE + 0.05, 46, Z0 + TOWER_SIZE * 0.55]}
        rotation={[0, Math.PI / 2, 0]}
      >
        <planeGeometry args={[16, 16]} />
        <sprite material={halos.cool} position={[0, 0, 0.3]} scale={[22, 22, 1]} />
        <meshBasicMaterial
          map={screens.holo[0]}
          color="#9fc6d8"
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
          opacity={Math.min(0.62, 0.3 + neon * 0.2)}
        />
      </mesh>
      <mesh
        position={[X0 + TOWER_SIZE * 0.55, 20, BLOCK_EDGE + 0.05]}
        rotation={[0, 0, 0]}
      >
        <planeGeometry args={[11, 11]} />
        <meshBasicMaterial
          map={screens.holo[1]}
          color="#9fc6d8"
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
          opacity={Math.min(0.62, 0.26 + neon * 0.18)}
        />
      </mesh>
      </group>

      {/* ── 底层霓虹灯箱：贴在三栋楼朝路的立面上 ── */}
      {[
        { pos: [X0 + TOWER_SIZE + 0.05, 8.4, Z0 + TOWER_SIZE * 0.2] as const, rot: Math.PI / 2, tex: 0 },
        { pos: [X0 + TOWER_SIZE * 0.72, 7.6, BLOCK_EDGE + 0.05] as const, rot: 0, tex: 1 },
        { pos: [X0 + TOWER_SIZE + 0.05, 6.2, Z0 + TOWER_SIZE * 0.85] as const, rot: Math.PI / 2, tex: 2 },
      ].map((item, i) => (
        <mesh key={`sign-${i}`} position={item.pos} rotation={[0, item.rot, 0]}>
          <planeGeometry args={[7.2, 1.8]} />
          <sprite material={halos.cool} position={[0, 0, 0.25]} scale={[11, 4.6, 1]} />
          <meshBasicMaterial
            map={screens.neonSigns[item.tex]}
            transparent
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
            opacity={Math.min(0.55, 0.24 + neon * 0.14)}
          />
        </mesh>
      ))}

      {/* 旧的「店招雨棚 + 门头灯带」已删除：那两块 1.32x0.16x26 的长条就是
          用户看到的横贯整栋的黑色长条（几何体，投影在立面上）。
          底层店铺现在完全由立面着色器的店铺带承担（开合门 + 橱窗）。 */}

      {/* ── 竖直霓虹灯条：贴着三栋楼的临街立面，从裙房一直拉到楼身中段 ── */}
      {[
        { pos: [X0 + TOWER_SIZE + 0.06, 18, Z0 + TOWER_SIZE * 0.82] as const, rot: Math.PI / 2, color: '#6fe8ff', h: 26 },
        { pos: [X0 + TOWER_SIZE + 0.06, 12, Z0 + TOWER_SIZE * 0.3] as const, rot: Math.PI / 2, color: '#ff5fd2', h: 18 },
        { pos: [X0 + TOWER_SIZE * 0.22, 15, BLOCK_EDGE + 0.06] as const, rot: 0, color: '#b58bff', h: 22 },
        { pos: [X0 + TOWER_SIZE * 0.78, 9, BLOCK_EDGE + 0.06] as const, rot: 0, color: '#ffd166', h: 14 },
      ].map((bar, i) => (
        <mesh key={`bar-${i}`} position={bar.pos} rotation={[0, bar.rot, 0]}>
          <planeGeometry args={[0.42, bar.h]} />
          <meshBasicMaterial
            color={bar.color}
            transparent
            opacity={Math.min(0.55, 0.22 + neon * 0.14)}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      ))}

      {/* ── 霓虹点光：路口一盏冷光、楼脚一盏暖光，模拟招牌溢光 ── */}
      <pointLight position={[ROAD_INNER - 3, 7.5, ROAD_INNER - 3]} intensity={18 * neon} distance={34} decay={2} color="#59d4ff" />
      <pointLight position={[X0 + TOWER_SIZE * 0.6, 6, BLOCK_EDGE - 2]} intensity={12 * neon} distance={26} decay={2} color="#ff8a5c" />
      {quality !== 'low' && (
        <pointLight position={[HOLO_X, HOLO_HEIGHT + 2, -4]} intensity={10 * neon} distance={30} decay={2} color="#7cf0c0" />
      )}

      <group visible={deco}>
      {/* ── 路灯（灯锥与落地光斑属于装饰层）── */}
      {lamps.map((lamp, i) => (
        <group key={`lamp-${i}`} position={[lamp.x, 0, lamp.z]}>
          <mesh
            geometry={new THREE.CylinderGeometry(0.09, 0.11, LAMP_HEIGHT, 8)}
            material={materials.lamp}
            position={[0, LAMP_HEIGHT / 2, 0]}
            castShadow
          />
          <mesh
            geometry={new THREE.SphereGeometry(LAMP_HEAD, 12, 10)}
            material={materials.lampHead}
            position={[0, LAMP_HEIGHT + LAMP_HEAD * 0.6, 0]}
          />
          {/* 体积光锥：圆锥底面贴地、顶点在灯头，配合加法混合形成「光柱」 */}
          <mesh
            geometry={new THREE.ConeGeometry(2.0, LAMP_HEIGHT * 0.94, 14, 1, true)}
            material={materials.lampCone}
            position={[0, LAMP_HEIGHT * 0.47, 0]}
          />
          {/* 灯头光晕（假泛光） */}
          <sprite material={halos.warm} position={[0, LAMP_HEIGHT + LAMP_HEAD * 0.6, 0]} scale={[3.4, 3.4, 1]} />
          {/* 落地光斑：径向渐变圆片，让灯下有湿地面反光的感觉 */}
          <mesh
            geometry={new THREE.CircleGeometry(3.6, 24)}
            material={materials.groundGlow}
            rotation={[-Math.PI / 2, 0, 0]}
            position={[0, 0.045, 0]}
          />
        </group>
      ))}
      </group>
    </group>
  )
}
