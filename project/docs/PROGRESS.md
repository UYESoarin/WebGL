# VIEW 开发进度

> 说明：任务 ID 对应 `init/plan.md` 的阶段划分与 `init/instruction/` 的工作指引。

| 日期 | 任务 ID | 计划 | 实际完成 | 状态 | 阻塞/风险 |
|---|---|---|---|---|---|
| 2026-11-24 | P1-00 | 工程初始化：React+TS+Vite+Three+R3F 骨架 | 脚手架、目录、核心类型、场景接口 | Done | 无 |
| 2026-11-24 | P1-01 | 首页骨架 | Navbar / Hero / SceneSelector / About / Footer | Done | 无 |
| 2026-11-24 | P1-02 | 共享 Canvas + 场景注册 | SceneViewport 唯一 Canvas + sceneRegistry 四场景 | Done | 无 |
| 2026-11-24 | P1-03 | 四个占位场景 | underwater/nature/city/space 占位几何 | Done | 无 |
| 2026-11-24 | P1-04 | 场景进入/退出状态流 | Zustand 状态机 + 动态 import + loading/error | Done | 无 |
| 2026-11-24 | P1-05 | 相机控制 | OrbitControls + resetCamera + R 键 + 右键平移 | Done | 无 |
| 2026-11-24 | P1-06 | URL 路由 + 运行时错误覆盖层 | `useSceneRouter`（pushState/popstate/深链接）+ `RuntimeErrorOverlay` | Done | 无 |
| 2026-11-24 | P1-07 | 黑屏事故定位与修复 | 根因：`setSceneComponent(mod.default)` 被 React 当作 updater 以 `null` 调用；改函数式写法 | Done | `b1318ab`，详见 `BLACK_SCREEN_REPORT.md` |
| 2026-11-24 | P1-08 | 访问告警清理 | `/favicon.ico` 404 → 新增 svg + 多尺寸 ico；`THREE.Clock` 警告记为上游项 | Done | 见 `docs/BACKLOG.md` B1/B2 |
| 2026-11-24 | P2-01 | 水下场景「地基」 | fBm 海床 + 焦散材质补丁 + 丁达尔光束 + 悬浮颗粒 + InstancedMesh 鱼群 + 9 项可调参数（`D` 面板） | Done | 深化 S1–S4 见 `docs/effects/underwater.md` |
| 2026-11-24 | P2-02 | 自然场景「地基」 | fBm+山脊地形 + 顶点色地表混合 + 天空穹顶 + 实例化树/草 + 高度加权风动 + 三套时间预设 + 5 参数 | Done | 深化 S1–S4 见 `docs/effects/nature.md` |
| 2026-11-24 | P2-03 | 城市场景「地基」 | 程序化街区布局 + 单 InstancedMesh 建筑 + 片元窗户 + 自发光道路 + 曲线交通 + 夜雨 + 4 参数 | Done | 深化 S1–S4 见 `docs/effects/city.md` |
| 2026-11-24 | P2-04 | 太空场景「地基」 | 三层星场 + 噪声星云 + 极坐标吸积盘 + 黑洞核心 + 4 参数 | Done | 深化 S1–S4 见 `docs/effects/space.md` |
| 2026-11-24 | P2-05 | 水下观感回调 | 焦散默认值下调（scale 0.5→0.32、intensity 0.9→0.8）；噪声 shader 上提为 `src/engine/shaders/noise.ts` 共享 | Done | 用户反馈「焦散密度偏高」 |
| 2026-11-30 | P4-00 | **回退到 11-24 基线** | 用户确认 11-30 的 diorama 全面重做（未在预期推理等级下产生、改动面过大）需整体回退；`master` 重置回 `c06ae66`，11-30 快照保存在分支 `wip/1130-diorama`（`f419491`）；`npm install` 已裁剪多余依赖，`npm run build` 通过（1.14 MB / 314 kB gzip） | Done | 回退点 `c06ae66`；快照分支仅参考、不合并 |
| 2026-11-30 | P4-01 | Phase 4 计划 | `docs/PLAN_PHASE4.md`：需求→工作包映射、Sprint A–F、取舍与风险 | Done | 见文档 |

| 2026-11-30 | P4-02 | Sprint A 共享展示层 | 展览箱展台 `DioramaBase`（正方形底座 + 地层剖面 + 底光 + 展箱棱线）、共享相机自由环绕与 0.9s 缓动回位、`ScenePostFx`（Bloom→亮度对比→饱和→暗角）、性能探针 `MetricsProbe`（2Hz 采样 FPS/DRAW/TRI）、四场景接入（`stage`/`postfx`/`tags` 进 config 与 meta） | Done | `src/engine/diorama/DioramaBase.tsx`、`src/engine/fx/ScenePostFx.tsx`、`src/engine/metrics.ts`、`src/engine/MetricsProbe.tsx` |
| 2026-12-01 | P4-B1 | 自然：天空穹顶着色器 | 天顶→地平线 pow 渐变 + 太阳盘 + 两级 Mie 晕 + 卷云 fBm（方向投影避免极区拉伸），`cloudAmount` 可调 | Done | `src/scenes/nature/shaders/sky.ts`、`components/SkyDome.tsx` |
| 2026-12-01 | P4-B2 | 自然：云海 | 单层水平面片 + 域扭曲 fBm + 边缘淡出 + 假光照厚度，铺在山腰形成分层 | Done | `components/CloudSea.tsx` |
| 2026-12-01 | P4-B3 | 自然：河谷水面 | 沿 `riverCenter` 160 段条带（贴地形高度/法线）+ 菲涅尔天空反射 + 双层噪声法线 + 太阳镜面 + 岸线/波峰泡沫；`off/basic/full` 三档 | Done（无反射 RT，见 PLAN S 系列） | `components/Water.tsx` |
| 2026-12-01 | P4-B4 | 自然：岩石散布 | InstancedMesh 220 颗，按坡度 / 河岸距 / 海拔加权，1 draw call | Done | `components/Rocks.tsx` |
| 2026-12-01 | P4-B5 | 自然：预设与参数 | 新增 `morning` 预设；新增 `cloudAmount`、`waterQuality` 参数；四场景参数 key 与 Scene 读取一致 | Done | `Scene.tsx`、`config.ts` |
| 2026-12-01 | P4-B6 | 自然：高海拔山峰与崖壁台阶 | 主峰移到展台内并抬高到作者尺度 ~34（包络×ridges + 窄高斯峰顶），次脊/第三尖峰分层；陡壁按 2.4 台阶化；雪线抬到 y≈22、加碎石色 | Done | `terrain.ts` |
| 2026-12-01 | P4-B7 | 自然：云海三层 + 峰间云团 | `CloudSea` 三层（尺度/流速/透明度各不相同）+ `CloudPuffs` 34 个 billboard 实例（1 draw call）聚在主峰周围 | Done | `components/CloudSea.tsx`、`components/CloudPuffs.tsx` |
| 2026-12-01 | P4-B8 | 自然：灌木层与云参数 | 新增 `Shrubs`（380 株、1 draw call）补齐四层植被；参数面板新增 `cloudHeight`/`cloudThickness`（共 9 项） | Done | `components/Shrubs.tsx`、`config.ts` |

| 2026-12-01 | P4-C1 | 城市：建筑形态库 5 类 | 板楼/塔楼/退台/斜顶/圆柱由实例化几何拼装，5 个 draw call；窗户行数按楼层数、顶底面法线屏蔽、底商灯带 | Done | `scenes/city/layout.ts`、`components/Buildings.tsx` |
| 2026-12-01 | P4-C2 | 城市：夜景补光 | 青/暖两盏 pointLight 提亮近景；冠带与屋顶航空障碍灯呼吸 | Done | `scenes/city/Scene.tsx` |
| 2026-12-01 | P4-C3 | 城市：霓虹招牌 | 4 张 CanvasTexture 程序化招牌（条形/笔画/全息/灯箱），加色 InstancedMesh 挂于主干道立面 | Done | `components/NeonSigns.tsx` |
| 2026-12-01 | P4-C4 | 城市：湿地面霓虹反光 | 合并加色渐变条近似湿地反射（1 draw call），`wetness` 控制延伸与亮度 | Done | `components/WetReflections.tsx` |
| 2026-12-01 | P4-C5 | 城市：空中道路与飞车 | 闭合 CatmullRom 环线 + ribbon 流动光带 + 18 架实例化飞车，`skywaySpeed` 控制 | Done | `components/Skyway.tsx` |
| 2026-12-01 | P4-C6 | 城市：稳定性修复（白屏/越界/性能数值） | ①`EffectComposer` 的 MSAA 与 Bloom 组合在本机产生垃圾帧缓冲 → `multisampling` 恒 0；②`useSceneRouter` 的 `pushState` 曾吞掉 query → 保留 `?fx=`/`?solo=`/`?debug=`；③新增 `?fx=off/bloom/color/vignette/msaa` 与 `?solo=/hide=` 二分开关、`?debug=1` 调试面板；④`fitsSlab()` 双轴校验建筑落在展台内（原只查 x）；⑤`MetricsProbe` 关闭 `gl.info.autoReset` 跨 pass 累加，DRAW/TRI 不再恒为 1/0 | Done | `engine/fx/ScenePostFx.tsx`、`app/useSceneRouter.ts`、`engine/SceneViewport.tsx`、`components/scene/DebugPanel.tsx`、`scenes/city/layout.ts`、`engine/MetricsProbe.tsx`；`docs/BACKLOG.md` E2 |
| 2026-12-01 | P4-C7 | 城市：屋顶灯带与湿地重做 | 屋顶发光盖板改为檐口细灯带（4 条/栋，1 draw call）；地面/道路改为自管 ShaderMaterial（简化光照 + 程序化积水 + 稀疏雨滴涟漪 + 车道线），修复「无环境贴图 + 低 roughness 高 metalness → 地面全黑」 | Done | `scenes/city/components/Buildings.tsx`、`components/Roads.tsx`、`shaders/groundMaterial.ts`、`components/WetReflections.tsx` |
| 2026-12-01 | P4-D1 | 太空：史瓦西零测地线黑洞 | 全屏测地线追踪：h² 守恒 + 速度 Verlet + 自适应步长 + 多次穿盘采样（正面像/二次像/光子环）；盘温度渐变 + 开普勒旋转 + 尘埃条带 + 多普勒增亮；背景程序化星空/银河带/星云 | Done | `scenes/space/shaders/blackHole.ts`、`components/BlackHole.tsx`、`Scene.tsx` |
| 2026-12-01 | P4-D2 | 太空：参数与画质档 | 新增 `exposure`、`stepQuality`（步数倍率）；画质档 low/medium/high 对应最大步数 110/170/240 | Done | `scenes/space/config.ts`、`components/BlackHole.tsx` |
| 2026-12-01 | P4-E1 | 参数卡 v2 | 滑条 + 数值输入双向同步（失焦/回车夹紧提交，↑↓ 步进）、分组标题、说明文字、单位、重置、底部快捷键提示；开关改为自绘 switch | Done | `components/scene/SceneParamPanel.tsx`、`styles/global.css` |
| 2026-12-01 | P4-E2 | 场景卡片与列表 | 卡片加技术标签 chips、hover/`--scene-accent` 变量、键盘 ←/→ 切换 + ↵ 进入、序号 x / total | Done | `components/home/{SceneCard,SceneSelector}.tsx` |
| 2026-12-01 | P4-E3 | 首页 3D 星球 | 独立轻量 Canvas：3D 值噪声大陆/云层/极冠、菲涅尔大气边、拖拽旋转 + 惯性 + 自动自转 | Done | `components/home/HeroPlanet.tsx`、`HomePage.tsx` |
| 2026-12-01 | P4-E4 | 开发期 GLSL 校验 | `scripts/check-glsl.mjs`：模板插值展开 + glsl-parser 语法解析 + vec3→vec2 维度启发式；接入 `npm run check` | Done | `scripts/check-glsl.mjs`、`package.json` |
| 2026-12-01 | P4-E5 | 首页星球与参数面板修订 | 星球改纯球体 + 顶层透明拖拽层（指针捕获/惯性/自转，去掉 canvas 圆角裁剪）；参数面板文字统一左对齐、数值槽移到滑条右侧同一行、滑条拖拽点改为竖线 | Done | `components/home/HeroPlanet.tsx`、`components/scene/SceneParamPanel.tsx`、`styles/global.css` |
| 2026-12-01 | P4-E6 | 场景卡片改版 | 预览图铺满整卡（object-fit cover + hover 微缩放），底部渐变压层只留序号/标题/副标题/进入按钮；删除技术标签、描述文字与快捷键提示；轨道箭头改圆形按钮 | Done | `components/home/SceneCard.tsx`、`styles/global.css` |
| 2026-12-01 | P4-E7 | 首页星球修订 | 相机后退到 4.3 / fov 30 让球完整入画（此前球张角大于半视角被画布裁成八角形）；撤销拖拽层改纯自转；新增 1024×512 程序化等距圆柱贴图（fBm 大陆/浅滩/冰盖/纬向云带，CanvasTexture，无外部资源） | Done | `components/home/HeroPlanet.tsx`、`styles/global.css` |
| 2026-12-01 | P4-E8 | 场景选择器精简 | 移除右下角「02 / 04 · ← → 切换 · ↵ 进入」计数与快捷键说明，只保留居中的圆点指示器 | Done | `components/home/SceneSelector.tsx`、`styles/global.css` |
| 2026-12-01 | P4-E9 | 首页星球改风格 | 自转轴倾斜（X 0.12 / Z −0.35 rad ≈ 20°），贴图换成气态巨行星：纬向条带 + fBm 湍流 + 细亮纹 + 暗带 + 暖色风暴斑，去掉大陆/海岸/冰盖；自转组与倾角组分离 | Done | `components/home/HeroPlanet.tsx` |
| 2026-12-01 | P4-E10 | 首页星球改冰巨星 | 贴图改为天王星/海王星式：几乎均匀青蓝渐变（极区偏深、赤道偏亮），纬向带幅度仅 8%、横向拉长的淡云缕；删除大陆/风暴斑/强条带 | Done | `components/home/HeroPlanet.tsx` |
| 2026-12-01 | P4-F1 | 架构文档 | `docs/ARCHITECTURE.md`：目录职责、路由/状态机、场景页装配时序、Canvas 渲染顺序、8 条历史事故与设计修正、参数系统、质量档影响面、调试开关、性能预算 | Done | `docs/ARCHITECTURE.md` |
| 2026-12-01 | P4-F2 | 效果实现手册 | `docs/SHADERS.md`：四场景各效果「数学公式 → 代码锚点（文件+符号）→ 参数 → 性能/陷阱」，含焦散/光束/Boids/地形台阶/云海/水面/风动/窗户补丁/自管地面/零测地线/星空/展台/后处理 | Done | `docs/SHADERS.md` |
| 2026-12-01 | P4-F3 | 验收与回退 | `docs/ACCEPTANCE.md`：自动检查命令、全局+四场景+性能验收清单、15 个回退点与回退流程；新增根 `README.md`（快速开始/交互/四场景技术表/文档索引/已知约束） | Done | `docs/ACCEPTANCE.md`、`README.md` |
| 2026-12-01 | P4-E11 | 星球云斑 + 手册精简 | 星球改为「两处椭圆云斑 + 一道经度强弱变化的淡纬向带」（纯纬向条带绕自转轴对称，转起来看不出动效）；`docs/SHADERS.md` 精简为只讲核心原理的效果表 | Done | `components/home/HeroPlanet.tsx`、`docs/SHADERS.md` |

## 当前可运行状态
- 启动命令：`npm run dev`（开发）、`npm run build`（类型检查 + 构建）、`npm run preview`（生产包）
- 构建状态：通过（`tsc -b && vite build`，主 chunk 1.27 MB / gzip 356 kB，有体积警告 → BACKLOG B3；`DioramaBase` 6.06 kB、四场景分包 5.86–9.27 kB）
- 展示形态：**博物馆展台**——较矮的实心正方体底座（纯色）+ 其上 2–3 倍厚的地基切片（地表 + 被底座切开的剖面）；地形只在局部隆起处加厚，**刻意不做四周环山/盆地式**；太空不设底座直接悬浮；相机初始为俯视方位（方位 45°、仰角约 30–35°，整件展品铺满画面），**不限制俯仰角**，可绕展台自由环绕
- 当前场景：四个占位场景（水下 / 自然 / 城市 / 太空）均可进入、返回、互切；URL 变为 `/scene/:id`，返回恢复 `/`
- 相机：左键旋转 / 中键或右键平移 / 滚轮缩放 / `R` 或按钮**直接瞬移回初始机位**（初版不做缓动）；不限制俯仰角；最远距离按展台尺寸自动放大；默认机位按「对角投影宽度」反算，整件展品恰好铺满画面
- 后处理：Bloom（低画质关闭）+ 亮度/对比/饱和 + 暗角；右下角显示 FPS / DRAW / TRI（约 2Hz 采样）
- 背景：水下/城市为三段渐变穹顶 `src/engine/Backdrop.tsx`（占位，后续换 HDR + IBL，见 BACKLOG A6）；自然为程序化天空穹顶；太空为星空
- 展台尺寸（世界宽度 = 2×halfSize）：水下 20（halfSize 10 / surfaceY −1.24 / 地基厚 2 / 底座高 3）/ 自然 26（13 / 0 / 2.4 / 3.4）/ 城市 26（13 / 0 / 2 / 3.4）/ 太空无底座
- 内容范围：只取「以场景中心为基准的一半」——海床边长 55（原 110）、地形边长 85（原 170）、街区半径 39（原 78），世界尺度不变（内容缩放系数 k 不变），所以模型/植被更集中、细节不缩水
- 接缝处理：地基侧壁沿边分段数与地形网格一致（`stage.edgeSegments`：水下 128、自然 170），且**不再加平顶兜底面**——此前那块平板会把河谷/沙丘低洼处盖成「颜色空洞」
- 参数面板：场景页按 `D` 或点「参数」打开，9 项参数实时生效（`SceneConfig.params` → zustand → 场景组件）
- 四个场景均为**程序化场景**（无外部资源依赖）：
  - 水下：海床/焦散/光束/颗粒/鱼群
  - 自然：地形/天空（卷云）/云海/河谷水面/岩石/树/草/风动（四套时间预设）
  - 城市：5 类建筑形态/窗户/底商灯带/霓虹招牌/湿地反光/空中环线与飞车/车道车流/雨雾（6 项参数）
  - 太空：星场/星云/吸积盘/黑洞
- 已知问题：① `THREE.Clock` deprecation 警告来自 `@react-three/fiber` 内部（上游，见 BACKLOG B1）；② UI/UX 与性能指示器待做（BACKLOG A）；③ 光束平面近似在侧视角可见薄片（见水下文档 S3）

## 下一工作日目标
- 请用户浏览器实测本次「博物馆展台」修订，截图确认四点：
  ① 底座是否为完整正方体、高度是否合适（不像柱子也不像薄片）；
  ② 地基是否整体薄、只在局部隆起（不再是盆地式，也没有厚边缘正对相机）；
  ③ 默认机位是否俯视、能同时看到展品与展台；
  ④ 渐变背景是否比纯色更好，有无更刺眼的接缝。
- 按反馈微调 `pedestalHeight` / 相机距离 / 三个纯色（`pedestalColor`/`groundColor`/`cutColor`）。
- 之后：地表材质细节（BACKLOG A7）与天空/IBL 光照（A6），再进入 Sprint B（自然：地形/水面/云海深化）。
