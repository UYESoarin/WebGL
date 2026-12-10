# R3 参考驱动的全量优化路径

> 目标：以六个开源参考项目（含黑洞参考 Blackhole2）的**实现方法**与**建模/渲染风格**为依据，对我们已完成的四场景做一次「带参考」的整体提档，最终达到「典型、协调、自然、精致、小巧、游戏级」。
>
> 硬约束：**整体结构与框架不变** —— React 19 + TS + Vite + Three 0.187 + R3F、唯一共享 `<Canvas>`、`config.ts` 即参数契约、`app → engine ← scenes` 单向依赖、展台（博物馆底座）形态、四场景独立分包、（当时的 `?hide/?only/?debug` 排查开关已在收尾时移除）。所有改动都落在既有文件 / 既有参数体系内，不引入引擎、不换 WebGPU、不改变路由与场景装配时序。

---

## 一、参考项目：来源与可读性

| # | 项目 | 主题 | 链接 | 源码可读性 | 技术栈 |
| --- | --- | --- | --- | --- | --- |
| 1 | **MOTHLIGHT // Vesper-9** | 雨夜赛博城市（步行/驾驶） | <https://github.com/hahaliu1029/fable5.2demo>（`mothlight/`） | ✅ 源码 + `mothlight/REPORT.md` 详述实现与「造假」清单 | three.js r170 + 全自写 GLSL + EffectComposer + Reflector，单文件 586 KB |
| 2 | **Tidebell** | 水下探索（珊瑚礁→深渊） | 同上仓库（`tidebell/`） | ✅ 源码 + `tidebell/README.md` | three.js r170 + 全自写着色器；48 个模型由 Blender Python 脚本生成 |
| 3 | **Abyssal Garden** | 梦幻海藻林/沉船/蝠鲼 | <https://github.com/Noniv/abyssal-garden> | ✅ `source/src/{world,shaders,main,quality}.js` | **WebGPU 直写**（无引擎），单文件 96 KB，全程序化 |
| 4 | **Painted Valley** | 绘画感山谷 | <https://git.patch.gg/blendi/painted-valley.git> | ✅ **源码已取到**（自建 git 客户端拉取 95 objects / 82 文件，见 §九）；贴图是 LFS 指针，二进制资产拿不到 | three.js + 全自写 GLSL（`src/lib/{blades,ground,glsl,frame}.js`、`src/valley/*.js`） |
| 5 | **Petalwake** | 花海/海崖/港口小镇飞行 | <https://github.com/jjcm/petalwake> | ✅ 源码 + README 详述管线 | three.js r187 + 自写 GLSL；地形与建筑由离线脚本烘焙 |
| 6 | **Blackhole2** | 黑洞（实时交互演示） | <https://github.com/rossning92/Blackhole2> | ✅ 源码（three.js + GLSL 屏幕空间光追） | three.js + 自写片元着色器；借其**逐像素零测地线积分 + 盘面穿盘累积**的组织方式 |

> 说明：1 与 2 是同一个仓库里的两个 demo，`README.md` 的「How it is made」按项目分节，两个子目录各有自己的报告。3 是 WebGPU，我们**只借技法不借架构**（我们坚持 WebGL2 + R3F）。4 的源码已通过自建客户端取到（`git.patch.gg`，direct `git clone` 在本机因 schannel `SEC_E_NO_CREDENTIALS` 失败），做法见 §九。

---

## 二、六个项目最值得偷的东西（按「对我们缺口的命中度」排序）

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
| N5 | 参考 4（Painted Valley）的**绘画感后期**：`painted()` 4 窗口方差取平 + 深度自适应笔刷半径 + 只压高光的画家曲线（A/B 开关） | 场景后期 | Painted Valley `frame.js` | 中景平涂、近景保留草叶、远景保留轮廓 |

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
| A3 | `ARCHITECTURE.md` 更新为新清单与停用组件状态 | — |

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
- Painted Valley：<https://git.patch.gg/blendi/painted-valley.git>（源码已取，见 §九；演示页 <https://patch.gg/blendi/painted-valley>）
- Petalwake：<https://github.com/jjcm/petalwake>（`src/`、`tools/terrain/bake.py`、`tools/town/`）

---

## 九、Painted Valley 源码分析（2026-12-03 补）

### 9.1 怎么拿到的（可复用的工具）

`git clone` 在本机直接失败：`fatal: unable to access ...: schannel: AcquireCredentialsHandle failed: SEC_E_NO_CREDENTIALS (0x8009030e)`（沙箱里 Git for Windows 的 schannel 拿不到凭据；`http.sslBackend=openssl` 被忽略）。该 host 也不支持 dumb HTTP（`/HEAD`、`/archive/*.tar.gz`、Gitea/GitLab 风格 API 全 404），只能走 smart 协议。

因此写了 `scripts/gitless_fetch.py`（纯 Python stdlib，约 300 行）：解析 `info/refs?service=git-upload-pack` → 用 **pkt-line 编码**发 `want <sha> multi_ack_detailed no-progress side-band-64k thin-pack ofs-delta` + `deepen 1`（浅拉，只要 HEAD 树）+ `done` → 解 `side-band-64k` → 解 pack v2（ofs-delta / ref-delta / zlib 增量）→ 用 `sha1("<type> <len>\0"+data)` 建索引 → 遍历 tree 还路径。

```bash
python scripts/gitless_fetch.py https://git.patch.gg/blendi/painted-valley.git .tmp-pv --list
python scripts/gitless_fetch.py <url> .tmp-pv --dump     # 文件落到 .tmp-pv/src/
python scripts/gitless_fetch.py <url> .tmp-pv --cat src/valley/sky.js
```
结果：`pack v2, 95 objects, 1.87 MB`，82 个文件。`.tmp-pv/` 已加进 `.gitignore`（临时检出，不入库）。贴图是 **Git LFS 指针**（131 字节），二进制资产拿不到，但着色器与逻辑全在。

### 9.2 文件地图

| 文件 | 行数级 | 作用 |
| --- | --- | --- |
| `src/valley/strokes.js` | 2.9 KB | **笔触贴图**：R = 明暗调子（128 = 无），B = 石头位置；9 次偏移绘制保证平铺无缝 |
| `src/lib/ground.js` | 10.4 KB | 地面：`groundAt(xz)` 解析高度 + 有限差分法线；片元叠 `tMap`（笔触/色）、`tState`、`tFire` |
| `src/lib/blades.js` | 13.7 KB | **四层相机跟随草环**（cell 0.05/0.09/0.2/0.625 m，8/4/3/3 行顶点），逐层 fade |
| `src/valley/clouds.js` | 19.4 KB | 积云 = 球堆 + 噪声鼓包 → ray-march 进 **cubemap**，每帧只画一条带 |
| `src/valley/backdrop.js` | 26.6 KB | 远山 = 高度图一次算好 → 着色器长距离读图「画」成环绕天际的一条画，颜色拆成「受光/背光/照度/空气量」 |
| `src/valley/sky.js` | 11.1 KB | 天空与光照：**按太阳高度插值的 KEYS 表**，同一组颜色同时喂草/远山/云 |
| `src/lib/frame.js` | 33.0 KB | 后期：火体积 → 烟/火星 → Bloom → **绘画化 pass** + ink 线 + 画家曲线 + ACES |
| `src/valley/{farwoods,floor,horizon,trees,village,water,world,main}.js` | — | 远景林/地面/地平线/树/村落/水/世界装配/主循环 |

### 9.3 六个可迁移技法（原理 → 我们怎么用）

1. **笔触贴图 + 多尺度采样**（`strokes.js` + `ground.js`）
   512² canvas 上画三层密度（70 个宽软斑 → 420 条短笔触 → 900 个小点）+ 9 组蓝色石头；每次绘制都在 9 个 ±size 偏移处重复 → 无缝平铺；`CanvasTexture` + `RepeatWrapping` + mipmap + 最大各向异性。地面在**多个尺度上采样同一张图**，于是「近处是草叶笔触、中景是一团团的色块、远景是平的」，这正是我们要的「绘画感」而不是「贴图感」。
   落点：`src/scenes/nature/terrain.ts` 的顶点色改为「基础色 + 笔触调子」，`createNatureTerrain` 生成时按 2–3 个尺度采样同一张程序化 canvas 纹理（复用我们已有的 `mulberry32`），成本≈0（一张 512² 纹理 + 一次 Canvas 生成）。

2. **相机跟随的草环**（`blades.js`）
   四环 `{cell, tile, tiles, rows, fade}`：环的覆盖范围 `tile × tiles` 米，**每根草不存位置**——它站在哪个世界格、多高、往哪歪、什么颜色，全由「格编号 + salt」的哈希决定（`cellRand(cell, uSalt)`），所以走开再回来还是同一根草。每个环用 `smoothstep` 在**自己的随机距离**上淡入淡出，避免整体 pop；中远环用更少行数（8→4→3 行）和更宽（1→2→4.6→10 倍宽）的草「一叶代多叶」。
   落点：我们 `GrassField.tsx` 现在是 CPU 摆 26000 个实例、一次性 `InstancedMesh`。改成「GPU 由 `aCell` 生成 + 相机跟随四环」可以把草推到 10 万级而 CPU 零成本；**这是自然场景最值得先做的一步**（N2）。

3. **云 = 球堆 → 预渲染 cubemap**（`clouds.js`）
   14 朵云、每朵最多 44 个球（240 个 puff），球面用三层噪声鼓包；用 ray-march 把云**渲进 cubemap**，而且**每帧只画一条带**（360°/N 条，几秒走完一圈）；天空着色器只做一次采样。成本从「每帧体积步进」变「每帧一次 2D lookup」。
   落点：`src/scenes/nature/components/SkyDome.tsx` 的云改「离线/首帧烘一张 cubemap」；`quality` 决定立方体分辨率与条带数。适合我们「四个场景都要 40+ FPS」的预算。

4. **远景 = 一张环绕天际的画**（`backdrop.js`）
   先把地面高度算进一张 map（`SPAN = 86 km`），再让着色器**沿每条视线的长距离读图**画出丘陵/雪山/更淡的一层；每个点的颜色拆成「受光色、背光色、照度、空气量」四件，天空穹顶再按时辰把它们混起来——**换时辰不用重画山**。
   落点：自然场景的「角部锥形山」现在是真几何（`terrain.ts` + 远山体块）。可以保留近处真山，把**更远的两层**换成 backdrop 式「贴图长距采样」，既补纵深又省三角面（N1 的延伸）。

5. **绘画化后期**（`frame.js` 的 `painted()`）
   对每个像素取 4 个**重叠窗口**的均值与方差，选「最平静」的那个（权重 `1/(var⁴)`，软混合避免闪烁）→ 得到「一块块平涂」；笔刷半径**按深度**变：`away < 16 m` 或 `> 140 m` 时 r=1（近处保留草叶、远处保留房屋轮廓），中景 r=2。再叠 ink 线（用 alpha 差 + 深度判定「谁挡住谁」）、画家曲线（只压高光：`min(c,0.62) + 0.38*(1-exp(-hi/0.38))`）、暗角、ACES、dither。
   落点：`ScenePostFx` 尾部加一个可开关的 `paint` pass（低分辨率 + 上采样），自然场景先 A/B。这是「Painted Valley 风格」最廉价、最见效的一步——**不动几何、不动材质**。

6. **天空/光照由一个数字驱动**（`sky.js` 的 `KEYS`）
   `{e: 太阳高度角, sun, amb, bounce, zenith, mid, horizon, glow, fog, fogSun}` 一组关键帧插值，同一组颜色同时喂草、远山、云、雾。我们的自然场景已有三档 `timePreset`（dawn/noon/dusk），可以升级成「连续时间 + 关键帧插值」，顺便把雾色/天光/地表色统一到一个来源。

### 9.4 对我们的 R3.3（自然）重排

原 N1–N5 保留，插入两项并用 Painted Valley 的做法替换：

| 步 | 内容（更新） | 参考 | 验收 |
| --- | --- | --- | --- |
| N1 | 地形烘焙：顶点色 + 曲率 AO + 花丛/草簇 mask，并引入**笔触贴图多尺度采样** | PV `strokes.js`/`ground.js` | 中景能看出「笔触」而非平滑渐变 |
| N2 | **GPU 相机跟随草环**（四环、哈希生成、逐环随机淡出）替换 CPU 实例 | PV `blades.js` | 草覆盖到 60 m 且 CPU 帧耗时下降；无 pop |
| N3 | 云改「球堆 → cubemap 预渲染」，每帧只画一条带 | PV `clouds.js` | 抬头看云有体积感，帧率不掉 |
| N4 | 远山加「backdrop 式长距采样层」，近处保留真几何 | PV `backdrop.js` | 天际有三层空气透视，深度感明确 |
| N5 | 绘画化后期 A/B（`paint` pass，可开关） | PV `frame.js` | 中景平涂、边缘干净；与其它三场景风格协调 |
| N6 | 岸边/水面泡沫与河道材质精修（保留原计划） | Tidebell | 水陆交界不脏 |

> 顺序理由：N2 收益最大（性能 + 数量级）；N1 是 N2 与 N5 的前置（草的颜色与笔触来自地形 mask）；N5 最后做，因为它会放大前四项的瑕疵。

### 9.5 不该照抄的

- 它的**整体是单场景作品**（一个山谷），没有「四场景 + 首页 + 参数面板」的框架；我们只借技法，不借结构（与本文档开头硬约束一致）。
- 它大量依赖 **Blender 预生成资产 + LFS 贴图**，我们拿不到二进制，所以「资产形状」不能抄；能抄的是**运行时技法**。
- `frame.js` 的火/烟体积是它的叙事核心，我们有四个独立主题，**不必**引入体积火。

---

## 十、目标参照图（用户 2026-12-03 指定）与差距盘点

图片已存入 `docs/refs/r3/`：`nature-goal-meadow.jpg`（吉卜力式高饱和草甸）、`ocean-goal-manta.jpg`（36 米深、天光与体积光）、`ocean-goal-reef.jpg`（Tidebell 珊瑚礁：白沙 + 焦散 + 珊瑚群落）、`city-goal-lanternrow.jpg`（MOTHLIGHT 灯笼街）。

### 10.1 自然：高饱和、丰富植被/花、体积云、远山（参考 `nature-goal-meadow.jpg`）

| 要素 | 参照图给出的可量化特征 | 我们现在 | 要做的 |
| --- | --- | --- | --- |
| 草地 | 高饱和黄绿、叶片有明暗笔触、随风成片倒伏；中景是「一团团色块」而不是均匀噪声 | `GrassField` CPU 26000 实例、颜色接近单调绿 | PV 四环 GPU 草（N2）+ 笔触贴图给草色加明暗（N1） |
| 花 | 白色/黄色小花成簇撒在中景，密度随距离降 | 已有 3200 朵，但都是同尺寸同色 | 花按「簇中心 + 泊松半径」布点，2–3 种花型与色相 |
| 树 | 远处林带是「深绿块 + 亮边」，近处树冠有体积 | 树为锥体+柱体，无明暗层次 | 树冠加顶点色明暗 + 背光边缘；远林带用 billboard 层 |
| 云 | 巨大积云、顶部亮白、底部蓝灰、边缘锐利 | billboard 云团，抬头露馅 | PV 球堆 → cubemap（N3） |
| 远山 | 三层空气透视：近绿、中蓝绿、远发白；雪线 | 角部锥形山 + 雾 | backdrop 式长距采样层（N4） |
| 天空 | 顶部深蓝、地平线发白，无渐变带状 | 已有渐变穹顶 | 按 `sky.js` 的 KEYS 表统一天色/雾色/光色 |
| 风格 | **高饱和 + 平涂感 + 只压高光** | 偏写实灰调 | `paint` 后期 A/B（N5）+ 提高饱和度 |

### 10.2 海洋：丁达尔、天光、沙地、鱼群（银白瘦、聚集）、生态（参考 `ocean-goal-*.jpg`）

| 要素 | 参照图给出的可量化特征 | 我们现在 | 要做的 |
| --- | --- | --- | --- |
| 丁达尔光柱 | 从水面斜下的宽光柱，边缘柔、内部有空气感；近水面最亮，向下衰减 | `LightShafts` 是几张贴图平面，转头/抬头露馅 | 屏幕空间体积光（沿光方向步进、按深度与噪声取亮度）+ 平面光柱保底 |
| 天光 | 水面方向整体发亮、形成「亮顶暗底」的垂直梯度；斯涅尔窗上有圆形亮斑 | 有 `FogExp2` 与斯涅尔窗，但梯度平 | 加「朝向天顶的散射项」+ 水下天空球（Up 面亮）+ 斯涅尔窗亮斑 |
| 沙地 | 近白沙、被焦散覆盖成网状亮纹；起伏柔和不碎 | 海床 fBm + 焦散补丁，偏暗偏灰 | 沙色提亮（高 albedo + 低 roughness 变化）、焦散对比加强、加细沙法线与小石子 |
| 鱼群 | 银白细长、成群同向、密度高、近景能看出个体 | 低模鱼占位（三体型），Boids 分桶 | 鱼模型换「细长纺锤 + 银色 lambert + 轻微菲涅尔」；Boids 加对齐/聚合权重与「受惊扩散」 |
| 生态 | 珊瑚群落（分枝/块状/扇状混生）、海草丛、礁石、悬浮颗粒分层 | 有珊瑚 16 丛 / 海草 12 丛 / 礁石/颗粒 | 群落化布点（按礁盘半径成簇）、增加 2–3 种珊瑚形态、颗粒分层（近大远小） |
| 水色 | 浅处青绿、深处深蓝，红通道先衰减 | 单色 `FogExp2` | 逐通道吸收（Tidebell U1） |

### 10.3 城市：效果算法、建模、氛围（参考 `city-goal-lanternrow.jpg`）

| 要素 | 参照图特征 | 我们现在 | 要做的 |
| --- | --- | --- | --- |
| 立面 | 窗内可见房间明暗与视差、楼层挑檐、污渍、卷帘、店招 | 楼层亮带（远景对、近景假） | interior mapping（C1，先一栋楼 A/B） |
| 光 | 街面有解析灯池、立面按离地高度受街光、招牌泛光 | 光锥 + 贴图光斑 | 解析灯池 + 立面高度街光（C5） |
| 湿地面 | 镜面倒影 + 颗粒模糊 + 菲涅尔 + 水洼涟漪 | 反射层已停用（碎点问题） | 复活反射（隐藏地面/水膜/雨）+ 颗粒模糊（C3） |
| 建模 | 楼体有退台、挑檐、设备、天线、招牌支架；街道有雨棚、栏杆、垃圾桶 | 三栋整块体 + 雨棚灯带 | parts-kit（楼体 6–8 个部件）、街道家具 4–5 种 |
| 氛围 | 深蓝夜色 + 粉/青霓虹、雨丝、雾、车灯拖影 | 已有雨/雾/Bloom | 调色偏青粉、加车灯地面拖影、提高雾密度 |
| 效果算法 | 车身 cube 反射、行人摆腿、相机跟随雨 | 无 | 车身 cube（C4）、行人（C7）、跟随雨（C6） |

### 10.4 建议执行顺序（按「目标命中度 × 成本」）

1. **海洋一轮**（U1 逐通道吸收 + U2 体积光柱 + U3 沙地提亮 → U4 鱼群银白细长 + 聚集 → U5 生态群落化）：参照图最具体，收益最直接。
2. **自然一轮**（N1 笔触 + N2 GPU 草环 + N5 paint 后期 A/B → N3 云 cubemap → N4 远景层）。
3. **城市一轮**（C1 interior mapping → C5 解析灯池 → C3 反射复活 → 建模 parts-kit → 氛围调色）。
4. 每轮结束给 2–3 张同机位截图做前后对比，参数面板同步暴露新参数。




