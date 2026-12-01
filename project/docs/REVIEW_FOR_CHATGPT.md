# VIEW 项目评审材料（供外部评审 / 效果重组与场景组织重构）

> 用途：把当前实现完整、准确地交付给外部评审者（ChatGPT），用于讨论**效果重组**（哪些效果保留/合并/删除/强化）与**场景组织重构**（目录、契约、共享层如何切分）。
> 阅读方式：第 1–2 节给「是什么」，第 3 节是**全部已实现效果**（含原理、实现方式、关键参数、性能成本），第 4 节是**模型清单**，第 5–7 节是架构、性能与已知限制，第 8 节是我希望评审者回答的具体问题。
> 事实口径：代码截至 `fe1f376`；性能数据来自用户浏览器截图（F11 全屏，DPR 1.5）与项目内 `MetricsProbe`（统计一帧内所有 pass 的累加值）。

---

## 1. 主题

**VIEW（Visual Interactive Environment Worlds）** —— 面向计算机图形学课程的「三维场景实时渲染」实践项目。

一句话定位：**四个互不相干的渲染技术切片，被同一套「博物馆展台」契约统一起来**——每个场景是一件罩在展台里的微缩展品，共享同一个 Canvas、同一套相机交互、同一套后处理与画质档；差别全部在场景内部的技术实现上。

设计取向（明确写在 `init/plan.md` 并被后续实现反复校准）：

1. **原理优先、拒绝堆料**：宁可一个场景只做三四个「讲得清数学」的效果，也不做十个拼贴感强的特效。
2. **可量化**：HUD 右下角常驻 `FPS / DRAW / TRI`，每个效果都能说出每帧成本。
3. **可调**：每个场景 9–13 个参数进面板，雾、景深、菲涅尔指数、生态密度都能现场调。
4. **可解释**：每个效果在 `docs/ARCHITECTURE.md` 第 8 节有「一句话原理 + 代码位置」，答辩可逐条溯源。

技术栈：React 19.1.10 + TypeScript + Vite 8 + three 0.187 + @react-three/fiber 9.8.2 + drei 10.7.9 + zustand 5 + postprocessing 6.39（`@react-three/postprocessing` 3.2.2）。

---

## 2. 场景主体（展示形态与统一契约）

### 2.1 展示形态：博物馆展台（diorama）

- 每个场景 = **实心正方体底座**（博物馆展台）+ 其上一块**很薄的地基切片**（地表 + 被底座切开的剖面）+ 切片上的场景内容。
- 场景内容按「作者尺度 → 展台尺度」整体缩放：`k = stage.halfSize / AUTHORED_HALF`，底座侧壁的上缘用**地形高度函数反采样**（`k * sample(x/k, z/k)`），因此剖面与地形严丝合缝，视觉上像「从世界里切了一块装进展箱」。
- 关键约束（来自用户多轮反馈后固化）：**整体薄**、隆起处局部加厚、避免盆地式；顶面不加平顶兜底（否则凹陷处被盖成深色平板，用户称为「颜色空洞」）；相机默认俯视能看全展品、且厚边缘不正对相机。

### 2.2 四场景内容尺度

| 场景 | 作者尺度 | 展台 halfSize | 内容范围（裁剪后） | 竖直范围 | 默认相机 |
| --- | --- | --- | --- | --- | --- |
| 水下 Deep Sea | 55 | 10（k≈0.364） | 海床 55×55 | −8 … +20 世界（作者 −22 … +55） | `[15,12,15]`，target `[0,-1.2,0]` |
| 自然 Stylized Nature | 85 | 13（k≈0.306） | 地形 85×85 | −2 … +38（山体为主） | `[21,23,21]`，target `[0,-1,0]` |
| 城市 Neon City | 78 | 13（k≈0.333） | 街区 78×78（主干道半宽 7、长 76） | −1 … +60（中心三塔） | `[19,16,19]`，target `[0,-0.8,0]` |
| 太空 Black Hole | —（无底座） | — | 全屏 raymarch，无展台 | 自由 | `[15,12,15]`，target 0 |

### 2.3 共享契约（所有场景一致）

| 项 | 内容 |
| --- | --- |
| 唯一 Canvas | `src/engine/SceneViewport.tsx`：`fov 42`、`near 0.1`、`far 600`、`dpr` 按画质 `[0.75,1]`/`[1,2]`、`shadowMap.type = PCFSoft`、`onCreated` 设 clearColor |
| 相机 | `OrbitControls`：左键旋转 / 中键+右键平移 / 滚轮缩放；**无俯仰限制**；`R` 瞬移回初始机位；`cameraHandle.reset()/setView()` |
| 光照 | 每个场景一个 `StageLight`（方向光 + 阴影）：阴影相机按 `halfSize*1.45` 反算正交范围、光源距离 `halfSize*4.2`、mapSize 1024/1536/2048 随画质、`normalBias 0.035` |
| 环境 | `ViewportEnvironment`：drei `<Environment>` + 4 块 `Lightformer` 现场烘 PMREM（无 HDR 文件的程序化 IBL，`environmentIntensity 0.4`） |
| 雾 | `FogExp2`（Beer–Lambert 近似，`1-el(-(σd)²)`），浓度逐场景按展台尺度标定（0.008 / 0.013 / 0.011） |
| 后处理 | `ScenePostFx`：`DepthOfField`（视线落点自动对焦）→ `Bloom`（mipmapBlur）→ `BrightnessContrast` → `HueSaturation` → `Vignette` → `SMAA`；**`multisampling` 必须为 0**（见 §7） |
| 画质档 | `low/medium/high`：影响 DPR、粒子/鱼群数量、Raymarch 步数、阴影贴图尺寸、Bloom 强度（medium ×0.78）、SMAA 开关、平面反射是否更新 |
| 参数系统 | `config.ts` 的 `params: SceneParamSchema[]` → store → 场景组件读取；面板 `D` 开关、可拖动、数值框与滑条同步 |
| 调试开关 | `?fx=off|bloom|color|vignette|msaa|smaa|dof`、`?solo=<部件>|?hide=<部件>`、`?debug=1`（元素/画布/metrics/相机/WebGL 状态）、`?env=off`、`?refl=off`、`?god=1` |
| 性能预算 | high：≤70 draw calls / ≤300k triangles（当前实测均在预算内，见 §6） |

---

## 3. 效果清单（全部已实现）

> 格式：**效果名** / 用户看到什么 / 实现方式与关键细节。凡带「参数」的都能在面板里现场调。

### 3.1 通用层（`src/engine/`）

| # | 效果 | 核心效果 | 实现方式与细节 |
| --- | --- | --- | --- |
| G1 | 展台与地基剖面 | 实心正方体底座 + 一圈随地形起伏的剖面侧壁 | `diorama/DioramaBase.tsx`：底座 `boxGeometry(2h, pedestalHeight, 2h)` 纯色哑光；地基四条边各 20 段（水下 128、自然 170 段，与地形网格对齐）生成侧壁，上顶点 `y = max(silhouette(x,z), surfaceY)`，下顶点 `surfaceY - groundThickness`；底面兜底在 `groundBottom + 0.02`（只堵缝，不加平顶） |
| G2 | 方向光阴影 | 山体自阴影、树影、楼体投影 | `diorama/StageLight.tsx`：正交阴影相机 ±`halfSize*1.45`；`PCFSoftShadowMap`；`normalBias 0.035`、`bias -0.0006`；投影者：树/岩/灌木/楼体/地形/礁岩 |
| G3 | 接触阴影（AO 补丁） | 树脚、楼脚、礁石底部的「贴地窄缝暗影」 | `diorama/ContactShadows.tsx`：单个 InstancedMesh 平放四边形，片元 `falloff = pow(1-r, 2.2)` 的黑色半透明；`polygonOffset` 防 z-fight；`depthWrite:false` |
| G4 | 曲率 AO（烘焙） | 沟谷、礁脊根部自然变暗 | 地形/海床顶点循环里 8 方向邻域高度差：`ao = clamp(1 - (neighbor - y) * 0.42, 0.6, 1.08)`，乘进顶点色（零运行时成本） |
| G5 | 程序化细节法线 | 近看地表/海床有砂砾颗粒，不再是平涂 | `textures/detailNormal.ts`：周期性格点噪声（取模保证无缝）+ 三层八度，中心差分求法线 → `DataTexture`（Repeat、mipmap、anisotropy 4）。地形 `repeat 46`、海床 `repeat 26`、礁岩 `repeat 3` |
| G6 | 大气透视 | 远景自然变淡，水面/地面不再「比山更清晰」 | 自定义 ShaderMaterial 注入 three 的 `#include <fog_pars_vertex>` / `<fog_vertex>` / `<fog_pars_fragment>` / `<fog_fragment>`，并**手写** `fogColor/fogDensity/fogNear/fogFar` 四个 uniform（three 的 `refreshFogUniforms` 会直接写这四个，缺一个就运行时崩） |
| G7 | 景深（DOF） | 前景清楚、远景糊开，有摄影感 | `postprocessing` 的 `DepthOfField`：`target` 每帧写入「相机视线落点」（`OrbitControls.target`），`resolutionScale 0.5`；**放在 Bloom 之前**（先虚化再让泛光吃糊掉的亮部）；参数 `dofStrength`（bokehScale 0–4）、`dofRange`（清晰带 6–48 世界单位）；low 档与 `?fx=dof` 关闭 |
| G8 | 泛光 + 调色 + 暗角 | 霓虹/窗光/吸积盘外溢，画面有电影调性 | Bloom `mipmapBlur`（阈值 0.88–0.92、强度 0.24–0.5、radius 0.6–0.7）、`HueSaturation`、`Vignette`；space 用 Rinheart+gamma 在着色器内自管，其余交给后处理 |
| G9 | SMAA | 几何边缘不再硬锯齿 | `@react-three/postprocessing` 的 `<SMAA/>` 接在链尾（形态学 AA 必须作用于最终颜色）；`?fx=smaa` 可单关 |
| G10 | 程序化 IBL | 玻璃/金属/水面有可反射的环境 | `ViewportEnvironment.tsx`：`Lightformer` 顶部主光 + 左右补光 + 底部环形，现场烘 PMREM（1 frame、64/128 分辨率），`environmentIntensity 0.4` |
| G11 | 平面反射 | 水面/湿地有真实倒影（不是假反光条） | `fx/usePlanarReflection.ts`：每帧用镜像矩阵（`y = planeY` 反射）生成反射相机，隐藏接收面自身，渲到半分辨率 HalfFloat RT，算 `uReflMatrix = BIAS × proj × viewInv`；low/`?refl=off`/相机低于平面时强度置 0；medium 隔帧更新；反射 pass 期间关 `shadowMap.autoUpdate` 复用上一帧阴影 |
| G12 | 性能探针 | 右下角 FPS/DRAW/TRI | `MetricsProbe.tsx`：0.5 s 窗口统计；`gl.info.autoReset = false` + 每帧 `reset()`，否则 `EffectComposer` 每个 pass 都会重置计数（曾长期显示 `DRAW 1 / TRI 0k`） |
| G13 | 场景切换 | 首页 ↔ 场景、深链接、浏览器前进后退 | 自建路由（`pushState` 保留 `?fx/?solo/?debug`），`zustand` 状态机 `idle → loading → active → error`，场景组件动态 `import()` |

### 3.2 水下 Deep Sea（`src/scenes/underwater/`，13 参数）

| # | 效果 | 核心效果 | 实现方式与细节 |
| --- | --- | --- | --- |
| U1 | 海床地形 | 沙丘、局部礁脊、浅沟，边缘被切成剖面 | `terrain.ts`：`SEABED_SIZE=55`、128×128 网格；`y = -3.4 + fbm(x*0.09,z*0.09)*1.9 + fbm(x*0.13,…)*1.33 + 0.05*ripple + 3.4*gauss(礁脊) + 2.0*gauss(东礁) - 0.5*gauss(浅沟)`；顶点色 5 类（干沙/湿沙/碎石/礁岩/淤泥）+ G4 曲率 AO |
| U2 | 焦散（材质补丁） | 海底有流动的光斑网，向上的一面才亮 | `shaders/caustics.ts` v2：两层 ridged 噪声 `pow(1-|2n-1|, 7)` 以 37° 旋转叠加，再叠一层各向异性 streak（x 压缩 2.6 / y 拉伸 0.55）；`upMask = pow(worldNormal.y, 3)`（只在朝上的面）；距离衰减 `1 - smoothstep(14,46,dist)*0.65`；通过 `onBeforeCompile` 注入标准材质 `#include <color_fragment>` 之后；参数 `causticsIntensity/causticsScale/causticsSpeed` |
| U3 | 水体体积吸收 | 远处越暗越蓝，有「水」的厚度 | 同一材质补丁在 `#include <opaque_fragment>` 前做 `exp(-(depth*0.055 + 0.0006*dist))`，混向水体色 |
| U4 | 丁达尔光束（实体） | 从水面斜射下来的光柱 | `LightShafts.tsx`：7 片 6×30 平面，`soft = pow(1-|uv.x-0.5|*2, 2.4)`、纵向 `smoothstep(0,0.92,uv.y)`、噪声 shimmer，加色混合、`depthWrite:false`、`renderOrder 6`；按 `vWorldY` 与水面高度做 `aboveWater` 裁剪（水面以上不画） |
| U5 | 屏幕空间体积光（可选） | 光束被礁岩/海床剪影切开，有体积感 | `GodRays.tsx`：半分辨率深度 RT（`scene.overrideMaterial = MeshBasicMaterial{colorWrite:false}` 渲一遍场景）+ 全屏加法 pass，沿「像素→光源屏幕位置」24 次深度采样，采样点比当前像素更远才计入；乘屏幕条纹抖动与径向衰减。**默认关闭**，`?god=1` 开启（多渲一遍场景） |
| U6 | Boids 鱼群 | 鱼群成团游动、避障、有尾摆 | `FishSchool.tsx`：分离/对齐/聚合 + 归巢 + 海床/水面避障 + 个体噪声；**均匀网格分桶**（27 邻格扁平数组）把 O(N²) 降到近似 O(N)；`InstancedMesh` + `OctahedronGeometry(0.5,0)` 压扁成鱼形；顶点着色器用 `instanceMatrix[3].xz` 取相位做尾摆；前两条 2.3× 做焦点大鱼；模式 `boids/orbit/wave`，参数 `fishCount/fishSpeed/cohesion` |
| U7 | 海雪颗粒 | 水中悬浮颗粒缓慢下沉 | `MarineSnow.tsx`：`Points` + CPU 逐帧位移（下沉 0.1–0.19 + sin 漂移），到水面重生；参数 `particleCount` |
| U8 | 气泡 | 从海床上升、到水面破掉 | `Bubbles.tsx`：`Points`，上升 + 横向摆动，到 `surfaceY` 重生 |
| U9 | 斯涅尔窗 | 抬头能看到水面亮窗与临界角亮环 | `WaterSurface.tsx`：水平面片 + 径向 `smoothstep(1.0,0.42,r)` 窗口 + 临界角 `exp(-((r-0.72)/0.055)²)` 亮环 + 两层噪声波纹；顶点三组正弦做起伏；uv 采样（用世界坐标会退化成平行纹） |
| U10 | 珊瑚（分形） | 成丛的枝状珊瑚 | `Coral.tsx`：递归分形（主干 + 每节点 2–3 子枝，张角 30°–55°、长度 ×0.62、粗细 ×0.55，3 级）→ 全部枝干汇总成**单个** `InstancedMesh`（42 丛 ≈ 500 实例 / 1 draw call）；按坡度 0.85 过滤撒点；实例色 + 枝梢提亮；参数 `coralAmount` |
| U11 | 海草（风动） | 成片细长海草缓慢摆动 | `Seagrass.tsx`：4 段三角条带叶片（根宽 0.055 → 梢 0.004）+ 顶点色根深梢浅；`onBeforeCompile` 里按 `instanceMatrix[3].xz` 相位做双频正弦，权重 `pow(y/H,1.7)`（根不动、梢甩动）；26 丛 × 18 片；参数 `seagrassAmount` |
| U12 | 礁岩（置换） | 有棱有面的礁石，表面有颗粒 | `Boulders.tsx`：`IcosahedronGeometry(1,3)` + 确定性噪声径向置换（3 个频率叠加）+ G5 细节法线；按 `sampleSeabedHeight` 自动落地 |

### 3.3 自然 Stylized Nature（`src/scenes/nature/`，12 参数）

| # | 效果 | 核心效果 | 实现方式与细节 |
| --- | --- | --- | --- |
| N1 | 地形 | 草甸缓坡 + 单侧主山体 + 蛇形河谷 | `terrain.ts`：`TERRAIN_SIZE=85`；`height = 草甸(fbm×1.6) + gauss(主山体,半径0.5)×(6+ridged×13) + gauss(次山脊)×(2+ridged×5) - 河谷下切(1-smoothstep(3,15,d))×3.6`；河床压平带；边缘缓降；顶点色 4 层（草/碎石/雪/岩）+ G4 曲率 AO |
| N2 | 地表 splat + 云影 | 地表不是一片绿，有泥土/岩屑/雪线，还有云影缓慢飘过 | `terrainMaterial.ts`：`onBeforeCompile` 在 `#include <color_fragment>` 后，用坡度系数 `steep = 1-smoothstep(0.55,0.92,flatness)` 与高度权重混三层噪声 splat；云影用 `view_fbm(worldXZ*0.016 + uCloudTime*…)` 的低频遮罩压暗 42%；`uCloudTime` 每帧推进 |
| N3 | 天空穹顶 | 渐变天光 + 太阳盘/Mie 晕 + 卷云漂移 | `shaders/sky.ts`：`pow(up,0.55)` 天顶→地平线渐变；太阳盘 `pow(dot,240)*1.8` + 两级 Mie；卷云把**视线方向投影到平面**（`dir.xz/(max(dir.y,0.04)+0.20)`）后采样 fBm，随时间漂移 |
| N4 | 三层云海 | 山腰/山顶有厚云层，能穿行 | `CloudSea.tsx`：3 层半透明水平面（高度偏移 0/2.3/4.4，透明度 0.92/0.62/0.4），uv 域扭曲 fBm，`DoubleSide` + `gl_FrontFacing` 给底面单独压暗；相机与层高差 >0.8 才显示；参数 `cloudAmount/cloudHeight/cloudThickness` |
| N5 | 峰间云团 | 主峰周围漂浮的云块 | `CloudPuffs.tsx`：34 个 billboard 实例（顶点里用视图矩阵构造相机右/上方向），径向软边 + fBm 边缘；绕主峰半径 6–28 分布 |
| N6 | 河谷水面 | 河有深浅、倒影、波光、折射感 | `Water.tsx`：沿 `riverCenter(x)` 的 160 段条带；顶点恒为 `WATER_LEVEL`、每顶点 `aDepth`；片元 = Schlick 菲涅尔（`F0 0.10` + 指数 `waterFresnel` 可调）+ 折射项（按水深指数吸收混向天空/水体色）+ **平面反射**（G11，法线扰动采样）+ 三层噪声法线 + Blinn 高光 + 透明度随水深 |
| N7 | 植被（树/草/岩/灌木） | 树冠不是完美圆锥、草会摆、石头有块面 | 树 300：圆柱树干 + 3 层锥冠（12×4 段 + 双层正弦剪影位移），高度加权风动，实例色；草 6500：交叉双四边形，`instanceMatrix` 相位风动；岩石 220 `icosahedron(1,2)`；灌木 380 压扁 icosahedron |
| N8 | 植被分布规则 | 树不长在河里/陡坡上 | `slope > 0.34` 跳过、`|z − riverCenter(x)| < 5.5` 跳过、高度带限制、斑块噪声筛选 |
| N9 | 时段预设 | 晨/午/昏三套光照与雾色 | `PRESETS`：太阳方向/强度/环境光/雾色/云色成组切换（`timePreset`） |

### 3.4 城市 Neon City（`src/scenes/city/`，9 参数）

| # | 效果 | 核心效果 | 实现方式与细节 |
| --- | --- | --- | --- |
| C1 | 街区布局 | 主干道两侧贴线建筑 + 四象限街区 + 中心三塔 | `layout.ts`：`CITY_HALF=39`、主干道半宽 7、长 76；frontage 分支按宽度游标排布，四象限按 blockDepth 阵列；`fitsSlab(x,z,w,d)` **双轴**校验（margin 1.6），越界跳过（曾只校验 x，8 栋楼悬在展台外） |
| C2 | 五类建筑形态 | 板楼/塔楼/退台/斜顶/圆柱，天际线有层次 | `Buildings.tsx`：5 个 InstancedMesh（box / cylinder / pyramid / crown / roof），`pickKind(rand, height)` 按楼高分配；中心区更高（`central²*24`） |
| C3 | 窗户（片元补丁） | 窗格随楼层数变、亮灯比例随机、屋顶不长窗 | `facadePatch` 注入 `#include <emissivemap_fragment>`：`grid = vec2(5+floor(seed*3), max(2, floors))`（行数=楼层数，避免高楼窗户拉长）；`lit = step(1-litRatio, hash)`（`litRatio 0.25–0.55`）；冷暖色温插值；`win *= 1 - step(0.5, |vFaceNormal.y|)` 屏蔽顶/底面；玻璃楼窗格更密、整面冷色自发光近似天光反射；`style: glass|concrete` |
| C4 | 檐口灯带 + 航空障碍灯 | 楼顶有一圈细灯带，天台设备有红色闪灯 | 每栋 4 条 0.1 宽加色细条（内缩 0.12 防共面）+ 呼吸；屋顶设备盒 `emissive #ff3a26` 正弦闪烁 |
| C5 | 自管地面材质（积水/涟漪/车道线） | 湿地面有积水、雨点涟漪、车道线发光 | `shaders/groundMaterial.ts`：自定义 `ShaderMaterial`（自管简化光照：环境+方向光+两盏点光 Blinn）——**不用标准材质补丁**，因为「积水粗糙度/涟漪/车道线」要改三个不同 `#include`，同一锚点只能替换一次；积水遮罩 = 两层噪声 `smoothstep(0.55,0.8)`；涟漪 = 稀疏随机中心/相位/速度的扩散环，并对高度场求有限差分扰动法线（高光跟着抖） |
| C6 | 积水倒影 | 湿地里有楼群/霓虹的倒影 | 复用 G11 平面反射（`planeY=0`），在积水遮罩内按 `puddle × fresnel` 混合；`fresnel = 0.10 + 0.90·pow(1-ndv, fresnelPow)`，`reflectionFresnel` 默认 1（曾完全没有视角项，俯视时倒影一直很淡） |
| C7 | 霓虹招牌 | 立面有闪烁的灯箱/条形灯 | `NeonSigns.tsx`：4 张 256×512 `CanvasTexture`（条形灯/几何笔画/全息网格/暖色灯箱）程序化绘制 + 每个纹理一个 InstancedMesh（加法混合、`toneMapped:false`）；按相位断闪 |
| C8 | 空中环线 + 飞车 | 半透明流动光环 + 沿环线飞行的车 | `Skyway.tsx`：闭合 CatmullRom（半径 `CITY_HALF*0.62`、高度 ~15.5）+ 自建 220 段 ribbon；加法 shader 做虚线流动、边缘/中心线/轨道线三层权重；18 架实例化飞车（低画质 8） |
| C9 | 地面车流 | 主干道上有车灯流动 | `Traffic.tsx`：4 条 `CatmullRomCurve3` 车道，弧长参数化取点/切线，实例化车身 + 加色灯条；`trafficSpeed` 参数 |
| C10 | 雨（世界空间）+ 溅射 | 斜向雨丝 + 地面扩散环 | `RainLines.tsx`：`LineSegments`（容量 1600）端点随重力/风偏移，落地重生；`RainSplashes.tsx`：140 片平躺四边形，`fract(uTime·speed+seed)` 的扩散环，只落在道路走廊 |
| C11 | 地面雾 + 落地灯锥 | 街道有贴地流动雾，路灯有锥形体积光 | `GroundFog.tsx`：3 层抬升薄片 + 双层噪声密度 + 展台边缘收口；`LightCones.tsx`：4 盏 `ConeGeometry` 开口锥，`pow(1-|dot(N,V)|,1.6)` 近似体积厚度 + 竖向衰减 |
| C12 | 氛围灯 | 街道中心与路口有冷暖补光 | 两盏 `pointLight`（`[0,6,0]` 青、`[0,4,-14]` 暖），decay 2 |

### 3.5 太空 Black Hole（`src/scenes/space/`，11 参数）

| # | 效果 | 核心效果 | 实现方式与细节 |
| --- | --- | --- | --- |
| S1 | 史瓦西零测地线 raymarch | 黑洞、引力透镜（背景星空被弯折）、多重像、光子环 | `shaders/blackHole.ts`：全屏三角形；每像素反解世界射线；`h = p × v` 守恒，`h²` 只算一次；加速度 `a = −1.5·rs·h²·p/|p|⁵`；速度 Verlet；自适应步长 `dt = clamp(0.06·r²/√(h²+1e-4), 0.02, 0.8)`；`r < rs·1.02` 判捕获；`r > 40 且 dot(p,v) > 0` 判逃逸 |
| S2 | 吸积盘（体积采样 + 多重穿盘） | 盘面有湍流、丝状条纹、内热外冷 | 穿盘检测 `p.y * p_next.y < 0` → 线性插值交点 → `sampleDisk()`：开普勒差速 `spin = uTime·speed·1.4·r^-1.5`；环向噪声用 `vec2(cos a, sin a)`（**避免 atan ±π 接缝**）；螺旋臂调制 + 细丝 `fbm` + 尘埃场；温度 `pow(1-t, 2.1)`；路径吸收 `absorbed = 1 - exp(-α·dt·1.6)`，透射率累加（多次穿盘自然形成**二次像**） |
| S3 | 多普勒增亮 | 盘面一侧明显更亮（相对论 beaming） | `β = min(√(0.5·rs/max(r-rs,0.25)), 0.72)`、`γ`、`cosθ` 用盘面切向与射线夹角；`D = 1/(γ(1-βcosθ))`，亮度 × `D³`，clamp 0.3–3.2；参数 `doppler` |
| S4 | 光子环 | 黑洞边缘一圈极窄的亮环 | 解析补光：守恒量 `b = √h²`，在 `b ≈ 2.598·rs`（临界碰撞参数 `3√3/2·rs`）处叠高斯；`ringWidth`、`ringScale`、`ring` 三个参数 |
| S5 | 透镜强度可调 | 能直观对比「有无引力透镜」 | 参数 `lensing` 直接乘到加速度项（0 时退化为直线传播） |
| S6 | 星空 | 稀疏稳定星点 + 闪烁 + 亮星色差 | 三层密度（0.22%/0.6%/1.6%）、星等 `0.45+2.2·rand³`、色温蓝白↔暖黄、`twinkle` 正弦、最亮层四角星芒、亮星边缘混入蓝/粉（色差衍射）；银河带 `exp(-(dir.y·4.6)²)` |
| S7 | 星云 | 银河带附近有彩色、有视差的云气 | 三层 `fbm3`（尺度 2.6 / 6.4 / 12.5，不同流速）叠加，饱和度 `mix(luma, color, 2.1)`；带外压暗 0.80 避免整屏发灰 |
| S8 | 自适应步数 | 帧率可控 | `steps = max(70, uMaxSteps − |ndc|·55)`（画面边缘降步），`uMaxSteps` 随画质 110/170/240 × `stepQuality` |

### 3.6 首页与 UI（`src/components/`）

| # | 效果 | 核心效果 | 实现方式 |
| --- | --- | --- | --- |
| F1 | 3D 冰巨星主视觉 | 首页右侧一颗缓慢自转、带云斑的冰巨星 | `HeroPlanet.tsx`：独立轻量 Canvas；球体 + 768×384 `CanvasTexture`（纬向带幅度 8% + 横向淡云缕 + 3 处椭圆云斑）；外层倾斜 group（20°）保证「转动可见」；加色大气壳 |
| F2 | 场景卡片 | 满图卡片 + 悬停缩放 + 进入按钮 | `SceneCard.tsx`：`object-fit:cover` 预览图铺满、底部渐变压层；`←/→` 切换、`↵` 进入 |
| F3 | HUD | 返回 / 重加载 / 重置视角 / 标题内嵌场景下拉 / 画质分段 / 参数面板 / FPS | `HUD.tsx`：26 px 统一 SVG 图标；标题兼作下拉菜单；`Q` 循环画质；右下角 `FPS/DRAW/TRI` |
| F4 | 参数面板 | 可拖动的浮动玻璃面板，滑条 + 数值框同步 | `SceneParamPanel.tsx`：schema 驱动；拖动夹紧视口；标签悬浮显示说明卡片（`createPortal` 避免被面板 `overflow` 裁剪） |

---

## 4. 模型清单

**结论：当前项目 100% 程序化生成，零外部美术资源、零贴图文件、零 HDR、零 GLB。** 所有「模型」都是代码在运行时构造的 BufferGeometry 或实例。

### 4.1 几何资产（按场景）

| 场景 | 资产 | 几何来源 | 规模 | 实例数 / draw call |
| --- | --- | --- | --- | --- |
| 水下 | 海床 | `PlaneGeometry` 128×128 顶点位移 + 圆形裁剪 | ≈32k tris | 1 mesh / 1 call |
| 水下 | 礁岩 | `IcosahedronGeometry(1,3)` + 噪声径向置换 | 5×1280 tris | 5 mesh / 1 call（共享材质） |
| 水下 | 珊瑚 | 6 边锥枝干递归分形 | 16 丛 ≈ 180 段 | 1 InstancedMesh / 1 call |
| 水下 | 海草叶 | 4 段三角条带（16 顶点） | 12 丛 × 18 ≈ 216 叶 | 1 InstancedMesh / 1 call |
| 水下 | 鱼 | `OctahedronGeometry(0.5,0)` 压扁 | 8 tris | 28（可调） / 1 call |
| 水下 | 海雪 / 气泡 | `Points` | 320 / 30 点 | 1 call each |
| 水下 | 光束 | `PlaneGeometry(6,30)` | 7 片 | 7 call（或合并为 1） |
| 自然 | 地形 | `PlaneGeometry` 方格 + 顶点色 + AO | ≈56k tris | 1 / 1 |
| 自然 | 树（树干+树冠） | `CylinderGeometry` + 3 层 `ConeGeometry(…,12,4)` 剪影位移 | 260 tris × 60 | 2 InstancedMesh / 2 call |
| 自然 | 草叶 | 交叉双四边形 | 8 tris × 11000 | 1 / 1 |
| 自然 | 岩石 / 灌木 | `IcosahedronGeometry` | 80 / 20 tris | 48 / 80，2 call |
| 自然 | 水面 | 160 段条带 | ≈1.3k tris | 1 / 1 |
| 自然 | 云海 / 云团 | 3 个水平面 + 34 billboard | 6 tris each | 4 call |
| 自然 | 天空 | 倒置球（或全屏） | 数百 tris | 1 / 1 |
| 城市 | 建筑主体/圆柱/斜顶/冠带/屋顶 | Box / Cylinder / 四棱台 / Box | ≈18 栋（缩略化后） | 5 InstancedMesh / 5 call |
| 城市 | 地面 / 道路 | Plane（2 张） | 2 tris each | 2 / 2 |
| 城市 | 车 / 飞车 | Box + 灯条 Box | 10 + 6 | 4 call |
| 城市 | 路灯 | Cylinder + Sphere | 2 InstancedMesh | 2 call |
| 城市 | 招牌 | `PlaneGeometry` + CanvasTexture | 4 组 | 4 call |
| 城市 | 环线 | 自建 ribbon 220 段 | ≈1.8k tris | 1 / 1 |
| 城市 | 雨 / 溅射 | `LineSegments` / 四边形 | 1600 段 / 140 片 | 2 call |
| 太空 | 黑洞 | 全屏三角形（着色器内成像） | 1 tris | 1 / 1 |

### 4.2 贴图（全部程序化）

| 场景 | 贴图 | 生成方式 |
| --- | --- | --- |
| 通用 | 细节法线 | `textures/detailNormal.ts`：周期格点噪声 + 中心差分 → `DataTexture` 256² |
| 城市 | 招牌 4 张 | `createSignTextures()`：`CanvasTexture` 256×512 手绘图形 |
| 首页 | 冰巨星表面 | `createIceGiantTexture()`：768×384 `CanvasTexture` 逐像素 |
| 场景 | 缩略图 4 张 | 早期 SVG 占位（`public/assets/images/scenes/*.svg`） |

### 4.3 若引入真实模型：替换点（已预留）

| 目标 | 接入点 | 备注 |
| --- | --- | --- |
| 鱼 GLB（带骨骼） | `underwater/components/FishSchool.tsx` 把 `OctahedronGeometry` 换成 `useGLTF` + `SkeletonUtils.clone` | 需克隆骨架；实例化改为逐条 mesh 后 draw call 会涨，建议保留 48 条上限 |
| 建筑模块化（窗框/空调机/屋顶设备） | `city/components/Buildings.tsx` 增加第 6 个 InstancedMesh | 与 5 类形态共享实例变换即可 |
| 雕刻海床 / 岩石 | `underwater/terrain.ts` 的 `createSeabedGeometry` 或 `Boulders.tsx` | 注意 `silhouette` 依赖 `sampleSeabedHeight`，换模型需同步高度函数 |
| HDR 环境 | `engine/ViewportEnvironment.tsx` 换 `<Environment files=… />` | 现为 Lightformer 程序化 IBL 兜底 |
| 焦散/噪声明贴图 | `underwater/shaders/caustics.ts`、`engine/shaders/noise.ts` | 现为 GLSL 程序化噪声 |
| 中文字体 | `src/styles/global.css` `@font-face` | 现用系统字体栈 |

---

## 5. 代码组织

```
src/
├─ app/          入口 App、useSceneRouter（pushState/popstate）、sceneRegistry（元数据 + 动态 import）、sceneController（zustand 状态机 + 参数 + metrics）
├─ engine/       唯一 Canvas（SceneViewport）、相机（CameraController/camera）、展台（diorama/）、后处理（fx/）、噪声与细节法线（shaders/、textures/）、背景（Backdrop）、IBL（ViewportEnvironment）、性能探针（MetricsProbe）
├─ components/   home/（首页、卡片、星球）、scene/（HUD、参数面板、加载/错误/调试面板）
├─ scenes/       四个自包含场景：Scene.tsx（内容装配）+ config.ts（相机/展台/后处理/参数 schema）+ components/ + shaders/ + terrain.ts
├─ types/        唯一的契约文件 scene.ts
└─ styles/       global.css（单文件，按区块注释）
```

关键约束（组织重构时必须保留）：

1. **只有一个 `<Canvas>`**，场景组件不创建 canvas；切换场景只换子组件，Canvas 常驻。
2. **单向依赖**：`app → engine ← scenes`；scenes 之间唯一的横向依赖是 `city/layout.ts` 从 `nature/terrain.ts` 引入 `mulberry32`（这是当前唯一的跨场景耦合，值得重构掉）。
3. **config 是契约**：`params` 的 key 必须与 `Scene.tsx` 读取的 key 一致（曾有面板与场景不一致的 bug，现在靠 grep 逐项核对 + `defaultSceneParams`）。
4. 每个场景的 `Scene.tsx` 目前同时负责：参数解读、光照、内容装配、`?solo` 开关、生态密度、后处理输入（部分）——**这是「效果与场景耦合」的主要位置**，也是重构最想动的部分。

---

## 6. 性能（实测）

| 场景 | draw calls | triangles | FPS（用户截图） | 备注 |
| --- | --- | --- | --- | --- |
| 水下 | ≈54 | ≈36k | 51–60 | 含后处理 pass；鱼群 CPU 分桶是主要 CPU 开销 |
| 自然 | ≈48 | ≈195k | 45–56 | 地形 56k + 草 52k + 树 78k |
| 城市 | ≈38–67 | ≈5–12k | 51–61 | draw call 主要在招牌/车/路灯/雨 |
| 太空 | ≈18 | 0k（全屏） | 16（240 步）/ 60（低档） | raymarch 是 GPU 瓶颈，步数随画质 |

主包 ≈1.45 MB / gzip ≈ 420 kB（四场景各自分包 13–39 kB）；有 >500 kB 体积警告（未处理，见 `docs/STATUS.md` T2）。

---

## 7. 已知限制（评审时请一并考虑）

1. **无 HDR 环境反射**：用 Lightformer 现场烘 PMREM 兜底，玻璃/水面的反射是「程序化天空」而非真实环境。
2. **`multisampling` 必须为 0**：本机 Chromium+D3D11 下 `EffectComposer` 的 MSAA × Bloom half-float RT 会产出垃圾帧缓冲（整屏纯白/纯黑交替），因此抗锯齿只能靠链尾 SMAA。
3. **无实时 GI / 无 SSAO**：暗部靠曲率 AO 烘焙 + 接触阴影贴片近似。
4. **体积光默认关闭**：屏幕空间 GodRays 要多渲一遍场景，用 `?god=1` 预览。
5. **无浏览器自动化**：开发环境无法启动浏览器（沙箱限制），所有画面验收靠用户截图；因此引入过两次「整屏黑/白」事故，现在靠 `npm run check`（typecheck + GLSL 语法 + 注入片段保留字/varying 检查）兜底，但**没有真正的 GLSL 语义编译**。
6. **React 锁 19.1.10**：19.3 的 Activity 桥与 R3F 9.8.2 组合会触发 `props === null` 渲染异常（已定位为 R3F/React 版本交互问题）。
7. **场景间唯一横向依赖**：`city/layout.ts` ← `nature/terrain.ts` 的 `mulberry32`。
8. **参数数量偏多**：水下 13 / 自然 12 / 城市 9 / 太空 11，展示时面板显得满。

---

## 8. 希望评审者回答的问题

**A. 效果重组**

1. 四个场景里，哪些效果属于「讲得清、视觉收益高」，应当作为答辩主线保留并强化？哪些属于「实现成本高但观众读不出来」，建议删掉或降级为可选开关？
2. 现在有两套光束实现（实体软平面 + 屏幕空间深度遮挡），是否应保留两者并默认开启哪一套？还是统一成一种？
3. 水下生态（珊瑚/海草/礁岩）与城市细节（招牌/车流/环线/雨）在画面里已经比较「满」，是否应该做**减法**（减少元素、提高单体质量）以更接近游戏引擎观感？
4. 通用后处理链（DOF → Bloom → 调色 → 暗角 → SMAA）的顺序与强度是否合理？有没有更「电影感」的替代顺序或 LUT 方案？
5. 是否值得把「无 HDR 的程序化 IBL」升级为真实 HDR + 反射探针？投入产出比如何？

**B. 场景组织重构**

6. 当前 `Scene.tsx` 同时承担参数解读、光照、内容装配、调试开关，是否应该拆成「场景描述（声明式 config/JSON）+ 渲染器（engine 侧通用装配器）」？还是保持每个场景自包含、接受重复？
7. 共享效果（雾、平面反射、景深、体积光、接触阴影）应该由场景显式声明，还是抽成「效果预设」由 engine 统一装配？两种方式的取舍？
8. 四场景的目录结构（`Scene.tsx` + `components/` + `shaders/` + `config.ts`）是否需要演进为「feature 目录」（每个效果一个目录，含 shader/材质/参数）？这对答辩讲解与代码复用的影响？
9. 参数系统（schema → 面板）目前是「场景自带 9–13 项平铺」，是否应改为「分组 + 预设（低/中/高/电影感）」？面板信息架构应如何调整？
10. 如果只允许再做 2–3 天的重构，你会把力气放在哪：效果统一（光束/反射/阴影）、场景装配器抽象、还是资产管线（GLB/HDR）？

---

## 附录：关键命令

```bash
npm install --cache ./.npm-cache     # 沙箱内 npm 缓存必须在工作区（否则 EPERM）
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
npm run check                        # typecheck + GLSL 语法 + 注入片段检查
npm run build && npm run preview
```

调试开关（追加在 URL）：`?fx=off|bloom|color|vignette|msaa|smaa|dof`、`?solo=backdrop|stage|roads|buildings|neon|wet|traffic|skyway|rain`、`?hide=…`、`?debug=1`、`?env=off`、`?refl=off`、`?god=1`。
