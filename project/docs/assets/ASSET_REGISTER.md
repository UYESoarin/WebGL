# 资产登记（ASSET_REGISTER）

> 规则：任何外部资产（GLB / HDR / 纹理 / 字体 / 音频）在**下载当天**登记来源、许可与处理记录；
> 未登记的资产不得进入 `src/` 或 `public/`。
> 本项目以程序化资产为主（几何、贴图、天空、云、文字均为代码生成）；
> 收尾阶段引入了**少量外部低模资产**（路灯/车/自然植被/岩石，均由项目负责人提供），登记见第 2 节。
> 字体与四张卡片图分别登记在 `docs/RESOURCES.md`。

## 1. 占位件（程序化，代码生成）

| id | 资产 | 使用场景 | 文件 / 符号 | 规格 | 代码内替换点 | 正式资产要求 |
|---|---|---|---|---|---|---|
| PH-FISH-01 | 鱼 · 细长型（沙丁型） | underwater | `assets/placeholderFish.ts` → `createFishGeometry('slim')` | 长≈1、侧扁 0.62、3 枚鳍；原点在身体中心，头 +Z | `FishSchool.tsx` 的 `FISH_VARIANTS[0]` | GLB，≤1.5k tris，可无骨骼；带尾摆动画更佳 |
| PH-FISH-02 | 鱼 · 宽体型（神仙型） | underwater | 同上 `'deep'` | 长≈0.85、体高 0.26 | `FISH_VARIANTS[1]` | 同上 |
| PH-FISH-03 | 鱼 · 小型 | underwater | 同上 `'minnow'` | 长≈0.7 | `FISH_VARIANTS[2]` | 同上 |
| PH-CORAL-01 | 枝状珊瑚 | underwater | `assets/placeholderCoral.ts` → `buildBranchSegments()` | 4 级分叉、主干粗 0.18、回弯；原点在根部 | `Coral.tsx` branch InstancedMesh | GLB 或保留程序化；若替换，≤3k tris / 丛 |
| PH-CORAL-02 | 块状礁盘 | underwater | 同上 → `createMassiveCoralGeometry()` | 半球，放射沟脊，flat 底，原点在接地面 | `Coral.tsx` massive InstancedMesh | 同上 |
| PH-TREE-01 | 树干 · 主干 + 3 分叉 | nature | `components/Trees.tsx` 内联 `CylinderGeometry` + `mergeGeometries` | 主干 r 0.15/0.34、高 2.7，3 根分叉；根在 y=0 | `trunkParts` | 已定稿（不上外部资产） |
| PH-SHRUB-01 | 灌木 | nature | `public/models/nature/Plant_1.fbx` | 归一化 2.0 高；见第 2 节 | `Shrubs.tsx` 的 `useFbxGeometry` | 已替换为外部低模（第 2 节登记） |
| PH-ROCK-01 | 岩石 | nature | `public/models/nature/Rock_1.fbx` | 归一化 2.6 高，两色窄过渡着色 | `Rocks.tsx` 的 `useFbxGeometry` | 已替换为外部低模（第 2 节登记） |
| PH-PROP-01..03 | 路灯 / 信号灯 / 全息屏 | city | `components/CityGreybox.tsx` 参数化几何 | 路灯 11.0 / 交通灯 8.0（作者单位） | `roadPlan.ts` 常量 | 路灯已替换为外部 GLB（第 2 节）；信号灯仍为程序化 |

## 2. 外部资产（已引入）

> 来源均为**项目负责人提供的本地压缩包/截图**（非在线下载），因此 URL 一栏记为「负责人提供」。
> **使用范围：仅用于本课程演示，不随项目对外授权分发。** 若需公开或商用，
> 删除 `public/models/**` 与 `public/assets/images/scenes/*.jpg` 即可整体回退到程序化占位
> （`Shrubs.tsx` / `Rocks.tsx` 有 `useFbxGeometry` 的 null 分支，场景不依赖这些文件也能跑）。

| id | 资产 | 文件 | 来源 | 面数 / 体积 | 处理记录 | 状态 |
|---|---|---|---|---|---|---|
| EX-CAR-01 | 低多边形赛博车 | `public/models/cyberpunk-car.glb` | 负责人提供 | 1.22 MB，单网格 + baseColor/metallicRoughness 贴图 | `useGlbModel`：按长轴 `z` 缩放到 `CAR_LENGTH`、底面落地、`traverse` 开 `castShadow`；长轴转到车身 −x 朝向 | 已用于城市 |
| EX-LAMP-01 | 路灯（带灯臂） | `public/models/street-lamp.glb` | 负责人提供 | 58 KB，包围盒 0.40×8.21×2.23，灯臂 +z | 按 `y` 缩放到 `LAMP_HEIGHT`；`lamp.x > 5` 的实例绕 Y 转 90° 指向侧路；发光灯头/光锥/光晕移到灯臂末端 | 已用于城市 |
| EX-TREE-01 | 阔叶树（仅木质部分） | `public/models/nature/CommonTree_1.fbx` | 负责人提供（150 个 FBX 的低模植被包） | 2888 tris，材质分 Wood/Green/DarkGreen 三组 | 解包后仅取木质组（非索引几何按 group 顶点区间拆分），叶片丢弃、由程序化球法线树冠覆盖；最终树干改回程序化（见 PH-TREE-01） | 备用 |
| EX-SHRUB-01 | 灌木 | `public/models/nature/Plant_1.fbx` | 同上 | 295 tris | `useFbxGeometry` 合并为单几何供 InstancedMesh | 已用于自然 |
| EX-ROCK-01 | 岩石（3 变体） | `public/models/nature/{Rock_1,Rock_Moss_1,Rock_Snow_1}.fbx` | 同上 | 各 70 tris | 材质重映射到 `NATURE_STYLE` 两色并保留地衣着色器；归一化 2.6 高 | 已用于自然 |
| EX-BACKUP | 备用植被（白桦/松/柳/树桩/木桩/另两种丛） | `public/models/nature/{BirchTree_1,PineTree_1,Willow_*,TreeStump,WoodLog,Plant_2,Plant_3}.fbx` | 同上 | 各 1.7k–3k tris | 已入库但未被引用，改 `useFbxModel` 的 URL 即可启用 | 备用 |
| EX-THUMB-01..04 | 场景卡片图 | `public/assets/images/scenes/{underwater,nature,city,space}.jpg` | 负责人提供（本项目实机截图） | 1280×720，65/74/69/59 KB | 居中裁 16:9 → 480×270 高斯模糊 2.4 → 放大 1280×720 → 饱和+16%/亮度+2%/对比+4% → 罩 5.5% 冷白 → ±5 颗粒 → 边缘压暗 | 已用于首页 |

## 3. 引入流程（方案 §6.4）

1. 候选池筛选（Poly Haven / ambientCG / Quaternius / Kenney），**先只取 1 个**做试点。
2. 记录上表全部字段（含 License 原文链接与署名要求）。
3. 用 Asset Preview 场景检查：尺寸/原点/朝向/法线/材质色彩空间/动画/阴影。
4. 转 GLB + 压缩（Draco / Meshopt / KTX2），量 draw call、材质数、纹理占用。
5. 通过后替换对应「替换点」，其余占位件保持不动。
6. 删除条件写清：若单件 draw call 或显存超出预算，回退到占位件。
