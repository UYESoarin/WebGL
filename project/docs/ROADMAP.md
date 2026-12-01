# 路线图与差距分析（ROADMAP）

> 本文合并了原来的 `PLAN_PHASE4.md`（计划与实施记录）、`BACKLOG.md`（技术债）以及 `docs/effects/*.md`（各场景深化方案）里的**未来工作**部分。
> 历史工作记录见 [`PROGRESS.md`](./PROGRESS.md)；架构与效果原理见 [`ARCHITECTURE.md`](./ARCHITECTURE.md) / [`SHADERS.md`](./SHADERS.md)。

---

## 一、与初始化总体设计（`init/plan.md`）的对照

### 1.1 P0 必须完成项（§2.1 + §4.3 验收总表）

| # | 需求 | 状态 | 说明 |
| --- | --- | --- | --- |
| 1 | 工程可安装/启动/构建 | ✅ | `npm install --cache ./.npm-cache` → `npm run dev/build` |
| 2 | 首页品牌、导航、主视觉、开始探索 | ✅ | 品牌 + Explore/About + 冰巨星主视觉（独立轻量 Canvas） |
| 3 | 场景选择卡片：缩略图/名称/翻页/进度 | ✅（简介按用户要求移除） | 卡片铺满预览图 + 圆点进度 + ←/→/↵ |
| 4 | 四场景可进入/返回/切换/重进 | ✅ | URL 路由 + 深链接 + popstate |
| 5 | 单一共享 Canvas + 按需加载 + 旧场景停止更新与释放 | ✅ | `SceneViewport` 唯一 Canvas；动态 `import()`；卸载时 `useSceneEnvironment` 还原、组件 `dispose` |
| 6 | 相机：左键旋转/中键平移/滚轮缩放/一键复位（右键平移） | ✅ | 无俯仰限制；`R` 瞬移回初始机位 |
| 7 | HUD：返回、场景名、切换入口、操作提示、参数面板开关 | ✅ | 另含 FPS/DRAW/TRI 指示 |
| 8 | 参数面板可折叠，每场景 ≥2 项有效参数 | ✅ | 每场景 4–9 项，schema 驱动 |
| 9 | 加载/失败/重试/WebGL 不可用的可理解提示 | ⚠️ 部分 | 加载、模块失败、运行时错误均有；「WebGL 不可用」未做专门兜底文案（依赖 ErrorBoundary） |
| 10 | Chrome/Edge 桌面版可用，resize 正确 | ✅ | 用户浏览器实测；resize 由 R3F 自适应 |

### 1.2 P1 重点争取（§2.2）

| 需求 | 状态 | 说明 |
| --- | --- | --- |
| 首页滚动叙事 / 分页与场景进度联动 | ⚠️ 部分 | 单页 hero + 选择器 + 关于，无滚动叙事联动 |
| 首页轻量 3D 球体 | ✅ | 冰巨星贴图 + 斜轴自转（无拖拽） |
| 场景标志性效果（光束/焦散/风动/霓虹/吸积盘） | ✅ | 四场景均有；太空为真实零测地线而非近似 |
| 开发调试模式（拾取、TransformControls、编辑并重置） | ❌ | 只有 `?debug=1` 状态面板与 `?solo/?hide` 二分；无对象拾取/编辑 |
| 交互对象点击说明卡片 | ❌ | 未做 |
| 画质档 Low/Medium/High（DPR/粒子/阴影/后处理） | ✅ | HUD 右上「低/中/高」分段控件 + `Q` 循环切换；`quality` 贯通 DPR、粒子/鱼群数量、Raymarch 步数、阴影贴图尺寸、泛光与 SMAA |
| 场景转场淡入淡出或轻量相机过渡 | ⚠️ 部分 | 有相机机位过渡；跨场景无淡入淡出 |

### 1.3 各场景子系统（§7.1–7.4）

| 场景 | 子系统 | 状态 |
| --- | --- | --- |
| 水下 | 地形（坡度材质混合） | ✅ fBm + 顶点色沙/岩/礁 |
| 水下 | 生态资产（珊瑚/海草/海绵，实例化+分布规则） | ⚠️ 程序化礁石/珊瑚/海绵，无 GLB，形状偏简单 |
| 水下 | 鱼群（三模式 + Boids + 分桶） | ✅ boids / orbit / wave + 网格分桶 + InstancedMesh |
| 水下 | 水体氛围（深度吸收/雾） | ✅ FogExp2 + 片元深度吸收 |
| 水下 | 光束 | ✅ 软边平面 + 噪声扰动 |
| 水下 | 焦散 | ⚠️ 程序化 ridged 噪声；观感偏「网格」，缺纹理化与深度调制 |
| 水下 | 粒子（气泡/浮游） | ✅ 海雪 Points；无气泡上升 |
| 自然 | 地形（FBM/域扭曲/LOD） | ✅ FBM + ridged 山体 + 崖壁台阶；无 LOD（diorama 尺度不需要） |
| 自然 | 地表材质（splat map / 多层 PBR） | ❌ 仅顶点色，无 splat/法线/粗糙度变化 |
| 自然 | 植被分布（坡度/高度权重 + 实例化） | ✅ 树/草/灌木/岩石四层 |
| 自然 | 风动（顶点 Shader + 高度权重 + 风向噪声） | ✅ |
| 自然 | 天空（大气散射/太阳高度） | ✅ 程序化渐变 + 太阳 + 卷云（非物理散射） |
| 自然 | 大气（高度雾/距离雾） | ⚠️ 仅距离雾（FogExp2） |
| 自然 | 水体（Fresnel/法线/反射） | ✅ 菲涅尔（指数可调 `waterFresnel`）+ 三层噪声法线 + 太阳高光 + 平面反射 + 深度吸收/折射插值 |
| 城市 | 建筑群（模块化/实例化/LOD） | ✅ 5 类形态 + 实例化 |
| 城市 | 自发光（窗灯/灯带/广告屏） | ✅ 窗格补丁 + 檐口灯带 + CanvasTexture 招牌 |
| 城市 | 交通（CatmullRom + 实例化） | ✅ 地面车流 + 空中环线飞车 |
| 城市 | 道路（湿地反射近似/贴花） | ✅ 自管 ShaderMaterial 做积水/涟漪/车道线；平面反射按菲涅尔与积水遮罩混合（`reflectionFresnel` 可调） |
| 城市 | 天气（雨/雾/湿润） | ✅ 雨 Points + 雾 + 积水 |
| 城市 | 后处理 Bloom | ✅ 但强度偏高、缺分档 |
| 太空 | 星空（分层星场） | ✅ 三层哈希星点 + 星等/色温/闪烁 |
| 太空 | 星云（噪声/体积） | ⚠️ 仅银河带方向的 fBm，无体积感 |
| 太空 | 黑洞中心 | ✅ 事件视界由光线捕获自然形成（优于「黑球+UV 扭曲」） |
| 太空 | 吸积盘（径向渐变/噪声/速度场） | ⚠️ 有差速与多普勒，但盘面湍流结构偏「烟」 |
| 太空 | 引力透镜 | ✅ 真实光线偏折（超出要求） |
| 太空 | 粒子（星尘/喷流） | ❌ 星尘已移除，无喷流 |
| 太空 | 参数（透镜扭曲强度） | ✅ 已有 `lensing` / `doppler` / `ring` / `ringScale` 等面板参数 |

---

## 二、现状诊断：为什么看起来「还偏粗糙」

按四张截图归纳，问题不在「效果数量」，而在**缺少让画面成立的底层信号**：

1. **没有阴影**：所有物体都像浮在表面。没有接触阴影（contact shadow）、没有方向光 shadow map、没有环境遮蔽（AO）→ 视觉上无法判断「东西在地上」。
2. **材质是平涂**：地形/展台/岩石只有顶点色或纯色，没有法线细节、没有粗糙度变化、没有微表面 → 光照无法产生高频细节，像塑料。
3. **过曝与泛光失控**：窗户/霓虹/焦散亮度远超 1，Bloom 阈值低 → 大面积糊白（城市尤其明显）。
4. **焦散是「网格」不是「光斑」**：`ridged 噪声^7` 得到的是连续等高线，缺少纹理级高频与随深度的模糊衰减。
5. **相机缺「摄影感」**：无景深、无轻微暗角渐变层次、无大气透视（远景应更淡更蓝）→ 像工程视图而非成品。
6. **植被/建筑几何太「参数化」**：锥形树、规则盒子楼，缺少剪影变化。
7. **水面/湿地无真实反射**：只有菲涅尔混天空色与加色条，缺少「倒影」这一强信号。

---

## 三、优化路线

> 原则：**先补「让画面成立」的通用信号，再精修单场景细节**。每批结束都要 `npm run check` + `vite build` + 截图对比。
> 成本口径：S ≈ 0.5 天，M ≈ 1 天，L ≈ 2 天（按本项目当前节奏估算）。

### R1 · 通用渲染地基（收益最大，四场景共享）

| # | 手段 | 技术要点 | 影响 | 成本 |
| --- | --- | --- | --- | --- |
| R1-1 | ✅ **方向光阴影贴图**（2026-12-02） | 抽 `engine/diorama/StageLight.tsx`：阴影相机按 `halfSize` 反算（正交范围 ±`halfSize*1.45`、光源距离 `halfSize*4.2`），`PCFSoftShadowMap`（Canvas `shadows`），`mapSize` 随画质 1024/1536/2048，`normalBias 0.035` 防漏光；投影体=树/岩/灌木/楼体/地形/海床岩块。**与计划的差异**：low 档不关闭而是降分辨率，实测成本可忽略 | 物体落地、地形起伏可读 | ✅ 完成 |
| R1-2 | ✅ **接触阴影 / 曲率 AO**（2026-12-02） | ①`engine/diorama/ContactShadows.tsx`：单 InstancedMesh + `aStrength` 实例属性，径向 `pow(1-r,2.2)` 软黑圆片，`polygonOffset` 防共面；城市全部楼脚、自然每棵树各 1 片（合计仍各 1 个 draw call）。②曲率 AO 烘焙进顶点色：`nature/terrain.ts` 与 `underwater/terrain.ts` 用 8 邻域平均高度差算出凹凸，凹地压暗至 0.6、山脊提亮至 1.08——零运行时成本。**R1-2b（未做）**：N8AO/SSAO 需要额外的深度渲染通道，属于 composer 级改动，本机无法开浏览器验证，单独一轮实验（先用 `?fx=` 开关灰度） | 消除「漂浮感」，成本远低于真 AO | ✅ 完成（R1-2b 待排） |
| R1-3 | ✅ **程序化法线 / 粗糙度**（2026-12-02） | ①`engine/textures/detailNormal.ts`：周期性格点噪声（`period` 取模 → 平铺无缝）+ 中心差分生成切空间法线，`DataTexture` 零网络请求；②地形与海床按 `TERRAIN_SIZE*0.55` / `26×26` 平铺细节法线，`normalScale 0.55/0.7`；③城市地面 shader 对涟漪高度场做有限差分，把坡度叠加到几何法线上，积水高光随涟漪抖动。粗糙度变化未单独做（并入 R2 场景精修） | 表面不再「平涂」 | ✅ 完成 |
| R1-4 | **色调与泛光分级** ✅ | 已落地：默认阈值 0.9 / 强度 0.5 / 平滑 0.25；各场景分别调参（城市 0.5@0.9、水下 0.4@0.88、自然 0.24@0.92、太空 0.5@0.9）；`medium` 档强度 ×0.78 | 去掉糊白，保留「亮得克制」 | S |
| R1-5 | ✅ **大气透视**（2026-12-02，`3a28243`） | ①把 `FogExp2` 真正接到两处自定义 `ShaderMaterial` 上：`nature/components/Water.tsx` 与 `city/shaders/groundMaterial.ts` 注入 `fog_pars_vertex` / `fog_vertex` / `fog_pars_fragment` / `fog_fragment`，并手写 `fogColor` / `fogDensity` / `fogNear` / `fogFar` 四个 uniform（three 对 `fog: true` 的材质每帧写这四个值，内置材质由 `UniformsLib.fog` 提供，自定义材质不补会直接抛错）；②雾浓度按展台尺度重标定：自然 `0.005 → 0.013`、城市 `0.005 → 0.011`（FogExp2 衰减为 `1-exp(-(σd)²)`，0.005 在 40 单位处只有约 4%，等于没有雾），参数面板「雾浓度」仍可自调；③其余大面（地形/楼体/底座）本就吃雾，`Backdrop` 与天空穹顶保持无雾。**与计划差异**：未做「雾色随高度/方向变化」的自定义 fog——那需要替换 `fog_fragment` 并传相机高度，本机无法开浏览器，先保证「远景确实退到雾里、层次拉开」 | 空间纵深、消除「贴纸感」 | ✅ 完成（高度/方向变体待按需补） |
| R1-6 | ✅ **景深（微缩摄影感）**（2026-12-02） | 在 `ScenePostFx` 链首插入 `<DepthOfField>`（`postprocessing` 的深度依赖效果），**自动对焦 = 相机此刻的视线落点**：`ScenePostFx` 每帧从 `cameraHandle.getTarget()`（即 OrbitControls 的 `target`）原地写入 `target` 向量，postprocessing 再用 `calculateFocusDistance(target)` 更新 `focusDistance`——平移时看哪就焦在哪（控制器未挂载时退回「世界原点 + targetY」）；`focusRange` 以世界单位给清晰带（水下 16 / 城市 18 / 自然 20，越小景深越明显），`bokehScale` 2.2–3.0（越大越糊）；两者都已接入场景参数 `dofStrength` / `dofRange`，参数面板可实时调，`resolutionScale 0.5`（半分辨率做 CoC 与散景，省一半带宽）。景深排在 Bloom 之前——先把画面按深度虚化，再让泛光拾取糊开的亮部。low 档与 `?fx=dof` 关闭。**注意**：该效果声明 `EffectAttribute.DEPTH`，composer 会自动创建深度纹理；这也是为什么 `multisampling` 必须保持 0（MSAA 缓冲与深度纹理不兼容），与 §7.2 的白屏根因是同一约束 | 立刻像「手办摄影」 | ✅ 完成 |
| R1-7 | **画质 UI 入口** ✅ | 已落地：HUD 右上「低/中/高」分段控件 + `Q` 键循环切换（影响 DPR、粒子/鱼群数量、Raymarch 步数、泛光） | 兑现 P1 需求 | S |
| R1-8 | ✅ **SMAA 抗锯齿**（2026-12-02） | `@react-three/postprocessing` 的 `<SMAA/>` 接在调色链最后（形态学抗锯齿必须作用于最终颜色）；medium/high 启用，low 关闭；`?fx=smaa` 可单独关闭用于排查。因 composer 的 MSAA 通道在本机不可用（见 `ARCHITECTURE.md` §7.2），几何边缘此前是硬锯齿 | 边缘干净、不糊 | ✅ 完成 |

### R2 · 场景精修（按截图问题逐条）

**水下**
- R2-U1 焦散纹理化 ✅（2026-12-01）：`shaders/caustics.ts` v2 —— 新增 `view_causticStreak`（x 压缩 2.6 / y 拉伸 0.55 的各向异性噪声）叠加，`upMask = pow(worldNormal.y, 3)` 收紧、加 `length(cameraPosition - worldPos)` 距离衰减；光斑从均匀网格变成有方向的丝状纹。：两层「纹理化」噪声（更高频 + 各向异性拉伸）相乘，按 `depth` 做 `mix(sharp, blur)` 模糊衰减；`upMask` 用 `pow(upMask,3)` 收紧 → 光斑只在平缓沙面出现。（M）
- R2-U2 光束改屏幕空间 ✅（基础版 2026-12-02）：`components/GodRays.tsx` —— 半分辨率深度 RT（`scene.overrideMaterial = MeshBasicMaterial{colorWrite:false}` 渲一遍场景）+ 全屏加法 pass，沿「像素→光源屏幕位置」方向累积 24 次深度采样，采样点比当前像素更远才计入（即被地形剪影遮挡处不发亮），再乘屏幕空间条纹抖动与径向衰减。因为要额外渲一遍场景，**默认关闭**，用 `?god=1` 预览；实体 `LightShafts` 仍保留做近景，两者叠加。原计划：亮部 pass + 径向模糊 + 深度相乘。（M）
- R2-U3 鱼群 ✅（基础版 2026-12-01）：顶点 `instanceMatrix[3].xz` 求相位 + `uFishTime` 做尾摆、前两条鱼 2.3 倍做焦点；数量仍由参数控制（默认 48）。，鱼体改「扁椭球 + 尾鳍面片」并用顶点动画摆动；加 2–3 条大鱼做焦点。（M）
- R2-U4 生态细节 ✅（基础版 2026-12-02）：新增 `components/Coral.tsx`（递归分形枝干 → 单 `InstancedMesh`，42 丛约 500 实例 / 1 draw call，按坡度撒点 + 实例色）、`components/Seagrass.tsx`（4 段三角条带叶片 + 顶点色根深梢浅，`onBeforeCompile` 里按 `instanceMatrix[3].xz` 相位做正弦风动，权重 `pow(y/H,1.7)`）、`components/Boulders.tsx`（icosahedron 3 级细分 + 确定性噪声径向置换 + 周期细节法线贴图 + 按海床高度自动落地）；面板新增「生态」组 `coralAmount` / `seagrassAmount`。（M）
- R2-U5 水面 Snell's window + 气泡上升粒子 ✅（2026-12-01）：`components/SurfaceWindow.tsx`（径向窗口 + 临界角亮环 + 双层噪声波纹）、`components/Bubbles.tsx`（Points 上升 + 横向摆动 + 到水面重生）。（S）

**自然**
- R2-N1 地表 splat ✅（基础版 2026-12-01）：`terrainMaterial.ts` 在 `#include <color_fragment>` 后做三层噪声 splat（草/碎石/雪/岩，按坡度与高度加权），材质仍在 `Scene.tsx` 里创建。：草/土/岩/雪四层按高度+坡度+噪声混合，每层带法线与粗糙度。（M）
- R2-N2 树剪影 ✅（2026-12-02 基础版）：`Trees.tsx` 把 `ConeGeometry(1.35,3.4,8)` 改为 12×4 段并按环绕角/高度做双层正弦位移（径向 ±18%、纵向 ±0.14），轮廓不再是完美圆；后续可换交叉面片簇。原计划：树冠由 3–5 个偏移圆锥改为「噪声剪影 + 顶点色明暗」，或换成交叉面片树（billboard 簇）。（M）
- R2-N3 云影 ✅（基础版 2026-12-01）：同一 `terrainMaterial` 里用 `view_fbm(worldXZ*0.016 + uCloudTime*…)` 生成缓慢漂移的低频云遮罩，乘到 `diffuseColor.rgb`（暗 42%）。：云海把「云密度」投到地面（在云层 shader 之外，用一张低频遮罩乘到地形亮度）。（S）
- R2-N4 水面反射 ✅（2026-12-02）：`engine/fx/usePlanarReflection.ts` —— 每帧把相机沿水面镜像、隐藏水面自身、以半分辨率 RT 重渲一次场景，水面 shader 用投影坐标按菲涅尔采样；`quality=low`/`?refl=off`/相机在水下 时自动关闭；medium 档隔帧更新，反射渲染期间复用上一帧 shadow map。原计划：
- R2-N5 崖壁台阶弱化 ✅（2026-12-01）：`terrain.ts` 台阶量化前先加 `wobble = (valueNoise(x*0.45,z*0.45)-0.5)*0.9`，量化后再减回，边界不再是一条直线。：台阶边界用噪声扰动 + 锐照亮边，避免「千层饼」。（S）

**城市**
- R2-C1 窗户分布 ✅（2026-12-01）：`layout.ts` 每栋楼生成 `litRatio`（0.25–0.55）与 `tone`（0–1 色温）；`Buildings.tsx` 片元 `lit = step(1.0 - ratio, hash)`，`winColor` 按 cool→neutral→warm 连续插值。（S）
- R2-C2 立面材质分化（部分完成 2026-12-01）：`layout.ts` 按「楼高 > 14 更可能为玻璃」分配 `style`，片元里玻璃用更细密的窗格（grid ×8+）、更小窗洞、整面冷色自发光近似天光反射；实例底色分冷/暖两套。真正的低粗糙度反射需 envMap（见 T7）。（M）
- R2-C3 湿地反射 ✅（2026-12-02）：复用 `usePlanarReflection`（平面 y=0），`groundMaterial.ts` 在积水遮罩内按法线扰动采样倒影并按 wetness/强度混合；low 档退回原有加色反光条。原计划：
- R2-C4 体积雾/光柱 ✅（基础版 2026-12-01）：`components/GroundFog.tsx`（3 层抬升薄片 + 噪声密度 + 边缘收口）、`components/LightCones.tsx`（4 盏落地灯锥，厚度 `pow(1-|dot(N,V)|,1.6)`）。：地面雾 + 2–3 个落地灯锥的体积光。（M）
- R2-C5 雨改屏幕空间 ✅（基础版 2026-12-01）：`components/RainScreen.tsx`（相机前 1.1 的 quad，列哈希生成雨丝，密度恒定）、`components/RainSplashes.tsx`（地面扩散环溅射）。：屏幕空间雨丝 + 地面溅射粒子，替代纯 3D 点雨。（S）
- R2-C6 天际线纵深（已按用户要求回退 2026-12-01）：`Skyline.tsx` 曾实现（四边 76 栋暗楼 / 1 draw call），但用户反馈「道路尽头还是有楼房，建议先不要天际线」，已删除组件与接线；若后续要做，应放在展台之外并单独控制可见性。（S）

**太空**
- R2-S1 盘面湍流 ✅（2026-12-01）：`sampleDisk` 增加螺旋臂调制 `cos(a*2 - log(r)*5 + 扰动)` 与两层细结构（`fbm(circ*7.5, r*5)` 取平方 + `smoothstep` 丝状条纹）。：多层 fBm + 螺旋臂调制 + 细丝状条纹，替代当前的「烟状」。（M）
- R2-S2 光子环增亮 ✅（2026-12-01）：利用守恒量 `b=|h|`，在 `b ≈ 2.598·RS` 处直接叠一条解析高斯细环，亮度与盘亮度联动。：在临界碰撞参数处叠加窄亮环（已有补光圈，可加宽+与盘面亮度联动）。（S）
- R2-S3 星点衍射 ✅（2026-12-01）：亮星光晕外缘按哈希混入蓝/粉互补色（色差衍射）。：亮星加十字星芒（已有四角星芒，可加色差）。（S）
- R2-S4 星云体积感 ✅（2026-12-01）：三层 `fbm3`（尺度 2.6/6.4/12.5、不同流速）叠加，形成视差感。：沿视线做 2–3 层视差噪声叠加，而不是单一方向带。（M）
- R2-S5 参数补齐 ✅（2026-12-01）：新增 `lensing` / `doppler` / `ring` 三个参数（面板「画面」组）。：暴露 `lensing`（步长/偏折倍率）与 `doppler` 开关。（S）
- R2-S6 步数自适应 ✅（简单版 2026-12-01）：`steps = max(70, uMaxSteps - length(vNdc)*55)`，画面边缘降步，省约 15–20%。：按屏幕空间梯度降低远处步数（简单版：屏幕边缘降采样）。（M）

### R3 · 实验性（本次未做，按需再评估）

以下五项都**没有**在本次交付中实现，理由是「收益 / 成本」与当前验证条件不划算（本机无法开浏览器，只能靠用户截图验收；这些项要么需要大量调参才能看出差别，要么额外一遍 pass 的帧率代价明显）：

- 体积云 raymarch（自然场景，低成本步数 + 蓝噪声抖动）——现用三层云海薄片 + 峰间云团，视觉上已能读出「云海在山腰」
- 接触阴影屏幕空间方案（SSCT）——现用 `ContactShadows` 贴地暗斑近似
- 运动模糊（相机移动时）
- AgX / LUT 色调映射——现用 ACES(Narkowicz) + 手动 sRGB 编码
- 瀑布/溪流的水花粒子——河流已有菲涅尔反射与折射插值，缺「水花」这层细节

---

## 四、技术债与已知问题

| ID | 问题 | 处理建议 |
| --- | --- | --- |
| T1 | `THREE.Clock` 弃用警告（来自 `@react-three/fiber` 内部） | 上游问题，等待 R3F 更新 three 适配；不吞警告 |
| T2 | 主包体积 ~1.27 MB / gzip ~356 kB（>500 kB 警告） | 把 drei 中未使用的模块移出；`manualChunks` 拆 `three` / `postprocessing`；或换 `@react-three/drei` 的深导入 |
| T3 | `react`/`react-dom` 锁 19.1.10 | 等 R3F 修 Activity 桥（issue #3939 / PR #3943）后再评估升级 |
| T4 | `EffectComposer` 的 `multisampling` 必须为 0 | 已在代码注释与文档记录；如需抗锯齿走 SMAA |
| T5 | dev 下批量改多文件后 `XXX is not defined` | `rm -rf node_modules/.vite` 重启 dev（Vite 转换缓存陈旧） |
| T6 | GLSL 无语义编译 | 已补 `scripts/check-shader-snippets.mjs`（保留字 + 片元 varying 声明一致性，进 `npm run check`）；仍无真正的编译器，语义错误（类型不匹配、函数签名）靠人工 + 浏览器验证 |
| T7 | ~~无 HDR/IBL 环境贴图~~ | 已用程序化 IBL 兜底：`engine/ViewportEnvironment.tsx` 用 drei `<Environment>` + 4 块 `Lightformer` 现场烘 PMREM（`environmentIntensity 0.4`，`?env=off` 可关）；若要更真实的反射，仍建议后续接 HDR（见 `RESOURCES.md` R4） |
| T8 | ~~无实时阴影（现用顶点色/AO 近似）~~ | 已由 R1-1 解决 |
| T9 | 首页无滚动叙事、无交互对象说明卡片、无 3D 拾取调试 | P1 未完成项，按需补 |
| T10 | `docs/effects/*.md` 的深化方案已并入本文 R2 | 原文件已删除，历史内容见 git |

---

## 五、建议排期（按收益排序）

1. ✅ **R1-4 泛光/色调 + R1-7 画质 UI + R1-1 阴影**：已完成，画面「立起来」。
2. **R1-2 接触阴影/AO ✅ + R1-3 程序化法线 + R1-8 SMAA**：补齐材质落地感。
3. **R2 各场景按截图优先级**：城市（窗户/反射）→ 水下（焦散/光束）→ 自然（地表/树）→ 太空（盘面湍流），约 5–6 天。
4. **R1-2b SSAO（实验）+ R2 场景精修**：R1 通用地基已全部收口，进入场景级精修。
5. **R3**：视时间余量决定。

每批完成后：`npm run check` + `vite build` + 用户截图确认 + `docs/PROGRESS.md` 记一行里程碑。
