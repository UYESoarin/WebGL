# R3 参考驱动的全量优化路径

> 目标：以五个开源参考项目的**实现方法**与**建模/渲染风格**为依据，对我们已完成的四场景做一次「带参考」的整体提档，最终达到「典型、协调、自然、精致、小巧、游戏级」。
>
> 硬约束：**整体结构与框架不变** —— React 19 + TS + Vite + Three 0.187 + R3F、唯一共享 `<Canvas>`、`config.ts` 即参数契约、`app → engine ← scenes` 单向依赖、展台（博物馆底座）形态、四场景独立分包、`?hide/?only/?debug` 排查开关。所有改动都落在既有文件 / 既有参数体系内，不引入引擎、不换 WebGPU、不改变路由与场景装配时序。

---

## 一、参考项目：来源与可读性

| # | 项目 | 主题 | 链接 | 源码可读性 | 技术栈 |
| --- | --- | --- | --- | --- | --- |
| 1 | **MOTHLIGHT // Vesper-9** | 雨夜赛博城市（步行/驾驶） | <https://github.com/hahaliu1029/fable5.2demo>（`mothlight/`） | ✅ 源码 + `mothlight/REPORT.md` 详述实现与「造假」清单 | three.js r170 + 全自写 GLSL + EffectComposer + Reflector，单文件 586 KB |
| 2 | **Tidebell** | 水下探索（珊瑚礁→深渊） | 同上仓库（`tidebell/`） | ✅ 源码 + `tidebell/README.md` | three.js r170 + 全自写着色器；48 个模型由 Blender Python 脚本生成 |
| 3 | **Abyssal Garden** | 梦幻海藻林/沉船/蝠鲼 | <https://github.com/Noniv/abyssal-garden> | ✅ `source/src/{world,shaders,main,quality}.js` | **WebGPU 直写**（无引擎），单文件 96 KB，全程序化 |
| 4 | **Painted Valley** | 绘画感山谷 | <https://patch.gg/blendi/painted-valley> | ⚠️ 页面为 JS 应用，未取到源码；仅作**视觉风格**参考 | Patch/Build + Blender 资产 |
| 5 | **Petalwake** | 花海/海崖/港口小镇飞行 | <https://github.com/jjcm/petalwake> | ✅ 源码 + README 详述管线 | three.js r187 + 自写 GLSL；地形与建筑由离线脚本烘焙 |

> 说明：1 与 2 是同一个仓库里的两个 demo，`README.md` 的「How it is made」按项目分节，两个子目录各有自己的报告。3 是 WebGPU，我们**只借技法不借架构**（我们坚持 WebGL2 + R3F）。4 只能拿到项目页，若需要其具体做法，请提供截图或说明（我按图反推）。

---

## 二、五个项目最值得偷的东西（按「对我们缺口的命中度」排序）

| 参考 | 技法 | 命中我们的问题 | 适配方式 |
| --- | --- | --- | --- |
| MOTHLIGHT | **立面内部映射**：每个窗洞向虚拟房间投射光线，房间有天花板/墙/家具/视差；另加百叶、竖梃、楼层挑檐、污渍、卷帘、店铺货架 | 我们城市目前是「楼层亮带」，近看是一层发光贴片，缺纵深 | 保留亮带做远景，**近处两栋楼换 interior mapping**；远景用「淡出到平均亮度」抑制摩尔纹 |
| MOTHLIGHT | **远景窗淡出为均值**（distant windows fade to an average） | 我们的窗格斜视闪烁/噪点 | 直接用 `smoothstep` 把窗格亮度在远处收敛到常数，配合现有 `fwidth` 淡出 |
| MOTHLIGHT | **镜面街道 = Reflector + 颗粒模糊 + 菲涅尔加权 + 水坑内涟漪**，且**镜像渲染时把地面自身隐藏** | 我们上一版平面反射出现「彩色碎点」反馈（加法图层被反射） | 已建 `reflectionExclusions` 排除表；再补「隐藏地面本身 + 颗粒模糊 + 菲涅尔」即可复活反射 |
| MOTHLIGHT | **每 3 帧一次的车辆环境立方体贴图**（车身/玻璃吃到招牌与窗光），并把该 cube map 排除地面 | 我们曾有 `SceneProbe`（256²、一次捕获）后停用 | 改成「跟车移动 + 每 3 帧」的小 cube（128²），只给车身与玻璃用 |
| MOTHLIGHT | **全自写着色器照明**：地面里的解析灯光池、墙面按高度的街光衰减、雨中的加色光锥；无灯光无阴影贴图 | 我们的路灯是「贴图光斑 + 光锥」，立面几乎不受街道光影响 | 在 `createWetRoadMaterial` 加解析灯池（位置数组 uniform），立面加「离地高度 → 街光」项 |
| MOTHLIGHT | **NaN 清洗 pass**（Bloom 把 NaN 抹成大片黑块），分级调色（色差/暗角/颗粒）+ ACES | 我们城市曾出现「彩色碎点」，也缺统一的调色 | 在 `ScenePostFx` 链首加 NaN 守卫、末尾加轻量 grade（ACES 可选） |
| MOTHLIGHT | **行人 instanced + 顶点着色器摆腿**、飞车拖尾、蒸汽、灯串 | 我们的街道没有「活物」，尺度感偏空 | 加 `Pedestrians.tsx`（40–80 实例、顶点摆腿、沿人行道折线走） |
| MOTHLIGHT | **相机跟随的雨体积**（9000 条绕相机回卷，不会看到边界） | 我们的雨是固定世界盒，抬头能看到「雨停了」 | 把 `CityRain` 的生成改成「以相机为中心的 24 m 盒 + 回卷」 |
| Tidebell | **逐通道吸收的水下光照**：阳光按 RGB 分别衰减（红先消失），深度越深越蓝，开灯才把颜色找回来 | 我们的水下只有 `FogExp2`，颜色随深度不变 | 在水的体积与场景材质里加 `exp(-sigma_c * d)` 三项系数（红/绿/蓝各一），或做一次深度染色的后处理 |
| Tidebell | **光柱独立 pass（ray-marched）** + 焦散 + 探照光锥 + 距离雾匹配背景 | 我们的光柱是几个贴图平面，抬头视角露馅 | 改成屏幕空间光柱（沿光方向步进、按深度采样阴影/噪声）或至少给平面光柱加「视角相关软边」 |
| Tidebell | **所有模型由 Blender Python 脚本生成**（放样鱼、Skin 修改器长珊瑚、画顶点色 + 光线投射 AO + emission mask 塞进 alpha） | 我们的鱼/珊瑚是占位几何；且缺 AO 与自发光 mask | 与我们 `docs/ASSET_PIPELINE.md` 的 6 步对上：导入时要求「顶点色 + 烘焙 AO + alpha 存 emission」 |
| Abyssal Garden | **200 万片海藻叶 + 数万岩石**，叶片 instanced + 顶点风摆 + 金色sparkle | 我们的海草只有几十丛，海底空 | 海藻改成 instanced 叶片（每丛 40–80 片），顶点风摆 + 极低成本的 sparkle |
| Abyssal Garden | **细节等级 = 同一个世界的不同含量**（High 全量 / Medium 半量 / Low 1/4 且更粗的岩石与更简单的光照），并「先降分辨率、再降视距」 | 我们的 quality 只改数量 | 把 quality 语义写清：`low` 先降 dpr 再降密度；排序按「视觉损失/性能收益」 |
| Abyssal Garden | **海底/悬崖/拱门是实体碰撞**，可沿岩壁滑行；kelp/鱼可穿过 | 我们无交互需求 | 跳过（但「可穿/不可穿」分层对后续资产接入有参考价值） |
| Petalwake | **地形离线烘焙**：6 km 高度场、4096²、分层海崖、峡湾、液滴侵蚀、河道与瀑布、花丛分布、光照/阴影图；渲染用 **CDLOD 四叉树 + 随机纹理采样去平铺** | 我们自然地形是 170 段网格 + 顶点色，远景只有雾 | 不换 CDLOD，但值得学「离线/构建期烘焙顶点色 + AO + 花丛 mask」，运行时零成本 |
| Petalwake | **GPU 摆放草地与花田**（绕相机半径内生成，按 rank 随距离稀疏；花逐瓣掉落） | 我们的草是固定网格铺满，远看一片「绿色毛」 | 草改 GPU 摆放：视距内恒定密度，随相机移动重新落位 |
| Petalwake | **云烘焙成天空纹理**（加载时 ray-march 一次） | 我们的云是实时 billboard 团簇，动起来像贴片 | 构建期烘焙一张云天空（或运行时一次性），只留慢速平移 |
| Petalwake | **建筑 parts kit**：每栋楼是 Blender 里的短脚本（真开门窗、阶梯屋顶、画廊、烟囱、招牌），再按手绘街道排布、地形削填、量化 chunk + 三级 LOD + 每镇烘焙太阳阴影 | 我们未来的资产接入 | 作为 `ASSET_PIPELINE` 的「资产组织」参考：**模块化 + 脚本化拼装**，不要一栋一个模型 |
| Petalwake | 后期：HDR+MSAA、运动模糊（骑手/粒子保持清晰）、Bloom、**god rays**、镜头光斑、tonemap | 我们缺运动模糊与 god rays | 只做 god rays（静态机位收益最大），运动模糊跳过（会糊掉细节） |

---

## 三、风格统一：五个项目的美学共性

它们的「好看」不来自高模，而来自**同一套克制**：

1. **低饱和的整体 + 极少数高饱和光源**：MOTHLIGHT 的城市整体是蓝黑，只有招牌/窗灯是暖橙与青；Tidebell 的水下整体蓝绿，只有潮钟、珊瑚、探照灯是饱和色。→ 我们的四场景都应遵循「一个主色 + 一个强调色」。
2. **强空气透视**：所有项目都有随距离变色的雾，远景永远比近景亮/淡。→ 我们的雾已在，但城市雾色偏蓝，自然雾偏白，需要统一到「天空色 × 0.85」。
3. **程序化噪声控制细节密度**：细节不是均匀铺，而是「成团出现、空白留白」。→ 我们的水洼、星云、草地都吃过「均匀」的亏。
4. **不依赖贴图**：全部项目都用顶点色/程序化/CanvasTexture 生成。→ 与我们资产管线一致，后续导入模型时坚持「顶点色 + 程序化细节」，避免下载贴图。
5. **尺度锚点**：行人、路灯、栏杆、车、窗格高度，给观众「多大」的判断。→ 我们城市目前缺行人，是最划算的补课项。

---

## 四、分阶段优化路径

### R3.1 城市提档（最高优先级，用户当前焦点）

| 步 | 内容 | 落点文件 | 参考 | 验收 |
| --- | --- | --- | --- | --- |
| C1 | 立面改 **interior mapping**：近处两栋楼（塔 + 商业）窗洞向虚拟房间投射；保留远处楼层的亮带 | `src/scenes/city/cityMaterials.ts`（新增 `FACADE_INTERIOR_*` 片元） | MOTHLIGHT | 近看能看出「房间纵深」，斜视无摩尔纹 |
| C2 | 远景窗**淡出到均值**（`mix(win, avg, smoothstep(40,90,dist))`） | 同上 | MOTHLIGHT | 远处楼面不再闪 |
| C3 | 复活平面反射：**镜像时隐藏地面本身**（现有 `reflectionExclusions` 增登记地面）+ 颗粒模糊 + 菲涅尔加权 + 水坑内涟漪遮罩 | `WetReflection.tsx` / `WetLayer.tsx` / `roadPlan.ts` | MOTHLIGHT | 湿路面能反出楼与霓虹，且无碎点 |
| C4 | 车身/玻璃 **每 3 帧小 cube map**（128²、跟车、排除地面）；车身换漆面材质（视角相关色偏） | `CityTraffic.tsx` + `SceneProbe.tsx` | MOTHLIGHT | 车身能看到街景反射 |
| C5 | 地面**解析灯池** + 立面「离地高度 → 街光」 | `cityMaterials.ts` / `CityGreybox.tsx` | MOTHLIGHT | 路灯在湿路面留下纵向光带，楼脚被街光染亮 |
| C6 | 雨改**相机跟随体积**（24 m 盒回卷）；新增溅射环（已有） | `CityRain.tsx` | MOTHLIGHT / Abyssal | 抬头/转头都不断雨 |
| C7 | 加 **行人**（40–80 instanced，顶点摆腿，沿人行道折线；不参与碰撞） | 新 `Pedestrians.tsx` | MOTHLIGHT / Petalwake | 街道尺度可读，静止时有活物 |
| C8 | 后期：NaN 守卫 + 轻量 grade（暗角/颗粒/色差）+ god rays | `ScenePostFx.tsx` | MOTHLIGHT / Petalwake | 无黑块/碎点，光源有方向性辉光 |

### R3.2 水下提档（第二优先级，收益/成本比最高）

| 步 | 内容 | 落点 | 参考 | 验收 |
| --- | --- | --- | --- | --- |
| U1 | **逐通道吸收**：`sigma = vec3(0.42, 0.16, 0.10)` 之类的系数，`exp(-sigma*depth)` 参与雾色与材质染色 | 水下材质公共片段（`src/scenes/underwater/shaders/`）+ `useSceneEnvironment` | Tidebell | 越深越蓝、红色先消失 |
| U2 | 光柱改**屏幕空间 ray-march**（沿光线方向步进，按水下体积密度累积，带噪声抖动） | 新 `shaders/lightShafts.ts` + `LightShafts.tsx` 重写 | Tidebell | 抬头看水面能看到锥形光柱且有粒子感 |
| U3 | 海藻/海草改 **instanced 叶片**（每丛 40–80 片，顶点风摆 + 轻微 sparkle） | `SeaGrass.tsx` / 新 `KelpField.tsx` | Abyssal Garden | 海底有成规模的植物层次 |
| U4 | 珊瑚/岩石补 **烘焙 AO + 顶点色**（导入资产要求 alpha 存 emission mask） | `ASSET_PIPELINE.md` + 资产接入 | Tidebell | 无贴图也能有体积与细节 |
| U5 | 焦散强度/密度定稿（沿用现行数值，只做一次视觉对齐） | `underwater/config.ts` | Tidebell | 与参考图对比不刺眼 |

### R3.3 自然提档

| 步 | 内容 | 落点 | 参考 | 验收 |
| --- | --- | --- | --- | --- |
| N1 | 地形补**顶点色 + AO + 花丛 mask**（构建期/初始化期烘焙一次） | `terrain.ts` / 新 `bakeTerrain.ts` | Petalwake | 山体有明暗层次，不再是单色块 |
| N2 | 草地改 **GPU 摆放**（视距内恒定密度、随相机重落位） | `GrassField.tsx` | Petalwake | 扩大可视范围而不增加 draw 数 |
| N3 | 云**烘焙成天空纹理**（一次性 ray-march），只留平移 | 新 `CloudBake.ts` + `SkyDome.tsx` | Petalwake | 云有体积感、不抖 |
| N4 | 河面加**岸边泡沫 + 菲涅尔**（Gerstner 已在） | `river`/`water` 相关 | Petalwake / Abyssal | 水岸过渡自然 |
| N5 | 参考 4（Painted Valley）的**绘画感**：轮廓暗化 + 少量色阶分离（posterize 很轻）可选 | 场景后期 | Painted Valley | 与其它场景风格协调（谨慎，先做 A/B） |

### R3.4 太空（小幅收尾）

| 步 | 内容 | 参考 | 验收 |
| --- | --- | --- | --- |
| S1 | 星云丝状结构（domain warping 两层） | 通用技法 | 云气有丝缕，不是均匀噪声 |
| S2 | low 档引力透镜去噪（步长抖动） | Tidebell 的抖动思路 | 低画质边缘不再分块 |

### R3.5 资产与管线收口

| 步 | 内容 | 参考 |
| --- | --- | --- |
| A1 | 资产导入按 parts kit 组织（脚本拼装、量化 + LOD、烘焙阴影图） | Petalwake towns / Tidebell Blender 管线 |
| A2 | 统一材质规范：顶点色 + 烘焙 AO + emission mask（存 alpha），禁止下载贴图 | Tidebell / Abyssal |
| A3 | `ACCEPTANCE.md` / `ARCHITECTURE.md` 更新为新清单与停用组件状态 | — |

---

## 五、执行顺序与理由

1. **R3.1 城市**：用户当前焦点，且参考最完整（MOTHLIGHT 报告把「造假的地方」都写清了，能直接判断哪些值得抄）。收益最大的是「interior mapping + 反射复活 + 行人」三件。
2. **R3.2 水下**：逐通道吸收 + 光柱 ray-march 是「一眼高级」的两件事，且不需要新增资产。
3. **R3.3 自然**：工作量最大（草改 GPU 摆放、云烘焙），但收益是「远景不再是一团绿」。
4. **R3.4 太空** 与 **R3.5 管线** 收尾。

每步独立提交、独立验收，任何一步不满意可以只回退那一个提交。

---

## 六、风险与对策

| 风险 | 对策 |
| --- | --- |
| interior mapping 让近处窗格变「假房间」，风格跑偏 | 先只在一栋楼做 A/B，看截图决定是否推广 |
| 平面反射复活又出现碎点 | 严格「镜像时隐藏：地面 + 水膜层 + 雨 + 全息道」，并加颗粒模糊代替高频噪声 |
| 逐通道吸收把水下压得太暗 | 系数做成参数（red/green/blue 三个 sigma），面板可调 |
| 光柱 ray-march 吃性能 | 半分辨率渲染 + 上采样；low 档退回平面光柱 |
| 云烘焙产物变多 | 烘焙成一张 `CanvasTexture`/`DataTexture`，运行时零成本 |
| 行人增加 draw call | 单 instanced mesh + 顶点摆腿（1 draw） |

---

## 七、需要用户提供的东西

1. **参考图片**：每个场景 1–2 张「想要的效果」截图（尤其 Painted Valley，因为拿不到源码）。我会把它们放到 `docs/refs/` 并在文档里标注来源与「要还原的是哪一点」。
2. **模型资源**（可选）：若要接入外部模型，按 `docs/ASSET_PIPELINE.md` 的清单给我（格式 glTF/GLB 优先、带顶点色或 UV、面数上限、许可）。
3. **优先级确认**：默认按 §五 的顺序执行；若你更想先修某个场景，直接说。

---

## 八、参考链接（原始）

- MOTHLIGHT // Vesper-9：<https://github.com/hahaliu1029/fable5.2demo>（`mothlight/`，报告 `mothlight/REPORT.md`）
- Tidebell：<https://github.com/hahaliu1029/fable5.2demo>（`tidebell/`，`tidebell/README.md`）
- Abyssal Garden：<https://github.com/Noniv/abyssal-garden>（`source/src/`，WebGPU）
- Painted Valley：<https://patch.gg/blendi/painted-valley>（仅项目页）
- Petalwake：<https://github.com/jjcm/petalwake>（`src/`、`tools/terrain/bake.py`、`tools/town/`）
