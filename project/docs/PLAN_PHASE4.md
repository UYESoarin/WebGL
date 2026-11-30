# Phase 4 开发计划（回退后的重构路线）

> 基线：`master` @ `c06ae66`（2026-11-24 最终版，P1 骨架 + P2 四场景地基，构建通过 1.14 MB / 314 kB gzip）。
> 11-30 的 diorama 全面重做已整体回退，快照保留在分支 `wip/1130-diorama`（`f419491`），仅作参考、不再合并。
> 目标：按新需求（自然 / 水面 / 城市 / 太空 / 前端 / 展示形态 / 文档）做**精细但有取舍**的实现，宁少而精。

---

## 0. 总原则

1. **共享展示契约优先**：所有场景统一正方形微缩底座（diorama）、统一相机与后处理、统一参数面板。场景只写"内容"，不各写一套相机/后处理。
2. **数据流固定**：`SceneConfig.params`（默认值 + schema）→ zustand → `SceneRuntimeProps.params` → 场景组件 `useMemo` 解析 → uniform/实例属性 → shader。
3. **性能预算**：high ≤ 70 draw calls / ≤ 300k tris / 1080p ≥ 55 fps；low 关 Bloom / 关反射 / 半分辨率 / 实例减半。每加一个效果，先问"几次 draw call、多少带宽"。
4. **资源可替换**：程序化占位必须留"替换点"（geometry 变量、材质槽、贴图采样函数），便于后续按 `docs/RESOURCES.md` 换模型/贴图，不改场景结构。
5. **每完成一个 sprint**：`npm run build` 通过 + `docs/PROGRESS.md` 记一行 + 一个 commit（可回滚）。

---

## 1. 需求 → 工作包映射

| 需求 | 工作包 | 关键技术 |
|---|---|---|
| 1 自然景观 | B1–B6 | heightfield 地形（fBm + ridged + domain warp + 河流下切 + 道路 SDF 压平 + 崖壁台阶）、撒点 mask、松/枫/灌木/花海实例化、Gerstner 水面 + 平面反射 + 折射 + 泡沫、天空 + 面片云 + 云海、高度雾 + 屏幕空间体积光、远山剪影环 |
| 2 水体 | B3 | Gerstner 波（顶点位移 + 解析法线）、平面反射 RT（半分辨率，低画质关闭）、深度差泡沫与岸线泡沫、折射采样扰动 |
| 3 未来城市 | C1–C6 | 建筑形态库（板楼/退台/塔楼/圆柱/斜顶）+ 程序化表皮 shader、霓虹 emissive + Bloom + 局部光斑、CanvasTexture 广告牌、交通灯/车灯/探照灯、地面车道 + 空中全息道路 + 飞车、湿地面积水反射 + 波纹、雨 |
| 4 太空 | D1–D3 | 星系天空盒（fbm 星云 + 星点 + 银河带）、史瓦西零测地线 raymarch（h² 守恒 + Verlet + 自适应步长）、扁椭圆盘面体积透射、fbm 尘埃、半径-温度渐变色、Bloom |
| 5 前端 | E1–E4 | 参数卡（滑条 + 数值输入双向同步、区间提示、分组、半透明玻璃）、场景列表、首页可拖拽 3D 星球、加载/错误态 |
| 6 展示形态 | A2–A5 | 正方形微缩底座（侧壁地层 + 顶面 + 底部光晕）、相机自由环绕盒装模型（不受原场景机位限制）、水面等介质裁剪在盒内 |
| 7 文档 | F1–F3 | 每个效果：数据流（CPU→GPU）→ 公式/伪代码 → 代码锚点 → 参数 → 性能与陷阱；面向答辩 |

---

## 2. Sprint 划分（建议顺序，按视觉收益/依赖排序）

### Sprint A：共享展示层（0.5 天）—— ✅ 已交付（2026-11-30，P4-02）

> 实施与计划的两点差异：①后处理用 `@react-three/postprocessing` 内置效果（Bloom / BrightnessContrast / HueSaturation / Vignette）拼链，没有自写 Grade 着色器——内置效果已覆盖需求、少一套自定义 shader 维护成本，自定义调色留到 Sprint F 文档里作为「可替换点」；②展台由各场景自己渲染（`SceneRuntimeProps.stage`），因为侧壁轮廓需要地形高度采样函数（`sampleSeabedHeight` / `sampleHeight`），放在 SceneViewport 里会破坏「场景配置只是数据」的边界。

| 项 | 内容 |
|---|---|
| A1 | 类型扩展：`ScenePostFxConfig`（bloom/vignette/grade/clearColor/glowSpots）、`SceneMetrics`、`SceneRuntimeProps.onMetrics?`、`SceneMeta.postfx/tags` |
| A2 | `src/engine/diorama/DioramaBase.tsx`：正方形版（`shape:'square'`）侧壁 ShaderMaterial 地层（fBm 扰动、层间压暗、AO 渐变、顶缘高光）+ 底盖 + 底部径向光晕；`radius` 由各场景 config 给 |
| A3 | 后处理：装 `@react-three/postprocessing` + `postprocessing`；`src/engine/fx/ScenePostFx.tsx`：Bloom → Grade（ACES + 对比 + 饱和 + 暗角 + 噪点 + 线性→sRGB）；low 档关 Bloom |
| A4 | 相机：`CameraController` 改自由环绕（`minPolarAngle 0.12 / maxPolarAngle 1.5`、`minDistance/maxDistance` 由 box 包围球推导），0.9s 平滑回位；`cameraHandle` 供 HUD 用 |
| A5 | `SceneViewport`：统一 fov 42、`onCreated` 设 clearColor、dpr 分档、接 `ScenePostFx`；`MetricsProbe` 采样 fps/draw/tri → store → HUD |
| A6 | 四个现有场景套上 `DioramaBase` + 新相机/后处理，保证 build 通过（内容不动，只换外壳） |

#### A' 修订（2026-11-30 第二次，按用户反馈 m02130）

用户要求：太空不要底座；底座偏大、画面不够紧凑，且雾效会吃掉底座；底座要像模型展示台——**一层展示平台 + 平台上再放很薄的场景底座**；相机到主体距离拉大；整体是「把玩手办模型」的感觉。

| 项 | 改动 |
|---|---|
| A'1 | `SceneStageConfig` 改为 `{halfSize, top, bottom, platformMargin, platformHeight, layers, glowColor?, glow?}`；删掉 `caseEdges`（不再画玻璃展箱棱线） |
| A'2 | `DioramaBase` 改为两层：上层「场景底座」= 很薄的切片（`top-bottom` 约 1.8–2.6），侧壁 = 地层剖面、顶边随地形轮廓；下层「展示平台」= 略宽的薄方板（四棱柱微收底 + 顶面一圈极淡棱线），下方一圈加法光晕托起整件展品 |
| A'3 | `stage` 变为可选；太空不设底座（`spaceConfig` 无 `stage`，`SpaceScene` 不渲染底座），其余三场景保留 |
| A'4 | **内容整体缩放**：每个场景声明作者尺度 `AUTHORED_HALF`（水下 55 / 自然 85 / 城市 78），`k = halfSize / AUTHORED_HALF`，内容包进 `<group scale={k}>`；底座轮廓采样用 `k * sample(x/k, z/k)` 包装，保证切片与内容严丝合缝。水下 `causticsScale` 反向补偿 `/k`，保持焦散密度观感不变 |
| A'5 | 展台尺寸收紧：水下 33、自然 44、城市 42（原 52/74/82），切片厚度压到 1.8–2.6；相机推到「整件展品大致铺满画面」的距离（约 1.5×halfSize，俯 20°/方位 35°） |
| A'6 | 雾密度按新相机距离重标定（FogExp2：默认相机距离上远景衰减约 0.6–0.75）：水下 0.008、自然 0.005、城市 0.005；参数面板 range/step 同步 |

验收：四场景进入后都能看到正方形底座 + 统一色调；HUD 有 FPS/DRAW/TRI；low 档明显更省。

### Sprint B：自然景观（1.5 天，视觉收益最大）
| 项 | 内容 |
|---|---|
| B1 | `nature/terrain.ts` 重写：`sampleHeight(x,z)` = 环山 ridged + 主峰锥 + 河谷下切 + 道路 SDF 压平 + 崖壁台阶化（按坡度 clamp）；`createTerrainMesh()` 顶点色（草/岩/雪/沙/泥）+ 三平面细节噪声 |
| B2 | 撒点：分层随机 + mask（坡度/高度/河距/道路距）→ `Rocks` / `Shrubs` / `GrassField` / `PineTrees` / `MapleTrees` / `FlowerField` 六个 InstancedMesh（共享几何 + 顶点风动，2–3 个 draw call/类） |
| B3 | 水面：沿河道中心线生成条带 mesh，Gerstner 波（4 波，顶点位移 + 解析法线）、平面反射 RT（半分辨率，low 关）、折射（屏采扰动）、岸线泡沫（深度差）+ 波峰泡沫 |
| B4 | 天空/云：SkyDome（天顶→地平线渐变 + 太阳盘 + Mie 晕 + 卷云 fBm）；面片云 billboard（fbm alpha + 受光 + 软边）；云海（2 层 billboard + 高度淡出） |
| B5 | 大气：高度雾（shader 距离）+ 屏幕空间 god rays（低步数，low 关）+ 远山剪影环（低模 + 雾色） |
| B6 | 参数：timePreset / cloudAmount / fogDensity / windStrength / vegetationDensity / waterQuality |

验收：近景草树、中景河谷水、远景环山与云海三层清晰；水面能映出天空且低画质不崩；帧率达标。

### Sprint C：未来城市（1 天）
| 项 | 内容 |
|---|---|
| C1 | 建筑形态库：板楼 / 退台 / 塔楼 / 圆柱 / 斜顶 5 类，程序化组合；表皮 shader（窗格 / 幕墙反射 / 楼层线 / 顶部设备灯） |
| C2 | 夜景灯：emissive + Bloom + 局部光斑（GlowSpots）；3–4 个 pointLight 做近景照亮；探照灯（cone + additive） |
| C3 | 广告牌：CanvasTexture 程序化（文字/色块/渐变）+ emissive；店面灯带 + 交通灯 + 街灯 |
| C4 | 湿地面积水：roughness 补丁 + 波纹 normal 动画 + 反射（high 档平面反射 RT，low 档用环境近似） |
| C5 | 交通：地面车道车流（曲线 + 车灯）+ 空中全息道路（半透明壳体 + 流动纹理）+ 飞车（沿空中曲线） |
| C6 | 雨（GPU 点精灵竖线 + 距离淡出）+ 参数（neonIntensity/wetness/trafficSpeed/rainAmount/fogDensity/bloom） |

验收：夜景层次（远楼剪影/中景霓虹/近景湿地反射）成立；空中道路与飞车可辨；湿地面能映霓虹。

**Sprint C 实施记录（2026-12-01）**

| 项 | 实际落地 | 与计划的差异 |
|---|---|---|
| C1 | `city/layout.ts` 增 `BuildingKind = 'slab'|'tower'|'setback'|'slant'|'cylinder'` 与 `pickKind(rand,height)`；`components/Buildings.tsx` 重写为 5 个 InstancedMesh（主体盒 / 圆柱 / 棱锥顶 / 冠带 / 屋顶设备），窗户仍为片元补丁但行数按楼层数、顶底面按对象法线屏蔽，新增底商灯带；共 5 draw call | 未做幕墙反射 RT；窗户未做「整层全亮」变化 |
| C2 | Bloom 已在 Sprint A 接入；本 sprint 增两盏低强度 pointLight（青 / 暖橙）提亮楼体下缘与地面；冠带与屋顶航空灯 `emissiveIntensity` 呼吸 | 未做 GlowSpots 光斑球、未做探照灯 cone |
| C3 | `components/NeonSigns.tsx`：4 张 CanvasTexture（条形灯 / 几何笔画 / 全息网格 / 暖色灯箱）程序化生成，沿主干道立面以 4 个 InstancedMesh 挂载，加色混合 + 相位错开闪烁，不依赖字体文件 | 未做交通灯与街灯灯杆（街灯已在 Sprint A 的 StreetLamps） |
| C4 | `components/WetReflections.tsx`：按建筑朝向楼面到路面生成合并的加色渐变条（1 draw call、顶点色冷暖、`uWetness` 控制延伸长度）；参数新增 `wetness` | 未做 roughness 补丁 / 波纹 normal / 平面反射 RT（计划中的 high 档 RT 推迟） |
| C5 | `components/Skyway.tsx`：闭合 CatmullRom 环线（半径 ≈0.62·CITY_HALF、高度 14–17）+ 自建 ribbon 几何 + 流动虚线/边线 shader + 18 架实例化飞车（低画质 8）；参数新增 `skywaySpeed` | 飞车未做拖尾光轨 |
| C6 | 雨沿用 `Rain.tsx`（GPU 点精灵竖线 + 距离淡出）；雾 `FogExp2`；参数面板城市共 6 项（neonIntensity / wetness / trafficSpeed / skywaySpeed / rainAmount / fogDensity） | 计划中的 `bloom` 参数项未单独暴露（用 postfx 固定配置） |

### Sprint D：太空（0.5 天）
| 项 | 内容 |
|---|---|
| D1 | 星系天空盒：fbm 星云 + 三层星点 + 银河带（全屏 shader 或大球壳） |
| D2 | 黑洞：史瓦西零测地线 raymarch（h² 守恒 + 速度 Verlet + 自适应步长 + 多次穿盘），扁椭圆盘面体积透射 + 半径-温度渐变色 + fbm 尘埃 + Doppler |
| D3 | Bloom + 参数（diskInner/diskOuter/diskTemp/spin/stepQuality/exposure） |

验收：能看到引力透镜弯曲与盘的二次像；低画质步数下降但形状不破。

### Sprint E：前端（0.5 天）
| 项 | 内容 |
|---|---|
| E1 | 参数卡：滑条 + 数值输入双向同步、区间/单位提示、分组标题、左右对齐、半透明玻璃 + 细边框 |
| E2 | 场景列表：缩略图 + 技术标签 + 一句话原理；卡片 hover 反馈 |
| E3 | 首页可拖拽 3D 星球（独立轻量 Canvas，程序化噪声球 + 拖拽旋转 + 自动缓慢自转） |
| E4 | 加载骨架屏、错误覆盖层、快捷键提示统一 |

### Sprint F：文档与答辩（0.5 天）
| 项 | 内容 |
|---|---|
| F1 | `docs/effects/{nature,water,city,space,underwater}.md`：每效果「数据流 → 公式/伪代码 → 代码锚点 → 参数 → 性能/陷阱」，面向 shader 开发者 |
| F2 | `docs/ARCHITECTURE.md`：React → zustand → R3F → three → shader 全链路数据流与状态机 |
| F3 | 验收清单 + 性能基线表 + 回退点（commit 列表） |

## 10. Sprint D 实施记录（2026-12-01）

用户验收点：盘的多重像、光子环、背景星空被透镜弯曲、低画质步数下降形状不破。

| 项 | 计划 | 实际落地 | 差异 / 原因 |
|---|---|---|---|
| D1 星系天空盒 | fbm 星云 + 三层星点 + 银河带（全屏 shader 或大球壳） | **并入测地线着色器的逃逸分支**：`sampleSky(dir)` 三层网格哈希星点 + `exp(-pow(dir.y*3.4,2))` 银河带 + fbm 星云 + 尘埃暗带 | 必须并入，否则背景不会被引力透镜弯曲（外加大球壳会被盘遮挡/深度排序麻烦）；省掉一层 draw call |
| D2 黑洞渲染 | 史瓦西零测地线 raymarch，扁椭圆盘体积透射 + 半径-温度 + 尘埃 + Doppler | 全屏 `PlaneGeometry(2,2)` + 单 `ShaderMaterial`；`h²` 守恒、速度 Verlet、`dt = clamp(0.06·r²/√(h²+1e-4), 0.012, 0.65)`；每次 `pos.y` 符号翻转按 `f = y/(y-y')` 插值穿盘点，可多次穿盘（二次像 + 光子环自然出现）；`sampleDisk()` 做温度渐变/开普勒 `spin = t·speed·1.4·r^-1.5`/环向 `vec2(cos a, sin a)` 采样（消除 atan 接缝）/多普勒 `(1/(γ(1-βcosθ)))³` | 未做「扁椭圆盘的体积透射步进」——改为每次穿盘点采样一次发射 + 路径吸收 `transmittance *= 1-alpha·0.65`，视觉上足够且便宜得多 |
| D3 参数 | diskInner/diskOuter/diskTemp/spin/stepQuality/exposure | 暴露 `diskSpeed`/`diskIntensity`/`starDensity`/`nebulaIntensity`/`exposure`/`stepQuality`；内外径/温度作为 shader 常量（`DISK_IN 2.2`/`DISK_OUT 9.6`/`RS 1.0`） | 内外径改动会破坏构图，且用户更关心观感；温度曲线由 `temp=pow(1-t,2.1)` 统一控制 |
| 画质档 | 低画质步数下降但形状不破 | `STEP_LIMIT = {low:110, medium:170, high:240}` × `max(0.35, stepQuality)`；`starDensity` 低画质 ×0.6 | 与计划一致 |

已知取舍：光子环依赖步数，low 档会略微变糊；盘的内缘最亮处依赖 Bloom，`multisampling` 固定 0（见 `docs/BACKLOG.md` E2）。

## 11. Sprint E 实施记录（2026-12-01）

| 项 | 计划 | 实际落地 | 差异 / 原因 |
|---|---|---|---|
| E1 参数卡 | 滑条 + 数值输入双向同步、区间/单位提示、分组、玻璃边框 | `SceneParamPanel` 重写：`NumberField` 组件（受控 draft、聚焦时不回写、失焦/回车夹紧提交、↑↓ 按 step 步进）；分组标题、`description` 作行内说明、单位后缀、底部「D 关闭 · R 重置视角」；toggle 改自绘 switch | 数值输入用「草稿态 + 提交时夹紧」而不是逐字符校验，避免输入 `0.` 时被强行改写 |
| E2 场景列表 | 缩略图 + 技术标签 + 一句话原理、hover 反馈 | 卡片显示 `meta.tags` 前 4 项 chips；`--scene-accent` CSS 变量驱动 hover 光晕；←/→ 切换、↵ 进入、`02 / 04` 序号 | 未做真正的分页/轮播动画（一次只显示一张卡 + 箭头），保持轻量 |
| E3 首页 3D 星球 | 独立轻量 Canvas，程序化噪声球 + 拖拽旋转 + 自动自转 | `HeroPlanet.tsx`：单球 3D 值噪声 fbm（大陆/沙滩/极冠）+ 云层 + 菲涅尔大气边 + BackSide 加色辉光壳；canvas DOM 级指针拖拽 + 惯性 + 自动自转；`dpr [1,1.6]` | 未做贴图/法线细节，保持「封面图」定位；独立 Canvas 与场景 Canvas 不共享上下文 |
| E4 加载/错误/快捷键 | 骨架屏、错误覆盖层、提示统一 | 保留既有 LoadingScreen/ErrorScreen（已在上轮验证可用）；本次把「GLSL 离线校验」补进 `npm run check` | 骨架屏未落地（加载通常 <300ms，收益低），列入 BACKLOG |

验收：`npm run check`（tsc + GLSL 语法/维度检查）通过、`npm run build` 通过、`/`、`/scene/{underwater,nature,city,space}` 全部 200。

---

## 3. 时间不够时的取舍（优先级从高到低）

1. 自然：地形 + 水面 + 云海（保住"错落山峰 + 云海 + 水"三个主视觉）
2. 城市：建筑 + 霓虹 + 湿地积水（砍：空中道路→只留 2 条 + 少量飞车）
3. 太空：黑洞 raymarch + Bloom（砍：fbm 尘埃细节，降步数）
4. 自然：体积光（改用屏幕空间 god rays 单 pass）
5. 首页 3D 星球（退化为 CSS 3D 旋转球，省一个 Canvas）
6. 参数卡动画细节

**不可砍**：正方形底座与统一相机、四场景可进入/返回/互切、低画质档可用、build 通过、文档核心章节。

---

## 4. 资源替换点（对应 `docs/RESOURCES.md`）

| 现在 | 替换为 | 接入点 |
|---|---|---|
| 松/枫/灌木锥体 | R? 低模树 GLB | `nature/components/PineTrees.tsx` 的 geometry 变量 |
| 岩石 icosahedron | R5/R8 岩石模型 | `nature/components/Rocks.tsx`、`underwater/components` 同名组件 |
| 鱼锥体 | R1 鱼 GLB | `underwater/components/FishSchool.tsx` |
| 程序焦散 | R2 焦散贴图 | `underwater/shaders/caustics.ts` 的 `view_causticLayer` |
| 渐变天空 | R10 天空 HDR | `nature/components/SkyDome.tsx`（保留程序化 fallback） |
| 车身 Box | R12 车辆 GLB | `city/components/Traffic.tsx` |
| 行星噪声球 | R? 行星贴图 | `components/home/...` |

---

## 5. 风险

- **浏览器验证只能靠用户截图**（沙箱禁止启动浏览器）：每个 sprint 结束需用户看一眼，避免"改完才发现黑屏/全白"。
- **平面反射成本高**：每个水面一次场景重绘，必须在 low 档关闭，且 high 档只允许 1 个反射面。
- **体积光/体积雾步数**：移动端/集显可能掉帧，必须做画质档。
- **回退后代码量与 11-30 快照有重叠**：`wip/1130-diorama` 中的 diorama/fx/blackHole 等实现可作为参考，但接口按本计划重写（不直接 cherry-pick，避免再次绑定旧类型）。

---

## 6. Sprint A'' 修订（2026-12-01，用户展台规格细化）

用户要求（原文要点）：平台 = 「博物馆展台」——一个**完整的正方体底座**，所有元素（含场景地基）都搭建其上；地基由**地表 + 被底座切开的地下剖面**构成，范围与底座一致；**避免盆地式（中间薄、四周厚）**，整体平坦且薄，只在山坡/隆起处局部加厚，山体若在边缘则局部加厚而非整体；相机初始为**俯视**能同时看到展品与展台的位置，且厚边缘不正对相机；复位改为「从当前位置缓入缓出回到初始位置」；背景后续加光照，避免纯色。

| 编号 | 改动 | 文件 |
|---|---|---|
| A''1 | `SceneStageConfig` 改为 `{halfSize, surfaceY, groundThickness, pedestalHeight, pedestalColor, groundColor, cutColor}`（纯色三色） | `src/types/scene.ts` |
| A''2 | `DioramaBase` 重写为「正方体底座 + 薄地基侧壁（轮廓随地形）+ 顶面兜底」；底座顶面 = 地基底面 | `src/engine/diorama/DioramaBase.tsx` |
| A''3 | 地表高度场去盆地化：水下改为「沙丘 + 局部礁脊（单侧）+ 浅沟」；自然改为「草甸 + 单侧主山体 + 次山脊 + 河谷」 | `underwater/terrain.ts`、`nature/terrain.ts` |
| A''4 | 相机改俯视方位（45°/≈40°/距离≈2.8×halfSize），复位为缓入缓出 | 四份 `config.ts`、`CameraController` |
| A''5 | 渐变背景占位（水下/城市），后续换 HDR + IBL | `src/engine/Backdrop.tsx` |

验证：`npx tsc -b` 通过；`npx vite build` 通过；dev 下 `/` 与四个 `/scene/:id` 及改动模块全部 200。

**下一阶段（Sprint B 起点）**：底座/地基形态稳定后，先补**地表材质细节**（BACKLOG A7）与**天空光照/IBL**（A6），再进入自然场景的地形/水面/云海深化。

---

## 7. Sprint A3 修订（2026-12-01 第二轮用户反馈）

用户反馈要点：①平台太厚、地基反而应加厚 2–3 倍；②场景范围太广、画面不紧凑——初版先做「小型景观，小巧精致完整」，重点是展示效果而不是量；③相机俯仰角限制去掉；④相机复位改成直接跳回初始状态；⑤水下/自然地表的「颜色空缺（像开了洞）」是否因与地基贴在一起导致。

| 编号 | 改动 | 说明 |
|---|---|---|
| A3-1 | 比例反转 | 底座高 15/18 → 4.2/4.5；地基厚 0.9/1/0.8 → 2.4/2.8/2.2，地基成为主要可见厚度 |
| A3-2 | 缩小范围 | halfSize 30/40/40 → 20/26/26；相机按「正方形对角投影宽度 √2·2·halfSize」反算距离，整件展品恰好铺满画面（不切角） |
| A3-3 | 去掉俯仰限制 | `minPolarAngle 0.001 / maxPolarAngle π−0.001`，可从正上方俯视到地平线以下 |
| A3-4 | 复位瞬移 | 删除 0.9s 缓动过渡，`cameraHandle.reset()` 直接 set position/target + update |
| A3-5 | 修复颜色空洞 | 移除 `DioramaBase` 在 `surfaceY` 处的平顶兜底平面（它盖住了低洼地形）；侧壁 `edgeSegments` 与地形网格一致（水下 128 / 自然 170）消除接缝 |
| A3-6 | 提高内容密度 | 自然：树 190→420、草 4200→9000（缩小范围后保持「小巧但有内容」） |

---

## 8. Sprint A4 修订（2026-12-01 第三轮用户反馈）

用户反馈：「地基都还是偏大，以场景中心为基准保留到一半范围即可（模型等渲染对象集中或删除），保证小巧有层次」。

| 编号 | 改动 | 说明 |
|---|---|---|
| A4-1 | 范围裁剪 | 只生成/使用「以场景中心为基准的一半」：海床 110→55、地形 170→85、街区半径 78→39；展台 halfSize 减半（水下 20→10、自然/城市 26→13） |
| A4-2 | 世界尺度不变 | 内容缩放系数 k 保持不变（0.364 / 0.306 / 0.333），裁剪只减少「范围」，不缩小模型/植被细节；地形特征（山体/礁脊）用固定「作者坐标」定义，因此仍在原位置、原尺寸，只是被展台边界切开 |
| A4-3 | 模型集中 | 树/草/建筑均在裁剪后范围内散布（自动集中）；自然树 420→300、草 9000→6500，保持密度而不过量；城市建筑越界者剔除 |
| A4-4 | 比例再调 | 地基厚 2.4/2.8/2.2 → 2/2.4/2；底座高 4.2/4.5/4.5 → 3/3.4/3.4 |
| A4-5 | 机位 | 按 √2·2·halfSize 反算距离：水下 [15,12,15]，自然/城市 [19,16,19]，太空 [15,12,15] |
| A4-6 | 越界修正 | 草场散布半径由 `TERRAIN_SIZE/2` 推导（原写死 62 → 越界）；车流车道与雨区由 `CITY_HALF` 推导（原写死 76/70 → 开出/下到展台外） |
| A4-7 | 窗户遮罩 | 楼体顶/底面（`|objectNormal.y|≈1`）不参与窗户发光，修掉「霓虹爬到屋顶」 |

---

## 9. Sprint B 实施记录（自然场景深化，2026-12-01）

已落地（全部程序化，无外部资源；天空/云海/水面各 1 draw call，岩石 1 draw call）：

| 编号 | 内容 | 实现要点 | 与计划差异 |
|---|---|---|---|
| B1 | 地形 | 保留 CPU fBm + ridged 山体 + 河谷下切 + 顶点色分层（草/岩/雪/沙） | 未做「道路 SDF 压平」「崖壁台阶化」——当前展台范围内无道路，台阶化易产生断裂感，列入 BACKLOG |
| B2 | 撒点 | 树（300）/ 草（6500）/ 岩石（220）三类 InstancedMesh；岩石按坡度 + 河岸距 + 海拔加权放置 | 计划的六类植被（灌木/枫树/花丛等）合并为三类，先保证层次与 draw call 预算，细化列 BACKLOG |
| B3 | 水面 | 沿 `riverCenter` 生成 160 段条带（贴合地形高度与法线）+ 菲涅尔天空反射 + 双层噪声法线 + 太阳镜面 + 岸线/波峰泡沫；`basic`/`full`/`off` 三档 | **未做**平面反射 RT 与折射屏采（每帧多一次场景重绘，且 low 档必须关闭）；以菲涅尔近似 + 反射方向采样天空色保底，列为深化 S 系列 |
| B4 | 天空/云 | SkyDome：天顶→地平线 pow 渐变 + 太阳盘 + 两级 Mie + 卷云 fBm（方向投影避免极区拉伸）；云海：单层面片 + 域扭曲 fBm + 边缘淡出 | 未做 billboard 云团（与云海视觉重叠、收益低） |
| B5 | 大气 | 复用 FogExp2（参数可调）+ 预设协调的雾色；后处理链的弱 Bloom 负责太阳/云边溢光 | 未做屏幕空间 god rays（需要后处理 pass 与额外 RT；体积光后续随 Sprint D 的屏幕空间方案一起做） |
| B6 | 参数 | 新增 `cloudAmount`（云量）与 `waterQuality`（off/basic/full）；新增 `morning` 预设 | — |

验收对照：近景草/树/岩石、中景河谷水面（能映出天空色）、远景山体 + 山腰云海 + 卷云三层已具备；四档时间预设可切换；low 画质下草减半、岩石关顶点色、Bloom 关闭。

### 9.1 Sprint B 追加修订（2026-12-01，用户反馈「云层偏低且只有薄片、缺高海拔山峰」）

| 编号 | 改动 | 说明 |
|---|---|---|
| B1+ | 高海拔主峰 | 主山体包络 `gauss(-0.30,-0.36,0.40)` × `(14+ridge*20)`，再叠窄高斯主峰 `+13`（作者尺度最高约 34）；次山脊 `gauss(0.46,0.30,0.22)`、第三小尖峰 `gauss(0.02,0.58,0.16)` 拉开远景层次。峰体位置移到展台内部，避免「山在界外只看到坡」 |
| B1+ | 崖壁台阶化 | 只在 `massifMask*ridge` 强的陡壁区域把高度按 2.4 量化（`cliff` 权重 0.6），草甸/河谷不受影响——形成岩壁横向层理而不在平地上出现台阶 |
| B1+ | 雪线与碎石 | 归一化按 36 计算（原 26），雪线抬到约 y≈22；新增高海拔碎石色 `C_SCREE #5a544b` |
| B2+ | 灌木层 | 新增 `components/Shrubs.tsx`（380 株，缓坡/离河/林缘成片，1 draw call），补齐「草→灌木→树→岩」四层植被 |
| B4+ | 云海加厚 | `CloudSea` 改为**三层**面片：高度按 `cloudThickness` 拉开、采样尺度 1/1.55/2.3、流速 1/0.72/0.5、不透明度 0.92/0.62/0.4 |
| B4+ | 云团 billboard | 新增 `components/CloudPuffs.tsx`：34 个面向相机的实例化面片（顶点着色器用 `viewMatrix` 的两行构造 billboard），聚在主峰周围 6–28 半径、高度随 `cloudHeight/cloudThickness` 分布，1 draw call |
| B6+ | 参数 | 新增 `cloudHeight`（6–26）、`cloudThickness`（0.4–2），自然场景参数增至 9 项 |

仍与 PLAN 有差距（已列入 BACKLOG，非本轮目标）：反射 RT / 折射屏采、屏幕空间 god rays、六类植被（当前 4 类）、平面反射下的倒影。
