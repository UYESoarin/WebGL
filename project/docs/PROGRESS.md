# VIEW 开发进度

> 进度按「阶段 / 里程碑」记录，不再逐条流水账。规划与差距分析见 [`ROADMAP.md`](./ROADMAP.md)，架构与陷阱见 [`ARCHITECTURE.md`](./ARCHITECTURE.md)。

## 一、阶段总览

| 阶段 | 目标 | 状态 |
| --- | --- | --- |
| P1 工程与骨架 | React+TS+Vite+Three+R3F 骨架、唯一共享 Canvas、场景注册、状态流、相机 | ✅ 完成 |
| P2 四场景地基 | 四场景各自的第一版可交互内容 + 参数面板 + 共享噪声 | ✅ 完成 |
| P3 展示形态 | 从「单个场景机位」改为「博物馆展台」：正方体底座 + 薄地基切片 + 统一相机与后处理 | ✅ 完成 |
| P4 表现力重构 | A 展台 / B 自然 / C 城市 / D 太空 / E 前端 / F 文档 | ✅ 完成 |
| P5 画面质量 | 按 `ROADMAP.md` 的 R1（通用地基）→ R2（场景精修）→ R3（实验）推进到「游戏级」 | ✅ R1 通用地基 8/8 收口（R1-4/R1-7/R1-1/R1-2/R1-3/R1-8/R1-5/R1-6）；R1-2b（SSAO）作为实验项待排 |

## 二、关键里程碑

| 日期 | 提交 | 内容 |
| --- | --- | --- |
| 11-24 | `4f1f7e3` | 初始化基线：仓库整理、`init/` 策划包、README 与文档模板 |
| 11-24 | `b1318ab` | 修复进入场景全黑（`setSceneComponent` updater 陷阱），四场景可互切 |
| 11-24 | `6dfdaa3` | 水下场景地基：海床 fBm、焦散材质补丁、光束、颗粒、InstancedMesh 鱼群、9 参数 |
| 11-24 | `e5f4fc1` | 自然/城市/太空三场景地基 + 水下焦散回调 |
| 11-24 | `c06ae66` | 吸积盘接缝根因与三档修复方案（文档化），11-24 最终基线 |
| 12-01 | `58f95bf` | 博物馆展台：实心正方体底座 + 薄地基切片、去盆地化地形、俯视机位、渐变背景 |
| 12-01 | `9b5c022` | 比例反转（底座更矮、地基更厚）、去掉平顶兜底（消除「颜色空洞」）、去掉俯仰限制、瞬移复位 |
| 12-01 | `7b9b740` | 内容范围裁到中心一半（海床 55 / 地形 85 / 街区 39），世界尺度不变 |
| 12-01 | `a0cf0e7` | 修复植被越出展台、车流/雨区越界、屋顶出现窗格 |
| 12-01 | `ce62d20` / `e86f485` | 自然 Sprint B：天空卷云、河谷水面、岩石、三层云海 + 峰间云团、高海拔主峰与崖壁台阶、灌木 |
| 12-01 | `95903a4` | 修复城市白屏（MSAA×Bloom 垃圾帧缓冲 → `multisampling=0`）、路由保留 query、`?fx/?solo/?debug` 开关、建筑越界、性能探针 |
| 12-01 | `a8cc088` | 城市屋顶檐口灯带 + 地面/道路自管 `ShaderMaterial`（积水与雨滴涟漪，修复地面全黑） |
| 12-01 | `9425513` | 太空 Sprint D：全屏史瓦西零测地线黑洞（多重穿盘成像、多普勒、程序化星空） |
| 12-01 | `7466294` / `64c40d7` / `6a402d2` | 太空观感修正：去掉二次 gamma、重写稀疏星空与闪烁、修复 GLSL `vec3→vec2` 维度错误导致的黑屏 |
| 12-01 | `d7822cf` | 前端 Sprint E：参数卡滑条+数值同步、卡片标签与键盘导航、首页 3D 星球、GLSL 离线校验 |
| 12-01 | `9d9b01e` → `c48c52f` | 首页/选择器返工：卡片满图、去计数与标签、星球改纯自转冰巨星、加云斑可见动效；SHADERS 精简 |
| 11-30 | `03ee359` | 文档整合：合并为 `ROADMAP.md`，`PROGRESS.md` 改为里程碑表，删除 `PLAN_PHASE4` / `BACKLOG` / `effects/` |
| 12-02 | `413f79c` | R1-4 + R1-7：泛光/色调分级重调（阈值 0.9、强度 0.4–0.5、medium ×0.78），HUD 画质档分段控件 + `Q` 键 |
| 12-02 | `94f0084` | HUD 顶栏重排：返回仅图标 + 重置视角居左、标题兼作场景下拉菜单、画质分级居右；参数面板支持拖动（含视口夹紧与吸顶标题） |
| 12-02 | `d849f74` | 参数面板收尾：开关改图标、面板内文字统一左对齐（数值框右对齐）、全局深色滚动条 |
| 12-02 | `2f1f1dd` | R1-1 方向光阴影：抽 `StageLight`（阴影相机按 `halfSize` 反算、PCFSoft、mapSize 随画质 1024/1536/2048、`normalBias 0.035`），树/岩/灌木/楼体/地形/海床岩块投影并接收 |
| 12-02 | `f81f151` | R1-6 景深：`ScenePostFx` 链首接 `DepthOfField`（场景中心自动对焦、清晰带 22–32 世界单位、半分辨率散景），low 档与 `?fx=dof` 可关 |
| 12-02 | `3a28243` | R1-5 大气透视：水面/城市地面接入 `FogExp2` chunk（补 `fogColor` 等四个 uniform），雾浓度重标定为自然 0.013 / 城市 0.011 |
| 12-02 | `cf96357` | R1-2 接触阴影 + 曲率 AO：`ContactShadows`（实例化软黑圆片，城市楼脚与每棵树）、地形/海床顶点色烘焙 8 邻域 AO |
| 12-02 | `2333a35` | R1-3 程序化细节法线：周期性 `DataTexture` 法线贴图、地形/海床平铺、城市积水涟漪法线扰动 |
| 12-01 | `a039868` | R2-C1/C2/C6 城市精修：每栋楼随机亮灯比例 25–55% 与冷/中/暖色温、玻璃幕墙（细密窗格 + 冷色自发光）与混凝土立面分化、远景天际线剪影层（76 栋无窗暗楼，1 draw call） |
| 12-02 | `316fafe` | R1-8 SMAA 抗锯齿：接在调色链末端，medium/high 启用，`?fx=smaa` 可关 |
| 12-01 | 本次 | R2 场景精修基础版：城市（窗光分布/立面分化/天际线/地雾/灯锥/屏幕雨+溅射）、自然（地表 splat + 云影 + 台阶扰动）、水下（焦散 v2/鱼尾摆/斯涅尔窗/气泡）、太空（盘湍流/光子环/星点色差/多层星云/`lensing`·`doppler`·`ring` 参数/边缘降步） |
| 12-02 | 本次 | 观感修复：水下水面重做（上方透明/下方斯涅尔窗）、气泡减密；自然河谷加深 3.6、去掉崖壁台阶、云高 22→12、机位抬高；城市雨改世界空间线段、天际线走廊拓宽；太空光子环可调 + 星云多色 |
| 12-02 | 本次 | 二轮观感修复：水下水面改用 uv 采样消除条纹、海床起伏 amplitude 0.55→1.9、光束在水面截止；自然云海双面可见（底面单独着色）、河道改为固定水面 + 顶点水深渐变、河床压平；城市移除远景天际线；太空光子环默认半径 1.2、星云提亮提饱和 |
| 12-02 | 本次 | 修两处着色器编译错误（焦散片元缺 `varying vec3 vCausticWorldNormal` → 海床整块材质失效；湿地 `float active` 用了 GLSL 保留字）；云层默认高度 12→17；新增 `scripts/check-shader-snippets.mjs`（保留字 + 片元 varying 声明一致性），并入 `npm run check` |
| 12-02 | 本次 | 修水下丁达尔丢失（`LightShafts` 未把 `uSurfaceY` 放进 uniforms，GLSL 默认 0 使 `aboveWater` 恒 0）；太空星云收窄到银河带内（band 频率 3.0→4.6、按 band^2.2 加权、饱和度 2.1）并压低带外灰底；城市移除点状雨、雨丝容量 900→1600 并加长提亮 |
| 12-02 | 本次 | 新增程序化 IBL（`ViewportEnvironment`，drei Environment + Lightformer，`?env=off` 可关）解决玻璃/金属/水面「无反射可采」；树冠几何加噪声剪影（R2-N2 基础版） |
| 12-02 | 本次 | 平面反射 `usePlanarReflection`（半分辨率镜像重渲 + 投影采样）：自然水面 R2-N4、城市湿地 R2-C3；low/`?refl=off`/相机在水下 自动关闭，medium 隔帧、反射期间复用 shadow map |

## 三、修复记录（根因索引）

| 问题 | 根因 | 修复 | 文档锚点 |
| --- | --- | --- | --- |
| 进入场景后整页黑、返回首页也黑 | `setSceneComponent(mod.default)` 被 React 当成 updater，渲染期以 `null` 调用场景组件，而错误边界在内部 | 改 `setSceneComponent(() => mod.default)` | `ARCHITECTURE.md` §7.1 |
| 城市默认视角整屏白（后处理开启时） | `EffectComposer` 的 `multisampling=4` 与 Bloom 的 half-float RT 在本机（Chromium/D3D11）产生垃圾帧缓冲 | `multisampling` 恒 0，抗锯齿交给 `gl.antialias` | `ARCHITECTURE.md` §7.2 |
| 太空背景「灰蒙蒙」 | 着色器末尾手写 `pow(1/2.2)`，与 renderer 的 sRGB 输出重复编码 | 只在线性空间做 tone map，直接输出 | `ARCHITECTURE.md` §7.4 |
| 太空整屏黑但帧率 60 | GLSL 类型错误 `vec2 sp = abs(vec3)`，编译失败 | `abs(f.xy)`；用 `npm run check` 的维度启发式防回归 | `ARCHITECTURE.md` §7.5 |
| 草叶悬在展台外 | 散布范围用写死常量 `SPREAD = 62`，与裁剪后的地形尺寸无关 | 由 `TERRAIN_SIZE` 推导 | `ARCHITECTURE.md` §7.6 |
| dev 下 `CITY_HALF is not defined` | 批量改多文件后 Vite 转换缓存与模块图不同步 | `rm -rf node_modules/.vite` 重启 dev | `ARCHITECTURE.md` §7.7 |
| `?fx=off` 等调试开关无效 | `useSceneRouter` 的 `pushState` 只写 pathname，吞掉 query | pushState 保留 `window.location.search` | `ARCHITECTURE.md` §3 |
| 城市地面「消失」 | 标准材质低 roughness/高 metalness 且场景无环境贴图 → 纯黑 | 地面/道路改自管 `ShaderMaterial`（自算光照） | `ROADMAP.md` T7 |
| 首页星球被裁成八角形 | 相机太近，球张角大于半视角 | 相机后退、fov 收窄 | `PROGRESS.md` 里程碑 |
| 星球自转看不出动效 | 纯纬向条带绕自转轴对称 | 加云斑 + 经度调制的淡带 | `PROGRESS.md` 里程碑 |
| 2026-12-02 | R1-6 修订 | 景深对焦改为「相机视线落点」（`cameraHandle.getTarget` → OrbitControls.target），`bokehScale` 2.2–3.0 / `focusRange` 16–20 提到肉眼可见；新增面板参数「景深强度 / 清晰范围」 |
| 2026-12-02 | UI 修订 | 按参考图替换三枚图标（重加载 / 切换场景 chevron / 参数面板折叠栏，20px 适配 38px 按钮）；参数说明改为「悬浮标签弹统一深色卡片」（portal 挂 body，避开面板 overflow 裁剪），删除标签下方常驻说明行 |
| 水下整片发灰、海床像消失、看不到水面 | 斯涅尔窗用了覆盖整张展台的「加法混合」大平面，默认相机在水面之上，被它整体提亮 | 换成半透明 `WaterSurface`：按 `cameraPosition.y` 与 `uSurfaceY` 判定，上方只叠 10–24% 波纹高光，下方才显示全反射顶 + 斯涅尔窗；气泡 130→54（低画质 26） |
| 城市雨丝始终平行屏幕 | 屏幕空间 quad 贴在相机前，雨丝方向与相机解耦 | 改回世界空间 `RainLines`（LineSegments，端点随重力下落、带风偏移），透视正确 |
| 太空光子环偏小、星云单色 | 环半径写死物理临界值、星云单一调色 | 环半径/粗细可调（`ringScale`/`ringWidth`），星云按低频噪声在三套调色板间过渡 |

## 四、当前可运行状态

- 启动：`npm install --cache ./.npm-cache` → `npm run dev`；检查：`npm run check`（`tsc -b` + GLSL 校验）；构建：`npm run build`；预览：`npm run preview`
- 四个场景（水下 / 自然 / 城市 / 太空）均可进入、返回、互切、深链接直达；统一共享 Canvas，单一展台形态
- 展示形态：博物馆展台（正方体底座 + 薄地基切片，地形只在局部隆起处加厚；太空不设底座直接悬浮）；相机自由环绕、不限俯仰、`R` 瞬移回初始机位
- 后处理：Bloom（低画质关闭）→ 亮度/对比/饱和 → 暗角；右下角实时 FPS / DRAW / TRI
- 参数面板：场景页 `D` 或点「参数」，每场景 6–9 项实时生效
- 全部为**程序化场景**，无外部贴图/模型依赖；资源替换点与导入清单见 `RESOURCES.md`
- 构建体积：主 chunk ≈ 1.39 MB / gzip ≈ 423 kB（有 >500 kB 警告，见 `ROADMAP.md` T2）

## 五、下一步

按 [`ROADMAP.md`](./ROADMAP.md) 第五节排期推进：

1. R1-4 泛光/色调分级 + R1-7 画质 UI 入口
2. R1-1 方向光阴影 + R1-2 接触阴影/AO
3. R1-3 程序化法线/粗糙度 + R1-8 SMAA
4. R2 场景精修（城市 → 水下 → 自然 → 太空）
5. R1-6 景深 + R1-5 大气透视收尾

每批：`npm run check` + `vite build` + 截图对比 + 本表补一行里程碑 + 一次提交。| HUD 图标显示成小点 | `.hud-btn-icon` 声明早于 `.hud-btn`，同特异性下 `padding: 8px 16px` 覆盖 `padding: 0`，38px 按钮内容盒只剩 4px，SVG 被压扁 | 选择器改 `.hud-btn.hud-btn-icon` 并显式约束 `svg` 尺寸 | `docs/PROGRESS.md` R5-1 |
| 场景页顶部灰色长条 | 移除 HUD 各按钮的空 `.tip` 伪元素（`data-tip` 已删但 class 还在，`::after` 仍参与绘制/堆叠）后消失；仍保留 `?nomask` 开关备查 | 清理 `.tip`/`data-tip`，`.hud-top` 渐变保留但不再出现灰带 | `docs/PROGRESS.md` R5-2 |
| 返回键回到首页顶部而非场景选择 | 退出场景时路由只写 `/`，未带锚点 | 退出目标改为 `/#explore`，`HomePage` 挂载后 rAF + 120ms 双保险滚到 `#explore` | `docs/PROGRESS.md` R5-3 |

