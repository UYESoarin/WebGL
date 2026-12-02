# 资产管线与统一材质（V3）

> 目标：**今天**用占位资产把「导入 → 归一化 → 渲染」的路径跑通；等你把正式资产丢进
> `public/assets/`，只要文件名对得上，**不需要改动任何 TypeScript 代码**。

---

## 1. 目录与命名

```
public/assets/
  manifest.json          ← 唯一事实来源（代码只读它）
  models/
    <id>.glb             ← 3D 模型（glTF 2.0 二进制）
  textures/
    <id>.png             ← 贴图（sRGB 颜色图 / 线性数据图要分开命名）
```

`id` 用小写连字符：`ph-boulder-a`（占位）、`fish-clownfish`（正式）。

## 2. 生成 / 刷新占位资产

```bash
node scripts/make-placeholders.mjs
```

会写出：`ph-boulder-a.glb`（1.2 m 立方体）、`ph-coral-a.glb`（0.85 m 锥柱）、
`ph-tree-a.glb`（2.6 m 松树剪影）、`ph-rock-albedo.png`、`ph-ground-albedo.png`、
以及 `manifest.json`。

这些占位是**故意朴素**的：它们只用于验证「清单 → 加载 → 材质归一化 → 摆放」链路，
不要拿它们当最终美术。

## 3. 运行时链路

```
manifest.json
   ↓ loadAssetManifest()            一次 fetch，进程内缓存
   ↓ loadModel(id)                  按 id 找 url，GLTFLoader，缓存 Promise
   ↓ unifyMaterials(scene, profile) 统一材质 + 阴影开关 + sRGB 校正
   ↓ 包围盒归一化                    原点移到「底部中心」，方便按接地点摆放
   ↓ <AssetModel id … />            clone 出实例，渲染
```

失败时的行为：`console.warn` + 返回 `null` + **继续渲染程序化版本**。
任何一个资产缺文件都不会导致白屏（这是硬性要求，历史上已经因为「不吞异常/乱吞异常」各踩过一次）。

自测开关：

```bash
# 在场景 URL 后追加 ?assets=on，水下场景会多渲染一块 GLB 礁石（其余场景同理可接）
http://127.0.0.1:5173/scene/underwater?assets=on
```

## 4. 正式资产导入流程（你执行）

1. **准备文件**：模型 `xxx.glb`（建议 < 8k tri、单一材质、原点在接地点、+Y 向上、正面 +Z）；
   贴图 `xxx-albedo.png`（1k–2k、可平铺、sRGB）。
2. **放入目录**：`public/assets/models/` 与 `public/assets/textures/`。
3. **登记清单**：在 `public/assets/manifest.json` 里加一条
   `{ "id": "fish-clownfish", "url": "/assets/models/fish-clownfish.glb" }`。
4. **登记来源**：在 `docs/RESOURCES.md` §0 资源归属表补一行（文件名 / 来源 URL / 作者 / License）。
   License 未确认的资产不要提交。
5. **接入代码**：把对应组件里的程序化几何替换成 `<AssetModel id="fish-clownfish" … />`
   （`src/engine/assets/assetPipeline.tsx`）。替换点见下表。
6. **跑校验**：`npm run check` + `npx vite build`，然后看场景截图。

## 5. 统一材质规则（`unifyMaterials`）

| 项 | 规则 | 原因 |
| --- | --- | --- |
| roughness | 夹到 `[0.45, 0.95]` | 太光滑的 PBR 在无 HDR 环境下像塑料 |
| metalness | 上限 `0.2` | 场景没有真实金属反射源，金属度高会发黑 |
| side | 强制 `FrontSide` | 双面会让阴影与法线发脏 |
| map | 强制 `SRGBColorSpace` | 颜色贴图必须是 sRGB；数据贴图保持线性 |
| envMapIntensity | `0.55` | 与程序化 IBL 的强度匹配 |
| 阴影 | `castShadow/receiveShadow = true` | 统一行为，避免逐件开 |

需要例外时，在 `AssetModel` 上传 `profile` 覆盖单个字段即可（不要改默认值）。

## 6. 替换点一览

| 资产 | 现在渲染它的位置 | 替换方式 |
| --- | --- | --- |
| 鱼 | `src/scenes/underwater/components/FishSchool.tsx` | 三变体 InstancedMesh → 每种一个 GLB，`<Instances>` 或三份 `AssetModel` |
| 珊瑚 | `src/scenes/underwater/components/Coral.tsx` | 枝状/块状两种 → 两个 GLB，保留现有分区与实例化逻辑 |
| 岩石 | `src/scenes/underwater/components/Boulders.tsx` | `ph-boulder-a` → 正式礁石 GLB（保留 LOD 与置换） |
| 树 | `src/scenes/nature/components/Trees.tsx` | `ph-tree-a` → 针叶树 GLB（保留林斑分布） |
| 建筑 | `src/scenes/city/components/Buildings.tsx` | 5 类形态 → 按族提供 GLB 模块（底座/楼身/屋顶分别可替换） |
| 地表贴图 | `src/scenes/nature/terrainMaterial.ts`、`city/shaders/groundMaterial.ts` | `ph-ground-albedo` → 正式 albedo + normal + roughness |
| 环境光 | `src/engine/ViewportEnvironment.tsx` | 程序化 IBL → HDR（`?env=off` 保留作为降级） |

## 7. 门槛与红线

- 单模型三角面上限：**8k**；整场景导入资产总面数不超过 **150k**（现有程序化内容约 100–300k，按场景预算）。
- 贴图上限：**2k**，且必须可平铺（不可平铺的只允许用在「单件 hero 资产」）。
- 一次提交只引入一类资产，并附截图；资产替换后 `npm run check` + `npx vite build` 必须通过。
