# 效果实现手册（SHADERS）

> 面向「想学 / 想改 / 想答辩讲清楚」的读者。每个效果给出：**数学 → 代码位置 → 参数 → 性能与陷阱**。
> 代码锚点用「文件 + 符号名」表示（行号会随改动漂移，符号名不会）。
> 架构层面的数据流见 [`ARCHITECTURE.md`](./ARCHITECTURE.md)。

通用约定：
- 所有噪声都是 **程序化值噪声 + fBm**，共享实现在 `src/engine/shaders/noise.ts`（`view_hash21 / view_noise / view_fbm`）；
- 所有「补丁式」材质通过 `onBeforeCompile` 注入 three 的 `#include <...>` 锚点，并**必须**设置 `customProgramCacheKey`（否则不同补丁会共用编译缓存 → 静默失效）；
- 颜色：着色器输出**线性值**，不要自己再做 gamma（见 ARCHITECTURE §7.4）。

---

## 1. 水下 Deep Sea

文件：`src/scenes/underwater/`

### 1.1 焦散 Caustics（片元增量 + 体积吸收）

- **数学**：两层 ridged 噪声
  `n = fbm(p·s + t·v)`，`c = 1 − |2n − 1|`，`layer = c^7`（提等值线，模拟水面聚焦光斑）；
  第二层旋转 37° 叠加，结果 `clamp(sum, 0, 1.8)`；
  只照「朝上的面」：`mask = clamp(worldNormal.y, 0, 1)^2`；
  随深度吸收：`T = exp(−(0.055·depth + 0.0006·|cam − p|))`，向水体色偏移。
- **代码**：`shaders/caustics.ts`
  - `CAUSTICS_GLSL`：`view_causticLayer` / `view_caustics`
  - `UNDERWATER_FRAGMENT_GLSL`：`view_applyWaterAbsorb`
  - `applyCaustics(material, uniforms)`：顶点注入 `vCausticWorldPos`、`vCausticWorldNormal`；片元在 `#include <color_fragment>` 后加焦散、在 `#include <opaque_fragment>` 前做吸收
- **参数**：`caustics`（强度倍率，0–2）、`causticsScale`（世界 UV 缩放，越大光斑越密）
- **性能/陷阱**：
  - 用 `vNormal.y` 是**视图空间**，相机会让遮罩漂移 → 必须用 `mat3(modelMatrix) * normal` 的世界法线（已修）；
  - 焦散密度过高会变成「塑料网格」观感，默认值已回调到 `scale 0.32 / intensity 0.8`。

### 1.2 丁达尔光束 Light Shafts

- **数学**：面向相机的软边平面，`edge = 1 − |uv.x − 0.5|·2`，`soft = edge^2.4`，
  纵向 `vfade = smoothstep(0, 0.92, uv.y)`，噪声调制 `shimmer`；
  `alpha = soft · vfade · shimmer · intensity · 0.30`（clamp 0.55）。
- **代码**：`components/LightShafts.tsx`（`ShaderMaterial`，`AdditiveBlending`、`depthWrite:false`、`renderOrder 6`）
- **参数**：`beamIntensity`
- **陷阱**：透明 + 加色必须关 `depthWrite`，否则会互相遮挡出硬边；多片叠加时 `renderOrder` 要统一。

### 1.3 鱼群 Boids

- **数学**：`a = w_s·分离 + w_a·对齐 + w_c·聚合 + w_b·边界/归巢`；
  分离半径 1.5、感知半径 4.2；三种模式权重表 `MODE_WEIGHTS`（boids / orbit / wave）；
  速度上下限 + 个体噪声；位置更新后 `setFromUnitVectors(+Z, dir)` 求朝向。
- **代码**：`components/FishSchool.tsx`（`seedFor` / `positionAt` / `MODE_WEIGHTS`），网格分桶（27 邻格）把 O(N²) 降到近似 O(N)。
- **参数**：`fishMode / fishCount / fishSpeed / cohesion`
- **性能**：`InstancedMesh` + `DynamicDrawUsage`，`frustumCulled=false`；每帧只写矩阵，不重建几何。
- **陷阱**：模式切换用 `key={count-mode}` 强制重挂载，避免旧速度残留导致炸群。

### 1.4 其它
- 海雪：`components/MarineSnow.tsx`，`Points` + CPU 逐帧位移（`delta` 钳制 0.05 防跳帧），到 `yMin` 重生。
- 水体雾：`useSceneEnvironment({ fogExp2 })`，three 的实现是 `1 − exp(−(σd)²)`，不是严格 Beer–Lambert，参数含义是「浓度」。

---

## 2. 自然 Stylized Nature

文件：`src/scenes/nature/`

### 2.1 地形高度场

```
h = 草甸 fBm
  + smoothstep(38,68,r) · (6 + ridge^1.35 · 32)      ← 外圈山体
  + 主峰 gauss((-0.30,-0.36), σ=0.40) · (14 + ridge·20)
  + 峰顶锥 exp(-d²/0.010) · 13
  + 次山脊 / 第三尖峰 gauss(...) · (5..7 + ridged·9..10)
  − 河谷 (1 - smoothstep(2.5,12,|z - riverCenter|)) · 1.6
```
- **代码**：`terrain.ts` 的 `height()` / `sampleHeight()` / `sampleSlope()` / `createNatureTerrain()`
- **崖壁台阶化**：只在 `cliff = smoothstep(0.30,0.62, massifMask·ridge) · smoothstep(0.35,0.7, spur+massif)` 区域把
  `y` 向 `round(y/2.4)·2.4` 混合 `cliff·0.6` → 得到可读的地层台阶。
- **顶点色**：按高度/坡度在草 / 岩 / 雪 / 碎石 / 沙之间混合（`hNorm = (y+2)/36` 决定雪线约 y≈22）。
- **陷阱**：山体中心必须落在展台范围内（裁剪后 ±halfSize），否则「山在盒子外面」。

### 2.2 天空 SkyDome（程序化卷云）

- **数学**：天顶→地平线 `pow(up, 0.55)` 渐变；太阳盘 `pow(dot(dir,sun), 240)·1.8` + 两级 Mie；
  卷云：把视线方向投影到平面 `cuv = dir.xz / (max(dir.y,0.04) + 0.20)`，再采样 fBm 并随时间漂移；
  云色按 `pow(dot(dir,sun),1.4)` 向阳偏暖。
- **代码**：`shaders/sky.ts`（`SKY_VERTEX/SKY_FRAGMENT`）+ `components/SkyDome.tsx`（`renderOrder -1000`）
- **陷阱**：投影分母要 clamp 下限，否则地平线以下 `dir.y→0` 会拉出条状拉伸。

### 2.3 云海三层 + 峰间云团

- **三层**：`LAYERS = [{offset 0, scale 1, speed 1, opacity .92}, {2.3, 1.55, .72, .62}, {4.4, 2.3, .5, .4}]`，
  每层独立 `ShaderMaterial`，`uv` 域扭曲 fBm + 边缘淡出 + 假光照厚度；`flow = vec2(t·0.014·speed, t·0.006·speed)`。
- **代码**：`components/CloudSea.tsx`（`baseHeight` / `thickness` 由参数注入）、`components/CloudPuffs.tsx`
- **云团**：34 个 billboard 实例，顶点里用 `viewMatrix` 的行构造相机 right/up 做面向屏幕，实例属性 `aScale/aSeed`，片元 `smoothstep(1.0,0.18,r)` 软边。
- **参数**：`cloudHeight`（默认 22 ≈ 主峰 2/3 处）、`cloudThickness`、`cloudAmount`
- **性能**：云海是 3 个全屏级透明面片（overdraw 高），low 档可减层；云团 `frustumCulled=false`。

### 2.4 河谷水面

- **数学**：Schlick 菲涅尔 `F = mix(0.02, 1, (1 − N·V)^5)`，混「深水色 ↔ 天空反射」；
  Blinn-Phong 波光 `pow(N·H, 220)·2.4`；双层滚动噪声扰法线；岸边泡沫按 `|uv.y − 0.5|` 外侧生成。
- **代码**：`components/Water.tsx`（沿 `riverCenter(x)` 生成 160 段条带几何，`quality: off|basic|full`）
- **陷阱**：水面与地形共面会 z-fight → `polygonOffset` + `depthWrite:false` + `renderOrder 3`。

### 2.5 风动植被（顶点位移）

- **数学**：`sway = sin(t·w1 + phase) · 0.62 + sin(1.7x + 1.3) · 0.38`；
  相位取 `instanceMatrix[3].xz`（每株不同）；树干固定、树冠按 `smoothstep(0, 3.4, y)` 加权。
- **代码**：`components/GrassField.tsx`（7600→按 quality 缩放，交叉双四边形）、`components/Trees.tsx`（`createCanopyGeometry`）、`components/Shrubs.tsx`
- **参数**：`windStrength / windSpeed`
- **陷阱**：散布范围必须由 `TERRAIN_SIZE` 推导（曾写死 62 → 草长到展台外空中）。

---

## 3. 城市 Neon City

文件：`src/scenes/city/`

### 3.1 城市布局与五类建筑

- **布局**：`layout.ts` 的 `createCityLayout(seed)`：十字主干道（`AVENUE_HALF=7`、`AVENUE_LENGTH=76`）贴线 frontage + 四象限次级街区 + 中心三塔；所有建筑必须过 `fitsSlab(x, z, w, d)`（双轴 + margin 1.6）。
- **五类形态**：`BuildingKind = 'slab' | 'tower' | 'setback' | 'slant' | 'cylinder'`，由 `pickKind(rand, height)` 决定；`components/Buildings.tsx` 用 5 个 `InstancedMesh`（主体盒 / 圆柱 / 斜顶 / 冠带 / 屋顶设备）拼装，5 draw calls。
- **窗户补丁**：`facadePatch()` → `#include <emissivemap_fragment>` 后注入：
  `grid = vec2(5 + floor(seed·3), max(2, floors))`（**行数按楼层数**，否则高楼窗户被拉长），
  `win` 窗洞 step 组合 × `(1 − step(0.5, |faceNormal.y|))`（**把顶/底面屏蔽掉**，曾出现「屋顶长窗」），
  双哈希 `lit`、冷暖混色、底商灯带 `shop = (1 − step(0.10, uv.y)) · …`。
  `customProgramCacheKey = 'view-city-facade-v3'`。
- **参数**：`neonIntensity`

### 3.2 地面 / 积水（自管 ShaderMaterial）

- **为什么不用 `MeshStandardMaterial` 打补丁**：积水要改 `roughness`、涟漪要 `emissive`、车道线也要 `emissive`，同一个 `#include` 只能替换一次，后一次会静默失效；且无环境贴图时 `metalness 0.5 + roughness 0.05` 会渲染成纯黑。
- **数学**：两层噪声积水遮罩 `puddle = smoothstep(0.55, 0.8, n)`；
  涟漪：每格随机中心/相位/速度的同心环，只 45% 格子活跃；
  自管简化光照：环境 + 方向光 + 两盏点光 `1/(1 + d²·0.06)` 衰减 + Blinn 高光；
  车道线 `step(0.001, uNeon)` 门控。
- **代码**：`shaders/groundMaterial.ts`（`createGroundMaterial` / `GroundUniforms{uTime, uWetness, uNeon}`）+ `components/Roads.tsx`
- **参数**：`wetness`
- **性能**：地面是一个 96 段圆盘 + 两条矩形，共 3 draw calls。

### 3.3 霓虹招牌 / 灯带 / 空中环线

- **招牌**：`components/NeonSigns.tsx`，4 张 `CanvasTexture`（条形灯 / 几何笔画 / 全息网格 / 暖灯箱）各一个 `InstancedMesh`，`AdditiveBlending`、`depthWrite:false`、`toneMapped:false`；断闪 = `sin(phase) > −0.92 ? 1 : 0.25`。
- **湿地反光**：`components/WetReflections.tsx`，把所有临街楼的「楼面→路面」渐变条合进一个 `BufferGeometry`（1 draw call），长度随 `wetness` 变化。
- **空中环线**：`components/Skyway.tsx`，闭合 CatmullRom（半径 `CITY_HALF·0.62`、高度 `15.5 + sin(2θ)·1.6`）+ 220 段带状几何 + 加法 dash 流动；18 架实例化飞车。
- **车流**：`components/Traffic.tsx`，4 条 CatmullRom + `getPointAt/getTangentAt` 弧长参数化，端点由 `CITY_HALF` 推导。
- **雨**：`components/Rain.tsx`，`Points`，顶点按视距算点大小、片元把圆点裁成竖线，`addUpdateRange` 只声明变化段。

---

## 4. 太空 Black Hole

文件：`src/scenes/space/`

### 4.1 史瓦西零测地线（全屏 raymarch）

- **数学**（`rs = 1`）：光子轨道满足
  `d²u/dφ² + u = 3/2 · rs · u²`（`u = 1/r`），等价于笛卡尔形式下
  `a = −1.5 · rs · h² · p / |p|⁵`，其中 `h = p × v` 守恒（只算一次 `h²`）；
  积分用**速度 Verlet**（二阶精度、可逆），步长
  `dt = clamp(0.06·r² / sqrt(h² + 1e-4), 0.012, 0.65)`（近处小、远处大）；
  `r < rs·1.02` → 被捕获；`r > ESCAPE_R && p·v > 0` → 逃逸，采样背景星空。
- **吸积盘**：穿盘判据 `p.y · p_next.y < 0`，线性插值交点 `f = p.y/(p.y − p_next.y)`；
  多次穿盘自然得到**二次像**与光子环；盘面着色：
  `spin = t · diskSpeed · 1.4 · r^(−1.5)`（开普勒差速），环向噪声输入用 `vec2(cos a, sin a)`（**避开 atan ±π 接缝**），
  `temp = (1 − t)^2.1`（内热外冷），多普勒 `(1/(γ(1 − β cosθ)))³`，clamp 0.3–3.2。
- **代码**：`shaders/blackHole.ts`（`BLACK_HOLE_FRAGMENT` / `createBlackHoleUniforms`）+ `components/BlackHole.tsx`
- **参数**：`diskSpeed / diskIntensity / starDensity / nebulaIntensity / exposure / stepQuality`
- **性能**：像素成本 ≈ 步数 × 每步运算；high 240 步在 1080p 下是本项目最重的一项，low 降到 110 步并关 Bloom。
- **陷阱（真实踩过）**：
  - `vec2 sp = abs(f)`（f 是 vec3）→ 着色器编译失败 → **整屏黑且 FPS 反而 60**，用 `npm run check` 可提前抓到；
  - 环向条纹若直接用 `atan` 作为噪声坐标，会在 ±π 处出现扇形硬接缝；
  - 着色器里再写 `pow(color, 1/2.2)` 会与渲染器的 sRGB 输出叠加 → 背景发灰。

### 4.2 星空（程序化，作为天空盒）

- **数学**：三层密度（0.22% / 0.6% / 1.6%）的格点哈希星点，
  点核 `1 − smoothstep(0, 0.20, d)`（锐利小点），星等 `0.45 + 2.2·rand³`，色温蓝白↔暖黄，
  闪烁 `0.70 + 0.30·sin(t·(0.7 + 2.4h) + 43h)`，最亮层加四角星芒；
  银河带 `exp(−(3.4·dir.y)²)` × fBm 云 × 尘埃暗带，随时间极慢自转。
- **代码**：`BLACK_HOLE_FRAGMENT` 里的 `sampleSky()`
- **陷阱**：密度过高 + 点核过软 → 「像油漆」；密度低但星点锐利才像真实星空。

---

## 5. 通用组件

### 5.1 展台 DioramaBase
`src/engine/diorama/DioramaBase.tsx`：正方体底座（`pedestalColor`）+ 四条地基侧壁（上缘随 `silhouette(x,z)` 起伏，`cutColor`）+ 地表兜底平面（`groundColor`，放在地基底面）。
- **陷阱**：不要在 `surfaceY` 放平顶兜底平面（会把山谷/沙丘盖成平板 → 「颜色空洞」）；
- 侧壁分段数要与地形网格一致（`stage.edgeSegments`），否则边缘漏光。

### 5.2 后处理链
`src/engine/fx/ScenePostFx.tsx`：Bloom → BrightnessContrast → HueSaturation → Vignette。
- **陷阱**：`EffectComposer` 的 `multisampling` 必须 0（与 Bloom 的 half-float RT 冲突）；
- 最后一个 pass 做 sRGB 编码，着色器端只输出线性值。

### 5.3 调试工具
- `?fx=` / `?solo=` / `?hide=` / `?debug=1`（见 ARCHITECTURE §10）；
- `npm run check`：`tsc -b` + `scripts/check-glsl.mjs`（模板展开 → glsl-parser 语法解析 → `vec3→vec2` 维度启发式）。
