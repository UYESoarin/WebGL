# 资产登记（ASSET_REGISTER）

> 规则：任何外部资产（GLB / HDR / 纹理 / 字体 / 音频）在**下载当天**登记来源、许可与处理记录；
> 未登记的资产不得进入 `src/` 或 `public/`。
> 当前项目 100% 程序化资产，本文件中「占位件」均为代码生成，无第三方许可问题。

## 1. 占位件（程序化，代码生成）

| id | 资产 | 使用场景 | 文件 / 符号 | 规格 | 代码内替换点 | 正式资产要求 |
|---|---|---|---|---|---|---|
| PH-FISH-01 | 鱼 · 细长型（沙丁型） | underwater | `assets/placeholderFish.ts` → `createFishGeometry('slim')` | 长≈1、侧扁 0.62、3 枚鳍；原点在身体中心，头 +Z | `FishSchool.tsx` 的 `FISH_VARIANTS[0]` | GLB，≤1.5k tris，可无骨骼；带尾摆动画更佳 |
| PH-FISH-02 | 鱼 · 宽体型（神仙型） | underwater | 同上 `'deep'` | 长≈0.85、体高 0.26 | `FISH_VARIANTS[1]` | 同上 |
| PH-FISH-03 | 鱼 · 小型 | underwater | 同上 `'minnow'` | 长≈0.7 | `FISH_VARIANTS[2]` | 同上 |
| PH-CORAL-01 | 枝状珊瑚 | underwater | `assets/placeholderCoral.ts` → `buildBranchSegments()` | 4 级分叉、主干粗 0.18、回弯；原点在根部 | `Coral.tsx` branch InstancedMesh | GLB 或保留程序化；若替换，≤3k tris / 丛 |
| PH-CORAL-02 | 块状礁盘 | underwater | 同上 → `createMassiveCoralGeometry()` | 半球，放射沟脊，flat 底，原点在接地面 | `Coral.tsx` massive InstancedMesh | 同上 |
| PH-TREE-01..03 | 树 · 针叶 / 阔叶 / 枯枝 | nature | 待建 `assets/placeholderTrees.ts` | 统一 1 单位高、根在原点 | `Trees.tsx` species 表 | 2–4 个统一风格树种母版（Quaternius / Poly Haven，CC0） |
| PH-PROP-01..05 | 路灯 / 信号灯 / 人行道 / 雨棚 / 屋顶设备 | city | 待建 `assets/placeholderProps.ts` | 作者尺度，接地点为原点 | 待建 `StreetProps.tsx` | 少量 hero props（Poly Haven / Quaternius Downtown，CC0） |

## 2. 外部资产（尚未引入）

| id | 资产 | 来源 URL | 作者 | License | 面数 / 纹理 | 处理记录 | 状态 |
|---|---|---|---|---|---|---|---|
| — | — | — | — | — | — | — | 未引入 |

## 3. 引入流程（方案 §6.4）

1. 候选池筛选（Poly Haven / ambientCG / Quaternius / Kenney），**先只取 1 个**做试点。
2. 记录上表全部字段（含 License 原文链接与署名要求）。
3. 用 Asset Preview 场景检查：尺寸/原点/朝向/法线/材质色彩空间/动画/阴影。
4. 转 GLB + 压缩（Draco / Meshopt / KTX2），量 draw call、材质数、纹理占用。
5. 通过后替换对应「替换点」，其余占位件保持不动。
6. 删除条件写清：若单件 draw call 或显存超出预算，回退到占位件。
