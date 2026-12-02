# 架构说明（ARCHITECTURE）

> 目标读者：需要在本仓库继续开发 / 答辩讲解 / 做代码审查的人。
> 本文只描述「代码实际上怎么组织、数据怎么流动、为什么这样组织」，效果背后的数学见 [`ARCHITECTURE.md` 第 8 节](./ARCHITECTURE.md)。

---

## 1. 设计目标与硬约束

| 目标 | 落地方式 |
| --- | --- |
| 四个场景共用一条渲染管线，切换不重置 GPU 状态 | 全站**只有一个** `<Canvas>`（`src/engine/SceneViewport.tsx`），切场景只替换 Canvas 内的场景组件 |
| 首屏不加载任何场景代码 | 场景组件通过 `SceneMeta.load()` 动态 `import()`，Vite 自动按场景分包 |
| 每个场景可独立调节、可独立演进 | `src/scenes/<id>/` 自包含（`Scene.tsx` / `config.ts` / `components/` / `shaders/`），跨场景共享只允许走 `src/engine/` |
| 质量/性能可兜底 | `quality` 三档贯穿相机、粒子数、实例数、后处理；右下角实时 FPS / DRAW / TRI |
| 视觉语言统一（博物馆展台） | 所有场景用 `DioramaBase` + 统一相机约定 + 统一后处理链 |
| 不引入外部美术资源 | 地形/贴图/天空全部程序化（`CanvasTexture`、fBm、fresnel），资源清单见 [`RESOURCES.md`](./RESOURCES.md) |

---

## 2. 目录职责

```
src/
├─ main.tsx                 应用入口（不用 StrictMode，见 §7.3）
├─ app/
│  ├─ App.tsx               路由级分支：sceneId === null ? HomePage : SceneView
│  ├─ useSceneRouter.ts     URL ⇄ store 双向同步（pushState / popstate / 深链接）
│  ├─ sceneController.ts    zustand store：状态机 + 参数 + metrics
│  ├─ sceneRegistry.ts      场景注册表（元数据 + config + 懒加载入口）
│  ├─ SceneView.tsx         场景页壳：模块加载 → 挂载 Canvas → 叠加 HUD/加载/错误
├─ engine/                  跨场景共享的渲染基础设施（唯一允许被所有场景依赖的层）
│  ├─ SceneViewport.tsx     唯一的 Canvas，装配相机/探针/场景/后处理
│  ├─ CameraController.tsx  OrbitControls + 机位切换
│  ├─ camera.ts             模块级 cameraHandle（命令式回位）
│  ├─ useSceneEnvironment.ts scene.background / fog 的声明式设置 + 还原
│  ├─ diorama/DioramaBase.tsx  展台（正方体底座 + 地基侧壁 + 地表兜底）
│  ├─ fx/ScenePostFx.tsx    Bloom → 调色 → 暗角
│  ├─ metrics.ts / MetricsProbe.tsx  帧统计（跨 pass 累加）
│  ├─ Backdrop.tsx          渐变天空球（无 HDR 时的占位背景）
│  └─ shaders/noise.ts      共享 GLSL：hash / 值噪声 / fBm
├─ components/
│  ├─ home/                 首页（hero 星球、场景卡片、选择器）
│  └─ scene/                HUD、参数面板、加载/错误/调试面板
├─ types/scene.ts           唯一的契约文件（SceneMeta / SceneConfig / 运行时 props）
├─ scenes/<id>/             每个场景：Scene.tsx + config.ts + components/ + shaders/
└─ styles/global.css        全部样式（单文件，按功能分区注释）
```

**依赖方向（单向）**：`app → engine ← scenes`，`scenes` 之间互不 import（`mulberry32` 这类纯数学函数目前放在 `engine/math`，若没有该文件则就近复制，不做跨场景引用）。

---

## 3. 启动与路由数据流

```
浏览器地址
   │
   ├─ 首次加载：main.tsx → <App/>
   │     └─ useSceneRouter(): 解析 location.pathname
   │           /scene/:id  → isSceneId ? enterScene(id) : exitToSelector()
   │           /           → exitToSelector()
   │
   └─ sceneId 变化（store 驱动）：
         useSceneRouter 的第二个 effect 把 URL 改成 /scene/:id 或 /
         （pushState 保留 window.location.search，调试开关才不会丢）
```

- URL 是**唯一真源**的镜像，不放组件内 local state；
- 键盘/点击进入场景 → 改 store → effect 改 URL；
- 浏览器前进/后退 → `popstate` → 反推 store；
- 深链接（直接访问 `/scene/city`）走第一个 effect，与点击路径汇合到同一个 `enterScene`。

## 4. 状态机（`src/app/sceneController.ts`）

```
idle ──enterScene(id)──► loading ──markReady()──► active
  ▲                        │                        │
  │                        └──failScene(err)──► error │
  │                                    │              │
  └────────── exitToSelector() ◄───────┴──retry()──────┘
```

要点：

- `enterScene` 同时做三件事：设置 `sceneId`、状态置 `loading`、用 `defaultSceneParams(id)` **重置参数**（避免上一个场景的残留参数）；
- `params` 是所有滑块值的唯一来源，场景组件通过 props 接收，不自己存；
- `metrics` 由 `MetricsProbe` 推入 store，HUD 直接订阅；
- 组件层不写 `useEffect` 去「同步」status，`markReady/onError` 由场景与 ErrorBoundary 直接回调。

## 5. 场景页装配顺序（关键时序）

`src/app/SceneView.tsx`：

1. 根据 `sceneId` 取 `SceneMeta`；
2. **先** `meta.load()` 动态 import，`setSceneComponent(() => mod.default)`
   —— 注意这里的 `() =>` 不能省：`useState` setter 收到函数会当 updater，传组件本身会被当成 `(prev) => next` 在渲染期调用，导致 `props === null` 崩溃（历史事故，见 §7.1）；
3. 模块就绪**之后**才挂载 `<SceneViewport>`：Canvas 第一次 render 就带着完整子树，避免「空 Canvas → 再填充」的两段式提交；
4. `SceneViewport` 之上叠 `HUD / LoadingScreen / ErrorScreen / RuntimeErrorOverlay / DebugPanel`。

## 6. Canvas 内部与渲染顺序

`src/engine/SceneViewport.tsx` 的 `<Canvas>` 里，自下而上：

| 顺序 | 内容 | 说明 |
| --- | --- | --- |
| 1 | `CameraController` | 设置机位与 OrbitControls（含平滑切机位） |
| 2 | `MetricsProbe` | 只统计，不渲染 |
| 3 | 场景组件 | 内部再分：`Backdrop` → `DioramaBase` → 场景内容（内容整体包在 `<group scale={k}>` 里） |
| 4 | `ScenePostFx` | `EffectComposer`：Bloom → BrightnessContrast → HueSaturation → Vignette |

- `gl.setClearColor(meta.postfx.clearColor)` 在 `onCreated` 里设置一次；
- `multisampling` **恒为 0**：MSAA + Bloom 的 half-float RT 在 D3D11/Chromium 上会产出垃圾帧缓冲（白屏事故，见 §7.2）；
- 抗锯齿交给 `gl.antialias`；
- 颜色管理：three 的 `outputColorSpace` + composer 最后一个 pass 都会做 sRGB 编码，**着色器里不要再自己 `pow(1/2.2)`**（二次 gamma 事故，见 §7.4）。

## 7. 历史事故与设计修正（都是「为什么现在这么写」）

| # | 现象 | 根因 | 现状 |
| --- | --- | --- | --- |
| 7.1 | 进入任一场景整页黑屏，控制台 `Cannot destructure property 'active' of 'object null'` | `setSceneComponent(mod.default)` 把组件当成了 state updater，渲染期以 `null` 调用组件 | 改为 `setSceneComponent(() => mod.default)`，并在代码注释中标明 |
| 7.2 | 城市场景默认视角纯白（或纯黑），几何/相机/WebGL 全部正常 | `EffectComposer` 的 `multisampling=4` 与 Bloom 的 half-float RT 组合 | `multisampling` 固定 0；提供 `?fx=` 二分开关 |
| 7.3 | 开发期出现「同一组件挂载两次、资源被提前 dispose」 | React StrictMode 双挂载 | `main.tsx` 不启用 StrictMode（生产构建本来也不会双挂载） |
| 7.4 | 太空背景发灰 | 着色器内 `pow(color,1/2.2)` 与渲染器的 sRGB 输出叠加，暗部被编两次 | 着色器只输出线性值，色调映射只做一次 |
| 7.5 | 整屏黑但 FPS 反而 60 | GLSL 编译失败（`vec2 sp = abs(vec3)`） | `npm run check` 里增加 GLSL 语法 + 维度启发式检查 |
| 7.6 | 建筑/树木/车流越出展台 | 散布范围用写死常量，与裁剪后的地形尺寸不一致 | 统一由 `CITY_HALF / TERRAIN_SIZE / SEABED_SIZE` 推导 |
| 7.7 | `XXX is not defined`（dev 下） | 批量改多文件后 Vite 转换缓存陈旧 | `rm -rf node_modules/.vite` 重启；见 [`STATUS.md`](./STATUS.md) T5 |
| 7.8 | React 19.3 + R3F 9.8.2 下 Activity 桥导致异常 | 上游版本交互 | `react/react-dom` 精确锁定 `19.1.10`；见 [`STATUS.md`](./STATUS.md) T3 |

## 8. 参数系统

```
config.ts: params: SceneParamSchema[]
        │
        ├─ sceneRegistry.makeMeta()  放入 SceneMeta
        ├─ defaultSceneParams(id)    生成默认值 → store.params
        │
        ▼
SceneViewport(props.params) → 场景组件 → useMemo 解析 → 组件 props / uniform
```

- `SceneParamSchema`：`key / label / type(slider|toggle|select) / default / min / max / step / unit / group / description / options`；
- 面板由 schema 驱动渲染（`SceneParamPanel.tsx`），新增参数只需改 `config.ts` 与场景读取，不改 UI；
- 滑条与数值框共用同一 state，数值框用「草稿态 + 提交时夹紧」，避免输入 `0.` 被改写。

## 9. 质量档（quality）影响面

| 位置 | high | medium | low |
| --- | --- | --- | --- |
| dpr | `[1,2]` | `[1,2]` | `[0.75,1]` |
| Bloom | 开 | 开 | 关 |
| 黑洞步数 | 240 | 170 | 110（再乘 stepQuality） |
| 鱼群 / 粒子 | 全量 | 全量 | ×0.5 / ×0.45 |
| 草 / 树 / 云 | 全量 | 全量 | 0.45 / 0.7 / 0.6 |
| 雨 / 车 / 飞车 | 全量 | 全量 | 减半 |

## 10. 调试开关（只影响开发，不影响默认观感）

| 开关 | 作用 |
| --- | --- |
| `?fx=off` / `?fx=bloom,color` | 逐项关闭后处理，用于二分定位白屏/黑屏 |
| `?solo=<part>` / `?hide=<part>` | 只显示/隐藏场景某个部件（键：`backdrop/stage/roads/buildings/neon/wet/traffic/skyway/rain`，见各 `Scene.tsx` 的 `show()`） |
| `?debug=1` | 左下角调试面板：命中元素、canvas 尺寸、metrics、相机、WebGL 状态 |

## 11. 性能预算

- high 档目标：**≤ 70 draw calls、≤ 300k triangles**（右下角实时显示，`renderer.info` 跨 pass 累加）；
- 主要开销排序：黑洞全屏 raymarch（像素级 110–240 步）> Bloom > 展台侧壁 > 实例化植被/建筑；
- 所有实例化对象 `frustumCulled` 按需关闭（全屏 plane、billboard 云团），避免包围球误判。

---

## 8. 效果实现索引（原 SHADERS.md）

> 只列**核心原理**：这个效果「靠什么成立」，以及代码在哪个文件。参数与调校见各场景 `config.ts`；未完成项与深化方向见 [`STATUS.md`](./STATUS.md) 第六节。

> 只列**核心原理**：这个效果「靠什么成立」，以及代码在哪个文件。各效果的深化方向见 [`STATUS.md`](./STATUS.md) 的 R2，陷阱与事故见 [`ARCHITECTURE.md`](./ARCHITECTURE.md)。
> 约定：噪声统一用 `src/engine/shaders/noise.ts` 的值噪声 + fBm；着色器只输出线性值（不要自己 gamma）。

---

## 水下 Deep Sea（`src/scenes/underwater/`）

| 效果 | 核心原理 | 代码 |
| --- | --- | --- |
| 焦散 | 两层 ridged 噪声取 `1−|2n−1|` 再幂次提亮，只在**朝上的面**（世界法线 y）叠加；再按深度做指数吸收 | `shaders/caustics.ts` · `applyCaustics` |
| 光束 | 面向相机的软边平面：横向 `1−|uv.x−0.5|·2` 取幂、纵向渐隐、噪声抖动透明度，加色混合不写深度 | `components/LightShafts.tsx` |
| 鱼群 | Boids 三规则（分离/对齐/聚合）+ 归巢与避障，**均匀网格分桶**降低邻域查询，`InstancedMesh` 批量绘制 | `components/FishSchool.tsx` |
| 海雪 | `Points` + CPU 逐帧位移，越界回卷 | `components/MarineSnow.tsx` |

## 自然 Stylized Nature（`src/scenes/nature/`）

| 效果 | 核心原理 | 代码 |
| --- | --- | --- |
| 地形 | fBm 草甸 + ridged 山脊 + 高斯山体叠加，局部区域把高度「台阶化」得到崖壁，顶点色按高度/坡度分层 | `terrain.ts` · `height` |
| 天空 | 视线方向做天顶→地平线渐变 + 太阳盘，卷云把视线方向**投影到平面**后采样 fBm | `shaders/sky.ts` |
| 云团 | 面向相机的实例化团块：fbm 侵蚀边缘 + 球面法线受光 + 距离雾，读作体积云（不再是水平薄片） | `components/CloudVolumes.tsx` |
| 峰间云团 | billboard 实例（顶点里用视图矩阵构造朝向），径向软边 | `components/CloudPuffs.tsx` |
| 溪流 | 沿河心线条带 + 两层顺流涟漪 + 极弱天光菲涅尔 + 少量太阳碎光；透明度由「透射参数 × 水深」决定，不做平面反射 | `components/Water.tsx` |
| 风动植被 | 顶点正弦位移，相位取实例矩阵位置，树冠按高度加权 | `components/GrassField.tsx` · `Trees.tsx` |

## 城市 Neon City（`src/scenes/city/`）

| 效果 | 核心原理 | 代码 |
| --- | --- | --- |
| 布局 | 贴主干道 frontage 排布 + 四象限街区，所有建筑用双轴围栏函数保证落在展台内 | `layout.ts` · `fitsSlab` |
| 建筑形态 | 5 类形态（板楼/塔楼/退台/斜顶/圆柱）分别用实例化几何拼装 | `components/Buildings.tsx` |
| 窗户 | 标准材质片元补丁：按楼层数决定行数、双哈希决定亮灯，用对象空间法线屏蔽顶/底面 | `components/Buildings.tsx` · `facadePatch` |
| 地面/积水 | 自管 `ShaderMaterial`：噪声遮罩出积水、稀疏随机涟漪、车道线自发光（同一 include 只能改一次，所以不复用标准材质的三个补丁） | `shaders/groundMaterial.ts` |
| 招牌 / 反光 / 环线 / 车流 / 雨 | CanvasTexture 实例化招牌；楼面→路面渐变条合批；闭合 CatmullRom 带状环线；弧长参数化车流；Points 裁成竖线 | `components/{NeonSigns,WetReflections,Skyway,Traffic,Rain}.tsx` |

## 太空 Black Hole（`src/scenes/space/`）

| 效果 | 核心原理 | 代码 |
| --- | --- | --- |
| 引力透镜 | 全屏 raymarch 解光子轨道 `a = −1.5·rs·h²·p/|p|⁵`（`h = p×v` 守恒），速度 Verlet + 自适应步长 | `shaders/blackHole.ts` · `BLACK_HOLE_FRAGMENT` |
| 吸积盘 | 射线穿盘时线性插值交点并累加发光；多次穿盘自然形成**二次像**与光子环；开普勒差速 + 多普勒增亮 | 同上 · `sampleDisk` |
| 星空 | 格点哈希星点（密度/星等/色温/闪烁分层）+ 银河带 fBm | 同上 · `sampleSky` |

## 通用

| 组件 | 核心原理 | 代码 |
| --- | --- | --- |
| 展台 | 正方体底座 + 四条地基侧壁（上缘随地形轮廓起伏）+ 地表兜底 | `src/engine/diorama/DioramaBase.tsx` |
| 后处理 | `EffectComposer`：Bloom → 调色 → 暗角；**`multisampling` 必须 0** | `src/engine/fx/ScenePostFx.tsx` |
| 共享背景 | 渐变天空球（无 HDR 时的占位） | `src/engine/Backdrop.tsx` |
